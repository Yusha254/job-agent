import { Injectable, Logger } from '@nestjs/common';
import { DatabaseStore } from '../database.store';

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(private readonly store: DatabaseStore) {}

  async create(type: string, title: string, message: string, link?: string) {
    try {
      return await this.store.inAppNotification.create({
        data: {
          type,
          title,
          message,
          link,
        },
      });
    } catch (e) {
      this.logger.error(`Failed to create notification: ${e}`);
      return null;
    }
  }

  async list(unreadOnly = false, limit = 50) {
    return this.store.inAppNotification.findMany({
      where: unreadOnly ? { read: false } : {},
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async markRead(id: string) {
    return this.store.inAppNotification.update({
      where: { id },
      data: { read: true },
    });
  }

  async markAllRead() {
    return this.store.inAppNotification.updateMany({
      where: { read: false },
      data: { read: true },
    });
  }

  /**
   * Generates or refreshes the daily digest and checks for upcoming deadline risks (< 48h).
   */
  async checkAlertsAndDigest(): Promise<{ readyCount: number; deadlineRisks: number }> {
    const jobs = await this.store.listJobs();
    const readyJobs = jobs.filter((j) => ['AWAITING_APPROVAL', 'APPROVED', 'SCORED'].includes(j.status));
    const now = Date.now();

    // 1. Check for deadline risks (unhandled jobs with deadline within 48h)
    let deadlineRisks = 0;
    for (const job of jobs) {
      if (!['SENT', 'SKIPPED', 'REJECTED', 'FILTERED_OUT'].includes(job.status)) {
        const deadlineStr = (job.extraction as any)?.deadline;
        if (deadlineStr) {
          const deadline = Date.parse(deadlineStr);
          if (Number.isFinite(deadline)) {
            const hoursLeft = (deadline - now) / (1000 * 60 * 60);
            if (hoursLeft > 0 && hoursLeft <= 48) {
              deadlineRisks += 1;
              const company = (job.extraction as any)?.company || 'Role';
              await this.create(
                'deadline_risk',
                `Deadline Alert: ${company}`,
                `Application for ${company} is due in ${Math.round(hoursLeft)} hours.`,
                `/job/${job.id}`,
              );
            }
          }
        }
      }
    }

    // 2. Generate Digest notification if there are ready packages
    if (readyJobs.length > 0) {
      await this.create(
        'digest',
        `Daily Digest: ${readyJobs.length} package(s) ready`,
        `You have ${readyJobs.length} application package(s) waiting for your review and approval.`,
        '#digest',
      );
    }

    return {
      readyCount: readyJobs.length,
      deadlineRisks,
    };
  }
}
