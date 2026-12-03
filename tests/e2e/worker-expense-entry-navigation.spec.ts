import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createDatabase, PortalRepository } from '@ja/database';
import { e2eCredentials, e2eLifecycleFixturesFor, portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { e2eCostCenter } from './project-cost-center.js';

function daysAgo(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

test('worker keeps the linked project and day through single and bulk capture', async ({ page }, info) => {
  const { databasePath } = readE2EFixturePointer();
  const db = createDatabase(databasePath);
  const repository = new PortalRepository(db.sqlite);
  const userId = (email: string) =>
    (db.sqlite.prepare('SELECT id FROM user WHERE email=?').get(email) as { id: string }).id;
  const owner = repository.principalFor(userId(e2eCredentials.owner.email));
  const workerId = userId(e2eCredentials.worker.email);
  const projectId = repository.createProject(owner, {
    clientId: e2eLifecycleFixturesFor(info.project.name).client.id,
    name: `Worker expense destination ${randomUUID()}`,
    costCenterCode: e2eCostCenter('QA-WORKER-EXP', 99, info.project.name),
    currency: 'USD',
    timezone: 'Asia/Baghdad',
    billingModel: 'tm',
    startDate: daysAgo(14),
  }).id;
  repository.assignWorker(owner, { projectId, workerId, startsOn: daysAgo(7) });
  const otherProjectId = repository.createProject(owner, {
    clientId: e2eLifecycleFixturesFor(info.project.name).client.id,
    name: `Remembered expense project ${randomUUID()}`,
    costCenterCode: e2eCostCenter('QA-WORKER-EXP', 98, info.project.name),
    currency: 'USD',
    timezone: 'UTC',
    billingModel: 'tm',
    startDate: daysAgo(14),
  }).id;
  repository.assignWorker(owner, { projectId: otherProjectId, workerId, startsOn: daysAgo(7) });
  db.sqlite.close();

  await signIn(page, 'worker');
  await page.goto(portal('/expenses?lang=en'));
  await expect(page.locator('[data-expense-primary-cta]')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const date = daysAgo(3);
  // The worker is shared across viewports and duplicate detection spans projects.
  const width = info.project.use.viewport?.width ?? 0;
  const singleMinor = 10_000 + width;
  const batchMinor = 20_000 + width;
  const singleAmount = (singleMinor / 100).toFixed(2);
  const batchAmount = (batchMinor / 100).toFixed(2);
  const expensePath = new URL(portal('/expenses')).pathname;
  const params = new URLSearchParams({ lang: 'en', action: 'record-expense', project: projectId, date });
  // Follow a normal client-side link while the expense register is already mounted.
  await page.evaluate((href) => {
    const link = document.createElement('a');
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
  }, `${expensePath}?${params}`);
  await expect(page).toHaveURL(`${portal('/expenses')}?${params}`);

  const single = page.locator('[data-expense-entry-surface]');
  await expect(single).toBeVisible();
  await expect(single.locator('[name="projectId"]')).toHaveValue(projectId);
  await expect(single.locator('[name="spentOn"]')).toHaveValue(date);
  await single.locator('[name="spentOn"]').fill(daysAgo(10));
  await single.locator('[name="amount"]').fill(singleAmount);
  await single.locator('[data-expense-save-draft]').click();
  await expect(single.getByRole('alert')).toContainText(/no longer have access|assignment/i);
  const recovery = page.locator('dialog[data-ui="guided-recovery"]');
  await recovery.getByRole('button', { name: 'Cancel' }).click();
  await expect(single.locator('[name="amount"]')).toHaveValue(singleAmount);

  await single.locator('[name="spentOn"]').fill(date);
  await single.locator('[data-expense-save-draft]').click();
  await expect(single).toBeHidden();

  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    key: `ja-expense-last-project:${workerId}`,
    value: otherProjectId,
  });
  await page.locator('[data-expense-bulk-open]').click();
  const bulk = page.locator('[data-expense-bulk-form]');
  await expect(bulk.locator('[name="projectId"]')).toHaveValue(projectId);
  await expect(bulk.locator('[name="spentOn_0"]')).toHaveValue(date);
  await bulk.locator('[data-bulk-category]').first().selectOption('meals');
  await bulk.locator('[name="amount_0"]').fill(batchAmount);
  await bulk.locator('[data-expense-bulk-save]').click();
  await expect(bulk).toBeHidden();

  const week = page.locator('.xp-week').filter({ hasText: singleAmount });
  await week.locator('[data-expense-submit-week]').click();
  const submit = page.locator('form[action="?/submitExpenseWeek"]');
  await submit.locator('button[type=submit]').click();
  await expect(submit).toBeHidden();

  const persisted = createDatabase(databasePath);
  try {
    const rows = persisted.sqlite.prepare(
      'SELECT spent_on,amount_minor,approval_state FROM expense WHERE project_id=? AND worker_id=? ORDER BY amount_minor',
    ).all(projectId, workerId);
    expect(rows).toEqual([
      { spent_on: date, amount_minor: singleMinor, approval_state: 'submitted' },
      { spent_on: date, amount_minor: batchMinor, approval_state: 'submitted' },
    ]);
  } finally {
    persisted.sqlite.close();
  }
});
