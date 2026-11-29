/**
 * Owner Worker pay review and its printed report (review 2026-11-29 items 7, 8, 24).
 * [en-US, es-ES, pt-BR]. The printed report is the document the owner hands to the
 * worker, so every value on it (states, categories) is in the page language.
 */
type CopyValue = readonly [string, string, string];

const copy = {
  awaitingClassification: [
    'Awaiting finance classification · estimate at the receipt amount',
    'Pendiente de clasificar por Finanzas · estimado al importe del recibo',
    'Aguardando classificação de Finanças · estimativa pelo valor do recibo',
  ],
  outstandingEstimate: [
    'Includes expenses finance has not classified yet, at their receipt amount (estimate).',
    'Incluye gastos que Finanzas aún no ha clasificado, al importe del recibo (estimado).',
    'Inclui despesas que Finanças ainda não classificou, pelo valor do recibo (estimativa).',
  ],
  scrollHint: [
    'Scroll horizontally to review all columns.',
    'Desplázate horizontalmente para ver todas las columnas.',
    'Role horizontalmente para ver todas as colunas.',
  ],
  reportTitle: [
    'Worker pay statement',
    'Extracto de pago del trabajador',
    'Extrato de pagamento do trabalhador',
  ],
  reportWorker: ['Worker', 'Trabajador', 'Trabalhador'],
  reportPeriod: ['Period', 'Período', 'Período'],
  reportPrinted: ['Printed on {date}', 'Impreso el {date}', 'Impresso em {date}'],
  reportEstimates: [
    'Pay amounts are estimates from approved records until paid. A reviewed settlement is not proof of payment.',
    'Los importes de pago son estimaciones de los registros aprobados hasta que se pagan. Una liquidación revisada no es prueba de pago.',
    'Os valores de pagamento são estimativas dos registros aprovados até serem pagos. Um acerto revisado não é prova de pagamento.',
  ],
  summaryTitle: ['Summary', 'Resumen', 'Resumo'],
  summaryCurrency: ['Currency', 'Moneda', 'Moeda'],
  summaryHours: ['Approved hours', 'Horas aprobadas', 'Horas aprovadas'],
  summaryPay: ['Pay (approved)', 'Pago (aprobado)', 'Pagamento (aprovado)'],
  summaryPending: [
    'Pay waiting for approval',
    'Pago pendiente de aprobación',
    'Pagamento aguardando aprovação',
  ],
  summaryRefunds: ['Expense refunds', 'Reembolsos de gastos', 'Reembolsos de despesas'],
  summaryPaid: ['Paid', 'Pagado', 'Pago'],
  summaryToPay: ['Still to pay', 'Pendiente de pagar', 'Ainda a pagar'],
  missingRules: [
    '{count} time record(s) have no pay rule, so they are not in the pay above. Add the person’s rate.',
    '{count} registro(s) de horas no tienen regla de pago, así que no están en el pago de arriba. Añade la tarifa de la persona.',
    '{count} registro(s) de horas não têm regra de pagamento, então não estão no pagamento acima. Adicione a tarifa da pessoa.',
  ],
  missingRulesLink: ['Open rates', 'Abrir tarifas', 'Abrir tarifas'],
  // Settlement payment states and reimbursement states (raw codes before).
  payment_reviewed: [
    'Reviewed, not scheduled',
    'Revisada, sin programar',
    'Revisado, não agendado',
  ],
  payment_scheduled: ['Scheduled', 'Programado', 'Agendado'],
  payment_partially_paid: ['Partly paid', 'Pagado en parte', 'Pago em parte'],
  payment_paid: ['Paid', 'Pagado', 'Pago'],
  refund_pending: ['Not scheduled yet', 'Sin programar', 'Não agendado'],
  refund_scheduled: ['Scheduled', 'Programado', 'Agendado'],
  refund_reimbursed: ['Paid back', 'Reembolsado', 'Reembolsado'],
} satisfies Record<string, CopyValue>;

export type WorkerPayCopyKey = keyof typeof copy;

function localeIndex(locale: string | undefined): 0 | 1 | 2 {
  return locale?.startsWith('es') ? 1 : locale?.startsWith('pt') ? 2 : 0;
}

export function workerPayCopy(
  locale: string | undefined,
  key: WorkerPayCopyKey,
  params: Record<string, string | number> = {},
): string {
  let value: string = copy[key][localeIndex(locale)] ?? copy[key][0];
  for (const [name, replacement] of Object.entries(params))
    value = value.replaceAll(`{${name}}`, String(replacement));
  return value;
}

/** A settlement payment state (reviewed / scheduled / partially_paid / paid) in words. */
export function paymentStateText(locale: string | undefined, state: unknown): string {
  const key = `payment_${String(state ?? '')}`;
  return key in copy ? workerPayCopy(locale, key as WorkerPayCopyKey) : String(state ?? '—');
}

/** An expense reimbursement state (pending / scheduled / reimbursed) in words. */
export function refundStateText(locale: string | undefined, state: unknown): string {
  const key = `refund_${String(state ?? '')}`;
  return key in copy ? workerPayCopy(locale, key as WorkerPayCopyKey) : String(state ?? '—');
}
