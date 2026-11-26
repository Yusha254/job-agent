import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DatabaseStore } from '../database.store';
import { UrlResolverService } from './url-resolver.service';
import { DiscoveryCandidate } from './discovery.types';

@Injectable()
export class WatchlistService {
  private readonly logger = new Logger(WatchlistService.name);

  constructor(
    private readonly store: DatabaseStore,
    private readonly urlResolver: UrlResolverService,
  ) {}

  /**
   * Scans all active watchlist entries. Uses ATS JSON endpoints when available,
   * otherwise checks ETag/Last-Modified and content-hash diffing.
   */
  async scanAll(): Promise<DiscoveryCandidate[]> {
    const entries = await this.store.watchlistEntry.findMany({
      where: { active: true },
    });

    const candidates: DiscoveryCandidate[] = [];
    for (const entry of entries) {
      try {
        const found = await this.scanEntry(entry);
        candidates.push(...found);
      } catch (error) {
        this.logger.error(`Error scanning watchlist entry ${entry.name} (${entry.url}): ${(error as Error).message}`);
      }
    }

    return candidates;
  }

  /**
   * Scans a single watchlist entry.
   */
  async scanEntry(entry: {
    id: string;
    name: string;
    url: string;
    atsType?: string | null;
    lastHash?: string | null;
    lastEtag?: string | null;
  }): Promise<DiscoveryCandidate[]> {
    const cleanUrl = this.urlResolver.normalizeUrl(entry.url);
    const ats = entry.atsType || this.detectAtsType(cleanUrl);

    if (ats === 'greenhouse') {
      return this.scanGreenhouse(entry, cleanUrl);
    }
    if (ats === 'lever') {
      return this.scanLever(entry, cleanUrl);
    }
    if (ats === 'ashby') {
      return this.scanAshby(entry, cleanUrl);
    }

    // Generic career page diffing
    return this.scanGenericPage(entry, cleanUrl);
  }

  /**
   * Detects ATS type from URL structure.
   */
  detectAtsType(url: string): 'greenhouse' | 'lever' | 'ashby' | 'generic' {
    const lower = url.toLowerCase();
    if (lower.includes('greenhouse.io')) return 'greenhouse';
    if (lower.includes('lever.co')) return 'lever';
    if (lower.includes('ashbyhq.com')) return 'ashby';
    return 'generic';
  }

  /**
   * Scans a Greenhouse job board via public JSON API.
   */
  private async scanGreenhouse(entry: { id: string; name: string }, url: string): Promise<DiscoveryCandidate[]> {
    // boards.greenhouse.io/{boardToken} or greenhouse.io/{boardToken}
    const tokenMatch = url.match(/greenhouse\.io\/(?:embed\/job_board\?for=)?([^/?#]+)/i);
    const boardToken = tokenMatch ? tokenMatch[1] : '';
    if (!boardToken) return [];

    const apiUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs?content=true`;
    const response = await fetch(apiUrl, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) return [];

    const data = await response.json() as { jobs?: Array<{ id: number; title: string; absolute_url: string; updated_at: string; content?: string; location?: { name: string } }> };
    const candidates: DiscoveryCandidate[] = [];

    for (const job of data.jobs || []) {
      candidates.push({
        sourceId: `greenhouse-${boardToken}-${job.id}`,
        source: 'watchlist',
        title: job.title,
        company: entry.name,
        url: this.urlResolver.normalizeUrl(job.absolute_url),
        applyUrl: this.urlResolver.normalizeUrl(job.absolute_url),
        postedAt: job.updated_at,
        postingText: job.content ? job.content.replace(/<[^>]+>/g, ' ').slice(0, 4000) : undefined,
      });
    }

    await this.updateEntryChecked(entry.id);
    return candidates;
  }

  /**
   * Scans a Lever job board via public JSON API.
   */
  private async scanLever(entry: { id: string; name: string }, url: string): Promise<DiscoveryCandidate[]> {
    // jobs.lever.co/{site}
    const siteMatch = url.match(/lever\.co\/([^/?#]+)/i);
    const site = siteMatch ? siteMatch[1] : '';
    if (!site) return [];

    const apiUrl = `https://api.lever.co/v0/postings/${encodeURIComponent(site)}?mode=json`;
    const response = await fetch(apiUrl, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) return [];

    const data = await response.json() as Array<{ id: string; text: string; hostedUrl: string; applyUrl: string; createdAt: number; descriptionPlain?: string }>;
    const candidates: DiscoveryCandidate[] = [];

    for (const job of data) {
      candidates.push({
        sourceId: `lever-${site}-${job.id}`,
        source: 'watchlist',
        title: job.text,
        company: entry.name,
        url: this.urlResolver.normalizeUrl(job.hostedUrl),
        applyUrl: this.urlResolver.normalizeUrl(job.applyUrl || job.hostedUrl),
        postedAt: new Date(job.createdAt).toISOString(),
        postingText: (job.descriptionPlain || '').slice(0, 4000),
      });
    }

    await this.updateEntryChecked(entry.id);
    return candidates;
  }

  /**
   * Scans an Ashby job board via public JSON API.
   */
  private async scanAshby(entry: { id: string; name: string }, url: string): Promise<DiscoveryCandidate[]> {
    // jobs.ashbyhq.com/{org}
    const orgMatch = url.match(/ashbyhq\.com\/([^/?#]+)/i);
    const org = orgMatch ? orgMatch[1] : '';
    if (!org) return [];

    const apiUrl = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(org)}`;
    const response = await fetch(apiUrl, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) return [];

    const data = await response.json() as { jobs?: Array<{ id: string; title: string; jobUrl: string; publishedAt: string }> };
    const candidates: DiscoveryCandidate[] = [];

    for (const job of data.jobs || []) {
      candidates.push({
        sourceId: `ashby-${org}-${job.id}`,
        source: 'watchlist',
        title: job.title,
        company: entry.name,
        url: this.urlResolver.normalizeUrl(job.jobUrl),
        applyUrl: this.urlResolver.normalizeUrl(job.jobUrl),
        postedAt: job.publishedAt,
      });
    }

    await this.updateEntryChecked(entry.id);
    return candidates;
  }

  /**
   * Scans a generic career page using ETag / Last-Modified and content-hash diffing.
   */
  private async scanGenericPage(
    entry: { id: string; name: string; lastHash?: string | null; lastEtag?: string | null },
    url: string,
  ): Promise<DiscoveryCandidate[]> {
    const headers: Record<string, string> = {
      'User-Agent': 'FieldnoteBot/1.0 (+https://github.com/joshua-kyalo/job-agent)',
      Accept: 'text/html,application/xhtml+xml',
    };
    if (entry.lastEtag) {
      headers['If-None-Match'] = entry.lastEtag;
    }

    const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
    if (response.status === 304) {
      this.logger.debug(`Watchlist entry ${entry.name} unchanged (HTTP 304 Not Modified).`);
      await this.updateEntryChecked(entry.id);
      return [];
    }

    if (!response.ok) return [];

    const html = await response.text();
    const newEtag = response.headers.get('etag');
    const contentHash = createHash('sha256').update(html).digest('hex');

    if (entry.lastHash && entry.lastHash === contentHash) {
      this.logger.debug(`Watchlist entry ${entry.name} unchanged (content hash match).`);
      await this.updateEntryChecked(entry.id);
      return [];
    }

    this.logger.log(`Career page content changed for ${entry.name}. Extracting candidate listings...`);

    // Extract links resembling job postings
    const linkRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const candidates: DiscoveryCandidate[] = [];
    const seen = new Set<string>();

    for (const match of html.matchAll(linkRegex)) {
      const href = match[1];
      const anchorText = match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

      // Check if text or href looks like a job posting
      const isJobLink = /(?:engineer|developer|manager|specialist|designer|intern|lead|architect|analyst)/i.test(anchorText) ||
                        /\/(?:job|jobs|careers|positions)\//i.test(href);

      if (isJobLink && anchorText.length >= 4 && anchorText.length <= 80) {
        try {
          const resolvedUrl = this.urlResolver.normalizeUrl(new URL(href, url).toString());
          if (seen.has(resolvedUrl)) continue;
          seen.add(resolvedUrl);

          candidates.push({
            sourceId: `page-${entry.id}-${candidates.length + 1}`,
            source: 'watchlist',
            title: anchorText,
            company: entry.name,
            url: resolvedUrl,
            postedAt: new Date().toISOString(),
          });
        } catch {
          // ignore invalid relative URLs
        }
      }
    }

    await this.updateEntryChecked(entry.id, contentHash, newEtag || undefined);
    return candidates;
  }

  private async updateEntryChecked(id: string, hash?: string, etag?: string) {
    try {
      await this.store.watchlistEntry.update({
        where: { id },
        data: {
          lastCheckedAt: new Date(),
          ...(hash ? { lastHash: hash } : {}),
          ...(etag ? { lastEtag: etag } : {}),
        },
      });
    } catch {
      // ignore
    }
  }
}
