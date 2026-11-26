'use client';

import { FormEvent, useState } from 'react';
import { Upload, Link2, FileText, Sparkles, X, LoaderCircle } from 'lucide-react';

interface Props {
  onClose: () => void;
  onSuccess: (jobId: string) => void;
}

export function QuickCaptureModal({ onClose, onSuccess }: Props) {
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [autoProcess, setAutoProcess] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim() && !text.trim() && !file) {
      setError('Please provide a URL, paste posting text, or upload a document/screenshot.');
      return;
    }

    setBusy(true);
    setError('');

    try {
      const form = new FormData();
      if (url.trim()) form.append('url', url.trim());
      if (text.trim()) form.append('text', text.trim());
      if (file) form.append('file', file);
      form.append('autoProcess', String(autoProcess));

      const res = await fetch('/api/discovery/quick-capture', {
        method: 'POST',
        body: form,
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `Capture failed (${res.status})`);
      }

      const job = await res.json();
      onSuccess(job.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quick capture failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '16px',
      }}
    >
      <div
        style={{
          background: 'var(--panel-bg, #ffffff)',
          border: '1px solid var(--border-color, #e5e7eb)',
          borderRadius: '12px',
          width: '100%',
          maxWidth: '540px',
          padding: '24px',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div>
            <span style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#3b82f6', fontWeight: 600 }}>
              PRIORITY LANE CAPTURE
            </span>
            <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '2px 0 0' }}>Quick Capture</h2>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>

        <p style={{ fontSize: '13px', color: '#6b7280', marginBottom: '16px' }}>
          Paste a link, text, or drop a screenshot or PDF. The interactive lane scores it with top priority.
        </p>

        {error && (
          <div style={{ padding: '8px 12px', background: '#fee2e2', color: '#b91c1c', borderRadius: '6px', fontSize: '12px', marginBottom: '12px' }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
              <Link2 size={14} /> Job Posting URL
            </label>
            <input
              type="url"
              placeholder="https://company.com/careers/role or Greenhouse/Lever link..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="text-input"
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
              <FileText size={14} /> Posting Text
            </label>
            <textarea
              placeholder="Or paste full job description here..."
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="text-input"
              style={{ width: '100%', resize: 'vertical' }}
            />
          </div>

          <div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
              <Upload size={14} /> Upload Screenshot or Document (PDF, DOCX, PNG, JPG)
            </label>
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md,.rtf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              style={{ fontSize: '12px' }}
            />
            {file && <span style={{ fontSize: '11px', color: '#10b981', display: 'block', marginTop: '2px' }}>Selected: {file.name}</span>}
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer', marginTop: '4px' }}>
            <input
              type="checkbox"
              checked={autoProcess}
              onChange={(e) => setAutoProcess(e.target.checked)}
            />
            <span>Auto-score immediately on interactive priority lane</span>
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
            <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="submit"
              className="primary-button"
              disabled={busy}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              {busy ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
              {busy ? 'Processing...' : 'Capture & Score'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
