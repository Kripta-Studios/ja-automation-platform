/**
 * Invoice snapshots without a title, rendered before R2 to record golden hashes
 * (tests/r2-invoice-title-template.test.ts). Pure data: no imports.
 */
const families = ['labor-detailed', 'labor-summary', 'expenses-detailed', 'fixed-milestone', 'credit-adjustment'] as const;
const locales = ['en', 'es', 'pt'] as const;

const base = (id: string, locale: string): Record<string, unknown> => ({
  number: `JA-${id}-${locale}`,
  locale,
  state: 'issued',
  template: { id, version: 1 },
  issueDate: '2026-09-01',
  dueDate: '2026-10-01',
  legalEntity: { legalName: 'J&A Automation', billingAddress: 'Configured address', taxId: 'B-123' },
  client: { legalName: 'Northline Mobility', billingEmail: 'ap@example.com', billingAddress: 'Calle 1, Madrid' },
  project: { number: 'P-001', name: 'Commissioning', poNumber: 'PO-9' },
  period: { start: '2026-08-01', end: '2026-08-31' },
  calculation: { currency: 'EUR', subtotalMinor: '123456', taxMinor: '24691', totalMinor: '148147' },
  lines: [
    {
      description: 'Startup support & customer handover',
      worker_name: 'Ana Pérez',
      work_date: '2026-08-03',
      quantity: '8',
      minutes: 480,
      unit_price_minor: '10000',
      subtotal_minor: '80000',
      source_type: 'time',
    },
    {
      description: 'Hotel <Madrid>',
      worker_name: 'Ana Pérez',
      work_date: '2026-08-04',
      quantity: '1',
      unit_price_minor: '43456',
      subtotal_minor: '43456',
      source_type: 'expense',
    },
  ],
  ...(id === 'credit-adjustment' ? { documentType: 'credit_note', originalInvoiceNumber: 'JA-ORIGINAL-1' } : {}),
});

export const titleFreeSnapshots: ReadonlyArray<{ key: string; snapshot: Record<string, unknown> }> = families.flatMap(
  (id) => locales.map((locale) => ({ key: `${id}/${locale}`, snapshot: base(id, locale) })),
);
