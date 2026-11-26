export interface DiscoveryCandidate {
  title: string;
  company: string;
  url: string;
  snippet?: string;
  postedAt?: string;
  sourceId: string;
  source: string; // e.g. "manual", "watchlist", "gmail:linkedin", "gmail:glassdoor"
  applyUrl?: string;
  postingText?: string;
}

export interface DiscoverySourceAdapter {
  readonly name: string;
  fetchCandidates(): Promise<DiscoveryCandidate[]>;
}

export interface UrlResolutionResult {
  canonicalUrl: string;
  applyUrl: string;
  finalUrl: string;
  html?: string;
}

export interface PrefilterDecision {
  passed: boolean;
  reason?: string;
  dedupeKey: string;
  canonicalUrl: string;
}
