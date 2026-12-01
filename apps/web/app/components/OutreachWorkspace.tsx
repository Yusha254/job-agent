'use client';

import { useEffect, useState } from 'react';
import { Send, Search, Plus, FileText, CheckCircle2, AlertCircle, Sparkles, UserCheck } from 'lucide-react';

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
    const confirm = window.confirm(
      'Are you sure you want to manually send this outreach email? No emails are sent automatically.',
    );
    if (!confirm) return;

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

  return (
    <div className="rounded-xl border bg-white p-5 shadow-sm space-y-6">
      <div className="flex items-center justify-between border-b pb-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Outreach Workspace (Human-Led)</h2>
          <p className="text-xs text-gray-500">
            Target discovered apps, investigate product and write findings yourself. The agent searches contacts,
            polishes drafts with strict fidelity, and formats a verified 1-page CV. Nothing sends without your action.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Left Column: Targets & Notes */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-gray-700">1. Discovered Targets</h3>

          <form onSubmit={handleCreateTarget} className="space-y-2 rounded border bg-gray-50 p-3 text-xs">
            <input
              type="text"
              placeholder="App / Product Name"
              className="w-full rounded border px-2 py-1"
              value={newTargetName}
              onChange={(e) => setNewTargetName(e.target.value)}
              required
            />
            <input
              type="url"
              placeholder="Website or Store URL"
              className="w-full rounded border px-2 py-1"
              value={newTargetSite}
              onChange={(e) => setNewTargetSite(e.target.value)}
            />
            <textarea
              placeholder="Initial findings, observations, or bugs..."
              rows={2}
              className="w-full rounded border px-2 py-1"
              value={newTargetNotes}
              onChange={(e) => setNewTargetNotes(e.target.value)}
            />
            <button
              type="submit"
              className="flex items-center justify-center gap-1 w-full rounded bg-blue-600 py-1 text-white hover:bg-blue-700 font-medium"
            >
              <Plus size={14} /> Add Target
            </button>
          </form>

          <div className="space-y-1">
            {targets.map((t) => (
              <button
                key={t.id}
                onClick={() => setSelectedTargetId(t.id)}
                className={`w-full text-left p-2 rounded text-xs flex justify-between items-center ${selectedTargetId === t.id ? 'bg-blue-50 border border-blue-200 font-medium' : 'hover:bg-gray-50 border border-transparent'
                  }`}
              >
                <span className="truncate">{t.name}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] ${t.status === 'SENT' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'
                    }`}
                >
                  {t.status}
                </span>
              </button>
            ))}
          </div>

          {selectedTarget && (
            <div className="space-y-2 pt-2 border-t">
              <div className="flex justify-between items-center">
                <span className="text-xs font-semibold text-gray-700">Joshua's Findings & Criticism:</span>
                <button
                  onClick={handleSaveNotes}
                  disabled={savingNotes}
                  className="text-xs text-blue-600 hover:underline"
                >
                  {savingNotes ? 'Saving...' : 'Save Notes'}
                </button>
              </div>
              <textarea
                rows={6}
                className="w-full text-xs rounded border p-2 focus:ring focus:outline-none"
                value={activeNotes}
                onChange={(e) => setActiveNotes(e.target.value)}
                placeholder="Write your technical analysis, bug discoveries, and ideas for the target app here..."
              />
            </div>
          )}
        </div>

        {/* Middle Column: Contact Finder */}
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-semibold text-gray-700">2. Contacts & Provenance</h3>
            {selectedTarget && (
              <button
                onClick={handleFindContacts}
                disabled={loading}
                className="flex items-center gap-1 rounded bg-gray-100 px-2 py-1 text-xs text-gray-700 hover:bg-gray-200"
              >
                <Search size={12} /> Find Contacts
              </button>
            )}
          </div>

          {selectedTarget ? (
            <div className="space-y-3">
              <div className="space-y-2">
                {(selectedTarget.contacts ?? []).length === 0 ? (
                  <p className="text-xs text-gray-400">No contacts discovered yet. Click Find Contacts or add manually.</p>
                ) : (
                  (selectedTarget.contacts ?? []).map((c) => (
                    <div
                      key={c.id}
                      onClick={() => handleSelectContact(c.id)}
                      className={`cursor-pointer rounded border p-2 text-xs space-y-1 transition ${c.selected ? 'border-blue-500 bg-blue-50/50' : 'hover:border-gray-300'
                        }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-gray-800">{c.name}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${c.status === 'published'
                              ? 'bg-green-100 text-green-800'
                              : 'bg-amber-100 text-amber-800'
                            }`}
                        >
                          {c.status === 'published' ? 'Published' : 'Inferred (Guess)'}
                        </span>
                      </div>
                      <p className="text-gray-600">{c.email}</p>
                      {c.role && <p className="text-gray-500 text-[11px]">{c.role}</p>}
                      <div className="flex justify-between items-center text-[10px] text-gray-400">
                        <span>Source: {c.source}</span>
                        {c.selected && <span className="text-blue-600 font-semibold flex items-center gap-0.5"><UserCheck size={12} /> Selected</span>}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Manual Contact Form */}
              <form onSubmit={handleAddManualContact} className="space-y-1 rounded border bg-gray-50 p-2 text-xs">
                <span className="text-[11px] font-medium text-gray-600">Add Contact Manually:</span>
                <input
                  type="text"
                  placeholder="Contact Name"
                  className="w-full rounded border px-2 py-1 text-xs"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                />
                <input
                  type="email"
                  placeholder="Email Address"
                  className="w-full rounded border px-2 py-1 text-xs"
                  value={manualEmail}
                  onChange={(e) => setManualEmail(e.target.value)}
                  required
                />
                <input
                  type="text"
                  placeholder="Role (e.g. Founder, CTO)"
                  className="w-full rounded border px-2 py-1 text-xs"
                  value={manualRole}
                  onChange={(e) => setManualRole(e.target.value)}
                />
                <button
                  type="submit"
                  className="w-full rounded bg-gray-200 py-1 text-xs text-gray-700 hover:bg-gray-300"
                >
                  Save Contact
                </button>
              </form>
            </div>
          ) : (
            <p className="text-xs text-gray-400">Select a target on the left to see contacts.</p>
          )}
        </div>

        {/* Right Column: Email Polish, CV, Send */}
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-semibold text-gray-700">3. Draft, CV & Manual Send</h3>
            {selectedTarget && (
              <div className="flex gap-2">
                <button
                  onClick={handleGenerateCv}
                  disabled={cvLoading}
                  className="flex items-center gap-1 rounded bg-gray-100 px-2 py-1 text-xs text-gray-700 hover:bg-gray-200"
                >
                  <FileText size={12} /> {cvLoading ? 'Generating...' : '1-Page CV'}
                </button>
                <button
                  onClick={handlePolishEmail}
                  disabled={polishing}
                  className="flex items-center gap-1 rounded bg-blue-600 px-2 py-1 text-xs text-white hover:bg-blue-700"
                >
                  <Sparkles size={12} /> {polishing ? 'Polishing...' : 'Polish Draft'}
                </button>
              </div>
            )}
          </div>

          {cvPdf && (
            <div className="rounded border bg-green-50 p-2 text-xs flex justify-between items-center text-green-800">
              <span className="flex items-center gap-1">
                <CheckCircle2 size={14} /> 1-Page CV verified against confirmed facts
              </span>
              <a
                href={`data:application/pdf;base64,${cvPdf}`}
                download={`${selectedTarget?.name || 'outreach'}_cv.pdf`}
                className="underline font-semibold"
              >
                Download PDF
              </a>
            </div>
          )}

          {activeDraft ? (
            <div className="space-y-3 rounded border p-3 text-xs bg-gray-50/50">
              <div>
                <span className="font-semibold text-gray-700">Subject:</span>
                <input
                  type="text"
                  className="w-full rounded border px-2 py-1 text-xs font-medium"
                  value={activeDraft.subject}
                  onChange={(e) => setActiveDraft({ ...activeDraft, subject: e.target.value })}
                />
              </div>

              {suggestedSubjects.length > 0 && (
                <div className="space-y-1">
                  <span className="text-[10px] text-gray-500">Suggested Subjects:</span>
                  <div className="flex flex-wrap gap-1">
                    {suggestedSubjects.map((s, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setActiveDraft({ ...activeDraft, subject: s })}
                        className="rounded border bg-white px-2 py-0.5 text-[10px] text-gray-600 hover:bg-gray-100"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <span className="font-semibold text-gray-700">Polished Email Body:</span>
                <textarea
                  rows={6}
                  className="w-full rounded border p-2 text-xs"
                  value={activeDraft.bodyText}
                  onChange={(e) => setActiveDraft({ ...activeDraft, bodyText: e.target.value })}
                />
              </div>

              {activeDraft.diff && (
                <div>
                  <span className="font-semibold text-gray-700">Diff vs Your Raw Notes:</span>
                  <pre className="max-h-28 overflow-auto rounded bg-white border p-2 text-[10px] text-gray-600 whitespace-pre-wrap">
                    {activeDraft.diff}
                  </pre>
                </div>
              )}

              {sendResult ? (
                <div className="rounded bg-green-100 p-2 text-green-900 text-xs">
                  ✓ Sent to {sendResult.recipientEmail} on {new Date(sendResult.sentAt).toLocaleDateString()}. Follow-up reminder created.
                </div>
              ) : (
                <button
                  onClick={handleSendOutreach}
                  disabled={sending}
                  className="flex items-center justify-center gap-1.5 w-full rounded bg-emerald-600 py-1.5 text-xs text-white hover:bg-emerald-700 font-medium"
                >
                  <Send size={13} /> {sending ? 'Sending...' : 'Manually Send Outreach'}
                </button>
              )}
            </div>
          ) : (
            <p className="text-xs text-gray-400">
              Write notes on the left and click "Polish Draft" to prepare a human-approved outreach email.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
