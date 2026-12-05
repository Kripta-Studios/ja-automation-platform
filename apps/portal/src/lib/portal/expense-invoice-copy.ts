import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Expenses on the same invoice or on a separate invoice (owner request 2026-11-26): the
 * plain words used on the client page, the project billing tab and New invoice.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  title: ['Expenses', 'Gastos', 'Despesas'],
  same: ['On the same invoice', 'En la misma factura', 'Na mesma fatura'],
  separate: ['On a separate invoice', 'En una factura aparte', 'Em uma fatura separada'],
  notSet: ['Not set (on the same invoice)', 'Sin definir (en la misma factura)', 'Não definido (na mesma fatura)'],
  sameHelp: [
    'Hours, extras and expenses go on one invoice.',
    'Horas, extras y gastos van en una sola factura.',
    'Horas, extras e despesas vão em uma só fatura.',
  ],
  separateHelp: [
    'Hours on one invoice, expenses on their own invoice.',
    'Horas en una factura; los gastos en su propia factura.',
    'Horas em uma fatura; as despesas em uma fatura própria.',
  ],
  // Per diem and allowances with a separate expense invoice (owner answer 14, plan 04 §6.7)
  extrasLabel: ['Per diem and allowances go on', 'Viáticos y complementos van en', 'Diária e adicionais vão em'],
  extrasExpenses: ['The expenses invoice', 'La factura de gastos', 'A fatura de despesas'],
  extrasHours: ['The hours invoice', 'La factura de horas', 'A fatura de horas'],
  extrasHelp: ['They are never taxed.', 'Nunca llevan impuesto.', 'Nunca têm imposto.'],
  extrasMissingHoursDraft: [
    'There is no open hours draft for these dates. In Billing, choose New invoice and create a draft hours invoice for this project and period. Then return here to move the extras.',
    'Falta un borrador de horas para estas fechas. En Facturación, selecciona Nueva factura y crea un borrador de horas para este proyecto y periodo. Después vuelve aquí para mover los viáticos y complementos.',
    'Falta um rascunho de horas para estas datas. Em Faturamento, selecione Nova fatura e crie um rascunho de horas para este projeto e período. Depois volte aqui para mover a diária e os adicionais.',
  ],
  extrasToHours: ['Put them on the hours invoice', 'Ponerlos en la factura de horas', 'Colocar na fatura de horas'],
  extrasToExpenses: ['Put them on the expenses invoice', 'Ponerlos en la factura de gastos', 'Colocar na fatura de despesas'],
  // Invoice page of an open draft: move them (plan 04 §6.5); a draft left with nothing is deleted
  // only after this confirmation (plan 12 `deleteDraftConfirm` wording).
  extrasNowHours: [
    'Per diem and allowances are on the hours invoice.',
    'Los viáticos y complementos están en la factura de horas.',
    'A diária e os adicionais estão na fatura de horas.',
  ],
  extrasNowExpenses: [
    'Per diem and allowances are on the expenses invoice.',
    'Los viáticos y complementos están en la factura de gastos.',
    'A diária e os adicionais estão na fatura de despesas.',
  ],
  extrasMoveConfirmHours: [
    'Move per diem and allowances to the hours invoice? The open drafts for these dates are rebuilt. They are never taxed.',
    '¿Pasar los viáticos y complementos a la factura de horas? Se rehacen los borradores abiertos de estas fechas. Nunca llevan impuesto.',
    'Passar a diária e os adicionais para a fatura de horas? Os rascunhos abertos destas datas são refeitos. Nunca têm imposto.',
  ],
  extrasMoveConfirmExpenses: [
    'Move per diem and allowances to the expenses invoice? The open drafts for these dates are rebuilt. They are never taxed.',
    '¿Pasar los viáticos y complementos a la factura de gastos? Se rehacen los borradores abiertos de estas fechas. Nunca llevan impuesto.',
    'Passar a diária e os adicionais para a fatura de despesas? Os rascunhos abertos destas datas são refeitos. Nunca têm imposto.',
  ],
  extrasMoveDeletesThis: [
    'This draft has nothing else on it, so it will be deleted. Its hours and expenses stay ready to invoice.',
    'Este borrador no tiene nada más, así que se eliminará. Sus horas y gastos siguen listos para facturar.',
    'Este rascunho não tem mais nada, então será excluído. As horas e despesas continuam prontas para faturar.',
  ],
  extrasMoveDeletesExpensesDraft: [
    'The expenses draft has nothing else on it, so it will be deleted.',
    'El borrador de gastos no tiene nada más, así que se eliminará.',
    'O rascunho de despesas não tem mais nada, então será excluído.',
  ],
  extrasMoveDeletesHoursDraft: [
    'The hours draft has nothing else on it, so it will be deleted.',
    'El borrador de horas no tiene nada más, así que se eliminará.',
    'O rascunho de horas não tem mais nada, então será excluído.',
  ],
  extrasMoveYes: ['Move them', 'Moverlos', 'Movê-los'],
  extrasMoveYesDelete: [
    'Move them and delete the draft',
    'Moverlos y eliminar el borrador',
    'Movê-los e excluir o rascunho',
  ],
  extrasMoved: [
    'Per diem and allowances moved.',
    'Viáticos y complementos movidos.',
    'Diária e adicionais movidos.',
  ],
  clientHelp: [
    'Default for this client’s projects. A project can choose otherwise in Settings → Rates, pay and invoicing.',
    'Valor por defecto para los proyectos de este cliente. Cada proyecto puede elegir otra cosa en Ajustes → Tarifas, pagos y facturación.',
    'Padrão para os projetos deste cliente. Cada projeto pode escolher outra opção em Configurações → Tarifas, pagamentos e faturamento.',
  ],
  allInSeparate: [
    'The model says expenses are included in the hourly rates (all-in), but this project bills them on their own invoice. Edit the commercial model if expenses are billed at cost.',
    'El modelo dice que los gastos van incluidos en la tarifa por hora (todo incluido), pero este proyecto los factura en su propia factura. Edita el modelo comercial si los gastos se facturan al coste.',
    'O modelo diz que as despesas estão incluídas na tarifa por hora (tudo incluído), mas este projeto as fatura em uma fatura própria. Edite o modelo comercial se as despesas forem faturadas ao custo.',
  ],
  sourceProject: ['this project', 'este proyecto', 'este projeto'],
  sourceClient: ['client default', 'valor del cliente', 'padrão do cliente'],
  sourceDefault: ['not set', 'sin definir', 'não definido'],
  change: ['Change', 'Cambiar', 'Alterar'],
  save: ['Save', 'Guardar', 'Salvar'],
  saving: ['Saving…', 'Guardando…', 'Salvando…'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  saved: ['Saved.', 'Guardado.', 'Salvo.'],
  saveFailed: ['Could not save. Reload and try again.', 'No se pudo guardar. Recarga e inténtalo de nuevo.', 'Não foi possível salvar. Recarregue e tente de novo.'],
  appliesFrom: ['Applies from {date}.', 'Se aplica desde el {date}.', 'Vale a partir de {date}.'],
  projectNeedsSetup: [
    'Set up how this project is invoiced first; it will start with this choice.',
    'Primero configura cómo se factura este proyecto; empezará con esta opción.',
    'Primeiro configure como este projeto é faturado; ele começará com esta opção.',
  ],
  // New invoice
  choiceLabel: ['Put expenses on a separate invoice', 'Poner los gastos en una factura aparte', 'Colocar as despesas em uma fatura separada'],
  choiceSaved: [
    'Also saved for this project from {date}: next invoices do the same.',
    'También se guarda para este proyecto desde el {date}: las próximas facturas harán lo mismo.',
    'Também fica salvo para este projeto a partir de {date}: as próximas faturas farão o mesmo.',
  ],
  choiceBlocked: [
    'For these dates this can’t change (earlier invoices exist). It can from {date}.',
    'Para estas fechas no se puede cambiar (hay facturas anteriores). Se puede desde el {date}.',
    'Para estas datas não pode mudar (há faturas anteriores). Pode a partir de {date}.',
  ],
  choiceOpen: [
    'Expenses of these dates that stay open: {count}. This project’s billing does not include expenses yet.',
    'Gastos de estas fechas que quedan abiertos: {count}. La facturación de este proyecto aún no incluye gastos.',
    'Despesas destas datas que ficam em aberto: {count}. O faturamento deste projeto ainda não inclui despesas.',
  ],
  companionTitle: ['Second invoice: expenses', 'Segunda factura: gastos', 'Segunda fatura: despesas'],
  companionReady: ['Expenses: {count}', 'Gastos: {count}', 'Despesas: {count}'],
  companionNone: [
    'No expenses ready to invoice for these dates.',
    'No hay gastos listos para facturar en estas fechas.',
    'Não há despesas prontas para faturar nestas datas.',
  ],
  companionBlocked: [
    'The expense invoice can’t be made for these dates yet. The expenses stay open.',
    'La factura de gastos aún no se puede hacer para estas fechas. Los gastos quedan abiertos.',
    'A fatura de despesas ainda não pode ser feita para estas datas. As despesas ficam em aberto.',
  ],
  companionWaiting: [
    'Expenses of these dates that still need approval or a client decision (see above): {count}. They stay open until then.',
    'Gastos de estas fechas que aún necesitan aprobación o una decisión del cliente (ver arriba): {count}. Quedan abiertos hasta entonces.',
    'Despesas destas datas que ainda precisam de aprovação ou de uma decisão do cliente (veja acima): {count}. Ficam em aberto até lá.',
  ],
  companionExisting: [
    'The expenses of these dates are already on an invoice.',
    'Los gastos de estas fechas ya están en una factura.',
    'As despesas destas datas já estão em uma fatura.',
  ],
  companionLeftOut: [
    'Expenses left out: {count}. They stay open for a later invoice.',
    'Gastos que quedan fuera: {count}. Siguen abiertos para otra factura.',
    'Despesas deixadas de fora: {count}. Ficam em aberto para outra fatura.',
  ],
  companionNumberAfter: [
    'When issued it gets the next number after the hours invoice.',
    'Al emitirse recibe el número siguiente al de la factura de horas.',
    'Ao ser emitida recebe o número seguinte ao da fatura de horas.',
  ],
  companionReview: ['Review expenses', 'Revisar gastos', 'Revisar despesas'],
  hoursInvoice: ['Hours', 'Horas', 'Horas'],
  expenseInvoice: ['Expenses', 'Gastos', 'Despesas'],
  twoTotal: ['2 invoices', '2 facturas', '2 faturas'],
  saveTwo: ['Save 2 drafts', 'Guardar 2 borradores', 'Salvar 2 rascunhos'],
  issueTwo: ['Issue 2 invoices', 'Emitir 2 facturas', 'Emitir 2 faturas'],
  issueTwoConfirm: [
    'Issue 2 invoices for {amount}?',
    '¿Emitir 2 facturas por {amount}?',
    'Emitir 2 faturas por {amount}?',
  ],
  doneDrafts: [
    '2 draft invoices saved: hours, and expenses.',
    '2 borradores guardados: horas, y gastos.',
    '2 rascunhos salvos: horas, e despesas.',
  ],
  doneIssued: [
    '2 invoices issued: hours, and expenses.',
    '2 facturas emitidas: horas, y gastos.',
    '2 faturas emitidas: horas, e despesas.',
  ],
  // Composer
  composerSeparate: [
    'Expenses of this project go on a separate invoice. Choose “Expenses” above to invoice them.',
    'Los gastos de este proyecto van en una factura aparte. Elige «Gastos» arriba para facturarlos.',
    'As despesas deste projeto vão em uma fatura separada. Escolha “Despesas” acima para faturá-las.',
  ],
  composerSame: [
    'Expenses of this project go on the same invoice as the hours.',
    'Los gastos de este proyecto van en la misma factura que las horas.',
    'As despesas deste projeto vão na mesma fatura que as horas.',
  ],
  composerChange: [
    'Change in the project’s Settings → Rates, pay and invoicing',
    'Cambiar en Ajustes → Tarifas, pagos y facturación del proyecto',
    'Alterar em Configurações → Tarifas, pagamentos e faturamento do projeto',
  ],
} satisfies Record<string, Triple>;

export type ExpenseInvoiceCopyKey = keyof typeof copy;

export function expenseInvoiceText(
  locale: PortalLocale,
  key: ExpenseInvoiceCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
  return Object.entries(params).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    copy[key][index],
  );
}

/** "On a separate invoice (client default)" — the setting in plain words with its source. */
export function expenseInvoiceSummary(
  locale: PortalLocale,
  mode: 'same' | 'separate',
  source: 'project' | 'client' | 'default',
): string {
  if (source === 'default') return expenseInvoiceText(locale, 'notSet');
  const where = expenseInvoiceText(locale, mode);
  const from = expenseInvoiceText(locale, source === 'project' ? 'sourceProject' : 'sourceClient');
  return `${where} (${from})`;
}
