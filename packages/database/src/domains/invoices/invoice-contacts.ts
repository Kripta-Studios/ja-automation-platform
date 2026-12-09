import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, canManageClients, type Principal } from '@ja/domain';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { activeClientContactSql, clientContactArchiveSupported } from './client-contact-archive-schema.ts';
import {
  invoiceEmailRecipient,
  normalizeInvoiceEmailRecipients,
  previewInvoiceEmail,
  queueConfirmedInvoiceEmailRecipients,
} from './invoice-email.ts';
import { draftBillToChoice, resolveInvoiceBillTo } from '../clients/client-offices.ts';
import { INVOICE_RECIPIENTS_MAX, OWNER_COPY_ADDRESS } from './invoice-snapshot-presentation.ts';
import type { EmailDocumentSelection } from '../documents/document-email.ts';
import { listInvoiceAttachableDocuments } from './invoice-billed-documents.ts';

/**
 * R2 contacts and send form (plan 04, section 9):
 * - archive instead of delete (`client_contact.archived_at`), Undo = restore, audited with
 *   the full before row (`client_contact.archive` / `client_contact.restore`);
 * - the send form: To prefilled (invoice recipients -> project billing contact -> client
 *   billing e-mail), a picker of the client's active contacts, CC, "Send me a copy".
 *
 * An archived contact is never offered as a recipient. A billing rule or an issued snapshot
 * that points to an archived contact keeps working (the row stays; the snapshot has a copy).
 */

type Row = Record<string, unknown>;

const CONTACT_COLUMNS =
  'id,client_id,name,email,phone,role,company,location,notes,contact_type,is_billing_contact,is_primary,created_at,updated_at,version';

function authorizeClients(sqlite: DatabaseSync, principal: Principal) {
  assertActiveAccount(sqlite, principal, AccessDeniedError);
  const user = sqlite.prepare('SELECT role FROM user WHERE id=?').get(principal.userId) as { role?: string } | undefined;
  if (!canManageClients(principal) || user?.role !== principal.role)
    throw new AccessDeniedError('Client administration required');
  assertLiveSession(sqlite, principal, AccessDeniedError);
}

function authorizeBilling(sqlite: DatabaseSync, principal: Principal) {
  assertActiveAccount(sqlite, principal, AccessDeniedError);
  const user = sqlite.prepare('SELECT role FROM user WHERE id=?').get(principal.userId) as { role?: string } | undefined;
  if (!canManageBilling(principal) || user?.role !== principal.role)
    throw new AccessDeniedError('Active Finance or Owner account required');
  assertLiveSession(sqlite, principal, AccessDeniedError);
}

function requireArchiveSchema(sqlite: DatabaseSync) {
  if (!clientContactArchiveSupported(sqlite))
    throw new ConflictError('Archiving contacts needs the R2 database update. Ask support to apply it.');
}

export type ClientContactDto = Readonly<{
  id: string;
  clientId: string;
  name: string;
  email: string | null;
  role: string | null;
  isBillingContact: boolean;
  isPrimary: boolean;
  archivedAt: string | null;
}>;

const toDto = (row: Row): ClientContactDto => ({
  id: String(row.id),
  clientId: String(row.client_id),
  name: String(row.name),
  email: row.email == null ? null : String(row.email),
  role: row.role == null ? null : String(row.role),
  isBillingContact: Number(row.is_billing_contact) === 1,
  isPrimary: Number(row.is_primary) === 1,
  archivedAt: row.archived_at == null ? null : String(row.archived_at),
});

/** Billing streams (projects) whose invoices go to this contact ("receives the invoices of N projects"). */
function contactUse(sqlite: DatabaseSync, contactId: string) {
  return Number(
    (
      sqlite
        .prepare('SELECT COUNT(DISTINCT project_id) n FROM billing_rule WHERE billing_contact_id=? AND enabled=1')
        .get(contactId) as { n: number }
    ).n,
  );
}

/**
 * "Archive" (no confirmation; the toast offers Undo for 10 seconds). Keeps the row, clears
 * billing / primary flags so the contact is no longer a default recipient.
 */
export function archiveClientContact(sqlite: DatabaseSync, principal: Principal, contactId: string) {
  authorizeClients(sqlite, principal);
  requireArchiveSchema(sqlite);
  return runImmediateTransaction(sqlite, 'client-contact-archive', () => {
    authorizeClients(sqlite, principal);
    const before = sqlite
      .prepare(`SELECT ${CONTACT_COLUMNS},archived_at FROM client_contact WHERE id=?`)
      .get(contactId) as Row | undefined;
    if (!before) throw new ValidationError('Contact not found');
    if (before.archived_at)
      return { contact: toDto(before), archived: false, inUseProjects: contactUse(sqlite, contactId) };
    const at = new Date().toISOString();
    const updated = sqlite
      .prepare(
        'UPDATE client_contact SET archived_at=?,is_billing_contact=0,is_primary=0,updated_at=?,version=version+1 WHERE id=? AND archived_at IS NULL',
      )
      .run(at, at, contactId);
    if (updated.changes !== 1) throw new ConflictError('Contact changed. Reload and try again.');
    const inUseProjects = contactUse(sqlite, contactId);
    recordAuditEvent(sqlite, principal, 'client_contact.archive', 'client_contact', contactId, {
      clientId: before.client_id,
      before,
      after: { archivedAt: at, isBillingContact: false, isPrimary: false },
      inUseProjects,
    });
    const after = sqlite
      .prepare(`SELECT ${CONTACT_COLUMNS},archived_at FROM client_contact WHERE id=?`)
      .get(contactId) as Row;
    return { contact: toDto(after), archived: true, inUseProjects };
  });
}

/**
 * "Undo" / "Restore": clears `archived_at` and puts back the billing / primary flags of the
 * last archive (primary only when no other contact of the client became primary meanwhile).
 */
export function restoreClientContact(sqlite: DatabaseSync, principal: Principal, contactId: string) {
  authorizeClients(sqlite, principal);
  requireArchiveSchema(sqlite);
  return runImmediateTransaction(sqlite, 'client-contact-restore', () => {
    authorizeClients(sqlite, principal);
    const row = sqlite
      .prepare(`SELECT ${CONTACT_COLUMNS},archived_at FROM client_contact WHERE id=?`)
      .get(contactId) as Row | undefined;
    if (!row) throw new ValidationError('Contact not found');
    if (!row.archived_at) return { contact: toDto(row), restored: false };
    const lastArchive = sqlite
      .prepare(
        "SELECT before_json FROM audit_event WHERE action='client_contact.archive' AND entity_type='client_contact' AND entity_id=? ORDER BY occurred_at DESC,rowid DESC LIMIT 1",
      )
      .get(contactId) as { before_json: string | null } | undefined;
    let previous: Row = {};
    try {
      previous = JSON.parse(String(lastArchive?.before_json ?? '{}')) as Row;
    } catch {
      previous = {};
    }
    const billing = Number(previous.is_billing_contact) === 1 ? 1 : 0;
    const otherPrimary = sqlite
      .prepare(
        `SELECT 1 FROM client_contact WHERE client_id=? AND id<>? AND is_primary=1${activeClientContactSql(sqlite)} LIMIT 1`,
      )
      .get(String(row.client_id), contactId);
    const primary = Number(previous.is_primary) === 1 && !otherPrimary ? 1 : 0;
    const at = new Date().toISOString();
    const updated = sqlite
      .prepare(
        'UPDATE client_contact SET archived_at=NULL,is_billing_contact=?,is_primary=?,updated_at=?,version=version+1 WHERE id=? AND archived_at IS NOT NULL',
      )
      .run(billing, primary, at, contactId);
    if (updated.changes !== 1) throw new ConflictError('Contact changed. Reload and try again.');
    recordAuditEvent(sqlite, principal, 'client_contact.restore', 'client_contact', contactId, {
      clientId: row.client_id,
      before: { archivedAt: row.archived_at, isBillingContact: false, isPrimary: false },
      after: { archivedAt: null, isBillingContact: billing === 1, isPrimary: primary === 1 },
    });
    const after = sqlite
      .prepare(`SELECT ${CONTACT_COLUMNS},archived_at FROM client_contact WHERE id=?`)
      .get(contactId) as Row;
    return { contact: toDto(after), restored: true };
  });
}

/** Active contacts (default) or the archived ones ("Show archived (n)") of one client. */
export function listClientContactsByArchive(
  sqlite: DatabaseSync,
  principal: Principal,
  clientId: string,
  options: Readonly<{ archived?: boolean }> = {},
) {
  authorizeClients(sqlite, principal);
  if (!sqlite.prepare('SELECT 1 FROM client WHERE id=?').get(clientId)) throw new ValidationError('Client not found');
  const supported = clientContactArchiveSupported(sqlite);
  const archivedColumn = supported ? 'archived_at' : 'NULL archived_at';
  const where = supported ? (options.archived ? ' AND archived_at IS NOT NULL' : ' AND archived_at IS NULL') : '';
  const rows =
    !supported && options.archived
      ? []
      : (sqlite
          .prepare(
            `SELECT ${CONTACT_COLUMNS},${archivedColumn} FROM client_contact WHERE client_id=?${where} ORDER BY is_primary DESC,name`,
          )
          .all(clientId) as Row[]);
  const archivedCount = supported
    ? Number(
        (
          sqlite
            .prepare('SELECT COUNT(*) n FROM client_contact WHERE client_id=? AND archived_at IS NOT NULL')
            .get(clientId) as { n: number }
        ).n,
      )
    : 0;
  return { contacts: rows.map(toDto), archivedCount, archiveSupported: supported };
}

// ---------------------------------------------------------------------------------------------
// Send form
// ---------------------------------------------------------------------------------------------

export type SendFormRecipient = Readonly<{
  email: string;
  name: string | null;
  source: 'invoice' | 'billing_contact' | 'billing_rule' | 'office' | 'client' | 'owner_copy';
}>;

export type InvoiceSendForm = Readonly<{
  invoiceId: string;
  invoiceNumber: string | null;
  clientId: string;
  projectId: string;
  to: SendFormRecipient[];
  cc: SendFormRecipient[];
  contacts: Array<SendFormContact>;
  /** The signed-in user's address for "Send me a copy". */
  ownCopyAddress: string | null;
  /** Addresses already sent to (delivery history). */
  alreadySentTo: string[];
  /** The client's billing e-mail (last prefill fallback), or null. */
  clientBillingEmail: string | null;
  maxPerList: number;
}>;

export type SendFormContact = {
  id: string;
  name: string;
  email: string;
  role: string | null;
  isBilling: boolean;
  isPrimary: boolean;
};

function invoiceContext(sqlite: DatabaseSync, invoiceId: string) {
  const invoice = sqlite
    .prepare(
      `SELECT i.id,i.invoice_number,i.state,i.project_id,i.billing_rule_id,i.snapshot_json,p.client_id,
              c.billing_email,c.display_name,br.billing_contact_id,br.recipient_email
         FROM invoice i JOIN project p ON p.id=i.project_id JOIN client c ON c.id=p.client_id
         LEFT JOIN billing_rule br ON br.id=i.billing_rule_id
        WHERE i.id=?`,
    )
    .get(invoiceId) as Row | undefined;
  if (!invoice) throw new ValidationError('Invoice not found');
  return invoice;
}

function safeAddress(value: unknown): string | null {
  try {
    return value == null || value === '' ? null : invoiceEmailRecipient(value);
  } catch {
    return null;
  }
}

function activeContacts(sqlite: DatabaseSync, clientId: string): SendFormContact[] {
  return (
    sqlite
      .prepare(
        `SELECT id,name,email,role,is_billing_contact,is_primary FROM client_contact WHERE client_id=? AND email IS NOT NULL AND email<>''${activeClientContactSql(sqlite)} ORDER BY is_billing_contact DESC,is_primary DESC,name`,
      )
      .all(clientId) as Row[]
  ).flatMap((row) => {
    const email = safeAddress(row.email);
    return email
      ? [
          {
            id: String(row.id),
            name: String(row.name),
            email,
            role: row.role == null ? null : String(row.role),
            isBilling: Number(row.is_billing_contact) === 1,
            isPrimary: Number(row.is_primary) === 1,
          },
        ]
      : [];
  });
}

/** The prefilled send form of an issued invoice (or the To/CC picker of a draft). */
export function invoiceSendForm(sqlite: DatabaseSync, principal: Principal, invoiceId: string): InvoiceSendForm {
  authorizeBilling(sqlite, principal);
  const invoice = invoiceContext(sqlite, invoiceId);
  const clientId = String(invoice.client_id);
  const contacts = activeContacts(sqlite, clientId);
  const nameOf = (email: string) => contacts.find((contact) => contact.email === email)?.name ?? null;
  const to: SendFormRecipient[] = [];
  const cc: SendFormRecipient[] = [];
  const add = (list: SendFormRecipient[], email: string | null, source: SendFormRecipient['source'], name?: string | null) => {
    if (!email || to.some((r) => r.email === email) || cc.some((r) => r.email === email)) return;
    if (list.length >= INVOICE_RECIPIENTS_MAX) return;
    list.push({ email, name: name ?? nameOf(email), source });
  };
  const own = draftBillToChoice(invoice.snapshot_json).recipients;
  if (own) {
    for (const email of own.to) add(to, safeAddress(email), 'invoice');
    for (const email of own.cc) add(cc, safeAddress(email), 'invoice');
  } else if (invoice.state === 'draft' || invoice.state === 'approved') {
    const billTo = resolveInvoiceBillTo(sqlite, invoiceId);
    for (const email of billTo.recipients.to) {
      const source = billTo.recipientsSource === 'project'
        ? contacts.some((entry) => entry.id === invoice.billing_contact_id && entry.email === email)
          ? 'billing_contact' : 'billing_rule'
        : billTo.recipientsSource === 'none' ? 'client' : billTo.recipientsSource;
      add(to, safeAddress(email), source);
    }
  } else {
    // Older issued invoices without frozen recipients retain their existing defaults.
    const contact = contacts.find((entry) => entry.id === invoice.billing_contact_id);
    if (contact) add(to, contact.email, 'billing_contact', contact.name);
    if (!to.length) add(to, safeAddress(invoice.recipient_email), 'billing_rule');
    if (!to.length) add(to, safeAddress(invoice.billing_email), 'client');
  }
  add(cc, OWNER_COPY_ADDRESS, 'owner_copy');
  const user = sqlite.prepare('SELECT email FROM user WHERE id=?').get(principal.userId) as { email?: string } | undefined;
  const alreadySentTo = [
    ...new Set(
      (
        sqlite
          .prepare("SELECT payload_json FROM outbox_event WHERE topic='invoice.email.requested' AND aggregate_id=? ORDER BY created_at")
          .all(invoiceId) as Array<{ payload_json: string }>
      )
        .map((row) => {
          try {
            return String((JSON.parse(row.payload_json) as Row).recipient ?? '');
          } catch {
            return '';
          }
        })
        .filter(Boolean),
    ),
  ];
  return {
    invoiceId,
    invoiceNumber: invoice.invoice_number == null ? null : String(invoice.invoice_number),
    clientId,
    projectId: String(invoice.project_id),
    to,
    cc,
    contacts,
    ownCopyAddress: safeAddress(user?.email),
    alreadySentTo,
    clientBillingEmail: safeAddress(invoice.billing_email),
    maxPerList: INVOICE_RECIPIENTS_MAX,
  };
}

/** The client of an invoice (for "Add contact" inline, which uses the audited create path). */
export function invoiceClientId(sqlite: DatabaseSync, principal: Principal, invoiceId: string): string {
  authorizeBilling(sqlite, principal);
  return String(invoiceContext(sqlite, invoiceId).client_id);
}

export type InvoiceSendResult = Readonly<{
  deliveries: Array<{ id: string; recipient: string; kind: 'to' | 'cc'; status: string; reused?: true }>;
  /** For the toast "Sent to {name} and {count} more." */
  firstName: string;
  more: number;
  /**
   * Addresses that already had this exact e-mail (nothing new queued for them). The send form
   * says "Already sent to … earlier — not sent again" and offers "Send again".
   */
  reusedTo: string[];
  /**
   * Addresses whose earlier identical e-mail is unclear (the mail server did not confirm it).
   * When there is one, NOTHING is queued for any address (all or nothing): the form says
   * "Unclear — check before sending again" and only "Send again" (owner) sends.
   */
  uncertainTo?: string[];
}>;

/** Rolls back a To/CC send that met an unclear earlier delivery (see `uncertainTo`). */
class UnclearEarlierDelivery extends Error {
  readonly deliveries: InvoiceSendResult['deliveries'];
  constructor(deliveries: InvoiceSendResult['deliveries']) {
    super('Unclear earlier delivery');
    this.deliveries = deliveries;
  }
}

/**
 * Sends the current version of an issued invoice to 1..5 "To" and 0..5 "CC" addresses, only
 * after the confirmation dialog: `emailConfirmed: true` plus the `emailFingerprint` of
 * `previewInvoiceEmail` for exactly these recipients (owner rule 2026-12-04: the app never
 * sends an e-mail on its own; core/email-preview.ts). A missing or different fingerprint
 * queues nothing.
 *
 * Each address is queued as its own delivery (one `invoice.send` audit each, de-duplicated
 * on invoice + address + PDF hash), all in one transaction: either every address is queued
 * or none. Owner decision: CC addresses stay separate deliveries ("Each address gets its own
 * email."); they are recorded as `kind: 'cc'`.
 *
 * Unclear earlier delivery (browser check 2026-12-09): when one address already had this exact
 * e-mail and that delivery is unclear (no "Send again" nonce), the whole send rolls back, so
 * the form's "unclear" answer is true for every address: nothing new was queued. The result
 * then lists only the unclear deliveries (`uncertainTo`).
 */
export function queueInvoiceEmailToRecipients(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Readonly<{
    invoiceId: string;
    to: unknown;
    cc?: unknown;
    copyMe?: boolean;
    emailConfirmed?: boolean;
    emailFingerprint?: unknown;
    /** Project files to attach, exactly as previewed; absent = the billed documents ticked by default. */
    documents?: EmailDocumentSelection;
    /** The other invoice of an hours + expenses pair sent together (pair rule). */
    pairedInvoiceId?: string;
    /** "Send again" confirmed in the dialog: a new delivery even for an address already sent. */
    resendNonce?: string;
  }>,
): InvoiceSendResult {
  authorizeBilling(sqlite, principal);
  if (input.emailConfirmed !== true) throw new ValidationError('Email confirmation required');
  const { to, cc } = normalizeInvoiceEmailRecipients(sqlite, principal, input);
  try {
    return queueRecipientsOnce(sqlite, principal, input, to, cc);
  } catch (error) {
    if (!(error instanceof UnclearEarlierDelivery)) throw error;
    const first = error.deliveries[0]!.recipient;
    return {
      deliveries: error.deliveries,
      firstName: first,
      more: error.deliveries.length - 1,
      reusedTo: error.deliveries.map((delivery) => delivery.recipient),
      uncertainTo: error.deliveries.map((delivery) => delivery.recipient),
    };
  }
}

function queueRecipientsOnce(
  sqlite: DatabaseSync,
  principal: Principal,
  input: Parameters<typeof queueInvoiceEmailToRecipients>[2],
  to: readonly string[],
  cc: readonly string[],
): InvoiceSendResult {
  return runImmediateTransaction(sqlite, 'invoice-email-recipients', () => {
    authorizeBilling(sqlite, principal);
    const deliveries = queueConfirmedInvoiceEmailRecipients(sqlite, principal, {
      invoiceId: input.invoiceId,
      to,
      cc,
      emailConfirmed: input.emailConfirmed,
      emailFingerprint: input.emailFingerprint,
      ...(input.documents ? { documents: input.documents } : {}),
      ...(input.pairedInvoiceId ? { pairedInvoiceId: input.pairedInvoiceId } : {}),
      ...(input.resendNonce ? { resendNonce: input.resendNonce } : {}),
    });
    const unclear = deliveries.filter((delivery) => delivery.status === 'uncertain');
    // All or nothing: never queue the other addresses while the form reports "unclear".
    if (unclear.length && deliveries.some((delivery) => !delivery.reused))
      throw new UnclearEarlierDelivery(
        unclear.map(({ id, recipient, kind, status }) => ({ id, recipient, kind, status, reused: true as const })),
      );
    const invoice = invoiceContext(sqlite, input.invoiceId);
    const contacts = activeContacts(sqlite, String(invoice.client_id));
    const first = to[0]!;
    return {
      deliveries,
      firstName: contacts.find((contact) => contact.email === first)?.name ?? first,
      more: deliveries.length - 1,
      reusedTo: deliveries.filter((delivery) => delivery.reused).map((delivery) => delivery.recipient),
    };

  });
}


/**
 * Hours and expense invoices issued together: show each message with that invoice's saved recipients.
 * `documents[i]` are the project files attached to invoice `ids[i]`; a file goes with one of the
 * two invoices only. `documents[i]` absent: the billed documents ticked by default, with the pair
 * rule (owner answer 1: the service reports go once, on the hours invoice) and never a file the
 * other invoice already carries.
 */
export function previewInvoiceEmailPair(
  sqlite: DatabaseSync,
  principal: Principal,
  ids: readonly string[],
  documents: ReadonlyArray<EmailDocumentSelection | undefined> = [],
) {
  authorizeBilling(sqlite, principal);
  const chosen = documents.flatMap((selection) => [...(selection?.documentIds ?? [])]);
  if (new Set(chosen).size !== chosen.length)
    throw new ValidationError('Attach each file to one of the two invoices only.');
  if (ids.length !== 2 || ids[0] === ids[1]) throw new ValidationError('Choose two different invoices.');
  const rows = sqlite.prepare(
    'SELECT project_id,stream_type,period_start,period_end FROM invoice WHERE id IN (?,?)',
  ).all(ids[0]!, ids[1]!) as Array<{ project_id: string; stream_type: string; period_start: string; period_end: string }>;
  const [a, b] = rows;
  if (!a || !b || a.project_id !== b.project_id || a.period_end < b.period_start || b.period_end < a.period_start ||
      !rows.some(row => row.stream_type === 'labor') || !rows.some(row => row.stream_type === 'expense'))
    throw new ValidationError('Choose the hours and expense invoices for the same project and period.');
  const resolved = resolvePairDocumentSelections(sqlite, principal, ids, documents);
  return ids.map((invoiceId, index) => {
    const form = invoiceSendForm(sqlite, principal, invoiceId);
    return previewInvoiceEmail(sqlite, principal, {
      invoiceId, to: form.to.map(item => item.email), cc: form.cc.map(item => item.email),
      documents: resolved[index]!,
      pairedInvoiceId: ids[1 - index]!,
    });
  });
}

/** Explicit file lists for both invoices of a pair (absent ones become the default ticks). */
function resolvePairDocumentSelections(
  sqlite: DatabaseSync,
  principal: Principal,
  ids: readonly string[],
  documents: ReadonlyArray<EmailDocumentSelection | undefined>,
): EmailDocumentSelection[] {
  const explicit = new Set(documents.flatMap((selection) => [...(selection?.documentIds ?? [])]));
  const taken = new Set<string>();
  return ids.map((invoiceId, index) => {
    const selection = documents[index];
    if (selection) return selection;
    const defaults = listInvoiceAttachableDocuments(sqlite, principal, invoiceId, {
      pairedInvoiceId: ids[1 - index]!,
    }).defaultDocumentIds.filter((id) => !explicit.has(id) && !taken.has(id));
    defaults.forEach((id) => taken.add(id));
    return { documentIds: defaults, sensitiveConfirmedIds: [] };
  });
}

/**
 * The pair send met an e-mail that was already requested before (same invoice, address, PDF
 * and text) whose delivery is unclear (`unclear`: it may have arrived) or failed
 * (`already_sent`). Nothing was queued for either invoice (all or nothing). The review then
 * offers "Send again" (a new `resendNonce`; owner only after an unclear delivery).
 */
export class InvoiceEmailPairResendError extends ConflictError {
  readonly code: 'INVOICE_EMAIL_PAIR_ALREADY_SENT' | 'INVOICE_EMAIL_PAIR_UNCLEAR';
  readonly reason: 'already_sent' | 'unclear';
  readonly reusedTo: string[];
  constructor(reason: 'already_sent' | 'unclear', reusedTo: string[]) {
    super(
      reason === 'unclear'
        ? 'Unclear — check before sending again. Nothing was sent.'
        : 'These emails were already sent. Nothing was sent again.',
    );
    this.reason = reason;
    this.code = reason === 'unclear' ? 'INVOICE_EMAIL_PAIR_UNCLEAR' : 'INVOICE_EMAIL_PAIR_ALREADY_SENT';
    this.reusedTo = reusedTo;
  }
}

/**
 * Re-read both messages under the same write lock. A stale message rolls back both delivery
 * requests. An address that already had that exact e-mail (queued or accepted) is not sent
 * again and comes back with `reused: true` (the review says so and offers "Send again"); if
 * one of those earlier deliveries is unclear or failed, nothing is queued for either invoice
 * and `InvoiceEmailPairResendError` says so. `resendNonce` (from "Send again", after the person
 * saw both e-mails once more) queues one new delivery per address.
 */
export function queueInvoiceEmailPair(
  sqlite: DatabaseSync,
  principal: Principal,
  input: {
    emailConfirmed: boolean;
    invoices: ReadonlyArray<{
      invoiceId: string;
      fingerprint: string;
      documentIds?: readonly string[];
      sensitiveConfirmedIds?: readonly string[];
    }>;
    /** "Send again" confirmed in the review: one token for both e-mails. */
    resendNonce?: string;
  },
) {
  authorizeBilling(sqlite, principal);
  if (input.emailConfirmed !== true) throw new ValidationError('Email confirmation required');
  // `documentIds` absent: the billed documents ticked by default; `[]`: the invoice PDF only.
  const selections = input.invoices.map((item): EmailDocumentSelection | undefined =>
    item.documentIds
      ? { documentIds: item.documentIds, sensitiveConfirmedIds: item.sensitiveConfirmedIds ?? [] }
      : undefined,
  );
  return runImmediateTransaction(sqlite, 'invoice-email-pair', () => {
    const previews = previewInvoiceEmailPair(
      sqlite,
      principal,
      input.invoices.map(item => item.invoiceId),
      selections,
    );
    const results = previews.map((preview, index) => {
      const queued = queueInvoiceEmailToRecipients(sqlite, principal, {
        invoiceId: preview.invoiceId, to: preview.to, cc: preview.cc, emailConfirmed: true,
        emailFingerprint: input.invoices[index]!.fingerprint,
        // Exactly the files of the preview just rebuilt (defaults already resolved).
        documents: {
          documentIds: preview.documents.map((document) => document.documentId),
          sensitiveConfirmedIds: preview.documents
            .filter((document) => document.sensitiveConfirmed)
            .map((document) => document.documentId),
        },
        pairedInvoiceId: input.invoices[1 - index]!.invoiceId,
        ...(input.resendNonce ? { resendNonce: input.resendNonce } : {}),
      });
      return { invoiceId: preview.invoiceId, deliveries: queued.deliveries };
    });
    const blocked = results.flatMap((result) =>
      result.deliveries.filter((delivery) => delivery.status === 'uncertain' || delivery.status === 'failed'),
    );
    if (blocked.length)
      throw new InvoiceEmailPairResendError(
        blocked.some((delivery) => delivery.status === 'uncertain') ? 'unclear' : 'already_sent',
        [...new Set(blocked.map((delivery) => delivery.recipient))],
      );
    return results;
  });
}
