import type { RequestHandler } from '@sveltejs/kit';
import { FinanceEngine, financeLines, type EconomicLine } from '@ja/database';
import { CURRENCY_MINOR_DIGITS, type Currency } from '@ja/money';
import { localizedCsv } from '$lib/server/localized-csv';
import { normalizePortalLocale } from '$lib/portal-i18n';
import { financeLinesCsvHeaders } from '$lib/portal/money-copy';
import {
  cachedEconomicsLoader,
  financeHandlerError,
  financeJson,
  openFinanceEngineContext,
  requestCurrency,
  requestId,
  requestPeriod,
} from '$lib/server/finance-engine-api';

/**
 * GET ?currency=EUR&period=...&projectId=&invoiceId=&workerId=&clientId=&month=&by=&row=&side=&kind=&group=1&groupKey=&cursor=&limit=50
 * The calculation behind a figure (plan 08 8.3): one page of lines, or grouped rows
 * ("63 h x 30.00 EUR") with group=1. Bounded: a project, invoice, worker, client or row is
 * required. `format=csv` downloads exactly what is shown (exact decimals, localized headers).
 */
export const GET: RequestHandler = ({ locals, url }) => {
  const opened = openFinanceEngineContext(locals);
  if (opened.error) return opened.error;
  const { context } = opened;
  try {
    const engine = new FinanceEngine(context.sqlite);
    const csv = url.searchParams.get('format') === 'csv';
    const result = financeLines(engine, context.principal, {
      currency: requestCurrency(url),
      period: requestPeriod(url),
      filters: {
        projectId: requestId(url, 'projectId'),
        clientId: requestId(url, 'clientId'),
        workerId: requestId(url, 'workerId'),
        invoiceId: requestId(url, 'invoiceId'),
        month: /^\d{4}-\d{2}$/u.test(url.searchParams.get('month') ?? '') ? url.searchParams.get('month') : null,
      },
      by: url.searchParams.get('by'),
      rowKey: requestId(url, 'row'),
      side: ['income', 'cost'].includes(url.searchParams.get('side') ?? '') ? url.searchParams.get('side') : null,
      kind: url.searchParams.get('kind'),
      group: !csv && url.searchParams.get('group') === '1',
      groupKey: url.searchParams.get('groupKey'),
      cursor: url.searchParams.get('cursor'),
      limit: Number(url.searchParams.get('limit') ?? 50) || 50,
      loader: cachedEconomicsLoader(context, engine),
    });
    if (csv && !result.grouped) {
      const locale = normalizePortalLocale(url.searchParams.get('lang') ?? 'en');
      return new Response(linesCsv(result.lines, locale), {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="income-and-cost-lines-${result.currency}.csv"`,
          'cache-control': 'private, no-store',
          'x-content-type-options': 'nosniff',
        },
      });
    }
    return financeJson({ ok: true, ...result });
  } catch (error) {
    return financeHandlerError(error);
  } finally {
    context.sqlite.close();
  }
};

function decimal(minor: string | null, currency: string): string {
  if (minor === null) return '';
  const digits = CURRENCY_MINOR_DIGITS[currency as Currency] ?? 2;
  if (digits === 0) return minor;
  const negative = minor.startsWith('-');
  const digitsText = (negative ? minor.slice(1) : minor).padStart(digits + 1, '0');
  return `${negative ? '-' : ''}${digitsText.slice(0, -digits)}.${digitsText.slice(-digits)}`;
}

function linesCsv(lines: readonly EconomicLine[], locale: ReturnType<typeof normalizePortalLocale>): string {
  const headers = financeLinesCsvHeaders(locale);
  return localizedCsv(
    [
      headers,
      ...lines.map((line) => [
      line.date,
      line.side,
      line.kind,
      line.workerName ?? '',
      line.name ?? '',
      line.quantity,
      line.unit,
      decimal(line.unitMinor, line.currency),
      decimal(line.amountMinor, line.currency),
      line.currency,
      decimal(line.convertedMinor, line.convertedCurrency),
      line.convertedCurrency,
      line.rate ?? '',
      line.rateDate ?? '',
      line.state,
      ]),
    ],
    locale,
    new Set([5, 7, 8, 10, 12]),
  );
}
