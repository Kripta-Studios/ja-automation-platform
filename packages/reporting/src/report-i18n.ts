/**
 * Controlled copy for report renderers.
 *
 * Report snapshots contain both controlled values (statuses, metric keys and
 * calculation-basis codes) and source-record content entered by a customer or
 * engineer.  Only the former belongs in this catalog.  The renderers call the
 * helpers below for controlled values and escape/render source text verbatim.
 */

export const REPORT_LOCALES = ['en', 'pt', 'es'] as const;
export type ReportLocale = (typeof REPORT_LOCALES)[number];

export type ReportLocaleInput =
  | ReportLocale
  | 'pt-BR'
  | 'pt-br'
  | 'pt_BR'
  | 'es-ES'
  | 'en-US'
  | string;

export function normalizeReportLocale(value: unknown): ReportLocale {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace('_', '-');
  if (normalized === 'pt' || normalized === 'pt-br') return 'pt';
  if (normalized === 'es' || normalized === 'es-es') return 'es';
  return 'en';
}

export function reportLocaleTag(locale: ReportLocaleInput): 'en-US' | 'es-ES' | 'pt-BR' {
  const normalized = normalizeReportLocale(locale);
  return normalized === 'pt' ? 'pt-BR' : normalized === 'es' ? 'es-ES' : 'en-US';
}

export type ReportCopy = Readonly<{
  accountingPack: string;
  totalsByCurrency: string;
  noTotals: string;
  projectPeriodReport: string;
  dailyReports: string;
  technicalRecords: string;
  operationalRecord: string;
  type: string;
  date: string;
  detail: string;
  noReportRecords: string;
  from: string;
  billTo: string;
  invoiceDetail: string;
  description: string;
  amount: string;
  noInvoiceLines: string;
  subtotal: string;
  tax: string;
  total: string;
  noCurrencyBreakdown: string;
  dailyReport: string;
  technicalReport: string;
  technicalChange: string;
  laborDetailedInvoice: string;
  laborSummaryInvoice: string;
  expenseInvoice: string;
  fixedMilestoneInvoice: string;
  creditAdjustment: string;
  actualHours: string;
  approvedHours: string;
  billableHours: string;
  candidateSubtotal: string;
  operationalCandidate: string;
  invoiced: string;
  paid: string;
  receivable: string;
  directCost: string;
  contribution: string;
  contributionMargin: string;
  calculation: string;
  calculationBasis: string;
  sourceRecords: string;
  sourceDaily: string;
  sourceTechnical: string;
  sourceChanges: string;
  sourceTime: string;
  sourceExpenses: string;
  noCalculation: string;
  template: string;
  status: string;
  safetyRelated: string;
  summary: string;
  project: string;
  client: string;
  worker: string;
  siteShift: string;
  tasksCompleted: string;
  problemsFound: string;
  correctiveActions: string;
  clientDecisions: string;
  openItems: string;
  blockers: string;
  nextDayPlan: string;
  customerContact: string;
  downtimeMinutes: string;
  standbyReason: string;
  invoiceRegister: string;
  workerCosts: string;
  expenses: string;
  collections: string;
  legalEntity: string;
  stream: string;
  hours: string;
  vendor: string;
  invoiceNumber: string;
  invoiceTotalWithTax: string;
  invoicePeriodOrDate: string;
  approvedWorkerCompensation: string;
  expenseOrVendor: string;
  recordedExpenseWithTax: string;
  companyExpenseCost: string;
  clientBillableExpense: string;
  workerReimbursementEligiblePaid: string;
  unavailableAmountNote: string;
  collectedThisPeriod: string;
  system: string;
  systemType: string;
  plcPlatform: string;
  controller: string;
  hmiScada: string;
  networkProtocol: string;
  softwareVersion: string;
  programReference: string;
  site: string;
  area: string;
  station: string;
  changeSummary: string;
  problemSymptom: string;
  diagnosisRootCause: string;
  changePerformed: string;
  productionImpact: string;
  validation: string;
  validationResult: string;
  openRisk: string;
  rollbackPlan: string;
  technicalChanges: string;
  recordId: string;
  yes: string;
  no: string;
  currency: string;
  metric: string;
  value: string;
  noTechnicalChanges: string;
}>;

const en: ReportCopy = {
  accountingPack: 'Accounting Pack',
  totalsByCurrency: 'Totals by currency',
  noTotals: 'No totals recorded.',
  projectPeriodReport: 'Project Period Report',
  dailyReports: 'Daily reports',
  technicalRecords: 'Technical records',
  operationalRecord: 'Operational record',
  type: 'Type',
  date: 'Date',
  detail: 'Detail',
  noReportRecords: 'No report records.',
  from: 'From',
  billTo: 'Bill to',
  invoiceDetail: 'Invoice detail',
  description: 'Description',
  amount: 'Amount',
  noInvoiceLines: 'No invoice lines.',
  subtotal: 'Subtotal',
  tax: 'Tax',
  total: 'Total',
  noCurrencyBreakdown: 'No currency breakdown.',
  dailyReport: 'Daily report',
  technicalReport: 'Technical report',
  technicalChange: 'Technical change',
  laborDetailedInvoice: 'Labor Detailed Invoice',
  laborSummaryInvoice: 'Labor Summary Invoice',
  expenseInvoice: 'Expense Invoice',
  fixedMilestoneInvoice: 'Fixed / Milestone Invoice',
  creditAdjustment: 'Credit / Adjustment',
  actualHours: 'Actual hours',
  approvedHours: 'Approved hours',
  billableHours: 'Billable hours',
  candidateSubtotal: 'Estimated client bill (project terms)',
  operationalCandidate: 'Approved work value (labor, expenses, milestones)',
  invoiced: 'Invoiced to client (before tax)',
  paid: 'Collected from client',
  receivable: 'Outstanding client balance (incl. tax)',
  directCost: 'Direct cost',
  contribution: 'Contribution',
  contributionMargin: 'Contribution margin',
  calculation: 'Calculation basis',
  calculationBasis: 'Basis',
  sourceRecords: 'Source records',
  sourceDaily: 'daily',
  sourceTechnical: 'technical',
  sourceChanges: 'changes',
  sourceTime: 'time',
  sourceExpenses: 'expenses',
  noCalculation: 'No calculated values are available.',
  template: 'Template',
  status: 'Status',
  safetyRelated: 'Safety-related',
  summary: 'Summary',
  project: 'Project',
  client: 'Client',
  worker: 'Worker',
  siteShift: 'Site / shift',
  tasksCompleted: 'Tasks completed',
  problemsFound: 'Problems found',
  correctiveActions: 'Corrective actions',
  clientDecisions: 'Client decisions',
  openItems: 'Open items',
  blockers: 'Blockers',
  nextDayPlan: 'Next-day plan',
  customerContact: 'Customer contact',
  downtimeMinutes: 'Downtime hours',
  standbyReason: 'Standby reason',
  invoiceRegister: 'Invoice register',
  workerCosts: 'Worker costs',
  expenses: 'Expenses',
  collections: 'Collections',
  legalEntity: 'Legal entity',
  stream: 'Stream',
  hours: 'Hours',
  vendor: 'Vendor',
  invoiceNumber: 'Invoice',
  invoiceTotalWithTax: 'Invoice total (incl. tax)',
  invoicePeriodOrDate: 'Service period / issue date',
  approvedWorkerCompensation: 'Approved worker compensation',
  expenseOrVendor: 'Expense / vendor',
  recordedExpenseWithTax: 'Recorded expense (incl. tax)',
  companyExpenseCost: 'Company expense cost',
  clientBillableExpense: 'Client billable expense',
  workerReimbursementEligiblePaid: 'Worker reimbursement (eligible / paid)',
  unavailableAmountNote: '— means no value is available; 0.00 is an actual zero.',
  collectedThisPeriod: 'Collected this period',
  system: 'System',
  systemType: 'System type',
  plcPlatform: 'PLC platform',
  controller: 'Controller',
  hmiScada: 'HMI / SCADA',
  networkProtocol: 'Network protocol',
  softwareVersion: 'Software version',
  programReference: 'Program reference',
  site: 'Site',
  area: 'Area / line',
  station: 'Station / machine',
  changeSummary: 'Change summary',
  problemSymptom: 'Problem / symptom',
  diagnosisRootCause: 'Diagnosis / root cause',
  changePerformed: 'Change performed',
  productionImpact: 'Production impact',
  validation: 'Validation',
  validationResult: 'Validation result',
  openRisk: 'Open risk',
  rollbackPlan: 'Rollback plan',
  technicalChanges: 'Technical changes',
  recordId: 'Record ID',
  yes: 'Yes',
  no: 'No',
  currency: 'Currency',
  metric: 'Metric',
  value: 'Value',
  noTechnicalChanges: 'No technical changes recorded.',
};

const pt: ReportCopy = {
  accountingPack: 'Pacote Contábil',
  totalsByCurrency: 'Totais por moeda',
  noTotals: 'Nenhum total registrado.',
  projectPeriodReport: 'Relatório Periódico do Projeto',
  dailyReports: 'Relatórios diários',
  technicalRecords: 'Registros técnicos',
  operationalRecord: 'Registro operacional',
  type: 'Tipo',
  date: 'Data',
  detail: 'Detalhe',
  noReportRecords: 'Nenhum registro de relatório.',
  from: 'De',
  billTo: 'Faturar para',
  invoiceDetail: 'Detalhes da fatura',
  description: 'Descrição',
  amount: 'Valor',
  noInvoiceLines: 'Nenhuma linha de fatura.',
  subtotal: 'Subtotal',
  tax: 'Imposto',
  total: 'Total',
  noCurrencyBreakdown: 'Nenhum detalhamento por moeda.',
  dailyReport: 'Relatório diário',
  technicalReport: 'Relatório técnico',
  technicalChange: 'Alteração técnica',
  laborDetailedInvoice: 'Fatura Detalhada de Mão de Obra',
  laborSummaryInvoice: 'Fatura Resumida de Mão de Obra',
  expenseInvoice: 'Fatura de Despesas',
  fixedMilestoneInvoice: 'Fatura Fixa / por Marco',
  creditAdjustment: 'Crédito / Ajuste',
  actualHours: 'Horas reais',
  approvedHours: 'Horas aprovadas',
  billableHours: 'Horas faturáveis',
  candidateSubtotal: 'Fatura estimada ao cliente (termos do projeto)',
  operationalCandidate: 'Valor do trabalho aprovado (mão de obra, despesas, marcos)',
  invoiced: 'Faturado ao cliente (sem impostos)',
  paid: 'Recebido do cliente',
  receivable: 'Saldo em aberto do cliente (com impostos)',
  directCost: 'Custo direto',
  contribution: 'Contribuição',
  contributionMargin: 'Margem de contribuição',
  calculation: 'Base de cálculo',
  calculationBasis: 'Base',
  sourceRecords: 'Registros de origem',
  sourceDaily: 'diários',
  sourceTechnical: 'técnicos',
  sourceChanges: 'alterações',
  sourceTime: 'horas',
  sourceExpenses: 'despesas',
  noCalculation: 'Não há valores calculados disponíveis.',
  template: 'Modelo',
  status: 'Status',
  safetyRelated: 'Relacionado à segurança',
  summary: 'Resumo',
  project: 'Projeto',
  client: 'Cliente',
  worker: 'Trabalhador',
  siteShift: 'Planta / turno',
  tasksCompleted: 'Tarefas concluídas',
  problemsFound: 'Problemas encontrados',
  correctiveActions: 'Ações corretivas',
  clientDecisions: 'Decisões do cliente',
  openItems: 'Itens em aberto',
  blockers: 'Bloqueios',
  nextDayPlan: 'Plano do dia seguinte',
  customerContact: 'Contato do cliente',
  downtimeMinutes: 'Horas de parada',
  standbyReason: 'Motivo de espera',
  invoiceRegister: 'Registro de faturas',
  workerCosts: 'Custos dos colaboradores',
  expenses: 'Despesas',
  collections: 'Cobranças',
  legalEntity: 'Entidade legal',
  stream: 'Fluxo',
  hours: 'Horas',
  vendor: 'Fornecedor',
  invoiceNumber: 'Fatura',
  invoiceTotalWithTax: 'Total da fatura (com impostos)',
  invoicePeriodOrDate: 'Período do serviço / emissão',
  approvedWorkerCompensation: 'Remuneração aprovada do trabalhador',
  expenseOrVendor: 'Despesa / fornecedor',
  recordedExpenseWithTax: 'Despesa registrada (com impostos)',
  companyExpenseCost: 'Custo da despesa para a empresa',
  clientBillableExpense: 'Despesa faturável ao cliente',
  workerReimbursementEligiblePaid: 'Reembolso ao trabalhador (elegível / pago)',
  unavailableAmountNote: '— indica valor indisponível; 0,00 é um zero real.',
  collectedThisPeriod: 'Recebido neste período',
  system: 'Sistema',
  systemType: 'Tipo de sistema',
  plcPlatform: 'Plataforma PLC',
  controller: 'Controlador',
  hmiScada: 'HMI / SCADA',
  networkProtocol: 'Protocolo de rede',
  softwareVersion: 'Versão do software',
  programReference: 'Referência do programa',
  site: 'Planta',
  area: 'Área / linha',
  station: 'Estação / máquina',
  changeSummary: 'Resumo da alteração',
  problemSymptom: 'Problema / sintoma',
  diagnosisRootCause: 'Diagnóstico / causa raiz',
  changePerformed: 'Alteração realizada',
  productionImpact: 'Impacto na produção',
  validation: 'Validação',
  validationResult: 'Resultado da validação',
  openRisk: 'Risco em aberto',
  rollbackPlan: 'Plano de reversão',
  technicalChanges: 'Alterações técnicas',
  recordId: 'ID do registro',
  yes: 'Sim',
  no: 'Não',
  currency: 'Moeda',
  metric: 'Métrica',
  value: 'Valor',
  noTechnicalChanges: 'Nenhuma alteração técnica registrada.',
};

const es: ReportCopy = {
  accountingPack: 'Paquete Contable',
  totalsByCurrency: 'Totales por moneda',
  noTotals: 'No hay totales registrados.',
  projectPeriodReport: 'Informe Periódico del Proyecto',
  dailyReports: 'Informes diarios',
  technicalRecords: 'Registros técnicos',
  operationalRecord: 'Registro operativo',
  type: 'Tipo',
  date: 'Fecha',
  detail: 'Detalle',
  noReportRecords: 'No hay registros de informes.',
  from: 'De',
  billTo: 'Facturar a',
  invoiceDetail: 'Detalle de factura',
  description: 'Descripción',
  amount: 'Importe',
  noInvoiceLines: 'No hay líneas de factura.',
  subtotal: 'Subtotal',
  tax: 'Impuesto',
  total: 'Total',
  noCurrencyBreakdown: 'No hay desglose por moneda.',
  dailyReport: 'Informe diario',
  technicalReport: 'Informe técnico',
  technicalChange: 'Cambio técnico',
  laborDetailedInvoice: 'Factura Detallada de Mano de Obra',
  laborSummaryInvoice: 'Factura Resumida de Mano de Obra',
  expenseInvoice: 'Factura de Gastos',
  fixedMilestoneInvoice: 'Factura Fija / por Hito',
  creditAdjustment: 'Crédito / Ajuste',
  actualHours: 'Horas reales',
  approvedHours: 'Horas aprobadas',
  billableHours: 'Horas facturables',
  candidateSubtotal: 'Factura estimada al cliente (términos del proyecto)',
  operationalCandidate: 'Valor del trabajo aprobado (mano de obra, gastos, hitos)',
  invoiced: 'Facturado al cliente (sin impuestos)',
  paid: 'Cobrado del cliente',
  receivable: 'Saldo pendiente del cliente (con impuestos)',
  directCost: 'Coste directo',
  contribution: 'Contribución',
  contributionMargin: 'Margen de contribución',
  calculation: 'Base de cálculo',
  calculationBasis: 'Base',
  sourceRecords: 'Registros de origen',
  sourceDaily: 'diarios',
  sourceTechnical: 'técnicos',
  sourceChanges: 'cambios',
  sourceTime: 'tiempo',
  sourceExpenses: 'gastos',
  noCalculation: 'No hay valores calculados disponibles.',
  template: 'Plantilla',
  status: 'Estado',
  safetyRelated: 'Relacionado con la seguridad',
  summary: 'Resumen',
  project: 'Proyecto',
  client: 'Cliente',
  worker: 'Trabajador',
  siteShift: 'Planta / turno',
  tasksCompleted: 'Tareas completadas',
  problemsFound: 'Problemas encontrados',
  correctiveActions: 'Acciones correctivas',
  clientDecisions: 'Decisiones del cliente',
  openItems: 'Partidas abiertas',
  blockers: 'Bloqueos',
  nextDayPlan: 'Plan del día siguiente',
  customerContact: 'Contacto del cliente',
  downtimeMinutes: 'Horas de parada',
  standbyReason: 'Motivo de espera',
  invoiceRegister: 'Registro de facturas',
  workerCosts: 'Costes de trabajadores',
  expenses: 'Gastos',
  collections: 'Cobros',
  legalEntity: 'Entidad legal',
  stream: 'Flujo',
  hours: 'Horas',
  vendor: 'Proveedor',
  invoiceNumber: 'Factura',
  invoiceTotalWithTax: 'Total de la factura (con impuestos)',
  invoicePeriodOrDate: 'Período del servicio / emisión',
  approvedWorkerCompensation: 'Compensación aprobada del trabajador',
  expenseOrVendor: 'Gasto / proveedor',
  recordedExpenseWithTax: 'Gasto registrado (con impuestos)',
  companyExpenseCost: 'Coste del gasto para la empresa',
  clientBillableExpense: 'Gasto facturable al cliente',
  workerReimbursementEligiblePaid: 'Reembolso al trabajador (elegible / pagado)',
  unavailableAmountNote: '— indica un valor no disponible; 0,00 es un cero real.',
  collectedThisPeriod: 'Cobrado en este período',
  system: 'Sistema',
  systemType: 'Tipo de sistema',
  plcPlatform: 'Plataforma PLC',
  controller: 'Controlador',
  hmiScada: 'HMI / SCADA',
  networkProtocol: 'Protocolo de red',
  softwareVersion: 'Versión de software',
  programReference: 'Referencia del programa',
  site: 'Planta',
  area: 'Área / línea',
  station: 'Estación / máquina',
  changeSummary: 'Resumen del cambio',
  problemSymptom: 'Problema / síntoma',
  diagnosisRootCause: 'Diagnóstico / causa raíz',
  changePerformed: 'Cambio realizado',
  productionImpact: 'Impacto en producción',
  validation: 'Validación',
  validationResult: 'Resultado de validación',
  openRisk: 'Riesgo abierto',
  rollbackPlan: 'Plan de reversión',
  technicalChanges: 'Cambios técnicos',
  recordId: 'ID del registro',
  yes: 'Sí',
  no: 'No',
  currency: 'Moneda',
  metric: 'Métrica',
  value: 'Valor',
  noTechnicalChanges: 'No hay cambios técnicos registrados.',
};

export const reportCopy: Record<ReportLocale, ReportCopy> = { en, pt, es };

export type WorkerStatementCopy = Readonly<{
  title: string;
  /** Review 2026-11-29 item 24: the worker's own statement holds hours and refunds only. */
  hiddenTitle: string;
  approvedCompensation: string;
  pendingCompensation: string;
  approvedReimbursements: string;
  pendingReimbursements: string;
  pendingHours: string;
  ownActivity: string;
  activity: string;
  approval: string;
  estimatedPay: string;
  noActivity: string;
  settlements: string;
  period: string;
  expectedPayment: string;
  actualPayment: string;
  reviewedSettlement: string;
  actualPaid: string;
  remaining: string;
  noSettlements: string;
  ownReimbursableExpenses: string;
  paymentStatus: string;
  expectedReimbursement: string;
  reimbursed: string;
  reimbursementAmount: string;
  noReimbursableExpenses: string;
  ownExtras: string;
  ownExtrasWaiting: string;
}>;

const workerStatements: Record<ReportLocale, WorkerStatementCopy> = {
  en: {
    title: 'Worker compensation statement',
    hiddenTitle: 'Hours and refunds statement',
    approvedCompensation: 'Approved compensation',
    pendingCompensation: 'Pending compensation',
    approvedReimbursements: 'Approved reimbursements',
    pendingReimbursements: 'Pending reimbursements',
    pendingHours: 'Pending hours',
    ownActivity: 'Own activity',
    activity: 'Activity',
    approval: 'Approval',
    estimatedPay: 'Estimated pay',
    noActivity: 'No activity in this period.',
    settlements: 'Settlements',
    period: 'Period',
    expectedPayment: 'Expected payment',
    actualPayment: 'Latest actual payment',
    reviewedSettlement: 'Reviewed settlement',
    actualPaid: 'Actual paid',
    remaining: 'Remaining',
    noSettlements: 'No settlements in this period.',
    ownReimbursableExpenses: 'Own reimbursable expenses',
    paymentStatus: 'Payment status',
    expectedReimbursement: 'Expected reimbursement',
    reimbursed: 'Reimbursed on',
    reimbursementAmount: 'Reimbursement amount',
    noReimbursableExpenses: 'No reimbursable expenses in this period.',
    ownExtras: 'Your extras',
    ownExtrasWaiting: 'waiting for approval',
  },
  pt: {
    title: 'Extrato de remuneração do trabalhador',
    hiddenTitle: 'Extrato de horas e reembolsos',
    approvedCompensation: 'Remuneração aprovada',
    pendingCompensation: 'Remuneração pendente',
    approvedReimbursements: 'Reembolsos aprovados',
    pendingReimbursements: 'Reembolsos pendentes',
    pendingHours: 'Horas pendentes',
    ownActivity: 'Atividade própria',
    activity: 'Atividade',
    approval: 'Aprovação',
    estimatedPay: 'Pagamento estimado',
    noActivity: 'Nenhuma atividade neste período.',
    settlements: 'Pagamentos',
    period: 'Período',
    expectedPayment: 'Pagamento previsto',
    actualPayment: 'Último pagamento real',
    reviewedSettlement: 'Liquidação revisada',
    actualPaid: 'Pago efetivamente',
    remaining: 'Restante',
    noSettlements: 'Nenhum pagamento neste período.',
    ownReimbursableExpenses: 'Despesas próprias reembolsáveis',
    paymentStatus: 'Status do pagamento',
    expectedReimbursement: 'Reembolso previsto',
    reimbursed: 'Reembolsado em',
    reimbursementAmount: 'Valor do reembolso',
    noReimbursableExpenses: 'Nenhuma despesa reembolsável neste período.',
    ownExtras: 'Seus extras',
    ownExtrasWaiting: 'aguardando aprovação',
  },
  es: {
    title: 'Extracto de compensación del trabajador',
    hiddenTitle: 'Extracto de horas y reembolsos',
    approvedCompensation: 'Compensación aprobada',
    pendingCompensation: 'Compensación pendiente',
    approvedReimbursements: 'Reembolsos aprobados',
    pendingReimbursements: 'Reembolsos pendientes',
    pendingHours: 'Horas pendientes',
    ownActivity: 'Actividad propia',
    activity: 'Actividad',
    approval: 'Aprobación',
    estimatedPay: 'Pago estimado',
    noActivity: 'No hay actividad en este período.',
    settlements: 'Pagos',
    period: 'Período',
    expectedPayment: 'Pago previsto',
    actualPayment: 'Último pago real',
    reviewedSettlement: 'Liquidación revisada',
    actualPaid: 'Pagado realmente',
    remaining: 'Pendiente',
    noSettlements: 'No hay pagos en este período.',
    ownReimbursableExpenses: 'Gastos propios reembolsables',
    paymentStatus: 'Estado del pago',
    expectedReimbursement: 'Reembolso previsto',
    reimbursed: 'Reembolsado el',
    reimbursementAmount: 'Importe del reembolso',
    noReimbursableExpenses: 'No hay gastos reembolsables en este período.',
    ownExtras: 'Tus extras',
    ownExtrasWaiting: 'pendiente de aprobación',
  },
};

export function workerStatementCopy(locale: ReportLocaleInput): WorkerStatementCopy {
  return workerStatements[normalizeReportLocale(locale)];
}

const keyOf = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[×·/()+–—-]/g, ' ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

const statuses: Record<ReportLocale, Record<string, string>> = {
  en: {
    draft: 'Draft',
    submitted: 'Submitted',
    approved: 'Approved',
    needs_changes: 'Needs changes',
    rejected: 'Rejected',
    locked: 'Locked',
    review: 'In review',
    final: 'Final',
    void: 'Voided',
    queued: 'Queued',
    running: 'Generating',
    ready: 'Ready',
    failed: 'Failed',
    pending: 'Pending',
    complete: 'Complete',
    incomplete: 'Incomplete',
    scheduled: 'Scheduled',
    settled: 'Settled',
    paid: 'Paid',
    reimbursed: 'Reimbursed',
  },
  pt: {
    draft: 'Rascunho',
    submitted: 'Enviado',
    approved: 'Aprovado',
    needs_changes: 'Precisa de alterações',
    rejected: 'Rejeitado',
    locked: 'Bloqueado',
    review: 'Em revisão',
    final: 'Finalizado',
    void: 'Anulado',
    queued: 'Na fila',
    running: 'Gerando',
    ready: 'Pronto',
    failed: 'Falhou',
    pending: 'Pendente',
    complete: 'Completo',
    incomplete: 'Incompleto',
    scheduled: 'Agendado',
    settled: 'Pago',
    paid: 'Pago',
    reimbursed: 'Reembolsado',
  },
  es: {
    draft: 'Borrador',
    submitted: 'Enviado',
    approved: 'Aprobado',
    needs_changes: 'Requiere cambios',
    rejected: 'Rechazado',
    locked: 'Bloqueado',
    review: 'En revisión',
    final: 'Final',
    void: 'Anulado',
    queued: 'En cola',
    running: 'Generando',
    ready: 'Listo',
    failed: 'Fallido',
    pending: 'Pendiente',
    complete: 'Completo',
    incomplete: 'Incompleto',
    scheduled: 'Programado',
    settled: 'Pagado',
    paid: 'Pagado',
    reimbursed: 'Reembolsado',
  },
};

/** Translate a stored lifecycle/artifact state; unknown values are source data and remain intact. */
export function translateReportStatus(value: unknown, locale: ReportLocaleInput): string {
  const key = keyOf(value);
  return statuses[normalizeReportLocale(locale)][key] ?? String(value ?? '');
}

export type FinanceExportValueDomain =
  | 'billingModel'
  | 'projectionState'
  | 'timeCategory'
  | 'eligibility'
  | 'billingStatus'
  | 'expenseCategory'
  | 'paidBy'
  | 'reimbursementState'
  | 'treatment'
  | 'classification'
  | 'financeApproval';

/** [es, pt] words for the stored codes of the project finance export (review 2026-11-29). */
const financeExportValues: Record<
  FinanceExportValueDomain,
  Record<string, readonly [string, string]>
> = {
  billingModel: {
    tm: ['Tiempo y materiales', 'Tempo e materiais'],
    time_materials: ['Tiempo y materiales', 'Tempo e materiais'],
    all_in: [
      'Por hora con gastos incluidos (todo incluido)',
      'Por hora com despesas incluídas (tudo incluído)',
    ],
    fixed_price: ['Precio cerrado', 'Preço fechado'],
    fixed: ['Precio cerrado', 'Preço fechado'],
    hybrid: ['Mixto (fijo + horas)', 'Misto (fixo + horas)'],
    milestone: ['Por hitos', 'Por marcos'],
  },
  projectionState: {
    ready: ['Listo', 'Pronto'],
    incomplete: ['Incompleto', 'Incompleto'],
    missing: ['Sin calcular', 'Sem cálculo'],
    stale: ['Desactualizado', 'Desatualizado'],
    blocked: ['Bloqueado', 'Bloqueado'],
    pending: ['Pendiente', 'Pendente'],
  },
  timeCategory: {
    regular: ['Trabajo', 'Trabalho'],
    regular_time: ['Trabajo', 'Trabalho'],
    overtime: ['Horas extra', 'Horas extras'],
    travel: ['Viaje', 'Viagem'],
    travel_time: ['Tiempo de viaje', 'Tempo de viagem'],
    standby: ['Guardia / espera', 'Plantão / espera'],
    commissioning: ['Puesta en marcha', 'Comissionamento'],
    weekend_holiday: ['Fin de semana / festivo', 'Fim de semana / feriado'],
    remote_support: ['Asistencia remota', 'Suporte remoto'],
    training: ['Formación', 'Treinamento'],
    internal: ['Interno', 'Interno'],
  },
  eligibility: {
    pending: ['Pendiente', 'Pendente'],
    billable: ['Facturable', 'Faturável'],
    non_billable: ['No facturable', 'Não faturável'],
  },
  billingStatus: {
    unlocked: ['Sin facturar', 'Não faturado'],
    locked: ['Reservado en factura', 'Reservado em fatura'],
    invoiced: ['Facturado', 'Faturado'],
    partially_billed: ['Facturado en parte', 'Faturado em parte'],
    draft: ['En borrador', 'Em rascunho'],
    approved: ['En factura aprobada', 'Em fatura aprovada'],
    issued: ['Facturado', 'Faturado'],
  },
  expenseCategory: {
    hotel: ['Alojamiento (hotel)', 'Hospedagem (hotel)'],
    accommodation: ['Alojamiento', 'Hospedagem'],
    rental_car: ['Coche de alquiler', 'Carro alugado'],
    fuel: ['Combustible', 'Combustível'],
    tolls: ['Peajes', 'Pedágios'],
    parking: ['Aparcamiento', 'Estacionamento'],
    airfare: ['Vuelos', 'Passagens aéreas'],
    ground_transport: ['Tren / autobús / taxi / VTC', 'Trem / ônibus / táxi / app'],
    meals: ['Comidas', 'Refeições'],
    per_diem: ['Viáticos (per diem)', 'Diárias (per diem)'],
    materials: ['Materiales del proyecto', 'Materiais do projeto'],
    project_materials: ['Materiales del proyecto', 'Materiais do projeto'],
    tools: ['Herramientas / consumibles', 'Ferramentas / consumíveis'],
    shipping: ['Envíos', 'Frete'],
    phone_data: ['Teléfono / datos', 'Telefone / dados'],
    visa_permit: ['Visado / permiso', 'Visto / autorização'],
    other: ['Otros', 'Outros'],
  },
  paidBy: {
    worker: ['El trabajador', 'O trabalhador'],
    company_card: ['Tarjeta de empresa', 'Cartão da empresa'],
    company_direct: ['Empresa (pago directo)', 'Empresa (pagamento direto)'],
    third_party: ['Un tercero', 'Um terceiro'],
    supplier: ['El proveedor', 'O fornecedor'],
  },
  reimbursementState: {
    pending: ['Pendiente', 'Pendente'],
    scheduled: ['Programado', 'Agendado'],
    reimbursed: ['Reembolsado', 'Reembolsado'],
    not_applicable: ['No aplica', 'Não se aplica'],
  },
  treatment: {
    reimbursable: ['Se cobra al cliente al coste', 'Cobrado do cliente pelo custo'],
    reimbursable_at_cost: ['Se cobra al cliente al coste', 'Cobrado do cliente pelo custo'],
    reimbursable_with_markup: ['Se cobra al cliente con margen', 'Cobrado do cliente com margem'],
    reimbursable_plus_markup: ['Se cobra al cliente con margen', 'Cobrado do cliente com margem'],
    all_in: ['Incluido en la tarifa', 'Incluído na tarifa'],
    non_billable: ['No se cobra al cliente', 'Não cobrado do cliente'],
    internal_non_billable: ['No se cobra al cliente', 'Não cobrado do cliente'],
    client_direct: ['Lo paga el cliente directamente', 'Pago diretamente pelo cliente'],
    informational: ['Solo informativo', 'Apenas informativo'],
    allowance_per_diem: ['Viáticos (per diem)', 'Diárias (per diem)'],
  },
  classification: {
    classified: ['Clasificado', 'Classificado'],
    legacy_classified: ['Clasificado (histórico)', 'Classificado (histórico)'],
    unclassified: ['Sin clasificar', 'Não classificado'],
  },
  financeApproval: {
    pending: ['Pendiente', 'Pendente'],
    approved: ['Aprobado', 'Aprovado'],
    not_required: ['No requerido', 'Não necessário'],
  },
};

/**
 * Stored codes of the project finance export in Spanish or Portuguese ("all_in", "ready",
 * "regular", "billable", "unlocked"…). English keeps the codes (machine-readable files);
 * unknown values are source data and stay as they are.
 */
export function translateFinanceExportValue(
  domain: FinanceExportValueDomain,
  value: unknown,
  locale: ReportLocaleInput,
): string {
  const text = String(value ?? '');
  const normalized = normalizeReportLocale(locale);
  if (normalized === 'en' || !text) return text;
  const words =
    financeExportValues[domain][text] ?? financeExportValues[domain][text.toLowerCase()];
  return words ? words[normalized === 'es' ? 0 : 1] : text;
}

const workerStatementCategories: Record<ReportLocale, Record<string, string>> = {
  en: { regular: 'Regular', overtime: 'Overtime', travel: 'Travel', standby: 'Standby' },
  pt: { regular: 'Regular', overtime: 'Hora extra', travel: 'Viagem', standby: 'Espera' },
  es: { regular: 'Regular', overtime: 'Horas extra', travel: 'Viaje', standby: 'Espera' },
};

/** Translate controlled worker activity categories; configured free text remains intact. */
export function translateWorkerStatementCategory(
  value: unknown,
  locale: ReportLocaleInput,
): string {
  const key = keyOf(value);
  return workerStatementCategories[normalizeReportLocale(locale)][key] ?? String(value ?? '');
}

const metricLabels: Record<ReportLocale, Record<string, string>> = {
  en: {
    revenue_minor: 'Revenue',
    cost_minor: 'Cost',
    direct_cost_minor: 'Direct cost',
    approved_cost_minor: 'Approved direct cost',
    contribution_margin_minor: 'Contribution margin',
    contribution_margin_bps: 'Contribution margin',
    invoiced_minor: 'Invoiced',
    paid_minor: 'Paid',
    receivable_minor: 'Receivable',
    labor_revenue_minor: 'Labor revenue',
    expense_revenue_minor: 'Expense revenue',
    milestone_revenue_minor: 'Milestone revenue',
    operational_revenue_candidate_minor: 'Operational revenue candidate',
    candidate_subtotal_minor: 'Calculated bill candidate',
    approved_unbilled_wip_minor: 'Approved unbilled WIP',
    unapproved_wip_minor: 'Unapproved WIP',
    daily_minimum_top_up_minor: 'Daily minimum top-up',
    actual_minutes: 'Actual hours',
    approved_minutes: 'Approved hours',
    billable_minutes: 'Billable hours',
    invoice_count: 'Invoices',
    expense_count: 'Expenses',
    labor_invoiced_minor: 'Labor invoiced',
    expense_invoiced_minor: 'Expense invoiced',
    milestone_other_invoiced_minor: 'Milestone / other invoiced',
    total_invoiced_minor: 'Total invoiced',
    tax_invoiced_minor: 'Tax invoiced',
    gross_invoiced_minor: 'Gross invoiced',
    collected_minor: 'Collected',
    outstanding_minor: 'Outstanding',
    worker_compensation_minor: 'Worker compensation',
    internal_labor_cost_minor: 'Internal labor cost',
    worker_pay_minor: 'Worker pay',
    worker_extras_minor: 'Worker extras',
    worker_cost_minor: 'Worker cost',
    overhead_minor: 'Overhead (not in direct cost)',
    outside_cost_minor: 'Cost of hours invoiced outside the system',
    travel_cost_minor: 'Travel cost',
    other_direct_cost_minor: 'Other direct cost',
    contribution_minor: 'Contribution',
    credits_minor: 'Credits',
    currency: 'Currency',
  },
  pt: {
    revenue_minor: 'Receita',
    cost_minor: 'Custo',
    direct_cost_minor: 'Custo direto',
    approved_cost_minor: 'Custo direto aprovado',
    contribution_margin_minor: 'Margem de contribuição',
    contribution_margin_bps: 'Margem de contribuição',
    invoiced_minor: 'Faturado',
    paid_minor: 'Recebido',
    receivable_minor: 'A receber',
    labor_revenue_minor: 'Receita de mão de obra',
    expense_revenue_minor: 'Receita de despesas',
    milestone_revenue_minor: 'Receita de marcos',
    operational_revenue_candidate_minor: 'Candidato de receita operacional',
    candidate_subtotal_minor: 'Candidato de faturamento calculado',
    approved_unbilled_wip_minor: 'WIP aprovado não faturado',
    unapproved_wip_minor: 'WIP não aprovado',
    daily_minimum_top_up_minor: 'Complemento do mínimo diário',
    actual_minutes: 'Horas reais',
    approved_minutes: 'Horas aprovadas',
    billable_minutes: 'Horas faturáveis',
    invoice_count: 'Faturas',
    expense_count: 'Despesas',
    labor_invoiced_minor: 'Mão de obra faturada',
    expense_invoiced_minor: 'Despesas faturadas',
    milestone_other_invoiced_minor: 'Marcos / outros faturados',
    total_invoiced_minor: 'Total faturado',
    tax_invoiced_minor: 'Impostos faturados',
    gross_invoiced_minor: 'Total bruto faturado',
    collected_minor: 'Recebido',
    outstanding_minor: 'Em aberto',
    worker_compensation_minor: 'Remuneração do trabalhador',
    internal_labor_cost_minor: 'Custo interno de mão de obra',
    worker_pay_minor: 'Pagamento ao trabalhador',
    worker_extras_minor: 'Adicionais do trabalhador',
    worker_cost_minor: 'Custo do trabalhador',
    overhead_minor: 'Custos gerais (fora do custo direto)',
    outside_cost_minor: 'Custo de horas faturadas fora do sistema',
    travel_cost_minor: 'Custo de viagem',
    other_direct_cost_minor: 'Outro custo direto',
    contribution_minor: 'Contribuição',
    credits_minor: 'Créditos',
    currency: 'Moeda',
  },
  es: {
    revenue_minor: 'Ingresos',
    cost_minor: 'Coste',
    direct_cost_minor: 'Coste directo',
    approved_cost_minor: 'Coste directo aprobado',
    contribution_margin_minor: 'Margen de contribución',
    contribution_margin_bps: 'Margen de contribución',
    invoiced_minor: 'Facturado',
    paid_minor: 'Cobrado',
    receivable_minor: 'Pendiente de cobro',
    labor_revenue_minor: 'Ingresos de mano de obra',
    expense_revenue_minor: 'Ingresos de gastos',
    milestone_revenue_minor: 'Ingresos de hitos',
    operational_revenue_candidate_minor: 'Candidato de ingresos operativos',
    candidate_subtotal_minor: 'Candidato de facturación calculado',
    approved_unbilled_wip_minor: 'WIP aprobado no facturado',
    unapproved_wip_minor: 'WIP no aprobado',
    daily_minimum_top_up_minor: 'Complemento del mínimo diario',
    actual_minutes: 'Horas reales',
    approved_minutes: 'Horas aprobadas',
    billable_minutes: 'Horas facturables',
    invoice_count: 'Facturas',
    expense_count: 'Gastos',
    labor_invoiced_minor: 'Mano de obra facturada',
    expense_invoiced_minor: 'Gastos facturados',
    milestone_other_invoiced_minor: 'Hitos / otros facturados',
    total_invoiced_minor: 'Total facturado',
    tax_invoiced_minor: 'Impuestos facturados',
    gross_invoiced_minor: 'Total bruto facturado',
    collected_minor: 'Cobrado',
    outstanding_minor: 'Pendiente',
    worker_compensation_minor: 'Compensación del trabajador',
    internal_labor_cost_minor: 'Coste interno de mano de obra',
    worker_pay_minor: 'Pago al trabajador',
    worker_extras_minor: 'Complementos del trabajador',
    worker_cost_minor: 'Coste del trabajador',
    overhead_minor: 'Gastos generales (fuera del coste directo)',
    outside_cost_minor: 'Coste de horas facturadas fuera del sistema',
    travel_cost_minor: 'Coste de viajes',
    other_direct_cost_minor: 'Otro coste directo',
    contribution_minor: 'Contribución',
    credits_minor: 'Créditos',
    currency: 'Moneda',
  },
};

export function translateReportMetric(value: unknown, locale: ReportLocaleInput): string {
  const key = keyOf(value);
  return metricLabels[normalizeReportLocale(locale)][key] ?? String(value ?? '');
}

const calculationBasis: Record<ReportLocale, Record<string, string>> = {
  en: {
    configured_all_in_project_price: 'Configured all-in project price',
    approved_milestones_eligible_for_this_period_and_not_yet_invoiced:
      'Approved milestones eligible for this period and not yet invoiced',
    approved_billable_minutes_effective_client_labor_rates:
      'Approved billable hours × effective client labor rates',
    approved_reimbursable_expenses_plus_configured_markup:
      'Approved reimbursable expenses plus configured markup',
    approved_milestones_eligible_for_this_period: 'Approved milestones eligible for this period',
  },
  pt: {
    configured_all_in_project_price: 'Preço de projeto all-in configurado',
    approved_milestones_eligible_for_this_period_and_not_yet_invoiced:
      'Marcos aprovados elegíveis para este período e ainda não faturados',
    approved_billable_minutes_effective_client_labor_rates:
      'Horas faturáveis aprovadas × tarifas efetivas de mão de obra do cliente',
    approved_reimbursable_expenses_plus_configured_markup:
      'Despesas reembolsáveis aprovadas mais margem configurada',
    approved_milestones_eligible_for_this_period: 'Marcos aprovados elegíveis para este período',
  },
  es: {
    configured_all_in_project_price: 'Precio de proyecto all-in configurado',
    approved_milestones_eligible_for_this_period_and_not_yet_invoiced:
      'Hitos aprobados elegibles para este periodo y aún no facturados',
    approved_billable_minutes_effective_client_labor_rates:
      'Horas facturables aprobadas × tarifas efectivas de mano de obra del cliente',
    approved_reimbursable_expenses_plus_configured_markup:
      'Gastos reembolsables aprobados más margen configurado',
    approved_milestones_eligible_for_this_period: 'Hitos aprobados elegibles para este periodo',
  },
};

export function translateCalculationBasis(value: unknown, locale: ReportLocaleInput): string {
  const key = keyOf(value);
  return calculationBasis[normalizeReportLocale(locale)][key] ?? String(value ?? '');
}

const calculationTypes: Record<ReportLocale, Record<string, string>> = {
  en: { labor: 'Labor', expense: 'Expense', milestone: 'Milestone', fixed_price: 'Fixed price' },
  pt: { labor: 'Mão de obra', expense: 'Despesa', milestone: 'Marco', fixed_price: 'Preço fixo' },
  es: { labor: 'Mano de obra', expense: 'Gasto', milestone: 'Hito', fixed_price: 'Precio fijo' },
};

export function translateCalculationType(value: unknown, locale: ReportLocaleInput): string {
  const key = keyOf(value);
  return calculationTypes[normalizeReportLocale(locale)][key] ?? String(value ?? '');
}

export function translateReportBoolean(value: unknown, locale: ReportLocaleInput): string {
  const yes =
    value === true || value === 1 || String(value).toLowerCase() === 'true' || value === 'yes';
  return reportCopy[normalizeReportLocale(locale)][yes ? 'yes' : 'no'];
}

export function formatReportDate(value: unknown, locale: ReportLocaleInput): string {
  const text = String(value ?? '');
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/.exec(text);
  if (!match) return text;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat(reportLocaleTag(locale), {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
}

export function formatReportInteger(value: unknown, locale: ReportLocaleInput): string {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number)) return String(value ?? '');
  return new Intl.NumberFormat(reportLocaleTag(locale), { maximumFractionDigits: 0 }).format(
    number,
  );
}
