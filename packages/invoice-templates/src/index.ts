/**
 * Controlled, versioned invoice presentation contracts.
 *
 * This package deliberately owns presentation only. It never calculates an
 * invoice, reads the database, or mutates an issued snapshot. The caller
 * supplies the already-frozen values and this module only selects a registered
 * layout and escapes them into HTML.
 */

export type InvoiceLocale = 'en' | 'es' | 'pt' | 'en-US' | 'es-ES' | 'pt-BR' | string;

export type InvoiceTemplateId =
  | 'labor-detailed'
  | 'labor-summary'
  | 'expenses-detailed'
  | 'fixed-milestone'
  | 'credit-adjustment';

export type InvoiceTemplateVersion = 1;

export type InvoiceTemplateDefinition = Readonly<{
  id: InvoiceTemplateId;
  family:
    | 'Labor Detailed'
    | 'Labor Summary'
    | 'Expenses Detailed'
    | 'Fixed/Milestone'
    | 'Credit/Adjustment';
  version: InvoiceTemplateVersion;
  /** Stable identity persisted with the rendered artifact metadata. */
  versionId: `${InvoiceTemplateId}-v${InvoiceTemplateVersion}`;
  status: 'active';
  aliases: readonly string[];
}>;

export type InvoiceTemplateSelector =
  | string
  | Readonly<{ id?: unknown; version?: unknown }>
  | null
  | undefined;

export type InvoiceTemplateSnapshot = Readonly<{
  number?: unknown;
  invoiceNumber?: unknown;
  locale?: InvoiceLocale | string;
  template?: InvoiceTemplateSelector;
  legalEntity?: Readonly<Record<string, unknown>>;
  client?: Readonly<Record<string, unknown>>;
  project?: Readonly<Record<string, unknown>>;
  commercial?: Readonly<Record<string, unknown>>;
  calculation?: Readonly<Record<string, unknown>>;
  lines?: readonly Readonly<Record<string, unknown>>[];
  /** Optional owner-typed title, printed under the heading as typed. Absent = nothing printed. */
  invoiceTitle?: unknown;
  [key: string]: unknown;
}>;

type InvoiceLanguage = 'en' | 'es' | 'pt';

type InvoiceCopy = Readonly<{
  invoice: string;
  invoiceDetail: string;
  from: string;
  billTo: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  project: string;
  po: string;
  period: string;
  noValue: string;
  noInvoiceLines: string;
  laborDetailedInvoice: string;
  laborSummaryInvoice: string;
  expensesDetailedInvoice: string;
  laborSubtotal: string;
  expenseSubtotal: string;
  fixedMilestoneInvoice: string;
  creditAdjustment: string;
  date: string;
  worker: string;
  category: string;
  hours: string;
  rate: string;
  amount: string;
  group: string;
  summaryQuantity: string;
  vendor: string;
  description: string;
  milestone: string;
  service: string;
  reference: string;
  originalInvoice: string;
  reason: string;
  adjustmentAmount: string;
  subtotal: string;
  tax: string;
  hoursSubtotal: string;
  onHours: string;
  total: string;
  qty: string;
  unitPrice: string;
  discount: string;
  subtotalLessDiscount: string;
  balanceDue: string;
  termsInstructions: string;
  bankSwiftNumber: string;
  bankAccountNumber: string;
  bankName: string;
  beneficiary: string;
  bankAchRouting: string;
  bankWireRouting: string;
  bankSwiftEur: string;
  pastDueNotice: string;
  purchaseNo: string;
  clientTaxId: string;
}>;

export type InvoiceTermsAndInstructions = Readonly<{
  bankSwiftNumber: string;
  bankAccountNumber: string;
  bankName: string;
  beneficiary: string;
  bankAchRouting: string;
  bankWireRouting: string;
  bankSwiftEur: string;
  pastDueNotice: string;
}>;

export const DEFAULT_INVOICE_TERMS: InvoiceTermsAndInstructions = Object.freeze({
  bankSwiftNumber: '',
  bankAccountNumber: '',
  bankName: '',
  beneficiary: '',
  bankAchRouting: '',
  bankWireRouting: '',
  bankSwiftEur: '',
  pastDueNotice: '',
});

export type InvoiceCompanyInfo = Readonly<{
  name: string;
  division: string;
  /** Optional for newly rendered documents; historical snapshots may retain it. */
  phone?: string;
  address: string;
  email: string;
  website: string;
}>;

export const DEFAULT_INVOICE_COMPANY_INFO: InvoiceCompanyInfo = Object.freeze({
  name: '',
  division: '',
  address: '',
  email: '',
  website: '',
});

const copy: Readonly<Record<InvoiceLanguage, InvoiceCopy>> = {
  en: {
    invoice: 'Invoice',
    invoiceDetail: 'Invoice detail',
    from: 'From',
    billTo: 'Bill to',
    issueDate: 'Issue date',
    dueDate: 'Due date',
    currency: 'Currency',
    project: 'Project',
    po: 'PO / Contract',
    period: 'Service period',
    noValue: 'Not provided',
    noInvoiceLines: 'No invoice lines.',
    laborDetailedInvoice: 'Labor Detailed Invoice',
    laborSummaryInvoice: 'Labor Summary Invoice',
    expensesDetailedInvoice: 'Expenses Detailed Invoice',
    laborSubtotal: 'Labor subtotal',
    expenseSubtotal: 'Expenses subtotal',
    fixedMilestoneInvoice: 'Fixed / Milestone Invoice',
    creditAdjustment: 'Credit / Adjustment',
    date: 'Date',
    worker: 'Worker',
    category: 'Category',
    hours: 'Hours',
    rate: 'Rate',
    amount: 'Amount',
    group: 'Group',
    summaryQuantity: 'Summary quantity',
    vendor: 'Vendor',
    description: 'Description',
    milestone: 'Milestone',
    service: 'Service',
    reference: 'Reference',
    originalInvoice: 'Original invoice',
    reason: 'Reason',
    adjustmentAmount: 'Adjustment amount',
    subtotal: 'Subtotal',
    tax: 'Tax',
    hoursSubtotal: 'Hours subtotal',
    onHours: 'on hours',
    total: 'Total',
    qty: 'QTY',
    unitPrice: 'UNIT PRICE',
    discount: 'DISCOUNT',
    subtotalLessDiscount: 'SUBTOTAL LESS DISCOUNT',
    balanceDue: 'Balance Due',
    termsInstructions: 'Terms & Instructions',
    bankSwiftNumber: 'Bank Swift Number',
    bankAccountNumber: 'Bank Account Number',
    bankName: 'Bank Name',
    beneficiary: 'Beneficiary',
    bankAchRouting: 'ACH routing number',
    bankWireRouting: 'Wire routing number (domestic)',
    bankSwiftEur: 'SWIFT code for EUR payments',
    pastDueNotice:
      'Past Due account subject to service charge of 1.5% per month and/or maximum permitted by law',
    purchaseNo: 'Purchase No.:',
    clientTaxId: 'Tax ID',
  },
  es: {
    invoice: 'Factura',
    invoiceDetail: 'Detalle de factura',
    from: 'De',
    billTo: 'Facturar a',
    issueDate: 'Fecha de emisión',
    dueDate: 'Fecha de vencimiento',
    currency: 'Moneda',
    project: 'Proyecto',
    po: 'PO / Contrato',
    period: 'Periodo de servicio',
    noValue: 'No indicado',
    noInvoiceLines: 'No hay líneas de factura.',
    laborDetailedInvoice: 'Factura Detallada de Mano de Obra',
    laborSummaryInvoice: 'Factura Resumida de Mano de Obra',
    expensesDetailedInvoice: 'Factura Detallada de Gastos',
    laborSubtotal: 'Subtotal de mano de obra',
    expenseSubtotal: 'Subtotal de gastos',
    fixedMilestoneInvoice: 'Factura Fija / por Hito',
    creditAdjustment: 'Crédito / Ajuste',
    date: 'Fecha',
    worker: 'Trabajador',
    category: 'Categoría',
    hours: 'Horas',
    rate: 'Tarifa',
    amount: 'Importe',
    group: 'Grupo',
    summaryQuantity: 'Cantidad resumida',
    vendor: 'Proveedor',
    description: 'Descripción',
    milestone: 'Hito',
    service: 'Servicio',
    reference: 'Referencia',
    originalInvoice: 'Factura original',
    reason: 'Motivo',
    adjustmentAmount: 'Importe del ajuste',
    subtotal: 'Subtotal',
    tax: 'Impuesto',
    hoursSubtotal: 'Subtotal de horas',
    onHours: 'sobre las horas',
    total: 'Total',
    qty: 'CANTIDAD',
    unitPrice: 'PRECIO UNITARIO',
    discount: 'DESCUENTO',
    subtotalLessDiscount: 'SUBTOTAL MENOS DESCUENTO',
    balanceDue: 'Saldo pendiente',
    termsInstructions: 'Términos e instrucciones',
    bankSwiftNumber: 'Código SWIFT bancario',
    bankAccountNumber: 'Número de cuenta bancaria',
    bankName: 'Nombre del banco',
    beneficiary: 'Beneficiario',
    bankAchRouting: 'Número de ruta ACH',
    bankWireRouting: 'Número de ruta para transferencias (nacional)',
    bankSwiftEur: 'Código SWIFT para pagos en EUR',
    pastDueNotice:
      'Cuentas vencidas sujetas a un cargo del 1.5% mensual y/o el máximo permitido por ley',
    purchaseNo: 'Nº de orden / pedido:',
    clientTaxId: 'NIF/CIF',
  },
  pt: {
    invoice: 'Fatura',
    invoiceDetail: 'Detalhes da fatura',
    from: 'De',
    billTo: 'Faturar para',
    issueDate: 'Data de emissão',
    dueDate: 'Data de vencimento',
    currency: 'Moeda',
    project: 'Projeto',
    po: 'PO / Contrato',
    period: 'Período de serviço',
    noValue: 'Não informado',
    noInvoiceLines: 'Nenhuma linha de fatura.',
    laborDetailedInvoice: 'Fatura Detallada de Mão de Obra',
    laborSummaryInvoice: 'Fatura Resumida de Mão de Obra',
    expensesDetailedInvoice: 'Fatura Detalhada de Despesas',
    laborSubtotal: 'Subtotal de mão de obra',
    expenseSubtotal: 'Subtotal de despesas',
    fixedMilestoneInvoice: 'Fatura Fixa / por Marco',
    creditAdjustment: 'Crédito / Ajuste',
    date: 'Data',
    worker: 'Trabalhador',
    category: 'Categoria',
    hours: 'Horas',
    rate: 'Tarifa',
    amount: 'Valor',
    group: 'Grupo',
    summaryQuantity: 'Quantidade resumida',
    vendor: 'Fornecedor',
    description: 'Descrição',
    milestone: 'Marco',
    service: 'Serviço',
    reference: 'Referência',
    originalInvoice: 'Fatura original',
    reason: 'Motivo',
    adjustmentAmount: 'Valor do ajuste',
    subtotal: 'Subtotal',
    tax: 'Imposto',
    hoursSubtotal: 'Subtotal de horas',
    onHours: 'sobre as horas',
    total: 'Total',
    qty: 'QTD',
    unitPrice: 'PREÇO UNITÁRIO',
    discount: 'DESCONTO',
    subtotalLessDiscount: 'SUBTOTAL MENOS DESCONTO',
    balanceDue: 'Saldo devedor',
    termsInstructions: 'Termos e instruções',
    bankSwiftNumber: 'Código SWIFT bancário',
    bankAccountNumber: 'Número da conta bancária',
    bankName: 'Nome do banco',
    beneficiary: 'Beneficiário',
    bankAchRouting: 'Número de roteamento ACH',
    bankWireRouting: 'Número de roteamento para transferência (doméstica)',
    bankSwiftEur: 'Código SWIFT para pagamentos em EUR',
    pastDueNotice:
      'Contas vencidas sujeitas a encargo de 1,5% ao mês e/ou máximo permitido por lei',
    purchaseNo: 'Nº do pedido:',
    clientTaxId: 'CNPJ/NIF',
  },
};

const normalizeInvoiceLocale = (value: unknown): InvoiceLanguage => {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace('_', '-');
  if (normalized === 'pt' || normalized === 'pt-br') return 'pt';
  if (normalized === 'es' || normalized === 'es-es') return 'es';
  return 'en';
};

const invoiceLocaleTag = (value: unknown): 'en-US' | 'es-ES' | 'pt-BR' => {
  const locale = normalizeInvoiceLocale(value);
  return locale === 'pt' ? 'pt-BR' : locale === 'es' ? 'es-ES' : 'en-US';
};

export const INVOICE_TEMPLATE_ALIASES: Readonly<Record<string, InvoiceTemplateId>> = Object.freeze({
  /** Historical snapshots created before the controlled registry. */
  default: 'labor-detailed',
  /** Historical fixed-stream billing rule identifier. */
  'fixed-fee': 'fixed-milestone',
});

const definitions: readonly InvoiceTemplateDefinition[] = [
  {
    id: 'labor-detailed',
    family: 'Labor Detailed',
    version: 1,
    versionId: 'labor-detailed-v1',
    status: 'active',
    aliases: [],
  },
  {
    id: 'labor-summary',
    family: 'Labor Summary',
    version: 1,
    versionId: 'labor-summary-v1',
    status: 'active',
    aliases: [],
  },
  {
    id: 'expenses-detailed',
    family: 'Expenses Detailed',
    version: 1,
    versionId: 'expenses-detailed-v1',
    status: 'active',
    aliases: [],
  },
  {
    id: 'fixed-milestone',
    family: 'Fixed/Milestone',
    version: 1,
    versionId: 'fixed-milestone-v1',
    status: 'active',
    aliases: ['fixed-fee'],
  },
  {
    id: 'credit-adjustment',
    family: 'Credit/Adjustment',
    version: 1,
    versionId: 'credit-adjustment-v1',
    status: 'active',
    aliases: [],
  },
].map((definition) => Object.freeze(definition) as InvoiceTemplateDefinition);

/** The complete active registry. Keep this list explicit and source controlled. */
export const INVOICE_TEMPLATE_REGISTRY: readonly InvoiceTemplateDefinition[] =
  Object.freeze(definitions);

/** Compatibility names for callers that used a lower-case registry export. */
export const invoiceTemplateRegistry = INVOICE_TEMPLATE_REGISTRY;
export const INVOICE_TEMPLATES = INVOICE_TEMPLATE_REGISTRY;

const definitionsById = new Map<InvoiceTemplateId, InvoiceTemplateDefinition>(
  definitions.map((definition) => [definition.id, definition]),
);

const idFromSelector = (selector: InvoiceTemplateSelector): unknown =>
  typeof selector === 'string'
    ? selector
    : selector && typeof selector === 'object'
      ? selector.id
      : undefined;

const versionFromSelector = (selector: InvoiceTemplateSelector): unknown =>
  selector && typeof selector === 'object' && !Array.isArray(selector)
    ? selector.version
    : undefined;

/**
 * Resolve a persisted selector using exact canonical IDs or an enumerated
 * compatibility alias. No case folding, substring matching, or free-text
 * fallback is permitted here.
 */
export function resolveInvoiceTemplate(
  selector: InvoiceTemplateSelector = undefined,
): InvoiceTemplateDefinition {
  const requestedId = idFromSelector(selector);
  const id =
    requestedId === undefined || requestedId === null
      ? 'labor-detailed'
      : typeof requestedId === 'string'
        ? requestedId
        : String(requestedId);
  const canonicalId = definitionsById.has(id as InvoiceTemplateId)
    ? (id as InvoiceTemplateId)
    : Object.prototype.hasOwnProperty.call(INVOICE_TEMPLATE_ALIASES, id)
      ? INVOICE_TEMPLATE_ALIASES[id]!
      : undefined;
  if (!canonicalId) throw new Error(`Unknown invoice template ID: ${id}`);
  const definition = definitionsById.get(canonicalId);
  if (!definition) throw new Error(`Invoice template is not registered: ${canonicalId}`);

  const requestedVersion = versionFromSelector(selector);
  if (requestedVersion !== undefined && requestedVersion !== null) {
    const matches =
      (typeof requestedVersion === 'number' &&
        Number.isInteger(requestedVersion) &&
        requestedVersion === definition.version) ||
      (typeof requestedVersion === 'string' && requestedVersion === String(definition.version));
    if (!matches)
      throw new Error(
        `Unsupported invoice template version for ${definition.id}: ${String(requestedVersion)}`,
      );
  }
  return definition;
}

export const getInvoiceTemplate = resolveInvoiceTemplate;

export function getInvoiceTemplateRegistry(): readonly InvoiceTemplateDefinition[] {
  return INVOICE_TEMPLATE_REGISTRY;
}

/** Explicit validation alias for API/schema adapters. */
export function validateInvoiceTemplate(
  selector: InvoiceTemplateSelector,
): InvoiceTemplateDefinition {
  return resolveInvoiceTemplate(selector);
}

const escape = (value: unknown): string =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ??
      character,
  );

const nonEmptyString = (value: unknown): string | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'object') return undefined;
  const text = String(value);
  return text.length > 0 ? text : undefined;
};

/** Internal row UUIDs are storage keys, not bill references the client can use. */
const isInternalRecordId = (value: unknown): boolean => {
  const text = nonEmptyString(value)?.trim();
  if (!text) return false;
  return (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(text) ||
    /^01[0-9a-f]{24}$/iu.test(text)
  );
};

const displayText = (value: unknown): string | undefined => {
  const text = nonEmptyString(value);
  return text && !isInternalRecordId(text) ? text : undefined;
};

const periodRangeText = (value: unknown): string | undefined => {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Readonly<Record<string, unknown>>;
    const start = nonEmptyString(record.start ?? record.from ?? record.periodStart);
    const end = nonEmptyString(record.end ?? record.to ?? record.periodEnd);
    if (start && end) return `${start} → ${end}`;
    return start ?? end;
  }
  return nonEmptyString(value);
};

const nestedLineSnapshot = (
  line: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> => {
  const raw = line.snapshot_json ?? line.snapshotJson;
  if (typeof raw !== 'string' || raw.length === 0) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Readonly<Record<string, unknown>>)
      : {};
  } catch {
    return {};
  }
};

const lineValue = (
  line: Readonly<Record<string, unknown>>,
  ...keys: readonly string[]
): unknown => {
  const nested = nestedLineSnapshot(line);
  for (const key of keys) {
    const direct = line[key];
    if (direct !== undefined && direct !== null && String(direct) !== '') return direct;
  }
  for (const key of keys) {
    const value = nested[key];
    if (value !== undefined && value !== null && String(value) !== '') return value;
  }
  return undefined;
};

const lineDisplayValue = (
  line: Readonly<Record<string, unknown>>,
  ...keys: readonly string[]
): unknown => {
  const nested = nestedLineSnapshot(line);
  for (const key of keys) {
    const direct = displayText(line[key]);
    if (direct) return direct;
  }
  for (const key of keys) {
    const value = displayText(nested[key]);
    if (value) return value;
  }
  return undefined;
};

const currencyCode = (value: unknown): string | undefined => {
  const text = nonEmptyString(value);
  return text && /^[A-Za-z]{3}$/.test(text) ? text.toUpperCase() : undefined;
};

/** Parse a persisted exact minor-unit value without passing it through Number. */
const exactMinorUnits = (value: unknown): bigint | undefined => {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return BigInt(value.trim());
  // SQLite adapters may expose a safe integer for legacy snapshots. Reject
  // fractions and unsafe numbers rather than silently rounding money.
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  return undefined;
};

const formatMinorUnits = (
  currency: unknown,
  minor: unknown,
  locale: InvoiceLanguage,
): string | undefined => {
  const code = currencyCode(currency);
  const amount = exactMinorUnits(minor);
  if (!code || amount === undefined) return undefined;
  let fractionDigits = 2;
  try {
    fractionDigits =
      new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).resolvedOptions()
        .maximumFractionDigits ?? 2;
  } catch {
    return undefined;
  }
  const absolute = amount < 0n ? -amount : amount;
  const scale = 10n ** BigInt(fractionDigits);
  const probe = new Intl.NumberFormat(invoiceLocaleTag(locale), {
    useGrouping: true,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).formatToParts(1234567.89);
  const group = probe.find((part) => part.type === 'group')?.value ?? ',';
  const decimal = probe.find((part) => part.type === 'decimal')?.value ?? '.';
  const integer = (absolute / scale).toString().replace(/\B(?=(\d{3})+(?!\d))/g, group);
  const fraction =
    fractionDigits > 0
      ? `${decimal}${(absolute % scale).toString().padStart(fractionDigits, '0')}`
      : '';
  const parts = new Intl.NumberFormat(invoiceLocaleTag(locale), {
    style: 'currency',
    currency: code,
  }).formatToParts(0);
  const firstNumeric = parts.findIndex((part) => part.type === 'integer');
  const lastNumeric = [...parts]
    .reverse()
    .findIndex((part) => ['integer', 'group', 'decimal', 'fraction'].includes(part.type));
  const end = parts.length - lastNumeric;
  const prefix = parts
    .slice(0, firstNumeric)
    .map((part) => part.value)
    .join('');
  const suffix = parts
    .slice(end)
    .map((part) => part.value)
    .join('');
  return `${amount < 0n ? '-' : ''}${prefix}${integer}${fraction}${suffix}`;
};

const valueOrDash = (value: unknown, localized?: InvoiceCopy): string =>
  escape(nonEmptyString(value) ?? localized?.noValue ?? '—');

const moneyOrDash = (
  currency: unknown,
  value: unknown,
  locale: InvoiceLanguage,
  localized: InvoiceCopy,
): string => escape(formatMinorUnits(currency, value, locale) ?? localized.noValue);

const row = (label: string, value: string): string =>
  `<div class="invoice-field"><span class="label">${escape(label)}</span><strong class="value">${value}</strong></div>`;

const party = (
  heading: string,
  entity: Readonly<Record<string, unknown>> | undefined,
  localized: InvoiceCopy,
  client = false,
): string => {
  const name = entity && (entity.legalName ?? entity.legal_name ?? entity.name);
  const address = entity && (entity.billingAddress ?? entity.billing_address ?? entity.address);
  const email = entity && (entity.billingEmail ?? entity.billing_email ?? entity.email);
  // Client tax ID (issued snapshots since migration 0079; drafts read it live).
  const taxId = client && entity ? nonEmptyString(entity.taxId ?? entity.tax_id) : undefined;
  const fields = [name, address, taxId ? `${localized.clientTaxId} ${taxId}` : undefined, client ? email : undefined]
    .map(nonEmptyString)
    .filter((value): value is string => Boolean(value))
    .map((value) => `<div>${escape(value)}</div>`)
    .join('');
  return `<section class="invoice-party"><span class="invoice-party-label">${escape(heading)}</span>${fields || `<div class="muted">${escape(localized.noValue)}</div>`}</section>`;
};

const calculationCurrency = (snapshot: InvoiceTemplateSnapshot): unknown =>
  snapshot.calculation?.currency ?? snapshot.currency;

const resolveTerms = (snapshot: InvoiceTemplateSnapshot): InvoiceTermsAndInstructions => {
  const custom = (snapshot.termsAndInstructions ?? snapshot.terms_and_instructions) as
    | Partial<InvoiceTermsAndInstructions>
    | string
    | undefined;
  if (typeof custom === 'string' && custom.trim()) {
    return {
      bankSwiftNumber: '',
      bankAccountNumber: '',
      bankName: '',
      beneficiary: '',
      bankAchRouting: '',
      bankWireRouting: '',
      bankSwiftEur: '',
      pastDueNotice: custom.trim(),
    };
  }
  if (typeof custom === 'object' && custom !== null) {
    return {
      bankSwiftNumber: custom.bankSwiftNumber?.trim() ?? '',
      bankAccountNumber: custom.bankAccountNumber?.trim() ?? '',
      bankName: custom.bankName?.trim() ?? '',
      beneficiary: custom.beneficiary?.trim() ?? '',
      bankAchRouting: custom.bankAchRouting?.trim() ?? '',
      bankWireRouting: custom.bankWireRouting?.trim() ?? '',
      bankSwiftEur: custom.bankSwiftEur?.trim() ?? '',
      pastDueNotice: custom.pastDueNotice?.trim() ?? '',
    };
  }
  return DEFAULT_INVOICE_TERMS;
};

const formatInvoiceDate = (value: unknown): string | undefined => {
  if (!value) return undefined;
  const str = String(value).trim();
  if (!str) return undefined;
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(str)) return str;
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match && match[1] && match[2] && match[3]) {
    return `${parseInt(match[2], 10)}/${parseInt(match[3], 10)}/${match[1]}`;
  }
  return str;
};

const hasEditedPricing = (line: Readonly<Record<string, unknown>>) =>
  lineValue(line, 'invoice_pricing_overridden', 'invoicePricingOverridden') === true;

function billedExpenseUnits(line: Readonly<Record<string, unknown>>): number | undefined {
  if ((line.source_type ?? line.sourceType) !== 'expense' || hasEditedPricing(line)) return undefined;
  const units = lineValue(line, 'billedExpenseUnits');
  return typeof units === 'number' && Number.isSafeInteger(units) && units > 1 ? units : undefined;
}

const getLineQuantity = (line: Readonly<Record<string, unknown>>): number => {
  const units = billedExpenseUnits(line);
  if (units !== undefined) return units;
  const nested = nestedLineSnapshot(line);
  const qNum = line.quantity_numerator ?? line.quantityNumerator ?? nested.quantity_numerator;
  const qDen = line.quantity_denominator ?? line.quantityDenominator ?? nested.quantity_denominator;
  if (qNum !== undefined && qDen !== undefined) {
    const num = Number(qNum);
    const den = Number(qDen);
    if (den > 0 && Number.isFinite(num)) return num / den;
  }
  const raw =
    line.qty ??
    line.quantity ??
    line.hours ??
    line.hour_quantity ??
    line.hourQuantity ??
    line.quantity_display ??
    nested.qty ??
    nested.quantity ??
    nested.hours ??
    nested.hour_quantity ??
    nested.hourQuantity ??
    nested.quantity_display;
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
  }
  return 1;
};

/** "1.50" in English, "1,50" in Spanish and Portuguese (owner/finance review 2026-11-29). */
const formatQuantity = (qty: number, locale: InvoiceLanguage = 'en'): string => {
  const text = qty.toFixed(2);
  return locale === 'en' ? text : text.replace('.', ',');
};

/** Client-facing expense category words, keyed by the English label stored on the line. */
const EXPENSE_CATEGORY_WORDS: Readonly<Record<string, readonly [es: string, pt: string]>> = {
  Hotel: ['Hotel', 'Hotel'],
  Accommodation: ['Alojamiento', 'Hospedagem'],
  'Rental car': ['Coche de alquiler', 'Carro alugado'],
  Fuel: ['Combustible', 'Combustível'],
  Tolls: ['Peajes', 'Pedágios'],
  Parking: ['Aparcamiento', 'Estacionamento'],
  Airfare: ['Vuelos', 'Passagens aéreas'],
  'Ground transport': ['Transporte terrestre', 'Transporte terrestre'],
  Meals: ['Comidas', 'Refeições'],
  'Per diem': ['Viáticos (per diem)', 'Diárias (per diem)'],
  'Project materials': ['Materiales del proyecto', 'Materiais do projeto'],
  'Tools / consumables': ['Herramientas / consumibles', 'Ferramentas / consumíveis'],
  Shipping: ['Envíos', 'Frete'],
  'Phone / data': ['Teléfono / datos', 'Telefone / dados'],
  'Visa / permit': ['Visado / permiso', 'Visto / autorização'],
  Other: ['Otros', 'Outros'],
};

/** An expense category label ("Ground transport") in the invoice language. */
export const expenseCategoryWord = (label: string, locale: InvoiceLanguage): string => {
  const words = locale === 'en' ? undefined : EXPENSE_CATEGORY_WORDS[label];
  return words ? words[locale === 'es' ? 0 : 1] : label;
};

/**
 * Hour types of new hours lines (owner request 2026-12-04), in Spanish and Portuguese. Older
 * issued lines keep their stored words ("overtime", "regular → double time"), handled below.
 */
const HOURS_LABEL_WORDS: Readonly<Record<string, readonly [string, string]>> = {
  'Regular Hours': ['Horas normales', 'Horas normais'],
  'OT Hours': ['Horas extra', 'Horas extras'],
  'DT Hours': ['Horas dobles', 'Horas em dobro'],
  'Travel Hours': ['Horas de viaje', 'Horas de viagem'],
  'Standby Hours': ['Horas de espera', 'Horas de espera'],
};

/**
 * Stored line text in the invoice language (owner/finance/auditor review 2026-11-29): the
 * "regular" hours category is left out, overtime and expense categories are translated.
 * Only whole " · " parts that are exactly a known code or label change.
 */
const localizedLineText = (
  line: Readonly<Record<string, unknown>>,
  description: string,
  locale: InvoiceLanguage,
): string => {
  const type = line.source_type ?? line.sourceType;
  const parts = description.split(' · ');
  if (type === 'time') {
    const overtime = locale === 'es' ? 'horas extra' : locale === 'pt' ? 'horas extras' : 'overtime';
    // Premium weekday hours (project overtime rules, e.g. every Friday hour).
    const doubleTime =
      locale === 'es' ? 'horas dobles' : locale === 'pt' ? 'horas em dobro' : 'double time';
    const hours = locale === 'en' ? undefined : HOURS_LABEL_WORDS;
    return parts
      .filter((part, index) => index === 0 || part !== 'regular')
      .map((part, index) =>
        index > 0 && hours?.[part]
          ? hours[part]![locale === 'es' ? 0 : 1]
          : index > 0 && (part === 'overtime' || part === 'regular → overtime')
            ? overtime
            : index > 0 && /^[a-z_]+ → double time$/u.test(part)
              ? doubleTime
              : part,
      )
      .join(' · ');
  }
  if (type === 'expense' && locale !== 'en')
    return parts
      .map((part, index) => {
        const words = index > 0 ? EXPENSE_CATEGORY_WORDS[part] : undefined;
        return words ? words[locale === 'es' ? 0 : 1] : part;
      })
      .join(' · ');
  return description;
};

const billingUnitLabel = (unit: string, locale: InvoiceLanguage): string => {
  const labels =
    locale === 'es'
      ? { hourly: 'h', daily: 'día', weekly: 'semana', monthly: 'mes', item: 'unid.' }
      : locale === 'pt'
        ? { hourly: 'h', daily: 'dia', weekly: 'semana', monthly: 'mês', item: 'unid.' }
        : { hourly: 'h', daily: 'day', weekly: 'week', monthly: 'month', item: 'item' };
  return labels[unit as keyof typeof labels] ?? labels.item;
};
const billedUnit = (line: Readonly<Record<string, unknown>>): string | undefined => {
  const value = lineValue(line, 'customerBillingUnit');
  if (value === 'hourly' || value === 'daily' || value === 'weekly') return value;
  // Assignment extras (per diem / allowance) are counted in days or months.
  const extra = lineValue(line, 'extraUnit');
  return extra === 'daily' || extra === 'monthly' ? extra : undefined;
};

/** Price and quantity as displayed on the invoice, including legacy quantity receipts. */
export function invoiceLineEditPricing(line: Readonly<Record<string, unknown>>) {
  const receiptUnits = billedExpenseUnits(line);
  const subtotal = exactMinorUnits(lineValue(line, 'subtotal_minor', 'subtotalMinor')) ?? 0n;
  const quantity = getLineQuantity(line);
  const unit = billedUnit(line) ?? ((line.source_type ?? line.sourceType) === 'time' ? 'hourly' : 'item');
  const numerator = receiptUnits ?? lineValue(line, 'quantity_numerator', 'quantityNumerator') ?? 1;
  const denominator = receiptUnits ? 1 : lineValue(line, 'quantity_denominator', 'quantityDenominator') ?? 1;
  const price = receiptUnits ? (subtotal + BigInt(Math.floor(receiptUnits / 2))) / BigInt(receiptUnits)
    : exactMinorUnits(lineValue(line, 'unit_price_minor', 'unitPriceMinor')) ?? subtotal;
  return { quantity: String(Number(quantity.toFixed(4))), numerator: String(numerator), denominator: String(denominator),
    unit, unitPriceMinor: price.toString(), subtotalMinor: subtotal.toString() };
}

/** "3 Nov 2026" style day, or "Nov 2026" for a month, in the invoice language. */
const extraUnitText = (unit: string, locale: InvoiceLanguage): string => {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/u.exec(unit);
  if (!match) return unit;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3] ?? 1)));
  const tag = locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US';
  return new Intl.DateTimeFormat(tag, {
    ...(match[3] ? { day: 'numeric' } : {}),
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
};

/**
 * Assignment extras line in the invoice language: "Per diem · Gabriel Lamoglia · 12 days
 * (3 Nov 2026 – 14 Nov 2026)". Null for any other line.
 */
const extraLineDescription = (
  line: Readonly<Record<string, unknown>>,
  locale: InvoiceLanguage,
): string | null => {
  if (line.description_overridden === true) return String(line.description ?? '');
  const kind = lineValue(line, 'extraKind');
  if (kind !== 'per_diem' && kind !== 'allowance') return null;
  const nested = nestedLineSnapshot(line);
  const units = Array.isArray(nested.extraUnits) ? nested.extraUnits.map(String) : [];
  const monthly = lineValue(line, 'extraBasis') === 'month';
  const words =
    locale === 'es'
      ? { per_diem: 'Viáticos (per diem)', allowance: 'Plus de seguridad / peligrosidad', day: ['día', 'días'], month: ['mes', 'meses'] }
      : locale === 'pt'
        ? { per_diem: 'Diárias (per diem)', allowance: 'Adicional de segurança / periculosidade', day: ['dia', 'dias'], month: ['mês', 'meses'] }
        : { per_diem: 'Per diem', allowance: 'Safety / hazard allowance', day: ['day', 'days'], month: ['month', 'months'] };
  const description = String(lineDisplayValue(line, 'description') ?? '');
  // The worker name sits between the first and the last part of the stored description.
  const parts = description.split(' · ');
  const worker = parts.length >= 3 ? parts.slice(1, -1).join(' · ') : '';
  const hasQuantity = lineValue(line, 'quantity_numerator', 'quantityNumerator', 'quantity') !== undefined;
  const quantity = (hasEditedPricing(line) || !units.length) && hasQuantity ? getLineQuantity(line) : units.length || 1;
  const displayQuantity = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(quantity);
  const noun = (monthly ? words.month : words.day)[quantity === 1 ? 0 : 1];
  const first = units[0] ? extraUnitText(units[0], locale) : '';
  const last = units.at(-1) ? extraUnitText(units.at(-1)!, locale) : '';
  const range = first ? ` (${first === last ? first : `${first} – ${last}`})` : '';
  // Named items (R1): the owner's invoice text, else the item's standard name in the language.
  const invoiceText = lineValue(line, 'extraInvoiceText');
  const itemKind = String(lineValue(line, 'extraItemKind') ?? '');
  const itemNames: Record<string, readonly [string, string, string]> = {
    meals: ['Meals', 'Comidas', 'Refeições'],
    hotel: ['Hotel allowance', 'Complemento de hotel', 'Adicional de hotel'],
    travel: ['Travel allowance', 'Complemento de viaje', 'Adicional de viagem'],
  };
  const languageIndex = locale === 'es' ? 1 : locale === 'pt' ? 2 : 0;
  const label =
    typeof invoiceText === 'string' && invoiceText.trim()
      ? invoiceText.trim()
      : itemKind === 'other'
        ? String(lineValue(line, 'extraItemName') ?? '').trim() || words.allowance
        : itemNames[itemKind]
          ? itemNames[itemKind][languageIndex]
          : words[kind];
  return [label, worker || null, `${displayQuantity} ${noun}${range}`]
    .filter(Boolean)
    .join(' · ');
};
const quantitySummary = (
  lines: readonly Readonly<Record<string, unknown>>[],
  locale: InvoiceLanguage,
): string | undefined => {
  if (!lines.some((line) => ['daily', 'weekly', 'monthly'].includes(billedUnit(line) ?? ''))) {
    const quantity = lines.reduce((sum, line) => sum + getLineQuantity(line), 0);
    return quantity > 0 ? formatQuantity(quantity, locale) : undefined;
  }
  const totals = new Map<string, number>();
  for (const line of lines) {
    const unit = billedUnit(line) ?? (Number(line.quantity_denominator) === 60 ? 'hourly' : 'item');
    totals.set(unit, (totals.get(unit) ?? 0) + getLineQuantity(line));
  }
  return (
    [...totals]
      .filter(([, quantity]) => quantity > 0)
      .map(([unit, quantity]) => `${formatQuantity(quantity, locale)} ${billingUnitLabel(unit, locale)}`)
      .join(' · ') || undefined
  );
};

const actualTimeNote = (
  lines: readonly Readonly<Record<string, unknown>>[],
  locale: InvoiceLanguage,
): string => {
  if (!lines.some((line) => billedUnit(line) === 'daily' || billedUnit(line) === 'weekly'))
    return '';
  const minutesBySource = new Map<string, number>();
  for (const [index, line] of lines.entries()) {
    const minutes = Number(lineValue(line, 'sourceActualMinutes'));
    if (Number.isFinite(minutes) && minutes > 0)
      minutesBySource.set(String(line.source_id ?? index), minutes);
  }
  const minutes = [...minutesBySource.values()].reduce((sum, value) => sum + value, 0);
  if (!minutes) return '';
  const label =
    locale === 'es'
      ? 'Tiempo real registrado'
      : locale === 'pt'
        ? 'Tempo real registrado'
        : 'Actual recorded time';
  return `<p class="invoice-actual-time">${escape(label)}: ${escape(formatQuantity(minutes / 60, locale))} h</p>`;
};

const formatLaborDescription = (
  line: Readonly<Record<string, unknown>>,
  localized: InvoiceCopy,
  locale: InvoiceLanguage,
): string => {
  const extra = extraLineDescription(line, locale);
  if (extra) return extra;
  const desc = lineDisplayValue(line, 'description', 'detail');
  if (nonEmptyString(desc)) {
    const unit = billedUnit(line);
    if (unit === 'daily' || unit === 'weekly') {
      const covered = getLineQuantity(line) === 0;
      const note =
        locale === 'es'
          ? covered
            ? 'Unidad ya cubierta'
            : 'Tarifa completa'
          : locale === 'pt'
            ? covered
              ? 'Unidade já incluída'
              : 'Tarifa completa'
            : covered
              ? 'Unit already covered'
              : 'Full unit rate';
      return `${localizedLineText(line, String(desc), locale)} · ${note} (${billingUnitLabel(unit, locale)})`;
    }
    return localizedLineText(line, String(desc), locale);
  }
  const worker = lineDisplayValue(line, 'worker_name', 'workerName', 'worker', 'employee_name');
  const date = lineDisplayValue(line, 'work_date', 'workDate', 'service_date', 'date');
  if (worker && date) return `${worker} Hours · ${date}`;
  if (worker) return `${worker} Hours`;
  return localized.noValue;
};

/**
 * The owner-typed invoice title (plan 04 section 8): one escaped line under the document
 * heading, printed as typed in every language. An absent, empty or blank title emits nothing,
 * so snapshots without it render byte-identical to before.
 */
export function renderInvoiceTitleLine(snapshot: InvoiceTemplateSnapshot): string {
  const raw = snapshot.invoiceTitle;
  if (typeof raw !== 'string') return '';
  const title = raw.replace(/\s+/gu, ' ').trim();
  if (!title) return '';
  return `<p class="invoice-document-title invoice-custom-title" data-invoice-title>${escape(title)}</p>`;
}

const renderCommon = (snapshot: InvoiceTemplateSnapshot, localized: InvoiceCopy): string => {
  const legalEntity = snapshot.legalEntity;
  const client = snapshot.client;
  const project = snapshot.project;
  const calculation = snapshot.calculation;
  const issueDate = formatInvoiceDate(
    snapshot.issueDate ??
      snapshot.issue_date ??
      snapshot.issuedAt ??
      snapshot.issued_at ??
      snapshot.generatedAt,
  );
  const dueDate = formatInvoiceDate(
    snapshot.dueDate ?? snapshot.due_date ?? snapshot.dueAt ?? snapshot.due_at,
  );
  const periodParts = [
    snapshot.periodStart ?? snapshot.period_start,
    snapshot.periodEnd ?? snapshot.period_end,
  ]
    .map((value) => periodRangeText(value) ?? nonEmptyString(value))
    .filter((value): value is string => Boolean(value));
  const servicePeriod =
    periodRangeText(snapshot.servicePeriod ?? snapshot.service_period) ??
    (periodParts.length ? periodParts.join(' → ') : undefined);
  const projectValue = project
    ? [project.number ?? project.projectNumber, project.name]
        .filter((value) => nonEmptyString(value))
        .join(' · ')
    : (snapshot.projectNumber ?? snapshot.projectName);
  const poValue =
    project?.poNumber ?? project?.po_number ?? snapshot.poNumber ?? snapshot.po_number;
  const purchaseNo = snapshot.purchaseNo ?? snapshot.purchase_no ?? poValue;
  const invoiceNumber = snapshot.number ?? snapshot.invoiceNumber;

  const metadata = [
    row(localized.issueDate, valueOrDash(issueDate, localized)),
    row(localized.dueDate, valueOrDash(dueDate, localized)),
    ...(nonEmptyString(purchaseNo)
      ? [row(localized.purchaseNo, valueOrDash(purchaseNo, localized))]
      : nonEmptyString(poValue)
        ? [row(localized.po, valueOrDash(poValue, localized))]
        : []),
    ...(nonEmptyString(invoiceNumber)
      ? [row(localized.invoice, valueOrDash(invoiceNumber, localized))]
      : []),
    row(localized.currency, valueOrDash(calculation?.currency ?? snapshot.currency, localized)),
    ...(nonEmptyString(projectValue)
      ? [row(localized.project, valueOrDash(projectValue, localized))]
      : []),
    ...(nonEmptyString(servicePeriod)
      ? [row(localized.period, valueOrDash(servicePeriod, localized))]
      : []),
  ].join('');

  return `${renderInvoiceTitleLine(snapshot)}<section class="invoice-parties">${party(localized.from, legalEntity, localized)}${party(localized.billTo, client, localized, true)}</section><div class="invoice-meta">${metadata}</div>`;
};

type InvoiceColumn = Readonly<{
  label: string;
  numeric?: boolean;
  render: (line: Readonly<Record<string, unknown>>) => string;
}>;

const inspection = Symbol('portal invoice calculation');
type InspectedLine = Readonly<Record<string, unknown>> & { [inspection]?: { ids: string[]; editable: boolean } };
const inspectionIds = (lines: readonly InspectedLine[]) => lines.flatMap(line => line[inspection]?.ids ?? []);
function calculationButton(value: string, ids: string[] | undefined, label: string) {
  return ids === undefined ? value : `<button type="button" class="invoice-calculation-target" data-invoice-inspect="${escape(JSON.stringify(ids))}" aria-label="${escape(label)} · ${value}">${value}</button>`;
}

const table = (
  columns: readonly InvoiceColumn[],
  lines: readonly Readonly<Record<string, unknown>>[],
  localized: InvoiceCopy,
  totalQtyText?: string,
  totalAmountText?: string,
): string => {
  // Body cells carry their column name so a phone can show each line as a labelled card.
  const cell = (column: InvoiceColumn, content: string, tag: 'th' | 'td'): string =>
    `<${tag}${column.numeric ? ' class="amount"' : ''}${tag === 'td' ? ` data-label="${escape(column.label)}"` : ''}>${content}</${tag}>`;
  const headers = columns.map((column) => cell(column, escape(column.label), 'th')).join('');
  const body = lines.length
    ? lines
        .map(
          (line: InspectedLine) => {
            const target = line[inspection];
            const inspectRow = target?.ids.length && !(target.editable && line.id && line.line_key !== undefined)
              ? ` data-invoice-inspect="${escape(JSON.stringify(target.ids))}" role="button" tabindex="0" class="invoice-calculation-target"` : '';
            return `<tr${inspectRow} data-invoice-source-type="${escape(line.source_type ?? line.sourceType ?? '')}" data-invoice-source-id="${escape(line.source_id ?? line.sourceId ?? '')}"${line.id && line.line_key !== undefined ? ` data-invoice-line-id="${escape(line.id)}" data-invoice-line-key="${escape(line.line_key)}"` : ''}>${columns.map((column) => cell(column, column.render(line), 'td')).join('')}</tr>`;
          },
        )
        .join('')
    : `<tr><td colspan="${columns.length}" class="muted">${escape(localized.noInvoiceLines)}</td></tr>`;
  const includedIds = totalAmountText ? inspectionIds(lines) : [];
  const footer =
    totalQtyText || totalAmountText
      ? `<tfoot><tr class="qty-total-row"><td><strong>${escape(localized.total)}</strong></td><td class="amount qty-total-cell"><strong>${escape(totalQtyText ?? '—')}</strong></td><td></td><td class="amount total-amount-cell"><strong>${calculationButton(escape(totalAmountText ?? ''), includedIds.length ? includedIds : undefined, localized.total)}</strong></td></tr></tfoot>`
      : '';
  return `<table class="invoice-lines"><thead><tr>${headers}</tr></thead><tbody>${body}</tbody>${footer}</table>`;
};

const textColumn = (label: string, ...keys: readonly string[]): InvoiceColumn => ({
  label,
  render: (line) => valueOrDash(lineDisplayValue(line, ...keys)),
});

const moneyColumn = (
  label: string,
  currency: unknown,
  locale: InvoiceLanguage,
  localized: InvoiceCopy,
  ...keys: readonly string[]
): InvoiceColumn => ({
  label,
  numeric: true,
  render: (line) => {
    const units = label === localized.unitPrice ? billedExpenseUnits(line) : undefined;
    if (units !== undefined) {
      const total = exactMinorUnits(lineValue(line, 'subtotal_minor', 'subtotalMinor'));
      if (total !== undefined) {
        const count = BigInt(units);
        if (total % count === 0n) return moneyOrDash(currency, total / count, locale, localized);
        return moneyOrDash(currency, total, locale, localized) + ' ÷ ' + units;
      }
    }
    return moneyOrDash(currency, lineValue(line, ...keys), locale, localized);
  },
});

const quantityColumn = (
  label: string,
  locale: InvoiceLanguage,
  ..._keys: readonly string[]
): InvoiceColumn => ({
  label,
  numeric: true,
  render: (line) => {
    const qty = getLineQuantity(line);
    const unit = billedUnit(line);
    return escape(`${formatQuantity(qty, locale)}${unit ? ` ${billingUnitLabel(unit, locale)}` : ''}`);
  },
});

const lineSubtotalMinorSum = (
  lines: readonly Readonly<Record<string, unknown>>[],
  snapshot: InvoiceTemplateSnapshot,
): bigint => {
  let hasExplicitLineAmount = false;
  const sum = lines.reduce((acc, line) => {
    const raw = lineValue(
      line,
      'subtotal_minor',
      'subtotalMinor',
      'amount_minor',
      'amountMinor',
      'adjustment_amount_minor',
      'adjustmentAmountMinor',
      'total_minor',
      'totalMinor',
    );
    if (raw !== undefined && raw !== null && raw !== '') {
      hasExplicitLineAmount = true;
      return acc + BigInt(String(raw));
    }
    return acc;
  }, 0n);
  if (hasExplicitLineAmount) return sum;
  const snapMinor = snapshot.calculation?.subtotalMinor ?? snapshot.calculation?.totalMinor;
  return snapMinor ? BigInt(String(snapMinor)) : 0n;
};

const renderLaborDetailed = (
  snapshot: InvoiceTemplateSnapshot,
  localized: InvoiceCopy,
  locale: InvoiceLanguage,
): string => {
  const currency = calculationCurrency(snapshot);
  const lines = snapshot.lines ?? [];
  const totalQtyText = quantitySummary(lines, locale);
  const totalAmountMinor = lineSubtotalMinorSum(lines, snapshot);
  const totalAmountText =
    totalAmountMinor !== 0n ? formatMinorUnits(currency, totalAmountMinor, locale) : undefined;
  return `<h2>${escape(localized.invoiceDetail)} · ${escape(localized.worker)}</h2>${table(
    [
      {
        label: `${localized.description} / ${localized.worker}`,
        render: (line) => escape(formatLaborDescription(line, localized, locale)),
      },
      quantityColumn(
        localized.qty,
        locale,
        'hours',
        'hour_quantity',
        'hourQuantity',
        'quantity_display',
        'quantity',
      ),
      moneyColumn(
        localized.unitPrice,
        currency,
        locale,
        localized,
        'unit_price_minor',
        'unitPriceMinor',
        'rate_minor',
        'rateMinor',
        'unit_amount_minor',
      ),
      moneyColumn(
        `${localized.total} / ${localized.amount}`,
        currency,
        locale,
        localized,
        'subtotal_minor',
        'subtotalMinor',
        'amount_minor',
        'amountMinor',
        'gross_amount_minor',
      ),
    ],
    lines,
    localized,
    totalQtyText,
    totalAmountText,
  )}`;
};

const renderLaborSummary = (
  snapshot: InvoiceTemplateSnapshot,
  localized: InvoiceCopy,
  locale: InvoiceLanguage,
): string => {
  const currency = calculationCurrency(snapshot);
  const lines = snapshot.lines ?? [];
  const totalQtyText = quantitySummary(lines, locale);
  const totalAmountMinor = lineSubtotalMinorSum(lines, snapshot);
  const totalAmountText =
    totalAmountMinor !== 0n ? formatMinorUnits(currency, totalAmountMinor, locale) : undefined;
  return `<h2>${escape(localized.invoiceDetail)} · ${escape(localized.summaryQuantity)}</h2>${table(
    [
      textColumn(localized.description, 'grouping_key', 'groupingKey', 'category', 'description'),
      quantityColumn(
        `${localized.qty} / ${localized.summaryQuantity}`,
        locale,
        'hours',
        'hour_quantity',
        'hourQuantity',
        'quantity_display',
        'quantity',
      ),
      moneyColumn(
        localized.unitPrice,
        currency,
        locale,
        localized,
        'unit_price_minor',
        'unitPriceMinor',
        'rate_minor',
        'rateMinor',
        'unit_amount_minor',
      ),
      moneyColumn(
        `${localized.total} / ${localized.amount}`,
        currency,
        locale,
        localized,
        'subtotal_minor',
        'subtotalMinor',
        'amount_minor',
        'amountMinor',
      ),
    ],
    lines,
    localized,
    totalQtyText,
    totalAmountText,
  )}`;
};

const renderExpensesDetailed = (
  snapshot: InvoiceTemplateSnapshot,
  localized: InvoiceCopy,
  locale: InvoiceLanguage,
): string => {
  const currency = calculationCurrency(snapshot);
  const lines = snapshot.lines ?? [];
  const totalQtyText = quantitySummary(lines, locale);
  const totalAmountMinor = lineSubtotalMinorSum(lines, snapshot);
  const totalAmountText =
    totalAmountMinor !== 0n ? formatMinorUnits(currency, totalAmountMinor, locale) : undefined;
  return `<h2>${escape(localized.invoiceDetail)} · ${escape(localized.expensesDetailedInvoice)}</h2>${table(
    [
      {
        label: localized.description,
        render: (line) => {
          const stored = lineDisplayValue(line, 'description', 'detail');
          const desc = line.description_overridden === true ? stored :
            (hasEditedPricing(line) ? extraLineDescription(line, locale) : null) ?? (stored ? localizedLineText(line, String(stored), locale) : stored);
          const vendor = lineDisplayValue(line, 'vendor', 'merchant', 'supplier');
          if (desc && vendor && !String(desc).includes(String(vendor))) {
            return `${escape(String(desc))} <span class="sub-muted">(${escape(String(vendor))})</span>`;
          }
          return escape(String(desc || vendor || localized.noValue));
        },
      },
      quantityColumn(localized.qty, locale, 'quantity', 'quantity_display', 'qty'),
      moneyColumn(
        localized.unitPrice,
        currency,
        locale,
        localized,
        'unit_price_minor',
        'unitPriceMinor',
        'rate_minor',
        'rateMinor',
        'subtotal_minor',
      ),
      moneyColumn(
        `${localized.total} / ${localized.amount}`,
        currency,
        locale,
        localized,
        'subtotal_minor',
        'subtotalMinor',
        'amount_minor',
        'amountMinor',
      ),
    ],
    lines,
    localized,
    totalQtyText,
    totalAmountText,
  )}`;
};

const renderFixedMilestone = (
  snapshot: InvoiceTemplateSnapshot,
  localized: InvoiceCopy,
  locale: InvoiceLanguage,
): string => {
  const currency = calculationCurrency(snapshot);
  const lines = snapshot.lines ?? [];
  const totalQtyText = quantitySummary(lines, locale);
  const totalAmountMinor = lineSubtotalMinorSum(lines, snapshot);
  const totalAmountText =
    totalAmountMinor !== 0n ? formatMinorUnits(currency, totalAmountMinor, locale) : undefined;
  return `<h2>${escape(localized.invoiceDetail)} · ${escape(localized.milestone)}</h2>${table(
    [
      {
        label: `${localized.description} / ${localized.milestone}`,
        render: (line) => {
          const milestone = lineDisplayValue(line, 'milestone', 'milestone_name', 'milestoneName');
          const desc = lineDisplayValue(line, 'description', 'service', 'detail');
          if (milestone && desc && !String(desc).includes(String(milestone))) {
            return `${escape(String(desc))} <span class="sub-muted">(${escape(String(milestone))})</span>`;
          }
          return escape(String(desc || milestone || localized.noValue));
        },
      },
      quantityColumn(localized.qty, locale, 'quantity', 'quantity_display'),
      moneyColumn(
        localized.unitPrice,
        currency,
        locale,
        localized,
        'unit_price_minor',
        'unitPriceMinor',
        'subtotal_minor',
        'subtotalMinor',
      ),
      moneyColumn(
        `${localized.total} / ${localized.amount}`,
        currency,
        locale,
        localized,
        'subtotal_minor',
        'subtotalMinor',
        'amount_minor',
        'amountMinor',
      ),
    ],
    lines,
    localized,
    totalQtyText,
    totalAmountText,
  )}`;
};

const renderCreditAdjustment = (
  snapshot: InvoiceTemplateSnapshot,
  localized: InvoiceCopy,
  locale: InvoiceLanguage,
): string => {
  const currency = calculationCurrency(snapshot);
  const lines = snapshot.lines ?? [];
  const totalQtyText = quantitySummary(lines, locale);
  const totalAmountMinor = lineSubtotalMinorSum(lines, snapshot);
  const totalAmountText =
    totalAmountMinor !== 0n ? formatMinorUnits(currency, totalAmountMinor, locale) : undefined;
  return `<h2>${escape(localized.invoiceDetail)} · ${escape(localized.originalInvoice)}</h2>${table(
    [
      {
        label: `${localized.description} / ${localized.originalInvoice}`,
        render: (line) => {
          const original = lineDisplayValue(
            line,
            'original_invoice_number',
            'originalInvoiceNumber',
            'original_invoice',
            'originalInvoice',
          );
          const reason = lineDisplayValue(line, 'reason', 'adjustment_reason', 'adjustmentReason');
          const desc = lineDisplayValue(line, 'description', 'detail');
          // The stored line text already ends with the reason ("CREDIT · <reason>"): print it once.
          const reasonText = reason === undefined || reason === null ? '' : String(reason).trim();
          const descText = desc === undefined || desc === null ? '' : String(desc);
          const parts = [
            desc,
            original ? `${localized.originalInvoice}: ${original}` : undefined,
            reasonText && descText.includes(reasonText) ? undefined : reason,
          ]
            .filter(nonEmptyString)
            .map(String);
          return escape(parts.join(' · ') || localized.noValue);
        },
      },
      quantityColumn(localized.qty, locale, 'quantity', 'quantity_display'),
      moneyColumn(
        localized.unitPrice,
        currency,
        locale,
        localized,
        'adjustment_amount_minor',
        'adjustmentAmountMinor',
        'subtotal_minor',
        'subtotalMinor',
      ),
      moneyColumn(
        `${localized.total} / ${localized.amount}`,
        currency,
        locale,
        localized,
        'adjustment_amount_minor',
        'adjustmentAmountMinor',
        'amount_minor',
        'amountMinor',
        'subtotal_minor',
        'subtotalMinor',
      ),
    ],
    lines,
    localized,
    totalQtyText,
    totalAmountText,
  )}`;
};

const renderers: Readonly<
  Record<
    InvoiceTemplateId,
    (snapshot: InvoiceTemplateSnapshot, localized: InvoiceCopy, locale: InvoiceLanguage) => string
  >
> = {
  'labor-detailed': renderLaborDetailed,
  'labor-summary': renderLaborSummary,
  'expenses-detailed': renderExpensesDetailed,
  'fixed-milestone': renderFixedMilestone,
  'credit-adjustment': renderCreditAdjustment,
};

const titleFor = (id: InvoiceTemplateId, localized: InvoiceCopy): string => {
  switch (id) {
    case 'labor-detailed':
      return localized.laborDetailedInvoice;
    case 'labor-summary':
      return localized.laborSummaryInvoice;
    case 'expenses-detailed':
      return localized.expensesDetailedInvoice;
    case 'fixed-milestone':
      return localized.fixedMilestoneInvoice;
    case 'credit-adjustment':
      return localized.creditAdjustment;
  }
};

/** Print the frozen profile and hours base without deriving a percentage from rounded money. */
const hoursTaxPresentation = (
  snapshot: InvoiceTemplateSnapshot,
  localized: InvoiceCopy,
  locale: InvoiceLanguage,
): { label: string; hoursSubtotal?: bigint } => {
  const profile = snapshot.taxProfile as
    | { name?: unknown; components?: readonly { basis_points?: unknown; name?: unknown }[] }
    | undefined;
  const components = Array.isArray(profile?.components) ? profile.components : [];
  const percentages = components.flatMap((component) => {
    const bps = component.basis_points;
    if (typeof bps !== 'number' || !Number.isSafeInteger(bps)) return [];
    const percent = new Intl.NumberFormat(locale, {
      style: 'percent', maximumFractionDigits: 2,
    }).format(bps / 10_000);
    return components.length > 1 && nonEmptyString(component.name)
      ? [component.name + ' ' + percent]
      : [percent];
  });
  const label = [nonEmptyString(profile?.name) ?? localized.tax, ...percentages].join(' ');
  const lines = snapshot.lines ?? [];
  const hours = lines.filter((line) => {
    const type = line.source_type ?? line.sourceType;
    return type === 'time' || (type === 'billing_adjustment' &&
      String(line.source_id ?? line.sourceId).endsWith(':daily-minimum'));
  });
  if (!hours.length) return { label };
  const hoursSubtotal = hours.reduce((sum, line) =>
    sum + (exactMinorUnits(line.subtotal_minor ?? line.subtotalMinor) ?? 0n), 0n);
  return { label: hours.length < lines.length ? label + ' ' + localized.onHours : label, hoursSubtotal };
};

/** dd/mm/yyyy of an ISO day (the invoices' date style). */
const fxDay = (value: unknown): string | null => {
  const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/u.exec(value) : null;
  return match ? `${match[3]}/${match[2]}/${match[1]}` : null;
};

/** A decimal rate in the invoice language ("3.9902" -> "3,9902" in es/pt). */
const fxRateText = (value: unknown, locale: InvoiceLanguage): string => {
  const text = String(value ?? '');
  return locale === 'en' ? text : text.replace('.', ',');
};

/**
 * The per-invoice currency notice printed under the totals (fx-contract section 8), or '' when
 * the invoice was not converted (every other invoice stays byte-identical).
 */
export function invoiceFxNoticeText(snapshot: InvoiceTemplateSnapshot, locale: InvoiceLanguage): string {
  const fx = snapshot.fx as Readonly<Record<string, unknown>> | undefined;
  if (!fx || typeof fx !== 'object' || fx.version !== 1) return '';
  const from = currencyCode(fx.functionalCurrency);
  const to = currencyCode(fx.documentCurrency);
  if (!from || !to || typeof fx.rate !== 'string') return '';
  const rate = `1 ${from} = ${fxRateText(fx.rate, locale)} ${to}`;
  const day = fxDay(fx.rateDate);
  const proposal = (fx.proposal ?? null) as Readonly<Record<string, unknown>> | null;
  const peg = proposal?.peg as Readonly<Record<string, unknown>> | null | undefined;
  const pegRate = fxRateText(peg?.rate ?? '', locale);
  if (fx.rateSource === 'ECB_USD_PEG') {
    if (locale === 'es')
      return `Tarifas convertidas de ${from} a ${rate} (BCE${day ? ` ${day}` : ''}, derivado de la paridad USD ${pegRate}).`;
    if (locale === 'pt')
      return `Tarifas convertidas de ${from} a ${rate} (BCE${day ? ` ${day}` : ''}, derivada da paridade USD ${pegRate}).`;
    return `Rates converted from ${from} at ${rate} (ECB${day ? ` ${day}` : ''}, derived via the USD peg ${pegRate}).`;
  }
  if (fx.rateSource === 'ECB') {
    if (locale === 'es') return `Tarifas convertidas de ${from} a ${rate}, BCE${day ? ` ${day}` : ''}.`;
    if (locale === 'pt') return `Tarifas convertidas de ${from} a ${rate}, BCE${day ? ` ${day}` : ''}.`;
    return `Rates converted from ${from} at ${rate}, ECB${day ? ` ${day}` : ''}.`;
  }
  if (locale === 'es') return `Tarifas convertidas de ${from} a ${rate} (tipo acordado${day ? `, ${day}` : ''}).`;
  if (locale === 'pt') return `Tarifas convertidas de ${from} a ${rate} (taxa acordada${day ? `, ${day}` : ''}).`;
  return `Rates converted from ${from} at ${rate} (agreed rate${day ? `, ${day}` : ''}).`;
}

const renderTotals = (
  snapshot: InvoiceTemplateSnapshot,
  localized: InvoiceCopy,
  locale: InvoiceLanguage,
  interactive: boolean,
): string => {
  const calculation = snapshot.calculation;
  const currency = calculationCurrency(snapshot);
  const subtotalMinor = calculation?.subtotalMinor ?? calculation?.subtotal_minor;
  const taxMinor = calculation?.taxMinor ?? calculation?.tax_minor;
  const currentTotals = snapshot.documentTotalsVersion === 2;
  const showTax = currentTotals
    ? (exactMinorUnits(taxMinor) ?? 0n) !== 0n
    : Boolean(calculation?.taxMinor || calculation?.tax_minor);
  const tax = currentTotals && showTax
    ? hoursTaxPresentation(snapshot, localized, locale)
    : { label: localized.tax, hoursSubtotal: undefined };
  const discountMinor =
    snapshot.discountMinor ?? snapshot.discount_minor ?? snapshot.discount ?? '0';
  const subtotalBig = exactMinorUnits(subtotalMinor);
  const discountBig = exactMinorUnits(discountMinor);
  const subtotalLessDiscountMinor =
    subtotalBig !== undefined && discountBig !== undefined
      ? (subtotalBig - discountBig).toString()
      : subtotalMinor;
  const totalMinor =
    calculation?.totalMinor ?? calculation?.total_minor ?? subtotalLessDiscountMinor;
  const amount = (minor: unknown, label: string) => calculationButton(
    moneyOrDash(currency, minor, locale, localized), interactive && exactMinorUnits(minor) !== undefined ? [] : undefined, label);
  const terms = resolveTerms(snapshot);
  const fxNotice = invoiceFxNoticeText(snapshot, locale);

  // Empty optional fields are left off the client document (audit T11: no "Not provided").
  const termFields = (
    [
      ['bankSwiftNumber', localized.bankSwiftNumber, terms.bankSwiftNumber],
      ['bankAccountNumber', localized.bankAccountNumber, terms.bankAccountNumber],
      ['bankName', localized.bankName, terms.bankName],
      ['beneficiary', localized.beneficiary, terms.beneficiary],
      ['bankAchRouting', localized.bankAchRouting, terms.bankAchRouting],
      ['bankWireRouting', localized.bankWireRouting, terms.bankWireRouting],
      ['bankSwiftEur', localized.bankSwiftEur, terms.bankSwiftEur],
    ] as const
  )
    .filter(([, , value]) => nonEmptyString(value))
    .map(
      ([name, label, value]) =>
        `<div class="terms-field" data-invoice-field="${name}"><strong>${escape(label)}:</strong> ${valueOrDash(value, localized)}</div>`,
    )
    .join('');
  const notice = nonEmptyString(terms.pastDueNotice)
    ? `<div class="terms-notice" data-invoice-field="pastDueNotice">${valueOrDash(terms.pastDueNotice, localized)}</div>`
    : '';
  return `<div class="invoice-bottom-grid">
  <div class="invoice-terms-card">
    ${termFields || notice ? `<div class="terms-heading">${escape(localized.termsInstructions)}</div>` : ''}
    ${termFields}
    ${notice}
  </div>
  <div class="invoice-total">
    <div class="total-row"><span>${escape(localized.subtotal)}</span><span>${amount(subtotalMinor, localized.subtotal)}</span></div>
    <div class="total-row"><span>${escape(localized.discount)}</span><span>${amount(discountMinor, localized.discount)}</span></div>
    <div class="total-row"><span>${escape(localized.subtotalLessDiscount)}</span><span>${amount(subtotalLessDiscountMinor, localized.subtotalLessDiscount)}</span></div>
    ${tax.hoursSubtotal !== undefined ? `<div class="total-row"><span>${escape(localized.hoursSubtotal)}</span><span>${amount(tax.hoursSubtotal, localized.hoursSubtotal)}</span></div>` : ''}${showTax ? `<div class="total-row"><span>${escape(tax.label)}</span><span>${amount(taxMinor, tax.label)}</span></div>` : ''}
    <div class="total-row grand-total"><strong>${escape(localized.total)}</strong><strong>${amount(totalMinor, localized.total)}</strong></div>${fxNotice ? `
    <div class="fx-notice muted" data-invoice-fx-notice="true" style="margin-top:8px;font-size:11px;line-height:1.4">${escape(fxNotice)}</div>` : ''}
  </div>
</div>`;
};

export type RenderedInvoiceTemplate = Readonly<{
  definition: InvoiceTemplateDefinition;
  locale: InvoiceLanguage;
  title: string;
  subtitle: string;
  /** The owner-typed title line for renderers that build their own header; '' when absent. */
  titleLine: string;
  body: string;
  /** Registered family-specific line blocks, shared by screen and PDF documents. */
  lineBody: string;
  totalsBody: string;
}>;

/** How time lines are printed: one row per worker (default for new invoices) or one per entry. */
export type InvoiceLineGrouping = 'worker' | 'detailed' | 'hour_type';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/u;

const gcd = (a: bigint, b: bigint): bigint => {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y) [x, y] = [y, x % y];
  return x || 1n;
};

const lineFraction = (line: Readonly<Record<string, unknown>>): [bigint, bigint] | null => {
  const nested = nestedLineSnapshot(line);
  const num = line.quantity_numerator ?? line.quantityNumerator ?? nested.quantity_numerator;
  const den = line.quantity_denominator ?? line.quantityDenominator ?? nested.quantity_denominator;
  if (num === undefined || num === null || den === undefined || den === null) return null;
  if (!/^-?\d+$/u.test(String(num)) || !/^\d+$/u.test(String(den)) || BigInt(String(den)) === 0n)
    return null;
  return [BigInt(String(num)), BigInt(String(den))];
};

const dayRangeText = (days: readonly string[], locale: InvoiceLanguage): string => {
  const sorted = [...new Set(days)].sort();
  if (!sorted.length) return '';
  const first = extraUnitText(sorted[0]!, locale);
  const last = extraUnitText(sorted.at(-1)!, locale);
  const noun =
    locale === 'es'
      ? ['día', 'días']
      : locale === 'pt'
        ? ['dia', 'dias']
        : ['day', 'days'];
  return `${sorted.length} ${noun[sorted.length === 1 ? 0 : 1]} (${first === last ? first : `${first} – ${last}`})`;
};

/**
 * Presentation-only grouping (owner request 2026-12-02): the time lines of one worker are
 * printed as one row per worker, commercial category, billing unit and unit price, with the
 * quantities and amounts added up exactly. The stored lines (one per time entry) are not
 * changed, so totals, sources and audit stay the same. Lines whose amount was reallocated by
 * a PO cap, or a worker with a single line, are printed unchanged.
 */
export function groupInvoiceLinesByWorker(
  lines: readonly Readonly<Record<string, unknown>>[],
  locale: InvoiceLocale = 'en',
): Readonly<Record<string, unknown>>[] {
  return groupInvoiceTimeLines(lines, locale, 'worker');
}

export function groupInvoiceLinesByHourType(
  lines: readonly Readonly<Record<string, unknown>>[],
  locale: InvoiceLocale = 'en',
): Readonly<Record<string, unknown>>[] {
  return groupInvoiceTimeLines(lines, locale, 'hour_type');
}

const hoursLabels: Readonly<Record<string, string>> = {
  regular: 'Regular Hours', overtime: 'OT Hours', double_time: 'DT Hours',
  travel: 'Travel Hours', standby: 'Standby Hours',
};

function groupInvoiceTimeLines(
  lines: readonly Readonly<Record<string, unknown>>[],
  locale: InvoiceLocale,
  layout: 'worker' | 'hour_type',
): Readonly<Record<string, unknown>>[] {
  const language = normalizeInvoiceLocale(locale);
  type Group = {
    index: number;
    members: Readonly<Record<string, unknown>>[];
    label: string;
    days: string[];
    unit: string;
    unitPrice: unknown;
    kind: 'time' | 'minimum';
    hoursLabel?: string;
    /** New invoice row edit of this row: its exact printed text (no day range added). */
    editedDescription?: string;
    rowEdit?: Readonly<Record<string, unknown>>;
  };
  const groups = new Map<string, Group>();
  const names = new Map<string, string>();
  const output: Array<Readonly<Record<string, unknown>> | Group> = [];
  const typeOf = (line: Readonly<Record<string, unknown>>) =>
    String(line.source_type ?? line.sourceType ?? '');
  for (const line of lines) {
    const nested = nestedLineSnapshot(line);
    const worker = lineValue(line, 'worker_id', 'workerId');
    const price = lineValue(line, 'unit_price_minor', 'unitPriceMinor');
    const description = String(lineDisplayValue(line, 'description') ?? '');
    const capped = nested.capApplied === true || line.capApplied === true;
    const fraction = lineFraction(line);
    const subtotal = exactMinorUnits(lineValue(line, 'subtotal_minor', 'subtotalMinor'));
    const type = typeOf(line);
    const groupable =
      !capped && worker !== undefined && price !== undefined && fraction && subtotal !== undefined;
    if (type === 'time' && groupable) {
      const summary = String(nested.activity_summary ?? line.activity_summary ?? '').trim();
      // For new rows strip the entire activity before splitting; the activity may contain the delimiter.
      const stripActivity = 'customerPurchaseOrder' in nested && summary && description.endsWith(` · ${summary}`);
      const parts = (stripActivity ? description.slice(0, -summary.length - 3) : description).split(' · ');
      const day = String(lineValue(line, 'work_date', 'workDate') ?? '');
      if (parts.length > 1 && ISO_DAY.test(parts[0]!)) parts.shift();
      if (!stripActivity && summary && parts.length > 1 && parts.at(-1)!.trim() === summary) parts.pop();
      const hoursLabel = String(lineValue(line, 'hoursLabel') ?? '');
      const english = hoursLabels[hoursLabel];
      // A row edited on New invoice (owner request 2026-12-08) stays one row of its own, with
      // the description typed there.
      const marker = rowEditOf(nested, layout);
      if (layout === 'hour_type' && !marker && (!english || !description.split(' · ').includes(english))) {
        // A custom description or an older line keeps the exact wording chosen on the draft.
        output.push(line);
        continue;
      }
      const edited = typeof marker?.description === 'string' && marker.description ? marker.description : undefined;
      const standard = layout === 'hour_type'
        ? (english ? (language === 'en' ? english : HOURS_LABEL_WORDS[english]![language === 'es' ? 0 : 1]) : description)
        : parts.join(' · ');
      const label = edited ?? standard;
      if (standard && !(layout === 'worker' && marker) && !names.has(String(worker))) names.set(String(worker), parts[0]!);
      const category = String(lineValue(line, 'commercialCategory', 'category') ?? 'regular');
      const unit = billedUnit(line) ?? 'hourly';
      const key = marker
        ? JSON.stringify(['edit', layout, String(marker.id)])
        : layout === 'hour_type'
          ? JSON.stringify([hoursLabel, unit, String(price)])
          : `time|${String(worker)}|${category}|${unit}|${String(price)}|${label}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          index: output.length, members: [], label, days: [], unit, unitPrice: price, kind: 'time', hoursLabel,
          ...(edited ? { editedDescription: edited } : {}),
          ...(marker ? { rowEdit: marker } : {}),
        };
        groups.set(key, group);
        output.push(group);
      }
      group.members.push(line);
      if (ISO_DAY.test(day)) group.days.push(day);
      continue;
    }
    // Contractual daily-minimum top-ups of the same worker and rate become one row too.
    if (
      layout === 'worker' && type === 'billing_adjustment' &&
      groupable &&
      nested.minimumMinutes !== undefined &&
      nested.extraKind === undefined
    ) {
      const day = String(nested.workDate ?? '');
      const key = `minimum|${String(worker)}|${String(price)}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          index: output.length,
          members: [],
          label: description.replace(/^\d{4}-\d{2}-\d{2} · /u, ''),
          days: [],
          unit: 'hourly',
          unitPrice: price,
          kind: 'minimum',
        };
        groups.set(key, group);
        output.push(group);
      }
      group.members.push(line);
      if (ISO_DAY.test(day)) group.days.push(day);
      continue;
    }
    output.push(line);
  }
  return output.map((entry) => {
    if (!('members' in entry && 'kind' in entry && Array.isArray(entry.members))) return entry;
    const group = entry as Group;
    if (layout === 'worker' && group.members.length === 1) return group.members[0]!;
    let num = 0n;
    let den = 1n;
    let subtotal = 0n;
    for (const member of group.members) {
      const [n, d] = lineFraction(member)!;
      num = num * d + n * den;
      den *= d;
      const divisor = gcd(num, den);
      num /= divisor;
      den /= divisor;
      subtotal += exactMinorUnits(lineValue(member, 'subtotal_minor', 'subtotalMinor'))!;
    }
    const first = group.members[0]!;
    const worker = String(lineValue(first, 'worker_id', 'workerId'));
    const label =
      group.kind === 'minimum'
        ? [names.get(worker), group.label].filter(Boolean).join(' · ')
        : group.label;
    const range = dayRangeText(group.days, language);
    const sourceIds = [...new Set(group.members.map((member) => String(lineValue(member, 'source_id', 'sourceId') ?? '')))].filter(Boolean);
    const workerIds = [...new Set(group.members.map((member) => String(lineValue(member, 'worker_id', 'workerId') ?? '')))].filter(Boolean);
    return {
      source_type: typeOf(first),
      source_id: '',
      description: group.editedDescription ?? [label, range].filter(Boolean).join(' · '),
      quantity_numerator: num.toString(),
      quantity_denominator: den.toString(),
      unit_price_minor: String(group.unitPrice),
      subtotal_minor: subtotal.toString(),
      customerBillingUnit: group.kind === 'time' ? group.unit : undefined,
      ...(layout === 'worker' ? { worker_id: worker } : { hoursLabel: group.hoursLabel }),
      ...((first as InspectedLine)[inspection] ? { [inspection]: { ids: inspectionIds(group.members), editable: false } } : {}),
      groupedLineCount: group.members.length,
      /** Records and people the row adds up (New invoice row edits). */
      groupSourceIds: sourceIds,
      groupWorkerIds: workerIds,
      ...(group.rowEdit ? { rowEdit: group.rowEdit } : {}),
    };
  });
}

/** The New invoice row edit of a stored line, when it was made for this layout. */
function rowEditOf(
  snapshot: Readonly<Record<string, unknown>>,
  layout: 'worker' | 'hour_type',
): Readonly<Record<string, unknown>> | null {
  const value = snapshot.rowEdit;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const marker = value as Readonly<Record<string, unknown>>;
  return typeof marker.id === 'string' && marker.layout === layout ? marker : null;
}

/** Render the selected registry contract without recalculating source values. */
export function renderInvoiceTemplate(snapshot: InvoiceTemplateSnapshot, inspectionMode?: 'read' | 'edit'): RenderedInvoiceTemplate {
  if (inspectionMode && snapshot.lines) snapshot = { ...snapshot, lines: snapshot.lines.map(line =>
    line.id ? { ...line, [inspection]: { ids: [String(line.id)], editable: inspectionMode === 'edit' } } : line) };
  const definition = resolveInvoiceTemplate(snapshot.template);
  const locale = normalizeInvoiceLocale(snapshot.locale);
  const localized = copy[locale];
  const legalName = snapshot.legalEntity?.legalName ?? snapshot.legalEntity?.legal_name;
  const clientName = snapshot.client?.legalName ?? snapshot.client?.legal_name;
  const subtitle = [legalName, clientName]
    .map(nonEmptyString)
    .filter((value): value is string => Boolean(value))
    .join(' → ');
  const lines = snapshot.lines ?? [];
  const laborLines = lines.filter(
    (line) => line.source_type !== 'expense' && line.sourceType !== 'expense',
  );
  const expenseLines = lines.filter(
    (line) => line.source_type === 'expense' || line.sourceType === 'expense',
  );
  // Only snapshots that ask for it are grouped: older issued invoices keep their rows.
  const groupLines = snapshot.lineGrouping === 'hour_type' ? groupInvoiceLinesByHourType
    : snapshot.lineGrouping === 'worker' ? groupInvoiceLinesByWorker : null;
  const shownLabor = groupLines ? groupLines(laborLines, locale) : laborLines;
  const combined =
    (definition.id === 'labor-detailed' || definition.id === 'labor-summary') &&
    laborLines.length > 0 &&
    expenseLines.length > 0;
  const currency = calculationCurrency(snapshot);
  const combinedBody = combined
    ? `${(definition.id === 'labor-summary' ? renderLaborSummary : renderLaborDetailed)({ ...snapshot, lines: shownLabor }, localized, locale)}
       <div class="invoice-section-subtotal"><strong>${escape(localized.laborSubtotal)}</strong> ${calculationButton(escape(formatMinorUnits(currency, lineSubtotalMinorSum(laborLines, snapshot), locale)), inspectionMode ? inspectionIds(laborLines) : undefined, localized.laborSubtotal)}</div>
       ${renderExpensesDetailed({ ...snapshot, lines: expenseLines }, localized, locale)}
       <div class="invoice-section-subtotal"><strong>${escape(localized.expenseSubtotal)}</strong> ${calculationButton(escape(formatMinorUnits(currency, lineSubtotalMinorSum(expenseLines, snapshot), locale)), inspectionMode ? inspectionIds(expenseLines) : undefined, localized.expenseSubtotal)}</div>`
    : renderers[definition.id](
        groupLines && laborLines.length
          ? { ...snapshot, lines: groupLines(lines, locale) }
          : snapshot,
        localized,
        locale,
      );
  return {
    definition,
    locale,
    title: titleFor(definition.id, localized),
    subtitle,
    titleLine: renderInvoiceTitleLine(snapshot),
    body: `${renderCommon(snapshot, localized)}${combinedBody}${actualTimeNote(laborLines, locale)}${renderTotals(snapshot, localized, locale, Boolean(inspectionMode))}`,
    lineBody: `${combinedBody}${actualTimeNote(laborLines, locale)}`,
    totalsBody: renderTotals(snapshot, localized, locale, Boolean(inspectionMode)),
  };
}

type LegacyInvoiceHtmlSnapshot = Readonly<{
  number: string;
  legalEntity: string;
  client: string;
  total: Readonly<{ currency: string; minorUnits: string }>;
  locale?: InvoiceLocale | string;
}>;

const invoiceStandaloneCss = `
body{font:13px Arial,sans-serif;color:#1e293b;margin:28px}
h1{border-bottom:2px solid #0f2d3d;padding-bottom:12px;color:#0f2d3d}
.invoice-parties{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;padding:16px 0}
.invoice-party{display:grid;gap:5px;font-size:12px}
.invoice-party-label{color:#64748b;font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase}
.invoice-meta{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;padding:12px 0;border-block:1px solid #d9e1e7}
.invoice-field{display:grid;gap:3px}
.invoice-field .label{color:#64748b;font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.invoice-field .value{margin:0;font-size:12px}
.invoice-lines{width:100%;max-width:100%;table-layout:fixed;border-collapse:collapse;margin-top:20px}
.invoice-lines th{background:#dbebf7;color:#0d3b66;text-align:left;padding:8px 10px;font-size:11px;font-weight:700;letter-spacing:.04em;border-top:1px solid #b8d5ec;border-bottom:1px solid #b8d5ec}
.invoice-lines td{border-bottom:1px solid #e2e8f0;padding:8px 10px;vertical-align:top;font-size:12px}
.invoice-lines th.amount,.invoice-lines td.amount{text-align:right;white-space:nowrap}
.qty-total-cell{white-space:normal!important;overflow-wrap:anywhere}
.qty-total-cell,.total-amount-cell{border:1.5px solid #0d3b66!important;background:#fff;font-weight:700;text-align:right}
.invoice-bottom-grid{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:24px;margin-top:24px;align-items:start}
.invoice-terms-card{font-size:11.5px;color:#1e293b;line-height:1.5}
.terms-heading{font-size:13px;font-weight:700;color:#0f2d3d;text-decoration:underline;margin-bottom:8px}
.terms-field{margin:2px 0}
.terms-notice{margin-top:10px;font-style:italic;color:#64748b;font-size:11px}
.invoice-total{border-top:2px solid #cbd5e1;padding-top:8px}
.total-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;padding:3px 0;font-size:12px}
.total-row span:last-child,.total-row strong:last-child{text-align:right}
.muted{color:#64748b}
.sub-muted{color:#64748b;font-size:11px}
`;

/**
 * Standalone HTML renderer retained for callers that do not use @ja/reporting.
 * The same registry contract is used as the PDF renderer. The legacy overload
 * is intentionally kept for pre-registry preview callers; it does not invent
 * subtotal or tax values when the old shape did not provide them.
 */
export function invoiceHtml(snapshot: InvoiceTemplateSnapshot & { number: string }): string;
export function invoiceHtml(snapshot: LegacyInvoiceHtmlSnapshot): string;
export function invoiceHtml(
  snapshot: (InvoiceTemplateSnapshot & { number: string }) | LegacyInvoiceHtmlSnapshot,
): string {
  let normalized: InvoiceTemplateSnapshot & { number: string };
  if (typeof snapshot.legalEntity === 'string') {
    const legacy = snapshot as LegacyInvoiceHtmlSnapshot;
    normalized = {
      number: legacy.number,
      locale: legacy.locale,
      legalEntity: { legalName: legacy.legalEntity },
      client: { legalName: legacy.client },
      calculation: {
        currency: legacy.total.currency,
        totalMinor: legacy.total.minorUnits,
      },
    };
  } else {
    normalized = snapshot as InvoiceTemplateSnapshot & { number: string };
  }
  const rendered = renderInvoiceTemplate(normalized);
  const number =
    nonEmptyString(normalized.number ?? normalized.invoiceNumber) ?? rendered.definition.id;
  return `<!doctype html><html lang="${invoiceLocaleTag(rendered.locale)}"><head><meta charset="utf-8"><meta name="invoice-template-id" content="${escape(rendered.definition.id)}"><meta name="invoice-template-version" content="${escape(rendered.definition.versionId)}"><style>${invoiceStandaloneCss}</style></head><body><h1>${escape(rendered.title)} ${escape(number)}</h1><p class="muted">${escape(rendered.subtitle)}</p>${rendered.body}</body></html>`;
}
