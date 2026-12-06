import { expect, test, type TestInfo } from '@playwright/test';
import { quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceIssue } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { createDatabase } from '@ja/database';
import { randomUUID } from 'node:crypto';
import { liveSessionPrincipal } from './support/live-session.js';
import { portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { seedInvoiceProject } from './support/invoice-browser-project.js';

function seedReady(
  info: TestInfo,
  tag: string,
  index: number,
  issued: boolean,
  entries: Array<[string, number]>,
  hourlyRateMinor = 5000n,
  includeUnpricedWorker = false,
) {
  const { db, repo, v3, owner, finance, project, day, travelDay, rule } = seedInvoiceProject(
    info,
    tag,
    index,
  );
  try {
    const excluded = db.sqlite
      .prepare('SELECT id FROM time_entry WHERE project_id=?')
      .all(project.id)
      .map((row) => String(row.id));
    if (issued) {
      const context = { sqlite: db.sqlite, repository: repo, v3, principal: owner };
      const scope = {
        projectId: project.id,
        billingRuleId: rule.id,
        periodStart: day,
        periodEnd: travelDay,
      };
      const preview = quickInvoicePreview(context, scope);
      const result = quickInvoiceIssue(context, {
        ...scope,
        expectedTotalMinor: preview.totalMinor,
        requestKey: 'ready-issued-' + project.id,
        locale: 'en',
      });
      if (!result.ok) throw new Error('Synthetic invoice issue failed: ' + result.reason);
    } else {
      repo.createInvoiceDraft(finance, rule.id, day, travelDay);
    }
    const workerId = randomUUID();
    const now = new Date().toISOString();
    db.sqlite
      .prepare(
        "INSERT INTO user(id,name,email,email_verified,role,status,mfa_enrolled,created_at,updated_at) VALUES(?,?,?,1,'worker','active',0,?,?)",
      )
      .run(workerId, 'Ready test worker', workerId + '@example.test', now, now);
    const worker = liveSessionPrincipal(db.sqlite, repo, workerId);
    repo.assignWorker(owner, { projectId: project.id, workerId, startsOn: '2026-01-01' });
    v3.createClientLaborRate(finance, {
      projectId: project.id,
      workerId,
      currency: 'EUR',
      hourlyRateMinor,
      rateBasis: 'hourly',
      overtimeMethod: 'BASE_RATE_MULTIPLIER',
      overtimeMultiplierBps: 15000,
      effectiveFrom: '2026-01-01',
    });
    v3.createInternalCostRule(finance, {
      projectId: project.id,
      workerId,
      currency: 'EUR',
      hourlyRateMinor: 1500n,
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-01-01',
    });
    v3.createCompensationRule(finance, {
      projectId: project.id,
      workerId,
      currency: 'EUR',
      ruleType: 'Hourly',
      rateMinor: 2000n,
      overtimeMethod: 'NONE',
      travelMethod: 'BASE',
      effectiveFrom: '2026-01-01',
    });
    const sources = entries.map(([date, minutes]) => {
      const time = repo.createTimeEntry(worker, {
        projectId: project.id,
        workDate: date,
        category: 'regular',
        minutes,
        summary: 'Ready amount browser source',
      });
      repo.submitTime(worker, time.id, time.version);
      repo.operationalApproveTime(owner, time.id, 'approved');
      if (
        !db.sqlite.prepare('SELECT finance_approved_at FROM time_entry WHERE id=?').get(time.id)
          ?.finance_approved_at
      ) {
        repo.financeApproveTime(finance, time.id, true);
      }
      return time.id;
    });
    const unpricedWorker = includeUnpricedWorker ? randomUUID() : null;
    if (unpricedWorker) {
      db.sqlite.prepare("INSERT INTO user(id,name,email,email_verified,role,status,mfa_enrolled,created_at,updated_at) VALUES(?,?,?,1,'worker','active',0,?,?)")
        .run(unpricedWorker, 'New assigned worker', unpricedWorker + '@example.test', now, now);
      repo.assignWorker(owner, { projectId: project.id, workerId: unpricedWorker, startsOn: '2026-01-01' });
    }
    return { unpricedWorker, project: project.id, source: sources[0]!, sources, excluded, date: entries[0]![0] };
  } finally {
    db.sqlite.close();
  }
}

test('Owner Home opens the full Ready amount, one project amount and the matching week of work', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(240_000);
  const monday = new Date();
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay()+6)%7));
  const serviceDate = (offset: number) => new Date(monday.valueOf()+offset*86400000).toISOString().slice(0,10);
  const a = seedReady(info,'HOMEAMOUNT',-15,false,[[serviceDate(0),90]],100000n);
  const b = seedReady(info,'HOMEOTHER',-16,false,[[serviceDate(0),60]],110000n);
  const db = createDatabase(readE2EFixturePointer().databasePath);
  try {
    const {PortalRepository} = await import('@ja/database');
    const repo=new PortalRepository(db.sqlite);
    const workerId=String(db.sqlite.prepare('SELECT worker_id FROM time_entry WHERE id=?').get(a.source)!.worker_id);
    const worker=liveSessionPrincipal(db.sqlite,repo,workerId);
    for(const offset of [1,2,-1,-2,-3,-4,-5,-6,-7,-8]){
      const row=repo.createTimeEntry(worker,{projectId:a.project,workDate:serviceDate(offset),minutes:30,category:'regular',summary:offset===2?'Unsent Home hours':'Submitted Home hours'});
      if(offset!==2) repo.submitTime(worker,row.id,row.version);
    }
    await signIn(page,'owner');
    const home=portal('/?lang=en');
    await page.goto(home,{waitUntil:'domcontentloaded'});
    const navigation = page.getByRole('navigation', { name: 'Primary navigation' });
    await navigation.getByRole('link', { name: 'Expenses', exact: true }).click();
    await expect(page).toHaveURL(/\/expenses(?:[?#]|$)/);
    await expect(navigation.getByRole('link', { name: 'Expenses', exact: true })).toHaveAttribute('aria-current', 'page');
    await navigation.getByRole('link', { name: 'Home', exact: true }).click();
    const headline=page.locator('[data-home-source=ready]');
    const value=await headline.locator('strong').innerText();
    await headline.click();
    await expect(page).toHaveURL(/finance\/ready.*scope=home/);
    const totals = await page.getByRole('heading',{level:2}).allTextContents();
    for(const total of value.split(' · ')) expect(totals.join(' ')).toContain(total);
    for(const [fixture,amount] of [[a,'€1,500.00'],[b,'€1,100.00']] as const){
      const project=page.locator('[data-ready-project="'+fixture.project+'"]');
      await expect(project.locator('header strong')).toHaveText(amount);
    }
    for(const selector of ['data-home-ready-project-amount','data-home-glance-ready']){
      await page.goto(home,{waitUntil:'domcontentloaded'});
      const projectAmount=page.locator('['+selector+'="'+a.project+'"]');
      await expect(projectAmount).toContainText('€1,500.00');
      await projectAmount.click();
      await page.waitForURL(/finance\/ready\?/, { timeout: 30_000 });
      await expect(page.locator('[data-ready-project]')).toHaveCount(1);
      await expect(page.locator('[data-ready-source="'+a.source+'"]')).toBeVisible();
      await expect(page.locator('[data-ready-source="'+b.source+'"]')).toHaveCount(0);
    }
    await page.goto(home,{waitUntil:'domcontentloaded'});
    const readyDraft = page.locator('[data-home-ready-draft="' + a.project + '"]');
    await expect(readyDraft).toContainText('already in a draft');
    await readyDraft.click();
    await expect(page).toHaveURL(/billing\?.*stage=drafts/);
    expect(new URL(page.url()).searchParams.get('project')).toBe(a.project);
    await page.goto(home,{waitUntil:'domcontentloaded'});
    const missingPo = page.locator('[data-home-missing-po="' + a.project + '"]');
    await missingPo.click();
    await expect(page.locator('#project-po-reference')).toContainText('PO / reference');
    await expect(page.locator('#project-po-reference button')).toBeVisible();
    await page.goto(home,{waitUntil:'domcontentloaded'});
    const held=page.locator('[data-home-glance-draft="'+a.project+'"]');
    await held.locator('summary').click();
    await expect(held).toContainText('approved project record amounts');
    await held.getByRole('link',{name:'View project drafts'}).click();
    await page.waitForURL(/billing\?.*stage=drafts/, {timeout:30_000});
    const heldParams=new URL(page.url()).searchParams;
    expect([heldParams.get('project'),heldParams.get('stage')]).toEqual([a.project,'drafts']);
    await page.goto(home,{waitUntil:'domcontentloaded'});
    const week=page.locator('[data-home-project-week="'+a.project+'"]');
    await expect(week).toContainText('2:00 h');
    await week.click();
    await page.waitForURL(/time\?.*status=logged/, {timeout:30_000});
    const drill=page.getByTestId('ov-drill');
    await expect(drill.locator('.ov-entry-row')).toHaveCount(2,{timeout:20_000});
    await expect(drill).toContainText('Submitted');
    await expect(drill).toContainText('Approved');
    await expect(page.getByTestId('ov-filters').locator('[name=status]')).toHaveValue('logged');
    const params=new URL(page.url()).searchParams;
    expect([params.get('project'),params.get('from'),params.get('to')]).toEqual([a.project,serviceDate(0),serviceDate(6)]);
    await page.goto(home,{waitUntil:'domcontentloaded'});
    await page.locator('[data-home-invoice-project="'+a.project+'"]').click();
    await expect(page).toHaveURL(/billing\?/);
    expect(new URL(page.url()).searchParams.get('project')).toBe(a.project);
    await expect(page.getByRole('dialog')).toBeVisible();
  } finally {db.sqlite.close();}
});

test('Finance Ready to invoice reconciles the headline, itemizes projects, and opens the scoped invoice editor', async ({
  page,
}, info) => {
  test.skip(!['desktop', 'phone-360'].includes(info.project.name));
  const index = info.project.name === 'desktop' ? -4 : -6;
  const first = seedReady(info, 'READYA', index, false, [['2026-12-01', 90]]);
  const second = seedReady(info, 'READYB', index - 1, true, [['2026-11-03', 120]]);
  await signIn(page, 'owner');
  await page.goto(portal('/finance?view=overview'));
  const ready = page
    .locator('[data-money-currency="EUR"] [data-money-metric="ready"] a')
    .filter({ hasText: 'View amount breakdown' });
  await expect(ready).toBeVisible();
  const headline = await ready.locator('strong').innerText();
  await ready.click();
  await expect(page).toHaveURL(/\/finance\/ready\?/);
  await expect(page.getByRole('heading', { level: 2, name: /EUR/ })).toContainText(headline);
  for (const [fixture, amount, hours] of [
    [first, '€75.00', '1.5 h'],
    [second, '€100.00', '2 h'],
  ] as const) {
    const group = page.locator(`[data-ready-project="${fixture.project}"]`);
    await expect(group.locator('header strong')).toHaveText(amount);
    await group.locator('summary').click();
    const row = group.locator(`[data-ready-source="${fixture.source}"]`);
    await expect(row).toContainText(hours);
    await expect(row).toContainText('€50.00');
    await expect(row).toContainText(amount);
    for (const held of fixture.excluded)
      await expect(group.locator(`[data-ready-source="${held}"]`)).toHaveCount(0);
    const link = group.getByRole('link', { name: 'Create invoice', exact: true });
    const target = new URL((await link.getAttribute('href')) ?? '', page.url());
    expect(target.searchParams.get('project')).toBe(fixture.project);
    expect(target.searchParams.get('periodStart')).toBe(fixture.date);
    expect(target.searchParams.get('periodEnd')).toBe(fixture.date);
  }
  await page.locator(`[data-ready-create-invoice="${second.project}"]`).click();
  await expect(page).toHaveURL(/\/billing\?/);
  const composer = page.locator('[data-invoice-composer]');
  await expect(
    composer.locator('#composer-source-' + second.source).getByRole('checkbox'),
  ).toBeChecked();

  await page.goto(portal('/finance?view=overview&open=cost&by=invoice&currency=EUR'));
  const summary = page.locator('[data-finance-row]').filter({ hasText: 'Not invoiced yet' });
  await expect(summary).toHaveCSS('position', 'static');
  await expect(summary).toHaveCSS(
    'display',
    info.project.name === 'desktop' ? 'table-row' : 'grid',
  );
  const toggle = summary.getByRole('button');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const calculation = summary.locator('xpath=following-sibling::tr[1]');
  await expect(calculation).toHaveClass(/breakdown__calc-row/);
  await expect(calculation).toBeVisible();
});

test('Finance Ready saves exactly the checked records across a skipped date', async ({
  page,
}, info) => {
  test.skip(!['desktop', 'phone-360'].includes(info.project.name));
  const fixture = seedReady(info, 'READYSEL', info.project.name === 'desktop' ? -12 : -13, false, [
    ['2026-11-08', 420],
    ['2026-11-09', 480],
    ['2026-11-10', 540],
  ]);
  await signIn(page, 'owner');
  await page.goto(portal('/finance?view=overview'));
  await page
    .locator('[data-money-currency="EUR"] [data-money-metric="ready"] a')
    .filter({ hasText: 'View amount breakdown' })
    .click();
  const project = page.locator(`[data-ready-project="${fixture.project}"]`);
  if (!(await project.locator('details').evaluate((element: HTMLDetailsElement) => element.open))) {
    await project.locator('summary').click();
  }
  const [first, middle, last] = fixture.sources;
  const row = (id: string) => project.locator(`[data-ready-source="${id}"]`);
  for (const [id, amount] of [
    [first!, '€350.00'],
    [middle!, '€400.00'],
    [last!, '€450.00'],
  ]) {
    await expect(row(id!)).toContainText(amount!);
    await expect(row(id!).getByRole('checkbox')).toBeChecked();
  }
  await row(middle!).locator(`[data-ready-edit="${middle}"]`).click();
  await expect(page.locator('[data-project-record-edit-sheet="hours"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-project-record-edit-sheet="hours"]')).toBeHidden();
  await row(middle!).getByRole('checkbox').uncheck();
  await expect(project.locator(`[data-ready-selected-total="${fixture.project}"]`)).toContainText(
    '€800.00',
  );
  const create = project.locator(`[data-ready-create-invoice="${fixture.project}"]`);
  await create.click();
  const composer = page.locator('[data-invoice-composer]');
  await expect(composer.locator('#composer-source-' + first).getByRole('checkbox')).toBeChecked();
  await expect(composer.locator('#composer-source-' + last).getByRole('checkbox')).toBeChecked();
  await expect(composer.locator('#composer-source-' + middle + ' input:checked')).toHaveCount(0);
  await composer.getByLabel('From', {exact:true}).fill('2026-12-03');
  await composer.getByLabel('Through (included)', {exact:true}).fill('2026-12-09');
  await composer.getByRole('button', {name:'Show records',exact:true}).click();
  await expect(composer.locator('.composer-record input:checked')).toHaveCount(2);
  await composer.locator('[data-ready-preview]').click();
  await expect(composer.locator('[data-ready-subtotal]')).toContainText('€800.00');
  await composer.locator('[data-ready-create]').click();
  await composer.locator('[data-ready-draft]').click();
  await expect(page).toHaveURL(/\/billing\/invoices\/[^/?]+/);
  const draftId = new URL(page.url()).pathname.split('/').pop()!;
  const db = createDatabase(readE2EFixturePointer().databasePath);
  try {
    expect(
      db.sqlite
        .prepare('SELECT project_id, state, total_minor, period_start, period_end FROM invoice WHERE id=?')
        .get(draftId),
    ).toMatchObject({
      project_id: fixture.project,
      state: 'draft',
      total_minor: 80000,
      period_start: '2026-12-03',
      period_end: '2026-12-09',
    });
    const included = db.sqlite
      .prepare("SELECT source_id FROM invoice_source WHERE invoice_id=? AND source_type='time'")
      .all(draftId);
    expect(included.map((item) => String(item.source_id)).sort()).toEqual([first, last].sort());
  } finally {
    db.sqlite.close();
  }
});

test('Finance Ready returns an owner to review after deleting a checked service record', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  const fixture=seedReady(info,'READYSTALE',-18,false,[['2026-11-18',60]]);
  await signIn(page,'owner');
  await page.goto(portal('/finance/ready?'+new URLSearchParams({project:fixture.project,currency:'EUR',lang:'en'})));
  const project=page.locator('[data-ready-project="'+fixture.project+'"]');
  if (!(await project.locator('details').evaluate((element:HTMLDetailsElement)=>element.open))) await project.locator('summary').click();
  await project.locator('[data-ready-create-invoice]').click();
  const composer=page.locator('[data-invoice-composer]');
  await composer.locator('[data-composer-delete-source="'+fixture.sources[0]+'"]').click();
  const remove=page.locator('[data-project-record-edit-sheet=hours] [data-owner-time-delete]');
  await expect(remove).toBeEnabled();
  page.once('dialog',dialog=>dialog.accept());
  await remove.click();
  const review=composer.getByRole('link',{name:'Review the updated items in Finance Ready'});
  await expect(review).toBeVisible();
  await expect(review).toHaveAttribute('href',new RegExp(fixture.project));
  await expect(composer.locator('.composer-record input:checked')).toHaveCount(0);
  await review.click();
  await expect(page).toHaveURL(/finance\/ready/);
});

test('Owner changes the worker and hourly prices of one Ready entry and deletes it from the sheet', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  const refreshed = expect.configure({ timeout: 60000 });
  const fixture = seedReady(info, 'READYEDIT', 27, false, [['2026-11-11', 840]]);
  await signIn(page, 'owner');
  await page.goto(portal('/finance/ready?' + new URLSearchParams({project: fixture.project, lang:'en'})));
  await expect(page.locator('[data-ready-interactive="true"]')).toBeVisible({timeout:90000});
  const project = page.locator(`[data-ready-project="${fixture.project}"]`);
  const details = project.locator('details').first();
  if (!(await details.evaluate((node: HTMLDetailsElement) => node.open))) await details.locator('summary').click();
  const row = project.locator(`[data-ready-source="${fixture.source}"]`);
  const edit = row.locator('[data-ready-edit]');
  const sheet = page.locator('[data-project-record-edit-sheet="hours"]');
  await expect(row).toContainText('€700.00');
  const nativeHref = (await edit.getAttribute('href'))!;
  const directUrl = new URL(nativeHref, page.url());
  expect(directUrl.pathname).toMatch(/\/finance\/ready$/);
  expect(directUrl.searchParams.get('project')).toBe(fixture.project);
  expect(directUrl.searchParams.get('editSource')).toBe(fixture.source);
  expect(directUrl.searchParams.get('sourceType')).toBe('time');
  const wrongKind = new URL(directUrl);
  wrongKind.searchParams.set('sourceType','expense');
  expect((await page.request.get(wrongKind.href)).status()).toBe(404);
  const held = new URL(directUrl);
  held.searchParams.set('editSource', fixture.excluded[0]!);
  expect((await page.request.get(held.href)).status()).toBe(404);
  const newTab = page.context().waitForEvent('page');
  await edit.click({modifiers:['ControlOrMeta']});
  const tab = await newTab;
  const nativeSheet = tab.locator('[data-project-record-edit-sheet="hours"]');
  await refreshed(nativeSheet.getByRole('combobox',{name:'Worker',exact:true})).toBeVisible();
  await refreshed(nativeSheet.getByLabel(/What we charge the client per hour/)).toBeEnabled();
  await refreshed(nativeSheet.getByLabel(/What we pay the worker per hour/)).toBeEnabled();
  await refreshed(nativeSheet.locator('[data-owner-time-edit-submit]')).toBeVisible();
  await refreshed(nativeSheet.locator('[data-owner-time-delete]')).toBeEnabled();
  await tab.close();
  await expect(sheet).toHaveCount(0);
  await edit.click();
  const worker = sheet.getByRole('combobox', {name:'Worker', exact:true});
  const original = await worker.inputValue();
  const replacement = await worker.locator('option').evaluateAll((options, current) => {
    const option = (options as HTMLOptionElement[]).find(item => item.value && item.value !== current);
    return option && {id: option.value, name: option.text};
  }, original);
  expect(replacement).toBeTruthy();
  await worker.selectOption(replacement!.id);
  await sheet.locator('[data-owner-time-edit-submit]').click();
  await refreshed(sheet).toBeHidden();
  await refreshed(row).toContainText(replacement!.name);
  await edit.click();
  const clientRate = sheet.getByLabel(/What we charge the client per hour/);
  const workerRate = sheet.getByLabel(/What we pay the worker per hour/);
  await clientRate.fill('45');
  await workerRate.fill('30');
  await sheet.getByRole('button', {name:'Save hourly rates'}).click();
  await refreshed(sheet).toBeHidden();
  await refreshed(row).toContainText('€630.00');
  await expect(row.getByRole('checkbox')).toBeChecked();
  await page.goto(directUrl.href);
  await refreshed(clientRate).toHaveValue('45.00');
  await expect(workerRate).toHaveValue('30.00');
  page.once('dialog', dialog => dialog.accept());
  await sheet.locator('[data-owner-time-delete]').click();
  await refreshed(sheet).toBeHidden();
  await refreshed(row).toHaveCount(0);
  await expect(page).toHaveURL(url => !url.searchParams.has('editSource') && url.searchParams.get('project') === fixture.project);
  expect((await page.request.get(directUrl.href)).status()).toBe(404);
  const financeContext = await page.context().browser()!.newContext();
  try {
    const finance = await financeContext.newPage();
    await signIn(finance,'finance');
    expect((await finance.request.get(directUrl.href)).status()).toBe(403);
  } finally { await financeContext.close(); }
});

test('Finance Ready saves a standalone daily minimum and an individually selected milestone', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  const {db,repo,finance,project,workers,day,rule} = seedInvoiceProject(info,'READYSPEC',14);
  try {
    db.sqlite.prepare('UPDATE project SET client_daily_minimum_minutes=120 WHERE id=?').run(project.id);
    const issuer = db.sqlite.prepare('SELECT legal_entity_id FROM billing_rule WHERE id=?').get(rule.id)!;
    repo.createBillingRule(finance, {projectId:project.id,legalEntityId:String(issuer.legal_entity_id),streamType:'milestone',
      cadenceType:'milestone',currency:'EUR',effectiveFrom:'2026-01-01'});
    const milestone = randomUUID();
    const insert = db.sqlite.prepare("INSERT INTO project_milestone(id,project_id,name,amount_minor,currency,due_on,approval_state,created_at,updated_at) VALUES(?,?,?,?,'EUR',?,'approved',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
    insert.run(milestone,project.id,'Chosen milestone',190000,day);
    insert.run(randomUUID(),project.id,'Unselected milestone',70000,day);
    await signIn(page,'owner');
    const ready = portal('/finance/ready?project='+project.id+'&lang=en');
    for (const [id,kind,amount] of [
      ['daily-minimum:'+project.id+':'+workers[0].userId+':'+day,'minimum',5000],
      [milestone,'milestone',190000],
    ] as const) {
      await page.goto(ready);
      const group = page.locator('[data-ready-project="'+project.id+'"]');
      const row = group.locator('[data-ready-source="'+id+'"]');
      await expect(row.getByRole('checkbox')).toBeEnabled();
      await group.locator('[data-ready-select-all]').uncheck();
      await row.getByRole('checkbox').check();
      await expect(group.locator('[data-ready-selected-total]')).toContainText((amount/100).toLocaleString('en-US',{minimumFractionDigits:2}));
      await group.locator('[data-ready-create-invoice]').click();
      const composer = page.locator('[data-invoice-composer]');
      await expect(composer.locator('.composer-record input:checked')).toHaveCount(1);
      await composer.locator('[data-ready-preview]').click();
      await expect(composer.locator('[data-ready-subtotal]')).toContainText((amount/100).toLocaleString('en-US',{minimumFractionDigits:2}));
      await composer.locator('[data-ready-create]').click();
      await composer.locator('[data-ready-draft]').click();
      await expect(page).toHaveURL(/\/billing\/invoices\/[^/?]+/);
      const invoiceId = new URL(page.url()).pathname.split('/').pop()!;
      expect(db.sqlite.prepare('SELECT total_minor FROM invoice WHERE id=?').get(invoiceId)?.total_minor).toBe(amount);
      const sourceRows = db.sqlite.prepare('SELECT source_type,source_id FROM invoice_line WHERE invoice_id=?').all(invoiceId);
      expect(sourceRows).toHaveLength(1);
      expect(sourceRows[0]?.source_type).toBe(kind === 'minimum' ? 'billing_adjustment' : 'milestone');
    }
  } finally {db.sqlite.close();}
});

test('Ready lets an owner recover an unpriced reassigned entry and set only its worker’s project rates', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(180_000);
  const fixture = seedReady(info, 'READYNORATE', 39, false, [['2026-11-11', 120]], 5000n, true);
  const readyUrl = portal('/finance/ready?' + new URLSearchParams({project: fixture.project, lang:'en'}));
  await signIn(page,'owner');
  await page.goto(portal('/finance/ready?lang=en'));
  await expect(page.locator('[data-ready-interactive="true"]')).toBeVisible();
  const items = page.locator('[data-ready-project="' + fixture.project + '"] details').first();
  if (!(await items.evaluate((element: HTMLDetailsElement) => element.open))) await items.locator('summary').click();
  const row = page.locator('[data-ready-source="' + fixture.source + '"]');
  await expect(row).toContainText('€100.00');
  await row.locator('[data-ready-edit]').click();
  const sheet = page.locator('[data-project-record-edit-sheet="hours"]');
  await sheet.getByRole('combobox',{name:'Worker',exact:true}).selectOption(fixture.unpricedWorker!);
  await sheet.locator('[data-owner-time-edit-submit]').click();
  await expect(sheet).toBeHidden();
  await expect(row).toHaveCount(0);
  await page.getByRole('link',{name:'Open the edited time entry'}).click();
  const rates = page.locator('[data-entry-hourly-rates]');
  await expect(rates.locator('[name=clientRate]')).toBeDisabled();
  await expect(rates.locator('[name=workerRate]')).toBeDisabled();
  await rates.locator('[data-entry-configure-rates]').click();
  await expect(page.locator('[name=ratePerson]')).toHaveValue(fixture.unpricedWorker!);
  await expect(page.locator('[name=rateDate]')).toHaveValue(fixture.date);
  const byPerson = page.locator('[data-rates-by-person]');
  const regular = byPerson.locator('tbody tr').filter({has:page.getByRole('rowheader',{name:'Work',exact:true})}).first();
  await regular.getByRole('button').click();
  async function save(kind:'client'|'pay', amount:string) {
    const form = byPerson.locator('form[data-rate-form^="'+kind+':"]');
    await expect(form.locator('[name=workerId]')).toHaveValue(fixture.unpricedWorker!);
    await expect(form.locator('[name=projectId]')).toHaveValue(fixture.project);
    await expect(form.locator('[name=effectiveFrom]')).toHaveValue(fixture.date);
    await form.locator('[name=amount]').fill(amount);
    const response = page.waitForResponse(r=>r.request().method()==='POST' && r.url().includes(kind==='client'?'saveClientRate':'saveWorkerPay'));
    await form.locator('button[type=submit]').click();
    expect((await response).ok()).toBe(true);
    await expect(form).toHaveCount(0);
  }
  await save('client','65');
  await byPerson.getByRole('button',{name:/change.*pay/i}).click();
  await save('pay','30');
  await page.goto(readyUrl);
  await expect(row).toContainText('€130.00');
  await row.locator('[data-ready-edit]').click();
  await expect(sheet.locator('[name=workerRate]')).toHaveAttribute('placeholder','30.00');
  await expect(sheet.locator('[name=clientRate]')).toHaveAttribute('placeholder','65.00');
  const db=createDatabase(readE2EFixturePointer().databasePath);
  try {
    expect(db.sqlite.prepare('SELECT count(*) n FROM client_labor_rate WHERE project_id=? AND worker_id IS NULL').get(fixture.project)?.n).toBe(0);
  } finally { db.sqlite.close(); }
});
