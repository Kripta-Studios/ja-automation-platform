import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  paymentStateText,
  refundStateText,
  workerPayCopy,
} from '../../apps/portal/src/lib/portal/worker-pay-copy';

const page = readFileSync(
  resolve(process.cwd(), 'apps/portal/src/routes/app/manage/worker-pay/+page.svelte'),
  'utf8',
);
const printCss = page.slice(page.indexOf('@media print'));

/**
 * Review 2026-11-29 item 8 (owner-2, owner-9): the printed Worker pay report clipped its
 * right-hand columns, split headings from tables, had no letterhead and printed raw codes.
 * The browser print itself is checked with Playwright page.pdf (see the work report).
 */
describe('printed Worker pay report', () => {
  it('lets the tables fit the page instead of clipping them', () => {
    expect(printCss).toMatch(/\.table-scroll\)\s*\{[^}]*overflow:\s*visible !important/u);
    expect(printCss).toMatch(/table\s*\{[^}]*min-width:\s*0 !important[^}]*width:\s*100%/u);
    expect(printCss).toMatch(/th\s*\{[^}]*white-space:\s*normal/u);
    expect(printCss).toContain('.ui-table-region-instruction');
  });

  it('keeps headings with their tables, rows whole and leaves empty sections out', () => {
    expect(printCss).toMatch(/h2\s*\{[^}]*break-after:\s*avoid/u);
    expect(printCss).toMatch(/tr\s*\{[^}]*break-inside:\s*avoid/u);
    expect(printCss).toContain('.print-empty');
    expect(page).toContain('class:print-empty={data.expenses.length === 0}');
    expect(page).toContain('class:print-empty={data.settlements.length === 0}');
  });

  it('prints the J&A letterhead and one summary table', () => {
    expect(page).toContain('data-print-letterhead');
    expect(page).toContain('/app/logo.png');
    expect(page).toContain('data-print-summary');
    for (const key of [
      'summaryHours',
      'summaryPay',
      'summaryRefunds',
      'summaryPaid',
      'summaryToPay',
    ])
      expect(page).toContain(`wp('${key}')`);
  });

  it('shows states and categories in the page language, never raw codes', () => {
    expect(page).not.toContain('{String(row.category)}');
    expect(page).not.toContain('{String(row.approvalState)}');
    expect(page).not.toContain('{String(row.paymentState)}');
    expect(page).not.toContain('{String(row.reimbursementState)}');
    expect(paymentStateText('es', 'scheduled')).toBe('Programado');
    expect(paymentStateText('pt', 'reviewed')).toBe('Revisado, não agendado');
    expect(refundStateText('es', 'reimbursed')).toBe('Reembolsado');
    expect(refundStateText('en', 'pending')).toBe('Not scheduled yet');
    expect(workerPayCopy('es', 'scrollHint')).toBe(
      'Desplázate horizontalmente para ver todas las columnas.',
    );
    expect(workerPayCopy('pt', 'reportTitle')).toBe('Extrato de pagamento do trabalhador');
  });
});
