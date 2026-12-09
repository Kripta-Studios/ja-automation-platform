import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ownPayPeriodStatus } from '../../apps/portal/src/lib/server/worker-pay-visibility';
import { paySummaryText } from '../../apps/portal/src/lib/portal/pay-summary-copy';
import { portalText } from '../../apps/portal/src/lib/portal-i18n';

const source = readFileSync(
  resolve(process.cwd(), 'apps/portal/src/lib/PortalShell.svelte'),
  'utf8',
).replace(/\r\n/gu, '\n'); // the shell is checked in with CRLF endings
const payStart = source.indexOf("{:else if data.section === 'pay'}");
const payBranch = source.slice(
  payStart,
  source.indexOf("{:else if data.section === 'projects'", payStart),
);
const hiddenStart = payBranch.indexOf(
  '{#if data.compensationHidden}\n          <section class="record-list full pay-periods"',
);
const hiddenEnd = payBranch.indexOf('<details class="pay-more">', hiddenStart);
const hiddenBranch = payBranch.slice(hiddenStart, hiddenEnd);
const timeCopy = readFileSync(
  resolve(process.cwd(), 'apps/portal/src/lib/portal/sections/time-week-copy.ts'),
  'utf8',
);

/**
 * Review 2026-11-29 items 24, 29, 35, 36: people who do not see pay amounts get a
 * short My Pay (summary, when they are paid, My hours, My refunds, one download)
 * without compensation wording or the missing-rule alert meant for the owner.
 */
describe('My Pay without pay amounts', () => {
  it('shows only the summary, pay status per period, My hours, My refunds and one download', () => {
    expect(hiddenStart).toBeGreaterThan(0);
    expect(hiddenEnd).toBeGreaterThan(hiddenStart);
    expect(hiddenBranch).toContain('data.payPeriods');
    expect(hiddenBranch).toContain('{@render payActivityTable()}');
    expect(hiddenBranch).toContain('{@render payRefundTable()}');
    expect(hiddenBranch).toContain('{@render payStatementExport()}');
    for (const forbidden of [
      'missingCompensationRuleProblem',
      'Compensation statement',
      'APPROVED COMPENSATION',
      'Daily guarantee coverage',
      'Payment still outstanding',
      'Settlement status',
    ])
      expect(hiddenBranch).not.toContain(forbidden);
    expect(payBranch).toContain("paySummaryText(locale, 'download')");
    expect(payBranch).toContain("paySummaryText(locale, 'myHours')");
    expect(payBranch).toContain("paySummaryText(locale, 'myRefunds')");
  });

  it('keeps the settlement table (compensation wording, raw states) off the short view', () => {
    const settlements = payBranch.indexOf('<section class="record-list full pay-settlements">');
    expect(settlements).toBeGreaterThan(0);
    const guard = payBranch.lastIndexOf('{#if !data.compensationHidden}', settlements);
    expect(guard).toBeGreaterThan(
      payBranch.lastIndexOf('{#snippet payActivityTable()}', settlements),
    );
  });

  it('has the new copy in EN, ES and PT without compensation wording', () => {
    for (const locale of ['en', 'es', 'pt'] as const)
      for (const key of [
        'myHours',
        'myRefunds',
        'download',
        'downloadHint',
        'statementTitle',
        'payStatusTitle',
        'payStatusHint',
        'payStatusNone',
      ] as const) {
        const text = paySummaryText(locale, key);
        expect(text).not.toMatch(/compensa|remunera/iu);
        if (locale !== 'en') expect(text).not.toBe(paySummaryText('en', key));
      }
    expect(paySummaryText('es', 'download')).toBe('Descargar horas y reembolsos');
    expect(paySummaryText('pt', 'payStatusPaid', { date: '28 nov' })).toBe('Pago em 28 nov');
  });

  it('uses "pide al propietario" and "Extracto" in Spanish (item 36)', () => {
    expect(timeCopy).not.toMatch(/pide a \{who\}|peça a \{who\}/u);
    expect(timeCopy).toContain("whoOwner: 'al propietario'");
    expect(timeCopy).toContain("whoOwner: 'ao proprietário'");
    expect(portalText('es', 'Worker statement')).toBe('Extracto del trabajador');
    expect(portalText('es', 'Compensation statement')).toBe('Extracto de compensación');
  });

  it('keeps a real tap target for "Use this period" and no empty statement note', () => {
    expect(source).toMatch(/\.pay-interval-line a \{[^}]*min-height: 2\.5rem/u);
    expect(hiddenBranch).not.toContain('statement-note');
  });
});

describe('pay status per period (item 29)', () => {
  const base = { currency: 'USD', state: 'settled' } as const;
  it('groups the projects of a period and says paid, partly paid, scheduled or reviewed', () => {
    const periods = ownPayPeriodStatus([
      {
        ...base,
        id: 'a',
        periodStart: '2026-11-16',
        periodEnd: '2026-11-22',
        paymentState: 'paid',
        actualPaymentOn: '2026-11-27',
      },
      {
        ...base,
        id: 'b',
        periodStart: '2026-11-16',
        periodEnd: '2026-11-22',
        paymentState: 'paid',
        actualPaymentOn: '2026-11-28',
      },
      {
        ...base,
        id: 'c',
        periodStart: '2026-11-09',
        periodEnd: '2026-11-15',
        paymentState: 'scheduled',
        expectedPaymentOn: '2026-12-01',
      },
      {
        ...base,
        id: 'd',
        periodStart: '2026-11-02',
        periodEnd: '2026-11-08',
        paymentState: 'paid',
        actualPaymentOn: '2026-11-10',
      },
      {
        ...base,
        id: 'e',
        periodStart: '2026-11-02',
        periodEnd: '2026-11-08',
        paymentState: 'reviewed',
      },
      {
        ...base,
        id: 'f',
        periodStart: '2026-10-26',
        periodEnd: '2026-11-01',
        paymentState: 'reviewed',
      },
      {
        ...base,
        id: 'g',
        periodStart: '2026-10-19',
        periodEnd: '2026-10-25',
        paymentState: 'paid',
        state: 'approved',
      },
    ]);
    expect(periods).toEqual([
      { periodStart: '2026-11-16', periodEnd: '2026-11-22', status: 'paid', date: '2026-11-28' },
      {
        periodStart: '2026-11-09',
        periodEnd: '2026-11-15',
        status: 'scheduled',
        date: '2026-12-01',
      },
      {
        periodStart: '2026-11-02',
        periodEnd: '2026-11-08',
        status: 'partly_paid',
        date: '2026-11-10',
      },
      { periodStart: '2026-10-26', periodEnd: '2026-11-01', status: 'reviewed', date: null },
    ]);
    expect(JSON.stringify(periods)).not.toMatch(/Minor/u);
  });
});
