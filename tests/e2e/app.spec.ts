import AxeBuilder from '@axe-core/playwright';
import { accountScore, expect, test } from './fixtures';

const API_BASE = process.env.VITE_API_BASE ?? '';

test.describe('home', () => {
  test('loads with 4 accounts and Lakeside at the top', async ({ page }) => {
    await page.goto('./');
    const rows = page.getByTestId('accounts-table').locator('tbody tr');
    await expect(rows).toHaveCount(4);
    await expect(rows.first()).toHaveAttribute('data-account', 'lakeside');
    await expect(rows.first()).toContainText('At risk');
    await expect(page.getByTestId('kpi-at-risk')).toHaveText('1');
    await expect(page.getByTestId('disclaimer')).toContainText('Unofficial concept built on RapidEye’s public API docs. All accounts and data are synthetic.');
  });
});

test.describe('account drill-down', () => {
  test('Lakeside shows the recording-failure and coverage alerts', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('link', { name: 'Lakeside Stays' }).click();
    await expect(page).toHaveURL(/#\/account\/lakeside$/);
    const list = page.getByTestId('alert-list');
    await expect(list.locator('[data-alert-type="recording_failures"]')).toBeVisible();
    await expect(list.locator('[data-alert-type="coverage_drop"]')).toBeVisible();
    await expect(page.getByTestId('home-failures')).toContainText('Birch Point 4');
    await expect(page.getByTestId('cleaner-table')).toContainText('María González');
  });

  test('webhook: send lowers the score, replay is a duplicate, tamper fails the signature', async ({ page }) => {
    await page.goto('./#/account/lakeside');
    const before = await accountScore(page);
    await page.getByRole('button', { name: 'inspection.failed (too short)' }).click();
    const log = page.getByRole('log', { name: 'Verification log' });
    await expect(log.getByTestId('log-entry').first()).toHaveAttribute('data-ok', 'true');
    await expect.poll(() => accountScore(page)).toBeLessThan(before);
    const afterSend = await accountScore(page);

    await page.getByRole('button', { name: 'Replay same event' }).click();
    await expect(log.getByTestId('log-entry').first()).toContainText('duplicate rejected');
    await expect(log.getByTestId('log-entry').first()).toHaveAttribute('data-ok', 'false');

    await page.getByRole('button', { name: 'Tamper' }).click();
    await expect(log.getByTestId('log-entry').first()).toContainText('signature invalid');
    expect(await accountScore(page)).toBe(afterSend);

    await page.getByRole('button', { name: 'Reset demo' }).first().click();
    await expect.poll(() => accountScore(page)).toBeCloseTo(before, 6);
  });

  test('the other two events are accepted and update the data', async ({ page }) => {
    await page.goto('./#/account/lakeside');
    await page.getByRole('button', { name: 'inspection.completed (findings)' }).click();
    const log = page.getByRole('log', { name: 'Verification log' });
    await expect(log.getByTestId('log-entry').first()).toHaveAttribute('data-ok', 'true');
    await page.getByRole('button', { name: 'inspection.recording_completed' }).click();
    await expect(log.getByTestId('log-entry')).toHaveCount(2);
    await expect(log.getByTestId('log-entry').first()).toHaveAttribute('data-ok', 'true');
    await page.getByRole('link', { name: '← All accounts' }).click();
    await expect(page.getByTestId('kpi-dollars')).toHaveText('$18,060');
  });
});

test.describe('claim clock', () => {
  test('Summit shows day 9 of 14 and the claim packet copies', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('./#/account/summit');
    const alert = page.locator('[data-alert-type="claim_clock"]');
    await expect(alert).toContainText('day 9 of 14');
    await alert.getByRole('link', { name: 'Open claim packet' }).click();
    await expect(page.getByTestId('claim-day')).toHaveText('Day 9 of 14');
    await expect(page.getByRole('progressbar', { name: 'Claim window used' })).toHaveAttribute('aria-valuenow', '9');
    await page.getByRole('button', { name: 'Copy claim summary' }).click();
    await expect(page.getByText('Claim summary copied')).toBeVisible();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('Ridgeline Chalet 7');
    expect(clip).toContain('Estimated cost: $1,850');
  });
});

test.describe('draft fix', () => {
  test('Worker blocked: shows the Template pill and no error, and Copy works', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    if (API_BASE) await context.route(`${API_BASE}/**`, (r) => r.abort());
    await page.goto('./?local=1#/account/lakeside');
    await expect(page.getByTestId('mode-badge')).toHaveText('Local mode');
    const alert = page.locator('[data-alert-type="coverage_drop"]');
    await alert.getByRole('button', { name: 'Draft fix' }).click();
    await expect(alert.getByTestId('draft-source')).toHaveText('Template');
    const text = alert.getByTestId('draft-text');
    await expect(text).toContainText('Lakeside Stays');
    await expect(text).toContainText('Same-day flip');
    await alert.getByRole('button', { name: 'Copy' }).click();
    await expect(alert.getByText('Copied to clipboard')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Same-day flip');
  });

  test('Direct tone and Spanish cleaner note render', async ({ page }) => {
    await page.goto('./?local=1#/account/lakeside');
    const alert = page.locator('[data-alert-type="recording_failures"]');
    await alert.getByRole('button', { name: 'Draft fix' }).click();
    await alert.getByRole('radio', { name: 'Español' }).check();
    await expect(alert.getByTestId('draft-text')).toHaveValue(/^Hola /);
    await alert.getByRole('radio', { name: 'Direct' }).check();
    await expect(alert.getByTestId('draft-text')).toHaveValue(/grabaciones/);
    await alert.getByRole('radio', { name: 'English' }).check();
    await expect(alert.getByTestId('draft-text')).toHaveValue(/^Hi /);
  });

  test('Worker reachable: shows an LLM source pill', async ({ page }) => {
    test.skip(!API_BASE || process.env.EXPECT_WORKER !== '1', 'No Worker configured for this run (VITE_API_BASE + EXPECT_WORKER=1)');
    await page.goto('./#/account/lakeside');
    await expect(page.getByTestId('mode-badge')).toHaveText(/Worker connected/);
    const alert = page.locator('[data-alert-type="coverage_drop"]');
    await alert.getByRole('button', { name: 'Draft fix' }).click();
    await expect(alert.getByTestId('draft-source')).toHaveText(/^(Groq|Gemini|Workers AI)/, { timeout: 12_000 });
  });
});

test.describe('theme', () => {
  test('dark toggle switches theme and is remembered across reloads', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Light' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  });
});

test.describe('resilience', () => {
  test('refreshing on a deep link works', async ({ page }) => {
    await page.goto('./#/account/summit');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Summit Vacation Co' })).toBeVisible();
    await page.goto('./#/account/pine/recap');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Weekly owner recap' })).toBeVisible();
  });

  test('unknown routes show a friendly not-found view', async ({ page }) => {
    await page.goto('./#/account/nope');
    await expect(page.getByRole('heading', { name: /was not found/ })).toBeVisible();
    await page.goto('./#/what/ever');
    await expect(page.getByRole('heading', { name: /was not found/ })).toBeVisible();
  });

  test('works with the network blocked after load', async ({ page, context }) => {
    await page.goto('./');
    await expect(page.getByTestId('accounts-table')).toBeVisible();
    await page.goto('./#/account/summit');
    await context.setOffline(true);
    await page.locator('[data-alert-type="claim_clock"]').getByRole('link', { name: 'Open claim packet' }).click();
    await expect(page.getByTestId('claim-day')).toHaveText('Day 9 of 14');
    await page.goto('./#/account/lakeside');
    await page.getByRole('button', { name: 'inspection.failed (too short)' }).click();
    await expect(page.getByRole('log', { name: 'Verification log' }).getByTestId('log-entry').first()).toHaveAttribute('data-ok', 'true');
    const alert = page.locator('[data-alert-type="recording_failures"]');
    await alert.getByRole('button', { name: 'Draft fix' }).click();
    await expect(alert.getByTestId('draft-source')).toHaveText('Template');
    await page.goto('./#/account/pine/recap');
    await expect(page.getByRole('heading', { name: 'Weekly owner recap' })).toBeVisible();
    await context.setOffline(false);
  });

  test('no horizontal scroll at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const path of ['./', './#/account/lakeside', './#/account/summit/claim/' + encodeURIComponent('x'), './#/account/pine/recap']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe('accessibility (axe)', () => {
  for (const [name, path, scheme] of [
    ['home', './', 'light'],
    ['account', './#/account/lakeside', 'light'],
    ['recap', './#/account/pine/recap', 'light'],
    ['home (dark)', './', 'dark'],
    ['account (dark)', './#/account/lakeside', 'dark'],
  ] as const) {
    test(`no serious or critical issues: ${name}`, async ({ page }) => {
      // Dark is an opt-in toggle (stored in localStorage), not the system setting.
      if (scheme === 'dark') await page.addInitScript(() => localStorage.setItem('tp-theme', 'dark'));
      await page.goto(path);
      if (scheme === 'dark') await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  }

  test('no serious or critical issues: claim packet and open draft panel', async ({ page }) => {
    await page.goto('./#/account/summit');
    await page.locator('[data-alert-type="claim_clock"]').getByRole('button', { name: 'Draft fix' }).click();
    await expect(page.getByTestId('draft-text')).toBeVisible();
    let results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
    await page.locator('[data-alert-type="claim_clock"]').getByRole('link', { name: 'Open claim packet' }).click();
    await expect(page.getByTestId('claim-day')).toBeVisible();
    results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  });

  test('keyboard: tab reaches the first account link with a visible focus ring', async ({ page }) => {
    await page.goto('./');
    let found = false;
    for (let i = 0; i < 12 && !found; i++) {
      await page.keyboard.press('Tab');
      found = await page.evaluate(() => document.activeElement?.textContent === 'Lakeside Stays');
    }
    expect(found).toBe(true);
    const outline = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle);
    expect(outline).not.toBe('none');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/account\/lakeside$/);
  });
});
