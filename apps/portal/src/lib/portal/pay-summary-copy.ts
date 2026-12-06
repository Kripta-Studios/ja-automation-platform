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
  // Review 2026-11-29 items 24, 29: My Pay for people who do not see pay amounts.
  allActivities: 'All hours in this period',
  allRefunds: 'All refunds in this period',
  myHours: 'My hours',
  myHoursHint: 'The hours you logged in this period and whether they are approved.',
  myRefunds: 'My expense refunds',
  myRefundsHint: 'Expenses you paid yourself and when J&A pays them back.',
  noRefunds: 'No expense refunds in this period.',
  refundAmount: 'Refund',
  download: 'Download hours and refunds',
  statementTitle: 'Hours and refunds statement',
  downloadHint: 'A PDF and a CSV of your hours and expense refunds for this period.',
  payStatusTitle: 'When you are paid',
  payStatusHint: 'Each pay period J&A has reviewed. Amounts are not shown here.',
  payStatusPaid: 'Paid on {date}',
  payStatusPartly: 'Partly paid on {date}',
  payStatusScheduled: 'Scheduled for {date}',
  payStatusReviewed: 'Reviewed, payment date not set yet',
  payStatusNone: 'No pay period has been reviewed for these dates yet.',
  extraWaiting: 'waiting for approval',
} as const;
type Key = keyof typeof en;
export const PAY_SUMMARY_KEYS = Object.keys(en) as Key[];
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
  allActivities: 'Todas las horas del período',
  allRefunds: 'Todos los reembolsos del período',
  myHours: 'Mis horas',
  myHoursHint: 'Las horas que registraste en este período y si están aprobadas.',
  myRefunds: 'Mis reembolsos de gastos',
  myRefundsHint: 'Gastos que pagaste tú y cuándo te los devuelve J&A.',
  noRefunds: 'No hay reembolsos de gastos en este período.',
  refundAmount: 'Reembolso',
  download: 'Descargar horas y reembolsos',
  statementTitle: 'Extracto de horas y reembolsos',
  downloadHint: 'Un PDF y un CSV con tus horas y reembolsos de gastos de este período.',
  payStatusTitle: 'Cuándo se te paga',
  payStatusHint: 'Cada período de pago que J&A ha revisado. Aquí no se muestran importes.',
  payStatusPaid: 'Pagado el {date}',
  payStatusPartly: 'Pagado en parte el {date}',
  payStatusScheduled: 'Programado para el {date}',
  payStatusReviewed: 'Revisado, aún sin fecha de pago',
  payStatusNone: 'Aún no se ha revisado ningún período de pago para estas fechas.',
  extraWaiting: 'pendiente de aprobación',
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
  allActivities: 'Todas as horas do período',
  allRefunds: 'Todos os reembolsos do período',
  myHours: 'Minhas horas',
  myHoursHint: 'As horas que você registrou neste período e se estão aprovadas.',
  myRefunds: 'Meus reembolsos de despesas',
  myRefundsHint: 'Despesas que você pagou e quando a J&A vai reembolsá-las.',
  noRefunds: 'Nenhum reembolso de despesas neste período.',
  refundAmount: 'Reembolso',
  download: 'Baixar horas e reembolsos',
  statementTitle: 'Extrato de horas e reembolsos',
  downloadHint: 'Um PDF e um CSV com suas horas e reembolsos de despesas deste período.',
  payStatusTitle: 'Quando você recebe',
  payStatusHint: 'Cada período de pagamento que a J&A revisou. Os valores não aparecem aqui.',
  payStatusPaid: 'Pago em {date}',
  payStatusPartly: 'Pago em parte em {date}',
  payStatusScheduled: 'Agendado para {date}',
  payStatusReviewed: 'Revisado, ainda sem data de pagamento',
  payStatusNone: 'Nenhum período de pagamento foi revisado para estas datas ainda.',
  extraWaiting: 'aguardando aprovação',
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
