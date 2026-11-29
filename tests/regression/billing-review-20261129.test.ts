import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { quickInvoiceText } from '../../apps/portal/src/lib/portal/billing-quick-invoice-copy';

const composer = readFileSync(
  'apps/portal/src/lib/portal/sections/InvoiceQuickCreate.svelte',
  'utf8',
);

describe('billing review 2026-11-29', () => {
  it('refreshes the invoice register after saving several drafts at once (#32)', () => {
    const pair = composer.slice(composer.indexOf("doneKind = 'pairDrafts'"));
    expect(pair.slice(0, pair.indexOf('return;'))).toContain('await invalidateAll();');
    const perPo = composer.slice(composer.indexOf("doneKind = 'drafts'"));
    expect(perPo.slice(0, perPo.indexOf('return;'))).toContain('await invalidateAll();');
    expect(composer).toContain("import { goto, invalidateAll } from '$app/navigation';");
  });

  it('says a draft number holds only if it is issued next (#30), in every language', () => {
    expect(quickInvoiceText('en', 'willBeNumber')).toBe('If issued next: {number}');
    expect(quickInvoiceText('es', 'willBeNumber')).toBe('Si es la próxima en emitirse: {number}');
    expect(quickInvoiceText('pt', 'willBeNumber')).toBe('Se for a próxima a ser emitida: {number}');
  });

  it('names a never-invoiced period "All open work" (#43)', () => {
    expect(composer).toContain("project?.lastInvoicedThrough ? t('sinceLast') : t('allOpenWork')");
    expect(quickInvoiceText('es', 'allOpenWork')).toBe('Todo el trabajo pendiente');
  });

  it('worker pay shows stored codes in words (#26)', () => {
    const page = readFileSync(
      'apps/portal/src/routes/app/manage/worker-pay/+page.svelte',
      'utf8',
    ).replace(/\s*\n\s*/gu, '');
    // Merged with the pay group's printable statement (same item): named helpers.
    for (const cell of [
      'timeCategory(row.category)',
      'approval(row.approvalState)',
      'paymentStateText(locale, row.paymentState)',
      'expenseCategory(row.category)',
      'refundStateText(locale, row.reimbursementState)',
    ])
      expect(page).toContain(cell);
    expect(page).not.toMatch(
      /\{String\(row\.(category|approvalState|paymentState|reimbursementState)\)\}/u,
    );
  });
});
