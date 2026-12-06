import { currentExpenseSql } from '@ja/database';
import type { DatabaseSync } from 'node:sqlite';

/** Per project: approved expenses whose invoice amount is set on New invoice, per receipt currency. */
export type ExpensesWaiting = Map<
  string,
  { count: number; totals: Map<string, bigint>; counts: Map<string, number> }
>;

/**
 * "Ready to invoice" expenses that have no billing amount yet, shared by Home and Money so
 * both screens say the same thing: approved by the reviewer, not on any live invoice
 * (drafts included) and not classified yet (the owner decides Reimbursable / All-in / Not
 * charged on New invoice), or re-billable but without a billing amount yet (e.g. a foreign
 * receipt still to convert). Re-billable expenses with a billing amount are already in the
 * ready amount itself, so they are never counted twice.
 * Amounts are exact integer minor units in the receipt currency; nothing is converted.
 * Callers pass only projects the viewer may see.
 */
export function approvedExpensesWaiting(sqlite: DatabaseSync, projectIds: readonly string[]): ExpensesWaiting {
  const waiting: ExpensesWaiting = new Map();
  if (!projectIds.length) return waiting;
  const rows = sqlite
    .prepare(
      `SELECT project_id projectId,currency,COUNT(*) n,CAST(SUM(amount_minor) AS TEXT) total FROM ${currentExpenseSql(sqlite)} expense
        WHERE project_id IN (SELECT value FROM json_each(?))
          AND approval_state='approved' AND invoice_id IS NULL
          AND (commercial_classification_state='unclassified'
            OR (COALESCE(NULLIF(billing_treatment,''),client_treatment) LIKE 'reimbursable%'
                OR COALESCE(NULLIF(billing_treatment,''),client_treatment)='allowance_per_diem')
               AND who_paid<>'client' AND billing_amount_minor IS NULL)
          AND NOT EXISTS (SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
                 WHERE source.source_type='expense' AND source.source_id=expense.id
                   AND invoice.state NOT IN ('void','cancelled','superseded'))
        GROUP BY project_id,currency`,
    )
    .all(JSON.stringify([...new Set(projectIds)])) as Array<{
    projectId: string;
    currency: string;
    n: number;
    total: string;
  }>;
  for (const row of rows) {
    const entry = waiting.get(row.projectId) ?? {
      count: 0,
      totals: new Map<string, bigint>(),
      counts: new Map<string, number>(),
    };
    entry.count += Number(row.n) || 0;
    entry.counts.set(row.currency, (entry.counts.get(row.currency) ?? 0) + (Number(row.n) || 0));
    if (/^-?\d+$/u.test(String(row.total)))
      entry.totals.set(row.currency, (entry.totals.get(row.currency) ?? 0n) + BigInt(row.total));
    waiting.set(row.projectId, entry);
  }
  return waiting;
}

/** One approved expense that cannot move on until Finance classifies it (item 18). */
export type ExpenseAwaitingClassification = {
  type: 'expense';
  id: string;
  project_id: string;
  worker_id: string;
  date: string;
  amount: number;
  approval_state: 'approved';
  review_stage: 'finance';
  commercial_classification_state: string;
};

/**
 * Item 18 (FIN-3): approved expenses that need a person expense policy classification
 * (`expense_policy_required=1`) and are not classified yet. Once the owner approves, the
 * expense leaves the Finance stage (finance_approved_at is set) but its reimbursement and
 * billing still wait for this classification, so Finance Home and Approvals › Finance
 * review list them with a Classify link. Callers authorize (owner, finance, auditor) and
 * pass the projects the viewer may see.
 */
export function expensesAwaitingClassification(
  sqlite: DatabaseSync,
  projectIds: readonly string[],
): ExpenseAwaitingClassification[] {
  if (!projectIds.length) return [];
  return sqlite
    .prepare(
      `SELECT 'expense' type,e.id,e.project_id,e.worker_id,e.spent_on date,e.amount_minor amount,
              e.approval_state,'finance' review_stage,e.commercial_classification_state
         FROM ${currentExpenseSql(sqlite)} e
        WHERE e.project_id IN (SELECT value FROM json_each(?))
          AND e.approval_state='approved' AND e.expense_policy_required=1
          AND e.commercial_classification_state='unclassified' AND e.invoice_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl
                           WHERE rcl.record_type='expense' AND rcl.original_id=e.id)
        ORDER BY e.spent_on,e.id`,
    )
    .all(JSON.stringify([...new Set(projectIds)])) as ExpenseAwaitingClassification[];
}
