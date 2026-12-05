import { storedAuditReason } from '../../core/optional-audit-reason.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import {
  assertOperationalProject,
  workerOperationalProjectScope,
} from '../../core/project-access.ts';
import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { newId, type Principal } from '@ja/domain';
import { isSupplierCoordinator, isSupplierTimeEntry } from '../workforce/supplier-access.ts';
import { isExternallyInvoiced } from '../owner/owner-time-external-mark.ts';

type ErrorFactory = (message: string) => never;

export type TimeEntryInput = Readonly<{
  projectId: string;
  workDate: string;
  category: string;
  activityCode?: string;
  minutes: number;
  summary: string;
  site?: string;
  startTime?: string;
  endTime?: string;
  breakMinutes?: number;
}>;

export type TimeEntryUpdateInput = Readonly<{
  id: string;
  version: number;
  workDate?: string;
  category?: string;
  activityCode?: string;
  minutes?: number;
  summary?: string;
  site?: string;
  /** Explicit null removes a previously saved interval and switches to duration-only entry. */
  startTime?: string | null;
  endTime?: string | null;
  breakMinutes?: number | null;
}>;

export type TimeEntryDecision = 'approved' | 'needs_changes' | 'rejected';

export type TimeEntryCorrectionInput = Readonly<{
  originalId: string;
  requestId: string;
  reason: string;
  patch?: Readonly<{
    workDate?: string;
    category?: string;
    activityCode?: string;
    minutes?: number;
    summary?: string;
    site?: string;
    startTime?: string | null;
    endTime?: string | null;
    breakMinutes?: number | null;
  }>;
}>;

export type TimeEntryRepositoryDependencies = Readonly<{
  sqlite: DatabaseSync;
  transaction: <T>(work: () => T) => T;
  assertActive: (principal: Principal) => void;
  assertReadable: (principal: Principal) => void;
  assertCanReview: (principal: Principal, projectId: string) => void;
  /**
   * Additional caller-specific authorization for own layout copying and
   * non-Worker own time. Canonical Worker writes enforce live project-local
   * membership and supplier grants directly inside their write transaction.
   */
  assertOwnTimeAccess?: (principal: Principal, projectId: string, workDate: string) => void;
  /**
   * Optional live authorization for a coordinator recording a canonical time
   * entry on behalf of another worker.  The ordinary portal repository does
   * not provide this capability, so its worker-ownership invariant remains
   * the default.
   */
  assertDelegatedTimeAccess?: (
    principal: Principal,
    workerId: string,
    projectId: string,
    workDate: string,
  ) => void;
  recordDelegatedTimeEntry?: (
    principal: Principal,
    timeEntryId: string,
    workerId: string,
    projectId: string,
    workDate: string,
  ) => void;
  /** Supplier-specific authority for editing the actor's own unsubmitted correction. */
  assertCanEditCorrectionDraft?: (principal: Principal, timeEntryId: string) => void;
  audit: (
    principal: Principal,
    action: string,
    entityType: string,
    entityId: string,
    details: unknown,
  ) => void;
  assertDate: (value: string, field: string) => void;
  assertText: (value: string, field: string, max?: number) => string;
  shiftIsoDate: (value: string, days: number) => string;
  now: () => string;
  errors: Readonly<{
    accessDenied: ErrorFactory;
    conflict: ErrorFactory;
    validation: ErrorFactory;
  }>;
}>;

export type EffectiveTimeEntry = Readonly<{
  id?: string;
  workerId: string;
  workDate: string;
  minutes: number;
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number | null;
}>;

function parseClockMinutes(value: string, field: string, validationError: ErrorFactory): number {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
    throw validationError(`${field} must use strict HH:mm format`);
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

/**
 * Validate canonical time totals and intervals while the caller holds the
 * immediate write transaction. Every time-entry write path, including
 * offline sync, must pass through this function before mutating SQLite.
 */
export function validateEffectiveTimeEntry(
  sqlite: DatabaseSync,
  validationError: ErrorFactory,
  candidate: EffectiveTimeEntry,
): void {
  if (!Number.isInteger(candidate.minutes) || candidate.minutes < 0 || candidate.minutes > 1440)
    throw validationError('Minutes must be an integer from 0 to 1440');

  const startPresent = candidate.startTime !== null;
  const endPresent = candidate.endTime !== null;
  if (startPresent !== endPresent)
    throw validationError('Start and end time must be provided together');

  let candidateStartMinutes: number | undefined;
  let candidateEndMinutes: number | undefined;
  if (startPresent && endPresent) {
    candidateStartMinutes = parseClockMinutes(
      candidate.startTime as string,
      'Start time',
      validationError,
    );
    candidateEndMinutes = parseClockMinutes(
      candidate.endTime as string,
      'End time',
      validationError,
    );
    // End at or before start = overnight shift ending the next day (attributed
    // to the start date). Equal start and end is not a shift.
    if (candidateEndMinutes === candidateStartMinutes)
      throw validationError('End time must be later on the same day');
    if (candidateEndMinutes < candidateStartMinutes) candidateEndMinutes += 1440;
    const elapsedMinutes = candidateEndMinutes - candidateStartMinutes;
    if (
      candidate.breakMinutes === null ||
      !Number.isInteger(candidate.breakMinutes) ||
      candidate.breakMinutes < 0 ||
      candidate.breakMinutes > elapsedMinutes
    )
      throw validationError('Break minutes must be an integer within the shift');
    if (candidate.minutes !== elapsedMinutes - candidate.breakMinutes)
      throw validationError('Minutes must equal elapsed time less break minutes');
  } else if (
    candidate.breakMinutes !== null &&
    (!Number.isInteger(candidate.breakMinutes) || candidate.breakMinutes < 0)
  ) {
    throw validationError('Break minutes are invalid');
  }

  const aggregate = sqlite
    .prepare(
      `SELECT COALESCE(SUM(minutes),0) AS minutes
       FROM time_entry
       WHERE worker_id=? AND work_date=?
         AND approval_state NOT IN ('void','rejected')
         AND NOT EXISTS(
           SELECT 1 FROM record_correction_link rcl JOIN time_entry correction ON correction.id=rcl.correction_id
            WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id
              AND correction.approval_state<>'rejected'
         )
         AND (? IS NULL OR id<>?)`,
    )
    .get(candidate.workerId, candidate.workDate, candidate.id ?? null, candidate.id ?? null) as
    | { minutes: number }
    | undefined;
  const existingMinutes = Number(aggregate?.minutes ?? 0);
  if (existingMinutes + candidate.minutes > 1440)
    throw validationError('A worker cannot enter more than 1440 minutes per day');

  if (candidateStartMinutes === undefined || candidateEndMinutes === undefined) return;
  const existingRows = sqlite
    .prepare(
      `SELECT id,start_time,end_time,break_minutes,minutes
       FROM time_entry
       WHERE worker_id=? AND work_date=?
         AND approval_state NOT IN ('void','rejected')
         AND NOT EXISTS(
           SELECT 1 FROM record_correction_link rcl JOIN time_entry correction ON correction.id=rcl.correction_id
            WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id
              AND correction.approval_state<>'rejected'
         )
         AND (? IS NULL OR id<>?)`,
    )
    .all(
      candidate.workerId,
      candidate.workDate,
      candidate.id ?? null,
      candidate.id ?? null,
    ) as Array<{
    id: string;
    start_time: string | null;
    end_time: string | null;
    break_minutes: number | null;
    minutes: number;
  }>;
  for (const row of existingRows) {
    const rowHasStart = row.start_time !== null;
    const rowHasEnd = row.end_time !== null;
    if (rowHasStart !== rowHasEnd)
      throw validationError('An existing time entry has an incomplete interval');
    if (!rowHasStart) continue;
    const rowStart = parseClockMinutes(
      row.start_time as string,
      'Existing start time',
      validationError,
    );
    let rowEnd = parseClockMinutes(row.end_time as string, 'Existing end time', validationError);
    if (rowEnd === rowStart) throw validationError('An existing time entry has an invalid interval');
    if (rowEnd < rowStart) rowEnd += 1440;
    if (rowStart < candidateEndMinutes && rowEnd > candidateStartMinutes)
      throw validationError('Time intervals cannot overlap for the same worker and date');
  }
}

export class TimeEntryRepository {
  private readonly deps: TimeEntryRepositoryDependencies;

  constructor(deps: TimeEntryRepositoryDependencies) {
    this.deps = deps;
  }

  /**
   * Validate the effective time values while the caller's write transaction
   * holds SQLite's immediate write lock.  This is deliberately kept here,
   * beside every write path, so a second concurrent request cannot pass an
   * aggregate/interval check against the same pre-write snapshot.
   */
  private validateEffectiveEntry(candidate: {
    id?: string;
    workerId: string;
    workDate: string;
    minutes: number;
    startTime: string | null;
    endTime: string | null;
    breakMinutes: number | null;
  }): void {
    validateEffectiveTimeEntry(this.deps.sqlite, this.deps.errors.validation, candidate);
  }

  /**
   * Recheck the effective project assignment after the immediate transaction
   * begins.  PortalRepository performs the same preflight check before it
   * delegates here, but a captured Principal must not be trusted if an
   * assignment is revoked between that preflight and this mutation.
   */
  private assertEffectiveMembership(
    principal: Principal,
    projectId: string,
    workerId: string,
    workDate: string,
    ownerAdminBypass = false,
  ): void {
    if ((ownerAdminBypass || workerId !== principal.userId) && principal.role === 'owner_admin') {
      const owner = this.deps.sqlite
        .prepare('SELECT role,status FROM user WHERE id=?')
        .get(principal.userId);
      if (owner?.role !== 'owner_admin' || owner.status !== 'active')
        throw this.deps.errors.accessDenied('Owner administration required');
      try {
        assertLiveSession(this.deps.sqlite, principal, Error);
      } catch {
        throw this.deps.errors.accessDenied('Live authenticated session required');
      }
      return;
    }
    if (ownerAdminBypass && principal.role === 'finance_admin') {
      const finance = this.deps.sqlite
        .prepare('SELECT role,status FROM user WHERE id=?')
        .get(principal.userId);
      if (finance?.role !== 'finance_admin' || finance.status !== 'active')
        throw this.deps.errors.accessDenied('Finance administration required');
      try {
        assertLiveSession(this.deps.sqlite, principal, Error);
      } catch {
        throw this.deps.errors.accessDenied('Live authenticated session required');
      }
      return;
    }
    if (workerId !== principal.userId) {
      if (!this.deps.assertDelegatedTimeAccess)
        throw this.deps.errors.accessDenied('Time entry ownership required');
      this.deps.assertDelegatedTimeAccess(principal, workerId, projectId, workDate);
      return;
    }
    if (principal.role === 'worker') {
      // Own operational writes require live authority today in the project's
      // timezone and separately on the requested day. A future assignment can
      // be a different row from the one granting current access.
      const scope = workerOperationalProjectScope(
        this.deps.sqlite,
        principal,
        'time',
        new Date(this.deps.now()),
      );
      const assignment = this.deps.sqlite
        .prepare(
          `${scope.withClause},requested_time(project_id,work_date) AS (VALUES (?,?))
           SELECT 1 FROM requested_time t JOIN project p ON p.id=t.project_id
           WHERE ${scope.predicate} AND EXISTS (
             SELECT 1 FROM project_member pm
             WHERE pm.project_id=t.project_id AND pm.user_id=? AND pm.status='active'
               AND pm.starts_on<=t.work_date AND (pm.ends_on IS NULL OR pm.ends_on>=t.work_date)
           ) LIMIT 1`,
        )
        .get(
          ...scope.withParameters,
          projectId,
          workDate,
          ...scope.predicateParameters,
          principal.userId,
        );
      if (!assignment) throw this.deps.errors.accessDenied('Project assignment access required');
      return;
    }
    this.deps.assertOwnTimeAccess?.(principal, projectId, workDate);
    const currentDate = this.deps.now().slice(0, 10);
    const assignment = this.deps.sqlite
      .prepare(
        "SELECT 1 FROM project_member pm JOIN project p ON p.id=pm.project_id WHERE p.status IN ('active','planned','paused') AND pm.project_id=? AND pm.user_id=? AND pm.status='active' AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?) AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?) LIMIT 1",
      )
      .get(projectId, principal.userId, currentDate, currentDate, workDate, workDate);
    if (!assignment) throw this.deps.errors.accessDenied('Project assignment access required');
  }

  /**
   * Initial billability of a new time row (D3). Only a worker assignment is
   * billable work: a person whose assignments on that day are all
   * project-manager or supplier-coordinator scopes records the hours as
   * non-billable, so they are never charged to the client by default.
   */
  private initialBillability(projectId: string, workerId: string, workDate: string) {
    const billable = this.deps.sqlite
      .prepare(
        `SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active'
           AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?)
           AND assignment_role NOT IN ('project_manager','supplier_coordinator') LIMIT 1`,
      )
      .get(projectId, workerId, workDate, workDate);
    return billable ? 'pending' : 'non_billable';
  }

  /** Supplier coordinators record their technicians' hours, never their own (D3). */
  private assertNotSupplierCoordinatorOwnTime(principal: Principal, workerId: string): void {
    if (workerId === principal.userId && isSupplierCoordinator(this.deps.sqlite, workerId))
      throw this.deps.errors.accessDenied(
        'Supplier coordinators record their team hours in the supplier workspace',
      );
  }

  createTimeEntry(principal: Principal, input: TimeEntryInput) {
    return this.createTimeEntryForWorker(principal, principal.userId, input);
  }

  /**
   * Supplier workforce is the sole caller that may set a different subject.
   * The dependency above performs a fresh database authorization inside this
   * same write transaction; the audit actor stays the authenticated principal.
   */
  createTimeEntryForWorker(
    principal: Principal,
    workerId: string,
    input: TimeEntryInput,
    options: Readonly<{ allowExactDuplicate?: boolean }> = {},
  ) {
    this.deps.assertActive(principal);
    return this.deps.transaction(() => {
      // Keep authorization ahead of input validation so a revoked/stale
      // worker cannot use malformed values as a validation oracle.  This
      // checks both the current assignment and the object date; the timezone
      // lookup below is only data retrieval, not authorization.
      this.assertNotSupplierCoordinatorOwnTime(principal, workerId);
      // D5/T42: supplier staff hours are recorded by the supplier coordinator
      // (or the technician), never by a J&A project manager on their behalf.
      if (
        principal.role === 'project_manager' &&
        workerId !== principal.userId &&
        this.deps.sqlite.prepare('SELECT 1 FROM supplier_user_profile WHERE user_id=?').get(workerId)
      )
        throw this.deps.errors.accessDenied('Supplier staff hours are recorded by their coordinator');
      this.assertEffectiveMembership(principal, input.projectId, workerId, input.workDate);
      assertOperationalProject(this.deps.sqlite, input.projectId);
      this.deps.assertDate(input.workDate, 'Work date');
      if (!Number.isInteger(input.minutes) || input.minutes < 0 || input.minutes > 1440)
        throw this.deps.errors.validation('Minutes must be an integer from 0 to 1440');
      const assignment = this.deps.sqlite
        .prepare(
          "SELECT p.timezone FROM project_member pm JOIN project p ON p.id=pm.project_id WHERE p.status IN ('active','planned','paused') AND pm.project_id=? AND pm.user_id=? AND pm.status='active' AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)",
        )
        .get(input.projectId, workerId, input.workDate, input.workDate) as
        | { timezone: string }
        | undefined;
      if (!assignment) throw this.deps.errors.accessDenied('Active project assignment required');
      this.validateEffectiveEntry({
        workerId,
        workDate: input.workDate,
        minutes: input.minutes,
        startTime: input.startTime ?? null,
        endTime: input.endTime ?? null,
        breakMinutes: input.breakMinutes ?? null,
      });
      const category = this.deps.assertText(input.category, 'Category', 100);
      const activityCode = input.activityCode?.trim() || null;
      // Activity summary is optional operational context (owner decision 2026-11-16).
      const summary = (input.summary ?? '').trim();
      if (summary.length > 5000) throw this.deps.errors.validation('Activity summary is too long');
      const site = input.site?.trim() || null;
      const duplicate = this.deps.sqlite
        .prepare(
          `SELECT 1 FROM time_entry existing
           WHERE existing.project_id=? AND existing.worker_id=? AND existing.work_date=?
             AND existing.category=? AND existing.activity_code IS ?
             AND existing.minutes=? AND existing.activity_summary=? AND existing.site IS ?
             AND existing.start_time IS ? AND existing.end_time IS ?
             AND existing.break_minutes IS ?
             AND existing.approval_state NOT IN ('void','rejected')
             AND NOT EXISTS (
               SELECT 1 FROM record_correction_link link
               JOIN time_entry correction ON correction.id=link.correction_id
               WHERE link.record_type='time_entry' AND link.original_id=existing.id
                 AND correction.approval_state<>'rejected'
             ) LIMIT 1`,
        )
        .get(
          input.projectId,
          workerId,
          input.workDate,
          category,
          activityCode,
          input.minutes,
          summary,
          site,
          input.startTime ?? null,
          input.endTime ?? null,
          input.breakMinutes ?? null,
        );
      if (duplicate && !options.allowExactDuplicate)
        throw this.deps.errors.conflict('Identical time entry already exists');
      const id = newId();
      const timestamp = this.deps.now();
      this.deps.sqlite
        .prepare(
          'INSERT INTO time_entry(id,project_id,worker_id,work_date,category,activity_code,minutes,project_timezone,activity_summary,site,start_time,end_time,break_minutes,approval_state,billability_state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        )
        .run(
          id,
          input.projectId,
          workerId,
          input.workDate,
          category,
          activityCode,
          input.minutes,
          assignment.timezone,
          summary,
          site,
          input.startTime ?? null,
          input.endTime ?? null,
          input.breakMinutes ?? null,
          'draft',
          this.initialBillability(input.projectId, workerId, input.workDate),
          timestamp,
          timestamp,
        );
      if (workerId !== principal.userId)
        this.deps.recordDelegatedTimeEntry?.(
          principal,
          id,
          workerId,
          input.projectId,
          input.workDate,
        );
      this.deps.audit(principal, 'time.create', 'time_entry', id, {
        projectId: input.projectId,
        workerId,
        minutes: input.minutes,
      });
      return { id, version: 1 };
    });
  }

  /**
   * Round 2: a draft the supplier coordinator recorded for a technician stays the
   * coordinator's (he reviews and sends it with his "I have reviewed these hours" step);
   * the technician cannot send or discard it.
   */
  private assertNotCoordinatorRecordedDraft(principal: Principal, id: string, workerId: string) {
    if (principal.userId !== workerId) return;
    const recorder = this.deps.sqlite
      .prepare(
        `SELECT rec.recorded_by_user_id FROM supplier_time_entry_recorder rec WHERE rec.time_entry_id=?
         UNION ALL
         SELECT link.actor_user_id FROM record_correction_link link
           JOIN supplier_user_profile sp ON sp.user_id=link.actor_user_id AND sp.profile='supplier_coordinator'
          WHERE link.record_type='time_entry' AND link.correction_id=?
         LIMIT 1`,
      )
      .get(id, id) as { recorded_by_user_id: string } | undefined;
    if (recorder && recorder.recorded_by_user_id !== principal.userId)
      throw this.deps.errors.accessDenied('Supplier coordinator draft');
  }

  submitTime(
    principal: Principal,
    id: string,
    baseVersion: number,
    options: Readonly<{ onBehalfForInvoice?: boolean }> = {},
  ) {
    this.deps.assertActive(principal);
    return this.deps.transaction(() => {
      const current = this.deps.sqlite
        .prepare(
          'SELECT project_id,worker_id,work_date,minutes,start_time,end_time,break_minutes,approval_state,invoice_id,billing_status,billing_lock_id,locked_at,version FROM time_entry WHERE id=?',
        )
        .get(id) as
        | {
            project_id: string;
            worker_id: string;
            work_date: string;
            minutes: number;
            start_time: string | null;
            end_time: string | null;
            break_minutes: number | null;
            approval_state: string;
            invoice_id: string | null;
            billing_status: string;
            billing_lock_id: string | null;
            locked_at: string | null;
            version: number;
          }
        | undefined;
      if (!current) throw this.deps.errors.validation('Time entry not found');
      this.assertNotCoordinatorRecordedDraft(principal, id, current.worker_id);
      // Owner and Finance submit the audited correction drafts they created themselves.
      const ownerCorrection =
        (principal.role === 'owner_admin' || principal.role === 'finance_admin') &&
        Boolean(
          this.deps.sqlite
            .prepare(
              `SELECT 1 FROM record_correction_link
                WHERE record_type='time_entry' AND correction_id=? AND actor_user_id=?`,
            )
            .get(id, principal.userId),
        );
      this.assertEffectiveMembership(
        principal,
        current.project_id,
        current.worker_id,
        current.work_date,
        ownerCorrection ||
          principal.role === 'owner_admin' ||
          // Invoice preparation: Finance submits on the worker's behalf (owner decision
          // 2026-11-17). Only the audited approvePendingForInvoice path passes this flag.
          (options.onBehalfForInvoice === true && principal.role === 'finance_admin'),
      );
      if (
        current.invoice_id !== null ||
        current.billing_status !== 'unlocked' ||
        current.billing_lock_id !== null ||
        current.locked_at !== null
      )
        throw this.deps.errors.conflict('Time entry locked before submission');
      if (current.approval_state !== 'draft')
        throw this.deps.errors.conflict('Time entry is not a draft for submission');
      if (current.version !== baseVersion)
        throw this.deps.errors.conflict('Time entry changed before submission');
      this.validateEffectiveEntry({
        id,
        workerId: current.worker_id,
        workDate: current.work_date,
        minutes: current.minutes,
        startTime: current.start_time,
        endTime: current.end_time,
        breakMinutes: current.break_minutes,
      });
      const timestamp = this.deps.now();
      const result = this.deps.sqlite
        .prepare(
          `UPDATE time_entry SET approval_state='submitted',submitted_at=?,updated_at=?,version=version+1
             WHERE id=? AND worker_id=? AND approval_state='draft' AND version=? AND invoice_id IS NULL AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(timestamp, timestamp, id, current.worker_id, baseVersion);
      if (result.changes !== 1)
        throw this.deps.errors.conflict('Time entry changed before submission');
      this.deps.audit(principal, 'time.submit', 'time_entry', id, {
        baseVersion,
        workerId: current.worker_id,
        ...(options.onBehalfForInvoice ? { onBehalfOfWorker: true, origin: 'invoice_prep' } : {}),
      });
      return { id, version: baseVersion + 1 };
    });
  }

  /**
   * Invoice preparation: an Owner (or Finance) accepts reviewer-returned time exactly as
   * the worker recorded it. needs_changes → submitted, with an approval event and an
   * audit row; the caller then approves it through the normal operational path. Refused
   * while the worker has an open correction draft for the entry.
   */
  acceptReturnedTime(principal: Principal, id: string, baseVersion: number, reason: string, origin: 'invoice_prep' | 'project_review' = 'invoice_prep') {
    this.deps.assertActive(principal);
    if (!['owner_admin', 'finance_admin'].includes(principal.role))
      throw this.deps.errors.accessDenied('Owner or Finance role required');
    return this.deps.transaction(() => {
      const current = this.deps.sqlite
        .prepare(
          'SELECT project_id,worker_id,work_date,minutes,start_time,end_time,break_minutes,approval_state,invoice_id,billing_status,billing_lock_id,locked_at,version FROM time_entry WHERE id=?',
        )
        .get(id) as
        | {
            project_id: string;
            worker_id: string;
            work_date: string;
            minutes: number;
            start_time: string | null;
            end_time: string | null;
            break_minutes: number | null;
            approval_state: string;
            invoice_id: string | null;
            billing_status: string;
            billing_lock_id: string | null;
            locked_at: string | null;
            version: number;
          }
        | undefined;
      if (!current) throw this.deps.errors.validation('Time entry not found');
      this.assertEffectiveMembership(
        principal,
        current.project_id,
        current.worker_id,
        current.work_date,
        true,
      );
      if (current.approval_state !== 'needs_changes')
        throw this.deps.errors.conflict('Time entry is not returned for changes');
      if (current.version !== baseVersion)
        throw this.deps.errors.conflict('Time entry changed before acceptance');
      if (
        current.invoice_id !== null ||
        current.billing_status !== 'unlocked' ||
        current.billing_lock_id !== null ||
        current.locked_at !== null
      )
        throw this.deps.errors.conflict('Time entry locked before acceptance');
      if (
        this.deps.sqlite
          .prepare(
            `SELECT 1 FROM record_correction_link link JOIN time_entry correction ON correction.id=link.correction_id
              WHERE link.record_type='time_entry' AND link.original_id=? AND correction.approval_state NOT IN ('rejected','void') LIMIT 1`,
          )
          .get(id)
      )
        throw this.deps.errors.conflict('The worker is already correcting this time entry');
      this.validateEffectiveEntry({
        id,
        workerId: current.worker_id,
        workDate: current.work_date,
        minutes: current.minutes,
        startTime: current.start_time,
        endTime: current.end_time,
        breakMinutes: current.break_minutes,
      });
      const timestamp = this.deps.now();
      const result = this.deps.sqlite
        .prepare(
          `UPDATE time_entry SET approval_state='submitted',submitted_at=?,updated_at=?,version=version+1
             WHERE id=? AND approval_state='needs_changes' AND version=? AND invoice_id IS NULL AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL`,
        )
        .run(timestamp, timestamp, id, baseVersion);
      if (result.changes !== 1)
        throw this.deps.errors.conflict('Time entry changed before acceptance');
      this.deps.sqlite
        .prepare(
          'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(newId(), 'time', id, 'needs_changes', 'submitted', principal.userId, reason, timestamp);
      // No dedicated audit action exists without a registry migration: the reviewed
      // `time.submit` action records the acceptance with its origin and prior state.
      this.deps.audit(principal, 'time.submit', 'time_entry', id, {
        baseVersion,
        workerId: current.worker_id,
        fromState: 'needs_changes',
        acceptedAsIs: true,
        onBehalfOfWorker: true,
        origin,
        reason,
      });
      return { id, version: baseVersion + 1 };
    });
  }

  updateTimeEntry(principal: Principal, input: TimeEntryUpdateInput) {
    this.deps.assertActive(principal);
    return this.deps.transaction(() => {
      const current = this.deps.sqlite
        .prepare(
          'SELECT project_id,worker_id,work_date,category,activity_code,minutes,activity_summary,site,start_time,end_time,break_minutes,approval_state,submitted_at,invoice_id,billing_status,billing_lock_id,locked_at,version FROM time_entry WHERE id=?',
        )
        .get(input.id) as
        | {
            project_id: string;
            worker_id: string;
            work_date: string;
            category: string;
            activity_code: string | null;
            minutes: number;
            activity_summary: string;
            site: string | null;
            start_time: string | null;
            end_time: string | null;
            break_minutes: number | null;
            approval_state: string;
            submitted_at: string | null;
            invoice_id: string | null;
            billing_status: string;
            billing_lock_id: string | null;
            locked_at: string | null;
            version: number;
          }
        | undefined;
      if (!current) throw this.deps.errors.validation('Time entry not found');
      if (
        current.invoice_id ||
        current.billing_status !== 'unlocked' ||
        current.billing_lock_id ||
        current.locked_at ||
        current.submitted_at ||
        current.approval_state !== 'draft'
      )
        throw this.deps.errors.conflict('Only an unlocked never-submitted time draft can change');
      const linkedCorrection = Boolean(
        this.deps.sqlite
          .prepare(
            "SELECT 1 FROM record_correction_link WHERE record_type='time_entry' AND correction_id=? LIMIT 1",
          )
          .get(input.id),
      );
      if (linkedCorrection) {
        if (!this.deps.assertCanEditCorrectionDraft)
          throw this.deps.errors.conflict('A linked correction draft cannot be edited');
        this.deps.assertCanEditCorrectionDraft(principal, input.id);
      }
      const workDate = input.workDate ?? current.work_date;
      if (
        workDate !== current.work_date &&
        this.deps.sqlite
          .prepare('SELECT 1 FROM crew_shared_expense_allocation WHERE time_entry_id=? LIMIT 1')
          .get(input.id)
      )
        throw this.deps.errors.conflict(
          'This crew time is linked to an allocated receipt; its work date cannot change',
        );
      // A delegated correction must retain authority over the existing record
      // as well as any requested new date; otherwise a coordinator could move
      // an out-of-scope historical entry by guessing its id.
      this.assertEffectiveMembership(
        principal,
        current.project_id,
        current.worker_id,
        current.work_date,
        principal.role === 'owner_admin',
      );
      this.assertEffectiveMembership(
        principal,
        current.project_id,
        current.worker_id,
        workDate,
        principal.role === 'owner_admin',
      );
      if (input.workDate !== undefined) this.deps.assertDate(input.workDate, 'Work date');
      if (
        input.minutes !== undefined &&
        (!Number.isInteger(input.minutes) || input.minutes < 0 || input.minutes > 1440)
      )
        throw this.deps.errors.validation('Minutes must be an integer from 0 to 1440');
      if (
        input.breakMinutes !== undefined &&
        input.breakMinutes !== null &&
        (!Number.isInteger(input.breakMinutes) ||
          input.breakMinutes < 0 ||
          input.breakMinutes > 1440)
      )
        throw this.deps.errors.validation('Break minutes are invalid');

      const supplied = (field: keyof TimeEntryUpdateInput): boolean =>
        Object.prototype.hasOwnProperty.call(input, field);
      const minutes = input.minutes ?? current.minutes;
      const startTime = supplied('startTime') ? (input.startTime ?? null) : current.start_time;
      const endTime = supplied('endTime') ? (input.endTime ?? null) : current.end_time;
      const breakMinutes = supplied('breakMinutes')
        ? (input.breakMinutes ?? null)
        : current.break_minutes;
      this.deps.assertDate(workDate, 'Work date');
      this.validateEffectiveEntry({
        id: input.id,
        workerId: current.worker_id,
        workDate,
        minutes,
        startTime,
        endTime,
        breakMinutes,
      });
      const timestamp = this.deps.now();
      const result = this.deps.sqlite
        .prepare(
          `UPDATE time_entry SET work_date=COALESCE(?,work_date),category=COALESCE(?,category),
            activity_code=COALESCE(?,activity_code),minutes=COALESCE(?,minutes),
            activity_summary=COALESCE(?,activity_summary),site=COALESCE(?,site),
            start_time=?,end_time=?,break_minutes=?,updated_at=?,version=version+1
           WHERE id=? AND worker_id=? AND version=? AND invoice_id IS NULL AND billing_status='unlocked'
             AND approval_state='draft' AND submitted_at IS NULL AND billing_lock_id IS NULL AND locked_at IS NULL
             AND (?=1 OR NOT EXISTS(SELECT 1 FROM record_correction_link l WHERE l.record_type='time_entry' AND l.correction_id=time_entry.id))`,
        )
        .run(
          input.workDate ?? null,
          input.category?.trim() || null,
          input.activityCode?.trim() || null,
          input.minutes ?? null,
          // A supplied summary (even empty) replaces the note; omitted keeps it.
          input.summary === undefined ? null : input.summary.trim().slice(0, 5000),
          input.site?.trim() || null,
          startTime,
          endTime,
          breakMinutes,
          timestamp,
          input.id,
          current.worker_id,
          input.version,
          linkedCorrection ? 1 : 0,
        );
      if (result.changes !== 1)
        throw this.deps.errors.conflict('Time entry changed or cannot be edited');
      this.deps.audit(principal, 'time.update', 'time_entry', input.id, {
        version: input.version,
        workerId: current.worker_id,
        ...(linkedCorrection ? { correctionDraft: true } : {}),
      });
      return { id: input.id, version: input.version + 1 };
    });
  }

  /**
   * Creates a new canonical draft and immutable link; it never rewrites the
   * reviewed row.  Delegated callers pass through the same live scope check as
   * create/update/submit, so the actor remains the coordinator and the worker
   * remains the time subject.
   */
  createCorrectionDraft(principal: Principal, input: TimeEntryCorrectionInput) {
    this.deps.assertActive(principal);
    const requestId = this.deps.assertText(input.requestId, 'Correction request', 200);
    const reason = String(input.reason ?? '').trim();
    if (reason.length > 2000) throw this.deps.errors.validation('The note must be 2000 characters or fewer');
    const patch = input.patch ?? {};
    const allowedFields = new Set([
      'workDate',
      'category',
      'activityCode',
      'minutes',
      'summary',
      'site',
      'startTime',
      'endTime',
      'breakMinutes',
    ]);
    for (const [key, value] of Object.entries(patch)) {
      if (!allowedFields.has(key))
        throw this.deps.errors.validation('Correction field is not allowed');
      if (value === undefined) continue;
      if (key === 'minutes' || key === 'breakMinutes') {
        if (key === 'breakMinutes' && value === null) continue;
        if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 1440)
          throw this.deps.errors.validation('Minutes must be an integer from 0 to 1440');
      } else if (
        !(value === null && ['startTime', 'endTime'].includes(key)) &&
        typeof value !== 'string'
      )
        throw this.deps.errors.validation('Correction field is not allowed');
    }
    const payloadHash = createHash('sha256')
      .update(
        JSON.stringify({
          originalId: input.originalId,
          requestId,
          reason,
          patch,
          actorUserId: principal.userId,
        }),
      )
      .digest('hex');
    return this.deps.transaction(() => {
      const original = this.deps.sqlite
        .prepare(
          `SELECT id,project_id,worker_id,work_date,category,activity_code,minutes,project_timezone,
                  activity_summary,site,start_time,end_time,break_minutes,approval_state,invoice_id,
                  billing_status,billing_lock_id,locked_at,version
             FROM time_entry WHERE id=?`,
        )
        .get(input.originalId) as
        | {
            id: string;
            project_id: string;
            worker_id: string;
            work_date: string;
            category: string;
            activity_code: string | null;
            minutes: number;
            project_timezone: string;
            activity_summary: string;
            site: string | null;
            start_time: string | null;
            end_time: string | null;
            break_minutes: number | null;
            approval_state: string;
            invoice_id: string | null;
            billing_status: string;
            billing_lock_id: string | null;
            locked_at: string | null;
            version: number;
          }
        | undefined;
      if (!original) throw this.deps.errors.validation('Original time entry not found');
      // T21 (round 2): a correction uses the canonical categories (Work, Overtime, Travel,
      // Standby); an entry already stored with a legacy category may keep it.
      if (
        typeof patch.category === 'string' &&
        patch.category !== original.category &&
        !['regular', 'overtime', 'travel', 'standby'].includes(patch.category)
      )
        throw this.deps.errors.validation('Choose a valid time category');
      this.assertEffectiveMembership(
        principal,
        original.project_id,
        original.worker_id,
        original.work_date,
      );
      const parent = this.deps.sqlite
        .prepare(
          "SELECT original_id FROM record_correction_link WHERE record_type='time_entry' AND correction_id=?",
        )
        .get(original.id) as { original_id: string } | undefined;
      const canonicalOriginalId = parent?.original_id ?? original.id;
      const attempts = this.deps.sqlite
        .prepare(
          `SELECT rcl.correction_id,rcl.request_id,rcl.request_payload_sha256,correction.approval_state
             FROM record_correction_link rcl JOIN time_entry correction ON correction.id=rcl.correction_id
            WHERE rcl.record_type='time_entry' AND rcl.original_id=?`,
        )
        .all(canonicalOriginalId) as Array<{
        correction_id: string;
        request_id: string;
        request_payload_sha256: string;
        approval_state: string;
      }>;
      const prior = attempts.find((attempt) => attempt.request_id === requestId);
      if (prior && prior.approval_state !== 'rejected') {
        if (prior.request_payload_sha256 !== payloadHash)
          throw this.deps.errors.conflict('Correction request conflicts with prior replay');
        return { id: prior.correction_id, correctionId: prior.correction_id, replayed: true };
      }
      if (
        attempts.some(
          (attempt) =>
            attempt.approval_state !== 'rejected' && attempt.correction_id !== original.id,
        )
      )
        throw this.deps.errors.conflict('A correction draft already exists for this time entry');
      if (!['approved', 'needs_changes'].includes(original.approval_state))
        throw this.deps.errors.conflict(
          'Only approved or reviewer-returned time can create a correction draft',
        );
      if (
        original.invoice_id ||
        original.billing_status !== 'unlocked' ||
        original.billing_lock_id ||
        original.locked_at
      )
        throw this.deps.errors.conflict(
          'Financially finalized time requires an explicit adjustment',
        );
      // Hours marked "invoiced outside the system" would return to billing through an
      // approved (billable) correction: the Owner must make them billable again first.
      if (
        isExternallyInvoiced(this.deps.sqlite, original.id) ||
        isExternallyInvoiced(this.deps.sqlite, canonicalOriginalId)
      )
        throw this.deps.errors.conflict(
          'These hours are marked as invoiced outside the system. Make them billable again first.',
        );
      const workDate = patch.workDate ?? original.work_date;
      const minutes = patch.minutes ?? original.minutes;
      const startTime = patch.startTime === undefined ? original.start_time : patch.startTime;
      const endTime = patch.endTime === undefined ? original.end_time : patch.endTime;
      const breakMinutes =
        patch.breakMinutes === undefined ? original.break_minutes : patch.breakMinutes;
      this.deps.assertDate(workDate, 'Work date');
      if (workDate !== original.work_date) {
        this.assertEffectiveMembership(
          principal,
          original.project_id,
          original.worker_id,
          workDate,
        );
        const workerAssignment = this.deps.sqlite
          .prepare(
            "SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active' AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?) LIMIT 1",
          )
          .get(original.project_id, original.worker_id, workDate, workDate);
        if (!workerAssignment)
          throw this.deps.errors.accessDenied(
            'Worker assignment does not cover corrected work date',
          );
      }
      if (patch.category !== undefined) this.deps.assertText(patch.category, 'Category', 100);
      // The activity note is optional everywhere (owner decision); a corrected
      // empty note clears it, a long one is rejected.
      const patchSummary =
        patch.summary === undefined ? undefined : String(patch.summary).trim();
      if (patchSummary !== undefined && patchSummary.length > 5000)
        throw this.deps.errors.validation('Activity summary is too long');
      const effectivePatch: Record<string, unknown> = {
        workDate,
        minutes,
        startTime,
        endTime,
        breakMinutes,
        category:
          patch.category === undefined
            ? original.category
            : this.deps.assertText(patch.category, 'Category', 100),
        summary: patchSummary === undefined ? original.activity_summary : patchSummary,
        activityCode: patch.activityCode ?? original.activity_code,
        site: patch.site ?? original.site,
      };
      if (
        !Object.keys(patch).some((key) => {
          const originalValue = (
            {
              workDate: original.work_date,
              category: original.category,
              activityCode: original.activity_code,
              minutes: original.minutes,
              summary: original.activity_summary,
              site: original.site,
              startTime: original.start_time,
              endTime: original.end_time,
              breakMinutes: original.break_minutes,
            } as Record<string, unknown>
          )[key];
          const normalized = (item: unknown) =>
            item === undefined || item === null || item === '' ? null : String(item).trim();
          return normalized(effectivePatch[key]) !== normalized(originalValue);
        })
      )
        throw this.deps.errors.validation(
          'Change at least one operational field before creating a correction',
        );
      const correctionId = newId();
      const timestamp = this.deps.now();
      if (parent && original.approval_state === 'needs_changes') {
        const superseded = this.deps.sqlite
          .prepare(
            "UPDATE time_entry SET approval_state='rejected',updated_at=?,version=version+1 WHERE id=? AND approval_state='needs_changes'",
          )
          .run(timestamp, original.id);
        if (superseded.changes !== 1)
          throw this.deps.errors.conflict('Returned correction changed before retry');
        this.deps.sqlite
          .prepare(
            `INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at)
             VALUES(?,?,?,?,?,?,?,?)`,
          )
          .run(
            newId(),
            'time',
            original.id,
            'needs_changes',
            'rejected',
            principal.userId,
            `Superseded by append-only correction retry ${correctionId}`,
            timestamp,
          );
      }
      this.deps.sqlite
        .prepare(
          `INSERT INTO time_entry(id,project_id,worker_id,work_date,category,activity_code,minutes,project_timezone,
             activity_summary,site,start_time,end_time,break_minutes,approval_state,billability_state,billing_status,
             created_at,updated_at,version)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'draft',?,'unlocked',?,?,1)`,
        )
        .run(
          correctionId,
          original.project_id,
          original.worker_id,
          workDate,
          patch.category === undefined
            ? original.category
            : this.deps.assertText(patch.category, 'Category', 100),
          patch.activityCode ?? original.activity_code,
          minutes,
          original.project_timezone,
          patchSummary === undefined ? original.activity_summary : patchSummary,
          patch.site ?? original.site,
          startTime,
          endTime,
          breakMinutes,
          this.initialBillability(original.project_id, original.worker_id, workDate),
          timestamp,
          timestamp,
        );
      const deployment = this.deps.sqlite
        .prepare('SELECT tenant_id FROM deployment_identity WHERE singleton=1')
        .get() as { tenant_id: string } | undefined;
      if (!deployment) throw this.deps.errors.validation('Deployment identity is not configured');
      this.deps.sqlite
        .prepare(
          `INSERT INTO record_correction_link(
             id,tenant_id,record_type,original_id,correction_id,request_id,request_payload_sha256,
             actor_user_id,reason,created_at,correlation_id
           ) VALUES(?,?, 'time_entry',?,?,?,?,?,?,?,?)`,
        )
        .run(
          newId(),
          deployment.tenant_id,
          canonicalOriginalId,
          correctionId,
          requestId,
          payloadHash,
          principal.userId,
          storedAuditReason(reason, 3),
          timestamp,
          principal.correlationId ?? newId(),
        );
      this.validateEffectiveEntry({
        id: correctionId,
        workerId: original.worker_id,
        workDate,
        minutes,
        startTime,
        endTime,
        breakMinutes,
      });
      if (original.worker_id !== principal.userId)
        this.deps.recordDelegatedTimeEntry?.(
          principal,
          correctionId,
          original.worker_id,
          original.project_id,
          workDate,
        );
      this.deps.audit(principal, 'correction.create', 'time_entry', correctionId, {
        projectId: original.project_id,
        originalId: canonicalOriginalId,
        workerId: original.worker_id,
        reason,
      });
      return { id: correctionId, correctionId, originalId: canonicalOriginalId, version: 1 };
    });
  }

  deleteTime(principal: Principal, id: string, version: number) {
    this.deps.assertActive(principal);
    return this.deps.transaction(() => {
      const current = this.deps.sqlite
        .prepare(
          'SELECT project_id,worker_id,work_date,approval_state,invoice_id,billing_status,billing_lock_id FROM time_entry WHERE id=?',
        )
        .get(id) as
        | {
            project_id: string;
            worker_id: string;
            work_date: string;
            approval_state: string;
            invoice_id: string | null;
            billing_status: string | null;
            billing_lock_id: string | null;
          }
        | undefined;

      if (!current) throw this.deps.errors.validation('Time entry not found');
      this.assertNotCoordinatorRecordedDraft(principal, id, current.worker_id);
      this.assertEffectiveMembership(
        principal,
        current.project_id,
        current.worker_id,
        current.work_date,
        true,
      );
      if (
        this.deps.sqlite
          .prepare('SELECT 1 FROM crew_shared_expense_allocation WHERE time_entry_id=? LIMIT 1')
          .get(id)
      )
        throw this.deps.errors.conflict(
          'This crew time is linked to an allocated receipt and cannot be deleted',
        );
      if (
        current.invoice_id ||
        current.approval_state === 'locked' ||
        current.billing_status !== 'unlocked' ||
        current.billing_lock_id
      )
        throw this.deps.errors.conflict(
          'Locked or invoiced time is immutable and cannot be voided',
        );
      const correctionLink = this.deps.sqlite
        .prepare(
          "SELECT 1 FROM record_correction_link WHERE record_type='time_entry' AND correction_id=? LIMIT 1",
        )
        .get(id);
      if (correctionLink)
        throw this.deps.errors.conflict('Correction drafts are immutable and cannot be deleted');

      if (current.approval_state === 'draft') {
        const delegatedRecorder = this.deps.sqlite
          .prepare('SELECT 1 FROM supplier_time_entry_recorder WHERE time_entry_id=? LIMIT 1')
          .get(id);
        if (delegatedRecorder) {
          // Recorder provenance is append-only.  A delegated draft therefore
          // has a factual discard state instead of a physical delete that
          // would either violate the FK or erase the coordinator/subject link.
          const result = this.deps.sqlite
            .prepare(
              `UPDATE time_entry SET approval_state='void',updated_at=?,version=version+1
                 WHERE id=? AND version=? AND approval_state='draft' AND invoice_id IS NULL
                   AND billing_status='unlocked' AND billing_lock_id IS NULL`,
            )
            .run(this.deps.now(), id, version);
          if (result.changes !== 1)
            throw this.deps.errors.conflict('Time entry changed or cannot be discarded');
          this.deps.audit(principal, 'time.void', 'time_entry', id, {
            version,
            operation: 'discard_delegated_draft',
          });
        } else {
          const result = this.deps.sqlite
            .prepare(
              "DELETE FROM time_entry WHERE id=? AND version=? AND invoice_id IS NULL AND billing_status='unlocked' AND billing_lock_id IS NULL",
            )
            .run(id, version);
          if (result.changes !== 1)
            throw this.deps.errors.conflict('Time entry changed or cannot be deleted');
          this.deps.audit(principal, 'time.delete', 'time_entry', id, { version });
        }
      } else {
        // Any returned/submitted/approved time is already review history. It cannot be
        // silently removed by the worker's generic delete/void command; an
        // approved record uses PortalRepository's versioned correction-draft
        // lifecycle, and a submitted one must first be returned by review.
        throw this.deps.errors.conflict(
          'Returned, submitted, or approved time requires the reviewed correction path',
        );
      }
      return { success: true };
    });
  }

  operationalApproveTime(
    principal: Principal,
    id: string,
    decision: TimeEntryDecision,
    reason?: string,
  ) {
    this.deps.assertActive(principal);
    const reviewReason = reason?.trim() || undefined;
    if (decision !== 'approved' && !reviewReason)
      throw this.deps.errors.validation('A reason is required');
    this.deps.transaction(() => {
      // The project/state/version read must occur after BEGIN IMMEDIATE. A
      // separate SQLite connection can otherwise change a submitted row in
      // the pre-transaction window and leave a stale approval event/audit.
      const row = this.deps.sqlite
        .prepare('SELECT project_id,approval_state,version FROM time_entry WHERE id=?')
        .get(id) as { project_id: string; approval_state: string; version: number } | undefined;
      if (!row) throw this.deps.errors.validation('Time entry not found');
      if (isSupplierTimeEntry(this.deps.sqlite, id) && principal.role !== 'owner_admin')
        throw this.deps.errors.accessDenied(
          'Supplier workforce time can only be reviewed by an Owner',
        );
      this.deps.assertCanReview(principal, row.project_id);
      if (row.approval_state !== 'submitted')
        throw this.deps.errors.conflict('Time entry is not submitted');
      const timestamp = this.deps.now();
      const result = this.deps.sqlite
        .prepare(
          "UPDATE time_entry SET approval_state=?,approved_by=?,approved_at=?,updated_at=?,version=version+1 WHERE id=? AND approval_state='submitted' AND version=?",
        )
        .run(
          decision,
          decision === 'approved' ? principal.userId : null,
          decision === 'approved' ? timestamp : null,
          timestamp,
          id,
          row.version,
        );
      if (result.changes !== 1)
        throw this.deps.errors.conflict('Time entry changed or is not submitted');
      this.deps.sqlite
        .prepare(
          'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(
          newId(),
          'time',
          id,
          row.approval_state,
          decision,
          principal.userId,
          reviewReason ?? null,
          timestamp,
        );
      this.deps.audit(principal, `time.${decision}`, 'time_entry', id, {
        reason: reviewReason ?? null,
      });
    });
  }

  listOwnTime(principal: Principal) {
    this.deps.assertReadable(principal);
    return this.deps.sqlite
      .prepare(
        'SELECT t.id,t.project_id,t.work_date,t.category,t.activity_code,t.minutes,t.start_time,t.end_time,t.break_minutes,t.activity_summary,t.approval_state,t.billability_state,t.version,p.project_number,p.name project_name FROM time_entry t JOIN project p ON p.id=t.project_id WHERE t.worker_id=? ORDER BY t.work_date DESC,t.created_at DESC LIMIT 400',
      )
      .all(principal.userId);
  }

  listOwnTimeWeek(principal: Principal, weekStart: string) {
    this.deps.assertReadable(principal);
    this.deps.assertDate(weekStart, 'Week start');
    const weekEnd = this.deps.shiftIsoDate(weekStart, 6);
    return {
      weekStart,
      weekEnd,
      rows: this.deps.sqlite
        .prepare(
          "SELECT t.id,t.project_id,t.worker_id,t.work_date,t.category,t.activity_code,t.minutes,t.start_time,t.end_time,t.break_minutes,t.activity_summary,t.approval_state,t.billability_state,t.version,p.project_number,p.name project_name FROM time_entry t JOIN project p ON p.id=t.project_id WHERE t.worker_id=? AND t.work_date BETWEEN ? AND ? AND t.approval_state NOT IN ('rejected','void') AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN time_entry correction ON correction.id=rcl.correction_id WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id AND correction.approval_state NOT IN ('rejected','void')) ORDER BY t.work_date,t.created_at,t.id",
        )
        .all(principal.userId, weekStart, weekEnd),
    };
  }

  copyOwnTimeLayout(
    principal: Principal,
    sourceWeekStart: string,
    targetWeekStart: string,
  ): { created: number; skipped: number; sourceWeekStart: string; targetWeekStart: string } {
    this.deps.assertActive(principal);
    this.assertNotSupplierCoordinatorOwnTime(principal, principal.userId);
    this.deps.assertDate(sourceWeekStart, 'Source week start');
    this.deps.assertDate(targetWeekStart, 'Target week start');
    if (sourceWeekStart === targetWeekStart)
      throw this.deps.errors.validation('Source and target weeks must differ');
    const sourceWeekEnd = this.deps.shiftIsoDate(sourceWeekStart, 6);
    const sourceRows = this.deps.sqlite
      .prepare(
        "SELECT project_id,work_date,category,activity_code,activity_summary FROM time_entry t WHERE worker_id=? AND work_date BETWEEN ? AND ? AND approval_state NOT IN ('rejected','void') AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN time_entry correction ON correction.id=rcl.correction_id WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id AND correction.approval_state NOT IN ('rejected','void')) ORDER BY work_date,id",
      )
      .all(principal.userId, sourceWeekStart, sourceWeekEnd) as Array<{
      project_id: string;
      work_date: string;
      category: string;
      activity_code: string | null;
      activity_summary: string;
    }>;
    let created = 0;
    let skipped = 0;
    this.deps.transaction(() => {
      for (const row of sourceRows) {
        const offset = Math.round(
          (Date.parse(`${row.work_date}T00:00:00.000Z`) -
            Date.parse(`${sourceWeekStart}T00:00:00.000Z`)) /
            86_400_000,
        );
        if (offset < 0 || offset > 6) {
          skipped += 1;
          continue;
        }
        const targetDate = this.deps.shiftIsoDate(targetWeekStart, offset);
        const assignment = this.deps.sqlite
          .prepare(
            "SELECT p.timezone FROM project_member pm JOIN project p ON p.id=pm.project_id WHERE p.status IN ('active','planned','paused') AND pm.project_id=? AND pm.user_id=? AND pm.status='active' AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)",
          )
          .get(row.project_id, principal.userId, targetDate, targetDate) as
          | { timezone: string }
          | undefined;
        if (!assignment) {
          skipped += 1;
          continue;
        }
        // The source is the worker's own historical entry. Only the target
        // date needs current access; expired source grants must not abort the
        // entire batch or hide other eligible project layouts.
        this.deps.assertOwnTimeAccess?.(principal, row.project_id, targetDate);
        const duplicate = this.deps.sqlite
          .prepare(
            "SELECT 1 FROM time_entry WHERE worker_id=? AND project_id=? AND work_date=? AND category=? AND COALESCE(activity_code,'')=COALESCE(?,'') AND activity_summary=? AND approval_state NOT IN ('rejected','void') LIMIT 1",
          )
          .get(
            principal.userId,
            row.project_id,
            targetDate,
            row.category,
            row.activity_code,
            row.activity_summary,
          );
        if (duplicate) {
          skipped += 1;
          continue;
        }
        const id = newId();
        const nowValue = this.deps.now();
        this.deps.sqlite
          .prepare(
            'INSERT INTO time_entry(id,project_id,worker_id,work_date,category,activity_code,minutes,project_timezone,activity_summary,approval_state,billability_state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
          )
          .run(
            id,
            row.project_id,
            principal.userId,
            targetDate,
            row.category,
            row.activity_code,
            0,
            assignment.timezone,
            row.activity_summary,
            'draft',
            this.initialBillability(row.project_id, principal.userId, targetDate),
            nowValue,
            nowValue,
          );
        created += 1;
      }
      this.deps.audit(
        principal,
        'time.copy_layout',
        'time_entry',
        `${sourceWeekStart}:${targetWeekStart}`,
        {
          sourceWeekStart,
          targetWeekStart,
          created,
          skipped,
          valuesCopied: false,
        },
      );
    });
    return { created, skipped, sourceWeekStart, targetWeekStart };
  }
}
