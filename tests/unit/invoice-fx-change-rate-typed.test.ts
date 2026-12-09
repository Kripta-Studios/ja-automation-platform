import { describe, expect, it } from 'vitest';
import { previewFxRows, rowsFromApplied } from '../../apps/portal/src/lib/portal/invoice-fx';

describe('"Change rate" preview of a row with a typed rate (verify7)', () => {
  it('shows the typed rate on the project-currency side, so from and to describe the same price', () => {
    // EUR 50.00/h typed (project rate EUR 45.00/h), 8 h, converted at 4.1 -> AED 205.00/h.
    const rows = rowsFromApplied({
      functionalCurrency: 'EUR', documentCurrency: 'AED', rate: '4.1', rateSource: 'manual', rateDate: '2026-12-09',
      stale: false, staleAcknowledged: false, proposal: null, functionalSubtotalMinor: '40000',
      lines: [
        { sourceType: 'time', sourceId: 't1', description: 'Regular Hours', method: 'unit_price', fromUnitMinor: '4500', toUnitMinor: '20500', fromSubtotalMinor: '36000', toSubtotalMinor: '164000', quantityNumerator: 480, quantityDenominator: 60, typedUnitMinor: '20500' },
        { sourceType: 'time', sourceId: 't2', description: 'Travel', method: 'unit_price', fromUnitMinor: '4500', toUnitMinor: '18450', fromSubtotalMinor: '9000', toSubtotalMinor: '36900', quantityNumerator: 120, quantityDenominator: 60 },
      ],
    });
    expect(rows[0]).toMatchObject({ unitMinor: '5000', amountMinor: '40000' });
    expect(rows[1]).toMatchObject({ unitMinor: '4500', amountMinor: '9000' });
    const [typed, plain] = previewFxRows(rows, 'EUR', 'AED', '4.1', '4.1');
    expect(typed).toMatchObject({ fromUnitMinor: '5000', toUnitMinor: '20500', fromAmountMinor: '40000', toAmountMinor: '164000' });
    expect(plain).toMatchObject({ fromUnitMinor: '4500', toUnitMinor: '18450', toAmountMinor: '36900' });
  });
});
