import type { PortalLocale } from '$lib/portal-i18n';
import { invoiceActionsText, type InvoiceActionsCopyKey } from '../invoice-actions-copy';
import { contactsText } from '../client-contacts-copy';

/**
 * Pure helpers of the R2 invoice actions (plan 04 sections 8, 9 and 13). No DOM, no fetch:
 * the components call these, and tests/regression/r2-invoice-*.test.ts check them directly.
 */

type Row = Record<string, unknown>;

/** Invoice states in which the three after-issue actions are offered. */
export const ISSUED_ACTION_STATES = ['issued', 'sent', 'partially_paid', 'overdue', 'paid'] as const;

/** "Cancelled" in the owner's words is the void lifecycle state (plan 04 section 13.3). */
export function isCancelledInvoice(row: Row): boolean {
  return String(row.state ?? '').toLowerCase() === 'void';
}

/**
 * Cancelled invoices are hidden by default in every list; the "Show cancelled" chip brings
 * them back. A pinned id (the invoice the URL opened) always stays visible.
 */
export function withoutCancelled<T extends Row>(
  rows: readonly T[],
  showCancelled: boolean,
  pinnedId = '',
): T[] {
  if (showCancelled) return [...rows];
  return rows.filter((row) => !isCancelledInvoice(row) || (pinnedId && String(row.id) === pinnedId));
}

export function cancelledCount(rows: readonly Row[]): number {
  return rows.filter(isCancelledInvoice).length;
}

// ---------------------------------------------------------------- title (section 8)

export const INVOICE_TITLE_MAX = 120;

/** Trimmed title as stored: plain text, one line. Empty means "no title" (today's output). */
export function normalizeInvoiceTitle(value: string): string {
  return value.trim();
}

/** The copy key of the problem with a typed title, or null when it can be saved. */
export function invoiceTitleProblem(value: string): Extract<
  InvoiceActionsCopyKey,
  'titleTooLong' | 'titleOneLine'
> | null {
  if (/[\r\n]/u.test(value)) return 'titleOneLine';
  if ([...normalizeInvoiceTitle(value)].length > INVOICE_TITLE_MAX) return 'titleTooLong';
  return null;
}

/** Reads the title from the draft or issued snapshot; absent key = empty. */
export function snapshotInvoiceTitle(...sources: unknown[]): string {
  for (const source of sources) {
    if (!source) continue;
    let value: unknown = source;
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch {
        continue;
      }
    }
    if (value && typeof value === 'object') {
      const title = (value as Row).invoiceTitle ?? (value as Row).invoice_title;
      if (typeof title === 'string') return title;
    }
  }
  return '';
}

// ------------------------------------------------- cancel and make a new one (13.3)

export type ReleasedCounts = { time: number; expense: number; extraDays: number };

export type CancelPreview = {
  released: ReleasedCounts | null;
  sentTo: string | null;
};

const count = (value: unknown): number => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : 0;
};

/** Reads the counts the dry run (or the 200 answer) gives; unknown shape = null. */
export function readReleasedCounts(value: unknown): ReleasedCounts | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Row;
  return { time: count(row.time), expense: count(row.expense), extraDays: count(row.extraDays) };
}

function listTag(locale: PortalLocale): string {
  return locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US';
}

/**
 * "7 hours entries and 6 extras days go back to "ready to invoice"." A part with 0 is left
 * out; each part and the sentence have their singular twin. Null when nothing is released
 * or the counts are unknown (the dialog then shows the help line only).
 */
export function cancelBodyText(locale: PortalLocale, released: ReleasedCounts | null): string | null {
  if (!released) return null;
  const parts: string[] = [];
  if (released.time) parts.push(invoiceActionsText(locale, 'partEntries', { count: released.time }));
  if (released.expense)
    parts.push(invoiceActionsText(locale, 'partExpenses', { count: released.expense }));
  if (released.extraDays)
    parts.push(invoiceActionsText(locale, 'partDays', { count: released.extraDays }));
  if (!parts.length) return null;
  const total = released.time + released.expense + released.extraDays;
  const list = new Intl.ListFormat(listTag(locale), { style: 'long', type: 'conjunction' }).format(parts);
  return invoiceActionsText(locale, 'cancelBody', { list, count: total });
}

export type CancelBlockCode = 'HAS_PAYMENTS' | 'HAS_CREDIT_NOTE' | 'CHANGED';

export type CancelBlock = {
  code: CancelBlockCode;
  message: string;
  fixLabel: string;
  fixHref: string;
};

/**
 * The 409 answer of cancel-and-replace as one block message + one button (writing rule 6).
 * The server's own `fix.href` wins; the fallbacks lead to the place where the block lifts.
 */
export function cancelBlock(
  locale: PortalLocale,
  body: unknown,
  fallback: { paymentsHref: string; creditNoteHref: string; reloadHref: string },
  basePath = '',
): CancelBlock | null {
  if (!body || typeof body !== 'object') return null;
  const row = body as Row;
  const code = String(row.code ?? '');
  const fix = row.fix && typeof row.fix === 'object' ? (row.fix as Row) : {};
  const href = appHref(basePath, fix.href);
  if (code === 'HAS_PAYMENTS')
    return {
      code,
      message: invoiceActionsText(locale, 'blockPayments'),
      fixLabel: invoiceActionsText(locale, 'blockPaymentsFix'),
      fixHref: href || fallback.paymentsHref,
    };
  if (code === 'HAS_CREDIT_NOTE')
    return {
      code,
      message: invoiceActionsText(locale, 'blockCredit'),
      fixLabel: invoiceActionsText(locale, 'blockCreditFix'),
      fixHref: href || fallback.creditNoteHref,
    };
  if (code === 'CHANGED')
    return {
      code,
      message: invoiceActionsText(locale, 'blockChanged'),
      fixLabel: invoiceActionsText(locale, 'blockChangedFix'),
      fixHref: href || fallback.reloadHref,
    };
  return null;
}

export type CancelAndReplaceResult = {
  cancelledInvoiceId: string;
  cancelledNumber: string;
  released: ReleasedCounts | null;
  newInvoice: {
    projectId: string;
    periodStart: string;
    periodEnd: string;
    stream: string;
    replacesInvoiceId: string;
    billingRuleId?: string;
    prefill: {
      lineGrouping?: string;
      title?: string;
      purchaseNo?: string;
      recipients?: { to: string[]; cc: string[] };
    };
  } | null;
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Reads the 200 answer of POST /app/api/invoices/[id]/cancel-and-replace. */
export function readCancelAndReplace(body: unknown): CancelAndReplaceResult | null {
  if (!body || typeof body !== 'object') return null;
  const row = body as Row;
  const id = text(row.cancelledInvoiceId);
  if (!id) return null;
  const next = row.newInvoice && typeof row.newInvoice === 'object' ? (row.newInvoice as Row) : null;
  const prefill = next?.prefill && typeof next.prefill === 'object' ? (next.prefill as Row) : {};
  const recipients =
    prefill.recipients && typeof prefill.recipients === 'object' ? (prefill.recipients as Row) : null;
  const list = (value: unknown) =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  return {
    cancelledInvoiceId: id,
    cancelledNumber: text(row.cancelledNumber),
    released: readReleasedCounts(row.released),
    newInvoice:
      next && text(next.projectId)
        ? {
            projectId: text(next.projectId),
            periodStart: text(next.periodStart),
            periodEnd: text(next.periodEnd),
            stream: text(next.stream),
            replacesInvoiceId: text(next.replacesInvoiceId) || id,
            ...(text(next.billingRuleId) ? { billingRuleId: text(next.billingRuleId) } : {}),
            prefill: {
              ...(text(prefill.lineGrouping) ? { lineGrouping: text(prefill.lineGrouping) } : {}),
              ...(text(prefill.title) ? { title: text(prefill.title) } : {}),
              ...(text(prefill.purchaseNo) ? { purchaseNo: text(prefill.purchaseNo) } : {}),
              ...(recipients ? { recipients: { to: list(recipients.to), cc: list(recipients.cc) } } : {}),
            },
          }
        : null,
  };
}

/**
 * Where "New invoice" opens after a cancel: the billing list with the quick-invoice dialog
 * prefilled (same parameters the existing "Create replacement" link uses, plus the R2
 * prefill keys). Amount overrides are never carried: the point is to recompute.
 */
export function replacementHref(
  basePath: string,
  locale: PortalLocale,
  next: NonNullable<CancelAndReplaceResult['newInvoice']>,
): string {
  const params = new URLSearchParams({
    project: next.projectId,
    newInvoice: '1',
    ...(next.periodStart ? { periodStart: next.periodStart } : {}),
    ...(next.periodEnd ? { periodEnd: next.periodEnd } : {}),
    ...(next.stream ? { stream: next.stream } : {}),
    ...(next.billingRuleId ? { billingRuleId: next.billingRuleId } : {}),
    replaces: next.replacesInvoiceId,
    ...(next.prefill.lineGrouping ? { lineGrouping: next.prefill.lineGrouping } : {}),
    ...(next.prefill.title ? { title: next.prefill.title } : {}),
    ...(next.prefill.purchaseNo ? { purchaseNo: next.prefill.purchaseNo } : {}),
    ...(next.prefill.recipients?.to.length ? { to: next.prefill.recipients.to.join(',') } : {}),
    ...(next.prefill.recipients?.cc.length ? { cc: next.prefill.recipients.cc.join(',') } : {}),
    lang: locale,
  });
  return `${basePath}/app/billing?${params}`;
}

/** One key per open dialog: a retried click never cancels twice (plan CR7). */
export function cancelIdempotencyKey(invoiceId: string, version: unknown): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `cancel-replace:${invoiceId}:${String(version ?? '')}:${random}`;
}

// ------------------------------------------------------------------ send form (9.3)

export const MAX_RECIPIENTS_PER_BOX = 5;

/** Same shape check as the server's invoiceEmailRecipient (the server stays the authority). */
export function emailLooksValid(value: string): boolean {
  const email = value.trim();
  return email.length <= 254 && /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[^\s@<>(),;:"[\]]{2,}$/u.test(email);
}

export type ContactOption = {
  id: string;
  name: string;
  email: string;
  role: string;
  isBilling: boolean;
  isPrimary: boolean;
};

/** Active contacts of one client that can receive e-mail; archived ones never appear. */
export function activeContacts(
  rows: readonly Row[],
  match: { clientId?: string; clientNumber?: string },
): ContactOption[] {
  return rows
    .filter((row) => !row.archived_at && !row.archivedAt)
    .filter((row) =>
      match.clientId
        ? String(row.client_id ?? row.clientId ?? '') === match.clientId
        : match.clientNumber
          ? String(row.client_number ?? row.clientNumber ?? '') === match.clientNumber
          : false,
    )
    .map((row) => ({
      id: String(row.id ?? ''),
      name: String(row.name ?? ''),
      email: String(row.email ?? '').trim(),
      role: String(row.role ?? ''),
      isBilling: Number(row.is_billing_contact ?? row.isBillingContact ?? 0) === 1 || row.is_billing_contact === true,
      isPrimary: Number(row.is_primary ?? row.isPrimary ?? 0) === 1 || row.is_primary === true,
    }))
    .filter((contact) => contact.id && emailLooksValid(contact.email));
}

const lower = (value: string) => value.trim().toLowerCase();

/** Adds an address once (case-insensitive) and keeps the box at five. */
export function addRecipient(list: readonly string[], email: string): string[] {
  const value = email.trim();
  if (!value || list.some((item) => lower(item) === lower(value))) return [...list];
  if (list.length >= MAX_RECIPIENTS_PER_BOX) return [...list];
  return [...list, value];
}

export function removeRecipient(list: readonly string[], email: string): string[] {
  return list.filter((item) => lower(item) !== lower(email));
}

/**
 * "Send to" prefilled in the order of plan 04 section 9.3: the invoice's own recipients ->
 * the project billing contact -> (R3 office contact) -> the client billing e-mail. The first
 * source that gives at least one valid address wins; CC comes only from the invoice itself.
 */
export function prefillRecipients(input: {
  own?: { to?: readonly string[]; cc?: readonly string[] } | null;
  billingContactEmail?: string | null;
  contacts?: readonly ContactOption[];
  officeContactEmail?: string | null;
  clientBillingEmail?: string | null;
}): { to: string[]; cc: string[] } {
  const valid = (values: readonly (string | null | undefined)[]) =>
    values.reduce<string[]>(
      (out, value) => (value && emailLooksValid(value) ? addRecipient(out, value) : out),
      [],
    );
  const ownTo = valid(input.own?.to ?? []);
  const ownCc = valid(input.own?.cc ?? []).filter((email) => !ownTo.some((to) => lower(to) === lower(email)));
  if (ownTo.length) return { to: ownTo, cc: ownCc };
  const billingContact = input.billingContactEmail
    ? [input.billingContactEmail]
    : (input.contacts ?? []).filter((contact) => contact.isBilling).map((contact) => contact.email);
  for (const source of [billingContact, [input.officeContactEmail], [input.clientBillingEmail]]) {
    const to = valid(source);
    if (to.length) return { to, cc: ownCc };
  }
  return { to: [], cc: ownCc };
}

/** "Sent to Clarissa." / "Sent to Clarissa and 1 more." with the contact's name when known. */
export function sentSummary(
  locale: PortalLocale,
  to: readonly string[],
  cc: readonly string[],
  contacts: readonly ContactOption[] = [],
): string {
  const first = to[0] ?? '';
  const name = contacts.find((contact) => lower(contact.email) === lower(first))?.name || first;
  const more = to.length + cc.length - 1;
  return more > 0
    ? contactsText(locale, 'sentMore', { name, count: more })
    : contactsText(locale, 'sent', { name });
}

/** The form problem key before anything is sent, or null. */
export function sendFormProblem(to: readonly string[], cc: readonly string[]):
  | 'noRecipient'
  | 'emailBad'
  | 'tooMany'
  | null {
  if (!to.length) return 'noRecipient';
  if ([...to, ...cc].some((email) => !emailLooksValid(email))) return 'emailBad';
  if (to.length > MAX_RECIPIENTS_PER_BOX || cc.length > MAX_RECIPIENTS_PER_BOX) return 'tooMany';
  return null;
}

// ------------------------------------------------- server fix links (rule 6)

/**
 * A server `fix.href` is an app path ("/app/billing/..."). It gets the deployment base path
 * once; anything that is not a same-site path is dropped (the caller then uses its fallback).
 */
export function appHref(basePath: string, href: unknown): string {
  if (typeof href !== 'string' || !href.startsWith('/') || href.startsWith('//')) return '';
  if (basePath && (href === basePath || href.startsWith(`${basePath}/`))) return href;
  return `${basePath}${href}`;
}

/** `{ code, message, fix: { label, href } }` of a 409, or null. */
export function readFix(body: unknown, basePath: string): { code: string; message: string; label: string; href: string } | null {
  if (!body || typeof body !== 'object') return null;
  const row = body as Row;
  const fix = row.fix && typeof row.fix === 'object' ? (row.fix as Row) : null;
  const href = appHref(basePath, fix?.href);
  if (!fix || !href) return null;
  return { code: text(row.code), message: text(row.message), label: text(fix.label), href };
}

// ------------------------------------------- send form data (GET /recipients or /send)

export type SendFormData = {
  contacts: ContactOption[];
  prefill: { to: string[]; cc: string[] };
  clientId: string;
  myEmail: string;
  canAddContact: boolean;
  alreadySentTo: string[];
};

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .map((item) => (typeof item === 'string' ? item : item && typeof item === 'object' ? text((item as Row).email) : ''))
        .filter(Boolean)
    : [];

function contactOptions(value: unknown): ContactOption[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Row => Boolean(item) && typeof item === 'object')
    .filter((row) => !row.archived_at && !row.archivedAt)
    .map((row) => ({
      id: text(row.id),
      name: text(row.name),
      email: text(row.email).trim(),
      role: text(row.role),
      isBilling: row.isBilling === true || Number(row.is_billing_contact ?? 0) === 1,
      isPrimary: row.isPrimary === true || Number(row.is_primary ?? 0) === 1,
    }))
    .filter((contact) => contact.id && emailLooksValid(contact.email));
}

/**
 * Reads the send form data of either route: `GET /app/api/invoices/[id]/send` answers
 * `{ form: { to:[{email}], cc, contacts, ownCopyAddress, alreadySentTo, clientId } }` (To
 * already prefilled by the server in the plan's order); the older `GET .../recipients`
 * answers `{ contacts, own, clientBillingEmail, clientId, myEmail }` and is prefilled here.
 */
export function readSendFormData(body: unknown): SendFormData | null {
  if (!body || typeof body !== 'object' || (body as Row).success === false) return null;
  const row = body as Row;
  if (row.form && typeof row.form === 'object') {
    const form = row.form as Row;
    const contacts = contactOptions(form.contacts);
    const to = strings(form.to).filter(emailLooksValid);
    const cc = strings(form.cc).filter(emailLooksValid);
    return {
      contacts,
      prefill: to.length ? { to: to.slice(0, MAX_RECIPIENTS_PER_BOX), cc: cc.slice(0, MAX_RECIPIENTS_PER_BOX) } : prefillRecipients({ own: { cc }, contacts }),
      clientId: text(form.clientId),
      myEmail: text(form.ownCopyAddress),
      canAddContact: true,
      alreadySentTo: strings(form.alreadySentTo),
    };
  }
  const contacts = contactOptions(row.contacts);
  const own = row.own && typeof row.own === 'object' ? { to: strings((row.own as Row).to), cc: strings((row.own as Row).cc) } : null;
  return {
    contacts,
    prefill: prefillRecipients({ own, contacts, clientBillingEmail: text(row.clientBillingEmail) }),
    clientId: text(row.clientId),
    myEmail: text(row.myEmail),
    canAddContact: row.canAddContact === true,
    alreadySentTo: strings(row.alreadySentTo),
  };
}

// ------------------------------------------ send confirmation (Álvaro, 2026-12-04)

/**
 * NO E-MAIL WITHOUT A CONFIRMATION. Every invoice e-mail goes through two calls:
 *  1. preview: `POST /app/api/invoices/[id]/send` with `{ to, cc, copyMe, preview: true }`
 *     -> `{ preview: { subject, text, attachments:[{ fileName }], to, cc, fingerprint } }`.
 *     Nothing is queued.
 *  2. the dialog shows that exact subject, text, attachment file names and every To / CC
 *     address; only "Send" in the dialog makes the second call with the same lists plus
 *     `{ emailConfirmed: true, fingerprint }`. The server refuses a missing or different
 *     fingerprint (409), and the dialog then shows the new content again.
 */
export function sendEndpoint(basePath: string, invoiceId: string): string {
  return `${basePath}/app/api/invoices/${encodeURIComponent(invoiceId)}/send`;
}

export type SendLists = { to: string[]; cc: string[]; copyMe: boolean };

export function sendPreviewBody(lists: SendLists): Record<string, unknown> {
  return { to: lists.to, cc: lists.cc, copyMe: lists.copyMe, preview: true };
}

export function sendConfirmBody(preview: SendPreview): Record<string, unknown> {
  // The confirmed lists are the ones the dialog showed, not whatever the form holds now.
  return { to: preview.to, cc: preview.cc, copyMe: false, emailConfirmed: true, fingerprint: preview.fingerprint };
}

export type SendPreviewMessage = { recipient: string; subject: string; text: string };

export type SendPreview = {
  subject: string;
  text: string;
  /** Per-address messages when they differ (each address gets its own e-mail). */
  messages: SendPreviewMessage[];
  attachments: string[];
  to: string[];
  cc: string[];
  fingerprint: string;
};

function fileNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) =>
      typeof item === 'string'
        ? item
        : item && typeof item === 'object'
          ? text((item as Row).fileName) || text((item as Row).filename) || text((item as Row).name)
          : '',
    )
    .filter(Boolean);
}

/**
 * Reads the preview answer. Null unless it has everything the dialog must show: a subject,
 * a text, at least one attachment name, at least one "To" address and a fingerprint. A
 * preview missing any of them can never be confirmed (no blind send).
 */
export function readSendPreview(body: unknown): SendPreview | null {
  if (!body || typeof body !== 'object') return null;
  const outer = body as Row;
  const row = outer.preview && typeof outer.preview === 'object' ? (outer.preview as Row) : outer;
  const messages = Array.isArray(row.messages)
    ? (row.messages as unknown[])
        .filter((item): item is Row => Boolean(item) && typeof item === 'object')
        .map((item) => ({
          recipient: text(item.recipient) || text(item.to),
          subject: text(item.subject),
          text: text(item.text) || text(item.body),
        }))
        .filter((item) => item.recipient && item.subject && item.text)
    : [];
  const subject = text(row.subject) || messages[0]?.subject || '';
  const bodyText = text(row.text) || text(row.body) || messages[0]?.text || '';
  const attachments = fileNames(row.attachments ?? (row.attachment ? [row.attachment] : []));
  const to = strings(row.to);
  const cc = strings(row.cc);
  const fingerprint = text(row.fingerprint) || text(row.contentFingerprint);
  if (!subject || !bodyText || !attachments.length || !to.length || !fingerprint) return null;
  return { subject, text: bodyText, messages, attachments, to, cc, fingerprint };
}

/** True when every per-address message has the same subject and text as the first. */
export function previewIsUniform(preview: SendPreview): boolean {
  return preview.messages.every((item) => item.subject === preview.subject && item.text === preview.text);
}

// ------------------------------------------------------ delete for good (13.4)

export type PaymentLine = { date: string; amountMinor: string };

export type DeleteForGoodPlan = {
  mode: 'purge';
  number: string;
  confirmation: string;
  fingerprint: string;
  version: number;
  blockers: string[];
  blocked: { message: string; label: string; href: string } | null;
  payments: { count: number; totalMinor: string; reversals: number; lines: PaymentLine[] };
  currency: string;
  invoices: Array<{ id: string; number: string; state: string; totalMinor: string; currency: string; client: string }>;
  released: { time: number; expense: number };
  timeEntries: number;
  expenses: number;
  settlements: number;
  freedNumbers: string[];
  files: number;
};

export type DeleteForGoodPreview = { mode: 'draft'; version: number } | DeleteForGoodPlan;

/**
 * Reads `GET /app/api/invoices/[id]/delete-for-good`. `fallbackPayments` are the payments the
 * invoice page already shows (date + amount); the server's own `paymentLines` win when given.
 */
export function readDeleteForGood(
  body: unknown,
  basePath: string,
  fallbackPayments: readonly PaymentLine[] = [],
): DeleteForGoodPreview | null {
  if (!body || typeof body !== 'object') return null;
  const row = ((body as Row).preview && typeof (body as Row).preview === 'object' ? (body as Row).preview : body) as Row;
  const version = Number(row.version);
  if (row.mode === 'draft') return { mode: 'draft', version: Number.isSafeInteger(version) ? version : 0 };
  if (row.mode !== 'purge') return null;
  const plan = (row.plan && typeof row.plan === 'object' ? row.plan : {}) as Row;
  const payments = (plan.payments && typeof plan.payments === 'object' ? plan.payments : {}) as Row;
  const invoices = (Array.isArray(plan.invoices) ? plan.invoices : []).filter(
    (item): item is Row => Boolean(item) && typeof item === 'object',
  );
  const serverLines = Array.isArray(row.paymentLines) ? (row.paymentLines as unknown[]) : [];
  const lines: PaymentLine[] = (serverLines.length ? serverLines : fallbackPayments)
    .filter((item): item is Row => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      date: text(item.date) || text(item.receivedAt).slice(0, 10) || text(item.received_at).slice(0, 10),
      amountMinor: text(item.amountMinor) || String(item.amountMinor ?? item.grossAmountMinor ?? ''),
    }))
    .filter((item) => /^-?\d+$/u.test(item.amountMinor));
  const count = Math.max(Number(payments.count ?? row.payments ?? 0) || 0, lines.length);
  const released = (plan.released && typeof plan.released === 'object' ? plan.released : {}) as Row;
  const blocked = row.blocked && typeof row.blocked === 'object' ? (row.blocked as Row) : null;
  const blockedFix = blocked?.fix && typeof blocked.fix === 'object' ? (blocked.fix as Row) : null;
  const confirmation = text(row.confirmation) || text(plan.confirmation);
  const fingerprint = text(plan.fingerprint);
  if (!confirmation || !/^[0-9a-f]{64}$/u.test(fingerprint)) return null;
  return {
    mode: 'purge',
    number: text(row.number) || confirmation,
    confirmation,
    fingerprint,
    version: Number.isSafeInteger(version) ? version : 0,
    blockers: Array.isArray(plan.blockers) ? (plan.blockers as unknown[]).map(text).filter(Boolean) : [],
    blocked: blocked
      ? { message: text(blocked.message), label: text(blockedFix?.label), href: appHref(basePath, blockedFix?.href) }
      : null,
    payments: {
      count,
      totalMinor: /^-?\d+$/u.test(text(payments.totalMinor))
        ? text(payments.totalMinor)
        : String(lines.reduce((sum, line) => sum + BigInt(line.amountMinor), 0n)),
      reversals: Number(payments.reversals ?? 0) || 0,
      lines,
    },
    currency: text(invoices[0]?.currency),
    invoices: invoices.map((item) => ({
      id: text(item.id),
      number: text(item.number),
      state: text(item.state),
      totalMinor: text(item.totalMinor),
      currency: text(item.currency),
      client: text(item.client),
    })),
    released: { time: count0(released.timeEntries), expense: count0(released.expenses) },
    timeEntries: Array.isArray(plan.timeEntries) ? plan.timeEntries.length : 0,
    expenses: Array.isArray(plan.expenses) ? plan.expenses.length : 0,
    settlements: Array.isArray(plan.settlements) ? plan.settlements.length : 0,
    freedNumbers: Array.isArray(plan.freedNumbers) ? (plan.freedNumbers as unknown[]).map(text).filter(Boolean) : [],
    files: count0(plan.files),
  };
}

function count0(value: unknown): number {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : 0;
}

/** The typed number must match exactly (trimmed, case-insensitive). */
export function deleteConfirmationMatches(plan: { confirmation: string }, typed: string): boolean {
  return Boolean(plan.confirmation) && typed.trim().toLocaleUpperCase() === plan.confirmation.toLocaleUpperCase();
}
