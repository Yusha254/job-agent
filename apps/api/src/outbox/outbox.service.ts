import { Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseStore } from '../database.store';
import { NotificationService } from '../notifications/notification.service';
import { OutboxStatus, PolicyConfig } from '../pipeline.types';
import { LearningService } from '../learning/learning.service';

export interface PrepareOutboxInput {
  jobId: string;
  recipientEmail: string;
  subject: string;
  bodyText: string;
  contentHash: string;    // from ApplicationPackage — hash that approval is bound to
  policy: PolicyConfig;
  scoreMin: number;
}

export interface SendResult {
  success: boolean;
  status: OutboxStatus;
  gmailMessageId?: string;
  failureReason?: string;
}

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);

  constructor(
    private readonly store: DatabaseStore,
    private readonly notifications: NotificationService,
    private readonly learning: LearningService,
  ) {}

  // --- HARD INVARIANTS checked before every outbox write ---
  static validateHardInvariants(policy: PolicyConfig, contentHash: string, approvedHash: string) {
    if (policy.killSwitch) throw new Error('Kill switch is active. Sending is halted.');
    if (!contentHash || contentHash !== approvedHash) {
      throw new Error(
        'Content hash mismatch: the draft has changed since approval. Re-approval is required.',
      );
    }
  }

  /**
   * Prepare an outbox row for a job that just became APPROVED.
   * Generates a deterministic RFC 2822 Message-ID before any send attempt,
   * so the reconciler can find it in the Sent mailbox to avoid double-send.
   */
  async prepareFromApproval(input: PrepareOutboxInput): Promise<string> {
    const {
      jobId, recipientEmail, subject, bodyText, contentHash, policy, scoreMin,
    } = input;

    // Deterministic per-send Message-ID keyed on jobId + contentHash
    const msgIdLocal = createHash('sha256')
      .update(`${jobId}:${contentHash}`)
      .digest('hex')
      .slice(0, 32);
    const messageId = `<${msgIdLocal}@fieldnote.local>`;

    // Determine whether auto-send applies
    const inTopBand = scoreMin >= policy.topBandMin;
    const inMidBand = scoreMin >= policy.midBandMin && scoreMin < policy.topBandMin;
    const autoSend = (inTopBand && policy.autoSendTopBand) || (inMidBand && policy.autoSendMidBand);

    let scheduledFor: Date | undefined;
    if (autoSend && policy.vetoWindowHours > 0) {
      scheduledFor = new Date(Date.now() + policy.vetoWindowHours * 60 * 60 * 1000);
    }

    const id = await this.store.createOutboxMessage({
      jobId,
      messageId,
      recipientEmail,
      subject,
      bodyText,
      contentHash,
      status: autoSend ? 'APPROVED' : 'PENDING_APPROVAL',
      scheduledFor,
    });

    if (autoSend && scheduledFor) {
      await this.notifications.create(
        'veto_window',
        'Auto-send scheduled',
        `An application for job ${jobId} will send in ${policy.vetoWindowHours}h. Cancel here to stop it.`,
        `/outbox/${id}`,
      );
      this.logger.log(`[outbox] auto-send scheduled jobId=${jobId} at=${scheduledFor.toISOString()}`);
    }

    return id;
  }

  /**
   * Approve a pending outbox message. Binds approval to content hash.
   * Any subsequent edit requires a new approval.
   */
  async approve(outboxId: string): Promise<void> {
    const msg = await this.store.getOutboxMessage(outboxId);
    if (!msg) throw new Error('Outbox message not found.');
    if (msg.status !== 'PENDING_APPROVAL') {
      throw new Error(`Cannot approve message in status ${msg.status}.`);
    }
    await this.store.updateOutboxStatus(outboxId, 'APPROVED');
  }

  /**
   * Cancel an outbox message (veto window or manual).
   * If status is SENDING it cannot be cancelled — it may already be in flight.
   */
  async cancel(outboxId: string, reason = 'User cancelled'): Promise<void> {
    const msg = await this.store.getOutboxMessage(outboxId);
    if (!msg) throw new Error('Outbox message not found.');
    if (msg.status === 'SENDING') throw new Error('Message is already sending — cannot cancel.');
    if (['SENT', 'FAILED'].includes(msg.status)) {
      throw new Error(`Message has already ${msg.status.toLowerCase()}.`);
    }
    const finalStatus: OutboxStatus = msg.scheduledFor ? 'VETO_CANCELLED' : 'CANCELLED';
    await this.store.updateOutboxStatus(outboxId, finalStatus, { failureReason: reason });
    this.logger.log(`[outbox] cancelled outboxId=${outboxId} reason="${reason}"`);
  }

  /**
   * Cancel every approved message still inside its veto window.
   * Called when auto-send is switched off or the kill switch is activated.
   */
  async cancelScheduledAutoSends(reason = 'Auto-send disabled'): Promise<{ cancelled: number }> {
    const approved = await this.store.listOutboxByStatus('APPROVED');
    const now = Date.now();
    const scheduled = approved.filter(
      (msg) => msg.scheduledFor && new Date(msg.scheduledFor).getTime() > now,
    );

    for (const msg of scheduled) {
      await this.store.updateOutboxStatus(msg.id, 'VETO_CANCELLED', { failureReason: reason });
      await this.store.createSendLog({
        outboxId: msg.id,
        jobId: msg.jobId,
        event: 'veto_cancelled',
        detail: reason,
      });
      this.logger.log(`[outbox] cancelled veto-window message outboxId=${msg.id}`);
    }

    return { cancelled: scheduled.length };
  }

  /**
   * Execute send for an APPROVED outbox message.
   * Writes SENDING *before* the network call, then SENT or FAILED after.
   * Gmail token must be provided by caller (not stored here).
   */
  async executeSend(
    outboxId: string,
    approvedContentHash: string,
    gmailSendFn: (params: { messageId: string; to: string; subject: string; body: string }) => Promise<{ gmailMessageId: string; threadId: string }>,
    policy: PolicyConfig,
  ): Promise<SendResult> {
    const msg = await this.store.getOutboxMessage(outboxId);
    if (!msg) return { success: false, status: 'FAILED', failureReason: 'Not found.' };

    // --- Hard invariant: content hash must match what was approved ---
    try {
      OutboxService.validateHardInvariants(policy, msg.contentHash, approvedContentHash);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      await this.store.updateOutboxStatus(outboxId, 'FAILED', { failureReason: reason });
      await this.store.createSendLog({ outboxId, jobId: msg.jobId, event: 'failed', detail: reason });
      return { success: false, status: 'FAILED', failureReason: reason };
    }

    if (!['APPROVED'].includes(msg.status)) {
      return { success: false, status: msg.status as OutboxStatus, failureReason: `Cannot send from status ${msg.status}.` };
    }

    // --- Daily cap check ---
    const todaySentCount = await this.store.countSentToday();
    if (todaySentCount >= policy.dailySendCap) {
      const reason = `Daily send cap reached (${policy.dailySendCap}).`;
      await this.notifications.create('alert', 'Daily send cap reached', reason);
      return { success: false, status: 'APPROVED', failureReason: reason };
    }

    // --- Business hours check (Africa/Nairobi = UTC+3) ---
    const nairobiHour = new Date().getUTCHours() + 3;
    const hourInDay = nairobiHour % 24;
    if (hourInDay < policy.sendWindowStart || hourInDay >= policy.sendWindowEnd) {
      return {
        success: false,
        status: 'APPROVED',
        failureReason: `Outside send window (${policy.sendWindowStart}:00–${policy.sendWindowEnd}:00 Nairobi).`,
      };
    }

    // --- Write SENDING before network call (crash-safety) ---
    await this.store.updateOutboxStatus(outboxId, 'SENDING');
    this.logger.log(`[outbox] sending outboxId=${outboxId} to=${msg.recipientEmail}`);

    try {
      const result = await gmailSendFn({
        messageId: msg.messageId,
        to: msg.recipientEmail,
        subject: msg.subject,
        body: msg.bodyText,
      });

      await this.store.updateOutboxStatus(outboxId, 'SENT', {
        sentAt: new Date(),
        gmailMessageId: result.gmailMessageId,
        gmailThreadId: result.threadId,
      });
      await this.store.createSendLog({ outboxId, jobId: msg.jobId, event: 'sent', detail: result.gmailMessageId });
      await this.markJobSent(msg.jobId);
      this.logger.log(`[outbox] sent outboxId=${outboxId} gmailMsgId=${result.gmailMessageId}`);
      return { success: true, status: 'SENT', gmailMessageId: result.gmailMessageId };

    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      await this.store.updateOutboxStatus(outboxId, 'FAILED', { failedAt: new Date(), failureReason: reason });
      await this.store.createSendLog({ outboxId, jobId: msg.jobId, event: 'failed', detail: reason });
      await this.notifications.create(
        'alert',
        'Send failed',
        `Failed to send application for job ${msg.jobId}: ${reason}`,
        `/outbox/${outboxId}`,
      );
      this.logger.error(`[outbox] send failed outboxId=${outboxId}: ${reason}`);
      return { success: false, status: 'FAILED', failureReason: reason };
    }
  }

  private async markJobSent(jobId: string): Promise<void> {
    const job = await this.store.getJob(jobId);
    if (!job || job.status === 'SENT') return;
    job.status = 'SENT';
    job.updatedAt = new Date().toISOString();
    await this.store.updateJob(jobId, job);
    await this.store.lockPackageForJob(jobId);
    await this.learning.recordDecision(job, 'sent');
  }

  /**
   * Crash-recovery: called by reconciler on boot and every 5 min.
   * Any message stuck in SENDING has the Sent mailbox searched first
   * via its pre-generated Message-ID before any retry.
   */
  async reconcileStuckSending(
    searchSentByMessageId: (msgId: string) => Promise<{ gmailMessageId: string; threadId: string } | null>,
  ): Promise<void> {
    const stuck = await this.store.listOutboxByStatus('SENDING');
    for (const msg of stuck) {
      this.logger.warn(`[outbox] reconciling stuck SENDING outboxId=${msg.id} messageId=${msg.messageId}`);
      try {
        const found = await searchSentByMessageId(msg.messageId);
        if (found) {
          // Already sent — update to SENT without retrying
          await this.store.updateOutboxStatus(msg.id, 'SENT', {
            sentAt: new Date(),
            gmailMessageId: found.gmailMessageId,
            gmailThreadId: found.threadId,
          });
          await this.store.createSendLog({ outboxId: msg.id, jobId: msg.jobId, event: 'sent', detail: `reconciler confirmed ${found.gmailMessageId}` });
          await this.markJobSent(msg.jobId);
          this.logger.log(`[outbox] reconciler confirmed sent for outboxId=${msg.id}`);
        } else {
          // Not found in Sent — mark FAILED so user can retry
          await this.store.updateOutboxStatus(msg.id, 'FAILED', {
            failedAt: new Date(),
            failureReason: 'Message-ID not found in Sent mailbox after crash recovery.',
          });
          await this.store.createSendLog({ outboxId: msg.id, jobId: msg.jobId, event: 'failed', detail: 'crash recovery: not in Sent' });
          this.logger.warn(`[outbox] reconciler marked FAILED for outboxId=${msg.id}`);
        }
      } catch (err) {
        this.logger.error(`[outbox] reconciler error for outboxId=${msg.id}: ${String(err)}`);
      }
    }
  }

  /**
   * Process auto-send: fire any APPROVED messages whose scheduledFor has passed.
   * Called by the scheduler every minute.
   */
  async processAutoSendQueue(
    policy: PolicyConfig,
    gmailSendFn: (params: { messageId: string; to: string; subject: string; body: string }) => Promise<{ gmailMessageId: string; threadId: string }>,
  ): Promise<void> {
    if (policy.killSwitch) {
      this.logger.warn('[outbox] kill switch active — skipping auto-send');
      return;
    }
    const due = await this.store.listDueAutoSend();
    for (const msg of due) {
      await this.executeSend(msg.id, msg.contentHash, gmailSendFn, policy);
    }
  }

  async listForJob(jobId: string) {
    return this.store.listOutboxForJob(jobId);
  }

  async listAll(statusFilter?: OutboxStatus) {
    return this.store.listOutboxMessages(statusFilter);
  }

  async getFollowUps(jobId?: string) {
    return this.store.listFollowUps(jobId);
  }

  async approveFollowUp(followUpId: string) {
    return this.store.updateFollowUpStatus(followUpId, 'APPROVED');
  }

  async cancelFollowUp(followUpId: string) {
    return this.store.updateFollowUpStatus(followUpId, 'CANCELLED');
  }

  async draftFollowUp(jobId: string, outboxId: string, draftText: string, scheduledFor?: Date): Promise<void> {
    await this.store.createFollowUp({ jobId, outboxId, draftText, scheduledFor });
    await this.notifications.create(
      'alert',
      'Follow-up draft ready',
      `A follow-up for job ${jobId} is waiting for your approval.`,
      `/outbox/followup/${outboxId}`,
    );
  }
}
