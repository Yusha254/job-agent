import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { DatabaseStore } from '../database.store';
import { LlmGateway } from '../llm/llm-gateway.service';
import { RedactionService } from '../redaction/redaction.service';
import { ContactFinderService } from './contact-finder.service';
import { CvGeneratorService } from '../packages/cv-generator.service';
import { VerifierService } from '../packages/verifier.service';
import { OUTREACH_POLISH } from '../pipeline-prompts';
import { PipelineJob, UserSettings } from '../pipeline.types';
import { StructuredLogger } from '../common/logger.service';

const PolishLlmSchema = z.object({
  subject: z.string(),
  suggestedSubjects: z.array(z.string()),
  polishedBody: z.string(),
});

@Injectable()
export class OutreachService {
  constructor(
    private readonly store: DatabaseStore,
    private readonly llm: LlmGateway,
    private readonly redaction: RedactionService,
    private readonly contactFinder: ContactFinderService,
    private readonly cvGenerator: CvGeneratorService,
    private readonly verifier: VerifierService,
    private readonly logger: StructuredLogger,
  ) {}

  // ── Target CRUD ──────────────────────────────────────────────────────────

  async createTarget(data: { name: string; websiteUrl?: string; storeUrl?: string; notes?: string }) {
    return this.store.createOutreachTarget(data);
  }

  async getTarget(id: string) {
    const target = await this.store.getOutreachTarget(id);
    if (!target) throw new NotFoundException(`Outreach target ${id} not found`);
    return target;
  }

  async listTargets(status?: string) {
    return this.store.listOutreachTargets(status);
  }

  async updateTarget(
    id: string,
    data: Partial<{ name: string; websiteUrl: string; storeUrl: string; notes: string; status: string }>,
  ) {
    return this.store.updateOutreachTarget(id, data);
  }

  // ── Contact Finding ──────────────────────────────────────────────────────

  async findContactsForTarget(targetId: string, htmlSnippet?: string) {
    const target = await this.getTarget(targetId);
    const candidates = await this.contactFinder.findContacts({
      name: target.name,
      websiteUrl: target.websiteUrl,
      storeUrl: target.storeUrl,
      notes: target.notes,
      htmlSnippet,
    });

    const added = [];
    for (const c of candidates) {
      // Check if contact with same email already exists
      const existing = (target.contacts ?? []).find((x: any) => x.email.toLowerCase() === c.email.toLowerCase());
      if (!existing) {
        const row = await this.store.addOutreachContact({
          targetId,
          name: c.name,
          email: c.email,
          role: c.role,
          status: c.status,
          source: c.source,
          sourceUrl: c.sourceUrl,
        });
        added.push(row);
      }
    }

    return this.getTarget(targetId);
  }

  async addContactManually(targetId: string, data: { name: string; email: string; role?: string }) {
    await this.getTarget(targetId);
    return this.store.addOutreachContact({
      targetId,
      name: data.name,
      email: data.email,
      role: data.role,
      status: 'published',
      source: 'manual',
    });
  }

  async selectContact(targetId: string, contactId: string) {
    await this.getTarget(targetId);
    return this.store.selectOutreachContact(targetId, contactId);
  }

  // ── Email Polish ─────────────────────────────────────────────────────────

  async polishEmail(targetId: string, opts?: { contactId?: string }) {
    const target = await this.getTarget(targetId);
    if (!target.notes.trim()) {
      throw new BadRequestException('Target notes cannot be empty to polish an outreach email');
    }

    // Replace PII & 3rd party names before sending to LLM
    const redactionRes = this.redaction.redact(target.notes);

    const result = await this.llm.json({
      stage: 'outreach_polish',
      lane: 'interactive',
      system: OUTREACH_POLISH,
      input: {
        appName: target.name,
        notes: redactionRes.redactedText,
      },
      schema: PolishLlmSchema,
    });

    // Unredact result using restore
    const subject = this.redaction.restore(result.subject, redactionRes.mapping);
    const suggestedSubjects = result.suggestedSubjects.map((s) => this.redaction.restore(s, redactionRes.mapping));
    const polishedBody = this.redaction.restore(result.polishedBody, redactionRes.mapping);

    const diff = this.generateSimpleDiff(target.notes, polishedBody);

    const draft = await this.store.createOutreachEmailDraft({
      targetId,
      contactId: opts?.contactId,
      subject,
      bodyText: polishedBody,
      originalNotes: target.notes,
      diff,
    });

    this.logger.log('outreach_email_polished', { targetId, draftId: draft.id });

    return {
      draft,
      suggestedSubjects,
    };
  }

  // ── Targeted CV Generation ───────────────────────────────────────────────

  async generateTargetedCv(targetId: string) {
    const target = await this.getTarget(targetId);
    const [settings, profile] = await Promise.all([
      this.store.getSettings(),
      this.store.listProfile(),
    ]);

    // Synthetic job for CV generation
    const syntheticJob: PipelineJob = {
      id: `outreach-${targetId}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      sourceUrl: target.websiteUrl || target.storeUrl || '',
      applyUrl: target.websiteUrl || '',
      posting: `${target.name}\n${target.notes}`,
      status: 'SCORED',
      extraction: {
        role: `Engineer for ${target.name}`,
        company: target.name,
        location: null,
        remote: 'yes',
        pay: { stated: null, signals: [] },
        contract: null,
        seniority_required: null,
        apply: { method: 'email', target: null },
        deadline: null,
        requirements: [],
        legitimacy: { verdict: 'pass', reasons: [] },
        reject: { rule: null, reason: null },
      },
    };

    const cvResult = await this.cvGenerator.buildForJob(
      syntheticJob,
      settings,
      profile,
      `Full-stack and product-minded software engineer targeting ${target.name}. Verified experience in robust web/mobile applications and high-quality software craftsmanship.`,
    );

    // Verify against fabrication
    const verifyResult = this.verifier.verifyDraft(
      {
        cv_variant: {
          summary: cvResult.cvData.summary,
          section_order: ['summary', 'skills', 'experience', 'projects', 'education'],
          notes: '',
        },
        cover_letter: { paragraphs: [] },
        email: { subject: '', body: '' },
        form_answers: [],
        claims: cvResult.claimsMap.map((c) => ({
          statement: c.line,
          profile_id: c.factIds[0] || '',
          stretch: c.stretch,
        })),
        why: 'Targeted outreach',
      },
      profile,
      cvResult.claimsMap,
    );

    return {
      pdfBytes: cvResult.pdfBuffer.toString('base64'),
      claimsMap: cvResult.claimsMap,
      verification: verifyResult,
      pageCount: cvResult.pageCount,
    };
  }

  // ── Manual Send ──────────────────────────────────────────────────────────

  async sendOutreach(targetId: string, draftId: string) {
    const target = await this.getTarget(targetId);
    const draft = await this.store.getOutreachEmailDraft(draftId);
    if (!draft) throw new NotFoundException(`Draft ${draftId} not found`);

    const selectedContact = (target.contacts ?? []).find((c: any) => c.selected) || target.contacts?.[0];
    if (!selectedContact) {
      throw new BadRequestException('Cannot send outreach without a selected contact');
    }

    // Invariant: Outreach sends are strictly manual (triggered by explicit Joshua action)
    const now = new Date();
    await this.store.updateOutreachEmailDraft(draftId, {
      status: 'SENT',
      sentAt: now,
    });

    await this.store.updateOutreachTarget(targetId, {
      status: 'SENT',
    });

    // Schedule a follow-up reminder 5 days from now
    const followUpDate = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
    await this.store.createTodo({
      jobId: undefined,
      description: `Follow up on outreach to ${target.name} (${selectedContact.email}) if no reply received.`,
      deadline: followUpDate,
    });

    this.logger.log('outreach_sent', {
      targetId,
      draftId,
      recipientEmail: selectedContact.email,
      sentAt: now.toISOString(),
    });

    return {
      sent: true,
      recipientEmail: selectedContact.email,
      sentAt: now.toISOString(),
      followUpDue: followUpDate.toISOString(),
    };
  }

  private generateSimpleDiff(original: string, polished: string): string {
    const origLines = original.split('\n').filter((l) => l.trim().length > 0);
    const polLines = polished.split('\n').filter((l) => l.trim().length > 0);

    const diffLines: string[] = ['--- Original Notes', '+++ Polished Draft'];
    origLines.forEach((line) => diffLines.push(`- ${line}`));
    polLines.forEach((line) => diffLines.push(`+ ${line}`));

    return diffLines.join('\n');
  }
}
