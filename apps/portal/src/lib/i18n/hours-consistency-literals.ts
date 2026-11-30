/**
 * ES / PT-BR values for the hours consistency fixes of 2026-11-30 (A3 shared
 * hours field, B1 crew time entry page, B2 copy last week). Kept apart from the
 * large override table so parallel fix groups do not touch shared lines.
 * Portal ES uses "tú".
 */
export const hoursConsistencyLiteralOverrides: Record<string, readonly [string, string]> = {
  // Crew time entry page (B1): why it cannot change, history.
  'These hours are billed or locked for billing and cannot be changed here. Ask the project owner for an audited correction.':
    [
      'Estas horas están facturadas o bloqueadas para facturar y no se pueden cambiar aquí. Pide al propietario del proyecto una corrección auditada.',
      'Estas horas estão faturadas ou bloqueadas para faturamento e não podem ser alteradas aqui. Peça ao responsável pelo projeto uma correção auditada.',
    ],
  'Waiting for approval: hours cannot be changed while they are being reviewed. If something is wrong, ask the reviewer to send them back.':
    [
      'Pendiente de aprobación: las horas no se pueden cambiar mientras se revisan. Si algo está mal, pide al revisor que las devuelva.',
      'Aguardando aprovação: as horas não podem ser alteradas enquanto estão em revisão. Se algo estiver errado, peça ao revisor que as devolva.',
    ],
  'Approved hours cannot be changed from crew hours. {name} can ask for a correction from their own Time page, or ask the project owner.':
    [
      'Las horas aprobadas no se pueden cambiar desde Horas de cuadrilla. {name} puede pedir una corrección desde su propia página de Horas, o pedírsela al propietario del proyecto.',
      'As horas aprovadas não podem ser alteradas em Horas da equipe. {name} pode pedir uma correção na própria página de Horas ou pedir ao responsável pelo projeto.',
    ],
  'This entry was withdrawn and no longer counts.': [
    'Este registro se retiró y ya no cuenta.',
    'Este registro foi retirado e não conta mais.',
  ],
  History: ['Historial', 'Histórico'],
  Created: ['Creado', 'Criado'],
  'Replaced by a correction': ['Sustituido por una corrección', 'Substituído por uma correção'],
};
