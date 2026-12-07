import { test as base, expect } from '@playwright/test';

/**
 * Every test fails if the page logs any console error or warning, or throws an uncaught error.
 */
export const test = base.extend<{ consoleProblems: string[] }>({
  consoleProblems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error' || msg.type() === 'warning') problems.push(`[console.${msg.type()}] ${msg.text()}`);
      });
      page.on('pageerror', (err) => problems.push(`[pageerror] ${err.message}`));
      await use(problems);
      expect(problems, 'console errors or warnings').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Score shown on the account page, full precision. */
export async function accountScore(page: import('@playwright/test').Page): Promise<number> {
  const v = await page.getByTestId('account-score').getAttribute('data-score');
  return Number(v);
}
