import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hubText } from '../../apps/portal/src/lib/portal/project-hub-copy';
import {
  INVOICE_SETUP_NOTICE,
  canCreateProjectInvoice,
  projectInvoiceSetupMissing,
  projectNewInvoiceTarget,
} from '../../apps/portal/src/lib/portal/project-new-invoice';

// N5 (R0): "New invoice" on the project Invoices tab is always visible to owner/finance.
const ready = [{ enabled: 1, stream_type: 'labor', legal_entity_id: 'le-ja-eur' }];
const noIssuer = [{ enabled: 1, stream_type: 'labor', legal_entity_id: '' }];
const disabled = [{ enabled: 0, stream_type: 'labor', legal_entity_id: 'le-ja-eur' }];

describe('project New invoice button states', () => {
  it('opens New invoice for owner and finance when setup exists', () => {
    expect(projectNewInvoiceTarget('owner_admin', ready)).toBe('create');
    expect(projectNewInvoiceTarget('finance_admin', ready)).toBe('create');
  });

  it('stays visible and opens the setup step when streams or issuer are missing', () => {
    for (const role of ['owner_admin', 'finance_admin']) {
      expect(projectNewInvoiceTarget(role, [])).toBe('setup');
      expect(projectNewInvoiceTarget(role, noIssuer)).toBe('setup');
      expect(projectNewInvoiceTarget(role, disabled)).toBe('setup');
      expect(projectNewInvoiceTarget(role, [{ enabled: '1', legal_entity_id: null }])).toBe('setup');
    }
    expect(projectInvoiceSetupMissing([...noIssuer, ...ready])).toBe(false);
    expect(projectInvoiceSetupMissing([{ enabled: '1', legal_entity_id: 'x' }])).toBe(false);
  });

  it('is never shown to PM, worker or auditor', () => {
    for (const role of ['project_manager', 'worker', 'auditor_read_only', 'customer', '']) {
      expect(canCreateProjectInvoice(role)).toBe(false);
      expect(projectNewInvoiceTarget(role, ready)).toBe('hidden');
      expect(projectNewInvoiceTarget(role, [])).toBe('hidden');
    }
  });

  it('ships the button and missing-setup texts in en, es and pt', () => {
    expect(['en', 'es', 'pt'].map((locale) => hubText(locale, 'newInvoice'))).toEqual([
      'New invoice',
      'Nueva factura',
      'Nova fatura',
    ]);
    expect(['en', 'es', 'pt'].map((locale) => hubText(locale, 'finishInvoiceSetup'))).toEqual([
      'Finish invoice setup first.',
      'Termina antes la configuración de facturas.',
      'Termine primeiro a configuração de faturas.',
    ]);
  });

  it('wires the project Invoices tab to the setup step or New invoice', () => {
    const page = readFileSync(
      resolve(process.cwd(), 'apps/portal/src/routes/app/projects/[id]/+page.svelte'),
      'utf8',
    );
    expect(page).toContain('projectNewInvoiceTarget(role, billingRules)');
    expect(page).toContain("{#if newInvoiceTarget !== 'hidden'}");
    expect(page).toContain(
      "href={newInvoiceTarget === 'setup' ? invoiceSetupHref : quickInvoiceHref}",
    );
    expect(page).toContain('&group=billing&setupNotice=${INVOICE_SETUP_NOTICE}');
    expect(page).toContain("page.url.searchParams.get('setupNotice') === INVOICE_SETUP_NOTICE");
    expect(page).toMatch(/data-invoice-setup-notice>\s*\{h\('finishInvoiceSetup'\)\}/);
    expect(INVOICE_SETUP_NOTICE).toBe('invoice');
  });
});
