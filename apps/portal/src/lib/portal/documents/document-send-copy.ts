/**
 * Copy for "Send project files" from the Documents list (owner request 2026-12-08: send the
 * service reports a worker uploaded, with or without the invoice, in one step). Per-row
 * checkbox and "Send", the sticky "Send selected (N)" bar and the send dialog. Tuples are
 * en-US, es-ES, pt-BR. Recipient box labels reuse client-contacts-copy.ts.
 */
import type { PortalLocale } from '../../portal-i18n';

type Tuple = readonly [string, string, string];
const index = (locale: PortalLocale): 0 | 1 | 2 => (locale === 'es' ? 1 : locale === 'pt' ? 2 : 0);

const copy = {
  selectFile: ['Select {name} to send', 'Seleccionar {name} para enviar', 'Selecionar {name} para enviar'],
  selectShort: ['Select', 'Seleccionar', 'Selecionar'],
  otherProject: [
    'Files of {project} are selected. Send or clear them to choose files of another project.',
    'Hay archivos de {project} seleccionados. Envíalos o quita la selección para elegir archivos de otro proyecto.',
    'Há arquivos de {project} selecionados. Envie-os ou limpe a seleção para escolher arquivos de outro projeto.',
  ],
  maxCount: [
    'At most {count} files per email.',
    'Como máximo {count} archivos por correo.',
    'No máximo {count} arquivos por e-mail.',
  ],
  barSelected: [
    '{count} selected · {project}',
    '{count} seleccionados · {project}',
    '{count} selecionados · {project}',
  ],
  sendSelected: ['Send selected ({count})', 'Enviar seleccionados ({count})', 'Enviar selecionados ({count})'],
  clear: ['Clear', 'Quitar selección', 'Limpar'],
  sendRow: ['Send', 'Enviar', 'Enviar'],
  sendRowLabel: ['Send {name} by email', 'Enviar {name} por correo', 'Enviar {name} por e-mail'],
  title: ['Send project files', 'Enviar archivos del proyecto', 'Enviar arquivos do projeto'],
  lead: [
    'Nothing is sent until you check the email and press Send email.',
    'No se envía nada hasta que revises el correo y pulses Enviar correo.',
    'Nada é enviado até você conferir o e-mail e pressionar Enviar e-mail.',
  ],
  loading: ['Loading…', 'Cargando…', 'Carregando…'],
  loadFailed: [
    'The send form could not be loaded. Try again.',
    'No se pudo cargar el formulario de envío. Inténtalo de nuevo.',
    'Não foi possível carregar o formulário de envio. Tente novamente.',
  ],
  retry: ['Try again', 'Reintentar', 'Tentar novamente'],
  close: ['Close', 'Cerrar', 'Fechar'],
  recipients: ['Recipients', 'Destinatarios', 'Destinatários'],
  recipientsHelp: [
    'Tick people of this project or type an address. Each address gets its own email with the same files.',
    'Marca personas de este proyecto o escribe una dirección. Cada dirección recibe su propio correo con los mismos archivos.',
    'Marque pessoas deste projeto ou digite um endereço. Cada endereço recebe seu próprio e-mail com os mesmos arquivos.',
  ],
  group_billing_contact: ['Client billing', 'Facturación del cliente', 'Faturamento do cliente'],
  group_client_contact: ['Client contacts', 'Contactos del cliente', 'Contatos do cliente'],
  group_onsite_contact: ['On-site contact', 'Contacto en obra', 'Contato no local'],
  group_team_member: ['Team', 'Equipo', 'Equipe'],
  teamHiddenInvoice: [
    'With an invoice attached, the email goes to client addresses only, so the team is not listed.',
    'Con una factura adjunta, el correo solo va a direcciones del cliente, por eso no aparece el equipo.',
    'Com uma fatura anexada, o e-mail vai apenas para endereços do cliente, por isso a equipe não aparece.',
  ],
  noPeople: [
    'Nobody on this project has an email address yet. Type an address.',
    'Nadie en este proyecto tiene correo todavía. Escribe una dirección.',
    'Ninguém neste projeto tem e-mail ainda. Digite um endereço.',
  ],
  subject: ['Subject', 'Asunto', 'Assunto'],
  message: ['Message', 'Mensaje', 'Mensagem'],
  invoice: ['Related invoice (optional)', 'Factura relacionada (opcional)', 'Fatura relacionada (opcional)'],
  invoiceNone: ['No invoice', 'Sin factura', 'Sem fatura'],
  invoiceHelp: [
    'Its PDF goes first. Receipts already inside the invoice PDF are not attached again.',
    'Su PDF va primero. Los recibos que ya están dentro del PDF de la factura no se adjuntan otra vez.',
    'O PDF vai primeiro. Recibos que já estão no PDF da fatura não são anexados de novo.',
  ],
  invoiceNoneAvailable: [
    'This project has no issued invoice with a ready PDF.',
    'Este proyecto no tiene facturas emitidas con PDF listo.',
    'Este projeto não tem faturas emitidas com PDF pronto.',
  ],
  files: ['Files to send', 'Archivos para enviar', 'Arquivos para enviar'],
  filesNone: ['No file is chosen yet.', 'Aún no hay archivos elegidos.', 'Nenhum arquivo escolhido ainda.'],
  addMore: [
    'Add more files from this project ({count})',
    'Añadir más archivos de este proyecto ({count})',
    'Adicionar mais arquivos deste projeto ({count})',
  ],
  group_report: ['Reports', 'Informes', 'Relatórios'],
  group_receipt: ['Receipts', 'Recibos', 'Recibos'],
  group_other: ['Other files', 'Otros archivos', 'Outros arquivos'],
  sensitive: ['Sensitive', 'Sensible', 'Sensível'],
  sensitiveTick: [
    'I checked this file can go to the client',
    'He comprobado que este archivo puede ir al cliente',
    'Conferi que este arquivo pode ir para o cliente',
  ],
  block_in_invoice_pdf: [
    'Already inside the invoice PDF',
    'Ya está dentro del PDF de la factura',
    'Já está dentro do PDF da fatura',
  ],
  block_unsupported_type: [
    'This file type cannot be sent by email',
    'Este tipo de archivo no se puede enviar por correo',
    'Este tipo de arquivo não pode ser enviado por e-mail',
  ],
  block_too_large: ['Too large for email', 'Demasiado grande para el correo', 'Grande demais para e-mail'],
  block_unavailable: ['Not available', 'No disponible', 'Indisponível'],
  leftOut: [
    '{count} of the selected files cannot be sent and were left out: {names}.',
    '{count} de los archivos seleccionados no se pueden enviar y se han dejado fuera: {names}.',
    '{count} dos arquivos selecionados não podem ser enviados e ficaram de fora: {names}.',
  ],
  meter: ['{used} of {limit}', '{used} de {limit}', '{used} de {limit}'],
  meterLabel: ['Size of the files', 'Tamaño de los archivos', 'Tamanho dos arquivos'],
  meterOver: [
    'Too large for one email. Remove files to stay under {limit}.',
    'Demasiado grande para un correo. Quita archivos para no pasar de {limit}.',
    'Grande demais para um e-mail. Remova arquivos para ficar abaixo de {limit}.',
  ],
  meterInvoice: [
    'With the invoice PDF the whole email must stay under {limit}.',
    'Con el PDF de la factura, el correo completo no puede pasar de {limit}.',
    'Com o PDF da fatura, o e-mail inteiro deve ficar abaixo de {limit}.',
  ],
  noFiles: ['Choose at least one file.', 'Elige al menos un archivo.', 'Escolha pelo menos um arquivo.'],
  tooManyFiles: [
    'Choose at most {count} files.',
    'Elige como máximo {count} archivos.',
    'Escolha no máximo {count} arquivos.',
  ],
  sensitiveMissing: [
    'Tick “I checked this file can go to the client” for each sensitive file.',
    'Marca “He comprobado que este archivo puede ir al cliente” en cada archivo sensible.',
    'Marque “Conferi que este arquivo pode ir para o cliente” em cada arquivo sensível.',
  ],
  subjectBad: [
    'Write a subject of 1 to 200 characters on one line.',
    'Escribe un asunto de 1 a 200 caracteres en una línea.',
    'Escreva um assunto de 1 a 200 caracteres em uma linha.',
  ],
  bodyBad: [
    'Write a message of 1 to 5000 characters.',
    'Escribe un mensaje de 1 a 5000 caracteres.',
    'Escreva uma mensagem de 1 a 5000 caracteres.',
  ],
  review: ['Check the email', 'Revisar el correo', 'Conferir o e-mail'],
  reviewing: ['Preparing the email…', 'Preparando el correo…', 'Preparando o e-mail…'],
  nothingSent: ['Nothing was sent.', 'No se ha enviado nada.', 'Nada foi enviado.'],
  separate: [
    'Each address gets its own email with the same files.',
    'Cada dirección recibe su propio correo con los mismos archivos.',
    'Cada endereço recebe seu próprio e-mail com os mesmos arquivos.',
  ],
  filesOne: ['1 file', '1 archivo', '1 arquivo'],
  filesMany: ['{count} files', '{count} archivos', '{count} arquivos'],
  withInvoice: ['invoice {number} and {files}', 'la factura {number} y {files}', 'a fatura {number} e {files}'],
  doneQueued: [
    'Email queued: {what} to {people}.',
    'Correo en cola: {what} a {people}.',
    'E-mail na fila: {what} para {people}.',
  ],
  doneSent: ['Sent: {what} to {people}.', 'Enviado: {what} a {people}.', 'Enviado: {what} para {people}.'],
  doneFiles: ['Files: {names}.', 'Archivos: {names}.', 'Arquivos: {names}.'],
  doneAlready: [
    'Already requested earlier, not queued again: {people}.',
    'Ya se pidió antes, no se volvió a poner en cola: {people}.',
    'Já foi pedido antes, não entrou na fila de novo: {people}.',
  ],
  subjectReports: ['Service reports — {project}', 'Informes de servicio — {project}', 'Relatórios de serviço — {project}'],
  subjectDocuments: ['Project documents — {project}', 'Documentos del proyecto — {project}', 'Documentos do projeto — {project}'],
  subjectInvoice: [
    'Invoice {number} and project documents — {project}',
    'Factura {number} y documentos del proyecto — {project}',
    'Fatura {number} e documentos do projeto — {project}',
  ],
  bodyDefault: [
    'Hello,\n\nPlease find attached {what} for project {project}.\n\nKind regards,\n{sender}',
    'Hola:\n\nAdjuntamos {what} del proyecto {project}.\n\nUn saludo,\n{sender}',
    'Olá,\n\nSegue em anexo {what} do projeto {project}.\n\nAtenciosamente,\n{sender}',
  ],
  whatReports: ['the service reports', 'los informes de servicio', 'os relatórios de serviço'],
  whatDocuments: ['the project documents', 'los documentos', 'os documentos'],
  whatInvoice: [
    'invoice {number} and the project documents',
    'la factura {number} y los documentos',
    'a fatura {number} e os documentos',
  ],
} satisfies Record<string, Tuple>;

export type DocumentSendCopyKey = keyof typeof copy;

/** Every key with its three languages (for tests). */
export const DOCUMENT_SEND_COPY: Readonly<Record<DocumentSendCopyKey, Tuple>> = copy;

export function documentSendCopy(
  locale: PortalLocale,
  key: DocumentSendCopyKey,
  params: Record<string, string | number> = {},
): string {
  return copy[key][index(locale)].replace(/\{(\w+)\}/gu, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
