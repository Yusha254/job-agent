import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PipelineJob, PolicyConfig, ProfileGapEntry } from '../pipeline.types';
import { DatabaseStore } from '../database.store';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings.service';
import { PolicyService } from '../outbox/policy.service';

export const MIN_SAMPLE_SIZES = {
  policy: 5,
  voice: 3,
  source: 10,
  gap: 3,
  regression: 3,
} as const;

export type LearningSignalType = 'approve' | 'skip' | 'edit' | 'answer' | 'outcome' | 'send';

export interface LearningSignalInput {
  type: LearningSignalType;
  jobId?: string;
  source?: string;
  value?: string;
  reasonCategory?: string;
  reasonText?: string;
  metadata?: Record<string, unknown>;
}

type PolicyChange =
  | { kind: 'settings'; key: 'applyThreshold' | 'skipThreshold'; from: number; to: number }
  | { kind: 'policy'; key: keyof PolicyConfig; from: number; to: number }
  | { kind: 'voice_note'; category: string; rule: string }
  | { kind: 'source_review'; source: string; action: 'pause_watchlist'; keepRate: number }
  | { kind: 'profile_gap'; requirement: string; action: 'review_profile_fact' }
  | { kind: 'prompt_review'; failed: number; total: number };

@Injectable()
export class LearningService {
  private readonly logger = new Logger(LearningService.name);

  constructor(
    private readonly store: DatabaseStore,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly policy: PolicyService,
  ) {}

  // ── Signal capture ────────────────────────────────────────────────────────

  async recordSignal(input: LearningSignalInput) {
    return this.store.learningSignal.create({
      data: {
        type: input.type,
        jobId: input.jobId,
        source: input.source,
        value: input.value,
        reasonCategory: input.reasonCategory,
        reasonText: input.reasonText,
        metadata: (input.metadata ?? undefined) as any,
      },
    });
  }

  /**
   * Record a human decision (approve/skip/send) together with a frozen regression
   * case. The expected policy action is captured at decision time, so any later
   * policy or prompt change can be replayed against the historical decision.
   */
  async recordDecision(
    job: PipelineJob,
    decision: 'approved' | 'skipped' | 'sent',
    reason?: { category?: string; text?: string },
  ) {
    await this.recordSignal({
      type: decision === 'skipped' ? 'skip' : decision === 'approved' ? 'approve' : 'send',
      jobId: job.id,
      source: job.source,
      value: decision,
      reasonCategory: reason?.category,
      reasonText: reason?.text,
      metadata: { scoreMin: job.score?.score_min ?? null, applyMethod: job.applyMethod ?? null },
    });

    const policy = await this.policy.get();
    const scoreMin = Number(job.score?.score_min ?? 0);
    const scoreMax = Number(job.score?.score_max ?? scoreMin);

    await this.store.regressionCase.create({
      data: {
        jobId: job.id,
        kind: 'decision',
        input: {
          scoreMin,
          scoreMax,
          applyMethod: job.applyMethod ?? job.extraction?.apply?.method ?? 'unknown',
          jobStatus: job.status,
        } as any,
        expected: {
          action: this.policyAction(scoreMin, policy),
          decision,
        } as any,
        policyHash: this.hashPolicy(policy),
      },
    });
  }

  async recordEditSignal(jobId: string, field: string) {
    await this.recordSignal({ type: 'edit', jobId, value: field });
  }

  async recordAnswerSignal(count: number) {
    await this.recordSignal({ type: 'answer', value: String(count), metadata: { count } });
  }

  async recordOutcomeSignal(jobId: string | undefined, classification: string, metadata?: Record<string, unknown>) {
    await this.recordSignal({ type: 'outcome', jobId, value: classification, metadata });
  }

  async listSignals(limit = 100) {
    return this.store.learningSignal.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  }

  // ── Proposal generation ──────────────────────────────────────────────────

  /**
   * Generate measured proposals. Every proposal carries its evidence and the
   * sample size used; nothing is created below the minimum sample size.
   */
  async generateProposals() {
    const [jobs, replies, edits, yields, policy, settings] = await Promise.all([
      this.store.listJobs(),
      this.store.listReplies(),
      this.store.listEditDiffs(),
      this.store.sourceYield.findMany(),
      this.policy.get(),
      this.store.getSettings(),
    ]);

    const existing = await this.store.learningProposal.findMany({
      where: { status: { in: ['proposed', 'approved'] } },
    });
    const created: any[] = [];

    const push = async (input: {
      type: string;
      title: string;
      summary: string;
      evidence: Record<string, unknown>;
      proposedChange: PolicyChange;
      currentValue?: Record<string, unknown>;
      sampleSize: number;
      minSampleSize: number;
    }) => {
      if (input.sampleSize < input.minSampleSize) return;
      if (existing.some((proposal) => proposal.type === input.type && this.sameChange(proposal.proposedChange, input.proposedChange))) return;
      const proposal = await this.store.learningProposal.create({
        data: {
          type: input.type,
          title: input.title,
          summary: input.summary,
          evidence: input.evidence as any,
          proposedChange: input.proposedChange as any,
          currentValue: (input.currentValue ?? undefined) as any,
          sampleSize: input.sampleSize,
          minSampleSize: input.minSampleSize,
          history: [{ at: new Date().toISOString(), action: 'created' }] as any,
        },
      });
      created.push(proposal);
    };

    // (a) Policy/threshold change backed by decision outcomes.
    const replyByJob = new Map<string, any[]>();
    for (const reply of replies) {
      if (!reply.jobId) continue;
      const list = replyByJob.get(reply.jobId) ?? [];
      list.push(reply);
      replyByJob.set(reply.jobId, list);
    }
    const decided = jobs.filter((job) => job.score && ['SENT', 'APPROVED', 'SKIPPED'].includes(job.status));
    const bands = this.buildBands(policy);
    const bandEvidence = bands.map((band) => {
      const bandJobs = decided.filter((job) => {
        const score = Number(job.score?.score_min ?? 0);
        return score >= band.min && score <= band.max;
      });
      const sent = bandJobs.filter((job) => ['SENT', 'APPROVED'].includes(job.status));
      const replied = bandJobs.filter((job) => (replyByJob.get(job.id)?.length ?? 0) > 0);
      return {
        band: band.label,
        min: band.min,
        max: band.max,
        decisions: bandJobs.length,
        sent: sent.length,
        replied: replied.length,
        replyRate: sent.length ? Number((replied.length / sent.length).toFixed(2)) : 0,
        jobIds: bandJobs.slice(0, 10).map((job) => job.id),
      };
    });

    const lowBand = bandEvidence.find((band) => band.band === 'low');
    if (lowBand && lowBand.decisions >= MIN_SAMPLE_SIZES.policy && lowBand.sent >= MIN_SAMPLE_SIZES.policy && lowBand.replied === 0) {
      const to = lowBand.min;
      if (to > settings.skipThreshold) {
        await push({
          type: 'policy_threshold',
          title: 'Raise the skip threshold',
          summary: `Jobs scored ${lowBand.min}–${lowBand.max} were reviewed ${lowBand.decisions} times with no replies. Raising the skip threshold to ${to} stops them reaching review.`,
          evidence: { reason: 'low_band_no_replies', band: lowBand, bands: bandEvidence },
          proposedChange: { kind: 'settings', key: 'skipThreshold', from: settings.skipThreshold, to },
          currentValue: { skipThreshold: settings.skipThreshold },
          sampleSize: lowBand.decisions,
          minSampleSize: MIN_SAMPLE_SIZES.policy,
        });
      }
    }

    const midBand = bandEvidence.find((band) => band.band === 'mid');
    if (midBand && midBand.sent >= MIN_SAMPLE_SIZES.policy && midBand.replied === 0 && policy.midBandMin + 5 < policy.topBandMin) {
      const to = policy.midBandMin + 5;
      await push({
        type: 'policy_threshold',
        title: 'Tighten the middle band',
        summary: `The ${midBand.min}–${midBand.max} band has ${midBand.sent} applications and no replies. Raising its minimum to ${to} moves the weakest roles to review only.`,
        evidence: { reason: 'mid_band_no_replies', band: midBand, bands: bandEvidence },
        proposedChange: { kind: 'policy', key: 'midBandMin', from: policy.midBandMin, to },
        currentValue: { midBandMin: policy.midBandMin },
        sampleSize: midBand.sent,
        minSampleSize: MIN_SAMPLE_SIZES.policy,
      });
    }

    // (b) Voice notes from recurring edits.
    if (edits.length >= MIN_SAMPLE_SIZES.voice) {
      const shorter = edits.filter((edit) => {
        const before = edit.beforeText.trim().split(/\s+/).filter(Boolean).length;
        const after = edit.afterText.trim().split(/\s+/).filter(Boolean).length;
        return before > 0 && after < before * 0.75;
      });
      const needed = Math.max(MIN_SAMPLE_SIZES.voice, Math.ceil(edits.length * 0.6));
      if (shorter.length >= needed) {
        await push({
          type: 'voice_note',
          title: 'Prefer shorter drafts',
          summary: `${shorter.length} of ${edits.length} recent edits cut the draft by more than a quarter. A voice note will keep future drafts tighter.`,
          evidence: {
            reason: 'recurring_trimming',
            editCount: edits.length,
            shorterEdits: shorter.length,
            jobIds: [...new Set(edits.map((edit) => edit.jobId))].slice(0, 10),
            examples: shorter.slice(0, 3).map((edit) => ({
              jobId: edit.jobId,
              field: edit.field,
              before: edit.beforeText.slice(0, 220),
              after: edit.afterText.slice(0, 220),
            })),
          },
          proposedChange: { kind: 'voice_note', category: 'sentence_length', rule: 'Prefer shorter, tighter sentences and trim filler phrasing.' },
          sampleSize: edits.length,
          minSampleSize: MIN_SAMPLE_SIZES.voice,
        });
      }

      const hypeWords = ['passionate', 'excited', 'thrilled', 'world-class', 'synergy', 'dynamic', 'rockstar', 'ninja'];
      const removedCounts = new Map<string, number>();
      for (const edit of edits) {
        for (const word of hypeWords) {
          if (edit.beforeText.toLowerCase().includes(word) && !edit.afterText.toLowerCase().includes(word)) {
            removedCounts.set(word, (removedCounts.get(word) ?? 0) + 1);
          }
        }
      }
      const removed = [...removedCounts.entries()].filter(([, count]) => count >= MIN_SAMPLE_SIZES.voice).map(([word]) => word);
      if (removed.length) {
        await push({
          type: 'voice_note',
          title: 'Avoid recurring hype words',
          summary: `You removed ${removed.join(', ')} from drafts repeatedly. A voice note keeps the habit out of future output.`,
          evidence: { reason: 'recurring_hype_removal', editCount: edits.length, removed: Object.fromEntries(removedCounts) },
          proposedChange: { kind: 'voice_note', category: 'phrase_avoid', rule: `Avoid superlatives/hype words such as: ${removed.join(', ')}` },
          sampleSize: edits.length,
          minSampleSize: MIN_SAMPLE_SIZES.voice,
        });
      }
    }

    // (c) Source changes when yield is poor.
    for (const yieldRow of yields) {
      if (yieldRow.candidatesFound < MIN_SAMPLE_SIZES.source) continue;
      const keepRate = yieldRow.candidatesFound ? yieldRow.kept / yieldRow.candidatesFound : 0;
      if (keepRate >= 0.2 || yieldRow.applied > 0) continue;
      await push({
        type: 'source_change',
        title: `Review the ${yieldRow.source} source`,
        summary: `${yieldRow.source} produced ${yieldRow.candidatesFound} candidates but kept ${yieldRow.kept} (${Math.round(keepRate * 100)}%) with no applications. Its filters or watchlist entry may need attention.`,
        evidence: {
          reason: 'poor_source_yield',
          source: yieldRow.source,
          candidatesFound: yieldRow.candidatesFound,
          kept: yieldRow.kept,
          applied: yieldRow.applied,
          replied: yieldRow.replied,
          keepRate: Number(keepRate.toFixed(2)),
        },
        proposedChange: { kind: 'source_review', source: yieldRow.source, action: 'pause_watchlist', keepRate: Number(keepRate.toFixed(2)) },
        sampleSize: yieldRow.candidatesFound,
        minSampleSize: MIN_SAMPLE_SIZES.source,
      });
      break;
    }

    // (d) Profile gap report.
    const gaps = this.buildGapReport(jobs);
    const topGap = gaps[0];
    if (topGap && topGap.totalBlockedJobs >= MIN_SAMPLE_SIZES.gap) {
      await push({
        type: 'profile_gap',
        title: `Profile gap: ${topGap.requirement}`,
        summary: `“${topGap.requirement}” is marked GAP or UNKNOWN across ${topGap.totalBlockedJobs} scored roles. Adding a confirmed fact, if true, would unlock more applications.`,
        evidence: { reason: 'blocking_gap', gap: topGap, topGaps: gaps.slice(0, 5) },
        proposedChange: { kind: 'profile_gap', requirement: topGap.requirement, action: 'review_profile_fact' },
        sampleSize: topGap.totalBlockedJobs,
        minSampleSize: MIN_SAMPLE_SIZES.gap,
      });
    }

    // (e) Prompt regression results.
    const regression = await this.runRegression('proposal_generation');
    if (regression.total >= MIN_SAMPLE_SIZES.regression && regression.failed > 0) {
      await push({
        type: 'prompt_regression',
        title: 'Prompt regression found decision drift',
        summary: `${regression.failed} of ${regression.total} historical decisions no longer match the current policy or prompt behaviour. Review the regression details before changing prompts.`,
        evidence: { reason: 'regression_failed', runId: regression.id, failed: regression.failed, total: regression.total, details: regression.details },
        proposedChange: { kind: 'prompt_review', failed: regression.failed, total: regression.total },
        sampleSize: regression.total,
        minSampleSize: MIN_SAMPLE_SIZES.regression,
      });
    }

    return { proposals: created, regression };
  }

  async listProposals(status?: string) {
    return this.store.learningProposal.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
    });
  }

  // ── Approval and reversal ────────────────────────────────────────────────

  async approveProposal(id: string) {
    const proposal = await this.store.learningProposal.findUnique({ where: { id } });
    if (!proposal) throw new NotFoundException('Learning proposal not found.');
    if (proposal.status !== 'proposed') throw new BadRequestException(`Only proposed changes can be approved (current status: ${proposal.status}).`);

    const change = proposal.proposedChange as unknown as PolicyChange;
    const appliedChange = await this.applyChange(proposal.type, change);
    const regression = proposal.type === 'policy_threshold' ? await this.runRegression('policy_change') : null;
    const history = [
      ...((proposal.history as any[]) ?? []),
      {
        at: new Date().toISOString(),
        action: 'approved',
        version: proposal.version + 1,
        appliedChange,
        regressionRunId: regression?.id ?? null,
      },
    ];

    const updated = await this.store.learningProposal.update({
      where: { id },
      data: {
        status: 'approved',
        approvedAt: new Date(),
        appliedChange: appliedChange as any,
        version: proposal.version + 1,
        history: history as any,
      },
    });

    await this.audit.record({
      actor: 'user',
      action: 'learning_proposal_approved',
      entity: 'learning_proposal',
      entityId: id,
      details: { type: proposal.type, change, regressionRunId: regression?.id ?? null },
    });

    return { proposal: updated, regression };
  }

  async revertProposal(id: string) {
    const proposal = await this.store.learningProposal.findUnique({ where: { id } });
    if (!proposal) throw new NotFoundException('Learning proposal not found.');
    if (proposal.status !== 'approved') throw new BadRequestException('Only an approved change can be reverted.');

    const change = proposal.proposedChange as unknown as PolicyChange;
    const appliedChange = proposal.appliedChange as Record<string, unknown> | null;
    await this.revertChange(proposal.type, change, appliedChange);
    const history = [
      ...((proposal.history as any[]) ?? []),
      { at: new Date().toISOString(), action: 'reverted', version: proposal.version + 1 },
    ];

    const updated = await this.store.learningProposal.update({
      where: { id },
      data: {
        status: 'reverted',
        revertedAt: new Date(),
        version: proposal.version + 1,
        history: history as any,
      },
    });

    await this.audit.record({
      actor: 'user',
      action: 'learning_proposal_reverted',
      entity: 'learning_proposal',
      entityId: id,
      details: { type: proposal.type, change },
    });

    return updated;
  }

  // ── Weekly report ────────────────────────────────────────────────────────

  async weeklyReport() {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const inPeriod = (value?: string | Date | null) => {
      if (!value) return true;
      const time = value instanceof Date ? value.getTime() : Date.parse(value);
      return !Number.isFinite(time) || time >= cutoff;
    };
    const [allJobs, allReplies, allEdits, policy, llmCalls, yields] = await Promise.all([
      this.store.listJobs(),
      this.store.listReplies(),
      this.store.listEditDiffs(undefined, 10_000),
      this.policy.get(),
      this.store.llmCall.findMany({
        where: { createdAt: { gte: new Date(cutoff) } },
      }),
      this.store.sourceYield.findMany(),
    ]);
    const jobs = allJobs.filter((job) => inPeriod(job.createdAt));
    const replies = allReplies.filter((reply: any) => inPeriod(reply.receivedAt));
    const edits = allEdits.filter((edit: any) => inPeriod(edit.createdAt));

    const replyByJob = new Map<string, any[]>();
    for (const reply of replies) {
      if (!reply.jobId) continue;
      const list = replyByJob.get(reply.jobId) ?? [];
      list.push(reply);
      replyByJob.set(reply.jobId, list);
    }

    const funnel = jobs.reduce<Record<string, number>>((counts, job) => {
      counts[job.status] = (counts[job.status] ?? 0) + 1;
      return counts;
    }, {});

    const replyRateByBand = this.buildBands(policy).map((band) => {
      const bandJobs = jobs.filter((job) => {
        if (!job.score) return false;
        const score = Number(job.score.score_min ?? 0);
        return score >= band.min && score <= band.max && job.status === 'SENT';
      });
      const replied = bandJobs.filter((job) => (replyByJob.get(job.id)?.length ?? 0) > 0).length;
      return {
        band: band.label,
        min: band.min,
        max: band.max,
        sent: bandJobs.length,
        replied,
        replyRate: bandJobs.length ? Number((replied / bandJobs.length).toFixed(2)) : 0,
      };
    });

    const sources = [...new Set(jobs.map((job) => job.source ?? 'manual'))];
    const replyRateBySource = sources.map((source) => {
      const sourceJobs = jobs.filter((job) => (job.source ?? 'manual') === source);
      const sent = sourceJobs.filter((job) => job.status === 'SENT');
      const replied = sent.filter((job) => (replyByJob.get(job.id)?.length ?? 0) > 0).length;
      const yieldRow = yields.find((row) => row.source === source);
      return {
        source,
        jobs: sourceJobs.length,
        sent: sent.length,
        replied,
        replyRate: sent.length ? Number((replied / sent.length).toFixed(2)) : 0,
        yield: yieldRow ? { candidatesFound: yieldRow.candidatesFound, kept: yieldRow.kept, applied: yieldRow.applied, replied: yieldRow.replied } : null,
      };
    });

    const draftJobs = jobs.filter((job) => job.draft);
    const editedJobIds = new Set(edits.map((edit) => edit.jobId));
    const editRate = draftJobs.length ? Number((editedJobIds.size / draftJobs.length).toFixed(2)) : 0;
    const interviews = replies.filter((reply: any) => reply.classification === 'interview_invite' && reply.confirmed).length;
    const rejections = replies.filter((reply: any) => reply.classification === 'rejection' && reply.confirmed).length;

    return {
      generatedAt: new Date().toISOString(),
      periodDays: 7,
      funnel,
      totals: {
        jobs: jobs.length,
        sent: jobs.filter((job) => job.status === 'SENT').length,
        repliedJobs: [...replyByJob.keys()].length,
        interviews,
        rejections,
        editRate,
      },
      replyRateByBand,
      replyRateBySource,
      topGaps: this.buildGapReport(jobs).slice(0, 5),
      quota: {
        calls: llmCalls.length,
        promptTokens: llmCalls.reduce((sum, call) => sum + call.promptTokens, 0),
        outputTokens: llmCalls.reduce((sum, call) => sum + call.outputTokens, 0),
        dailySendCap: policy.dailySendCap,
        byStatus: llmCalls.reduce<Record<string, number>>((counts, call) => {
          counts[call.status] = (counts[call.status] ?? 0) + 1;
          return counts;
        }, {}),
        byModel: llmCalls.reduce<Record<string, number>>((counts, call) => {
          counts[call.model] = (counts[call.model] ?? 0) + 1;
          return counts;
        }, {}),
      },
      policy,
    };
  }

  // ── Regression set ───────────────────────────────────────────────────────

  async runRegression(trigger: string) {
    const [cases, policy] = await Promise.all([
      this.store.regressionCase.findMany({ orderBy: { createdAt: 'asc' }, take: 250 }),
      this.policy.get(),
    ]);

    const results = cases.map((testCase) => {
      const input = testCase.input as Record<string, unknown>;
      const expected = testCase.expected as Record<string, unknown>;
      const actual = this.policyAction(Number(input.scoreMin ?? 0), policy);
      const expectedAction = String(expected.action ?? '');
      return {
        caseId: testCase.id,
        jobId: testCase.jobId,
        expectedAction,
        actualAction: actual,
        decision: expected.decision ?? null,
        pass: expectedAction === actual,
      };
    });

    const failed = results.filter((result) => !result.pass);
    return this.store.regressionRun.create({
      data: {
        trigger,
        status: failed.length ? 'failed' : 'passed',
        total: results.length,
        passed: results.length - failed.length,
        failed: failed.length,
        details: { results: results.slice(0, 50) } as any,
      },
    });
  }

  async listRegressionRuns(limit = 20) {
    return this.store.regressionRun.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  }

  // ── Internals ────────────────────────────────────────────────────────────

  private async applyChange(type: string, change: PolicyChange): Promise<Record<string, unknown>> {
    switch (type) {
      case 'policy_threshold': {
        if (change.kind === 'settings') {
          await this.settings.update({ [change.key]: change.to } as any);
          return { kind: change.kind, key: change.key, from: change.from, to: change.to };
        }
        if (change.kind === 'policy') {
          await this.policy.update({ [change.key]: change.to } as any);
          return { kind: change.kind, key: change.key, from: change.from, to: change.to };
        }
        throw new BadRequestException('Policy proposal is missing a valid change payload.');
      }
      case 'voice_note': {
        if (change.kind !== 'voice_note') throw new BadRequestException('Voice proposal is malformed.');
        const note = await this.store.createVoiceNote({
          category: change.category,
          rule: change.rule,
          status: 'confirmed',
        });
        return { kind: 'voice_note', voiceNoteId: note.id, category: change.category, rule: change.rule };
      }
      case 'source_change': {
        if (change.kind !== 'source_review') throw new BadRequestException('Source proposal is malformed.');
        let watchlistEntryId: string | null = null;
        let activeBefore: boolean | null = null;
        if (change.source.startsWith('watchlist:')) {
          const name = change.source.slice('watchlist:'.length);
          const entry = await this.store.watchlistEntry.findFirst({
            where: { name: { equals: name, mode: 'insensitive' } },
          });
          if (entry) {
            watchlistEntryId = entry.id;
            activeBefore = entry.active;
            await this.store.watchlistEntry.update({ where: { id: entry.id }, data: { active: false } });
          }
        }
        return { kind: 'source_review', source: change.source, watchlistEntryId, activeBefore, reviewed: true };
      }
      case 'profile_gap':
        return { kind: 'profile_gap', acknowledged: true, requirement: change.kind === 'profile_gap' ? change.requirement : null };
      case 'prompt_regression':
        return { kind: 'prompt_review', reviewed: true };
      default:
        throw new BadRequestException(`Unknown proposal type: ${type}`);
    }
  }

  private async revertChange(type: string, change: PolicyChange, applied: Record<string, unknown> | null) {
    if (type === 'policy_threshold') {
      if (change.kind === 'settings') {
        await this.settings.update({ [change.key]: change.from } as any);
        return;
      }
      if (change.kind === 'policy') {
        await this.policy.update({ [change.key]: change.from } as any);
        return;
      }
    }
    if (type === 'voice_note' && applied?.voiceNoteId) {
      await this.store.updateVoiceNoteStatus(String(applied.voiceNoteId), 'rejected');
      return;
    }
    if (type === 'source_change' && applied?.watchlistEntryId && applied?.activeBefore !== false) {
      await this.store.watchlistEntry.update({ where: { id: String(applied.watchlistEntryId) }, data: { active: true } });
    }
  }

  private policyAction(scoreMin: number, policy: PolicyConfig): string {
    if (policy.killSwitch) return 'halted';
    if (scoreMin >= policy.topBandMin) return policy.autoSendTopBand ? 'auto_send' : 'require_approval';
    if (scoreMin >= policy.midBandMin) return policy.autoSendMidBand ? 'auto_send' : 'require_approval';
    if (scoreMin >= policy.lowBandMin) return 'review_queue';
    return 'archive';
  }

  private hashPolicy(policy: PolicyConfig) {
    return Buffer.from(JSON.stringify(policy)).toString('base64url').slice(0, 16);
  }

  private buildBands(policy: PolicyConfig) {
    return [
      { label: 'top', min: policy.topBandMin, max: 100 },
      { label: 'mid', min: policy.midBandMin, max: policy.topBandMin - 1 },
      { label: 'low', min: policy.lowBandMin, max: policy.midBandMin - 1 },
      { label: 'below', min: 0, max: policy.lowBandMin - 1 },
    ];
  }

  private buildGapReport(jobs: PipelineJob[]): ProfileGapEntry[] {
    const map = new Map<string, { requirement: string; kind: string; gapCount: number; unknownCount: number; jobIds: Set<string> }>();
    for (const job of jobs) {
      if (!job.score || !job.extraction) continue;
      const audit = Array.isArray(job.score.audit) ? (job.score.audit as Array<Record<string, unknown>>) : [];
      const requirements = job.extraction.requirements ?? [];
      for (const item of audit) {
        const label = String(item.label ?? '').toUpperCase();
        if (label !== 'GAP' && label !== 'UNKNOWN') continue;
        const reqId = String(item.req_id ?? '');
        const requirement = requirements.find((req) => req.id === reqId);
        const text = requirement?.text || reqId || 'Unspecified requirement';
        const key = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        if (!key) continue;
        const entry = map.get(key) ?? { requirement: text, kind: requirement?.kind ?? 'skill', gapCount: 0, unknownCount: 0, jobIds: new Set<string>() };
        if (label === 'GAP') entry.gapCount += 1;
        if (label === 'UNKNOWN') entry.unknownCount += 1;
        entry.jobIds.add(job.id);
        map.set(key, entry);
      }
    }
    return [...map.values()]
      .map((entry) => ({
        requirement: entry.requirement,
        kind: entry.kind,
        gapCount: entry.gapCount,
        unknownCount: entry.unknownCount,
        totalBlockedJobs: entry.jobIds.size,
        jobIds: [...entry.jobIds],
      }))
      .sort((left, right) => right.totalBlockedJobs - left.totalBlockedJobs || right.gapCount - left.gapCount);
  }

  private sameChange(left: unknown, right: unknown) {
    return JSON.stringify(left) === JSON.stringify(right);
  }
}
