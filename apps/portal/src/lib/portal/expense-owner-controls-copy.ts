import type { PortalLocale } from '$lib/portal-i18n';
import { externalIncomeServerText } from './external-income-copy';

/**
 * Owner/Finance controls on one expense (R2, plan 06 section 3.2; catalogue plan 12, 4.14):
 * the same verbs and words as the hours panel, in en/es/pt. Block texts follow the block
 * codes of OwnerExpenseControls (OWNER_EXPENSE_BLOCK_CODES); server sentences that reach the
 * panel are translated by their exact English text.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  correctSource: ["Save receipt correction", "Guardar corrección del recibo", "Guardar correção do recibo"],
  removeSource: ["Remove from current expenses", "Retirar de los gastos actuales", "Remover das despesas atuais"],
  sourceEffect: ["Saving updates the current expense. The original receipt, issued invoices and recorded payments remain in the history.", "Al guardar se actualiza el gasto actual. El recibo original, las facturas emitidas y los pagos registrados se conservan en el historial.", "Ao guardar, a despesa atual é atualizada. O recibo original, as faturas emitidas e os pagamentos registados ficam no histórico."],
  removeSourceHelp: ["Removes the receipt from expense totals. Choose any changes to client charges or worker refunds below.", "Retira el recibo del total de gastos. Elige abajo los cambios en el cargo al cliente o en el reembolso al trabajador.", "Retira o recibo do total de despesas. Escolha abaixo as alterações à cobrança ao cliente ou ao reembolso do trabalhador."],
  removeSourceConfirm: ["Remove {amount} for {name} from current expenses? The original receipt stays in the history. Issued invoices and actual payments keep their recorded amounts.", "¿Retirar {amount} de {name} de los gastos actuales? El recibo original se conserva en el historial. Las facturas emitidas y los pagos reales conservan sus importes registrados.", "Remover {amount} de {name} das despesas atuais? O recibo original fica no histórico. As faturas emitidas e os pagamentos reais mantêm os valores registados."],
  originalReceipt: ["Original receipt", "Recibo original", "Recibo original"],
  currentReceipt: ["Current receipt", "Recibo actual", "Recibo atual"],
  removedReceipt: ["Removed from current expenses", "Retirado de los gastos actuales", "Removido das despesas atuais"],
  chargeCorrections: ["Correct the invoiced client charge", "Corregir el cargo facturado al cliente", "Corrigir a cobrança faturada ao cliente"],
  decisionPurpose: ['How worker refunds and client billing work', 'Cómo funcionan el reembolso y la facturación', 'Como funcionam o reembolso e a cobrança'],
  decisionEffect: ['Paid by records who paid the vendor. Reimburse sets whether the worker is owed money. Charge the client makes an eligible receipt available in Finance → Ready to invoice. Saving these choices does not send money or issue an invoice.', 'Pagado por identifica quién pagó al proveedor. Reembolsar indica si se debe dinero al trabajador. Cobrar al cliente permite incluir el recibo apto en Finanzas → Listo para facturar. Guardar estas opciones no envía dinero ni emite una factura.', 'Pago por identifica quem pagou ao fornecedor. Reembolsar indica se há dinheiro a pagar ao trabalhador. Cobrar do cliente disponibiliza o recibo elegível em Finanças → Pronto para faturar. Salvar essas opções não envia dinheiro nem emite uma fatura.'],
  receiptNetTax: ['Net + tax = line total', 'Neto + impuesto = total de línea', 'Líquido + imposto = total da linha'],
  invoiceLines: ['All invoice lines', 'Todas las líneas de la factura', 'Todas as linhas da fatura'],
  receiptAdjustments: ['Issued adjustments for this receipt', 'Ajustes emitidos para este recibo', 'Ajustes emitidos para este recibo'],
  originalReceiptCharge: ['Original receipt charge', 'Cargo original del recibo', 'Cobrança original do recibo'],
  allInvoiceGross: ['Total of all invoice lines, including tax', 'Total de todas las líneas con impuestos', 'Total de todas as linhas com imposto'],
  postedCash: ['Payments received', 'Pagos recibidos', 'Pagamentos recebidos'],
  reversedCash: ['Payment reversals', 'Reversiones de pagos', 'Estornos de pagamentos'],
  appliedCredits: ['Issued credits applied', 'Abonos emitidos aplicados', 'Créditos emitidos aplicados'],
  paymentLedger: ['Open payment history', 'Abrir historial de pagos', 'Abrir histórico de pagamentos'],
  taxRange: ['Enter tax between zero and the corrected charge.', 'Introduce un impuesto entre cero y el cargo corregido.', 'Insira um imposto entre zero e a cobrança corrigida.'],
  taxReclassification: ['The invoice total stays the same. The adjustment moves value between net and tax.', 'El total de la factura se mantiene. El ajuste redistribuye el importe entre el neto y el impuesto.', 'O total da fatura permanece igual. O ajuste redistribui o valor entre o líquido e o imposto.'],
  correctedTax: ['Tax included in the corrected charge ({currency})', 'Impuesto incluido en el cargo corregido ({currency})', 'Imposto incluído na cobrança corrigida ({currency})'],
  originalClientCharge: ["Receipt charge on the original invoice, including tax", "Cargo del recibo en la factura original, impuestos incluidos", "Valor do recibo na fatura original, com imposto"],
  currentClientCharge: ["Current issued charge, including tax", "Cargo emitido actual, impuestos incluidos", "Valor faturado atual, com imposto"],
  invoiceCollected: ["Payments recorded on this invoice", "Pagos registrados en esta factura", "Pagamentos registados nesta fatura"],
  invoiceOutstanding: ["Outstanding on this invoice", "Pendiente de cobro en esta factura", "Em aberto nesta fatura"],
  newClientCharge: ["Corrected charge, including tax ({currency})", "Cargo corregido, impuestos incluidos ({currency})", "Valor corrigido, com imposto ({currency})"],
  zeroCharge: ["Remove this client charge", "Quitar este cargo al cliente", "Retirar esta cobrança ao cliente"],
  creditDelta: ["Credit to the client", "Abono al cliente", "Crédito ao cliente"],
  debitDelta: ["Additional client charge", "Cargo adicional al cliente", "Cobrança adicional ao cliente"],
  relatedChanges: ['Related financial corrections', 'Correcciones financieras relacionadas', 'Correções financeiras relacionadas'],
  correctedWorker: ['Corrected worker refund ({currency})', 'Reembolso corregido al trabajador ({currency})', 'Reembolso corrigido ao trabalhador ({currency})'],
  workerPaid: ['Already paid to the worker', 'Ya pagado al trabajador', 'Já pago ao trabalhador'],
  workerDue: ['Still payable to the worker', 'Pendiente de pago al trabajador', 'Ainda a pagar ao trabalhador'],
  workerRecover: ['Recoverable from the worker', 'Recuperable del trabajador', 'A recuperar do trabalhador'],
  currentWorker: ['Current worker entitlement', 'Importe actual que corresponde al trabajador', 'Valor atual devido ao trabalhador'],
  alsoCredit: ['Prepare a credit for the full charge on invoice {number} ({amount})', 'Preparar un abono por el cargo completo de la factura {number} ({amount})', 'Preparar um crédito pelo valor total da cobrança na fatura {number} ({amount})'],
  alsoZeroWorker: ['Set the worker refund to zero', 'Poner a cero el reembolso al trabajador', 'Definir o reembolso do trabalhador como zero'],
  changeOnlyExplicit: ['Enter a new amount to correct a balance. Blank fields keep the current amount.', 'Introduce un nuevo importe para corregir un saldo. Los campos vacíos mantienen el importe actual.', 'Introduza um novo valor para corrigir um saldo. Os campos em branco mantêm o valor atual.'],
  cashHelp: ["The balance shows who owes money. Record a transfer when money changes hands.", "El saldo indica quién debe dinero. Registra la transferencia cuando se entregue el dinero.", "O saldo indica quem deve dinheiro. Registe a transferência quando o dinheiro for movimentado."],
  makeAdjustment: ["Create adjustment draft", "Crear borrador de ajuste", "Criar rascunho de ajuste"],
  adjustmentHelp: ["Review and issue the adjustment draft to change the invoiced charge. Recorded payments keep their original amounts.", "Revisa y emite el borrador de ajuste para modificar el cargo facturado. Los pagos registrados conservan sus importes originales.", "Reveja e emita o rascunho de ajuste para alterar o valor faturado. Os pagamentos registados mantêm os valores originais."],
  openAdjustment: ["Review adjustment draft", "Revisar borrador de ajuste", "Rever rascunho de ajuste"],
  taxedReceipt: ['This receipt includes tax. Review the tax adjustment on the original invoice.', 'Este recibo incluye impuestos. Revisa el ajuste fiscal en la factura original.', 'Este recibo inclui imposto. Reveja o ajuste fiscal na fatura original.'],
  unallocatedAdjustment: ['This invoice already has an adjustment covering multiple charges. Review it on the original invoice.', 'Esta factura ya tiene un ajuste que afecta a varios cargos. Revísalo en la factura original.', 'Esta fatura já tem um ajuste que abrange várias cobranças. Reveja-o na fatura original.'],
  adjustmentUnavailable: ["Open the invoice to review its adjustments.", "Abre la factura para revisar sus ajustes.", "Abra a fatura para rever os seus ajustes."],
  refreshCorrection: ["The receipt or invoice changed. Reopen this expense to review the latest amounts.", "El recibo o la factura ha cambiado. Vuelve a abrir el gasto para revisar los importes actuales.", "O recibo ou a fatura foi alterado. Volte a abrir a despesa para rever os valores atuais."],
  receiptCurrency: ['Receipt currency', 'Moneda del recibo', 'Moeda do recibo'],
  classifySelected: ['Set client charges and worker refunds', 'Configurar cobro y reembolso', 'Definir cobrança e reembolso'],
  chargeCustomer: ['Charge the client', 'Cobrar al cliente', 'Cobrar do cliente'],
  decisionSaveError: ['Could not save these decisions.', 'No se pudieron guardar estas decisiones.', 'Não foi possível guardar estas decisões.'],
  paidByReceipt: ['Paid by {name}', 'Pagado por {name}', 'Pago por {name}'],
  payerWorker: ['the worker', 'el trabajador', 'o trabalhador'],
  payerCompany: ['the company', 'la empresa', 'a empresa'],
  payerSupplier: ['the supplier', 'el proveedor', 'o fornecedor'],
  payerClient: ['the client', 'el cliente', 'o cliente'],
  unknownDecision: ['Choose', 'Elige', 'Escolher'],
  saveReceiptDecisions: ['Save decisions', 'Guardar decisiones', 'Guardar decisões'],
  settledDecision: ['The worker has already received payment for this expense.', 'El reembolso al trabajador ya está pagado.', 'O reembolso ao trabalhador já foi pago.'],
  lockedDecision: ['This receipt is locked by its invoice or settlement.', 'El gasto está bloqueado por su factura o liquidación.', 'A despesa está bloqueada pela fatura ou liquidação.'],
  workerFundsOnly: ['You can pay the worker back when they paid this expense.', 'El reembolso corresponde cuando el trabajador pagó el gasto.', 'O reembolso aplica-se quando o trabalhador pagou a despesa.'],
  refundWorker: ['Refund the worker', 'Reembolsar al trabajador', 'Reembolsar ao trabalhador'],
  namedRefund: ['Reimburse {name}', 'Reembolsar a {name}', 'Reembolsar {name}'],
  bulkRefundHint: [
    'Choose Yes when the worker paid out of pocket and the company owes them this expense. Record the payment separately.',
    'Elige Sí si el trabajador pagó de su bolsillo y la empresa le debe ese importe. El pago se registra por separado.',
    'Escolha Sim se o trabalhador pagou do próprio bolso e a empresa lhe deve esse valor. O pagamento é registado separadamente.',
  ],
  chooseRefund: ['Choose whether to refund the worker for expenses without a decision.', 'Elige el reembolso de los gastos que aún no tienen una decisión.', 'Escolha o reembolso das despesas que ainda não têm uma decisão.'],
  keepDecision: ['Keep current choice', 'Mantener la decisión actual', 'Manter a decisão atual'],
  decisionYes: ['Yes', 'Sí', 'Sim'],
  decisionNo: ['No', 'No', 'Não'],

  bulkSizeLimitOne: [
    'Select up to {count} expense for this action.',
    'Selecciona hasta {count} gasto para esta acción.',
    'Selecione até {count} despesa para esta ação.',
  ],
  bulkSizeLimit: ['Select up to {count} expenses for this action.', 'Selecciona hasta {count} gastos para esta acción.', 'Selecione até {count} despesas para esta ação.'],
  bulkSelectExpense: [
    'Select expense for {worker}, {date}, {amount}',
    'Seleccionar gasto de {worker}, {date}, {amount}',
    'Selecionar despesa de {worker}, {date}, {amount}',
  ],
  undoDelete: ['Undo deletion', 'Deshacer eliminación', 'Desfazer exclusão'],
  undoDone: ['Expense restored. A previously released invoice draft can now be refreshed.', 'Gasto restaurado. Si se liberó de una factura en borrador, ya puedes actualizarla.', 'Despesa restaurada. Se foi retirada de uma fatura em rascunho, você já pode atualizá-la.'],
  undoBlocked: ['Review the financial history before restoring this expense.', 'Revisa el historial financiero antes de restaurar este gasto.', 'Revise o histórico financeiro antes de restaurar a despesa.'],
  titleOwner: ['Owner controls', 'Controles del propietario', 'Controles do proprietário'],
  titleFinance: ['Billing controls', 'Controles de facturación', 'Controles de faturamento'],
  returnTitle: [
    'Record returned expense payment',
    'Registrar un pago de gastos devuelto',
    'Registrar um pagamento de despesas devolvido',
  ],
  returnHelp: [
    'Confirm after the full {amount} is returned. Both transfers stay in the cash history. You can then correct the expense.',
    'Confirma cuando se haya devuelto todo el pago de {amount}. Ambos movimientos quedan en el historial de caja. Después podrás corregir el gasto.',
    'Confirme após receber de volta todo o valor de {amount}. Os dois movimentos ficam no histórico de caixa. Depois você poderá corrigir a despesa.',
  ],
  returnReference: [
    'Bank reference for the return',
    'Referencia bancaria del dinero devuelto',
    'Referência bancária do valor devolvido',
  ],
  returnDate: [
    'Date money was returned',
    'Fecha en que se devolvió el dinero',
    'Data em que o dinheiro foi devolvido',
  ],
  actOutside: ['Invoiced outside', 'Facturado fuera', 'Faturado fora'],
  helpOutside: [
    'The client was already charged for this outside this system. The worker keeps the refund.',
    'Al cliente ya se le cobró esto fuera de este sistema. El trabajador conserva el reembolso.',
    'O cliente já foi cobrado por isto fora deste sistema. O trabalhador mantém o reembolso.',
  ],
  outsideActive: [
    'Marked as invoiced outside on {date}{by}.',
    'Marcado como facturado fuera el {date}{by}.',
    'Marcado como faturado fora em {date}{by}.',
  ],
  by: [' by {name}', ' por {name}', ' por {name}'],
  actOutsideUndo: ['Make billable again', 'Volver a facturable', 'Tornar faturável novamente'],
  reference: [
    'External invoice number (optional)',
    'Número de la factura externa (opcional)',
    'Número da fatura externa (opcional)',
  ],
  actEdit: ['Edit', 'Editar', 'Editar'],
  helpEdit: [
    'Change date, amount or type. An approved expense stays approved; a new amount or date goes back to Finance for the rate and the charge.',
    'Cambia fecha, importe o tipo. Un gasto aprobado sigue aprobado; un importe o fecha nuevos vuelven a Finanzas para el tipo de cambio y el cobro.',
    'Altere data, valor ou tipo. Uma despesa aprovada continua aprovada; um novo valor ou data volta para Finanças para a taxa e a cobrança.',
  ],
  actEditApprove: ['Edit and approve', 'Editar y aprobar', 'Editar e aprovar'],
  helpEditApprove: [
    'Fix it and approve in one step. The worker is told what changed.',
    'Corrígelo y aprueba en un paso. Se avisa al trabajador de lo que cambió.',
    'Corrija e aprove em um passo. O trabalhador é avisado do que mudou.',
  ],
  date: ['Date', 'Fecha', 'Data'],
  category: ['Category', 'Categoría', 'Categoria'],
  vendor: ['Vendor', 'Proveedor', 'Fornecedor'],
  description: ['Expense name or description', 'Nombre o descripción del gasto', 'Nome ou descrição da despesa'],
  amount: ['Amount ({currency})', 'Importe ({currency})', 'Valor ({currency})'],
  charge: ['Charge to client', 'Cobrar al cliente', 'Cobrar do cliente'],
  chargeYes: ['Charge to client', 'Cobrar al cliente', 'Cobrar do cliente'],
  chargeNo: ['Not charged', 'No se cobra', 'Não cobrado'],
  reason: ['Reason (optional)', 'Motivo (opcional)', 'Motivo (opcional)'],
  reasonPlaceholder: ['Why is this changing?', '¿Por qué cambia?', 'Por que está mudando?'],
  save: ['Save changes', 'Guardar cambios', 'Salvar alterações'],
  saveApprove: ['Save and approve', 'Guardar y aprobar', 'Salvar e aprovar'],
  manageTitle: ['Reopen or delete', 'Reabrir o eliminar', 'Reabrir ou excluir'],
  helpReopen: [
    'Back to "Not sent". Amounts are cleared.',
    'Vuelve a «Sin enviar». Se quitan los importes.',
    'Volta para "Não enviado". Os valores são limpos.',
  ],
  helpDelete: [
    'Removes it from invoices, refunds and reports. The history keeps a copy.',
    'Lo quita de facturas, reembolsos e informes. El historial guarda una copia.',
    'Remove de faturas, reembolsos e relatórios. O histórico guarda uma cópia.',
  ],
  actReopen: ['Reopen as draft', 'Reabrir como borrador', 'Reabrir como rascunho'],
  actDelete: ['Delete', 'Eliminar', 'Excluir'],
  deleteConfirmExpense: [
    'Delete the expense of {amount} from {name}?',
    '¿Eliminar el gasto de {amount} de {name}?',
    'Excluir a despesa de {amount} de {name}?',
  ],
  draftAskExpense: [
    'This expense is on draft invoice {label}. Change it and take it off the draft?',
    'Este gasto está en el borrador de factura {label}. ¿Cambiarlo y quitarlo del borrador?',
    'Esta despesa está no rascunho de fatura {label}. Alterar e tirar do rascunho?',
  ],
  draftYes: [
    'Change and take off the draft',
    'Cambiar y quitar del borrador',
    'Alterar e tirar do rascunho',
  ],
  draftDone: [
    'Saved. Draft {label} needs a refresh.',
    'Guardado. Hay que actualizar el borrador {label}.',
    'Salvo. O rascunho {label} precisa ser atualizado.',
  ],
  draftEmptied: [
    'The draft had nothing left and was removed.',
    'El borrador quedó vacío y se eliminó.',
    'O rascunho ficou vazio e foi excluído.',
  ],
  saved: ['Saved.', 'Guardado.', 'Salvo.'],
  approvedDone: ['Saved and approved.', 'Guardado y aprobado.', 'Salvo e aprovado.'],
  reopenedDone: ['Reopened as draft.', 'Reabierto como borrador.', 'Reaberto como rascunho.'],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  useQuantity: [
    'Quantity x unit amount',
    'Cantidad x importe por unidad',
    'Quantidade x valor por unidade',
  ],
  quantity: ['Quantity', 'Cantidad', 'Quantidade'],
  nights: ['Nights', 'Noches', 'Noites'],
  unitAmount: [
    'Unit amount ({currency})',
    'Importe por unidad ({currency})',
    'Valor por unidade ({currency})',
  ],
  quantityTotal: ['Total: {amount}', 'Importe total: {amount}', 'Valor total: {amount}'],
  quantityInvalid: [
    'Enter a whole quantity from 1 to 999 and a unit amount greater than 0.',
    'Escribe una cantidad entera de 1 a 999 y un importe por unidad mayor que 0.',
    'Digite uma quantidade inteira de 1 a 999 e um valor por unidade maior que 0.',
  ],
  amountInvalid: [
    'Enter an amount greater than 0.',
    'Escribe un importe mayor que 0.',
    'Digite um valor maior que 0.',
  ],
  failed: ['Not saved: {reason}', 'No se guardó: {reason}', 'Não foi salvo: {reason}'],
  failedUnknown: [
    'Something went wrong. Nothing changed.',
    'Algo salió mal. No cambió nada.',
    'Algo deu errado. Nada mudou.',
  ],
  unavailable: [
    'Not possible now: {reason}',
    'No es posible ahora: {reason}',
    'Não é possível agora: {reason}',
  ],
  // Bulk bar of the project Expenses tab (plan 06 sections 5.5 and 8, catalogue 4.15).
  bulkSelected: [
    '{count} selected · {totals}',
    '{count} seleccionados · {totals}',
    '{count} selecionados · {totals}',
  ],
  bulkClear: ['Clear selection', 'Quitar selección', 'Limpar seleção'],
  bulkWhat: ['What needs to change?', '¿Qué hay que cambiar?', 'O que precisa mudar?'],
  bulkEdit: [
    'Change category or charge',
    'Cambiar categoría o cobro',
    'Alterar categoria ou cobrança',
  ],
  bulkEditHelp: [
    'Choose the category or client charge for the eligible expenses.',
    'Elige la categoría o el cobro al cliente para los gastos que se pueden modificar.',
    'Escolha a categoria ou a cobrança ao cliente para as despesas que podem ser alteradas.',
  ],
  bulkNewCategory: ['New category', 'Categoría nueva', 'Nova categoria'],
  bulkApply: ['{action} ({count})', '{action} ({count})', '{action} ({count})'],
  bulkCancel: ['Close', 'Cerrar', 'Fechar'],
  bulkNothingChanged: ['Nothing was changed.', 'No se cambió nada.', 'Nada foi alterado.'],
  bulkBlockedTitle: [
    '{count} of {total} cannot be changed',
    '{count} de {total} no se pueden cambiar',
    '{count} de {total} não podem ser alterados',
  ],
  bulkUntick: ['Untick these', 'Desmarcar estos', 'Desmarcar estes'],
  skipped: ['{changed} changed, {skipped} already set.', '{changed} modificados, {skipped} ya configurados.', '{changed} alteradas, {skipped} já configuradas.'],
  convert: ['Enter verified conversion', 'Introducir conversión verificada', 'Inserir conversão verificada'],
  bulkDone: ['Done: {count} changed.', 'Hecho: {count} cambiados.', 'Feito: {count} alterados.'],
  bulkDrafts: [
    '{count} are on draft invoices {labels}. They come off the drafts.',
    '{count} están en los borradores {labels}. Se quitan de los borradores.',
    '{count} estão nos rascunhos {labels}. Saem dos rascunhos.',
  ],
  bulkOnInvoice: ['On invoice {number}', 'En la factura {number}', 'Na fatura {number}'],
  bulkReadOnly: [
    'These expenses are selected for review. No bulk action is available for this selection.',
    'Estos gastos están seleccionados para revisión. No hay acciones en bloque disponibles para esta selección.',
    'Estas despesas estão selecionadas para revisão. Não há ações em grupo disponíveis para esta seleção.',
  ],
  bulkExcluded: [
    '{count} selected expenses will be skipped for this action.',
    'Esta acción omitirá {count} gastos seleccionados.',
    'Esta ação ignorará {count} despesas selecionadas.',
  ],
  fixReload: ['Reload', 'Recargar', 'Recarregar'],
  fixOpenInvoice: ['Open invoice', 'Abrir factura', 'Abrir fatura'],
  fixOpenReport: ['Open report', 'Abrir informe', 'Abrir relatório'],
  fixOpenCorrection: ['Open correction', 'Abrir corrección', 'Abrir correção'],
  fixEditInstead: ['Edit instead', 'Editar', 'Editar'],
  fixOpenReceipt: ['Open receipt', 'Abrir recibo', 'Abrir recibo'],
  fixRefunded: ['Open refund', 'Abrir reembolso', 'Abrir reembolso'],
  fixOpenRequest: ['Open request', 'Abrir solicitud', 'Abrir solicitação'],
  fixOpenDraft: ['Open draft', 'Abrir borrador', 'Abrir rascunho'],
  fixExtend: ['Extend the assignment', 'Ampliar la asignación', 'Estender a atribuição'],
} as const satisfies Record<string, Triple>;

/** One sentence per block code (OWNER_EXPENSE_BLOCK_CODES). */
const blockCopy = {
  not_found: [
    'This expense no longer exists.',
    'Este gasto ya no existe.',
    'Esta despesa não existe mais.',
  ],
  stale: [
    'Someone changed this. Reload and try again.',
    'Alguien cambió esto. Recarga e inténtalo de nuevo.',
    'Alguém alterou isto. Recarregue e tente de novo.',
  ],
  not_approved: [
    'Only approved expenses can be changed here.',
    'Aquí solo se pueden cambiar gastos aprobados.',
    'Aqui só é possível alterar despesas aprovadas.',
  ],
  not_editable: [
    'Rejected expenses cannot be edited. Reopen it first.',
    'Los gastos rechazados no se pueden editar. Reábrelo primero.',
    'Despesas rejeitadas não podem ser editadas. Reabra primeiro.',
  ],
  not_waiting: [
    'Only waiting expenses can be edited and approved.',
    'Solo se pueden editar y aprobar gastos en espera.',
    'Só é possível editar e aprovar despesas aguardando.',
  ],
  already_draft: ['It is already a draft.', 'Ya es un borrador.', 'Já é um rascunho.'],
  void_entry: ['This expense was deleted.', 'Este gasto se eliminó.', 'Esta despesa foi excluída.'],
  locked: [
    'Locked in a billing draft. Open the invoice first.',
    'Bloqueado en un borrador de facturación. Abre primero la factura.',
    'Bloqueado em um rascunho de faturamento. Abra a fatura primeiro.',
  ],
  on_invoice: [
    'On invoice {number}. Fix or cancel the invoice first.',
    'En la factura {number}. Corrige o anula primero la factura.',
    'Na fatura {number}. Corrija ou cancele a fatura primeiro.',
  ],
  on_approved_invoice: [
    'On invoice {number}. Fix or cancel the invoice first.',
    'En la factura {number}. Corrige o anula primero la factura.',
    'Na fatura {number}. Corrija ou cancele a fatura primeiro.',
  ],
  on_draft_invoice: [
    'On draft invoice {number}.',
    'En el borrador de factura {number}.',
    'No rascunho de fatura {number}.',
  ],
  correction_open: [
    'A correction is waiting. Finish or withdraw it.',
    'Hay una corrección pendiente. Termínala o retírala.',
    'Há uma correção pendente. Conclua ou retire.',
  ],
  correction_history: [
    'It has a correction history. You can edit it, not delete it.',
    'Tiene historial de correcciones. Puedes editarlo, no eliminarlo.',
    'Tem histórico de correções. Você pode editar, não excluir.',
  ],
  final_report: [
    'In a final report sent to the client.',
    'En un informe final enviado al cliente.',
    'Em um relatório final enviado ao cliente.',
  ],
  reimbursed: [
    'Open the reimbursement to record a confirmed full return. For historical entries without transfer evidence, reconcile the payment with Finance first.',
    'Abre el reembolso para registrar una devolución completa confirmada. Si es un registro histórico sin justificante de transferencia, concilia primero el pago con Finanzas.',
    'Abra o reembolso para registrar uma devolução integral confirmada. Para registros históricos sem comprovante da transferência, concilie o pagamento com Finanças primeiro.',
  ],
  shared_receipt: [
    'Linked to a shared receipt. The date cannot change here.',
    'Vinculado a un recibo compartido. Aquí no se puede cambiar la fecha.',
    'Ligado a um recibo compartilhado. A data não pode mudar aqui.',
  ],
  linked_request: [
    'Linked to a draft request. Withdraw it first.',
    'Vinculado a una solicitud en borrador. Retírala primero.',
    'Ligado a uma solicitação em rascunho. Retire-a primeiro.',
  ],
  no_assignment: [
    'No assignment for this person on that day.',
    'Sin asignación para esta persona ese día.',
    'Sem atribuição para esta pessoa nesse dia.',
  ],
  not_classified: [
    'Finance has not set the charge yet.',
    'Finanzas aún no ha fijado el cobro.',
    'Finanças ainda não definiu a cobrança.',
  ],
  already_external: [
    'Already marked as invoiced outside.',
    'Ya marcado como facturado fuera.',
    'Já marcado como faturado fora.',
  ],
  already_non_billable: [
    'Not charged to the client already.',
    'Ya no se cobra al cliente.',
    'Já não é cobrado do cliente.',
  ],
  not_external: [
    'Not marked as invoiced outside.',
    'No está marcado como facturado fuera.',
    'Não está marcado como faturado fora.',
  ],
  invalid_edit: [
    'Check the new values.',
    'Revisa los valores nuevos.',
    'Confira os novos valores.',
  ],
  no_change: ['Nothing would change.', 'No cambiaría nada.', 'Nada mudaria.'],
  owner_only: [
    'Only the owner can do this.',
    'Solo el propietario puede hacer esto.',
    'Só o proprietário pode fazer isto.',
  ],
  record_blocked: [
    'This expense cannot be changed here.',
    'Este gasto no se puede cambiar aquí.',
    'Esta despesa não pode ser alterada aqui.',
  ],
} as const satisfies Record<string, Triple>;

const onInvoiceNoNumber: Triple = [
  'On an invoice. Fix or cancel the invoice first.',
  'En una factura. Corrige o anula primero la factura.',
  'Em uma fatura. Corrija ou cancele a fatura primeiro.',
];

/** Server sentences (OwnerExpenseControls, its routes, classification) in the viewer's language. */
export const expenseOwnerControlsServerCopy: Readonly<Record<string, Triple>> = {
  'Choose a supported currency': ['Choose a supported currency', 'Elige una moneda admitida.', 'Escolha uma moeda aceita.'],
  'Enter the receipt amount in the selected currency': ['Enter the receipt amount in the selected currency', 'Introduce el importe del recibo en la moneda seleccionada.', 'Digite o valor do recibo na moeda selecionada.'],
  'The note must be 2000 characters or fewer': ['The note must be 2000 characters or fewer', 'Usa hasta 2000 caracteres para la nota.', 'Use até 2000 caracteres na nota.'],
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
  'Check the return date and bank reference': [
    'Check the return date and bank reference',
    'Revisa la fecha y la referencia bancaria de la devolución',
    'Confira a data e a referência bancária da devolução',
  ],
  'Nothing changed': ['Nothing changed', 'No cambió nada', 'Nada mudou'],
  'This expense is a quantity x unit amount. Change the quantity or the unit amount, or clear both for a plain amount.':
    [
      'This expense is a quantity x unit amount. Change the quantity or the unit amount, or clear both for a plain amount.',
      'Este gasto es una cantidad x importe por unidad. Cambia la cantidad o el importe por unidad, o quita ambos para un importe simple.',
      'Esta despesa é uma quantidade x valor por unidade. Altere a quantidade ou o valor por unidade, ou remova ambos para um valor simples.',
    ],
  'Expense amount must equal quantity x unit amount': [
    'Expense amount must equal quantity x unit amount',
    'El importe del gasto debe ser igual a cantidad x importe por unidad',
    'O valor da despesa deve ser igual a quantidade x valor por unidade',
  ],
  'Choose an Extras item of this person on this project': [
    'Choose an Extras item of this person on this project',
    'Elige un elemento de Extras de esta persona en este proyecto',
    'Escolha um item de Extras desta pessoa neste projeto',
  ],
  'Enter an amount greater than 0': [
    'Enter an amount greater than 0',
    'Escribe un importe mayor que 0',
    'Digite um valor maior que 0',
  ],
  'Enter a valid date': [
    'Enter a valid date',
    'Escribe una fecha válida',
    'Digite uma data válida',
  ],
  'Choose a valid category': [
    'Choose a valid category',
    'Elige una categoría válida',
    'Escolha uma categoria válida',
  ],
  'Owner administration required': [
    'Owner administration required',
    'Hace falta ser propietario',
    'É preciso ser o proprietário',
  ],
  'Owner or Finance role required': [
    'Owner or Finance role required',
    'Hace falta el rol de propietario o Finanzas',
    'É preciso o papel de proprietário ou Finanças',
  ],
  'Expense is not submitted': [
    'Expense is not submitted',
    'El gasto no está enviado',
    'A despesa não foi enviada',
  ],
  'Expense classification conflicts with the assignment policy': [
    'Expense classification conflicts with the assignment policy',
    'La clasificación del gasto no coincide con la política de la asignación',
    'A classificação da despesa não coincide com a política da alocação',
  ],
  'Expense reimbursement requires an exact currency conversion': [
    'Expense reimbursement requires an exact currency conversion',
    'El reembolso del gasto necesita una conversión de moneda exacta',
    'O reembolso da despesa precisa de uma conversão de moeda exata',
  ],
};

export type ExpenseOwnerControlsCopyKey = keyof typeof copy;
export const EXPENSE_OWNER_CONTROLS_COPY_KEYS = Object.keys(copy) as ExpenseOwnerControlsCopyKey[];
export const EXPENSE_OWNER_BLOCK_CODES = Object.keys(blockCopy) as Array<keyof typeof blockCopy>;

function index(locale: PortalLocale | string): 0 | 1 | 2 {
  return locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
}

function fill(text: string, params: Readonly<Record<string, string | number>>): string {
  return Object.entries(params).reduce<string>(
    (current, [name, value]) => current.replaceAll(`{${name}}`, String(value)),
    text,
  );
}

export function expenseOwnerControlsText(
  locale: PortalLocale | string,
  key: ExpenseOwnerControlsCopyKey,
  params: Readonly<Record<string, string | number>> = {},
): string {
  const effectiveKey = key === 'bulkSizeLimit' && Number(params.count) === 1 ? 'bulkSizeLimitOne' : key;
  return fill(copy[effectiveKey][index(locale)], params);
}

/** The sentence for a block code; unknown codes fall back to the generic one. */
export function expenseOwnerBlockText(
  locale: PortalLocale | string,
  code: string,
  params: Readonly<{ number?: string }> = {},
): string {
  if ((code === 'on_invoice' || code === 'on_approved_invoice') && !params.number)
    return onInvoiceNoNumber[index(locale)];
  const triple = (blockCopy as Record<string, Triple>)[code] ?? blockCopy.record_blocked;
  return fill(triple[index(locale)], { number: params.number ?? '' }).replace(/\s+\./u, '.');
}

export function expenseOwnerControlsReason(locale: PortalLocale | string, message: string): string {
  return (
    expenseOwnerControlsServerCopy[message]?.[index(locale)] ??
    externalIncomeServerText(locale, message) ??
    message
  );
}

/** The label of a fix button (OwnerExpenseFixAction). */
export function expenseOwnerFixLabel(locale: PortalLocale | string, action: string): string {
  const key: ExpenseOwnerControlsCopyKey =
    action === 'reload'
      ? 'fixReload'
      : action === 'open_invoice'
        ? 'fixOpenInvoice'
        : action === 'release_draft'
          ? 'fixOpenDraft'
          : action === 'open_report'
            ? 'fixOpenReport'
            : action === 'open_correction'
              ? 'fixOpenCorrection'
              : action === 'edit_instead'
                ? 'fixEditInstead'
                : action === 'open_receipt'
                  ? 'fixOpenReceipt'
                  : action === 'open_refund'
                    ? 'fixRefunded'
                    : action === 'open_request'
                      ? 'fixOpenRequest'
                      : action === 'extend_assignment'
                        ? 'fixExtend'
                        : 'fixReload';
  return expenseOwnerControlsText(locale, key);
}
