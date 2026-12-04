import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import { recordAuditEvent } from '../../core/audit.ts';

/*
 * The "invoiced outside the system" mark as read by pricing, corrections and record management.
 * Kept apart from owner-time-controls.ts (which re-exports it) so that low-level modules
 * (time-entry-repository, v3-repository, owner-record-management) can import it without a
 * module cycle through repository.ts.
 */

/**
 * SQL condition: the time entry aliased `t` is currently marked "invoiced outside the system":
 * still approved and non-billable, and its latest mark/undo audit event is a mark. An Owner
 * reopen records an automatic undo, so a later approval never revives an old mark.
 * Per diem/allowance pricing skips those days (billed outside), and percentage pay counts
 * them as eligible client labor (they were billed, just not here).
 * Uses the audit_entity_time_idx index (entity_type, entity_id, occurred_at).
 */
export const EXTERNALLY_INVOICED_TIME_SQL = `(t.approval_state IN ('approved','locked') AND t.billability_state='non_billable' AND (
  SELECT e.action FROM audit_event e
   WHERE e.entity_type='time_entry' AND e.entity_id=t.id
     AND e.action IN ('time.external_invoice_mark','time.external_invoice_revert')
   ORDER BY e.occurred_at DESC, e.rowid DESC LIMIT 1
) = 'time.external_invoice_mark')`;

/** True when the time entry is currently marked "invoiced outside the system". */
export function isExternallyInvoiced(sqlite: DatabaseSync, timeEntryId: string): boolean {
  return Boolean(
    sqlite
      .prepare(`SELECT 1 FROM time_entry t WHERE t.id=? AND ${EXTERNALLY_INVOICED_TIME_SQL}`)
      .get(timeEntryId),
  );
}

/**
 * Inside an open transaction: when the time entry is currently marked "invoiced outside the
 * system", end the mark with an automatic undo audit event (used when the Owner reopens it).
 */
export function autoRevertExternalInvoiceMark(
  sqlite: DatabaseSync,
  principal: Principal,
  timeEntryId: string,
  reason: string,
): boolean {
  const row = sqlite
    .prepare(
      `SELECT t.id,t.project_id,t.worker_id,t.work_date,t.minutes,t.version FROM time_entry t
        WHERE t.id=? AND ${EXTERNALLY_INVOICED_TIME_SQL}`,
    )
    .get(timeEntryId) as
    | {
        id: string;
        project_id: string;
        worker_id: string;
        work_date: string;
        minutes: number;
        version: number;
      }
    | undefined;
  if (!row) return false;
  recordAuditEvent(sqlite, principal, 'time.external_invoice_revert', 'time_entry', row.id, {
    projectId: row.project_id,
    workerId: row.worker_id,
    workDate: row.work_date,
    minutes: row.minutes,
    reason: `Reopened as draft: ${reason}`,
    autoRevert: true,
    actorRole: principal.role,
    before: { billabilityState: 'non_billable', version: row.version },
  });
  return true;
}
