/**
 * Weekly hours markers for the Time screens (owner call 2026-12-04, items 17 and 27). The
 * repository (`listWeeklyHours`) builds them from the invoice's own weekly slices and projects
 * them by role: Owner/Finance/PM/Auditor get Regular / OT / DT / Travel minutes, a worker only
 * plain hours of their own weeks. Nothing here widens that scope; minutes only, never money.
 */
import type { openPortalRepository } from './portal-repository';
import {
  showWeeklyMarker,
  type WeeklyHoursMarkerData,
} from '$lib/portal/sections/weekly-hours-copy';

type PortalContext = ReturnType<typeof openPortalRepository>;

/** Markers shown at most in the Hours overview (the rest is counted). */
export const OVERVIEW_WEEKLY_LIMIT = 60;

function readWeeklyHours(
  context: PortalContext,
  filters: { from: string; to: string; projectId?: string; workerId?: string },
): WeeklyHoursMarkerData[] {
  try {
    return context.repository.listWeeklyHours(context.principal, filters) as WeeklyHoursMarkerData[];
  } catch (error) {
    // Informative only: a failure is logged and never blocks the time screens.
    console.warn('weekly hours markers unavailable', error instanceof Error ? error.message : error);
    return [];
  }
}

/** Hours overview: project weeks of the period, for the visible projects only. */
export function overviewWeeklyHours(
  context: PortalContext,
  input: {
    from: string;
    to: string;
    projectId?: string;
    workerId?: string;
    visibleProjectIds: ReadonlySet<string>;
    projects: ReadonlyArray<Record<string, unknown>>;
  },
): { markers: WeeklyHoursMarkerData[]; total: number; projectNames: Record<string, string> } {
  const markers = readWeeklyHours(context, input).filter(
    (marker) => input.visibleProjectIds.has(marker.projectId) && showWeeklyMarker(marker),
  );
  const projectNames: Record<string, string> = {};
  for (const project of input.projects) {
    const id = String(project.id ?? '');
    if (id && markers.some((marker) => marker.projectId === id))
      projectNames[id] = String(project.name ?? project.project_number ?? '');
  }
  return { markers: markers.slice(0, OVERVIEW_WEEKLY_LIMIT), total: markers.length, projectNames };
}

/** Week sheet: the project weeks that overlap the sheet, for the sheet's worker. */
export function sheetWeeklyHours(
  context: PortalContext,
  input: { from: string; to: string; workerId: string; visibleProjectIds?: ReadonlySet<string> },
): WeeklyHoursMarkerData[] {
  return readWeeklyHours(context, { from: input.from, to: input.to, workerId: input.workerId }).filter(
    (marker) =>
      marker.workerId === input.workerId &&
      (!input.visibleProjectIds || input.visibleProjectIds.has(marker.projectId)) &&
      showWeeklyMarker(marker),
  );
}
