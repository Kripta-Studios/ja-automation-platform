import type { DatabaseSync } from 'node:sqlite';

/**
 * R5 (plan 10, section 6.1): one schedule-aware answer to "on which days was this person
 * expected on this project, and did he send hours / a daily report?". Used by the automatic
 * missing-hours reminder (unchanged behaviour), the "Missing" list and the auto "Done" of
 * typed messages, so they can never disagree.
 *
 * A day is expected when: the project is active and inside its dates, an active assignment of
 * an active worker covers the day, the project schedule has minutes on that weekday, the
 * person's workday mask allows it, and the person is not unavailable for the whole day.
 */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;
const DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u;

/**
 * Time that answers a "send your hours" reminder: anything already sent to a
 * reviewer. A draft alone keeps the reminder open (it is not sent yet), and a
 * returned entry has its own "changes requested" notice.
 */
export const SENT_TIME_STATES = "('submitted','approved','locked','needs_changes')";

export function nextDate(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function dateDayIndex(value: string): number {
  // Assignment masks use the conventional Monday-first seven-day layout.
  return (new Date(`${value}T00:00:00.000Z`).getUTCDay() + 6) % 7;
}

type LocalDateTime = Readonly<{
  date: string;
  minutes: number;
}>;

function localDateTimeAt(instant: string, timezone: string): LocalDateTime | null {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(instant));
    const values = new Map(parts.map((part) => [part.type, part.value]));
    const date = `${values.get('year')}-${values.get('month')}-${values.get('day')}`;
    const hour = Number(values.get('hour'));
    const minute = Number(values.get('minute'));
    const second = Number(values.get('second'));
    if (
      !DATE_PATTERN.test(date) ||
      !Number.isInteger(hour) ||
      !Number.isInteger(minute) ||
      !Number.isInteger(second) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59 ||
      second < 0 ||
      second > 59
    )
      return null;
    return { date, minutes: hour * 60 + minute + (second > 0 ? 1 : 0) / 60 };
  } catch {
    return null;
  }
}

function validDateTime(value: string): boolean {
  return DATE_TIME_PATTERN.test(value) && Number.isFinite(Date.parse(value));
}

export function isFullDayUnavailable(
  sqlite: DatabaseSync,
  workerId: string,
  workDate: string,
  timezone: string,
): boolean {
  const followingDate = nextDate(workDate);
  const rows = sqlite
    .prepare(
      "SELECT starts_at,ends_at FROM worker_availability WHERE worker_id=? AND availability='unavailable'",
    )
    .all(workerId) as Array<{ starts_at: string; ends_at: string }>;
  return rows.some((row) => {
    if (!validDateTime(row.starts_at) || !validDateTime(row.ends_at)) return false;
    const localStart = localDateTimeAt(row.starts_at, timezone);
    const localEnd = localDateTimeAt(row.ends_at, timezone);
    if (!localStart || !localEnd) return false;

    // Availability is stored as an instant, while a workday is a configured
    // calendar date.  Suppress a reminder only when the unavailable window
    // covers the complete local date.  The UTC-boundary check preserves the
    // date-only ranges emitted by the existing availability form when its
    // server-side timezone differs from the project timezone.
    const localFullDay =
      (localStart.date < workDate || (localStart.date === workDate && localStart.minutes <= 0)) &&
      (localEnd.date > workDate ||
        (localEnd.date === workDate && localEnd.minutes >= 23 * 60 + 59));
    if (localFullDay) return true;

    const startUtc = new Date(row.starts_at).toISOString();
    const endUtc = new Date(row.ends_at).toISOString();
    const startUtcDate = startUtc.slice(0, 10);
    const endUtcDate = endUtc.slice(0, 10);
    const startUtcTime = startUtc.slice(11, 19);
    const endUtcTime = endUtc.slice(11, 19);
    return (
      startUtcDate === workDate &&
      startUtcTime === '00:00:00' &&
      ((endUtcDate === workDate && endUtcTime >= '23:59:00') ||
        (endUtcDate === followingDate && endUtcTime === '00:00:00'))
    );
  });
}

type ExpectedAssignment = Readonly<{
  project_id: string;
  user_id: string;
  workday_mask: string | null;
  timezone: string;
  monday_minutes: number;
  tuesday_minutes: number;
  wednesday_minutes: number;
  thursday_minutes: number;
  friday_minutes: number;
  saturday_minutes: number;
  sunday_minutes: number;
}>;

export type ExpectedWorkDay = Readonly<{
  projectId: string;
  workerId: string;
  date: string;
  /** Hours in a sent state (submitted, sent back, approved, locked). A draft is not sent. */
  hoursSent: boolean;
  /** A daily report in a sent state for that project and day. */
  reportSent: boolean;
}>;

export type ExpectedWorkQuery = Readonly<{
  projectId?: string;
  projectIds?: readonly string[];
  workerId?: string;
  from: string;
  to: string;
}>;

const MAX_RANGE_DAYS = 93;

function validDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Every expected (project, worker, day) in the range, oldest first. */
export function expectedWorkDays(
  sqlite: DatabaseSync,
  query: ExpectedWorkQuery,
): ExpectedWorkDay[] {
  if (!validDate(query.from) || !validDate(query.to) || query.to < query.from)
    throw new Error('Expected work needs an ISO date range');
  const rows: ExpectedWorkDay[] = [];
  let date = query.from;
  for (let guard = 0; date <= query.to; guard += 1) {
    if (guard >= MAX_RANGE_DAYS) throw new Error('Expected work range is too long');
    rows.push(...expectedOnDate(sqlite, date, query));
    date = nextDate(date);
  }
  return rows;
}

function expectedOnDate(
  sqlite: DatabaseSync,
  workDate: string,
  query: ExpectedWorkQuery,
): ExpectedWorkDay[] {
  const clauses: string[] = [];
  const extra: string[] = [];
  if (query.projectId) {
    clauses.push(' AND p.id=?');
    extra.push(query.projectId);
  }
  if (query.projectIds) {
    if (!query.projectIds.length) return [];
    clauses.push(` AND p.id IN (${query.projectIds.map(() => '?').join(',')})`);
    extra.push(...query.projectIds);
  }
  if (query.workerId) {
    clauses.push(' AND pm.user_id=?');
    extra.push(query.workerId);
  }
  const assignments = sqlite
    .prepare(
      `SELECT pm.project_id,pm.user_id,pm.workday_mask,p.timezone,
              s.monday_minutes,s.tuesday_minutes,s.wednesday_minutes,
              s.thursday_minutes,s.friday_minutes,s.saturday_minutes,s.sunday_minutes
         FROM project_member pm
         JOIN project p ON p.id=pm.project_id
         JOIN user u ON u.id=pm.user_id
         JOIN schedule s ON s.id=(
           SELECT current_schedule.id FROM schedule current_schedule
            WHERE current_schedule.project_id=p.id
              AND current_schedule.effective_from<=?
              AND (current_schedule.effective_to IS NULL OR current_schedule.effective_to>=?)
            ORDER BY current_schedule.effective_from DESC,current_schedule.id DESC LIMIT 1
         )
        WHERE p.status='active'${clauses.join('')}
          AND u.role='worker' AND u.status='active'
          AND pm.status='active' AND pm.starts_on<=?
          AND (pm.ends_on IS NULL OR pm.ends_on>=?)
          AND (p.start_date IS NULL OR p.start_date<=?)
          AND (p.planned_end_date IS NULL OR p.planned_end_date>=?)
          AND (p.actual_end_date IS NULL OR p.actual_end_date>=?)
        ORDER BY pm.project_id,pm.user_id,pm.starts_on DESC,pm.id DESC`,
    )
    .all(
      workDate,
      workDate,
      ...extra,
      workDate,
      workDate,
      workDate,
      workDate,
      workDate,
    ) as ExpectedAssignment[];

  const seen = new Set<string>();
  const day = dateDayIndex(workDate);
  const out: ExpectedWorkDay[] = [];
  for (const assignment of assignments) {
    const key = `${assignment.project_id}:${assignment.user_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const scheduleMinutes = [
      assignment.monday_minutes,
      assignment.tuesday_minutes,
      assignment.wednesday_minutes,
      assignment.thursday_minutes,
      assignment.friday_minutes,
      assignment.saturday_minutes,
      assignment.sunday_minutes,
    ][day];
    if (!Number.isInteger(scheduleMinutes) || (scheduleMinutes ?? 0) <= 0) continue;
    if (assignment.workday_mask !== null) {
      if (!/^[01]{7}$/u.test(assignment.workday_mask)) continue;
      if (assignment.workday_mask[day] !== '1') continue;
    }
    if (isFullDayUnavailable(sqlite, assignment.user_id, workDate, assignment.timezone)) continue;
    const hoursSent = Boolean(
      sqlite
        .prepare(
          `SELECT 1 FROM time_entry
            WHERE project_id=? AND worker_id=? AND work_date=?
              AND approval_state IN ${SENT_TIME_STATES} LIMIT 1`,
        )
        .get(assignment.project_id, assignment.user_id, workDate),
    );
    const reportSent = Boolean(
      sqlite
        .prepare(
          `SELECT 1 FROM daily_report
            WHERE project_id=? AND worker_id=? AND work_date=?
              AND approval_state IN ${SENT_TIME_STATES} LIMIT 1`,
        )
        .get(assignment.project_id, assignment.user_id, workDate),
    );
    out.push({
      projectId: assignment.project_id,
      workerId: assignment.user_id,
      date: workDate,
      hoursSent,
      reportSent,
    });
  }
  return out;
}
