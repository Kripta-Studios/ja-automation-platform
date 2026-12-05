import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { money } from '../../apps/portal/src/lib/portal/portal-format.js';
import { paymentMoney } from '../../apps/portal/src/lib/portal/payment-money.js';

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('exact minor-unit display', () => {
  it('formats values beyond Number.MAX_SAFE_INTEGER and negatives without rounding', () => {
    expect(paymentMoney('900719925474099301', 'EUR')).toBe('€9,007,199,254,740,993.01');
    expect(paymentMoney('-900719925474099301', 'EUR')).toBe('-€9,007,199,254,740,993.01');
    expect(paymentMoney('900719925474099301', 'EUR', 'de-DE')).toBe('9.007.199.254.740.993,01 €');
    expect(money('900719925474099301', 'USD')).toBe('$9,007,199,254,740,993.01');
  });

  it.each([
    ['en-US', '€9,007,199,254,740,993.01'],
    ['es-ES', '9.007.199.254.740.993,01 €'],
    ['pt-BR', '€ 9.007.199.254.740.993,01'],
  ])('formats exact payment amounts in %s', (locale, expected) => {
    expect(paymentMoney('900719925474099301', 'EUR', locale)).toBe(expected);
    expect(paymentMoney('-900719925474099301', 'EUR', locale)).toBe(`-${expected}`);
  });

  it('routes every reviewed standalone money surface through the shared formatter', () => {
    const portalFormat = read('apps/portal/src/lib/portal/portal-format.ts');
    const paymentFormat = read('apps/portal/src/lib/portal/payment-money.ts');
    expect(portalFormat).toContain("import { paymentMoney } from './payment-money';");
    expect(portalFormat).not.toContain('Number(minor');
    expect(paymentFormat).toContain('BigInt(raw)');
    expect(paymentFormat).not.toContain('Number(');

    const formatters = {
      'apps/portal/src/routes/app/expenses/[id]/+page.svelte':
        /import\s*\{[^}]*\bmoney\s+as\s+formatMoney\b[^}]*\}\s*from\s*'\$lib\/portal\/portal-format'/u,
      'apps/portal/src/routes/app/billing/invoices/[id]/+page.svelte':
        /import\s*\{[^}]*\bpaymentMoney\b[^}]*\}\s*from\s*'\$lib\/portal\/payment-money'/u,
      'apps/portal/src/routes/app/reports/period/[id]/+page.svelte':
        /import\s*\{[^}]*\bmoney\s+as\s+formatMoney\b[^}]*\}\s*from\s*'\$lib\/portal\/portal-format'/u,
    };
    for (const [path, formatter] of Object.entries(formatters)) {
      const source = read(path);
      expect(source, `${path} must use the shared exact-money formatter`).toMatch(formatter);
      expect(source).not.toMatch(/(?:formatMoney|paymentMoney)\(\s*Number\(/u);
      expect(source, `${path} must not convert minor units through Number`).not.toContain(
        'format(Number(minor',
      );
    }
  });
});
