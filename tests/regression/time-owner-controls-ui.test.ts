import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  timeOwnerControlsDate,
  timeOwnerControlsReason,
  timeOwnerControlsServerCopy,
  timeOwnerControlsText,
} from '../../apps/portal/src/lib/portal/time-owner-controls-copy';

/**
 * Owner/Finance controls on approved hours (owner request 2026-12-04): browser-check fixes.
 * Server messages reach the panel in the viewer's language; layout and flow details stay put.
 */
const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const component = read('apps/portal/src/lib/portal/TimeOwnerControls.svelte');
const entryPage = read('apps/portal/src/routes/app/time/[id]/+page.svelte');
const timeSection = read('apps/portal/src/lib/portal/sections/TimeSection.svelte');

const contract = [
  'Only approved hours can be changed here.',
  'These hours are on an invoice. Void the invoice first.',
  'These hours are locked in a billing draft. Discard or finish the draft first.',
  'A correction of these hours is open. Finish or withdraw it first.',
  'These hours are already non-billable.',
  'These hours are already marked as invoiced outside the system.',
  'These hours are in a final period report. Manage the report first.',
  'These hours are in a worker pay settlement. Adjust the settlement first.',
  'These hours changed. Reload before continuing.',
  'Nothing changed',
  'Check the values and the reason.',
];

/** Literal messages a server source can return to the panel. */
function serverMessages(source: string): string[] {
  const found = new Set<string>();
  for (const match of source.matchAll(
    /(?:Error|validationError|fail)\(\s*'([^'\n]+)'|return '([^'\n]+\.)';/gu,
  ))
    found.add(match[1] ?? match[2]);
  for (const match of source.matchAll(/(?:Error|validationError)\(\s*\n\s*'([^'\n]+)'/gu))
    found.add(match[1]);
  return [...found];
}

function translated(message: string) {
  const es = timeOwnerControlsReason('es', message);
  const pt = timeOwnerControlsReason('pt', message);
  return {
    message,
    en: timeOwnerControlsReason('en', message),
    esTranslated: es !== message,
    ptTranslated: pt !== message,
  };
}

describe('Owner time controls: server messages in es/pt', () => {
  it('translates every message of the server contract and keeps English byte-identical', () => {
    for (const message of contract)
      expect(translated(message)).toEqual({
        message,
        en: message,
        esTranslated: true,
        ptTranslated: true,
      });
  });

  it('translates every message OwnerTimeControls, OwnerRecordManagement and the API return', () => {
    const sources = [
      'packages/database/src/domains/owner/owner-time-controls.ts',
      'packages/database/src/domains/owner/owner-record-management.ts',
      'apps/portal/src/routes/app/api/time/[id]/owner-controls/+server.ts',
    ];
    const messages = sources.flatMap((path) => serverMessages(read(path)));
    expect(messages.length).toBeGreaterThan(25);
    const ownerOnly = /^(?:Unsupported record type|Invalid record type)/u;
    for (const message of messages.filter((text) => !ownerOnly.test(text)))
      expect(translated(message)).toEqual({
        message,
        en: message,
        esTranslated: true,
        ptTranslated: true,
      });
  });

  it('translates the time validation messages an Owner edit can hit', () => {
    const source = read('packages/database/src/domains/time/time-entry-repository.ts');
    const body = source.slice(
      source.indexOf('function parseClockMinutes'),
      source.indexOf('export class TimeEntryRepository'),
    );
    const messages = serverMessages(body);
    for (const field of ['Start time', 'End time', 'Existing start time', 'Existing end time'])
      messages.push(`${field} must use strict HH:mm format`);
    expect(messages).toContain('Time intervals cannot overlap for the same worker and date');
    for (const message of messages.filter((text) => !text.includes('${')))
      expect(translated(message)).toEqual({
        message,
        en: message,
        esTranslated: true,
        ptTranslated: true,
      });
  });

  it('keeps each translation key equal to its English text', () => {
    for (const [key, [en, es, pt]] of Object.entries(timeOwnerControlsServerCopy)) {
      expect(en).toBe(key);
      expect(es.trim()).not.toBe('');
      expect(pt.trim()).not.toBe('');
    }
  });
});

describe('Owner time controls: copy', () => {
  it('formats dates like the entry page', () => {
    expect(timeOwnerControlsDate('en', '2026-12-04T12:00:00Z')).toBe('4 Dec 2026');
    expect(timeOwnerControlsDate('es', '2026-12-04T12:00:00Z')).toMatch(/^4 dic\.? 2026$/u);
    expect(timeOwnerControlsDate('pt', '2026-12-04T12:00:00Z')).toMatch(/^4 de dez\.? de 2026$/u);
  });

  it('tells "Edit hours" apart from "Create corrected draft" in every language', () => {
    expect(timeOwnerControlsText('en', 'editIntro')).toMatch(/Edit hours.*Create corrected draft/u);
    expect(timeOwnerControlsText('es', 'editIntro')).toMatch(
      /Editar horas.*Crear borrador corregido/u,
    );
    expect(timeOwnerControlsText('pt', 'editIntro')).toMatch(
      /Editar horas.*Criar rascunho corrigido/u,
    );
  });

  it('uses short reason placeholders and confirmation lines', () => {
    expect(timeOwnerControlsText('en', 'reasonPlaceholder')).toBe('At least 3 characters');
    expect(timeOwnerControlsText('es', 'reasonPlaceholder')).toBe('Mínimo 3 caracteres');
    expect(timeOwnerControlsText('pt', 'reasonPlaceholder')).toBe('Mínimo 3 caracteres');
    expect(timeOwnerControlsText('en', 'reopenedDone')).toBe('Reopened as draft.');
    expect(timeOwnerControlsText('en', 'revertedDone')).toBe('Billable again.');
    expect(timeOwnerControlsText('en', 'deletedNotice')).toBe('Hours deleted.');
  });
});

describe('Owner time controls: panel', () => {
  it('styles Delete as destructive and Reopen / Make billable again as secondary', () => {
    expect(component).toMatch(
      /class="secondary-button otc-danger"[\s\S]{0,200}data-owner-time-delete/u,
    );
    expect(component).toMatch(/class="secondary-button"[\s\S]{0,200}data-owner-time-reopen/u);
    expect(component).toMatch(/class="secondary-button"[\s\S]{0,200}data-external-invoice-revert/u);
    expect(component).toMatch(/\.otc-actions \.otc-danger \{[^}]*var\(--ja-danger/u);
    expect(component).not.toContain('destructive-button');
  });

  it('gives summaries and fields a 44px tap area and left-aligns actions', () => {
    expect(component).toMatch(/\.otc-block > summary \{[^}]*min-height: 2\.75rem;[^}]*padding:/u);
    expect(component).toMatch(/\.otc-block \{[^}]*padding: 0;/u);
    expect(component).toMatch(/\.otc-form textarea \{[^}]*min-height: 2\.75rem;/u);
    expect(component).toMatch(/\.otc-actions \{[^}]*justify-content: flex-start;/u);
    expect(component).toMatch(/\.otc-actions button \{\s*flex: 1 1 12rem;/u);
  });

  it('lets the translated validation show and marks invalid fields', () => {
    expect(component.match(/class="otc-form"\s+novalidate/gu)?.length).toBe(3);
    expect(component).toMatch(/aria-invalid=\{bad\('edit', 'reason'\)/u);
    expect(component).toMatch(/aria-describedby=\{bad\('edit', 'reason'\) \? messageId\('edit'\)/u);
    expect(component).toMatch(/aria-invalid=\{bad\('edit', 'hours'\)/u);
  });

  it('shows one notice when nothing is possible', () => {
    expect(component).toMatch(/\{#if nothingPossible\}[\s\S]*data-owner-time-unavailable/u);
  });

  it('labels non-canonical categories with the page translation, never the raw value', () => {
    expect(component).toContain("translateControlledValue(locale, 'timeCategory', category)");
    expect(component).toContain('{categoryText(record.category)}');
    expect(component).not.toContain('>{record.category}<');
  });

  it('confirms delete, reopen and undo after the page reloads', () => {
    expect(component).toContain('/app/time?lang=${encodeURIComponent(locale)}&deleted=1');
    expect(component).toContain("next.searchParams.set('status', 'reopened')");
    expect(component).toContain("done = 'revertedDone'");
    expect(component).toMatch(/\{#if !approved && reopenedFromUrl\}\s*<p[^>]*role="status"[^>]*>\{c\('reopenedDone'\)\}/u);
    expect(entryPage).toContain("$page.url.searchParams.get('status') === 'reopened'");
    expect(entryPage).toContain("approved={record.approval_state === 'approved'}");
    expect(timeSection).toMatch(
      /searchParams\.get\('deleted'\) === '1'[\s\S]{0,200}timeOwnerControlsText\(locale, 'deletedNotice'\)/u,
    );
  });

  it('makes invalid fields visibly red over the portal input styles', () => {
    expect(component).toMatch(
      /\.otc-form input\[aria-invalid='true'\],[^{]*:focus-visible \{[^}]*border-color: var\(--ja-danger[^}]*box-shadow:/u,
    );
  });

  it('clears a validation error as soon as the field is fixed', () => {
    expect(component).toMatch(
      /function fieldFixed\([^)]*\) \{[^}]*failed = false;[^}]*message = '';/u,
    );
    for (const form of ['revert_external', 'mark_external', 'edit', 'manage'])
      expect(component).toContain(`oninput={reasonFixed('${form}')}`);
    expect(component.match(/oninput=\{hoursFixed\}/gu)?.length).toBe(4);
  });

  it('announces routine record changes without a visible banner', () => {
    expect(component).toContain('class="visually-hidden" role="status" data-owner-time-status');
    expect(timeSection).toContain('class="visually-hidden" role="status" data-testid="time-hours-deleted"');
    const expenses = read('apps/portal/src/lib/portal/ExpenseOwnerControls.svelte');
    expect(expenses).toContain("class={showFollowUp ? 'eoc-done' : 'visually-hidden'}");
    const records = read('apps/portal/src/lib/portal/sections/ProjectRecordsTab.svelte');
    expect(records).toContain(`<span class="visually-hidden">{rc('editSheetSaved')}</span>`);
  });

  it('clears "Saved." once an edit field changes', () => {
    expect(component).toMatch(/oninput=\{editChanged\}/u);
    expect(component).toMatch(/function editChanged\(\) \{[^}]*message = ''/u);
  });
});
