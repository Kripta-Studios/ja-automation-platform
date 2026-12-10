import type { ExpenseDecisionFacts } from '@ja/domain';
import { projectExtrasValues } from './assignment-extras-form';
/**
 * One-screen invoice creation ("pick project + period, see the amount, create").
 *
 * Every amount shown here comes from the canonical draft engine: the preview runs the very
 * same `createInvoiceDraftCore` path inside a rolled-back savepoint
 * (`PortalRepository.invoiceDraftDryRun`). This module only chooses sensible defaults
 * (billing stream, record selection) and groups the engine's lines for display. It never
 * recomputes money.
 */
import {
  AccessDeniedError,
  AssignmentExpensePolicyRepository,
  AssignmentExtrasResolver,
  assignmentExtrasCheck,
  repeatableInvoiceLines,
  assignmentExtrasVersions,
  extraItemKey,
  ConflictError,
  ExpenseInvoiceSettingsRepository,
  ValidationError,
  assertLiveSession,
  setInvoiceDraftPresentation,
  billedHoursKey,
  clientExtraCharges,
  currentCurrencyConversion,
  expenseArrangementStart,
  extrasSeparateStreams,
  isExtrasOn,
  projectExpenseArrangement,
  projectExtrasPlacement,
  type ExpenseInvoiceMode,
  type ExtrasOn,
  type ExtrasPlacement,
  type ExpenseStreamsState,
  type InvoiceCompositionSource,
  type InvoiceCompositionSourceRef,
  type InvoiceOverrideInput,
  type ReadinessReason,
  describeLineEdits,
  hourTypeEditKey,
  invoiceLineEditKeys,
  fxKeyLine,
  invoiceLineFx,
  invoiceSnapshotFx,
  invoiceFxIssueBlockers,
  type InvoiceFxInput,
  type InvoiceSnapshotFx,
  lineRowEdit,
  pinLineEdits,
  resolveLineEdits,
  type InvoiceLineRowEdit,
} from '@ja/database';
import { groupInvoiceLinesByHourType, groupInvoiceLinesByWorker } from '@ja/reporting';
import type { InvoiceLineEdit, InvoiceLineEditable } from '../portal/invoice-line-edits';
import { periodForCadence, type BillingCadence } from '@ja/billing-engine';
import type { openPortalRepository } from './portal-repository';
import { personDisplayName } from '../portal/display-name';
import { InvoiceLineLabels, NOT_BILLED_TIME_ENTRY_SQL, nextInvoicePeriod } from '@ja/database';
import { clientBillingIssues } from '../portal/client-billing-issues';
import { closedUnbilledRecords, projectCurrencyStart, projectCurrencyStartSql } from './project-currency-start';

import { combinedInvoiceProfit, quickInvoiceProfit, type QuickInvoiceProfit } from './invoice-profit';
import { createHash } from 'node:crypto';
import { currentExpenseSql, currentInvoiceExpenseIds, currentInvoiceExpenseSql, canonicalJson, resolveRepeatCharges, recordAuditEvent, type RepeatCharge } from '@ja/database';
type Context = ReturnType<typeof openPortalRepository>;
type Row = Record<string, unknown>;

export type QuickInvoiceStream = {
  id: string;
  streamType: string;
  cadence: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  anchorDate: string | null;
  monthlyCutoffDay: number | null;
  includeExpenses: boolean;
  currency: string;
  taxProfileName: string | null;
  /** The stream's line grouping setting (detail, summary, by_worker, by_day, by_category). */
  groupingMode: string | null;
  /** The period the next invoice of this stream covers (owner request 2026-11-25). */
  nextStart?: string | null;
  nextEnd?: string | null;
};

export type QuickInvoiceProject = {
  id: string;
  number: string;
  name: string;
  status: string;
  client: string;
  currency: string;
  streams: QuickInvoiceStream[];
  /** Approved hours no live invoice holds yet (all dates), for sorting and the list hint. */
  unbilledMinutes: number;
  unbilledFrom: string | null;
  /** Last day covered by a live (not void/superseded) invoice. */
  lastInvoicedThrough: string | null;
  /** Oldest / newest logged work (approved or still pending) that no live invoice holds. */
  openFrom: string | null;
  openThrough: string | null;
  /** Oldest SENT (submitted/approved) work no live invoice holds: late entries to include. */
  sentFrom?: string | null;
  /**
   * Oldest worked day whose per diem / allowance no live invoice holds yet (extras added after
   * the hours were invoiced): "Since last invoice" starts there too.
   */
  extrasFrom?: string | null;
};

export type QuickInvoiceWarning = {
  code: string;
  /** blocker: cannot create; excluded: records left out of this invoice; issue: blocks issuing later; info */
  severity: 'blocker' | 'excluded' | 'issue' | 'info';
  count: number;
  minutes: number;
  fix: 'time' | 'approvals' | 'finance_approvals' | 'expenses' | 'expense_classification' | 'rates' | 'overtime' | 'finance' | 'issuer_authority' | 'numbering' | 'issuer_settings' | 'project_po' | 'billing_setup' | 'invoice' | 'signoff' | null;
  /** Server explanation when no plain-language text exists for the code. */
  message?: string;
  /** currency_closed_days: the first day of the project currency and the currency before it. */
  params?: { day: string; currency: string; projectCurrency: string };
};

export type QuickInvoiceGroup = {
  kind: 'labor' | 'expense' | 'fee';
  label: string;
  detail: string;
  minutes: number;
  unitPriceMinor: string | null;
  amountMinor: string;
  count: number;
  /** Labor lines: who and which commercial category (target of "this invoice only" changes). */
  workerId?: string;
  category?: string;
  unit?: string;
  /** Hours worked behind the line (differs from `minutes` when billed hours are overridden). */
  workedMinutes?: number;
  overrideRate?: boolean;
  overrideHours?: boolean;
  /** Assignment extras line (kind 'fee'): per diem or safety allowance, in days or months. */
  extraKind?: 'per_diem' | 'allowance';
  /** The named item of the line (R1): its kind ('per_diem', 'safety', 'hotel', ...) and own name. */
  extraItemKind?: string;
  extraItemName?: string | null;
  extraBasis?: 'day' | 'month';
  units?: number;
  /** The days (YYYY-MM-DD) or months (YYYY-MM) the extras line charges, for "Days on this invoice". */
  unitList?: string[];
  /**
   * Extras of days the project already invoiced (the extras were added later, finance review
   * 2026-11-29): listed as "Extras not billed yet".
   */
  notBilledYet?: boolean;
} & Partial<InvoiceLineEditable>;

/** One printed row of the "one line per hour type" layout, editable on New invoice. */
export type QuickInvoiceHourTypeRow = {
  label: string;
  hoursLabel?: string;
  quantity: number;
  unit: string;
  rate: string;
  amount: string;
} & InvoiceLineEditable;

/**
 * Per person: which parts this invoice can bill, and which the user left out (owner request
 * 2026-11-25). The screen shows one checkbox per available part.
 */
export type QuickInvoicePersonComponents = {
  workerId: string;
  name: string;
  hours: { available: boolean; included: boolean };
  overtime: { available: boolean; included: boolean };
  perDiem: { available: boolean; included: boolean };
  allowance: { available: boolean; included: boolean };
  expenses: { available: boolean; included: boolean };
};

/** Normalized "this invoice only" changes, echoed so the screen sends them back unchanged. */
export type QuickInvoiceOverrides = {
  people: Array<{ workerId: string; category: string | null; rateMinor: string | null; billedMinutes: number | null }>;
  tax: { mode: 'profile'; taxProfileId: string } | { mode: 'exempt' } | null;
  purchaseNo: string | null;
  /** Days of a named extras item added or removed on this invoice (R3); absent when none. */
  extras?: Array<{
    workerId: string;
    /** Named item kind (R1): 'per_diem', 'safety', 'hotel', ... or 'other' with `itemName`. */
    itemKind: string;
    itemName?: string;
    addDays: string[];
    removeDays: string[];
    /** Nights (units) of an item counted by quantity, e.g. the hotel; absent when none. */
    addNights?: number;
    removeNights?: number;
    reason: string;
  }>;
  /** Rows edited on this screen (see invoice-line-edits.ts); absent when none. */
  lines?: InvoiceLineEdit[];
};

export type QuickInvoicePreview = {
  state: 'ready' | 'blocked' | 'empty' | 'existing';
  projectId: string;
  stream: QuickInvoiceStream | null;
  alternatives: QuickInvoiceStream[];
  periodStart: string;
  periodEnd: string;
  mode: 'period' | 'selection';
  currency: string;
  hourTypeRows?: QuickInvoiceHourTypeRow[];
  defaultLineGrouping?: 'worker' | 'detailed' | 'hour_type';
  groups: QuickInvoiceGroup[];
  subtotalMinor: string;
  taxMinor: string;
  totalMinor: string;
  taxProfileName: string | null;
  taxes: Array<{ name: string; basisPoints: number }>;
  purchaseNo: string | null;
  dueDate: string | null;
  paymentTermsDays: number | null;
  provisionalNumber: string | null;
  sourceCount: number;
  warnings: QuickInvoiceWarning[];
  existingInvoice: { id: string; state: string; number: string | null } | null;
  /** Dates with approved, not yet invoiced hours near the chosen period (when nothing is billable). */
  suggestedPeriod: { start: string; end: string } | null;
  /** Logged work before these dates that no invoice holds yet (late entries in an invoiced period). */
  lateWork: { minutes: number; from: string; to: string } | null;
  issuerLegalEntityId: string | null;
  /** Unissued drafts of this project overlapping the period (records may already sit there). */
  openDrafts: Array<{ id: string; state: string; periodStart: string; periodEnd: string; totalMinor: string }>;
  /**
   * Everything the workers logged is selected by default. When some of it still needs an
   * approval, the engine is run a second time inside a rolled-back savepoint that simulates
   * "Approve & include": these are its exact totals. `totalMinor` above stays the amount
   * that would be created right now (the create/issue guard).
   */
  projected: QuickInvoiceProjection | null;
  /** Grouped checklist: at most one item per (fix × person), in a fixed order. */
  attention: QuickInvoiceAttention[];
  /** Expenses of an expense-carrying stream (first 50), for the treatment toggle. */
  expenseRows: QuickInvoiceExpenseRow[];
  expenseRowsTotal: number;
  /**
   * For the Hours / Expenses switch: records of these dates that no live invoice holds yet and
   * that the workers sent (submitted or approved). Counts only; drafts stay with the worker.
   */
  streamCounts?: { time: number; expense: number };
  client: QuickInvoiceClient | null;
  capabilities: { canApprove: boolean; canCorrectHours: boolean; role: string };
  /** Invoice-only changes in force for this preview (none: null). */
  overrides: QuickInvoiceOverrides | null;
  /** Per-person parts of this invoice (hours, overtime, per diem, allowance, expenses). */
  hourRecords?: (Pick<InvoiceCompositionSource, 'id' | 'workerId' | 'workerName' | 'date' | 'minutes' | 'category' | 'summary' | 'approvalState' | 'financeAccepted' | 'billabilityState' | 'billingState' | 'invoicedOutside' | 'containingInvoice'> & { repeatLines: { invoiceId: string; revision: number; lineId: string; description: string; amountMinor: string }[] })[];
  rateSources?: { workerId:string; name:string; date:string; category?:string }[];
  components?: QuickInvoicePersonComponents[];
  /** People whose hours / expenses, and rows (their records), left out (echoed). */
  leaveOut?: { hours: string[]; expenses: string[]; sources?: string[] } | null;
  /** Tax profiles the invoice may use (issuer + currency of the stream). */
  taxOptions: Array<{ id: string; name: string; basisPoints: number }>;
  /** The stream's own tax profile (null: none). */
  streamTaxProfileId: string | null;
  /**
   * People on this invoice have different assignment POs: one invoice per PO, created and
   * issued together (owner decision 2026-11-17). Each part is an exact engine dry run.
   */
  split: QuickInvoiceSplit | null;
  /** Expenses on this invoice or on a separate one (owner request 2026-11-26). */
  expenseChoice?: QuickInvoiceExpenseChoice | null;
  /** "Separate": the expense invoice created together with this one (exact engine dry run). */
  companion?: QuickInvoiceCompanion | null;
  /**
   * Per-invoice currency (fx-api.md): the applied rate and each line before / after
   * conversion; null or absent = the invoice is in the project currency.
   */
  fx?: QuickInvoiceFx | null;
  /** R4 "Profit on this invoice" (owner / finance only; absent otherwise). */
  profit?: QuickInvoiceProfit;
  combinedProfit?: ReturnType<typeof combinedInvoiceProfit>;
  /**
   * With a separate expense invoice and per diem / allowances on the project: which of the two
   * invoices carries them (owner answer 14), for "Put them on the hours invoice" and back.
   */
  extrasChoice?: QuickInvoiceExtrasChoice | null;
};

export type QuickInvoiceFx = {
  functionalCurrency: string;
  documentCurrency: string;
  rate: string;
  rateSource: InvoiceSnapshotFx['rateSource'];
  rateDate: string | null;
  stale: boolean;
  staleAcknowledged: boolean;
  proposal: InvoiceSnapshotFx['proposal'];
  functionalSubtotalMinor: string;
  functionalTaxMinor: string;
  functionalTotalMinor: string;
  lines: Array<{
    sourceType: string;
    sourceId: string | null;
    description: string;
    method: string;
    fromUnitMinor: string;
    toUnitMinor: string;
    fromSubtotalMinor: string;
    toSubtotalMinor: string;
    /** The line's quantity, so a new rate is previewed like the server prices it (unit × qty). */
    quantityNumerator: number;
    quantityDenominator: number;
    typedUnitMinor: string | null;
  }>;
  bank: { ok: boolean; source: 'own' | 'issuer_group' | 'standard' | 'missing' };
  blockers: string[];
};

export type QuickInvoiceExtrasChoice = {
  /** Where they go in this preview. */
  placement: ExtrasPlacement;
  /** The project's own setting (default: the expenses invoice). */
  projectPlacement: ExtrasPlacement;
  /** What this preview was asked for ('setting' = the project's setting). */
  on: ExtrasOn;
};

export type QuickInvoiceExpenseChoice = {
  /** What this preview does: expenses on their own invoice. */
  separate: boolean;
  /** The setting in force for the project, and where it comes from. */
  setting: ExpenseInvoiceMode;
  source: 'project' | 'client' | 'default';
  streams: ExpenseStreamsState;
  /** Sent expenses of these dates no live invoice holds yet. */
  openCount: number;
  hasProjectExpenses: boolean;
  /** Creating saves this choice as the project's setting, from this day on. */
  changesSetting: boolean;
  changeFrom: string | null;
  /** The other choice cannot apply to these dates (it can start on this day): null = it can. */
  blockedFrom: string | null;
  /** Neither invoice can carry the expenses of these dates (labor-only stream, not changeable). */
  stayOpen: boolean;
};

export type QuickInvoiceCompanion = {
  profit?: QuickInvoiceProfit;
  state: QuickInvoicePreview['state'];
  /** null while the expense stream would only be created together with the invoices. */
  billingRuleId: string | null;
  periodStart: string;
  periodEnd: string;
  currency: string;
  subtotalMinor: string;
  taxMinor: string;
  totalMinor: string;
  sourceCount: number;
  groups: QuickInvoiceGroup[];
  warnings: QuickInvoiceWarning[];
  provisionalNumber: string | null;
  existingInvoice: QuickInvoicePreview['existingInvoice'];
};

export type QuickInvoiceSplitPart = {
  /** Assignment PO of the people in this part; null: the project/stream PO applies. */
  poKey: string | null;
  /** PO printed on the invoice (assignment PO, else the project/stream fallback). */
  purchaseNo: string | null;
  people: Array<{ workerId: string; name: string; minutes: number }>;
  sourceCount: number;
  subtotalMinor: string;
  taxMinor: string;
  totalMinor: string;
};

export type QuickInvoiceSplit = {
  parts: QuickInvoiceSplitPart[];
  /** Sum of the parts (each part is taxed on its own). */
  totalMinor: string;
  /** Guard echoed by create/issue: the parts the user saw (PO and amount). */
  signature: string;
};

export type QuickInvoiceProjection = {
  state: 'ready' | 'blocked' | 'empty' | 'existing';
  hourTypeRows?: QuickInvoiceHourTypeRow[];
  defaultLineGrouping?: 'worker' | 'detailed' | 'hour_type';
  groups: QuickInvoiceGroup[];
  subtotalMinor: string;
  taxMinor: string;
  totalMinor: string;
  /** Exact difference the pending approvals add (projected total − total now). */
  includedPendingMinor: string;
  pendingCount: number;
  pendingMinutes: number;
};

export type QuickInvoiceAttentionPerson = {
  workerId: string;
  name: string;
  minutes: number;
  count: number;
  /** Exact amount these records add once approved (projection lines). */
  projectedMinor?: string;
  states?: { draft: number; submitted: number; returned: number; financePending: number };
  returnedReason?: string | null;
  futureCount?: number;
  /** Oldest affected date: a saved rate/cost starts here so it covers the invoice. */
  fromDate?: string;
  /** Approve item: how many of the records are expenses, and how many still need a client decision. */
  expenseCount?: number;
  unclassifiedExpenseCount?: number;
  suggestedRateMinor?: string | null;
  sources?: InvoiceCompositionSourceRef[];
};

export type QuickInvoiceExpenseRow = {
  repeatCharge?: {invoiceId: string; revision: number; lineId: string; amountMinor: string};
  ref: InvoiceCompositionSourceRef;
  label: string;
  /** Canonical category code (shown through the localized category label). */
  category: string;
  date: string;
  workerName: string;
  amountMinor: string;
  currency: string;
  approvalState: string;
  classificationState: string;
  clientTreatment: string;
  decisions?: ExpenseDecisionFacts;
  billingTreatment: string;
  markupBps: number;
  /** Treatment cannot change: the expense sits on an unissued draft or live invoice. */
  locked: boolean;
  containingInvoice?: Pick<NonNullable<InvoiceCompositionSource['containingInvoice']>, 'id' | 'number' | 'state'> | null;
  policyAvailable: boolean;
  /** Recorded in another currency than the invoice: an exact conversion is entered with the choice. */
  foreign: boolean;
  /** Foreign expense: the confirmed conversion (Money → Currency conversions), prefilled. */
  conversion?: { rate: string; amountMinor: string; rateSource: string } | null;
  /** Left out of this invoice by the user (stays unclassified, no longer blocks). */
  excluded: boolean;
  outsidePeriod: boolean;
  selected: boolean;
  /**
   * Recovered from the supplier (owner decision 2026-11-29): shown locked with
   * "Recharged to supplier (<invoice number>)", never added to the client invoice.
   */
  rechargedToSupplier?: { invoiceNumber: string | null; deducted: boolean } | null;
};

export type QuickInvoiceClient = {
  id: string;
  version: number;
  name: string;
  legalName: string;
  billingAddress: string | null;
  billingEmail: string | null;
  taxId: string | null;
};

export type QuickInvoiceAttention = {
  kind:
    | 'approve'
    | 'unsent'
    | 'clientRate'
    | 'workerCost'
    | 'expenseTreatment'
    | 'expenseSetup'
    | 'clientDetails'
    | 'billingSetup'
    | 'issuerBank'
    | 'issuerAuthority'
    | 'purchaseOrder'
    | 'other';
  /** Engine code for 'other' items (shown with plain text + an Advanced link). */
  code?: string;
  /** D6: an 'unsent' item for Finance listing records waiting for owner/PM approval. */
  reviewWaiting?: boolean;
  blocks: 'create' | 'issue' | 'none';
  people?: QuickInvoiceAttentionPerson[];
  expenseIds?: string[];
  totalCount: number;
  minutes?: number;
  fix?: QuickInvoiceWarning['fix'];
  message?: string;
  params?: QuickInvoiceWarning['params'];
  billingSetup?: {
    legalEntities: IssuerChoice[];
    taxProfiles: Array<{ id: string; name: string; legalEntityId: string | null; basisPoints: number }>;
  };
  issuer?: {
    legalEntityId: string;
    currency: string;
    version: number;
    bankName: string;
    bankAccountNumber: string;
  };
  /** issuerAuthority: the issuing companies that can issue in the project currency. */
  issuerAuthority?: { legalEntities: IssuerChoice[]; current: string | null };
  project?: { id: string; version: number; poNumber: string | null };
  /** expenseSetup: expenses no billing stream carries yet (one-step inline setup). */
  expenseSetup?: ExpenseStreamGap;
  /** workerCost: which of the person's internal settings are missing. */
  payMissing?: boolean;
  costMissing?: boolean;
};

export type ExpenseStreamGap = {
  /** Submitted/approved expenses no invoice holds that only a separate expense stream could bill. */
  count: number;
  totals: Array<{ currency: string; amountMinor: string }>;
  /** Start of the new expense stream: the earliest such expense (never inside expense invoices). */
  effectiveFrom: string;
  laborRuleId: string;
};

export type IssuerChoice = { id: string; code: string; name: string; canIssue: boolean };

/**
 * Issuing companies for a currency, the default first: those with a complete company record
 * (canonical revision) for that currency can issue; the default is the one most projects in
 * that currency already invoice from.
 */
export function issuerChoices(context: Context, currency: string): IssuerChoice[] {
  const entities = (context.repository.listLegalEntities(context.principal) as unknown as Row[]).filter(
    (entity) => String(entity.currency) === currency && String(entity.status ?? 'active') === 'active',
  );
  const issuing = new Set(
    (
      context.sqlite
        .prepare(
          `SELECT DISTINCT b.legacy_legal_entity_id id FROM legal_entity_revision_bridge b
             JOIN legal_entity_revision r ON r.revision_id=b.canonical_revision_id
            WHERE r.base_currency=? AND r.effective_to IS NULL`,
        )
        .all(currency) as Array<{ id: string }>
    ).map((row) => row.id),
  );
  const uses = new Map(
    (
      context.sqlite
        .prepare(
          `SELECT legal_entity_id id,COUNT(DISTINCT project_id) n FROM billing_rule WHERE currency=? AND enabled=1 GROUP BY legal_entity_id`,
        )
        .all(currency) as Array<{ id: string; n: number }>
    ).map((row) => [row.id, Number(row.n)]),
  );
  return entities
    .map((entity) => ({
      id: String(entity.id),
      code: String(entity.code),
      name: String(entity.legal_name),
      canIssue: issuing.has(String(entity.id)),
    }))
    .sort(
      (a, b) =>
        Number(b.canIssue) - Number(a.canIssue) ||
        (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) ||
        a.code.localeCompare(b.code),
    );
}

function authorize(context: Context): void {
  assertLiveSession(context.sqlite, context.principal, AccessDeniedError);
  if (!['owner_admin', 'finance_admin'].includes(context.principal.role))
    throw new AccessDeniedError('Active Finance or Owner role required');
}

function streamDto(row: Row): QuickInvoiceStream {
  return {
    id: String(row.id),
    streamType: String(row.stream_type),
    cadence: String(row.cadence_type),
    effectiveFrom: String(row.effective_from),
    effectiveTo: row.effective_to ? String(row.effective_to) : null,
    anchorDate: row.anchor_date ? String(row.anchor_date) : null,
    monthlyCutoffDay:
      row.monthly_cutoff_day === null || row.monthly_cutoff_day === undefined
        ? null
        : Number(row.monthly_cutoff_day),
    includeExpenses: Number(row.include_expenses) === 1,
    currency: String(row.currency),
    taxProfileName: row.tax_profile_name ? String(row.tax_profile_name) : null,
    groupingMode: row.grouping_mode ? String(row.grouping_mode) : null,
  };
}

/**
 * Projects whose owner changed the currency after invoicing: project id -> current currency.
 * Their streams in the old currency only keep what they already invoiced (project-currency-start.ts).
 */
function changedCurrencyProjects(context: Context, projectId?: string): Map<string, string> {
  const rows = context.sqlite
    .prepare(
      `SELECT p.id,p.currency FROM project p WHERE ${projectId ? 'p.id=? AND ' : ''}${projectCurrencyStartSql('p.id')} IS NOT NULL`,
    )
    .all(...(projectId ? [projectId] : [])) as Array<{ id: string; currency: string }>;
  return new Map(rows.map((row) => [row.id, row.currency]));
}

/** A stream left in the old currency by an owner currency change: it makes no new invoice. */
function closedStream(changed: Map<string, string>, row: Row): boolean {
  const current = changed.get(String(row.project_id));
  return current !== undefined && String(row.currency) !== current;
}

function enabledStreams(context: Context, projectId?: string): QuickInvoiceStream[] {
  const changed = changedCurrencyProjects(context, projectId);
  return context.repository
    .listBillingRules(context.principal)
    .filter(
      (row) =>
        Number(row.enabled) === 1 &&
        ['labor', 'expense', 'milestone'].includes(String(row.stream_type)) &&
        (!projectId || String(row.project_id) === projectId) &&
        !closedStream(changed, row),
    )
    .map((row) => ({ ...streamDto(row), projectId: String(row.project_id) }))
    .map(({ projectId: _projectId, ...stream }) => stream);
}

/**
 * Per project: the oldest approved worked day whose per diem or allowance is on no live invoice
 * (only projects with assignment extras). The engine bills each unit once.
 */
function unbilledExtrasFrom(context: Context): Map<string, string> {
  const result = new Map<string, string>();
  const projectIds = (
    context.sqlite
      .prepare(
        `SELECT DISTINCT pm.project_id projectId FROM assignment_extra extra
           JOIN project_member pm ON pm.id=extra.project_member_id`,
      )
      .all() as Array<{ projectId: string }>
  ).map((row) => row.projectId);
  const days = context.sqlite.prepare(
    `SELECT DISTINCT worker_id workerId,work_date date FROM time_entry
      WHERE project_id=? AND approval_state IN ('approved','locked') AND minutes>0
        AND billability_state IN ('pending','billable') AND NOT ${NOT_BILLED_TIME_ENTRY_SQL}
        AND work_date>=COALESCE(${projectCurrencyStartSql('time_entry.project_id')},'')`,
  );
  for (const projectId of projectIds) {
    try {
      const workedDays = days.all(projectId) as Array<{ workerId: string; date: string }>;
      if (!workedDays.length) continue;
      const first = clientExtraCharges(context.sqlite, { projectId, invoiceId: '', workedDays })
        .map((charge) => charge.units[0]!)
        .map((unit) => (unit.length === 7 ? `${unit}-01` : unit))
        .sort()[0];
      if (first) result.set(projectId, first);
    } catch {
      // A hint only: the preview itself prices the extras.
    }
  }
  return result;
}

export function quickInvoiceAssignmentTerms(context: Context, projectId: string) {
  authorize(context);
  const project = context.repository.listFinanceProjects(context.principal).find((row) => row.id === projectId);
  if (!project) throw new ValidationError('Project not found');
  const currency = String(project.currency);
  const values = projectExtrasValues(context, projectId, currency);
  const people = context.sqlite.prepare(
    `SELECT m.id,u.name,m.user_id workerId,m.starts_on startsOn,m.ends_on endsOn,m.bill_to_client billable
       FROM project_member m JOIN user u ON u.id=m.user_id WHERE m.project_id=? AND m.status='active' ORDER BY u.name,m.starts_on,m.id`,
  ).all(projectId) as { id:string; name:string; workerId:string; startsOn:string; endsOn:string|null; billable:number }[];
  return { projectName: String(project.name), projectNumber: String(project.project_number), currency, people: people.map((row) => ({...row, values: values[row.id] ?? null})) };
}
export type InvoiceAssignmentTerms = ReturnType<typeof quickInvoiceAssignmentTerms>;

export function quickInvoiceProjectExtras(context: Context, projectId: string) {
  authorize(context);
  const project = context.repository.listFinanceProjects(context.principal)
    .find((row) => row.id === projectId);
  if (!project) throw new ValidationError('Project not found');
  const members = context.sqlite.prepare(
    `SELECT m.id,m.user_id workerId,m.bill_to_client billable,u.name
       FROM project_member m JOIN user u ON u.id=m.user_id WHERE m.project_id=?
       ORDER BY u.name,m.starts_on,m.id`,
  ).all(projectId) as { id: string; workerId: string; billable: number; name: string }[];
  const repeatByInvoice = new Map<string, ReturnType<typeof repeatableInvoiceLines>>();
  return members.map((member) => {
    const check = assignmentExtrasCheck(context.sqlite, member.id, true);
    const terms = new Map<string, { key: string; kind: string; name: string | null; counted: string }>();
    for (const version of assignmentExtrasVersions(context.sqlite, member.id))
      for (const item of version.items) {
        const key = extraItemKey(item);
        if (!terms.has(key + ':' + item.counted)) terms.set(key + ':' + item.counted, {
          key, kind: item.kind, name: item.name, counted: item.counted,
        });
      }
    type Unit = { key: string; kind: string; name: string | null; counted: string; unit: string; clientMinor: string | null;
      status: string; invoice: string | null; invoiceId: string | null; lineId: string | null; invoiceState: string | null; repeat: { revision:number; amountMinor:string } | null };
    const units = new Map<string, Unit>();
    for (const day of check.days) {
      for (const term of terms.values()) {
        if (term.counted === 'quantity') continue;
        const unit = term.counted === 'month' ? day.date.slice(0,7) : day.date;
        const id = term.key + ':' + unit;
        const match = day.items.find(item => item.key === term.key && item.counted === term.counted);
        if (!match && units.has(id)) continue;
        units.set(id, {...term, unit, clientMinor: match?.clientMinor ?? null, status: day.status,
          invoice: match?.invoiced ?? null, invoiceId: null, lineId: null, invoiceState: null, repeat:null});
      }
    }
    for (const held of check.heldUnits ?? []) {
      const id = held.key + ':' + held.unit;
      let candidates = repeatByInvoice.get(held.invoiceId);
      if (!candidates) {
        candidates = repeatableInvoiceLines(context.sqlite,projectId,held.invoiceId);
        repeatByInvoice.set(held.invoiceId,candidates);
      }
      const line = candidates.find(row => row.lineId === held.lineId);
      const amountMinor = line?.unitAmounts[held.unit];
      units.set(id, {...held, clientMinor: amountMinor ?? held.clientMinor ?? units.get(id)?.clientMinor ?? null,
        status:'approved',repeat:line && amountMinor ? { revision:line.revision, amountMinor } : null});
    }
    return {
      id: member.id, workerId: member.workerId, name: member.name, billable: Boolean(member.billable),
      from: check.startsOn, to: check.endsOn, currency: String(project.currency),
      terms: [...terms.values()], units: [...units.values()].sort((a,b) => a.unit.localeCompare(b.unit) || a.key.localeCompare(b.key)),
      days: check.days.map((day) => ({
        date: day.date, status: day.status, items: day.items.map((item) => ({
          key: item.key, counted: item.counted, clientMinor: item.clientMinor, invoiced: item.invoiced,
        })),
      })),
      nights: (check.nights ?? []).map((item) => ({
        date: item.date, id: item.expenseId, key: item.key, quantity: item.nights,
        unitMinor: item.clientUnitMinor, invoiced: item.invoiced,
      })),
    };
  });
}
export type InvoiceProjectExtras = ReturnType<typeof quickInvoiceProjectExtras>;

export function quickInvoiceProjects(context: Context): QuickInvoiceProject[] {
  authorize(context);
  const projects = context.repository.listFinanceProjects(context.principal);
  const changed = changedCurrencyProjects(context);
  const rules = context.repository
    .listBillingRules(context.principal)
    .filter((row) => Number(row.enabled) === 1 && !closedStream(changed, row));
  const clients = new Map(
    (
      context.sqlite.prepare('SELECT id,display_name,legal_name FROM client').all() as Array<{
        id: string;
        display_name: string | null;
        legal_name: string | null;
      }>
    ).map((client) => [client.id, client.display_name || client.legal_name || '']),
  );
  const unbilled = new Map(
    (
      context.sqlite
        .prepare(
          `SELECT project_id projectId,SUM(minutes) minutes,MIN(work_date) firstDate FROM time_entry
            WHERE approval_state IN ('approved','locked') AND invoice_id IS NULL
              AND billability_state IN ('pending','billable') AND NOT ${NOT_BILLED_TIME_ENTRY_SQL}
              -- Days before an owner currency change are closed (project-currency-start.ts).
              AND time_entry.work_date>=COALESCE(${projectCurrencyStartSql('time_entry.project_id')},'')
              AND NOT EXISTS (SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
                     WHERE source.source_type='time' AND source.source_id=time_entry.id
                       AND invoice.state NOT IN ('void','cancelled','superseded'))
              -- Round 2: an approved original replaced by its approved correction counts once.
              AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl
                     JOIN time_entry replacement ON replacement.id=rcl.correction_id
                     WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id
                       AND replacement.approval_state IN ('approved','locked'))
            GROUP BY project_id`,
        )
        .all() as Array<{ projectId: string; minutes: number; firstDate: string }>
    ).map((row) => [row.projectId, row]),
  );
  const open = new Map(
    (
      context.sqlite
        .prepare(
          `SELECT project_id projectId,MIN(work_date) openFrom,MAX(work_date) openThrough,
                  -- The owner's own drafts count as sent: he may approve & include them here.
                  MIN(CASE WHEN approval_state IN ('submitted','approved','locked') OR worker_id=? THEN work_date END) sentFrom
             FROM time_entry
            WHERE approval_state IN ('draft','submitted','needs_changes','approved','locked') AND invoice_id IS NULL
              AND billability_state IN ('pending','billable') AND NOT ${NOT_BILLED_TIME_ENTRY_SQL}
              AND time_entry.work_date>=COALESCE(${projectCurrencyStartSql('time_entry.project_id')},'')
              AND NOT EXISTS (SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
                     WHERE source.source_type='time' AND source.source_id=time_entry.id
                       AND invoice.state NOT IN ('void','cancelled','superseded'))
            GROUP BY project_id`,
        )
        .all(context.principal.role === 'owner_admin' ? context.principal.userId : '') as Array<{
        projectId: string;
        openFrom: string;
        openThrough: string;
        sentFrom: string | null;
      }>
    ).map((row) => [row.projectId, row]),
  );
  const invoicedThrough = new Map(
    (
      context.sqlite
        .prepare(
          `SELECT project_id projectId,MAX(period_end) through FROM invoice
            WHERE state NOT IN ('void','cancelled','superseded') AND period_end IS NOT NULL
            GROUP BY project_id`,
        )
        .all() as Array<{ projectId: string; through: string }>
    ).map((row) => [row.projectId, row.through]),
  );
  const extrasFrom = unbilledExtrasFrom(context);
  return projects
    .filter((project) => String(project.status) !== 'archived')
    .map((project) => ({
      extrasFrom: extrasFrom.get(String(project.id)) ?? null,
      unbilledMinutes: Number(unbilled.get(String(project.id))?.minutes ?? 0),
      unbilledFrom: unbilled.get(String(project.id))?.firstDate ?? null,
      lastInvoicedThrough: invoicedThrough.get(String(project.id)) ?? null,
      openFrom: open.get(String(project.id))?.openFrom ?? null,
      openThrough: open.get(String(project.id))?.openThrough ?? null,
      sentFrom: open.get(String(project.id))?.sentFrom ?? null,
      id: String(project.id),
      number: String(project.project_number),
      name: String(project.name),
      status: String(project.status),
      client: clients.get(String(project.client_id)) ?? '',
      currency: String(project.currency),
      streams: rules
        .filter(
          (rule) =>
            String(rule.project_id) === String(project.id) &&
            ['labor', 'expense', 'milestone'].includes(String(rule.stream_type)),
        )
        .map((rule) => {
          const stream = streamDto(rule);
          let next: { start: string; end: string } | null = null;
          try {
            next = nextInvoicePeriod(context.sqlite, {
              id: stream.id,
              project_id: String(rule.project_id),
              cadence_type: stream.cadence,
              anchor_date: stream.anchorDate,
              monthly_cutoff_day: stream.monthlyCutoffDay,
              effective_from: stream.effectiveFrom,
              effective_to: stream.effectiveTo,
            });
          } catch {
            next = null;
          }
          return { ...stream, nextStart: next?.start ?? null, nextEnd: next?.end ?? null };
        }),
    }))
    .sort(
      (a, b) =>
        Number(b.unbilledMinutes > 0) - Number(a.unbilledMinutes > 0) ||
        a.number.localeCompare(b.number),
    );
}

const streamPriority: Record<string, number> = { labor: 0, milestone: 1, expense: 2 };

/** Default stream for a period: covers the period end, labor first, newest terms first. */
export function chooseQuickInvoiceStream(
  streams: readonly QuickInvoiceStream[],
  periodStart: string,
  periodEnd: string,
): QuickInvoiceStream | null {
  const overlapping = streams.filter(
    (stream) =>
      stream.effectiveFrom <= periodEnd && (!stream.effectiveTo || stream.effectiveTo >= periodStart),
  );
  const pool = overlapping.length ? overlapping : [...streams];
  return (
    [...pool].sort(
      (a, b) =>
        Number(b.effectiveFrom <= periodEnd && (!b.effectiveTo || b.effectiveTo >= periodEnd)) -
          Number(a.effectiveFrom <= periodEnd && (!a.effectiveTo || a.effectiveTo >= periodEnd)) ||
        (streamPriority[a.streamType] ?? 9) - (streamPriority[b.streamType] ?? 9) ||
        b.effectiveFrom.localeCompare(a.effectiveFrom),
    )[0] ?? null
  );
}

/** Codes that concern individual records: those records can be left out of this invoice. */
const RECORD_LEVEL_CODES = new Set([
  'pending_time_submission',
  'pending_time_approval',
  'pending_time_finance_review',
  'pending_time_correction',
  'pending_expense_approval',
  'missing_expense_classification',
  'missing_client_rate',
  'missing_overtime_client_rate',
  'ambiguous_client_rate',
  'missing_internal_cost',
  'missing_compensation_rule',
  'source_already_reserved',
  'source_not_billable',
  'source_recharged_to_supplier',
  'missing_expense_currency_conversion',
  'missing_expense_finance_projection',
  'complete_client_billing_group_required',
  'client_daily_minimum_already_billed',
  'source_requires_remaining_period_billing',
]);

const FIX_FOR: Record<string, QuickInvoiceWarning['fix']> = {
  pending_time_submission: 'time',
  pending_time_approval: 'approvals',
  pending_time_finance_review: 'finance_approvals',
  pending_time_correction: 'approvals',
  pending_expense_approval: 'expenses',
  missing_expense_classification: 'expense_classification',
  missing_expense_currency_conversion: 'expense_classification',
  missing_expense_finance_projection: 'expense_classification',
  missing_client_rate: 'rates',
  // Overtime is set per person under the project's Team tab › Extras (final verify 2026-11-26).
  missing_overtime_client_rate: 'overtime',
  ambiguous_client_rate: 'rates',
  missing_internal_cost: 'finance',
  missing_compensation_rule: 'finance',
  source_already_reserved: 'invoice',
  fixed_fee_already_billed: 'invoice',
  canonical_legal_entity_revision_required: 'issuer_authority',
  missing_accountant_approved_number_policy: 'numbering',
  customer_signoff_required: 'signoff',
  missing_legal_entity: 'billing_setup',
  archived_legal_entity: 'billing_setup',
  inactive_tax_profile: 'billing_setup',
  legal_entity_currency_mismatch: 'billing_setup',
  tax_profile_currency_mismatch: 'billing_setup',
  tax_profile_legal_entity_mismatch: 'billing_setup',
  conflicting_billing_modes: 'billing_setup',
  inactive_billing_configuration: 'billing_setup',
  stale_billing_configuration: 'billing_setup',
  missing_fixed_price: 'billing_setup',
  hybrid_requires_hourly_client_rates: 'rates',
};

function sourceMinutes(context: Context, ids: readonly string[]): number {
  if (!ids.length) return 0;
  const placeholders = ids.map(() => '?').join(',');
  const row = context.sqlite
    .prepare(`SELECT COALESCE(SUM(minutes),0) minutes FROM time_entry WHERE id IN (${placeholders})`)
    .get(...ids) as { minutes: number };
  return Number(row.minutes);
}

function groupedWarnings(
  context: Context,
  reasons: readonly ReadinessReason[],
  severity: (code: string) => QuickInvoiceWarning['severity'],
): QuickInvoiceWarning[] {
  const byCode = new Map<string, Set<string>>();
  for (const reason of reasons) {
    // Non-billable work is intentional; supplier recharges are billed to the supplier.
    if (reason.code === 'source_not_billable' || reason.code === 'source_recharged_to_supplier') continue;
    const ids = byCode.get(reason.code) ?? new Set<string>();
    if (reason.sourceId) ids.add(reason.sourceId);
    byCode.set(reason.code, ids);
  }
  return [...byCode.entries()].map(([code, ids]) => ({
    code,
    severity: severity(code),
    count: ids.size,
    minutes: code.includes('expense') ? 0 : sourceMinutes(context, [...ids]),
    fix: FIX_FOR[code] ?? null,
  }));
}

/** Eligible records only; whole client billing groups (daily/weekly units) stay together. */
function eligibleSelection(
  context: Context,
  scope: { projectId: string; billingRuleId: string; periodStart: string; periodEnd: string },
  leaveOut: ((source: InvoiceCompositionSource) => boolean) | null = null,
  includedExpenseIds: readonly string[] = [],
  overrides?: QuickInvoiceInput['overrides'],
): InvoiceCompositionSourceRef[] {
  const included = new Set(includedExpenseIds);
  const inventory = context.repository.invoiceCompositionSources(context.principal, {
    ...scope,
    includeAllProjectExpenses: included.size > 0,
  });
  const candidates = inventory.sources.filter(
    (source) =>
      source.blockers.length === 0 && source.containingInvoice === null && !leaveOut?.(source) &&
      (source.type !== 'expense' || (source.date >= scope.periodStart && source.date <= scope.periodEnd) || included.has(source.id)),
  );
  if (included.size && inventory.mode !== 'labor') {
    const eligibleExpenses = new Set(candidates.filter(source => source.type === 'expense').map(source => source.id));
    if ([...included].some(id => !eligibleExpenses.has(id)))
      throw new ConflictError('A selected expense is no longer available. Review the project expenses again.');
  }
  let eligible = new Set(candidates.map((source) => `${source.type}:${source.id}`));
  for (let changed = true; changed; ) {
    changed = false;
    for (const source of candidates) {
      const key = `${source.type}:${source.id}`;
      if (!eligible.has(key) || source.type !== 'time') continue;
      if (source.selectedDependencies.some((id) => !eligible.has(`time:${id}`))) {
        eligible.delete(key);
        changed = true;
      }
    }
  }
  eligible = new Set(eligible);
  return candidates
    .filter((source) => eligible.has(`${source.type}:${source.id}`) &&
      (source.type !== 'minimum_top_up' || (
        source.selectedDependencies.some(id => eligible.has('time:' + id)) &&
        !overrides?.people?.some(person => person.workerId === source.workerId && person.billedMinutes != null &&
          person.category !== 'per_diem' && person.category !== 'allowance')
      )))
    .map((source) => ({ type: source.type, id: source.id, version: source.version }));
}

/** Records of the period that no invoice (draft or issued) holds and that can be billed. */
function openSources(
  context: Context,
  scope: { projectId: string; billingRuleId: string; periodStart: string; periodEnd: string },
): InvoiceCompositionSource[] {
  const hard = new Set([
    'source_not_billable',
    'source_recharged_to_supplier',
    'source_already_reserved',
    'source_requires_remaining_period_billing',
  ]);
  return context.repository
    .invoiceCompositionSources(context.principal, scope)
    .sources.filter(
      (source) =>
        source.containingInvoice === null &&
        !source.blockers.some((reason) => hard.has(reason.code)) &&
        !['void', 'rejected', 'cancelled'].includes(source.approvalState),
    );
}

function parseSnapshot(value: unknown): Row {
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Row) : {};
  } catch {
    return {};
  }
}

/** The last day a live invoice of the project covers (null: never invoiced). */
function lastInvoicedThrough(context: Context, projectId: string): string | null {
  if (!projectId) return null;
  const row = context.sqlite
    .prepare(
      `SELECT MAX(period_end) through FROM invoice
        WHERE project_id=? AND state NOT IN ('void','cancelled','superseded','draft')
          AND period_end IS NOT NULL`,
    )
    .get(projectId) as { through: string | null } | undefined;
  return row?.through ?? null;
}

/** Display grouping of engine lines. Amounts are summed in bigint minor units. */
function groupLines(
  context: Context,
  lines: ReadonlyArray<{
    description: string;
    quantityNumerator: number;
    quantityDenominator: number;
    unitPriceMinor: string;
    subtotalMinor: string;
    sourceType: string;
    sourceId?: string;
    snapshotJson: string | null;
  }>,
): QuickInvoiceGroup[] {
  const names = new Map(
    (context.sqlite.prepare('SELECT id,name FROM user').all() as Array<{ id: string; name: string }>).map(
      (user) => [user.id, user.name],
    ),
  );
  const groups = new Map<string, QuickInvoiceGroup & { amount: bigint }>();
  const invoicedThrough = new Map<string, string | null>();
  const throughFor = (projectId: string): string | null => {
    if (!invoicedThrough.has(projectId))
      invoicedThrough.set(projectId, lastInvoicedThrough(context, projectId));
    return invoicedThrough.get(projectId) ?? null;
  };
  for (const line of lines) {
    const snapshot = parseSnapshot(line.snapshotJson);
    let key: string;
    let group: Omit<QuickInvoiceGroup, 'amountMinor'> & { amount: bigint };
    if (line.sourceType === 'time') {
      const worker = String(snapshot.worker_id ?? '');
      // Travel is its own row and its own "billed hours" key (R3).
      const category = billedHoursKey(
        String(snapshot.category ?? ''),
        String(snapshot.commercialCategory ?? snapshot.category ?? 'regular'),
      );
      const unit = String(snapshot.customerBillingUnit ?? 'hourly');
      // A row edited on this screen stays one row of its own, under its original key.
      const marker = lineRowEdit(line);
      const edited = marker && marker.layout !== 'hour_type' ? marker : null;
      key = edited ? `labor-edit:${edited.id}` : `labor:${worker}:${category}:${unit}:${line.unitPriceMinor}`;
      const edit = editEcho(edited);
      group = {
        kind: 'labor',
        label: personDisplayName(names.get(worker)) || '—',
        detail: unit === 'hourly' ? category : `${category} · ${unit}`,
        minutes: 0,
        unitPriceMinor: line.unitPriceMinor,
        count: 0,
        amount: 0n,
        workerId: worker,
        category,
        unit,
        workedMinutes: 0,
        overrideRate: false,
        overrideHours: false,
        // Per-invoice currency: the key keeps the pre-conversion price (stable across rates).
        editKey: edited?.key ?? invoiceLineEditKeys(fxKeyLine(line)).worker,
        sourceIds: [],
        workerCount: 1,
        description: '',
        ...(edit ? { edit } : {}),
      };
    } else if (line.sourceType === 'expense') {
      key = `expense:${line.description}:${groups.size}`;
      group = {
        kind: 'expense',
        label: line.description,
        detail: '',
        minutes: 0,
        unitPriceMinor: null,
        count: 0,
        amount: 0n,
      };
    } else if (line.sourceType === 'billing_adjustment' && typeof snapshot.extraKind === 'string') {
      // Assignment extras: one group per person and extra (per diem / safety allowance).
      const worker = String(snapshot.workerId ?? '');
      const extraKind = snapshot.extraKind === 'allowance' ? 'allowance' : 'per_diem';
      const through = throughFor(String(snapshot.projectId ?? ''));
      const units = Array.isArray(snapshot.extraUnits) ? snapshot.extraUnits.map(String) : [];
      const notBilledYet = Boolean(
        through && units.some((unit) => (unit.length === 7 ? `${unit}-01` : unit) <= through),
      );
      // Named items (R1): a hotel and a safety allowance at the same price stay two groups.
      const itemKey =
        typeof snapshot.extraItemKind === 'string' &&
        snapshot.extraItemKind !== 'per_diem' &&
        snapshot.extraItemKind !== 'safety'
          ? `${snapshot.extraItemKind}:${String(snapshot.extraItemName ?? '')}`
          : '';
      key = `extra:${worker}:${extraKind}:${itemKey}:${line.unitPriceMinor}:${notBilledYet ? 'late' : ''}`;
      group = {
        kind: 'fee',
        label: personDisplayName(names.get(worker)) || '—',
        detail: extraKind,
        minutes: 0,
        unitPriceMinor: line.unitPriceMinor,
        count: 0,
        amount: 0n,
        workerId: worker,
        extraKind,
        extraItemKind:
          typeof snapshot.extraItemKind === 'string'
            ? snapshot.extraItemKind
            : extraKind === 'per_diem'
              ? 'per_diem'
              : 'safety',
        extraItemName:
          snapshot.extraItemKind === 'other' && typeof snapshot.extraItemName === 'string'
            ? snapshot.extraItemName
            : null,
        extraBasis: snapshot.extraBasis === 'month' ? 'month' : 'day',
        units: 0,
        unitList: [],
        ...(notBilledYet ? { notBilledYet } : {}),
      };
    } else {
      key = `fee:${line.sourceType}:${line.description.replace(/^\d{4}-\d{2}-\d{2} · /u, '')}`;
      group = {
        kind: line.sourceType === 'repeat_expense' ? 'expense' : 'fee',
        label: line.description.replace(/^\d{4}-\d{2}-\d{2} · /u, ''),
        detail: '',
        minutes: 0,
        unitPriceMinor: null,
        count: 0,
        amount: 0n,
      };
    }
    const current = groups.get(key) ?? { ...group, amountMinor: '0' };
    current.amount += BigInt(line.subtotalMinor);
    current.count += 1;
    if (line.sourceType === 'time') {
      current.minutes += Number(snapshot.commercialBilledMinutes ?? snapshot.minutes ?? 0);
      current.workedMinutes =
        (current.workedMinutes ?? 0) +
        Number(snapshot.workedMinutes ?? snapshot.commercialSliceMinutes ?? snapshot.minutes ?? 0);
      if (snapshot.overrideRateMinor !== undefined) current.overrideRate = true;
      if (snapshot.overrideBilledMinutes !== undefined) current.overrideHours = true;
      const marker = lineRowEdit(line);
      if (marker?.rateMinor !== undefined) current.overrideRate = true;
      if (marker?.billedMinutes !== undefined) current.overrideHours = true;
      if (current.sourceIds && line.sourceId && !current.sourceIds.includes(line.sourceId))
        current.sourceIds = [...current.sourceIds, line.sourceId].sort();
    }
    if (line.sourceType === 'billing_adjustment')
      current.minutes += Number(snapshot.topUpMinutes ?? 0);
    if (current.extraKind) {
      current.units = (current.units ?? 0) + Number(line.quantityNumerator);
      const units = Array.isArray(snapshot.extraUnits) ? snapshot.extraUnits.map(String) : [];
      current.unitList = [...new Set([...(current.unitList ?? []), ...units])].sort();
    }
    groups.set(key, current);
  }
  const order = { labor: 0, fee: 1, expense: 2 } as const;
  return [...groups.values()]
    .sort((a, b) => order[a.kind] - order[b.kind] || a.label.localeCompare(b.label))
    .map(({ amount, ...group }) => ({ ...group, amountMinor: amount.toString() }));
}

/** Billed-hours overrides: the hours worked come from the override (trimmed slices have no line). */
function withWorkedMinutes(
  groups: QuickInvoiceGroup[],
  overrides: ReadonlyArray<{ target: string; workerId: string | null; category: string | null; workedMinutes: number | null }>,
): QuickInvoiceGroup[] {
  return groups.map((group) => {
    if (group.kind !== 'labor' || !group.overrideHours) return group;
    const row =
      overrides.find((item) => item.target === 'person' && item.workerId === group.workerId && item.category === group.category) ??
      overrides.find((item) => item.target === 'person' && item.workerId === group.workerId && item.category === null);
    return row?.workedMinutes != null ? { ...group, workedMinutes: row.workedMinutes } : group;
  });
}

function issuerWarnings(invoice: Row): QuickInvoiceWarning[] {
  const warnings: QuickInvoiceWarning[] = [];
  const add = (code: string, fix: QuickInvoiceWarning['fix'], severity: QuickInvoiceWarning['severity'] = 'issue') =>
    warnings.push({ code, severity, count: 0, minutes: 0, fix });
  const settings = (invoice.issuer_document_settings ?? {}) as Row;
  if (!String(settings.bankAccountNumber ?? '').trim() || !String(settings.bankName ?? '').trim())
    add('missing_issuer_settings', 'issuer_settings', 'info');
  if (!invoicePurchaseNo(invoice)) add('missing_purchase_order', 'project_po', 'info');
  return warnings;
}

/**
 * The purchase order this draft really carries. A project name or number is not a purchase
 * order (audit T11: "PURCHASE NO. BBS Mexico"), so the summary and the checklist agree.
 */
export function invoicePurchaseNo(invoice: Row): string | null {
  const po = String(invoice.purchase_no ?? '').trim();
  if (!po || po === '—') return null;
  const notAPo = [invoice.project_name, invoice.project_number]
    .map((value) => String(value ?? '').trim().toLocaleLowerCase())
    .filter(Boolean)
    .includes(po.toLocaleLowerCase());
  return notAPo ? null : po;
}

export type QuickInvoiceInput = {
  /** Open a held hour in the preview without selecting its source. */
  focusHour?: string;
  repeatCharges?: readonly RepeatCharge[];
  projectId: string;
  periodStart: string;
  periodEnd: string;
  billingRuleId?: string;
  customDates?: boolean;
  /** "Change for this invoice only": applied inside the draft engine, persisted on the draft. */
  overrides?: InvoiceOverrideInput | null;
  /**
   * Per-invoice currency (overrides.fx, fx-api.md): undefined = keep what the draft recorded,
   * null = back to the project currency.
   */
  fx?: InvoiceFxInput | null;
  /** The currency each row edit's rate was typed in (aligned with overrides.lines). */
  lineEditCurrencies?: readonly (string | null)[];
  /** Unclassified expenses the user left out of this invoice (they no longer block it). */
  excludedExpenseIds?: readonly string[];
  /** Project receipts explicitly picked even though their expense date falls outside the invoice dates. */
  includedExpenseIds?: readonly string[];
  /** Internal: price only records no invoice holds yet (never rebuild a same-dates draft). */
  forceSelection?: boolean;
  /**
   * People whose hours / expenses are left out of this invoice (owner request 2026-11-25).
   * Their records are not selected, so they stay open for a later invoice.
   */
  leaveOut?: {
    hours: readonly string[];
    expenses: readonly string[];
    /**
     * Records (composition source ids: time, minimum_top_up, expense) of rows removed on this
     * screen (owner request 2026-12-08). Not selected, so they stay open for a later invoice.
     */
    sources?: readonly string[];
  } | null;
  /**
   * Expenses on a separate invoice or on this one (owner request 2026-11-26): 'setting' = the
   * project's setting (its streams, else the client default). Absent: the project's current
   * billing streams, unchanged (older clients). When the choice differs from the streams,
   * creating saves it as the project's setting.
   */
  expenseInvoice?: 'setting' | ExpenseInvoiceMode | null;
  /**
   * Per diem and allowances with a separate expense invoice (owner answer 14): 'setting' = the
   * project's setting (default the expenses invoice), 'hours' / 'expenses' = this invoice only.
   * Absent: open drafts keep what they recorded. Recorded on the drafts this action creates.
   */
  extrasOn?: ExtrasOn | null;
};

function leftOutSource(input: QuickInvoiceInput) {
  const hours = new Set(input.leaveOut?.hours ?? []);
  const expenses = new Set(input.leaveOut?.expenses ?? []);
  const excluded = new Set(input.excludedExpenseIds ?? []);
  const sources = new Set(input.leaveOut?.sources ?? []);
  if (!hours.size && !expenses.size && !excluded.size && !sources.size) return null;
  return (source: InvoiceCompositionSource) =>
    sources.has(source.id) ||
    // A removed row's daily-minimum top-up leaves with the hours it tops up.
    (source.type === 'minimum_top_up' && sources.size > 0 && (source.selectedDependencies ?? []).some((id) => sources.has(id))) ||
    ((source.type === 'time' || source.type === 'minimum_top_up') && hours.has(source.workerId)) ||
    (source.type === 'expense' && (expenses.has(source.workerId) || excluded.has(source.id)));
}

function hasOverrides(input: QuickInvoiceInput): boolean {
  const value = input.overrides;
  return Boolean(
    value &&
      ((value.people?.length ?? 0) > 0 || value.tax || value.purchaseNo?.trim() || (value.extras?.length ?? 0) > 0 ||
        (value.lines?.length ?? 0) > 0),
  );
}

function normalizedOverrides(input: QuickInvoiceInput): QuickInvoiceOverrides | null {
  if (!hasOverrides(input)) return null;
  const value = input.overrides!;
  return {
    people: (value.people ?? [])
      .filter((person) => person.rateMinor != null || person.billedMinutes != null)
      .map((person) => ({
        workerId: person.workerId,
        category: person.category ?? null,
        rateMinor: person.rateMinor ?? null,
        billedMinutes: person.billedMinutes ?? null,
      })),
    tax: value.tax ?? null,
    purchaseNo: value.purchaseNo?.trim() || null,
    ...(value.extras?.length
      ? {
          extras: value.extras.map((item) => ({
            workerId: item.workerId,
            // 'allowance' (the pre-R1 slot) is the item "Safety allowance".
            itemKind: item.itemKind === 'allowance' ? 'safety' : item.itemKind,
            ...(item.itemKind === 'other' && item.itemName?.trim() ? { itemName: item.itemName.trim() } : {}),
            addDays: [...(item.addUnits ?? [])],
            removeDays: [...(item.removeUnits ?? [])],
            ...(item.addQuantity ? { addNights: item.addQuantity } : {}),
            ...(item.removeQuantity ? { removeNights: item.removeQuantity } : {}),
            reason: item.reason?.trim() ?? '',
          })),
        }
      : {}),
    ...(value.lines?.length ? { lines: echoedLineEdits(value.lines) } : {}),
  };
}

/** The row edits as the engine reads them, echoed so the screen sends them back unchanged. */
function echoedLineEdits(lines: NonNullable<InvoiceOverrideInput['lines']>): InvoiceLineEdit[] {
  let resolved: ReturnType<typeof resolveLineEdits>;
  try {
    resolved = resolveLineEdits(lines);
  } catch (error) {
    throw new ValidationError(error instanceof Error ? error.message : 'Invoice line change is invalid');
  }
  return describeLineEdits(resolved);
}

/**
 * Runs `work` (one split-by-PO part) with the row edits pinned over the whole previewed invoice
 * (`lines`): a row's billed hours are spread once over all its records, and each part bills
 * its own records' share — never the row's whole total again.
 */
function withPinnedLineEdits<T>(
  context: Context,
  input: QuickInvoiceInput,
  lines: readonly Readonly<Record<string, unknown>>[],
  work: () => T,
): T {
  const edits = input.overrides?.lines?.length ? resolveLineEdits(input.overrides.lines) : [];
  if (!edits.some((edit) => edit.billedMinutes !== null)) return work();
  const pinned = pinLineEdits(lines, edits);
  return context.repository.withInvoiceOverrides({ ...input.overrides, lines: describeLineEdits(pinned) }, work);
}

/** The applied edit of a stored line, echoed on its row (absent: not edited). */
function editEcho(marker: InvoiceLineRowEdit | null | undefined): InvoiceLineEditable['edit'] {
  if (!marker) return undefined;
  const edit = {
    ...(marker.description ? { description: marker.description } : {}),
    ...(marker.rateMinor !== undefined ? { rateMinor: String(marker.rateMinor) } : {}),
    ...(marker.billedMinutes !== undefined ? { billedMinutes: Number(marker.billedMinutes) } : {}),
  };
  return Object.keys(edit).length ? edit : undefined;
}

type EngineLine = {
  description: string;
  quantityNumerator: number;
  quantityDenominator: number;
  unitPriceMinor: string;
  subtotalMinor: string;
  sourceType: string;
  sourceId: string;
  snapshotJson: string | null;
};

/** The pre-conversion unit price of a converted hour-type row (its key price); else `rate`. */
function fxKeyRate(lines: readonly EngineLine[], sourceIds: readonly string[], rate: string): string {
  const member = lines.find((line) => sourceIds.includes(String(line.sourceId ?? '')));
  return (member && invoiceLineFx(member as unknown as Row)?.sourceUnitPriceMinor) ?? rate;
}

/**
 * "One line per hour type" rows exactly as the invoice prints them (same grouping function),
 * each with its edit key, the records it adds up and the edit applied to it.
 */
function hourTypeRowsOf(lines: readonly EngineLine[]): QuickInvoiceHourTypeRow[] {
  const time = lines.filter((line) => line.sourceType === 'time');
  return groupInvoiceLinesByHourType(time).map((row) => {
    const grouped = row.groupedLineCount !== undefined;
    const marker = (grouped ? (row.rowEdit as InvoiceLineRowEdit | undefined) : lineRowEdit(row)) ?? null;
    const unit = String(row.customerBillingUnit ?? parseSnapshot(row.snapshotJson).customerBillingUnit ?? 'hourly');
    const rate = String(row.unit_price_minor ?? row.unitPriceMinor);
    const hoursLabel = typeof row.hoursLabel === 'string' ? row.hoursLabel : undefined;
    const sourceIds = grouped
      ? ((row.groupSourceIds as string[] | undefined) ?? [])
      : [String(row.sourceId ?? row.source_id ?? '')].filter(Boolean);
    const workers = grouped
      ? ((row.groupWorkerIds as string[] | undefined) ?? []).length
      : parseSnapshot(row.snapshotJson).worker_id ? 1 : 0;
    const description = String(row.description);
    const edit = editEcho(marker);
    return {
      label: description,
      // An edited description is printed as typed: the screen shows `label`, not the hour type.
      ...(hoursLabel && !edit?.description ? { hoursLabel } : {}),
      quantity: Number(row.quantity_numerator ?? row.quantityNumerator) / Number(row.quantity_denominator ?? row.quantityDenominator),
      unit,
      rate,
      amount: String(row.subtotal_minor ?? row.subtotalMinor),
      editKey: marker?.key ?? (grouped ? hourTypeEditKey(hoursLabel ?? '', unit, fxKeyRate(time, sourceIds, rate)) : invoiceLineEditKeys(row).detailed),
      sourceIds: [...new Set(sourceIds)].sort(),
      workerCount: workers,
      description,
      ...(edit ? { edit } : {}),
    };
  });
}

/** Printed text of each composer labor group: the "one line per worker" row it is part of. */
function withLaborDescriptions(groups: QuickInvoiceGroup[], lines: readonly EngineLine[]): QuickInvoiceGroup[] {
  const printed = groupInvoiceLinesByWorker(lines.filter((line) => line.sourceType === 'time')).map((row) => ({
    description: String(row.description ?? ''),
    sourceIds: row.groupedLineCount !== undefined
      ? ((row.groupSourceIds as string[] | undefined) ?? [])
      : [String(row.sourceId ?? row.source_id ?? '')],
  }));
  return groups.map((group) => {
    if (group.kind !== 'labor' || !group.sourceIds) return group;
    const mine = new Set(group.sourceIds);
    const row = printed.find((candidate) => candidate.sourceIds.length && candidate.sourceIds.every((id) => mine.has(id)));
    return { ...group, description: group.edit?.description ?? row?.description ?? group.label };
  });
}

type Computed = {
  preview: QuickInvoicePreview;
  selection: InvoiceCompositionSourceRef[] | null;
  /** Raw engine reasons (per record), for the grouped checklist. */
  reasons: ReadinessReason[];
  lines: Array<{ sourceType: string; sourceId: string; subtotalMinor: string }>;
};

function emptyPreview(
  input: QuickInvoiceInput,
  stream: QuickInvoiceStream | null,
  alternatives: QuickInvoiceStream[],
  currency: string,
): QuickInvoicePreview {
  return {
    state: 'empty',
    projectId: input.projectId,
    stream,
    alternatives,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    mode: 'period',
    currency,
    groups: [],
    subtotalMinor: '0',
    taxMinor: '0',
    totalMinor: '0',
    taxProfileName: stream?.taxProfileName ?? null,
    taxes: [],
    purchaseNo: null,
    dueDate: null,
    paymentTermsDays: null,
    provisionalNumber: null,
    sourceCount: 0,
    warnings: [],
    existingInvoice: null,
    suggestedPeriod: null,
    lateWork: null,
    issuerLegalEntityId: null,
    openDrafts: [],
    projected: null,
    attention: [],
    expenseRows: [],
    expenseRowsTotal: 0,
    client: null,
    capabilities: { canApprove: false, canCorrectHours: false, role: '' },
    overrides: null,
    taxOptions: [],
    streamTaxProfileId: null,
    split: null,
  };
}

function nearbyApprovedDates(
  context: Context,
  projectId: string,
  periodStart: string,
  periodEnd: string,
): Array<{ workDate: string }> {
  // Logged hours outside the period that no live invoice holds yet: approved ones, and also
  // those still waiting for an approval ("Approve & include" handles them on that screen).
  // Other people's drafts / returned entries stay with them and never move the dates; the
  // owner's own drafts count (he may approve & include them).
  return context.sqlite
    .prepare(
      `SELECT DISTINCT work_date workDate FROM time_entry
        WHERE project_id=? AND (work_date<? OR work_date>?)
          AND work_date>=COALESCE(${projectCurrencyStartSql('time_entry.project_id')},'')
          AND (approval_state IN ('submitted','approved','locked')
            OR (approval_state IN ('draft','needs_changes') AND worker_id=?)) AND invoice_id IS NULL
          AND billability_state IN ('pending','billable') AND NOT ${NOT_BILLED_TIME_ENTRY_SQL}
          AND NOT EXISTS (SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
                 WHERE source.source_type='time' AND source.source_id=time_entry.id
                   AND invoice.state NOT IN ('void','cancelled','superseded'))
        ORDER BY work_date`,
    )
    .all(projectId, periodStart, periodEnd, ownDraftsOf(context)) as Array<{ workDate: string }>;
}

/** The acting owner's id (his own drafts may be approved & included); '' for anyone else. */
const ownDraftsOf = (context: Context) =>
  context.principal.role === 'owner_admin' ? context.principal.userId : '';

// Undecided expenses still need a billing decision. Once classified, only customer charges
// belong in the invoice setup, date suggestions and open expense count.
const OPEN_CUSTOMER_EXPENSE_SQL = `${currentInvoiceExpenseSql('e')} AND (e.commercial_classification_state='unclassified'
  OR e.billing_treatment LIKE 'reimbursable%' OR e.billing_treatment='allowance_per_diem')`;

/** Same as {@link nearbyApprovedDates} for the expenses an expense stream bills. */
function nearbyApprovedExpenseDates(
  context: Context,
  projectId: string,
  periodStart: string,
  periodEnd: string,
): Array<{ workDate: string }> {
  return context.sqlite
    .prepare(
      `SELECT DISTINCT spent_on workDate FROM ${currentExpenseSql(context.sqlite)} e
        WHERE project_id=? AND (spent_on<? OR spent_on>?)
          AND spent_on>=COALESCE(${projectCurrencyStartSql('e.project_id')},'')
          AND (approval_state IN ('submitted','approved','locked')
            OR (approval_state IN ('draft','needs_changes') AND worker_id=?)) AND invoice_id IS NULL
          AND ${OPEN_CUSTOMER_EXPENSE_SQL}
          AND NOT EXISTS (SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
                 WHERE source.source_type='expense' AND source.source_id=e.id
                   AND invoice.state NOT IN ('void','cancelled','superseded'))
        ORDER BY spent_on`,
    )
    .all(projectId, periodStart, periodEnd, ownDraftsOf(context)) as Array<{ workDate: string }>;
}

/** Sent, not yet invoiced hours and expenses of the period (Hours / Expenses switch counts). */
function openStreamCounts(
  context: Context,
  projectId: string,
  periodStart: string,
  periodEnd: string,
): { time: number; expense: number } {
  const live = (type: string, table: string) =>
    `NOT EXISTS (SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
       WHERE source.source_type='${type}' AND source.source_id=${table}.id
         AND invoice.state NOT IN ('void','cancelled','superseded'))`;
  const row = context.sqlite
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM time_entry WHERE project_id=? AND work_date BETWEEN ? AND ?
            AND approval_state IN ('submitted','approved') AND invoice_id IS NULL
            AND billability_state IN ('pending','billable') AND NOT ${NOT_BILLED_TIME_ENTRY_SQL} AND ${live('time', 'time_entry')}) time,
         (SELECT COUNT(*) FROM ${currentExpenseSql(context.sqlite)} e WHERE project_id=? AND spent_on BETWEEN ? AND ?
            AND approval_state IN ('submitted','approved') AND invoice_id IS NULL
            AND ${OPEN_CUSTOMER_EXPENSE_SQL} AND ${live('expense', 'e')}) expense`,
    )
    .get(projectId, periodStart, periodEnd, projectId, periodStart, periodEnd) as { time: number; expense: number };
  return { time: Number(row.time), expense: Number(row.expense) };
}

/** Approved milestones that no live invoice holds yet, dated by due date (or approval). */
function nearbyApprovedMilestones(
  context: Context,
  projectId: string,
  periodStart: string,
  periodEnd: string,
): Array<{ workDate: string }> {
  return context.sqlite
    .prepare(
      `SELECT DISTINCT COALESCE(due_on,substr(approved_at,1,10)) workDate FROM project_milestone
        WHERE project_id=? AND approval_state='approved' AND invoice_id IS NULL
          AND COALESCE(due_on,substr(approved_at,1,10)) IS NOT NULL
          AND (COALESCE(due_on,substr(approved_at,1,10))<? OR COALESCE(due_on,substr(approved_at,1,10))>?)
          AND NOT EXISTS (SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
                 WHERE source.source_type='milestone' AND source.source_id=project_milestone.id
                   AND invoice.state NOT IN ('void','cancelled','superseded'))
        ORDER BY workDate`,
    )
    .all(projectId, periodStart, periodEnd) as Array<{ workDate: string }>;
}

function nearbyForStream(
  context: Context,
  stream: QuickInvoiceStream,
  projectId: string,
  periodStart: string,
  periodEnd: string,
): Array<{ workDate: string }> {
  return stream.streamType === 'milestone'
    ? nearbyApprovedMilestones(context, projectId, periodStart, periodEnd)
    : stream.streamType === 'expense'
      ? nearbyApprovedExpenseDates(context, projectId, periodStart, periodEnd)
      : nearbyApprovedDates(context, projectId, periodStart, periodEnd);
}

/** Oldest unbilled (approved or pending) work first, aligned to the stream cadence and window. */
function suggestPeriod(
  stream: QuickInvoiceStream,
  nearby: ReadonlyArray<{ workDate: string }>,
): { start: string; end: string } | null {
  const dates = nearby
    .map((row) => row.workDate)
    .filter(
      (date) => date >= stream.effectiveFrom && (!stream.effectiveTo || date <= stream.effectiveTo),
    )
    .sort();
  if (!dates.length) return null;
  let range: { start: string; end: string } | null = null;
  try {
    range = periodForCadence(stream.cadence as BillingCadence, dates[0]!, {
      anchorDate: stream.anchorDate ?? undefined,
      monthlyCutoffDay: stream.monthlyCutoffDay ?? undefined,
    });
  } catch {
    range = null;
  }
  range ??= { start: dates[0]!, end: dates.at(-1)! };
  return {
    start: range.start < stream.effectiveFrom ? stream.effectiveFrom : range.start,
    end: stream.effectiveTo && range.end > stream.effectiveTo ? stream.effectiveTo : range.end,
  };
}

/** The stream's first cadence period (clamped to its window), not later than today. */
function firstStreamPeriod(stream: QuickInvoiceStream): { start: string; end: string } | null {
  try {
    const range = periodForCadence(stream.cadence as BillingCadence, stream.effectiveFrom, {
      anchorDate: stream.anchorDate ?? undefined,
      monthlyCutoffDay: stream.monthlyCutoffDay ?? undefined,
    });
    if (!range) return null;
    return {
      start: range.start < stream.effectiveFrom ? stream.effectiveFrom : range.start,
      end: stream.effectiveTo && range.end > stream.effectiveTo ? stream.effectiveTo : range.end,
    };
  } catch {
    return null;
  }
}

function cyclePeriodAround(stream: QuickInvoiceStream, date: string): { start: string; end: string } | null {
  try {
    const range = periodForCadence(stream.cadence as BillingCadence, date < stream.effectiveFrom ? stream.effectiveFrom : date, {
      anchorDate: stream.anchorDate ?? undefined,
      monthlyCutoffDay: stream.monthlyCutoffDay ?? undefined,
    });
    if (!range) return null;
    return {
      start: range.start < stream.effectiveFrom ? stream.effectiveFrom : range.start,
      end: stream.effectiveTo && range.end > stream.effectiveTo ? stream.effectiveTo : range.end,
    };
  } catch {
    return null;
  }
}

/** Open logged hours dated before `before` inside an already issued period: the "late work" hint. */
function lateWork(context: Context, projectId: string, before: string): QuickInvoicePreview['lateWork'] {
  const row = context.sqlite
    .prepare(
      `SELECT COALESCE(SUM(minutes),0) minutes,MIN(work_date) first,MAX(work_date) last FROM time_entry
        WHERE project_id=? AND work_date<?
          AND work_date>=COALESCE(${projectCurrencyStartSql('time_entry.project_id')},'')
          AND approval_state IN ('draft','submitted','needs_changes','approved','locked') AND invoice_id IS NULL
          AND billability_state IN ('pending','billable') AND NOT ${NOT_BILLED_TIME_ENTRY_SQL}
          AND NOT EXISTS (SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
                 WHERE source.source_type='time' AND source.source_id=time_entry.id
                   AND invoice.state NOT IN ('void','cancelled','superseded'))
          AND EXISTS (SELECT 1 FROM invoice issued WHERE issued.project_id=time_entry.project_id
                 AND issued.state NOT IN ('draft','void','cancelled','superseded')
                 AND issued.period_start<=time_entry.work_date AND issued.period_end>=time_entry.work_date)`,
    )
    .get(projectId, before) as { minutes: number; first: string | null; last: string | null };
  return row.first && row.last && Number(row.minutes) > 0
    ? { minutes: Number(row.minutes), from: row.first, to: row.last }
    : null;
}

/**
 * Owner currency change after invoicing (project-currency-start.ts): days before the first day
 * of the project currency are closed. The invoice starts on that day (or there is nothing to
 * invoice), receipts dated before it are never picked, and the screen says why.
 */
function computeCore(context: Context, input: QuickInvoiceInput): Computed {
  const closed = projectCurrencyStart(context.sqlite, input.projectId);
  if (!closed) return computeCoreInner(context, input, null);
  const picked = input.includedExpenseIds ?? [];
  const before = picked.length
    ? new Set(
        (
          context.sqlite
            .prepare(
              `SELECT id FROM ${currentExpenseSql(context.sqlite)} AS expense
                WHERE project_id=? AND spent_on<? AND id IN (SELECT value FROM json_each(?))`,
            )
            .all(input.projectId, closed.day, JSON.stringify(picked)) as Array<{ id: string }>
        ).map((row) => row.id),
      )
    : new Set<string>();
  const scoped = before.size ? { ...input, includedExpenseIds: picked.filter((id) => !before.has(id)) } : input;
  const computed = computeCoreInner(context, scoped, closed);
  if (input.periodStart >= closed.day && !before.size) return computed;
  const left = closedUnbilledRecords(context.sqlite, input.projectId, closed.day);
  const warning: QuickInvoiceWarning = {
    code: 'currency_closed_days',
    severity: 'info',
    count: left.hours + left.receipts,
    minutes: 0,
    fix: null,
    params: { day: closed.day, currency: closed.previousCurrency, projectCurrency: computed.preview.currency },
  };
  return { ...computed, preview: { ...computed.preview, warnings: [...computed.preview.warnings, warning] } };
}

/** A suggested period never inside the closed days (it moves to the first open cycle). */
function openSuggestion(
  stream: QuickInvoiceStream,
  closed: ProjectCurrencyStartValue | null,
  period: { start: string; end: string } | null,
): { start: string; end: string } | null {
  if (!closed || !period || period.start >= closed.day) return period;
  if (period.end >= closed.day) return { start: closed.day, end: period.end };
  const around = cyclePeriodAround(stream, closed.day);
  return around && around.end >= closed.day
    ? { start: around.start < closed.day ? closed.day : around.start, end: around.end }
    : null;
}

type ProjectCurrencyStartValue = NonNullable<ReturnType<typeof projectCurrencyStart>>;

function computeCoreInner(context: Context, input: QuickInvoiceInput, closed: ProjectCurrencyStartValue | null): Computed {
  const project = context.repository
    .listFinanceProjects(context.principal)
    .find((row) => String(row.id) === input.projectId);
  if (!project) throw new ValidationError('Project not found');
  const streams = enabledStreams(context, input.projectId);
  let stream = input.billingRuleId
    ? (streams.find((candidate) => candidate.id === input.billingRuleId) ?? null)
    : chooseQuickInvoiceStream(streams, input.periodStart, input.periodEnd);
  // A repeat may be the only charge left in a closed period. Use its expense stream
  // directly when there is no hours invoice to create alongside it.
  if (!input.billingRuleId && input.repeatCharges?.length && stream?.streamType === 'labor' && !stream.includeExpenses &&
      !context.repository.repeatChargesForStream(input.projectId,stream.id,input.periodStart,input.periodEnd).length) {
    const expense = companionStream(context,input.projectId,input.periodStart,input.periodEnd,input.customDates);
    if (expense && context.repository.repeatChargesForStream(input.projectId,expense.id,input.periodStart,input.periodEnd).length) {
      const hours = context.repository.billingReadiness(context.principal,stream.id,input.periodStart,input.periodEnd,input.customDates === true);
      if (!hours.hasPositiveDraftAmount && !openSources(context,{projectId:input.projectId,billingRuleId:stream.id,
          periodStart:input.periodStart,periodEnd:input.periodEnd}).some((source) => source.type === 'time'))
        stream = expense;
    }
  }
  if (input.billingRuleId && !stream) {
    if (closed && context.sqlite.prepare('SELECT 1 FROM billing_rule WHERE id=? AND project_id=?').get(input.billingRuleId, input.projectId))
      throw new ValidationError(
        `This project invoices in ${String(project.currency)} from ${closed.day}. Days before that stay in ${closed.previousCurrency} and cannot be invoiced any more.`,
      );
    throw new ValidationError('Billing stream not found');
  }
  const collected: ReadinessReason[] = [];
  // Days before an owner currency change are closed: start on the first open day, or there
  // is nothing to invoice for these dates.
  let closedOnly = false;
  if (closed && stream && input.periodStart < closed.day) {
    if (input.periodEnd >= closed.day) input = { ...input, periodStart: closed.day };
    else closedOnly = true;
  }
  // A stream's terms apply only inside its effective window: bill the part of the
  // requested period the stream covers and show the dates actually used.
  const manualDatesAllowed = stream?.streamType === 'expense' || input.customDates === true;
  if (stream && !manualDatesAllowed) {
    const periodStart =
      input.periodStart < stream.effectiveFrom ? stream.effectiveFrom : input.periodStart;
    const periodEnd =
      stream.effectiveTo && input.periodEnd > stream.effectiveTo ? stream.effectiveTo : input.periodEnd;
    if (periodStart <= periodEnd) input = { ...input, periodStart, periodEnd };
  }
  const alternatives = streams.filter((candidate) => candidate.id !== stream?.id);
  const base = {
    // One currency per invoice: the stream's (= the project currency for every stream that
    // can still invoice). Receipts are converted to this same currency.
    ...emptyPreview(input, stream, alternatives, stream?.currency ?? String(project.currency)),
    openDrafts: (
      context.sqlite
        .prepare(
          `SELECT id,state,period_start periodStart,period_end periodEnd,CAST(total_minor AS TEXT) totalMinor
             FROM invoice WHERE project_id=? AND state IN ('draft','approved')
            ORDER BY period_start DESC,id LIMIT 5`,
        )
        .all(input.projectId) as QuickInvoicePreview['openDrafts']
    ).map((row) => ({ ...row })),
  };
  if (
    stream && (closedOnly || (!manualDatesAllowed &&
    (input.periodEnd < stream.effectiveFrom || (stream.effectiveTo !== null && input.periodStart > stream.effectiveTo))))
  ) {
    // The dates lie outside the stream (e.g. "Last month" for a stream that starts mid-month)
    // or before an owner currency change: nothing to bill here; suggest the stream's first
    // open period instead of a blocker.
    const nearby = nearbyForStream(context, stream, input.projectId, input.periodStart, input.periodEnd);
    return {
      preview: {
        ...base,
        state: 'empty',
        suggestedPeriod: openSuggestion(stream, closed, suggestPeriod(stream, nearby) ?? firstStreamPeriod(stream)),
      },
      selection: null,
      reasons: collected,
      lines: [],
    };
  }
  if (!stream)
    return {
      preview: {
        ...base,
        state: 'blocked',
        warnings: [{ code: 'missing_billing_stream', severity: 'blocker', count: 0, minutes: 0, fix: 'billing_setup' }],
      },
      selection: null,
      reasons: collected,
      lines: [],
    };

  const readiness = context.repository.billingReadiness(
    context.principal,
    stream.id,
    input.periodStart,
    input.periodEnd,
    manualDatesAllowed,
  );
  const readinessReasons = readiness.reasons as readonly ReadinessReason[];
  collected.push(...readinessReasons);
  // T15 (audit 2026-11-22): approved hours left out because their correction still waits for
  // approval are listed with the reason and a fix link, never dropped silently.
  for (const record of (readiness as { timeReadiness?: { records?: readonly { sourceId: string; status: string }[] } | null })
    .timeReadiness?.records ?? [])
    if (record.status === 'pending_correction')
      collected.push({ code: 'pending_time_correction', sourceId: record.sourceId } as ReadinessReason);
  const globalReasons = readinessReasons.filter(
    (reason) => !reason.sourceId || !RECORD_LEVEL_CODES.has(reason.code),
  );
  const carriesExpenses = stream.streamType === 'expense' || stream.streamType === 'labor' && stream.includeExpenses;
  const includedExpenseIds = carriesExpenses ? input.includedExpenseIds : undefined;
  const leaveOut = stream.streamType === 'milestone' ? null : leftOutSource(input);
  // Owner request 2026-11-25: per diem / allowance days not on any invoice yet can make an
  // invoice on their own (no hours or expenses selected).
  const openExtras =
    stream.streamType !== 'milestone' &&
    ((readiness as { assignmentExtras?: readonly unknown[] }).assignmentExtras?.length ?? 0) > 0;
  const repeatCount = context.repository.repeatChargesForStream(input.projectId,stream.id,input.periodStart,input.periodEnd).length;
  let forceSelection =
    (repeatCount > 0 || Boolean(input.forceSelection) || Boolean(includedExpenseIds?.length) || leaveOut !== null) && stream.streamType !== 'milestone';
  if (readiness.existingInvoiceId && readiness.existingInvoiceState && readiness.existingInvoiceState !== 'draft') {
    // Work logged later inside an already invoiced period (late entries, new people) is still
    // billable: price only what no invoice holds yet instead of pointing at the old invoice.
    const late =
      stream.streamType !== 'milestone' &&
      openSources(context, {
        projectId: input.projectId,
        billingRuleId: stream.id,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
      }).length > 0;
    if (late || openExtras) forceSelection = true;
  }
  if (
    !forceSelection &&
    readiness.existingInvoiceId &&
    readiness.existingInvoiceState &&
    readiness.existingInvoiceState !== 'draft'
  ) {
    const existing = context.repository.invoicePreview(context.principal, readiness.existingInvoiceId);
    const invoice = existing.invoice as Row;
    return {
      preview: {
        ...base,
        state: 'existing',
        existingInvoice: {
          id: String(invoice.id),
          state: String(invoice.state),
          number: invoice.invoice_number ? String(invoice.invoice_number) : null,
        },
        totalMinor: String(invoice.total_minor ?? '0'),
      },
      selection: null,
      reasons: collected,
      lines: [],
    };
  }

  let selection: InvoiceCompositionSourceRef[] | null = null;
  let mode: 'period' | 'selection' = 'period';
  let excluded: QuickInvoiceWarning[] = [];
  // Invoice-only changes are recorded on whichever draft the engine builds (period or
  // selection); a rebuilt draft inherits them, so no special selection is needed here.
  if (readiness.state === 'incomplete') {
    if (globalReasons.length)
      return {
        preview: {
          ...base,
          state: 'blocked',
          // Dates that don't match the cycle: offer the cycle period around them.
          suggestedPeriod: globalReasons.some((reason) => reason.code === 'period_cutoff_mismatch')
            ? (cyclePeriodAround(stream, input.periodStart) ?? null)
            : null,
          warnings: [
            ...groupedWarnings(context, globalReasons, () => 'blocker'),
            ...groupedWarnings(
              context,
              readinessReasons.filter((reason) => !globalReasons.includes(reason)),
              () => 'excluded',
            ),
          ],
        },
        selection: null,
      reasons: collected,
      lines: [],
      };
    // Only individual records are not ready: invoice what is ready, list the rest.
    excluded = groupedWarnings(context, readinessReasons, () => 'excluded');
    if (stream.streamType === 'milestone')
      return { preview: { ...base, state: 'blocked', warnings: excluded }, selection: null, reasons: collected, lines: [] };
    selection = eligibleSelection(
      context,
      {
        projectId: input.projectId,
        billingRuleId: stream.id,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
      },
      leaveOut,
      includedExpenseIds,
      input.overrides,
    );
    mode = 'selection';
    if (!selection.length && !openExtras && !repeatCount)
      return {
        preview: {
          ...base,
          state: 'empty',
          warnings: excluded,
          suggestedPeriod: openSuggestion(stream, closed, suggestPeriod(
            stream,
            nearbyForStream(context, stream, input.projectId, input.periodStart, input.periodEnd),
          )),
        },
        selection: null,
      reasons: collected,
      lines: [],
      };
  } else if (forceSelection) {
    selection = eligibleSelection(
      context,
      {
        projectId: input.projectId,
        billingRuleId: stream.id,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
      },
      leaveOut,
      includedExpenseIds,
      input.overrides,
    );
    mode = 'selection';
    if (!selection.length && !openExtras && !repeatCount)
      return {
        preview: {
          ...base,
          state: 'empty',
          suggestedPeriod: openSuggestion(stream, closed, suggestPeriod(
            stream,
            nearbyForStream(context, stream, input.projectId, input.periodStart, input.periodEnd),
          )),
        },
        selection: null,
        reasons: collected,
        lines: [],
      };
  }

  const dryRun = context.repository.invoiceDraftDryRun(
    context.principal,
    stream.id,
    input.periodStart,
    input.periodEnd,
    selection ?? undefined,
  );
  if (!dryRun.ok) {
    collected.push(...dryRun.reasons);
    const nothing = dryRun.reasons.every((reason) =>
      ['no_billable_sources', 'no_new_client_unit_charges'].includes(reason.code),
    );
    const nearby = nearbyForStream(
      context,
      stream,
      input.projectId,
      input.periodStart,
      input.periodEnd,
    );
    return {
      preview: {
        ...base,
        state: nothing ? 'empty' : 'blocked',
        mode,
        warnings: [
          ...(nothing ? [] : groupedWarnings(context, dryRun.reasons, () => 'blocker')),
          ...excluded,
        ],
        suggestedPeriod: nothing ? openSuggestion(stream, closed, suggestPeriod(stream, nearby)) : null,
      },
      selection: null,
      reasons: collected,
      lines: [],
    };
  }
  const invoice = dryRun.preview.invoice as Row;
  if (!dryRun.issue.ok) collected.push(...dryRun.issue.reasons);
  // A whole-period draft for exactly these dates is rebuilt, never duplicated. When the
  // rebuild would change nothing, simply point to that draft.
  let updatesDraft = false;
  if (mode === 'period' && readiness.existingInvoiceId && readiness.existingInvoiceState === 'draft') {
    const current = context.sqlite
      .prepare('SELECT CAST(total_minor AS TEXT) total,invoice_number FROM invoice WHERE id=?')
      .get(readiness.existingInvoiceId) as { total: string; invoice_number: string | null } | undefined;
    // Records no invoice holds yet (e.g. expenses still waiting for a decision) keep the
    // screen open on this draft so they can be fixed here, instead of "already on an invoice".
    const waiting =
      current?.total === dryRun.totals.totalMinor &&
      openSources(context, {
        projectId: input.projectId,
        billingRuleId: stream.id,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
      }).length > 0;
    if (current?.total === dryRun.totals.totalMinor && !waiting)
      return {
        preview: {
          ...base,
          state: 'existing',
          existingInvoice: { id: readiness.existingInvoiceId, state: 'draft', number: null },
          totalMinor: current.total,
        },
        selection: null,
      reasons: collected,
      lines: [],
      };
    updatesDraft = true;
  }
  // What would stop issuing later (exact: the real issue path ran in a rolled-back savepoint).
  const issuer = [
    ...(dryRun.issue.ok
      ? []
      : groupedWarnings(context, dryRun.issue.reasons, () => 'issue').map((warning) =>
          warning.code === 'issue_blocked' && !dryRun.issue.ok
            ? { ...warning, message: dryRun.issue.message }
            : warning,
        )),
    ...issuerWarnings(invoice),
  ];
  const separateExpenses =
    stream.streamType === 'labor' &&
    !stream.includeExpenses &&
    alternatives.some(
      (candidate) =>
        candidate.streamType === 'expense' &&
        candidate.effectiveFrom <= input.periodEnd &&
        (!candidate.effectiveTo || candidate.effectiveTo >= input.periodStart),
    );
  if (updatesDraft)
    issuer.push({ code: 'updates_existing_draft', severity: 'info', count: 0, minutes: 0, fix: 'invoice' });
  // Rates typed on the draft page in another currency than this invoice's are dropped by the
  // rebuild (their quantity stays): say so.
  const droppedDraftRates = draftRatesDropped(invoice);
  if (droppedDraftRates)
    issuer.push({ code: 'line_rate_currency_changed', severity: 'info', count: droppedDraftRates, minutes: 0, fix: null });
  if (separateExpenses)
    issuer.push({ code: 'expenses_separate', severity: 'info', count: 0, minutes: 0, fix: null });
  const numberPreview = invoice.draft_number_preview as { number?: string | null } | null;
  return {
    preview: {
      ...base,
      state: 'ready',
      mode,
      currency: dryRun.totals.currency,
      defaultLineGrouping: invoice.line_grouping === 'hour_type' || invoice.line_grouping === 'detailed'
        ? invoice.line_grouping : 'worker',
      hourTypeRows: hourTypeRowsOf(dryRun.lines),
      groups: withLaborDescriptions(withWorkedMinutes(groupLines(context, dryRun.lines), dryRun.overrides), dryRun.lines),
      subtotalMinor: dryRun.totals.subtotalMinor,
      taxMinor: dryRun.totals.taxMinor,
      totalMinor: dryRun.totals.totalMinor,
      taxProfileName: invoice.tax_profile_name ? String(invoice.tax_profile_name) : null,
      taxes: (dryRun.preview.taxes ?? []).map((tax) => ({
        name: String((tax as Row).name ?? ''),
        basisPoints: Number((tax as Row).basis_points ?? 0),
      })),
      purchaseNo: invoicePurchaseNo(invoice),
      dueDate: invoice.due_date ? String(invoice.due_date) : null,
      paymentTermsDays:
        invoice.payment_terms_days === null || invoice.payment_terms_days === undefined
          ? null
          : Number(invoice.payment_terms_days),
      provisionalNumber: numberPreview?.number ? String(numberPreview.number) : null,
      sourceCount: dryRun.lines.filter((line) => line.sourceType.startsWith('repeat_') || ['time', 'expense', 'milestone'].includes(line.sourceType))
        .length,
      warnings: [...excluded, ...issuer],
      issuerLegalEntityId: invoice.issuer_legal_entity_id ? String(invoice.issuer_legal_entity_id) : null,
      ...fxPreviewOf(invoice, dryRun.lines),
    },
    selection,
    reasons: collected,
    lines: dryRun.lines,
  };
}

/** How many draft-page rates the (dry-run) rebuild dropped because the currency changed. */
function draftRatesDropped(invoice: Row): number {
  try {
    const snapshot = typeof invoice.snapshot_json === 'string' ? JSON.parse(invoice.snapshot_json) : invoice.snapshot_json;
    const count = Number((snapshot as Row | null)?.linePricingRatesDropped ?? 0);
    return Number.isSafeInteger(count) && count > 0 ? count : 0;
  } catch {
    return 0;
  }
}

/** preview.fx of a dry-run draft (present only when the draft was converted). */
function fxPreviewOf(invoice: Row, lines: readonly EngineLine[]): { fx?: QuickInvoiceFx } {
  const fx = invoiceSnapshotFx(invoice.snapshot_json);
  if (!fx) return {};
  return {
    fx: {
      functionalCurrency: fx.functionalCurrency,
      documentCurrency: fx.documentCurrency,
      rate: fx.rate,
      rateSource: fx.rateSource,
      rateDate: fx.rateDate,
      stale: fx.stale,
      staleAcknowledged: fx.staleAcknowledged,
      proposal: fx.proposal,
      functionalSubtotalMinor: fx.functionalSubtotalMinor,
      functionalTaxMinor: fx.functionalTaxMinor,
      functionalTotalMinor: fx.functionalTotalMinor,
      lines: lines.flatMap((line) => {
        const lineFx = invoiceLineFx(line as unknown as Row);
        if (!lineFx) return [];
        return [{
          sourceType: line.sourceType,
          sourceId: line.sourceId ?? null,
          description: line.description,
          method: lineFx.method,
          fromUnitMinor: lineFx.sourceUnitPriceMinor,
          toUnitMinor: line.unitPriceMinor,
          fromSubtotalMinor: lineFx.sourceSubtotalMinor,
          toSubtotalMinor: line.subtotalMinor,
          quantityNumerator: Number(line.quantityNumerator),
          quantityDenominator: Number(line.quantityDenominator) || 1,
          // A rate typed on New invoice (a row edit, in the document currency): "Change rate"
          // previews it converted like Apply converts it.
          typedUnitMinor:
            parseSnapshot(line.snapshotJson).rowEdit && line.unitPriceMinor !== lineFx.convertedUnitPriceMinor
              ? line.unitPriceMinor
              : null,
        }];
      }),
      bank: { ok: fx.bank?.source !== 'missing', source: fx.bank?.source ?? 'missing' },
      blockers: invoiceFxIssueBlockers(invoice.snapshot_json),
    },
  };
}

const HARD_SOURCE_CODES = new Set([
  'source_not_billable',
  'source_recharged_to_supplier',
  'source_already_reserved',
  'source_requires_remaining_period_billing',
]);

/**
 * Records the worker sent that still need an approval step before they can be invoiced:
 * submitted entries, and approved ones still waiting for the finance step. Other people's
 * drafts and entries returned for changes are theirs (owner decision 2026-11-19): never
 * offered as "Approve & include" and never projected. The acting owner's OWN drafts are the
 * exception (owner decision 2026-11-17): he may submit and approve them in one step here.
 */
export function pendingInvoiceSources(
  sources: readonly InvoiceCompositionSource[],
  actor?: { userId: string; role: string } | null,
): InvoiceCompositionSource[] {
  return sources.filter(
    (source) =>
      source.containingInvoice === null &&
      !source.blockers.some((reason) => HARD_SOURCE_CODES.has(reason.code)) &&
      // D6: Finance never takes the operational approval step; submitted records wait
      // for the owner or the project manager (awaitingReviewInvoiceSources).
      ((source.approvalState === 'submitted' && actor?.role !== 'finance_admin') ||
        (source.approvalState === 'approved' && !source.financeAccepted) ||
        (ownUnsent(source, actor) && ['draft', 'needs_changes'].includes(source.approvalState))),
  );
}

/**
 * D6: for Finance, records the worker sent that the owner or the project manager has not
 * approved yet. Shown as information ("waiting for owner/PM approval"), never approvable
 * from the invoice and never on it.
 */
export function awaitingReviewInvoiceSources(
  sources: readonly InvoiceCompositionSource[],
  actor?: { userId: string; role: string } | null,
): InvoiceCompositionSource[] {
  if (actor?.role !== 'finance_admin') return [];
  return sources.filter(
    (source) =>
      source.containingInvoice === null &&
      !source.blockers.some((reason) => HARD_SOURCE_CODES.has(reason.code)) &&
      source.approvalState === 'submitted',
  );
}

/** The owner's own unsent records (the only unsent records approvable from the invoice). */
function ownUnsent(source: InvoiceCompositionSource, actor?: { userId: string; role: string } | null): boolean {
  return Boolean(actor && actor.role === 'owner_admin' && source.workerId === actor.userId);
}

/** Other people's drafts and returned entries: shown apart, left out of the invoice. */
export function unsentInvoiceSources(
  sources: readonly InvoiceCompositionSource[],
  actor?: { userId: string; role: string } | null,
): InvoiceCompositionSource[] {
  return sources.filter(
    (source) =>
      source.containingInvoice === null &&
      !source.blockers.some((reason) => HARD_SOURCE_CODES.has(reason.code)) &&
      ['draft', 'needs_changes'].includes(source.approvalState) &&
      !ownUnsent(source, actor),
  );
}

const ATTENTION_CODES: Record<string, QuickInvoiceAttention['kind']> = {
  missing_client_rate: 'clientRate',
  missing_overtime_client_rate: 'clientRate',
  ambiguous_client_rate: 'clientRate',
  hybrid_requires_hourly_client_rates: 'clientRate',
  missing_internal_cost: 'workerCost',
  missing_compensation_rule: 'workerCost',
  missing_expense_classification: 'expenseTreatment',
  missing_expense_finance_projection: 'expenseTreatment',
  missing_issuer_settings: 'issuerBank',
  missing_purchase_order: 'purchaseOrder',
  missing_billing_stream: 'billingSetup',
  canonical_legal_entity_revision_required: 'issuerAuthority',
};
/** Handled by "Approve & include" (or simply the selection), never listed separately. */
const APPROVAL_CODES = new Set([
  'pending_time_submission',
  'pending_time_approval',
  'pending_time_finance_review',
  'pending_expense_approval',
  'pending_expense_submission',
  'complete_client_billing_group_required',
  'source_not_billable',
  'source_recharged_to_supplier',
  'no_billable_sources',
  'no_new_client_unit_charges',
  'updates_existing_draft',
]);
const CLIENT_RATE_CODES = new Set([
  'missing_client_rate',
  'missing_overtime_client_rate',
  'ambiguous_client_rate',
  'hybrid_requires_hourly_client_rates',
]);
const COST_CODES = new Set(['missing_internal_cost', 'missing_compensation_rule']);
const KIND_ORDER: QuickInvoiceAttention['kind'][] = [
  'approve',
  'unsent',
  'clientRate',
  'workerCost',
  'expenseTreatment',
  'expenseSetup',
  'clientDetails',
  'billingSetup',
  'issuerAuthority',
  'issuerBank',
  'other',
  'purchaseOrder',
];

function latestReturnReasons(context: Context, ids: readonly string[]): Map<string, string> {
  const reasons = new Map<string, string>();
  if (!ids.length) return reasons;
  for (let offset = 0; offset < ids.length; offset += 400) {
    const batch = ids.slice(offset, offset + 400);
    for (const row of context.sqlite
      .prepare(
        `SELECT entity_id id,reason FROM approval_event WHERE to_state='needs_changes' AND reason IS NOT NULL
           AND entity_id IN (${batch.map(() => '?').join(',')}) ORDER BY occurred_at`,
      )
      .all(...batch) as Array<{ id: string; reason: string }>)
      reasons.set(row.id, row.reason);
  }
  return reasons;
}

/** Suggested client rate: the project-wide rate, else this person's latest rate for the client. */
function suggestedRate(context: Context, projectId: string, workerId: string, date: string): string | null {
  const row = context.sqlite
    .prepare(
      `SELECT CAST(COALESCE(CASE WHEN rate_basis='hourly' THEN hourly_rate_minor ELSE unit_rate_minor END,0) AS TEXT) minor
         FROM client_labor_rate r
        WHERE rate_basis='hourly' AND (
              (r.project_id=? AND r.worker_id IS NULL AND r.category IS NULL AND r.effective_from<=? AND (r.effective_to IS NULL OR r.effective_to>=?))
           OR (r.worker_id=? AND r.project_id IN (SELECT id FROM project WHERE client_id=(SELECT client_id FROM project WHERE id=?))))
        ORDER BY (r.project_id=? AND r.worker_id IS NULL) DESC, r.effective_from DESC LIMIT 1`,
    )
    .get(projectId, date, date, workerId, projectId, projectId) as { minor: string } | undefined;
  return row && BigInt(row.minor) > 0n ? row.minor : null;
}

function clientOf(context: Context, projectId: string): QuickInvoiceClient | null {
  const row = context.sqlite
    .prepare(
      `SELECT c.id,c.version,c.display_name,c.legal_name,c.billing_address,c.billing_email,
              ${context.sqlite.prepare("SELECT 1 FROM pragma_table_info('client') WHERE name='tax_id'").get() ? 'c.tax_id' : 'NULL'} tax_id
         FROM project p JOIN client c ON c.id=p.client_id WHERE p.id=?`,
    )
    .get(projectId) as Row | undefined;
  if (!row) return null;
  const clean = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
  return {
    id: String(row.id),
    version: Number(row.version),
    name: String(row.display_name || row.legal_name || ''),
    legalName: String(row.legal_name || ''),
    billingAddress: clean(row.billing_address),
    billingEmail: clean(row.billing_email),
    taxId: clean(row.tax_id),
  };
}

function people(
  context: Context,
  sources: readonly InvoiceCompositionSource[],
): Map<string, QuickInvoiceAttentionPerson> {
  const names = new Map<string, QuickInvoiceAttentionPerson>();
  for (const source of sources) {
    const person = names.get(source.workerId) ?? {
      workerId: source.workerId,
      name: personDisplayName(source.workerName) || '—',
      minutes: 0,
      count: 0,
      fromDate: source.date,
      sources: [],
    };
    person.count += 1;
    person.minutes += source.type === 'time' ? Number(source.minutes ?? 0) : 0;
    if (source.date < (person.fromDate ?? source.date)) person.fromDate = source.date;
    person.sources!.push({ type: source.type, id: source.id, version: source.version });
    names.set(source.workerId, person);
  }
  void context;
  return names;
}

function repeatDestinationIssuer(context: Context, preview: QuickInvoicePreview) {
  return preview.issuerLegalEntityId ?? (preview.stream
    ? context.sqlite.prepare('SELECT legal_entity_id FROM billing_rule WHERE id=?').get(preview.stream.id)?.legal_entity_id
    : null);
}

function buildAttention(
  context: Context,
  input: QuickInvoiceInput,
  base: Computed,
  projected: Computed | null,
  inventory: readonly InvoiceCompositionSource[],
  pending: readonly InvoiceCompositionSource[],
  client: QuickInvoiceClient | null,
  unsent: readonly InvoiceCompositionSource[] = [],
  awaitingReview: readonly InvoiceCompositionSource[] = [],
  projectExpenses: readonly InvoiceCompositionSource[] = [],
): { attention: QuickInvoiceAttention[]; expenseRows: QuickInvoiceExpenseRow[]; expenseRowsTotal: number } {
  const items: QuickInvoiceAttention[] = [];
  const byId = new Map(inventory.map((source) => [`${source.id}`, source]));
  const today = new Date().toISOString().slice(0, 10);

  // 1. Approval: one row per person, whatever state the worker left the records in.
  if (pending.length) {
    const pendingIds = new Set(pending.map((source) => source.id));
    const projectedByWorker = new Map<string, bigint>();
    for (const line of projected?.lines ?? []) {
      if (!pendingIds.has(line.sourceId)) continue;
      const worker = byId.get(line.sourceId)?.workerId;
      if (worker)
        projectedByWorker.set(worker, (projectedByWorker.get(worker) ?? 0n) + BigInt(line.subtotalMinor));
    }
    const returned = latestReturnReasons(
      context,
      pending.filter((source) => source.approvalState === 'needs_changes').map((source) => source.id),
    );
    const grouped = people(context, pending);
    for (const person of grouped.values()) {
      const mine = pending.filter((source) => source.workerId === person.workerId);
      person.states = {
        draft: mine.filter((source) => source.approvalState === 'draft').length,
        submitted: mine.filter((source) => source.approvalState === 'submitted').length,
        returned: mine.filter((source) => source.approvalState === 'needs_changes').length,
        financePending: mine.filter((source) => source.approvalState === 'approved').length,
      };
      person.returnedReason =
        mine.map((source) => returned.get(source.id)).find((reason) => Boolean(reason)) ?? null;
      person.futureCount = mine.filter((source) => source.date > today).length;
      person.expenseCount = mine.filter((source) => source.type === 'expense').length;
      // Approving cannot include an expense until the client treatment is decided.
      person.unclassifiedExpenseCount = mine.filter(
        (source) => source.type === 'expense' && source.classificationState === 'unclassified',
      ).length;
      const amount = projectedByWorker.get(person.workerId);
      if (amount !== undefined) person.projectedMinor = amount.toString();
    }
    const list = [...grouped.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
    items.push({
      kind: 'approve',
      blocks: base.preview.state === 'ready' ? 'none' : 'create',
      people: list.slice(0, 25),
      totalCount: list.length,
      minutes: list.reduce((total, person) => total + person.minutes, 0),
    });
  }

  // 1b. Not sent by the worker yet (drafts, returned for changes): information only. They are
  // not on this invoice and cannot be approved from here; the worker sends them first.
  if (unsent.length) {
    const grouped = [...people(context, unsent).values()].sort(
      (a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name),
    );
    for (const person of grouped) {
      const mine = unsent.filter((source) => source.workerId === person.workerId);
      person.states = {
        draft: mine.filter((source) => source.approvalState === 'draft').length,
        submitted: 0,
        returned: mine.filter((source) => source.approvalState === 'needs_changes').length,
        financePending: 0,
      };
      person.expenseCount = mine.filter((source) => source.type === 'expense').length;
      delete person.sources;
    }
    items.push({
      kind: 'unsent',
      blocks: 'none',
      people: grouped.slice(0, 25),
      totalCount: grouped.length,
      minutes: grouped.reduce((total, person) => total + person.minutes, 0),
    });
  }

  // 1c. D6 (Finance): sent by the worker, waiting for the owner or the project manager.
  // Information only: Finance cannot approve them and they are not on this invoice.
  if (awaitingReview.length) {
    const grouped = [...people(context, awaitingReview).values()].sort(
      (a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name),
    );
    for (const person of grouped) {
      const mine = awaitingReview.filter((source) => source.workerId === person.workerId);
      person.states = { draft: 0, submitted: mine.length, returned: 0, financePending: 0 };
      person.expenseCount = mine.filter((source) => source.type === 'expense').length;
      delete person.sources;
    }
    items.push({
      kind: 'unsent',
      reviewWaiting: true,
      blocks: 'none',
      people: grouped.slice(0, 25),
      totalCount: grouped.length,
      minutes: grouped.reduce((total, person) => total + person.minutes, 0),
    });
  }

  // 2–4. Rates, costs, expense treatment from the engine reasons of the projected selection.
  const reasons = (projected ?? base).reasons;
  const issueCodes = new Set(
    (projected ?? base).preview.warnings
      .filter((warning) => warning.severity === 'issue')
      .map((warning) => warning.code),
  );
  const perKind = new Map<string, Set<string>>();
  const otherCodes = new Map<string, Set<string>>();
  // One leave-out rule for the selection and for what blocks it (owner review 2026-11-29):
  // the records of a person left out of this invoice never ask for a rate or a cost here.
  const leaveOut = leftOutSource(input);
  const leftOutIds = new Set(
    leaveOut ? inventory.filter((source) => leaveOut(source)).map((source) => source.id) : [],
  );
  const onThisInvoice = (reason: ReadinessReason) => !(reason.sourceId && leftOutIds.has(reason.sourceId));
  for (const reason of reasons) {
    if (!onThisInvoice(reason)) continue;
    const kind = ATTENTION_CODES[reason.code];
    if (kind && ['clientRate', 'workerCost', 'expenseTreatment'].includes(kind)) {
      const ids = perKind.get(kind) ?? new Set<string>();
      if (reason.sourceId) ids.add(reason.sourceId);
      perKind.set(kind, ids);
    } else if (!kind && !APPROVAL_CODES.has(reason.code)) {
      const ids = otherCodes.get(reason.code) ?? new Set<string>();
      if (reason.sourceId) ids.add(reason.sourceId);
      otherCodes.set(reason.code, ids);
    }
  }
  const unsentIds = new Set([...unsent, ...awaitingReview].map((source) => source.id));
  for (const kind of ['clientRate', 'workerCost'] as const) {
    const ids = perKind.get(kind);
    if (!ids?.size) continue;
    // Records another draft already holds are priced there, not here.
    const sources = [...ids]
      .map((id) => byId.get(id))
      .filter((source): source is InvoiceCompositionSource => Boolean(source) && source!.containingInvoice === null)
      // Hours the worker has not sent are not on this invoice: their rate is asked once sent.
      .filter((source) => !unsentIds.has(source.id));
    if (!sources.length) continue;
    const grouped = [...people(context, sources).values()].sort((a, b) => b.minutes - a.minutes);
    for (const person of grouped) {
      if (kind === 'clientRate')
        person.suggestedRateMinor = suggestedRate(context, input.projectId, person.workerId, person.fromDate ?? input.periodStart);
      delete person.sources;
    }
    const codes = kind === 'clientRate' ? CLIENT_RATE_CODES : COST_CODES;
    const present = new Set(reasons.filter((reason) => reason.sourceId && ids.has(reason.sourceId)).map((reason) => reason.code));
    items.push({
      kind,
      ...(kind === 'workerCost'
        ? { payMissing: present.has('missing_compensation_rule'), costMissing: present.has('missing_internal_cost') }
        : {}),
      // Missing only on records still waiting for approval: issuing what is approved now
      // stays possible; once approved (or for approved records) it must be fixed first.
      blocks:
        base.reasons.some(
          (reason) =>
            codes.has(reason.code) && onThisInvoice(reason) && !(reason.sourceId && unsentIds.has(reason.sourceId)),
        ) ||
        base.preview.state !== 'ready'
          ? 'create'
          : 'none',
      people: grouped.slice(0, 25),
      totalCount: grouped.length,
      minutes: grouped.reduce((total, person) => total + person.minutes, 0),
    });
  }
  const excluded = new Set(input.excludedExpenseIds ?? []);
  // Other people's drafts and returned expenses are not on this invoice (listed under "Not
  // sent by the worker yet"): never offered for a client decision and never blocking.
  const unclassified = [...(perKind.get('expenseTreatment') ?? [])].filter(
    (id) =>
      !excluded.has(id) &&
      !unsentIds.has(id) &&
      byId.get(id)?.containingInvoice == null &&
      !byId.get(id)?.rechargedToSupplier,
  );
  const expenses = inventory.filter((source) => source.type === 'expense' && !unsentIds.has(source.id));
  const expenseRows: QuickInvoiceExpenseRow[] = [];
  const picked = new Set(input.includedExpenseIds ?? []);
  if (projectExpenses.length) {
    const detail = context.sqlite.prepare(
      `SELECT client_treatment,billing_treatment,markup_bps,category FROM ${currentExpenseSql(context.sqlite)} WHERE id=?`,
    );
    const policies = new AssignmentExpensePolicyRepository(context.sqlite);
    const frozenReceipts = new Map<string,ReturnType<typeof repeatableInvoiceLines>>();
    const destinationIssuer = repeatDestinationIssuer(context, base.preview);
    for (const source of projectExpenses) {
      const holder = source.containingInvoice?.id;
      if (holder && !frozenReceipts.has(holder)) frozenReceipts.set(holder, repeatableInvoiceLines(context.sqlite,input.projectId,holder));
      const prior = holder ? frozenReceipts.get(holder)?.filter(line => line.sourceType==='expense' && line.sourceId===source.id && line.currency===base.preview.currency && line.issuerId===destinationIssuer) : undefined;
      const repeat = prior?.length === 1 ? prior[0] : undefined;
      const row = (detail.get(source.id) ?? {}) as Row;
      let policyAvailable = false;
      if (source.classificationState === 'unclassified')
        try {
          const policy = policies.preview(context.principal, source.id);
          policyAvailable =
            policy.issues.length === 0 && !!policy.policy && !!policy.clientTreatment && !!policy.billingTreatment;
        } catch {
          policyAvailable = false;
        }
      const foreign = String(source.originalCurrency ?? source.currency) !== base.preview.currency;
      const current = foreign
        ? currentCurrencyConversion(context.sqlite, 'expense', source.id, base.preview.currency)
        : null;
      const confirmed =
        current?.sourceCurrency === String(source.originalCurrency ?? source.currency) &&
        current.documentDate === source.date &&
        current.sourceAmountMinor === String(source.originalAmountMinor ?? source.amountMinor ?? '')
          ? current
          : null;
      const outsidePeriod = source.date < input.periodStart || source.date > input.periodEnd;
      expenseRows.push({
        ...(repeat ? {repeatCharge:{invoiceId:repeat.invoiceId, revision:repeat.revision, lineId:repeat.lineId, amountMinor:repeat.subtotalMinor}} : {}),
        outsidePeriod,
        selected: source.approvalState === 'approved' && !excluded.has(source.id) && !leaveOut?.(source) && (!outsidePeriod || picked.has(source.id)) &&
          source.blockers.length === 0 && source.containingInvoice === null,
        ref: { type: 'expense', id: source.id, version: source.version },
        // The screen puts the category in words (localized); never the stored code.
        label: source.summary ?? '',
        category: String(row.category ?? ''),
        date: source.date,
        workerName: personDisplayName(source.workerName),
        amountMinor: String(source.originalAmountMinor ?? source.amountMinor ?? '0'),
        currency: String(source.originalCurrency ?? source.currency),
        approvalState: source.approvalState,
        classificationState: String(source.classificationState ?? ''),
        clientTreatment: String(row.client_treatment ?? ''),
        decisions: source.decisions,
        billingTreatment: String(row.billing_treatment ?? ''),
        markupBps: Number(row.markup_bps ?? 0),
        locked: source.containingInvoice !== null || Boolean(source.rechargedToSupplier) || source.approvalState === 'locked',
        containingInvoice: source.containingInvoice,
        policyAvailable,
        foreign,
        conversion: confirmed
          ? { rate: confirmed.rate, amountMinor: confirmed.targetAmountMinor, rateSource: confirmed.rateSource }
          : null,
        excluded: excluded.has(source.id),
        rechargedToSupplier: source.rechargedToSupplier ?? null,
      });
    }
  }
  // Unclassified expenses always need a decision before approval, even without an engine reason.
  for (const source of expenses)
    if (
      source.classificationState === 'unclassified' &&
      source.containingInvoice === null &&
      !source.rechargedToSupplier &&
      !excluded.has(source.id) &&
      // A person's expenses left out of this invoice ask for no client decision here either.
      !leftOutIds.has(source.id) &&
      !unclassified.includes(source.id)
    )
      unclassified.push(source.id);
  if (unclassified.length)
    items.push({
      kind: 'expenseTreatment',
      blocks: 'create',
      expenseIds: unclassified.slice(0, 50),
      totalCount: unclassified.length,
    });

  // 5. Client details (saved on the client; drafts read it live, issuing freezes it).
  if (client && clientBillingIssues(client).length)
    items.push({ kind: 'clientDetails', blocks: 'none', totalCount: 1 });

  // 6–8. Billing setup, issuer bank details, other engine reasons, PO.
  const warnings = (projected ?? base).preview.warnings;
  if (warnings.some((warning) => warning.code === 'missing_billing_stream')) {
    const entities = issuerChoices(context, base.preview.currency);
    const taxProfiles = (context.repository.listTaxProfiles(context.principal) as Row[])
      .filter((profile) => String(profile.currency) === base.preview.currency && String(profile.status) === 'active')
      .map((profile) => ({
        id: String(profile.id),
        name: String(profile.name),
        legalEntityId: profile.legal_entity_id ? String(profile.legal_entity_id) : null,
        basisPoints: (() => {
          try {
            return (JSON.parse(String(profile.components_json ?? '[]')) as Array<{ basisPoints: string }>).reduce(
              (total, component) => total + Number(component.basisPoints ?? 0),
              0,
            );
          } catch {
            return 0;
          }
        })(),
      }));
    items.push({ kind: 'billingSetup', blocks: 'create', totalCount: 1, billingSetup: { legalEntities: entities, taxProfiles } });
  }
  if (warnings.some((warning) => warning.code === 'canonical_legal_entity_revision_required')) {
    const streamId = (projected ?? base).preview.stream?.id;
    const rule = streamId
      ? (context.sqlite.prepare('SELECT legal_entity_id FROM billing_rule WHERE id=?').get(streamId) as
          | { legal_entity_id: string | null }
          | undefined)
      : undefined;
    items.push({
      kind: 'issuerAuthority',
      blocks: 'issue',
      totalCount: 1,
      issuerAuthority: {
        legalEntities: issuerChoices(context, base.preview.currency),
        current: rule?.legal_entity_id ?? null,
      },
    });
  }
  const issuerId = (projected ?? base).preview.issuerLegalEntityId;
  if (warnings.some((warning) => warning.code === 'missing_issuer_settings') && issuerId) {
    const entity = (context.repository.listLegalEntities(context.principal) as unknown as Row[])
      .find((candidate) => String(candidate.id) === issuerId) as Row | undefined;
    const settings = entity?.document_settings as Row | undefined;
    if (settings)
      items.push({
        kind: 'issuerBank',
        blocks: 'none',
        totalCount: 1,
        issuer: {
          legalEntityId: issuerId,
          currency: String(settings.currency),
          version: Number(settings.version ?? 0),
          bankName: String(settings.bankName ?? ''),
          bankAccountNumber: String(settings.bankAccountNumber ?? ''),
        },
      });
  }
  for (const warning of warnings) {
    if (ATTENTION_CODES[warning.code] || APPROVAL_CODES.has(warning.code) || warning.code === 'expenses_separate')
      continue;
    if (warning.severity === 'excluded' && !otherCodes.has(warning.code)) continue;
    items.push({
      kind: 'other',
      code: warning.code,
      blocks: warning.severity === 'blocker' ? 'create' : warning.severity === 'issue' || issueCodes.has(warning.code) ? 'issue' : 'none',
      totalCount: warning.count,
      minutes: warning.minutes,
      fix: warning.fix,
      ...(warning.message ? { message: warning.message } : {}),
      ...(warning.params ? { params: warning.params } : {}),
    });
  }
  if (warnings.some((warning) => warning.code === 'missing_purchase_order')) {
    const project = context.sqlite
      .prepare('SELECT version,po_number FROM project WHERE id=?')
      .get(input.projectId) as { version: number; po_number: string | null } | undefined;
    if (project)
      items.push({
        kind: 'purchaseOrder',
        blocks: 'none',
        totalCount: 1,
        project: { id: input.projectId, version: Number(project.version), poNumber: project.po_number },
      });
  }
  items.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  return { attention: items, expenseRows, expenseRowsTotal: expenseRows.length };
}

/**
 * A project invoiced for labor only (no expense stream, labor stream without expenses) whose
 * workers submitted expenses: nothing would ever bill them. Returns what a separate expense
 * stream would cover, starting at the earliest such expense but never inside dates already
 * billed by an expense invoice or an earlier expense-carrying stream.
 */
export function expenseStreamGap(context: Context, projectId: string): ExpenseStreamGap | null {
  const sqlite = context.sqlite;
  const labor = sqlite
    .prepare(
      `SELECT id,effective_from,include_expenses FROM billing_rule WHERE project_id=? AND enabled=1
          AND stream_type='labor' AND effective_to IS NULL ORDER BY effective_from DESC LIMIT 1`,
    )
    .get(projectId) as { id: string; effective_from: string; include_expenses: number } | undefined;
  if (!labor || Number(labor.include_expenses) === 1) return null;
  if (
    sqlite
      .prepare(
        `SELECT 1 FROM billing_rule WHERE project_id=? AND enabled=1 AND stream_type='expense'
            AND effective_to IS NULL LIMIT 1`,
      )
      .get(projectId)
  )
    return null;
  const floor = (
    sqlite
      .prepare(
        `SELECT MAX(d) d FROM (
           SELECT MAX(i.period_end) d FROM invoice i WHERE i.project_id=?
              AND i.state NOT IN ('void','cancelled','superseded')
              AND (EXISTS(SELECT 1 FROM invoice_source s WHERE s.invoice_id=i.id AND s.source_type='expense')
                OR EXISTS(SELECT 1 FROM billing_rule br WHERE br.id=i.billing_rule_id AND br.stream_type='expense'))
           UNION ALL
           SELECT MAX(bp.period_end) FROM billing_period bp JOIN billing_rule br ON br.id=bp.billing_rule_id
            WHERE br.project_id=? AND br.stream_type='expense'
           UNION ALL
           SELECT MAX(effective_to) FROM billing_rule WHERE project_id=? AND enabled=1
              AND (stream_type='expense' OR (stream_type='labor' AND include_expenses=1)))`,
      )
      .get(projectId, projectId, projectId) as { d: string | null }
  ).d;
  const next = floor ? shiftDay(floor, 1) : '0000-01-01';
  const from = next > labor.effective_from ? next : labor.effective_from;
  const rows = sqlite
    .prepare(
      `SELECT e.currency,CAST(SUM(e.amount_minor) AS TEXT) total,COUNT(*) n,MIN(e.spent_on) first
         FROM ${currentExpenseSql(sqlite)} e
        WHERE e.project_id=? AND e.approval_state IN ('submitted','approved') AND e.invoice_id IS NULL
          AND e.spent_on>=?
          AND ${OPEN_CUSTOMER_EXPENSE_SQL}
          AND NOT EXISTS(SELECT 1 FROM invoice_source s JOIN invoice i ON i.id=s.invoice_id
                WHERE s.source_type='expense' AND s.source_id=e.id
                  AND i.state NOT IN ('void','cancelled','superseded'))
        GROUP BY e.currency ORDER BY e.currency`,
    )
    .all(projectId, from) as Array<{ currency: string; total: string; n: number; first: string }>;
  if (!rows.length) return null;
  return {
    count: rows.reduce((total, row) => total + Number(row.n), 0),
    totals: rows.map((row) => ({ currency: row.currency, amountMinor: row.total })),
    effectiveFrom: rows.map((row) => row.first).sort()[0]!,
    laborRuleId: labor.id,
  };
}

const shiftDay = (value: string, days: number) =>
  new Date(Date.parse(`${value}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function compute(context: Context, input: QuickInvoiceInput): Computed {
  const base = computeCore(context, input);
  const preview = base.preview;
  const client = clientOf(context, input.projectId);
  const capabilities = {
    canApprove: ['owner_admin', 'finance_admin'].includes(context.principal.role),
    canCorrectHours: ['owner_admin', 'finance_admin'].includes(context.principal.role),
    role: context.principal.role,
  };
  let inventory: InvoiceCompositionSource[] = [];
  let projectExpenses: InvoiceCompositionSource[] = [];
  let hourRecords: QuickInvoicePreview['hourRecords'] = [];
  let pending: InvoiceCompositionSource[] = [];
  let unsent: InvoiceCompositionSource[] = [];
  let awaitingReview: InvoiceCompositionSource[] = [];
  let projected: Computed | null = null;
  const stream = preview.stream;
  if (stream && ['labor', 'expense'].includes(stream.streamType)) {
    const displayedSources = [
      ...context.repository.invoiceCompositionSources(context.principal, {
        projectId: input.projectId,
        billingRuleId: stream.id,
        periodStart: preview.periodStart,
        periodEnd: preview.periodEnd,
        includeAllProjectExpenses: true,
      }, input.focusHour).sources,
    ];
    // A linked hour outside the statement dates is shown only in the record viewer.
    const allSources = displayedSources.filter(row => row.type !== 'time' ||
      (row.date >= preview.periodStart && row.date <= preview.periodEnd));
    const destinationIssuer = repeatDestinationIssuer(context, preview);
    const previousHourInvoices = new Map<string, ReturnType<typeof repeatableInvoiceLines>>();
    hourRecords = displayedSources.filter(row => row.type === 'time').map(({
      id,workerId,workerName,date,minutes,category,summary,approvalState,financeAccepted,billabilityState,billingState,invoicedOutside,containingInvoice,
    }) => {
      if (containingInvoice && !previousHourInvoices.has(containingInvoice.id))
        previousHourInvoices.set(containingInvoice.id, repeatableInvoiceLines(context.sqlite,input.projectId,containingInvoice.id));
      const repeatLines = (containingInvoice ? previousHourInvoices.get(containingInvoice.id) : [])?.filter(
        line => line.sourceType === 'time' && line.sourceId === id && line.currency === preview.currency && line.issuerId === destinationIssuer
      ).map(line => ({ invoiceId:line.invoiceId, revision:line.revision, lineId:line.lineId, description:line.description, amountMinor:line.subtotalMinor })) ?? [];
      return {id,workerId,workerName,date,minutes,category,summary,approvalState,financeAccepted,billabilityState,billingState,invoicedOutside,containingInvoice,repeatLines};
    });
    // Receipts of days closed by an owner currency change can no longer be invoiced: only the
    // ones already on an invoice are still listed (project-currency-start.ts).
    const closedFrom = projectCurrencyStart(context.sqlite, input.projectId)?.day ?? null;
    projectExpenses = allSources.filter(source => source.type === 'expense' && source.approvalState !== 'void' &&
      !(closedFrom && source.date < closedFrom && !source.containingInvoice));
    const picked = new Set(input.includedExpenseIds ?? []);
    inventory = preview.state === 'existing' ? [] : allSources.filter(source =>
      source.type !== 'expense' || (source.date >= preview.periodStart && source.date <= preview.periodEnd) || picked.has(source.id));
    pending = pendingInvoiceSources(inventory, context.principal);
    unsent = unsentInvoiceSources(inventory, context.principal);
    awaitingReview = awaitingReviewInvoiceSources(inventory, context.principal);
    if (pending.length && capabilities.canApprove) {
      // Exact "if you approve" amount: the real approval commands and the real draft
      // engine run inside a savepoint that is always rolled back.
      context.sqlite.exec('SAVEPOINT quick_invoice_projection');
      try {
        context.repository.approvePendingForInvoice(context.principal, {
          projectId: input.projectId,
          sources: pending.map((source) => ({ type: source.type, id: source.id, version: source.version })),
          requestKey: `projection-${Date.now()}`,
          periodStart: preview.periodStart,
          periodEnd: preview.periodEnd,
          simulate: true,
        });
        // Same selection rules as the amount shown now: records that another draft (also a
        // draft for exactly these dates) already holds are never counted a second time.
        projected = computeCore(context, {
          ...input,
          periodStart: preview.periodStart,
          periodEnd: preview.periodEnd,
          billingRuleId: stream.id,
          forceSelection: true,
        });
      } catch {
        projected = null;
      } finally {
        context.sqlite.exec('ROLLBACK TO quick_invoice_projection');
        context.sqlite.exec('RELEASE quick_invoice_projection');
      }
    }
  }
  const { attention, expenseRows, expenseRowsTotal } = buildAttention(
    context,
    input,
    base,
    projected,
    inventory,
    pending,
    client,
    unsent,
    awaitingReview,
    projectExpenses,
  );
  // Expenses that no stream would ever bill (labor-only project): offer the one-step setup,
  // whatever the state of these dates (also "already on an invoice").
  if (stream?.streamType === 'labor' && capabilities.canApprove) {
    const gap = expenseStreamGap(context, input.projectId);
    if (gap) {
      attention.push({ kind: 'expenseSetup', blocks: 'none', totalCount: gap.count, expenseSetup: gap });
      attention.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
    }
  }
  const split = splitByPurchaseOrder(context, input, base, inventory);
  const projectedPreview = projected?.preview;
  const zeroIfNotReady = (state: string, value: string) => (state === 'ready' ? value : '0');
  return {
    ...base,
    preview: {
      ...preview,
      // An approval-only blocker is not "blocked": the checklist resolves it here.
      state:
        preview.state === 'empty' && projectedPreview?.state === 'ready' ? 'blocked' : preview.state,
      projected:
        projectedPreview && pending.length
          ? {
              state: projectedPreview.state,
              groups: projectedPreview.groups,
              defaultLineGrouping: projectedPreview.defaultLineGrouping,
              hourTypeRows: projectedPreview.hourTypeRows,
              subtotalMinor: projectedPreview.subtotalMinor,
              taxMinor: projectedPreview.taxMinor,
              totalMinor: projectedPreview.totalMinor,
              includedPendingMinor: (
                BigInt(zeroIfNotReady(projectedPreview.state, projectedPreview.totalMinor)) -
                BigInt(zeroIfNotReady(preview.state, preview.totalMinor))
              ).toString(),
              pendingCount: pending.length,
              pendingMinutes: pending.reduce((total, source) => total + Number(source.minutes ?? 0), 0),
            }
          : null,
      attention,
      expenseRows,
      expenseRowsTotal,
      streamCounts: openStreamCounts(context, input.projectId, preview.periodStart, preview.periodEnd),
      client,
      capabilities,
      suggestedPeriod: pending.length ? null : preview.suggestedPeriod,
      lateWork:
        preview.state === 'existing' || stream?.streamType !== 'labor'
          ? null
          : lateWork(context, input.projectId, preview.periodStart),
      overrides: normalizedOverrides(input),
      hourRecords,
      rateSources: [...new Map(inventory.filter((source) => source.type === 'time' && !source.containingInvoice
        && !['void','rejected','cancelled'].includes(source.approvalState)
        && !input.leaveOut?.hours.includes(source.workerId)).map((source) => [
          JSON.stringify([source.workerId,source.date,source.category]),
          { workerId:source.workerId,name:source.workerName,date:source.date,category:source.category },
        ])).values()],
      components: personComponents(input, preview, inventory),
      leaveOut: input.leaveOut
        ? {
            hours: [...input.leaveOut.hours],
            expenses: [...input.leaveOut.expenses],
            ...(input.leaveOut.sources?.length ? { sources: [...input.leaveOut.sources] } : {}),
          }
        : null,
      ...taxChoices(context, stream?.id ?? null),
      split,
    },
  };
}

const LEFT_OUT_CATEGORIES = new Set(['overtime', 'per_diem', 'allowance']);

/** Per-person parts of the invoice and which of them the user left out (see the type). */
function personComponents(
  input: QuickInvoiceInput,
  preview: QuickInvoicePreview,
  inventory: readonly InvoiceCompositionSource[],
): QuickInvoicePersonComponents[] {
  if (preview.state === 'existing' || !preview.stream || preview.stream.streamType === 'milestone') return [];
  const leftOut = new Set(
    (input.overrides?.people ?? [])
      .filter(
        (person) =>
          LEFT_OUT_CATEGORIES.has(String(person.category ?? '')) &&
          person.billedMinutes === 0 &&
          (person.rateMinor === undefined || person.rateMinor === null),
      )
      .map((person) => `${person.workerId}:${person.category}`),
  );
  const hoursOut = new Set(input.leaveOut?.hours ?? []);
  const expensesOut = new Set(input.leaveOut?.expenses ?? []);
  const open = inventory.filter(
    (source) =>
      source.containingInvoice === null && !['void', 'rejected', 'cancelled'].includes(source.approvalState),
  );
  const names = new Map<string, string>();
  for (const source of inventory) names.set(source.workerId, personDisplayName(source.workerName) || source.workerName);
  const groups = preview.groups;
  const ids = new Set<string>([
    ...open.map((source) => source.workerId),
    ...groups.map((group) => group.workerId ?? '').filter(Boolean),
    ...hoursOut,
    ...expensesOut,
    ...[...leftOut].map((key) => key.split(':')[0]!),
  ]);
  return [...ids]
    .map((workerId) => {
      const has = (kind: 'time' | 'expense') => open.some((source) => source.workerId === workerId && source.type === kind);
      const group = (match: (group: QuickInvoiceGroup) => boolean) =>
        groups.some((candidate) => candidate.workerId === workerId && match(candidate));
      return {
        workerId,
        name: names.get(workerId) ?? groups.find((candidate) => candidate.workerId === workerId)?.label ?? workerId,
        hours: { available: has('time') || hoursOut.has(workerId), included: !hoursOut.has(workerId) },
        overtime: {
          available:
            group((candidate) => candidate.kind === 'labor' && (candidate.category === 'overtime' || candidate.category === 'double_time')) ||
            leftOut.has(`${workerId}:overtime`),
          included: !leftOut.has(`${workerId}:overtime`) && !hoursOut.has(workerId),
        },
        perDiem: {
          available: group((candidate) => candidate.extraKind === 'per_diem') || leftOut.has(`${workerId}:per_diem`),
          included: !leftOut.has(`${workerId}:per_diem`),
        },
        allowance: {
          available: group((candidate) => candidate.extraKind === 'allowance') || leftOut.has(`${workerId}:allowance`),
          included: !leftOut.has(`${workerId}:allowance`),
        },
        expenses: { available: has('expense') || expensesOut.has(workerId), included: !expensesOut.has(workerId) },
      };
    })
    .filter((person) =>
      [person.hours, person.overtime, person.perDiem, person.allowance, person.expenses].some((part) => part.available),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * One invoice per assignment PO. Runs only when the invoice could be created now, the people
 * on it have different POs and no PO was typed for this invoice. Every part is priced by the
 * canonical engine (rolled-back dry run) with exactly its own records, so the amounts shown
 * are the amounts the drafts will carry.
 */
function splitByPurchaseOrder(
  context: Context,
  input: QuickInvoiceInput,
  base: Computed,
  inventory: readonly InvoiceCompositionSource[],
): QuickInvoiceSplit | null {
  const preview = base.preview;
  const stream = preview.stream;
  if (!stream || preview.state !== 'ready' || !['labor', 'expense'].includes(stream.streamType)) return null;
  if (input.overrides?.purchaseNo?.trim()) return null;
  const labels = new InvoiceLineLabels(context.sqlite, input.projectId);
  if (!labels.assignmentPos) return null;
  const model = context.sqlite.prepare('SELECT billing_model FROM project WHERE id=?').get(input.projectId) as
    | { billing_model: string }
    | undefined;
  // Fixed fees, caps and included hours belong to the project as a whole: never split them.
  if (model && ['hybrid', 'capped_tm'].includes(model.billing_model)) return null;
  if (base.lines.some((line) => !line.sourceType.startsWith('repeat_') && !['time', 'expense', 'billing_adjustment'].includes(line.sourceType))) return null;
  const refs =
    base.selection ??
    eligibleSelection(context, {
      projectId: input.projectId,
      billingRuleId: stream.id,
      periodStart: preview.periodStart,
      periodEnd: preview.periodEnd,
    }, leftOutSource(input), input.includedExpenseIds, input.overrides);
  const byId = new Map(inventory.map((source) => [`${source.type}:${source.id}`, source]));
  const billed = new Set(base.lines.map((line) => `${line.sourceType}:${line.sourceId}`));
  const groups = new Map<string, { poKey: string | null; refs: InvoiceCompositionSourceRef[]; people: Map<string, { workerId: string; name: string; minutes: number }> }>();
  const repeatsByPo = new Map<string, RepeatCharge[]>();
  for (const ref of refs) {
    const source = byId.get(`${ref.type}:${ref.id}`);
    if (!source) return null;
    const poKey = labels.po(source.workerId, source.date);
    const key = poKey ?? '';
    const group = groups.get(key) ?? { poKey, refs: [] as InvoiceCompositionSourceRef[], people: new Map() };
    group.refs.push(ref);
    const person = group.people.get(source.workerId) ?? {
      workerId: source.workerId,
      name: personDisplayName(source.workerName) || '—',
      minutes: 0,
    };
    if (source.type === 'time' && billed.has(`time:${source.id}`)) person.minutes += Number(source.minutes ?? 0);
    group.people.set(source.workerId, person);
    groups.set(key, group);
  }
  for (const repeat of context.repository.repeatChargesForStream(input.projectId,stream.id,preview.periodStart,preview.periodEnd)) {
    const key = repeat.purchaseNo ?? '';
    if (!groups.has(key)) groups.set(key,{poKey:repeat.purchaseNo,refs:[],people:new Map()});
    const rows = repeatsByPo.get(key) ?? [];
    rows.push(repeat.reference);
    repeatsByPo.set(key,rows);
  }
  if (groups.size < 2) return null;
  const parts: QuickInvoiceSplitPart[] = [];
  for (const group of [...groups.values()].sort((a, b) =>
    a.poKey === null ? 1 : b.poKey === null ? -1 : a.poKey.localeCompare(b.poKey),
  )) {
    const repeatCharges = repeatsByPo.get(group.poKey ?? '') ?? [];
    const dryRun = withPinnedLineEdits(context, input, base.lines, () =>
      context.repository.withRepeatCharges(repeatCharges, () => context.repository.invoiceDraftDryRun(
        context.principal, stream.id, preview.periodStart, preview.periodEnd, group.refs)));
    if (!dryRun.ok) return null;
    const invoice = dryRun.preview.invoice as Row;
    parts.push({
      poKey: group.poKey,
      purchaseNo: invoicePurchaseNo(invoice),
      people: [...group.people.values()].sort((a, b) => a.name.localeCompare(b.name)),
      sourceCount: dryRun.lines.filter((line) => ['time', 'expense'].includes(line.sourceType)).length,
      subtotalMinor: dryRun.totals.subtotalMinor,
      taxMinor: dryRun.totals.taxMinor,
      totalMinor: dryRun.totals.totalMinor,
      refs: group.refs, repeatCharges,
    } as QuickInvoiceSplitPart & { refs: InvoiceCompositionSourceRef[]; repeatCharges: RepeatCharge[] });
  }
  const totalMinor = parts.reduce((sum, part) => sum + BigInt(part.totalMinor), 0n).toString();
  return {
    parts,
    totalMinor,
    signature: parts.map((part) => `${part.poKey ?? '-'}=${part.totalMinor}`).join('|'),
  };
}

/** Server-side record selection of each split part (never sent to the browser). */
function splitRefs(part: QuickInvoiceSplitPart): InvoiceCompositionSourceRef[] {
  return (part as QuickInvoiceSplitPart & { refs?: InvoiceCompositionSourceRef[] }).refs ?? [];
}

function publicSplit(split: QuickInvoiceSplit | null): QuickInvoiceSplit | null {
  return split
    ? { ...split, parts: split.parts.map((part) => { const { refs: _refs, ...rest } = part as QuickInvoiceSplitPart & { refs?: unknown }; return rest; }) }
    : null;
}

/** Active tax profiles for the stream's issuer and currency (the tax chip's choices). */
function taxChoices(
  context: Context,
  ruleId: string | null,
): Pick<QuickInvoicePreview, 'taxOptions' | 'streamTaxProfileId'> {
  if (!ruleId) return { taxOptions: [], streamTaxProfileId: null };
  const rule = context.sqlite
    .prepare('SELECT tax_profile_id,currency,legal_entity_id FROM billing_rule WHERE id=?')
    .get(ruleId) as { tax_profile_id: string | null; currency: string; legal_entity_id: string } | undefined;
  if (!rule) return { taxOptions: [], streamTaxProfileId: null };
  const rows = context.sqlite
    .prepare(
      `SELECT tp.id,tp.name,COALESCE((SELECT SUM(basis_points) FROM tax_component tc WHERE tc.tax_profile_id=tp.id),0) bps
         FROM tax_profile tp WHERE tp.status='active' AND tp.currency=?
          AND (tp.legal_entity_id IS NULL OR tp.legal_entity_id=?) ORDER BY tp.name,tp.id LIMIT 50`,
    )
    .all(rule.currency, rule.legal_entity_id) as Array<{ id: string; name: string; bps: number }>;
  return {
    taxOptions: rows.map((row) => ({ id: row.id, name: row.name, basisPoints: Number(row.bps) })),
    streamTaxProfileId: rule.tax_profile_id,
  };
}

type ExpensePlan = {
  choice: QuickInvoiceExpenseChoice | null;
  /** Rearrange the project's streams to this before pricing (null: keep them). */
  convert: ExpenseInvoiceMode | null;
  /** Price the separate expense invoice too. */
  separate: boolean;
};

/**
 * Expenses on this invoice or on a separate one (owner request 2026-11-26). The choice is the
 * project's setting (its billing streams, else the client default); choosing the other one
 * here rearranges the streams from the first day neither stream has billed, which must not be
 * after these dates.
 */
function expensePlan(context: Context, input: QuickInvoiceInput): ExpensePlan {
  const none: ExpensePlan = { choice: null, convert: null, separate: false };
  if (!['owner_admin', 'finance_admin'].includes(context.principal.role)) return none;
  const arrangement = projectExpenseArrangement(context.sqlite, input.projectId);
  if (arrangement.streams === 'none') return none;
  if (input.billingRuleId) {
    const chosen = context.sqlite
      .prepare('SELECT stream_type FROM billing_rule WHERE id=? AND project_id=?')
      .get(input.billingRuleId, input.projectId) as { stream_type: string } | undefined;
    if (chosen?.stream_type !== 'labor') return none;
  }
  const streamsSeparate = arrangement.streams === 'separate';
  const requested = input.expenseInvoice ?? null;
  const explicit = requested !== null;
  const wanted = requested === 'setting' ? arrangement.mode === 'separate' : requested === 'separate';
  const needsChange = (mode: ExpenseInvoiceMode) =>
    mode === 'separate' ? !streamsSeparate : arrangement.streams !== 'same';
  // The arrangement can only change after what is already billed: not for earlier dates.
  const startFor = (mode: ExpenseInvoiceMode) =>
    needsChange(mode) ? expenseArrangementStart(context.sqlite, input.projectId, mode) : null;
  const usable = (mode: ExpenseInvoiceMode) => {
    if (!needsChange(mode)) return true;
    const from = startFor(mode);
    return from !== null && from <= input.periodStart;
  };
  const wantedMode: ExpenseInvoiceMode = wanted ? 'separate' : 'same';
  const applied = explicit && usable(wantedMode) ? wanted : streamsSeparate;
  const convert: ExpenseInvoiceMode | null =
    explicit && usable(wantedMode) && needsChange(wantedMode) ? wantedMode : null;
  const other: ExpenseInvoiceMode = applied ? 'same' : 'separate';
  return {
    choice: {
      separate: applied,
      setting: arrangement.mode,
      source: arrangement.source,
      streams: arrangement.streams,
      openCount: openStreamCounts(context, input.projectId, input.periodStart, input.periodEnd).expense,
      hasProjectExpenses: Boolean(context.sqlite.prepare(
        `SELECT 1 FROM ${currentExpenseSql(context.sqlite)} AS expense WHERE project_id=? AND approval_state IN ('submitted','approved') AND invoice_id IS NULL AND ${currentInvoiceExpenseSql('expense')} LIMIT 1`,
      ).get(input.projectId)),
      changesSetting: convert !== null,
      changeFrom: convert ? startFor(convert) : null,
      blockedFrom: usable(other) ? null : (startFor(other) ?? input.periodEnd),
      stayOpen: !applied && convert === null && arrangement.streams === 'labor_only',
    },
    convert,
    separate: applied,
  };
}

function moveExtras(context: Context, input: QuickInvoiceInput, placement: ExtrasPlacement): void {
  context.repository.moveInvoiceExtras(context.principal, {
    projectId: input.projectId,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    placement,
  });
}

function rearrange(context: Context, projectId: string, mode: ExpenseInvoiceMode): void {
  new ExpenseInvoiceSettingsRepository(context.sqlite, context.repository).setProjectMode(context.principal, {
    projectId,
    mode,
    via: 'invoice',
  });
}

/** The separate expense stream that covers the end of these dates, if any. */
function companionStream(
  context: Context, projectId: string, periodStart: string, periodEnd: string, customDates = false,
) {
  const streams = enabledStreams(context, projectId).filter((stream) => stream.streamType === 'expense');
  if (customDates) return chooseQuickInvoiceStream(streams, periodStart, periodEnd);
  return streams.filter((stream) =>
    stream.effectiveFrom <= periodEnd && (!stream.effectiveTo || stream.effectiveTo >= periodStart),
  ).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null;
}

/** Input of the expense invoice priced next to the hours invoice (its own PO only). */
function companionInput(input: QuickInvoiceInput, main: QuickInvoicePreview, billingRuleId: string): QuickInvoiceInput {
  const purchaseNo = input.overrides?.purchaseNo?.trim();
  // "Tax on hours" for this invoice (on/off) is recorded on both drafts of the pair, so both
  // snapshots carry the same decision. Expenses are never taxed, so the amount stays the same.
  const tax = input.overrides?.tax ?? null;
  // Per diem / allowance left out of this invoice: the expense invoice may be the one that
  // carries them, so the switch goes with it (it changes nothing where they are not billed).
  const extras = (input.overrides?.people ?? []).filter(
    (person) => person.category === 'per_diem' || person.category === 'allowance',
  );
  return {
    projectId: input.projectId,
    periodStart: main.periodStart,
    periodEnd: main.periodEnd,
    billingRuleId,
    customDates: input.customDates,
    overrides:
      purchaseNo || tax || extras.length || input.overrides?.extras?.length
        ? {
            ...(purchaseNo ? { purchaseNo } : {}),
            ...(tax ? { tax } : {}),
            ...(extras.length ? { people: extras } : {}),
            ...(input.overrides?.extras?.length ? { extras: input.overrides.extras } : {}),
          }
        : null,
    excludedExpenseIds: input.excludedExpenseIds ?? [],
    includedExpenseIds: input.includedExpenseIds ?? [],
    repeatCharges: input.repeatCharges,
    leaveOut: input.leaveOut ?? null,
  };
}

function previewProfit(context: Context, computed: Computed): QuickInvoiceProfit | undefined {
  const view = computed.preview;
  if (view.state !== 'ready') return undefined;
  return quickInvoiceProfit(context, {
    projectId: view.projectId, periodStart: view.periodStart, periodEnd: view.periodEnd,
    // Profit is in the project currency: a converted invoice counts its functional income.
    subtotalMinor: view.fx?.functionalSubtotalMinor ?? view.subtotalMinor, lines: computed.lines,
    workerExtrasWithHours: view.stream?.streamType === 'expense' && view.groups.some((group) => Boolean(group.extraKind)),
  });
}

function companionPreview(context: Context, input: QuickInvoiceInput, main: QuickInvoicePreview, simulated: boolean) {
  if (main.stream?.streamType !== 'labor') return null;
  const stream = companionStream(context, input.projectId, main.periodStart, main.periodEnd, input.customDates);
  if (!stream) return null;
  const scoped = companionInput(input, main, stream.id);
  // The full preview: its approvals and expense decisions are offered on this screen too.
  const computed = context.repository.withInvoiceOverrides(scoped.overrides, () => compute(context, scoped));
  const preview = computed.preview;
  const profit = previewProfit(context, computed);
  const companion: QuickInvoiceCompanion = {
    ...(profit ? { profit } : {}),
    state: preview.state,
    billingRuleId: simulated ? null : stream.id,
    periodStart: preview.periodStart,
    periodEnd: preview.periodEnd,
    currency: preview.currency,
    subtotalMinor: preview.subtotalMinor,
    taxMinor: preview.taxMinor,
    totalMinor: preview.totalMinor,
    sourceCount: preview.sourceCount,
    groups: preview.groups,
    warnings: preview.warnings,
    provisionalNumber: preview.provisionalNumber,
    existingInvoice: preview.existingInvoice,
  };
  return { companion, preview };
}

/**
 * The expense invoice's approvals and expense decisions, next to the hours invoice's own: the
 * same commands work for both (they never depend on the stream). They never block the hours
 * invoice; until they are done the expenses stay open.
 */
function mergeCompanionAttention(
  main: QuickInvoiceAttention[],
  extra: readonly QuickInvoiceAttention[],
): QuickInvoiceAttention[] {
  const items = main.map((item) => ({ ...item }));
  for (const item of extra) {
    if (item.kind === 'expenseTreatment') {
      if (!items.some((existing) => existing.kind === 'expenseTreatment'))
        items.push({ ...item, blocks: 'none' });
    } else if (item.kind === 'approve' && item.people?.length) {
      const own = items.find((existing) => existing.kind === 'approve');
      if (!own) {
        items.push({ ...item, blocks: 'none' });
        continue;
      }
      const people = [...(own.people ?? [])].map((person) => ({ ...person }));
      for (const person of item.people) {
        const same = people.find((existing) => existing.workerId === person.workerId);
        if (!same) people.push({ ...person, projectedMinor: undefined });
        else {
          same.count += person.count;
          same.sources = [...(same.sources ?? []), ...(person.sources ?? [])];
          same.expenseCount = (same.expenseCount ?? 0) + (person.expenseCount ?? 0);
          same.unclassifiedExpenseCount = (same.unclassifiedExpenseCount ?? 0) + (person.unclassifiedExpenseCount ?? 0);
          if (same.states && person.states)
            same.states = {
              draft: same.states.draft + person.states.draft,
              submitted: same.states.submitted + person.states.submitted,
              returned: same.states.returned + person.states.returned,
              financePending: same.states.financePending + person.states.financePending,
            };
        }
      }
      own.people = people;
      own.totalCount = people.length;
    }
  }
  return items.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

/** The per diem / allowance placement the screen asked for (absent: drafts keep theirs). */
function extrasOnOf(input: QuickInvoiceInput): ExtrasOn | null {
  return isExtrasOn(input.extrasOn) ? input.extrasOn : null;
}

/**
 * Open hours/expenses drafts of these dates that record another placement than the one asked
 * for: they are moved first (giver rebuilt, then receiver), so no day is held by the old draft.
 */
function draftsToMove(context: Context, input: QuickInvoiceInput): ExtrasPlacement | null {
  const on = extrasOnOf(input);
  if (on !== 'hours' && on !== 'expenses') return null;
  if (!extrasSeparateStreams(context.sqlite, input.projectId, input.periodStart, input.periodEnd)) return null;
  const drafts = context.sqlite
    .prepare(
      `SELECT json_extract(snapshot_json,'$.extrasPlacement') placement FROM invoice
        WHERE project_id=? AND state='draft' AND stream_type IN ('labor','expense') AND billing_rule_id IS NOT NULL
          AND period_start<=? AND period_end>=?`,
    )
    .all(input.projectId, input.periodEnd, input.periodStart) as Array<{ placement: string | null }>;
  const project = projectExtrasPlacement(context.sqlite, input.projectId);
  return drafts.some((draft) => (draft.placement === 'hours' || draft.placement === 'expenses' ? draft.placement : project) !== on)
    ? on
    : null;
}

function extrasChoice(context: Context, input: QuickInvoiceInput): QuickInvoiceExtrasChoice | null {
  if (new AssignmentExtrasResolver(context.sqlite, input.projectId).none) return null;
  const projectPlacement = projectExtrasPlacement(context.sqlite, input.projectId);
  const on = extrasOnOf(input) ?? 'setting';
  let placement: ExtrasPlacement = on === 'setting' ? projectPlacement : on;
  if (extrasOnOf(input) === null) {
    // No choice sent: an open draft of these dates keeps the placement it recorded.
    const kept = context.sqlite
      .prepare(
        `SELECT json_extract(snapshot_json,'$.extrasPlacement') placement FROM invoice
          WHERE project_id=? AND state='draft' AND stream_type IN ('labor','expense') AND billing_rule_id IS NOT NULL
            AND period_start<=? AND period_end>=? AND json_extract(snapshot_json,'$.extrasPlacement') IN ('hours','expenses')
          ORDER BY created_at DESC,id DESC LIMIT 1`,
      )
      .get(input.projectId, input.periodEnd, input.periodStart) as { placement: ExtrasPlacement } | undefined;
    if (kept) placement = kept.placement;
  }
  return { placement, projectPlacement, on };
}

/** Per diem / allowance switches of the expense invoice, when it is the one carrying them. */
function mergeCompanionComponents(
  main: readonly QuickInvoicePersonComponents[] | undefined,
  extra: readonly QuickInvoicePersonComponents[] | undefined,
): QuickInvoicePersonComponents[] | undefined {
  if (!main || !extra?.length) return main ? [...main] : main;
  const people = main.map((person) => ({ ...person }));
  for (const person of extra) {
    if (!person.perDiem.available && !person.allowance.available) continue;
    const own = people.find((candidate) => candidate.workerId === person.workerId);
    if (!own) {
      people.push({
        ...person,
        hours: { available: false, included: true },
        overtime: { available: false, included: true },
      });
      continue;
    }
    if (!own.perDiem.available && person.perDiem.available) own.perDiem = { ...person.perDiem };
    if (!own.allowance.available && person.allowance.available) own.allowance = { ...person.allowance };
  }
  return people.sort((a, b) => a.name.localeCompare(b.name));
}

function assertCurrentReceiptSelection(context: Context, input: QuickInvoiceInput): void {
  const ids = input.includedExpenseIds ?? [];
  if (new Set(ids).size !== currentInvoiceExpenseIds(context.sqlite, input.projectId, ids).size)
    throw new ConflictError('A selected expense is no longer available. Review the project expenses again.');
}

export function quickInvoicePreview(context: Context, input: QuickInvoiceInput): QuickInvoicePreview {
  authorize(context);
  assertCurrentReceiptSelection(context,input);
  const scoped = fxLineEdits(context, input);
  const preview = context.repository.withInvoiceFx(scoped.input.fx, () =>
    context.repository.withRepeatCharges(scoped.input.repeatCharges, () => context.repository.withExtrasPlacement(extrasOnOf(scoped.input), () => previewWithPlacement(context, scoped.input))));
  if (!scoped.droppedRates) return preview;
  const existing = preview.warnings.find((warning) => warning.code === 'line_rate_currency_changed');
  return {
    ...preview,
    warnings: existing
      ? preview.warnings.map((warning) =>
          warning === existing ? { ...warning, count: warning.count + scoped.droppedRates } : warning,
        )
      : [
          ...preview.warnings,
          { code: 'line_rate_currency_changed', severity: 'info', count: scoped.droppedRates, minutes: 0, fix: null },
        ],
  };
}

/**
 * Per-invoice currency (fx-contract section 4): a row edit's rate typed in another currency than
 * this invoice's (the rate was changed back or reset) is dropped; its description and hours
 * still apply. Without currencies on the edits nothing changes.
 */
function fxLineEdits(context: Context, input: QuickInvoiceInput): { input: QuickInvoiceInput; droppedRates: number } {
  const currencies = input.lineEditCurrencies;
  const lines = input.overrides?.lines;
  if (!currencies?.length || !lines?.length) {
    if (input.lineEditCurrencies === undefined) return { input, droppedRates: 0 };
    const { lineEditCurrencies: _currencies, ...rest } = input;
    return { input: rest, droppedRates: 0 };
  }
  const project = context.sqlite.prepare('SELECT currency FROM project WHERE id=?').get(input.projectId) as
    | { currency: string }
    | undefined;
  const effective = input.fx ? input.fx.currency : String(project?.currency ?? '');
  let droppedRates = 0;
  const kept = lines.map((line, index) => {
    const currency = currencies[index];
    if (!currency || currency === effective || line.rateMinor === undefined || line.rateMinor === null) return line;
    droppedRates += 1;
    const { rateMinor: _rate, ...rest } = line;
    return rest;
  });
  const { lineEditCurrencies: _currencies, ...rest } = input;
  return { input: { ...rest, overrides: { ...input.overrides!, lines: kept } }, droppedRates };
}

function previewWithPlacement(context: Context, input: QuickInvoiceInput): QuickInvoicePreview {
  const plan = expensePlan(context, input);
  const run = (scoped: QuickInvoiceInput, simulated: boolean): QuickInvoicePreview => {
    const preview = context.repository.withInvoiceOverrides(scoped.overrides, () => {
      const computed = compute(context, scoped);
      const priced = publicPreview(computed.preview);
      // R4: profit of exactly these records (owner / finance only; never on the invoice).
      const profit = previewProfit(context, computed);
      return profit ? { ...priced, profit } : priced;
    });
    const pair = plan.separate ? companionPreview(context, scoped, preview, simulated) : null;
    const companion = pair?.companion ?? null;
    const pairedExpenseRows = pair
      ? [...new Map([...preview.expenseRows, ...pair.preview.expenseRows].map(row => [row.ref.id, row])).values()]
      : [];
    const merged = pair
      ? {
          attention: mergeCompanionAttention(preview.attention, pair.preview.attention),
          expenseRows: pairedExpenseRows,
          expenseRowsTotal: pairedExpenseRows.length,
        }
      : null;
    // Phantom streams of a simulated rearrangement are never offered as a choice.
    return {
      ...preview,
      ...(merged ?? {}),
      ...(simulated ? { alternatives: [] } : {}),
      // The choice replaces the one-step "Set up expense invoicing" offer.
      ...(plan.choice && input.expenseInvoice
        ? {
            attention: (merged?.attention ?? preview.attention).filter((item) => item.kind !== 'expenseSetup'),
            warnings: preview.warnings.filter((warning) => warning.code !== 'expenses_separate'),
          }
        : {}),
      ...(pair ? { components: mergeCompanionComponents(preview.components, pair.preview.components) } : {}),
      expenseChoice: plan.choice,
      ...(preview.profit && companion?.profit && preview.currency === companion.currency
        ? { combinedProfit: combinedInvoiceProfit(preview.profit, companion.profit) } : {}),
      companion,
      extrasChoice: pair ? extrasChoice(context, input) : null,
    };
  };
  const moveTo = plan.separate && !plan.convert ? draftsToMove(context, input) : null;
  if (!plan.convert && !moveTo) return run(input, false);
  // Price the other arrangement exactly: rearrange (and move per diem / allowances between open
  // drafts) inside a savepoint that is always rolled back.
  context.sqlite.exec('SAVEPOINT quick_invoice_expense_choice');
  try {
    if (plan.convert) rearrange(context, input.projectId, plan.convert);
    if (moveTo) {
      moveExtras(context, input, moveTo);
      return run(input, false);
    }
    const { billingRuleId: _stream, ...scoped } = input;
    return run(scoped, true);
  } finally {
    context.sqlite.exec('ROLLBACK TO quick_invoice_expense_choice');
    context.sqlite.exec('RELEASE quick_invoice_expense_choice');
  }
}

function publicPreview(preview: QuickInvoicePreview): QuickInvoicePreview {
  return { ...preview, split: publicSplit(preview.split) };
}

export type QuickInvoiceCreateResult =
  | {
      ok: true;
      invoiceId: string;
      totalMinor: string;
      created: boolean;
      /** Split by PO / separate expense invoice: every draft created in this action (first = invoiceId). */
      invoiceIds?: string[];
      /** The separate expense invoice created together with the hours invoice. */
      companion?: { invoiceId: string; totalMinor: string } | null;
    }
  | { ok: false; reason: 'amount_changed' | 'not_ready'; preview: QuickInvoicePreview };

type CreateInput = QuickInvoiceInput & {
  expectedTotalMinor: string;
  requestKey: string;
  expectedSplit?: string | null;
  /** The separate expense invoice total the user saw (absent: no expense invoice). */
  expectedCompanionTotalMinor?: string | null;
  /** Time lines one row per worker (default) or one row per time entry ('detailed'). */
  lineGrouping?: 'worker' | 'detailed' | 'hour_type';
  /** R2: title on the invoice (snapshot only, max 120, one line). Empty = no title. */
  title?: string | null;
  /** R3 "Bill to" for this invoice only: an office, or null = no office (client address). */
  officeId?: string | null;
  /**
   * R2/R3 "Send to" / CC for this invoice only (snapshot only; nothing is sent here). Absent or
   * null = the default recipients (project / office / client); a list (may be empty) = this
   * invoice's own choice.
   */
  recipients?: { to?: readonly string[]; cc?: readonly string[] } | null;
};

/**
 * Creates the draft only when it carries exactly the amount the user saw. Creation and the
 * amount check share one transaction, so a changed amount leaves nothing behind. With
 * expenses on a separate invoice, both drafts (hours + extras; expenses) are created
 * together or not at all; a changed choice is saved as the project's setting in the same
 * transaction.
 */
export function quickInvoiceCreate(context: Context, input: CreateInput): QuickInvoiceCreateResult {
  authorize(context);
  const scoped = fxLineEdits(context, input).input as CreateInput;
  // Per diem / allowance placement of this invoice: recorded on both drafts of the pair. The
  // per-invoice rate is applied to every draft of this action (split parts, expense invoice).
  return context.repository.withInvoiceFx(scoped.fx, () =>
    context.repository.withRepeatCharges(scoped.repeatCharges, () => context.repository.withExtrasPlacement(extrasOnOf(scoped), () => createWithPlacement(context, scoped))));
}

function createWithPlacement(context: Context, input: CreateInput): QuickInvoiceCreateResult {
  if (!/^\d+$/u.test(input.expectedTotalMinor)) throw new ValidationError('Expected total required');
  if (input.expectedCompanionTotalMinor != null && !/^\d+$/u.test(input.expectedCompanionTotalMinor))
    throw new ValidationError('Expected expense invoice total is invalid');
  const sqlite = context.sqlite;
  sqlite.exec('BEGIN IMMEDIATE');
  let committed = false;
  const fail = (reason: 'amount_changed' | 'not_ready'): QuickInvoiceCreateResult => {
    sqlite.exec('ROLLBACK');
    committed = true;
    return { ok: false, reason, preview: quickInvoicePreview(context, input) };
  };
  try {
    const commandHash = input.repeatCharges?.length ? createHash('sha256').update(canonicalJson({actor:context.principal.userId, input})).digest('hex') : null;
    const priorCommand = sqlite.prepare(`SELECT details_json FROM audit_event WHERE action='invoice.draft_details_update' AND json_extract(details_json,'$.field')='repeat_create'
        AND json_extract(details_json,'$.requestKey')=? LIMIT 1`).get(input.requestKey);
    if (priorCommand) {
      const previous = JSON.parse(String(priorCommand.details_json));
      if (previous.hash !== commandHash || previous.projectId !== input.projectId)
        throw new ConflictError('Invoice request key was already used for a different selection.');
      for (const id of previous.result.invoiceIds ?? [previous.result.invoiceId]) {
        if (!sqlite.prepare("SELECT 1 FROM invoice WHERE id=? AND project_id=? AND state NOT IN ('void','cancelled','superseded')").get(id,input.projectId))
          throw new ConflictError('The invoice from this request was removed. Review the new invoice before submitting again.');
      }
      sqlite.exec('COMMIT');
      committed = true;
      return { ...previous.result, created: false };
    }
    assertCurrentReceiptSelection(context,input);
    const plan = expensePlan(context, input);
    let scoped: CreateInput = input;
    if (plan.convert) {
      rearrange(context, input.projectId, plan.convert);
      const { billingRuleId: _stream, ...rest } = input;
      scoped = rest;
    }
    // Open drafts holding the per diem / allowances on the other invoice give them up first.
    const moveTo = plan.separate && !plan.convert ? draftsToMove(context, input) : null;
    if (moveTo) moveExtras(context, input, moveTo);
    // Overrides are applied by the engine and recorded on the draft it creates.
    const main = context.repository.withInvoiceOverrides(scoped.overrides, () => createInTransaction(context, scoped));
    if (!main.ok) return fail(main.reason);
    let companion: { invoiceId: string; totalMinor: string } | null = null;
    const wantsCompanion = input.expectedCompanionTotalMinor != null;
    const stream = plan.separate && main.stream.streamType === 'labor'
      ? companionStream(context, input.projectId, main.periodStart, main.periodEnd, input.customDates)
      : null;
    if (wantsCompanion) {
      if (!stream) return fail('amount_changed');
      const companionScope = {
        ...companionInput(scoped, { periodStart: main.periodStart, periodEnd: main.periodEnd } as QuickInvoicePreview, stream.id),
        expectedTotalMinor: input.expectedCompanionTotalMinor!,
        requestKey: `${input.requestKey}:expenses`,
      };
      const created = context.repository.withInvoiceOverrides(companionScope.overrides, () =>
        createInTransaction(context, companionScope),
      );
      if (!created.ok) return fail('amount_changed');
      companion = { invoiceId: created.result.invoiceId, totalMinor: created.result.totalMinor };
    }
    const ids = [...(main.result.invoiceIds ?? [main.result.invoiceId]), ...(companion ? [companion.invoiceId] : [])];
    // The line layout chosen on New invoice is saved on every draft of this action.
    if (input.lineGrouping)
      for (const invoiceId of ids)
        context.repository.setInvoiceDraftLineGrouping(context.principal, invoiceId, input.lineGrouping);
    // The "Bill to" office and the recipients chosen there go on every draft of this action, in
    // the same transaction (frozen at issue). Absent values add no snapshot key.
    if (input.officeId !== undefined || input.recipients)
      for (const invoiceId of ids)
        context.repository.setInvoiceDraftBillTo(context.principal, invoiceId, {
          ...(input.officeId !== undefined ? { office: { officeId: input.officeId } } : {}),
          ...(input.recipients
            ? { recipients: { to: input.recipients.to ?? [], cc: input.recipients.cc ?? [] } }
            : {}),
        });
    // So is the title. Absent or empty adds no snapshot key, so the draft is exactly what it was
    // before R2.
    const title = typeof input.title === 'string' && input.title.trim() ? input.title : undefined;
    if (title !== undefined)
      for (const invoiceId of ids) {
        const current = sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(invoiceId) as
          | { version: number }
          | undefined;
        if (!current) throw new ConflictError('Invoice draft could not be created');
        setInvoiceDraftPresentation(sqlite, context.principal, invoiceId, {
          expectedVersion: Number(current.version),
          title,
        });
      }
    if (input.repeatCharges?.length) {
      const expected = new Set(resolveRepeatCharges(sqlite,input.projectId,input.repeatCharges).map((charge) => charge.id));
      for (const id of ids) {
        for (const row of sqlite.prepare("SELECT source_id FROM invoice_line WHERE invoice_id=? AND source_type LIKE 'repeat_%'").all(id))
          if (!expected.delete(String(row.source_id))) throw new ConflictError('A charge was selected for more than one invoice.');
      }
      if (expected.size) throw new ConflictError('Some repeated charges are outside the selected invoice stream. Review the invoice preview.');
      recordAuditEvent(sqlite,context.principal,'invoice.draft_details_update','invoice',main.result.invoiceId,
        { field:'repeat_create', projectId: input.projectId, requestKey: input.requestKey, hash: commandHash, result: { ...main.result,
          ...(ids.length > 1 ? {invoiceIds:ids} : {}), companion } });
    }
    sqlite.exec('COMMIT');
    committed = true;
    return {
      ...main.result,
      ...(ids.length > 1 ? { invoiceIds: ids } : {}),
      companion,
    };
  } finally {
    if (!committed)
      try {
        sqlite.exec('ROLLBACK');
      } catch {
        /* keep the original error */
      }
  }
}

type InnerCreate =
  | {
      ok: true;
      result: Extract<QuickInvoiceCreateResult, { ok: true }>;
      stream: QuickInvoiceStream;
      periodStart: string;
      periodEnd: string;
    }
  | { ok: false; reason: 'amount_changed' | 'not_ready' };

function createInTransaction(context: Context, input: CreateInput): InnerCreate {
  const sqlite = context.sqlite;
  const computed = computeCore(context, input);
  const { preview, selection } = computed;
  if (preview.state !== 'ready' || !preview.stream) return { ok: false, reason: 'not_ready' };
  const stream = preview.stream;
  const done = (result: Extract<QuickInvoiceCreateResult, { ok: true }>): InnerCreate => ({
    ok: true,
    result,
    stream,
    periodStart: preview.periodStart,
    periodEnd: preview.periodEnd,
  });
  // Different assignment POs: one draft per PO, all or nothing, each exactly as previewed.
  // Only labor/expense streams have a per-source inventory (and can split by PO);
  // milestone streams are invoiced whole.
  const inventory = ['labor', 'expense'].includes(stream.streamType)
    ? context.repository.invoiceCompositionSources(context.principal, {
        projectId: input.projectId,
        billingRuleId: stream.id,
        periodStart: preview.periodStart,
        periodEnd: preview.periodEnd,
        includeAllProjectExpenses: Boolean(input.includedExpenseIds?.length),
      }).sources
    : [];
  const split = splitByPurchaseOrder(context, input, computed, inventory);
  if (split || input.expectedSplit) {
    if (!split || split.signature !== input.expectedSplit || split.totalMinor !== input.expectedTotalMinor)
      return { ok: false, reason: 'amount_changed' };
    const ids: string[] = [];
    split.parts.forEach((part, index) => {
      const repeated = (part as QuickInvoiceSplitPart & {repeatCharges?: RepeatCharge[]}).repeatCharges;
      const created = withPinnedLineEdits(context, input, computed.lines, () =>
        context.repository.withRepeatCharges(repeated,() => context.repository.createSelectedInvoiceDraft(context.principal, {
          projectId: input.projectId,
          billingRuleId: stream.id,
          periodStart: preview.periodStart,
          periodEnd: preview.periodEnd,
          sources: splitRefs(part),
          requestKey: `${input.requestKey}:po:${index}`,
        })));
      const saved = sqlite
        .prepare("SELECT state,CAST(total_minor AS TEXT) total FROM invoice WHERE id=?")
        .get(created.id) as { state: string; total: string } | undefined;
      if (!saved || saved.state !== 'draft' || saved.total !== part.totalMinor)
        throw new ConflictError('Invoice amount changed while creating');
      ids.push(created.id);
    });
    return done({ ok: true, invoiceId: ids[0]!, invoiceIds: ids, totalMinor: split.totalMinor, created: true });
  }
  if (preview.totalMinor !== input.expectedTotalMinor) return { ok: false, reason: 'amount_changed' };
  const result = selection
    ? context.repository.createSelectedInvoiceDraft(context.principal, {
        projectId: input.projectId,
        billingRuleId: stream.id,
        periodStart: preview.periodStart,
        periodEnd: preview.periodEnd,
        sources: selection,
        requestKey: input.requestKey,
      })
    : context.repository.createInvoiceDraft(context.principal, stream.id, preview.periodStart, preview.periodEnd);
  if (!result.id) throw new ConflictError('Invoice draft could not be created');
  const saved = sqlite
    .prepare("SELECT state,CAST(total_minor AS TEXT) total FROM invoice WHERE id=?")
    .get(result.id) as { state: string; total: string } | undefined;
  if (!saved || saved.state !== 'draft' || saved.total !== input.expectedTotalMinor)
    return { ok: false, reason: 'amount_changed' };
  return done({ ok: true, invoiceId: result.id, totalMinor: saved.total, created: result.created });
}
