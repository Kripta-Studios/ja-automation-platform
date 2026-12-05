/**
 * R5 back-office visibility (plan 10, 4.3), next to worker-pay-visibility.ts.
 *
 * A back-office user is a finance_admin, so he inherits every finance screen. With "sees
 * worker pay" off (the default) the pay destinations answer 403 on the server: Rates
 * (commercial terms carry worker pay), Detailed analysis (compensation and cost), the
 * subcontractor settlement, the Accounting pack, worker statements and the project finance
 * export. Audit and Data management are refused in both positions (B20).
 *
 * The rule is applied in hooks.server.ts before any loader runs, from the switches read live
 * from the database on every request. Hiding menu items is never the protection.
 *
 * Mixed screens (Money and Home tiles, the project page, the Team sheet, the Cash calendar)
 * keep loading for him, but their payloads go through the views below: named key ALLOWLISTS
 * (same technique as worker-pay-visibility.ts), so a cost, profit, margin or pay field added
 * to a repository later stays on the server. Worker refunds stay visible: they are receipts,
 * not a rate. Owner, plain finance, auditor and a back office with pay on are untouched.
 */
import { isBackOffice, canSeeWorkerPay, type Principal } from '@ja/domain';

type CapabilityPrincipal = Pick<Principal, 'role'> & Partial<Pick<Principal, 'backOffice'>>;

/** True for a back-office user whose "sees worker pay" switch is off. */
export function hidesWorkerPay(principal: CapabilityPrincipal | null | undefined): boolean {
  return Boolean(principal && isBackOffice(principal) && !canSeeWorkerPay(principal));
}

type Row = Readonly<Record<string, unknown>>;

function pick<T extends Row>(row: T, keys: readonly string[]): Partial<T> {
  const copy: Record<string, unknown> = {};
  for (const key of keys) if (key in row && row[key] !== undefined) copy[key] = row[key];
  return copy as Partial<T>;
}

/** Money > overview, per currency: income side only (no labor/expense cost, no margin). */
export const MONEY_CURRENCY_KEYS = [
  'currency',
  'invoicedMinor',
  'creditedMinor',
  'billingDecisionMinutes',
  'collectedMinor',
  'outstandingMinor',
  'overdueMinor',
  'overdueCount',
  'openCount',
  'workValueMinor',
  'readyToInvoiceMinor',
  'inDraftMinor',
  'expensesWaitingCount',
  'expensesWaitingMinor',
] as const;

/** Money > overview, per project row. */
export const MONEY_PROJECT_KEYS = [
  'projectId',
  'projectNumber',
  'projectName',
  'clientName',
  'currency',
  'invoicedMinor',
  'workValueMinor',
  'billingDecisionMinutes',
  'readyToInvoiceMinor',
  'inDraftMinor',
  'outstandingMinor',
  'overdueMinor',
  'expensesWaiting',
  'missingRates',
  'hasActivity',
] as const;

export function moneyOverviewView<
  T extends { currencies: Row[]; projects: Row[] } & Record<string, unknown>,
>(overview: T): T {
  return {
    ...overview,
    currencies: overview.currencies.map((row) => pick(row, MONEY_CURRENCY_KEYS)),
    projects: overview.projects.map((row) => pick(row, MONEY_PROJECT_KEYS)),
    payHidden: true,
  } as T;
}

export function moneyOverviewFor<
  T extends { currencies: Row[]; projects: Row[] } & Record<string, unknown>,
>(principal: CapabilityPrincipal, overview: T): T {
  return hidesWorkerPay(principal) ? moneyOverviewView(overview) : overview;
}

/** Home "money" panel (cash summary): receipts only; worker payments are pay. */
export const HOME_CASH_CURRENCY_KEYS = [
  'currency',
  'collected',
  'receivable',
  'overdue',
  'not_due',
] as const;

export function homeCashSummaryView<
  T extends { today: string; currencies: Array<Row & { months: Row[] }> },
>(summary: T): T {
  return {
    today: summary.today,
    payHidden: true,
    currencies: summary.currencies.map((row) => ({
      ...pick(row, HOME_CASH_CURRENCY_KEYS),
      months: row.months.map((month) => pick(month, ['from', 'to', 'incoming'])),
    })),
  } as unknown as T;
}

/** Cash calendar rows: worker pay (compensation) is dropped; receipts and refunds stay. */
export function cashMovementsView<T extends { kind: string }>(movements: readonly T[]): T[] {
  return movements
    .filter((movement) => movement.kind !== 'worker_compensation')
    .map((movement) => {
      // R4: the invoice cost and profit under a customer receipt are pay-derived.
      const {
        invoiceCostMinor: _cost,
        invoiceProfitMinor: _profit,
        invoiceCostState: _state,
        ...rest
      } = movement as T & Record<string, unknown>;
      return rest as unknown as T;
    });
}

/**
 * Invoice ledger rows (masterLedger: Billing invoice lists, the Master ledger and its CSV /
 * XLSX export). The direct cost of an invoice is worker pay plus extras, so cost, contribution
 * (profit), margin, the R4 cost basis / freeze and the cost-missing sources are pay-derived.
 * The rest of the row (amounts invoiced, payments, balances, aging) stays: the back office
 * still runs collections without them.
 */
export const LEDGER_COST_KEYS = [
  'directLaborCostMinor',
  'travelCostMinor',
  'otherDirectCostMinor',
  'directCostMinor',
  'directCostKnownMinor',
  'directCostComplete',
  'directCostMissingSourceIds',
  'costBasis',
  'costRevision',
  'costFrozenAt',
  'extrasCostMinor',
  'contributionMinor',
  'contributionMarginBps',
] as const;

/** Any other key that names a cost, profit, margin or contribution (a field added later). */
const LEDGER_COST_PATTERN = /cost|contribution|margin|profit/iu;

export function ledgerRowView<T extends object>(row: T): T {
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row))
    if (!(LEDGER_COST_KEYS as readonly string[]).includes(key) && !LEDGER_COST_PATTERN.test(key))
      copy[key] = value;
  return copy as T;
}

/** The ledger as this principal may see it: without cost for a back office with pay off. */
export function ledgerFor<T extends object>(
  principal: CapabilityPrincipal | null | undefined,
  rows: readonly T[],
): T[] {
  return hidesWorkerPay(principal) ? rows.map((row) => ledgerRowView(row)) : [...rows];
}

/** Project page "financial" block: income, invoiced, ready to invoice, unpaid, budget. */
export const PROJECT_FINANCE_KEYS = [
  'currency',
  'invoicedMinor',
  'paidMinor',
  'receivableMinor',
  'revenueCandidateMinor',
  'approvedUnbilledMinor',
  'approvedUnbilledWipMinor',
  'unbilledMinutes',
  'openDrafts',
  'budgetMinor',
  'budgetConsumedBps',
  'alerts',
] as const;

export function projectFinanceView<T>(finance: T): T {
  if (!finance || typeof finance !== 'object') return finance;
  return { ...pick(finance as Row, PROJECT_FINANCE_KEYS), payHidden: true } as T;
}

/** "Client pays / Worker gets" sheet rows: only the "Client pays" side and the expense rule. */
export const PEOPLE_REVIEW_KEYS = [
  'id',
  'name',
  'customerRate',
  'customerRateAmount',
  'customerRateBasis',
  'defaultOrigin',
  'scheduledRateDates',
  'scheduledExpenseDates',
  'expenseConfigured',
  'activeExpensePayers',
  'expensePayer',
  'workerReimbursement',
  'reimbursementSource',
  'inheritedWorkerReimbursement',
  'reimbursementReviewDate',
  'clientRecovery',
  'markupPercent',
  'assignmentId',
  'termsEffectiveFrom',
  'needsReview',
  'issues',
  'managerOnly',
] as const;

export function peopleReviewView<T extends Row>(rows: readonly T[]): T[] {
  return rows.map((row) => ({ ...pick(row, PEOPLE_REVIEW_KEYS), payHidden: true }) as unknown as T);
}

/** Project person defaults: the client price and expense rule; never pay or internal cost. */
export const PERSON_DEFAULTS_CONFIG_KEYS = [
  'customerHourlyRate',
  'customerRateBasis',
  'expensePayer',
  'workerReimbursement',
  'clientRecovery',
  'markupPercent',
] as const;

export function personDefaultsView<T extends { config: object } | null>(
  defaults: T,
  hide = true,
): T {
  if (!defaults || !hide) return defaults;
  return {
    ...defaults,
    config: pick(defaults.config as Row, PERSON_DEFAULTS_CONFIG_KEYS),
  } as T;
}

/** Routes refused to every back-office user, whatever the switches. */
const ALWAYS_BLOCKED = [/^\/audit(?:\/|$)/u, /^\/manage(?:\/|$)/u];

/** Routes refused while "sees worker pay" is off. */
const PAY_BLOCKED = [
  /^\/finance\/subcontractors(?:\/|$)/u,
  /^\/accounting(?:\/|$)/u,
  /^\/api\/accounting-pack(?:\/|$)/u,
  /^\/api\/worker-statement(?:\/|$)/u,
  /^\/api\/projects\/[^/]+\/finance-export(?:\/|$)/u,
  /^\/pay(?:\/|$)/u,
  // Worked examples with worker pay and cost, and the project cost calculation.
  /^\/finance\/preview(?:\/|$)/u,
  /^\/projects\/[^/]+\/calculation(?:\/|$)/u,
  // R4 finance engine: Income / Cost / Profit lines and breakdowns, and the overhead switch.
  /^\/api\/finance(?:\/|$)/u,
  /^\/api\/projects\/[^/]+\/overhead(?:\/|$)/u,
  // "Recalculate cost with today's rules" (plan 08 6.5), single and bulk.
  /^\/api\/invoices\/(?:[^/]+\/)?cost-recalc(?:\/|$)/u,
];

/**
 * Form actions that write worker pay or internal cost (SvelteKit posts them as `?/<name>`).
 * The "Client pays" price has its own action (setClientRate), which stays allowed.
 */
const PAY_ACTIONS = new Set([
  'savePeopleTerms',
  'savePersonTerms',
  'saveProjectPersonDefaults',
  'setAssignmentExtras',
  'setAssignmentPayInterval',
  // R1: the currency a person is paid in and the Extras defaults ("Worker gets" amounts).
  'setAssignmentPayCurrency',
  'setProjectExtraDefaults',
  'setPersonPayInterval',
  // Rates "Worker gets" (also writes the internal cost with "same as cost").
  'saveWorkerPay',
  'setCompensationSettlementExpectedPaymentOn',
  'createCompensationRule',
  'supersedeCompensationRule',
  'deactivateCompensationRule',
  'settleCompensation',
  'recordCompensationPayment',
  'reverseCompensationPayment',
  'createInternalCostRule',
  'supersedeInternalCostRule',
  'deactivateInternalCostRule',
  'createAssignmentRateOverride',
]);

/** Finance views that carry worker pay, cost or profit. */
const PAY_FINANCE_VIEWS = new Set(['commercial', 'economic']);

export type BackOfficeSwitchesView = Readonly<{ seesWorkerPay: boolean }>;

/**
 * True when this request must be refused for a back-office user. `route` is the path below
 * the portal base (for example "/finance"), without a trailing "/__data.json".
 */
export function backOfficeRouteBlocked(
  route: string,
  searchParams: URLSearchParams,
  backOffice: BackOfficeSwitchesView | undefined | null,
  method = 'GET',
): boolean {
  if (!backOffice) return false;
  const path = route.replace(/\/__data\.json$/u, '').replace(/\/+$/u, '') || '/';
  if (ALWAYS_BLOCKED.some((pattern) => pattern.test(path))) return true;
  if (backOffice.seesWorkerPay) return false;
  if (PAY_BLOCKED.some((pattern) => pattern.test(path))) return true;
  if (
    method.toUpperCase() === 'POST' &&
    [...searchParams.keys()].some((key) => PAY_ACTIONS.has(key.replace(/^\//u, '')))
  )
    return true;
  if (path === '/finance' && PAY_FINANCE_VIEWS.has(searchParams.get('view') ?? '')) return true;
  return false;
}
