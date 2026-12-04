import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { JobPipelineService } from './job-pipeline.service';
import { ProfileService } from './profile.service';
import { SettingsService } from './settings.service';
import { SystemService } from './system/system.service';
import { DatabaseStore } from './database.store';
import { Public } from './auth/public.decorator';
import type { UploadedDocument } from './document-reader';

const documentUpload = () => FileInterceptor('file', {
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_request, file, callback) => {
    const supported = /\.(pdf|docx|txt|md|rtf|png|jpe?g|webp)$/i.test(file.originalname);
    callback(supported ? null : new BadRequestException('Unsupported file type.'), supported);
  },
});

@Controller()
export class JobsController {
  constructor(
    private readonly jobs: JobPipelineService,
    private readonly profiles: ProfileService,
    private readonly settings: SettingsService,
    private readonly system: SystemService,
    private readonly store: DatabaseStore,
  ) { }

  @Public()
  @Get('health')
  health() {
    return this.system.healthCheck();
  }

  @Get('dashboard') dashboard() { return this.jobs.dashboard(); }
  @Get('settings') getSettings() { return this.settings.get(); }
  @Get('settings/history') getSettingsHistory() { return this.settings.getHistory(); }
  @Patch('settings') updateSettings(@Body() body: Record<string, any>) { return this.settings.update(body); }
  @Post('jobs')
  @UseInterceptors(documentUpload())
  addJob(@Body() body: { posting?: string; sourceUrl?: string; applyUrl?: string }, @UploadedFile() file?: UploadedDocument) {
    return this.jobs.addJob(body, file);
  }
  @Post('jobs/:id/extract') extract(@Param('id') id: string) { return this.jobs.extract(id); }
  @Post('jobs/:id/score') score(@Param('id') id: string) { return this.jobs.score(id); }
  @Post('jobs/:id/draft') draft(@Param('id') id: string) { return this.jobs.draft(id); }
  @Post('jobs/:id/approve') approve(@Param('id') id: string, @Body() body?: { reasonCategory?: string; reasonText?: string }) { return this.jobs.transition(id, 'approve', this.transitionReason(body)); }
  @Post('jobs/:id/sent') sent(@Param('id') id: string, @Body() body?: { reasonCategory?: string; reasonText?: string }) { return this.jobs.transition(id, 'sent', this.transitionReason(body)); }
  @Post('jobs/:id/skip') skip(@Param('id') id: string, @Body() body?: { reasonCategory?: string; reasonText?: string }) { return this.jobs.transition(id, 'skip', this.transitionReason(body)); }
  @Post('pipeline/questions') questions() { return this.jobs.batchQuestions(); }
  @Post('pipeline/answers') answers(@Body() body: { answers?: Array<{ id: string; answer: string }> }) { return this.jobs.submitAnswers(body); }
  @Post('profile/approve')
  async approveProfile(@Body() body: { ids?: string[] }) {
    const profile = await this.profiles.approve(body.ids ?? []);
    const jobs = await this.jobs.rescoreWaitingJobs();
    return { profile, jobs };
  }
  @Post('profile') addProfile(@Body() body: { text?: string; section?: string }) { return this.profiles.addFact(body); }
  @Post('profile/import')
  @UseInterceptors(documentUpload())
  importProfile(@UploadedFile() file?: UploadedDocument) { return this.profiles.importCV(file); }
  @Post('profile/github') importGithub(@Body() body: { url?: string }) { return this.profiles.importGithub(body.url ?? ''); }
  @Patch('profile/proposals/:id/keep') keepProposal(@Param('id') id: string) { return this.profiles.keepProposal(id); }
  @Delete('profile/proposals/:id') rejectProposal(@Param('id') id: string) { return this.profiles.reject(id); }
  @Delete('profile/:id') deleteProfileFact(@Param('id') id: string) { return this.profiles.deleteFact(id); }
  @Patch('profile/:id') updateProfile(@Param('id') id: string, @Body() body: { status?: 'confirmed' | 'proposed' }) {
    return this.profiles.updateStatus(id, body.status === 'confirmed' ? 'confirmed' : 'proposed');
  }
  @Patch('profile/:id/details') updateProfileDetails(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.profiles.updateFact(id, body as any);
  }
  @Get('profile/gaps') getProfileGaps() { return this.jobs.getProfileGapReport(); }
  @Get('profile/stale') getStaleFacts() { return this.profiles.listStaleFacts(); }
  @Post('profile/still-true') confirmStillTrue(@Body() body: { ids?: string[] }) {
    return this.profiles.confirmStillTrue(body.ids ?? []);
  }
  @Get('profile/duration-summary') getDurationSummary() { return this.profiles.getDurationSummary(); }
  @Post('profile/portfolio') importPortfolio(@Body() body: { url?: string }) {
    return this.profiles.importPortfolio(body.url ?? '');
  }
  @Get('profile/voice') listVoiceNotes() { return this.profiles.listVoiceNotes(); }
  @Post('profile/voice') addVoiceNote(@Body() body: { category?: string; rule?: string; status?: 'proposed' | 'confirmed' }) {
    return this.profiles.addVoiceNote({ category: body.category ?? 'tone', rule: body.rule ?? '', status: body.status });
  }
  @Patch('profile/voice/:id') updateVoiceNote(@Param('id') id: string, @Body() body: { status?: 'proposed' | 'confirmed' | 'rejected' }) {
    return this.profiles.updateVoiceNoteStatus(id, body.status ?? 'confirmed');
  }

  // --- Package, PDF, Claims Map, and Edit Diffs ---

  @Get('jobs/:id/package')
  async getJobPackage(@Param('id') id: string) {
    const pkg = await this.store.getLatestPackage(id);
    if (!pkg) throw new NotFoundException('No application package generated for this job yet.');
    const { pdfBytes: _pdfBytes, ...rest } = pkg;
    return { ...rest, hasPdf: Boolean(pkg.pdfBytes) };
  }

  @Get('jobs/:id/package/pdf')
  async getJobPackagePdf(@Param('id') id: string, @Res() res: Response) {
    const pkg = await this.store.getLatestPackage(id);
    if (!pkg || !pkg.pdfBytes) throw new NotFoundException('No CV PDF generated for this job yet.');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="cv-${id.slice(0, 8)}.pdf"`);
    res.send(Buffer.from(pkg.pdfBytes));
  }

  @Post('jobs/:id/package/regenerate')
  regenerateJobPackage(@Param('id') id: string) {
    return this.jobs.regeneratePackage(id);
  }

  @Post('jobs/:id/draft-edit')
  recordDraftEdit(
    @Param('id') id: string,
    @Body() body: { field?: string; beforeText?: string; afterText?: string },
  ) {
    return this.profiles.recordDraftEdit(
      id,
      body.field ?? 'cover_letter',
      body.beforeText ?? '',
      body.afterText ?? '',
    );
  }

  @Post('jobs/:id/edit-draft')
  editJobDraft(
    @Param('id') id: string,
    @Body() body: { subject?: string; bodyText?: string; coverLetterText?: string },
  ) {
    return this.jobs.editDraft(id, body);
  }

  private transitionReason(body?: { reasonCategory?: string; reasonText?: string }) {
    if (!body?.reasonCategory && !body?.reasonText) return undefined;
    return {
      category: body.reasonCategory?.trim() || undefined,
      text: body.reasonText?.trim() || undefined,
    };
  }
}
