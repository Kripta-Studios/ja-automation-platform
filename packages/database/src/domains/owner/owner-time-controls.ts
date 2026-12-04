import type { DatabaseSync } from 'node:sqlite';
import { isStrictIsoCalendarDate } from '@ja/billing-engine';
import { PERIOD_REPORT_TEMPLATE_VERSION, type Principal } from '@ja/domain';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { V3Repository } from '../../v3-repository.ts';
import { validateEffectiveTimeEntry } from '../time/time-entry-repository.ts';
import { OwnerRecordManagement } from './owner-record-management.ts';

/**
 * Owner request 2026-12-04 (BBS Mexico): approved hours that were invoiced outside the
 * platform leave the billing queue without erasing the worker's time, and the Owner can
 * correct approved hours that are not on an invoice in one audited step.
 *
 * "Invoiced outside the system" sets billability_state='non_billable' (every billing query
 * excludes it); the append-only audit event keeps the reason and the external reference.
 * The worker's hours, pay and reports are unchanged.
 */

type TimeRow = {
  id: string;
  project_id: string;
  worker_id: string;
  work_date: string;
  category: string;
  minutes: number;
  activity_summary: string;
  start_time: string | null;
  end_time: string | null;
  break_minutes: number | null;
  approval_state: string;
  billability_state: string;
  invoice_id: string | null;
  billing_status: string;
  billing_lock_id: string | null;
  locked_at: string | null;
  finance_approved_by: string | null;
  finance_approved_at: string | null;
  version: number;
} & Record<string, string | number | null>;

export type ExternalInvoiceMark = Readonly<{
  reason: string;
  reference: string | null;
  markedAt: string;
  markedByName: string | null;
}>;

export type OwnerTimeControlStatus = Readonly<{
  externalInvoice: ExternalInvoiceMark | null;
  canMarkExternal: boolean;
  markExternalBlock: string | null;
  canRevertExternal: boolean;
  canOwnerEdit: boolean;
  ownerEditBlock: string | null;
  canOwnerManage: boolean;
  ownerManageBlock: string | null;
}>;

export type OwnerTimeEditInput = Readonly<{
  timeEntryId: string;
  version: number;
  reason: string;
  workDate: string;
  category: string;
  minutes: number;
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number | null;
  summary: string;
}>;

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

const TIME_CATEGORIES = ['regular', 'overtime', 'travel', 'standby'];
const fail = (message: string): never => {
  throw new ValidationError(message);
};

function cleanReason(value: string): string {
  const reason = String(value ?? '').trim();
  if (reason.length < 3 || reason.length > 2000)
    throw new ValidationError('A reason between 3 and 2000 characters is required');
  return reason;
}

export class OwnerTimeControls {
  private readonly sqlite: DatabaseSync;
  private readonly records: OwnerRecordManagement;
  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
    this.records = new OwnerRecordManagement(sqlite);
  }

  private assertOwnerOrFinance(principal: Principal): void {
    const user = this.sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(principal.userId) as { role: string; status: string } | undefined;
    if (
      !['owner_admin', 'finance_admin'].includes(principal.role) ||
      user?.role !== principal.role ||
      user.status !== 'active'
    )
      throw new AccessDeniedError('Owner or Finance role required');
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
  }

  private row(id: string): TimeRow {
    const row = this.sqlite.prepare('SELECT * FROM time_entry WHERE id=?').get(id) as
      | TimeRow
      | undefined;
    if (!row) throw new ValidationError('Time entry not found');
    return row;
  }

  /** The latest mark/undo decides; a mark counts only while the entry is still non-billable. */
  private externalMark(row: TimeRow): ExternalInvoiceMark | null {
    const event = this.sqlite
      .prepare(
        `SELECT e.action,e.reason,e.metadata_json,e.occurred_at,u.name actor_name
           FROM audit_event e LEFT JOIN user u ON u.id=e.actor_id
          WHERE e.entity_type='time_entry' AND e.entity_id=?
            AND e.action IN ('time.external_invoice_mark','time.external_invoice_revert')
          ORDER BY e.occurred_at DESC, e.rowid DESC LIMIT 1`,
      )
      .get(row.id) as
      | {
          action: string;
          reason: string | null;
          metadata_json: string | null;
          occurred_at: string;
          actor_name: string | null;
        }
      | undefined;
    if (!event || event.action !== 'time.external_invoice_mark') return null;
    if (
      row.billability_state !== 'non_billable' ||
      !['approved', 'locked'].includes(row.approval_state)
    )
      return null;
    let reference: string | null = null;
    try {
      const metadata = JSON.parse(event.metadata_json ?? '{}') as { reference?: unknown };
      reference =
        typeof metadata.reference === 'string' && metadata.reference ? metadata.reference : null;
    } catch {
      reference = null;
    }
    return {
      reason: event.reason ?? '',
      reference,
      markedAt: event.occurred_at,
      markedByName: event.actor_name,
    };
  }

  /** Billing links that keep approved time out of reach of these actions. */
  private billingBlock(row: TimeRow): string | null {
    if (row.approval_state !== 'approved') return 'Only approved hours can be changed here.';
    if (row.invoice_id) return 'These hours are on an invoice. Void the invoice first.';
    if (row.billing_lock_id || row.billing_status !== 'unlocked' || row.locked_at)
      return 'These hours are locked in a billing draft. Discard or finish the draft first.';
    if (
      this.sqlite
        .prepare(
          `SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
            WHERE source.source_type='time' AND source.source_id=?
              AND invoice.state NOT IN ('void','cancelled','superseded') LIMIT 1`,
        )
        .get(row.id)
    )
      return 'These hours are on an invoice. Void the invoice first.';
    if (
      this.sqlite
        .prepare(
          `SELECT 1 FROM record_correction_link link JOIN time_entry correction ON correction.id=link.correction_id
            WHERE link.record_type='time_entry' AND link.original_id=?
              AND correction.approval_state NOT IN ('rejected','void') LIMIT 1`,
        )
        .get(row.id)
    )
      return 'A correction of these hours is open. Finish or withdraw it first.';
    return null;
  }

  private ownerEditBlock(row: TimeRow): string | null {
    const billing = this.billingBlock(row);
    if (billing) return billing;
    if (
      this.sqlite
        .prepare(
          "SELECT 1 FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id WHERE rs.source_type='time_entry' AND rs.source_id=? AND pr.state='final' LIMIT 1",
        )
        .get(row.id)
    )
      return 'These hours are in a final period report. Manage the report first.';
    return this.settlementBlock(row, row.work_date);
  }

  private settlementBlock(row: TimeRow, workDate: string): string | null {
    if (
      this.sqlite
        .prepare(
          `SELECT 1 FROM compensation_settlement WHERE worker_id=? AND project_id=?
            AND period_start<=? AND period_end>=? AND state IN ('settled','paid') LIMIT 1`,
        )
        .get(row.worker_id, row.project_id, workDate, workDate)
    )
      return 'These hours are in a worker pay settlement. Adjust the settlement first.';
    return null;
  }

  /** Hours moved to another day must not land in a closed report or a settled pay period. */
  private newDateBlock(row: TimeRow, workDate: string): string | null {
    if (
      this.sqlite
        .prepare(
          `SELECT 1 FROM period_report WHERE project_id=? AND state='final'
            AND period_start<=? AND period_end>=? LIMIT 1`,
        )
        .get(row.project_id, workDate, workDate)
    )
      return 'These hours are in a final period report. Manage the report first.';
    return this.settlementBlock(row, workDate);
  }

  status(principal: Principal, timeEntryId: string): OwnerTimeControlStatus {
    this.assertOwnerOrFinance(principal);
    const row = this.row(timeEntryId);
    const externalInvoice = this.externalMark(row);
    const billing = this.billingBlock(row);
    const markExternalBlock =
      billing ??
      (row.billability_state === 'non_billable'
        ? externalInvoice
          ? 'These hours are already marked as invoiced outside the system.'
          : 'These hours are already non-billable.'
        : null);
    const isOwner = principal.role === 'owner_admin';
    const ownerEditBlock = isOwner ? this.ownerEditBlock(row) : 'Owner administration required';
    const ownerManageBlock = isOwner
      ? this.records.managementBlock('time_entry', row)
      : 'Owner administration required';
    return {
      externalInvoice,
      canMarkExternal: markExternalBlock === null,
      markExternalBlock,
      canRevertExternal: Boolean(externalInvoice) && billing === null,
      canOwnerEdit: isOwner && ownerEditBlock === null,
      ownerEditBlock,
      canOwnerManage: isOwner && ownerManageBlock === null && row.approval_state !== 'void',
      ownerManageBlock,
    };
  }

  markInvoicedExternally(
    principal: Principal,
    input: { timeEntryId: string; version: number; reason: string; reference?: string | null },
  ) {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.assertOwnerOrFinance(principal);
      const reason = cleanReason(input.reason);
      const reference = String(input.reference ?? '').trim();
      if (reference.length > 200)
        throw new ValidationError('The external invoice reference can have up to 200 characters');
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version)
        throw new ConflictError('These hours changed. Reload before continuing.');
      const blocked = this.billingBlock(row);
      if (blocked) throw new ConflictError(blocked);
      if (row.billability_state === 'non_billable')
        throw new ConflictError('These hours are already non-billable.');
      const timestamp = new Date().toISOString();
      const changed = this.sqlite
        .prepare(
          `UPDATE time_entry SET billability_state='non_billable',
              finance_approved_by=COALESCE(finance_approved_by,?),
              finance_approved_at=COALESCE(finance_approved_at,?),
              billable_minutes=NULL,client_rate_minor=NULL,
              updated_at=?,version=version+1
            WHERE id=? AND version=? AND approval_state='approved' AND invoice_id IS NULL
              AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(principal.userId, timestamp, timestamp, row.id, row.version);
      if (changed.changes !== 1)
        throw new ConflictError('These hours changed. Reload before continuing.');
      recordAuditEvent(this.sqlite, principal, 'time.external_invoice_mark', 'time_entry', row.id, {
        projectId: row.project_id,
        workerId: row.worker_id,
        workDate: row.work_date,
        minutes: row.minutes,
        reason,
        reference: reference || null,
        actorRole: principal.role,
        // The undo restores these: the billability and whether this mark closed Finance review.
        setFinanceApprovedBy: row.finance_approved_by === null,
        setFinanceApprovedAt: row.finance_approved_at === null,
        before: {
          billabilityState: row.billability_state,
          financeApprovedBy: row.finance_approved_by,
          financeApprovedAt: row.finance_approved_at,
          version: row.version,
        },
        after: { billabilityState: 'non_billable', version: row.version + 1 },
      });
      return { id: row.id, version: row.version + 1 };
    });
  }

  revertInvoicedExternally(
    principal: Principal,
    input: { timeEntryId: string; version: number; reason: string },
  ) {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.assertOwnerOrFinance(principal);
      const reason = cleanReason(input.reason);
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version)
        throw new ConflictError('These hours changed. Reload before continuing.');
      if (!this.externalMark(row))
        throw new ConflictError('These hours are not marked as invoiced outside the system.');
      const blocked = this.billingBlock(row);
      if (blocked) throw new ConflictError(blocked);
      const restore = this.markRestore(row.id);
      const timestamp = new Date().toISOString();
      const changed = this.sqlite
        .prepare(
          `UPDATE time_entry SET billability_state=?,
              finance_approved_by=CASE WHEN ? THEN NULL ELSE finance_approved_by END,
              finance_approved_at=CASE WHEN ? THEN NULL ELSE finance_approved_at END,
              updated_at=?,version=version+1
            WHERE id=? AND version=? AND billability_state='non_billable' AND invoice_id IS NULL
              AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(
          restore.billabilityState,
          restore.clearFinanceApprovedBy ? 1 : 0,
          restore.clearFinanceApprovedAt ? 1 : 0,
          timestamp,
          row.id,
          row.version,
        );
      if (changed.changes !== 1)
        throw new ConflictError('These hours changed. Reload before continuing.');
      recordAuditEvent(
        this.sqlite,
        principal,
        'time.external_invoice_revert',
        'time_entry',
        row.id,
        {
          projectId: row.project_id,
          workerId: row.worker_id,
          workDate: row.work_date,
          minutes: row.minutes,
          reason,
          actorRole: principal.role,
          before: {
            billabilityState: 'non_billable',
            financeApprovedBy: row.finance_approved_by,
            financeApprovedAt: row.finance_approved_at,
            version: row.version,
          },
          after: {
            billabilityState: restore.billabilityState,
            financeApprovedBy: restore.clearFinanceApprovedBy ? null : row.finance_approved_by,
            financeApprovedAt: restore.clearFinanceApprovedAt ? null : row.finance_approved_at,
            version: row.version + 1,
          },
        },
      );
      return { id: row.id, version: row.version + 1 };
    });
  }

  /**
   * What the undo restores, from the latest mark's audit event: the billability before the
   * mark (pending or billable) and whether the mark itself closed the Finance review. Marks
   * recorded before these fields existed fall back to billable with Finance review kept.
   */
  private markRestore(timeEntryId: string): {
    billabilityState: 'pending' | 'billable';
    clearFinanceApprovedBy: boolean;
    clearFinanceApprovedAt: boolean;
  } {
    const event = this.sqlite
      .prepare(
        `SELECT metadata_json FROM audit_event
          WHERE entity_type='time_entry' AND entity_id=? AND action='time.external_invoice_mark'
          ORDER BY occurred_at DESC, rowid DESC LIMIT 1`,
      )
      .get(timeEntryId) as { metadata_json: string | null } | undefined;
    let metadata: {
      before?: { billabilityState?: unknown };
      setFinanceApprovedBy?: unknown;
      setFinanceApprovedAt?: unknown;
    } = {};
    try {
      const parsed = JSON.parse(event?.metadata_json ?? '{}') as unknown;
      if (parsed && typeof parsed === 'object') metadata = parsed as typeof metadata;
    } catch {
      metadata = {};
    }
    return {
      billabilityState: metadata.before?.billabilityState === 'pending' ? 'pending' : 'billable',
      clearFinanceApprovedBy: metadata.setFinanceApprovedBy === true,
      clearFinanceApprovedAt: metadata.setFinanceApprovedAt === true,
    };
  }

  /** Owner edits approved, not-invoiced hours in place; approval and billability stay. */
  editApprovedTime(principal: Principal, input: OwnerTimeEditInput) {
    return runImmediateTransaction(this.sqlite, 'owner-time-controls', () => {
      this.records.assertOwner(principal);
      const reason = cleanReason(input.reason);
      const row = this.row(input.timeEntryId);
      if (row.version !== input.version)
        throw new ConflictError('These hours changed. Reload before continuing.');
      const blocked = this.ownerEditBlock(row);
      if (blocked) throw new ConflictError(blocked);
      if (!isStrictIsoCalendarDate(input.workDate)) throw new ValidationError('Enter a valid date');
      // The Owner may move hours outside the worker's assignment window, as in the regular
      // Owner time edit (updateTimeEntry: assertEffectiveMembership with the Owner bypass).
      if (input.workDate !== row.work_date) {
        const dateBlocked = this.newDateBlock(row, input.workDate);
        if (dateBlocked) throw new ConflictError(dateBlocked);
      }
      if (!TIME_CATEGORIES.includes(input.category) && input.category !== row.category)
        throw new ValidationError('Choose a valid time category');
      if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 1440)
        throw new ValidationError('Enter hours greater than 0 and no more than 24');
      const summary = String(input.summary ?? '').trim();
      if (summary.length > 5000)
        throw new ValidationError('Enter a summary of up to 5000 characters');
      const startTime = input.startTime || null;
      const endTime = input.endTime || null;
      const breakMinutes = startTime && endTime ? (input.breakMinutes ?? 0) : null;
      validateEffectiveTimeEntry(this.sqlite, fail, {
        id: row.id,
        workerId: row.worker_id,
        workDate: input.workDate,
        minutes: input.minutes,
        startTime,
        endTime,
        breakMinutes,
      });
      const after = {
        work_date: input.workDate,
        category: input.category,
        minutes: input.minutes,
        start_time: startTime,
        end_time: endTime,
        break_minutes: breakMinutes,
        activity_summary: summary,
      };
      const before = {
        work_date: row.work_date,
        category: row.category,
        minutes: row.minutes,
        start_time: row.start_time,
        end_time: row.end_time,
        break_minutes: row.break_minutes,
        activity_summary: row.activity_summary,
      };
      const changedFields = (Object.keys(after) as Array<keyof typeof after>).filter(
        (key) => (after[key] ?? null) !== (before[key] ?? null),
      );
      if (!changedFields.length) throw new ValidationError('Nothing changed');
      if (
        after.work_date !== before.work_date &&
        this.sqlite
          .prepare('SELECT 1 FROM crew_shared_expense_allocation WHERE time_entry_id=? LIMIT 1')
          .get(row.id)
      )
        throw new ConflictError(
          'This crew time is linked to an allocated receipt; its work date cannot change',
        );
      const timestamp = new Date().toISOString();
      const result = this.sqlite
        .prepare(
          `UPDATE time_entry SET work_date=?,category=?,minutes=?,start_time=?,end_time=?,break_minutes=?,
              activity_summary=?,billable_minutes=NULL,client_rate_minor=NULL,compensation_amount_minor=NULL,
              internal_cost_minor=NULL,updated_at=?,version=version+1
            WHERE id=? AND version=? AND approval_state='approved' AND invoice_id IS NULL
              AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(
          after.work_date,
          after.category,
          after.minutes,
          after.start_time,
          after.end_time,
          after.break_minutes,
          after.activity_summary,
          timestamp,
          row.id,
          row.version,
        );
      if (result.changes !== 1)
        throw new ConflictError('These hours changed. Reload before continuing.');
      // Draft period reports that include these hours, or cover their new date, are rebuilt,
      // as for other Owner changes.
      const reports = this.sqlite
        .prepare(
          `SELECT DISTINCT pr.project_id,pr.period_start,pr.period_end
             FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id
            WHERE rs.source_type='time_entry' AND rs.source_id=? AND pr.state<>'final'
           UNION
           SELECT DISTINCT pr.project_id,pr.period_start,pr.period_end FROM period_report pr
            WHERE pr.project_id=? AND pr.state<>'final' AND pr.period_start<=? AND pr.period_end>=?`,
        )
        .all(row.id, row.project_id, after.work_date, after.work_date) as Array<{
        project_id: string;
        period_start: string;
        period_end: string;
      }>;
      const v3 = new V3Repository(this.sqlite);
      for (const report of reports) {
        const period = {
          projectId: String(report.project_id),
          periodStart: String(report.period_start),
          periodEnd: String(report.period_end),
          templateVersion: PERIOD_REPORT_TEMPLATE_VERSION,
        };
        v3.refreshPeriodReports(principal, period);
        v3.enqueueJob(
          'period_close_report',
          `owner-time-edit:${row.id}:${row.version}:${report.period_start}:${report.period_end}`,
          period,
        );
      }
      recordAuditEvent(this.sqlite, principal, 'time.owner_edit', 'time_entry', row.id, {
        projectId: row.project_id,
        workerId: row.worker_id,
        reason,
        changedFields,
        before: { ...before, version: row.version },
        after: { ...after, version: row.version + 1 },
        refreshedReports: reports,
      });
      return { id: row.id, version: row.version + 1, changedFields };
    });
  }
}
