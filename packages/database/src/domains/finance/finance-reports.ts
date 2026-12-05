/**
 * R4 summary (tiles), breakdown (tabs) and lines (the calculation) over the economic lines of
 * every project a finance reader may see (plan 08 section 8). One source: every figure is a
 * sum of `EconomicLine`s, so for any `by` the breakdown total equals the tile, and the lines
 * add up to both. Totals are per project currency; currencies are never added together.
 */
import type { Principal } from '@ja/domain';
import {
  BREAKDOWN_BY,
  breakdownKey,
  emptyTotals,
  addLine,
  groupLines,
  marginBps,
  totalsJson,
  type BreakdownBy,
  type EconomicLine,
  type EconomicLineGroup,
  type EconomicTotals,
  type EconomicTotalsJson,
} from './economic-lines.ts';
import {
  EcbRates,
  FinanceAccessError,
  FinanceEngine,
  convertCost,
  type ProjectEconomics,
} from './finance-engine.ts';

export type FinancePeriodKey = 'this_month' | 'last_month' | 'this_year' | 'last_year' | 'custom';
export type FinancePeriod = { key: FinancePeriodKey; from: string; to: string };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/u;

export class FinanceInputError extends Error {}

/** Calendar windows in UTC days (same windows as Money). Custom: at most 366 days. */
export function financePeriod(
  key: string | null | undefined,
  today: string,
  from?: string | null,
  to?: string | null,
): FinancePeriod {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
  if (key === 'custom') {
    if (!from || !to || !ISO_DAY.test(from) || !ISO_DAY.test(to) || from > to)
      throw new FinanceInputError('Choose a valid period');
    const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
    if (!Number.isFinite(span) || span > 366) throw new FinanceInputError('Choose a period of one year or less');
    return { key: 'custom', from, to };
  }
  if (key === 'last_month') return { key, from: day(year, month - 1, 1), to: day(year, month, 0) };
  if (key === 'this_year') return { key, from: `${year}-01-01`, to: today };
  if (key === 'last_year') return { key, from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  return { key: 'this_month', from: day(year, month, 1), to: today };
}

export type FinanceFilters = Readonly<{
  projectId?: string | null;
  clientId?: string | null;
  workerId?: string | null;
  invoiceId?: string | null;
  month?: string | null;
}>;

/** Loads one project's economics (the portal passes a cached loader). */
export type ProjectEconomicsLoader = (
  projectId: string,
  from: string,
  to: string,
  principal: Principal,
) => ProjectEconomics;

export type FinanceSummaryCurrency = EconomicTotalsJson & {
  waitingApproval: { timeCount: number; expenseCount: number };
};
export type FinanceSummary = {
  period: FinancePeriod;
  basis: 'work_date';
  currencies: FinanceSummaryCurrency[];
};

function filtered(lines: readonly EconomicLine[], filters: FinanceFilters): EconomicLine[] {
  return lines.filter(
    (line) =>
      (!filters.workerId || line.workerId === filters.workerId) &&
      (!filters.invoiceId || line.invoiceId === filters.invoiceId) &&
      (!filters.month || line.date.startsWith(filters.month)),
  );
}

function load(
  engine: FinanceEngine,
  principal: Principal,
  period: FinancePeriod,
  filters: FinanceFilters,
  loader?: ProjectEconomicsLoader,
): ProjectEconomics[] {
  const projects = engine.projects(principal, {
    projectId: filters.projectId ?? undefined,
    clientId: filters.clientId ?? undefined,
  });
  const read: ProjectEconomicsLoader =
    loader ?? ((projectId, from, to, reader) => engine.projectEconomics(projectId, from, to, reader));
  return projects.map((project) => read(project.id, period.from, period.to, principal));
}

export function financeSummary(
  engine: FinanceEngine,
  principal: Principal,
  period: FinancePeriod,
  filters: FinanceFilters = {},
  loader?: ProjectEconomicsLoader,
): FinanceSummary {
  const totals = new Map<string, EconomicTotals & { waiting: { timeCount: number; expenseCount: number } }>();
  for (const project of load(engine, principal, period, filters, loader)) {
    const lines = filtered(project.lines, filters);
    let row = totals.get(project.currency);
    if (!row) {
      row = { ...emptyTotals(project.currency), waiting: { timeCount: 0, expenseCount: 0 } };
      totals.set(project.currency, row);
    }
    for (const line of lines) addLine(row, line);
    if (project.overheadOn) row.overheadOn = true;
    row.waiting.timeCount += project.waiting.timeCount;
    row.waiting.expenseCount += project.waiting.expenseCount;
  }
  return {
    period,
    basis: 'work_date',
    currencies: [...totals.values()]
      .filter(
        (row) =>
          row.incomeMinor !== 0n ||
          row.costMinor !== 0n ||
          row.outsideCostMinor !== 0n ||
          row.unconverted.size > 0 ||
          row.waiting.timeCount + row.waiting.expenseCount > 0,
      )
      .sort((a, b) => a.currency.localeCompare(b.currency))
      .map((row) => ({ ...totalsJson(row), waitingApproval: row.waiting })),
  };
}

export type FinanceBreakdownRow = {
  key: string;
  label: string | null;
  sublabel: string | null;
  incomeMinor: string | null;
  costMinor: string;
  profitMinor: string | null;
  marginBps: string | null;
  state: 'frozen' | 'final' | 'estimate';
  flags: string[];
  excludedFromProfit?: true;
  fixed: boolean;
  invoiceState?: string;
};

export type FinanceBreakdown = {
  by: BreakdownBy;
  currency: string;
  period: FinancePeriod;
  rows: FinanceBreakdownRow[];
  total: EconomicTotalsJson;
  nextCursor: string | null;
};

const FIXED_ORDER = ['not_invoiced', 'not_billable', 'no_worker', 'invoiced_outside', 'outside'];

export function financeBreakdown(
  engine: FinanceEngine,
  principal: Principal,
  input: Readonly<{
    by: string;
    currency: string;
    period: FinancePeriod;
    filters?: FinanceFilters;
    cursor?: string | null;
    limit?: number;
    loader?: ProjectEconomicsLoader;
  }>,
): FinanceBreakdown {
  if (!BREAKDOWN_BY.includes(input.by as BreakdownBy)) throw new FinanceInputError('Unknown breakdown');
  const by = input.by as BreakdownBy;
  const filters = input.filters ?? {};
  const projects = load(engine, principal, input.period, filters, input.loader).filter(
    (project) => project.currency === input.currency,
  );
  const issued = new Set<string>();
  const labels = new Map<string, { label: string | null; sublabel: string | null; invoiceState?: string }>();
  const groups = new Map<string, { totals: EconomicTotals; flags: Set<string> }>();
  const total = emptyTotals(input.currency);
  for (const project of projects) {
    for (const [id, invoice] of project.invoices) {
      if (invoice.issued) issued.add(id);
      labels.set(id, { label: invoice.number, sublabel: project.clientName, invoiceState: invoice.state });
    }
    labels.set(project.projectId, {
      label: `${project.projectNumber} ${project.projectName}`.trim(),
      sublabel: project.clientName,
    });
    labels.set(project.clientId, { label: project.clientName, sublabel: null });
    if (project.overheadOn) total.overheadOn = true;
    for (const line of filtered(project.lines, filters)) {
      addLine(total, line);
      const key = breakdownKey(line, by, issued);
      let group = groups.get(key);
      if (!group) {
        group = { totals: emptyTotals(input.currency), flags: new Set() };
        groups.set(key, group);
      }
      addLine(group.totals, line);
      for (const flag of line.flags) group.flags.add(flag);
      if (by === 'worker' && line.workerId && !labels.has(line.workerId))
        labels.set(line.workerId, { label: line.workerName, sublabel: null });
    }
  }
  const rows: FinanceBreakdownRow[] = [];
  for (const [key, group] of groups) {
    const fixed = FIXED_ORDER.includes(key);
    const totals = group.totals;
    const outside = key === 'outside';
    const income = totals.incomeMinor;
    const cost = outside ? totals.outsideCostMinor : totals.costMinor;
    if (!outside && income === 0n && cost === 0n && totals.unconverted.size === 0) continue;
    const profit = income - cost;
    const margin = marginBps(profit, income);
    const meta = labels.get(key);
    rows.push({
      key,
      label: fixed ? null : (meta?.label ?? (by === 'month' ? key : null)),
      sublabel: fixed ? null : (meta?.sublabel ?? null),
      incomeMinor: outside ? null : income.toString(),
      costMinor: cost.toString(),
      profitMinor: outside ? null : profit.toString(),
      marginBps: outside || margin === null ? null : margin.toString(),
      state: totals.estimate ? 'estimate' : by === 'invoice' && issued.has(key) ? 'frozen' : 'final',
      flags: [...group.flags].sort(),
      ...(outside ? { excludedFromProfit: true as const } : {}),
      fixed,
      ...(meta?.invoiceState ? { invoiceState: meta.invoiceState } : {}),
    });
  }
  rows.sort((a, b) => {
    if (a.fixed !== b.fixed) return a.fixed ? 1 : -1;
    if (a.fixed) return FIXED_ORDER.indexOf(a.key) - FIXED_ORDER.indexOf(b.key);
    if (by === 'month') return b.key.localeCompare(a.key);
    const diff = BigInt(b.incomeMinor ?? '0') - BigInt(a.incomeMinor ?? '0');
    if (diff !== 0n) return diff > 0n ? 1 : -1;
    return String(a.label ?? '').localeCompare(String(b.label ?? ''));
  });
  const limit = Math.min(Math.max(1, input.limit ?? 25), 100);
  const offset = cursorOffset(input.cursor);
  const page = rows.slice(offset, offset + limit);
  return {
    by,
    currency: input.currency,
    period: input.period,
    rows: page,
    total: totalsJson(total),
    nextCursor: offset + limit < rows.length ? String(offset + limit) : null,
  };
}

function cursorOffset(cursor: string | null | undefined): number {
  if (!cursor) return 0;
  if (!/^\d{1,6}$/u.test(cursor)) throw new FinanceInputError('Invalid cursor');
  return Number(cursor);
}

export type FinanceLinesResult =
  | { grouped: false; currency: string; lines: EconomicLine[]; total: EconomicTotalsJson; nextCursor: string | null }
  | { grouped: true; currency: string; groups: EconomicLineGroup[]; total: EconomicTotalsJson; nextCursor: string | null };

/**
 * The calculation. A lines request is always bounded: one project, one invoice or one
 * worker (or the breakdown row key), one period, one page.
 */
export function financeLines(
  engine: FinanceEngine,
  principal: Principal,
  input: Readonly<{
    currency: string;
    period: FinancePeriod;
    filters?: FinanceFilters;
    by?: string | null;
    rowKey?: string | null;
    side?: string | null;
    kind?: string | null;
    group?: boolean;
    groupKey?: string | null;
    cursor?: string | null;
    limit?: number;
    loader?: ProjectEconomicsLoader;
  }>,
): FinanceLinesResult {
  const filters = input.filters ?? {};
  if (!filters.projectId && !filters.invoiceId && !filters.workerId && !filters.clientId && !input.rowKey)
    throw new FinanceInputError('Choose a project, an invoice, a worker or a row');
  if (input.by && !BREAKDOWN_BY.includes(input.by as BreakdownBy)) throw new FinanceInputError('Unknown breakdown');
  const projects = load(engine, principal, input.period, filters, input.loader).filter(
    (project) => project.currency === input.currency,
  );
  const issued = new Set<string>();
  for (const project of projects) for (const [id, invoice] of project.invoices) if (invoice.issued) issued.add(id);
  const lines = projects
    .flatMap((project) => filtered(project.lines, filters))
    .filter(
      (line) =>
        (!input.rowKey || !input.by || breakdownKey(line, input.by as BreakdownBy, issued) === input.rowKey) &&
        (!input.side || line.side === input.side) &&
        (!input.kind || line.kind === input.kind),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const total = emptyTotals(input.currency);
  for (const line of lines) addLine(total, line);
  const limit = Math.min(Math.max(1, input.limit ?? 50), 50);
  const offset = cursorOffset(input.cursor);
  if (input.group && !input.groupKey) {
    const groups = groupLines(lines).sort(
      (a, b) =>
        (a.side === b.side ? 0 : a.side === 'income' ? -1 : 1) ||
        a.kind.localeCompare(b.kind) ||
        String(a.workerName ?? '').localeCompare(String(b.workerName ?? '')),
    );
    return {
      grouped: true,
      currency: input.currency,
      groups: groups.slice(offset, offset + limit),
      total: totalsJson(total),
      nextCursor: offset + limit < groups.length ? String(offset + limit) : null,
    };
  }
  const selected = input.groupKey
    ? lines.filter((line) => groupLines([line])[0]!.key === input.groupKey)
    : lines;
  return {
    grouped: false,
    currency: input.currency,
    lines: selected.slice(offset, offset + limit),
    total: totalsJson(total),
    nextCursor: offset + limit < selected.length ? String(offset + limit) : null,
  };
}

/**
 * "Show everything in {currency} at today's rate" (plan 08 4.3): each per-currency total of
 * the summary converted with the latest ECB rate on or before `today`. Display only: always
 * an estimate, never stored, never mixed into the per-currency figures. Income and cost are
 * converted once each (one half-up rounding per converted total); profit is their
 * difference. A currency without a rate is listed in `missing` and left out of the totals.
 */
export type FinanceOneCurrencyView = {
  currency: string;
  today: string;
  incomeMinor: string;
  costMinor: string;
  profitMinor: string;
  marginBps: string | null;
  estimate: true;
  rates: Array<{ currency: string; rate: string; rateDate: string }>;
  missing: string[];
};

export function financeOneCurrency(
  rates: EcbRates,
  summary: Pick<FinanceSummary, 'currencies'>,
  target: string,
  today: string,
): FinanceOneCurrencyView {
  if (!/^[A-Z]{3}$/u.test(target)) throw new FinanceInputError('Choose a currency');
  let income = 0n;
  let cost = 0n;
  const used: FinanceOneCurrencyView['rates'] = [];
  const missing: string[] = [];
  for (const row of summary.currencies) {
    const convertedIncome = convertCost(rates, BigInt(row.incomeMinor), row.currency, target, today);
    const convertedCost = convertCost(rates, BigInt(row.costMinor), row.currency, target, today);
    if (convertedIncome.convertedMinor === null || convertedCost.convertedMinor === null) {
      missing.push(row.currency);
      continue;
    }
    income += BigInt(convertedIncome.convertedMinor);
    cost += BigInt(convertedCost.convertedMinor);
    if (convertedIncome.rate && convertedIncome.rateDate)
      used.push({ currency: row.currency, rate: convertedIncome.rate, rateDate: convertedIncome.rateDate });
  }
  const profit = income - cost;
  const margin = marginBps(profit, income);
  return {
    currency: target,
    today,
    incomeMinor: income.toString(),
    costMinor: cost.toString(),
    profitMinor: profit.toString(),
    marginBps: margin === null ? null : margin.toString(),
    estimate: true,
    rates: used,
    missing,
  };
}

export { FinanceAccessError };
