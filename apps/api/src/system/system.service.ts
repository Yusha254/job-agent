import { Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { DatabaseStore } from '../database.store';

@Injectable()
export class SystemService {
  private readonly logger = new Logger(SystemService.name);
  private redis: Redis | null = null;

  constructor(private readonly store: DatabaseStore) {
    this.initRedis();
  }

  private initRedis() {
    try {
      const redisUrl = process.env.REDIS_URL || `redis://${process.env.REDIS_HOST ?? 'localhost'}:${process.env.REDIS_PORT ?? 6379}`;
      this.redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        enableReadyCheck: false,
        lazyConnect: true,
      });
      this.redis.connect().catch((e) => {
        this.logger.warn(`Redis connection check warning: ${e.message}`);
      });
    } catch (e) {
      this.logger.warn(`Redis client initialization error: ${e}`);
    }
  }

  async healthCheck() {
    let dbStatus = 'down';
    try {
      await this.store.$queryRaw`SELECT 1`;
      dbStatus = 'healthy';
    } catch (e) {
      dbStatus = `unhealthy: ${(e as Error).message}`;
    }

    let redisStatus = 'down';
    try {
      if (this.redis) {
        const ping = await this.redis.ping();
        redisStatus = ping === 'PONG' ? 'healthy' : 'unexpected response';
      }
    } catch (e) {
      redisStatus = `unhealthy: ${(e as Error).message}`;
    }

    const geminiKeyConfigured = Boolean(process.env.LLM_API_KEY && process.env.LLM_API_KEY.trim().length > 0);
    const gmailConfigured = Boolean(
      process.env.GMAIL_ACCESS_TOKEN ||
        (process.env.GMAIL_CLIENT_ID &&
          process.env.GMAIL_CLIENT_SECRET &&
          process.env.GMAIL_REFRESH_TOKEN),
    );

    return {
      status: dbStatus === 'healthy' ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      services: {
        database: dbStatus,
        redis: redisStatus,
        llmKeyConfigured: geminiKeyConfigured,
        gmailConfigured,
      },
    };
  }

  async listRuns(limit = 50) {
    return this.store.run.findMany({
      orderBy: { startedAt: 'desc' },
      take: limit,
    });
  }

  async listDeadLetters() {
    return this.store.job.findMany({
      where: {
        OR: [
          { status: 'FAILED' },
          { error: { not: null } },
        ],
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async listLedger(limit = 100) {
    return this.store.llmCall.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async retryJob(id: string) {
    const job = await this.store.job.findUnique({ where: { id } });
    if (!job) return null;
    await this.store.job.update({
      where: { id },
      data: {
        status: 'NEW',
        error: null,
      },
    });
    return { ok: true, id };
  }
}
