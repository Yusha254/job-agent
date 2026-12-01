import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { LlmGateway } from '../llm/llm-gateway.service';
import { DatabaseStore } from '../database.store';
import { RedactionService } from '../redaction/redaction.service';
import { InterviewBriefContent } from '../pipeline.types';
import { StructuredLogger } from '../common/logger.service';

const BriefLlmSchema = z.object({
  likelyQuestions: z.array(z.object({ question: z.string(), mappedProjectOrFact: z.string() })),
  questionsToAsk: z.array(z.string()),
  companyNotes: z.string(),
});

@Injectable()
export class InterviewBriefService {
  constructor(
    private readonly llm: LlmGateway,
    private readonly store: DatabaseStore,
    private readonly redaction: RedactionService,
    private readonly logger: StructuredLogger,
  ) { }

  /**
   * Generate an interview brief. Only when reply.classification === 'interview_invite'
   * AND reply.confirmed === true.
   */
  async generate(replyId: string): Promise<InterviewBriefContent> {
    const reply = await this.store.getReply(replyId);
    if (!reply) throw new Error(`Reply ${replyId} not found`);
    if (reply.classification !== 'interview_invite') throw new Error('Brief only generated for interview invites');
    if (!reply.confirmed) throw new Error('Reply must be confirmed before generating brief');
    if (!reply.jobId) throw new Error('Reply must be matched to a job');

    const job = await this.store.getJob(reply.jobId);
    if (!job) throw new Error(`Job ${reply.jobId} not found`);

    const [profile, outboxMessages] = await Promise.all([
      this.store.listProfile(),
      this.store.listOutboxForJob(reply.jobId),
    ]);

    const latestOutbox = outboxMessages.find((o) => o.status === 'SENT') ?? outboxMessages[0];
    const extraction = job.extraction as any;
    const role = extraction?.role ?? 'Unknown Role';
    const company = extraction?.company ?? 'Unknown Company';

    // Build timeline
    const timeline: Array<{ date: string; event: string }> = [];
    for (const o of outboxMessages) {
      if (o.createdAt) timeline.push({ date: o.createdAt, event: 'Application prepared' });
      if (o.sentAt) timeline.push({ date: o.sentAt, event: `Email sent to ${o.recipientEmail}` });
    }
    timeline.push({ date: reply.receivedAt, event: `Reply received from ${reply.fromAddress}` });
    timeline.sort((a, b) => a.date.localeCompare(b.date));

    // Build matched requirements from score audit
    const audit: any[] = (job.score as any)?.audit ?? [];
    const requirements: any[] = extraction?.requirements ?? [];
    const matchedRequirements = audit
      .filter((a) => a.label === 'CONFIRMED')
      .map((a) => {
        const req = requirements.find((r) => r.id === a.req_id);
        return { requirement: req?.text ?? a.req_id, evidenceIds: a.evidence ?? [], note: a.note };
      });
    const gapsAsTalkingPoints = audit
      .filter((a) => a.label === 'GAP')
      .map((a) => {
        const req = requirements.find((r) => r.id === a.req_id);
        return { requirement: req?.text ?? a.req_id, label: 'GAP', note: a.note };
      });

    // LLM call for likely questions and questions to ask
    const confirmedFacts = profile.filter((p) => p.status === 'confirmed').map((p) => p.text).join('\n');
    const llmResult = await this.llm.json({
      stage: 'interview_brief',
      lane: 'interactive',
      system: `You are an interview prep assistant. Generate likely interview questions for this role based on the candidate profile, and questions the candidate should ask the interviewer. Return JSON only. Max 8 likely questions, 5 questions to ask.`,
      input: {
        role,
        company,
        posting: this.redaction.redact(job.posting?.slice(0, 2000) ?? ''),
        profile: this.redaction.redact(confirmedFacts),
      },
      schema: BriefLlmSchema,
    });

    const content: InterviewBriefContent = {
      role,
      company,
      postingSnapshot: job.posting?.slice(0, 2000) ?? '',
      sentPackage: {
        emailSubject: latestOutbox?.subject,
        emailBody: latestOutbox?.bodyText,
        sentAt: latestOutbox?.sentAt,
      },
      timeline,
      inviteDetails: reply.inviteDetails as any,
      matchedRequirements,
      gapsAsTalkingPoints,
      likelyQuestions: llmResult.likelyQuestions,
      questionsToAsk: llmResult.questionsToAsk,
      companyNotes: llmResult.companyNotes,
    };

    await this.store.createInterviewBrief({ jobId: reply.jobId, replyId, content });
    this.logger.log('interview_brief_generated', { replyId, jobId: reply.jobId });
    return content;
  }
}
