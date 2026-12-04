/**
 * "Profit on this invoice" for New invoice (plan 08 8.4 / 10.3): income = the draft subtotal
 * the engine just priced (without tax), cost = the finance engine's cost lines of exactly the
 * records in the preview (pay with this invoice's pay rounding, worker extras of their days,
 * refunds and company-paid expenses). Not printed and not part of the invoice snapshot.
 * Owner / finance only; absent for everyone else.
 */
import {
  costLinesForSources,
  groupLines,
  marginBps,
  type EconomicLineGroup,
} from '@ja/database';
import type { openPortalRepository } from './portal-repository';

type Context = ReturnType<typeof openPortalRepository>;

export type QuickInvoiceProfit = {
  incomeMinor: string;
  costMinor: string;
  profitMinor: string;
  marginBps: string | null;
  estimate: boolean;
  /** People with hours on the invoice and no pay set: profit is not known for them. */
  noPay: string[];
  /** Amounts in another currency with no ECB rate (left out). */
  unconverted: Array<{ currency: string; amountMinor: string }>;
  groups: EconomicLineGroup[];
};

export function quickInvoiceProfit(
  context: Context,
  input: Readonly<{
    projectId: string;
    periodStart: string;
    periodEnd: string;
    subtotalMinor: string;
    lines: ReadonlyArray<{ sourceType: string; sourceId: string }>;
  }>,
): QuickInvoiceProfit | undefined {
  if (!['owner_admin', 'finance_admin'].includes(context.principal.role)) return undefined;
  const times = new Set(input.lines.filter((line) => line.sourceType === 'time').map((line) => line.sourceId));
  const expenses = new Set(input.lines.filter((line) => line.sourceType === 'expense').map((line) => line.sourceId));
  if (times.size === 0 && expenses.size === 0) return undefined;
  try {
    const range = context.sqlite
      .prepare(
        `SELECT MIN(d) start,MAX(d) end FROM (
           SELECT work_date d FROM time_entry WHERE id IN (SELECT value FROM json_each(?))
           UNION ALL SELECT spent_on d FROM expense WHERE id IN (SELECT value FROM json_each(?)))`,
      )
      .get(JSON.stringify([...times]), JSON.stringify([...expenses])) as { start: string | null; end: string | null };
    const from = [range.start ?? input.periodStart, input.periodStart].sort()[0]!;
    const to = [range.end ?? input.periodEnd, input.periodEnd].sort().at(-1)!;
    const cost = costLinesForSources(context.sqlite, {
      projectId: input.projectId,
      from,
      to,
      times,
      expenses,
      invoiceKey: 'preview',
    }).filter((line) => line.kind !== 'overhead');
    let total = 0n;
    let estimate = false;
    const unconverted = new Map<string, bigint>();
    const noPay = new Set<string>();
    for (const line of cost) {
      if (line.flags.includes('no_pay_set')) noPay.add(line.workerName ?? '');
      if (line.convertedMinor === null) {
        unconverted.set(line.currency, (unconverted.get(line.currency) ?? 0n) + BigInt(line.amountMinor));
        continue;
      }
      if (line.state === 'estimate') estimate = true;
      total += BigInt(line.convertedMinor);
    }
    const income = BigInt(input.subtotalMinor);
    const profit = income - total;
    const margin = marginBps(profit, income);
    return {
      incomeMinor: income.toString(),
      costMinor: total.toString(),
      profitMinor: profit.toString(),
      marginBps: margin === null ? null : margin.toString(),
      estimate,
      noPay: [...noPay].filter(Boolean).sort(),
      unconverted: [...unconverted].map(([currency, amount]) => ({ currency, amountMinor: amount.toString() })),
      groups: groupLines(cost),
    };
  } catch (error) {
    console.error('invoice profit unavailable', error instanceof Error ? error.message : error);
    return undefined;
  }
}
