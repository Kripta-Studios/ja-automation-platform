import { describe, expect, it } from 'vitest';
import { workerExtraLine } from '../../apps/portal/src/lib/portal/client-worker-terms-copy.ts';
import { payExtraText } from '../../apps/portal/src/lib/portal/assignment-extras-copy.ts';

/** Owner decision 2026-12-05: a hotel item counted by quantity is counted in nights. */
describe('hotel nights wording', () => {
  const hotel = { kind: 'hotel', counted: 'quantity' as const, units: 5, unit: '80.00 USD', total: '400.00 USD' };

  it("words the worker's own hotel line in nights at his own unit", () => {
    expect(workerExtraLine('en', hotel)).toMatch(/^Hotel.* · 5 nights x 80\.00 USD = 400\.00 USD$/u);
    expect(workerExtraLine('es', hotel)).toContain('5 noches x 80.00 USD');
    expect(workerExtraLine('pt', hotel)).toContain('5 noites x 80.00 USD');
    expect(workerExtraLine('en', { ...hotel, units: 1, total: '80.00 USD' })).toContain('1 night x 80.00 USD');
  });

  it('keeps other quantity items unchanged', () => {
    expect(workerExtraLine('en', { ...hotel, kind: 'meals' })).not.toMatch(/night/u);
  });

  it('pay extras rows say nights for a hotel', () => {
    expect(payExtraText('en', { kind: 'allowance', itemKind: 'hotel', basis: 'quantity', units: 5 })).toMatch(
      /^Hotel.* · 5 nights$/u,
    );
    expect(payExtraText('es', { kind: 'allowance', itemKind: 'hotel', basis: 'quantity', units: 1 })).toMatch(
      / · 1 noche$/u,
    );
  });
});
