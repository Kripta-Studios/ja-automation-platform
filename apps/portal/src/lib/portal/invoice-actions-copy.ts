import type { PortalLocale } from '$lib/portal-i18n';
import { pluralKey } from './plural';

/**
 * R2 invoice actions (plan 04 section 13, catalogue 12 section 4.16): "Fix this invoice",
 * "Cancel and make a new one", More > "Delete for good", cancelled invoices hidden by
 * default. The invoice title texts (catalogue 4.11) live here too, so the invoice page binds
 * one module. Plain words, en/es/pt. The catalogue (document 12) wins over document 04 where
 * the two differ.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  allInvoiceLines: ['Show all invoice lines', 'Ver todas las líneas de la factura', 'Mostrar todos os itens da fatura'],
  invoiceCalculation: ['Invoice amount breakdown', 'Desglose del importe de la factura', 'Composição do valor da fatura'],
  balanceCalculation: ['Outstanding balance calculation', 'Cálculo del saldo pendiente', 'Cálculo do saldo em aberto'],
  discountAmount: ['Discount', 'Descuento', 'Desconto'],
  lineEditor: ['Edit invoice lines', 'Editar líneas de factura', 'Editar itens da fatura'],
  lineQuantity: ['Quantity', 'Cantidad', 'Quantidade'],
  lineUnitPrice: ['Unit price', 'Precio unitario', 'Preço unitário'],
  lineSubtotal: ['Line subtotal before tax', 'Subtotal de la línea antes de impuestos', 'Subtotal do item antes dos impostos'],
  unitItem: ['items', 'unidades', 'unidades'],
  unitHours: ['hours', 'horas', 'horas'],
  unitDays: ['days', 'días', 'dias'],
  unitWeeks: ['weeks', 'semanas', 'semanas'],
  unitMonths: ['months', 'meses', 'meses'],
  // 4.16 Invoice actions
  fix: ['Fix this invoice', 'Corregir esta factura', 'Corrigir esta fatura'],
  fixHelp: [
    'For a wrong text, date or line. Same number; the old version is kept.',
    'Para un texto, fecha o línea incorrectos. Mismo número; se conserva la versión anterior.',
    'Para texto, data ou linha errados. Mesmo número; a versão anterior é mantida.',
  ],
  fixDone: [
    'Version {n} saved. Version {previous} is still available.',
    'Versión {n} guardada. La versión {previous} sigue disponible.',
    'Versão {n} salva. A versão {previous} continua disponível.',
  ],
  fixHint: [
    'Click any underlined value or a line of the invoice to fix it.',
    'Haz clic en un valor subrayado o en una línea de la factura para corregirlo.',
    'Clique em um valor sublinhado ou em uma linha da fatura para corrigi-lo.',
  ],
  cancel: ['Cancel and make a new one', 'Anular y hacer una nueva', 'Cancelar e fazer uma nova'],
  cancelOnly: ['Cancel invoice', 'Anular factura', 'Cancelar fatura'],
  deleteDraft: ['Delete draft', 'Eliminar borrador', 'Excluir rascunho'],
  cancelFinance: [
    'Finance and Money subtract this invoice from the billed total and the amount the client owes. Its number and history remain available. Worker pay and expense reimbursements are separate.',
    'Finanzas y Dinero descuentan esta factura de los ingresos facturados y del saldo que debe el cliente. Se conservan el número y el historial. Los pagos y reembolsos a trabajadores se gestionan por separado.',
    'Finanças e Dinheiro descontam esta fatura da receita faturada e do saldo que o cliente deve. O número e o histórico são preservados. Os pagamentos e reembolsos aos trabalhadores são tratados separadamente.',
  ],
  draftFinance: [
    'Deleting this draft releases its hours and expenses for billing again. The billed total and the amount the client owes stay the same.',
    'Al eliminar este borrador, sus horas y gastos vuelven a estar disponibles para facturar. Un borrador no genera ingresos facturados ni deuda del cliente.',
    'Excluir este rascunho libera suas horas e despesas para faturamento. Um rascunho não gera receita faturada nem dívida do cliente.',
  ],
  cancelHelp: [
    'For wrong hours, people or period. Frees its records; the new invoice gets the next number.',
    'Para horas, personas o periodo incorrectos. Libera sus registros; la nueva factura lleva el número siguiente.',
    'Para horas, pessoas ou período errados. Libera os registros; a nova fatura recebe o próximo número.',
  ],
  cancelConfirm: [
    'Cancel invoice {number}?',
    '¿Anular la factura {number}?',
    'Cancelar a fatura {number}?',
  ],
  cancelBody: [
    '{list} go back to "ready to invoice".',
    '{list} vuelven a «listo para facturar».',
    '{list} voltam para "pronto para faturar".',
  ],
  cancelBodyOne: [
    '{list} goes back to "ready to invoice".',
    '{list} vuelve a «listo para facturar».',
    '{list} volta para "pronto para faturar".',
  ],
  partEntries: ['{count} hours entries', '{count} registros de horas', '{count} registros de horas'],
  partEntriesOne: ['1 hours entry', '1 registro de horas', '1 registro de horas'],
  partExpenses: ['{count} expenses', '{count} gastos', '{count} despesas'],
  partExpensesOne: ['1 expense', '1 gasto', '1 despesa'],
  partDays: ['{count} extras days', '{count} días de extras', '{count} dias de extras'],
  partDaysOne: ['1 extras day', '1 día de extras', '1 dia de extras'],
  cancelSent: [
    'This invoice was sent to {name}. Tell them it is replaced.',
    'Esta factura se envió a {name}. Avísale de que se sustituye.',
    'Esta fatura foi enviada para {name}. Avise que ela foi substituída.',
  ],
  cancelReason: ['Reason (optional)', 'Motivo (opcional)', 'Motivo (opcional)'],
  cancelReasonDefault: [
    'Replaced by a new invoice',
    'Sustituida por una factura nueva',
    'Substituída por uma fatura nova',
  ],
  cancelYes: ['Cancel the invoice', 'Anular la factura', 'Cancelar a fatura'],
  cancelNo: ['Keep the invoice', 'Conservar la factura', 'Manter a fatura'],
  cancelling: ['Cancelling…', 'Anulando…', 'Cancelando…'],
  cancelled: ['Cancelled', 'Anulada', 'Cancelada'],
  cancelledDone: [
    'Invoice {number} cancelled. Its records are ready to invoice again.',
    'Factura {number} anulada. Sus registros se pueden facturar de nuevo.',
    'Fatura {number} cancelada. Os registros podem ser faturados de novo.',
  ],
  cancelFailed: [
    'The invoice was not cancelled. Reload the page and try again.',
    'La factura no se anuló. Recarga la página e inténtalo de nuevo.',
    'A fatura não foi cancelada. Recarregue a página e tente de novo.',
  ],
  blockChanged: [
    'This invoice changed since you opened it. Reload it first.',
    'Esta factura cambió desde que la abriste. Recárgala primero.',
    'Esta fatura mudou desde que você a abriu. Recarregue-a primeiro.',
  ],
  blockChangedFix: ['Reload the invoice', 'Recargar la factura', 'Recarregar a fatura'],
  replacesLink: ['Replaces {number}', 'Sustituye a {number}', 'Substitui {number}'],
  replacedByLink: ['Replaced by {number}', 'Sustituida por {number}', 'Substituída por {number}'],
  pending: [
    'Cancelled, not replaced yet.',
    'Anulada, aún sin sustituir.',
    'Cancelada, ainda não substituída.',
  ],
  pendingFix: ['Make the new one', 'Hacer la nueva', 'Fazer a nova'],
  showCancelled: ['Show cancelled', 'Ver anuladas', 'Ver canceladas'],
  more: ['More', 'Más', 'Mais'],
  deleteForGood: ['Delete for good', 'Eliminar para siempre', 'Excluir para sempre'],
  deleteForGoodHelp: [
    'Only for tests and mistakes the client never received. Removes the invoice and its file. No undo.',
    'Solo para pruebas y errores que el cliente nunca recibió. Elimina la factura y su archivo. No se puede deshacer.',
    'Só para testes e erros que o cliente nunca recebeu. Exclui a fatura e o arquivo. Não pode ser desfeito.',
  ],
  deleteForGoodType: [
    'Type {number} to delete',
    'Escribe {number} para eliminar',
    'Digite {number} para excluir',
  ],
  deleteForGoodYes: ['Delete for good', 'Eliminar para siempre', 'Excluir para sempre'],
  blockPayments: [
    'This invoice has payments. Reverse them first.',
    'Esta factura tiene pagos. Reviértelos primero.',
    'Esta fatura tem pagamentos. Estorne-os primeiro.',
  ],
  blockPaymentsFix: ['Open payments', 'Abrir pagos', 'Abrir pagamentos'],
  blockCredit: [
    'This invoice has a credit note. Cancel it from the credit note.',
    'Esta factura tiene un abono. Anúlala desde el abono.',
    'Esta fatura tem uma nota de crédito. Cancele a partir da nota de crédito.',
  ],
  blockCreditFix: ['Open credit note', 'Abrir abono', 'Abrir nota de crédito'],
  deleteDraftConfirm: [
    'Delete this draft? Its hours and expenses stay ready to invoice.',
    '¿Eliminar este borrador? Sus horas y gastos siguen listos para facturar.',
    'Excluir este rascunho? As horas e despesas continuam prontas para faturar.',
  ],
  invoicesEmpty: [
    'No invoices on this project yet.',
    'Aún no hay facturas en este proyecto.',
    'Ainda não há faturas neste projeto.',
  ],
  // Send form + confirmation (Álvaro 2026-12-04: no e-mail leaves without this dialog)
  ccHelp: [
    'Each address gets its own email.',
    'Cada dirección recibe su propio correo.',
    'Cada endereço recebe seu próprio e-mail.',
  ],
  sendConfirmTitle: [
    'Send invoice {number} by email?',
    '¿Enviar la factura {number} por correo?',
    'Enviar a fatura {number} por e-mail?',
  ],
  sendConfirmIntro: [
    'This is exactly what will be sent. Nothing is sent until you press "{button}".',
    'Esto es exactamente lo que se enviará. No se envía nada hasta que pulses «{button}».',
    'Isto é exatamente o que será enviado. Nada é enviado até você clicar em "{button}".',
  ],
  sendToLabel: ['To', 'Para', 'Para'],
  sendCcLabel: ['CC', 'CC', 'CC'],
  sendSubject: ['Subject', 'Asunto', 'Assunto'],
  sendText: ['Message', 'Mensaje', 'Mensagem'],
  sendAttachments: ['Attachments', 'Adjuntos', 'Anexos'],
  sendAttachmentsOne: ['Attachment', 'Adjunto', 'Anexo'],
  sendMessageTo: ['Message to {email}', 'Mensaje a {email}', 'Mensagem para {email}'],
  sendSeparate: [
    '{count} emails will be sent, one to each address.',
    'Se enviarán {count} correos, uno a cada dirección.',
    'Serão enviados {count} e-mails, um para cada endereço.',
  ],
  sendSeparateOne: [
    '1 email will be sent.',
    'Se enviará 1 correo.',
    'Será enviado 1 e-mail.',
  ],
  sendAlready: [
    'Already sent to: {list}.',
    'Ya se envió a: {list}.',
    'Já enviado para: {list}.',
  ],
  sendYes: ['Send {count} emails', 'Enviar {count} correos', 'Enviar {count} e-mails'],
  sendYesOne: ['Send the email', 'Enviar el correo', 'Enviar o e-mail'],
  sendNo: ["Don't send", 'No enviar', 'Não enviar'],
  sendPreparing: ['Preparing the email…', 'Preparando el correo…', 'Preparando o e-mail…'],
  sendPreviewFailed: [
    'The email could not be prepared. Nothing was sent.',
    'No se pudo preparar el correo. No se envió nada.',
    'Não foi possível preparar o e-mail. Nada foi enviado.',
  ],
  sendPreviewChanged: [
    'The email changed since you opened it. Check it again before sending.',
    'El correo cambió desde que lo abriste. Revísalo otra vez antes de enviarlo.',
    'O e-mail mudou desde que você o abriu. Confira de novo antes de enviar.',
  ],
  sendPreviewAgain: ['Show the new email', 'Ver el correo nuevo', 'Ver o novo e-mail'],
  sendNothingSent: ['Nothing was sent.', 'No se envió nada.', 'Nada foi enviado.'],
  fixNotSent: [
    'Nothing was sent to the client. Use "Send to" when you want to send this version.',
    'No se envió nada al cliente. Usa «Enviar a» cuando quieras enviar esta versión.',
    'Nada foi enviado ao cliente. Use "Enviar para" quando quiser enviar esta versão.',
  ],
  sendNewVersion: ['Send this version', 'Enviar esta versión', 'Enviar esta versão'],
  // More > Delete for good (13.4): payments go with the invoice, shown before the typed number
  deleteForGoodTitle: [
    'Delete invoice {number} for good?',
    '¿Eliminar la factura {number} para siempre?',
    'Excluir a fatura {number} para sempre?',
  ],
  deleteForGoodPayments: [
    'This invoice has {count} payments. They are deleted with it.',
    'Esta factura tiene {count} pagos. Se eliminan con ella.',
    'Esta fatura tem {count} pagamentos. Eles são excluídos junto com ela.',
  ],
  deleteForGoodPaymentsOne: [
    'This invoice has 1 payment. It is deleted with it.',
    'Esta factura tiene 1 pago. Se elimina con ella.',
    'Esta fatura tem 1 pagamento. Ele é excluído junto com ela.',
  ],
  deleteForGoodPaymentsTotal: ['Total: {amount}', 'Total: {amount}', 'Total: {amount}'],
  deleteForGoodPaymentsCheck: [
    'If a payment is real, reverse it first.',
    'Si un pago es real, reviértelo primero.',
    'Se um pagamento for real, estorne-o primeiro.',
  ],
  deleteForGoodTypeHelp: [
    'Type the number exactly as shown.',
    'Escribe el número tal como aparece.',
    'Digite o número exatamente como aparece.',
  ],
  deleteForGoodDone: ['Invoice {number} deleted.', 'Factura {number} eliminada.', 'Fatura {number} excluída.'],
  deleteDraftDone: ['Draft deleted.', 'Borrador eliminado.', 'Rascunho excluído.'],
  // 4.11 Invoice title
  title: ['Title on the invoice (optional)', 'Título en la factura (opcional)', 'Título na fatura (opcional)'],
  titleHelp: [
    'Printed under the heading, as you type it. Leave empty for none.',
    'Se imprime bajo el encabezado, tal como lo escribes. Déjalo vacío para no poner nada.',
    'Impresso abaixo do cabeçalho, como você digitar. Deixe vazio para não imprimir nada.',
  ],
  titlePlaceholder: [
    'e.g. Overhaul line 3, November',
    'p. ej. Revisión línea 3, noviembre',
    'ex.: Revisão linha 3, novembro',
  ],
  titleTooLong: ['Use 120 characters or fewer.', 'Usa 120 caracteres o menos.', 'Use até 120 caracteres.'],
  titleOneLine: [
    'Keep the title on one line.',
    'Escribe el título en una sola línea.',
    'Mantenha o título em uma linha.',
  ],
  titleIssued: [
    'Saving makes version {n} of this invoice.',
    'Al guardar se crea la versión {n} de esta factura.',
    'Ao salvar, é criada a versão {n} desta fatura.',
  ],
  titleSave: ['Save title', 'Guardar título', 'Salvar título'],
  titleSaving: ['Saving…', 'Guardando…', 'Salvando…'],
  titleSaved: ['Title saved.', 'Título guardado.', 'Título salvo.'],
  titleFailed: [
    'The title was not saved. Reload the invoice and try again.',
    'El título no se guardó. Recarga la factura e inténtalo de nuevo.',
    'O título não foi salvo. Recarregue a fatura e tente de novo.',
  ],
  titleCount: ['{count} of 120', '{count} de 120', '{count} de 120'],
} as const satisfies Record<string, Triple>;

export type InvoiceActionsCopyKey = keyof typeof copy;
export const INVOICE_ACTIONS_COPY_KEYS = Object.keys(copy) as InvoiceActionsCopyKey[];

export function invoiceActionsText(
  locale: PortalLocale,
  key: InvoiceActionsCopyKey,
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
