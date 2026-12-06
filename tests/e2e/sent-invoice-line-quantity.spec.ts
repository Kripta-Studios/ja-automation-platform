import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { invoicePdf } from '@ja/reporting';
import { expect, test } from '@playwright/test';
import { portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';

const sha = (bytes: Buffer | Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');
const items = [
  ['Safety days', 11, 10000],
  ['Per diem', 11, 5000],
  ['Transport', 1, 6300],
  ['Parking', 1, 700],
  ['Supplies', 1, 7000],
] as const;

function sentInvoice(db: DatabaseSync, documents: string) {
  const template = db
    .prepare("SELECT id,snapshot_json FROM invoice WHERE state='issued' AND length(id)=36 LIMIT 1")
    .get()!;
  const id = randomUUID();
  const number = 'QA-SENT-' + id.slice(0, 8);
  const units = Array.from({ length: 11 }, (_, i) => '2026-11-' + String(i + 1).padStart(2, '0'));
  const lines = items.map(([description, quantity, rate]) => ({
    id: randomUUID(),
    invoice_id: id,
    description:
      quantity === 11
        ? description + ' · Synthetic worker · 11 days (2026-11-01 to 2026-11-11)'
        : description,
    quantity_numerator: quantity,
    quantity_denominator: 1,
    unit_price_minor: String(rate),
    subtotal_minor: String(quantity * rate),
    tax_minor: '0',
    source_type: quantity === 11 ? 'billing_adjustment' : 'expense',
    source_id: randomUUID(),
    snapshot_json:
      quantity === 11
        ? JSON.stringify({
            extraKind: description === 'Per diem' ? 'per_diem' : 'allowance',
            extraInvoiceText: description,
            extraBasis: 'day',
            extraUnits: units,
            rateMinor: String(rate),
            amountMinor: String(rate * quantity),
          })
        : '{}',
  }));
  const snapshot = {
    ...JSON.parse(String(template.snapshot_json)),
    invoiceNumber: number,
    number,
    locale: 'en',
    calculation: { currency: 'EUR', subtotalMinor: '179000', taxMinor: '0', totalMinor: '179000' },
    lines,
    sources: [],
    commercialSourceManifest: [],
    taxProfile: null,
  };
  const frozen = JSON.stringify(snapshot);
  const pdf = invoicePdf(snapshot);
  const key = 'invoices/' + id + '/original.pdf';
  mkdirSync(dirname(join(documents, key)), { recursive: true });
  writeFileSync(join(documents, key), pdf);
  const values: Record<string, string | number | null> = {
    id,
    invoice_number: number,
    state: 'sent',
    sent_at: new Date().toISOString(),
    currency: 'EUR',
    subtotal_minor: 179000,
    tax_minor: 0,
    total_minor: 179000,
    snapshot_json: frozen,
    calculation_hash: sha(frozen),
    pdf_status: 'ready',
    pdf_storage_key: key,
    pdf_sha256: sha(pdf),
    pdf_byte_length: pdf.length,
    pdf_generated_at: new Date().toISOString(),
    predecessor_subject_hash: null,
    invoice_subject_hash: null,
  };
  const columns = db
    .prepare('PRAGMA table_info(invoice)')
    .all()
    .map((row) => String(row.name));
  db.prepare(
    'INSERT INTO invoice (' +
      columns.join(',') +
      ') SELECT ' +
      columns.map((col) => (col in values ? '?' : col)).join(',') +
      ' FROM invoice WHERE id=?',
  ).run(...columns.filter((col) => col in values).map((col) => values[col]!), template.id);
  return { id, number, frozen, pdfHash: sha(pdf) };
}

function pdfText(bytes: Buffer): string {
  try {
    return execFileSync('pdftotext', ['-layout', '-', '-'], { input: bytes, encoding: 'utf8' });
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw error;
    return execFileSync(
      'py',
      [
        '-c',
        'import sys,io; from pypdf import PdfReader; print("\\n".join(p.extract_text() for p in PdfReader(io.BytesIO(sys.stdin.buffer.read())).pages))',
      ],
      {
        input: bytes,
        encoding: 'utf8',
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      },
    );
  }
}

test('changing only safety quantity on a sent invoice regenerates its PDF and preserves the original', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  test.setTimeout(150000);
  const fixture = readE2EFixturePointer();
  const db = new DatabaseSync(fixture.databasePath);
  try {
    const invoice = sentInvoice(db, fixture.documentRoot);
    await signIn(page, 'owner');
    await page.goto(portal('/billing/invoices/' + invoice.id + '?lang=en'));
    const document = page.locator('.invoice-document-shell');
    await expect(document).toContainText(/1[, .]?790[.,]00/);
    const safety = document
      .locator('[data-invoice-edit="line"]')
      .filter({ hasText: 'Safety days' })
      .first();
    await safety.click();
    const editor = page.getByRole('dialog');
    await expect(editor.locator('[name=quantity]')).toHaveValue('11');
    await expect(editor.locator('[name=rate]')).toHaveValue(/^100(?:[.,]00)?$/);
    const quantity = editor.locator('input[name=quantity]');
    await quantity.fill('10.25');
    expect(await quantity.evaluate((input) => (input as HTMLInputElement).checkValidity())).toBe(
      true,
    );
    await expect(editor.locator('[data-invoice-edited-line-total]')).toContainText(
      /1[, .]?025[.,]00/,
    );
    await quantity.fill('10');
    await expect(editor.locator('[data-invoice-edited-line-total]')).toContainText(
      /1[, .]?000[.,]00/,
    );
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().endsWith('?/correctIssuedInvoice'),
    );
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    const result = await (await saved).json();
    expect(result.type, result.data).toBe('success');
    await expect(document).toContainText(/1[, .]?690[.,]00/, { timeout: 45000 });
    const current = db
      .prepare(
        'SELECT snapshot_json FROM invoice_revision WHERE invoice_id=? AND revision_number=2',
      )
      .get(invoice.id)!;
    const revised = JSON.parse(String(current.snapshot_json));
    expect(revised.calculation.totalMinor).toBe('169000');
    for (const [description, quantity, rate] of items) {
      const row = revised.lines.find((line: { description: string }) =>
        line.description.startsWith(description),
      );
      expect(Number(row.quantity_numerator) / Number(row.quantity_denominator)).toBe(
        description === 'Safety days' ? 10 : quantity,
      );
      expect(Number(row.unit_price_minor)).toBe(rate);
      expect(Number(row.subtotal_minor)).toBe(
        (description === 'Safety days' ? 10 : quantity) * rate,
      );
    }
    expect(
      db.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(invoice.id)?.snapshot_json,
    ).toBe(invoice.frozen);
    for (const [version, total] of [
      [1, '790'],
      [2, '690'],
    ] as const) {
      const response = await page.request.get(
        portal('/api/invoices/' + invoice.id + '/pdf?version=' + version),
      );
      expect(response.status()).toBe(200);
      const bytes = await response.body();
      expect(response.headers()['content-type']).toContain('application/pdf');
      if (version === 1) expect(sha(bytes)).toBe(invoice.pdfHash);
      const text = pdfText(bytes);
      expect(text).toContain(invoice.number);
      expect(text).toContain('Safety days');
      expect(text).toContain('Per diem');
      expect(text).toMatch(version === 1 ? /11 days/ : /10 days/);
      expect(text).toMatch(new RegExp('1[, .]?' + total + '[.,]00'));
      await info.attach('version-' + version + '.pdf', {
        body: bytes,
        contentType: 'application/pdf',
      });
    }
  } finally {
    db.close();
  }
});

test('Payments currency breakdown links its EUR contribution, remaining balance and five invoice lines', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const fixture = readE2EFixturePointer();
  const db = new DatabaseSync(fixture.databasePath);
  try {
    const invoice = sentInvoice(db, fixture.documentRoot);
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO payment(id,invoice_id,amount_minor,currency,received_at,reference,created_at) VALUES(?,?,2500,'EUR',?,?,?)",
    ).run(randomUUID(), invoice.id, now, 'Synthetic EUR 25 receipt', now);
    await signIn(page, 'owner');
    await page.goto(portal('/ledger?lang=en'));
    await page.locator('button[data-payments-total="EUR"]').click();
    const contribution = page
      .locator('[data-payments-breakdown="EUR"] li')
      .filter({ hasText: invoice.number });
    await expect(contribution).toContainText(/1[, .]?765[.,]00/);
    const row = page.locator('[data-open-invoice="' + invoice.id + '"]');
    await row.locator('[data-open-balance]').click();
    const calculation = row.locator('[data-balance-calculation]');
    await expect(calculation).toContainText(/1[, .]?790[.,]00/);
    await expect(calculation).toContainText(/[-−][^0-9]*25[.,]00/);
    await expect(calculation).toContainText(/1[, .]?765[.,]00/);
    await expect(row.locator('[data-record-payment-open]')).toBeVisible();
    await calculation.locator('a[href$="#invoice-line-items"]').last().click();
    await expect(page).toHaveURL(/#invoice-line-items$/);
    for (const [description] of items) {
      await expect(page.locator('#invoice-line-items')).toContainText(description);
    }
  } finally {
    db.close();
  }
});
