import { describe, expect, it } from 'vitest';
import { invoiceLineEditPricing, renderInvoiceDocument } from '../../packages/reporting/src/invoice-document.js';
import {
  expenseInvoiceSummary,
  expenseInvoiceText,
} from '../../apps/portal/src/lib/portal/expense-invoice-copy.ts';

/** Expenses on a separate invoice (owner request 2026-11-26): it reads as an expense invoice. */
const snapshot = (overrides: Record<string, unknown>) =>
  ({
    state: 'draft',
    locale: 'en',
    number: 'DRAFT PREVIEW',
    documentHeaderVersion: 2,
    client: { legalName: 'IMPC Gmbh' },
    project: { number: 'C-0020-P-004', name: 'Junkers OHIO' },
    servicePeriod: { start: '2026-09-01', end: '2026-09-30' },
    commercial: { streamType: 'expense' },
    calculation: { currency: 'USD', subtotalMinor: '4800', taxMinor: '0', totalMinor: '4800' },
    lines: [],
    ...overrides,
  }) as never;

describe('expense invoice document', () => {
  it('exposes persisted allowance rows for editing and renders revised quantities or explicit descriptions', () => {
    const line = {
      id: 'safety', line_key: 'safety-key', source_type: 'billing_adjustment', source_id: 'safety:person',
      description: 'Safety allowance · Worker · 11 days', quantity_numerator: 10, quantity_denominator: 1,
      unit_price_minor: 10000, subtotal_minor: 100000, invoice_pricing_overridden: true,
      snapshot_json: JSON.stringify({ extraKind: 'allowance', extraBasis: 'day', extraUnit: 'daily',
        extraUnits: Array.from({ length: 11 }, (_, i) => '2026-09-' + String(i + 1).padStart(2, '0')) }),
    };
    const source = (edit: Record<string, unknown>) => snapshot({ lines: [{ ...line, ...edit }], template: 'expenses-detailed' });
    const editable = renderInvoiceDocument(source({}), { editable: true }).bodyHtml;
    expect(editable).toMatch(/data-invoice-line-id="safety"[^>]+data-invoice-edit="line"/u);
    expect(editable).toContain('10 days');
    expect(editable).not.toContain('11 days');
    const pdf = renderInvoiceDocument(source({ description: 'My agreed fee', description_overridden: true })).bodyHtml;
    expect(pdf).toContain('My agreed fee');
    expect(pdf).not.toContain('data-invoice-edit="line"');
    expect(invoiceLineEditPricing(line)).toMatchObject({ quantity: '10', unit: 'daily', unitPriceMinor: '10000' });
  });

  it.each(['fixed-milestone','expenses-detailed','labor-detailed'])('maps %s prices and table totals to their contributing document lines', template => {
    const kind = template === 'fixed-milestone' ? 'milestone' : template === 'expenses-detailed' ? 'expense' : 'time';
    const rows = ['first','second'].map(id => ({id, source_type:kind, line_key:id, source_id:id, description:id,
      quantity_numerator:1, quantity_denominator:1, unit_price_minor:2400, subtotal_minor:2400}));
    const document = snapshot({template, lines:rows});
    const html = renderInvoiceDocument(document,{inspectAmounts:true}).bodyHtml;
    expect(html).toContain('data-invoice-inspect="[&quot;first&quot;]" role="button"');
    expect(html).toContain('data-invoice-inspect="[&quot;first&quot;,&quot;second&quot;]"');
    expect(html).toContain('data-invoice-inspect="[]"');
    expect(renderInvoiceDocument(document).bodyHtml).not.toContain('data-invoice-inspect');
    expect(renderInvoiceDocument(document,{editable:true,inspectAmounts:true}).bodyHtml).toContain('data-invoice-edit="line"');
  });

  it('opens the exact member lines of a grouped worker price, excluding a different rate', () => {
    const lines = [1000,1000,2000].map((rate, index) => ({id:String(index),line_key:String(index),worker_id:'worker',
      source_type:'time',work_date:'2026-09-10',description:'Worker · Regular',quantity_numerator:1,quantity_denominator:1,
      unit_price_minor:rate, subtotal_minor:rate}));
    const html = renderInvoiceDocument(snapshot({template:'labor-detailed',lineGrouping:'worker',lines}),{inspectAmounts:true,editable:true}).bodyHtml;
    expect(html).toContain('data-invoice-inspect="[&quot;0&quot;,&quot;1&quot;]" role="button"');
  });

  it('uses the displayed quantity of a legacy receipt and the corrected price after an explicit edit', () => {
    const receipt = { source_type: 'expense', quantity_numerator: 1, quantity_denominator: 1,
      subtotal_minor: 600, unit_price_minor: 600, snapshot_json: JSON.stringify({ billedExpenseUnits: 3 }) };
    expect(invoiceLineEditPricing(receipt)).toMatchObject({ quantity: '3', unitPriceMinor: '200', subtotalMinor: '600' });
    const edited = { ...receipt, quantity_numerator: 2, unit_price_minor: 250, subtotal_minor: 500,
      snapshot_json: JSON.stringify({ billedExpenseUnits: 3, invoicePricingOverridden: true }) };
    expect(invoiceLineEditPricing(edited)).toMatchObject({ quantity: '2', unitPriceMinor: '250', subtotalMinor: '500' });
  });

  it('a draft of an expense stream is titled as an expense invoice with project and period', () => {
    const html = renderInvoiceDocument(snapshot({})).bodyHtml;
    expect(html).toContain('DRAFT EXPENSE INVOICE');
    expect(html).toContain('Expenses — Junkers OHIO — 2026-09-01 – 2026-09-30');
  });

  it('issued: only invoices issued as expense invoices; older issued ones keep their header', () => {
    const issued = renderInvoiceDocument(
      snapshot({ state: 'issued', number: 'CP-IMPC-004', documentKind: 'expenses' }),
    ).bodyHtml;
    expect(issued).toContain('>EXPENSE INVOICE<');
    const older = renderInvoiceDocument(snapshot({ state: 'issued', number: 'CP-IMPC-003' })).bodyHtml;
    expect(older).not.toContain('EXPENSE INVOICE');
    expect(older).not.toContain('data-invoice-document-title');
  });

  it('labor invoices are unchanged; Spanish and Portuguese titles', () => {
    expect(renderInvoiceDocument(snapshot({ commercial: { streamType: 'labor' } })).bodyHtml).not.toContain(
      'data-invoice-document-title',
    );
    expect(renderInvoiceDocument(snapshot({ locale: 'es' })).bodyHtml).toContain('Gastos — Junkers OHIO');
    expect(renderInvoiceDocument(snapshot({ locale: 'pt' })).bodyHtml).toContain('FATURA DE DESPESAS RASCUNHO');
  });

  it('the setting reads in plain words in every language', () => {
    expect(expenseInvoiceSummary('en', 'separate', 'client')).toBe('On a separate invoice (client default)');
    expect(expenseInvoiceSummary('es', 'same', 'project')).toBe('En la misma factura (este proyecto)');
    expect(expenseInvoiceSummary('pt', 'same', 'default')).toBe('Não definido (na mesma fatura)');
    expect(expenseInvoiceText('pt', 'choiceSaved', { date: '1 set 2026' })).toContain('1 set 2026');
  });
});
