import { Controller, Get, Post, Patch, Param, Body, Query, BadRequestException } from '@nestjs/common';
import { OutboxService } from './outbox.service';
import { PolicyService } from './policy.service';
import { PolicyConfig, OutboxStatus } from '../pipeline.types';

@Controller()
export class OutboxController {
  constructor(
    private readonly outbox: OutboxService,
    private readonly policy: PolicyService,
  ) {}

  // --- Policy ---

  @Get('policy')
  getPolicy() {
    return this.policy.get();
  }

  @Patch('policy')
  updatePolicy(@Body() body: Partial<PolicyConfig>) {
    return this.policy.update(body);
  }

  @Post('policy/simulate')
  simulatePolicy(@Body() body: Partial<PolicyConfig>) {
    return this.policy.simulate(body);
  }

  @Get('policy/performance')
  getPerformance() {
    return this.policy.getPerformancePanel();
  }

  // --- Outbox ---

  @Get('outbox')
  listOutbox(@Query('status') status?: string) {
    return this.outbox.listAll(status as OutboxStatus | undefined);
  }

  @Get('outbox/logs')
  getSendLogs() {
    // Expose via store directly for simplicity
    return (this.outbox as any).store.listSendLogs();
  }

  @Post('outbox/:id/approve')
  approveOutbox(@Param('id') id: string) {
    return this.outbox.approve(id);
  }

  @Post('outbox/:id/cancel')
  cancelOutbox(@Param('id') id: string, @Body() body: { reason?: string }) {
    return this.outbox.cancel(id, body.reason);
  }

  @Get('outbox/job/:jobId')
  getOutboxForJob(@Param('jobId') jobId: string) {
    return this.outbox.listForJob(jobId);
  }

  // --- Follow-ups ---

  @Get('outbox/followups')
  listFollowUps(@Query('jobId') jobId?: string) {
    return this.outbox.getFollowUps(jobId);
  }

  @Post('outbox/followup/:id/approve')
  approveFollowUp(@Param('id') id: string) {
    return this.outbox.approveFollowUp(id);
  }

  @Post('outbox/followup/:id/cancel')
  cancelFollowUp(@Param('id') id: string) {
    return this.outbox.cancelFollowUp(id);
  }
}
