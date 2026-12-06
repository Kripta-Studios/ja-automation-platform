import { afterEach, describe, expect, it } from 'vitest';
import { externalIncomeEdit } from '../../apps/portal/src/lib/server/external-income-input';
import {
  AccessDeniedError,
  ConflictError,
  OwnerExpenseControls,
  OwnerRecordManagement,
  OwnerTimeControls,
  ValidationError,
  financeBreakdown,
  financePeriod,
  recordAuditEvent,
  resetExternalIncomeSchemaDetection,
  splitByMinutes,
  totalsJson,
  totalsOf,
  type EconomicLine,
} from '@ja/database';
import {
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

describe('external income edit request', () => {
  it.each([undefined, '', ' ', 'x', 'ab'])('accepts an optional reason (%j)', (reason) => {
    expect(externalIncomeEdit.reason.parse(reason)).toBe(reason?.trim() ?? '');
  });

  it('limits the length of an optional reason', () => {
    expect(externalIncomeEdit.reason.safeParse('x'.repeat(2001)).success).toBe(false);
  });
});

/**
 * Open point 26 (Álvaro, 2026-12-05): hours or an expense invoiced outside the system stay out
 * of Profit unless owner/finance type the amount invoiced outside. That amount is an income
 * line in its own currency (ECB of the outside invoice date, an estimate), and the record's
 * cost then counts in Profit. Worker pay never changes.
 */
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

/** A database from before migration 0107: the external_invoice_income table is not there yet. */
function withoutExtIncomeSchema(sqlite: FinanceEngineFixture['sqlite']) {
  sqlite.exec('DROP TABLE external_invoice_income;');
  resetExternalIncomeSchemaDetection(sqlite);
}

function setup(options: { schema?: boolean } = {}) {
  const f = createFinanceEngineFixture();
  fixtures.push(f);
  if (options.schema === false) withoutExtIncomeSchema(f.sqlite);
  f.setup({ roundHoursUp: false });
  const controls = new OwnerTimeControls(f.sqlite);
  const version = (id: string) =>
    Number(
      (f.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(id) as { version: number })
        .version,
    );
  const economics = () =>
    f.engine().projectEconomics(f.project.id, '2026-11-01', '2026-12-31', f.finance);
  const audits = (action: string) =>
    f.sqlite
      .prepare('SELECT entity_id,metadata_json FROM audit_event WHERE action=? ORDER BY rowid')
      .all(action) as Array<{ entity_id: string; metadata_json: string }>;
  const payOf = (lines: readonly EconomicLine[], id: string) =>
    lines
      .filter((line) => line.side === 'cost' && line.source.id === id && line.kind !== 'overhead')
      .map((line) => line.amountMinor);
  return { ...f, controls, version, economics, audits, payOf };
}

describe('splitByMinutes', () => {
  it('splits a total by hours and the parts always add up', () => {
    const parts = splitByMinutes(100_001n, [
      { id: 'a', minutes: 600 },
      { id: 'b', minutes: 300 },
      { id: 'c', minutes: 300 },
    ]);
    expect([...parts.values()]).toEqual([50_001n, 25_000n, 25_000n]);
    expect([...splitByMinutes(10n, [{ id: 'a', minutes: 1 }, { id: 'b', minutes: 1 }, { id: 'c', minutes: 1 }]).values()]).toEqual([4n, 3n, 3n]);
    expect([...splitByMinutes(7n, [{ id: 'a', minutes: 0 }, { id: 'b', minutes: 0 }]).values()]).toEqual([4n, 3n]);
  });
});

describe('Amount invoiced outside (open point 26)', () => {
  it('without the database update: marking works as before, an amount answers 409', () => {
    const f = setup({ schema: false });
    const id = f.time('2026-11-30', 600);
    expect(f.controls.status(f.finance, id).externalIncomeAvailable).toBe(false);
    expect(() =>
      f.controls.markInvoicedExternally(f.finance, {
        timeEntryId: id,
        version: f.version(id),
        reason: 'Billed on paper',
        income: { amount: '300', currency: 'EUR', invoiceDate: '2026-12-01' },
      }),
    ).toThrow(ConflictError);
    f.controls.markInvoicedExternally(f.finance, {
      timeEntryId: id,
      version: f.version(id),
      reason: 'Billed on paper',
    });
    const lines = f.economics().lines;
    expect(lines.filter((line) => line.source.id === id).every((line) => line.basis === 'outside')).toBe(true);
    expect(totalsJson(totalsOf(lines, 'EUR')).outside.incomeMinor).toBe('0');
  });

  it('an amount in the project currency is final income; the hours cost now counts in profit', () => {
    const f = setup();
    const id = f.time('2026-11-30', 600);
    const before = f.economics().lines;
    const pay = f.payOf(before, id);
    f.controls.markInvoicedExternally(f.finance, {
      timeEntryId: id,
      version: f.version(id),
      reason: 'Invoiced from the old system',
      reference: 'OLD-77',
    });
    const outsideTotals = totalsJson(totalsOf(f.economics().lines, 'EUR'));
    expect(outsideTotals.incomeMinor).toBe('0');
    expect(outsideTotals.costMinor).toBe('0');
    expect(outsideTotals.outside.costMinor).toBe('30000');

    const status = f.controls.status(f.finance, id);
    expect(status).toMatchObject({ externalIncome: null, canEditExternalIncome: true, projectCurrency: 'EUR' });
    f.controls.setExternalIncome(f.finance, {
      timeEntryId: id,
      reason: 'Amount of OLD-77',
      income: { amount: '520,50', currency: 'EUR', invoiceDate: '2026-12-01' },
      incomeVersion: null,
    });
    const lines = f.economics().lines;
    const income = lines.filter((line) => line.side === 'income' && line.source.id === id);
    expect(income).toHaveLength(1);
    expect(income[0]).toMatchObject({
      amountMinor: '52050',
      currency: 'EUR',
      convertedMinor: '52050',
      state: 'final',
      basis: 'invoiced',
      name: 'OLD-77',
      quantity: '600',
      unit: 'minute',
      flags: ['invoiced_outside'],
      invoiceId: null,
    });
    // Worker pay is the same; only its place changed (in profit now).
    expect(f.payOf(lines, id)).toEqual(pay);
    const totals = totalsJson(totalsOf(lines, 'EUR'));
    expect(totals).toMatchObject({
      incomeMinor: '52050',
      invoicedIncomeMinor: '52050',
      costMinor: '30000',
      profitMinor: '22050',
      outside: { costMinor: '0', minutes: 0, incomeMinor: '52050' },
    });
    expect(f.controls.status(f.finance, id).externalIncome).toMatchObject({
      amountMinor: '52050',
      currency: 'EUR',
      invoiceDate: '2026-12-01',
      reference: 'OLD-77',
      version: 1,
    });
    expect(f.audits('time.external_invoice_income')).toHaveLength(1);
  });

  it('an amount in another currency is converted at the ECB rate of the invoice date (estimate)', () => {
    const f = setup();
    const id = f.time('2026-11-27', 600);
    f.controls.markInvoicedExternally(f.finance, {
      timeEntryId: id,
      version: f.version(id),
      reason: 'Invoiced by the US office',
      income: { amount: '1090.70', currency: 'USD', invoiceDate: '2026-12-01' },
    });
    const line = f.economics().lines.find((item) => item.side === 'income' && item.source.id === id)!;
    // 1 EUR = 1.0907 USD on 2026-12-01: 1,090.70 USD = 1,000.00 EUR.
    expect(line).toMatchObject({
      amountMinor: '109070',
      currency: 'USD',
      convertedMinor: '100000',
      rateDate: '2026-12-01',
      rateSource: 'ECB',
      state: 'estimate',
    });
    expect(totalsJson(totalsOf(f.economics().lines, 'EUR')).estimate).toBe(true);
  });

  it('bulk: one total split by hours, one project; edit later with its version; undo removes it', () => {
    const f = setup();
    const a = f.time('2026-11-28', 600);
    const b = f.time('2026-11-29', 300);
    const c = f.time('2026-11-30', 300);
    const result = f.controls.applyBatch(f.owner, {
      operation: 'mark_external',
      reason: 'Invoiced outside in November',
      reference: 'NOV-1',
      income: { amount: '1000.01', currency: 'EUR', invoiceDate: '2026-12-01' },
      items: [a, b, c].map((id) => ({ id, version: f.version(id) })),
    });
    expect(result.count).toBe(3);
    const shares = [a, b, c].map((id) => f.controls.status(f.owner, id).externalIncome);
    expect(shares.map((share) => share?.amountMinor)).toEqual(['50001', '25000', '25000']);
    expect(shares.every((share) => share?.batchTotalMinor === '100001' && share.reference === 'NOV-1')).toBe(true);
    const totals = totalsJson(totalsOf(f.economics().lines, 'EUR'));
    expect(totals.incomeMinor).toBe('100001');
    expect(totals.outside.costMinor).toBe('0');

    // By invoice: the typed outside income has its own fixed row, inside profit.
    const breakdown = financeBreakdown(f.engine(), f.finance, {
      by: 'invoice',
      currency: 'EUR',
      period: financePeriod('custom', '2026-12-05', '2026-11-01', '2026-12-31'),
    });
    const row = breakdown.rows.find((item) => item.key === 'invoiced_outside')!;
    expect(row).toMatchObject({ fixed: true, incomeMinor: '100001', costMinor: '60000' });
    expect(row.excludedFromProfit).toBeUndefined();
    expect(breakdown.rows.some((item) => item.key === 'outside')).toBe(false);

    // Later edit: stale version refused, current version saved, audited with before/after.
    expect(() =>
      f.controls.setExternalIncome(f.finance, {
        timeEntryId: b,
        reason: 'Corrected',
        income: { amount: '260', currency: 'EUR', invoiceDate: '2026-12-01' },
        incomeVersion: 7,
      }),
    ).toThrow(ConflictError);
    f.controls.setExternalIncome(f.finance, {
      timeEntryId: b,
      reason: 'Corrected',
      income: { amount: '260', currency: 'EUR', invoiceDate: '2026-12-02' },
      incomeVersion: 1,
    });
    expect(f.controls.status(f.finance, b).externalIncome).toMatchObject({
      amountMinor: '26000',
      invoiceDate: '2026-12-02',
      version: 2,
      batchTotalMinor: null,
    });
    const edit = JSON.parse(f.audits('time.external_invoice_income').at(-1)!.metadata_json);
    expect(edit.before.amountMinor).toBe('25000');
    expect(edit.after.amountMinor).toBe('26000');

    // Remove: back to "not in profit".
    f.controls.setExternalIncome(f.finance, {
      timeEntryId: c,
      reason: 'Not this one',
      income: null,
      incomeVersion: 1,
    });
    expect(f.economics().lines.filter((line) => line.source.id === c).every((line) => line.basis === 'outside')).toBe(true);

    // Undo the mark: the amount ends with it.
    f.controls.revertInvoicedExternally(f.owner, { timeEntryId: a, version: f.version(a), reason: 'Mistake' });
    expect(
      f.sqlite.prepare('SELECT COUNT(*) n FROM external_invoice_income WHERE time_entry_id=?').get(a),
    ).toEqual({ n: 0 });
    expect(f.economics().lines.some((line) => line.side === 'income' && line.flags.includes('invoiced_outside') && line.source.id === a)).toBe(false);
    const removed = JSON.parse(f.audits('time.external_invoice_income').at(-1)!.metadata_json);
    expect(removed).toMatchObject({ removed: true, after: null });
  });

  it('bulk refuses an amount over two projects or one too small to split', () => {
    const f = setup();
    const a = f.time('2026-11-28', 600);
    const b = f.time('2026-11-29', 600);
    expect(() =>
      f.controls.applyBatch(f.owner, {
        operation: 'mark_external',
        reason: 'Outside',
        income: { amount: '0.01', currency: 'EUR', invoiceDate: '2026-12-01' },
        items: [a, b].map((id) => ({ id, version: f.version(id) })),
      }),
    ).toThrow(/too small/u);
    expect(() =>
      f.controls.applyBatch(f.owner, {
        operation: 'revert_external',
        reason: 'Outside',
        income: { amount: '10', currency: 'EUR', invoiceDate: '2026-12-01' },
        items: [a].map((id) => ({ id, version: f.version(id) })),
      }),
    ).toThrow(ValidationError);
    // Nothing was marked.
    expect(f.controls.status(f.owner, a).externalInvoice).toBeNull();
  });

  it('validates the amount, currency and date; only owner and finance type it', () => {
    const f = setup();
    const id = f.time('2026-11-30', 600);
    const mark = (income: Record<string, string>) =>
      f.controls.markInvoicedExternally(f.finance, {
        timeEntryId: id,
        version: f.version(id),
        reason: 'Outside',
        income: income as never,
      });
    expect(() => mark({ amount: '0', currency: 'EUR', invoiceDate: '2026-12-01' })).toThrow(ValidationError);
    expect(() => mark({ amount: '1.234', currency: 'EUR', invoiceDate: '2026-12-01' })).toThrow(ValidationError);
    expect(() => mark({ amount: '10', currency: 'XXX', invoiceDate: '2026-12-01' })).toThrow(ValidationError);
    expect(() => mark({ amount: '10', currency: 'EUR', invoiceDate: '2026-02-30' })).toThrow(ValidationError);
    expect(() => mark({ amount: '10', currency: 'EUR', invoiceDate: '2999-01-01' })).toThrow(ValidationError);
    expect(f.controls.status(f.finance, id).externalInvoice).toBeNull();
    f.controls.markInvoicedExternally(f.finance, { timeEntryId: id, version: f.version(id), reason: 'Outside' });
    expect(() =>
      f.controls.setExternalIncome(f.worker, {
        timeEntryId: id,
        reason: 'Worker tries',
        income: { amount: '10', currency: 'EUR', invoiceDate: '2026-12-01' },
        incomeVersion: null,
      }),
    ).toThrow(AccessDeniedError);
  });

  it('a reopen of the hours removes the amount (audited)', () => {
    const f = setup();
    const id = f.time('2026-11-30', 600);
    f.controls.markInvoicedExternally(f.finance, {
      timeEntryId: id,
      version: f.version(id),
      reason: 'Outside',
      income: { amount: '100', currency: 'EUR', invoiceDate: '2026-12-01' },
    });
    new OwnerRecordManagement(f.sqlite).mutate(f.owner, {
      recordType: 'time_entry',
      id,
      version: f.version(id),
      operation: 'reopen',
      reason: 'Wrong day',
    });
    expect(f.sqlite.prepare('SELECT COUNT(*) n FROM external_invoice_income').get()).toEqual({ n: 0 });
    expect(JSON.parse(f.audits('time.external_invoice_income').at(-1)!.metadata_json).removed).toBe(true);
  });

  it('an expense invoiced outside with its amount is an expense income line', () => {
    const f = setup();
    const id = f.expense('2026-11-30', 'EUR', 4_000n, { classify: 4_000n });
    // The R2 mark (classification revision + audit event), set directly for this engine test.
    f.sqlite
      .prepare(
        `UPDATE expense SET client_treatment='non_billable',billing_treatment='internal_non_billable' WHERE id=?`,
      )
      .run(id);
    recordAuditEvent(f.sqlite, f.finance, 'expense.external_invoice_mark', 'expense', id, {
      projectId: f.project.id,
      reason: 'Charged outside',
      reference: 'EXP-9',
    });
    const controls = new OwnerExpenseControls(f.sqlite);
    expect(controls.status(f.finance, id)).toMatchObject({ externalIncome: null, canEditExternalIncome: true });
    controls.setExternalIncome(f.finance, {
      expenseId: id,
      reason: 'Amount on EXP-9',
      income: { amount: '45', currency: 'EUR', invoiceDate: '2026-12-01' },
      incomeVersion: null,
    });
    const lines = f.economics().lines.filter((line) => line.source.id === id);
    expect(lines.find((line) => line.side === 'income')).toMatchObject({
      kind: 'expense_recharge',
      amountMinor: '4500',
      name: 'EXP-9',
      flags: ['invoiced_outside'],
    });
    expect(lines.find((line) => line.side === 'cost')).toMatchObject({ basis: 'invoiced' });
    expect(lines.find((line) => line.side === 'cost')?.flags).toContain('invoiced_outside');
    expect(controls.status(f.finance, id).externalIncome).toMatchObject({ amountMinor: '4500', reference: 'EXP-9' });
    expect(f.audits('expense.external_invoice_income')).toHaveLength(1);
  });
});
