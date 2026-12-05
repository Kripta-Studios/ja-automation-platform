import { describe, expect, it } from 'vitest';
import { ownExtraLine } from '../../apps/portal/src/lib/portal/assignment-extras-copy.ts';
import { minorWithCurrency } from '../../apps/portal/src/lib/portal/client-worker-terms-copy.ts';
import { paymentMoney } from '../../apps/portal/src/lib/portal/payment-money.ts';

/**
 * The worker extras line (My Pay, statement) and the owner's "The worker sees:" preview format
 * amounts with the portal money formatter of the language: en "40.00", es and pt "40,00".
 */
describe('worker extras line number format per locale', () => {
  const row = {
    kind: 'per_diem',
    itemKind: 'per_diem',
    basis: 'day',
    units: 3,
    unitMinor: '4000',
    amountMinor: '12000',
    payCurrency: 'USD',
  };

  it('formats the unit and the total per language', () => {
    expect(ownExtraLine('en', row)).toBe('Per diem · 3 days x 40.00 USD = 120.00 USD');
    expect(ownExtraLine('es', row)).toBe('Viáticos · 3 días x 40,00 USD = 120,00 USD');
    expect(ownExtraLine('pt', row)).toBe('Diária · 3 dias x 40,00 USD = 120,00 USD');
  });

  it('uses the same separators as the portal money formatter, exact minor units', () => {
    for (const [locale, tag] of [
      ['en', 'en-US'],
      ['es', 'es-ES'],
      ['pt', 'pt-BR'],
    ] as const)
      for (const [minor, currency] of [
        ['123456789', 'EUR'],
        ['900719925474099312', 'USD'],
        ['1500', 'JPY'],
      ] as const) {
        const text = minorWithCurrency(minor, currency, locale);
        expect(text.endsWith(` ${currency}`)).toBe(true);
        const number = text.slice(0, -currency.length - 1);
        expect(paymentMoney(minor, currency, tag)).toContain(number);
      }
    expect(minorWithCurrency(123456789n, 'EUR', 'en')).toBe('1,234,567.89 EUR');
    expect(minorWithCurrency(123456789n, 'EUR', 'pt')).toBe('1.234.567,89 EUR');
    expect(minorWithCurrency(1500n, 'JPY', 'en')).toBe('1,500 JPY');
  });
});
