/**
 * Links into the Time and Expenses pages built with the parameters those pages
 * actually read (section-load.ts): Time capture opens a day with `day=` (its
 * ISO week loads around it) and a week with `week=`; both overviews filter with
 * `view=overview`, `period` (or `period=custom&from&to`), `project` and `worker`.
 */
export type OverviewPeriod = 'this_week' | 'last_week' | 'this_month' | 'last_month' | 'custom';

type OverviewLink = {
  project?: string | null;
  worker?: string | null;
  period?: OverviewPeriod | null;
  from?: string | null;
  to?: string | null;
  lang?: string | null;
};

const isoDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

function overviewQuery(input: OverviewLink, periodNames: Record<OverviewPeriod, string>) {
  const query = new URLSearchParams({ view: 'overview' });
  if (isoDate(input.from) && (input.period === 'custom' || !input.period)) {
    query.set('period', periodNames.custom);
    query.set('from', input.from);
    query.set('to', isoDate(input.to) && input.to >= input.from ? input.to : input.from);
  } else if (input.period) query.set('period', periodNames[input.period]);
  if (input.project) query.set('project', input.project);
  if (input.worker) query.set('worker', input.worker);
  if (input.lang) query.set('lang', input.lang);
  return query.toString();
}

const timePeriods: Record<OverviewPeriod, string> = {
  this_week: 'this_week',
  last_week: 'last_week',
  this_month: 'this_month',
  last_month: 'last_month',
  custom: 'custom',
};
// The expenses overview names its periods in camelCase (expense-overview.ts).
const expensePeriods: Record<OverviewPeriod, string> = {
  this_week: 'thisWeek',
  last_week: 'lastWeek',
  this_month: 'thisMonth',
  last_month: 'lastMonth',
  custom: 'custom',
};

/** Hours overview (owner, PM, finance, auditor) with the given filters. */
export function timeOverviewHref(base: string, input: OverviewLink = {}): string {
  return `${base}/app/time?${overviewQuery(input, timePeriods)}`;
}

/** Expenses overview with the given filters (same parameter names as hours). */
export function expensesOverviewHref(base: string, input: OverviewLink = {}): string {
  return `${base}/app/expenses?${overviewQuery(input, expensePeriods)}`;
}

/**
 * Time capture opened on one day ("One day" mode, that day's week loaded), for a
 * project when given. An invalid day falls back to today's week.
 */
export function timeDayHref(
  base: string,
  input: { day?: string | null; project?: string | null; mode?: 'day' | 'week'; lang?: string | null },
): string {
  const query = new URLSearchParams();
  if (input.mode === 'week') query.set('mode', 'week');
  if (isoDate(input.day)) query.set('day', input.day);
  if (input.project) query.set('project', input.project);
  if (input.lang) query.set('lang', input.lang);
  const serialized = query.toString();
  return `${base}/app/time${serialized ? `?${serialized}` : ''}`;
}

/**
 * Source hours for a date range: reviewers get the Hours overview for exactly
 * that range; a person who only records time gets the first day's week.
 */
export function timeRangeHref(
  base: string,
  input: {
    from?: string | null;
    to?: string | null;
    project?: string | null;
    worker?: string | null;
    canReview: boolean;
    lang?: string | null;
  },
): string {
  return input.canReview
    ? timeOverviewHref(base, { ...input, period: isoDate(input.from) ? 'custom' : 'this_month' })
    : timeDayHref(base, { day: input.from, project: input.project, mode: 'week', lang: input.lang });
}

/** Roles that open the Hours overview (section-load.ts `canReview`). */
export const TIME_REVIEW_ROLES = [
  'owner_admin',
  'project_manager',
  'finance_admin',
  'auditor_read_only',
] as const;
export const canReviewTime = (role: unknown): boolean =>
  (TIME_REVIEW_ROLES as readonly string[]).includes(String(role ?? ''));
