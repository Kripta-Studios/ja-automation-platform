import { expect, test } from '@playwright/test';
import { quickInvoiceSetExpenseTreatment } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';

test('a sent receipt can be charged again only after confirmation and the original stays unchanged', async ({
  page: manual,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(180000);
  const { db, repo, v3, project, rule, workers, owner, finance } = seedInvoiceProject(
    info,
    'RPTCHG',
    17,
  );
  try {
    const day = '2026-10-12';
    db.sqlite.prepare('UPDATE billing_rule SET include_expenses=1 WHERE id=?').run(rule.id);
    const receipt = repo.createExpense(workers[0], {
      projectId: project.id,
      spentOn: day,
      vendor: 'Test repeat vendor',
      category: 'hotel',
      description: 'Synthetic repeat expense',
      currency: 'EUR',
      amountMinor: 10000n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    const version = () =>
      Number(db.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(receipt.id)!.version);
    repo.submitExpense(workers[0], receipt.id, version());
    quickInvoiceSetExpenseTreatment(
      { sqlite: db.sqlite, repository: repo, v3, principal: owner },
      {
        projectId: project.id,
        source: { type: 'expense', id: receipt.id, version: version() },
        treatment: 'reimbursable',
        markupBps: 0,
        requestKey: 'repeat-receipt-treatment-' + receipt.id,
      },
    );
    repo.operationalApproveExpense(owner, receipt.id, 'approved');
    if (
      !db.sqlite.prepare('SELECT finance_approved_at FROM expense WHERE id=?').get(receipt.id)!
        .finance_approved_at
    )
      repo.financeApproveExpense(finance, receipt.id);
    const scope = {
      projectId: project.id,
      billingRuleId: rule.id,
      periodStart: day,
      periodEnd: day,
    };
    const invoice = repo.createSelectedInvoiceDraft(owner, {
      ...scope,
      sources: [{ type: 'expense', id: receipt.id, version: version() }],
      requestKey: 'repeat-source-' + receipt.id,
    });
    repo.approveInvoiceDraft(finance, invoice.id);
    repo.issueInvoice(finance, invoice.id, 'en');
    db.sqlite
      .prepare("UPDATE invoice SET state='sent' WHERE id=? AND state='issued'")
      .run(invoice.id);
    const issued = () =>
      db.sqlite
        .prepare('SELECT state,invoice_number,snapshot_json,total_minor FROM invoice WHERE id=?')
        .get(invoice.id)!;
    const before = issued();
    expect(before.state).toBe('sent');
    await signIn(manual, 'owner');
    await manual.goto(
      portal(
        '/billing?' +
          new URLSearchParams({
            newInvoice: '1',
            project: project.id,
            billingRuleId: rule.id,
            periodStart: day,
            periodEnd: day,
            lang: 'en',
          }),
      ),
    );
    await manual.getByRole('button', { name: 'Pick individual hours and expenses' }).click();
    const composer = manual.locator('[data-invoice-composer]:visible');
    const handoff = composer.locator('[data-composer-quick-record="' + receipt.id + '"]');
    await expect(handoff).toHaveText('Review additional charge in Quick invoice');
    await expect(handoff.locator('xpath=ancestor::article[1]').getByRole('checkbox').first()).toBeDisabled();
    const opened = manual.waitForEvent('popup');
    await handoff.click();
    const page = await opened;
    await expect(page.locator('[data-quick-invoice-from]')).toHaveValue(day);
    await expect(page.locator('[data-quick-invoice-to]')).toHaveValue(day);
    const row = page.locator('[data-picker-expense="' + receipt.id + '"]');
    await expect(row).toBeFocused();
    const toggle = row.locator('[data-repeat-receipt]');
    const confirm = row.getByRole('button', { name: 'Confirm additional charge' });
    await toggle.click();
    await expect(row.locator('[data-confirm-repeat-receipt]')).toContainText(
      String(before.invoice_number),
    );
    await expect(row.locator('[data-confirm-repeat-receipt]')).toContainText(/sent/i);
    await expect(row.locator('[data-confirm-repeat-receipt]')).toContainText(/100[.,]00/);
    await row.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await confirm.click();
    await expect(page.locator('[data-quick-invoice-shown-total="10000"]')).toBeVisible();
    await page
      .locator('[data-quick-invoice-repeat-selections]')
      .getByRole('button', { name: 'Remove charge' })
      .click();
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await confirm.click();
    await expect(page.locator('[data-quick-invoice-shown-total="10000"]')).toBeVisible();
    await page.locator('[data-quick-invoice-create]').click();
    await expect(page).toHaveURL(/billing\/invoices\/[^/?]+/);
    const copy = new URL(page.url()).pathname.split('/').pop()!;
    expect(copy).not.toBe(invoice.id);
    expect(
      db.sqlite.prepare('SELECT state,total_minor FROM invoice WHERE id=?').get(copy),
    ).toMatchObject({ state: 'draft', total_minor: 10000 });
    expect(
      db.sqlite
        .prepare(
          "SELECT invoice_id FROM invoice_source WHERE source_type='expense' AND source_id=?",
        )
        .all(receipt.id),
    ).toEqual([{ invoice_id: invoice.id }]);
    expect(issued()).toEqual(before);
  } finally {
    db.sqlite.close();
  }
});
