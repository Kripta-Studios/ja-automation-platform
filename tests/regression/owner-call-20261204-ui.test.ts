import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { expenseCopy } from '../../apps/portal/src/lib/portal/sections/expense-copy';
import { timeWeekText } from '../../apps/portal/src/lib/portal/sections/time-week-copy';

const readSource = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8');

/** Teams call 2026-12-04, items 24 and 28 (owner screens). */
describe('owner call 2026-12-04 UI', () => {
  it('item 24: one clear "Extend the assignment to this day and save" label in en/es/pt', () => {
    const expected = {
      en: 'Extend the assignment to this day and save',
      es: 'Ampliar la asignación a este día y guardar',
      pt: 'Estender a atribuição a este dia e salvar',
    } as const;
    for (const [locale, label] of Object.entries(expected) as Array<
      [keyof typeof expected, string]
    >) {
      expect(expenseCopy(locale, 'ownerExtendSave')).toBe(label);
      expect(timeWeekText(locale, 'ownerExtendSave')).toBe(label);
      expect(
        expenseCopy(locale, 'ownerExtendTitle', { name: 'Izac', project: 'P1', day: 'Mon' }),
      ).toContain('Izac');
    }
  });

  it('item 24: the expense remedy is the primary action inside the error alert', () => {
    const source = readSource('apps/portal/src/lib/portal/sections/ExpenseSection.svelte');
    const start = source.indexOf('data-testid="expense-owner-extend"');
    const end = source.indexOf('{:else if formError}', start);
    expect(start).toBeGreaterThan(0);
    const block = source.slice(start, end);
    expect(block).toContain("c('ownerExtendHelp')");
    expect(block).toContain('onclick={extendAndSave}');
    // A plain button is the primary style; it must not be demoted to secondary.
    expect(block).not.toMatch(/class="[^"]*secondary/u);
    const time = readSource('apps/portal/src/lib/portal/sections/TimeSection.svelte');
    expect(time).toMatch(/class="primary"[\s\S]{0,120}onclick=\{extendAndSave\}/u);
  });

  it('item 28: the owner does not get the "weekdays without hours" check', () => {
    const source = readSource('apps/portal/src/lib/portal/sections/TimeOverview.svelte');
    expect(source).toContain(
      "const showMissing = $derived(String(data.user.role) !== 'owner_admin')",
    );
    expect(source).toContain("t('ovMissing', { n: missingAnomalies })");
    expect(source).not.toContain('overview.anomalies.missing}<a');
    expect(source).toMatch(/const missingDay = \(row: string, date: string\) =>\s+showMissing &&/u);
  });
});
