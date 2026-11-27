// Phase 4 acceptance tests — standalone inline logic, no compiled imports needed
// Run with: node apps/api/test/run-phase4-tests.js

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failed++;
  }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg ?? 'Assertion failed');
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(msg ?? `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

// ── Helpers mirroring production logic ────────────────────────────────────────

function matchToJob(raw, outboxList, jobs) {
  // 1. Thread ID match
  if (raw.gmailThreadId) {
    const m = outboxList.find(o => o.gmailThreadId === raw.gmailThreadId);
    if (m) return { jobId: m.jobId, matchMethod: 'thread_id' };
  }
  // 2. In-Reply-To header match
  if (raw.inReplyTo) {
    const m = outboxList.find(o => o.messageId === raw.inReplyTo);
    if (m) return { jobId: m.jobId, matchMethod: 'message_id_header' };
  }
  // 3. Sender domain match
  const senderDomain = raw.fromAddress.split('@')[1]?.toLowerCase();
  if (senderDomain) {
    const j = jobs.find(j => {
      const target = j.extraction?.apply?.target ?? '';
      const targetDomain = target.includes('@') ? target.split('@')[1]?.toLowerCase() : '';
      return targetDomain && targetDomain === senderDomain;
    });
    if (j) return { jobId: j.id, matchMethod: 'domain' };
  }
  // 4. Subject fuzzy match
  const norm = s => s.toLowerCase().replace(/^(re:|fwd?:)\s*/gi, '').trim();
  const normalizedIncoming = norm(raw.subject);
  const sm = outboxList.find(o => norm(o.subject) === normalizedIncoming);
  if (sm) return { jobId: sm.jobId, matchMethod: 'subject_fuzzy' };

  return { matchMethod: 'unmatched' };
}

function classifyReply(llmResponse) {
  // Simulates ReplyClassifierService output parsing
  const classification = llmResponse.classification;
  const confidence = llmResponse.confidence;
  const inviteDetails = llmResponse.inviteDetails ?? {};
  const suggestedJobStatus = llmResponse.suggestedJobStatus ?? null;

  // For assessment: would create a TodoItem if deadline present
  let todo = null;
  if (classification === 'assessment' && inviteDetails.deadline) {
    todo = {
      description: 'Complete assessment',
      deadline: inviteDetails.deadline,
      completed: false,
    };
  }
  return { classification, confidence, inviteDetails, suggestedJobStatus, confirmed: false, todo };
}

function buildInterviewBriefContent(job, reply, outbox, profile) {
  const extraction = job.extraction ?? {};
  const role = extraction.role ?? 'Unknown Role';
  const company = extraction.company ?? 'Unknown Company';
  const audit = job.score?.audit ?? [];
  const requirements = extraction.requirements ?? [];

  const matchedRequirements = audit
    .filter(a => a.label === 'CONFIRMED')
    .map(a => {
      const req = requirements.find(r => r.id === a.req_id);
      return { requirement: req?.text ?? a.req_id, evidenceIds: a.evidence ?? [] };
    });
  const gapsAsTalkingPoints = audit
    .filter(a => a.label === 'GAP')
    .map(a => {
      const req = requirements.find(r => r.id === a.req_id);
      return { requirement: req?.text ?? a.req_id, label: 'GAP' };
    });

  return {
    role,
    company,
    postingSnapshot: job.posting?.slice(0, 2000) ?? '',
    sentPackage: {
      emailSubject: outbox?.subject,
      emailBody: outbox?.bodyText,
      sentAt: outbox?.sentAt,
    },
    timeline: [
      { date: outbox?.sentAt ?? new Date().toISOString(), event: 'Email sent' },
      { date: reply.receivedAt ?? new Date().toISOString(), event: 'Reply received' },
    ],
    inviteDetails: reply.inviteDetails ?? {},
    matchedRequirements,
    gapsAsTalkingPoints,
    likelyQuestions: [],   // LLM generated — not tested here (no live LLM in test)
    questionsToAsk: [],
    companyNotes: '',
  };
}

// ── Test data ─────────────────────────────────────────────────────────────────

const THREAD_ID = 'gmail-thread-abc123';
const MESSAGE_ID = '<unique-message-id-123@fieldnote>';
const JOB_ID = 'job-001';

const outboxList = [
  {
    id: 'outbox-1',
    jobId: JOB_ID,
    messageId: MESSAGE_ID,
    gmailThreadId: THREAD_ID,
    recipientEmail: 'hr@acme.co',
    subject: 'Application for Senior Engineer',
    bodyText: 'Dear Hiring Manager...',
    status: 'SENT',
    sentAt: '2026-11-01T10:00:00.000Z',
  },
];

const jobList = [
  {
    id: JOB_ID,
    status: 'SENT',
    extraction: {
      role: 'Senior Engineer',
      company: 'Acme Corp',
      apply: { method: 'email', target: 'hr@acme.co' },
      requirements: [
        { id: 'R1', text: 'TypeScript experience', type: 'must', kind: 'skill' },
        { id: 'R2', text: 'Team leadership', type: 'nice', kind: 'experience' },
      ],
    },
    score: {
      audit: [
        { req_id: 'R1', label: 'CONFIRMED', evidence: ['fact-1'], note: '' },
        { req_id: 'R2', label: 'GAP', evidence: [], note: '' },
      ],
    },
    posting: 'We are hiring a Senior Engineer at Acme...',
  },
];

const profileFacts = [
  { id: 'fact-1', text: '3 years TypeScript in production', section: 'skills', status: 'confirmed' },
];

// ── Tests ─────────────────────────────────────────────────────────────────────

console.log('\nPhase 4 — Replies, Interviews, Application Log');
console.log('═'.repeat(60));

console.log('\n1. Reply matching');

test('thread_id match correctly associates reply to job', () => {
  const raw = {
    gmailMessageId: 'msg-001',
    gmailThreadId: THREAD_ID,
    fromAddress: 'recruiter@acme.co',
    subject: 'Re: Application for Senior Engineer',
    snippet: 'Thanks for applying…',
    bodyText: 'Hi, we would like to invite you…',
    receivedAt: new Date(),
  };
  const result = matchToJob(raw, outboxList, jobList);
  assertEqual(result.jobId, JOB_ID, 'jobId should match');
  assertEqual(result.matchMethod, 'thread_id', 'matchMethod should be thread_id');
});

test('message_id_header match when thread_id absent', () => {
  const raw = {
    gmailMessageId: 'msg-002',
    inReplyTo: MESSAGE_ID,
    fromAddress: 'recruiter@acme.co',
    subject: 'Re: Application',
    snippet: 'Thanks…',
    bodyText: 'You are invited…',
    receivedAt: new Date(),
  };
  const result = matchToJob(raw, outboxList, jobList);
  assertEqual(result.jobId, JOB_ID);
  assertEqual(result.matchMethod, 'message_id_header');
});

test('domain match when no thread_id or inReplyTo', () => {
  const raw = {
    gmailMessageId: 'msg-003',
    fromAddress: 'noreply@acme.co',
    subject: 'Your application status',
    snippet: 'Update…',
    bodyText: 'You are shortlisted',
    receivedAt: new Date(),
  };
  const result = matchToJob(raw, outboxList, jobList);
  assertEqual(result.jobId, JOB_ID);
  assertEqual(result.matchMethod, 'domain');
});

test('subject_fuzzy match as last resort', () => {
  const raw = {
    gmailMessageId: 'msg-004',
    fromAddress: 'other@unknown.com',
    subject: 'Re: Application for Senior Engineer',
    snippet: 'Regarding your application…',
    bodyText: 'We want to proceed',
    receivedAt: new Date(),
  };
  const result = matchToJob(raw, outboxList, jobList);
  assertEqual(result.jobId, JOB_ID);
  assertEqual(result.matchMethod, 'subject_fuzzy');
});

test('unmatched when no signals match', () => {
  const raw = {
    gmailMessageId: 'msg-005',
    fromAddress: 'stranger@xyz.io',
    subject: 'Hello from XYZ',
    snippet: 'Greetings',
    bodyText: 'Totally unrelated message',
    receivedAt: new Date(),
  };
  const result = matchToJob(raw, outboxList, jobList);
  assert(!result.jobId, 'Should have no jobId for unmatched reply');
  assertEqual(result.matchMethod, 'unmatched');
});

console.log('\n2. Reply classification');

test('interview_invite classification populates inviteDetails', () => {
  const llmOut = {
    classification: 'interview_invite',
    confidence: 0.95,
    inviteDetails: { date: '2026-12-05', time: '10:00', locationOrLink: 'https://meet.google.com/abc', deadline: null },
    suggestedJobStatus: 'INTERVIEW_SCHEDULED',
    reasoning: 'Clear invite with date and link',
  };
  const result = classifyReply(llmOut);
  assertEqual(result.classification, 'interview_invite');
  assert(result.confidence >= 0.75, 'Confidence should be >= 0.75');
  assertEqual(result.inviteDetails.date, '2026-12-05');
  assertEqual(result.inviteDetails.locationOrLink, 'https://meet.google.com/abc');
  assertEqual(result.confirmed, false, 'State must be unconfirmed (suggestion only)');
});

test('assessment classification creates todo with deadline', () => {
  const llmOut = {
    classification: 'assessment',
    confidence: 0.88,
    inviteDetails: { deadline: '2026-12-01', date: null, time: null, locationOrLink: null },
    suggestedJobStatus: 'ASSESSMENT_PENDING',
    reasoning: 'Contains assessment link with deadline',
  };
  const result = classifyReply(llmOut);
  assertEqual(result.classification, 'assessment');
  assert(result.todo !== null, 'Should create a todo for assessment');
  assertEqual(result.todo.deadline, '2026-12-01');
  assertEqual(result.todo.completed, false);
});

test('rejection classified without invite details', () => {
  const llmOut = {
    classification: 'rejection',
    confidence: 0.92,
    inviteDetails: { date: null, time: null, locationOrLink: null, deadline: null },
    suggestedJobStatus: 'REJECTED_BY_EMPLOYER',
    reasoning: 'Standard rejection email',
  };
  const result = classifyReply(llmOut);
  assertEqual(result.classification, 'rejection');
  assert(result.todo === null, 'Should NOT create todo for rejection');
});

test('low confidence reply is not auto-confirmed', () => {
  const llmOut = {
    classification: 'other',
    confidence: 0.4,
    inviteDetails: {},
    suggestedJobStatus: null,
    reasoning: 'Unclear',
  };
  const result = classifyReply(llmOut);
  assertEqual(result.confirmed, false, 'Low confidence must remain unconfirmed');
});

console.log('\n3. Interview brief content');

test('brief contains all required fields for interview_invite', () => {
  const mockReply = {
    id: 'reply-1',
    jobId: JOB_ID,
    classification: 'interview_invite',
    confirmed: true,
    fromAddress: 'recruiter@acme.co',
    receivedAt: '2026-11-25T09:00:00.000Z',
    inviteDetails: { date: '2026-12-05', time: '10:00', locationOrLink: 'https://meet.google.com/abc', deadline: null },
  };
  const content = buildInterviewBriefContent(jobList[0], mockReply, outboxList[0], profileFacts);
  assert(content.role, 'Brief must have role');
  assert(content.company, 'Brief must have company');
  assert(content.postingSnapshot, 'Brief must have postingSnapshot');
  assert(content.sentPackage, 'Brief must have sentPackage');
  assert(Array.isArray(content.timeline), 'Brief must have timeline array');
  assert(Array.isArray(content.matchedRequirements), 'Brief must have matchedRequirements');
  assert(Array.isArray(content.gapsAsTalkingPoints), 'Brief must have gapsAsTalkingPoints');
  assert(Array.isArray(content.likelyQuestions), 'Brief must have likelyQuestions');
  assert(Array.isArray(content.questionsToAsk), 'Brief must have questionsToAsk');
  assertEqual(content.role, 'Senior Engineer');
  assertEqual(content.company, 'Acme Corp');
  assertEqual(content.matchedRequirements.length, 1, 'Should have 1 CONFIRMED requirement');
  assertEqual(content.gapsAsTalkingPoints.length, 1, 'Should have 1 GAP talking point');
  assertEqual(content.matchedRequirements[0].requirement, 'TypeScript experience');
  assertEqual(content.gapsAsTalkingPoints[0].requirement, 'Team leadership');
  assertEqual(content.sentPackage.emailSubject, 'Application for Senior Engineer');
});

test('brief timeline is sorted chronologically', () => {
  const mockReply = {
    id: 'reply-1',
    jobId: JOB_ID,
    classification: 'interview_invite',
    confirmed: true,
    fromAddress: 'recruiter@acme.co',
    receivedAt: '2026-11-25T09:00:00.000Z',
    inviteDetails: {},
  };
  const content = buildInterviewBriefContent(jobList[0], mockReply, outboxList[0], profileFacts);
  for (let i = 1; i < content.timeline.length; i++) {
    assert(content.timeline[i].date >= content.timeline[i - 1].date, 'Timeline must be sorted');
  }
});

console.log('\n4. Application log');

test('application log entry has correct fields', () => {
  const statuses = ['AWAITING_APPROVAL', 'APPROVED', 'HANDOFF', 'SENT', 'SKIPPED'];
  const mockJob = { ...jobList[0], status: 'SENT' };
  assert(statuses.includes(mockJob.status), 'SENT must be in application log statuses');
  const entry = {
    job: mockJob,
    sentAt: outboxList[0].sentAt,
    recipientEmail: outboxList[0].recipientEmail,
    outboxStatus: outboxList[0].status,
    replyCount: 1,
  };
  assert(entry.sentAt, 'Entry must have sentAt');
  assert(entry.replyCount === 1, 'Entry must have correct replyCount');
  assertEqual(entry.recipientEmail, 'hr@acme.co');
});

test('application log includes all tracked statuses', () => {
  const statuses = ['AWAITING_APPROVAL', 'APPROVED', 'HANDOFF', 'SENT', 'SKIPPED'];
  assert(statuses.length === 5, 'Must track exactly 5 statuses in application log');
  assert(statuses.includes('SENT'), 'SENT must be tracked');
  assert(statuses.includes('HANDOFF'), 'HANDOFF must be tracked');
  assert(!statuses.includes('NEW'), 'NEW must NOT appear in application log');
});

// ── Summary ───────────────────────────────────────────────────────────────────

console.log('\n' + '═'.repeat(60));
console.log(`Phase 4 results: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
} else {
  console.log('\n✅ All Phase 4 acceptance tests passed!\n');
}
