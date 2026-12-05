import type { DatabaseSync } from 'node:sqlite';

/*
 * The SQL side of "Amount invoiced outside" (open point 26) with no import of repository.ts,
 * so v3-repository (collection ledger, accounting pack) can read it without a module cycle.
 */

/**
 * SQL condition: the expense aliased `e` is currently marked "invoiced outside the system":
 * approved, not billable, and its latest mark/undo audit event is a mark (the R2 rule of
 * OwnerExpenseControls.externalMark).
 */
export const EXTERNALLY_INVOICED_EXPENSE_SQL = `(e.approval_state IN ('approved','locked')
  AND NOT (e.billing_treatment LIKE 'reimbursable%' OR e.billing_treatment='allowance_per_diem') AND (
  SELECT a.action FROM audit_event a
   WHERE a.entity_type='expense' AND a.entity_id=e.id
     AND a.action IN ('expense.external_invoice_mark','expense.external_invoice_revert')
   ORDER BY a.occurred_at DESC, a.rowid DESC LIMIT 1
) = 'expense.external_invoice_mark')`;

const ready = new WeakMap<DatabaseSync, boolean>();

/** The external_invoice_income table exists (cached per connection once present). */
export function hasExternalIncomeSchema(sqlite: DatabaseSync): boolean {
  if (ready.get(sqlite) === true) return true;
  let present = false;
  try {
    present = Boolean(
      sqlite
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='external_invoice_income'")
        .get(),
    );
  } catch {
    present = false;
  }
  ready.set(sqlite, present);
  return present;
}

/** Test hook: forget what was detected for a connection (after applying the SQL). */
export function resetExternalIncomeSchemaDetection(sqlite: DatabaseSync): void {
  ready.delete(sqlite);
}
