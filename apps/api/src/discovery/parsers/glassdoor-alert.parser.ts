import { Injectable } from '@nestjs/common';
import { AlertEmailParser, EmailMessage } from './alert-parser.interface';
import { DiscoveryCandidate } from '../discovery.types';

@Injectable()
export class GlassdoorAlertParser implements AlertEmailParser {
  readonly senderDomain = 'glassdoor.com';

  canParse(email: EmailMessage): boolean {
    const sender = (email.sender || '').toLowerCase();
    const subject = (email.subject || '').toLowerCase();
    return sender.includes('glassdoor.com') || subject.includes('glassdoor job alert');
  }

  parse(email: EmailMessage): DiscoveryCandidate[] {
    const candidates: DiscoveryCandidate[] = [];
    const content = email.html || email.text || '';

    // Glassdoor job URLs: https://www.glassdoor.com/partner/jobListing.htm?... or /job-listing/...
    const linkRegex = /https?:\/\/(?:www\.)?glassdoor\.com\/(?:partner\/jobListing\.htm|job-listing\/[^\s"'<>]+)[^\s"'<>]*/gi;
    const matches = [...content.matchAll(linkRegex)];

    let index = 0;
    const seenUrls = new Set<string>();

    for (const match of matches) {
      const rawUrl = match[0];
      if (seenUrls.has(rawUrl)) continue;
      seenUrls.add(rawUrl);

      index += 1;
      const offset = match.index ?? 0;
      const context = content.slice(Math.max(0, offset - 150), Math.min(content.length, offset + 300));
      const textOnly = context.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

      const titleMatch = textOnly.match(/([A-Z][A-Za-z0-9\s/().,-]{2,40}(?:Engineer|Developer|Lead|Consultant|Scientist))/);
      const companyMatch = textOnly.match(/(?:at|@|-)\s+([A-Z][A-Za-z0-9\s&.,-]{2,30})/);

      candidates.push({
        sourceId: `glassdoor-${email.id}-${index}`,
        source: 'gmail:glassdoor',
        title: titleMatch ? titleMatch[1].trim() : 'Role via Glassdoor',
        company: companyMatch ? companyMatch[1].trim() : 'Company via Glassdoor',
        url: rawUrl,
        snippet: textOnly.slice(0, 250),
        postedAt: email.date || new Date().toISOString(),
      });
    }

    return candidates;
  }
}
