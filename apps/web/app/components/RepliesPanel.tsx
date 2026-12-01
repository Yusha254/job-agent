'use client';
import { useEffect, useState } from 'react';
import { InterviewBriefView } from './InterviewBriefView';

type InviteDetails = { date?: string; time?: string; locationOrLink?: string; deadline?: string };
type Reply = {
  id: string; fromAddress: string; subject: string; snippet: string; receivedAt: string;
  jobId?: string; matchMethod?: string; classification: string; confidence: number;
  confirmed: boolean; suggestedJobStatus?: string; inviteDetails?: InviteDetails; createdAt: string;
};

const classColor: Record<string, string> = {
  interview_invite: 'bg-green-100 text-green-800',
  assessment: 'bg-yellow-100 text-yellow-800',
  rejection: 'bg-red-100 text-red-700',
  request_for_info: 'bg-blue-100 text-blue-800',
  acknowledgement: 'bg-gray-100 text-gray-600',
  other: 'bg-gray-100 text-gray-500',
};

export function RepliesPanel() {
  const [replies, setReplies] = useState<Reply[]>([]);
  const [unmatched, setUnmatched] = useState<Reply[]>([]);
  const [briefReplyId, setBriefReplyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [linkJobId, setLinkJobId] = useState<Record<string, string>>({});

  const headers = { 'Content-Type': 'application/json' };

  const load = () => {
    setLoading(true);
    Promise.all([
      fetch('/api/replies', { headers }).then((r) => r.json()),
      fetch('/api/replies?unmatched=true', { headers }).then((r) => r.json()),
    ]).then(([all, um]) => {
      setReplies(Array.isArray(all) ? all : []);
      setUnmatched(Array.isArray(um) ? um : []);
    }).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const confirm = async (id: string, generateBrief = false) => {
    const res = await fetch(`/api/replies/${id}/confirm`, {
      method: 'POST', headers, body: JSON.stringify({ generateBrief }),
    });
    const data = await res.json();
    load();
    if (data.brief && generateBrief) alert('Interview brief generated!');
  };

  const linkToJob = async (id: string) => {
    const jobId = linkJobId[id];
    if (!jobId) return;
    await fetch(`/api/replies/${id}/match`, {
      method: 'PATCH', headers, body: JSON.stringify({ jobId }),
    });
    load();
  };

  return (
    <div className="space-y-6">
      {/* Interview Brief Modal */}
      {briefReplyId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="relative max-h-[90vh] w-full max-w-2xl overflow-auto rounded-xl bg-white p-6 shadow-2xl">
            <button
              onClick={() => setBriefReplyId(null)}
              className="absolute right-4 top-4 text-gray-400 hover:text-gray-600 text-lg font-bold"
            >✕</button>
            <InterviewBriefView replyId={briefReplyId} />
          </div>
        </div>
      )}

      {/* Unmatched triage */}
      {unmatched.length > 0 && (
        <div className="rounded-xl border border-yellow-200 bg-yellow-50 p-4">
          <h4 className="mb-3 font-semibold text-yellow-800">Unmatched Replies ({unmatched.length})</h4>
          <div className="space-y-3">
            {unmatched.map((r) => (
              <div key={r.id} className="rounded border bg-white p-3">
                <p className="text-sm font-medium">{r.subject}</p>
                <p className="text-xs text-gray-500">From: {r.fromAddress}</p>
                <p className="mt-1 text-xs text-gray-600">{r.snippet}</p>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text" placeholder="Job ID"
                    className="flex-1 rounded border px-2 py-1 text-xs"
                    value={linkJobId[r.id] ?? ''}
                    onChange={(e) => setLinkJobId((prev) => ({ ...prev, [r.id]: e.target.value }))}
                  />
                  <button
                    onClick={() => linkToJob(r.id)}
                    className="rounded bg-blue-600 px-3 py-1 text-xs text-white hover:bg-blue-700"
                  >Link</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* All replies */}
      <div className="rounded-xl border bg-white p-5 shadow-sm">
        <h3 className="mb-4 font-semibold text-gray-800">Replies ({replies.length})</h3>
        {loading && <p className="text-sm text-gray-400">Loading…</p>}
        {!loading && replies.length === 0 && <p className="text-sm text-gray-400">No replies yet.</p>}
        <div className="space-y-3">
          {replies.map((r) => (
            <div key={r.id} className="rounded-lg border p-3">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <p className="font-medium text-gray-800">{r.subject}</p>
                  <p className="text-xs text-gray-500">From: {r.fromAddress} · {new Date(r.receivedAt).toLocaleDateString()}</p>
                  {r.jobId && <p className="text-xs text-gray-500">Job: {r.jobId} · Match: {r.matchMethod}</p>}
                  <p className="mt-1 text-sm text-gray-600">{r.snippet}</p>
                </div>
                <div className="ml-3 flex flex-col items-end gap-1">
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${classColor[r.classification] ?? classColor.other}`}>
                    {r.classification} ({Math.round(r.confidence * 100)}%)
                  </span>
                  {r.confirmed && <span className="text-xs text-green-600">✓ Confirmed</span>}
                </div>
              </div>
              {r.inviteDetails && (r.inviteDetails.date || r.inviteDetails.locationOrLink) && (
                <div className="mt-2 rounded bg-green-50 p-2 text-xs text-green-800">
                  {r.inviteDetails.date && <span>📅 {r.inviteDetails.date} {r.inviteDetails.time}</span>}
                  {r.inviteDetails.locationOrLink && <span className="ml-3">📍 {r.inviteDetails.locationOrLink}</span>}
                </div>
              )}
              {!r.confirmed && r.jobId && (
                <div className="mt-2 flex gap-2">
                  <button
                    onClick={() => confirm(r.id, false)}
                    className="rounded bg-gray-200 px-3 py-1 text-xs hover:bg-gray-300"
                  >Confirm</button>
                  {r.classification === 'interview_invite' && (
                    <button
                      onClick={() => confirm(r.id, true)}
                      className="rounded bg-green-600 px-3 py-1 text-xs text-white hover:bg-green-700"
                    >Confirm + Generate Brief</button>
                  )}
                </div>
              )}
              {r.confirmed && r.classification === 'interview_invite' && r.jobId && (
                <button
                  onClick={() => { setBriefReplyId(r.id); }}
                  className="mt-2 rounded bg-blue-600 px-3 py-1 text-xs text-white hover:bg-blue-700"
                >View Interview Brief</button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
