import type { PortalLocale } from '$lib/portal-i18n';
import { pluralKey } from '../plural';

/**
 * Copy for sending project files by e-mail (owner request 2026-12-08: "send all attachments
 * together with the invoice"): the attach picker in the invoice send form and the invoice's
 * e-mail history. Plain words, en / es (tú) / pt-BR. A key with a "<key>One" twin follows
 * the plural rule of the page language.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  attachSummary: [
    'Attach project files ({count} available)',
    'Adjuntar archivos del proyecto ({count} disponibles)',
    'Anexar arquivos do projeto ({count} disponíveis)',
  ],
  attachSummaryOne: [
    'Attach project files (1 available)',
    'Adjuntar archivos del proyecto (1 disponible)',
    'Anexar arquivos do projeto (1 disponível)',
  ],
  attachSummaryChosen: [
    'Attach project files ({chosen} of {count} chosen)',
    'Adjuntar archivos del proyecto ({chosen} de {count} elegidos)',
    'Anexar arquivos do projeto ({chosen} de {count} escolhidos)',
  ],
  attachSummaryEmpty: [
    'Attach project files (none yet)',
    'Adjuntar archivos del proyecto (aún no hay)',
    'Anexar arquivos do projeto (ainda não há)',
  ],
  attachLegend: ['Attach project files', 'Adjuntar archivos del proyecto', 'Anexar arquivos do projeto'],
  attachHelp: [
    'Each file goes as its own attachment, next to the invoice PDF. You will see the full list before anything is sent.',
    'Cada archivo va como un adjunto aparte, junto al PDF de la factura. Verás la lista completa antes de que se envíe nada.',
    'Cada arquivo vai como um anexo separado, junto com o PDF da fatura. Você verá a lista completa antes de qualquer envio.',
  ],
  groupReport: ['Reports', 'Informes', 'Relatórios'],
  groupReceipt: [
    'Receipts not in the invoice PDF',
    'Recibos que no están en el PDF de la factura',
    'Recibos que não estão no PDF da fatura',
  ],
  groupOther: ['Other files', 'Otros archivos', 'Outros arquivos'],
  selectAll: ['Select all that fit', 'Elegir todos los que caben', 'Escolher todos os que cabem'],
  clearAll: ['Clear selection', 'Quitar la selección', 'Limpar a seleção'],
  meter: ['{used} of {limit}', '{used} de {limit}', '{used} de {limit}'],
  meterLabel: ['Size of the chosen files', 'Tamaño de los archivos elegidos', 'Tamanho dos arquivos escolhidos'],
  chosenCount: ['{count} files chosen', '{count} archivos elegidos', '{count} arquivos escolhidos'],
  chosenCountOne: ['1 file chosen', '1 archivo elegido', '1 arquivo escolhido'],
  noneChosen: [
    'No files chosen. The invoice PDF goes alone.',
    'Ningún archivo elegido. El PDF de la factura va solo.',
    'Nenhum arquivo escolhido. O PDF da fatura vai sozinho.',
  ],
  overLimit: [
    'The chosen files are {used}; one email takes at most {limit}. Remove some files.',
    'Los archivos elegidos ocupan {used}; un correo admite como máximo {limit}. Quita algunos archivos.',
    'Os arquivos escolhidos têm {used}; um e-mail aceita no máximo {limit}. Remova alguns arquivos.',
  ],
  tooMany: [
    'Choose at most {max} files for one email.',
    'Elige como máximo {max} archivos para un correo.',
    'Escolha no máximo {max} arquivos para um e-mail.',
  ],
  sensitiveBadge: ['Sensitive', 'Sensible', 'Sensível'],
  sensitiveTick: [
    'I checked this file can go to the client',
    'He comprobado que este archivo puede ir al cliente',
    'Verifiquei que este arquivo pode ir para o cliente',
  ],
  sensitiveMissing: [
    'Tick “I checked this file can go to the client” for {file}.',
    'Marca “He comprobado que este archivo puede ir al cliente” en {file}.',
    'Marque “Verifiquei que este arquivo pode ir para o cliente” em {file}.',
  ],
  blockInInvoicePdf: [
    'Already inside the invoice PDF',
    'Ya está dentro del PDF de la factura',
    'Já está dentro do PDF da fatura',
  ],
  blockUnsupportedType: [
    'This file type cannot be sent by email',
    'Este tipo de archivo no se puede enviar por correo',
    'Este tipo de arquivo não pode ser enviado por e-mail',
  ],
  blockTooLarge: ['Too large for one email', 'Demasiado grande para un correo', 'Grande demais para um e-mail'],
  blockUnavailable: [
    'Not available to send (still being checked or blocked)',
    'No se puede enviar (aún en revisión o bloqueado)',
    'Não pode ser enviado (ainda em verificação ou bloqueado)',
  ],
  uploadedBy: ['{name}, {date}', '{name}, {date}', '{name}, {date}'],
  emptyTitle: ['No project documents yet', 'Aún no hay documentos del proyecto', 'Ainda não há documentos do projeto'],
  emptyHelp: [
    'Upload service reports and other files in Documents, then come back to send them with the invoice.',
    'Sube los informes de servicio y otros archivos en Documentos y vuelve para enviarlos con la factura.',
    'Envie os relatórios de serviço e outros arquivos em Documentos e volte para mandá-los com a fatura.',
  ],
  openDocuments: [
    'Open this project’s documents',
    'Abrir los documentos de este proyecto',
    'Abrir os documentos deste projeto',
  ],
  // Billed reports ticked automatically (owner request 2026-12-08).
  noteBilled: [
    'Report for billed work, already ticked',
    'Informe del trabajo facturado, ya marcado',
    'Relatório do trabalho faturado, já marcado',
  ],
  noteBilledNew: [
    'New report for billed work, already ticked',
    'Nuevo informe del trabajo facturado, ya marcado',
    'Novo relatório do trabalho faturado, já marcado',
  ],
  // Same notes once the owner unticks the row (browser check 2026-12-09).
  noteBilledUnticked: [
    'Report for billed work',
    'Informe del trabajo facturado',
    'Relatório do trabalho faturado',
  ],
  noteBilledNewUnticked: [
    'New report for billed work',
    'Nuevo informe del trabajo facturado',
    'Novo relatório do trabalho faturado',
  ],
  notePreviouslySentUnticked: [
    'Sent before with this invoice',
    'Enviado antes con esta factura',
    'Enviado antes com esta fatura',
  ],
  notePreviouslySent: [
    'Sent before with this invoice, ticked again',
    'Enviado antes con esta factura, marcado otra vez',
    'Enviado antes com esta fatura, marcado de novo',
  ],
  noteAlreadySent: [
    'Already sent with invoice {number}',
    'Ya enviado con la factura {number}',
    'Já enviado com a fatura {number}',
  ],
  noteSentWith: [
    'Goes with invoice {number} in this send',
    'Va con la factura {number} en este envío',
    'Vai com a fatura {number} neste envio',
  ],
  noteOverBudget: [
    'Not ticked: does not fit in one email',
    'No marcado: no cabe en un correo',
    'Não marcado: não cabe em um e-mail',
  ],
  receiptsInPdf: [
    '{count} receipts are already inside the invoice PDF.',
    '{count} recibos ya están dentro del PDF de la factura.',
    '{count} recibos já estão dentro do PDF da fatura.',
  ],
  receiptsInPdfOne: [
    '1 receipt is already inside the invoice PDF.',
    '1 recibo ya está dentro del PDF de la factura.',
    '1 recibo já está dentro do PDF da fatura.',
  ],
  billedTickedHelp: [
    'The reports for the billed work are ticked. Untick any you do not want to send.',
    'Los informes del trabajo facturado están marcados. Desmarca los que no quieras enviar.',
    'Os relatórios do trabalho faturado estão marcados. Desmarque os que não quiser enviar.',
  ],
  sentWithFiles: ['Attached: {list}.', 'Adjuntos: {list}.', 'Anexos: {list}.'],
  // E-mail history of the invoice.
  historyTitle: ['Email history', 'Historial de correos', 'Histórico de e-mails'],
  historyHelp: [
    'Each address gets its own email. Newest first.',
    'Cada dirección recibe su propio correo. Los más recientes primero.',
    'Cada endereço recebe seu próprio e-mail. Os mais recentes primeiro.',
  ],
  historyAttachments: ['Attachments', 'Adjuntos', 'Anexos'],
  historyBy: ['by {name}', 'por {name}', 'por {name}'],
  historyCc: ['CC', 'CC', 'CC'],
  historyWithFiles: ['Sent from Documents', 'Enviado desde Documentos', 'Enviado de Documentos'],
  historyShowAll: ['Show all {count} emails', 'Ver los {count} correos', 'Ver os {count} e-mails'],
  historyShowFewer: ['Show fewer', 'Ver menos', 'Ver menos'],
  statusQueued: ['Waiting to send', 'Pendiente de envío', 'Aguardando envio'],
  statusSending: ['Sending', 'Enviando', 'Enviando'],
  statusRetrying: ['Retrying', 'Reintentando', 'Tentando de novo'],
  statusAccepted: ['Accepted by the mail server', 'Aceptado por el servidor de correo', 'Aceito pelo servidor de e-mail'],
  statusFailed: ['Not delivered', 'No entregado', 'Não entregue'],
  statusUncertain: [
    'Unclear — check before sending again',
    'Dudoso: compruébalo antes de reenviar',
    'Incerto — verifique antes de reenviar',
  ],
} as const satisfies Record<string, Triple>;

export type DocumentEmailCopyKey = keyof typeof copy;

export function documentEmailText(
  locale: PortalLocale | string,
  key: DocumentEmailCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
  const chosen = pluralKey(locale, key, params, (candidate) => candidate in copy) as DocumentEmailCopyKey;
  const text: string = copy[chosen][index];
  return Object.entries(params).reduce<string>(
    (out, [name, value]) => out.replaceAll(`{${name}}`, String(value)),
    text,
  );
}
