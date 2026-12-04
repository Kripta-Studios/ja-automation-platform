import type { RequestHandler } from '@sveltejs/kit';
import { EcbRates, FinanceEngine, financeOneCurrency, financeSummary } from '@ja/database';
import {
  cachedEconomicsLoader,
  financeHandlerError,
  financeJson,
  openFinanceEngineContext,
  requestId,
  requestPeriod,
} from '$lib/server/finance-engine-api';

/**
 * GET ?period=this_month|last_month|this_year|last_year|custom&from=&to=&projectId=&clientId=&in=EUR
 * Income / Cost / Profit / Margin per project currency for work dated in the period (plan 08 8.1).
 * With `in=EUR`, also `oneCurrency`: every total at today's ECB rate (display only, estimate).
 */
export const GET: RequestHandler = ({ locals, url }) => {
  const opened = openFinanceEngineContext(locals);
  if (opened.error) return opened.error;
  const { context } = opened;
  try {
    const engine = new FinanceEngine(context.sqlite);
    const period = requestPeriod(url);
    const summary = financeSummary(
      engine,
      context.principal,
      period,
      { projectId: requestId(url, 'projectId'), clientId: requestId(url, 'clientId') },
      cachedEconomicsLoader(context, engine),
    );
    const target = url.searchParams.get('in');
    return financeJson({
      ok: true,
      ...summary,
      ...(target
        ? {
            oneCurrency: financeOneCurrency(
              new EcbRates(context.sqlite),
              summary,
              target,
              new Date().toISOString().slice(0, 10),
            ),
          }
        : {}),
    });
  } catch (error) {
    return financeHandlerError(error);
  } finally {
    context.sqlite.close();
  }
};
