import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseStore } from '../database.store';
import { DocumentReader, UploadedDocument } from '../document-reader';
import { UrlResolverService } from './url-resolver.service';
import { DiscoveryFunnelService } from './discovery-funnel.service';
import { JobPipelineService } from '../job-pipeline.service';
import { PipelineJob } from '../pipeline.types';

export interface QuickCaptureInput {
  url?: string;
  applyUrl?: string;
  text?: string;
  file?: UploadedDocument;
  autoProcess?: boolean;
}

@Injectable()
export class QuickCaptureService {
  private readonly logger = new Logger(QuickCaptureService.name);

  constructor(
    private readonly store: DatabaseStore,
    private readonly documents: DocumentReader,
    private readonly urlResolver: UrlResolverService,
    private readonly funnel: DiscoveryFunnelService,
    private readonly pipeline: JobPipelineService,
  ) {}

  /**
   * Interactive priority quick capture for screenshots, pasted URLs, uploaded documents, or raw text.
   */
  async capture(input: QuickCaptureInput): Promise<PipelineJob> {
    let posting = (input.text || '').trim();
    let sourceUrl = (input.url || '').trim();
    let applyUrl = (input.applyUrl || '').trim();
    let attachmentName: string | undefined;

    // 1. Process uploaded document or screenshot
    if (input.file) {
      attachmentName = input.file.originalname;
      this.logger.log(`Processing quick capture attachment: ${attachmentName}`);
      posting = await this.documents.read(input.file);
    }

    // 2. If URL provided but no text or minimal text, fetch and extract posting from the link
    if (sourceUrl && posting.length < 50) {
      this.logger.log(`Resolving and fetching contents for quick capture URL: ${sourceUrl}`);
      const resolved = await this.urlResolver.resolveUrl(sourceUrl);
      sourceUrl = resolved.finalUrl;
      applyUrl = applyUrl || resolved.applyUrl;

      if (resolved.html) {
        // Strip scripts, styles, and extract text
        const cleanText = resolved.html
          .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
          .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (cleanText.length > 100) {
          posting = cleanText.slice(0, 15000);
        }
      }
    }

    if (!posting) {
      throw new BadRequestException('Provide posting text, a valid URL, or upload a supported document/screenshot.');
    }

    const cleanCanonical = this.urlResolver.normalizeUrl(sourceUrl);
    const dedupeKey = this.urlResolver.computeDedupeKey(cleanCanonical, '', posting.slice(0, 100));

    // 3. Deduplication check
    const existing = await this.store.job.findFirst({
      where: {
        OR: [
          { dedupeKey },
          ...(cleanCanonical ? [{ canonicalUrl: cleanCanonical }, { sourceUrl: cleanCanonical }] : []),
        ],
      },
    });

    if (existing) {
      this.logger.log(`Quick capture matched existing job: ${existing.id}`);
      const found = await this.store.getJob(existing.id);
      return found ?? (existing as any);
    }

    // 4. Create new job in database
    const now = new Date().toISOString();
    const job: PipelineJob = {
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      sourceUrl: cleanCanonical,
      applyUrl: applyUrl || cleanCanonical,
      posting,
      attachmentName,
      status: 'NEW',
      canonicalUrl: cleanCanonical,
      dedupeKey,
      source: 'manual',
    };

    const saved = await this.store.createJob(job);
    await this.funnel.incrementYield('manual', 1, 1);

    // 5. Interactive priority pipeline progression: auto-extract and auto-score
    if (input.autoProcess !== false) {
      try {
        this.logger.log(`Interactive priority lane: extracting and scoring captured job ${saved.id}...`);
        await this.pipeline.extract(saved.id);
        const scoredJob = await this.pipeline.score(saved.id);
        return scoredJob;
      } catch (err) {
        this.logger.warn(`Could not auto-process job ${saved.id} immediately: ${err}`);
      }
    }

    return saved;
  }
}
