import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DatabaseStore } from '../database.store';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../outbox/outbox.service';
import { PolicyService } from '../outbox/policy.service';
import { GmailTransportService } from '../outbox/gmail-transport.service';
import { MailSyncService } from '../replies/mail-sync.service';
import { ReplyClassifierService } from '../replies/reply-classifier.service';

// Statuses that represent in-flight automation or an outbox item awaiting delivery.
// Human-waiting states (AWAITING_ANSWERS, AWAITING_APPROVAL, HANDOFF) are intentionally
// excluded so the reconciler does not create empty run records every five minutes.
const ACTIVE_STATUSES = ['NEW', 'EXTRACTED', 'SCORED', 'DRAFTED', 'APPROVED'];

@Injectable()
export class ReconcilerService implements OnModuleInit {
  private readonly logger = new Logger(ReconcilerService.name);

  constructor(
    private readonly store: DatabaseStore,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly policy: PolicyService,
    private readonly gmail: GmailTransportService,
    private readonly mailSync: MailSyncService,
    private readonly classifier: ReplyClassifierService,
  ) {}

  async onModuleInit() {
    this.logger.log('Starting boot-time reconciliation scan...');
    await this.reconcile('boot');
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async scheduledReconcile() {
    this.logger.log('Running periodic reconciliation scan...');
    await this.reconcile('cron');
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async scheduledOutboxTick() {
    try {
      const policy = await this.policy.get();
      if (policy.killSwitch) return;
      if (!this.gmail.configured()) return;
      await this.outbox.processAutoSendQueue(policy, (params) => this.gmail.sendEmail(params));
    } catch (err) {
      this.logger.error(`Outbox tick failed: ${err}`);
    }
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async scheduledMailSync() {
    if (!this.gmail.configured()) return;
    try {
      const sent = await this.store.listOutboxMessages('SENT');
      const sentMailIds = new Set(
        sent.map((message) => message.gmailMessageId).filter((id): id is string => Boolean(id)),
      );
      const threadIds = [
        ...new Set(sent.map((message) => message.gmailThreadId).filter((id): id is string => Boolean(id))),
      ].slice(0, 25);
      const ownAddress = (process.env.GMAIL_FROM ?? process.env.GMAIL_SENDING_ADDRESS ?? '').toLowerCase();
      let ingested = 0;

      for (const threadId of threadIds) {
        const messages = await this.gmail.getThreadMessages(threadId);
        for (const message of messages) {
          if (sentMailIds.has(message.gmailMessageId)) continue;
          if (ownAddress && message.fromAddress === ownAddress) continue;
          const result = await this.mailSync.ingest(message);
          if (result.duplicate) continue;
          ingested += 1;
          try {
            await this.classifier.classify(result.replyId);
          } catch (err) {
            this.logger.warn(`Reply classification failed for ${result.replyId}: ${String(err)}`);
          }
        }
      }

      if (ingested > 0) this.logger.log(`Mail sync ingested ${ingested} new reply message(s).`);
    } catch (err) {
      this.logger.error(`Mail sync failed: ${String(err)}`);
    }
  }

  /**
   * Scans Postgres for non-terminal work and ensures runs and queues are synchronized.
   * Deterministic job IDs allow Redis to be flushed and safely re-enqueued without duplication.
   */
  async reconcile(trigger: string): Promise<{ scanned: number; reconciled: number }> {
    try {
      const nonTerminalJobs = await this.store.job.findMany({
        where: {
          status: { in: ACTIVE_STATUSES },
        },
        orderBy: { updatedAt: 'asc' },
      });

      // Reconcile any outbox messages stuck in SENDING (crash recovery).
      // Never mark a message failed without first checking Gmail's Sent mailbox.
      if (this.gmail.configured()) {
        await this.outbox.reconcileStuckSending((messageId) => this.gmail.findSentByMessageId(messageId));
      } else {
        const stuck = await this.store.listOutboxByStatus('SENDING');
        if (stuck.length > 0) {
          this.logger.warn(
            `Found ${stuck.length} outbox message(s) in SENDING but Gmail is not configured; leaving them for manual review.`,
          );
        }
      }

      if (nonTerminalJobs.length === 0) {
        return { scanned: 0, reconciled: 0 };
      }

      // Create a Run entry to track reconciliation batch
      const run = await this.store.run.create({
        data: {
          trigger: `reconciler_${trigger}`,
          status: 'running',
        },
      });

      let count = 0;
      for (const job of nonTerminalJobs) {
        // Associate runId if not present
        if (!job.runId) {
          await this.store.job.update({
            where: { id: job.id },
            data: { runId: run.id },
          });
        }
        count += 1;
      }

      await this.store.run.update({
        where: { id: run.id },
        data: {
          status: 'completed',
          completedAt: new Date(),
        },
      });

      this.logger.log(`Reconciled ${count} non-terminal job(s) from Postgres source of truth.`);

      await this.audit.record({
        action: 'reconcile',
        entity: 'system',
        entityId: run.id,
        details: { count, trigger },
      });

      return { scanned: nonTerminalJobs.length, reconciled: count };
    } catch (error) {
      this.logger.error(`Reconciliation failed: ${error}`);
      return { scanned: 0, reconciled: 0 };
    }
  }
}
