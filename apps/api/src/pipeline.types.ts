export type JobStatus =
  | 'NEW'
  | 'EXTRACTED'
  | 'FILTERED_OUT'
  | 'REJECTED'
  | 'SCORED'
  | 'AWAITING_ANSWERS'
  | 'DRAFTED'
  | 'VERIFIED'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'SENT'
  | 'SKIPPED'
  | 'HANDOFF';

// --- Phase 3 types ---

export type OutboxStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'SENDING'
  | 'SENT'
  | 'FAILED'
  | 'CANCELLED'
  | 'VETO_CANCELLED';

export type OutboxMessage = {
  id: string;
  jobId: string;
  messageId: string;
  recipientEmail: string;
  subject: string;
  bodyText: string;
  contentHash: string;
  status: OutboxStatus;
  scheduledFor?: string;
  sentAt?: string;
  failedAt?: string;
  failureReason?: string;
  gmailThreadId?: string;
  gmailMessageId?: string;
  bounced: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PolicyConfig = {
  topBandMin: number;        // score_min >= this => top band
  midBandMin: number;
  lowBandMin: number;
  autoSendTopBand: boolean;
  autoSendMidBand: boolean;
  vetoWindowHours: number;
  dailySendCap: number;
  sendWindowStart: number;   // hour in Africa/Nairobi
  sendWindowEnd: number;
  followUpDays: number;
  maxFollowUps: number;
  killSwitch: boolean;
};

export type SimulatorResult = {
  totalJobs: number;
  bands: {
    top:    { count: number; action: string };
    mid:    { count: number; action: string };
    low:    { count: number; action: string };
    below:  { count: number; action: string };
  };
  wouldAutoSend: number;
  wouldRequireApproval: number;
  wouldArchive: number;
};

export type FollowUp = {
  id: string;
  jobId: string;
  outboxId: string;
  status: 'PENDING' | 'APPROVED' | 'SENT' | 'CANCELLED';
  draftText: string;
  scheduledFor?: string;
  sentAt?: string;
  createdAt: string;
};

export type PerformancePanel = {
  band: string;
  sent: number;
  replied: number;
  replyRate: number;
  interviewed: number;
  interviewRate: number;
  editRate: number;
  verifierIssues: number;
};

// --- Phase 4 types ---

export type ReplyClassification =
  | 'interview_invite'
  | 'assessment'
  | 'rejection'
  | 'request_for_info'
  | 'acknowledgement'
  | 'other';

export type InviteDetails = {
  date?: string;
  time?: string;
  locationOrLink?: string;
  deadline?: string;
};

export type ReplyMessageRecord = {
  id: string;
  gmailMessageId: string;
  gmailThreadId?: string;
  inReplyTo?: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  bodyText: string;
  receivedAt: string;
  jobId?: string;
  matchMethod?: string;
  classification: ReplyClassification;
  confidence: number;
  confirmed: boolean;
  suggestedJobStatus?: string;
  inviteDetails?: InviteDetails;
  createdAt: string;
};

export type InterviewBriefContent = {
  role: string;
  company: string;
  postingSnapshot: string;
  sentPackage: {
    cvSummary?: string;
    coverLetterText?: string;
    emailSubject?: string;
    emailBody?: string;
    sentAt?: string;
  };
  timeline: Array<{ date: string; event: string }>;
  inviteDetails?: InviteDetails;
  matchedRequirements: Array<{ requirement: string; evidenceIds: string[]; note?: string }>;
  gapsAsTalkingPoints: Array<{ requirement: string; label: string; note?: string }>;
  likelyQuestions: Array<{ question: string; mappedProjectOrFact: string }>;
  questionsToAsk: string[];
  companyNotes: string;
};

export type StructuredFactDetail = {
  startDate?: string;
  endDate?: string;
  durationMonths?: number;
  outcome?: string;
  tools?: string[];
  teamSize?: number;
  paid?: boolean;
  links?: string[];
};

export type ProfileLine = {
  id: string;
  text: string;
  section: string;
  status: 'confirmed' | 'proposed' | 'superseded';
  source?: string;
  sourceUrl?: string;
  evidence?: string;
  startDate?: string;
  endDate?: string;
  durationMonths?: number;
  outcome?: string;
  tools?: string[];
  teamSize?: number;
  paid?: boolean;
  links?: string[];
  lastReviewedAt?: string;
  supersededById?: string;
  supersededAt?: string;
  stale?: boolean;
};

export type VoiceNote = {
  id: string;
  category: 'tone' | 'sentence_length' | 'phrase_avoid' | 'structure';
  rule: string;
  status: 'proposed' | 'confirmed' | 'rejected';
  sourceEditId?: string;
  createdAt: string;
};

export type ClaimMapping = {
  line: string;
  section: string;
  factIds: string[];
  stretch: boolean;
};

export type TailoredCvData = {
  name: string;
  contact: {
    location: string;
    email?: string;
    phone?: string;
    github?: string;
  };
  summary: string;
  skills: Array<{ category: string; items: string[]; factIds: string[] }>;
  experience: Array<{
    role: string;
    company?: string;
    period?: string;
    highlights: Array<{ text: string; factIds: string[]; stretch?: boolean }>;
  }>;
  projects: Array<{
    name: string;
    links?: string[];
    highlights: Array<{ text: string; factIds: string[] }>;
  }>;
  education: Array<{
    degree: string;
    institution?: string;
    year?: string;
    factIds: string[];
  }>;
};

export type ProfileGapEntry = {
  requirement: string;
  kind: string;
  gapCount: number;
  unknownCount: number;
  totalBlockedJobs: number;
  jobIds: string[];
};

export type UserSettings = {
  name: string;
  homeCity: string;
  homeCountry: string;
  githubUrl: string;
  applyThreshold: number;
  skipThreshold: number;
  stalenessDays?: number;
  weights: {
    skills: number;
    'experience/qualifications': number;
    location: number;
    pay: number;
    'growth/mentorship': number;
  };
};

export type ExtractedJob = {
  company: string | null;
  role: string | null;
  location: string | null;
  remote: 'yes' | 'no' | 'unclear';
  pay: { stated: string | null; signals: string[] };
  contract: string | null;
  seniority_required: string | null;
  apply: { method: 'email' | 'form' | 'test' | 'unknown'; target: string | null };
  deadline: string | null;
  requirements: Array<{ id: string; text: string; type: 'must' | 'nice'; kind: string }>;
  legitimacy: { verdict: 'pass' | 'flag' | 'fail'; reasons: string[] };
  reject: { rule: string | null; reason: string | null };
};

export type PipelineJob = {
  id: string;
  createdAt: string;
  updatedAt: string;
  sourceUrl: string;
  applyUrl: string;
  posting: string;
  attachmentName?: string;
  status: JobStatus;
  extraction?: ExtractedJob;
  score?: Record<string, unknown>;
  draft?: Record<string, unknown>;
  verification?: Record<string, unknown>;
  filterReason?: string | null;
  error?: string | null;
  runId?: string;
  policyDecision?: string;
  canonicalUrl?: string;
  dedupeKey?: string;
  source?: string;
  applyMethod?: 'email' | 'form' | 'test' | 'unknown';
  deadline?: string;
};

export type DiscoveryCandidate = {
  title: string;
  company: string;
  url: string;
  snippet?: string;
  postedAt?: string;
  sourceId: string;
  source: string; // e.g. "manual", "watchlist", "gmail:linkedin", "gmail:glassdoor"
  applyUrl?: string;
  postingText?: string;
};

export type WatchlistEntry = {
  id: string;
  name: string;
  url: string;
  atsType?: string;
  lastHash?: string;
  lastEtag?: string;
  lastCheckedAt?: string;
  active: boolean;
};

export type SourceYield = {
  id: string;
  source: string;
  candidatesFound: number;
  kept: number;
  applied: number;
  replied: number;
  updatedAt: string;
};

export type InAppNotification = {
  id: string;
  type: 'digest' | 'deadline_risk' | 'alert' | 'veto_window' | 'system';
  title: string;
  message: string;
  link?: string;
  read: boolean;
  createdAt: string;
};

export type PipelineState = {
  settings: UserSettings;
  profile: ProfileLine[];
  jobs: PipelineJob[];
  questions: Array<Record<string, unknown>>;
  proposedFacts: Array<Record<string, unknown>>;
};

// --- Phase 5: Outreach Types ---

export type OutreachTargetRecord = {
  id: string;
  name: string;
  websiteUrl?: string;
  storeUrl?: string;
  notes: string;
  status: 'DRAFT' | 'READY' | 'SENT' | 'REPLIED' | 'ARCHIVED';
  createdAt: string;
  updatedAt: string;
  contacts?: OutreachContactRecord[];
  drafts?: OutreachEmailDraftRecord[];
};

export type OutreachContactRecord = {
  id: string;
  targetId: string;
  name: string;
  email: string;
  role?: string;
  status: 'published' | 'inferred';
  source: string;
  sourceUrl?: string;
  selected: boolean;
  createdAt: string;
  updatedAt: string;
};

export type OutreachEmailDraftRecord = {
  id: string;
  targetId: string;
  contactId?: string;
  subject: string;
  bodyText: string;
  originalNotes: string;
  diff?: string;
  status: 'DRAFT' | 'APPROVED' | 'SENT';
  sentAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type ContactCandidate = {
  name: string;
  email: string;
  role?: string;
  status: 'published' | 'inferred';
  source: string;
  sourceUrl?: string;
};

export type EmailPolishResult = {
  subject: string;
  suggestedSubjects: string[];
  polishedBody: string;
  diff: string;
  originalNotes: string;
};
