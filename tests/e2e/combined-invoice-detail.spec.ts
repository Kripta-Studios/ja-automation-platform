import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';

type Row = Record<string, string | number | null>;

function cloneRow(
  db: DatabaseSync,
  table: 'invoice' | 'invoice_line',
  source: Row,
  overrides: Row,
): void {
  const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (row) => row.name,
  );
  const values = columns.map((column) =>
    column in overrides ? overrides[column] : source[column],
  );
  db.prepare(
    `INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`,
  ).run(...values);
}

function createMixedPreviewFixture(): { id: string; labor: string; expense: string } {
  const db = new DatabaseSync(readE2EFixturePointer().databasePath);
  try {
    const invoices = db
      .prepare(
        `SELECT labor.id labor_id,expense.id expense_id
         FROM invoice labor JOIN invoice expense ON expense.project_id=labor.project_id
        WHERE labor.state='draft' AND expense.state='draft'
          AND labor.stream_type='labor' AND expense.stream_type='expense'
          AND EXISTS(SELECT 1 FROM invoice_line WHERE invoice_id=labor.id)
          AND EXISTS(SELECT 1 FROM invoice_line WHERE invoice_id=expense.id)
        LIMIT 1`,
      )
      .get() as { labor_id: string; expense_id: string } | undefined;
    if (!invoices)
      throw new Error(
        'Disposable browser fixture needs labor and expense draft lines for one project',
      );
    const labor = db.prepare('SELECT * FROM invoice WHERE id=?').get(invoices.labor_id) as Row;
    const laborLines = db
      .prepare('SELECT * FROM invoice_line WHERE invoice_id=? ORDER BY rowid')
      .all(invoices.labor_id) as Row[];
    const expenseLines = db
      .prepare('SELECT * FROM invoice_line WHERE invoice_id=? ORDER BY rowid')
      .all(invoices.expense_id) as Row[];
    const lines = [...laborLines, ...expenseLines];
    const subtotal = lines.reduce((sum, line) => sum + BigInt(String(line.subtotal_minor)), 0n);
    const id = randomUUID();
    const count = Number(db.prepare('SELECT COUNT(*) AS n FROM invoice').get()!.n);
    const date = new Date(Date.UTC(2026, 8, 1 + count)).toISOString().slice(0, 10);
    db.exec('BEGIN IMMEDIATE');
    try {
      cloneRow(db, 'invoice', labor, {
        id,
        period_start: date,
        period_end: date,
        invoice_number: null,
        state: 'draft',
        subtotal_minor: Number(subtotal),
        tax_minor: 0,
        total_minor: Number(subtotal),
        snapshot_json: null,
        calculation_hash: null,
      });
      lines.forEach((line, index) =>
        cloneRow(db, 'invoice_line', line, {
          id: randomUUID(),
          invoice_id: id,
          line_number: index + 1,
        }),
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return {
      id,
      labor: String(laborLines[0]!.description),
      expense: String(expenseLines[0]!.description),
    };
  } finally {
    db.close();
  }
}

test('mixed invoice displays separate labor and expenses on phone, tablet and desktop', async ({
  page,
}, testInfo) => {
  test.skip(!['phone-360', 'phone-390', 'tablet-768', 'desktop'].includes(testInfo.project.name));
  const invoice = createMixedPreviewFixture();
  await signIn(page, 'owner');
  await page.goto(portal(`/billing/invoices/${invoice.id}?lang=en#invoice-calculation`));
  const breakdown = page.locator('#invoice-calculation');
  await expect(breakdown).toHaveJSProperty('open', true);
  const expenseLine = breakdown.locator('[data-invoice-calculation-line]').filter({ hasText: invoice.expense }).first();
  await expect(expenseLine).toContainText('Quantity');
  await expect(expenseLine).toContainText('Unit price');
  await expect(expenseLine).toContainText('Line subtotal before tax');
  const receipt = expenseLine.getByRole('link', {name:'Open source record'});
  const receiptHref = await receipt.getAttribute('href');
  expect(receiptHref).toMatch(/expenses\//);
  await receipt.click();
  await expect(page).toHaveURL(url => url.pathname + url.search === receiptHref);
  await expect(page.getByRole('heading', {name:'Page not found'})).toHaveCount(0);
  await page.goBack();
  await expenseLine.getByRole('button').click();
  await expect(page.locator('[data-invoice-edited-line-total]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(breakdown.locator('[data-invoice-calculation-totals]')).toContainText('Tax');
  const renderedInvoice = page.locator('#invoice-line-items');
  const tables = renderedInvoice.locator('table.invoice-lines');
  await expect(tables).toHaveCount(2);
  await expect(tables.first()).toContainText(invoice.labor);
  await expect(tables.last()).toContainText(invoice.expense);
  const subtotals = renderedInvoice.locator('.invoice-section-subtotal');
  await expect(subtotals.first()).toContainText('Labor subtotal');
  await expect(subtotals.last()).toContainText('Expenses subtotal');
  const expenseIds = await tables.last().locator('tbody tr[data-invoice-line-id]').evaluateAll(rows => rows.map(row => row.getAttribute('data-invoice-line-id')));
  await subtotals.last().getByRole('button').click();
  await expect(breakdown.locator('[data-inspected-amount]')).toBeFocused();
  expect(await breakdown.locator('[data-invoice-calculation-line]').evaluateAll(rows => rows.map(row => row.getAttribute('data-invoice-calculation-line')))).toEqual(expenseIds);
  await expect(breakdown.locator('[data-invoice-component-sum]')).toContainText(await subtotals.last().getByRole('button').innerText());
  await page.locator('#invoice-line-items .grand-total button').click();
  await expect(breakdown.locator('[data-invoice-calculation-totals]')).toBeVisible();
  const width = await page.evaluate(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(width.document).toBeLessThanOrEqual(width.viewport + 1);
});

test('invoice register opens the saved amount, cost calculation and outstanding balance', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  await signIn(page, 'finance');
  await page.goto(portal('/billing?view=invoices&lang=en'));
  const db = new DatabaseSync(readE2EFixturePointer().databasePath);
  let number: string;
  let project: string;
  try {
    const issued = db.prepare("SELECT invoice_number,project_id FROM invoice WHERE state='issued' LIMIT 1").get()!;
    number = String(issued.invoice_number);
    project = String(issued.project_id);
  } finally { db.close(); }
  const register = page.locator('.billing-section__invoice-register');
  const search = page.getByRole('searchbox', { name: 'Search invoices' });
  await search.fill(number);
  const row = register.locator('tr[data-invoice-row]').filter({has: page.locator('a[href$="#invoice-balance"]')}).first();
  await expect(row).toBeVisible();
  const id = await row.getAttribute('data-invoice-row');
  await row.locator('a[href$="#invoice-calculation"]').click();
  await expect(page).toHaveURL(new RegExp(`/billing/invoices/${id}.*#invoice-calculation$`));
  await expect(page.locator('[data-invoice-calculation-totals]')).toBeVisible();
  await page.goto(portal('/billing?view=invoices&lang=en'));
  await search.fill(number);
  await row.locator('a[href$="#invoice-balance"]').first().click();
  await expect(page.locator('#invoice-balance')).toHaveJSProperty('open', true);
  await expect(page.locator('#invoice-balance dl')).toBeVisible();
  await page.goto(portal('/billing?view=invoices&lang=en'));
  await search.fill('');
  const cost = register.locator('[data-invoice-cost] button').first();
  await cost.click();
  await expect(page.locator('[data-invoice-profit-panel]')).toBeVisible();
  await page.goto(portal(`/projects/${project}?tab=invoices&lang=en`));
  const projectRow = page.getByRole('row').filter({has:page.getByRole('link',{name:number,exact:true})});
  await projectRow.locator('a[href$="#invoice-calculation"]').click();
  await expect(page.locator('[data-invoice-calculation-totals]')).toBeVisible();
});

test('auditor can inspect invoice amounts without pricing edit or operational-source controls', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  const db = new DatabaseSync(readE2EFixturePointer().databasePath);
  let id: string;
  try {
    const row = db.prepare(`SELECT i.id FROM invoice i WHERE i.state IN ('issued','sent','overdue','paid','partially_paid')
      AND EXISTS(SELECT 1 FROM invoice_line l WHERE l.invoice_id=i.id) LIMIT 1`).get();
    if (!row) throw new Error('Disposable browser fixture requires an issued invoice');
    id = String(row.id);
  } finally { db.close(); }
  await signIn(page, 'auditor');
  await page.goto(portal(`/billing/invoices/${id}?lang=es#invoice-calculation`));
  const breakdown = page.locator('#invoice-calculation');
  await expect(breakdown.locator('summary')).toContainText('Desglose del importe');
  await expect(breakdown.locator('[data-invoice-calculation-line]').first()).toBeVisible();
  await expect(breakdown.locator('button, a')).toHaveCount(0);
  await page.goto(portal(`/billing/invoices/${id}?lang=pt#invoice-balance`));
  await expect(page.locator('#invoice-balance dl')).toHaveAccessibleName('Cálculo do saldo em aberto');
});
