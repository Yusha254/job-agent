import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { DatabaseStore } from '../database.store';
import { AuditService } from '../audit/audit.service';
import { PolicyConfig, SimulatorResult, PerformancePanel } from '../pipeline.types';

const DEFAULTS: PolicyConfig = {
  topBandMin: 80,
  midBandMin: 65,
  lowBandMin: 50,
  autoSendTopBand: false,
  autoSendMidBand: false,
  vetoWindowHours: 2,
  dailySendCap: 5,
  sendWindowStart: 8,
  sendWindowEnd: 18,
  followUpDays: 5,
  maxFollowUps: 1,
  killSwitch: false,
};

@Injectable()
export class PolicyService {
  private readonly logger = new Logger(PolicyService.name);

  constructor(
    private readonly store: DatabaseStore,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<PolicyConfig> {
    const row = await this.store.policyConfig.findUnique({ where: { id: 1 } });
    if (!row) return DEFAULTS;
    return this.rowToConfig(row);
  }

  async update(input: Partial<PolicyConfig>, author = 'user'): Promise<PolicyConfig> {
    const current = await this.get();
    const next: PolicyConfig = { ...current, ...input };
    this.validate(next);

    const row = await this.store.policyConfig.upsert({
      where: { id: 1 },
      create: { id: 1, ...this.configToRow(next) },
      update: this.configToRow(next),
    });

    // Audit the change
    const diff: Record<string, { before: unknown; after: unknown }> = {};
    for (const key of Object.keys(next) as Array<keyof PolicyConfig>) {
      if (JSON.stringify(current[key]) !== JSON.stringify(next[key])) {
        diff[key] = { before: current[key], after: next[key] };
      }
    }
    if (Object.keys(diff).length > 0) {
      await this.audit.record({ actor: author, action: 'policy_update', entity: 'policy_config', details: { diff } });
    }

    if (next.killSwitch && !current.killSwitch) {
      this.logger.warn('[policy] Kill switch ACTIVATED by user');
    }
    if (!next.killSwitch && current.killSwitch) {
      this.logger.log('[policy] Kill switch deactivated');
    }

    return this.rowToConfig(row);
  }

  /**
   * What-if simulator: replay all stored scored jobs under a proposed policy
   * and show how many would land in each action bucket.
   * Does NOT save the policy — purely a preview.
   */
  async simulate(proposed: Partial<PolicyConfig>): Promise<SimulatorResult> {
    const current = await this.get();
    const policy: PolicyConfig = { ...current, ...proposed };
    this.validate(policy);

    const jobs = await this.store.listJobs();
    const scoredJobs = jobs.filter((j) => j.score && typeof j.score.score_min === 'number');

    let topCount = 0, midCount = 0, lowCount = 0, belowCount = 0;
    let wouldAutoSend = 0, wouldRequireApproval = 0, wouldArchive = 0;

    for (const job of scoredJobs) {
      const scoreMin = Number(job.score!.score_min);
      if (scoreMin >= policy.topBandMin) {
        topCount++;
        if (policy.autoSendTopBand) wouldAutoSend++; else wouldRequireApproval++;
      } else if (scoreMin >= policy.midBandMin) {
        midCount++;
        if (policy.autoSendMidBand) wouldAutoSend++; else wouldRequireApproval++;
      } else if (scoreMin >= policy.lowBandMin) {
        lowCount++;
        wouldRequireApproval++;
      } else {
        belowCount++;
        wouldArchive++;
      }
    }

    const topAction = policy.autoSendTopBand ? `auto_send (veto ${policy.vetoWindowHours}h)` : 'require_approval';
    const midAction = policy.autoSendMidBand ? `auto_send (veto ${policy.vetoWindowHours}h)` : 'require_approval';

    return {
      totalJobs: scoredJobs.length,
      bands: {
        top:   { count: topCount,   action: topAction },
        mid:   { count: midCount,   action: midAction },
        low:   { count: lowCount,   action: 'review_queue' },
        below: { count: belowCount, action: 'archive' },
      },
      wouldAutoSend,
      wouldRequireApproval,
      wouldArchive,
    };
  }

  /**
   * Per-band performance panel: sent count, reply rate, interview rate,
   * draft edit rate, and verifier issue rate — all from stored job data.
   */
  async getPerformancePanel(): Promise<PerformancePanel[]> {
    const [policy, jobs, replies, outbox, edits] = await Promise.all([
      this.get(),
      this.store.listJobs(),
      this.store.listReplies(),
      this.store.listOutboxMessages(),
      this.store.listEditDiffs(undefined, 10_000),
    ]);

    // A job counts as sent if its own status says so or the outbox confirms it.
    // The latter covers a crash between the Gmail call and the job-status update.
    const outboxSentJobIds = new Set(
      outbox.filter((message: any) => message.status === 'SENT').map((message: any) => message.jobId),
    );
    const sentJobs = jobs.filter(
      (job) => job.score && (job.status === 'SENT' || outboxSentJobIds.has(job.id)),
    );
    const editedJobIds = new Set(edits.map((edit: any) => edit.jobId));
    const interviewJobIds = new Set(
      replies
        .filter((reply: any) => reply.jobId && reply.confirmed && reply.classification === 'interview_invite')
        .map((reply: any) => reply.jobId),
    );
    const repliedJobIds = new Set(
      replies.filter((reply: any) => reply.jobId).map((reply: any) => reply.jobId),
    );

    const bands: Array<{ label: string; min: number; max: number }> = [
      { label: 'top',   min: policy.topBandMin, max: 100 },
      { label: 'mid',   min: policy.midBandMin, max: policy.topBandMin - 1 },
      { label: 'low',   min: policy.lowBandMin, max: policy.midBandMin - 1 },
      { label: 'below', min: 0,                 max: policy.lowBandMin - 1 },
    ];

    return bands.map(({ label, min, max }) => {
      const bandJobs = sentJobs.filter((job) => {
        const score = Number(job.score!.score_min);
        return score >= min && score <= max;
      });
      const sent = bandJobs.length;
      const replied = bandJobs.filter((job) => repliedJobIds.has(job.id)).length;
      const interviewed = bandJobs.filter((job) => interviewJobIds.has(job.id)).length;
      const edited = bandJobs.filter((job) => editedJobIds.has(job.id)).length;
      const verifierIssues = bandJobs.filter(
        (job) => job.verification && (job.verification as any).pass === false,
      ).length;
      const rate = (count: number) => (sent ? Number((count / sent).toFixed(2)) : 0);

      return {
        band: label,
        sent,
        replied,
        replyRate: rate(replied),
        interviewed,
        interviewRate: rate(interviewed),
        editRate: rate(edited),
        verifierIssues,
      };
    });
  }

  /**
   * Determine which policy band a scored job falls into and what action to take.
   */
  async classifyJob(scoreMin: number): Promise<{ band: string; action: string }> {
    const policy = await this.get();
    if (policy.killSwitch) return { band: 'halted', action: 'kill_switch_active' };
    if (scoreMin >= policy.topBandMin) {
      return { band: 'top', action: policy.autoSendTopBand ? 'auto_send' : 'require_approval' };
    }
    if (scoreMin >= policy.midBandMin) {
      return { band: 'mid', action: policy.autoSendMidBand ? 'auto_send' : 'require_approval' };
    }
    if (scoreMin >= policy.lowBandMin) {
      return { band: 'low', action: 'review_queue' };
    }
    return { band: 'below', action: 'archive' };
  }

  private validate(p: PolicyConfig) {
    if (p.topBandMin <= p.midBandMin || p.midBandMin <= p.lowBandMin) {
      throw new BadRequestException('Band thresholds must be strictly decreasing: top > mid > low.');
    }
    if (p.lowBandMin < 0 || p.topBandMin > 100) {
      throw new BadRequestException('Band thresholds must be between 0 and 100.');
    }
    if (p.vetoWindowHours < 0 || p.vetoWindowHours > 48) {
      throw new BadRequestException('Veto window must be 0–48 hours.');
    }
    if (p.dailySendCap < 1 || p.dailySendCap > 20) {
      throw new BadRequestException('Daily send cap must be between 1 and 20.');
    }
    if (p.sendWindowStart < 0 || p.sendWindowEnd > 24 || p.sendWindowStart >= p.sendWindowEnd) {
      throw new BadRequestException('Send window start must be before end, both in 0–24 range.');
    }
  }

  private rowToConfig(row: any): PolicyConfig {
    return {
      topBandMin:      row.topBandMin,
      midBandMin:      row.midBandMin,
      lowBandMin:      row.lowBandMin,
      autoSendTopBand: row.autoSendTopBand,
      autoSendMidBand: row.autoSendMidBand,
      vetoWindowHours: row.vetoWindowHours,
      dailySendCap:    row.dailySendCap,
      sendWindowStart: row.sendWindowStart,
      sendWindowEnd:   row.sendWindowEnd,
      followUpDays:    row.followUpDays,
      maxFollowUps:    row.maxFollowUps,
      killSwitch:      row.killSwitch,
    };
  }

  private configToRow(c: PolicyConfig) {
    return {
      topBandMin:      c.topBandMin,
      midBandMin:      c.midBandMin,
      lowBandMin:      c.lowBandMin,
      autoSendTopBand: c.autoSendTopBand,
      autoSendMidBand: c.autoSendMidBand,
      vetoWindowHours: c.vetoWindowHours,
      dailySendCap:    c.dailySendCap,
      sendWindowStart: c.sendWindowStart,
      sendWindowEnd:   c.sendWindowEnd,
      followUpDays:    c.followUpDays,
      maxFollowUps:    c.maxFollowUps,
      killSwitch:      c.killSwitch,
    };
  }
}
