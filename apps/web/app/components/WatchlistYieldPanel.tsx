'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Globe, Plus, Trash2, RefreshCw, BarChart3, CheckCircle2, XCircle } from 'lucide-react';

interface WatchlistEntry {
  id: string;
  name: string;
  url: string;
  atsType?: string;
  active: boolean;
  lastCheckedAt?: string;
}

interface SourceYield {
  id: string;
  source: string;
  candidatesFound: number;
  kept: number;
  applied: number;
  replied: number;
}

export function WatchlistYieldPanel() {
  const [entries, setEntries] = useState<WatchlistEntry[]>([]);
  const [yieldStats, setYieldStats] = useState<SourceYield[]>([]);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [scanning, setScanning] = useState(false);
  const [adding, setAdding] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  async function loadData() {
    try {
      const [wRes, yRes] = await Promise.all([
        fetch('/api/discovery/watchlist'),
        fetch('/api/discovery/yield'),
      ]);
      if (wRes.ok) setEntries(await wRes.json());
      if (yRes.ok) setYieldStats(await yRes.json());
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function addEntry(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !url.trim()) return;
    setAdding(true);
    try {
      const res = await fetch('/api/discovery/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), url: url.trim() }),
      });
      if (res.ok) {
        setName('');
        setUrl('');
        setShowAdd(false);
        await loadData();
      }
    } finally {
      setAdding(false);
    }
  }

  async function deleteEntry(id: string) {
    try {
      await fetch(`/api/discovery/watchlist/${id}`, { method: 'DELETE' });
      setEntries((prev) => prev.filter((item) => item.id !== id));
    } catch {
      // ignore
    }
  }

  async function toggleActive(id: string, active: boolean) {
    try {
      await fetch(`/api/discovery/watchlist/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !active }),
      });
      setEntries((prev) => prev.map((item) => (item.id === id ? { ...item, active: !active } : item)));
    } catch {
      // ignore
    }
  }

  async function triggerScan() {
    setScanning(true);
    try {
      await fetch('/api/discovery/watchlist/scan', { method: 'POST' });
      await loadData();
    } finally {
      setScanning(false);
    }
  }

  return (
    <section className="workflow-section" style={{ marginTop: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
        <div>
          <div className="eyebrow">DISCOVERY & WATCHLIST</div>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '2px 0 0' }}>Company Watchlist & Source Yield</h2>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className="secondary-button"
            onClick={triggerScan}
            disabled={scanning}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <RefreshCw size={14} className={scanning ? 'spin' : ''} />
            {scanning ? 'Scanning...' : 'Scan Watchlist'}
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => setShowAdd((v) => !v)}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Plus size={14} /> Add Company
          </button>
        </div>
      </div>

      {showAdd && (
        <form onSubmit={addEntry} style={{ display: 'flex', gap: '8px', marginBottom: '16px', background: '#f9fafb', padding: '12px', borderRadius: '8px' }}>
          <input
            type="text"
            placeholder="Company Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="text-input"
            style={{ flex: 1 }}
          />
          <input
            type="url"
            placeholder="Careers Page or Greenhouse/Lever/Ashby URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="text-input"
            style={{ flex: 2 }}
          />
          <button type="submit" className="primary-button" disabled={adding}>
            {adding ? 'Saving...' : 'Save'}
          </button>
        </form>
      )}

      {/* Watchlist Table */}
      <div style={{ marginBottom: '20px' }}>
        <h3 style={{ fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '8px' }}>Watched Career Pages</h3>
        {entries.length === 0 ? (
          <p style={{ fontSize: '12px', color: '#6b7280' }}>No companies on watchlist. Add career pages to automatically scan ATS endpoints and diff page changes.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {entries.map((item) => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 12px',
                  background: '#f9fafb',
                  borderRadius: '6px',
                  border: '1px solid #e5e7eb',
                }}
              >
                <div>
                  <span style={{ fontWeight: 600, fontSize: '13px', marginRight: '8px' }}>{item.name}</span>
                  <span style={{ fontSize: '11px', color: '#6b7280' }}>({item.atsType || 'generic'})</span>
                  <a href={item.url} target="_blank" rel="noreferrer" style={{ fontSize: '11px', color: '#3b82f6', marginLeft: '10px' }}>
                    {item.url}
                  </a>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => toggleActive(item.id, item.active)}
                    style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '4px', border: '1px solid #d1d5db', cursor: 'pointer', background: item.active ? '#dcfce7' : '#f3f4f6' }}
                  >
                    {item.active ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteEntry(item.id)}
                    style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '4px' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Yield Breakdown */}
      <div>
        <h3 style={{ fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '8px' }}>Discovery Source Yield</h3>
        {yieldStats.length === 0 ? (
          <p style={{ fontSize: '12px', color: '#6b7280' }}>No yield data recorded yet.</p>
        ) : (
          <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #e5e7eb', color: '#6b7280' }}>
                <th style={{ padding: '6px' }}>Source</th>
                <th style={{ padding: '6px' }}>Candidates Found</th>
                <th style={{ padding: '6px' }}>Kept (Passed Prefilter)</th>
                <th style={{ padding: '6px' }}>Applied</th>
                <th style={{ padding: '6px' }}>Replied</th>
              </tr>
            </thead>
            <tbody>
              {yieldStats.map((stat) => (
                <tr key={stat.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                  <td style={{ padding: '6px', fontWeight: 600 }}>{stat.source}</td>
                  <td style={{ padding: '6px' }}>{stat.candidatesFound}</td>
                  <td style={{ padding: '6px', color: '#10b981' }}>{stat.kept}</td>
                  <td style={{ padding: '6px' }}>{stat.applied}</td>
                  <td style={{ padding: '6px' }}>{stat.replied}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
