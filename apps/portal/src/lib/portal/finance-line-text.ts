/**
 * Words of "the calculation" (plan 08 10.1 / plan 12 4.17), shared by the Money breakdown,
 * the project page and the invoice lists so a line reads the same everywhere:
 * "Pay · Izac Andrade · 63 h x 30.00 EUR = 1,890.00 EUR".
 */
import { moneyText, type MoneyCopyKey } from './money-copy';
import { extraItemDisplayName } from './client-worker-terms-copy';
import type { FinanceLineData, FinanceLineGroupData } from './finance-engine-types';

type Money = (minor: unknown, currency?: string) => string;

const KIND_LABEL: Readonly<Record<string, MoneyCopyKey>> = {
  hours: 'kindRegular',
  overtime: 'kindOvertime',
  double_time: 'kindDoubleTime',
  travel: 'kindTravel',
  expense_recharge: 'kindExpense',
  company_expense: 'kindExpense',
  expense_refund: 'kindRefund',
  minimum_top_up: 'kindMinimum',
  milestone: 'kindMilestone',
  adjustment: 'kindAdjustment',
  credit_note: 'kindCreditNote',
  overhead: 'overheadLine',
  supplier_bill: 'kindExpense',
};

export function financePercent(locale: string, bps: string | null | undefined): string {
  return bps === null || bps === undefined
    ? '—'
    : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(
        Number(bps) / 10_000,
      );
}

export function financeHours(minutes: string | number): string {
  const value = Number(minutes);
  return value % 60 === 0
    ? String(value / 60)
    : `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

export function financeDate(locale: string, day: string | null | undefined): string {
  return day
    ? new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${day}T00:00:00Z`))
    : '';
}

export function financeLineText(locale: string, money: Money) {
  const t = (key: MoneyCopyKey, params: Record<string, string | number> = {}) =>
    moneyText(locale, key, params);

  function groupText(group: FinanceLineGroupData): string {
    const amount = money(group.amountMinor, group.currency);
    const name = group.workerName ?? '';
    // Open point 26: the amount typed as invoiced outside the system.
    if (group.side === 'income' && group.flags.includes('invoiced_outside'))
      return t('lineOutsideIncome', {
        name: name || '—',
        detail: [
          group.unit === 'minute' ? `${financeHours(group.quantity)} h` : t('kindExpense'),
          group.name,
        ]
          .filter(Boolean)
          .join(' · '),
        amount,
      });
    if (
      group.side === 'cost' &&
      ['hours', 'overtime', 'double_time', 'travel'].includes(group.kind) &&
      group.unitMinor
    )
      return t('linePay', {
        name,
        hours: financeHours(group.quantity),
        rate: money(group.unitMinor, group.currency),
        amount,
      });
    if (group.kind === 'pay_rounding' || group.kind === 'hours_rounding')
      return t('lineRounding', { time: financeHours(group.quantity), amount });
    if (group.kind === 'extra')
      return t('lineExtra', {
        item: group.extraKind
          ? extraItemDisplayName(locale, group.extraKind, group.name)
          : t('kindSafety'),
        name,
        qty: group.quantity,
        unit: money(group.unitMinor ?? '0', group.currency),
        amount,
      });
    if (group.kind === 'expense_refund')
      return t('lineRefund', { name, description: group.name ?? '', amount });
    const label = t(KIND_LABEL[group.kind] ?? 'kindAdjustment');
    if (group.unit === 'minute' && group.unitMinor)
      return t('lineExtra', {
        item: label,
        name,
        qty: `${financeHours(group.quantity)} h`,
        unit: money(group.unitMinor, group.currency),
        amount,
      });
    return [label, name || null, group.name, `= ${amount}`]
      .filter(Boolean)
      .join(' · ')
      .replace(' · =', ' =');
  }

  function rateNote(
    group: Pick<
      FinanceLineGroupData,
      'currency' | 'convertedCurrency' | 'convertedMinor' | 'rateSource' | 'rates'
    >,
  ): string {
    if (group.currency === group.convertedCurrency || group.convertedMinor === null) return '';
    const converted = money(group.convertedMinor, group.convertedCurrency);
    if (group.rateSource === 'confirmed') return t('rateConfirmed', { amount: converted });
    const first = group.rates[0];
    if (!first) return '';
    const last = group.rates.at(-1)!;
    return t('rateNote', {
      amount: converted,
      rate: group.rates.length > 1 ? `${first.rate} – ${last.rate}` : first.rate,
      date:
        group.rates.length > 1
          ? `${financeDate(locale, first.rateDate)} – ${financeDate(locale, last.rateDate)}`
          : financeDate(locale, first.rateDate),
    });
  }

  /** "Client only: no cost" on income extras without a worker side for the same person. */
  const clientOnly = (group: FinanceLineGroupData, all: readonly FinanceLineGroupData[]) =>
    group.side === 'income' &&
    group.kind === 'extra' &&
    !all.some(
      (other) =>
        other.side === 'cost' &&
        other.kind === 'extra' &&
        other.extraKind === group.extraKind &&
        other.workerId === group.workerId,
    );

  return { groupText, rateNote, clientOnly };
}

export function financeRecordHref(base: string, locale: string, line: FinanceLineData): string | null {
  return line.source.kind === 'time'
    ? `${base}/app/time/${encodeURIComponent(line.source.id)}?lang=${locale}`
    : line.source.kind === 'expense'
      ? `${base}/app/expenses/${encodeURIComponent(line.source.id)}?lang=${locale}`
      : line.invoiceId
        ? `${base}/app/billing/invoices/${encodeURIComponent(line.invoiceId)}?lang=${locale}#invoice-line-items`
        : line.source.kind==='extra' && line.workerId
          ? `${base}/app/projects/${encodeURIComponent(line.projectId)}?tab=team&lang=${locale}`
          : null;
}
