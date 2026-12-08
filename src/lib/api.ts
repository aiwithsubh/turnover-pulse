/**
 * Optional Cloudflare Worker backend. Everything degrades silently to in-browser "Local mode".
 */
export const API_BASE: string = (import.meta.env?.VITE_API_BASE ?? '').replace(/\/+$/, '');

export type ApiMode = 'checking' | 'connected' | 'local';

/** Skip the Worker while the browser says it is offline: no failed request, so no console noise. */
export function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

let statusPromise: Promise<ApiMode> | null = null;

/** Allows tests to force Local mode by blocking the Worker (`?local=1` in the URL). */
function forcedLocal(): boolean {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).has('local');
  } catch {
    return false;
  }
}

export async function fetchWithTimeout(url: string, init: RequestInit, ms: number, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Ping /health once (2 s timeout). Never throws, never logs. */
export function apiStatus(): Promise<ApiMode> {
  if (!statusPromise) {
    statusPromise = (async (): Promise<ApiMode> => {
      if (!API_BASE || forcedLocal() || !isOnline()) return 'local';
      try {
        const res = await fetchWithTimeout(`${API_BASE}/health`, { method: 'GET' }, 2000);
        if (!res.ok) return 'local';
        const body = (await res.json()) as { ok?: boolean };
        return body.ok ? 'connected' : 'local';
      } catch {
        return 'local';
      }
    })();
  }
  return statusPromise;
}

export interface UsageToday {
  calls: number;
  llm: number;
  fallbacks: number;
  cap: number;
}

export async function fetchUsage(): Promise<UsageToday | null> {
  if ((await apiStatus()) !== 'connected' || !isOnline()) return null;
  try {
    const res = await fetchWithTimeout(`${API_BASE}/usage`, { method: 'GET' }, 2000);
    if (!res.ok) return null;
    return (await res.json()) as UsageToday;
  } catch {
    return null;
  }
}

export interface RemoteEvent {
  webhook_id: string;
  type: string;
  inspection_id: string;
  received_at: string;
}

export async function postWebhook(headers: Record<string, string>, body: string): Promise<{ status: number; result: string } | null> {
  if ((await apiStatus()) !== 'connected' || !isOnline()) return null;
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/webhook`,
      { method: 'POST', headers: { ...headers, 'content-type': 'application/json', 'x-demo-report': '1' }, body },
      4000,
    );
    const json = (await res.json().catch(() => ({}))) as { result?: string; error?: string };
    return { status: res.status, result: json.result ?? json.error ?? 'unknown' };
  } catch {
    return null;
  }
}

export async function fetchEvents(): Promise<RemoteEvent[] | null> {
  if ((await apiStatus()) !== 'connected' || !isOnline()) return null;
  try {
    const res = await fetchWithTimeout(`${API_BASE}/events`, { method: 'GET' }, 3000);
    if (!res.ok) return null;
    const json = (await res.json()) as { events?: RemoteEvent[] };
    return json.events ?? [];
  } catch {
    return null;
  }
}
