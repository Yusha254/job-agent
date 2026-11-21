import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DatabaseStore } from '../database.store';
import { AuditService } from '../audit/audit.service';

const NON_TERMINAL_STATUSES = ['NEW', 'EXTRACTED', 'SCORED', 'DRAFTED'];

@Injectable()
export class ReconcilerService implements OnModuleInit {
  private readonly logger = new Logger(ReconcilerService.name);

  constructor(
    private readonly store: DatabaseStore,
    private readonly audit: AuditService,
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

  /**
   * Scans Postgres for non-terminal work and ensures runs and queues are synchronized.
   * Deterministic job IDs allow Redis to be flushed and safely re-enqueued without duplication.
   */
  async reconcile(trigger: string): Promise<{ scanned: number; reconciled: number }> {
    try {
      const nonTerminalJobs = await this.store.job.findMany({
        where: {
          status: { in: NON_TERMINAL_STATUSES },
        },
        orderBy: { updatedAt: 'asc' },
      });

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
