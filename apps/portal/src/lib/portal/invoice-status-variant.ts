/**
 * One colour per invoice status, shared by the invoice list (Billing), the collections ledger
 * and the invoice page, so a status never shows two different badge colours.
 */
export type InvoiceStatusVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export function invoiceStatusVariant(value: unknown): InvoiceStatusVariant {
  switch (String(value ?? '').toLowerCase()) {
    case 'paid':
      return 'success';
    case 'issued':
    case 'sent':
    case 'partially_paid':
    case 'approved':
      return 'info';
    case 'overdue':
    case 'void':
    case 'voided':
      return 'danger';
    case 'wip':
    case 'ready':
    case 'credited':
    case 'credit_note':
    case 'credit':
      return 'warning';
    default:
      return 'neutral';
  }
}
