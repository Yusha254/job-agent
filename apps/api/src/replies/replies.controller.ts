import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { DatabaseStore } from '../database.store';
import { MailSyncService, RawGmailMessage } from './mail-sync.service';
import { ReplyClassifierService } from './reply-classifier.service';
import { InterviewBriefService } from './interview-brief.service';

@Controller()
export class RepliesController {
  constructor(
    private readonly store: DatabaseStore,
    private readonly mailSync: MailSyncService,
    private readonly classifier: ReplyClassifierService,
    private readonly briefService: InterviewBriefService,
  ) {}

  /** GET /replies — list all replies with optional filters */
  @Get('replies')
  async listReplies(@Query('unmatched') unmatched?: string, @Query('jobId') jobId?: string) {
    return this.store.listReplies({
      unmatched: unmatched === 'true',
      jobId: jobId || undefined,
    });
  }

  /** POST /replies/ingest — receive a reply, run match + classify */
  @Post('replies/ingest')
  async ingestReply(@Body() body: RawGmailMessage) {
    const { replyId, matchResult, duplicate } = await this.mailSync.ingest({
      ...body,
      receivedAt: new Date(body.receivedAt ?? Date.now()),
    });
    // Auto-classify (result stored as suggestion only). Duplicates already have a result.
    let classification: any = null;
    if (!duplicate) {
      try {
        classification = await this.classifier.classify(replyId);
      } catch {
        // LLM may be unavailable — continue without classification
      }
    }
    return { replyId, matchResult, duplicate, classification };
  }

  /** POST /replies/:id/confirm — confirm suggested classification */
  @Post('replies/:id/confirm')
  async confirmReply(
    @Param('id') id: string,
    @Body() body: { generateBrief?: boolean },
  ) {
    await this.classifier.confirmClassification(id);
    const reply = await this.store.getReply(id);
    let brief: any = null;
    if (body.generateBrief && reply?.classification === 'interview_invite') {
      brief = await this.briefService.generate(id);
    }
    return { ok: true, reply, brief };
  }

  /** PATCH /replies/:id/match — manually link reply to a job */
  @Patch('replies/:id/match')
  async matchReply(@Param('id') id: string, @Body() body: { jobId: string }) {
    const updated = await this.mailSync.linkReplyToJob(id, body.jobId);
    return updated;
  }

  /** GET /replies/:id/brief — get interview brief for a reply */
  @Get('replies/:id/brief')
  async getBrief(@Param('id') id: string) {
    const reply = await this.store.getReply(id);
    if (!reply?.jobId) return { brief: null };
    const brief = await this.store.getInterviewBrief(reply.jobId);
    return { brief };
  }

  /** GET /todos — list todos */
  @Get('todos')
  async listTodos(@Query('completed') completed?: string, @Query('jobId') jobId?: string) {
    return this.store.listTodos({
      completed: completed !== undefined ? completed === 'true' : undefined,
      jobId: jobId || undefined,
    });
  }

  /** POST /todos/:id/complete — mark todo done */
  @Post('todos/:id/complete')
  async completeTodo(@Param('id') id: string) {
    return this.store.completeTodo(id);
  }

  /** GET /applications — application log (paginated) */
  @Get('applications')
  async getApplicationLog(@Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.store.getApplicationLog({
      page: page ? parseInt(page, 10) : 1,
      pageSize: pageSize ? parseInt(pageSize, 10) : 20,
    });
  }
}
