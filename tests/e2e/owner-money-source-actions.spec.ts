import { expect, test } from '@playwright/test';
import { quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceIssue } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';

test('Money collected amount reconciles to payments and opens the contributing invoice', async ({
  page,
}, info) => {
  const { db, repo, v3, owner, finance, project, day, travelDay, rule } = seedInvoiceProject(
    info,
    'MONEYVALUE',
    12,
  );
  let invoiceId: string;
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
      requestKey: 'money-' + project.id,
      locale: 'en',
    });
    if (!issued.ok) throw new Error(issued.reason);
    invoiceId = issued.invoiceId;
    v3.recordPayment(finance, {
      invoiceId,
      amountMinor: 1234n,
      currency: 'EUR',
      receivedAt: new Date().toISOString(),
      reference: 'Money ledger fixture',
      idempotencyKey: 'money-paid-' + project.id,
    });
  } finally {
    db.sqlite.close();
  }
  await signIn(page, 'owner');
  await page.goto(portal('/finance?view=overview&period=this_year&lang=en'));
  const card = page.locator('[data-money-metric="collected"][href*="currency=EUR"]');
  const displayed = await card.locator('strong').first().innerText();
  await card.click();
  const total = page.locator('[data-money-activity-total]');
  await expect(total).toContainText(displayed);
  const lines = page.locator('[data-money-activity-row]');
  const sum = await lines.evaluateAll((rows) =>
    rows.reduce((s, r) => s + BigInt(r.getAttribute('data-amount-minor')!), 0n).toString(),
  );
  await expect(total).toHaveAttribute('data-money-activity-total', sum);
  const payment = page
    .locator('[data-money-activity-row="' + invoiceId + '"]')
    .filter({ hasText: 'Money ledger fixture' });
  await expect(payment).toHaveAttribute('data-amount-minor', '1234');
  await payment.getByRole('link').last().click();
  await expect(page).toHaveURL(new RegExp(invoiceId + '.*#invoice-payment-history$'));

  await page.goto(portal('/finance?view=overview&period=this_year&lang=en&open=profit&by=project&currency=EUR'));
  const row=page.locator('[data-finance-row="'+project.id+'"]');
  await row.locator('[data-finance-value="profit"]').click();
  await expect(page.locator('[data-row-calculation]')).toBeVisible();
  const response=page.waitForResponse(r=>r.url().includes('/api/finance/lines?') && new URL(r.url()).searchParams.get('side')==='income');
  await row.locator('[data-finance-value="income"]').click();
  expect((await response).ok()).toBe(true);
  const calculation=page.locator('[data-finance-calculation="'+project.id+'"]');
  const group=calculation.locator('[data-finance-group]').first();
  await group.getByRole('button').first().click();
  const fact=group.locator('.calculation__days a').last();
  await expect(fact).toBeVisible();
  const sourceUrl=await fact.getAttribute('href');
  await fact.click();
  await expect(page).toHaveURL(new URL(sourceUrl!,portal()).href);
});
