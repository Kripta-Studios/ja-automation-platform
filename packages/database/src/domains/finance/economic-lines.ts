/**
 * R4 finance engine: one list of economic lines per project and period (plan 08, section 4).
 *
 * Income = what the client is invoiced for the work, without tax. Cost = everything paid or
 * refunded to workers, plus what the company paid itself, plus supplier bills (answer 18).
 * Profit = income - cost in the project currency. Margin = profit x 10000 / income (bps,
 * one half-up rounding), empty when income is 0.
 *
 * This module holds the types and the pure arithmetic only: no SQL. Every total on every
 * finance screen is a sum over these lines; two currencies are never added (a cost line in
 * another currency enters a total only through `convertedMinor`, converted once per line).
 */
import { divideRounded } from '@ja/money';

export type EconomicSourceKind =
  | 'time'
  | 'expense'
  | 'extra'
  | 'milestone'
  | 'adjustment'
  | 'supplier_bill'
  | 'invoice';

export type EconomicLineKind =
  | 'hours'
  | 'overtime'
  | 'double_time'
  | 'travel'
  | 'hours_rounding'
  | 'pay_rounding'
  | 'extra'
  | 'expense_recharge'
  | 'expense_refund'
  | 'company_expense'
  | 'supplier_bill'
  | 'minimum_top_up'
  | 'milestone'
  | 'adjustment'
  | 'credit_note'
  | 'overhead';

export type EconomicExtraKind = 'per_diem' | 'meals' | 'safety' | 'hotel' | 'travel' | 'other';
export type EconomicLineState = 'frozen' | 'final' | 'estimate' | 'unconverted';
export type EconomicLineBasis = 'invoiced' | 'not_invoiced' | 'not_billable' | 'outside';
export type EconomicRateSource = 'same' | 'ECB' | 'confirmed' | 'manual';
export type EconomicLineFlag =
  | 'unclassified'
  | 'to_decide'
  | 'conversion_not_confirmed'
  | 'old_cost_rule'
  | 'claim_replaced'
  | 'no_pay_set'
  /**
   * Open point 26: work or an expense invoiced outside the system whose outside amount was
   * typed. Its income line (the typed amount) and its cost lines count in Profit.
   */
  | 'invoiced_outside';

export type EconomicLine = Readonly<{
  /** Stable: `${source.kind}:${source.id}:${side}:${kind}:${n}`. */
  id: string;
  projectId: string;
  clientId: string;
  workerId: string | null;
  workerName: string | null;
  /** Live invoice holding the source (issued: income frozen; draft: priced, not invoiced yet). */
  invoiceId: string | null;
  /** Work date or expense date (ISO day). */
  date: string;
  source: Readonly<{ kind: EconomicSourceKind; id: string; version: number }>;
  side: 'income' | 'cost';
  kind: EconomicLineKind;
  extraKind?: EconomicExtraKind;
  name: string | null;
  /** Integer: minutes, days, months or units. */
  quantity: string;
  unit: 'minute' | 'day' | 'month' | 'unit';
  /** Price per hour / day / unit in `currency`. */
  unitMinor: string | null;
  /** Exact, in `currency`. */
  amountMinor: string;
  /** Income: the project currency. Cost: the currency really paid. */
  currency: string;
  /** In the project currency; equal to amountMinor for the same currency; null = no rate. */
  convertedMinor: string | null;
  convertedCurrency: string;
  /** 1 `currency` = rate project currency (decimal text). Null: same currency or no rate. */
  rate: string | null;
  rateDate: string | null;
  rateSource: EconomicRateSource | null;
  /** Recorded provider of a confirmed conversion, when available. */
  confirmedRateSource?: 'ECB' | 'manual';
  state: EconomicLineState;
  basis: EconomicLineBasis;
  termSource: 'invoice' | 'person' | 'project' | 'default' | null;
  flags: readonly EconomicLineFlag[];
}>;

/**
 * Snapshot kinds of `finance_internal_cost_snapshot` (source_kind has no CHECK: this list is
 * the contract, guarded by a test). `time` / `expense` are the kinds of migration 0020, still
 * written as mirror rows so the previous build reads a complete hours + expenses cost.
 */
export const FINANCE_COST_SNAPSHOT_KINDS = Object.freeze([
  'time',
  'expense',
  'pay',
  'pay_rounding',
  'extra_worker',
  'refund',
  'company_expense',
  'supplier_bill',
  'overhead',
] as const);
export type FinanceCostSnapshotKind = (typeof FINANCE_COST_SNAPSHOT_KINDS)[number];
/** The R4 kinds: summed per invoice at its highest cost revision (plan 6.4). */
export const R4_COST_SNAPSHOT_KINDS: readonly FinanceCostSnapshotKind[] = Object.freeze(
  FINANCE_COST_SNAPSHOT_KINDS.filter((kind) => kind !== 'time' && kind !== 'expense'),
);

/** Cost line kind -> snapshot kind written at issue. */
export function snapshotKindOf(line: Pick<EconomicLine, 'kind' | 'side'>): FinanceCostSnapshotKind | null {
  if (line.side !== 'cost') return null;
  switch (line.kind) {
    case 'hours':
    case 'overtime':
    case 'double_time':
    case 'travel':
      return 'pay';
    case 'pay_rounding':
      return 'pay_rounding';
    case 'extra':
      return 'extra_worker';
    case 'expense_refund':
      return 'refund';
    case 'company_expense':
      return 'company_expense';
    case 'supplier_bill':
      return 'supplier_bill';
    case 'overhead':
      return 'overhead';
    default:
      return null;
  }
}

export const PAY_KINDS: ReadonlySet<EconomicLineKind> = new Set([
  'hours',
  'overtime',
  'double_time',
  'travel',
  'pay_rounding',
]);
export const EXPENSE_COST_KINDS: ReadonlySet<EconomicLineKind> = new Set([
  'expense_refund',
  'company_expense',
  'supplier_bill',
]);

/** Margin in basis points, one half-up rounding; null when income is 0 (never 0 bps). */
export function marginBps(profit: bigint, income: bigint): bigint | null {
  if (income === 0n) return null;
  if (income < 0n) return -divideRounded(profit * 10_000n, -income);
  return divideRounded(profit * 10_000n, income);
}

/** Amount of a line inside a total in the project currency, or null when it is left out. */
export function lineValue(line: EconomicLine): bigint | null {
  return line.convertedMinor === null ? null : BigInt(line.convertedMinor);
}

export type EconomicTotals = {
  currency: string;
  incomeMinor: bigint;
  invoicedIncomeMinor: bigint;
  notInvoicedIncomeMinor: bigint;
  costMinor: bigint;
  payCostMinor: bigint;
  extrasCostMinor: bigint;
  expenseCostMinor: bigint;
  overheadMinor: bigint;
  overheadOn: boolean;
  estimate: boolean;
  toDecideCount: number;
  toDecideCostMinor: bigint;
  outsideCostMinor: bigint;
  outsideMinutes: number;
  /** Income typed as invoiced outside (already inside incomeMinor / invoicedIncomeMinor). */
  outsideIncomeMinor: bigint;
  unconverted: Map<string, bigint>;
  oldCostRule: boolean;
  noPayCount: number;
};

export function emptyTotals(currency: string): EconomicTotals {
  return {
    currency,
    incomeMinor: 0n,
    invoicedIncomeMinor: 0n,
    notInvoicedIncomeMinor: 0n,
    costMinor: 0n,
    payCostMinor: 0n,
    extrasCostMinor: 0n,
    expenseCostMinor: 0n,
    overheadMinor: 0n,
    overheadOn: false,
    estimate: false,
    toDecideCount: 0,
    toDecideCostMinor: 0n,
    outsideCostMinor: 0n,
    outsideMinutes: 0,
    outsideIncomeMinor: 0n,
    unconverted: new Map(),
    oldCostRule: false,
    noPayCount: 0,
  };
}

/**
 * Adds one line to a total. Rules (plan 3.3, 4.3):
 * - "outside" lines (hours invoiced outside the system) are shown apart, never in profit;
 * - overhead is its own figure ("Profit after overhead"), never inside cost;
 * - a line without a rate is counted in "No exchange rate" with its original amount.
 */
export function addLine(totals: EconomicTotals, line: EconomicLine): void {
  if (line.state === 'unconverted' || line.convertedMinor === null) {
    totals.unconverted.set(
      line.currency,
      (totals.unconverted.get(line.currency) ?? 0n) + BigInt(line.amountMinor),
    );
    return;
  }
  const value = BigInt(line.convertedMinor);
  if (line.state === 'estimate') totals.estimate = true;
  if (line.flags.includes('old_cost_rule')) totals.oldCostRule = true;
  if (line.flags.includes('no_pay_set')) totals.noPayCount += 1;
  if (line.basis === 'outside') {
    if (line.side === 'cost' && line.kind !== 'overhead') {
      totals.outsideCostMinor += value;
      if (line.unit === 'minute' && line.kind !== 'pay_rounding')
        totals.outsideMinutes += Number(line.quantity);
    }
    return;
  }
  if (line.side === 'income') {
    totals.incomeMinor += value;
    if (line.flags.includes('invoiced_outside')) totals.outsideIncomeMinor += value;
    if (line.basis === 'invoiced') totals.invoicedIncomeMinor += value;
    else totals.notInvoicedIncomeMinor += value;
    return;
  }
  if (line.kind === 'overhead') {
    totals.overheadOn = true;
    totals.overheadMinor += value;
    return;
  }
  totals.costMinor += value;
  if (PAY_KINDS.has(line.kind)) totals.payCostMinor += value;
  else if (line.kind === 'extra') totals.extrasCostMinor += value;
  else totals.expenseCostMinor += value;
  if (line.flags.includes('to_decide')) {
    totals.toDecideCount += 1;
    totals.toDecideCostMinor += value;
  }
}

export function totalsOf(lines: readonly EconomicLine[], currency: string): EconomicTotals {
  const totals = emptyTotals(currency);
  for (const line of lines) if (line.convertedCurrency === currency) addLine(totals, line);
  return totals;
}

export type EconomicTotalsJson = {
  currency: string;
  incomeMinor: string;
  invoicedIncomeMinor: string;
  notInvoicedIncomeMinor: string;
  costMinor: string;
  payCostMinor: string;
  extrasCostMinor: string;
  expenseCostMinor: string;
  profitMinor: string;
  marginBps: string | null;
  overheadMinor: string | null;
  profitAfterOverheadMinor: string | null;
  estimate: boolean;
  oldCostRule: boolean;
  noPayCount: number;
  toDecide: { count: number; costMinor: string };
  unconverted: Array<{ currency: string; amountMinor: string }>;
  /** `incomeMinor`: income typed as invoiced outside, already counted in income. */
  outside: { costMinor: string; minutes: number; incomeMinor: string };
};

export function totalsJson(totals: EconomicTotals): EconomicTotalsJson {
  const profit = totals.incomeMinor - totals.costMinor;
  const margin = marginBps(profit, totals.incomeMinor);
  return {
    currency: totals.currency,
    incomeMinor: totals.incomeMinor.toString(),
    invoicedIncomeMinor: totals.invoicedIncomeMinor.toString(),
    notInvoicedIncomeMinor: totals.notInvoicedIncomeMinor.toString(),
    costMinor: totals.costMinor.toString(),
    payCostMinor: totals.payCostMinor.toString(),
    extrasCostMinor: totals.extrasCostMinor.toString(),
    expenseCostMinor: totals.expenseCostMinor.toString(),
    profitMinor: profit.toString(),
    marginBps: margin === null ? null : margin.toString(),
    overheadMinor: totals.overheadOn ? totals.overheadMinor.toString() : null,
    profitAfterOverheadMinor: totals.overheadOn ? (profit - totals.overheadMinor).toString() : null,
    estimate: totals.estimate,
    oldCostRule: totals.oldCostRule,
    noPayCount: totals.noPayCount,
    toDecide: { count: totals.toDecideCount, costMinor: totals.toDecideCostMinor.toString() },
    unconverted: [...totals.unconverted.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, amount]) => ({ currency, amountMinor: amount.toString() })),
    outside: {
      costMinor: totals.outsideCostMinor.toString(),
      minutes: totals.outsideMinutes,
      incomeMinor: totals.outsideIncomeMinor.toString(),
    },
  };
}

export type BreakdownBy = 'project' | 'client' | 'month' | 'invoice' | 'worker';
export const BREAKDOWN_BY: readonly BreakdownBy[] = ['project', 'client', 'month', 'invoice', 'worker'];

/** Fixed rows at the end of a breakdown (plan 10.1). */
export type BreakdownFixedKey =
  | 'not_invoiced'
  | 'not_billable'
  | 'invoiced_outside'
  | 'outside'
  | 'no_worker';

/**
 * Row key of a line for one breakdown tab. By invoice: an issued invoice is its own row;
 * everything else falls in the fixed rows. By worker: lines without a person (milestones,
 * adjustments, supplier bills) go to "no_worker".
 */
export function breakdownKey(
  line: EconomicLine,
  by: BreakdownBy,
  issuedInvoices: ReadonlySet<string>,
): string {
  if (line.basis === 'outside') return 'outside';
  switch (by) {
    case 'project':
      return line.projectId;
    case 'client':
      return line.clientId;
    case 'month':
      return line.date.slice(0, 7);
    case 'worker':
      return line.workerId ?? 'no_worker';
    case 'invoice':
      if (line.invoiceId && issuedInvoices.has(line.invoiceId)) return line.invoiceId;
      // Open point 26: invoiced outside with the amount typed (in profit): its own row.
      if (line.flags.includes('invoiced_outside')) return 'invoiced_outside';
      return line.basis === 'not_billable' ? 'not_billable' : 'not_invoiced';
  }
}

export const FIXED_ROW_KEYS: ReadonlySet<string> = new Set([
  'not_invoiced',
  'not_billable',
  'invoiced_outside',
  'outside',
  'no_worker',
]);

/**
 * Folds lines of the same worker, side, kind, item, unit price, currency and rate source into
 * one row ("63 h x 30.00 EUR = 1,890.00 EUR") that opens into its days.
 */
export type EconomicLineGroup = {
  key: string;
  side: 'income' | 'cost';
  kind: EconomicLineKind;
  extraKind: EconomicExtraKind | null;
  name: string | null;
  workerId: string | null;
  workerName: string | null;
  unit: EconomicLine['unit'];
  unitMinor: string | null;
  currency: string;
  convertedCurrency: string;
  quantity: string;
  amountMinor: string;
  convertedMinor: string | null;
  rateSource: EconomicRateSource | null;
  state: EconomicLineState;
  basis: EconomicLineBasis;
  flags: EconomicLineFlag[];
  lineCount: number;
  firstDate: string;
  lastDate: string;
  /** One rate note per converted line group: the rates used (first and last day). */
  rates: Array<{ rate: string; rateDate: string | null }>;
};

export function groupKeyOf(line: EconomicLine): string {
  return JSON.stringify([
    line.side,
    line.kind,
    line.extraKind ?? null,
    line.kind === 'expense_refund' || line.kind === 'company_expense' ? line.source.id : line.name,
    line.workerId,
    line.unit,
    line.unitMinor,
    line.currency,
    line.rateSource,
    line.basis,
    // Appended only when set, so the keys of every other group stay as they were.
    ...(line.flags.includes('invoiced_outside') ? ['invoiced_outside'] : []),
  ]);
}

export function groupLines(lines: readonly EconomicLine[]): EconomicLineGroup[] {
  const groups = new Map<string, EconomicLineGroup & { converted: bigint | null }>();
  for (const line of lines) {
    const key = groupKeyOf(line);
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        side: line.side,
        kind: line.kind,
        extraKind: line.extraKind ?? null,
        name: line.name,
        workerId: line.workerId,
        workerName: line.workerName,
        unit: line.unit,
        unitMinor: line.unitMinor,
        currency: line.currency,
        convertedCurrency: line.convertedCurrency,
        quantity: '0',
        amountMinor: '0',
        convertedMinor: '0',
        converted: 0n,
        rateSource: line.rateSource,
        state: line.state,
        basis: line.basis,
        flags: [],
        lineCount: 0,
        firstDate: line.date,
        lastDate: line.date,
        rates: [],
      };
      groups.set(key, group);
    }
    group.quantity = (BigInt(group.quantity) + BigInt(line.quantity)).toString();
    group.amountMinor = (BigInt(group.amountMinor) + BigInt(line.amountMinor)).toString();
    group.converted =
      group.converted === null || line.convertedMinor === null
        ? null
        : group.converted + BigInt(line.convertedMinor);
    group.lineCount += 1;
    if (line.date < group.firstDate) group.firstDate = line.date;
    if (line.date > group.lastDate) group.lastDate = line.date;
    group.state = worseState(group.state, line.state);
    for (const flag of line.flags) if (!group.flags.includes(flag)) group.flags.push(flag);
    if (line.rate && !group.rates.some((item) => item.rate === line.rate && item.rateDate === line.rateDate))
      group.rates.push({ rate: line.rate, rateDate: line.rateDate });
  }
  return [...groups.values()].map(({ converted, ...group }) => ({
    ...group,
    convertedMinor: converted === null ? null : converted.toString(),
  }));
}

const STATE_ORDER: readonly EconomicLineState[] = ['frozen', 'final', 'estimate', 'unconverted'];
export function worseState(a: EconomicLineState, b: EconomicLineState): EconomicLineState {
  return STATE_ORDER.indexOf(a) >= STATE_ORDER.indexOf(b) ? a : b;
}

/** Plain JSON copy of a line (already strings), kept as a function for the API boundary. */
export function lineJson(line: EconomicLine): EconomicLine {
  return line;
}
