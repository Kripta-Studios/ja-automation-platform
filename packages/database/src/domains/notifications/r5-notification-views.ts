import type { DatabaseSync } from 'node:sqlite';
import type { Principal, WorkerMessageTopic } from '@ja/domain';
import { r5TableExists } from '../../core/back-office-read.ts';

/**
 * Inbox projection of the two R5 notification kinds (plan 10, 5.3):
 * - `worker_message`: visible only to its recipient; carries the message fields so the inbox,
 *   Home and the e-mail render the same text in the reader's language;
 * - `back_office_change`: owner only; a back-office user changed approved hours directly.
 * Anything else (foreign, removed, schema missing) is masked like other unavailable notices.
 */

type NotificationRow = Readonly<{
  id: string;
  kind: string;
  subject_id: string;
  read_at: string | null;
  created_at: string;
}>;

export type InboxWorkerMessage = Readonly<{
  messageId: string;
  topic: WorkerMessageTopic;
  projectName: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  body: string | null;
  senderName: string;
  status: 'open' | 'done' | 'cancelled';
  doneBy: 'auto' | 'worker' | 'sender' | null;
  doneAt: string | null;
}>;

function masked(row: NotificationRow) {
  return {
    id: row.id,
    kind: 'workspace_activity',
    source_unavailable: true,
    person_name: null,
    subject_id: null,
    read_at: row.read_at,
    created_at: row.created_at,
    source_id: null,
    target: null,
    title: 'J&A Automation notification',
    actor_name: null,
    changed_fields: [] as string[],
    project_id: null,
    project_number: null,
    project_name: null,
    record_date: null,
    record_title: null,
    worker_message: null,
  };
}

export function workerMessageNotificationView(
  sqlite: DatabaseSync,
  principal: Principal,
  row: NotificationRow,
) {
  if (!r5TableExists(sqlite, 'worker_message')) return masked(row);
  const message = sqlite
    .prepare(
      `SELECT m.id,m.recipient_user_id,m.topic,m.date_from,m.date_to,m.body,m.status,m.done_by,m.done_at,
              m.project_id,p.name project_name,p.project_number,s.name sender_name
         FROM worker_message m JOIN user s ON s.id=m.sender_user_id
         LEFT JOIN project p ON p.id=m.project_id
        WHERE m.id=?`,
    )
    .get(row.subject_id) as
    | {
        id: string;
        recipient_user_id: string;
        topic: WorkerMessageTopic;
        date_from: string | null;
        date_to: string | null;
        body: string | null;
        status: 'open' | 'done' | 'cancelled';
        done_by: 'auto' | 'worker' | 'sender' | null;
        done_at: string | null;
        project_id: string | null;
        project_name: string | null;
        project_number: string | null;
        sender_name: string;
      }
    | undefined;
  if (!message || message.recipient_user_id !== principal.userId) return masked(row);
  const target =
    message.topic === 'hours'
      ? message.date_from
        ? `/app/time?day=${message.date_from}&focus=hours`
        : '/app/time'
      : message.topic === 'expenses'
        ? '/app/expenses'
        : message.topic === 'daily_report'
          ? '/app/reports?view=daily'
          : '/app';
  const workerMessage: InboxWorkerMessage = {
    messageId: message.id,
    topic: message.topic,
    projectName: message.project_name,
    dateFrom: message.date_from,
    dateTo: message.date_to,
    body: message.body,
    senderName: message.sender_name,
    status: message.status,
    doneBy: message.done_by,
    doneAt: message.done_at,
  };
  return {
    id: row.id,
    kind: row.kind,
    source_unavailable: false,
    person_name: null,
    subject_id: row.subject_id,
    read_at: row.read_at,
    created_at: row.created_at,
    source_id: message.id,
    target,
    title: 'Message',
    actor_name: message.sender_name,
    changed_fields: [] as string[],
    project_id: message.project_id,
    project_number: message.project_number,
    project_name: message.project_name,
    record_date: message.date_from,
    record_title: null,
    worker_message: workerMessage,
  };
}

export function backOfficeChangeNotificationView(
  sqlite: DatabaseSync,
  principal: Principal,
  row: NotificationRow,
) {
  if (principal.role !== 'owner_admin') return masked(row);
  const match = /^back-office-change:(time_entry|expense):([A-Za-z0-9_-]+):v\d+$/u.exec(
    row.subject_id,
  );
  if (!match) return masked(row);
  const [, recordType, id] = match;
  const source =
    recordType === 'time_entry'
      ? (sqlite
          .prepare(
            `SELECT t.id,t.work_date date,t.project_id,p.name project_name,p.project_number,u.name worker_name
               FROM time_entry t JOIN project p ON p.id=t.project_id JOIN user u ON u.id=t.worker_id WHERE t.id=?`,
          )
          .get(id!) as
          | {
              id: string;
              date: string;
              project_id: string;
              project_name: string;
              project_number: string;
              worker_name: string;
            }
          | undefined)
      : undefined;
  if (!source) return { ...masked(row), kind: row.kind };
  const audit = sqlite
    .prepare(
      `SELECT ae.details_json,u.name actor_name FROM audit_event ae LEFT JOIN user u ON u.id=ae.actor_id
        WHERE ae.entity_type=? AND ae.entity_id=? AND ae.action='record.back_office_edit' AND ae.occurred_at<=?
        ORDER BY ae.occurred_at DESC,ae.id DESC LIMIT 1`,
    )
    .get(recordType!, id!, row.created_at) as
    | { details_json: string | null; actor_name: string | null }
    | undefined;
  let changedFields: string[] = [];
  let reason: string | null = null;
  try {
    const details = JSON.parse(audit?.details_json ?? '{}') as {
      changedFields?: unknown;
      reason?: unknown;
    };
    if (Array.isArray(details.changedFields))
      changedFields = details.changedFields.filter(
        (field): field is string => typeof field === 'string',
      );
    if (typeof details.reason === 'string') reason = details.reason;
  } catch {
    changedFields = [];
  }
  return {
    id: row.id,
    kind: row.kind,
    source_unavailable: false,
    person_name: source.worker_name,
    subject_id: row.subject_id,
    read_at: row.read_at,
    created_at: row.created_at,
    source_id: source.id,
    target: `/app/time/${source.id}`,
    title: 'Back office changed approved hours',
    actor_name: audit?.actor_name ?? null,
    changed_fields: changedFields,
    project_id: source.project_id,
    project_number: source.project_number,
    project_name: source.project_name,
    record_date: source.date,
    record_title: reason,
    worker_message: null,
  };
}
