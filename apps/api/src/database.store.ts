import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DEFAULT_SETTINGS } from './pipeline.defaults';
import { PipelineJob, PipelineState, ProfileLine, UserSettings } from './pipeline.types';

@Injectable()
export class DatabaseStore extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
    await this.importLegacyStateIfEmpty();
    await this.settings.upsert({
      where: { id: 1 },
      create: this.settingsData(DEFAULT_SETTINGS),
      update: {},
    });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  async getSettings(): Promise<UserSettings> {
    const row = await this.settings.findUniqueOrThrow({ where: { id: 1 } });
    return {
      name: row.name,
      homeCity: row.homeCity,
      homeCountry: row.homeCountry,
      githubUrl: row.githubUrl,
      applyThreshold: row.applyThreshold,
      skipThreshold: row.skipThreshold,
      stalenessDays: (row as any).stalenessDays ?? 90,
      weights: row.weights as UserSettings['weights'],
    };
  }

  async saveSettings(settings: UserSettings) {
    await this.settings.upsert({ where: { id: 1 }, create: this.settingsData(settings), update: this.settingsData(settings) });
    return settings;
  }

  async listJobs(): Promise<PipelineJob[]> {
    const rows = await this.job.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] });
    return rows.map((row) => this.jobFromRow(row));
  }

  async listAwaitingJobs(): Promise<PipelineJob[]> {
    const rows = await this.job.findMany({ where: { status: 'AWAITING_ANSWERS' }, orderBy: { updatedAt: 'desc' } });
    return rows.map((row) => this.jobFromRow(row));
  }

  async getJob(id: string): Promise<PipelineJob | undefined> {
    const row = await this.job.findUnique({ where: { id } });
    return row ? this.jobFromRow(row) : undefined;
  }

  async createJob(job: PipelineJob) {
    await this.job.create({ data: this.jobCreateData(job) });
    return job;
  }

  async updateJob(id: string, changes: Partial<PipelineJob>) {
    const { id: _id, createdAt: _createdAt, ...rest } = changes;
    await this.job.update({ where: { id }, data: { ...this.jobFields(rest), updatedAt: new Date() } });
  }

  async listProfile(): Promise<ProfileLine[]> {
    const settings = await this.getSettings().catch(() => DEFAULT_SETTINGS);
    const stalenessMs = (settings.stalenessDays ?? 90) * 24 * 60 * 60 * 1000;
    const now = Date.now();
    return this.profileFact.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }).then((rows) =>
      rows.map((row: any) => ({
        id: row.id,
        text: row.text,
        section: row.section,
        status: row.status as ProfileLine['status'],
        source: row.source ?? undefined,
        sourceUrl: row.sourceUrl ?? undefined,
        evidence: row.evidence ?? undefined,
        startDate: row.startDate ?? undefined,
        endDate: row.endDate ?? undefined,
        durationMonths: row.durationMonths ?? undefined,
        outcome: row.outcome ?? undefined,
        tools: Array.isArray(row.tools) ? row.tools : [],
        teamSize: row.teamSize ?? undefined,
        paid: row.paid ?? undefined,
        links: Array.isArray(row.links) ? row.links : [],
        lastReviewedAt: row.lastReviewedAt ? row.lastReviewedAt.toISOString() : undefined,
        supersededById: row.supersededById ?? undefined,
        supersededAt: row.supersededAt ? row.supersededAt.toISOString() : undefined,
        stale:
          row.status === 'confirmed' &&
          row.lastReviewedAt != null &&
          now - new Date(row.lastReviewedAt).getTime() > stalenessMs,
      })),
    );
  }

  async createProfileFact(fact: ProfileLine) {
    await this.profileFact.create({
      data: {
        id: fact.id,
        text: fact.text,
        section: fact.section,
        status: fact.status,
        source: fact.source,
        sourceUrl: fact.sourceUrl,
        evidence: fact.evidence,
        startDate: fact.startDate,
        endDate: fact.endDate,
        durationMonths: fact.durationMonths,
        outcome: fact.outcome,
        tools: fact.tools ?? [],
        teamSize: fact.teamSize,
        paid: fact.paid,
        links: fact.links ?? [],
        lastReviewedAt: new Date(),
      },
    });
    return fact;
  }

  async updateProfileFact(id: string, changes: Partial<ProfileLine>) {
    await this.profileFact.update({
      where: { id },
      data: {
        ...(changes.text !== undefined ? { text: changes.text } : {}),
        ...(changes.section !== undefined ? { section: changes.section } : {}),
        ...(changes.status !== undefined ? { status: changes.status } : {}),
        ...(changes.startDate !== undefined ? { startDate: changes.startDate } : {}),
        ...(changes.endDate !== undefined ? { endDate: changes.endDate } : {}),
        ...(changes.durationMonths !== undefined ? { durationMonths: changes.durationMonths } : {}),
        ...(changes.outcome !== undefined ? { outcome: changes.outcome } : {}),
        ...(changes.tools !== undefined ? { tools: changes.tools } : {}),
        ...(changes.teamSize !== undefined ? { teamSize: changes.teamSize } : {}),
        ...(changes.paid !== undefined ? { paid: changes.paid } : {}),
        ...(changes.links !== undefined ? { links: changes.links } : {}),
        lastReviewedAt: new Date(),
      },
    });
  }

  async markFactReviewed(id: string) {
    await this.profileFact.update({
      where: { id },
      data: { lastReviewedAt: new Date() },
    });
  }

  async setProfileStatus(id: string, status: ProfileLine['status']) {
    await this.profileFact.update({
      where: { id },
      data: { status, ...(status === 'confirmed' ? { lastReviewedAt: new Date() } : {}) },
    });
  }

  async deleteProfileFact(id: string) {
    await this.profileFact.delete({ where: { id } });
  }

  async listProposedFacts(): Promise<Array<Record<string, unknown>>> {
    const rows = await this.proposedFact.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return rows.map((row) => row.payload as Record<string, unknown>);
  }

  async createProposedFacts(facts: Array<Record<string, unknown>>) {
    if (!facts.length) return;
    await this.proposedFact.createMany({
      data: facts.map((fact) => ({
        id: String(fact.id), text: String(fact.text ?? ''), section: String(fact.section ?? 'Experience'),
        source: typeof fact.source === 'string' ? fact.source : undefined,
        sourceUrl: typeof fact.sourceUrl === 'string' ? fact.sourceUrl : undefined,
        evidence: typeof fact.evidence === 'string' ? fact.evidence : undefined,
        matches: Array.isArray(fact.matches) ? fact.matches as Prisma.InputJsonValue : undefined,
        payload: fact as Prisma.InputJsonValue,
      }))
    });
  }

  async removeProposedFacts(ids: string[]) {
    if (!ids.length) return;
    await this.proposedFact.deleteMany({ where: { id: { in: ids } } });
  }

  async saveProposedFactMatches(id: string, matches: Array<Record<string, unknown>>) {
    const row = await this.proposedFact.findUnique({ where: { id } });
    if (!row) return;
    const payload = row.payload as Record<string, unknown>;
    const next = { ...payload, matches } as Prisma.InputJsonValue;
    await this.proposedFact.update({ where: { id }, data: { matches: matches as Prisma.InputJsonValue, payload: next } });
  }

  async approveProposedFacts(ids: string[]) {
    if (!ids.length) return [];
    return this.$transaction(async (transaction) => {
      const proposals = await transaction.proposedFact.findMany({ where: { id: { in: ids } } });
      const facts = proposals.map((proposal) => proposal.payload as Record<string, unknown>);
      if (facts.length) {
        await transaction.profileFact.createMany({
          data: facts.map((fact) => {
            const structured = (fact.structured as Record<string, unknown> | undefined) ?? {};
            const str = (key: string) => (typeof fact[key] === 'string' ? String(fact[key]) : typeof structured[key] === 'string' ? String(structured[key]) : undefined);
            const num = (key: string) => {
              const v = fact[key] ?? structured[key];
              return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
            };
            const arr = (key: string) => {
              const v = fact[key] ?? structured[key];
              return Array.isArray(v) ? v.map(String) : [];
            };
            const bool = (key: string) => {
              const v = fact[key] ?? structured[key];
              return typeof v === 'boolean' ? v : undefined;
            };
            return {
              id: String(fact.id),
              text: String(fact.text),
              section: String(fact.section ?? 'Experience'),
              status: 'confirmed',
              source: typeof fact.source === 'string' ? fact.source : undefined,
              sourceUrl: typeof fact.sourceUrl === 'string' ? fact.sourceUrl : undefined,
              evidence: typeof fact.evidence === 'string' ? fact.evidence : undefined,
              startDate: str('startDate'),
              endDate: str('endDate'),
              durationMonths: num('durationMonths'),
              outcome: str('outcome'),
              tools: arr('tools'),
              teamSize: num('teamSize'),
              paid: bool('paid'),
              links: arr('links'),
              lastReviewedAt: new Date(),
            };
          }),
        });

        // Handle superseding old facts if replacesId is set
        for (const fact of facts) {
          const replacesId = typeof fact.replacesId === 'string' ? fact.replacesId : typeof fact.replaces_id === 'string' ? fact.replaces_id : undefined;
          if (replacesId) {
            await transaction.profileFact.updateMany({
              where: { id: replacesId },
              data: {
                status: 'superseded',
                supersededById: String(fact.id),
                supersededAt: new Date(),
              },
            });
          }
        }

        await transaction.proposedFact.deleteMany({ where: { id: { in: proposals.map((proposal) => proposal.id) } } });
      }
      return facts;
    });
  }

  async getQuestions(): Promise<Array<Record<string, unknown>>> {
    const rows = await this.pipelineQuestion.findMany({ orderBy: { position: 'asc' } });
    return rows.map((row) => row.payload as Record<string, unknown>);
  }

  async replaceQuestions(questions: Array<Record<string, unknown>>) {
    await this.$transaction(async (transaction) => {
      await transaction.pipelineQuestion.deleteMany();
      if (questions.length) await transaction.pipelineQuestion.createMany({
        data: questions.map((question, position) => ({
          id: String(question.id), position, payload: question as Prisma.InputJsonValue,
        }))
      });
    });
  }

  private settingsData(settings: UserSettings) {
    return {
      id: 1, name: settings.name, homeCity: settings.homeCity, homeCountry: settings.homeCountry,
      githubUrl: settings.githubUrl, applyThreshold: settings.applyThreshold, skipThreshold: settings.skipThreshold,
      stalenessDays: settings.stalenessDays ?? 90,
      weights: settings.weights as Prisma.InputJsonValue,
    };
  }

  private jobFields(job: Partial<PipelineJob>): Prisma.JobUncheckedUpdateInput {
    return {
      ...(job.sourceUrl !== undefined ? { sourceUrl: job.sourceUrl } : {}),
      ...(job.applyUrl !== undefined ? { applyUrl: job.applyUrl } : {}),
      ...(job.posting !== undefined ? { posting: job.posting } : {}),
      ...(job.attachmentName !== undefined ? { attachmentName: job.attachmentName } : {}),
      ...(job.status !== undefined ? { status: job.status } : {}),
      ...(job.extraction !== undefined ? { extraction: job.extraction as Prisma.InputJsonValue } : {}),
      ...(job.score !== undefined ? { score: job.score as Prisma.InputJsonValue } : {}),
      ...(job.draft !== undefined ? { draft: job.draft as Prisma.InputJsonValue } : {}),
      ...(job.verification !== undefined ? { verification: job.verification as Prisma.InputJsonValue } : {}),
      ...(job.filterReason !== undefined ? { filterReason: job.filterReason } : {}),
      ...(job.error !== undefined ? { error: job.error } : {}),
      ...(job.runId !== undefined ? { runId: job.runId } : {}),
      ...(job.policyDecision !== undefined ? { policyDecision: job.policyDecision } : {}),
      ...(job.canonicalUrl !== undefined ? { canonicalUrl: job.canonicalUrl } : {}),
      ...(job.dedupeKey !== undefined ? { dedupeKey: job.dedupeKey } : {}),
      ...(job.source !== undefined ? { source: job.source } : {}),
      ...(job.applyMethod !== undefined ? { applyMethod: job.applyMethod } : {}),
      ...(job.deadline !== undefined ? { deadline: job.deadline ? new Date(job.deadline) : null } : {}),
    };
  }

  private jobCreateData(job: PipelineJob): Prisma.JobCreateManyInput {
    return {
      id: job.id, createdAt: new Date(job.createdAt), updatedAt: new Date(job.updatedAt),
      sourceUrl: job.sourceUrl, applyUrl: job.applyUrl, posting: job.posting, status: job.status,
      attachmentName: job.attachmentName, extraction: job.extraction as Prisma.InputJsonValue | undefined,
      score: job.score as Prisma.InputJsonValue | undefined, draft: job.draft as Prisma.InputJsonValue | undefined,
      verification: job.verification as Prisma.InputJsonValue | undefined, filterReason: job.filterReason, error: job.error,
      runId: job.runId, policyDecision: job.policyDecision,
      canonicalUrl: job.canonicalUrl ?? '', dedupeKey: job.dedupeKey, source: job.source ?? 'manual',
      applyMethod: job.applyMethod, deadline: job.deadline ? new Date(job.deadline) : undefined,
    };
  }

  private jobFromRow(row: Prisma.JobGetPayload<Record<string, never>>): PipelineJob {
    return {
      id: row.id, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
      sourceUrl: row.sourceUrl, applyUrl: row.applyUrl, posting: row.posting,
      attachmentName: row.attachmentName ?? undefined, status: row.status as PipelineJob['status'],
      extraction: row.extraction as PipelineJob['extraction'], score: row.score as PipelineJob['score'],
      draft: row.draft as PipelineJob['draft'], verification: row.verification as PipelineJob['verification'],
      filterReason: row.filterReason ?? undefined, error: row.error ?? undefined,
      runId: (row as any).runId ?? undefined, policyDecision: (row as any).policyDecision ?? undefined,
      canonicalUrl: (row as any).canonicalUrl ?? '', dedupeKey: (row as any).dedupeKey ?? undefined,
      source: (row as any).source ?? 'manual',
      applyMethod: (row as any).applyMethod ?? undefined,
      deadline: row.deadline ? row.deadline.toISOString() : undefined,
    };
  }

  private async importLegacyStateIfEmpty() {
    if (await this.settings.findUnique({ where: { id: 1 } })) return;
    const state = await this.readLegacyState();
    const settings = this.normalizeLegacySettings(state.settings);
    await this.$transaction(async (transaction) => {
      await transaction.settings.create({ data: this.settingsData(settings) });
      if (state.jobs.length) await transaction.job.createMany({ data: state.jobs.map((job) => this.jobCreateData(job)) });
      if (state.profile.length) await transaction.profileFact.createMany({
        data: state.profile.map((fact) => ({
          id: fact.id, text: fact.text, section: fact.section, status: fact.status,
          source: fact.source, sourceUrl: fact.sourceUrl, evidence: fact.evidence,
        }))
      });
      if (state.proposedFacts.length) await transaction.proposedFact.createMany({
        data: state.proposedFacts.map((fact) => ({
          id: String(fact.id), text: String(fact.text ?? ''), section: String(fact.section ?? 'Experience'),
          source: typeof fact.source === 'string' ? fact.source : undefined,
          sourceUrl: typeof fact.sourceUrl === 'string' ? fact.sourceUrl : undefined,
          evidence: typeof fact.evidence === 'string' ? fact.evidence : undefined,
          matches: Array.isArray(fact.matches) ? fact.matches as Prisma.InputJsonValue : undefined,
          payload: fact as Prisma.InputJsonValue,
        }))
      });
      if (state.questions.length) await transaction.pipelineQuestion.createMany({
        data: state.questions.map((question, position) => ({
          id: String(question.id), position, payload: question as Prisma.InputJsonValue,
        }))
      });
    });
    console.info(`[database] Imported legacy state: ${state.jobs.length} jobs, ${state.profile.length} facts, ${state.proposedFacts.length} proposals.`);
  }

  private async readLegacyState(): Promise<PipelineState> {
    const configured = process.env.LEGACY_STATE_PATH ?? process.env.STATE_PATH;
    const paths = configured
      ? [resolve(process.cwd(), configured), resolve(process.cwd(), 'apps/api', configured)]
      : [resolve(process.cwd(), 'data/state.json'), resolve(process.cwd(), 'apps/api/data/state.json')];
    for (const filePath of [...new Set(paths)]) {
      try {
        const parsed = JSON.parse(await readFile(filePath, 'utf8')) as Partial<PipelineState>;
        return {
          settings: this.normalizeLegacySettings(parsed.settings), jobs: parsed.jobs ?? [], profile: parsed.profile ?? [],
          proposedFacts: parsed.proposedFacts ?? [], questions: parsed.questions ?? [],
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return { settings: DEFAULT_SETTINGS, jobs: [], profile: [], proposedFacts: [], questions: [] };
  }

  // --- Phase 2: Voice Profile, Edit Diffs, and Application Packages ---

  async listVoiceNotes() {
    return this.voiceNote.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async createVoiceNote(note: { category: string; rule: string; status?: string; sourceEditId?: string }) {
    return this.voiceNote.create({
      data: {
        category: note.category,
        rule: note.rule,
        status: note.status ?? 'proposed',
        sourceEditId: note.sourceEditId,
      },
    });
  }

  async updateVoiceNoteStatus(id: string, status: 'proposed' | 'confirmed' | 'rejected') {
    return this.voiceNote.update({ where: { id }, data: { status } });
  }

  async recordEditDiff(diff: { jobId: string; field: string; beforeText: string; afterText: string }) {
    return this.editDiff.create({ data: diff });
  }

  async listEditDiffs(jobId?: string, limit = 50) {
    return this.editDiff.findMany({
      where: jobId ? { jobId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async createPackage(pkg: {
    jobId: string;
    cvData: Record<string, unknown>;
    claimsMap: unknown[];
    pdfBytes?: Buffer;
    coverLetter?: Record<string, unknown>;
    emailDraft?: Record<string, unknown>;
    factIdsUsed: string[];
    profileVersion: string;
    contentHash: string;
  }) {
    const existing = await this.applicationPackage.findMany({
      where: { jobId: pkg.jobId },
      orderBy: { version: 'desc' },
      take: 1,
    });
    const nextVersion = (existing[0]?.version ?? 0) + 1;
    return this.applicationPackage.create({
      data: {
        jobId: pkg.jobId,
        version: nextVersion,
        cvData: pkg.cvData as Prisma.InputJsonValue,
        claimsMap: pkg.claimsMap as Prisma.InputJsonValue,
        pdfBytes: pkg.pdfBytes ? Buffer.from(pkg.pdfBytes) as unknown as Uint8Array<ArrayBuffer> : undefined,
        coverLetter: pkg.coverLetter as Prisma.InputJsonValue | undefined,
        emailDraft: pkg.emailDraft as Prisma.InputJsonValue | undefined,
        factIdsUsed: pkg.factIdsUsed,
        profileVersion: pkg.profileVersion,
        contentHash: pkg.contentHash,
      },
    });
  }

  async getLatestPackage(jobId: string) {
    return this.applicationPackage.findFirst({
      where: { jobId },
      orderBy: { version: 'desc' },
    });
  }

  async markPackagesStaleForFact(factId: string, reason: string) {
    return this.applicationPackage.updateMany({
      where: {
        locked: false,
        factIdsUsed: { has: factId },
      },
      data: {
        stale: true,
        staleReason: reason,
      },
    });
  }

  async lockPackageForJob(jobId: string) {
    const latest = await this.getLatestPackage(jobId);
    if (!latest) return null;
    return this.applicationPackage.update({
      where: { id: latest.id },
      data: { locked: true },
    });
  }

  // --- Phase 3: Outbox, Policy, Follow-ups ---

  private outboxFromRow(row: any) {
    return {
      id: row.id,
      jobId: row.jobId,
      messageId: row.messageId,
      recipientEmail: row.recipientEmail,
      subject: row.subject,
      bodyText: row.bodyText,
      contentHash: row.contentHash,
      status: row.status,
      scheduledFor: row.scheduledFor?.toISOString(),
      sentAt: row.sentAt?.toISOString(),
      failedAt: row.failedAt?.toISOString(),
      failureReason: row.failureReason ?? undefined,
      gmailThreadId: row.gmailThreadId ?? undefined,
      gmailMessageId: row.gmailMessageId ?? undefined,
      bounced: row.bounced,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async createOutboxMessage(msg: {
    jobId: string;
    messageId: string;
    recipientEmail: string;
    subject: string;
    bodyText: string;
    contentHash: string;
    status: string;
    scheduledFor?: Date;
  }): Promise<string> {
    const row = await this.outboxMessage.create({ data: msg });
    return row.id;
  }

  async getOutboxMessage(id: string) {
    const row = await this.outboxMessage.findUnique({ where: { id } });
    return row ? this.outboxFromRow(row) : null;
  }

  async listOutboxMessages(status?: string) {
    const rows = await this.outboxMessage.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r: any) => this.outboxFromRow(r));
  }

  async listOutboxForJob(jobId: string) {
    const rows = await this.outboxMessage.findMany({
      where: { jobId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r: any) => this.outboxFromRow(r));
  }

  async listOutboxByStatus(status: string) {
    const rows = await this.outboxMessage.findMany({
      where: { status },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r: any) => this.outboxFromRow(r));
  }

  async listDueAutoSend() {
    const rows = await this.outboxMessage.findMany({
      where: {
        status: 'APPROVED',
        scheduledFor: { lte: new Date() },
      },
      orderBy: { scheduledFor: 'asc' },
    });
    return rows.map((r: any) => this.outboxFromRow(r));
  }

  async updateOutboxStatus(
    id: string,
    status: string,
    extra: {
      sentAt?: Date;
      failedAt?: Date;
      failureReason?: string;
      gmailMessageId?: string;
      gmailThreadId?: string;
    } = {},
  ) {
    await this.outboxMessage.update({
      where: { id },
      data: { status, ...extra },
    });
  }

  async countSentToday(): Promise<number> {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    return this.outboxMessage.count({
      where: {
        status: 'SENT',
        sentAt: { gte: startOfDay },
      },
    });
  }

  async createSendLog(entry: { outboxId: string; jobId: string; event: string; detail?: string }) {
    await this.sendLog.create({ data: entry });
  }

  async listSendLogs(jobId?: string) {
    return this.sendLog.findMany({
      where: jobId ? { jobId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createFollowUp(fu: { jobId: string; outboxId: string; draftText: string; scheduledFor?: Date }) {
    return this.followUp.create({ data: fu });
  }

  async listFollowUps(jobId?: string) {
    const rows = await this.followUp.findMany({
      where: jobId ? { jobId } : undefined,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r: any) => ({
      id: r.id,
      jobId: r.jobId,
      outboxId: r.outboxId,
      status: r.status,
      draftText: r.draftText,
      scheduledFor: r.scheduledFor?.toISOString(),
      sentAt: r.sentAt?.toISOString(),
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async updateFollowUpStatus(id: string, status: string) {
    return this.followUp.update({ where: { id }, data: { status } });
  }

  async cancelFollowUpsForJob(jobId: string) {
    return this.followUp.updateMany({
      where: { jobId, status: { in: ['PENDING', 'APPROVED'] } },
      data: { status: 'CANCELLED' },
    });
  }

  // --- Phase 4: Replies, Interviews, To-dos ---

  async createReply(data: {
    gmailMessageId: string;
    gmailThreadId?: string;
    inReplyTo?: string;
    fromAddress: string;
    subject: string;
    snippet: string;
    bodyText: string;
    receivedAt: Date;
    jobId?: string;
    matchMethod?: string;
  }) {
    const row = await (this as any).replyMessage.create({ data });
    return this.replyFromRow(row);
  }

  async listReplies(filter?: { unmatched?: boolean; jobId?: string }) {
    let where: any = {};
    if (filter?.unmatched) where.jobId = null;
    else if (filter?.jobId) where.jobId = filter.jobId;
    const rows = await (this as any).replyMessage.findMany({ where, orderBy: { receivedAt: 'desc' } });
    return rows.map((r: any) => this.replyFromRow(r));
  }

  async getReply(id: string) {
    const row = await (this as any).replyMessage.findUnique({ where: { id } });
    return row ? this.replyFromRow(row) : null;
  }

  async updateReply(id: string, data: {
    jobId?: string;
    matchMethod?: string;
    classification?: string;
    confidence?: number;
    confirmed?: boolean;
    suggestedJobStatus?: string;
    inviteDetails?: object;
  }) {
    const row = await (this as any).replyMessage.update({ where: { id }, data });
    return this.replyFromRow(row);
  }

  private replyFromRow(r: any) {
    return {
      id: r.id,
      gmailMessageId: r.gmailMessageId,
      gmailThreadId: r.gmailThreadId ?? undefined,
      inReplyTo: r.inReplyTo ?? undefined,
      fromAddress: r.fromAddress,
      subject: r.subject,
      snippet: r.snippet,
      bodyText: r.bodyText,
      receivedAt: r.receivedAt.toISOString(),
      jobId: r.jobId ?? undefined,
      matchMethod: r.matchMethod ?? undefined,
      classification: r.classification ?? 'other',
      confidence: r.confidence ?? 0,
      confirmed: r.confirmed ?? false,
      suggestedJobStatus: r.suggestedJobStatus ?? undefined,
      inviteDetails: r.inviteDetails ?? undefined,
      createdAt: r.createdAt.toISOString(),
    };
  }

  async createInterviewBrief(data: { jobId: string; replyId: string; content: object }) {
    const row = await (this as any).interviewBrief.create({ data: { ...data, content: data.content as any } });
    return { id: row.id, jobId: row.jobId, replyId: row.replyId, content: row.content, createdAt: row.createdAt.toISOString() };
  }

  async getInterviewBrief(jobId: string) {
    const row = await (this as any).interviewBrief.findFirst({ where: { jobId }, orderBy: { createdAt: 'desc' } });
    if (!row) return null;
    return { id: row.id, jobId: row.jobId, replyId: row.replyId, content: row.content, createdAt: row.createdAt.toISOString() };
  }

  async createTodo(data: { jobId?: string; replyId?: string; description: string; deadline?: Date; source?: string }) {
    const row = await (this as any).todoItem.create({
      data: {
        jobId: data.jobId,
        replyId: data.replyId,
        title: data.description,
        dueAt: data.deadline,
        source: data.source ?? 'assessment',
      },
    });
    return this.todoFromRow(row);
  }

  async listTodos(filter?: { completed?: boolean; jobId?: string }) {
    let where: any = {};
    if (filter?.jobId) where.jobId = filter.jobId;
    if (filter?.completed !== undefined) where.completed = filter.completed;
    const rows = await (this as any).todoItem.findMany({ where, orderBy: { createdAt: 'asc' } });
    return rows.map((r: any) => this.todoFromRow(r));
  }

  async completeTodo(id: string) {
    const row = await (this as any).todoItem.update({ where: { id }, data: { completed: true } });
    return this.todoFromRow(row);
  }

  private todoFromRow(r: any) {
    return {
      id: r.id,
      jobId: r.jobId ?? undefined,
      replyId: r.replyId ?? undefined,
      description: r.title,
      deadline: r.dueAt?.toISOString(),
      completed: r.completed,
      completedAt: r.completed ? r.updatedAt?.toISOString() : undefined,
      source: r.source,
      createdAt: r.createdAt.toISOString(),
    };
  }

  async getApplicationLog(opts?: { page?: number; pageSize?: number }) {
    const page = opts?.page ?? 1;
    const pageSize = opts?.pageSize ?? 20;
    const skip = (page - 1) * pageSize;
    const statusFilter = ['AWAITING_APPROVAL', 'APPROVED', 'HANDOFF', 'SENT', 'SKIPPED'];
    const [total, rows] = await Promise.all([
      this.job.count({ where: { status: { in: statusFilter } } }),
      this.job.findMany({
        where: { status: { in: statusFilter } },
        orderBy: { updatedAt: 'desc' },
        skip,
        take: pageSize,
      }),
    ]);
    const jobIds = rows.map((r) => r.id);
    const [outboxRows, replyRows] = await Promise.all([
      this.outboxMessage.findMany({ where: { jobId: { in: jobIds } }, orderBy: { createdAt: 'desc' } }),
      (this as any).replyMessage.findMany({ where: { jobId: { in: jobIds } } }),
    ]);
    const outboxByJob: Record<string, any> = {};
    for (const o of outboxRows) {
      if (!outboxByJob[o.jobId]) outboxByJob[o.jobId] = o;
    }
    const replyCountByJob: Record<string, number> = {};
    for (const r of replyRows) {
      replyCountByJob[r.jobId] = (replyCountByJob[r.jobId] ?? 0) + 1;
    }
    const entries = rows.map((r) => {
      const job = this.jobFromRow(r);
      const outbox = outboxByJob[r.id];
      return {
        job,
        sentAt: outbox?.sentAt?.toISOString(),
        recipientEmail: outbox?.recipientEmail,
        outboxStatus: outbox?.status,
        replyCount: replyCountByJob[r.id] ?? 0,
      };
    });
    return { total, page, pageSize, entries };
  }

  // --- Phase 5: Outreach Workspace ---

  async createOutreachTarget(data: {
    name: string;
    websiteUrl?: string;
    storeUrl?: string;
    notes?: string;
  }) {
    const row = await (this as any).outreachTarget.create({
      data: {
        name: data.name,
        websiteUrl: data.websiteUrl,
        storeUrl: data.storeUrl,
        notes: data.notes ?? '',
        status: 'DRAFT',
      },
      include: { contacts: true, drafts: true },
    });
    return this.outreachTargetFromRow(row);
  }

  async getOutreachTarget(id: string) {
    const row = await (this as any).outreachTarget.findUnique({
      where: { id },
      include: { contacts: true, drafts: true },
    });
    return row ? this.outreachTargetFromRow(row) : null;
  }

  async listOutreachTargets(status?: string) {
    const rows = await (this as any).outreachTarget.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      include: { contacts: true, drafts: true },
    });
    return rows.map((r: any) => this.outreachTargetFromRow(r));
  }

  async updateOutreachTarget(
    id: string,
    data: Partial<{ name: string; websiteUrl: string; storeUrl: string; notes: string; status: string }>,
  ) {
    const row = await (this as any).outreachTarget.update({
      where: { id },
      data,
      include: { contacts: true, drafts: true },
    });
    return this.outreachTargetFromRow(row);
  }

  async addOutreachContact(data: {
    targetId: string;
    name: string;
    email: string;
    role?: string;
    status?: string;
    source: string;
    sourceUrl?: string;
  }) {
    const row = await (this as any).outreachContact.create({
      data: {
        targetId: data.targetId,
        name: data.name,
        email: data.email,
        role: data.role,
        status: data.status ?? 'published',
        source: data.source,
        sourceUrl: data.sourceUrl,
      },
    });
    return this.outreachContactFromRow(row);
  }

  async listOutreachContacts(targetId: string) {
    const rows = await (this as any).outreachContact.findMany({
      where: { targetId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r: any) => this.outreachContactFromRow(r));
  }

  async selectOutreachContact(targetId: string, contactId: string) {
    await (this as any).outreachContact.updateMany({
      where: { targetId },
      data: { selected: false },
    });
    const updated = await (this as any).outreachContact.update({
      where: { id: contactId },
      data: { selected: true },
    });
    return this.outreachContactFromRow(updated);
  }

  async createOutreachEmailDraft(data: {
    targetId: string;
    contactId?: string;
    subject: string;
    bodyText: string;
    originalNotes: string;
    diff?: string;
  }) {
    const row = await (this as any).outreachEmailDraft.create({
      data: {
        targetId: data.targetId,
        contactId: data.contactId,
        subject: data.subject,
        bodyText: data.bodyText,
        originalNotes: data.originalNotes,
        diff: data.diff,
        status: 'DRAFT',
      },
    });
    return this.outreachDraftFromRow(row);
  }

  async getOutreachEmailDraft(id: string) {
    const row = await (this as any).outreachEmailDraft.findUnique({ where: { id } });
    return row ? this.outreachDraftFromRow(row) : null;
  }

  async updateOutreachEmailDraft(
    id: string,
    data: Partial<{ subject: string; bodyText: string; diff: string; status: string; sentAt: Date }>,
  ) {
    const row = await (this as any).outreachEmailDraft.update({ where: { id }, data });
    return this.outreachDraftFromRow(row);
  }

  private outreachTargetFromRow(r: any) {
    return {
      id: r.id,
      name: r.name,
      websiteUrl: r.websiteUrl ?? undefined,
      storeUrl: r.storeUrl ?? undefined,
      notes: r.notes,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      contacts: (r.contacts ?? []).map((c: any) => this.outreachContactFromRow(c)),
      drafts: (r.drafts ?? []).map((d: any) => this.outreachDraftFromRow(d)),
    };
  }

  private outreachContactFromRow(r: any) {
    return {
      id: r.id,
      targetId: r.targetId,
      name: r.name,
      email: r.email,
      role: r.role ?? undefined,
      status: r.status,
      source: r.source,
      sourceUrl: r.sourceUrl ?? undefined,
      selected: r.selected,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  private outreachDraftFromRow(r: any) {
    return {
      id: r.id,
      targetId: r.targetId,
      contactId: r.contactId ?? undefined,
      subject: r.subject,
      bodyText: r.bodyText,
      originalNotes: r.originalNotes,
      diff: r.diff ?? undefined,
      status: r.status,
      sentAt: r.sentAt?.toISOString(),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  private normalizeLegacySettings(settings?: Partial<UserSettings> & { homeLocation?: string }): UserSettings {
    const legacyLocation = settings?.homeLocation?.split(',').map((part) => part.trim()) ?? [];
    const homeCity = settings?.homeCity ?? (legacyLocation.length > 1 ? legacyLocation[0] : '');
    const homeCountry = settings?.homeCountry ?? (legacyLocation.length > 1 ? legacyLocation.slice(1).join(', ') : legacyLocation[0] || DEFAULT_SETTINGS.homeCountry);
    return {
      ...DEFAULT_SETTINGS,
      ...settings,
      homeCity,
      homeCountry,
      weights: { ...DEFAULT_SETTINGS.weights, ...settings?.weights },
    };
  }
}
