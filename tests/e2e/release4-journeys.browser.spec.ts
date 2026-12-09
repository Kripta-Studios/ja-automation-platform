import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './auth.js';

/**
 * Release-4 owner journeys in a real browser (see release4-journeys.browser.config.ts): Billing
 * setup "Attach billed service reports…", the owner's project currency change with issued / open
 * invoices, and "Invoice in another currency" (ECB, USD peg, stale, manual rate, apply, draft). Every
 * step records the on-screen English labels to $JA_JOURNEYS_SHOTS/labels.jsonl so click-by-click
 * instructions can be written from what the screen really says.
 */
test.skip(process.env.JA_JOURNEYS_BROWSER !== '1', 'Local-only: run with release4-journeys.browser.config.ts');
test.describe.configure({ mode: 'serial' });

const shots = process.env.JA_JOURNEYS_SHOTS ?? '/tmp/claude-journeys-shots';
const port = process.env.JA_JOURNEYS_PORT ?? '4511';
const app = new URL(`http://127.0.0.1:${port}/j-aautomation/app`);

function db() {
  return new DatabaseSync(process.env.JA_E2E_DATABASE_PATH!);
}
function one<T>(sql: string, ...args: Array<string | number | null>): T | undefined {
  const sqlite = db();
  try {
    return sqlite.prepare(sql).get(...args) as T | undefined;
  } finally {
    sqlite.close();
  }
}
function all<T>(sql: string, ...args: Array<string | number | null>): T[] {
  const sqlite = db();
  try {
    return sqlite.prepare(sql).all(...args) as T[];
  } finally {
    sqlite.close();
  }
}
const projectId = (number: string) => one<{ id: string }>('SELECT id FROM project WHERE project_number=?', number)!.id;

async function shot(page: Page, name: string) {
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
}
async function record(step: string, what: string, target: Locator | string) {
  mkdirSync(shots, { recursive: true });
  const text = typeof target === 'string' ? target : await target.innerText({ timeout: 15_000 }).catch((error) => `<<${String(error).slice(0, 120)}>>`);
  appendFileSync(join(shots, 'labels.jsonl'), JSON.stringify({ step, what, text }) + '\n');
}
async function visit(page: Page, url: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180_000 });
      await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined);
      return;
    } catch (error) {
      if (attempt >= 2) throw error;
    }
  }
}

test('4. Billing setup: "Attach billed service reports to invoice emails" toggles and persists', async ({ page }) => {
  await signIn(page, 'owner', app);
  const id = projectId('C-0002-P-002');
  await visit(page, `${app.href}/projects/${id}?tab=billing&lang=en#project-panel-billing`);
  const box = page.locator('[data-project-attach-billed-documents-stream]').first();
  await expect(box).toBeVisible({ timeout: 60_000 });
  await box.scrollIntoViewIfNeeded();
  await record('4', 'attach setting', page.locator('[data-project-attach-billed-documents]'));
  await shot(page, '4-01-billing-setup');
  const before = await box.isChecked();
  await box.click();
  await expect(page.locator('[data-project-attach-billed-documents] [role="status"]')).toBeVisible({ timeout: 30_000 });
  await record('4', 'after toggle', page.locator('[data-project-attach-billed-documents]'));
  await visit(page, `${app.href}/projects/${id}?tab=billing&lang=en#project-panel-billing`);
  await expect(page.locator('[data-project-attach-billed-documents-stream]').first()).toBeChecked({ checked: !before, timeout: 60_000 });
  // Back on (the default) for the send test.
  await page.locator('[data-project-attach-billed-documents-stream]').first().click();
  await expect(page.locator('[data-project-attach-billed-documents] [role="status"]')).toBeVisible({ timeout: 30_000 });
  await visit(page, `${app.href}/projects/${id}?tab=billing&lang=en#project-panel-billing`);
  await expect(page.locator('[data-project-attach-billed-documents-stream]').first()).toBeChecked({ checked: before, timeout: 60_000 });
  await record('4', 'before/after', JSON.stringify({ before, toggled: !before, restored: before }));
});

/** The composer of one project, opened from Projects → project → "New invoice". */
async function openProjectComposer(page: Page, number: string, name: string) {
  const id = projectId(number);
  await visit(page, `${app.href}/projects/${id}?lang=en`);
  const newInvoice = page.getByRole('link', { name: 'New invoice', exact: true }).first();
  await expect(newInvoice).toBeVisible({ timeout: 120_000 });
  await record(name, 'project page New invoice button', newInvoice);
  const href = await newInvoice.getAttribute('href');
  const composer = page.locator('[data-quick-invoice]');
  await expect(async () => {
    if (!(await composer.isVisible())) await visit(page, new URL(href!, app).href);
    await expect(composer.locator(`[data-quick-invoice-project="${id}"]`)).toBeVisible({ timeout: 15_000 });
  }).toPass({ timeout: 360_000, intervals: [5_000] });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  return { composer, id };
}

function invoicesOf(project: string) {
  return all<{ id: string; invoice_number: string | null; state: string; currency: string; total_minor: number }>(
    'SELECT id, invoice_number, state, currency, total_minor FROM invoice WHERE project_id=? ORDER BY created_at',
    project,
  );
}

async function switchProjectCurrency(page: Page, composer: Locator, step: string, to: string) {
  await composer.locator('[data-quick-invoice-project] .currency-trigger').click();
  const panel = page.locator('.currency-panel:popover-open');
  await expect(panel).toBeVisible();
  await record(step, 'currency panel (closed state)', panel);
  await panel.locator('select').selectOption(to);
  const use = panel.locator('button.use');
  await expect(use.or(panel.locator('.problem').first())).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(500);
  await record(step, `currency panel → ${to}`, panel);
  await shot(page, `${step}-currency-panel`);
  const addCurrency = panel.getByRole('link', { name: `Add ${to} to your company` });
  if ((await addCurrency.count()) && !(await use.count())) {
    // The demo issuer has no EUR side yet: add it the way the owner would, then come back.
    const back = page.url();
    const href = (await addCurrency.first().getAttribute('href'))!;
    const entity = new URL(href, app).searchParams.get('issuerSettings')!;
    await visit(page, new URL(href, app).href);
    const form = page.locator(`form[data-issuer-add-currency]:has(input[name="sourceLegalEntityId"][value="${entity}"])`);
    await shot(page, `${step}-add-currency-landing`);
    await record(step, 'add-currency link lands with the form visible?', String(await form.isVisible()));
    // The form sits in the collapsed "Invoice issuers (J&A Automation)" list: open it, then "Add a currency".
    const directory = page.locator('details.billing-section__issuer-directory');
    if (!(await directory.evaluate((el) => (el as HTMLDetailsElement).open))) {
      await record(step, 'issuer directory summary', directory.locator('summary').first());
      await directory.locator('summary').first().click();
    }
    const details = form.locator('xpath=ancestor::details[1]');
    await details.locator('summary').first().scrollIntoViewIfNeeded();
    if (!(await form.isVisible())) {
      await record(step, 'add currency summary', details.locator('summary').first());
      await details.locator('summary').first().click();
    }
    await expect(form).toBeVisible({ timeout: 30_000 });
    await record(step, 'add currency form', form);
    await form.locator('select[name="currency"]').selectOption(to);
    await shot(page, `${step}-add-currency-form`);
    await form.locator('button[type="submit"]').click();
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(1500);
    await record(step, 'after add currency', page.locator('main').getByRole('status').or(page.locator('main').getByRole('alert')).first());
    await shot(page, `${step}-add-currency-done`);
    await visit(page, back);
    await expect(composer.locator('[data-quick-invoice-project]')).toBeVisible({ timeout: 120_000 });
    await composer.locator('[data-quick-invoice-project] .currency-trigger').click();
    await expect(panel).toBeVisible();
    await panel.locator('select').selectOption(to);
    await expect(use.or(panel.locator('.problem').first())).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(500);
    await record(step, `currency panel → ${to} (after adding ${to})`, panel);
    await shot(page, `${step}-currency-panel-2`);
  }
  const confirm = panel.locator('.confirm input');
  if (await confirm.count()) {
    await expect(use, 'Use button disabled before the "I understand" tick').toBeDisabled();
    await confirm.check();
  }
  await expect(use).toBeEnabled();
  await record(step, 'use button', use);
  await use.click();
  await page.waitForTimeout(3000);
  await record(step, 'panel after use', panel.or(composer.locator('[data-quick-invoice-project]')).first());
  await shot(page, `${step}-currency-done`);
  await page.keyboard.press('Escape');
}

test('3. Owner changes a project currency with an issued invoice and with open drafts: warned, confirmed, not blocked', async ({ page }) => {
  await signIn(page, 'owner', app);
  // P-002: one issued invoice (DEMO-2026-00001, USD).
  {
    const before = invoicesOf(projectId('C-0002-P-002'));
    await record('3a', 'db before', JSON.stringify(before));
    const { composer } = await openProjectComposer(page, 'C-0002-P-002', '3a');
    await shot(page, '3a-composer');
    await switchProjectCurrency(page, composer, '3a', 'EUR');
    const after = invoicesOf(projectId('C-0002-P-002'));
    await record('3a', 'db after', JSON.stringify(after));
    expect(one<{ currency: string }>('SELECT currency FROM project WHERE project_number=?', 'C-0002-P-002')?.currency).toBe('EUR');
    const issued = after.find((row) => row.invoice_number === 'DEMO-2026-00001');
    expect(issued).toMatchObject({ currency: 'USD', state: 'issued' });
  }
  // P-001: three open drafts (hours, expenses, milestone).
  {
    const before = invoicesOf(projectId('C-0001-P-001'));
    await record('3b', 'db before', JSON.stringify(before));
    const { composer } = await openProjectComposer(page, 'C-0001-P-001', '3b');
    await switchProjectCurrency(page, composer, '3b', 'EUR');
    const after = invoicesOf(projectId('C-0001-P-001'));
    await record('3b', 'db after', JSON.stringify(after));
    expect(one<{ currency: string }>('SELECT currency FROM project WHERE project_number=?', 'C-0001-P-001')?.currency).toBe('EUR');
  }
});

/** ECB rows: EUR→USD on the last business day; EUR→GBP 10 business days ago (stale). */
function seedRates() {
  const businessDay = (back: number) => {
    const day = new Date();
    let left = back;
    while (left > 0) {
      day.setDate(day.getDate() - 1);
      if (day.getDay() !== 0 && day.getDay() !== 6) left--;
    }
    return day.toISOString().slice(0, 10);
  };
  const sqlite = db();
  try {
    const insert = sqlite.prepare(
      `INSERT OR IGNORE INTO exchange_rate(rate_date,base_currency,quote_currency,rate_decimal,source,fetched_at)
       VALUES(?,'EUR',?,?,'ECB',?)`,
    );
    insert.run(businessDay(1), 'USD', '1.0865', new Date().toISOString());
    insert.run(businessDay(10), 'GBP', '0.8500', new Date().toISOString());
  } finally {
    sqlite.close();
  }
  return { usdDay: businessDay(1), gbpDay: businessDay(10) };
}

function projectRates(project: string) {
  return JSON.stringify({
    rules: all('SELECT * FROM billing_rule WHERE project_id=? ORDER BY id', project),
    clientRates: all('SELECT * FROM client_labor_rate WHERE project_id=? ORDER BY id', project),
  });
}

test('1/2. EUR project: Invoice in another currency (ECB USD, stale GBP, AED via USD peg, manual rate, apply, draft)', async ({ page }) => {
  const days = seedRates();
  await record('1', 'seeded rate days', JSON.stringify(days));
  await signIn(page, 'owner', app);
  const { composer, id } = await openProjectComposer(page, 'C-0001-P-001', '1');
  // After the switch to EUR the people have no EUR client rate yet: set €45.00/h as the project rate.
  const missingRate = composer.getByRole('textbox', { name: /^Client rate for / }).first();
  if (await missingRate.isVisible({ timeout: 60_000 }).catch(() => false)) {
    const group = missingRate.locator('xpath=ancestor::*[@role="group"][1]');
    await record('1', 'missing client rate group', group);
    await shot(page, '1-00-missing-eur-rate');
    await missingRate.fill('45');
    await missingRate.locator('xpath=ancestor::li[1]').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(composer.getByRole('textbox', { name: /^Client rate for / })).toHaveCount(0, { timeout: 90_000 });
    await page.waitForLoadState('networkidle').catch(() => undefined);
  }
  const ratesBefore = projectRates(id);
  await expect(composer.locator('[data-line-edit-open]').first()).toBeVisible({ timeout: 120_000 });
  await record('1', 'composer', composer);
  await shot(page, '1-01-composer-eur');

  // Seam (addendum A): a line edit in EUR (description + rate) before converting.
  await composer.locator('[data-line-edit-open]').first().click();
  const editor = composer.locator('[data-line-edit-description]').locator('xpath=ancestor::*[.//*[@data-line-edit-apply]][1]');
  await record('2', 'line editor', editor);
  await composer.locator('[data-line-edit-description]').fill('Commissioning – site work (edited)');
  await composer.locator('[data-line-edit-rate]').fill('50');
  await shot(page, '2-01-line-editor');
  await composer.locator('[data-line-edit-apply]').click();
  await expect(composer.getByText('Edited for this invoice').first()).toBeVisible({ timeout: 60_000 });
  await shot(page, '2-02-line-edited');

  const fx = composer.locator('[data-invoice-fx-panel]');
  await expect(fx).toBeVisible();
  await fx.scrollIntoViewIfNeeded();
  await record('1', 'fx panel (start)', fx);
  await record('1', 'fx currency options', (await fx.locator('[data-fx-currency] option').allTextContents()).join(' | '));

  // USD: ECB rate.
  await fx.locator('[data-fx-currency]').selectOption('USD');
  await expect(fx.locator('[data-fx-proposal]')).toBeVisible({ timeout: 60_000 });
  await record('1-usd', 'fx panel USD', fx);
  await expect(fx.locator('[data-fx-proposal]')).toContainText('1 EUR = 1.0865 USD');
  await expect(fx.locator('[data-fx-proposal]')).toContainText('ECB');
  await shot(page, '1-02-fx-usd');

  // GBP: an old ECB rate is flagged.
  await fx.locator('[data-fx-currency]').selectOption('GBP');
  await expect(fx.locator('[data-fx-proposal]')).toBeVisible({ timeout: 60_000 });
  await record('1-gbp', 'fx panel GBP (stale)', fx);
  await expect(fx.locator('[data-fx-stale]')).toBeVisible();
  await expect(fx.locator('[data-fx-apply]')).toBeDisabled();
  await fx.locator('[data-fx-stale-ack]').check();
  await expect(fx.locator('[data-fx-apply]')).toBeEnabled();
  await shot(page, '1-03-fx-gbp-stale');

  // A currency without any published rate (manual entry).
  const options = await fx.locator('[data-fx-currency] option').evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value));
  const unpublished = options.find((code) => code && !['USD', 'GBP', 'AED', 'EUR'].includes(code));
  if (unpublished) {
    await fx.locator('[data-fx-currency]').selectOption(unpublished);
    await expect(fx.locator('[data-fx-manual-required], [data-fx-proposal]').first()).toBeVisible({ timeout: 60_000 });
    await record(`1-${unpublished}`, 'fx panel no published rate', fx);
  }

  // AED: derived from the ECB USD rate and the USD peg.
  await fx.locator('[data-fx-currency]').selectOption('AED');
  const proposal = fx.locator('[data-fx-proposal]');
  await expect(proposal).toBeVisible({ timeout: 60_000 });
  await expect(proposal).toContainText('1 EUR = 3.9902 AED');
  await expect(proposal).toContainText('derived from USD peg 3.6725');
  await record('1-aed', 'fx panel AED (proposed)', fx);
  await shot(page, '1-04-fx-aed-proposed');
  const rate = fx.locator('[data-fx-rate]');
  await expect(rate).toHaveValue('3.9902');
  await expect(rate).toBeEditable();
  const firstRate = fx.locator('[data-fx-preview-rate]').first();
  await record('1-aed', 'first preview rate (proposed)', firstRate);
  const proposedText = await firstRate.innerText();
  await rate.fill('4.1');
  await expect(rate).toHaveAttribute('data-fx-source', 'manual');
  await expect(firstRate).not.toHaveText(proposedText);
  await fx.locator('[data-fx-note]').fill('Rate agreed with the client');
  await record('1-aed', 'fx panel AED (manual 4.1)', fx);
  await shot(page, '1-05-fx-aed-manual');
  await record('1-aed', 'apply button', fx.locator('[data-fx-apply]'));
  await fx.locator('[data-fx-apply]').click();
  await expect(composer.locator('[data-fx-applied="AED"]')).toBeVisible({ timeout: 90_000 });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await record('1-aed', 'fx panel applied', fx);
  const cleared = composer.locator('[data-quick-invoice-currency-cleared]');
  await record('2', 'currency cleared note after FX apply', (await cleared.count()) ? cleared : 'NO NOTE');
  await record('2', 'edited markers after FX apply', String(await composer.getByText('Edited for this invoice').count()));
  await record('2', 'edited description kept', String(await composer.getByText('Commissioning – site work (edited)').count()));
  await record('1-aed', 'composer after apply', composer);
  await shot(page, '1-06-fx-applied');
  const actionbar = page.locator('[data-quick-invoice-actionbar]');
  await record('1-aed', 'action bar (issue blocked?)', actionbar);
  const bank = composer.locator('[data-fx-bank-missing]');
  await record('1-aed', 'bank missing warning', (await bank.count()) ? bank : 'NONE');

  // Try to issue (expected: blocked without AED bank details) — record what the screen says.
  const issue = page.locator('[data-quick-invoice-issue]');
  if (await issue.count()) {
    await issue.click();
    const confirm = page.locator('[data-quick-invoice-issue-confirm]');
    if (await confirm.isVisible().catch(() => false)) {
      await record('1-aed', 'issue confirm', page.locator('[data-quick-invoice-confirm]'));
      await shot(page, '1-07-issue-confirm');
      await confirm.click();
      await page.waitForTimeout(8000);
      await record('1-aed', 'after issue click', page.locator('[data-quick-invoice-actionbar]').or(page.locator('main')).first());
      await shot(page, '1-08-after-issue');
    }
  } else {
    const resolve = page.locator('[data-quick-invoice-resolve]');
    await record('1-aed', 'resolve button (issue blocked)', (await resolve.count()) ? resolve : 'NONE');
  }
  const issuedAed = all<{ id: string; state: string; invoice_number: string | null; currency: string; snapshot_json: string | null }>(
    "SELECT id,state,invoice_number,currency,snapshot_json FROM invoice WHERE project_id=? AND currency='AED' ORDER BY created_at DESC",
    id,
  );
  await record('1-aed', 'AED invoices after issue attempt', JSON.stringify(issuedAed.map((row) => ({ ...row, snapshot_json: row.snapshot_json ? JSON.parse(row.snapshot_json).fx ?? null : null }))));

  // Save as a draft if not issued, then look at the draft page.
  if (!page.url().includes('/billing/invoices/')) {
    const save = page.locator('[data-quick-invoice-create]');
    if (await save.count()) {
      await record('1-aed', 'save draft button', save);
      await save.click();
      await page.waitForURL(/\/billing\/invoices\/[0-9a-f-]{36}/u, { timeout: 90_000 }).catch(() => undefined);
    }
  }
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await shot(page, '1-09-invoice-page');
  const main = page.locator('main').first();
  const text = await main.innerText().catch(() => '');
  await record('1-aed', 'invoice page lines mentioning rate/AED', text.split('\n').filter((line) => /AED|rate|EUR|peg|ECB|manual|bank/iu.test(line)).join('\n'));
  const match = /invoices\/([0-9a-f-]{36})/u.exec(page.url());
  if (match) {
    const row = one<{ currency: string; state: string; snapshot_json: string | null }>('SELECT currency,state,snapshot_json FROM invoice WHERE id=?', match[1]!);
    await record('1-aed', 'draft db', JSON.stringify({ currency: row?.currency, state: row?.state, fx: row?.snapshot_json ? JSON.parse(row.snapshot_json).fx : null }));
    expect(row?.currency).toBe('AED');
    const bankBlocker = page.locator('[data-invoice-blocker="issuer_bank_details_missing_for_currency"]');
    await record('1-aed', 'draft page bank blocker', (await bankBlocker.count()) ? bankBlocker : 'NONE');
    if (await bankBlocker.count()) await expect(bankBlocker).toContainText('no bank details');
    const audit = all<{ action: string; details: string | null }>(
      "SELECT action, substr(COALESCE(details_json,'')||' '||COALESCE(after_json,''),1,800) details FROM audit_event WHERE entity_id=? ORDER BY occurred_at",
      match[1]!,
    );
    await record('1-aed', 'audit rows', JSON.stringify(audit).slice(0, 3000));
    // The draft PDF preview, if the page offers one.
    const pdfLink = page.locator('a[href*="/pdf"]').first();
    if (await pdfLink.count()) {
      const href = await pdfLink.getAttribute('href');
      const response = await page.request.get(new URL(href!, app).href);
      await record('1-aed', 'pdf link', JSON.stringify({ href, status: response.status(), type: response.headers()['content-type'] }));
      if (response.ok() && (response.headers()['content-type'] ?? '').includes('pdf')) {
        mkdirSync(shots, { recursive: true });
        const { writeFileSync } = await import('node:fs');
        writeFileSync(join(shots, '1-draft.pdf'), await response.body());
      }
    }
  }
  expect(projectRates(id), 'project rates untouched by the per-invoice conversion').toBe(ratesBefore);
});
