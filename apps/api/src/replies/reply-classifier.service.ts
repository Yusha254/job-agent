import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { LlmGateway } from '../llm/llm-gateway.service';
import { DatabaseStore } from '../database.store';
import { RedactionService } from '../redaction/redaction.service';
import { REPLY_CLASSIFY } from '../pipeline-prompts';
import { ReplyClassification, InviteDetails } from '../pipeline.types';
import { StructuredLogger } from '../common/logger.service';
import { LearningService } from '../learning/learning.service';

const ClassifySchema = z.object({
  classification: z.enum(['interview_invite', 'assessment', 'rejection', 'request_for_info', 'acknowledgement', 'other']),
  confidence: z.number().min(0).max(1),
  inviteDetails: z.object({
    date: z.string().nullable().optional(),
    time: z.string().nullable().optional(),
    locationOrLink: z.string().nullable().optional(),
    deadline: z.string().nullable().optional(),
  }).optional(),
  suggestedJobStatus: z.string().nullable().optional(),
  reasoning: z.string().optional(),
});

type ClassifyResult = z.infer<typeof ClassifySchema>;

@Injectable()
export class ReplyClassifierService {
  constructor(
    private readonly llm: LlmGateway,
    private readonly store: DatabaseStore,
    private readonly redaction: RedactionService,
    private readonly logger: StructuredLogger,
    private readonly learning: LearningService,
  ) {}

  async classify(replyId: string): Promise<ClassifyResult> {
    const reply = await this.store.getReply(replyId);
    if (!reply) throw new Error(`Reply ${replyId} not found`);

    const redactedBody = this.redaction.redact(reply.bodyText);
    const redactedSubject = this.redaction.redact(reply.subject);

    const result = await this.llm.json({
      stage: 'reply_classify',
      lane: 'background',
      system: REPLY_CLASSIFY,
      input: { subject: redactedSubject, body: redactedBody },
      schema: ClassifySchema,
    });

    // State changes are suggestions only — confirmed: false (human-in-the-loop invariant)
    await this.store.updateReply(replyId, {
      classification: result.classification,
      confidence: result.confidence,
      confirmed: false,
      suggestedJobStatus: result.suggestedJobStatus ?? undefined,
      inviteDetails: (result.inviteDetails as InviteDetails) ?? undefined,
    });

    // For assessment: create a TodoItem with deadline (if any)
    if (result.classification === 'assessment' && result.inviteDetails?.deadline) {
      const deadline = new Date(result.inviteDetails.deadline);
      await this.store.createTodo({
        jobId: reply.jobId,
        replyId,
        description: `Complete assessment for job ${reply.jobId ?? 'unknown'}`,
        deadline: isNaN(deadline.getTime()) ? undefined : deadline,
      });
      this.logger.log('assessment_todo_created', { replyId, deadline: result.inviteDetails.deadline });
    }

    this.logger.log('reply_classified', { replyId, classification: result.classification, confidence: result.confidence });
    return result;
  }

  async confirmClassification(replyId: string): Promise<void> {
    // Mark confirmed — does NOT auto-update job status
    const reply = await this.store.getReply(replyId);
    await this.store.updateReply(replyId, { confirmed: true });
    if (reply) {
      await this.learning.recordOutcomeSignal(reply.jobId ?? undefined, reply.classification, {
        replyId,
        confidence: reply.confidence,
      });
    }
    this.logger.log('reply_confirmed', { replyId });
  }
}
