import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  recordCurrencyConversion,
  SupplierExpenseRuleRepository,
  SupplierWorkforceRepository,
} from '@ja/database';
import { e2eCredentials, portal } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';
import { liveSessionPrincipal } from './support/live-session.js';

test('finance follows receipt conversion and supplier pay contributions to their exact records', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, repo, v3, owner, finance, project, day } = seedInvoiceProject(info, 'FXSUP', 24);
  const workerId = randomUUID();
  let foreignId: string, receiptId: string, timeId: string, supplierId: string;
  try {
    const now = new Date().toISOString();
    db.sqlite
      .prepare(
        `INSERT INTO user(id,name,email,email_verified,role,status,mfa_enrolled,created_at,updated_at)
      VALUES(?,?,?,1,'worker','active',0,?,?)`,
      )
      .run(workerId, 'Supplier source audit worker', workerId + '@fixture.test', now, now);
    const worker = liveSessionPrincipal(db.sqlite, repo, workerId);
    repo.assignWorker(owner, { projectId: project.id, workerId, startsOn: '2026-01-01' });
    v3.createCompensationRule(finance, {
      projectId: project.id,
      workerId,
      currency: 'EUR',
      ruleType: 'Hourly',
      rateMinor: 2400n,
      overtimeMethod: 'NONE',
      travelMethod: 'BASE',
      effectiveFrom: '2026-01-01',
    });
    const time = repo.createTimeEntry(worker, {
      projectId: project.id,
      workDate: day,
      category: 'regular',
      minutes: 90,
      summary: 'Supplier source audit hours',
    });
    timeId = time.id;
    repo.submitTime(worker, time.id, time.version);
    repo.operationalApproveTime(owner, time.id, 'approved');
    new SupplierExpenseRuleRepository(db.sqlite).setProjectRule(owner, {
      projectId: project.id,
      effectiveFrom: day,
      carrier: 'supplier',
    });
    const receipt = repo.createExpense(worker, {
      projectId: project.id,
      spentOn: day,
      category: 'parking',
      vendor: 'Supplier source audit',
      description: 'Parking for supplier visit',
      currency: 'EUR',
      amountMinor: 850n,
      whoPaid: 'company_card',
      receiptRequired: false,
    });
    receiptId = receipt.id;
    repo.submitExpense(worker, receipt.id, receipt.version);
    repo.operationalApproveExpense(owner, receipt.id, 'approved');
    const foreign = repo.createExpense(worker, {
      projectId: project.id,
      spentOn: day,
      category: 'parking',
      vendor: 'FX source audit',
      description: 'Parking paid in dollars',
      currency: 'USD',
      amountMinor: 1250n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    foreignId = foreign.id;
    recordCurrencyConversion(db.sqlite, finance, {
      sourceKind: 'expense',
      sourceId: foreign.id,
      targetCurrency: 'EUR',
      rate: '0.8',
      rateSource: 'manual',
      expectedCurrentId: null,
      idempotencyKey: 'audit-' + foreign.id,
    });
    supplierId = new SupplierWorkforceRepository(db.sqlite).createSupplier(owner, {
      name: 'Audit supplier ' + workerId,
    }).id;
    db.sqlite
      .prepare(
        "INSERT INTO supplier_user_profile(user_id,supplier_id,profile,created_at,updated_at) VALUES(?,?,'external_technician',?,?)",
      )
      .run(workerId, supplierId, now, now);
    db.sqlite
      .prepare(
        "INSERT INTO supplier_user_profile_period(id,user_id,supplier_id,profile,starts_at,ends_at,created_at) VALUES(?,?,?,'external_technician',?,NULL,?)",
      )
      .run(randomUUID(), workerId, supplierId, '2026-01-01T00:00:00Z', now);
  } finally {
    db.sqlite.close();
  }
  const login = await page.request.post(portal('/api/auth/sign-in/email'), {
    headers: { origin: new URL(portal()).origin },
    data: e2eCredentials.owner,
  });
  expect(login.ok()).toBe(true);
  const conversions = portal(
    '/finance/conversions?status=converted&lang=en&q=' + encodeURIComponent('FX source audit'),
  );
  await page.goto(conversions);
  const row = page.locator('[data-conversion-row="' + foreignId + '"]');
  await row.getByRole('link', { name: /10\.00/ }).click();
  await expect(page.locator('[data-conversion-selected="' + foreignId + '"]')).toBeVisible();
  await row.getByRole('link', { name: /12\.50/ }).click();
  await expect(page).toHaveURL(new RegExp('/expenses/' + foreignId));
  const supplier = portal(
    '/finance/subcontractors?lang=en&payee=supplier%3A' + supplierId + '&week=' + day,
  );
  await page.goto(supplier);
  const total = page.locator('[data-supplier-total-sources="EUR"]');
  await expect(total.locator('summary')).toContainText('36.00');
  await total.locator('summary').click();
  await total.getByRole('link', { name: /36\.00/ }).click();
  const worker = page.locator('[data-settlement-worker="' + workerId + '"]');
  const entry = worker
    .locator('[data-settlement-entry]')
    .filter({ has: page.locator('a[href*="' + timeId + '"]') });
  await entry.getByRole('link', { name: /36\.00/ }).click();
  await expect(page).toHaveURL(new RegExp('/time/' + timeId));
  await page.goto(supplier);
  const deduction = page.locator('[data-charge-group="toDeduct"]');
  await expect(deduction.locator('summary')).toContainText('8.50');
  await deduction.locator('summary').click();
  await deduction.getByRole('link', { name: /8\.50/ }).click();
  await expect(page).toHaveURL(new RegExp('/expenses/' + receiptId));
  await page.goto(supplier);
  await page.locator('[data-settlement-expense]').getByRole('link', { name: /8\.50/ }).click();
  await expect(page).toHaveURL(new RegExp('/expenses/' + receiptId));
  await page.goto(supplier);
  await page.locator('[data-settlement-approve]').click();
  const remaining = page.locator('[data-supplier-remaining="EUR"]');
  await expect(remaining.locator('summary')).toContainText('36.00');
  const net = page.locator('[data-settlement-net] details');
  await expect(net.locator('summary')).toContainText('27.50');
  await net.locator('summary').click();
  await expect(net.getByRole('link', { name: /8\.50/ })).toHaveAttribute(
    'href',
    '#supplier-toDeduct-EUR',
  );
  await remaining.locator('summary').click();
  await remaining.getByRole('link', { name: /36\.00/ }).click();
  await expect(page).toHaveURL(/\/finance\/settlements\//);
});
