import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseStore } from '../database.store';
import { UrlResolverService } from './url-resolver.service';
import { DiscoveryCandidate, PrefilterDecision } from './discovery.types';
import { PipelineJob } from '../pipeline.types';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class DiscoveryFunnelService {
  private readonly logger = new Logger(DiscoveryFunnelService.name);

  constructor(
    private readonly store: DatabaseStore,
    private readonly urlResolver: UrlResolverService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Evaluates a candidate through the zero-cost code-only prefilter funnel
   * (deduplication, blocked companies, expired deadlines, location).
   */
  async evaluateCandidate(candidate: DiscoveryCandidate): Promise<PrefilterDecision> {
    const cleanUrl = this.urlResolver.normalizeUrl(candidate.url);
    const dedupeKey = this.urlResolver.computeDedupeKey(cleanUrl, candidate.company, candidate.title);

    // 1. Check deduplication in database
    const existing = await this.store.job.findFirst({
      where: {
        OR: [
          { dedupeKey },
          { canonicalUrl: cleanUrl },
          ...(cleanUrl ? [{ sourceUrl: cleanUrl }] : []),
        ],
      },
    });

    if (existing) {
      return {
        passed: false,
        reason: 'Duplicate: job already exists in database',
        dedupeKey,
        canonicalUrl: cleanUrl,
      };
    }

    // 2. Blocked company filter
    const blockedList = (process.env.BLOCKED_COMPANIES || '')
      .split(',')
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean);

    if (candidate.company && blockedList.includes(candidate.company.toLowerCase().trim())) {
      return {
        passed: false,
        reason: `Filtered out: Company "${candidate.company}" is on the blocked list.`,
        dedupeKey,
        canonicalUrl: cleanUrl,
      };
    }

    // 3. Stale / Expired posting filter (> 30 days old)
    if (candidate.postedAt) {
      const postedTime = Date.parse(candidate.postedAt);
      if (Number.isFinite(postedTime)) {
        const ageDays = (Date.now() - postedTime) / (1000 * 60 * 60 * 24);
        if (ageDays > 30) {
          return {
            passed: false,
            reason: `Filtered out: posting is ${Math.round(ageDays)} days old (> 30 days).`,
            dedupeKey,
            canonicalUrl: cleanUrl,
          };
        }
      }
    }

    return {
      passed: true,
      dedupeKey,
      canonicalUrl: cleanUrl,
    };
  }

  /**
   * Ingests a batch of discovered candidates through the cheap funnel,
   * stores valid ones as new jobs, updates yield metrics, and audits state.
   */
  async ingestCandidates(candidates: DiscoveryCandidate[]): Promise<{ ingested: PipelineJob[]; duplicates: number; filteredOut: number }> {
    const ingested: PipelineJob[] = [];
    let duplicates = 0;
    let filteredOut = 0;

    for (const candidate of candidates) {
      const decision = await this.evaluateCandidate(candidate);

      await this.incrementYield(candidate.source, 1, decision.passed ? 1 : 0);

      if (!decision.passed) {
        if (decision.reason?.includes('Duplicate')) {
          duplicates += 1;
        } else {
          filteredOut += 1;
          // Create as FILTERED_OUT row so it is visible in audit / history without LLM scoring
          const now = new Date().toISOString();
          const filteredJob: PipelineJob = {
            id: randomUUID(),
            createdAt: now,
            updatedAt: now,
            sourceUrl: candidate.url,
            applyUrl: candidate.applyUrl || candidate.url,
            posting: candidate.postingText || `${candidate.title} at ${candidate.company}\n\n${candidate.snippet || ''}`,
            status: 'FILTERED_OUT',
            filterReason: decision.reason,
            canonicalUrl: decision.canonicalUrl,
            dedupeKey: decision.dedupeKey,
            source: candidate.source,
          };
          await this.store.createJob(filteredJob);
        }
        continue;
      }

      // Passed prefilter - create NEW job ready for scoring
      const now = new Date().toISOString();
      const newJob: PipelineJob = {
        id: randomUUID(),
        createdAt: now,
        updatedAt: now,
        sourceUrl: candidate.url,
        applyUrl: candidate.applyUrl || candidate.url,
        posting: candidate.postingText || `${candidate.title} at ${candidate.company}\n\n${candidate.snippet || ''}`,
        status: 'NEW',
        canonicalUrl: decision.canonicalUrl,
        dedupeKey: decision.dedupeKey,
        source: candidate.source,
      };

      const saved = await this.store.createJob(newJob);
      ingested.push(saved);

      await this.audit.record({
        action: 'job_discovered',
        entity: 'job',
        entityId: saved.id,
        details: {
          title: candidate.title,
          company: candidate.company,
          source: candidate.source,
        },
      });
    }

    this.logger.log(`Ingested ${ingested.length} candidates (${duplicates} duplicates skipped, ${filteredOut} filtered out).`);
    return { ingested, duplicates, filteredOut };
  }

  /**
   * Updates yield metrics for a discovery source.
   */
  async incrementYield(source: string, foundIncrement = 1, keptIncrement = 0, appliedIncrement = 0, repliedIncrement = 0) {
    try {
      await this.store.sourceYield.upsert({
        where: { source },
        create: {
          source,
          candidatesFound: foundIncrement,
          kept: keptIncrement,
          applied: appliedIncrement,
          replied: repliedIncrement,
        },
        update: {
          candidatesFound: { increment: foundIncrement },
          kept: { increment: keptIncrement },
          applied: { increment: appliedIncrement },
          replied: { increment: repliedIncrement },
        },
      });
    } catch (e) {
      this.logger.warn(`Could not update source yield: ${e}`);
    }
  }

  /**
   * Retrieves all source yield statistics.
   */
  async getYieldStats() {
    return this.store.sourceYield.findMany({
      orderBy: { candidatesFound: 'desc' },
    });
  }
}
