import { Injectable } from '@nestjs/common';
import { AlertEmailParser, EmailMessage } from './alert-parser.interface';
import { DiscoveryCandidate } from '../discovery.types';

@Injectable()
export class LinkedInAlertParser implements AlertEmailParser {
  readonly senderDomain = 'linkedin.com';

  canParse(email: EmailMessage): boolean {
    const sender = (email.sender || '').toLowerCase();
    const subject = (email.subject || '').toLowerCase();
    return (
      sender.includes('linkedin.com') ||
      sender.includes('jobalerts-noreply@linkedin.com') ||
      subject.includes('jobs for you') ||
      subject.includes('job alert')
    );
  }

  parse(email: EmailMessage): DiscoveryCandidate[] {
    const candidates: DiscoveryCandidate[] = [];
    const content = email.html || email.text || '';

    // Regex matching LinkedIn job alert blocks
    // Format typically: job title followed by company, location, and /jobs/view/ or /comm/jobs/view/ link
    const linkRegex = /https?:\/\/[a-z]{2,3}\.linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^\s"'<>?]+|\d+)(?:\?[^\s"'<>]*)?/gi;
    const matches = [...content.matchAll(linkRegex)];

    // In HTML emails, title and company are often adjacent to or within anchor tags:
    // <a href="...">Title</a> ... at Company
    const htmlBlockRegex = /<a[^>]+href=["'](https?:\/\/[a-z]{2,3}\.linkedin\.com\/(?:comm\/)?jobs\/view\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:at|·)\s*<span[^>]*>([\s\S]*?)<\/span>|<strong>([\s\S]*?)<\/strong>/gi;

    let index = 0;
    const seenUrls = new Set<string>();

    for (const match of matches) {
      const rawUrl = match[0];
      // Clean URL to base job view
      const cleanUrl = rawUrl.split('?')[0].replace(/\/comm\//, '/');
      if (seenUrls.has(cleanUrl)) continue;
      seenUrls.add(cleanUrl);

      index += 1;
      // Extract contextual snippet around the link
      const offset = match.index ?? 0;
      const contextSnippet = content.slice(Math.max(0, offset - 150), Math.min(content.length, offset + 300));
      const textOnly = contextSnippet.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

      // Guess title and company from snippet
      const titleMatch = textOnly.match(/([A-Z][A-Za-z0-9\s/().,-]{2,40}(?:Engineer|Developer|Manager|Designer|Lead|Architect|Specialist|Analyst))/);
      const companyMatch = textOnly.match(/(?:at|@)\s+([A-Z][A-Za-z0-9\s&.,-]{2,35})/);

      candidates.push({
        sourceId: `linkedin-${email.id}-${index}`,
        source: 'gmail:linkedin',
        title: titleMatch ? titleMatch[1].trim() : 'Software Role',
        company: companyMatch ? companyMatch[1].trim() : 'Company via LinkedIn',
        url: cleanUrl,
        snippet: textOnly.slice(0, 250),
        postedAt: email.date || new Date().toISOString(),
      });
    }

    return candidates;
  }
}
