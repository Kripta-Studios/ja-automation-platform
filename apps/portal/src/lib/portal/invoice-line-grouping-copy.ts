import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Time lines on the invoice one row per worker (default) or one row per day and worker
 * (owner request 2026-12-02). Plain words used on New invoice.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  autoLayout: ['Project default', 'Predeterminado del proyecto', 'Padrão do projeto'],
  byType: ['One line per hour type', 'Una línea por tipo de hora', 'Uma linha por tipo de hora'],
  byDay: ['One line per day and worker', 'Una línea por día y trabajador', 'Uma linha por dia e trabalhador'],
  regular: ['Regular Hours', 'Horas normales', 'Horas normais'],
  overtime: ['OT Hours', 'Horas extra', 'Horas extras'],
  double_time: ['DT Hours', 'Horas dobles', 'Horas em dobro'],
  travel: ['Travel Hours', 'Horas de viaje', 'Horas de viagem'],
  standby: ['Standby Hours', 'Horas de espera', 'Horas de espera'],
  title: ['Invoice lines', 'Líneas de la factura', 'Linhas da fatura'],
  label: ['Group hours by worker', 'Agrupar horas por trabajador', 'Agrupar horas por trabalhador'],
  groupedHelp: [
    'One line per worker with the total hours and amount of the period.',
    'Una línea por trabajador con el total de horas e importe del periodo.',
    'Uma linha por trabalhador com o total de horas e valor do período.',
  ],
  detailedHelp: [
    'One line per day and worker.',
    'Una línea por día y trabajador.',
    'Uma linha por dia e trabalhador.',
  ],
} as const satisfies Record<string, Triple>;

export type InvoiceLineGroupingCopyKey = keyof typeof copy;

export function invoiceLineGroupingText(locale: PortalLocale, key: InvoiceLineGroupingCopyKey): string {
  return copy[key][locale === 'es' ? 1 : locale === 'pt' ? 2 : 0];
}
