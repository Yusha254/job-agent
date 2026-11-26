import { Injectable, Logger } from '@nestjs/common';
import { EmailMessage, AlertEmailParser } from './alert-parser.interface';
import { LinkedInAlertParser } from './linkedin-alert.parser';
import { GlassdoorAlertParser } from './glassdoor-alert.parser';
import { IndeedAlertParser } from './indeed-alert.parser';
import { DiscoveryCandidate } from '../discovery.types';
import { DatabaseStore } from '../../database.store';
import { LlmGateway } from '../../llm/llm-gateway.service';

@Injectable()
export class GmailAlertService {
  private readonly logger = new Logger(GmailAlertService.name);
  private readonly parsers: AlertEmailParser[];

  constructor(
    private readonly store: DatabaseStore,
    private readonly linkedInParser: LinkedInAlertParser,
    private readonly glassdoorParser: GlassdoorAlertParser,
    private readonly indeedParser: IndeedAlertParser,
    private readonly llm: LlmGateway,
  ) {
    this.parsers = [this.linkedInParser, this.glassdoorParser, this.indeedParser];
  }

  /**
   * Scopes inbound messages: checks if an email matches configured sender or label filters.
   * If not matched, returns false and the email is completely ignored.
   */
  async matchesMailboxFilters(email: EmailMessage): Promise<boolean> {
    const configs = await this.store.mailboxConfig.findMany({
      where: { active: true },
    });

    if (configs.length === 0) {
      // Default allowed alert sender domains
      const defaultSenders = ['linkedin.com', 'glassdoor.com', 'indeed.com', 'jobalerts', 'notifications'];
      const senderLower = (email.sender || '').toLowerCase();
      return defaultSenders.some((domain) => senderLower.includes(domain));
    }

    const sender = (email.sender || '').toLowerCase();
    const labels = (email.labels || []).map((l) => l.toLowerCase());

    for (const config of configs) {
      if (config.senderFilters.length > 0) {
        const matchesSender = config.senderFilters.some((f) => sender.includes(f.toLowerCase()));
        if (matchesSender) return true;
      }
      if (config.labelFilters.length > 0) {
        const matchesLabel = config.labelFilters.some((l) => labels.includes(l.toLowerCase()));
        if (matchesLabel) return true;
      }
    }

    return false;
  }

  /**
   * Ingests an email message, extracts candidate job listings deterministically,
   * or safely falls back for unrecognized alerts matching filters.
   */
  async parseEmail(email: EmailMessage): Promise<DiscoveryCandidate[]> {
    const isMatched = await this.matchesMailboxFilters(email);
    if (!isMatched) {
      this.logger.debug(`Ignoring email from ${email.sender} - does not match configured alert filters.`);
      return [];
    }

    // Try deterministic parsers first (LinkedIn, Glassdoor, Indeed)
    for (const parser of this.parsers) {
      if (parser.canParse(email)) {
        this.logger.log(`Using deterministic parser (${parser.senderDomain}) for email: ${email.subject}`);
        return parser.parse(email);
      }
    }

    // Fallback parser for unrecognized alert formats: extract job links heuristically
    return this.parseGenericAlertEmail(email);
  }

  /**
   * Fallback heuristic parser for unrecognized alert email senders.
   */
  private async parseGenericAlertEmail(email: EmailMessage): Promise<DiscoveryCandidate[]> {
    const content = email.html || email.text || '';
    const linkRegex = /https?:\/\/[^\s"'<>]+(?:\/job\/|\/jobs\/|\/careers\/|jobId=|posting)[^\s"'<>]*/gi;
    const matches = [...content.matchAll(linkRegex)];

    const candidates: DiscoveryCandidate[] = [];
    const seen = new Set<string>();
    let count = 0;

    for (const match of matches) {
      const url = match[0].split('?')[0];
      if (seen.has(url)) continue;
      seen.add(url);
      count += 1;

      candidates.push({
        sourceId: `email-${email.id}-${count}`,
        source: 'gmail:alerts',
        title: 'Job Opportunity',
        company: email.sender.replace(/<[^>]+>/g, '').trim() || 'Company via Alert',
        url,
        snippet: (email.snippet || '').slice(0, 200),
        postedAt: email.date || new Date().toISOString(),
      });
    }

    return candidates;
  }
}
