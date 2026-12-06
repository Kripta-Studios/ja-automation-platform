import { afterEach, describe, expect, it } from 'vitest';
import { recordCurrencyConversion } from '../../packages/database/src/domains/fx/currency-conversion.ts';
import { AccountingPackRevisionService, OwnerExpenseControls } from '@ja/database';
import {
  AL_JOMAIH_ENTRIES,
  closeFinanceEngineFixture,
  createFinanceEngineFixture,
  type FinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

/**
 * R4b: the Accounting Pack books the finance engine's cost (plan 08 section 10): worker cost =
 * pay + pay rounding + worker extras, expense cost = refunds + company expenses; the internal
 * cost rule is only the optional overhead. Packs stored before keep their bytes.
 */
const fixtures: FinanceEngineFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeFinanceEngineFixture));

const PERIOD = ['2026-11-27', '2026-12-02'] as const;

function alJomaih(options: Readonly<{ internalCostMinor?: bigint }> = {}) {
  const f = createFinanceEngineFixture();
  fixtures.push(f);
  f.setup({ roundHoursUp: true, roundPaidHoursUp: true });
  f.perDiem('5000', '4000');
  // An internal cost rule that differs from pay: it must not be the pack's cost any more.
  if (options.internalCostMinor !== undefined)
    f.v3.createInternalCostRule(f.finance, {
      workerId: f.worker.userId,
      projectId: f.project.id,
      currency: 'EUR',
      hourlyRateMinor: options.internalCostMinor,
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-07-01',
    });
  for (const [date, category, minutes] of AL_JOMAIH_ENTRIES) f.time(date, minutes, category);
  return f;
}

type Pack = {
  id: string;
  snapshot: Record<string, unknown> & {
    costFxLines: Array<Record<string, string | null>>;
    totalsByCurrency: Array<Record<string, string | null>>;
    workerCostSegments: Array<Record<string, unknown>>;
    sourceItems: Array<{ itemKind: string; sourceId: string; amountMinor: string | null }>;
  };
  reconciliation: Record<string, unknown> & {
    checks: Record<string, boolean>;
    canonicalRevision: { status: string; revisions: Array<{ revisionId: string }> };
  };
};

describe('Accounting Pack cost model (R4b)', () => {
  it('books pay + pay rounding + worker extras, not the internal cost rule', () => {
    const f = alJomaih({ internalCostMinor: 4500n });
    const pack = f.v3.createAccountingPack(f.finance, ...PERIOD) as unknown as Pack;
    expect(pack.snapshot.costModel).toBe('finance-engine-cost-v1');
    const eur = pack.snapshot.totalsByCurrency.find((row) => row.currency === 'EUR')!;
    // Plan 08 9.1: pay 1,887.00 + rounding 3.00 = 1,890.00; per diem paid 6 x 40.00 = 240.00.
    expect(eur).toMatchObject({
      workerPayMinor: '189000',
      workerExtrasMinor: '24000',
      workerCostMinor: '213000',
      directCostMinor: '213000',
      overheadMinor: '0',
    });
    expect(eur).not.toHaveProperty('internalLaborCostMinor');
    const [segment] = pack.snapshot.workerCostSegments;
    expect(segment).toMatchObject({
      costModel: 'finance-engine-cost-v1',
      costBasis: 'pay',
      workerPayMinor: '188700',
      payRoundingMinor: '300',
      workerExtrasMinor: '24000',
      workerCostMinor: '213000',
      missingPayCount: 0,
    });
    expect(segment).not.toHaveProperty('internalLoadedLaborCostMinor');
    const costItems = pack.snapshot.sourceItems.filter((item) => item.itemKind === 'direct_cost');
    expect(costItems.map((item) => item.sourceId.split(':')[0])).toEqual(['worker-cost']);
    expect(costItems[0]!.amountMinor).toBe('213000');
    expect(pack.reconciliation.checks).toMatchObject({ workerCosts: true, directCosts: true });

    // The immutable canonical revision accepted the engine figures and records the model.
    expect(pack.reconciliation.canonicalRevision.status).toBe('current');
    const revisionId = pack.reconciliation.canonicalRevision.revisions[0]!.revisionId;
    const stored = f.sqlite
      .prepare(
        'SELECT worker_cost_minor,expense_cost_minor,direct_cost_minor,snapshot_json FROM accounting_pack_revision_snapshot WHERE revision_id=?',
      )
      .get(revisionId) as {
      worker_cost_minor: number;
      expense_cost_minor: number;
      direct_cost_minor: number;
      snapshot_json: string;
    };
    expect(stored).toMatchObject({
      worker_cost_minor: 213000,
      expense_cost_minor: 0,
      direct_cost_minor: 213000,
    });
    const workerRows = (
      JSON.parse(stored.snapshot_json) as { worker_costs: Array<Record<string, unknown>> }
    ).worker_costs;
    expect(workerRows[0]).toMatchObject({
      costModel: 'finance-engine-cost-v1',
      workerCostMinor: '213000',
    });
    const evidence = f.sqlite
      .prepare(
        `SELECT CAST(e.canonical_blob AS TEXT) blob FROM finance_source_cut_item i
           JOIN finance_hash_evidence e ON e.evidence_id=i.evidence_id
          WHERE i.item_kind='direct_cost' AND i.item_id LIKE 'worker-cost:%'`,
      )
      .all() as Array<{ blob: string }>;
    expect(evidence).toHaveLength(1);
    expect(JSON.parse(evidence[0]!.blob).payload).toMatchObject({
      costModel: 'finance-engine-cost-v1',
      payMinor: '188700',
      payRoundingMinor: '300',
      extrasMinor: '24000',
    });
  });

  it('freezes confirmed expense FX and indicative ECB worker FX as distinct cost lines', () => {
    const f = createFinanceEngineFixture();
    fixtures.push(f);
    f.setup({ roundHoursUp: false, roundPaidHoursUp: false });
    f.perDiemPaidIn('USD', '5000', '4000');
    f.time('2026-11-27', 60, 'regular');
    const expenseId = f.expense('2026-11-27', 'USD', 2000n, { refundOnly: 1800n });
    const recorded = recordCurrencyConversion(f.sqlite, f.finance, {
      sourceKind: 'expense', sourceId: expenseId, targetCurrency: 'EUR', rate: '0.9',
      rateSource: 'manual', expectedCurrentId: null, idempotencyKey: 'pack-manual-expense-rate',
    });
    const pack = f.v3.createAccountingPack(f.finance, ...PERIOD) as unknown as Pack;
    const lines = pack.snapshot.costFxLines;
    const queued = f.sqlite.prepare('SELECT payload_json FROM job WHERE idempotency_key=?')
      .get(`accounting-pack:${pack.id}`) as { payload_json: string };
    expect(JSON.parse(queued.payload_json).templateVersions).toMatchObject({
      xlsx: '2026.12.05.1', expense_csv: '2026.12.05.1', json: '2026.12.05.1',
    });
    expect(lines.find(line => line.source_id === expenseId)).toMatchObject({
      original_currency: 'USD', original_amount_minor: '2000', converted_currency: 'EUR',
      converted_amount_minor: '1800', fx_rate: recorded.rate, fx_rate_date: recorded.rateDate,
      fx_source: 'manual', fx_status: 'confirmed',
    });
    expect(lines.find(line => line.kind === 'extra')).toMatchObject({
      original_currency: 'USD', original_amount_minor: '4000', fx_source: 'ECB',
      fx_rate_date: '2026-11-27', fx_status: 'estimate',
    });
    const revision = pack.reconciliation.canonicalRevision.revisions[0]!.revisionId;
    const saved = f.sqlite.prepare('SELECT snapshot_json FROM accounting_pack_revision_snapshot WHERE revision_id=?')
      .get(revision) as { snapshot_json: string };
    expect(JSON.parse(saved.snapshot_json).totals_by_currency[0]).toMatchObject({
      cost_fx_schema: pack.snapshot.costFxSchema, cost_fx_lines: lines,
    });
  });

  it('books a refund to the worker as expense cost', () => {
    const f = alJomaih();
    f.expense('2026-11-28', 'EUR', 2500n, { refundOnly: 2500n });
    const pack = f.v3.createAccountingPack(f.finance, ...PERIOD) as unknown as Pack;
    const eur = pack.snapshot.totalsByCurrency.find((row) => row.currency === 'EUR')!;
    expect(eur).toMatchObject({ workerCostMinor: '213000', directCostMinor: '215500' });
    const expenseItem = pack.snapshot.sourceItems.find(
      (item) => item.itemKind === 'direct_cost' && item.sourceId.startsWith('expense:'),
    );
    expect(expenseItem?.amountMinor).toBe('2500');
    expect(pack.reconciliation.canonicalRevision.status).toBe('current');
  });

  it('freezes the current receipt version and its independent settled entitlement in a new pack',()=>{
    const f=alJomaih();
    const id=f.expense('2026-11-28','EUR',2500n,{refundOnly:2500n});
    f.sqlite.prepare("UPDATE expense SET reimbursement_state='reimbursed',reimbursement_reference='BANK-SETTLED',reimbursed_at='2026-11-29T12:00:00Z' WHERE id=?").run(id);
    const controls=new OwnerExpenseControls(f.sqlite);
    const status=controls.status(f.owner,id);
    controls.editExpense(f.owner,{expenseId:id,version:status.version,spentOn:'2026-11-28',category:'hotel',vendor:'Updated hotel',description:'Reconciled',reason:'',amountMinor:3000,currency:'EUR',correctedReimbursementMinor:'2200'});
    const result=f.v3.createAccountingPack(f.finance,...PERIOD) as unknown as Pack & {snapshot:{expenseRegister:Record<string,unknown>[]}};
    expect(result.reconciliation.canonicalRevision.status).toBe('current');
    expect(result.snapshot.expenseRegister.find(row=>row.expenseId===id)).toMatchObject({
      vendor:'Updated hotel',amountMinor:'3000',reimbursementAmountMinor:'2200',reimbursedAmountMinor:'2500',reimbursementCurrency:'EUR',reimbursementRecoverableMinor:'300'
    });
    const readStored=()=>f.sqlite.prepare('SELECT snapshot_json FROM accounting_pack_run WHERE id=?').get(result.id)!.snapshot_json;
    const originalPack=readStored();
    controls.manageExpense(f.owner,{expenseId:id,version:controls.status(f.owner,id).version,operation:'delete',reason:'Duplicate expense'});
    const next=f.v3.createAccountingPack(f.finance,...PERIOD) as unknown as typeof result;
    expect(next.id).not.toBe(result.id);
    expect(next.snapshot.expenseRegister.some(row=>row.expenseId===id)).toBe(false);
    expect(next.snapshot.receiptCorrections).toContainEqual(expect.objectContaining({expenseId:id,currentState:'void',originalMinor:'2500',currentMinor:'3000',paidMinor:'2500',recoverableMinor:'300'}));
    expect(next.reconciliation.canonicalRevision.status).toBe('current');
    expect(readStored()).toBe(originalPack);
  });
  it('never recomputes a stored pack: an older snapshot is returned byte for byte', () => {
    const f = alJomaih({ internalCostMinor: 4500n });
    const created = f.v3.createAccountingPack(f.finance, ...PERIOD) as unknown as Pack;
    // Stand-in for a pack stored before R4b: the old cost model, written later than any source.
    const legacySnapshot = JSON.stringify({
      ...created.snapshot,
      costModel: undefined,
      totalsByCurrency: [
        { currency: 'EUR', internalLaborCostMinor: '283050', directCostMinor: '283050' },
      ],
    });
    f.sqlite
      .prepare('UPDATE accounting_pack_run SET snapshot_json=?,created_at=? WHERE id=?')
      .run(legacySnapshot, new Date(Date.now() + 60_000).toISOString(), created.id);
    const again = f.v3.createAccountingPack(f.finance, ...PERIOD) as unknown as Pack;
    expect(again.id).toBe(created.id);
    const stored = f.sqlite
      .prepare('SELECT snapshot_json FROM accounting_pack_run WHERE id=?')
      .get(created.id) as { snapshot_json: string };
    expect(stored.snapshot_json).toBe(legacySnapshot);
    expect(JSON.stringify(again.snapshot)).toBe(legacySnapshot);
  });

  it('equals the old internal-cost-rule figure when the cost rule equals pay (no rounding, no extras)', () => {
    // Production today: every cost rule equals its pay rule, so the switch moves no figure.
    const f = createFinanceEngineFixture();
    fixtures.push(f);
    f.setup({ roundHoursUp: false, roundPaidHoursUp: false });
    f.v3.createInternalCostRule(f.finance, {
      workerId: f.worker.userId,
      projectId: f.project.id,
      currency: 'EUR',
      hourlyRateMinor: 3000n,
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-07-01',
    });
    for (const [date, category, minutes] of AL_JOMAIH_ENTRIES) f.time(date, minutes, category);
    const minutes = AL_JOMAIH_ENTRIES.reduce((sum, [, , value]) => sum + value, 0);
    // Old model: minutes x internal cost rate, rounded to the cent.
    const oldModelMinor = String(Math.round((minutes * 3000) / 60));
    const pack = f.v3.createAccountingPack(f.finance, ...PERIOD) as unknown as Pack;
    const eur = pack.snapshot.totalsByCurrency.find((row) => row.currency === 'EUR')!;
    expect(oldModelMinor).toBe('188700');
    expect(eur).toMatchObject({
      workerCostMinor: oldModelMinor,
      workerExtrasMinor: '0',
      directCostMinor: oldModelMinor,
      overheadMinor: '0',
    });
    expect(pack.reconciliation.canonicalRevision.status).toBe('current');
  });

  it('reports overhead apart and keeps it out of direct cost when the switch is on', () => {
    const f = alJomaih({ internalCostMinor: 1000n });
    f.repository.setProjectOverhead(f.owner, {
      projectId: f.project.id,
      enabled: true,
      effectiveFrom: '2026-07-02',
      reason: 'Insurance and tools',
    });
    const pack = f.v3.createAccountingPack(f.finance, ...PERIOD) as unknown as Pack;
    const eur = pack.snapshot.totalsByCurrency.find((row) => row.currency === 'EUR')!;
    expect(BigInt(eur.overheadMinor!)).toBeGreaterThan(0n);
    expect(eur).toMatchObject({ workerCostMinor: '213000', directCostMinor: '213000' });
    const [segment] = pack.snapshot.workerCostSegments;
    expect(segment!.overheadMinor).toBe(eur.overheadMinor);
    expect(pack.reconciliation.canonicalRevision.status).toBe('current');
  });

  it('leaves a stored canonical revision byte-identical when a later revision is cut', () => {
    const f = alJomaih({ internalCostMinor: 4500n });
    const first = f.v3.createAccountingPack(f.finance, ...PERIOD) as unknown as Pack;
    const firstRevisionId = first.reconciliation.canonicalRevision.revisions[0]!.revisionId;
    const read = () =>
      f.sqlite
        .prepare(
          `SELECT snapshot_json,reconciliation_json,snapshot_sha256,reconciliation_sha256,
                  worker_cost_minor,expense_cost_minor,direct_cost_minor,contribution_minor
             FROM accounting_pack_revision_snapshot WHERE revision_id=?`,
        )
        .get(firstRevisionId);
    const before = read();
    const firstRun = f.sqlite
      .prepare('SELECT snapshot_json FROM accounting_pack_run WHERE id=?')
      .get(first.id) as { snapshot_json: string };
    // A new approved refund changes the period: a new pack and revision are cut.
    f.expense('2026-11-28', 'EUR', 2500n, { refundOnly: 2500n });
    const second = f.v3.createAccountingPack(f.finance, ...PERIOD) as unknown as Pack;
    expect(second.id).not.toBe(first.id);
    const eur = second.snapshot.totalsByCurrency.find((row) => row.currency === 'EUR')!;
    expect(eur.directCostMinor).toBe('215500');
    expect(read()).toEqual(before);
    expect(
      (
        f.sqlite
          .prepare('SELECT snapshot_json FROM accounting_pack_run WHERE id=?')
          .get(first.id) as {
          snapshot_json: string;
        }
      ).snapshot_json,
    ).toBe(firstRun.snapshot_json);
  });

  it('refuses a cost model it does not know', () => {
    const f = alJomaih();
    const service = new AccountingPackRevisionService(f.sqlite);
    expect(() =>
      service.createCanonicalRevision(f.finance, {
        periodStart: PERIOD[0],
        periodEnd: PERIOD[1],
        legacyLegalEntityId: 'any',
        costModel: 'something-else',
      }),
    ).toThrow(/cost model is not supported/u);
  });
});
