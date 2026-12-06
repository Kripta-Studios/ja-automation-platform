import type { PortalLocale } from '$lib/portal-i18n';
const copy = {
  "title": [
    "Correct overtime for an open period",
    "Corregir horas extra de un período abierto",
    "Corrigir horas extras de um período aberto"
  ],
  "help": [
    "Choose the project whose rules applied on the start date. Review the rules before applying them to these dates.",
    "Elige el proyecto de referencia según sus reglas en la fecha inicial. Revisa las reglas antes de aplicarlas a estas fechas.",
    "Escolha o projeto de referência pelas regras em vigor na data inicial. Reveja as regras antes de aplicá-las a estas datas."
  ],
  "until": [
    "Through",
    "Hasta",
    "Até"
  ],
  "review": [
    "Apply these rules for",
    "Aplicar estas reglas durante",
    "Aplicar estas regras durante"
  ],
  "reason": [
    "Reason for correction (optional)",
    "Motivo de la corrección (opcional)",
    "Motivo da correção (opcional)"
  ],
  "confirm": [
    "Confirm correction",
    "Confirmar corrección",
    "Confirmar correção"
  ],
  "preview": [
    "Preview changes",
    "Ver cambios",
    "Pré-visualizar alterações"
  ],
  "saved": [
    "Overtime rules corrected for the selected period.",
    "Reglas de horas extra corregidas para el período indicado.",
    "Regras de horas extras corrigidas para o período selecionado."
  ],
  "historicalDates": [
    "Choose a valid date range ending today or earlier.",
    "Elige un intervalo válido que termine hoy o antes.",
    "Escolha um período válido que termine hoje ou antes."
  ],
  "historicalProject": [
    "Choose an active project, another project of this client and dates after the project began.",
    "Elige un proyecto activo, otro del mismo cliente y fechas desde el inicio del proyecto.",
    "Escolha um projeto ativo, outro do mesmo cliente e datas a partir do início do projeto."
  ],
  "historicalSource": [
    "Choose a project with an overtime rule on the selected start date.",
    "Elige un proyecto con reglas de horas extra en la fecha inicial.",
    "Escolha um projeto com regras de horas extras na data inicial."
  ],
  "historicalCurrency": [
    "Choose a reference project in the same currency to copy a fixed rate.",
    "Para copiar una tarifa fija, elige un proyecto con la misma moneda.",
    "Para copiar uma tarifa fixa, escolha um projeto com a mesma moeda."
  ],
  "historicalFirst": [
    "Save the first overtime rule on this project before correcting a historical period.",
    "Guarda la primera regla de horas extra del proyecto antes de corregir un período anterior.",
    "Guarde a primeira regra de horas extras do projeto antes de corrigir um período anterior."
  ],
  "historicalOverlap": [
    "Use the same dates as the earlier correction, or choose another open period.",
    "Usa las mismas fechas de la corrección anterior o elige otro período abierto.",
    "Use as mesmas datas da correção anterior ou escolha outro período aberto."
  ],
  "historicalLocked": [
    "These dates or the rest of the affected week include closed or linked records. Review the invoices, settlements, reports and accounting periods first.",
    "Estas fechas o el resto de la semana afectada incluyen registros cerrados o vinculados. Revisa primero facturas, liquidaciones, informes y períodos contables.",
    "Estas datas ou o resto da semana afetada incluem registos fechados ou vinculados. Reveja primeiro as faturas, liquidações, relatórios e períodos contabilísticos."
  ],
  "historicalChanged": [
    "Rules have changed. Preview the dates again before confirming.",
    "Las reglas han cambiado. Revisa las fechas de nuevo antes de confirmar.",
    "As regras mudaram. Reveja as datas antes de confirmar."
  ],
  "historicalReason": [
    "Use up to 500 characters for the note.",
    "Usa hasta 500 caracteres para la nota.",
    "Use até 500 caracteres para a nota."
  ],
  "historicalFailure": [
    "The correction could not be saved. Refresh the project and try again.",
    "No se pudo guardar la corrección. Recarga el proyecto y vuelve a intentarlo.",
    "Não foi possível guardar a correção. Atualize o projeto e tente novamente."
  ]
} as const;
export type HistoricalOvertimeKey = keyof typeof copy;
export function historicalOvertimeText(locale: PortalLocale, key: HistoricalOvertimeKey) {return copy[key][locale==='es'?1:locale==='pt'?2:0];}
