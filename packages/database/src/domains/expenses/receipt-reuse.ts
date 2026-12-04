import type { DatabaseSync } from 'node:sqlite';

/**
 * One receipt document backs one live expense. Returns the id of another live
 * (not rejected/void) expense that already holds `receiptDocumentId`, or null.
 *
 * Legitimate sharing is excluded:
 * - correction chains: every expense reachable from `expenseId` through
 *   `record_correction_link` (original <-> correction, transitively) carries the
 *   same receipt by design;
 * - crew shared allocation: a shared receipt stays on its single source expense
 *   (`crew_shared_expense_allocation_group.expense_id`); the per-worker split
 *   lives in `crew_shared_expense_allocation` rows, which are not expenses, so it
 *   never needs a second expense row and needs no exemption beyond `expenseId`.
 *
 * Hard-deleted drafts leave no row, so they never block reuse.
 */
export function findOtherLiveExpenseForReceipt(
  sqlite: DatabaseSync,
  receiptDocumentId: string,
  expenseId: string | null,
): string | null {
  const row = sqlite
    .prepare(
      `WITH RECURSIVE chain(id) AS (
         SELECT ? WHERE ? IS NOT NULL
         UNION
         SELECT CASE WHEN rcl.original_id=chain.id THEN rcl.correction_id ELSE rcl.original_id END
           FROM record_correction_link rcl
           JOIN chain ON rcl.original_id=chain.id OR rcl.correction_id=chain.id
          WHERE rcl.record_type='expense'
       )
       SELECT e.id FROM expense e
        WHERE e.receipt_document_id=?
          AND e.approval_state NOT IN ('rejected','void')
          AND e.id NOT IN (SELECT id FROM chain)
        ORDER BY e.created_at,e.id LIMIT 1`,
    )
    .get(expenseId, expenseId, receiptDocumentId) as { id: string } | undefined;
  return row?.id ?? null;
}
