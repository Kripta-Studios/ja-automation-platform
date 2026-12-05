import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { expenseInvoiceText } from '../../apps/portal/src/lib/portal/expense-invoice-copy.ts';

/**
 * Invoice page wiring of "Put them on the hours / expenses invoice" (plan 04 §6.5, §6.7): drafts
 * only, behind a confirmation dialog, and a draft left empty is deleted only when the dialog says so.
 */
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const page = () => read('apps/portal/src/routes/app/billing/invoices/[id]/+page.svelte');
const server = () => read('apps/portal/src/routes/app/billing/invoices/[id]/+page.server.ts');

describe('invoice page: move per diem and allowances', () => {
  it('asks the server only for drafts and posts the confirmed move', () => {
    const source = server();
    expect(source).toContain("state === 'draft' ? invoiceExtrasMoveOffer(context, params.id) : null");
    expect(source).toContain('moveInvoiceExtras: async');
    expect(source).toContain("object.deleteEmptyDraft === 'on' || object.deleteEmptyDraft === 'true'");
  });

  it('shows the button only on a draft with an offer, and confirms in a dialog', () => {
    const source = page();
    expect(source).toContain("{#if invoiceState === 'draft' && extrasMove}");
    expect(source).toContain('action="?/moveInvoiceExtras"');
    expect(source).toContain('onclick={() => extrasMoveDialog?.showModal()}');
    // The delete flag is sent only with the dialog that says a draft will be deleted.
    expect(source).toMatch(/\{#if extrasMoveDeletes\}\s*<input type="hidden" name="deleteEmptyDraft" value="true" \/>/u);
    expect(source).toContain("'extrasMoveDeletesThis'");
  });

  it('explains how to create a missing hours draft and omits the submission dialog', () => {
    const source = page();
    expect(source).toContain('disabled={extrasMove.missingHoursDraft}');
    expect(source).toContain("aria-describedby={extrasMove.missingHoursDraft ? 'invoice-extras-missing-hours'");
    expect(source).toContain('id="invoice-extras-missing-hours"');
    expect(source).toContain("extrasMove && !extrasMove.missingHoursDraft}");
    for (const [locale, action] of [['en', 'New invoice'], ['es', 'Nueva factura'], ['pt', 'Nova fatura']] as const)
      expect(expenseInvoiceText(locale, 'extrasMissingHoursDraft')).toContain(action);
  });

  it('has the plan texts in en, es and pt', () => {
    expect(expenseInvoiceText('en', 'extrasToHours')).toBe('Put them on the hours invoice');
    expect(expenseInvoiceText('es', 'extrasToExpenses')).toBe('Ponerlos en la factura de gastos');
    expect(expenseInvoiceText('pt', 'extrasToHours')).toBe('Colocar na fatura de horas');
    for (const locale of ['en', 'es', 'pt'] as const)
      for (const key of ['extrasMoveConfirmHours', 'extrasMoveDeletesThis', 'extrasMoveYesDelete', 'extrasMoved'] as const)
        expect(expenseInvoiceText(locale, key).length).toBeGreaterThan(5);
    expect(expenseInvoiceText('es', 'extrasMoveDeletesThis')).toContain('Sus horas y gastos siguen listos para facturar');
  });
});
