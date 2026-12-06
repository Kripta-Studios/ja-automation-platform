import {
  encodeReadySelection,
  READY_SELECTION_LIMIT,
  type ReadySourceRef,
} from './ready-selection';

export const readyDetailCopy = {
  en: {
    link: 'View amount breakdown',
    title: 'Ready to invoice',
    help: 'Each project total includes approved, priced work available to invoice across all dates. Open Included items to see the records behind it.',
    project: 'Project',
    amount: 'Amount',
    day: 'Date',
    source: 'Source',
    createInvoice: 'Create invoice',
    items: 'Included items',
    selectAll: 'Select all',
    selected: 'Selected total',
    editDelete: 'Edit or delete',
    select: 'Select',
    manageMilestone: 'Manage milestone',
    manageMinimum: 'Review daily minimum',
    selectSourcesOnly: 'Select hours and expenses for this invoice.',
    incompatible: 'Choose items covered by one billing rule.',
    selectionLimit: 'Maximum items per invoice',
    hourly: 'per hour',
    daily: 'per day',
    weekly: 'per week',
    person: 'Worker',
    total: 'Total',
    empty: 'No amounts are ready to invoice.',
    time: 'Hours',
    expense: 'Client-chargeable expense',
    milestone: 'Milestone',
    minimum_top_up: 'Daily minimum adjustment',
  },
  es: {
    link: 'Ver desglose del importe',
    title: 'Listo para facturar',
    help: 'El total de cada proyecto incluye las partidas aprobadas con precio y disponibles para facturar, de cualquier fecha. Abre Partidas incluidas para ver los registros.',
    project: 'Proyecto',
    amount: 'Importe',
    day: 'Fecha',
    source: 'Origen',
    createInvoice: 'Crear factura',
    items: 'Partidas incluidas',
    selectAll: 'Seleccionar todo',
    selected: 'Total seleccionado',
    editDelete: 'Editar o eliminar',
    select: 'Seleccionar',
    manageMilestone: 'Gestionar hito',
    manageMinimum: 'Revisar mínimo diario',
    selectSourcesOnly: 'Selecciona horas y gastos para esta factura.',
    incompatible: 'Selecciona partidas cubiertas por una misma regla de facturación.',
    selectionLimit: 'Máximo de partidas por factura',
    hourly: 'por hora',
    daily: 'por día',
    weekly: 'por semana',
    person: 'Trabajador',
    total: 'Total',
    empty: 'No hay importes listos para facturar.',
    time: 'Horas',
    expense: 'Gasto facturable al cliente',
    milestone: 'Hito',
    minimum_top_up: 'Ajuste por mínimo diario',
  },
  pt: {
    link: 'Ver composição do valor',
    title: 'Pronto para faturar',
    help: 'O total de cada projeto inclui os itens aprovados com preço e disponíveis para faturação, de qualquer data. Abra Itens incluídos para ver os registos.',
    project: 'Projeto',
    amount: 'Valor',
    day: 'Data',
    source: 'Origem',
    createInvoice: 'Criar fatura',
    items: 'Itens incluídos',
    selectAll: 'Selecionar tudo',
    selected: 'Total selecionado',
    editDelete: 'Editar ou excluir',
    select: 'Selecionar',
    manageMilestone: 'Gerir marco',
    manageMinimum: 'Rever mínimo diário',
    selectSourcesOnly: 'Selecione horas e despesas para esta fatura.',
    incompatible: 'Selecione itens abrangidos pela mesma regra de faturação.',
    selectionLimit: 'Máximo de itens por fatura',
    hourly: 'por hora',
    daily: 'por dia',
    weekly: 'por semana',
    person: 'Trabalhador',
    total: 'Total',
    empty: 'Nenhum valor pronto para faturar.',
    time: 'Horas',
    expense: 'Despesa faturável ao cliente',
    milestone: 'Marco',
    minimum_top_up: 'Ajuste de mínimo diário',
  },
} as const;

export function readyDetailHref(base: string, locale: string, scope: Record<string, string> = {}) {
  const params = new URLSearchParams({ lang: locale, ...scope });
  return `${base}/app/finance/ready?${params}`;
}

export function readyInvoiceHref(
  base: string,
  locale: string,
  project: string,
  currency: string,
  rows: {
    id: string;
    type: string;
    day: string;
    version: number | null;
    amount: string;
    eligibleRuleIds: string[];
  }[],
): string {
  if (rows.length > READY_SELECTION_LIMIT) return '';
  const first = rows[0];
  const billingRuleId = first?.eligibleRuleIds.find((id) =>
    rows.every((row) => row.eligibleRuleIds.includes(id)),
  );
  if (!billingRuleId) return '';
  const sources = rows.flatMap<ReadySourceRef>((row) =>
    (row.type === 'time' || row.type === 'expense') &&
    row.version !== null &&
    Number.isSafeInteger(row.version) &&
    row.version > 0
      ? [{ type: row.type, id: row.id, version: row.version, amountMinor: row.amount }]
      : [],
  );
  if (!sources.length || sources.length !== rows.length) return '';
  const params = new URLSearchParams({
    project,
    mode: 'selected-sources',
    billingRuleId,
    currency,
    lang: locale,
  });
  const dates = rows
    .map((row) => row.day)
    .filter(Boolean)
    .sort();
  if (dates.length) {
    params.set('periodStart', dates[0]!);
    params.set('periodEnd', dates[dates.length - 1]!);
  }
  return `${base}/app/billing?${params}${encodeReadySelection(sources)}`;
}
