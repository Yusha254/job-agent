// Phase 6 acceptance tests — exercised against the compiled LearningService.
// Run with: node apps/api/test/run-phase6-tests.js
// Requires a prior `npm run build -w @job-agent/api`.

const { LearningService, MIN_SAMPLE_SIZES } = require('../dist/learning/learning.service');
const { PolicyService } = require('../dist/outbox/policy.service');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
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
  if (actual !== expected) throw new Error(msg ?? `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

let idCounter = 0;
function nextId(prefix) {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

class FakeStore {
  constructor(options = {}) {
    this.jobs = options.jobs ?? [];
    this.replies = options.replies ?? [];
    this.edits = options.edits ?? [];
    this.yields = options.yields ?? [];
    this.llmCalls = options.llmCalls ?? [];
    this.regressionCases = options.regressionCases ?? [];
    this.watchlists = options.watchlists ?? [];
    this.outbox = options.outbox ?? [];
    this.policyConfig = { findUnique: async () => null };
    this.signals = [];
    this.proposals = [];
    this.runs = [];
    this.voiceNotes = [];
    this.voiceUpdates = [];

    this.learningSignal = { create: async ({ data }) => this.push(this.signals, data, 'signal') };
    this.regressionCase = {
      create: async ({ data }) => {
        const row = { id: nextId('case'), createdAt: new Date(), ...clone(data) };
        this.regressionCases.push(row);
        return row;
      },
      findMany: async ({ take } = {}) => this.regressionCases.slice(0, take ?? this.regressionCases.length),
    };
    this.learningProposal = {
      findMany: async ({ where } = {}) => this.proposals.filter((proposal) => !where?.status || proposal.status === where.status),
      create: async ({ data }) => this.push(this.proposals, { status: 'proposed', version: 1, ...data }, 'proposal'),
      findUnique: async ({ where }) => this.proposals.find((proposal) => proposal.id === where.id) ?? null,
      update: async ({ where, data }) => {
        const proposal = this.proposals.find((item) => item.id === where.id);
        if (!proposal) throw new Error('proposal not found');
        Object.assign(proposal, clone(data), { updatedAt: new Date() });
        return proposal;
      },
    };
    this.regressionRun = {
      create: async ({ data }) => {
        const row = { id: nextId('run'), createdAt: new Date(), ...clone(data) };
        this.runs.push(row);
        return row;
      },
      findMany: async ({ take } = {}) => this.runs.slice(0, take ?? this.runs.length),
    };
    this.sourceYield = { findMany: async () => this.yields };
    this.llmCall = { findMany: async () => this.llmCalls };
    this.watchlistEntry = {
      findFirst: async ({ where }) => this.watchlists.find((entry) => entry.name.toLowerCase() === String(where.name.equals).toLowerCase()) ?? null,
      update: async ({ where, data }) => {
        const entry = this.watchlists.find((item) => item.id === where.id);
        Object.assign(entry, data);
        return entry;
      },
    };
  }

  push(collection, data, prefix) {
    const row = { id: nextId(prefix), createdAt: new Date(), updatedAt: new Date(), ...clone(data) };
    collection.push(row);
    return row;
  }

  async listJobs() { return this.jobs; }
  async listReplies() { return this.replies; }
  async listEditDiffs() { return this.edits; }
  async listOutboxMessages(status) {
    return status ? this.outbox.filter((message) => message.status === status) : this.outbox;
  }
  async getSettings() { return clone(this.settings); }
  async createVoiceNote(input) {
    const row = { id: nextId('voice'), status: input.status ?? 'proposed', ...clone(input) };
    this.voiceNotes.push(row);
    return row;
  }
  async updateVoiceNoteStatus(id, status) {
    this.voiceUpdates.push({ id, status });
    return { id, status };
  }
}

const baseSettings = {
  name: 'Joshua Kyalo', homeCity: 'Nairobi', homeCountry: 'Kenya', githubUrl: '',
  applyThreshold: 65, skipThreshold: 40,
  weights: { skills: 40, 'experience/qualifications': 20, location: 15, pay: 15, 'growth/mentorship': 10 },
};

const basePolicy = {
  topBandMin: 80, midBandMin: 65, lowBandMin: 50,
  autoSendTopBand: false, autoSendMidBand: false,
  vetoWindowHours: 2, dailySendCap: 5, sendWindowStart: 8, sendWindowEnd: 18,
  followUpDays: 5, maxFollowUps: 1, killSwitch: false,
};

function makeService(options = {}) {
  const store = options.store ?? new FakeStore(options);
  store.settings = clone(baseSettings);
  const policy = { config: clone(basePolicy) };
  policy.get = async () => clone(policy.config);
  policy.update = async (partial) => Object.assign(policy.config, partial);

  const settings = { update: async (partial) => Object.assign(store.settings, partial) };
  const audit = { record: async () => undefined };
  const service = new LearningService(store, audit, settings, policy);
  return { service, store, policy };
}

function job(id, status, scoreMin, extras = {}) {
  return {
    id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    sourceUrl: '', applyUrl: '', posting: 'Posting', status,
    score: { score_min: scoreMin, score_max: scoreMin + 5 }, source: 'manual',
    ...extras,
  };
}

(async () => {
  console.log('--- RUNNING PHASE 6 ACCEPTANCE TESTS ---');

  await test('decision signals capture a reason and a frozen regression case', async () => {
    const { service, store } = makeService({ jobs: [job('j1', 'SKIPPED', 30)] });
    await service.recordDecision(store.jobs[0], 'skipped', { category: 'location', text: 'Not commutable' });

    assertEqual(store.signals.length, 1);
    assertEqual(store.signals[0].type, 'skip');
    assertEqual(store.signals[0].reasonCategory, 'location');
    assertEqual(store.regressionCases.length, 1);
    assertEqual(store.regressionCases[0].expected.action, 'archive');
    assertEqual(store.regressionCases[0].expected.decision, 'skipped');
    assert(Boolean(store.regressionCases[0].policyHash), 'regression case must freeze a policy hash');
  });

  await test('no policy proposal is created below the minimum sample size', async () => {
    const jobs = Array.from({ length: MIN_SAMPLE_SIZES.policy - 1 }, (_, index) => job(`low-${index}`, 'SENT', 55));
    const { service, store } = makeService({ jobs });
    const result = await service.generateProposals();

    assertEqual(result.proposals.length, 0);
    assertEqual(store.proposals.length, 0);
  });

  await test('a policy proposal appears at the minimum sample size with visible evidence', async () => {
    const jobs = Array.from({ length: MIN_SAMPLE_SIZES.policy }, (_, index) => job(`low-${index}`, 'SENT', 55));
    const { service, store } = makeService({ jobs });
    const result = await service.generateProposals();

    assertEqual(result.proposals.length, 1);
    const proposal = store.proposals[0];
    assertEqual(proposal.type, 'policy_threshold');
    assertEqual(proposal.status, 'proposed');
    assertEqual(proposal.sampleSize, MIN_SAMPLE_SIZES.policy);
    assertEqual(proposal.evidence.reason, 'low_band_no_replies');
    assertEqual(proposal.proposedChange.kind, 'settings');
    assertEqual(proposal.proposedChange.to, 50);
  });

  await test('approving a proposal applies the change, records a version and runs regression', async () => {
    const jobs = Array.from({ length: MIN_SAMPLE_SIZES.policy }, (_, index) => job(`low-${index}`, 'SENT', 55));
    const { service, store } = makeService({ jobs });
    await service.generateProposals();
    const proposal = store.proposals[0];

    const result = await service.approveProposal(proposal.id);

    assertEqual(store.settings.skipThreshold, 50);
    assertEqual(result.proposal.status, 'approved');
    assertEqual(result.proposal.version, 2);
    assertEqual(result.regression.trigger, 'policy_change');
    assert(store.runs.some((run) => run.trigger === 'policy_change'), 'approval must record a policy-change regression run');
    assert(Array.isArray(result.proposal.history) && result.proposal.history.length >= 2, 'approval must append history');
  });

  await test('reverting an approved proposal restores the previous value and version', async () => {
    const jobs = Array.from({ length: MIN_SAMPLE_SIZES.policy }, (_, index) => job(`low-${index}`, 'SENT', 55));
    const { service, store } = makeService({ jobs });
    await service.generateProposals();
    const proposal = store.proposals[0];
    await service.approveProposal(proposal.id);
    const reverted = await service.revertProposal(proposal.id);

    assertEqual(store.settings.skipThreshold, 40);
    assertEqual(reverted.status, 'reverted');
    assertEqual(reverted.version, 3);
    assert(Boolean(reverted.revertedAt), 'revertedAt must be recorded');
  });

  await test('voice proposals approve into a confirmed voice note and revert cleanly', async () => {
    const edits = Array.from({ length: MIN_SAMPLE_SIZES.voice }, (_, index) => ({
      id: `edit-${index}`, jobId: `job-${index}`, field: 'cover_letter',
      beforeText: 'passionate dynamic world-class team excited to deliver synergy and value every single day for customers',
      afterText: 'ready to deliver value for customers',
    }));
    const { service, store } = makeService({ edits });
    const result = await service.generateProposals();
    const proposal = result.proposals.find((item) => item.type === 'voice_note');

    assert(Boolean(proposal), 'voice proposal should be generated from recurring edits');
    assertEqual(proposal.sampleSize, MIN_SAMPLE_SIZES.voice);
    assert(Boolean(proposal.evidence.reason), 'voice proposal must carry a reason');

    const approved = await service.approveProposal(proposal.id);
    assertEqual(store.voiceNotes.length, 1);
    assertEqual(store.voiceNotes[0].status, 'confirmed');
    assertEqual(approved.proposal.version, 2);

    await service.revertProposal(proposal.id);
    assertEqual(store.voiceUpdates.length, 1);
    assertEqual(store.voiceUpdates[0].status, 'rejected');
  });

  await test('the weekly report computes funnel, reply rate, edit rate and quota use', async () => {
    const jobs = [
      job('sent-1', 'SENT', 85),
      job('sent-2', 'SENT', 70, { draft: { email: { body: 'draft' } } }),
      job('skipped-1', 'SKIPPED', 40, { draft: { email: { body: 'draft' } } }),
    ];
    const replies = [
      { id: 'r1', jobId: 'sent-1', classification: 'interview_invite', confirmed: true },
      { id: 'r2', jobId: 'sent-2', classification: 'rejection', confirmed: true },
    ];
    const edits = [{ id: 'e1', jobId: 'sent-2', field: 'email_body', beforeText: 'a', afterText: 'b' }];
    const llmCalls = [
      { status: 'ok', model: 'test-model', promptTokens: 100, outputTokens: 20 },
      { status: 'error', model: 'test-model', promptTokens: 50, outputTokens: 0 },
    ];
    const { service } = makeService({ jobs, replies, edits, llmCalls });
    const report = await service.weeklyReport();

    assertEqual(report.totals.jobs, 3);
    assertEqual(report.totals.sent, 2);
    assertEqual(report.totals.repliedJobs, 2);
    assertEqual(report.totals.interviews, 1);
    assertEqual(report.totals.rejections, 1);
    assertEqual(report.totals.editRate, 0.5);
    assertEqual(report.funnel.SENT, 2);
    assertEqual(report.quota.calls, 2);
    assertEqual(report.quota.promptTokens, 150);
    assertEqual(report.quota.outputTokens, 20);
    assertEqual(report.replyRateByBand.find((band) => band.band === 'top').replyRate, 1);
  });

  await test('policy performance panel computes real per-band outcome data', async () => {
    const jobs = [
      job('top-sent', 'SENT', 85),
      job('mid-sent', 'SENT', 70, { verification: { pass: false } }),
      job('mid-approved', 'APPROVED', 72),
    ];
    const replies = [
      { id: 'r1', jobId: 'top-sent', classification: 'interview_invite', confirmed: true },
      { id: 'r2', jobId: 'mid-sent', classification: 'rejection', confirmed: true },
      { id: 'r3', jobId: 'mid-sent', classification: 'interview_invite', confirmed: false },
    ];
    const edits = [{ id: 'e1', jobId: 'mid-sent' }];
    const outbox = [{ jobId: 'mid-approved', status: 'SENT' }];
    const store = new FakeStore({ jobs, replies, edits, outbox });
    const service = new PolicyService(store, { record: async () => undefined });
    const perf = await service.getPerformancePanel();

    const top = perf.find((band) => band.band === 'top');
    assertEqual(top.sent, 1);
    assertEqual(top.replied, 1);
    assertEqual(top.replyRate, 1);
    assertEqual(top.interviewed, 1);
    assertEqual(top.interviewRate, 1);
    assertEqual(top.editRate, 0);

    const mid = perf.find((band) => band.band === 'mid');
    assertEqual(mid.sent, 2);
    assertEqual(mid.replied, 1);
    assertEqual(mid.replyRate, 0.5);
    assertEqual(mid.interviewed, 0, 'unconfirmed classifications must not count as interviews');
    assertEqual(mid.editRate, 0.5);
    assertEqual(mid.verifierIssues, 1);
  });

  await test('regression runs report pass and fail against the current policy', async () => {
    const cases = [
      { id: 'c1', jobId: 'j1', input: { scoreMin: 85 }, expected: { action: 'require_approval' } },
      { id: 'c2', jobId: 'j2', input: { scoreMin: 70 }, expected: { action: 'require_approval' } },
    ];
    const { service, store } = makeService({ regressionCases: cases });
    const pass = await service.runRegression('manual');
    assertEqual(pass.status, 'passed');
    assertEqual(pass.passed, 2);

    store.regressionCases.push({ id: 'c3', jobId: 'j3', input: { scoreMin: 85 }, expected: { action: 'auto_send' } });
    const fail = await service.runRegression('policy_change');
    assertEqual(fail.status, 'failed');
    assertEqual(fail.failed, 1);
  });

  console.log('\n========================================');
  if (failed === 0) {
    console.log(`ALL PHASE 6 ACCEPTANCE TESTS PASSED! ✓ (${passed} tests)`);
  } else {
    console.log(`PHASE 6 TESTS FAILED: ${passed} passed, ${failed} failed`);
    process.exitCode = 1;
  }
})();
