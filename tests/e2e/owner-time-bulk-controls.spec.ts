import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { createDatabase, PortalRepository, V3Repository } from '@ja/database';
import { e2eCredentials, e2eLifecycleFixturesFor, portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { liveSessionPrincipal } from './support/live-session.js';
import { e2eCostCenter } from './project-cost-center.js';
import { visibleEnglishLeftovers } from './support/visible-locale-audit.js';
import { readyToInvoiceHoursHref } from '../../apps/portal/src/lib/portal/ready-to-invoice-link.js';

/**
 * Owner request 2026-12-04 (BBS Mexico): 16 approved hours were invoiced to the client outside
 * the platform and kept showing as "Ready to invoice". The Owner opens the hours behind the
 * figure, selects them all, and removes them from billing in one step; Undo puts them back.
 */
const evidenceViewports = ['phone-360', 'phone-390', 'tablet-768', 'desktop'];
const phone = (testInfo: TestInfo) => testInfo.project.name.startsWith('phone-');

/** A disposable project of the viewport's lifecycle client with 2 x 8 h approved hours. */
function seedApprovedHours(testInfo: TestInfo, instance: number) {
  const db = createDatabase(readE2EFixturePointer().databasePath);
  try {
    const userId = (email: string) =>
      (
        db.sqlite.prepare('SELECT id FROM user WHERE email=?').get(email) as {
          id: string;
        }
      ).id;
    const repository = new PortalRepository(db.sqlite);
    const owner = liveSessionPrincipal(db.sqlite, repository, userId(e2eCredentials.owner.email));
    const workerId = userId(e2eCredentials.worker.email);
    const projectId = repository.createProject(owner, {
      clientId: e2eLifecycleFixturesFor(testInfo.project.name).client.id,
      name: `Bulk hours ${randomUUID()}`,
      costCenterCode: e2eCostCenter('QA-OWNER-BULK', 41, testInfo.project.name, instance),
      currency: 'USD',
      timezone: 'UTC',
      billingModel: 'tm',
      startDate: '2026-01-01',
    }).id;
    const status = (
      db.sqlite.prepare('SELECT status FROM project WHERE id=?').get(projectId) as {
        status: string;
      }
    ).status;
    if (status !== 'active')
      repository.transitionProject(owner, {
        projectId,
        status: 'active',
        reason: 'Open disposable bulk hours project',
      });
    repository.assignWorker(owner, {
      projectId,
      workerId,
      startsOn: '2026-01-01',
    });
    const worker = liveSessionPrincipal(db.sqlite, repository, workerId);
    // The same worker is seeded by every viewport and both tests: give each its own two days
    // so no day goes over the 24 h limit.
    const slot = evidenceViewports.indexOf(testInfo.project.name) * 2 + instance;
    const day = (offset: number) => `2026-11-${String(2 + slot * 2 + offset).padStart(2, '0')}`;
    const ids = [day(0), day(1)].map((workDate) => {
      const entry = repository.createTimeEntry(worker, {
        projectId,
        workDate,
        category: 'regular',
        minutes: 480,
        summary: `Commissioning ${workDate}`,
      });
      repository.submitTime(worker, entry.id, entry.version);
      repository.operationalApproveTime(owner, entry.id, 'approved');
      return entry.id;
    });
    return { projectId, ids };
  } finally {
    db.sqlite.close();
  }
}

function billability(ids: string[]): string[] {
  const db = createDatabase(readE2EFixturePointer().databasePath);
  try {
    return ids.map(
      (id) =>
        (
          db.sqlite.prepare('SELECT billability_state FROM time_entry WHERE id=?').get(id) as {
            billability_state: string;
          }
        ).billability_state,
    );
  } finally {
    db.sqlite.close();
  }
}

async function expectNoHorizontalScroll(page: Page, testInfo: TestInfo) {
  if (!phone(testInfo)) return;
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function expectTarget(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, selector).not.toBeNull();
  expect(box!.height, selector).toBeGreaterThanOrEqual(44);
  expect(box!.width, selector).toBeGreaterThanOrEqual(44);
}

const listHref = (projectId: string, locale: 'en' | 'es') =>
  readyToInvoiceHoursHref('', projectId, locale).replace(/^\/app/u, '');

test('Owner removes hours invoiced outside from billing in one step and undoes it', async ({
  page,
}, testInfo) => {
  test.skip(!evidenceViewports.includes(testInfo.project.name));
  test.setTimeout(180_000);
  const { projectId, ids } = seedApprovedHours(testInfo, 0);
  await signIn(page, 'owner');
  await page.goto(portal('/time/' + ids[0] + '?lang=en'));
  const controls = page.locator('[data-owner-time-controls]');
  await expect(controls).toBeVisible();
  const edit = controls.locator('details').filter({ has: page.locator('[data-owner-time-edit]') });
  if (!(await edit.locator('[data-owner-time-edit]').isVisible()))
    await edit.locator('summary').first().click();
  await expect(edit.locator('[data-owner-time-edit-submit]')).toBeVisible();
  await page.goto(portal(listHref(projectId, 'en')));

  const drill = page.getByTestId('ov-drill');
  await expect(drill).toBeVisible();
  await expect(drill.getByTestId('ov-select-entry')).toHaveCount(2);
  await expect(drill).toContainText('Tick the hours you want to change.');
  await expectTarget(page, '.ov-check-hit');
  await expectTarget(page, '.ov-select-page');
  await expect(
    drill.getByRole('checkbox', { name: /^Select .+, .+, 8:00 h$/u }).first(),
  ).toBeEnabled();

  await drill.getByTestId('ov-select-page').check();
  const bar = page.getByRole('region', { name: 'Selected hours' });
  await expect(bar).toContainText('2 selected · 16:00 h');
  // R2 (plan 06 section 8): one "Actions" button on phones, "Change these hours" on wider screens.
  const changeButton = phone(testInfo) ? 'ov-bulk-actions' : 'ov-bulk-change';
  await expectTarget(page, `[data-testid="${changeButton}"]`);
  await expectNoHorizontalScroll(page, testInfo);
  if (phone(testInfo)) {
    // The sticky bar stays clear of the fixed phone bottom navigation.
    const barBox = await bar.boundingBox();
    const viewport = page.viewportSize()!;
    expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(viewport.height - 4.2 * 16 + 1);
  }

  await bar.getByTestId(changeButton).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('radio', { name: /Already invoiced outside/u })).toBeChecked();
  await expect(
    sheet.getByRole('radio', {
      name: /Invoiced to the client outside the platform/u,
    }),
  ).toBeChecked();
  await expect(sheet.getByRole('radio', { name: /Delete/u })).not.toBeChecked();
  await sheet.getByLabel('External invoice number (optional)').fill('EXT-BBS-16');
  await expectNoHorizontalScroll(page, testInfo);
  await sheet.getByRole('button', { name: 'Remove 16:00 h from billing' }).click();

  const banner = page.getByTestId('ov-bulk-banner');
  await expect(banner).toContainText(
    '2 entries (16:00 h) marked as invoiced outside · EXT-BBS-16.',
  );
  await expect(banner).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('ov-empty')).toContainText('No hours waiting to be invoiced here.');
  expect(billability(ids)).toEqual(['non_billable', 'non_billable']);
  await expect(banner.getByRole('link', { name: 'See them' })).toHaveAttribute(
    'href',
    /status=invoiced_outside/u,
  );
  await expectNoHorizontalScroll(page, testInfo);

  await banner.getByRole('button', { name: 'Undo' }).click();
  await expect(banner).toContainText('Undone. 16:00 h are back in Ready to invoice.');
  expect(billability(ids).every((state) => ['pending', 'billable'].includes(state))).toBe(true);
  await expect(page.getByTestId('ov-drill').getByTestId('ov-select-entry')).toHaveCount(2);
});

test('Owner sees the bulk hours controls in Spanish', async ({ page }, testInfo) => {
  test.skip(!evidenceViewports.includes(testInfo.project.name));
  test.setTimeout(120_000);
  const { projectId } = seedApprovedHours(testInfo, 1);
  await signIn(page, 'owner');
  await page.goto(portal(listHref(projectId, 'es')));
  const drill = page.getByTestId('ov-drill');
  await expect(drill).toContainText('Marca las horas que quieras cambiar.');
  await drill.getByTestId('ov-select-page').check();
  const bar = page.getByRole('region', { name: 'Horas seleccionadas' });
  await expect(bar).toContainText('2 seleccionados · 16:00 h');
  await bar.getByTestId(phone(testInfo) ? 'ov-bulk-actions' : 'ov-bulk-change').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('radio', { name: /Ya facturado fuera/u })).toBeChecked();
  await expect(sheet.getByRole('button', { name: 'Quitar 16:00 h de facturación' })).toBeVisible();
  expect(await visibleEnglishLeftovers(page, 'es')).toEqual([]);
  await expectNoHorizontalScroll(page, testInfo);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await visibleEnglishLeftovers(page, 'es')).toEqual([]);
});

test('Owner reopens a settled period from the hours row and corrects it through the owner API', async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  const { projectId, ids } = seedApprovedHours(testInfo, 2);
  const id = ids[0]!;
  const db = createDatabase(readE2EFixturePointer().databasePath);
  let settlementId: string;
  try {
    const repo = new PortalRepository(db.sqlite);
    const v3 = new V3Repository(db.sqlite);
    const user = db.sqlite
      .prepare('SELECT id FROM user WHERE email=?')
      .get(e2eCredentials.owner.email)!;
    const owner = liveSessionPrincipal(db.sqlite, repo, String(user.id));
    const time = db.sqlite
      .prepare('SELECT worker_id,work_date FROM time_entry WHERE id=?')
      .get(id)!;
    const workerId = String(time.worker_id);
    const date = String(time.work_date);
    // The owner approval in seedApprovedHours completes the finance stage.
    expect(
      db.sqlite.prepare('SELECT finance_approved_at FROM time_entry WHERE id=?').get(id)
        ?.finance_approved_at,
    ).toBeTruthy();
    v3.createCompensationRule(owner, {
      projectId,
      workerId,
      ruleType: 'Hourly',
      rateMinor: 6000n,
      rateBasis: 'hourly',
      currency: 'USD',
      effectiveFrom: '2026-01-01',
    });
    settlementId = v3.settleCompensation(owner, {
      projectId,
      workerId,
      periodStart: date,
      periodEnd: date,
    })[0]!.id;
  } finally {
    db.sqlite.close();
  }
  await signIn(page, 'owner');
  await page.goto(portal(`/time/${id}?lang=es`));
  await page.locator('[data-owner-time-dependency] a').filter({ hasText: /pago/i }).first().click();
  const panel = page.locator('[data-owner-settlement]');
  await expect(panel).toContainText('Reabrir liquidación');
  await panel.getByLabel('Motivo de la reapertura').fill('Corregir duración registrada');
  await panel.getByRole('checkbox').check();
  await panel.getByRole('button', { name: 'Reabrir liquidación' }).click();
  await expect(panel.getByRole('status')).toContainText('Liquidación reabierta');
  await panel.getByRole('link', { name: 'Volver al registro de horas' }).click();
  const endpoint = portal(`/api/time/${id}/owner-controls`);
  const result = await page.request.get(endpoint);
  expect(result.ok()).toBe(true);
  const { status, record } = await result.json();
  expect(status.canOwnerEdit).toBe(true);
  const edit = await page.request.post(endpoint, {
    headers: { origin: new URL(page.url()).origin },
    data: {
      operation: 'edit',
      version: status.version,
      reason: 'Correct recorded duration',
      workDate: record.work_date,
      category: 'regular',
      minutes: 450,
      startTime: null,
      endTime: null,
      breakMinutes: null,
      summary: 'Duration corrected',
    },
  });
  expect(edit.ok()).toBe(true);
  const workerContext = await browser.newContext({ locale: 'en-US' });
  try {
    const workerPage = await workerContext.newPage();
    await signIn(workerPage, 'worker');
    const forbidden = await workerPage.goto(portal(`/finance/settlements/${settlementId}?lang=es`));
    expect(forbidden?.status()).toBe(403);
  } finally {
    await workerContext.close();
  }
});
test('Owner audits approved time edit and delete end to end', async ({ page }, info) => {
  const { ids } = seedApprovedHours(info, 3);
  const id = ids[0]!;
  await signIn(page, 'owner');
  await page.goto(portal('/time/' + id + '?lang=en'));
  const details = page
    .locator('details')
    .filter({ has: page.locator('[data-owner-time-edit]') })
    .last();
  if (!(await details.locator('[name=hours]').isVisible()))
    await details.locator('summary').first().click();
  await details.locator('[name=hours]').fill('6:30');
  await details.locator('[name=reason]').fill('Owner browser test approved correction');
  const edit = page.waitForResponse(
    (r) => r.url().includes('/owner-controls') && r.request().method() === 'POST',
  );
  await details.locator('[data-owner-time-edit-submit]').click();
  expect((await edit).ok()).toBe(true);
  const db = createDatabase(readE2EFixturePointer().databasePath);
  try {
    expect(db.sqlite.prepare('select minutes from time_entry where id=?').get(id)?.minutes).toBe(
      390,
    );
  } finally {
    db.sqlite.close();
  }
  await page.reload();
  const manage = page
    .locator('details')
    .filter({ has: page.locator('[data-owner-time-delete]') })
    .last();
  if (!(await manage.locator('[data-owner-time-delete]').isVisible()))
    await manage.locator('summary').first().click();
  await manage.locator('[name=reason]').fill('Remove synthetic test time');
  page.once('dialog', (dialog) => dialog.accept());
  const del = page.waitForResponse(
    (r) => r.url().includes('/owner-controls') && r.request().method() === 'POST',
  );
  await manage.locator('[data-owner-time-delete]').click();
  expect((await del).ok()).toBe(true);
  await expect(page).toHaveURL(/deleted=1/);
});
test('Owner records external income in the collections ledger', async ({ page }, info) => {
  const { ids } = seedApprovedHours(info, 4);
  const reference = 'EX-DEEP-' + Date.now();
  await signIn(page, 'owner');
  await page.goto(portal('/time/' + ids[0] + '?lang=en'));
  const box = page
    .locator('details')
    .filter({ has: page.locator('[data-external-invoice-mark]') })
    .last();
  await box.locator('summary').first().click();
  await box.locator('[name=reference]').fill(reference);
  await box.locator('[name=incomeAmount]').fill('319.90');
  await box.locator('[name=incomeCurrency]').selectOption('USD');
  await box.locator('[name=incomeDate]').fill('2026-11-25');
  await box.locator('[name=reason]').fill('Synthetic external revenue');
  await box.locator('[data-external-invoice-mark]').click();
  await expect(page.locator('[data-external-income-amount-shown]')).toContainText('319.90');
  await page.goto(portal('/ledger?lang=en'));
  const full = page.locator('[data-full-ledger]');
  if (!(await full.evaluate((el) => el.hasAttribute('open'))))
    await full.locator('summary').first().click();
  const tile = page.locator('#collections-ledger-outside');
  if (!(await tile.locator('[data-ledger-outside]').isVisible()))
    await tile.getByRole('heading').click();
  await expect(
    tile.locator('[data-ledger-outside-row]').filter({ hasText: reference }),
  ).toContainText('319.90');
});
