import type { DatabaseSync } from 'node:sqlite';
import type { WorkerMessageTopic } from '@ja/domain';
import { r5TableExists } from '../../core/back-office-read.ts';
import { SENT_TIME_STATES, expectedWorkDays } from './expected-work.ts';

/** Expense states that count as "sent" (a draft is not sent). */
const SENT_EXPENSE_STATES = "('submitted','approved','locked','needs_changes')";

/**
 * Auto "Done" (plan 10, 5.6): an open message of this recipient closes when what it asked for
 * arrived. A draft closes nothing. Lazy: called when the recipient's inbox or Home loads.
 */
export function resolveWorkerMessages(
  sqlite: DatabaseSync,
  userId: string,
  now = new Date().toISOString(),
): number {
  if (!r5TableExists(sqlite, 'worker_message')) return 0;
  const open = sqlite
    .prepare(
      "SELECT id,project_id,topic,date_from,date_to,created_at FROM worker_message WHERE recipient_user_id=? AND status='open' AND topic<>'other'",
    )
    .all(userId) as Array<{
    id: string;
    project_id: string | null;
    topic: WorkerMessageTopic;
    date_from: string | null;
    date_to: string | null;
    created_at: string;
  }>;
  let closed = 0;
  for (const message of open) {
    const source = answeredBy(sqlite, userId, message);
    if (!source) continue;
    const changed = sqlite
      .prepare(
        `UPDATE worker_message SET status='done',done_at=?,done_by='auto',done_source_type=?,done_source_id=?
            WHERE id=? AND status='open'`,
      )
      .run(now, source.type, source.id, message.id);
    if (Number(changed.changes) === 1) {
      closed += 1;
      sqlite
        .prepare(
          "UPDATE notification SET read_at=COALESCE(read_at,?) WHERE kind='worker_message' AND subject_id=? AND user_id=?",
        )
        .run(now, message.id, userId);
    }
  }
  return closed;
}

function answeredBy(
  sqlite: DatabaseSync,
  userId: string,
  message: {
    project_id: string | null;
    topic: WorkerMessageTopic;
    date_from: string | null;
    date_to: string | null;
    created_at: string;
  },
): { type: string; id: string } | null {
  if (message.topic === 'hours') {
    if (message.date_from && message.date_to) {
      const expected = expectedWorkDays(sqlite, {
        from: message.date_from,
        to: message.date_to,
        workerId: userId,
        ...(message.project_id ? { projectId: message.project_id } : {}),
      });
      if (expected.some((day) => !day.hoursSent)) return null;
      const entry = sqlite
        .prepare(
          `SELECT id FROM time_entry WHERE worker_id=? AND work_date BETWEEN ? AND ?
              AND (? IS NULL OR project_id=?) AND approval_state IN ${SENT_TIME_STATES}
             ORDER BY updated_at DESC LIMIT 1`,
        )
        .get(userId, message.date_from, message.date_to, message.project_id, message.project_id) as
        | { id: string }
        | undefined;
      return entry ? { type: 'time_entry', id: entry.id } : null;
    }
    const entry = sqlite
      .prepare(
        `SELECT id FROM time_entry WHERE worker_id=? AND (? IS NULL OR project_id=?)
            AND approval_state IN ${SENT_TIME_STATES} AND updated_at>? ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(userId, message.project_id, message.project_id, message.created_at) as
      | { id: string }
      | undefined;
    return entry ? { type: 'time_entry', id: entry.id } : null;
  }
  if (message.topic === 'expenses') {
    const expense = sqlite
      .prepare(
        `SELECT id FROM expense WHERE worker_id=? AND (? IS NULL OR project_id=?)
            AND approval_state IN ${SENT_EXPENSE_STATES} AND COALESCE(submitted_at,updated_at)>?
           ORDER BY COALESCE(submitted_at,updated_at) DESC LIMIT 1`,
      )
      .get(userId, message.project_id, message.project_id, message.created_at) as
      | { id: string }
      | undefined;
    return expense ? { type: 'expense', id: expense.id } : null;
  }
  if (message.topic === 'daily_report') {
    const report = message.date_from
      ? (sqlite
          .prepare(
            `SELECT id FROM daily_report WHERE worker_id=? AND work_date BETWEEN ? AND ?
                AND (? IS NULL OR project_id=?) AND approval_state IN ${SENT_TIME_STATES}
               ORDER BY updated_at DESC LIMIT 1`,
          )
          .get(
            userId,
            message.date_from,
            message.date_to,
            message.project_id,
            message.project_id,
          ) as { id: string } | undefined)
      : (sqlite
          .prepare(
            `SELECT id FROM daily_report WHERE worker_id=? AND (? IS NULL OR project_id=?)
                AND approval_state IN ${SENT_TIME_STATES} AND updated_at>? ORDER BY updated_at DESC LIMIT 1`,
          )
          .get(userId, message.project_id, message.project_id, message.created_at) as
          | { id: string }
          | undefined);
    return report ? { type: 'daily_report', id: report.id } : null;
  }
  return null;
}
