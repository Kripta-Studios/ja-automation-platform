import { describe, expect, it } from 'vitest';
import { renderInvoiceTemplate } from '../../packages/invoice-templates/src/index.js';
import { draftInvoiceTemplateSnapshot, invoiceDocumentSnapshot } from '../../apps/portal/src/lib/server/invoice-draft-preview.js';

const preview = {
  invoice: {
    state: 'draft',
    invoice_template_id: 'labor-detailed',
    currency: 'EUR',
    subtotal_minor: 41250,
    tax_minor: 0,
    total_minor: 41250,
    issuer_name: 'MUTABLE LEGACY ENTITY',
    legal_entity_revision_id: 'canonical-qa-revision',
    resolved_legal_entity_revision_id: 'canonical-qa-revision',
    canonical_assignment_matches: 1,
    canonical_issuer_name: 'TEST ONLY CANONICAL ISSUER',
    canonical_tax_identifier: 'QA-TAX',
    canonical_registration_identifier: null,
    canonical_address_line1: '1 QA Street',
    canonical_address_line2: null,
    canonical_locality: 'Test City',
    canonical_region: null,
    canonical_postal_code: '00000',
    canonical_country_code: 'US',
    canonical_currency: 'EUR',
    client_legal_name: 'QA client',
    project_number: 'QA-P-1',
    project_name: 'QA project',
    period_start: '2026-09-23',
    period_end: '2026-09-23',
  },
  lines: [
    {
      description: 'QA installation work',
      quantity_numerator: 450,
      quantity_denominator: 60,
      unit_price_minor: 5500,
      subtotal_minor: 41250,
    },
  ],
} as const;

describe('invoice draft PDF projection', () => {
  it('renders the actual line and reconciles it to the draft total', () => {
    const snapshot = draftInvoiceTemplateSnapshot(preview, 'en');
    const body = renderInvoiceTemplate(snapshot).body;
    expect(body).toContain('QA installation work');
    expect(body).toContain('7.50');
    expect(body).toContain('€55.00');
    expect(body).toContain('€412.50');
    expect(body).toContain('TEST ONLY CANONICAL ISSUER');
    expect(body).not.toContain('MUTABLE LEGACY ENTITY');
    expect(body).not.toContain('No invoice lines.');
  });

  it('hides a serialized zero for new documents and preserves the issued legacy row', () => {
    const draft = draftInvoiceTemplateSnapshot(preview, 'en');
    expect(draft.calculation?.taxMinor).toBe('0');
    expect(renderInvoiceTemplate(draft).totalsBody).not.toContain('<span>Tax</span>');
    const frozen = (documentTotalsVersion?: number, taxMinor = '0') => invoiceDocumentSnapshot({
      invoice: { ...preview.invoice, state: 'issued', snapshot_json: JSON.stringify({
        ...draft, documentTotalsVersion, calculation: { ...draft.calculation, taxMinor },
      }) }, lines: [],
    }, 'en');
    expect(renderInvoiceTemplate(frozen()).totalsBody).toContain('<span>Tax</span>');
    expect(renderInvoiceTemplate(frozen(2)).totalsBody).not.toContain('<span>Tax</span>');
    for (const amount of ['125', '-125']) {
      expect(renderInvoiceTemplate(frozen(2, amount)).totalsBody).toContain('<span>Tax</span>');
    }
  });

  it.each([
    ['en', 'Hours subtotal', 'on hours'],
    ['es', 'Subtotal de horas', 'sobre las horas'],
    ['pt', 'Subtotal de horas', 'sobre as horas'],
  ] as const)('prints the named hours tax and its actual base in %s', (locale, title, scope) => {
    const draft = draftInvoiceTemplateSnapshot(preview, locale);
    const hours = { source_type: 'time', subtotal_minor: '30000' };
    const dailyMinimum = { source_type: 'billing_adjustment', source_id: 'p:daily-minimum', subtotal_minor: '3750' };
    const expense = { source_type: 'expense', subtotal_minor: '4000' };
    const allowance = { source_type: 'billing_adjustment', source_id: 'p:allowance', subtotal_minor: '3500' };
    const snapshot = {
      ...draft, lines: [hours, dailyMinimum, expense, allowance],
      taxProfile: { name: 'Owner <tax>', components: [{ basis_points: 850 }] },
      calculation: { ...draft.calculation, taxMinor: '2869' },
    };
    const html = renderInvoiceTemplate(snapshot).totalsBody;
    expect(html).toContain(title);
    expect(html).toMatch(/337[.,]50/u);
    expect(html).toMatch(/Owner &lt;tax&gt; 8[.,]5\s?%/u);
    expect(html).toContain(scope);
    expect(renderInvoiceTemplate({ ...snapshot, lines: [hours, dailyMinimum] }).totalsBody)
      .not.toContain(scope);
  });

  it('rejects a misleading total if invoice lines are absent or stale', () => {
    expect(() => draftInvoiceTemplateSnapshot({ ...preview, lines: [] }, 'en')).toThrow();
    expect(() =>
      draftInvoiceTemplateSnapshot(
        { ...preview, lines: [{ ...preview.lines[0], subtotal_minor: 40000 }] },
        'en',
      ),
    ).toThrow('do not match');
  });

  it('blocks a draft PDF without a canonical issuer or with a currency mismatch', () => {
    expect(() =>
      draftInvoiceTemplateSnapshot(
        { ...preview, invoice: { ...preview.invoice, resolved_legal_entity_revision_id: null } },
        'en',
      ),
    ).toThrow('canonical issuing');
    expect(() =>
      draftInvoiceTemplateSnapshot(
        { ...preview, invoice: { ...preview.invoice, canonical_currency: 'USD' } },
        'en',
      ),
    ).toThrow('canonical issuing currency');
    expect(() =>
      draftInvoiceTemplateSnapshot(
        { ...preview, invoice: { ...preview.invoice, canonical_assignment_matches: 0 } },
        'en',
      ),
    ).toThrow('not effective');
  });
});
