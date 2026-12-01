import { Injectable } from '@nestjs/common';
import { ContactCandidate } from '../pipeline.types';
import { StructuredLogger } from '../common/logger.service';

@Injectable()
export class ContactFinderService {
  constructor(private readonly logger: StructuredLogger) {}

  /**
   * Code-first contact search from target URLs and text.
   * Extracts visible emails, mailto links, leadership/founder mentions.
   * Labels published vs inferred (inferred = pattern-guessed / unverified).
   * Invariant: Never scrapes LinkedIn, never uses data brokers, never probes SMTP.
   */
  async findContacts(target: {
    name: string;
    websiteUrl?: string;
    storeUrl?: string;
    notes?: string;
    htmlSnippet?: string;
  }): Promise<ContactCandidate[]> {
    const candidates: ContactCandidate[] = [];
    const seenEmails = new Set<string>();

    const textToSearch = [
      target.notes ?? '',
      target.htmlSnippet ?? '',
      target.websiteUrl ?? '',
      target.storeUrl ?? '',
    ].join('\n');

    // 1. Direct email regex extraction
    const emailRegex = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
    let match: RegExpExecArray | null;

    while ((match = emailRegex.exec(textToSearch)) !== null) {
      const email = match[1].toLowerCase();
      // Skip common generic image/asset/tracking emails
      if (email.endsWith('.png') || email.endsWith('.jpg') || email.includes('example.com') || email.includes('sentry.io')) {
        continue;
      }
      if (!seenEmails.has(email)) {
        seenEmails.add(email);
        const role = this.guessRoleFromEmail(email, textToSearch);
        const sourceUrl = target.websiteUrl || target.storeUrl || 'notes';
        candidates.push({
          name: this.guessNameFromEmail(email),
          email,
          role,
          status: 'published',
          source: target.storeUrl && textToSearch.includes(target.storeUrl) ? 'store_listing' : 'website',
          sourceUrl,
        });
      }
    }

    // 2. mailto: extraction from htmlSnippet
    if (target.htmlSnippet) {
      const mailtoRegex = /href=["']mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})["']/gi;
      while ((match = mailtoRegex.exec(target.htmlSnippet)) !== null) {
        const email = match[1].toLowerCase();
        if (!seenEmails.has(email)) {
          seenEmails.add(email);
          candidates.push({
            name: this.guessNameFromEmail(email),
            email,
            role: this.guessRoleFromEmail(email, target.htmlSnippet),
            status: 'published',
            source: 'website',
            sourceUrl: target.websiteUrl,
          });
        }
      }
    }

    // 3. Inferred email patterns (if websiteUrl domain known, but no direct personal email found)
    const domain = this.extractDomain(target.websiteUrl);
    if (domain) {
      // Look for founder / leadership names in notes or text
      const names = this.extractLeadershipNames(textToSearch);
      for (const name of names) {
        const parts = name.toLowerCase().split(/\s+/);
        if (parts.length >= 2) {
          const first = parts[0];
          const last = parts[parts.length - 1];

          // Common startup email pattern: first@domain
          const inferredEmail1 = `${first}@${domain}`;
          if (!seenEmails.has(inferredEmail1)) {
            seenEmails.add(inferredEmail1);
            candidates.push({
              name,
              email: inferredEmail1,
              role: 'Founder / Lead (Inferred)',
              status: 'inferred',
              source: 'inferred_pattern',
              sourceUrl: target.websiteUrl,
            });
          }

          // Pattern: first.last@domain
          const inferredEmail2 = `${first}.${last}@${domain}`;
          if (!seenEmails.has(inferredEmail2)) {
            seenEmails.add(inferredEmail2);
            candidates.push({
              name,
              email: inferredEmail2,
              role: 'Founder / Lead (Inferred)',
              status: 'inferred',
              source: 'inferred_pattern',
              sourceUrl: target.websiteUrl,
            });
          }
        }
      }
    }

    this.logger.log('contact_search_completed', {
      targetName: target.name,
      foundCount: candidates.length,
      publishedCount: candidates.filter((c) => c.status === 'published').length,
      inferredCount: candidates.filter((c) => c.status === 'inferred').length,
    });

    return candidates;
  }

  private extractDomain(url?: string): string | null {
    if (!url) return null;
    try {
      const parsed = new URL(url.startsWith('http') ? url : `https://${url}`);
      return parsed.hostname.replace(/^www\./, '');
    } catch {
      return null;
    }
  }

  private guessRoleFromEmail(email: string, text: string): string {
    const local = email.split('@')[0].toLowerCase();
    if (['founder', 'ceo', 'co-founder'].includes(local) || /founder|ceo/i.test(text)) {
      return 'Founder';
    }
    if (['cto', 'engineering', 'dev', 'tech'].includes(local) || /cto|head of engineering/i.test(text)) {
      return 'Engineering Lead';
    }
    if (['product', 'pm'].includes(local)) {
      return 'Product Lead';
    }
    if (['hello', 'contact', 'info', 'support', 'team'].includes(local)) {
      return 'Team Contact';
    }
    return 'Team Member';
  }

  private guessNameFromEmail(email: string): string {
    const local = email.split('@')[0];
    if (['contact', 'info', 'hello', 'team', 'support'].includes(local.toLowerCase())) {
      return 'Team';
    }
    const parts = local.split(/[._-]/);
    return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
  }

  private extractLeadershipNames(text: string): string[] {
    const names: string[] = [];
    const patterns = [
      /(?:founder|ceo|creator|author|cto|built by|founded by)\s*[:\-–]?\s*([A-Z][a-z]+ [A-Z][a-z]+)/gi,
      /([A-Z][a-z]+ [A-Z][a-z]+)\s*,\s*(?:founder|ceo|cto|co-founder|head of engineering)/gi,
    ];
    for (const p of patterns) {
      let m: RegExpExecArray | null;
      while ((m = p.exec(text)) !== null) {
        if (m[1] && !names.includes(m[1])) {
          names.push(m[1].trim());
        }
      }
    }
    return names;
  }
}
