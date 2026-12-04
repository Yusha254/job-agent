import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseStore } from './database.store';
import { DocumentReader } from './document-reader';
import type { UploadedDocument } from './document-reader';
import { FACT_DEDUPE, PROFILE_IMPORT } from './pipeline-prompts';
import { ModelClient } from './model-client';
import { ProfileLine, StructuredFactDetail } from './pipeline.types';
import { LearningService } from './learning/learning.service';

@Injectable()
export class ProfileService {
  constructor(
    private readonly store: DatabaseStore,
    private readonly model: ModelClient,
    private readonly documents: DocumentReader,
    private readonly learning: LearningService,
  ) {}

  async list() {
    return this.store.listProfile();
  }

  async listProposed() {
    return this.store.listProposedFacts();
  }

  async addFact(input: { text?: string; section?: string; replacesId?: string } & StructuredFactDetail) {
    if (!input.text?.trim()) throw new BadRequestException('Profile text is required.');
    const fact: Record<string, unknown> = {
      id: randomUUID(),
      text: input.text.trim(),
      section: input.section?.trim() || 'Experience',
      source: 'Manual entry',
      replacesId: input.replacesId,
      structured: {
        startDate: input.startDate,
        endDate: input.endDate,
        durationMonths: input.durationMonths,
        outcome: input.outcome,
        tools: input.tools ?? [],
        teamSize: input.teamSize,
        paid: input.paid,
        links: input.links ?? [],
      },
    };
    return this.createProposals([fact], 'Manual entry', '');
  }

  async importPortfolio(url: string) {
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol');
    } catch {
      throw new BadRequestException('Enter a valid portfolio URL (https://...).');
    }
    const response = await fetch(parsed.toString(), {
      headers: { 'User-Agent': 'FieldnoteBot/1.0' },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new BadRequestException(`Portfolio URL returned HTTP ${response.status}.`);
    const html = await response.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 30000);
    const settings = await this.store.getSettings();
    const escapedContent = text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const result = await this.model.json<{ proposed_facts?: Array<Record<string, unknown>> }>(
      this.profilePrompt(PROFILE_IMPORT, settings.name),
      { web_content: `<web_content>${escapedContent}</web_content>`, source: `Portfolio: ${parsed.toString()}` },
      3000,
    );
    const facts = await this.createProposals(result.proposed_facts ?? [], `Portfolio: ${parsed.hostname}`, parsed.toString());
    return { proposed_facts: facts };
  }

  async importCV(file?: UploadedDocument) {
    if (!file) throw new BadRequestException('Choose a CV file to import.');
    const extension = file.originalname.split('.').pop()?.toLowerCase() ?? 'unknown';
    let phase = 'document parsing';
    try {
      const text = await this.documents.read(file);
      phase = 'model profile extraction';
      const settings = await this.store.getSettings();
      const escapedContent = text.slice(0, 40000).replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const result = await this.model.json<{ proposed_facts?: Array<Record<string, unknown>> }>(this.profilePrompt(PROFILE_IMPORT, settings.name), {
        web_content: `<web_content>${escapedContent}</web_content>`, source: `CV upload (${extension})`,
      }, 3000);
      const facts = await this.createProposals(result.proposed_facts ?? [], `CV upload (${extension})`, '');
      console.info(`[CV import] completed: ${extension}, ${file.buffer.length} bytes`);
      return { proposed_facts: facts };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown failure';
      console.error(`[CV import] failed during ${phase}: ${extension}, ${file.buffer.length} bytes (${reason})`);
      throw error;
    }
  }

  async importGithub(url: string) {
    const username = this.githubUsername(url);
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'Fieldnote-Job-Pipeline' };
    const profile = await this.githubJson<Record<string, any>>(`https://api.github.com/users/${encodeURIComponent(username)}`, headers);
    const repositories = (await this.githubJson<Array<Record<string, any>>>(`https://api.github.com/users/${encodeURIComponent(username)}/repos?sort=updated&per_page=30`, headers))
      .filter((repo) => !repo.fork && !repo.archived)
      .slice(0, 8);
    const repositoriesWithReadmes = await Promise.all(repositories.map(async (repo) => {
      try {
        const readme = await this.githubJson<{ content?: string; encoding?: string }>(
          `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repo.name)}/readme`, headers, 8000,
        );
        const decoded = readme.encoding === 'base64' ? Buffer.from(readme.content ?? '', 'base64').toString('utf8') : '';
        return { ...this.repositorySummary(repo), readme: decoded.slice(0, 3500) };
      } catch {
        return { ...this.repositorySummary(repo), readme: '' };
      }
    }));
    const profileUrl = `https://github.com/${username}`;
    const content = JSON.stringify({
      name: profile.name, bio: profile.bio, location: profile.location, profile_url: profile.html_url,
      repositories: repositoriesWithReadmes,
    });
    const settings = await this.store.getSettings();
    const escapedContent = content.slice(0, 40000).replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const result = await this.model.json<{ proposed_facts?: Array<Record<string, unknown>> }>(this.profilePrompt(PROFILE_IMPORT, settings.name), {
      web_content: `<web_content>${escapedContent}</web_content>`, source: `GitHub: ${profileUrl}`,
    }, 3000);
    const facts = await this.createProposals(result.proposed_facts ?? [], `GitHub: ${profileUrl}`, profileUrl);
    await this.store.saveSettings({ ...settings, githubUrl: profileUrl });
    return { proposed_facts: facts };
  }

  async approve(ids: string[]) {
    if (!ids.length) throw new BadRequestException('Select proposed facts to approve.');
    await this.store.approveProposedFacts(ids);
    return this.store.listProfile();
  }

  async reject(id: string) {
    await this.store.removeProposedFacts([id]);
    return { rejected: id };
  }

  async keepProposal(id: string) {
    await this.store.saveProposedFactMatches(id, []);
    return { id, matches: [] };
  }

  async deleteFact(id: string) {
    await this.store.deleteProfileFact(id);
    return { deleted: id };
  }

  async updateStatus(id: string, status: ProfileLine['status']) {
    const facts = await this.store.listProfile();
    if (!facts.some((fact) => fact.id === id)) throw new NotFoundException('Profile line not found.');
    await this.store.setProfileStatus(id, status);
    await this.store.markPackagesStaleForFact(id, `Fact ${id} status changed to ${status}`);
    return { ...(facts.find((fact) => fact.id === id) as ProfileLine), status };
  }

  async updateFact(id: string, changes: Partial<ProfileLine>) {
    const facts = await this.store.listProfile();
    if (!facts.some((fact) => fact.id === id)) throw new NotFoundException('Profile line not found.');
    await this.store.updateProfileFact(id, changes);
    await this.store.markPackagesStaleForFact(id, `Fact ${id} was edited`);
    const updated = await this.store.listProfile();
    return updated.find((fact) => fact.id === id);
  }

  async listStaleFacts() {
    const facts = await this.store.listProfile();
    return facts.filter((fact) => fact.stale);
  }

  async confirmStillTrue(ids: string[]) {
    if (!ids.length) throw new BadRequestException('Select facts to confirm.');
    for (const id of ids) {
      await this.store.markFactReviewed(id);
    }
    return { confirmed: ids.length };
  }

  async getDurationSummary() {
    const facts = (await this.store.listProfile()).filter((fact) => fact.status === 'confirmed');
    const intervals: Array<[number, number]> = [];
    let explicitMonths = 0;

    for (const fact of facts) {
      if (fact.startDate) {
        const start = Date.parse(fact.startDate.length === 7 ? `${fact.startDate}-01` : fact.startDate);
        const end =
          !fact.endDate || fact.endDate.toLowerCase() === 'present'
            ? Date.now()
            : Date.parse(fact.endDate.length === 7 ? `${fact.endDate}-01` : fact.endDate);
        if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
          intervals.push([start, end]);
          continue;
        }
      }
      if (fact.durationMonths && fact.durationMonths > 0) {
        explicitMonths += fact.durationMonths;
      }
    }

    // Merge overlapping intervals to avoid double-counting concurrent roles
    intervals.sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const interval of intervals) {
      const last = merged[merged.length - 1];
      if (!last || interval[0] > last[1]) merged.push(interval);
      else last[1] = Math.max(last[1], interval[1]);
    }
    const intervalMonths = merged.reduce((sum, [s, e]) => sum + Math.max(1, Math.round((e - s) / (1000 * 60 * 60 * 24 * 30.4375))), 0);
    const totalMonths = intervalMonths + explicitMonths;
    return {
      totalMonths,
      totalYears: Number((totalMonths / 12).toFixed(1)),
      datedFactsCount: intervals.length,
    };
  }

  async getProfileVersionHash() {
    const [facts, voiceNotes] = await Promise.all([this.store.listProfile(), this.store.listVoiceNotes()]);
    const confirmedFacts = facts
      .filter((f) => f.status === 'confirmed')
      .map((f) => `${f.id}:${f.text}:${f.startDate ?? ''}:${f.endDate ?? ''}:${f.outcome ?? ''}`)
      .sort();
    const confirmedVoice = voiceNotes
      .filter((v) => v.status === 'confirmed')
      .map((v) => `${v.id}:${v.rule}`)
      .sort();
    return createHash('sha256').update(JSON.stringify({ confirmedFacts, confirmedVoice })).digest('hex').slice(0, 16);
  }

  // --- Voice Profile & Edit Diffs ---

  async listVoiceNotes() {
    return this.store.listVoiceNotes();
  }

  async addVoiceNote(input: { category: string; rule: string; status?: 'proposed' | 'confirmed' }) {
    if (!input.rule?.trim()) throw new BadRequestException('Style rule is required.');
    return this.store.createVoiceNote({
      category: input.category || 'tone',
      rule: input.rule.trim(),
      status: input.status ?? 'proposed',
    });
  }

  async updateVoiceNoteStatus(id: string, status: 'proposed' | 'confirmed' | 'rejected') {
    return this.store.updateVoiceNoteStatus(id, status);
  }

  async recordDraftEdit(jobId: string, field: string, beforeText: string, afterText: string) {
    const diff = await this.store.recordEditDiff({ jobId, field, beforeText, afterText });
    await this.learning.recordEditSignal(jobId, field);
    const proposals: Array<{ category: string; rule: string }> = [];

    // Deterministic style signal extraction from edit diffs
    const beforeWords = beforeText.trim().split(/\s+/).filter(Boolean);
    const afterWords = afterText.trim().split(/\s+/).filter(Boolean);
    if (beforeWords.length > 40 && afterWords.length < beforeWords.length * 0.75) {
      proposals.push({
        category: 'sentence_length',
        rule: 'Prefer shorter, tighter sentences and trim filler phrasing.',
      });
    }

    const removedHype = ['passionate', 'excited', 'thrilled', 'world-class', 'synergy', 'dynamic', 'rockstar', 'ninja'].filter(
      (word) => beforeText.toLowerCase().includes(word) && !afterText.toLowerCase().includes(word),
    );
    if (removedHype.length > 0) {
      proposals.push({
        category: 'phrase_avoid',
        rule: `Avoid superlatives/hype words such as: ${removedHype.join(', ')}`,
      });
    }

    const createdNotes = [];
    for (const p of proposals) {
      createdNotes.push(await this.store.createVoiceNote({ ...p, status: 'proposed', sourceEditId: diff.id }));
    }
    return { diff, proposedVoiceNotes: createdNotes };
  }

  async createProposals(candidates: Array<Record<string, unknown>>, source: string, sourceUrl: string) {
    const profile = await this.store.listProfile();
    const proposed = await this.store.listProposedFacts();
    const existing = [...profile, ...proposed].map((fact) => ({ id: String(fact.id), section: fact.section, text: fact.text }));
    const facts = candidates
      .filter((fact) => typeof fact.text === 'string' && fact.text.trim())
      .map((fact) => ({
        ...fact,
        id: randomUUID(), text: String(fact.text), section: String(fact.section ?? 'Experience'),
        status: 'proposed', source, sourceUrl: sourceUrl || undefined,
        matches: [] as Array<Record<string, unknown>>,
      }));

    if (existing.length && facts.length) {
      try {
        const result = await this.model.json<{ matches?: Array<Record<string, unknown>> }>(FACT_DEDUPE, {
          existing_facts: existing,
          candidate_facts: facts.map((fact) => ({ id: fact.id, section: fact.section, text: fact.text })),
        }, 1200);
        for (const match of result.matches ?? []) {
          const candidate = facts.find((fact) => fact.id === match.candidate_id);
          if (candidate) candidate.matches.push({ id: match.existing_id, reason: match.reason });
        }
      } catch {
        console.warn('[profile] Semantic duplicate check unavailable; proposals were saved without duplicate suggestions.');
      }
    }
    await this.store.createProposedFacts(facts);
    return facts;
  }

  private profilePrompt(template: string, name: string) {
    return template.replaceAll('{{PERSON_NAME}}', name);
  }

  private githubUsername(url: string) {
    try {
      const parsed = new URL(url);
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com' || segments.length !== 1 || !/^[a-z\d-]{1,39}$/i.test(segments[0])) throw new Error('invalid');
      return segments[0];
    } catch {
      throw new BadRequestException('Enter a public profile URL such as https://github.com/username.');
    }
  }

  private repositorySummary(repo: Record<string, any>) {
    return { name: repo.name, description: repo.description, language: repo.language, url: repo.html_url, updated_at: repo.updated_at };
  }

  private async githubJson<T>(url: string, headers: Record<string, string>, timeoutMs = 10000): Promise<T> {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (response.status === 403) throw new BadRequestException('GitHub rate limit reached. Try again later.');
      if (!response.ok) throw new BadRequestException(`GitHub API returned HTTP ${response.status} for ${new URL(url).pathname}.`);
      return await response.json() as T;
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      const reason = error instanceof Error ? error.message : 'unknown network error';
      throw new BadRequestException(`GitHub API request failed: ${reason}`);
    }
  }
}
