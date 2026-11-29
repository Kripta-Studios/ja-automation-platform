import type { PortalLocale } from '../portal-i18n';

/** Plain-language "My pay" summary for workers. */
const en = {
  title: 'Your pay at a glance',
  period: '{start} to {end}',
  earned: 'Earned (approved)',
  earnedHint: 'For {hours} of approved hours.',
  waiting: 'Waiting for approval',
  waitingHint: 'Hours and expenses you sent that are not approved yet.',
  returned: '{hours} sent back to you: fix and send again. Not counted as waiting.',
  toReceive: 'Still to be paid to you',
  toReceiveHint: 'Pay {pay} · Expense refunds {refunds}',
  nothingOwed: 'Nothing is waiting to be paid.',
  payableWhen: 'Approved hours become payable when J&A closes the pay period. Until then they show under Earned.',
  currencyHeading: 'In {name} ({code})',
  details: 'Details, statement and history',
  approvedHours: 'Approved hours',
  approvedHoursHint: 'Hours J&A approved in this period.',
  pendingHoursHint: 'Hours you sent that are not approved yet.',
  refundsOwed: 'Expense refunds owed to you',
  refundsHint: 'Approved expenses you paid that J&A still has to refund.',
  amountsHidden: 'Pay amounts are not shown here. For questions about your pay, contact J&A.',
} as const;
type Key = keyof typeof en;
const es: Record<Key, string> = {
  title: 'Tu pago de un vistazo',
  period: '{start} a {end}',
  earned: 'Ganado (aprobado)',
  earnedHint: 'Por {hours} de horas aprobadas.',
  waiting: 'Pendiente de aprobación',
  waitingHint: 'Horas y gastos que enviaste y aún no están aprobados.',
  returned: '{hours} te devolvieron: corrígelas y envíalas otra vez. No cuentan como pendientes.',
  toReceive: 'Pendiente de pagarte',
  toReceiveHint: 'Pago {pay} · Reembolso de gastos {refunds}',
  nothingOwed: 'No hay nada pendiente de pago.',
  payableWhen: 'Las horas aprobadas pasan a pagarse cuando J&A cierra el periodo de pago. Hasta entonces aparecen en Ganado.',
  currencyHeading: 'En {name} ({code})',
  details: 'Detalles, extracto e historial',
  approvedHours: 'Horas aprobadas',
  approvedHoursHint: 'Horas que J&A aprobó en este periodo.',
  pendingHoursHint: 'Horas que enviaste y aún no están aprobadas.',
  refundsOwed: 'Reembolsos de gastos pendientes',
  refundsHint: 'Gastos aprobados que pagaste y J&A aún tiene que reembolsarte.',
  amountsHidden: 'Aquí no se muestran importes de pago. Para dudas sobre tu pago, contacta con J&A.',
};
const pt: Record<Key, string> = {
  title: 'Seu pagamento em resumo',
  period: '{start} a {end}',
  earned: 'Ganho (aprovado)',
  earnedHint: 'Por {hours} de horas aprovadas.',
  waiting: 'Aguardando aprovação',
  waitingHint: 'Horas e despesas que você enviou e ainda não foram aprovadas.',
  returned: '{hours} foram devolvidas a você: corrija e envie de novo. Não contam como aguardando.',
  toReceive: 'Ainda a receber',
  toReceiveHint: 'Pagamento {pay} · Reembolso de despesas {refunds}',
  nothingOwed: 'Nada aguardando pagamento.',
  payableWhen: 'As horas aprovadas passam a ser pagas quando a J&A fecha o período de pagamento. Até lá aparecem em Ganho.',
  currencyHeading: 'Em {name} ({code})',
  details: 'Detalhes, demonstrativo e histórico',
  approvedHours: 'Horas aprovadas',
  approvedHoursHint: 'Horas que a J&A aprovou neste período.',
  pendingHoursHint: 'Horas que você enviou e ainda não foram aprovadas.',
  refundsOwed: 'Reembolsos de despesas a receber',
  refundsHint: 'Despesas aprovadas que você pagou e a J&A ainda vai reembolsar.',
  amountsHidden: 'Os valores de pagamento não aparecem aqui. Dúvidas sobre seu pagamento, fale com a J&A.',
};
export function paySummaryText(
  locale: PortalLocale,
  key: Key,
  params: Record<string, string | number> = {},
): string {
  const table: Record<Key, string> = locale === 'es' ? es : locale === 'pt' ? pt : en;
  return (table[key] ?? en[key]).replace(/\{(\w+)\}/gu, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

/** "In Mexican pesos (MXN)": the localized currency name, falling back to the code. */
export function payCurrencyHeading(locale: PortalLocale, code: string): string {
  let name = code;
  try {
    name =
      new Intl.DisplayNames([locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US'], {
        type: 'currency',
      }).of(code) ?? code;
  } catch {
    /* unknown code: keep it */
  }
  return paySummaryText(locale, 'currencyHeading', { name, code });
}
