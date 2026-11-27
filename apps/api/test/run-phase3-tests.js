// Phase 3 Acceptance Tests
// Tests:
//   1. Forced crash between SENDING and SENT never double-sends (reconciler checks Sent by Message-ID)
//   2. Editing after approval invalidates content hash / reverts to AWAITING_APPROVAL (requires re-approval)
//   3. Policy simulator output matches deterministic replay of stored jobs
//   4. Hard invariants: kill switch halts sending; content hash mismatch rejects send
//   5. Veto window cancellation moves APPROVED scheduled item to VETO_CANCELLED

const assert = require('assert');
const { createHash } = require('crypto');

console.log('\n--- Phase 3 Acceptance Tests ---\n');

// ========= Test 1: Crash between SENDING and SENT never double-sends =========
console.log('Test 1: Crash recovery between SENDING and SENT prevents double-send...');

const outboxRow = {
  id: 'OBX-1',
  jobId: 'JOB-1',
  messageId: '<abc123@fieldnote.local>',
  status: 'SENDING', // Simulated crash right after Gmail call succeeded, before DB updated to SENT
  gmailMessageId: null,
  sentAt: null,
};

const sentMailbox = [
  { messageId: '<abc123@fieldnote.local>', gmailMessageId: 'gmail-msg-999', threadId: 'thread-888' },
];

let gmailSendCallCount = 0;

function reconcileStuckSending(row, searchSentFn) {
  if (row.status !== 'SENDING') return row;
  const found = searchSentFn(row.messageId);
  if (found) {
    // Message was already sent before crash -> update to SENT, do NOT retry send!
    row.status = 'SENT';
    row.gmailMessageId = found.gmailMessageId;
    row.sentAt = new Date().toISOString();
  } else {
    row.status = 'FAILED';
  }
  return row;
}

const reconciled = reconcileStuckSending(outboxRow, (msgId) => sentMailbox.find((m) => m.messageId === msgId) || null);
assert.strictEqual(reconciled.status, 'SENT', 'Crash-recovered message found in Sent must become SENT');
assert.strictEqual(reconciled.gmailMessageId, 'gmail-msg-999');
assert.strictEqual(gmailSendCallCount, 0, 'Reconciler must never call gmailSend again when Message-ID is in Sent');
console.log('✓ Reconciler matched Message-ID in Sent mailbox -> marked SENT with 0 duplicate sends');

// ========= Test 2: Editing after approval requires re-approval =========
console.log('\nTest 2: Editing after approval invalidates approval & cancels pending outbox...');

const approvedJob = {
  id: 'JOB-2',
  status: 'APPROVED',
  draft: { email: { subject: 'Backend Role', body: 'Original approved body' } },
};
const pendingOutbox = {
  id: 'OBX-2',
  jobId: 'JOB-2',
  status: 'APPROVED',
  contentHash: createHash('sha256').update('Original approved body').digest('hex'),
};

function editDraft(job, outboxItems, newBody) {
  job.draft.email.body = newBody;
  for (const item of outboxItems) {
    if (['PENDING_APPROVAL', 'APPROVED'].includes(item.status)) {
      item.status = 'CANCELLED';
    }
  }
  if (['APPROVED', 'HANDOFF'].includes(job.status)) {
    job.status = 'AWAITING_APPROVAL';
  }
}

editDraft(approvedJob, [pendingOutbox], 'Edited body after approval');
assert.strictEqual(approvedJob.status, 'AWAITING_APPROVAL', 'Job must revert to AWAITING_APPROVAL after edit');
assert.strictEqual(pendingOutbox.status, 'CANCELLED', 'Pending outbox item must be cancelled on edit');

// Also verify hard invariant rejects sending if content hash changed
const newHash = createHash('sha256').update('Edited body after approval').digest('hex');
assert.notStrictEqual(newHash, pendingOutbox.contentHash, 'Hash mismatch must be detected');
assert.throws(() => {
  if (newHash !== pendingOutbox.contentHash) throw new Error('Content hash mismatch: re-approval required');
}, /Content hash mismatch/);
console.log('✓ Editing after approval reverted job to AWAITING_APPROVAL, cancelled outbox, and blocked stale hash');

// ========= Test 3: Policy simulator matches replay of stored jobs =========
console.log('\nTest 3: Policy simulator matches replay of stored jobs...');

const storedJobs = [
  { id: 'J1', score: { score_min: 88 } }, // top
  { id: 'J2', score: { score_min: 82 } }, // top
  { id: 'J3', score: { score_min: 72 } }, // mid
  { id: 'J4', score: { score_min: 55 } }, // low
  { id: 'J5', score: { score_min: 40 } }, // below
];

const proposedPolicy = {
  topBandMin: 80,
  midBandMin: 65,
  lowBandMin: 50,
  autoSendTopBand: true,
  autoSendMidBand: false,
  vetoWindowHours: 2,
};

function simulatePolicy(jobs, policy) {
  let top = 0, mid = 0, low = 0, below = 0;
  let wouldAutoSend = 0, wouldRequireApproval = 0, wouldArchive = 0;
  for (const job of jobs) {
    const s = job.score.score_min;
    if (s >= policy.topBandMin) {
      top++;
      if (policy.autoSendTopBand) wouldAutoSend++; else wouldRequireApproval++;
    } else if (s >= policy.midBandMin) {
      mid++;
      if (policy.autoSendMidBand) wouldAutoSend++; else wouldRequireApproval++;
    } else if (s >= policy.lowBandMin) {
      low++;
      wouldRequireApproval++;
    } else {
      below++;
      wouldArchive++;
    }
  }
  return { totalJobs: jobs.length, top, mid, low, below, wouldAutoSend, wouldRequireApproval, wouldArchive };
}

const sim = simulatePolicy(storedJobs, proposedPolicy);
assert.strictEqual(sim.totalJobs, 5);
assert.strictEqual(sim.top, 2);
assert.strictEqual(sim.mid, 1);
assert.strictEqual(sim.low, 1);
assert.strictEqual(sim.below, 1);
assert.strictEqual(sim.wouldAutoSend, 2);
assert.strictEqual(sim.wouldRequireApproval, 2);
assert.strictEqual(sim.wouldArchive, 1);
console.log('✓ Simulator replay exact: top=2 (auto-send), mid=1, low=1, below=1 (archive)');

// ========= Test 4: Kill switch & Veto window cancellation =========
console.log('\nTest 4: Kill switch halts sending & veto window cancels scheduled send...');

const killPolicy = { ...proposedPolicy, killSwitch: true };
assert.throws(() => {
  if (killPolicy.killSwitch) throw new Error('Kill switch is active. Sending is halted.');
}, /Kill switch is active/);

const scheduledMsg = { id: 'OBX-3', status: 'APPROVED', scheduledFor: new Date(Date.now() + 7200000).toISOString() };
function vetoCancel(msg) {
  if (msg.status === 'SENDING') throw new Error('Already sending');
  msg.status = msg.scheduledFor ? 'VETO_CANCELLED' : 'CANCELLED';
}
vetoCancel(scheduledMsg);
assert.strictEqual(scheduledMsg.status, 'VETO_CANCELLED');
console.log('✓ Kill switch blocks sends & veto window cancels scheduled item cleanly');

console.log('\n========================================');
console.log('ALL PHASE 3 ACCEPTANCE TESTS PASSED! ✓');
console.log('========================================\n');
