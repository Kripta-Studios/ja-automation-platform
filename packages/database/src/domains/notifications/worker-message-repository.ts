import type { DatabaseSync } from 'node:sqlite';
import {
  WORKER_MESSAGE_BODY_MAX,
  WORKER_MESSAGE_TOPICS,
  newId,
  normalizeWorkerMessageBody,
  normalizeWorkerMessageLocale,
  workerMessageBodyLength,
  workerMessageEmail,
  type Principal,
  type WorkerMessageLocale,
  type WorkerMessageTopic,
} from '@ja/domain';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { readBackOffice, r5TableExists } from '../../core/back-office-read.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import {
  emailBatchFingerprint,
  emailPreviewFingerprint,
  workerMessageEmailPreview,
  type EmailPreview,
} from '../../core/email-preview.ts';
import { resolveWorkerMessages } from './worker-message-resolve.ts';

/**
 * R5 typed messages to workers (plan 10, section 5).
 *
 * Senders: the owner and the back office. A message is one `worker_message` row plus one in-app
 * notification (kind `worker_message`) for the recipient. It is never edited or deleted; a wrong
 * one is cancelled. It closes by itself when what it asked for arrives (resolve, run lazily when
 * the recipient's inbox loads; no job, no timer).
 *
 * E-mail (Álvaro, 2026-12-04, non-negotiable): the app never sends an e-mail on its own. An
 * e-mail copy is queued only when the sender ticked it, saw the exact preview (recipients, subject,
 * text, attachments) and accepted it: the request must carry `emailConfirmed: true` and the
 * fingerprint of that preview, which is recomputed here from the database and must match.
 */

export const WORKER_MESSAGE_EMAIL_TOPIC = 'worker-message.email.requested';
export const WORKER_MESSAGE_MAX_RECIPIENTS = 50;
export const WORKER_MESSAGE_DAILY_LIMIT = 200;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,100}$/u;
const MAX_RANGE_DAYS = 62;

export type WorkerMessageSkipCode =
  | 'not_on_project'
  | 'inactive'
  | 'already_asked_today'
  | 'daily_limit';

export type WorkerMessageInput = Readonly<{
  requestId: string;
  recipients: readonly string[];
  projectId?: string | null;
  topic: string;
  dateFrom?: string | null;
  dateTo?: string | null;
  body?: string | null;
  emailCopy?: boolean;
  /** Language of the e-mail copy, chosen in the confirmation dialog. */
  emailLocale?: string;
  /** Required with emailCopy: the user accepted the exact preview in the dialog. */
  emailConfirmed?: boolean;
  /** Required with emailCopy: the fingerprint of the preview the user accepted. */
  emailFingerprint?: string;
}>;

/** The canonical e-mail preview (core/email-preview.ts) of one recipient's copy. */
export type WorkerMessageEmailPreview = EmailPreview & Readonly<{ userId: string }>;

export type WorkerMessagePreview = Readonly<{
  topic: WorkerMessageTopic;
  projectId: string | null;
  projectName: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  body: string | null;
  senderName: string;
  recipients: ReadonlyArray<
    Readonly<{
      userId: string;
      name: string;
      skipped: WorkerMessageSkipCode | null;
      hasEmail: boolean;
    }>
  >;
  emailLocale: WorkerMessageLocale;
  /** One e-mail per recipient that will get one (only with emailCopy). */
  emails: readonly WorkerMessageEmailPreview[];
  /** Fingerprint of `emails`; null when nothing would be e-mailed. */
  emailFingerprint: string | null;
}>;

export type WorkerMessageSendResult = Readonly<{
  batchId: string;
  sent: ReadonlyArray<Readonly<{ messageId: string; userId: string }>>;
  skipped: ReadonlyArray<Readonly<{ userId: string; code: WorkerMessageSkipCode }>>;
  emailsQueued: number;
  replayed: boolean;
}>;

export type WorkerMessageRow = Readonly<{
  id: string;
  batchId: string;
  recipientUserId: string;
  recipientName: string;
  senderUserId: string;
  senderName: string;
  senderRole: 'owner_admin' | 'back_office';
  projectId: string | null;
  projectName: string | null;
  topic: WorkerMessageTopic;
  dateFrom: string | null;
  dateTo: string | null;
  body: string | null;
  emailCopy: boolean;
  emailStatus: 'none' | 'queued' | 'sent' | 'failed';
  status: 'open' | 'done' | 'cancelled';
  doneAt: string | null;
  doneBy: 'auto' | 'worker' | 'sender' | null;
  createdAt: string;
  readAt: string | null;
}>;

/** Thrown when an e-mail copy is asked for without the accepted preview (route answers 409). */
export class EmailConfirmationRequiredError extends ConflictError {
  readonly code = 'EMAIL_CONFIRMATION_REQUIRED';
}

type Normalized = Readonly<{
  requestId: string;
  recipients: string[];
  projectId: string | null;
  projectName: string | null;
  topic: WorkerMessageTopic;
  dateFrom: string | null;
  dateTo: string | null;
  body: string | null;
  emailCopy: boolean;
  emailLocale: WorkerMessageLocale;
}>;

function validDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * What the dialog showed: every recipient's exact e-mail. The batch fingerprint is the canonical
 * `emailBatchFingerprint` of those previews; each outbox row also carries its own canonical
 * `emailPreviewFingerprint`, which the delivery worker checks again before SMTP.
 */
export function workerMessageEmailFingerprint(
  emails: readonly WorkerMessageEmailPreview[],
): string {
  return emailBatchFingerprint(emails.map(({ userId: _userId, ...preview }) => preview));
}

export function workerMessageSchemaReady(sqlite: DatabaseSync): boolean {
  return r5TableExists(sqlite, 'worker_message');
}

export class WorkerMessageRepository {
  private readonly sqlite: DatabaseSync;
  private readonly now: () => string;
  constructor(sqlite: DatabaseSync, now: () => string = () => new Date().toISOString()) {
    this.sqlite = sqlite;
    this.now = now;
  }

  private assertSchema() {
    if (!workerMessageSchemaReady(this.sqlite)) {
      const error = new ConflictError('This needs the database update. Ask the administrator.');
      Object.assign(error, { code: 'R5_SCHEMA_MISSING' });
      throw error;
    }
  }

  /** Owner or back office, live, from the database. Returns the stored sender role. */
  private assertSender(principal: Principal): 'owner_admin' | 'back_office' {
    const user = this.sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(principal.userId) as { role: string; status: string } | undefined;
    if (!user || user.status !== 'active' || user.role !== principal.role)
      throw new AccessDeniedError('Only the owner or the back office can message workers.');
    let role: 'owner_admin' | 'back_office' | null = null;
    if (user.role === 'owner_admin') role = 'owner_admin';
    else if (user.role === 'finance_admin' && readBackOffice(this.sqlite, principal.userId))
      role = 'back_office';
    if (!role)
      throw new AccessDeniedError('Only the owner or the back office can message workers.');
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
    return role;
  }

  private assertActiveUser(principal: Principal) {
    const user = this.sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(principal.userId) as { role: string; status: string } | undefined;
    if (!user || user.status !== 'active' || user.role !== principal.role)
      throw new AccessDeniedError('Active account required');
  }

  private normalize(input: WorkerMessageInput): Normalized {
    if (!input || typeof input !== 'object')
      throw new ValidationError('Message payload is invalid');
    const requestId = String(input.requestId ?? '');
    if (!REQUEST_ID_PATTERN.test(requestId))
      throw new ValidationError('Message request id is invalid');
    if (!Array.isArray(input.recipients) || input.recipients.length < 1)
      throw new ValidationError('Choose at least one person');
    if (input.recipients.length > WORKER_MESSAGE_MAX_RECIPIENTS)
      throw new ValidationError(`Choose ${WORKER_MESSAGE_MAX_RECIPIENTS} people or fewer`);
    const recipients = [...new Set(input.recipients.map((value) => String(value ?? '')))];
    if (recipients.some((value) => !value || value.length > 100))
      throw new ValidationError('Choose at least one person');
    if (!(WORKER_MESSAGE_TOPICS as readonly string[]).includes(String(input.topic)))
      throw new ValidationError('Choose what the message is about');
    const topic = input.topic as WorkerMessageTopic;
    const rawFrom = input.dateFrom ? String(input.dateFrom) : null;
    const rawTo = input.dateTo ? String(input.dateTo) : null;
    if ((rawFrom && !validDate(rawFrom)) || (rawTo && !validDate(rawTo)))
      throw new ValidationError('Enter valid dates');
    if (rawTo && !rawFrom) throw new ValidationError('Enter the first date');
    const dateFrom = rawFrom;
    const dateTo = rawFrom ? (rawTo ?? rawFrom) : null;
    if (dateFrom && dateTo) {
      if (dateTo < dateFrom) throw new ValidationError('The last date is before the first date');
      const days =
        (Date.parse(`${dateTo}T00:00:00Z`) - Date.parse(`${dateFrom}T00:00:00Z`)) / DAY_MS;
      if (days > MAX_RANGE_DAYS) throw new ValidationError('Choose a shorter date range');
    }
    if ((topic === 'hours' || topic === 'daily_report') && !dateFrom)
      throw new ValidationError('Choose the dates you are asking about');
    if (input.body !== null && input.body !== undefined && typeof input.body !== 'string')
      throw new ValidationError('Message text is invalid');
    const body = normalizeWorkerMessageBody(input.body);
    if (body && workerMessageBodyLength(body) > WORKER_MESSAGE_BODY_MAX)
      throw new ValidationError('Use 500 characters or fewer.');
    if (topic === 'other' && !body) throw new ValidationError('Write the message');
    let projectId: string | null = null;
    let projectName: string | null = null;
    if (input.projectId) {
      const project = this.sqlite
        .prepare("SELECT id,name FROM project WHERE id=? AND status<>'archived'")
        .get(String(input.projectId)) as { id: string; name: string } | undefined;
      if (!project) throw new ValidationError('Project not found');
      projectId = project.id;
      projectName = project.name;
    }
    if (topic === 'expenses' && !projectId) throw new ValidationError('Choose the project');
    return {
      requestId,
      recipients,
      projectId,
      projectName,
      topic,
      dateFrom,
      dateTo,
      body,
      emailCopy: input.emailCopy === true,
      emailLocale: normalizeWorkerMessageLocale(input.emailLocale),
    };
  }

  /** Why a recipient is skipped, or null. Unknown ids answer like a foreign one (no enumeration). */
  private skipCode(
    message: Normalized,
    userId: string,
    sentToday: { count: number },
  ): WorkerMessageSkipCode | null {
    const user = this.sqlite.prepare('SELECT role,status FROM user WHERE id=?').get(userId) as
      | { role: string; status: string }
      | undefined;
    const unknownCode: WorkerMessageSkipCode = message.projectId ? 'not_on_project' : 'inactive';
    if (!user || !['worker', 'project_manager'].includes(user.role)) return unknownCode;
    if (user.status !== 'active') return unknownCode;
    if (message.projectId) {
      const assigned = this.sqlite
        .prepare(
          `SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active'
            AND (? IS NULL OR (starts_on<=? AND (ends_on IS NULL OR ends_on>=?))) LIMIT 1`,
        )
        .get(message.projectId, userId, message.dateTo, message.dateTo, message.dateFrom);
      if (!assigned) return 'not_on_project';
    }
    const since = new Date(Date.parse(this.now()) - DAY_MS).toISOString();
    const asked = this.sqlite
      .prepare(
        `SELECT 1 FROM worker_message WHERE recipient_user_id=? AND topic=?
          AND COALESCE(project_id,'')=? AND COALESCE(date_from,'')=? AND COALESCE(date_to,'')=?
          AND status<>'cancelled' AND created_at>=? LIMIT 1`,
      )
      .get(
        userId,
        message.topic,
        message.projectId ?? '',
        message.dateFrom ?? '',
        message.dateTo ?? '',
        since,
      );
    if (asked && message.topic !== 'other') return 'already_asked_today';
    if (sentToday.count >= WORKER_MESSAGE_DAILY_LIMIT) return 'daily_limit';
    return null;
  }

  private sentInLastDay(senderId: string): number {
    const since = new Date(Date.parse(this.now()) - DAY_MS).toISOString();
    return Number(
      (
        this.sqlite
          .prepare('SELECT COUNT(*) n FROM worker_message WHERE sender_user_id=? AND created_at>=?')
          .get(senderId, since) as { n: number }
      ).n,
    );
  }

  private userCard(userId: string) {
    return this.sqlite
      .prepare('SELECT id,name,email,email_verified FROM user WHERE id=?')
      .get(userId) as
      | { id: string; name: string; email: string; email_verified: number }
      | undefined;
  }

  private build(principal: Principal, message: Normalized): WorkerMessagePreview {
    const sender = this.userCard(principal.userId);
    const senderName = sender?.name?.trim() || 'J&A Automation';
    const counter = { count: this.sentInLastDay(principal.userId) };
    const recipients: Array<{
      userId: string;
      name: string;
      skipped: WorkerMessageSkipCode | null;
      hasEmail: boolean;
    }> = [];
    const emails: WorkerMessageEmailPreview[] = [];
    for (const userId of message.recipients) {
      if (userId === principal.userId) continue;
      const skipped = this.skipCode(message, userId, counter);
      const card =
        skipped === 'not_on_project' || skipped === 'inactive' ? undefined : this.userCard(userId);
      const hasEmail = Boolean(
        card && Number(card.email_verified) === 1 && card.email && !card.email.endsWith('.invalid'),
      );
      recipients.push({ userId, name: card?.name ?? '', skipped, hasEmail });
      if (skipped) continue;
      counter.count += 1;
      if (message.emailCopy && hasEmail && card) {
        const email = workerMessageEmail(message.emailLocale, {
          topic: message.topic,
          projectName: message.projectName,
          dateFrom: message.dateFrom,
          dateTo: message.dateTo,
          body: message.body,
          senderName,
        });
        emails.push({
          userId,
          ...workerMessageEmailPreview({
            to: card.email.toLowerCase(),
            subject: email.subject,
            body: email.text,
          }),
        });
      }
    }
    return {
      topic: message.topic,
      projectId: message.projectId,
      projectName: message.projectName,
      dateFrom: message.dateFrom,
      dateTo: message.dateTo,
      body: message.body,
      senderName,
      recipients,
      emailLocale: message.emailLocale,
      emails,
      emailFingerprint: emails.length ? workerMessageEmailFingerprint(emails) : null,
    };
  }

  /**
   * What "Send" will do, for the confirmation step: who gets it (and who is skipped and why),
   * the text, the channel, and with the e-mail tick the exact e-mail of every recipient
   * (To, CC, subject, text, attachments) and its fingerprint. Writes nothing.
   */
  preview(principal: Principal, input: WorkerMessageInput): WorkerMessagePreview {
    this.assertSchema();
    this.assertSender(principal);
    return this.build(principal, this.normalize(input));
  }

  send(principal: Principal, input: WorkerMessageInput): WorkerMessageSendResult {
    this.assertSchema();
    return runImmediateTransaction(this.sqlite, 'worker-message', () => {
      const senderRole = this.assertSender(principal);
      const message = this.normalize(input);
      const replay = this.replay(principal.userId, message.requestId);
      if (replay) return replay;
      const preview = this.build(principal, message);
      if (message.emailCopy && preview.emails.length) {
        if (input.emailConfirmed !== true)
          throw new EmailConfirmationRequiredError(
            'Confirm the e-mail before sending: check the recipients and the text.',
          );
        if (input.emailFingerprint !== preview.emailFingerprint)
          throw new EmailConfirmationRequiredError(
            'The e-mail changed since you checked it. Check it again before sending.',
          );
      }
      const batchId = newId();
      const createdAt = this.now();
      const sent: Array<{ messageId: string; userId: string }> = [];
      const skipped: Array<{ userId: string; code: WorkerMessageSkipCode }> = [];
      let emailsQueued = 0;
      for (const recipient of preview.recipients) {
        if (recipient.skipped) {
          skipped.push({ userId: recipient.userId, code: recipient.skipped });
          continue;
        }
        const email = preview.emails.find((candidate) => candidate.userId === recipient.userId);
        const messageId = newId();
        this.sqlite
          .prepare(
            `INSERT INTO worker_message(id,batch_id,recipient_user_id,sender_user_id,sender_role,project_id,
               topic,date_from,date_to,body,email_copy,status,request_id,created_at)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,'open',?,?)`,
          )
          .run(
            messageId,
            batchId,
            recipient.userId,
            principal.userId,
            senderRole,
            message.projectId,
            message.topic,
            message.dateFrom,
            message.dateTo,
            message.body,
            email ? 1 : 0,
            message.requestId,
            createdAt,
          );
        this.sqlite
          .prepare(
            'INSERT OR IGNORE INTO notification(id,user_id,kind,subject_id,created_at) VALUES(?,?,?,?,?)',
          )
          .run(newId(), recipient.userId, 'worker_message', messageId, createdAt);
        if (email) {
          // Recipient and text are read again from the database at delivery; the payload only
          // carries ids, the accepted consent and the canonical fingerprint of this e-mail.
          const { userId: _userId, ...shown } = email;
          this.sqlite
            .prepare(
              'INSERT INTO outbox_event(id,topic,aggregate_id,idempotency_key,payload_json,available_at,created_at) VALUES(?,?,?,?,?,?,?)',
            )
            .run(
              newId(),
              WORKER_MESSAGE_EMAIL_TOPIC,
              messageId,
              `worker-message:${messageId}`,
              JSON.stringify({
                messageId,
                userId: recipient.userId,
                emailConfirmed: true,
                confirmedBy: principal.userId,
                locale: message.emailLocale,
                emailFingerprint: emailPreviewFingerprint(shown),
                batchFingerprint: preview.emailFingerprint,
              }),
              createdAt,
              createdAt,
            );
          emailsQueued += 1;
        }
        sent.push({ messageId, userId: recipient.userId });
      }
      recordAuditEvent(this.sqlite, principal, 'worker_message.send', 'worker_message', batchId, {
        actorRole: senderRole === 'back_office' ? 'back_office' : 'owner_admin',
        projectId: message.projectId,
        requestId: message.requestId,
        topic: message.topic,
        dateFrom: message.dateFrom,
        dateTo: message.dateTo,
        bodyLength: message.body ? workerMessageBodyLength(message.body) : 0,
        recipients: sent.map((row) => row.userId),
        sent,
        skipped,
        emailCopy: emailsQueued > 0,
        emailsQueued,
        emailFingerprint: emailsQueued > 0 ? preview.emailFingerprint : null,
      });
      return { batchId, sent, skipped, emailsQueued, replayed: false };
    });
  }

  /** Same requestId from the same sender: the first answer, nothing written. */
  private replay(senderId: string, requestId: string): WorkerMessageSendResult | null {
    const event = this.sqlite
      .prepare(
        `SELECT entity_id,metadata_json FROM audit_event
          WHERE action='worker_message.send' AND entity_type='worker_message' AND actor_id=?
            AND json_extract(metadata_json,'$.requestId')=?
          ORDER BY occurred_at LIMIT 1`,
      )
      .get(senderId, requestId) as { entity_id: string; metadata_json: string } | undefined;
    if (!event) return null;
    const metadata = JSON.parse(event.metadata_json) as {
      sent?: Array<{ messageId: string; userId: string }>;
      skipped?: Array<{ userId: string; code: WorkerMessageSkipCode }>;
      emailsQueued?: number;
    };
    return {
      batchId: event.entity_id,
      sent: metadata.sent ?? [],
      skipped: metadata.skipped ?? [],
      emailsQueued: Number(metadata.emailsQueued ?? 0),
      replayed: true,
    };
  }

  private mapRow(row: Record<string, unknown>): WorkerMessageRow {
    const delivered = row.email_delivered_at ? 'sent' : row.email_failed_at ? 'failed' : 'queued';
    return {
      id: String(row.id),
      batchId: String(row.batch_id),
      recipientUserId: String(row.recipient_user_id),
      recipientName: String(row.recipient_name ?? ''),
      senderUserId: String(row.sender_user_id),
      senderName: String(row.sender_name ?? ''),
      senderRole: row.sender_role as WorkerMessageRow['senderRole'],
      projectId: (row.project_id as string | null) ?? null,
      projectName: (row.project_name as string | null) ?? null,
      topic: row.topic as WorkerMessageTopic,
      dateFrom: (row.date_from as string | null) ?? null,
      dateTo: (row.date_to as string | null) ?? null,
      body: (row.body as string | null) ?? null,
      emailCopy: Number(row.email_copy) === 1,
      emailStatus: Number(row.email_copy) === 1 ? delivered : 'none',
      status: row.status as WorkerMessageRow['status'],
      doneAt: (row.done_at as string | null) ?? null,
      doneBy: (row.done_by as WorkerMessageRow['doneBy']) ?? null,
      createdAt: String(row.created_at),
      readAt: (row.read_at as string | null) ?? null,
    };
  }

  private static readonly SELECT = `SELECT m.*,r.name recipient_name,s.name sender_name,p.name project_name,
      o.delivered_at email_delivered_at,o.failed_at email_failed_at,n.read_at
    FROM worker_message m
    JOIN user r ON r.id=m.recipient_user_id
    JOIN user s ON s.id=m.sender_user_id
    LEFT JOIN project p ON p.id=m.project_id
    LEFT JOIN outbox_event o ON o.idempotency_key='worker-message:' || m.id
    LEFT JOIN notification n ON n.user_id=m.recipient_user_id AND n.kind='worker_message' AND n.subject_id=m.id`;

  /** Sent messages: the owner sees all, the back office its own. Newest first, 50 per page. */
  listSent(
    principal: Principal,
    filters: Readonly<{
      projectId?: string | null;
      status?: string | null;
      recipientId?: string | null;
      page?: number;
    }> = {},
  ): { rows: WorkerMessageRow[]; page: number; hasMore: boolean } {
    if (!workerMessageSchemaReady(this.sqlite)) return { rows: [], page: 1, hasMore: false };
    const role = this.assertSender(principal);
    const where: string[] = [];
    const values: Array<string | number> = [];
    if (role !== 'owner_admin') {
      where.push('m.sender_user_id=?');
      values.push(principal.userId);
    }
    if (filters.projectId) {
      where.push('m.project_id=?');
      values.push(String(filters.projectId));
    }
    if (filters.status && ['open', 'done', 'cancelled'].includes(String(filters.status))) {
      where.push('m.status=?');
      values.push(String(filters.status));
    }
    if (filters.recipientId) {
      where.push('m.recipient_user_id=?');
      values.push(String(filters.recipientId));
    }
    const page = Math.max(1, Math.min(1000, Math.trunc(Number(filters.page ?? 1)) || 1));
    const rows = this.sqlite
      .prepare(
        `${WorkerMessageRepository.SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
          ORDER BY m.created_at DESC,m.id DESC LIMIT 51 OFFSET ?`,
      )
      .all(...values, (page - 1) * 50) as Array<Record<string, unknown>>;
    return {
      rows: rows.slice(0, 50).map((row) => this.mapRow(row)),
      page,
      hasMore: rows.length > 50,
    };
  }

  /** The recipient's own messages (open first). Never another person's. */
  listOwn(
    principal: Principal,
    options: Readonly<{ openOnly?: boolean }> = {},
  ): WorkerMessageRow[] {
    if (!workerMessageSchemaReady(this.sqlite)) return [];
    this.assertActiveUser(principal);
    this.resolve(principal.userId);
    const rows = this.sqlite
      .prepare(
        `${WorkerMessageRepository.SELECT} WHERE m.recipient_user_id=?${options.openOnly ? " AND m.status='open'" : ''}
          ORDER BY (m.status='open') DESC,m.created_at DESC LIMIT 50`,
      )
      .all(principal.userId) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapRow(row));
  }

  /** One message the viewer may read (recipient, sender or owner), or a "not found" error. */
  get(principal: Principal, messageId: string): WorkerMessageRow {
    this.assertSchema();
    this.assertActiveUser(principal);
    const row = this.sqlite
      .prepare(`${WorkerMessageRepository.SELECT} WHERE m.id=?`)
      .get(String(messageId ?? '')) as Record<string, unknown> | undefined;
    if (
      !row ||
      !(
        row.recipient_user_id === principal.userId ||
        row.sender_user_id === principal.userId ||
        principal.role === 'owner_admin'
      )
    )
      throw new ValidationError('Message not found');
    return this.mapRow(row);
  }

  /**
   * Close a message. "cancel": its sender or the owner (back office A never cancels B's message).
   * "done": only its recipient. Anything else answers "not found".
   */
  close(principal: Principal, messageId: string, operation: string): WorkerMessageRow {
    this.assertSchema();
    return runImmediateTransaction(this.sqlite, 'worker-message', () => {
      this.assertActiveUser(principal);
      const row = this.sqlite
        .prepare('SELECT id,recipient_user_id,sender_user_id,status FROM worker_message WHERE id=?')
        .get(String(messageId ?? '')) as
        | { id: string; recipient_user_id: string; sender_user_id: string; status: string }
        | undefined;
      const now = this.now();
      if (operation === 'cancel') {
        if (!row) throw new ValidationError('Message not found');
        const isOwner = principal.role === 'owner_admin';
        if (row.sender_user_id !== principal.userId && !isOwner) {
          if (row.recipient_user_id === principal.userId)
            throw new AccessDeniedError('Only the sender or the owner can cancel a message.');
          // A back-office user who is not the sender knows the message exists only if he could
          // list it; he cannot, so it is "not found" for everyone but owner and sender.
          throw new ValidationError('Message not found');
        }
        this.assertSender(principal);
        if (row.status !== 'open') throw new ConflictError('This message is already closed.');
        this.sqlite
          .prepare(
            "UPDATE worker_message SET status='cancelled',done_at=?,done_by='sender' WHERE id=? AND status='open'",
          )
          .run(now, row.id);
        this.sqlite
          .prepare(
            "UPDATE notification SET read_at=COALESCE(read_at,?) WHERE kind='worker_message' AND subject_id=?",
          )
          .run(now, row.id);
        // An e-mail copy that has not left yet is stopped (delivery also re-checks 'open').
        this.sqlite
          .prepare(
            `UPDATE outbox_event SET failed_at=?,lease_until=NULL,last_error='MESSAGE_CANCELLED'
              WHERE idempotency_key=? AND delivered_at IS NULL AND failed_at IS NULL
                AND COALESCE(last_error,'') NOT LIKE 'DELIVERY_IN_PROGRESS:%'`,
          )
          .run(now, `worker-message:${row.id}`);
        recordAuditEvent(
          this.sqlite,
          principal,
          'worker_message.cancel',
          'worker_message',
          row.id,
          {
            actorRole: isOwner ? 'owner_admin' : 'back_office',
            recipientUserId: row.recipient_user_id,
            senderUserId: row.sender_user_id,
            reason: 'Cancelled by the sender',
          },
        );
        return this.get(principal, row.id);
      }
      if (operation === 'done') {
        if (!row || row.recipient_user_id !== principal.userId)
          throw new ValidationError('Message not found');
        if (row.status !== 'open') return this.get(principal, row.id);
        this.sqlite
          .prepare(
            "UPDATE worker_message SET status='done',done_at=?,done_by='worker' WHERE id=? AND status='open'",
          )
          .run(now, row.id);
        this.sqlite
          .prepare(
            "UPDATE notification SET read_at=COALESCE(read_at,?) WHERE kind='worker_message' AND subject_id=? AND user_id=?",
          )
          .run(now, row.id, principal.userId);
        return this.get(principal, row.id);
      }
      throw new ValidationError('Unknown operation');
    });
  }

  /** Auto "Done" for this recipient (see resolveWorkerMessages). */
  resolve(userId: string): number {
    return resolveWorkerMessages(this.sqlite, userId, this.now());
  }
}
