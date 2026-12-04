import { afterEach, describe, expect, it } from 'vitest';
import { FINANCE_COST_SNAPSHOT_KINDS, totalsJson, totalsOf } from '@ja/database';
import {
  AL_JOMAIH_ENTRIES,
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

/** R4-FX and R4-OL (plan 16 sections 9.2 and 9.3). */
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

function khs(r4Schema: boolean) {
  const f = createFinanceEngineFixture({ r4Schema });
  fixtures.push(f);
  f.setup({ roundHoursUp: true, roundPaidHoursUp: true });
  // As in production: the cost rule holds the same figure as the pay rule (plan 08 3.4).
  f.v3.createInternalCostRule(f.finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 3000n,
    effectiveFrom: '2026-07-01',
  });
  if (r4Schema) f.sqlite.exec("ALTER TABLE assignment_extra ADD COLUMN worker_currency TEXT DEFAULT 'USD'");
  f.perDiem('5000', '4000');
  for (const [date, category, minutes] of AL_JOMAIH_ENTRIES) f.time(date, minutes, category);
  return f;
}

type Row = Record<string, unknown>;
const rows = (f: FinanceEngineFixture, invoiceId: string) =>
  f.sqlite
    .prepare(
      `SELECT source_kind,source_id,CAST(amount_minor AS TEXT) amount_minor,invoice_id,cost_revision,
              original_currency,CAST(original_amount_minor AS TEXT) original_amount_minor,
              fx_rate_decimal,fx_rate_date,fx_source
         FROM finance_internal_cost_snapshot WHERE invoice_id=? ORDER BY effective_at,source_kind`,
    )
    .all(invoiceId) as Row[];

describe('freeze per invoice (R4 schema present)', () => {
  it('writes the cost lines with currency, rate and date inside the issue, plus the mirror rows', () => {
    const f = khs(true);
    const live = totalsJson(
      totalsOf(f.engine().projectEconomics(f.project.id, '2026-11-27', '2026-12-02', f.finance).lines, 'EUR'),
    );
    expect(live.estimate).toBe(true);
    const invoiceId = f.issue('2026-11-27', '2026-12-02');
    const frozen = rows(f, invoiceId);
    expect(new Set(frozen.map((row) => row.source_kind))).toEqual(new Set(['pay', 'pay_rounding', 'extra_worker']));
    expect(frozen.every((row) => row.cost_revision === 1)).toBe(true);
    const extras = frozen.filter((row) => row.source_kind === 'extra_worker');
    expect(extras).toHaveLength(6);
    expect(extras[0]).toMatchObject({
      original_currency: 'USD',
      original_amount_minor: '4000',
      amount_minor: '3651',
      fx_rate_date: '2026-11-27',
      fx_source: 'ECB',
    });
    // Mirror rows of the 0020 kind for the previous build: the pay of each entry.
    const mirror = f.sqlite
      .prepare(
        `SELECT COALESCE(SUM(amount_minor),0) total FROM finance_internal_cost_snapshot
          WHERE source_kind='time' AND invoice_id IS NULL`,
      )
      .get() as { total: number };
    expect(mirror.total).toBe(188_700);
    const after = () =>
      totalsJson(
        totalsOf(f.engine().projectEconomics(f.project.id, '2026-11-27', '2026-12-02', f.finance).lines, 'EUR'),
      );
    const issued = after();
    expect(issued.estimate).toBe(false);
    expect(issued.costMinor).toBe(live.costMinor);
    // 1,890.00 pay + 219.77 per diem (240.00 USD at the rate of each day).
    expect(issued.costMinor).toBe('210977');
    // FX2: a later rate and a new pay rule do not move the issued invoice.
    f.sqlite
      .prepare(
        `INSERT INTO exchange_rate(rate_date,base_currency,quote_currency,rate_decimal,source,fetched_at)
         VALUES('2026-12-03','EUR','USD','0.5000','ECB','2026-12-04T16:00:00Z')`,
      )
      .run();
    f.v3.createCompensationRule(f.finance, {
      workerId: f.worker.userId,
      projectId: f.project.id,
      currency: 'EUR',
      ruleType: 'Hourly',
      rateMinor: 9000n,
      overtimeMethod: 'NONE',
      travelMethod: 'BASE',
      effectiveFrom: '2026-11-01',
    });
    expect(after().costMinor).toBe('210977');
    const ledger = (f.v3.masterLedger(f.finance) as Array<Record<string, unknown>>).find(
      (row) => row.invoiceId === invoiceId,
    )!;
    expect(ledger).toMatchObject({ costBasis: 'pay', costRevision: 1, directCostMinor: '210977', extrasCostMinor: '21977' });
    expect(String(ledger!.costFrozenAt)).toMatch(/^\d{4}-\d{2}-\d{2}T/u);
  });

  it('frozen rows stay append-only', () => {
    const f = khs(true);
    const invoiceId = f.issue('2026-11-27', '2026-12-02');
    expect(() =>
      f.sqlite.prepare('UPDATE finance_internal_cost_snapshot SET amount_minor=0 WHERE invoice_id=?').run(invoiceId),
    ).toThrow(/immutable/u);
    expect(() =>
      f.sqlite.prepare('DELETE FROM finance_internal_cost_snapshot WHERE invoice_id=?').run(invoiceId),
    ).toThrow(/immutable/u);
  });

  it('the snapshot kinds are a closed list', () => {
    expect(FINANCE_COST_SNAPSHOT_KINDS).toEqual([
      'time',
      'expense',
      'pay',
      'pay_rounding',
      'extra_worker',
      'refund',
      'company_expense',
      'supplier_bill',
      'overhead',
    ]);
  });
});

describe('without the R4 schema (before the lead adds the migration)', () => {
  it('the freeze writes only the old kinds and the invoice reads "Cost frozen with the old rule"', () => {
    const f = khs(false);
    const invoiceId = f.issue('2026-11-27', '2026-12-02');
    const kinds = f.sqlite
      .prepare('SELECT DISTINCT source_kind FROM finance_internal_cost_snapshot')
      .all() as Array<{ source_kind: string }>;
    expect(kinds.map((row) => row.source_kind)).toEqual(['time']);
    const lines = f.engine().projectEconomics(f.project.id, '2026-11-27', '2026-12-02', f.finance).lines;
    const cost = lines.filter((line) => line.side === 'cost');
    expect(cost.every((line) => line.flags.includes('old_cost_rule') && line.state === 'frozen')).toBe(true);
    // Old rule: hours at the cost per hour of that day (62:54 x 30.00), no rounding, no extras.
    expect(cost.filter((line) => line.kind === 'extra')).toEqual([]);
    expect(cost.reduce((sum, line) => sum + BigInt(line.convertedMinor!), 0n)).toBe(188_700n);
    const ledger = (f.v3.masterLedger(f.finance) as Array<Record<string, unknown>>).find(
      (row) => row.invoiceId === invoiceId,
    )!;
    expect(ledger.costBasis).toBe('old_rule');
    expect(ledger.costFrozenAt).toBe(ledger.issueDate);
  });
});
