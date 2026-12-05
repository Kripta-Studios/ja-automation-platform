import type { V3Repository } from '@ja/database';
import type { Principal } from '@ja/domain';
import type { MoneyOverview, MoneyPeriodKey } from '../portal/money-overview-types';
import { normalizeSelectSearch } from '../portal/searchable-selects';
import { splitUnbilledSources } from '../portal/home-inbox';
import { withNetOutstanding } from './invoice-balance';

const big = (value: unknown): bigint => {
  const text = String(value ?? '0');
  return /^-?\d+$/u.test(text) ? BigInt(text) : 0n;
};
const day = (value: unknown): string => String(value ?? '').slice(0, 10);

/**
 * Detailed analysis lists every project with its summary numbers only. The per-project
 * source arrays (time/expense economics, unbilled sources) are dropped here: they made
 * the page several megabytes and are shown for the selected project from `finance`.
 */
export function slimFinancePortfolio<T extends { projects: Array<Record<string, unknown>> }>(
  portfolio: T,
): T {
  return {
    ...portfolio,
    projects: portfolio.projects.map((row) =>
      Object.fromEntries(
        Object.entries(row).filter(([, value]) => value === null || typeof value !== 'object'),
      ),
    ),
  };
}

/** Calendar windows in UTC dates, matching the rest of finance (dates are ISO days). */
export function moneyPeriod(
  requested: string | null | undefined,
  today: string,
): { key: MoneyPeriodKey; from: string; to: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const iso = (y: number, m: number, d: number) =>
    new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
  if (requested === 'last_month')
    return { key: 'last_month', from: iso(year, month - 1, 1), to: iso(year, month, 0) };
  if (requested === 'this_year') return { key: 'this_year', from: `${year}-01-01`, to: today };
  if (requested === 'last_year')
    return { key: 'last_year', from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  return { key: 'this_month', from: iso(year, month, 1), to: today };
}

/**
 * Owner money summary for a period. Every amount is an exact integer string in
 * minor units, grouped by currency; currencies are never combined.
 *
 * - invoiced: issued invoice totals (incl. tax) with an issue date in the period, voids excluded
 * - collected: customer payments received in the period minus reversals effective in the period
 * - outstanding / overdue: open balances right now (not period-bound)
 * - costs: labor cost + approved expense cost of work dated in the period
 * - workValue / margin: billable value of approved work in the period, minus its costs
 */
export function buildMoneyOverview(
  v3: V3Repository,
  principal: Principal,
  requestedPeriod: string | null | undefined,
  options: Readonly<{
    includeArchived: boolean;
    today?: string;
    search?: string;
    limit?: number;
    periodProjects?: (period: { from: string; to: string }) => Array<Record<string, unknown>> | undefined;
    /**
     * Invoice holding each approved source (see invoice-source-holders.ts). When given,
     * "Ready to invoice" uses the Home definition: work on an unissued draft is not
     * ready again and is reported apart as "in a draft".
     */
    holders?: ReadonlyMap<string, string>;
    /** Approved expenses without an invoice amount yet, per project (approved-expenses-waiting.ts). */
    expensesWaiting?: ReadonlyMap<
      string,
      { count: number; totals: ReadonlyMap<string, bigint>; counts: ReadonlyMap<string, number> }
    >;
  }>,
): MoneyOverview {
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const period = moneyPeriod(requestedPeriod, today);
  // Net of credit notes (T12): one open-balance rule for Money, projects, clients and payments.
  const ledger = withNetOutstanding(v3.masterLedger(principal));
  const periodProjects = options.periodProjects?.(period) ?? v3.financePortfolio(principal, period.from, period.to, {
    includeArchived: options.includeArchived,
  }).projects;
  const allTime = v3.financePortfolio(principal, undefined, undefined, {
    includeArchived: options.includeArchived,
    unbilledOnly: true,
  });

  type Totals = {
    invoiced: bigint;
    /** Credit notes issued in the period (negative totals, already inside `invoiced`). */
    credited: bigint;
    /** Approved minutes still waiting for a client billing decision (no revenue yet). */
    billingDecisionMinutes: number;
    collected: bigint;
    outstanding: bigint;
    overdue: bigint;
    overdueCount: number;
    openCount: number;
    laborCost: bigint;
    expenseCost: bigint;
    workValue: bigint;
    readyToInvoice: bigint;
    inDraft: bigint;
    expensesWaitingCount: number;
    expensesWaiting: bigint;
  };
  const totals = new Map<string, Totals>();
  const totalsFor = (currency: string): Totals => {
    let row = totals.get(currency);
    if (!row) {
      row = {
        invoiced: 0n,
        credited: 0n,
        billingDecisionMinutes: 0,
        collected: 0n,
        outstanding: 0n,
        overdue: 0n,
        overdueCount: 0,
        openCount: 0,
        laborCost: 0n,
        expenseCost: 0n,
        workValue: 0n,
        readyToInvoice: 0n,
        inDraft: 0n,
        expensesWaitingCount: 0,
        expensesWaiting: 0n,
      };
      totals.set(currency, row);
    }
    return row;
  };
  const inPeriod = (value: unknown) => {
    const date = day(value);
    return date.length === 10 && date >= period.from && date <= period.to;
  };

  const projectOpen = new Map<string, { outstanding: bigint; overdue: bigint }>();
  const projectInvoiced = new Map<string, bigint>();
  for (const invoice of ledger) {
    const currency = String(invoice.currency);
    const state = String(invoice.billingStatus ?? '');
    const row = totalsFor(currency);
    const projectId = String(invoice.projectId);
    if (state !== 'void' && inPeriod(invoice.issueDate)) {
      row.invoiced += big(invoice.totalMinor);
      if (big(invoice.totalMinor) < 0n) row.credited += big(invoice.totalMinor);
      projectInvoiced.set(
        projectId,
        (projectInvoiced.get(projectId) ?? 0n) + big(invoice.totalMinor),
      );
    }
    for (const payment of invoice.payments as Array<Record<string, unknown>>)
      if (inPeriod(payment.received_at)) row.collected += big(payment.grossAmountMinor);
    for (const reversal of invoice.paymentReversals as Array<Record<string, unknown>>)
      if (inPeriod(reversal.effectiveAt)) row.collected -= big(reversal.amountMinor);
    const outstanding = big(invoice.outstandingMinor);
    if (state !== 'void' && outstanding > 0n) {
      row.outstanding += outstanding;
      row.openCount += 1;
      const open = projectOpen.get(projectId) ?? { outstanding: 0n, overdue: 0n };
      open.outstanding += outstanding;
      const due = day(invoice.dueDate);
      if (due && due < today) {
        row.overdue += outstanding;
        row.overdueCount += 1;
        open.overdue += outstanding;
      }
      projectOpen.set(projectId, open);
    }
  }

  const unbilledByProject = new Map<string, bigint>();
  const draftByProject = new Map<string, bigint>();
  for (const project of allTime.projects) {
    let unbilled = big(project.approvedUnbilledWipMinor);
    let draft = 0n;
    if (options.holders) {
      const split = splitUnbilledSources(
        (project.approvedUnbilledSources as Array<Record<string, unknown>> | undefined) ?? [],
        options.holders,
      );
      unbilled = big(split.readyMinor);
      draft = big(split.draftMinor);
    }
    unbilledByProject.set(String(project.projectId), unbilled);
    draftByProject.set(String(project.projectId), draft);
    const row = totalsFor(String(project.currency));
    row.readyToInvoice += unbilled;
    row.inDraft += draft;
    // Only projects the viewer's portfolio lists (authorization stays with financePortfolio).
    const waiting = options.expensesWaiting?.get(String(project.projectId));
    for (const [currency, minor] of waiting?.totals ?? []) {
      const target = totalsFor(currency);
      target.expensesWaiting += minor;
      target.expensesWaitingCount += waiting?.counts.get(currency) ?? 0;
    }
  }

  const projects: MoneyOverview['projects'] = [];
  for (const project of periodProjects) {
    const currency = String(project.currency);
    const projectId = String(project.projectId);
    const labor = big(project.directLaborCostMinor);
    const expense = big(project.expenseCostMinor);
    const workValue = big(project.revenueCandidateMinor);
    const row = totalsFor(currency);
    row.laborCost += labor;
    row.expenseCost += expense;
    row.workValue += workValue;
    const billingDecisionMinutes = Number(project.billingDecisionMinutes ?? 0);
    row.billingDecisionMinutes += billingDecisionMinutes;
    const cost = labor + expense;
    const open = projectOpen.get(projectId) ?? { outstanding: 0n, overdue: 0n };
    const unbilled = unbilledByProject.get(projectId) ?? 0n;
    const inDraft = draftByProject.get(projectId) ?? 0n;
    const invoiced = projectInvoiced.get(projectId) ?? 0n;
    const waiting = options.expensesWaiting?.get(projectId);
    const expensesWaiting = {
      count: waiting?.count ?? 0,
      totals: [...(waiting?.totals ?? [])]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, minor]) => ({ currency: code, minor: minor.toString() })),
    };
    projects.push({
      projectId,
      projectNumber: String(project.projectNumber ?? ''),
      projectName: String(project.projectName ?? ''),
      clientName: String(project.clientName ?? ''),
      currency,
      invoicedMinor: invoiced.toString(),
      workValueMinor: workValue.toString(),
      costMinor: cost.toString(),
      marginMinor: (workValue - cost).toString(),
      marginBps: workValue === 0n ? null : (((workValue - cost) * 10_000n) / workValue).toString(),
      billingDecisionMinutes,
      readyToInvoiceMinor: unbilled.toString(),
      inDraftMinor: inDraft.toString(),
      outstandingMinor: open.outstanding.toString(),
      overdueMinor: open.overdue.toString(),
      expensesWaiting,
      missingRates: Number(project.missingRateCount ?? 0),
      hasActivity:
        workValue !== 0n ||
        cost !== 0n ||
        invoiced !== 0n ||
        unbilled !== 0n ||
        inDraft !== 0n ||
        expensesWaiting.count > 0 ||
        open.outstanding !== 0n,
    });
  }
  // Projects that need the owner first: money waiting (ready to invoice + unpaid), then
  // the period's work value. Amounts are only compared, never added across currencies.
  const waiting = (row: MoneyOverview['projects'][number]) =>
    big(row.readyToInvoiceMinor) +
    big(row.outstandingMinor) +
    big(row.expensesWaiting.totals.find((total) => total.currency === row.currency)?.minor);
  projects.sort((a, b) => {
    if (a.hasActivity !== b.hasActivity) return a.hasActivity ? -1 : 1;
    const byWaiting = waiting(b) - waiting(a);
    if (byWaiting !== 0n) return byWaiting > 0n ? 1 : -1;
    const byValue = big(b.workValueMinor) - big(a.workValueMinor);
    if (byValue !== 0n) return byValue > 0n ? 1 : -1;
    return a.projectNumber.localeCompare(b.projectNumber);
  });
  const active = projects.filter((project) => project.hasActivity);
  const search = normalizeSelectSearch(options.search ?? '');
  const matches = search
    ? active.filter((project) =>
        normalizeSelectSearch(
          `${project.projectNumber} ${project.projectName} ${project.clientName}`,
        ).includes(search),
      )
    : active;
  const limit = Math.max(1, options.limit ?? 20);

  const currencies = [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, row]) => {
      const costs = row.laborCost + row.expenseCost;
      const margin = row.workValue - costs;
      return {
        currency,
        invoicedMinor: row.invoiced.toString(),
        creditedMinor: row.credited.toString(),
        billingDecisionMinutes: row.billingDecisionMinutes,
        collectedMinor: row.collected.toString(),
        outstandingMinor: row.outstanding.toString(),
        overdueMinor: row.overdue.toString(),
        overdueCount: row.overdueCount,
        openCount: row.openCount,
        laborCostMinor: row.laborCost.toString(),
        expenseCostMinor: row.expenseCost.toString(),
        costsMinor: costs.toString(),
        workValueMinor: row.workValue.toString(),
        marginMinor: margin.toString(),
        marginBps: row.workValue === 0n ? null : ((margin * 10_000n) / row.workValue).toString(),
        readyToInvoiceMinor: row.readyToInvoice.toString(),
        inDraftMinor: row.inDraft.toString(),
        expensesWaitingCount: row.expensesWaitingCount,
        expensesWaitingMinor: row.expensesWaiting.toString(),
      };
    });
  return {
    period: { ...period, today },
    currencies,
    projects: matches.slice(0, limit),
    projectList: {
      active: active.length,
      quiet: projects.length - active.length,
      matches: matches.length,
      search: (options.search ?? '').trim(),
      limit,
    },
  };
}
