/**
 * After the owner changed a project's currency with money recorded (billing-stream-currency.ts),
 * the old issuing authority ends after the last invoiced day and the new currency applies
 * from the next day. Rule shown to the owner before the change: what is already invoiced stays
 * in the old currency, and the project invoices in the new currency from that day on. Days
 * before it are closed: no new invoice includes their hours or receipts (in either currency),
 * so an invoice's currency is always the project currency of the stream covering its dates,
 * and receipts are always converted to that same currency.
 */
import { currentExpenseSql } from '@ja/database';
import type { DatabaseSync } from 'node:sqlite';

export type ProjectCurrencyStart = {
  /** First day of the project's current currency. */
  day: string;
  /** The currency of the days before (already invoiced in it). */
  previousCurrency: string;
};

/** SQL: the first day of the current currency of project `projectId` (NULL = never changed). */
export const projectCurrencyStartSql = (projectId: string) =>
  `(SELECT date(MAX(substr(a.effective_to,1,10)),'+1 day') FROM effective_project_legal_entity_assignment a
      JOIN legal_entity_revision r ON r.revision_id=a.legal_entity_revision_id
      JOIN project cp ON cp.id=a.project_id
     WHERE a.project_id=${projectId} AND a.effective_to IS NOT NULL
       AND upper(r.base_currency)<>upper(cp.currency))`;

export function projectCurrencyStart(sqlite: DatabaseSync, projectId: string): ProjectCurrencyStart | null {
  const row = sqlite
    .prepare(
      `SELECT date(substr(a.effective_to,1,10),'+1 day') day,upper(r.base_currency) previous
         FROM effective_project_legal_entity_assignment a
         JOIN legal_entity_revision r ON r.revision_id=a.legal_entity_revision_id
         JOIN project cp ON cp.id=a.project_id
        WHERE a.project_id=? AND a.effective_to IS NOT NULL AND upper(r.base_currency)<>upper(cp.currency)
        ORDER BY substr(a.effective_to,1,10) DESC LIMIT 1`,
    )
    .get(projectId) as { day: string | null; previous: string } | undefined;
  return row?.day ? { day: row.day, previousCurrency: row.previous } : null;
}

/** Hours and receipts dated before `day` that no live invoice holds: they can no longer be invoiced. */
export function closedUnbilledRecords(
  sqlite: DatabaseSync,
  projectId: string,
  day: string,
): { hours: number; receipts: number } {
  const live = (type: string, alias: string) =>
    `NOT EXISTS(SELECT 1 FROM invoice_source s JOIN invoice i ON i.id=s.invoice_id
       WHERE s.source_type='${type}' AND s.source_id=${alias}.id AND i.state NOT IN ('void','cancelled','superseded'))`;
  const row = sqlite
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM time_entry t WHERE t.project_id=? AND t.work_date<? AND t.invoice_id IS NULL
            AND t.approval_state NOT IN ('void','rejected') AND t.minutes>0
            AND t.billability_state IN ('pending','billable') AND ${live('time', 't')}) hours,
         (SELECT COUNT(*) FROM ${currentExpenseSql(sqlite)} e WHERE e.project_id=? AND e.spent_on<? AND e.invoice_id IS NULL
            AND e.approval_state NOT IN ('void','rejected')
            AND (e.commercial_classification_state='unclassified' OR e.billing_treatment LIKE 'reimbursable%'
                 OR e.billing_treatment='allowance_per_diem')
            AND ${live('expense', 'e')}) receipts`,
    )
    .get(projectId, day, projectId, day) as { hours: number; receipts: number };
  return { hours: Number(row.hours), receipts: Number(row.receipts) };
}
