'use client';
import { useEffect, useState } from 'react';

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

const statusColor: Record<string, string> = {
  SENT: 'bg-green-100 text-green-800',
  AWAITING_APPROVAL: 'bg-yellow-100 text-yellow-800',
  APPROVED: 'bg-blue-100 text-blue-800',
  HANDOFF: 'bg-purple-100 text-purple-800',
  SKIPPED: 'bg-gray-100 text-gray-600',
};

export function ApplicationLog() {
  const [log, setLog] = useState<AppLog | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/applications?page=${page}&pageSize=20`)
      .then((r) => r.json())
      .then((data) => {
        if (data && Array.isArray(data.entries)) setLog(data);
        else setLog(null);
      })
      .finally(() => setLoading(false));
  }, [page]);

  const filtered = log?.entries.filter((e) => {
    if (!search) return true;
    const role = e.job.extraction?.role ?? '';
    const company = e.job.extraction?.company ?? '';
    return role.toLowerCase().includes(search.toLowerCase()) ||
      company.toLowerCase().includes(search.toLowerCase());
  }) ?? [];

  return (
    <div className="rounded-xl border bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="font-semibold text-gray-800">Application Log</h3>
        <input
          type="text"
          placeholder="Search role or company…"
          className="rounded border px-3 py-1 text-sm focus:outline-none focus:ring"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {loading && <p className="text-sm text-gray-400">Loading…</p>}
      {!loading && filtered.length === 0 && <p className="text-sm text-gray-400">No applications yet.</p>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-gray-500">
            <th className="pb-2 pr-4">Role</th>
            <th className="pb-2 pr-4">Company</th>
            <th className="pb-2 pr-4">Status</th>
            <th className="pb-2 pr-4">Applied</th>
            <th className="pb-2 pr-4">Replies</th>
            <th className="pb-2">Score</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((e) => {
            const scoreMin = e.job.score?.score_min;
            const scoreMax = e.job.score?.score_max;
            const scoreStr = scoreMin != null ? `${scoreMin}–${scoreMax}` : '—';
            const color = statusColor[e.job.status] ?? 'bg-gray-100 text-gray-600';
            return (
              <tr key={e.job.id} className="border-t hover:bg-gray-50">
                <td className="py-2 pr-4 font-medium">{e.job.extraction?.role ?? '—'}</td>
                <td className="py-2 pr-4 text-gray-600">{e.job.extraction?.company ?? '—'}</td>
                <td className="py-2 pr-4">
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${color}`}>{e.job.status}</span>
                </td>
                <td className="py-2 pr-4 text-gray-500">
                  {e.sentAt ? new Date(e.sentAt).toLocaleDateString() : new Date(e.job.updatedAt).toLocaleDateString()}
                </td>
                <td className="py-2 pr-4">
                  {e.replyCount > 0 ? (
                    <span className="font-semibold text-blue-600">{e.replyCount}</span>
                  ) : '—'}
                </td>
                <td className="py-2 text-gray-500">{scoreStr}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {log && log.total > log.pageSize && (
        <div className="mt-4 flex items-center gap-3 text-sm">
          <button
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded border px-3 py-1 disabled:opacity-40"
          >Prev</button>
          <span className="text-gray-500">Page {page} of {Math.ceil(log.total / log.pageSize)}</span>
          <button
            disabled={page >= Math.ceil(log.total / log.pageSize)}
            onClick={() => setPage((p) => p + 1)}
            className="rounded border px-3 py-1 disabled:opacity-40"
          >Next</button>
        </div>
      )}
    </div>
  );
}
