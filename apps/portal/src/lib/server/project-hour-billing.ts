import type { DatabaseSync } from 'node:sqlite';
import { EXTERNALLY_INVOICED_TIME_SQL, datedPolicyTable, notBilledTimeSql } from '@ja/database';

/** Find the live invoice holding time entry t, including historical direct pointers. For the
 * invoiced bucket, a cap-blocked or excluded manifest is evidence of no billed hours. A
 * partially charged time entry still represents one recorded entry, counted once. */
export function liveProjectHourInvoiceIdSql(issuedOnly = false): string {
  const states = issuedOnly
    ? "('issued','sent','partially_paid','paid','overdue','credited')"
    : "('draft','approved','issued','sent','partially_paid','paid','overdue','credited')";
  return `(SELECT i.id FROM invoice i
    WHERE i.project_id=t.project_id AND i.state IN ${states}
      AND i.id IN (
        SELECT t.invoice_id
        UNION ALL SELECT s.invoice_id FROM invoice_source s WHERE s.source_type='time' AND s.source_id=t.id
        UNION ALL SELECT m.invoice_id FROM invoice_commercial_source_manifest m
          WHERE m.invoice_id IN (SELECT id FROM invoice WHERE project_id=t.project_id AND state IN ${states})
            AND m.source_type='time' AND m.source_id=t.id AND m.disposition IN ('included','partially_included')
      )
      AND (i.state IN ('draft','approved') OR NOT EXISTS (
        SELECT 1 FROM invoice_commercial_source_manifest m WHERE m.invoice_id=i.id AND m.source_type='time'
          AND m.source_id=t.id AND m.disposition IN ('excluded','blocked')
      ))
    ORDER BY CASE WHEN i.state IN ('draft','approved') THEN 1 ELSE 0 END,
      i.created_at DESC,i.rowid DESC LIMIT 1)`;
}

/** Classify recorded minutes, independently of rounded or overridden invoice quantities.
 * The project KPI and its drill-down use this exact predicate with time_entry alias t. */
export function projectHourBillingStateSql(sqlite: DatabaseSync): string {
  return `CASE
    WHEN t.approval_state NOT IN ('approved','locked') OR EXISTS (
      SELECT 1 FROM record_correction_link r JOIN time_entry replacement ON replacement.id=r.correction_id
       WHERE r.record_type='time_entry' AND r.original_id=t.id AND replacement.approval_state IN ('approved','locked')
    ) THEN NULL
    WHEN ${EXTERNALLY_INVOICED_TIME_SQL} OR ${liveProjectHourInvoiceIdSql(true)} IS NOT NULL THEN 'hours_invoiced'
    WHEN t.billability_state IN ('pending','billable') AND NOT ${notBilledTimeSql('t')}
      AND NOT EXISTS (
        SELECT 1 FROM record_correction_link r JOIN time_entry replacement ON replacement.id=r.correction_id
         WHERE r.record_type='time_entry' AND r.original_id=t.id AND replacement.approval_state NOT IN ('rejected','void')
      )
      AND NOT EXISTS (SELECT 1 FROM project p WHERE p.id=t.project_id AND
        (p.billing_model='internal' OR (p.billing_model='all_in' AND p.fixed_price_minor IS NOT NULL)))
      AND (t.category<>'travel' OR COALESCE((
        SELECT policy.travel_client_billable FROM ${datedPolicyTable(sqlite)} policy
         WHERE policy.project_id=t.project_id AND policy.effective_from<=t.work_date
           AND (policy.effective_to IS NULL OR policy.effective_to>=t.work_date)
         ORDER BY policy.effective_from DESC,policy.version DESC LIMIT 1
      ),1) = 1)
      THEN 'hours_not_invoiced'
  END`;
}
