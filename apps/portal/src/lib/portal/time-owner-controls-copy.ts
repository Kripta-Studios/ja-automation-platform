import type { PortalLocale } from '$lib/portal-i18n';
import { externalIncomeServerText } from './external-income-copy';

/**
 * Owner/Finance controls on approved hours (owner request 2026-12-04, BBS Mexico): plain
 * words, en/es/pt.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  rateFinalReport: ['This entry appears in a finalized report. Open that report to review the recorded amounts.', 'Este registro aparece en un informe finalizado. Abre el informe para consultar los importes registrados.', 'Este registro consta em um relatório finalizado. Abra o relatório para conferir os valores registrados.'],
  previousRate: ['Previous rate in its original currency', 'Tarifa anterior en su moneda original', 'Tarifa anterior na moeda original'],
  clearPreviousRate: ['Remove previous rate', 'Eliminar la tarifa anterior', 'Excluir a tarifa anterior'],
  rateInvoiceLocked: ['This entry is already on an invoice. Open that invoice to review its charge.', 'Este registro ya está en una factura. Abre esa factura para revisar el cargo.', 'Este registro já está em uma fatura. Abra a fatura para revisar a cobrança.'],
  rateRecordLocked: ['This time entry cannot be repriced in its current state.', 'El estado actual del registro impide cambiar su tarifa.', 'O estado atual do registro impede a alteração da tarifa.'],
  rateNotBillable: ['This entry is excluded from client billing.', 'Este registro está excluido de la facturación al cliente.', 'Este registro está excluído do faturamento ao cliente.'],
  configurePersonalRate: ['Set project rates for this worker and date', 'Configurar tarifas del proyecto para este trabajador y fecha', 'Configurar taxas do projeto para este trabalhador e data'],
  rateMissingRule: ['Set a rate for this worker and service date in the project settings.', 'Configura una tarifa para este trabajador y fecha en los ajustes del proyecto.', 'Configure uma tarifa para este trabalhador e data nas configurações do projeto.'],
  rateNotHourly: ['The rule for this date uses a different pay or billing unit. Review the project rates.', 'La regla de esta fecha usa otra unidad de pago o cobro. Revisa las tarifas del proyecto.', 'A regra desta data usa outra unidade de pagamento ou cobrança. Confira as tarifas do projeto.'],
  rateCurrencyMismatch: ['The configured currency differs from the currency of this entry.', 'La moneda configurada difiere de la moneda de este registro.', 'A moeda configurada é diferente da moeda deste registro.'],
  rateSettlementLocked: ['This work is already in a settlement. Review the worker’s settlement before changing pay.', 'Este trabajo ya figura en una liquidación. Revisa la liquidación antes de cambiar el pago.', 'Este trabalho já consta em um acerto. Confira o acerto antes de alterar o pagamento.'],
  retryRates: ['Reload hourly rates', 'Volver a cargar las tarifas', 'Recarregar as tarifas'],
  worker: ['Worker', 'Trabajador', 'Trabalhador'],
  project: ['Project', 'Proyecto', 'Projeto'],
  chooseWorker: ['Select a person', 'Selecciona una persona', 'Selecione uma pessoa'],
  assignmentFrom: ['from {from}', 'desde {from}', 'desde {from}'],
  assignmentAvailableDates: [
    '{person} is assigned to {project} on these dates: {dates}.',
    'Fechas de asignación de {person} a {project}: {dates}.',
    'Datas de atribuição de {person} ao projeto {project}: {dates}.',
  ],
  entryRates: ['Hourly rates for this entry', 'Tarifas por hora de este registro', 'Tarifas por hora deste registro'],
  entryRatesHelp: ['These rates apply to this entry and its overtime. Clear a custom rate to use the configured rate.', 'Estas tarifas se aplican solo a este registro, incluidas sus horas extra. Borra una tarifa personalizada para volver a usar las tarifas configuradas.', 'Estas tarifas valem só para este registro e suas horas extras. Apague a tarifa personalizada para usar a configurada.'],
  clientRate: ['What we charge the client per hour', 'Cuánto cobramos al cliente por hora', 'Quanto cobramos do cliente por hora'],
  workerRate: ['What we pay the worker per hour', 'Cuánto pagamos al trabajador por hora', 'Quanto pagamos ao trabalhador por hora'],
  configuredRates: ['Configured rates', 'Tarifas configuradas', 'Tarifas configuradas'],
  saveRates: ['Save hourly rates', 'Guardar tarifas por hora', 'Salvar tarifas por hora'],
  invalidRate: ['Enter a valid hourly amount.', 'Introduce un importe por hora válido.', 'Insira um valor por hora válido.'],
  titleOwner: ['Owner actions', 'Acciones del propietario', 'Ações do proprietário'],
  titleFinance: ['Billing actions', 'Acciones de facturación', 'Ações de faturamento'],
  externalTitle: [
    'Invoiced outside the system',
    'Facturado fuera del sistema',
    'Faturado fora do sistema',
  ],
  externalIntro: [
    'Use this when these hours were already invoiced to the client outside this platform. They leave billing and will not appear in any new invoice. The worker keeps the hours for pay and reports.',
    'Úsalo cuando estas horas ya se facturaron al cliente fuera de esta plataforma. Salen de facturación y no aparecerán en ninguna factura nueva. El trabajador conserva las horas para su pago e informes.',
    'Use quando estas horas já foram faturadas ao cliente fora desta plataforma. Elas saem do faturamento e não aparecerão em nenhuma fatura nova. O trabalhador mantém as horas para pagamento e relatórios.',
  ],
  externalReference: [
    'External invoice number (optional)',
    'Número de la factura externa (opcional)',
    'Número da fatura externa (opcional)',
  ],
  externalSubmit: [
    'Mark as invoiced outside the system',
    'Marcar como facturado fuera del sistema',
    'Marcar como faturado fora do sistema',
  ],
  externalActive: [
    'Invoiced outside the system on {date}{by}. These hours are not billed here.',
    'Facturado fuera del sistema el {date}{by}. Estas horas no se facturan aquí.',
    'Faturado fora do sistema em {date}{by}. Estas horas não são faturadas aqui.',
  ],
  by: [' by {name}', ' por {name}', ' por {name}'],
  referenceLabel: ['External invoice', 'Factura externa', 'Fatura externa'],
  reasonLabel: ['Reason (optional)', 'Motivo (opcional)', 'Motivo (opcional)'],
  revertTitle: ['Undo', 'Deshacer', 'Desfazer'],
  revertIntro: [
    'The hours become billable again and can be added to an invoice.',
    'Las horas vuelven a ser facturables y se pueden añadir a una factura.',
    'As horas voltam a ser faturáveis e podem ser adicionadas a uma fatura.',
  ],
  revertSubmit: ['Make billable again', 'Volver a facturable', 'Tornar faturável novamente'],
  editTitle: ['Edit hours', 'Editar horas', 'Editar horas'],
  editIntro: [
    'Edit hours changes these approved hours directly and they stay approved; Create corrected draft instead sends a corrected copy for review.',
    'Editar horas cambia estas horas aprobadas directamente y siguen aprobadas; Crear borrador corregido envía una copia corregida a revisión.',
    'Editar horas altera estas horas aprovadas diretamente e elas continuam aprovadas; Criar rascunho corrigido envia uma cópia corrigida para revisão.',
  ],
  date: ['Date', 'Fecha', 'Data'],
  category: ['Category', 'Categoría', 'Categoria'],
  hours: [
    'Hours (for example 7.5 or 7:30)',
    'Horas (por ejemplo 7,5 o 7:30)',
    'Horas (por exemplo 7,5 ou 7:30)',
  ],
  useTimes: ['Use start and end times', 'Usar hora de inicio y fin', 'Usar hora de início e fim'],
  start: ['Start time', 'Hora de inicio', 'Hora de início'],
  end: ['End time', 'Hora de fin', 'Hora de término'],
  breakHours: ['Break (for example 0:30)', 'Pausa (por ejemplo 0:30)', 'Pausa (por exemplo 0:30)'],
  clockCalculation: ['{start} to {end}, minus {pause} h of break.', 'De {start} a {end}, menos {pause} h de descanso.', 'Das {start} às {end}, menos {pause} h de pausa.'],
  enteredDuration: ['Entered duration: {duration}', 'Duración introducida: {duration}', 'Duração introduzida: {duration}'],
  total: ['Total: {hours} h', 'Total: {hours} h', 'Total: {hours} h'],
  summary: ['Activity summary', 'Resumen de actividad', 'Resumo da atividade'],
  editSubmit: ['Save changes', 'Guardar cambios', 'Salvar alterações'],
  // R2 (catalogue 4.14): "Edit and approve" on waiting hours.
  titleWaiting: ['Fix and approve', 'Corregir y aprobar', 'Corrigir e aprovar'],
  actEditApprove: ['Edit and approve', 'Editar y aprobar', 'Editar e aprovar'],
  helpEditApprove: [
    'Fix it and approve in one step. The worker is told what changed.',
    'Corrígelo y aprueba en un paso. Se avisa al trabajador de lo que cambió.',
    'Corrija e aprove em um passo. O trabalhador é avisado do que mudou.',
  ],
  saveApprove: ['Save and approve', 'Guardar y aprobar', 'Salvar e aprovar'],
  approvedDone: ['Saved and approved.', 'Guardado y aprobado.', 'Salvo e aprovado.'],
  manageTitle: ['Delete or reopen', 'Eliminar o reabrir', 'Excluir ou reabrir'],
  manageIntro: [
    'Reopen returns the hours to draft so they can be changed and approved again. Delete removes them for good. Both are recorded in the audit log with your reason.',
    'Reabrir devuelve las horas a borrador para cambiarlas y aprobarlas de nuevo. Eliminar las quita definitivamente. Ambas acciones quedan en el registro de auditoría con tu motivo.',
    'Reabrir devolve as horas para rascunho para alterá-las e aprová-las de novo. Excluir as remove definitivamente. Ambas ficam no registro de auditoria com o seu motivo.',
  ],
  reopenSubmit: ['Reopen as draft', 'Reabrir como borrador', 'Reabrir como rascunho'],
  deleteSubmit: ['Delete hours', 'Eliminar horas', 'Excluir horas'],
  deleteConfirm: [
    'Delete these hours for good? This cannot be undone.',
    '¿Eliminar estas horas definitivamente? No se puede deshacer.',
    'Excluir estas horas definitivamente? Não é possível desfazer.',
  ],
  reasonPlaceholder: ['Optional note', 'Nota opcional', 'Nota opcional'],
  hoursInvalid: [
    'Enter hours greater than 0 and no more than 24, or a valid start and end time.',
    'Introduce horas mayores que 0 y no más de 24, o una hora de inicio y fin válidas.',
    'Informe horas maiores que 0 e no máximo 24, ou um horário de início e fim válido.',
  ],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  saved: ['Saved.', 'Guardado.', 'Salvo.'],
  failed: ['Not saved: {reason}', 'No guardado: {reason}', 'Não salvo: {reason}'],
  failedUnknown: [
    'Reload the page and try again.',
    'Recarga la página e inténtalo de nuevo.',
    'Recarregue a página e tente novamente.',
  ],
  unavailable: ['Not available: {reason}', 'No disponible: {reason}', 'Indisponível: {reason}'],
  nothingPossible: [
    'Nothing can be changed here: {reason}',
    'Aquí no se puede cambiar nada: {reason}',
    'Nada pode ser alterado aqui: {reason}',
  ],
  nothingPossibleNoReason: [
    'Nothing can be changed here now.',
    'Ahora no se puede cambiar nada aquí.',
    'Nada pode ser alterado aqui agora.',
  ],
  reopenedDone: ['Reopened as draft.', 'Reabierto como borrador.', 'Reaberto como rascunho.'],
  revertedDone: ['Billable again.', 'Facturable de nuevo.', 'Faturável novamente.'],
  deletedNotice: ['Hours deleted.', 'Horas eliminadas.', 'Horas excluídas.'],
  // R2 blocks (plan 12, section 4.14): one sentence per block code, then its fix button.
  blockSettled: [
    'Already paid to the worker. Change the payment first.',
    'Ya pagado al trabajador. Cambia primero el pago.',
    'Já pago ao trabalhador. Altere o pagamento primeiro.',
  ],
  fixSettled: ['Open the payment', 'Abrir el pago', 'Abrir o pagamento'],
  blockFinalReport: [
    'In a final report sent to the client.',
    'En un informe final enviado al cliente.',
    'Em um relatório final enviado ao cliente.',
  ],
  fixFinalReport: ['Open report', 'Abrir informe', 'Abrir relatório'],
  blockOnInvoice: [
    'On invoice {number}. Fix or cancel the invoice first.',
    'En la factura {number}. Corrige o anula primero la factura.',
    'Na fatura {number}. Corrija ou cancele a fatura primeiro.',
  ],
  fixOnInvoice: ['Open invoice', 'Abrir factura', 'Abrir fatura'],
  blockCorrectionOpen: [
    'A correction is waiting. Finish or withdraw it.',
    'Hay una corrección pendiente. Termínala o retírala.',
    'Há uma correção pendente. Conclua ou retire.',
  ],
  fixCorrectionOpen: ['Open correction', 'Abrir corrección', 'Abrir correção'],
  blockCorrectionHistory: [
    'It has a correction history. You can edit it, not delete it.',
    'Tiene historial de correcciones. Puedes editarlo, no eliminarlo.',
    'Tem histórico de correções. Você pode editar, não excluir.',
  ],
  fixCorrectionHistory: ['Edit instead', 'Editar', 'Editar'],
  blockStale: [
    'Someone changed this. Reload and try again.',
    'Alguien cambió esto. Recarga e inténtalo de nuevo.',
    'Alguém alterou isto. Recarregue e tente de novo.',
  ],
  fixStale: ['Reload', 'Recargar', 'Recarregar'],
  blockOwnerOnly: [
    'Only the owner can do this.',
    'Solo el propietario puede hacer esto.',
    'Só o proprietário pode fazer isto.',
  ],
  draftOpen: ['Open draft', 'Abrir borrador', 'Abrir rascunho'],
  releaseForChange: [
    'Remove these hours from draft {number} when I edit, reopen or delete them.',
    'Quitar estas horas del borrador {number} cuando las edite, reabra o elimine.',
    'Retirar estas horas do rascunho {number} quando as editar, reabrir ou eliminar.',
  ],
  blockSharedReceipt: [
    'Linked to a shared receipt. The date cannot change here.',
    'Vinculado a un recibo compartido. Aquí no se puede cambiar la fecha.',
    'Ligado a um recibo compartilhado. A data não pode mudar aqui.',
  ],
  fixSharedReceipt: ['Open receipt', 'Abrir recibo', 'Abrir recibo'],
  // R2 follow-up: hours sent with an expense, or whose expense was already refunded.
  blockLinkedRequest: [
    'Sent together with an expense. Change the expense first.',
    'Enviadas junto con un gasto. Cambia primero el gasto.',
    'Enviadas junto com uma despesa. Altere a despesa primeiro.',
  ],
  fixLinkedRequest: ['Open request', 'Abrir solicitud', 'Abrir solicitação'],
  blockRefunded: [
    'Already refunded to the worker.',
    'Ya reembolsado al trabajador.',
    'Já reembolsado ao trabalhador.',
  ],
  fixRefunded: ['Open refund', 'Abrir reembolso', 'Abrir reembolso'],
} satisfies Record<string, Triple>;

export const TIME_OWNER_CONTROLS_COPY_KEYS = Object.keys(copy) as TimeOwnerControlsCopyKey[];

export type TimeOwnerControlsCopyKey = keyof typeof copy;

/**
 * Server explanations (OwnerTimeControls, OwnerRecordManagement, validateEffectiveTimeEntry and
 * the owner-controls API) shown in the viewer's language. Keys are the exact English messages.
 */
export const timeOwnerControlsServerCopy: Readonly<Record<string, Triple>> = {
  'Choose an active person assigned to this project.': [
    'Choose an active person assigned to this project.',
    'Elige una persona activa asignada a este proyecto.',
    'Escolha uma pessoa ativa alocada a este projeto.',
  ],
  'Choose an active project.': ['Choose an active project.', 'Elige un proyecto activo.', 'Escolha um projeto ativo.'],
  'Choose a person assigned to the destination project on this date.': ['Choose a person assigned to the destination project on this date.', 'Elige una persona asignada al proyecto de destino en esta fecha.', 'Escolha uma pessoa atribuída ao projeto de destino nessa data.'],
  'Hours linked to a recorder grant or receipt cannot be reassigned.': [
    'Hours linked to a recorder grant or receipt cannot be reassigned.',
    'Estas horas están vinculadas a un permiso de registro o a un recibo y no se pueden reasignar.',
    'Estas horas estão vinculadas a uma permissão de registro ou a um recibo e não podem ser reatribuídas.',
  ],
  'Unlink the receipt before deleting these hours.': [
    'Unlink the receipt before deleting these hours.',
    'Desvincula el recibo antes de eliminar estas horas.',
    'Desvincule o recibo antes de excluir estas horas.',
  ],
  'Remove the link in the daily or technical report before moving or deleting these hours.': [
    'Remove the link in the daily or technical report before moving or deleting these hours.',
    'Quita el vínculo en el parte diario o técnico antes de mover o eliminar estas horas.',
    'Remova o vínculo no relatório diário ou técnico antes de mover ou excluir essas horas.',
  ],
  'Undo the external invoice mark before moving these hours.': [
    'Undo the external invoice mark before moving these hours.',
    'Deshaz la marca de facturación externa antes de mover estas horas.',
    'Desfaça a marca de faturamento externo antes de mover essas horas.',
  ],
  'These hours have an immutable recorder grant. Reopen the record to remove it from billing.': [
    'These hours have an immutable recorder grant. Reopen the record to remove it from billing.',
    'Estas horas conservan el permiso de quien las registró. Reabre el registro para retirarlo de la facturación.',
    'Estas horas preservam a permissão de quem as registrou. Reabra o registro para retirá-lo do faturamento.',
  ],
  'These hours belong to a correction history.': [
    'These hours belong to a correction history.',
    'Estas horas forman parte del historial de una corrección.',
    'Estas horas fazem parte do histórico de uma correção.',
  ],
  'Settlement not found': [
    'Settlement not found',
    'No se encontró la liquidación',
    'Liquidação não encontrada',
  ],
  'Confirmation required': [
    'Confirmation required',
    'Confirma la operación para continuar',
    'Confirme a operação para continuar',
  ],
  'Settlement changed or cannot be reopened': [
    'Settlement changed or cannot be reopened',
    'La liquidación ha cambiado o ya no se puede reabrir. Recarga la página.',
    'A liquidação mudou ou já não pode ser reaberta. Recarregue a página.',
  ],
  'Settlement changed': [
    'Settlement changed',
    'La liquidación ha cambiado. Recarga la página.',
    'A liquidação mudou. Recarregue a página.',
  ],
  // OwnerTimeControls blocks and conflicts
  // R2: bulk edit, draft release and fix buttons
  'Only waiting hours can be edited and approved here.': [
    'Only waiting hours can be edited and approved here.',
    'Aquí solo se pueden editar y aprobar horas en espera.',
    'Aqui só é possível editar e aprovar horas aguardando.',
  ],
  'Choose one change for the selected hours': [
    'Choose one change for the selected hours',
    'Elige un solo cambio para las horas seleccionadas',
    'Escolha uma só alteração para as horas selecionadas',
  ],
  'Add or remove between 1 minute and 10 hours': [
    'Add or remove between 1 minute and 10 hours',
    'Suma o resta entre 1 minuto y 10 horas',
    'Adicione ou remova entre 1 minuto e 10 horas',
  ],
  'A change is only used to edit hours': [
    'A change is only used to edit hours',
    'Un cambio solo se usa para editar horas',
    'Uma alteração só é usada para editar horas',
  ],
  'Only waiting, sent back or approved hours can be edited here.': [
    'Only waiting, sent back or approved hours can be edited here.',
    'Aquí solo se pueden editar horas en espera, devueltas o aprobadas.',
    'Aqui só é possível editar horas aguardando, devolvidas ou aprovadas.',
  ],
  'These hours are void and cannot be changed.': [
    'These hours are void and cannot be changed.',
    'Estas horas están anuladas y no se pueden cambiar.',
    'Estas horas estão anuladas e não podem ser alteradas.',
  ],
  'This crew time is linked to an allocated receipt. Manage the receipt first.': [
    'This crew time is linked to an allocated receipt. Manage the receipt first.',
    'Estas horas de cuadrilla están ligadas a un recibo repartido. Gestiona primero el recibo.',
    'Estas horas de equipe estão ligadas a um recibo rateado. Gerencie o recibo primeiro.',
  ],
  'This draft invoice has finalized evidence. Open the invoice to manage it.': [
    'This draft invoice has finalized evidence. Open the invoice to manage it.',
    'Este borrador de factura tiene evidencia finalizada. Abre la factura para gestionarla.',
    'Este rascunho de fatura tem evidência finalizada. Abra a fatura para gerenciá-la.',
  ],
  'This invoice is approved or issued. Open the invoice to manage it.': [
    'This invoice is approved or issued. Open the invoice to manage it.',
    'Esta factura está aprobada o emitida. Abre la factura para gestionarla.',
    'Esta fatura está aprovada ou emitida. Abra a fatura para gerenciá-la.',
  ],
  'This invoice changed. Reload before continuing.': [
    'This invoice changed. Reload before continuing.',
    'Esta factura cambió. Recarga antes de continuar.',
    'Esta fatura mudou. Recarregue antes de continuar.',
  ],
  'Only approved hours can be changed here.': [
    'Only approved hours can be changed here.',
    'Aquí solo se pueden cambiar horas aprobadas.',
    'Aqui só é possível alterar horas aprovadas.',
  ],
  'These hours are on an invoice. Void the invoice first.': [
    'These hours are on an invoice. Void the invoice first.',
    'Estas horas están en una factura. Anula primero la factura.',
    'Estas horas estão em uma fatura. Anule a fatura primeiro.',
  ],
  'These hours are locked in a billing draft. Discard or finish the draft first.': [
    'These hours are locked in a billing draft. Discard or finish the draft first.',
    'Estas horas están bloqueadas en un borrador de factura. Descarta o termina primero el borrador.',
    'Estas horas estão bloqueadas em um rascunho de fatura. Descarte ou conclua o rascunho primeiro.',
  ],
  'A correction of these hours is open. Finish or withdraw it first.': [
    'A correction of these hours is open. Finish or withdraw it first.',
    'Hay una corrección abierta de estas horas. Termínala o retírala primero.',
    'Há uma correção aberta destas horas. Conclua ou retire-a primeiro.',
  ],
  'These hours are already non-billable.': [
    'These hours are already non-billable.',
    'Estas horas ya no son facturables.',
    'Estas horas já não são faturáveis.',
  ],
  'These hours are already marked as invoiced outside the system.': [
    'These hours are already marked as invoiced outside the system.',
    'Estas horas ya están marcadas como facturadas fuera del sistema.',
    'Estas horas já estão marcadas como faturadas fora do sistema.',
  ],
  'These hours are not marked as invoiced outside the system.': [
    'These hours are not marked as invoiced outside the system.',
    'Estas horas no están marcadas como facturadas fuera del sistema.',
    'Estas horas não estão marcadas como faturadas fora do sistema.',
  ],
  'These hours are marked as invoiced outside the system. Make them billable again first.': [
    'These hours are marked as invoiced outside the system. Make them billable again first.',
    'Estas horas están marcadas como facturadas fuera del sistema. Vuelve a hacerlas facturables primero.',
    'Estas horas estão marcadas como faturadas fora do sistema. Torne-as faturáveis novamente primeiro.',
  ],
  'These hours are in a final period report. Manage the report first.': [
    'These hours are in a final period report. Manage the report first.',
    'Estas horas están en un informe de periodo final. Gestiona primero el informe.',
    'Estas horas estão em um relatório de período final. Gerencie o relatório primeiro.',
  ],
  'These hours are in a worker pay settlement. Adjust the settlement first.': [
    'These hours are in a worker pay settlement. Adjust the settlement first.',
    'Estas horas están en una liquidación de pago al trabajador. Ajusta primero la liquidación.',
    'Estas horas estão em um acerto de pagamento do trabalhador. Ajuste o acerto primeiro.',
  ],
  'These hours changed. Reload before continuing.': [
    'These hours changed. Reload before continuing.',
    'Estas horas han cambiado. Recarga antes de continuar.',
    'Estas horas mudaram. Recarregue antes de continuar.',
  ],
  'Nothing changed': ['Nothing changed', 'No hay cambios', 'Nada foi alterado'],
  'These hours were sent together with an expense. Withdraw or change the expense first.': [
    'These hours were sent together with an expense. Withdraw or change the expense first.',
    'Estas horas se enviaron junto con un gasto. Retira o cambia primero el gasto.',
    'Estas horas foram enviadas junto com uma despesa. Retire ou altere a despesa primeiro.',
  ],
  'An expense of these hours was already refunded to the worker. Change the refund first.': [
    'An expense of these hours was already refunded to the worker. Change the refund first.',
    'Un gasto de estas horas ya se reembolsó al trabajador. Cambia primero el reembolso.',
    'Uma despesa destas horas já foi reembolsada ao trabalhador. Altere o reembolso primeiro.',
  ],
  'This person has no assignment on this project for that day. Extend the assignment first.': [
    'This person has no assignment on this project for that day. Extend the assignment first.',
    'Esta persona no tiene asignación en este proyecto ese día. Amplía primero la asignación.',
    'Esta pessoa não tem atribuição neste projeto nesse dia. Estenda a atribuição primeiro.',
  ],
  'The assignment cannot be extended from here. Open the project team.': [
    'The assignment cannot be extended from here. Open the project team.',
    'La asignación no se puede ampliar desde aquí. Abre el equipo del proyecto.',
    'A atribuição não pode ser estendida daqui. Abra a equipe do projeto.',
  ],
  'Check the values and the reason.': [
    'Check the values and the reason.',
    'Revisa los valores y el motivo.',
    'Confira os valores e o motivo.',
  ],
  'The change could not be saved. Nothing changed.': [
    'The change could not be saved. Nothing changed.',
    'No se pudo guardar el cambio. No se modificó nada.',
    'Não foi possível salvar a alteração. Nada foi alterado.',
  ],
  'The note must be 2000 characters or fewer': ['The note must be 2000 characters or fewer', 'La nota debe tener 2000 caracteres o menos', 'A nota deve ter 2000 caracteres ou menos'],
  'Owner or Finance role required': [
    'Owner or Finance role required',
    'Se necesita el rol de propietario o de finanzas',
    'É necessário o papel de proprietário ou de finanças',
  ],
  'Time entry not found': [
    'Time entry not found',
    'No se encontró el registro de horas',
    'Registro de horas não encontrado',
  ],
  'Invalid batch operation': [
    'Invalid batch operation',
    'Operación por lotes no válida',
    'Operação em lote inválida',
  ],
  'Invalid time entry in the selection': [
    'Invalid time entry in the selection',
    'Hay un registro de horas no válido en la selección',
    'Há um registro de horas inválido na seleção',
  ],
  'Each time entry can be chosen only once': [
    'Each time entry can be chosen only once',
    'Cada registro de horas solo se puede elegir una vez',
    'Cada registro de horas só pode ser escolhido uma vez',
  ],
  'Choose up to 200 time entries': [
    'Choose up to 200 time entries',
    'Elige hasta 200 registros de horas',
    'Escolha até 200 registros de horas',
  ],
  'An external invoice reference is only used for invoiced outside': [
    'An external invoice reference is only used for invoiced outside',
    'El número de factura externa solo se usa para horas facturadas fuera',
    'O número da fatura externa só é usado para horas faturadas fora',
  ],
  'The external invoice reference can have up to 200 characters': [
    'The external invoice reference can have up to 200 characters',
    'El número de la factura externa admite hasta 200 caracteres',
    'O número da fatura externa aceita até 200 caracteres',
  ],
  'Enter a valid date': [
    'Enter a valid date',
    'Introduce una fecha válida',
    'Informe uma data válida',
  ],
  'Choose a valid time category': [
    'Choose a valid time category',
    'Elige una categoría de horas válida',
    'Escolha uma categoria de horas válida',
  ],
  'Enter hours greater than 0 and no more than 24': [
    'Enter hours greater than 0 and no more than 24',
    'Introduce horas mayores que 0 y no más de 24',
    'Informe horas maiores que 0 e no máximo 24',
  ],
  'Enter a summary of up to 5000 characters': [
    'Enter a summary of up to 5000 characters',
    'Escribe un resumen de hasta 5000 caracteres',
    'Escreva um resumo de até 5000 caracteres',
  ],
  'This crew time is linked to an allocated receipt; its work date cannot change': [
    'This crew time is linked to an allocated receipt; its work date cannot change',
    'Estas horas de cuadrilla están ligadas a un recibo repartido; su fecha no puede cambiar',
    'Estas horas de equipe estão ligadas a um recibo rateado; a data não pode mudar',
  ],
  // OwnerRecordManagement (delete / reopen)
  'This record is linked to billing. Manage the invoice before changing its sources.': [
    'This record is linked to billing. Manage the invoice before changing its sources.',
    'Este registro está ligado a facturación. Gestiona la factura antes de cambiar sus orígenes.',
    'Este registro está ligado ao faturamento. Gerencie a fatura antes de alterar suas origens.',
  ],
  'This record is an invoice source. Manage the invoice first.': [
    'This record is an invoice source. Manage the invoice first.',
    'Este registro es origen de una factura. Gestiona primero la factura.',
    'Este registro é origem de uma fatura. Gerencie a fatura primeiro.',
  ],
  'This record belongs to a correction history. Use the correction workflow.': [
    'This record belongs to a correction history. Use the correction workflow.',
    'Este registro forma parte de un historial de correcciones. Usa el flujo de corrección.',
    'Este registro faz parte de um histórico de correções. Use o fluxo de correção.',
  ],
  'This record has financial history. Use a financial correction.': [
    'This record has financial history. Use a financial correction.',
    'Este registro tiene historial financiero. Usa una corrección financiera.',
    'Este registro tem histórico financeiro. Use uma correção financeira.',
  ],
  'This record is included in a period report. Manage the report before changing its sources.': [
    'This record is included in a period report. Manage the report before changing its sources.',
    'Este registro está en un informe de periodo. Gestiona el informe antes de cambiar sus orígenes.',
    'Este registro está em um relatório de período. Gerencie o relatório antes de alterar suas origens.',
  ],
  'This expense has a reimbursement. Reverse or adjust the payment first.': [
    'This expense has a reimbursement. Reverse or adjust the payment first.',
    'Este gasto tiene un reembolso. Revierte o ajusta primero el pago.',
    'Esta despesa tem um reembolso. Estorne ou ajuste o pagamento primeiro.',
  ],
  'This expense has a financial classification history. Use a financial correction.': [
    'This expense has a financial classification history. Use a financial correction.',
    'Este gasto tiene historial de clasificación financiera. Usa una corrección financiera.',
    'Esta despesa tem histórico de classificação financeira. Use uma correção financeira.',
  ],
  'This time is included in a settlement. Adjust the settlement first.': [
    'This time is included in a settlement. Adjust the settlement first.',
    'Estas horas están en una liquidación. Ajusta primero la liquidación.',
    'Estas horas estão em um acerto. Ajuste o acerto primeiro.',
  ],
  'This report has technical changes. Manage those changes first.': [
    'This report has technical changes. Manage those changes first.',
    'Este informe tiene cambios técnicos. Gestiona primero esos cambios.',
    'Este relatório tem alterações técnicas. Gerencie essas alterações primeiro.',
  ],
  'Invalid management operation': [
    'Invalid management operation',
    'Operación no válida',
    'Operação inválida',
  ],
  'Record not found': ['Record not found', 'No se encontró el registro', 'Registro não encontrado'],
  'Record changed. Reload before continuing.': [
    'Record changed. Reload before continuing.',
    'El registro ha cambiado. Recarga antes de continuar.',
    'O registro mudou. Recarregue antes de continuar.',
  ],
  'This record is already a draft': [
    'This record is already a draft',
    'Este registro ya es un borrador',
    'Este registro já é um rascunho',
  ],
  'Reports with committed attachments require a versioned correction.': [
    'Reports with committed attachments require a versioned correction.',
    'Los informes con adjuntos guardados necesitan una corrección con versión.',
    'Relatórios com anexos salvos precisam de uma correção versionada.',
  ],
  'Owner administration required': [
    'Owner administration required',
    'Se necesita el rol de propietario',
    'É necessário o papel de proprietário',
  ],
  'Live authenticated session required': [
    'Live authenticated session required',
    'Tu sesión ha caducado. Vuelve a iniciar sesión',
    'Sua sessão expirou. Entre novamente',
  ],
  // validateEffectiveTimeEntry (owner edit)
  'Minutes must be an integer from 0 to 1440': [
    'Minutes must be an integer from 0 to 1440',
    'Las horas deben estar entre 0 y 24',
    'As horas devem estar entre 0 e 24',
  ],
  'Start and end time must be provided together': [
    'Start and end time must be provided together',
    'Indica la hora de inicio y la de fin juntas',
    'Informe a hora de início e a de fim juntas',
  ],
  'Start time must use strict HH:mm format': [
    'Start time must use strict HH:mm format',
    'La hora de inicio debe tener el formato HH:mm',
    'A hora de início deve usar o formato HH:mm',
  ],
  'End time must use strict HH:mm format': [
    'End time must use strict HH:mm format',
    'La hora de fin debe tener el formato HH:mm',
    'A hora de fim deve usar o formato HH:mm',
  ],
  'End time must be later on the same day': [
    'End time must be later on the same day',
    'La hora de fin debe ser distinta de la de inicio',
    'A hora de fim deve ser diferente da de início',
  ],
  'Break minutes must be an integer within the shift': [
    'Break minutes must be an integer within the shift',
    'La pausa debe caber dentro del turno',
    'A pausa deve caber dentro do turno',
  ],
  'Minutes must equal elapsed time less break minutes': [
    'Minutes must equal elapsed time less break minutes',
    'Las horas deben ser el tiempo entre inicio y fin menos la pausa',
    'As horas devem ser o tempo entre início e fim menos a pausa',
  ],
  'Break minutes are invalid': [
    'Break minutes are invalid',
    'La pausa no es válida',
    'A pausa é inválida',
  ],
  'A worker cannot enter more than 1440 minutes per day': [
    'A worker cannot enter more than 1440 minutes per day',
    'Un trabajador no puede registrar más de 24 horas al día',
    'Um trabalhador não pode registrar mais de 24 horas por dia',
  ],
  'An existing time entry has an incomplete interval': [
    'An existing time entry has an incomplete interval',
    'Otro registro de ese día tiene un horario incompleto',
    'Outro registro desse dia tem um horário incompleto',
  ],
  'An existing time entry has an invalid interval': [
    'An existing time entry has an invalid interval',
    'Otro registro de ese día tiene un horario no válido',
    'Outro registro desse dia tem um horário inválido',
  ],
  'Existing start time must use strict HH:mm format': [
    'Existing start time must use strict HH:mm format',
    'Otro registro de ese día tiene una hora de inicio no válida',
    'Outro registro desse dia tem uma hora de início inválida',
  ],
  'Existing end time must use strict HH:mm format': [
    'Existing end time must use strict HH:mm format',
    'Otro registro de ese día tiene una hora de fin no válida',
    'Outro registro desse dia tem uma hora de fim inválida',
  ],
  'Time intervals cannot overlap for the same worker and date': [
    'Time intervals cannot overlap for the same worker and date',
    'Los horarios se solapan con otro registro del mismo trabajador ese día',
    'Os horários se sobrepõem a outro registro do mesmo trabalhador nesse dia',
  ],
};

function index(locale: PortalLocale): 0 | 1 | 2 {
  return locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
}

export function timeOwnerControlsText(
  locale: PortalLocale,
  key: TimeOwnerControlsCopyKey,
  params: Record<string, string | number> = {},
): string {
  return Object.entries(params).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    copy[key][index(locale)],
  );
}

/** A server message in the viewer's language (the English text when it is not known). */
export function timeOwnerControlsReason(locale: PortalLocale, message: string): string {
  return (
    timeOwnerControlsServerCopy[message]?.[index(locale)] ??
    externalIncomeServerText(locale, message) ??
    message
  );
}

/** Work-date style ("4 Dec 2026", "4 dic 2026", "4 de dez. de 2026") for a timestamp. */
export function timeOwnerControlsDate(locale: PortalLocale, iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.valueOf())) return iso;
  try {
    return new Intl.DateTimeFormat(
      locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB',
      { day: 'numeric', month: 'short', year: 'numeric' },
    ).format(date);
  } catch {
    return iso;
  }
}
