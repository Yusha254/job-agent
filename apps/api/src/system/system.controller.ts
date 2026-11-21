import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { SystemService } from './system.service';
import { AuditService } from '../audit/audit.service';

@Controller('system')
export class SystemController {
  constructor(
    private readonly system: SystemService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Get('health')
  health() {
    return this.system.healthCheck();
  }

  @Get('runs')
  runs(@Query('limit') limit?: string) {
    return this.system.listRuns(limit ? Number(limit) : 50);
  }

  @Get('dead-letters')
  deadLetters() {
    return this.system.listDeadLetters();
  }

  @Post('dead-letters/:id/retry')
  retryDeadLetter(@Param('id') id: string) {
    return this.system.retryJob(id);
  }

  @Get('audit')
  auditLog(@Query('limit') limit?: string, @Query('offset') offset?: string) {
    return this.audit.list(limit ? Number(limit) : 100, offset ? Number(offset) : 0);
  }

  @Get('ledger')
  ledger(@Query('limit') limit?: string) {
    return this.system.listLedger(limit ? Number(limit) : 100);
  }
}
