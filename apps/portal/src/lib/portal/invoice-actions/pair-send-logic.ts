import {
  confirmedSensitive,
  orderedSelection,
  readAttachableDocuments,
  readDocumentEmailLimits,
  type AttachableDocumentOption,
  type DocumentEmailLimits,
} from '../documents/document-email-logic';

/**
 * Pure helpers of the hours + expenses "pair" review (GET/POST /app/api/invoices/email-pair).
 * Each invoice has its own file list (same picker as the single send form). Once the lists
 * are shown, the choice is always sent explicitly (`docsChosen=1`, `documentIds` on POST), so
 * an unticked report stays off and an empty choice sends the invoice PDF only. The server
 * re-checks everything and refuses a stale fingerprint.
 */

/** One invoice's files as the person ticked them. */
export type PairSelection = { ids: string[]; ok: string[] };

/** The attach list of one invoice of the pair (GET email-pair `documents[i]`). */
export type PairDocuments = {
  invoiceId: string;
  documents: AttachableDocumentOption[];
  limits: DocumentEmailLimits;
  receiptsInPdf: number;
};

type Row = Record<string, unknown>;

/** Reads `documents` of the GET answer, in the order of `ids`; missing ones get an empty list. */
export function readPairDocuments(value: unknown, ids: readonly string[]): PairDocuments[] {
  const rows = Array.isArray(value) ? (value as unknown[]) : [];
  return ids.map((invoiceId) => {
    const row = (rows.find((item) => item && typeof item === 'object' && (item as Row).invoiceId === invoiceId) ??
      {}) as Row;
    const summary = (row.receiptsSummary ?? {}) as Row;
    return {
      invoiceId,
      documents: readAttachableDocuments(row.documents),
      limits: readDocumentEmailLimits(row.limits),
      receiptsInPdf: Math.max(0, Number(summary.count ?? 0) || 0),
    };
  });
}

/**
 * The ticks to show for one invoice: the project files of the preview the server built (its
 * default ticks under the pair rule), in preview order. The receipts second file is not in the
 * list, so it is never shown as a tick.
 */
export function selectionFromPreview(
  documents: readonly AttachableDocumentOption[],
  previewDocumentIds: readonly string[],
  sensitiveConfirmedIds: readonly string[] = [],
): PairSelection {
  const listed = new Set(documents.filter((document) => document.selectable).map((document) => document.id));
  const ids = previewDocumentIds.filter((id) => listed.has(id));
  return { ids, ok: sensitiveConfirmedIds.filter((id) => ids.includes(id)) };
}

/** The ticks of a picker in attachment order, with the sensitive confirmations of chosen rows. */
export function pickerSelection(
  documents: readonly AttachableDocumentOption[],
  selected: readonly string[],
  sensitiveOk: readonly string[],
): PairSelection {
  const ids = orderedSelection(documents, selected);
  return { ids, ok: confirmedSensitive(documents, ids, sensitiveOk) };
}

/** Same files and confirmations (order aside: the previewed order is what gets posted). */
export function sameSelection(a: PairSelection, b: PairSelection): boolean {
  const same = (x: readonly string[], y: readonly string[]) => {
    const left = [...x].sort();
    const right = [...y].sort();
    return left.length === right.length && left.every((id, index) => id === right[index]);
  };
  return same(a.ids, b.ids) && same(a.ok, b.ok);
}


/** A file ticked on both invoices (the server refuses it): its id, or null. */
export function fileOnBothInvoices(selections: readonly PairSelection[]): string | null {
  const [first, second] = selections;
  if (!first || !second) return null;
  return first.ids.find((id) => second.ids.includes(id)) ?? null;
}

/**
 * GET query: `id` twice; with `selections` also `docsChosen=1`, `doc0`/`sensitiveOk0` for the
 * first invoice and `doc1`/`sensitiveOk1` for the second. Without selections the server uses
 * its default ticks (first load only).
 */
export function pairPreviewQuery(ids: readonly string[], selections: readonly PairSelection[] | null): string {
  const query = new URLSearchParams(ids.map((id) => ['id', id]));
  if (selections) {
    query.set('docsChosen', '1');
    selections.forEach((selection, index) => {
      for (const id of selection.ids) query.append(`doc${index}`, id);
      for (const id of selection.ok) query.append(`sensitiveOk${index}`, id);
    });
  }
  return query.toString();
}

/** POST body: always the explicit file lists of the previewed emails (maybe empty). */
export function pairSendBody(
  previews: ReadonlyArray<{ invoiceId: string; fingerprint: string }>,
  selections: readonly PairSelection[],
): {
  emailConfirmed: true;
  invoices: Array<{ invoiceId: string; fingerprint: string; documentIds: string[]; sensitiveConfirmedIds: string[] }>;
} {
  return {
    emailConfirmed: true,
    invoices: previews.map(({ invoiceId, fingerprint }, index) => ({
      invoiceId,
      fingerprint,
      documentIds: [...(selections[index]?.ids ?? [])],
      sensitiveConfirmedIds: [...(selections[index]?.ok ?? [])],
    })),
  };
}

/**
 * The database refusal when a finance user presses "Send again" after an unclear delivery
 * (same text as UNCLEAR_RESEND_OWNER_ONLY in lib/server/invoice-email-form.ts).
 */
export const PAIR_UNCLEAR_OWNER_ONLY = 'Only the owner can send again after an unclear delivery.';

/** What the pair review shows after "Send both" (POST /app/api/invoices/email-pair). */
export type PairSendAnswer =
  /** `reused`: addresses that already had this exact e-mail (not sent again); `queued`: new ones. */
  | { kind: 'sent'; reused: string[]; queued: number }
  | { kind: 'failed' }
  | { kind: 'reused' | 'unclear'; list: string[]; ownerOnly: boolean };

/**
 * Reads the POST answer. 200: what was queued and which addresses already had the same e-mail
 * (`reused`, nothing new sent to them). 409 `INVOICE_EMAIL_PAIR_ALREADY_SENT` /
 * `INVOICE_EMAIL_PAIR_UNCLEAR`: nothing was queued for either invoice; "Send again" is offered.
 * 403 with the owner-only text: a finance user tried "Send again" after an unclear delivery.
 */
export function pairSendAnswer(status: number, body: unknown): PairSendAnswer {
  const row = (body && typeof body === 'object' ? body : {}) as Row;
  if (status >= 200 && status < 300) {
    const deliveries = (Array.isArray(row.deliveries) ? row.deliveries : []).flatMap((item) =>
      item && typeof item === 'object' && Array.isArray((item as Row).deliveries) ? ((item as Row).deliveries as unknown[]) : [],
    ) as Row[];
    const reused = deliveries
      .filter((delivery) => delivery?.reused === true && typeof delivery.recipient === 'string')
      .map((delivery) => String(delivery.recipient));
    return {
      kind: 'sent',
      reused: [...new Set(reused)],
      queued: deliveries.filter((delivery) => delivery && delivery.reused !== true).length,
    };
  }
  const list = Array.isArray(row.reusedTo)
    ? row.reusedTo.filter((item): item is string => typeof item === 'string' && item.length > 0)
    : [];
  if (status === 409 && row.code === 'INVOICE_EMAIL_PAIR_UNCLEAR') return { kind: 'unclear', list, ownerOnly: false };
  if (status === 409 && row.code === 'INVOICE_EMAIL_PAIR_ALREADY_SENT') return { kind: 'reused', list, ownerOnly: false };
  if (status === 403 && row.message === PAIR_UNCLEAR_OWNER_ONLY) return { kind: 'unclear', list, ownerOnly: true };
  return { kind: 'failed' };
}
