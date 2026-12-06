/**
 * R4b: the cost an Accounting Pack books for a period, read from the finance engine (plan 08,
 * section 10 "Accounting pack"), so the pack and the finance screens use one cost model:
 *
 * - worker cost = pay for hours (C1) + pay rounding (C2) + worker extras (C3);
 * - expense cost = refunds to workers (C4) + company-paid expenses (C5) + supplier bills (C6);
 * - overhead (C7, the internal cost rule) only when the project switch is on, reported apart
 *   and never inside direct cost;
 * - an issued invoice's cost is its frozen snapshot (R4 rows, else the old-rule rows), never
 *   recomputed.
 *
 * The producer (`V3Repository.createAccountingPack`) and the immutable-revision validator
 * (`AccountingPackRevisionService`) both call `accountingPackEngineCosts`, so a revision is
 * accepted only when its declared amounts equal what the engine says inside the same
 * transaction. Packs stored before this model keep their own snapshot (`labor:` items, the
 * internal cost rule) and are never recomputed.
 */
import type { DatabaseSync } from 'node:sqlite';
import { EXPENSE_COST_KINDS, PAY_KINDS, type EconomicLine } from './economic-lines.ts';
import { currentExpenseSql } from '../expenses/current-expense.ts';
import { FinanceEngine } from './finance-engine.ts';

/** Version of the cost model recorded in every pack built with it. */
export const ACCOUNTING_PACK_COST_MODEL = 'finance-engine-cost-v1';
/** Cost model of packs built before R4b (internal cost rule per hour). */
export const ACCOUNTING_PACK_LEGACY_COST_MODEL = 'internal-cost-rule-v1';
/** `direct_cost` source-item prefix of one worker / project / legal-entity segment. */
export const WORKER_COST_SOURCE_PREFIX = 'worker-cost:';

export type AccountingPackCostBasis = 'pay' | 'old_rule' | 'mixed';

export type AccountingPackWorkerCost = {
  /** `${workerId}:${projectId}:${legalEntityId ?? 'unassigned'}` */
  id: string;
  workerId: string;
  projectId: string;
  legalEntityId: string | null;
  /** Project currency: every amount below is converted once per line into it. */
  currency: string;
  payMinor: bigint;
  payRoundingMinor: bigint;
  extrasMinor: bigint;
  /** pay + pay rounding + extras: the pack's worker direct cost. */
  workerCostMinor: bigint;
  /** Overhead per hour (switch on): reported, never in direct cost. */
  overheadMinor: bigint;
  /** Hours invoiced outside the system: real cost, left out of profit (engine rule 3.3 #3). */
  outsideCostMinor: bigint;
  /** Cost lines with no exchange rate, in their own currency; never in a total. */
  unconverted: Map<string, bigint>;
  /** At least one line converted at an ECB rate that is not confirmed. */
  estimate: boolean;
  /** Pay lines without a configured pay rate. */
  noPayCount: number;
  costBasis: AccountingPackCostBasis;
  sourceTimeIds: string[];
};

export type AccountingPackExpenseCost = {
  expenseId: string;
  projectId: string;
  legalEntityId: string | null;
  currency: string;
  /** Null when the line has no exchange rate. */
  amountMinor: bigint | null;
  kind: 'expense_refund' | 'company_expense' | 'supplier_bill';
  estimate: boolean;
  oldCostRule: boolean;
};

function costFxDetail(line: EconomicLine, legalEntityId: string | null) {
  return {
    line_id: line.id, project_id: line.projectId, legal_entity_id: legalEntityId,
    source_kind: line.source.kind, source_id: line.source.id, worker_id: line.workerId,
    date: line.date, kind: line.kind, basis: line.basis,
    cost_basis: line.flags.includes('old_cost_rule') ? 'old_rule' : 'pay',
    original_currency: line.currency, original_amount_minor: line.amountMinor,
    converted_currency: line.convertedCurrency, converted_amount_minor: line.convertedMinor,
    fx_rate: line.rate, fx_rate_date: line.rateDate, fx_source: line.confirmedRateSource ?? line.rateSource,
    fx_status: line.convertedMinor === null ? 'unconverted' : line.rateSource === 'same' ? 'same'
      : line.rateSource === 'ECB' ? 'estimate' : 'confirmed',
    line_state: line.state,
  };
}

export type AccountingPackCostFxLine = ReturnType<typeof costFxDetail>;

export type AccountingPackEngineCosts = {
  fxLines: AccountingPackCostFxLine[];
  costModel: typeof ACCOUNTING_PACK_COST_MODEL;
  workers: Map<string, AccountingPackWorkerCost>;
  expenses: Map<string, AccountingPackExpenseCost>;
};

export type AccountingPackLegalEntityAt = (
  projectId: string,
  businessDate: string,
) => string | null;

/** Projects with any approved hour or expense dated in the period. */
function periodProjects(sqlite: DatabaseSync, periodStart: string, periodEnd: string): string[] {
  return (
    sqlite
      .prepare(
        `SELECT project_id FROM time_entry
          WHERE work_date BETWEEN ? AND ? AND approval_state IN ('approved','locked','final')
         UNION
         SELECT project_id FROM ${currentExpenseSql(sqlite)}
          WHERE spent_on BETWEEN ? AND ? AND approval_state IN ('approved','locked','final')
         ORDER BY 1`,
      )
      .all(periodStart, periodEnd, periodStart, periodEnd) as Array<{ project_id: string }>
  ).map((row) => row.project_id);
}

const isWorkerCostLine = (line: EconomicLine): boolean =>
  line.side === 'cost' &&
  line.workerId !== null &&
  (PAY_KINDS.has(line.kind) || line.kind === 'extra');

/**
 * Engine cost of every worker segment and every expense of the period. Amounts are bigint in
 * the project currency. The caller decides scope (currency, legal entity) by filtering.
 */
export function accountingPackEngineCosts(
  sqlite: DatabaseSync,
  periodStart: string,
  periodEnd: string,
  legalEntityAt: AccountingPackLegalEntityAt,
): AccountingPackEngineCosts {
  const engine = new FinanceEngine(sqlite);
  const entityCache = new Map<string, string | null>();
  const entityAt = (projectId: string, date: string): string | null => {
    const key = `${projectId}\u0000${date}`;
    if (!entityCache.has(key)) entityCache.set(key, legalEntityAt(projectId, date));
    return entityCache.get(key) ?? null;
  };
  const fxLines: AccountingPackCostFxLine[] = [];
  const workers = new Map<string, AccountingPackWorkerCost>();
  const expenses = new Map<string, AccountingPackExpenseCost>();
  const timeIds = new Map<string, Set<string>>();
  const bases = new Map<string, Set<'pay' | 'old_rule'>>();
  for (const projectId of periodProjects(sqlite, periodStart, periodEnd)) {
    const economics = engine.projectEconomics(projectId, periodStart, periodEnd, null);
    for (const line of economics.lines) {
      if (line.side !== 'cost') continue;
      const legalEntityId = entityAt(projectId, line.date);
      const oldRule = line.flags.includes('old_cost_rule');
      if (isWorkerCostLine(line) || (line.kind === 'overhead' && line.workerId)) {
        fxLines.push(costFxDetail(line, legalEntityId));
        const workerId = line.workerId!;
        const id = `${workerId}:${projectId}:${legalEntityId ?? 'unassigned'}`;
        const segment = workers.get(id) ?? {
          id,
          workerId,
          projectId,
          legalEntityId,
          currency: economics.currency,
          payMinor: 0n,
          payRoundingMinor: 0n,
          extrasMinor: 0n,
          workerCostMinor: 0n,
          overheadMinor: 0n,
          outsideCostMinor: 0n,
          unconverted: new Map<string, bigint>(),
          estimate: false,
          noPayCount: 0,
          costBasis: 'pay' as AccountingPackCostBasis,
          sourceTimeIds: [],
        };
        workers.set(id, segment);
        if (line.source.kind === 'time') {
          const ids = timeIds.get(id) ?? new Set<string>();
          ids.add(line.source.id);
          timeIds.set(id, ids);
        }
        if (line.convertedMinor === null) {
          segment.unconverted.set(
            line.currency,
            (segment.unconverted.get(line.currency) ?? 0n) + BigInt(line.amountMinor),
          );
          continue;
        }
        const value = BigInt(line.convertedMinor);
        if (line.state === 'estimate') segment.estimate = true;
        if (line.flags.includes('no_pay_set')) segment.noPayCount += 1;
        if (line.kind === 'overhead') {
          segment.overheadMinor += value;
          continue;
        }
        if (line.basis === 'outside') {
          segment.outsideCostMinor += value;
          continue;
        }
        const basisSet = bases.get(id) ?? new Set<'pay' | 'old_rule'>();
        basisSet.add(oldRule ? 'old_rule' : 'pay');
        bases.set(id, basisSet);
        if (line.kind === 'pay_rounding') segment.payRoundingMinor += value;
        else if (line.kind === 'extra') segment.extrasMinor += value;
        else segment.payMinor += value;
        segment.workerCostMinor += value;
        continue;
      }
      if (EXPENSE_COST_KINDS.has(line.kind) && line.source.kind === 'expense') {
        if (line.basis === 'outside') continue;
        fxLines.push(costFxDetail(line, legalEntityId));
        const current = expenses.get(line.source.id);
        const amount = line.convertedMinor === null ? null : BigInt(line.convertedMinor);
        if (current) {
          current.amountMinor =
            current.amountMinor === null || amount === null ? null : current.amountMinor + amount;
          current.estimate ||= line.state === 'estimate';
          current.oldCostRule ||= oldRule;
          continue;
        }
        expenses.set(line.source.id, {
          expenseId: line.source.id,
          projectId,
          legalEntityId,
          currency: economics.currency,
          amountMinor: amount,
          kind: line.kind as AccountingPackExpenseCost['kind'],
          estimate: line.state === 'estimate',
          oldCostRule: oldRule,
        });
      }
    }
  }
  for (const segment of workers.values()) {
    segment.sourceTimeIds = [...(timeIds.get(segment.id) ?? [])].sort();
    const basisSet = bases.get(segment.id);
    segment.costBasis =
      basisSet && basisSet.size > 1 ? 'mixed' : basisSet?.has('old_rule') ? 'old_rule' : 'pay';
  }
  return { costModel: ACCOUNTING_PACK_COST_MODEL, workers, expenses, fxLines };
}

/** The evidence payload of one worker-cost source item (part of the immutable source cut). */
export function workerCostEvidence(segment: AccountingPackWorkerCost): Record<string, unknown> {
  return {
    costModel: ACCOUNTING_PACK_COST_MODEL,
    workerId: segment.workerId,
    projectId: segment.projectId,
    payMinor: segment.payMinor.toString(),
    payRoundingMinor: segment.payRoundingMinor.toString(),
    extrasMinor: segment.extrasMinor.toString(),
    costBasis: segment.costBasis,
    sourceTimeIds: segment.sourceTimeIds,
  };
}
