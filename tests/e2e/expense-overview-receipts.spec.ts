import { expect, test, type TestInfo } from '@playwright/test';
import { quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import {
  quickInvoiceIssue,
  quickInvoiceSetExpenseTreatment,
} from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';

function seedReceipts(info: TestInfo, index = info.project.name === 'desktop' ? 32 : 33) {
  const { db, repo, v3, owner, workers, finance, project, rule } = seedInvoiceProject(
    info,
    'EXPVIEW',
    index,
  );
  const context = { sqlite: db.sqlite, repository: repo, v3, principal: owner };
  function add(
    vendor: string,
    category: Parameters<typeof repo.createExpense>[1]['category'],
    currency: string,
    amount: bigint,
    bill: boolean,
  ) {
    const expense = repo.createExpense(
      owner,
      {
        projectId: project.id,
        spentOn: bill ? '2026-12-01' : '2026-12-02',
        vendor,
        category,
        currency,
        amountMinor: amount,
        whoPaid: 'worker',
        receiptRequired: false,
        description: vendor + ' source',
      },
      workers[0].userId,
    );
    repo.submitExpense(workers[0], expense.id, expense.version);
    if (bill) {
      const current = db.sqlite.prepare('select version from expense where id=?').get(expense.id)!;
      quickInvoiceSetExpenseTreatment(context, {
        projectId: project.id,
        source: { type: 'expense', id: expense.id, version: Number(current.version) },
        treatment: 'reimbursable',
        markupBps: 0,
        requestKey: 'expense-overview-' + expense.id,
      });
    }
    repo.operationalApproveExpense(owner, expense.id, 'approved');
    if (
      bill &&
      !db.sqlite.prepare('select finance_approved_at from expense where id=?').get(expense.id)
        ?.finance_approved_at
    )
      repo.financeApproveExpense(finance, expense.id);
    return expense.id;
  }
  try {
    const sent = [
      add('Overview transport', 'ground_transport', 'EUR', 6300n, true),
      add('Overview parking', 'parking', 'EUR', 700n, true),
      add('Overview equipment', 'tools', 'EUR', 7000n, true),
    ];
    const issuer = db.sqlite
      .prepare('select legal_entity_id from billing_rule where id=?')
      .get(rule.id)!;
    const expenseRule = repo.createBillingRule(finance, {
      projectId: project.id,
      legalEntityId: String(issuer.legal_entity_id),
      streamType: 'expense',
      cadenceType: 'custom',
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
    });
    const scope = {
      projectId: project.id,
      billingRuleId: expenseRule.id,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-01',
    };
    const preview = quickInvoicePreview(context, scope);
    expect(
      preview.totalMinor,
      JSON.stringify({
        state: preview.state,
        attention: preview.attention,
        groups: preview.groups,
      }),
    ).toBe('14000');
    const issued = quickInvoiceIssue(context, {
      ...scope,
      expectedTotalMinor: preview.totalMinor,
      requestKey: 'overview-sent-' + project.id,
      locale: 'en',
    });
    if (!issued.ok) throw new Error('Could not issue synthetic receipt invoice: ' + issued.reason);
    db.sqlite
      .prepare("update invoice set state='sent', sent_at=? where id=?")
      .run('2026-12-02T12:00:00Z', issued.invoiceId);
    const usd = add('Overview USD meal ' + project.id, 'meals', 'USD', 12000n, false);
    const eur = add('Overview EUR meal', 'meals', 'EUR', 15000n, false);
    return { db, repo, v3, finance, project, sent, usd, eur, invoiceId: issued.invoiceId };
  } catch (error) {
    db.sqlite.close();
    throw error;
  }
}

test('worker opens their draft in the capture form and an approved receipt on its detail page', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, repo, project, workers, owner } = seedInvoiceProject(info, 'WORKEREXP', 29);
  try {
    const newExpense = (vendor: string) =>
      repo.createExpense(workers[0], {
        projectId: project.id,
        spentOn: '2026-12-03',
        vendor,
        category: 'meals',
        currency: 'EUR',
        amountMinor: 1200n,
        whoPaid: 'worker',
        receiptRequired: false,
        description: vendor + ' source',
      });
    const draft = newExpense('Worker-owned draft');
    const approved = newExpense('Worker-approved meal');
    repo.submitExpense(workers[0], approved.id, approved.version);
    repo.operationalApproveExpense(owner, approved.id, 'approved');
    await signIn(page, 'worker');
    await page.goto(portal('/expenses?lang=en'));
    await page.locator('[data-expense-row-amount="' + draft.id + '"]').click();
    const capture = page.locator('[data-expense-entry-surface]');
    await expect(capture.locator('[name=description]')).toHaveValue('Worker-owned draft source');
    await capture.locator('[name=description]').fill('Worker updated draft');
    await capture.getByRole('button', { name: 'Save changes' }).click();
    await expect(capture).toBeHidden();
    expect(
      db.sqlite.prepare('select description,approval_state from expense where id=?').get(draft.id),
    ).toMatchObject({
      description: 'Worker updated draft',
      approval_state: 'draft',
    });
    await page.locator('[data-expense-row-amount="' + approved.id + '"]').click();
    await expect(page).toHaveURL(new RegExp('/expenses/' + approved.id));
    const receiptAmount = page.locator('[data-expense-amount-source]');
    await receiptAmount.locator('summary').press('Enter');
    await expect(receiptAmount).toContainText('Worker-approved meal');
    await expect(receiptAmount).toContainText('2026-12-03');
    await expect(page.locator('[data-owner-expense-edit]')).toHaveCount(0);
  } finally {
    db.sqlite.close();
  }
});

test('owner can select all five approved receipts and operate on eligible rows from the open expense overview', async ({
  page,
}, info) => {
  test.skip(!['phone-360', 'desktop'].includes(info.project.name));
  const { db, project, sent, eur, usd, invoiceId } = seedReceipts(info);
  try {
    await signIn(page, 'owner');
    const params = new URLSearchParams({
      view: 'overview',
      period: 'custom',
      from: '2026-12-01',
      to: '2026-12-06',
      group: 'project',
      project: project.id,
      lang: 'en',
    });
    await page.goto(portal('/expenses?' + params));
    const overviewUrl = page.url();
    await page.goto(portal('/projects/' + project.id + '?tab=expenses&lang=en'));
    const projectBreakdown = page.locator('[data-project-client-expense-breakdown]');
    await expect(projectBreakdown.locator('summary')).toContainText('140.00');
    await projectBreakdown.locator('summary').press('Enter');
    await expect(projectBreakdown.getByRole('link')).toHaveCount(3);
    await projectBreakdown.locator('a[href*="' + sent[0] + '"]').click();
    await expect(page).toHaveURL(new RegExp('/expenses/' + sent[0]));
    await page.goto(overviewUrl);
    await page.locator('[data-expense-total-currency="USD"]').click();
    await expect(page.locator('[data-expense-overview-count]')).toContainText('1');
    await expect(page.locator('a[download]').first()).toHaveAttribute('href', /currency=USD/);
    await page.locator('[data-expense-status-filter="approved"]').click();
    await expect(page).toHaveURL(/status=approved/);
    await page.locator('[data-expense-overview-group] > a').click();
    const sourceAmount = page.locator('[data-expense-row-amount="' + usd + '"]');
    await sourceAmount.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-owner-expense-currency]')).toHaveValue('USD');
    await page.keyboard.press('Escape');
    await page.locator('[data-expense-clear-currency]').click();
    await expect(page.locator('[data-expense-overview-count]')).toContainText('5');
    await page.locator('[data-expense-overview-group] > a').click();
    const group = page.locator('[data-expense-overview-group]');
    const rows = group.locator('.ov-items li');
    const selectAll = group.locator('.ov-bulk-options input');
    await expect(selectAll).toHaveAccessibleName(/select all.*5/i);
    await selectAll.check();
    await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(5);
    await expect(rows.locator('a[href*="' + invoiceId + '"]').first()).toBeVisible();
    const bar = page.locator('[data-expense-bulk-bar]');
    await expect(bar.locator('[data-expense-bulk-op="classify"]')).toContainText('2');
    await bar.locator('[data-expense-bulk-op="classify"]').click();
    await bar.getByLabel('Charge the client').selectOption('no');
    await bar.locator('[data-expense-bulk-refund]').selectOption('no');
    const apply = bar.locator('[data-expense-bulk-apply]');
    await expect(apply).toContainText('2');
    const posted = page.waitForRequest(
      (req) => req.method() === 'POST' && req.url().endsWith('/expenses/owner-controls/batch'),
    );
    await apply.click();
    const request = await posted;
    expect(
      request
        .postDataJSON()
        .items.map((item: { id: string }) => item.id)
        .sort(),
    ).toEqual([usd, eur].sort());
    await expect
      .poll(
        () =>
          db.sqlite
            .prepare(
              "select count(*) n from expense where id in (?,?) and client_treatment='non_billable' and billing_treatment='internal_non_billable' and reimbursement_override=0",
            )
            .get(eur, usd)?.n,
      )
      .toBe(2);
    await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(3);
    expect(
      db.sqlite
        .prepare(
          'select count(*) n from invoice_source where invoice_id=? and source_id in (?,?,?)',
        )
        .get(invoiceId, ...sent)?.n,
    ).toBe(3);

    const filteredOverview = page.url();
    await group.locator('[data-expense-row-open="' + eur + '"]').click();
    const sheet = page.locator('[data-project-record-edit-sheet="expenses"]');
    const edit = sheet.locator('[data-owner-expense-edit]');
    await expect(edit.locator('[data-owner-expense-vendor]')).toHaveValue('Overview EUR meal');
    await expect(edit.locator('[data-owner-expense-currency]')).toHaveValue('EUR');
    await expect(edit.locator('[data-owner-expense-amount]')).toHaveValue(/^150(?:\.00)?$/);
    await edit.locator('[data-owner-expense-vendor]').fill('Overview updated meal ' + project.id);
    await edit.locator('[data-owner-expense-description]').fill('Updated meal receipt');
    await edit.locator('[data-owner-expense-use-quantity]').check();
    await edit.locator('[data-owner-expense-quantity]').fill('3');
    await edit.locator('[data-owner-expense-unit]').fill('55');
    await edit.locator('[data-owner-expense-edit-submit]').click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(filteredOverview);
    expect(
      db.sqlite
        .prepare('select vendor,description,currency,amount_minor from expense where id=?')
        .get(eur),
    ).toMatchObject({
      vendor: 'Overview updated meal ' + project.id,
      description: 'Updated meal receipt',
      currency: 'EUR',
      amount_minor: 16500,
    });

    await page
      .getByRole('tab')
      .filter({ hasNotText: /overview/i })
      .click();
    const captureRow = page.locator('[data-expense-row-open="' + eur + '"]');
    const week = page.locator('.xp-week').filter({ has: captureRow });
    const person = week.locator('.xp-person').filter({ has: captureRow });
    const breakdown = page.locator('.xp-breakdown-list:visible');
    await week.locator('.xp-week-head button.xp-total').click();
    await expect(
      breakdown.getByRole('button', { name: 'Overview updated meal ' + project.id }),
    ).toContainText('165.00');
    await page.keyboard.press('Escape');
    await expect(breakdown).toBeHidden();
    await person.locator('button.xp-person-name').click();
    await breakdown.getByRole('button', { name: 'Overview USD meal ' + project.id }).click();
    await expect(edit.locator('[data-owner-expense-currency]')).toHaveValue('USD');
    await expect(edit.locator('[data-owner-expense-amount]')).toHaveValue(/^120(?:\.00)?$/);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await page.locator('[data-expense-row-edit="' + eur + '"]').click();
    await expect(edit.locator('[data-owner-expense-vendor]')).toHaveValue(
      'Overview updated meal ' + project.id,
    );
    const manage = sheet.locator('#owner-expense-manage');
    await expect(manage).toHaveAttribute('open', '');
    page.once('dialog', (dialog) => dialog.accept());
    await manage.locator('[data-owner-expense-delete]').click();
    await expect(sheet).toBeHidden();
    await expect(captureRow).toHaveCount(0);
  } finally {
    db.sqlite.close();
  }
});

test('owner corrects a linked receipt and prepares its credit while preserving the original issued invoice', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, repo, v3, finance, sent, invoiceId } = seedReceipts(info, 42);
  try {
    const id = sent[1]!;
    v3.recordReimbursement(finance, { expenseId: id, reference: 'Synthetic parking refund' });
    repo.recordPayment(finance, {
      invoiceId,
      amountMinor: 3000n,
      currency: 'EUR',
      receivedAt: new Date().toISOString(),
      reference: 'Synthetic client transfer',
      idempotencyKey: 'linked-expense-payment-' + id,
    });
    await signIn(page, 'owner');
    await page.goto(portal('/expenses/' + id + '?lang=en#owner-expense-edit'));
    const controls = page.locator('[data-owner-expense-controls]');
    const edit = controls.locator('[data-owner-expense-edit]');
    await expect(edit.locator('[data-owner-expense-amount]')).toBeVisible();
    await edit.locator('[data-owner-expense-amount]').fill('9');
    await edit.locator('[data-correct-worker-entitlement]').fill('4');
    await expect(
      edit.locator('output').filter({ hasText: 'Recoverable from the worker' }),
    ).toContainText('€3.00');
    await edit.locator('[data-owner-expense-edit-submit]').click();
    const history = controls.locator('[data-expense-source-history]');
    await expect(history).toBeVisible();
    await history.locator('summary').click();
    await expect(history).toContainText('€7.00');
    await expect(history).toContainText('€9.00');
    const adjustments = controls.locator('[data-expense-adjustments]');
    if (
      !(await adjustments
        .locator('summary')
        .evaluate((el) => (el.parentElement as HTMLDetailsElement).open))
    )
      await adjustments.locator('summary').click();
    const charge = adjustments.locator('[data-expense-client-correction="' + invoiceId + '"]');
    await expect(charge.locator('[data-original-client-charge]')).toHaveText('€7.00');
    await expect(charge.locator('[data-current-client-charge]')).toHaveText('€7.00');
    await expect(charge.locator('[data-invoice-collected]')).toHaveText('€30.00');
    await expect(charge.locator('[data-invoice-outstanding]')).toHaveText('€110.00');
    await charge.locator('[data-clear-client-charge]').click();
    await expect(charge.locator('output')).toContainText('€7.00');
    await charge.locator('[data-create-expense-adjustment]').click();
    const draft = charge.locator('[data-expense-adjustment-draft]');
    await expect(draft).toBeVisible();
    const original = db.sqlite
      .prepare('select total_minor,state from invoice where id=?')
      .get(invoiceId);
    expect(String(original?.total_minor)).toBe('14000');
    expect(original?.state).toBe('partially_paid');
    await draft.click();
    await expect(page).toHaveURL(/billing\/invoices\//);
    const draftId = new URL(page.url()).pathname.split('/').pop()!;
    const adjustment = db.sqlite
      .prepare('select total_minor,state from invoice where id=?')
      .get(draftId);
    expect(String(adjustment?.total_minor)).toBe('-700');
    expect(adjustment?.state).toBe('draft');
    const removed = sent[2]!;
    await page.goto(portal('/expenses/' + removed + '?lang=en#owner-expense-edit'));
    const manage = controls.locator('#owner-expense-manage');
    if (!(await manage.evaluate((el) => (el as HTMLDetailsElement).open)))
      await manage.locator('summary').click();
    page.once('dialog', (dialog) => dialog.accept());
    await manage.locator('[data-owner-expense-delete]').click();
    await expect(controls.locator('[data-expense-source-history]')).toContainText(
      'Removed from current expenses',
    );
    await expect(controls.locator('[data-expense-source-history]')).toContainText('€70.00');
    await expect(
      controls.locator(
        '[data-expense-client-correction="' + invoiceId + '"] [data-current-client-charge]',
      ),
    ).toHaveText('€70.00');
    expect(
      db.sqlite
        .prepare(
          "select 1 from invoice_source where invoice_id=? and source_type='expense' and source_id=?",
        )
        .get(invoiceId, removed),
    ).toBeTruthy();
  } finally {
    db.sqlite.close();
  }
});

test('owner opens a submitted receipt from its approval amount without deciding it', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, repo, project, workers } = seedInvoiceProject(info, 'APPRECEIPT', 48);
  try {
    const item = repo.createExpense(workers[0], {
      projectId: project.id,
      spentOn: '2026-12-03',
      category: 'meals',
      vendor: 'Approval amount link',
      description: 'Opened through approval queue',
      currency: 'EUR',
      amountMinor: 1750n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    repo.submitExpense(workers[0], item.id, item.version);
    await signIn(page, 'owner');
    await page.goto(portal('/approvals?lang=en&tab=expenses&project=' + project.id));
    await page.locator('[data-approval-group] .aq-group-toggle').first().click();
    const amount = page.locator('[data-approval-expense-amount="' + item.id + '"]');
    await expect(amount).toContainText('17.50');
    await amount.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp('/expenses/' + item.id));
    expect(
      db.sqlite.prepare('select approval_state from expense where id=?').get(item.id)
        ?.approval_state,
    ).toBe('submitted');
  } finally {
    db.sqlite.close();
  }
});
