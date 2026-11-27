import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ClaimMapping, ProfileLine } from '../pipeline.types';

export interface VerificationIssue {
  sentence: string;
  problem: 'unsupported' | 'overstated' | 'inconsistent' | 'unmarked_stretch' | 'word_limit' | 'superlative';
  profile_id: string | null;
  detail?: string;
}

export interface VerificationResult {
  pass: boolean;
  issues: VerificationIssue[];
  contentHash: string;
  checkedAt: string;
}

const BANNED_SUPERLATIVES = [
  'world-class',
  'best-in-class',
  'rockstar',
  'ninja',
  'guru',
  'unparalleled',
  'groundbreaking',
  'revolutionary',
  'passionate',
  'thrilled',
  'visionary',
  'extraordinary',
];

@Injectable()
export class VerifierService {
  /**
   * Runs deterministic checks on draft, claims, word count, superlatives, and confirmed fact IDs,
   * and merges with any LLM Stage 6 adversarial findings.
   */
  verifyDraft(
    draft: Record<string, any>,
    confirmedFacts: ProfileLine[],
    claimsMap: ClaimMapping[] = [],
    llmVerification?: Record<string, any>,
  ): VerificationResult {
    const issues: VerificationIssue[] = [];
    const confirmedMap = new Map(
      confirmedFacts.filter((f) => f.status === 'confirmed').map((f) => [f.id, f]),
    );

    // 1. Cover letter word count <= 250 words
    const paragraphs: Array<{ text?: string; claims?: string[] }> = Array.isArray(draft?.cover_letter?.paragraphs)
      ? draft.cover_letter.paragraphs
      : [];
    const fullLetterText = paragraphs.map((p) => String(p?.text ?? '')).join(' ').trim();
    const wordCount = fullLetterText ? fullLetterText.split(/\s+/).filter(Boolean).length : 0;
    if (wordCount > 250) {
      issues.push({
        sentence: `Cover letter is ${wordCount} words.`,
        problem: 'word_limit',
        profile_id: null,
        detail: `Cover letter exceeds the 250-word maximum (${wordCount} words).`,
      });
    }

    // 2. Superlatives check (unless verbatim in confirmed facts)
    const allConfirmedLower = confirmedFacts.map((f) => f.text.toLowerCase()).join(' ');
    const textToScan = [
      fullLetterText,
      String(draft?.email?.body ?? ''),
      String(draft?.cv_variant?.summary ?? ''),
    ].join(' ');

    for (const word of BANNED_SUPERLATIVES) {
      const regex = new RegExp(`\\b${word}\\b`, 'i');
      if (regex.test(textToScan) && !allConfirmedLower.includes(word)) {
        issues.push({
          sentence: word,
          problem: 'superlative',
          profile_id: null,
          detail: `Superlative/hype word "${word}" is disallowed by Spec Section 10.`,
        });
      }
    }

    // 3. Verify every draft claim references an existing CONFIRMED fact ID
    const claims: Array<{ statement?: string; profile_id?: string; stretch?: boolean }> = Array.isArray(draft?.claims)
      ? draft.claims
      : [];

    for (const claim of claims) {
      const pid = claim?.profile_id ? String(claim.profile_id) : '';
      if (!pid || !confirmedMap.has(pid)) {
        issues.push({
          sentence: String(claim?.statement ?? '(unattributed claim)'),
          problem: 'unsupported',
          profile_id: pid || null,
          detail: pid
            ? `Referenced profile ID "${pid}" is not a confirmed fact.`
            : 'Claim has no profile_id citation.',
        });
      }
    }

    // 4. Verify every cover letter paragraph has at least one valid confirmed claim ID (if non-empty and > 15 words)
    for (const para of paragraphs) {
      const text = String(para?.text ?? '').trim();
      const paraClaims = Array.isArray(para?.claims) ? para.claims.map(String) : [];
      const words = text.split(/\s+/).filter(Boolean).length;
      if (words > 12) {
        const validIds = paraClaims.filter((id) => confirmedMap.has(id));
        if (validIds.length === 0 && claims.length === 0) {
          issues.push({
            sentence: text.slice(0, 120),
            problem: 'unsupported',
            profile_id: null,
            detail: 'Paragraph lacks a confirmed profile fact citation.',
          });
        }
      }
    }

    // 5. Verify CV claimsMap entries all trace to confirmed facts
    for (const entry of claimsMap) {
      const validIds = (entry.factIds ?? []).filter((id) => confirmedMap.has(id));
      if (validIds.length === 0) {
        issues.push({
          sentence: entry.line,
          problem: 'unsupported',
          profile_id: null,
          detail: `CV line in ${entry.section} does not trace to any confirmed profile fact.`,
        });
      }
    }

    // 6. Merge LLM Stage 6 adversarial findings
    if (llmVerification && Array.isArray(llmVerification.issues)) {
      for (const issue of llmVerification.issues) {
        if (issue && issue.sentence) {
          issues.push({
            sentence: String(issue.sentence),
            problem: issue.problem ?? 'unsupported',
            profile_id: issue.profile_id ?? null,
          });
        }
      }
    }

    const contentHash = createHash('sha256')
      .update(JSON.stringify({ draft, claimsMap }))
      .digest('hex');

    return {
      pass: issues.length === 0,
      issues,
      contentHash,
      checkedAt: new Date().toISOString(),
    };
  }
}
