'use client';

import { useEffect, useState } from 'react';
import { Send, Search, Plus, FileText, CheckCircle2, Sparkles, UserCheck } from 'lucide-react';

type Contact = {
  id: string;
  name: string;
  email: string;
  role?: string;
  status: 'published' | 'inferred';
  source: string;
  sourceUrl?: string;
  selected: boolean;
};

type Draft = {
  id: string;
  subject: string;
  bodyText: string;
  originalNotes: string;
  diff?: string;
  status: string;
  sentAt?: string;
};

type Target = {
  id: string;
  name: string;
  websiteUrl?: string;
  storeUrl?: string;
  notes: string;
  status: string;
  contacts?: Contact[];
  drafts?: Draft[];
};

export function OutreachWorkspace() {
  const [targets, setTargets] = useState<Target[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [newTargetName, setNewTargetName] = useState('');
  const [newTargetSite, setNewTargetSite] = useState('');
  const [newTargetNotes, setNewTargetNotes] = useState('');
  const [activeNotes, setActiveNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);

  // Manual contact inputs
  const [manualName, setManualName] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualRole, setManualRole] = useState('');

  // CV state
  const [cvPdf, setCvPdf] = useState<string | null>(null);
  const [cvLoading, setCvLoading] = useState(false);

  // Polishing state
  const [polishing, setPolishing] = useState(false);
  const [activeDraft, setActiveDraft] = useState<Draft | null>(null);
  const [suggestedSubjects, setSuggestedSubjects] = useState<string[]>([]);

  // Sending state
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<any>(null);

  const selectedTarget = targets.find((t) => t.id === selectedTargetId) || null;

  async function loadTargets() {
    setLoading(true);
    try {
      const res = await fetch('/api/outreach/targets');
      if (res.ok) {
        const data = await res.json();
        const list: Target[] = Array.isArray(data) ? data : [];
        setTargets(list);
        if (list.length > 0 && !selectedTargetId) {
          const first = list[0];
          setSelectedTargetId(first.id);
          setActiveNotes(first.notes);
          const drafts = first.drafts ?? [];
          if (drafts.length > 0) {
            setActiveDraft(drafts[drafts.length - 1]);
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTargets();
  }, []);

  useEffect(() => {
    if (selectedTarget) {
      setActiveNotes(selectedTarget.notes);
      setCvPdf(null);
      setSendResult(null);
      if (selectedTarget.drafts && selectedTarget.drafts.length > 0) {
        setActiveDraft(selectedTarget.drafts[selectedTarget.drafts.length - 1]);
      } else {
        setActiveDraft(null);
      }
    }
  }, [selectedTargetId]);

  async function handleCreateTarget(e: React.FormEvent) {
    e.preventDefault();
    if (!newTargetName.trim()) return;

    const res = await fetch('/api/outreach/targets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newTargetName,
        websiteUrl: newTargetSite || undefined,
        notes: newTargetNotes,
      }),
    });

    if (res.ok) {
      setNewTargetName('');
      setNewTargetSite('');
      setNewTargetNotes('');
      await loadTargets();
    }
  }

  async function handleSaveNotes() {
    if (!selectedTargetId) return;
    setSavingNotes(true);
    try {
      await fetch(`/api/outreach/targets/${selectedTargetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: activeNotes }),
      });
      await loadTargets();
    } finally {
      setSavingNotes(false);
    }
  }

  async function handleFindContacts() {
    if (!selectedTargetId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/outreach/targets/${selectedTargetId}/find-contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        await loadTargets();
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleAddManualContact(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTargetId || !manualEmail.trim()) return;

    const res = await fetch(`/api/outreach/targets/${selectedTargetId}/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: manualName || manualEmail.split('@')[0],
        email: manualEmail,
        role: manualRole || undefined,
      }),
    });

    if (res.ok) {
      setManualName('');
      setManualEmail('');
      setManualRole('');
      await loadTargets();
    }
  }

  async function handleSelectContact(contactId: string) {
    if (!selectedTargetId) return;
    await fetch(`/api/outreach/targets/${selectedTargetId}/contacts/${contactId}/select`, {
      method: 'POST',
    });
    await loadTargets();
  }

  async function handlePolishEmail() {
    if (!selectedTargetId) return;
    setPolishing(true);
    try {
      const res = await fetch(`/api/outreach/targets/${selectedTargetId}/polish-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        const data = await res.json();
        setActiveDraft(data.draft);
        setSuggestedSubjects(data.suggestedSubjects || []);
        await loadTargets();
      }
    } finally {
      setPolishing(false);
    }
  }

  async function handleGenerateCv() {
    if (!selectedTargetId) return;
    setCvLoading(true);
    try {
      const res = await fetch(`/api/outreach/targets/${selectedTargetId}/cv`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json();
        setCvPdf(data.pdfBytes);
      }
    } finally {
      setCvLoading(false);
    }
  }

  async function handleSendOutreach() {
    if (!selectedTargetId || !activeDraft) return;
    const confirmed = window.confirm(
      'Are you sure you want to manually send this outreach email? No emails are sent automatically.',
    );
    if (!confirmed) return;

    setSending(true);
    try {
      const res = await fetch(`/api/outreach/targets/${selectedTargetId}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draftId: activeDraft.id }),
      });
      if (res.ok) {
        const data = await res.json();
        setSendResult(data);
        await loadTargets();
      }
    } finally {
      setSending(false);
    }
  }

  const contacts = selectedTarget?.contacts ?? [];

  return (
    <section className="workflow-section" id="outreach">
      <div className="section-title">
        <div>
          <div className="eyebrow">HUMAN-LED OUTREACH</div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Send size={17} /> Outreach workspace
          </h2>
        </div>
        <span className="panel-chip">Nothing sends automatically</span>
      </div>
      <p className="section-subtitle">
        Target apps you have investigated, capture your own findings, then let the agent find contacts,
        polish a faithful draft, and format a verified one-page CV. Every send stays manual.
      </p>

      <div className="outreach-grid">
        <div className="outreach-col">
          <div className="outreach-heading">
            <h3>1. Discovered targets</h3>
            <span className="panel-chip">{targets.length}</span>
          </div>

          <form onSubmit={handleCreateTarget} className="outreach-form">
            <input
              type="text"
              placeholder="App or product name"
              value={newTargetName}
              onChange={(e) => setNewTargetName(e.target.value)}
              required
              aria-label="Target name"
            />
            <input
              type="url"
              placeholder="Website or store URL"
              value={newTargetSite}
              onChange={(e) => setNewTargetSite(e.target.value)}
              aria-label="Target website"
            />
            <textarea
              placeholder="Initial findings, observations, or bugs…"
              rows={3}
              value={newTargetNotes}
              onChange={(e) => setNewTargetNotes(e.target.value)}
              aria-label="Initial findings"
            />
            <button type="submit" className="primary-button compact">
              <Plus size={14} /> Add target
            </button>
          </form>

          {loading && targets.length === 0 && <p className="panel-empty">Loading targets…</p>}

          <div className="target-list">
            {targets.map((target) => (
              <button
                key={target.id}
                type="button"
                onClick={() => setSelectedTargetId(target.id)}
                className={`target-item${selectedTargetId === target.id ? ' chosen' : ''}`}
              >
                <span>{target.name}</span>
                <span className={`panel-chip${target.status === 'SENT' ? ' green' : ''}`}>{target.status}</span>
              </button>
            ))}
            {!loading && targets.length === 0 && (
              <p className="panel-empty">No targets yet. Add the first product you want to approach.</p>
            )}
          </div>

          {selectedTarget && (
            <div className="notes-box">
              <div className="outreach-heading">
                <h3>Joshua&apos;s findings &amp; criticism</h3>
                <button
                  type="button"
                  className="secondary-button compact"
                  onClick={() => void handleSaveNotes()}
                  disabled={savingNotes}
                >
                  {savingNotes ? 'Saving…' : 'Save notes'}
                </button>
              </div>
              <textarea
                rows={6}
                value={activeNotes}
                onChange={(e) => setActiveNotes(e.target.value)}
                placeholder="Write your technical analysis, bug discoveries, and ideas for this target app here…"
                aria-label="Target findings"
              />
            </div>
          )}
        </div>

        <div className="outreach-col">
          <div className="outreach-heading">
            <h3>2. Contacts &amp; provenance</h3>
            {selectedTarget && (
              <button
                type="button"
                className="secondary-button compact"
                onClick={() => void handleFindContacts()}
                disabled={loading}
              >
                <Search size={12} /> {loading ? 'Looking…' : 'Find contacts'}
              </button>
            )}
          </div>

          {selectedTarget ? (
            <>
              <div className="contact-list">
                {contacts.length === 0 ? (
                  <p className="panel-empty">
                    No contacts discovered yet. Use Find contacts, or add one manually.
                  </p>
                ) : (
                  contacts.map((contact) => (
                    <div
                      key={contact.id}
                      onClick={() => void handleSelectContact(contact.id)}
                      className={`contact-card${contact.selected ? ' chosen' : ''}`}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          void handleSelectContact(contact.id);
                        }
                      }}
                    >
                      <div className="contact-head">
                        <strong>{contact.name}</strong>
                        <span className={`panel-chip${contact.status === 'published' ? ' green' : ' amber'}`}>
                          {contact.status === 'published' ? 'Published' : 'Inferred'}
                        </span>
                      </div>
                      <p>{contact.email}</p>
                      {contact.role && <small className="panel-meta">{contact.role}</small>}
                      <div className="contact-meta">
                        <span>Source: {contact.source}</span>
                        {contact.selected && (
                          <span className="reply-confirmed"><UserCheck size={11} /> Selected</span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleAddManualContact} className="outreach-form">
                <span className="panel-block-title">Add contact manually</span>
                <input
                  type="text"
                  placeholder="Contact name"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  aria-label="Contact name"
                />
                <input
                  type="email"
                  placeholder="Email address"
                  value={manualEmail}
                  onChange={(e) => setManualEmail(e.target.value)}
                  required
                  aria-label="Contact email"
                />
                <input
                  type="text"
                  placeholder="Role (e.g. Founder, CTO)"
                  value={manualRole}
                  onChange={(e) => setManualRole(e.target.value)}
                  aria-label="Contact role"
                />
                <button type="submit" className="secondary-button compact">
                  Save contact
                </button>
              </form>
            </>
          ) : (
            <p className="panel-empty">Select a target on the left to see its contacts.</p>
          )}
        </div>

        <div className="outreach-col">
          <div className="outreach-heading">
            <h3>3. Draft, CV &amp; manual send</h3>
            {selectedTarget && (
              <div className="panel-row-actions">
                <button
                  type="button"
                  className="secondary-button compact"
                  onClick={() => void handleGenerateCv()}
                  disabled={cvLoading}
                >
                  <FileText size={12} /> {cvLoading ? 'Generating…' : '1-page CV'}
                </button>
                <button
                  type="button"
                  className="primary-button compact"
                  onClick={() => void handlePolishEmail()}
                  disabled={polishing}
                >
                  <Sparkles size={12} /> {polishing ? 'Polishing…' : 'Polish draft'}
                </button>
              </div>
            )}
          </div>

          {cvPdf && (
            <div className="upload-note">
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={14} /> 1-page CV verified against confirmed facts
              </span>
              <a
                href={`data:application/pdf;base64,${cvPdf}`}
                download={`${selectedTarget?.name || 'outreach'}_cv.pdf`}
              >
                Download PDF
              </a>
            </div>
          )}

          {activeDraft ? (
            <div className="draft-box">
              <label className="panel-field">
                <span>Subject</span>
                <input
                  type="text"
                  value={activeDraft.subject}
                  onChange={(e) => setActiveDraft({ ...activeDraft, subject: e.target.value })}
                />
              </label>

              {suggestedSubjects.length > 0 && (
                <div>
                  <span className="panel-meta">Suggested subjects</span>
                  <div className="subject-chips">
                    {suggestedSubjects.map((subject, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => setActiveDraft({ ...activeDraft, subject })}
                        className="subject-chip"
                      >
                        {subject}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="panel-field">
                <span>Polished email body</span>
                <textarea
                  rows={6}
                  value={activeDraft.bodyText}
                  onChange={(e) => setActiveDraft({ ...activeDraft, bodyText: e.target.value })}
                />
              </label>

              {activeDraft.diff && (
                <div>
                  <span className="panel-meta">Diff vs your raw notes</span>
                  <pre className="draft-diff">{activeDraft.diff}</pre>
                </div>
              )}

              {sendResult ? (
                <div className="panel-callout info">
                  Sent to {sendResult.recipientEmail} on{' '}
                  {new Date(sendResult.sentAt).toLocaleDateString()}. A follow-up reminder was created.
                </div>
              ) : (
                <button
                  type="button"
                  className="primary-button compact"
                  onClick={() => void handleSendOutreach()}
                  disabled={sending}
                >
                  <Send size={13} /> {sending ? 'Sending…' : 'Manually send outreach'}
                </button>
              )}
            </div>
          ) : (
            <p className="panel-empty">
              Write notes on the left and choose Polish draft to prepare a human-approved outreach email.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
