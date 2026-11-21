import { z } from 'zod';

export const ExtractedJobSchema = z.object({
  company: z.string().nullable(),
  role: z.string().nullable(),
  location: z.string().nullable(),
  remote: z.enum(['yes', 'no', 'unclear']).default('unclear'),
  pay: z.object({
    stated: z.string().nullable(),
    signals: z.array(z.string()).default([]),
  }).default({ stated: null, signals: [] }),
  contract: z.string().nullable().default(null),
  seniority_required: z.string().nullable().default(null),
  apply: z.object({
    method: z.enum(['email', 'form', 'test', 'unknown']).default('unknown'),
    target: z.string().nullable(),
  }).default({ method: 'unknown', target: null }),
  deadline: z.string().nullable().default(null),
  requirements: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      type: z.enum(['must', 'nice']).default('must'),
      kind: z.string().default('skill'),
    }),
  ).default([]),
  legitimacy: z.object({
    verdict: z.enum(['pass', 'flag', 'fail']).default('pass'),
    reasons: z.array(z.string()).default([]),
  }).default({ verdict: 'pass', reasons: [] }),
  reject: z.object({
    rule: z.string().nullable().default(null),
    reason: z.string().nullable().default(null),
  }).default({ rule: null, reason: null }),
});

export const ScoredJobSchema = z.object({
  audit: z.array(
    z.object({
      req_id: z.string(),
      label: z.enum(['CONFIRMED', 'GAP', 'UNKNOWN']).default('UNKNOWN'),
      evidence: z.array(z.string()).default([]),
      stretch: z.boolean().default(false),
      note: z.string().default(''),
    }),
  ).default([]),
  criteria: z.array(
    z.object({
      name: z.string(),
      max: z.number().default(0),
      score_min: z.number().default(0),
      score_max: z.number().default(0),
      reasoning: z.string().default(''),
    }),
  ).default([]),
  blocking_gaps: z.array(
    z.object({
      req_id: z.string(),
      realistically_disqualifying: z.boolean().default(false),
      reasoning: z.string().default(''),
    }),
  ).default([]),
  unknowns: z.array(
    z.object({
      req_id: z.string().optional(),
      question_hint: z.string().default(''),
    }),
  ).default([]),
  reasoning: z.string().default(''),
  digest_summary: z.string().default(''),
});

export const QuestionsResultSchema = z.object({
  questions: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      answer_format: z.string().default(''),
      unlocks_jobs: z.array(z.string()).default([]),
      impact: z.enum(['high', 'med', 'low']).default('low'),
    }),
  ).default([]),
});

export const AnswerResultSchema = z.object({
  proposed_facts: z.array(
    z.object({
      text: z.string(),
      section: z.string().default('Experience'),
      replaces_id: z.string().nullable().default(null),
      source_answer_id: z.string().default(''),
    }),
  ).default([]),
  conflicts: z.array(
    z.object({
      existing_id: z.string().default(''),
      new_text: z.string().default(''),
    }),
  ).default([]),
  cv_changes: z.array(
    z.object({
      section: z.string().default(''),
      before: z.string().default(''),
      after: z.string().default(''),
    }),
  ).default([]),
  followup_questions: z.array(z.unknown()).default([]),
});

export const DraftResultSchema = z.object({
  cv_variant: z.object({
    summary: z.string().default(''),
    section_order: z.array(z.string()).default([]),
    notes: z.string().default(''),
  }).default({ summary: '', section_order: [], notes: '' }),
  cover_letter: z.object({
    paragraphs: z.array(
      z.object({
        text: z.string(),
        claims: z.array(z.string()).default([]),
      }),
    ).default([]),
  }).default({ paragraphs: [] }),
  email: z.object({
    subject: z.string().default(''),
    body: z.string().default(''),
  }).optional(),
  form_answers: z.array(
    z.object({
      field: z.string(),
      answer: z.string(),
    }),
  ).optional(),
  claims: z.array(
    z.object({
      statement: z.string(),
      profile_id: z.string(),
      stretch: z.boolean().default(false),
    }),
  ).default([]),
  why: z.string().default(''),
});

export const VerificationResultSchema = z.object({
  pass: z.boolean(),
  issues: z.array(
    z.object({
      sentence: z.string(),
      problem: z.enum(['unsupported', 'overstated', 'inconsistent', 'unmarked_stretch', 'general']),
      profile_id: z.string().nullable().default(null),
    }),
  ).default([]),
});

export const ProfileImportSchema = z.object({
  proposed_facts: z.array(
    z.object({
      text: z.string(),
      section: z.string().default('Experience'),
      evidence: z.string().optional(),
      source: z.string().optional(),
    }),
  ).default([]),
});

export const FactDedupeSchema = z.object({
  matches: z.array(
    z.object({
      candidate_id: z.string(),
      existing_id: z.string(),
      reason: z.string(),
    }),
  ).default([]),
});
