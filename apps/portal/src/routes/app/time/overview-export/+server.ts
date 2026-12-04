import {
  AccessDeniedError,
  OwnerTimeControls,
  V3AccessDeniedError,
  assertLiveSession,
  projectWeekStartDay,
} from '@ja/database';
import { error } from '@sveltejs/kit';
import { openPortalRepository } from '$lib/server/portal-repository';
import {
  overviewBillingSets,
  overviewEntries,
  overviewFilters,
  overviewPeriod,
  sortedOverviewEntries,
} from '$lib/server/time-overview';
import {
  includesArchivedProjectHistory,
  normalizeVisibleProjectSelection,
  projectVisibility,
  visibleProjectRecords,
} from '$lib/portal/project-visibility';
import { resolvePortalLocalePreference } from '$lib/i18n/context';
import { timeWeekText } from '$lib/portal/sections/time-week-copy';
import { decimalHoursFromMinutes } from '$lib/portal/minute-hours';
import { localizedCsv, localizedDecimal } from '$lib/server/localized-csv';
import { hoursRegisterExport } from '@ja/reporting';
import { documentLanguage } from '$lib/portal-i18n';
import { personDisplayName } from '$lib/portal/display-name';
import type { RequestHandler } from './$types';

/**
 * Full CSV, Excel or PDF (`format=csv|xlsx|pdf`, CSV by default) of the Hours
 * overview for the current filters, like the expenses overview downloads. The page only shows
 * aggregates and one page of entries; the export covers every matching entry,
 * read through the same authorized repository scope as the page.
 */
const reviewRoles = ['owner_admin', 'project_manager', 'finance_admin', 'auditor_read_only'];

export const GET: RequestHandler = ({ locals, url, cookies }) => {
  if (!locals.user || !locals.session) error(401, 'Sign in again before downloading hours.');
  if (!reviewRoles.includes(locals.user.role ?? '')) error(403, 'Hours overview access required');
  const context = openPortalRepository(locals);
  try {
    assertLiveSession(context.sqlite, context.principal, AccessDeniedError);
    if (!reviewRoles.includes(context.principal.role)) error(403, 'Hours overview access required');
    const scope = projectVisibility(
      context.repository.listAssignedProjects(context.principal),
      includesArchivedProjectHistory(url.searchParams),
    );
    const format = url.searchParams.get('format') ?? 'csv';
    if (!['csv', 'xlsx', 'pdf'].includes(format))
      error(400, 'Choose PDF, Excel, or CSV for this download.');
    const project = normalizeVisibleProjectSelection(
      url.searchParams.get('project'),
      scope.projectIds,
    );
    const period = overviewPeriod(
      url.searchParams,
      undefined,
      project ? projectWeekStartDay(context.sqlite, project, new Date().toISOString().slice(0, 10)) : 1,
    );
    const filters = overviewFilters(url.searchParams);
    const rows = visibleProjectRecords(
      context.repository.listTimeForScope(context.principal, {
        projectId: project || undefined,
        from: period.from,
        to: period.to,
      }),
      scope.projectIds,
    );
    // Same "Ready to invoice" / "Invoiced outside" rule as the Owner/Finance screen (no new
    // columns). Other roles keep the older filter.
    const controls = ['owner_admin', 'finance_admin'].includes(context.principal.role)
      ? new OwnerTimeControls(context.sqlite)
      : null;
    const { entries } = overviewEntries(
      rows,
      filters,
      controls
        ? overviewBillingSets(rows, filters.status, (ids) =>
            controls.billingFacts(context.principal, ids),
          )
        : undefined,
    );
    const locale = resolvePortalLocalePreference(
      url.searchParams.get('lang'),
      cookies?.get('ja.portal.locale'),
      cookies?.get('ja.portal.locale'),
    );
    const t = (
      key: Parameters<typeof timeWeekText>[1],
      params: Record<string, string | number> = {},
    ) => timeWeekText(locale, key, params);
    const status = (state: string) =>
      state === 'approved' || state === 'locked'
        ? t('statusApproved')
        : state === 'submitted'
          ? t('statusSubmitted')
          : state === 'needs_changes'
            ? t('statusNeedsChanges')
            : t('statusDraft');
    const category = (value: string) =>
      value === 'regular'
        ? t('work')
        : value === 'travel'
          ? t('travel')
          : value === 'overtime'
            ? t('overtime')
            : value;
    const header = [
      t('date'),
      t('ovWorker'),
      t('project'),
      t('type'),
      t('hours'),
      t('status'),
      t('detailStart'),
      t('detailEnd'),
      t('detailBreak'),
      t('detailNote'),
    ];
    const lines = sortedOverviewEntries(entries).map((entry) => [
      entry.work_date,
      personDisplayName(entry.worker_name),
      [entry.project_number, entry.project_name].filter(Boolean).join(' · '),
      category(entry.category),
      decimalHoursFromMinutes(entry.minutes),
      status(entry.approval_state),
      entry.start_time ?? '',
      entry.end_time ?? '',
      entry.start_time ? String(entry.break_minutes ?? 0) : '',
      entry.note ?? '',
    ]);
    const filename = `hours-${period.from}-to-${period.to}.${format}`;
    const headers = {
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    };
    if (format === 'xlsx' || format === 'pdf') {
      const totalMinutes = entries.reduce((sum, entry) => sum + entry.minutes, 0);
      const bytes = hoursRegisterExport(
        {
          header,
          rows: lines.map((line) => line.map(String)),
          dateColumn: 0,
          hoursColumn: 4,
          title: t('ovRegisterTitle'),
          summary: t('ovRegisterSummary', {
            range: `${period.from} – ${period.to}`,
            n: entries.length,
            hours: localizedDecimal(decimalHoursFromMinutes(totalMinutes), locale),
          }),
          empty: t('ovRegisterEmpty'),
          lang: documentLanguage(locale),
          displayHours: (value) => localizedDecimal(value, locale),
        },
        format,
      );
      return new Response(Buffer.from(bytes), {
        headers: {
          ...headers,
          'content-type':
            format === 'pdf'
              ? 'application/pdf'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      });
    }
    // Hours (column 4) use the locale's decimal mark; ES/PT files use `;`.
    return new Response(localizedCsv([header, ...lines], locale, new Set([4])), {
      headers: { ...headers, 'content-type': 'text/csv; charset=utf-8' },
    });
  } catch (caught) {
    if (caught instanceof AccessDeniedError || caught instanceof V3AccessDeniedError)
      error(403, 'You cannot download these hours.');
    throw caught;
  } finally {
    context.sqlite.close();
  }
};
