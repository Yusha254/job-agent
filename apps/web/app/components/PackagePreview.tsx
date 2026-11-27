'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, FileCheck2, RefreshCw, ShieldAlert } from 'lucide-react';

type ClaimEntry = {
  line: string;
  section: string;
  factIds: string[];
  stretch?: boolean;
};

type PackageInfo = {
  id: string;
  version: number;
  claimsMap: ClaimEntry[];
  stale: boolean;
  staleReason?: string;
  locked: boolean;
  hasPdf: boolean;
  factIdsUsed: string[];
};

type Props = {
  jobId: string;
  onRegenerated: () => void;
};

export function PackagePreview({ jobId, onRegenerated }: Props) {
  const [pkg, setPkg] = useState<PackageInfo | null>(null);
  const [showClaims, setShowClaims] = useState(false);
  const [busy, setBusy] = useState(false);

  async function loadPackage() {
    try {
      const res = await fetch(`/api/jobs/${jobId}/package`);
      if (res.ok) setPkg(await res.json());
      else setPkg(null);
    } catch {
      setPkg(null);
    }
  }

  useEffect(() => {
    void loadPackage();
  }, [jobId]);

  async function regenerate() {
    setBusy(true);
    try {
      const res = await fetch(`/api/jobs/${jobId}/package/regenerate`, { method: 'POST' });
      if (res.ok) {
        await loadPackage();
        onRegenerated();
      }
    } finally {
      setBusy(false);
    }
  }

  if (!pkg) return null;

  return (
    <div style={{ marginTop: '12px', padding: '12px', borderRadius: '8px', border: '1px solid #e1e5e2', background: '#fafbfa' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem' }}>
          <FileCheck2 size={16} />
          <strong>Tailored Package v{pkg.version}</strong>
          <span style={{ color: '#666' }}>({pkg.factIdsUsed.length} confirmed facts)</span>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {pkg.hasPdf && (
            <a
              href={`/api/jobs/${jobId}/package/pdf`}
              target="_blank"
              rel="noreferrer"
              className="secondary-button"
              style={{ textDecoration: 'none', fontSize: '0.82rem', padding: '5px 10px' }}
            >
              <ExternalLink size={13} /> View CV PDF
            </a>
          )}
          <button
            className="secondary-button"
            style={{ fontSize: '0.82rem', padding: '5px 10px' }}
            onClick={() => setShowClaims((v) => !v)}
          >
            {showClaims ? 'Hide claims map' : `Claims map (${pkg.claimsMap.length})`}
          </button>
        </div>
      </div>

      {pkg.stale && !pkg.locked && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '8px', padding: '8px 10px', borderRadius: '6px', background: '#fff8e6', border: '1px solid #f0d78c', fontSize: '0.83rem' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ShieldAlert size={14} />
            Package is stale: {pkg.staleReason || 'Profile facts changed since generation.'}
          </span>
          <button className="secondary-button" disabled={busy} onClick={() => void regenerate()}>
            <RefreshCw size={13} /> Regenerate
          </button>
        </div>
      )}

      {showClaims && (
        <div style={{ marginTop: '10px', maxHeight: '200px', overflowY: 'auto', display: 'grid', gap: '6px', fontSize: '0.8rem' }}>
          {pkg.claimsMap.map((c, idx) => (
            <div key={idx} style={{ padding: '6px 8px', background: '#fff', border: '1px solid #eee', borderRadius: '4px' }}>
              <div style={{ color: '#666', fontSize: '0.73rem', textTransform: 'uppercase' }}>
                {c.section} · Facts: {c.factIds.map((id) => id.slice(0, 8)).join(', ')}
              </div>
              <div>{c.line}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
