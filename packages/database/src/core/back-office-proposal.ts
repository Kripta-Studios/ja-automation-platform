import type { DatabaseSync } from 'node:sqlite';
import { readStatement } from './prepared-read.ts';

type RecordType = 'time_entry' | 'expense';

// A proposal remains an owner decision even if the person's capability is later revoked.
const source = `FROM record_correction_link l JOIN audit_event a
  ON a.entity_type=l.record_type AND a.entity_id=l.original_id
  AND a.action='record.back_office_change_request'
  AND json_extract(a.details_json,'$.correctionId')=l.correction_id`;

export function pendingBackOfficeProposals(sqlite: DatabaseSync, record?: { type: RecordType; id: string }) {
  const match = record ? ' AND l.record_type=? AND (l.original_id=? OR l.correction_id=?)' : '';
  const row = readStatement(sqlite, `SELECT COUNT(DISTINCT l.correction_id) AS n ${source}
    WHERE ((l.record_type='time_entry' AND EXISTS (
      SELECT 1 FROM time_entry t WHERE t.id=l.correction_id AND t.approval_state='submitted'))
    OR (l.record_type='expense' AND EXISTS (
      SELECT 1 FROM expense e WHERE e.id=l.correction_id AND e.approval_state='submitted')))${match}`)
    .get(...(record ? [record.type, record.id, record.id] : [])) as { n: number };
  return row.n;
}

export function isBackOfficeProposal(sqlite: DatabaseSync, type: RecordType, correction: string) {
  return !!readStatement(
    sqlite,
    `SELECT 1 ${source} WHERE l.record_type=? AND l.correction_id=? LIMIT 1`,
  ).get(type, correction);
}

export function backOfficeProposalDetails(
  sqlite: DatabaseSync,
  type: RecordType,
  correction: string,
) {
  const row = readStatement(
    sqlite,
    `SELECT u.name, a.details_json details ${source}
    LEFT JOIN user u ON u.id=a.actor_id
    WHERE l.record_type=? AND l.correction_id=? ORDER BY a.occurred_at DESC, a.rowid DESC LIMIT 1`,
  ).get(type, correction) as { name: string | null; details: string } | undefined;
  if (!row) return null;
  const { before, after, changedFields } = JSON.parse(row.details);
  const fields =
    type === 'time_entry'
      ? [
          'work_date',
          'category',
          'minutes',
          'activity_summary',
          'start_time',
          'end_time',
          'break_minutes',
        ]
      : [
          'spent_on',
          'category',
          'vendor',
          'description',
          'amount_minor',
          'quantity',
          'unit_amount_minor',
        ];
  return {
    actor: row.name ?? '',
    changes: fields
      .filter((key) => changedFields.includes(key))
      .map((key) => ({
        key,
        before: before[key] ?? null,
        after: after[key] ?? null,
      })) as Array<{ key: string; before: string | number | null; after: string | number | null }>,
  };
}
