import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { UrlResolutionResult } from './discovery.types';

@Injectable()
export class UrlResolverService {
  private readonly logger = new Logger(UrlResolverService.name);
  private readonly hostLastRequest = new Map<string, number>();
  private readonly userAgent = 'FieldnoteBot/1.0 (+https://github.com/joshua-kyalo/job-agent)';

  /**
   * Generates a deterministic deduplication key for a job posting.
   * Combination of canonical URL (if valid) and normalized (company:title).
   */
  computeDedupeKey(canonicalUrl: string, company: string, title: string): string {
    const cleanUrl = this.normalizeUrl(canonicalUrl);
    if (cleanUrl) {
      return createHash('sha256').update(`url:${cleanUrl}`).digest('hex');
    }
    const cleanCompany = (company || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const cleanTitle = (title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return createHash('sha256').update(`meta:${cleanCompany}:${cleanTitle}`).digest('hex');
  }

  /**
   * Normalizes a URL by stripping tracking queries, anchors, and standardizing hostnames.
   */
  normalizeUrl(rawUrl: string): string {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    try {
      const parsed = new URL(rawUrl);
      // Remove standard tracking parameters
      const trackingParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref', 'source', 'trk', 'tracking'];
      for (const p of trackingParams) {
        parsed.searchParams.delete(p);
      }
      parsed.hash = '';
      return parsed.toString().replace(/\/+$/, '');
    } catch {
      return rawUrl.trim();
    }
  }

  /**
   * Resolves redirects, respects rate limiting per host, and extracts canonical URL / HTML.
   */
  async resolveUrl(url: string, timeoutMs = 15000): Promise<UrlResolutionResult> {
    const normalized = this.normalizeUrl(url);
    let finalUrl = normalized;
    let canonicalUrl = normalized;
    let applyUrl = normalized;
    let html: string | undefined;

    if (!normalized.startsWith('http://') && !normalized.startsWith('https://')) {
      return { canonicalUrl: normalized, applyUrl: normalized, finalUrl: normalized };
    }

    try {
      const host = new URL(normalized).hostname;
      await this.throttleHost(host);

      const response = await fetch(normalized, {
        method: 'GET',
        headers: {
          'User-Agent': this.userAgent,
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'follow',
      });

      finalUrl = this.normalizeUrl(response.url || normalized);
      canonicalUrl = finalUrl;
      applyUrl = finalUrl;

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
        html = await response.text();

        // Extract <link rel="canonical" href="...">
        const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ||
                               html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i);
        if (canonicalMatch && canonicalMatch[1]) {
          try {
            canonicalUrl = this.normalizeUrl(new URL(canonicalMatch[1], finalUrl).toString());
          } catch {
            // keep finalUrl if relative URL fails
          }
        }

        // Detect aggregator apply link redirection (e.g. MyJobMag, BrighterMonday, Fuzu)
        applyUrl = this.extractUnderlyingApplyLink(html, finalUrl) || canonicalUrl;
      }
    } catch (error) {
      this.logger.debug(`Could not resolve external URL ${normalized}: ${(error as Error).message}`);
    }

    return {
      canonicalUrl,
      applyUrl,
      finalUrl,
      html,
    };
  }

  /**
   * Identifies external ATS/company links embedded in job aggregator postings.
   */
  private extractUnderlyingApplyLink(html: string, pageUrl: string): string | null {
    // Look for links to known ATS platforms or direct apply anchors
    const atsMatch = html.match(/https?:\/\/(?:[a-zA-Z0-9-]+\.)?(?:greenhouse\.io|lever\.co|ashbyhq\.com|workday\.com|smartrecruiters\.com|myworkdayjobs\.com)\/[^\s"'<>]+/i);
    if (atsMatch) {
      return this.normalizeUrl(atsMatch[0]);
    }

    // Look for "Apply on Company Site" or "Original Job" links
    const companySiteMatch = html.match(/<a[^>]+href=["']([^"']+)["'][^>]*>(?:Apply on Company Website|View original|Company site)/i);
    if (companySiteMatch && companySiteMatch[1]) {
      try {
        const resolved = new URL(companySiteMatch[1], pageUrl).toString();
        return this.normalizeUrl(resolved);
      } catch {
        // ignore
      }
    }

    return null;
  }

  /**
   * Rate limiting per host: enforces at least 1 second between requests to the same hostname.
   */
  private async throttleHost(host: string, minIntervalMs = 1000): Promise<void> {
    const lastTime = this.hostLastRequest.get(host) || 0;
    const now = Date.now();
    const elapsed = now - lastTime;
    if (elapsed < minIntervalMs) {
      const waitTime = minIntervalMs - elapsed;
      await new Promise((r) => setTimeout(r, waitTime));
    }
    this.hostLastRequest.set(host, Date.now());
  }
}
