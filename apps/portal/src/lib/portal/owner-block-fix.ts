import type { PortalLocale } from '$lib/portal-i18n';
import { timeBulkBlockText } from './time-bulk-copy';
import { timeOwnerControlsText, type TimeOwnerControlsCopyKey } from './time-owner-controls-copy';

/**
 * Plan 06 section 7 / plan 12 section 4.14: a block message is one sentence plus one button
 * that opens the place where the block can be lifted. The server keeps sending a `code` (and
 * the invoice that holds the entry); this module picks the words and the target.
 */
export type OwnerBlockInput = Readonly<{
  code: string;
  invoice?: Readonly<{ id: string; number: string; state: string }> | null;
  /** The blocked time entry (correction links, "Edit instead"). */
  entryId?: string | null;
  /** Filters "Open the payment" to the worker and the day when known. */
  workerId?: string | null;
  workDate?: string | null;
  /**
   * R2: the next step the server computed (plan 06 section 7), with the exact target (the
   * worker and pay period, the final report, the correction). Preferred when it has a target.
   */
  fix?: Readonly<{ action: string; href: string | null }> | null;
}>;

export type OwnerBlockFix = Readonly<{
  label: string;
  /** Where the button goes; absent for "Reload". */
  href: string | null;
  /** "Reload": refresh the list and keep the selection. */
  reload: boolean;
  /** "Edit instead": on the entry page the panel opens its edit form. */
  edit: boolean;
}>;

export type OwnerBlockNotice = Readonly<{ message: string; fix: OwnerBlockFix | null }>;

const sentences: Readonly<Record<string, TimeOwnerControlsCopyKey>> = {
  settled_pay: 'blockSettled',
  final_report: 'blockFinalReport',
  on_invoice: 'blockOnInvoice',
  on_approved_invoice: 'blockOnInvoice',
  shared_receipt: 'blockSharedReceipt',
  linked_request: 'blockLinkedRequest',
  reimbursed: 'blockRefunded',
  correction_open: 'blockCorrectionOpen',
  correction_history: 'blockCorrectionHistory',
  stale: 'blockStale',
  owner_only: 'blockOwnerOnly',
};

/** True when the catalogue has a sentence for this block (an invoice block needs its number). */
export function hasOwnerBlockSentence(block: OwnerBlockInput): boolean {
  return (
    Boolean(sentences[block.code]) &&
    ((block.code !== 'on_invoice' && block.code !== 'on_approved_invoice') ||
      Boolean(block.invoice?.number))
  );
}

/** The block sentence in the viewer's language; codes outside the catalogue keep the short reason. */
export function ownerBlockMessage(locale: PortalLocale, block: OwnerBlockInput): string {
  const key = sentences[block.code];
  const number = block.invoice?.number ?? '';
  if (key && hasOwnerBlockSentence(block)) return timeOwnerControlsText(locale, key, { number });
  return timeBulkBlockText(locale, block.code, { number });
}

/** The one button that goes where the block is lifted (null: nothing to open). */
export function ownerBlockFix(
  locale: PortalLocale,
  block: OwnerBlockInput,
  base = '',
): OwnerBlockFix | null {
  const c = (key: TimeOwnerControlsCopyKey) => timeOwnerControlsText(locale, key);
  const lang = `lang=${encodeURIComponent(locale)}`;
  const link = (key: TimeOwnerControlsCopyKey, href: string | null, edit = false) =>
    href ? { label: c(key), href, reload: false, edit } : null;
  const entry = block.entryId
    ? `${base}/app/time/${encodeURIComponent(block.entryId)}?${lang}`
    : null;
  const invoice = block.invoice?.id
    ? `${base}/app/billing/invoices/${encodeURIComponent(block.invoice.id)}?${lang}`
    : null;
  // The server's target is exact (worker and settlement period, report id, correction id).
  const server =
    block.fix?.href && block.fix.href.startsWith('/app/')
      ? `${base}${block.fix.href}${block.fix.href.includes('?') ? '&' : '?'}${lang}`
      : null;
  if (server && block.fix && block.fix.action !== 'edit_instead') {
    const keys: Readonly<Record<string, TimeOwnerControlsCopyKey>> = {
      open_payment: 'fixSettled',
      open_report: 'fixFinalReport',
      open_invoice: 'fixOnInvoice',
      release_draft: 'draftOpen',
      open_correction: 'fixCorrectionOpen',
      open_receipt: 'fixSharedReceipt',
      open_request: 'fixLinkedRequest',
      open_refund: 'fixRefunded',
    };
    const key = keys[block.fix.action];
    if (key) return link(key, server);
  }
  switch (block.code) {
    case 'settled_pay': {
      const query = new URLSearchParams();
      if (block.workerId) query.set('worker', block.workerId);
      if (block.workDate && /^\d{4}-\d{2}-\d{2}$/u.test(block.workDate)) {
        query.set('start', block.workDate);
        query.set('end', block.workDate);
      }
      query.set('lang', locale);
      return link('fixSettled', `${base}/app/manage/worker-pay?${query.toString()}`);
    }
    case 'final_report':
      return link('fixFinalReport', `${base}/app/reports?${lang}`);
    case 'on_invoice':
    case 'on_approved_invoice':
      return link('fixOnInvoice', invoice);
    case 'on_draft_invoice':
    case 'locked':
      return link('draftOpen', invoice);
    case 'correction_open':
      return link('fixCorrectionOpen', entry);
    case 'correction_history':
      return link('fixCorrectionHistory', entry, true);
    case 'stale':
    case 'not_found':
      return { label: c('fixStale'), href: null, reload: true, edit: false };
    default:
      return null;
  }
}

export function ownerBlockNotice(
  locale: PortalLocale,
  block: OwnerBlockInput,
  base = '',
): OwnerBlockNotice {
  return { message: ownerBlockMessage(locale, block), fix: ownerBlockFix(locale, block, base) };
}

export type BlockedRow = Readonly<{
  id: string;
  code: string;
  invoice: Readonly<{ id: string; number: string; state: string }> | null;
  workDate: string | null;
  workerName: string | null;
  minutes?: number | null;
  fix?: Readonly<{ action: string; href: string | null }> | null;
}>;

export type BlockedGroup<T extends BlockedRow = BlockedRow> = Readonly<{
  /** code, plus the invoice id for invoice blocks (each invoice has its own button). */
  key: string;
  code: string;
  invoice: BlockedRow['invoice'];
  rows: ReadonlyArray<T>;
}>;

/** Plan 06 section 8.2: blocked rows grouped by reason, each group with its own fix button. */
export function groupBlocked<T extends BlockedRow>(rows: ReadonlyArray<T>): BlockedGroup<T>[] {
  type Group = { key: string; code: string; invoice: BlockedRow['invoice']; rows: T[] };
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const key = row.invoice ? `${row.code}|${row.invoice.id}` : row.code;
    const group: Group = groups.get(key) ?? {
      key,
      code: row.code,
      invoice: row.invoice,
      rows: [],
    };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}
