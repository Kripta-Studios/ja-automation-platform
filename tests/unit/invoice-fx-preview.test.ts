import { describe, expect, it } from 'vitest';
import {
  convertLineEditRates,
  convertMinor,
  convertTypedRate,
  inverseMinor,
  fxDate,
  normalizeRate,
  previewFxRows,
  rateText,
  rowsFromApplied,
  sourceFor,
  sumMinor,
} from '../../apps/portal/src/lib/portal/invoice-fx.ts';
import { invoiceFxFormat } from '../../apps/portal/src/lib/portal/invoice-fx-copy.ts';
import { invoiceLineEditText } from '../../apps/portal/src/lib/portal/invoice-line-edit-copy.ts';

/** New invoice "Invoice in another currency": the live preview matches fx-contract.md's worked example. */
describe('invoice FX live preview', () => {
  it('converts Regular Hours €45.00/h at the USD-peg rate 3.9902 to AED 179.56/h', () => {
    expect(convertMinor('4500', 'EUR', 'AED', '3.9902')).toBe('17956');
    expect(convertMinor('6750', 'EUR', 'AED', '3.9902')).toBe('26934');
    expect(convertMinor('4500', 'EUR', 'USD', '1.0865')).toBe('4889');
  });

  it('prices hourly rows from the converted rate (rate × hours = amount)', () => {
    const [row] = previewFxRows(
      [{ id: 'r', name: 'Regular Hours', hourly: true, minutes: 630, unitMinor: '4500', amountMinor: '47250' }],
      'EUR', 'AED', '3.9902',
    );
    expect(row).toMatchObject({ fromUnitMinor: '4500', toUnitMinor: '17956', fromAmountMinor: '47250', toAmountMinor: '188538' });
  });

  it('converts the amount of other rows and adds the subtotal', () => {
    const rows = previewFxRows(
      [
        { id: 'a', name: 'Per diem', hourly: false, minutes: 0, unitMinor: null, amountMinor: '10000' },
        { id: 'b', name: 'Hours', hourly: true, minutes: 60, unitMinor: '4500', amountMinor: '4500' },
      ],
      'EUR', 'AED', '4',
    );
    expect(rows.map((row) => row.toAmountMinor)).toEqual(['40000', '18000']);
    expect(rows[0]!.toUnitMinor).toBeNull();
    expect(sumMinor(rows.map((row) => row.toAmountMinor))).toBe('58000');
  });

  it('handles currencies without minor units and refuses bad input', () => {
    expect(convertMinor('4500', 'EUR', 'JPY', '160.5')).toBe('7223');
    expect(convertMinor('4500', 'EUR', 'EUR', '1')).toBeNull();
    expect(convertMinor('4500', 'EUR', 'XXX', '1')).toBeNull();
    expect(convertMinor('4500', 'EUR', 'AED', '0')).toBeNull();
  });

  it('reads typed rates and keeps the proposal source only for the same value', () => {
    expect(normalizeRate('3,99020')).toBe('3.9902');
    expect(normalizeRate(' 4 ')).toBe('4');
    expect(normalizeRate('0')).toBeNull();
    expect(normalizeRate('1.12345678901')).toBeNull();
    expect(normalizeRate('abc')).toBeNull();
    const proposal = { rate: '3.9902', source: 'ECB_USD_PEG' as const };
    expect(sourceFor('3,9902', proposal)).toBe('ECB_USD_PEG');
    expect(sourceFor('4.00', proposal)).toBe('manual');
    expect(sourceFor('4', null)).toBe('manual');
    expect(sourceFor('4', { rate: null, source: null })).toBe('manual');
  });

  it('formats the proposal line pieces (dd/mm/yyyy, decimal comma in es/pt)', () => {
    expect(fxDate('2026-12-07')).toBe('07/12/2026');
    expect(fxDate(null)).toBe('');
    expect(rateText('3.9902', 'en')).toBe('3.9902');
    expect(rateText('3.9902', 'es')).toBe('3,9902');
    expect(invoiceFxFormat('en', 'sourceEcb', { date: '07/12/2026' })).toBe('ECB, 07/12/2026');
    expect(invoiceFxFormat('pt', 'apply', { to: 'AED' })).toBe('Converter esta fatura para AED');
  });

  it('rebuilds project-currency rows from an applied conversion', () => {
    const rows = rowsFromApplied({
      functionalCurrency: 'EUR', documentCurrency: 'AED', rate: '3.9902', rateSource: 'ECB_USD_PEG', rateDate: '2026-12-07',
      stale: false, staleAcknowledged: false, proposal: null, functionalSubtotalMinor: '47250',
      lines: [{ sourceType: 'time', sourceId: 't1', description: 'Regular Hours', method: 'unit_price', fromUnitMinor: '4500', toUnitMinor: '17956', fromSubtotalMinor: '47250', toSubtotalMinor: '188538' }],
    });
    expect(previewFxRows(rows, 'EUR', 'AED', '4')[0]).toMatchObject({ toUnitMinor: '18000', toAmountMinor: '189000' });
  });

  it('previews applied unit-price lines from their quantity like the server (fx review item 6)', () => {
    const applied = {
      functionalCurrency: 'EUR', documentCurrency: 'AED', rate: '3.9902', rateSource: 'ECB_USD_PEG' as const, rateDate: '2026-12-07',
      stale: false, staleAcknowledged: false, proposal: null, functionalSubtotalMinor: '47250',
      lines: [
        { sourceType: 'time', sourceId: 't1', description: 'Regular Hours', method: 'unit_price' as const, fromUnitMinor: '4500', toUnitMinor: '17956', fromSubtotalMinor: '36000', toSubtotalMinor: '143648', quantityNumerator: 480, quantityDenominator: 60 },
        { sourceType: 'expense', sourceId: 'e1', description: 'Hotel', method: 'amount' as const, fromUnitMinor: '10001', toUnitMinor: '39906', fromSubtotalMinor: '10001', toSubtotalMinor: '39906', quantityNumerator: 1, quantityDenominator: 1 },
      ],
    };
    const rows = rowsFromApplied(applied);
    expect(rows[0]).toMatchObject({ hourly: true, priced: true, minutes: 480 });
    expect(rows[1]).toMatchObject({ hourly: false });
    // 8 h: 179.56 x 8 = AED 1,436.48 (converting EUR 360.00 directly would give 1,436.47).
    expect(previewFxRows(rows, 'EUR', 'AED', '3.9902').map((row) => row.toAmountMinor)).toEqual(['143648', '39906']);
  });

  it('converts a typed rate on Apply exactly as the preview shows it (coordinator item 1)', () => {
    // EUR 50.00/h typed on a row, 49.8 h; manual rate 4.1 -> AED 205.00/h.
    const [row] = previewFxRows(
      [{ id: 'r', name: 'Regular Hours', hourly: true, minutes: 2988, unitMinor: '5000', amountMinor: '249000' }],
      'EUR', 'AED', '4.1',
    );
    const fx = { currency: 'AED', rate: '4.1', source: 'manual' as const, rateDate: null };
    const applied = convertLineEditRates(
      [{ key: 'h|regular|hourly|4500', rateMinor: '5000', description: 'Commissioning' }, { key: 'k2', billedMinutes: 60 }],
      { functional: 'EUR', appliedRate: null, target: fx },
    );
    expect(applied).toMatchObject({ converted: 1, dropped: 0 });
    expect(applied.lines[0]).toEqual({ key: 'h|regular|hourly|4500', rateMinor: '20500', description: 'Commissioning', currency: 'AED' });
    expect(applied.lines[1]).toEqual({ key: 'k2', billedMinutes: 60 });
    expect(row!.toUnitMinor).toBe(applied.lines[0]!.rateMinor);
    // AED 205.00 x 49.8 h = AED 10,209.00 (what the server bills for that rate).
    expect(row!.toAmountMinor).toBe('1020900');
    // Change the rate, same currency: the AED rate stays; another currency: back to EUR, then on.
    expect(convertTypedRate('20500', 'AED', 'AED', 'EUR', '4.1', '4.2')).toBe('20500');
    expect(convertTypedRate('20500', 'AED', 'USD', 'EUR', '4.1', '1.0865')).toBe('5433');
    expect(inverseMinor('20500', 'AED', 'EUR', '4.1')).toBe('5000');
    // Back to the project currency: EUR 50.00 again, without a currency tag.
    expect(
      convertLineEditRates([{ rateMinor: '20500', currency: 'AED' }], { functional: 'EUR', appliedRate: '4.1', target: null }).lines,
    ).toEqual([{ rateMinor: '5000' }]);
    // Unknown applied rate: cannot convert back, so the rate is dropped (and counted).
    expect(
      convertLineEditRates([{ rateMinor: '20500', currency: 'AED', description: 'x' }], { functional: 'EUR', appliedRate: null, target: null }),
    ).toEqual({ lines: [{ description: 'x' }], converted: 0, dropped: 1 });
    // "Change rate" preview of an applied row with a typed AED rate keeps it (same currency).
    const rows = rowsFromApplied({
      functionalCurrency: 'EUR', documentCurrency: 'AED', rate: '4.1', rateSource: 'manual', rateDate: '2026-12-08',
      stale: false, staleAcknowledged: false, proposal: null, functionalSubtotalMinor: '249000',
      lines: [{ sourceType: 'time', sourceId: 't1', description: 'Regular Hours', method: 'unit_price', fromUnitMinor: '4500', toUnitMinor: '20500', fromSubtotalMinor: '224100', toSubtotalMinor: '1020900', quantityNumerator: 2988, quantityDenominator: 60, typedUnitMinor: '20500' }],
    });
    expect(previewFxRows(rows, 'EUR', 'AED', '4.2', '4.1')[0]).toMatchObject({ toUnitMinor: '20500', toAmountMinor: '1020900' });
    expect(previewFxRows(rows, 'EUR', 'USD', '1.0865', '4.1')[0]).toMatchObject({ toUnitMinor: '5433' });
  });

  it('has the precise rate notes in every language', () => {
    for (const locale of ['en', 'es', 'pt'] as const) {
      expect(invoiceFxFormat(locale, 'ratesConverted', { to: 'AED' })).toMatch(/AED/u);
      expect(invoiceFxFormat(locale, 'ratesCleared').length).toBeGreaterThan(20);
    }
    expect(invoiceFxFormat('en', 'ratesConverted', { to: 'AED' })).toBe(
      'The rates you typed were converted to AED. Your descriptions and hours stay as you edited them.',
    );
  });

  it('has the cleared-edits note in every language', () => {
    expect(invoiceLineEditText('en', 'currencyCleared')).toBe('Line changes were cleared because the currency changed.');
    expect(invoiceLineEditText('es', 'currencyCleared')).toMatch(/moneda/u);
    expect(invoiceLineEditText('pt', 'currencyCleared')).toMatch(/moeda/u);
  });
});
