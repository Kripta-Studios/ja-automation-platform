import { inflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { OwnerTimeControls, resetExternalIncomeSchemaDetection } from '@ja/database';
import {
  accountingPackArtifactBuilders,
  accountingPackHtml,
  invoiceCollectionLedgerCsv,
  invoiceCollectionLedgerXlsx,
  type AccountingPackSourceSnapshot,
  type InvoiceCollectionLedgerRow,
} from '@ja/reporting';
import {
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';
import { ledgerReadableCsv } from '../../apps/portal/src/lib/server/ledger-readable-csv';
import { collectionSummaries } from '../../apps/portal/src/lib/portal/collections-analysis';
import {
  outsideMatches,
  outsideSubtotals,
} from '../../apps/portal/src/lib/portal/invoiced-outside-ledger';

/**
 * Open point 26, Álvaro 2026-12-05: amounts invoiced outside the system also appear in the
 * collection ledger and the accounting pack, clearly marked as coming from outside: own rows,
 * own type / status and subtotal, never in receivables, aging or collections. Accounting packs
 * issued before keep their snapshot and files byte for byte; only new packs get the section.
 */
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

function unzip(bytes: Uint8Array): Map<string, string> {
  const files = new Map<string, string>();
  const buffer = Buffer.from(bytes);
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compressedLength = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = buffer.subarray(nameStart, nameStart + nameLength).toString('utf8');
    const compressed = buffer.subarray(dataStart, dataStart + compressedLength);
    files.set(name, (method === 8 ? inflateRawSync(compressed) : Buffer.from(compressed)).toString('utf8'));
    offset = dataStart + compressedLength;
  }
  return files;
}

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/**
 * A database from before migration 0107: the external_invoice_income table is parked under
 * another name, and `arrives` puts it back (the database update).
 */
const extIncomeSchema = {
  hide(sqlite: FinanceEngineFixture['sqlite']) {
    sqlite.exec('ALTER TABLE external_invoice_income RENAME TO external_invoice_income_pending;');
    resetExternalIncomeSchemaDetection(sqlite);
  },
  arrives(sqlite: FinanceEngineFixture['sqlite']) {
    sqlite.exec('ALTER TABLE external_invoice_income_pending RENAME TO external_invoice_income;');
    resetExternalIncomeSchemaDetection(sqlite);
  },
};

function setup(options: { schema?: boolean } = {}) {
  const f = createFinanceEngineFixture();
  fixtures.push(f);
  if (options.schema === false) extIncomeSchema.hide(f.sqlite);
  f.setup({ roundHoursUp: false });
  const controls = new OwnerTimeControls(f.sqlite);
  const version = (id: string) =>
    Number(
      (f.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(id) as { version: number })
        .version,
    );
  const outside = (
    date: string,
    minutes: number,
    income: { amount: string; currency: string; invoiceDate: string; reference?: string | null },
  ) => {
    const id = f.time(date, minutes);
    controls.markInvoicedExternally(f.finance, {
      timeEntryId: id,
      version: version(id),
      reason: 'Invoiced from the old system',
      reference: income.reference ?? null,
      income,
    });
    return id;
  };
  const ledger = () =>
    f.v3.masterLedger(f.finance) as unknown as readonly InvoiceCollectionLedgerRow[];
  return { ...f, controls, version, outside, ledger };
}

describe('collection ledger: invoiced outside the system', () => {
  it('own rows (grouped per outside invoice), marked outside, never in receivables', () => {
    const f = setup();
    f.time('2026-11-09', 480);
    f.issue('2026-11-01', '2026-11-15');
    const ledgerBefore = JSON.stringify(f.ledger());
    const summariesBefore = collectionSummaries(f.ledger() as never, '2026-12-05');

    f.outside('2026-11-23', 600, { amount: '500', currency: 'EUR', invoiceDate: '2026-12-01', reference: 'OLD-77' });
    f.outside('2026-11-24', 300, { amount: '250', currency: 'EUR', invoiceDate: '2026-12-01', reference: 'OLD-77' });
    f.outside('2026-11-25', 120, { amount: '99.50', currency: 'USD', invoiceDate: '2026-11-30', reference: null });

    const rows = f.v3.invoicedOutsideLedger(f.finance);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      source: 'outside',
      type: 'invoiced_outside',
      reference: 'OLD-77',
      invoiceDate: '2026-12-01',
      currency: 'EUR',
      amountMinor: '75000',
      timeEntryCount: 2,
      expenseCount: 0,
      projectId: f.project.id,
    });
    expect(rows[1]).toMatchObject({ reference: null, currency: 'USD', amountMinor: '9950', timeEntryCount: 1 });
    expect(rows.every((row) => row.rowId.startsWith('outside:'))).toBe(true);

    // In-system receivables, aging and collections are exactly as before.
    expect(JSON.stringify(f.ledger())).toBe(ledgerBefore);
    expect(collectionSummaries(f.ledger() as never, '2026-12-05')).toEqual(summariesBefore);

    // Own subtotal per currency.
    expect(outsideSubtotals(rows)).toEqual([
      { currency: 'EUR', amountMinor: '75000', count: 1 },
      { currency: 'USD', amountMinor: '9950', count: 1 },
    ]);
    // Period by outside invoice date; aging / other status filters leave them out.
    expect(f.v3.invoicedOutsideLedger(f.finance, { start: '2026-12-01', end: '2026-12-31' })).toHaveLength(1);
    expect(outsideMatches(rows, { aging: 'current' })).toEqual([]);
    expect(outsideMatches(rows, { status: 'overdue' })).toEqual([]);
    expect(outsideMatches(rows, { status: 'outside', currency: 'USD' })).toHaveLength(1);
    expect(outsideMatches(rows, { query: 'old-77' })).toHaveLength(1);

    // Same readers as the ledger: a worker cannot read it.
    expect(() => f.v3.invoicedOutsideLedger(f.worker)).toThrow();
  });

  it('CSV (raw and readable) and XLSX carry them with source=outside; without them nothing changes', () => {
    const f = setup();
    f.time('2026-11-09', 480);
    f.issue('2026-11-01', '2026-11-15');
    const ledger = f.ledger();
    const rawBefore = decode(invoiceCollectionLedgerCsv(ledger));
    const readableBefore = decode(ledgerReadableCsv(ledger as never, 'es'));
    const xlsxBefore = unzip(invoiceCollectionLedgerXlsx(ledger));

    // No outside rows: byte-identical files.
    expect(decode(invoiceCollectionLedgerCsv(ledger, { invoicedOutside: [] }))).toBe(rawBefore);
    expect(decode(ledgerReadableCsv(ledger as never, 'es', []))).toBe(readableBefore);
    expect(rawBefore).not.toContain('source');

    f.outside('2026-11-23', 600, { amount: '500', currency: 'EUR', invoiceDate: '2026-12-01', reference: 'OLD-77' });
    const invoicedOutside = f.v3.invoicedOutsideLedger(f.finance);

    const raw = decode(invoiceCollectionLedgerCsv(ledger, { invoicedOutside })).trim().split('\r\n');
    const header = raw[0]!.split(',');
    expect(header.at(-1)).toBe('source');
    expect(raw).toHaveLength(ledger.length + 2);
    const last = raw.at(-1)!.split(',');
    const column = (name: string) => last[header.indexOf(name)];
    expect(column('source')).toBe('outside');
    expect(column('paymentStatus')).toBe('outside');
    expect(column('billingStatus')).toBe('invoiced_outside');
    expect(column('invoiceNumber')).toBe('OLD-77');
    expect(column('totalMinor')).toBe('50000');
    expect(column('outstandingMinor')).toBe('');
    expect(column('agingBucket')).toBe('');
    expect(column('dueDate')).toBe('');
    expect(raw[1]!.split(',').at(-1)).toBe('system');
    // A back office with pay hidden: same rows, no cost columns.
    const noCost = decode(invoiceCollectionLedgerCsv(ledger, { invoicedOutside, includeCost: false }));
    expect(noCost.split('\r\n')[0]).not.toMatch(/cost|contribution|margin|estimate/iu);
    expect(noCost.trim().split('\r\n').at(-1)).toMatch(/,outside$/u);

    const readable = decode(ledgerReadableCsv(ledger as never, 'es', invoicedOutside)).trim().split('\r\n');
    expect(readable[0]).toMatch(/,Origen$/u);
    expect(readable[1]).toMatch(/,En el sistema$/u);
    expect(readable.at(-1)).toContain('Facturado fuera del sistema');
    expect(readable.at(-1)).toContain('500.00');

    const xlsx = unzip(invoiceCollectionLedgerXlsx(ledger, { invoicedOutside }));
    expect(xlsx.get('xl/workbook.xml')).toContain('name="Invoiced outside the system"');
    // The invoice sheets are untouched.
    expect(xlsx.get('xl/worksheets/sheet1.xml')).toBe(xlsxBefore.get('xl/worksheets/sheet1.xml'));
    const sheet = [...xlsx.entries()].find(
      ([name, body]) => name.startsWith('xl/worksheets/') && body.includes('OLD-77'),
    )?.[1];
    expect(sheet).toBeDefined();
    const strings = xlsx.get('xl/sharedStrings.xml') ?? '';
    const text = `${sheet}${strings}`;
    expect(text).toContain('outside');
    expect(text).toContain('Subtotal invoiced outside the system');
  });
});

describe('accounting pack: invoiced outside the system', () => {
  it('only packs built after the change get the section; an older pack stays byte for byte', () => {
    const f = setup({ schema: false });
    f.time('2026-11-09', 480);
    f.issue('2026-11-01', '2026-11-15');

    // A pack issued before the database update (no section).
    const old = f.v3.createAccountingPack(f.finance, '2026-11-01', '2026-12-31');
    const storedOld = () =>
      (f.sqlite.prepare('SELECT snapshot_json FROM accounting_pack_run WHERE id=?').get(old.id) as {
        snapshot_json: string;
      }).snapshot_json;
    const oldJson = storedOld();
    const oldSnapshot = JSON.parse(oldJson) as AccountingPackSourceSnapshot & Record<string, unknown>;
    expect(oldSnapshot).not.toHaveProperty('invoicedOutsideSystem');
    const render = (snapshot: AccountingPackSourceSnapshot) =>
      Object.fromEntries(
        accountingPackArtifactBuilders(snapshot)
          .filter((builder) => builder.type !== 'pdf')
          .map((builder) => [builder.type, Buffer.from(builder.build()).toString('base64')]),
      );
    const oldFiles = render(oldSnapshot);
    const oldHtml = accountingPackHtml(oldSnapshot as never);

    // The update arrives and an amount is typed for the period.
    extIncomeSchema.arrives(f.sqlite);
    f.outside('2026-11-23', 600, { amount: '500', currency: 'EUR', invoiceDate: '2026-12-01', reference: 'OLD-77' });

    const fresh = f.v3.createAccountingPack(f.finance, '2026-11-01', '2026-12-31');
    expect(fresh.id).not.toBe(old.id);
    const freshSnapshot = fresh.snapshot as AccountingPackSourceSnapshot & {
      invoicedOutsideSystem: { version: number; source: string; rows: Array<Record<string, unknown>>; totalsByCurrency: unknown[] };
      invoiceRegister: unknown[];
    };
    expect(freshSnapshot.invoicedOutsideSystem).toMatchObject({
      version: 1,
      source: 'outside',
      rows: [{ reference: 'OLD-77', amountMinor: '50000', currency: 'EUR', source: 'outside' }],
      totalsByCurrency: [{ currency: 'EUR', amountMinor: '50000', rowCount: 1 }],
    });
    // Not in the invoice register.
    expect(JSON.stringify(freshSnapshot.invoiceRegister)).not.toContain('OLD-77');

    const freshFiles = accountingPackArtifactBuilders(freshSnapshot);
    const xlsx = unzip(freshFiles.find((builder) => builder.type === 'xlsx')!.build());
    expect(xlsx.get('xl/workbook.xml')).toContain('name="Invoiced outside the system"');
    const json = JSON.parse(decode(freshFiles.find((builder) => builder.type === 'json')!.build()));
    expect(json.invoicedOutsideSystem.version).toBe(1);
    expect(decode(freshFiles.find((builder) => builder.type === 'invoice_csv')!.build())).not.toContain('OLD-77');
    const html = accountingPackHtml({ ...freshSnapshot, locale: 'es' } as never);
    expect(html).toContain('data-section="invoiced-outside-system"');
    expect(html).toContain('Facturado fuera del sistema');
    expect(html).toContain('OLD-77');

    // The older pack: stored snapshot and every rendered file unchanged.
    expect(storedOld()).toBe(oldJson);
    expect(render(JSON.parse(storedOld()))).toEqual(oldFiles);
    expect(accountingPackHtml(JSON.parse(storedOld()))).toBe(oldHtml);
    expect(oldHtml).not.toContain('invoiced-outside-system');
    expect(unzip(Buffer.from(oldFiles.xlsx!, 'base64')).get('xl/workbook.xml')).not.toContain(
      'Invoiced outside',
    );
  });

  it('a later change to an amount makes the pack stale so a new one lists it', () => {
    const f = setup();
    f.time('2026-11-09', 480);
    f.issue('2026-11-01', '2026-11-15');
    const id = f.outside('2026-11-23', 600, { amount: '500', currency: 'EUR', invoiceDate: '2026-12-01', reference: 'OLD-77' });
    const first = f.v3.createAccountingPack(f.finance, '2026-11-01', '2026-12-31');
    expect(f.v3.createAccountingPack(f.finance, '2026-11-01', '2026-12-31').id).toBe(first.id);
    // Change only the outside amount (no other source moves), on a later millisecond.
    const createdAt = Date.now();
    while (Date.now() <= createdAt + 2) {
      /* wait for the clock to move past the pack's created_at */
    }
    const status = f.controls.status(f.finance, id) as { externalIncome: { version: number } };
    f.controls.setExternalIncome(f.finance, {
      timeEntryId: id,
      reason: 'Corrected amount',
      income: { amount: '650', currency: 'EUR', invoiceDate: '2026-12-01', reference: 'OLD-77' },
      incomeVersion: status.externalIncome.version,
    });
    const second = f.v3.createAccountingPack(f.finance, '2026-11-01', '2026-12-31');
    expect(second.id).not.toBe(first.id);
    expect(
      (second.snapshot as { invoicedOutsideSystem: { rows: Array<{ amountMinor: string }> } })
        .invoicedOutsideSystem.rows[0]!.amountMinor,
    ).toBe('65000');
  });
});
