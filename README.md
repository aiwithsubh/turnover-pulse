# Turnover Pulse

**A customer-success console for an AI inspection company's accounts.** Each morning it shows which customer accounts are healthy, which are at risk and why, and what to do next. It also drafts the fix for each problem.

**Live:** https://aiwithsubh.github.io/turnover-pulse/

> **Unofficial concept built on RapidEye's public API docs. All accounts and data are synthetic.**
> Not affiliated with RapidEye. No RapidEye logo or branding is used, and none of the data is real.

![Home screen: four accounts sorted by risk](docs/screenshot-home.png)

## What it does

| | |
|---|---|
| **Account list** | Four accounts sorted by risk, each with a health score (0–100), a 14-day trend and its top alert. Above the list: accounts at risk, open alerts, damage dollars inside the 14-day claim window, and inspections in the last 24 hours. |
| **Health score** | Six weighted parts over the last 14 days (table below), shown as bars on each account page. |
| **Five alert rules** | Recording failures, coverage drop, claim clock, stalled onboarding and expansion signal. Each alert has a plain-English explanation, the evidence, and a **Draft fix** button. |
| **Draft engine** | One function, `draftFix(alert, {tone, language})`. A free-tier LLM writes the draft when the Worker is available; otherwise a deterministic template does, and that is the guaranteed fallback. Cleaner coaching notes come in English or Spanish. |
| **Live webhook demo** | Signs a test event with HMAC-SHA256 (Standard Webhooks) in the browser and runs it through the same verify function a real receiver uses. The score and alerts update on screen. **Replay** shows the duplicate being rejected; **Tamper** shows the signature failing. |
| **Claim packet** | Day X of 14, before/after evidence, room, video timestamp, guest stay, estimated cost, and a "Copy claim summary" button. |
| **Weekly recap** | A one-screen owner recap per account. |

The data model uses RapidEye's public Partner API names exactly: inspection `status`, the three webhook events, `delivery.reason`, failure reasons, checklist `counts` and `items`, and finding `severity` / `category` / `comparison`.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser: GitHub Pages (static, works offline after load)"]
    UI[React UI] --> Data[Seeded generator<br/>mulberry32]
    UI --> Score[Health score +<br/>5 alert rules]
    UI --> Draft["draftFix()"]
    UI --> Hook[Sign + verify webhook<br/>WebCrypto HMAC-SHA256]
    Draft -->|always available| Tpl[Template engine<br/>EN + ES]
  end
  Draft -. optional, 8 s budget .-> W
  Hook -. optional .-> W
  subgraph CF["Cloudflare Worker (free plan, optional)"]
    W[/draft · /webhook · /events · /health/] --> Chain[Groq → Gemini → Workers AI]
    Chain --> Val[Anti-hallucination check]
    W --> KV[(KV: draft cache, 7 days)]
    W --> D1[(D1: events, rate limits,<br/>usage log, SQL health view)]
  end
```

If the Worker is down, missing or blocked, the app stays in **Local mode**: nothing breaks and drafts come from templates.

## How the health score is computed

All figures cover the last 14 days. Every ratio is guarded against divide-by-zero.

| Part | Weight | Formula |
|---|---|---|
| Inspection coverage | 30% | inspections ÷ turnovers (turnovers after the account connected its PMS) |
| Recording success | 20% | 1 − failed ÷ inspections |
| Checklist completion | 15% | verified ÷ (verified + missed) |
| Report delivery | 10% | inspections with a completed report ÷ inspections |
| Findings actioned | 15% | findings turned into work orders ÷ findings (no findings = 100%) |
| Trend | 10% | the first five parts vs the prior 14 days: flat = 5 points; each point gained or lost moves it by 0.5 |

Bands: **healthy ≥ 80**, **watch 60–79**, **at risk < 60**. The same score is written in SQL as the `account_health_14d` view in [`worker/schema.sql`](worker/schema.sql).

## Run it locally

```bash
npm ci
```

```bash
npm run dev
```

Then open http://localhost:5173/turnover-pulse/. To run every quality gate:

```bash
npm run gates
```

That runs strict TypeScript, ESLint, the unit tests, the Worker tests (Miniflare), the production build, and Playwright end-to-end tests with axe accessibility checks.

### Optional: the Cloudflare Worker

```bash
npx wrangler login
npx wrangler d1 create turnover-pulse
npx wrangler kv namespace create CACHE
npx wrangler d1 execute turnover-pulse --remote --file worker/schema.sql --config worker/wrangler.toml
npx wrangler secret put GROQ_API_KEY --config worker/wrangler.toml
npx wrangler secret put GEMINI_API_KEY --config worker/wrangler.toml
npx wrangler secret put WEBHOOK_SECRET --config worker/wrangler.toml
npm run worker:deploy
```

Put the two IDs that `create` prints into `worker/wrangler.toml`. Then set the repo variable `VITE_API_BASE` to the Worker URL, and on the day of a demo run `npm run warm-drafts`.

## Why it costs ₹0

| Piece | Service | Why it can't charge |
|---|---|---|
| Hosting | GitHub Pages, public repo | Free for public repositories |
| CI | GitHub Actions | Free minutes for public repositories |
| Fonts | `@fontsource` (Inter, Inter Tight, JetBrains Mono) | Self-hosted in the bundle: no CDN, no tracker |
| Backend | Cloudflare Workers Free, D1, KV | The free plan has no card attached. Over a limit, requests fail; they are never billed. |
| LLM 1 | Groq free API | Free-tier key, no billing |
| LLM 2 | Gemini API free tier | AI Studio key with no billing account linked |
| LLM 3 | Workers AI | Free daily allocation (10,000 neurons). Beyond it, calls fail rather than bill on the Free plan. |
| Guard rails | Worker | 10 drafts per IP per minute and 300 a day overall, then templates. Valid drafts are cached for 7 days. |

There are no analytics, no external images and no runtime third-party requests from the page.

## Repo map

| Path | What it is |
|---|---|
| `src/lib/` | Pure logic: generator, score, alerts, templates, validator, webhook, events, draft |
| `src/views/`, `src/components/` | The UI (auttomat design theme) |
| `worker/` | Cloudflare Worker, `schema.sql`, Miniflare tests |
| `tests/unit/`, `tests/e2e/` | Vitest and Playwright suites |
| `WALKTHROUGH.md` | Plain-English, file-by-file explanation |
| `DEMO_SCRIPT.md` | The 4-minute click path, plus "If something goes wrong" |
| `AI_BUILD_LOG.md` | How it was built with Claude Code |
| `TEST_REPORT.md` | Latest results of every gate |
