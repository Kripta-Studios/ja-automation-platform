import { describe, expect, it } from 'vitest';
import { parseReadySelection } from '../../apps/portal/src/lib/portal/ready-selection';
import { readyInvoiceHref } from '../../apps/portal/src/lib/portal/ready-detail';

const item = (id: string, day: string, amount: string, rules: string[], type = 'time') => ({
  id,
  type,
  day,
  version: 3,
  amount,
  eligibleRuleIds: rules,
});

describe('Ready to invoice handoff', () => {
  const first = item('time-first', '2026-03-01', '35000', ['earlier', 'common']);
  const third = item('expense-third', '2026-03-03', '45000', ['common'], 'expense');

  it('passes checked source identities, a shared stream, currency and dates', () => {
    const href = readyInvoiceHref('/portal', 'pt', 'project-1', 'EUR', [third, first]);
    const url = new URL(href, 'https://localhost');
    expect(url.pathname).toBe('/portal/app/billing');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      project: 'project-1',
      mode: 'selected-sources',
      billingRuleId: 'common',
      currency: 'EUR',
      lang: 'pt',
      periodStart: first.day,
      periodEnd: third.day,
    });
    expect(parseReadySelection(url.hash)).toEqual([
      { type: 'expense', id: third.id, version: 3, amountMinor: '45000' },
      { type: 'time', id: first.id, version: 3, amountMinor: '35000' },
    ]);
  });

  it.each(['milestone', 'minimum_top_up'])('passes the reviewed %s as its own invoice source', type => {
    const row = { ...first, type };
    const url = new URL(readyInvoiceHref('', 'en', 'project-1', 'EUR', [row]), 'https://localhost');
    expect(parseReadySelection(url.hash)).toEqual([
      { type, id: row.id, version: row.version, amountMinor: row.amount },
    ]);
  });

  it('stays on the breakdown for empty, unsupported, or incompatible selections', () => {
    for (const rows of [
      [],
      [first, { ...third, eligibleRuleIds: ['other'] }],
      [{ ...first, type: 'unknown_source' }],
      [{ ...first, version: null }],
    ]) {
      expect(readyInvoiceHref('', 'en', 'project-1', 'EUR', rows)).toBe('');
    }
  });
});
