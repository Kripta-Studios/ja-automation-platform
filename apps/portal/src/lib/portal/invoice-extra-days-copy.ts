import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Days of per diem / allowance added to or removed from one invoice (plan 04 section 14 and
 * plan 12 section 4.10, R3). Plain words used on New invoice.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  entryProject: ['Project','Proyecto','Projeto'],
  entryItem: ['Allowance','Complemento','Subsídio'],
  entryEffective: ['Apply rate from','Aplicar la tarifa desde','Aplicar o valor desde'],
  entryFrom: ['Preview from','Vista previa desde','Pré-visualizar desde'],
  entryThrough: ['Preview through','Vista previa hasta','Pré-visualizar até'],
  entryClient: ['Client rate per approved day ({currency})','Tarifa del cliente por día aprobado ({currency})','Valor do cliente por dia aprovado ({currency})'],
  entryWorker: ['Worker rate per approved day ({currency})','Pago al trabajador por día aprobado ({currency})','Valor do trabalhador por dia aprovado ({currency})'],
  entryHelp: ['Approved entries on the same work date count once. Saving sets the assignment rate from the effective date.', 'Los registros aprobados de la misma fecha cuentan como un día. Al guardar se aplica la tarifa a la asignación desde la fecha de vigencia.', 'Registos aprovados na mesma data contam uma vez. Ao guardar, o valor aplica-se à afetação desde a data de vigência.'],
  entryPreview: ['Allowance preview','Vista previa del complemento','Pré-visualização do subsídio'],
  entryClientTotal: ['Client · {days} billable days','Cliente · {days} días facturables','Cliente · {days} dias faturáveis'],
  entryWorkerTotal: ['Worker · {days} payable days','Trabajador · {days} días a pagar','Trabalhador · {days} dias a pagar'],
  entryWorkDate: ['Work date','Fecha de trabajo','Data de trabalho'],
  entryBeforeRate: ['Before the effective date','Anterior a la fecha de vigencia','Anterior à data de vigência'],
  entryUnapproved: ['No approved hours','Sin horas aprobadas','Sem horas aprovadas'],
  entryNoDays: ['No logged days in this range.','No hay días registrados en este intervalo.','Sem dias registados neste período.'],
  entryClientStatus: ['Client','Cliente','Cliente'],
  entryWorkerStatus: ['Worker','Trabajador','Trabalhador'],
  entryIncluded: ['Included','Incluido','Incluído'],
  entryPending: ['Awaiting approval','Pendiente de aprobación','A aguardar aprovação'],
  entryExcluded: ['Excluded','Excluido','Excluído'],
  entrySettled: ['Already settled','Ya liquidado','Já liquidado'],
  entryClaimHeld: ['Covered by an expense claim','Cubierto por un parte de gastos','Abrangido por um pedido de reembolso'],
  entryBilled: ['Already invoiced','Ya facturado','Já faturado'],
  entryOpenInvoice: ['Open invoice preview','Abrir vista previa de la factura','Abrir pré-visualização da fatura'],
  entryBusy: ['Calculating…','Calculando…','A calcular…'],
  entryRange: ['The preview end must be on or after the start.','El fin de la vista previa debe ser igual o posterior al inicio.','O fim da pré-visualização deve ser igual ou posterior ao início.'],
  entryPreviewFailed: ['Could not preview these rates and dates.','No se pudieron previsualizar estas tarifas y fechas.','Não foi possível pré-visualizar estes valores e datas.'],

  chooseAssignment: ['Choose a worker and assignment', 'Elige una persona y su asignación', 'Escolha uma pessoa e a respetiva afetação'],
  rateWorker: ['Worker and assignment', 'Persona y asignación', 'Pessoa e afetação'],
  loadingTerms: ['Loading assignment rates…', 'Cargando las tarifas de la asignación…', 'A carregar os valores da afetação…'],
  noDatedAssignment: ['Choose an assignment. No single active assignment matches this worker and service date.', 'Elige una asignación. No hay una única asignación activa para esta persona y fecha de servicio.', 'Escolha uma afetação. Não existe uma única afetação ativa para esta pessoa e data de serviço.'],
  saveRates: ['Save assignment rates', 'Guardar tarifas de la asignación', 'Guardar valores da afetação'],

  repeatWarning: [
    'Invoice {invoice} already charges {amount} for {unit}. Confirm to add another client charge of {amount} for this unit.',
    'La factura {invoice} ya cobra {amount} por {unit}. Confirma para añadir otro cargo al cliente de {amount} por esta unidad.',
    'A fatura {invoice} já cobra {amount} por {unit}. Confirme para acrescentar uma nova cobrança de {amount} por esta unidade.',
  ],
  repeatWhy: ['Optional note', 'Nota opcional', 'Nota opcional'],
  heldDraft: [
    'Open the draft to change this unit.',
    'Abre el borrador para cambiar esta unidad.',
    'Abra o rascunho para alterar esta unidade.',
  ],
  noRepeatAmount: [
    'The current invoice version has no separate amount for this unit.',
    'La versión actual de la factura no tiene un importe separado para esta unidad.',
    'A versão atual da fatura não tem um valor separado para esta unidade.',
  ],
  confirmAgain: [
    'Confirm additional charge',
    'Confirmar cargo adicional',
    'Confirmar cobrança adicional',
  ],
  cancelAgain: ['Cancel', 'Cancelar', 'Cancelar'],
  repeatSelected: [
    'Additional charge selected',
    'Cargo adicional seleccionado',
    'Cobrança adicional selecionada',
  ],

  listHeading: [
    'Per diem, allowances and hotel nights',
    'Dietas, complementos y noches de hotel',
    'Ajudas de custo, subsídios e noites de hotel',
  ],
  saveChoiceError: [
    'Could not update the invoice selection.',
    'No se pudo actualizar la selección de la factura.',
    'Não foi possível atualizar a seleção da fatura.',
  ],
  loadingItems: [
    'Loading project allowances…',
    'Cargando los complementos del proyecto…',
    'A carregar os subsídios do projeto…',
  ],
  additional: [
    'Additional unit on this invoice',
    'Unidad adicional en esta factura',
    'Unidade adicional nesta fatura',
  ],
  draftHours: [
    'Time entry is a draft',
    'Registro de horas en borrador',
    'Registo de horas em rascunho',
  ],
  returnedHours: [
    'Time entry was returned for correction',
    'Registro de horas devuelto para corrección',
    'Registo de horas devolvido para correção',
  ],
  emptyProjectUnits: [
    'No recorded allowance days or hotel nights on this project. Check the assignment terms or add a unit below.',
    'Este proyecto no tiene dietas ni noches de hotel registradas. Revisa las condiciones de la asignación o añade una unidad abajo.',
    'Este projeto não tem dias de subsídios nem noites de hotel registados. Reveja as condições da afetação ou acrescente uma unidade abaixo.',
  ],

  noEditableAssignments: [
    'This project has no active assignment to edit.',
    'Este proyecto no tiene asignaciones activas que editar.',
    'Este projeto não tem afetações ativas para editar.',
  ],
  saveTermsFailed: [
    'Could not save the assignment terms.',
    'No se pudieron guardar las condiciones de la asignación.',
    'Não foi possível guardar as condições da afetação.',
  ],
  changeTerms: [
    'Edit per diem, hotel and allowance rates',
    'Editar tarifas de dietas, hotel y complementos',
    'Editar valores de ajudas de custo, hotel e subsídios',
  ],
  scopeTerms: [
    'These rates belong to the assignment. The effective date also changes other unissued work covered by these terms. Issued invoices keep their saved amounts.',
    'Estas tarifas pertenecen a la asignación. La fecha de vigencia también afecta a otros trabajos pendientes de facturar cubiertos por estas condiciones. Las facturas emitidas conservan sus importes.',
    'Estes valores pertencem à afetação. A data de vigência também afeta outros trabalhos por faturar abrangidos pelas condições. As faturas emitidas mantêm os valores guardados.',
  ],
  savedRefreshFailed: [
    'Terms saved. Refresh the preview to see the new amounts.',
    'Condiciones guardadas. Actualiza la vista previa para ver los nuevos importes.',
    'Condições guardadas. Atualize a pré-visualização para ver os novos valores.',
  ],

  extraDays: ['Days', 'Días', 'Dias'],
  extraDaysHelp: [
    'Add or remove days for this invoice only.',
    'Añade o quita días solo en esta factura.',
    'Adicione ou retire dias só nesta fatura.',
  ],
  daysField: ['Days on this invoice', 'Días en esta factura', 'Dias nesta fatura'],
  reason: ['Optional note (not printed)', 'Nota opcional (no se imprime)', 'Nota opcional (não é impressa)'],
  addDay: ['Add a day', 'Añadir un día', 'Adicionar um dia'],
  removeDay: ['Remove', 'Quitar', 'Retirar'],
  putBack: ['Put back', 'Volver a poner', 'Repor'],
  added: ['added', 'añadido', 'adicionado'],
  removedNote: [
    'Removed days stay open for a later invoice.',
    'Los días quitados quedan pendientes para otra factura.',
    'Os dias retirados ficam em aberto para outra fatura.',
  ],
  changeDays: ['Change days', 'Cambiar días', 'Alterar dias'],
  daysRow: [
    '{item}, {name}: {count} days instead of {before}',
    '{item}, {name}: {count} días en lugar de {before}',
    '{item}, {name}: {count} dias em vez de {before}',
  ],
  // Hotel allowance counted by nights (owner decision 2026-12-05).
  hotelNights: ['Hotel nights', 'Noches de hotel', 'Noites de hotel'],
  nightsHelp: [
    'Add or remove hotel nights for this invoice only, at the client price per night.',
    'Añade o quita noches de hotel solo en esta factura, al precio por noche del cliente.',
    'Adicione ou retire noites de hotel só nesta fatura, pelo preço por noite do cliente.',
  ],
  nightsPerson: ['Person', 'Persona', 'Pessoa'],
  nightsChange: [
    'Nights to add (+) or remove (−)',
    'Noches a añadir (+) o quitar (−)',
    'Noites a adicionar (+) ou retirar (−)',
  ],
  addNight: ['Add a night', 'Añadir una noche', 'Adicionar uma noite'],
  removeNight: ['Remove a night', 'Quitar una noche', 'Retirar uma noite'],
  nightsRemovedNote: [
    'Removed nights stay open for a later invoice.',
    'Las noches quitadas quedan pendientes para otra factura.',
    'As noites retiradas ficam em aberto para outra fatura.',
  ],
  nightsRow: [
    '{item}, {name}: {change} nights on this invoice',
    '{item}, {name}: {change} noches en esta factura',
    '{item}, {name}: {change} noites nesta fatura',
  ],
  projectPicker: [
    'Add an allowance day or adjust hotel nights',
    'Añadir un día de dieta o ajustar las noches de hotel',
    'Adicionar um dia de subsídio ou ajustar as noites de hotel',
  ],
  assignment: ['Person and assignment', 'Persona y asignación', 'Pessoa e alocação'],
  item: ['Allowance', 'Complemento', 'Adicional'],
  loadError: [
    'Could not load project allowances.',
    'No se pudieron cargar los complementos.',
    'Não foi possível carregar os adicionais.',
  ],
  load: ['Load allowances', 'Cargar complementos', 'Carregar adicionais'],
  noTerms: [
    'No client allowance is configured for this assignment.',
    'Esta asignación no tiene complementos de cliente configurados.',
    'Esta alocação não tem adicionais do cliente configurados.',
  ],
  noRate: [
    'No client rate on this date',
    'Sin tarifa de cliente en esta fecha',
    'Sem tarifa de cliente nesta data',
  ],
  unapproved: [
    'Hours awaiting approval',
    'Horas pendientes de aprobación',
    'Horas aguardando aprovação',
  ],
  held: ['On invoice {invoice}', 'En factura {invoice}', 'Na fatura {invoice}'],
  noDays: [
    'No recorded units for this item.',
    'No hay unidades registradas de este complemento.',
    'Nenhuma unidade registrada para este adicional.',
  ],
  hotelDecision: [
    'Review the receipt in invoice expenses to charge it.',
    'Revisa el recibo en los gastos de la factura para repercutirlo.',
    'Revise o recibo nas despesas da fatura para cobrá-lo.',
  ],
  manualUnit: ['Additional day or month', 'Día o mes adicional', 'Dia ou mês adicional'],
  noCharge: [
    'This assignment is not charged to the client.',
    'Esta asignación no se cobra al cliente.',
    'Esta alocação não é cobrada do cliente.',
  ],
  footer: [
    'Rates, hours and pay are not changed.',
    'Tarifas, horas y pagos no cambian.',
    'Tarifas, horas e pagamentos não mudam.',
  ],
} as const satisfies Record<string, Triple>;

export type InvoiceExtraDaysCopyKey = keyof typeof copy;

export function invoiceExtraDaysText(
  locale: PortalLocale,
  key: InvoiceExtraDaysCopyKey,
  params: Record<string, string | number> = {},
): string {
  const text: string = copy[key][locale === 'es' ? 1 : locale === 'pt' ? 2 : 0];
  return text.replace(/\{(\w+)\}/gu, (match, name: string) =>
    params[name] === undefined ? match : String(params[name]),
  );
}
