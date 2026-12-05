import type { DatabaseSync } from 'node:sqlite';
import { newId, type Principal } from '@ja/domain';

/**
 * R2 follow-up (plan 12, catalogue 4.14 `helpEditApprove`: "The worker is told what changed"):
 * after "Edit and approve" changed a waiting record, the worker gets one in-app notice. It is
 * an inbox row only (the notification table); nothing here queues or sends an email.
 *
 * The notice carries no text of its own: the inbox reads what changed from the audit event of
 * the edit, limited to the worker's own fields (date, hours, type, times, summary; for an
 * expense: date, category, vendor, description, amount, quantity). Billing fields (charge to
 * the client, rates, Extras items, conversions) are never shown to the worker.
 */
export const OWNER_EDIT_NOTICE_KIND = {
  time: 'owner_edited_time',
  expense: 'owner_edited_expense',
} as const;

export type OwnerEditNoticeRecord = keyof typeof OWNER_EDIT_NOTICE_KIND;

export type OwnerEditChange = Readonly<{
  field: string;
  before: string | number | null;
  after: string | number | null;
}>;

export type OwnerEditChanges = Readonly<{
  changes: OwnerEditChange[];
  /** The Owner's reason for the change (shown as the Owner's note). */
  note: string | null;
  /** The expense currency, for the amount lines. */
  currency: string | null;
}>;

/** Audit field -> the word the worker reads (the worker's own data only). */
const SAFE_FIELDS: Readonly<Record<OwnerEditNoticeRecord, Readonly<Record<string, string>>>> = {
  time: {
    work_date: 'date',
    category: 'category',
    minutes: 'minutes',
    start_time: 'start',
    end_time: 'end',
    break_minutes: 'break',
    activity_summary: 'summary',
  },
  expense: {
    spent_on: 'date',
    category: 'category',
    vendor: 'vendor',
    description: 'description',
    amount_minor: 'amount',
    quantity: 'quantity',
  },
};

const AUDIT = {
  time: { entityType: 'time_entry', action: 'time.owner_edit_approve' },
  expense: { entityType: 'expense', action: 'expense.owner_edit_approve' },
} as const;

/**
 * Queue the worker's notice inside the caller's transaction. Nothing is queued when no field
 * changed, when the Owner changed his own record, or when the person is not an active user.
 */
export function notifyWorkerOfOwnerEdit(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{
    record: OwnerEditNoticeRecord;
    id: string;
    workerId: string;
    version: number;
    changedFields: ReadonlyArray<string>;
  }>,
): boolean {
  const visible = input.changedFields.filter((field) =>
    Object.hasOwn(SAFE_FIELDS[input.record], field),
  );
  if (!visible.length || input.workerId === principal.userId) return false;
  const active = sqlite
    .prepare("SELECT 1 FROM user WHERE id=? AND status='active'")
    .get(input.workerId);
  if (!active) return false;
  const created = sqlite
    .prepare(
      'INSERT OR IGNORE INTO notification(id,user_id,kind,subject_id,created_at) VALUES(?,?,?,?,?)',
    )
    .run(
      newId(),
      input.workerId,
      OWNER_EDIT_NOTICE_KIND[input.record],
      `${input.record}:${input.id}:v${input.version}`,
      new Date().toISOString(),
    );
  return Number(created.changes) === 1;
}

function safeValue(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') return value.slice(0, 500);
  return null;
}

/** What the Owner changed, from the latest "Edit and approve" audit event up to `at`. */
export function ownerEditChanges(
  sqlite: DatabaseSync,
  record: OwnerEditNoticeRecord,
  id: string,
  at: string,
): OwnerEditChanges {
  const audit = AUDIT[record];
  const event = sqlite
    .prepare(
      `SELECT details_json FROM audit_event WHERE entity_type=? AND entity_id=? AND action=?
          AND occurred_at<=? ORDER BY occurred_at DESC,id DESC LIMIT 1`,
    )
    .get(audit.entityType, id, audit.action, at) as { details_json: string | null } | undefined;
  let details: {
    changedFields?: unknown;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    reason?: unknown;
  } = {};
  try {
    details = JSON.parse(event?.details_json ?? '{}') as typeof details;
  } catch {
    details = {};
  }
  const fields = Array.isArray(details.changedFields)
    ? details.changedFields.filter((field): field is string => typeof field === 'string')
    : [];
  const changes: OwnerEditChange[] = [];
  for (const field of fields) {
    const word = SAFE_FIELDS[record][field];
    if (!word) continue;
    changes.push({
      field: word,
      before: safeValue(details.before?.[field]),
      after: safeValue(details.after?.[field]),
    });
  }
  const currency =
    record === 'expense'
      ? ((
          sqlite.prepare('SELECT currency FROM expense WHERE id=?').get(id) as
            | { currency: string }
            | undefined
        )?.currency ?? null)
      : null;
  const note = typeof details.reason === 'string' && details.reason.trim() ? details.reason.trim() : null;
  return { changes, note: changes.length ? note : null, currency };
}
