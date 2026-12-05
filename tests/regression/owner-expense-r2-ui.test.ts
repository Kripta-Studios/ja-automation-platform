import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OWNER_EXPENSE_BLOCK_CODES } from '@ja/database';
import {
  EXPENSE_OWNER_BLOCK_CODES,
  EXPENSE_OWNER_CONTROLS_COPY_KEYS,
  expenseOwnerBlockText,
  expenseOwnerControlsReason,
  expenseOwnerControlsServerCopy,
  expenseOwnerControlsText,
} from '../../apps/portal/src/lib/portal/expense-owner-controls-copy';
import {
  PROJECT_RECORDS_COPY_KEYS,
  projectRecordsText,
} from '../../apps/portal/src/lib/portal/project-records-copy';
import { auditActionText } from '../../apps/portal/src/lib/portal/audit-action-labels';

/**
 * R2 (plan 06 sections 3.2, 5.5, 10, 10.3): expense controls, "Edit and approve", project
 * Hours/Expenses tabs and /app/manage paging speak en/es/pt, keep their hooks, and never send
 * email from these screens.
 */
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const locales = ['en', 'es', 'pt'] as const;
const sameEverywhere = new Set(['bulkApply', 'by']);

describe('R2 expense owner controls copy', () => {
  it('has three translated texts for every key', () => {
    for (const key of EXPENSE_OWNER_CONTROLS_COPY_KEYS) {
      const [en, es, pt] = locales.map((locale) => expenseOwnerControlsText(locale, key));
      for (const text of [en, es, pt]) expect(text.trim(), key).not.toBe('');
      if (sameEverywhere.has(key)) continue;
      if (key === 'decisionNo') {
        expect([en, es, pt]).toEqual(['No', 'No', 'Não']);
        continue;
      }
      expect(es, key).not.toBe(en);
      expect(pt, key).not.toBe(en);
    }
  });

  it('explains every expense block code in every language', () => {
    expect([...EXPENSE_OWNER_BLOCK_CODES].sort()).toEqual([...OWNER_EXPENSE_BLOCK_CODES].sort());
    for (const code of OWNER_EXPENSE_BLOCK_CODES)
      for (const locale of locales) {
        const text = expenseOwnerBlockText(locale, code, { number: 'CP-1' });
        expect(text.trim(), `${locale}:${code}`).not.toBe('');
        expect(text, `${locale}:${code}`).not.toContain('{');
      }
    expect(expenseOwnerBlockText('en', 'on_invoice', { number: 'CP-1' })).toBe(
      'On invoice CP-1. Fix or cancel the invoice first.',
    );
    expect(expenseOwnerBlockText('es', 'on_invoice')).not.toContain('{number}');
    expect(expenseOwnerBlockText('pt', 'something_new')).toBe(
      expenseOwnerBlockText('pt', 'record_blocked'),
    );
  });

  it('keeps server sentences keyed by their English text', () => {
    for (const [key, [en, es, pt]] of Object.entries(expenseOwnerControlsServerCopy)) {
      expect(en).toBe(key);
      expect(es).not.toBe(en);
      expect(pt).not.toBe(en);
    }
    expect(expenseOwnerControlsReason('es', 'Nothing changed')).toBe('No cambió nada');
  });
});

describe('R2 project records copy (tabs)', () => {
  it('has three translated texts for every key', () => {
    for (const key of PROJECT_RECORDS_COPY_KEYS) {
      const [en, es, pt] = locales.map((locale) => projectRecordsText(locale, key));
      expect(es, key).not.toBe(en);
      expect(pt, key).not.toBe(en);
    }
  });
});

describe('R2 audit labels', () => {
  it('labels the new owner actions in three languages', () => {
    for (const action of [
      'time.owner_edit_approve',
      'expense.owner_edit',
      'expense.owner_edit_approve',
      'expense.external_invoice_mark',
      'expense.external_invoice_revert',
      'invoice.draft_source_release',
    ]) {
      const [en, es, pt] = locales.map((locale) => auditActionText(action, locale));
      expect(en, action).not.toBe(action);
      expect(es, action).not.toBe(en);
      expect(pt, action).not.toBe(en);
    }
  });
});

describe('R2 screens keep their hooks and never email', () => {
  const panel = read('apps/portal/src/lib/portal/ExpenseOwnerControls.svelte');
  const bar = read('apps/portal/src/lib/portal/sections/ExpenseBulkBar.svelte');
  const tab = read('apps/portal/src/lib/portal/sections/ProjectRecordsTab.svelte');
  const timePanel = read('apps/portal/src/lib/portal/TimeOwnerControls.svelte');
  const projectPage = read('apps/portal/src/routes/app/projects/[id]/+page.svelte');
  const expensePage = read('apps/portal/src/routes/app/expenses/[id]/+page.svelte');
  const manage = read('apps/portal/src/routes/app/manage/+page.server.ts');

  it('posts expense changes to the owner-controls routes with a reason and the draft consent', () => {
    expect(panel).toContain('/app/api/expenses/${encodeURIComponent(id)}/owner-controls');
    expect(panel).toContain('releaseDraft: true');
    expect(panel).toContain("saveEdit('edit_and_approve')");
    expect(bar).toContain('/app/api/expenses/owner-controls/batch');
    expect(bar).toContain('data-expense-bulk-untick');
    expect(expensePage).toContain('<ExpenseOwnerControls');
  });

  it('offers "Save and approve" on waiting hours', () => {
    expect(timePanel).toContain("saveEdit('edit_and_approve')");
    expect(timePanel).toContain('data-owner-time-edit-approve');
  });

  it('embeds the records tab on both project tabs with the hours bulk bar', () => {
    expect(projectPage.match(/<ProjectRecordsTab/gu)).toHaveLength(2);
    expect(tab).toContain('<TimeOverviewBulk part="bar"');
    expect(tab).toContain('<ExpenseBulkBar');
  });

  it('pages /app/manage on the server', () => {
    expect(manage).toContain('manager.listPage(');
    expect(manage).toContain('pageSize: 50');
  });

  it('sends no email from the new screens and routes', () => {
    for (const source of [
      panel,
      bar,
      tab,
      read('apps/portal/src/routes/app/api/expenses/[id]/owner-controls/+server.ts'),
      read('apps/portal/src/routes/app/api/expenses/owner-controls/batch/+server.ts'),
      read('packages/database/src/domains/owner/owner-expense-controls.ts'),
    ])
      expect(source).not.toMatch(/sendMail|sendEmail|enqueueEmail|smtp/iu);
  });
});
