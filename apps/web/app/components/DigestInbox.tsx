'use client';

import { Check, Edit3, X, ArrowRight, Clock, Star } from 'lucide-react';

interface Job {
  id: string;
  createdAt: string;
  sourceUrl: string;
  applyUrl: string;
  status: string;
  posting: string;
  extraction?: any;
  score?: any;
  draft?: any;
  filterReason?: string;
}

interface Props {
  jobs: Job[];
  onSelect: (id: string) => void;
  onApprove: (id: string) => void;
  onSkip: (id: string) => void;
}

export function DigestInbox({ jobs, onSelect, onApprove, onSkip }: Props) {
  // Filter for jobs ready for human review: SCORED, AWAITING_APPROVAL, or DRAFTED
  const readyPackages = jobs
    .filter((j) => ['SCORED', 'AWAITING_APPROVAL', 'DRAFTED'].includes(j.status))
    .sort((a, b) => (b.score?.score_max || 0) - (a.score?.score_max || 0));

  if (readyPackages.length === 0) {
    return null;
  }

  return (
    <section className="workflow-section" id="digest" style={{ marginBottom: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
        <div>
          <div className="eyebrow">READY FOR REVIEW</div>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '2px 0 0' }}>Daily Digest Inbox ({readyPackages.length})</h2>
        </div>
        <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>Review, edit, or approve ready packages</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '12px' }}>
        {readyPackages.map((job) => {
          const role = job.extraction?.role || job.posting.split('\n')[0]?.slice(0, 40) || 'Software Role';
          const company = job.extraction?.company || 'Company';
          const scoreMin = job.score?.score_min ?? 0;
          const scoreMax = job.score?.score_max ?? 0;
          const deadline = job.extraction?.deadline;

          return (
            <div
              key={job.id}
              style={{
                background: '#ffffff',
                border: '1px solid #e5e7eb',
                borderRadius: '8px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 1px 3px 0 rgba(0, 0, 0, 0.05)',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '6px' }}>
                  <div>
                    <h3 style={{ fontSize: '14px', fontWeight: 700, margin: '0 0 2px' }}>{role}</h3>
                    <span style={{ fontSize: '12px', color: '#4b5563', fontWeight: 500 }}>{company}</span>
                  </div>
                  <span
                    style={{
                      background: '#eff6ff',
                      color: '#1d4ed8',
                      fontWeight: 700,
                      fontSize: '11px',
                      padding: '2px 8px',
                      borderRadius: '9999px',
                    }}
                  >
                    {scoreMin}-{scoreMax}
                  </span>
                </div>

                {job.score?.digest_summary && (
                  <p style={{ fontSize: '11.5px', color: '#6b7280', margin: '6px 0', lineClamp: 2 }}>
                    {job.score.digest_summary}
                  </p>
                )}

                {deadline && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#b45309', margin: '4px 0' }}>
                    <Clock size={12} />
                    <span>Due: {new Date(deadline).toLocaleDateString('en-GB')}</span>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #f3f4f6' }}>
                <button
                  type="button"
                  onClick={() => onSelect(job.id)}
                  style={{
                    fontSize: '11.5px',
                    color: '#2563eb',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontWeight: 600,
                  }}
                >
                  View Details <ArrowRight size={12} />
                </button>

                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() => onSkip(job.id)}
                    title="Skip"
                    style={{ padding: '4px 8px', fontSize: '11px', background: '#f3f4f6', border: '1px solid #d1d5db', borderRadius: '4px', cursor: 'pointer' }}
                  >
                    Skip
                  </button>
                  {job.status === 'AWAITING_APPROVAL' && (
                    <button
                      type="button"
                      onClick={() => onApprove(job.id)}
                      title="Approve"
                      style={{ padding: '4px 8px', fontSize: '11px', background: '#10b981', color: '#ffffff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 600 }}
                    >
                      Approve
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
