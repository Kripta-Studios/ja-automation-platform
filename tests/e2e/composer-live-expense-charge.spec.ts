import { expect, test } from '@playwright/test';
import { quickInvoiceSetExpenseTreatment } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';

test('individual record wizard shows receipt value separately, charges only the chosen receipt and preserves selected work', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, repo, v3, workers, owner, finance, project, day, rule } = seedInvoiceProject(
    info,
    'WIZEXP',
    18,
  );
  try {
    db.sqlite.prepare('UPDATE billing_rule SET include_expenses=1 WHERE id=?').run(rule.id);
    const worker = workers[0];
    const receipt = repo.createExpense(worker, {
      projectId: project.id,
      spentOn: day,
      vendor: 'Acceptance Meals',
      category: 'meals',
      description: 'Wizard team meals',
      currency: 'EUR',
      amountMinor: 65000n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    const version = () =>
      Number(db.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(receipt.id)!.version);
    repo.submitExpense(worker, receipt.id, version());
    quickInvoiceSetExpenseTreatment(
      { sqlite: db.sqlite, repository: repo, v3, principal: owner },
      {
        projectId: project.id,
        source: { type: 'expense', id: receipt.id, version: version() },
        treatment: 'non_billable',
        markupBps: 0,
        requestKey: 'wizard-meals-' + receipt.id,
      },
    );
    repo.operationalApproveExpense(owner, receipt.id, 'approved');
    if (
      !db.sqlite.prepare('SELECT finance_approved_at FROM expense WHERE id=?').get(receipt.id)!
        .finance_approved_at
    )
      repo.financeApproveExpense(finance, receipt.id);
    const refund = () =>
      db.sqlite
        .prepare('SELECT reimbursement_override,reimbursement_amount_minor FROM expense WHERE id=?')
        .get(receipt.id);
    await signIn(page, 'owner');
    await page.goto(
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
    const quickRow = page.locator('[data-picker-expense="' + receipt.id + '"]');
    const quickDecisions = quickRow.locator('[data-expense-decisions]');
    const quickWorker = quickDecisions.locator('[data-worker-decision]');
    await expect(quickWorker).toBeEnabled();
    const quickChoice = (await quickWorker.inputValue()) === 'yes' ? 'no' : 'yes';
    await quickWorker.selectOption(quickChoice);
    await quickDecisions.locator('[data-save-expense-decisions]').click();
    await expect.poll(() => refund()?.reimbursement_override).toBe(quickChoice === 'yes' ? 1 : 0);
    await expect(quickDecisions.locator('[data-client-decision]')).toHaveValue('no');
    await expect(quickRow.getByRole('checkbox')).not.toBeChecked();
    const before = refund();
    await page.getByRole('button', { name: 'Pick individual hours and expenses' }).click();
    const composer = page.locator('[data-invoice-composer]:visible');
    const time = composer
      .locator('.composer-record')
      .filter({ hasText: 'Acceptance comparable hourly rate' })
      .first();
    await time.getByRole('checkbox').check();
    const row = composer
      .locator('.composer-record')
      .filter({ has: page.locator('[data-composer-expense-values="' + receipt.id + '"]') });
    await expect(row.getByText('Receipt amount:', { exact: false })).toContainText('650.00');
    await expect(row.getByText('Charge to client:', { exact: false })).toContainText(/€0\.00/);
    await row.getByRole('button', { name: 'Edit allowance rates for this worker' }).click();
    const terms = composer.locator('[data-invoice-assignment-extras]');
    const assignment = db.sqlite
      .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
      .get(project.id, worker.userId)!;
    await expect(terms.locator('[data-extra-rate-worker]')).toHaveValue(String(assignment.id));
    await expect(terms.locator('[data-extra-rate-worker]')).toBeFocused();
    await expect(terms.locator('[data-extras-effective-from]')).toHaveValue(day);
    await terms.locator('summary').click();
    const decisions = row.locator('[data-expense-decisions]');
    await decisions.locator('[data-client-decision]').selectOption('yes');
    await decisions.locator('[data-save-expense-decisions]').click();
    await expect(row.getByRole('checkbox')).toBeChecked();
    await expect(time.getByRole('checkbox')).toBeChecked();
    await expect(row.getByText('Charge to client:', { exact: false })).toContainText('650.00');
    expect(refund()).toEqual(before);
    const workerChoice = decisions.locator('[data-worker-decision]');
    const nextWorkerChoice = (await workerChoice.inputValue()) === 'yes' ? 'no' : 'yes';
    await workerChoice.selectOption(nextWorkerChoice);
    await decisions.locator('[data-save-expense-decisions]').click();
    await expect
      .poll(() => Number(refund()?.reimbursement_override))
      .toBe(nextWorkerChoice === 'yes' ? 1 : 0);
    await expect(row.getByRole('checkbox')).toBeChecked();
    await expect(time.getByRole('checkbox')).toBeChecked();
    await expect(decisions.locator('[data-client-decision]')).toHaveValue('yes');
    await composer.getByRole('button', { name: 'Calculate invoice', exact: true }).click();
    await expect(composer.locator('dt', { hasText: /^Total$/ }).locator('+ dd')).toContainText(
      '700.00',
    );
    await composer.getByRole('button', { name: 'Save invoice draft' }).click();
    const edit = composer.getByRole('link', { name: /Edit invoice quantity or unit price/ });
    await expect(edit).toHaveAttribute('href', new RegExp('editSourceId=' + receipt.id));
    await edit.click();
    await expect(page.locator('#invoice-inline-editor-title')).toBeVisible();
  } finally {
    db.sqlite.close();
  }
});

test('Add expense shows the worker refund choice before Advanced and saves it separately from client billing', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, project, day, workers } = seedInvoiceProject(info, 'CAPREFUND', 19);
  try {
    await signIn(page, 'owner');
    await page.goto(
      portal(
        '/expenses?' +
          new URLSearchParams({
            action: 'record-expense',
            project: project.id,
            worker: workers[0].userId,
            date: day,
            lang: 'en',
          }),
      ),
    );
    const form = page
      .locator('form.xp-form:visible')
      .filter({ has: page.locator('[data-expense-capture-refund]') });
    await expect(form.locator('details.xp-advanced')).not.toHaveAttribute('open', '');
    await expect(form.locator('[data-expense-capture-refund]')).toBeVisible();
    const person = form.locator('[name=workerId]');
    await expect(person).toHaveValue(workers[0].userId);
    const workerName = await person.locator('option:checked').innerText();
    await expect(form.locator('[data-expense-capture-refund]')).toContainText(workerName);
    await form.locator('[name=whoPaid]').selectOption('worker');
    await form.locator('[name=reimburseWorker]').selectOption('no');
    await form.locator('[name=amount]').fill('63.00');
    await form.locator('[name=description]').fill('Captured receipt refund browser');
    await form.locator('[data-expense-save-send]').click();
    await expect
      .poll(() =>
        db.sqlite
          .prepare(
            'SELECT approval_state,reimbursement_override,commercial_classification_state FROM expense WHERE project_id=? AND description=?',
          )
          .get(project.id, 'Captured receipt refund browser'),
      )
      .toEqual({
        approval_state: 'submitted',
        reimbursement_override: 0,
        commercial_classification_state: 'unclassified',
      });
  } finally {
    db.sqlite.close();
  }
});
