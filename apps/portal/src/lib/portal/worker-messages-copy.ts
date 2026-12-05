import type { PortalLocale } from '$lib/portal-i18n';

/**
 * R5 messages to workers and the "Missing" list, owner and back-office side (plan 12, 4.19;
 * design plan 10, sections 5 and 6). The worker's side lives in @ja/domain
 * (worker-message-text.ts) so the inbox, Home and the e-mail share one text.
 *
 * Keys under "UI: confirmation" are not in the plan 12 catalogue. They implement Álvaro's rule
 * of 2026-12-04: nothing is sent, in the app or by e-mail, before the sender has seen who gets
 * it, the exact text and the channel, and every e-mail with its To, CC, subject, text and
 * attachments, and has accepted it.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  missing: ['Missing', 'Falta', 'Falta'],
  missingHelp: [
    'People who were planned to work and have not sent hours or a daily report. Tick them and send a message.',
    'Personas que tenían trabajo previsto y no han enviado horas o informe diario. Márcalas y envía un mensaje.',
    'Pessoas que tinham trabalho previsto e não enviaram horas ou relatório diário. Marque e envie uma mensagem.',
  ],
  missingHours: ['No hours for {days}', 'Sin horas el {days}', 'Sem horas em {days}'],
  missingReport: [
    'No daily report for {days}',
    'Sin informe diario el {days}',
    'Sem relatório diário em {days}',
  ],
  missingEmpty: [
    'Nothing is missing. Everyone has sent their hours and reports.',
    'No falta nada. Todos han enviado sus horas e informes.',
    'Não falta nada. Todos enviaram as horas e os relatórios.',
  ],
  send: ['Send message', 'Enviar mensaje', 'Enviar mensagem'],
  sendMany: ['Message {count} people', 'Escribir a {count} personas', 'Enviar mensagem a {count} pessoas'],
  topic: ['About', 'Sobre', 'Sobre'],
  topicHours: ['Hours', 'Horas', 'Horas'],
  topicExpenses: ['Expenses', 'Gastos', 'Despesas'],
  topicReport: ['Daily report', 'Informe diario', 'Relatório diário'],
  topicOther: ['Something else', 'Otra cosa', 'Outro assunto'],
  text: ['Message', 'Mensaje', 'Mensagem'],
  textHelp: [
    'The worker reads it on Home and in the inbox. Up to 500 characters.',
    'El trabajador lo lee en Inicio y en su buzón. Hasta 500 caracteres.',
    'O trabalhador lê na página inicial e na caixa de entrada. Até 500 caracteres.',
  ],
  alsoEmail: ['Also send by e-mail', 'Enviar también por correo', 'Enviar também por e-mail'],
  alsoEmailHelp: [
    'Sends the same text to {email}. Leave off if the worker uses the app every day.',
    'Envía el mismo texto a {email}. Déjalo desactivado si el trabajador usa la app a diario.',
    'Envia o mesmo texto para {email}. Deixe desligado se o trabalhador usa o app todo dia.',
  ],
  noEmail: [
    '{name} has no e-mail address. The message goes to the app only.',
    '{name} no tiene correo. El mensaje solo llega a la app.',
    '{name} não tem e-mail. A mensagem vai só para o app.',
  ],
  tooLong: ['Use 500 characters or fewer.', 'Usa 500 caracteres o menos.', 'Use até 500 caracteres.'],
  sentOne: ['Message sent to {name}.', 'Mensaje enviado a {name}.', 'Mensagem enviada para {name}.'],
  sentMany: [
    'Message sent to {count} people.',
    'Mensaje enviado a {count} personas.',
    'Mensagem enviada para {count} pessoas.',
  ],
  stSent: ['Sent', 'Enviado', 'Enviada'],
  stRead: ['Read', 'Leído', 'Lida'],
  stDone: ['Done', 'Hecho', 'Concluída'],
  doneAuto: [
    'Done: {name} sent it on {date}.',
    'Hecho: {name} lo envió el {date}.',
    'Concluída: {name} enviou em {date}.',
  ],
  emailFailed: [
    'The e-mail to {name} was not delivered. The message is in the app.',
    'El correo a {name} no se entregó. El mensaje está en la app.',
    'O e-mail para {name} não foi entregue. A mensagem está no app.',
  ],
  emailFailedFix: ['Check the address', 'Revisar la dirección', 'Conferir o endereço'],
  messagesEmpty: [
    'No messages sent yet.',
    'Aún no has enviado mensajes.',
    'Nenhuma mensagem enviada ainda.',
  ],
  // Plan 10, 5.7-5.8 (same meaning, catalogue has no entry).
  skippedToday: ['Already asked today.', 'Ya se le pidió hoy.', 'Já foi pedido hoje.'],
  cancelMessage: ['Cancel message', 'Cancelar mensaje', 'Cancelar mensagem'],
  textHint: [
    'Do not write amounts or rates.',
    'No escribas importes ni tarifas.',
    'Não escreva valores nem tarifas.',
  ],
  // UI: form
  sheetTitle: ['Message to {name}', 'Mensaje para {name}', 'Mensagem para {name}'],
  sheetTitleMany: ['Message to {count} people', 'Mensaje para {count} personas', 'Mensagem para {count} pessoas'],
  project: ['Project', 'Proyecto', 'Projeto'],
  noProject: ['No project', 'Sin proyecto', 'Sem projeto'],
  dateFrom: ['From', 'Desde', 'De'],
  dateTo: ['To', 'Hasta', 'Até'],
  emailLanguage: ['E-mail language', 'Idioma del correo', 'Idioma do e-mail'],
  next: ['Check and send', 'Revisar y enviar', 'Conferir e enviar'],
  close: ['Close', 'Cerrar', 'Fechar'],
  sentList: ['Messages sent', 'Mensajes enviados', 'Mensagens enviadas'],
  asked: ['Asked on {date}', 'Pedido el {date}', 'Pedido em {date}'],
  stCancelled: ['Cancelled', 'Cancelado', 'Cancelada'],
  stWaiting: ['Waiting', 'Esperando', 'Aguardando'],
  // UI: confirmation (Álvaro, 2026-12-04)
  confirmTitle: ['Check before sending', 'Revisa antes de enviar', 'Confira antes de enviar'],
  confirmIntro: [
    'Nothing has been sent yet. Check who gets it, the text and how it is sent.',
    'Aún no se ha enviado nada. Revisa quién lo recibe, el texto y cómo se envía.',
    'Nada foi enviado ainda. Confira quem recebe, o texto e como é enviado.',
  ],
  confirmWho: ['Who gets it', 'Quién lo recibe', 'Quem recebe'],
  confirmText: ['Text in the app', 'Texto en la app', 'Texto no app'],
  confirmTextNote: [
    'Each worker reads the fixed sentence in his own language.',
    'Cada trabajador lee la frase fija en su idioma.',
    'Cada trabalhador lê a frase fixa no seu idioma.',
  ],
  confirmChannel: ['How', 'Cómo', 'Como'],
  channelApp: ['In the app only. No e-mail is sent.', 'Solo en la app. No se envía ningún correo.', 'Só no app. Nenhum e-mail é enviado.'],
  channelEmail: [
    'In the app and {count} e-mails, exactly as shown below.',
    'En la app y {count} correos, exactamente como se ven abajo.',
    'No app e {count} e-mails, exatamente como abaixo.',
  ],
  channelEmailOne: [
    'In the app and 1 e-mail, exactly as shown below.',
    'En la app y 1 correo, exactamente como se ve abajo.',
    'No app e 1 e-mail, exatamente como abaixo.',
  ],
  emailTo: ['To', 'Para', 'Para'],
  emailCc: ['CC', 'CC', 'CC'],
  emailSubject: ['Subject', 'Asunto', 'Assunto'],
  emailBody: ['Text', 'Texto', 'Texto'],
  emailAttachments: ['Attachments', 'Adjuntos', 'Anexos'],
  none: ['None', 'Ninguno', 'Nenhum'],
  skippedTitle: ['Not sent to', 'No se envía a', 'Não é enviado para'],
  skipNotOnProject: ['not on this project', 'no está en este proyecto', 'não está neste projeto'],
  skipInactive: ['not active', 'no está activo', 'não está ativo'],
  skipToday: ['already asked today', 'ya se le pidió hoy', 'já foi pedido hoje'],
  skipLimit: ['daily limit reached', 'límite diario alcanzado', 'limite diário atingido'],
  nobody: [
    'Nobody would get this message. Change the people, the project or the dates.',
    'Nadie recibiría este mensaje. Cambia las personas, el proyecto o las fechas.',
    'Ninguém receberia esta mensagem. Mude as pessoas, o projeto ou as datas.',
  ],
  confirmSend: ['Yes, send', 'Sí, enviar', 'Sim, enviar'],
  confirmSendEmail: ['Yes, send with e-mail', 'Sí, enviar con correo', 'Sim, enviar com e-mail'],
  back: ['Back', 'Volver', 'Voltar'],
  sending: ['Sending…', 'Enviando…', 'Enviando…'],
  failed: [
    'Nothing was sent. Try again.',
    'No se envió nada. Vuelve a intentarlo.',
    'Nada foi enviado. Tente de novo.',
  ],
  schemaMissing: [
    'This needs the database update. Ask the administrator.',
    'Esto necesita la actualización de la base de datos. Pídeselo al administrador.',
    'Isto precisa da atualização do banco de dados. Peça ao administrador.',
  ],
  emailChanged: [
    'The e-mail changed since you checked it. Check it again before sending.',
    'El correo cambió desde que lo revisaste. Revísalo otra vez antes de enviar.',
    'O e-mail mudou desde que você conferiu. Confira de novo antes de enviar.',
  ],
  // Plan 12, 4.19 `add for him`: opens the hours entry for that person, project and day.
  reviewSchedule: ['Review project schedule', 'Revisar el horario del proyecto', 'Rever o horário do projeto'],
  reviewAssignment: ['Review assignment dates', 'Revisar las fechas de asignación', 'Rever as datas da atribuição'],
  addHours: [
    'Add hours for this person',
    'Añadir horas por esta persona',
    'Adicionar horas por esta pessoa',
  ],
} as const satisfies Record<string, Triple>;

export type WorkerMessagesCopyKey = keyof typeof copy;
export const WORKER_MESSAGES_COPY_KEYS = Object.keys(copy) as WorkerMessagesCopyKey[];

const index = (locale: PortalLocale | string): 0 | 1 | 2 =>
  locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;

export function workerMessagesText(
  locale: PortalLocale | string,
  key: WorkerMessagesCopyKey,
  params: Record<string, string | number> = {},
): string {
  return Object.entries(params).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    copy[key][index(locale)],
  );
}

/** Server messages of the message routes, in the sender's language (English when unknown). */
const serverCopy: Record<string, Triple> = {
  'This needs the database update. Ask the administrator.': copy.schemaMissing,
  // Messages of the canonical EmailConfirmationError (core/email-preview.ts).
  'The email changed after it was previewed. Review it again before sending.': copy.emailChanged,
  'Email confirmation required': [
    'Confirm the e-mail before sending: check the recipients and the text.',
    'Confirma el correo antes de enviar: revisa los destinatarios y el texto.',
    'Confirme o e-mail antes de enviar: confira os destinatários e o texto.',
  ],
  'Use 500 characters or fewer.': copy.tooLong,
  'Write the message': ['Write the message.', 'Escribe el mensaje.', 'Escreva a mensagem.'],
  'Choose the dates you are asking about': [
    'Choose the dates you are asking about.',
    'Elige las fechas por las que preguntas.',
    'Escolha as datas sobre as quais você pergunta.',
  ],
  'Choose the project': ['Choose the project.', 'Elige el proyecto.', 'Escolha o projeto.'],
  'Choose a shorter date range': [
    'Choose a shorter date range.',
    'Elige un periodo más corto.',
    'Escolha um período mais curto.',
  ],
  'Only the owner or the back office can message workers.': [
    'Only the owner or the back office can message workers.',
    'Solo el propietario o el back office pueden escribir a los trabajadores.',
    'Só o proprietário ou o back office podem enviar mensagens aos trabalhadores.',
  ],
};

export function workerMessagesReason(locale: PortalLocale | string, message: string): string {
  return serverCopy[message]?.[index(locale)] ?? message;
}
