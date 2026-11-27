'use client';

import { useEffect, useState } from 'react';
import { Check, Clock, MailCheck, Send, XCircle } from 'lucide-react';

type OutboxItem = {
  id: string;
  jobId: string;
  recipientEmail: string;
  subject: string;
  status: string;
  scheduledFor?: string;
  sentAt?: string;
  failureReason?: string;
};

type FollowUpItem = {
  id: string;
  jobId: string;
  status: string;
  draftText: string;
};

export function OutboxPanel() {
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpItem[]>([]);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const [oRes, fRes] = await Promise.all([
        fetch('/api/outbox'),
        fetch('/api/outbox/followups'),
      ]);
      if (oRes.ok) setItems(await oRes.json());
      if (fRes.ok) setFollowUps(await fRes.json());
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function act(url: string) {
    setBusy(true);
    try {
      await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="workflow-section" id="outbox" style={{ marginTop: '24px' }}>
      <div className="section-title">
        <div>
          <div className="eyebrow">DELIVERY & VETO QUEUE</div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Send size={18} /> Outbox ({items.length})
          </h2>
        </div>
      </div>
      <p className="section-subtitle">
        Approved email applications appear here. Messages in a veto window can be cancelled before sending.
      </p>

      {items.length === 0 ? (
        <div style={{ fontSize: '0.86rem', color: '#666', padding: '12px 0' }}>
          No outbox messages queued yet.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '8px', marginTop: '10px' }}>
          {items.map((item) => (
            <div
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #e2e6e3',
                background: '#fff',
                gap: '10px',
              }}
            >
              <div style={{ fontSize: '0.86rem' }}>
                <div>
                  <strong>{item.subject}</strong> <span style={{ color: '#666' }}>→ {item.recipientEmail}</span>
                </div>
                <div style={{ fontSize: '0.78rem', color: '#555', marginTop: '2px' }}>
                  Status: <strong>{item.status}</strong>
                  {item.scheduledFor && item.status === 'APPROVED' && (
                    <> · <Clock size={11} style={{ display: 'inline' }} /> Scheduled {new Date(item.scheduledFor).toLocaleString()}</>
                  )}
                  {item.failureReason && <> · {item.failureReason}</>}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                {item.status === 'PENDING_APPROVAL' && (
                  <button className="fact-status proposed" disabled={busy} onClick={() => void act(`/api/outbox/${item.id}/approve`)}>
                    <Check size={13} /> Approve send
                  </button>
                )}
                {['PENDING_APPROVAL', 'APPROVED'].includes(item.status) && (
                  <button className="fact-icon-action reject" disabled={busy} onClick={() => void act(`/api/outbox/${item.id}/cancel`)} title="Cancel / Veto">
                    <XCircle size={15} />
                  </button>
                )}
                {item.status === 'SENT' && <MailCheck size={16} color="#2b6a44" />}
              </div>
            </div>
          ))}
        </div>
      )}

      {followUps.length > 0 && (
        <div style={{ marginTop: '16px' }}>
          <strong style={{ fontSize: '0.88rem' }}>Follow-up Drafts ({followUps.length})</strong>
          <div style={{ display: 'grid', gap: '8px', marginTop: '6px' }}>
            {followUps.map((f) => (
              <div key={f.id} style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #eee', background: '#fafafa', fontSize: '0.84rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{f.draftText.slice(0, 120)}... ({f.status})</span>
                {f.status === 'PENDING' && (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button className="fact-status proposed" disabled={busy} onClick={() => void act(`/api/outbox/followup/${f.id}/approve`)}>Approve</button>
                    <button className="fact-icon-action reject" disabled={busy} onClick={() => void act(`/api/outbox/followup/${f.id}/cancel`)}><XCircle size={14} /></button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
