import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { createDatabase, PortalRepository } from '@ja/database';
import { signIn, portal, e2eCredentials, e2eLifecycleFixturesFor } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';

test('Owner reopens, edits and deletes an approved expense from the interface', async ({
  page,
}, testInfo) => {
  await signIn(page, 'owner');
  const db = createDatabase(readE2EFixturePointer().databasePath);
  const vendor = `Owner CRUD ${randomUUID()}`;
  let id: string;
  try {
    const repo = new PortalRepository(db.sqlite);
    const ownerId = String(
      db.sqlite.prepare('SELECT id FROM user WHERE email=?').get(e2eCredentials.owner.email)!.id,
    );
    const owner = liveSessionPrincipal(db.sqlite, repo, ownerId);
    const projectId = e2eLifecycleFixturesFor(testInfo.project.name).project.id;
    const worker = db.sqlite
      .prepare('SELECT id FROM user WHERE email=?')
      .get(e2eCredentials.worker.email)!;
    repo.assignWorker(owner, { projectId, workerId: String(worker.id), startsOn: '2026-01-01' });
    const workerPrincipal = liveSessionPrincipal(db.sqlite, repo, String(worker.id));
    const entry = repo.createExpense(workerPrincipal, {
      projectId,
      spentOn: '2026-08-10',
      category: 'hotel',
      currency: 'EUR',
      amountMinor: 12000n,
      vendor,
      description: 'Owner browser regression',
      whoPaid: 'worker',
      receiptRequired: false,
    });
    id = entry.id;
    repo.submitExpense(workerPrincipal, id, 1);
    repo.operationalApproveExpense(owner, id, 'approved');
  } finally {
    db.sqlite.close();
  }
  await page.goto(portal('/expenses/' + id + '?lang=en'));
  await expect(page.locator('a[href="#owner-expense-manage"]')).toBeVisible();
  await page.locator('a[href="#owner-expense-edit"]').click();
  await expect(page.locator('[data-owner-expense-edit-submit]')).toBeVisible();
  await page.goto(portal('/manage?type=expense&lang=en'));
  await expect(page.getByRole('heading', { name: 'Data management', exact: true })).toBeVisible();
  await page
    .getByRole('searchbox', { name: 'Search: Operational records', exact: true })
    .fill(vendor);
  let row = page.locator(`article[id="${id}"]`);
  await expect(row).toBeVisible();
  await row.getByText('Manage record', { exact: true }).click();
  await row.getByLabel('Correction reason').fill('Remove incorrect demo approval');
  await row.getByLabel('I confirm this change to the selected record.').check();
  await row.getByRole('button', { name: 'Reopen as draft' }).click();
  row = page.locator(`article[id="${id}"]`);
  await expect(row).toContainText('Draft');
  await row.getByRole('link', { name: 'Open record' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  // The vendor lives under the sheet's "Advanced (finance only)" disclosure.
  await sheet.getByText('Advanced (finance only)', { exact: true }).click();
  await sheet.getByLabel('Vendor', { exact: true }).fill(vendor + ' corrected');
  await sheet.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Someone else's draft is not listed in the Owner's own capture list: check the saved row.
  await expect
    .poll(() => {
      const check = createDatabase(readE2EFixturePointer().databasePath);
      try {
        return (
          check.sqlite.prepare('SELECT vendor FROM expense WHERE id=?').get(id) as
            | { vendor: string }
            | undefined
        )?.vendor;
      } finally {
        check.sqlite.close();
      }
    })
    .toBe(vendor + ' corrected');
  await page.goto(portal('/manage?type=expense&lang=en'));
  await page
    .getByRole('searchbox', { name: 'Search: Operational records', exact: true })
    .fill(vendor);
  row = page.locator(`article[id="${id}"]`);
  await row.getByText('Manage record', { exact: true }).click();
  await row.getByLabel('Correction reason').fill('Delete browser test record');
  await row.getByLabel('I confirm this change to the selected record.').check();
  const box = await row.getByRole('button', { name: 'Delete', exact: true }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await row.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator(`article[id="${id}"]`)).toHaveCount(0);
  await expect(page.locator('.management-feedback[role="status"]')).toContainText('Changes saved');
});

test('Worker cannot open Owner data management', async ({ page }) => {
  await signIn(page, 'worker');
  const response = await page.goto(portal('/manage'));
  expect(response?.status()).toBe(403);
  await expect(page.getByRole('heading', { name: 'Data management', exact: true })).toHaveCount(0);
});

test('project pickers search ignoring case and accents and retain selected values', async ({
  page,
}, testInfo) => {
  await signIn(page, 'owner');
  const db = createDatabase(readE2EFixturePointer().databasePath);
  const projectId = e2eLifecycleFixturesFor(testInfo.project.name).project.id;
  try {
    db.sqlite
      .prepare('UPDATE project SET name=? WHERE id=?')
      .run('Málaga Automation Search ' + testInfo.project.name, projectId);
  } finally {
    db.sqlite.close();
  }
  // The Owner lands on the expenses overview; recording lives on "Add & submit".
  await page.goto(portal('/expenses?view=capture&lang=en'));
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  const dialog = page.locator('[data-ui="responsive-sheet"]');
  const picker = dialog.locator('select[name="projectId"]');
  await expect(dialog.locator('[data-select-search]:visible')).toHaveCount(0);
  await picker.click();
  const popup = dialog.locator('.searchable-select-popover:popover-open');
  const search = popup.getByRole('combobox', { name: 'Search: Project', exact: true });
  await expect(search).toBeVisible();
  await search.fill('mALaGA Automation Search ' + testInfo.project.name);
  await expect(popup.getByRole('option')).toHaveCount(1);
  await popup
    .getByRole('option', {
      name: 'Málaga Automation Search ' + testInfo.project.name,
      exact: false,
    })
    .click();
  await expect(picker).toHaveValue(projectId);
  await expect(popup).toHaveCount(0);
  await picker.click();
  await search.fill('no matching project');
  await expect(picker).toHaveValue(projectId);
  await expect(popup.getByRole('status')).toContainText('No matches');
  await search.fill('');
  await expect(picker).toHaveValue(projectId);
  await expect(picker.locator('option[hidden]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(picker).toBeFocused();
  // A project was chosen, so closing the sheet asks before discarding the change.
  let discardAsked = false;
  page.once('dialog', (confirmation) => {
    discardAsked = true;
    void confirmation.accept();
  });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(discardAsked).toBe(true);
});
