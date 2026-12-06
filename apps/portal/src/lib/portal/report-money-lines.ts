import type { PortalLocale } from '../portal-i18n';

type Fields = Record<string, unknown>;
export type ReportMoneyMetric =
  | 'candidate'
  | 'invoiced'
  | 'wip'
  | 'cost'
  | 'profit'
  | 'paid'
  | 'receivable'
  | 'operational'
  | 'labor'
  | 'compensation'
  | 'travel'
  | 'other';
type Line = { label: string; amount: string };
const rows = (value: unknown): Fields[] =>
  Array.isArray(value) ? value.filter((row) => row && typeof row === 'object') : [];
const amount = (value: unknown) =>
  typeof value === 'bigint' || typeof value === 'number' || typeof value === 'string'
    ? /^-?\d+$/u.test(String(value))
      ? String(value)
      : null
    : null;
const travel = new Set([
  'hotel',
  'rental_car',
  'fuel',
  'tolls',
  'parking',
  'airfare',
  'ground_transport',
  'meals',
  'per_diem',
]);
export const reportMoneyCopy = {
  en: ['Saved report', 'Saved components', 'Report total'],
  es: ['Informe guardado', 'Componentes guardados', 'Total del informe'],
  pt: ['Relatório salvo', 'Componentes salvos', 'Total do relatório'],
} satisfies Record<PortalLocale, string[]>;

/** Frozen rows and frozen sums only. Older reports may contain less detail. */
export function reportMoneyLines(
  report: Fields,
  metric: ReportMoneyMetric,
  t: (key: string) => string,
): Line[] {
  const finance = (report.financialSummary ?? {}) as Fields;
  const summary = (report.commercialSummary ?? {}) as Fields;
  const lines: Line[] = [];
  function append(label: string, value: unknown, sign = 1n) {
    const minor = amount(value);
    if (minor !== null) lines.push({ label, amount: (BigInt(minor) * sign).toString() });
  }
  if (metric === 'invoiced' || metric === 'paid' || metric === 'receivable') {
    for (const row of rows(finance.invoiceContributions)) {
      const label = String(row.number ?? row.id ?? '');
      if (metric === 'receivable') {
        append(label + ' · ' + t('Invoiced'), row.total);
        append(label + ' · ' + t('Paid'), row.paid, -1n);
      } else append(label, metric === 'paid' ? row.paid : row.subtotal);
    }
  } else if (metric === 'wip') {
    for (const row of rows(finance.approvedUnbilledSources))
      append(
        [
          row.workDate ?? row.spentOn ?? row.dueOn,
          row.worker ?? row.description,
          row.category ?? row.sourceType,
        ]
          .filter(Boolean)
          .join(' · '),
        row.amountMinor,
      );
  } else if (metric === 'candidate' || metric === 'operational') {
    if (metric === 'candidate' && finance.billingModel === 'internal') append(t('Internal'), 0);
    else {
      if (
        metric === 'candidate' &&
        finance.billingModel === 'all_in' &&
        amount(finance.fixedPriceMinor) !== null
      )
        append(t('Fixed price'), finance.fixedPriceMinor);
      else append(t('Labor'), summary.laborRevenueMinor);
      append(t('Expenses'), summary.expenseRevenueMinor);
      append(t('Milestones'), summary.milestoneRevenueMinor);
    }
  } else if (metric === 'cost') {
    append(t('Labor cost'), finance.directLaborCostMinor);
    append(t('Expenses'), finance.expenseCostMinor);
  } else if (metric === 'profit') {
    append(t('Revenue candidate'), summary.candidateSubtotalMinor);
    append(t('Direct cost'), finance.approvedCostMinor, -1n);
  } else if (metric === 'labor' || metric === 'compensation') {
    for (const row of rows(finance.timeEconomics)) {
      if (!(row.approved === true || ['approved', 'locked'].includes(String(row.approvalState))))
        continue;
      append(
        [row.workDate, row.workerName, row.category].filter(Boolean).join(' · '),
        metric === 'labor' ? row.internalCostMinor : row.workerCompensationMinor,
      );
    }
  } else {
    for (const row of rows(finance.expenseEconomics)) {
      if (
        !['approved', 'locked'].includes(String(row.approvalState)) ||
        travel.has(String(row.category)) !== (metric === 'travel')
      )
        continue;
      append(
        [row.spentOn, row.workerName, row.description ?? row.category].filter(Boolean).join(' · '),
        row.actualCostMinor ?? row.costMinor,
      );
    }
  }
  return lines;
}
