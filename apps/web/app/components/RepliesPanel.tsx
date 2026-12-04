'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, Check, Link2, Mail, MapPin, X } from 'lucide-react';
import { InterviewBriefView } from './InterviewBriefView';

type InviteDetails = { date?: string; time?: string; locationOrLink?: string; deadline?: string };
type Reply = {
  id: string; fromAddress: string; subject: string; snippet: string; receivedAt: string;
  jobId?: string; matchMethod?: string; classification: string; confidence: number;
  confirmed: boolean; suggestedJobStatus?: string; inviteDetails?: InviteDetails; createdAt: string;
};

const classTone: Record<string, string> = {
  interview_invite: 'panel-chip green',
  assessment: 'panel-chip amber',
  rejection: 'panel-chip coral',
  request_for_info: 'panel-chip blue',
  acknowledgement: 'panel-chip',
  other: 'panel-chip',
};

function classLabel(classification: string) {
  return classification.replace(/_/g, ' ');
}

export function RepliesPanel() {
  const [replies, setReplies] = useState<Reply[]>([]);
  const [unmatched, setUnmatched] = useState<Reply[]>([]);
  const [briefReplyId, setBriefReplyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [linkJobId, setLinkJobId] = useState<Record<string, string>>({});

  const headers = { 'Content-Type': 'application/json' };

  const load = () => {
    setLoading(true);
    setError('');
    Promise.all([
      fetch('/api/replies', { headers }).then((r) => {
        if (!r.ok) throw new Error('Could not load replies.');
        return r.json();
      }),
      fetch('/api/replies?unmatched=true', { headers }).then((r) => {
        if (!r.ok) throw new Error('Could not load unmatched replies.');
        return r.json();
      }),
    ]).then(([all, um]) => {
      setReplies(Array.isArray(all) ? all : []);
      setUnmatched(Array.isArray(um) ? um : []);
    }).catch((reason) => {
      setError(reason instanceof Error ? reason.message : 'Could not load replies.');
    }).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const confirm = async (id: string, generateBrief = false) => {
    const res = await fetch(`/api/replies/${id}/confirm`, {
      method: 'POST', headers, body: JSON.stringify({ generateBrief }),
    });
    if (!res.ok) {
      setError('Could not confirm this reply.');
      return;
    }
    const data = await res.json();
    load();
    if (generateBrief) setBriefReplyId(id);
    if (data?.brief) setBriefReplyId(id);
  };

  const linkToJob = async (id: string) => {
    const jobId = linkJobId[id];
    if (!jobId) return;
    const res = await fetch(`/api/replies/${id}/match`, {
      method: 'PATCH', headers, body: JSON.stringify({ jobId }),
    });
    if (!res.ok) {
      setError('Could not match this reply to that role. Check the job ID.');
      return;
    }
    load();
  };

  return (
    <section className="workflow-section" id="replies">
      <div className="section-title">
        <div>
          <div className="eyebrow">INBOX &amp; INTERVIEWS</div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Mail size={17} /> Replies &amp; interview briefs
          </h2>
        </div>
        <span className="panel-chip">{replies.length} tracked</span>
      </div>
      <p className="section-subtitle">
        Triage responses, confirm their meaning, and turn an invite into a preparation brief.
      </p>

      {error && (
        <div className="panel-callout critical" role="alert" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}

      {briefReplyId && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setBriefReplyId(null);
          }}
        >
          <div className="brief-modal" role="dialog" aria-modal="true" aria-label="Interview brief">
            <button
              className="icon-button brief-close"
              type="button"
              onClick={() => setBriefReplyId(null)}
              aria-label="Close interview brief"
            >
              <X size={18} />
            </button>
            <InterviewBriefView replyId={briefReplyId} />
          </div>
        </div>
      )}

      {unmatched.length > 0 && (
        <div className="panel-callout" style={{ marginBottom: 14 }}>
          <div className="panel-callout-title">Unmatched replies ({unmatched.length})</div>
          <p style={{ margin: '0 0 10px' }}>
            These messages could not be tied to a queued role. Paste the job ID to attach one.
          </p>
          <div className="panel-list">
            {unmatched.map((reply) => (
              <div className="panel-card" key={reply.id}>
                <div className="panel-card-title">{reply.subject}</div>
                <small className="panel-meta">From: {reply.fromAddress}</small>
                <p className="reply-snippet" style={{ marginTop: 5 }}>{reply.snippet}</p>
                <div className="panel-actions" style={{ marginTop: 8 }}>
                  <input
                    type="text"
                    placeholder="Job ID"
                    className="panel-input"
                    style={{ flex: 1, minWidth: 120 }}
                    value={linkJobId[reply.id] ?? ''}
                    onChange={(e) => setLinkJobId((prev) => ({ ...prev, [reply.id]: e.target.value }))}
                    aria-label={`Job ID for ${reply.subject}`}
                  />
                  <button
                    type="button"
                    className="secondary-button compact"
                    onClick={() => void linkToJob(reply.id)}
                  >
                    <Link2 size={13} /> Link
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading && <p className="panel-empty">Loading replies…</p>}

      {!loading && replies.length === 0 && (
        <p className="panel-empty">No replies yet. New messages will appear here after a mailbox sync.</p>
      )}

      {!loading && replies.length > 0 && (
        <div className="panel-list">
          {replies.map((reply) => (
            <div className="reply-row" key={reply.id}>
              <div className="reply-main">
                <div className="reply-head">
                  <strong>{reply.subject}</strong>
                  <span className={classTone[reply.classification] ?? 'panel-chip'}>
                    {classLabel(reply.classification)} · {Math.round(reply.confidence * 100)}%
                  </span>
                </div>

                <div className="reply-meta">
                  <span><Mail size={11} /> {reply.fromAddress}</span>
                  <span><CalendarDays size={11} /> {new Date(reply.receivedAt).toLocaleDateString()}</span>
                  {reply.jobId && <span>Job {reply.jobId.slice(0, 12)}… · {reply.matchMethod}</span>}
                  {reply.confirmed && <span className="reply-confirmed"><Check size={11} /> Confirmed</span>}
                </div>

                <p className="reply-snippet">{reply.snippet}</p>

                {reply.inviteDetails && (reply.inviteDetails.date || reply.inviteDetails.locationOrLink) && (
                  <div className="brief-invite" style={{ marginTop: 0 }}>
                    {reply.inviteDetails.date && (
                      <span><CalendarDays size={11} /> {reply.inviteDetails.date} {reply.inviteDetails.time}</span>
                    )}
                    {reply.inviteDetails.locationOrLink && (
                      <span style={{ marginLeft: 12 }}>
                        <MapPin size={11} /> {reply.inviteDetails.locationOrLink}
                      </span>
                    )}
                  </div>
                )}

                {!reply.confirmed && reply.jobId && (
                  <div className="panel-actions" style={{ marginTop: 4 }}>
                    <button
                      type="button"
                      className="secondary-button compact"
                      onClick={() => void confirm(reply.id, false)}
                    >
                      Confirm
                    </button>
                    {reply.classification === 'interview_invite' && (
                      <button
                        type="button"
                        className="primary-button compact"
                        onClick={() => void confirm(reply.id, true)}
                      >
                        Confirm &amp; build brief
                      </button>
                    )}
                  </div>
                )}

                {reply.confirmed && reply.classification === 'interview_invite' && reply.jobId && (
                  <div className="panel-actions" style={{ marginTop: 4 }}>
                    <button
                      type="button"
                      className="secondary-button compact"
                      onClick={() => setBriefReplyId(reply.id)}
                    >
                      View interview brief
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
