import { expect, test, type Page } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { portal, signIn } from './auth.js';
import { e2eDatabasePath } from './environment.js';

test('finance becomes back office and the owner decides a proposed expense', async ({
  browser,
  page,
}) => {
  test.setTimeout(150_000);
  const db = new DatabaseSync(e2eDatabasePath, { readOnly: true });
  const finance = await browser.newPage();
  const manager = await browser.newPage();
  const auditor = await browser.newPage();
  const grant = async (enabled: boolean) => {
    await page.goto(portal('/team?lang=en'));
    await page.getByText('Elena Costa', { exact: true }).first().click();
    await page.locator('[data-person-tab=access]').click();
    const card = page.locator('[data-back-office-card]');
    const toggle = card.locator('[data-back-office-enabled]');
    if ((await toggle.isChecked()) !== enabled) {
      await toggle.setChecked(enabled);
      await card.getByRole('button', { name: /Save/ }).click();
      await expect
        .poll(
          () =>
            !!db
              .prepare(
                "SELECT 1 FROM user_capability WHERE user_id=(SELECT id FROM user WHERE email='finance@demo.jaautomation.test') AND status='active'",
              )
              .get(),
        )
        .toBe(enabled);
    }
  };
  const initiallyEnabled = !!db
    .prepare(
      "SELECT 1 FROM user_capability WHERE user_id=(SELECT id FROM user WHERE email='finance@demo.jaautomation.test') AND status='active'",
    )
    .get();
  const allGroups = async (viewer: Page) => {
    const buttons = viewer.locator('button.aq-group-toggle[aria-expanded=false]');
    const count = await buttons.count();
    for (let index = 0; index < count; index += 1) await buttons.first().click();
  };
  try {
    await signIn(auditor, 'auditor');
    expect((await auditor.goto(portal('/audit?lang=en')))?.status()).toBe(200);
    expect((await auditor.goto(portal('/approvals?lang=en')))?.status()).toBe(403);
    await auditor.close();
    await signIn(page, 'owner');
    await grant(false);
    await signIn(finance, 'finance');
    await finance.goto(portal('/finance/cash?lang=en'));
    await expect(finance.locator('main')).toContainText('Worker compensation');
    await grant(true);
    await finance.goto(portal('/finance/cash?lang=en'));
    await expect(finance.locator('main')).not.toContainText('Worker compensation');
    await expect(finance.locator('main')).toContainText('Worker reimbursement');
    expect((await finance.goto(portal('/pay')))?.status()).toBe(403);
    const expense = db
      .prepare(
        "SELECT id,vendor FROM expense WHERE vendor='Demo Fuel Stop' AND approval_state='approved' AND billing_state='unlocked' AND NOT EXISTS (SELECT 1 FROM record_correction_link l WHERE l.record_type='expense' AND l.original_id=expense.id) LIMIT 1",
      )
      .get() as { id: string; vendor: string };
    expect(expense).toBeTruthy();
    await finance.goto(portal('/expenses/' + expense.id + '?lang=en'));
    await finance.locator('#owner-expense-edit').click();
    const form = finance.locator('[data-owner-expense-edit]');
    const proposed = 'Fixture vendor for owner review';
    await form.locator('input[maxlength="200"]').fill(proposed);
    await form.locator('input[minlength="3"]').fill('Verify the vendor on the receipt');
    await form.locator('[data-owner-expense-edit-submit]').click();
    await expect(
      finance
        .getByText('Sent to the owner. The record changes when he approves it.', { exact: false })
        .first(),
    ).toBeVisible();
    const id = String(
      db
        .prepare(
          "SELECT correction_id FROM record_correction_link WHERE record_type='expense' AND original_id=? ORDER BY created_at DESC LIMIT 1",
        )
        .get(expense.id)?.correction_id,
    );
    expect(db.prepare('SELECT vendor FROM expense WHERE id=?').get(expense.id)?.vendor).toBe(
      expense.vendor,
    );
    for (const viewer of [finance, page]) {
      await viewer.goto(portal('?lang=en'));
      await expect(viewer.locator('[data-pending-back-office-count]')).toBeVisible();
      await viewer.goto(portal('/expenses/' + expense.id + '?lang=en'));
      await expect(viewer.locator('[data-waiting-for-owner]')).toHaveText('Waiting for the owner');
    }
    await signIn(manager, 'manager');
    await manager.goto(portal('/approvals?tab=expenses&lang=en'));
    await allGroups(manager);
    await expect(manager.locator('[data-approval-row="' + id + '"]')).toHaveCount(0);
    await manager.close();
    await page.goto(portal('/approvals?tab=expenses&lang=en'));
    await allGroups(page);
    const row = page.locator('[data-approval-row="' + id + '"]');
    await expect(row.locator('[data-back-office-proposal]')).toContainText(expense.vendor);
    await expect(row.locator('[data-back-office-proposal]')).toContainText(proposed);
    await expect(row.getByRole('button', { name: 'Do not change', exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Approve the change', exact: true }).click();
    await expect
      .poll(
        () => db.prepare('SELECT approval_state FROM expense WHERE id=?').get(id)?.approval_state,
      )
      .toBe('approved');
    expect(db.prepare('SELECT vendor FROM expense WHERE id=?').get(id)?.vendor).toBe(proposed);
    await page.goto(portal('/expenses/' + expense.id + '?lang=en'));
    await expect(page.locator('[data-waiting-for-owner]')).toHaveCount(0);
  } finally {
    if (!page.url().endsWith('/login') && !page.url().startsWith('about:'))
      await grant(initiallyEnabled);
    await finance.close();
    if (!manager.isClosed()) await manager.close();
    if (!auditor.isClosed()) await auditor.close();
    db.close();
  }
});
