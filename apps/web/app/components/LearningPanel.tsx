'use client';

import { useEffect, useState } from 'react';
import {
  BarChart3, Check, CircleAlert, Lightbulb, LoaderCircle, RefreshCw, RotateCcw, ShieldCheck,
} from 'lucide-react';

type WeeklyReport = {
  generatedAt: string;
  periodDays: number;
  funnel: Record<string, number>;
  totals: { jobs: number; sent: number; repliedJobs: number; interviews: number; rejections: number; editRate: number };
  replyRateByBand: Array<{ band: string; min: number; max: number; sent: number; replied: number; replyRate: number }>;
  replyRateBySource: Array<{ source: string; jobs: number; sent: number; replied: number; replyRate: number }>;
  topGaps: Array<{ requirement: string; kind: string; gapCount: number; unknownCount: number; totalBlockedJobs: number }>;
  quota: {
    calls: number; promptTokens: number; outputTokens: number; dailySendCap: number;
    byStatus: Record<string, number>; byModel: Record<string, number>;
  };
};

type Proposal = {
  id: string;
  type: string;
  status: 'proposed' | 'approved' | 'rejected' | 'reverted';
  title: string;
  summary: string;
  evidence: Record<string, unknown>;
  proposedChange: Record<string, unknown>;
  appliedChange?: Record<string, unknown> | null;
  sampleSize: number;
  minSampleSize: number;
  version: number;
  createdAt: string;
  approvedAt?: string;
  revertedAt?: string;
};

type RegressionRun = {
  id: string;
  trigger: string;
  status: 'passed' | 'failed';
  total: number;
  passed: number;
  failed: number;
  createdAt: string;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message ?? `Request failed (${response.status})`);
  return body as T;
}

const typeLabels: Record<string, string> = {
  policy_threshold: 'Policy',
  voice_note: 'Voice',
  source_change: 'Source',
  profile_gap: 'Profile gap',
  prompt_regression: 'Regression',
};

const statusTone: Record<string, string> = {
  proposed: 'amber',
  approved: 'green',
  rejected: 'red',
  reverted: 'coral',
};

function percent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function shortDate(value?: string) {
  return value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—';
}

export function LearningPanel() {
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [runs, setRuns] = useState<RegressionRun[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    const [nextReport, nextProposals, nextRuns] = await Promise.all([
      request<WeeklyReport>('/learning/weekly-report'),
      request<Proposal[]>('/learning/proposals'),
      request<RegressionRun[]>('/learning/regression/runs?limit=5'),
    ]);
    setReport(nextReport);
    setProposals(nextProposals);
    setRuns(nextRuns);
  }

  useEffect(() => {
    void load().catch((reason) => setError(reason instanceof Error ? reason.message : 'Could not load learning data.'));
  }, []);

  async function run(key: string, operation: () => Promise<unknown>, message: string) {
    setBusy(key); setError(''); setNotice('');
    try {
      await operation();
      await load();
      setNotice(message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Something went wrong.');
    } finally {
      setBusy('');
    }
  }

  const openProposals = proposals.filter((proposal) => proposal.status === 'proposed');

  return (
    <section className="workflow-section" id="learning">
      <div className="section-title">
        <div>
          <div className="eyebrow">MEASURED IMPROVEMENT</div>
          <h2>Learning &amp; weekly report</h2>
        </div>
        <div className="panel-actions" style={{ marginTop: 0 }}>
          <button
            className="secondary-button"
            disabled={Boolean(busy)}
            onClick={() => void run('generate', () => request('/learning/proposals/generate', { method: 'POST' }), 'Proposal generation finished.')}
          >
            {busy === 'generate' ? <LoaderCircle className="spin" size={15} /> : <Lightbulb size={15} />}
            Find proposals
          </button>
          <button className="secondary-button" disabled={Boolean(busy)} onClick={() => void run('refresh', load, 'Weekly report refreshed.')}>
            {busy === 'refresh' ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}
            Refresh
          </button>
        </div>
      </div>

      {error && <div className="panel-callout critical">{error}</div>}
      {notice && <div className="panel-callout info">{notice}</div>}

      {report ? (
        <>
          <div className="panel-grid stats" style={{ marginTop: 14 }}>
            <div className="panel-card">
              <div className="panel-card-title"><BarChart3 size={14} /> Sent</div>
              <strong style={{ display: 'block', marginTop: 6, fontSize: 22 }}>{report.totals.sent}</strong>
              <small className="panel-meta">{report.totals.jobs} roles tracked</small>
            </div>
            <div className="panel-card">
              <div className="panel-card-title"><Check size={14} /> Replied</div>
              <strong style={{ display: 'block', marginTop: 6, fontSize: 22 }}>{report.totals.repliedJobs}</strong>
              <small className="panel-meta">{percent(report.totals.sent ? report.totals.repliedJobs / report.totals.sent : 0)} of sent</small>
            </div>
            <div className="panel-card">
              <div className="panel-card-title"><ShieldCheck size={14} /> Interviews</div>
              <strong style={{ display: 'block', marginTop: 6, fontSize: 22 }}>{report.totals.interviews}</strong>
              <small className="panel-meta">{report.totals.rejections} confirmed rejections</small>
            </div>
            <div className="panel-card">
              <div className="panel-card-title"><CircleAlert size={14} /> Edit rate</div>
              <strong style={{ display: 'block', marginTop: 6, fontSize: 22 }}>{percent(report.totals.editRate)}</strong>
              <small className="panel-meta">{report.quota.calls} LLM calls · {report.quota.promptTokens + report.quota.outputTokens} tokens</small>
            </div>
          </div>

          <div className="panel-block">
            <div className="panel-block-title">Funnel</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {Object.entries(report.funnel).sort(([, a], [, b]) => b - a).map(([status, count]) => (
                <span className="panel-chip blue" key={status}>{status.replaceAll('_', ' ')} · {count}</span>
              ))}
              {!Object.keys(report.funnel).length && <p className="panel-empty">No roles in the funnel yet.</p>}
            </div>
          </div>

          <div className="panel-grid" style={{ marginTop: 16 }}>
            <div>
              <div className="panel-block-title">Reply rate by score band</div>
              <div className="panel-list">
                {report.replyRateByBand.map((band) => (
                  <div className="panel-row" key={band.band}>
                    <div className="panel-row-main">
                      <strong>{band.band} · {band.min}–{band.max}</strong>
                      <small>{band.sent} sent · {band.replied} replied</small>
                    </div>
                    <span className="panel-chip green">{percent(band.replyRate)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="panel-block-title">Reply rate by source</div>
              <div className="panel-list">
                {report.replyRateBySource.slice(0, 6).map((source) => (
                  <div className="panel-row" key={source.source}>
                    <div className="panel-row-main">
                      <strong>{source.source}</strong>
                      <small>{source.jobs} jobs · {source.sent} sent · {source.replied} replied</small>
                    </div>
                    <span className="panel-chip blue">{percent(source.replyRate)}</span>
                  </div>
                ))}
                {!report.replyRateBySource.length && <p className="panel-empty">No source data yet.</p>}
              </div>
            </div>
          </div>

          {report.topGaps.length > 0 && (
            <div className="panel-block">
              <div className="panel-block-title">Top profile gaps</div>
              <div className="panel-list">
                {report.topGaps.map((gap) => (
                  <div className="panel-row" key={gap.requirement}>
                    <div className="panel-row-main">
                      <strong>{gap.requirement}</strong>
                      <small>{gap.kind} · {gap.totalBlockedJobs} roles blocked · {gap.gapCount} gaps / {gap.unknownCount} unknowns</small>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="panel-empty">Loading the weekly report…</p>
      )}

      <div className="panel-block">
        <div className="panel-block-title">
          <Lightbulb size={14} /> Learning proposals
          <span className="panel-chip amber" style={{ marginLeft: 'auto' }}>{openProposals.length} awaiting approval</span>
        </div>
        <div className="panel-list">
          {proposals.map((proposal) => (
            <div className="panel-card" key={proposal.id} style={{ marginTop: 10 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                <div className="panel-row-main">
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <span className="panel-chip blue">{typeLabels[proposal.type] ?? proposal.type}</span>
                    <span className={`panel-chip ${statusTone[proposal.status] ?? ''}`}>{proposal.status}</span>
                    <span className="panel-chip">v{proposal.version}</span>
                    <span className="panel-meta">{proposal.sampleSize} samples · min {proposal.minSampleSize}</span>
                  </div>
                  <strong style={{ marginTop: 4 }}>{proposal.title}</strong>
                  <span>{proposal.summary}</span>
                  <small>Created {shortDate(proposal.createdAt)}{proposal.approvedAt ? ` · approved ${shortDate(proposal.approvedAt)}` : ''}{proposal.revertedAt ? ` · reverted ${shortDate(proposal.revertedAt)}` : ''}</small>
                </div>
                <div className="panel-row-actions">
                  {proposal.status === 'proposed' && (
                    <button
                      className="primary-button"
                      style={{ padding: '5px 10px', fontSize: 10 }}
                      disabled={Boolean(busy)}
                      onClick={() => void run(`approve-${proposal.id}`, () => request(`/learning/proposals/${proposal.id}/approve`, { method: 'POST' }), 'Proposal approved and applied.')}
                    >
                      {busy === `approve-${proposal.id}` ? <LoaderCircle className="spin" size={13} /> : <Check size={13} />}
                      Approve
                    </button>
                  )}
                  {proposal.status === 'approved' && (
                    <button
                      className="secondary-button"
                      style={{ padding: '5px 10px', fontSize: 10 }}
                      disabled={Boolean(busy)}
                      onClick={() => void run(`revert-${proposal.id}`, () => request(`/learning/proposals/${proposal.id}/revert`, { method: 'POST' }), 'Proposal reverted.')}
                    >
                      {busy === `revert-${proposal.id}` ? <LoaderCircle className="spin" size={13} /> : <RotateCcw size={13} />}
                      Revert
                    </button>
                  )}
                </div>
              </div>
              <details style={{ marginTop: 8 }}>
                <summary style={{ cursor: 'pointer', color: '#536057', fontSize: 10, fontWeight: 600 }}>Evidence &amp; proposed change</summary>
                <pre style={{ margin: '8px 0 0', padding: 10, background: '#f3f6f2', fontSize: 10, lineHeight: 1.5, overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
                  {JSON.stringify({ evidence: proposal.evidence, proposedChange: proposal.proposedChange, appliedChange: proposal.appliedChange }, null, 2)}
                </pre>
              </details>
            </div>
          ))}
          {!proposals.length && <p className="panel-empty">No proposals yet. Find proposals once enough decisions, edits or source data have accumulated.</p>}
        </div>
      </div>

      <div className="panel-block">
        <div className="panel-block-title">Recent regression runs</div>
        <div className="panel-list">
          {runs.map((runRecord) => (
            <div className="panel-row" key={runRecord.id}>
              <div className="panel-row-main">
                <strong>{runRecord.trigger.replaceAll('_', ' ')}</strong>
                <small>{shortDate(runRecord.createdAt)} · {runRecord.passed} passed / {runRecord.total} total</small>
              </div>
              <span className={`panel-chip ${runRecord.status === 'passed' ? 'green' : 'red'}`}>{runRecord.status}</span>
            </div>
          ))}
          {!runs.length && <p className="panel-empty">No regression runs yet. Runs happen automatically when policy changes.</p>}
        </div>
        <div className="panel-actions">
          <button
            className="secondary-button"
            disabled={Boolean(busy)}
            onClick={() => void run('regression', () => request('/learning/regression/run', { method: 'POST', body: JSON.stringify({ trigger: 'manual' }) }), 'Regression run finished.')}
          >
            {busy === 'regression' ? <LoaderCircle className="spin" size={15} /> : <ShieldCheck size={15} />}
            Run regression now
          </button>
        </div>
      </div>

      <div className="panel-note">
        <ShieldCheck size={15} />
        <span>Every proposal shows its sample size and evidence. Nothing changes until you approve it, and every approved change can be reverted.</span>
      </div>
    </section>
  );
}
