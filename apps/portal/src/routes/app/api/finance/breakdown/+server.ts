import type { RequestHandler } from '@sveltejs/kit';
import { FinanceEngine, financeBreakdown } from '@ja/database';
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
 * GET ?by=project|client|month|invoice|worker&currency=EUR&period=...&projectId=&clientId=&workerId=&cursor=&limit=25
 * One tab of the breakdown; `total` equals the tile of the same currency (plan 08 8.2).
 */
export const GET: RequestHandler = ({ locals, url }) => {
  const opened = openFinanceEngineContext(locals);
  if (opened.error) return opened.error;
  const { context } = opened;
  try {
    const engine = new FinanceEngine(context.sqlite);
    const limit = Number(url.searchParams.get('limit') ?? 25);
    return financeJson({
      ok: true,
      ...financeBreakdown(engine, context.principal, {
        by: url.searchParams.get('by') ?? 'project',
        currency: requestCurrency(url),
        period: requestPeriod(url),
        filters: {
          projectId: requestId(url, 'projectId'),
          clientId: requestId(url, 'clientId'),
          workerId: requestId(url, 'workerId'),
        },
        cursor: url.searchParams.get('cursor'),
        limit: Number.isFinite(limit) ? limit : 25,
        loader: cachedEconomicsLoader(context, engine),
      }),
    });
  } catch (error) {
    return financeHandlerError(error);
  } finally {
    context.sqlite.close();
  }
};
