import { Injectable, Logger } from '@nestjs/common';
import { DatabaseStore } from '../database.store';

export interface AuditParams {
  actor?: string; // 'user' | 'system'
  action: string; // 'state_transition' | 'approval' | 'settings_change' | 'send' | 'login'
  entity: string; // 'job' | 'profile' | 'settings' | 'outbox' | 'auth'
  entityId?: string;
  details?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly store: DatabaseStore) {}

  async record(params: AuditParams): Promise<void> {
    try {
      await this.store.auditEvent.create({
        data: {
          actor: params.actor ?? 'system',
          action: params.action,
          entity: params.entity,
          entityId: params.entityId,
          details: params.details as any,
        },
      });
    } catch (error) {
      this.logger.error(`Failed to record audit event: ${error}`);
    }
  }

  async list(limit = 100, offset = 0) {
    return this.store.auditEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
  }
}
