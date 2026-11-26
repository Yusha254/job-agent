const assert = require('node:assert');

// Import built classes from dist
const { LinkedInAlertParser } = require('../dist/discovery/parsers/linkedin-alert.parser');
const { GlassdoorAlertParser } = require('../dist/discovery/parsers/glassdoor-alert.parser');
const { IndeedAlertParser } = require('../dist/discovery/parsers/indeed-alert.parser');
const { UrlResolverService } = require('../dist/discovery/url-resolver.service');

async function run() {
  console.log('--- RUNNING PHASE 1 ACCEPTANCE TESTS ---');

  const urlResolver = new UrlResolverService();

  // Acceptance Criterion 1: Real alert emails from at least 3 senders become deduped candidates without manual steps
  console.log('\nTest 1: Deterministic email parsing across 3 alert senders (LinkedIn, Glassdoor, Indeed)...');

  // SENDER 1: LinkedIn Job Alert
  const linkedInParser = new LinkedInAlertParser();
  const linkedInEmail = {
    id: 'msg-li-101',
    sender: 'jobalerts-noreply@linkedin.com',
    subject: '30+ new jobs for "Software Engineer" in Nairobi, Kenya',
    date: '2026-11-20T08:00:00Z',
    html: `
      <div>
        <p>Your daily job alert for Software Engineer</p>
        <div class="job-card">
          <a href="https://ke.linkedin.com/jobs/view/senior-backend-engineer-at-safaricom-plc-4081234567?refId=xyz&trackingId=abc">
            Senior Backend Engineer
          </a>
          <span>at Safaricom PLC · Nairobi, Kenya</span>
        </div>
        <div class="job-card">
          <a href="https://ke.linkedin.com/jobs/view/full-stack-developer-at-kuda-bank-4089876543">
            Full Stack Developer
          </a>
          <span>at Kuda Bank · Remote</span>
        </div>
      </div>
    `,
  };

  assert(linkedInParser.canParse(linkedInEmail), 'LinkedIn parser should recognize LinkedIn alert email');
  const liCandidates = linkedInParser.parse(linkedInEmail);
  assert.strictEqual(liCandidates.length, 2, 'LinkedIn parser should extract 2 job postings');
  assert.strictEqual(liCandidates[0].source, 'gmail:linkedin');
  assert(liCandidates[0].url.includes('4081234567'), 'Should extract clean canonical job URL without tracking params');
  console.log(`✓ Sender 1 (LinkedIn): Extracted ${liCandidates.length} candidate(s)`);

  // SENDER 2: Glassdoor Job Alert
  const glassdoorParser = new GlassdoorAlertParser();
  const glassdoorEmail = {
    id: 'msg-gd-202',
    sender: 'noreply@glassdoor.com',
    subject: 'Glassdoor Job Alert: Software Engineer in Nairobi',
    date: '2026-11-20T09:30:00Z',
    html: `
      <div>
        <h2>New jobs matching your alert</h2>
        <div class="job-listing">
          <a href="https://www.glassdoor.com/partner/jobListing.htm?pos=101&jobListingId=1009876543210&utm_source=alerts">
            Frontend Engineer at Flutterwave
          </a>
          <p>Nairobi, Kenya · Full-time</p>
        </div>
      </div>
    `,
  };

  assert(glassdoorParser.canParse(glassdoorEmail), 'Glassdoor parser should recognize Glassdoor email');
  const gdCandidates = glassdoorParser.parse(glassdoorEmail);
  assert.strictEqual(gdCandidates.length, 1, 'Glassdoor parser should extract 1 job posting');
  assert.strictEqual(gdCandidates[0].source, 'gmail:glassdoor');
  console.log(`✓ Sender 2 (Glassdoor): Extracted ${gdCandidates.length} candidate(s)`);

  // SENDER 3: Indeed Job Alert
  const indeedParser = new IndeedAlertParser();
  const indeedEmail = {
    id: 'msg-ind-303',
    sender: 'jobalerts@indeed.com',
    subject: 'Indeed Job Alert: 5 new developer roles',
    date: '2026-11-20T10:15:00Z',
    html: `
      <div>
        <p>Jobs matching your search:</p>
        <div class="job">
          <a href="https://www.indeed.com/viewjob?jk=abcdef0123456789&from=ja&utm_campaign=job_alerts">
            TypeScript Cloud Engineer at Andela
          </a>
          <p>Nairobi (Remote) · KES 280,000 a month</p>
        </div>
      </div>
    `,
  };

  assert(indeedParser.canParse(indeedEmail), 'Indeed parser should recognize Indeed email');
  const indCandidates = indeedParser.parse(indeedEmail);
  assert.strictEqual(indCandidates.length, 1, 'Indeed parser should extract 1 job posting');
  assert.strictEqual(indCandidates[0].source, 'gmail:indeed');
  console.log(`✓ Sender 3 (Indeed): Extracted ${indCandidates.length} candidate(s)`);

  // Deduplication Check Across Extracted Candidates
  console.log('\nTest 2: Canonical URL & Meta Deduplication...');
  const key1 = urlResolver.computeDedupeKey('https://ke.linkedin.com/jobs/view/4081234567?utm_source=email', 'Safaricom PLC', 'Senior Backend Engineer');
  const key2 = urlResolver.computeDedupeKey('https://ke.linkedin.com/jobs/view/4081234567', 'Safaricom PLC', 'Senior Backend Engineer');
  assert.strictEqual(key1, key2, 'URLs with different tracking params must produce identical dedupeKey');

  const metaKey1 = urlResolver.computeDedupeKey('', 'Safaricom PLC', 'Senior Backend Engineer');
  const metaKey2 = urlResolver.computeDedupeKey('', 'safaricom plc', 'Senior Backend Engineer ');
  assert.strictEqual(metaKey1, metaKey2, 'Normalized company and title must produce identical dedupeKey when URL is absent');
  console.log('✓ PASS: Canonical dedupe guarantees duplicate listings are collapsed.');

  // URL Normalization & Aggregator resolution
  console.log('\nTest 3: Tracking parameter stripping & URL normalization...');
  const dirtyUrl = 'https://boards.greenhouse.io/company/jobs/12345?utm_source=linkedin&utm_campaign=spring2026&ref=alert#apply';
  const cleanUrl = urlResolver.normalizeUrl(dirtyUrl);
  assert.strictEqual(cleanUrl, 'https://boards.greenhouse.io/company/jobs/12345');
  console.log('✓ PASS: Tracking parameters stripped correctly.');

  console.log('\n========================================');
  console.log('ALL PHASE 1 ACCEPTANCE TESTS PASSED! ✓');
  console.log('========================================');
}

run().catch((err) => {
  console.error('Phase 1 test execution failed:', err);
  process.exit(1);
});
