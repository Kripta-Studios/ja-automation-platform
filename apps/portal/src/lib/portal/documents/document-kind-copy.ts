/**
 * Copy for the document "Type" and "Work date" fields and the "Change type" form
 * (owner decision 2026-12-08: service reports are typed and dated so invoice emails can attach
 * the reports of what is billed). Tuples are en-US, es-ES, pt-BR.
 */
import type { PortalLocale } from '../../portal-i18n';

type Tuple = readonly [string, string, string];
const index = (locale: PortalLocale): 0 | 1 | 2 => (locale === 'es' ? 1 : locale === 'pt' ? 2 : 0);

/** Kinds offered in the upload and "Change type" forms, in display order. */
export const DOCUMENT_KIND_OPTIONS = [
  'service_report',
  'receipt',
  'plc_backup',
  'technical_document',
  'other',
] as const;
export type DocumentKindOption = (typeof DOCUMENT_KIND_OPTIONS)[number];

const COPY = {
  type: ['Type', 'Tipo', 'Tipo'],
  chooseType: ['Choose a type', 'Elige un tipo', 'Escolha um tipo'],
  kind_service_report: ['Service report', 'Informe de servicio', 'Relatório de serviço'],
  kind_receipt: ['Receipt', 'Recibo', 'Recibo'],
  kind_plc_backup: ['PLC / software backup', 'Copia PLC / software', 'Backup PLC / software'],
  kind_technical_document: [
    'Technical document or drawing',
    'Documento técnico o plano',
    'Documento técnico ou desenho',
  ],
  kind_other: ['Other', 'Otro', 'Outro'],
  otherLabel: ['Type name', 'Nombre del tipo', 'Nome do tipo'],
  otherPlaceholder: ['e.g. Site photo set', 'p. ej. Fotos de obra', 'ex.: Fotos da obra'],
  serviceReportHelp: [
    'A service report is attached to the invoice of the days it covers.',
    'El informe de servicio se adjunta a la factura de los días que cubre.',
    'O relatório de serviço é anexado à fatura dos dias que ele cobre.',
  ],
  workDate: ['Work date', 'Fecha de trabajo', 'Data do trabalho'],
  oneDay: ['One day', 'Un día', 'Um dia'],
  period: ['Several days', 'Varios días', 'Vários dias'],
  day: ['Day', 'Día', 'Dia'],
  from: ['From', 'Desde', 'De'],
  to: ['To', 'Hasta', 'Até'],
  linkTime: [
    'Link to my time entries of these days',
    'Vincular a mis horas de esos días',
    'Vincular às minhas horas desses dias',
  ],
  // "Change type" by the owner or finance on someone else's file: the hours linked are the
  // uploader's (browser check 2026-12-09), so the label names that person.
  linkTimeOf: [
    'Link to {name}’s time entries of these days',
    'Vincular a las horas de {name} de esos días',
    'Vincular às horas de {name} desses dias',
  ],
  linkTimeUploader: [
    'Link to the uploader’s time entries of these days',
    'Vincular a las horas de quien lo subió de esos días',
    'Vincular às horas de quem enviou desses dias',
  ],
  changeType: ['Change type', 'Cambiar tipo', 'Mudar tipo'],
  changeTypeTitle: ['Change type · {file}', 'Cambiar tipo · {file}', 'Mudar tipo · {file}'],
  changeTypeHelp: [
    'Only the type and work date change. The file itself stays exactly as uploaded, and the change is recorded in the audit history.',
    'Solo cambian el tipo y la fecha de trabajo. El archivo queda exactamente como se subió y el cambio se registra en el historial de auditoría.',
    'Só mudam o tipo e a data do trabalho. O arquivo fica exatamente como foi enviado e a mudança fica registrada no histórico de auditoria.',
  ],
  current: ['Now: {type}', 'Ahora: {type}', 'Agora: {type}'],
  linkedExpenseWarning: [
    'This file is the receipt of {count} expense(s) ({dates}). The expense keeps this file as its receipt and its invoice appendix still shows it.',
    'Este archivo es el recibo de {count} gasto(s) ({dates}). El gasto conserva este archivo como recibo y el anexo de su factura lo sigue mostrando.',
    'Este arquivo é o recibo de {count} despesa(s) ({dates}). A despesa mantém este arquivo como recibo e o anexo da fatura continua mostrando-o.',
  ],
  confirmLinkedExpense: [
    'I understand, change the type anyway',
    'Entendido, cambiar el tipo igualmente',
    'Entendi, mudar o tipo mesmo assim',
  ],
  reason: ['Reason (optional)', 'Motivo (opcional)', 'Motivo (opcional)'],
  save: ['Save type', 'Guardar tipo', 'Salvar tipo'],
  saved: ['Type saved: {type}', 'Tipo guardado: {type}', 'Tipo salvo: {type}'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  blocked_bound_elsewhere: [
    'This file belongs to a report, signature or close-out record; its type is set there.',
    'Este archivo pertenece a un informe, firma o cierre; su tipo se define allí.',
    'Este arquivo pertence a um relatório, assinatura ou encerramento; o tipo é definido lá.',
  ],
  blocked_linked_expense_owner_only: [
    'This file is an expense receipt. Ask the owner or finance to change its type.',
    'Este archivo es el recibo de un gasto. Pide al propietario o a Finanzas que cambien su tipo.',
    'Este arquivo é o recibo de uma despesa. Peça ao proprietário ou a Finanças para mudar o tipo.',
  ],
  blocked_not_yours: [
    'Only the person who uploaded this file, the owner or finance can change its type.',
    'Solo quien subió este archivo, el propietario o Finanzas pueden cambiar su tipo.',
    'Só quem enviou este arquivo, o proprietário ou Finanças podem mudar o tipo.',
  ],
  unavailable: [
    'This document is no longer available for a type change.',
    'Este documento ya no está disponible para cambiar su tipo.',
    'Este documento não está mais disponível para mudar o tipo.',
  ],
  workPeriod: ['Work {range}', 'Trabajo {range}', 'Trabalho {range}'],
  uploadServiceReport: [
    'Upload a service report',
    'Subir un informe de servicio',
    'Enviar um relatório de serviço',
  ],
  serviceReportHint: [
    'A service report is not a receipt. Upload it in Documents with its work date so it goes with the invoice.',
    'Un informe de servicio no es un recibo. Súbelo en Documentos con su fecha de trabajo para que acompañe la factura.',
    'Um relatório de serviço não é um recibo. Envie-o em Documentos com a data do trabalho para que acompanhe a fatura.',
  ],
} satisfies Record<string, Tuple>;

export type DocumentKindCopyKey = keyof typeof COPY;

export function documentKindCopy(
  locale: PortalLocale,
  key: DocumentKindCopyKey,
  values: Readonly<Record<string, string | number>> = {},
): string {
  return COPY[key][index(locale)].replace(/\{(\w+)\}/g, (match, name: string) =>
    values[name] === undefined ? match : String(values[name]),
  );
}

export function documentKindOptionText(locale: PortalLocale, kind: DocumentKindOption): string {
  return documentKindCopy(locale, `kind_${kind}`);
}

export function isDocumentKindOption(value: unknown): value is DocumentKindOption {
  return (
    typeof value === 'string' && (DOCUMENT_KIND_OPTIONS as readonly string[]).includes(value)
  );
}

const LOCALE_TAG: Record<PortalLocale, string> = { en: 'en-US', es: 'es-ES', pt: 'pt-BR' };

/** "3 Dec 2026" or "3–5 Dec 2026" for a work day or period; '' when there is none. */
export function workPeriodText(
  locale: PortalLocale,
  from: unknown,
  to: unknown,
): string {
  const start = typeof from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : '';
  if (!start) return '';
  const end = typeof to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(to) && to > start ? to : start;
  const format = new Intl.DateTimeFormat(LOCALE_TAG[locale], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const date = (value: string) => new Date(`${value}T00:00:00Z`);
  return end === start
    ? format.format(date(start))
    : format.formatRange(date(start), date(end));
}
