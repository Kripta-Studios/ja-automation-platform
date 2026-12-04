/**
 * Subcontractor settlement CSV (owner and finance review 2026-11-29).
 *
 * - One "Total" row per currency for the settlement itself (what the PDF prints as the
 *   settlement total), then the labelled expense totals (to deduct, deducted, still to
 *   recover, invoiced to the supplier).
 * - Every header in the page language; decimals with the locale's decimal mark (ES/PT use a
 *   comma and `;` between cells).
 * - The period is named by all its calendar weeks ("2026-W46–W47" for every 2 weeks).
 */
import type { PortalLocale } from '$lib/portal-i18n';
import { decimalHoursFromMinutes } from '$lib/portal/minute-hours';
import { minorToInputText } from '$lib/portal/payment-money';
import { translateControlledValue } from '$lib/i18n/controlled-values';
import { intervalCopy } from '$lib/portal/interval-copy';
import {
  supplierExpenseStatusLabel,
  supplierExpenseText,
  type SupplierExpenseCopyKey,
} from '$lib/portal/supplier-expense-copy';
import { settlementText } from '../../routes/app/finance/subcontractors/copy';
import { localizedCsv } from './localized-csv';
import {
  settlementWeek,
  type SettlementPeriod,
  type settlementDetail,
} from './subcontractor-settlement';

type Detail = NonNullable<ReturnType<typeof settlementDetail>>;

/** The calendar weeks of the period: first and last ISO week (equal for a weekly period). */
export function settlementPeriodWeeks(period: Pick<SettlementPeriod, 'start' | 'end'>) {
  const first = settlementWeek(period.start);
  const last = settlementWeek(period.end);
  return { first, last, single: first.week === last.week && first.year === last.year };
}

/** "2026-W46" (weekly) or "2026-W46–W47" / "2026-W52–2027-W01" (longer periods). */
export function settlementPeriodCode(period: Pick<SettlementPeriod, 'start' | 'end'>): string {
  const { first, last, single } = settlementPeriodWeeks(period);
  const pad = (week: number) => String(week).padStart(2, '0');
  if (single) return `${first.year}-W${pad(first.week)}`;
  return first.year === last.year
    ? `${first.year}-W${pad(first.week)}–W${pad(last.week)}`
    : `${first.year}-W${pad(first.week)}–${last.year}-W${pad(last.week)}`;
}

/** File name part: "2026-CW46" or "2026-CW46-47" (ASCII only). */
export function settlementPeriodFilePart(period: Pick<SettlementPeriod, 'start' | 'end'>): string {
  const { first, last, single } = settlementPeriodWeeks(period);
  const pad = (week: number) => String(week).padStart(2, '0');
  if (single) return `${first.year}-CW${pad(first.week)}`;
  return first.year === last.year
    ? `${first.year}-CW${pad(first.week)}-${pad(last.week)}`
    : `${first.year}-CW${pad(first.week)}-${last.year}-CW${pad(last.week)}`;
}

/** Week number(s) for the "CW{week}" label: "46" or "46–47". */
export function settlementPeriodWeekLabel(period: Pick<SettlementPeriod, 'start' | 'end'>): string {
  const { first, last, single } = settlementPeriodWeeks(period);
  return single ? String(first.week) : `${first.week}–${last.week}`;
}

export function settlementCsv(
  detail: Detail,
  period: SettlementPeriod,
  locale: PortalLocale,
): string {
  const t = (
    key: Parameters<typeof settlementText>[1],
    params: Record<string, string | number> = {},
  ) => settlementText(locale, key, params);
  const se = (key: SupplierExpenseCopyKey, params: Record<string, string | number> = {}) =>
    supplierExpenseText(locale, key, params);
  const category = (value: string) => translateControlledValue(locale, 'expenseCategory', value);
  const basis = (value: string | null | undefined) =>
    value === 'hourly' ? t('perHour') : value === 'daily' ? t('perDay') : (value ?? '');
  const status = t(detail.status as 'draft' | 'approved' | 'paid');
  const code = settlementPeriodCode(period);
  const header = [
    se('colKind'),
    period.interval === 'weekly' ? t('week') : intervalCopy(locale, 'periodLabel'),
    t('supplier'),
    t('person'),
    t('day'),
    t('project'),
    t('hoursCol'),
    t('currency'),
    t('rate'),
    `${t('rate')} (${t('perHour')} / ${t('perDay')})`,
    t('amount'),
    t('status'),
    se('colWhat'),
    se('colPays'),
    se('colExpenseStatus'),
  ];
  type Line = {
    kind: string;
    worker?: string;
    date?: string;
    project?: string;
    hours?: string;
    currency: string;
    rate?: string;
    basis?: string;
    amount: string;
    what?: string;
    pays?: string;
    expenseStatus?: string;
  };
  const line = (row: Line): unknown[] => [
    row.kind,
    code,
    detail.payee.name,
    row.worker ?? '',
    row.date ?? '',
    row.project ?? '',
    row.hours ?? '',
    row.currency,
    row.rate ?? '',
    row.basis ?? '',
    row.amount,
    status,
    row.what ?? '',
    row.pays ?? '',
    row.expenseStatus ?? '',
  ];
  const rows: unknown[][] = [header];
  for (const entry of detail.entries)
    rows.push(
      line({
        kind: se('kindHours'),
        worker: entry.workerName,
        date: entry.workDate,
        project: `${entry.projectNumber} ${entry.projectName}`,
        hours: decimalHoursFromMinutes(entry.minutes),
        currency: entry.currency,
        rate: entry.rateMinor === null ? '' : minorToInputText(entry.rateMinor, entry.currency),
        basis: basis(entry.rateBasis),
        amount:
          entry.amountMinor === null ? '' : minorToInputText(entry.amountMinor, entry.currency),
      }),
    );
  // Pay rounding ("Also round up the hours you pay"): one line per pay line, part of the total.
  for (const rounding of detail.rounding)
    rows.push(
      line({
        kind: t('roundingUp', {
          real: decimalHoursFromMinutes(rounding.minutes),
          paid: rounding.paidMinutes / 60,
        }),
        worker: detail.workers.find((worker) => worker.id === rounding.workerId)?.name ?? '',
        project:
          detail.entries.find((entry) => entry.projectId === rounding.projectId)?.projectNumber ??
          '',
        hours: decimalHoursFromMinutes(rounding.roundingMinutes),
        currency: rounding.currency,
        rate: minorToInputText(rounding.rateMinor, rounding.currency),
        basis: t('perHour'),
        amount: minorToInputText(rounding.amountMinor, rounding.currency),
      }),
    );
  // The settlement total per currency: the same figure as the PDF total.
  for (const total of detail.totals)
    rows.push(
      line({
        kind: se('kindTotal'),
        currency: total.currency,
        amount: minorToInputText(total.minor, total.currency),
        what: t('totalFor', { currency: total.currency }),
      }),
    );
  const expenses = detail.expenses;
  // D4: the technicians' expenses and who pays them, then the labelled expense totals.
  for (const item of expenses?.items ?? [])
    rows.push(
      line({
        kind: se('kindExpense'),
        worker: item.workerName,
        date: item.spentOn,
        currency: item.sourceCurrency,
        amount: minorToInputText(item.sourceAmountMinor, item.sourceCurrency),
        what: [category(item.category), item.vendor].filter(Boolean).join(' · '),
        pays: se(`treat_${item.treatment}` as SupplierExpenseCopyKey),
        expenseStatus: supplierExpenseStatusLabel(locale, item),
      }),
    );
  const expenseTotals: Array<[SupplierExpenseCopyKey, Array<{ currency: string; minor: string }>]> =
    expenses
      ? [
          ['toDeduct', expenses.toDeduct],
          ['deducted', expenses.deducted],
          ['toRecover', expenses.toRecover],
          ['invoiced', expenses.invoiced],
        ]
      : [];
  for (const [key, totals] of expenseTotals)
    for (const total of totals)
      rows.push(
        line({
          kind: se('kindExpenseTotal'),
          currency: total.currency,
          amount: `${key === 'toDeduct' ? '-' : ''}${minorToInputText(total.minor, total.currency)}`,
          what: se(key),
        }),
      );
  // Hours, rate and amount columns carry plain decimals.
  return localizedCsv(rows, locale, new Set([6, 8, 10]));
}
