import type { PortalLocale } from '../../portal-i18n';
import { clockHoursFromMinutes } from '../minute-hours';

/**
 * Weekly hours marker (owner call 2026-12-04, items 17 and 27). Owner, Finance and PM see the
 * Regular / OT / DT / Travel breakdown of the project week; workers and crew leaders see plain
 * hours only (answer 8). The server already sends workers the neutral shape without any
 * overtime figure; this copy never adds one.
 */
const en = {
  range: '{from} – {to}',
  total: '{hours} h',
  regular: 'Regular {hours}',
  overtime: 'OT {hours}',
  doubleTime: 'DT {hours}',
  travelNotCounted: 'Travel {hours} (not counted)',
  standbyNotCounted: 'Standby {hours} (not counted)',
  limit: 'limit {hours} h/week',
  unapproved: '{n} entries not approved yet',
  unapprovedOne: '1 entry not approved yet',
  travel: 'travel {hours} h',
  standby: 'standby {hours} h',
  heading: 'Project weeks',
  ariaLabel: 'Hours of the project week',
} as const;

type CopyKey = keyof typeof en;

const es: Record<CopyKey, string> = {
  range: '{from} – {to}',
  total: '{hours} h',
  regular: 'Normales {hours}',
  overtime: 'Extra {hours}',
  doubleTime: 'Dobles {hours}',
  travelNotCounted: 'Viaje {hours} (no cuenta)',
  standbyNotCounted: 'Espera {hours} (no cuenta)',
  limit: 'límite {hours} h/semana',
  unapproved: '{n} registros sin aprobar',
  unapprovedOne: '1 registro sin aprobar',
  travel: 'viaje {hours} h',
  standby: 'espera {hours} h',
  heading: 'Semanas del proyecto',
  ariaLabel: 'Horas de la semana del proyecto',
};

const pt: Record<CopyKey, string> = {
  range: '{from} – {to}',
  total: '{hours} h',
  regular: 'Normais {hours}',
  overtime: 'Extra {hours}',
  doubleTime: 'Dobradas {hours}',
  travelNotCounted: 'Viagem {hours} (não conta)',
  standbyNotCounted: 'Espera {hours} (não conta)',
  limit: 'limite {hours} h/semana',
  unapproved: '{n} registros não aprovados',
  unapprovedOne: '1 registro não aprovado',
  travel: 'viagem {hours} h',
  standby: 'espera {hours} h',
  heading: 'Semanas do projeto',
  ariaLabel: 'Horas da semana do projeto',
};

export function weeklyHoursText(
  locale: PortalLocale,
  key: CopyKey,
  params: Record<string, string | number> = {},
): string {
  const table: Record<CopyKey, string> = locale === 'es' ? es : locale === 'pt' ? pt : en;
  const one = `${key}One` as CopyKey;
  if (Number(params.n) === 1 && Object.hasOwn(table, one)) key = one;
  return (table[key] ?? en[key]).replace(/\{(\w+)\}/gu, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

export type WeeklyEntryData = Readonly<{
  id: string; workDate: string; category: string; summary: string; approvalState: string;
  totalMinutes: number;
}>;

export type WeeklyCommercialEntryData = WeeklyEntryData & Readonly<{
  regularMinutes: number; overtimeMinutes: number; doubleTimeMinutes: number;
  travelMinutes: number; standbyMinutes: number;
}>;

/** Commercial marker (Owner / Finance / PM / Auditor). Minutes only, no money. */
export type WeeklyHoursCommercialMarker = Readonly<{
  kind: 'commercial';
  projectId: string;
  workerId: string;
  weekStart: string;
  weekEnd: string;
  weeklyThresholdMinutes: number | null;
  hasWeeklyRules: boolean;
  totalMinutes: number;
  countedMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  doubleTimeMinutes: number;
  travelMinutes: number;
  standbyMinutes: number;
  unapprovedEntryIds: readonly string[];
  entries?: readonly WeeklyCommercialEntryData[];
}>;

/** Worker / crew marker: plain hours of the person's own week. */
export type WeeklyHoursNeutralMarker = Readonly<{
  kind: 'neutral';
  projectId: string;
  workerId: string;
  weekStart: string;
  weekEnd: string;
  totalMinutes: number;
  travelMinutes: number;
  standbyMinutes: number;
  unapprovedEntries: number;
  entries?: readonly WeeklyEntryData[];
}>;

export type WeeklyHoursMarkerData = WeeklyHoursCommercialMarker | WeeklyHoursNeutralMarker;

const hours = (minutes: number): string => {
  const value = clockHoursFromMinutes(minutes);
  return value.endsWith(':00') ? value.slice(0, -3) : value;
};

/** "Sat 8 Nov – Fri 14 Nov" in the viewer's language (calendar dates, no time zone). */
export function weekRangeLabel(locale: PortalLocale, weekStart: string, weekEnd: string): string {
  const format = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  // Always weekday, day, month ("Sat 8 Nov", "sáb 8 nov"), whatever the locale's own order.
  const label = (date: string) => {
    const parts = format.formatToParts(new Date(`${date}T00:00:00.000Z`));
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((candidate) => candidate.type === type)?.value ?? '';
    return `${part('weekday')} ${part('day')} ${part('month')}`;
  };
  return weeklyHoursText(locale, 'range', { from: label(weekStart), to: label(weekEnd) });
}

/** The marker as text parts (the first is the hours headline). */
export function weeklyHoursMarkerParts(locale: PortalLocale, marker: WeeklyHoursMarkerData): string[] {
  const t = (key: CopyKey, params: Record<string, string | number> = {}) =>
    weeklyHoursText(locale, key, params);
  if (marker.kind === 'neutral') {
    const parts = [t('total', { hours: hours(marker.totalMinutes) })];
    if (marker.travelMinutes) parts.push(t('travel', { hours: hours(marker.travelMinutes) }));
    if (marker.standbyMinutes) parts.push(t('standby', { hours: hours(marker.standbyMinutes) }));
    return parts;
  }
  const parts = [
    t('total', { hours: hours(marker.countedMinutes) }),
    t('regular', { hours: hours(marker.regularMinutes) }),
  ];
  if (marker.overtimeMinutes) parts.push(t('overtime', { hours: hours(marker.overtimeMinutes) }));
  if (marker.doubleTimeMinutes)
    parts.push(t('doubleTime', { hours: hours(marker.doubleTimeMinutes) }));
  if (marker.travelMinutes)
    parts.push(t('travelNotCounted', { hours: hours(marker.travelMinutes) }));
  if (marker.standbyMinutes)
    parts.push(t('standbyNotCounted', { hours: hours(marker.standbyMinutes) }));
  return parts;
}

/** "Sat 8 Nov – Fri 14 Nov: 46 h · Regular 40 · OT 6 · DT 9 · Travel 4 (not counted)". */
export function weeklyHoursMarkerText(locale: PortalLocale, marker: WeeklyHoursMarkerData): string {
  return `${weekRangeLabel(locale, marker.weekStart, marker.weekEnd)}: ${weeklyHoursMarkerParts(locale, marker).join(' · ')}`;
}

/** Owner/Finance/PM only show a marker where it says something about overtime. */
export function showWeeklyMarker(marker: WeeklyHoursMarkerData): boolean {
  return marker.kind === 'neutral'
    ? marker.totalMinutes > 0
    : marker.hasWeeklyRules || marker.overtimeMinutes > 0 || marker.doubleTimeMinutes > 0;
}
