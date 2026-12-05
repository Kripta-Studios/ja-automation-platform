import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Client offices (R3, plan 04-invoicing section 10.5 and plan 12): each office has its own
 * invoice address and contacts; a project points to one; New invoice shows "Bill to".
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  section: ['Offices', 'Oficinas', 'Escritórios'],
  help: [
    'Each office has its own address and contacts.',
    'Cada oficina tiene su dirección y sus contactos.',
    'Cada escritório tem o seu endereço e os seus contatos.',
  ],
  add: ['Add office', 'Añadir oficina', 'Adicionar escritório'],
  edit: ['Edit', 'Editar', 'Editar'],
  name: ['Office name', 'Nombre de la oficina', 'Nome do escritório'],
  address: ['Invoice address', 'Dirección de factura', 'Endereço de fatura'],
  taxId: ['Tax ID (optional)', 'NIF / ID fiscal (opcional)', 'ID fiscal (opcional)'],
  mainContact: ['Main contact', 'Contacto principal', 'Contato principal'],
  noMainContact: ['No main contact', 'Sin contacto principal', 'Sem contato principal'],
  save: ['Save office', 'Guardar oficina', 'Salvar escritório'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  saved: ['Office saved.', 'Oficina guardada.', 'Escritório salvo.'],
  archive: ['Archive', 'Archivar', 'Arquivar'],
  archived: ['Office archived.', 'Oficina archivada.', 'Escritório arquivado.'],
  undo: ['Undo', 'Deshacer', 'Desfazer'],
  restore: ['Restore', 'Restaurar', 'Restaurar'],
  restored: ['Office restored.', 'Oficina restaurada.', 'Escritório restaurado.'],
  showArchived: ['Show archived ({count})', 'Ver archivadas ({count})', 'Ver arquivados ({count})'],
  hideArchived: ['Hide archived', 'Ocultar archivadas', 'Ocultar arquivados'],
  archivedBadge: ['Archived', 'Archivada', 'Arquivado'],
  none: [
    'No offices yet. Invoices use the client address.',
    'Aún no hay oficinas. Las facturas usan la dirección del cliente.',
    'Ainda não há escritórios. As faturas usam o endereço do cliente.',
  ],
  failed: ['The office could not be saved.', 'No se pudo guardar la oficina.', 'Não foi possível salvar o escritório.'],
  noOffice: ['No office', 'Sin oficina', 'Sem escritório'],
  contactOffice: ['Office', 'Oficina', 'Escritório'],
  moveContact: ['Move', 'Mover', 'Mover'],
  projectField: ['Office', 'Oficina', 'Escritório'],
  chooseActiveOffice: [
    'Choose an active office for this client, or use the client address.',
    'Elija una oficina activa de este cliente o use la dirección del cliente.',
    'Escolha um escritório ativo deste cliente ou use o endereço do cliente.',
  ],
  projectHelp: ['Invoices go to this office.', 'Las facturas van a esta oficina.', 'As faturas vão para este escritório.'],
  projectNone: [
    'No office (client address)',
    'Sin oficina (dirección del cliente)',
    'Sem escritório (endereço do cliente)',
  ],
  // New invoice / draft: one line "Bill to: KHS · Middle East · Clarissa" with "Change".
  billTo: ['Bill to', 'Facturar a', 'Faturar para'],
  change: ['Change', 'Cambiar', 'Alterar'],
  officeOfProject: ['Project office ({name})', 'Oficina del proyecto ({name})', 'Escritório do projeto ({name})'],
  sendTo: ['Send to', 'Enviar a', 'Enviar para'],
  sendToDefault: [
    'Default ({names})',
    'Por defecto ({names})',
    'Padrão ({names})',
  ],
  sendToNobody: ['Nobody for now', 'Nadie por ahora', 'Ninguém por agora'],
  sendToNobodyLine: ['no recipient', 'sin destinatario', 'sem destinatário'],
  addRecipient: ['Add contact', 'Añadir contacto', 'Adicionar contato'],
  recipientName: ['Name', 'Nombre', 'Nome'],
  recipientEmail: ['E-mail', 'Correo', 'E-mail'],
  frozenNote: [
    'Saved with the invoice when it is issued. Later office changes do not change issued invoices.',
    'Se guarda con la factura al emitirla. Los cambios posteriores de la oficina no cambian las facturas emitidas.',
    'Fica gravado com a fatura ao emiti-la. Alterações posteriores do escritório não mudam faturas emitidas.',
  ],
  noEmailSent: [
    'Nothing is sent now: you send the invoice yourself after issuing it.',
    'No se envía nada ahora: usted envía la factura después de emitirla.',
    'Nada é enviado agora: você envia a fatura depois de emiti-la.',
  ],
  archivedOfficeWarning: [
    'This office is archived. Choose another one or restore it.',
    'Esta oficina está archivada. Elija otra o restáurela.',
    'Este escritório está arquivado. Escolha outro ou restaure-o.',
  ],
} as const satisfies Record<string, Triple>;

export type ClientOfficesCopyKey = keyof typeof copy;

export function clientOfficesText(
  locale: PortalLocale | string,
  key: ClientOfficesCopyKey,
  params: Record<string, string | number> = {},
): string {
  const value: string = copy[key][locale === 'es' ? 1 : locale === 'pt' ? 2 : 0];
  return value.replace(/\{(\w+)\}/gu, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** "KHS · Middle East · Clarissa" (empty parts left out). */
export function billToLine(parts: readonly (string | null | undefined)[]): string {
  return parts.filter((part) => typeof part === 'string' && part.trim()).join(' · ');
}
