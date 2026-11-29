import { describe, expect, it } from 'vitest';
import { renderInvoiceDocument } from '../../packages/reporting/src/invoice-document.js';

/**
 * Review 2026-11-29 (#26): invoice lines read in the invoice language. Regular hours carry no
 * category word, overtime and expense categories are translated, quantities use the locale's
 * decimal mark. Stored line text is unchanged.
 */
const snapshot = (locale: string, template = 'labor-detailed') =>
  ({
    state: 'draft',
    locale,
    template,
    number: 'DRAFT PREVIEW',
    documentHeaderVersion: 2,
    client: { legalName: 'IMPC Gmbh', billingAddress: 'Line 1', code: 'IMPC' },
    project: { number: 'C-0020-P-001', name: 'BBS Mexico' },
    calculation: { currency: 'USD', subtotalMinor: '17250', taxMinor: '0', totalMinor: '17250' },
    lines: [
      {
        id: 'line-1',
        description: '2026-11-27 · Jose Raul · regular · Installation',
        source_type: 'time',
        source_id: 't1',
        quantity_numerator: 90,
        quantity_denominator: 60,
        unit_price_minor: 5000,
        subtotal_minor: 7500,
      },
      {
        id: 'line-2',
        description: '2026-11-28 · Jose Raul · regular → overtime',
        source_type: 'time',
        source_id: 't2',
        quantity_numerator: 60,
        quantity_denominator: 60,
        unit_price_minor: 7500,
        subtotal_minor: 7500,
      },
      {
        id: 'line-3',
        description: '2026-11-21 · Crew dinner · Meals',
        source_type: 'expense',
        source_id: 'e1',
        quantity_numerator: 1,
        quantity_denominator: 1,
        unit_price_minor: 2250,
        subtotal_minor: 2250,
        snapshot_json: JSON.stringify({ category: 'meals' }),
      },
    ],
  }) as never;

describe('invoice lines in the invoice language', () => {
  it('leaves out "regular" and keeps English otherwise', () => {
    const html = renderInvoiceDocument(snapshot('en')).bodyHtml;
    expect(html).toContain('2026-11-27 · Jose Raul · Installation');
    expect(html).not.toContain('· regular');
    expect(html).toContain('2026-11-28 · Jose Raul · overtime');
    expect(html).toContain('1.50');
    expect(html).toContain('2026-11-21 · Crew dinner · Meals');
  });

  it('translates overtime and expense categories, with decimal commas', () => {
    const es = renderInvoiceDocument(snapshot('es')).bodyHtml;
    expect(es).toContain('2026-11-27 · Jose Raul · Installation');
    expect(es).toContain('2026-11-28 · Jose Raul · horas extra');
    expect(es).toContain('2026-11-21 · Crew dinner · Comidas');
    expect(es).toContain('1,50');
    expect(es).not.toContain('Meals');
    const pt = renderInvoiceDocument(snapshot('pt')).bodyHtml;
    expect(pt).toContain('2026-11-21 · Crew dinner · Refeições');
    expect(pt).toContain('horas extras');
  });
});
