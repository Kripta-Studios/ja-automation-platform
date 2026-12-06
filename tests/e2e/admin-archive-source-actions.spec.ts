import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';

test('owner can inspect a document from the archive, restore it, and follow a management source count', async ({ page }) => {
  test.setTimeout(600_000);
  await signIn(page, 'owner');
  await page.goto(portal('/documents?lang=en&find=Safety_Manual'));
  const row = page.locator('.invoice-row').filter({ hasText: 'Safety_Manual.pdf' }).first();
  const filename = 'Safety_Manual.pdf';
  await expect(row).toBeVisible();
  const archive = row.locator('details.document-archive-control');
  await archive.locator('summary').click();
  await archive.locator('input[name=reason]').fill('Synthetic archive verification');
  await archive.getByRole('button').click();
  await expect(row).toHaveCount(0);
  await page.locator('[data-document-archived-toggle]').click();
  const archived = page.locator('[data-archived-document]').filter({ hasText: filename });
  const archivedFacts = archived.locator('[data-archive-file-details]');
  await archivedFacts.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(archivedFacts.getByText('File size', { exact: true })).toBeVisible();
  await expect(archivedFacts.getByText('Sensitivity', { exact: true })).toBeVisible();
  await archived.locator('details.document-archive-control summary').click();
  const restore = archived.locator('form[action="?/restoreDocument"]');
  await restore.locator('input[name=reason]').fill('Synthetic restore verification');
  await restore.getByRole('button').click();
  await expect(page.locator('[data-document-name]').filter({ hasText: filename })).toBeVisible();

  await page.goto(portal('/manage?lang=en'));
  const count = page.locator('[data-management-source-count]').first();
  const breakdown = page.locator('details.domain-breakdown').filter({ has: page.locator('[data-management-source-count]') }).first();
  await breakdown.locator('summary').click();
  const sourceUrl = await count.getAttribute('href');
  expect(sourceUrl).toBeTruthy();
  await count.click();
  await expect(page).toHaveURL(new URL(sourceUrl!, page.url()).href);
});
