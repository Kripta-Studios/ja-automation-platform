import { notCoveredByPerDiemSql } from './claim-cover-pay.ts';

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
export function ownReimbursementSql(alias = 'e'): string {
  const a = alias;
  // Plan 02 section 10: a claim the owner chose to cover by the per diem ("Pay the per diem")
  // is not owed, even before finance classifies it or outside the expense policy.
  return `(COALESCE(${a}.reimbursement_state,'pending') NOT IN ('rejected','void')
    AND (${a}.expense_policy_required=0 OR ${a}.commercial_classification_state<>'classified'
         OR ${a}.reimbursement_amount_minor>0)
    AND (${a}.reimbursement_state='reimbursed' OR ${notCoveredByPerDiemSql(a)}))`;
}

/** The amount owed for such an expense: the classified amount, else the receipt (estimate). */
export function ownReimbursementAmountSql(alias = 'e'): string {
  const a = alias;
  return `CAST(CASE WHEN ${a}.expense_policy_required=1 AND ${a}.commercial_classification_state='classified'
    THEN ${a}.reimbursement_amount_minor ELSE ${a}.amount_minor END AS TEXT)`;
}

/** 1 while finance has not classified a policy expense yet (its amount is an estimate). */
export function awaitingReimbursementClassificationSql(alias = 'e'): string {
  const a = alias;
  return `(CASE WHEN ${a}.expense_policy_required=1 AND ${a}.commercial_classification_state<>'classified'
    THEN 1 ELSE 0 END)`;
}
