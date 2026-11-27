'use client';
import { useEffect, useState } from 'react';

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

  if (loading) return <p className="text-sm text-gray-400">Loading brief…</p>;
  if (!brief) return <p className="text-sm text-gray-400">No brief available. Confirm an interview invite to generate one.</p>;

  return (
    <div className="space-y-6 rounded-xl border bg-white p-6 shadow-sm">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold text-gray-900">{brief.role}</h2>
        <p className="text-sm text-gray-500">{brief.company}</p>
        {brief.inviteDetails?.date && (
          <div className="mt-2 rounded bg-green-50 p-3 text-sm text-green-800">
            <strong>Interview:</strong> {brief.inviteDetails.date} {brief.inviteDetails.time}
            {brief.inviteDetails.locationOrLink && <> · <a href={brief.inviteDetails.locationOrLink} className="underline">{brief.inviteDetails.locationOrLink}</a></>}
          </div>
        )}
      </div>

      {/* Sent package */}
      {(brief.sentPackage.emailSubject || brief.sentPackage.emailBody) && (
        <section>
          <h3 className="mb-2 font-semibold text-gray-700">📤 What You Sent</h3>
          {brief.sentPackage.emailSubject && <p className="text-sm"><strong>Subject:</strong> {brief.sentPackage.emailSubject}</p>}
          {brief.sentPackage.sentAt && <p className="text-xs text-gray-500">Sent {new Date(brief.sentPackage.sentAt).toLocaleString()}</p>}
          {brief.sentPackage.emailBody && (
            <pre className="mt-2 max-h-40 overflow-auto rounded bg-gray-50 p-3 text-xs text-gray-700 whitespace-pre-wrap">
              {brief.sentPackage.emailBody}
            </pre>
          )}
        </section>
      )}

      {/* Timeline */}
      {brief.timeline.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold text-gray-700">⏱ Timeline</h3>
          <ol className="space-y-1">
            {brief.timeline.map((t, i) => (
              <li key={i} className="flex gap-3 text-sm">
                <span className="text-gray-400 w-32 shrink-0">{new Date(t.date).toLocaleDateString()}</span>
                <span>{t.event}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Matched requirements */}
      {brief.matchedRequirements.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold text-gray-700">✅ Matched Requirements</h3>
          <ul className="space-y-1">
            {brief.matchedRequirements.map((r, i) => (
              <li key={i} className="rounded bg-green-50 p-2 text-sm text-green-900">
                {r.requirement}
                {r.note && <span className="ml-2 text-xs text-green-700">({r.note})</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Gaps as talking points */}
      {brief.gapsAsTalkingPoints.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold text-gray-700">💡 Gaps → Talking Points</h3>
          <ul className="space-y-1">
            {brief.gapsAsTalkingPoints.map((g, i) => (
              <li key={i} className="rounded bg-yellow-50 p-2 text-sm text-yellow-900">
                {g.requirement}
                {g.note && <span className="ml-2 text-xs text-yellow-700">({g.note})</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Likely questions */}
      {brief.likelyQuestions.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold text-gray-700">🎯 Likely Questions</h3>
          <ul className="space-y-2">
            {brief.likelyQuestions.map((q, i) => (
              <li key={i} className="rounded border p-3 text-sm">
                <p className="font-medium">{q.question}</p>
                <p className="text-xs text-gray-500 mt-1">→ {q.mappedProjectOrFact}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Questions to ask */}
      {brief.questionsToAsk.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold text-gray-700">❓ Questions to Ask Them</h3>
          <ul className="space-y-1">
            {brief.questionsToAsk.map((q, i) => (
              <li key={i} className="text-sm text-gray-700">• {q}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Company notes */}
      {brief.companyNotes && (
        <section>
          <h3 className="mb-2 font-semibold text-gray-700">🏢 Company Notes</h3>
          <p className="text-sm text-gray-700 whitespace-pre-wrap">{brief.companyNotes}</p>
        </section>
      )}
    </div>
  );
}
