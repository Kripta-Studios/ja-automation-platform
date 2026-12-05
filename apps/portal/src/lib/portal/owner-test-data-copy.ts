import type { PortalLocale } from '$lib/portal-i18n';

/** "Delete test data" for the Owner (owner decision 2026-12-02): plain words, en/es/pt. */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  title: ['Delete test data', 'Eliminar datos de prueba', 'Excluir dados de teste'],
  intro: [
    'Only for records created to try the portal. They are deleted for good, with everything that depends on them. A record of what was deleted, by whom and why stays in the audit history.',
    'Solo para registros creados para probar el portal. Se eliminan para siempre, con todo lo que depende de ellos. En el historial de auditoría queda constancia de qué se eliminó, quién lo hizo y por qué.',
    'Somente para registros criados para testar o portal. São excluídos definitivamente, com tudo o que depende deles. O histórico de auditoria guarda o que foi excluído, por quem e por quê.',
  ],
  includeSources: [
    'Also delete the hours and expenses on this invoice',
    'Eliminar también las horas y gastos de esta factura',
    'Excluir também as horas e despesas desta fatura',
  ],
  includeSourcesHelp: [
    'Otherwise they stay and can be invoiced again.',
    'Si no, se conservan y se pueden volver a facturar.',
    'Caso contrário, permanecem e podem ser faturadas de novo.',
  ],
  onlyReimbursement: [
    'Remove only the recorded reimbursement (the expense stays, owed to the worker again)',
    'Quitar solo el reembolso registrado (el gasto se conserva y vuelve a estar pendiente de pago al trabajador)',
    'Remover só o reembolso registrado (a despesa permanece e volta a ficar pendente para o trabalhador)',
  ],
  review: ['Show what will be deleted', 'Ver qué se eliminará', 'Ver o que será excluído'],
  loading: ['Checking…', 'Comprobando…', 'Verificando…'],
  willDelete: ['This will be deleted', 'Se eliminará', 'Será excluído'],
  invoices: ['Invoices and credit notes', 'Facturas y notas de crédito', 'Faturas e notas de crédito'],
  payments: ['{count} payment(s) of {amount} and {reversals} reversal(s)', '{count} cobro(s) por {amount} y {reversals} reversión(es)', '{count} recebimento(s) de {amount} e {reversals} estorno(s)'],
  hours: ['Hours', 'Horas', 'Horas'],
  expenses: ['Expenses', 'Gastos', 'Despesas'],
  settlements: ['Worker pay settlements (with their payments)', 'Liquidaciones de pago a trabajadores (con sus pagos)', 'Acertos de pagamento de trabalhadores (com seus pagamentos)'],
  reimbursements: ['Recorded reimbursements', 'Reembolsos registrados', 'Reembolsos registrados'],
  released: [
    '{time} hour entries and {expenses} expenses stay and become not invoiced again.',
    '{time} registros de horas y {expenses} gastos se conservan y vuelven a quedar sin facturar.',
    '{time} registros de horas e {expenses} despesas permanecem e voltam a ficar sem faturar.',
  ],
  freed: [
    'Number {number} will be freed and can be used again.',
    'El número {number} quedará libre y se podrá volver a usar.',
    'O número {number} ficará livre e poderá ser usado de novo.',
  ],
  files: ['{count} stored file(s) (PDFs, receipts) will be removed.', 'Se borrarán {count} archivo(s) guardado(s) (PDF, recibos).', '{count} arquivo(s) armazenado(s) (PDFs, recibos) serão removidos.'],
  nothing: ['Nothing else depends on it.', 'Nada más depende de esto.', 'Nada mais depende disto.'],
  blocked: ['This cannot be deleted yet', 'Todavía no se puede eliminar', 'Ainda não pode ser excluído'],
  reason: ['Reason (optional, kept in the audit history)', 'Motivo (opcional, queda en el historial de auditoría)', 'Motivo (opcional, fica no histórico de auditoria)'],
  reasonPlaceholder: ['e.g. Created to try the portal', 'p. ej. Creado para probar el portal', 'ex.: Criado para testar o portal'],
  confirm: ['Type {word} to confirm', 'Escribe {word} para confirmar', 'Digite {word} para confirmar'],
  delete: ['Delete for good', 'Eliminar definitivamente', 'Excluir definitivamente'],
  deleting: ['Deleting…', 'Eliminando…', 'Excluindo…'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  done: ['Deleted. Taking you back…', 'Eliminado. Volviendo…', 'Excluído. Voltando…'],
  failed: ['Nothing was deleted.', 'No se eliminó nada.', 'Nada foi excluído.'],
  changed: [
    'What would be deleted changed. Review the list again.',
    'Lo que se eliminaría ha cambiado. Revisa la lista de nuevo.',
    'O que seria excluído mudou. Revise a lista de novo.',
  ],
  worker: ['Worker', 'Trabajador', 'Trabalhador'],
  reimbursed: ['reimbursed', 'reembolsado', 'reembolsado'],
  draft: ['draft', 'borrador', 'rascunho'],
} as const satisfies Record<string, Triple>;

const STATES: Readonly<Record<string, Triple>> = {
  draft: ['draft', 'borrador', 'rascunho'],
  approved: ['approved', 'aprobada', 'aprovada'],
  issued: ['issued', 'emitida', 'emitida'],
  sent: ['sent', 'enviada', 'enviada'],
  partially_paid: ['partially paid', 'cobrada en parte', 'parcialmente recebida'],
  paid: ['paid', 'cobrada', 'recebida'],
  overdue: ['overdue', 'vencida', 'vencida'],
  void: ['voided', 'anulada', 'anulada'],
  credited: ['credited', 'abonada', 'creditada'],
  superseded: ['replaced', 'sustituida', 'substituída'],
};

/** Invoice state in plain words ("issued" → "emitida"). */
export function ownerTestDataState(locale: PortalLocale, state: string): string {
  const words = STATES[state];
  return words ? words[locale === 'es' ? 1 : locale === 'pt' ? 2 : 0] : state.replace(/_/gu, ' ');
}

export type OwnerTestDataCopyKey = keyof typeof copy;

export function ownerTestDataText(
  locale: PortalLocale,
  key: OwnerTestDataCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
  return Object.entries(params).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    copy[key][index],
  );
}
