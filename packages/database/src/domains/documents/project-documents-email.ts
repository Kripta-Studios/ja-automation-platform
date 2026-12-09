import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { newId, type Principal } from '@ja/domain';
import { ConflictError, ValidationError } from '../../repository.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import {
  EmailConfirmationError,
  assertEmailConfirmed,
  emailPreviewFingerprint,
  invoiceAttachmentFilename,
  isEmailFingerprint,
  projectDocumentsEmailCopy,
  projectDocumentsEmailPreview,
  withEmailFingerprint,
  type ConfirmedEmailPreview,
  type EmailPreview,
} from '../../core/email-preview.ts';
import { activeClientContactSql } from '../invoices/client-contact-archive-schema.ts';
import {
  invoiceEmailRecipient,
  loadSendableInvoice,
  normalizeInvoiceEmailRecipients,
  type SendableInvoice,
} from '../invoices/invoice-email.ts';
import { INVOICE_RECIPIENTS_MAX, OWNER_COPY_ADDRESS } from '../invoices/invoice-snapshot-presentation.ts';
import {
  EMAIL_DOCUMENT_LIMITS,
  assertCanEmailDocuments,
  emailDocumentAuditList,
  freezeEmailDocuments,
  invoiceReceiptsAppendixDocumentIds,
  listAttachableDocuments,
  recordEmailDocumentAccess,
  type AttachableDocument,
  type EmailDocumentLimits,
  type EmailDocumentSelection,
  type FrozenEmailDocument,
} from './document-email.ts';

/**
 * "Send project files" from Documents: Finance or the owner picks files of one project, the
 * people (client contacts, on-site contact, team, typed addresses), a subject and a message,
 * optionally one issued invoice of the project, previews the exact e-mail and confirms it.
 * Same pipeline as the invoice e-mail: one outbox row per address
 * (`project-documents.email.requested`), fingerprint checked at queue time and by the mail
 * worker, files frozen by sha256.
 */

export const PROJECT_DOCUMENTS_EMAIL_TOPIC = 'project-documents.email.requested';

type Row = Record<string, unknown>;

export type ProjectDocumentsRecipient = Readonly<{
  email: string;
  name: string | null;
  group: 'billing_contact' | 'client_contact' | 'onsite_contact' | 'team_member';
  role: string | null;
}>;

export type ProjectDocumentsSendForm = Readonly<{
  projectId: string;
  projectNumber: string;
  projectName: string;
  clientId: string;
  clientName: string;
  recipients: ProjectDocumentsRecipient[];
  prefillTo: string[];
  /** "Copy to (CC)" prefill: Antonny (OWNER_COPY_ADDRESS), removable for one send. */
  prefillCc: string[];
  ownCopyAddress: string | null;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    state: string;
    streamType: string | null;
    issuedAt: string | null;
    periodStart: string | null;
    periodEnd: string | null;
  }>;
  documents: AttachableDocument[];
  maxPerList: number;
  limits: EmailDocumentLimits;
}>;

const safeAddress = (value: unknown): string | null => {
  try {
    return value == null || value === '' ? null : invoiceEmailRecipient(value);
  } catch {
    return null;
  }
};

function projectRow(sqlite: DatabaseSync, projectId: string): Row {
  const project = sqlite
    .prepare(
      `SELECT p.id,p.project_number,p.name,p.client_id,c.display_name client_name,c.billing_email
         FROM project p JOIN client c ON c.id=p.client_id WHERE p.id=?`,
    )
    .get(projectId) as Row | undefined;
  if (!project) throw new ValidationError('Project not found');
  return project;
}

const hasColumn = (sqlite: DatabaseSync, table: string, column: string) =>
  Boolean(
    sqlite.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name=?`).get(column),
  );

/** The people this project's files can be sent to, grouped for the picker. */
function projectRecipients(sqlite: DatabaseSync, project: Row): ProjectDocumentsRecipient[] {
  const projectId = String(project.id);
  const billingContactIds = new Set(
    (
      sqlite
        .prepare(
          'SELECT DISTINCT billing_contact_id id FROM billing_rule WHERE project_id=? AND billing_contact_id IS NOT NULL',
        )
        .all(projectId) as Array<{ id: string }>
    ).map((row) => String(row.id)),
  );
  const onsiteId = hasColumn(sqlite, 'project', 'onsite_contact_id')
    ? ((sqlite.prepare('SELECT onsite_contact_id id FROM project WHERE id=?').get(projectId) as
        | { id?: string | null }
        | undefined)?.id ?? null)
    : null;
  const result: ProjectDocumentsRecipient[] = [];
  const seen = new Set<string>();
  const add = (recipient: ProjectDocumentsRecipient) => {
    if (seen.has(recipient.email)) return;
    seen.add(recipient.email);
    result.push(recipient);
  };
  const contacts = sqlite
    .prepare(
      `SELECT id,name,email,role,is_billing_contact,is_primary FROM client_contact
        WHERE client_id=? AND email IS NOT NULL AND email<>''${activeClientContactSql(sqlite)}
        ORDER BY is_billing_contact DESC,is_primary DESC,name`,
    )
    .all(String(project.client_id)) as Row[];
  const ordered = [
    ...contacts.filter((row) => billingContactIds.has(String(row.id))),
    ...contacts.filter((row) => String(row.id) === onsiteId && !billingContactIds.has(String(row.id))),
    ...contacts.filter((row) => !billingContactIds.has(String(row.id)) && String(row.id) !== onsiteId),
  ];
  for (const row of ordered) {
    const email = safeAddress(row.email);
    if (!email) continue;
    add({
      email,
      name: row.name == null ? null : String(row.name),
      group: billingContactIds.has(String(row.id))
        ? 'billing_contact'
        : String(row.id) === onsiteId
          ? 'onsite_contact'
          : 'client_contact',
      role: row.role == null ? null : String(row.role),
    });
  }
  const today = new Date().toISOString().slice(0, 10);
  for (const row of sqlite
    .prepare(
      `SELECT DISTINCT u.name,u.email,u.role FROM project_member m JOIN user u ON u.id=m.user_id
        WHERE m.project_id=? AND COALESCE(m.status,'active')='active' AND m.starts_on<=?
          AND (m.ends_on IS NULL OR m.ends_on>=?) AND u.status='active' AND u.email_verified=1
        ORDER BY u.name`,
    )
    .all(projectId, today, today) as Row[]) {
    const email = safeAddress(row.email);
    if (email)
      add({
        email,
        name: row.name == null ? null : String(row.name),
        group: 'team_member',
        role: row.role == null ? null : String(row.role),
      });
  }
  return result;
}

/**
 * Prefill for the Documents "Send" dialog: people, the issued invoices that can travel with
 * the files, the attach list and the limits. Read only.
 */
export function projectDocumentsSendForm(
  sqlite: DatabaseSync,
  principal: Principal,
  projectId: string,
): ProjectDocumentsSendForm {
  assertCanEmailDocuments(sqlite, principal);
  const project = projectRow(sqlite, projectId);
  const recipients = projectRecipients(sqlite, project);
  const billing = recipients.find((recipient) => recipient.group === 'billing_contact');
  const clientBilling = safeAddress(project.billing_email);
  const own = sqlite.prepare('SELECT email FROM user WHERE id=?').get(principal.userId) as
    | { email?: string }
    | undefined;
  const invoices = (
    sqlite
      .prepare(
        `SELECT id,invoice_number,state,stream_type,issued_at,period_start,period_end FROM invoice
          WHERE project_id=? AND state IN ('issued','sent','partially_paid','paid','overdue')
            AND pdf_status='ready' AND invoice_number IS NOT NULL
          ORDER BY COALESCE(issued_at,created_at) DESC LIMIT 50`,
      )
      .all(projectId) as Row[]
  ).map((row) => ({
    id: String(row.id),
    invoiceNumber: String(row.invoice_number),
    state: String(row.state),
    streamType: row.stream_type == null ? null : String(row.stream_type),
    issuedAt: row.issued_at == null ? null : String(row.issued_at),
    periodStart: row.period_start == null ? null : String(row.period_start),
    periodEnd: row.period_end == null ? null : String(row.period_end),
  }));
  return {
    projectId,
    projectNumber: String(project.project_number ?? ''),
    projectName: String(project.name ?? ''),
    clientId: String(project.client_id),
    clientName: String(project.client_name ?? ''),
    recipients,
    prefillTo: billing ? [billing.email] : clientBilling ? [clientBilling] : [],
    prefillCc: [OWNER_COPY_ADDRESS],
    ownCopyAddress: safeAddress(own?.email),
    invoices,
    documents: listAttachableDocuments(sqlite, principal, { projectId }).documents,
    maxPerList: INVOICE_RECIPIENTS_MAX,
    limits: EMAIL_DOCUMENT_LIMITS,
  };
}

export type ProjectDocumentsEmailInput = Readonly<{
  projectId: string;
  to: unknown;
  cc?: unknown;
  copyMe?: boolean;
  subject: unknown;
  body: unknown;
  /** One issued invoice of this project to send first (its PDF), or none. */
  invoiceId?: string | null;
  documents: EmailDocumentSelection;
  emailConfirmed?: boolean;
  emailFingerprint?: unknown;
}>;

/**
 * Addresses of portal accounts (team, finance, owner): internal, not the client (review
 * 2026-12-08). Lower-cased.
 */
function internalAddressSet(sqlite: DatabaseSync, addresses: readonly string[]): Set<string> {
  const found = new Set<string>();
  const statement = sqlite.prepare("SELECT 1 FROM user WHERE email IS NOT NULL AND LOWER(email)=LOWER(?) LIMIT 1");
  for (const address of addresses) if (statement.get(address)) found.add(address.toLowerCase());
  return found;
}

type Prepared = {
  /** Lower-cased To/CC addresses that belong to portal accounts. */
  internal: Set<string>;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  invoice: SendableInvoice | null;
  documents: FrozenEmailDocument[];
  previewFor: (recipient: string) => EmailPreview;
};

function prepare(
  sqlite: DatabaseSync,
  principal: Principal,
  input: ProjectDocumentsEmailInput,
): Prepared {
  assertCanEmailDocuments(sqlite, principal);
  projectRow(sqlite, input.projectId);
  const { to, cc } = normalizeInvoiceEmailRecipients(sqlite, principal, input);
  let copy: { subject: string; body: string };
  try {
    copy = projectDocumentsEmailCopy({ subject: input.subject, body: input.body });
  } catch (cause) {
    throw new ValidationError((cause as Error).message);
  }
  let invoice: SendableInvoice | null = null;
  const internal = internalAddressSet(sqlite, [...to, ...cc]);
  if (input.invoiceId) {
    invoice = loadSendableInvoice(sqlite, input.invoiceId);
    if (invoice.projectId !== input.projectId)
      throw new ValidationError('The invoice belongs to another project.');
    // An invoice (prices, totals) goes to the client only; the sender's own copy is allowed.
    const own = (sqlite.prepare('SELECT email FROM user WHERE id=?').get(principal.userId) as
      | { email?: string | null }
      | undefined)?.email?.toLowerCase();
    if ([...internal].some((address) => address !== own))
      throw new ValidationError(
        'An invoice can only be emailed to client addresses. Remove the team members or the invoice.',
      );
  }
  if (!input.documents?.documentIds?.length) throw new ValidationError('Choose at least one file.');
  const documents = freezeEmailDocuments(sqlite, principal, {
    ...input.documents,
    projectId: input.projectId,
    ...(invoice
      ? {
          excludeDocumentIds: invoiceReceiptsAppendixDocumentIds(sqlite, invoice.invoiceId),
          otherAttachmentBytes: invoice.pdfByteLength,
        }
      : {}),
  });
  const previewFor = (recipient: string) =>
    projectDocumentsEmailPreview({
      recipient,
      subject: copy.subject,
      body: copy.body,
      documents,
      invoice: invoice
        ? {
            invoiceNumber: invoice.invoiceNumber,
            pdfSha256: invoice.pdfSha256,
            pdfByteLength: invoice.pdfByteLength,
          }
        : null,
    });
  return { internal, to, cc, subject: copy.subject, body: copy.body, invoice, documents, previewFor };
}

const dialogPreview = (prepared: Prepared): EmailPreview => ({
  ...prepared.previewFor(prepared.to[0]!),
  to: [...prepared.to],
  cc: [...prepared.cc],
});

/** What the confirmation dialog shows. Read only; nothing is queued. */
export function previewProjectDocumentsEmail(
  sqlite: DatabaseSync,
  principal: Principal,
  input: ProjectDocumentsEmailInput,
): ConfirmedEmailPreview & {
  projectId: string;
  invoiceId: string | null;
  documents: FrozenEmailDocument[];
  separateDeliveries: true;
} {
  const prepared = prepare(sqlite, principal, input);
  return {
    ...withEmailFingerprint(dialogPreview(prepared)),
    projectId: input.projectId,
    invoiceId: prepared.invoice?.invoiceId ?? null,
    documents: prepared.documents,
    separateDeliveries: true,
  };
}

const deliveryStatus = (row: Row) =>
  String(row.last_error ?? '').startsWith('SMTP_DELIVERY_UNCERTAIN')
    ? 'uncertain'
    : String(row.last_error ?? '').startsWith('DELIVERY_IN_PROGRESS:')
      ? 'sending'
      : row.delivered_at
        ? 'accepted'
        : row.failed_at
          ? 'failed'
          : row.last_error
            ? 'retrying'
            : 'queued';

/**
 * Per-sender caps on "Send project files" (free subject and text from the company domain;
 * review 2026-12-08): new deliveries per rolling hour and per rolling day, counted from the
 * sender's outbox rows of this topic.
 */
export const PROJECT_DOCUMENTS_EMAIL_RATE_LIMITS = Object.freeze({ perHour: 30, perDay: 100 });
export const PROJECT_DOCUMENTS_EMAIL_RATE_LIMITED =
  'You have sent many project-file emails recently. Try again later.';

function assertWithinSendRate(sqlite: DatabaseSync, userId: string, adding: number, now: Date): void {
  if (adding <= 0) return;
  const count = (since: string) =>
    Number(
      (
        sqlite
          .prepare(
            `SELECT COUNT(*) n FROM outbox_event WHERE topic=? AND created_at>=?
               AND json_valid(payload_json) AND json_extract(payload_json,'$.requestedBy')=?`,
          )
          .get(PROJECT_DOCUMENTS_EMAIL_TOPIC, since, userId) as { n: number }
      ).n,
    );
  const hour = new Date(now.getTime() - 3_600_000).toISOString();
  const day = new Date(now.getTime() - 86_400_000).toISOString();
  if (
    count(hour) + adding > PROJECT_DOCUMENTS_EMAIL_RATE_LIMITS.perHour ||
    count(day) + adding > PROJECT_DOCUMENTS_EMAIL_RATE_LIMITS.perDay
  )
    throw new ValidationError(PROJECT_DOCUMENTS_EMAIL_RATE_LIMITED);
}

export type ProjectDocumentsSendResult = Readonly<{
  /**
   * `reused`: the same e-mail (same files, text and address) already had a delivery request,
   * so nothing new was queued for that address; `status` is that earlier request's status.
   */
  deliveries: Array<{ id: string; recipient: string; kind: 'to' | 'cc'; status: string; reused?: true }>;
  firstName: string;
  more: number;
}>;

/**
 * Queue the e-mail the person accepted: `emailConfirmed: true` plus the fingerprint of
 * `previewProjectDocumentsEmail` for exactly these inputs. One delivery per address, all in
 * one transaction (all or none).
 */
export function queueProjectDocumentsEmail(
  sqlite: DatabaseSync,
  principal: Principal,
  input: ProjectDocumentsEmailInput,
): ProjectDocumentsSendResult {
  assertCanEmailDocuments(sqlite, principal);
  if (input.emailConfirmed !== true || !isEmailFingerprint(input.emailFingerprint))
    throw new ValidationError('Email confirmation required');
  return runImmediateTransaction(sqlite, 'project-documents-email', () => {
    const prepared = prepare(sqlite, principal, input);
    let confirmed: string;
    try {
      confirmed = assertEmailConfirmed(dialogPreview(prepared), input);
    } catch (cause) {
      if (cause instanceof EmailConfirmationError) throw new ValidationError(cause.message);
      throw cause;
    }
    const deliveries: ProjectDocumentsSendResult['deliveries'] = [];
    const insertedIds: string[] = [];
    const inserted = { to: [] as string[], cc: [] as string[] };
    const nowDate = new Date();
    const now = nowDate.toISOString();
    // Idempotency key per address. A failed earlier request (failed_at set, not uncertain) can
    // be sent again: the key then takes the next attempt number.
    const keyFor = (recipient: string, emailFingerprint: string): { key: string; existing: Row | undefined } => {
      for (let attempt = 0; ; attempt += 1) {
        const key = `project-documents-email:v1:${createHash('sha256')
          .update(JSON.stringify(attempt ? [input.projectId, recipient, emailFingerprint, attempt] : [input.projectId, recipient, emailFingerprint]))
          .digest('hex')}`;
        const existing = sqlite.prepare('SELECT * FROM outbox_event WHERE idempotency_key=?').get(key) as
          | Row
          | undefined;
        if (!existing || deliveryStatus(existing) !== 'failed' || attempt >= 20) return { key, existing };
      }
    };
    const planned = (
      [
        ['to', prepared.to],
        ['cc', prepared.cc],
      ] as const
    ).flatMap(([kind, addresses]) =>
      addresses.map((recipient) => {
        const preview = prepared.previewFor(recipient);
        const emailFingerprint = emailPreviewFingerprint(preview);
        return { kind, recipient, preview, emailFingerprint, ...keyFor(recipient, emailFingerprint) };
      }),
    );
    assertWithinSendRate(
      sqlite,
      principal.userId,
      planned.filter((item) => !item.existing).length,
      nowDate,
    );
    for (const { kind, recipient, preview, emailFingerprint, key, existing } of planned) {
      if (existing) {
        const payload = JSON.parse(String(existing.payload_json)) as Row;
        if (
          existing.topic !== PROJECT_DOCUMENTS_EMAIL_TOPIC ||
          existing.aggregate_id !== input.projectId ||
          payload.recipient !== recipient ||
          payload.emailFingerprint !== emailFingerprint
        )
          throw new ConflictError('Project files email idempotency conflict');
        deliveries.push({ id: String(existing.id), recipient, kind, status: deliveryStatus(existing), reused: true });
        continue;
      }
      const id = newId();
      const invoice = prepared.invoice;
      sqlite
        .prepare(
          'INSERT INTO outbox_event(id,topic,aggregate_id,idempotency_key,payload_json,available_at,created_at) VALUES(?,?,?,?,?,?,?)',
        )
        .run(
          id,
          PROJECT_DOCUMENTS_EMAIL_TOPIC,
          input.projectId,
          key,
          JSON.stringify({
            emailConfirmed: true,
            emailFingerprint,
            ...(confirmed !== emailFingerprint ? { confirmedPreviewFingerprint: confirmed } : {}),
            projectId: input.projectId,
            recipient,
            recipientKind: kind,
            // Internal (own copy): delivery does not mark the invoice "sent".
            ...(prepared.internal.has(recipient.toLowerCase()) ? { recipientInternal: true } : {}),
            requestedBy: principal.userId,
            subject: prepared.subject,
            body: prepared.body,
            documents: prepared.documents,
            ...(invoice
              ? {
                  invoice: {
                    invoiceId: invoice.invoiceId,
                    pdfSha256: invoice.pdfSha256,
                    ...(invoice.revisionNumber ? { revisionNumber: invoice.revisionNumber } : {}),
                  },
                }
              : {}),
          }),
          now,
          now,
        );
      if (invoice)
        recordAuditEvent(sqlite, principal, 'invoice.send', 'invoice', invoice.invoiceId, {
          deliveryMethod: 'email_with_documents',
          deliveryStatus: 'queued',
          outboxEventId: id,
          topic: PROJECT_DOCUMENTS_EMAIL_TOPIC,
          projectId: input.projectId,
          recipient,
          recipientKind: kind,
          pdfSha256: invoice.pdfSha256,
          ...(invoice.revisionNumber ? { revisionNumber: invoice.revisionNumber } : {}),
          emailFingerprint,
          emailConfirmed: true,
          confirmedPreviewFingerprint: confirmed,
          subject: preview.subject,
          attachments: preview.attachments.map((attachment) => attachment.filename),
          documents: emailDocumentAuditList(prepared.documents),
        });
      insertedIds.push(id);
      inserted[kind].push(recipient);
      deliveries.push({ id, recipient, kind, status: 'queued' });
    }
    // Only the addresses actually queued now (re-used requests are not counted twice).
    recordEmailDocumentAccess(sqlite, principal, prepared.documents, {
      projectId: input.projectId,
      invoiceId: prepared.invoice?.invoiceId ?? null,
      topic: PROJECT_DOCUMENTS_EMAIL_TOPIC,
      to: inserted.to,
      cc: inserted.cc,
      outboxEventIds: insertedIds,
      confirmedPreviewFingerprint: confirmed,
    });
    // One audit row per send: who sent which text and files to whom (the body as a hash).
    // Audit actions are a closed, migration-owned list and ('artifact.access', 'project') is
    // not in it, so the row hangs on the first file sent (kind 'project_documents_email' tells
    // it apart from the per-file rows above; `projectId` and `documents` carry the rest).
    const firstDocumentId = prepared.documents[0]?.documentId;
    if (insertedIds.length && firstDocumentId)
      recordAuditEvent(sqlite, principal, 'artifact.access', 'document', firstDocumentId, {
        artifactType: 'project_documents_email',
        kind: 'project_documents_email',
        accessMethod: 'email',
        outcome: 'queued',
        topic: PROJECT_DOCUMENTS_EMAIL_TOPIC,
        projectId: input.projectId,
        invoiceId: prepared.invoice?.invoiceId ?? null,
        subject: prepared.subject,
        bodySha256: createHash('sha256').update(prepared.body, 'utf8').digest('hex'),
        bodyLength: prepared.body.length,
        recipients: { to: inserted.to, cc: inserted.cc },
        internalRecipients: [...inserted.to, ...inserted.cc].filter((address) =>
          prepared.internal.has(address.toLowerCase()),
        ),
        documents: emailDocumentAuditList(prepared.documents),
        outboxEventIds: insertedIds,
        confirmedPreviewFingerprint: confirmed,
      });
    const first = prepared.to[0]!;
    const name = projectRecipients(sqlite, projectRow(sqlite, input.projectId)).find(
      (recipient) => recipient.email === first,
    )?.name;
    return { deliveries, firstName: name ?? first, more: deliveries.length - 1 };
  });
}

/**
 * Delivery history of one invoice: its invoice e-mails and the project-file e-mails that
 * carried it, newest first, with the attachment names.
 */
export function listInvoiceEmailHistory(
  sqlite: DatabaseSync,
  principal: Principal,
  invoiceId: string,
): Array<{
  outboxEventId: string;
  topic: string;
  recipient: string;
  kind: 'to' | 'cc' | null;
  status: string;
  requestedAt: string;
  acceptedAt: string | null;
  requestedByName: string | null;
  attachments: Array<{ filename: string; byteLength: number | null; documentId: string | null }>;
}> {
  assertCanEmailDocuments(sqlite, principal);
  const rows = sqlite
    .prepare(
      `SELECT o.id,o.topic,o.payload_json,o.delivered_at,o.failed_at,o.last_error,o.created_at,u.name requester
         FROM outbox_event o
         LEFT JOIN user u ON u.id=json_extract(o.payload_json,'$.requestedBy')
        WHERE (o.topic='invoice.email.requested' AND o.aggregate_id=?)
           OR (o.topic=? AND json_valid(o.payload_json) AND json_extract(o.payload_json,'$.invoice.invoiceId')=?)
        ORDER BY o.created_at DESC,o.id DESC LIMIT 200`,
    )
    .all(invoiceId, PROJECT_DOCUMENTS_EMAIL_TOPIC, invoiceId) as Row[];
  const number = (sqlite.prepare('SELECT invoice_number FROM invoice WHERE id=?').get(invoiceId) as
    | { invoice_number?: string }
    | undefined)?.invoice_number;
  return rows.map((row) => {
    let payload: Row = {};
    try {
      payload = JSON.parse(String(row.payload_json)) as Row;
    } catch {
      payload = {};
    }
    const documents = Array.isArray(payload.documents) ? (payload.documents as Row[]) : [];
    const kind = payload.recipientKind === 'to' || payload.recipientKind === 'cc' ? payload.recipientKind : null;
    return {
      outboxEventId: String(row.id),
      topic: String(row.topic),
      recipient: String(payload.recipient ?? ''),
      kind,
      status: deliveryStatus(row),
      requestedAt: String(row.created_at),
      acceptedAt: row.delivered_at == null ? null : String(row.delivered_at),
      requestedByName: row.requester == null ? null : String(row.requester),
      attachments: [
        ...(number && (row.topic === 'invoice.email.requested' || payload.invoice)
          ? [{ filename: invoiceAttachmentFilename(number), byteLength: null, documentId: null }]
          : []),
        ...documents.map((document) => ({
          filename: String(document.filename ?? ''),
          byteLength: Number.isSafeInteger(document.byteLength) ? Number(document.byteLength) : null,
          documentId: typeof document.documentId === 'string' ? document.documentId : null,
        })),
      ],
    };
  });
}
