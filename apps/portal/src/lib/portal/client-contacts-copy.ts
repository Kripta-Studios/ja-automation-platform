import type { PortalLocale } from '$lib/portal-i18n';
import { pluralKey } from './plural';

/**
 * R2 contacts and send form (plan 04 section 9, catalogue 12 section 4.12): archive with
 * Undo instead of delete, the send form with To / CC chips, the client's contacts and an
 * inline "Add contact". Plain words, en/es/pt. R3 office keys are added with the offices.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  sendTo: ['Send to', 'Enviar a', 'Enviar para'],
  sendToHelp: [
    'The people who receive this invoice by e-mail. Tick a contact or add one.',
    'Las personas que reciben esta factura por correo. Marca un contacto o añade uno.',
    'As pessoas que recebem esta fatura por e-mail. Marque um contato ou adicione um.',
  ],
  recipientsUnavailable: ['The recipients could not be loaded. Try again.', 'No se pudieron cargar los destinatarios. Inténtalo de nuevo.', 'Não foi possível carregar os destinatários. Tente novamente.'],
  retry: ['Try again', 'Reintentar', 'Tentar novamente'],
  cc: ['Copy to (CC)', 'Copia a (CC)', 'Cópia para (CC)'],
  copyMe: ['Send me a copy', 'Enviarme una copia', 'Enviar uma cópia para mim'],
  addContact: ['Add contact', 'Añadir contacto', 'Adicionar contato'],
  fieldName: ['Name', 'Nombre', 'Nome'],
  fieldEmail: ['E-mail', 'Correo', 'E-mail'],
  fieldRole: ['Role', 'Cargo', 'Cargo'],
  emailBad: [
    'Check this e-mail address.',
    'Revisa esta dirección de correo.',
    'Confira este endereço de e-mail.',
  ],
  noRecipient: ['Add at least one person.', 'Añade al menos una persona.', 'Adicione pelo menos uma pessoa.'],
  noRecipientFix: ['Add contact', 'Añadir contacto', 'Adicionar contato'],
  tooMany: [
    'Use 5 addresses or fewer in each box.',
    'Usa 5 direcciones o menos en cada casilla.',
    'Use até 5 endereços em cada campo.',
  ],
  send: ['Send', 'Enviar', 'Enviar'],
  sending: ['Sending…', 'Enviando…', 'Enviando…'],
  pairConfirmHelp: [
    'Check both messages. Press Send both to queue a separate delivery to each address.',
    'Revisa los dos mensajes. Pulsa Enviar las dos para preparar una entrega independiente a cada dirección.',
    'Confira as duas mensagens. Pressione Enviar as duas para colocar na fila uma entrega separada por endereço.',
  ],
  pairRecorded: [
    'Delivery requests recorded for both invoices. Open either invoice to check its delivery history.',
    'Se ha registrado el envío de las dos facturas. Abre cada factura para consultar su historial de entrega.',
    'Envios registrados para as duas faturas. Abra cada fatura para consultar o histórico de entrega.',
  ],
  pairPreviewFailed: [
    'Open each invoice to check its recipients and PDF, then try again.',
    'Abre cada factura para comprobar sus destinatarios y el PDF. Después vuelve a intentarlo.',
    'Abra cada fatura para conferir os destinatários e o PDF. Depois tente novamente.',
  ],
  pairSendFailed: [
    'Check the delivery history of both invoices, then review the messages again before sending.',
    'Comprueba el historial de entrega de ambas facturas y vuelve a revisar los mensajes antes de enviarlos.',
    'Confira o histórico de entrega das duas faturas e reveja as mensagens antes de enviar.',
  ],
  sendBoth: ['Send both', 'Enviar las dos', 'Enviar as duas'],
  sent: ['Sent to {name}.', 'Enviado a {name}.', 'Enviado para {name}.'],
  sentMore: [
    'Sent to {name} and {count} more.',
    'Enviado a {name} y {count} más.',
    'Enviado para {name} e mais {count}.',
  ],
  sendFailed: [
    'Nothing was sent. Check the addresses and try again.',
    'No se envió nada. Revisa las direcciones e inténtalo de nuevo.',
    'Nada foi enviado. Confira os endereços e tente de novo.',
  ],
  pdfWaiting: [
    'The PDF is still being made. Send it when it is ready.',
    'El PDF aún se está generando. Envíalo cuando esté listo.',
    'O PDF ainda está sendo gerado. Envie quando estiver pronto.',
  ],
  addTo: ['Add to "Send to"', 'Añadir a «Enviar a»', 'Adicionar a "Enviar para"'],
  addCc: ['Add to CC', 'Añadir a CC', 'Adicionar a CC'],
  remove: ['Remove {name}', 'Quitar a {name}', 'Remover {name}'],
  typeEmail: [
    'Type an e-mail and press Enter',
    'Escribe un correo y pulsa Intro',
    'Digite um e-mail e pressione Enter',
  ],
  contactSaved: [
    'Contact saved and added.',
    'Contacto guardado y añadido.',
    'Contato salvo e adicionado.',
  ],
  contactNotSaved: [
    'The contact was not saved. Check the name and e-mail.',
    'El contacto no se guardó. Revisa el nombre y el correo.',
    'O contato não foi salvo. Confira o nome e o e-mail.',
  ],
  saveContact: ['Save contact', 'Guardar contacto', 'Salvar contato'],
  close: ['Close', 'Cerrar', 'Fechar'],
  archive: ['Archive', 'Archivar', 'Arquivar'],
  archived: ['Contact archived.', 'Contacto archivado.', 'Contato arquivado.'],
  archiveFailed: [
    'The contact was not archived. Reload and try again.',
    'El contacto no se archivó. Recarga e inténtalo de nuevo.',
    'O contato não foi arquivado. Recarregue e tente de novo.',
  ],
  undo: ['Undo', 'Deshacer', 'Desfazer'],
  restored: ['Contact restored.', 'Contacto restaurado.', 'Contato restaurado.'],
  showArchived: ['Show archived ({count})', 'Ver archivados ({count})', 'Ver arquivados ({count})'],
  restore: ['Restore', 'Restaurar', 'Restaurar'],
  archiveInUse: [
    '{name} receives the invoices of {count} projects. They will have no contact.',
    '{name} recibe las facturas de {count} proyectos. Se quedarán sin contacto.',
    '{name} recebe as faturas de {count} projetos. Eles ficarão sem contato.',
  ],
  archiveInUseOne: [
    '{name} receives the invoices of 1 project. It will have no contact.',
    '{name} recibe las facturas de 1 proyecto. Se quedará sin contacto.',
    '{name} recebe as faturas de 1 projeto. Ele ficará sem contato.',
  ],
  archiveInUseFix: ['Choose another contact', 'Elegir otro contacto', 'Escolher outro contato'],
  contactsEmpty: [
    'No contacts yet. Add the person who receives the invoices.',
    'Aún no hay contactos. Añade a la persona que recibe las facturas.',
    'Ainda não há contatos. Adicione a pessoa que recebe as faturas.',
  ],
} as const satisfies Record<string, Triple>;

export type ClientContactsCopyKey = keyof typeof copy;
export const CLIENT_CONTACTS_COPY_KEYS = Object.keys(copy) as ClientContactsCopyKey[];

export function contactsText(
  locale: PortalLocale,
  key: ClientContactsCopyKey,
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
