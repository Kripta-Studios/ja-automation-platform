import { expect, test } from '@playwright/test';
import { seedInvoiceProject } from './support/invoice-browser-project.js';
import { e2eLifecycleFixturesFor, portal, signIn } from './auth.js';

test('Owner opens the sources behind directory counts and a project setting', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await signIn(page, 'owner');
  await page.goto(portal('/manage?lang=en&includeInactive=1&includeArchived=1'));
  const domain = page
    .locator('.management-domain')
    .filter({ has: page.getByRole('link', { name: 'Projects and assignments', exact: true }) });
  const count = domain.locator('summary');
  const total = Number((await count.innerText()).match(/\d+/)![0]);
  await count.focus();
  await page.keyboard.press('Enter');
  const parts = await domain.locator('dd').allTextContents();
  expect(parts).toHaveLength(4);
  expect(parts.reduce((sum, n) => sum + Number(n), 0)).toEqual(total);
  await domain.getByRole('link', { name: 'Milestones', exact: true }).click();
  await expect(page).toHaveURL(/[?&]area=project_milestone/);
  expect(new URL(page.url()).searchParams.get('includeInactive')).toBe('1');
  expect(new URL(page.url()).searchParams.get('includeArchived')).toBe('1');
  const project = e2eLifecycleFixturesFor(testInfo.project.name).project;
  await page.goto(portal('/projects?lang=en&q=' + encodeURIComponent(project.projectNumber)));
  const roster = page
    .locator('a[href*="' + project.id + '"][href*="tab=team"][aria-label]')
    .filter({ visible: true })
    .first();
  await expect(roster).toBeVisible();
  await roster.click();
  await expect(page.locator('#project-panel-team')).toBeVisible();
  await page.goBack();
  await page
    .locator('a[href*="' + project.id + '"][href*="group=details"]')
    .filter({ visible: true })
    .first()
    .click();
  const details = page.locator('[data-hub-group="details"]');
  await expect(details).toHaveAttribute('open', '');
  await details.getByRole('button', { name: /schedule/i }).click();
  await expect(page.locator('#assistant-project-edit [name="startDate"]')).toBeFocused();
  await page.keyboard.press('Escape');
});

test('Worker cannot edit project details or open owner data management', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await signIn(page, 'worker');
  const response = await page.goto(portal('/manage'));
  expect(response?.status()).toBe(403);
  const project = e2eLifecycleFixturesFor(testInfo.project.name).project;
  await page.goto(portal('/projects/' + project.id + '?tab=settings&group=details'));
  await expect(page.locator('[data-project-edit-cta],.project-fact-edit')).toHaveCount(0);
});

test('Client hours total opens the same project sources', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await signIn(page, 'owner');
  const { client, project } = e2eLifecycleFixturesFor(testInfo.project.name);
  await page.goto(portal('/clients/' + client.id + '?lang=en'));
  const all = page.locator(
    '[data-client-projects] a[href*="' + project.id + '"][href*="hourDetail=client_all"]',
  );
  const total = (await all.innerText()).match(/\d+:\d{2} h/)![0];
  await all.click();
  const sources = page.locator('#hour-sources');
  await expect(sources.getByRole('heading')).toContainText(total);
  await expect(sources).toContainText('All time');
  await expect(sources).toContainText('Draft, submitted, sent back, approved or locked');
  await expect(page).toHaveURL(new RegExp(project.id + '.*hourDetail=client_all'));
});

test('Client figures reconcile to contributing projects and invoices', async ({page},info) => {
  test.setTimeout(180_000);
  const a=seedInvoiceProject(info,'CLIINVOICED',-19);
  const b=seedInvoiceProject(info,'CLIDRAFT',-20);
  try {
    const issued=a.repo.createInvoiceDraft(a.finance,a.rule.id,a.day,a.travelDay);
    a.repo.approveInvoiceDraft(a.finance,issued.id);
    a.repo.issueInvoice(a.finance,issued.id,'en');
    const draft=b.repo.createInvoiceDraft(b.finance,b.rule.id,b.day,b.travelDay);
    const client=e2eLifecycleFixturesFor(info.project.name).client;
    await signIn(page,'owner');
    await page.goto(portal('/clients?lang=en&q='+encodeURIComponent(client.displayName)),{waitUntil:'domcontentloaded'});
    const row=page.locator('[data-client-id="'+client.id+'"]');
    await row.locator('.client-row__owed').click();
    const invoices=page.locator('[data-client-invoices]');
    await expect(invoices.getByRole('heading')).toContainText('Outstanding balance');
    await expect(invoices.locator('a[href*="'+issued.id+'"]').first()).toBeVisible();
    await expect(invoices.locator('a[href*="'+draft.id+'"]')).toHaveCount(0);
    await invoices.locator('a.client-muted[href*="'+issued.id+'"]').click();
    await expect(page).toHaveURL(new RegExp('/billing/invoices/'+issued.id));
    await page.goto(portal('/clients/'+client.id+'?lang=en'));
    await page.locator('.client-figure a[href*="invoiceScope=issued"]').click();
    await expect(invoices.getByRole('heading')).toContainText('Invoiced');
    await expect(invoices.locator('a[href*="'+issued.id+'"]').first()).toBeVisible();
    await expect(invoices.locator('a[href*="'+draft.id+'"]')).toHaveCount(0);
    await invoices.getByRole('link',{name:'View all invoices'}).click();
    await expect(invoices.locator('a[href*="'+draft.id+'"]').first()).toBeVisible();
    await page.locator('.client-figure a[href*="projectScope=open"]').click();
    const projects=page.locator('[data-client-projects]');
    await expect(projects.getByRole('heading')).toContainText('Active projects');
    const count=a.db.sqlite.prepare("SELECT COUNT(*) n FROM project WHERE client_id=? AND status IN ('active','planned','paused','closing')").get(client.id)!.n;
    await expect(projects.locator('li')).toHaveCount(Number(count));
    await projects.getByRole('link',{name:'View all projects'}).click();
    await expect(projects.getByRole('heading')).toContainText('Projects');
  } finally {a.db.sqlite.close();b.db.sqlite.close();}
});

test('Owner changes the internal cost directly from a project assignment rate row', async ({page},info) => {
  test.setTimeout(180_000);
  const a=seedInvoiceProject(info,'COSTROW',-23);
  try {
    await signIn(page,'owner');
    await page.goto(portal('/finance?'+new URLSearchParams({view:'commercial',project:a.project.id,lang:'en'})));
    await page.waitForLoadState('networkidle');
    const assignment=page.locator('[data-rate-person]').first();
    await assignment.locator('[data-rate-edit-cost]').click();
    const form=page.locator('form[data-rate-form^="cost:"]:visible');
    const workerId=await form.locator('[name=workerId]').inputValue();
    const prior=await form.locator('[name=amount]').inputValue();
    expect(Number(prior)).toBeGreaterThan(0);
    await form.locator('[name=amount]').fill('39.75');
    const date=await form.locator('[name=effectiveFrom]').inputValue();
    const saved=page.waitForResponse(response=>response.request().method()==='POST' && response.url().includes('saveWorkerCost'));
    await form.locator('[type=submit]').click();
    expect((await saved).ok()).toBe(true);
    await expect(assignment).toContainText('39.75');
    expect(a.db.sqlite.prepare('SELECT hourly_rate_minor FROM internal_cost_rule WHERE project_id=? AND worker_id=? AND effective_from=? ORDER BY rowid DESC LIMIT 1').get(a.project.id,workerId,date)?.hourly_rate_minor).toBe(3975);
  } finally {a.db.sqlite.close();}
});
