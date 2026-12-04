import { Injectable } from '@nestjs/common';
import { DatabaseStore } from '../database.store';
import { StructuredLogger } from '../common/logger.service';

export interface RawGmailMessage {
  gmailMessageId: string;
  gmailThreadId?: string;
  inReplyTo?: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  bodyText: string;
  receivedAt: Date;
}

export type MatchMethod = 'thread_id' | 'message_id_header' | 'domain' | 'subject_fuzzy' | 'unmatched';

export interface MatchResult {
  jobId?: string;
  matchMethod: MatchMethod;
}

@Injectable()
export class MailSyncService {
  constructor(
    private readonly store: DatabaseStore,
    private readonly logger: StructuredLogger,
  ) { }

  /**
   * Ingest a raw Gmail message, match it to an application, save it and return the saved reply id.
   * Never stores or forwards non-job-related messages to LLM.
   */
  async ingest(raw: RawGmailMessage): Promise<{ replyId: string; matchResult: MatchResult; duplicate: boolean }> {
    // Check for exact duplicate by gmailMessageId
    const existing = await this.store.listReplies({});
    const dup = (existing as any[]).find((r) => r.gmailMessageId === raw.gmailMessageId);
    if (dup) {
      return {
        replyId: dup.id,
        matchResult: { jobId: dup.jobId, matchMethod: dup.matchMethod ?? 'unmatched' },
        duplicate: true,
      };
    }

    const matchResult = await this.matchToJob(raw);
    const reply = await this.store.createReply({
      gmailMessageId: raw.gmailMessageId,
      gmailThreadId: raw.gmailThreadId,
      inReplyTo: raw.inReplyTo,
      fromAddress: raw.fromAddress,
      subject: raw.subject,
      snippet: raw.snippet,
      bodyText: raw.bodyText,
      receivedAt: raw.receivedAt,
      jobId: matchResult.jobId,
      matchMethod: matchResult.matchMethod,
    });

    if (matchResult.jobId) {
      await this.store.cancelFollowUpsForJob(matchResult.jobId);
    }
    this.logger.log('reply_ingested', { replyId: reply.id, matchMethod: matchResult.matchMethod, jobId: matchResult.jobId });
    return { replyId: reply.id, matchResult, duplicate: false };
  }

  private async matchToJob(raw: RawGmailMessage): Promise<MatchResult> {
    const outboxList = await this.store.listOutboxMessages();

    // 1. Thread ID match
    if (raw.gmailThreadId) {
      const match = outboxList.find((o) => o.gmailThreadId === raw.gmailThreadId);
      if (match) return { jobId: match.jobId, matchMethod: 'thread_id' };
    }

    // 2. In-Reply-To header match against pre-generated Message-ID
    if (raw.inReplyTo) {
      const match = outboxList.find((o) => o.messageId === raw.inReplyTo);
      if (match) return { jobId: match.jobId, matchMethod: 'message_id_header' };
    }

    // 3. Sender domain match against apply target domain
    const senderDomain = raw.fromAddress.split('@')[1]?.toLowerCase();
    if (senderDomain) {
      const jobs = await this.store.listJobs();
      const domainMatch = jobs.find((j) => {
        const target = (j.extraction as any)?.apply?.target ?? '';
        const targetDomain = target.includes('@') ? target.split('@')[1]?.toLowerCase() : '';
        return targetDomain && targetDomain === senderDomain;
      });
      if (domainMatch) return { jobId: domainMatch.id, matchMethod: 'domain' };
    }

    // 4. Subject fuzzy match
    const normalizeSubject = (s: string) => s.toLowerCase().replace(/^(re:|fwd?:)\s*/gi, '').trim();
    const normalizedIncoming = normalizeSubject(raw.subject);
    const subjectMatch = outboxList.find((o) => normalizeSubject(o.subject) === normalizedIncoming);
    if (subjectMatch) return { jobId: subjectMatch.jobId, matchMethod: 'subject_fuzzy' };

    return { matchMethod: 'unmatched' };
  }

  async linkReplyToJob(replyId: string, jobId: string) {
    const reply = await this.store.updateReply(replyId, { jobId, matchMethod: 'manual' });
    await this.store.cancelFollowUpsForJob(jobId);
    return reply;
  }
}
