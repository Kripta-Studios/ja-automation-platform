import type { DatabaseSync } from 'node:sqlite';
import { notCoveredByPerDiemSql } from './claim-cover-pay.ts';

const overrideSchemas = new WeakSet<DatabaseSync>();

export function hasReimbursementOverrideColumn(sqlite: DatabaseSync): boolean {
  if (!overrideSchemas.has(sqlite)) {
    const present = sqlite
      .prepare("SELECT 1 FROM pragma_table_info('expense') WHERE name='reimbursement_override'")
      .get();
    if (!present) return false;
    overrideSchemas.add(sqlite);
  }
  return true;
}

/** Legacy foreign reimbursements can use project currency. A policy or an explicit
 * finance decision stores the reimbursement in the receipt currency instead. */
export function receiptReimbursementSql(sqlite: DatabaseSync, alias = 'e'): string {
  return hasReimbursementOverrideColumn(sqlite)
    ? `(${alias}.expense_policy_required=1 OR ${alias}.reimbursement_override IS NOT NULL)`
    : `${alias}.expense_policy_required`;
}

/** Convert a receipt-currency refund only when its project amount is known.
 * A verified conversion for a whole receipt cannot price a partial refund. */
export function projectRefundMinor(
  amount: string | null,
  receipt: string,
  receiptCurrency: string,
  projectCurrency: string,
  verifiedReceipt: string | null,
): string | null {
  if (amount === null || amount === '0') return '0';
  if (receiptCurrency === projectCurrency) return amount;
  return amount === receipt ? verifiedReceipt : null;
}

/**
 * Review 2026-11-29 item 7: the owner's Worker pay review showed $157.80 of reimbursements
 * in its card and then "No reimbursements" in its table, because the card (T13 estimate)
 * and the table used two different rules. These fragments are the one rule, used by the
 * worker's own pay totals, the worker statement and the owner review.
 *
 * All fragments take the expense row alias (default `e`).
 */

/**
 * True for an own (worker-paid) expense J&A still owes or has reimbursed: not rejected for
 * reimbursement, and either outside the expense policy, not classified by finance yet (its
 * receipt amount is the estimate until then), or classified with something to reimburse.
 */
export function ownReimbursementSql(sqlite: DatabaseSync, alias = 'e'): string {
  const a = alias;
  // Plan 02 section 10: a claim the owner chose to cover by the per diem ("Pay the per diem")
  // is not owed, even before finance classifies it or outside the expense policy.
  const allowed = hasReimbursementOverrideColumn(sqlite) ? `COALESCE(${a}.reimbursement_override,1)<>0 AND ` : '';
  return `(${allowed}COALESCE(${a}.reimbursement_state,'pending') NOT IN ('rejected','void')
    AND (${receiptReimbursementSql(sqlite, a)}=0 OR ${a}.commercial_classification_state<>'classified'
         OR ${a}.reimbursement_amount_minor>0)
    AND (${a}.reimbursement_state='reimbursed' OR ${notCoveredByPerDiemSql(a)}))`;
}

/** The amount owed for such an expense: the classified amount, else the receipt (estimate). */
export function ownReimbursementAmountSql(sqlite: DatabaseSync, alias = 'e'): string {
  const a = alias;
  return `CAST(CASE WHEN ${receiptReimbursementSql(sqlite, a)}=1 AND ${a}.commercial_classification_state='classified'
    THEN ${a}.reimbursement_amount_minor ELSE ${a}.amount_minor END AS TEXT)`;
}

/** 1 while finance has not classified a policy expense yet (its amount is an estimate). */
export function awaitingReimbursementClassificationSql(sqlite: DatabaseSync, alias = 'e'): string {
  const a = alias;
  return `(CASE WHEN ${receiptReimbursementSql(sqlite, a)}=1 AND ${a}.commercial_classification_state<>'classified'
    THEN 1 ELSE 0 END)`;
}
