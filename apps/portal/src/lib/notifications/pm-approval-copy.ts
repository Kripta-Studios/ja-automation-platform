import { formatPortalMoney } from '$lib/i18n/format';
import { clockHoursFromMinutes } from '$lib/portal/minute-hours';
import { normalizeNotificationLocale, type NotificationLocale } from './copy';

/**
 * Open point 22 (plan 10, 3.1; Álvaro 2026-12-05): the owner's in-app notice when a project
 * manager approves hours or expenses. Same words as plan 12 ("hours entries", "expenses",
 * "Open"). One notice per batch: "Ana approved 3 hours entries (24:00 h)".
 */
type Triple = readonly [en: string, es: string, pt: string];

const words = {
  approved: ['{name} approved {what}', '{name} aprobó {what}', '{name} aprovou {what}'],
  someone: ['A project manager', 'Un jefe de proyecto', 'Um gerente de projeto'],
  entries: ['{count} hours entries', '{count} registros de horas', '{count} registros de horas'],
  entriesOne: ['1 hours entry', '1 registro de horas', '1 registro de horas'],
  expenses: ['{count} expenses', '{count} gastos', '{count} despesas'],
  expensesOne: ['1 expense', '1 gasto', '1 despesa'],
  and: [' and ', ' y ', ' e '],
  homeTitle: [
    'Approved by project managers',
    'Aprobado por jefes de proyecto',
    'Aprovado por gerentes de projeto',
  ],
  open: ['Open', 'Abrir', 'Abrir'],
  more: ['and {count} more', 'y {count} más', 'e mais {count}'],
} satisfies Record<string, Triple>;

export type PmApprovalWordKey = keyof typeof words;
export const PM_APPROVAL_WORD_KEYS = Object.keys(words) as PmApprovalWordKey[];

/** The record fields this copy reads (a subset of @ja/database PmApprovalNotice). */
export type PmApprovalNoticeView = Readonly<{
  approverName: string;
  count: number;
  timeCount: number;
  expenseCount: number;
  minutes: number;
  amounts: ReadonlyArray<Readonly<{ currency: string; amountMinor: number }>>;
  records: ReadonlyArray<
    Readonly<{
      type: 'time' | 'expense';
      id: string;
      date: string;
      workerName: string;
      projectNumber: string;
      projectName: string;
      minutes: number | null;
      amountMinor: number | null;
      currency: string | null;
      target: string;
    }>
  >;
}>;

const index = (locale: NotificationLocale) => (locale === 'es' ? 1 : locale === 'pt' ? 2 : 0);

export function pmApprovalWord(
  locale: unknown,
  key: PmApprovalWordKey,
  params: Record<string, string | number> = {},
): string {
  return Object.entries(params).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    words[key][index(normalizeNotificationLocale(locale))] as string,
  );
}

function amountText(locale: NotificationLocale, amountMinor: number, currency: string): string {
  try {
    return formatPortalMoney(amountMinor, locale, currency);
  } catch {
    return `${amountMinor} ${currency}`;
  }
}

function dayText(locale: NotificationLocale, value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return value;
  return new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`));
}

/** "Ana Ruiz approved 3 hours entries (24:00 h) and 1 expense (45.00 USD)". */
export function pmApprovalTitle(localeInput: unknown, notice: PmApprovalNoticeView): string {
  const locale = normalizeNotificationLocale(localeInput);
  const parts: string[] = [];
  if (notice.timeCount > 0)
    parts.push(
      `${
        notice.timeCount === 1
          ? pmApprovalWord(locale, 'entriesOne')
          : pmApprovalWord(locale, 'entries', { count: notice.timeCount })
      } (${clockHoursFromMinutes(notice.minutes)} h)`,
    );
  if (notice.expenseCount > 0) {
    const amounts = notice.amounts
      .map((amount) => amountText(locale, amount.amountMinor, amount.currency))
      .join(' + ');
    parts.push(
      `${
        notice.expenseCount === 1
          ? pmApprovalWord(locale, 'expensesOne')
          : pmApprovalWord(locale, 'expenses', { count: notice.expenseCount })
      }${amounts ? ` (${amounts})` : ''}`,
    );
  }
  return pmApprovalWord(locale, 'approved', {
    name: notice.approverName || pmApprovalWord(locale, 'someone'),
    what: parts.join(pmApprovalWord(locale, 'and')),
  });
}

/** One line per record: "Mon, Dec 1 · Izac Andrade · 8:00 h · P-0042 Al Jomaih". */
export function pmApprovalLine(
  localeInput: unknown,
  record: PmApprovalNoticeView['records'][number],
): string {
  const locale = normalizeNotificationLocale(localeInput);
  const value =
    record.type === 'time'
      ? `${clockHoursFromMinutes(record.minutes ?? 0)} h`
      : amountText(locale, record.amountMinor ?? 0, record.currency ?? 'USD');
  return [
    dayText(locale, record.date),
    record.workerName,
    value,
    `${record.projectNumber} ${record.projectName}`.trim(),
  ]
    .filter(Boolean)
    .join(' · ');
}
