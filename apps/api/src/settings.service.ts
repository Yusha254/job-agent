import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseStore } from './database.store';
import { UserSettings } from './pipeline.types';
import { AuditService } from './audit/audit.service';

@Injectable()
export class SettingsService {
  constructor(
    private readonly store: DatabaseStore,
    private readonly audit: AuditService,
  ) {}

  get() {
    return this.store.getSettings();
  }

  async getHistory(limit = 20) {
    return this.store.settingChange.findMany({
      orderBy: { changedAt: 'desc' },
      take: limit,
    });
  }

  async update(input: Partial<UserSettings>, author = 'user') {
    const current = await this.store.getSettings();
    const next = { ...current, ...input, weights: { ...current.weights, ...input.weights } };
    if (!next.name.trim() || !next.homeCountry.trim()) throw new BadRequestException('Name and home country are required.');
    if (!Number.isFinite(next.skipThreshold) || !Number.isFinite(next.applyThreshold)
      || next.skipThreshold < 0 || next.skipThreshold > 100
      || next.applyThreshold < 0 || next.applyThreshold > 100
      || next.skipThreshold >= next.applyThreshold) {
      throw new BadRequestException('Use thresholds from 0 to 100, with the skip threshold lower than the apply threshold.');
    }
    const weightTotal = Object.values(next.weights).reduce((sum, weight) => sum + weight, 0);
    if (Object.values(next.weights).some((weight) => !Number.isFinite(weight) || weight < 0) || Math.abs(weightTotal - 100) > 0.0001) {
      throw new BadRequestException('Score weights must be non-negative and add up to 100.');
    }

    const saved = await this.store.saveSettings(next);

    // Compute and record diff
    const diff: Record<string, { before: unknown; after: unknown }> = {};
    for (const key of Object.keys(next) as Array<keyof UserSettings>) {
      if (JSON.stringify(current[key]) !== JSON.stringify(next[key])) {
        diff[key] = { before: current[key], after: next[key] };
      }
    }

    if (Object.keys(diff).length > 0) {
      try {
        await this.store.settingChange.create({
          data: {
            author,
            diff: diff as any,
          },
        });
        await this.audit.record({
          actor: author,
          action: 'settings_update',
          entity: 'settings',
          details: { diff },
        });
      } catch {
        // Continue even if settingChange table isn't migrated yet
      }
    }

    return saved;
  }
}
