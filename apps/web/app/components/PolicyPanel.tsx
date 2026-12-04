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
  replyRate: number;
  interviewed: number;
  interviewRate: number;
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
        await load();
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
        await load();
        setMsg(next.killSwitch ? 'Kill switch activated — sending halted.' : 'Kill switch deactivated.');
      }
    } finally {
      setBusy(false);
    }
  }

  if (!policy) return null;

  return (
    <section className="workflow-section" id="policy">
      <div className="section-title">
        <div>
          <div className="eyebrow">AUTOMATION &amp; GUARDRAILS</div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sliders size={17} /> Policy matrix &amp; simulator
          </h2>
        </div>
        <button
          className={policy.killSwitch ? 'danger-button' : 'secondary-button'}
          disabled={busy}
          onClick={() => void toggleKillSwitch()}
        >
          <AlertOctagon size={15} />
          {policy.killSwitch ? 'Resume sending' : 'Kill switch'}
        </button>
      </div>

      <p className="section-subtitle">
        Configure score bands, auto-send veto windows, and daily send caps. Simulate before saving.
      </p>

      {msg && (
        <div className={`panel-callout${policy.killSwitch ? ' critical' : ' info'}`} role="status">
          {msg}
        </div>
      )}

      {policy.killSwitch && (
        <div className="panel-callout critical" style={{ marginTop: 10 }}>
          <div className="panel-callout-title">Sending is paused</div>
          All outbound mail is halted until you resume. Drafts and reviews still work.
        </div>
      )}

      <div className="panel-grid" style={{ marginTop: 14 }}>
        <label className="panel-field">
          <span>Top band minimum (≥)</span>
          <input
            type="number"
            value={policy.topBandMin}
            onChange={(e) => setPolicy({ ...policy, topBandMin: Number(e.target.value) })}
          />
        </label>
        <label className="panel-field">
          <span>Mid band minimum (≥)</span>
          <input
            type="number"
            value={policy.midBandMin}
            onChange={(e) => setPolicy({ ...policy, midBandMin: Number(e.target.value) })}
          />
        </label>
        <label className="panel-field">
          <span>Low band minimum (≥)</span>
          <input
            type="number"
            value={policy.lowBandMin}
            onChange={(e) => setPolicy({ ...policy, lowBandMin: Number(e.target.value) })}
          />
        </label>
        <label className="panel-field">
          <span>Daily send cap (max 20)</span>
          <input
            type="number"
            value={policy.dailySendCap}
            onChange={(e) => setPolicy({ ...policy, dailySendCap: Number(e.target.value) })}
          />
        </label>
        <label className="panel-field">
          <span>Veto window (hours)</span>
          <input
            type="number"
            value={policy.vetoWindowHours}
            onChange={(e) => setPolicy({ ...policy, vetoWindowHours: Number(e.target.value) })}
          />
        </label>
        <label className="panel-field checkbox">
          <input
            type="checkbox"
            checked={policy.autoSendTopBand}
            onChange={(e) => setPolicy({ ...policy, autoSendTopBand: e.target.checked })}
          />
          <span>Auto-send top band after veto</span>
        </label>
        <label className="panel-field checkbox">
          <input
            type="checkbox"
            checked={policy.autoSendMidBand}
            onChange={(e) => setPolicy({ ...policy, autoSendMidBand: e.target.checked })}
          />
          <span>Auto-send mid band after veto</span>
        </label>
      </div>

      <div className="panel-actions">
        <button className="secondary-button" disabled={busy} onClick={() => void simulate()}>
          <Play size={14} /> What-if simulate
        </button>
        <button className="primary-button" disabled={busy} onClick={() => void save()}>
          <Save size={14} /> Save policy
        </button>
      </div>

      {sim && (
        <div className="panel-block">
          <div className="panel-block-title">
            <BarChart3 size={14} /> Simulator replay · {sim.totalJobs} scored role{sim.totalJobs === 1 ? '' : 's'}
          </div>
          <div className="panel-grid stats">
            {(
              [
                ['Top', sim.bands.top],
                ['Mid', sim.bands.mid],
                ['Low', sim.bands.low],
                ['Below', sim.bands.below],
              ] as const
            ).map(([label, band]) => (
              <div className="panel-card" key={label}>
                <div className="panel-card-title">{label}</div>
                <strong style={{ fontSize: 18, display: 'block', marginTop: 4 }}>{band.count}</strong>
                <small className="panel-meta">{band.action}</small>
              </div>
            ))}
          </div>
          <div className="panel-note">
            <ShieldCheck size={13} />
            <span>
              Would auto-send {sim.wouldAutoSend} · require approval {sim.wouldRequireApproval} · archive{' '}
              {sim.wouldArchive}
            </span>
          </div>
        </div>
      )}

      {perf.length > 0 && (
        <div className="panel-block">
          <div className="panel-block-title">
            <BarChart3 size={14} /> Band performance
          </div>
          <div className="panel-grid stats">
            {perf.map((band) => (
              <div className="panel-card" key={band.band}>
                <div className="panel-card-title" style={{ textTransform: 'uppercase' }}>{band.band}</div>
                <div className="panel-row-main" style={{ marginTop: 6 }}>
                  {(
                    [
                      ['Sent', band.sent],
                      ['Replied', `${band.replied} (${Math.round(band.replyRate * 100)}%)`],
                      ['Interviewed', `${band.interviewed} (${Math.round(band.interviewRate * 100)}%)`],
                      ['Edit rate', `${Math.round(band.editRate * 100)}%`],
                      ['Verifier issues', band.verifierIssues],
                    ] as const
                  ).map(([label, value]) => (
                    <span key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                      {label} <strong>{value}</strong>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="panel-note">
        <ShieldCheck size={13} />
        <span>
          Hard invariants: verifier pass plus content-hash match are required; outreach is never auto-sent; forms
          and tests always hand off to you.
        </span>
      </div>
    </section>
  );
}
