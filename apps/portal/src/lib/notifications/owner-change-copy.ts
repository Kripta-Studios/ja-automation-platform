import { translateControlledValue } from '$lib/i18n/controlled-values';
import { clockHoursFromMinutes } from '$lib/portal/minute-hours';
import { paymentMoney } from '$lib/portal/payment-money';
import { normalizeNotificationLocale, type NotificationLocale } from './copy';

/**
 * R2 follow-up: what the worker reads after "Edit and approve" changed his record (in-app
 * notice only). One line per changed field, "Hours: 8:00 → 9:00". Only the worker's own
 * fields reach this module (the server filters them); no billing word is used here.
 */
type Triple = readonly [en: string, es: string, pt: string];

const words = {
  date: ['Date', 'Fecha', 'Data'],
  category: ['Type', 'Tipo', 'Tipo'],
  minutes: ['Hours', 'Horas', 'Horas'],
  start: ['Start time', 'Hora de inicio', 'Hora de início'],
  end: ['End time', 'Hora de fin', 'Hora de término'],
  break: ['Break', 'Pausa', 'Pausa'],
  summary: ['Summary', 'Resumen', 'Resumo'],
  vendor: ['Vendor', 'Proveedor', 'Fornecedor'],
  description: ['Description', 'Descripción', 'Descrição'],
  amount: ['Amount', 'Importe', 'Valor'],
  quantity: ['Quantity', 'Cantidad', 'Quantidade'],
  title: ['What changed', 'Qué cambió', 'O que mudou'],
  note: ["Owner's note", 'Nota del propietario', 'Nota do proprietário'],
  empty: ['(empty)', '(vacío)', '(vazio)'],
} satisfies Record<string, Triple>;

export type OwnerChangeWordKey = keyof typeof words;
export const OWNER_CHANGE_WORD_KEYS = Object.keys(words) as OwnerChangeWordKey[];

export type OwnerChange = Readonly<{
  field: string;
  before: string | number | null;
  after: string | number | null;
}>;

const index = (locale: NotificationLocale) => (locale === 'es' ? 1 : locale === 'pt' ? 2 : 0);

export function ownerChangeWord(locale: unknown, key: OwnerChangeWordKey): string {
  return words[key][index(normalizeNotificationLocale(locale))];
}

function dayText(locale: NotificationLocale, value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return value;
  return new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`));
}

function valueText(
  locale: NotificationLocale,
  field: string,
  value: string | number | null,
  currency: string | null,
): string {
  if (value === null || value === '') return words.empty[index(locale)];
  if (field === 'date') return dayText(locale, String(value));
  if (field === 'minutes' || field === 'break') return `${clockHoursFromMinutes(value)} h`;
  if (field === 'category') return translateControlledValue(locale, 'timeCategory', String(value));
  if (field === 'amount')
    return currency
      ? paymentMoney(value, currency, locale === 'pt' ? 'pt-BR' : locale === 'es' ? 'es' : 'en-US')
      : String(value);
  const text = String(value);
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

/** "Hours: 8:00 h → 9:00 h" lines in the viewer's language (unknown fields are skipped). */
export function ownerChangeLines(
  locale: unknown,
  changes: unknown,
  currency: unknown = null,
): string[] {
  const language = normalizeNotificationLocale(locale);
  if (!Array.isArray(changes)) return [];
  const money = typeof currency === 'string' && currency ? currency : null;
  const lines: string[] = [];
  for (const change of changes as OwnerChange[]) {
    if (!change || typeof change.field !== 'string' || !Object.hasOwn(words, change.field))
      continue;
    const label = words[change.field as OwnerChangeWordKey][index(language)];
    lines.push(
      `${label}: ${valueText(language, change.field, change.before, money)} → ${valueText(language, change.field, change.after, money)}`,
    );
  }
  return lines;
}
