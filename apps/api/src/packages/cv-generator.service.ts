import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ClaimMapping, PipelineJob, ProfileLine, TailoredCvData, UserSettings } from '../pipeline.types';

const PDFDocument = require('pdfkit');

export interface GeneratedCvResult {
  cvData: TailoredCvData;
  claimsMap: ClaimMapping[];
  factIdsUsed: string[];
  pdfBuffer: Buffer;
  contentHash: string;
  peakMemoryMb: number;
  pageCount: number;
}

@Injectable()
export class CvGeneratorService {
  /**
   * Selects & orders confirmed facts tailored to a specific job posting,
   * builds an exact line-by-line claims map, and renders a deterministic
   * one-page ATS-friendly PDF using PDFKit.
   */
  async buildForJob(
    job: PipelineJob,
    settings: UserSettings,
    confirmedFacts: ProfileLine[],
    draftSummary?: string,
  ): Promise<GeneratedCvResult> {
    const confirmed = confirmedFacts.filter((f) => f.status === 'confirmed');
    const ranked = this.rankFactsForJob(job, confirmed);

    const claimsMap: ClaimMapping[] = [];
    const factIdsSet = new Set<string>();

    const recordClaim = (line: string, section: string, factIds: string[], stretch = false) => {
      if (!line.trim()) return;
      claimsMap.push({ line: line.trim(), section, factIds, stretch });
      for (const id of factIds) factIdsSet.add(id);
    };

    // 1. Summary: either use LLM-drafted summary backed by top facts, or deterministic summary
    const topFacts = ranked.slice(0, 4);
    const summaryFactIds = topFacts.map((f) => f.fact.id);
    const roleLabel = job.extraction?.role || 'Software Engineer';
    const summary =
      draftSummary?.trim() ||
      (topFacts.length > 0
        ? `Candidate targeting ${roleLabel} with verified background in ${topFacts
            .map((f) => f.fact.tools?.slice(0, 2).join(', ') || f.fact.section)
            .filter(Boolean)
            .slice(0, 3)
            .join(', ')}. ${topFacts[0].fact.text}`
        : `Candidate targeting ${roleLabel}.`);
    if (summaryFactIds.length > 0) {
      recordClaim(summary, 'Summary', summaryFactIds);
    }

    // 2. Skills grouping (prioritize skills matching the posting)
    const skillFacts = ranked.filter((r) => /skill|tech|stack|tool|language/i.test(r.fact.section));
    const toolSkills = ranked.flatMap((r) =>
      (r.fact.tools ?? []).map((tool) => ({ tool, factId: r.fact.id, score: r.score })),
    );

    const skillGroups = new Map<string, { items: Set<string>; factIds: Set<string>; maxScore: number }>();
    for (const item of skillFacts) {
      const cat = item.fact.section || 'Technical Skills';
      const group = skillGroups.get(cat) ?? { items: new Set(), factIds: new Set(), maxScore: 0 };
      group.items.add(item.fact.text);
      group.factIds.add(item.fact.id);
      group.maxScore = Math.max(group.maxScore, item.score);
      skillGroups.set(cat, group);
      recordClaim(`${cat}: ${item.fact.text}`, 'Skills', [item.fact.id]);
    }
    if (toolSkills.length > 0) {
      const cat = 'Core Tools & Technologies';
      const group = skillGroups.get(cat) ?? { items: new Set(), factIds: new Set(), maxScore: 0 };
      const sortedTools = [...toolSkills].sort((a, b) => b.score - a.score);
      for (const t of sortedTools.slice(0, 14)) {
        group.items.add(t.tool);
        group.factIds.add(t.factId);
        group.maxScore = Math.max(group.maxScore, t.score);
      }
      if (group.items.size > 0) {
        skillGroups.set(cat, group);
        recordClaim(`${cat}: ${[...group.items].join(', ')}`, 'Skills', [...group.factIds]);
      }
    }

    const skills = [...skillGroups.entries()]
      .sort((a, b) => b[1].maxScore - a[1].maxScore)
      .map(([category, data]) => ({
        category,
        items: [...data.items],
        factIds: [...data.factIds],
      }));

    // 3. Experience (select top 6 most relevant experience facts)
    const expFacts = ranked
      .filter((r) => /experience|work|role|employment|career/i.test(r.fact.section))
      .slice(0, 6);
    const experience = expFacts.map((r) => {
      const period = [r.fact.startDate, r.fact.endDate].filter(Boolean).join(' – ') || undefined;
      const lineText = r.fact.outcome ? `${r.fact.text} (${r.fact.outcome})` : r.fact.text;
      recordClaim(lineText, 'Experience', [r.fact.id]);
      return {
        role: r.fact.section,
        company: r.fact.source?.replace(/^CV upload.*$/i, '').trim() || undefined,
        period,
        highlights: [{ text: lineText, factIds: [r.fact.id] }],
      };
    });

    // 4. Projects (select top 4 relevant project facts)
    const projFacts = ranked
      .filter((r) => /project|github|portfolio|open source/i.test(r.fact.section))
      .slice(0, 4);
    const projects = projFacts.map((r) => {
      recordClaim(r.fact.text, 'Projects', [r.fact.id]);
      return {
        name: r.fact.source || 'Project',
        links: r.fact.links?.length ? r.fact.links : r.fact.sourceUrl ? [r.fact.sourceUrl] : undefined,
        highlights: [{ text: r.fact.text, factIds: [r.fact.id] }],
      };
    });

    // 5. Education
    const eduFacts = ranked
      .filter((r) => /education|degree|cert|qualification|academic/i.test(r.fact.section))
      .slice(0, 3);
    const education = eduFacts.map((r) => {
      recordClaim(r.fact.text, 'Education', [r.fact.id]);
      return {
        degree: r.fact.text,
        year: [r.fact.startDate, r.fact.endDate].filter(Boolean).join(' – ') || undefined,
        factIds: [r.fact.id],
      };
    });

    const location = [settings.homeCity, settings.homeCountry].filter(Boolean).join(', ');
    const cvData: TailoredCvData = {
      name: settings.name,
      contact: {
        location,
        github: settings.githubUrl || undefined,
      },
      summary,
      skills,
      experience,
      projects,
      education,
    };

    const { buffer, peakMemoryMb, pageCount } = await this.renderPdf(cvData);
    const factIdsUsed = [...factIdsSet];
    const contentHash = createHash('sha256')
      .update(JSON.stringify({ cvData, claimsMap }))
      .digest('hex');

    return {
      cvData,
      claimsMap,
      factIdsUsed,
      pdfBuffer: buffer,
      contentHash,
      peakMemoryMb,
      pageCount,
    };
  }

  private rankFactsForJob(job: PipelineJob, facts: ProfileLine[]) {
    // Extract keywords from job posting + requirements + score audit evidence
    const citedInScore = new Set<string>();
    const audit = (job.score?.audit as Array<Record<string, unknown>> | undefined) ?? [];
    for (const item of audit) {
      if (Array.isArray(item.evidence)) {
        for (const id of item.evidence) citedInScore.add(String(id));
      }
    }

    const reqText = [
      job.extraction?.role ?? '',
      ...(job.extraction?.requirements ?? []).map((r) => r.text),
      job.posting.slice(0, 1500),
    ]
      .join(' ')
      .toLowerCase();
    const jobTokens = new Set(
      reqText
        .split(/[^a-z0-9+#.]+/)
        .filter((t) => t.length >= 2),
    );

    return facts
      .map((fact) => {
        let score = 0;
        if (citedInScore.has(fact.id)) score += 50;

        const factText = `${fact.text} ${(fact.tools ?? []).join(' ')} ${fact.outcome ?? ''}`.toLowerCase();
        const factTokens = factText.split(/[^a-z0-9+#.]+/).filter((t) => t.length >= 2);
        for (const token of factTokens) {
          if (jobTokens.has(token)) score += 5;
        }
        // Slight boost for facts with concrete outcomes or dates
        if (fact.outcome) score += 3;
        if (fact.startDate) score += 2;

        return { fact, score };
      })
      .sort((a, b) => b.score - a.score);
  }

  private renderPdf(data: TailoredCvData): Promise<{ buffer: Buffer; peakMemoryMb: number; pageCount: number }> {
    return new Promise((resolvePromise, rejectPromise) => {
      const startMemory = process.memoryUsage().rss / (1024 * 1024);
      let peakMemory = startMemory;
      const trackMemory = () => {
        const current = process.memoryUsage().rss / (1024 * 1024);
        if (current > peakMemory) peakMemory = current;
      };

      const doc = new PDFDocument({
        size: 'A4',
        margin: 34,
        autoFirstPage: true,
        info: {
          Title: `${data.name} - CV`,
          Author: data.name,
        },
      });

      let pageCount = 1;
      doc.on('pageAdded', () => {
        pageCount += 1;
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        trackMemory();
      });
      doc.on('end', () => {
        trackMemory();
        resolvePromise({
          buffer: Buffer.concat(chunks),
          peakMemoryMb: Math.round(peakMemory),
          pageCount,
        });
      });
      doc.on('error', rejectPromise);

      const maxY = doc.page.height - doc.page.margins.bottom - 12;
      const hasSpace = (needed = 24) => doc.y + needed <= maxY;

      // Header
      doc.fontSize(16).font('Helvetica-Bold').text(data.name, { align: 'center' });
      doc.moveDown(0.15);
      const contactLine = [data.contact.location, data.contact.email, data.contact.phone, data.contact.github]
        .filter(Boolean)
        .join('  |  ');
      if (contactLine) {
        doc.fontSize(8.5).font('Helvetica').text(contactLine, { align: 'center' });
      }
      doc.moveDown(0.5);

      const sectionHeader = (title: string) => {
        if (!hasSpace(28)) return false;
        doc.fontSize(10).font('Helvetica-Bold').text(title.toUpperCase());
        doc
          .moveTo(doc.page.margins.left, doc.y)
          .lineTo(doc.page.width - doc.page.margins.right, doc.y)
          .lineWidth(0.5)
          .strokeColor('#333333')
          .stroke();
        doc.moveDown(0.25);
        return true;
      };

      // Summary
      if (data.summary && sectionHeader('Summary')) {
        doc.fontSize(8.8).font('Helvetica').text(data.summary, { lineGap: 1.2 });
        doc.moveDown(0.4);
      }

      // Skills
      if (data.skills.length > 0 && sectionHeader('Skills')) {
        for (const skillGroup of data.skills) {
          if (!hasSpace(14)) break;
          doc.fontSize(8.6).font('Helvetica-Bold').text(`${skillGroup.category}: `, { continued: true });
          doc.font('Helvetica').text(skillGroup.items.join(', '));
        }
        doc.moveDown(0.4);
      }

      // Experience
      if (data.experience.length > 0 && sectionHeader('Experience')) {
        for (const exp of data.experience) {
          if (!hasSpace(24)) break;
          const header = [exp.role, exp.company, exp.period].filter(Boolean).join(' · ');
          if (header) {
            doc.fontSize(9).font('Helvetica-Bold').text(header);
          }
          for (const h of exp.highlights) {
            if (!hasSpace(14)) break;
            doc.fontSize(8.6).font('Helvetica').text(`• ${h.text}`, { indent: 8, lineGap: 1 });
          }
          doc.moveDown(0.25);
        }
      }

      // Projects
      if (data.projects.length > 0 && sectionHeader('Projects')) {
        for (const proj of data.projects) {
          if (!hasSpace(22)) break;
          const header = [proj.name, proj.links?.[0]].filter(Boolean).join(' · ');
          doc.fontSize(9).font('Helvetica-Bold').text(header);
          for (const h of proj.highlights) {
            if (!hasSpace(14)) break;
            doc.fontSize(8.6).font('Helvetica').text(`• ${h.text}`, { indent: 8, lineGap: 1 });
          }
          doc.moveDown(0.25);
        }
      }

      // Education
      if (data.education.length > 0 && sectionHeader('Education')) {
        for (const edu of data.education) {
          if (!hasSpace(14)) break;
          const line = [edu.degree, edu.institution, edu.year].filter(Boolean).join(' · ');
          doc.fontSize(8.6).font('Helvetica').text(`• ${line}`, { indent: 8 });
        }
      }

      doc.end();
    });
  }
}
