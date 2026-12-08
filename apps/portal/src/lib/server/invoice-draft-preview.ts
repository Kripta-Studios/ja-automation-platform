import { invoiceFunctionalCurrency, invoiceSnapshotFx, invoiceTitleOf, purchaseReferenceOrNull } from '@ja/database';
import type { InvoiceTemplateSnapshot } from '@ja/reporting';

type Row = Readonly<Record<string, unknown>>;
type Preview = Readonly<{ invoice: Row; lines: readonly Row[]; taxes?: readonly Row[] }>;

function minor(value: unknown): bigint {
  const raw = String(value ?? '');
  if (!/^-?\d+$/.test(raw)) throw new Error('Invoice preview amount is invalid');
  return BigInt(raw);
}

/** D15: a credit note is shown as a credit note that names the invoice it credits. */
function creditNoteFields(invoice: Row): Record<string, unknown> {
  return invoice.document_type === 'credit_note'
    ? { documentType: 'credit_note', creditNoteFor: invoice.credit_note_for_invoice_number ?? null }
    : {};
}

function billToOfficeName(invoice: Row): string | null {
  const billTo = invoice.bill_to as { officeName?: unknown } | null | undefined;
  return typeof billTo?.officeName === 'string' && billTo.officeName ? billTo.officeName : null;
}

/** A read-only PDF projection of the same mutable lines shown on the draft page. */
/** `{ invoiceTitle }` when the snapshot has a title, else nothing (plan 04 section 8). */
function titleEntry(snapshot: unknown): { invoiceTitle?: string } {
  const title = invoiceTitleOf(snapshot);
  return title ? { invoiceTitle: title } : {};
}

/**
 * `{ fx }` when the invoice is printed in another currency than the project (fx-contract
 * section 8: the conversion notice under the totals), else nothing (output unchanged).
 */
function fxEntry(snapshot: unknown): { fx?: Record<string, unknown> } {
  const fx = invoiceSnapshotFx(snapshot);
  return fx ? { fx: { ...fx } } : {};
}

export function draftInvoiceTemplateSnapshot(
  preview: Preview,
  locale: 'en' | 'es' | 'pt',
  validateForDownload = true,
): InvoiceTemplateSnapshot {
  const { invoice, lines } = preview;
  if (
    !(validateForDownload ? ['draft', 'approved'] : ['draft', 'approved', 'superseded']).includes(
      String(invoice.state),
    ) ||
    lines.length === 0
  )
    throw new Error('Invoice draft preview is unavailable');
  const subtotal = minor(invoice.subtotal_minor);
  const lineSubtotal = lines.reduce((sum, line) => sum + minor(line.subtotal_minor), 0n);
  if (lineSubtotal !== subtotal) throw new Error('Invoice draft lines do not match the subtotal');
  if (
    validateForDownload &&
    (!invoice.resolved_legal_entity_revision_id || !invoice.canonical_issuer_name)
  )
    throw new Error('A canonical issuing legal-entity revision is required for draft PDF preview');
  if (validateForDownload && invoice.canonical_assignment_matches !== 1)
    throw new Error('The canonical issuing revision is not effective for this project and period');
  // The issuing authority is in the project (functional) currency, also for an invoice printed
  // in another currency.
  if (validateForDownload && invoice.canonical_currency !== invoiceFunctionalCurrency(invoice))
    throw new Error('The canonical issuing currency does not match this invoice');
  const address = [
    invoice.canonical_address_line1,
    invoice.canonical_address_line2,
    [invoice.canonical_postal_code, invoice.canonical_locality].filter(Boolean).join(' '),
    invoice.canonical_region,
    invoice.canonical_country_code,
  ]
    .filter(Boolean)
    .join('\n');
  const identifiers = [invoice.canonical_tax_identifier, invoice.canonical_registration_identifier]
    .filter(Boolean)
    .join(' · ');
  const numberPreview = invoice.draft_number_preview as { number?: string | null } | null;
  const provisionalNumber = numberPreview?.number;

  return {
    state: invoice.state,
    documentTotalsVersion: 2,
    ...creditNoteFields(invoice),
    // A planned issue date is not the invoice date yet (audit T11): the preview labels it.
    invoiceDatePlanned: Boolean(invoice.planned_issue_on),
    sourceVersion: invoice.source_version ?? invoice.version,
    number: provisionalNumber || 'DRAFT PREVIEW',
    invoiceNumber: provisionalNumber || 'DRAFT PREVIEW',
    numberProvisional: Boolean(provisionalNumber),
    locale,
    template: String(invoice.invoice_template_id ?? 'default'),
    legalEntity: {
      legalName:
        invoice.canonical_issuer_name ?? invoice.display_issuer_name ?? invoice.issuer_name,
      billingAddress: address || invoice.display_issuer_address || invoice.issuer_address,
      companyIdentifiers: identifiers || invoice.company_identifiers,
    },
    // R3: the office this draft is billed to (its address is already the client address).
    ...(billToOfficeName(invoice) ? { billTo: { officeName: billToOfficeName(invoice) } } : {}),
    client: {
      legalName: invoice.client_legal_name ?? invoice.client_name,
      billingAddress: invoice.client_billing_address,
      taxId: invoice.client_tax_id,
      number: invoice.client_number,
      code: invoice.client_code,
    },
    project: {
      number: invoice.project_number,
      name: invoice.project_name,
      costCenterCode: invoice.cost_center_code,
      // Audit T11: a project name or number is not printed as a purchase order.
      poNumber: purchaseReferenceOrNull(invoice.project_po_number, {
        name: invoice.project_name,
        number: invoice.project_number,
      }),
    },
    purchaseNo: invoice.purchase_no,
    termsAndInstructions: invoice.terms_and_instructions,
    companyInfo: invoice.company_info,
    discountMinor: String(invoice.discount_minor ?? '0'),
    issueDate: invoice.invoice_date ?? invoice.created_at,
    invoiceDate: invoice.invoice_date ?? invoice.created_at,
    dueAt: invoice.due_date ?? invoice.due_at,
    dueDateOverride: invoice.due_date_override ?? '',
    paymentTermsDays: invoice.payment_terms_days,
    taxProfile: { name: invoice.tax_profile_name, components: preview.taxes ?? [] },
    periodStart: invoice.period_start,
    periodEnd: invoice.period_end,
    commercial: { streamType: invoice.stream_type, paymentTermsDays: invoice.payment_terms_days },
    // Expense invoices, and invoices to a supplier for recharged expenses, print as such.
    ...(invoice.stream_type === 'expense' || invoice.stream_type === 'supplier_recharge'
      ? { documentKind: 'expenses' }
      : {}),
    calculation: {
      currency: invoice.currency,
      subtotalMinor: subtotal.toString(),
      taxMinor: minor(invoice.tax_minor).toString(),
      totalMinor: minor(invoice.total_minor).toString(),
    },
    // Time lines one row per worker unless this draft asked for one row per entry.
    lineGrouping: invoice.line_grouping === 'detailed' || invoice.line_grouping === 'hour_type' ? invoice.line_grouping : 'worker',
    // R2: the title typed on the draft (snapshot only); absent = no key, output unchanged.
    ...titleEntry(invoice.snapshot_json),
    ...fxEntry(invoice.snapshot_json),
    lines,
  };
}

/** Browser preview uses exactly the document projection downloaded as PDF.
 * Finalized invoice documents read their frozen snapshot, never live client or project joins.
 */
export function invoiceDocumentSnapshot(
  preview: Preview,
  locale: 'en' | 'es' | 'pt',
): InvoiceTemplateSnapshot {
  if (['draft', 'approved', 'superseded'].includes(String(preview.invoice.state))) {
    if (!preview.lines.length)
      return {
        state: preview.invoice.state,
        documentTotalsVersion: 2,
        locale,
        lines: [],
        calculation: {
          currency: preview.invoice.currency,
          subtotalMinor: String(preview.invoice.subtotal_minor),
          taxMinor: String(preview.invoice.tax_minor),
          totalMinor: String(preview.invoice.total_minor),
        },
      };
    return draftInvoiceTemplateSnapshot(preview, locale, false);
  }
  let frozen: Record<string, unknown> = {};
  try {
    frozen = JSON.parse(String(preview.invoice.snapshot_json ?? '{}'));
  } catch {
    /* Legacy absence remains explicit. */
  }
  const object = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    state: preview.invoice.state,
    ...creditNoteFields(preview.invoice),
    ...(frozen.documentType === 'credit_note' ? { documentType: 'credit_note' } : {}),
    ...(frozen.creditNoteFor && typeof frozen.creditNoteFor === 'object'
      ? {
          creditNoteFor:
            (frozen.creditNoteFor as { invoiceNumber?: unknown }).invoiceNumber ?? null,
        }
      : {}),
    number: frozen.number ?? preview.invoice.invoice_number,
    invoiceNumber: frozen.invoiceNumber ?? preview.invoice.invoice_number,
    template: frozen.template as InvoiceTemplateSnapshot['template'],
    locale,
    legalEntity: object(frozen.legalEntity),
    client: object(frozen.client),
    // R3: the office frozen at issue (absent on invoices without an office).
    ...(frozen.billTo && typeof frozen.billTo === 'object' ? { billTo: object(frozen.billTo) } : {}),
    project: object(frozen.project),
    commercial: object(frozen.commercial),
    calculation: object(frozen.calculation),
    // The preview lines are the frozen lines plus their key (owner corrections click a line).
    lines: preview.lines.length ? preview.lines : Array.isArray(frozen.lines) ? frozen.lines : [],
    issueDate: frozen.issueDate,
    invoiceDate: frozen.invoiceDate ?? frozen.issueDate,
    dueAt: frozen.dueAt,
    dueDateOverride: frozen.dueDateOverride,
    paymentTermsDays: frozen.paymentTermsDays ?? object(frozen.commercial).paymentTermsDays,
    taxProfile: object(frozen.taxProfile),
    servicePeriod: frozen.servicePeriod,
    purchaseNo: frozen.purchaseNo,
    termsAndInstructions: object(frozen.termsAndInstructions),
    companyInfo: object(frozen.companyInfo),
    discountMinor: frozen.discountMinor ?? '0',
    // Older issued invoices keep exactly the header their PDF was rendered with.
    documentHeaderVersion: frozen.documentHeaderVersion,
    documentTotalsVersion: frozen.documentTotalsVersion,
    // Issued invoices print the line layout frozen with them (older ones: one row per entry).
    ...(frozen.lineGrouping === 'worker' || frozen.lineGrouping === 'hour_type' ? { lineGrouping: frozen.lineGrouping } : {}),
    ...(frozen.documentKind === 'expenses' ? { documentKind: 'expenses' } : {}),
    // Corrected issued invoices (migration 0092) show their version number.
    ...(frozen.version && typeof frozen.version === 'object' ? { version: frozen.version } : {}),
    // R2: the title frozen at issue, printed like the PDF; absent = no key.
    ...titleEntry(frozen),
    // The rate frozen at issue (absent on invoices in the project currency).
    ...fxEntry(frozen),
  };
}
