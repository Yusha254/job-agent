'use client';

import { useEffect, useState } from 'react';
import { FileText, Search } from 'lucide-react';

type AppLogEntry = {
  job: {
    id: string; status: string; extraction?: any; score?: any; createdAt: string; updatedAt: string;
  };
  sentAt?: string;
  recipientEmail?: string;
  outboxStatus?: string;
  replyCount: number;
};

type AppLog = { total: number; page: number; pageSize: number; entries: AppLogEntry[] };

const statusTone: Record<string, string> = {
  SENT: 'panel-chip green',
  AWAITING_APPROVAL: 'panel-chip amber',
  APPROVED: 'panel-chip blue',
  HANDOFF: 'panel-chip blue',
  SKIPPED: 'panel-chip',
};

function statusLabel(status: string) {
  return status
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function ApplicationLog() {
  const [log, setLog] = useState<AppLog | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    fetch(`/api/applications?page=${page}&pageSize=20`)
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.message || `Could not load the application log (${response.status}).`);
        }
        if (data && Array.isArray(data.entries)) setLog(data);
        else setLog(null);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Could not load the application log.'))
      .finally(() => setLoading(false));
  }, [page]);

  const filtered = log?.entries.filter((e) => {
    if (!search) return true;
    const role = e.job.extraction?.role ?? '';
    const company = e.job.extraction?.company ?? '';
    return role.toLowerCase().includes(search.toLowerCase()) ||
      company.toLowerCase().includes(search.toLowerCase());
  }) ?? [];

  const pageCount = log ? Math.max(1, Math.ceil(log.total / log.pageSize)) : 1;

  return (
    <section className="workflow-section" id="application-log">
      <div className="panel-toolbar">
        <div>
          <div className="eyebrow">EVERY APPLICATION, REMEMBERED</div>
          <h2 style={{ margin: 0, fontFamily: 'var(--display)', fontSize: 17 }}>Application log</h2>
        </div>
        <label className="panel-search">
          <Search size={14} />
          <input
            type="text"
            placeholder="Search role or company…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search applications"
          />
        </label>
      </div>

      {error && (
        <div className="panel-callout critical" role="alert" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}

      {loading && <p className="panel-empty">Loading applications…</p>}

      {!loading && !error && filtered.length === 0 && (
        <div className="panel-empty" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FileText size={16} />
          {search ? 'No applications match this search.' : 'No applications yet.'}
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="panel-table-wrap">
          <table className="log-table">
            <thead>
              <tr>
                <th>Role</th>
                <th>Company</th>
                <th>Status</th>
                <th>Applied</th>
                <th>Replies</th>
                <th>Score</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((entry) => {
                const scoreMin = entry.job.score?.score_min;
                const scoreMax = entry.job.score?.score_max;
                const score = scoreMin != null ? `${scoreMin}–${scoreMax}` : '—';
                return (
                  <tr key={entry.job.id}>
                    <td><strong>{entry.job.extraction?.role ?? '—'}</strong></td>
                    <td>{entry.job.extraction?.company ?? '—'}</td>
                    <td>
                      <span className={statusTone[entry.job.status] ?? 'panel-chip'}>
                        {statusLabel(entry.job.status)}
                      </span>
                    </td>
                    <td>
                      {entry.sentAt
                        ? new Date(entry.sentAt).toLocaleDateString()
                        : new Date(entry.job.updatedAt).toLocaleDateString()}
                    </td>
                    <td>
                      {entry.replyCount > 0
                        ? <span className="panel-chip blue">{entry.replyCount}</span>
                        : '—'}
                    </td>
                    <td>{score}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {log && log.total > log.pageSize && (
        <div className="panel-pagination">
          <button
            className="secondary-button compact"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </button>
          <span>Page {page} of {pageCount}</span>
          <button
            className="secondary-button compact"
            disabled={page >= pageCount}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
