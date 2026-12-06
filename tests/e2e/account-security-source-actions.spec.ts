import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';

test('worker can inspect account security and open all inbox records from the count', async ({ page }) => {
  test.setTimeout(360_000);
  await signIn(page, 'worker');
  await page.goto(portal('/reports?view=daily#report-panel-daily'));
  await expect(page.locator('[data-worker-report-register]')).toHaveAttribute('open', '');
  await expect(page.locator('#report-tab-daily')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#report-panel-daily')).toBeVisible();
  await expect(page).toHaveURL(url => url.hash === '#report-panel-daily');
  const today = page.getByRole('navigation', { name: 'Quick date filters' }).getByRole('link', { name: 'Today' });
  const advertised = new URL((await today.getAttribute('href'))!, page.url());
  await today.click();
  await expect(page).toHaveURL(url => url.hash === '#report-panel-daily' && url.searchParams.get('from') === advertised.searchParams.get('from') && url.searchParams.get('to') === advertised.searchParams.get('to'));
  await expect(today).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#report-panel-daily')).toBeVisible();
  await page.goto(portal('/profile?lang=en'));
  for (const [selector, expected] of [
    ['[data-security-passkeys]', 'No passkeys are registered for this account.'],
    ['[data-security-mfa]', 'This account has no active authenticator app for sign-in.'],
  ] as const) {
    const details = page.locator(selector);
    await details.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(details).toHaveAttribute('open', '');
    await expect(details).toContainText(expected);
    await page.keyboard.press('Enter');
    await expect(details).not.toHaveAttribute('open', '');
  }
  await page.goto(portal('/planning?lang=en&period=all'));
  await page.locator('[data-planning-page-count]').click();
  await expect(page).toHaveURL(url => url.hash === '#planning-filter-results');
  await expect(page.locator('#planning-filter-results')).toBeVisible();
  await page.goto(portal('/notifications?lang=en&read=unread'));
  await page.locator('[data-inbox-all-records]').click();
  await expect(page).toHaveURL(url => url.searchParams.get('read') === 'all');
  await expect(page.locator('.inbox-filters a[aria-current="page"]')).toContainText('All');
});
