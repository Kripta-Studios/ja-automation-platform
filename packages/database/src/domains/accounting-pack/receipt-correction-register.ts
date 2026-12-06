import type { DatabaseSync } from 'node:sqlite';
import { currentExpenseSql } from '../expenses/current-expense.ts';
import { workerEntitlementForEdit } from '../expenses/settled-expense-correction.ts';

/** Correction evidence is independent of the active expense register and survives removal. */
export function receiptCorrectionRegister(sqlite: DatabaseSync, start: string, end: string) {
  const rows = sqlite
    .prepare(
      `SELECT e.id, e.project_id projectId, p.currency projectCurrency,
    original.spent_on originalDate, e.spent_on currentDate, original.currency originalCurrency,
    CAST(original.amount_minor AS TEXT) originalMinor, e.currency currentCurrency,
    CAST(e.amount_minor AS TEXT) currentMinor, e.approval_state currentState, e.version
    FROM expense original JOIN ${currentExpenseSql(sqlite)} e ON e.id=original.id
    JOIN project p ON p.id=e.project_id
    WHERE (original.spent_on BETWEEN ? AND ? OR e.spent_on BETWEEN ? AND ?)
    AND EXISTS(SELECT 1 FROM audit_event a WHERE a.entity_type='expense' AND a.entity_id=e.id
      AND a.action='expense.owner_edit' AND json_extract(a.details_json,'$.kind')='linked_receipt_revision')
    ORDER BY e.id`,
    )
    .all(start, end, start, end);
  return rows.map(({ id, ...row }) => {
    const expenseId = String(id),
      settlement = workerEntitlementForEdit(sqlite, expenseId);
    return {
      expenseId,
      ...row,
      projectId: String(row.projectId),
      projectCurrency: String(row.projectCurrency),
      scopeDate:
        String(row.currentDate) >= start && String(row.currentDate) <= end
          ? String(row.currentDate)
          : String(row.originalDate),
      ...(settlement
        ? {
            reimbursementCurrency: settlement.currency,
            paidMinor: settlement.paidMinor,
            entitlementMinor: settlement.entitlementMinor,
            payableMinor: settlement.payableMinor,
            recoverableMinor: settlement.recoverableMinor,
          }
        : {}),
    };
  });
}
