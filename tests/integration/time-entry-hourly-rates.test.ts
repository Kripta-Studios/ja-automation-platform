import { expect, it } from 'vitest';
import { totalsJson, totalsOf } from '@ja/database';
import {
  createFinanceEngineFixture,
  closeFinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

it('prices a single approved time entry consistently before and after issue', () => {
  const f = createFinanceEngineFixture();
  try {
    f.setup({});
    const day = '2026-11-09';
    const id = f.time(day, 60),
      other = f.time('2026-11-10', 60);
    const original = f.v3.timeEntryHourlyRates(f.finance, id);
    expect(original).toMatchObject({
      client: { rateMinor: '5000', overrideMinor: null, editable: true },
      worker: { rateMinor: '3000', editable: true },
    });
    expect(() => f.v3.timeEntryHourlyRates(f.worker, id)).toThrow();
    const update = (
      expectedVersion: number,
      clientRateMinor: string | null,
      workerRateMinor?: string | null,
    ) =>
      f.v3.setTimeEntryHourlyRates(f.finance, id, {
        expectedVersion,
        clientRateMinor,
        workerRateMinor,
      });
    const zero = update(original.version, '0', '0');
    expect(zero).toMatchObject({ client: { rateMinor: '0' }, worker: { rateMinor: '0' } });
    expect(() => update(original.version, '1')).toThrow(/changed/i);
    const reset = update(zero.version, null, null);
    expect(reset.client.rateMinor).toBe('5000');
    const changed = update(reset.version, '12000', '4400');
    expect(f.v3.timeEntryHourlyRates(f.finance, other)).toMatchObject({
      client: { rateMinor: '5000' },
      worker: { rateMinor: '3000' },
    });
    const totals = () =>
      totalsJson(
        totalsOf(f.engine().projectEconomics(f.project.id, day, day, f.finance).lines, 'EUR'),
      );
    expect(totals()).toMatchObject({ incomeMinor: '12000', costMinor: '4400' });
    const invoice = f.issue(day, day);
    expect(f.sqlite.prepare('SELECT subtotal_minor FROM invoice WHERE id=?').get(invoice)).toEqual({
      subtotal_minor: 12000,
    });
    expect(totals()).toMatchObject({ incomeMinor: '12000', costMinor: '4400' });
    expect(f.v3.timeEntryHourlyRates(f.finance, id).client.block).toBe('invoice_locked');
    expect(() => update(changed.version, '300')).toThrow();
  } finally {
    closeFinanceEngineFixture(f);
  }
});
