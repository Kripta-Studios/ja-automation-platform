import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OWNER_TIME_BLOCK_CODES } from '@ja/database';
import {
  groupBlocked,
  ownerBlockFix,
  ownerBlockMessage,
  ownerBlockNotice,
} from '../../apps/portal/src/lib/portal/owner-block-fix';
import {
  PROJECT_RECORDS_COPY_KEYS,
  projectRecordsText,
} from '../../apps/portal/src/lib/portal/project-records-copy';
import { timeBulkText } from '../../apps/portal/src/lib/portal/time-bulk-copy';
import {
  TIME_OWNER_CONTROLS_COPY_KEYS,
  timeOwnerControlsText,
} from '../../apps/portal/src/lib/portal/time-owner-controls-copy';

/**
 * R2 "Owner fixes anything fast" (plan 06 sections 7, 8 and 10; plan 12 sections 4.14 and
 * 4.15): every block message has its fix button, a refused batch lists the blocked rows by
 * reason with "Untick these", and the project Hours tab opens the rows by state.
 */
// Sources are checked in with CRLF endings; compare with LF so the function-end slice
// below finds the real closing brace instead of running to the end of the file.
const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8').replace(/\r\n/gu, '\n');
const locales = ['en', 'es', 'pt'] as const;
const invoice = { id: 'inv-1', number: 'CP-IMPC-001', state: 'sent' };

describe('R2 block messages and fix buttons', () => {
  it('uses the catalogue sentences in en/es/pt', () => {
    expect(ownerBlockMessage('en', { code: 'on_invoice', invoice })).toBe(
      'On invoice CP-IMPC-001. Fix or cancel the invoice first.',
    );
    expect(ownerBlockMessage('es', { code: 'on_invoice', invoice })).toBe(
      'En la factura CP-IMPC-001. Corrige o anula primero la factura.',
    );
    expect(ownerBlockMessage('pt', { code: 'settled_pay' })).toBe(
      'Já pago ao trabalhador. Altere o pagamento primeiro.',
    );
    expect(ownerBlockMessage('en', { code: 'stale' })).toBe(
      'Someone changed this. Reload and try again.',
    );
    expect(ownerBlockMessage('en', { code: 'correction_history' })).toBe(
      'It has a correction history. You can edit it, not delete it.',
    );
    // An invoice block without its number keeps the short reason, never "{number}".
    expect(ownerBlockMessage('en', { code: 'on_invoice', invoice: null })).toBe('On an invoice');
  });

  it('explains every server block code without a placeholder left', () => {
    for (const code of OWNER_TIME_BLOCK_CODES)
      for (const locale of locales) {
        const notice = ownerBlockNotice(locale, { code, invoice, entryId: 'e1' }, '/base');
        expect(notice.message.trim(), `${locale}:${code}`).not.toBe('');
        expect(notice.message, `${locale}:${code}`).not.toContain('{');
        if (notice.fix) expect(notice.fix.label.trim(), `${locale}:${code}`).not.toBe('');
      }
  });

  it('sends each fix button where the block is lifted', () => {
    expect(
      ownerBlockFix(
        'en',
        { code: 'settled_pay', workerId: 'w 1', workDate: '2026-11-20' },
        '/j-aautomation',
      ),
    ).toEqual({
      label: 'Open the payment',
      href: '/j-aautomation/app/manage/worker-pay?worker=w+1&start=2026-11-20&end=2026-11-20&lang=en',
      reload: false,
      edit: false,
    });
    expect(ownerBlockFix('es', { code: 'on_invoice', invoice }, '/b')?.href).toBe(
      '/b/app/billing/invoices/inv-1?lang=es',
    );
    expect(ownerBlockFix('es', { code: 'on_invoice', invoice }, '/b')?.label).toBe('Abrir factura');
    expect(ownerBlockFix('pt', { code: 'on_draft_invoice', invoice }, '/b')?.label).toBe(
      'Abrir rascunho',
    );
    expect(ownerBlockFix('en', { code: 'final_report' }, '/b')?.label).toBe('Open report');
    expect(ownerBlockFix('en', { code: 'correction_open', entryId: 'e1' }, '/b')?.href).toBe(
      '/b/app/time/e1?lang=en',
    );
    expect(ownerBlockFix('en', { code: 'correction_history', entryId: 'e1' })).toMatchObject({
      label: 'Edit instead',
      edit: true,
    });
    expect(ownerBlockFix('pt', { code: 'stale' })).toEqual({
      label: 'Recarregar',
      href: null,
      reload: true,
      edit: false,
    });
    // "Only the owner can do this" is the one block without a button.
    expect(ownerBlockFix('en', { code: 'owner_only' })).toBeNull();
    expect(ownerBlockFix('en', { code: 'on_invoice', invoice: null })).toBeNull();
  });

  it('groups blocked rows by reason, one group per invoice', () => {
    const row = (id: string, code: string, inv: typeof invoice | null = null) => ({
      id,
      code,
      invoice: inv,
      workDate: '2026-11-20',
      workerName: 'Izac',
      minutes: 600,
    });
    const groups = groupBlocked([
      row('a', 'on_invoice', invoice),
      row('b', 'stale'),
      row('c', 'on_invoice', invoice),
      row('d', 'on_invoice', { ...invoice, id: 'inv-2', number: 'CP-IMPC-002' }),
    ]);
    expect(groups.map((group) => [group.key, group.rows.map((item) => item.id)])).toEqual([
      ['on_invoice|inv-1', ['a', 'c']],
      ['stale', ['b']],
      ['on_invoice|inv-2', ['d']],
    ]);
  });

  it('has the block and fix texts in three languages', () => {
    const keys = TIME_OWNER_CONTROLS_COPY_KEYS.filter((key) => /^(block|fix|draftOpen)/u.test(key));
    expect(keys.length).toBeGreaterThanOrEqual(14);
    for (const key of keys) {
      const [en, es, pt] = locales.map((locale) => timeOwnerControlsText(locale, key));
      for (const text of [en, es, pt]) expect(text.trim(), key).not.toBe('');
      expect(es, key).not.toBe(en);
      expect(pt, key).not.toBe(en);
    }
  });
});

describe('R2 bulk sheet words (plan 12 section 4.15)', () => {
  it('uses the catalogue texts', () => {
    expect(timeBulkText('en', 'untick')).toBe('Untick these');
    expect(timeBulkText('es', 'untick')).toBe('Desmarcar estos');
    expect(timeBulkText('pt', 'untick')).toBe('Desmarcar estes');
    expect(timeBulkText('en', 'blockedTitle', { count: 4, total: 30 })).toBe(
      '4 of 30 cannot be changed',
    );
    expect(timeBulkText('es', 'blockedTitle', { count: 1, total: 30 })).toBe(
      '1 de 30 no se puede cambiar',
    );
    expect(timeBulkText('en', 'nothingChanged')).toBe('Nothing was changed.');
    expect(timeBulkText('en', 'selected', { count: 3, hours: '24:00' })).toBe(
      '3 selected · 24:00 h',
    );
    expect(timeBulkText('es', 'selected', { count: 1, hours: '8:00' })).toBe(
      '1 seleccionado · 8:00 h',
    );
    expect(timeBulkText('pt', 'actions')).toBe('Ações');
    expect(timeBulkText('en', 'selectAllMatching', { count: 12 })).toBe('Select all 12 that match');
  });
});

describe('R2 project records copy', () => {
  it('has three translated texts for every key', () => {
    for (const key of PROJECT_RECORDS_COPY_KEYS) {
      const [en, es, pt] = locales.map((locale) => projectRecordsText(locale, key));
      for (const text of [en, es, pt]) expect(text.trim(), key).not.toBe('');
      expect(es, key).not.toBe(en);
      expect(pt, key).not.toBe(en);
    }
    expect(projectRecordsText('pt', 'stSettled')).toBe('Pago ao trabalhador');
    expect(projectRecordsText('es', 'stOnDraft')).toBe('En borrador de factura');
  });
});

describe('R2 screens keep their hooks', () => {
  const bulk = read('apps/portal/src/lib/portal/sections/TimeOverviewBulk.svelte');
  const overview = read('apps/portal/src/lib/portal/sections/TimeOverview.svelte');
  const panel = read('apps/portal/src/lib/portal/TimeOwnerControls.svelte');
  const projectPage = read('apps/portal/src/routes/app/projects/[id]/+page.svelte');

  it('lists blocked rows by reason with a fix button and "Untick these"', () => {
    expect(bulk).toContain('groupBlocked(blocked)');
    expect(bulk).toMatch(/data-testid="ov-bulk-blocked-group"/u);
    expect(bulk).toMatch(/data-testid="ov-bulk-fix"/u);
    expect(bulk).toMatch(/onclick=\{removeBlocked\}\s+data-testid="ov-bulk-untick"/u);
    // Unticking keeps the chosen outcome and the typed reason.
    const untick = bulk.slice(bulk.indexOf('async function removeBlocked'));
    expect(untick.slice(0, untick.indexOf('\n  }\n'))).not.toMatch(/preset =|otherText =/u);
  });

  it('shows each action with its count, and one Actions button on phones', () => {
    expect(bulk).toContain('{b(outcomeKeys[op].label)} ({n})');
    expect(bulk).toMatch(/data-testid="ov-bulk-actions">\{b\('actions'\)\}/u);
    expect(bulk).toMatch(
      /@media \(max-width: 620px\) \{[\s\S]*?\.ovb-bar \{[^}]*position: fixed;/u,
    );
    expect(bulk).toMatch(/\.ovb-bar-ops,\s+\.ovb-change \{\s+display: none;/u);
    expect(bulk).toContain("b('confirmSummary'");
  });

  it('greys a blocked row with its reason and fix link before the click', () => {
    expect(overview).toContain('class:is-blocked={Boolean(block)}');
    expect(overview).toContain('data-testid="ov-blocked-fix"');
    expect(overview).toContain('workers={seenWorkers}');
  });

  it('puts the fix button under a refused change on the entry page', () => {
    expect(panel).toContain('data-owner-time-fix');
    expect(panel.match(/\{@render fixButton\(fix\)\}/gu)).toHaveLength(4);
  });

  it('opens the project hours by state from the Hours tab', () => {
    expect(projectPage).toContain('data-hub-hour-states');
    expect(projectPage).toContain("rc('byPerson')");
    expect(projectPage).toMatch(/cell: '\*\|\*'/u);
  });
});
