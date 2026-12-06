/**
 * Item 26 (Antonny call 2026-12-04; design plan 06 section 10.5): the project expense totals.
 * Alesayi read "363.96" (USD as entered, no currency) on a EUR project, meals claim included.
 *
 * Two totals, never one mixed figure:
 * - "Charge to client": in the project currency. A foreign amount counts only through its
 *   stored, verified conversion (the expense's projected project-currency amount, else the
 *   current audited conversion of exactly that receipt amount:
 *   `verifiedExpenseProjectAmountMinor`). Nothing is converted here and no rate is guessed.
 *   A charged expense with no conversion is not added; it is counted (and its original
 *   amounts listed per currency) for the "no exchange rate yet" note.
 * - "Worker only": per original currency; two currencies are never added.
 * "Charge to client" uses the invoice readiness rule: client treatment 'reimbursable' with a
 * reimbursable or per diem billing treatment, not paid by the client. Everything else (new
 * claims default to non billable) is worker only.
 * Sent claims only: drafts, rejected/void claims and originals replaced by a correction (or
 * corrections not approved yet) are left out, like the hub's "this month" figure.
 *
 * Owner/finance (finance-visible) roles only: client treatment and FX are Finance fields.
 * Exact bigint math in minor units.
 */
import type { DatabaseSync } from 'node:sqlite';
import { verifiedExpenseProjectAmountMinor, currentExpenseSql } from '@ja/database';

export type ExpenseTotalMoney = { currency: string; amountMinor: string };
export type ProjectExpenseTotals = {
  /** The project currency. */
  currency: string;
  /** "Charge to client" in the project currency (converted with stored conversions). */
  clientMinor: string;
  clientCount: number;
  clientReceipts: Array<ExpenseTotalMoney & { id: string; date: string; category: string; projectAmountMinor: string }>;
  /** Charged expenses with no stored conversion: not in `clientMinor`. */
  clientNoRate: { count: number; amounts: ExpenseTotalMoney[] };
  /** "Worker only", one entry per original currency. */
  workerOnly: ExpenseTotalMoney[];
  workerOnlyCount: number;
  workerReceipts: Array<ExpenseTotalMoney & { id: string; date: string; category: string }>;
};

export type ExpenseTotalsRow = {
  currency: string;
  amountMinor: string;
  /** Verified project-currency amount; null when a foreign amount has no conversion. */
  projectAmountMinor: string | null;
  billable: boolean;
  source?: { id: string; date: string; category: string };
};

const BILLABLE_TREATMENTS = new Set([
  'reimbursable_at_cost',
  'reimbursable_plus_markup',
  'allowance_per_diem',
]);

/** The readiness rule for "goes on the client invoice". */
export function expenseIsBillable(row: {
  client_treatment: string | null;
  billing_treatment: string | null;
  who_paid: string | null;
}): boolean {
  return (
    row.client_treatment === 'reimbursable' &&
    BILLABLE_TREATMENTS.has(String(row.billing_treatment ?? '')) &&
    row.who_paid !== 'client'
  );
}

const exact = /^-?\d+$/u;

function perCurrency(map: Map<string, bigint>): ExpenseTotalMoney[] {
  return [...map]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => ({ currency, amountMinor: amount.toString() }));
}

/** Pure split of already-resolved rows (exported for tests). */
export function summarizeExpenseTotals(
  currency: string,
  rows: readonly ExpenseTotalsRow[],
): ProjectExpenseTotals {
  let client = 0n;
  let clientCount = 0;
  const clientReceipts: ProjectExpenseTotals['clientReceipts'] = [];
  let noRateCount = 0;
  let workerOnlyCount = 0;
  const workerReceipts: ProjectExpenseTotals['workerReceipts'] = [];
  const noRate = new Map<string, bigint>();
  const workerOnly = new Map<string, bigint>();
  for (const row of rows) {
    if (!exact.test(row.amountMinor)) continue;
    if (!row.billable) {
      workerOnly.set(row.currency, (workerOnly.get(row.currency) ?? 0n) + BigInt(row.amountMinor));
      workerOnlyCount += 1;
      if (row.source) workerReceipts.push({ ...row.source, currency: row.currency, amountMinor: row.amountMinor });
    } else if (row.projectAmountMinor !== null && exact.test(row.projectAmountMinor)) {
      client += BigInt(row.projectAmountMinor);
      clientCount += 1;
      if (row.source) clientReceipts.push({
        ...row.source, currency: row.currency, amountMinor: row.amountMinor, projectAmountMinor: row.projectAmountMinor,
      });
    } else {
      noRate.set(row.currency, (noRate.get(row.currency) ?? 0n) + BigInt(row.amountMinor));
      noRateCount += 1;
    }
  }
  return {
    currency,
    clientMinor: client.toString(),
    clientCount,
    clientReceipts,
    clientNoRate: { count: noRateCount, amounts: perCurrency(noRate) },
    workerOnly: perCurrency(workerOnly),
    workerOnlyCount,
    workerReceipts,
  };
}

type ExpenseRow = {
  id: string;
  spent_on: string;
  category: string;
  currency: string;
  amount_minor: string;
  project_currency_amount_minor: string | null;
  project_currency: string;
  client_treatment: string | null;
  billing_treatment: string | null;
  who_paid: string | null;
};

/** Project expense totals in the project currency. Caller checked project access. */
export function projectExpenseTotals(
  sqlite: DatabaseSync,
  projectId: string,
): ProjectExpenseTotals {
  const project = sqlite.prepare('SELECT currency FROM project WHERE id=?').get(projectId) as
    | { currency: string }
    | undefined;
  const currency = String(project?.currency ?? '');
  const rows = sqlite
    .prepare(
      `SELECT e.id,e.spent_on,e.category,e.currency,CAST(e.amount_minor AS TEXT) amount_minor,
              CAST(e.project_currency_amount_minor AS TEXT) project_currency_amount_minor,
              p.currency project_currency,e.client_treatment,e.billing_treatment,e.who_paid
         FROM ${currentExpenseSql(sqlite)} e JOIN project p ON p.id=e.project_id
        WHERE e.project_id=? AND e.approval_state NOT IN ('draft','rejected','void')
          AND NOT EXISTS (
            SELECT 1 FROM record_correction_link rcl
              JOIN expense correction ON correction.id=rcl.correction_id
             WHERE rcl.record_type='expense'
               AND ((rcl.original_id=e.id AND correction.approval_state='approved')
                 OR (rcl.correction_id=e.id AND correction.approval_state<>'approved'
                   AND NOT EXISTS (SELECT 1 FROM expense superseded
                     WHERE superseded.id=rcl.original_id
                       AND superseded.approval_state IN ('rejected','void')))))
        ORDER BY e.spent_on DESC,e.id`,
    )
    .all(projectId) as ExpenseRow[];
  return summarizeExpenseTotals(
    currency,
    rows.map((row) => ({
      currency: row.currency,
      amountMinor: row.amount_minor,
      projectAmountMinor: verifiedExpenseProjectAmountMinor(sqlite, row),
      billable: expenseIsBillable(row),
      source: { id: row.id, date: row.spent_on, category: row.category },
    })),
  );
}
