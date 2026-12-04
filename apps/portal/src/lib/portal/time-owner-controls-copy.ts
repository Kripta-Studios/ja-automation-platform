import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Owner/Finance controls on approved hours (owner request 2026-12-04, BBS Mexico): plain
 * words, en/es/pt.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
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
  reasonLabel: ['Reason', 'Motivo', 'Motivo'],
  revertTitle: ['Undo', 'Deshacer', 'Desfazer'],
  revertIntro: [
    'The hours become billable again and can be added to an invoice.',
    'Las horas vuelven a ser facturables y se pueden añadir a una factura.',
    'As horas voltam a ser faturáveis e podem ser adicionadas a uma fatura.',
  ],
  revertSubmit: ['Make billable again', 'Volver a facturable', 'Tornar faturável novamente'],
  editTitle: ['Edit hours', 'Editar horas', 'Editar horas'],
  editIntro: [
    'Change these approved hours directly. They stay approved; the change and its reason are recorded in the audit log.',
    'Cambia estas horas aprobadas directamente. Siguen aprobadas; el cambio y su motivo quedan en el registro de auditoría.',
    'Altere estas horas aprovadas diretamente. Elas continuam aprovadas; a alteração e o motivo ficam no registro de auditoria.',
  ],
  date: ['Date', 'Fecha', 'Data'],
  category: ['Category', 'Categoría', 'Categoria'],
  work: ['Work', 'Trabajo', 'Trabalho'],
  overtime: ['Overtime', 'Horas extra', 'Horas extras'],
  travel: ['Travel', 'Viaje', 'Viagem'],
  standby: ['Standby', 'Espera', 'Sobreaviso'],
  hours: [
    'Hours (for example 7.5 or 7:30)',
    'Horas (por ejemplo 7,5 o 7:30)',
    'Horas (por exemplo 7,5 ou 7:30)',
  ],
  useTimes: ['Use start and end times', 'Usar hora de inicio y fin', 'Usar hora de início e fim'],
  start: ['Start time', 'Hora de inicio', 'Hora de início'],
  end: ['End time', 'Hora de fin', 'Hora de término'],
  breakHours: ['Break (for example 0:30)', 'Pausa (por ejemplo 0:30)', 'Pausa (por exemplo 0:30)'],
  total: ['Total: {hours} h', 'Total: {hours} h', 'Total: {hours} h'],
  summary: ['Activity summary', 'Resumen de actividad', 'Resumo da atividade'],
  editSubmit: ['Save changes', 'Guardar cambios', 'Salvar alterações'],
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
  reasonPlaceholder: [
    'Why? (at least 3 characters)',
    '¿Por qué? (mínimo 3 caracteres)',
    'Por quê? (mínimo 3 caracteres)',
  ],
  reasonRequired: [
    'Enter a reason of at least 3 characters.',
    'Escribe un motivo de al menos 3 caracteres.',
    'Escreva um motivo de pelo menos 3 caracteres.',
  ],
  hoursInvalid: [
    'Enter hours greater than 0 and no more than 24, or a valid start and end time.',
    'Introduce horas mayores que 0 y no más de 24, o una hora de inicio y fin válidas.',
    'Informe horas maiores que 0 e no máximo 24, ou um horário de início e fim válido.',
  ],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  saved: ['Saved.', 'Guardado.', 'Salvo.'],
  failed: ['Not saved: {reason}', 'No guardado: {reason}', 'Não salvo: {reason}'],
  unavailable: ['Not available: {reason}', 'No disponible: {reason}', 'Indisponível: {reason}'],
} satisfies Record<string, Triple>;

export type TimeOwnerControlsCopyKey = keyof typeof copy;

/** Server explanations shown in the viewer's language when known (English otherwise). */
const blockCopy: Record<string, Triple> = {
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

export function timeOwnerControlsReason(locale: PortalLocale, message: string): string {
  return blockCopy[message]?.[index(locale)] ?? message;
}
