const assert = require('node:assert');
const { RedactionService } = require('../dist/redaction/redaction.service');
const { ExtractedJobSchema, VerificationResultSchema } = require('../dist/llm/stage-schemas');
const { generateCV } = require('../dist/spikes/pdf-spike');

async function run() {
  console.log('--- RUNNING PHASE 0 ACCEPTANCE TESTS ---');

  // Test 1: Redaction of applicant name, emails, phone numbers, IDs, tax PINs
  console.log('Test 1: Redaction Layer PII Masking & Reversibility...');
  const redaction = new RedactionService();
  const applicantName = 'Joshua Kyalo';
  const input = 'Applicant Joshua Kyalo. Reachable at joshua@example.com or +254 712 345678. National ID: 12345678, KRA: A012345678Z, PO Box 12345, Nairobi.';

  const { redactedText, mapping, redactionRan } = redaction.redact(input, applicantName);
  assert.strictEqual(redactionRan, true, 'Redaction flag should be true');
  assert(!redactedText.includes('Joshua Kyalo'), 'Applicant full name must not appear');
  assert(!redactedText.includes('joshua@example.com'), 'Email must not appear');
  assert(!redactedText.includes('+254 712 345678'), 'Phone must not appear');
  assert(!redactedText.includes('12345678'), 'National ID must not appear');
  assert(!redactedText.includes('A012345678Z'), 'Tax PIN must not appear');

  const restored = redaction.restore(redactedText, mapping);
  assert.strictEqual(restored, input, 'Restored text must match original input exactly');
  console.log('✓ PASS: Redaction and exact reconstruction verified.');

  // Test 2: Recursive Object Redaction
  console.log('Test 2: Redaction Layer nested object traversing...');
  const data = {
    candidate: 'Joshua Kyalo',
    contacts: ['joshua@example.com'],
    profile: {
      note: 'Call Joshua at 0712345678',
    },
  };
  const { redacted, redactionRan: ranObj } = redaction.redactObject(data, applicantName);
  assert.strictEqual(ranObj, true);
  assert(!redacted.candidate.includes('Joshua'));
  assert(!redacted.contacts[0].includes('joshua@example.com'));
  assert(!redacted.profile.note.includes('0712345678'));
  console.log('✓ PASS: Nested object PII redaction verified.');

  // Test 3: Zod Schema Validation
  console.log('Test 3: LLM Structured Output Zod Schemas...');
  const validExtraction = {
    company: 'Acme Corp',
    role: 'Backend Engineer',
    location: 'Nairobi',
    remote: 'yes',
    pay: { stated: 'KES 250,000/mo', signals: ['competitive'] },
    contract: 'full-time',
    seniority_required: 'mid',
    apply: { method: 'email', target: 'jobs@acme.com' },
    deadline: '2026-12-01',
    requirements: [{ id: 'R1', text: 'NestJS experience', type: 'must', kind: 'skill' }],
    legitimacy: { verdict: 'pass', reasons: [] },
    reject: { rule: null, reason: null },
  };
  const parseResult = ExtractedJobSchema.safeParse(validExtraction);
  assert.strictEqual(parseResult.success, true, 'Valid extraction should pass schema validation');

  const invalidExtraction = {
    company: 'Acme Corp',
    remote: 'invalid_choice',
  };
  const invalidResult = ExtractedJobSchema.safeParse(invalidExtraction);
  assert.strictEqual(invalidResult.success, false, 'Invalid enum value should fail schema validation');
  console.log('✓ PASS: Schema enforcement and rejection of malformed outputs verified.');

  // Test 4: PDF Benchmark & Memory
  console.log('Test 4: PDF Generation Memory Benchmark...');
  const sampleCV = {
    name: 'Joshua Kyalo',
    contact: {
      location: 'Nairobi, Kenya',
      email: 'joshua@example.com',
      phone: '+254 700 000000',
      github: 'github.com/joshua',
    },
    summary: 'Full-stack software engineer specializing in resilient backend architectures and TypeScript.',
    skills: {
      Backend: ['TypeScript', 'NestJS', 'PostgreSQL', 'Redis', 'BullMQ'],
      Frontend: ['Next.js', 'React', 'TailwindCSS'],
    },
    experience: [
      {
        role: 'Backend Engineer',
        company: 'Fieldnote Software',
        period: '2023 - Present',
        highlights: ['Built quota-aware LLM gateway', 'Designed idempotent job pipeline'],
      },
    ],
    education: [
      {
        degree: 'B.Sc. in Computer Science',
        institution: 'University of Nairobi',
        year: '2023',
      },
    ],
  };

  const { buffer, peakMemoryMb } = await generateCV(sampleCV);
  assert(buffer.length > 2000, 'CV PDF buffer should be non-empty and well-formed');
  assert(peakMemoryMb < 300, `Peak memory (${peakMemoryMb} MB) must remain below 300 MB`);
  console.log(`✓ PASS: Generated ${buffer.length} bytes PDF. Peak memory: ${peakMemoryMb} MB (well below 300 MB limit).`);

  console.log('\n========================================');
  console.log('ALL PHASE 0 ACCEPTANCE TESTS PASSED! ✓');
  console.log('========================================');
}

run().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
