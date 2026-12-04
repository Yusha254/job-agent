'use client';

import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { KeyRound, LoaderCircle, LockKeyhole, ShieldCheck } from 'lucide-react';
import {
  getRefreshToken,
  installFetchInterceptor,
  loginWithPassword,
  refreshSession,
  subscribeToAuthExpiry,
} from '../lib/auth-client';

// Patch before child effects run: children only mount after this gate unlocks.
if (typeof window !== 'undefined') {
  installFetchInterceptor();
}

type GateState = 'checking' | 'locked' | 'ready';

export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>('checking');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function restore() {
      if (!getRefreshToken()) {
        if (!cancelled) setState('locked');
        return;
      }
      const restored = await refreshSession();
      if (cancelled) return;
      setState(restored ? 'ready' : 'locked');
      if (!restored) {
        setError('Could not restore your session. Sign in again — the local API must be running.');
      }
    }

    void restore();
    const unsubscribe = subscribeToAuthExpiry(() => {
      setState('locked');
      setError('Your session has ended. Enter your workspace password to continue.');
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password.trim()) {
      setError('Enter your workspace password.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await loginWithPassword(password);
      setPassword('');
      setState('ready');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  }

  if (state === 'ready') return <>{children}</>;

  if (state === 'checking') {
    return (
      <main className="auth-shell">
        <div className="auth-loading">
          <LoaderCircle className="spin" size={22} />
          <span>Opening your workspace…</span>
        </div>
      </main>
    );
  }

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="brand auth-brand">
          <div className="brand-mark">f.</div>
          <span>fieldnote</span>
        </div>

        <div className="eyebrow">PRIVATE WORKSPACE</div>
        <h1 id="auth-title">Welcome back</h1>
        <p>
          This is the local, single-user Fieldnote workspace. Sign in to reach your roles,
          profile, and outreach tools.
        </p>

        <form onSubmit={handleSubmit}>
          <label className="auth-field">
            <span>Workspace password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              autoFocus
              disabled={busy}
            />
          </label>

          {error && (
            <div className="panel-callout critical" role="alert" style={{ marginBottom: 12 }}>
              {error}
            </div>
          )}

          <button className="primary-button full" type="submit" disabled={busy}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <LockKeyhole size={16} />}
            {busy ? 'Signing in…' : 'Enter workspace'}
          </button>
        </form>

        <div className="auth-hint">
          <ShieldCheck size={13} />
          <span>
            Use the password set by <code>ADMIN_PASSWORD</code> in your workspace <code>.env</code>. If it is
            unset, the seeded default is <code>fieldnote_admin_pass</code>.
          </span>
        </div>
      </section>
    </main>
  );
}
