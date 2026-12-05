import type { PortalLocale } from '$lib/portal-i18n';

/**
 * R5 back office (plan 12, 4.18; design plan 10, sections 2-4). Owner screen Team > person
 * (card "Back office"), the back-office person's own screens and record edit forms.
 * Keys marked "UI" are interaction words the catalogue does not list (save, saving, the
 * schema-missing notice); they follow the writing rule of plan 12 section 2.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  waitingOwner: ['Waiting for the owner', 'Pendiente del propietario', 'Aguardando o proprietário'],
  pendingChanges: ['Changes waiting for the owner ({count})', 'Cambios pendientes del propietario ({count})', 'Alterações aguardando o proprietário ({count})'],
  role: ['Back office', 'Back office', 'Back office'],
  roleHelp: [
    'Edits hours and expenses and messages workers. Cannot approve, cancel invoices or delete for good.',
    'Edita horas y gastos y envía mensajes a los trabajadores. No puede aprobar, anular facturas ni eliminar para siempre.',
    'Edita horas e despesas e envia mensagens aos trabalhadores. Não pode aprovar, cancelar faturas nem excluir para sempre.',
  ],
  switchRole: [
    'This person works in the back office',
    'Esta persona trabaja en el back office',
    'Esta pessoa trabalha no back office',
  ],
  needApproval: [
    'Changes to approved records need my approval',
    'Los cambios en registros aprobados necesitan mi aprobación',
    'Mudanças em registros aprovados precisam da minha aprovação',
  ],
  needApprovalHelp: [
    'On: you confirm each change before it counts. Off: changes apply at once and you see them in the history.',
    'Activado: confirmas cada cambio antes de que cuente. Desactivado: los cambios se aplican al momento y los ves en el historial.',
    'Ligado: você confirma cada mudança antes de valer. Desligado: as mudanças valem na hora e ficam no histórico.',
  ],
  seePay: [
    'Can see worker pay',
    'Puede ver el pago de los trabajadores',
    'Pode ver o pagamento dos trabalhadores',
  ],
  seePayHelp: [
    'Off: sees hours and expenses, never pay amounts. Switch on only if this person prepares payments.',
    'Desactivado: ve horas y gastos, nunca importes de pago. Actívalo solo si esta persona prepara los pagos.',
    'Desligado: vê horas e despesas, nunca valores de pagamento. Ligue só se esta pessoa prepara os pagamentos.',
  ],
  offConfirm: [
    'Let {name} change approved records without asking you?',
    '¿Dejar que {name} cambie registros aprobados sin consultarte?',
    'Deixar {name} alterar registros aprovados sem consultar você?',
  ],
  offConfirmBody: [
    'Each change is saved in the history with the reason. You can switch this back on at any time.',
    'Cada cambio queda en el historial con su motivo. Puedes volver a activarlo cuando quieras.',
    'Cada mudança fica no histórico com o motivo. Você pode ligar de novo quando quiser.',
  ],
  offConfirmYes: ['Yes, without asking', 'Sí, sin consultar', 'Sim, sem consultar'],
  proposed: [
    'Sent to the owner. The record changes when he approves it.',
    'Enviado al propietario. El registro cambia cuando lo apruebe.',
    'Enviado ao proprietário. O registro muda quando ele aprovar.',
  ],
  expenseProposalHelp: [
    'This expense is approved: your change goes to the owner for approval.',
    'Este gasto está aprobado: tu cambio va al propietario para que lo apruebe.',
    'Esta despesa está aprovada: sua alteração vai ao proprietário para aprovação.',
  ],
  field: ['Field', 'Campo', 'Campo'],
  previousValue: ['Previous value', 'Valor anterior', 'Valor anterior'],
  proposedValue: ['Proposed value', 'Valor propuesto', 'Valor proposto'],
  workingTime: ['Working time', 'Tiempo trabajado', 'Tempo trabalhado'],
  breakDuration: ['Break duration', 'Duración de la pausa', 'Duração da pausa'],
  proposalTitle: [
    '{name} proposes a change',
    '{name} propone un cambio',
    '{name} propõe uma mudança',
  ],
  proposalLine: [
    '{field}: {before} -> {after} · {reason}',
    '{field}: {before} -> {after} · {reason}',
    '{field}: {before} -> {after} · {reason}',
  ],
  proposalYes: ['Approve the change', 'Aprobar el cambio', 'Aprovar a mudança'],
  proposalNo: ['Do not change', 'No cambiar', 'Não alterar'],
  proposalsEmpty: [
    'No changes waiting for you.',
    'No hay cambios esperando tu aprobación.',
    'Não há mudanças aguardando você.',
  ],
  cannot: [
    'The back office cannot do this. Ask the owner.',
    'El back office no puede hacer esto. Pídeselo al propietario.',
    'O back office não pode fazer isto. Peça ao proprietário.',
  ],
  cannotFix: ['Message the owner', 'Escribir al propietario', 'Enviar mensagem ao proprietário'],
  // Closed-state summary (plan 12, 3.2).
  sumBackOffice: [
    'Edits records · Approved changes need you · No pay',
    'Edita registros · Los cambios aprobados pasan por ti · Sin ver pagos',
    'Edita registros · Mudanças aprovadas passam por você · Sem ver pagamentos',
  ],
  // UI
  save: ['Save', 'Guardar', 'Salvar'],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  saved: ['Saved.', 'Guardado.', 'Salvo.'],
  // Plan 12, 1.3: a dialog that does not cancel an invoice closes with "Back", never "Cancel".
  back: ['Back', 'Volver', 'Voltar'],
  schemaMissing: [
    'This needs the database update. Ask the administrator.',
    'Esto necesita la actualización de la base de datos. Pídeselo al administrador.',
    'Isto precisa da atualização do banco de dados. Peça ao administrador.',
  ],
  failed: [
    'Not saved. Reload the page and try again.',
    'No se guardó. Recarga la página y vuelve a intentarlo.',
    'Não foi salvo. Recarregue a página e tente de novo.',
  ],
  // Pay hidden (plan 10, 4.3; plan 12, 4.3 `colClient`): "sees worker pay" is off.
  payHiddenNote: [
    'Worker pay, cost and profit are not shown to you.',
    'No se te muestran el pago de los trabajadores, los costes ni la ganancia.',
    'O pagamento dos trabalhadores, os custos e o lucro não são mostrados a você.',
  ],
  clientPays: [
    'Client pays ({currency})',
    'El cliente paga ({currency})',
    'O cliente paga ({currency})',
  ],
  expenseRule: ['Expenses', 'Gastos', 'Despesas'],
  noClientRate: [
    'No client rate. These hours cannot be invoiced.',
    'Sin tarifa de cliente. Estas horas no se pueden facturar.',
    'Sem tarifa de cliente. Estas horas não podem ser faturadas.',
  ],
} as const satisfies Record<string, Triple>;

export type BackOfficeCopyKey = keyof typeof copy;
export const BACK_OFFICE_COPY_KEYS = Object.keys(copy) as BackOfficeCopyKey[];

const index = (locale: PortalLocale | string): 0 | 1 | 2 =>
  locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;

export function backOfficeText(
  locale: PortalLocale | string,
  key: BackOfficeCopyKey,
  params: Record<string, string | number> = {},
): string {
  return Object.entries(params).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    copy[key][index(locale)],
  );
}

/** Server messages of the back-office paths, in the viewer's language. */
const serverCopy: Record<string, Triple> = {
  'The back office cannot do this. Ask the owner.': copy.cannot,
  'This needs the database update. Ask the administrator.': copy.schemaMissing,
  'This access changed. Reload before continuing.': [
    'This access changed. Reload before continuing.',
    'Este acceso cambió. Recarga antes de continuar.',
    'Este acesso mudou. Recarregue antes de continuar.',
  ],
  'Only a finance person can be the back office.': [
    'Only a finance person can be the back office.',
    'Solo una persona de finanzas puede ser el back office.',
    'Só uma pessoa do financeiro pode ser o back office.',
  ],
  'Nothing changed': ['Nothing changed.', 'No cambió nada.', 'Nada mudou.'],
};

export function backOfficeReason(locale: PortalLocale | string, message: string): string {
  return serverCopy[message]?.[index(locale)] ?? message;
}
