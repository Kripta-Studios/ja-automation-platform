import type { RequestHandler } from '@sveltejs/kit';
import { FinanceEngine, financeSummary } from '@ja/database';
import {
  cachedEconomicsLoader,
  financeHandlerError,
  financeJson,
  openFinanceEngineContext,
  requestId,
  requestPeriod,
} from '$lib/server/finance-engine-api';

/**
 * GET ?period=this_month|last_month|this_year|last_year|custom&from=&to=&projectId=&clientId=
 * Income / Cost / Profit / Margin per project currency for work dated in the period (plan 08 8.1).
 */
export const GET: RequestHandler = ({ locals, url }) => {
  const opened = openFinanceEngineContext(locals);
  if (opened.error) return opened.error;
  const { context } = opened;
  try {
    const engine = new FinanceEngine(context.sqlite);
    const period = requestPeriod(url);
    return financeJson({
      ok: true,
      ...financeSummary(
        engine,
        context.principal,
        period,
        { projectId: requestId(url, 'projectId'), clientId: requestId(url, 'clientId') },
        cachedEconomicsLoader(context, engine),
      ),
    });
  } catch (error) {
    return financeHandlerError(error);
  } finally {
    context.sqlite.close();
  }
};
