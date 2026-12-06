import { expect, it } from 'vitest';
import {
  contributesToCashMetric,
  type CashMetric,
} from '../../apps/portal/src/lib/portal/cash-metric';

it('reconciles all five cash columns to their exact signed movement subsets', () => {
  const rows = [
    { basis: 'expected', amountMinor: '500' },
    { basis: 'expected', amountMinor: '-120' },
    { basis: 'actual', amountMinor: '100' },
    { basis: 'actual', amountMinor: '-35' },
    { basis: 'needs_confirmation', amountMinor: '-50' },
  ];
  const sum = (key: CashMetric) =>
    rows
      .filter((r) => contributesToCashMetric(r, key))
      .reduce((n, r) => n + BigInt(r.amountMinor), 0n);
  expect([
    sum('expectedInMinor'),
    sum('expectedOutMinor'),
    sum('expectedNetMinor'),
    sum('actualNetMinor'),
    sum('unconfirmedMinor'),
  ]).toEqual([500n, -120n, 380n, 65n, -50n]);
});
