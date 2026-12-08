import { verifyWebhook } from '../../src/lib/webhook';
import { LIMITS } from './config';
import { runChain, type AiLike, type AlertType, type DraftInput } from './llm';

export interface Env {
  DB: D1Database;
  CACHE: KVNamespace;
  AI?: AiLike;
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  /** Real receiver secret (Worker secret, never committed). */
  WEBHOOK_SECRET?: string;
  /** Public demo secret used by the in-browser panel. Events it signs are stored with source = 'demo'. */
  DEMO_WEBHOOK_SECRET?: string;
  /** Comma-separated list of allowed browser origins. */
  ALLOWED_ORIGINS?: string;
  GROQ_MODEL?: string;
  GEMINI_MODEL?: string;
  WORKERS_AI_MODEL?: string;
}

const ALERT_TYPES: AlertType[] = ['recording_failures', 'coverage_drop', 'claim_clock', 'stalled_onboarding', 'expansion'];

function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('origin');
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const h: Record<string, string> = { vary: 'Origin' };
  if (origin && allowed.includes(origin)) {
    h['access-control-allow-origin'] = origin;
    h['access-control-allow-methods'] = 'GET, POST, OPTIONS';
    h['access-control-allow-headers'] = 'content-type, webhook-id, webhook-timestamp, webhook-signature, x-demo-report';
    h['access-control-max-age'] = '86400';
  }
  return h;
}

function json(req: Request, env: Env, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...corsHeaders(req, env) },
  });
}

/** Reads the body with a hard size cap (checks the header, then the bytes actually read). */
async function readBody(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > LIMITS.maxBodyBytes) return null;
  const buf = await req.arrayBuffer();
  if (buf.byteLength > LIMITS.maxBodyBytes) return null;
  return new TextDecoder().decode(buf);
}

function clientIp(req: Request): string {
  return req.headers.get('cf-connecting-ip') ?? 'unknown';
}

/** Atomic counter in D1 (one upsert). Returns the new count. */
async function bump(env: Env, key: string, ttlSec: number): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `INSERT INTO rate_counters (key, count, expires_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET count = count + 1
     RETURNING count`,
  )
    .bind(key, now + ttlSec)
    .first<{ count: number }>();
  return row?.count ?? 1;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stable JSON: sorted keys, so the same facts always hash the same. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

export function parseDraftInput(raw: unknown): (DraftInput & { regenerate: boolean }) | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!ALERT_TYPES.includes(r.alertType as AlertType)) return null;
  if (r.tone !== 'friendly' && r.tone !== 'direct') return null;
  if (r.language !== 'en' && r.language !== 'es') return null;
  if (!r.facts || typeof r.facts !== 'object' || Array.isArray(r.facts)) return null;
  const facts: Record<string, string | number> = {};
  const entries = Object.entries(r.facts as Record<string, unknown>);
  if (entries.length === 0 || entries.length > 40) return null;
  for (const [k, v] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k)) return null;
    if (typeof v === 'number' && Number.isFinite(v)) facts[k] = v;
    else if (typeof v === 'string' && v.length <= 300) facts[k] = v;
    else return null;
  }
  if (typeof facts.account !== 'string') return null;
  const keys = Array.isArray(r.keyFactKeys) ? r.keyFactKeys.filter((k): k is string => typeof k === 'string' && k in facts).slice(0, 10) : [];
  return { alertType: r.alertType as AlertType, tone: r.tone, language: r.language, facts, keyFactKeys: keys, regenerate: r.regenerate === true };
}

async function logDraft(env: Env, provider: string, model: string | null, latencyMs: number, fallbackReason: string | null, cached: boolean): Promise<void> {
  try {
    await env.DB.prepare('INSERT INTO draft_log (provider, model, latency_ms, fallback_reason, cached, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(provider, model, latencyMs, fallbackReason, cached ? 1 : 0, new Date().toISOString())
      .run();
  } catch {
    // Logging must never break a draft.
  }
}

async function handleDraft(req: Request, env: Env): Promise<Response> {
  const started = Date.now();
  const body = await readBody(req);
  if (body === null) return json(req, env, { error: 'body_too_large' }, 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return json(req, env, { error: 'invalid_json' }, 400);
  }
  const input = parseDraftInput(parsed);
  if (!input) return json(req, env, { error: 'invalid_input' }, 400);

  const cacheKey = `draft:${await sha256Hex(stable({ t: input.alertType, f: input.facts, tone: input.tone, l: input.language }))}`;
  if (!input.regenerate) {
    const hit = await env.CACHE.get<{ text: string; provider: string; model: string }>(cacheKey, 'json');
    if (hit) {
      await logDraft(env, hit.provider, hit.model, Date.now() - started, null, true);
      return json(req, env, { text: hit.text, source: hit.provider, model: hit.model, cached: true });
    }
  }

  // Quota protection: per-IP per minute and a global daily cap. Over a limit -> the browser uses its template.
  const minute = Math.floor(Date.now() / 60_000);
  const ipCount = await bump(env, `ip:${clientIp(req)}:${minute}`, 120);
  if (ipCount > LIMITS.perIpPerMinute) {
    await logDraft(env, 'template', null, Date.now() - started, 'ip_rate_limit', false);
    return json(req, env, { source: 'template', reason: 'rate_limited' });
  }
  const dayCount = await bump(env, `day:${today()}`, 2 * 86_400);
  if (dayCount > LIMITS.globalPerDay) {
    await logDraft(env, 'template', null, Date.now() - started, 'daily_cap', false);
    return json(req, env, { source: 'template', reason: 'daily_cap' });
  }

  const result = await runChain(input, {
    fetch: (u, i) => fetch(u, i),
    ai: env.AI,
    groqKey: env.GROQ_API_KEY,
    geminiKey: env.GEMINI_API_KEY,
    models: { groq: env.GROQ_MODEL, gemini: env.GEMINI_MODEL, workersAi: env.WORKERS_AI_MODEL },
  });
  const failures = result.attempts.filter((a) => !a.ok).map((a) => `${a.provider}:${a.reason}`).join(',') || null;
  if (!result.text || !result.provider) {
    await logDraft(env, 'template', null, Date.now() - started, failures ?? 'no_providers', false);
    return json(req, env, { source: 'template', reason: 'all_providers_failed' });
  }
  await env.CACHE.put(cacheKey, JSON.stringify({ text: result.text, provider: result.provider, model: result.model }), {
    expirationTtl: LIMITS.cacheTtlSeconds,
  });
  await logDraft(env, result.provider, result.model ?? null, Date.now() - started, failures, false);
  return json(req, env, { text: result.text, source: result.provider, model: result.model, cached: false });
}

async function handleWebhook(req: Request, env: Env): Promise<Response> {
  const ipCount = await bump(env, `wh:${clientIp(req)}:${Math.floor(Date.now() / 60_000)}`, 120);
  if (ipCount > LIMITS.webhookPerIpPerMinute) return json(req, env, { error: 'rate_limited' }, 429);
  const body = await readBody(req);
  if (body === null) return json(req, env, { error: 'body_too_large' }, 413);

  // Real secret first; the public demo secret is accepted only so the browser panel can show a real round trip.
  let source: 'signed' | 'demo' | null = null;
  let lastError = 'signature_invalid';
  for (const [secret, label] of [
    [env.WEBHOOK_SECRET, 'signed'],
    [env.DEMO_WEBHOOK_SECRET, 'demo'],
  ] as const) {
    if (!secret) continue;
    const v = await verifyWebhook(req.headers, body, { secret });
    if (v.ok) {
      source = label;
      break;
    }
    lastError = v.error ?? lastError;
    if (v.error === 'malformed_headers' || v.error === 'timestamp_out_of_window') break; // same for any secret
  }
  if (!source) {
    // The browser demo asks for rejections in the body (HTTP 200), so the page logs no network error.
    // Real senders still get a 4xx, which is what tells them the request was refused.
    if (req.headers.get('x-demo-report') === '1') return json(req, env, { result: 'rejected', error: lastError });
    return json(req, env, { error: lastError }, lastError === 'malformed_headers' ? 400 : 401);
  }

  let type = 'unknown';
  let inspectionId = '';
  try {
    const env_ = JSON.parse(body) as { type?: unknown; data?: { id?: unknown } };
    if (typeof env_.type === 'string') type = env_.type.slice(0, 64);
    if (typeof env_.data?.id === 'string') inspectionId = env_.data.id.slice(0, 128);
  } catch {
    return json(req, env, { error: 'invalid_json' }, 400);
  }
  const id = req.headers.get('webhook-id') ?? '';
  // Dedupe with a unique key: the insert is atomic, so two concurrent deliveries cannot both be accepted.
  const res = await env.DB.prepare(
    'INSERT OR IGNORE INTO webhook_events (webhook_id, type, inspection_id, source, payload, received_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
  )
    .bind(id, type, inspectionId, source, body, new Date().toISOString())
    .run();
  // Duplicate: acknowledge with 200 so an at-least-once sender stops retrying, but do not process it again.
  if ((res.meta.changes ?? 0) === 0) return json(req, env, { result: 'duplicate' });
  return json(req, env, { result: 'accepted', source });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    try {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req, env) });
      if (req.method === 'GET' && url.pathname === '/health') {
        return json(req, env, { ok: true, llm: { groq: Boolean(env.GROQ_API_KEY), gemini: Boolean(env.GEMINI_API_KEY), workersAi: Boolean(env.AI) } });
      }
      if (req.method === 'GET' && url.pathname === '/usage') {
        const row = await env.DB.prepare(
          "SELECT COUNT(*) AS calls, SUM(CASE WHEN provider != 'template' THEN 1 ELSE 0 END) AS llm FROM draft_log WHERE created_at >= ?1",
        )
          .bind(`${today()}T00:00:00.000Z`)
          .first<{ calls: number; llm: number | null }>();
        const calls = row?.calls ?? 0;
        const llm = row?.llm ?? 0;
        return json(req, env, { calls, llm, fallbacks: calls - llm, cap: LIMITS.globalPerDay });
      }
      if (req.method === 'GET' && url.pathname === '/events') {
        const rows = await env.DB.prepare('SELECT webhook_id, type, inspection_id, source, received_at FROM webhook_events ORDER BY received_at DESC LIMIT 20').all();
        return json(req, env, { events: rows.results });
      }
      if (req.method === 'POST' && url.pathname === '/draft') return await handleDraft(req, env);
      if (req.method === 'POST' && url.pathname === '/webhook') return await handleWebhook(req, env);
      return json(req, env, { error: 'not_found' }, 404);
    } catch {
      return json(req, env, { error: 'internal' }, 500);
    }
  },

  /** Daily housekeeping: drop expired rate-limit counters. */
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    await env.DB.prepare('DELETE FROM rate_counters WHERE expires_at < ?1').bind(Math.floor(Date.now() / 1000)).run();
  },
};
