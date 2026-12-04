'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, MapPin } from 'lucide-react';

type InviteDetails = { date?: string; time?: string; locationOrLink?: string; deadline?: string };
type MatchedReq = { requirement: string; evidenceIds: string[]; note?: string };
type GapTalkingPoint = { requirement: string; label: string; note?: string };
type LikelyQuestion = { question: string; mappedProjectOrFact: string };

type BriefContent = {
  role: string; company: string; postingSnapshot: string;
  sentPackage: { emailSubject?: string; emailBody?: string; sentAt?: string };
  timeline: Array<{ date: string; event: string }>;
  inviteDetails?: InviteDetails;
  matchedRequirements: MatchedReq[];
  gapsAsTalkingPoints: GapTalkingPoint[];
  likelyQuestions: LikelyQuestion[];
  questionsToAsk: string[];
  companyNotes: string;
};

export function InterviewBriefView({ replyId }: { replyId: string }) {
  const [brief, setBrief] = useState<BriefContent | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!replyId) return;
    setLoading(true);
    fetch(`/api/replies/${replyId}/brief`)
      .then((r) => r.json())
      .then((d) => setBrief(d.brief?.content ?? null))
      .finally(() => setLoading(false));
  }, [replyId]);

  if (loading) return <p className="panel-empty">Loading brief…</p>;
  if (!brief) {
    return <p className="panel-empty">No brief available. Confirm an interview invite to generate one.</p>;
  }

  const sent = brief.sentPackage ?? {};
  const timeline = brief.timeline ?? [];
  const matched = brief.matchedRequirements ?? [];
  const gaps = brief.gapsAsTalkingPoints ?? [];
  const likely = brief.likelyQuestions ?? [];
  const toAsk = brief.questionsToAsk ?? [];

  return (
    <div className="brief-content">
      <div>
        <h2>{brief.role}</h2>
        <p className="brief-meta">{brief.company}</p>
        {brief.inviteDetails?.date && (
          <div className="brief-invite">
            <strong>Interview:</strong> {brief.inviteDetails.date} {brief.inviteDetails.time}
            {brief.inviteDetails.locationOrLink && (
              <>
                {' · '}
                <a href={brief.inviteDetails.locationOrLink} target="_blank" rel="noreferrer">
                  <MapPin size={11} /> {brief.inviteDetails.locationOrLink}
                </a>
              </>
            )}
          </div>
        )}
      </div>

      {(sent.emailSubject || sent.emailBody) && (
        <section className="brief-section">
          <h3><CalendarDays size={13} /> What you sent</h3>
          {sent.emailSubject && (
            <p className="brief-meta"><strong>Subject:</strong> {sent.emailSubject}</p>
          )}
          {sent.sentAt && (
            <p className="brief-meta">Sent {new Date(sent.sentAt).toLocaleString()}</p>
          )}
          {sent.emailBody && <pre className="brief-code">{sent.emailBody}</pre>}
        </section>
      )}

      {timeline.length > 0 && (
        <section className="brief-section">
          <h3>Timeline</h3>
          <ul className="brief-timeline">
            {timeline.map((event, index) => (
              <li key={index}>
                <time>{new Date(event.date).toLocaleDateString()}</time>
                <span>{event.event}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {matched.length > 0 && (
        <section className="brief-section">
          <h3>Matched requirements</h3>
          <ul className="brief-list">
            {matched.map((item, index) => (
              <li className="good" key={index}>
                {item.requirement}
                {item.note && <small>{item.note}</small>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {gaps.length > 0 && (
        <section className="brief-section">
          <h3>Gaps → talking points</h3>
          <ul className="brief-list">
            {gaps.map((gap, index) => (
              <li className="gap" key={index}>
                {gap.requirement}
                {gap.note && <small>{gap.note}</small>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {likely.length > 0 && (
        <section className="brief-section">
          <h3>Likely questions</h3>
          <ul className="brief-list">
            {likely.map((question, index) => (
              <li key={index}>
                <strong>{question.question}</strong>
                <small>→ {question.mappedProjectOrFact}</small>
              </li>
            ))}
          </ul>
        </section>
      )}

      {toAsk.length > 0 && (
        <section className="brief-section">
          <h3>Questions to ask them</h3>
          <ul className="brief-list">
            {toAsk.map((question, index) => (
              <li key={index}>{question}</li>
            ))}
          </ul>
        </section>
      )}

      {brief.companyNotes && (
        <section className="brief-section">
          <h3>Company notes</h3>
          <p className="brief-note">{brief.companyNotes}</p>
        </section>
      )}
    </div>
  );
}
