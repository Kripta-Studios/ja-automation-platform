import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';
import { quickInvoiceSetExpenseTreatment } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';

test('Owner edits a receipt currency and description in the project invoice source sheet without a note', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(150000);
  const { db, repo, v3, project, rule, workers, owner, finance, day } = seedInvoiceProject(
    info,
    'RECEIPTEDIT',
    12,
  );
  try {
    const authority = db.sqlite
      .prepare('SELECT legal_entity_id FROM billing_rule WHERE id=?')
      .get(rule.id)!;
    const expenseRule = repo.createBillingRule(finance, {
      projectId: project.id,
      legalEntityId: String(authority.legal_entity_id),
      streamType: 'expense',
      cadenceType: 'custom',
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
    });
    const expense = repo.createExpense(workers[0], {
      projectId: project.id,
      spentOn: day,
      vendor: 'Izac transport fixture',
      category: 'hotel',
      description: 'Original receipt',
      currency: 'EUR',
      amountMinor: 875n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    repo.submitExpense(workers[0], expense.id, expense.version);
    const original = () => db.sqlite.prepare('SELECT * FROM expense WHERE id=?').get(expense.id)!;
    quickInvoiceSetExpenseTreatment(
      { sqlite: db.sqlite, repository: repo, v3, principal: owner },
      {
        projectId: project.id,
        source: { type: 'expense', id: expense.id, version: Number(original().version) },
        treatment: 'reimbursable',
        markupBps: 0,
        requestKey: 'qa-receipt-' + expense.id,
      },
    );
    repo.operationalApproveExpense(owner, expense.id, 'approved');
    if (!original().finance_approved_at) repo.financeApproveExpense(finance, expense.id);
    await signIn(page, 'owner');
    await page.goto(
      portal(
        '/billing?' +
          new URLSearchParams({
            newInvoice: '1',
            project: project.id,
            billingRuleId: expenseRule.id,
            periodStart: day,
            periodEnd: day,
            lang: 'en',
          }),
      ),
    );
    await page.getByRole('button', { name: 'Pick individual hours and expenses' }).click();
    const composer = page.locator('[data-invoice-composer]:visible');
    await composer.locator('[data-composer-edit-source="' + expense.id + '"]').click();
    const sheet = page.locator('[data-project-record-edit-sheet="expenses"]:visible');
    const form = sheet.locator('[data-owner-expense-edit]');
    await expect(form.locator('[data-owner-expense-amount]')).toHaveValue('8.75');
    await expect(form.locator('[data-owner-expense-currency]')).toHaveValue('EUR');
    await form.locator('[data-owner-expense-currency]').selectOption('USD');
    await form.locator('[data-owner-expense-amount]').fill('9.25');
    await form.locator('[data-owner-expense-vendor]').fill('New transport vendor');
    await form.locator('[data-owner-expense-description]').fill('Updated receipt description');
    await form.locator('[data-owner-expense-edit-submit]').click();
    await expect(sheet).not.toBeVisible();
    expect(original()).toMatchObject({
      currency: 'USD',
      amount_minor: 925,
      vendor: 'New transport vendor',
      description: 'Updated receipt description',
      commercial_classification_state: 'unclassified',
      finance_approved_at: null,
      fx_rate_bps: null,
    });
    await expect(composer.getByLabel('From', { exact: true })).toHaveValue(day);
    await expect(composer.getByLabel('Through (included)', { exact: true })).toHaveValue(day);
    await page.goto(portal('/expenses/' + expense.id + '?lang=en'));
    await page.getByRole('link', { name: 'USD', exact: true }).click();
    await expect(page.locator('[data-owner-expense-currency]')).toBeFocused();
  } finally {
    db.sqlite.close();
  }
});
