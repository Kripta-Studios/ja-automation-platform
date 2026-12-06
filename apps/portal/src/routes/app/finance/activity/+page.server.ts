import { error, redirect } from '@sveltejs/kit';
import { AccessDeniedError, assertLiveSession } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import {
  activityBreakdown,
  activityMetrics,
  type ActivityMetric,
} from '$lib/server/money-activity';
import { moneyPeriod } from '$lib/server/money-overview';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
  if (!locals.user || !locals.session) redirect(303, '/j-aautomation/app/login');
  const context = openPortalRepository(locals);
  try {
    try {
      assertLiveSession(context.sqlite, context.principal, AccessDeniedError);
    } catch {
      error(401, 'Live session required');
    }
    if (!['owner_admin', 'finance_admin', 'auditor_read_only'].includes(context.principal.role))
      error(403, 'Finance access required');
    const metric = url.searchParams.get('metric') as ActivityMetric;
    const currency = url.searchParams.get('currency') ?? '';
    if (!activityMetrics.includes(metric) || !/^[A-Z]{3}$/u.test(currency))
      error(400, 'Choose a money metric and currency');
    const today = new Date().toISOString().slice(0, 10);
    const period = moneyPeriod(url.searchParams.get('period'), today);
    const project = url.searchParams.get('project');
    const ledger = context.v3.masterLedger(
      context.principal,
      project ? { projectId: project } : {},
    );
    return {
      metric,
      currency,
      period,
      project,
      today,
      ...activityBreakdown(ledger, metric, currency, period, today, project),
    };
  } finally {
    context.sqlite.close();
  }
};
