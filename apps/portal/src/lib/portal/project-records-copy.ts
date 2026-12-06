import type { PortalLocale } from '$lib/portal-i18n';
import { pluralKey } from './plural';

/**
 * Project Hours and Expenses tabs (plan 06 section 10, plan 12 section 4.14): record states,
 * the "By person" table and empty states. Same words on hours and expenses, en/es/pt.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  reviewWeek: ['Project week containing', 'Semana del proyecto que incluye', 'Semana do projeto que inclui'],
  showWeek: ['Show week', 'Ver semana', 'Ver semana'],
  clearCategory: ['All hour types','Todos los tipos de horas','Todos os tipos de horas'],
  matchedEntriesOne: ['{count} entry','{count} registro','{count} registo'],
  matchedEntries: ['{count} entries','{count} registros','{count} registos'],
  allDates: ['All dates', 'Todas las fechas', 'Todas as datas'],
  sendRecord: ['Send for approval', 'Enviar para aprobación', 'Enviar para aprovação'],
  sendReturned: ['Resubmit for approval', 'Volver a enviar para aprobación', 'Reenviar para aprovação'],
  sendPair: ['Send hours and linked meal for approval', 'Enviar horas y comida vinculada para aprobación', 'Enviar horas e refeição vinculada para aprovação'],
  recordSent: ['Sent for approval. Open Waiting to review it.', 'Enviado para aprobación. Abre En espera para revisarlo.', 'Enviado para aprovação. Abra Aguardando para revisar.'],
  sendFailed: ['Could not send. Open the record to check its current state, receipt and any corrections.', 'No se pudo enviar. Abre el registro y revisa su estado, el recibo y las correcciones pendientes.', 'Não foi possível enviar. Abra o registro para verificar o estado, o recibo e as correções pendentes.'],
  stNotSent: ['Not sent', 'Sin enviar', 'Não enviado'],
  stWaiting: ['Waiting', 'En espera', 'Aguardando'],
  stSentBack: ['Sent back', 'Devuelto', 'Devolvido'],
  stRejected: ['Rejected', 'Rechazado', 'Rejeitado'],
  hoursInvoiced: ['Hours invoiced', 'Horas facturadas', 'Horas faturadas'],
  hoursNotInvoiced: ['Hours not yet invoiced', 'Horas pendientes de facturar', 'Horas ainda não faturadas'],
  invoiceHours: ['Invoice selected hours ({count})', 'Facturar horas seleccionadas ({count})', 'Faturar horas selecionadas ({count})'],
  viewInvoice: ['Open invoice', 'Abrir factura', 'Abrir fatura'],
  stApproved: ['Approved', 'Aprobado', 'Aprovado'],
  stOnDraft: ['On a draft invoice', 'En borrador de factura', 'Em rascunho de fatura'],
  stInvoiced: ['Invoiced', 'Facturado', 'Faturado'],
  stSettled: ['Paid to the worker', 'Pagado al trabajador', 'Pago ao trabalhador'],
  stOutside: ['Invoiced outside', 'Facturado fuera', 'Faturado fora'],
  chipsLabel: [
    'Hours by status. Open to select and edit',
    'Horas por estado. Abre uno para marcarlas y cambiarlas.',
    'Horas por estado. Abra um para marcar e alterar.',
  ],
  byPerson: ['By person', 'Por persona', 'Por pessoa'],
  // R2 section 10: the full Hours and Expenses tabs (Owner/Finance).
  chipsLabelExpenses: [
    'Expenses by state. Open one to tick and change them.',
    'Gastos por estado. Abre uno para marcarlos y cambiarlos.',
    'Despesas por estado. Abra um para marcar e alterar.',
  ],
  flagsLabel: ['Also', 'Además', 'Também'],
  listEmpty: ['Nothing in "{state}".', 'No hay nada en «{state}».', 'Não há nada em "{state}".'],
  tabEmptyExpenses: [
    'No expenses on this project yet.',
    'Aún no hay gastos en este proyecto.',
    'Ainda não há despesas neste projeto.',
  ],
  colPerson: ['Person', 'Persona', 'Pessoa'],
  colDate: ['Date', 'Fecha', 'Data'],
  colHours: ['Hours', 'Horas', 'Horas'],
  colAmount: ['Amount', 'Importe', 'Valor'],
  colType: ['Type', 'Tipo', 'Tipo'],
  colState: ['State', 'Estado', 'Estado'],
  colActions: ['Actions', 'Acciones', 'Ações'],
  actEdit: ['Edit', 'Editar', 'Editar'],
  actOpen: ['Open', 'Abrir', 'Abrir'],
  selectRow: ['Select {name}, {date}', 'Seleccionar {name}, {date}', 'Selecionar {name}, {date}'],
  selectPage: ['Select this page', 'Seleccionar esta página', 'Selecionar esta página'],
  pagePrev: ['Previous', 'Anterior', 'Anterior'],
  pageNext: ['Next', 'Siguiente', 'Próxima'],
  pageOf: ['Page {page} of {pages}', 'Página {page} de {pages}', 'Página {page} de {pages}'],
  totalsLabel: ['Totals for this list', 'Totales de esta lista', 'Totais desta lista'],
  totalsHelp: [
    'Totals are never mixed between currencies.',
    'Los totales nunca mezclan monedas.',
    'Os totais nunca misturam moedas.',
  ],
  allPeople: ['Everyone', 'Todos', 'Todos'],
  tabEmptyHours: [
    'No hours on this project yet.',
    'Aún no hay horas en este proyecto.',
    'Ainda não há horas neste projeto.',
  ],
  // R2 follow-up (plan 06 §10.2 point 4): edit a row in place, without leaving the tab.
  editReceiptSource: ['Edit receipt', 'Editar recibo', 'Editar recibo'],
  editSheetTitle: ['Edit {name} · {date}', 'Editar {name} · {date}', 'Editar {name} · {date}'],
  editSheetLoading: ['Loading…', 'Cargando…', 'Carregando…'],
  editSheetFailed: [
    'This record could not be opened here. Open it on its own page.',
    'Este registro no se pudo abrir aquí. Ábrelo en su propia página.',
    'Este registro não pôde ser aberto aqui. Abra-o na própria página.',
  ],
  editSheetOpenPage: ['Open the full page', 'Abrir la página completa', 'Abrir a página completa'],
  editSheetClose: ['Close', 'Cerrar', 'Fechar'],
  editSheetSaved: [
    'Saved. The list is up to date.',
    'Guardado. La lista está al día.',
    'Salvo. A lista está atualizada.',
  ],
} as const satisfies Record<string, Triple>;

export type ProjectRecordsCopyKey = keyof typeof copy;
export const PROJECT_RECORDS_COPY_KEYS = Object.keys(copy) as ProjectRecordsCopyKey[];

export function projectRecordsText(
  locale: PortalLocale,
  key: ProjectRecordsCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
  const text: string =
    copy[pluralKey(locale, key, params, (candidate) => candidate in copy)][index];
  return Object.entries(params).reduce<string>(
    (out, [name, value]) => out.replaceAll(`{${name}}`, String(value)),
    text,
  );
}
