import { expect, test } from '@playwright/test';
import { AssignmentExtrasRepository, OwnerTimeControls } from '@ja/database';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';

const viewports = ['phone-360', 'phone-390', 'tablet-768', 'desktop'];

test('project hour tiles open the matching records and only selected hours reach the invoice draft', async ({
  page,
}, info) => {
  const viewportIndex = viewports.indexOf(info.project.name);
  test.skip(viewportIndex < 0);
  const { db, repo, project, day, owner, workers, finance } = seedInvoiceProject(
    info,
    'HOURS',
    11 + viewportIndex,
  );
  try {
    const regular = db.sqlite.prepare(
      "SELECT id FROM time_entry WHERE project_id=? AND worker_id=? AND category='regular'",
    );
    const omitted = String(regular.get(project.id, workers[0].userId)!.id);
    const selectedRegular = String(regular.get(project.id, workers[1].userId)!.id);
    const selectedTravel = String(
      db.sqlite
        .prepare("SELECT id FROM time_entry WHERE project_id=? AND category='travel'")
        .get(project.id)!.id,
    );
    const external = repo.createTimeEntry(workers[0], {
      projectId: project.id,
      workDate: day,
      category: 'regular',
      minutes: 45,
      summary: 'Already invoiced outside this workspace',
    });
    repo.submitTime(workers[0], external.id, external.version);
    repo.operationalApproveTime(owner, external.id, 'approved');
    const version = db.sqlite.prepare(
      'SELECT version,finance_approved_at FROM time_entry WHERE id=?',
    );
    if (!version.get(external.id)!.finance_approved_at)
      repo.financeApproveTime(finance, external.id, true);
    new OwnerTimeControls(db.sqlite).applyBatch(owner, {
      operation: 'mark_external',
      reason: 'Synthetic invoice already issued outside the portal',
      items: [{ id: external.id, version: Number(version.get(external.id)!.version) }],
    });

    await signIn(page, 'owner');
    const hubUrl = portal('/projects/' + project.id + '?lang=en');
    await page.goto(hubUrl);
    const invoiced = page.locator('[data-hub-fig-hours-invoiced]');
    const open = page.locator('[data-hub-fig-hours-not-invoiced]');
    await expect(invoiced).toContainText('0:45');
    await expect(open).toContainText('3:00');
    await invoiced.click();
    await expect(page).toHaveURL(/[?&]state=hours_invoiced(?:&|$)/);
    const records = page.locator('[data-project-records="hours"]');
    await expect(records.locator('[data-project-record-row]')).toHaveCount(1);
    await expect(records.locator('[data-project-record-row="' + external.id + '"]')).toBeVisible();

    await page.goto(hubUrl);
    await open.click();
    await expect(page).toHaveURL(/[?&]state=hours_not_invoiced(?:&|$)/);
    await expect(records.locator('[data-project-record-row]')).toHaveCount(3);
    for (const id of [selectedRegular, selectedTravel]) {
      await records.locator('[data-project-hour-invoice-select="' + id + '"]').check();
    }
    await expect(
      records.locator('[data-project-hour-invoice-select="' + omitted + '"]'),
    ).not.toBeChecked();
    await page.locator('[data-invoice-selected-hours]').click();

    const composer = page.locator('[data-invoice-composer]:visible');
    await expect(composer.locator('.composer-record input:checked')).toHaveCount(2);
    await composer.getByRole('button', { name: 'Calculate invoice', exact: true }).click();
    await composer.getByRole('button', { name: 'Save invoice draft', exact: true }).click();
    await expect(composer.getByText('Draft saved for this client', { exact: true })).toBeVisible();
    const sources = db.sqlite
      .prepare(
        "SELECT s.source_id FROM invoice_source s JOIN invoice i ON i.id=s.invoice_id WHERE i.project_id=? AND i.state='draft' AND s.source_type='time' ORDER BY s.source_id",
      )
      .all(project.id);
    expect(sources.map((row) => row.source_id)).toEqual([selectedRegular, selectedTravel].sort());
    await page.goto(hubUrl);
    await expect(open).toContainText('3:00');
    await open.click();
    await expect(records.locator('[data-project-record-row]')).toHaveCount(3);
    await expect(records.locator('[data-project-hour-invoice-select]')).toHaveCount(1);
    await expect(
      records.locator('[data-project-hour-invoice-select="' + omitted + '"]'),
    ).toBeEnabled();
  } finally {
    db.sqlite.close();
  }
});

test('individual record picker can draft only hours outside the invoice dates', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, project, day, travelDay, rule, workers } = seedInvoiceProject(info, 'ALLHOURS', 4);
  try {
    await signIn(page, 'owner');
    const scope = new URLSearchParams({
      newInvoice: '1',
      project: project.id,
      billingRuleId: rule.id,
      periodStart: day,
      periodEnd: day,
      lang: 'en',
    });
    await page.goto(portal('/billing?' + scope));
    await page.getByRole('button', { name: 'Pick individual hours and expenses' }).click();
    const composer = page.locator('[data-invoice-composer]:visible');
    await expect(composer.getByLabel('From', { exact: true })).toHaveValue(day);
    await expect(composer.getByLabel('Through (included)', { exact: true })).toHaveValue(day);
    const projectDates = composer.locator('[data-composer-project-inventory]');
    await expect(projectDates).toBeChecked();
    const travel = composer.locator('.composer-record').filter({ hasText: 'Acceptance travel' });
    await expect(travel).toContainText(travelDay);
    await travel.getByRole('checkbox').check();
    await expect(composer.locator('.composer-record input:checked')).toHaveCount(1);
    await composer.getByRole('button', { name: 'Calculate invoice', exact: true }).click();
    const total = composer.locator('dt', { hasText: /^Total$/ }).locator('+ dd');
    await expect(total).toContainText('50.00');
    const rates = composer.locator('[data-invoice-worker-rates]');
    await rates.locator('summary').click();
    await expect(rates.locator('[name=effectiveFrom]')).toHaveValue(travelDay);
    await rates.locator('[name=amount]').fill('75');
    await rates.locator('[data-invoice-rate-save]').click();
    await expect(total).toContainText('75.00');
    if (!(await rates.locator('[name=rateKind]').isVisible()))
      await rates.locator('summary').click();
    await rates.locator('[name=rateKind]').selectOption('pay');
    await rates.locator('[name=amount]').fill('29');
    const paySave = page.waitForResponse(
      (response) =>
        response.url().endsWith('?/saveWorkerPay') && response.request().method() === 'POST',
    );
    await rates.locator('[data-invoice-rate-save]').click();
    expect((await paySave).ok()).toBe(true);
    const rateParams = new URLSearchParams({
      projectId: project.id,
      rateWorker: workers[0].userId,
      category: 'travel',
      date: travelDay,
    });
    const savedRates = await page.request.get(portal('/api/billing/composer?' + rateParams));
    expect(await savedRates.json()).toMatchObject({
      success: true,
      terms: { pay: { amount: '2900' }, client: { amount: '7500' } },
    });
    await expect(
      composer.getByRole('button', { name: 'Save invoice draft', exact: true }),
    ).toBeEnabled();
    await expect(total).toContainText('75.00');
    await expect(travel.getByRole('checkbox')).toBeChecked();
    await expect(composer.getByLabel('From', { exact: true })).toHaveValue(day);
    await expect(composer.getByLabel('Through (included)', { exact: true })).toHaveValue(day);
    await composer.getByRole('button', { name: 'Save invoice draft', exact: true }).click();
    await expect(composer.getByText('Draft saved for this client', { exact: true })).toBeVisible();
    const rows = db.sqlite
      .prepare(
        "SELECT i.period_start, i.period_end, i.subtotal_minor, t.work_date, t.activity_summary FROM invoice i JOIN invoice_source s ON s.invoice_id=i.id AND s.source_type='time' JOIN time_entry t ON t.id=s.source_id WHERE i.project_id=? AND i.state='draft'",
      )
      .all(project.id);
    expect(rows).toEqual([
      {
        period_start: day,
        period_end: day,
        subtotal_minor: 7500,
        work_date: travelDay,
        activity_summary: 'Acceptance travel',
      },
    ]);
  } finally {
    db.sqlite.close();
  }
});

test('person rates corrects an invalid assignment date and keeps the entered pay and basis', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, project, day, workers } = seedInvoiceProject(info, 'PERSONRATES', 6);
  try {
    await signIn(page, 'owner');
    await page.goto(portal('/finance?view=commercial&lang=en'));
    const section = page.locator('[data-rates-by-person]');
    await section.locator('[name=ratePerson]').selectOption(workers[0].userId);
    await section.locator('[name=rateDate]').fill(day);
    await section.getByRole('button', { name: 'Show rates' }).click();
    const heading = section.getByRole('heading', { name: /Acpt PERSONRATES/ });
    const controls = heading.locator('xpath=following-sibling::div[1]');
    await controls.getByRole('button', { name: /pay/i }).click();
    const form = section
      .locator('[data-rate-form]')
      .filter({ has: page.locator('input[name=projectId][value="' + project.id + '"]') });
    await form.locator('[name=amount]').fill('90');
    await form.locator('[name=basis]').selectOption('daily');
    await form.locator('[name=effectiveFrom]').fill('2025-12-31');
    await form.locator('[data-rate-save]').click();
    const help = form.locator('[data-rate-assignment-help]');
    await expect(help.getByRole('alert')).toBeVisible();
    await help.getByRole('button').click();
    await expect(form.locator('[name=effectiveFrom]')).toHaveValue('2026-01-01');
    await expect(form.locator('[name=amount]')).toHaveValue('90');
    await expect(form.locator('[name=basis]')).toHaveValue('daily');
  } finally {
    db.sqlite.close();
  }
});

test('quick invoice can include an approved allowance day outside its dates', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, project, day, travelDay, workers, owner, rule } = seedInvoiceProject(
    info,
    'EXTRADAY',
    5,
  );
  try {
    const member = db.sqlite
      .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
      .get(project.id, workers[0].userId)!;
    new AssignmentExtrasRepository(db.sqlite).set(owner, {
      projectMemberId: String(member.id),
      expectedVersion: 0,
      perDiemClientMinor: '5000',
    });
    await signIn(page, 'owner');
    const scope = new URLSearchParams({
      newInvoice: '1',
      project: project.id,
      billingRuleId: rule.id,
      periodStart: day,
      periodEnd: day,
      lang: 'en',
    });
    await page.goto(portal('/billing?' + scope));
    const terms = page.locator('[data-invoice-assignment-extras]:visible');
    await terms.locator('summary').click();
    await terms.locator('select').first().selectOption(String(member.id));
    const perDiem = terms.locator('[data-sheet-item="per_diem"]');
    await expect(perDiem.locator('[data-sheet-item-client]')).toHaveValue(/^50(?:\.00)?$/);
    await perDiem.locator('[data-sheet-item-client]').fill('60');
    await perDiem.locator('[data-sheet-item-worker]').fill('35');
    await terms.locator('[data-extras-effective-from]').fill(day);
    const savedTerms = page.waitForResponse(
      (response) =>
        response.url().endsWith('?/setAssignmentExtras') && response.request().method() === 'POST',
    );
    await terms.locator('[data-save-invoice-assignment-extras]').click();
    expect(await (await savedTerms).json()).toMatchObject({ type: 'success' });
    const saved = await page.request.get(
      portal(
        '/api/billing/quick-invoice?' +
          new URLSearchParams({ projectId: project.id, inventory: 'assignmentTerms' }),
      ),
    );
    expect(await saved.json()).toMatchObject({
      people: expect.arrayContaining([
        expect.objectContaining({
          id: member.id,
          values: expect.objectContaining({
            items: expect.arrayContaining([
              expect.objectContaining({
                kind: 'per_diem',
                client: expect.stringMatching(/^60(?:\.00)?$/),
                worker: expect.stringMatching(/^35(?:\.00)?$/),
              }),
            ]),
          }),
        }),
      ]),
    });
    const dates = page.locator('[data-project-allowances]');
    const unit = (date: string) => dates.locator(
      '[data-worker-id="' + workers[0].userId + '"][data-item-key="per_diem"][data-unit="' + date + '"] input'
    );
    const extraDay = unit(travelDay);
    await expect(extraDay).not.toBeChecked();
    await extraDay.check();
    await expect(extraDay).toBeChecked();
    await expect(unit(day)).toBeChecked();
    await unit(day).uncheck();
    await expect(unit(day)).not.toBeChecked();
    await expect(extraDay).toBeChecked();
    const total = page.locator('[data-quick-invoice-total]:visible');
    await total.getByRole('button', { name: 'How is this total calculated?' }).click();
    const explanation = total.getByRole('note');
    await expect(explanation).toContainText('in invoice lines +');
    await expect(explanation).toContainText('in tax =');
    await expect(explanation).toContainText(await total.locator('strong').innerText());
    await page.keyboard.press('Escape');
    await page.locator('[data-quick-invoice-create]').click();
    await expect(page).toHaveURL(/billing\/invoices\/[^/?]+/);
    const adjustments = db.sqlite
      .prepare(
        "SELECT l.snapshot_json, l.subtotal_minor FROM invoice_line l JOIN invoice i ON i.id=l.invoice_id WHERE i.project_id=? AND i.state='draft' AND l.source_type='billing_adjustment'",
      )
      .all(project.id)
      .map((row) => ({
        ...JSON.parse(String(row.snapshot_json)),
        amountMinor: row.subtotal_minor,
      }));
    expect(adjustments).toContainEqual(
      expect.objectContaining({
        extraKind: 'per_diem',
        extraUnits: [travelDay],
        amountMinor: 6000,
      }),
    );
  } finally {
    db.sqlite.close();
  }
});
