import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';
import { runArtifactJobs } from '@ja/reporting';
import { ExpenseInvoiceSettingsRepository } from '@ja/database';
import { readE2EFixturePointer } from './environment.js';
import { quickInvoiceSetExpenseTreatment } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
test('Owner reviews and sends both linked invoice emails with different recipients', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(80000);
  const { db, repo, v3, finance, workers, owner, project, day, travelDay } = seedInvoiceProject(
    info,
    'PAIR',
  );
  try {
    const arrangement = new ExpenseInvoiceSettingsRepository(db.sqlite, repo).setProjectMode(
      owner,
      { projectId: project.id, mode: 'separate' },
    );
    const setAddress = db.sqlite.prepare(
      'update billing_rule set recipient_email=?,billing_contact_id=null where id=?',
    );
    const laborAddress = 'hours@example.test',
      expenseAddress = 'expenses@example.test';
    setAddress.run(laborAddress, arrangement.laborRuleId);
    setAddress.run(expenseAddress, arrangement.expenseRuleId);
    const expense = repo.createExpense(workers[0], {
      projectId: project.id,
      spentOn: '2026-07-01',
      vendor: 'Pair vendor',
      category: 'hotel',
      description: 'Linked email example',
      currency: 'EUR',
      amountMinor: 4000n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    const version = () =>
      db.sqlite.prepare('select version from expense where id=?').get(expense.id).version;
    repo.submitExpense(workers[0], expense.id, version());
    quickInvoiceSetExpenseTreatment(
      { sqlite: db.sqlite, repository: repo, v3, principal: owner },
      {
        projectId: project.id,
        source: { type: 'expense', id: expense.id, version: version() },
        treatment: 'non_billable',
        markupBps: 0,
        requestKey: 'qa-pair-' + expense.id,
      },
    );
    repo.operationalApproveExpense(owner, expense.id, 'approved');
    if (
      !db.sqlite.prepare('select finance_approved_at from expense where id=?').get(expense.id)
        .finance_approved_at
    )
      repo.financeApproveExpense(finance, expense.id);
    await signIn(page, 'owner');
    await page.goto(
      portal(
        '/billing?newInvoice=1&project=' +
          project.id +
          '&periodStart=' +
          day +
          '&periodEnd=' +
          travelDay +
          '&billingRuleId=' +
          arrangement.laborRuleId +
          '&lang=en',
      ),
    );
    await expect(page.locator('[data-quick-invoice-expenses-separate]')).toBeChecked();
    const picker = page.locator('[data-picker-expense="' + expense.id + '"]');
    const included = picker.getByRole('checkbox');
    await expect(included).not.toBeChecked();
    await expect(picker).toContainText(/outside/i);
    await included.click();
    await expect(included).toBeChecked();
    expect(
      db.sqlite.prepare('SELECT billing_treatment FROM expense WHERE id=?').get(expense.id),
    ).toMatchObject({ billing_treatment: 'reimbursable_at_cost' });
    await page.locator('[data-quick-invoice-issue]').click();
    await page.locator('[data-quick-invoice-issue-confirm]').click();
    const pane = page.locator('[data-quick-invoice-email-pair]');
    await expect(pane).toBeVisible({ timeout: 20000 });
    await expect
      .poll(
        () =>
          db.sqlite
            .prepare("select count(*) n from invoice where project_id=? and state='issued'")
            .get(project.id).n,
      )
      .toBe(2);
    expect(
      db.sqlite
        .prepare(
          "SELECT count(*) n FROM invoice_source JOIN invoice ON invoice.id=invoice_source.invoice_id WHERE source_type='expense' AND source_id=? AND invoice.state='issued'",
        )
        .get(expense.id)?.n,
    ).toBe(1);
    runArtifactJobs({
      documentRoot: readE2EFixturePointer().documentRoot,
      repository: { createInvoiceDraftFromJob: () => undefined },
      v3,
    });
    const panesOrError = pane.locator('details,[role=alert]').first();
    await expect(panesOrError).toBeVisible();
    if (await pane.getByRole('button', { name: 'Try again' }).isVisible()) {
      const retry = page.waitForResponse(
        (r) => r.url().includes('/invoices/email-pair') && r.request().method() === 'GET',
      );
      await pane.getByRole('button', { name: 'Try again' }).click();
      const res = await retry;
      expect(res.ok(), await res.text()).toBe(true);
    }
    const panels = pane.locator('details');
    await expect(panels).toHaveCount(2);
    for (const address of [laborAddress, expenseAddress]) {
      const item = panels.filter({ hasText: address });
      await expect(item).toHaveCount(1);
      const num = await item.locator('summary').innerText();
      await expect(item).toContainText(num + '.pdf');
    }
    const events = db.sqlite.prepare(
      "select json_extract(payload_json,'$.recipient') as address from outbox_event where topic='invoice.email.requested' and aggregate_id in (select id from invoice where project_id=?) order by address",
    );
    expect(events.all(project.id)).toHaveLength(0);
    await pane.getByRole('button', { name: 'Send both', exact: true }).click();
    await expect(pane.getByRole('status')).toBeVisible();
    expect(events.all(project.id).map((e) => e.address)).toEqual([expenseAddress, laborAddress]);
  } finally {
    db.sqlite.close();
  }
});
