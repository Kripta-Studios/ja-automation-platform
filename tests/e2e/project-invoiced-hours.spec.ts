import { expect, test } from '@playwright/test';
import { AssignmentExtrasRepository, OwnerTimeControls } from '@ja/database';
import { portal, signIn } from './auth.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';
import { quickInvoiceSetExpenseTreatment } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';

const viewports = ['phone-360', 'phone-390', 'tablet-768', 'desktop'];

test('quick invoice reselects its only receipt from an empty preview and respects another draft', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { db, repo, v3, project, rule, workers, owner, finance } = seedInvoiceProject(
    info,
    'DIRECTEXP',
    8,
  );
  try {
    const addReceipt = (date: string, amount: bigint) => {
      const expense = repo.createExpense(workers[0], {
        projectId: project.id,
        spentOn: date,
        vendor: 'Acceptance receipts',
        category: 'hotel',
        description: 'Crew lodging',
        currency: 'EUR',
        amountMinor: amount,
        whoPaid: 'worker',
        receiptRequired: false,
      });
      repo.submitExpense(workers[0], expense.id, expense.version);
      const version = Number(
        db.sqlite.prepare('select version from expense where id=?').get(expense.id)!.version,
      );
      quickInvoiceSetExpenseTreatment(
        { sqlite: db.sqlite, repository: repo, v3, principal: owner },
        {
          projectId: project.id,
          source: { type: 'expense', id: expense.id, version },
          treatment: 'reimbursable',
          markupBps: 0,
          requestKey: 'qa-receipt-' + expense.id,
        },
      );
      repo.operationalApproveExpense(owner, expense.id, 'approved');
      if (
        !db.sqlite.prepare('select finance_approved_at from expense where id=?').get(expense.id)!
          .finance_approved_at
      )
        repo.financeApproveExpense(finance, expense.id);
      return expense.id;
    };
    const first = '2026-10-12',
      second = '2026-10-13';
    const heldId = addReceipt(first, 2000n),
      receiptId = addReceipt(second, 10000n);
    const wizard = (day: string) =>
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
      );
    await signIn(page, 'owner');
    await page.goto(wizard(first));
    await page.locator('[data-quick-invoice-create]').click();
    await expect(page).toHaveURL(/billing\/invoices\/[^/?]+/);
    const heldInvoice = new URL(page.url()).pathname.split('/').pop()!;
    await page.goto(wizard(second));
    const charges = page.locator('[data-quick-invoice-project-charges]');
    const row = (id: string) => charges.locator('[data-picker-expense="' + id + '"]');
    await expect(row(heldId).getByRole('checkbox')).toBeDisabled();
    await expect(
      row(heldId)
        .getByRole('link')
        .filter({ hasText: /invoice|draft/i })
        .first(),
    ).toHaveAttribute('href', new RegExp(heldInvoice));
    const selected = row(receiptId).getByRole('checkbox');
    await expect(selected).toBeChecked();
    await expect(page.locator('[data-quick-invoice-shown-total="10000"]')).toBeVisible();
    await selected.click();
    await expect(selected).not.toBeChecked();
    await expect(page.locator('[data-quick-invoice-create]:enabled')).toHaveCount(0);
    const addTab = page.waitForEvent('popup');
    await charges.getByRole('link', {name:'Add a project expense'}).click();
    const addPage = await addTab;
    const entry = addPage.locator('[data-expense-entry-surface]');
    await expect(entry).toBeVisible();
    await expect(entry.locator('[name=projectId]')).toHaveValue(project.id);
    // Exercise the real record endpoint with the original invoice still open.
    await entry.locator('[name=workerId]').selectOption(workers[0].userId);
    await entry.locator('[name=spentOn]').fill(second);
    await entry.locator('[name=amount]').fill('8.75');
    await entry.locator('[data-expense-save-draft]').click();
    await expect(entry).toBeHidden();
    await addPage.close();
    await page.bringToFront();
    await expect(selected).not.toBeChecked();
    const editTab = page.waitForEvent('popup');
    await row(receiptId).getByRole('link',{name:'Edit expense'}).click();
    const editPage = await editTab;
    await expect(editPage).toHaveURL(new RegExp('/expenses/'+receiptId));
    await expect(editPage.locator('[data-owner-expense-edit]')).toBeVisible();
    await editPage.close();
    await page.bringToFront();
    await expect(page.locator('[data-quick-invoice-from]')).toHaveValue(second);
    await expect(page.locator('[data-quick-invoice-to]')).toHaveValue(second);
    await expect(selected).not.toBeChecked();
    await selected.click();
    await expect(page.locator('[data-quick-invoice-shown-total="10000"]')).toBeVisible();
    await page.locator('[data-quick-invoice-create]').click();
    await expect(page).toHaveURL(/billing\/invoices\/[^/?]+/);
    const invoice = new URL(page.url()).pathname.split('/').pop()!;
    expect(
      db.sqlite
        .prepare(
          'SELECT i.period_start, i.period_end, i.total_minor, s.source_id FROM invoice i JOIN invoice_source s ON s.invoice_id=i.id WHERE i.id=?',
        )
        .all(invoice),
    ).toEqual([
      { period_start: second, period_end: second, total_minor: 10000, source_id: receiptId },
    ]);
  } finally {
    db.sqlite.close();
  }
});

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

test('quick invoice edits the recorded hours and description then opens the dated rate for that record', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  const {db,project,rule,workers,day} = seedInvoiceProject(info,'HOURROW',12);
  try {
    const row = db.sqlite.prepare('SELECT id FROM time_entry WHERE project_id=? AND worker_id=? AND work_date=? LIMIT 1').get(project.id,workers[0].userId,day)!;
    await signIn(page,'owner');
    await page.goto(portal('/billing?' + new URLSearchParams({newInvoice:'1',project:project.id,billingRuleId:rule.id,periodStart:day,periodEnd:day,lang:'en'})));
    const section = page.locator('[data-invoice-hour-records]');
    await section.locator('summary').first().click();
    const actions = section.locator('[data-invoice-hour-actions="' + row.id + '"]');
    await actions.getByRole('button',{name:'Edit hours and description'}).click();
    const edit = page.locator('[data-owner-time-edit]:visible');
    await edit.locator('[name=hours]').fill('2');
    await edit.locator('[name=summary]').fill('Updated on invoice preview');
    await edit.locator('[name=reason]').fill('Actual work checked by supervisor');
    await edit.locator('[data-owner-time-edit-submit]').click();
    await expect.poll(() => db.sqlite.prepare('SELECT activity_summary FROM time_entry WHERE id=?').get(row.id!)!.activity_summary).toBe('Updated on invoice preview');
    await expect(section).toContainText('Updated on invoice preview');
    await actions.getByRole('button',{name:'Edit rate for this work'}).click();
    const rates = section.locator('[data-invoice-worker-rates]:visible');
    await expect(rates.locator('[name=effectiveFrom]')).toHaveValue(day);
    await expect(rates.locator('[name=rateEntry] option:checked')).toContainText(day);
    expect(db.sqlite.prepare('SELECT minutes FROM time_entry WHERE id=?').get(row.id!)!.minutes).toBe(120);
  } finally {db.sqlite.close();}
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
    const projectName = String(db.sqlite.prepare('select name from project where id=?').get(project.id)!.name);
    const heading = section.getByRole('heading').filter({ hasText: projectName });
    const controls = heading.locator('xpath=following-sibling::div[1]');
    await controls.getByRole('button', { name: /pay/i }).click();
    const form = section
      .locator('[data-rate-form]')
      .filter({ has: page.locator('input[name=projectId][value="' + project.id + '"]') });
    await form.locator('[name=amount]').fill('30');
    await form.locator('[name=basis]').selectOption('daily');
    await form.locator('[name=effectiveFrom]').fill('2025-12-31');
    await form.locator('[data-rate-save]').click();
    const help = form.locator('[data-rate-assignment-help]');
    await expect(help.getByRole('alert')).toBeVisible();
    await help.getByRole('button').click();
    await expect(form.locator('[name=effectiveFrom]')).toHaveValue('2026-01-01');
    await expect(form.locator('[name=amount]')).toHaveValue('30');
    await expect(form.locator('[name=basis]')).toHaveValue('daily');
  } finally {
    db.sqlite.close();
  }
});

test('quick invoice can include an approved allowance day outside its dates', async ({
  page,
}, info) => {
  test.skip(!['desktop', 'phone-360'].includes(info.project.name));
  const { db, project, day, travelDay, workers, owner, rule } = seedInvoiceProject(
    info,
    'EXTRADAY',
    info.project.name === 'phone-360' ? 19 : 5,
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
    const disclosure = terms.locator('summary');
    await expect(disclosure).toHaveAccessibleName('Edit per diem, hotel and allowance rates');
    await expect(disclosure.locator('[aria-hidden=true]')).toBeVisible();
    expect((await disclosure.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await disclosure.focus();
    await page.keyboard.press('Enter');
    await expect(terms).toHaveAttribute('open', '');
    await page.keyboard.press('Space');
    await expect(terms).not.toHaveAttribute('open', '');
    await page.keyboard.press('Enter');
    const projectScope = db.sqlite.prepare('SELECT project_number, name FROM project WHERE id=?').get(project.id)!;
    await expect(terms.locator('[data-extra-rate-project]')).toHaveText(projectScope.project_number + ' · ' + projectScope.name);
    await expect(terms.getByRole('combobox', {name:'Worker and assignment'})).toHaveValue('');
    await terms.getByRole('combobox', {name:'Worker and assignment'}).selectOption(String(member.id));
    await expect(terms.locator('[data-sheet-card=hours]')).toHaveCount(0);
    await expect(terms.getByRole('button', {name:'Save assignment rates'})).toBeVisible();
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
    const unit = (date: string) =>
      dates.locator(
        '[data-worker-id="' +
          workers[0].userId +
          '"][data-item-key="per_diem"][data-unit="' +
          date +
          '"] input',
      );
    const extraDay = unit(travelDay);
    await expect(extraDay).not.toBeChecked();
    await extraDay.click();
    await expect(extraDay).toBeChecked();
    await expect(unit(day)).toBeChecked();
    await unit(day).click();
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

test('custom printed period and service-date filters remain independent on a monthly invoice', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  const {db,repo,v3,workers,owner,finance,project,day,travelDay,rule}=seedInvoiceProject(info,'SERVICERANGE',16);
  try {
    db.sqlite.prepare("UPDATE billing_rule SET cadence_type='monthly',include_expenses=1 WHERE id=?").run(rule.id);
    const worker=workers[0];
    const expense=repo.createExpense(worker,{projectId:project.id,spentOn:travelDay,currency:'EUR',amountMinor:1500n,description:'Service period receipt',category:'hotel',whoPaid:'worker',receiptRequired:false});
    repo.submitExpense(worker,expense.id,expense.version);
    const version=Number(db.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(expense.id)!.version);
    quickInvoiceSetExpenseTreatment({sqlite:db.sqlite,repository:repo,v3,principal:owner},{projectId:project.id,
      source:{type:'expense',id:expense.id,version},treatment:'reimbursable',markupBps:0,requestKey:'service-'+expense.id});
    repo.operationalApproveExpense(owner,expense.id,'approved');
    if (!db.sqlite.prepare('SELECT finance_approved_at FROM expense WHERE id=?').get(expense.id)!.finance_approved_at)
      repo.financeApproveExpense(finance,expense.id);
    await signIn(page,'owner');
    await page.goto(portal('/billing?'+new URLSearchParams({newInvoice:'1',project:project.id,billingRuleId:rule.id,periodStart:day,periodEnd:travelDay,lang:'en'})));
    await page.getByRole('button',{name:'Pick individual hours and expenses'}).click();
    const composer=page.locator('[data-invoice-composer]:visible');
    const printedStart=composer.getByLabel('From',{exact:true}), printedEnd=composer.getByLabel('Through (included)',{exact:true});
    const rows=composer.locator('.composer-record');
    await expect(rows.first()).toBeVisible();
    await composer.locator('[data-composer-project-inventory]').uncheck();
    await composer.locator('[data-service-from]').fill(day);
    await composer.locator('[data-service-through]').fill(day);
    const work=rows.filter({hasText:'Acceptance comparable hourly rate'}).first();
    await work.getByRole('checkbox').check();
    const workId=(await work.getAttribute('id'))!.replace('composer-source-','');
    await work.locator('[data-composer-delete-source]').click();
    await expect(page.locator('[data-project-record-edit-sheet=hours] [data-owner-time-delete]')).toBeVisible();
    await page.keyboard.press('Escape');
    await composer.locator('[data-service-through]').fill(travelDay);
    await composer.locator('[data-service-from]').fill(travelDay);
    const receipt=composer.locator('[id="composer-source-'+expense.id+'"]');
    await receipt.getByRole('checkbox').check();
    await receipt.locator('[data-composer-delete-source]').click();
    await expect(page.locator('[data-project-record-edit-sheet=expenses] [data-owner-expense-delete]')).toBeVisible();
    await page.keyboard.press('Escape');
    await printedStart.fill('2026-12-03');
    await printedEnd.fill('2026-12-09');
    await composer.getByRole('button',{name:'Show records',exact:true}).click();
    await expect(composer.locator('[data-service-from]')).toHaveValue(travelDay);
    await expect(printedStart).toHaveValue('2026-12-03');
    await composer.locator('[data-composer-project-inventory]').check();
    await expect(composer.locator('.composer-record input:checked')).toHaveCount(2);
    await composer.locator('[data-ready-preview]').click();
    await expect(composer.locator('[data-ready-subtotal]')).toContainText('65.00');
    await composer.locator('[data-ready-create]').click();
    await composer.locator('[data-ready-draft]').click();
    await expect(page).toHaveURL(/\/billing\/invoices\/[^/?]+/);
    const invoice=new URL(page.url()).pathname.split('/').pop()!;
    expect(db.sqlite.prepare('SELECT period_start,period_end,total_minor FROM invoice WHERE id=?').get(invoice)).toEqual({period_start:'2026-12-03',period_end:'2026-12-09',total_minor:6500});
    expect(db.sqlite.prepare("SELECT source_id FROM invoice_source WHERE invoice_id=? AND source_type IN ('time','expense')").all(invoice).map(row=>row.source_id).sort()).toEqual([workId,expense.id].sort());
    repo.approveInvoiceDraft(finance,invoice);
    repo.issueInvoice(finance,invoice,'en');
    const originalInvoice=db.sqlite.prepare('SELECT state,invoice_number,total_minor FROM invoice WHERE id=?').get(invoice);
    await page.goto(portal('/billing?'+new URLSearchParams({newInvoice:'1',project:project.id,billingRuleId:rule.id,periodStart:day,periodEnd:travelDay,lang:'en'})));
    await page.getByRole('button',{name:'Pick individual hours and expenses'}).click();
    await expect(receipt.getByRole('checkbox')).toBeDisabled();
    await receipt.locator('[data-composer-edit-source]').click();
    await expect(page.locator('[data-project-record-edit-sheet=expenses] [data-owner-expense-edit]')).toBeVisible();
    await page.keyboard.press('Escape');
    await receipt.locator('[data-composer-delete-source]').click();
    await expect(page.locator('[data-project-record-edit-sheet=expenses] [data-owner-expense-delete]')).toBeVisible();
    await page.keyboard.press('Escape');
    const issuedWork=composer.locator('[id="composer-source-'+workId+'"]');
    await expect(issuedWork.getByRole('link',{name:'Correct the invoiced hours'})).toHaveAttribute('href',new RegExp(invoice+'.*editSourceType=time&editSourceId='+workId));
    expect(db.sqlite.prepare('SELECT state,invoice_number,total_minor FROM invoice WHERE id=?').get(invoice)).toEqual(originalInvoice);
  }finally{db.sqlite.close();}
});

test('Choose records reviews and switches the billing stream before replacing checked rows', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(240_000);
  const {db,repo,v3,workers,owner,finance,project,day,travelDay,rule}=seedInvoiceProject(info,'STREAMSWITCH',-14);
  try {
    const legal=String(db.sqlite.prepare('SELECT legal_entity_id FROM billing_rule WHERE id=?').get(rule.id)!.legal_entity_id);
    const expenseRule=repo.createBillingRule(finance,{projectId:project.id,legalEntityId:legal,streamType:'expense',cadenceType:'monthly',currency:'EUR',effectiveFrom:'2026-01-01'});
    db.sqlite.prepare('UPDATE billing_rule SET include_expenses=0 WHERE id=?').run(rule.id);
    const worker=workers[0];
    const receipt=repo.createExpense(worker,{projectId:project.id,spentOn:day,currency:'EUR',amountMinor:1500n,description:'Stream test receipt',category:'hotel',whoPaid:'worker',receiptRequired:false});
    repo.submitExpense(worker,receipt.id,receipt.version);
    const version=Number(db.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(receipt.id)!.version);
    quickInvoiceSetExpenseTreatment({sqlite:db.sqlite,repository:repo,v3,principal:owner},{projectId:project.id,source:{type:'expense',id:receipt.id,version},treatment:'reimbursable',markupBps:0,requestKey:'switch-'+receipt.id});
    repo.operationalApproveExpense(owner,receipt.id,'approved');
    if (!db.sqlite.prepare('SELECT finance_approved_at FROM expense WHERE id=?').get(receipt.id)!.finance_approved_at) repo.financeApproveExpense(finance,receipt.id);
    await signIn(page,'owner');
    const href=portal('/billing?'+new URLSearchParams({newInvoice:'1',project:project.id,billingRuleId:expenseRule.id,periodStart:'2026-12-03',periodEnd:'2026-12-09',lang:'en'}));
    await page.goto(href);
    await page.getByRole('button',{name:'Pick individual hours and expenses'}).click();
    const composer=page.locator('[data-invoice-composer]:visible');
    const stream=composer.locator('[data-composer-stream]');
    await expect(stream).toHaveValue(expenseRule.id);
    const receiptRow=composer.locator('#composer-source-'+receipt.id);
    await receiptRow.getByRole('checkbox').check();
    const switcher=composer.locator('[data-composer-switch-review]');
    await composer.getByRole('button',{name:/Choose hours/}).click();
    await expect(switcher).toContainText('Previously checked records removed: 1');
    await expect(switcher).toContainText('Stream test receipt');
    await switcher.getByRole('button',{name:'Keep current stream'}).click();
    await expect(receiptRow.getByRole('checkbox')).toBeChecked();
    await expect(stream).toHaveValue(expenseRule.id);
    await stream.selectOption(rule.id);
    const work=String(db.sqlite.prepare('SELECT id FROM time_entry WHERE project_id=? AND work_date=? LIMIT 1').get(project.id,day)!.id);
    await switcher.locator('[data-stream-pick="'+work+'"]').check();
    await switcher.getByRole('button',{name:'Switch billing stream'}).click();
    await expect(composer.locator('#composer-source-'+work).getByRole('checkbox')).toBeChecked();
    await expect(receiptRow).toHaveCount(0);
    await expect(composer.getByLabel('From',{exact:true})).toHaveValue('2026-12-03');
    await expect(composer.getByLabel('Through (included)',{exact:true})).toHaveValue('2026-12-09');
    await composer.getByRole('button',{name:/Choose expenses/}).click();
    await switcher.getByRole('button',{name:'Select visible records'}).click();
    await switcher.getByRole('button',{name:'Switch billing stream'}).click();
    await expect(receiptRow.getByRole('checkbox')).toBeChecked();
    await composer.locator('[data-ready-preview]').click();
    await expect(composer.locator('[data-ready-subtotal]')).toContainText('15.00');
    await expect(stream).toHaveValue(expenseRule.id);
    db.sqlite.prepare('UPDATE billing_rule SET enabled=0 WHERE id=?').run(rule.id);
    await page.goto(href);
    await page.getByRole('button',{name:'Pick individual hours and expenses'}).click();
    await expect(composer.getByRole('link',{name:'Configure a compatible billing stream'})).toHaveAttribute('href',new RegExp(project.id+'.*tab=billing'));
  } finally {db.sqlite.close();}
});
