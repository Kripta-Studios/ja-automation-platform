import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AccessDeniedError,
  BackOfficeAccess,
  ConflictError,
  invoiceCostLines,
  previewInvoiceCostRecalc,
  previewInvoiceCostRecalcBulk,
  recalculateInvoiceCost,
  recalculateInvoiceCostBulk,
  totalsJson,
  totalsOf,
  type Principal,
} from '@ja/database';
import {
  AL_JOMAIH_ENTRIES,
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

/**
 * "Recalculate cost with today's rules" (plan 08 6.5, open point 25; plan 16 FX7): an invoice
 * issued before R4 keeps its old-rule cost until the owner or finance writes a new cost
 * revision with today's engine rules. Append-only, internal only, audited, idempotent.
 */
vi.setConfig({ testTimeout: 240_000 });
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

function khs() {
  const f = createFinanceEngineFixture();
  fixtures.push(f);
  f.setup({ roundHoursUp: true, roundPaidHoursUp: true });
  f.v3.createInternalCostRule(f.finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 3000n,
    effectiveFrom: '2026-07-01',
  });
  f.perDiemPaidIn('USD', '5000', '4000');
  for (const [date, category, minutes] of AL_JOMAIH_ENTRIES) f.time(date, minutes, category);
  return f;
}

/**
 * An invoice as the build before R4 left it: only the 0020 per-source rows (the R4 rows the
 * issue wrote are removed with the append-only guard lifted for the setup only).
 */
function issuedBeforeR4(f: FinanceEngineFixture): string {
  const invoiceId = f.issue('2026-11-27', '2026-12-02');
  const trigger = f.sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='finance_internal_cost_snapshot_no_delete'")
    .get() as { sql: string };
  f.sqlite.exec('DROP TRIGGER finance_internal_cost_snapshot_no_delete');
  f.sqlite.prepare('DELETE FROM finance_internal_cost_snapshot WHERE invoice_id=?').run(invoiceId);
  f.sqlite.exec(trigger.sql);
  return invoiceId;
}

const ledgerRow = (f: FinanceEngineFixture, invoiceId: string) =>
  (f.v3.masterLedger(f.finance) as Array<Record<string, unknown>>).find((row) => row.invoiceId === invoiceId)!;

const revisionRows = (f: FinanceEngineFixture, invoiceId: string) =>
  f.sqlite
    .prepare(
      `SELECT cost_revision,COUNT(*) n,CAST(SUM(CASE WHEN source_kind<>'overhead' THEN amount_minor ELSE 0 END) AS TEXT) total
         FROM finance_internal_cost_snapshot WHERE invoice_id=? GROUP BY cost_revision ORDER BY cost_revision`,
    )
    .all(invoiceId) as Array<{ cost_revision: number; n: number; total: string }>;

const auditRows = (f: FinanceEngineFixture, invoiceId: string) =>
  f.sqlite
    .prepare(
      `SELECT actor_id,before_json,after_json,reason,metadata_json FROM audit_event
        WHERE action='invoice.cost_recalculated' AND entity_type='invoice' AND entity_id=? ORDER BY rowid`,
    )
    .all(invoiceId) as Array<{ actor_id: string; before_json: string; after_json: string; reason: string; metadata_json: string }>;

const oldRows = (f: FinanceEngineFixture) =>
  f.sqlite
    .prepare(
      `SELECT snapshot_id,CAST(amount_minor AS TEXT) amount_minor FROM finance_internal_cost_snapshot
        WHERE invoice_id IS NULL ORDER BY snapshot_id`,
    )
    .all();

/** Hash of every row of every table except the two the recalculation appends to. */
function databaseFingerprint(f: FinanceEngineFixture): Map<string, string> {
  const tables = f.sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  const result = new Map<string, string>();
  for (const { name } of tables) {
    if (name === 'finance_internal_cost_snapshot' || name === 'audit_event') continue;
    const rows = (f.sqlite.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all() as unknown[])
      .map((row) =>
        JSON.stringify(row, (_key, value) =>
          typeof value === 'bigint'
            ? value.toString()
            : value instanceof Uint8Array
              ? Buffer.from(value).toString('hex')
              : value,
        ),
      )
      .sort();
    result.set(name, createHash('sha256').update(rows.join('\n')).digest('hex'));
  }
  return result;
}

describe('recalculate cost with today\'s rules', () => {
  it('previews old and new figures, then writes revision 2 with the engine totals and an audit row', () => {
    const f = khs();
    const live = totalsJson(
      totalsOf(f.engine().projectEconomics(f.project.id, '2026-11-27', '2026-12-02', f.finance).lines, 'EUR'),
    );
    const invoiceId = issuedBeforeR4(f);
    const before = ledgerRow(f, invoiceId);
    // Old rule: 3,774 min x 30.00 = 1,887.00 EUR, no rounding, no per diem.
    expect(before).toMatchObject({ costBasis: 'old_rule', costRevision: null, directCostMinor: '188700' });

    const preview = previewInvoiceCostRecalc(f.sqlite, f.owner, invoiceId);
    expect(preview.eligible).toBe(true);
    expect(preview.current).toMatchObject({ costRevision: 1, costBasis: 'old_rule', costMinor: '188700' });
    // Today's rules: 63 h x 30.00 = 1,890.00 pay with rounding + 219.77 per diem (USD at ECB).
    expect(preview.recalculated).toMatchObject({
      costRevision: 2,
      costBasis: 'pay',
      costMinor: '210977',
      complete: true,
      unconvertedCount: 0,
    });
    expect(preview.recalculated!.costMinor).toBe(live.costMinor);
    const income = BigInt(preview.incomeMinor);
    expect(preview.recalculated!.profitMinor).toBe((income - 210_977n).toString());
    expect(revisionRows(f, invoiceId)).toEqual([]);

    const untouched = databaseFingerprint(f);
    const invoice = f.sqlite.prepare('SELECT * FROM invoice WHERE id=?').get(invoiceId);
    const old = oldRows(f);
    const result = recalculateInvoiceCost(f.sqlite, f.owner, {
      invoiceId,
      reason: 'Per diem and rounding were missing',
      requestKey: 'recalc-request-0001',
      expectedRevision: 1,
    });
    expect(result).toMatchObject({ replayed: false, costRevision: 2 });
    expect(result.before.costMinor).toBe('188700');
    expect(result.after.costMinor).toBe('210977');

    // New revision appended; the old 0020 rows are still there, unchanged.
    expect(revisionRows(f, invoiceId)).toMatchObject([{ cost_revision: 2, total: '210977' }]);
    expect(oldRows(f)).toEqual(old);
    // Invoice, lines, issued snapshot, PDF hash and every other table: byte for byte the same.
    expect(f.sqlite.prepare('SELECT * FROM invoice WHERE id=?').get(invoiceId)).toEqual(invoice);
    expect(databaseFingerprint(f)).toEqual(untouched);

    // The ledger and the engine now read the new revision.
    const after = ledgerRow(f, invoiceId);
    expect(after).toMatchObject({ costBasis: 'pay', costRevision: 2, directCostMinor: '210977', subtotalMinor: before.subtotalMinor });
    expect(after.contributionMinor).toBe(result.after.profitMinor);
    expect(String(after.costFrozenAt)).toBe(result.recalculatedAt);
    const engine = totalsJson(
      totalsOf(f.engine().projectEconomics(f.project.id, '2026-11-27', '2026-12-02', f.finance).lines, 'EUR'),
    );
    expect(engine.costMinor).toBe('210977');
    expect(engine.oldCostRule).toBe(false);

    const audit = auditRows(f, invoiceId);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.actor_id).toBe(f.owner.userId);
    expect(audit[0]!.reason).toBe('Per diem and rounding were missing');
    expect(JSON.parse(audit[0]!.before_json)).toMatchObject({ costMinor: '188700', costBasis: 'old_rule' });
    expect(JSON.parse(audit[0]!.after_json)).toMatchObject({ costMinor: '210977', costRevision: 2 });
    expect(JSON.parse(audit[0]!.metadata_json)).toMatchObject({ actorRole: 'owner_admin' });

    // "See the previous figure".
    expect(previewInvoiceCostRecalc(f.sqlite, f.owner, invoiceId).history[0]).toMatchObject({
      costRevision: 2,
      beforeCostMinor: '188700',
      afterCostMinor: '210977',
      reason: 'Per diem and rounding were missing',
    });
  });

  it('is idempotent with the same request key, and a new key appends revision N+1', () => {
    const f = khs();
    const invoiceId = issuedBeforeR4(f);
    const input = { invoiceId, reason: 'Pay rule fixed', requestKey: 'recalc-request-0002' };
    const first = recalculateInvoiceCost(f.sqlite, f.finance, input);
    const again = recalculateInvoiceCost(f.sqlite, f.finance, input);
    expect(again).toMatchObject({ replayed: true, costRevision: first.costRevision, after: first.after });
    expect(revisionRows(f, invoiceId)).toHaveLength(1);
    expect(auditRows(f, invoiceId)).toHaveLength(1);
    expect(() => recalculateInvoiceCost(f.sqlite, f.finance, { ...input, reason: 'Something else' })).toThrow(
      ConflictError,
    );
    // A stale preview is refused.
    expect(() =>
      recalculateInvoiceCost(f.sqlite, f.finance, { ...input, requestKey: 'recalc-request-0003', expectedRevision: 1 }),
    ).toThrow(ConflictError);

    // Izac's pay changes later: a second recalculation is revision 3; revision 2 stays.
    f.v3.createCompensationRule(f.finance, {
      workerId: f.worker.userId,
      projectId: f.project.id,
      currency: 'EUR',
      ruleType: 'Hourly',
      rateMinor: 3500n,
      overtimeMethod: 'NONE',
      travelMethod: 'BASE',
      effectiveFrom: '2026-11-01',
    });
    const third = recalculateInvoiceCost(f.sqlite, f.finance, {
      ...input,
      requestKey: 'recalc-request-0004',
      expectedRevision: 2,
    });
    expect(third.costRevision).toBe(3);
    expect(third.before.costMinor).toBe('210977');
    expect(revisionRows(f, invoiceId).map((row) => row.cost_revision)).toEqual([2, 3]);
    const lines = invoiceCostLines(f.sqlite, invoiceId, { recalculate: true });
    const expected = lines
      .filter((line) => line.kind !== 'overhead' && line.convertedMinor !== null)
      .reduce((sum, line) => sum + BigInt(line.convertedMinor!), 0n);
    expect(third.after.costMinor).toBe(expected.toString());
    expect(ledgerRow(f, invoiceId)).toMatchObject({ costRevision: 3, directCostMinor: expected.toString() });
  });

  it('refuses an invoice frozen by the R4 issue and a draft', () => {
    const f = khs();
    const invoiceId = f.issue('2026-11-27', '2026-12-02');
    const preview = previewInvoiceCostRecalc(f.sqlite, f.owner, invoiceId);
    expect(preview).toMatchObject({ eligible: false, block: 'frozen_at_issue', recalculated: null });
    expect(() =>
      recalculateInvoiceCost(f.sqlite, f.owner, { invoiceId, reason: 'x', requestKey: 'recalc-request-0005' }),
    ).toThrow(ConflictError);
    expect(revisionRows(f, invoiceId).map((row) => row.cost_revision)).toEqual([1]);
  });

  it('needs a reason and refuses a back office with pay hidden, the auditor and project managers', () => {
    const f = khs();
    const invoiceId = issuedBeforeR4(f);
    expect(() =>
      recalculateInvoiceCost(f.sqlite, f.owner, { invoiceId, reason: '  ', requestKey: 'recalc-request-0006' }),
    ).toThrow(/why/u);
    const access = new BackOfficeAccess(f.sqlite);
    const grant = (seesWorkerPay: boolean) =>
      access.set(f.owner, {
        userId: f.finance.userId,
        enabled: true,
        approvedEditsNeedOwner: true,
        seesWorkerPay,
        expectedVersion: access.get(f.owner, f.finance.userId).version,
      });
    const backOffice = (): Principal => f.repository.principalFor(f.finance.userId, f.finance.sessionId);
    grant(false);
    const hidden = backOffice();
    expect(hidden.backOffice).toBeTruthy();
    expect(() => previewInvoiceCostRecalc(f.sqlite, hidden, invoiceId)).toThrow(AccessDeniedError);
    expect(() => previewInvoiceCostRecalcBulk(f.sqlite, hidden, [invoiceId])).toThrow(AccessDeniedError);
    expect(() =>
      recalculateInvoiceCost(f.sqlite, hidden, { invoiceId, reason: 'x', requestKey: 'recalc-request-0007' }),
    ).toThrow(AccessDeniedError);
    expect(() =>
      recalculateInvoiceCostBulk(f.sqlite, hidden, { invoiceIds: [invoiceId], reason: 'x', requestKey: 'recalc-bulk-0001' }),
    ).toThrow(AccessDeniedError);
    for (const other of [f.manager, f.worker])
      expect(() =>
        recalculateInvoiceCost(f.sqlite, other as Principal, { invoiceId, reason: 'x', requestKey: 'recalc-request-0008' }),
      ).toThrow(AccessDeniedError);
    expect(revisionRows(f, invoiceId)).toEqual([]);
    expect(auditRows(f, invoiceId)).toEqual([]);
    // With "sees worker pay" on, the back office may.
    grant(true);
    expect(
      recalculateInvoiceCost(f.sqlite, backOffice(), { invoiceId, reason: 'x', requestKey: 'recalc-request-0009' })
        .costRevision,
    ).toBe(2);
  });

  it('bulk: recalculates the selected old invoices, skips the others, and replays with the same key', () => {
    const f = khs();
    const old = issuedBeforeR4(f);
    f.time('2026-12-03', 480);
    const frozen = f.issue('2026-12-03', '2026-12-03');
    const previews = previewInvoiceCostRecalcBulk(f.sqlite, f.owner, [old, frozen]);
    expect(previews.map((row) => [row.invoiceId, row.eligible])).toEqual([
      [old, true],
      [frozen, false],
    ]);
    const input = { invoiceIds: [frozen, old], reason: 'KHS invoices of 7 Dec', requestKey: 'recalc-bulk-0002' };
    const first = recalculateInvoiceCostBulk(f.sqlite, f.owner, input);
    expect(first.results.map((row) => [row.invoiceId, row.costRevision, row.replayed])).toEqual([[old, 2, false]]);
    expect(first.skipped).toEqual([{ invoiceId: frozen, invoiceNumber: expect.any(String), block: 'frozen_at_issue' }]);
    const again = recalculateInvoiceCostBulk(f.sqlite, f.owner, input);
    expect(again.results.map((row) => row.replayed)).toEqual([true]);
    expect(revisionRows(f, old)).toHaveLength(1);
    expect(auditRows(f, old)).toHaveLength(1);
  });
});
