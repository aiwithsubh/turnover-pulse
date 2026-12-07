# Test report

Generated 8 December 2026 from `npm run gates`, Lighthouse CI, and the GitHub Actions run that deployed the live site.

| Gate | Result | Detail |
|---|---|---|
| 1. TypeScript strict (`tsc --noEmit`, app + Worker + Worker tests) | ✅ Pass | 0 errors. Includes `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals` |
| 1. ESLint | ✅ Pass | 0 errors, 0 warnings |
| 2. Unit tests (Vitest) | ✅ **79 / 79** | webhook 16, score 9, alerts 18, templates 8, generator 10, events 5, validator 13 |
| 2. Worker tests (Miniflare, local) | ✅ **23 / 23** | LLM chain with mocked HTTP 9, `/health` 2, `/draft` 6, `/webhook` 5, SQL view 1 |
| 3. End-to-end (Playwright, Chromium, production build) | ✅ **19 passed, 1 skipped** | Skipped: "Worker reachable shows an LLM pill", which runs once the Worker is deployed (`EXPECT_WORKER=1`) |
| 3. Zero console errors or warnings | ✅ Pass | Enforced on every E2E test by an automatic fixture |
| 4. Error boundary per view | ✅ In place | `ErrorBoundary` wraps each route, with a "Reload view" fallback |
| 5. Accessibility (axe, WCAG 2.1 A/AA) | ✅ 0 serious / critical | home, account, recap, claim packet, open draft panel, plus dark theme for home and account. Keyboard focus test passes. |
| 6. Lighthouse (desktop) | ✅ **100 / 100 / 100** | Performance, Accessibility and Best Practices on `/` and `#/account/lakeside` |
| 7. CI on every push | ✅ Green | gates → Pages deploy → live smoke test |
| 8. Post-deploy smoke test (live URL) | ✅ Pass | The full Playwright suite against https://aiwithsubh.github.io/turnover-pulse/ |

## What the tests prove

**Webhooks:** a valid signature passes. These are all rejected: a tampered body, the wrong secret, a timestamp more than 300 s old, a timestamp more than 300 s ahead (exactly 300 s passes), a duplicate `webhook-id`, and five kinds of malformed header. Key rotation (several signatures) works. Forged events can't poison the dedupe store. The constant-time compare is correct.

**Health score:** the seeded accounts land in their intended bands, and the parts sum to the score. An account with zero inspections, one with no findings and one with no data all produce finite numbers with no NaN or Infinity. The band edges are tested.

**Alert rules:** each of the five fires on the seeded account and stays silent when its condition is removed (fixed coverage, actioned finding, day 6 / day 15, under 5 days connected, half the homes baselined, low checklist, Operations tier, an onboarding account).

**Templates:** every template, tone, recipient and language renders with no `undefined`, `NaN` or `{{`. The Spanish note really is Spanish, and real numbers are filled in.

**LLM chain:** success on Groq. Groq 429 → Gemini. Groq and Gemini 5xx (each retried once) → Workers AI. All fail → template. A timeout falls through. An invented number is rejected. Providers without a key are skipped. The overall budget stops the chain. Gemini "thought" parts are ignored.

**Worker (Miniflare):** a cache hit skips providers, Regenerate bypasses the cache, the per-IP limit (10/min) forces the template, and all providers failing returns "template" (HTTP 200, no error). Invalid input gets 400 and a body over 64 KB gets 413. Usage is logged to D1. Webhooks: real secret accepted, demo secret labelled `demo`, replay gets 409 through the D1 unique key, tampered gets 401, stale gets 401, malformed gets 400. CORS is only allowed for the Pages origin. The SQL health view works on an empty account.

**End-to-end:** the home screen shows 4 accounts with Lakeside first. Lakeside shows both alerts. `inspection.failed` lowers the score, replay is rejected as a duplicate, tamper shows "signature invalid", and Reset restores the exact score. The other two events are accepted, and damage $ rises by $650. The claim clock shows "Day 9 of 14", and Copy claim summary puts the right text on the clipboard. Draft fix with the Worker blocked shows the Template pill, and Copy works. Tone and Spanish switch correctly. Deep links survive a refresh. Unknown routes show a friendly page. The app works with the network off after load. There's no horizontal scroll at 375 px. The theme toggle is remembered.

## Not yet run

- **"Worker reachable" E2E and `npm run warm-drafts`**: these need the Cloudflare Worker deployed, which needs your `wrangler login` and API keys.
