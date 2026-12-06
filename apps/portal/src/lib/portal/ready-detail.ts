import {
  encodeReadySelection,
  READY_SELECTION_LIMIT,
  type ReadySourceRef,
} from './ready-selection';

export const readyDetailCopy = {
  en: {
    hourLeftReady: 'This edited time entry is no longer included in the Ready amount.',
    openEditedHour: 'Open the edited time entry',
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
    editMinimum: 'Edit project minimum hours',
    selectSourcesOnly: 'Items without a matching active billing rule cannot be selected.',
    undated: 'No due date',
    minimumHelp: 'The client daily minimum adds the shortfall for this worker and day. Worked hours are a separate selection.',
    milestoneHelp: 'This is the approved amount for this milestone. Select it to invoice this milestone individually.',
    separateInvoices: 'These items use different billing rules. Create one invoice for each group.',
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
    hourLeftReady: 'Este registro de horas editado ya no se incluye en el importe listo para facturar.',
    openEditedHour: 'Abrir el registro de horas editado',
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
    editMinimum: 'Editar horas mínimas del proyecto',
    selectSourcesOnly: 'Las partidas sin una regla de facturación activa compatible no se pueden seleccionar.',
    undated: 'Sin vencimiento',
    minimumHelp: 'El mínimo diario del cliente añade la diferencia para esta persona y día. Las horas trabajadas se seleccionan por separado.',
    milestoneHelp: 'Este es el importe aprobado del hito. Selecciónalo para facturarlo individualmente.',
    separateInvoices: 'Estas partidas utilizan reglas de facturación diferentes. Crea una factura por grupo.',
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
    hourLeftReady: 'Este registo de horas editado deixou de fazer parte do valor pronto a faturar.',
    openEditedHour: 'Abrir o registo de horas editado',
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
    editMinimum: 'Editar horas mínimas do projeto',
    selectSourcesOnly: 'Os itens sem uma regra de faturação ativa compatível não podem ser selecionados.',
    undated: 'Sem vencimento',
    minimumHelp: 'O mínimo diário do cliente acrescenta a diferença para esta pessoa e dia. As horas trabalhadas são selecionadas separadamente.',
    milestoneHelp: 'Este é o valor aprovado do marco. Selecione-o para faturar esse marco individualmente.',
    separateInvoices: 'Estes itens usam regras de faturação diferentes. Crie uma fatura para cada grupo.',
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

export function readyRuleGroups<T extends { eligibleRuleIds: string[] }>(rows: readonly T[]): T[][] {
  const groups: T[][] = [];
  let remaining = [...rows];
  while (remaining.length) {
    const coverage = new Map<string, number>();
    for (const row of remaining)
      for (const id of row.eligibleRuleIds) coverage.set(id, (coverage.get(id) ?? 0) + 1);
    const rule = [...coverage].sort((a,b) => b[1] - a[1])[0]?.[0];
    if (!rule) break;
    groups.push(remaining.filter(row => row.eligibleRuleIds.includes(rule)));
    remaining = remaining.filter(row => !row.eligibleRuleIds.includes(rule));
  }
  return groups;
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
    undatedRuleStarts?: Record<string, string>;
  }[],
): string {
  if (rows.length > READY_SELECTION_LIMIT) return '';
  const first = rows[0];
  const billingRuleId = first?.eligibleRuleIds.find((id) =>
    rows.every((row) => row.eligibleRuleIds.includes(id)),
  );
  if (!billingRuleId) return '';
  const sources = rows.flatMap<ReadySourceRef>((row) =>
    (row.type === 'time' || row.type === 'expense' || row.type === 'milestone' || row.type === 'minimum_top_up') &&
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
  if (!dates.length && first?.undatedRuleStarts?.[billingRuleId])
    dates.push(first.undatedRuleStarts[billingRuleId]!);
  if (!dates.length) return '';
  if (dates.length) {
    params.set('periodStart', dates[0]!);
    params.set('periodEnd', dates[dates.length - 1]!);
  }
  return `${base}/app/billing?${params}${encodeReadySelection(sources)}`;
}
