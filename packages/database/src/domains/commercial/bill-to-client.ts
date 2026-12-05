import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, type Principal } from '@ja/domain';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';

/**
 * "Billed to the client" per person on a project (item 30, plan 10 section 7; migration 0104
 * `project_member.bill_to_client`, 1 = billed = the behaviour before R3).
 *
 * A person switched off (a crew chief, a trainee) is paid and costed as usual, but none of
 * his hours, and none of his client per diem / allowances, ever go on a client invoice or
 * into "Ready to invoice". The rule is applied when reading: `time_entry.billability_state`
 * is never rewritten, so switching back on restores everything that was not invoiced, and
 * every entry of the assignment's dates follows the switch, whatever its origin (also offline
 * drafts synced later). Hours already on an issued invoice never change.
 *
 * The switch belongs to one assignment row (its starts_on .. ends_on dates). To bill a person
 * from a date only, end the assignment and start a new one with its own switch.
 */

/**
 * SQL condition: the time row `alias` (with project_id, worker_id, work_date) belongs to an
 * assignment switched to "Not billed to the client". Callers add `invoice_id IS NULL` when
 * hours already invoiced must keep their history.
 */
export function notBilledTimeSql(alias: string): string {
  return `EXISTS (SELECT 1 FROM project_member nb_member
     WHERE nb_member.project_id=${alias}.project_id AND nb_member.user_id=${alias}.worker_id
       AND nb_member.bill_to_client=0 AND nb_member.starts_on<=${alias}.work_date
       AND (nb_member.ends_on IS NULL OR nb_member.ends_on>=${alias}.work_date))`;
}

/** The condition for queries that read `time_entry` without an alias. */
export const NOT_BILLED_TIME_ENTRY_SQL = notBilledTimeSql('time_entry');

/** Not yet invoiced time of not-billed people on one project and period (ids only). */
export function notBilledUninvoicedTimeIds(
  sqlite: DatabaseSync,
  projectId: string,
  periodStart: string,
  periodEnd: string,
): Set<string> {
  return new Set(
    (
      sqlite
        .prepare(
          `SELECT t.id FROM time_entry t
            WHERE t.project_id=? AND t.work_date BETWEEN ? AND ? AND t.invoice_id IS NULL
              AND ${notBilledTimeSql('t')}`,
        )
        .all(projectId, periodStart, periodEnd) as Array<{ id: string }>
    ).map((row) => row.id),
  );
}

export type BillToClientImpact = Readonly<{
  /** Approved hours entries of the assignment's dates that are on no live invoice. */
  approvedEntries: number;
  approvedMinutes: number;
  /** Unissued invoices (draft / approved) holding some of those hours: they need a refresh. */
  draftInvoices: number;
}>;

type MemberRow = {
  id: string;
  project_id: string;
  user_id: string;
  starts_on: string;
  ends_on: string | null;
  bill_to_client: number;
  version: number;
};

function memberRow(sqlite: DatabaseSync, assignmentId: string): MemberRow | undefined {
  return sqlite
    .prepare(
      'SELECT id,project_id,user_id,starts_on,ends_on,bill_to_client,version FROM project_member WHERE id=?',
    )
    .get(assignmentId) as MemberRow | undefined;
}

/**
 * What the switch moves (plan 10 section 7.3: "the form says how many leave or enter billing
 * and asks once"). Read-only; Owner/Finance callers only (it reveals billing state).
 */
export function billToClientImpact(sqlite: DatabaseSync, assignmentId: string): BillToClientImpact {
  const member = memberRow(sqlite, assignmentId);
  if (!member) throw new ValidationError('Assignment not found');
  const live = `NOT EXISTS (SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
                  WHERE source.source_type='time' AND source.source_id=t.id
                    AND invoice.state IN ('issued','sent','partially_paid','paid','overdue','credited'))`;
  const scope = `t.project_id=? AND t.worker_id=? AND t.work_date>=? AND (? IS NULL OR t.work_date<=?)
      AND t.approval_state IN ('approved','locked') AND t.invoice_id IS NULL
      AND t.billability_state IN ('pending','billable') AND ${live}
      AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl
             JOIN time_entry replacement ON replacement.id=rcl.correction_id
            WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id
              AND replacement.approval_state IN ('approved','locked'))`;
  const args = [member.project_id, member.user_id, member.starts_on, member.ends_on, member.ends_on];
  const totals = sqlite
    .prepare(`SELECT COUNT(*) entries,COALESCE(SUM(t.minutes),0) minutes FROM time_entry t WHERE ${scope}`)
    .get(...args) as { entries: number; minutes: number };
  const drafts = sqlite
    .prepare(
      `SELECT COUNT(DISTINCT invoice.id) count FROM time_entry t
         JOIN invoice_source source ON source.source_type='time' AND source.source_id=t.id
         JOIN invoice ON invoice.id=source.invoice_id AND invoice.state IN ('draft','approved')
        WHERE ${scope}`,
    )
    .get(...args) as { count: number };
  return {
    approvedEntries: Number(totals.entries),
    approvedMinutes: Number(totals.minutes),
    draftInvoices: Number(drafts.count),
  };
}

/**
 * Owner / Finance: switch "Billed to the client" for one assignment. Audited as
 * `assignment.bill_to_client_change` (before, after, reason, what moved). Nothing on the
 * hours is rewritten; issued invoices keep their snapshot. A draft holding his hours turns
 * stale through its calculation fingerprint and is refreshed by the existing draft flow.
 */
export function setAssignmentBillToClient(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{
    projectId: string;
    assignmentId: string;
    version: number;
    billToClient: boolean;
    reason?: string | null;
  }>,
): { billToClient: boolean; version: number; impact: BillToClientImpact } {
  assertActiveAccount(sqlite, principal, AccessDeniedError);
  assertLiveSession(sqlite, principal, AccessDeniedError);
  if (!canManageBilling(principal) || !['owner_admin', 'finance_admin'].includes(principal.role))
    throw new AccessDeniedError('Owner or Finance role required');
  const reason = (input.reason ?? '').trim().replace(/\s+/gu, ' ');
  if (reason.length > 500) throw new ValidationError('Reason is too long');
  return runImmediateTransaction(sqlite, 'AssignmentBillToClient', () => {
    const row = memberRow(sqlite, input.assignmentId);
    if (!row || row.project_id !== input.projectId)
      throw new AccessDeniedError('Assignment is not on this project');
    if (Number(row.version) !== input.version)
      throw new ConflictError('Assignment changed before update');
    const before = Number(row.bill_to_client) === 1;
    const impact = billToClientImpact(sqlite, row.id);
    if (before === input.billToClient)
      return { billToClient: before, version: Number(row.version), impact };
    const changed = sqlite
      .prepare(
        'UPDATE project_member SET bill_to_client=?,updated_at=?,version=version+1 WHERE id=? AND version=?',
      )
      .run(input.billToClient ? 1 : 0, new Date().toISOString(), row.id, input.version);
    if (changed.changes !== 1) throw new ConflictError('Assignment changed before update');
    recordAuditEvent(sqlite, principal, 'assignment.bill_to_client_change', 'project_member', row.id, {
      projectId: row.project_id,
      workerId: row.user_id,
      before: { billToClient: before },
      after: { billToClient: input.billToClient },
      ...(reason ? { reason } : {}),
      approvedEntries: impact.approvedEntries,
      approvedMinutes: impact.approvedMinutes,
      draftInvoices: impact.draftInvoices,
    });
    return { billToClient: input.billToClient, version: Number(row.version) + 1, impact };
  });
}
