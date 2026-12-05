import type { PortalLocale } from '$lib/portal-i18n';

/**
 * Days of per diem / allowance added to or removed from one invoice (plan 04 section 14 and
 * plan 12 section 4.10, R3). Plain words used on New invoice.
 */
type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  listHeading: ['Per diem, allowances and hotel nights', 'Dietas, complementos y noches de hotel', 'Ajudas de custo, subsídios e noites de hotel'],
  pickReason: ['Selected invoice allowance units for {unit}', 'Selección de unidades facturables del complemento para {unit}', 'Seleção de unidades do subsídio para faturação em {unit}'],
  saveChoiceError: ['Could not update the invoice selection.', 'No se pudo actualizar la selección de la factura.', 'Não foi possível atualizar a seleção da fatura.'],
  loadingItems: ['Loading project allowances…', 'Cargando los complementos del proyecto…', 'A carregar os subsídios do projeto…'],
  additional: ['Additional unit on this invoice', 'Unidad adicional en esta factura', 'Unidade adicional nesta fatura'],
  draftHours: ['Time entry is a draft', 'Registro de horas en borrador', 'Registo de horas em rascunho'],
  returnedHours: ['Time entry was returned for correction', 'Registro de horas devuelto para corrección', 'Registo de horas devolvido para correção'],
  emptyProjectUnits: ['No recorded allowance days or hotel nights on this project. Check the assignment terms or add a unit below.', 'Este proyecto no tiene dietas ni noches de hotel registradas. Revisa las condiciones de la asignación o añade una unidad abajo.', 'Este projeto não tem dias de subsídios nem noites de hotel registados. Reveja as condições da afetação ou acrescente uma unidade abaixo.'],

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
    'Add or remove days for this invoice only. A reason is needed.',
    'Añade o quita días solo en esta factura. Hace falta un motivo.',
    'Adicione ou retire dias só nesta fatura. É preciso um motivo.',
  ],
  daysField: ['Days on this invoice', 'Días en esta factura', 'Dias nesta fatura'],
  reason: ['Why? (not printed)', '¿Por qué? (no se imprime)', 'Por quê? (não é impresso)'],
  reasonNeeded: [
    'Say why the days change.',
    'Indica por qué cambian los días.',
    'Diga por que os dias mudam.',
  ],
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
    'Add or remove hotel nights for this invoice only, at the client price per night. A reason is needed.',
    'Añade o quita noches de hotel solo en esta factura, al precio por noche del cliente. Hace falta un motivo.',
    'Adicione ou retire noites de hotel só nesta fatura, pelo preço por noite do cliente. É preciso um motivo.',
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
  reasonNeededNights: [
    'Say why the nights change.',
    'Indica por qué cambian las noches.',
    'Diga por que as noites mudam.',
  ],
  nightsRow: [
    '{item}, {name}: {change} nights on this invoice',
    '{item}, {name}: {change} noches en esta factura',
    '{item}, {name}: {change} noites nesta fatura',
  ],
  projectPicker: [
    'Choose project allowance days and hotel nights',
    'Elegir días de viáticos y noches de hotel del proyecto',
    'Escolher dias de diárias e noites de hotel do projeto',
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
