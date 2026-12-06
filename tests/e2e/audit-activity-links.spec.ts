import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';

test('audit activity links open matching record and person filters', async ({ page }) => {
  await signIn(page, 'owner');
  const audit = portal('/audit?lang=en&range=all&view=all');
  await page.goto(audit);
  const event = page.locator('[data-audit-log] details').filter({
    has: page.locator('[data-audit-actor-history]'),
  }).first();
  await event.locator('summary').first().click();
  const record = event.locator('[data-audit-record-history]');
  const entity = new URL(await record.getAttribute('href') ?? '', page.url()).searchParams.get('find');
  expect(entity).toBeTruthy();
  await record.click();
  await expect(page.locator('input[name=find]')).toHaveValue(entity!);
  await expect(page.locator('[data-audit-log] [data-audit-record-history]').first()).toBeAttached();
  await page.goto(audit);
  await event.locator('summary').first().click();
  const person = event.locator('[data-audit-actor-history]');
  const actor = new URL(await person.getAttribute('href') ?? '', page.url()).searchParams.get('actor');
  expect(actor).toBeTruthy();
  await person.click();
  await expect(page.locator('select[name=actor]')).toHaveValue(actor!);
  await expect(page.locator('[data-audit-log] [data-audit-actor-history]').first()).toBeAttached();
});
