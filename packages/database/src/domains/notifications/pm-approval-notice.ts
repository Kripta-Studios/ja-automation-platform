import type { DatabaseSync } from 'node:sqlite';
import { newId, type Principal } from '@ja/domain';

/**
 * Open point 22 (plan 10, 3.1, Álvaro 2026-12-05): project managers keep approving hours and
 * expenses on their projects, and every active owner gets an in-app notice for each approval a
 * project manager makes. Never an e-mail. Owner and finance approvals create no notice.
 *
 * One notice per owner and batch: approvals made inside one `withPmApprovalBatch` scope (the
 * "Approve all" action, "Save and approve" of a week) share a batch key, so they are grouped in
 * one notice. The approved records travel in the notice subject (no schema change):
 * `pm-approval:<pmUserId>:<batchKey>:t.<timeId>,e.<expenseId>,...`.
 */

export const PM_APPROVAL_KIND = 'pm_approval';

export type PmApprovalRecordType = 'time_entry' | 'expense';

const ID = '[A-Za-z0-9_-]+';
const SUBJECT = new RegExp(
  `^pm-approval:(${ID}):(${ID}):((?:[te]\\.${ID})(?:,[te]\\.${ID})*)$`,
  'u',
);

type NotificationRow = Readonly<{
  id: string;
  kind: string;
  subject_id: string;
  read_at: string | null;
  created_at: string;
}>;

export type PmApprovalNoticeRecord = Readonly<{
  type: 'time' | 'expense';
  id: string;
  date: string;
  workerName: string;
  projectId: string;
  projectNumber: string;
  projectName: string;
  /** Hours entries only. */
  minutes: number | null;
  /** Expenses only. */
  amountMinor: number | null;
  currency: string | null;
  target: string;
}>;

export type PmApprovalNotice = Readonly<{
  approverName: string;
  count: number;
  timeCount: number;
  expenseCount: number;
  minutes: number;
  amounts: ReadonlyArray<Readonly<{ currency: string; amountMinor: number }>>;
  dateFrom: string | null;
  dateTo: string | null;
  records: readonly PmApprovalNoticeRecord[];
}>;

function itemOf(recordType: PmApprovalRecordType, recordId: string): string {
  return `${recordType === 'time_entry' ? 't' : 'e'}.${recordId}`;
}

/**
 * Adds one approved record to the batch notice of every active owner (creating it on the first
 * record of the batch). Runs inside the approval transaction, so a rolled-back approval leaves
 * no notice behind.
 */
export function notifyOwnersOfPmApproval(
  sqlite: DatabaseSync,
  input: Readonly<{
    approverId: string;
    batchKey: string;
    recordType: PmApprovalRecordType;
    recordId: string;
    at: string;
  }>,
): number {
  if (!new RegExp(`^${ID}$`, 'u').test(input.recordId)) return 0;
  const prefix = `pm-approval:${input.approverId}:${input.batchKey}:`;
  const item = itemOf(input.recordType, input.recordId);
  const owners = sqlite
    .prepare("SELECT id FROM user WHERE role='owner_admin' AND status='active' ORDER BY id")
    .all() as Array<{ id: string }>;
  let touched = 0;
  for (const owner of owners) {
    const existing = sqlite
      .prepare(
        `SELECT id,subject_id FROM notification
          WHERE user_id=? AND kind=? AND substr(subject_id,1,?)=? LIMIT 1`,
      )
      .get(owner.id, PM_APPROVAL_KIND, prefix.length, prefix) as
      | { id: string; subject_id: string }
      | undefined;
    if (existing) {
      const items = existing.subject_id.slice(prefix.length).split(',');
      if (items.includes(item)) continue;
      sqlite
        .prepare('UPDATE notification SET subject_id=?,read_at=NULL WHERE id=?')
        .run(`${prefix}${[...items, item].join(',')}`, existing.id);
    } else
      sqlite
        .prepare(
          'INSERT OR IGNORE INTO notification(id,user_id,kind,subject_id,created_at) VALUES(?,?,?,?,?)',
        )
        .run(newId(), owner.id, PM_APPROVAL_KIND, `${prefix}${item}`, input.at);
    touched += 1;
  }
  return touched;
}

function masked(row: NotificationRow, keepKind = false) {
  return {
    id: row.id,
    kind: keepKind ? row.kind : 'workspace_activity',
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
    pm_approval: null as PmApprovalNotice | null,
  };
}

function loadNotice(
  sqlite: DatabaseSync,
  approverId: string,
  items: readonly string[],
): PmApprovalNotice | null {
  const timeIds = items.filter((item) => item.startsWith('t.')).map((item) => item.slice(2));
  const expenseIds = items.filter((item) => item.startsWith('e.')).map((item) => item.slice(2));
  const time = timeIds.length
    ? (sqlite
        .prepare(
          `SELECT t.id,t.work_date date,t.minutes,t.project_id,p.project_number,p.name project_name,u.name worker_name
             FROM time_entry t JOIN project p ON p.id=t.project_id JOIN user u ON u.id=t.worker_id
            WHERE t.id IN (SELECT value FROM json_each(?))`,
        )
        .all(JSON.stringify(timeIds)) as Array<{
        id: string;
        date: string;
        minutes: number;
        project_id: string;
        project_number: string;
        project_name: string;
        worker_name: string;
      }>)
    : [];
  const expenses = expenseIds.length
    ? (sqlite
        .prepare(
          `SELECT e.id,e.spent_on date,e.amount_minor,e.currency,e.project_id,p.project_number,p.name project_name,u.name worker_name
             FROM expense e JOIN project p ON p.id=e.project_id JOIN user u ON u.id=e.worker_id
            WHERE e.id IN (SELECT value FROM json_each(?))`,
        )
        .all(JSON.stringify(expenseIds)) as Array<{
        id: string;
        date: string;
        amount_minor: number;
        currency: string;
        project_id: string;
        project_number: string;
        project_name: string;
        worker_name: string;
      }>)
    : [];
  const byId = new Map<string, PmApprovalNoticeRecord>();
  for (const row of time)
    byId.set(`t.${row.id}`, {
      type: 'time',
      id: row.id,
      date: row.date,
      workerName: row.worker_name,
      projectId: row.project_id,
      projectNumber: row.project_number,
      projectName: row.project_name,
      minutes: Number(row.minutes) || 0,
      amountMinor: null,
      currency: null,
      target: `/app/time/${row.id}`,
    });
  for (const row of expenses)
    byId.set(`e.${row.id}`, {
      type: 'expense',
      id: row.id,
      date: row.date,
      workerName: row.worker_name,
      projectId: row.project_id,
      projectNumber: row.project_number,
      projectName: row.project_name,
      minutes: null,
      amountMinor: Number(row.amount_minor) || 0,
      currency: row.currency,
      target: `/app/expenses/${row.id}`,
    });
  // Keep the order the project manager approved them in; removed records drop out.
  const records = items
    .map((item) => byId.get(item))
    .filter((record): record is PmApprovalNoticeRecord => Boolean(record));
  if (!records.length) return null;
  const approver = sqlite.prepare('SELECT name FROM user WHERE id=?').get(approverId) as
    | { name: string }
    | undefined;
  const amounts = new Map<string, number>();
  for (const record of records)
    if (record.currency)
      amounts.set(record.currency, (amounts.get(record.currency) ?? 0) + (record.amountMinor ?? 0));
  const dates = records.map((record) => record.date).sort();
  return {
    approverName: approver?.name ?? '',
    count: records.length,
    timeCount: records.filter((record) => record.type === 'time').length,
    expenseCount: records.filter((record) => record.type === 'expense').length,
    minutes: records.reduce((sum, record) => sum + (record.minutes ?? 0), 0),
    amounts: [...amounts].map(([currency, amountMinor]) => ({ currency, amountMinor })),
    dateFrom: dates[0] ?? null,
    dateTo: dates.at(-1) ?? null,
    records,
  };
}

/** Inbox projection: owner only; anyone else sees a masked notice. */
export function pmApprovalNotificationView(
  sqlite: DatabaseSync,
  principal: Principal,
  row: NotificationRow,
) {
  if (principal.role !== 'owner_admin') return masked(row);
  const match = SUBJECT.exec(row.subject_id);
  if (!match) return masked(row);
  const notice = loadNotice(sqlite, match[1]!, match[3]!.split(','));
  if (!notice) return masked(row, true);
  const projects = [
    ...new Map(notice.records.map((record) => [record.projectId, record])).values(),
  ];
  const workers = [...new Set(notice.records.map((record) => record.workerName))];
  const single = projects.length === 1 ? projects[0]! : null;
  return {
    id: row.id,
    kind: row.kind,
    source_unavailable: false,
    person_name: workers.length === 1 ? workers[0]! : null,
    subject_id: row.subject_id,
    read_at: row.read_at,
    created_at: row.created_at,
    source_id: notice.records[0]!.id,
    // "Open" lands on the first record; every record of a batch has its own link (`records`).
    target: notice.records[0]!.target,
    title: 'A project manager approved records',
    actor_name: notice.approverName || null,
    changed_fields: [] as string[],
    project_id: single?.projectId ?? null,
    project_number: projects.map((project) => project.projectNumber).join(', ') || null,
    project_name: single?.projectName ?? null,
    record_date: notice.dateFrom,
    record_title: null,
    worker_message: null,
    pm_approval: notice,
  };
}

/** Unread project-manager approval notices for the owner's Home (newest first). */
export function listOwnerPmApprovalNotices(
  sqlite: DatabaseSync,
  principal: Principal,
  options: Readonly<{ limit?: number }> = {},
) {
  if (principal.role !== 'owner_admin') return [];
  const rows = sqlite
    .prepare(
      `SELECT id,kind,subject_id,read_at,created_at FROM notification
        WHERE user_id=? AND kind=? AND read_at IS NULL
        ORDER BY created_at DESC,id DESC LIMIT ?`,
    )
    .all(
      principal.userId,
      PM_APPROVAL_KIND,
      Math.max(1, Math.min(20, Math.trunc(options.limit ?? 5))),
    ) as NotificationRow[];
  return rows
    .map((row) => pmApprovalNotificationView(sqlite, principal, row))
    .filter((view) => !view.source_unavailable);
}
