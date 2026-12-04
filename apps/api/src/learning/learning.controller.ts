import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { LearningService } from './learning.service';

@Controller('learning')
export class LearningController {
  constructor(private readonly learning: LearningService) {}

  @Get('proposals')
  listProposals(@Query('status') status?: string) {
    return this.learning.listProposals(status);
  }

  @Post('proposals/generate')
  generateProposals() {
    return this.learning.generateProposals();
  }

  @Post('proposals/:id/approve')
  approveProposal(@Param('id') id: string) {
    return this.learning.approveProposal(id);
  }

  @Post('proposals/:id/revert')
  revertProposal(@Param('id') id: string) {
    return this.learning.revertProposal(id);
  }

  @Get('signals')
  listSignals(@Query('limit') limit?: string) {
    return this.learning.listSignals(limit ? Number(limit) : 100);
  }

  @Get('weekly-report')
  weeklyReport() {
    return this.learning.weeklyReport();
  }

  @Post('regression/run')
  runRegression(@Body() body: { trigger?: string }) {
    return this.learning.runRegression(body.trigger ?? 'manual');
  }

  @Get('regression/runs')
  listRegressionRuns(@Query('limit') limit?: string) {
    return this.learning.listRegressionRuns(limit ? Number(limit) : 20);
  }
}
