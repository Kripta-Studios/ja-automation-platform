import type { PortalLocale } from '$lib/portal-i18n';
import { isPluralOne } from './plural';

/**
 * Hours overview list: select approved hours and change them in one step (owner request
 * 2026-12-04, BBS Mexico: 16 h invoiced outside the platform kept showing as "Ready to
 * invoice"). Outcome words, en/es/pt. A "<key>One" entry is the singular text, used when
 * `count` is 1.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  statusInvoicedOutside: ['Invoiced outside', 'Facturado fuera', 'Faturado fora'],
  hintOwner: [
    'Tick the hours you want to change.',
    'Marca las horas que quieras cambiar.',
    'Marque as horas que você quer alterar.',
  ],
  hintFinance: [
    'Tick the hours that were already invoiced outside the platform.',
    'Marca las horas que ya se facturaron fuera de la plataforma.',
    'Marque as horas que já foram faturadas fora da plataforma.',
  ],
  selectPage: [
    'Select all on this page ({count})',
    'Seleccionar todo en esta página ({count})',
    'Selecionar tudo nesta página ({count})',
  ],
  selectAllMatching: [
    'Select all {count} that match',
    'Seleccionar los {count} que coinciden',
    'Selecionar os {count} que correspondem',
  ],
  selectAllMatchingOne: [
    'Select the 1 that matches',
    'Seleccionar el único que coincide',
    'Selecionar o único que corresponde',
  ],
  tooMany: [
    'More than 200 entries. Narrow the period to select them all.',
    'Más de 200 entradas. Acorta el período para seleccionarlas todas.',
    'Mais de 200 entradas. Reduza o período para selecionar todas.',
  ],
  blockedCount: [
    "{count} entries can't be changed here",
    '{count} entradas no se pueden cambiar aquí',
    '{count} entradas não podem ser alteradas aqui',
  ],
  blockedCountOne: [
    "1 entry can't be changed here",
    '1 entrada no se puede cambiar aquí',
    '1 entrada não pode ser alterada aqui',
  ],
  selectRow: [
    'Select {date}, {worker}, {hours} h',
    'Seleccionar {date}, {worker}, {hours} h',
    'Selecionar {date}, {worker}, {hours} h',
  ],
  tagOutside: [
    'Invoiced outside · {reference}',
    'Facturado fuera · {reference}',
    'Faturado fora · {reference}',
  ],
  tagOutsideNoReference: ['Invoiced outside', 'Facturado fuera', 'Faturado fora'],
  // Glossary (plan 12, 1.2): "Not billed", never "Non-billable" (renamed from "Not billable").
  tagNotBillable: ['Not billed', 'No se factura', 'Não faturado'],
  emptyUnbilled: [
    'No hours waiting to be invoiced here.',
    'No hay horas pendientes de facturar aquí.',
    'Não há horas aguardando faturamento aqui.',
  ],
  emptyOutside: [
    'No hours marked as invoiced outside in this period.',
    'No hay horas marcadas como facturadas fuera en este período.',
    'Não há horas marcadas como faturadas fora neste período.',
  ],
  barRegion: ['Selected hours', 'Horas seleccionadas', 'Horas selecionadas'],
  projectsCount: ['{n} projects', '{n} proyectos', '{n} projetos'],
  changeThese: ['Change these hours', 'Cambiar estas horas', 'Alterar estas horas'],
  clearSelection: ['Clear selection', 'Quitar la selección', 'Limpar a seleção'],
  sheetTitle: [
    'Change {count} entries · {hours} h',
    'Cambiar {count} entradas · {hours} h',
    'Alterar {count} entradas · {hours} h',
  ],
  sheetTitleOne: [
    'Change 1 entry · {hours} h',
    'Cambiar 1 entrada · {hours} h',
    'Alterar 1 entrada · {hours} h',
  ],
  close: ['Close', 'Cerrar', 'Fechar'],
  whatChange: ['What needs to change?', '¿Qué hay que cambiar?', 'O que precisa mudar?'],
  outcomeMark: ['Already invoiced outside', 'Ya facturado fuera', 'Já faturado fora'],
  outcomeMarkHelp: [
    'The client was already charged for these hours outside the platform.',
    'Al cliente ya se le cobraron estas horas fuera de la plataforma.',
    'O cliente já foi cobrado por estas horas fora da plataforma.',
  ],
  outcomeRevert: ['Make billable again', 'Volver a facturable', 'Tornar faturável novamente'],
  outcomeRevertHelp: [
    'They were marked as invoiced outside, but the client still has to be charged here.',
    'Se marcaron como facturadas fuera, pero al cliente aún hay que cobrárselas aquí.',
    'Foram marcadas como faturadas fora, mas o cliente ainda precisa ser cobrado aqui.',
  ],
  outcomeReopen: ['Send back to worker', 'Devolver al trabajador', 'Devolver ao trabalhador'],
  outcomeReopenHelp: [
    'The worker fixes the hours and sends them for approval again.',
    'El trabajador corrige las horas y las vuelve a enviar para aprobar.',
    'O trabalhador corrige as horas e as envia novamente para aprovação.',
  ],
  outcomeDelete: ['Delete', 'Eliminar', 'Excluir'],
  outcomeDeleteHelp: [
    'These hours should not exist at all.',
    'Estas horas no deberían existir.',
    'Estas horas não deveriam existir.',
  ],
  outcomePartial: [
    "{count} of the selected entries can't do this",
    '{count} de las entradas seleccionadas no lo permiten',
    '{count} das entradas selecionadas não permitem isso',
  ],
  outcomePartialOne: [
    "1 of the selected entries can't do this",
    '1 de las entradas seleccionadas no lo permite',
    '1 das entradas selecionadas não permite isso',
  ],
  untick: ['Untick these', 'Desmarcar estos', 'Desmarcar estes'],
  selectedEntries: ['Selected entries', 'Entradas seleccionadas', 'Entradas selecionadas'],
  why: ['Why', 'Motivo', 'Motivo'],
  presetMarkOutside: [
    'Invoiced to the client outside the platform',
    'Facturado al cliente fuera de la plataforma',
    'Faturado ao cliente fora da plataforma',
  ],
  presetMarkElsewhere: [
    'Billed through another project or system',
    'Facturado con otro proyecto u otro sistema',
    'Faturado por outro projeto ou sistema',
  ],
  presetMarkNoCharge: [
    'Agreed not to bill the client',
    'Se acordó no facturar al cliente',
    'Foi combinado não faturar o cliente',
  ],
  presetRevertMistake: ['Marked by mistake', 'Marcado por error', 'Marcado por engano'],
  presetRevertCancelled: [
    'Outside invoice was cancelled',
    'La factura externa se anuló',
    'A fatura externa foi cancelada',
  ],
  presetDeleteDuplicate: ['Duplicate entry', 'Entrada duplicada', 'Entrada duplicada'],
  presetDeleteMistake: ['Entered by mistake', 'Registrada por error', 'Registrada por engano'],
  presetDeleteTest: ['Test data', 'Datos de prueba', 'Dados de teste'],
  presetReopenHours: [
    'Wrong hours entered',
    'Se registraron horas incorrectas',
    'Foram registradas horas erradas',
  ],
  presetReopenDate: ['Wrong date or category', 'Fecha o tipo incorrectos', 'Data ou tipo errados'],
  presetOther: ['Other', 'Otro', 'Outro'],
  otherLabel: ['Describe the reason', 'Describe el motivo', 'Descreva o motivo'],
  otherHint: [
    'Between 3 and 2000 characters.',
    'Entre 3 y 2000 caracteres.',
    'Entre 3 e 2000 caracteres.',
  ],
  reasonMissing: [
    'Choose a reason or describe it (at least 3 characters).',
    'Elige un motivo o descríbelo (al menos 3 caracteres).',
    'Escolha um motivo ou descreva-o (pelo menos 3 caracteres).',
  ],
  reference: [
    'External invoice number (optional)',
    'Número de la factura externa (opcional)',
    'Número da fatura externa (opcional)',
  ],
  effectMark: [
    'They leave Ready to invoice and cannot be added to an invoice here. Workers keep the hours for pay.',
    'Salen de Listo para facturar y no se pueden añadir a una factura aquí. Los trabajadores conservan las horas para su pago.',
    'Saem de Pronto para faturar e não podem ser adicionadas a uma fatura aqui. Os trabalhadores mantêm as horas para o pagamento.',
  ],
  effectRevert: [
    'These hours return to Ready to invoice. Continue only if the outside invoice did not charge the client for them.',
    'Estas horas vuelven a Listo para facturar. Continúa solo si la factura externa no se las cobró al cliente.',
    'Estas horas voltam para Pronto para faturar. Continue apenas se a fatura externa não as cobrou do cliente.',
  ],
  effectReopen: [
    'The hours go back to draft so the worker can fix and resubmit them. They stop counting for pay until approved again. This cannot be undone here.',
    'Las horas vuelven a borrador para que el trabajador las corrija y las reenvíe. Dejan de contar para el pago hasta que se aprueben de nuevo. Esto no se puede deshacer aquí.',
    'As horas voltam para rascunho para o trabalhador corrigir e reenviar. Deixam de contar para o pagamento até serem aprovadas de novo. Isto não pode ser desfeito aqui.',
  ],
  effectDelete: [
    'The workers lose these hours for pay and reports. This cannot be undone.',
    'Los trabajadores pierden estas horas para su pago e informes. Esto no se puede deshacer.',
    'Os trabalhadores perdem estas horas para pagamento e relatórios. Isto não pode ser desfeito.',
  ],
  deleteTip: [
    'Only billed somewhere else? Use Already invoiced outside instead',
    '¿Solo se facturaron en otro lugar? Usa Ya facturado fuera',
    'Só foram faturadas em outro lugar? Use Já faturado fora',
  ],
  ackDelete: [
    'I understand the workers lose these hours for pay and reports.',
    'Entiendo que los trabajadores pierden estas horas para su pago e informes.',
    'Entendo que os trabalhadores perdem estas horas para pagamento e relatórios.',
  ],
  ackReopen: [
    'I understand these hours go back to draft and stop counting for pay.',
    'Entiendo que estas horas vuelven a borrador y dejan de contar para el pago.',
    'Entendo que estas horas voltam para rascunho e deixam de contar para o pagamento.',
  ],
  ackMissing: [
    'Tick the box to confirm.',
    'Marca la casilla para confirmar.',
    'Marque a caixa para confirmar.',
  ],
  capOwner: [
    'Delete and Send back to worker work on up to 50 entries at a time. Untick some entries to continue.',
    'Eliminar y Devolver al trabajador admiten hasta 50 entradas a la vez. Desmarca algunas para continuar.',
    'Excluir e Devolver ao trabalhador aceitam até 50 entradas por vez. Desmarque algumas para continuar.',
  ],
  capAll: [
    'Up to 200 entries can be changed at a time. Untick some entries to continue.',
    'Se pueden cambiar hasta 200 entradas a la vez. Desmarca algunas para continuar.',
    'É possível alterar até 200 entradas por vez. Desmarque algumas para continuar.',
  ],
  back: ['Back', 'Volver', 'Voltar'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  confirmMark: [
    'Remove {hours} h from billing',
    'Quitar {hours} h de facturación',
    'Retirar {hours} h do faturamento',
  ],
  confirmRevert: [
    'Make {count} entries billable again',
    'Volver a facturables {count} entradas',
    'Tornar {count} entradas faturáveis novamente',
  ],
  confirmRevertOne: [
    'Make 1 entry billable again',
    'Volver a facturable 1 entrada',
    'Tornar 1 entrada faturável novamente',
  ],
  confirmReopen: [
    'Send back {count} entries',
    'Devolver {count} entradas',
    'Devolver {count} entradas',
  ],
  confirmReopenOne: ['Send back 1 entry', 'Devolver 1 entrada', 'Devolver 1 entrada'],
  confirmDelete: [
    'Delete {count} entries',
    'Eliminar {count} entradas',
    'Excluir {count} entradas',
  ],
  confirmDeleteOne: ['Delete 1 entry', 'Eliminar 1 entrada', 'Excluir 1 entrada'],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  // R2 follow-up (plan 06 §5.5, catalogue 4.15): bulk "Edit hours", one change for every row.
  outcomeEdit: ['Edit hours', 'Editar horas', 'Editar horas'],
  outcomeEditHelp: [
    'Change one thing for all selected rows.',
    'Cambia una cosa en todas las filas seleccionadas.',
    'Altere uma coisa em todas as linhas selecionadas.',
  ],
  editKindCategory: ['Change the type', 'Cambiar el tipo', 'Alterar o tipo'],
  editKindMinutes: ['Set the hours', 'Fijar las horas', 'Definir as horas'],
  editKindAdd: ['Add or remove hours', 'Sumar o restar horas', 'Somar ou subtrair horas'],
  editNewType: ['New type', 'Tipo nuevo', 'Novo tipo'],
  editTypeRegular: ['Work', 'Trabajo', 'Trabalho'],
  editTypeOvertime: ['Overtime', 'Horas extra', 'Horas extras'],
  editTypeTravel: ['Travel', 'Viaje', 'Viagem'],
  editTypeStandby: ['Standby', 'Guardia', 'Sobreaviso'],
  editHoursLabel: [
    'Hours for each row (for example 8 or 7:30)',
    'Horas de cada fila (por ejemplo 8 o 7:30)',
    'Horas de cada linha (por exemplo 8 ou 7:30)',
  ],
  editAddLabel: [
    'Hours to add to each row (put - in front to remove, for example -0:30)',
    'Horas que se suman a cada fila (pon - delante para restar, por ejemplo -0:30)',
    'Horas a somar em cada linha (coloque - na frente para subtrair, por exemplo -0:30)',
  ],
  editHoursInvalid: [
    'Enter hours greater than 0 and no more than 24.',
    'Introduce horas mayores que 0 y no más de 24.',
    'Informe horas maiores que 0 e no máximo 24.',
  ],
  editAddInvalid: [
    'Add or remove between 1 minute and 10 hours.',
    'Suma o resta entre 1 minuto y 10 horas.',
    'Some ou subtraia entre 1 minuto e 10 horas.',
  ],
  effectEdit: [
    'Each row is checked like a single edit. When the hours change, start, end and break times are cleared. Rows that are waiting stay waiting; approved rows stay approved.',
    'Cada fila se revisa como una edición suelta. Si cambian las horas, se borran la hora de inicio, fin y pausa. Las filas en espera siguen en espera; las aprobadas siguen aprobadas.',
    'Cada linha é verificada como uma edição avulsa. Se as horas mudam, início, fim e pausa são apagados. Linhas aguardando continuam aguardando; aprovadas continuam aprovadas.',
  ],
  presetEditType: ['Wrong type of hours', 'Tipo de horas equivocado', 'Tipo de horas errado'],
  presetEditHours: [
    'Wrong number of hours',
    'Número de horas equivocado',
    'Número de horas errado',
  ],
  confirmEdit: ['Edit {count} entries', 'Editar {count} entradas', 'Editar {count} entradas'],
  confirmEditOne: ['Edit 1 entry', 'Editar 1 entrada', 'Editar 1 entrada'],
  doneEdit: [
    'Done: {count} changed ({hours} h).',
    'Hecho: {count} cambiados ({hours} h).',
    'Feito: {count} alterados ({hours} h).',
  ],
  doneEditOne: [
    'Done: 1 changed ({hours} h).',
    'Hecho: 1 cambiado ({hours} h).',
    'Feito: 1 alterado ({hours} h).',
  ],
  extendBulk: [
    'Extend the assignments and continue',
    'Ampliar las asignaciones y continuar',
    'Estender as atribuições e continuar',
  ],
  extendBulkHelp: [
    'Rates and extras follow the assignment. The assignments are extended to these days in the same step and the people are notified.',
    'Las tarifas y los extras siguen a la asignación. Las asignaciones se amplían a estos días en el mismo paso y se avisa a las personas.',
    'As tarifas e os extras seguem a atribuição. As atribuições são estendidas a estes dias no mesmo passo e as pessoas são avisadas.',
  ],
  draftContinue: [
    'Change and take off the draft',
    'Cambiar y quitar del borrador',
    'Alterar e tirar do rascunho',
  ],
  draftContinueHelp: [
    'They are on draft invoices {labels}. They come off the drafts in the same step.',
    'Están en los borradores de factura {labels}. Se quitan de los borradores en el mismo paso.',
    'Estão nos rascunhos de fatura {labels}. Saem dos rascunhos no mesmo passo.',
  ],
  doneMark: [
    '{count} entries ({hours} h) marked as invoiced outside.',
    '{count} entradas ({hours} h) marcadas como facturadas fuera.',
    '{count} entradas ({hours} h) marcadas como faturadas fora.',
  ],
  doneMarkOne: [
    '1 entry ({hours} h) marked as invoiced outside.',
    '1 entrada ({hours} h) marcada como facturada fuera.',
    '1 entrada ({hours} h) marcada como faturada fora.',
  ],
  doneMarkReference: [
    '{count} entries ({hours} h) marked as invoiced outside · {reference}.',
    '{count} entradas ({hours} h) marcadas como facturadas fuera · {reference}.',
    '{count} entradas ({hours} h) marcadas como faturadas fora · {reference}.',
  ],
  doneMarkReferenceOne: [
    '1 entry ({hours} h) marked as invoiced outside · {reference}.',
    '1 entrada ({hours} h) marcada como facturada fuera · {reference}.',
    '1 entrada ({hours} h) marcada como faturada fora · {reference}.',
  ],
  doneRevert: [
    '{count} entries ({hours} h) are billable again.',
    '{count} entradas ({hours} h) vuelven a ser facturables.',
    '{count} entradas ({hours} h) voltaram a ser faturáveis.',
  ],
  doneRevertOne: [
    '1 entry ({hours} h) is billable again.',
    '1 entrada ({hours} h) vuelve a ser facturable.',
    '1 entrada ({hours} h) voltou a ser faturável.',
  ],
  doneReopen: [
    '{count} entries ({hours} h) sent back to the worker.',
    '{count} entradas ({hours} h) devueltas al trabajador.',
    '{count} entradas ({hours} h) devolvidas ao trabalhador.',
  ],
  doneReopenOne: [
    '1 entry ({hours} h) sent back to the worker.',
    '1 entrada ({hours} h) devuelta al trabajador.',
    '1 entrada ({hours} h) devolvida ao trabalhador.',
  ],
  doneDelete: [
    '{count} entries ({hours} h) deleted.',
    '{count} entradas ({hours} h) eliminadas.',
    '{count} entradas ({hours} h) excluídas.',
  ],
  doneDeleteOne: [
    '1 entry ({hours} h) deleted.',
    '1 entrada ({hours} h) eliminada.',
    '1 entrada ({hours} h) excluída.',
  ],
  undo: ['Undo', 'Deshacer', 'Desfazer'],
  undoing: ['Undoing…', 'Deshaciendo…', 'Desfazendo…'],
  seeThem: ['See them', 'Verlas', 'Ver as horas'],
  undone: [
    'Undone. {hours} h are back in Ready to invoice.',
    'Deshecho. {hours} h vuelven a Listo para facturar.',
    'Desfeito. {hours} h voltaram para Pronto para faturar.',
  ],
  undoReason: [
    'Undo: marked as invoiced outside by mistake',
    'Deshacer: marcado como facturado fuera por error',
    'Desfazer: marcado como faturado fora por engano',
  ],
  undoFailed: [
    'The undo could not be saved. Nothing changed. Use Make billable again on these hours.',
    'No se pudo deshacer. No cambió nada. Usa Volver a facturable en estas horas.',
    'Não foi possível desfazer. Nada mudou. Use Tornar faturável novamente nestas horas.',
  ],
  blockedTitle: [
    '{count} of {total} cannot be changed',
    '{count} de {total} no se pueden cambiar',
    '{count} de {total} não podem ser alterados',
  ],
  blockedTitleOne: [
    '1 of {total} cannot be changed',
    '1 de {total} no se puede cambiar',
    '1 de {total} não pode ser alterado',
  ],
  nothingChanged: ['Nothing was changed.', 'No se cambió nada.', 'Nada foi alterado.'],
  blockedFixHint: [
    'Untick these to apply the change to the others, or fix them first.',
    'Desmarca estos para aplicar el cambio a los demás, o corrígelos antes.',
    'Desmarque estes para aplicar a alteração aos outros, ou corrija-os antes.',
  ],
  selected: [
    '{count} selected · {hours} h',
    '{count} seleccionados · {hours} h',
    '{count} selecionados · {hours} h',
  ],
  selectedOne: [
    '1 selected · {hours} h',
    '1 seleccionado · {hours} h',
    '1 selecionado · {hours} h',
  ],
  actions: ['Actions', 'Acciones', 'Ações'],
  confirmSummary: [
    'You are changing {count} entries · {hours} h · {project}',
    'Vas a cambiar {count} entradas · {hours} h · {project}',
    'Você vai alterar {count} entradas · {hours} h · {project}',
  ],
  confirmSummaryOne: [
    'You are changing 1 entry · {hours} h · {project}',
    'Vas a cambiar 1 entrada · {hours} h · {project}',
    'Você vai alterar 1 entrada · {hours} h · {project}',
  ],
  forbidden: [
    'You no longer have permission. Nothing was changed.',
    'Ya no tienes permiso. No se cambió nada.',
    'Você não tem mais permissão. Nada foi alterado.',
  ],
  failed: [
    'The change could not be saved. Nothing changed.',
    'No se pudo guardar el cambio. No cambió nada.',
    'Não foi possível salvar a alteração. Nada mudou.',
  ],
} satisfies Record<string, Triple>;

export type TimeBulkCopyKey = keyof typeof copy;
export const TIME_BULK_COPY_KEYS = Object.keys(copy) as TimeBulkCopyKey[];

/** Why an entry cannot be changed, one sentence per block code (OWNER_TIME_BLOCK_CODES). */
const blockCopy = {
  not_found: [
    'This entry no longer exists.',
    'Esta entrada ya no existe.',
    'Esta entrada não existe mais.',
  ],
  stale: [
    'This entry changed. Reload the list.',
    'Esta entrada cambió. Recarga la lista.',
    'Esta entrada mudou. Recarregue a lista.',
  ],
  not_approved: [
    'Only approved hours can be changed here.',
    'Aquí solo se pueden cambiar horas aprobadas.',
    'Aqui só é possível alterar horas aprovadas.',
  ],
  not_editable: [
    'Only waiting, sent back or approved hours can be edited here.',
    'Aquí solo se pueden editar horas en espera, devueltas o aprobadas.',
    'Aqui só é possível editar horas aguardando, devolvidas ou aprovadas.',
  ],
  already_draft: [
    'These hours are already a draft.',
    'Estas horas ya son un borrador.',
    'Estas horas já são um rascunho.',
  ],
  void_entry: [
    'These hours are void and cannot be changed.',
    'Estas horas están anuladas y no se pueden cambiar.',
    'Estas horas estão anuladas e não podem ser alteradas.',
  ],
  locked: [
    'These hours are locked for billing.',
    'Estas horas están bloqueadas para facturación.',
    'Estas horas estão bloqueadas para faturamento.',
  ],
  on_invoice: ['On invoice {number}', 'En la factura {number}', 'Na fatura {number}'],
  on_approved_invoice: [
    'On invoice {number}. Fix or cancel the invoice first.',
    'En la factura {number}. Corrige o anula primero la factura.',
    'Na fatura {number}. Corrija ou cancele a fatura primeiro.',
  ],
  on_draft_invoice: [
    'On draft invoice {number}',
    'En el borrador de factura {number}',
    'No rascunho de fatura {number}',
  ],
  correction_open: [
    'A corrected draft is open for these hours.',
    'Hay un borrador corregido abierto para estas horas.',
    'Há um rascunho corrigido aberto para estas horas.',
  ],
  correction_history: [
    'These hours already have a correction.',
    'Estas horas ya tienen una corrección.',
    'Estas horas já têm uma correção.',
  ],
  final_report: [
    'These hours are in a final report.',
    'Estas horas están en un informe final.',
    'Estas horas estão em um relatório final.',
  ],
  settled_pay: [
    'These hours are in a worker pay settlement.',
    'Estas horas están en una liquidación de pago al trabajador.',
    'Estas horas estão em um acerto de pagamento do trabalhador.',
  ],
  shared_receipt: [
    'Linked to a shared receipt. The date cannot change here.',
    'Vinculado a un recibo compartido. Aquí no se puede cambiar la fecha.',
    'Ligado a um recibo compartilhado. A data não pode mudar aqui.',
  ],
  linked_request: [
    'Sent together with an expense. Change the expense first.',
    'Enviadas junto con un gasto. Cambia primero el gasto.',
    'Enviadas junto com uma despesa. Altere a despesa primeiro.',
  ],
  reimbursed: [
    'Its expense was already refunded to the worker.',
    'Su gasto ya se reembolsó al trabajador.',
    'A despesa delas já foi reembolsada ao trabalhador.',
  ],
  no_assignment: [
    'No assignment for this person on that day.',
    'Sin asignación para esta persona ese día.',
    'Sem atribuição para esta pessoa nesse dia.',
  ],
  already_external: [
    'Already marked as invoiced outside.',
    'Ya marcadas como facturadas fuera.',
    'Já marcadas como faturadas fora.',
  ],
  already_non_billable: [
    'These hours are already not billable.',
    'Estas horas ya no son facturables.',
    'Estas horas já não são faturáveis.',
  ],
  not_external: [
    'Not marked as invoiced outside.',
    'No están marcadas como facturadas fuera.',
    'Não estão marcadas como faturadas fora.',
  ],
  invalid_edit: [
    'The new hours must be between 1 minute and 24 hours a day.',
    'Las horas nuevas deben estar entre 1 minuto y 24 horas al día.',
    'As novas horas devem ficar entre 1 minuto e 24 horas por dia.',
  ],
  no_change: [
    'Nothing would change for these hours.',
    'Estas horas no cambiarían.',
    'Nada mudaria nestas horas.',
  ],
  owner_only: [
    'Only the Owner can do this.',
    'Solo el propietario puede hacerlo.',
    'Só o proprietário pode fazer isso.',
  ],
  record_blocked: [
    'These hours cannot be changed here.',
    'Estas horas no se pueden cambiar aquí.',
    'Estas horas não podem ser alteradas aqui.',
  ],
} satisfies Record<string, Triple>;

const onInvoiceNoNumber: Triple = ['On an invoice', 'En una factura', 'Em uma fatura'];

export const TIME_BULK_BLOCK_CODES = Object.keys(blockCopy) as Array<keyof typeof blockCopy>;

function index(locale: PortalLocale | string): 0 | 1 | 2 {
  return locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
}

function fill(text: string, params: Readonly<Record<string, string | number>>): string {
  return Object.entries(params).reduce<string>(
    (current, [name, value]) => current.replaceAll(`{${name}}`, String(value)),
    text,
  );
}

export function timeBulkText(
  locale: PortalLocale | string,
  key: TimeBulkCopyKey,
  params: Readonly<Record<string, string | number>> = {},
): string {
  const one = `${key}One`;
  const chosen =
    Number(params.count) === 1 && isPluralOne(String(locale), params.count) && one in copy
      ? (one as TimeBulkCopyKey)
      : key;
  return fill(copy[chosen][index(locale)], params);
}

/** The reason an entry cannot be changed; unknown codes get the generic sentence. */
export function timeBulkBlockText(
  locale: PortalLocale | string,
  code: string,
  params: Readonly<Record<string, string | number>> = {},
): string {
  if ((code === 'on_invoice' || code === 'on_draft_invoice') && !params.number)
    return onInvoiceNoNumber[index(locale)];
  const entry = (blockCopy as Record<string, Triple>)[code] ?? blockCopy.record_blocked;
  return fill(entry[index(locale)], params);
}
