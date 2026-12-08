import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './auth.js';

/**
 * New invoice currency seams in the browser (see composer-currency-fx.browser.config.ts):
 * 1. the owner edits a row's rate, then changes the project's invoice currency: the row edit is
 *    cleared and "Line changes were cleared because the currency changed." is shown;
 * 2. "Invoice in another currency": AED shows the USD-peg rate, the owner overrides it (manual),
 *    the live preview follows, Apply converts the composer, and the saved draft is in AED.
 * Screenshots at 1280 and 390 px; no amount may wrap after its decimal point.
 */
test.skip(process.env.JA_COMPOSERFX_BROWSER !== '1', 'Local-only: run with composer-currency-fx.browser.config.ts');

const shots = process.env.JA_COMPOSERFX_SHOTS ?? '/tmp/claude-composer-shots';
const port = process.env.JA_COMPOSERFX_PORT ?? '4293';
const app = new URL(`http://127.0.0.1:${port}/j-aautomation/app`);
const PROJECT_CURRENCY = process.env.JA_COMPOSERFX_SWITCH_TO ?? 'EUR';

async function shot(page: Page, name: string) {
  mkdirSync(shots, { recursive: true });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(shots, `${name}-${width}.png`), fullPage: true });
    expect(await wrappedAmounts(page), `wrapped amounts at ${width}px (${name})`).toEqual([]);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

/** Amounts ("AED 1,885.38", "€45.00/h") rendered over more than one line inside the composer. */
async function wrappedAmounts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const money = /(?:[A-Z]{1,3}\p{Sc}|\p{Sc}|\b[A-Z]{3})[\s ]?-?\d{1,3}(?:[.,  ]?\d{3})*[.,]\d{2}|\d{1,3}(?:[.,  ]?\d{3})*[.,]\d{2}[\s ]?(?:\p{Sc}|[A-Z]{3}\b)/gu;
    const root = document.querySelector('[data-quick-invoice]') ?? document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const hits: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      for (const match of text.matchAll(money)) {
        const range = document.createRange();
        range.setStart(node, match.index!);
        range.setEnd(node, match.index! + match[0].length);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
        if (tops.size > 1) hits.push(match[0]);
      }
    }
    return hits;
  });
}

/** An ECB EUR→USD rate for the last business day, so the AED proposal can be derived via the peg. */
function seedEcbUsdRate(): string {
  const day = new Date();
  do day.setDate(day.getDate() - 1);
  while (day.getDay() === 0 || day.getDay() === 6);
  const iso = day.toISOString().slice(0, 10);
  const db = new DatabaseSync(process.env.JA_E2E_DATABASE_PATH!);
  try {
    db.prepare(
      `INSERT OR IGNORE INTO exchange_rate(rate_date,base_currency,quote_currency,rate_decimal,source,fetched_at)
       VALUES(?,'EUR','USD','1.0865','ECB',?)`,
    ).run(iso, new Date().toISOString());
  } finally {
    db.close();
  }
  return iso;
}

function invoiceRow(id: string) {
  const db = new DatabaseSync(process.env.JA_E2E_DATABASE_PATH!, { readOnly: true });
  try {
    const invoice = db.prepare('SELECT currency, snapshot_json FROM invoice WHERE id=?').get(id) as
      | { currency: string; snapshot_json: string | null }
      | undefined;
    const lines = db.prepare('SELECT unit_price_minor, subtotal_minor FROM invoice_line WHERE invoice_id=?').all(id);
    return { invoice, lines };
  } finally {
    db.close();
  }
}

test.describe.configure({ mode: 'serial' });
/** Project used by the FX test; the currency test takes another one. */
let fxProject = '';

/** vite dev may reload the page while it optimizes dependencies on a cold start: try again. */
async function visit(page: Page, url: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined);
      return;
    } catch (error) {
      if (attempt >= 2) throw error;
    }
  }
}

async function openComposer(page: Page, avoid = '', prefer = '') {
  // A cold vite dev server can time out compiling the billing page on a busy machine (500):
  // load it until it renders.
  await expect(async () => {
    await visit(page, `${app.href}/billing?lang=en`);
    await expect(page.getByRole('button', { name: 'New invoice' }).first()).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 360_000, intervals: [5_000] });
  const composer = page.locator('[data-quick-invoice]');
  // The button works once the page is hydrated: press it again until the composer opens.
  await expect(async () => {
    if (!(await composer.isVisible())) await page.getByRole('button', { name: 'New invoice' }).first().click();
    await expect(composer).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 120_000 });
  // A project with unbilled hours and editable rows (not the one an earlier step used).
  const candidates = composer.locator('.quick-invoice__project', { has: page.locator('.quick-invoice__unbilled') });
  await expect(candidates.first()).toBeVisible({ timeout: 60_000 });
  const names = (await candidates.locator('strong').allTextContents())
    .filter((name) => !avoid || !name.includes(avoid))
    .sort((a, b) => Number(Boolean(prefer) && b.includes(prefer)) - Number(Boolean(prefer) && a.includes(prefer)));
  let name = '';
  for (const candidate of names) {
    if (name) break;
    const change = composer.locator('.quick-invoice__chosen button', { hasText: 'Change' });
    if (await change.isVisible()) await change.click();
    await composer.locator('.quick-invoice__project', { hasText: candidate }).first().click();
    const ready = await composer
      .locator('[data-line-edit-open]')
      .first()
      .waitFor({ state: 'visible', timeout: 45_000 })
      .then(() => true, () => false);
    if (ready) name = candidate;
  }
  expect(name, 'a demo project with editable invoice rows').not.toBe('');
  return { composer, name };
}

test('per-invoice FX: AED shows the peg rate, the owner overrides it, the draft is in AED', async ({ page }) => {
  test.setTimeout(900_000);
  seedEcbUsdRate();
  await signIn(page, 'owner', app);
  const { composer, name } = await openComposer(page);
  fxProject = name;
  await shot(page, '01-composer');

  const fxPanel = composer.locator('[data-invoice-fx-panel]');
  await expect(fxPanel).toBeVisible();
  await fxPanel.locator('[data-fx-currency]').selectOption('AED');
  const proposal = fxPanel.locator('[data-fx-proposal]');
  await expect(proposal).toBeVisible({ timeout: 30_000 });
  await expect(proposal).toContainText('1 USD = 3.6725 AED');
  await expect(proposal).toContainText('USD peg');
  const rate = fxPanel.locator('[data-fx-rate]');
  await expect(rate).toHaveValue('3.6725');
  await expect(rate).toHaveAttribute('data-fx-source', 'ECB_USD_PEG');
  const total = fxPanel.locator('[data-fx-preview-total]');
  await expect(total).toBeVisible();
  const proposedTotal = await total.getAttribute('data-fx-preview-total');
  await expect(fxPanel.locator('[data-fx-preview-rate]').first()).toContainText('AED');
  await shot(page, '02-fx-proposed');

  // Override: a manual rate; the preview follows.
  await rate.fill('4');
  await expect(rate).toHaveAttribute('data-fx-source', 'manual');
  await expect(fxPanel.locator('[data-fx-manual]').first()).toBeVisible();
  await expect(fxPanel.locator('[data-fx-use-proposed]')).toBeVisible();
  await expect(total).not.toHaveAttribute('data-fx-preview-total', proposedTotal ?? '');
  await shot(page, '03-fx-manual');

  await fxPanel.locator('[data-fx-apply]').click();
  await expect(composer.locator('[data-fx-applied="AED"]')).toBeVisible({ timeout: 60_000 });
  await expect(composer.locator('[data-fx-applied="AED"]')).toContainText('1 USD = 4 AED');
  const appliedTotal = await composer.locator('[data-quick-invoice-total]').getAttribute('data-quick-invoice-total');
  expect(appliedTotal).toBeTruthy();
  await shot(page, '04-fx-applied');

  // Save the draft: it is in AED with the manual rate recorded; project rates untouched.
  await composer.locator('[data-quick-invoice-create]').click();
  await page.waitForURL(/\/billing\/invoices\/[0-9a-f-]{36}/u, { timeout: 60_000 });
  const id = /invoices\/([0-9a-f-]{36})/u.exec(page.url())![1]!;
  const saved = invoiceRow(id);
  expect(saved.invoice?.currency).toBe('AED');
  const fx = JSON.parse(saved.invoice?.snapshot_json ?? '{}').fx;
  expect(fx).toMatchObject({ functionalCurrency: 'USD', documentCurrency: 'AED', rate: '4', rateSource: 'manual' });
  expect(saved.lines.length).toBeGreaterThan(0);
  await shot(page, '05-draft');
});

test('changing the invoice currency clears row edits and says so', async ({ page }) => {
  test.setTimeout(900_000);
  const rateDate = seedEcbUsdRate();
  await signIn(page, 'owner', app);
  const { composer } = await openComposer(page, fxProject, 'C-0003');

  // Edit a row's rate.
  await composer.locator('[data-line-edit-open]').first().click();
  await composer.locator('[data-line-edit-rate]').fill('99');
  await composer.locator('[data-line-edit-apply]').click();
  await expect(composer.getByText('Edited for this invoice').first()).toBeVisible({ timeout: 30_000 });
  await shot(page, '06-line-edited');

  // Change the project's invoice currency (the currency next to the client name).
  await composer.locator('[data-quick-invoice-project] .currency-trigger').click();
  const panel = page.locator('.currency-panel:popover-open');
  await expect(panel).toBeVisible();
  await panel.locator('select').selectOption(PROJECT_CURRENCY);
  const use = panel.locator('button.use');
  await expect(use.or(panel.locator('.problem').first())).toBeVisible({ timeout: 30_000 });
  if (await panel.locator('.confirm input').count()) await panel.locator('.confirm input').check();
  await shot(page, '07-currency-switch');
  await expect(use, 'the currency switch must be allowed on the demo project').toBeEnabled();
  await use.click();
  await expect(composer.locator('[data-quick-invoice-currency-cleared]')).toHaveText(
    'Line changes were cleared because the currency changed.',
    { timeout: 60_000 },
  );
  await page.keyboard.press('Escape');
  await expect(composer.getByText('Edited for this invoice')).toHaveCount(0);
  await expect(composer.locator('[data-quick-invoice-project]')).toContainText(PROJECT_CURRENCY);
  await shot(page, '08-currency-cleared');

  // Now an EUR project: AED is derived from the ECB USD rate and the USD peg (when it can be priced).
  const fxPanel = composer.locator('[data-invoice-fx-panel]');
  if (await fxPanel.isVisible()) {
    await fxPanel.locator('[data-fx-currency]').selectOption('AED');
    const proposal = fxPanel.locator('[data-fx-proposal]');
    await expect(proposal).toBeVisible({ timeout: 30_000 });
    const [y, m, d] = rateDate.split('-');
    await expect(proposal).toContainText(`1 ${PROJECT_CURRENCY} = 3.9902 AED`);
    await expect(proposal).toContainText('derived from USD peg 3.6725');
    await expect(proposal).toContainText(`${d}/${m}/${y}`);
    await shot(page, '09-fx-eur-aed');
  } else {
    test.info().annotations.push({ type: 'note', description: 'EUR preview not ready (rates needed): EUR→AED panel not shown' });
  }
});
