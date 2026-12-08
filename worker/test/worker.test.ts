/**
 * Runs the real Worker bundle in Miniflare (the local Workers runtime, free) with local D1 and KV.
 * Outbound calls to Groq / Gemini are intercepted, so no network or API keys are used.
 */
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_SECRET, signWebhook } from '../../src/lib/webhook';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const ORIGIN = 'https://aiwithsubh.github.io';
const GOOD = 'Hi Marcus, Summit Vacation Co still has an open claim at Ridgeline Chalet 7: day 9 of 14, 5 days left (file by Dec 13). Estimated cost $1,850.';

let mf: Miniflare;
let groqCalls = 0;
let groqMode: 'ok' | '429' = 'ok';

const draftBody = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    alertType: 'claim_clock',
    tone: 'friendly',
    language: 'en',
    facts: { account: 'Summit Vacation Co', home: 'Ridgeline Chalet 7', daysLeft: 5, estimatedCost: 1850, deadline: 'Dec 13', claimWindowDays: 14, dayNumber: 9 },
    keyFactKeys: ['daysLeft', 'estimatedCost', 'home'],
    regenerate: false,
    ...over,
  });

async function call(path: string, init: RequestInit & { ip?: string } = {}) {
  const headers = new Headers(init.headers);
  headers.set('cf-connecting-ip', init.ip ?? '203.0.113.1');
  if (!headers.has('origin')) headers.set('origin', ORIGIN);
  return mf.dispatchFetch(`http://worker.test${path}`, { ...init, headers } as never);
}

beforeAll(async () => {
  const out = await build({ entryPoints: [here('../src/index.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral', target: 'es2022' });
  // Miniflare 5 takes a new options shape; convertV4MiniflareOptions accepts the classic flat form.
  mf = new Miniflare(
    convertV4MiniflareOptions({
      name: 'api',
      modules: true,
    script: out.outputFiles[0]?.text ?? '',
    compatibilityDate: '2026-12-01',
    d1Databases: ['DB'],
    kvNamespaces: ['CACHE'],
    bindings: {
      GROQ_API_KEY: 'test-groq-key',
      WEBHOOK_SECRET: 'whsec_' + Buffer.from('real-receiver-secret-for-tests').toString('base64'),
      DEMO_WEBHOOK_SECRET: DEMO_SECRET,
      ALLOWED_ORIGINS: `${ORIGIN},http://localhost:4173`,
    },
    outboundService: async (req: { url: string }) => {
      if (req.url.includes('api.groq.com')) {
        groqCalls++;
        if (groqMode === '429') return new Response('quota', { status: 429 });
        return new Response(JSON.stringify({ choices: [{ message: { content: GOOD } }] }), { headers: { 'content-type': 'application/json' } });
      }
      return new Response('blocked in tests', { status: 599 });
    },
    } as never),
  );
  const db = await mf.getD1Database('DB');
  const schema = readFileSync(here('../schema.sql'), 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n');
  for (const stmt of schema.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) {
    await db.prepare(stmt).run();
  }
});

afterAll(async () => {
  await mf?.dispose();
});

beforeEach(() => {
  groqMode = 'ok';
});

describe('GET /health', () => {
  it('reports ok and which providers are configured', async () => {
    const res = await call('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, llm: { groq: true, gemini: false, workersAi: false } });
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('CORS only for the allowed origin', async () => {
    const res = await call('/health', { headers: { origin: 'https://evil.example' } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('POST /draft', () => {
  it('returns an LLM draft, then a cache hit that skips the providers', async () => {
    const before = groqCalls;
    const first = await call('/draft', { method: 'POST', body: draftBody(), ip: '198.51.100.7' });
    expect(await first.json()).toEqual({ text: GOOD, source: 'groq', model: 'llama-3.1-8b-instant', cached: false });
    const second = await call('/draft', { method: 'POST', body: draftBody(), ip: '198.51.100.7' });
    expect(await second.json()).toMatchObject({ source: 'groq', cached: true });
    expect(groqCalls).toBe(before + 1);
  });

  it('regenerate bypasses the cache', async () => {
    const before = groqCalls;
    const res = await call('/draft', { method: 'POST', body: draftBody({ regenerate: true }), ip: '198.51.100.8' });
    expect(await res.json()).toMatchObject({ cached: false });
    expect(groqCalls).toBe(before + 1);
  });

  it('all providers failing returns source "template" (no error)', async () => {
    groqMode = '429';
    const res = await call('/draft', { method: 'POST', body: draftBody({ tone: 'direct', regenerate: true }), ip: '198.51.100.9' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ source: 'template', reason: 'all_providers_failed' });
  });

  it('per-IP limit (10/min) forces the template', async () => {
    const ip = '192.0.2.55';
    const results: string[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await call('/draft', { method: 'POST', body: draftBody({ regenerate: true }), ip });
      results.push(((await res.json()) as { source: string }).source);
    }
    expect(results.slice(0, 10).every((s) => s === 'groq')).toBe(true);
    expect(results[10]).toBe('template');
  });

  it('rejects invalid input and oversized bodies', async () => {
    expect((await call('/draft', { method: 'POST', body: '{nope' })).status).toBe(400);
    expect((await call('/draft', { method: 'POST', body: draftBody({ alertType: 'drop_tables' }) })).status).toBe(400);
    expect((await call('/draft', { method: 'POST', body: draftBody({ facts: { account: 'X', 'bad key!': 1 } }) })).status).toBe(400);
    expect((await call('/draft', { method: 'POST', body: 'x'.repeat(70 * 1024) })).status).toBe(413);
  });

  it('logs provider and latency to D1, and /usage reports it', async () => {
    const res = await call('/usage');
    const usage = (await res.json()) as { calls: number; llm: number; cap: number };
    expect(usage.calls).toBeGreaterThan(0);
    expect(usage.llm).toBeGreaterThan(0);
    expect(usage.cap).toBe(300);
  });
});

describe('POST /webhook', () => {
  const payload = JSON.stringify({ type: 'inspection.failed', timestamp: new Date().toISOString(), data: { id: 'insp_live_1', status: 'failed', reason: 'inspection too short' } });
  const post = (headers: Record<string, string>, body = payload) => call('/webhook', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body });
  const now = () => Math.floor(Date.now() / 1000);

  it('accepts a correctly signed event with the real secret and stores it', async () => {
    const real = 'whsec_' + Buffer.from('real-receiver-secret-for-tests').toString('base64');
    const h = await signWebhook(real, 'msg_real_1', now(), payload);
    const res = await post({ ...h });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ result: 'accepted', source: 'signed' });
  });

  it('accepts the public demo secret but labels it "demo"', async () => {
    const h = await signWebhook(DEMO_SECRET, 'msg_demo_1', now(), payload);
    expect(await (await post({ ...h })).json()).toEqual({ result: 'accepted', source: 'demo' });
  });

  it('acknowledges a replay of the same webhook-id but does not store it again (D1 unique key)', async () => {
    const h = await signWebhook(DEMO_SECRET, 'msg_dup_1', now(), payload);
    expect(await (await post({ ...h })).json()).toEqual({ result: 'accepted', source: 'demo' });
    const again = await post({ ...h });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ result: 'duplicate' });
    const db = await mf.getD1Database('DB');
    const row = await db.prepare("SELECT COUNT(*) AS n FROM webhook_events WHERE webhook_id = 'msg_dup_1'").first<{ n: number }>();
    expect(row?.n).toBe(1);
  });

  it('the demo panel gets rejections in the body; real senders get 401', async () => {
    const h = await signWebhook(DEMO_SECRET, 'msg_t_9', now(), payload);
    const demo = await post({ ...h, 'x-demo-report': '1' }, payload + ' ');
    expect(demo.status).toBe(200);
    expect(await demo.json()).toEqual({ result: 'rejected', error: 'signature_invalid' });
    expect((await post({ ...h }, payload + ' ')).status).toBe(401);
  });

  it('rejects a tampered body, a stale timestamp and malformed headers', async () => {
    const h = await signWebhook(DEMO_SECRET, 'msg_t_1', now(), payload);
    const tampered = await post({ ...h }, payload.replace('too short', 'cancelled'));
    expect(tampered.status).toBe(401);
    expect(await tampered.json()).toEqual({ error: 'signature_invalid' });

    const stale = await signWebhook(DEMO_SECRET, 'msg_t_2', now() - 301, payload);
    expect(await (await post({ ...stale })).json()).toEqual({ error: 'timestamp_out_of_window' });

    expect((await post({ 'webhook-id': 'x' })).status).toBe(400);
  });

  it('GET /events lists received events', async () => {
    const res = await call('/events');
    const { events } = (await res.json()) as { events: { webhook_id: string; source: string }[] };
    expect(events.map((e) => e.webhook_id)).toEqual(expect.arrayContaining(['msg_real_1', 'msg_demo_1', 'msg_dup_1']));
    expect(events.some((e) => e.webhook_id === 'msg_t_1')).toBe(false);
  });
});

describe('the health-score SQL view', () => {
  it('runs on an account with no data and returns finite numbers', async () => {
    const db = await mf.getD1Database('DB');
    await db.prepare("INSERT INTO accounts (id, name, pms, tier, home_count, connected_at) VALUES ('t1', 'Tiny', 'Guesty', 'Photos', 1, date('now','-60 days'))").run();
    const row = await db.prepare("SELECT * FROM account_health_14d WHERE account_id = 't1'").first<Record<string, number | string>>();
    expect(row).toMatchObject({ account_id: 't1', coverage_pct: 0, actioned_pct: 100, status: 'at_risk' });
    expect(Number.isFinite(Number(row?.health_score))).toBe(true);
  });
});
