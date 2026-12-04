/**
 * Session + fetch helpers for the single-user API.
 *
 * The Nest API protects every route with a global AuthGuard, so the browser must
 * send a Bearer access token. Tokens live in localStorage. Because most of the
 * app calls `fetch` directly, we install one interceptor that attaches the token
 * to same-origin `/api/*` requests and retries once after a refresh on 401.
 */

const ACCESS_KEY = 'fieldnote.accessToken';
const REFRESH_KEY = 'fieldnote.refreshToken';
const EXPIRED_EVENT = 'fieldnote:auth-expired';

const AUTH_ANONYMOUS_PATHS = new Set(['/api/auth/login', '/api/auth/refresh']);

export type AuthTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn?: number;
};

declare global {
  interface Window {
    __fieldnoteAuthFetchPatched?: boolean;
  }
}

export function getAccessToken(): string | null {
  try {
    return window.localStorage.getItem(ACCESS_KEY);
  } catch {
    return null;
  }
}

export function getRefreshToken(): string | null {
  try {
    return window.localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

export function storeTokens(tokens: AuthTokens) {
  try {
    window.localStorage.setItem(ACCESS_KEY, tokens.accessToken);
    window.localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
  } catch {
    // Storage can be unavailable in private browsing; the in-memory token still
    // works for the current page.
  }
}

export function clearTokens() {
  try {
    window.localStorage.removeItem(ACCESS_KEY);
    window.localStorage.removeItem(REFRESH_KEY);
  } catch {
    // ignore
  }
}

export function notifyAuthExpired() {
  clearTokens();
  window.dispatchEvent(new Event(EXPIRED_EVENT));
}

export function subscribeToAuthExpiry(listener: () => void): () => void {
  window.addEventListener(EXPIRED_EVENT, listener);
  return () => window.removeEventListener(EXPIRED_EVENT, listener);
}

export async function loginWithPassword(password: string): Promise<void> {
  const response = await window.fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.message || `Login failed (${response.status}).`);
  }
  if (!body.accessToken || !body.refreshToken) {
    throw new Error('The API did not return a session. Check that the Nest API is running.');
  }

  storeTokens(body as AuthTokens);
}

let refreshPromise: Promise<boolean> | null = null;

async function performRefresh(): Promise<boolean> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;

  try {
    const response = await window.fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });

    if (!response.ok) {
      if (response.status === 401) clearTokens();
      return false;
    }

    const body = await response.json().catch(() => ({}));
    if (!body.accessToken || !body.refreshToken) return false;
    storeTokens(body as AuthTokens);
    return true;
  } catch {
    // Network failure: keep the refresh token so a retry can succeed later.
    return false;
  }
}

/** Refreshes the access token once, sharing the in-flight request. */
export function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = performRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

function resolveUrl(input: RequestInfo | URL): URL | null {
  try {
    if (typeof input === 'string') return new URL(input, window.location.origin);
    if (input instanceof URL) return input;
    return new URL(input.url, window.location.origin);
  } catch {
    return null;
  }
}

function buildRequest(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  token: string | null,
): Request {
  if (input instanceof Request) {
    const request = new Request(input, init);
    if (token && !request.headers.has('Authorization')) {
      request.headers.set('Authorization', `Bearer ${token}`);
    }
    return request;
  }

  const headers = new Headers(init?.headers);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const url = resolveUrl(input);
  return new Request(url ? url.href : String(input), { ...init, headers });
}

export function installFetchInterceptor() {
  if (typeof window === 'undefined' || window.__fieldnoteAuthFetchPatched) return;
  window.__fieldnoteAuthFetchPatched = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = resolveUrl(input);
    const isApi = Boolean(url && url.origin === window.location.origin && url.pathname.startsWith('/api/'));
    if (!isApi || !url || AUTH_ANONYMOUS_PATHS.has(url.pathname)) {
      return originalFetch(input, init);
    }

    const token = getAccessToken();
    let response = await originalFetch(buildRequest(input, init, token));

    if (response.status !== 401) return response;

    if (!token) {
      notifyAuthExpired();
      return response;
    }

    const refreshed = await refreshSession();
    if (!refreshed) {
      notifyAuthExpired();
      return response;
    }

    // Streamed Request bodies cannot be replayed safely; every call in this app
    // passes a string/URL, so a rebuilt Request is enough.
    if (input instanceof Request) return response;

    response = await originalFetch(buildRequest(input, init, getAccessToken()));
    if (response.status === 401) notifyAuthExpired();
    return response;
  };
}
