/**
 * Pure helpers of "Send project files" (Documents list). The server stays the authority: it
 * re-checks access, the sensitive ticks, the limits and the preview fingerprint.
 */
import type { PortalLocale } from '../../portal-i18n';
import { documentSendCopy } from './document-send-copy';

/** The attach-list row the send-form endpoint returns (AttachableDocument, JSON). */
export type SendableDocument = {
  id: string;
  projectId: string;
  filename: string;
  mediaType: string;
  byteLength: number;
  group: 'report' | 'receipt' | 'other';
  artifactType: string | null;
  classification: string | null;
  sensitivity: string;
  uploaderName: string | null;
  createdAt: string;
  workDateFrom: string | null;
  workDateTo: string | null;
  sensitive: boolean;
  alreadyInReceiptsAppendix: boolean;
  selectable: boolean;
  block: 'in_invoice_pdf' | 'unsupported_type' | 'too_large' | 'unavailable' | null;
};

export type SendLimits = { maxCount: number; maxBytes: number; messageMaxBytes: number };

export type SendRecipient = {
  email: string;
  name: string | null;
  group: 'billing_contact' | 'client_contact' | 'onsite_contact' | 'team_member';
  role: string | null;
};

export type SendFormData = {
  projectId: string;
  projectNumber: string;
  projectName: string;
  clientId: string;
  clientName: string;
  recipients: SendRecipient[];
  prefillTo: string[];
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
  documents: SendableDocument[];
  maxPerList: number;
  limits: SendLimits;
};

export const DEFAULT_SEND_LIMITS: SendLimits = {
  maxCount: 20,
  maxBytes: 15 * 1024 * 1024,
  messageMaxBytes: 18 * 1024 * 1024,
};

export const RECIPIENT_GROUPS = ['billing_contact', 'client_contact', 'onsite_contact', 'team_member'] as const;
export const DOCUMENT_GROUPS = ['report', 'receipt', 'other'] as const;

/** Narrow the send-form JSON; anything unexpected becomes null (the dialog shows "could not load"). */
export function readSendForm(value: unknown): SendFormData | null {
  const form = (value as { form?: unknown } | null)?.form as Partial<SendFormData> | undefined;
  if (!form || typeof form.projectId !== 'string' || !Array.isArray(form.documents)) return null;
  const limits = form.limits;
  return {
    projectId: form.projectId,
    projectNumber: String(form.projectNumber ?? ''),
    projectName: String(form.projectName ?? ''),
    clientId: String(form.clientId ?? ''),
    clientName: String(form.clientName ?? ''),
    recipients: Array.isArray(form.recipients)
      ? form.recipients.filter((item) => item && typeof item.email === 'string')
      : [],
    prefillTo: Array.isArray(form.prefillTo) ? form.prefillTo.filter((item) => typeof item === 'string') : [],
    prefillCc: Array.isArray(form.prefillCc) ? form.prefillCc.filter((item) => typeof item === 'string') : [],
    ownCopyAddress: typeof form.ownCopyAddress === 'string' ? form.ownCopyAddress : null,
    invoices: Array.isArray(form.invoices) ? form.invoices : [],
    documents: form.documents,
    maxPerList: typeof form.maxPerList === 'number' ? form.maxPerList : 5,
    limits:
      limits && typeof limits.maxBytes === 'number' && typeof limits.maxCount === 'number'
        ? { ...DEFAULT_SEND_LIMITS, ...limits }
        : DEFAULT_SEND_LIMITS,
  };
}

/** The people of the project by heading, each address once (first group wins). */
export function groupRecipients(
  recipients: readonly SendRecipient[],
): Array<{ group: SendRecipient['group']; people: SendRecipient[] }> {
  const seen = new Set<string>();
  const out: Array<{ group: SendRecipient['group']; people: SendRecipient[] }> = [];
  for (const group of RECIPIENT_GROUPS) {
    const people = recipients.filter((person) => {
      const key = person.email.trim().toLowerCase();
      if (person.group !== group || !key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (people.length) out.push({ group, people });
  }
  return out;
}

/**
 * The files the dialog starts with: the rows chosen in the list (in that order) that the
 * server says can be sent, and the ones left out (unknown, blocked or over the count limit).
 */
export function initialSelection(
  chosen: readonly string[],
  documents: readonly SendableDocument[],
  limits: SendLimits,
): { selected: string[]; leftOut: string[] } {
  const byId = new Map(documents.map((document) => [document.id, document]));
  const selected: string[] = [];
  const leftOut: string[] = [];
  for (const id of chosen) {
    const document = byId.get(id);
    if (!document || !document.selectable || selected.includes(id) || selected.length >= limits.maxCount)
      leftOut.push(id);
    else selected.push(id);
  }
  return { selected, leftOut };
}

export function selectionBytes(selected: readonly string[], documents: readonly SendableDocument[]): number {
  const byId = new Map(documents.map((document) => [document.id, document]));
  return selected.reduce((sum, id) => sum + (byId.get(id)?.byteLength ?? 0), 0);
}

export type SendProblem =
  | 'noRecipient'
  | 'emailBad'
  | 'tooMany'
  | 'noFiles'
  | 'tooManyFiles'
  | 'meterOver'
  | 'sensitiveMissing'
  | 'subjectBad'
  | 'bodyBad';

/** What stops "Check the email", in the order the form shows it; null when it can be previewed. */
export function documentSendProblem(input: {
  recipientProblem: 'noRecipient' | 'emailBad' | 'tooMany' | null;
  selected: readonly string[];
  sensitiveOk: readonly string[];
  documents: readonly SendableDocument[];
  limits: SendLimits;
  subject: string;
  body: string;
}): SendProblem | null {
  if (input.recipientProblem) return input.recipientProblem;
  const subject = input.subject.trim();
  // Same rule as the server: one line, no control characters.
  // eslint-disable-next-line no-control-regex
  if (!subject || subject.length > 200 || /[\u0000-\u001f\u007f]/u.test(subject)) return 'subjectBad';
  const body = input.body.replace(/\r\n|\r/gu, '\n').trimEnd();
  if (!body.trim() || body.length > 5000) return 'bodyBad';
  if (!input.selected.length) return 'noFiles';
  if (input.selected.length > input.limits.maxCount) return 'tooManyFiles';
  if (selectionBytes(input.selected, input.documents) > input.limits.maxBytes) return 'meterOver';
  const byId = new Map(input.documents.map((document) => [document.id, document]));
  if (input.selected.some((id) => byId.get(id)?.sensitive && !input.sensitiveOk.includes(id)))
    return 'sensitiveMissing';
  return null;
}

function projectLabel(projectNumber: string, projectName: string): string {
  return [projectNumber, projectName].map((part) => part.trim()).filter(Boolean).join(' ');
}

/** "Service reports — P-0012 Name" (only reports), "Project documents — …" or "Invoice INV-7 and project documents — …". */
export function defaultSubject(
  locale: PortalLocale,
  input: { groups: readonly string[]; projectNumber: string; projectName: string; invoiceNumber?: string | null },
): string {
  const project = projectLabel(input.projectNumber, input.projectName);
  const text = input.invoiceNumber
    ? documentSendCopy(locale, 'subjectInvoice', { number: input.invoiceNumber, project })
    : input.groups.length > 0 && input.groups.every((group) => group === 'report')
      ? documentSendCopy(locale, 'subjectReports', { project })
      : documentSendCopy(locale, 'subjectDocuments', { project });
  return text.slice(0, 200);
}

export function defaultBody(
  locale: PortalLocale,
  input: {
    groups: readonly string[];
    projectNumber: string;
    projectName: string;
    invoiceNumber?: string | null;
    sender: string;
  },
): string {
  const what = input.invoiceNumber
    ? documentSendCopy(locale, 'whatInvoice', { number: input.invoiceNumber })
    : input.groups.length > 0 && input.groups.every((group) => group === 'report')
      ? documentSendCopy(locale, 'whatReports')
      : documentSendCopy(locale, 'whatDocuments');
  return documentSendCopy(locale, 'bodyDefault', {
    what,
    project: projectLabel(input.projectNumber, input.projectName),
    sender: input.sender.trim(),
  }).trimEnd();
}

/** "1 file" / "3 files", with the invoice first when one goes too. */
export function sentWhat(locale: PortalLocale, fileCount: number, invoiceNumber?: string | null): string {
  const files =
    fileCount === 1
      ? documentSendCopy(locale, 'filesOne')
      : documentSendCopy(locale, 'filesMany', { count: fileCount });
  return invoiceNumber ? documentSendCopy(locale, 'withInvoice', { number: invoiceNumber, files }) : files;
}

/** One comma-separated field (the action keeps only the last copy of a repeated field). */
export function idField(ids: readonly string[]): string {
  return ids.join(',');
}
