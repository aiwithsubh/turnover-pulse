# Demo script (4 minutes)

**Before the call (5 minutes):**
1. Open https://aiwithsubh.github.io/turnover-pulse/ in a fresh window at 1280×800, light theme.
2. If the Worker is set up, run `npm run warm-drafts`, so every draft is already cached.
3. Press **Reset demo** once.
4. Keep a second tab open on the local build (`npm run preview`) as a backup.

---

### 1. Home screen (30 s): "Here's what I'd check every morning"
- Read the headline: **4 accounts, 1 at risk, 5 things to fix.**
- Point at the four numbers: accounts at risk, open alerts, **damage dollars still inside the 14-day claim window**, and inspections in the last 24 hours.
- "It's sorted by health, lowest first. Lakeside is at 58 and falling; the sparkline shows the slide."
- "Built on your Partner API names, with synthetic data."

### 2. Open Lakeside (60 s): coverage drop and recording failures
- Point at the score breakdown: coverage and checklist bars are short, and the trend is 0 of 10.
- Point at the coverage chart: "Coverage went from 94% to 66% ten days ago. The red bars start there."
- Open the **Coverage drop** alert: "None of the 99 'Same-day flip' tasks has an inspection. That pattern usually means the recording link isn't attached to that task type in Guesty."
- Open the **Recording failures** alert: Birch Point 4, Heron Bay 11 and Lakeview Loft 2, about 1 in 3 recordings "inspection too short" (20 of 56), all by **María González and Jake Turner**. "This is coaching, not a product problem."

### 3. Send a test event (40 s): the score drops live
- In **Live webhook demo**, click **inspection.failed (too short)**.
- Read the log: headers ✓, timestamp within 300 s ✓, HMAC-SHA256 matches ✓, first delivery ✓.
- The score goes 58.4 → 58.3 with a red delta. "One recording out of about 340, so it moves a little, as it should. The home's failure count in the table went up by one."

### 4. Replay and tamper (30 s)
- **Replay same event**: "duplicate rejected". "You deliver at least once, so receivers must dedupe on `webhook-id`."
- **Tamper**: "signature invalid". "The body changed but the signature didn't. The compare is constant-time, so timing doesn't leak anything."

### 5. Claim clock on Summit (40 s)
- Go back to all accounts, then open **Summit Vacation Co**.
- Open the **Claim clock** alert, then **Open claim packet**.
- "**Day 9 of 14.** A cracked glass coffee table at Ridgeline Chalet 7, MAJOR, new since baseline, $1,850. Guest L. Chen stayed Nov 26 to Nov 29. Five days left to file with Airbnb or Vrbo."
- Point at the before/after, room, video timestamp and guest stay.
- Click **Copy claim summary**: "Ready to paste into the claim form."

### 6. Draft fix (30 s)
- Back on Lakeside, open **Recording failures**, then **Draft fix**.
- The note opens addressed to Jake, in English. In **Recipient**, pick **María González (Spanish)**: the note switches to Spanish. Then try **Direct**.
- Point at the source pill (Groq / Gemini / Workers AI, or Template): "Free-tier LLMs with a fallback chain. Any reply with a number that isn't in the facts gets thrown out. If everything's down, the template is always there."
- Click **Copy**.

### 7. Close (10 s)
> "Give me read access and this runs on your real accounts in week one."

---

## If something goes wrong

| Problem | Do this |
|---|---|
| Numbers look different after clicking around | Press **Reset demo** (top right). It restores the seeded state exactly. |
| A draft is slow or shows "Template" | That is the designed fallback. Say: "That's the template layer; the LLM layer is optional and never blocks." |
| The Worker is down or Wi-Fi is flaky | Nothing breaks: the badge shows **Local mode** and drafts use templates. You can force it with `?local=1` in the URL. |
| The live site won't load | Switch to the backup tab (`npm run preview`, then http://localhost:4173/turnover-pulse/), or `npm run dev`. |
| The network drops mid-demo | Keep going: once loaded, every view, the webhook demo and the templates work offline. |
| Asked "is this real data?" | "No, it's all synthetic, generated from a fixed seed so the demo is the same every time. It's built against your public API schema." |
