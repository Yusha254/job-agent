'use client';

import { useEffect, useState } from 'react';
import { AlertOctagon, BarChart3, Play, Save, ShieldCheck, Sliders } from 'lucide-react';

type PolicyConfig = {
  topBandMin: number;
  midBandMin: number;
  lowBandMin: number;
  autoSendTopBand: boolean;
  autoSendMidBand: boolean;
  vetoWindowHours: number;
  dailySendCap: number;
  sendWindowStart: number;
  sendWindowEnd: number;
  followUpDays: number;
  maxFollowUps: number;
  killSwitch: boolean;
};

type SimulatorResult = {
  totalJobs: number;
  bands: {
    top: { count: number; action: string };
    mid: { count: number; action: string };
    low: { count: number; action: string };
    below: { count: number; action: string };
  };
  wouldAutoSend: number;
  wouldRequireApproval: number;
  wouldArchive: number;
};

type PerformanceBand = {
  band: string;
  sent: number;
  replied: number;
  interviewed: number;
  editRate: number;
  verifierIssues: number;
};

export function PolicyPanel() {
  const [policy, setPolicy] = useState<PolicyConfig | null>(null);
  const [sim, setSim] = useState<SimulatorResult | null>(null);
  const [perf, setPerf] = useState<PerformanceBand[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function load() {
    try {
      const [pRes, perfRes] = await Promise.all([
        fetch('/api/policy'),
        fetch('/api/policy/performance'),
      ]);
      if (pRes.ok) setPolicy(await pRes.json());
      if (perfRes.ok) setPerf(await perfRes.json());
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function simulate() {
    if (!policy) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/policy/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(policy),
      });
      if (res.ok) setSim(await res.json());
      else {
        const err = await res.json().catch(() => ({}));
        setMsg(err.message || 'Simulation failed');
      }
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!policy) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/policy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(policy),
      });
      if (res.ok) {
        setPolicy(await res.json());
        setMsg('Policy saved and audited.');
      } else {
        const err = await res.json().catch(() => ({}));
        setMsg(err.message || 'Save failed');
      }
    } finally {
      setBusy(false);
    }
  }

  async function toggleKillSwitch() {
    if (!policy) return;
    const next = { ...policy, killSwitch: !policy.killSwitch };
    setPolicy(next);
    setBusy(true);
    try {
      const res = await fetch('/api/policy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ killSwitch: next.killSwitch }),
      });
      if (res.ok) {
        setPolicy(await res.json());
        setMsg(next.killSwitch ? 'Kill switch ACTIVATED — sending halted.' : 'Kill switch deactivated.');
      }
    } finally {
      setBusy(false);
    }
  }

  if (!policy) return null;

  return (
    <section className="workflow-section" id="policy" style={{ marginTop: '24px' }}>
      <div className="section-title">
        <div>
          <div className="eyebrow">AUTOMATION & GUARDRAILS</div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sliders size={18} /> Policy Matrix & Simulator
          </h2>
        </div>
        <button
          className={policy.killSwitch ? 'primary-button' : 'secondary-button'}
          style={policy.killSwitch ? { background: '#b42318', borderColor: '#b42318' } : {}}
          disabled={busy}
          onClick={() => void toggleKillSwitch()}
        >
          <AlertOctagon size={15} /> {policy.killSwitch ? 'Kill Switch: ON (Resume)' : 'Kill Switch: OFF'}
        </button>
      </div>

      <p className="section-subtitle">
        Configure score bands, auto-send veto windows, and daily send caps. Simulate before saving.
      </p>

      {msg && (
        <div style={{ marginBottom: '12px', padding: '8px 12px', borderRadius: '6px', background: '#f5f7f5', border: '1px solid #d5ddd6', fontSize: '0.86rem' }}>
          {msg}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginTop: '12px' }}>
        <label style={{ display: 'grid', gap: '4px', fontSize: '0.85rem' }}>
          <span>Top band min score (≥)</span>
          <input type="number" value={policy.topBandMin} onChange={(e) => setPolicy({ ...policy, topBandMin: Number(e.target.value) })} style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #ccc' }} />
        </label>
        <label style={{ display: 'grid', gap: '4px', fontSize: '0.85rem' }}>
          <span>Mid band min score (≥)</span>
          <input type="number" value={policy.midBandMin} onChange={(e) => setPolicy({ ...policy, midBandMin: Number(e.target.value) })} style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #ccc' }} />
        </label>
        <label style={{ display: 'grid', gap: '4px', fontSize: '0.85rem' }}>
          <span>Low band min score (≥)</span>
          <input type="number" value={policy.lowBandMin} onChange={(e) => setPolicy({ ...policy, lowBandMin: Number(e.target.value) })} style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #ccc' }} />
        </label>
        <label style={{ display: 'grid', gap: '4px', fontSize: '0.85rem' }}>
          <span>Daily send cap (max 20)</span>
          <input type="number" value={policy.dailySendCap} onChange={(e) => setPolicy({ ...policy, dailySendCap: Number(e.target.value) })} style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #ccc' }} />
        </label>
        <label style={{ display: 'grid', gap: '4px', fontSize: '0.85rem' }}>
          <span>Veto window (hours)</span>
          <input type="number" value={policy.vetoWindowHours} onChange={(e) => setPolicy({ ...policy, vetoWindowHours: Number(e.target.value) })} style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #ccc' }} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', paddingTop: '18px' }}>
          <input type="checkbox" checked={policy.autoSendTopBand} onChange={(e) => setPolicy({ ...policy, autoSendTopBand: e.target.checked })} />
          <span>Auto-send Top band (after veto)</span>
        </label>
      </div>

      <div style={{ display: 'flex', gap: '8px', marginTop: '14px' }}>
        <button className="secondary-button" disabled={busy} onClick={() => void simulate()}>
          <Play size={14} /> What-if simulate
        </button>
        <button className="primary-button" disabled={busy} onClick={() => void save()}>
          <Save size={14} /> Save policy
        </button>
      </div>

      {sim && (
        <div style={{ marginTop: '14px', padding: '12px', borderRadius: '8px', background: '#f8faf8', border: '1px solid #dfe5e0', fontSize: '0.86rem' }}>
          <strong>Simulator Replay ({sim.totalJobs} scored jobs)</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginTop: '8px' }}>
            <div><strong>Top:</strong> {sim.bands.top.count} ({sim.bands.top.action})</div>
            <div><strong>Mid:</strong> {sim.bands.mid.count} ({sim.bands.mid.action})</div>
            <div><strong>Low:</strong> {sim.bands.low.count} ({sim.bands.low.action})</div>
            <div><strong>Below:</strong> {sim.bands.below.count} ({sim.bands.below.action})</div>
          </div>
          <div style={{ marginTop: '6px', color: '#555' }}>
            Auto-send: {sim.wouldAutoSend} · Require approval: {sim.wouldRequireApproval} · Archive: {sim.wouldArchive}
          </div>
        </div>
      )}

      {perf.length > 0 && (
        <div style={{ marginTop: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px' }}>
            <BarChart3 size={15} /> Band Performance
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', fontSize: '0.82rem' }}>
            {perf.map((b) => (
              <div key={b.band} style={{ padding: '8px', borderRadius: '6px', border: '1px solid #eee', background: '#fff' }}>
                <strong style={{ textTransform: 'uppercase' }}>{b.band}</strong>
                <div>Sent: {b.sent}</div>
                <div>Verifier issues: {b.verifierIssues}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ marginTop: '10px', fontSize: '0.78rem', color: '#666', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <ShieldCheck size={13} /> Hard invariants: Verifier pass + content hash match required; outreach never auto-sent; forms/tests always hand-off.
      </div>
    </section>
  );
}
