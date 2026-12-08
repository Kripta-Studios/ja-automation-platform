import { describe, expect, it } from 'vitest';
import {
  CURRENCIES,
  convertExact,
  convertInverseExact,
  currencyMinorDigits,
  formatDecimal,
  isCurrency,
  money,
  multiplyDecimals,
  parseRate,
  roundDecimal,
} from '@ja/money';
import { invoiceFxNoticeText, renderInvoiceTemplate } from '../../packages/invoice-templates/src/index.ts';

/** Per-invoice currency (fx-contract.md): exact helpers and the printed notice. */
describe('per-invoice currency money helpers', () => {
  it('knows AED (2 decimals) at the end of the list and keeps JPY at 0 decimals', () => {
    expect(CURRENCIES.at(-1)).toBe('AED');
    expect(isCurrency('AED')).toBe(true);
    expect(currencyMinorDigits('AED')).toBe(2);
    expect(currencyMinorDigits('JPY')).toBe(0);
  });

  it('derives EUR->AED from the ECB USD leg and the USD peg, rounded to 4 decimals', () => {
    const exact = multiplyDecimals(parseRate('1.0865')!, parseRate('3.6725')!, 12);
    expect(formatDecimal(exact)).toBe('3.99017125');
    expect(formatDecimal(roundDecimal(exact, 4))).toBe('3.9902');
    expect(formatDecimal(roundDecimal(parseRate('1.23455')!, 4))).toBe('1.2346');
  });

  it('converts 45.00 EUR/h to AED 179.56/h and back exactly', () => {
    expect(convertExact(money('EUR', 4500n), '3.9902', 'AED').target.minorUnits).toBe(17956n);
    expect(convertExact(money('EUR', 4500n), '3.99017125', 'AED').target.minorUnits).toBe(17956n);
    expect(convertExact(money('EUR', 6750n), '3.9902', 'AED').target.minorUnits).toBe(26934n);
    // 10.5 h at AED 179.56 = AED 1,885.38 -> EUR 472.50.
    expect(convertInverseExact(money('AED', 188538n), '3.9902', 'EUR').minorUnits).toBe(47250n);
    expect(convertExact(money('EUR', 4500n), '1.0865', 'USD').target.minorUnits).toBe(4889n);
  });

  it('rounds the inverse conversion half away from zero, also for credits', () => {
    // 1.00 USD at 1 EUR = 2 USD -> 0.50 EUR; 0.01 USD -> 0.005 -> 0.01 EUR (half away).
    expect(convertInverseExact(money('USD', 100n), '2', 'EUR').minorUnits).toBe(50n);
    expect(convertInverseExact(money('USD', 1n), '2', 'EUR').minorUnits).toBe(1n);
    expect(convertInverseExact(money('USD', -1n), '2', 'EUR').minorUnits).toBe(-1n);
    expect(convertInverseExact(money('JPY', 1514n), '151.37', 'USD').minorUnits).toBe(1000n);
    expect(() => convertInverseExact(money('EUR', 1n), '1', 'EUR')).toThrow();
  });
});

describe('the converted invoice notice under the totals', () => {
  const base = {
    documentTotalsVersion: 2,
    locale: 'en',
    calculation: { currency: 'AED', subtotalMinor: '188538', taxMinor: '0', totalMinor: '188538' },
    lines: [],
  };
  const fx = (rateSource: string, extra: Record<string, unknown> = {}) => ({
    version: 1,
    functionalCurrency: 'EUR',
    documentCurrency: rateSource === 'ECB' ? 'USD' : 'AED',
    rate: rateSource === 'ECB' ? '1.0865' : rateSource === 'manual' ? '4' : '3.9902',
    rateSource,
    rateDate: rateSource === 'manual' ? '2026-12-08' : '2026-12-07',
    proposal: rateSource === 'ECB_USD_PEG' ? { peg: { pair: 'USD/AED', rate: '3.6725' } } : null,
    ...extra,
  });

  it('prints the ECB, peg and manual wording in en / es / pt', () => {
    expect(invoiceFxNoticeText({ ...base, fx: fx('ECB') }, 'en')).toBe(
      'Rates converted from EUR at 1 EUR = 1.0865 USD, ECB 07/12/2026.',
    );
    expect(invoiceFxNoticeText({ ...base, fx: fx('ECB_USD_PEG') }, 'en')).toBe(
      'Rates converted from EUR at 1 EUR = 3.9902 AED (ECB 07/12/2026, derived via the USD peg 3.6725).',
    );
    expect(invoiceFxNoticeText({ ...base, fx: fx('ECB_USD_PEG') }, 'es')).toBe(
      'Tarifas convertidas de EUR a 1 EUR = 3,9902 AED (BCE 07/12/2026, derivado de la paridad USD 3,6725).',
    );
    expect(invoiceFxNoticeText({ ...base, fx: fx('ECB_USD_PEG') }, 'pt')).toBe(
      'Tarifas convertidas de EUR a 1 EUR = 3,9902 AED (BCE 07/12/2026, derivada da paridade USD 3,6725).',
    );
    expect(invoiceFxNoticeText({ ...base, fx: fx('manual') }, 'en')).toBe(
      'Rates converted from EUR at 1 EUR = 4 AED (agreed rate, 08/12/2026).',
    );
  });

  it('renders the notice only on converted invoices; others are byte-identical', () => {
    const plain = renderInvoiceTemplate(base);
    expect(plain.totalsBody).not.toContain('data-invoice-fx-notice');
    expect(invoiceFxNoticeText(base, 'en')).toBe('');
    const converted = renderInvoiceTemplate({ ...base, fx: fx('ECB_USD_PEG') });
    expect(converted.totalsBody).toContain('data-invoice-fx-notice="true"');
    expect(converted.totalsBody).toContain('derived via the USD peg 3.6725');
    const withoutNotice = converted.totalsBody.replace(/\n {4}<div class="fx-notice[^]*?<\/div>/u, '');
    expect(withoutNotice).toBe(plain.totalsBody);
    expect(converted.body.replace(/\n {4}<div class="fx-notice[^]*?<\/div>/u, '')).toBe(plain.body);
  });
});

describe('PO cap and budgets read the functional subtotal', () => {
  it('sums EUR invoices as stored and AED invoices at their recorded EUR value', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const { invoiceFunctionalSubtotalSql, invoiceFunctionalCurrency } = await import('@ja/database');
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE invoice(id TEXT, currency TEXT, subtotal_minor INTEGER, snapshot_json TEXT)');
    const insert = db.prepare('INSERT INTO invoice VALUES(?,?,?,?)');
    insert.run('eur', 'EUR', 100000, '{"purchaseNo":"PO"}');
    insert.run('legacy', 'EUR', 5000, null);
    insert.run('aed', 'AED', 188538, JSON.stringify({ fx: { version: 1, functionalCurrency: 'EUR', documentCurrency: 'AED', rate: '3.9902', functionalSubtotalMinor: '47250' } }));
    const total = db.prepare(`SELECT CAST(SUM(${invoiceFunctionalSubtotalSql('i')}) AS TEXT) total FROM invoice i`).get() as { total: string };
    expect(total.total).toBe('152250');
    const rows = db.prepare('SELECT currency,snapshot_json FROM invoice ORDER BY id').all() as Array<{ currency: string; snapshot_json: string | null }>;
    expect(rows.map((row) => invoiceFunctionalCurrency(row))).toEqual(['EUR', 'EUR', 'EUR']);
    db.close();
  });
});
