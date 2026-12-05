import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { notificationCopy } from '../../apps/portal/src/lib/notifications/copy';
import {
  OWNER_CHANGE_WORD_KEYS,
  ownerChangeLines,
  ownerChangeWord,
} from '../../apps/portal/src/lib/notifications/owner-change-copy';
import { ownerBlockFix, ownerBlockMessage } from '../../apps/portal/src/lib/portal/owner-block-fix';
import { timeBulkBlockText, timeBulkText } from '../../apps/portal/src/lib/portal/time-bulk-copy';
import {
  expenseOwnerBlockText,
  expenseOwnerFixLabel,
} from '../../apps/portal/src/lib/portal/expense-owner-controls-copy';

/**
 * R2 follow-ups, screens: the worker reads what "Edit and approve" changed (inbox only), the
 * Owner panels and the bulk sheet offer "Extend the assignment", the project tabs edit a row
 * in a sheet, and the new hour blocks have their sentence and fix button.
 */
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('R2 follow-ups: worker notice of "Edit and approve"', () => {
  it('names both kinds in three languages', () => {
    for (const kind of ['owner_edited_time', 'owner_edited_expense'])
      for (const locale of ['en', 'es', 'pt'] as const) {
        const copy = notificationCopy(kind, locale);
        expect(copy.subject, `${kind}:${locale}`).not.toBe(notificationCopy('future', locale).subject);
      }
    for (const key of OWNER_CHANGE_WORD_KEYS) {
      const [en, es, pt] = (['en', 'es', 'pt'] as const).map((locale) => ownerChangeWord(locale, key));
      expect(en.trim(), key).not.toBe('');
      expect(es.trim(), key).not.toBe('');
      expect(pt.trim(), key).not.toBe('');
    }
  });

  it('writes one line per change and skips unknown fields', () => {
    expect(
      ownerChangeLines('en', [
        { field: 'minutes', before: 480, after: 540 },
        { field: 'client_treatment', before: 'reimbursable', after: 'non_billable' },
      ]),
    ).toEqual(['Hours: 8:00 h → 9:00 h']);
    expect(ownerChangeLines('es', [{ field: 'summary', before: '', after: 'Línea 2' }])).toEqual([
      'Resumen: (vacío) → Línea 2',
    ]);
    expect(ownerChangeLines('en', [{ field: 'amount', before: 2500, after: 3000 }], 'EUR')[0]).toMatch(
      /25\.00.*30\.00/u,
    );
  });

  it('is an inbox row only: the notice module never queues an email', () => {
    const notice = read('packages/database/src/domains/owner/owner-edit-notice.ts');
    expect(notice).toContain('INSERT OR IGNORE INTO notification');
    expect(notice).not.toMatch(/outbox|email\.requested|sendMail|enqueueEmail/u);
    const inbox = read('apps/portal/src/lib/portal/sections/NotificationSection.svelte');
    expect(inbox).toContain('ownerChangeLines(locale, row.owner_changes');
    const detail = read('apps/portal/src/routes/app/notifications/[id]/+page.svelte');
    expect(detail).toContain('data-owner-changes');
  });
});

describe('R2 follow-ups: Extend the assignment and the new blocks', () => {
  it('offers the extension on both Owner panels and in the bulk sheet', () => {
    const time = read('apps/portal/src/lib/portal/TimeOwnerControls.svelte');
    expect(time).toContain("body.code === 'no_assignment'");
    expect(time).toContain('ensureAssignment: true');
    expect(time).toContain('data-owner-time-extend-save');
    const expense = read('apps/portal/src/lib/portal/ExpenseOwnerControls.svelte');
    expect(expense).toContain("body.code === 'no_assignment'");
    expect(expense).toContain('data-owner-expense-extend-save');
    const bulk = read('apps/portal/src/lib/portal/sections/TimeOverviewBulk.svelte');
    expect(bulk).toContain("b('extendBulk')");
    expect(bulk).toContain('ensureAssignment: true');
    expect(timeBulkText('es', 'extendBulk')).toBe('Ampliar las asignaciones y continuar');
  });

  it('explains linked_request, reimbursed and no_assignment with their fix buttons', () => {
    for (const code of ['linked_request', 'reimbursed', 'no_assignment'])
      for (const locale of ['en', 'es', 'pt'] as const) {
        expect(timeBulkBlockText(locale, code)).not.toBe(timeBulkBlockText(locale, 'record_blocked'));
        expect(expenseOwnerBlockText(locale, code)).not.toBe(
          expenseOwnerBlockText(locale, 'record_blocked'),
        );
      }
    expect(ownerBlockMessage('en', { code: 'linked_request' })).toBe(
      'Sent together with an expense. Change the expense first.',
    );
    expect(
      ownerBlockFix('es', {
        code: 'reimbursed',
        fix: { action: 'open_refund', href: '/app/expenses/e1' },
      }),
    ).toMatchObject({ label: 'Abrir reembolso', href: '/app/expenses/e1?lang=es' });
    expect(
      ownerBlockFix('pt', {
        code: 'linked_request',
        fix: { action: 'open_request', href: '/app/expenses/e2' },
      }),
    ).toMatchObject({ label: 'Abrir solicitação' });
    expect(expenseOwnerFixLabel('en', 'extend_assignment')).toBe('Extend the assignment');
  });
});

describe('R2 follow-ups: bulk "Edit hours" and editing in the project tabs', () => {
  it('adds "Edit hours" to the bulk sheet with one change for every row', () => {
    const bulk = read('apps/portal/src/lib/portal/sections/TimeOverviewBulk.svelte');
    expect(bulk).toContain("edit: { label: 'outcomeEdit'");
    expect(bulk).toContain('data-testid="ov-bulk-edit"');
    expect(bulk).toMatch(/change: editChange/u);
    const types = read('apps/portal/src/lib/portal/time-overview-types.ts');
    expect(types).toMatch(/'reopen' \| 'edit'/u);
    expect(timeBulkText('en', 'confirmEdit', { count: 1 })).toBe('Edit 1 entry');
    expect(timeBulkText('pt', 'confirmEdit', { count: 3 })).toBe('Editar 3 entradas');
  });

  it('opens the row panel in a sheet on the project tabs', () => {
    const tab = read('apps/portal/src/lib/portal/sections/ProjectRecordsTab.svelte');
    expect(tab).toContain('<ProjectRecordEditSheet');
    expect(tab).toContain('onclick={() => openEdit(row)}');
    const sheet = read('apps/portal/src/lib/portal/sections/ProjectRecordEditSheet.svelte');
    expect(sheet).toContain('<TimeOwnerControls');
    expect(sheet).toContain('<ExpenseOwnerControls');
    expect(sheet).toContain('onchanged={changed}');
    for (const route of [
      'apps/portal/src/routes/app/api/time/[id]/owner-controls/+server.ts',
      'apps/portal/src/routes/app/api/expenses/[id]/owner-controls/+server.ts',
    ]) {
      const source = read(route);
      expect(source).toContain('export const GET: RequestHandler');
      expect(source).toMatch(/\['owner_admin', 'finance_admin'\]\.includes/u);
    }
  });
});
