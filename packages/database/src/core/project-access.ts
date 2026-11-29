import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import { AccessDeniedError, ConflictError } from '../repository.ts';
import { assertLiveSession } from './authorization.ts';

export const SUPPLIER_RECOVERY_PROJECT_MESSAGE =
  'This project only carries invoices to a supplier: it takes no people, hours or expenses.';

/** Migration 0098 adds supplier_recovery_project; older schemas (migration tests) lack it. */
const recoveryTableSeen = new WeakMap<DatabaseSync, boolean>();
export function hasSupplierRecoveryTable(sqlite: DatabaseSync): boolean {
  let known = recoveryTableSeen.get(sqlite);
  if (known === undefined) {
    known = Boolean(
      sqlite
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='supplier_recovery_project'")
        .get(),
    );
    if (known) recoveryTableSeen.set(sqlite, known);
  }
  return known;
}

/** SQL condition " AND NOT EXISTS(...)" that leaves out supplier recovery projects ('' on old schemas). */
export function andNotRecoveryProject(sqlite: DatabaseSync, projectAlias: string): string {
  return hasSupplierRecoveryTable(sqlite)
    ? ` AND NOT EXISTS (SELECT 1 FROM supplier_recovery_project srp WHERE srp.project_id=${projectAlias}.id)`
    : '';
}

/** True for the technical project that carries invoices to a supplier (recharged expenses). */
export function isSupplierRecoveryProject(sqlite: DatabaseSync, projectId: string): boolean {
  if (!hasSupplierRecoveryTable(sqlite)) return false;
  return Boolean(
    sqlite.prepare('SELECT 1 FROM supplier_recovery_project WHERE project_id=?').get(projectId),
  );
}

/** Refuse people, hours and expenses on a supplier recovery project (billing only). */
export function assertOperationalProject(sqlite: DatabaseSync, projectId: string): void {
  if (isSupplierRecoveryProject(sqlite, projectId))
    throw new ConflictError(SUPPLIER_RECOVERY_PROJECT_MESSAGE);
}

type RecordDates =
  | 'current'
  | 'daily'
  | 'technical'
  | 'planning'
  | 'notification'
  | 'object'
  | 'time'
  | 'expense';
const occurrenceDates: Readonly<Record<RecordDates, readonly string[]>> = {
  current: [],
  daily: ['d.work_date'],
  technical: ['t.report_date'],
  time: ['t.work_date'],
  expense: ['e.spent_on'],
  planning: ['date(pa.starts_at)', 'date(COALESCE(pa.ends_at,pa.starts_at))'],
  notification: ['COALESCE((SELECT record_date FROM notification_source),scope_day.local_today)'],
  object: ['COALESCE((SELECT object_date FROM requested_project_object),scope_day.local_today)'],
};

export type WorkerOperationalProjectScope = Readonly<{
  withClause: string;
  predicate: string;
  parameters: readonly string[];
  withParameters: readonly string[];
  predicateParameters: readonly string[];
}>;

/** Internal query predicate for the fixed project alias `p`, before ORDER/LIMIT.
 * Current membership and supplier authority use one captured instant, converted
 * independently in each project timezone. It never falls back to a UTC date.
 */
export function workerOperationalProjectScope(
  sqlite: DatabaseSync,
  principal: Principal,
  recordDates: RecordDates = 'current',
  instant = new Date(),
  options: Readonly<{ ownHistory?: boolean }> = {},
): WorkerOperationalProjectScope {
  if (principal.role !== 'worker' || !Number.isFinite(instant.valueOf()))
    throw new AccessDeniedError('Current worker project access required');
  assertLiveSession(sqlite, principal, AccessDeniedError, instant.valueOf());
  const actor = sqlite.prepare('SELECT role,status FROM user WHERE id=?').get(principal.userId) as
    | { role: string; status: string }
    | undefined;
  if (!actor || actor.role !== 'worker' || actor.status !== 'active')
    throw new AccessDeniedError('Active account required');
  if (!Object.hasOwn(occurrenceDates, recordDates))
    throw new AccessDeniedError('Current worker project access required');
  // T19/T41: reading one's own history also covers a project that is closing
  // (its pay and invoices are still pending); closed/archived stay excluded.
  const statuses = options.ownHistory
    ? "('active','planned','paused','closing')"
    : "('active','planned','paused')";
  // T19: "End assignment" stores status='inactive' together with ends_on. For
  // one's OWN history such an ended membership still covers the dates up to
  // ends_on; an inactive row without an end date never grants anything.
  const historyDates = options.ownHistory ? occurrenceDates[recordDates] : [];
  const memberStatus = (alias: string) =>
    historyDates.length
      ? `(${alias}.status='active' OR (${alias}.status='inactive' AND ${alias}.ends_on IS NOT NULL))`
      : `${alias}.status='active'`;
  const timezones = sqlite
    .prepare(
      `SELECT DISTINCT p.timezone FROM project p
       JOIN project_member pm ON pm.project_id=p.id
       WHERE pm.user_id=? AND ${memberStatus('pm')}
         AND p.status IN ${statuses}`,
    )
    .all(principal.userId) as Array<{ timezone: string }>;
  const days: Array<readonly [string, string]> = [];
  for (const { timezone } of timezones) {
    try {
      if (typeof timezone !== 'string' || !timezone.trim()) continue;
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(instant);
      const part = (name: string) => parts.find((item) => item.type === name)?.value;
      const year = part('year');
      const month = part('month');
      const day = part('day');
      if (year && month && day) days.push([timezone, `${year}-${month}-${day}`]);
    } catch {
      // Invalid project timezone never acquires current access by guessing UTC.
    }
  }
  // T19: for reading one's OWN records, the assignment must cover the record's
  // date instead of today, so hours stay visible after the assignment ended.
  // Project status, timezone validity, live session and the supplier
  // coordinator's current grant are unchanged.
  const membershipConditions = historyDates.length
    ? historyDates
        .map(
          (date) =>
            `AND scope_pm.starts_on<=${date} AND (scope_pm.ends_on IS NULL OR scope_pm.ends_on>=${date})`,
        )
        .join('\n        ')
    : `AND scope_pm.starts_on<=scope_day.local_today
        AND (scope_pm.ends_on IS NULL OR scope_pm.ends_on>=scope_day.local_today)`;
  const supplierOccurrenceConditions = occurrenceDates[recordDates]
    .map((date) => `AND g.starts_on<=${date} AND (g.ends_on IS NULL OR g.ends_on>=${date})`)
    .join('\n');
  return {
    withClause: `WITH current_project_days(timezone,local_today) AS (${days.length ? `VALUES ${days.map(() => '(?,?)').join(',')}` : 'SELECT NULL,NULL WHERE 0'})`,
    predicate: `p.status IN ${statuses} AND EXISTS (
      SELECT 1 FROM current_project_days scope_day
      JOIN project_member scope_pm ON scope_pm.project_id=p.id
      WHERE scope_day.timezone=p.timezone AND scope_pm.user_id=?
        AND ${memberStatus('scope_pm')}
        ${membershipConditions}
        AND (
          NOT EXISTS (SELECT 1 FROM supplier_user_profile sp
                      WHERE sp.user_id=scope_pm.user_id AND sp.profile='supplier_coordinator')
          OR EXISTS (
            SELECT 1 FROM supplier_user_profile sp
            JOIN supplier_project_grant g ON g.supplier_id=sp.supplier_id
                                        AND g.coordinator_id=sp.user_id
            JOIN supplier s ON s.id=sp.supplier_id
            WHERE sp.user_id=scope_pm.user_id AND sp.profile='supplier_coordinator'
              AND g.project_id=p.id AND g.status='active' AND s.status='active'
              AND g.starts_on<=scope_day.local_today
              AND (g.ends_on IS NULL OR g.ends_on>=scope_day.local_today)
              ${supplierOccurrenceConditions}
          )
        )
    )`,
    parameters: [...days.flat(), principal.userId],
    withParameters: days.flat(),
    predicateParameters: [principal.userId],
  };
}
