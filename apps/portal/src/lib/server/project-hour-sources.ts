import type { DatabaseSync } from 'node:sqlite';
import { projectCalendarDate } from '@ja/database';

export const hubLiveTime = `approval_state NOT IN ('rejected','void')
  AND NOT EXISTS (
    SELECT 1 FROM record_correction_link rcl
      JOIN time_entry correction ON correction.id=rcl.correction_id
     WHERE rcl.record_type='time_entry'
       AND ((rcl.original_id=t.id AND correction.approval_state='approved')
         OR (rcl.correction_id=t.id AND correction.approval_state<>'approved'
           -- Since migration 83 a sent correction rejects its original: keep the correction.
           AND NOT EXISTS (SELECT 1 FROM time_entry superseded WHERE superseded.id=rcl.original_id AND superseded.approval_state IN ('rejected','void')))))`;
export const clientLiveTime = `t.approval_state NOT IN ('rejected','void')
  AND NOT EXISTS (
    SELECT 1 FROM record_correction_link rcl
      JOIN time_entry correction ON correction.id=rcl.correction_id
     WHERE rcl.record_type='time_entry'
       AND ((rcl.original_id=t.id AND correction.approval_state='approved')
         OR (rcl.correction_id=t.id AND correction.approval_state<>'approved')))`;

export type HourSourceRange =
  | 'client_all'
  | 'client_month'
  | 'client_waiting'
  | 'project_all'
  | 'project_month'
  | 'project_draft'
  | 'project_waiting'
  | 'project_sent_back';

export function projectHourSources(
  sqlite: DatabaseSync,
  projectId: string,
  timezone: string,
  params: URLSearchParams,
) {
  const range = params.get('hourDetail') as HourSourceRange | null;
  if (
    !range ||
    ![
      'client_all',
      'client_month',
      'client_waiting',
      'project_all',
      'project_month',
      'project_draft',
      'project_waiting',
      'project_sent_back',
    ].includes(range)
  )
    return null;
  const clientBasis = range.startsWith('client_');
  const conditions = ['t.project_id=?', clientBasis ? clientLiveTime : hubLiveTime];
  const values: string[] = [projectId];
  let from = '',
    to = '';
  if (range.endsWith('_month')) {
    if (clientBasis) to = new Date().toISOString().slice(0, 10);
    else {
      try {
        to = projectCalendarDate(timezone);
      } catch {
        to = new Date().toISOString().slice(0, 10);
      }
    }
    from = to.slice(0, 7) + '-01';
    conditions.push('t.work_date BETWEEN ? AND ?');
    values.push(from, to);
    if (!clientBasis) conditions.push("t.approval_state <> 'draft'");
  }
  const state = range.endsWith('_waiting')
    ? 'submitted'
    : range === 'project_draft'
      ? 'draft'
      : range === 'project_sent_back'
        ? 'needs_changes'
        : '';
  if (state) {
    conditions.push('t.approval_state=?');
    values.push(state);
  }
  const person = params.get('hourPerson') || '';
  if (person) {
    conditions.push('t.worker_id=?');
    values.push(person);
  }
  const source =
    ' FROM time_entry t JOIN user u ON u.id=t.worker_id WHERE ' + conditions.join(' AND ');
  const total = sqlite
    .prepare('SELECT COUNT(*) records, COALESCE(SUM(t.minutes),0) minutes' + source)
    .get(...values)!;
  const pages = Math.max(1, Math.ceil(Number(total.records) / 25));
  const requested = Number(params.get('hourPage'));
  const page = Number.isSafeInteger(requested) ? Math.min(pages, Math.max(1, requested)) : 1;
  const rows = sqlite
    .prepare(
      'SELECT t.id,t.work_date date,t.approval_state state,t.minutes,t.category,u.name person' +
        source +
        ' ORDER BY t.work_date DESC,t.id LIMIT 25 OFFSET ?',
    )
    .all(...values, (page - 1) * 25) as Array<{
    id: string;
    date: string;
    state: string;
    minutes: number;
    category: string;
    person: string;
  }>;
  return {
    range,
    from,
    to,
    state,
    person,
    rows,
    page,
    pages,
    count: Number(total.records),
    minutes: Number(total.minutes),
    excludesDrafts: range === 'project_month',
  };
}
