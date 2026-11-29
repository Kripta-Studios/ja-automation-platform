import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { intervalLabel } from '../../apps/portal/src/lib/portal/interval-copy';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

// FIN-11 / triage item 42: billing streams use the same interval words as the
// client page, project billing and the settlement.
describe('billing stream interval words', () => {
  it('no stream form keeps the old "Every 14 days / Semi-monthly" options', () => {
    for (const path of [
      'apps/portal/src/lib/portal/sections/BillingSection.svelte',
      'apps/portal/src/lib/portal/sections/ProjectBillingSetup.svelte',
    ]) {
      const source = read(path);
      expect(source, path).not.toContain("('Every 14 days')");
      expect(source, path).not.toContain("('Semi-monthly')");
    }
    expect(read('apps/portal/src/routes/app/projects/[id]/+page.svelte')).toContain(
      "intervalLabel(locale, String(rule.cadence_type ?? ''))",
    );
  });

  it('the shared helper gives the new words in every locale', () => {
    expect(intervalLabel('en', 'every_14_days')).toBe('Every 2 weeks');
    expect(intervalLabel('es', 'semi_monthly')).toBe('Dos veces al mes (1–15 y 16–fin)');
    expect(intervalLabel('pt', 'every_14_days')).toBe('A cada 2 semanas');
  });
});
