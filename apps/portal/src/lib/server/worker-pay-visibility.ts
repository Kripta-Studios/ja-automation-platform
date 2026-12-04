/**
 * Owner request 2026-11-29 (Antonny): workers must not see rates. A pay amount
 * divided by its hours IS the rate, so the person's own pay screens and their
 * downloadable statement show hours, approval and payment status only — never
 * compensation money (pay estimates, per-line pay, allowances, settlement
 * amounts). Their own expense refunds stay visible: those are receipts they
 * paid, not a rate.
 *
 * The payloads are built from an explicit ALLOWLIST (review 2026-11-29 item 3):
 * a field reaches the browser or the statement only when it is named below. A
 * money field added to the repository later therefore stays on the server
 * instead of leaking the way `extras[].rateMinor` did with the old denylist.
 * Owner and finance views are untouched.
 */
type Row = Readonly<Record<string, unknown>>;

/** Own expense refunds: the only money keys a worker or PM may receive. */
export const OWN_REFUND_MONEY_KEYS = [
  'approvedReimbursementMinor',
  'pendingReimbursementMinor',
  'returnedReimbursementMinor',
  'reimbursementAmountMinor',
  'reimbursementMinor',
] as const;

function pick(row: Row | undefined, keys: readonly string[]): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  if (!row) return copy;
  for (const key of keys) if (key in row && row[key] !== undefined) copy[key] = row[key];
  return copy;
}

const PAY_KEYS = [
  'currency',
  'projectIds',
  'approvedMinutes',
  'pendingMinutes',
  'returnedMinutes',
  'approvedReimbursementMinor',
  'pendingReimbursementMinor',
] as const;
const CURRENCY_KEYS = [
  'currency',
  'approvedReimbursementMinor',
  'pendingReimbursementMinor',
  'returnedReimbursementMinor',
] as const;
const PROGRESS_KEYS = [
  'projectId',
  'projectNumber',
  'projectName',
  'currency',
  'plannedMinutes',
  'actualMinutes',
  'approvedMinutes',
  'pendingMinutes',
  'hoursRemaining',
] as const;
// Allowances / per diem keep their count (days, months), never a rate or amount. No
// `currency` either: on an extra it is the PROJECT (client) currency, not the worker's pay
// currency (plan 02 §12.2, R0). A client-only item (worker amount empty or 0) never becomes
// a row upstream (`addUnit` in assignment-extras.ts), so it is not even named here.
// R1 named items: the item's kind and own name (worker half only) tell "Hotel allowance"
// from "Safety allowance"; still no amount, no rate, no currency.
const EXTRA_KEYS = ['projectId', 'state', 'kind', 'itemKind', 'itemName', 'basis', 'units'] as const;
const SETTLEMENT_KEYS = [
  'id',
  'projectId',
  'projectNumber',
  'projectName',
  'periodStart',
  'periodEnd',
  'currency',
  'state',
  'paymentState',
  'settledAt',
  'expectedPaymentOn',
  'actualPaymentOn',
] as const;

export type OwnPayView = Readonly<{
  currency: string;
  projectIds: string[];
  approvedMinutes: number;
  pendingMinutes: number;
  returnedMinutes?: number;
  approvedReimbursementMinor: string;
  pendingReimbursementMinor: string;
  currencyBreakdown?: Array<{
    currency: string;
    approvedReimbursementMinor: string;
    pendingReimbursementMinor: string;
    returnedReimbursementMinor?: string;
  }>;
  projectProgress?: Array<Record<string, unknown>>;
  extras?: Array<{
    projectId?: string;
    state: string;
    kind: string;
    basis: string;
    units: number;
  }>;
}>;

/** The person's own pay, reduced to hours, statuses and their own expense refunds. */
export function ownPayView(pay: Row): OwnPayView {
  const list = (value: unknown) => (Array.isArray(value) ? (value as Row[]) : null);
  const breakdown = list(pay.currencyBreakdown);
  const progress = list(pay.projectProgress);
  const extras = list(pay.extras);
  return {
    ...pick(pay, PAY_KEYS),
    ...(breakdown ? { currencyBreakdown: breakdown.map((row) => pick(row, CURRENCY_KEYS)) } : {}),
    ...(progress ? { projectProgress: progress.map((row) => pick(row, PROGRESS_KEYS)) } : {}),
    ...(extras ? { extras: extras.map((row) => pick(row, EXTRA_KEYS)) } : {}),
  } as OwnPayView;
}

export type OwnSettlementView = Readonly<{
  id: string;
  projectId?: string;
  projectNumber?: string;
  projectName?: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  state: string;
  paymentState?: string;
  settledAt?: string | null;
  expectedPaymentOn?: string | null;
  actualPaymentOn?: string | null;
}>;

/** Own settlements keep project, period, state and dates; no amount leaves the server. */
export function ownSettlementsView(settlements: readonly Row[]): OwnSettlementView[] {
  return settlements.map((row) => pick(row, SETTLEMENT_KEYS) as OwnSettlementView);
}

export type OwnPayPeriodStatus = Readonly<{
  periodStart: string;
  periodEnd: string;
  /** paid: all paid · partly_paid · scheduled: a payment date is set · reviewed: no date yet. */
  status: 'paid' | 'partly_paid' | 'scheduled' | 'reviewed';
  /** Paid: the latest payment day. Scheduled: the earliest planned day. */
  date: string | null;
}>;

/**
 * Review 2026-11-29 item 29: one Paid / Scheduled line per pay period on My Pay (all
 * projects of the period together), from the reviewed (settled) settlements, no amounts.
 */
export function ownPayPeriodStatus(
  settlements: readonly OwnSettlementView[],
): OwnPayPeriodStatus[] {
  const groups = new Map<string, OwnSettlementView[]>();
  for (const row of settlements) {
    if (row.state !== 'settled' || !row.periodStart || !row.periodEnd) continue;
    const key = `${row.periodStart}|${row.periodEnd}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const dates = (values: Array<string | null | undefined>) =>
    values.filter((value): value is string => Boolean(value)).sort();
  return [...groups.values()]
    .map((rows): OwnPayPeriodStatus => {
      const { periodStart, periodEnd } = rows[0]!;
      const paid = rows.filter((row) => row.paymentState === 'paid');
      const touched = rows.filter((row) =>
        ['paid', 'partially_paid'].includes(String(row.paymentState)),
      );
      const paidDates = dates(touched.map((row) => row.actualPaymentOn));
      const planned = dates(
        rows.filter((row) => row.paymentState === 'scheduled').map((row) => row.expectedPaymentOn),
      );
      if (paid.length === rows.length)
        return { periodStart, periodEnd, status: 'paid', date: paidDates.at(-1) ?? null };
      if (touched.length)
        return { periodStart, periodEnd, status: 'partly_paid', date: paidDates.at(-1) ?? null };
      if (planned.length === rows.length)
        return { periodStart, periodEnd, status: 'scheduled', date: planned[0] ?? null };
      return { periodStart, periodEnd, status: 'reviewed', date: null };
    })
    .sort((left, right) => right.periodStart.localeCompare(left.periodStart));
}
