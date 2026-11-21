# Fieldnote Job Pipeline: Spec v3

For the coding agent continuing the project · Owner: Joshua Kyalo · 16 November 2026 · Open questions are in section 22

## 0. How to use this document

- Joshua owns every product decision. This spec records them. Do not override them.
- Scope: the NestJS server and the Next.js client only. A mobile app is out of scope; do not build or design for one.
- This spec was written from the README and design conversations, not from the code. Before building anything, read the repository, map each section below to what already exists, and extend it. Do not rewrite working parts: the single-job pipeline, hard filters, score ranges, question batching, verifier, settings page, CV/GitHub import.
- MUST means required. SHOULD means default unless a reason is recorded. **\[DEFAULT\]** marks an assumption Joshua has not confirmed. **\[OPEN\]** marks a question in section 22.
- Work phase by phase (section 19). A phase is done only when its acceptance criteria are demonstrated. Do not start the next phase without Joshua's approval.
- When a decision changes, update this document first, then the code.
- v3 (16 November 2026, Railway confirmed 20 November) adds Joshua's answers on hosting (local development, Railway for production), notifications, contact search and inferred addresses. v2 (14 November 2026) recorded his answers on privacy, auto-send, outreach, CV format, mobile scope, Gmail and voice.

## 1. Principles

1. **Enhance, don't replace.** Joshua finds, decides and presses the buttons that matter. The agent removes friction.
2. **Quality over quantity.** The KPIs are reply rate per application and Joshua's edit rate on drafts. Bulk sending is a non-goal.
3. **The profile is the product.** Every score, CV, letter and answer derives from confirmed profile facts.
4. **Never invent.** Not in the profile means UNKNOWN, never a gap and never a match.
5. **Quota-aware.** The LLM runs on a free tier. Rate limits are a design input, not an edge case.
6. **Idempotent and recoverable.** Any step can crash, repeat or be delivered twice without duplicate effects.
7. **Observable.** If it is not logged, metered and visible in the dashboard, it did not happen.
8. **Settings, not code.** Policies, thresholds, caps, sources and schedules change at runtime from the UI, with history.
9. **Human-led where it matters.** Forms, tests, and the ideas and criticism in outreach are Joshua's work.

## 2. Decisions

**Decided by Joshua**

- Discovery is hybrid: manual capture (screenshot, link or pasted text) in the web client, Gmail job-alert ingestion, and watching company career pages. The agent enhances Joshua; it does not replace him.
- Outreach: Joshua finds apps, investigates them and writes the ideas and technical criticism himself. The agent finds contacts (Joshua may also find them), polishes his email and prepares a targeted one-page CV. Outreach is never sent automatically and has more human-in-the-loop than applications.
- Contact search runs only when Joshua clicks "find contacts". The agent never guesses silently: any inferred address is explicitly labeled as a guess.
- The agent never fills forms or takes tests. For form or test jobs it prepares the CV, letter and answer material, adds a to-do with the deadline, and hands off.
- LLM is Gemini on the free tier, with mandatory redaction (accepted by Joshua), strict rate limiting, retries on failure and idempotency. Call caps derive from the free-tier limits.
- Hosting: development runs locally on Joshua's machine. Production runs on Railway's $5 Hobby plan (confirmed by Joshua, not Render), deployed only when Joshua judges the app ready. Oracle and Codespaces hosting were dropped.
- Interface: a Next.js web client only. No mobile app, Telegram or other social platform.
- Auto-send is OFF by default and is one easy setting Joshua changes after analysing performance. Send behavior is configurable per score band without code changes.
- Notifications: an in-app center plus an optional daily email digest to his own address, off by default.
- CV output is a one-page PDF generated per job.
- Gmail: Joshua's primary email, with support for separate mailboxes for reading alerts and for sending.
- Voice: the system learns his writing style from his edits to drafts.
- Replies, interview briefs and an application log are wanted. The system learns from every loop.
- Observability and rate limits are first-class requirements.

**Assumed defaults \[DEFAULT\]**

- Queue is BullMQ on Redis, with Postgres as the source of truth (section 5).
- In production the worker runs inside the API process (`ROLE=all`) to keep cost down. Split it later with a setting.
- CVs are generated with a lightweight PDF library, not headless Chromium, to fit small memory limits.
- The web client is responsive so it works in a phone browser. No installable app.

## 3. Current state (from the README)

NestJS API, Next.js dashboard, PostgreSQL rows for jobs, profile facts, proposals, questions and settings. A configured OpenAI-compatible endpoint runs JSON-only stages. Postings and CVs upload as PDF, DOCX, TXT, MD, RTF or images. CV and GitHub imports become proposed facts that stay out of scoring until approved. Hard filters, thresholds, weights and approval transitions are code-owned. Unknown requirements produce score ranges and shared question batches. Drafts go through a separate verifier with one redraft. Sending is manual. There is no Gmail integration, scheduler, queue or discovery.

## 4. Target experience

The agent works while Joshua is away, within the hosting limits in section 5. Once or twice a day he opens the dashboard (or an optional email digest) to a queue of ready packages: score range, three-line reasoning, evidence, gaps, deadline, verified CV and letter, plus one batch of questions. In about ten minutes he approves, edits or skips, and answers. Approved email applications send under policy. Form and test jobs appear as hand-offs with the package ready. Replies are detected and classified. When an interview invite arrives, a brief appears showing which role it was, exactly what he sent, and how to prepare. Anything he finds himself, he captures by uploading a screenshot or pasting a link or text into the dashboard. When he spots an app worth contacting, he adds it as an outreach target; the agent helps find contacts and polishes his email and CV.

## 5. Architecture

- **Services (Docker Compose):** `api` (NestJS), `worker` (same codebase; a ROLE setting runs it separately or inside api), `postgres`, `redis`, `web` (Next.js).
- **Postgres is the source of truth** for all business state. Redis holds queue state only.
- **Queue: BullMQ on Redis** (AOF persistence, `noeviction`). Reasons: first-class NestJS support; delayed retries with exponential backoff; priorities; repeatable (cron) jobs; concurrency control; and a rate limiter that can be paused when the provider answers 429. pg-boss was considered for fewer moving parts and rejected because a shared LLM limiter would have to be built by hand. Revisit only if running Redis becomes a burden.
- **Redis must be disposable.** A reconciler runs on boot and every 5 minutes. It scans Postgres for non-terminal work and re-enqueues it with deterministic job IDs. Flushing Redis must lose nothing.
- **Queues:** `discovery`, `extract`, `score`, `draft`, `verify`, `render`, `send`, `mail-sync`, `notify`, `learning`. Every LLM-calling stage goes through one shared gateway (section 9).
- **Runs:** every scheduled or manual trigger creates a `Run` row. Each queued job carries `run_id`, `job_id`, `stage` and `attempt`.

**Environments**

- **Development: fully local.** Run Postgres and Redis with Docker Compose and the NestJS and Next.js apps on Joshua's machine. No hosting and no public URL are needed. Gmail OAuth accepts `http://localhost` redirect URIs, and Gemini calls are outbound only. Schedules and Gmail polling run only while the machine is on, so every job must tolerate missed runs and catch up from stored cursors and the reconciler.
- **A public URL in development is optional.** When a phone or another device must reach the app, use a temporary tunnel (Cloudflare Tunnel or ngrok) or a Codespace with a public port. A public URL is open to anyone who has it, so authentication must already be in place (section 17). Do not use Codespaces as a host: the free personal plan includes about 120 core-hours a month and idle codespaces stop after 30 minutes by default.
- **Production: Railway Hobby.** Deploy only when Joshua says the app is ready (go-live gate, section 19). The plan costs $5 a month and includes $5 of usage credit; usage beyond that is billed (about $10 per GB-month of memory and $20 per vCPU-month). The generated Railway domain comes with HTTPS, so a custom domain is optional.
- **Expected cost.** $5 is the minimum, not the likely bill. Postgres, Redis, the API and the web client will probably use 0.6 to 1 GB of memory, so budget roughly $8 to $12 a month, and set a usage alert in Railway. Keep it down by running the worker inside the API process and by avoiding headless Chromium. Measure real usage in the first week after go-live.
- **Alternative: Render.** Render bills each service separately: an always-on web service starts at $7, a background worker at $7, Postgres at $6 and Key Value (Redis) at $10, so this stack would cost about $20 to $37 a month. Free web services spin down after 15 minutes idle and free Postgres expires after 30 days, so the free tier cannot run schedulers.
- **Dropped: Oracle Always Free.** Reduced allowance (2 OCPUs, 12 GB), regional capacity limits and idle reclamation made it a poor fit for a service that must run reliably.
- **Parity.** The same images and environment-variable contract everywhere. Secrets live in a local `.env` file that is never committed, and in Railway variables in production.
- **Backups.** Export Postgres dumps nightly to storage outside the host, and document a rebuild from backup.

Sources (approximate figures from search results; verify before budgeting; as of 16 November 2026): [Railway plans](https://docs.railway.com/reference/pricing/plans), [Render pricing overview](https://render.com/articles/how-much-does-cloud-application-hosting-cost-for-small-businesses), [Codespaces included usage](https://docs.github.com/en/enterprise-cloud%40latest/codespaces/troubleshooting/troubleshooting-included-usage), [Oracle Always Free resources](https://docs.oracle.com/iaas/Content/FreeTier/resourceref.htm).

## 6. Domain model (extend what exists)

- **ProfileFact:** text, section, status (`proposed|confirmed|retired`), provenance (source type, evidence link/quote), sensitivity flag, version, `confirmed_at`, `last_reviewed_at`.
- **Job:** state, source, canonical URL, apply method (`email|form|test|unknown`), deadline, score min/max, `policy_decision`.
- **JobSnapshot:** immutable copy of the posting text and apply link taken at ingestion and again at send.
- **StageResult:** `idempotency_key` (unique), stage, input hash, output JSON, prompt version, profile version, model.
- **Package:** one-page CV (PDF + structured source), cover letter, email, claims map, content hash, profile version used.
- **Mailbox:** address, role (`alerts|sending|both`), granted scopes, encrypted token, status, sender/label filters, sync cursor. A single primary Gmail account is the default.
- **OutboxMessage:** mailbox, recipient, subject, body, attachments, content hash, `Message-ID` header, state (`PENDING|SENDING|SENT|UNKNOWN|FAILED`), scheduled time, veto deadline.
- **Application:** job, package, outbox message, sent time, status timeline.
- **MailThread / Reply:** Gmail thread ID, classification, confidence, matched application, triage status.
- **InterviewBrief:** application, date/time/location from the invite, generated sections.
- **OutreachTarget:** app or company name, store or site URL, Joshua's own notes and findings, screenshots, status.
- **ContactCandidate:** name, role, address or channel, source URLs, provenance (`published|inferred`), confidence, status (`candidate|chosen|rejected`), added by (`joshua|agent`).
- **OutreachItem:** target, chosen contact, Joshua's draft, polished draft, CV package, status, history.
- **Question:** text, answer format, jobs unlocked, impact, answer, answered\_at.
- **Setting / SettingChange:** typed values with validation and an append-only change history.
- **EditDiff:** draft kind, original text, Joshua's final text, accepted or rejected, linked job or outreach item. Source for voice learning.
- **LlmCall:** full ledger row per call (section 16).
- **LearningProposal:** type, evidence, proposed change, status.
- **AuditEvent:** append-only record of state changes, approvals, settings changes and sends.

## 7. Job state machine

`NEW → EXTRACTED → FILTERED_OUT | REJECTED | SCORED → AWAITING_ANSWERS ↔ SCORED → DRAFTED → VERIFIED → READY → APPROVED → SENDING → SENT`

Side paths: `HANDOFF` (form/test jobs, with to-do), `SKIPPED`, `EXPIRED`, `FAILED` (dead letter, retryable from UI), then `REPLIED → INTERVIEW | REJECTED_BY_COMPANY | CLOSED`. Every transition is validated in code and written to `AuditEvent`. Terminal states cannot be re-entered except by an explicit user action.

## 8. Discovery

**Adapter interface.** Each source implements `fetchCandidates()` returning `{title, company, url, snippet, postedAt, sourceId}`. The pipeline resolves each candidate to the original apply link, fetches the full posting, and dedupes by canonical URL plus a company+title hash.

1. **Quick capture (priority lane).** Joshua uploads a screenshot or document, pastes a link or text, or drags a file into the dashboard. The job enters the queue at interactive priority and is scored first. This already half-exists via upload.
2. **Gmail alerts.** Read-only ingestion of job-alert emails from the configured alerts mailbox(es), limited to messages matching configured sender or label filters (section 12). Prefer deterministic per-sender parsers. Use the LLM only for unrecognized formats, and send only the listing portion of the email. Unmatched emails are ignored, not stored.
3. **Company watchlist.** Joshua maintains a list of career-page URLs in settings. Per entry: ATS JSON endpoints where available (Greenhouse, Lever, JazzHR and similar), otherwise page-hash diffing so the LLM extracts only when the page changed.
4. **Aggregators** (openedcareer, MyJobMag, BrighterMonday, Fuzu) are discovery hints only. Follow to the original source before scoring.

**Rules.** Respect robots.txt, identify the crawler, cache with ETag/Last-Modified, and limit requests per host. Do not scrape LinkedIn. A cheap funnel runs before any LLM scoring: dedupe, deadline, location and blocked-company filters in code, then cheap extraction, then a lightweight prefilter, then the full audit only for candidates. Every source reports yield (candidates, kept, applied, replied) to the dashboard.

## 9. LLM gateway (Gemini free tier)

All model calls go through one `LlmGateway`. No stage calls the provider directly.

- **Limits are configuration.** Read RPM, TPM and RPD per model from environment or settings. Do not hardcode numbers. Verify current limits in the Google AI Studio rate-limit view before setting them, and cap usage below them with a safety margin.
- **Limiter.** Token buckets for RPM and TPM per model plus a daily counter for RPD. Daily reset time follows the provider's documentation and is configurable. Estimate tokens before sending.
- **429 and 5xx.** Honor the retry delay returned by the provider. Otherwise use exponential backoff with jitter. A 429 pauses the model's queue lane, not just the failing job. Retry a bounded number of times, then move to `FAILED` with the reason visible and a retry button.
- **Priority lanes.** Interactive (Joshua-triggered) > deadline-critical (due within 48 hours) > background. Reserve a configurable share of the daily budget for interactive work.
- **Budget planner.** Before a background batch, estimate calls needed and defer low-priority work to later windows when the remaining daily budget is insufficient. Defer, never silently drop.
- **Model routing.** Config maps each stage to a model: cheaper/faster for extraction and prefiltering, stronger for audit, drafting and verification. Use the provider's OpenAI-compatible endpoint now; keep the gateway provider-agnostic.
- **Structured output.** Validate every response against the stage's JSON schema. On failure, do one repair attempt with the validation error, then fail visibly.
- **Idempotency.** Key = hash of (stage, job\_id, input hash, prompt version, profile version, relevant settings hash). If a `StageResult` with that key exists, return it without calling the model. Results are recomputed only when an input changed.
- **Prompts** are versioned files with a schema each. The version is stored on every result.
- **Privacy.** Under Google's current terms (effective 23 March 2026), unpaid-quota content may be used to improve Google products and human reviewers may read it, and the terms say not to submit sensitive or personal information to unpaid services. Therefore a mandatory redaction layer replaces phone, email, address, ID numbers, the applicant's name and third-party contact details with placeholders before any call, and substitutes them back at render time. Log whether redaction ran on each call. If Joshua enables billing, the paid terms apply; re-verify terms at that point. **Joshua has accepted the free tier on these terms, so this layer is mandatory.**

## 10. Profile engine (highest priority)

The profile is a versioned, structured set of facts. CVs, letters, scores and answers are all generated from it. Joshua is never asked for a template.

- **Sources:** uploaded CVs, public GitHub profile and repos, project READMEs, the portfolio site, answers to question batches, his edits to drafts, and sent applications. Everything arrives as `proposed` with evidence and enters scoring only after approval.
- **Fact lifecycle.** Each fact has provenance and a review date. Newer facts can supersede older ones. Conflicts are shown side by side for Joshua to resolve. Vague statements are stored vaguely: "in progress" is never upgraded to "deployed".
- **Structured detail.** Capture dates, durations, outcomes, tools, team size, paid/unpaid, and links, so claims like "2+ years" can be computed honestly from dated facts.
- **Voice profile.** A short set of approved style notes (tone, sentence length, phrases to avoid) learned from his edits to drafts (confirmed by Joshua). Each note is a proposal he approves. Seed samples are optional, never required.
- **Targeted CV generation.** For each job, select and order confirmed facts relevant to the posting, rewrite the summary, and render a one-page ATS-friendly PDF from a deterministic layout (a lightweight PDF library, not headless Chromium, to fit small memory limits). The LLM chooses and phrases content; code controls layout and contact details. Every line in the CV maps to a fact ID in the claims map.
- **Cover letter and email generation.** From the profile plus the posting. Maximum about 250 words. Lead with the strongest matched evidence. State a confirmed gap honestly in one line when it matters. No superlatives.
- **Staleness.** When a fact changes, drafts and packages that used it are flagged stale and regenerated on demand. A sent package is never altered; the snapshot is kept.
- **Gap report.** Aggregate UNKNOWN and GAP labels across all scored jobs to show which missing skills block the most jobs (section 15).
- **Review UX.** Fact diffs are approved in batches. Confirmed facts older than a configurable period are surfaced for a quick "still true?" check.

## 11. Policy engine

A runtime-editable policy decides what happens to a verified package. Settings live in the database with validation (weights total 100, thresholds ordered) and history.

| Score band (score\_min) | Email jobs | Form / test jobs | Outreach |
| --- | --- | --- | --- |
| Top band (default ≥ 80) | Ready for approval; optional auto-send after veto window **\[DEFAULT: off\]** | Package + hand-off | Always manual |
| Middle (default 65–79) | Ready for approval | Package + hand-off | Always manual |
| Low (default 50–64) | Review queue; draft only on open | Review queue | Always manual |
| Below | Archive | Archive | n/a |

Per cell the action set is: `auto_send_after_veto_window`, `require_approval`, `review_queue`, `archive`.

**Hard invariants (not configurable from the UI):**

- Nothing sends unless the verifier passed on the exact content hash being sent.
- Only confirmed facts may appear in a package.
- Any draft containing a stretch claim, a claim resting on a fact changed since Joshua's last review, or a blocking gap flag always requires human approval, regardless of band.
- Outreach is never auto-sent. Forms are never filled. Tests are never taken.
- Daily send count cannot exceed a hard ceiling set in the environment.
- A kill switch halts sending and discovery immediately.

**What-if simulator.** Before saving a policy change, replay stored jobs under the new thresholds and show how many would have landed in each action, so Joshua can shift values based on observation. Every policy change is audited.

**Veto window.** When auto-send is on, the outbox message is scheduled for N hours later, a push notification offers Cancel, and an edit or cancel reverts it to approval.

**Auto-send setting.** Auto-send is one clearly labeled toggle on the Policy page, next to the per-band matrix. Both apply immediately, with no restart or deploy. A performance panel beside it shows, per band: applications sent, reply rate, interview rate, Joshua's edit rate on drafts, and verifier issues, so he changes the setting from evidence. Turning it on first shows what it would have done to the last 30 days of jobs. Turning it off takes effect immediately and cancels any message still inside a veto window.

## 12. Sending and hand-offs

- **Gmail OAuth.** Joshua's primary Gmail is the default mailbox for both reading alerts and sending applications. Mailboxes are separate records with a role (`alerts`, `sending` or `both`), so reading and sending can move to different accounts later by configuration, not code. **Spike first (Phase 0):** an external-user OAuth app left in "Testing" gets refresh tokens that expire after 7 days. Publishing the consent screen "In production" (unverified, within the 100-user cap, with a warning screen) avoids that, and reports say you may need to create fresh credentials after switching. Verify this works for the needed scopes, with a redirect URI per environment (localhost in development, the Railway domain in production). Fallback: IMAP/SMTP with an app password. Store tokens encrypted at rest and alert before expiry.
- **Primary-inbox scoping.** The primary inbox holds personal mail and Gmail's scopes are broad, so narrow access in code: read only messages matching configured sender or label filters, plus replies on threads the system itself started. Store and send to the LLM nothing else. Show the active filters on the settings page.
- **Outbox state machine.** Generate the `Message-ID` header and persist the outbox row as `SENDING` *before* calling Gmail. After the call, mark `SENT`. If a crash leaves `SENDING` or `UNKNOWN`, the reconciler searches the Sent mailbox for that `Message-ID` before ever retrying, so a message is never sent twice.
- **Send rules.** Approval is bound to the content hash; any edit requires re-approval. Daily cap from settings (below the hard ceiling), sending only in configured business hours (Africa/Nairobi), at most one email per recipient per period, plain text or minimal HTML, no tracking pixels, and a random delay between sends. Sending from a primary address makes reputation matter: keep volume low and messages personal.
- **Follow-ups.** After N days without a reply, draft a follow-up for approval. At most one by default. Any reply cancels it.
- **Bounces** are detected and surfaced as a failed send.
- **Form and test jobs.** The agent produces the one-page CV PDF, cover letter text and reference answers, creates a to-do with the deadline, and sets the state to `HANDOFF`. Joshua completes the form or test himself and marks it done. Nothing else is automated.

## 13. Outreach workspace (human-led)

Joshua discovers apps being advertised, investigates them, and writes the ideas and technical criticism himself. The agent handles the work around that: finding the right people to email and polishing his email and CV. Input is irregular and unstructured, so the workspace must not force a rigid process.

- **Targets.** Joshua adds a target from the dashboard with whatever he has: app name, store link, website, screenshot or a note. No automated target discovery in v1. **\[DEFAULT\]**
- **Findings are Joshua's.** A free-form notes area per target for his observations, ideas, bug lists and screenshots. The agent does not generate critique or ideas about the target's product. It may flag unclear wording or ask a clarifying question. Anything it suggests is labeled as an agent suggestion and is never inserted without his action.
- **Contact finding is shared.** Joshua can add contacts himself. The agent can also search, on request. Sources: the app's store listing and developer page, the official website (contact, team, about, press pages), public GitHub organizations, and social links published on the official site. Extraction is code-first (mailto links, structured data, visible addresses). Each candidate shows its source links, a role guess, and whether the address is published or inferred. An inferred address, such as a pattern guessed from a published one, is labeled unverified. No SMTP probing, data brokers or LinkedIn scraping. For small teams, prefer a founder or product/engineering lead. Joshua picks the contact. **\[DEFAULT\]**
- **Email polish.** Turn Joshua's findings into a tight, well-structured email in his voice. Preserve his meaning and specifics, suggest subject lines, and check facts against his notes. Changes appear as a diff he accepts or rejects; his edits feed voice learning.
- **Targeted CV.** A one-page PDF per target from confirmed profile facts, emphasizing what is relevant to that app (stack, domain, projects). It passes through the same fabrication verifier as applications.
- **Sending and tracking.** Every outreach email is sent only by Joshua's explicit action. Track status, follow-up reminders (approval required) and outcomes; outcomes feed the learning loop. Third-party names and addresses are replaced with placeholders before any LLM call.

## 14. Replies, interviews and the application log

- **Mail sync** reads the configured mailboxes, within their filters, on a schedule. Match replies to applications by thread ID, `In-Reply-To`, sender domain and subject. Unmatched replies go to a triage list.
- **Classification:** interview invite, assessment, rejection, request for information, acknowledgement, other. Each carries a confidence. Low confidence is shown for manual confirmation. State changes from classification are suggestions until confirmed.
- **Interview brief.** Generated on a confirmed invite. Contents: role and company; posting snapshot; exact CV, letter and email sent; contacts and timeline; date, time, link or location from the invite; matched requirements and gaps as talking points; likely questions mapped to his projects; questions to ask; public notes on the company.
- **Application log.** A searchable list of every application with status, dates, package and snapshot, so he can always answer "what role was this?"
- **Assessment invites** create a to-do with the deadline.

## 15. Learning loop

Learning means measured proposals, never silent behavior change. Every proposal shows evidence, requires approval, is reversible and is versioned.

- **Signals:** approve/skip decisions with a reason taxonomy plus free text, draft edit diffs (original vs final), question answers, and outcomes (reply, interview, rejection).
- **Proposals:** (a) policy/threshold changes backed by data (for example, "jobs scored 65 to 70 had no replies in 30 days"); (b) voice notes from recurring edits; (c) source changes when a source's yield is poor; (d) profile gap report; (e) prompt regression results.
- **Minimum sample sizes** apply before any proposal, so noise is not mistaken for signal.
- **Weekly report** in the dashboard: funnel, reply rate by score band and by source, edit rate, top gaps, quota use.

## 16. Observability

- **Logs.** Structured JSON with correlation fields: `run_id`, `job_id`, `stage`, `attempt`, `idempotency_key`, `model`.
- **LLM ledger.** One row per call: model, stage, lane, tokens in/out, latency, status, retry count, prompt version, redaction flag, quota units used. Store redacted prompts and responses for a configurable retention period, encrypted.
- **Metrics.** Queue depth and wait time; stage latency; success and failure by stage; 429 and retry counts; RPM/TPM/RPD used vs budget; schema-validation failures; verifier fail rate; discovery yield by source; funnel counts; send outcomes; token expiry countdown.
- **System page.** Run history, funnel, quota gauges, dead-letter list with retry/discard, integration health (Gemini key, Gmail token, Redis, Postgres), and an audit log viewer.
- **Alerts** (in-app and optional email digest): quota exhausted and work deferred; Gmail auth expiring or failed; queue stalled; send failure or bounce; dead letters above a threshold; approved-but-unsent items; jobs with deadlines under 48 hours that are still unhandled.
- **Health endpoints** and a startup self-check that fails loudly on missing configuration.

## 17. Security and privacy

- Single-user auth from the first commit, because any tunnel or hosted deployment is public: password or passkey, short-lived access tokens, refresh rotation, login rate limiting and lockout. Every route except the health check requires authentication. HTTPS only.
- CSRF protection, API rate limiting, and CORS restricted to the app origin from environment configuration.
- Secrets only in a local .env file that is never committed (development) or Railway variables (production), never in the repository. OAuth tokens and stored LLM payloads are encrypted at rest.
- Treat all posting, email and web text as untrusted data. Never execute or follow instructions found in it. The LLM stages cannot send, submit or change the profile; they return JSON that code validates.
- Append-only audit log. Automated Postgres backups with a tested restore. Configurable retention and a delete-everything option for personal data.
- Primary-mailbox scoping as described in section 12.

## 18. Dashboard (Next.js)

Build the Next.js client against a clean, documented REST API. Mobile is out of scope. The client is responsive so it works in a phone browser, but no installable app or share-sheet integration is built.

- **Inbox/Digest:** ready packages sorted by score and deadline, with Approve, Edit, Skip (with reason).
- **Job detail:** score breakdown, JD-to-profile evidence links, labels (CONFIRMED / GAP / UNKNOWN), blocking gaps, stretch flags, package preview, claims map.
- **Questions:** one batch, answerable quickly, with "none" as an option.
- **Profile:** fact diffs, conflicts, review prompts, voice notes, gap report.
- **Capture:** upload, paste or drag-and-drop for an image, document, link or text.
- **Applications and interviews:** log, timelines, briefs, to-dos.
- **Outreach:** targets, notes, contact candidates with sources, polished drafts, CV.
- **System and Settings:** health, quotas, policy matrix with the auto-send toggle, simulator and performance panel, mailboxes and filters, sources, schedules, caps.
- **Notifications:** an in-app center for digests, deadline risk, alerts and veto-window cancel; optional email digest.

## 19. Phased roadmap and acceptance criteria

**Phase 0: Foundations and spikes**

- `LlmGateway` with limiter, priority lanes, retry/backoff, schema repair, ledger and idempotent `StageResult`.
- BullMQ + Redis wired in, with a reconciler. Runtime settings store with history.
- Redaction layer. Authentication on every route. Logging, metrics and System page basics.
- Local development setup: Docker Compose for Postgres and Redis, environment-driven URLs, nightly dump script. No hosting yet.
- Gmail OAuth spike (token longevity, send, threading, Sent lookup by `Message-ID`, filter-scoped reading) using a localhost redirect URI. PDF spike: render a one-page CV with a lightweight library and record peak memory.
- *Acceptance:* a mock provider returning scripted 429s, 500s and malformed JSON never produces duplicate results or lost jobs; flushing Redis mid-run loses nothing; killing the worker mid-job resumes correctly; the Gmail spike answers the token question with evidence; the PDF spike stays under 300 MB peak memory; any unauthenticated request except the health check is rejected.

**Phase 1: Capture and discovery**

- Web quick capture (upload or paste), Gmail alert ingestion with filters, company watchlist, dedupe, funnel prefilter, source-yield stats, digest inbox, in-app notification center and optional email digest.
- *Acceptance:* real alert emails from at least three senders become deduped candidates without manual steps; a screenshot uploaded in the dashboard is scored within the interactive lane's target time; no LLM budget is exceeded over a full day, and a local instance that was switched off catches up correctly after restart.

**Phase 2: Profile engine and packages**

- Extra profile sources, structured facts, review UX, voice profile, targeted CV PDF and letter generation, claims map, staleness.
- *Acceptance:* two different jobs produce visibly different CVs from the same profile, every line traces to a confirmed fact, and an injected false claim in a test draft is caught by the verifier.

**Phase 3: Sending and policy**

- Outbox, caps, windows, approval-to-send from the dashboard, policy matrix, simulator, veto window (off), follow-ups, hand-off flow for forms and tests.
- *Acceptance:* a forced crash between "sending" and "sent" never double-sends; editing after approval requires re-approval; the simulator output matches a replay of stored jobs.

**Phase 4: Replies, interviews, application log**

- Mail sync, classification, triage, interview briefs, to-dos from assessment invites, the log.
- *Acceptance:* a real reply is matched to its application and an invite produces a correct brief.

**Phase 5: Outreach workspace**

- Targets, notes, contact finder with provenance, assisted email polish with diff, targeted one-page CV, manual send, follow-up reminders.
- *Acceptance:* from a new target and Joshua's notes, the system proposes contacts that each show their sources and published or inferred status, produces a polished email that adds no claim or criticism he did not write, and a one-page CV. Nothing sends without his action.

**Phase 6: Learning loop and weekly report**

- Signal capture, proposals with evidence, approval flow, regression set.
- *Acceptance:* a proposal appears only after the minimum sample size, shows its evidence, and can be reverted.

The web client progresses alongside phases 1 to 4. No mobile app is in scope.

**Go-live gate.** Deploy to Railway only when Joshua decides the app is ready, expected after Phase 3. Until then the system runs locally and only while his machine is on. At the gate: deploy the same images, set production secrets, publish the Gmail consent screen to Production and register the production redirect URI, set a Railway usage alert, enable nightly backups, and confirm that an unauthenticated request to any route except the health check is rejected.

## 20. Testing

- Unit tests for the state machine, filters, limiter, idempotency keys and redaction.
- A mock provider server with scripted failures for gateway tests.
- Chaos tests: duplicate delivery, worker kill mid-send, Redis flush, expired Gmail token.
- Anonymized real-posting fixtures with golden expectations for extraction, labels and scoring.
- A red-team set of drafts with planted fabrications that the verifier must catch.
- A regression suite of past decisions that runs whenever a prompt or policy changes.
- End-to-end test for the happy path from capture to approved package.

## 21. Risks to verify early

- Gmail token longevity and scope approval (Phase 0 spike), and keeping reads of the primary inbox narrowly scoped.
- Free-tier quota sufficiency for a realistic daily volume. Measure before building more; use the budget planner and a prefilter funnel.
- Free-tier data-use terms: the redaction layer must cover every payload, including third-party contact data in outreach.
- Deliverability of automated sends from the primary address. Keep volume low and messages personal.
- Career-page and alert-format drift. Parsers need tests and yield alerts.
- Hosting cost: Railway bills by usage, so a busy worker or memory-heavy PDF rendering can push the bill above the $5 minimum. Set a usage alert and measure early. Render would cost roughly $20 to $37 for this stack.
- Before go-live, automation runs only while the local machine is on, so discovery and polling miss windows. Catch-up logic is required.
- Any tunnel or deployed instance is public to anyone with the URL until authentication is in place.
- Contact finding: published addresses go stale and inferred ones can bounce, which hurts sender reputation. Label provenance and let Joshua choose.

## 22. Open questions for Joshua

No open questions remain. Every question from v1 and v2 is resolved and recorded in section 2.

Agent: when a build decision needs Joshua's input, add it here as a numbered question with a proposed default. Do not block on it unless it gates the current phase.
