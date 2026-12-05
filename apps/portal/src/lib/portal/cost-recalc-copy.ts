import type { PortalLocale } from '$lib/portal-i18n';

/**
 * "Recalculate cost with today's rules" (plan 08 6.5; catalogue 12 money keys `costOld`,
 * `costFrozen`). The plan's own key table gives the button, confirmation body, done label
 * and "See the previous figure"; the rest follows the catalogue rules (a confirmation names
 * the thing and repeats the verb; a reason is "saved in the history"). en / es / pt.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  button: [
    "Recalculate cost with today's rules",
    'Recalcular el coste con las reglas de hoy',
    'Recalcular o custo com as regras de hoje',
  ],
  bulkButton: [
    "Recalculate cost with today's rules ({count})",
    'Recalcular el coste con las reglas de hoy ({count})',
    'Recalcular o custo com as regras de hoje ({count})',
  ],
  bulkIntro: [
    'Invoices with the cost frozen with the old rule: {count}',
    'Facturas con el coste fijado con la regla anterior: {count}',
    'Faturas com o custo fixado com a regra anterior: {count}',
  ],
  confirmTitle: [
    'Recalculate the cost of invoice {number}?',
    '¿Recalcular el coste de la factura {number}?',
    'Recalcular o custo da fatura {number}?',
  ],
  confirmTitleBulk: [
    'Recalculate the cost of {count} invoices?',
    '¿Recalcular el coste de {count} facturas?',
    'Recalcular o custo de {count} faturas?',
  ],
  confirmBody: [
    'Cost goes from {old} to {new}. The invoice itself does not change.',
    'El coste pasa de {old} a {new}. La factura no cambia.',
    'O custo passa de {old} para {new}. A fatura não muda.',
  ],
  confirmBodyBulk: [
    'Only the internal cost changes. The invoices, their amounts and their PDFs do not change.',
    'Solo cambia el coste interno. Las facturas, sus importes y sus PDF no cambian.',
    'Só muda o custo interno. As faturas, seus valores e seus PDFs não mudam.',
  ],
  profitLine: [
    'Profit {old} -> {new} · Margin {oldPct} -> {newPct}',
    'Ganancia {old} -> {new} · Margen {oldPct} -> {newPct}',
    'Lucro {old} -> {new} · Margem {oldPct} -> {newPct}',
  ],
  colInvoice: ['Invoice', 'Factura', 'Fatura'],
  colOld: ['Cost now', 'Coste actual', 'Custo atual'],
  colNew: ["With today's rules", 'Con las reglas de hoy', 'Com as regras de hoje'],
  overheadNote: [
    'Overhead {amount}, shown apart (not in the cost above).',
    'Gastos generales {amount}, aparte (no incluidos en el coste de arriba).',
    'Custos indiretos {amount}, à parte (fora do custo acima).',
  ],
  noPayNote: [
    '{count} records have no pay set. They count as 0.',
    '{count} registros no tienen pago definido. Cuentan como 0.',
    '{count} registros não têm pagamento definido. Contam como 0.',
  ],
  unconvertedNote: [
    '{count} amounts have no exchange rate. The cost stays incomplete.',
    '{count} importes no tienen tipo de cambio. El coste queda incompleto.',
    '{count} valores não têm taxa de câmbio. O custo fica incompleto.',
  ],
  incomplete: ['not complete', 'incompleto', 'incompleto'],
  reason: ['Reason (optional, saved in the history)', 'Motivo (opcional, queda en el historial)', 'Motivo (opcional, fica no histórico)'],
  reasonEmpty: [
    'Write why you recalculate the cost.',
    'Escribe por qué recalculas el coste.',
    'Escreva por que você recalcula o custo.',
  ],
  confirmYes: ['Recalculate the cost', 'Recalcular el coste', 'Recalcular o custo'],
  confirmNo: ['Keep the current cost', 'Mantener el coste actual', 'Manter o custo atual'],
  working: ['Recalculating…', 'Recalculando…', 'Recalculando…'],
  loading: ['Loading…', 'Cargando…', 'Carregando…'],
  loadFailed: ['Could not load.', 'No se pudo cargar.', 'Não foi possível carregar.'],
  failed: [
    'The cost could not be recalculated. Nothing changed.',
    'No se pudo recalcular el coste. No cambió nada.',
    'Não foi possível recalcular o custo. Nada mudou.',
  ],
  done: ['Cost recalculated on {date}', 'Coste recalculado el {date}', 'Custo recalculado em {date}'],
  bulkDone: [
    '{done} recalculated · {skipped} left as they were',
    '{done} recalculadas · {skipped} sin cambios',
    '{done} recalculadas · {skipped} sem mudança',
  ],
  seePrevious: ['See the previous figure', 'Ver la cifra anterior', 'Ver o valor anterior'],
  hidePrevious: ['Hide the previous figure', 'Ocultar la cifra anterior', 'Ocultar o valor anterior'],
  previousLine: [
    '{date}: {old} -> {new} · {reason}',
    '{date}: {old} -> {new} · {reason}',
    '{date}: {old} -> {new} · {reason}',
  ],
  blockFrozen: [
    "Issued with today's rules. Nothing to recalculate.",
    'Emitida con las reglas de hoy. No hay nada que recalcular.',
    'Emitida com as regras de hoje. Nada a recalcular.',
  ],
  blockNotIssued: [
    'Only an issued invoice has a frozen cost.',
    'Solo una factura emitida tiene coste fijado.',
    'Só uma fatura emitida tem custo fixado.',
  ],
  blockNoRecords: [
    'No hours or expenses on this invoice.',
    'Esta factura no tiene horas ni gastos.',
    'Esta fatura não tem horas nem despesas.',
  ],
  blockSchema: [
    'This needs the database update of the finance release.',
    'Hace falta la actualización de la base de datos de la versión de finanzas.',
    'É preciso a atualização do banco de dados da versão de finanças.',
  ],
  close: ['Close', 'Cerrar', 'Fechar'],
} as const satisfies Record<string, Triple>;

export type CostRecalcCopyKey = keyof typeof copy;

export function costRecalcText(
  locale: PortalLocale | string | undefined,
  key: CostRecalcCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
  return Object.entries(params).reduce<string>(
    (out, [name, value]) => out.replaceAll(`{${name}}`, String(value)),
    copy[key][index],
  );
}

export function costRecalcBlockKey(block: string | null | undefined): CostRecalcCopyKey | null {
  if (block === 'frozen_at_issue') return 'blockFrozen';
  if (block === 'not_issued') return 'blockNotIssued';
  if (block === 'no_records') return 'blockNoRecords';
  if (block === 'schema') return 'blockSchema';
  return null;
}

/** One idempotency key per opened confirmation (a retry of the same click reuses it). */
export function costRecalcRequestKey(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`.replace(/[^A-Za-z0-9:_.-]/gu, '').slice(0, 100);
}

/** True when the ledger row shows a cost written by a recalculation (revision 2 or more). */
export function costWasRecalculated(row: Record<string, unknown> | null | undefined): boolean {
  return row?.costBasis === 'pay' && Number(row?.costRevision ?? 0) > 1;
}

/** Invoices the action is offered on: old-rule cost, or already recalculated (again). */
export function costRecalcOffered(row: Record<string, unknown> | null | undefined): boolean {
  return row?.costBasis === 'old_rule' || costWasRecalculated(row);
}
