import { describe, expect, it } from 'vitest';
import {
  convertMinor,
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

  it('has the cleared-edits note in every language', () => {
    expect(invoiceLineEditText('en', 'currencyCleared')).toBe('Line changes were cleared because the currency changed.');
    expect(invoiceLineEditText('es', 'currencyCleared')).toMatch(/moneda/u);
    expect(invoiceLineEditText('pt', 'currencyCleared')).toMatch(/moeda/u);
  });
});
