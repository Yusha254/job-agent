'use client';

import { FormEvent, useEffect, useState } from 'react';
import { AlertTriangle, Check, CheckCheck, Clock, Sparkles, X } from 'lucide-react';

type StaleFact = {
  id: string;
  text: string;
  section: string;
  lastReviewedAt?: string;
};

type VoiceNote = {
  id: string;
  category: string;
  rule: string;
  status: 'proposed' | 'confirmed' | 'rejected';
};

type GapEntry = {
  requirement: string;
  kind: string;
  gapCount: number;
  unknownCount: number;
  totalBlockedJobs: number;
};

type Props = {
  proposedIds: string[];
  onBatchApprove: (ids: string[]) => Promise<void> | void;
  onRefresh: () => void;
};

export function ProfileEngineExtras({ proposedIds, onBatchApprove, onRefresh }: Props) {
  const [staleFacts, setStaleFacts] = useState<StaleFact[]>([]);
  const [voiceNotes, setVoiceNotes] = useState<VoiceNote[]>([]);
  const [gaps, setGaps] = useState<GapEntry[]>([]);
  const [newRule, setNewRule] = useState('');
  const [newCategory, setNewCategory] = useState('tone');
  const [busy, setBusy] = useState(false);

  async function loadExtras() {
    try {
      const [staleRes, voiceRes, gapsRes] = await Promise.all([
        fetch('/api/profile/stale'),
        fetch('/api/profile/voice'),
        fetch('/api/profile/gaps'),
      ]);
      if (staleRes.ok) setStaleFacts(await staleRes.json());
      if (voiceRes.ok) setVoiceNotes(await voiceRes.json());
      if (gapsRes.ok) setGaps(await gapsRes.json());
    } catch {
      // Ignore transient network errors
    }
  }

  useEffect(() => {
    void loadExtras();
  }, [proposedIds.length]);

  async function confirmAllStale() {
    if (!staleFacts.length) return;
    setBusy(true);
    try {
      await fetch('/api/profile/still-true', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: staleFacts.map((f) => f.id) }),
      });
      await loadExtras();
      onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function addVoiceRule(e: FormEvent) {
    e.preventDefault();
    if (!newRule.trim()) return;
    setBusy(true);
    try {
      await fetch('/api/profile/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: newCategory, rule: newRule, status: 'confirmed' }),
      });
      setNewRule('');
      await loadExtras();
    } finally {
      setBusy(false);
    }
  }

  async function setVoiceStatus(id: string, status: 'confirmed' | 'rejected') {
    setBusy(true);
    try {
      await fetch(`/api/profile/voice/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      await loadExtras();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: '16px', marginTop: '16px' }}>
      {proposedIds.length > 1 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderRadius: '10px',
            background: '#f5f7f5',
            border: '1px solid #d9e2dc',
          }}
        >
          <span style={{ fontSize: '0.9rem' }}>
            <strong>{proposedIds.length}</strong> proposed facts waiting for review.
          </span>
          <button
            className="primary-button"
            disabled={busy}
            onClick={() => void onBatchApprove(proposedIds)}
          >
            <CheckCheck size={15} /> Approve all ({proposedIds.length})
          </button>
        </div>
      )}

      {staleFacts.length > 0 && (
        <section className="workflow-section" style={{ padding: '16px' }}>
          <div className="section-title">
            <div>
              <div className="eyebrow">STALENESS CHECK</div>
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Clock size={16} /> Still true? ({staleFacts.length})
              </h3>
            </div>
            <button className="secondary-button" disabled={busy} onClick={() => void confirmAllStale()}>
              <Check size={14} /> Confirm all still true
            </button>
          </div>
          <div style={{ display: 'grid', gap: '6px', marginTop: '8px' }}>
            {staleFacts.slice(0, 5).map((f) => (
              <div key={f.id} style={{ fontSize: '0.86rem', color: '#444' }}>
                <strong>{f.section}:</strong> {f.text}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="workflow-section" style={{ padding: '16px' }}>
        <div className="section-title">
          <div>
            <div className="eyebrow">STYLE & TONE</div>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Sparkles size={16} /> Voice Profile
            </h3>
          </div>
        </div>
        <p className="section-subtitle">
          Approved style rules guide cover letters and emails. Edits you make to drafts propose new rules here.
        </p>
        <form onSubmit={addVoiceRule} style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #ccc' }}
          >
            <option value="tone">Tone</option>
            <option value="sentence_length">Sentence length</option>
            <option value="phrase_avoid">Phrase to avoid</option>
            <option value="structure">Structure</option>
          </select>
          <input
            value={newRule}
            onChange={(e) => setNewRule(e.target.value)}
            placeholder="e.g. Keep sentences under 18 words; avoid filler"
            style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid #ccc' }}
          />
          <button className="secondary-button" disabled={busy}>
            Add rule
          </button>
        </form>
        {voiceNotes.filter((v) => v.status !== 'rejected').length > 0 && (
          <div style={{ display: 'grid', gap: '6px', marginTop: '10px' }}>
            {voiceNotes
              .filter((v) => v.status !== 'rejected')
              .map((note) => (
                <div
                  key={note.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    background: note.status === 'confirmed' ? '#f6faf7' : '#fffaf0',
                    border: '1px solid #e3e6e3',
                    borderRadius: '6px',
                    fontSize: '0.86rem',
                  }}
                >
                  <span>
                    <strong style={{ textTransform: 'uppercase', fontSize: '0.75rem', marginRight: '6px' }}>
                      {note.category}
                    </strong>
                    {note.rule}
                  </span>
                  {note.status === 'proposed' ? (
                    <span style={{ display: 'flex', gap: '6px' }}>
                      <button
                        className="fact-status proposed"
                        disabled={busy}
                        onClick={() => void setVoiceStatus(note.id, 'confirmed')}
                      >
                        <Check size={13} /> Approve
                      </button>
                      <button
                        className="fact-icon-action reject"
                        disabled={busy}
                        onClick={() => void setVoiceStatus(note.id, 'rejected')}
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.75rem', color: '#2b6a44' }}>Active</span>
                  )}
                </div>
              ))}
          </div>
        )}
      </section>

      {gaps.length > 0 && (
        <section className="workflow-section" style={{ padding: '16px' }}>
          <div className="section-title">
            <div>
              <div className="eyebrow">BLOCKING SKILLS</div>
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <AlertTriangle size={16} /> Profile Gap Report
              </h3>
            </div>
          </div>
          <p className="section-subtitle">
            Skills or qualifications marked GAP or UNKNOWN across your scored roles, ranked by impact.
          </p>
          <div style={{ display: 'grid', gap: '6px', marginTop: '8px' }}>
            {gaps.slice(0, 6).map((g, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  borderBottom: '1px solid #eee',
                  fontSize: '0.86rem',
                }}
              >
                <span>{g.requirement}</span>
                <span style={{ color: '#666' }}>
                  {g.totalBlockedJobs} role{g.totalBlockedJobs === 1 ? '' : 's'} ({g.gapCount} gap · {g.unknownCount} unknown)
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
