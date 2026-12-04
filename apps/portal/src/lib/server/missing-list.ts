import { expectedWorkDays, workerMessageSchemaReady } from '@ja/database';
import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';

/**
 * R5 "Missing" list (plan 10, section 6): who still owes hours (or, with the chip on, a daily
 * report) on which project and days. Built on expectedWorkDays, the same rule as the automatic
 * missing-hours reminder and the auto "Done" of messages, so the three never disagree.
 *
 * Who: owner, finance (with or without the back-office capability) and a project manager on
 * his own projects. The caller passes the project ids this viewer may see; a `project` that is
 * not among them answers an empty list, never data.
 * Range: the last 14 days up to yesterday (today is not missing yet). Dates are UTC calendar
 * days; projects far from UTC see "yesterday" move a few hours earlier or later.
 * No money in this payload: names, project names and dates only.
 */

export const MISSING_LIST_ROLES = ['owner_admin', 'finance_admin', 'project_manager'] as const;
const DEFAULT_DAYS = 14;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;

import type { MissingList, MissingRow } from '$lib/portal/missing-list-types';
export type { MissingList, MissingRow } from '$lib/portal/missing-list-types';

function shift(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function canSeeMissingList(principal: Pick<Principal, 'role'>): boolean {
  return (MISSING_LIST_ROLES as readonly string[]).includes(principal.role);
}

export function buildMissingList(
  sqlite: DatabaseSync,
  principal: Principal,
  options: Readonly<{
    visibleProjectIds: readonly string[];
    projectId?: string | null;
    reports?: boolean;
    today?: string;
  }>,
): MissingList {
  const today =
    options.today && DATE_PATTERN.test(options.today)
      ? options.today
      : new Date().toISOString().slice(0, 10);
  const to = shift(today, -1);
  const from = shift(today, -DEFAULT_DAYS);
  const reports = options.reports === true;
  const canMessage =
    (principal.role === 'owner_admin' || Boolean(principal.backOffice)) &&
    workerMessageSchemaReady(sqlite);
  const empty = (projectId: string | null): MissingList => ({
    from,
    to,
    projectId,
    reports,
    rows: [],
    canMessage,
  });
  if (!canSeeMissingList(principal)) return empty(null);
  const visible = new Set(options.visibleProjectIds.map(String));
  const requested = options.projectId ? String(options.projectId) : null;
  if (requested && !visible.has(requested)) return empty(null);
  const projectIds = requested ? [requested] : [...visible];
  if (!projectIds.length) return empty(requested);

  const days = expectedWorkDays(sqlite, { projectIds, from, to });
  const grouped = new Map<string, { workerId: string; projectId: string; hours: string[]; reports: string[] }>();
  for (const day of days) {
    const missingHours = !day.hoursSent;
    const missingReport = reports && day.hoursSent && !day.reportSent;
    if (!missingHours && !missingReport) continue;
    const key = `${day.workerId}:${day.projectId}`;
    const entry = grouped.get(key) ?? {
      workerId: day.workerId,
      projectId: day.projectId,
      hours: [],
      reports: [],
    };
    if (missingHours) entry.hours.push(day.date);
    if (missingReport) entry.reports.push(day.date);
    grouped.set(key, entry);
  }
  if (!grouped.size) return empty(requested);

  const names = new Map<string, string>();
  const nameOf = sqlite.prepare('SELECT name,email FROM user WHERE id=?');
  const projectNameOf = sqlite.prepare('SELECT name,project_number FROM project WHERE id=?');
  const projectNames = new Map<string, string>();
  const asked = workerMessageSchemaReady(sqlite)
    ? sqlite.prepare(
        `SELECT MAX(created_at) created_at FROM worker_message
          WHERE recipient_user_id=? AND project_id=? AND status='open'`,
      )
    : null;
  const rows: MissingRow[] = [...grouped.entries()].map(([key, entry]) => {
    if (!names.has(entry.workerId)) {
      const user = nameOf.get(entry.workerId) as { name?: string; email?: string } | undefined;
      names.set(entry.workerId, String(user?.name || user?.email || entry.workerId));
    }
    if (!projectNames.has(entry.projectId)) {
      const project = projectNameOf.get(entry.projectId) as
        | { name?: string; project_number?: string }
        | undefined;
      projectNames.set(entry.projectId, String(project?.name || project?.project_number || ''));
    }
    const askedRow = asked?.get(entry.workerId, entry.projectId) as
      | { created_at: string | null }
      | undefined;
    return {
      key,
      workerId: entry.workerId,
      workerName: names.get(entry.workerId)!,
      projectId: entry.projectId,
      projectName: projectNames.get(entry.projectId)!,
      hoursDays: entry.hours,
      reportDays: entry.reports,
      askedOn: askedRow?.created_at ? askedRow.created_at.slice(0, 10) : null,
    };
  });
  rows.sort(
    (a, b) =>
      a.workerName.localeCompare(b.workerName) ||
      a.projectName.localeCompare(b.projectName) ||
      a.key.localeCompare(b.key),
  );
  return { from, to, projectId: requested, reports, rows, canMessage };
}

/** Count of people with at least one missing day (Home tile for the back office). */
export function missingPeopleCount(list: MissingList): number {
  return new Set(list.rows.map((row) => row.workerId)).size;
}
