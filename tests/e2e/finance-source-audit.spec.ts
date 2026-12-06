import { expect, test } from '@playwright/test';
import { seedInvoiceProject } from './support/invoice-browser-project.js';
import { e2eCredentials, portal } from './auth.js';
import { quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceIssue } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';

test('finance amounts open an issued credit note and the frozen report cost calculation', async ({
  page,
}, info) => {
  const { db, repo, v3, owner, project, day, travelDay, rule } = seedInvoiceProject(
    info,
    'MONEYGAP',
    11,
  );
  let invoice: string, credit: string, report: string;
  try {
    const context = { sqlite: db.sqlite, repository: repo, v3, principal: owner };
    const scope = {
      projectId: project.id,
      billingRuleId: rule.id,
      periodStart: day,
      periodEnd: travelDay,
    };
    const preview = quickInvoicePreview(context, scope);
    const issued = quickInvoiceIssue(context, {
      ...scope,
      expectedTotalMinor: preview.totalMinor,
      requestKey: 'gap-' + project.id,
      locale: 'en',
    });
    if (!issued.ok) throw new Error(issued.reason);
    invoice = issued.invoiceId;
    credit = repo.createInvoiceAdjustment(owner, {
      originalInvoiceId: invoice,
      adjustmentType: 'credit',
      amountMinor: 1250n,
      reason: 'Synthetic receipt adjustment',
      idempotencyKey: 'gapcredit-' + project.id,
    }).id;
    repo.approveInvoiceDraft(owner, credit);
    repo.issueInvoice(owner, credit, 'en');
    const frozen = v3.refreshAndQueuePeriodReports(owner, {
      projectId: project.id,
      periodStart: day,
      periodEnd: travelDay,
    }).reports.find((snapshot) => snapshot.audience === 'internal');
    if (!frozen) throw new Error('Expected the internal report for the invoiced project');
    report = frozen.id;
  } finally {
    db.sqlite.close();
  }
  const login = await page.request.post(portal('/api/auth/sign-in/email'), {
    headers: { origin: new URL(portal()).origin },
    data: e2eCredentials.owner,
  });
  expect(login.ok()).toBe(true);
  await page.goto(portal('/ledger?lang=en'), { waitUntil: 'domcontentloaded' });
  await page.locator('[data-payments-credits="EUR"]').click();
  const subset = page.locator('[data-payments-breakdown="EUR"]');
  await expect(subset.locator('a[href*="' + credit + '"]').last()).toContainText('12.50');
  await expect(subset.locator('a[href*="' + invoice + '"]')).toHaveCount(0);
  const source = page.locator('[data-open-invoice="' + invoice + '"]');
  await source.locator('[data-open-balance]').click();
  const notes = source.locator('[data-applied-credit-sources]');
  await notes.locator('summary').click();
  const linked = notes.locator('a[href*="' + credit + '"]');
  await expect(linked).toContainText('12.50');
  await linked.click();
  await expect(page).toHaveURL(new RegExp(credit + '.*#invoice-line-items$'), { timeout: 120_000 });
  await page.goto(portal('/reports/period/' + report + '?lang=en'), { waitUntil: 'domcontentloaded' });
  const entry = page.locator('[data-snapshot-time-row]').first();
  await entry.locator('summary').click();
  await expect(entry.locator('a[href*="/time/"]')).toBeVisible();
  for (const metric of ['cost', 'profit', 'candidate', 'invoiced']) {
    const detail = page.locator('[data-report-money="' + metric + '"]');
    await detail.locator('summary').click();
    const lines = detail.locator('li[data-source-minor]');
    const sum = await lines.evaluateAll((arr) =>
      arr.reduce((s, e) => s + BigInt(e.getAttribute('data-source-minor')!), 0n).toString(),
    );
    await expect(detail.locator('[data-report-money-total]')).toHaveAttribute(
      'data-report-money-total',
      sum,
    );
  }
});
