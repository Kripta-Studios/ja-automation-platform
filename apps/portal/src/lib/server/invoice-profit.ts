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
  invoiceFunctionalCurrencySql,
  invoiceFunctionalSubtotalSql,
  invoiceCostLines,
  marginBps,
  type EconomicLineGroup,
} from '@ja/database';
import type { openPortalRepository } from './portal-repository';
import { hidesWorkerPay } from './back-office-visibility';

type Context = ReturnType<typeof openPortalRepository>;

export type QuickInvoiceProfit = {
  incomeMinor: string;
  costMinor: string;
  profitMinor: string;
  marginBps: string | null;
  estimate: boolean;
  workerExtrasWithHours?: boolean;
  /** People with hours on the invoice and no pay set: profit is not known for them. */
  noPay: string[];
  /** Amounts in another currency with no ECB rate (left out). */
  unconverted: Array<{ currency: string; amountMinor: string }>;
  groups: EconomicLineGroup[];
};

/** Both invoices use the project currency. Income excludes tax, and margin uses their combined income. */
export function combinedInvoiceProfit(main: QuickInvoiceProfit, companion: QuickInvoiceProfit) {
  if (main.noPay.length || companion.noPay.length || main.unconverted.length || companion.unconverted.length)
    return undefined;
  const income = BigInt(main.incomeMinor) + BigInt(companion.incomeMinor);
  const profit = BigInt(main.profitMinor) + BigInt(companion.profitMinor);
  return {
    profitMinor: profit.toString(),
    marginBps: marginBps(profit, income)?.toString() ?? null,
    estimate: main.estimate || companion.estimate,
  };
}

export function quickInvoiceProfit(
  context: Context,
  input: Readonly<{
    projectId: string;
    periodStart: string;
    periodEnd: string;
    subtotalMinor: string;
    lines: ReadonlyArray<{ sourceType: string; sourceId: string }>;
    workerExtrasWithHours: boolean;
  }>,
): QuickInvoiceProfit | undefined {
  if (!['owner_admin', 'finance_admin'].includes(context.principal.role)) return undefined;
  if (hidesWorkerPay(context.principal)) return undefined;
  const times = new Set(input.lines.filter((line) => line.sourceType === 'time').map((line) => line.sourceId));
  const expenses = new Set(input.lines.filter((line) => line.sourceType === 'expense').map((line) => line.sourceId));
  // A separate expenses invoice can contain only the client side of worker extras.
  // Its direct cost is zero: those costs accrue to the worker-days on the hours invoice.
  if (times.size === 0 && expenses.size === 0 && !input.workerExtrasWithHours) return undefined;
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
      if (line.flags.includes('no_pay_set')) noPay.add(line.workerName || line.workerId || '—');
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
      ...(input.workerExtrasWithHours ? { workerExtrasWithHours: true } : {}),
    };
  } catch (error) {
    console.error('invoice profit unavailable', error instanceof Error ? error.message : error);
    return undefined;
  }
}

/** Estimated Cost · Profit · Margin of one draft / approved invoice in the invoice lists. */
export type DraftInvoiceProfit = {
  /**
   * Currency of cost and profit: the project (functional) currency. Differs from the invoice
   * currency only for an invoice printed in another currency (snapshot.fx).
   */
  currency: string;
  costMinor: string;
  profitMinor: string;
  marginBps: string | null;
  /** Always true: the cost is live until the invoice is issued (plan 08 5.1, 10.2). */
  estimate: true;
  /** People with hours on the invoice and no pay set: the figure is not complete. */
  noPayCount: number;
  /** Cost lines in another currency with no ECB rate (left out). */
  unconvertedCount: number;
};

/** At most this many drafts are estimated per page load (newest first). */
const DRAFT_PROFIT_LIMIT = 40;

/**
 * Plan 08 10.2 "Drafts show the estimate with the tag": income = the draft subtotal (without
 * tax), cost = the finance engine's live cost lines of the draft's records (the same lines the
 * issue freezes). Owner / finance only; an empty map for everyone else.
 */
export function draftInvoiceProfits(
  context: Pick<Context, 'sqlite' | 'principal'>,
  invoiceIds: readonly string[],
): Record<string, DraftInvoiceProfit> {
  if (!['owner_admin', 'finance_admin'].includes(context.principal.role)) return {};
  if (hidesWorkerPay(context.principal)) return {};
  if (invoiceIds.length === 0) return {};
  const drafts = context.sqlite
    .prepare(
      // Income in the project (functional) currency, like the cost lines: an invoice printed in
      // another currency (snapshot.fx) counts its functional subtotal.
      `SELECT id,CAST(${invoiceFunctionalSubtotalSql()} AS TEXT) subtotal_minor,
              ${invoiceFunctionalCurrencySql()} currency FROM invoice
        WHERE id IN (SELECT value FROM json_each(?)) AND state IN ('draft','approved')
          AND subtotal_minor>0
        ORDER BY created_at DESC,id DESC LIMIT ?`,
    )
    .all(JSON.stringify(invoiceIds), DRAFT_PROFIT_LIMIT) as Array<{ id: string; subtotal_minor: string; currency: string }>;
  const result: Record<string, DraftInvoiceProfit> = {};
  for (const draft of drafts) {
    try {
      const cost = invoiceCostLines(context.sqlite, draft.id).filter((line) => line.kind !== 'overhead');
      if (cost.length === 0) continue;
      let total = 0n;
      let unconvertedCount = 0;
      const noPay = new Set<string>();
      for (const line of cost) {
        if (line.flags.includes('no_pay_set')) noPay.add(line.workerId ?? line.workerName ?? '');
        if (line.convertedMinor === null) {
          unconvertedCount += 1;
          continue;
        }
        total += BigInt(line.convertedMinor);
      }
      const income = BigInt(draft.subtotal_minor);
      const profit = income - total;
      const margin = marginBps(profit, income);
      result[draft.id] = {
        currency: draft.currency,
        costMinor: total.toString(),
        profitMinor: profit.toString(),
        marginBps: margin === null ? null : margin.toString(),
        estimate: true,
        noPayCount: noPay.size,
        unconvertedCount,
      };
    } catch (error) {
      console.error('draft invoice profit unavailable', error instanceof Error ? error.message : error);
    }
  }
  return result;
}
