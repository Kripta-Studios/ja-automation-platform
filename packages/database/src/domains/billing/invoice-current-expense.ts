import { currentExpenseSql } from '../expenses/current-expense.ts';
import type { DatabaseSync } from 'node:sqlite';

/** A correction of an approved receipt takes its place once the correction is approved. */
export function currentInvoiceExpenseSql(alias: 'e' | 'r' | 'expense'): string {
  return `${alias}.approval_state NOT IN ('void','rejected') AND NOT EXISTS (
    SELECT 1 FROM record_correction_link link JOIN expense replacement ON replacement.id=link.correction_id
    WHERE link.record_type='expense' AND link.original_id=${alias}.id
      AND (replacement.approval_state IN ('approved','locked')
           OR (${alias}.approval_state='needs_changes' AND replacement.approval_state='submitted'))
  )`;
}

export function currentInvoiceExpenseIds(sqlite: DatabaseSync, projectId: string, ids: readonly string[]): Set<string> {
  if (!ids.length) return new Set();
  return new Set(sqlite.prepare(`SELECT e.id FROM ${currentExpenseSql(sqlite)} e WHERE e.project_id=?
    AND e.id IN (SELECT value FROM json_each(?)) AND ${currentInvoiceExpenseSql('e')}`)
    .all(projectId,JSON.stringify(ids)).map((row) => String(row.id)));
}
