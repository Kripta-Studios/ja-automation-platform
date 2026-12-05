/**
 * R5 typed messages to workers (plan 10 section 5; texts plan 12 section 4.19, worker side).
 * Pure text: the inbox, Home and the e-mail copy all render a message from these strings, in
 * the reader's language, so the e-mail can never say something the app does not. No amount,
 * rate or link is ever part of a fixed text; the typed body is shown as plain text.
 */

export type WorkerMessageLocale = 'en' | 'es' | 'pt';
export type WorkerMessageTopic = 'hours' | 'expenses' | 'daily_report' | 'other';
export const WORKER_MESSAGE_TOPICS: readonly WorkerMessageTopic[] = [
  'hours',
  'expenses',
  'daily_report',
  'other',
];

type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  title: ['Message from {sender}', 'Mensaje de {sender}', 'Mensagem de {sender}'],
  actHours: ['Log hours', 'Registrar horas', 'Registrar horas'],
  actExpenses: ['Record expense', 'Registrar gasto', 'Registrar despesa'],
  actReport: ['Write daily report', 'Escribir informe diario', 'Escrever relatório diário'],
  actOpen: ['Open', 'Abrir', 'Abrir'],
  markDone: ['Mark as done', 'Marcar como hecho', 'Marcar como concluída'],
  emailSubject: [
    'J&A Automation: message about {topic}',
    'J&A Automation: mensaje sobre {topic}',
    'J&A Automation: mensagem sobre {topic}',
  ],
  emailFooter: [
    'Open the app to answer by sending what is missing.',
    'Abre la app para responder enviando lo que falta.',
    'Abra o app para responder enviando o que falta.',
  ],
  inboxEmpty: ['No messages.', 'No hay mensajes.', 'Não há mensagens.'],
  // Presets (plan 12, 4.19): in the worker's language. Plan 10 5.8 gives the variants without
  // a project.
  presetHours: [
    'Please send your hours for {days} on {project}.',
    'Por favor, envía tus horas del {days} en {project}.',
    'Por favor, envie suas horas de {days} em {project}.',
  ],
  presetHoursNoProject: [
    'Please send your hours for {days}.',
    'Envía tus horas de {days}.',
    'Envie suas horas de {days}.',
  ],
  presetExpenses: [
    'Please send your expenses and receipts for {project}.',
    'Por favor, envía tus gastos y recibos de {project}.',
    'Por favor, envie suas despesas e recibos de {project}.',
  ],
  presetReport: [
    'Please send the daily report for {days} on {project}.',
    'Por favor, envía el informe diario del {days} en {project}.',
    'Por favor, envie o relatório diário de {days} em {project}.',
  ],
  presetReportNoProject: [
    'Please send your daily report for {days}.',
    'Envía tu parte diario de {days}.',
    'Envie seu relatório diário de {days}.',
  ],
  // Topic names used in the e-mail subject (plan 12, 4.19 owner side `topic*`).
  topicHours: ['Hours', 'Horas', 'Horas'],
  topicExpenses: ['Expenses', 'Gastos', 'Despesas'],
  topicReport: ['Daily report', 'Informe diario', 'Relatório diário'],
  topicOther: ['Something else', 'Otra cosa', 'Outro assunto'],
  stDone: ['Done', 'Hecho', 'Concluída'],
} as const satisfies Record<string, Triple>;

export type WorkerMessageCopyKey = keyof typeof copy;
export const WORKER_MESSAGE_COPY_KEYS = Object.keys(copy) as WorkerMessageCopyKey[];

export function normalizeWorkerMessageLocale(value: unknown): WorkerMessageLocale {
  const language = typeof value === 'string' ? value.trim().toLowerCase().split('-')[0] : '';
  return language === 'es' || language === 'pt' ? language : 'en';
}

export function workerMessageText(
  locale: WorkerMessageLocale | string,
  key: WorkerMessageCopyKey,
  params: Record<string, string | number> = {},
): string {
  const normalized = normalizeWorkerMessageLocale(locale);
  const index = normalized === 'es' ? 1 : normalized === 'pt' ? 2 : 0;
  const text: string = copy[key][index];
  return Object.entries(params).reduce<string>(
    (out, [name, value]) => out.replaceAll(`{${name}}`, String(value)),
    text,
  );
}

const MONTH_LOCALE: Record<WorkerMessageLocale, string> = { en: 'en-GB', es: 'es-ES', pt: 'pt-BR' };

/** "21 Nov" or "21-24 Nov" / "30 Nov-2 Dec", in the reader's language (UTC calendar dates). */
export function workerMessageDays(
  locale: WorkerMessageLocale | string,
  from: string | null,
  to: string | null,
): string {
  if (!from) return '';
  const normalized = normalizeWorkerMessageLocale(locale);
  const format = (value: string, withMonth = true) =>
    new Intl.DateTimeFormat(MONTH_LOCALE[normalized], {
      timeZone: 'UTC',
      day: 'numeric',
      ...(withMonth ? { month: 'short' } : {}),
    })
      .format(new Date(`${value}T00:00:00.000Z`))
      .replace(/\.$/u, '')
      .replace(/ de /gu, ' ');
  if (!to || to === from) return format(from);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return `${format(from, !sameMonth)}-${format(to)}`;
}

export type WorkerMessageContent = Readonly<{
  topic: WorkerMessageTopic;
  projectName: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  body: string | null;
}>;

/** The fixed sentence for a topic, or null for "other" (only the typed text). */
export function workerMessageSentence(
  locale: WorkerMessageLocale | string,
  message: Pick<WorkerMessageContent, 'topic' | 'projectName' | 'dateFrom' | 'dateTo'>,
): string | null {
  const days = workerMessageDays(locale, message.dateFrom, message.dateTo);
  const project = message.projectName ?? '';
  if (message.topic === 'hours')
    return project
      ? workerMessageText(locale, 'presetHours', { days, project })
      : workerMessageText(locale, 'presetHoursNoProject', { days });
  if (message.topic === 'daily_report')
    return project
      ? workerMessageText(locale, 'presetReport', { days, project })
      : workerMessageText(locale, 'presetReportNoProject', { days });
  if (message.topic === 'expenses') return workerMessageText(locale, 'presetExpenses', { project });
  return null;
}

export function workerMessageTopicLabel(
  locale: WorkerMessageLocale | string,
  topic: WorkerMessageTopic,
): string {
  const key: WorkerMessageCopyKey =
    topic === 'hours'
      ? 'topicHours'
      : topic === 'expenses'
        ? 'topicExpenses'
        : topic === 'daily_report'
          ? 'topicReport'
          : 'topicOther';
  return workerMessageText(locale, key);
}

/** The action button the worker sees and the screen it opens. */
export function workerMessageAction(
  topic: WorkerMessageTopic,
  dateFrom: string | null,
): Readonly<{ key: WorkerMessageCopyKey; target: string }> {
  if (topic === 'hours')
    return {
      key: 'actHours',
      target: dateFrom ? `/app/time?day=${dateFrom}&focus=hours` : '/app/time',
    };
  if (topic === 'expenses') return { key: 'actExpenses', target: '/app/expenses' };
  if (topic === 'daily_report') return { key: 'actReport', target: '/app/reports?view=daily' };
  return { key: 'actOpen', target: '/app' };
}

export type WorkerMessageEmail = Readonly<{ subject: string; text: string }>;

/**
 * The exact e-mail copy of a message: subject from the catalogue (never from the typed text,
 * so no header can be injected), plain-text body with the fixed sentence, the typed text as
 * written and the footer. No amount, no link with a token.
 */
export function workerMessageEmail(
  locale: WorkerMessageLocale | string,
  message: WorkerMessageContent & { senderName: string },
): WorkerMessageEmail {
  const sentence = workerMessageSentence(locale, message);
  const parts = [
    workerMessageText(locale, 'title', { sender: message.senderName }),
    sentence,
    message.body,
    workerMessageText(locale, 'emailFooter'),
  ].filter((part): part is string => typeof part === 'string' && part.length > 0);
  return {
    subject: workerMessageText(locale, 'emailSubject', {
      topic: workerMessageTopicLabel(locale, message.topic),
    }),
    text: parts.join('\n\n'),
  };
}

/**
 * Typed text as stored: CRLF to LF, control characters other than LF and TAB removed, trimmed.
 * Length is counted in code points (as SQLite's length()), at most 500.
 */
export function normalizeWorkerMessageBody(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;
  const cleaned = value
    .replace(/\r\n?/gu, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/gu, '');
  const trimmed = cleaned.trim();
  return trimmed.length ? trimmed : null;
}

export const WORKER_MESSAGE_BODY_MAX = 500;
export const workerMessageBodyLength = (value: string): number => [...value].length;
