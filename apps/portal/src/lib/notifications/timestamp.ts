/**
 * Review 2026-11-29 (#37): notification times in the person's working time zone
 * (their project's IANA zone), with its short name ("29 nov 2026, 9:15 CST"),
 * instead of always UTC. An unknown zone falls back to UTC.
 */
export function notificationTimestamp(
  value: unknown,
  locale: 'en' | 'es' | 'pt',
  timeZone?: string | null,
): string {
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return '—';
  const tag = { en: 'en-US', es: 'es-ES', pt: 'pt-BR' }[locale] ?? 'en-US';
  const format = (zone: string) => {
    const zoneName =
      new Intl.DateTimeFormat(tag, { timeZone: zone, timeZoneName: 'short', hour: 'numeric' })
        .formatToParts(date)
        .find((part) => part.type === 'timeZoneName')?.value ?? zone;
    const text = new Intl.DateTimeFormat(tag, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: zone,
    }).format(date);
    return `${text} ${zoneName}`;
  };
  try {
    return format(timeZone || 'UTC');
  } catch {
    return format('UTC');
  }
}
