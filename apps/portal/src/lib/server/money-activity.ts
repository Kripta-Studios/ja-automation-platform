import { withNetOutstanding } from './invoice-balance';

export const activityMetrics = [
  'invoiced',
  'collected',
  'outstanding',
  'overdue',
  'credited',
] as const;
export type ActivityMetric = (typeof activityMetrics)[number];
type Row = Record<string, unknown>;
export type ActivityLine = {
  metric: ActivityMetric;
  kind: 'invoice' | 'payment' | 'reversal' | 'credit';
  date: string;
  amountMinor: string;
  reference: string;
};
const day = (value: unknown) => String(value ?? '').slice(0, 10);
const minor = (value: unknown) => (/^-?\d+$/u.test(String(value)) ? BigInt(String(value)) : 0n);

/** Amounts shared by the Money headline and its source view. The input balance is net of credits. */
export function ledgerActivity(
  invoice: Row,
  period: { from: string; to: string },
  today: string,
): ActivityLine[] {
  const lines: ActivityLine[] = [];
  const inPeriod = (value: string) =>
    value.length === 10 && value >= period.from && value <= period.to;
  const issued = day(invoice.issueDate);
  const due = day(invoice.dueDate);
  const live = invoice.billingStatus !== 'void';
  const gross = minor(invoice.totalMinor);
  const balance = minor(invoice.outstandingMinor);
  if (live && inPeriod(issued)) {
    const line = {
      kind: gross < 0n ? ('credit' as const) : ('invoice' as const),
      date: issued,
      amountMinor: gross.toString(),
      reference: '',
    };
    lines.push({ metric: 'invoiced', ...line });
    if (gross < 0n) lines.push({ metric: 'credited', ...line });
  }
  for (const payment of invoice.payments as Row[]) {
    const date = day(payment.received_at);
    if (inPeriod(date))
      lines.push({
        metric: 'collected',
        kind: 'payment',
        date,
        reference: String(payment.reference ?? ''),
        amountMinor: minor(payment.grossAmountMinor).toString(),
      });
  }
  for (const reversal of invoice.paymentReversals as Row[]) {
    const date = day(reversal.effectiveAt);
    if (inPeriod(date))
      lines.push({
        metric: 'collected',
        kind: 'reversal',
        date,
        reference: String(reversal.reason ?? ''),
        amountMinor: (-minor(reversal.amountMinor)).toString(),
      });
  }
  if (live && balance > 0n) {
    const line = {
      kind: 'invoice' as const,
      date: due,
      amountMinor: balance.toString(),
      reference: '',
    };
    lines.push({ metric: 'outstanding', ...line });
    if (due && due < today) lines.push({ metric: 'overdue', ...line });
  }
  return lines;
}

export function activityBreakdown(
  ledger: Row[],
  metric: ActivityMetric,
  currency: string,
  period: { from: string; to: string },
  today: string,
  projectId: string | null,
) {
  const rows = withNetOutstanding(ledger)
    .filter(
      (invoice) => invoice.currency === currency && (!projectId || invoice.projectId === projectId),
    )
    .flatMap((invoice) =>
      ledgerActivity(invoice, period, today)
        .filter((line) => line.metric === metric)
        .map((line) => ({
          ...line,
          invoiceId: String(invoice.invoiceId),
          invoiceNumber: String(invoice.invoiceNumber ?? invoice.invoiceId),
          projectName: String(invoice.projectName ?? ''),
          clientName: String(invoice.clientName ?? ''),
        })),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.invoiceNumber.localeCompare(b.invoiceNumber));
  return {
    rows,
    totalMinor: rows.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n).toString(),
  };
}
