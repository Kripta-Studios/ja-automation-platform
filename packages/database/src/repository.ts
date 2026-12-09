import { currentExpenseSql } from './domains/expenses/current-expense.ts';
import { settledExpenseCorrection, type SettledExpenseCorrection } from './domains/expenses/settled-expense-correction.ts';
import { dailyMinimumHolders, dailyMinimumLineId } from './domains/billing/daily-minimum-holders.ts';
import { selectableDailyMinimums } from './domains/billing/selectable-daily-minimums.ts';
import { storedAuditReason } from './core/optional-audit-reason.ts';
import { resolveRepeatCharges, type RepeatCharge } from './domains/billing/invoice-repeat-charges.ts';
import { invoiceHoursTax, taxableInvoiceHours } from './domains/billing/invoice-hours-tax.ts';
import { historicalOvertimePreview, recordHistoricalOvertime, type HistoricalOvertimeInput } from './domains/commercial/historical-overtime.ts';
import { datedPolicyTable } from './domains/commercial/policy-dates.ts';
import { ALL_WORK_DATES, invoiceRoundingFrom, invoiceRoundingRow } from './domains/billing/invoice-rounding.ts';
import { CORRECTABLE_PROJECT_DOCUMENT_SQL } from './domains/documents/project-document-corrections.ts';
import {
  DocumentClassificationService,
  listServiceReportsForProject,
  type ReclassifyDocumentInput,
  type ServiceReportListing,
} from './domains/documents/document-work-kind.ts';
import {
  projectSiteSettings,
  type ProjectSiteInput,
} from './domains/projects/project-site-settings.ts';
import { liveCreditNote, releaseVoidInvoiceSources } from './domains/billing/invoice-void-release.ts';
import { backOfficeProposalDetails, isBackOfficeProposal, pendingBackOfficeProposals } from './core/back-office-proposal.ts';
import { assertNotBackOffice, readBackOffice } from './core/back-office-read.ts';
import {
  effectiveSupplierExpenseRule,
  supplierCarriesExpenseSql,
  supplierExpenseTreatment,
} from './domains/expenses/supplier-expense-carrier.ts';
import { ownReimbursementSql, receiptReimbursementSql } from './domains/expenses/own-reimbursement.ts';
import { currentInvoiceExpenseSql } from './domains/billing/invoice-current-expense.ts';
import { findOtherLiveExpenseForReceipt } from './domains/expenses/receipt-reuse.ts';
import {
  hasSupplierRecovery,
  normalizeSupplierBilling,
  recoverableSupplierExpenses,
  recoveryLineDescription,
  supplierBillingAccount,
  supplierBillingDetailsRequired,
  SUPPLIER_RECOVERY_SOURCE,
  SUPPLIER_RECOVERY_STREAM,
  type RecoveryExpense,
  type RecoveryInvoiceResult,
  type SupplierBillingAccount,
  type SupplierBillingInput,
} from './domains/expenses/supplier-recovery-invoice.ts';
import {
  claimRequestedInvoiceNumber,
  projectInvoiceCounter,
  requestedInvoiceNumberOf,
  setDraftInvoiceNumber,
  setProjectInvoiceCounter,
} from './domains/billing/invoice-number-counter.ts';
import {
  correctIssuedInvoice,
  correctLine,
  invoiceVersionHistory,
  recordInvoiceRevisionPdf,
  type InvoiceRevisionInput,
} from './domains/billing/invoice-revision.ts';
import {
  currentInvoiceColumnSql,
  invoiceRevisionsAvailable,
  invoiceVersions,
  latestInvoiceRevision,
} from './domains/billing/invoice-current-version.ts';
import {
  InvoiceOverrideValidationError,
  billedHoursKey,
  describeInvoiceOverrides,
  extraAdjustmentComponent,
  extraAdjustmentItemKey,
  invoiceExtraAdjustmentRows,
  persistInvoiceExtraAdjustments,
  hasInvoiceOverrides,
  invoiceOverrideRows,
  loadInvoiceOverrides,
  overrideRateFor,
  componentLeftOut,
  isExtraComponentOverride,
  persistInvoiceOverrides,
  planBilledMinutes,
  resolveInvoiceOverrides,
  type InvoiceOverrideInput,
  type ResolvedInvoiceOverrides,
} from './domains/billing/invoice-line-overrides.ts';
import {
  InvoiceLineEditValidationError,
  appliedLineEdits as appliedComposerLineEdits,
  describeLineEdits,
  lineRowEdit,
  planLineEdits,
  rebaseLineEdits,
  type ResolvedLineEdit,
} from './domains/billing/invoice-line-edits.ts';
import {
  applyInvoiceFxToLines,
  finalizeInvoiceFxLines,
  functionalMinor,
  functionalShareMinor,
  fxKeyLine,
  invoiceFunctionalCurrency,
  invoiceFunctionalSubtotalSql,
  invoiceFxAuditDetails,
  invoiceFxFromSnapshot,
  invoiceFxFunctionalTaxOfDraft,
  invoiceFxIssueBlockers,
  invoiceSnapshotFx,
  invoiceSnapshotFxBlock,
  normalizeInvoiceFxRate,
  readIssuerDocumentSettingsForDocument,
  resolveInvoiceFx,
  invoiceFxProposalDate,
  sameInvoiceFx,
  type InvoiceFxInput,
  type ResolvedInvoiceFx,
} from './domains/billing/invoice-fx.ts';
import {
  extrasSeparateStreams,
  invoiceExtrasOn,
  isExtrasOn,
  projectExtrasPlacement,
  type ExtrasOn,
} from './domains/billing/extras-placement.ts';
import {
  AssignmentExtrasResolver,
  ExtraAdjustmentError,
  clientExtraCharges,
  extraChargeDescription,
  extraChargeFingerprint,
  extraChargeSnapshot,
  extraChargeSourceId,
  overtimeRateFromExtra,
  type ExtraCharge,
} from './domains/commercial/assignment-extras.ts';
import {
  NOT_BILLED_TIME_ENTRY_SQL,
  notBilledUninvoicedTimeIds,
} from './domains/commercial/bill-to-client.ts';
import {
  executePurge,
  planPurge,
  type PurgeSummary,
} from './domains/projects/project-purge.ts';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { readStatement } from './core/prepared-read.ts';
import {
  canDecideOperationalApproval,
  canManageAssignments,
  canManageBilling,
  canManageClients,
  newId,
  type Principal,
  type Role,
} from '@ja/domain';
import {
  isStrictIsoCalendarDate,
  overtimeRate,
  periodForCadence,
  type OvertimeMethod,
} from '@ja/billing-engine';
import {
  add,
  hourlyRateForMinutes,
  isCurrency,
  money,
  type Currency,
  type Money,
} from '@ja/money';
import { decodeTechnicalReportChange, isValidIanaTimeZone } from '@ja/schemas';
import { recordAuditEvent } from './core/audit.ts';
import { ProjectCloseoutService } from './domains/closeout/project-closeout-service.ts';
import { assertActiveAccount, assertLiveSession } from './core/authorization.ts';
import {
  andNotRecoveryProject,
  assertOperationalProject,
  workerOperationalProjectScope,
} from './core/project-access.ts';
import { verifyPrivatePdfArtifact } from './core/private-pdf-proof.ts';
import { nextNumberSequence } from './core/sequence.ts';
import { assertSafeStorageKey } from './core/storage-key.ts';
import { runImmediateTransaction } from './core/transaction.ts';
import {
  assertFencedJobExecution,
  type FencedJobExecution,
} from './domains/jobs/execution-authorization.ts';
import {
  ClientRepository,
  type ClientContactInput,
  type ClientInput,
  type ClientRepositoryDependencies,
} from './domains/clients/client-repository.ts';
import {
  ClientOfficeRepository,
  clientOfficesAvailable,
  draftBillToChoice,
  normalizeInvoiceRecipients,
  resolveInvoiceBillTo,
  type ClientOfficeInput,
  type ResolvedBillTo,
} from './domains/clients/client-offices.ts';
import { PlanningRepository } from './domains/planning/planning-repository.ts';
import {
  ProjectCommercialPolicyRepository,
  type CopyProjectOvertimeRulesInput,
  type ProjectCommercialPolicyInput,
  type ProjectOverheadInput,
} from './domains/commercial/project-commercial-policy-repository.ts';
import { deriveTimeCommercialSlices } from './domains/commercial/time-commercial-slices.ts';
import {
  applyWeeklyOvertimeRules,
  hasWeeklyRules,
  isoDateMinusDays,
} from './domains/commercial/weekly-overtime.ts';
import { resolveClientLaborRule } from './domains/commercial/assignment-commercial-terms.ts';
import { projectWeekOf, projectWeekStartDayLookup } from './domains/commercial/project-week.ts';
import {
  classifyWeeklySlices,
  neutralWeeklyHours,
  type WeeklyHoursMarker,
} from './domains/commercial/weekly-hours-classification.ts';
import {
  ClientLaborChargeAllocator,
  clientBillingUnit,
} from './domains/commercial/client-labor-charge.ts';
import { InvoiceLineLabels, invoiceHoursLabelKey } from './domains/billing/invoice-line-labels.ts';
import {
  InvoiceNightsError,
  nightLineSnapshot,
  nightLineSourceId,
  planInvoiceNights,
  quantityUnitWord,
  reducedExpenseSnapshot,
  type NightsPlan,
} from './domains/billing/invoice-nights.ts';
import { freezeInvoiceCostLines } from './domains/finance/finance-cost-freeze.ts';
import { CanonicalProjectLegalEntityRepository } from './domains/finance/canonical-project-legal-entity-repository.ts';
import {
  ExpenseCommercialClassificationRepository,
  type ExpenseCommercialClassificationInput,
  type ExpenseCommercialClassificationResult,
} from './domains/finance/expense-commercial-classification-repository.ts';
import {
  TimeEntryRepository,
  validateEffectiveTimeEntry,
} from './domains/time/time-entry-repository.ts';
import { CrewLeaderRepository } from './domains/workforce/crew-leader-repository.ts';
import {
  assertNoSupplierFinancialAccess,
  isSupplierCoordinator,
  isSupplierTimeEntry,
  readSupplierProfile,
  readLiveSupplierCoordinatorGrant,
} from './domains/workforce/supplier-access.ts';
import { canonicalCustomerPeriodSnapshot } from './domains/reports/customer-conformity-repository.ts';
import {
  WorkforceRepository,
  type AssignmentInput,
  type AssignmentRemovalInput,
} from './domains/workforce/workforce-repository.ts';
import { NotificationRepository } from './domains/notifications/index.ts';
import { digitalWorkNotification } from './domains/notifications/digital-work-followup.ts';
import {
  backOfficeChangeNotificationView,
  workerMessageNotificationView,
} from './domains/notifications/r5-notification-views.ts';
import {
  notifyOwnersOfPmApproval,
  pmApprovalNotificationView,
  type PmApprovalRecordType,
} from './domains/notifications/pm-approval-notice.ts';
import {
  discardOwnerInvoice,
  discardUnissuedInvoiceInTransaction,
} from './domains/owner/owner-invoice-management.ts';
import { ownerEditChanges } from './domains/owner/owner-edit-notice.ts';
import {
  INVOICE_SNAPSHOT_PRESENTATION_KEYS,
  invoiceSnapshotPresentationEntries,
} from './domains/invoices/invoice-snapshot-presentation.ts';
import {
  EXTERNALLY_INVOICED_TIME_SQL,
  isExternallyInvoiced,
} from './domains/owner/owner-time-external-mark.ts';
import {
  updateInvoiceDraftDetails,
  invoicePresentationObject,
  invoiceLineGroupingOf,
  invoiceBusinessDates,
} from './domains/billing/invoice-draft-details.ts';
import {
  readIssuerDocumentSettings,
  listIssuerOtherCurrencySettings,
  issuerSettingsPresentation,
  updateIssuerDocumentSettings as persistIssuerDocumentSettings,
  invalidateDraftPresentation,
  resolveInvoiceIssuerAuthority,
  invoiceIssuerCoverageIssue,
  effectivePurchaseReference,
  purchaseReferenceOrNull,
  draftTermsWithoutStalePayee,
  releaseCopiedStreamPurchaseOrders,
} from './domains/billing/issuer-document-settings.ts';
import {
  ensureIssuerReady,
  issuerHasCanonicalRevision,
} from './domains/billing/issuer-readiness.ts';
import { groupCurrencyCopy, setIssuerGroup } from './domains/billing/issuer-group.ts';
import { pendingTimeFinanceReviewSourceIds } from './domains/billing/time-finance-review.ts';
import {
  formatDocumentNumber,
  numberSequenceScope,
  previewInvoiceNumber,
} from './domains/billing/invoice-number-preview.ts';
import {
  invoiceLineKey,
  lineDescriptionsOf,
  presentationOverridesOf,
  updateInvoiceDraftPresentation,
  withLineDescriptions,
  type PresentationEditInput,
} from './domains/billing/invoice-presentation-edit.ts';
import {
  allocateClientProjectNumber,
  invoiceNumberFormatColumn,
  isInvoiceNumberFormat,
} from './domains/billing/invoice-number-format.ts';
import { summarizeTimeReadiness } from './domains/billing/time-readiness-diagnostics.ts';
import {
  acceptOwnerFinanceApproval,
  ownerFinanceCatchupCandidates,
  ownerTimeFinanceConfigurationReasons,
} from './domains/approval/owner-finance-approval.ts';
import {
  applyClaimCoverChoice,
  classifyOnOwnerApproval,
  type OwnerApprovalClassificationOutcome,
  type OwnerRateConfirmation,
} from './domains/expenses/policy-auto-classification.ts';
import {
  normalizeExpenseQuantity,
  QUANTITY_FORM_MAX,
  type ClaimCoverChoice,
} from './domains/expenses/expense-quantity.ts';
import {
  billingTimeReadinessRecords,
  nearbyBillingTimeDates,
} from './domains/billing/time-readiness-records.ts';
import {
  InvoiceCompositionService,
  invoiceMilestoneScope,
  invoiceSourceSelected,
  readInvoiceCompositionSelection,
  compositionSelectionForRebuild,
  type InvoiceCompositionInput,
  type InvoiceCompositionScope,
  type InvoiceCompositionSourceRef,
} from './domains/billing/invoice-composition.ts';
import {
  V3Repository,
  malwareScannerRequired,
  scannerStatusAllowsPrivateDownload,
} from './v3-repository.ts';
import {
  buildReceiptsAppendixSnapshot,
  receiptsAppendixSettingsOf,
} from './domains/invoices/invoice-receipts-snapshot.ts';

/**
 * An expense J&A recovers from a supplier (on a live invoice to the supplier, or deducted from
 * a supplier settlement) is never billed to the client too (owner decision 2026-11-29, #15).
 * For queries over `expense` (unaliased).
 */
const NOT_RECOVERED_FROM_SUPPLIER_SQL = `NOT EXISTS (SELECT 1 FROM supplier_expense_recovery ser
    JOIN invoice ser_invoice ON ser_invoice.id=ser.invoice_id
   WHERE ser.expense_id=expense.id AND ser_invoice.state NOT IN ('void','cancelled','superseded'))
  AND NOT EXISTS (SELECT 1 FROM supplier_expense_recharge sed WHERE sed.expense_id=expense.id)`;
/**
 * New expenses are saved `internal_non_billable` + `unclassified` until Finance
 * classifies them, so readiness must not read that placeholder treatment as a
 * decision: once submitted/approved, an unclassified expense blocks the period.
 */
const UNCLASSIFIED_REVIEWED_EXPENSE_SQL = `(commercial_classification_state='unclassified' AND approval_state IN ('submitted','approved'))`;
/** Expense fields a supplier user may receive (SUP-7). Keep it an allowlist. */
const SUPPLIER_EXPENSE_KEYS = new Set([
  'id',
  'project_id',
  'worker_id',
  'spent_on',
  'occurred_time_local',
  'time_entry_id',
  'vendor',
  'category',
  'description',
  'amount_minor',
  'currency',
  'payment_method',
  'approval_state',
  'who_paid',
  'receipt_document_id',
  'receipt_required',
  'version',
  'correction_locked',
  'correction_linked',
  'active_correction_id',
  'shared_receipt_allocated',
  'linked_pair_time_id',
  'linked_pair_time_version',
  'linked_pair_time_state',
  'crew_recorded',
  'crew_recorded_by_user_id',
  'project_number',
  'project_name',
  'worker_name',
]);

export class AccessDeniedError extends Error {}
export class ConflictError extends Error {}
export class ValidationError extends Error {}

export class DuplicateCrewExpenseError extends ConflictError {
  constructor(readonly expenseId: string) {
    super('Possible duplicate crew expense');
  }
}

/**
 * Owner decision 2026-11-16: cost center codes are free text and may repeat
 * (many clients use "001"). The user-facing project reference combines the
 * client code (or the internal client number when no code exists) with the
 * cost center, e.g. "IMPC-001". A numeric suffix is added only when that exact
 * reference already exists ("IMPC-001-2"). Existing project numbers are kept.
 */
function referencePart(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .replace(/\s*[-–—_/·|,;:]+\s*/gu, '-')
    .replace(/\s+/gu, '-')
    .replace(/[^\p{L}\p{N}.\-]/gu, '')
    .replace(/-{2,}/gu, '-')
    .replace(/^-+|-+$/gu, '');
}

export function projectReferenceBase(
  clientCode: string | null | undefined,
  clientNumber: string,
  costCenterCode: string,
): string {
  const code = referencePart(clientCode ?? '');
  if (!code) {
    // Clients without a short code keep the historical numbering
    // ("C-0020-P-001") whenever the cost center ends in digits.
    const digits = /(\d+)$/u.exec(costCenterCode.trim())?.[1];
    if (digits) return `${clientNumber}-P-${digits.padStart(3, '0')}`;
  }
  const prefix = code || referencePart(clientNumber) || 'P';
  const center = referencePart(costCenterCode) || 'P';
  return `${prefix}-${center}`.slice(0, 100).replace(/-+$/u, '');
}

function uniqueProjectNumber(sqlite: DatabaseSync, base: string, excludeProjectId?: string): string {
  const taken = (candidate: string) =>
    Boolean(
      sqlite
        .prepare('SELECT 1 FROM project WHERE lower(project_number)=lower(?) AND id IS NOT ?')
        .get(candidate, excludeProjectId ?? null),
    );
  if (!taken(base)) return base;
  for (let suffix = 2; suffix < 10_000; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!taken(candidate)) return candidate;
  }
  throw new ConflictError('Could not build a unique project reference');
}

function manualProjectNumber(value: string): string {
  const normalized = value.normalize('NFKC').trim().replace(/\s+/gu, ' ');
  if (!normalized) throw new ValidationError('Project reference is required');
  if (normalized.length > 120) throw new ValidationError('Project reference is too long');
  if (/[\p{Cc}]/u.test(normalized)) throw new ValidationError('Project reference is invalid');
  return normalized;
}

/** Assignment extras kind recorded on a billing_adjustment line snapshot, if any. */
function extraKindOf(snapshot: string | undefined): string | null {
  if (!snapshot) return null;
  try {
    const parsed = JSON.parse(snapshot) as { extraKind?: unknown };
    return typeof parsed.extraKind === 'string' ? parsed.extraKind : null;
  } catch {
    return null;
  }
}

export class ReadinessError extends Error {
  readonly reasons: readonly ReadinessReason[];

  constructor(reasons: readonly ReadinessReason[], message = 'Billing period is not ready') {
    super(message);
    this.reasons = reasons;
  }
}

export type ReadinessReason = Readonly<{
  code: string;
  sourceId?: string;
  deepLink?: string;
}>;

type BillingTimeRow = Readonly<{
  client_hourly_override_minor?: number | null;
  id: string;
  project_id: string;
  worker_id: string;
  work_date: string;
  category: string;
  activity_code: string | null;
  minutes: number;
  activity_summary: string;
  approval_state: string;
  billability_state: string;
  invoice_id: string | null;
  version: number;
}>;

type EffectiveBillingTimePolicy = Readonly<{
  id: string;
  overtimeEnabled: boolean;
  overtimeThresholdMinutes: number | null;
  travelClientBillable: boolean;
  /** Project overtime rules (migration 0100): weekly limit, double-time weekdays, prices. */
  weeklyThresholdMinutes: number | null;
  weekStartDay: number;
  doubleTimeWeekdays: number;
  doubleTimeMultiplierBps: number | null;
  clientOvertimeMethod: 'rate_card' | 'multiplier' | 'fixed_rate';
  clientOvertimeMultiplierBps: number | null;
  clientOvertimeRateMinor: number | null;
}>;

type BillingTimeSlice = Readonly<{
  row: BillingTimeRow;
  category: 'regular' | 'overtime' | 'double_time';
  minutes: number;
  clientBillable: boolean;
  policyId: string | null;
  sliceIndex: number;
}>;

type InvoiceListSourceRow = Readonly<{
  id: string;
  project_id: string;
  invoice_number: string | null;
  stream_type: string;
  state: string;
  currency: Currency;
  total_minor: number | string;
  period_start: string;
  period_end: string;
  planned_issue_on: string | null;
  expected_collection_on: string | null;
  issued_at: string | null;
  due_at: string | null;
  version: number;
  pdf_status: string;
  pdf_generated_at: string | null;
  voided: number;
  client_code: string | null;
  client_number: string;
  client_name: string;
  project_number: string;
  cost_center_code: string | null;
  po_number: string | null;
  invoice_source_count: number;
  invoice_line_count: number;
  [key: string]: unknown;
}>;

type InvoiceListRow = Readonly<InvoiceListSourceRow & { paid_minor: string }>;

type ReportLocale = 'en' | 'pt' | 'es';
const normalizeReportLocale = (value: unknown): ReportLocale =>
  value === 'pt' || value === 'es' ? value : 'en';

type ArtifactClassification =
  | 'standard'
  | 'receipt'
  | 'finance'
  | 'identity'
  | 'hr'
  | 'security'
  | 'confidential';
const ARTIFACT_CLASSIFICATIONS: readonly ArtifactClassification[] = [
  'standard',
  'receipt',
  'finance',
  'identity',
  'hr',
  'security',
  'confidential',
];

function resolveArtifactClassification(
  artifactType: string,
  requested: ArtifactClassification | undefined,
): ArtifactClassification {
  const classification = requested ?? (artifactType === 'receipt' ? 'receipt' : 'standard');
  if (!ARTIFACT_CLASSIFICATIONS.includes(classification))
    throw new ValidationError('Document classification is invalid');
  return classification;
}

type ProjectInput = ProjectSiteInput &
  Readonly<{
    clientId: string;
    costCenterCode?: string;
    /** Optional manual project reference; blank builds "<client code>-<cost center>". */
    projectNumber?: string;
    name: string;
    description?: string;
    projectAlias?: string;
    timezone: string;
    currency: Currency;
    billingModel:
      | 'tm'
      | 'tm_daily_minimum'
      | 'all_in'
      | 'capped_tm'
      | 'milestone'
      | 'hybrid'
      | 'internal';
    onsiteContactName?: string;
    onsiteContactEmail?: string;
    onsiteContactPhone?: string;
    onsiteContactRole?: string;
    siteName?: string;
    country?: string;
    expectedHoursPerDay?: number | string;
    expectedMinutesPerDay?: number;
    clientDailyMinimumHours?: number | string | null;
    clientDailyMinimumMinutes?: number;
    poNumber?: string;
    contractNumber?: string;
    projectManagerId?: string;
    /** Optional people selected during creation. Commercial rules are configured separately. */
    initialWorkerIds?: readonly string[];
    initialWorkersStartOn?: string;
    startDate?: string;
    plannedEndDate?: string;
    budgetType?: string;
    revenueBudgetMinor?: bigint;
    poCapMinor?: bigint;
    fixedPriceMinor?: bigint;
    laborBudgetMinutes?: number;
    travelBudgetMinor?: bigint;
    expenseBudgetMinor?: bigint;
    otherCostBudgetMinor?: bigint;
    weeklyCloseEnabled?: boolean;
    dailyReportRequired?: boolean;
    technicalReportingRequired?: boolean;
    notes?: string;
  }>;

type TimeInput = Readonly<{
  projectId: string;
  workDate: string;
  category: string;
  activityCode?: string;
  minutes: number;
  summary: string;
  site?: string;
  startTime?: string;
  endTime?: string;
  breakMinutes?: number;
}>;

const shiftIsoDate = (value: string, days: number): string => {
  assertDate(value, 'ISO date');
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export type OwnerExpenseApprovalOptions = Readonly<{
  /** The conversion rate the owner confirmed for a foreign receipt (ECB proposal or typed). */
  confirmation?: OwnerRateConfirmation | null;
  /** "Pay the per diem" / "Pay the claim instead" for a claim the per diem covers. */
  claimCover?: ClaimCoverChoice | null;
}>;

type ExpenseInput = Readonly<{
  projectId: string;
  spentOn: string;
  occurredTimeLocal?: string;
  timeEntryId?: string;
  vendor?: string;
  category: string;
  description: string;
  currency: Currency;
  amountMinor: bigint;
  /** Plan 02 section 11: several of the same thing; amountMinor = quantity x unitAmountMinor. */
  quantity?: number | null;
  unitAmountMinor?: bigint | null;
  projectCurrencyAmountMinor?: bigint;
  fxRateBps?: number;
  taxAmountMinor?: bigint;
  whoPaid: string;
  /** @deprecated Commercial classification belongs to Finance/Admin. */
  clientTreatment?: 'all_in' | 'reimbursable' | 'non_billable';
  billingTreatment?:
    | 'reimbursable_at_cost'
    | 'reimbursable_plus_markup'
    | 'all_in'
    | 'internal_non_billable'
    | 'client_direct'
    | 'allowance_per_diem'
    | 'informational';
  markupBps?: number;
  paymentMethod?: string;
  receiptRequired: boolean;
  receiptDocumentId?: string;
}>;

function assertExpenseOccurrenceTime(value: string | null | undefined): void {
  if (value != null && !/^([01]\d|2[0-3]):[0-5]\d$/u.test(value))
    throw new ValidationError('Expense occurrence time must be HH:mm');
}

function assertExpenseTimeLink(
  sqlite: DatabaseSync,
  timeEntryId: string | null | undefined,
  projectId: string,
  workerId: string,
  spentOn: string,
): void {
  if (!timeEntryId) return;
  const time = sqlite
    .prepare('SELECT project_id,worker_id,work_date,approval_state FROM time_entry WHERE id=?')
    .get(timeEntryId) as
    | { project_id: string; worker_id: string; work_date: string; approval_state: string }
    | undefined;
  if (
    !time ||
    time.project_id !== projectId ||
    time.worker_id !== workerId ||
    time.work_date !== spentOn ||
    ['rejected', 'void'].includes(time.approval_state)
  )
    throw new AccessDeniedError('A matching active time record is required');
}

type DailyReportInput = Readonly<{
  projectId: string;
  workDate: string;
  siteShift?: string;
  summary: string;
  tasksCompleted: string;
  problemsFound?: string;
  correctiveActions?: string;
  clientDecisions?: string;
  downtimeMinutes: number;
  standbyReason?: string;
  blockers?: string;
  openItems?: string;
  nextDayPlan?: string;
  safetyRelated: boolean;
  customerContact?: string;
}>;

type TechnicalReportInput = Readonly<{
  projectId: string;
  reportDate: string;
  reportDateProvenance?: 'native';
  systemName: string;
  plantSite?: string;
  areaLine?: string;
  stationMachine?: string;
  systemType?: string;
  plcPlatform?: string;
  controller?: string;
  hmiScada?: string;
  networkProtocol?: string;
  softwareVersion?: string;
  programReference?: string;
  changeSummary: string;
  problemSymptom?: string;
  diagnosisRootCause?: string;
  changePerformed?: string;
  safetyRelated: boolean;
  productionImpact?: string;
  validation?: string;
  validationResult?: string;
  openRisk?: string;
  rollbackPlan?: string;
}>;

type TechnicalReportUpdateInput = Omit<
  TechnicalReportInput,
  'reportDate' | 'reportDateProvenance'
> & {
  reportDate?: string;
  reportDateProvenance?: 'native';
};

type LifecycleEntityState =
  | 'active'
  | 'closed'
  | 'archived'
  | 'draft'
  | 'planned'
  | 'paused'
  | 'closing';
type LifecycleTransitionInput = Readonly<{
  id?: string;
  clientId?: string;
  projectId?: string;
  status: LifecycleEntityState | 'restore';
  version?: number;
  reason?: string;
  /** Project only: the actual close date recorded when the project becomes closed. */
  closeDate?: string;
}>;
type DraftRecordType = 'time_entry' | 'expense' | 'daily_report' | 'technical_report';
type DraftDeleteInput = Readonly<{
  recordType: DraftRecordType;
  recordId: string;
  version: number;
  requestId?: string;
}>;
type CorrectionDraftInput = Readonly<{
  recordType: DraftRecordType;
  originalId: string;
  requestId: string;
  reason: string;
  patch?: Readonly<Record<string, unknown>>;
  receiptUpload?: Readonly<{ sha256: string; documentId?: string }>;
}>;

type InvoiceRow = {
  id: string;
  project_id: string;
  invoice_number: string | null;
  stream_type: string;
  state: string;
  currency: Currency;
  subtotal_minor: string;
  tax_minor: string;
  total_minor: string;
  issued_at: string | null;
  snapshot_json: string | null;
  billing_rule_id: string;
  period_start: string;
  period_end: string;
};

type InvoiceIssueLine = {
  id: string;
  invoice_id: string;
  description: string;
  quantity_numerator: number;
  quantity_denominator: number;
  unit_price_minor: string;
  subtotal_minor: string;
  source_type: string;
  source_id: string;
  snapshot_json: string;
  tax_minor: string | null;
  grouping_key: string | null;
  line_number: number | null;
  line_kind: string | null;
  unit_amount_minor: string | null;
  net_amount_minor: string | null;
  tax_bps: number | null;
  tax_amount_minor: string | null;
  gross_amount_minor: string | null;
  source_bucket_key: string | null;
  rounding_rank: number | null;
  created_at: string | null;
};

type InvoiceIssueManifest = {
  source_type: string;
  source_id: string;
  source_version: number | null;
  disposition: string;
  original_minor: string | null;
  allocated_minor: string | null;
  remaining_minor: string | null;
  reason_code: string;
  source_hash: string | null;
};

type Row = Record<string, string | number | null>;

const CONTROLLED_INVOICE_TEMPLATE_IDS = new Set([
  'labor-detailed',
  'labor-summary',
  'expenses-detailed',
  'fixed-milestone',
  'credit-adjustment',
  'default',
  'fixed-fee',
]);

function controlledInvoiceTemplateId(templateId: string | undefined, streamType: string): string {
  // Adjustment invoices inherit the original billing rule for accounting and
  // numbering context, but their presentation contract is always the
  // controlled credit/adjustment family.
  if (streamType === 'adjustment') return 'credit-adjustment';
  const requested = templateId?.trim() || 'default';
  if (!CONTROLLED_INVOICE_TEMPLATE_IDS.has(requested))
    throw new ValidationError('Unsupported invoice template');
  if (requested === 'fixed-fee') return 'fixed-milestone';
  if (requested !== 'default') return requested;
  if (streamType === 'expense') return 'expenses-detailed';
  if (streamType === 'milestone') return 'fixed-milestone';
  return 'labor-detailed';
}

const now = (): string => new Date().toISOString();
const today = (): string => new Date().toISOString().slice(0, 10);
const todayInTimezone = (timezone: string): string => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${value.year}-${value.month}-${value.day}`;
  } catch {
    throw new ValidationError('Site timezone is invalid');
  }
};

const malwareScanRequired = (): boolean =>
  process.env.NODE_ENV === 'production' &&
  (process.env.JA_MALWARE_SCANNER_REQUIRED === 'true' ||
    Boolean(process.env.JA_MALWARE_SCANNER_URL));

function safeInteger(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result))
    throw new ValidationError('Money exceeds safe SQLite integer range');
  return result;
}

function assertDate(value: string, field: string): void {
  if (!isStrictIsoCalendarDate(value)) throw new ValidationError(`${field} must be an ISO date`);
}

function canonicalInstant(value: string, field: string): { iso: string; epochMs: number } {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))
    throw new ValidationError(`${field} must be an ISO datetime with timezone`);
  const epochMs = Date.parse(value);
  if (!Number.isFinite(epochMs))
    throw new ValidationError(`${field} must be an ISO datetime with timezone`);
  return { iso: new Date(epochMs).toISOString(), epochMs };
}

function assertText(value: string, field: string, max = 5000): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) throw new ValidationError(`${field} is required`);
  return trimmed;
}

export const INVOICE_COLLECTION_BEFORE_ISSUE =
  'The expected collection date must be on or after the planned issue date.';

/**
 * Notice types the inbox can name. When a notice's record was removed, the
 * inbox keeps one of these types (the person was told about it) but no
 * detail; any other raw kind stays fully redacted.
 */
const KNOWN_NOTIFICATION_KIND =
  /^(?:approval_(?:requested|returned|rejected)_(?:time|expense|daily|technical)|missing_time|missing_receipt|period_ready|period_blocked|signature_outstanding|invoice_overdue|budget_exception|cap_exception|settlement_status_changed|worker_payment_status|pay_period_status|assignment_published|report_(?:submitted|approved|needs_changes|modified)|owner_edited_(?:time|expense)|worker_message|back_office_change|pm_approval)$/u;

/** A number the owner chose for a draft replaces the automatic preview number. */
function withRequestedNumber<T extends { number: string | null }>(requested: string | null, preview: T): T {
  return requested ? { ...preview, number: requested, requested: true } : preview;
}

/**
 * Daily-minimum top-up: the minimum day costs exactly the rate × the minimum (rounded once),
 * whatever way the worked time is split. The hours of a day are billed with cumulative
 * rounding (their lines add up to the rate × the worked minutes, rounded once), so the top-up
 * is the difference of the two rounded amounts, not the rate × the missing minutes rounded on
 * its own (that could bill the minimum day one cent above or below the minimum).
 */
function dailyMinimumTopUp(rate: Money, workedMinutes: number, minimumMinutes: number): Money {
  const full = hourlyRateForMinutes(rate, minimumMinutes);
  const worked = hourlyRateForMinutes(rate, Math.min(workedMinutes, minimumMinutes));
  return money(rate.currency, full.minorUnits - worked.minorUnits);
}

function invoiceExpenseScope(
  periodStart: string,
  periodEnd: string,
  selection?: readonly InvoiceCompositionSourceRef[],
) {
  const current = currentInvoiceExpenseSql('expense');
  if (!selection) return { where: `spent_on BETWEEN ? AND ? AND ${current}`, args: [periodStart, periodEnd] };
  return {
    where: `id IN (SELECT value FROM json_each(?)) AND ${current}`,
    args: [JSON.stringify(selection.filter((ref) => ref.type === 'expense').map((ref) => ref.id))],
  };
}

export class PortalRepository {
  private readonly sqlite: DatabaseSync;
  private readonly clients: ClientRepository;
  private readonly offices: ClientOfficeRepository;
  private readonly planning: PlanningRepository;
  private readonly commercialPolicies: ProjectCommercialPolicyRepository;
  private readonly expenseClassifications: ExpenseCommercialClassificationRepository;
  private readonly time: TimeEntryRepository;
  private readonly workforce: WorkforceRepository;
  /**
   * Invoice-only overrides in force while the draft engine prices one invoice (explicit:
   * supplied by the caller and persisted on the draft; otherwise inherited from the draft
   * being rebuilt). Read by the rate, billed-hours, tax and PO steps of the engine.
   */
  private repeatChargeScope: readonly RepeatCharge[] | null = null;

  withRepeatCharges<T>(charges: readonly RepeatCharge[] | undefined, callback: () => T): T {
    const previous = this.repeatChargeScope;
    this.repeatChargeScope = charges ?? null;
    try { return callback(); } finally { this.repeatChargeScope = previous; }
  }

  repeatChargesForStream(projectId: string, billingRuleId: string, start: string, end: string,
    charges = this.repeatChargeScope, invoiceId?: string) {
    if (!charges?.length) return [];
    const rule = this.sqlite.prepare('SELECT stream_type,currency,legal_entity_id,include_expenses FROM billing_rule WHERE id=? AND project_id=?').get(billingRuleId,projectId);
    if (!rule) throw new ValidationError('Billing stream not found.');
    return resolveRepeatCharges(this.sqlite,projectId,charges).filter((line) => {
      const carrier = line.sourceType === 'time' ? rule.stream_type === 'labor'
        : line.sourceType === 'expense' ? rule.stream_type === 'expense' || rule.stream_type === 'labor' && rule.include_expenses === 1
        : this.extrasCarrier(projectId,String(rule.stream_type),start,end,invoiceId);
      if (carrier && (line.currency !== rule.currency || line.issuerId !== rule.legal_entity_id))
        throw new ValidationError('The repeated charge must use the same issuer and currency as the original invoice.');
      return carrier;
    });
  }

  private invoiceOverrideScope: { value: ResolvedInvoiceOverrides; explicit: boolean } | null =
    null;
  /**
   * Where per diem / allowances go for the drafts priced inside this scope (New invoice
   * "Put them on the hours invoice", or inherited from the draft being rebuilt).
   */
  private extrasPlacementScope: ExtrasOn | null = null;
  /**
   * Per-invoice currency (FX overlay) for drafts priced inside this scope: absent = keep what
   * the rebuilt draft recorded; `input: null` = back to the project currency.
   */
  private invoiceFxScope: { input: InvoiceFxInput | null } | null = null;

  /**
   * Answers of the pure configuration reads (client rate, billing policy, billing unit,
   * assignment extras) for one read-only finance pass. Entries of the same person, day and
   * category share them, so a year of entries resolves each key once instead of per slice.
   * Failures are replayed so every slice still sees its own error. Null outside such a pass.
   */
  private financeReadMemo: Map<string, { value: unknown } | { failure: unknown }> | null = null;

  private memoizedRead<T>(key: string, compute: () => T): T {
    const memo = this.financeReadMemo;
    if (!memo) return compute();
    let cached = memo.get(key);
    if (!cached) {
      try {
        cached = { value: compute() };
      } catch (failure) {
        cached = { failure };
      }
      memo.set(key, cached);
    }
    if ('failure' in cached) throw cached.failure;
    return cached.value as T;
  }

  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
    const clientDependencies: ClientRepositoryDependencies = {
      sqlite,
      transaction: (work) => this.transaction(work),
      assertActive: (principal) => this.assertActive(principal),
      assertReadable: (principal) => this.assertReadable(principal),
      audit: (principal, action, entityType, entityId, details) =>
        this.audit(principal, action, entityType, entityId, details),
      nextSequence: (scope, scopeId) => this.nextSequence(scope, scopeId),
      now,
      assertText,
      accessDenied: (message) => {
        throw new AccessDeniedError(message);
      },
      conflict: (message) => {
        throw new ConflictError(message);
      },
      validation: (message) => {
        throw new ValidationError(message);
      },
    };
    this.clients = new ClientRepository(clientDependencies);
    this.offices = new ClientOfficeRepository(clientDependencies);
    this.workforce = new WorkforceRepository({
      sqlite,
      transaction: (work) => this.transaction(work),
      assertActive: (principal) => this.assertActive(principal),
      assertReadable: (principal) => this.assertReadable(principal),
      audit: (principal, action, entityType, entityId, details) =>
        this.audit(principal, action, entityType, entityId, details),
      now,
      assertText,
      errors: {
        accessDenied: (message) => {
          throw new AccessDeniedError(message);
        },
        conflict: (message) => {
          throw new ConflictError(message);
        },
        validation: (message) => {
          throw new ValidationError(message);
        },
      },
    });
    this.planning = new PlanningRepository({
      sqlite,
      transaction: (work) => this.transaction(work),
      assertActive: (principal) => this.assertActive(principal),
      assertReadable: (principal) => this.assertReadable(principal),
      assertDate,
      audit: (principal, action, entityType, entityId, details) =>
        this.audit(principal, action, entityType, entityId, details),
      now,
      assertText,
      errors: {
        accessDenied: (message) => {
          throw new AccessDeniedError(message);
        },
        conflict: (message) => {
          throw new ConflictError(message);
        },
        validation: (message) => {
          throw new ValidationError(message);
        },
      },
    });
    this.time = new TimeEntryRepository({
      sqlite,
      transaction: (work) => this.transaction(work),
      assertActive: (principal) => this.assertActive(principal),
      assertReadable: (principal) => this.assertReadable(principal),
      assertCanReview: (principal, projectId) =>
        this.assertOperationalReviewer(principal, projectId),
      assertOwnTimeAccess: (principal, projectId, workDate) => {
        if (principal.role === 'worker')
          this.assertProjectObjectAccess(principal, projectId, workDate, principal.userId);
        else this.assertSupplierCoordinatorOperationalAccess(principal, projectId, workDate);
      },
      assertDelegatedTimeAccess: (principal, workerId, projectId, workDate) =>
        this.recordsForAsBackOffice(principal)
          ? this.assertBackOfficeRecordsFor(principal, workerId, projectId, workDate)
          : this.assertDelegatedWorkerAccess(principal, workerId, projectId, workDate),
      audit: (principal, action, entityType, entityId, details) =>
        this.audit(principal, action, entityType, entityId, details),
      assertDate,
      assertText,
      shiftIsoDate,
      now,
      errors: {
        accessDenied: (message) => {
          throw new AccessDeniedError(message);
        },
        conflict: (message) => {
          throw new ConflictError(message);
        },
        validation: (message) => {
          throw new ValidationError(message);
        },
      },
    });
    this.commercialPolicies = new ProjectCommercialPolicyRepository({
      sqlite,
      transaction: (work) => this.transaction(work),
      assertActive: (principal) => this.assertActive(principal),
      assertReadable: (principal) => this.assertReadable(principal),
      audit: (principal, action, entityType, entityId, details) =>
        this.audit(principal, action, entityType, entityId, details),
      now,
      errors: {
        accessDenied: (message) => {
          throw new AccessDeniedError(message);
        },
        conflict: (message) => {
          throw new ConflictError(message);
        },
        validation: (message) => {
          throw new ValidationError(message);
        },
      },
    });
    const canonicalProjectLegalEntities = new CanonicalProjectLegalEntityRepository({
      sqlite,
      transaction: (work) => this.transaction(work),
      assertLiveSession: (principal) => this.assertLiveSession(principal),
      now,
      errors: {
        accessDenied: (message) => {
          throw new AccessDeniedError(message);
        },
        conflict: (message) => {
          throw new ConflictError(message);
        },
        validation: (message) => {
          throw new ValidationError(message);
        },
      },
    });
    this.expenseClassifications = new ExpenseCommercialClassificationRepository({
      sqlite,
      transaction: (work) => this.transaction(work),
      assertLiveSession: (principal) => this.assertLiveSession(principal),
      now,
      resolveCanonicalProjectLegalEntity: (principal, projectId, onDate) =>
        canonicalProjectLegalEntities.resolveCanonicalProjectLegalEntity(
          principal,
          projectId,
          onDate,
        ),
      errors: {
        accessDenied: (message) => {
          throw new AccessDeniedError(message);
        },
        conflict: (message) => {
          throw new ConflictError(message);
        },
        validation: (message) => {
          throw new ValidationError(message);
        },
      },
    });
  }

  private assertOperationalReviewer(principal: Principal, projectId: string): void {
    this.assertActive(principal);
    if (principal.role === 'owner_admin' || principal.role === 'finance_admin') return;
    if (principal.role !== 'project_manager' || !principal.projectIds.has(projectId))
      throw new AccessDeniedError('Project review required');
    const current = today();
    const membership = this.sqlite
      .prepare(
        `SELECT 1 FROM project_member
          WHERE project_id=? AND user_id=? AND status='active' AND can_review=1
            AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?)
          LIMIT 1`,
      )
      .get(projectId, principal.userId, current, current);
    if (!membership) throw new AccessDeniedError('Project review required');
  }

  private transaction<T>(work: () => T): T {
    return runImmediateTransaction(this.sqlite, 'portal', work);
  }

  private assertActive(principal: Principal): void {
    assertActiveAccount(this.sqlite, principal, AccessDeniedError);
    if (principal.role === 'auditor_read_only') throw new AccessDeniedError('Read-only role');
  }

  private assertReadable(principal: Principal): void {
    assertActiveAccount(this.sqlite, principal, AccessDeniedError);
  }

  private assertLiveSession(principal: Principal): void {
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
  }

  private audit(
    principal: Principal,
    action: string,
    entityType: string,
    entityId: string,
    details: unknown,
  ): void {
    recordAuditEvent(this.sqlite, principal, action, entityType, entityId, details);
  }

  /** The original invoice a credit-note adjustment credits (D15), or null for any other document. */
  private creditNoteOriginal(
    invoiceId: string,
    streamType: unknown,
  ): { invoiceId: string; invoiceNumber: string | null } | null {
    if (streamType !== 'adjustment') return null;
    const row = this.sqlite
      .prepare(
        `SELECT o.id,o.invoice_number FROM invoice_adjustment ia
           JOIN invoice o ON o.id=ia.original_invoice_id
           JOIN invoice c ON c.id=ia.adjustment_invoice_id
          WHERE ia.adjustment_invoice_id=? AND ia.adjustment_type='credit' AND c.total_minor<0`,
      )
      .get(invoiceId) as { id: string; invoice_number: string | null } | undefined;
    return row ? { invoiceId: row.id, invoiceNumber: row.invoice_number } : null;
  }

  private nextSequence(scope: string, scopeId: string): number {
    return nextNumberSequence(this.sqlite, scope, scopeId);
  }

  private enqueueDurableJob(
    kind: string,
    idempotencyKey: string,
    payload: unknown,
    runAfter = now(),
  ): { id: string; created: boolean } {
    return new V3Repository(this.sqlite).enqueueJob(kind, idempotencyKey, payload, runAfter);
  }

  private deploymentIdentity(): { tenantId: string; deploymentId: string } {
    const identity = this.sqlite
      .prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1')
      .get() as { tenant_id: string; deployment_id: string } | undefined;
    if (!identity) throw new ValidationError('Deployment identity is not configured');
    return { tenantId: identity.tenant_id, deploymentId: identity.deployment_id };
  }

  private appendLifecycleEvent(
    principal: Principal,
    entityType: 'client' | 'project',
    entityId: string,
    fromState: LifecycleEntityState,
    toState: LifecycleEntityState,
    versionBefore: number,
    reason: string | undefined,
  ): void {
    const identity = this.deploymentIdentity();
    this.sqlite
      .prepare(
        `INSERT INTO entity_lifecycle_event(
           id,tenant_id,entity_type,entity_id,from_state,to_state,actor_user_id,reason,
           version_before,version_after,occurred_at,correlation_id,provenance
         ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?, 'native')`,
      )
      .run(
        newId(),
        identity.tenantId,
        entityType,
        entityId,
        fromState,
        toState,
        principal.userId,
        reason?.trim() ? storedAuditReason(reason, 3) : null,
        versionBefore,
        versionBefore + 1,
        now(),
        principal.correlationId ?? newId(),
      );
  }

  private lifecycleTarget(
    entityType: 'client' | 'project',
    entityId: string,
    currentState: LifecycleEntityState,
    requested: LifecycleEntityState | 'restore',
  ): LifecycleEntityState {
    if (requested !== 'restore') return requested;
    if (currentState !== 'archived')
      throw new ConflictError('Only archived records can be restored');
    const previous = this.sqlite
      .prepare(
        `SELECT from_state FROM entity_lifecycle_event
         WHERE entity_type=? AND entity_id=? AND to_state='archived' AND from_state IS NOT NULL
         ORDER BY version_after DESC LIMIT 1`,
      )
      .get(entityType, entityId) as { from_state: LifecycleEntityState } | undefined;
    if (!previous?.from_state)
      throw new ConflictError('Archived record has no safe restore target');
    if (entityType === 'client' && !['active', 'closed'].includes(previous.from_state))
      throw new ConflictError('Archived client has no safe restore target');
    return previous.from_state;
  }

  private assertLifecycleTransition(
    entityType: 'client' | 'project',
    fromState: LifecycleEntityState,
    toState: LifecycleEntityState,
  ): void {
    const allowed =
      entityType === 'client'
        ? ({
            active: ['closed', 'archived'],
            closed: ['active', 'archived'],
            archived: ['active', 'closed'],
          } as const)
        : ({
            draft: ['planned', 'active', 'archived'],
            planned: ['active', 'paused', 'archived'],
            active: ['paused', 'closing'],
            paused: ['active', 'closing'],
            closing: ['active', 'closed'],
            closed: ['active', 'archived'],
            archived: ['draft', 'planned', 'closed'],
          } as const);
    if (!allowed[fromState]?.includes(toState as never))
      throw new ConflictError(`Invalid ${entityType} lifecycle transition`);
  }

  private activeLegalEntity(
    legalEntityId: string,
    purpose = 'new billing',
  ): { id: string; currency: Currency } {
    const entity = this.sqlite
      .prepare('SELECT id,currency,status FROM legal_entity WHERE id=?')
      .get(legalEntityId) as { id: string; currency: Currency; status: string } | undefined;
    if (!entity) throw new ValidationError('Legal entity not found');
    if (entity.status !== 'active')
      throw new ValidationError(`Archived legal entity cannot be used for ${purpose}`);
    return { id: entity.id, currency: entity.currency };
  }

  private assertLegalEntityCurrencyChangeAllowed(
    legalEntityId: string,
    currentCurrency: Currency,
    nextCurrency: Currency,
  ): void {
    if (currentCurrency === nextCurrency) return;

    const activeTaxProfile = this.sqlite
      .prepare(
        "SELECT id FROM tax_profile WHERE legal_entity_id=? AND status='active' AND currency<>? LIMIT 1",
      )
      .get(legalEntityId, nextCurrency) as { id: string } | undefined;
    if (activeTaxProfile)
      throw new ConflictError(
        'Cannot change legal entity currency while an active tax profile uses the current currency; archive or supersede the profile first',
      );

    const activeBillingRule = this.sqlite
      .prepare(
        'SELECT id FROM billing_rule WHERE legal_entity_id=? AND enabled=1 AND currency<>? LIMIT 1',
      )
      .get(legalEntityId, nextCurrency) as { id: string } | undefined;
    if (activeBillingRule)
      throw new ConflictError(
        'Cannot change legal entity currency while an active billing rule uses the current currency; archive or supersede the rule first',
      );

    const openBillingPeriod = this.sqlite
      .prepare(
        `SELECT bp.id FROM billing_period bp
         JOIN billing_rule br ON br.id=bp.billing_rule_id
         WHERE br.legal_entity_id=? AND bp.state IN ('ready','incomplete','blocked') LIMIT 1`,
      )
      .get(legalEntityId) as { id: string } | undefined;
    if (openBillingPeriod)
      throw new ConflictError(
        'Cannot change legal entity currency while a billing period is in progress; close the period first',
      );

    const openAccountingPeriod = this.sqlite
      .prepare("SELECT id FROM accounting_period WHERE legal_entity_id=? AND state='open' LIMIT 1")
      .get(legalEntityId) as { id: string } | undefined;
    if (openAccountingPeriod)
      throw new ConflictError(
        'Cannot change legal entity currency while an accounting period is open; close the period first',
      );

    const activeAccountingPack = this.sqlite
      .prepare(
        "SELECT id FROM accounting_pack_run WHERE legal_entity_id=? AND state IN ('draft','review') LIMIT 1",
      )
      .get(legalEntityId) as { id: string } | undefined;
    if (activeAccountingPack)
      throw new ConflictError(
        'Cannot change legal entity currency while an accounting pack is under review; finalize or discard the pack first',
      );

    const invoiceHistory = this.sqlite
      .prepare(
        `SELECT i.id FROM invoice i
         JOIN billing_rule br ON br.id=i.billing_rule_id
         WHERE br.legal_entity_id=? LIMIT 1`,
      )
      .get(legalEntityId) as { id: string } | undefined;
    if (invoiceHistory)
      throw new ConflictError(
        'Cannot change legal entity currency after invoice history exists; create a successor legal entity to preserve the ledger',
      );
  }

  principalFor(userId: string, sessionId?: string, correlationId?: string): Principal {
    const user = this.sqlite.prepare('SELECT role,status FROM user WHERE id=?').get(userId) as
      | { role: Role; status: string }
      | undefined;
    if (!user || user.status !== 'active') throw new AccessDeniedError('Active account required');
    if (user.role === 'worker' && sessionId !== undefined) {
      const principal: Principal = {
        userId,
        role: user.role,
        sessionId,
        correlationId,
        projectIds: new Set(),
      };
      const scope = workerOperationalProjectScope(this.sqlite, principal);
      const projects = this.sqlite
        .prepare(`${scope.withClause} SELECT p.id FROM project p WHERE ${scope.predicate}`)
        .all(...scope.parameters) as Array<{ id: string }>;
      return { ...principal, projectIds: new Set(projects.map((project) => project.id)) };
    }
    const projects = this.sqlite
      .prepare(
        "SELECT pm.project_id,p.timezone,pm.starts_on,pm.ends_on FROM project_member pm JOIN project p ON p.id=pm.project_id WHERE p.status IN ('active','planned','paused') AND pm.user_id=? AND pm.status='active'",
      )
      .all(userId) as Array<{
      project_id: string;
      timezone: string;
      starts_on: string;
      ends_on: string | null;
    }>;
    // R5: a finance user with the active back-office capability carries its switches.
    const backOffice = user.role === 'finance_admin' ? readBackOffice(this.sqlite, userId) : undefined;
    return {
      userId,
      role: user.role,
      sessionId,
      correlationId,
      projectIds: new Set(
        projects
          .filter((row) => {
            const asOf = user.role === 'project_manager' ? todayInTimezone(row.timezone) : today();
            return row.starts_on <= asOf && (!row.ends_on || row.ends_on >= asOf);
          })
          .map((row) => row.project_id),
      ),
      ...(backOffice ? { backOffice } : {}),
    };
  }

  createClient(principal: Principal, input: ClientInput) {
    return this.clients.createClient(principal, input);
  }

  createClientContact(principal: Principal, input: ClientContactInput) {
    return this.clients.createClientContact(principal, input);
  }

  listClientContacts(principal: Principal, clientId: string) {
    return this.clients.listClientContacts(principal, clientId);
  }

  listClientCalendarEntries(principal: Principal, from: string, to: string) {
    return this.clients.listClientCalendarEntries(principal, from, to);
  }

  listAllClientContacts(principal: Principal) {
    return this.clients.listAllClientContacts(principal);
  }

  listClientOffices(principal: Principal, clientId: string, options: { includeArchived?: boolean } = {}) {
    return this.offices.listClientOffices(principal, clientId, options);
  }

  listAllClientOffices(principal: Principal) {
    return this.offices.listAllClientOffices(principal);
  }

  saveClientOffice(
    principal: Principal,
    input: ClientOfficeInput & { officeId?: string; expectedVersion?: number },
  ) {
    return this.offices.saveClientOffice(principal, input);
  }

  archiveClientOffice(principal: Principal, officeId: string) {
    return this.offices.archiveClientOffice(principal, officeId);
  }

  restoreClientOffice(principal: Principal, officeId: string) {
    return this.offices.restoreClientOffice(principal, officeId);
  }

  /** Office and recipients an invoice resolves to now (draft) — finance roles only. */
  invoiceBillTo(principal: Principal, invoiceId: string): ResolvedBillTo {
    this.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    if (!this.sqlite.prepare('SELECT 1 FROM invoice WHERE id=?').get(invoiceId))
      throw new ValidationError('Invoice not found');
    return resolveInvoiceBillTo(this.sqlite, invoiceId);
  }

  /**
   * "Bill to" of an unissued draft (plan 04 section 10.2): another office, or no office (the
   * client address), and who receives it (a list, possibly empty). `undefined` leaves a part as
   * it is; `'default'` goes back to the project / office / client. Presentation only: lines and
   * amounts do not change. Frozen with the invoice when it is issued.
   */
  setInvoiceDraftBillTo(
    principal: Principal,
    invoiceId: string,
    input: Readonly<{
      office?: 'default' | { officeId: string | null };
      recipients?: 'default' | { to: readonly string[]; cc?: readonly string[] };
    }>,
  ): { id: string; billTo: ResolvedBillTo; changed: boolean } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    return this.transaction(() => {
      const invoice = this.sqlite
        .prepare(
          'SELECT i.id,i.state,i.project_id,i.snapshot_json,p.client_id,p.client_office_id FROM invoice i JOIN project p ON p.id=i.project_id WHERE i.id=?',
        )
        .get(invoiceId) as
        | {
            id: string;
            state: string;
            project_id: string;
            snapshot_json: string | null;
            client_id: string;
            client_office_id: string | null;
          }
        | undefined;
      if (!invoice) throw new ValidationError('Invoice not found');
      if (invoice.state !== 'draft')
        throw new ConflictError('Only an unissued draft can change who it is billed to');
      const before = draftBillToChoice(invoice.snapshot_json);
      const snapshot: Record<string, unknown> = { ...invoicePresentationObject(invoice.snapshot_json) };
      if (input.office === 'default') delete snapshot.billTo;
      else if (input.office) {
        const officeId = input.office.officeId?.trim() || null;
        if (officeId) {
          const office = this.sqlite
            .prepare('SELECT client_id,archived_at FROM client_office WHERE id=?')
            .get(officeId) as { client_id: string; archived_at: string | null } | undefined;
          if (!office || office.client_id !== invoice.client_id)
            throw new ValidationError('Office must belong to the invoice client');
          if (office.archived_at && officeId !== (before.officeId ?? invoice.client_office_id))
            throw new ValidationError('This office is archived. Restore it first.');
        }
        snapshot.billTo = { officeId };
      }
      if (input.recipients === 'default') delete snapshot.recipients;
      else if (input.recipients)
        // A list without `cc` keeps the copy addresses already chosen (R2 send fields).
        snapshot.recipients = normalizeInvoiceRecipients(
          { to: input.recipients.to, cc: input.recipients.cc ?? before.recipients?.cc ?? [] },
          (message) => {
            throw new ValidationError(message);
          },
        );
      const after = draftBillToChoice(snapshot);
      const changed = JSON.stringify(before) !== JSON.stringify(after);
      if (changed) {
        const updated = this.sqlite
          .prepare(
            "UPDATE invoice SET snapshot_json=?,updated_at=?,version=version+1 WHERE id=? AND state='draft' AND invoice_number IS NULL AND issued_at IS NULL",
          )
          .run(JSON.stringify(snapshot), now(), invoice.id);
        if (updated.changes !== 1) throw new ConflictError('Invoice changed. Reload before saving.');
        this.audit(principal, 'invoice.draft_details_update', 'invoice', invoice.id, {
          projectId: invoice.project_id,
          field: 'billTo',
          before,
          after,
        });
      }
      return { id: invoice.id, billTo: resolveInvoiceBillTo(this.sqlite, invoice.id), changed };
    });
  }

  /**
   * Owner decision 2026-11-16: an owner_admin may permanently delete a client
   * or project with all dependent history (time, expenses, reports, invoices,
   * payments, documents...). Audit rows are kept (detached) and a new
   * lifecycle audit event records who deleted what.
   */
  previewPermanentDeletion(
    principal: Principal,
    target: Readonly<{ projectId?: string; clientId?: string }>,
  ): PurgeSummary & { label: string; confirmationText: string } {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin')
      throw new AccessDeniedError('Only the owner can delete records permanently');
    const label = this.permanentDeletionLabel(target);
    const plan = planPurge(this.sqlite, {
      projectIds: target.projectId ? [target.projectId] : [],
      clientIds: target.clientId ? [target.clientId] : [],
    });
    return { ...plan.summary, ...label };
  }

  private permanentDeletionLabel(target: Readonly<{ projectId?: string; clientId?: string }>): {
    label: string;
    confirmationText: string;
  } {
    if (target.projectId) {
      const project = this.sqlite
        .prepare('SELECT project_number,name FROM project WHERE id=?')
        .get(target.projectId) as { project_number: string; name: string } | undefined;
      if (!project) throw new ValidationError('Project not found');
      return {
        label: `${project.project_number} · ${project.name}`,
        confirmationText: project.project_number,
      };
    }
    const client = this.sqlite
      .prepare('SELECT client_number,client_code,display_name FROM client WHERE id=?')
      .get(target.clientId ?? '') as
      | { client_number: string; client_code: string | null; display_name: string }
      | undefined;
    if (!client) throw new ValidationError('Client not found');
    const code = client.client_code?.trim() || client.client_number;
    return { label: `${code} · ${client.display_name}`, confirmationText: code };
  }

  private permanentlyDelete(
    principal: Principal,
    target: Readonly<{ projectId?: string; clientId?: string }>,
    confirmation: string | undefined,
  ) {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin')
      throw new AccessDeniedError('Only the owner can delete records permanently');
    return this.transaction(() => {
      const { label, confirmationText } = this.permanentDeletionLabel(target);
      if (confirmation !== undefined && confirmation.trim() !== confirmationText)
        throw new ValidationError('Type the exact reference to confirm permanent deletion');
      const plan = planPurge(this.sqlite, {
        projectIds: target.projectId ? [target.projectId] : [],
        clientIds: target.clientId ? [target.clientId] : [],
      });
      executePurge(this.sqlite, plan);
      const entityType = target.projectId ? 'project' : 'client';
      const entityId = (target.projectId ?? target.clientId)!;
      // No `projectId` key: the audit row must not reference the deleted row.
      this.audit(principal, 'lifecycle.transition', entityType, entityId, {
        fromState: 'any',
        toState: 'deleted',
        reason: 'Permanent deletion by owner',
        operation: 'permanent_delete',
        reference: confirmationText,
        label,
        counts: plan.summary,
      });
      return {
        id: entityId,
        reference: confirmationText,
        label,
        summary: plan.summary,
        storageKeys: plan.storageKeys,
      };
    });
  }

  deleteClient(principal: Principal, clientId: string, confirmation?: string) {
    const result = this.permanentlyDelete(principal, { clientId }, confirmation);
    return { ...result, clientNumber: result.reference };
  }

  deleteProject(principal: Principal, projectId: string, confirmation?: string) {
    const result = this.permanentlyDelete(principal, { projectId }, confirmation);
    return { ...result, projectNumber: result.reference };
  }

  /**
   * Next free numeric cost center for a client ("001", "002", ...), used when
   * the owner leaves the cost center blank on the simplified create form.
   */
  suggestCostCenterCode(principal: Principal, clientId: string): string {
    this.assertReadable(principal);
    if (!canManageClients(principal)) throw new AccessDeniedError('Project administration required');
    const rows = this.sqlite
      .prepare('SELECT cost_center_code FROM project WHERE client_id=? AND cost_center_code IS NOT NULL')
      .all(clientId) as Array<{ cost_center_code: string }>;
    const highest = rows.reduce((max, row) => {
      const digits = /^\s*(\d{1,9})\s*$/u.exec(row.cost_center_code)?.[1];
      return digits ? Math.max(max, Number(digits)) : max;
    }, 0);
    return String(highest + 1).padStart(3, '0');
  }

  createProject(principal: Principal, input: ProjectInput) {
    this.assertActive(principal);
    if (!canManageClients(principal))
      throw new AccessDeniedError('Project administration required');
    const initialWorkerIds = input.initialWorkerIds ?? [];
    if (initialWorkerIds.length > 0 && principal.role !== 'owner_admin')
      throw new AccessDeniedError('Assignment administration required');
    return this.transaction(() => {
      const costCenterCode = assertText(input.costCenterCode ?? '', 'Cost center code', 120);
      const timezone = assertText(input.timezone, 'Project timezone', 100);
      if (!isValidIanaTimeZone(timezone))
        throw new ValidationError('Project timezone must be a valid IANA time zone');
      const client = this.sqlite
        .prepare('SELECT client_number,client_code,currency FROM client WHERE id=? AND status=?')
        .get(input.clientId, 'active') as
        | { client_number: string; client_code: string | null; currency: Currency }
        | undefined;
      if (!client) throw new ValidationError('Active client not found');
      if (!isCurrency(input.currency))
        throw new ValidationError('Invalid project currency');
      if (input.onsiteContactName?.trim() && input.onsiteContactId)
        throw new ValidationError('Choose an existing on-site contact or create a new one');
      const onsiteContactId = input.onsiteContactName?.trim()
        ? this.clients.createClientContact(principal, {
            clientId: input.clientId,
            name: input.onsiteContactName,
            email: input.onsiteContactEmail,
            phone: input.onsiteContactPhone,
            role: input.onsiteContactRole,
            company: input.siteName,
            location: input.siteLocation ?? undefined,
            contactType: 'onsite',
          }).id
        : input.onsiteContactId;
      const siteSettings = projectSiteSettings(
        this.sqlite,
        input.clientId,
        { ...input, onsiteContactId },
        {},
        (message) => {
          throw new ValidationError(message);
        },
      );
      // Expected hours are optional: blank/0 means "no expectation" (an all-zero
      // schedule), never an invented 10 h/day target.
      const expectedMinutes =
        input.expectedHoursPerDay !== undefined && input.expectedHoursPerDay !== ''
          ? Math.round(Number(input.expectedHoursPerDay) * 60)
          : input.expectedHoursPerDay === ''
            ? 0
            : (input.expectedMinutesPerDay ?? 600);
      if (!Number.isInteger(expectedMinutes) || expectedMinutes < 0 || expectedMinutes > 1440)
        throw new ValidationError('Expected working hours must be between 0 and 24 hours');
      const clientDailyMinimumMinutes =
        input.clientDailyMinimumHours !== undefined
          ? input.clientDailyMinimumHours === null || input.clientDailyMinimumHours === ''
            ? null
            : Math.round(Number(input.clientDailyMinimumHours) * 60)
          : (input.clientDailyMinimumMinutes ?? null);
      if (
        clientDailyMinimumMinutes !== null &&
        (!Number.isInteger(clientDailyMinimumMinutes) ||
          clientDailyMinimumMinutes < 0 ||
          clientDailyMinimumMinutes > 1440)
      )
        throw new ValidationError('Client daily minimum must be between 0 and 24 hours');
      const projectManagerId = input.projectManagerId || null;
      if (projectManagerId) {
        const manager = this.sqlite
          .prepare("SELECT 1 FROM user WHERE id=? AND role='project_manager' AND status='active'")
          .get(projectManagerId);
        if (!manager) throw new ValidationError('Active project manager not found');
      }
      const startDate = input.startDate || todayInTimezone(timezone);
      assertDate(startDate, 'Project start date');
      if (input.plannedEndDate) {
        assertDate(input.plannedEndDate, 'Planned end date');
        if (input.plannedEndDate < startDate)
          throw new ValidationError('Planned end date must follow the project start date');
      }
      const initialWorkersStartOn = input.initialWorkersStartOn || startDate;
      assertDate(initialWorkersStartOn, 'Worker assignment start date');
      if (
        initialWorkerIds.length > 0 &&
        (initialWorkersStartOn < startDate ||
          (input.plannedEndDate !== undefined &&
            input.plannedEndDate !== '' &&
            initialWorkersStartOn > input.plannedEndDate))
      )
        throw new ValidationError('Worker assignment start date must be within project dates');
      if (initialWorkerIds.length > 100)
        throw new ValidationError('Select no more than 100 workers when creating a project');
      const selectedWorkerIds = new Set<string>();
      for (const [index, workerId] of initialWorkerIds.entries()) {
        const row = index + 1;
        if (!workerId || selectedWorkerIds.has(workerId) || workerId === projectManagerId)
          throw new ValidationError(`Selected worker ${row} is duplicated`);
        selectedWorkerIds.add(workerId);
        if (
          !this.sqlite
            .prepare(
              "SELECT 1 FROM user WHERE id=? AND role IN ('worker','project_manager') AND status='active'",
            )
            .get(workerId)
        )
          throw new ValidationError(`Selected worker ${row} is not an active workforce member`);
      }
      const budgets = [
        input.revenueBudgetMinor,
        input.poCapMinor,
        input.fixedPriceMinor,
        input.travelBudgetMinor,
        input.expenseBudgetMinor,
        input.otherCostBudgetMinor,
      ];
      if (budgets.some((value) => value !== undefined && value < 0n))
        throw new ValidationError('Project budgets cannot be negative');
      if (
        input.laborBudgetMinutes !== undefined &&
        (!Number.isInteger(input.laborBudgetMinutes) || input.laborBudgetMinutes < 0)
      )
        throw new ValidationError('Labor budget minutes are invalid');
      let projectNumber: string;
      if (input.projectNumber?.trim()) {
        projectNumber = manualProjectNumber(input.projectNumber);
        if (
          this.sqlite
            .prepare('SELECT 1 FROM project WHERE lower(project_number)=lower(?)')
            .get(projectNumber)
        )
          throw new ValidationError('Project reference is already used by another project');
      } else
        projectNumber = uniqueProjectNumber(
          this.sqlite,
          projectReferenceBase(client.client_code, client.client_number, costCenterCode),
        );
      const id = newId();
      const timestamp = now();
      this.sqlite
        .prepare(
          'INSERT INTO project(id,project_number,cost_center_code,client_id,name,timezone,currency,status,billing_model,site_name,country,project_manager_id,expected_minutes_per_day,client_daily_minimum_minutes,po_number,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        )
        .run(
          id,
          projectNumber,
          costCenterCode,
          input.clientId,
          assertText(input.name, 'Project name', 200),
          timezone,
          input.currency,
          'active',
          input.billingModel,
          input.siteName ?? null,
          input.country ?? null,
          principal.role === 'project_manager' ? principal.userId : projectManagerId,
          expectedMinutes,
          clientDailyMinimumMinutes,
          input.poNumber ?? null,
          timestamp,
          timestamp,
        );
      const scheduleId = newId();
      this.sqlite
        .prepare(
          'INSERT INTO schedule(id,project_id,timezone,monday_minutes,tuesday_minutes,wednesday_minutes,thursday_minutes,friday_minutes,saturday_minutes,sunday_minutes,effective_from) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        )
        .run(
          scheduleId,
          id,
          timezone,
          expectedMinutes,
          expectedMinutes,
          expectedMinutes,
          expectedMinutes,
          expectedMinutes,
          expectedMinutes,
          0,
          startDate,
        );
      this.sqlite
        .prepare(
          `UPDATE project SET description=?,project_alias=?,start_date=?,planned_end_date=?,
             contract_number=?,budget_type=?,revenue_budget_minor=?,po_cap_minor=?,
             fixed_price_minor=?,
             labor_budget_minutes=?,travel_budget_minor=?,expense_budget_minor=?,other_cost_budget_minor=?,
             budget_minor=?,planned_minutes=?,weekly_close_enabled=?,daily_report_required=?,
             technical_reporting_required=?,notes=?,expected_schedule_id=?,updated_at=? WHERE id=?`,
        )
        .run(
          input.description?.trim() || null,
          input.projectAlias?.trim() || null,
          startDate,
          input.plannedEndDate || null,
          input.contractNumber?.trim() || null,
          input.budgetType ?? 'none',
          input.revenueBudgetMinor === undefined ? null : safeInteger(input.revenueBudgetMinor),
          input.poCapMinor === undefined ? null : safeInteger(input.poCapMinor),
          input.fixedPriceMinor === undefined ? null : safeInteger(input.fixedPriceMinor),
          input.laborBudgetMinutes ?? null,
          input.travelBudgetMinor === undefined ? null : safeInteger(input.travelBudgetMinor),
          input.expenseBudgetMinor === undefined ? null : safeInteger(input.expenseBudgetMinor),
          input.otherCostBudgetMinor === undefined ? null : safeInteger(input.otherCostBudgetMinor),
          input.revenueBudgetMinor !== undefined
            ? safeInteger(input.revenueBudgetMinor)
            : input.poCapMinor !== undefined
              ? safeInteger(input.poCapMinor)
              : null,
          input.laborBudgetMinutes ?? null,
          input.weeklyCloseEnabled ? 1 : 0,
          input.dailyReportRequired ? 1 : 0,
          input.technicalReportingRequired ? 1 : 0,
          input.notes?.trim() || null,
          scheduleId,
          timestamp,
          id,
        );
      if (projectManagerId) {
        const activeMembership = this.sqlite
          .prepare(
            "SELECT id,starts_on FROM project_member WHERE project_id=? AND user_id=? AND assignment_role='project_manager' AND status='active' ORDER BY starts_on,id LIMIT 1",
          )
          .get(id, projectManagerId) as { id: string; starts_on: string } | undefined;
        const exactMembership = activeMembership
          ? undefined
          : (this.sqlite
              .prepare(
                "SELECT id,starts_on FROM project_member WHERE project_id=? AND user_id=? AND assignment_role='project_manager' AND starts_on=? LIMIT 1",
              )
              .get(id, projectManagerId, startDate) as
              | { id: string; starts_on: string }
              | undefined);
        const membership = activeMembership ?? exactMembership;
        if (membership) {
          this.sqlite
            .prepare(
              "UPDATE project_member SET assignment_role='project_manager',ends_on=NULL,can_review=1,status='active',updated_at=?,version=version+1 WHERE id=?",
            )
            .run(timestamp, membership.id);
          this.audit(principal, 'assignment.update', 'project_member', membership.id, {
            projectId: id,
            workerId: projectManagerId,
            assignmentRole: 'project_manager',
            canReview: true,
          });
        } else {
          const membershipId = newId();
          this.sqlite
            .prepare(
              'INSERT INTO project_member(id,project_id,user_id,assignment_role,starts_on,ends_on,planned_minutes,can_review,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
            )
            .run(
              membershipId,
              id,
              projectManagerId,
              'project_manager',
              startDate,
              null,
              null,
              1,
              'active',
              timestamp,
              timestamp,
            );
          this.audit(principal, 'assignment.create', 'project_member', membershipId, {
            projectId: id,
            workerId: projectManagerId,
            assignmentRole: 'project_manager',
            canReview: true,
          });
        }
      }
      for (const workerId of initialWorkerIds) {
        const membershipId = newId();
        this.sqlite
          .prepare(
            'INSERT INTO project_member(id,project_id,user_id,assignment_role,starts_on,ends_on,planned_minutes,can_review,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          )
          .run(
            membershipId,
            id,
            workerId,
            'worker',
            initialWorkersStartOn,
            null,
            null,
            0,
            'active',
            timestamp,
            timestamp,
          );
        this.audit(principal, 'assignment.create', 'project_member', membershipId, {
          projectId: id,
          workerId,
          startsOn: initialWorkersStartOn,
          source: 'project_creation',
        });
      }
      this.sqlite
        .prepare(
          `UPDATE project SET ${siteSettings.map(([column]) => `${column}=?`).join(',')} WHERE id=?`,
        )
        .run(...siteSettings.map(([, value]) => value), id);
      this.audit(principal, 'project.create', 'project', id, {
        projectNumber,
        projectId: id,
        defaultInvoiceHoursRounding: true,
        ...Object.fromEntries(siteSettings),
      });
      return { id, projectNumber };
    });
  }

  createProjectCommercialPolicy(principal: Principal, input: ProjectCommercialPolicyInput) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    return this.commercialPolicies.createProjectCommercialPolicy(principal, input);
  }

  /** Project Settings › Overtime › "Copy rules from another project of this client". */
  copyProjectOvertimeRules(principal: Principal, input: CopyProjectOvertimeRulesInput) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    return this.commercialPolicies.copyProjectOvertimeRules(principal, input);
  }

  private assertHistoricalOvertimeOwner(principal: Principal) {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin') throw new AccessDeniedError('Owner role required');
    this.assertLiveSession(principal);
  }

  previewHistoricalOvertime(principal: Principal, input: HistoricalOvertimeInput) {
    this.assertHistoricalOvertimeOwner(principal);
    return historicalOvertimePreview(this.sqlite, input);
  }

  applyHistoricalOvertime(principal: Principal, input: HistoricalOvertimeInput, token: string, reason: string) {
    this.assertHistoricalOvertimeOwner(principal);
    return this.transaction(() => recordHistoricalOvertime(this.sqlite, principal, input, token, reason));
  }

  /** R4 plan 08 3.4: "Add overhead per hour" (Project settings > Money). */
  setProjectOverhead(principal: Principal, input: ProjectOverheadInput) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    return this.commercialPolicies.setProjectOverhead(principal, input);
  }

  projectOverheadState(principal: Principal, projectId: string) {
    return this.commercialPolicies.projectOverheadState(principal, projectId);
  }

  listProjectCommercialPolicies(principal: Principal, projectId: string) {
    return this.commercialPolicies.listProjectCommercialPolicies(principal, projectId);
  }

  resolveProjectCommercialPolicy(principal: Principal, projectId: string, onDate: string) {
    return this.commercialPolicies.resolveProjectCommercialPolicy(principal, projectId, onDate);
  }

  listProjectSchedule(principal: Principal, projectId: string) {
    this.assertProjectObjectAccess(principal, projectId);
    return this.planning.listProjectSchedule(principal, projectId);
  }

  updateProjectSchedule(
    principal: Principal,
    input: Readonly<{
      projectId: string;
      timezone: string;
      mondayMinutes: number;
      tuesdayMinutes: number;
      wednesdayMinutes: number;
      thursdayMinutes: number;
      fridayMinutes: number;
      saturdayMinutes: number;
      sundayMinutes: number;
      effectiveFrom: string;
    }>,
  ) {
    return this.planning.updateProjectSchedule(principal, input);
  }

  listSkills(principal: Principal) {
    return this.workforce.listSkills(principal);
  }

  createSkill(principal: Principal, input: Readonly<{ code: string; name: string }>) {
    return this.workforce.createSkill(principal, input);
  }

  setWorkerSkill(
    principal: Principal,
    input: Readonly<{ workerId: string; skillId: string; proficiency: number }>,
  ): void {
    return this.workforce.setWorkerSkill(principal, input);
  }

  listWorkerSkills(principal: Principal, workerId?: string) {
    return this.workforce.listWorkerSkills(principal, workerId);
  }

  setWorkerAvailability(
    principal: Principal,
    input: Readonly<{
      id?: string;
      version?: number;
      workerId: string;
      startsAt: string;
      endsAt: string;
      availability: 'available' | 'unavailable' | 'tentative';
      note?: string;
    }>,
  ) {
    return this.workforce.setWorkerAvailability(principal, input);
  }

  listWorkerAvailability(principal: Principal, workerId?: string) {
    return this.workforce.listWorkerAvailability(principal, workerId);
  }

  createProjectMilestone(
    principal: Principal,
    input: Readonly<{
      projectId: string;
      name: string;
      description?: string;
      amountMinor: bigint;
      dueOn?: string;
    }>,
  ) {
    this.assertActive(principal);
    if (!canManageAssignments(principal, input.projectId))
      throw new AccessDeniedError('Project milestone administration required');
    const project = this.sqlite
      .prepare('SELECT currency FROM project WHERE id=?')
      .get(input.projectId) as { currency: Currency } | undefined;
    if (!project) throw new ValidationError('Project not found');
    if (input.dueOn) assertDate(input.dueOn, 'Milestone date');
    if (input.amountMinor <= 0n) throw new ValidationError('Milestone amount must be positive');
    const id = newId();
    const timestamp = now();
    this.sqlite
      .prepare(
        "INSERT INTO project_milestone(id,project_id,name,description,amount_minor,currency,due_on,approval_state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'draft',?,?)",
      )
      .run(
        id,
        input.projectId,
        assertText(input.name, 'Milestone name', 200),
        input.description?.trim() || null,
        safeInteger(input.amountMinor),
        project.currency,
        input.dueOn ?? null,
        timestamp,
        timestamp,
      );
    this.audit(principal, 'milestone.create', 'project_milestone', id, {
      projectId: input.projectId,
      amountMinor: input.amountMinor.toString(),
    });
    return { id, version: 1 };
  }

  listMilestonesForReview(principal: Principal) {
    this.assertReadable(principal);
    if (
      principal.role !== 'owner_admin' &&
      principal.role !== 'finance_admin' &&
      principal.role !== 'project_manager' &&
      principal.role !== 'auditor_read_only'
    )
      throw new AccessDeniedError('Milestone review access required');
    const current = today();
    const projectIds =
      principal.role === 'project_manager'
        ? (
            this.sqlite
              .prepare(
                `SELECT project_id FROM project_member
                  WHERE user_id=? AND status='active' AND can_review=1
                    AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?)
                  ORDER BY project_id`,
              )
              .all(principal.userId, current, current) as Array<{ project_id: string }>
          )
            .map((row) => row.project_id)
            .filter((projectId) => principal.projectIds.has(projectId))
        : [];
    if (principal.role === 'project_manager' && projectIds.length === 0) return [];
    const restriction = projectIds.length
      ? ` AND pm.project_id IN (${projectIds.map(() => '?').join(',')})`
      : '';
    return this.sqlite
      .prepare(
        `SELECT pm.id,pm.project_id,pm.name,pm.description,pm.amount_minor,pm.currency,pm.due_on,pm.approval_state,pm.version,
                p.project_number,p.name project_name
         FROM project_milestone pm JOIN project p ON p.id=pm.project_id
         WHERE pm.approval_state='submitted'${restriction} ORDER BY pm.due_on,pm.id`,
      )
      .all(...projectIds);
  }

  submitProjectMilestone(principal: Principal, milestoneId: string, version: number): void {
    this.assertActive(principal);
    const row = this.sqlite
      .prepare('SELECT project_id,approval_state FROM project_milestone WHERE id=? AND version=?')
      .get(milestoneId, version) as { project_id: string; approval_state: string } | undefined;
    if (!row) throw new ConflictError('Milestone changed or not found');
    if (!canManageAssignments(principal, row.project_id))
      throw new AccessDeniedError('Project milestone administration required');
    const result = this.sqlite
      .prepare(
        "UPDATE project_milestone SET approval_state='submitted',updated_at=?,version=version+1 WHERE id=? AND version=? AND approval_state IN ('draft','rejected')",
      )
      .run(now(), milestoneId, version);
    if (result.changes !== 1) throw new ConflictError('Milestone cannot be submitted');
  }

  reviewProjectMilestone(
    principal: Principal,
    milestoneId: string,
    decision: 'approved' | 'rejected',
    reason?: string,
  ): void {
    this.transaction(() => {
      this.assertActive(principal);
      const row = this.sqlite
        .prepare(
          `SELECT pm.project_id,pm.approval_state,p.status project_status
             FROM project_milestone pm
             JOIN project p ON p.id=pm.project_id
            WHERE pm.id=?`,
        )
        .get(milestoneId) as
        | { project_id: string; approval_state: string; project_status: string }
        | undefined;
      if (!row) throw new ValidationError('Milestone not found');
      this.assertOperationalReviewer(principal, row.project_id);
      if (row.project_status !== 'active')
        throw new AccessDeniedError('Active project required for milestone review');
      if (row.approval_state !== 'submitted')
        throw new ConflictError('Submitted milestone required');
      const timestamp = now();
      const result = this.sqlite
        .prepare(
          "UPDATE project_milestone SET approval_state=?,approved_by=?,approved_at=?,updated_at=?,version=version+1 WHERE id=? AND approval_state='submitted'",
        )
        .run(
          decision,
          decision === 'approved' ? principal.userId : null,
          decision === 'approved' ? timestamp : null,
          timestamp,
          milestoneId,
        );
      if (result.changes !== 1) throw new ConflictError('Submitted milestone required');
      this.sqlite
        .prepare(
          'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(
          newId(),
          'milestone',
          milestoneId,
          row.approval_state,
          decision,
          principal.userId,
          reason ?? null,
          timestamp,
        );
      this.audit(principal, `milestone.${decision}`, 'project_milestone', milestoneId, {
        reason: reason ?? null,
      });
    });
  }

  assignWorker(
    principal: Principal,
    input: {
      projectId: string;
      workerId: string;
      startsOn: string;
      endsOn?: string;
      plannedMinutes?: number;
      canReview?: boolean;
    },
  ) {
    return this.workforce.assignWorker(principal, input);
  }

  /** R5: a finance_admin whose back-office capability is live right now (read from SQLite). */
  private recordsForAsBackOffice(principal: Principal): boolean {
    return principal.role === 'finance_admin' && Boolean(readBackOffice(this.sqlite, principal.userId));
  }

  /**
   * R5 (plan 10, 6.2 "Add hours for this person"): the back office records hours for a person
   * on a day his assignment covers. Never outside the assignment (that stays the owner's
   * power), never for supplier staff (their coordinator records them). The entry is the
   * person's draft: it still goes through sending and the owner's approval.
   */
  private assertBackOfficeRecordsFor(
    principal: Principal,
    workerId: string,
    projectId: string,
    date: string,
  ): void {
    if (!this.recordsForAsBackOffice(principal))
      throw new AccessDeniedError('Owner administration required to record for another worker');
    this.assertLiveSession(principal);
    if (this.sqlite.prepare('SELECT 1 FROM supplier_user_profile WHERE user_id=?').get(workerId))
      throw new AccessDeniedError('Supplier staff hours are recorded by their coordinator');
    if (
      !this.sqlite
        .prepare(
          "SELECT 1 FROM project_member pm JOIN user u ON u.id=pm.user_id JOIN project p ON p.id=pm.project_id WHERE pm.project_id=? AND pm.user_id=? AND pm.status='active' AND u.status='active' AND u.role IN ('worker','project_manager') AND p.status IN ('active','planned','paused') AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)",
        )
        .get(projectId, workerId, date, date)
    )
      throw new AccessDeniedError('Active worker assignment required');
  }

  private assertOwnerSubject(
    principal: Principal,
    workerId: string,
    projectId: string,
    date: string,
  ): void {
    if (workerId === principal.userId) return;
    if (this.recordsForAsBackOffice(principal)) {
      this.assertBackOfficeRecordsFor(principal, workerId, projectId, date);
      return;
    }
    if (principal.role === 'project_manager') {
      this.assertDelegatedWorkerAccess(principal, workerId, projectId, date);
      return;
    }
    if (
      principal.role !== 'owner_admin' ||
      this.sqlite.prepare('SELECT role FROM user WHERE id=?').get(principal.userId)?.role !==
        'owner_admin'
    )
      throw new AccessDeniedError('Owner administration required to record for another worker');
    this.assertLiveSession(principal);
    if (
      !this.sqlite
        .prepare(
          "SELECT 1 FROM project_member pm JOIN user u ON u.id=pm.user_id WHERE pm.project_id=? AND pm.user_id=? AND pm.status='active' AND u.status='active' AND u.role IN ('worker','project_manager') AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)",
        )
        .get(projectId, workerId, date, date)
    )
      throw new AccessDeniedError('Active worker assignment required');
  }

  private assertDelegatedWorkerAccess(
    principal: Principal,
    workerId: string,
    projectId: string,
    date: string,
  ): void {
    if (principal.role !== 'project_manager')
      throw new AccessDeniedError('Project manager delegation required');
    this.assertLiveSession(principal);
    if (!principal.projectIds.has(projectId))
      throw new AccessDeniedError('Project manager project scope required');
    const assignment = this.sqlite
      .prepare(
        `SELECT 1
           FROM project_member pm
           JOIN user subject ON subject.id=pm.user_id
          WHERE pm.project_id=? AND pm.user_id=? AND pm.status='active'
            AND subject.status='active' AND subject.role IN ('worker','project_manager')
            AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)
          LIMIT 1`,
      )
      .get(projectId, workerId, date, date);
    if (!assignment) throw new AccessDeniedError('Active worker assignment required');
  }

  /**
   * Owner records for a day that no active assignment covers. Without the explicit
   * `ensureAssignment` choice the Owner gets a precise problem (code
   * OWNER_ASSIGNMENT_EXTENSION_AVAILABLE) so the screen can offer the one-step
   * "Extend/create the assignment and save"; with it, the nearest assignment is
   * extended (or a one-day assignment created), audited and notified, inside the
   * caller's transaction. Other roles never reach this path.
   */
  /**
   * R2 follow-up (plan 06 §11): "Extend the assignment" from the Owner's edit of existing hours
   * or expenses (OwnerTimeControls / OwnerExpenseControls deps). Same path as a new Owner
   * record: the nearest assignment is extended or a one-day one created, audited and notified.
   */
  ownerEnsureCoveringAssignment(
    principal: Principal,
    input: Readonly<{ projectId: string; workerId: string; date: string; reason: string }>,
  ): { assignmentId: string; action: 'covered' | 'extended' | 'created' } {
    return this.workforce.ownerEnsureCoveringAssignment(principal, input);
  }

  private ownerAssignmentGate(
    principal: Principal,
    workerId: string,
    projectId: string,
    date: string,
    ensureAssignment: boolean | undefined,
    record: 'time' | 'expense',
  ): void {
    if (principal.role !== 'owner_admin') return;
    assertDate(date, record === 'time' ? 'Work date' : 'Expense date');
    const covered = this.sqlite
      .prepare(
        `SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active'
           AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?) LIMIT 1`,
      )
      .get(projectId, workerId, date, date);
    if (covered) return;
    if (!ensureAssignment) {
      const project = this.sqlite
        .prepare('SELECT project_number,name,status FROM project WHERE id=?')
        .get(projectId) as { project_number: string; name: string; status: string } | undefined;
      const person = this.sqlite.prepare('SELECT name,email FROM user WHERE id=?').get(workerId) as
        | { name: string | null; email: string }
        | undefined;
      const error = new AccessDeniedError('Owner assignment extension available');
      Object.assign(error, {
        code: 'OWNER_ASSIGNMENT_EXTENSION_AVAILABLE',
        ownerAssignment: {
          projectId,
          workerId,
          date,
          projectLabel: project ? `${project.project_number} · ${project.name}` : '',
          personName: person ? person.name || person.email : '',
          projectOpen: Boolean(project && ['active', 'planned', 'paused'].includes(project.status)),
        },
      });
      throw error;
    }
    this.workforce.ownerEnsureCoveringAssignment(principal, {
      projectId,
      workerId,
      date,
      reason:
        record === 'time'
          ? 'Owner recorded time on a day outside the assignment'
          : 'Owner recorded an expense on a day outside the assignment',
    });
  }

  createTimeEntry(
    principal: Principal,
    input: TimeInput,
    workerId = principal.userId,
    options: Readonly<{ allowExactDuplicate?: boolean; ensureAssignment?: boolean }> = {},
  ): { id: string; version: number } {
    if (principal.role === 'owner_admin') {
      const covered = this.sqlite
        .prepare(
          `SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active'
             AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?) LIMIT 1`,
        )
        .get(input.projectId, workerId, input.workDate, input.workDate);
      if (!covered)
        return this.transaction(() => {
          this.ownerAssignmentGate(
            principal,
            workerId,
            input.projectId,
            input.workDate,
            options.ensureAssignment,
            'time',
          );
          return this.createTimeEntry(principal, input, workerId, {
            allowExactDuplicate: options.allowExactDuplicate,
          });
        });
    }
    this.assertOwnerSubject(principal, workerId, input.projectId, input.workDate);
    const backOfficeForOther =
      workerId !== principal.userId && this.recordsForAsBackOffice(principal);
    if (principal.role === 'worker')
      this.assertProjectObjectAccess(principal, input.projectId, input.workDate, workerId);
    else if (principal.role !== 'owner_admin' && !backOfficeForOther)
      this.assertProjectMembership(principal, input.projectId, input.workDate);
    return this.time.createTimeEntryForWorker(principal, workerId, input, {
      allowExactDuplicate: options.allowExactDuplicate,
    });
  }

  /** Save a week's editable daily entries as one unit. Each row runs the same
   * live assignment, overlap, and audit checks as the single-entry command. */
  createTimeBatch(
    principal: Principal,
    workerId: string,
    entries: readonly TimeInput[],
    options: Readonly<{ allowExactDuplicate?: boolean; ensureAssignment?: boolean }> = {},
  ) {
    this.assertActive(principal);
    if (entries.length < 1 || entries.length > 31)
      throw new ValidationError('Choose 1 to 31 days for a time batch');
    const dates = new Set(entries.map((entry) => entry.workDate));
    if (dates.size !== entries.length)
      throw new ValidationError('A time batch can contain only one entry per day');
    return this.transaction(() => {
      const created = entries.map((entry) => {
        try {
          return this.createTimeEntry(principal, entry, workerId, options);
        } catch (error) {
          if (
            error instanceof ConflictError &&
            error.message === 'Identical time entry already exists'
          )
            Object.assign(error, { duplicateDate: entry.workDate });
          throw error;
        }
      });
      return { created };
    });
  }

  /**
   * Capture one person's work and its expense as one operational unit.  The
   * expense scope is derived from the saved shift, so callers cannot attach
   * it to another worker/project/date or report success after a partial save.
   * Receipt upload remains a separate, staged operation before this command.
   */
  createTimeWithExpense(
    principal: Principal,
    input: TimeInput,
    expense: Omit<ExpenseInput, 'projectId' | 'spentOn' | 'timeEntryId'>,
    requestId: string,
    workerId = principal.userId,
    options: Readonly<{ allowExactDuplicate?: boolean; ensureAssignment?: boolean }> = {},
  ): {
    time: { id: string; version: number };
    expense: { id: string; version: number };
    replayed: boolean;
  } {
    this.assertActive(principal);
    if (!/^[a-zA-Z0-9_-]{16,200}$/u.test(requestId))
      throw new ValidationError('Time and expense request ID is invalid');
    return this.transaction(() => {
      // Revalidate current scope before returning any source identifiers on a
      // retry. A revoked or newly restricted actor cannot inspect old results.
      this.ownerAssignmentGate(
        principal,
        workerId,
        input.projectId,
        input.workDate,
        options.ensureAssignment,
        'time',
      );
      this.assertOwnerSubject(principal, workerId, input.projectId, input.workDate);
      if (principal.role === 'worker')
        this.assertProjectObjectAccess(principal, input.projectId, input.workDate, workerId);
      else if (principal.role !== 'owner_admin')
        this.assertProjectMembership(principal, input.projectId, input.workDate);
      const hash = createHash('sha256')
        .update(
          JSON.stringify({
            workerId,
            projectId: input.projectId,
            workDate: input.workDate,
            category: input.category,
            activityCode: input.activityCode?.trim() || null,
            minutes: input.minutes,
            summary: input.summary.trim(),
            site: input.site?.trim() || null,
            startTime: input.startTime || null,
            endTime: input.endTime || null,
            breakMinutes: input.breakMinutes ?? null,
            vendor: expense.vendor?.trim() ?? '',
            expenseCategory: expense.category,
            expenseDescription: expense.description.trim(),
            expenseCurrency: expense.currency,
            expenseAmountMinor: expense.amountMinor.toString(),
            whoPaid: expense.whoPaid,
            occurredTimeLocal: expense.occurredTimeLocal || null,
            paymentMethod: expense.paymentMethod?.trim() || null,
            receiptRequired: expense.receiptRequired,
            receiptDocumentId: expense.receiptDocumentId || null,
            ...(options.allowExactDuplicate ? { allowExactDuplicate: true } : {}),
          }),
        )
        .digest('hex');
      const previous = this.sqlite
        .prepare(
          'SELECT payload_sha256 hash,time_entry_id timeId,expense_id expenseId FROM operational_time_expense_request WHERE actor_user_id=? AND request_id=?',
        )
        .get(principal.userId, requestId) as
        | { hash: string; timeId: string; expenseId: string }
        | undefined;
      if (previous) {
        if (previous.hash !== hash) throw new ConflictError('Time and expense retry has changed');
        const state = this.sqlite
          .prepare(
            `SELECT t.approval_state time_state,e.approval_state expense_state
          FROM time_entry t JOIN expense e ON e.id=? WHERE t.id=?`,
          )
          .get(previous.expenseId, previous.timeId) as
          | { time_state: string; expense_state: string }
          | undefined;
        if (!state || state.time_state === 'void' || state.expense_state === 'void')
          throw new ConflictError('Time and expense request was withdrawn');
        return {
          time: { id: previous.timeId, version: 1 },
          expense: { id: previous.expenseId, version: 1 },
          replayed: true,
        };
      }
      const time = this.createTimeEntry(principal, input, workerId, options);
      const createdExpense = this.createExpense(
        principal,
        {
          ...expense,
          projectId: input.projectId,
          spentOn: input.workDate,
          timeEntryId: time.id,
        },
        workerId,
      );
      this.sqlite
        .prepare(
          'INSERT INTO operational_time_expense_request(actor_user_id,request_id,payload_sha256,time_entry_id,expense_id,created_at) VALUES(?,?,?,?,?,?)',
        )
        .run(principal.userId, requestId, hash, time.id, createdExpense.id, now());
      return {
        time,
        expense: { id: createdExpense.id, version: createdExpense.version },
        replayed: false,
      };
    });
  }

  /**
   * Owner decision 2026-11-30: a PM sends on someone's behalf only what HE recorded for
   * them (audited create), never a draft the person wrote and may still be editing.
   */
  private managerRecorded(principal: Principal, entityType: 'time_entry' | 'expense', id: string): boolean {
    return Boolean(
      this.sqlite
        .prepare(
          'SELECT 1 FROM audit_event WHERE actor_id=? AND entity_type=? AND entity_id=? AND action=? LIMIT 1',
        )
        .get(
          principal.userId,
          entityType,
          id,
          entityType === 'expense' ? 'expense.create' : 'time.create',
        ),
    );
  }

  submitTime(
    principal: Principal,
    id: string,
    baseVersion: number,
    options: Readonly<{ linkedWeekSubmission?: boolean; onBehalfForInvoice?: boolean }> = {},
  ) {
    this.assertActive(principal);
    const scope = this.sqlite
      .prepare('SELECT project_id,worker_id,work_date FROM time_entry WHERE id=?')
      .get(id) as { project_id: string; worker_id: string; work_date: string } | undefined;
    if (!scope) throw new ValidationError('Time entry not found');
    if (
      principal.role === 'project_manager' &&
      scope.worker_id !== principal.userId &&
      !this.managerRecorded(principal, 'time_entry', id)
    )
      throw new AccessDeniedError('Only the person can change their own draft');
    this.assertProjectObjectAccess(principal, scope.project_id, scope.work_date, scope.worker_id);
    if (
      !options.linkedWeekSubmission &&
      this.sqlite
        .prepare('SELECT 1 FROM operational_time_expense_request WHERE time_entry_id=? LIMIT 1')
        .get(id)
    )
      throw new ConflictError('Linked time and meal drafts must be submitted together');
    return this.time.submitTime(principal, id, baseVersion, {
      onBehalfForInvoice: options.onBehalfForInvoice === true,
    });
  }

  /** Send a reviewed project row to the approval queue, preserving the worker and the sending owner. */
  submitProjectRecord(principal: Principal, input: Readonly<{
    projectId: string;
    kind: 'hours' | 'expenses';
    id: string;
    version: number;
    linkedDraft?: { id: string; version: number };
  }>): void {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin') throw new AccessDeniedError('Owner role required');
    this.assertLiveSession(principal);
    this.transaction(() => {
      const hours = input.kind === 'hours';
      const table = hours ? 'time_entry' : 'expense';
      const row = this.sqlite.prepare(
        `SELECT approval_state,version FROM ${table} WHERE id=? AND project_id=?`,
      ).get(input.id, input.projectId) as { approval_state: string; version: number } | undefined;
      if (!row) throw new ValidationError('Record not found in this project');
      if (row.version !== input.version) throw new ConflictError('Record changed before submission');
      if (input.linkedDraft) {
        const time = hours ? input : input.linkedDraft;
        const expense = hours ? input.linkedDraft : input;
        const pair = this.sqlite.prepare(
          `SELECT 1 FROM operational_time_expense_request r JOIN time_entry t ON t.id=r.time_entry_id
           JOIN expense e ON e.id=r.expense_id WHERE t.id=? AND e.id=? AND t.project_id=? AND e.project_id=t.project_id
           AND t.worker_id=e.worker_id AND t.version=? AND e.version=? AND t.approval_state='draft' AND e.approval_state='draft'`,
        ).get(time.id, expense.id, input.projectId, time.version, expense.version);
        if (!pair) throw new ConflictError('Linked drafts changed before submission');
        this.submitTime(principal, time.id, time.version, { linkedWeekSubmission: true });
        this.submitExpense(principal, expense.id, expense.version);
      } else if (row.approval_state === 'needs_changes') {
        const reason = 'Resubmitted by the owner from project review';
        if (hours) this.time.acceptReturnedTime(principal, input.id, input.version, reason, 'project_review');
        else this.acceptReturnedExpense(principal, input.id, input.version, reason, 'project_review');
      } else if (hours) this.submitTime(principal, input.id, input.version);
      else this.submitExpense(principal, input.id, input.version);
    });
  }

  /** Submit the exact drafts the user reviewed for one worker and ISO week.
   * The complete set and versions are rechecked under one immediate lock so a
   * stale page cannot silently omit a newly created or edited draft. Only
   * linked meal expenses created from Log time travel with their hours. */
  submitTimeWeek(
    principal: Principal,
    workerId: string,
    weekStart: string,
    expected: readonly Readonly<{ id: string; version: number }>[],
  ) {
    this.assertActive(principal);
    assertDate(weekStart, 'Week start');
    const date = new Date(`${weekStart}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || date.getUTCDay() !== 1)
      throw new ValidationError('Week start must be a Monday');
    // Owner decision 2026-11-30: the project manager also sends the hours he logs for
    // someone else, but only on his own projects (each entry is still checked by
    // submitTime: PM project scope and an active assignment on that day).
    const managerOnBehalf = workerId !== principal.userId && principal.role === 'project_manager';
    if (workerId !== principal.userId) {
      if (principal.role !== 'owner_admin' && !managerOnBehalf)
        throw new AccessDeniedError('Only the owner can submit another worker’s week');
      this.assertLiveSession(principal);
    }
    if (expected.length < 1 || expected.length > 200)
      throw new ValidationError('Select a week with 1 to 200 draft entries');
    const weekEnd = shiftIsoDate(weekStart, 6);
    return this.transaction(() => {
      const allRows = this.sqlite
        .prepare(
          `SELECT t.id,t.project_id,t.worker_id,t.work_date,t.version
             FROM time_entry t
            WHERE t.worker_id=? AND t.work_date BETWEEN ? AND ? AND t.approval_state='draft'
              AND EXISTS (SELECT 1 FROM project p WHERE p.id=t.project_id AND p.status<>'archived')
              -- Round 2: a draft the supplier coordinator recorded stays his to send.
              AND NOT (t.worker_id=? AND (EXISTS (SELECT 1 FROM supplier_time_entry_recorder rec
                     WHERE rec.time_entry_id=t.id AND rec.recorded_by_user_id<>t.worker_id)
                OR EXISTS (SELECT 1 FROM record_correction_link link
                     JOIN supplier_user_profile sp ON sp.user_id=link.actor_user_id AND sp.profile='supplier_coordinator'
                     WHERE link.record_type='time_entry' AND link.correction_id=t.id AND link.actor_user_id<>t.worker_id)))
            ORDER BY t.work_date,t.id`,
        )
        .all(workerId, weekStart, weekEnd, principal.userId) as Array<{
        id: string;
        project_id: string;
        worker_id: string;
        work_date: string;
        version: number;
      }>;
      // The PM sends only the drafts of his own projects (the ones his week view shows).
      const rows = managerOnBehalf
        ? allRows.filter(
            (row) =>
              principal.projectIds.has(row.project_id) &&
              this.managerRecorded(principal, 'time_entry', row.id),
          )
        : allRows;
      const versions = new Map(expected.map((row) => [row.id, row.version]));
      // A PM's view also lists the person's own drafts, which he does not send: only the
      // drafts he sends must match what he saw.
      if (managerOnBehalf && rows.length === 0)
        throw new ValidationError('Select a week with 1 to 200 draft entries');
      if (
        versions.size !== expected.length ||
        (managerOnBehalf ? false : rows.length !== expected.length) ||
        rows.some((row) => versions.get(row.id) !== row.version)
      )
        throw new ConflictError('Week changed. Refresh and review its drafts before submitting');
      type LinkedMeal = {
        id: string | null;
        version: number | null;
        project_id: string | null;
        worker_id: string | null;
        spent_on: string | null;
        time_entry_id: string | null;
        category: string | null;
        approval_state: string | null;
      };
      const linkedMeals = new Map<string, LinkedMeal>();
      // Validate every immutable link before changing any time state. A changed
      // expense must never be silently skipped by the weekly submission.
      for (const row of rows) {
        const links = this.sqlite
          .prepare(
            `SELECT e.id,e.version,e.project_id,e.worker_id,e.spent_on,
              e.time_entry_id,e.category,e.approval_state
            FROM operational_time_expense_request link
            LEFT JOIN expense e ON e.id=link.expense_id
            WHERE link.time_entry_id=?`,
          )
          .all(row.id) as LinkedMeal[];
        if (links.length > 1)
          throw new ConflictError('Linked meal no longer matches its time entry');
        const meal = links[0];
        if (!meal) continue;
        if (
          !meal.id ||
          meal.project_id !== row.project_id ||
          meal.worker_id !== row.worker_id ||
          meal.spent_on !== row.work_date ||
          meal.time_entry_id !== row.id ||
          meal.category !== 'meals' ||
          !['draft', 'submitted', 'needs_changes', 'approved', 'locked'].includes(
            meal.approval_state ?? '',
          )
        )
          throw new ConflictError('Linked meal no longer matches its time entry');
        linkedMeals.set(row.id, meal);
      }
      let mealsSubmitted = 0;
      for (const row of rows) {
        this.submitTime(principal, row.id, row.version, { linkedWeekSubmission: true });
        const meal = linkedMeals.get(row.id);
        if (meal?.approval_state === 'draft') {
          this.submitExpense(principal, meal.id!, meal.version!);
          mealsSubmitted += 1;
        }
      }
      return { timeSubmitted: rows.length, mealsSubmitted };
    });
  }

  /**
   * Save one worker's week timesheet (rows = project + category, columns =
   * days) as one atomic unit, optionally submitting every draft of that week
   * for approval in the same transaction.  Every cell reuses the canonical
   * single-entry commands, so assignment, delegation, overlap, lock,
   * version and audit rules stay identical:
   * - empty cell + hours      -> createTimeEntry (actual time only; planned
   *                              hours are never copied)
   * - own unsubmitted draft   -> updateTimeEntry, or deleteTime when cleared
   * - reviewer-returned entry -> append-only correction draft
   * - submitted/approved/locked/linked entries are read-only.
   * A failing cell rolls the whole week back and is reported with its
   * project and date (`weekCell` on the thrown error).
   */
  saveTimeWeek(
    principal: Principal,
    input: Readonly<{
      workerId: string;
      weekStart: string;
      cells: readonly Readonly<{
        projectId: string;
        category: string;
        workDate: string;
        minutes: number | null;
        id?: string;
        version?: number;
        /**
         * Optional collapsed "+ detail": start/end (HH:mm, an end before the
         * start is an overnight shift kept on the start date), break minutes
         * and a short note. When start/end are given, minutes must equal
         * end - start - break (validated by the canonical entry checks).
         * Omitted = keep the stored detail unless the hours change.
         */
        detail?: Readonly<{
          startTime: string | null;
          endTime: string | null;
          breakMinutes: number | null;
          note: string;
        }>;
      }>[];
      /** Drafts (id + version) the user saw on screen; required to submit. */
      expected?: readonly Readonly<{ id: string; version: number }>[];
      submit?: boolean;
      /** Submit only this day's drafts (One day "Save & send"). */
      submitDay?: string;
      correctionReason?: string;
      /** Owner only: extend/create the assignment for days it does not cover. */
      ensureAssignment?: boolean;
    }>,
  ) {
    this.assertActive(principal);
    assertDate(input.weekStart, 'Week start');
    if (input.submitDay !== undefined) assertDate(input.submitDay, 'Work date');
    const start = new Date(`${input.weekStart}T00:00:00.000Z`);
    if (!Number.isFinite(start.getTime()) || start.getUTCDay() !== 1)
      throw new ValidationError('Week start must be a Monday');
    if (input.cells.length > 300) throw new ValidationError('Too many timesheet cells');
    const weekEnd = shiftIsoDate(input.weekStart, 6);
    const workerId = input.workerId || principal.userId;
    if (principal.role === 'worker' && workerId !== principal.userId) {
      return this.transaction(() => {
        const crew = new CrewLeaderRepository(this.sqlite);
        const projects = new Set(input.cells.map(cell => cell.projectId));
        for (const cell of input.cells) {
          crew.authorizeDelegatedOperationalEntry(principal, workerId, cell.projectId, cell.workDate);
        }
        for (const expected of input.expected ?? []) {
          const entry = crew.entryDetail(principal, expected.id);
          if (entry.workerId !== workerId || entry.workDate < input.weekStart || entry.workDate > weekEnd)
            throw new AccessDeniedError('Active project crew delegation required');
          if (!input.submitDay || entry.workDate === input.submitDay) projects.add(entry.projectId);
        }
        if (!projects.size) throw new AccessDeniedError('Active project crew delegation required');
        const result = {created:0,updated:0,removed:0,corrected:0,submitted:0};
        for (const projectId of projects) {
          const saved = crew.saveWeek(principal, {
            projectId, weekStart:input.weekStart, expected:input.expected,
            cells:input.cells.filter(cell=>cell.projectId===projectId).map(cell=>({...cell,workerId})),
            submit:!!(input.submit || input.submitDay), submitOnly:{workerId,day:input.submitDay},
            correctionReason:input.correctionReason,
          });
          result.created += saved.created;
          result.updated += saved.updated;
          result.removed += saved.removed;
          result.corrected += saved.corrected;
          result.submitted += saved.submitted;
        }
        if ((input.submit || input.submitDay) && !result.submitted)
          throw new ValidationError('There are no draft hours to send this week');
        return result;
      });
    }
    const reason = input.correctionReason?.trim().slice(0, 2000) ?? '';
    const withCell = <T>(
      cell: Readonly<{ projectId: string; workDate: string; category: string }>,
      work: () => T,
    ): T => {
      try {
        return work();
      } catch (error) {
        if (error && typeof error === 'object')
          Object.assign(error, {
            weekCell: {
              projectId: cell.projectId,
              workDate: cell.workDate,
              category: cell.category,
            },
          });
        throw error;
      }
    };
    // Round 2: a project manager logging for someone else names only projects he manages
    // and people on them; anything else is refused instead of answering "saved" with 0 rows.
    if (workerId !== principal.userId && principal.role === 'project_manager') {
      const managed = new Set([...principal.projectIds]);
      for (const cell of input.cells) {
        const member =
          managed.has(cell.projectId) &&
          this.sqlite
            .prepare(
              "SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active' LIMIT 1",
            )
            .get(cell.projectId, workerId);
        if (!member)
          withCell(cell, () => {
            throw new AccessDeniedError('Time entry access required');
          });
      }
    }
    return this.transaction(() => {
      const versions = new Map((input.expected ?? []).map((row) => [row.id, row.version]));
      let created = 0;
      let updated = 0;
      let removed = 0;
      let corrected = 0;
      for (const cell of input.cells) {
        if (cell.workDate < input.weekStart || cell.workDate > weekEnd)
          withCell(cell, () => {
            throw new ValidationError('A daily entry is outside the selected week');
          });
        if (
          cell.minutes !== null &&
          (!Number.isInteger(cell.minutes) || cell.minutes < 0 || cell.minutes > 1440)
        )
          withCell(cell, () => {
            throw new ValidationError('Minutes must be an integer from 0 to 1440');
          });
        const detail = cell.detail;
        const note = detail?.note.trim().slice(0, 500) ?? '';
        const interval =
          detail && detail.startTime && detail.endTime
            ? {
                startTime: detail.startTime,
                endTime: detail.endTime,
                breakMinutes: detail.breakMinutes ?? 0,
              }
            : null;
        if (!cell.id) {
          if (!cell.minutes) continue;
          const result = withCell(cell, () =>
            this.createTimeEntry(
              principal,
              {
                projectId: cell.projectId,
                workDate: cell.workDate,
                category: cell.category,
                minutes: cell.minutes as number,
                summary: note,
                ...(interval ?? {}),
              },
              workerId,
              { ensureAssignment: input.ensureAssignment === true },
            ),
          );
          versions.set(result.id, result.version);
          created += 1;
          continue;
        }
        const current = this.sqlite
          .prepare(
            `SELECT t.id,t.project_id,t.worker_id,t.work_date,t.category,t.minutes,t.start_time,
                    t.end_time,t.break_minutes,t.activity_summary,
                    t.approval_state,t.submitted_at,t.version,
                    EXISTS(SELECT 1 FROM operational_time_expense_request r WHERE r.time_entry_id=t.id) linked_pair,
                    EXISTS(SELECT 1 FROM record_correction_link l WHERE l.record_type='time_entry' AND l.correction_id=t.id) correction_linked
               FROM time_entry t WHERE t.id=?`,
          )
          .get(cell.id) as
          | {
              id: string;
              project_id: string;
              worker_id: string;
              work_date: string;
              category: string;
              minutes: number;
              start_time: string | null;
              end_time: string | null;
              break_minutes: number | null;
              activity_summary: string | null;
              approval_state: string;
              submitted_at: string | null;
              version: number;
              linked_pair: number;
              correction_linked: number;
            }
          | undefined;
        if (
          !current ||
          current.worker_id !== workerId ||
          current.project_id !== cell.projectId ||
          current.work_date !== cell.workDate
        )
          withCell(cell, () => {
            throw new ValidationError('Time entry not found');
          });
        const row = current!;
        if (row.version !== cell.version)
          withCell(cell, () => {
            throw new ConflictError('Week changed. Refresh and review its drafts before submitting');
          });
        const minutes = cell.minutes ?? 0;
        const detailChanged =
          detail !== undefined &&
          ((interval?.startTime ?? null) !== row.start_time ||
            (interval?.endTime ?? null) !== row.end_time ||
            (interval ? interval.breakMinutes : null) !==
              (row.start_time === null ? null : row.break_minutes) ||
            note !== (row.activity_summary ?? ''));
        if (minutes === row.minutes && !detailChanged) continue;
        const storedInterval = row.start_time !== null;
        // New detail replaces the stored one; plain hour edits drop a stale interval.
        const intervalPatch = interval
          ? interval
          : detail !== undefined || storedInterval
            ? { startTime: null, endTime: null, breakMinutes: null }
            : {};
        if (
          row.approval_state === 'draft' &&
          !row.submitted_at &&
          !Number(row.linked_pair) &&
          !Number(row.correction_linked)
        ) {
          if (minutes === 0) {
            withCell(cell, () => this.deleteTime(principal, row.id, row.version));
            versions.delete(row.id);
            removed += 1;
          } else {
            const result = withCell(cell, () =>
              this.updateTimeEntry(principal, {
                id: row.id,
                version: row.version,
                minutes,
                ...(intervalPatch as { startTime?: string; endTime?: string; breakMinutes?: number }),
                ...(detail !== undefined ? { summary: note } : {}),
              }),
            );
            versions.set(row.id, result.version);
            updated += 1;
          }
          continue;
        }
        if (row.approval_state === 'needs_changes') {
          const correctionInput = {
            recordType: 'time_entry' as const,
            originalId: row.id,
            requestId: `week-fix-${row.id}-v${row.version}-m${minutes}${interval ? `-i${interval.startTime.replace(':', '')}${interval.endTime.replace(':', '')}b${interval.breakMinutes}` : ''}`,
            reason,
            patch: {
              minutes,
              ...intervalPatch,
              // The detail note is the entry's activity summary (column
              // activity_summary). The correction path accepts the canonical
              // alias only; the reviewer-facing "what changed" is the reason.
              ...(detail !== undefined && note ? { activitySummary: note } : {}),
            },
          };
          const result = withCell(cell, () =>
            principal.role === 'owner_admin'
              ? this.ownerOverrideCorrectionDraft(principal, correctionInput)
              : this.createCorrectionDraft(principal, correctionInput),
          );
          versions.set(result.correctionId, 1);
          corrected += 1;
          continue;
        }
        withCell(cell, () => {
          throw new ConflictError('Only an unlocked never-submitted time draft can change');
        });
      }
      if (input.submitDay && !input.submit) {
        if (input.submitDay < input.weekStart || input.submitDay > weekEnd)
          throw new ValidationError('A daily entry is outside the selected week');
        // Owner decision 2026-11-30: the PM sends the day he logged for someone on his
        // own projects; submitTime checks each entry's project scope and assignment.
        const managerDay = workerId !== principal.userId && principal.role === 'project_manager';
        if (workerId !== principal.userId) {
          if (principal.role !== 'owner_admin' && !managerDay)
            throw new AccessDeniedError('Only the owner can submit another worker’s week');
          this.assertLiveSession(principal);
        }
        const allDayDrafts = this.sqlite
          .prepare(
            `SELECT t.id,t.version,t.project_id,
                    EXISTS(SELECT 1 FROM operational_time_expense_request r WHERE r.time_entry_id=t.id) linked_pair
               FROM time_entry t
              WHERE t.worker_id=? AND t.work_date=? AND t.approval_state='draft'
                AND EXISTS (SELECT 1 FROM project p WHERE p.id=t.project_id AND p.status<>'archived')
                -- Round 2: a draft the supplier coordinator recorded stays his to send.
                AND NOT (t.worker_id=? AND (EXISTS (SELECT 1 FROM supplier_time_entry_recorder rec
                       WHERE rec.time_entry_id=t.id AND rec.recorded_by_user_id<>t.worker_id)
                  OR EXISTS (SELECT 1 FROM record_correction_link link
                       JOIN supplier_user_profile sp ON sp.user_id=link.actor_user_id AND sp.profile='supplier_coordinator'
                       WHERE link.record_type='time_entry' AND link.correction_id=t.id AND link.actor_user_id<>t.worker_id)))
              ORDER BY t.id`,
          )
          .all(workerId, input.submitDay, principal.userId) as Array<{ id: string; version: number; project_id: string; linked_pair: number }>;
        // The PM sends only what his week view shows: the drafts of his own projects.
        const dayDrafts = managerDay
          ? allDayDrafts.filter(
              (row) =>
                principal.projectIds.has(row.project_id) &&
                this.managerRecorded(principal, 'time_entry', row.id),
            )
          : allDayDrafts;
        // Same stale-page rule as the week: every draft of the day must be one
        // the person saw (or one this call just wrote).
        if (dayDrafts.some((row) => versions.get(row.id) !== row.version))
          throw new ConflictError('Week changed. Refresh and review its drafts before submitting');
        // Hours with a linked meal travel with that meal in the weekly submit.
        const sendable = dayDrafts.filter((row) => !Number(row.linked_pair));
        if (sendable.length === 0) throw new ValidationError('Select a week with 1 to 200 draft entries');
        for (const row of sendable) this.submitTime(principal, row.id, row.version);
        return { created, updated, removed, corrected, submitted: sendable.length };
      }
      if (!input.submit) return { created, updated, removed, corrected, submitted: 0 };
      const managerWeek = workerId !== principal.userId && principal.role === 'project_manager';
      const allRemaining = this.sqlite
        .prepare(
          `SELECT t.id,t.version,t.project_id FROM time_entry t
            WHERE t.worker_id=? AND t.work_date BETWEEN ? AND ? AND t.approval_state='draft'
              AND EXISTS (SELECT 1 FROM project p WHERE p.id=t.project_id AND p.status<>'archived')
                -- Round 2: a draft the supplier coordinator recorded stays his to send.
                AND NOT (t.worker_id=? AND (EXISTS (SELECT 1 FROM supplier_time_entry_recorder rec
                       WHERE rec.time_entry_id=t.id AND rec.recorded_by_user_id<>t.worker_id)
                  OR EXISTS (SELECT 1 FROM record_correction_link link
                       JOIN supplier_user_profile sp ON sp.user_id=link.actor_user_id AND sp.profile='supplier_coordinator'
                       WHERE link.record_type='time_entry' AND link.correction_id=t.id AND link.actor_user_id<>t.worker_id)))`,
        )
        .all(workerId, input.weekStart, weekEnd, principal.userId) as Array<{ id: string; version: number; project_id: string }>;
      // Same project filter submitTimeWeek applies for a PM sending someone's week.
      const remaining = managerWeek
        ? allRemaining.filter(
            (row) =>
              principal.projectIds.has(row.project_id) &&
              this.managerRecorded(principal, 'time_entry', row.id),
          )
        : allRemaining;
      // Fresh versions for rows this call changed; every other draft must be
      // one the user saw, so submitTimeWeek detects a stale page.
      const expected = remaining.map((row) => ({
        id: row.id,
        version: versions.get(row.id) ?? -1,
      }));
      if (expected.length === 0) throw new ValidationError('Select a week with 1 to 200 draft entries');
      const result = this.submitTimeWeek(principal, workerId, input.weekStart, expected);
      return { created, updated, removed, corrected, submitted: result.timeSubmitted };
    });
  }

  updateTimeEntry(
    principal: Principal,
    input: Readonly<{
      id: string;
      version: number;
      workDate?: string;
      category?: string;
      activityCode?: string;
      minutes?: number;
      summary?: string;
      site?: string;
      startTime?: string;
      endTime?: string;
      breakMinutes?: number;
    }>,
  ) {
    this.assertActive(principal);
    const scope = this.sqlite
      .prepare('SELECT project_id,worker_id,work_date FROM time_entry WHERE id=?')
      .get(input.id) as { project_id: string; worker_id: string; work_date: string } | undefined;
    if (!scope) throw new ValidationError('Time entry not found');
    this.assertProjectObjectAccess(
      principal,
      scope.project_id,
      input.workDate ?? scope.work_date,
      scope.worker_id,
    );
    // Owner decision 2026-11-30 (office review): a PM changes or deletes on someone's
    // behalf only what he recorded for them, never the person's own draft.
    if (
      principal.role === 'project_manager' &&
      scope.worker_id !== principal.userId &&
      !this.managerRecorded(principal, 'time_entry', input.id)
    )
      throw new AccessDeniedError('Only the person can change their own draft');
    if (principal.role === 'owner_admin') this.assertLiveSession(principal);
    if (
      this.sqlite
        .prepare('SELECT 1 FROM operational_time_expense_request WHERE time_entry_id=? LIMIT 1')
        .get(input.id)
    )
      throw new ConflictError('Linked time and meal drafts must be withdrawn before editing');
    return this.time.updateTimeEntry(principal, input);
  }

  operationalApproveTime(
    principal: Principal,
    id: string,
    decision: 'approved' | 'needs_changes' | 'rejected',
    reason?: string,
  ) {
    this.assertOperationalApprovalRole(principal, decision);
    return this.decideOperationalTime(principal, id, decision, reason);
  }

  /**
   * D6: the operational approval step (approve / send back / reject submitted
   * time and expenses) belongs to the Owner and the project's manager. Finance
   * reviews approved work for billing and pay, never the operational step. The
   * project-level check (PM of this project, can_review) stays in
   * assertOperationalReviewer. Invoice preparation ("Approve & include",
   * approveSourceForInvoice) follows the same rule for Finance.
   */
  private assertOperationalApprovalRole(
    principal: Principal,
    decision: 'approved' | 'needs_changes' | 'rejected',
  ): void {
    this.assertActive(principal);
    if (canDecideOperationalApproval(principal)) return;
    // R5 (plan 10, section 3 "Send back a record to the worker"; 8.4): the back office returns
    // waiting hours or expenses to the worker with a reason. It never approves or rejects.
    if (decision === 'needs_changes' && this.recordsForAsBackOffice(principal)) {
      this.assertLiveSession(principal);
      return;
    }
    throw new AccessDeniedError('Owner or project manager approval required');
  }

  pendingBackOfficeChanges(principal: Principal, record?: { type: 'time_entry' | 'expense'; id: string }) {
    if (principal.role !== 'owner_admin' && !this.recordsForAsBackOffice(principal)) return 0;
    this.assertActive(principal);
    return pendingBackOfficeProposals(this.sqlite, record);
  }

  backOfficeProposalForReview(principal: Principal, type: 'time_entry' | 'expense', id: string) {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin') throw new AccessDeniedError('Owner access required');
    return backOfficeProposalDetails(this.sqlite, type, id);
  }

  private assertProposalReviewer(principal: Principal, type: 'time_entry' | 'expense', id: string) {
    if (principal.role !== 'owner_admin' && isBackOfficeProposal(this.sqlite, type, id))
      throw new AccessDeniedError('Only the owner can decide a back office proposal');
  }

  private decideOperationalTime(
    principal: Principal,
    id: string,
    decision: 'approved' | 'needs_changes' | 'rejected',
    reason?: string,
  ) {
    return this.transaction(() => {
      if (principal.role === 'owner_admin' && decision === 'approved')
        this.assertCombinedApprovalOwner(principal);
      this.assertProposalReviewer(principal, 'time_entry', id);
      this.time.operationalApproveTime(principal, id, decision, reason);
      this.notifyPmApproval(principal, decision, 'time_entry', id);
      if (
        principal.role === 'owner_admin' &&
        decision === 'approved' &&
        !acceptOwnerFinanceApproval(
          this.sqlite,
          principal,
          'time_entry',
          id,
          'operational_approval',
        )
      )
        throw new ConflictError('Approved unlocked time required');
    });
  }

  /** Batch key of the open `withPmApprovalBatch` scope; null outside one. */
  private pmApprovalBatchKey: string | null = null;

  /**
   * Open point 22: project-manager approvals made inside `work` are grouped in one in-app notice
   * per owner ("Approve all", "Save and approve"). Outside a scope each approval gets its own.
   */
  withPmApprovalBatch<T>(work: () => T): T {
    if (this.pmApprovalBatchKey) return work();
    this.pmApprovalBatchKey = newId();
    try {
      return work();
    } finally {
      this.pmApprovalBatchKey = null;
    }
  }

  /** Open point 22: a project manager's approval tells every active owner (in-app only). */
  private notifyPmApproval(
    principal: Principal,
    decision: 'approved' | 'needs_changes' | 'rejected',
    recordType: PmApprovalRecordType,
    id: string,
  ): void {
    if (principal.role !== 'project_manager' || decision !== 'approved') return;
    notifyOwnersOfPmApproval(this.sqlite, {
      approverId: principal.userId,
      batchKey: this.pmApprovalBatchKey ?? newId(),
      recordType,
      recordId: id,
      at: now(),
    });
  }

  private assertCombinedApprovalOwner(principal: Principal): void {
    this.assertActive(principal);
    if (
      principal.role !== 'owner_admin' ||
      !this.sqlite
        .prepare("SELECT 1 FROM user WHERE id=? AND role='owner_admin' AND status='active'")
        .get(principal.userId)
    )
      throw new AccessDeniedError('Owner role required');
    this.assertLiveSession(principal);
  }

  /** Deliberate, auditable repair of old Owner approvals. Reads never call it.
   * Dry run is the default; an authorized caller must explicitly apply it. */
  catchUpOwnerFinanceApprovals(
    principal: Principal,
    options: Readonly<{ projectId?: string; dryRun?: boolean }> = {},
  ) {
    return this.transaction(() => {
      this.assertCombinedApprovalOwner(principal);
      const rows = ownerFinanceCatchupCandidates(this.sqlite, options.projectId);
      const dryRun = options.dryRun !== false;
      if (!dryRun)
        for (const row of rows) {
          const originalOwner = {
            userId: row.approvedBy,
            correlationId: principal.correlationId,
          };
          if (
            !acceptOwnerFinanceApproval(
              this.sqlite,
              originalOwner,
              row.type,
              row.id,
              'catchup',
              principal.userId,
            )
          )
            throw new ConflictError('Owner Finance catchup source changed');
        }
      return { dryRun, rows, count: rows.length };
    });
  }

  financeApproveTime(principal: Principal, id: string, billable: boolean) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    const timestamp = now();
    const result = this.sqlite
      .prepare(
        "UPDATE time_entry SET billability_state=?,finance_approved_by=?,finance_approved_at=?,updated_at=?,version=version+1 WHERE id=? AND approval_state='approved' AND billability_state='pending' AND finance_approved_at IS NULL AND invoice_id IS NULL AND billing_status='unlocked' AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN time_entry correction ON correction.id=rcl.correction_id WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id AND correction.approval_state<>'rejected')",
      )
      .run(billable ? 'billable' : 'non_billable', principal.userId, timestamp, timestamp, id);
    if (result.changes !== 1) throw new ConflictError('Approved unlocked time required');
    this.audit(principal, 'time.finance_review', 'time_entry', id, { billable });
  }

  private assertProjectMembership(principal: Principal, projectId: string, onDate = today()): void {
    if (principal.role === 'owner_admin') return;
    this.assertSupplierCoordinatorOperationalAccess(principal, projectId, onDate);
    const project = this.sqlite
      .prepare("SELECT status FROM project WHERE id=? AND status IN ('active','planned','paused')")
      .get(projectId) as { status: string } | undefined;
    if (!project) throw new AccessDeniedError('Operational project access required');
    const assignment = this.sqlite
      .prepare(
        "SELECT 1 ok FROM project_member WHERE project_id=? AND user_id=? AND status='active' AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?)",
      )
      .get(projectId, principal.userId, onDate, onDate);
    if (!assignment) throw new AccessDeniedError('Active project assignment required');
  }

  /**
   * Project-scoped object access is intentionally stricter than the project
   * id set carried by a Principal.  Principals can outlive an assignment
   * update (for example, a long-lived request or an offline client), so every
   * sensitive object read/write rechecks the current assignment in SQLite.
   * The object date is checked as well so a record outside the assignment
   * interval cannot be used as an IDOR escape hatch.
   */
  private hasEffectiveProjectObjectAccess(
    principal: Principal,
    projectId: string,
    objectDate?: string,
    instant = new Date(),
  ): boolean {
    if (
      principal.role === 'owner_admin' ||
      principal.role === 'finance_admin' ||
      principal.role === 'auditor_read_only'
    )
      return true;
    if (principal.role === 'worker') {
      try {
        const scope = workerOperationalProjectScope(this.sqlite, principal, 'object', instant);
        return Boolean(
          this.sqlite
            .prepare(
              `${scope.withClause},requested_project_object(object_date) AS (VALUES (?))
               SELECT 1 FROM project p WHERE ${scope.predicate} AND p.id=?
                 AND EXISTS (
                   SELECT 1 FROM project_member pm
                   JOIN current_project_days scope_day ON scope_day.timezone=p.timezone
                   WHERE pm.project_id=p.id AND pm.user_id=? AND pm.status='active'
                     AND pm.starts_on<=COALESCE((SELECT object_date FROM requested_project_object),scope_day.local_today)
                     AND (pm.ends_on IS NULL OR pm.ends_on>=COALESCE((SELECT object_date FROM requested_project_object),scope_day.local_today))
                 ) LIMIT 1`,
            )
            .get(
              ...scope.withParameters,
              objectDate ?? null,
              ...scope.predicateParameters,
              projectId,
              principal.userId,
            ),
        );
      } catch (error) {
        if (error instanceof AccessDeniedError) return false;
        throw error;
      }
    }
    const localToday =
      principal.role === 'project_manager'
        ? todayInTimezone(
            (
              this.sqlite.prepare('SELECT timezone FROM project WHERE id=?').get(projectId) as
                | { timezone: string }
                | undefined
            )?.timezone ?? 'UTC',
          )
        : today();
    objectDate ??= localToday;
    if (!principal.projectIds.has(projectId)) return false;
    if (!this.hasSupplierCoordinatorOperationalAccess(principal, projectId, objectDate))
      return false;
    const current = localToday;
    const assignment = this.sqlite
      .prepare(
        "SELECT 1 FROM project_member pm JOIN project p ON p.id=pm.project_id WHERE p.status IN ('active','planned','paused') AND pm.project_id=? AND pm.user_id=? AND pm.status='active' AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?) AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?) LIMIT 1",
      )
      .get(projectId, principal.userId, current, current, objectDate, objectDate);
    return Boolean(assignment);
  }

  /**
   * A coordinator's project_member assignment supports allocation history. Its
   * live operational authority comes from the supplier grant, so revocation
   * cannot be bypassed through ordinary worker time or report methods.
   */
  private hasSupplierCoordinatorOperationalAccess(
    principal: Principal,
    projectId: string,
    operationDate: string,
  ): boolean {
    if (!isSupplierCoordinator(this.sqlite, principal.userId)) return true;
    try {
      this.assertLiveSession(principal);
    } catch {
      return false;
    }
    return Boolean(
      readLiveSupplierCoordinatorGrant(this.sqlite, principal, projectId, operationDate, today()),
    );
  }

  private assertSupplierCoordinatorOperationalAccess(
    principal: Principal,
    projectId: string,
    operationDate: string,
  ): void {
    if (this.hasSupplierCoordinatorOperationalAccess(principal, projectId, operationDate)) return;
    throw new AccessDeniedError('Current supplier project grant required');
  }

  private assertProjectObjectAccess(
    principal: Principal,
    projectId: string,
    objectDate?: string,
    ownerId?: string,
  ): void {
    if (
      principal.role === 'owner_admin' ||
      principal.role === 'finance_admin' ||
      principal.role === 'auditor_read_only'
    )
      return;
    if (
      !this.hasEffectiveProjectObjectAccess(principal, projectId, objectDate) ||
      (principal.role === 'worker' && ownerId !== undefined && ownerId !== principal.userId)
    )
      throw new AccessDeniedError('Project assignment access required');
  }

  private canSeeFinanceFields(principal: Principal): boolean {
    return (
      principal.role === 'owner_admin' ||
      principal.role === 'finance_admin' ||
      principal.role === 'auditor_read_only'
    );
  }

  private supplierTimeProjection<T extends Record<string, unknown>>(
    principal: Principal,
    rows: T[],
  ): T[] {
    if (this.canSeeFinanceFields(principal)) return rows;
    // Commercial review status is never part of an operational response.
    const safeRows = rows.map(({ billability_state: _billability, ...row }) => row as T);
    if (
      !this.sqlite
        .prepare('SELECT 1 FROM supplier_user_profile WHERE user_id=?')
        .get(principal.userId)
    )
      return safeRows;
    const operationalKeys = new Set([
      'id',
      'project_id',
      'worker_id',
      'work_date',
      'category',
      'activity_code',
      'minutes',
      'activity_summary',
      'approval_state',
      'version',
      'project_number',
      'project_name',
      'correction_linked',
      'project_timezone',
      'submitted_at',
      'approved_at',
      'start_time',
      'end_time',
      'break_minutes',
      'site',
      'site_name',
      'worker_name',
      'worker_email',
      'review_reason',
      'active_correction_id',
      'active_correction_state',
      'corrects_approved',
    ]);
    return safeRows.map(
      (row) =>
        Object.fromEntries(Object.entries(row).filter(([key]) => operationalKeys.has(key))) as T,
    );
  }

  createDailyReport(principal: Principal, input: DailyReportInput, workerId = principal.userId) {
    this.assertOwnerSubject(principal, workerId, input.projectId, input.workDate);
    this.assertActive(principal);
    assertDate(input.workDate, 'Work date');
    this.assertProjectMembership(principal, input.projectId, input.workDate);
    if (
      !Number.isInteger(input.downtimeMinutes) ||
      input.downtimeMinutes < 0 ||
      input.downtimeMinutes > 1440
    )
      throw new ValidationError('Downtime must be between 0 and 1440 minutes');
    const id = newId();
    const timestamp = now();
    this.sqlite
      .prepare(
        'INSERT INTO daily_report(id,project_id,worker_id,work_date,site_shift,summary,tasks_completed,problems_found,corrective_actions,client_decisions,downtime_minutes,standby_reason,blockers,open_items,next_day_plan,safety_related,customer_contact,approval_state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(
        id,
        input.projectId,
        workerId,
        input.workDate,
        input.siteShift ?? null,
        assertText(input.summary, 'Summary'),
        assertText(input.tasksCompleted, 'Tasks completed'),
        input.problemsFound ?? null,
        input.correctiveActions ?? null,
        input.clientDecisions ?? null,
        input.downtimeMinutes,
        input.standbyReason ?? null,
        input.blockers ?? null,
        input.openItems ?? null,
        input.nextDayPlan ?? null,
        input.safetyRelated ? 1 : 0,
        input.customerContact ?? null,
        'draft',
        timestamp,
        timestamp,
      );
    this.audit(principal, 'daily_report.create', 'daily_report', id, {
      projectId: input.projectId,
      workDate: input.workDate,
    });
    return { id, version: 1 };
  }

  createTechnicalReport(
    principal: Principal,
    input: TechnicalReportInput,
    workerId = principal.userId,
  ) {
    this.assertOwnerSubject(principal, workerId, input.projectId, input.reportDate);
    this.assertActive(principal);
    assertDate(input.reportDate, 'Report date');
    // Technical reports are historical operational records.  Membership is
    // evaluated against the report's native date, rather than the wall-clock
    // date at which a client happens to submit it.
    this.assertProjectMembership(principal, input.projectId, input.reportDate);
    if (input.reportDateProvenance !== undefined && input.reportDateProvenance !== 'native')
      throw new ValidationError('Technical report date provenance must be native');
    if (input.safetyRelated && (!input.validation || !input.rollbackPlan))
      throw new ValidationError('Safety-related changes require validation and rollback details');
    const id = newId();
    const timestamp = now();
    this.sqlite
      .prepare(
        'INSERT INTO technical_report(id,project_id,author_id,system_name,plant_site,area_line,station_machine,system_type,plc_platform,controller,hmi_scada,network_protocol,software_version,program_reference,change_summary,safety_related,production_impact,validation,validation_result,open_risk,rollback_plan,report_date,report_date_provenance,approval_state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(
        id,
        input.projectId,
        workerId,
        assertText(input.systemName, 'System name', 200),
        input.plantSite ?? null,
        input.areaLine ?? null,
        input.stationMachine ?? null,
        input.systemType ?? null,
        input.plcPlatform ?? null,
        input.controller ?? null,
        input.hmiScada ?? null,
        input.networkProtocol ?? null,
        input.softwareVersion ?? null,
        input.programReference ?? null,
        assertText(input.changeSummary, 'Change summary'),
        input.safetyRelated ? 1 : 0,
        input.productionImpact ?? null,
        input.validation ?? null,
        input.validationResult ?? null,
        input.openRisk ?? null,
        input.rollbackPlan ?? null,
        input.reportDate,
        input.reportDateProvenance ?? 'native',
        'draft',
        timestamp,
        timestamp,
      );
    this.audit(principal, 'technical_report.create', 'technical_report', id, {
      projectId: input.projectId,
      reportDate: input.reportDate,
      safetyRelated: input.safetyRelated,
    });
    return { id, version: 1 };
  }

  private reportSourceType(type: 'daily' | 'technical'): string {
    return `${type}_report`;
  }

  private reportIsLocked(type: 'daily' | 'technical', id: string): boolean {
    return Boolean(
      this.sqlite
        .prepare(
          "SELECT 1 FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id WHERE rs.source_type=? AND rs.source_id=? AND pr.state='final' LIMIT 1",
        )
        .get(this.reportSourceType(type), id),
    );
  }

  private canViewReport(
    principal: Principal,
    projectId: string,
    ownerId: string,
    objectDate = today(),
  ): boolean {
    if (
      principal.role === 'owner_admin' ||
      principal.role === 'finance_admin' ||
      principal.role === 'auditor_read_only'
    )
      return true;
    if (!this.hasEffectiveProjectObjectAccess(principal, projectId, objectDate))
      return this.ownRecordAssignmentCovers(principal, projectId, ownerId, objectDate);
    if (principal.role === 'project_manager') return true;
    return principal.role === 'worker' && principal.userId === ownerId;
  }

  /**
   * T41: whether the project page would open for this person today. Lists that
   * mention a project (My Pay progress, settlements, record details) render a
   * link only when this is true, so a PM who worked on a project he does not
   * manage is not sent to a 403 page.
   */
  canOpenProject(principal: Principal, projectId: string): boolean {
    try {
      this.assertActive(principal);
      return this.hasEffectiveProjectObjectAccess(principal, projectId);
    } catch (error) {
      if (error instanceof AccessDeniedError) return false;
      throw error;
    }
  }

  /**
   * T19/T41 read scope: people keep reading their OWN records for the days
   * their assignment to the project covered, after the assignment ended (an
   * external technician whose assignment closed, a PM who also worked as a
   * member of a project he does not manage). Read only: every write keeps the
   * current-assignment checks. "End assignment" stores status='inactive' with
   * ends_on, so such an ended row still covers the dates up to ends_on (an
   * inactive row without an end date covers nothing). Everything else that
   * closes access still does: an inactive account, a stale session, a
   * closed/archived project (a closing one stays readable: its pay and
   * invoices are pending) or an invalid project timezone, and for a supplier
   * coordinator a live supplier grant.
   */
  private ownRecordAssignmentCovers(
    principal: Principal,
    projectId: string,
    ownerId: string,
    objectDate: string,
  ): boolean {
    if (principal.userId !== ownerId) return false;
    if (principal.role !== 'worker' && principal.role !== 'project_manager') return false;
    try {
      assertLiveSession(this.sqlite, principal, AccessDeniedError);
    } catch {
      return false;
    }
    const row = this.sqlite
      .prepare(
        `SELECT p.timezone FROM project_member pm
           JOIN user u ON u.id=pm.user_id
           JOIN project p ON p.id=pm.project_id
          WHERE pm.project_id=? AND pm.user_id=?
            AND (pm.status='active' OR (pm.status='inactive' AND pm.ends_on IS NOT NULL))
            AND u.status='active' AND u.role=?
            AND p.status IN ('active','planned','paused','closing')
            AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)
          LIMIT 1`,
      )
      .get(projectId, ownerId, principal.role, objectDate, objectDate) as
      | { timezone: string }
      | undefined;
    if (!row || !isValidIanaTimeZone(row.timezone)) return false;
    return this.hasSupplierCoordinatorOperationalAccess(principal, projectId, objectDate);
  }

  private canMutateReport(
    principal: Principal,
    projectId: string,
    ownerId: string,
    objectDate = today(),
  ): boolean {
    if (principal.role === 'auditor_read_only') return false;
    if (principal.role === 'owner_admin' || principal.role === 'finance_admin') return true;
    if (!this.hasEffectiveProjectObjectAccess(principal, projectId, objectDate)) return false;
    if (principal.role === 'project_manager') return true;
    return principal.role === 'worker' && principal.userId === ownerId;
  }

  private reportNotificationRecipients(projectId: string, actorId: string) {
    // N1 (round 3): "report modified/deleted" is an operational notice. Finance
    // has nothing to do with it, so only the owner and the project's managers
    // are told (same rule as D6). Finance still gets the report review requests
    // it can act on (approve / send back).
    const candidates = this.sqlite
      .prepare(
        "SELECT id,role FROM user WHERE status='active' AND role IN ('owner_admin','project_manager')",
      )
      .all() as Array<{ id: string; role: string }>;
    return candidates.filter((candidate) => {
      if (candidate.id === actorId) return false;
      if (candidate.role === 'project_manager')
        return Boolean(
          this.sqlite
            .prepare(
              "SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active'",
            )
            .get(projectId, candidate.id),
        );
      return true;
    });
  }

  private notifyReportChanged(
    principal: Principal,
    type: 'daily' | 'technical',
    reportId: string,
    projectId: string,
    changedFields: readonly string[],
    action: 'report_modified' | 'report_deleted',
    occurredAt: string,
  ): void {
    for (const recipient of this.reportNotificationRecipients(projectId, principal.userId))
      this.sqlite
        .prepare(
          `INSERT INTO notification(id,user_id,kind,subject_id,created_at) VALUES(?,?,?,?,?)
           ON CONFLICT(user_id,kind,subject_id) DO UPDATE SET
             read_at=NULL,created_at=excluded.created_at`,
        )
        .run(newId(), recipient.id, action, reportId, occurredAt);
    this.audit(principal, `report.${action}`, this.reportSourceType(type), reportId, {
      projectId,
      changedFields,
    });
  }

  reportDetail(principal: Principal, id: string) {
    this.assertReadable(principal);
    const daily = this.sqlite
      .prepare(
        `SELECT 'daily' type,d.*,p.project_number,p.name project_name,p.site_name,p.client_id,
                u.name author_name,u.email author_email,
                creator.name created_by_name,creator.email created_by_email,
                reviewer.name reviewed_by_name,reviewer.email reviewed_by_email
         FROM daily_report d JOIN project p ON p.id=d.project_id JOIN user u ON u.id=d.worker_id
         LEFT JOIN user reviewer ON reviewer.id=d.reviewed_by
         LEFT JOIN audit_event created_event ON created_event.id=(
           SELECT ae.id FROM audit_event ae
            WHERE ae.entity_type='daily_report' AND ae.entity_id=d.id
              AND ae.action='daily_report.create'
            ORDER BY ae.occurred_at,ae.id LIMIT 1
         )
         LEFT JOIN user creator ON creator.id=created_event.actor_id
         WHERE d.id=?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    const technical = this.sqlite
      .prepare(
        `SELECT 'technical' type,t.*,t.author_id owner_id,p.project_number,p.name project_name,
                p.site_name,p.client_id,u.name author_name,u.email author_email,
                creator.name created_by_name,creator.email created_by_email,
                reviewer.name reviewed_by_name,reviewer.email reviewed_by_email
         FROM technical_report t JOIN project p ON p.id=t.project_id JOIN user u ON u.id=t.author_id
         LEFT JOIN user reviewer ON reviewer.id=t.reviewed_by
         LEFT JOIN audit_event created_event ON created_event.id=(
           SELECT ae.id FROM audit_event ae
            WHERE ae.entity_type='technical_report' AND ae.entity_id=t.id
              AND ae.action='technical_report.create'
            ORDER BY ae.occurred_at,ae.id LIMIT 1
         )
         LEFT JOIN user creator ON creator.id=created_event.actor_id
         WHERE t.id=?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    const report = daily ?? technical;
    if (!report) throw new ValidationError('Report not found');
    if (technical) {
      const change = decodeTechnicalReportChange(technical.change_summary);
      if (change) {
        technical.problem_symptom = change.problemSymptom;
        technical.diagnosis_root_cause = change.diagnosisRootCause;
        technical.change_performed = change.changePerformed;
      } else {
        technical.change_performed = technical.change_summary;
      }
    }
    const type = String(report.type) === 'technical' ? 'technical' : 'daily';
    const projectId = String(report.project_id);
    const ownerId = String(report.owner_id ?? report.worker_id ?? report.author_id);
    const objectDate = String(
      report.type === 'technical'
        ? (report.report_date ?? String(report.created_at).slice(0, 10))
        : (report.work_date ?? String(report.created_at).slice(0, 10)),
    );
    if (!this.canViewReport(principal, projectId, ownerId, objectDate))
      throw new AccessDeniedError('Report access required');
    const locked = this.reportIsLocked(type, id);
    const hasTechnicalChildren =
      type === 'technical' &&
      Boolean(
        this.sqlite.prepare('SELECT 1 FROM technical_change WHERE technical_report_id=?').get(id),
      );
    const hasApprovalHistory = Boolean(
      this.sqlite
        .prepare('SELECT 1 FROM approval_event WHERE entity_type=? AND entity_id=? LIMIT 1')
        .get(this.reportSourceType(type), id),
    );
    const linkedCorrection = Boolean(
      this.sqlite
        .prepare(
          'SELECT 1 FROM record_correction_link WHERE record_type=? AND correction_id=? LIMIT 1',
        )
        .get(this.reportSourceType(type), id),
    );
    const activeCorrection = Boolean(
      this.sqlite
        .prepare(
          `SELECT 1 FROM record_correction_link l JOIN ${type === 'daily' ? 'daily_report' : 'technical_report'} c
           ON c.id=l.correction_id
          WHERE l.record_type=? AND l.original_id=? AND c.approval_state<>'rejected' LIMIT 1`,
        )
        .get(this.reportSourceType(type), id),
    );
    const canDeleteDraft =
      !locked &&
      !linkedCorrection &&
      String(report.approval_state) === 'draft' &&
      !hasTechnicalChildren &&
      !hasApprovalHistory &&
      (principal.role === 'owner_admin' ||
        (principal.userId === ownerId && principal.role !== 'auditor_read_only'));
    const history = this.sqlite
      .prepare(
        `SELECT ae.action,ae.occurred_at,ae.details_json,u.name actor_name
         FROM audit_event ae LEFT JOIN user u ON u.id=ae.actor_id
         WHERE ae.entity_type=? AND ae.entity_id=? ORDER BY ae.occurred_at DESC,ae.id DESC LIMIT 50`,
      )
      .all(this.reportSourceType(type), id);
    return {
      type,
      report,
      history,
      locked,
      canEdit:
        !locked &&
        !linkedCorrection &&
        ['draft', 'needs_changes'].includes(String(report.approval_state)) &&
        this.canMutateReport(principal, projectId, ownerId, objectDate),
      canCreateCorrection:
        !locked &&
        !activeCorrection &&
        String(report.approval_state) === 'approved' &&
        principal.role !== 'finance_admin' &&
        this.canMutateReport(principal, projectId, ownerId, objectDate),
      canDelete: canDeleteDraft,
    };
  }

  private updateReport(
    principal: Principal,
    type: 'daily' | 'technical',
    input: Record<string, unknown>,
  ) {
    this.assertActive(principal);
    const table = type === 'daily' ? 'daily_report' : 'technical_report';
    const current = this.sqlite
      .prepare(`SELECT * FROM ${table} WHERE id=?`)
      .get(String(input.id)) as Record<string, unknown> | undefined;
    if (!current) throw new ValidationError('Report not found');
    const projectId = String(current.project_id);
    const ownerId = String(current.worker_id ?? current.author_id);
    const currentDate = String(
      type === 'technical'
        ? (current.report_date ?? String(current.created_at).slice(0, 10))
        : (current.work_date ?? String(current.created_at).slice(0, 10)),
    );
    if (!this.canMutateReport(principal, projectId, ownerId, currentDate))
      throw new AccessDeniedError('Report edit access required');
    if (type === 'daily' && principal.role === 'worker') {
      const requestedDate = String(input.workDate ?? currentDate);
      this.assertProjectMembership(principal, projectId, requestedDate);
    }
    if (this.reportIsLocked(type, String(input.id)))
      throw new ConflictError('This report is part of a finalized report and cannot be edited');
    if (
      this.sqlite
        .prepare(
          'SELECT 1 FROM record_correction_link WHERE record_type=? AND correction_id=? LIMIT 1',
        )
        .get(this.reportSourceType(type), String(input.id))
    )
      throw new ConflictError('A linked correction draft cannot be edited');
    const approvalState = String(current.approval_state);
    // Review has started once a report is submitted.  Preserve that reviewed
    // source row as historical truth: edits after submission must use the
    // audited correction-draft lifecycle instead of overwriting the row and
    // resetting its approval metadata in place.  Reports explicitly returned
    // for changes remain editable as the existing review workflow allows.
    if (approvalState !== 'draft' && approvalState !== 'needs_changes')
      throw new ConflictError(
        'Submitted or approved reports require an audited correction draft before editing',
      );
    const version = Number(input.version);
    if (!Number.isInteger(version) || version !== Number(current.version))
      throw new ConflictError('Report changed or cannot be edited');
    const fields =
      type === 'daily'
        ? ([
            ['workDate', 'work_date'],
            ['siteShift', 'site_shift'],
            ['summary', 'summary'],
            ['tasksCompleted', 'tasks_completed'],
            ['problemsFound', 'problems_found'],
            ['correctiveActions', 'corrective_actions'],
            ['clientDecisions', 'client_decisions'],
            ['downtimeMinutes', 'downtime_minutes'],
            ['standbyReason', 'standby_reason'],
            ['blockers', 'blockers'],
            ['openItems', 'open_items'],
            ['nextDayPlan', 'next_day_plan'],
            ['safetyRelated', 'safety_related'],
            ['customerContact', 'customer_contact'],
          ] as const)
        : ([
            ['systemName', 'system_name'],
            ['plantSite', 'plant_site'],
            ['areaLine', 'area_line'],
            ['stationMachine', 'station_machine'],
            ['systemType', 'system_type'],
            ['plcPlatform', 'plc_platform'],
            ['controller', 'controller'],
            ['hmiScada', 'hmi_scada'],
            ['networkProtocol', 'network_protocol'],
            ['softwareVersion', 'software_version'],
            ['programReference', 'program_reference'],
            ['changeSummary', 'change_summary'],
            ['safetyRelated', 'safety_related'],
            ['productionImpact', 'production_impact'],
            ['validation', 'validation'],
            ['validationResult', 'validation_result'],
            ['openRisk', 'open_risk'],
            ['rollbackPlan', 'rollback_plan'],
          ] as const);
    const normalized = (field: string, value: unknown): unknown =>
      field === 'safetyRelated' ? Boolean(value) : value === undefined ? null : value;
    const currentValue = (field: string, column: string): unknown =>
      field === 'safetyRelated' ? Boolean(Number(current[column] ?? 0)) : (current[column] ?? null);
    const changedFields = fields
      .filter(([field, column]) => normalized(field, input[field]) !== currentValue(field, column))
      .map(([field]) => field);
    if (changedFields.length === 0) return { id: String(input.id), version };
    const before = Object.fromEntries(
      fields
        .filter(([field]) => changedFields.includes(field))
        .map(([field, column]) => [field, currentValue(field, column)]),
    );
    const after = Object.fromEntries(
      fields
        .filter(([field]) => changedFields.includes(field))
        .map(([field]) => [field, normalized(field, input[field])]),
    );
    const timestamp = now();
    const nextState = ['submitted', 'approved'].includes(String(current.approval_state))
      ? 'needs_changes'
      : String(current.approval_state);
    const setClause = fields.map(([, column]) => `${column}=?`).join(',');
    const values: Array<string | number | null> = fields.map(([field]) => {
      const value = normalized(field, input[field]);
      if (field === 'safetyRelated') return value ? 1 : 0;
      return typeof value === 'string' || typeof value === 'number' || value === null
        ? value
        : null;
    });
    const result = this.transaction(() => {
      if (
        this.sqlite
          .prepare(
            'SELECT 1 FROM record_correction_link WHERE record_type=? AND correction_id=? LIMIT 1',
          )
          .get(this.reportSourceType(type), String(input.id))
      )
        throw new ConflictError('A linked correction draft cannot be edited');
      const update = this.sqlite
        .prepare(
          `UPDATE ${table} SET ${setClause},approval_state=?,reviewed_by=NULL,reviewed_at=NULL,updated_at=?,version=version+1 WHERE id=? AND version=?
           AND NOT EXISTS(SELECT 1 FROM record_correction_link l WHERE l.record_type=? AND l.correction_id=${table}.id)`,
        )
        .run(
          ...values,
          nextState,
          timestamp,
          String(input.id),
          version,
          this.reportSourceType(type),
        );
      if (update.changes !== 1) throw new ConflictError('Report changed or cannot be edited');
      this.audit(
        principal,
        `report.${type}.update`,
        this.reportSourceType(type),
        String(input.id),
        {
          projectId,
          changedFields,
          before,
          after,
        },
      );
      this.notifyReportChanged(
        principal,
        type,
        String(input.id),
        projectId,
        changedFields,
        'report_modified',
        timestamp,
      );
      return { id: String(input.id), version: version + 1, changedFields };
    });
    return result;
  }

  updateDailyReport(
    principal: Principal,
    input: DailyReportInput & { id: string; version: number },
  ) {
    return this.updateReport(principal, 'daily', input as unknown as Record<string, unknown>);
  }

  updateTechnicalReport(
    principal: Principal,
    input: TechnicalReportUpdateInput & { id: string; version: number },
  ) {
    return this.updateReport(principal, 'technical', input as unknown as Record<string, unknown>);
  }

  deleteReport(principal: Principal, type: 'daily' | 'technical', id: string, version: number) {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin') throw new AccessDeniedError('Owner access required');
    const table = type === 'daily' ? 'daily_report' : 'technical_report';
    const current = this.sqlite.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!current) throw new ValidationError('Report not found');
    if (String(current.approval_state) !== 'draft')
      throw new ConflictError('Only never-submitted draft reports can be deleted');
    const approvalHistory = this.sqlite
      .prepare('SELECT 1 FROM approval_event WHERE entity_type=? AND entity_id=? LIMIT 1')
      .get(this.reportSourceType(type), id);
    if (approvalHistory) throw new ConflictError('Report approval history cannot be deleted');
    if (this.reportIsLocked(type, id))
      throw new ConflictError('Finalized reports cannot be deleted');
    if (
      type === 'technical' &&
      this.sqlite.prepare('SELECT 1 FROM technical_change WHERE technical_report_id=?').get(id)
    )
      throw new ConflictError('Remove linked technical changes before deleting this report');
    const result = this.transaction(() => {
      const deleted = this.sqlite
        .prepare(`DELETE FROM ${table} WHERE id=? AND version=?`)
        .run(id, version);
      if (deleted.changes !== 1) throw new ConflictError('Report changed or cannot be deleted');
      this.audit(principal, `report.${type}.delete`, this.reportSourceType(type), id, {
        projectId: String(current.project_id),
        before: current,
      });
      this.notifyReportChanged(
        principal,
        type,
        id,
        String(current.project_id),
        ['record'],
        'report_deleted',
        now(),
      );
      return { id };
    });
    return result;
  }

  transitionClient(
    principal: Principal,
    inputOrId: LifecycleTransitionInput | string,
    requestedStatus?: LifecycleEntityState | 'restore',
    expectedVersion?: number,
    legacyReason?: string,
  ) {
    this.assertActive(principal);
    if (!canManageClients(principal)) throw new AccessDeniedError('Client administration required');
    const input: LifecycleTransitionInput =
      typeof inputOrId === 'string'
        ? {
            clientId: inputOrId,
            status: requestedStatus ?? 'active',
            version: expectedVersion,
            reason: legacyReason,
          }
        : inputOrId;
    const clientId = input.clientId ?? input.id;
    if (!clientId) throw new ValidationError('Client id is required');
    const reason = (input.reason ?? '').trim();
    if (reason.length > 2000) throw new ValidationError('Transition reason is too long');
    return this.transaction(() => {
      const current = this.sqlite
        .prepare('SELECT status,version FROM client WHERE id=?')
        .get(clientId) as { status: LifecycleEntityState; version: number } | undefined;
      if (!current) throw new ValidationError('Client not found');
      if (input.version !== undefined && input.version !== current.version)
        throw new ConflictError('Client changed before lifecycle transition');
      const target = this.lifecycleTarget('client', clientId, current.status, input.status);
      this.assertLifecycleTransition('client', current.status, target);
      if (target === 'closed') {
        const child = this.sqlite
          .prepare(
            "SELECT 1 FROM project WHERE client_id=? AND status NOT IN ('closed','archived') LIMIT 1",
          )
          .get(clientId);
        if (child) throw new ConflictError('Client has projects that are not closed');
      }
      const changed = this.sqlite
        .prepare(
          'UPDATE client SET status=?,updated_at=?,version=version+1 WHERE id=? AND status=? AND version=?',
        )
        .run(target, now(), clientId, current.status, current.version);
      if (changed.changes !== 1)
        throw new ConflictError('Client changed before lifecycle transition');
      this.appendLifecycleEvent(
        principal,
        'client',
        clientId,
        current.status,
        target,
        current.version,
        reason,
      );
      this.audit(principal, 'lifecycle.transition', 'client', clientId, {
        fromState: current.status,
        toState: target,
        reason,
      });
      return { id: clientId, status: target, version: current.version + 1 };
    });
  }

  transitionProject(
    principal: Principal,
    inputOrId: LifecycleTransitionInput | string,
    requestedStatus?: LifecycleEntityState | 'restore',
    expectedVersion?: number,
    legacyReason?: string,
  ) {
    this.assertActive(principal);
    if (!canManageClients(principal))
      throw new AccessDeniedError('Project administration required');
    const input: LifecycleTransitionInput =
      typeof inputOrId === 'string'
        ? {
            projectId: inputOrId,
            status: requestedStatus ?? 'active',
            version: expectedVersion,
            reason: legacyReason,
          }
        : inputOrId;
    const projectId = input.projectId ?? input.id;
    if (!projectId) throw new ValidationError('Project id is required');
    const reason = (input.reason ?? '').trim();
    if (reason.length > 2000) throw new ValidationError('Transition reason is too long');
    return this.transaction(() => {
      const current = this.sqlite
        .prepare('SELECT client_id,status,version,actual_end_date FROM project WHERE id=?')
        .get(projectId) as
        | {
            client_id: string;
            status: LifecycleEntityState;
            version: number;
            actual_end_date: string | null;
          }
        | undefined;
      if (!current) throw new ValidationError('Project not found');
      if (input.version !== undefined && input.version !== current.version)
        throw new ConflictError('Project changed before lifecycle transition');
      const target = this.lifecycleTarget('project', projectId, current.status, input.status);
      this.assertLifecycleTransition('project', current.status, target);
      const reactivating =
        target === 'active' && (current.status === 'closing' || current.status === 'closed');
      if (reactivating && principal.role !== 'owner_admin')
        throw new AccessDeniedError('Only the owner can reactivate a closing or closed project');
      const today = now().slice(0, 10);
      let closeDate: string | null = null;
      if (input.closeDate !== undefined && input.closeDate !== '') {
        if (target !== 'closed')
          throw new ValidationError('A close date can only be set when closing the project');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.closeDate) || Number.isNaN(Date.parse(input.closeDate)))
          throw new ValidationError('Close date must be a valid date');
        if (input.closeDate > today) throw new ValidationError('Close date cannot be in the future');
        closeDate = input.closeDate;
      }
      if (target !== 'archived') {
        const client = this.sqlite
          .prepare('SELECT status FROM client WHERE id=?')
          .get(current.client_id) as { status: string } | undefined;
        if (!client || client.status === 'archived')
          throw new ConflictError('Archived client cannot receive an active project');
      }
      const changed = this.sqlite
        .prepare(
          "UPDATE project SET status=?,actual_end_date=CASE WHEN ?='closed' THEN COALESCE(?,actual_end_date,?) WHEN ?=1 THEN NULL ELSE actual_end_date END,updated_at=?,version=version+1 WHERE id=? AND status=? AND version=?",
        )
        .run(
          target,
          target,
          closeDate,
          today,
          reactivating ? 1 : 0,
          now(),
          projectId,
          current.status,
          current.version,
        );
      if (changed.changes !== 1)
        throw new ConflictError('Project changed before lifecycle transition');
      // Reactivation (owner decision 2026-11-16) is a native lifecycle transition since
      // migration 0079 and has its own reviewed audit action.
      this.appendLifecycleEvent(
        principal,
        'project',
        projectId,
        current.status,
        target,
        current.version,
        reason,
      );
      this.audit(
        principal,
        reactivating ? 'project.reactivate' : 'lifecycle.transition',
        'project',
        projectId,
        {
          fromState: current.status,
          toState: target,
          reason,
          ...(closeDate ? { closeDate } : {}),
          ...(reactivating
            ? { reactivated: true, previousActualEndDate: current.actual_end_date }
            : {}),
        },
      );
      return { id: projectId, status: target, version: current.version + 1 };
    });
  }

  deleteDraft(
    principal: Principal,
    inputOrType: DraftDeleteInput | DraftRecordType,
    recordId?: string,
    version?: number,
  ) {
    this.assertActive(principal);
    const input: DraftDeleteInput =
      typeof inputOrType === 'string'
        ? { recordType: inputOrType, recordId: recordId ?? '', version: version ?? -1 }
        : inputOrType;
    const tableByType: Record<DraftRecordType, string> = {
      time_entry: 'time_entry',
      expense: 'expense',
      daily_report: 'daily_report',
      technical_report: 'technical_report',
    };
    const table = tableByType[input.recordType];
    if (!table || !input.recordId || !Number.isInteger(input.version))
      throw new ValidationError('Draft delete payload is invalid');
    return this.transaction(() => {
      const row = this.sqlite.prepare(`SELECT * FROM ${table} WHERE id=?`).get(input.recordId) as
        | Record<string, unknown>
        | undefined;
      if (!row) throw new ValidationError('Record not found');
      const ownerId = String(row.worker_id ?? row.author_id ?? '');
      const projectId = String(row.project_id ?? '');
      const objectDate = String(
        row.work_date ?? row.spent_on ?? row.report_date ?? String(row.created_at).slice(0, 10),
      );
      this.assertProjectObjectAccess(principal, projectId, objectDate, ownerId);
      if (
        principal.role !== 'owner_admin' &&
        (principal.userId !== ownerId || principal.role === 'auditor_read_only')
      )
        throw new AccessDeniedError('Record creator access required');
      if (String(row.approval_state) !== 'draft')
        throw new ConflictError('Only never-submitted drafts can be deleted');
      if (
        input.recordType === 'expense' &&
        this.sqlite
          .prepare('SELECT 1 FROM crew_expense_recorder WHERE expense_id=? LIMIT 1')
          .get(input.recordId)
      )
        throw new ConflictError('Crew expense drafts must be withdrawn with a reason');
      if (
        input.recordType === 'expense' &&
        this.sqlite
          .prepare(
            'SELECT 1 FROM crew_shared_expense_allocation_group WHERE expense_id=? AND completed=1',
          )
          .get(input.recordId)
      )
        throw new ConflictError(
          'This receipt is allocated across crew shifts and cannot be deleted. Create a documented correction instead.',
        );
      if (
        input.recordType === 'time_entry' &&
        this.sqlite
          .prepare('SELECT 1 FROM crew_shared_expense_allocation WHERE time_entry_id=? LIMIT 1')
          .get(input.recordId)
      )
        throw new ConflictError(
          'This crew time is linked to an allocated receipt and cannot be deleted',
        );
      if (input.recordType === 'time_entry') {
        const linked = [
          'expense',
          'report_time_link',
          'operational_time_expense_request',
          'crew_time_entry_recorder',
          'supplier_time_entry_recorder',
        ].some((linkedTable) =>
          this.sqlite
            .prepare(`SELECT 1 FROM ${linkedTable} WHERE time_entry_id=? LIMIT 1`)
            .get(input.recordId),
        );
        if (linked)
          throw new ConflictError(
            'This time entry is linked to another record and cannot be deleted',
          );
      }
      if (
        input.recordType === 'expense' &&
        this.sqlite
          .prepare('SELECT 1 FROM operational_time_expense_request WHERE expense_id=? LIMIT 1')
          .get(input.recordId)
      )
        throw new ConflictError('Linked time and meal drafts must be withdrawn together');
      if (row.invoice_id || row.billing_lock_id || row.billing_status === 'locked')
        throw new ConflictError('Financially linked records cannot be deleted');
      const correctionLink = this.sqlite
        .prepare(
          'SELECT 1 FROM record_correction_link WHERE record_type=? AND correction_id=? LIMIT 1',
        )
        .get(input.recordType, input.recordId);
      if (correctionLink)
        throw new ConflictError('Correction drafts are immutable and cannot be deleted');
      if (input.recordType === 'technical_report') {
        const child = this.sqlite
          .prepare('SELECT 1 FROM technical_change WHERE technical_report_id=? LIMIT 1')
          .get(input.recordId);
        if (child) throw new ConflictError('Technical reports with changes cannot be deleted');
      }
      const approvalHistory = this.sqlite
        .prepare('SELECT 1 FROM approval_event WHERE entity_type=? AND entity_id=? LIMIT 1')
        .get(input.recordType, input.recordId);
      if (approvalHistory) throw new ConflictError('Record approval history cannot be deleted');
      const deleted = this.sqlite
        .prepare(`DELETE FROM ${table} WHERE id=? AND version=? AND approval_state='draft'`)
        .run(input.recordId, input.version);
      if (deleted.changes !== 1) throw new ConflictError('Record changed before deletion');
      this.audit(principal, 'record.delete_draft', input.recordType, input.recordId, {
        projectId,
        version: input.version,
      });
      return { id: input.recordId, recordType: input.recordType };
    });
  }

  /** Keep immutable crew recorder/request provenance while withdrawing an unreviewed draft. */
  withdrawCrewExpenseDraft(
    principal: Principal,
    input: Readonly<{ expenseId: string; version: number; reason: string }>,
  ): { id: string; version: number; alreadyWithdrawn: boolean } {
    this.assertActive(principal);
    this.assertLiveSession(principal);
    const reason = String(input.reason ?? '').trim();
    if (
      !input.expenseId ||
      !Number.isInteger(input.version) ||
      input.version < 1 ||
      reason.length > 2000
    )
      throw new ValidationError('Crew expense withdrawal is invalid');
    return this.transaction(() => {
      const row = this.sqlite
        .prepare(
          `SELECT e.id,e.project_id projectId,e.worker_id workerId,e.spent_on spentOn,
                  e.approval_state approvalState,e.version,e.submitted_at submittedAt,
                  e.approved_at approvedAt,e.finance_approved_by financeApprovedBy,
                  e.finance_approved_at financeApprovedAt,
                  e.reimbursement_state reimbursementState,
                  e.reimbursed_at reimbursedAt,e.reimbursement_reference reimbursementReference,
                  e.receipt_document_id receiptId,
                  e.invoice_id invoiceId,e.billing_state billingState,
                  e.billing_lock_id billingLockId,
                  rec.grant_id grantId,rec.recorded_by_user_id recordedBy
             FROM expense e JOIN crew_expense_recorder rec ON rec.expense_id=e.id
            WHERE e.id=?`,
        )
        .get(input.expenseId) as
        | {
            id: string;
            projectId: string;
            workerId: string;
            spentOn: string;
            approvalState: string;
            version: number;
            submittedAt: string | null;
            approvedAt: string | null;
            financeApprovedBy: string | null;
            financeApprovedAt: string | null;
            reimbursementState: string | null;
            reimbursedAt: string | null;
            reimbursementReference: string | null;
            receiptId: string | null;
            invoiceId: string | null;
            billingState: string | null;
            billingLockId: string | null;
            grantId: string;
            recordedBy: string;
          }
        | undefined;
      if (!row) throw new ConflictError('Crew expense draft changed before withdrawal');
      if (principal.role === 'owner_admin' || principal.userId === row.workerId) {
        this.assertProjectObjectAccess(principal, row.projectId, row.spentOn, row.workerId);
      } else if (principal.role === 'worker' && principal.userId === row.recordedBy) {
        this.assertRecordedCrewExpenseAccess(
          principal,
          row.id,
          row.projectId,
          row.workerId,
          row.spentOn,
        );
      } else {
        throw new AccessDeniedError('Crew expense withdrawal access required');
      }
      if (row.approvalState === 'void')
        return { id: row.id, version: row.version, alreadyWithdrawn: true };
      if (
        row.approvalState !== 'draft' ||
        row.version !== input.version ||
        row.submittedAt ||
        row.approvedAt ||
        row.financeApprovedBy ||
        row.financeApprovedAt ||
        (row.reimbursementState !== null && row.reimbursementState !== 'pending') ||
        row.reimbursedAt ||
        row.reimbursementReference ||
        row.invoiceId ||
        row.billingLockId ||
        row.billingState !== 'unlocked' ||
        !this.sqlite
          .prepare('SELECT 1 FROM crew_expense_request WHERE expense_id=? LIMIT 1')
          .get(row.id) ||
        this.sqlite
          .prepare('SELECT 1 FROM approval_event WHERE entity_type=? AND entity_id=? LIMIT 1')
          .get('expense', row.id) ||
        this.sqlite
          .prepare('SELECT 1 FROM operational_time_expense_request WHERE expense_id=? LIMIT 1')
          .get(row.id) ||
        this.sqlite
          .prepare('SELECT 1 FROM crew_shared_expense_allocation_group WHERE expense_id=? LIMIT 1')
          .get(row.id) ||
        this.sqlite
          .prepare('SELECT 1 FROM expense_classification_series WHERE expense_id=? LIMIT 1')
          .get(row.id) ||
        this.sqlite
          .prepare('SELECT 1 FROM reimbursement_principal_series WHERE expense_id=? LIMIT 1')
          .get(row.id) ||
        this.sqlite
          .prepare(
            "SELECT 1 FROM direct_cost_series WHERE source_kind='expense' AND source_id=? LIMIT 1",
          )
          .get(row.id) ||
        this.sqlite
          .prepare(
            `SELECT 1 FROM record_correction_link
              WHERE record_type='expense' AND (original_id=? OR correction_id=?) LIMIT 1`,
          )
          .get(row.id, row.id)
      )
        throw new ConflictError('Crew expense draft changed before withdrawal');
      const timestamp = now();
      const changed = this.sqlite
        .prepare(
          "UPDATE expense SET approval_state='void',updated_at=?,version=version+1 WHERE id=? AND approval_state='draft' AND version=?",
        )
        .run(timestamp, row.id, input.version);
      if (changed.changes !== 1)
        throw new ConflictError('Crew expense draft changed before withdrawal');
      this.sqlite
        .prepare(
          `INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at)
           VALUES(?,?,?,?,?,?,?,?)`,
        )
        .run(
          newId(),
          'expense',
          row.id,
          'draft',
          'void',
          principal.userId,
          `Withdrawn crew expense draft: ${reason}`,
          timestamp,
        );
      this.audit(principal, 'expense.void', 'expense', row.id, {
        reason,
        projectId: row.projectId,
        workerId: row.workerId,
        recordedBy: row.recordedBy,
        crewGrantId: row.grantId,
        receiptDocumentId: row.receiptId,
      });
      return { id: row.id, version: input.version + 1, alreadyWithdrawn: false };
    });
  }

  createCorrectionDraft(principal: Principal, input: CorrectionDraftInput) {
    if (principal.role === 'owner_admin')
      throw new AccessDeniedError('Owners must use the audited override correction path');
    if (principal.role === 'auditor_read_only')
      throw new AccessDeniedError('Operational correction access required');
    if (principal.role === 'finance_admin') {
      // Admin/Finance may correct worker time and expenses (reason + audit + approval);
      // reports stay with the people who wrote and review them.
      if (input.recordType !== 'time_entry' && input.recordType !== 'expense')
        throw new AccessDeniedError('Operational correction access required');
      this.assertActive(principal);
      this.assertLiveSession(principal);
    }
    return this.createCorrectionDraftInternal(principal, input, false);
  }

  ownerOverrideCorrectionDraft(principal: Principal, input: CorrectionDraftInput) {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin')
      throw new AccessDeniedError('Owner administration required');
    this.assertLiveSession(principal);
    return this.createCorrectionDraftInternal(principal, input, true);
  }

  /** Authorize and validate before private receipt storage; the final write rechecks everything. */
  preflightExpenseCorrectionDraft(
    principal: Principal,
    input: CorrectionDraftInput,
    ownerOverride = false,
  ) {
    if (input.recordType !== 'expense' || !input.receiptUpload)
      throw new ValidationError('Correction payload is invalid');
    this.assertActive(principal);
    if (ownerOverride) {
      if (principal.role !== 'owner_admin')
        throw new AccessDeniedError('Owner administration required');
      this.assertLiveSession(principal);
    } else if (principal.role === 'owner_admin') {
      throw new AccessDeniedError('Owners must use the audited override correction path');
    } else if (principal.role === 'finance_admin') {
      this.assertLiveSession(principal);
    } else if (!['worker', 'project_manager'].includes(principal.role)) {
      throw new AccessDeniedError('Operational correction access required');
    }
    return this.createCorrectionDraftInternal(principal, input, ownerOverride, true);
  }

  /** Withdraw an unsubmitted linked draft without deleting its audited provenance. */
  withdrawCorrectionDraft(
    principal: Principal,
    input: Readonly<{
      recordType: DraftRecordType;
      correctionId: string;
      version: number;
      reason: string;
    }>,
  ) {
    this.assertActive(principal);
    if (principal.role === 'owner_admin') this.assertLiveSession(principal);
    const tables: Record<DraftRecordType, string> = {
      time_entry: 'time_entry',
      expense: 'expense',
      daily_report: 'daily_report',
      technical_report: 'technical_report',
    };
    const table = tables[input.recordType];
    if (!table || !input.correctionId || !Number.isSafeInteger(input.version))
      throw new ValidationError('Correction withdrawal is invalid');
    const reason = String(input.reason ?? '').trim();
    if (reason.length > 2000) throw new ValidationError('The note must be 2000 characters or fewer');
    return this.transaction(() => {
      const link = this.sqlite
        .prepare(
          `SELECT actor_user_id,original_id FROM record_correction_link
          WHERE record_type=? AND correction_id=? LIMIT 1`,
        )
        .get(input.recordType, input.correctionId) as
        | { actor_user_id: string; original_id: string }
        | undefined;
      const row = this.sqlite
        .prepare(`SELECT * FROM ${table} WHERE id=?`)
        .get(input.correctionId) as Record<string, unknown> | undefined;
      if (
        !link ||
        !row ||
        (link.actor_user_id !== principal.userId && principal.role !== 'owner_admin')
      )
        throw new AccessDeniedError('Correction withdrawal access required');
      const projectId = String(row.project_id);
      const ownerId = String(row.worker_id ?? row.author_id ?? '');
      const objectDate = String(row.work_date ?? row.spent_on ?? row.report_date ?? '');
      this.assertProjectObjectAccess(principal, projectId, objectDate);
      if (principal.role === 'project_manager' && input.recordType === 'expense')
        this.assertOperationalReviewer(principal, projectId);
      if (principal.role === 'worker' && ownerId !== principal.userId) {
        if (input.recordType !== 'expense')
          throw new AccessDeniedError(
            'Delegated correction withdrawal requires crew authorization',
          );
        this.assertRecordedCrewExpenseAccess(
          principal,
          input.correctionId,
          projectId,
          ownerId,
          objectDate,
        );
      }
      if (row.approval_state !== 'draft' || Number(row.version) !== input.version)
        throw new ConflictError('Correction draft changed before withdrawal');
      if (
        row.invoice_id ||
        row.billing_lock_id ||
        row.locked_at ||
        row.billing_status === 'locked' ||
        row.billing_state === 'locked' ||
        this.sqlite
          .prepare(
            'SELECT 1 FROM approval_event WHERE entity_type IN (?,?) AND entity_id=? LIMIT 1',
          )
          .get(
            input.recordType,
            input.recordType === 'time_entry' ? 'time' : input.recordType,
            input.correctionId,
          )
      )
        throw new ConflictError(
          principal.role === 'project_manager' && input.recordType === 'expense'
            ? 'Correction draft changed before withdrawal'
            : 'Only an unreviewed correction draft can be withdrawn',
        );
      if (
        input.recordType === 'time_entry' &&
        this.sqlite
          .prepare(
            `SELECT 1 WHERE EXISTS(SELECT 1 FROM expense WHERE time_entry_id=?)
           OR EXISTS(SELECT 1 FROM report_time_link WHERE time_entry_id=?)
           OR EXISTS(SELECT 1 FROM operational_time_expense_request WHERE time_entry_id=?)
           OR EXISTS(SELECT 1 FROM crew_shared_expense_allocation WHERE time_entry_id=?)`,
          )
          .get(input.correctionId, input.correctionId, input.correctionId, input.correctionId)
      )
        throw new ConflictError('Correction draft has dependent records');
      const timestamp = now();
      const changed = this.sqlite
        .prepare(
          `UPDATE ${table} SET approval_state='rejected',updated_at=?,version=version+1
          WHERE id=? AND approval_state='draft' AND version=?`,
        )
        .run(timestamp, input.correctionId, input.version);
      if (changed.changes !== 1)
        throw new ConflictError('Correction draft changed before withdrawal');
      this.sqlite
        .prepare(
          'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(
          newId(),
          input.recordType === 'time_entry' ? 'time' : input.recordType,
          input.correctionId,
          'draft',
          'rejected',
          principal.userId,
          `Withdrawn correction draft: ${reason}`,
          timestamp,
        );
      this.audit(principal, 'correction.withdraw', input.recordType, input.correctionId, {
        projectId,
        originalId: link.original_id,
        reason,
        ownerOverride: principal.role === 'owner_admin' && link.actor_user_id !== principal.userId,
      });
      return { id: input.correctionId, originalId: link.original_id };
    });
  }

  private createCorrectionDraftInternal(
    principal: Principal,
    input: CorrectionDraftInput,
    ownerOverride: boolean,
    validateOnly = false,
  ) {
    this.assertActive(principal);
    const tables: Record<DraftRecordType, string> = {
      time_entry: 'time_entry',
      expense: 'expense',
      daily_report: 'daily_report',
      technical_report: 'technical_report',
    };
    const table = tables[input.recordType];
    if (!table || !input.originalId || !input.requestId)
      throw new ValidationError('Correction payload is invalid');
    const reason = String(input.reason ?? '').trim();
    if (reason.length > 2000) throw new ValidationError('The note must be 2000 characters or fewer');
    if (
      principal.role === 'project_manager' &&
      input.recordType === 'expense' &&
      input.receiptUpload
    )
      throw new AccessDeniedError('Private expense fields require worker or owner access');
    if (
      input.receiptUpload &&
      (input.recordType !== 'expense' || !/^[a-f0-9]{64}$/.test(input.receiptUpload.sha256))
    )
      throw new ValidationError('Invalid receipt hash');
    if (
      input.receiptUpload &&
      (Object.prototype.hasOwnProperty.call(input.patch ?? {}, 'receipt_document_id') ||
        Object.prototype.hasOwnProperty.call(input.patch ?? {}, 'receiptDocumentId'))
    )
      throw new ValidationError('Correction field is not allowed');
    const payload = JSON.stringify({
      recordType: input.recordType,
      originalId: input.originalId,
      patch: input.patch ?? {},
      reason,
      actorUserId: principal.userId,
      ownerOverride,
      ...(input.receiptUpload ? { receiptContentSha256: input.receiptUpload.sha256 } : {}),
    });
    const payloadHash = createHash('sha256').update(payload).digest('hex');
    return this.transaction(() => {
      const original = this.sqlite
        .prepare(`SELECT * FROM ${table} WHERE id=?`)
        .get(input.originalId) as Record<string, unknown> | undefined;
      if (!original) throw new ValidationError('Original record not found');
      const identity = this.deploymentIdentity();
      const parentLink = this.sqlite
        .prepare(
          `SELECT original_id FROM record_correction_link
            WHERE tenant_id=? AND record_type=? AND correction_id=?`,
        )
        .get(identity.tenantId, input.recordType, input.originalId) as
        | { original_id: string }
        | undefined;
      const canonicalOriginalId = parentLink?.original_id ?? input.originalId;
      const projectId = String(original.project_id ?? '');
      const ownerId = String(original.worker_id ?? original.author_id ?? '');
      const objectDate = String(
        original.work_date ??
          original.spent_on ??
          original.report_date ??
          String(original.created_at).slice(0, 10),
      );
      const delegatedCrewExpense =
        input.recordType === 'expense' &&
        principal.role === 'worker' &&
        ownerId !== principal.userId;
      if (delegatedCrewExpense)
        this.assertRecordedCrewExpenseAccess(
          principal,
          input.originalId,
          projectId,
          ownerId,
          objectDate,
        );
      else this.assertProjectObjectAccess(principal, projectId, objectDate, ownerId);
      if (principal.role === 'project_manager' && input.recordType === 'expense')
        this.assertOperationalReviewer(principal, projectId);
      if (
        principal.role !== 'owner_admin' &&
        principal.role !== 'finance_admin' &&
        principal.userId !== ownerId &&
        !(principal.role === 'project_manager' && principal.projectIds.has(projectId)) &&
        !delegatedCrewExpense
      )
        throw new AccessDeniedError('Correction access required');
      const attempts = this.sqlite
        .prepare(
          `SELECT rcl.correction_id,rcl.request_id,rcl.request_payload_sha256,
                  correction.approval_state
             FROM record_correction_link rcl
             JOIN ${table} correction ON correction.id=rcl.correction_id
            WHERE rcl.tenant_id=? AND rcl.record_type=? AND rcl.original_id=?`,
        )
        .all(identity.tenantId, input.recordType, canonicalOriginalId) as Array<{
        correction_id: string;
        request_id: string;
        request_payload_sha256: string;
        approval_state: string;
      }>;
      const logicalAttempts = attempts
        .map((attempt) => {
          if (attempt.request_id === input.requestId) return { ...attempt, retry: 0 };
          const prefix = `${input.requestId}:retry:`;
          if (!attempt.request_id.startsWith(prefix)) return undefined;
          const retry = Number(attempt.request_id.slice(prefix.length));
          return Number.isSafeInteger(retry) && retry > 0 ? { ...attempt, retry } : undefined;
        })
        .filter((attempt): attempt is NonNullable<typeof attempt> => attempt !== undefined)
        .sort((left, right) => right.retry - left.retry);
      const prior = logicalAttempts[0];
      if (prior && prior.approval_state !== 'rejected') {
        if (prior.request_payload_sha256 !== payloadHash)
          throw new ConflictError('Correction request payload conflicts with prior replay');
        return { id: prior.correction_id, correctionId: prior.correction_id, replayed: true };
      }
      const activeCorrections = attempts.filter((attempt) => attempt.approval_state !== 'rejected');
      const retryingReturnedCorrection =
        parentLink !== undefined && String(original.approval_state) === 'needs_changes';
      if (
        activeCorrections.some(
          (attempt) => !retryingReturnedCorrection || attempt.correction_id !== input.originalId,
        )
      )
        throw new ConflictError('A correction draft already exists for this original record');
      const correctionEligible =
        String(original.approval_state) === 'approved' ||
        (['time_entry', 'expense'].includes(input.recordType) &&
          String(original.approval_state) === 'needs_changes');
      if (!correctionEligible)
        throw new ConflictError(
          input.recordType === 'time_entry'
            ? 'Only approved or reviewer-returned time can create a correction draft'
            : input.recordType === 'expense'
              ? 'Only approved or reviewer-returned expenses can create a correction draft'
              : 'Only approved records can create a correction draft',
        );
      if (
        original.invoice_id ||
        original.billing_lock_id ||
        original.billing_status === 'locked' ||
        original.billing_state === 'locked' ||
        original.locked_at
      )
        throw new ConflictError(
          principal.role === 'project_manager' && input.recordType === 'expense'
            ? 'Expense is no longer eligible for an operational correction'
            : 'Financially finalized records require a finance correction',
        );
      // Hours marked "invoiced outside the system" would return to billing through an
      // approved (billable) correction: the Owner must make them billable again first.
      if (
        input.recordType === 'time_entry' &&
        (isExternallyInvoiced(this.sqlite, input.originalId) ||
          isExternallyInvoiced(this.sqlite, canonicalOriginalId))
      )
        throw new ConflictError(
          'These hours are marked as invoiced outside the system. Make them billable again first.',
        );
      if (
        input.recordType === 'time_entry' &&
        this.sqlite
          .prepare(
            "SELECT 1 FROM compensation_settlement WHERE worker_id=? AND project_id=? AND period_start<=? AND period_end>=? AND state IN ('settled','paid') LIMIT 1",
          )
          .get(ownerId, projectId, objectDate, objectDate)
      )
        throw new ConflictError('Settled compensation time requires an explicit adjustment');
      if (
        input.recordType === 'expense' &&
        (String(original.reimbursement_state ?? '') === 'reimbursed' ||
          (original.reimbursed_at !== null && original.reimbursed_at !== undefined))
      )
        throw new ConflictError(
          principal.role === 'project_manager'
            ? 'Expense is no longer eligible for an operational correction'
            : 'Reimbursed expense requires an explicit adjustment',
        );
      if (
        input.recordType === 'expense' &&
        this.sqlite
          .prepare(
            'SELECT 1 FROM crew_shared_expense_allocation_group WHERE expense_id=? AND completed=1',
          )
          .get(input.originalId)
      )
        throw new ConflictError(
          principal.role === 'project_manager'
            ? 'Expense is no longer eligible for an operational correction'
            : 'This receipt is allocated across crew shifts and cannot be edited. Create a documented correction instead.',
        );
      if (
        (input.recordType === 'daily_report' || input.recordType === 'technical_report') &&
        this.reportIsLocked(
          input.recordType === 'daily_report' ? 'daily' : 'technical',
          input.originalId,
        )
      )
        throw new ConflictError('Finalized reports require a versioned report correction');

      const correctionId = newId();
      const timestamp = now();
      const columns = (
        this.sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
      ).map((column) => column.name);
      const patch: Record<string, unknown> = {
        ...(input.patch ?? {}),
        ...(input.receiptUpload?.documentId
          ? { receipt_document_id: input.receiptUpload.documentId }
          : {}),
      };
      const aliases: Record<string, string> = {
        workDate: 'work_date',
        spentOn: 'spent_on',
        occurredTimeLocal: 'occurred_time_local',
        timeEntryId: 'time_entry_id',
        activityCode: 'activity_code',
        amountMinor: 'amount_minor',
        paymentMethod: 'payment_method',
        receiptDocumentId: 'receipt_document_id',
        activitySummary: 'activity_summary',
        startTime: 'start_time',
        endTime: 'end_time',
        breakMinutes: 'break_minutes',
        safetyRelated: 'safety_related',
        systemName: 'system_name',
        changeSummary: 'change_summary',
        siteShift: 'site_shift',
        tasksCompleted: 'tasks_completed',
        problemsFound: 'problems_found',
        correctiveActions: 'corrective_actions',
        clientDecisions: 'client_decisions',
        downtimeMinutes: 'downtime_minutes',
        standbyReason: 'standby_reason',
        openItems: 'open_items',
        nextDayPlan: 'next_day_plan',
        customerContact: 'customer_contact',
        reportDate: 'report_date',
        plantSite: 'plant_site',
        areaLine: 'area_line',
        stationMachine: 'station_machine',
        systemType: 'system_type',
        plcPlatform: 'plc_platform',
        hmiScada: 'hmi_scada',
        networkProtocol: 'network_protocol',
        softwareVersion: 'software_version',
        programReference: 'program_reference',
        productionImpact: 'production_impact',
        validationResult: 'validation_result',
        openRisk: 'open_risk',
        rollbackPlan: 'rollback_plan',
      };
      const allowedPatchColumns: Record<DraftRecordType, ReadonlySet<string>> = {
        time_entry: new Set([
          'work_date',
          'category',
          'activity_code',
          'minutes',
          'activity_summary',
          'site',
          'start_time',
          'end_time',
          'break_minutes',
        ]),
        expense: new Set([
          'spent_on',
          'occurred_time_local',
          'time_entry_id',
          'amount_minor',
          'currency',
          'vendor',
          'category',
          'description',
          'payment_method',
          'receipt_document_id',
          // R1 quantity x unit (migration 0102): a corrected total of a quantity expense travels
          // with its quantity and unit amount (the insert trigger checks amount = quantity x unit).
          'quantity',
          'unit_amount_minor',
        ]),
        daily_report: new Set([
          'work_date',
          'site_shift',
          'summary',
          'tasks_completed',
          'problems_found',
          'corrective_actions',
          'client_decisions',
          'downtime_minutes',
          'standby_reason',
          'blockers',
          'open_items',
          'next_day_plan',
          'safety_related',
          'customer_contact',
        ]),
        technical_report: new Set([
          'report_date',
          'system_name',
          'plant_site',
          'area_line',
          'station_machine',
          'system_type',
          'plc_platform',
          'controller',
          'hmi_scada',
          'network_protocol',
          'software_version',
          'program_reference',
          'change_summary',
          'safety_related',
          'production_impact',
          'validation',
          'validation_result',
          'open_risk',
          'rollback_plan',
        ]),
      };
      for (const key of Object.keys(patch)) {
        const column = aliases[key] ?? key;
        if (
          principal.role === 'project_manager' &&
          input.recordType === 'expense' &&
          [
            'amount_minor',
            'currency',
            'receipt_document_id',
            'payment_method',
            'quantity',
            'unit_amount_minor',
          ].includes(column)
        )
          throw new AccessDeniedError('Private expense fields require worker or owner access');
        if (column === 'currency' && (!isCurrency(patch[key]) || (patch[key] !== original.currency && patch.amount_minor === undefined && patch.amountMinor === undefined)))
          throw new ValidationError('Enter the receipt amount in the selected currency');
        if (!allowedPatchColumns[input.recordType].has(column))
          throw new ValidationError('Correction field is not allowed');
        if (
          input.recordType === 'expense' &&
          column === 'category' &&
          (typeof patch[key] !== 'string' ||
            ![
              'hotel',
              'rental_car',
              'fuel',
              'tolls',
              'parking',
              'airfare',
              'ground_transport',
              'meals',
              'per_diem',
              'materials',
              'tools',
              'shipping',
              'phone_data',
              'visa_permit',
              'other',
            ].includes(String(patch[key])))
        )
          throw new ValidationError('Expense category is invalid');
        if (input.recordType === 'expense' && column === 'description') {
          if (typeof patch[key] !== 'string' || String(patch[key]).trim().length < 3)
            throw new ValidationError('Expense description is too short');
          assertText(patch[key] as string, 'Description', 5000);
        }
        if (column === 'work_date' || column === 'spent_on' || column === 'report_date') {
          if (typeof patch[key] !== 'string')
            throw new ValidationError('Correction date is invalid');
          assertDate(patch[key], 'Correction date');
        }
        // A time correction that drops its start/end interval also clears the
        // break (NULL); the effective-entry check below still rejects a break
        // that is left without an interval or does not fit inside one.
        if (
          (column === 'minutes' || column === 'break_minutes' || column === 'downtime_minutes') &&
          !(input.recordType === 'time_entry' && column === 'break_minutes' && patch[key] === null) &&
          (!Number.isInteger(patch[key]) || Number(patch[key]) < 0 || Number(patch[key]) > 1440)
        )
          throw new ValidationError('Correction duration is invalid');
        if (
          column === 'amount_minor' &&
          (!Number.isSafeInteger(patch[key]) || Number(patch[key]) <= 0)
        )
          throw new ValidationError('Correction amount is invalid');
        if (
          column === 'quantity' &&
          patch[key] !== null &&
          (!Number.isInteger(patch[key]) || Number(patch[key]) < 1 || Number(patch[key]) > 9999)
        )
          throw new ValidationError('Correction quantity is invalid');
        if (
          column === 'unit_amount_minor' &&
          patch[key] !== null &&
          (!Number.isSafeInteger(patch[key]) || Number(patch[key]) <= 0)
        )
          throw new ValidationError('Correction amount is invalid');
        if (column === 'occurred_time_local') {
          if (patch[key] !== null && typeof patch[key] !== 'string')
            throw new ValidationError('Correction occurrence time is invalid');
          assertExpenseOccurrenceTime(patch[key] as string | null);
        }
        if (column === 'time_entry_id' && patch[key] !== null && typeof patch[key] !== 'string')
          throw new ValidationError('Correction time link is invalid');
        if (
          column === 'vendor' &&
          patch[key] !== null &&
          (typeof patch[key] !== 'string' || String(patch[key]).trim().length > 200)
        )
          throw new ValidationError('Vendor must be 200 characters or fewer');
      }
      const values = columns.map((column) => {
        const patchKey = Object.keys(patch).find((key) => (aliases[key] ?? key) === column);
        if (column === 'id') return correctionId;
        if (column === 'version') return 1;
        if (column === 'created_at' || column === 'updated_at') return timestamp;
        if (column === 'approval_state') return 'draft';
        if (column === 'report_date_provenance') return 'native';
        if (column === 'reviewed_by' || column === 'reviewed_at' || column === 'submitted_at')
          return null;
        if (
          column === 'approved_by' ||
          column === 'approved_at' ||
          column === 'finance_approved_by' ||
          column === 'finance_approved_at'
        )
          return null;
        if (
          column === 'invoice_id' ||
          column === 'billing_lock_id' ||
          column === 'locked_at' ||
          column === 'locked_by'
        )
          return null;
        if (column === 'billing_status' || column === 'billing_state') return 'unlocked';
        if (input.recordType === 'time_entry' && column === 'billability_state') return 'pending';
        if (input.recordType === 'expense') {
          if (
            column === 'receipt_required' &&
            (input.receiptUpload ||
              Object.prototype.hasOwnProperty.call(patch, 'receipt_document_id') ||
              Object.prototype.hasOwnProperty.call(patch, 'receiptDocumentId'))
          )
            return 1;
          // Commercial classification, conversion, billing and reimbursement
          // are approval-derived truth. A correction is new operational input,
          // never a copy of the original's finance decision.
          if (column === 'client_treatment') return 'non_billable';
          if (column === 'billing_treatment') return 'internal_non_billable';
          if (column === 'commercial_classification_state') return 'unclassified';
          if (column === 'assignment_expense_policy_id') return null;
          if (
            column === 'markup_bps' ||
            column === 'billing_amount_minor' ||
            column === 'project_currency_amount_minor' ||
            column === 'tax_amount_minor' ||
            column === 'fx_rate_bps' ||
            column === 'reimbursement_amount_minor' ||
            column === 'reimbursed_at' ||
            column === 'reimbursement_reference'
          )
            return null;
          if (column === 'reimbursement_state') return 'pending';
        }
        if (patchKey) {
          const value = patch[patchKey];
          if (typeof value === 'boolean') return value ? 1 : 0;
          if (
            value === null ||
            typeof value === 'string' ||
            typeof value === 'number' ||
            typeof value === 'bigint'
          )
            return value;
          return null;
        }
        const value = original[column];
        return value === null ||
          typeof value === 'string' ||
          typeof value === 'number' ||
          typeof value === 'bigint'
          ? value
          : null;
      });
      const valueFor = (column: string) => values[columns.indexOf(column)];
      const comparable = (value: unknown): string | null => {
        if (value === null || value === undefined || value === '') return null;
        if (typeof value === 'boolean') return value ? '1' : '0';
        return String(value).trim();
      };
      if (
        !input.receiptUpload &&
        !Object.keys(patch).some((key) => {
          const column = aliases[key] ?? key;
          return comparable(valueFor(column)) !== comparable(original[column]);
        })
      )
        throw new ValidationError(
          'Change at least one operational field before creating a correction',
        );
      if (input.recordType === 'time_entry') {
        const correctedDate = String(valueFor('work_date'));
        try {
          this.assertProjectObjectAccess(principal, projectId, correctedDate, ownerId);
        } catch (caught) {
          if (
            caught instanceof AccessDeniedError &&
            caught.message === 'Project assignment access required'
          )
            throw new AccessDeniedError('Corrected work date outside project access');
          throw caught;
        }
        const assignment = this.sqlite
          .prepare(
            `SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active'
             AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?) LIMIT 1`,
          )
          .get(projectId, ownerId, correctedDate, correctedDate);
        if (!assignment)
          throw new AccessDeniedError('Worker assignment does not cover corrected work date');
      }
      if (input.recordType === 'daily_report' || input.recordType === 'technical_report') {
        const correctedDate = String(
          valueFor(input.recordType === 'daily_report' ? 'work_date' : 'report_date'),
        );
        this.assertProjectObjectAccess(principal, projectId, correctedDate, ownerId);
      }
      if (input.recordType === 'expense') {
        const correctedDate = String(valueFor('spent_on'));
        const delegatedGrantId = delegatedCrewExpense
          ? this.assertRecordedCrewExpenseAccess(
              principal,
              input.originalId,
              projectId,
              ownerId,
              correctedDate,
            )
          : null;
        if (!delegatedCrewExpense)
          this.assertProjectObjectAccess(principal, projectId, correctedDate, ownerId);
        assertExpenseOccurrenceTime(valueFor('occurred_time_local') as string | null);
        assertExpenseTimeLink(
          this.sqlite,
          valueFor('time_entry_id') as string | null,
          projectId,
          ownerId,
          correctedDate,
        );
        if (delegatedGrantId)
          this.assertRecordedCrewExpenseTimeLink(
            principal,
            valueFor('time_entry_id') as string | null,
            delegatedGrantId,
          );
        if (input.receiptUpload) {
          const originalReceipt = this.sqlite
            .prepare('SELECT sha256 FROM document WHERE id=?')
            .get(String(original.receipt_document_id ?? '')) as { sha256: string } | undefined;
          if (originalReceipt?.sha256 === input.receiptUpload.sha256)
            throw new ConflictError('Receipt content is already registered to another record');
          if (!validateOnly && !input.receiptUpload.documentId)
            throw new ValidationError('A committed receipt is required');
        }
        const receiptId = valueFor('receipt_document_id');
        const replacingReceipt = receiptId !== original.receipt_document_id;
        if (replacingReceipt || (input.receiptUpload && !validateOnly)) {
          if (typeof receiptId !== 'string' || !receiptId)
            throw new ValidationError('A committed receipt is required');
          const receipt = this.sqlite
            .prepare(
              "SELECT project_id,sha256 FROM document WHERE id=? AND owner_id=? AND state='committed' AND artifact_type='receipt'",
            )
            .get(receiptId, principal.userId) as
            | { project_id: string | null; sha256: string }
            | undefined;
          if (!receipt) throw new AccessDeniedError('Committed owned receipt required');
          if (receipt.project_id !== projectId)
            throw new AccessDeniedError('Receipt must belong to the expense project');
          if (input.receiptUpload && receipt.sha256 !== input.receiptUpload.sha256)
            throw new ValidationError('Invalid receipt hash');
          if (
            this.sqlite
              .prepare(
                'SELECT 1 FROM expense e JOIN document d ON d.id=e.receipt_document_id WHERE d.sha256=? LIMIT 1',
              )
              .get(receipt.sha256)
          )
            throw new ConflictError('Receipt content is already registered to another record');
        }
      }
      if (validateOnly) return { id: '', correctionId: '', replayed: false };
      if (retryingReturnedCorrection) {
        const superseded = this.sqlite
          .prepare(
            `UPDATE ${table} SET approval_state='rejected',updated_at=?,version=version+1
              WHERE id=? AND approval_state='needs_changes'`,
          )
          .run(timestamp, input.originalId);
        if (superseded.changes !== 1)
          throw new ConflictError('Returned correction changed before retry creation');
        this.sqlite
          .prepare(
            'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
          )
          .run(
            newId(),
            input.recordType === 'time_entry' ? 'time' : 'expense',
            input.originalId,
            'needs_changes',
            'rejected',
            principal.userId,
            `Superseded by append-only correction retry ${correctionId}`,
            timestamp,
          );
      }
      this.sqlite
        .prepare(
          `INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`,
        )
        .run(...values);
      if (delegatedCrewExpense) {
        const grantId = this.assertRecordedCrewExpenseAccess(
          principal,
          input.originalId,
          projectId,
          ownerId,
          String(valueFor('spent_on')),
        );
        this.sqlite
          .prepare(
            'INSERT INTO crew_expense_recorder(expense_id,grant_id,recorded_by_user_id,recorded_at) VALUES(?,?,?,?)',
          )
          .run(correctionId, grantId, principal.userId, timestamp);
      }
      if (input.recordType === 'technical_report') {
        // A technical-report correction is a new versioned parent. Its child changes
        // are immutable operational history, so copy them to the new parent rather
        // than re-parenting the approved records. The per-child audit event is the
        // explicit lineage between both versions and the enclosing transaction makes
        // creation replay-safe: an idempotent replay returns before this point.
        const technicalChangeColumns = (
          this.sqlite.prepare('PRAGMA table_info(technical_change)').all() as Array<{
            name: string;
          }>
        ).map((column) => column.name);
        const originalChanges = this.sqlite
          .prepare('SELECT * FROM technical_change WHERE technical_report_id=? ORDER BY id')
          .all(input.originalId) as Array<Record<string, unknown>>;
        for (const originalChange of originalChanges) {
          const technicalChangeId = newId();
          const technicalChangeValues = technicalChangeColumns.map((column) => {
            if (column === 'id') return technicalChangeId;
            if (column === 'technical_report_id') return correctionId;
            if (column === 'version') return 1;
            if (column === 'created_at' || column === 'updated_at') return timestamp;
            const value = originalChange[column];
            return value === null ||
              typeof value === 'string' ||
              typeof value === 'number' ||
              typeof value === 'bigint'
              ? value
              : null;
          });
          this.sqlite
            .prepare(
              `INSERT INTO technical_change(${technicalChangeColumns.join(',')}) VALUES(${technicalChangeColumns.map(() => '?').join(',')})`,
            )
            .run(...technicalChangeValues);
          this.audit(principal, 'technical_change.create', 'technical_change', technicalChangeId, {
            correctionClone: true,
            originalTechnicalChangeId: String(originalChange.id),
            originalTechnicalReportId: input.originalId,
            correctionTechnicalReportId: correctionId,
          });
        }
      }
      const linkId = newId();
      const storedRequestId = prior
        ? `${input.requestId}:retry:${Math.max(...logicalAttempts.map((attempt) => attempt.retry)) + 1}`
        : input.requestId;
      this.sqlite
        .prepare(
          `INSERT INTO record_correction_link(
             id,tenant_id,record_type,original_id,correction_id,request_id,request_payload_sha256,
             actor_user_id,reason,created_at,correlation_id
           ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          linkId,
          identity.tenantId,
          input.recordType,
          canonicalOriginalId,
          correctionId,
          storedRequestId,
          payloadHash,
          principal.userId,
          storedAuditReason(reason, 3),
          timestamp,
          principal.correlationId ?? newId(),
        );
      if (input.recordType === 'time_entry') {
        validateEffectiveTimeEntry(
          this.sqlite,
          (message) => {
            throw new ValidationError(message);
          },
          {
            id: correctionId,
            workerId: ownerId,
            workDate: String(valueFor('work_date')),
            minutes: Number(valueFor('minutes')),
            startTime: valueFor('start_time') as string | null,
            endTime: valueFor('end_time') as string | null,
            breakMinutes: valueFor('break_minutes') as number | null,
          },
        );
      }
      this.audit(principal, 'correction.create', input.recordType, correctionId, {
        projectId,
        originalId: canonicalOriginalId,
        requestedOriginalId: input.originalId,
        storedRequestId,
        reason,
        ownerOverride,
        ...(input.recordType === 'time_entry' ? { financeReviewRequired: true } : {}),
        ...(input.receiptUpload
          ? {
              receiptDocumentId: input.receiptUpload.documentId,
              receiptContentSha256: input.receiptUpload.sha256,
              previousReceiptDocumentId: original.receipt_document_id ?? null,
            }
          : {}),
      });
      return { id: correctionId, correctionId, originalId: canonicalOriginalId, version: 1 };
    });
  }

  submitReport(principal: Principal, type: 'daily' | 'technical', id: string, baseVersion: number) {
    this.assertActive(principal);
    if (principal.role === 'owner_admin') this.assertLiveSession(principal);
    const table = type === 'daily' ? 'daily_report' : 'technical_report';
    const ownerColumn = type === 'daily' ? 'worker_id' : 'author_id';
    const dateColumn = type === 'daily' ? 'work_date' : 'report_date';
    return this.transaction(() => {
      const row = this.sqlite
        .prepare(
          `SELECT r.project_id,r.${dateColumn} business_date,r.approval_state,r.version,p.status project_status
             FROM ${table} r JOIN project p ON p.id=r.project_id
            WHERE r.id=? AND (r.${ownerColumn}=? OR ?='owner_admin')`,
        )
        .get(id, principal.userId, principal.role) as
        | {
            project_id: string;
            business_date: string;
            approval_state: string;
            version: number;
            project_status: string;
          }
        | undefined;
      if (!row) throw new AccessDeniedError('Report submission access required');
      if (row.project_status !== 'active')
        throw new AccessDeniedError('Active project required for report submission');
      if (principal.role !== 'owner_admin' && principal.role !== 'finance_admin') {
        const assignment = this.sqlite
          .prepare(
            `SELECT 1 FROM project_member
              WHERE project_id=? AND user_id=? AND status='active'
                AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?)`,
          )
          .get(row.project_id, principal.userId, row.business_date, row.business_date);
        if (!assignment)
          throw new AccessDeniedError('Effective project assignment required for submission');
      }
      this.assertSupplierCoordinatorOperationalAccess(principal, row.project_id, row.business_date);
      if (!['draft', 'needs_changes'].includes(row.approval_state))
        throw new ConflictError('Report status blocks submission');
      if (row.version !== baseVersion) throw new ConflictError('Report changed before submission');
      const timestamp = now();
      const result = this.sqlite
        .prepare(
          `UPDATE ${table} SET approval_state='submitted',updated_at=?,version=version+1 WHERE id=? AND (${ownerColumn}=? OR ?='owner_admin') AND approval_state IN ('draft','needs_changes') AND version=?`,
        )
        .run(timestamp, id, principal.userId, principal.role, baseVersion);
      if (result.changes !== 1) throw new ConflictError('Report changed before submission');
      this.audit(principal, `${type}_report.submit`, table, id, {
        baseVersion,
        ownerOverride: principal.role === 'owner_admin',
      });
    });
  }

  reviewReport(
    principal: Principal,
    type: 'daily' | 'technical',
    id: string,
    decision: 'approved' | 'needs_changes',
    reason?: string,
  ) {
    const table = type === 'daily' ? 'daily_report' : 'technical_report';
    const ownerColumn = type === 'daily' ? 'worker_id' : 'author_id';
    const reviewReason = reason?.trim() || undefined;
    this.transaction(() => {
      this.assertActive(principal);
      const row = this.sqlite
        .prepare(
          `SELECT r.project_id,r.${ownerColumn} owner_id,r.approval_state,r.safety_related,
                  p.status project_status
             FROM ${table} r
             JOIN project p ON p.id=r.project_id
            WHERE r.id=?`,
        )
        .get(id) as
        | {
            project_id: string;
            owner_id: string;
            approval_state: string;
            safety_related: number;
            project_status: string;
          }
        | undefined;
      if (!row) throw new ValidationError('Report not found');
      this.assertOperationalReviewer(principal, row.project_id);
      if (row.project_status !== 'active')
        throw new AccessDeniedError('Active project required for report review');
      if (row.approval_state !== 'submitted') throw new ConflictError('Report is not submitted');
      const timestamp = now();
      const result = this.sqlite
        .prepare(
          `UPDATE ${table} SET approval_state=?,reviewed_by=?,reviewed_at=?,updated_at=?,version=version+1
            WHERE id=? AND approval_state='submitted' AND project_id=?`,
        )
        .run(decision, principal.userId, timestamp, timestamp, id, row.project_id);
      if (result.changes !== 1) throw new ConflictError('Report is not submitted');
      this.sqlite
        .prepare(
          'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(
          newId(),
          `${type}_report`,
          id,
          row.approval_state,
          decision,
          principal.userId,
          reviewReason ?? null,
          timestamp,
        );
      this.sqlite
        .prepare(
          'INSERT OR IGNORE INTO notification(id,user_id,kind,subject_id,created_at) VALUES(?,?,?,?,?)',
        )
        .run(newId(), row.owner_id, `report_${decision}`, id, timestamp);
      this.audit(principal, `${type}_report.${decision}`, table, id, {
        reason: reviewReason ?? null,
        safetyRelated: Boolean(row.safety_related),
      });
    });
  }

  createPlanningAssignment(
    principal: Principal,
    input: Parameters<PlanningRepository['createPlanningAssignment']>[1],
  ) {
    return this.planning.createPlanningAssignment(principal, input);
  }

  createPlanningAssignments(
    principal: Principal,
    input: Parameters<PlanningRepository['createPlanningAssignments']>[1],
  ) {
    return this.planning.createPlanningAssignments(principal, input);
  }

  updatePlanningAssignment(
    principal: Principal,
    input: Parameters<PlanningRepository['updatePlanningAssignment']>[1],
  ) {
    return this.planning.updatePlanningAssignment(principal, input);
  }

  cancelPlanningAssignment(
    principal: Principal,
    input: Parameters<PlanningRepository['cancelPlanningAssignment']>[1],
  ) {
    return this.planning.cancelPlanningAssignment(principal, input);
  }

  private assertRecordedCrewExpenseAccess(
    principal: Principal,
    expenseId: string,
    projectId: string,
    workerId: string,
    spentOn: string,
  ): string {
    if (principal.role !== 'worker' || workerId === principal.userId)
      throw new AccessDeniedError('Crew expense access required');
    const recorder = this.sqlite
      .prepare(
        'SELECT grant_id FROM crew_expense_recorder WHERE expense_id=? AND recorded_by_user_id=?',
      )
      .get(expenseId, principal.userId) as { grant_id: string } | undefined;
    if (!recorder) throw new AccessDeniedError('Crew expense access required');
    const activeGrant = new CrewLeaderRepository(this.sqlite).authorizeDelegatedOperationalEntry(
      principal,
      workerId,
      projectId,
      spentOn,
    );
    if (recorder.grant_id !== activeGrant.grantId)
      throw new AccessDeniedError('Crew expense access required');
    return activeGrant.grantId;
  }

  private assertRecordedCrewExpenseTimeLink(
    principal: Principal,
    timeEntryId: string | null | undefined,
    grantId: string,
  ): void {
    if (!timeEntryId) return;
    const recorder = this.sqlite
      .prepare(
        `SELECT 1 FROM crew_time_entry_recorder
         WHERE time_entry_id=? AND recorded_by_user_id=? AND grant_id=?`,
      )
      .get(timeEntryId, principal.userId, grantId);
    if (!recorder) throw new AccessDeniedError('Crew time record access required');
  }

  createExpense(
    principal: Principal,
    input: ExpenseInput,
    workerId = principal.userId,
    requestId?: string,
    options: Readonly<{
      allowSeparateExpense?: boolean;
      /** An authorized receipt-level decision, applied when Finance classifies the expense. */
      reimburseWorker?: boolean;
      /** Extra retry-identity details stored on the single expense.create audit event. */
      auditDetails?: Readonly<Record<string, unknown>>;
      /** Caller-reserved id (a batch names all its ids in the first row's audit event). */
      id?: string;
      /** Owner only: extend/create the assignment covering the expense day first. */
      ensureAssignment?: boolean;
    }> = {},
  ) {
    this.assertActive(principal);
    // D3: a supplier coordinator is not a J&A worker; J&A does not reimburse
    // his own expenses. His company invoices J&A for its own costs.
    if (workerId === principal.userId && isSupplierCoordinator(this.sqlite, workerId))
      throw new AccessDeniedError('Supplier coordinators do not record own expenses here');
    return this.transaction(() => {
      const delegated = principal.role === 'worker' && workerId !== principal.userId;
      const grantId = delegated
        ? new CrewLeaderRepository(this.sqlite).authorizeDelegatedOperationalEntry(
            principal,
            workerId,
            input.projectId,
            input.spentOn,
          ).grantId
        : null;
      if (!delegated) {
        this.ownerAssignmentGate(
          principal,
          workerId,
          input.projectId,
          input.spentOn,
          options.ensureAssignment,
          'expense',
        );
        this.assertOwnerSubject(principal, workerId, input.projectId, input.spentOn);
        if (principal.role === 'worker')
          this.assertProjectObjectAccess(principal, input.projectId, input.spentOn, workerId);
      }
      assertOperationalProject(this.sqlite, input.projectId);
      assertDate(input.spentOn, 'Expense date');
      assertExpenseOccurrenceTime(input.occurredTimeLocal);
      const assignment = this.sqlite
        .prepare(
          "SELECT 1 ok FROM project_member WHERE project_id=? AND user_id=? AND status='active' AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?)",
        )
        .get(input.projectId, workerId, input.spentOn, input.spentOn);
      if (!assignment) throw new AccessDeniedError('Active project assignment required');
      assertExpenseTimeLink(
        this.sqlite,
        input.timeEntryId,
        input.projectId,
        workerId,
        input.spentOn,
      );
      if (delegated) this.assertRecordedCrewExpenseTimeLink(principal, input.timeEntryId, grantId!);
      const project = this.sqlite
        .prepare('SELECT currency FROM project WHERE id=?')
        .get(input.projectId) as { currency: Currency } | undefined;
      if (!project) throw new ValidationError('Project not found');
      if (input.amountMinor <= 0n) throw new ValidationError('Expense amount must be positive');
      const quantity = normalizeExpenseQuantity(
        input.amountMinor,
        input.quantity,
        input.unitAmountMinor,
        QUANTITY_FORM_MAX,
      );
      const vendor = input.vendor?.trim() ?? '';
      if (vendor.length > 200) throw new ValidationError('Vendor must be 200 characters or fewer');
      const normalizedWhoPaid = input.whoPaid === 'company' ? 'company_direct' : input.whoPaid;
      const paidBy = ['worker', 'company_card', 'company_direct', 'client', 'third_party'];
      if (!paidBy.includes(normalizedWhoPaid))
        throw new ValidationError('Expense payer is invalid');
      if (input.receiptRequired && !input.receiptDocumentId)
        throw new ValidationError('A committed receipt is required');
      let receiptSha256: string | null = null;
      if (input.receiptDocumentId) {
        const receipt = this.sqlite
          .prepare(
            "SELECT project_id,sha256 FROM document WHERE id=? AND owner_id=? AND state='committed'",
          )
          .get(input.receiptDocumentId, principal.userId) as
          | { project_id: string | null; sha256: string }
          | undefined;
        if (!receipt) throw new AccessDeniedError('Committed owned receipt required');
        if (String(receipt.project_id ?? '') !== input.projectId)
          throw new AccessDeniedError('Receipt must belong to the expense project');
        if (findOtherLiveExpenseForReceipt(this.sqlite, input.receiptDocumentId, null))
          throw new ConflictError('This receipt is already attached to another expense');
        receiptSha256 = receipt.sha256;
      }
      let payloadHash: string | null = null;
      if (delegated) {
        if (!requestId || !/^[a-zA-Z0-9_-]{16,200}$/u.test(requestId))
          throw new ValidationError('Crew expense request ID required');
        payloadHash = createHash('sha256')
          .update(
            JSON.stringify({
              workerId,
              projectId: input.projectId,
              spentOn: input.spentOn,
              occurredTimeLocal: input.occurredTimeLocal ?? null,
              timeEntryId: input.timeEntryId ?? null,
              category: input.category,
              currency: input.currency,
              amountMinor: input.amountMinor.toString(),
              // Absent for single-amount expenses: earlier retry hashes stay the same.
              ...(quantity
                ? {
                    quantity: quantity.quantity,
                    unitAmountMinor: quantity.unitAmountMinor.toString(),
                  }
                : {}),
              vendor,
              description: input.description.trim(),
              whoPaid: normalizedWhoPaid,
              paymentMethod: input.paymentMethod?.trim() || null,
              receiptRequired: Boolean(input.receiptRequired),
              receiptSha256,
            }),
          )
          .digest('hex');
        const previous = this.sqlite
          .prepare(
            'SELECT payload_sha256 hash,expense_id id FROM crew_expense_request WHERE actor_user_id=? AND request_id=?',
          )
          .get(principal.userId, requestId) as { hash: string; id: string } | undefined;
        if (previous) {
          if (previous.hash !== payloadHash)
            throw new ConflictError('Crew expense retry has changed');
          this.assertRecordedCrewExpenseAccess(
            principal,
            previous.id,
            input.projectId,
            workerId,
            input.spentOn,
          );
          const replayState = this.sqlite
            .prepare('SELECT approval_state state,version FROM expense WHERE id=?')
            .get(previous.id) as { state: string; version: number } | undefined;
          if (!replayState || replayState.state === 'void')
            throw new ConflictError('Crew expense request was withdrawn');
          return { id: previous.id, version: replayState.version, replayed: true };
        }
        if (
          receiptSha256 &&
          this.sqlite
            .prepare(
              `SELECT 1 FROM expense e JOIN document d ON d.id=e.receipt_document_id
           WHERE e.project_id=? AND d.sha256=? LIMIT 1`,
            )
            .get(input.projectId, receiptSha256)
        )
          throw new ConflictError('This receipt is already claimed by a project expense');
        // A fresh request ID must not make an accidental double entry look like
        // distinct work. Only expose records entered by this same, currently
        // authorized chief under the same grant; another recorder's expense is
        // outside this chief's detail scope. Receipted expenses retain the
        // existing receipt-hash reuse guard instead of treating two different
        // receipts with matching text and amount as the same cost.
        if (!options.allowSeparateExpense && !input.receiptDocumentId) {
          const duplicate = this.sqlite
            .prepare(
              `SELECT e.id
                 FROM expense e
                 JOIN crew_expense_recorder recorder ON recorder.expense_id=e.id
                WHERE recorder.recorded_by_user_id=? AND recorder.grant_id=?
                  AND e.project_id=? AND e.worker_id=? AND e.spent_on=?
                  AND e.category=? AND e.currency=? AND e.amount_minor=?
                  AND e.vendor=? AND e.description=? AND e.who_paid=?
                  AND COALESCE(e.occurred_time_local,'')=?
                  AND COALESCE(e.time_entry_id,'')=?
                  AND COALESCE(e.payment_method,'')=?
                  AND e.receipt_required=0 AND e.receipt_document_id IS NULL
                  AND e.approval_state NOT IN ('void','rejected')
                ORDER BY e.created_at DESC, e.id DESC LIMIT 1`,
            )
            .get(
              principal.userId,
              grantId,
              input.projectId,
              workerId,
              input.spentOn,
              input.category,
              input.currency,
              safeInteger(input.amountMinor),
              vendor,
              input.description.trim(),
              normalizedWhoPaid,
              input.occurredTimeLocal ?? '',
              input.timeEntryId ?? '',
              input.paymentMethod?.trim() || '',
            ) as { id: string } | undefined;
          if (duplicate) throw new DuplicateCrewExpenseError(duplicate.id);
        }
      }
      const id = options.id && /^[0-9a-f-]{16,64}$/u.test(options.id) ? options.id : newId();
      const timestamp = now();
      // Configuration is not data entry.  The operational intake deliberately
      // ignores legacy/forged commercial fields; Finance/Admin appends the
      // authoritative classification in a separate finance-authorized command.
      this.sqlite
        .prepare(
          // Quantity columns (migration 0102) are named only when set, so older schemas still insert.
          `INSERT INTO expense(id,project_id,worker_id,spent_on,occurred_time_local,time_entry_id,category,currency,amount_minor,client_treatment,vendor,description,who_paid,payment_method,receipt_required,receipt_document_id,approval_state,reimbursement_state,billing_treatment,markup_bps,billing_amount_minor,project_currency_amount_minor,tax_amount_minor,fx_rate_bps,reimbursement_amount_minor,commercial_classification_state,expense_policy_required,created_at,updated_at${quantity === null ? '' : ',quantity,unit_amount_minor'}) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?${quantity === null ? '' : ',?,?'})`,
        )
        .run(
          id,
          input.projectId,
          workerId,
          input.spentOn,
          input.occurredTimeLocal ?? null,
          input.timeEntryId ?? null,
          input.category,
          input.currency,
          safeInteger(input.amountMinor),
          'non_billable',
          vendor,
          assertText(input.description, 'Description'),
          normalizedWhoPaid,
          input.paymentMethod?.trim() || null,
          input.receiptRequired ? 1 : 0,
          input.receiptDocumentId ?? null,
          'draft',
          'pending',
          'internal_non_billable',
          null,
          null,
          null,
          null,
          null,
          null,
          'unclassified',
          1,
          timestamp,
          timestamp,
          ...(quantity === null ? [] : [quantity.quantity, safeInteger(quantity.unitAmountMinor)]),
        );
      if (options.reimburseWorker !== undefined)
        this.setDraftReimbursement(principal, id, options.reimburseWorker);
      if (grantId) {
        this.sqlite
          .prepare(
            'INSERT INTO crew_expense_recorder(expense_id,grant_id,recorded_by_user_id,recorded_at) VALUES(?,?,?,?)',
          )
          .run(id, grantId, principal.userId, timestamp);
        this.sqlite
          .prepare(
            'INSERT INTO crew_expense_request(actor_user_id,request_id,payload_sha256,expense_id,created_at) VALUES(?,?,?,?,?)',
          )
          .run(principal.userId, requestId as string, payloadHash as string, id, timestamp);
      }
      this.audit(principal, 'expense.create', 'expense', id, {
        ...(options.reimburseWorker === undefined ? {} : { reimburseWorker: options.reimburseWorker }),
        ...(options.auditDetails ?? {}),
        amountMinor: input.amountMinor.toString(),
        ...(quantity
          ? { quantity: quantity.quantity, unitAmountMinor: quantity.unitAmountMinor.toString() }
          : {}),
        ...(grantId ? { recordedForWorkerId: workerId, crewGrantId: grantId } : {}),
      });
      return { id, version: 1 };
    });
  }

  registerReceipt(
    principal: Principal,
    input: {
      projectId: string;
      sha256: string;
      mediaType: string;
      byteLength: number;
      storageKey: string;
      originalFilename: string;
    },
  ) {
    this.assertActive(principal);
    this.assertProjectMembership(principal, input.projectId);
    if (!/^[a-f0-9]{64}$/.test(input.sha256)) throw new ValidationError('Invalid receipt hash');
    assertSafeStorageKey(input.storageKey, () => new ValidationError('Unsafe receipt storage key'));
    if (
      ![
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/heic',
        'image/heif',
      ].includes(input.mediaType)
    )
      throw new ValidationError('Unsupported receipt media type');
    if (
      !Number.isInteger(input.byteLength) ||
      input.byteLength < 1 ||
      input.byteLength > 10_000_000
    )
      throw new ValidationError('Receipt size is invalid');
    const existing = this.sqlite
      .prepare(
        'SELECT id FROM document WHERE sha256=? AND byte_length=? AND owner_id=? AND project_id=?',
      )
      .get(input.sha256, input.byteLength, principal.userId, input.projectId) as
      | { id: string }
      | undefined;
    if (existing) return { ...existing, created: false };
    const duplicateContent = this.sqlite
      .prepare('SELECT id FROM document WHERE sha256=? AND byte_length=?')
      .get(input.sha256, input.byteLength) as { id: string } | undefined;
    if (duplicateContent)
      throw new ConflictError('Receipt content is already registered to another record');
    const id = newId();
    const timestamp = now();
    const safeFilename =
      input.originalFilename
        .replace(/[^A-Za-z0-9._ -]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180) || 'receipt';
    this.sqlite
      .prepare(
        `INSERT INTO document(id,project_id,owner_id,sha256,media_type,byte_length,state,storage_key,original_filename,safe_filename,description,sensitive,artifact_type,created_at,updated_at,scan_status,artifact_classification,classification_provenance) VALUES(?,?,?,?,?,?,'${malwareScanRequired() ? 'quarantined' : 'committed'}',?,?,?,?,0,'receipt',?,?,?,?,?)`,
      )
      .run(
        id,
        input.projectId,
        principal.userId,
        input.sha256,
        input.mediaType,
        input.byteLength,
        input.storageKey,
        safeFilename,
        safeFilename,
        'Expense receipt',
        timestamp,
        timestamp,
        malwareScanRequired() ? 'pending' : 'not_scanned',
        'receipt',
        'native',
      );
    if (malwareScanRequired()) {
      this.enqueueDurableJob('document_scan', `document-scan:${id}`, { documentId: id }, timestamp);
    }
    this.audit(principal, 'receipt.commit', 'document', id, {
      projectId: input.projectId,
      byteLength: input.byteLength,
    });
    return { id, created: true };
  }

  removeUnreferencedReceipt(principal: Principal, documentId: string): string | null {
    this.assertActive(principal);
    return this.transaction(() => {
      const row = this.sqlite
        .prepare(
          "SELECT storage_key FROM document WHERE id=? AND owner_id=? AND artifact_type='receipt' AND state='committed' AND NOT EXISTS (SELECT 1 FROM expense WHERE receipt_document_id=document.id) AND NOT EXISTS (SELECT 1 FROM audit_event WHERE entity_type='document' AND entity_id=document.id AND action='owner.catalog.update')",
        )
        .get(documentId, principal.userId) as { storage_key: string } | undefined;
      if (!row) return null;
      this.sqlite.prepare('DELETE FROM document WHERE id=?').run(documentId);
      this.audit(principal, 'receipt.cleanup', 'document', documentId, {});
      return row.storage_key;
    });
  }

  registerPrivateDocument(
    principal: Principal,
    input: Readonly<{
      projectId?: string;
      sha256: string;
      mediaType: string;
      byteLength: number;
      storageKey: string;
      originalFilename: string;
      description?: string;
      artifactType: string;
      softwareVersion?: string;
      sensitivity?: 'internal' | 'sensitive' | 'customer_private';
      artifactClassification?: ArtifactClassification;
      supersedesId?: string;
    }>,
  ) {
    this.assertActive(principal);
    if (input.projectId && principal.role !== 'owner_admin' && principal.role !== 'finance_admin')
      this.assertProjectMembership(principal, input.projectId);
    if (!/^[a-f0-9]{64}$/.test(input.sha256)) throw new ValidationError('Invalid document hash');
    const artifactClassification = resolveArtifactClassification(
      input.artifactType,
      input.artifactClassification,
    );
    if (
      !Number.isSafeInteger(input.byteLength) ||
      input.byteLength < 1 ||
      input.byteLength > 50_000_000
    )
      throw new ValidationError('Document size is invalid');
    assertSafeStorageKey(
      input.storageKey,
      () => new ValidationError('Unsafe document storage key'),
    );
    const allowedMediaTypes = new Set([
      'application/pdf',
      'application/zip',
      'application/x-zip-compressed',
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/heic',
      'image/heif',
      'text/plain',
    ]);
    if (!allowedMediaTypes.has(input.mediaType))
      throw new ValidationError('Unsupported private document media type');
    const existing = this.sqlite
      .prepare('SELECT id FROM document WHERE sha256=? AND byte_length=? AND owner_id=?')
      .get(input.sha256, input.byteLength, principal.userId) as { id: string } | undefined;
    if (existing) return { id: existing.id, created: false };
    const duplicateContent = this.sqlite
      .prepare('SELECT id FROM document WHERE sha256=? AND byte_length=?')
      .get(input.sha256, input.byteLength) as { id: string } | undefined;
    if (duplicateContent)
      throw new ConflictError('Document content is already registered to another record');
    if (input.supersedesId) {
      const superseded = this.sqlite
        .prepare('SELECT project_id,owner_id,state FROM document WHERE id=?')
        .get(input.supersedesId) as
        | { project_id: string | null; owner_id: string; state: string }
        | undefined;
      if (
        !superseded ||
        superseded.state !== 'committed' ||
        superseded.owner_id !== principal.userId ||
        (input.projectId ?? null) !== superseded.project_id
      )
        throw new AccessDeniedError('Superseded document access required');
    }
    const safeFilename =
      input.originalFilename
        .replace(/[^A-Za-z0-9._ -]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180) || 'artifact';
    const id = newId();
    const timestamp = now();
    this.sqlite
      .prepare(
        `INSERT INTO document(
          id,project_id,owner_id,sha256,media_type,byte_length,state,storage_key,
          original_filename,description,sensitive,artifact_type,software_version,
          supersedes_id,created_at,updated_at,sensitivity,safe_filename,scan_status,
          artifact_classification,classification_provenance
        ) VALUES(?,?,?,?,?,?,'${malwareScanRequired() ? 'quarantined' : 'committed'}',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        input.projectId ?? null,
        principal.userId,
        input.sha256,
        input.mediaType,
        input.byteLength,
        input.storageKey,
        safeFilename,
        input.description?.trim() || null,
        input.sensitivity === 'sensitive' ? 1 : 0,
        assertText(input.artifactType, 'Artifact type', 100),
        input.softwareVersion?.trim() || null,
        input.supersedesId ?? null,
        timestamp,
        timestamp,
        input.sensitivity ?? 'internal',
        safeFilename,
        malwareScanRequired() ? 'pending' : 'not_scanned',
        artifactClassification,
        'native',
      );
    if (malwareScanRequired()) {
      this.enqueueDurableJob('document_scan', `document-scan:${id}`, { documentId: id }, timestamp);
    }
    this.audit(principal, 'document.commit', 'document', id, {
      projectId: input.projectId ?? null,
      artifactType: input.artifactType,
      byteLength: input.byteLength,
    });
    return { id, created: true };
  }

  listDocuments(principal: Principal, projectId?: string) {
    this.assertReadable(principal);
    const conditions: string[] = ["d.state='committed'", 'd.archived_at IS NULL'];
    const values: string[] = [];
    if (principal.role === 'worker' || principal.role === 'project_manager')
      conditions.push("d.artifact_classification <> 'finance'");
    if (projectId) {
      this.assertProjectObjectAccess(principal, projectId);
      conditions.push('d.project_id=?');
      values.push(projectId);
      if (principal.role === 'worker') {
        conditions.push('d.owner_id=?');
        values.push(principal.userId);
      }
    } else if (principal.role === 'worker') {
      conditions.push('d.owner_id=?');
      values.push(principal.userId);
      conditions.push(
        "(d.project_id IS NULL OR EXISTS (SELECT 1 FROM project_member pm_scope WHERE pm_scope.project_id=d.project_id AND pm_scope.user_id=? AND pm_scope.status='active' AND pm_scope.starts_on<=? AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=?)))",
      );
      values.push(principal.userId, today(), today());
    } else if (principal.role === 'project_manager') {
      const ids = [...principal.projectIds];
      if (!ids.length) return [];
      conditions.push(`d.project_id IN (${ids.map(() => '?').join(',')})`);
      values.push(...ids);
      conditions.push(
        "EXISTS (SELECT 1 FROM project_member pm_scope WHERE pm_scope.project_id=d.project_id AND pm_scope.user_id=? AND pm_scope.status='active' AND pm_scope.starts_on<=? AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=?))",
      );
      values.push(principal.userId, today(), today());
    }
    const documentColumns =
      principal.role === 'project_manager'
        ? 'd.id,d.project_id,d.owner_id,d.safe_filename,d.byte_length,d.artifact_type,d.sensitivity,d.created_at,p.project_number'
        : `d.id,d.project_id,d.owner_id,d.original_filename,d.safe_filename,d.media_type,
           d.byte_length,d.artifact_type,d.software_version,d.sensitivity,d.scan_status,
           d.created_at,p.project_number,u.name owner_name
           ${principal.role === 'owner_admin' ? `,d.supersedes_id,(${CORRECTABLE_PROJECT_DOCUMENT_SQL}) can_replace` : ''}`;
    const rows = this.sqlite
      .prepare(
        `SELECT ${documentColumns}
         FROM document d LEFT JOIN project p ON p.id=d.project_id JOIN user u ON u.id=d.owner_id
         WHERE ${conditions.join(' AND ')} ORDER BY d.created_at DESC LIMIT 500`,
      )
      .all(...values) as Record<string, unknown>[];
    return principal.role === 'project_manager'
      ? rows.map(({ owner_id, ...row }) => ({
          ...row,
          can_archive: owner_id === principal.userId,
        }))
      : rows;
  }

  /** Owner-only list of archived (bytes retained) committed documents, newest archive first. */
  listArchivedDocuments(principal: Principal, projectId?: string) {
    this.assertReadable(principal);
    if (principal.role !== 'owner_admin') return [];
    const conditions = ["d.state='committed'", 'd.archived_at IS NOT NULL'];
    const values: string[] = [];
    if (projectId) {
      conditions.push('d.project_id=?');
      values.push(projectId);
    }
    return this.sqlite
      .prepare(
        `SELECT d.id,d.project_id,d.owner_id,d.original_filename,d.safe_filename,d.media_type,
           d.byte_length,d.artifact_type,d.sensitivity,d.created_at,d.archived_at,
           p.project_number,u.name owner_name,a.name archived_by_name,
           (SELECT child.id FROM document child WHERE child.supersedes_id=d.id LIMIT 1) replacement_id
         FROM document d LEFT JOIN project p ON p.id=d.project_id JOIN user u ON u.id=d.owner_id
         LEFT JOIN user a ON a.id=d.archived_by
         WHERE ${conditions.join(' AND ')} ORDER BY d.archived_at DESC LIMIT 500`,
      )
      .all(...values) as Record<string, unknown>[];
  }

  submitExpense(
    principal: Principal,
    id: string,
    baseVersion: number,
    options: Readonly<{ onBehalfForInvoice?: boolean }> = {},
  ) {
    this.assertActive(principal);
    // Invoice preparation (owner decision 2026-11-17): Finance may submit on the worker's
    // behalf, only through the audited approvePendingForInvoice path.
    const financeOnBehalf =
      options.onBehalfForInvoice === true && principal.role === 'finance_admin';
    return this.transaction(() => {
      const scope = this.sqlite
        .prepare(
          'SELECT project_id,worker_id,spent_on,time_entry_id,category,approval_state,version,invoice_id,billing_state,billing_lock_id,receipt_required,receipt_document_id FROM expense WHERE id=?',
        )
        .get(id) as
        | {
            project_id: string;
            worker_id: string;
            spent_on: string;
            time_entry_id: string | null;
            category: string;
            approval_state: string;
            version: number;
            invoice_id: string | null;
            billing_state: string;
            billing_lock_id: string | null;
            receipt_required: number;
            receipt_document_id: string | null;
          }
        | undefined;
      if (!scope) throw new ValidationError('Expense not found');
      const delegated = principal.role === 'worker' && scope.worker_id !== principal.userId;
      if (delegated)
        this.assertRecordedCrewExpenseAccess(
          principal,
          id,
          scope.project_id,
          scope.worker_id,
          scope.spent_on,
        );
      else
        this.assertProjectObjectAccess(
          principal,
          scope.project_id,
          scope.spent_on,
          scope.worker_id,
        );
      // Finance submits only the correction drafts it created itself.
      const financeCorrection =
        principal.role === 'finance_admin' &&
        Boolean(
          this.sqlite
            .prepare(
              "SELECT 1 FROM record_correction_link WHERE record_type='expense' AND correction_id=? AND actor_user_id=? LIMIT 1",
            )
            .get(id, principal.userId),
        );
      // Owner decision 2026-11-30: a project manager sends the expenses he records for
      // someone on his own project (same scope as recording them: PM project + active
      // assignment on that day).
      const managerOnBehalf =
        principal.role === 'project_manager' &&
        scope.worker_id !== principal.userId &&
        this.managerRecorded(principal, 'expense', id);
      if (managerOnBehalf)
        this.assertDelegatedWorkerAccess(
          principal,
          scope.worker_id,
          scope.project_id,
          scope.spent_on,
        );
      if (
        scope.worker_id !== principal.userId &&
        principal.role !== 'owner_admin' &&
        !delegated &&
        !managerOnBehalf &&
        !financeCorrection &&
        !financeOnBehalf
      )
        throw new AccessDeniedError('Expense ownership required');
      if (financeCorrection || financeOnBehalf) this.assertLiveSession(principal);
      const linkedTime = this.sqlite
        .prepare(
          `SELECT t.id,t.project_id,t.worker_id,t.work_date,t.approval_state
          FROM operational_time_expense_request r
          JOIN time_entry t ON t.id=r.time_entry_id WHERE r.expense_id=? LIMIT 1`,
        )
        .get(id) as
        | {
            id: string;
            project_id: string;
            worker_id: string;
            work_date: string;
            approval_state: string;
          }
        | undefined;
      if (linkedTime) {
        if (linkedTime.approval_state === 'draft')
          throw new ConflictError('Submit the linked time draft before its meal expense');
        if (
          !['submitted', 'needs_changes', 'approved', 'locked'].includes(
            linkedTime.approval_state,
          ) ||
          scope.time_entry_id !== linkedTime.id ||
          scope.category !== 'meals' ||
          scope.project_id !== linkedTime.project_id ||
          scope.worker_id !== linkedTime.worker_id ||
          scope.spent_on !== linkedTime.work_date
        )
          throw new ConflictError('Linked time and meal no longer match for submission');
      }
      if (scope.invoice_id || scope.billing_state !== 'unlocked' || scope.billing_lock_id)
        throw new ConflictError('Expense locked before submission');
      if (scope.approval_state !== 'draft')
        throw new ConflictError('Expense is not a draft for submission');
      if (scope.receipt_required === 1 && !scope.receipt_document_id)
        throw new ConflictError('Expense receipt required for submission');
      if (scope.version !== baseVersion)
        throw new ConflictError('Expense changed before submission');
      const timestamp = now();
      const result = this.sqlite
        .prepare(
          "UPDATE expense SET approval_state='submitted',submitted_at=?,updated_at=?,version=version+1 WHERE id=? AND (worker_id=? OR ?='owner_admin' OR ?=1) AND approval_state='draft' AND version=? AND invoice_id IS NULL AND billing_state='unlocked' AND billing_lock_id IS NULL AND (receipt_required=0 OR receipt_document_id IS NOT NULL)",
        )
        .run(
          timestamp,
          timestamp,
          id,
          principal.userId,
          principal.role,
          delegated || managerOnBehalf || financeCorrection || financeOnBehalf ? 1 : 0,
          baseVersion,
        );
      if (result.changes !== 1) throw new ConflictError('Expense changed before submission');
      this.audit(principal, 'expense.submit', 'expense', id, {
        baseVersion,
        ...(options.onBehalfForInvoice
          ? { workerId: scope.worker_id, onBehalfOfWorker: true, origin: 'invoice_prep' }
          : {}),
      });
      return { id, version: baseVersion + 1 };
    });
  }

  private setDraftReimbursement(principal: Principal, id: string, choice: boolean | null) {
    if (!['owner_admin', 'finance_admin'].includes(principal.role))
      throw new AccessDeniedError('Finance access required to decide worker reimbursement');
    if (choice !== null && typeof choice !== 'boolean')
      throw new ValidationError('Invalid worker reimbursement decision');
    const row = this.sqlite.prepare('SELECT who_paid FROM expense WHERE id=?').get(id);
    if (choice && row?.who_paid !== 'worker')
      throw new ValidationError('Only an expense paid by the worker can be refunded to the worker');
    const saved = this.sqlite.prepare(`UPDATE expense SET reimbursement_override=?
      WHERE id=? AND approval_state='draft' AND invoice_id IS NULL AND reimbursed_at IS NULL
        AND commercial_classification_state='unclassified'`).run(choice === null ? null : Number(choice), id);
    if (saved.changes !== 1) throw new ConflictError('Expense changed or cannot be edited');
  }

  updateExpense(
    principal: Principal,
    input: Readonly<{
      id: string;
      version: number;
      spentOn?: string;
      occurredTimeLocal?: string | null;
      timeEntryId?: string | null;
      vendor?: string;
      category?: string;
      description?: string;
      amountMinor?: bigint;
      /**
       * Plan 02 section 11. Undefined: keep the stored quantity when the amount still equals
       * quantity x unit, else clear it. Null: a single amount. A number: amountMinor is the
       * total and must equal quantity x unitAmountMinor.
       */
      quantity?: number | null;
      unitAmountMinor?: bigint | null;
      reimburseWorker?: boolean | null;
      paymentMethod?: string;
      receiptDocumentId?: string;
    }>,
  ) {
    this.assertActive(principal);
    return this.transaction(() => {
      const current = this.sqlite
        .prepare(
          `SELECT project_id,worker_id,spent_on,time_entry_id,approval_state,invoice_id,billing_state,receipt_required,version,
                  CAST(amount_minor AS TEXT) amount_minor,quantity,CAST(unit_amount_minor AS TEXT) unit_amount_minor
           FROM expense WHERE id=?`,
        )
        .get(input.id) as
        | {
            project_id: string;
            worker_id: string;
            spent_on: string;
            time_entry_id: string | null;
            approval_state: string;
            invoice_id: string | null;
            billing_state: string;
            receipt_required: number;
            version: number;
            amount_minor: string;
            quantity: number | null;
            unit_amount_minor: string | null;
          }
        | undefined;
      if (!current) throw new ValidationError('Expense not found');
      const delegated = principal.role === 'worker' && current.worker_id !== principal.userId;
      const grantId = delegated
        ? this.assertRecordedCrewExpenseAccess(
            principal,
            input.id,
            current.project_id,
            current.worker_id,
            current.spent_on,
          )
        : null;
      if (!delegated)
        this.assertProjectObjectAccess(
          principal,
          current.project_id,
          String(current.spent_on),
          current.worker_id,
        );
      if (current.worker_id !== principal.userId && principal.role !== 'owner_admin' && !delegated)
        throw new AccessDeniedError('Expense ownership required');
      if (principal.role === 'owner_admin') this.assertLiveSession(principal);
      if (
        this.sqlite
          .prepare('SELECT 1 FROM operational_time_expense_request WHERE expense_id=? LIMIT 1')
          .get(input.id)
      )
        throw new ConflictError('Linked time and meal drafts must be withdrawn before editing');
      if (
        current.invoice_id ||
        current.billing_state !== 'unlocked' ||
        current.approval_state !== 'draft'
      )
        throw new ConflictError('Only an unlocked editable expense draft can change');
      if (
        this.sqlite
          .prepare(
            "SELECT 1 FROM record_correction_link WHERE record_type='expense' AND correction_id=? LIMIT 1",
          )
          .get(input.id)
      )
        throw new ConflictError('A linked correction draft cannot be edited');
      if (
        this.sqlite
          .prepare(
            'SELECT 1 FROM crew_shared_expense_allocation_group WHERE expense_id=? AND completed=1',
          )
          .get(input.id)
      )
        throw new ConflictError(
          'This receipt is allocated across crew shifts and cannot be edited. Create a documented correction instead.',
        );
      if (input.spentOn) {
        assertDate(input.spentOn, 'Expense date');
        if (delegated)
          this.assertRecordedCrewExpenseAccess(
            principal,
            input.id,
            current.project_id,
            current.worker_id,
            input.spentOn,
          );
        else
          this.assertProjectObjectAccess(
            principal,
            current.project_id,
            input.spentOn,
            current.worker_id,
          );
      }
      assertExpenseOccurrenceTime(input.occurredTimeLocal);
      assertExpenseTimeLink(
        this.sqlite,
        input.timeEntryId === undefined ? current.time_entry_id : input.timeEntryId,
        current.project_id,
        current.worker_id,
        input.spentOn ?? current.spent_on,
      );
      if (delegated)
        this.assertRecordedCrewExpenseTimeLink(
          principal,
          input.timeEntryId === undefined ? current.time_entry_id : input.timeEntryId,
          grantId!,
        );
      if (input.amountMinor !== undefined && input.amountMinor <= 0n)
        throw new ValidationError('Expense amount must be positive');
      if (input.receiptDocumentId) {
        const receipt = this.sqlite
          .prepare(
            "SELECT project_id FROM document WHERE id=? AND owner_id=? AND state='committed'",
          )
          .get(input.receiptDocumentId, principal.userId);
        if (!receipt) throw new AccessDeniedError('Committed owned receipt required');
        if (
          String((receipt as { project_id: string | null }).project_id ?? '') !== current.project_id
        )
          throw new AccessDeniedError('Receipt must belong to the expense project');
        if (findOtherLiveExpenseForReceipt(this.sqlite, input.receiptDocumentId, input.id))
          throw new ConflictError('This receipt is already attached to another expense');
      }
      const amountMinor = input.amountMinor === undefined ? null : safeInteger(input.amountMinor);
      const nextAmount = input.amountMinor ?? BigInt(current.amount_minor);
      let nextQuantity: { quantity: number; unitAmountMinor: bigint } | null;
      if (input.quantity !== undefined)
        nextQuantity = normalizeExpenseQuantity(
          nextAmount,
          input.quantity,
          input.quantity === null ? null : input.unitAmountMinor,
          QUANTITY_FORM_MAX,
        );
      else
        nextQuantity =
          current.quantity !== null &&
          current.unit_amount_minor !== null &&
          BigInt(current.quantity) * BigInt(current.unit_amount_minor) === nextAmount
            ? { quantity: current.quantity, unitAmountMinor: BigInt(current.unit_amount_minor) }
            : null;
      const vendor = input.vendor?.trim();
      if (vendor && vendor.length > 200)
        throw new ValidationError('Vendor must be 200 characters or fewer');
      const result = this.sqlite
        .prepare(
          `UPDATE expense SET spent_on=COALESCE(?,spent_on),
            occurred_time_local=CASE WHEN ?=1 THEN ? ELSE occurred_time_local END,
            time_entry_id=CASE WHEN ?=1 THEN ? ELSE time_entry_id END,
            vendor=CASE WHEN ?=1 THEN ? ELSE vendor END,
            category=COALESCE(?,category),description=COALESCE(?,description),
            amount_minor=COALESCE(?,amount_minor),quantity=?,unit_amount_minor=?,
            reimbursement_amount_minor=CASE
              WHEN ? IS NULL THEN reimbursement_amount_minor
              WHEN expense_policy_required=1 THEN NULL
              WHEN who_paid='worker'
                AND currency=(SELECT currency FROM project WHERE id=expense.project_id)
                THEN ?
              ELSE NULL
            END,
            payment_method=COALESCE(?,payment_method),
            receipt_document_id=COALESCE(?,receipt_document_id),updated_at=?,version=version+1
           WHERE id=? AND (worker_id=? OR ?='owner_admin' OR ?=1) AND version=? AND invoice_id IS NULL AND billing_state='unlocked'
             AND approval_state='draft' AND commercial_classification_state<>'classified'
             AND NOT EXISTS(SELECT 1 FROM record_correction_link l WHERE l.record_type='expense' AND l.correction_id=expense.id)`,
        )
        .run(
          input.spentOn ?? null,
          input.occurredTimeLocal === undefined ? 0 : 1,
          input.occurredTimeLocal ?? null,
          input.timeEntryId === undefined ? 0 : 1,
          input.timeEntryId ?? null,
          input.vendor === undefined ? 0 : 1,
          vendor ?? '',
          input.category?.trim() || null,
          input.description?.trim() || null,
          amountMinor,
          nextQuantity?.quantity ?? null,
          nextQuantity === null ? null : safeInteger(nextQuantity.unitAmountMinor),
          amountMinor,
          amountMinor,
          input.paymentMethod?.trim() || null,
          input.receiptDocumentId ?? null,
          now(),
          input.id,
          principal.userId,
          principal.role,
          delegated ? 1 : 0,
          input.version,
        );
      if (result.changes !== 1) throw new ConflictError('Expense changed or cannot be edited');
      if (input.reimburseWorker !== undefined)
        this.setDraftReimbursement(principal, input.id, input.reimburseWorker);
      this.audit(principal, 'expense.update', 'expense', input.id, { version: input.version,
        ...(input.reimburseWorker === undefined ? {} : { reimburseWorker: input.reimburseWorker }),
      });
      return { id: input.id, version: input.version + 1 };
    });
  }

  classifyExpenseCommercially(
    principal: Principal,
    input: ExpenseCommercialClassificationInput,
  ): ExpenseCommercialClassificationResult {
    if (
      this.sqlite
        .prepare(
          "SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND rcl.original_id=? AND correction.approval_state<>'rejected' LIMIT 1",
        )
        .get(input.expenseId)
    )
      throw new ConflictError('Superseded expense requires classification on its correction');
    return this.expenseClassifications.classifyExpenseCommercially(principal, input);
  }

  operationalApproveExpense(
    principal: Principal,
    id: string,
    decision: 'approved' | 'needs_changes' | 'rejected',
    reason?: string,
    options: OwnerExpenseApprovalOptions = {},
  ): { ownerClassification: OwnerApprovalClassificationOutcome | null } {
    this.assertOperationalApprovalRole(principal, decision);
    return this.decideOperationalExpense(principal, id, decision, reason, options);
  }

  /**
   * Plan 02 section 10: "Pay the per diem" / "Pay the claim instead" on a claim the per diem
   * covers, after it was approved (until then an approved claim stands as the payment).
   */
  chooseClaimCover(principal: Principal, id: string, choice: ClaimCoverChoice) {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin')
      throw new AccessDeniedError('Only the owner chooses how a covered claim is paid');
    this.assertLiveSession(principal);
    this.transaction(() => {
      const row = this.sqlite.prepare('SELECT project_id FROM expense WHERE id=?').get(id) as
        | { project_id: string }
        | undefined;
      if (!row) throw new ValidationError('Expense not found');
      this.assertOperationalReviewer(principal, row.project_id);
      applyClaimCoverChoice(this.sqlite, principal, id, choice);
    });
  }

  private decideOperationalExpense(
    principal: Principal,
    id: string,
    decision: 'approved' | 'needs_changes' | 'rejected',
    reason?: string,
    options: OwnerExpenseApprovalOptions = {},
  ): { ownerClassification: OwnerApprovalClassificationOutcome | null } {
    this.assertActive(principal);
    const reviewReason = reason?.trim() || undefined;
    if (
      (options.confirmation || options.claimCover) &&
      (principal.role !== 'owner_admin' || decision !== 'approved')
    )
      throw new AccessDeniedError('Only the owner confirms a rate or a claim cover on approval');
    return this.transaction(() => {
      if (principal.role === 'owner_admin' && decision === 'approved')
        this.assertCombinedApprovalOwner(principal);
      const row = this.sqlite
        .prepare('SELECT project_id,approval_state,version FROM expense WHERE id=?')
        .get(id) as { project_id: string; approval_state: string; version: number } | undefined;
      if (!row) throw new ValidationError('Expense not found');
      this.assertOperationalReviewer(principal, row.project_id);
      if (row.approval_state !== 'submitted') throw new ConflictError('Expense is not submitted');
      this.assertProposalReviewer(principal, 'expense', id);
      const timestamp = now();
      const changed = this.sqlite
        .prepare(
          "UPDATE expense SET approval_state=?,approved_by=?,approved_at=?,updated_at=?,version=version+1 WHERE id=? AND approval_state='submitted' AND version=?",
        )
        .run(
          decision,
          decision === 'approved' ? principal.userId : null,
          decision === 'approved' ? timestamp : null,
          timestamp,
          id,
          row.version,
        );
      if (changed.changes !== 1) throw new ConflictError('Expense changed before approval');
      this.sqlite
        .prepare(
          'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(
          newId(),
          'expense',
          id,
          row.approval_state,
          decision,
          principal.userId,
          reviewReason ?? null,
          timestamp,
        );
      this.audit(principal, `expense.${decision}`, 'expense', id, {
        reason: reviewReason ?? null,
      });
      this.notifyPmApproval(principal, decision, 'expense', id);
      if (principal.role !== 'owner_admin' || decision !== 'approved')
        return { ownerClassification: null };
      // Owner approval is also the financial review (call 2026-12-04, items 8 and 10): the
      // expense is classified from the person's expense policy in this same transaction,
      // A foreign receipt is converted at the ECB rate the owner confirmed in the approval
      // dialog (plan 04 section 7.2); without it the expense is approved and stays
      // unclassified. The claim cover choice (plan 02 section 10) is applied first so the
      // worker refund follows it.
      if (options.claimCover)
        applyClaimCoverChoice(this.sqlite, principal, id, options.claimCover);
      const ownerClassification = classifyOnOwnerApproval(
        this.sqlite,
        principal,
        id,
        (actor, input) => this.classifyExpenseCommercially(actor, input),
        options.confirmation ?? null,
      );
      if (
        !acceptOwnerFinanceApproval(
          this.sqlite,
          principal,
          'expense',
          id,
          'operational_approval',
          principal.userId,
          ownerClassification,
        )
      )
        throw new ConflictError('Approved, classified, unlocked expense required');
      return { ownerClassification };
    });
  }

  financeApproveExpense(principal: Principal, id: string) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    const timestamp = now();
    const result = this.sqlite
      .prepare(
        "UPDATE expense SET finance_approved_by=?,finance_approved_at=?,updated_at=?,version=version+1 WHERE id=? AND approval_state='approved' AND finance_approved_at IS NULL AND invoice_id IS NULL AND billing_state='unlocked' AND commercial_classification_state='classified' AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND rcl.original_id=expense.id AND correction.approval_state<>'rejected')",
      )
      .run(principal.userId, timestamp, timestamp, id);
    if (result.changes !== 1)
      throw new ConflictError('Approved, classified, unlocked expense required');
    this.audit(principal, 'expense.finance_approve', 'expense', id, {});
  }

  createCompensationRule(
    principal: Principal,
    input: {
      workerId: string;
      projectId?: string;
      currency: Currency;
      rateMinor: bigint;
      rateBasis: 'hourly' | 'daily';
      dailyGuaranteeMinutes?: number;
      effectiveFrom: string;
    },
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    const id = newId();
    const timestamp = now();
    this.sqlite
      .prepare(
        'INSERT INTO compensation_rule(id,worker_id,project_id,currency,rate_minor,rate_basis,daily_guarantee_minutes,worker_visible,effective_from,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(
        id,
        input.workerId,
        input.projectId ?? null,
        input.currency,
        safeInteger(input.rateMinor),
        input.rateBasis,
        input.dailyGuaranteeMinutes ?? null,
        1,
        input.effectiveFrom,
        timestamp,
        timestamp,
      );
    this.audit(principal, 'compensation_rule.create', 'compensation_rule', id, {
      workerId: input.workerId,
      projectId: input.projectId ?? null,
      currency: input.currency,
      rateMinor: String(input.rateMinor),
      rateBasis: input.rateBasis,
      effectiveFrom: input.effectiveFrom,
    });
    return { id };
  }

  createClientLaborRate(
    principal: Principal,
    input: {
      projectId: string;
      workerId?: string;
      category?: string;
      currency: Currency;
      hourlyRateMinor: bigint;
      effectiveFrom: string;
    },
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    const id = newId();
    const timestamp = now();
    this.sqlite
      .prepare(
        'INSERT INTO client_labor_rate(id,project_id,worker_id,category,currency,hourly_rate_minor,effective_from,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
      )
      .run(
        id,
        input.projectId,
        input.workerId ?? null,
        input.category ?? null,
        input.currency,
        safeInteger(input.hourlyRateMinor),
        input.effectiveFrom,
        timestamp,
        timestamp,
      );
    this.audit(principal, 'client_rate.create', 'client_labor_rate', id, {
      projectId: input.projectId,
    });
    return { id };
  }

  createInternalCostRule(
    principal: Principal,
    input: {
      workerId: string;
      projectId?: string;
      currency: Currency;
      hourlyRateMinor: bigint;
      effectiveFrom: string;
    },
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    const id = newId();
    const timestamp = now();
    this.sqlite
      .prepare(
        'INSERT INTO internal_cost_rule(id,worker_id,project_id,currency,hourly_rate_minor,effective_from,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
      )
      .run(
        id,
        input.workerId,
        input.projectId ?? null,
        input.currency,
        safeInteger(input.hourlyRateMinor),
        input.effectiveFrom,
        timestamp,
        timestamp,
      );
    this.audit(principal, 'internal_cost.create', 'internal_cost_rule', id, {
      workerId: input.workerId,
    });
    return { id };
  }

  createLegalEntity(
    principal: Principal,
    input: {
      code: string;
      legalName: string;
      currency: Currency;
      billingAddress: string;
      companyIdentifiers?: string;
    },
  ) {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin') throw new AccessDeniedError('Owner role required');
    const code = assertText(input.code, 'Legal entity code', 40).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]*$/.test(code))
      throw new ValidationError('Legal entity code may contain only letters, numbers, _ and -');
    const legalName = assertText(input.legalName, 'Legal entity name', 300);
    const billingAddress = assertText(input.billingAddress, 'Billing address', 2000);
    const companyIdentifiers = input.companyIdentifiers?.trim() ?? '';
    if (companyIdentifiers.length > 1000)
      throw new ValidationError('Tax or registration identifier is too long');
    const id = newId();
    const timestamp = now();
    try {
      this.sqlite
        .prepare(
          'INSERT INTO legal_entity(id,code,legal_name,currency,billing_address,company_identifiers,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(
          id,
          code,
          legalName,
          input.currency,
          billingAddress,
          companyIdentifiers,
          timestamp,
          timestamp,
        );
    } catch (error) {
      if (error instanceof Error && /UNIQUE/i.test(error.message))
        throw new ConflictError('Legal entity code already exists');
      throw error;
    }
    this.audit(principal, 'legal_entity.create', 'legal_entity', id, { code: input.code });
    return { id };
  }

  /**
   * Owner request 2026-12-04: the same company invoices in any currency. An issuer has one
   * currency (project, accounting-pack and number guards depend on it), so another currency is
   * a copy of the issuer: same legal name, address, identifiers, bank and contact details, its
   * own currency and its own numbering (separate sequence per currency). The source issuer is
   * not changed.
   */
  addLegalEntityCurrency(
    principal: Principal,
    input: { sourceLegalEntityId: string; currency: Currency; code?: string },
  ): {
    id: string;
    code: string;
    copiedNumberPolicies: number;
    /** N1: the copy is born ready when the source issuer has a canonical revision. */
    ready: boolean;
    /** Plan 04 1.4: the company group shared by the source and the copy. */
    issuerGroupId: string | null;
  } {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin') throw new AccessDeniedError('Owner role required');
    this.assertLiveSession(principal);
    if (!isCurrency(input.currency)) throw new ValidationError('Choose a supported currency');
    return this.transaction(() => {
      const source = this.sqlite
        .prepare(
          `SELECT id,code,legal_name,currency,billing_address,company_identifiers
             FROM legal_entity WHERE id=? AND status='active'`,
        )
        .get(input.sourceLegalEntityId) as
        | {
            id: string;
            code: string;
            legal_name: string;
            currency: string;
            billing_address: string;
            company_identifiers: string;
          }
        | undefined;
      if (!source) throw new ValidationError('Active invoice issuer not found');
      if (source.currency === input.currency)
        throw new ValidationError(`This issuer already invoices in ${input.currency}`);
      const existing = this.sqlite
        .prepare(
          `SELECT code FROM legal_entity WHERE status='active' AND currency=?
             AND lower(trim(legal_name))=lower(trim(?)) LIMIT 1`,
        )
        .get(input.currency, source.legal_name) as { code: string } | undefined;
      if (existing)
        throw new ConflictError(
          `${source.legal_name} already invoices in ${input.currency} (issuer ${existing.code})`,
        );
      const code = (input.code?.trim() || `${source.code}-${input.currency}`).toUpperCase();
      if (code.length > 40 || !/^[A-Z0-9][A-Z0-9_-]*$/.test(code))
        throw new ValidationError('Legal entity code may contain only letters, numbers, _ and -');
      const id = newId();
      const timestamp = now();
      try {
        this.sqlite
          .prepare(
            'INSERT INTO legal_entity(id,code,legal_name,currency,billing_address,company_identifiers,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
          )
          .run(
            id,
            code,
            source.legal_name,
            input.currency,
            source.billing_address,
            source.company_identifiers,
            timestamp,
            timestamp,
          );
      } catch (error) {
        if (error instanceof Error && /UNIQUE/i.test(error.message))
          throw new ConflictError('Legal entity code already exists');
        throw error;
      }
      // Owner decision 2026-12-04: the same bank account receives every currency, so bank and
      // contact details carry over unchanged; the owner can still edit them per currency.
      const settings = this.sqlite
        .prepare(
          `INSERT INTO issuer_document_settings(tenant_id,deployment_id,legal_entity_id,currency,
             bank_swift_number,bank_account_number,bank_name,beneficiary,company_division,
             company_phone,company_email,company_website,bank_ach_routing_number,
             bank_wire_routing_number,bank_swift_eur,version,created_at,updated_at,updated_by)
           SELECT tenant_id,deployment_id,?,?,bank_swift_number,bank_account_number,bank_name,
                  beneficiary,company_division,company_phone,company_email,company_website,
                  bank_ach_routing_number,bank_wire_routing_number,bank_swift_eur,1,?,?,?
             FROM issuer_document_settings WHERE legal_entity_id=? AND currency=?`,
        )
        .run(
          id,
          input.currency,
          timestamp,
          timestamp,
          principal.userId,
          source.id,
          source.currency,
        );
      // Owner decision 2026-12-04: numbering is not separate per currency. Client/project
      // numbers (CP-<client>-<NNN>) count per project whatever the issuer, so that policy is
      // copied unchanged. A prefix/year policy counts per issuer: a copy with the same prefix
      // would produce numbers already used, so it is not copied and the owner sets numbering.
      const today = timestamp.slice(0, 10);
      const policies = this.sqlite
        .prepare(
          `SELECT id,prefix,digits,effective_from,effective_to,accountant_approved_at,
                  ${invoiceNumberFormatColumn(this.sqlite)}
             FROM invoice_number_policy WHERE legal_entity_id=? AND accountant_approved_at IS NOT NULL
              AND (effective_to IS NULL OR effective_to>=?)`,
        )
        .all(source.id, today)
        .filter(
          (policy) =>
            (policy as { number_format: string }).number_format === 'client_project_sequence',
        ) as Array<{
        id: string;
        prefix: string;
        digits: number;
        effective_from: string;
        effective_to: string | null;
        accountant_approved_at: string;
        number_format: string;
      }>;
      for (const policy of policies) {
        const prefix = policy.prefix;
        this.sqlite
          .prepare(
            invoiceNumberFormatColumn(this.sqlite) === 'number_format'
              ? 'INSERT INTO invoice_number_policy(id,legal_entity_id,prefix,digits,effective_from,effective_to,accountant_approved_at,created_at,updated_at,number_format) VALUES(?,?,?,?,?,?,?,?,?,?)'
              : 'INSERT INTO invoice_number_policy(id,legal_entity_id,prefix,digits,effective_from,effective_to,accountant_approved_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
          )
          .run(
            newId(),
            id,
            prefix,
            policy.digits,
            policy.effective_from,
            policy.effective_to,
            policy.accountant_approved_at,
            timestamp,
            timestamp,
            ...(invoiceNumberFormatColumn(this.sqlite) === 'number_format'
              ? [policy.number_format]
              : []),
          );
      }
      // Recorded as the reviewed issuer-creation action, with where the copy came from.
      this.audit(principal, 'legal_entity.create', 'legal_entity', id, {
        code,
        addedCurrencyCopy: true,
        currency: input.currency,
        sourceLegalEntityId: source.id,
        sourceCode: source.code,
        sourceCurrency: source.currency,
        copiedContactSettings: Number(settings.changes) > 0,
        copiedNumberPolicyIds: policies.map((policy) => policy.id),
      });
      // Plan 04 1.4: the copy is the same company as its source, explicitly (never by name).
      const group = groupCurrencyCopy(this.sqlite, principal, {
        sourceLegalEntityId: source.id,
        copyLegalEntityId: id,
      });
      // N1: the copy gets its canonical revision and bridge from the source issuer's identity
      // (named in the audit event above), so it can issue without a separate setup step.
      const readiness = ensureIssuerReady(this.sqlite, principal, {
        legalEntityId: id,
        sourceLegalEntityId: source.id,
      });
      return {
        id,
        code,
        copiedNumberPolicies: policies.length,
        ready: readiness.status === 'ready',
        issuerGroupId: group.issuerGroupId,
      };
    });
  }

  /**
   * Plan 04 1.4: owner marks an issuer as the same company as another issuer (joins its group)
   * or, with null, as its own company again. Audited as `legal_entity.group_set`.
   */
  setLegalEntityGroup(
    principal: Principal,
    input: { legalEntityId: string; sameCompanyAsLegalEntityId: string | null },
  ) {
    return setIssuerGroup(this.sqlite, principal, input);
  }

  createInvoiceNumberPolicy(
    principal: Principal,
    input: {
      legalEntityId: string;
      prefix: string;
      digits: number;
      effectiveFrom: string;
      accountantApprovedAt: string;
      numberFormat?: string;
    },
  ) {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin') throw new AccessDeniedError('Owner role required');
    const numberFormat = input.numberFormat ?? 'prefix_year_sequence';
    if (!isInvoiceNumberFormat(numberFormat))
      throw new ValidationError('Choose a supported invoice-number format');
    assertDate(input.effectiveFrom, 'Invoice-number policy effective date');
    if (!/^\S{1,30}$/.test(input.prefix.trim()))
      throw new ValidationError('Invoice-number prefix must be 1–30 non-space characters');
    if (!Number.isInteger(input.digits) || input.digits < 4 || input.digits > 10)
      throw new ValidationError('Invoice-number digits must be between 4 and 10');
    if (Number.isNaN(Date.parse(input.accountantApprovedAt)))
      throw new ValidationError('Accountant approval timestamp is invalid');
    return this.transaction(() => {
      this.activeLegalEntity(input.legalEntityId, 'invoice numbering');
      const id = newId();
      const timestamp = now();
      this.sqlite
        .prepare(
          invoiceNumberFormatColumn(this.sqlite) === 'number_format'
            ? 'INSERT INTO invoice_number_policy(id,legal_entity_id,prefix,digits,effective_from,accountant_approved_at,created_at,updated_at,number_format) VALUES(?,?,?,?,?,?,?,?,?)'
            : 'INSERT INTO invoice_number_policy(id,legal_entity_id,prefix,digits,effective_from,accountant_approved_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(
          id,
          input.legalEntityId,
          input.prefix.trim(),
          input.digits,
          input.effectiveFrom,
          input.accountantApprovedAt,
          timestamp,
          timestamp,
          ...(invoiceNumberFormatColumn(this.sqlite) === 'number_format' ? [numberFormat] : []),
        );
      this.audit(principal, 'invoice_policy.create', 'invoice_number_policy', id, {
        numberFormat,
      });
      return { id };
    });
  }

  createTaxProfile(
    principal: Principal,
    input: {
      legalEntityId?: string;
      name: string;
      currency: Currency;
      effectiveFrom: string;
      components: readonly { name: string; basisPoints: number; compound?: boolean }[];
    },
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    assertDate(input.effectiveFrom, 'Tax profile effective date');
    const name = assertText(input.name, 'Tax profile name', 160);
    if (!input.components.length)
      throw new ValidationError('At least one tax component is required');
    for (const component of input.components) {
      assertText(component.name, 'Tax component name', 160);
      if (
        !Number.isInteger(component.basisPoints) ||
        component.basisPoints < 0 ||
        component.basisPoints > 100_000
      )
        throw new ValidationError('Tax component basis points must be between 0 and 100000');
    }
    return this.transaction(() => {
      if (input.legalEntityId) {
        const legalEntity = this.activeLegalEntity(input.legalEntityId, 'new tax profiles');
        if (legalEntity.currency !== input.currency)
          throw new ValidationError('Tax profile currency must match the legal entity currency');
      }
      const id = newId();
      const timestamp = now();
      this.sqlite
        .prepare(
          "INSERT INTO tax_profile(id,name,currency,effective_from,version,legal_entity_id,status) VALUES(?,?,?,?,1,?,'active')",
        )
        .run(id, name, input.currency, input.effectiveFrom, input.legalEntityId ?? null);
      input.components.forEach((component, index) => {
        this.sqlite
          .prepare(
            'INSERT INTO tax_component(id,tax_profile_id,name,basis_points,calculation_order,compound) VALUES(?,?,?,?,?,?)',
          )
          .run(
            newId(),
            id,
            assertText(component.name, 'Tax component name', 160),
            component.basisPoints,
            index,
            component.compound ? 1 : 0,
          );
      });
      this.audit(principal, 'tax_profile.create', 'tax_profile', id, {
        componentCount: input.components.length,
        timestamp,
      });
      return { id };
    });
  }

  createBillingRule(
    principal: Principal,
    input: {
      projectId: string;
      legalEntityId: string;
      streamType: 'labor' | 'expense' | 'milestone' | 'other';
      includeExpenses?: boolean;
      cadenceType: string;
      anchorDate?: string;
      taxProfileId?: string;
      currency: Currency;
      effectiveFrom: string;
      templateId?: string;
      recipientEmail?: string;
      paymentTermsDays?: number;
      pastDueNotice?: string;
      poNumberOverride?: string;
      semiMonthlyRule?: string;
      groupingMode?: string;
      fixedAmountMinor?: bigint;
      includedMinutes?: number;
      monthlyCutoffDay?: number;
      autoGenerateDraft?: boolean;
      billingContactId?: string;
    },
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    const pastDueNotice = String(input.pastDueNotice ?? '').trim();
    if (pastDueNotice.length > 2000) throw new ValidationError('Past due notice is too long');
    const templateId = controlledInvoiceTemplateId(input.templateId, input.streamType);
    if (input.includeExpenses && input.streamType !== 'labor')
      throw new ValidationError('Expenses can only be included in a labor billing stream');
    const cadence = input.cadenceType === 'fourteen_day' ? 'every_14_days' : input.cadenceType;
    if (
      ![
        'weekly',
        'every_14_days',
        'semi_monthly',
        'monthly',
        'custom',
        'milestone',
        'manual',
      ].includes(cadence)
    )
      throw new ValidationError('Unsupported billing cadence');
    assertDate(input.effectiveFrom, 'Effective date');
    if (input.anchorDate) assertDate(input.anchorDate, 'Anchor date');
    if (cadence === 'every_14_days' && !input.anchorDate)
      throw new ValidationError('Every 14 days requires an anchor date');
    if (
      input.monthlyCutoffDay !== undefined &&
      (!Number.isInteger(input.monthlyCutoffDay) ||
        input.monthlyCutoffDay < 1 ||
        input.monthlyCutoffDay > 28)
    )
      throw new ValidationError('Monthly cutoff day must be between 1 and 28');
    if (input.fixedAmountMinor !== undefined && input.fixedAmountMinor < 0n)
      throw new ValidationError('Fixed billing amount cannot be negative');
    if (
      input.includedMinutes !== undefined &&
      (!Number.isInteger(input.includedMinutes) || input.includedMinutes < 0)
    )
      throw new ValidationError('Included billing minutes must be a non-negative integer');
    if (
      cadence === 'semi_monthly' &&
      !['1_15_16_end', '1_15', '16_end'].includes(input.semiMonthlyRule ?? '1_15_16_end')
    )
      throw new ValidationError('Semi-monthly split is invalid');
    const project = this.sqlite
      .prepare('SELECT currency FROM project WHERE id=?')
      .get(input.projectId) as { currency: Currency } | undefined;
    if (!project) throw new ValidationError('Project not found');
    if (project.currency !== input.currency)
      throw new ValidationError('Billing currency must match the project currency');
    const legalEntity = this.activeLegalEntity(input.legalEntityId);
    if (legalEntity.currency !== input.currency)
      throw new ValidationError('Billing currency must match the legal entity currency');
    const taxProfile = input.taxProfileId
      ? (this.sqlite
          .prepare('SELECT currency,status,legal_entity_id FROM tax_profile WHERE id=?')
          .get(input.taxProfileId) as
          | { currency: Currency; status: string; legal_entity_id: string | null }
          | undefined)
      : undefined;
    if (input.taxProfileId && (!taxProfile || taxProfile.status !== 'active'))
      throw new ValidationError('Active tax profile not found');
    if (taxProfile?.legal_entity_id && taxProfile.legal_entity_id !== input.legalEntityId)
      throw new ValidationError('Tax profile belongs to a different legal entity');
    if (taxProfile && taxProfile.currency !== input.currency)
      throw new ValidationError('Billing currency must match the tax profile currency');
    if (input.billingContactId) {
      const contact = this.sqlite
        .prepare(
          'SELECT 1 FROM client_contact cc JOIN project p ON p.client_id=cc.client_id WHERE cc.id=? AND p.id=?',
        )
        .get(input.billingContactId, input.projectId);
      if (!contact)
        throw new ValidationError('Billing contact is not assigned to this project client');
    }
    const paymentTermsDays = input.paymentTermsDays ?? 30;
    if (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 365)
      throw new ValidationError('Payment terms are invalid');
    return this.transaction(() => {
      const activeEntity = this.activeLegalEntity(input.legalEntityId);
      if (activeEntity.currency !== input.currency)
        throw new ValidationError('Billing currency must match the legal entity currency');
      const activeTaxProfile = input.taxProfileId
        ? (this.sqlite
            .prepare('SELECT currency,status,legal_entity_id FROM tax_profile WHERE id=?')
            .get(input.taxProfileId) as
            | { currency: Currency; status: string; legal_entity_id: string | null }
            | undefined)
        : undefined;
      if (
        input.taxProfileId &&
        (!activeTaxProfile ||
          activeTaxProfile.status !== 'active' ||
          activeTaxProfile.currency !== input.currency ||
          (activeTaxProfile.legal_entity_id !== null &&
            activeTaxProfile.legal_entity_id !== input.legalEntityId))
      )
        throw new ValidationError('Active tax profile matching the billing entity is required');
      const successorConflict = this.sqlite
        .prepare(
          `SELECT id FROM billing_rule
            WHERE project_id=? AND stream_type=? AND enabled=1 AND effective_from>=?
            LIMIT 1`,
        )
        .get(input.projectId, input.streamType, input.effectiveFrom) as { id: string } | undefined;
      if (successorConflict)
        throw new ValidationError(
          'A billing stream already starts on or after this effective date. Choose a later date or manage the existing successor.',
        );
      if (
        input.streamType === 'expense' ||
        (input.streamType === 'labor' && input.includeExpenses)
      ) {
        const conflictingMode = this.sqlite
          .prepare(
            `SELECT id FROM billing_rule WHERE project_id=? AND enabled=1
               AND ((?='labor' AND stream_type='expense')
                 OR (?='expense' AND stream_type='labor' AND include_expenses=1))
               AND (effective_to IS NULL OR effective_to>=?) LIMIT 1`,
          )
          .get(input.projectId, input.streamType, input.streamType, input.effectiveFrom);
        if (conflictingMode)
          throw new ValidationError(
            'Combined labor and separate expense billing rules cannot overlap',
          );
      }
      const predecessor = this.sqlite
        .prepare(
          `SELECT id,effective_from,effective_to FROM billing_rule
            WHERE project_id=? AND stream_type=? AND enabled=1 AND effective_from<?
              AND (effective_to IS NULL OR effective_to>=?)
            ORDER BY effective_from DESC LIMIT 1`,
        )
        .get(input.projectId, input.streamType, input.effectiveFrom, input.effectiveFrom) as
        | { id: string; effective_from: string; effective_to: string | null }
        | undefined;
      const id = newId();
      const timestamp = now();
      if (predecessor) {
        this.sqlite
          .prepare(
            'UPDATE billing_rule SET effective_to=?,updated_at=?,version=version+1 WHERE id=?',
          )
          .run(shiftIsoDate(input.effectiveFrom, -1), timestamp, predecessor.id);
      }
      this.sqlite
        .prepare(
          'INSERT INTO billing_rule(id,project_id,legal_entity_id,stream_type,enabled,cadence_type,anchor_date,tax_profile_id,currency,auto_generate_draft,auto_issue,auto_send,effective_from,created_at,updated_at,template_id,recipient_email,billing_contact_id,payment_terms_days,po_number_override,semi_monthly_rule,grouping_mode,fixed_amount_minor,included_minutes,monthly_cutoff_day,include_expenses,past_due_notice) VALUES(?,?,?,?,1,?,?,?,?,?,0,0,?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?)',
        )
        .run(
          id,
          input.projectId,
          input.legalEntityId,
          input.streamType,
          cadence,
          input.anchorDate ?? null,
          input.taxProfileId || null,
          input.currency,
          input.autoGenerateDraft ? 1 : 0,
          input.effectiveFrom,
          timestamp,
          timestamp,
          templateId,
          input.recipientEmail || null,
          input.billingContactId || null,
          paymentTermsDays,
          input.poNumberOverride || null,
          input.semiMonthlyRule ?? '1_15_16_end',
          input.groupingMode ?? 'summary',
          input.fixedAmountMinor === undefined ? null : safeInteger(input.fixedAmountMinor),
          input.includedMinutes ?? null,
          input.monthlyCutoffDay ?? null,
          input.includeExpenses ? 1 : 0,
          pastDueNotice,
        );
      this.audit(principal, 'billing_rule.create', 'billing_rule', id, {
        streamType: input.streamType,
        effectiveFrom: input.effectiveFrom,
        predecessorRuleId: predecessor?.id ?? null,
      });
      return { id };
    });
  }

  listLegalEntities(principal: Principal) {
    this.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    return this.sqlite
      .prepare(
        "SELECT id,code,legal_name,currency,billing_address,company_identifiers,status,issuer_group_id FROM legal_entity WHERE status='active' ORDER BY code",
      )
      .all()
      .map((row) => ({
        ...row,
        document_settings: readIssuerDocumentSettings(
          this.sqlite,
          String(row.id),
          String(row.currency),
        ),
        /** Bank details saved for invoices printed in another currency (per-invoice FX). */
        other_currency_settings: listIssuerOtherCurrencySettings(this.sqlite, String(row.id)),
        /** N1: false = no canonical revision/bridge yet; "Finish setup" makes it ready. */
        issuer_ready: issuerHasCanonicalRevision(this.sqlite, String(row.id)),
      }));
  }

  listIssuerDocumentSettings(principal: Principal) {
    return this.listLegalEntities(principal).map((row) => row.document_settings);
  }

  updateIssuerDocumentSettings(principal: Principal, input: unknown) {
    return persistIssuerDocumentSettings(this.sqlite, principal, input, {
      access: AccessDeniedError,
      conflict: ConflictError,
      validation: ValidationError,
    });
  }

  listTaxProfiles(principal: Principal) {
    this.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    // Preserve the existing read-only Auditor projection. Component metadata
    // supports the Owner/Finance configuration directory only.
    if (!canManageBilling(principal))
      return this.sqlite
        .prepare(
          "SELECT tp.id,tp.name,tp.currency,tp.effective_from,tp.legal_entity_id,tp.status,le.code legal_entity_code FROM tax_profile tp LEFT JOIN legal_entity le ON le.id=tp.legal_entity_id WHERE tp.status='active' AND (tp.legal_entity_id IS NULL OR le.status='active') ORDER BY tp.name",
        )
        .all();
    return this.sqlite
      .prepare(
        `SELECT tp.id,tp.name,tp.currency,tp.effective_from,tp.legal_entity_id,tp.status,
                le.code legal_entity_code,
                (SELECT json_group_array(json_object(
                   'name',component.name,'basisPoints',CAST(component.basis_points AS TEXT),
                   'compound',component.compound
                 )) FROM (
                   SELECT name,basis_points,compound FROM tax_component
                    WHERE tax_profile_id=tp.id ORDER BY calculation_order,id
                 ) component) components_json
           FROM tax_profile tp LEFT JOIN legal_entity le ON le.id=tp.legal_entity_id
          WHERE tp.status='active' AND (tp.legal_entity_id IS NULL OR le.status='active')
          ORDER BY tp.name`,
      )
      .all();
  }

  private effectiveBillingTimePolicy(
    projectId: string,
    workDate: string,
  ): EffectiveBillingTimePolicy | null {
    return this.memoizedRead(`policy\u0000${projectId}\u0000${workDate}`, () =>
      this.readBillingTimePolicy(projectId, workDate),
    );
  }

  private readBillingTimePolicy(projectId: string, workDate: string): EffectiveBillingTimePolicy | null {
    const row = readStatement(
        this.sqlite,
        `SELECT id,overtime_enabled,overtime_threshold_minutes,travel_client_billable,
                weekly_overtime_threshold_minutes,week_start_day,double_time_weekdays,
                double_time_multiplier_bps,client_overtime_method,client_overtime_multiplier_bps,
                client_overtime_rate_minor
         FROM ${datedPolicyTable(this.sqlite)}
         WHERE project_id=? AND effective_from<=?
           AND (effective_to IS NULL OR effective_to>=?)
         ORDER BY effective_from DESC,version DESC,id DESC LIMIT 1`,
      )
      .get(projectId, workDate, workDate) as
      | {
          id: string;
          overtime_enabled: number;
          overtime_threshold_minutes: number | null;
          travel_client_billable: number;
          weekly_overtime_threshold_minutes: number | null;
          week_start_day: number;
          double_time_weekdays: number;
          double_time_multiplier_bps: number | null;
          client_overtime_method: 'rate_card' | 'multiplier' | 'fixed_rate';
          client_overtime_multiplier_bps: number | null;
          client_overtime_rate_minor: number | null;
        }
      | undefined;
    return row
      ? {
          id: row.id,
          overtimeEnabled: row.overtime_enabled === 1,
          overtimeThresholdMinutes: row.overtime_threshold_minutes,
          travelClientBillable: row.travel_client_billable === 1,
          weeklyThresholdMinutes: row.weekly_overtime_threshold_minutes,
          weekStartDay: row.week_start_day,
          doubleTimeWeekdays: row.double_time_weekdays,
          doubleTimeMultiplierBps: row.double_time_multiplier_bps,
          clientOvertimeMethod: row.client_overtime_method,
          clientOvertimeMultiplierBps: row.client_overtime_multiplier_bps,
          clientOvertimeRateMinor: row.client_overtime_rate_minor,
        }
      : null;
  }

  /** Policy lookups are per date; one billing pass reads each date once. */
  private billingTimePolicyCache(projectId: string) {
    const cache = new Map<string, EffectiveBillingTimePolicy | null>();
    return (workDate: string) => {
      if (!cache.has(workDate)) cache.set(workDate, this.effectiveBillingTimePolicy(projectId, workDate));
      return cache.get(workDate) ?? null;
    };
  }

  /**
   * Produce an ephemeral commercial view of immutable operational time. The
   * original row remains the invoice source even when threshold derivation
   * creates two invoice-line slices.
   */
  /** Selected hours keep their actual work dates, including their original weekly overtime context. */
  private selectedTimeRange(
    projectId: string, periodStart: string, periodEnd: string, selection?: readonly InvoiceCompositionSourceRef[],
  ) {
    if (selection) {
      const ids = selection.filter((ref) => ref.type === 'time').map((ref) => ref.id);
      if (ids.length) {
        const dates = this.sqlite.prepare(
          'SELECT MIN(work_date) first,MAX(work_date) last FROM time_entry WHERE project_id=? AND id IN (SELECT value FROM json_each(?))',
        ).get(projectId, JSON.stringify(ids)) as { first: string | null; last: string | null };
        if (dates.first && dates.last) return { start: dates.first, end: dates.last };
      }
    }
    return { start: periodStart, end: periodEnd };
  }

  private billingTimeSlices(
    projectId: string,
    periodStart: string,
    periodEnd: string,
    selection?: readonly InvoiceCompositionSourceRef[],
    options: Readonly<{ includeNotBilled?: boolean }> = {},
  ): readonly BillingTimeSlice[] {
    if (selection && !selection.some((ref) => ref.type === 'time')) return [];
    ({ start: periodStart, end: periodEnd } = this.selectedTimeRange(projectId, periodStart, periodEnd, selection));
    const rows = this.sqlite
      .prepare(
        `SELECT id,project_id,worker_id,work_date,category,activity_code,minutes,
                activity_summary,approval_state,billability_state,invoice_id,version,
                CASE WHEN client_hourly_override_currency=(SELECT currency FROM project WHERE id=time_entry.project_id)
                     THEN client_hourly_override_minor END AS client_hourly_override_minor
         FROM time_entry
         WHERE project_id=? AND work_date BETWEEN ? AND ?
           AND approval_state NOT IN ('rejected','void')
           AND NOT EXISTS (
             SELECT 1
               FROM record_correction_link rcl
               JOIN time_entry correction ON correction.id=rcl.correction_id
              WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id
                AND correction.approval_state IN ('draft','submitted','needs_changes')
           )
           AND NOT EXISTS (
             SELECT 1
               FROM record_correction_link rcl
               JOIN time_entry correction ON correction.id=rcl.correction_id
              WHERE rcl.record_type='time_entry'
                AND ((rcl.original_id=time_entry.id AND correction.approval_state IN ('approved','locked'))
                  OR (rcl.correction_id=time_entry.id AND correction.approval_state NOT IN ('approved','locked')))
           )
         ORDER BY work_date,worker_id,COALESCE(start_time,created_at),id`,
      )
      // A weekly overtime limit counts the whole week: the days of the first week before
      // the period are read for the count only and never returned (owner request 2026-12-03).
      .all(projectId, isoDateMinusDays(periodStart, 6), periodEnd) as BillingTimeRow[];
    const slicesBySource = new Map<string, BillingTimeSlice[]>();
    const policyByDate = new Map<string, EffectiveBillingTimePolicy | null>();
    const policyOn = this.billingTimePolicyCache(projectId);
    // One pass groups the rows by date (rows are ordered by date): filtering every row again
    // for each date was quadratic on a year of entries.
    const rowsByDate = new Map<string, BillingTimeRow[]>();
    for (const row of rows) {
      const list = rowsByDate.get(row.work_date);
      if (list) list.push(row);
      else rowsByDate.set(row.work_date, [row]);
    }
    const sourceRows = new Map(rows.map((row) => [row.id, row] as const));
    for (const [workDate, dayRows] of rowsByDate) {
      const policy = policyOn(workDate);
      policyByDate.set(workDate, policy);
      if (!policy) continue;
      const eligible = dayRows
        .filter((row) => row.category === 'regular' || row.category === 'commissioning')
        .map((row) => ({
          id: row.id,
          projectId: row.project_id,
          workerId: row.worker_id,
          workDate: row.work_date,
          category: row.category,
          minutes: row.minutes,
        }));
      for (const slice of deriveTimeCommercialSlices({ entries: eligible, policy })) {
        const row = sourceRows.get(slice.sourceEntryId);
        if (!row) throw new ValidationError('Commercial time source is missing');
        const existing = slicesBySource.get(row.id) ?? [];
        existing.push({
          row,
          category: slice.category,
          minutes: slice.minutes,
          clientBillable: slice.clientBillable,
          policyId: policy.id,
          sliceIndex: existing.length,
        });
        slicesBySource.set(row.id, existing);
      }
    }
    const daily = rows.flatMap((row): BillingTimeSlice[] => {
      const derived = slicesBySource.get(row.id);
      if (derived && derived.length > 0) return derived;
      const policy = policyByDate.get(row.work_date) ?? null;
      return [
        {
          row,
          category: row.category === 'overtime' ? 'overtime' : 'regular',
          minutes: row.minutes,
          clientBillable:
            row.category === 'travel' ? (policy?.travelClientBillable ?? true) : true,
          policyId: policy?.id ?? null,
          sliceIndex: 0,
        },
      ];
    });
    const weekly = [...policyByDate.values()].some((policy) => hasWeeklyRules(policy))
      ? this.applyWeeklyBillingRules(daily, policyOn)
      : daily;
    // "Not billed to the client" (item 30): the person's un-invoiced slices leave here, so the
    // draft, preview, readiness, fingerprints and per diem days all agree. The weekly limit was
    // counted per person above, so nobody else's split changes. Already invoiced rows stay.
    const notBilled = options.includeNotBilled
      ? new Set<string>()
      : notBilledUninvoicedTimeIds(this.sqlite, projectId, periodStart, periodEnd);
    return weekly.filter(
      (slice) =>
        slice.row.work_date >= periodStart &&
        !notBilled.has(slice.row.id) &&
        invoiceSourceSelected(selection, 'time', slice.row.id),
    );
  }

  /**
   * Weekly limit and double-time weekdays on top of the daily slices (see weekly-overtime.ts
   * for the precedence). Rejected/void rows were already left out; a row of the week that is
   * already invoiced still counts toward the weekly limit.
   */
  private applyWeeklyBillingRules(
    daily: readonly BillingTimeSlice[],
    policyOn: (workDate: string) => EffectiveBillingTimePolicy | null,
  ): BillingTimeSlice[] {
    // Code-point order (not localeCompare, slow on a year of entries): only the grouping per
    // worker and the date order inside it matter; the output keeps the source order below.
    const compare = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);
    const ordered = [...daily].sort(
      (left, right) =>
        compare(left.row.worker_id, right.row.worker_id) ||
        compare(left.row.work_date, right.row.work_date),
    );
    const reclassified = applyWeeklyOvertimeRules(
      ordered.map((slice) => ({
        workerId: slice.row.worker_id,
        workDate: slice.row.work_date,
        category: slice.category === 'overtime' ? ('overtime' as const) : ('regular' as const),
        minutes: slice.minutes,
        eligible:
          slice.clientBillable &&
          ['regular', 'commissioning', 'overtime'].includes(slice.row.category),
        payload: slice,
      })),
      policyOn,
    );
    const indexBySource = new Map<string, number>();
    const bySource = new Map<string, BillingTimeSlice[]>();
    for (const item of reclassified) {
      const source = item.payload.row.id;
      const index = indexBySource.get(source) ?? 0;
      indexBySource.set(source, index + 1);
      const list = bySource.get(source) ?? [];
      list.push({ ...item.payload, category: item.category, minutes: item.minutes, sliceIndex: index });
      bySource.set(source, list);
    }
    // Keep the original source order (work date, worker, start time) for the invoice lines.
    const seen = new Set<string>();
    const output: BillingTimeSlice[] = [];
    for (const slice of daily) {
      if (seen.has(slice.row.id)) continue;
      seen.add(slice.row.id);
      output.push(...(bySource.get(slice.row.id) ?? []));
    }
    return output;
  }

  /**
   * Read-only weekly hours per project, worker and project week (owner call 2026-12-04,
   * items 17 and 27). The weeks come from the entries the principal may already see
   * (`listTimeForScope`), so a worker only gets their own weeks and a PM only their projects.
   * The figures aggregate the same `billingTimeSlices` the invoice prices. Minutes only; a
   * worker receives the neutral projection without commercial labels.
   */
  listWeeklyHours(
    principal: Principal,
    filters: { from: string; to: string; projectId?: string; workerId?: string },
  ): WeeklyHoursMarker[] {
    const visible = this.listTimeForScope(principal, {
      projectId: filters.projectId,
      from: filters.from,
      to: filters.to,
    }) as Array<Record<string, unknown>>;
    const weekDay = projectWeekStartDayLookup(this.sqlite);
    const weeks = new Map<
      string,
      { projectId: string; weekStart: string; weekEnd: string; weekStartDay: number; workers: Set<string> }
    >();
    for (const row of visible) {
      const workerId = String(row.worker_id);
      if (filters.workerId && workerId !== filters.workerId) continue;
      if (['rejected', 'void'].includes(String(row.approval_state))) continue;
      const projectId = String(row.project_id);
      const week = projectWeekOf(String(row.work_date), weekDay(projectId, String(row.work_date)));
      const key = `${projectId}|${week.weekStart}`;
      const entry = weeks.get(key) ?? { projectId, ...week, workers: new Set<string>() };
      entry.workers.add(workerId);
      weeks.set(key, entry);
    }
    const commercial = principal.role !== 'worker';
    // The marker covers the entire project week even for a shorter date filter. Workers and
    // project managers may have access to only part of that week under dated assignments.
    const orderedWeeks = [...weeks.values()].sort(
      (a, b) => a.weekStart.localeCompare(b.weekStart) || a.projectId.localeCompare(b.projectId),
    );
    if (!orderedWeeks.length) return [];
    const scopeDates = principal.role === 'worker' || principal.role === 'project_manager' ||
      isSupplierCoordinator(this.sqlite, principal.userId);
    const allowedEntries = scopeDates
      ? new Set(this.listTimeForScope(principal, {
          projectId: filters.projectId,
          from: orderedWeeks[0]!.weekStart,
          to: orderedWeeks[orderedWeeks.length - 1]!.weekEnd,
        }).map(row => String(row.id))) : null;
    const output: WeeklyHoursMarker[] = [];
    for (const week of orderedWeeks) {
      const policyOn = this.billingTimePolicyCache(week.projectId);
      let rules: EffectiveBillingTimePolicy | null = null;
      for (let offset = 0; offset < 7 && !rules; offset += 1)
        rules = policyOn(isoDateMinusDays(week.weekStart, -offset));
      // Hours of a person not billed to the client still show in his weekly view.
      const slices = this.billingTimeSlices(week.projectId, week.weekStart, week.weekEnd, undefined, {
        includeNotBilled: true,
      });
      const visibleSlices = allowedEntries ? slices.filter(slice => allowedEntries.has(slice.row.id)) : slices;
      for (const item of classifyWeeklySlices(visibleSlices, week, rules, week.workers))
        output.push(commercial ? item : neutralWeeklyHours(item));
    }
    return output;
  }

  private billingSliceClientUnit(projectId: string, slice: BillingTimeSlice) {
    const row = slice.row;
    return this.memoizedRead(
      `unit\u0000${JSON.stringify([projectId, row.worker_id, row.work_date, row.activity_code ?? null, row.category, slice.category])}`,
      () => this.readBillingSliceClientUnit(projectId, slice),
    );
  }

  private readBillingSliceClientUnit(projectId: string, slice: BillingTimeSlice) {
    const context = {
      projectId,
      workerId: slice.row.worker_id,
      workDate: slice.row.work_date,
      activityCode: slice.row.activity_code,
    };
    const overtime =
      slice.category === 'overtime'
        ? resolveClientLaborRule(this.sqlite, { ...context, category: 'overtime' })
        : null;
    const selected = overtime?.selected
      ? overtime
      : resolveClientLaborRule(this.sqlite, { ...context, category: slice.row.category });
    return clientBillingUnit(selected.selected?.rule.rate_basis);
  }

  /**
   * Run `work` with invoice-only overrides in force (dry run, create, issue from the
   * one-screen invoice). The engine validates their scope and persists them on the draft.
   */
  withInvoiceOverrides<T>(overrides: InvoiceOverrideInput | null | undefined, work: () => T): T {
    let resolved: ResolvedInvoiceOverrides | null;
    try {
      resolved = resolveInvoiceOverrides(overrides);
    } catch (error) {
      if (error instanceof InvoiceOverrideValidationError) throw new ValidationError(error.message);
      throw error;
    }
    if (!resolved || (!hasInvoiceOverrides(resolved) && !resolved.lines?.length)) return work();
    const previous = this.invoiceOverrideScope;
    this.invoiceOverrideScope = { value: resolved, explicit: true };
    try {
      return work();
    } finally {
      this.invoiceOverrideScope = previous;
    }
  }

  /**
   * Run `work` with a per-invoice currency in force (overrides.fx on New invoice). `undefined`
   * leaves the scope unchanged; `null` clears a recorded conversion (back to the project
   * currency). The rate is validated against the server's proposal inside the draft engine.
   */
  withInvoiceFx<T>(input: InvoiceFxInput | null | undefined, work: () => T): T {
    if (input === undefined) return work();
    const previous = this.invoiceFxScope;
    this.invoiceFxScope = { input };
    try {
      return work();
    } finally {
      this.invoiceFxScope = previous;
    }
  }

  /**
   * Run `work` with a per-invoice placement of per diem / allowances in force ('setting' = the
   * project's placement). Drafts created inside record it in their snapshot.
   */
  withExtrasPlacement<T>(placement: ExtrasOn | null | undefined, work: () => T): T {
    if (placement === null || placement === undefined) return work();
    if (!isExtrasOn(placement)) throw new ValidationError('Choose where per diem and allowances go');
    const previous = this.extrasPlacementScope;
    this.extrasPlacementScope = placement;
    try {
      return work();
    } finally {
      this.extrasPlacementScope = previous;
    }
  }

  /**
   * Whether this stream's invoice carries the project's per diem / allowances (owner answer
   * 14): the hours invoice when expenses are on the same invoice; with a separate expense
   * invoice, the expenses invoice unless the invoice (snapshot) or the project says hours.
   */
  private extrasCarrier(
    projectId: string,
    streamType: string,
    periodStart: string,
    periodEnd: string,
    invoiceId: string | null | undefined,
  ): boolean {
    if (streamType !== 'labor' && streamType !== 'expense') return false;
    if (!extrasSeparateStreams(this.sqlite, projectId, periodStart, periodEnd))
      return streamType === 'labor';
    const stored = this.extrasPlacementScope ?? invoiceExtrasOn(this.sqlite, invoiceId);
    const placement =
      stored === 'hours' || stored === 'legacy'
        ? 'hours'
        : stored === 'expenses'
          ? 'expenses'
          : projectExtrasPlacement(this.sqlite, projectId);
    return streamType === (placement === 'hours' ? 'labor' : 'expense');
  }

  /** Snapshot value of a new draft: present only where a separate expense invoice exists. */
  private extrasPlacementSnapshot(
    projectId: string,
    streamType: string,
    periodStart: string,
    periodEnd: string,
  ): { extrasPlacement?: ExtrasOn } {
    if (streamType !== 'labor' && streamType !== 'expense') return {};
    if (!extrasSeparateStreams(this.sqlite, projectId, periodStart, periodEnd)) return {};
    return { extrasPlacement: this.extrasPlacementScope ?? 'setting' };
  }

  private clientTaxIdAvailable: boolean | undefined;
  /** `client.tax_id` (migration 0079), or NULL on an older schema being upgraded. */
  private clientTaxIdColumn(): string {
    this.clientTaxIdAvailable ??= Boolean(
      this.sqlite.prepare("SELECT 1 FROM pragma_table_info('client') WHERE name='tax_id'").get(),
    );
    return this.clientTaxIdAvailable ? 'c.tax_id' : 'NULL';
  }

  /** Active invoice-only overrides recorded on an invoice (rows, for display and audit). */
  listInvoiceOverrides(principal: Principal, invoiceId: string) {
    this.assertActive(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    return invoiceOverrideRows(this.sqlite, invoiceId);
  }

  /** Active per diem / allowance days adjustments of an invoice (finance screen and audit). */
  listInvoiceExtraAdjustments(principal: Principal, invoiceId: string) {
    this.assertActive(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    return invoiceExtraAdjustmentRows(this.sqlite, invoiceId);
  }

  /** Overrides recorded on `invoiceId` are in force for `work` unless the caller set some. */
  private withInheritedInvoiceOverrides<T>(invoiceId: string | null | undefined, work: () => T): T {
    if (this.invoiceOverrideScope || !invoiceId) return work();
    const inherited = loadInvoiceOverrides(this.sqlite, invoiceId);
    if (!inherited) return work();
    this.invoiceOverrideScope = { value: inherited, explicit: false };
    try {
      return work();
    } finally {
      this.invoiceOverrideScope = null;
    }
  }

  /** Billed minutes per priced hourly slice when billed-hours overrides are in force. */
  private billedMinutesPlan(projectId: string, slices: readonly BillingTimeSlice[]) {
    const overrides = this.invoiceOverrideScope?.value ?? null;
    if (!overrides?.people.some((person) => person.billedMinutes !== null)) return null;
    try {
      return planBilledMinutes(
        overrides,
        slices
          .filter((slice) => this.billingSliceClientUnit(projectId, slice) === 'hourly')
          .map((slice) => ({
            key: `${slice.row.id}:${slice.sliceIndex}`,
            workerId: slice.row.worker_id,
            // Travel is its own key (R3): billed travel hours never move regular hours.
            category: billedHoursKey(slice.row.category, slice.category),
            minutes: slice.minutes,
          })),
      );
    } catch (error) {
      if (error instanceof InvoiceOverrideValidationError) throw new ValidationError(error.message);
      throw error;
    }
  }

  /** The tax profile an invoice is priced with: the stream's, unless overridden for it. */
  private effectiveInvoiceTaxProfileId(rule: {
    tax_profile_id: string | null;
    currency: string;
    legal_entity_id: string;
  }): string | null {
    const tax = this.invoiceOverrideScope?.value.tax ?? null;
    if (!tax) return rule.tax_profile_id;
    if (tax.mode === 'exempt') return null;
    const profile = this.sqlite
      .prepare('SELECT status,currency,legal_entity_id FROM tax_profile WHERE id=?')
      .get(tax.taxProfileId) as
      | { status: string; currency: string; legal_entity_id: string | null }
      | undefined;
    if (
      !profile ||
      profile.status !== 'active' ||
      profile.currency !== rule.currency ||
      (profile.legal_entity_id !== null && profile.legal_entity_id !== rule.legal_entity_id)
    )
      throw new ValidationError('Tax profile must be active and match the issuer and currency');
    return tax.taxProfileId;
  }

  private billingSliceClientRate(
    principal: Principal | null,
    projectId: string,
    slice: BillingTimeSlice,
    execution?: FencedJobExecution,
    billingRuleId?: string,
  ): bigint | null {
    const row = slice.row;
    // "Change for this invoice only": the override is the client rate of this invoice.
    const invoiceRate = overrideRateFor(
      this.invoiceOverrideScope?.value ?? null,
      row.worker_id,
      slice.category,
      row.category,
    );
    if (invoiceRate !== null) return invoiceRate;
    // Overtime left out of this invoice is not charged: it needs no overtime rate. Double
    // time is premium time too and follows the person's overtime switch.
    if (
      (slice.category === 'overtime' || slice.category === 'double_time') &&
      componentLeftOut(this.invoiceOverrideScope?.value ?? null, row.worker_id, 'overtime')
    )
      return 0n;
    if (row.client_hourly_override_minor != null && this.billingSliceClientUnit(projectId, slice) === 'hourly') return BigInt(row.client_hourly_override_minor);
    if (slice.category === 'double_time')
      return this.doubleTimeSliceClientRate(principal, projectId, slice, execution, billingRuleId);
    if (slice.category === 'overtime') {
      // Assignment extras (owner request 2026-11-25): an overtime rate or multiplier set for
      // this person on this project wins over the project rules. A multiplier needs the
      // regular rate: without one the overtime rate is missing (D12), never $0.
      const extra = this.memoizedRead(
        `extra\u0000${projectId}\u0000${row.worker_id}\u0000${row.work_date}`,
        () => new AssignmentExtrasResolver(this.sqlite, projectId).on(row.worker_id, row.work_date),
      )?.overtimeClient;
      if (extra)
        return overtimeRateFromExtra(
          extra,
          extra.method === 'multiplier'
            ? this.findClientRateMinor(
                principal,
                projectId,
                row.worker_id,
                row.category === 'overtime' ? 'regular' : row.category,
                row.work_date,
                row.activity_code,
                'regular',
                execution,
                billingRuleId,
              )
            : null,
        );
      // Project overtime price (Overtime card, owner request 2026-12-03): a multiplier of the
      // person's regular client rate, or one fixed rate, instead of the rate card's method.
      const projectPrice = this.projectOvertimeClientRate(
        principal,
        projectId,
        slice,
        execution,
        billingRuleId,
      );
      if (projectPrice !== undefined) return projectPrice;
      const priced = this.overtimeSliceClientRate(principal, projectId, slice, execution, billingRuleId);
      // Decision D12: overtime is never billed silently at $0 while regular work has a price.
      // A zero overtime price on a priced project is a missing overtime rate (a blocker).
      if (priced === 0n) {
        const regular = this.findClientRateMinor(
          principal,
          projectId,
          row.worker_id,
          row.category === 'overtime' ? 'regular' : row.category,
          row.work_date,
          row.activity_code,
          'regular',
          execution,
          billingRuleId,
        );
        if (regular !== null && regular > 0n) return null;
      }
      return priced;
    }
    return this.findClientRateMinor(
      principal,
      projectId,
      row.worker_id,
      row.category,
      row.work_date,
      row.activity_code,
      slice.category,
      execution,
      billingRuleId,
    );
  }

  /** The person's regular client rate for the work of this slice (hourly rate or unit rate). */
  private regularSliceClientRate(
    principal: Principal | null,
    projectId: string,
    slice: BillingTimeSlice,
    execution?: FencedJobExecution,
    billingRuleId?: string,
  ): bigint | null {
    const row = slice.row;
    return this.findClientRateMinor(
      principal,
      projectId,
      row.worker_id,
      row.category === 'overtime' ? 'regular' : row.category,
      row.work_date,
      row.activity_code,
      'regular',
      execution,
      billingRuleId,
    );
  }

  /**
   * Project-wide client overtime price, or undefined when the project leaves overtime to the
   * rate card. A multiplier needs the regular rate: without one the overtime rate is missing
   * (null, D12), never $0. A day/week/unit rate is not multiplied.
   */
  private projectOvertimeClientRate(
    principal: Principal | null,
    projectId: string,
    slice: BillingTimeSlice,
    execution?: FencedJobExecution,
    billingRuleId?: string,
  ): bigint | null | undefined {
    const policy = this.effectiveBillingTimePolicy(projectId, slice.row.work_date);
    if (!policy || policy.clientOvertimeMethod === 'rate_card') return undefined;
    if (policy.clientOvertimeMethod === 'fixed_rate')
      return policy.clientOvertimeRateMinor === null ? null : BigInt(policy.clientOvertimeRateMinor);
    const regular = this.regularSliceClientRate(principal, projectId, slice, execution, billingRuleId);
    if (regular === null || policy.clientOvertimeMultiplierBps === null) return null;
    if (this.billingSliceClientUnit(projectId, slice) !== 'hourly') return regular;
    return overtimeRate(regular, 'BASE_RATE_MULTIPLIER', {
      multiplierBps: policy.clientOvertimeMultiplierBps,
    });
  }

  /**
   * Double time (a premium weekday of the project, e.g. Friday): the person's regular client
   * rate × the project's double-time multiplier. Without a regular rate the premium rate is
   * missing (null); a day/week/unit rate is not multiplied.
   */
  private doubleTimeSliceClientRate(
    principal: Principal | null,
    projectId: string,
    slice: BillingTimeSlice,
    execution?: FencedJobExecution,
    billingRuleId?: string,
  ): bigint | null {
    const policy = this.effectiveBillingTimePolicy(projectId, slice.row.work_date);
    const regular = this.regularSliceClientRate(principal, projectId, slice, execution, billingRuleId);
    if (regular === null) return null;
    if (!policy?.doubleTimeMultiplierBps) return null;
    if (this.billingSliceClientUnit(projectId, slice) !== 'hourly') return regular;
    return overtimeRate(regular, 'BASE_RATE_MULTIPLIER', {
      multiplierBps: policy.doubleTimeMultiplierBps,
    });
  }

  /** Price of an overtime slice: its own overtime rate, else the category rate's overtime method. */
  private overtimeSliceClientRate(
    principal: Principal | null,
    projectId: string,
    slice: BillingTimeSlice,
    execution?: FencedJobExecution,
    billingRuleId?: string,
  ): bigint | null {
    const row = slice.row;
    const overtime = this.findClientRateMinor(
      principal,
      projectId,
      row.worker_id,
      'overtime',
      row.work_date,
      row.activity_code,
      'overtime',
      execution,
      billingRuleId,
    );
    if (overtime !== null) return overtime;
    return this.findClientRateMinor(
      principal,
      projectId,
      row.worker_id,
      row.category,
      row.work_date,
      row.activity_code,
      'overtime',
      execution,
      billingRuleId,
    );
  }

  /** Exact draft inputs and selected rule versions, recalculated before approval and issue. */
  private billingCalculationProvenance(
    invoiceId: string,
    billingRuleId: string,
    periodStart: string,
    periodEnd: string,
    principal: Principal | null,
    execution?: FencedJobExecution,
    selection?: readonly InvoiceCompositionSourceRef[],
  ): { fingerprint: string; selectedRules: readonly Record<string, unknown>[] } {
    // Approval and issue recompute this from the stored draft: its overrides are inputs.
    return this.withInheritedInvoiceOverrides(invoiceId, () =>
      this.billingCalculationProvenanceCore(
        invoiceId,
        billingRuleId,
        periodStart,
        periodEnd,
        principal,
        execution,
        selection,
      ),
    );
  }

  private billingCalculationProvenanceCore(
    invoiceId: string,
    billingRuleId: string,
    periodStart: string,
    periodEnd: string,
    principal: Principal | null,
    execution?: FencedJobExecution,
    selection?: readonly InvoiceCompositionSourceRef[],
  ): { fingerprint: string; selectedRules: readonly Record<string, unknown>[] } {
    const overrides = this.invoiceOverrideScope?.value ?? null;
    const rule = this.sqlite.prepare('SELECT * FROM billing_rule WHERE id=?').get(billingRuleId) as
      | Record<string, unknown>
      | undefined;
    if (!rule) throw new ReadinessError([{ code: 'stale_billing_configuration' }]);
    const projectId = String(rule.project_id);
    const project = this.sqlite
      .prepare(
        'SELECT id,currency,billing_model,po_cap_minor,fixed_price_minor,client_daily_minimum_minutes FROM project WHERE id=?',
      )
      .get(projectId) as { billing_model: string } | undefined;
    const taxProfileId = overrides?.tax
      ? overrides.tax.mode === 'exempt'
        ? null
        : overrides.tax.taxProfileId
      : rule.tax_profile_id;
    const taxProfile = this.sqlite
      .prepare('SELECT * FROM tax_profile WHERE id=?')
      .get(String(taxProfileId));
    const legalEntity = this.sqlite
      .prepare('SELECT * FROM legal_entity WHERE id=?')
      .get(String(rule.legal_entity_id));
    const taxComponents = this.sqlite
      .prepare(
        'SELECT id,name,basis_points,calculation_order,compound,calculation_type,display_mode,basis FROM tax_component WHERE tax_profile_id=? ORDER BY calculation_order,id',
      )
      .all(String(taxProfileId));
    const selectedRules: Record<string, unknown>[] = [];
    if (rule.stream_type === 'labor') {
      const slices = this.billingTimeSlices(projectId, periodStart, periodEnd, selection).filter(
        (slice) =>
          ['approved', 'locked'].includes(slice.row.approval_state) &&
          slice.row.billability_state === 'billable' &&
          slice.row.invoice_id === null &&
          slice.clientBillable,
      );
      for (const slice of slices) {
        const row = slice.row;
        const context = {
          projectId,
          workerId: row.worker_id,
          workDate: row.work_date,
          activityCode: row.activity_code,
        };
        const overtime =
          slice.category === 'overtime'
            ? resolveClientLaborRule(this.sqlite, { ...context, category: 'overtime' })
            : null;
        const resolved = overtime?.selected
          ? overtime
          : resolveClientLaborRule(this.sqlite, { ...context, category: row.category });
        const rate = this.billingSliceClientRate(
          principal,
          projectId,
          slice,
          execution,
          billingRuleId,
        );
        const overrideRate = overrideRateFor(overrides, row.worker_id, slice.category);
        if (
          (slice.category === 'overtime' || slice.category === 'double_time') &&
          overrideRate === null &&
          componentLeftOut(overrides, row.worker_id, 'overtime')
        ) {
          selectedRules.push({
            kind: 'client_labor',
            sourceId: row.id,
            sourceVersion: row.version,
            workDate: row.work_date,
            category: slice.category,
            minutes: slice.minutes,
            sliceIndex: slice.sliceIndex,
            rateMinor: '0',
            rateRule: null,
            rateProvenance: { source: 'left_out_of_invoice' },
            timePolicy: null,
          });
          continue;
        }
        if (overrideRate !== null && rate !== null) {
          selectedRules.push({
            kind: 'client_labor',
            sourceId: row.id,
            sourceVersion: row.version,
            workDate: row.work_date,
            category: slice.category,
            minutes: slice.minutes,
            sliceIndex: slice.sliceIndex,
            rateMinor: rate.toString(),
            rateRule: null,
            rateProvenance: { source: 'invoice_override' },
            timePolicy: null,
          });
          continue;
        }
        if (!resolved.selected || resolved.issues.length || rate === null)
          throw new ReadinessError([{ code: 'missing_client_rate', sourceId: row.id }]);
        const policy = slice.policyId
          ? this.sqlite
              .prepare(
                'SELECT id,version,overtime_enabled,overtime_threshold_minutes,travel_client_billable FROM project_commercial_policy WHERE id=?',
              )
              .get(slice.policyId)
          : null;
        selectedRules.push({
          kind: 'client_labor',
          sourceId: row.id,
          sourceVersion: row.version,
          workDate: row.work_date,
          category: slice.category,
          minutes: slice.minutes,
          sliceIndex: slice.sliceIndex,
          rateMinor: rate.toString(),
          rateRule:
            clientBillingUnit(resolved.selected.rule.rate_basis) === 'hourly'
              ? Object.fromEntries(
                  Object.entries(resolved.selected.rule).filter(
                    ([key]) => key !== 'rate_basis' && key !== 'unit_rate_minor',
                  ),
                )
              : resolved.selected.rule,
          rateProvenance: resolved.selected.provenance,
          timePolicy: policy,
        });
      }
    }
    if (
      rule.stream_type === 'expense' ||
      (rule.stream_type === 'labor' && rule.include_expenses === 1)
    ) {
      const expenseScope = invoiceExpenseScope(periodStart, periodEnd, selection);
      const expenses = this.sqlite
        .prepare(
          `SELECT id,version,spent_on,amount_minor,currency,project_currency_amount_minor,
                  billing_amount_minor,billing_treatment,commercial_classification_state,
                  approval_state,finance_approved_at,billing_state
             FROM ${currentExpenseSql(this.sqlite)} AS expense WHERE project_id=? AND ${expenseScope.where}
               AND approval_state='approved' AND finance_approved_at IS NOT NULL AND commercial_classification_state IN ('classified','legacy_classified')
               AND invoice_id IS NULL AND billing_state IN ('unlocked','locked')
               AND (billing_treatment LIKE 'reimbursable%' OR billing_treatment='allowance_per_diem')
               AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN expense correction
                 ON correction.id=rcl.correction_id WHERE rcl.record_type='expense'
                 AND ((rcl.original_id=expense.id AND correction.approval_state='approved')
                   OR (rcl.correction_id=expense.id AND correction.approval_state<>'approved')))
               AND ${NOT_RECOVERED_FROM_SUPPLIER_SQL}
             ORDER BY spent_on,id`,
        )
        .all(projectId, ...expenseScope.args);
      const billedExpenses = expenses.filter((expense) =>
        invoiceSourceSelected(selection, 'expense', String(expense.id)),
      );
      selectedRules.push(
        ...billedExpenses.map((expense) => ({ kind: 'classified_expense', source: expense })),
      );
      // Nights carried from an earlier invoice (present only when there are some, so other
      // fingerprints stay byte-for-byte the same).
      const nights = this.invoiceNightsPlan({
        projectId,
        invoiceId,
        currency: String(rule.currency),
        periodStart,
        periodEnd,
        expenseIds: billedExpenses.map((expense) => String(expense.id)),
      });
      if (nights.lines.length || nights.reduce.size)
        selectedRules.push({
          kind: 'invoice_nights',
          lines: nights.lines.map((line) => nightLineSnapshot(line, projectId)),
          reduce: [...nights.reduce].map(([expenseId, item]) => ({ expenseId, removed: item.removed })),
        });
    }
    // Assignment extras are calculation inputs only where a project uses them, so the
    // fingerprints of every other invoice stay byte-for-byte the same.
    const extraCharges =
      this.extrasCarrier(projectId, String(rule.stream_type), periodStart, periodEnd, invoiceId) &&
      !(
        (project as { billing_model?: string; fixed_price_minor?: unknown } | undefined)
          ?.billing_model === 'all_in' &&
        (project as { fixed_price_minor?: unknown } | undefined)?.fixed_price_minor !== null
      )
        ? this.invoiceExtraCharges(projectId, periodStart, periodEnd, invoiceId)
        : [];
    if (selection)
      selectedRules.push(
        ...this.invoiceCompositionService().dependencies({
          projectId,
          billingRuleId,
          periodStart,
          periodEnd,
          sources: selection,
        }),
      );
    const roundingFrom = rule.stream_type === 'labor' ? invoiceRoundingFrom(this.sqlite, projectId) : null;
    const capInvoices =
      project?.billing_model === 'capped_tm'
        ? this.sqlite
            .prepare(
              `SELECT id,state,version,CAST(subtotal_minor AS TEXT) subtotal_minor
           FROM invoice WHERE project_id=? AND id<>?
             AND state IN ('draft','approved','issued','sent','partially_paid','paid','overdue')
           ORDER BY id`,
            )
            .all(projectId, invoiceId)
        : [];
    // A successor may shorten this rule's end date after a previous period was
    // approved. The old period remains valid, so timestamps and the version
    // bump from that administrative closure are not calculation inputs.
    // Effective-window membership is checked independently at issue time.
    const {
      version: _version,
      updated_at: _updatedAt,
      effective_to: _effectiveTo,
      // Presentation-only defaults were introduced after existing calculation fingerprints.
      // Excluding them also prevents bank/contact edits from rerating source money.
      invoice_preview_defaults_json: _previewDefaults,
      past_due_notice: _pastDueNotice,
      ...calculationRule
    } = rule;
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          rule: calculationRule,
          project,
          legalEntity,
          taxProfile,
          taxComponents,
          selectedRules,
          capInvoices,
          ...(extraCharges.length
            ? { assignmentExtras: extraCharges.map((charge) => extraChargeFingerprint(charge, projectId)) }
            : {}),
          // Present only where the project rounds invoice hours up, so other fingerprints stay
          // byte-for-byte the same; switching it makes an open draft stale.
          ...(roundingFrom && roundingFrom <= periodEnd
            ? { invoiceHoursRounding: 'up_per_invoice_row', ...(roundingFrom !== ALL_WORK_DATES ? { roundingFrom } : {}) }
            : {}),
          // Absent for invoices without overrides, so their fingerprints are unchanged.
          ...(overrides && hasInvoiceOverrides(overrides)
            ? { invoiceOverrides: describeInvoiceOverrides(overrides) }
            : {}),
        }),
      )
      .digest('hex');
    return { fingerprint, selectedRules };
  }

  billingReadiness(
    principal: Principal,
    billingRuleId: string,
    periodStart: string,
    periodEnd: string,
    manualDates = false,
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    assertDate(periodStart, 'Period start');
    assertDate(periodEnd, 'Period end');
    if (periodEnd < periodStart) throw new ValidationError('Billing period end must follow start');
    return this.billingReadinessCore(billingRuleId, periodStart, periodEnd, principal, undefined, undefined, undefined, manualDates);
  }

  private billingReadinessCore(
    billingRuleId: string,
    periodStart: string,
    periodEnd: string,
    principal: Principal | null,
    execution?: FencedJobExecution,
    selection?: readonly InvoiceCompositionSourceRef[],
    currentInvoiceId?: string,
    manualDates = false,
    /** Recalculating an invoice kept in the old currency by an owner currency change. */
    allowCurrencyClosedDays = false,
  ) {
    assertDate(periodStart, 'Period start');
    assertDate(periodEnd, 'Period end');
    if (periodEnd < periodStart) throw new ValidationError('Billing period end must follow start');
    const rule = this.sqlite
      .prepare(
        `SELECT br.project_id,br.stream_type,br.include_expenses,br.effective_from,br.effective_to,
                br.tax_profile_id,br.legal_entity_id,br.cadence_type,
                br.anchor_date,br.monthly_cutoff_day,br.semi_monthly_rule,
                br.currency rule_currency,CAST(br.fixed_amount_minor AS TEXT) fixed_amount_minor,
                br.included_minutes,
                p.billing_model,CAST(p.po_cap_minor AS TEXT) po_cap_minor,
                CAST(p.fixed_price_minor AS TEXT) fixed_price_minor,
                le.status legal_entity_status,le.currency legal_entity_currency,
                tp.status tax_profile_status,tp.currency tax_profile_currency,
                tp.legal_entity_id tax_profile_legal_entity_id
         FROM billing_rule br JOIN project p ON p.id=br.project_id
         LEFT JOIN legal_entity le ON le.id=br.legal_entity_id
         LEFT JOIN tax_profile tp ON tp.id=br.tax_profile_id
         WHERE br.id=? AND br.enabled=1`,
      )
      .get(billingRuleId) as
      | {
          project_id: string;
          stream_type: string;
          include_expenses: number;
          effective_from: string;
          effective_to: string | null;
          tax_profile_id: string | null;
          legal_entity_id: string | null;
          cadence_type: string;
          anchor_date: string | null;
          monthly_cutoff_day: number | null;
          semi_monthly_rule: string | null;
          rule_currency: Currency;
          billing_model: string;
          po_cap_minor: string | null;
          fixed_price_minor: string | null;
          fixed_amount_minor: string | null;
          included_minutes: number | null;
          legal_entity_status: string | null;
          legal_entity_currency: Currency | null;
          tax_profile_status: string | null;
          tax_profile_currency: Currency | null;
          tax_profile_legal_entity_id: string | null;
        }
      | undefined;
    if (!rule) {
      const inactive = this.sqlite
        .prepare('SELECT 1 FROM billing_rule WHERE id=? AND enabled=0')
        .get(billingRuleId);
      throw new ValidationError(inactive ? 'Billing stream is inactive' : 'Billing rule not found');
    }
    const hasPositiveFixedFee =
      (rule.stream_type === 'labor' &&
        rule.billing_model === 'all_in' &&
        rule.fixed_price_minor !== null &&
        BigInt(rule.fixed_price_minor) > 0n) ||
      (rule.billing_model === 'hybrid' &&
        rule.fixed_amount_minor !== null &&
        BigInt(rule.fixed_amount_minor) > 0n);
    const existing = this.sqlite
      .prepare(
        'SELECT state FROM billing_period WHERE billing_rule_id=? AND period_start=? AND period_end=?',
      )
      .get(billingRuleId, periodStart, periodEnd) as { state: string } | undefined;
    const explicitlyClosed = existing?.state === 'closed';
    const existingInvoice = currentInvoiceId
      ? (this.sqlite.prepare('SELECT id,state FROM invoice WHERE id=?').get(currentInvoiceId) as
          | { id: string; state: string }
          | undefined)
      : (this.sqlite
          .prepare(
            "SELECT id,state FROM invoice WHERE billing_rule_id=? AND period_start=? AND period_end=? AND source_selection_json IS NULL AND state NOT IN ('superseded','void') AND stream_type<>'adjustment' ORDER BY created_at DESC,id DESC LIMIT 1",
          )
          .get(billingRuleId, periodStart, periodEnd) as { id: string; state: string } | undefined);
    const reasons: ReadinessReason[] = [];
    // Owner currency change after invoicing: days before the new currency are closed for new
    // invoices (in either currency). An invoiced period keeps its own status.
    if (
      !allowCurrencyClosedDays &&
      (!existingInvoice || existingInvoice.state === 'draft') &&
      this.currencyClosedDays(rule.project_id, rule.rule_currency, periodStart)
    )
      reasons.push({ code: 'billing_period_currency_closed' });
    if (hasPositiveFixedFee) {
      // A fixed fee belongs to its billing cycle. For a stream with no scheduled cycle,
      // the invoice's own service dates identify the period covered by that fee.
      const feeCycle = (date: string) => periodForCadence(rule.cadence_type as Parameters<typeof periodForCadence>[0], date, {
        anchorDate: rule.anchor_date ?? undefined, monthlyCutoffDay: rule.monthly_cutoff_day ?? undefined,
      });
      const cycleStart = feeCycle(periodStart)?.start ?? periodStart;
      const cycleEnd = feeCycle(periodEnd)?.end ?? periodEnd;
      const held = this.sqlite.prepare(
        `SELECT i.id FROM invoice i JOIN invoice_line line ON line.invoice_id=i.id
          WHERE i.project_id=? AND i.stream_type=? AND line.source_type='fixed_price'
            AND i.state NOT IN ('void','cancelled','superseded') AND i.id<>?
            AND i.period_start<=? AND i.period_end>=? LIMIT 1`,
      ).get(rule.project_id, rule.stream_type, existingInvoice?.id ?? '', cycleEnd, cycleStart);
      if (held) reasons.push({ code: 'fixed_fee_already_billed' });
    }
    // Scheduled invoices follow the configured cycle. Manually picked sources keep their own dates.
    if (!manualDates && selection === undefined && ['weekly', 'every_14_days', 'semi_monthly', 'monthly'].includes(rule.cadence_type)) {
      try {
        const expected = periodForCadence(
          rule.cadence_type as 'weekly' | 'every_14_days' | 'semi_monthly' | 'monthly',
          periodStart,
          {
            anchorDate: rule.anchor_date ?? undefined,
            monthlyCutoffDay: rule.monthly_cutoff_day ?? undefined,
          },
        );
        // The first/last cycle may be clipped to inclusive stream effective dates.
        const expectedStart =
          expected && expected.start < rule.effective_from ? rule.effective_from : expected?.start;
        const expectedEnd =
          expected && rule.effective_to && expected.end > rule.effective_to
            ? rule.effective_to
            : expected?.end;
        if (
          (!expected || expectedStart !== periodStart || expectedEnd !== periodEnd) &&
          !explicitlyClosed
        )
          reasons.push({ code: 'period_cutoff_mismatch' });
      } catch {
        reasons.push({ code: 'invalid_period_configuration' });
      }
    }
    if (
      !manualDates && selection === undefined &&
      (periodStart < rule.effective_from || (rule.effective_to !== null && periodEnd > rule.effective_to))
    )
      reasons.push({ code: 'billing_rule_outside_effective_window' });
    if (
      rule.stream_type === 'expense' ||
      (rule.stream_type === 'labor' && rule.include_expenses === 1)
    ) {
      const conflictingMode = this.sqlite
        .prepare(
          `SELECT id FROM billing_rule WHERE project_id=? AND enabled=1
             AND ((?='labor' AND stream_type='expense')
               OR (?='expense' AND stream_type='labor' AND include_expenses=1))
             AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?) LIMIT 1`,
        )
        .get(rule.project_id, rule.stream_type, rule.stream_type, periodEnd, periodStart);
      if (conflictingMode) reasons.push({ code: 'conflicting_billing_modes' });
    }
    let includedSourceCount = 0;
    let excludedSourceCount = 0;
    let timeReadiness: ReturnType<typeof summarizeTimeReadiness> | null = null;
    let nearbyApprovedTimeDates: Array<{ workDate: string; minutes: number }> = [];
    const includedExpenseRows: Array<{
      id: string;
      spentOn: string;
      category: string;
      description: string;
      amountMinor: string;
    }> = [];
    const otherDraftReservations = new Set(
      (
        this.sqlite
          .prepare(
            `SELECT source.source_type,source.source_id
             FROM invoice_source source JOIN invoice invoice ON invoice.id=source.invoice_id
            WHERE invoice.project_id=? AND invoice.state IN ('draft','approved')
              AND (invoice.billing_rule_id IS NULL OR invoice.billing_rule_id<>?
                   OR invoice.period_start IS NULL OR invoice.period_start<>?
                   OR invoice.period_end IS NULL OR invoice.period_end<>? OR invoice.source_selection_json IS NOT NULL)`,
          )
          .all(rule.project_id, billingRuleId, periodStart, periodEnd) as Array<{
          source_type: string;
          source_id: string;
        }>
      ).map((row) => `${row.source_type}:${row.source_id}`),
    );
    if (rule.tax_profile_id && rule.tax_profile_status !== 'active')
      reasons.push({ code: 'inactive_tax_profile' });
    if (!rule.legal_entity_id) reasons.push({ code: 'missing_legal_entity' });
    else if (rule.legal_entity_status !== 'active') reasons.push({ code: 'archived_legal_entity' });
    if (rule.legal_entity_status === 'active' && rule.legal_entity_currency !== rule.rule_currency)
      reasons.push({ code: 'legal_entity_currency_mismatch' });
    if (rule.tax_profile_status === 'active' && rule.tax_profile_currency !== rule.rule_currency)
      reasons.push({ code: 'tax_profile_currency_mismatch' });
    if (
      rule.tax_profile_legal_entity_id &&
      rule.tax_profile_legal_entity_id !== rule.legal_entity_id
    )
      reasons.push({ code: 'tax_profile_legal_entity_mismatch' });
    // ALL-IN describes which expenses are included in the hourly commercial
    // rate. It becomes a fixed-price labor contract only when an explicit fixed
    // price exists; otherwise approved labor continues through hourly rating.
    if (rule.billing_model === 'capped_tm' && rule.po_cap_minor !== null) {
      const consumedRows = this.sqlite
        .prepare(
          `SELECT CAST(${invoiceFunctionalSubtotalSql()} AS TEXT) amount FROM invoice
           WHERE project_id=? AND id<>? AND state IN ('draft','approved','issued','sent','partially_paid','paid','overdue')`,
        )
        .all(
          rule.project_id,
          existingInvoice?.state === 'draft' ? existingInvoice.id : '',
        ) as Array<{ amount: string }>;
      const consumed = consumedRows.reduce((sum, row) => sum + BigInt(row.amount), 0n);
      if (consumed >= BigInt(rule.po_cap_minor)) reasons.push({ code: 'cap_exhausted' });
    }
    if (rule.stream_type === 'labor') {
      const slices = this.billingTimeSlices(rule.project_id, periodStart, periodEnd, selection);
      reasons.push(
        ...pendingTimeFinanceReviewSourceIds(slices.map((slice) => slice.row)).map((sourceId) => ({
          code: 'pending_time_finance_review',
          sourceId,
        })),
      );
      const candidateSourceIds = new Set(slices.map((slice) => slice.row.id));
      const eligibleSourceIds = new Set<string>();
      const workRange = this.selectedTimeRange(rule.project_id, periodStart, periodEnd, selection);
      const pending = this.sqlite
        .prepare(
          // Unsent hours of a person "Not billed to the client" never block an invoice.
          `SELECT id,approval_state FROM time_entry WHERE project_id=? AND work_date BETWEEN ? AND ? AND approval_state NOT IN ('approved','locked','rejected','void') AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id) AND NOT ${NOT_BILLED_TIME_ENTRY_SQL}`,
        )
        .all(rule.project_id, workRange.start, workRange.end) as Array<{
        id: string;
        approval_state: string;
      }>;
      reasons.push(
        ...pending
          .filter((row) => invoiceSourceSelected(selection, 'time', row.id))
          .map((row) => ({
            code: ['draft', 'needs_changes'].includes(row.approval_state)
              ? 'pending_time_submission'
              : 'pending_time_approval',
            sourceId: row.id,
          })),
      );
      const missingRateSources = new Set<string>();
      const missingOvertimeRateSources = new Set<string>();
      const reservedTimeSources = new Set<string>();
      const checkedOwnerFinanceSources = new Set<string>();
      for (const slice of slices) {
        const row = slice.row;
        // Missing rates are actionable even while PM-approved time awaits
        // Finance; diagnosing them does not make the source invoice eligible.
        if (
          ['approved', 'locked'].includes(row.approval_state) &&
          row.billability_state === 'pending' &&
          row.invoice_id === null &&
          slice.clientBillable &&
          this.billingSliceClientRate(
            principal,
            rule.project_id,
            slice,
            execution,
            billingRuleId,
          ) === null
        )
          missingRateSources.add(row.id);
        if (
          !['approved', 'locked'].includes(row.approval_state) ||
          row.billability_state !== 'billable' ||
          row.invoice_id !== null ||
          !slice.clientBillable
        )
          continue;
        if (!checkedOwnerFinanceSources.has(row.id)) {
          reasons.push(...ownerTimeFinanceConfigurationReasons(this.sqlite, row.id));
          checkedOwnerFinanceSources.add(row.id);
        }
        if (otherDraftReservations.has(`time:${row.id}`)) {
          reservedTimeSources.add(row.id);
          continue;
        }
        eligibleSourceIds.add(row.id);
        if (
          rule.billing_model === 'hybrid' &&
          this.billingSliceClientUnit(rule.project_id, slice) !== 'hourly'
        )
          reasons.push({ code: 'hybrid_requires_hourly_client_rates', sourceId: row.id });
        if (
          this.billingSliceClientRate(
            principal,
            rule.project_id,
            slice,
            execution,
            billingRuleId,
          ) === null
        ) {
          missingRateSources.add(row.id);
          if (slice.category === 'overtime' || slice.category === 'double_time')
            missingOvertimeRateSources.add(row.id);
        }
      }
      includedSourceCount = [...eligibleSourceIds].filter(
        (sourceId) => !missingRateSources.has(sourceId),
      ).length;
      excludedSourceCount = Math.max(0, candidateSourceIds.size - includedSourceCount);
      reasons.push(
        ...[...missingRateSources].map((sourceId) => ({
          // D12: say which rate is missing; overtime is never billed at $0 silently.
          code: missingOvertimeRateSources.has(sourceId)
            ? 'missing_overtime_client_rate'
            : 'missing_client_rate',
          sourceId,
        })),
        ...[...reservedTimeSources].map((sourceId) => ({
          code: 'source_already_reserved',
          sourceId,
        })),
      );
      const sourceSlices = new Map<string, BillingTimeSlice[]>();
      for (const slice of slices) {
        const current = sourceSlices.get(slice.row.id) ?? [];
        current.push(slice);
        sourceSlices.set(slice.row.id, current);
      }
      const sourceInvoiceStates = new Map(
        (
          this.sqlite
            .prepare(
              `SELECT source.source_id sourceId,invoice.state state
               FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
              WHERE invoice.project_id=? AND source.source_type='time'
                AND invoice.state NOT IN ('void','cancelled','superseded')`,
            )
            .all(rule.project_id) as Array<{ sourceId: string; state: string }>
        ).map((row) => [row.sourceId, row.state]),
      );
      timeReadiness = summarizeTimeReadiness(
        billingTimeReadinessRecords(this.sqlite, rule.project_id, workRange.start, workRange.end)
          .filter((row) => invoiceSourceSelected(selection, 'time', row.id))
          .map((row) => {
            const parts = sourceSlices.get(row.id) ?? [];
            return {
              id: row.id,
              workDate: row.workDate,
              minutes: row.minutes,
              approvalState: row.approvalState,
              billabilityState: row.billabilityState,
              invoiceId: row.invoiceId,
              pendingCorrection: row.pendingCorrection === 1,
              billingState: sourceInvoiceStates.get(row.id) ?? null,
              clientBillable: parts.some((part) => part.clientBillable),
            };
          }),
        reservedTimeSources,
        missingRateSources,
      );
      if (timeReadiness.recordCount === 0) {
        nearbyApprovedTimeDates = nearbyBillingTimeDates(
          this.sqlite,
          rule.project_id,
          periodStart,
          periodEnd,
        );
      }
    }
    if (
      rule.stream_type === 'expense' ||
      (rule.stream_type === 'labor' && rule.include_expenses === 1)
    ) {
      const expenseScope = invoiceExpenseScope(periodStart, periodEnd, selection);
      const candidates = this.sqlite
        .prepare(
          `SELECT id,spent_on,category,description,currency,approval_state,finance_approved_at,invoice_id,
                  CAST(amount_minor AS TEXT) amount_minor,
                  CAST(project_currency_amount_minor AS TEXT) project_currency_amount_minor,
                  CAST(billing_amount_minor AS TEXT) billing_amount_minor,
                  commercial_classification_state
             FROM ${currentExpenseSql(this.sqlite)} AS expense
            WHERE project_id=? AND ${expenseScope.where}
              AND approval_state NOT IN ('rejected','void')
              AND billing_state IN ('unlocked','locked')
              AND (billing_treatment LIKE 'reimbursable%' OR billing_treatment='allowance_per_diem'
                OR ${UNCLASSIFIED_REVIEWED_EXPENSE_SQL})
              AND NOT EXISTS (
                SELECT 1 FROM record_correction_link rcl
                JOIN expense correction ON correction.id=rcl.correction_id
                WHERE rcl.record_type='expense'
                  AND ((rcl.original_id=expense.id AND correction.approval_state='approved')
                    OR (rcl.correction_id=expense.id AND correction.approval_state<>'approved'))
              )
              AND ${NOT_RECOVERED_FROM_SUPPLIER_SQL}`,
        )
        .all(rule.project_id, ...expenseScope.args) as Array<{
        id: string;
        spent_on: string;
        category: string;
        description: string;
        currency: string;
        approval_state: string;
        finance_approved_at: string | null;
        invoice_id: string | null;
        amount_minor: string;
        project_currency_amount_minor: string | null;
        billing_amount_minor: string | null;
        commercial_classification_state: string;
      }>;
      reasons.push(
        ...candidates
          .filter(
            (candidate) =>
              invoiceSourceSelected(selection, 'expense', candidate.id) &&
              candidate.commercial_classification_state === 'unclassified',
          )
          .map((candidate) => ({ code: 'missing_expense_classification', sourceId: candidate.id })),
      );
      const pending = this.sqlite
        .prepare(
          `SELECT id FROM ${currentExpenseSql(this.sqlite)} AS expense WHERE project_id=? AND ${expenseScope.where} AND invoice_id IS NULL AND approval_state NOT IN ('rejected','void') AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND ((rcl.original_id=expense.id AND correction.approval_state='approved') OR (rcl.correction_id=expense.id AND correction.approval_state<>'approved'))) AND (billing_treatment LIKE 'reimbursable%' OR billing_treatment IN ('allowance_per_diem') OR ${UNCLASSIFIED_REVIEWED_EXPENSE_SQL}) AND (approval_state!='approved' OR finance_approved_at IS NULL) AND ${NOT_RECOVERED_FROM_SUPPLIER_SQL}`,
        )
        .all(rule.project_id, ...expenseScope.args) as Array<{ id: string }>;
      reasons.push(
        ...pending
          .filter((row) => invoiceSourceSelected(selection, 'expense', row.id))
          .map((row) => ({ code: 'pending_expense_approval', sourceId: row.id })),
      );
      const missingProjections = this.sqlite
        .prepare(
          `SELECT id,currency FROM ${currentExpenseSql(this.sqlite)} AS expense
            WHERE project_id=? AND ${expenseScope.where} AND invoice_id IS NULL
              AND approval_state='approved' AND finance_approved_at IS NOT NULL AND commercial_classification_state IN ('classified','legacy_classified')
              AND (billing_treatment LIKE 'reimbursable%' OR billing_treatment='allowance_per_diem')
              AND (
                (currency<>? AND (project_currency_amount_minor IS NULL OR billing_amount_minor IS NULL))
                OR
                (currency=? AND commercial_classification_state='classified'
                  AND (project_currency_amount_minor IS NULL OR billing_amount_minor IS NULL))
              )
              AND ${NOT_RECOVERED_FROM_SUPPLIER_SQL}`,
        )
        .all(
          rule.project_id,
          ...expenseScope.args,
          rule.rule_currency,
          rule.rule_currency,
        ) as Array<{
        id: string;
        currency: string;
      }>;
      reasons.push(
        ...missingProjections
          .filter((row) => invoiceSourceSelected(selection, 'expense', row.id))
          .map((row) => ({
            code:
              row.currency === rule.rule_currency
                ? 'missing_expense_finance_projection'
                : 'missing_expense_currency_conversion',
            sourceId: row.id,
          })),
      );
      const missingProjectionIds = new Set(missingProjections.map((row) => row.id));
      const eligibleExpenses = candidates.filter(
        (candidate) =>
          invoiceSourceSelected(selection, 'expense', candidate.id) &&
          candidate.approval_state === 'approved' &&
          candidate.finance_approved_at !== null &&
          candidate.commercial_classification_state !== 'unclassified' &&
          candidate.invoice_id === null &&
          !missingProjectionIds.has(candidate.id) &&
          !otherDraftReservations.has(`expense:${candidate.id}`),
      );
      for (const expense of eligibleExpenses)
        includedExpenseRows.push({
          id: expense.id,
          spentOn: expense.spent_on,
          category: expense.category,
          description: expense.description,
          amountMinor:
            expense.billing_amount_minor ??
            expense.project_currency_amount_minor ??
            expense.amount_minor,
        });
      reasons.push(
        ...candidates
          .filter(
            (candidate) =>
              invoiceSourceSelected(selection, 'expense', candidate.id) &&
              candidate.invoice_id === null &&
              otherDraftReservations.has(`expense:${candidate.id}`),
          )
          .map((candidate) => ({ code: 'source_already_reserved', sourceId: candidate.id })),
      );
      includedSourceCount += eligibleExpenses.length;
      excludedSourceCount += Math.max(0, candidates.length - eligibleExpenses.length);
    }
    if (rule.stream_type === 'milestone') {
      const milestoneScope = invoiceMilestoneScope(
        periodStart, periodEnd, selection?.filter((ref) => ref.type === 'milestone').map((ref) => ref.id),
      );
      const milestones = this.sqlite
        .prepare(
          `SELECT id FROM project_milestone WHERE project_id=? AND approval_state IN ('approved','final') AND invoice_id IS NULL AND ${milestoneScope.where}`,
        )
        .all(rule.project_id, ...milestoneScope.args) as Array<{ id: string }>;
      const selectedMilestones = milestones.filter(milestone => invoiceSourceSelected(selection, 'milestone', milestone.id));
      includedSourceCount = selectedMilestones.filter(
        (milestone) => !otherDraftReservations.has(`milestone:${milestone.id}`),
      ).length;
      reasons.push(
        ...selectedMilestones
          .filter((milestone) => otherDraftReservations.has(`milestone:${milestone.id}`))
          .map((milestone) => ({ code: 'source_already_reserved', sourceId: milestone.id })),
      );
      excludedSourceCount = milestones.length - includedSourceCount;
    }
    // Source reasons are filtered at the typed time/expense seams above.
    const state = reasons.length ? 'incomplete' : explicitlyClosed ? 'already_closed' : 'ready';
    const hasPositiveDraftAmount =
      state === 'ready' &&
      this.hasPositiveDraftAmount(
        rule,
        periodStart,
        periodEnd,
        billingRuleId,
        principal,
        execution,
        existingInvoice?.state === 'draft' ? existingInvoice.id : null,
        selection,
      );
    return {
      state,
      reasons,
      projectId: rule.project_id,
      streamType: rule.stream_type,
      includedSourceCount,
      excludedSourceCount,
      timeReadiness,
      nearbyApprovedTimeDates,
      includedExpenseRows,
      includedExpenseSubtotalMinor: includedExpenseRows
        .reduce((sum, row) => sum + BigInt(row.amountMinor), 0n)
        .toString(),
      hasPositiveFixedFee,
      hasPositiveDraftAmount,
      // Client-side assignment extras (per diem, allowance) the invoice would add.
      assignmentExtras:
        this.extrasCarrier(
          rule.project_id,
          rule.stream_type,
          periodStart,
          periodEnd,
          currentInvoiceId ?? (existingInvoice?.state === 'draft' ? existingInvoice.id : null),
        ) && !(rule.billing_model === 'all_in' && rule.fixed_price_minor !== null)
          ? this.invoiceExtraCharges(
              rule.project_id,
              periodStart,
              periodEnd,
              currentInvoiceId ?? (existingInvoice?.state === 'draft' ? existingInvoice.id : ''),
            ).map((charge) => ({
              workerId: charge.workerId,
              kind: charge.kind,
              basis: charge.basis,
              units: charge.units.length,
              rateMinor: charge.rateMinor.toString(),
              amountMinor: charge.amountMinor.toString(),
              currency: charge.currency,
            }))
          : [],
      existingInvoiceId: existingInvoice?.id ?? null,
      existingInvoiceState: existingInvoice?.state ?? null,
    } as const;
  }

  private invoiceMinimumDays(
    principal: Principal | null,
    projectId: string,
    billingRuleId: string,
    periodStart: string,
    periodEnd: string,
    selection: readonly InvoiceCompositionSourceRef[] | undefined,
    pricedDays: ReadonlyMap<
      string,
      { workerId: string; workDate: string; minutes: number; rate: bigint; sourceIds?: Set<string> }
    >,
  ) {
    if (!selection) {
      // When another invoice already charged some hours of this day, its frozen minutes also
      // count toward the contractual threshold. Only the residual can be billed.
      const prior = this.sqlite
        .prepare(
          `SELECT t.worker_id AS workerId,t.work_date AS workDate,
            SUM(COALESCE(json_extract(l.snapshot_json,'$.commercialBilledMinutes'),l.quantity_numerator)) AS minutes,
            MAX(l.unit_price_minor) AS rate
           FROM time_entry t JOIN invoice i ON i.id=t.invoice_id
           JOIN invoice_line l ON l.invoice_id=i.id AND l.source_type='time' AND l.source_id=t.id
          WHERE t.project_id=? AND t.work_date BETWEEN ? AND ? AND l.quantity_denominator=60
            AND i.state NOT IN ('draft','void','cancelled','superseded')
          GROUP BY t.worker_id,t.work_date`,
        )
        .all(projectId, periodStart, periodEnd) as {
        workerId: string;
        workDate: string;
        minutes: number;
        rate: number;
      }[];
      const history = new Map(prior.map((row) => [row.workerId + ':' + row.workDate, row]));
      return [...pricedDays.values()].map((day) => {
        const old = history.get(day.workerId + ':' + day.workDate);
        return {
          ...day,
          sourceIds: day.sourceIds ?? new Set<string>(),
          minutes: day.minutes + (old?.minutes ?? 0),
          rate: old && BigInt(old.rate) > day.rate ? BigInt(old.rate) : day.rate,
        };
      });
    }
    const ids = selection.filter((ref) => ref.type === 'minimum_top_up').map((ref) => ref.id);
    if (!ids.length || !principal) return [];
    const selectedHours = new Set(
      selection.filter((ref) => ref.type === 'time').map((ref) => ref.id),
    );
    return selectableDailyMinimums(
      this.sqlite,
      principal,
      { projectId, billingRuleId, periodStart, periodEnd },
      ids,
    )
      .filter((source) => ids.includes(source.id))
      .map((source) => {
        const day = pricedDays.get(source.workerId + ':' + source.date);
        const entireDay =
          day &&
          day.minutes === source.workedMinutes &&
          source.selectedDependencies.every((id) => selectedHours.has(id));
        return {
          workerId: source.workerId,
          workDate: source.date,
          minutes: source.workedMinutes,
          rate: entireDay ? day.rate : BigInt(source.rateMinor),
          sourceIds: new Set(source.selectedDependencies),
        };
      });
  }
  /** Read-only mirror of the draft's positive-subtotal gate. Keep money in minor units. */
  private hasPositiveDraftAmount(
    rule: {
      project_id: string;
      stream_type: string;
      include_expenses: number;
      billing_model: string;
      rule_currency: Currency;
      fixed_price_minor: string | null;
      fixed_amount_minor: string | null;
      included_minutes: number | null;
      po_cap_minor: string | null;
    },
    periodStart: string,
    periodEnd: string,
    billingRuleId: string,
    principal: Principal | null,
    execution: FencedJobExecution | undefined,
    existingInvoiceId: string | null,
    selection?: readonly InvoiceCompositionSourceRef[],
  ): boolean {
    const lines: Array<{ sourceType: string; sourceId: string; amount: bigint }> = [];
    const fixedAmount =
      rule.stream_type === 'labor' && rule.billing_model === 'all_in'
        ? rule.fixed_price_minor
        : rule.billing_model === 'hybrid'
          ? rule.fixed_amount_minor
          : null;
    if (fixedAmount !== null)
      lines.push({
        sourceType: 'fixed_price',
        sourceId: `${rule.project_id}:${rule.stream_type}:${periodStart}:${periodEnd}:fixed`,
        amount: BigInt(fixedAmount),
      });
    if (
      rule.stream_type === 'labor' &&
      !(rule.billing_model === 'all_in' && fixedAmount !== null)
    ) {
      let includedRemaining =
        rule.billing_model === 'hybrid' ? Math.max(0, rule.included_minutes ?? 0) : 0;
      const daily = new Map<
        string,
        { minutes: number; rate: bigint; workerId: string; workDate: string }
      >();
      const charges = new ClientLaborChargeAllocator(this.sqlite, existingInvoiceId ?? '');
      const priced = this.billingTimeSlices(rule.project_id, periodStart, periodEnd, selection).filter(
        (slice) =>
          ['approved', 'locked'].includes(slice.row.approval_state) &&
          slice.row.billability_state === 'billable' &&
          slice.row.invoice_id === null &&
          slice.clientBillable,
      );
      const plan = this.billedMinutesPlan(rule.project_id, priced);
      for (const slice of priced) {
        const row = slice.row;
        const rate = this.billingSliceClientRate(
          principal,
          rule.project_id,
          slice,
          execution,
          billingRuleId,
        );
        if (rate === null) return false;
        const sliceMinutes = plan?.minutes.get(`${row.id}:${slice.sliceIndex}`) ?? slice.minutes;
        const billableMinutes =
          rule.billing_model === 'hybrid'
            ? Math.max(0, sliceMinutes - Math.min(sliceMinutes, includedRemaining))
            : sliceMinutes;
        if (rule.billing_model === 'hybrid')
          includedRemaining = Math.max(0, includedRemaining - sliceMinutes);
        if (billableMinutes === 0) continue;
        lines.push({
          sourceType: 'time',
          sourceId: row.id,
          amount: charges.charge({
            sourceId: row.id,
            projectId: rule.project_id,
            workerId: row.worker_id,
            workDate: row.work_date,
            minutes: billableMinutes,
            currency: rule.rule_currency,
            unit: this.billingSliceClientUnit(rule.project_id, slice),
            rateMinor: rate,
            groupKey: `${row.worker_id}:${slice.category}`,
          }).amountMinor,
        });
        const key = `${row.worker_id}:${row.work_date}`;
        const day = daily.get(key) ?? {
          minutes: 0,
          rate: 0n,
          workerId: row.worker_id,
          workDate: row.work_date,
        };
        day.minutes += billableMinutes;
        day.rate = day.rate > rate ? day.rate : rate;
        if (this.billingSliceClientUnit(rule.project_id, slice) === 'hourly') daily.set(key, day);
      }
      const minimum = this.sqlite
        .prepare('SELECT client_daily_minimum_minutes FROM project WHERE id=?')
        .get(rule.project_id) as { client_daily_minimum_minutes: number | null } | undefined;
      if (minimum?.client_daily_minimum_minutes) {
        const days = this.invoiceMinimumDays(principal,rule.project_id,billingRuleId,periodStart,periodEnd,selection,daily);
        const holders = dailyMinimumHolders(this.sqlite,rule.project_id);
        for (const day of days) {
          const holder=holders.get(dailyMinimumLineId(rule.project_id,day.workerId,day.workDate));
          if (holder && holder.id !== existingInvoiceId) continue;
          if (
            this.invoiceOverrideScope?.value.people.some(
              (person) => person.workerId === day.workerId && person.billedMinutes !== null,
            )
          )
            continue;
          const topUp = Math.max(0, minimum.client_daily_minimum_minutes - day.minutes);
          if (topUp === 0) continue;
          lines.push({
            sourceType: 'billing_adjustment',
            sourceId: `${rule.project_id}:${day.workerId}:${day.workDate}:daily-minimum`,
            amount: dailyMinimumTopUp(
              money(rule.rule_currency, day.rate),
              day.minutes,
              minimum.client_daily_minimum_minutes,
            ).minorUnits,
          });
        }
      }
    }
    if (
      rule.stream_type === 'expense' ||
      (rule.stream_type === 'labor' && rule.include_expenses === 1)
    ) {
      const expenseScope = invoiceExpenseScope(periodStart, periodEnd, selection);
      const expenses = this.sqlite
        .prepare(
          `SELECT id,CAST(amount_minor AS TEXT) amount_minor,CAST(project_currency_amount_minor AS TEXT) project_currency_amount_minor,CAST(billing_amount_minor AS TEXT) billing_amount_minor FROM ${currentExpenseSql(this.sqlite)} AS expense WHERE project_id=? AND ${expenseScope.where} AND approval_state='approved' AND finance_approved_at IS NOT NULL AND commercial_classification_state IN ('classified','legacy_classified') AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND ((rcl.original_id=expense.id AND correction.approval_state='approved') OR (rcl.correction_id=expense.id AND correction.approval_state<>'approved'))) AND (billing_treatment LIKE 'reimbursable%' OR billing_treatment='allowance_per_diem') AND billing_state IN ('unlocked','locked') AND invoice_id IS NULL AND ${NOT_RECOVERED_FROM_SUPPLIER_SQL} ORDER BY spent_on,id`,
        )
        .all(rule.project_id, ...expenseScope.args) as Array<{
        id: string;
        amount_minor: string;
        project_currency_amount_minor: string | null;
        billing_amount_minor: string | null;
      }>;
      const billedExpenses = expenses.filter((expense) =>
        invoiceSourceSelected(selection, 'expense', expense.id),
      );
      const nights = this.invoiceNightsPlan({
        projectId: rule.project_id,
        invoiceId: existingInvoiceId ?? '',
        currency: rule.rule_currency,
        periodStart,
        periodEnd,
        expenseIds: billedExpenses.map((expense) => expense.id),
      });
      for (const expense of billedExpenses) {
        const full = BigInt(
          expense.billing_amount_minor ?? expense.project_currency_amount_minor ?? expense.amount_minor,
        );
        const reduced = nights.reduce.get(expense.id);
        const quantity = reduced
          ? (this.sqlite.prepare(`SELECT quantity FROM ${currentExpenseSql(this.sqlite)} WHERE id=?`).get(expense.id) as { quantity: number })
              .quantity
          : 0;
        lines.push({
          sourceType: 'expense',
          sourceId: expense.id,
          amount: reduced ? (full / BigInt(quantity)) * BigInt(quantity - reduced.removed) : full,
        });
      }
      for (const line of nights.lines)
        lines.push({
          sourceType: 'billing_adjustment',
          sourceId: nightLineSourceId(line, rule.project_id),
          amount: line.amountMinor,
        });
    } else if (rule.stream_type === 'milestone') {
      const milestoneScope = invoiceMilestoneScope(
        periodStart, periodEnd, selection?.filter((ref) => ref.type === 'milestone').map((ref) => ref.id),
      );
      const milestones = this.sqlite
        .prepare(
          `SELECT id,CAST(amount_minor AS TEXT) amount_minor FROM project_milestone WHERE project_id=? AND approval_state IN ('approved','final') AND invoice_id IS NULL AND ${milestoneScope.where} ORDER BY due_on,id`,
        )
        .all(rule.project_id, ...milestoneScope.args) as Array<{
        id: string;
        amount_minor: string;
      }>;
      for (const milestone of milestones.filter(row => invoiceSourceSelected(selection, 'milestone', row.id)))
        lines.push({
          sourceType: 'milestone',
          sourceId: milestone.id,
          amount: BigInt(milestone.amount_minor),
        });
    }
    // Per diem / allowances count where this stream carries them (an expenses invoice holding
    // only per diem is a valid invoice).
    if (
      this.extrasCarrier(rule.project_id, rule.stream_type, periodStart, periodEnd, existingInvoiceId) &&
      !(rule.billing_model === 'all_in' && fixedAmount !== null)
    )
      for (const charge of this.invoiceExtraCharges(
        rule.project_id,
        periodStart,
        periodEnd,
        existingInvoiceId ?? '',
      ))
        lines.push({
          sourceType: 'billing_adjustment',
          sourceId: `${rule.project_id}:${charge.workerId}:${charge.kind}:${charge.basis}:${charge.rateMinor}:${charge.units[0]}`,
          amount: charge.amountMinor,
        });
    let subtotal = 0n;
    const priorBySource = new Map<string, bigint>();
    for (const line of lines) {
      let amount = line.amount;
      if (rule.billing_model === 'capped_tm') {
        const key = `${line.sourceType}\u0000${line.sourceId}`;
        let prior = priorBySource.get(key);
        if (prior === undefined) {
          const allocations = this.sqlite
            .prepare(
              "SELECT CAST(m.allocated_minor AS TEXT) amount FROM invoice_commercial_source_manifest m JOIN invoice historical ON historical.id=m.invoice_id WHERE historical.project_id=? AND historical.state IN ('issued','sent','partially_paid','paid','overdue') AND m.source_type=? AND m.source_id=? AND m.allocated_minor IS NOT NULL",
            )
            .all(rule.project_id, line.sourceType, line.sourceId) as Array<{ amount: string }>;
          prior = allocations.reduce((sum, allocation) => sum + BigInt(allocation.amount), 0n);
        }
        const consumed = prior > 0n ? (prior < amount ? prior : amount) : 0n;
        amount -= consumed;
        priorBySource.set(key, prior - consumed);
      }
      subtotal += amount;
    }
    if (rule.billing_model === 'capped_tm' && rule.po_cap_minor !== null) {
      const consumed = (
        this.sqlite
          .prepare(
            `SELECT CAST(${invoiceFunctionalSubtotalSql()} AS TEXT) amount FROM invoice WHERE project_id=? AND id<>? AND state IN ('draft','approved','issued','sent','partially_paid','paid','overdue')`,
          )
          .all(rule.project_id, existingInvoiceId ?? '') as Array<{ amount: string }>
      ).reduce((sum, invoice) => sum + BigInt(invoice.amount), 0n);
      const remaining = BigInt(rule.po_cap_minor) - consumed;
      if (subtotal > remaining) subtotal = remaining;
    }
    return subtotal > 0n;
  }

  private invoiceCompositionService() {
    return new InvoiceCompositionService(this.sqlite, {
      authorize: (principal) => {
        this.assertActive(principal);
        if (
          !canManageBilling(principal) ||
          !this.sqlite
            .prepare("SELECT 1 FROM user WHERE id=? AND role=? AND status='active'")
            .get(principal.userId, principal.role)
        )
          throw new AccessDeniedError('Finance role required');
        this.assertLiveSession(principal);
      },
      readiness: (principal, input) =>
        this.billingReadinessCore(
          input.billingRuleId,
          input.periodStart,
          input.periodEnd,
          principal,
          undefined,
          input.sources,
        ),
      draft: (principal, input, refreshInvoiceId) =>
        this.createInvoiceDraftCore(
          input.billingRuleId,
          input.periodStart,
          input.periodEnd,
          principal,
          undefined,
          undefined,
          input.sources,
          refreshInvoiceId,
        ),
      approve: (principal, source) => this.approveSourceForInvoice(principal, source),
    });
  }

  /**
   * "Approve & include" for one invoice source, from whatever pre-approval state the worker
   * left it in: draft → submitted (on the worker's behalf), reviewer-returned → submitted
   * (accepted as recorded), submitted → approved, then the Finance acceptance. Owner and
   * Finance only. D6 (2026-11-23): the operational steps (submit on behalf, accept returned,
   * approve submitted) are the owner's; Finance only takes the finance step on records the
   * owner or the project manager already approved. Every step is the existing audited
   * lifecycle command.
   */
  private approveSourceForInvoice(principal: Principal, source: InvoiceCompositionSourceRef): void {
    if (!['owner_admin', 'finance_admin'].includes(principal.role))
      throw new AccessDeniedError('Owner or Finance approval required');
    const table = source.type === 'time' ? 'time_entry' : 'expense';
    const read = () =>
      this.sqlite
        .prepare(`SELECT approval_state,finance_approved_at,version FROM ${table} WHERE id=?`)
        .get(source.id) as
        | { approval_state: string; finance_approved_at: string | null; version: number }
        | undefined;
    let row = read();
    if (!row) throw new ValidationError('Invoice source not found');
    if (principal.role === 'finance_admin' && row.approval_state !== 'approved')
      throw new AccessDeniedError('Owner or project manager approval required');
    if (row.approval_state === 'draft') {
      if (source.type === 'time')
        this.submitTime(principal, source.id, row.version, { onBehalfForInvoice: true });
      else this.submitExpense(principal, source.id, row.version, { onBehalfForInvoice: true });
      row = read()!;
    } else if (row.approval_state === 'needs_changes') {
      const reason = 'Accepted as recorded from invoice preparation';
      if (source.type === 'time') this.time.acceptReturnedTime(principal, source.id, row.version, reason);
      else this.acceptReturnedExpense(principal, source.id, row.version, reason);
      row = read()!;
    }
    if (row.approval_state === 'submitted') {
      // Owner only (Finance was refused above, D6).
      if (source.type === 'time') this.decideOperationalTime(principal, source.id, 'approved');
      else this.decideOperationalExpense(principal, source.id, 'approved');
      row = read()!;
    }
    if (row.approval_state !== 'approved')
      throw new ConflictError('Submitted or operationally approved source required');
    if (!row.finance_approved_at) {
      if (principal.role === 'owner_admin') {
        this.assertCombinedApprovalOwner(principal);
        if (
          !acceptOwnerFinanceApproval(this.sqlite, principal, table, source.id, 'invoice_composition')
        )
          throw new ConflictError('Approved unlocked source required');
      } else if (source.type === 'time') this.financeApproveTime(principal, source.id, true);
      else this.financeApproveExpense(principal, source.id);
    }
  }

  /** Reviewer-returned expense accepted exactly as recorded (invoice preparation). */
  private acceptReturnedExpense(principal: Principal, id: string, baseVersion: number, reason: string, origin: 'invoice_prep' | 'project_review' = 'invoice_prep') {
    this.transaction(() => {
      const row = this.sqlite
        .prepare(
          'SELECT project_id,worker_id,approval_state,version,invoice_id,billing_state,billing_lock_id,receipt_required,receipt_document_id FROM expense WHERE id=?',
        )
        .get(id) as Record<string, string | number | null> | undefined;
      if (!row) throw new ValidationError('Expense not found');
      this.assertOperationalReviewer(principal, String(row.project_id));
      if (row.approval_state !== 'needs_changes')
        throw new ConflictError('Expense is not returned for changes');
      if (row.version !== baseVersion) throw new ConflictError('Expense changed before acceptance');
      if (row.invoice_id || row.billing_state !== 'unlocked' || row.billing_lock_id)
        throw new ConflictError('Expense locked before acceptance');
      if (Number(row.receipt_required) === 1 && !row.receipt_document_id)
        throw new ConflictError('Expense receipt required for submission');
      if (
        this.sqlite
          .prepare(
            "SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND rcl.original_id=? AND correction.approval_state NOT IN ('rejected','void') LIMIT 1",
          )
          .get(id)
      )
        throw new ConflictError('The worker is already correcting this expense');
      const timestamp = now();
      const changed = this.sqlite
        .prepare(
          "UPDATE expense SET approval_state='submitted',submitted_at=?,updated_at=?,version=version+1 WHERE id=? AND approval_state='needs_changes' AND version=? AND invoice_id IS NULL AND billing_state='unlocked' AND billing_lock_id IS NULL",
        )
        .run(timestamp, timestamp, id, baseVersion);
      if (changed.changes !== 1) throw new ConflictError('Expense changed before acceptance');
      this.sqlite
        .prepare(
          'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(newId(), 'expense', id, 'needs_changes', 'submitted', principal.userId, reason, timestamp);
      this.audit(principal, 'expense.submit', 'expense', id, {
        baseVersion,
        workerId: row.worker_id,
        fromState: 'needs_changes',
        acceptedAsIs: true,
        onBehalfOfWorker: true,
        origin,
        reason,
      });
    });
  }

  /**
   * Invoice preparation "Approve & include": approve the reviewed records of one project in
   * one immediate transaction. All-or-nothing on what the user saw (project, versions,
   * nothing reserved); records that cannot be approved for a rule reason (receipt missing,
   * linked meal draft, open worker correction, unclassified expense) are skipped and
   * reported instead of failing the whole batch. A repeated request key replays.
   * `simulate` runs the same commands for a projection; the caller rolls them back.
   */
  approvePendingForInvoice(
    principal: Principal,
    input: Readonly<{
      projectId: string;
      sources: readonly InvoiceCompositionSourceRef[];
      requestKey: string;
      periodStart?: string;
      periodEnd?: string;
      simulate?: boolean;
    }>,
  ): {
    approved: InvoiceCompositionSourceRef[];
    skipped: Array<{ type: 'time' | 'expense'; id: string; reason: string }>;
    replayed: boolean;
  } {
    this.assertActive(principal);
    if (!['owner_admin', 'finance_admin'].includes(principal.role))
      throw new AccessDeniedError('Owner or Finance approval required');
    this.assertLiveSession(principal);
    if (!/^[A-Za-z0-9:._-]{8,200}$/u.test(input.requestKey))
      throw new ValidationError('A valid request key is required');
    if (!Array.isArray(input.sources) || input.sources.length < 1 || input.sources.length > 1000)
      throw new ValidationError('Select between 1 and 1000 records');
    return this.transaction(() => {
      if (
        !input.simulate &&
        this.sqlite
          .prepare(
            `SELECT 1 FROM audit_event WHERE entity_type='project' AND entity_id=?
               AND (action='invoice.approve_on_behalf' OR (action='project.update'
                 AND json_extract(metadata_json,'$.event')='invoice_prep.approve_on_behalf'))
               AND json_extract(metadata_json,'$.requestKey')=? LIMIT 1`,
          )
          .get(input.projectId, input.requestKey)
      )
        return { approved: [], skipped: [], replayed: true };
      const approved: InvoiceCompositionSourceRef[] = [];
      const skipped: Array<{ type: 'time' | 'expense'; id: string; reason: string }> = [];
      const seen = new Set<string>();
      const plan: Array<{ ref: InvoiceCompositionSourceRef; worker: string; minutes: number; linkedExpenseId?: string }> = [];
      // Validate the entire batch before the first lifecycle mutation.
      for (const ref of input.sources) {
        if (!['time', 'expense'].includes(ref?.type) || typeof ref.id !== 'string' || !Number.isSafeInteger(ref.version))
          throw new ValidationError('Valid typed source IDs and current versions are required');
        const key = `${ref.type}:${ref.id}`;
        if (seen.has(key)) throw new ValidationError('Duplicate invoice source');
        seen.add(key);
        const time = ref.type === 'time';
        const row = this.sqlite
          .prepare(
            time
              ? `SELECT project_id,worker_id,work_date day,approval_state,finance_approved_at,version,invoice_id,billing_status lock_state,minutes,
                   (SELECT 1 FROM operational_time_expense_request r WHERE r.time_entry_id=time_entry.id LIMIT 1) linked,
                   (SELECT e.id FROM operational_time_expense_request r JOIN expense e ON e.id=r.expense_id WHERE r.time_entry_id=time_entry.id LIMIT 1) linked_expense,
                   (SELECT 1 FROM operational_time_expense_request r JOIN expense e ON e.id=r.expense_id WHERE r.time_entry_id=time_entry.id
                      AND e.receipt_required=1 AND e.receipt_document_id IS NULL AND e.approval_state='draft' LIMIT 1) linked_receipt_missing,
                   NULL receipt_missing,NULL unclassified FROM time_entry WHERE id=?`
              : `SELECT project_id,worker_id,spent_on day,approval_state,finance_approved_at,version,invoice_id,billing_state lock_state,0 minutes,
                   NULL linked,NULL linked_expense,NULL linked_receipt_missing,(receipt_required=1 AND receipt_document_id IS NULL) receipt_missing,
                   (commercial_classification_state='unclassified') unclassified FROM expense WHERE id=?`,
          )
          .get(ref.id) as Record<string, string | number | null> | undefined;
        if (!row || row.project_id !== input.projectId)
          throw new AccessDeniedError('Selected record is outside this project');
        if (
          input.periodStart &&
          input.periodEnd &&
          (String(row.day) < input.periodStart || String(row.day) > input.periodEnd)
        )
          throw new ValidationError('Selected record is outside the invoice period');
        if (row.version !== ref.version)
          throw new ConflictError('Selected record changed. Reload before approving.');
        if (
          row.invoice_id ||
          this.sqlite
            .prepare(
              `SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id WHERE source.source_type=? AND source.source_id=? AND invoice.state NOT IN ('void','cancelled','superseded') LIMIT 1`,
            )
            .get(ref.type, ref.id)
        )
          throw new ConflictError('Reserved source cannot be approved');
        const state = String(row.approval_state);
        const skip = (reason: string) => skipped.push({ type: time ? 'time' : 'expense', id: ref.id, reason });
        // Finance approves only what the worker sent. The Owner has absolute powers on every
        // user (owner decision 2026-11-25, superseding 2026-11-19): any draft or returned entry
        // is submitted on the person's behalf and approved in one audited step.
        if (['draft', 'needs_changes'].includes(state) && principal.role !== 'owner_admin')
          skip('not_submitted');
        else if (!['draft', 'needs_changes', 'submitted', 'approved'].includes(state)) skip('not_approvable');
        else if (state === 'approved' && row.finance_approved_at) skip('already_approved');
        else if (principal.role === 'finance_admin' && state !== 'approved')
          // D6: the owner or the project manager approves what the worker sent.
          skip('owner_pm_approval_required');
        else if (principal.role === 'finance_admin' && row.worker_id === principal.userId)
          skip('own_record');
        else if (principal.role === 'finance_admin' && time && isSupplierTimeEntry(this.sqlite, ref.id))
          skip('supplier_owner_only');
        else if (Number(row.linked_receipt_missing) === 1 && state === 'draft') skip('linked_meal_receipt_missing');
        else if (Number(row.receipt_missing) === 1 && ['draft', 'needs_changes'].includes(state))
          skip('receipt_missing');
        else if (Number(row.unclassified) === 1) skip('missing_expense_classification');
        else if (
          ['draft', 'needs_changes', 'approved'].includes(state) &&
          this.sqlite
            .prepare(
              `SELECT 1 FROM record_correction_link link WHERE link.record_type=? AND link.original_id=?
                 AND EXISTS (SELECT 1 FROM ${time ? 'time_entry' : 'expense'} c WHERE c.id=link.correction_id AND c.approval_state NOT IN ('rejected','void')) LIMIT 1`,
            )
            .get(time ? 'time_entry' : 'expense', ref.id)
        )
          skip('open_correction');
        else
          plan.push({
            ref: { type: ref.type, id: ref.id, version: ref.version },
            worker: String(row.worker_id),
            minutes: Number(row.minutes ?? 0),
            ...(state === 'draft' && Number(row.linked) === 1 && row.linked_expense
              ? { linkedExpenseId: String(row.linked_expense) }
              : {}),
          });
      }
      for (const item of plan) {
        if (item.linkedExpenseId) {
          // A day's time and its meal are submitted together (existing rule): submit both
          // on the worker's behalf; the meal then waits for its own expense invoice.
          this.submitTime(principal, item.ref.id, item.ref.version, {
            linkedWeekSubmission: true,
            onBehalfForInvoice: true,
          });
          const meal = this.sqlite
            .prepare('SELECT approval_state,version FROM expense WHERE id=?')
            .get(item.linkedExpenseId) as { approval_state: string; version: number } | undefined;
          if (meal?.approval_state === 'draft')
            this.submitExpense(principal, item.linkedExpenseId, meal.version, { onBehalfForInvoice: true });
        }
        this.approveSourceForInvoice(principal, item.ref);
        approved.push(item.ref);
      }
      if (!input.simulate && plan.length)
        // Grouped evidence next to the per-record lifecycle events (reviewed action, 0079).
        this.audit(principal, 'invoice.approve_on_behalf', 'project', input.projectId, {
          event: 'invoice_prep.approve_on_behalf',
          projectId: input.projectId,
          actorRole: principal.role,
          periodStart: input.periodStart ?? null,
          periodEnd: input.periodEnd ?? null,
          workerIds: [...new Set(plan.map((item) => item.worker))].sort(),
          refs: plan.map((item) => item.ref),
          minutes: plan.reduce((total, item) => total + item.minutes, 0),
          expenseCount: plan.filter((item) => item.ref.type === 'expense').length,
          skipped,
          requestKey: input.requestKey,
        });
      return { approved, skipped, replayed: false };
    });
  }

  /**
   * "Split into overtime" (owner request 2026-12-03): move part of one entry's hours to
   * overtime in one action, e.g. 10:30 → 8:00 work + 2:30 overtime. Owner and Finance only.
   * - Draft: the draft keeps the regular hours and a second draft holds the overtime.
   * - Approved: the existing append-only correction replaces the entry with the regular
   *   hours, and a new overtime entry holds the rest. The Owner's split is approved at once
   *   (same audited steps as "Approve & include"); Finance's waits for the Owner/PM approval.
   * Timed entries keep their clock: the overtime part is the end of the shift. One audit row
   * (time.split_overtime) links the entries; a repeated request key replays.
   */
  splitTimeIntoOvertime(
    principal: Principal,
    input: Readonly<{
      timeEntryId: string;
      version: number;
      overtimeMinutes: number;
      reason: string;
      requestKey: string;
    }>,
  ): {
    regularEntryId: string;
    overtimeEntryId: string;
    regularMinutes: number;
    overtimeMinutes: number;
    state: 'draft' | 'submitted' | 'approved';
    replayed: boolean;
  } {
    this.assertActive(principal);
    if (!['owner_admin', 'finance_admin'].includes(principal.role))
      throw new AccessDeniedError('Owner or Finance required');
    this.assertLiveSession(principal);
    const reason = String(input.reason ?? '').trim();
    if (reason.length > 2000) throw new ValidationError('The note must be 2000 characters or fewer');
    if (!/^[A-Za-z0-9:._-]{8,200}$/u.test(input.requestKey))
      throw new ValidationError('A valid request key is required');
    if (!Number.isSafeInteger(input.overtimeMinutes) || input.overtimeMinutes < 1)
      throw new ValidationError('Overtime must be more than 0');
    return this.transaction(() => {
      const prior = this.sqlite
        .prepare(
          `SELECT metadata_json FROM audit_event WHERE action='time.split_overtime' AND entity_type='time_entry'
             AND entity_id=? AND json_extract(metadata_json,'$.requestKey')=? LIMIT 1`,
        )
        .get(input.timeEntryId, input.requestKey) as { metadata_json: string } | undefined;
      if (prior) {
        const done = JSON.parse(prior.metadata_json) as Record<string, unknown>;
        return {
          regularEntryId: String(done.regularEntryId),
          overtimeEntryId: String(done.overtimeEntryId),
          regularMinutes: Number(done.regularMinutes),
          overtimeMinutes: Number(done.overtimeMinutes),
          state: done.state as 'draft' | 'submitted' | 'approved',
          replayed: true,
        };
      }
      const row = this.sqlite
        .prepare(
          `SELECT id,project_id,worker_id,work_date,category,activity_code,minutes,project_timezone,
                  activity_summary,site,start_time,end_time,break_minutes,approval_state,submitted_at,
                  billability_state,version,invoice_id,billing_status,billing_lock_id,locked_at
             FROM time_entry WHERE id=?`,
        )
        .get(input.timeEntryId) as
        | {
            id: string;
            project_id: string;
            worker_id: string;
            work_date: string;
            category: string;
            activity_code: string | null;
            minutes: number;
            project_timezone: string;
            activity_summary: string;
            site: string | null;
            start_time: string | null;
            end_time: string | null;
            break_minutes: number | null;
            approval_state: string;
            submitted_at: string | null;
            billability_state: string;
            version: number;
            invoice_id: string | null;
            billing_status: string;
            billing_lock_id: string | null;
            locked_at: string | null;
          }
        | undefined;
      if (!row) throw new ValidationError('Time entry not found');
      if (row.version !== input.version)
        throw new ConflictError('This entry changed. Reload before splitting it.');
      if (!['regular', 'commissioning'].includes(row.category))
        throw new ValidationError('Only work hours can be split into overtime');
      if (!['draft', 'approved'].includes(row.approval_state) || (row.approval_state === 'draft' && row.submitted_at))
        throw new ConflictError('Only draft or approved hours can be split');
      if (
        row.invoice_id ||
        row.billing_status !== 'unlocked' ||
        row.billing_lock_id ||
        row.locked_at ||
        this.sqlite
          .prepare(
            `SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id
              WHERE source.source_type='time' AND source.source_id=? AND invoice.state NOT IN ('void','cancelled','superseded') LIMIT 1`,
          )
          .get(row.id)
      )
        throw new ConflictError('This entry is already on an invoice');
      if (
        this.sqlite
          .prepare(
            `SELECT 1 FROM record_correction_link rcl JOIN time_entry correction ON correction.id=rcl.correction_id
              WHERE rcl.record_type='time_entry' AND rcl.original_id=? AND correction.approval_state NOT IN ('rejected','void') LIMIT 1`,
          )
          .get(row.id)
      )
        throw new ConflictError('This entry already has a correction in progress');
      if (input.overtimeMinutes >= row.minutes)
        throw new ValidationError('Overtime must be less than the hours of the entry');
      const regularMinutes = row.minutes - input.overtimeMinutes;
      // Clock: the regular part keeps the start and the break; overtime is the end of the shift.
      const timed = row.start_time !== null && row.end_time !== null;
      const clock = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
      const format = (value: number) => {
        const minutes = ((value % 1440) + 1440) % 1440;
        return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      };
      const splitAt = timed
        ? format(clock(row.start_time!) + regularMinutes + (row.break_minutes ?? 0))
        : null;
      const overtimeInterval = timed
        ? { startTime: splitAt, endTime: row.end_time, breakMinutes: 0 }
        : { startTime: null, endTime: null, breakMinutes: row.break_minutes === null ? null : 0 };
      const timestamp = now();
      let regularEntryId = row.id;
      let state: 'draft' | 'submitted' | 'approved' = 'draft';
      if (row.approval_state === 'draft') {
        const changed = this.sqlite
          .prepare(
            `UPDATE time_entry SET minutes=?,end_time=?,updated_at=?,version=version+1
              WHERE id=? AND version=? AND approval_state='draft' AND submitted_at IS NULL
                AND invoice_id IS NULL AND billing_status='unlocked'`,
          )
          .run(regularMinutes, timed ? splitAt : row.end_time, timestamp, row.id, row.version);
        if (changed.changes !== 1) throw new ConflictError('This entry changed. Reload before splitting it.');
        validateEffectiveTimeEntry(this.sqlite, (message) => {
          throw new ValidationError(message);
        }, {
          id: row.id,
          workerId: row.worker_id,
          workDate: row.work_date,
          minutes: regularMinutes,
          startTime: row.start_time,
          endTime: timed ? splitAt : row.end_time,
          breakMinutes: row.break_minutes,
        });
      } else {
        const correctionInput = {
          recordType: 'time_entry' as const,
          originalId: row.id,
          requestId: `split-overtime-${input.requestKey}`,
          reason,
          patch: { minutes: regularMinutes, ...(timed ? { endTime: splitAt } : {}) },
        };
        const correction =
          principal.role === 'owner_admin'
            ? this.ownerOverrideCorrectionDraft(principal, correctionInput)
            : this.createCorrectionDraft(principal, correctionInput);
        regularEntryId = String(correction.correctionId);
      }
      const overtimeEntryId = newId();
      this.sqlite
        .prepare(
          `INSERT INTO time_entry(id,project_id,worker_id,work_date,category,activity_code,minutes,project_timezone,
             activity_summary,site,start_time,end_time,break_minutes,approval_state,billability_state,created_at,updated_at)
           VALUES(?,?,?,?,'overtime',?,?,?,?,?,?,?,?,'draft',?,?,?)`,
        )
        .run(
          overtimeEntryId,
          row.project_id,
          row.worker_id,
          row.work_date,
          row.activity_code,
          input.overtimeMinutes,
          row.project_timezone,
          row.activity_summary,
          row.site,
          overtimeInterval.startTime,
          overtimeInterval.endTime,
          overtimeInterval.breakMinutes,
          row.billability_state === 'non_billable' ? 'non_billable' : 'pending',
          timestamp,
          timestamp,
        );
      validateEffectiveTimeEntry(this.sqlite, (message) => {
          throw new ValidationError(message);
        }, {
        id: overtimeEntryId,
        workerId: row.worker_id,
        workDate: row.work_date,
        minutes: input.overtimeMinutes,
        startTime: overtimeInterval.startTime,
        endTime: overtimeInterval.endTime,
        breakMinutes: overtimeInterval.breakMinutes,
      });
      this.audit(principal, 'time.create', 'time_entry', overtimeEntryId, {
        projectId: row.project_id,
        workerId: row.worker_id,
        minutes: input.overtimeMinutes,
        origin: 'split_overtime',
        splitFromId: row.id,
      });
      if (row.approval_state === 'approved') {
        const versionOf = (id: string) =>
          Number(
            (this.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(id) as
              | { version: number }
              | undefined)?.version ?? 1,
          );
        if (principal.role === 'owner_admin') {
          for (const id of [regularEntryId, overtimeEntryId])
            this.approveSourceForInvoice(principal, { type: 'time', id, version: versionOf(id) });
          state = 'approved';
        } else {
          // D6: Finance does not take the operational approval step; both wait for it.
          this.submitTime(principal, regularEntryId, versionOf(regularEntryId));
          this.submitTime(principal, overtimeEntryId, versionOf(overtimeEntryId), {
            onBehalfForInvoice: true,
          });
          state = 'submitted';
        }
      }
      const result = {
        regularEntryId,
        overtimeEntryId,
        regularMinutes,
        overtimeMinutes: input.overtimeMinutes,
        state,
      };
      this.audit(principal, 'time.split_overtime', 'time_entry', row.id, {
        projectId: row.project_id,
        workerId: row.worker_id,
        workDate: row.work_date,
        fromMinutes: row.minutes,
        fromState: row.approval_state,
        ...result,
        reason,
        actorRole: principal.role,
        requestKey: input.requestKey,
      });
      return { ...result, replayed: false };
    });
  }

  /**
   * "Fix the worker's record" from invoice preparation: one audited correction of a time
   * entry's hours (correction draft + submit + approve, all or nothing), with a reason. The
   * original entry is replaced by the approved correction through the existing append-only
   * correction flow, so pay, cost and the invoice all follow the corrected hours. Draft or
   * submitted entries are first approved as recorded on the worker's behalf.
   */
  correctHoursForInvoice(
    principal: Principal,
    input: Readonly<{
      projectId: string;
      source: InvoiceCompositionSourceRef;
      minutes: number;
      reason: string;
      requestKey: string;
      periodStart?: string;
      periodEnd?: string;
    }>,
  ): { correctionId: string; fromMinutes: number; toMinutes: number; replayed: boolean } {
    this.assertActive(principal);
    if (!['owner_admin', 'finance_admin'].includes(principal.role))
      throw new AccessDeniedError('Owner or Finance approval required');
    this.assertLiveSession(principal);
    if (input.source?.type !== 'time') throw new ValidationError('A time entry is required');
    if (!Number.isSafeInteger(input.minutes) || input.minutes < 1 || input.minutes > 24 * 60)
      throw new ValidationError('Hours must be more than 0 and at most 24 per entry');
    const note = input.reason?.trim() ?? '';
    if (note.length > 2000) throw new ValidationError('Use at most 2000 characters.');
    const reason = note.length >= 10 ? note : `Hours corrected during invoice preparation${note ? ': ' + note : ''}`;

    if (!/^[A-Za-z0-9:._-]{8,200}$/u.test(input.requestKey))
      throw new ValidationError('A valid request key is required');
    return this.transaction(() => {
      const row = this.sqlite
        .prepare(
          'SELECT project_id,worker_id,work_date,minutes,start_time,end_time,approval_state,version,invoice_id FROM time_entry WHERE id=?',
        )
        .get(input.source.id) as
        | {
            project_id: string;
            worker_id: string;
            work_date: string;
            minutes: number;
            start_time: string | null;
            end_time: string | null;
            approval_state: string;
            version: number;
            invoice_id: string | null;
          }
        | undefined;
      if (!row || row.project_id !== input.projectId)
        throw new AccessDeniedError('Selected record is outside this project');
      if (
        input.periodStart &&
        input.periodEnd &&
        (row.work_date < input.periodStart || row.work_date > input.periodEnd)
      )
        throw new ValidationError('Selected record is outside the invoice period');
      const requestId = `invoice-fix-${input.requestKey}`;
      const prior = this.sqlite
        .prepare(
          "SELECT correction_id FROM record_correction_link WHERE record_type='time_entry' AND original_id=? AND request_id=?",
        )
        .get(input.source.id, requestId) as { correction_id: string } | undefined;
      if (prior)
        return {
          correctionId: prior.correction_id,
          fromMinutes: row.minutes,
          toMinutes: input.minutes,
          replayed: true,
        };
      if (row.version !== input.source.version)
        throw new ConflictError('Selected record changed. Reload before correcting.');
      if (
        row.invoice_id ||
        this.sqlite
          .prepare(
            `SELECT 1 FROM invoice_source source JOIN invoice ON invoice.id=source.invoice_id WHERE source.source_type='time' AND source.source_id=? AND invoice.state NOT IN ('void','cancelled','superseded') LIMIT 1`,
          )
          .get(input.source.id)
      )
        throw new ConflictError('This entry is already on an invoice');
      if (row.minutes === input.minutes) throw new ValidationError('The hours did not change');
      if (['draft', 'submitted'].includes(row.approval_state))
        this.approveSourceForInvoice(principal, input.source);
      const correctionInput = {
        recordType: 'time_entry' as const,
        originalId: input.source.id,
        requestId,
        reason,
        patch: {
          minutes: input.minutes,
          ...(row.start_time || row.end_time
            ? { startTime: null, endTime: null, breakMinutes: null }
            : {}),
        },
      };
      const correction =
        principal.role === 'owner_admin'
          ? this.ownerOverrideCorrectionDraft(principal, correctionInput)
          : this.createCorrectionDraft(principal, correctionInput);
      const correctionId = String(correction.correctionId);
      const version = Number(
        (this.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(correctionId) as
          | { version: number }
          | undefined)?.version ?? 1,
      );
      this.approveSourceForInvoice(principal, { type: 'time', id: correctionId, version });
      this.audit(principal, 'time.correct_from_invoice', 'time_entry', input.source.id, {
        projectId: input.projectId,
        workerId: row.worker_id,
        workDate: row.work_date,
        correctionId,
        fromMinutes: row.minutes,
        toMinutes: input.minutes,
        reason,
        actorRole: principal.role,
        requestKey: input.requestKey,
      });
      return { correctionId, fromMinutes: row.minutes, toMinutes: input.minutes, replayed: false };
    });
  }

  /**
   * Change the tax of a billing stream from invoice preparation ("from this period on").
   * Without issued invoices the stream is updated in place (version + 1). Otherwise issued
   * history keeps its terms: the stream is split, the current one ends the day before and a
   * successor with the new tax starts on the effective date (moved after the last issued
   * period when needed, which the result reports).
   */
  changeBillingStreamTaxProfile(
    principal: Principal,
    input: Readonly<{ ruleId: string; taxProfileId: string | null; effectiveFrom: string }>,
  ): { ruleId: string; split: boolean; effectiveFrom: string; shifted: boolean; changed: boolean } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    assertDate(input.effectiveFrom, 'Effective date');
    return this.transaction(() => {
      const rule = this.sqlite
        .prepare('SELECT * FROM billing_rule WHERE id=? AND enabled=1')
        .get(input.ruleId) as Record<string, unknown> | undefined;
      if (!rule) throw new ValidationError('Billing stream not found');
      const currentTax = (rule.tax_profile_id as string | null) ?? null;
      if (input.taxProfileId) {
        const profile = this.sqlite
          .prepare('SELECT status,currency,legal_entity_id FROM tax_profile WHERE id=?')
          .get(input.taxProfileId) as
          | { status: string; currency: string; legal_entity_id: string | null }
          | undefined;
        if (
          !profile ||
          profile.status !== 'active' ||
          profile.currency !== rule.currency ||
          (profile.legal_entity_id !== null && profile.legal_entity_id !== rule.legal_entity_id)
        )
          throw new ValidationError('Tax profile must be active and match the issuer and currency');
      }
      if ((input.taxProfileId ?? null) === currentTax)
        return {
          ruleId: input.ruleId,
          split: false,
          effectiveFrom: input.effectiveFrom,
          shifted: false,
          changed: false,
        };
      const lastIssued = (
        this.sqlite
          .prepare(
            "SELECT MAX(period_end) through FROM invoice WHERE billing_rule_id=? AND state NOT IN ('draft','void','cancelled','superseded')",
          )
          .get(input.ruleId) as { through: string | null }
      ).through;
      const timestamp = now();
      if (!lastIssued) {
        this.sqlite
          .prepare(
            'UPDATE billing_rule SET tax_profile_id=?,updated_at=?,version=version+1 WHERE id=?',
          )
          .run(input.taxProfileId, timestamp, input.ruleId);
        this.audit(principal, 'billing_rule.tax_profile_change', 'billing_rule', input.ruleId, {
          projectId: rule.project_id,
          ruleId: input.ruleId,
          from: currentTax,
          to: input.taxProfileId,
          effectiveFrom: String(rule.effective_from),
          newRuleId: null,
        });
        return {
          ruleId: input.ruleId,
          split: false,
          effectiveFrom: String(rule.effective_from),
          shifted: false,
          changed: true,
        };
      }
      let start = input.effectiveFrom < String(rule.effective_from) ? String(rule.effective_from) : input.effectiveFrom;
      const shifted = start <= lastIssued;
      if (shifted) start = shiftIsoDate(lastIssued, 1);
      if (rule.effective_to && start > String(rule.effective_to))
        throw new ConflictError('This billing stream has ended; set up the tax on its successor');
      if (start === String(rule.effective_from))
        throw new ConflictError('Issued invoices already use this billing stream from its start');
      const columns = (
        this.sqlite.prepare("SELECT name FROM pragma_table_info('billing_rule')").all() as Array<{
          name: string;
        }>
      ).map((column) => column.name);
      const id = newId();
      const values: Record<string, unknown> = {
        ...rule,
        id,
        tax_profile_id: input.taxProfileId,
        effective_from: start,
        version: 1,
        created_at: timestamp,
        updated_at: timestamp,
      };
      this.sqlite
        .prepare(
          'UPDATE billing_rule SET effective_to=?,updated_at=?,version=version+1 WHERE id=?',
        )
        .run(shiftIsoDate(start, -1), timestamp, input.ruleId);
      this.sqlite
        .prepare(
          `INSERT INTO billing_rule(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`,
        )
        .run(...columns.map((column) => (values[column] ?? null) as never));
      this.audit(principal, 'billing_rule.tax_profile_change', 'billing_rule', input.ruleId, {
        projectId: rule.project_id,
        ruleId: input.ruleId,
        from: currentTax,
        to: input.taxProfileId,
        effectiveFrom: start,
        requestedFrom: input.effectiveFrom,
        newRuleId: id,
      });
      return { ruleId: id, split: true, effectiveFrom: start, shifted, changed: true };
    });
  }

  invoiceCompositionSources(principal: Principal, input: InvoiceCompositionScope, focusHour?: string) {
    return this.invoiceCompositionService().sources(principal, input, undefined, focusHour ? [focusHour] : undefined);
  }

  invoiceCompositionPreview(principal: Principal, input: InvoiceCompositionInput) {
    return this.invoiceCompositionService().preview(principal, input);
  }

  approveInvoiceCompositionSources(
    principal: Principal,
    input: { projectId: string; sources: readonly InvoiceCompositionSourceRef[] },
  ) {
    return this.transaction(() => {
      const approved = this.invoiceCompositionService().approve(principal, input);
      // Same grouped evidence as the one-screen invoice's "Approve & include".
      if (approved.length)
        this.audit(principal, 'invoice.approve_on_behalf', 'project', input.projectId, {
          event: 'invoice_prep.approve_on_behalf',
          origin: 'composer',
          projectId: input.projectId,
          actorRole: principal.role,
          refs: approved.map((ref) => ({ type: ref.type, id: ref.id })),
          expenseCount: approved.filter((ref) => ref.type === 'expense').length,
        });
      return approved;
    });
  }

  createSelectedInvoiceDraft(
    principal: Principal,
    input: InvoiceCompositionInput & { requestKey: string },
  ) {
    return this.invoiceCompositionService().create(principal, input);
  }

  refreshSelectedInvoiceDraft(principal: Principal, invoiceId: string, expectedVersion: number) {
    // The draft's invoice-only overrides stay in force while its sources are re-checked.
    return this.withInheritedInvoiceOverrides(invoiceId, () =>
      this.invoiceCompositionService().refresh(principal, invoiceId, expectedVersion),
    );
  }

  /**
   * Round 2: a draft made before its billing data or settings changed (rates, approved
   * hours, the overtime rule) is "stale" and cannot be issued as is. This rebuilds it from
   * the current source records with the same engine that made it: a selected draft keeps
   * its selection and id; a period draft is rebuilt for its billing rule and dates (the
   * engine may give the rebuilt draft a new id, returned here). Drafts only: approved and
   * issued invoices keep their immutable lifecycles.
   */
  refreshInvoiceDraft(
    principal: Principal,
    invoiceId: string,
    expectedVersion: number,
  ): { id: string } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    const invoice = this.sqlite
      .prepare(
        'SELECT id,state,stream_type,billing_rule_id,period_start,period_end,source_selection_json,version FROM invoice WHERE id=?',
      )
      .get(invoiceId) as
      | {
          id: string;
          state: string;
          stream_type: string;
          billing_rule_id: string | null;
          period_start: string | null;
          period_end: string | null;
          source_selection_json: string | null;
          version: number;
        }
      | undefined;
    if (!invoice) throw new ValidationError('Invoice not found');
    if (invoice.state !== 'draft' || invoice.stream_type === 'adjustment')
      throw new ConflictError('Only an unissued draft can be refreshed');
    if (Number(invoice.version) !== Number(expectedVersion))
      throw new ConflictError('Invoice changed. Reload before refreshing.');
    if (typeof invoice.source_selection_json === 'string')
      return { id: this.refreshSelectedInvoiceDraft(principal, invoiceId, expectedVersion).id };
    if (!invoice.billing_rule_id || !invoice.period_start || !invoice.period_end)
      throw new ConflictError('This draft has no billing rule or dates to rebuild from');
    const result = this.createInvoiceDraftCore(
      invoice.billing_rule_id,
      invoice.period_start,
      invoice.period_end,
      principal,
    );
    return { id: result.id };
  }

  /**
   * R2 (plan 06, section 6.4): "Needs refresh" for a draft. The same freshness check that
   * refuses to approve or issue a stale draft, answered as a boolean for the invoice page and
   * lists. Drafts only: any other state answers false.
   */
  invoiceDraftNeedsRefresh(principal: Principal, invoiceId: string): boolean {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    const invoice = this.sqlite
      .prepare(
        "SELECT id,billing_rule_id,snapshot_json,stream_type,period_start,period_end FROM invoice WHERE id=? AND state='draft'",
      )
      .get(invoiceId) as
      | {
          id: string;
          billing_rule_id: string | null;
          snapshot_json: string | null;
          stream_type: string;
          period_start: string | null;
          period_end: string | null;
        }
      | undefined;
    if (!invoice) return false;
    try {
      this.assertInvoiceBillingRuleFresh(invoice, principal);
      return false;
    } catch (caught) {
      if (caught instanceof ReadinessError) return true;
      throw caught;
    }
  }

  createInvoiceDraft(
    principal: Principal,
    billingRuleId: string,
    periodStart: string,
    periodEnd: string,
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    assertDate(periodStart, 'Period start');
    assertDate(periodEnd, 'Period end');
    if (periodEnd < periodStart) throw new ValidationError('Billing period end must follow start');
    return this.createInvoiceDraftCore(billingRuleId, periodStart, periodEnd, principal);
  }

  /**
   * Time lines of an unissued draft printed one row per worker ('worker', the default) or one
   * row per time entry ('detailed'). Presentation only: lines, amounts and sources stay as
   * they are. The choice is frozen with the invoice when it is issued.
   */
  setInvoiceDraftLineGrouping(
    principal: Principal,
    invoiceId: string,
    grouping: 'worker' | 'detailed' | 'hour_type',
  ): { id: string; lineGrouping: 'worker' | 'detailed' | 'hour_type'; changed: boolean } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    if (grouping !== 'worker' && grouping !== 'detailed' && grouping !== 'hour_type')
      throw new ValidationError('Choose a valid invoice hours layout');
    return this.transaction(() => {
      const invoice = this.sqlite
        .prepare('SELECT id,state,project_id,snapshot_json FROM invoice WHERE id=?')
        .get(invoiceId) as
        | { id: string; state: string; project_id: string; snapshot_json: string | null }
        | undefined;
      if (!invoice) throw new ValidationError('Invoice not found');
      if (invoice.state !== 'draft') throw new ConflictError('Only an unissued draft can change its layout');
      const stored = invoiceLineGroupingOf(invoice.snapshot_json);
      const before = stored ?? 'worker';
      if (stored === grouping) return { id: invoice.id, lineGrouping: grouping, changed: false };
      const snapshot = { ...invoicePresentationObject(invoice.snapshot_json), lineGrouping: grouping };
      const updated = this.sqlite
        .prepare(
          "UPDATE invoice SET snapshot_json=?,updated_at=?,version=version+1 WHERE id=? AND state='draft' AND invoice_number IS NULL AND issued_at IS NULL",
        )
        .run(JSON.stringify(snapshot), now(), invoice.id);
      if (updated.changes !== 1) throw new ConflictError('Invoice changed. Reload before saving.');
      this.audit(principal, 'invoice.draft_details_update', 'invoice', invoice.id, {
        projectId: invoice.project_id,
        field: 'lineGrouping',
        before: { lineGrouping: before },
        after: { lineGrouping: grouping },
      });
      return { id: invoice.id, lineGrouping: grouping, changed: before !== grouping };
    });
  }

  /**
   * "Put them on the hours invoice" / "Put them on the expenses invoice" on open drafts
   * (owner answer 14, plan 04 §6.5). A draft counts as a live invoice for the duplicate guard,
   * so in one transaction: save the placement on every open hours/expenses draft of the
   * project for these dates, rebuild the drafts that give the lines (they disappear from
   * them), then the drafts that receive them. Returns the rebuilt draft ids (in that order).
   *
   * A draft that would be left with nothing (for example an expenses draft holding only per
   * diem) is refused with a clear message, unless `deleteEmptyDraft` is set after the user
   * confirmed it: then that draft is deleted in the same transaction (its hours and expenses
   * stay ready to invoice, audited as `invoice.delete_draft`) and listed in `deletedInvoiceIds`.
   */
  moveInvoiceExtras(
    principal: Principal,
    input: Readonly<{
      projectId: string;
      periodStart: string;
      periodEnd: string;
      placement: 'hours' | 'expenses';
      deleteEmptyDraft?: boolean;
      requireHoursDraft?: boolean;
    }>,
  ): { invoiceIds: string[]; deletedInvoiceIds: string[] } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    if (input.placement !== 'hours' && input.placement !== 'expenses')
      throw new ValidationError('Choose where per diem and allowances go');
    assertDate(input.periodStart, 'Period start');
    assertDate(input.periodEnd, 'Period end');
    return this.transaction(() => {
      if (!extrasSeparateStreams(this.sqlite, input.projectId, input.periodStart, input.periodEnd))
        throw new ConflictError('Expenses are on the same invoice as the hours for these dates');
      const drafts = this.sqlite
        .prepare(
          `SELECT id,stream_type,snapshot_json FROM invoice
            WHERE project_id=? AND state='draft' AND stream_type IN ('labor','expense')
              AND billing_rule_id IS NOT NULL AND invoice_number IS NULL AND issued_at IS NULL
              AND period_start<=? AND period_end>=?
            ORDER BY created_at,id`,
        )
        .all(input.projectId, input.periodEnd, input.periodStart) as Array<{
        id: string;
        stream_type: string;
        snapshot_json: string | null;
      }>;
      if (input.requireHoursDraft && !drafts.some((draft) => draft.stream_type === 'labor'))
        throw new ConflictError('Create a matching hours draft before moving per diem and allowances.');
      const stamp = now();
      for (const draft of drafts) {
        const snapshot = invoicePresentationObject(draft.snapshot_json);
        const before = isExtrasOn(snapshot.extrasPlacement) ? snapshot.extrasPlacement : 'setting';
        if (before === input.placement) continue;
        const updated = this.sqlite
          .prepare(
            "UPDATE invoice SET snapshot_json=?,updated_at=?,version=version+1 WHERE id=? AND state='draft' AND invoice_number IS NULL AND issued_at IS NULL",
          )
          .run(JSON.stringify({ ...snapshot, extrasPlacement: input.placement }), stamp, draft.id);
        if (updated.changes !== 1) throw new ConflictError('Invoice changed. Reload before saving.');
        this.audit(principal, 'invoice.draft_details_update', 'invoice', draft.id, {
          projectId: input.projectId,
          field: 'extrasPlacement',
          before: { extrasPlacement: before },
          after: { extrasPlacement: input.placement },
        });
      }
      const giving = input.placement === 'hours' ? 'expense' : 'labor';
      const ordered = [
        ...drafts.filter((draft) => draft.stream_type === giving),
        ...drafts.filter((draft) => draft.stream_type !== giving),
      ];
      const invoiceIds: string[] = [];
      const deletedInvoiceIds: string[] = [];
      for (const draft of ordered) {
        const version = Number(
          (this.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(draft.id) as { version: number })
            .version,
        );
        try {
          // Own savepoint: a refused rebuild leaves this draft exactly as it was.
          invoiceIds.push(
            this.transaction(() =>
              this.withExtrasPlacement(input.placement, () => this.refreshInvoiceDraft(principal, draft.id, version)),
            ).id,
          );
        } catch (error) {
          const empty =
            error instanceof ReadinessError &&
            error.reasons.some((reason) => reason.code === 'no_billable_sources');
          if (empty && input.deleteEmptyDraft && draft.stream_type === giving) {
            discardUnissuedInvoiceInTransaction(
              this.sqlite,
              principal,
              draft.id,
              draft.stream_type === 'expense'
                ? 'Per diem and allowances moved to the hours invoice; the expenses draft had nothing else.'
                : 'Per diem and allowances moved to the expenses invoice; the hours draft had nothing else.',
              version,
              { via: 'moveInvoiceExtras', placement: input.placement },
            );
            deletedInvoiceIds.push(draft.id);
            continue;
          }
          if (empty)
            throw new ConflictError(
              draft.stream_type === 'expense'
                ? 'The expenses draft would be left empty. Delete it first, then move per diem and allowances.'
                : 'The hours draft would be left empty. Delete it first, then move per diem and allowances.',
            );
          throw error;
        }
      }
      return { invoiceIds, deletedInvoiceIds };
    });
  }

  /**
   * Read-only invoice estimate. Runs the canonical draft engine (the exact code path
   * `createInvoiceDraft` / `createSelectedInvoiceDraft` use) inside a savepoint that is
   * always rolled back, so the shown amount is the amount the draft will carry and no
   * invoice, reservation or audit row survives.
   */
  invoiceDraftDryRun(
    principal: Principal,
    billingRuleId: string,
    periodStart: string,
    periodEnd: string,
    selection?: readonly InvoiceCompositionSourceRef[],
  ):
    | {
        ok: true;
        invoiceId: string;
        created: boolean;
        existingState: string | null;
        totals: { currency: string; subtotalMinor: string; taxMinor: string; totalMinor: string };
        lines: Array<{
          description: string;
          quantityNumerator: number;
          quantityDenominator: number;
          unitPriceMinor: string;
          subtotalMinor: string;
          sourceType: string;
          sourceId: string;
          snapshotJson: string | null;
        }>;
        preview: ReturnType<PortalRepository['invoicePreview']>;
        issue: { ok: true } | { ok: false; reasons: readonly ReadinessReason[]; message: string };
        /** Invoice-only overrides the engine recorded on the (rolled back) draft. */
        overrides: ReturnType<typeof invoiceOverrideRows>;
      }
    | { ok: false; reasons: readonly ReadinessReason[] } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    assertDate(periodStart, 'Period start');
    assertDate(periodEnd, 'Period end');
    if (periodEnd < periodStart) throw new ValidationError('Billing period end must follow start');
    this.sqlite.exec('SAVEPOINT invoice_draft_dry_run');
    try {
      const draft = this.createInvoiceDraftCore(
        billingRuleId,
        periodStart,
        periodEnd,
        principal,
        undefined,
        undefined,
        selection,
      );
      // Exact money is read as text so bigint conversion never passes through a JS number.
      const totals = this.sqlite
        .prepare(
          `SELECT currency,CAST(subtotal_minor AS TEXT) subtotalMinor,CAST(tax_minor AS TEXT) taxMinor,
                  CAST(total_minor AS TEXT) totalMinor FROM invoice WHERE id=?`,
        )
        .get(draft.id) as { currency: string; subtotalMinor: string; taxMinor: string; totalMinor: string };
      const lines = this.sqlite
        .prepare(
          `SELECT description,quantity_numerator quantityNumerator,quantity_denominator quantityDenominator,
                  CAST(unit_price_minor AS TEXT) unitPriceMinor,CAST(subtotal_minor AS TEXT) subtotalMinor,
                  source_type sourceType,source_id sourceId,snapshot_json snapshotJson
             FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
        )
        .all(draft.id) as Array<{
        description: string;
        quantityNumerator: number;
        quantityDenominator: number;
        unitPriceMinor: string;
        subtotalMinor: string;
        sourceType: string;
        sourceId: string;
        snapshotJson: string | null;
      }>;
      const preview = this.invoicePreview(principal, draft.id);
      return {
        ok: true,
        overrides: invoiceOverrideRows(this.sqlite, draft.id),
        invoiceId: draft.id,
        created: draft.created || draft.refreshed,
        existingState: draft.existingState ?? null,
        totals,
        lines,
        preview,
        issue: ['draft', 'approved'].includes(String((preview.invoice as Record<string, unknown>).state))
          ? this.issueDryRunCore(principal, draft.id)
          : { ok: true as const },
      };
    } catch (error) {
      if (error instanceof ReadinessError) return { ok: false, reasons: error.reasons };
      if (error instanceof ValidationError && /configured cadence/i.test(error.message))
        return { ok: false, reasons: [{ code: 'period_cutoff_mismatch' }] };
      throw error;
    } finally {
      this.sqlite.exec('ROLLBACK TO invoice_draft_dry_run');
      this.sqlite.exec('RELEASE invoice_draft_dry_run');
    }
  }

  createInvoiceDraftFromJob(
    billingRuleId: string,
    periodStart: string,
    periodEnd: string,
    execution: FencedJobExecution,
  ) {
    if (!execution) throw new Error('FENCED_JOB_EXECUTION_INVALID');
    assertDate(periodStart, 'Period start');
    assertDate(periodEnd, 'Period end');
    if (periodEnd < periodStart) throw new ValidationError('Billing period end must follow start');
    return this.createInvoiceDraftCore(billingRuleId, periodStart, periodEnd, null, execution);
  }

  /**
   * After the owner changed a project's currency with invoices recorded, the old issuing
   * authority ends after the last invoiced day; the project currency applies from the next
   * day. Returns that day and the old currency when a stream in `ruleCurrency` would invoice
   * days before it (or is itself in the old currency), else null.
   */
  private currencyClosedDays(
    projectId: string,
    ruleCurrency: string,
    periodStart: string,
  ): { day: string; previous: string; current: string } | null {
    const row = this.sqlite
      .prepare(
        `SELECT date(substr(a.effective_to,1,10),'+1 day') day,upper(r.base_currency) previous,upper(cp.currency) current
           FROM effective_project_legal_entity_assignment a
           JOIN legal_entity_revision r ON r.revision_id=a.legal_entity_revision_id
           JOIN project cp ON cp.id=a.project_id
          WHERE a.project_id=? AND a.effective_to IS NOT NULL AND upper(r.base_currency)<>upper(cp.currency)
          ORDER BY substr(a.effective_to,1,10) DESC LIMIT 1`,
      )
      .get(projectId) as { day: string | null; previous: string; current: string } | undefined;
    if (!row?.day) return null;
    return periodStart < row.day || ruleCurrency.toUpperCase() !== row.current ? { day: row.day, previous: row.previous, current: row.current } : null;
  }

  private createInvoiceDraftCore(
    billingRuleId: string,
    periodStart: string,
    periodEnd: string,
    principal: Principal | null,
    execution?: FencedJobExecution,
    recovery?: Readonly<{ invoiceId: string; version: number; reason: string }>,
    selection?: readonly InvoiceCompositionSourceRef[],
    refreshInvoiceId?: string,
  ) {
    // A rebuilt draft keeps the invoice-only overrides recorded on it.
    const rebuildId =
      refreshInvoiceId ??
      (selection
        ? undefined
        : (
            this.sqlite
              .prepare(
                `SELECT id FROM invoice WHERE billing_rule_id=? AND period_start=? AND period_end=?
                   AND source_selection_json IS NULL AND state='draft' AND stream_type<>'adjustment'
                 ORDER BY created_at DESC,id DESC LIMIT 1`,
              )
              .get(billingRuleId, periodStart, periodEnd) as { id: string } | undefined
          )?.id);
    // ...and its per diem / allowance placement.
    const inheritedPlacement =
      this.extrasPlacementScope ?? (rebuildId ? invoiceExtrasOn(this.sqlite, rebuildId) : null);
    return this.withExtrasPlacement(isExtrasOn(inheritedPlacement) ? inheritedPlacement : null, () =>
      this.withInheritedInvoiceOverrides(rebuildId, () =>
        this.createInvoiceDraftCoreInner(
          billingRuleId,
          periodStart,
          periodEnd,
          principal,
          execution,
          recovery,
          selection,
          refreshInvoiceId,
        ),
      ),
    );
  }

  /**
   * The rate a draft is priced at: the one requested inside `withInvoiceFx` (validated against
   * the server's proposal), else the one the rebuilt draft recorded (a rebuild never
   * re-proposes), else none. A request equal to the recorded rate keeps the recorded one.
   */
  private draftInvoiceFx(
    functionalCurrency: Currency,
    keptFx: ResolvedInvoiceFx | null,
    principal: Principal | null,
    timestamp: string,
  ): ResolvedInvoiceFx | null {
    const kept = keptFx && keptFx.functionalCurrency === functionalCurrency ? keptFx : null;
    if (!this.invoiceFxScope) return kept;
    const input = this.invoiceFxScope.input;
    if (!input) return null;
    if (
      kept &&
      kept.documentCurrency === input.currency &&
      kept.rateSource === input.source &&
      (input.rateDate == null ? input.source === 'manual' : input.rateDate === kept.rateDate) &&
      normalizeInvoiceFxRate(input.rate) === kept.rate &&
      (kept.note ?? null) === ((typeof input.note === 'string' && input.note.trim()) || null)
    )
      return kept;
    // InvoiceFxError (FX_PROPOSAL_CHANGED, FX_STALE_UNCONFIRMED, ...) reaches the API as is.
    return resolveInvoiceFx(this.sqlite, input, {
      functionalCurrency,
      // The screen's own date (one day either side of UTC): the proposal it showed is the one checked.
      invoiceDate: invoiceFxProposalDate(input.invoiceDate, timestamp.slice(0, 10)),
      actorUserId: principal?.userId ?? null,
      at: timestamp,
    });
  }

  private createInvoiceDraftCoreInner(
    billingRuleId: string,
    periodStart: string,
    periodEnd: string,
    principal: Principal | null,
    execution?: FencedJobExecution,
    recovery?: Readonly<{ invoiceId: string; version: number; reason: string }>,
    selection?: readonly InvoiceCompositionSourceRef[],
    refreshInvoiceId?: string,
  ) {
    const overrides = this.invoiceOverrideScope?.value ?? null;
    return this.transaction(() => {
      if (execution) {
        assertFencedJobExecution(this.sqlite, execution, {
          kind: 'auto_draft',
          capability: 'billing.draft.generate',
          payloadTarget: { billingRuleId, periodStart, periodEnd },
        });
      }
      if (selection && principal)
        this.invoiceCompositionService().assertSelection(principal, {
          projectId: String(
            this.sqlite.prepare('SELECT project_id FROM billing_rule WHERE id=?').get(billingRuleId)
              ?.project_id ?? '',
          ),
          billingRuleId,
          periodStart,
          periodEnd,
          sources: selection,
        });
      const existing = refreshInvoiceId
        ? (this.sqlite
            .prepare("SELECT id,state FROM invoice WHERE id=? AND state='draft'")
            .get(refreshInvoiceId) as { id: string; state: string } | undefined)
        : selection
          ? undefined
          : (this.sqlite
              .prepare(
                `SELECT id,state FROM invoice
           WHERE billing_rule_id=? AND period_start=? AND period_end=? AND source_selection_json IS NULL AND state NOT IN ('superseded','void') AND stream_type<>'adjustment'
           ORDER BY created_at DESC,id DESC LIMIT 1`,
              )
              .get(billingRuleId, periodStart, periodEnd) as
              | { id: string; state: string }
              | undefined);
      // Days closed by an owner currency change get no new invoice (New invoice, Billing ›
      // Create draft, automatic drafts); recalculating an invoice kept in the old currency may.
      if (!recovery) {
        const closedRule = this.sqlite
          .prepare('SELECT br.project_id,br.currency FROM billing_rule br WHERE br.id=?')
          .get(billingRuleId) as { project_id: string; currency: string } | undefined;
        const closed = closedRule ? this.currencyClosedDays(closedRule.project_id, closedRule.currency, periodStart) : null;
        if (closed)
          throw new ValidationError(
            `This project invoices in ${closed.current} from ${closed.day}. Days before that stay in ${closed.previous} and cannot be invoiced any more. Start this invoice on ${closed.day} or later.`,
          );
      }
      const readiness = this.billingReadinessCore(
        billingRuleId,
        periodStart,
        periodEnd,
        principal,
        execution,
        selection,
        refreshInvoiceId,
        principal !== null,
        recovery !== undefined,
      );
      if (readiness.state !== 'ready' && readiness.state !== 'already_closed')
        throw new ReadinessError(readiness.reasons);
      if (existing?.state === 'draft') {
        const localizedVariant = this.sqlite
          .prepare(
            "SELECT 1 FROM localized_pdf_variant WHERE owner_type='invoice' AND owner_id=? LIMIT 1",
          )
          .get(existing.id);
        // A localized PDF seals the invoice snapshot as historical evidence.
        if (localizedVariant)
          return { id: existing.id, created: false, refreshed: false, existingState: 'draft' };
      }
      let refreshed = false;
      // The worker / per-entry line layout chosen for a draft survives its rebuild.
      const keptSnapshot = existing?.state === 'draft'
        ? (
            this.sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(existing.id) as
              | { snapshot_json: string | null }
              | undefined
          )?.snapshot_json
        : null;
      const keptDraft = invoicePresentationObject(keptSnapshot);
      // The currency the kept draft was in (its draft-page rates were typed in it).
      const keptDraftCurrency =
        existing?.state === 'draft'
          ? ((this.sqlite.prepare('SELECT currency FROM invoice WHERE id=?').get(existing.id)?.currency as string | undefined) ?? null)
          : null;
      const repeated = this.repeatChargesForStream(String(this.sqlite.prepare('SELECT project_id FROM billing_rule WHERE id=?').get(billingRuleId)?.project_id),
        billingRuleId, periodStart, periodEnd, this.repeatChargeScope ?? (keptDraft.repeatCharges as RepeatCharge[] | undefined) ?? null, existing?.id);
      const keptPricing = { ...((keptDraft.linePricing ?? {}) as Record<string, { quantity?: string; rateMinor?: string; currency?: string }>) };
      const keptLineGrouping = keptSnapshot ? invoiceLineGroupingOf(keptSnapshot) : null;
      // R2: the draft's title and recipients (snapshot only) survive its rebuild too.
      const keptPresentation = keptSnapshot ? invoiceSnapshotPresentationEntries(keptSnapshot) : {};
      // So does its own "bill to" office and recipients (R3; an explicit empty list is kept).
      const keptBillTo = (() => {
        const kept = invoicePresentationObject(keptSnapshot ?? null);
        return {
          ...(kept.billTo !== undefined ? { billTo: kept.billTo } : {}),
          ...(kept.recipients !== undefined ? { recipients: kept.recipients } : {}),
        };
      })();
      const linkedReplacement = refreshInvoiceId
        ? true
        : existing?.state === 'draft'
          ? Boolean(
              this.sqlite
                .prepare(
                  'SELECT 1 FROM invoice_approved_supersession WHERE replacement_invoice_id=?',
                )
                .get(existing.id),
            )
          : false;
      if (existing) {
        if (existing.state !== 'draft')
          return { id: existing.id, created: false, refreshed, existingState: existing.state };
        // Drafts are previews, so they can be rebuilt from newly approved
        // source data. Issued/approved invoices take a separate immutable
        // workflow and never reach this branch.
        this.sqlite
          .prepare('DELETE FROM invoice_commercial_source_manifest WHERE invoice_id=?')
          .run(existing.id);
        this.sqlite.prepare('DELETE FROM invoice_source WHERE invoice_id=?').run(existing.id);
        this.sqlite.prepare('DELETE FROM invoice_line WHERE invoice_id=?').run(existing.id);
        if (!linkedReplacement)
          this.sqlite.prepare("DELETE FROM invoice WHERE id=? AND state='draft'").run(existing.id);
        refreshed = true;
      }
      const rule = this.sqlite
        .prepare(
          `SELECT br.*,p.billing_model,CAST(p.po_cap_minor AS TEXT) po_cap_minor,
                  CAST(p.fixed_price_minor AS TEXT) fixed_price_minor
           FROM billing_rule br JOIN project p ON p.id=br.project_id
           JOIN legal_entity le ON le.id=br.legal_entity_id AND le.status='active'
           LEFT JOIN tax_profile tp ON tp.id=br.tax_profile_id
           WHERE br.id=? AND br.enabled=1`,
        )
        .get(billingRuleId) as {
        id: string;
        project_id: string;
        stream_type: string;
        include_expenses: number;
        version: number;
        currency: Currency;
        grouping_mode: string | null;
        tax_profile_id: string | null;
        cadence_type: string;
        anchor_date: string | null;
        monthly_cutoff_day: number | null;
        semi_monthly_rule: string | null;
        effective_from: string;
        effective_to: string | null;
        billing_model: string;
        po_cap_minor: string | null;
        fixed_price_minor: string | null;
        fixed_amount_minor: string | null;
        included_minutes: number | null;
        legal_entity_id: string;
        past_due_notice: string;
        payment_terms_days: number;
        po_number_override: string | null;
      };
      if (!rule)
        throw new ReadinessError([
          { code: 'archived_legal_entity' },
          { code: 'inactive_billing_configuration' },
        ]);
      if (rule.tax_profile_id && !overrides?.tax) {
        const selectedTax = this.sqlite
          .prepare('SELECT status,currency FROM tax_profile WHERE id=?')
          .get(rule.tax_profile_id) as { status: string; currency: Currency } | undefined;
        if (
          !selectedTax ||
          selectedTax.status !== 'active' ||
          selectedTax.currency !== rule.currency
        )
          throw new ReadinessError([{ code: 'inactive_tax_profile' }]);
      }
      const taxProfileId = this.effectiveInvoiceTaxProfileId(rule);
      if (periodEnd < periodStart)
        throw new ValidationError('Billing period end must follow start');
      if (principal === null && selection === undefined && ['weekly', 'every_14_days', 'semi_monthly', 'monthly'].includes(rule.cadence_type)) {
        const expected = periodForCadence(
          rule.cadence_type as 'weekly' | 'every_14_days' | 'semi_monthly' | 'monthly',
          periodStart,
          {
            anchorDate: rule.anchor_date ?? undefined,
            monthlyCutoffDay: rule.monthly_cutoff_day ?? undefined,
          },
        );
        const expectedStart =
          expected && expected.start < rule.effective_from ? rule.effective_from : expected?.start;
        const expectedEnd =
          expected && rule.effective_to && expected.end > rule.effective_to
            ? rule.effective_to
            : expected?.end;
        if (!expected || expectedStart !== periodStart || expectedEnd !== periodEnd) {
          const explicitlyClosed = this.sqlite
            .prepare(
              "SELECT 1 FROM billing_period WHERE billing_rule_id=? AND period_start=? AND period_end=? AND state='closed'",
            )
            .get(billingRuleId, periodStart, periodEnd);
          if (!explicitlyClosed)
            throw new ValidationError('Billing period does not match the configured cadence');
        }
      }
      const id = linkedReplacement && existing ? existing.id : newId();
      const timestamp = now();
      if (linkedReplacement) {
        const reset = this.sqlite
          .prepare(
            `UPDATE invoice SET subtotal_minor=0,tax_minor=0,total_minor=0,
             snapshot_json=NULL,calculation_hash=NULL,pdf_status='pending',updated_at=?,version=version+1
           WHERE id=? AND state='draft'`,
          )
          .run(timestamp, id);
        if (reset.changes !== 1)
          throw new ConflictError('Replacement draft changed before refresh');
      } else {
        this.sqlite
          .prepare(
            'INSERT INTO invoice(id,project_id,billing_rule_id,stream_type,state,currency,subtotal_minor,tax_minor,total_minor,period_start,period_end,created_at,updated_at) VALUES(?,?,?,?,?,?,0,0,0,?,?,?,?)',
          )
          .run(
            id,
            rule.project_id,
            billingRuleId,
            rule.stream_type,
            'draft',
            rule.currency,
            periodStart,
            periodEnd,
            timestamp,
            timestamp,
          );
      }
      if (selection)
        this.sqlite
          .prepare('UPDATE invoice SET source_selection_json=? WHERE id=?')
          .run(JSON.stringify(selection), id);
      let subtotal = money(rule.currency, 0n);
      let billedPlan: { minutes: Map<string, number>; worked: Map<string, number> } | null = null;
      const consumedForCap =
        rule.billing_model === 'capped_tm' && rule.po_cap_minor !== null
          ? (
              this.sqlite
                .prepare(
                  `SELECT CAST(${invoiceFunctionalSubtotalSql()} AS TEXT) amount FROM invoice
                   WHERE project_id=? AND state IN ('draft','approved','issued','sent','partially_paid','paid','overdue')`,
                )
                .all(rule.project_id) as Array<{ amount: string }>
            ).reduce((sum, row) => sum + BigInt(row.amount), 0n)
          : 0n;
      const capRemaining =
        rule.billing_model === 'capped_tm' && rule.po_cap_minor !== null
          ? BigInt(rule.po_cap_minor) - consumedForCap
          : null;
      if (capRemaining !== null && capRemaining <= 0n)
        throw new ReadinessError([{ code: 'cap_exhausted' }]);
      const fixedAmount =
        rule.billing_model === 'all_in' && rule.stream_type === 'labor'
          ? rule.fixed_price_minor === null
            ? null
            : BigInt(rule.fixed_price_minor)
          : rule.billing_model === 'hybrid' && rule.fixed_amount_minor !== null
            ? BigInt(rule.fixed_amount_minor)
            : null;
      if (fixedAmount !== null) {
        subtotal = add(subtotal, money(rule.currency, fixedAmount));
        this.insertInvoiceLine(
          id,
          rule.billing_model === 'hybrid'
            ? 'Hybrid fixed commissioning fee'
            : 'Fixed-price project fee',
          1,
          1,
          safeInteger(fixedAmount),
          fixedAmount,
          'fixed_price',
          `${rule.project_id}:${rule.stream_type}:${periodStart}:${periodEnd}:fixed`,
          {
            projectId: rule.project_id,
            fixedAmountMinor: fixedAmount.toString(),
            billingModel: rule.billing_model,
          },
        );
      }
      if (
        rule.stream_type === 'labor' &&
        !(rule.billing_model === 'all_in' && fixedAmount !== null)
      ) {
        const slices = this.billingTimeSlices(
          rule.project_id,
          periodStart,
          periodEnd,
          selection,
        ).filter(
          (slice) =>
            ['approved', 'locked'].includes(slice.row.approval_state) &&
            slice.row.billability_state === 'billable' &&
            slice.row.invoice_id === null &&
            slice.clientBillable,
        );
        const daily = new Map<
          string,
          {
            workerId: string;
            workDate: string;
            minutes: number;
            rate: bigint;
            sourceIds: Set<string>;
          }
        >();
        const reservedSources = new Set<string>();
        const charges = new ClientLaborChargeAllocator(this.sqlite, id);
        const labels = new InvoiceLineLabels(this.sqlite, rule.project_id);
        let includedRemaining =
          rule.billing_model === 'hybrid' ? Math.max(0, rule.included_minutes ?? 0) : 0;
        billedPlan = this.billedMinutesPlan(rule.project_id, slices);
        for (const slice of slices) {
          const row = slice.row;
          const rate = this.billingSliceClientRate(
            principal,
            rule.project_id,
            slice,
            execution,
            billingRuleId,
          );
          if (rate === null)
            throw new ReadinessError([
              {
                code:
                  slice.category === 'overtime' || slice.category === 'double_time'
                    ? 'missing_overtime_client_rate'
                    : 'missing_client_rate',
                sourceId: row.id,
              },
            ]);
          const overrideRate = overrideRateFor(overrides, row.worker_id, slice.category, row.category);
          const overrideMinutes = billedPlan?.minutes.get(`${row.id}:${slice.sliceIndex}`);
          const sliceMinutes = overrideMinutes ?? slice.minutes;
          const billableMinutes =
            rule.billing_model === 'hybrid'
              ? Math.max(0, sliceMinutes - Math.min(sliceMinutes, includedRemaining))
              : sliceMinutes;
          if (rule.billing_model === 'hybrid')
            includedRemaining = Math.max(0, includedRemaining - sliceMinutes);
          if (!reservedSources.has(row.id)) {
            this.insertInvoiceSource(
              id,
              'time',
              row.id,
              row.version,
              rule.billing_model === 'capped_tm',
            );
            reservedSources.add(row.id);
          }
          if (billableMinutes === 0) continue;
          const unit = this.billingSliceClientUnit(rule.project_id, slice);
          if (unit !== 'hourly' && rule.billing_model === 'hybrid')
            throw new ReadinessError([
              { code: 'hybrid_requires_hourly_client_rates', sourceId: row.id },
            ]);
          const charge = charges.charge({
            sourceId: row.id,
            projectId: rule.project_id,
            workerId: row.worker_id,
            workDate: row.work_date,
            minutes: billableMinutes,
            currency: rule.currency,
            unit,
            rateMinor: rate,
            groupKey: `${row.worker_id}:${slice.category}`,
          });
          const amount = money(rule.currency, charge.amountMinor);
          subtotal = add(subtotal, amount);
          const workerDayKey = `${row.worker_id}:${row.work_date}`;
          const day = daily.get(workerDayKey) ?? {
            workerId: row.worker_id,
            workDate: row.work_date,
            minutes: 0,
            rate: 0n,
            sourceIds: new Set<string>(),
          };
          day.minutes += billableMinutes;
          day.rate = day.rate > rate ? day.rate : rate;
          day.sourceIds.add(row.id);
          if (unit === 'hourly') daily.set(workerDayKey, day);
          const hoursLabel = invoiceHoursLabelKey(row.category, slice.category);
          this.insertInvoiceLine(
            id,
            labels.laborDescription({
              workerId: row.worker_id,
              workDate: row.work_date,
              hoursLabel,
              summary: row.activity_summary,
            }),
            charge.numerator,
            charge.denominator,
            safeInteger(rate),
            amount.minorUnits,
            'time',
            row.id,
            {
              ...row,
              customerBillingUnit: unit,
              customerChargeBucketKey: charge.bucketKey,
              sourceEntryId: row.id,
              sourceVersion: row.version,
              sourceActualMinutes: row.minutes,
              commercialCategory: slice.category,
              commercialSliceMinutes: slice.minutes,
              commercialBilledMinutes: billableMinutes,
              commercialPolicyId: slice.policyId,
              commercialSliceIndex: slice.sliceIndex,
              hoursLabel,
              customerPurchaseOrder: labels.po(row.worker_id, row.work_date),
              ...(overrideRate !== null ? { overrideRateMinor: overrideRate.toString() } : {}),
              ...(overrideMinutes !== undefined
                ? { workedMinutes: slice.minutes, overrideBilledMinutes: overrideMinutes }
                : {}),
            },
          );
        }
        const roundingFrom = invoiceRoundingFrom(this.sqlite, rule.project_id);
        if (roundingFrom && roundingFrom <= periodEnd)
          subtotal = add(
            subtotal,
            money(rule.currency, this.roundInvoiceHoursUp(id, rule.currency, overrides, roundingFrom)),
          );
        const minimum = this.sqlite
          .prepare('SELECT client_daily_minimum_minutes FROM project WHERE id=?')
          .get(rule.project_id) as { client_daily_minimum_minutes: number | null } | undefined;
        if (minimum?.client_daily_minimum_minutes) {
          const days = this.invoiceMinimumDays(principal,rule.project_id,billingRuleId,periodStart,periodEnd,selection,daily);
          const holders = dailyMinimumHolders(this.sqlite,rule.project_id);
          for (const day of days) {
            if (holders.has(dailyMinimumLineId(rule.project_id,day.workerId,day.workDate))) continue;
            // Billed hours set for this invoice are final: no daily-minimum top-up on top.
            if (
              overrides?.people.some(
                (person) =>
                  person.workerId === day.workerId &&
                  person.billedMinutes !== null &&
                  !isExtraComponentOverride(person),
              )
            )
              continue;
            const topUp = Math.max(0, minimum.client_daily_minimum_minutes - day.minutes);
            if (!topUp) continue;
            const amount = dailyMinimumTopUp(
              money(rule.currency, day.rate),
              day.minutes,
              minimum.client_daily_minimum_minutes,
            );
            subtotal = add(subtotal, amount);
            this.insertInvoiceLine(
              id,
              `${day.workDate} · contractual daily minimum top-up`,
              topUp,
              60,
              safeInteger(day.rate),
              amount.minorUnits,
              'billing_adjustment',
              `${rule.project_id}:${day.workerId}:${day.workDate}:daily-minimum`,
              {
                projectId: rule.project_id,
                workerId: day.workerId,
                workDate: day.workDate,
                actualMinutes: day.minutes,
                minimumMinutes: minimum.client_daily_minimum_minutes,
                topUpMinutes: topUp,
                sourceTimeIds: [...day.sourceIds],
              },
            );
          }
        }
      }
      if (
        this.extrasCarrier(rule.project_id, rule.stream_type, periodStart, periodEnd, id) &&
        !(rule.billing_model === 'all_in' && fixedAmount !== null)
      ) {
        // Assignment extras (per diem, safety allowance): one line per person and extra, for
        // the worked days of this period that no other live invoice charged yet. They go on the
        // carrier stream (hours, or the separate expenses invoice) and are never taxed.
        const extraLabels = new InvoiceLineLabels(this.sqlite, rule.project_id);
        for (const charge of this.invoiceExtraCharges(rule.project_id, periodStart, periodEnd, id)) {
          if (charge.currency !== rule.currency)
            throw new ReadinessError([
              { code: 'assignment_extra_currency_mismatch', sourceId: charge.projectMemberId },
            ]);
          subtotal = add(subtotal, money(rule.currency, charge.amountMinor));
          this.insertInvoiceLine(
            id,
            extraChargeDescription(charge, extraLabels.name(charge.workerId)),
            charge.units.length,
            1,
            safeInteger(charge.rateMinor),
            charge.amountMinor,
            'billing_adjustment',
            extraChargeSourceId(charge, rule.project_id),
            extraChargeSnapshot(charge, rule.project_id),
          );
        }
      }
      if (
        rule.stream_type === 'expense' ||
        (rule.stream_type === 'labor' && rule.include_expenses === 1)
      ) {
        const expenseScope = invoiceExpenseScope(periodStart, periodEnd, selection);
        const rows = this.sqlite
          .prepare(
            `SELECT id,spent_on,vendor,category,description,currency,amount_minor,project_currency_amount_minor,billing_amount_minor,billing_treatment,commercial_classification_state,version,quantity,unit_amount_minor,assignment_extra_item_id FROM ${currentExpenseSql(this.sqlite)} AS expense WHERE project_id=? AND ${expenseScope.where} AND approval_state='approved' AND finance_approved_at IS NOT NULL AND commercial_classification_state IN ('classified','legacy_classified') AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND ((rcl.original_id=expense.id AND correction.approval_state='approved') OR (rcl.correction_id=expense.id AND correction.approval_state<>'approved'))) AND (billing_treatment LIKE 'reimbursable%' OR billing_treatment IN ('allowance_per_diem')) AND billing_state IN ('unlocked','locked') AND invoice_id IS NULL AND ${NOT_RECOVERED_FROM_SUPPLIER_SQL} ORDER BY spent_on,id`,
          )
          .all(rule.project_id, ...expenseScope.args) as Array<{
          id: string;
          spent_on: string;
          vendor: string;
          category: string;
          description: string;
          currency: Currency;
          amount_minor: number;
          project_currency_amount_minor: number | null;
          billing_amount_minor: number | null;
          billing_treatment: string;
          commercial_classification_state: string;
          version: number;
          quantity: number | null;
          unit_amount_minor: number | null;
          assignment_extra_item_id: string | null;
        }>;
        const expenseLabels = new InvoiceLineLabels(this.sqlite, rule.project_id);
        const billedRows = rows.filter((row) => invoiceSourceSelected(selection, 'expense', row.id));
        // Nights of an item counted by quantity changed on this invoice, and nights left
        // open by an earlier invoice (owner decision 2026-12-05).
        const nights = this.invoiceNightsPlan({
          projectId: rule.project_id,
          invoiceId: id,
          currency: rule.currency,
          periodStart,
          periodEnd,
          expenseIds: billedRows.map((row) => row.id),
        });
        for (const row of billedRows) {
          if (
            row.currency !== rule.currency &&
            (row.project_currency_amount_minor === null || row.billing_amount_minor === null)
          )
            throw new ReadinessError([
              { code: 'missing_expense_currency_conversion', sourceId: row.id },
            ]);
          if (
            row.commercial_classification_state === 'classified' &&
            (row.project_currency_amount_minor === null || row.billing_amount_minor === null)
          )
            throw new ReadinessError([
              { code: 'missing_expense_finance_projection', sourceId: row.id },
            ]);
          const fullMinor = BigInt(
            row.billing_amount_minor ?? row.project_currency_amount_minor ?? row.amount_minor,
          );
          // Plan 02 section 11: a per-unit expense bills its quantity x the unit (the Extras
          // item's client unit, or the receipt unit in the invoice currency) when exact.
          let lineQuantity =
            row.quantity !== null &&
            fullMinor % BigInt(row.quantity) === 0n
              ? row.quantity
              : 1;
          let billedMinor = fullMinor;
          // The ledger stores integer minor units. Keep one exact lot when the converted
          // unit is fractional, and freeze its unit count for the invoice and its PDF.
          let lineSnapshot: unknown = row.quantity !== null && lineQuantity !== row.quantity
            ? { ...row, billedExpenseUnits: row.quantity }
            : row;
          let lineRow: typeof row & { item_unit_minor?: bigint } = row;
          const reduced = nights.reduce.get(row.id);
          const removed = reduced?.removed ?? 0;
          if (reduced && row.quantity !== null && lineQuantity === row.quantity) {
            // Nights removed on this invoice stay open for a later one (carried back there).
            const unitMinor = fullMinor / BigInt(row.quantity);
            lineQuantity = row.quantity - removed;
            billedMinor = unitMinor * BigInt(lineQuantity);
            lineRow = {
              ...row,
              quantity: lineQuantity,
              billing_amount_minor: safeInteger(billedMinor),
              item_unit_minor: unitMinor,
            };
            lineSnapshot = {
              ...row,
              ...reducedExpenseSnapshot({ ...reduced, unitMinor, originalMinor: fullMinor }),
            };
          }
          subtotal = add(subtotal, money(rule.currency, billedMinor));
          const description = expenseLabels.expenseDescription(lineRow, rule.currency);
          this.insertInvoiceLine(
            id,
            reduced && lineRow !== row
              ? `${description} · ${removed} ${quantityUnitWord(reduced.itemKind, removed)} left for a later invoice`
              : description,
            lineQuantity,
            1,
            safeInteger(lineRow === row ? billedMinor / BigInt(lineQuantity) : fullMinor / BigInt(row.quantity!)),
            billedMinor,
            'expense',
            row.id,
            lineSnapshot,
          );
          this.insertInvoiceSource(
            id,
            'expense',
            row.id,
            row.version,
            rule.billing_model === 'capped_tm',
          );
        }
        for (const line of nights.lines) {
          subtotal = add(subtotal, money(rule.currency, line.amountMinor));
          this.insertInvoiceLine(
            id,
            expenseLabels.nightsDescription(line, rule.currency),
            line.quantity,
            1,
            safeInteger(line.unitMinor),
            line.amountMinor,
            'billing_adjustment',
            nightLineSourceId(line, rule.project_id),
            nightLineSnapshot(line, rule.project_id),
          );
        }
      } else if (rule.stream_type === 'milestone') {
        const milestoneScope = invoiceMilestoneScope(
          periodStart, periodEnd, selection?.filter((ref) => ref.type === 'milestone').map((ref) => ref.id),
        );
        const milestones = this.sqlite
          .prepare(
            `SELECT id,name,description,amount_minor,currency,due_on,version FROM project_milestone WHERE project_id=? AND approval_state IN ('approved','final') AND invoice_id IS NULL AND ${milestoneScope.where} ORDER BY due_on,id`,
          )
          .all(rule.project_id, ...milestoneScope.args) as Array<{
          id: string;
          name: string;
          description: string | null;
          amount_minor: number;
          currency: Currency;
          due_on: string | null;
          version: number;
        }>;
        for (const milestone of milestones) {
          if (!invoiceSourceSelected(selection, 'milestone', milestone.id)) continue;
          if (milestone.currency !== rule.currency)
            throw new ValidationError('Milestone currency does not match the billing stream');
          const amount = money(rule.currency, BigInt(milestone.amount_minor));
          subtotal = add(subtotal, amount);
          this.insertInvoiceLine(
            id,
            `${milestone.name}${milestone.due_on ? ` · ${milestone.due_on}` : ''}`,
            1,
            1,
            milestone.amount_minor,
            amount.minorUnits,
            'milestone',
            milestone.id,
            milestone,
          );
          this.insertInvoiceSource(
            id,
            'milestone',
            milestone.id,
            milestone.version,
            rule.billing_model === 'capped_tm',
          );
        }
      }
      if (capRemaining !== null && repeated.length && subtotal.minorUnits + repeated.reduce((sum,c) => sum + BigInt(c.amount),0n) > capRemaining)
        throw new ValidationError('The repeated charges exceed the remaining project cap.');
      for (const charge of repeated) {
        const unit = charge.reference.unit;
        const description = unit ? `${charge.description.split(' · ').slice(0,-1).join(' · ') || charge.description} · ${unit}` : charge.description;
        this.insertInvoiceLine(id, description, unit ? 1 : charge.quantityNumerator, unit ? 1 : charge.quantityDenominator,
          safeInteger(BigInt(unit ? charge.amount : charge.unitPriceMinor)), BigInt(charge.amount),
          `repeat_${charge.sourceType}`, charge.id, {
            repeatedFrom: { ...charge.reference, sourceType: charge.sourceType, sourceId: charge.sourceId, invoiceNumber: charge.invoiceNumber,
              calculationHash: charge.hash, amountMinor: charge.amount, currency: charge.currency },
            confirmedBy: keptDraft.repeatConfirmedBy ?? principal?.userId, originalDescription: charge.description,
            workDate: periodEnd, originalPurchaseNo: charge.purchaseNo,
          });
        subtotal = add(subtotal, money(rule.currency, BigInt(charge.amount)));
      }
      if (rule.billing_model === 'capped_tm')
        subtotal = money(
          rule.currency,
          this.applyPriorCappedSourceAllocations(id, rule.project_id),
        );
      if (capRemaining !== null && subtotal.minorUnits > capRemaining) {
        let remaining = capRemaining;
        const lines = this.sqlite
          .prepare(
            'SELECT id,subtotal_minor,snapshot_json FROM invoice_line WHERE invoice_id=? ORDER BY rowid',
          )
          .all(id) as Array<{ id: string; subtotal_minor: number; snapshot_json: string }>;
        for (const line of lines) {
          const original = BigInt(line.subtotal_minor);
          const allocated = remaining > 0n ? (original < remaining ? original : remaining) : 0n;
          const snapshot = JSON.parse(line.snapshot_json) as Record<string, unknown>;
          snapshot.capApplied = true;
          snapshot.originalSubtotalMinor = original.toString();
          snapshot.allocatedSubtotalMinor = allocated.toString();
          this.sqlite
            .prepare(
              'UPDATE invoice_line SET subtotal_minor=?,unit_price_minor=?,snapshot_json=? WHERE id=?',
            )
            .run(safeInteger(allocated), safeInteger(allocated), JSON.stringify(snapshot), line.id);
          remaining -= allocated;
        }
        subtotal = money(rule.currency, capRemaining);
      }
      if (rule.billing_model === 'all_in' && rule.stream_type === 'labor' && fixedAmount !== null) {
        const coveredSources = new Map<string, { id: string; version: number }>();
        for (const slice of this.billingTimeSlices(
          rule.project_id,
          periodStart,
          periodEnd,
          selection,
        )) {
          if (
            ['approved', 'locked'].includes(slice.row.approval_state) &&
            slice.row.billability_state === 'billable' &&
            slice.row.invoice_id === null &&
            slice.clientBillable
          )
            coveredSources.set(slice.row.id, {
              id: slice.row.id,
              version: slice.row.version,
            });
        }
        for (const source of coveredSources.values())
          this.insertInvoiceSource(id, 'time', source.id, source.version);
      }
      // Per-invoice currency (fx-contract section 5 step 2): every line was built in the project
      // (functional) currency above; convert them all at the one recorded rate. Row edits below
      // are then in the document currency. Without fx nothing changes.
      const keptFx = invoiceFxFromSnapshot(keptSnapshot);
      const fx = this.draftInvoiceFx(rule.currency, keptFx, principal, timestamp);
      const documentCurrency: Currency = fx?.documentCurrency ?? rule.currency;
      if (fx)
        subtotal = money(
          documentCurrency,
          applyInvoiceFxToLines(this.sqlite, id, rule.project_id, fx).documentSubtotalMinor,
        );
      // Rows edited on New invoice (description, billed hours, rate), before the draft's own
      // line edits so a later edit on the draft page still wins.
      let appliedLineEdits: Record<string, unknown>[] = [];
      // As applied on this invoice (pinned per line), stored for a rebuild.
      let storedLineEdits: ResolvedLineEdit[] = [];
      if (overrides?.lines?.length) {
        const applied = this.applyComposerLineEdits(id, overrides.lines);
        subtotal = add(subtotal, money(documentCurrency, applied.deltaMinor));
        appliedLineEdits = applied.changes;
        storedLineEdits = applied.edits;
      }
      // A rate typed on the draft page is in the currency the draft had then (stored since the
      // FX fixes; older edits: the kept draft's currency). When the invoice is now in another
      // currency the rate is dropped (its quantity still applies) and the screen says so.
      const keptPricingCurrency = String(keptFx?.documentCurrency ?? keptDraftCurrency ?? rule.currency);
      let droppedPricingRates = 0;
      for (const [key, edit] of Object.entries(keptPricing)) {
        if (edit.rateMinor === undefined) continue;
        const editCurrency = edit.currency ?? keptPricingCurrency;
        if (editCurrency === documentCurrency) {
          if (!edit.currency) keptPricing[key] = { ...edit, currency: documentCurrency };
          continue;
        }
        const { rateMinor: _dropped, currency: _currency, ...rest } = edit;
        droppedPricingRates += 1;
        if (Object.keys(rest).length) keptPricing[key] = rest;
        else delete keptPricing[key];
      }
      if (Object.keys(keptPricing).length) {
        for (const row of this.sqlite.prepare('SELECT * FROM invoice_line WHERE invoice_id=? ORDER BY rowid').all(id)) {
          const edit = keptPricing[invoiceLineKey(row)];
          if (edit) {
            const { currency: _currency, ...pricing } = edit;
            subtotal = add(subtotal, money(documentCurrency, this.applyDraftLinePricing(row, pricing)));
          }
        }
      }
      // The PO cap is in the project currency: compare the functional value of the lines.
      const functionalSubtotal = fx ? finalizeInvoiceFxLines(this.sqlite, id, fx) : subtotal.minorUnits;
      if (capRemaining !== null && functionalSubtotal > capRemaining)
        throw new ValidationError('The edited invoice exceeds the remaining project cap.');
      if (subtotal.minorUnits <= 0n) {
        const coveredUnit = this.sqlite
          .prepare(
            `SELECT 1 FROM invoice_line WHERE invoice_id=?
          AND quantity_numerator=0 AND json_extract(snapshot_json,'$.customerBillingUnit') IN ('daily','weekly') LIMIT 1`,
          )
          .get(id);
        throw new ReadinessError([
          { code: coveredUnit ? 'no_new_client_unit_charges' : 'no_billable_sources' },
        ]);
      }
      const components = this.sqlite
        .prepare(
          'SELECT basis_points,compound FROM tax_component WHERE tax_profile_id=? ORDER BY calculation_order,id',
        )
        .all(taxProfileId) as Array<{ basis_points: number; compound: number }>;
      // Tax is charged on the hours only (owner decision 2026-12-04), and carried by those
      // lines so the per-source allocation adds up exactly to the invoice tax.
      const tax = this.allocateInvoiceHoursTax(
        id,
        documentCurrency,
        components.map((component) => ({
          basisPoints: component.basis_points,
          compound: component.compound === 1,
        })),
      );
      this.rebuildInvoiceCommercialManifest(id, rule.billing_model, timestamp);
      if (this.invoiceOverrideScope) {
        const actor =
          principal?.userId ??
          this.invoiceOverrideScope.value.people[0]?.createdBy ??
          this.invoiceOverrideScope.value.invoiceCreatedBy;
        if (!actor && hasInvoiceOverrides(this.invoiceOverrideScope.value))
          throw new ValidationError('Invoice overrides require a signed-in user');
        let changes: ReturnType<typeof persistInvoiceOverrides> = { created: [], superseded: [] };
        let extraChanges: ReturnType<typeof persistInvoiceExtraAdjustments> = { created: [], superseded: [] };
        // An inherited scope with row edits only (e.g. a job rebuild) has no rows to write.
        if (actor) {
          try {
            changes = persistInvoiceOverrides(this.sqlite, {
              invoiceId: id,
              desired: this.invoiceOverrideScope.value,
              actorUserId: actor,
              worked: billedPlan?.worked ?? new Map(),
              timestamp,
            });
          } catch (error) {
            if (error instanceof Error && /invoice overrides/iu.test(error.message))
              throw new ConflictError('Invoice-only changes can be made on an unissued draft only');
            throw error;
          }
          try {
            extraChanges = persistInvoiceExtraAdjustments(this.sqlite, {
              invoiceId: id,
              desired: this.invoiceOverrideScope.value.extras ?? [],
              actorUserId: actor,
              timestamp,
            });
          } catch (error) {
            if (error instanceof InvoiceOverrideValidationError) throw new ValidationError(error.message);
            if (error instanceof Error && /invoice extra adjustments/iu.test(error.message))
              throw new ConflictError('Invoice-only changes can be made on an unissued draft only');
            throw error;
          }
        }
        if (principal && appliedLineEdits.length)
          this.audit(principal, 'invoice.draft_details_update', 'invoice', id, {
            field: 'composer_line_edits',
            projectId: rule.project_id,
            edits: describeLineEdits(storedLineEdits),
            lines: appliedLineEdits,
          });
        // The reason is printed nowhere; it is kept here and on the adjustment row.
        if (principal && (extraChanges.created.length || extraChanges.superseded.length))
          this.audit(principal, 'invoice.extra_days_adjust', 'invoice', id, {
            projectId: rule.project_id,
            created: extraChanges.created,
            superseded: extraChanges.superseded,
          });
        if (principal && changes.created.length)
          this.audit(principal, 'invoice_line_override.create', 'invoice', id, {
            projectId: rule.project_id,
            created: changes.created,
            superseded: changes.superseded,
          });
        else if (principal && changes.superseded.length)
          this.audit(principal, 'invoice_line_override.supersede', 'invoice', id, {
            projectId: rule.project_id,
            superseded: changes.superseded,
          });
      }
      const total = add(subtotal, tax);
      const provenance = this.billingCalculationProvenance(
        id,
        billingRuleId,
        periodStart,
        periodEnd,
        principal,
        execution,
        selection,
      );
      // A document-currency invoice prints the bank details for that currency (section 6).
      const fxSettings = fx
        ? readIssuerDocumentSettingsForDocument(this.sqlite, rule.legal_entity_id, rule.currency, documentCurrency)
        : null;
      const issuerSettings =
        fxSettings?.settings ?? readIssuerDocumentSettings(this.sqlite, rule.legal_entity_id, rule.currency);
      const fxBlock =
        fx && fxSettings
          ? invoiceSnapshotFxBlock(
              fx,
              {
                functionalSubtotalMinor: functionalSubtotal,
                // The same tax rules on the functional lines (not the document tax read back).
                functionalTaxMinor: invoiceFxFunctionalTaxOfDraft(
                  this.sqlite,
                  id,
                  fx,
                  components.map((component) => ({ basisPoints: component.basis_points, compound: component.compound === 1 })),
                  tax.minorUnits,
                ),
              },
              fxSettings.bank,
            )
          : null;
      const presentation = issuerSettingsPresentation(issuerSettings);
      const projectReference = this.sqlite
        .prepare(
          'SELECT p.po_number,p.name,p.project_number,c.po_reference FROM project p JOIN client c ON c.id=p.client_id WHERE p.id=?',
        )
        .get(rule.project_id);
      // Everyone on this invoice shares one assignment PO: that PO is printed (owner decision
      // 2026-11-17). An invoice-only PO still wins; otherwise the stream/project PO applies.
      const repeatPurchaseNo = repeated.length && repeated.every((row) => row.purchaseNo === repeated[0]!.purchaseNo) &&
        !this.sqlite.prepare("SELECT 1 FROM invoice_line WHERE invoice_id=? AND source_type NOT LIKE 'repeat_%' LIMIT 1").get(id)
          ? repeated[0]!.purchaseNo : null;
      const assignmentPurchaseNo = overrides?.purchaseNo
        ? null : new InvoiceLineLabels(this.sqlite, rule.project_id).sharedPurchaseOrder(id) ?? repeatPurchaseNo;
      this.sqlite
        .prepare(
          'UPDATE invoice SET subtotal_minor=?,tax_minor=?,total_minor=?,snapshot_json=?,planned_issue_on=?,updated_at=? WHERE id=?',
        )
        .run(
          safeInteger(subtotal.minorUnits),
          safeInteger(tax.minorUnits),
          safeInteger(total.minorUnits),
          JSON.stringify({
            purchaseNo:
              overrides?.purchaseNo ??
              assignmentPurchaseNo ??
              effectivePurchaseReference(
                rule.po_number_override,
                projectReference?.po_number,
                projectReference?.po_reference,
                { name: projectReference?.name, number: projectReference?.project_number },
              ),
            ...(overrides?.purchaseNo || assignmentPurchaseNo ? { draftOnlyOverrides: ['purchaseNo'] } : {}),
            ...(assignmentPurchaseNo ? { purchaseNoSource: 'assignment' } : {}),
            ...(overrides && hasInvoiceOverrides(overrides)
              ? { invoiceOverrides: describeInvoiceOverrides(overrides) }
              : {}),
            lineGrouping: keptLineGrouping ?? (keptSnapshot || rule.stream_type !== 'labor' ? 'worker' :
              this.newInvoiceLineGrouping(rule.project_id, rule.grouping_mode, periodStart, periodEnd)),
            ...this.extrasPlacementSnapshot(rule.project_id, rule.stream_type, periodStart, periodEnd),
            ...(repeated.length ? { repeatCharges: repeated.map((charge) => charge.reference), repeatConfirmedBy: keptDraft.repeatConfirmedBy ?? principal?.userId } : {}),
            ...keptPresentation,
            ...keptBillTo,
            ...(Object.keys(keptPricing).length ? { linePricing: keptPricing } : {}),
            // Draft-page rates dropped by this rebuild (typed in another currency): shown once.
            ...(droppedPricingRates ? { linePricingRatesDropped: droppedPricingRates } : {}),
            ...(keptDraft.lineDescriptions ? { lineDescriptions: keptDraft.lineDescriptions } : {}),
            // Composer row edits, applied again when the draft is rebuilt (loadInvoiceOverrides).
            ...(storedLineEdits.length ? { lineEdits: describeLineEdits(storedLineEdits) } : {}),
            termsAndInstructions: {
              ...presentation.termsAndInstructions,
              pastDueNotice: rule.past_due_notice,
            },
            companyInfo: presentation.companyInfo,
            issuerDocumentSettingsVersion: issuerSettings.version,
            paymentTermsDays: rule.payment_terms_days,
            invoiceDate: timestamp.slice(0, 10),
            billingRuleVersion: rule.version,
            billingRuleEffectiveTo: rule.effective_to,
            includeExpenses: rule.include_expenses === 1,
            billingCalculationFingerprint: provenance.fingerprint,
            calculationSelections: provenance.selectedRules,
            // Per-invoice currency: the rate, its source and date, and the functional totals.
            ...(fxBlock ? { fx: fxBlock } : {}),
          }),
          timestamp.slice(0, 10),
          timestamp,
          id,
        );
      if (fx || keptFx)
        this.sqlite.prepare('UPDATE invoice SET currency=? WHERE id=?').run(documentCurrency, id);
      if (principal && fxBlock && !sameInvoiceFx(keptFx, fx))
        // Reviewed action (no migration): field 'fx_apply' / 'fx_clear' like 'composer_line_edits'.
        this.audit(principal, 'invoice.draft_details_update', 'invoice', id, {
          field: 'fx_apply',
          ...invoiceFxAuditDetails(rule.project_id, fxBlock, { subtotalMinor: subtotal.minorUnits, taxMinor: tax.minorUnits }),
        });
      else if (principal && keptFx && !fx)
        this.audit(principal, 'invoice.draft_details_update', 'invoice', id, {
          field: 'fx_clear',
          projectId: rule.project_id,
          previous: invoiceSnapshotFx(keptSnapshot),
        });
      if (principal && repeated.length)
        this.audit(principal,'invoice.draft_details_update','invoice',id,{ field: 'repeat_charge_confirmation', projectId: rule.project_id,
          lines: repeated.map((charge) => ({ ...charge.reference, amountMinor: charge.amount, calculationHash: charge.hash, currency: charge.currency })) });
      if (principal)
        this.audit(principal, 'invoice.draft_create', 'invoice', id, {
          billingRuleId,
          periodStart,
          periodEnd,
          ...(refreshInvoiceId ? { selectedSourceRefresh: true } : {}),
          ...(recovery
            ? {
                recalculatedFromInvoiceId: recovery.invoiceId,
                recalculatedFromVersion: recovery.version,
                reason: recovery.reason,
              }
            : {}),
        });
      return { id, created: !refreshed, refreshed };
    });
  }

  /** Rebuild an unissued approval under current terms; the replacement needs fresh approval. */
  recalculateApprovedInvoice(
    principal: Principal,
    invoiceId: string,
    expectedVersion: number,
    reason: string,
  ): { id: string; created: boolean } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
      throw new ValidationError('Current invoice version is required');
    const auditReason = assertText(storedAuditReason(reason, 3), 'Recalculation reason', 2000);
    return this.transaction(() => {
      const priorRecovery = this.sqlite
        .prepare(
          `SELECT replacement_invoice_id id FROM invoice_approved_supersession
           WHERE prior_invoice_id=? AND prior_approval_version=?`,
        )
        .get(invoiceId, expectedVersion) as { id: string } | undefined;
      if (priorRecovery) return { id: priorRecovery.id, created: false };
      const invoice = this.sqlite
        .prepare(
          `SELECT id,state,version,billing_rule_id,period_start,period_end,snapshot_json,
                  invoice_number,issued_at,source_lock_at
             FROM invoice WHERE id=?`,
        )
        .get(invoiceId) as
        | {
            id: string;
            state: string;
            version: number;
            billing_rule_id: string | null;
            period_start: string | null;
            period_end: string | null;
            snapshot_json: string | null;
            invoice_number: string | null;
            issued_at: string | null;
            source_lock_at: string | null;
          }
        | undefined;
      if (!invoice) throw new ValidationError('Invoice not found');
      if (invoice.version !== expectedVersion)
        throw new ConflictError('Invoice changed. Reload before recalculating.');
      if (
        invoice.state !== 'approved' ||
        invoice.invoice_number ||
        invoice.issued_at ||
        invoice.source_lock_at ||
        !invoice.billing_rule_id ||
        !invoice.period_start ||
        !invoice.period_end
      )
        throw new ConflictError('Only an unissued approved invoice can be recalculated');
      const protectedReference = this.sqlite
        .prepare(
          `SELECT 1 FROM localized_pdf_variant WHERE owner_type='invoice' AND owner_id=?
           UNION ALL SELECT 1 FROM invoice_adjustment
             WHERE original_invoice_id=? OR adjustment_invoice_id=?
           UNION ALL SELECT 1 FROM payment WHERE invoice_id=?
           UNION ALL SELECT 1 FROM invoice_source WHERE invoice_id=? AND locked_at IS NOT NULL
           UNION ALL SELECT 1 FROM invoice_commercial_source_manifest
             WHERE invoice_id=? AND locked_at IS NOT NULL LIMIT 1`,
        )
        .get(invoiceId, invoiceId, invoiceId, invoiceId, invoiceId, invoiceId);
      if (protectedReference)
        throw new ConflictError('Invoice has finalized evidence and cannot be recalculated');
      const sourceLinks = this.sqlite
        .prepare('SELECT * FROM invoice_source WHERE invoice_id=? ORDER BY source_type,source_id')
        .all(invoiceId) as Record<string, unknown>[];
      const sourceLinksJson = JSON.stringify(sourceLinks);
      const originalLines = this.sqlite
        .prepare('SELECT * FROM invoice_line WHERE invoice_id=? ORDER BY rowid')
        .all(invoiceId);
      const supersededAt = now();
      // Free only the mutable reservation. The approved invoice, lines,
      // commercial manifest and original source-link bytes remain inspectable.
      this.sqlite.prepare('DELETE FROM invoice_source WHERE invoice_id=?').run(invoiceId);
      const moved = this.sqlite
        .prepare(
          "UPDATE invoice SET state='superseded',version=version+1,updated_at=? WHERE id=? AND state='approved' AND version=?",
        )
        .run(supersededAt, invoiceId, expectedVersion);
      if (moved.changes !== 1)
        throw new ConflictError('Invoice changed. Reload before recalculating.');
      // The replacement draft carries the approved invoice's invoice-only overrides.
      const carried = loadInvoiceOverrides(this.sqlite, invoiceId);
      const previousScope = this.invoiceOverrideScope;
      if (carried) this.invoiceOverrideScope = { value: carried, explicit: true };
      const rebuilt = (() => {
        try {
          return this.createInvoiceDraftCore(
        invoice.billing_rule_id,
        invoice.period_start,
        invoice.period_end,
        principal,
        undefined,
        { invoiceId, version: expectedVersion, reason: auditReason },
        compositionSelectionForRebuild(this.sqlite, invoiceId, principal),
          );
        } finally {
          this.invoiceOverrideScope = previousScope;
        }
      })();
      if (!rebuilt.created || rebuilt.id === invoiceId)
        throw new ConflictError('Invoice could not be recalculated; prior approval is preserved');
      const replacementSources = this.sqlite
        .prepare('SELECT source_type,source_id FROM invoice_source WHERE invoice_id=?')
        .all(rebuilt.id) as Array<{ source_type: string; source_id: string }>;
      const replacementKeys = new Set(
        replacementSources.map((row) => `${row.source_type}\u0000${row.source_id}`),
      );
      if (
        sourceLinks.some((row) => !replacementKeys.has(`${row.source_type}\u0000${row.source_id}`))
      )
        throw new ConflictError('Replacement draft did not retain every approved source');
      this.sqlite
        .prepare(
          `INSERT INTO invoice_approved_supersession(
             prior_invoice_id,replacement_invoice_id,prior_approval_version,
             source_links_json,source_links_sha256,prior_snapshot_sha256,prior_lines_sha256,
             reason,actor_id,superseded_at
           ) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          invoiceId,
          rebuilt.id,
          expectedVersion,
          sourceLinksJson,
          createHash('sha256').update(sourceLinksJson).digest('hex'),
          createHash('sha256')
            .update(invoice.snapshot_json ?? 'null')
            .digest('hex'),
          createHash('sha256').update(JSON.stringify(originalLines)).digest('hex'),
          auditReason,
          principal.userId,
          supersededAt,
        );
      return { id: rebuilt.id, created: true };
    });
  }

  createInvoiceAdjustment(
    principal: Principal,
    input: Readonly<{
      originalInvoiceId: string;
      adjustmentType: 'credit' | 'debit' | 'correction';
      /** Gross amount. Tax is unsigned except for a zero-gross net/tax reclassification. */
      amountMinor: bigint;
      taxMinor?: bigint;
      reason?: string;
      idempotencyKey?: string;
    }>,
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    const taxMagnitude = input.taxMinor ?? 0n;
    const taxOnly = input.amountMinor === 0n && input.adjustmentType === 'correction' && taxMagnitude !== 0n;
    if (input.amountMinor === 0n && !taxOnly) throw new ValidationError('Adjustment amount must be non-zero');
    const grossMagnitude = input.amountMinor < 0n ? -input.amountMinor : input.amountMinor;
    if (!taxOnly && (taxMagnitude < 0n || taxMagnitude > grossMagnitude))
      throw new ValidationError('Adjustment tax must be between zero and the gross amount');
    const reason = assertText(storedAuditReason(input.reason), 'Adjustment reason', 2000);
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `adjustment-v1:${createHash('sha256')
        .update(
          JSON.stringify({
            originalInvoiceId: input.originalInvoiceId,
            adjustmentType: input.adjustmentType,
            amountMinor: input.amountMinor.toString(),
            reason,
            ...(input.taxMinor === undefined ? {} : { taxMinor: taxMagnitude.toString() }),
          }),
        )
        .digest('hex')}`;
    if (idempotencyKey.length < 8 || idempotencyKey.length > 240)
      throw new ValidationError('Adjustment idempotency key is invalid');
    return this.transaction(() => {
      const existing = this.sqlite
        .prepare(
          `SELECT ia.id adjustment_id,ia.original_invoice_id,ia.adjustment_invoice_id,
                  ia.adjustment_type,ia.reason,i.total_minor,i.tax_minor
           FROM invoice_adjustment ia JOIN invoice i ON i.id=ia.adjustment_invoice_id
           WHERE ia.idempotency_key=?`,
        )
        .get(idempotencyKey) as
        | {
            adjustment_id: string;
            original_invoice_id: string;
            adjustment_invoice_id: string;
            adjustment_type: string;
            reason?: string;
            total_minor: number;
            tax_minor: number;
          }
        | undefined;
      const requestedSignedAmount =
        input.adjustmentType === 'credit'
          ? -(input.amountMinor < 0n ? -input.amountMinor : input.amountMinor)
          : input.adjustmentType === 'debit'
            ? input.amountMinor < 0n
              ? -input.amountMinor
              : input.amountMinor
            : input.amountMinor;
      const signedTax = requestedSignedAmount < 0n ? -taxMagnitude : taxMagnitude;
      const signedNet = requestedSignedAmount - signedTax;
      if (existing) {
        if (
          existing.original_invoice_id !== input.originalInvoiceId ||
          existing.adjustment_type !== input.adjustmentType ||
          existing.reason !== reason ||
          BigInt(existing.total_minor) !== requestedSignedAmount ||
          BigInt(existing.tax_minor) !== signedTax
        )
          throw new ConflictError(
            'Adjustment idempotency key was already used for another command',
          );
        return {
          id: existing.adjustment_invoice_id,
          adjustmentId: existing.adjustment_id,
          created: false,
        };
      }
      const original = this.sqlite
        .prepare(
          "SELECT id,project_id,billing_rule_id,currency,period_start,period_end,state,CAST(total_minor AS TEXT) total_minor,CAST(tax_minor AS TEXT) tax_minor,snapshot_json FROM invoice WHERE id=? AND state IN ('issued','sent','partially_paid','paid','overdue')",
        )
        .get(input.originalInvoiceId) as
        | {
            id: string;
            project_id: string;
            billing_rule_id: string;
            snapshot_json: string | null;
            currency: Currency;
            period_start: string;
            period_end: string;
            state: string;
            total_minor: string;
            tax_minor: string;
          }
        | undefined;
      if (!original) throw new ValidationError('Issued original invoice required');
      if (input.taxMinor !== undefined && requestedSignedAmount <= 0n) {
        const previous = this.sqlite.prepare(
          `SELECT CAST(i.total_minor AS TEXT) gross,CAST(i.tax_minor AS TEXT) tax
             FROM invoice_adjustment a JOIN invoice i ON i.id=a.adjustment_invoice_id
            WHERE a.original_invoice_id=? AND i.total_minor<=0
              AND i.state NOT IN ('cancelled','void','superseded')`,
        ).all(original.id);
        const remainingGross = previous.reduce((total,row)=>total+BigInt(String(row.gross)),BigInt(original.total_minor)) + requestedSignedAmount;
        const remainingTax = previous.reduce((total,row)=>total+BigInt(String(row.tax)),BigInt(original.tax_minor)) + signedTax;
        if (remainingTax<0n || remainingTax>remainingGross)
          throw new ValidationError('Adjustment exceeds the remaining net or tax on the original invoice');
      }
      if (requestedSignedAmount < 0n) {
        const originalGross = BigInt(original.total_minor);
        const requestedCredit = -requestedSignedAmount;
        if (originalGross <= 0n || requestedCredit > originalGross)
          throw new ValidationError('Credit adjustment exceeds original invoice gross');
        const priorCredits = (
          this.sqlite
            .prepare(
              `SELECT CAST(i.total_minor AS TEXT) amount
                 FROM invoice_adjustment ia
                 JOIN invoice i ON i.id=ia.adjustment_invoice_id
                WHERE ia.original_invoice_id=? AND i.total_minor<0 AND i.state NOT IN ('cancelled','void','superseded')`,
            )
            .all(original.id) as Array<{ amount: string }>
        ).reduce((sum, row) => sum - BigInt(row.amount), 0n);
        if (priorCredits + requestedCredit > originalGross)
          throw new ValidationError('Cumulative credit adjustments exceed original invoice gross');
      }
      const adjustmentId = newId();
      const invoiceId = newId();
      const signedAmount = requestedSignedAmount;
      const timestamp = now();
      this.sqlite
        .prepare(
          'INSERT INTO invoice(id,project_id,billing_rule_id,stream_type,state,currency,subtotal_minor,tax_minor,total_minor,period_start,period_end,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        )
        .run(
          invoiceId,
          original.project_id,
          original.billing_rule_id,
          'adjustment',
          'draft',
          original.currency,
          safeInteger(signedNet),
          safeInteger(signedTax),
          safeInteger(signedAmount),
          original.period_start,
          original.period_end,
          timestamp,
          timestamp,
        );
      this.insertInvoiceLine(
        invoiceId,
        `${input.adjustmentType.toUpperCase()} · ${reason}`,
        1,
        1,
        safeInteger(signedNet),
        signedNet,
        'adjustment',
        adjustmentId,
        { originalInvoiceId: original.id, adjustmentType: input.adjustmentType, reason,
          ...(input.taxMinor === undefined ? {} : { taxCorrection: {
            net: signedNet.toString(), tax: signedTax.toString(), gross: signedAmount.toString(),
          } }),
        },
      );
      if (input.taxMinor !== undefined) {
        const exactBps = signedNet !== 0n && signedTax * signedNet >= 0n && (signedTax*10000n)%signedNet === 0n
          ? (signedTax*10000n)/signedNet : null;
        this.sqlite.prepare(
          `UPDATE invoice_line SET unit_amount_minor=?,net_amount_minor=?,tax_minor=?,
                   tax_amount_minor=?,gross_amount_minor=?,tax_bps=? WHERE invoice_id=? AND source_id=?`,
        ).run(safeInteger(signedNet),safeInteger(signedNet),safeInteger(signedTax),
          safeInteger(signedTax),safeInteger(signedAmount),
          exactBps!==null && exactBps<=BigInt(Number.MAX_SAFE_INTEGER) ? Number(exactBps) : null,
          invoiceId,adjustmentId);
      }
      this.insertInvoiceSource(invoiceId, 'adjustment', adjustmentId, 1);
      // A credit / debit note of a document-currency invoice keeps the original's rate, so its
      // functional reversal is exact (fx-contract section 2). Other adjustments are unchanged.
      const originalFx = invoiceSnapshotFx(original.snapshot_json);
      if (originalFx) {
        // A full reversal of the net / tax is exactly the original's functional net / tax.
        const originalTax = BigInt(original.tax_minor);
        const functionalNet = functionalShareMinor(signedNet, originalFx, {
          documentMinor: originalTax - BigInt(original.total_minor),
          functionalMinor: -BigInt(originalFx.functionalSubtotalMinor),
        });
        const functionalTax = functionalShareMinor(signedTax, originalFx, {
          documentMinor: -originalTax,
          functionalMinor: -BigInt(originalFx.functionalTaxMinor),
        });
        this.sqlite.prepare('UPDATE invoice SET snapshot_json=? WHERE id=?').run(
          JSON.stringify({
            fx: {
              ...originalFx,
              functionalSubtotalMinor: functionalNet.toString(),
              functionalTaxMinor: functionalTax.toString(),
              functionalTotalMinor: (functionalNet + functionalTax).toString(),
            },
          }),
          invoiceId,
        );
      }
      this.rebuildInvoiceCommercialManifest(invoiceId, 'adjustment', timestamp);
      this.sqlite
        .prepare(
          'INSERT INTO invoice_adjustment(id,original_invoice_id,adjustment_invoice_id,adjustment_type,reason,created_by,created_at,idempotency_key) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(
          adjustmentId,
          original.id,
          invoiceId,
          input.adjustmentType,
          reason,
          principal.userId,
          timestamp,
          idempotencyKey,
        );
      this.sqlite
        .prepare('UPDATE invoice SET version=version+1,updated_at=? WHERE id=?')
        .run(timestamp, original.id);
      this.audit(principal, 'invoice.adjustment.create', 'invoice', invoiceId, {
        originalInvoiceId: original.id,
        adjustmentType: input.adjustmentType,
        amountMinor: signedAmount.toString(),
        netMinor: signedNet.toString(),
        taxMinor: signedTax.toString(),
      });
      return { id: invoiceId, adjustmentId, created: true };
    });
  }

  /**
   * Owner/Finance (D4 follow-up, 2026-11-26): invoice to a supplier the expenses J&A paid for
   * its technicians that are still to recover from it. One draft per source project, on the
   * supplier's client record, issued by the same company and in the same currency as that
   * project. Each expense goes on one line and on at most one live invoice; an expense already
   * deducted from a settlement is refused (and the other way round).
   */
  createSupplierRecoveryInvoices(
    principal: Principal,
    input: Readonly<{
      supplierId: string;
      expenseIds: readonly string[];
      billing?: SupplierBillingInput;
    }>,
  ): { invoices: RecoveryInvoiceResult[]; billingAccountCreated: boolean } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    if (!hasSupplierRecovery(this.sqlite))
      throw new ConflictError('Invoices to suppliers need the latest database update');
    const requested = [...new Set(input.expenseIds.map(String))];
    if (!requested.length || requested.length > 500)
      throw new ValidationError('Choose the expenses to invoice');
    const v3 = new V3Repository(this.sqlite);
    return this.transaction(() => {
      const supplier = this.sqlite
        .prepare('SELECT id,name,status FROM supplier WHERE id=?')
        .get(input.supplierId) as { id: string; name: string; status: string } | undefined;
      if (!supplier) throw new ValidationError('Supplier not found');
      const expenses = recoverableSupplierExpenses(
        this.sqlite,
        supplier.id,
        requested,
        (expense) =>
          supplierExpenseTreatment(
            effectiveSupplierExpenseRule(this.sqlite, {
              projectId: expense.projectId,
              workerId: expense.workerId,
              onDate: expense.spentOn,
            })?.carrier ?? 'ja',
            expense.whoPaid,
          ) === 'recharge',
      );
      if (expenses.length !== requested.length)
        throw new ConflictError(
          expenses.length === 0
            ? 'Nothing is left to invoice to this supplier. Reload the page.'
            : 'Some of these expenses changed (deducted, invoiced or no longer recharged). Reload the page.',
        );
      let account = supplierBillingAccount(this.sqlite, supplier.id);
      let billingAccountCreated = false;
      if (!account) {
        if (!input.billing) throw supplierBillingDetailsRequired();
        const billing = normalizeSupplierBilling(input.billing);
        const first = this.sqlite
          .prepare('SELECT timezone,currency FROM project WHERE id=?')
          .get(expenses[0]!.projectId) as { timezone: string; currency: Currency };
        const client = this.createClient(principal, {
          clientCode: billing.clientCode || undefined,
          legalName: billing.legalName,
          displayName: supplier.name,
          currency: first.currency,
          timezone: first.timezone,
          billingEmail: billing.billingEmail || undefined,
          billingContactName: billing.billingEmail ? undefined : billing.legalName,
          billingAddress: billing.billingAddress,
          paymentTermsDays: 30,
          notes: `Supplier ${supplier.name}: invoices for expenses J&A paid for its technicians.`,
        });
        if (billing.taxId && this.clientTaxIdColumn() !== 'NULL')
          this.sqlite
            .prepare('UPDATE client SET tax_id=?,updated_at=?,version=version+1 WHERE id=?')
            .run(billing.taxId, now(), client.id);
        this.sqlite
          .prepare(
            'INSERT INTO supplier_billing_account(supplier_id,client_id,created_by,created_at) VALUES(?,?,?,?)',
          )
          .run(supplier.id, client.id, principal.userId, now());
        this.audit(principal, 'supplier.billing_account_create', 'supplier', supplier.id, {
          clientId: client.id,
          clientNumber: client.clientNumber,
        });
        account = supplierBillingAccount(this.sqlite, supplier.id)!;
        billingAccountCreated = true;
      }
      const byProject = new Map<string, RecoveryExpense[]>();
      for (const expense of expenses)
        byProject.set(expense.projectId, [...(byProject.get(expense.projectId) ?? []), expense]);
      const invoices: RecoveryInvoiceResult[] = [];
      for (const [sourceProjectId, group] of byProject) {
        const target = this.supplierRecoveryProject(
          principal,
          v3,
          account,
          supplier,
          sourceProjectId,
        );
        const currency = target.currency;
        if (group.some((expense) => expense.currency !== currency))
          throw new ConflictError('These expenses are in another currency than the project');
        const total = group.reduce((sum, expense) => sum + expense.amountMinor, 0n);
        const dates = group.map((expense) => expense.spentOn).sort();
        const invoiceId = newId();
        const timestamp = now();
        this.sqlite
          .prepare(
            'INSERT INTO invoice(id,project_id,billing_rule_id,stream_type,state,currency,subtotal_minor,tax_minor,total_minor,period_start,period_end,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
          )
          .run(
            invoiceId,
            target.projectId,
            target.billingRuleId,
            SUPPLIER_RECOVERY_STREAM,
            'draft',
            currency,
            safeInteger(total),
            0,
            safeInteger(total),
            dates[0]!,
            dates.at(-1)!,
            timestamp,
            timestamp,
          );
        const recovery = this.sqlite.prepare(
          'INSERT INTO supplier_expense_recovery(id,expense_id,supplier_id,invoice_id,amount_minor,currency,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)',
        );
        for (const expense of group) {
          const technician = expense.workerName;
          this.insertInvoiceLine(
            invoiceId,
            recoveryLineDescription(expense, technician),
            1,
            1,
            safeInteger(expense.amountMinor),
            expense.amountMinor,
            SUPPLIER_RECOVERY_SOURCE,
            expense.expenseId,
            {
              sourceVersion: expense.version,
              expenseId: expense.expenseId,
              supplierId: supplier.id,
              spentOn: expense.spentOn,
              technician,
              category: expense.category,
              vendor: expense.vendor,
              sourceProjectNumber: expense.projectNumber,
              currency,
              amountMinor: expense.amountMinor.toString(),
            },
          );
          recovery.run(
            newId(),
            expense.expenseId,
            supplier.id,
            invoiceId,
            safeInteger(expense.amountMinor),
            currency,
            principal.userId,
            timestamp,
          );
        }
        this.rebuildInvoiceCommercialManifest(invoiceId, SUPPLIER_RECOVERY_STREAM, timestamp);
        this.audit(principal, 'supplier.recovery_invoice_create', 'invoice', invoiceId, {
          supplierId: supplier.id,
          sourceProjectId,
          currency,
          totalMinor: total.toString(),
          expenseIds: group.map((expense) => expense.expenseId),
        });
        invoices.push({
          id: invoiceId,
          projectId: target.projectId,
          currency,
          totalMinor: total.toString(),
          expenseCount: group.length,
        });
      }
      return { invoices, billingAccountCreated };
    });
  }

  /** The supplier's project that carries invoices for one source project (created once). */
  private supplierRecoveryProject(
    principal: Principal,
    v3: V3Repository,
    account: SupplierBillingAccount,
    supplier: { id: string; name: string },
    sourceProjectId: string,
  ): { projectId: string; billingRuleId: string; currency: Currency } {
    const existing = this.sqlite
      .prepare(
        `SELECT r.project_id,r.billing_rule_id,p.currency FROM supplier_recovery_project r
           JOIN project p ON p.id=r.project_id WHERE r.supplier_id=? AND r.source_project_id=?`,
      )
      .get(supplier.id, sourceProjectId) as
      | { project_id: string; billing_rule_id: string; currency: Currency }
      | undefined;
    if (existing)
      return {
        projectId: existing.project_id,
        billingRuleId: existing.billing_rule_id,
        currency: existing.currency,
      };
    const source = this.sqlite
      .prepare(
        'SELECT id,project_number,name,timezone,currency,cost_center_code FROM project WHERE id=?',
      )
      .get(sourceProjectId) as
      | {
          id: string;
          project_number: string;
          name: string;
          timezone: string;
          currency: Currency;
          cost_center_code: string | null;
        }
      | undefined;
    if (!source) throw new ValidationError('Project not found');
    const rule = this.sqlite
      .prepare(
        `SELECT br.legal_entity_id FROM billing_rule br JOIN legal_entity le ON le.id=br.legal_entity_id
          WHERE br.project_id=? AND br.enabled=1 AND br.currency=? AND le.status='active'
          ORDER BY (br.effective_to IS NULL) DESC,br.effective_from DESC LIMIT 1`,
      )
      .get(source.id, source.currency) as { legal_entity_id: string } | undefined;
    const assignment = this.sqlite
      .prepare(
        `SELECT legal_entity_revision_id,effective_from,effective_to
           FROM effective_project_legal_entity_assignment
          WHERE project_id=? ORDER BY (effective_to IS NULL) DESC,effective_from DESC LIMIT 1`,
      )
      .get(source.id) as
      | { legal_entity_revision_id: string; effective_from: string; effective_to: string | null }
      | undefined;
    if (!rule || !assignment)
      throw new ConflictError(
        `Set up billing for project ${source.project_number} first: the invoice to the supplier uses its issuing company.`,
      );
    const project = this.createProject(principal, {
      costCenterCode: source.cost_center_code ?? source.project_number,
      clientId: account.clientId,
      name: `${source.name} (${source.project_number}) · recharged expenses`.slice(
        0,
        200,
      ),
      timezone: source.timezone,
      currency: source.currency,
      billingModel: 'tm',
      startDate: assignment.effective_from.slice(0, 10),
    });
    v3.assignCanonicalLegalEntityToProject(principal, {
      projectId: project.id,
      legalEntityRevisionId: assignment.legal_entity_revision_id,
      effectiveFrom: assignment.effective_from,
      ...(assignment.effective_to ? { effectiveTo: assignment.effective_to } : {}),
      reason: `Invoices to ${supplier.name} are issued like project ${source.project_number}`,
      idempotencyKey: `supplier-recovery:${supplier.id}:${source.id}`,
    });
    const billingRule = this.createBillingRule(principal, {
      projectId: project.id,
      legalEntityId: rule.legal_entity_id,
      streamType: 'other',
      cadenceType: 'manual',
      currency: source.currency,
      effectiveFrom: assignment.effective_from.slice(0, 10),
      templateId: 'expenses-detailed',
      recipientEmail: account.billingEmail ?? undefined,
      paymentTermsDays: 30,
    });
    this.sqlite
      .prepare(
        'INSERT INTO supplier_recovery_project(supplier_id,source_project_id,project_id,billing_rule_id,created_by,created_at) VALUES(?,?,?,?,?,?)',
      )
      .run(supplier.id, source.id, project.id, billingRule.id, principal.userId, now());
    return { projectId: project.id, billingRuleId: billingRule.id, currency: source.currency };
  }

  private findClientRate(
    principal: Principal,
    projectId: string,
    workerId: string,
    category: string,
    date: string,
    activityCode?: string | null,
  ): number | null {
    const minor = this.findClientRateMinor(
      principal,
      projectId,
      workerId,
      category,
      date,
      activityCode,
    );
    return minor === null ? null : safeInteger(minor);
  }

  private findClientRateMinor(
    principal: Principal | null,
    projectId: string,
    workerId: string,
    category: string,
    date: string,
    activityCode?: string | null,
    effectiveCategory: 'regular' | 'overtime' = category === 'overtime' ? 'overtime' : 'regular',
    execution?: FencedJobExecution,
    billingRuleId?: string,
  ): bigint | null {
    if (this.financeReadMemo && !execution && principal)
      return this.memoizedRead(
        `rate\u0000${JSON.stringify([principal.userId, principal.role, projectId, workerId, category, date, activityCode ?? null, effectiveCategory])}`,
        () => this.readClientRateMinor(principal, projectId, workerId, category, date, activityCode, effectiveCategory),
      );
    return this.readClientRateMinor(
      principal,
      projectId,
      workerId,
      category,
      date,
      activityCode,
      effectiveCategory,
      execution,
      billingRuleId,
    );
  }

  private readClientRateMinor(
    principal: Principal | null,
    projectId: string,
    workerId: string,
    category: string,
    date: string,
    activityCode?: string | null,
    effectiveCategory: 'regular' | 'overtime' = category === 'overtime' ? 'overtime' : 'regular',
    execution?: FencedJobExecution,
    billingRuleId?: string,
  ): bigint | null {
    const resolved = execution
      ? new V3Repository(this.sqlite).resolveClientLaborRateFromJob(
          execution,
          billingRuleId ?? '',
          projectId,
          workerId,
          category,
          date,
          activityCode,
        )
      : principal
        ? new V3Repository(this.sqlite).resolveClientLaborRate(
            principal,
            projectId,
            workerId,
            category,
            date,
            activityCode,
          )
        : null;
    if (!resolved) return null;
    if (clientBillingUnit(resolved.rateBasis) !== 'hourly')
      return BigInt(resolved.unitRateMinor ?? '0');
    if (effectiveCategory === 'regular') return BigInt(resolved.hourlyRateMinor);
    if (category === 'overtime') return BigInt(resolved.effectiveRateMinor);
    const rate = this.sqlite
      .prepare(
        `SELECT overtime_method,overtime_multiplier_bps,overtime_rate_minor
         FROM client_labor_rate WHERE id=?`,
      )
      .get(resolved.id) as
      | {
          overtime_method: OvertimeMethod;
          overtime_multiplier_bps: number | null;
          overtime_rate_minor: number | null;
        }
      | undefined;
    if (!rate) throw new ConflictError('Resolved client rate disappeared');
    return overtimeRate(BigInt(resolved.hourlyRateMinor), rate.overtime_method, {
      multiplierBps: rate.overtime_multiplier_bps ?? undefined,
      fixedRateMinor:
        rate.overtime_method === 'FIXED_RATE' && rate.overtime_rate_minor !== null
          ? BigInt(rate.overtime_rate_minor)
          : undefined,
      fixedAdditionMinor:
        rate.overtime_method === 'FIXED_ADDITION_PER_HOUR' && rate.overtime_rate_minor !== null
          ? BigInt(rate.overtime_rate_minor)
          : undefined,
    });
  }

  /**
   * Nights (units) of Extras items counted by quantity on one invoice: added / removed by the
   * owner (invoice-only adjustments) and nights an earlier invoice left open.
   */
  private invoiceNightsPlan(input: {
    projectId: string;
    invoiceId: string;
    currency: string;
    periodStart: string;
    periodEnd: string;
    expenseIds: readonly string[];
  }): NightsPlan {
    try {
      return planInvoiceNights(this.sqlite, {
        ...input,
        adjustments: this.invoiceOverrideScope?.value?.extras ?? [],
      });
    } catch (error) {
      if (error instanceof InvoiceNightsError) throw new ValidationError(error.message);
      throw error;
    }
  }

  /**
   * Client-side assignment extras of a labor invoice: the worked days (approved hours on the
   * project, whatever is selected) of the period, less what is left out of this invoice.
   */
  private invoiceExtraCharges(
    projectId: string,
    periodStart: string,
    periodEnd: string,
    invoiceId: string,
  ): ExtraCharge[] {
    const overrides = this.invoiceOverrideScope?.value ?? null;
    if (new AssignmentExtrasResolver(this.sqlite, projectId).none) {
      if (overrides?.extras?.some((item) => item.addUnits.length))
        throw new ValidationError('Nobody on this project has per diem or an allowance to add days to');
      return [];
    }
    const seen = new Set<string>();
    const workedDays: Array<{ workerId: string; date: string }> = [];
    // Hours marked "invoiced outside the system" were billed outside: their days carry no
    // per diem/allowance here. Ordinary non-billable hours still count as worked days; a
    // person "Not billed to the client" has no slices here, so no client per diem either.
    const invoicedOutside = new Set(
      (
        this.sqlite
          .prepare(
            `SELECT t.id FROM time_entry t WHERE t.project_id=? AND t.work_date BETWEEN ? AND ?
               AND ${EXTERNALLY_INVOICED_TIME_SQL}`,
          )
          .all(projectId, periodStart, periodEnd) as Array<{ id: string }>
      ).map((entry) => entry.id),
    );
    for (const slice of this.billingTimeSlices(projectId, periodStart, periodEnd)) {
      const row = slice.row;
      if (!['approved', 'locked'].includes(row.approval_state) || row.minutes <= 0) continue;
      if (invoicedOutside.has(row.id)) continue;
      const key = `${row.worker_id}\u0000${row.work_date}`;
      if (seen.has(key)) continue;
      seen.add(key);
      workedDays.push({ workerId: row.worker_id, date: row.work_date });
    }
    const adjustments = (overrides?.extras ?? []).filter(
      (item) => !componentLeftOut(overrides, item.workerId, extraAdjustmentComponent(item.itemKind)),
    );
    try {
      return clientExtraCharges(this.sqlite, {
        projectId,
        invoiceId,
        workedDays,
        adjustments: adjustments.map((item) => ({
          workerId: item.workerId,
          itemKey: extraAdjustmentItemKey(item),
          addUnits: item.addUnits,
          removeUnits: item.removeUnits,
        })),
      }).filter((charge) => !componentLeftOut(overrides, charge.workerId, charge.kind));
    } catch (error) {
      if (error instanceof ExtraAdjustmentError) throw new ValidationError(error.message);
      throw error;
    }
  }

  /**
   * R4 finance engine: income of approved, billable hours that are on no invoice yet, priced
   * by the invoice draft's own steps (`billingTimeSlices` with the weekly rules, the client
   * rate of each slice, `ClientLaborChargeAllocator`, "Round hours up on invoices" per worker,
   * hour type and rate), plus the client extras of days not on any live invoice. No access
   * check and no write: the caller (FinanceEngine) checks the principal. Hybrid included
   * minutes and invoice-only overrides belong to a draft and are not applied here.
   */
  financeEngineUninvoicedLabor(
    principal: Principal,
    projectId: string,
    periodStart: string,
    periodEnd: string,
    /** Time entries already on a draft / approved invoice (priced by that invoice's lines). */
    heldByDraft: ReadonlySet<string> = new Set(),
  ): {
    hours: Array<{
      sourceId: string;
      sourceVersion: number;
      workerId: string;
      workDate: string;
      hoursLabel: string;
      minutes: number;
      unit: string;
      rateMinor: bigint;
      amountMinor: bigint;
    }>;
    rounding: Array<{
      workerId: string;
      hoursLabel: string;
      rateMinor: bigint;
      minutes: number;
      amountMinor: bigint;
      lastSourceId: string;
      lastDate: string;
    }>;
    missingRate: string[];
    extras: ExtraCharge[];
  } {
    if (this.financeReadMemo)
      return this.readUninvoicedLabor(principal, projectId, periodStart, periodEnd, heldByDraft);
    this.financeReadMemo = new Map();
    try {
      return this.readUninvoicedLabor(principal, projectId, periodStart, periodEnd, heldByDraft);
    } finally {
      this.financeReadMemo = null;
    }
  }

  private readUninvoicedLabor(
    principal: Principal,
    projectId: string,
    periodStart: string,
    periodEnd: string,
    heldByDraft: ReadonlySet<string>,
  ): ReturnType<PortalRepository['financeEngineUninvoicedLabor']> {
    const project = this.sqlite
      .prepare('SELECT currency,billing_model,fixed_price_minor FROM project WHERE id=?')
      .get(projectId) as { currency: Currency; billing_model: string; fixed_price_minor: number | null } | undefined;
    if (!project) throw new ValidationError('Project not found');
    if (project.billing_model === 'internal' || (project.billing_model === 'all_in' && project.fixed_price_minor !== null))
      return { hours: [], rounding: [], missingRate: [], extras: [] };
    const invoicedOutside = new Set(
      (
        this.sqlite
          .prepare(
            `SELECT t.id FROM time_entry t WHERE t.project_id=? AND t.work_date BETWEEN ? AND ?
               AND ${EXTERNALLY_INVOICED_TIME_SQL}`,
          )
          .all(projectId, periodStart, periodEnd) as Array<{ id: string }>
      ).map((entry) => entry.id),
    );
    const allSlices = this.billingTimeSlices(projectId, periodStart, periodEnd);
    const slices = allSlices.filter(
      (slice) =>
        ['approved', 'locked'].includes(slice.row.approval_state) &&
        slice.row.billability_state === 'billable' &&
        slice.row.invoice_id === null &&
        !heldByDraft.has(slice.row.id) &&
        slice.clientBillable,
    );
    const charges = new ClientLaborChargeAllocator(this.sqlite, '');
    const hours: ReturnType<PortalRepository['financeEngineUninvoicedLabor']>['hours'] = [];
    const missingRate: string[] = [];
    // Rate and unit depend on (person, day, hour type, activity) only: one lookup per key.
    const priceByKey = new Map<string, { rate: bigint | null; unit: ReturnType<typeof clientBillingUnit> } | { failure: unknown }>();
    const missingSeen = new Set<string>();
    for (const slice of slices) {
      const row = slice.row;
      if (slice.minutes <= 0) continue;
      const priceKey = `${row.worker_id}\u0000${row.work_date}\u0000${row.category}\u0000${slice.category}\u0000${row.activity_code ?? ''}\u0000${row.activity_code === null ? 0 : 1}`;
      let price = priceByKey.get(priceKey);
      if (!price) {
        try {
          const rate = this.billingSliceClientRate(principal, projectId, slice);
          price = { rate, unit: rate === null ? 'hourly' : this.billingSliceClientUnit(projectId, slice) };
        } catch (failure) {
          price = { failure };
        }
        priceByKey.set(priceKey, price);
      }
      if ('failure' in price) throw price.failure;
      const rate = price.rate;
      if (rate === null) {
        if (!missingSeen.has(row.id)) {
          missingSeen.add(row.id);
          missingRate.push(row.id);
        }
        continue;
      }
      const unit = price.unit;
      const charge = charges.charge({
        sourceId: row.id,
        projectId,
        workerId: row.worker_id,
        workDate: row.work_date,
        minutes: slice.minutes,
        currency: project.currency,
        unit,
        rateMinor: rate,
        groupKey: `${row.worker_id}:${slice.category}`,
      });
      hours.push({
        sourceId: row.id,
        sourceVersion: row.version,
        workerId: row.worker_id,
        workDate: row.work_date,
        hoursLabel: invoiceHoursLabelKey(row.category, slice.category),
        minutes: slice.minutes,
        unit,
        rateMinor: rate,
        amountMinor: charge.amountMinor,
      });
    }
    const rounding: ReturnType<PortalRepository['financeEngineUninvoicedLabor']>['rounding'] = [];
    const roundingFrom = invoiceRoundingFrom(this.sqlite, projectId);
    if (roundingFrom && roundingFrom <= periodEnd) {
      const labels = new InvoiceLineLabels(this.sqlite, projectId);
      const groups = new Map<string, Array<(typeof hours)[number]>>();
      for (const line of hours) {
        if (line.unit !== 'hourly' || line.workDate < roundingFrom) continue;
        const key = invoiceRoundingRow(line.workerId, line.hoursLabel, labels.po(line.workerId, line.workDate), line.rateMinor.toString());
        const group = groups.get(key) ?? [];
        group.push(line);
        groups.set(key, group);
      }
      for (const group of groups.values()) {
        const minutes = group.reduce((sum, line) => sum + line.minutes, 0);
        const rounded = Math.ceil(minutes / 60) * 60;
        if (rounded === minutes) continue;
        const rate = money(project.currency, group[0]!.rateMinor);
        const target = hourlyRateForMinutes(rate, rounded).minorUnits;
        const current = group.reduce((sum, line) => sum + line.amountMinor, 0n);
        const last = group.at(-1)!;
        rounding.push({
          workerId: last.workerId,
          hoursLabel: last.hoursLabel,
          rateMinor: last.rateMinor,
          minutes: rounded - minutes,
          amountMinor: target - current,
          lastSourceId: last.sourceId,
          lastDate: last.workDate,
        });
      }
    }
    // Client extras: worked days of the period (approved hours, not invoiced outside), less
    // the units already on a live invoice (the draft's own rule, invoiceId '' = none).
    const seen = new Set<string>();
    const workedDays: Array<{ workerId: string; date: string }> = [];
    for (const slice of allSlices) {
      const row = slice.row;
      if (!['approved', 'locked'].includes(row.approval_state) || row.minutes <= 0) continue;
      if (invoicedOutside.has(row.id)) continue;
      const key = `${row.worker_id}\u0000${row.work_date}`;
      if (seen.has(key)) continue;
      seen.add(key);
      workedDays.push({ workerId: row.worker_id, date: row.work_date });
    }
    const extras = new AssignmentExtrasResolver(this.sqlite, projectId).none
      ? []
      : clientExtraCharges(this.sqlite, { projectId, invoiceId: '', workedDays });
    return { hours, rounding, missingRate, extras };
  }

  private newInvoiceLineGrouping(projectId: string, grouping: string | null, from: string, to: string) {
    const saved = this.sqlite.prepare(
      "SELECT json_extract(config_json,'$.lineLayout') layout FROM project_billing_setup_revision WHERE project_id=? ORDER BY version DESC LIMIT 1",
    ).get(projectId) as { layout: string | null } | undefined;
    if (saved?.layout === 'worker' || saved?.layout === 'detailed' || saved?.layout === 'hour_type')
      return saved.layout;
    const overtime = this.sqlite.prepare(
      `SELECT 1 FROM ${datedPolicyTable(this.sqlite)} WHERE project_id=?
        AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?)
        AND (overtime_enabled=1 OR weekly_overtime_threshold_minutes IS NOT NULL OR double_time_weekdays<>0) LIMIT 1`,
    ).get(projectId, to, from);
    if (overtime) return 'hour_type';
    return grouping === 'detail' || grouping === 'by_day' ? 'detailed' : 'worker';
  }

  /**
   * Client invoice hours always round UP to the next full hour (owner decision 2026-12-04):
   * per invoice hours row as the invoice shows it, i.e. per worker, hour type, PO and rate
   * (32:57 → 33:00). The missing minutes are added to the last line of the row and the row
   * amount becomes exactly rounded hours × rate; the snapshot keeps the minutes before
   * rounding (`roundingMinutes`). Billed hours set for this invoice are final and are not
   * rounded. Worker pay never reads invoice lines, so it stays exact. Returns the amount added.
   */
  private roundInvoiceHoursUp(
    invoiceId: string,
    currency: Currency,
    overrides: ResolvedInvoiceOverrides | null,
    roundingFrom: string,
  ): bigint {
    const lines = this.sqlite
      .prepare(
        `SELECT id,description,quantity_numerator,quantity_denominator,
                CAST(unit_price_minor AS TEXT) unit_price_minor,
                CAST(subtotal_minor AS TEXT) subtotal_minor,snapshot_json
           FROM invoice_line WHERE invoice_id=? AND source_type='time' ORDER BY rowid`,
      )
      .all(invoiceId) as Array<{
      id: string;
      description: string;
      quantity_numerator: number;
      quantity_denominator: number;
      unit_price_minor: string;
      subtotal_minor: string;
      snapshot_json: string;
    }>;
    const groups = new Map<string, Array<{ line: (typeof lines)[number]; snapshot: Record<string, unknown> }>>();
    for (const line of lines) {
      const snapshot = JSON.parse(line.snapshot_json) as Record<string, unknown>;
      if (roundingFrom !== ALL_WORK_DATES && String(snapshot.work_date ?? '') < roundingFrom) continue;
      if (snapshot.customerBillingUnit !== 'hourly' || line.quantity_denominator !== 60) continue;
      if (line.quantity_numerator <= 0) continue;
      const workerId = String(snapshot.worker_id ?? '');
      if (
        overrides?.people.some(
          (person) =>
            person.workerId === workerId &&
            person.billedMinutes !== null &&
            !isExtraComponentOverride(person),
        )
      )
        continue;
      const key = invoiceRoundingRow(
        workerId, String(snapshot.hoursLabel),
        typeof snapshot.customerPurchaseOrder === 'string' ? snapshot.customerPurchaseOrder : null,
        line.unit_price_minor,
      );
      const group = groups.get(key) ?? [];
      group.push({ line, snapshot });
      groups.set(key, group);
    }
    let added = 0n;
    const update = this.sqlite.prepare(
      'UPDATE invoice_line SET quantity_numerator=?,subtotal_minor=?,snapshot_json=? WHERE id=?',
    );
    for (const group of groups.values()) {
      const minutes = group.reduce((sum, item) => sum + item.line.quantity_numerator, 0);
      const rounded = Math.ceil(minutes / 60) * 60;
      if (rounded === minutes) continue;
      const rate = money(currency, BigInt(group[0]!.line.unit_price_minor));
      const target = hourlyRateForMinutes(rate, rounded).minorUnits;
      const current = group.reduce((sum, item) => sum + BigInt(item.line.subtotal_minor), 0n);
      const last = group.at(-1)!;
      const extra = rounded - minutes;
      const subtotal = BigInt(last.line.subtotal_minor) + target - current;
      update.run(
        last.line.quantity_numerator + extra,
        safeInteger(subtotal),
        JSON.stringify({
          ...last.snapshot,
          roundingMinutes: extra,
          roundedFromMinutes: last.line.quantity_numerator,
          invoiceHoursRounding: 'up_per_invoice_row',
        }),
        last.line.id,
      );
      added += target - current;
    }
    return added;
  }

  /**
   * Tax of a draft computed on its hours lines only, written onto those lines (largest
   * remainder, exact minor units) so the lines and the per-source allocation add up to it.
   * Without a tax profile nothing is written and the tax is zero.
   */
  private allocateInvoiceHoursTax(
    invoiceId: string,
    currency: Currency,
    components: readonly { basisPoints: number; compound: boolean }[],
  ): Money {
    if (!components.length) return money(currency, 0n);
    const lines = (
      this.sqlite
        .prepare(
          `SELECT id,source_type,source_id,CAST(subtotal_minor AS TEXT) subtotal_minor
             FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
        )
        .all(invoiceId) as Array<{
        id: string;
        source_type: string;
        source_id: string;
        subtotal_minor: string;
      }>
    );
    const { tax, allocations } = invoiceHoursTax(currency, components, lines);
    const update = this.sqlite.prepare('UPDATE invoice_line SET tax_minor=? WHERE id=?');
    for (const item of allocations) update.run(safeInteger(item.share), item.id);
    return tax;
  }

  private insertInvoiceLine(
    invoiceId: string,
    description: string,
    quantityNumerator: number,
    quantityDenominator: number,
    unitPriceMinor: number,
    subtotalMinor: bigint,
    sourceType: string,
    sourceId: string,
    snapshot: unknown,
  ): void {
    this.sqlite
      .prepare(
        'INSERT INTO invoice_line(id,invoice_id,description,quantity_numerator,quantity_denominator,unit_price_minor,subtotal_minor,source_type,source_id,snapshot_json) VALUES(?,?,?,?,?,?,?,?,?,?)',
      )
      .run(
        newId(),
        invoiceId,
        description,
        quantityNumerator,
        quantityDenominator,
        unitPriceMinor,
        safeInteger(subtotalMinor),
        sourceType,
        sourceId,
        JSON.stringify(snapshot),
      );
  }

  /**
   * Materialize the commercial allocation cut while the invoice is a mutable
   * draft. Issuance locks these rows, so later operational changes cannot
   * rewrite which source value was included, partially allocated, or covered
   * by an all-in/hybrid fixed amount.
   */
  private rebuildInvoiceCommercialManifest(
    invoiceId: string,
    billingModel: string,
    createdAt: string,
  ): void {
    this.sqlite
      .prepare('DELETE FROM invoice_commercial_source_manifest WHERE invoice_id=?')
      .run(invoiceId);
    const sourceRows = this.sqlite
      .prepare(
        `SELECT source_type,source_id,source_version
         FROM invoice_source WHERE invoice_id=? ORDER BY source_type,source_id`,
      )
      .all(invoiceId) as Array<{
      source_type: string;
      source_id: string;
      source_version: number;
    }>;
    const lines = this.sqlite
      .prepare(
        `SELECT source_type,source_id,subtotal_minor,snapshot_json
         FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
      )
      .all(invoiceId) as Array<{
      source_type: string;
      source_id: string;
      subtotal_minor: number;
      snapshot_json: string;
    }>;
    const bySource = new Map<
      string,
      { original: bigint; allocated: bigint; snapshots: string[] }
    >();
    for (const line of lines) {
      const key = `${line.source_type}\u0000${line.source_id}`;
      let snapshot: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(line.snapshot_json) as unknown;
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
          snapshot = parsed as Record<string, unknown>;
      } catch {
        // The immutable hash below still includes the exact stored snapshot.
      }
      const original =
        typeof snapshot.originalSubtotalMinor === 'string' &&
        /^-?\d+$/u.test(snapshot.originalSubtotalMinor)
          ? BigInt(snapshot.originalSubtotalMinor)
          : BigInt(line.subtotal_minor);
      const current = bySource.get(key) ?? { original: 0n, allocated: 0n, snapshots: [] };
      current.original += original;
      current.allocated += BigInt(line.subtotal_minor);
      current.snapshots.push(line.snapshot_json);
      bySource.set(key, current);
    }
    // A capped source can remain only in the immutable commercial manifest
    // after its first invoice consumed a partial amount.  The global
    // invoice_source reservation intentionally cannot be duplicated, so the
    // next invoice must still emit a manifest row from its invoice line.
    // Include the union of source reservations and line provenance here;
    // otherwise a partial remainder would disappear from the audit cut.
    const sourceByKey = new Map<
      string,
      { source_type: string; source_id: string; source_version: number }
    >();
    for (const source of sourceRows)
      sourceByKey.set(`${source.source_type}\u0000${source.source_id}`, source);
    for (const line of lines) {
      if (
        !['time', 'expense', 'milestone', 'adjustment', SUPPLIER_RECOVERY_SOURCE].includes(
          line.source_type,
        )
      )
        continue;
      const key = `${line.source_type}\u0000${line.source_id}`;
      if (sourceByKey.has(key)) continue;
      let sourceVersion = 1;
      try {
        const snapshot = JSON.parse(line.snapshot_json) as unknown;
        if (
          typeof snapshot === 'object' &&
          snapshot !== null &&
          !Array.isArray(snapshot) &&
          Number.isSafeInteger((snapshot as Record<string, unknown>).sourceVersion)
        )
          sourceVersion = Number((snapshot as Record<string, unknown>).sourceVersion);
      } catch {
        // The exact bytes remain in the source hash; the current source
        // version is checked again by the issue-time recheck.
      }
      sourceByKey.set(key, {
        source_type: line.source_type,
        source_id: line.source_id,
        source_version: sourceVersion,
      });
    }
    const insert = this.sqlite.prepare(
      `INSERT INTO invoice_commercial_source_manifest(
         manifest_id,invoice_id,source_type,source_id,source_version,disposition,
         original_minor,allocated_minor,remaining_minor,reason_code,source_hash,created_at
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    for (const source of sourceByKey.values()) {
      const allocation = bySource.get(`${source.source_type}\u0000${source.source_id}`);
      const signedOriginal = allocation?.original ?? null;
      const signedAllocated = allocation?.allocated ?? null;
      const original =
        source.source_type === 'adjustment' && signedOriginal !== null
          ? signedOriginal < 0n
            ? -signedOriginal
            : signedOriginal
          : signedOriginal;
      const allocated =
        source.source_type === 'adjustment' && signedAllocated !== null
          ? signedAllocated < 0n
            ? -signedAllocated
            : signedAllocated
          : signedAllocated;
      const remaining = original === null || allocated === null ? null : original - allocated;
      const disposition =
        remaining === null || remaining === 0n
          ? 'included'
          : allocated === 0n
            ? 'blocked'
            : 'partially_included';
      const reasonCode =
        billingModel === 'capped_tm' && remaining !== null && remaining > 0n
          ? allocated === 0n
            ? 'capped_tm_blocked_by_cap'
            : 'capped_tm_partial_allocation'
          : billingModel === 'all_in'
            ? allocation
              ? 'all_in_hourly_source_included'
              : 'all_in_source_covered_by_fixed_price'
            : billingModel === 'hybrid' && !allocation
              ? 'hybrid_source_covered_by_fixed_price'
              : `${billingModel}_source_included`;
      const sourceHash = createHash('sha256')
        .update(
          JSON.stringify({
            sourceType: source.source_type,
            sourceId: source.source_id,
            sourceVersion: source.source_version,
            snapshots: allocation?.snapshots ?? [],
          }),
        )
        .digest('hex');
      insert.run(
        newId(),
        invoiceId,
        source.source_type,
        source.source_id,
        source.source_version,
        disposition,
        original === null ? null : safeInteger(original),
        allocated === null ? null : safeInteger(allocated),
        remaining === null ? null : safeInteger(remaining),
        reasonCode,
        sourceHash,
        createdAt,
      );
    }
    // Repeat charges are invoice-only commercial adjustments. Their manifest binds the
    // original document reference without reserving the operational source a second time.
    for (const line of lines.filter((candidate) => candidate.source_type.startsWith('repeat_'))) {
      const hash = createHash('sha256').update(JSON.stringify({sourceType:'adjustment', sourceId:line.source_id,
        sourceVersion:1, snapshots:[line.snapshot_json]})).digest('hex');
      insert.run(newId(),invoiceId,'adjustment',line.source_id,1,'included',line.subtotal_minor,line.subtotal_minor,0,
        'confirmed_repeat_charge',hash,createdAt);
    }
    for (const line of lines.filter((candidate) => candidate.source_type === 'fixed_price')) {
      const allocation = bySource.get(`${line.source_type}\u0000${line.source_id}`);
      if (!allocation) continue;
      insert.run(
        newId(),
        invoiceId,
        'fixed_price',
        line.source_id,
        1,
        'included',
        safeInteger(allocation.original),
        safeInteger(allocation.allocated),
        safeInteger(allocation.original - allocation.allocated),
        billingModel === 'all_in' ? 'all_in_fixed_price' : 'hybrid_fixed_price',
        createHash('sha256').update(allocation.snapshots.join('\n')).digest('hex'),
        createdAt,
      );
    }
    for (const line of lines.filter(
      (candidate) => candidate.source_type === 'billing_adjustment',
    )) {
      const allocation = bySource.get(`${line.source_type}\u0000${line.source_id}`);
      if (!allocation) continue;
      insert.run(
        newId(),
        invoiceId,
        'minimum_top_up',
        line.source_id,
        1,
        'included',
        safeInteger(allocation.original),
        safeInteger(allocation.allocated),
        safeInteger(allocation.original - allocation.allocated),
        extraKindOf(allocation.snapshots[0]) === 'per_diem'
          ? 'assignment_per_diem'
          : extraKindOf(allocation.snapshots[0]) === 'allowance'
            ? 'assignment_allowance'
            : 'contractual_daily_minimum_top_up',
        createHash('sha256').update(allocation.snapshots.join('\n')).digest('hex'),
        createdAt,
      );
    }
    // Materialize the canonical source authority while the invoice is still
    // a mutable draft. The manifest hash covers the source identity, version
    // and exact line snapshots; the signed net allocation comes from the
    // invoice lines (commercial-manifest adjustment values are deliberately
    // absolute). Issuance only adds the lock timestamp, preserving these
    // bytes as historical truth.
    this.sqlite
      .prepare(
        `UPDATE invoice_source AS source
            SET source_hash=(
                  SELECT manifest.source_hash
                    FROM invoice_commercial_source_manifest manifest
                   WHERE manifest.invoice_id=source.invoice_id
                     AND manifest.source_type=source.source_type
                     AND manifest.source_id=source.source_id
                ),
                allocated_net_minor=(
                  SELECT CAST(SUM(line.subtotal_minor) AS INTEGER)
                    FROM invoice_line line
                   WHERE line.invoice_id=source.invoice_id
                     AND line.source_type=CASE source.source_type
                       WHEN 'minimum_top_up' THEN 'billing_adjustment' ELSE source.source_type END
                     AND line.source_id=source.source_id
                ),
                allocated_tax_minor=(
                  SELECT CAST(SUM(COALESCE(line.tax_amount_minor,line.tax_minor,0)) AS INTEGER)
                    FROM invoice_line line
                   WHERE line.invoice_id=source.invoice_id
                     AND line.source_type=CASE source.source_type
                       WHEN 'minimum_top_up' THEN 'billing_adjustment' ELSE source.source_type END
                     AND line.source_id=source.source_id
                ),
                allocated_gross_minor=(
                  SELECT CAST(SUM(COALESCE(line.gross_amount_minor,
                           line.subtotal_minor+COALESCE(line.tax_amount_minor,line.tax_minor,0))) AS INTEGER)
                    FROM invoice_line line
                   WHERE line.invoice_id=source.invoice_id
                     AND line.source_type=CASE source.source_type
                       WHEN 'minimum_top_up' THEN 'billing_adjustment' ELSE source.source_type END
                     AND line.source_id=source.source_id
                ),
                created_at=COALESCE(source.created_at,?)
          WHERE source.invoice_id=? AND source.locked_at IS NULL
            AND EXISTS(
              SELECT 1 FROM invoice_commercial_source_manifest manifest
               WHERE manifest.invoice_id=source.invoice_id
                 AND manifest.source_type=source.source_type
                 AND manifest.source_id=source.source_id
            )`,
      )
      .run(createdAt, invoiceId);
  }

  /**
   * A capped source may span more than one invoice after an authorised cap
   * increase.  Immutable manifests are the allocation ledger: remove only
   * amounts allocated by non-void historical invoices, line by line, before
   * applying the current cap.  This prevents both duplicate billing and the
   * old permanent-reservation failure for a legitimate remainder.
   */
  private applyPriorCappedSourceAllocations(invoiceId: string, projectId: string): bigint {
    const lines = this.sqlite
      .prepare(
        `SELECT id,source_type,source_id,subtotal_minor,snapshot_json
           FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
      )
      .all(invoiceId) as Array<{
      id: string;
      source_type: string;
      source_id: string;
      subtotal_minor: number;
      snapshot_json: string;
    }>;
    const priorBySource = new Map<string, bigint>();
    let subtotal = 0n;
    for (const line of lines) {
      const key = `${line.source_type}\u0000${line.source_id}`;
      let prior = priorBySource.get(key);
      if (prior === undefined) {
        const rows = this.sqlite
          .prepare(
            `SELECT CAST(m.allocated_minor AS TEXT) allocated_minor
               FROM invoice_commercial_source_manifest m
               JOIN invoice historical ON historical.id=m.invoice_id
              WHERE historical.project_id=? AND historical.id<>?
                AND historical.state IN ('issued','sent','partially_paid','paid','overdue')
                AND m.source_type=? AND m.source_id=? AND m.allocated_minor IS NOT NULL`,
          )
          .all(projectId, invoiceId, line.source_type, line.source_id) as Array<{
          allocated_minor: string;
        }>;
        prior = rows.reduce((sum, row) => sum + BigInt(row.allocated_minor), 0n);
      }
      const original = BigInt(line.subtotal_minor);
      const consumed = prior > 0n ? (prior < original ? prior : original) : 0n;
      const remaining = original - consumed;
      priorBySource.set(key, prior - consumed);
      let snapshot: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(line.snapshot_json) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
          snapshot = parsed as Record<string, unknown>;
      } catch {
        // Preserve a truthful new snapshot even if a mutable draft contained
        // malformed legacy JSON; issued snapshots remain protected elsewhere.
      }
      snapshot.sourceOriginalSubtotalMinor = original.toString();
      snapshot.priorAllocatedSubtotalMinor = consumed.toString();
      this.sqlite
        .prepare(
          'UPDATE invoice_line SET subtotal_minor=?,unit_price_minor=?,snapshot_json=? WHERE id=?',
        )
        .run(safeInteger(remaining), safeInteger(remaining), JSON.stringify(snapshot), line.id);
      subtotal += remaining;
    }
    return subtotal;
  }

  private insertInvoiceSource(
    invoiceId: string,
    sourceType: string,
    sourceId: string,
    sourceVersion: number,
    allowPriorCappedAllocation = false,
  ): void {
    const identity = this.deploymentIdentity();
    const existing = this.sqlite
      .prepare(
        'SELECT invoice_id,source_version FROM invoice_source WHERE source_type=? AND source_id=?',
      )
      .get(sourceType, sourceId) as { invoice_id: string; source_version: number } | undefined;
    if (existing) {
      if (existing.invoice_id !== invoiceId) {
        const reusable = allowPriorCappedAllocation
          ? this.sqlite
              .prepare(
                `SELECT 1
                   FROM invoice historical
                   JOIN invoice_commercial_source_manifest manifest
                     ON manifest.invoice_id=historical.id
                  WHERE historical.id=?
                    AND historical.state IN ('issued','sent','partially_paid','paid','overdue','void')
                    AND manifest.source_type=? AND manifest.source_id=?
                    AND manifest.disposition IN ('partially_included','blocked')`,
              )
              .get(existing.invoice_id, sourceType, sourceId)
          : undefined;
        if (!reusable)
          throw new ConflictError(
            `Source ${sourceType}:${sourceId} is already reserved for billing`,
          );
        return;
      }
      if (existing.source_version !== sourceVersion)
        throw new ConflictError(`Source ${sourceType}:${sourceId} snapshot version changed`);
      // Retrying the same source reservation for the same invoice is safe and
      // idempotent. The source row is immutable once it is attached to an
      // issued invoice, so never rewrite it in place.
      return;
    }
    // Native links use the same framed, byte-preserving identity convention as
    // the 0020 legacy backfill. Including the immutable deployment anchor and
    // the native provenance prefix keeps the relationship deterministic while
    // remaining collision-free for separators, Unicode and control bytes.
    const frame = (value: string): string =>
      Buffer.from(value, 'utf8').toString('hex').toUpperCase();
    const sourceLinkId = [
      'native-source-v1',
      frame(identity.tenantId),
      frame(identity.deploymentId),
      frame(invoiceId),
      frame(sourceType),
      frame(sourceId),
    ].join(':');
    this.sqlite
      .prepare(
        'INSERT INTO invoice_source(source_link_id,invoice_id,source_type,source_id,source_version) VALUES(?,?,?,?,?)',
      )
      .run(sourceLinkId, invoiceId, sourceType, sourceId, sourceVersion);
  }

  private assertInvoiceBillingRuleFresh(
    invoice: {
      id: string;
      billing_rule_id: string | null;
      snapshot_json: string | null;
      stream_type: string;
      period_start: string | null;
      period_end: string | null;
    },
    principal: Principal,
  ): void {
    const frozenReasons = invoicePresentationObject(invoice.snapshot_json).repeatCharges as RepeatCharge[] | undefined;
    if (frozenReasons?.length) {
      const projectId = this.sqlite.prepare('SELECT project_id FROM invoice WHERE id=?').get(invoice.id)?.project_id;
      resolveRepeatCharges(this.sqlite, String(projectId), frozenReasons);
    }
    // Signed adjustments use the original invoice as their authority and do
    // not rerate labor or expenses through a billing rule.
    if (invoice.stream_type === 'adjustment') return;
    // An invoice to a supplier is built from recharged expenses, not rated by a billing rule.
    if (invoice.stream_type === SUPPLIER_RECOVERY_STREAM) return;
    const stale = () => new ReadinessError([{ code: 'stale_billing_configuration' }]);
    if (
      !invoice.billing_rule_id ||
      !invoice.snapshot_json ||
      !invoice.period_start ||
      !invoice.period_end
    )
      throw stale();
    let configuration: Record<string, unknown>;
    try {
      configuration = JSON.parse(invoice.snapshot_json) as Record<string, unknown>;
    } catch {
      throw stale();
    }
    if (
      !configuration ||
      !Number.isSafeInteger(configuration.billingRuleVersion) ||
      Number(configuration.billingRuleVersion) < 1 ||
      typeof configuration.includeExpenses !== 'boolean' ||
      typeof configuration.billingCalculationFingerprint !== 'string' ||
      !/^[0-9a-f]{64}$/u.test(configuration.billingCalculationFingerprint) ||
      !Array.isArray(configuration.calculationSelections)
    )
      throw stale();
    const current = this.sqlite
      .prepare(
        'SELECT version,include_expenses,enabled,effective_from,effective_to FROM billing_rule WHERE id=?',
      )
      .get(invoice.billing_rule_id) as
      | {
          version: number;
          include_expenses: number;
          enabled: number;
          effective_from: string;
          effective_to: string | null;
        }
      | undefined;
    if (
      !current ||
      current.enabled !== 1 ||
      current.version < Number(configuration.billingRuleVersion) ||
      (current.include_expenses === 1) !== configuration.includeExpenses ||
      // Manual service dates may extend beyond the rule's original window. A change to
      // effective_from is part of the calculation fingerprint. A later cutoff matters
      // only when it shortens the original window and touches this invoice.
      (current.effective_to !== null && invoice.period_end > current.effective_to &&
        (configuration.billingRuleEffectiveTo === undefined
          ? current.version !== Number(configuration.billingRuleVersion)
          : configuration.billingRuleEffectiveTo === null ||
            (typeof configuration.billingRuleEffectiveTo === 'string' &&
              current.effective_to < configuration.billingRuleEffectiveTo)))
    )
      throw stale();
    try {
      const selection = this.billingCalculationProvenance(
        invoice.id,
        invoice.billing_rule_id,
        invoice.period_start,
        invoice.period_end,
        principal,
        undefined,
        readInvoiceCompositionSelection(this.sqlite, invoice.id),
      );
      if (selection.fingerprint !== configuration.billingCalculationFingerprint) throw stale();
    } catch {
      throw stale();
    }
  }

  approveInvoiceDraft(principal: Principal, invoiceId: string) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    this.transaction(() => {
      const invoice = this.sqlite
        .prepare(
          "SELECT id,billing_rule_id,snapshot_json,stream_type,period_start,period_end,invoice_number,issued_at FROM invoice WHERE id=? AND state='draft'",
        )
        .get(invoiceId) as
        | {
            id: string;
            billing_rule_id: string | null;
            snapshot_json: string | null;
            stream_type: string;
            period_start: string | null;
            period_end: string | null;
            invoice_number: string | null;
            issued_at: string | null;
          }
        | undefined;
      if (!invoice) throw new ConflictError('Draft invoice required');
      if (invoice.invoice_number !== null || invoice.issued_at !== null)
        throw new ConflictError('Invoice has historical issue markers');
      this.assertInvoiceBillingRuleFresh(invoice, principal);
      const timestamp = now();
      const result = this.sqlite
        .prepare(
          "UPDATE invoice SET state='approved',updated_at=?,version=version+1 WHERE id=? AND state='draft' AND invoice_number IS NULL AND issued_at IS NULL",
        )
        .run(timestamp, invoiceId);
      if (result.changes !== 1) throw new ConflictError('Draft invoice required');
      this.audit(principal, 'invoice.approve', 'invoice', invoiceId, {});
    });
  }

  /**
   * Customer sign-off is a project commercial policy gate at invoice issue.
   * Draft creation and approval remain previews; the first issuance mutation
   * is the point at which the exact current customer report binding is
   * required.  This reads the canonical report/conformity rows directly so no
   * finance calculation or UI projection can bypass the gate.
   */
  private assertInvoiceCustomerConformity(invoice: InvoiceRow): void {
    const policy = this.sqlite
      .prepare(
        `SELECT customer_signoff_required
         FROM ${datedPolicyTable(this.sqlite)}
         WHERE project_id=? AND effective_from<=?
           AND (effective_to IS NULL OR effective_to>=?)
         ORDER BY effective_from DESC,version DESC,id DESC LIMIT 1`,
      )
      .get(invoice.project_id, invoice.period_end, invoice.period_end) as
      | { customer_signoff_required: number }
      | undefined;
    if (!policy || policy.customer_signoff_required !== 1) return;

    const report = this.sqlite
      .prepare(
        `SELECT id
         FROM period_report
         WHERE project_id=? AND audience='customer'
           AND state IN ('approved','final')
           AND period_start=? AND period_end=?
         ORDER BY updated_at DESC,id DESC
         LIMIT 1`,
      )
      .get(invoice.project_id, invoice.period_start, invoice.period_end) as
      | { id: string }
      | undefined;
    const reportId = report?.id;
    const currentBinding = report
      ? (this.sqlite
          .prepare(
            `SELECT report.project_id,report.pdf_storage_key,report.pdf_sha256,
                    report.pdf_byte_length,conformity.snapshot_json,
                    COALESCE(conformity.signature_document_id,attachment.signature_document_id)
                      signature_document_id,
                    signature_document.project_id signature_project_id,
                    signature_document.state signature_state,
                    signature_document.scan_status signature_scan_status,
                    signature_document.artifact_type signature_artifact_type,
                    signature_document.sensitivity signature_sensitivity,
                    signature_document.media_type signature_media_type,
                    signature_document.storage_key signature_storage_key,
                    signature_document.sha256 signature_sha256,
                    signature_document.byte_length signature_byte_length
             FROM period_report report
             JOIN customer_conformity conformity
               ON conformity.period_report_id=report.id
              AND conformity.snapshot_version=report.snapshot_version
              AND conformity.snapshot_sha256=report.snapshot_sha256
              AND conformity.snapshot_json=report.snapshot_json
              AND conformity.report_pdf_storage_key=report.pdf_storage_key
              AND conformity.report_pdf_sha256=report.pdf_sha256
              AND conformity.report_pdf_byte_length=report.pdf_byte_length
             LEFT JOIN customer_conformity_evidence_attachment attachment
               ON attachment.conformity_id=conformity.id
             JOIN document signature_document
               ON signature_document.id=COALESCE(
                 conformity.signature_document_id,attachment.signature_document_id
               )
             WHERE report.id=?
               AND report.snapshot_version>=1
               AND report.snapshot_sha256 IS NOT NULL
               AND report.pdf_storage_key IS NOT NULL
               AND report.pdf_sha256 IS NOT NULL
               AND report.pdf_byte_length IS NOT NULL
               AND NOT EXISTS(
                 SELECT 1 FROM customer_conformity_invalidation invalidation
                 WHERE invalidation.conformity_id=conformity.id
               )
             LIMIT 1`,
          )
          .get(report.id) as
          | {
              project_id: string;
              pdf_storage_key: string;
              pdf_sha256: string;
              pdf_byte_length: number;
              snapshot_json: string;
              signature_document_id: string;
              signature_project_id: string | null;
              signature_state: string;
              signature_scan_status: string | null;
              signature_artifact_type: string | null;
              signature_sensitivity: string | null;
              signature_media_type: string;
              signature_storage_key: string;
              signature_sha256: string;
              signature_byte_length: number;
            }
          | undefined)
      : undefined;
    if (currentBinding) {
      try {
        verifyPrivatePdfArtifact({
          storageKey: currentBinding.pdf_storage_key,
          sha256: currentBinding.pdf_sha256,
          byteLength: currentBinding.pdf_byte_length,
          requiredPrefix: `reports/${reportId}/`,
        });
        if (
          !currentBinding.signature_document_id ||
          currentBinding.signature_project_id !== currentBinding.project_id ||
          currentBinding.signature_state !== 'committed' ||
          (currentBinding.signature_scan_status !== 'clean' &&
            currentBinding.signature_scan_status !== 'not_scanned') ||
          currentBinding.signature_artifact_type !== 'customer_signoff_evidence' ||
          !['customer_private', 'sensitive'].includes(currentBinding.signature_sensitivity ?? '') ||
          currentBinding.signature_media_type !== 'application/pdf' ||
          !/^[a-f0-9]{64}$/u.test(currentBinding.signature_sha256) ||
          !Number.isSafeInteger(currentBinding.signature_byte_length) ||
          currentBinding.signature_byte_length <= 0
        )
          throw new Error('Signed customer evidence is unavailable');
        verifyPrivatePdfArtifact({
          storageKey: currentBinding.signature_storage_key,
          sha256: currentBinding.signature_sha256,
          byteLength: currentBinding.signature_byte_length,
          requiredPrefix: 'uploads/',
        });
        const registeredDocument = this.sqlite
          .prepare(
            `SELECT project_id,state,scan_status,artifact_type,media_type,sha256,byte_length
               FROM document WHERE storage_key=? ORDER BY created_at DESC LIMIT 1`,
          )
          .get(currentBinding.pdf_storage_key) as
          | {
              project_id: string | null;
              state: string;
              scan_status: string | null;
              artifact_type: string | null;
              media_type: string;
              sha256: string;
              byte_length: number;
            }
          | undefined;
        if (
          !registeredDocument ||
          (registeredDocument.project_id === currentBinding.project_id &&
            registeredDocument.state === 'committed' &&
            (registeredDocument.scan_status === 'clean' ||
              registeredDocument.scan_status === 'not_scanned') &&
            registeredDocument.artifact_type === 'report' &&
            registeredDocument.media_type === 'application/pdf' &&
            registeredDocument.sha256 === currentBinding.pdf_sha256 &&
            registeredDocument.byte_length === currentBinding.pdf_byte_length)
        ) {
          const canonical = canonicalCustomerPeriodSnapshot(currentBinding.snapshot_json);
          const snapshotRows = canonical.value.timeSummary;
          if (!Array.isArray(snapshotRows)) throw new Error('Signed time summary is missing');
          const covered = new Set(
            snapshotRows.map((entry) => {
              if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
                throw new Error('Signed time source binding is malformed');
              const row = entry as Record<string, unknown>;
              if (typeof row.id !== 'string' || !Number.isSafeInteger(row.version))
                throw new Error('Signed time source binding is missing');
              return `${row.id}:${String(row.version)}`;
            }),
          );
          const invoiceTimeSources = this.sqlite
            .prepare(
              `SELECT source_id,source_version
                 FROM invoice_source
                WHERE invoice_id=? AND source_type='time'
                ORDER BY source_id`,
            )
            .all(invoice.id) as Array<{ source_id: string; source_version: number }>;
          if (
            invoiceTimeSources.every((source) =>
              covered.has(`${source.source_id}:${String(source.source_version)}`),
            )
          )
            return;
        }
      } catch {
        // Fall through to the same explicit billing readiness blocker.
      }
    }

    throw new ReadinessError([
      {
        code: 'customer_signoff_required',
        ...(reportId ? { sourceId: reportId } : {}),
        deepLink: reportId
          ? `/app/reports/period/${reportId}`
          : `/app/reports?view=signoff&projectId=${encodeURIComponent(invoice.project_id)}&periodStart=${encodeURIComponent(invoice.period_start)}&periodEnd=${encodeURIComponent(invoice.period_end)}`,
      },
    ]);
  }

  /**
   * One-step issue from the invoice page: approve a reviewed draft and issue it in a single
   * transaction, but only when the invoice still carries the total the user confirmed.
   * Approval and issuance keep their own checks; a failure leaves the draft unchanged.
   */
  issueReviewedInvoice(
    principal: Principal,
    invoiceId: string,
    expectedTotalMinor: string,
    reportLocale: ReportLocale = 'en',
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    // Credit notes carry a negative total; the exact-total guard below still applies.
    if (!/^-?\d{1,18}$/u.test(expectedTotalMinor))
      throw new ValidationError('Confirmed invoice total is required');
    return this.transaction(() => {
      const current = this.sqlite
        .prepare('SELECT state,CAST(total_minor AS TEXT) total FROM invoice WHERE id=?')
        .get(invoiceId) as { state: string; total: string } | undefined;
      if (!current) throw new ValidationError('Invoice not found');
      if (['draft', 'approved'].includes(current.state) && current.total !== expectedTotalMinor)
        throw new ConflictError('Invoice total changed before issue');
      if (current.state === 'draft') this.approveInvoiceDraft(principal, invoiceId);
      return this.issueInvoice(principal, invoiceId, reportLocale);
    });
  }

  /**
   * Would issuing this unissued invoice succeed right now? Runs the real approve + issue
   * path inside a savepoint that is always rolled back (no number is consumed), so the
   * invoice page can show every blocker with its fix before the user presses Issue.
   */
  invoiceIssueDryRun(
    principal: Principal,
    invoiceId: string,
  ): { ok: true } | { ok: false; reasons: readonly ReadinessReason[]; message: string } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    return this.issueDryRunCore(principal, invoiceId);
  }

  private issueDryRunCore(
    principal: Principal,
    invoiceId: string,
  ): { ok: true } | { ok: false; reasons: readonly ReadinessReason[]; message: string } {
    this.sqlite.exec('SAVEPOINT invoice_issue_dry_run');
    try {
      const state = this.sqlite.prepare('SELECT state FROM invoice WHERE id=?').get(invoiceId)
        ?.state;
      if (state === 'draft') this.approveInvoiceDraft(principal, invoiceId);
      this.issueInvoice(principal, invoiceId);
      return { ok: true };
    } catch (error) {
      if (
        error instanceof ReadinessError &&
        error.reasons.some((reason) => reason.code === 'stale_billing_configuration')
      ) {
        // Round 2: say WHY the draft is stale and what a refresh would still need, by
        // rebuilding it inside this (rolled back) savepoint. The stale code stays first:
        // the page offers "Refresh draft" for it.
        const refreshReasons = this.staleDraftRefreshReasons(principal, invoiceId);
        return {
          ok: false,
          reasons: [{ code: 'stale_billing_configuration' }, ...refreshReasons],
          message: error.message,
        };
      }
      if (error instanceof ReadinessError)
        return { ok: false, reasons: error.reasons, message: error.message };
      if (error instanceof AccessDeniedError) throw error;
      return {
        ok: false,
        reasons: [{ code: 'issue_blocked' }],
        message: error instanceof Error ? error.message : 'Invoice cannot be issued',
      };
    } finally {
      this.sqlite.exec('ROLLBACK TO invoice_issue_dry_run');
      this.sqlite.exec('RELEASE invoice_issue_dry_run');
    }
  }

  /** What a rebuilt draft would still be blocked by (always rolled back). */
  private staleDraftRefreshReasons(principal: Principal, invoiceId: string): ReadinessReason[] {
    this.sqlite.exec('SAVEPOINT invoice_stale_refresh_probe');
    try {
      const version = Number(
        this.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(invoiceId)?.version ?? 0,
      );
      const rebuilt = this.refreshInvoiceDraft(principal, invoiceId, version);
      try {
        this.approveInvoiceDraft(principal, rebuilt.id);
        this.issueInvoice(principal, rebuilt.id);
        return [];
      } catch (error) {
        if (error instanceof ReadinessError)
          return error.reasons.filter((reason) => reason.code !== 'stale_billing_configuration');
        return [];
      }
    } catch (error) {
      if (error instanceof ReadinessError)
        return error.reasons.filter((reason) => reason.code !== 'stale_billing_configuration');
      return [];
    } finally {
      this.sqlite.exec('ROLLBACK TO invoice_stale_refresh_probe');
      this.sqlite.exec('RELEASE invoice_stale_refresh_probe');
    }
  }

  issueInvoice(principal: Principal, invoiceId: string, reportLocale: ReportLocale = 'en') {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    return this.transaction(() => {
      // Read monetary columns as text.  Node's sqlite INTEGER reader returns
      // JavaScript numbers by default and therefore rejects/rounds values
      // outside Number.MAX_SAFE_INTEGER before the domain can turn them into
      // bigint.  Issuance is an exact-money boundary, so keep the SQLite
      // integer representation textual until the snapshot is serialized.
      const invoice = this.sqlite
        .prepare(
          `SELECT id,project_id,invoice_number,stream_type,state,currency,
                  CAST(subtotal_minor AS TEXT) subtotal_minor,
                  CAST(tax_minor AS TEXT) tax_minor,
                  CAST(total_minor AS TEXT) total_minor,
                  issued_at,snapshot_json,billing_rule_id,period_start,period_end
             FROM invoice WHERE id=?`,
        )
        .get(invoiceId) as InvoiceRow | undefined;
      if (!invoice) throw new ValidationError('Invoice not found');
      if (
        ['issued', 'sent', 'partially_paid', 'paid', 'overdue', 'void', 'credited'].includes(
          invoice.state,
        ) &&
        invoice.invoice_number
      )
        return { invoiceNumber: invoice.invoice_number, issued: false };
      if (
        ['draft', 'approved'].includes(invoice.state) &&
        (invoice.invoice_number !== null || invoice.issued_at !== null)
      )
        throw new ConflictError('Invoice has historical issue markers');
      if (invoice.state !== 'approved') throw new ConflictError('Approved invoice draft required');
      this.assertInvoiceBillingRuleFresh(invoice, principal);
      this.assertInvoiceCustomerConformity(invoice);
      this.recheckInvoiceSources(invoice);
      const context = this.sqlite
        .prepare(
          `SELECT br.legal_entity_id,br.template_id,br.recipient_email,br.payment_terms_days billing_payment_terms_days,
                  br.po_number_override,br.grouping_mode,br.cadence_type,br.anchor_date,br.billing_contact_id,
                  le.code,le.legal_name,le.billing_address,le.company_identifiers,
                  le.status legal_entity_status,le.currency legal_entity_currency,
                  c.id client_id,c.legal_name client_legal_name,c.client_code,c.client_number,c.billing_address client_billing_address,
                  c.po_reference client_po_reference,c.billing_email,c.payment_terms_days,${this.clientTaxIdColumn()} client_tax_id,
                  p.project_number,p.name project_name,p.cost_center_code,p.po_number,
                  tp.id tax_profile_id,tp.name tax_name,tp.currency tax_currency,tp.status tax_profile_status,
                  tp.jurisdiction_label,tp.description tax_description
           FROM billing_rule br JOIN legal_entity le ON le.id=br.legal_entity_id
           JOIN project p ON p.id=br.project_id JOIN client c ON c.id=p.client_id
           LEFT JOIN tax_profile tp ON tp.id=br.tax_profile_id WHERE br.id=?`,
        )
        .get(invoice.billing_rule_id) as
        | {
            legal_entity_id: string;
            template_id: string;
            recipient_email: string | null;
            billing_payment_terms_days: number;
            po_number_override: string | null;
            grouping_mode: string;
            cadence_type: string;
            anchor_date: string | null;
            billing_contact_id: string | null;
            code: string;
            legal_name: string;
            billing_address: string;
            company_identifiers: string;
            legal_entity_status: string;
            legal_entity_currency: Currency;
            client_id: string;
            client_legal_name: string;
            client_code: string | null;
            client_number: string;
            client_billing_address: string | null;
            client_po_reference: string | null;
            billing_email: string | null;
            payment_terms_days: number;
            client_tax_id: string | null;
            project_number: string;
            project_name: string;
            cost_center_code: string | null;
            po_number: string | null;
            tax_profile_id: string | null;
            tax_name: string | null;
            tax_currency: Currency | null;
            tax_profile_status: string | null;
            jurisdiction_label: string | null;
            tax_description: string | null;
          }
        | undefined;
      if (!context) throw new ValidationError('Billing context is incomplete');
      // "This invoice only" tax recorded on the draft replaces the stream's profile.
      const issuedOverrides = invoiceOverrideRows(this.sqlite, invoiceId);
      const issuedTax = issuedOverrides.find((row) => row.target === 'invoice' && row.tax);
      if (issuedTax) {
        const profile = issuedTax.taxProfileId
          ? (this.sqlite
              .prepare(
                'SELECT id,name,currency,status,jurisdiction_label,description FROM tax_profile WHERE id=?',
              )
              .get(issuedTax.taxProfileId) as Record<string, string | null> | undefined)
          : undefined;
        Object.assign(context, {
          tax_profile_id: profile?.id ?? null,
          tax_name: profile?.name ?? null,
          tax_currency: profile?.currency ?? null,
          tax_profile_status: profile?.status ?? null,
          jurisdiction_label: profile?.jurisdiction_label ?? null,
          tax_description: profile?.description ?? null,
        });
      }
      if (context.legal_entity_status !== 'active')
        throw new ValidationError('Cannot issue invoice for an archived legal entity');
      if (context.tax_profile_id && context.tax_profile_status !== 'active')
        throw new ValidationError('Cannot issue invoice with an inactive tax profile');
      // Per-invoice currency: the issuer, its authority and the tax profile stay in the project
      // (functional) currency; only the printed document is in invoice.currency.
      const issueFx = invoiceSnapshotFx(invoice.snapshot_json);
      const functionalCurrency = invoiceFunctionalCurrency(invoice) as Currency;
      if (context.legal_entity_currency !== functionalCurrency)
        throw new ValidationError('Legal entity currency no longer matches the invoice currency');
      if (context.tax_profile_id && context.tax_currency !== functionalCurrency)
        throw new ValidationError('Tax profile currency no longer matches the invoice currency');
      // Bank details for the document currency are read now (added after the draft was built
      // still count); without them the invoice cannot be issued.
      const issueBank = issueFx
        ? readIssuerDocumentSettingsForDocument(this.sqlite, context.legal_entity_id, functionalCurrency, invoice.currency)
        : null;
      const fxBlockers = issueBank
        ? [
            ...(issueBank.bank.source === 'missing' ? ['issuer_bank_details_missing_for_currency'] : []),
            ...invoiceFxIssueBlockers(invoice.snapshot_json).filter(
              (code) => code !== 'issuer_bank_details_missing_for_currency',
            ),
          ]
        : [];
      if (fxBlockers.length)
        throw new ReadinessError(
          fxBlockers.map((code) => ({ code, sourceId: invoice.id })),
          fxBlockers.includes('issuer_bank_details_missing_for_currency')
            ? `Add the bank details for ${invoice.currency} invoices before issuing this invoice`
            : 'Confirm the exchange rate before issuing this invoice',
        );
      const deployment = this.deploymentIdentity();
      const canonicalAuthority = resolveInvoiceIssuerAuthority(
        this.sqlite,
        invoice.project_id,
        context.legal_entity_id,
        functionalCurrency,
        invoice.period_start,
        invoice.period_end,
      );
      if (!canonicalAuthority?.revision_id)
        throw new ReadinessError(
          [
            {
              code: 'canonical_legal_entity_revision_required',
              sourceId: invoice.project_id,
            },
          ],
          'Canonical legal entity revision is required',
        );
      const billingContact = context.billing_contact_id
        ? (this.sqlite
            .prepare('SELECT id,name,email,phone,role FROM client_contact WHERE id=?')
            .get(context.billing_contact_id) as
            | {
                id: string;
                name: string;
                email: string | null;
                phone: string | null;
                role: string | null;
              }
            | undefined)
        : undefined;
      const taxComponents = this.sqlite
        .prepare(
          `SELECT id,name,basis_points,calculation_order,compound,calculation_type,display_mode,basis
           FROM tax_component WHERE tax_profile_id=? ORDER BY calculation_order,id`,
        )
        .all(context.tax_profile_id);
      // Per-invoice currency: the functional tax is the same tax rules on the functional lines
      // (a draft saved before 2026-12-09 carried the document tax read back, a cent off).
      const issueFxTotals = issueFx
        ? (() => {
            const functionalTax = invoiceFxFunctionalTaxOfDraft(
              this.sqlite,
              invoiceId,
              issueFx,
              taxComponents.map((component) => ({
                basisPoints: Number(component.basis_points),
                compound: Number(component.compound) === 1,
              })),
              BigInt(String(invoice.tax_minor)),
            );
            return {
              ...issueFx,
              functionalTaxMinor: functionalTax.toString(),
              functionalTotalMinor: (BigInt(issueFx.functionalSubtotalMinor) + functionalTax).toString(),
            };
          })()
        : null;
      const policy = this.sqlite
        .prepare(
          `SELECT prefix,digits,${invoiceNumberFormatColumn(this.sqlite)} FROM invoice_number_policy WHERE legal_entity_id=? AND accountant_approved_at IS NOT NULL AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?) ORDER BY effective_from DESC LIMIT 1`,
        )
        .get(context.legal_entity_id, today(), today()) as
        | { prefix: string; digits: number; number_format: string }
        | undefined;
      if (!policy)
        throw new ReadinessError([{ code: 'missing_accountant_approved_number_policy' }]);
      const lines = this.sqlite
        .prepare(
          `SELECT id,invoice_id,description,quantity_numerator,quantity_denominator,
                  CAST(unit_price_minor AS TEXT) unit_price_minor,
                  CAST(subtotal_minor AS TEXT) subtotal_minor,
                  source_type,source_id,snapshot_json,
                  CAST(tax_minor AS TEXT) tax_minor,grouping_key,line_number,line_kind,
                  CAST(unit_amount_minor AS TEXT) unit_amount_minor,
                  CAST(net_amount_minor AS TEXT) net_amount_minor,tax_bps,
                  CAST(tax_amount_minor AS TEXT) tax_amount_minor,
                  CAST(gross_amount_minor AS TEXT) gross_amount_minor,
                  source_bucket_key,rounding_rank,created_at
             FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
        )
        .all(invoiceId);
      const sources = this.sqlite
        .prepare(
          `SELECT source_link_id,invoice_id,invoice_line_id,source_type,source_id,source_version,
                  locked_at,source_hash,
                  CAST(allocated_net_minor AS TEXT) allocated_net_minor,
                  CAST(allocated_tax_minor AS TEXT) allocated_tax_minor,
                  CAST(allocated_gross_minor AS TEXT) allocated_gross_minor,created_at
             FROM invoice_source
            WHERE invoice_id=? ORDER BY source_type,source_id`,
        )
        .all(invoiceId);
      const commercialSourceManifest = this.sqlite
        .prepare(
          `SELECT source_type,source_id,source_version,disposition,
                  CAST(original_minor AS TEXT) original_minor,
                  CAST(allocated_minor AS TEXT) allocated_minor,
                  CAST(remaining_minor AS TEXT) remaining_minor,
                  reason_code,source_hash
           FROM invoice_commercial_source_manifest
           WHERE invoice_id=? ORDER BY source_type,source_id`,
        )
        .all(invoiceId);
      if (lines.length === 0) throw new ConflictError('Invoice line projection is empty');
      if (commercialSourceManifest.length === 0)
        throw new ConflictError('Invoice commercial source manifest is empty');
      this.recheckInvoiceProjection(
        invoice,
        lines as InvoiceIssueLine[],
        commercialSourceManifest as InvoiceIssueManifest[],
      );
      const year = new Date().getUTCFullYear();
      // D15: a credit note takes the next number of its own series (CN-...), linked to its original.
      const creditNoteFor = this.creditNoteOriginal(invoiceId, invoice.stream_type);
      const documentKind = creditNoteFor ? 'credit_note' : 'invoice';
      // Owner decision 2026-11-25: invoices of a client/project policy are numbered
      // "CP-<client>-<NNN>" per project; credit notes keep their own CN series.
      // A number the owner chose for this draft (owner decision 2026-11-25) wins when unused.
      const requestedNumber =
        documentKind === 'invoice' ? requestedInvoiceNumberOf(invoice.snapshot_json) : null;
      const invoiceNumber = requestedNumber
        ? claimRequestedInvoiceNumber(this.sqlite, invoice.project_id, requestedNumber, {
            access: AccessDeniedError,
            conflict: ConflictError,
            validation: ValidationError,
          })
        : documentKind === 'invoice' && policy.number_format === 'client_project_sequence'
          ? allocateClientProjectNumber(
              this.sqlite,
              {
                projectId: invoice.project_id,
                clientId: context.client_id,
                clientCode: context.client_code,
                clientNumber: context.client_number,
                costCenterCode: context.cost_center_code,
                projectNumber: context.project_number,
              },
              now(),
            )
          : formatDocumentNumber(
              documentKind,
              policy.prefix,
              year,
              this.nextSequence(
                numberSequenceScope(documentKind),
                `${context.legal_entity_id}:${year}`,
              ),
              policy.digits,
            );
      const issuedAt = now();
      let draftCustomizations: Record<string, unknown> = {};
      if (invoice.snapshot_json) {
        try {
          draftCustomizations = JSON.parse(invoice.snapshot_json);
        } catch {
          // Preserve issuance using the canonical defaults when a legacy snapshot is malformed.
        }
      }
      const businessDates = invoiceBusinessDates(
        draftCustomizations,
        issuedAt,
        context.billing_payment_terms_days,
      );
      assertDate(businessDates.invoiceDate, 'Invoice date');
      assertDate(businessDates.dueDate, 'Due date');
      if (
        businessDates.dueDate < businessDates.invoiceDate ||
        !Number.isInteger(businessDates.paymentTermsDays) ||
        businessDates.paymentTermsDays < 0 ||
        businessDates.paymentTermsDays > 365
      )
        throw new ValidationError('Invoice business dates or payment terms are invalid');
      const due = `${businessDates.dueDate}T00:00:00.000Z`;
      // D15: the purchase numbers a credit note prints are those of the invoice it credits.
      const creditNoteOriginalPo = (() => {
        if (!creditNoteFor) return { purchaseNo: null, projectPo: null };
        try {
          const original = JSON.parse(
            String(
              (
                this.sqlite
                  .prepare('SELECT snapshot_json FROM invoice WHERE id=?')
                  .get(creditNoteFor.invoiceId) as { snapshot_json: string | null } | undefined
              )?.snapshot_json ?? '{}',
            ),
          ) as { purchaseNo?: unknown; project?: { poNumber?: unknown } };
          const text = (value: unknown) =>
            typeof value === 'string' && value.trim() ? value : null;
          return { purchaseNo: text(original.purchaseNo), projectPo: text(original.project?.poNumber) };
        } catch {
          return { purchaseNo: null, projectPo: null };
        }
      })();
      const scannerRequired = malwareScannerRequired();
      const receiptsAppendix = creditNoteFor
        ? undefined
        : buildReceiptsAppendixSnapshot(
            this.sqlite,
            invoiceId,
            invoice.currency,
            receiptsAppendixSettingsOf(invoice.snapshot_json),
            (scanStatus) => scannerStatusAllowsPrivateDownload(scanStatus, scannerRequired),
          );
      // Header texts edited inline on the draft (client name/address, project, cost center).
      const issueHeader = presentationOverridesOf(draftCustomizations);
      // R3: the office (name, address, tax id) and the recipients are frozen here. Renaming or
      // archiving the office later never changes this invoice. No office = today's snapshot.
      const billTo = resolveInvoiceBillTo(this.sqlite, invoiceId);
      const explicitRecipients = draftBillToChoice(draftCustomizations).recipients !== undefined;
      const poIdentity = {
        name: context.project_name,
        number: context.project_number,
        alias: issueHeader.projectName,
      };
      const snapshot = {
        template: {
          id: controlledInvoiceTemplateId(context.template_id, invoice.stream_type),
          version: 1,
          configuredByBillingRule: true,
        },
        legalEntity: {
          id: context.legal_entity_id,
          revisionId: canonicalAuthority?.revision_id ?? null,
          code: context.code,
          legalName: String(canonicalAuthority.legal_name),
          billingAddress: [
            canonicalAuthority.address_line1,
            canonicalAuthority.address_line2,
            [canonicalAuthority.postal_code, canonicalAuthority.locality].filter(Boolean).join(' '),
            canonicalAuthority.region,
            canonicalAuthority.country_code,
          ]
            .filter(Boolean)
            .join('\n'),
          companyIdentifiers: [
            canonicalAuthority.tax_identifier,
            canonicalAuthority.registration_identifier,
          ]
            .filter(Boolean)
            .join(' · '),
        },
        // New documents print client number/code, project and cost center in the header.
        documentHeaderVersion: 2,
        documentTotalsVersion: 2,
        // Time lines: one row per worker unless the draft asked for one row per entry.
        lineGrouping: invoiceLineGroupingOf(invoice.snapshot_json) ?? 'worker',
        // R2: title and recipients chosen on the draft; absent keys stay absent.
        ...(creditNoteFor ? {} : invoiceSnapshotPresentationEntries(draftCustomizations)),
        // Expenses on a separate invoice print as an expense invoice (owner request 2026-11-26),
        // and so does an invoice to a supplier for recharged expenses.
        ...((invoice.stream_type === 'expense' ||
          invoice.stream_type === SUPPLIER_RECOVERY_STREAM) &&
        !creditNoteFor
          ? { documentKind: 'expenses' }
          : {}),
        ...(creditNoteFor
          ? {
              documentType: 'credit_note',
              creditNoteFor: {
                invoiceId: creditNoteFor.invoiceId,
                invoiceNumber: creditNoteFor.invoiceNumber,
              },
            }
          : {}),
        client: {
          code: context.client_code,
          legalName: issueHeader.clientName ?? context.client_legal_name,
          number: context.client_number,
          billingAddress:
            issueHeader.clientAddress ?? billTo.officeAddress ?? context.client_billing_address,
          poReference: context.client_po_reference,
          billingEmail: context.billing_email,
          recipientEmail: context.recipient_email,
          billingContact: billingContact ?? null,
          taxId: billTo.officeTaxId ?? context.client_tax_id ?? null,
        },
        ...(billTo.officeId
          ? {
              billTo: {
                officeId: billTo.officeId,
                officeName: billTo.officeName,
                address: issueHeader.clientAddress ?? billTo.officeAddress,
                ...(billTo.officeTaxId ? { taxId: billTo.officeTaxId } : {}),
              },
            }
          : {}),
        ...(billTo.officeId || explicitRecipients
          ? { recipients: { to: billTo.recipients.to, cc: billTo.recipients.cc } }
          : {}),
        project: {
          number: context.project_number,
          name: issueHeader.projectName ?? context.project_name,
          costCenterCode: issueHeader.costCenter ?? context.cost_center_code,
          poNumber: creditNoteFor
            ? creditNoteOriginalPo.projectPo
            : effectivePurchaseReference(
                context.po_number_override,
                context.po_number,
                null,
                poIdentity,
              ),
        },
        // D15 (round 2): a credit note prints the purchase number of the invoice it credits.
        // Audit T11: a project name or number is never printed as the purchase order.
        purchaseNo: creditNoteFor
          ? creditNoteOriginalPo.purchaseNo
          : (purchaseReferenceOrNull(draftCustomizations.purchaseNo, poIdentity) ??
            effectivePurchaseReference(
              context.po_number_override,
              context.po_number,
              context.client_po_reference,
              poIdentity,
            )),
        termsAndInstructions: {
          ...issuerSettingsPresentation(
            issueBank
              ? issueBank.settings
              : readIssuerDocumentSettings(this.sqlite, context.legal_entity_id, invoice.currency),
          ).termsAndInstructions,
          ...draftTermsWithoutStalePayee(
            draftCustomizations.termsAndInstructions,
            draftCustomizations.draftOnlyOverrides,
          ),
        },
        companyInfo:
          draftCustomizations.companyInfo ??
          issuerSettingsPresentation(
            issueBank
              ? issueBank.settings
              : readIssuerDocumentSettings(this.sqlite, context.legal_entity_id, invoice.currency),
          ).companyInfo,
        discountMinor: draftCustomizations.discountMinor ?? '0',
        servicePeriod: { start: invoice.period_start, end: invoice.period_end },
        number: invoiceNumber,
        issueDate: businessDates.invoiceDate,
        invoiceDate: businessDates.invoiceDate,
        paymentTermsDays: businessDates.paymentTermsDays,
        dueDateOverride: businessDates.dueDateOverride,
        issuedAt,
        locale: normalizeReportLocale(reportLocale),
        invoiceNumber,
        commercial: {
          streamType: invoice.stream_type,
          cadence: context.cadence_type,
          anchorDate: context.anchor_date,
          groupingMode: context.grouping_mode,
          paymentTermsDays: businessDates.paymentTermsDays,
          poNumberOverride: context.po_number_override,
        },
        taxProfile: context.tax_profile_id
          ? {
              id: context.tax_profile_id,
              name: context.tax_name,
              currency: context.tax_currency,
              jurisdiction: context.jurisdiction_label,
              description: context.tax_description,
              components: taxComponents,
            }
          : null,
        calculation: {
          currency: invoice.currency,
          subtotalMinor: String(invoice.subtotal_minor),
          taxMinor: String(invoice.tax_minor),
          totalMinor: String(invoice.total_minor),
          // Per-invoice currency: the same invoice in the project currency (PO cap, P&L).
          ...(issueFxTotals
            ? {
                functional: {
                  currency: issueFxTotals.functionalCurrency,
                  subtotalMinor: issueFxTotals.functionalSubtotalMinor,
                  taxMinor: issueFxTotals.functionalTaxMinor,
                  totalMinor: issueFxTotals.functionalTotalMinor,
                },
              }
            : {}),
        },
        // The rate, its source and date, copied from the draft (printed under the totals).
        ...(issueFxTotals ? { fx: { ...issueFxTotals, bank: issueBank?.bank ?? issueFxTotals.bank } } : {}),
        dueAt: due,
        billingRuleId: invoice.billing_rule_id,
        ...(issuedOverrides.length ? { invoiceOverrides: issuedOverrides } : {}),
        // Descriptions edited on the draft are frozen with the issued lines.
        lines: withLineDescriptions(
          lines as Record<string, unknown>[],
          lineDescriptionsOf(draftCustomizations),
        ),
        sources,
        commercialSourceManifest,
        // Plan 04 §11: the receipts of this invoice's expense lines, frozen by document hash.
        // Invoices without expense lines (and credit notes) keep the snapshot unchanged.
        ...(receiptsAppendix ? { receiptsAppendix } : {}),
        generatedAt: issuedAt,
      };
      const snapshotJson = JSON.stringify(snapshot);
      const calculationHash = createHash('sha256').update(snapshotJson).digest('hex');
      // R4: cost lines with their conversion, frozen while the invoice is still approved
      // (nothing is written without the R4 schema; the 0020 kinds below then run as before).
      const costMirror = freezeInvoiceCostLines(this.sqlite, {
        invoiceId,
        legalEntityRevisionId: (canonicalAuthority?.revision_id as string | null) ?? null,
        createdAt: issuedAt,
      });
      new V3Repository(this.sqlite).freezeInvoiceDirectCosts(
        invoiceId,
        (canonicalAuthority?.revision_id as string | null) ?? null,
        issuedAt,
        costMirror,
      );
      // Lock source rows while the invoice is still approved.  The finance
      // migration deliberately makes issued source rows immutable, so this
      // mutation must be part of the same transaction immediately before the
      // approved -> issued transition rather than a second update afterwards.
      const sourceLock = this.sqlite
        .prepare('UPDATE invoice_source SET locked_at=? WHERE invoice_id=? AND locked_at IS NULL')
        .run(issuedAt, invoiceId);
      if (sourceLock.changes !== sources.length)
        throw new ConflictError('Invoice sources changed before issue');
      const manifestLock = this.sqlite
        .prepare(
          'UPDATE invoice_commercial_source_manifest SET locked_at=? WHERE invoice_id=? AND locked_at IS NULL',
        )
        .run(issuedAt, invoiceId);
      if (manifestLock.changes !== commercialSourceManifest.length)
        throw new ConflictError('Invoice commercial source manifest changed before issue');
      const invoiceTransition = this.sqlite
        .prepare(
          "UPDATE invoice SET invoice_number=?,state='issued',issued_at=?,due_at=?,snapshot_json=?,calculation_hash=?,source_lock_at=?,tenant_id=?,deployment_id=?,legal_entity_revision_id=?,pdf_status='pending',updated_at=?,version=version+1 WHERE id=? AND state='approved' AND invoice_number IS NULL AND issued_at IS NULL",
        )
        .run(
          invoiceNumber,
          issuedAt,
          due,
          snapshotJson,
          calculationHash,
          issuedAt,
          deployment.tenantId,
          deployment.deploymentId,
          (canonicalAuthority?.revision_id as string | null) ?? null,
          issuedAt,
          invoiceId,
        );
      if (invoiceTransition.changes !== 1) throw new ConflictError('Invoice changed before issue');
      const sourceRows = this.sqlite
        .prepare('SELECT source_type,source_id FROM invoice_source WHERE invoice_id=?')
        .all(invoiceId) as Array<{ source_type: string; source_id: string }>;
      const manifestOnlySources = this.sqlite
        .prepare(
          `SELECT source_type,source_id FROM invoice_commercial_source_manifest
            WHERE invoice_id=? AND source_type IN ('time','expense','milestone')
              AND disposition <> 'excluded'
              AND NOT EXISTS(
                SELECT 1 FROM invoice_source reserved
                 WHERE reserved.invoice_id=?
                   AND reserved.source_type=invoice_commercial_source_manifest.source_type
                   AND reserved.source_id=invoice_commercial_source_manifest.source_id
              )`,
        )
        .all(invoiceId, invoiceId) as Array<{ source_type: string; source_id: string }>;
      sourceRows.push(...manifestOnlySources);
      for (const source of sourceRows) {
        if (source.source_type === 'milestone') {
          const changed = this.sqlite
            .prepare(
              "UPDATE project_milestone SET invoice_id=?,updated_at=? WHERE id=? AND invoice_id IS NULL AND approval_state IN ('approved','final')",
            )
            .run(invoiceId, issuedAt, source.source_id);
          if (changed.changes !== 1)
            throw new ConflictError(`Milestone source ${source.source_id} changed during issue`);
        } else if (source.source_type === 'time' || source.source_type === 'expense') {
          const table = source.source_type === 'time' ? 'time_entry' : 'expense';
          const billingColumn = source.source_type === 'time' ? 'billing_status' : 'billing_state';
          const allocation = this.sqlite
            .prepare(
              `SELECT disposition FROM invoice_commercial_source_manifest
               WHERE invoice_id=? AND source_type=? AND source_id=?`,
            )
            .get(invoiceId, source.source_type, source.source_id) as
            | { disposition: string }
            | undefined;
          const capBlocked =
            allocation?.disposition === 'partially_included' ||
            allocation?.disposition === 'blocked';
          const changed = this.sqlite
            .prepare(
              `UPDATE ${table} SET invoice_id=?,${billingColumn}=?,updated_at=? WHERE id=? AND invoice_id IS NULL`,
            )
            .run(
              capBlocked ? null : invoiceId,
              capBlocked ? 'cap_blocked' : 'locked',
              issuedAt,
              source.source_id,
            );
          if (changed.changes !== 1)
            throw new ConflictError(
              `${source.source_type} source ${source.source_id} changed during issue`,
            );
        }
      }
      // The appendix reads private receipts on the invoice's behalf: record the access like a
      // download, with the invoice as the reason (plan 04 §11.6).
      const appendedReceipts = (receiptsAppendix?.items ?? []).filter(
        (item) => item.included && item.documentId,
      );
      for (const item of appendedReceipts)
        this.sqlite
          .prepare(
            'INSERT INTO document_access_event(id,document_id,user_id,action,occurred_at) VALUES(?,?,?,?,?)',
          )
          .run(newId(), item.documentId, principal.userId, 'invoice_receipts_appendix', issuedAt);
      const jobKey = `invoice-pdf:${invoiceId}:${calculationHash}`;
      this.enqueueDurableJob('invoice_pdf', jobKey, { invoiceId }, issuedAt);
      this.audit(principal, 'invoice.issue', 'invoice', invoiceId, {
        invoiceNumber,
        calculationHash,
        // Receipts frozen into the issued PDF and the owner's ticks (plan 04 §11.4/§11.6).
        ...(receiptsAppendix
          ? {
              receiptsAppendix: {
                included: receiptsAppendix.included,
                printMissingNote: receiptsAppendix.printMissingNote,
                items: receiptsAppendix.items.map((item) => ({
                  expenseId: item.expenseId,
                  documentId: item.documentId,
                  sha256: item.sha256,
                  included: item.included,
                  sensitive: item.sensitive,
                  ...(item.reason ? { reason: item.reason } : {}),
                })),
              },
            }
          : {}),
      });
      return { invoiceNumber, issued: true };
    });
  }

  sendInvoice(principal: Principal, invoiceId: string, idempotencyKey: string) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    if (idempotencyKey.trim().length < 8)
      throw new ValidationError('Send idempotency key is required');
    return this.transaction(() => {
      const invoice = this.sqlite
        .prepare(
          // Delivery can be recorded after a payment arrived (owner request 2026-11-19): only the
          // sent date is added then; payment states are never changed by sending.
          "SELECT id,state,invoice_number,pdf_status,sent_at FROM invoice WHERE id=? AND state IN ('issued','sent','partially_paid','overdue','paid')",
        )
        .get(invoiceId) as
        | { id: string; state: string; invoice_number: string | null; pdf_status: string; sent_at: string | null }
        | undefined;
      if (!invoice || !invoice.invoice_number) throw new ValidationError('Issued invoice required');
      const existing = this.sqlite
        .prepare(
          'SELECT id,invoice_id,event_type,reason FROM invoice_event WHERE idempotency_key=?',
        )
        .get(idempotencyKey) as
        | { id: string; invoice_id: string; event_type: string; reason: string | null }
        | undefined;
      if (
        existing &&
        (existing.invoice_id !== invoiceId ||
          existing.event_type !== 'sent' ||
          existing.reason !== 'Manual send requested')
      )
        throw new ConflictError('Send idempotency key was already used for another command');
      if (existing || invoice.state === 'sent' || invoice.sent_at)
        return { sent: false, invoiceNumber: invoice.invoice_number };
      if (invoice.pdf_status !== 'ready')
        throw new ValidationError('Invoice PDF must be ready before sending');
      const timestamp = now();
      this.sqlite
        .prepare(
          "INSERT INTO invoice_event(id,invoice_id,event_type,reason,actor_id,occurred_at,idempotency_key) VALUES(?,?,'sent',?,?,?,?)",
        )
        .run(
          newId(),
          invoiceId,
          'Manual send requested',
          principal.userId,
          timestamp,
          idempotencyKey,
        );
      this.sqlite
        .prepare(
          "UPDATE invoice SET state=CASE WHEN state='issued' THEN 'sent' ELSE state END,sent_at=?,updated_at=?,version=version+1 WHERE id=? AND sent_at IS NULL",
        )
        .run(timestamp, timestamp, invoiceId);
      this.audit(principal, 'invoice.send', 'invoice', invoiceId, {
        invoiceNumber: invoice.invoice_number,
      });
      return { sent: true, invoiceNumber: invoice.invoice_number };
    });
  }

  /** An invoice to a supplier issues only while each line still matches its recharged expense. */
  private recheckSupplierRecoveryLines(invoice: InvoiceRow): void {
    const rows = this.sqlite
      .prepare(
        `SELECT l.source_id,CASE WHEN json_extract(l.snapshot_json,'$.invoicePricingOverridden')=1
                  THEN CAST(json_extract(l.snapshot_json,'$.amountMinor') AS TEXT)
                  ELSE CAST(l.subtotal_minor AS TEXT) END line_minor,CAST(r.amount_minor AS TEXT) linked_minor,
                e.approval_state,e.currency,p.currency project_currency,
                CAST(e.amount_minor AS TEXT) amount_minor,
                CAST(e.project_currency_amount_minor AS TEXT) project_amount_minor,
                EXISTS(SELECT 1 FROM supplier_expense_recharge d WHERE d.expense_id=l.source_id) deducted
           FROM invoice_line l
           LEFT JOIN supplier_expense_recovery r ON r.invoice_id=l.invoice_id AND r.expense_id=l.source_id
           LEFT JOIN expense e ON e.id=l.source_id
           LEFT JOIN project p ON p.id=e.project_id
          WHERE l.invoice_id=?`,
      )
      .all(invoice.id) as Array<{
      source_id: string;
      line_minor: string;
      linked_minor: string | null;
      approval_state: string | null;
      currency: string | null;
      project_currency: string | null;
      amount_minor: string | null;
      project_amount_minor: string | null;
      deducted: number;
    }>;
    if (!rows.length) throw new ConflictError('Invoice line projection is empty');
    for (const row of rows) {
      const current =
        row.currency !== null && row.currency === row.project_currency
          ? row.amount_minor
          : row.project_amount_minor;
      if (
        row.linked_minor === null ||
        row.linked_minor !== row.line_minor ||
        current !== row.line_minor ||
        !['approved', 'locked'].includes(row.approval_state ?? '') ||
        Number(row.deducted) === 1
      )
        throw new ConflictError(
          `Expense ${row.source_id} changed since this supplier invoice was drafted. Discard the draft and create it again.`,
        );
    }
  }

  private recheckInvoiceProjection(
    invoice: InvoiceRow,
    lines: InvoiceIssueLine[],
    manifests: InvoiceIssueManifest[],
  ): void {
    const snapshotsBySource = new Map<string, string[]>();
    for (const line of lines) {
      const type = line.source_type.startsWith('repeat_') ? 'adjustment' : line.source_type;
      const key = `${type}\u0000${line.source_id}`;
      const snapshots = snapshotsBySource.get(key) ?? [];
      snapshots.push(line.snapshot_json);
      snapshotsBySource.set(key, snapshots);
    }

    const sourceHashes = new Map<string, string | null>();
    const sourceRows = this.sqlite
      .prepare(
        `SELECT source_type,source_id,source_hash
           FROM invoice_source WHERE invoice_id=?`,
      )
      .all(invoice.id) as Array<{
      source_type: string;
      source_id: string;
      source_hash: string | null;
    }>;
    for (const source of sourceRows)
      sourceHashes.set(`${source.source_type}\u0000${source.source_id}`, source.source_hash);

    for (const manifest of manifests) {
      if (!manifest.source_hash)
        throw new ConflictError(
          `Invoice commercial source manifest ${manifest.source_type}:${manifest.source_id} is missing a hash`,
        );
      const lineSourceType =
        manifest.source_type === 'minimum_top_up' ? 'billing_adjustment' : manifest.source_type;
      const snapshots = snapshotsBySource.get(`${lineSourceType}\u0000${manifest.source_id}`) ?? [];
      const canonicalHash = createHash('sha256')
        .update(
          manifest.source_type === 'fixed_price' || manifest.source_type === 'minimum_top_up'
            ? snapshots.join('\n')
            : JSON.stringify({
                sourceType: manifest.source_type,
                sourceId: manifest.source_id,
                sourceVersion: manifest.source_version,
                snapshots,
              }),
        )
        .digest('hex');
      if (manifest.source_hash !== canonicalHash)
        throw new ConflictError(
          `Invoice commercial source manifest ${manifest.source_type}:${manifest.source_id} hash mismatch`,
        );
      const linkedHash = sourceHashes.get(`${manifest.source_type}\u0000${manifest.source_id}`);
      if (linkedHash !== undefined && linkedHash !== manifest.source_hash)
        throw new ConflictError(
          `Invoice source ${manifest.source_type}:${manifest.source_id} hash mismatch`,
        );
    }

    // Drafts that carry their tax on the lines (hours-only tax, 2026-12-04) must still add up:
    // only hours lines are taxed and the line taxes equal the invoice tax exactly.
    const lineTax = (line: InvoiceIssueLine) => line.tax_amount_minor ?? line.tax_minor;
    if (lines.some((line) => lineTax(line) !== null)) {
      let sum = 0n;
      for (const line of lines) {
        const value = BigInt(lineTax(line) ?? 0);
        if (value !== 0n && !taxableInvoiceHours(line)) {
          const correction = invoice.stream_type === 'adjustment' && line.source_type === 'adjustment'
            ? JSON.parse(line.snapshot_json).taxCorrection : null;
          const linked = correction && this.sqlite.prepare(
            'SELECT 1 FROM invoice_adjustment WHERE id=? AND adjustment_invoice_id=?'
          ).get(line.source_id,invoice.id);
          if (!linked || correction.tax !== value.toString() || correction.net !== String(line.subtotal_minor)
              || correction.gross !== String(line.gross_amount_minor) || BigInt(line.subtotal_minor) + value !== BigInt(correction.gross))
            throw new ConflictError(`Invoice line ${line.id} is taxed but is not an hours line or verified adjustment`);
        }
        sum += value;
      }
      if (sum !== BigInt(invoice.tax_minor))
        throw new ConflictError('Invoice line taxes do not add up to the invoice tax');
    }

    for (const source of sourceRows) {
      const manifest = manifests.find(
        (candidate) =>
          candidate.source_type === source.source_type && candidate.source_id === source.source_id,
      );
      if (!manifest || source.source_hash !== manifest.source_hash)
        throw new ConflictError(
          `Invoice source ${source.source_type}:${source.source_id} is not bound to its commercial manifest`,
        );
    }
  }

  private recheckInvoiceSources(invoice: InvoiceRow): void {
    if (invoice.stream_type === SUPPLIER_RECOVERY_STREAM)
      this.recheckSupplierRecoveryLines(invoice);
    const sources = this.sqlite
      .prepare('SELECT source_type,source_id,source_version FROM invoice_source WHERE invoice_id=?')
      .all(invoice.id) as Array<{ source_type: string; source_id: string; source_version: number }>;
    for (const source of sources) {
      if (source.source_type === 'time') {
        const row = this.sqlite
          .prepare(
            'SELECT version,approval_state,billability_state,invoice_id FROM time_entry WHERE id=?',
          )
          .get(source.source_id) as
          | {
              version: number;
              approval_state: string;
              billability_state: string;
              invoice_id: string | null;
            }
          | undefined;
        if (
          !row ||
          row.version !== source.source_version ||
          !['approved', 'locked'].includes(row.approval_state) ||
          row.billability_state !== 'billable' ||
          row.invoice_id
        )
          throw new ConflictError(`Time source ${source.source_id} changed`);
      } else if (source.source_type === 'expense') {
        const row = this.sqlite
          .prepare(
            `SELECT version,approval_state,finance_approved_at,commercial_classification_state,client_treatment,billing_treatment,currency,project_currency_amount_minor,billing_amount_minor,invoice_id FROM ${currentExpenseSql(this.sqlite)} AS expense WHERE id=? AND ${currentInvoiceExpenseSql('expense')}`,
          )
          .get(source.source_id) as
          | {
              version: number;
              approval_state: string;
              finance_approved_at: string | null;
              commercial_classification_state: string;
              client_treatment: string;
              billing_treatment: string;
              currency: Currency;
              project_currency_amount_minor: number | null;
              billing_amount_minor: number | null;
              invoice_id: string | null;
            }
          | undefined;
        if (
          !row ||
          row.version !== source.source_version ||
          row.approval_state !== 'approved' ||
          !row.finance_approved_at ||
          row.commercial_classification_state === 'unclassified' ||
          !(
            [
              'reimbursable',
              'reimbursable_at_cost',
              'reimbursable_plus_markup',
              'allowance_per_diem',
            ].includes(row.client_treatment) ||
            [
              'reimbursable_at_cost',
              'reimbursable_plus_markup',
              'allowance_per_diem',
              'client_direct',
            ].includes(row.billing_treatment)
          ) ||
          // Receipts are compared with the project (functional) currency, also when the
          // invoice is printed in another one (snapshot.fx).
          (row.currency !== invoiceFunctionalCurrency(invoice) &&
            (row.project_currency_amount_minor === null || row.billing_amount_minor === null)) ||
          row.invoice_id
        )
          throw new ConflictError(`Expense source ${source.source_id} changed`);
      } else if (source.source_type === 'milestone') {
        const row = this.sqlite
          .prepare('SELECT version,approval_state,invoice_id FROM project_milestone WHERE id=?')
          .get(source.source_id) as
          | { version: number; approval_state: string; invoice_id: string | null }
          | undefined;
        if (
          !row ||
          row.version !== source.source_version ||
          !['approved','final'].includes(row.approval_state) ||
          row.invoice_id
        )
          throw new ConflictError(`Milestone source ${source.source_id} changed`);
      }
    }
  }

  recordPayment(
    principal: Principal,
    input: {
      invoiceId: string;
      amountMinor: bigint;
      currency: Currency;
      receivedAt: string;
      reference?: string;
      idempotencyKey: string;
    },
  ) {
    const received = canonicalInstant(input.receivedAt, 'Payment received date');
    const invoice = this.sqlite
      .prepare('SELECT issued_at FROM invoice WHERE id=?')
      .get(input.invoiceId) as { issued_at: string | null } | undefined;
    if (!invoice?.issued_at) throw new ValidationError('Issued invoice required');
    const issued = canonicalInstant(invoice.issued_at, 'Invoice issue date');
    const commandTimeMs = Date.now();
    if (received.epochMs < issued.epochMs)
      throw new ValidationError('Payment received date cannot precede invoice issue date');
    if (received.epochMs > commandTimeMs)
      throw new ValidationError('Payment received date cannot be in the future');
    const result = new V3Repository(this.sqlite).recordPayment(principal, {
      ...input,
      receivedAt: received.iso,
    });
    return { id: result.id, created: result.created };
  }

  voidInvoice(principal: Principal, invoiceId: string, reason: string, idempotencyKey: string) {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin' && principal.role !== 'finance_admin')
      throw new AccessDeniedError('Finance role required');
    // R5: the back office never cancels an invoice (canVoidInvoice); "Ask the owner".
    assertNotBackOffice(
      this.sqlite,
      principal,
      AccessDeniedError,
      'Only the owner or finance can cancel an invoice.',
    );
    this.assertLiveSession(principal);
    if (idempotencyKey.trim().length < 8)
      throw new ValidationError('Void idempotency key is required');
    this.transaction(() => {
      const cleanReason = assertText(storedAuditReason(reason), 'Void reason');
      const existing = this.sqlite
        .prepare('SELECT invoice_id,event_type,reason FROM invoice_event WHERE idempotency_key=?')
        .get(idempotencyKey) as { invoice_id: string; event_type: string; reason: string } | undefined;
      if (existing) {
        if (existing.invoice_id !== invoiceId || existing.event_type !== 'void' || existing.reason !== cleanReason)
          throw new ConflictError('Void idempotency key was already used');
        return;
      }
      const invoice = this.sqlite
        .prepare(
          "SELECT 1 ok FROM invoice WHERE id=? AND state IN ('issued','sent','partially_paid','paid','overdue')",
        )
        .get(invoiceId);
      if (!invoice) throw new ValidationError('Issued invoice required');
      if (liveCreditNote(this.sqlite, invoiceId))
        throw new ValidationError('Cancel the linked credit note before voiding this invoice');
      const paid = (
        this.sqlite
          .prepare('SELECT CAST(amount_minor AS TEXT) amount FROM payment WHERE invoice_id=?')
          .all(invoiceId) as Array<{ amount: string }>
      ).reduce((sum, row) => sum + BigInt(row.amount), 0n);
      const reversed = (
        this.sqlite
          .prepare(
            'SELECT CAST(amount_minor AS TEXT) amount FROM invoice_payment_reversal_event WHERE invoice_id=?',
          )
          .all(invoiceId) as Array<{ amount: string }>
      ).reduce((sum, row) => sum + BigInt(row.amount), 0n);
      if (paid - reversed !== 0n)
        throw new ValidationError(
          'Invoice collections must be fully reversed before the invoice can be voided',
        );
      const timestamp = now();
      const voidEventId = newId();
      this.sqlite
        .prepare(
          "INSERT INTO invoice_event(id,invoice_id,event_type,reason,actor_id,occurred_at,idempotency_key) VALUES(?,?,'void',?,?,?,?)",
        )
        .run(voidEventId, invoiceId, cleanReason, principal.userId, timestamp, idempotencyKey);
      this.sqlite
        .prepare(
          "UPDATE invoice SET state='void',voided_at=?,updated_at=?,version=version+1 WHERE id=?",
        )
        .run(timestamp, timestamp, invoiceId);
      const released = releaseVoidInvoiceSources(this.sqlite, {
        invoiceId,
        voidEventId,
        actorId: principal.userId,
        releasedAt: timestamp,
        newId,
      });
      this.audit(principal, 'invoice.void', 'invoice', invoiceId, {
        reason: cleanReason,
        role: principal.role,
        releasedSources: released,
      });
    });
  }

  workerPay(principal: Principal, periodStart: string, periodEnd: string) {
    this.assertActive(principal);
    const canonicalWorkerPay = new V3Repository(this.sqlite).workerPay(
      principal,
      periodStart,
      periodEnd,
    );
    if (canonicalWorkerPay.label) return canonicalWorkerPay;
    /* c8 ignore start -- retained temporarily for source-compatible rollback archaeology */
    const rows = this.sqlite
      .prepare(
        "SELECT t.project_id,t.work_date,t.minutes,t.approval_state,c.currency,c.rate_minor,c.rate_basis,c.daily_guarantee_minutes FROM time_entry t JOIN compensation_rule c ON c.worker_id=t.worker_id AND (c.project_id=t.project_id OR c.project_id IS NULL) AND c.effective_from<=t.work_date AND (c.effective_to IS NULL OR c.effective_to>=t.work_date) WHERE t.worker_id=? AND t.work_date BETWEEN ? AND ? AND t.approval_state NOT IN ('rejected','void') AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id) AND c.worker_visible=1 ORDER BY t.work_date",
      )
      .all(principal.userId, periodStart, periodEnd) as Array<{
      project_id: string;
      work_date: string;
      minutes: number;
      approval_state: string;
      currency: Currency;
      rate_minor: number;
      rate_basis: string;
      daily_guarantee_minutes: number | null;
    }>;
    const currencies = new Set<Currency>(rows.map((row) => row.currency));
    if (currencies.size > 1)
      throw new ValidationError('Worker period contains multiple compensation currencies');
    const calculationCurrency = rows[0]?.currency ?? 'USD';
    let approvedMinutes = 0;
    let pendingMinutes = 0;
    let approved = money(calculationCurrency, 0n);
    let pending = money(calculationCurrency, 0n);
    const groups = new Map<string, typeof rows>();
    for (const row of rows)
      groups.set(`${row.project_id}:${row.work_date}:${row.approval_state}`, [
        ...(groups.get(`${row.project_id}:${row.work_date}:${row.approval_state}`) ?? []),
        row,
      ]);
    for (const group of groups.values()) {
      const first = group[0];
      if (!first) continue;
      const minutes = group.reduce((sum, row) => sum + row.minutes, 0);
      const compensatedMinutes = Math.max(minutes, first.daily_guarantee_minutes ?? 0);
      const amount =
        first.rate_basis === 'daily'
          ? money(calculationCurrency, BigInt(first.rate_minor))
          : hourlyRateForMinutes(
              money(calculationCurrency, BigInt(first.rate_minor)),
              compensatedMinutes,
            );
      if (first.approval_state === 'approved' || first.approval_state === 'locked') {
        approvedMinutes += minutes;
        approved = add(approved, amount);
      } else {
        pendingMinutes += minutes;
        pending = add(pending, amount);
      }
    }
    const reimbursements = this.sqlite
      .prepare(
        `SELECT e.approval_state,
                CASE WHEN e.project_currency_amount_minor IS NULL THEN e.currency ELSE p.currency END currency,
                CAST(CASE WHEN e.project_currency_amount_minor IS NULL
                          THEN e.amount_minor
                          ELSE COALESCE(e.reimbursement_amount_minor,e.project_currency_amount_minor)
                     END AS TEXT) amount
         FROM expense e JOIN project p ON p.id=e.project_id
         WHERE e.worker_id=? AND e.spent_on BETWEEN ? AND ? AND e.who_paid='worker'
           -- D4: an external technician's expense carried by his supplier is not owed by J&A.
           AND NOT ${supplierCarriesExpenseSql(this.sqlite, 'e')}
           AND e.approval_state NOT IN ('rejected','void')
           AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND ((rcl.original_id=e.id AND correction.approval_state='approved') OR (rcl.correction_id=e.id AND correction.approval_state<>'approved')))`,
      )
      .all(principal.userId, periodStart, periodEnd) as Array<{
      approval_state: string;
      currency: Currency;
      amount: string;
    }>;
    for (const row of reimbursements) currencies.add(row.currency);
    if (currencies.size > 1)
      throw new ValidationError('Worker period contains multiple compensation currencies');
    const currency = currencies.values().next().value ?? 'USD';
    return {
      currency,
      approvedMinutes,
      pendingMinutes,
      estimatedApprovedMinor: approved.minorUnits.toString(),
      estimatedPendingMinor: pending.minorUnits.toString(),
      approvedReimbursementMinor: String(
        reimbursements
          .filter((row) => row.approval_state === 'approved')
          .reduce((sum, row) => sum + BigInt(row.amount), 0n),
      ),
      pendingReimbursementMinor: String(
        reimbursements
          .filter((row) => row.approval_state !== 'approved')
          .reduce((sum, row) => sum + BigInt(row.amount), 0n),
      ),
    };
  }

  projectFinance(principal: Principal, projectId: string) {
    this.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    const canonicalProjectFinance = new V3Repository(this.sqlite).projectFinance(
      principal,
      projectId,
    );
    if (canonicalProjectFinance.state) return canonicalProjectFinance;
    /* c8 ignore start -- retained temporarily for source-compatible rollback archaeology */
    const project = this.sqlite
      .prepare('SELECT currency FROM project WHERE id=?')
      .get(projectId) as { currency: Currency } | undefined;
    if (!project) throw new ValidationError('Project not found');
    const time = this.sqlite
      .prepare(
        "SELECT id,worker_id,work_date,category,minutes,billability_state FROM time_entry WHERE project_id=? AND approval_state IN ('approved','locked') AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id)",
      )
      .all(projectId) as Array<{
      id: string;
      worker_id: string;
      work_date: string;
      category: string;
      minutes: number;
      billability_state: string;
    }>;
    let cost = money(project.currency, 0n);
    let revenue = money(project.currency, 0n);
    for (const row of time) {
      const costRate = this.sqlite
        .prepare(
          'SELECT hourly_rate_minor FROM internal_cost_rule WHERE worker_id=? AND (project_id=? OR project_id IS NULL) AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?) ORDER BY (project_id IS NOT NULL) DESC,effective_from DESC LIMIT 1',
        )
        .get(row.worker_id, projectId, row.work_date, row.work_date) as
        | { hourly_rate_minor: number }
        | undefined;
      if (costRate)
        cost = add(
          cost,
          hourlyRateForMinutes(
            money(project.currency, BigInt(costRate.hourly_rate_minor)),
            row.minutes,
          ),
        );
      if (row.billability_state === 'billable') {
        const rate = this.findClientRate(
          principal,
          projectId,
          row.worker_id,
          row.category,
          row.work_date,
        );
        if (rate)
          revenue = add(
            revenue,
            hourlyRateForMinutes(money(project.currency, BigInt(rate)), row.minutes),
          );
      }
    }
    const expenses = this.sqlite
      .prepare(
        "SELECT id,amount_minor,project_currency_amount_minor,billing_amount_minor,currency,client_treatment,billing_treatment,who_paid,commercial_classification_state FROM expense WHERE project_id=? AND approval_state='approved' AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND ((rcl.original_id=expense.id AND correction.approval_state='approved') OR (rcl.correction_id=expense.id AND correction.approval_state<>'approved')))",
      )
      .all(projectId) as Array<{
      id: string;
      amount_minor: number;
      project_currency_amount_minor: number | null;
      billing_amount_minor: number | null;
      currency: string;
      client_treatment: string;
      billing_treatment: string;
      who_paid: string;
      commercial_classification_state: string;
    }>;
    const incompleteExpenses: ReadinessReason[] = [];
    for (const expense of expenses) {
      const isDirect =
        expense.billing_treatment === 'client_direct' || expense.who_paid === 'client';
      const isClassified = expense.commercial_classification_state === 'classified';
      const billable =
        expense.client_treatment === 'reimbursable' &&
        (expense.billing_treatment.startsWith('reimbursable') ||
          expense.billing_treatment === 'allowance_per_diem');
      const foreignProjectionMissing =
        expense.currency !== project.currency &&
        (expense.project_currency_amount_minor === null || expense.billing_amount_minor === null);
      const projectionMissing =
        foreignProjectionMissing ||
        (!isDirect &&
          isClassified &&
          (expense.project_currency_amount_minor === null ||
            (billable && expense.billing_amount_minor === null)));
      if (projectionMissing) {
        incompleteExpenses.push({
          code:
            expense.currency === project.currency
              ? 'missing_expense_finance_projection'
              : 'missing_expense_currency_conversion',
          sourceId: expense.id,
        });
        continue;
      }
      if (!isDirect) {
        const costMinor = isClassified
          ? expense.project_currency_amount_minor
          : expense.currency === project.currency
            ? expense.amount_minor
            : expense.project_currency_amount_minor;
        if (costMinor !== null) cost = add(cost, money(project.currency, BigInt(costMinor)));
      }
      if (billable && !isDirect) {
        const revenueMinor = isClassified
          ? expense.billing_amount_minor
          : (expense.billing_amount_minor ??
            expense.project_currency_amount_minor ??
            expense.amount_minor);
        if (revenueMinor !== null)
          revenue = add(revenue, money(project.currency, BigInt(revenueMinor)));
      }
    }
    const invoiceTotals = this.sqlite
      .prepare(
        "SELECT CAST(total_minor AS TEXT) total FROM invoice WHERE project_id=? AND state IN ('issued','sent','partially_paid','paid','overdue')",
      )
      .all(projectId) as Array<{ total: string }>;
    const paymentTotals = this.sqlite
      .prepare(
        'SELECT CAST(p.amount_minor AS TEXT) amount FROM payment p JOIN invoice i ON i.id=p.invoice_id WHERE i.project_id=?',
      )
      .all(projectId) as Array<{ amount: string }>;
    const reversalTotals = this.sqlite
      .prepare(
        'SELECT CAST(r.amount_minor AS TEXT) amount FROM invoice_payment_reversal_event r JOIN invoice i ON i.id=r.invoice_id WHERE i.project_id=?',
      )
      .all(projectId) as Array<{ amount: string }>;
    const invoiced = invoiceTotals.reduce((sum, row) => sum + BigInt(row.total), 0n);
    const paid =
      paymentTotals.reduce((sum, row) => sum + BigInt(row.amount), 0n) -
      reversalTotals.reduce((sum, row) => sum + BigInt(row.amount), 0n);
    return {
      state: incompleteExpenses.length > 0 ? 'incomplete' : 'ready',
      reasons: incompleteExpenses,
      currency: project.currency,
      approvedCostMinor: cost.minorUnits.toString(),
      revenueCandidateMinor: revenue.minorUnits.toString(),
      contributionMarginMinor: (revenue.minorUnits - cost.minorUnits).toString(),
      invoicedMinor: invoiced.toString(),
      paidMinor: paid.toString(),
      receivableMinor: (invoiced - paid).toString(),
    };
  }

  dashboard(principal: Principal) {
    this.assertReadable(principal);
    if (principal.role === 'worker') throw new AccessDeniedError('Management role required');
    const projectFilter = principal.role === 'project_manager' ? [...principal.projectIds] : [];
    const where =
      principal.role === 'project_manager'
        ? projectFilter.length
          ? ` WHERE p.id IN (${projectFilter.map(() => '?').join(',')})`
          : ' WHERE 0'
        : '';
    const projects = this.sqlite
      .prepare(
        `SELECT count(*) count FROM project p${where}${where ? ' AND' : ' WHERE'} p.status='active'${andNotRecoveryProject(this.sqlite, 'p')}`,
      )
      .get(...projectFilter) as { count: number };
    const hours = this.sqlite
      .prepare(
        `SELECT COALESCE(sum(t.minutes),0) minutes FROM time_entry t JOIN project p ON p.id=t.project_id${where}${where ? ' AND' : ' WHERE'} p.status<>'archived' AND t.approval_state IN ('submitted','approved','locked') AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN time_entry correction ON correction.id=rcl.correction_id WHERE rcl.record_type='time_entry' AND ((rcl.original_id=t.id AND correction.approval_state='approved') OR (rcl.correction_id=t.id AND correction.approval_state<>'approved' AND NOT EXISTS (SELECT 1 FROM time_entry superseded WHERE superseded.id=rcl.original_id AND superseded.approval_state IN ('rejected','void')))))`,
      )
      .get(...projectFilter) as { minutes: number };
    const reports = this.sqlite
      .prepare(
        `SELECT (SELECT count(*) FROM daily_report d JOIN project p ON p.id=d.project_id${where}${where ? ' AND' : ' WHERE'} p.status<>'archived' AND d.approval_state='submitted') + (SELECT count(*) FROM technical_report tr JOIN project p ON p.id=tr.project_id${where}${where ? ' AND' : ' WHERE'} p.status<>'archived' AND tr.approval_state='submitted') count`,
      )
      .get(...projectFilter, ...projectFilter) as { count: number };
    const expenses = this.sqlite
      .prepare(
        `SELECT e.currency,CAST(sum(e.amount_minor) AS TEXT) minor FROM ${currentExpenseSql(this.sqlite)} e JOIN project p ON p.id=e.project_id${where}${where ? ' AND' : ' WHERE'} p.status<>'archived' AND e.approval_state NOT IN ('rejected','void') AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND ((rcl.original_id=e.id AND correction.approval_state='approved') OR (rcl.correction_id=e.id AND correction.approval_state<>'approved'))) GROUP BY e.currency ORDER BY e.currency`,
      )
      .all(...projectFilter) as Array<{ currency: string; minor: string }>;
    const invoices = this.sqlite
      .prepare(
        `SELECT i.currency,count(*) count,CAST(sum(i.total_minor) AS TEXT) minor FROM invoice i JOIN project p ON p.id=i.project_id${where}${where ? ' AND' : ' WHERE'} i.state IN ('draft','approved') GROUP BY i.currency ORDER BY i.currency`,
      )
      .all(...projectFilter) as Array<{ currency: string; count: number; minor: string }>;
    return {
      activeProjects: projects.count,
      actualMinutes: hours.minutes,
      pendingReports: reports.count,
      expenseTotalsByCurrency: expenses,
      upcomingInvoices: invoices.reduce((count, row) => count + row.count, 0),
      upcomingInvoiceTotalsByCurrency: invoices.map(({ currency, minor }) => ({ currency, minor })),
    };
  }

  projectOverview(
    principal: Principal,
    projectId: string,
    options: Readonly<{ includeFinance?: boolean }> = {},
  ) {
    this.assertReadable(principal);
    this.assertProjectObjectAccess(principal, projectId);
    const projectColumns = this.canSeeFinanceFields(principal)
      ? 'p.*'
      : `p.id,p.project_number,p.cost_center_code,p.client_id,p.name,p.description,p.project_alias,p.timezone,
         p.currency,p.status,p.site_name,p.site_location,p.onsite_manager,p.onsite_contact_id,${clientOfficesAvailable(this.sqlite) ? 'p.client_office_id' : 'NULL client_office_id'},p.country,p.project_manager_id,
         p.expected_minutes_per_day,p.start_date,
         p.planned_end_date,p.actual_end_date,p.weekly_close_enabled,
         p.daily_report_required,p.technical_reporting_required,p.notes,p.version,
         p.created_at,p.updated_at`;
    const project = this.sqlite
      .prepare(
        `SELECT ${projectColumns},c.client_number,c.display_name client_name
         FROM project p JOIN client c ON c.id=p.client_id WHERE p.id=?`,
      )
      .get(projectId) as Row | undefined;
    if (!project) throw new ValidationError('Project not found');
    const ownOnly = principal.role === 'worker';
    const workers = this.sqlite
      .prepare(
        `SELECT u.id,u.name,u.role,pm.assignment_role,pm.starts_on,pm.ends_on,pm.planned_minutes
         FROM project_member pm JOIN user u ON u.id=pm.user_id
         WHERE pm.project_id=? AND pm.status='active'${ownOnly ? ' AND pm.user_id=?' : ''}
         ORDER BY u.name`,
      )
      .all(...(ownOnly ? [projectId, principal.userId] : [projectId]));
    const time = this.sqlite
      .prepare(
        `SELECT category,sum(minutes) minutes FROM time_entry
         WHERE project_id=?${ownOnly ? ' AND worker_id=?' : ''}
           AND approval_state NOT IN ('rejected','void')
           AND NOT EXISTS (
             SELECT 1
               FROM record_correction_link rcl
               JOIN time_entry correction ON correction.id=rcl.correction_id
              WHERE rcl.record_type='time_entry'
                AND ((rcl.original_id=time_entry.id AND correction.approval_state='approved')
                  OR (rcl.correction_id=time_entry.id AND correction.approval_state<>'approved'))
           )
         GROUP BY category ORDER BY category`,
      )
      .all(...(ownOnly ? [projectId, principal.userId] : [projectId]));
    const reports = this.sqlite
      .prepare(
        `SELECT 'Daily' type,id,work_date date,summary title,approval_state,safety_related
         FROM daily_report WHERE project_id=?${ownOnly ? ' AND worker_id=?' : ''}
         UNION ALL
         SELECT 'PLC',id,report_date,system_name,approval_state,safety_related
         FROM technical_report WHERE project_id=?${ownOnly ? ' AND author_id=?' : ''}
         ORDER BY date DESC`,
      )
      .all(
        ...(ownOnly
          ? [projectId, principal.userId, projectId, principal.userId]
          : [projectId, projectId]),
      );
    const expenseColumns = this.canSeeFinanceFields(principal)
      ? 'id,spent_on,vendor,category,amount_minor,project_currency_amount_minor,currency,client_treatment,billing_treatment,markup_bps,billing_amount_minor,billing_state,billing_lock_id,invoice_id,who_paid,approval_state,finance_approved_by,finance_approved_at,receipt_document_id,version'
      : principal.role === 'worker'
        ? 'id,spent_on,vendor,category,amount_minor,currency,who_paid,payment_method,approval_state,receipt_document_id,receipt_required,reimbursement_state,reimbursement_amount_minor,reimbursed_at,reimbursement_reference,version'
        : 'id,spent_on,vendor,category,amount_minor,currency,who_paid,payment_method,approval_state,receipt_document_id,receipt_required,version';
    const expenses = this.sqlite
      .prepare(
        `SELECT ${expenseColumns}
         FROM expense WHERE project_id=?${ownOnly ? ' AND worker_id=?' : ''}
           AND approval_state NOT IN ('rejected','void') ORDER BY spent_on DESC`,
      )
      .all(...(ownOnly ? [projectId, principal.userId] : [projectId]));
    const planningColumns = this.canSeeFinanceFields(principal)
      ? 'pa.*'
      : `pa.id,pa.project_id,pa.worker_id,pa.starts_at,pa.ends_at,pa.planned_minutes,
         pa.status,pa.site,pa.required_skill,pa.version,pa.created_at,pa.updated_at`;
    const planningScope = ownOnly
      ? workerOperationalProjectScope(this.sqlite, principal, 'planning', new Date())
      : null;
    const planning = this.sqlite
      .prepare(
        `${planningScope?.withClause ?? ''}
         SELECT DISTINCT ${planningColumns},u.name worker_name
         FROM planning_assignment pa JOIN user u ON u.id=pa.worker_id
         ${ownOnly ? 'JOIN project p ON p.id=pa.project_id JOIN project_member pm ON pm.project_id=pa.project_id AND pm.user_id=pa.worker_id' : ''}
         WHERE pa.project_id=? AND ${
           planningScope
             ? `pa.status='published' AND ${planningScope.predicate} AND pa.worker_id=?
                AND pm.status='active' AND u.status='active'
                AND u.role IN ('worker','project_manager')
                AND pm.starts_on<=date(pa.starts_at)
                AND (pm.ends_on IS NULL OR pm.ends_on>=date(COALESCE(pa.ends_at,pa.starts_at)))`
             : "pa.status<>'cancelled'"
         }
         ORDER BY pa.starts_at`,
      )
      .all(
        ...(planningScope
          ? [
              ...planningScope.withParameters,
              projectId,
              ...planningScope.predicateParameters,
              principal.userId,
            ]
          : [projectId]),
      );
    const milestoneColumns = this.canSeeFinanceFields(principal)
      ? 'id,name,description,amount_minor,currency,due_on,approval_state,invoice_id,version'
      : 'id,name,description,due_on,approval_state,version';
    const milestones = this.sqlite
      .prepare(
        `SELECT ${milestoneColumns}
         FROM project_milestone WHERE project_id=? ORDER BY due_on,id`,
      )
      .all(projectId);
    const total = this.sqlite
      .prepare(
        `SELECT COALESCE(sum(minutes),0) minutes FROM time_entry
         WHERE project_id=?${ownOnly ? ' AND worker_id=?' : ''}
           AND approval_state NOT IN ('rejected','void')
           AND NOT EXISTS (
             SELECT 1
               FROM record_correction_link rcl
               JOIN time_entry correction ON correction.id=rcl.correction_id
              WHERE rcl.record_type='time_entry'
                AND ((rcl.original_id=time_entry.id AND correction.approval_state='approved')
                  OR (rcl.correction_id=time_entry.id AND correction.approval_state<>'approved'))
           )`,
      )
      .get(...(ownOnly ? [projectId, principal.userId] : [projectId])) as { minutes: number };
    const schedule = this.sqlite
      .prepare(
        'SELECT id,timezone,monday_minutes,tuesday_minutes,wednesday_minutes,thursday_minutes,friday_minutes,saturday_minutes,sunday_minutes,effective_from,effective_to,version FROM schedule WHERE project_id=? ORDER BY effective_from DESC,id DESC LIMIT 1',
      )
      .get(projectId);
    const financial =
      options.includeFinance !== false &&
      (principal.role === 'owner_admin' ||
        principal.role === 'finance_admin' ||
        principal.role === 'auditor_read_only')
        ? this.projectFinance(principal, projectId)
        : null;
    return {
      project,
      workers,
      time,
      reports,
      expenses,
      planning,
      milestones,
      schedule,
      actualMinutes: total.minutes,
      financial,
    };
  }

  private closeoutService() {
    return new ProjectCloseoutService({
      sqlite: this.sqlite,
      assertActive: (principal) => this.assertActive(principal),
      assertLiveSession: (principal) => this.assertLiveSession(principal),
      audit: (principal, action, entityType, entityId, details) =>
        this.audit(principal, action, entityType, entityId, details),
      accessDenied: (message) => new AccessDeniedError(message),
      conflict: (message) => new ConflictError(message),
      validation: (message) => new ValidationError(message),
    });
  }

  /** Legacy caller compatibility: return a new immutable-series draft projection. */
  createProjectCloseout(principal: Principal, projectId: string) {
    const draft = this.closeoutService().prepare(principal, { projectId });
    return {
      id: draft.id,
      state: draft.state,
      snapshot: draft.internal,
      manifest: { client: draft.client, clientSnapshotHash: draft.clientSnapshotHash },
    };
  }
  finalizeProjectCloseout(principal: Principal, closeoutId: string): void {
    this.closeoutService().finalize(principal, closeoutId);
  }
  reopenProjectCloseout(principal: Principal, closeoutId: string, reason: string): void {
    this.closeoutService().reopen(principal, closeoutId, reason);
  }
  prepareProjectCloseout(
    principal: Principal,
    input: Readonly<{ projectId: string; clientDocumentIds?: readonly string[] }>,
  ) {
    return this.closeoutService().prepare(principal, input);
  }
  refreshProjectCloseoutDraft(
    principal: Principal,
    input: Readonly<{
      revisionId: string;
      clientDocumentIds?: readonly string[];
      expectedState: Readonly<{
        clientSnapshotHash: string;
        internalSnapshotHash: string;
        confirmationHash: string;
        updatedAt: string;
      }>;
    }>,
  ) {
    return this.closeoutService().refresh(principal, input);
  }
  confirmProjectCloseoutClientPublication(
    principal: Principal,
    revisionId: string,
    exactSnapshotHash: string,
  ) {
    return this.closeoutService().confirmClientPublication(
      principal,
      revisionId,
      exactSnapshotHash,
    );
  }
  finalizeProjectCloseoutRevision(principal: Principal, revisionId: string) {
    return this.closeoutService().finalize(principal, revisionId);
  }
  projectCloseoutDetail(principal: Principal, projectId: string) {
    return this.closeoutService().detail(principal, projectId);
  }
  projectCloseoutArtifacts(principal: Principal, revisionId: string) {
    return this.closeoutService().artifacts(principal, revisionId);
  }
  downloadProjectCloseoutArtifact(principal: Principal, artifactId: string) {
    return this.closeoutService().download(principal, artifactId);
  }

  invoicePreview(principal: Principal, invoiceId: string) {
    this.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    const invoice = this.sqlite
      .prepare(
        `SELECT i.*,p.project_number,p.name project_name,p.cost_center_code,p.po_number project_po_number,p.version project_version,c.id client_id,c.client_number,c.client_code,c.display_name client_name,c.legal_name client_legal_name,c.billing_address client_billing_address,c.billing_email,c.po_reference client_po_reference,${this.clientTaxIdColumn()} client_tax_id,br.template_id invoice_template_id,br.version billing_rule_version,br.payment_terms_days,br.past_due_notice,br.po_number_override,br.legal_entity_id issuer_legal_entity_id,le.code issuer_code,le.legal_name issuer_name,le.billing_address issuer_address,le.company_identifiers,tp.name tax_profile_name,rev.revision_id resolved_legal_entity_revision_id,rev.legal_name canonical_issuer_name,rev.tax_identifier canonical_tax_identifier,rev.registration_identifier canonical_registration_identifier,rev.address_line1 canonical_address_line1,rev.address_line2 canonical_address_line2,rev.locality canonical_locality,rev.region canonical_region,rev.postal_code canonical_postal_code,rev.country_code canonical_country_code,rev.base_currency canonical_currency,(SELECT COUNT(*) FROM project_legal_entity_assignment a WHERE a.project_id=i.project_id AND a.legal_entity_revision_id=rev.revision_id AND a.tenant_id=rev.tenant_id AND a.deployment_id=rev.deployment_id AND a.effective_from<=COALESCE(i.period_start,substr(i.created_at,1,10)) AND (a.effective_to IS NULL OR a.effective_to>=COALESCE(i.period_start,substr(i.created_at,1,10))) AND rev.effective_from<=COALESCE(i.period_start,substr(i.created_at,1,10)) AND (rev.effective_to IS NULL OR rev.effective_to>=COALESCE(i.period_start,substr(i.created_at,1,10)))) canonical_assignment_matches FROM invoice i JOIN project p ON p.id=i.project_id JOIN client c ON c.id=p.client_id LEFT JOIN billing_rule br ON br.id=i.billing_rule_id LEFT JOIN legal_entity le ON le.id=br.legal_entity_id LEFT JOIN tax_profile tp ON tp.id=br.tax_profile_id LEFT JOIN legal_entity_revision rev ON rev.revision_id=COALESCE(i.legal_entity_revision_id,(SELECT a.legal_entity_revision_id FROM effective_project_legal_entity_assignment a WHERE a.project_id=i.project_id AND a.effective_from<=COALESCE(i.period_start,substr(i.created_at,1,10)) AND (a.effective_to IS NULL OR a.effective_to>=COALESCE(i.period_start,substr(i.created_at,1,10))) ORDER BY a.effective_from DESC LIMIT 1)) WHERE i.id=?`,
      )
      .get(invoiceId) as Record<string, unknown> | undefined;
    if (!invoice) throw new ValidationError('Invoice not found');
    // Issued-invoice versions (migration 0092): the page shows the CURRENT version; version 1
    // (the issued row) and every later version stay in the history below it.
    const latestRevision = invoice.issued_at ? latestInvoiceRevision(this.sqlite, invoiceId) : null;
    if (latestRevision) {
      const revisionSnapshot = JSON.parse(latestRevision.snapshotJson) as Record<string, unknown>;
      Object.assign(invoice, {
        snapshot_json: latestRevision.snapshotJson,
        invoice_number: latestRevision.invoiceNumber,
        subtotal_minor: latestRevision.subtotalMinor.toString(),
        tax_minor: latestRevision.taxMinor.toString(),
        total_minor: latestRevision.totalMinor.toString(),
        due_at: typeof revisionSnapshot.dueAt === 'string' ? revisionSnapshot.dueAt : invoice.due_at,
        calculation_hash: latestRevision.calculationHash,
        pdf_status: latestRevision.pdf ? 'ready' : 'pending',
        pdf_storage_key: latestRevision.pdf?.storageKey ?? null,
        pdf_sha256: latestRevision.pdf?.sha256 ?? null,
        pdf_byte_length: latestRevision.pdf?.byteLength ?? null,
        pdf_generated_at: latestRevision.pdf?.generatedAt ?? null,
      });
    }
    invoice.current_revision_number = latestRevision?.revisionNumber ?? 1;
    invoice.version_history = invoice.issued_at ? invoiceVersionHistory(this.sqlite, invoiceId) : [];
    const frozenSource = !['draft', 'approved', 'superseded'].includes(String(invoice.state));
    const issuerSettings = frozenSource
      ? {
          legalEntityId: String(invoice.issuer_legal_entity_id ?? ''),
          currency: String(invoice.currency),
          version: 0,
          bankSwiftNumber: '',
          bankAccountNumber: '',
          bankName: '',
          beneficiary: '',
          bankAchRouting: '',
          bankWireRouting: '',
          bankSwiftEur: '',
          companyDivision: '',
          companyPhone: '',
          companyEmail: '',
          companyWebsite: '',
        }
      : invoiceSnapshotFx(invoice.snapshot_json)
        ? readIssuerDocumentSettingsForDocument(
            this.sqlite,
            String(invoice.issuer_legal_entity_id),
            invoiceFunctionalCurrency(invoice),
            String(invoice.currency),
          ).settings
        : readIssuerDocumentSettings(
            this.sqlite,
            String(invoice.issuer_legal_entity_id),
            String(invoice.currency),
          );
    const presentation = issuerSettingsPresentation(issuerSettings);
    // The issuing authority is bound to the project (functional) currency.
    const authorityCurrency = invoiceFunctionalCurrency(invoice);
    const authority = frozenSource
      ? undefined
      : resolveInvoiceIssuerAuthority(
          this.sqlite,
          String(invoice.project_id),
          String(invoice.issuer_legal_entity_id),
          authorityCurrency,
          String(invoice.period_start ?? String(invoice.created_at).slice(0, 10)),
          String(
            invoice.period_end ?? invoice.period_start ?? String(invoice.created_at).slice(0, 10),
          ),
        );
    if (authority)
      Object.assign(invoice, {
        resolved_legal_entity_revision_id: authority.revision_id,
        canonical_assignment_matches: 1,
        canonical_issuer_name: authority.legal_name,
        canonical_tax_identifier: authority.tax_identifier,
        canonical_registration_identifier: authority.registration_identifier,
        canonical_address_line1: authority.address_line1,
        canonical_address_line2: authority.address_line2,
        canonical_locality: authority.locality,
        canonical_region: authority.region,
        canonical_postal_code: authority.postal_code,
        canonical_country_code: authority.country_code,
        canonical_currency: authority.base_currency,
      });
    else if (!frozenSource) {
      invoice.canonical_assignment_matches = 0;
      invoice.issuer_coverage_issue = invoiceIssuerCoverageIssue(
        this.sqlite,
        String(invoice.project_id),
        String(invoice.issuer_legal_entity_id),
        authorityCurrency,
        String(invoice.period_start ?? String(invoice.created_at).slice(0, 10)),
        String(
          invoice.period_end ?? invoice.period_start ?? String(invoice.created_at).slice(0, 10),
        ),
      );
    }
    const customSnapshot = invoicePresentationObject(invoice.snapshot_json);
    const frozenInvoice = !['draft', 'approved', 'superseded'].includes(
      String(invoice.state ?? ''),
    );
    const frozenLegalEntity =
      customSnapshot.legalEntity && typeof customSnapshot.legalEntity === 'object'
        ? (customSnapshot.legalEntity as Record<string, unknown>)
        : null;
    const creditNoteOf = this.creditNoteOriginal(invoiceId, invoice.stream_type);
    const draftPoIdentity = { name: invoice.project_name, number: invoice.project_number };
    const enrichedInvoice = {
      ...invoice,
      requested_invoice_number:
        invoice.invoice_number == null ? requestedInvoiceNumberOf(invoice.snapshot_json) : null,
      draft_number_preview:
        ['draft', 'approved'].includes(String(invoice.state)) &&
        invoice.invoice_number == null &&
        invoice.issued_at == null
          ? withRequestedNumber(requestedInvoiceNumberOf(invoice.snapshot_json), previewInvoiceNumber(
              this.sqlite,
              String(invoice.issuer_legal_entity_id ?? ''),
              today(),
              creditNoteOf ? 'credit_note' : 'invoice',
              {
                projectId: String(invoice.project_id),
                clientId: String(invoice.client_id),
                clientCode: invoice.client_code,
                clientNumber: invoice.client_number,
                costCenterCode: invoice.cost_center_code,
                projectNumber: invoice.project_number,
              },
            ))
          : null,
      document_type: creditNoteOf ? 'credit_note' : 'invoice',
      credit_note_for_invoice_id: creditNoteOf?.invoiceId ?? null,
      credit_note_for_invoice_number: creditNoteOf?.invoiceNumber ?? null,
      // Issued HTML must show the same immutable issuer as its issued PDF, including
      // legacy invoices whose legal_entity_revision_id predates canonical revisions.
      display_issuer_name: frozenInvoice
        ? (frozenLegalEntity?.legalName ?? null)
        : (invoice.canonical_issuer_name ?? invoice.issuer_name),
      display_issuer_address: frozenInvoice
        ? (frozenLegalEntity?.billingAddress ?? null)
        : invoice.canonical_issuer_name
          ? [
              invoice.canonical_address_line1,
              invoice.canonical_address_line2,
              [invoice.canonical_postal_code, invoice.canonical_locality].filter(Boolean).join(' '),
              invoice.canonical_region,
              invoice.canonical_country_code,
            ]
              .filter(Boolean)
              .join('\n')
          : invoice.issuer_address,
      canonical_issuer_address: [
        invoice.canonical_address_line1,
        invoice.canonical_address_line2,
        [invoice.canonical_postal_code, invoice.canonical_locality].filter(Boolean).join(' '),
        invoice.canonical_region,
        invoice.canonical_country_code,
      ]
        .filter(Boolean)
        .join('\n'),
      // Issued invoices show exactly what they carry; a draft never presents a project name
      // or number as its purchase order (audit T11), matching the composer.
      purchase_no:
        (frozenInvoice
          ? (customSnapshot.purchaseNo ?? customSnapshot.purchase_no)
          : (purchaseReferenceOrNull(
              customSnapshot.purchaseNo ?? customSnapshot.purchase_no,
              draftPoIdentity,
            ) ??
            effectivePurchaseReference(
              invoice.po_number_override,
              invoice.project_po_number,
              invoice.client_po_reference,
              draftPoIdentity,
            ))) ?? '—',
      terms_and_instructions: {
        ...(['draft', 'approved'].includes(String(invoice.state ?? ''))
          ? {
              ...presentation.termsAndInstructions,
              pastDueNotice: String(invoice.past_due_notice ?? ''),
            }
          : {}),
        ...(frozenInvoice
          ? typeof customSnapshot.termsAndInstructions === 'object' &&
            customSnapshot.termsAndInstructions !== null
            ? customSnapshot.termsAndInstructions
            : {}
          : draftTermsWithoutStalePayee(
              customSnapshot.termsAndInstructions,
              customSnapshot.draftOnlyOverrides,
            )),
      },
      issuer_settings_version: issuerSettings.version,
      issuer_document_settings: issuerSettings,
      // Issued invoices without the field keep their per-entry rows; drafts default to by worker.
      line_grouping:
        invoiceLineGroupingOf(customSnapshot) ?? (frozenInvoice ? 'detailed' : 'worker'),
      purchase_no_source:
        typeof invoice.po_number_override === 'string' && invoice.po_number_override.trim()
          ? 'billing_stream'
          : 'project',
      company_info: {
        ...(['draft', 'approved'].includes(String(invoice.state ?? ''))
          ? presentation.companyInfo
          : {}),
        ...(typeof customSnapshot.companyInfo === 'object' && customSnapshot.companyInfo !== null
          ? customSnapshot.companyInfo
          : {}),
      },
      ...invoiceBusinessDates(
        !frozenInvoice && invoice.planned_issue_on
          ? { ...customSnapshot, invoiceDate: invoice.planned_issue_on }
          : customSnapshot,
        invoice.created_at,
        invoice.payment_terms_days,
      ),
      invoice_date: frozenInvoice
        ? (customSnapshot.invoiceDate ?? customSnapshot.issueDate ?? invoice.issued_at)
        : invoiceBusinessDates(
            invoice.planned_issue_on
              ? { ...customSnapshot, invoiceDate: invoice.planned_issue_on }
              : customSnapshot,
            invoice.created_at,
            invoice.payment_terms_days,
          ).invoiceDate,
      due_date: frozenInvoice
        ? (customSnapshot.dueAt ?? invoice.due_at)
        : invoiceBusinessDates(
            invoice.planned_issue_on
              ? { ...customSnapshot, invoiceDate: invoice.planned_issue_on }
              : customSnapshot,
            invoice.created_at,
            invoice.payment_terms_days,
          ).dueDate,
      payment_terms_days: frozenInvoice
        ? invoicePresentationObject(customSnapshot.commercial).paymentTermsDays
        : invoiceBusinessDates(customSnapshot, invoice.created_at, invoice.payment_terms_days)
            .paymentTermsDays,
      due_date_override: customSnapshot.dueDateOverride ?? '',
      source_version: invoice.version,
      discount_minor: customSnapshot.discountMinor ?? customSnapshot.discount_minor ?? '0',
    };
    // Values the user set for this draft only are intentional, not stale source settings.
    const draftOnlyOverrides = new Set(
      Array.isArray(customSnapshot.draftOnlyOverrides)
        ? (customSnapshot.draftOnlyOverrides as unknown[]).map(String)
        : [],
    );
    const sourceSettingsChanged =
      ['draft', 'approved'].includes(String(invoice.state)) &&
      (Object.entries(presentation.termsAndInstructions).some(
        ([name, value]) =>
          String(
            enrichedInvoice.terms_and_instructions[
              name as keyof typeof enrichedInvoice.terms_and_instructions
            ] ?? '',
          ) !== value,
      ) ||
        Object.entries(presentation.companyInfo).some(
          ([name, value]) =>
            String(
              enrichedInvoice.company_info[name as keyof typeof enrichedInvoice.company_info] ?? '',
            ) !== value,
        ) ||
        (!draftOnlyOverrides.has('paymentTermsDays') &&
          enrichedInvoice.payment_terms_days !== invoice.payment_terms_days) ||
        (!draftOnlyOverrides.has('purchaseNo') &&
          enrichedInvoice.purchase_no !==
            (effectivePurchaseReference(
              invoice.po_number_override,
              invoice.project_po_number,
              invoice.client_po_reference,
              draftPoIdentity,
            ) ?? '—')) ||
        (!draftOnlyOverrides.has('pastDueNotice') &&
          String(enrichedInvoice.terms_and_instructions.pastDueNotice ?? '') !==
            String(invoice.past_due_notice ?? '')));
    let lines: Record<string, unknown>[] = this.sqlite
      .prepare(
        'SELECT id,line_kind,description,quantity_numerator,quantity_denominator,unit_price_minor,subtotal_minor,source_type,source_id,snapshot_json FROM invoice_line WHERE invoice_id=? ORDER BY rowid',
      )
      .all(invoiceId);
    if (!frozenInvoice) {
      // Inline edits of this draft: its own header texts and line descriptions.
      lines = withLineDescriptions(lines, lineDescriptionsOf(customSnapshot)).map((line) => ({
        ...line,
        line_key: invoiceLineKey(line),
      }));
      const header = presentationOverridesOf(customSnapshot);
      // R3: the office this draft is billed to (draft choice > project) and its recipients.
      const billTo = resolveInvoiceBillTo(this.sqlite, invoiceId);
      Object.assign(enrichedInvoice, {
        bill_to: billTo,
        ...(billTo.officeAddress !== null ? { client_billing_address: billTo.officeAddress } : {}),
        ...(billTo.officeTaxId !== null ? { client_tax_id: billTo.officeTaxId } : {}),
        ...(header.clientName !== undefined
          ? { client_legal_name: header.clientName, client_name: header.clientName }
          : {}),
        ...(header.clientAddress !== undefined
          ? { client_billing_address: header.clientAddress }
          : {}),
        ...(header.projectName !== undefined ? { project_name: header.projectName } : {}),
        ...(header.costCenter !== undefined ? { cost_center_code: header.costCenter } : {}),
        presentation_overrides: header,
      });
    }
    let taxes: Record<string, unknown>[] = this.sqlite
      .prepare(
        'SELECT tc.name,tc.basis_points FROM invoice i JOIN billing_rule br ON br.id=i.billing_rule_id JOIN tax_component tc ON tc.tax_profile_id=br.tax_profile_id WHERE i.id=? ORDER BY tc.calculation_order',
      )
      .all(invoiceId);
    const invoiceOverrides = invoiceOverrideRows(this.sqlite, invoiceId);
    const taxOverride = invoiceOverrides.find((row) => row.target === 'invoice' && row.tax);
    if (!frozenInvoice && taxOverride) {
      // "This invoice only" tax: the draft is priced and shown with the chosen profile.
      const profile = taxOverride.taxProfileId
        ? (this.sqlite.prepare('SELECT name FROM tax_profile WHERE id=?').get(taxOverride.taxProfileId) as
            | { name: string }
            | undefined)
        : undefined;
      Object.assign(enrichedInvoice, { tax_profile_name: profile?.name ?? null });
      taxes = taxOverride.taxProfileId
        ? this.sqlite
            .prepare(
              'SELECT name,basis_points FROM tax_component WHERE tax_profile_id=? ORDER BY calculation_order',
            )
            .all(taxOverride.taxProfileId)
        : [];
    }
    if (frozenInvoice) {
      const frozenClient = invoicePresentationObject(customSnapshot.client);
      const frozenProject = invoicePresentationObject(customSnapshot.project);
      const frozenCalculation = invoicePresentationObject(customSnapshot.calculation);
      Object.assign(enrichedInvoice, {
        client_legal_name: frozenClient.legalName ?? null,
        client_name: frozenClient.legalName ?? null,
        client_number: frozenClient.number ?? null,
        client_billing_address: frozenClient.billingAddress ?? null,
        billing_email: frozenClient.billingEmail ?? null,
        // Invoices issued before client tax IDs existed print none.
        client_tax_id: frozenClient.taxId ?? null,
        project_number: frozenProject.number ?? null,
        project_name: frozenProject.name ?? null,
        project_po_number: frozenProject.poNumber ?? null,
        tax_profile_name: invoicePresentationObject(customSnapshot.taxProfile).name ?? null,
        invoice_template_id: invoicePresentationObject(customSnapshot.template).id ?? 'default',
        currency: frozenCalculation.currency ?? invoice.currency,
        subtotal_minor: frozenCalculation.subtotalMinor ?? invoice.subtotal_minor,
        tax_minor: frozenCalculation.taxMinor ?? invoice.tax_minor,
        total_minor: frozenCalculation.totalMinor ?? invoice.total_minor,
      });
      // Issued lines carry their key too, so the owner can click one to correct it (new version).
      lines = (Array.isArray(customSnapshot.lines) ? (customSnapshot.lines as Record<string, unknown>[]) : []).map(
        (line) => ({ ...line, line_key: invoiceLineKey(line) }),
      );
      taxes = Array.isArray(invoicePresentationObject(customSnapshot.taxProfile).components)
        ? (invoicePresentationObject(customSnapshot.taxProfile).components as Record<
            string,
            unknown
          >[])
        : [];
    }
    const typedLines = lines as Array<{ source_type: string; subtotal_minor: number }>;
    const expenseSubtotal = typedLines
      .filter((line) => line.source_type === 'expense')
      .reduce((sum, line) => sum + BigInt(line.subtotal_minor), 0n);
    const laborSubtotal = typedLines
      .filter((line) => line.source_type !== 'expense')
      .reduce((sum, line) => sum + BigInt(line.subtotal_minor), 0n);
    return {
      invoice: {
        ...enrichedInvoice,
        invoice_overrides: invoiceOverrides,
        source_settings_changed: sourceSettingsChanged,
        labor_subtotal_minor: laborSubtotal.toString(),
        expense_subtotal_minor: expenseSubtotal.toString(),
        has_expense_lines: typedLines.some((line) => line.source_type === 'expense'),
      },
      lines,
      taxes,
    };
  }

  updateInvoiceDraftCustomizations(
    principal: Principal,
    invoiceId: string,
    data: {
      expectedVersion: number;
      expectedBillingRuleVersion?: number;
      invoiceDate?: string;
      dueDate?: string;
      paymentTermsDays?: number;
      expectedProjectVersion?: number;
      expectedIssuerSettingsVersion?: number;
      purchaseNo?: string;
      termsAndInstructions?: Record<string, string>;
      companyInfo?: Record<string, string>;
      discountMinor?: string;
      applyToFutureInvoices?: boolean;
    },
  ) {
    return updateInvoiceDraftDetails(
      this.sqlite,
      principal,
      invoiceId,
      data,
      {
        access: AccessDeniedError,
        conflict: ConflictError,
        validation: ValidationError,
      },
      {
        assertCalculationFresh: (invoice) =>
          this.assertInvoiceBillingRuleFresh(
            {
              id: String(invoice.id),
              billing_rule_id: String(invoice.billing_rule_id),
              snapshot_json:
                typeof invoice.snapshot_json === 'string' ? invoice.snapshot_json : null,
              stream_type: String(invoice.stream_type),
              period_start: String(invoice.period_start),
              period_end: String(invoice.period_end),
            },
            principal,
          ),
        refreshCalculationFingerprint: (invoice) =>
          this.billingCalculationProvenance(
            String(invoice.id),
            String(invoice.billing_rule_id),
            String(invoice.period_start),
            String(invoice.period_end),
            principal,
            undefined,
            readInvoiceCompositionSelection(this.sqlite, String(invoice.id)),
          ).fingerprint,
      },
    );
  }

  /** The project's CP invoice counter: next number and the lowest number the owner may set. */
  projectInvoiceCounter(principal: Principal, projectId: string) {
    this.assertActive(principal);
    if (!['owner_admin', 'finance_admin', 'auditor_read_only'].includes(principal.role))
      throw new AccessDeniedError('Finance role required');
    return projectInvoiceCounter(this.sqlite, projectId);
  }

  /** Owner sets the NNN of the project's next issued invoice (forward, unused numbers only). */
  setProjectInvoiceCounter(
    principal: Principal,
    projectId: string,
    input: Readonly<{ nextSequence: number; reason?: string }>,
  ) {
    return setProjectInvoiceCounter(this.sqlite, principal, projectId, input, {
      access: AccessDeniedError,
      conflict: ConflictError,
      validation: ValidationError,
    });
  }

  /** Owner chooses the number an unissued draft is issued with (empty = automatic). */
  setDraftInvoiceNumber(
    principal: Principal,
    invoiceId: string,
    input: Readonly<{ expectedVersion: number; number: string }>,
  ) {
    return setDraftInvoiceNumber(this.sqlite, principal, invoiceId, input, {
      access: AccessDeniedError,
      conflict: ConflictError,
      validation: ValidationError,
    });
  }

  /** Owner corrects an issued invoice: same number (or a new one), new version (v2, v3 ...). */
  correctIssuedInvoice(principal: Principal, invoiceId: string, input: InvoiceRevisionInput) {
    return correctIssuedInvoice(this.sqlite, principal, invoiceId, input, {
      access: AccessDeniedError,
      conflict: ConflictError,
      validation: ValidationError,
    });
  }

  /** Store the rendered PDF of one invoice version (write-once). */
  recordInvoiceRevisionPdf(
    principal: Principal,
    invoiceId: string,
    revisionNumber: number,
    pdf: Readonly<{ storageKey: string; sha256: string; byteLength: number }>,
  ) {
    this.assertActive(principal);
    return recordInvoiceRevisionPdf(this.sqlite, principal, invoiceId, revisionNumber, pdf, {
      access: AccessDeniedError,
      conflict: ConflictError,
      validation: ValidationError,
    });
  }

  /** The stored document snapshot of one version of an issued invoice (finance read). */
  invoiceVersionSnapshot(principal: Principal, invoiceId: string, revisionNumber: number) {
    this.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    const version = invoiceVersions(this.sqlite, invoiceId).find(
      (entry) => entry.revisionNumber === revisionNumber,
    );
    if (!version) throw new ValidationError('Invoice version not found');
    return {
      revisionNumber: version.revisionNumber,
      invoiceNumber: version.invoiceNumber,
      snapshot: JSON.parse(version.snapshotJson) as Record<string, unknown>,
      pdf: version.pdf,
    };
  }

  /** Inline edit of a draft header text or line description (see invoice-presentation-edit). */
  updateInvoiceDraftPresentation(
    principal: Principal,
    invoiceId: string,
    input: PresentationEditInput,
  ) {
    return updateInvoiceDraftPresentation(this.sqlite, principal, invoiceId, input, {
      access: AccessDeniedError,
      conflict: ConflictError,
      validation: ValidationError,
    });
  }

  /**
   * Inline edit of a draft hours line: the rate and/or the billed hours of that person and
   * category on THIS invoice only (invoice_line_override), then the draft is rebuilt by the
   * billing engine so totals and tax are exact. Time entries and worker pay never change.
   * The draft's own edits (dates, PO, notes, header texts, descriptions) are kept.
   */
  private applyDraftLinePricing(
    line: Record<string, unknown>, edit: { quantity?: string; rateMinor?: string; minutes?: number },
    extra?: { description?: string; snapshot?: Record<string, unknown> },
  ): bigint {
    // Billed minutes (composer row edits) set the hourly quantity exactly: minutes / 60.
    const base = edit.minutes === undefined ? line : { ...line, quantity_numerator: edit.minutes, quantity_denominator: 60 };
    const priced = edit.quantity !== undefined || edit.rateMinor !== undefined || edit.minutes !== undefined;
    const change = priced
      ? correctLine(base, {
          quantity: edit.quantity,
          unitPriceMinor: edit.rateMinor !== undefined
            ? BigInt(edit.rateMinor)
            : edit.minutes !== undefined ? BigInt(String(line.unit_price_minor)) : undefined,
        }, { validation: ValidationError }, true)
      : null;
    if (!change && !extra) return 0n;
    const updated = change?.after ?? line;
    const snapshot = invoicePresentationObject(line.snapshot_json);
    // Keep source unit keys intact so the same worked day or receipt cannot be billed again.
    if (change) snapshot.invoicePricingOverridden = true;
    if (extra?.snapshot) Object.assign(snapshot, extra.snapshot);
    const deltaNet = change?.deltaNet ?? 0n;
    if (snapshot.capApplied && deltaNet > 0n && BigInt(String(updated.subtotal_minor)) > BigInt(String(snapshot.originalSubtotalMinor)))
      throw new ValidationError('The edited line exceeds the amount available under the project cap.');
    if (snapshot.capApplied && change) snapshot.allocatedSubtotalMinor = String(updated.subtotal_minor);
    this.sqlite.prepare(`UPDATE invoice_line
      SET description=?,quantity_numerator=?,quantity_denominator=?,unit_price_minor=?,subtotal_minor=?,
          unit_amount_minor=CASE WHEN unit_amount_minor IS NULL THEN NULL ELSE ? END,
          net_amount_minor=CASE WHEN net_amount_minor IS NULL THEN NULL ELSE ? END,
          gross_amount_minor=CASE WHEN gross_amount_minor IS NULL THEN NULL ELSE ?+COALESCE(tax_amount_minor,tax_minor,0) END,
          snapshot_json=? WHERE id=?`).run(
      extra?.description ?? String(updated.description), Number(updated.quantity_numerator), Number(updated.quantity_denominator),
      BigInt(String(updated.unit_price_minor)), safeInteger(BigInt(String(updated.subtotal_minor))),
      BigInt(String(updated.unit_price_minor)), BigInt(String(updated.subtotal_minor)), BigInt(String(updated.subtotal_minor)),
      JSON.stringify(snapshot), String(line.id),
    );
    return deltaNet;
  }

  /**
   * New invoice row edits (owner request 2026-12-08): the planned changes are written on the
   * freshly priced time lines of draft `invoiceId` exactly like a draft line edit, and each
   * changed line is marked (`rowEdit`) so the printed row groups and reads as edited. Returns
   * the net change and what changed (audit). Tax and the manifest are computed afterwards.
   */
  private applyComposerLineEdits(
    invoiceId: string,
    edits: readonly ResolvedLineEdit[],
  ): { deltaMinor: bigint; changes: Record<string, unknown>[]; edits: ResolvedLineEdit[] } {
    const stored = this.sqlite
      .prepare("SELECT * FROM invoice_line WHERE invoice_id=? AND source_type='time' ORDER BY rowid")
      .all(invoiceId) as Record<string, unknown>[];
    // Per-invoice currency: row keys keep the pre-conversion price (fxKeyLine), so the edits
    // still match after a rate is applied; pricing uses the stored (converted) line.
    const keyed = stored.map((line) => fxKeyLine(line));
    const storedOf = new Map(keyed.map((line, index) => [line, stored[index]!]));
    const lines = keyed;
    let plan: ReturnType<typeof planLineEdits<Record<string, unknown>>>;
    try {
      plan = planLineEdits(lines, edits).map((item) => ({ ...item, line: storedOf.get(item.line) ?? item.line }));
    } catch (error) {
      if (error instanceof InvoiceLineEditValidationError) throw new ValidationError(error.message);
      throw error;
    }
    let deltaMinor = 0n;
    const changes: Record<string, unknown>[] = [];
    for (const item of plan) {
      const snapshot = invoicePresentationObject(item.line.snapshot_json);
      const delta = this.applyDraftLinePricing(
        item.line,
        {
          ...(item.rateMinor !== undefined ? { rateMinor: item.rateMinor.toString() } : {}),
          ...(item.minutes !== undefined ? { minutes: item.minutes } : {}),
        },
        {
          ...(item.description !== undefined ? { description: item.description } : {}),
          snapshot: {
            rowEdit: item.marker,
            ...(item.minutes !== undefined
              ? {
                  commercialBilledMinutes: item.minutes,
                  workedMinutes: Number(snapshot.workedMinutes ?? snapshot.commercialSliceMinutes ?? snapshot.minutes ?? 0),
                }
              : {}),
          },
        },
      );
      deltaMinor += delta;
      changes.push({
        lineId: item.line.id,
        sourceId: item.line.source_id,
        key: item.marker.key,
        before: {
          quantityNumerator: item.line.quantity_numerator,
          quantityDenominator: item.line.quantity_denominator,
          unitPriceMinor: String(item.line.unit_price_minor),
          subtotalMinor: String(item.line.subtotal_minor),
        },
        deltaMinor: delta.toString(),
      });
    }
    return { deltaMinor, changes, edits: appliedComposerLineEdits(plan) };
  }

  editDraftInvoiceLine(
    principal: Principal, invoiceId: string,
    input: { expectedVersion: number; lineId: string; description?: string; quantity?: string; rateMinor?: string },
  ): { id: string } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    return this.transaction(() => {
      const invoice = this.sqlite.prepare(`SELECT i.state,i.version,i.invoice_number,i.issued_at,i.snapshot_json,
          i.currency,i.stream_type,i.subtotal_minor,i.tax_minor,i.total_minor,br.tax_profile_id,p.billing_model,p.id project_id,p.po_cap_minor
        FROM invoice i JOIN project p ON p.id=i.project_id LEFT JOIN billing_rule br ON br.id=i.billing_rule_id
        WHERE i.id=?`).get(invoiceId);
      if (!invoice) throw new ValidationError('Invoice not found.');
      if (invoice.state !== 'draft' || invoice.invoice_number || invoice.issued_at || invoice.version !== input.expectedVersion)
        throw new ConflictError('Invoice changed. Reload before editing.');
      const line = this.sqlite.prepare('SELECT * FROM invoice_line WHERE invoice_id=? AND id=?').get(invoiceId, input.lineId);
      if (!line) throw new ValidationError('This line is no longer on the invoice.');
      if (input.rateMinor !== undefined && !/^-?\d{1,14}$/u.test(input.rateMinor)) throw new ValidationError('Enter a valid unit price.');
      const draft = invoicePresentationObject(invoice.snapshot_json);
      const key = invoiceLineKey(line);
      const numeric = input.quantity !== undefined || input.rateMinor !== undefined;
      if (input.description !== undefined) {
        const description = input.description.trim();
        if (!description || description.length > 500) throw new ValidationError('Enter a description of 1 to 500 characters.');
        draft.lineDescriptions = { ...lineDescriptionsOf(draft), [key]: description };
      }
      if (!numeric && input.description === undefined) return { id: invoiceId };
      let deltaNet = 0n, deltaTax = 0n;
      // The tax rules of the edited draft (per-invoice currency: also its functional tax).
      let lineTaxComponents: Array<{ basisPoints: number; compound: boolean }> | null = null;
      if (numeric) {
        const edits = (draft.linePricing ?? {}) as Record<string, { quantity?: string; rateMinor?: string; currency?: string }>;
        const update = {
          ...(input.quantity === undefined ? {} : { quantity: input.quantity }),
          ...(input.rateMinor === undefined ? {} : { rateMinor: input.rateMinor }),
        };
        deltaNet = this.applyDraftLinePricing(line, update);
        // The rate is in this draft's (document) currency: a rebuild in another currency drops it.
        const stored = input.rateMinor === undefined ? update : { ...update, currency: String(invoice.currency) };
        if (deltaNet > 0n && invoice.billing_model === 'capped_tm' && invoice.po_cap_minor != null) {
          const committed = this.sqlite.prepare(`SELECT CAST(COALESCE(SUM(${invoiceFunctionalSubtotalSql()}),0) AS TEXT) amount FROM invoice
            WHERE project_id=? AND state IN ('draft','approved','issued','sent','partially_paid','paid','overdue')`).get(String(invoice.project_id))!;
          // The cap is in the project currency: a document-currency change is converted back.
          const invoiceFx = invoiceSnapshotFx(invoice.snapshot_json);
          const functionalDelta = invoiceFx ? functionalMinor(deltaNet, invoiceFx) : deltaNet;
          if (BigInt(String(committed.amount)) + functionalDelta > BigInt(String(invoice.po_cap_minor)))
            throw new ValidationError('The edited invoice exceeds the remaining project cap.');
        }
        draft.linePricing = { ...edits, [key]: { ...edits[key], ...stored } };
        if (invoice.stream_type !== 'adjustment' && invoice.stream_type !== SUPPLIER_RECOVERY_STREAM) {
          const tax = loadInvoiceOverrides(this.sqlite, invoiceId)?.tax;
          const profileId = tax ? tax.mode === 'profile' ? tax.taxProfileId : null : invoice.tax_profile_id;
          const components = this.sqlite.prepare('SELECT basis_points,compound FROM tax_component WHERE tax_profile_id=? ORDER BY calculation_order,id').all(profileId ?? null);
          lineTaxComponents = components.map((component) => ({ basisPoints: Number(component.basis_points), compound: component.compound === 1 }));
          const recomputed = this.allocateInvoiceHoursTax(invoiceId, invoice.currency as Currency, lineTaxComponents);
          deltaTax = recomputed.minorUnits - BigInt(String(invoice.tax_minor));
        }
        this.rebuildInvoiceCommercialManifest(invoiceId,
          invoice.stream_type === 'adjustment' || invoice.stream_type === SUPPLIER_RECOVERY_STREAM
            ? invoice.stream_type : String(invoice.billing_model), now());
      }
      const newTotal = BigInt(String(invoice.total_minor)) + deltaNet + deltaTax;
      if (invoice.stream_type === 'adjustment' && numeric) {
        const original = this.sqlite.prepare(`SELECT i.id,i.total_minor,a.adjustment_type FROM invoice_adjustment a
          JOIN invoice i ON i.id=a.original_invoice_id WHERE a.adjustment_invoice_id=?`).get(invoiceId);
        if (!original || (original.adjustment_type === 'credit' && newTotal >= 0n) ||
            (original.adjustment_type === 'debit' && newTotal <= 0n))
          throw new ValidationError('The amount must match the adjustment type.');
        if (newTotal < 0n) {
          const prior = this.sqlite.prepare(`SELECT CAST(COALESCE(SUM(i.total_minor),0) AS TEXT) amount FROM invoice_adjustment a
            JOIN invoice i ON i.id=a.adjustment_invoice_id WHERE a.original_invoice_id=? AND i.id<>? AND i.total_minor<0 AND i.state<>'void'`)
            .get(String(original.id), invoiceId)!;
          if (-newTotal - BigInt(String(prior.amount)) > BigInt(String(original.total_minor)))
            throw new ValidationError('Cumulative credit adjustments exceed original invoice gross.');
        }
      }
      if (newTotal < 0n && invoice.stream_type !== 'adjustment')
        throw new ValidationError('The invoice total cannot be negative.');
      // Per-invoice currency: keep the functional totals of the draft exact after the edit.
      const editedFx = numeric ? invoiceSnapshotFx(invoice.snapshot_json) : null;
      if (editedFx) {
        const functionalSubtotal = finalizeInvoiceFxLines(this.sqlite, invoiceId, editedFx);
        const taxNow = BigInt(String(invoice.tax_minor)) + deltaTax;
        const functionalTax = lineTaxComponents
          ? invoiceFxFunctionalTaxOfDraft(this.sqlite, invoiceId, editedFx, lineTaxComponents, taxNow)
          : taxNow === 0n ? 0n : functionalMinor(taxNow, editedFx);
        draft.fx = {
          ...editedFx,
          functionalSubtotalMinor: functionalSubtotal.toString(),
          functionalTaxMinor: functionalTax.toString(),
          functionalTotalMinor: (functionalSubtotal + functionalTax).toString(),
        };
      }
      this.sqlite.prepare(`UPDATE invoice SET snapshot_json=?,subtotal_minor=subtotal_minor+?,tax_minor=tax_minor+?,
        total_minor=total_minor+?,updated_at=?,version=version+1 WHERE id=?`).run(
        JSON.stringify(draft), deltaNet, deltaTax, deltaNet + deltaTax, now(), invoiceId,
      );
      this.audit(principal, 'invoice.draft_details_update', 'invoice', invoiceId, {
        field: 'line', lineId: input.lineId, sourceType: line.source_type, sourceId: line.source_id,
        before: { description: lineDescriptionsOf(invoicePresentationObject(invoice.snapshot_json))[key] ?? line.description,
          quantityNumerator: line.quantity_numerator, quantityDenominator: line.quantity_denominator, unitPriceMinor: String(line.unit_price_minor), subtotalMinor: String(line.subtotal_minor) },
        after: { ...input, subtotalMinor: String(BigInt(String(line.subtotal_minor)) + deltaNet), taxDeltaMinor: String(deltaTax) },
      });
      return { id: invoiceId };
    });
  }

  updateInvoiceDraftLine(
    principal: Principal,
    invoiceId: string,
    input: { expectedVersion: number; lineId: string; rateMinor?: string; billedMinutes?: number },
  ): { id: string } {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    if (input.rateMinor === undefined && input.billedMinutes === undefined)
      throw new ValidationError('Enter the new rate or hours.');
    if (input.rateMinor !== undefined && !/^\d{1,12}$/u.test(input.rateMinor))
      throw new ValidationError('Enter the rate as an amount, for example 85.00.');
    if (
      input.billedMinutes !== undefined &&
      (!Number.isSafeInteger(input.billedMinutes) || input.billedMinutes < 0)
    )
      throw new ValidationError('Hours must be zero or more.');
    return this.transaction(() => {
      const invoice = this.sqlite
        .prepare('SELECT id,state,version,snapshot_json,invoice_number,issued_at FROM invoice WHERE id=?')
        .get(invoiceId) as
        | {
            id: string;
            state: string;
            version: number;
            snapshot_json: string | null;
            invoice_number: string | null;
            issued_at: string | null;
          }
        | undefined;
      if (!invoice) throw new ValidationError('Invoice not found');
      if (invoice.state !== 'draft' || invoice.invoice_number || invoice.issued_at)
        throw new ConflictError(
          'Only an unissued Draft can be edited. Issued invoices are corrected with a credit note or a replacement.',
        );
      if (Number(invoice.version) !== input.expectedVersion)
        throw new ConflictError('Invoice changed. Reload before editing.');
      const lines = this.sqlite
        .prepare(
          `SELECT id,source_type,source_id,description,CAST(unit_price_minor AS TEXT) unit_price_minor,
                  quantity_numerator,quantity_denominator,snapshot_json FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
        )
        .all(invoiceId) as Array<{
        id: string;
        source_type: string;
        source_id: string;
        description: string;
        unit_price_minor: string;
        quantity_numerator: number;
        quantity_denominator: number;
        snapshot_json: string | null;
      }>;
      const parse = (json: string | null) => {
        try {
          return JSON.parse(json ?? '{}') as Record<string, unknown>;
        } catch {
          return {};
        }
      };
      const line = lines.find((row) => row.id === input.lineId);
      const lineSnapshot = parse(line?.snapshot_json ?? null);
      const workerId = typeof lineSnapshot.worker_id === 'string' ? lineSnapshot.worker_id : '';
      if (!line || line.source_type !== 'time' || !workerId)
        throw new ValidationError(
          'Only hours lines can change rate or hours here. Edit expenses in Expenses.',
        );
      const keyOf = (snapshot: Record<string, unknown>) => {
        const commercial = String(snapshot.commercialCategory ?? snapshot.category ?? '');
        return commercial ? billedHoursKey(String(snapshot.category ?? ''), commercial) : null;
      };
      const category = keyOf(lineSnapshot);
      const sameGroup = lines.filter((row) => {
        if (row.source_type !== 'time') return false;
        const snapshot = parse(row.snapshot_json);
        return snapshot.worker_id === workerId && keyOf(snapshot) === category;
      });
      const minutesOf = (row: { quantity_numerator: number; quantity_denominator: number }) =>
        Math.round((Number(row.quantity_numerator) * 60) / Math.max(1, Number(row.quantity_denominator)));
      const existing = loadInvoiceOverrides(this.sqlite, invoiceId);
      const current = existing?.people.find(
        (person) => person.workerId === workerId && person.category === category,
      );
      let billedMinutes = current?.billedMinutes ?? null;
      if (input.billedMinutes !== undefined) {
        const others = sameGroup
          .filter((row) => row.id !== line.id)
          .reduce((sum, row) => sum + minutesOf(row), 0);
        billedMinutes = others + input.billedMinutes;
      }
      const rateMinor = input.rateMinor ?? (current?.rateMinor != null ? String(current.rateMinor) : null);
      // A New invoice row edit of these lines gives way to this change (it would otherwise be
      // applied again on top of it): a new rate takes the lines out of the row edit, keeping the
      // hours they bill now; new hours drop only their pinned hours.
      const rateChanged = input.rateMinor !== undefined;
      const hoursChanged = input.billedMinutes !== undefined;
      if (rateChanged && billedMinutes === null && sameGroup.some((row) => lineRowEdit(row)?.billedMinutes !== undefined))
        billedMinutes = sameGroup.reduce((sum, row) => sum + minutesOf(row), 0);
      const composerLines = existing?.lines?.length
        ? rebaseLineEdits(lines, existing.lines, sameGroup, { rate: rateChanged, hours: hoursChanged })
        : [];
      const people = [
        ...(existing?.people ?? [])
          .filter((person) => !(person.workerId === workerId && person.category === category))
          .map((person) => ({
            workerId: person.workerId,
            category: person.category,
            rateMinor: person.rateMinor === null ? null : String(person.rateMinor),
            billedMinutes: person.billedMinutes,
            reason: person.reason,
          })),
        {
          workerId,
          category,
          rateMinor,
          billedMinutes,
          reason: 'Edited on the invoice',
        },
      ];
      const kept = invoicePresentationObject(invoice.snapshot_json);
      const result = this.withInvoiceOverrides(
        {
          people,
          tax: existing?.tax ?? null,
          purchaseNo: existing?.purchaseNo ?? null,
          extras: (existing?.extras ?? []).map((item) => ({
            workerId: item.workerId,
            itemKind: item.itemKind,
            itemName: item.itemName,
            addUnits: item.addUnits,
            removeUnits: item.removeUnits,
            addQuantity: item.addQuantity ?? null,
            removeQuantity: item.removeQuantity ?? null,
            reason: item.reason,
          })),
          // Rows edited on New invoice stay edited (except what this change replaces).
          ...(composerLines.length ? { lines: describeLineEdits(composerLines) } : {}),
        },
        () => this.refreshInvoiceDraft(principal, invoiceId, input.expectedVersion),
      );
      // Carry the draft's own edits over to the rebuilt draft.
      const rebuilt = this.sqlite
        .prepare('SELECT snapshot_json FROM invoice WHERE id=? AND state=\'draft\'')
        .get(result.id) as { snapshot_json: string | null } | undefined;
      if (rebuilt) {
        const fresh = invoicePresentationObject(rebuilt.snapshot_json);
        const draftOnly = new Set(
          Array.isArray(kept.draftOnlyOverrides) ? (kept.draftOnlyOverrides as string[]) : [],
        );
        const merged: Record<string, unknown> = { ...fresh };
        for (const key of ['presentationOverrides', 'lineDescriptions', 'dueDateOverride', 'lineGrouping', 'billTo', ...INVOICE_SNAPSHOT_PRESENTATION_KEYS])
          if (kept[key] !== undefined) merged[key] = kept[key];
        if (kept.invoiceDate !== undefined) merged.invoiceDate = kept.invoiceDate;
        if (draftOnly.has('purchaseNo')) merged.purchaseNo = kept.purchaseNo;
        if (draftOnly.has('paymentTermsDays')) merged.paymentTermsDays = kept.paymentTermsDays;
        if (draftOnly.has('pastDueNotice'))
          merged.termsAndInstructions = {
            ...invoicePresentationObject(fresh.termsAndInstructions),
            pastDueNotice: invoicePresentationObject(kept.termsAndInstructions).pastDueNotice,
          };
        if (draftOnly.size)
          merged.draftOnlyOverrides = [
            ...new Set([
              ...draftOnly,
              ...(Array.isArray(fresh.draftOnlyOverrides) ? (fresh.draftOnlyOverrides as string[]) : []),
            ]),
          ].sort();
        this.sqlite
          .prepare(
            "UPDATE invoice SET snapshot_json=?,updated_at=?,version=version+1 WHERE id=? AND state='draft'",
          )
          .run(JSON.stringify(merged), now(), result.id);
      }
      this.audit(principal, 'invoice.draft_details_update', 'invoice', result.id, {
        field: 'line',
        lineId: input.lineId,
        workerId,
        category,
        before: { rateMinor: current?.rateMinor?.toString() ?? null, billedMinutes: current?.billedMinutes ?? null },
        after: { rateMinor, billedMinutes },
        previousInvoiceId: invoiceId,
      });
      return result;
    });
  }

  listOwnReports(principal: Principal) {
    this.assertReadable(principal);
    const dailyValues: string[] = [];
    const technicalValues: string[] = [];
    const dailyConditions: string[] = [];
    const technicalConditions: string[] = [];
    let dailyWithClause = '';
    let technicalWithClause = '';
    if (principal.role === 'worker') {
      const instant = new Date();
      // T19: own reports stay listed for the days the assignment covered.
      const dailyScope = workerOperationalProjectScope(this.sqlite, principal, 'daily', instant, {
        ownHistory: true,
      });
      const technicalScope = workerOperationalProjectScope(
        this.sqlite,
        principal,
        'technical',
        instant,
        { ownHistory: true },
      );
      dailyWithClause = dailyScope.withClause;
      technicalWithClause = technicalScope.withClause;
      dailyConditions.push(dailyScope.predicate);
      dailyValues.push(...dailyScope.parameters);
      technicalConditions.push(technicalScope.predicate);
      technicalValues.push(...technicalScope.parameters);
      dailyConditions.push('d.worker_id=?');
      dailyValues.push(principal.userId);
      technicalConditions.push('t.author_id=?');
      technicalValues.push(principal.userId);
      dailyConditions.push(
        "EXISTS (SELECT 1 FROM project_member pm_scope WHERE pm_scope.project_id=d.project_id AND pm_scope.user_id=? AND (pm_scope.status='active' OR (pm_scope.status='inactive' AND pm_scope.ends_on IS NOT NULL)) AND pm_scope.starts_on<=d.work_date AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=d.work_date))",
      );
      dailyValues.push(principal.userId);
      technicalConditions.push(
        "EXISTS (SELECT 1 FROM project_member pm_scope WHERE pm_scope.project_id=t.project_id AND pm_scope.user_id=? AND (pm_scope.status='active' OR (pm_scope.status='inactive' AND pm_scope.ends_on IS NOT NULL)) AND pm_scope.starts_on<=t.report_date AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=t.report_date))",
      );
      technicalValues.push(principal.userId);
    } else if (principal.role === 'project_manager') {
      const ids = [...principal.projectIds];
      if (!ids.length) return [];
      const placeholders = ids.map(() => '?').join(',');
      dailyConditions.push(`d.project_id IN (${placeholders})`);
      technicalConditions.push(`t.project_id IN (${placeholders})`);
      dailyValues.push(...ids);
      technicalValues.push(...ids);
      dailyConditions.push(
        "EXISTS (SELECT 1 FROM project_member pm_scope WHERE pm_scope.project_id=d.project_id AND pm_scope.user_id=? AND pm_scope.status='active' AND pm_scope.starts_on<=d.work_date AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=d.work_date) AND pm_scope.starts_on<=? AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=?))",
      );
      dailyValues.push(principal.userId, today(), today());
      technicalConditions.push(
        "EXISTS (SELECT 1 FROM project_member pm_scope WHERE pm_scope.project_id=t.project_id AND pm_scope.user_id=? AND pm_scope.status='active' AND pm_scope.starts_on<=t.report_date AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=t.report_date) AND pm_scope.starts_on<=? AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=?))",
      );
      technicalValues.push(principal.userId, today(), today());
    }
    const daily = this.sqlite
      .prepare(
        `${dailyWithClause} SELECT 'daily' type,d.id,d.project_id,d.worker_id,d.work_date date,d.summary title,d.approval_state,d.version,
                d.safety_related,p.project_number,p.name project_name,u.name author_name,u.email author_email,
                COALESCE(creator.name,u.name) created_by_name,COALESCE(creator.email,u.email) created_by_email,
                reviewer.name reviewed_by_name,c.display_name client_name
         FROM daily_report d JOIN project p ON p.id=d.project_id JOIN user u ON u.id=d.worker_id JOIN client c ON c.id=p.client_id
         LEFT JOIN user reviewer ON reviewer.id=d.reviewed_by
         LEFT JOIN audit_event created_event ON created_event.id=(
           SELECT ae.id FROM audit_event ae WHERE ae.entity_type='daily_report' AND ae.entity_id=d.id
             AND ae.action='daily_report.create' ORDER BY ae.occurred_at,ae.id LIMIT 1
         )
         LEFT JOIN user creator ON creator.id=created_event.actor_id
         ${dailyConditions.length ? `WHERE ${dailyConditions.join(' AND ')}` : ''}
         ORDER BY d.work_date DESC,d.id DESC`,
      )
      .all(...dailyValues) as Array<Record<string, unknown>>;
    const technical = this.sqlite
      .prepare(
        `${technicalWithClause} SELECT 'technical' type,t.id,t.project_id,t.author_id worker_id,t.report_date date,t.system_name title,t.approval_state,
                t.version,t.safety_related,p.project_number,p.name project_name,u.name author_name,u.email author_email,
                COALESCE(creator.name,u.name) created_by_name,COALESCE(creator.email,u.email) created_by_email,
                reviewer.name reviewed_by_name,c.display_name client_name
         FROM technical_report t JOIN project p ON p.id=t.project_id JOIN user u ON u.id=t.author_id JOIN client c ON c.id=p.client_id
         LEFT JOIN user reviewer ON reviewer.id=t.reviewed_by
         LEFT JOIN audit_event created_event ON created_event.id=(
           SELECT ae.id FROM audit_event ae WHERE ae.entity_type='technical_report' AND ae.entity_id=t.id
             AND ae.action='technical_report.create' ORDER BY ae.occurred_at,ae.id LIMIT 1
         )
         LEFT JOIN user creator ON creator.id=created_event.actor_id
         ${technicalConditions.length ? `WHERE ${technicalConditions.join(' AND ')}` : ''}
         ORDER BY date DESC,t.id DESC`,
      )
      .all(...technicalValues) as Array<Record<string, unknown>>;
    return [...daily, ...technical]
      .filter(
        (row) =>
          principal.role === 'worker' ||
          !isSupplierCoordinator(this.sqlite, principal.userId) ||
          this.hasEffectiveProjectObjectAccess(principal, String(row.project_id), String(row.date)),
      )
      .sort((left, right) => String(right.date).localeCompare(String(left.date)));
  }

  listPlanning(principal: Principal) {
    return this.planning.listPlanning(principal);
  }

  /**
   * One page of the inbox for scale: unread first, newest first, with SQL
   * counts. Rows use the same authorized projection as listNotifications.
   */
  listNotificationPage(
    principal: Principal,
    options: Readonly<{ unreadOnly?: boolean; page?: number; pageSize?: number }> = {},
  ) {
    const pageSize = Math.max(1, Math.min(100, Math.trunc(options.pageSize ?? 25)));
    this.resolveOwnStaleNotifications(principal);
    const counts = this.sqlite
      .prepare(
        'SELECT COUNT(*) total, COALESCE(SUM(read_at IS NULL),0) unread FROM notification WHERE user_id=?',
      )
      .get(principal.userId) as { total: number; unread: number };
    const total = Number(options.unreadOnly ? counts.unread : counts.total);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pages, Math.max(1, Math.trunc(options.page ?? 1) || 1));
    const rows = this.listNotifications(principal, {
      unreadFirst: true,
      unreadOnly: options.unreadOnly === true,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
    return {
      rows,
      total,
      all: Number(counts.total),
      unread: Number(counts.unread),
      page,
      pages,
      pageSize,
    };
  }

  /**
   * Reminders and approval requests that no longer ask for anything (time was
   * sent, the record was reviewed or removed) are marked read before counting,
   * so the inbox and the bell badge only count what still needs the person.
   */
  private resolveOwnStaleNotifications(principal: Principal): void {
    new NotificationRepository({
      sqlite: this.sqlite,
      transaction: <T>(work: () => T): T => this.transaction(work),
      now,
    }).resolveStaleNotifications(now(), principal.userId);
  }

  /** Unread count for the bell badge (same resolution as the inbox). */
  countUnreadNotifications(principal: Principal): number {
    this.assertReadable(principal);
    this.resolveOwnStaleNotifications(principal);
    const row = this.sqlite
      .prepare('SELECT COUNT(*) unread FROM notification WHERE user_id=? AND read_at IS NULL')
      .get(principal.userId) as { unread: number };
    return Number(row.unread);
  }

  /** One notification of the signed-in person, with the inbox projection. */
  getNotification(principal: Principal, notificationId: string) {
    return this.listNotifications(principal, { id: notificationId, limit: 1 })[0];
  }

  /** Marks every unread notification of the signed-in person as read. */
  markAllNotificationsRead(principal: Principal): number {
    this.assertActive(principal);
    return Number(
      this.sqlite
        .prepare('UPDATE notification SET read_at=? WHERE user_id=? AND read_at IS NULL')
        .run(now(), principal.userId).changes,
    );
  }

  listNotifications(
    principal: Principal,
    options: Readonly<{
      unreadFirst?: boolean;
      unreadOnly?: boolean;
      limit?: number;
      offset?: number;
      id?: string;
    }> = {},
  ) {
    this.assertReadable(principal);
    const persistedRole = this.sqlite
      .prepare('SELECT role FROM user WHERE id=?')
      .get(principal.userId) as { role: string } | undefined;
    if (persistedRole?.role !== principal.role)
      throw new AccessDeniedError('Authenticated role changed; sign in again');
    const workerScope =
      principal.role === 'worker'
        ? workerOperationalProjectScope(this.sqlite, principal, 'notification')
        : null;
    const notificationRepository = new NotificationRepository({
      sqlite: this.sqlite,
      transaction: <T>(work: () => T): T => this.transaction(work),
      now,
    });
    const notifications = this.sqlite
      .prepare(
        `SELECT id,kind,subject_id,read_at,created_at FROM notification
          WHERE user_id=?${options.unreadOnly ? ' AND read_at IS NULL' : ''}${options.id === undefined ? '' : ' AND id=?'}
          ORDER BY ${options.unreadFirst ? '(read_at IS NULL) DESC,' : ''}created_at DESC${options.unreadFirst ? ',id DESC' : ''}
          LIMIT ? OFFSET ?`,
      )
      .all(
        principal.userId,
        ...(options.id === undefined ? [] : [options.id]),
        Math.max(1, Math.min(100, Math.trunc(options.limit ?? 50))),
        Math.max(0, Math.trunc(options.offset ?? 0)),
      );
    return notifications.map((notification) => {
      const row = notification as {
        id: string;
        kind: string;
        subject_id: string;
        read_at: string | null;
        created_at: string;
      };
      if (row.kind === 'digital_work_followup')
        return digitalWorkNotification(this.sqlite, principal, row, now());
      // R5: typed messages (recipient only) and direct back-office changes (owner only).
      if (row.kind === 'worker_message')
        return workerMessageNotificationView(this.sqlite, principal, row);
      if (row.kind === 'back_office_change')
        return backOfficeChangeNotificationView(this.sqlite, principal, row);
      // Open point 22: a project manager's approvals (owner only, batch grouped).
      if (row.kind === 'pm_approval') return pmApprovalNotificationView(this.sqlite, principal, row);
      const view = notificationRepository.notificationView(row.kind, row.subject_id);
      if (row.kind === 'issuer_payee_changed') {
        // D1 security notice (owner only): its source is the issuing company, not a
        // project record, so it never reads as "record no longer available".
        const entity =
          principal.role === 'owner_admin' && view.sourceId
            ? (this.sqlite
                .prepare('SELECT id,code,legal_name name FROM legal_entity WHERE id=?')
                .get(view.sourceId) as { id: string; code: string; name: string } | undefined)
            : undefined;
        const change = entity
          ? (this.sqlite
              .prepare(
                `SELECT ae.details_json,u.name actor_name FROM audit_event ae
                   LEFT JOIN user u ON u.id=ae.actor_id
                  WHERE ae.entity_type='issuer_document_settings' AND ae.entity_id=?
                    AND ae.action='issuer_document_settings.update' AND ae.occurred_at<=?
                  ORDER BY ae.occurred_at DESC,ae.id DESC LIMIT 1`,
              )
              // The notice subject is "<legal entity>:<currency>:v<version>".
              .get(row.subject_id.split(':').slice(0, 2).join(':'), row.created_at) as
              | { details_json: string | null; actor_name: string | null }
              | undefined)
          : undefined;
        let payeeFields: string[] = [];
        try {
          const details = JSON.parse(change?.details_json ?? '{}') as { payeeChanged?: unknown };
          if (Array.isArray(details.payeeChanged))
            payeeFields = details.payeeChanged.filter(
              (field): field is string => typeof field === 'string',
            );
        } catch {
          payeeFields = [];
        }
        return {
          ...row,
          kind: entity ? row.kind : 'workspace_activity',
          source_unavailable: !entity,
          person_name: null,
          subject_id: entity ? row.subject_id : null,
          source_id: entity?.id ?? null,
          target: entity ? view.target : null,
          title: entity ? view.title : 'J&A Automation notification',
          actor_name: change?.actor_name ?? null,
          changed_fields: payeeFields,
          project_id: null,
          project_number: null,
          project_name: null,
          record_date: entity ? row.created_at.slice(0, 10) : null,
          record_title: entity ? `${entity.code} · ${entity.name}` : null,
        };
      }
      const audit = this.sqlite
        .prepare(
          `SELECT ae.action,ae.details_json,ae.occurred_at,u.name actor_name
           FROM audit_event ae LEFT JOIN user u ON u.id=ae.actor_id
           WHERE ae.entity_type IN ('daily_report','technical_report') AND ae.entity_id=?
             AND ae.action LIKE 'report.%update'
           ORDER BY ae.occurred_at DESC,ae.id DESC LIMIT 1`,
        )
        .get(view.sourceId ?? '') as
        | { action: string; details_json: string; occurred_at: string; actor_name: string | null }
        | undefined;
      const source = this.sqlite
        .prepare(
          `SELECT t.project_id,t.worker_id owner_id,t.work_date date,t.activity_summary title,
                  p.project_number,p.name project_name
             FROM time_entry t JOIN project p ON p.id=t.project_id WHERE t.id=?
           UNION ALL
           SELECT e.project_id,e.worker_id,e.spent_on,e.description,p.project_number,p.name
             FROM expense e JOIN project p ON p.id=e.project_id WHERE e.id=?
           UNION ALL
           SELECT d.project_id,d.worker_id,d.work_date,d.summary,p.project_number,p.name
             FROM daily_report d JOIN project p ON p.id=d.project_id WHERE d.id=?
           UNION ALL
           SELECT t.project_id,t.author_id,COALESCE(t.report_date,substr(t.created_at,1,10)),
                  t.change_summary,p.project_number,p.name
             FROM technical_report t JOIN project p ON p.id=t.project_id WHERE t.id=?
           UNION ALL
           SELECT tc.project_id,tc.author_id,substr(tc.created_at,1,10),tc.component,
                  p.project_number,p.name
             FROM technical_change tc JOIN project p ON p.id=tc.project_id WHERE tc.id=?
           UNION ALL
           SELECT r.project_id,NULL,r.period_start,r.report_type,p.project_number,p.name
             FROM period_report r JOIN project p ON p.id=r.project_id WHERE r.id=?
           UNION ALL
           SELECT i.project_id,NULL,substr(COALESCE(i.due_at,i.issued_at,i.created_at),1,10),
                  COALESCE(i.invoice_number,i.id),p.project_number,p.name
             FROM invoice i JOIN project p ON p.id=i.project_id WHERE i.id=?
           UNION ALL
           SELECT br.project_id,NULL,bp.period_start,bp.state,p.project_number,p.name
             FROM billing_period bp
             JOIN billing_rule br ON br.id=bp.billing_rule_id
             JOIN project p ON p.id=br.project_id WHERE bp.id=?
           UNION ALL
           SELECT p.id,NULL,substr(COALESCE(p.start_date,p.created_at),1,10),p.name,
                  p.project_number,p.name
             FROM project p WHERE p.id=?
           UNION ALL
           SELECT cs.project_id,cs.worker_id,cs.period_start,'Worker settlement',
                  p.project_number,p.name
             FROM compensation_settlement cs JOIN project p ON p.id=cs.project_id WHERE cs.id=?
           LIMIT 1`,
        )
        .get(...Array.from({ length: 10 }, () => view.sourceId ?? '')) as
        | {
            project_id: string;
            owner_id: string | null;
            date: string;
            title: string;
            project_number: string;
            project_name: string;
          }
        | undefined;
      // A crew chief who recorded a crew member's time or expense is told when
      // it comes back (returned or rejected) and may open it from the inbox.
      const recordedBy = (() => {
        if (!source || !view.sourceId) return null;
        const recorder = /_(time|expense)$/u.exec(row.kind)?.[1];
        if (!recorder || !/^approval_(?:returned|rejected)_/u.test(row.kind)) return null;
        const found = this.sqlite
          .prepare(
            recorder === 'time'
              ? 'SELECT recorded_by_user_id id,grant_id grantId FROM crew_time_entry_recorder WHERE time_entry_id=?'
              : 'SELECT recorded_by_user_id id,grant_id grantId FROM crew_expense_recorder WHERE expense_id=?',
          )
          .get(view.sourceId) as { id: string; grantId: string } | undefined;
        if (!found || found.id !== principal.userId || principal.role !== 'worker') return null;
        // Least privilege after a revoke: the former chief keeps the notice
        // itself, but the crew member's record opens only while the same
        // delegation is still live (same rule as Crew hours and expenses).
        if (!source.owner_id || !source.project_id || !source.date) return null;
        try {
          const live = new CrewLeaderRepository(this.sqlite).authorizeDelegatedOperationalEntry(
            principal,
            source.owner_id,
            source.project_id,
            source.date,
          );
          return live.grantId === found.grantId ? found.id : null;
        } catch (caught) {
          if (caught instanceof AccessDeniedError || caught instanceof ValidationError)
            return null;
          throw caught;
        }
      })();
      const kindVisibleToRole =
        !(
          [
            'invoice_overdue',
            'period_ready',
            'period_blocked',
            'budget_exception',
            'cap_exception',
          ].includes(row.kind) &&
          !['owner_admin', 'finance_admin', 'auditor_read_only'].includes(principal.role)
        ) &&
        !(
          ['settlement_status_changed', 'worker_payment_status'].includes(row.kind) &&
          principal.role === 'project_manager'
        );
      const sourceAuthorized = (() => {
        const financeOnly = [
          'invoice_overdue',
          'period_ready',
          'period_blocked',
          'budget_exception',
          'cap_exception',
        ].includes(row.kind);
        if (
          financeOnly &&
          !['owner_admin', 'finance_admin', 'auditor_read_only'].includes(principal.role)
        )
          return false;
        if (
          ['settlement_status_changed', 'worker_payment_status'].includes(row.kind) &&
          principal.role === 'project_manager'
        )
          return false;
        if (!source) return false;
        if (
          principal.role === 'owner_admin' ||
          principal.role === 'finance_admin' ||
          principal.role === 'auditor_read_only'
        )
          return true;
        const current = today();
        const projectNotice = [
          'missing_time',
          'assignment_published',
          'budget_exception',
          'cap_exception',
        ].includes(row.kind);
        if (workerScope) {
          const objectDate = projectNotice ? null : source.date || null;
          const membership = this.sqlite
            .prepare(
              `${workerScope.withClause},notification_source(record_date) AS (VALUES (?))
               SELECT 1 FROM project p
               WHERE ${workerScope.predicate} AND p.id=?
                 AND EXISTS (
                   SELECT 1 FROM project_member pm
                   JOIN current_project_days scope_day ON scope_day.timezone=p.timezone
                   WHERE pm.project_id=p.id AND pm.user_id=? AND pm.status='active'
                     AND pm.starts_on<=COALESCE((SELECT record_date FROM notification_source),scope_day.local_today)
                     AND (pm.ends_on IS NULL OR pm.ends_on>=COALESCE((SELECT record_date FROM notification_source),scope_day.local_today))
                 ) LIMIT 1`,
            )
            .get(
              ...workerScope.withParameters,
              objectDate,
              ...workerScope.predicateParameters,
              source.project_id,
              principal.userId,
            );
          return (
            Boolean(membership) &&
            (source.owner_id === null ||
              source.owner_id === principal.userId ||
              recordedBy === principal.userId)
          );
        }
        const objectDate = projectNotice ? current : source.date || current;
        const membership = this.sqlite
          .prepare(
            `SELECT 1
               FROM project_member pm JOIN project p ON p.id=pm.project_id
              WHERE p.status IN ('active','planned','paused')
                AND pm.project_id=? AND pm.user_id=? AND pm.status='active'
                AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)
                AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)
              LIMIT 1`,
          )
          .get(source.project_id, principal.userId, current, current, objectDate, objectDate);
        if (!membership) return false;
        return (
          principal.role === 'project_manager' ||
          source.owner_id === null ||
          source.owner_id === principal.userId
        );
      })();
      if (!sourceAuthorized || !source)
        return {
          id: row.id,
          // A removed record keeps its notice type (the person was told about
          // it), but no detail; a record the person can no longer open is
          // fully masked.
          kind:
            !source && kindVisibleToRole && KNOWN_NOTIFICATION_KIND.test(row.kind)
              ? row.kind
              : 'workspace_activity',
          source_unavailable: true,
          person_name: null,
          subject_id: null,
          read_at: row.read_at,
          created_at: row.created_at,
          source_id: null,
          target: null,
          title: 'J&A Automation notification',
          actor_name: null,
          changed_fields: [],
          project_id: null,
          project_number: null,
          project_name: null,
          record_date: null,
          record_title: null,
        };
      const safeView =
        sourceAuthorized && source
          ? view
          : { sourceId: null, target: null, title: 'J&A Automation notification' };
      let changedFields: string[] = [];
      if (sourceAuthorized && source && audit?.details_json) {
        try {
          const details = JSON.parse(audit.details_json) as { changedFields?: unknown };
          if (Array.isArray(details.changedFields))
            changedFields = details.changedFields.filter(
              (field): field is string => typeof field === 'string',
            );
        } catch {
          changedFields = [];
        }
      }
      const recorderTarget =
        recordedBy === principal.userId && source.owner_id !== principal.userId && safeView.sourceId
          ? row.kind.endsWith('_time')
            ? `/app/crew/time/${safeView.sourceId}`
            : '/app/crew'
          : null;
      const personName =
        source.owner_id && source.owner_id !== principal.userId
          ? ((
              this.sqlite.prepare('SELECT name FROM user WHERE id=?').get(source.owner_id) as
                | { name: string }
                | undefined
            )?.name ?? null)
          : null;
      // Round 2 (T27): a returned or rejected record tells the person why.
      const reviewReason = (() => {
        const returned = /^approval_(?:returned|rejected)_(time|expense|daily|technical)$/u.exec(
          row.kind,
        );
        if (!returned || !safeView.sourceId) return null;
        if (returned[1] === 'time' || returned[1] === 'expense') {
          const event = this.sqlite
            .prepare(
              `SELECT reason FROM approval_event WHERE entity_type IN (?,?) AND entity_id=?
                 AND to_state IN ('needs_changes','rejected') AND reason IS NOT NULL
                 AND reason NOT LIKE 'Superseded by %'
               ORDER BY occurred_at DESC,id DESC LIMIT 1`,
            )
            .get(
              returned[1],
              returned[1] === 'time' ? 'time_entry' : 'expense',
              safeView.sourceId,
            ) as { reason: string } | undefined;
          return event?.reason?.trim() || null;
        }
        const event = this.sqlite
          .prepare(
            `SELECT details_json FROM audit_event WHERE entity_type IN ('daily_report','technical_report')
               AND entity_id=? AND action LIKE '%.needs_changes'
             ORDER BY occurred_at DESC,id DESC LIMIT 1`,
          )
          .get(safeView.sourceId) as { details_json: string | null } | undefined;
        try {
          const reason = (JSON.parse(event?.details_json ?? '{}') as { reason?: unknown }).reason;
          return typeof reason === 'string' && reason.trim() ? reason.trim() : null;
        } catch {
          return null;
        }
      })();
      // R2 follow-up: "Edit and approve" tells the worker what changed (own fields only).
      const ownerEdit = /^owner_edited_(time|expense)$/u.exec(row.kind)?.[1] as
        | 'time'
        | 'expense'
        | undefined;
      const ownerChanges =
        ownerEdit && safeView.sourceId
          ? ownerEditChanges(this.sqlite, ownerEdit, safeView.sourceId, row.created_at)
          : null;
      return {
        ...row,
        person_name: personName,
        review_reason: reviewReason,
        owner_note: ownerChanges?.note ?? null,
        owner_changes: ownerChanges?.changes ?? [],
        owner_changes_currency: ownerChanges?.currency ?? null,
        source_unavailable: false,
        source_id: safeView.sourceId,
        target: recorderTarget ?? safeView.target,
        title: safeView.title,
        actor_name: sourceAuthorized ? (audit?.actor_name ?? null) : null,
        changed_fields: changedFields,
        project_id: sourceAuthorized ? (source?.project_id ?? null) : null,
        project_number: sourceAuthorized ? (source?.project_number ?? null) : null,
        project_name: sourceAuthorized ? (source?.project_name ?? null) : null,
        record_date: sourceAuthorized
          ? row.kind === 'missing_time'
            ? (/^missing-time:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$/u.exec(row.subject_id)?.[1] ?? null)
            : (source?.date ?? null)
          : null,
        record_title: sourceAuthorized
          ? (() => {
              const title = source?.title ?? null;
              if (typeof title !== 'string' || !title.trim().startsWith('{')) return title;
              try {
                const parsed = JSON.parse(title) as Record<string, unknown>;
                if (
                  typeof parsed.schema === 'string' &&
                  parsed.schema.startsWith('ja.technical-report.')
                )
                  return 'Technical report update';
              } catch {
                // Keep legacy free-text summaries that happen to start with a brace.
              }
              return title;
            })()
          : null,
      };
    });
  }

  markNotificationRead(principal: Principal, notificationId: string): void {
    this.assertActive(principal);
    const result = this.sqlite
      .prepare('UPDATE notification SET read_at=? WHERE id=? AND user_id=?')
      .run(now(), notificationId, principal.userId);
    if (result.changes !== 1) throw new ValidationError('Notification not found');
  }

  search(
    principal: Principal,
    query: string,
    options: Readonly<{ includeArchived?: boolean }> = {},
  ) {
    this.assertReadable(principal);
    const term = typeof query === 'string' ? query.trim() : '';
    if (term.length > 120) throw new ValidationError('Search query is too long');
    const pattern = `%${term.replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
    if (principal.role === 'worker') {
      const instant = new Date();
      const queries = [
        {
          dates: 'current' as const,
          sql: `SELECT p.id,'project' type,p.name label,p.project_number || ' · Project' detail
                FROM project p WHERE SCOPE
                  AND (p.project_number LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' OR p.po_number LIKE ? ESCAPE '\\') LIMIT 50`,
          values: [pattern, pattern, pattern],
        },
        {
          dates: 'daily' as const,
          sql: `SELECT d.id,'report' type,COALESCE(d.summary,'Daily report') label,p.project_number || ' · Daily report' detail
                FROM daily_report d JOIN project p ON p.id=d.project_id
                WHERE SCOPE AND d.worker_id=?
                  AND EXISTS(SELECT 1 FROM project_member pm WHERE pm.project_id=d.project_id AND pm.user_id=d.worker_id
                    AND pm.status='active' AND pm.starts_on<=d.work_date AND (pm.ends_on IS NULL OR pm.ends_on>=d.work_date))
                  AND (d.id LIKE ? ESCAPE '\\' OR d.summary LIKE ? ESCAPE '\\' OR p.project_number LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\')`,
          values: [principal.userId, pattern, pattern, pattern, pattern],
        },
        {
          dates: 'technical' as const,
          sql: `SELECT t.id,'report' type,COALESCE(t.system_name,t.change_summary,'Technical report') label,p.project_number || ' · Technical report' detail
                FROM technical_report t JOIN project p ON p.id=t.project_id
                WHERE SCOPE AND t.author_id=?
                  AND EXISTS(SELECT 1 FROM project_member pm WHERE pm.project_id=t.project_id AND pm.user_id=t.author_id
                    AND pm.status='active' AND pm.starts_on<=t.report_date AND (pm.ends_on IS NULL OR pm.ends_on>=t.report_date))
                  AND (t.id LIKE ? ESCAPE '\\' OR t.system_name LIKE ? ESCAPE '\\' OR t.change_summary LIKE ? ESCAPE '\\' OR p.project_number LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\')`,
          values: [principal.userId, pattern, pattern, pattern, pattern, pattern],
        },
        {
          dates: 'expense' as const,
          sql: `SELECT e.id,'expense' type,COALESCE(NULLIF(TRIM(e.vendor),''),NULLIF(TRIM(e.description),''),e.category) label,e.category category,p.project_number || ' · Expense / receipt' detail,p.project_number projectNumber,e.spent_on spentOn,e.approval_state approvalState
                FROM expense e JOIN project p ON p.id=e.project_id
                WHERE SCOPE AND e.worker_id=?
                  AND EXISTS(SELECT 1 FROM project_member pm WHERE pm.project_id=e.project_id AND pm.user_id=e.worker_id
                    AND pm.status='active' AND pm.starts_on<=e.spent_on AND (pm.ends_on IS NULL OR pm.ends_on>=e.spent_on))
                  AND (e.id LIKE ? ESCAPE '\\' OR e.receipt_document_id LIKE ? ESCAPE '\\' OR e.vendor LIKE ? ESCAPE '\\' OR e.description LIKE ? ESCAPE '\\' OR p.project_number LIKE ? ESCAPE '\\') LIMIT 50`,
          values: [principal.userId, pattern, pattern, pattern, pattern, pattern],
        },
      ];
      // T29: a crew chief also finds the people he may record for today, by
      // name. Only live delegations; a revoked chief finds nobody (least privilege).
      const crewMembers = new CrewLeaderRepository(this.sqlite)
        .searchCrewMembers(principal, term)
        .map((person) => ({
          id: person.id,
          type: 'crew_member',
          label: person.name,
          detail: person.projectNumber,
          projectId: person.projectId,
        }));
      return [
        ...crewMembers,
        ...queries.flatMap(({ dates, sql, values }) => {
          const scope = workerOperationalProjectScope(this.sqlite, principal, dates, instant);
          return this.sqlite
            .prepare(`${scope.withClause} ${sql.replace('SCOPE', scope.predicate)}`)
            .all(...scope.parameters, ...values);
        }),
      ].slice(0, 100);
    }
    const projectIds = principal.role === 'project_manager' ? [...principal.projectIds] : [];
    const projectRestriction =
      projectIds.length > 0
        ? ` AND p.id IN (${projectIds.map(() => '?').join(',')})`
        : principal.role === 'project_manager'
          ? ' AND 1=0'
          : '';
    const operationalRestriction = `${projectRestriction}${options.includeArchived === false ? " AND p.status<>'archived'" : ''}`;
    const projectValues = [...projectIds];
    const projects = this.sqlite
      .prepare(
        `SELECT p.id,'project' type,p.name label,p.project_number || ' · ' || COALESCE(p.po_number,'Project') detail FROM project p
               WHERE (p.project_number LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' OR p.po_number LIKE ? ESCAPE '\\')${operationalRestriction} LIMIT 50`,
      )
      .all(pattern, pattern, pattern, ...projectValues);
    const clients = this.sqlite
      .prepare(
        `SELECT DISTINCT c.id,'client' type,c.display_name label,c.client_number || ' · Client' detail FROM client c
               JOIN project p ON p.client_id=c.id
               WHERE (c.client_number LIKE ? ESCAPE '\\' OR c.display_name LIKE ? ESCAPE '\\')${operationalRestriction} LIMIT 50`,
      )
      .all(pattern, pattern, ...projectValues);
    const workers = this.sqlite
      .prepare(
        `SELECT u.id,'worker' type,u.name label,u.email detail FROM user u
               WHERE u.status='active' AND (u.name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\')
               AND (${
                 principal.role === 'project_manager'
                   ? `EXISTS (SELECT 1 FROM project_member pm WHERE pm.user_id=u.id AND pm.status='active' AND pm.project_id IN (${projectIds.map(() => '?').join(',')}))`
                   : '1=1'
               }) LIMIT 50`,
      )
      .all(pattern, pattern, ...projectValues);
    const invoices = this.sqlite
      .prepare(
        // A corrected invoice is found by the number of ANY of its versions and is shown
        // with its current number (migration 0092).
        `SELECT i.id,'invoice' type,${currentInvoiceColumnSql(this.sqlite, 'i', 'invoice_number')} label,
                i.stream_type || ' · Invoice' detail FROM invoice i
               JOIN project p ON p.id=i.project_id
               WHERE (i.invoice_number LIKE ? ESCAPE '\\'${
                 invoiceRevisionsAvailable(this.sqlite)
                   ? ` OR EXISTS (SELECT 1 FROM invoice_revision version_number
                         WHERE version_number.invoice_id=i.id AND version_number.invoice_number LIKE ? ESCAPE '\\')`
                   : ''
               })${projectRestriction} LIMIT 50`,
      )
      .all(
        pattern,
        ...(invoiceRevisionsAvailable(this.sqlite) ? [pattern] : []),
        ...projectValues,
      );
    const reports = this.sqlite
      .prepare(
        `SELECT d.id,'report' type,COALESCE(d.summary,'Daily report') label,p.project_number || ' · Daily report' detail
               FROM daily_report d JOIN project p ON p.id=d.project_id
               WHERE (d.id LIKE ? ESCAPE '\\' OR d.summary LIKE ? ESCAPE '\\' OR p.project_number LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\')${operationalRestriction}
               UNION ALL
               SELECT t.id,'report' type,COALESCE(t.system_name,t.change_summary,'Technical report') label,p.project_number || ' · Technical report' detail
               FROM technical_report t JOIN project p ON p.id=t.project_id
               WHERE (t.id LIKE ? ESCAPE '\\' OR t.system_name LIKE ? ESCAPE '\\' OR t.change_summary LIKE ? ESCAPE '\\' OR p.project_number LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\')${operationalRestriction}`,
      )
      .all(
        pattern,
        pattern,
        pattern,
        pattern,
        ...projectValues,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        ...projectValues,
      );
    const expenses = this.sqlite
      .prepare(
        `SELECT e.id,'expense' type,COALESCE(NULLIF(TRIM(e.vendor),''),NULLIF(TRIM(e.description),''),e.category) label,e.category category,p.project_number || ' · Expense / receipt' detail,p.project_number projectNumber,e.spent_on spentOn,e.approval_state approvalState
               FROM expense e JOIN project p ON p.id=e.project_id
               WHERE (e.id LIKE ? ESCAPE '\\' OR e.receipt_document_id LIKE ? ESCAPE '\\' OR e.vendor LIKE ? ESCAPE '\\' OR e.description LIKE ? ESCAPE '\\' OR p.project_number LIKE ? ESCAPE '\\')${operationalRestriction} LIMIT 50`,
      )
      .all(pattern, pattern, pattern, pattern, pattern, ...projectValues);
    return [...projects, ...clients, ...workers, ...invoices, ...reports, ...expenses].slice(
      0,
      100,
    );
  }

  searchSuggestions(
    principal: Principal,
    limit = 24,
    options: Readonly<{ includeArchived?: boolean }> = {},
  ) {
    this.assertReadable(principal);
    const bounded = Math.max(1, Math.min(50, Math.trunc(limit)));
    return this.search(principal, '', options).slice(0, bounded);
  }

  /**
   * Filters shared by the audit register and its count. Every value is bound;
   * the search term is matched literally (LIKE wildcards escaped).
   */
  private auditFilterSql(
    options: Readonly<{
      view?: 'all' | 'business' | 'service';
      from?: string;
      to?: string;
      actorId?: string;
      entityType?: string;
      entityTypes?: readonly string[];
      search?: string;
    }>,
  ) {
    const conditions: string[] = [];
    const values: Array<string | number> = [];
    // T40: ~99% of the log is service-job bookkeeping (entity_type 'job_run';
    // the reviewed action registry binds every service_job.* action to it and
    // nothing else). The extra range lets SQLite reach the ~1.6k business
    // events through audit_entity_time_idx instead of reading the whole table,
    // which froze the server for a search over "all time".
    if (options.view === 'business')
      conditions.push(
        "action NOT LIKE 'service_job.%' AND (entity_type<'job_run' OR entity_type>'job_run')",
      );
    if (options.view === 'service') conditions.push("action LIKE 'service_job.%'");
    if (options.from) {
      conditions.push('occurred_at>=?');
      values.push(options.from);
    }
    if (options.to) {
      conditions.push('occurred_at<?');
      values.push(options.to);
    }
    if (options.actorId === 'service') conditions.push("actor_kind='service'");
    else if (options.actorId) {
      conditions.push('actor_id=?');
      values.push(options.actorId);
    }
    if (options.entityTypes?.length) {
      // Several stored record kinds that read as one (e.g. two mailbox kinds).
      const types = options.entityTypes.slice(0, 20);
      conditions.push(`entity_type IN (${types.map(() => '?').join(',')})`);
      values.push(...types);
    } else if (options.entityType) {
      conditions.push('entity_type=?');
      values.push(options.entityType);
    }
    const term = (options.search ?? '').trim().slice(0, 120);
    if (term) {
      const pattern = `%${term.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
      // Round 2: the register shows computed subjects ("Hours · Gabriel Lamoglia · BBS"),
      // so a search also matches the person, project, invoice and payment they name.
      conditions.push(
        `(entity_id=? OR entity_id LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\' OR details_json LIKE ? ESCAPE '\\'
          OR (entity_type IN ('user','worker') AND entity_id IN (SELECT id FROM user WHERE name LIKE ? ESCAPE '\\'))
          OR (entity_type='time_entry' AND entity_id IN (SELECT t.id FROM time_entry t
                WHERE t.worker_id IN (SELECT id FROM user WHERE name LIKE ? ESCAPE '\\')
                   OR t.project_id IN (SELECT id FROM project WHERE project_number LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\')))
          OR (entity_type='expense' AND entity_id IN (SELECT e.id FROM expense e
                WHERE e.worker_id IN (SELECT id FROM user WHERE name LIKE ? ESCAPE '\\')
                   OR e.project_id IN (SELECT id FROM project WHERE project_number LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\')))
          OR (entity_type='project' AND entity_id IN (SELECT id FROM project WHERE project_number LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\'))
          OR (entity_type='invoice' AND entity_id IN (SELECT id FROM invoice WHERE invoice_number LIKE ? ESCAPE '\\'))
          OR (entity_type='payment' AND entity_id IN (SELECT pay.id FROM payment pay JOIN invoice i ON i.id=pay.invoice_id
                WHERE i.invoice_number LIKE ? ESCAPE '\\')))`,
      );
      values.push(term, pattern, pattern, pattern);
      values.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern);
    }
    return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', values };
  }

  listAuditEvents(
    principal: Principal,
    options: Readonly<{
      view?: 'all' | 'business' | 'service';
      before?: Readonly<{ occurredAt: string; id: string }>;
      limit?: number;
      offset?: number;
      from?: string;
      to?: string;
      actorId?: string;
      entityType?: string;
      entityTypes?: readonly string[];
      search?: string;
    }> = {},
  ) {
    this.assertReadable(principal);
    if (principal.role !== 'owner_admin' && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Audit access required');
    const bounded = Math.max(1, Math.min(500, Math.trunc(options.limit ?? 200)));
    const filter = this.auditFilterSql(options);
    const conditions = filter.where ? [filter.where.slice('WHERE '.length)] : [];
    const values: Array<string | number> = [...filter.values];
    if (options.before) {
      conditions.push('(occurred_at<? OR (occurred_at=? AND id<?))');
      values.push(options.before.occurredAt, options.before.occurredAt, options.before.id);
    }
    return this.sqlite
      .prepare(
        `SELECT id,actor_id,action,entity_type,entity_id,occurred_at,details_json
         FROM audit_event ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
         ORDER BY ${options.view === 'business' ? '+occurred_at' : 'occurred_at'} DESC,id DESC LIMIT ? OFFSET ?`,
      )
      .all(...values, bounded, Math.max(0, Math.trunc(options.offset ?? 0))) as Array<{
      id: string;
      actor_id: string;
      action: string;
      entity_type: string;
      entity_id: string;
      occurred_at: string;
      details_json: string;
    }>;
  }

  /** Number of audit events matching the register filters (same access rule). */
  countAuditEvents(
    principal: Principal,
    options: Readonly<{
      view?: 'all' | 'business' | 'service';
      from?: string;
      to?: string;
      actorId?: string;
      entityType?: string;
      entityTypes?: readonly string[];
      search?: string;
    }> = {},
  ): number {
    this.assertReadable(principal);
    if (principal.role !== 'owner_admin' && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Audit access required');
    const filter = this.auditFilterSql(options);
    return Number(
      (
        this.sqlite
          .prepare(`SELECT COUNT(*) n FROM audit_event ${filter.where}`)
          .get(...filter.values) as { n: number }
      ).n,
    );
  }

  /**
   * Entity types present in the audit log, for the filter. T40: a DISTINCT over
   * ~500k events reads the whole index (11 s on a cold page cache, on the
   * request path). The recursive skip-scan seeks once per distinct type on
   * audit_entity_time_idx instead, so the cost grows with the number of kinds.
   */
  listAuditEntityTypes(principal: Principal): string[] {
    this.assertReadable(principal);
    if (principal.role !== 'owner_admin' && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Audit access required');
    return (
      this.sqlite
        .prepare(
          `WITH RECURSIVE kinds(entity_type) AS (
             SELECT MIN(entity_type) FROM audit_event
             UNION ALL
             SELECT (SELECT MIN(a.entity_type) FROM audit_event a WHERE a.entity_type>kinds.entity_type)
               FROM kinds WHERE kinds.entity_type IS NOT NULL
           )
           SELECT entity_type FROM kinds WHERE entity_type IS NOT NULL`,
        )
        .all() as Array<{ entity_type: string }>
    ).map((row) => String(row.entity_type));
  }

  listOwnTime(principal: Principal) {
    const rows = this.time.listOwnTime(principal) as Array<Record<string, unknown>>;
    if (this.canSeeFinanceFields(principal)) return rows;
    return this.supplierTimeProjection(
      principal,
      rows.filter((row) =>
        this.hasEffectiveProjectObjectAccess(
          principal,
          String(row.project_id),
          String(row.work_date),
        ),
      ),
    );
  }

  listTimeForScope(
    principal: Principal,
    filters: { projectId?: string; category?: string; from?: string; to?: string } = {},
  ) {
    this.assertReadable(principal);
    const clauses = ['1=1'];
    const values: Array<string> = [];
    let withClause = '';
    if (principal.role === 'worker') {
      // T19: own hours stay readable for the days the assignment covered (the
      // ownHistory scope), also after the assignment ended. Closed projects,
      // invalid timezones, stale sessions and revoked supplier grants still
      // close the list.
      const scope = workerOperationalProjectScope(this.sqlite, principal, 'time', new Date(), {
        ownHistory: true,
      });
      withClause = scope.withClause;
      clauses.push(scope.predicate);
      values.push(...scope.parameters);
      clauses.push('t.worker_id=?');
      values.push(principal.userId);
      clauses.push(
        "EXISTS (SELECT 1 FROM project_member pm_scope WHERE pm_scope.project_id=t.project_id AND pm_scope.user_id=? AND (pm_scope.status='active' OR (pm_scope.status='inactive' AND pm_scope.ends_on IS NOT NULL)) AND pm_scope.starts_on<=t.work_date AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=t.work_date))",
      );
      values.push(principal.userId);
    } else if (principal.role === 'project_manager') {
      const projectIds = [...principal.projectIds];
      if (projectIds.length === 0) return [];
      clauses.push(`t.project_id IN (${projectIds.map(() => '?').join(',')})`);
      values.push(...projectIds);
      clauses.push("p.status IN ('active','planned','paused')");
      clauses.push(
        "EXISTS (SELECT 1 FROM project_member pm_scope WHERE pm_scope.project_id=t.project_id AND pm_scope.user_id=? AND pm_scope.status='active' AND pm_scope.starts_on<=t.work_date AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=t.work_date) AND pm_scope.starts_on<=? AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=?))",
      );
      values.push(principal.userId, today(), today());
    }
    if (filters.projectId) {
      clauses.push('t.project_id=?');
      values.push(filters.projectId);
    }
    if (filters.category) {
      clauses.push('t.category=?');
      values.push(filters.category);
    }
    if (filters.from) {
      clauses.push('t.work_date>=?');
      values.push(filters.from);
    }
    if (filters.to) {
      clauses.push('t.work_date<=?');
      values.push(filters.to);
    }
    const rows = this.sqlite
      .prepare(
        `${withClause} SELECT t.id,t.project_id,t.worker_id,t.work_date,t.category,t.activity_code,t.minutes,
                t.start_time,t.end_time,t.break_minutes,
                t.activity_summary,t.approval_state,t.billability_state,
                (SELECT r.expense_id FROM operational_time_expense_request r
                  WHERE r.time_entry_id=t.id LIMIT 1) linked_pair_expense_id,
                EXISTS(
                  SELECT 1 FROM record_correction_link rcl
                   WHERE rcl.record_type='time_entry' AND rcl.correction_id=t.id
                ) correction_linked,
                (SELECT correction.approval_state FROM record_correction_link rcl
                   JOIN time_entry correction ON correction.id=rcl.correction_id
                  WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id
                    AND correction.approval_state NOT IN ('rejected','void')
                  ORDER BY correction.created_at DESC LIMIT 1) active_correction_state,
                EXISTS(
                  SELECT 1 FROM record_correction_link rcl JOIN time_entry original ON original.id=rcl.original_id
                   WHERE rcl.record_type='time_entry' AND rcl.correction_id=t.id
                     AND original.approval_state IN ('approved','locked')
                ) corrects_approved,
                (SELECT rcl.correction_id FROM record_correction_link rcl
                   JOIN time_entry correction ON correction.id=rcl.correction_id
                  WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id
                    AND correction.approval_state NOT IN ('rejected','void')
                  ORDER BY correction.created_at DESC LIMIT 1) active_correction_id${
                    this.canSeeFinanceFields(principal) ? ',t.invoice_id' : ''
                  },t.version,
                p.project_number,p.name project_name,u.name worker_name,c.display_name client_name
         FROM time_entry t JOIN project p ON p.id=t.project_id JOIN user u ON u.id=t.worker_id JOIN client c ON c.id=p.client_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY t.work_date DESC,t.created_at DESC`,
      )
      .all(...values) as Array<Record<string, unknown>>;
    return this.supplierTimeProjection(
      principal,
      rows.filter(
        (row) =>
          !isSupplierCoordinator(this.sqlite, principal.userId) ||
          this.hasEffectiveProjectObjectAccess(
            principal,
            String(row.project_id),
            String(row.work_date),
          ),
      ),
    );
  }

  timeDetail(principal: Principal, id: string) {
    this.assertReadable(principal);
    const privateFields = this.canSeeFinanceFields(principal)
      ? ',t.billable_minutes,t.client_rate_minor,t.compensation_amount_minor,t.internal_cost_minor,t.billing_status,t.locked_at,t.invoice_id,t.version'
      : '';
    const row = this.sqlite
      .prepare(
        `SELECT t.id,t.project_id,t.worker_id,t.work_date,t.category,t.activity_code,t.minutes,
                t.project_timezone,t.activity_summary,t.approval_state,t.billability_state,
                t.submitted_at,t.approved_at,t.start_time,t.end_time,t.break_minutes,t.site,
                p.project_number,p.name project_name,p.site_name,p.currency,
                u.name worker_name,u.email worker_email${privateFields}
         FROM time_entry t JOIN project p ON p.id=t.project_id JOIN user u ON u.id=t.worker_id
         WHERE t.id=?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) throw new ValidationError('Time entry not found');
    if (
      !this.canViewReport(
        principal,
        String(row.project_id),
        String(row.worker_id),
        String(row.work_date),
      )
    )
      throw new AccessDeniedError('Time entry access required');
    if (!['needs_changes', 'rejected'].includes(String(row.approval_state)))
      return this.supplierTimeProjection(principal, [row])[0]!;
    const parent = this.sqlite
      .prepare(
        "SELECT original_id FROM record_correction_link WHERE record_type='time_entry' AND correction_id=? LIMIT 1",
      )
      .get(id) as { original_id: string } | undefined;
    const review = this.sqlite
      .prepare(
        "SELECT reason FROM approval_event WHERE entity_type IN ('time','time_entry') AND entity_id=? AND to_state IN ('needs_changes','rejected') AND (reason IS NULL OR (reason NOT LIKE 'Superseded by append-only correction retry %' AND reason NOT LIKE 'Superseded by correction %')) ORDER BY occurred_at DESC,id DESC LIMIT 1",
      )
      .get(id) as { reason: string | null } | undefined;
    const correction = this.sqlite
      .prepare(
        `SELECT correction.id,correction.approval_state state
           FROM record_correction_link link JOIN time_entry correction ON correction.id=link.correction_id
          WHERE link.record_type='time_entry' AND link.original_id=? AND correction.approval_state NOT IN ('rejected','void')
          ORDER BY link.created_at DESC,link.id DESC LIMIT 1`,
      )
      .get(parent?.original_id ?? id) as { id: string; state: string } | undefined;
    return this.supplierTimeProjection(principal, [
      {
        ...row,
        review_reason: review?.reason ?? null,
        active_correction_id: correction?.id !== id ? (correction?.id ?? null) : null,
        active_correction_state: correction?.id !== id ? (correction?.state ?? null) : null,
      },
    ])[0]!;
  }

  listOwnTimeWeek(principal: Principal, weekStart: string) {
    const result = this.time.listOwnTimeWeek(principal, weekStart) as {
      weekStart: string;
      weekEnd: string;
      rows: Array<Record<string, unknown>>;
    };
    if (this.canSeeFinanceFields(principal)) return result;
    return {
      ...result,
      rows: this.supplierTimeProjection(
        principal,
        // T19: own hours stay listed for the days an ended assignment covered.
        result.rows.filter(
          (row) =>
            this.hasEffectiveProjectObjectAccess(
              principal,
              String(row.project_id),
              String(row.work_date),
            ) ||
            this.ownRecordAssignmentCovers(
              principal,
              String(row.project_id),
              principal.userId,
              String(row.work_date),
            ),
        ),
      ),
    };
  }

  copyOwnTimeLayout(
    principal: Principal,
    sourceWeekStart: string,
    targetWeekStart: string,
  ): { created: number; skipped: number; sourceWeekStart: string; targetWeekStart: string } {
    return this.time.copyOwnTimeLayout(principal, sourceWeekStart, targetWeekStart);
  }

  listOwnExpenses(principal: Principal) {
    this.assertReadable(principal);
    const restrictedSupplier = Boolean(readSupplierProfile(this.sqlite, principal.userId));
    const columns = this.canSeeFinanceFields(principal)
      ? 'e.id,e.project_id,e.spent_on,e.vendor,e.category,e.amount_minor,e.currency,e.approval_state,e.reimbursement_state,e.who_paid,e.billing_treatment,e.billing_amount_minor,e.billing_state,e.invoice_id,e.version'
      : restrictedSupplier
        ? 'e.id,e.project_id,e.spent_on,e.vendor,e.category,e.amount_minor,e.currency,e.approval_state,e.who_paid,e.version'
        : 'e.id,e.project_id,e.spent_on,e.vendor,e.category,e.amount_minor,e.currency,e.approval_state,e.reimbursement_state,e.who_paid,e.version';
    const rows = this.sqlite
      .prepare(
        `SELECT ${columns},p.project_number
         FROM ${currentExpenseSql(this.sqlite)} e JOIN project p ON p.id=e.project_id
         WHERE e.source_receipt_removed=0 AND e.worker_id=? ORDER BY e.spent_on DESC,e.created_at DESC LIMIT 100`,
      )
      .all(principal.userId);
    if (this.canSeeFinanceFields(principal)) return rows;
    return (rows as Array<Record<string, unknown>>).filter(
      (row) =>
        this.hasEffectiveProjectObjectAccess(
          principal,
          String(row.project_id),
          String(row.spent_on),
        ) ||
        this.ownRecordAssignmentCovers(
          principal,
          String(row.project_id),
          principal.userId,
          String(row.spent_on),
        ),
    );
  }

  listExpensesForScope(principal: Principal) {
    this.assertReadable(principal);
    const clauses = ["e.source_receipt_removed=0"];
    const values: Array<string> = [];
    let withClause = '';
    if (principal.role === 'worker') {
      // T19: own expenses stay listed for the days the assignment covered.
      const scope = workerOperationalProjectScope(this.sqlite, principal, 'expense', new Date(), {
        ownHistory: true,
      });
      withClause = scope.withClause;
      clauses.push(scope.predicate);
      values.push(...scope.parameters);
      clauses.push('e.worker_id=?');
      values.push(principal.userId);
      clauses.push(
        "EXISTS (SELECT 1 FROM project_member pm_scope WHERE pm_scope.project_id=e.project_id AND pm_scope.user_id=? AND (pm_scope.status='active' OR (pm_scope.status='inactive' AND pm_scope.ends_on IS NOT NULL)) AND pm_scope.starts_on<=e.spent_on AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=e.spent_on))",
      );
      values.push(principal.userId);
    } else if (principal.role === 'project_manager') {
      const projectIds = [...principal.projectIds];
      if (projectIds.length === 0) return [];
      clauses.push(`e.project_id IN (${projectIds.map(() => '?').join(',')})`);
      values.push(...projectIds);
      clauses.push(
        "EXISTS (SELECT 1 FROM project_member pm_scope WHERE pm_scope.project_id=e.project_id AND pm_scope.user_id=? AND pm_scope.status='active' AND pm_scope.starts_on<=e.spent_on AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=e.spent_on) AND pm_scope.starts_on<=? AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=?))",
      );
      values.push(principal.userId, today(), today());
    }
    const restrictedSupplier = Boolean(readSupplierProfile(this.sqlite, principal.userId));
    const expenseColumns = this.canSeeFinanceFields(principal)
      ? 'e.*'
      : principal.role === 'worker' && !restrictedSupplier
        ? `e.id,e.project_id,e.worker_id,e.spent_on,e.occurred_time_local,e.time_entry_id,e.vendor,e.category,e.description,
           e.amount_minor,e.quantity,e.unit_amount_minor,e.currency,e.payment_method,e.approval_state,e.who_paid,
           e.receipt_document_id,e.receipt_required,e.reimbursement_state,
           e.reimbursement_amount_minor,e.expected_reimbursement_on,e.reimbursed_at,e.reimbursement_reference,e.version`
        : `e.id,e.project_id,e.worker_id,e.spent_on,e.occurred_time_local,e.time_entry_id,e.vendor,e.category,e.description,
           e.amount_minor,e.quantity,e.unit_amount_minor,e.currency,e.payment_method,e.approval_state,e.who_paid,
           e.receipt_document_id,e.receipt_required,e.version`;
    const ownedRows = this.sqlite
      .prepare(
        `${withClause} SELECT ${expenseColumns},
                CASE WHEN e.invoice_id IS NOT NULL OR e.billing_lock_id IS NOT NULL
                       OR e.billing_state IN ('locked','invoiced') THEN 1 ELSE 0 END
                  ${this.canSeeFinanceFields(principal) ? 'correction_financially_finalized' : 'correction_locked'},
                EXISTS(SELECT 1 FROM record_correction_link rcl
                        WHERE rcl.record_type='expense' AND rcl.correction_id=e.id) correction_linked,
                (SELECT rcl.correction_id FROM record_correction_link rcl
                   JOIN expense correction ON correction.id=rcl.correction_id
                  WHERE rcl.record_type='expense' AND rcl.original_id=e.id
                    AND correction.approval_state<>'rejected'
                  ORDER BY correction.created_at DESC LIMIT 1) active_correction_id,
                EXISTS(SELECT 1 FROM crew_shared_expense_allocation_group g
                       WHERE g.expense_id=e.id AND g.completed=1) shared_receipt_allocated,
                (SELECT r.time_entry_id FROM operational_time_expense_request r
                  WHERE r.expense_id=e.id LIMIT 1) linked_pair_time_id,
                (SELECT t.version FROM operational_time_expense_request r
                  JOIN time_entry t ON t.id=r.time_entry_id
                  WHERE r.expense_id=e.id LIMIT 1) linked_pair_time_version,
                (SELECT t.approval_state FROM operational_time_expense_request r
                  JOIN time_entry t ON t.id=r.time_entry_id
                  WHERE r.expense_id=e.id LIMIT 1) linked_pair_time_state,
                EXISTS(SELECT 1 FROM crew_expense_recorder rec
                       WHERE rec.expense_id=e.id) crew_recorded,
                (SELECT rec.recorded_by_user_id FROM crew_expense_recorder rec
                  WHERE rec.expense_id=e.id LIMIT 1) crew_recorded_by_user_id,
                p.project_number,p.name project_name,u.name worker_name,c.display_name client_name
         FROM ${currentExpenseSql(this.sqlite)} e JOIN project p ON p.id=e.project_id JOIN user u ON u.id=e.worker_id JOIN client c ON c.id=p.client_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY e.spent_on DESC,e.created_at DESC`,
      )
      .all(...values) as Array<Record<string, unknown>>;
    if (principal.role !== 'worker') return ownedRows;
    // Chiefs may see only their own recorded crew expenses while their named
    // delegation remains live. The projection contains no coworker pay or
    // reimbursement fields, even when the chief can view their own amounts.
    const delegatedRows = this.sqlite
      .prepare(
        `SELECT e.id,e.project_id,e.worker_id,e.spent_on,e.occurred_time_local,e.time_entry_id,
              e.vendor,e.category,e.description,e.amount_minor,e.quantity,e.unit_amount_minor,e.currency,e.payment_method,
              e.approval_state,e.who_paid,e.receipt_document_id,e.receipt_required,e.version,
              CASE WHEN e.invoice_id IS NOT NULL OR e.billing_lock_id IS NOT NULL
                     OR e.billing_state IN ('locked','invoiced') THEN 1 ELSE 0 END correction_locked,
              EXISTS(SELECT 1 FROM record_correction_link rcl
                     WHERE rcl.record_type='expense' AND rcl.correction_id=e.id) correction_linked,
              EXISTS(SELECT 1 FROM crew_shared_expense_allocation_group g
                     WHERE g.expense_id=e.id AND g.completed=1) shared_receipt_allocated,
              (SELECT r.time_entry_id FROM operational_time_expense_request r
                WHERE r.expense_id=e.id LIMIT 1) linked_pair_time_id,
              (SELECT t.version FROM operational_time_expense_request r
                JOIN time_entry t ON t.id=r.time_entry_id
                WHERE r.expense_id=e.id LIMIT 1) linked_pair_time_version,
              (SELECT t.approval_state FROM operational_time_expense_request r
                JOIN time_entry t ON t.id=r.time_entry_id
                WHERE r.expense_id=e.id LIMIT 1) linked_pair_time_state,
              1 crew_recorded,rec.recorded_by_user_id crew_recorded_by_user_id,
              p.project_number,p.name project_name,u.name worker_name,c.display_name client_name
       FROM crew_expense_recorder rec JOIN ${currentExpenseSql(this.sqlite)} e ON e.id=rec.expense_id
       JOIN project p ON p.id=e.project_id JOIN user u ON u.id=e.worker_id
       JOIN client c ON c.id=p.client_id
       WHERE e.source_receipt_removed=0 AND rec.recorded_by_user_id=? AND e.worker_id<>?
       ORDER BY e.spent_on DESC,e.created_at DESC`,
      )
      .all(principal.userId, principal.userId) as Array<Record<string, unknown>>;
    const visibleCrewRows = delegatedRows.filter((row) => {
      try {
        this.assertRecordedCrewExpenseAccess(
          principal,
          String(row.id),
          String(row.project_id),
          String(row.worker_id),
          String(row.spent_on),
        );
        return true;
      } catch (caught) {
        if (caught instanceof AccessDeniedError) return false;
        throw caught;
      }
    });
    const rows = [...ownedRows, ...visibleCrewRows].sort((left, right) =>
      String(right.spent_on).localeCompare(String(left.spent_on)),
    );
    return restrictedSupplier ? this.supplierExpenseProjection(rows) : rows;
  }

  /**
   * SUP-7: a supplier's technician or coordinator receives an explicit allowlist
   * of expense fields. J&A's client name (and any column added later) never
   * reaches their page data.
   */
  private supplierExpenseProjection<T extends Record<string, unknown>>(rows: T[]): T[] {
    return rows.map(
      (row) =>
        Object.fromEntries(
          Object.entries(row).filter(([key]) => SUPPLIER_EXPENSE_KEYS.has(key)),
        ) as T,
    );
  }

  setExpensePlanningDates(
    principal: Principal,
    input: Readonly<{
      expenseId: string;
      expectedReimbursementOn: string | null;
      expectedRecoveryOn: string | null;
      expectedVersion: number;
    }>,
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1)
      throw new ValidationError('Expense version is invalid');
    if (input.expectedReimbursementOn !== null)
      assertDate(input.expectedReimbursementOn, 'Expected reimbursement date');
    if (input.expectedRecoveryOn !== null)
      assertDate(input.expectedRecoveryOn, 'Expected client recovery date');
    return this.transaction(() => {
      const expense = this.sqlite
        .prepare(
          `SELECT id,version,invoice_id,billing_state,billing_lock_id,reimbursed_at,
                  EXISTS(SELECT 1 FROM record_correction_link rcl
                          JOIN expense correction ON correction.id=rcl.correction_id
                          WHERE rcl.record_type='expense'
                            AND rcl.original_id=expense.id
                            AND correction.approval_state<>'rejected') superseded
           FROM expense WHERE id=?`,
        )
        .get(input.expenseId) as
        | {
            id: string;
            version: number;
            invoice_id: string | null;
            billing_state: string | null;
            billing_lock_id: string | null;
            reimbursed_at: string | null;
            superseded: number;
          }
        | undefined;
      if (!expense) throw new ValidationError('Expense not found');
      if (expense.superseded === 1) throw new ConflictError('Superseded expense is immutable');
      if (expense.invoice_id || expense.billing_state !== 'unlocked' || expense.billing_lock_id)
        throw new ConflictError('Billed or locked expense planning cannot be changed');
      if (expense.reimbursed_at)
        throw new ConflictError('Reimbursed expense planning cannot be changed');
      const changed = this.sqlite
        .prepare(
          `UPDATE expense
           SET expected_reimbursement_on=?,expected_recovery_on=?,updated_at=?,version=version+1
           WHERE id=? AND version=? AND invoice_id IS NULL
             AND billing_state='unlocked' AND billing_lock_id IS NULL AND reimbursed_at IS NULL
             AND NOT EXISTS(SELECT 1 FROM record_correction_link rcl
                             JOIN expense correction ON correction.id=rcl.correction_id
                             WHERE rcl.record_type='expense'
                               AND rcl.original_id=expense.id
                               AND correction.approval_state<>'rejected')`,
        )
        .run(
          input.expectedReimbursementOn,
          input.expectedRecoveryOn,
          now(),
          input.expenseId,
          input.expectedVersion,
        );
      if (changed.changes !== 1) throw new ConflictError('Expense changed before planning update');
      this.audit(principal, 'expense.planning_update', 'expense', input.expenseId, {
        expectedReimbursementOn: input.expectedReimbursementOn,
        expectedRecoveryOn: input.expectedRecoveryOn,
        expectedVersion: input.expectedVersion,
        planningOnly: true,
      });
      return {
        expenseId: input.expenseId,
        expectedReimbursementOn: input.expectedReimbursementOn,
        expectedRecoveryOn: input.expectedRecoveryOn,
        version: input.expectedVersion + 1,
      };
    });
  }

  /**
   * Return the complete, own-only expense set used by worker compensation
   * statements for an explicit period.  This intentionally does not reuse
   * listExpensesForScope: that general project view has a UI safety cap, while
   * a financial export must never turn that cap into silent truncation.
   */
  listWorkerStatementExpenses(
    principal: Principal,
    periodStart: string,
    periodEnd: string,
  ): Array<{
    id: string;
    projectNumber: string;
    spentOn: string;
    vendor: string;
    description: string;
    category: string;
    reimbursementAmountMinor: string;
    settlementCorrection?: SettledExpenseCorrection;
    currency: string;
    approvalState: string;
    reimbursementState: string;
    expectedReimbursementOn: string | null;
    reimbursedAt: string | null;
  }> {
    this.assertReadable(principal);
    assertNoSupplierFinancialAccess(this.sqlite, principal.userId, AccessDeniedError);
    if (!['worker', 'project_manager'].includes(principal.role))
      throw new AccessDeniedError('Worker or project manager role required');
    assertDate(periodStart, 'Period start');
    assertDate(periodEnd, 'Period end');
    if (periodStart > periodEnd)
      throw new ValidationError('Period start must not follow period end');
    const rows = this.sqlite
      .prepare(
        `SELECT e.id,e.spent_on,e.vendor,e.description,e.category,CAST(e.amount_minor AS TEXT) amount_minor,
                e.currency source_currency,p.currency project_currency,${receiptReimbursementSql(this.sqlite)} receipt_reimbursement,
                CAST(e.project_currency_amount_minor AS TEXT) project_currency_amount_minor,
                CAST(e.reimbursement_amount_minor AS TEXT) reimbursement_amount_minor,
                p.project_number,e.approval_state,e.reimbursement_state,
                e.expected_reimbursement_on,e.reimbursed_at,
                e.commercial_classification_state classification_state
         FROM expense e
         JOIN project p ON p.id=e.project_id
         WHERE e.worker_id=?
           AND e.spent_on>=? AND e.spent_on<=?
           AND e.who_paid='worker'
           -- D4: an external technician's expense carried by his supplier is not owed by J&A.
           AND NOT ${supplierCarriesExpenseSql(this.sqlite, 'e')}
           -- Browser review 2026-11-30: an unsent draft is not a refund the worker is owed.
           AND e.approval_state NOT IN ('rejected','void','draft')
           -- T13 (round 2): an approved expense J&A has not classified yet is still owed to
           -- the worker; until then its receipt amount is the estimate (same rule as My Pay;
           -- review 2026-11-29 item 7: one shared rule with the owner review).
           AND ${ownReimbursementSql(this.sqlite, 'e')}
           AND NOT EXISTS (
             SELECT 1
               FROM record_correction_link rcl
               JOIN expense correction ON correction.id=rcl.correction_id
              WHERE rcl.record_type='expense'
                AND ((rcl.original_id=e.id AND correction.approval_state='approved')
                  OR (rcl.correction_id=e.id AND correction.approval_state<>'approved'
                    -- Since migration 83 a sent correction rejects its original: keep it.
                    AND NOT EXISTS (SELECT 1 FROM expense superseded WHERE superseded.id=rcl.original_id AND superseded.approval_state IN ('rejected','void'))))
           )
           AND EXISTS (
             SELECT 1
             FROM project_member pm_scope
             WHERE pm_scope.project_id=e.project_id
               AND pm_scope.user_id=e.worker_id
                AND (pm_scope.status='active' OR (pm_scope.status='inactive' AND pm_scope.ends_on IS NOT NULL))
                AND pm_scope.starts_on<=e.spent_on
                AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=e.spent_on)
            )
         ORDER BY e.spent_on DESC,e.created_at DESC,e.id`,
      )
      .all(principal.userId, periodStart, periodEnd) as Array<{
      id: string;
      project_number: string;
      spent_on: string;
      vendor: string | null;
      description: string;
      category: string;
      amount_minor: string;
      source_currency: string;
      project_currency: string;
      project_currency_amount_minor: string | null;
      reimbursement_amount_minor: string | null;
      receipt_reimbursement: number;
      approval_state: string;
      reimbursement_state: string | null;
      expected_reimbursement_on: string | null;
      reimbursed_at: string | null;
      classification_state: string | null;
    }>;
    return rows.map((row) => {
      const correction = settledExpenseCorrection(this.sqlite, row.id);
      return {
        ...(correction ? {settlementCorrection:correction} : {}),
        id: row.id,
        projectNumber: row.project_number,
        spentOn: row.spent_on,
        vendor: row.vendor ?? '',
        description: row.description,
        category: row.category,
        // Keep SQLite's exact minor-unit text all the way to the export layer.
        // Worker reimbursement is an obligation in the expense/source currency.
        // Project-currency projection belongs to project economics and must not
        // silently redenominate what the worker is owed. Aggregate callers reject
        // mixed currencies instead of adding unlike minor units.
        reimbursementAmountMinor: correction?.entitlementMinor ?? String(
          row.receipt_reimbursement === 1 && row.classification_state === 'classified'
            ? (row.reimbursement_amount_minor ?? row.amount_minor)
            : row.amount_minor,
        ),
        currency: row.source_currency,
        approvalState: row.approval_state,
        reimbursementState: row.reimbursement_state ?? 'pending',
        expectedReimbursementOn: row.expected_reimbursement_on,
        reimbursedAt: row.reimbursed_at,
      };
    });
  }

  /**
   * Return the complete own time history for a worker statement. Access is
   * proven against the assignment on each source date, not against whether
   * the assignment or project is still active today.
   */
  listWorkerStatementTime(
    principal: Principal,
    periodStart: string,
    periodEnd: string,
  ): Array<Record<string, unknown>> {
    this.assertReadable(principal);
    assertNoSupplierFinancialAccess(this.sqlite, principal.userId, AccessDeniedError);
    if (!['worker', 'project_manager'].includes(principal.role))
      throw new AccessDeniedError('Worker or project manager role required');
    assertDate(periodStart, 'Period start');
    assertDate(periodEnd, 'Period end');
    if (periodStart > periodEnd)
      throw new ValidationError('Period start must not follow period end');
    return this.sqlite
      .prepare(
        `SELECT t.id,t.project_id,t.worker_id,t.work_date,t.category,t.activity_code,t.minutes,
                t.activity_summary,t.approval_state,t.billability_state,t.version,
                t.start_time,t.end_time,t.break_minutes,
                p.project_number,p.name project_name,p.currency project_currency
         FROM time_entry t
         JOIN project p ON p.id=t.project_id
         WHERE t.worker_id=?
           AND t.work_date>=? AND t.work_date<=?
           AND t.approval_state NOT IN ('rejected','void')
           AND NOT EXISTS (
             SELECT 1
               FROM record_correction_link rcl
               JOIN time_entry correction ON correction.id=rcl.correction_id
              WHERE rcl.record_type='time_entry'
                AND ((rcl.original_id=t.id AND correction.approval_state='approved')
                  OR (rcl.correction_id=t.id AND correction.approval_state<>'approved'
                    -- Since migration 83 a sent correction supersedes (rejects) its original,
                    -- so it is the only row left for that work: keep it (same rule as v3 pay).
                    AND NOT EXISTS (SELECT 1 FROM time_entry superseded WHERE superseded.id=rcl.original_id AND superseded.approval_state IN ('rejected','void'))))
           )
           AND EXISTS (
             SELECT 1
             FROM project_member pm_scope
             WHERE pm_scope.project_id=t.project_id
               AND pm_scope.user_id=t.worker_id
               AND (pm_scope.status='active'
                 OR (pm_scope.status='inactive' AND pm_scope.ends_on IS NOT NULL))
               AND pm_scope.starts_on<=t.work_date
               AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=t.work_date)
           )
         ORDER BY t.work_date DESC,t.created_at DESC,t.id`,
      )
      .all(principal.userId, periodStart, periodEnd) as Array<Record<string, unknown>>;
  }

  expenseDetail(principal: Principal, id: string) {
    this.assertReadable(principal);
    const restrictedSupplier = Boolean(readSupplierProfile(this.sqlite, principal.userId));
    const expenseColumns =
      principal.role === 'project_manager'
        ? // The reviewing PM sees what he approves: amount, currency and receipt (T10).
          // Payment method, who paid, reimbursement and billing stay hidden.
          `e.id,e.project_id,e.worker_id,e.spent_on,e.occurred_time_local,e.time_entry_id,e.category,
         e.currency,e.amount_minor,e.receipt_document_id,
         e.vendor,e.description,e.approval_state,e.version,e.created_at,e.updated_at`
        : restrictedSupplier
          ? `e.id,e.project_id,e.worker_id,e.spent_on,e.occurred_time_local,e.time_entry_id,e.category,e.currency,e.amount_minor,
         e.vendor,e.description,e.who_paid,e.payment_method,e.receipt_required,
         e.receipt_document_id,e.approval_state,e.version,e.created_at,e.updated_at`
          : this.canSeeFinanceFields(principal)
            ? 'e.*'
            : principal.role === 'worker'
              ? `e.id,e.project_id,e.worker_id,e.spent_on,e.occurred_time_local,e.time_entry_id,e.category,e.currency,e.amount_minor,
           e.vendor,e.description,e.who_paid,e.payment_method,e.receipt_required,
           e.receipt_document_id,e.approval_state,e.reimbursement_state,
           e.reimbursement_amount_minor,e.expected_reimbursement_on,e.reimbursed_at,e.reimbursement_reference,
           e.version,e.created_at,e.updated_at`
              : `e.id,e.project_id,e.worker_id,e.spent_on,e.occurred_time_local,e.time_entry_id,e.category,e.currency,e.amount_minor,
           e.vendor,e.description,e.who_paid,e.payment_method,e.receipt_required,
           e.receipt_document_id,e.approval_state,e.version,e.created_at,e.updated_at`;
    const row = this.sqlite
      .prepare(
        `SELECT ${expenseColumns},p.project_number,p.name project_name,
                p.site_name,${principal.role === 'project_manager' ? '' : 'p.currency project_currency,'}u.name worker_name,u.email worker_email
         FROM ${currentExpenseSql(this.sqlite)} e JOIN project p ON p.id=e.project_id JOIN user u ON u.id=e.worker_id
         WHERE e.id=?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) throw new ValidationError('Expense not found');
    if (principal.role === 'worker' && String(row.worker_id) !== principal.userId) {
      this.assertRecordedCrewExpenseAccess(
        principal,
        id,
        String(row.project_id),
        String(row.worker_id),
        String(row.spent_on),
      );
      for (const key of [
        'reimbursement_state',
        'reimbursement_amount_minor',
        'expected_reimbursement_on',
        'reimbursed_at',
        'reimbursement_reference',
      ])
        delete row[key];
    } else if (
      !this.canViewReport(
        principal,
        String(row.project_id),
        String(row.worker_id),
        String(row.spent_on),
      )
    )
      throw new AccessDeniedError('Expense access required');
    if (!['needs_changes', 'rejected'].includes(String(row.approval_state))) return row;
    const parent = this.sqlite
      .prepare(
        "SELECT original_id FROM record_correction_link WHERE record_type='expense' AND correction_id=? LIMIT 1",
      )
      .get(id) as { original_id: string } | undefined;
    const review = this.sqlite
      .prepare(
        "SELECT reason FROM approval_event WHERE entity_type='expense' AND entity_id=? AND to_state IN ('needs_changes','rejected') AND (reason IS NULL OR (reason NOT LIKE 'Superseded by append-only correction retry %' AND reason NOT LIKE 'Superseded by correction %')) ORDER BY occurred_at DESC,id DESC LIMIT 1",
      )
      .get(id) as { reason: string | null } | undefined;
    const correction = this.sqlite
      .prepare(
        `SELECT correction.id,correction.approval_state state,correction.project_id,correction.worker_id,correction.spent_on
           FROM record_correction_link link JOIN expense correction ON correction.id=link.correction_id
          WHERE link.record_type='expense' AND link.original_id=? AND correction.approval_state<>'rejected'
          ORDER BY link.created_at DESC,link.id DESC LIMIT 1`,
      )
      .get(parent?.original_id ?? id) as
      | { id: string; state: string; project_id: string; worker_id: string; spent_on: string }
      | undefined;
    let canOpenCorrection = Boolean(correction && correction.id !== id);
    if (
      canOpenCorrection &&
      principal.role === 'worker' &&
      String(row.worker_id) !== principal.userId
    ) {
      try {
        this.assertRecordedCrewExpenseAccess(
          principal,
          correction!.id,
          correction!.project_id,
          correction!.worker_id,
          correction!.spent_on,
        );
      } catch (caught) {
        if (!(caught instanceof AccessDeniedError)) throw caught;
        canOpenCorrection = false;
      }
    }
    return {
      ...row,
      review_reason: review?.reason ?? null,
      active_correction_id: canOpenCorrection ? correction?.id : null,
      active_correction_state: canOpenCorrection ? (correction?.state ?? null) : null,
    };
  }

  listAssignedProjects(principal: Principal) {
    const projects = this.planning.listAssignedProjects(principal);
    if (principal.role === 'worker') {
      const instant = new Date();
      return projects.filter((project) =>
        this.hasEffectiveProjectObjectAccess(principal, String(project.id), undefined, instant),
      );
    }
    if (!isSupplierCoordinator(this.sqlite, principal.userId)) return projects;
    return projects.filter((project) =>
      this.hasEffectiveProjectObjectAccess(principal, String(project.id), today()),
    );
  }

  listClients(principal: Principal) {
    return this.clients.listClients(principal);
  }

  /**
   * The review queue. `view` narrows it without changing authorization:
   * - `pending`: records waiting for a reviewer or returned to their author
   *   (submitted / needs_changes, operational and report stages);
   * - `approved`: approved records that are not yet invoiced or finalized
   *   (owner override / correction stage);
   * - `finance`: the owner/Finance financial-review stage;
   * - `all` (default): every stage, as before.
   */
  listApprovalQueue(
    principal: Principal,
    options: { view?: 'all' | 'pending' | 'approved' | 'finance' } = {},
  ) {
    this.assertReadable(principal);
    const view = options.view ?? 'all';
    const wantPending = view === 'all' || view === 'pending';
    const wantApproved = view === 'all' || view === 'approved';
    const wantFinance = view === 'all' || view === 'finance';
    if (principal.role === 'owner_admin' || principal.role === 'finance_admin') {
      const ownerPending =
        "SELECT 'time' type,id,project_id,worker_id,work_date date,minutes amount,approval_state,'operational' review_stage FROM time_entry WHERE approval_state IN ('submitted','needs_changes') UNION ALL SELECT 'expense',id,project_id,worker_id,spent_on,amount_minor,approval_state,'operational' FROM expense WHERE approval_state IN ('submitted','needs_changes') UNION ALL SELECT 'daily',id,project_id,worker_id,work_date,0,approval_state,'report' FROM daily_report WHERE approval_state IN ('submitted','needs_changes') UNION ALL SELECT 'technical',id,project_id,author_id,report_date,0,approval_state,'report' FROM technical_report WHERE approval_state IN ('submitted','needs_changes') UNION ALL ";
      const ownerApproved =
        "SELECT 'time' type,id,project_id,worker_id,work_date date,minutes amount,approval_state,'owner_override' review_stage FROM time_entry WHERE approval_state='approved' AND invoice_id IS NULL AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id) UNION ALL SELECT 'expense',id,project_id,worker_id,spent_on,amount_minor,approval_state,'owner_override' FROM expense WHERE approval_state='approved' AND invoice_id IS NULL AND billing_state='unlocked' AND billing_lock_id IS NULL AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='expense' AND rcl.original_id=expense.id) UNION ALL SELECT 'daily',d.id,d.project_id,d.worker_id,d.work_date,0,d.approval_state,'owner_override' FROM daily_report d WHERE d.approval_state='approved' AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='daily_report' AND rcl.original_id=d.id) AND NOT EXISTS (SELECT 1 FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id WHERE rs.source_type='daily_report' AND rs.source_id=d.id AND pr.state='final') UNION ALL SELECT 'technical',t.id,t.project_id,t.author_id,t.report_date,0,t.approval_state,'owner_override' FROM technical_report t WHERE t.approval_state='approved' AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='technical_report' AND rcl.original_id=t.id) AND NOT EXISTS (SELECT 1 FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id WHERE rs.source_type='technical_report' AND rs.source_id=t.id AND pr.state='final') UNION ALL ";
      const operational =
        principal.role === 'owner_admin'
          ? `${wantPending ? ownerPending : ''}${wantApproved ? ownerApproved : ''}`
          : '';
      const financeStage =
        "SELECT 'time' type,id,project_id,worker_id,work_date date,minutes amount,approval_state,'finance' review_stage FROM time_entry WHERE approval_state='approved' AND billability_state='pending' AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id) UNION ALL SELECT 'expense',id,project_id,worker_id,spent_on,amount_minor,approval_state,'finance' FROM expense WHERE approval_state='approved' AND finance_approved_at IS NULL AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='expense' AND rcl.original_id=expense.id)";
      const queuedSql = `${operational}${wantFinance ? financeStage : ''}`.replace(
        /\s*UNION ALL\s*$/u,
        '',
      );
      const queued = queuedSql ? this.sqlite.prepare(`${queuedSql} ORDER BY date`).all() : [];
      // The Finance review queue must expose the prerequisite for expense
      // approval. Read classification only for already-authorized queue rows.
      const withFinanceExpenseClassification = (rows: Array<Record<string, unknown>>) => {
        const expenseIds = rows
          .filter((row) => row.type === 'expense' && row.review_stage === 'finance')
          .map((row) => String(row.id));
        const states = new Map<string, string>();
        for (let offset = 0; offset < expenseIds.length; offset += 500) {
          const batch = expenseIds.slice(offset, offset + 500);
          const found = this.sqlite
            .prepare(
              `SELECT id,commercial_classification_state FROM expense WHERE id IN (${batch.map(() => '?').join(',')})`,
            )
            .all(...batch) as Array<{ id: string; commercial_classification_state: string }>;
          for (const row of found) states.set(row.id, row.commercial_classification_state);
        }
        return rows.map((row) =>
          row.type === 'expense' && row.review_stage === 'finance'
            ? {
                ...row,
                commercial_classification_state: states.get(String(row.id)) ?? 'unclassified',
              }
            : row,
        );
      };
      if (principal.role === 'finance_admin') {
        const retryableTime = !wantFinance
          ? []
          : this.sqlite
              .prepare(
                `SELECT 'time' type,t.id,t.project_id,t.worker_id,t.work_date date,t.minutes amount,
                    t.approval_state,'finance' review_stage
               FROM time_entry t
              WHERE t.approval_state='approved' AND t.billability_state='pending'
                AND EXISTS (
                  SELECT 1
                    FROM record_correction_link rcl
                    JOIN time_entry correction ON correction.id=rcl.correction_id
                   WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id
                     AND correction.approval_state='rejected'
                )
                AND NOT EXISTS (
                  SELECT 1
                    FROM record_correction_link rcl
                    JOIN time_entry correction ON correction.id=rcl.correction_id
                   WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id
                     AND correction.approval_state<>'rejected'
                )`,
              )
              .all();
        const retryableExpense = !wantFinance
          ? []
          : this.sqlite
              .prepare(
                `SELECT 'expense' type,e.id,e.project_id,e.worker_id,e.spent_on date,e.amount_minor amount,
                    e.approval_state,'finance' review_stage
               FROM expense e
              WHERE e.approval_state='approved' AND e.finance_approved_at IS NULL
                AND EXISTS (
                  SELECT 1
                    FROM record_correction_link rcl
                    JOIN expense correction ON correction.id=rcl.correction_id
                   WHERE rcl.record_type='expense' AND rcl.original_id=e.id
                     AND correction.approval_state='rejected'
                )
                AND NOT EXISTS (
                  SELECT 1
                    FROM record_correction_link rcl
                    JOIN expense correction ON correction.id=rcl.correction_id
                   WHERE rcl.record_type='expense' AND rcl.original_id=e.id
                     AND correction.approval_state<>'rejected'
                )`,
              )
              .all();
        return withFinanceExpenseClassification([
          ...queued,
          ...retryableTime,
          ...retryableExpense,
        ]).sort((left, right) => String(left.date).localeCompare(String(right.date)));
      }
      const retryableTime = !wantApproved
        ? []
        : this.sqlite
            .prepare(
              `SELECT 'time' type,t.id,t.project_id,t.worker_id,t.work_date date,t.minutes amount,
                  t.approval_state,'owner_override' review_stage
             FROM time_entry t
            WHERE t.approval_state='approved' AND t.invoice_id IS NULL
              AND t.billing_status='unlocked' AND t.billing_lock_id IS NULL AND t.locked_at IS NULL
              AND EXISTS (
                SELECT 1
                  FROM record_correction_link rcl
                  JOIN time_entry correction ON correction.id=rcl.correction_id
                 WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id
                   AND correction.approval_state='rejected'
              )
              AND NOT EXISTS (
                SELECT 1
                  FROM record_correction_link rcl
                  JOIN time_entry correction ON correction.id=rcl.correction_id
                 WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id
                   AND correction.approval_state<>'rejected'
              )`,
            )
            .all();
      const retryableExpense = !wantApproved
        ? []
        : this.sqlite
            .prepare(
              `SELECT 'expense' type,e.id,e.project_id,e.worker_id,e.spent_on date,e.amount_minor amount,
                  e.approval_state,'owner_override' review_stage
             FROM expense e
            WHERE e.approval_state='approved' AND e.invoice_id IS NULL
              AND e.billing_state='unlocked' AND e.billing_lock_id IS NULL
              AND EXISTS (
                SELECT 1
                  FROM record_correction_link rcl
                  JOIN expense correction ON correction.id=rcl.correction_id
                 WHERE rcl.record_type='expense' AND rcl.original_id=e.id
                   AND correction.approval_state='rejected'
              )
              AND NOT EXISTS (
                SELECT 1
                  FROM record_correction_link rcl
                  JOIN expense correction ON correction.id=rcl.correction_id
                 WHERE rcl.record_type='expense' AND rcl.original_id=e.id
                   AND correction.approval_state<>'rejected'
              )`,
            )
            .all();
      return withFinanceExpenseClassification([
        ...queued,
        ...retryableTime,
        ...retryableExpense,
      ]).sort((left, right) => String(left.date).localeCompare(String(right.date)));
    }
    if (principal.role !== 'project_manager')
      throw new AccessDeniedError('Project review required');
    const current = today();
    const ids = (
      this.sqlite
        .prepare(
          `SELECT project_id FROM project_member
            WHERE user_id=? AND status='active' AND can_review=1
              AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?)
            ORDER BY project_id`,
        )
        .all(principal.userId, current, current) as Array<{ project_id: string }>
    )
      .map((row) => row.project_id)
      .filter((projectId) => principal.projectIds.has(projectId));
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    const pmPending = `SELECT 'time' type,id,project_id,worker_id,work_date date,minutes amount,approval_state,'operational' review_stage FROM time_entry WHERE approval_state IN ('submitted','needs_changes') AND project_id IN (${placeholders}) UNION ALL SELECT 'expense',id,project_id,worker_id,spent_on,amount_minor,approval_state,'operational' FROM expense WHERE approval_state IN ('submitted','needs_changes') AND project_id IN (${placeholders}) UNION ALL SELECT 'daily',id,project_id,worker_id,work_date,0,approval_state,'report' FROM daily_report WHERE approval_state IN ('submitted','needs_changes') AND project_id IN (${placeholders}) UNION ALL SELECT 'technical',id,project_id,author_id,report_date,0,approval_state,'report' FROM technical_report WHERE approval_state IN ('submitted','needs_changes') AND project_id IN (${placeholders})`;
    const pmApproved = `SELECT 'time' type,id,project_id,worker_id,work_date date,minutes amount,approval_state,'correction' review_stage FROM time_entry WHERE approval_state='approved' AND invoice_id IS NULL AND billing_status='unlocked' AND billing_lock_id IS NULL AND locked_at IS NULL AND project_id IN (${placeholders}) AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='time_entry' AND rcl.original_id=time_entry.id) UNION ALL SELECT 'expense',id,project_id,worker_id,spent_on,amount_minor,approval_state,'correction' FROM expense WHERE approval_state='approved' AND invoice_id IS NULL AND billing_state='unlocked' AND billing_lock_id IS NULL AND project_id IN (${placeholders}) AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='expense' AND rcl.original_id=expense.id) UNION ALL SELECT 'daily',d.id,d.project_id,d.worker_id,d.work_date,0,d.approval_state,'correction' FROM daily_report d WHERE d.approval_state='approved' AND d.project_id IN (${placeholders}) AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='daily_report' AND rcl.original_id=d.id) AND NOT EXISTS (SELECT 1 FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id WHERE rs.source_type='daily_report' AND rs.source_id=d.id AND pr.state='final') UNION ALL SELECT 'technical',t.id,t.project_id,t.author_id,t.report_date,0,t.approval_state,'correction' FROM technical_report t WHERE t.approval_state='approved' AND t.project_id IN (${placeholders}) AND NOT EXISTS (SELECT 1 FROM record_correction_link rcl WHERE rcl.record_type='technical_report' AND rcl.original_id=t.id) AND NOT EXISTS (SELECT 1 FROM report_source rs JOIN period_report pr ON pr.id=rs.report_id WHERE rs.source_type='technical_report' AND rs.source_id=t.id AND pr.state='final')`;
    const pmParts = [...(wantPending ? [pmPending] : []), ...(wantApproved ? [pmApproved] : [])];
    const queued = pmParts.length
      ? this.sqlite
          .prepare(`${pmParts.join(' UNION ALL ')} ORDER BY date`)
          .all(...Array.from({ length: pmParts.length * 4 }, () => ids).flat())
      : [];
    const retryableTime = !wantApproved
      ? []
      : this.sqlite
          .prepare(
            `SELECT 'time' type,t.id,t.project_id,t.worker_id,t.work_date date,t.minutes amount,
                t.approval_state,'correction' review_stage
           FROM time_entry t
          WHERE t.approval_state='approved' AND t.invoice_id IS NULL
            AND t.billing_status='unlocked' AND t.billing_lock_id IS NULL AND t.locked_at IS NULL
            AND t.project_id IN (${placeholders})
            AND EXISTS (
              SELECT 1
                FROM record_correction_link rcl
                JOIN time_entry correction ON correction.id=rcl.correction_id
               WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id
                 AND correction.approval_state='rejected'
            )
            AND NOT EXISTS (
              SELECT 1
                FROM record_correction_link rcl
                JOIN time_entry correction ON correction.id=rcl.correction_id
               WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id
                 AND correction.approval_state<>'rejected'
            )`,
          )
          .all(...ids);
    const retryableExpense = !wantApproved
      ? []
      : this.sqlite
          .prepare(
            `SELECT 'expense' type,e.id,e.project_id,e.worker_id,e.spent_on date,e.amount_minor amount,
                e.approval_state,'correction' review_stage
           FROM expense e
          WHERE e.approval_state='approved' AND e.invoice_id IS NULL
            AND e.billing_state='unlocked' AND e.billing_lock_id IS NULL
            AND e.project_id IN (${placeholders})
            AND EXISTS (
              SELECT 1
                FROM record_correction_link rcl
                JOIN expense correction ON correction.id=rcl.correction_id
               WHERE rcl.record_type='expense' AND rcl.original_id=e.id
                 AND correction.approval_state='rejected'
            )
            AND NOT EXISTS (
              SELECT 1
                FROM record_correction_link rcl
                JOIN expense correction ON correction.id=rcl.correction_id
               WHERE rcl.record_type='expense' AND rcl.original_id=e.id
                 AND correction.approval_state<>'rejected'
            )`,
          )
          .all(...ids);
    return [...queued, ...retryableTime, ...retryableExpense]
      .filter((row) => row.review_stage !== 'operational' || !isBackOfficeProposal(this.sqlite, row.type === 'time' ? 'time_entry' : 'expense', String(row.id)))
      .filter(
        (row) => String(row.type) !== 'time' || !isSupplierTimeEntry(this.sqlite, String(row.id)),
      )
      .sort((left, right) => String(left.date).localeCompare(String(right.date)));
  }

  listInvoices(principal: Principal): readonly InvoiceListRow[] {
    this.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    const invoices = this.sqlite
      .prepare(
        // Current version of corrected invoices (migration 0092): number, total and due date.
        `SELECT i.id,i.project_id,${currentInvoiceColumnSql(this.sqlite, 'i', 'invoice_number')} invoice_number,
                i.stream_type,i.state,i.currency,
                ${currentInvoiceColumnSql(this.sqlite, 'i', 'total_minor')} total_minor,i.period_start,i.period_end,i.planned_issue_on,
                i.expected_collection_on,i.issued_at,${currentInvoiceColumnSql(this.sqlite, 'i', 'due_at')} due_at,
                i.version,i.pdf_status,i.pdf_generated_at,
                EXISTS(SELECT 1 FROM invoice_event e WHERE e.invoice_id=i.id AND e.event_type='void') voided,
                c.client_code,c.client_number,c.display_name client_name,
                p.project_number,p.cost_center_code,p.po_number,
                COALESCE(source_counts.count,0) invoice_source_count,
                COALESCE(line_counts.count,0) invoice_line_count
           FROM invoice i
           JOIN project p ON p.id=i.project_id
           JOIN client c ON c.id=p.client_id
           LEFT JOIN (
             SELECT invoice_id,COUNT(*) count FROM invoice_source GROUP BY invoice_id
           ) source_counts ON source_counts.invoice_id=i.id
           LEFT JOIN (
             SELECT invoice_id,COUNT(*) count FROM invoice_line GROUP BY invoice_id
           ) line_counts ON line_counts.invoice_id=i.id
          ORDER BY i.created_at DESC`,
      )
      .all() as InvoiceListSourceRow[];
    return invoices.map((invoice) => {
      if (invoice.state === 'void' || invoice.state === 'credited')
        return { ...invoice, paid_minor: '0' };
      const paid = (
        this.sqlite
          .prepare('SELECT CAST(amount_minor AS TEXT) amount FROM payment WHERE invoice_id=?')
          .all(invoice.id) as Array<{ amount: string }>
      ).reduce((sum, row) => sum + BigInt(row.amount), 0n);
      const reversed = (
        this.sqlite
          .prepare(
            'SELECT CAST(amount_minor AS TEXT) amount FROM invoice_payment_reversal_event WHERE invoice_id=?',
          )
          .all(invoice.id) as Array<{ amount: string }>
      ).reduce((sum, row) => sum + BigInt(row.amount), 0n);
      return { ...invoice, paid_minor: (paid - reversed).toString() };
    });
  }

  /** Invoice expense lines use the invoice snapshot amounts, including any cap allocation. */
  listProjectInvoiceExpenseLines(principal: Principal, projectId: string) {
    this.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    return this.sqlite
      .prepare(
        `SELECT i.id invoice_id,i.invoice_number,i.state invoice_state,i.currency,
                line.source_id expense_id,line.description,
                CAST(line.subtotal_minor AS TEXT) amount_minor
           FROM invoice i JOIN invoice_line line ON line.invoice_id=i.id
          WHERE i.project_id=? AND line.source_type='expense'
          ORDER BY i.created_at,i.id,line.rowid`,
      )
      .all(projectId) as Array<{
      invoice_id: string;
      invoice_number: string | null;
      invoice_state: string;
      currency: string;
      expense_id: string | null;
      description: string;
      amount_minor: string;
    }>;
  }

  setInvoicePlanningDates(
    principal: Principal,
    input: Readonly<{
      invoiceId: string;
      plannedIssueOn: string | null;
      expectedCollectionOn: string | null;
      expectedVersion: number;
    }>,
  ) {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1)
      throw new ValidationError('Invoice version is invalid');
    if (input.plannedIssueOn !== null)
      assertDate(input.plannedIssueOn, 'Planned invoice issue date');
    if (input.expectedCollectionOn !== null)
      assertDate(input.expectedCollectionOn, 'Expected collection date');
    // T66 (audit 2026-11-22): money cannot be expected before the invoice is issued.
    if (
      input.plannedIssueOn !== null &&
      input.expectedCollectionOn !== null &&
      input.expectedCollectionOn < input.plannedIssueOn
    )
      throw new ValidationError(INVOICE_COLLECTION_BEFORE_ISSUE);
    return this.transaction(() => {
      const invoice = this.sqlite
        .prepare('SELECT id,state,issued_at,version FROM invoice WHERE id=?')
        .get(input.invoiceId) as
        | { id: string; state: string; issued_at: string | null; version: number }
        | undefined;
      if (!invoice) throw new ValidationError('Invoice not found');
      if (
        invoice.issued_at ||
        ['issued', 'sent', 'partially_paid', 'paid', 'overdue', 'void', 'credited'].includes(
          invoice.state,
        )
      )
        throw new ConflictError('Issued invoice planning is immutable');
      const changed = this.sqlite
        .prepare(
          `UPDATE invoice
           SET planned_issue_on=?,expected_collection_on=?,updated_at=?,version=version+1
           WHERE id=? AND version=? AND issued_at IS NULL
             AND state NOT IN ('issued','sent','partially_paid','paid','overdue','void','credited')`,
        )
        .run(
          input.plannedIssueOn,
          input.expectedCollectionOn,
          now(),
          input.invoiceId,
          input.expectedVersion,
        );
      if (changed.changes !== 1) throw new ConflictError('Invoice changed before planning update');
      this.audit(principal, 'invoice.planning_update', 'invoice', input.invoiceId, {
        plannedIssueOn: input.plannedIssueOn,
        expectedCollectionOn: input.expectedCollectionOn,
        expectedVersion: input.expectedVersion,
        planningOnly: true,
      });
      return {
        invoiceId: input.invoiceId,
        plannedIssueOn: input.plannedIssueOn,
        expectedCollectionOn: input.expectedCollectionOn,
        version: input.expectedVersion + 1,
      };
    });
  }

  listActiveWorkers(principal: Principal) {
    return this.workforce.listActiveWorkers(principal);
  }

  listPlanningWorkerOptions(principal: Principal) {
    return this.workforce.listPlanningWorkerOptions(principal);
  }

  updateUserStatus(
    principal: Principal,
    userId: string,
    status: 'active' | 'suspended' | 'offboarded' | 'archived',
    /** T33: the owner's own words for the audit trail (suspend, offboard, restore). */
    reason?: string,
  ): void {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin')
      throw new AccessDeniedError('Owner administration required');
    const ownerReason = reason?.trim().slice(0, 2000) || undefined;
    this.assertLiveSession(principal);
    if (userId === principal.userId)
      throw new ValidationError('The owner cannot change their own status');
    const target = this.sqlite.prepare('SELECT id,status,role FROM user WHERE id=?').get(userId) as
      | { id: string; status: string; role: string }
      | undefined;
    if (!target) throw new ValidationError('User not found');
    if (target.role === 'owner_admin' && target.status === 'active' && status !== 'active') {
      const owners = this.sqlite
        .prepare("SELECT COUNT(*) AS count FROM user WHERE role='owner_admin' AND status='active'")
        .get() as { count: number };
      if (owners.count <= 1)
        throw new ConflictError('The last active owner cannot be offboarded or suspended');
    }
    this.transaction(() => {
      const changed = this.sqlite
        .prepare(
          "UPDATE user SET status=?,offboarded_at=CASE WHEN ? IN ('offboarded','archived') THEN COALESCE(offboarded_at,?) ELSE NULL END,updated_at=?,version=version+1 WHERE id=?",
        )
        .run(status, status, now(), now(), userId);
      if (Number(changed.changes) !== 1) throw new ValidationError('User status was not updated');
      if (status !== 'active')
        this.sqlite.prepare('DELETE FROM session WHERE user_id=?').run(userId);
      this.audit(principal, 'user.status.update', 'user', userId, {
        before: { status: target.status },
        after: { status },
        reason: ownerReason ?? `Owner set account status to ${status}`,
      });
    });
  }

  listBillingRules(principal: Principal) {
    this.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    return this.sqlite
      .prepare(
        `SELECT br.*,p.project_number,p.name project_name,p.timezone project_timezone,p.client_id,
                c.client_number,c.client_code,c.display_name client_name,
                c.legal_name client_legal_name,c.billing_address client_billing_address,
                tp.name tax_profile_name,le.code legal_entity_code,cc.name billing_contact_name,
                (SELECT bp.updated_at FROM billing_period bp
                  WHERE bp.billing_rule_id=br.id ORDER BY bp.updated_at DESC LIMIT 1) automation_last_run,
                (SELECT bp.state FROM billing_period bp
                  WHERE bp.billing_rule_id=br.id ORDER BY bp.updated_at DESC LIMIT 1) automation_last_result,
                (SELECT bp.reasons_json FROM billing_period bp
                  WHERE bp.billing_rule_id=br.id ORDER BY bp.updated_at DESC LIMIT 1) automation_blocking_reasons
           FROM billing_rule br
           JOIN project p ON p.id=br.project_id
           JOIN client c ON c.id=p.client_id
           LEFT JOIN tax_profile tp ON tp.id=br.tax_profile_id
           LEFT JOIN legal_entity le ON le.id=br.legal_entity_id
           LEFT JOIN client_contact cc ON cc.id=br.billing_contact_id
          ORDER BY p.project_number,br.stream_type`,
      )
      .all();
  }

  listFinanceProjects(principal: Principal) {
    this.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      throw new AccessDeniedError('Finance role required');
    return this.sqlite
      .prepare(
        `SELECT p.id,p.project_number,p.name,p.status,p.currency,p.client_id,p.po_number,
                c.payment_terms_days AS client_payment_terms_days,
                c.billing_email AS client_billing_email,
                c.po_reference AS client_po_reference
           FROM project p
           JOIN client c ON c.id=p.client_id
          ORDER BY p.project_number`,
      )
      .all();
  }
  updateWorkerProfile(
    principal: Principal,
    workerId: string,
    input: { name: string; email: string; role: string; joinedAt: string },
  ): void {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin')
      throw new AccessDeniedError('Owner administration required');
    this.assertLiveSession(principal);
    this.workforce.updateWorkerProfile(principal, workerId, input);
  }

  updateBillingRule(principal: Principal, ruleId: string, input: Record<string, unknown>): void {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    this.transaction(() => {
      const existing = this.sqlite
        .prepare(
          'SELECT id,project_id,stream_type,effective_from,effective_to FROM billing_rule WHERE id=?',
        )
        .get(ruleId) as
        | {
            id: string;
            project_id: string;
            stream_type: string;
            effective_from: string;
            effective_to: string | null;
          }
        | undefined;
      if (!existing) throw new ValidationError('Billing rule not found');
      if (input.includeExpenses !== undefined) {
        if (typeof input.includeExpenses !== 'boolean')
          throw new ValidationError('Include expenses must be true or false');
        if (input.includeExpenses && existing.stream_type !== 'labor')
          throw new ValidationError('Expenses can only be included in a labor billing stream');
        if (input.includeExpenses) {
          const conflictingMode = this.sqlite
            .prepare(
              `SELECT id FROM billing_rule WHERE project_id=? AND stream_type='expense' AND enabled=1
                 AND (effective_to IS NULL OR effective_to>=?)
                 AND (? IS NULL OR effective_from<=?) LIMIT 1`,
            )
            .get(
              existing.project_id,
              existing.effective_from,
              existing.effective_to,
              existing.effective_to,
            );
          if (conflictingMode)
            throw new ValidationError(
              'Combined labor and separate expense billing rules cannot overlap',
            );
        }
      }
      const notice =
        input.pastDueNotice === undefined ? undefined : String(input.pastDueNotice).trim();
      if (notice !== undefined && notice.length > 2000)
        throw new ValidationError('Past due notice is too long');
      const grouping = input.groupingMode;
      if (
        grouping !== undefined &&
        !['summary', 'detail', 'by_worker', 'by_day', 'by_category'].includes(String(grouping))
      )
        throw new ValidationError('Unsupported billing grouping');
      const paymentTerms = input.paymentTermsDays;
      if (
        paymentTerms !== undefined &&
        (!Number.isInteger(paymentTerms) || Number(paymentTerms) < 0 || Number(paymentTerms) > 365)
      )
        throw new ValidationError('Payment terms must be between 0 and 365 days');
      if (input.autoIssue === true || input.autoSend === true)
        throw new ValidationError('Automatic invoice issue and send are disabled');
      const recipient =
        input.recipientEmail === undefined
          ? undefined
          : String(input.recipientEmail).trim() || null;
      if (recipient !== undefined && recipient !== null && !/^\S+@\S+\.\S+$/.test(recipient))
        throw new ValidationError('Recipient email is invalid');
      const templateId =
        input.templateId === undefined
          ? undefined
          : controlledInvoiceTemplateId(
              assertText(String(input.templateId), 'Template ID', 100),
              existing.stream_type,
            );
      const poNumber =
        input.poNumberOverride === undefined
          ? undefined
          : String(input.poNumberOverride).trim() || null;
      const groupingValue = grouping === undefined ? null : String(grouping);
      const assignments = [
        'past_due_notice=COALESCE(?,past_due_notice)',
        'template_id=COALESCE(?,template_id)',
        'recipient_email=COALESCE(?,recipient_email)',
        'payment_terms_days=COALESCE(?,payment_terms_days)',
        'grouping_mode=COALESCE(?,grouping_mode)',
        'auto_generate_draft=COALESCE(?,auto_generate_draft)',
      ];
      const values: Array<string | number | bigint | null> = [
        notice ?? null,
        templateId ?? null,
        recipient ?? null,
        paymentTerms === undefined ? null : Number(paymentTerms),
        groupingValue,
        input.autoGenerateDraft === undefined ? null : input.autoGenerateDraft ? 1 : 0,
      ];
      // Omitted fields retain their value; an explicitly blank override removes
      // it so future drafts inherit the project's purchase reference.
      if (input.poNumberOverride !== undefined) {
        assignments.push('po_number_override=?');
        values.push(poNumber ?? null);
      }
      if (input.includeExpenses !== undefined) {
        assignments.push('include_expenses=?');
        values.push(input.includeExpenses ? 1 : 0);
      }
      if (Object.prototype.hasOwnProperty.call(input, 'fixedAmountMinor')) {
        const fixed = input.fixedAmountMinor;
        if (fixed !== null && typeof fixed !== 'bigint')
          throw new ValidationError('Fixed amount must use exact minor units');
        if (typeof fixed === 'bigint' && fixed < 0n)
          throw new ValidationError('Fixed amount cannot be negative');
        assignments.push('fixed_amount_minor=?');
        values.push(fixed === null ? null : safeInteger(fixed as bigint));
      }
      if (Object.prototype.hasOwnProperty.call(input, 'includedMinutes')) {
        const included = input.includedMinutes;
        if (
          included !== null &&
          (!Number.isInteger(included) || Number(included) < 0 || Number(included) > 10_000_000)
        )
          throw new ValidationError('Included minutes are invalid');
        assignments.push('included_minutes=?');
        values.push(included === null ? null : Number(included));
      }
      assignments.push('updated_at=?', 'version=version+1');
      values.push(now(), ruleId);
      this.sqlite
        .prepare(`UPDATE billing_rule SET ${assignments.join(',')} WHERE id=?`)
        .run(...values);
      invalidateDraftPresentation(this.sqlite, 'billing_rule_id=?', [ruleId]);
      this.audit(principal, 'billing_rule.update', 'billing_rule', ruleId, input);
    });
  }

  archiveBillingRule(principal: Principal, ruleId: string): void {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    this.transaction(() => {
      if (
        this.sqlite
          .prepare("SELECT 1 FROM invoice WHERE billing_rule_id=? AND state='approved' LIMIT 1")
          .get(ruleId)
      )
        throw new ConflictError(
          'Issue or recalculate approved invoices before archiving this billing rule',
        );
      const changed = this.sqlite
        .prepare(
          'UPDATE billing_rule SET enabled=0,effective_to=COALESCE(effective_to,?),updated_at=?,version=version+1 WHERE id=? AND enabled=1',
        )
        .run(today(), now(), ruleId);
      if (changed.changes !== 1) throw new ValidationError('Active billing rule not found');
      this.audit(principal, 'billing_rule.archive', 'billing_rule', ruleId, {});
    });
  }

  updateLegalEntity(principal: Principal, entityId: string, input: Record<string, unknown>): void {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin') throw new AccessDeniedError('Owner role required');
    this.assertLiveSession(principal);
    this.transaction(() => {
      const existing = this.sqlite
        .prepare("SELECT * FROM legal_entity WHERE id=? AND status='active'")
        .get(entityId) as
        | {
            legal_name: string;
            currency: Currency;
            billing_address: string;
            company_identifiers: string;
          }
        | undefined;
      if (!existing) throw new ValidationError('Active legal entity not found');
      const legalName =
        input.legalName === undefined
          ? existing.legal_name
          : assertText(String(input.legalName), 'Legal entity name', 300);
      const billingAddress =
        input.billingAddress === undefined
          ? existing.billing_address
          : assertText(String(input.billingAddress), 'Billing address', 2000);
      const companyIdentifiers =
        input.companyIdentifiers === undefined
          ? existing.company_identifiers
          : String(input.companyIdentifiers).trim();
      if (companyIdentifiers.length > 1000)
        throw new ValidationError('Tax or registration identifier is too long');
      const currency = input.currency === undefined ? existing.currency : String(input.currency);
      if (!isCurrency(currency))
        throw new ValidationError('Unsupported legal entity currency');
      this.assertLegalEntityCurrencyChangeAllowed(
        entityId,
        existing.currency,
        currency as Currency,
      );
      this.sqlite
        .prepare(
          'UPDATE legal_entity SET legal_name=?,currency=?,billing_address=?,company_identifiers=?,updated_at=?,version=version+1 WHERE id=?',
        )
        .run(legalName, currency, billingAddress, companyIdentifiers, now(), entityId);
      this.audit(principal, 'legal_entity.update', 'legal_entity', entityId, {});
    });
  }

  archiveLegalEntity(principal: Principal, entityId: string): void {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin') throw new AccessDeniedError('Owner role required');
    this.assertLiveSession(principal);
    this.transaction(() => {
      if (
        this.sqlite
          .prepare(
            "SELECT 1 FROM invoice i JOIN billing_rule br ON br.id=i.billing_rule_id WHERE br.legal_entity_id=? AND i.state='approved' LIMIT 1",
          )
          .get(entityId)
      )
        throw new ConflictError(
          'Issue or recalculate approved invoices before archiving this legal entity',
        );
      const changed = this.sqlite
        .prepare(
          "UPDATE legal_entity SET status='archived',updated_at=?,version=version+1 WHERE id=? AND status='active'",
        )
        .run(now(), entityId);
      if (changed.changes !== 1) throw new ValidationError('Active legal entity not found');
      this.audit(principal, 'legal_entity.archive', 'legal_entity', entityId, {});
    });
  }

  updateTaxProfile(principal: Principal, profileId: string, input: Record<string, unknown>): void {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    this.transaction(() => {
      const name =
        input.name === undefined
          ? undefined
          : assertText(String(input.name), 'Tax profile name', 160);
      const changed = this.sqlite
        .prepare(
          "UPDATE tax_profile SET name=COALESCE(?,name),version=version+1 WHERE id=? AND status='active'",
        )
        .run(name ?? null, profileId);
      if (changed.changes !== 1) throw new ValidationError('Active tax profile not found');
      this.audit(principal, 'tax_profile.update', 'tax_profile', profileId, input);
    });
  }

  archiveTaxProfile(principal: Principal, profileId: string): void {
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    this.transaction(() => {
      if (
        this.sqlite
          .prepare(
            "SELECT 1 FROM invoice i JOIN billing_rule br ON br.id=i.billing_rule_id WHERE br.tax_profile_id=? AND i.state='approved' LIMIT 1",
          )
          .get(profileId)
      )
        throw new ConflictError(
          'Issue or recalculate approved invoices before archiving this tax profile',
        );
      const changed = this.sqlite
        .prepare(
          "UPDATE tax_profile SET status='archived',effective_to=COALESCE(effective_to,?),version=version+1 WHERE id=? AND status='active'",
        )
        .run(today(), profileId);
      if (changed.changes !== 1) throw new ValidationError('Active tax profile not found');
      this.audit(principal, 'tax_profile.archive', 'tax_profile', profileId, {});
    });
  }

  deleteInvoice(
    principal: Principal,
    invoiceId: string,
    reason = 'Discarded from billing',
    expectedVersion?: number,
  ): void {
    if (principal.role === 'owner_admin') {
      discardOwnerInvoice(this.sqlite, principal, invoiceId, reason, expectedVersion);
      return;
    }
    this.assertActive(principal);
    if (!canManageBilling(principal)) throw new AccessDeniedError('Finance role required');
    this.assertLiveSession(principal);
    this.transaction(() => {
      const invoice = this.sqlite.prepare('SELECT state FROM invoice WHERE id=?').get(invoiceId) as
        | { state: string }
        | undefined;
      if (!invoice) throw new ValidationError('Invoice not found');
      if (invoice.state !== 'draft')
        throw new ConflictError('Issued or approved invoices cannot be deleted');
      const references = this.sqlite
        .prepare(
          'SELECT (SELECT COUNT(*) FROM invoice_line WHERE invoice_id=?) + (SELECT COUNT(*) FROM invoice_source WHERE invoice_id=?) AS count',
        )
        .get(invoiceId, invoiceId) as { count: number };
      if (references.count > 0)
        throw new ConflictError('Draft invoices with source lines must be superseded, not deleted');
      const changed = this.sqlite
        .prepare("DELETE FROM invoice WHERE id=? AND state='draft'")
        .run(invoiceId);
      if (changed.changes !== 1) throw new ConflictError('Invoice changed before deletion');
      this.audit(principal, 'invoice.delete_draft', 'invoice', invoiceId, {});
    });
  }

  deleteExpense(principal: Principal, expenseId: string, version: number): void {
    this.assertActive(principal);
    this.transaction(() => {
      const expense = this.sqlite
        .prepare(
          'SELECT project_id,spent_on,worker_id,approval_state,invoice_id,billing_state,billing_lock_id,version FROM expense WHERE id=?',
        )
        .get(expenseId) as
        | {
            project_id: string;
            spent_on: string;
            worker_id: string;
            approval_state: string;
            invoice_id: string | null;
            billing_state: string;
            billing_lock_id: string | null;
            version: number;
          }
        | undefined;
      if (!expense) throw new ValidationError('Expense not found');
      this.assertProjectObjectAccess(
        principal,
        expense.project_id,
        expense.spent_on,
        expense.worker_id,
      );
      if (expense.worker_id !== principal.userId && principal.role !== 'owner_admin')
        throw new AccessDeniedError('Expense ownership or admin rights required');
      if (
        this.sqlite
          .prepare('SELECT 1 FROM operational_time_expense_request WHERE expense_id=?')
          .get(expenseId)
      )
        throw new ConflictError('Linked time and meal drafts must be withdrawn together');
      if (
        this.sqlite
          .prepare('SELECT 1 FROM crew_expense_recorder WHERE expense_id=? LIMIT 1')
          .get(expenseId)
      )
        throw new ConflictError('Crew expense drafts must be withdrawn with a reason');
      if (expense.invoice_id || expense.billing_state !== 'unlocked' || expense.billing_lock_id)
        throw new ConflictError('Billed or locked expenses cannot be deleted');
      if (
        this.sqlite
          .prepare(
            'SELECT 1 FROM crew_shared_expense_allocation_group WHERE expense_id=? AND completed=1',
          )
          .get(expenseId)
      )
        throw new ConflictError(
          'This receipt is allocated across crew shifts and cannot be deleted. Create a documented correction instead.',
        );
      if (expense.approval_state === 'draft') {
        const changed = this.sqlite
          .prepare(
            "DELETE FROM expense WHERE id=? AND version=? AND approval_state='draft' AND invoice_id IS NULL AND billing_state='unlocked'",
          )
          .run(expenseId, version);
        if (changed.changes !== 1) throw new ConflictError('Expense changed before deletion');
        this.audit(principal, 'expense.delete_draft', 'expense', expenseId, { version });
        return;
      }
      throw new ConflictError(
        'Only never-submitted expense drafts can be deleted; use a reasoned correction',
      );
    });
  }

  withdrawLinkedTimeAndExpenseDrafts(
    principal: Principal,
    input: Readonly<{
      expenseId: string;
      expenseVersion: number;
      timeVersion: number;
      reason: string;
    }>,
  ): { timeId: string; expenseId: string; alreadyWithdrawn: boolean } {
    this.assertActive(principal);
    const reason = String(input.reason ?? '').trim();
    if (
      !input.expenseId ||
      !Number.isInteger(input.expenseVersion) ||
      input.expenseVersion < 1 ||
      !Number.isInteger(input.timeVersion) ||
      input.timeVersion < 1 ||
      reason.length > 2000
    )
      throw new ValidationError('Linked draft withdrawal is invalid');
    return this.transaction(() => {
      const pair = this.sqlite
        .prepare(
          `SELECT r.time_entry_id timeId,r.expense_id expenseId,r.actor_user_id actorId,
          t.project_id timeProject,t.worker_id timeWorker,t.work_date workDate,t.approval_state timeState,
          t.version timeVersion,t.invoice_id timeInvoice,t.billing_status timeBilling,t.billing_lock_id timeLock,t.locked_at timeLocked,t.submitted_at timeSubmitted,
          e.project_id expenseProject,e.worker_id expenseWorker,e.spent_on spentOn,e.time_entry_id expenseTimeId,
          e.category expenseCategory,e.approval_state expenseState,e.version expenseVersion,
          e.invoice_id expenseInvoice,e.billing_state expenseBilling,e.billing_lock_id expenseLock,
          e.submitted_at expenseSubmitted,e.approved_at expenseApproved,e.finance_approved_at expenseFinanceApproved,
          e.reimbursed_at reimbursedAt
        FROM operational_time_expense_request r
        JOIN time_entry t ON t.id=r.time_entry_id JOIN expense e ON e.id=r.expense_id
        WHERE r.expense_id=?`,
        )
        .get(input.expenseId) as Record<string, unknown> | undefined;
      if (!pair) throw new ConflictError('Linked time and meal draft pair is unavailable');
      const timeId = String(pair.timeId);
      const expenseId = String(pair.expenseId);
      this.assertProjectObjectAccess(
        principal,
        String(pair.timeProject),
        String(pair.workDate),
        String(pair.timeWorker),
      );
      if (
        principal.role !== 'owner_admin' &&
        (principal.role !== 'worker' || principal.userId !== pair.timeWorker)
      )
        throw new AccessDeniedError('Linked draft withdrawal access required');
      if (pair.timeState === 'void' && pair.expenseState === 'void')
        return { timeId, expenseId, alreadyWithdrawn: true };
      if (
        pair.timeState !== 'draft' ||
        pair.expenseState !== 'draft' ||
        pair.timeVersion !== input.timeVersion ||
        pair.expenseVersion !== input.expenseVersion ||
        pair.timeProject !== pair.expenseProject ||
        pair.timeWorker !== pair.expenseWorker ||
        pair.workDate !== pair.spentOn ||
        pair.expenseTimeId !== timeId ||
        pair.expenseCategory !== 'meals' ||
        pair.timeInvoice ||
        pair.timeLock ||
        pair.timeLocked ||
        pair.timeSubmitted ||
        pair.timeBilling !== 'unlocked' ||
        pair.expenseInvoice ||
        pair.expenseLock ||
        pair.expenseBilling !== 'unlocked' ||
        pair.expenseSubmitted ||
        pair.expenseApproved ||
        pair.expenseFinanceApproved ||
        pair.reimbursedAt ||
        this.sqlite
          .prepare('SELECT 1 FROM approval_event WHERE entity_id IN (?,?) LIMIT 1')
          .get(timeId, expenseId) ||
        this.sqlite
          .prepare('SELECT 1 FROM report_time_link WHERE time_entry_id=? LIMIT 1')
          .get(timeId) ||
        this.sqlite
          .prepare('SELECT 1 FROM expense WHERE time_entry_id=? AND id<>? LIMIT 1')
          .get(timeId, expenseId) ||
        this.sqlite
          .prepare(
            'SELECT 1 FROM record_correction_link WHERE original_id IN (?,?) OR correction_id IN (?,?) LIMIT 1',
          )
          .get(timeId, expenseId, timeId, expenseId) ||
        this.sqlite
          .prepare('SELECT 1 FROM crew_shared_expense_allocation WHERE time_entry_id=? LIMIT 1')
          .get(timeId) ||
        this.sqlite
          .prepare('SELECT 1 FROM crew_shared_expense_allocation_group WHERE expense_id=? LIMIT 1')
          .get(expenseId)
      )
        throw new ConflictError('Linked time and meal drafts changed before withdrawal');
      const timestamp = now();
      const timeChanged = this.sqlite
        .prepare(
          "UPDATE time_entry SET approval_state='void',updated_at=?,version=version+1 WHERE id=? AND approval_state='draft' AND version=?",
        )
        .run(timestamp, timeId, input.timeVersion);
      const expenseChanged = this.sqlite
        .prepare(
          "UPDATE expense SET approval_state='void',updated_at=?,version=version+1 WHERE id=? AND approval_state='draft' AND version=?",
        )
        .run(timestamp, expenseId, input.expenseVersion);
      if (timeChanged.changes !== 1 || expenseChanged.changes !== 1)
        throw new ConflictError('Linked time and meal drafts changed before withdrawal');
      for (const [entityType, entityId] of [
        ['time', timeId],
        ['expense', expenseId],
      ] as const)
        this.sqlite
          .prepare(
            'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
          )
          .run(
            newId(),
            entityType,
            entityId,
            'draft',
            'void',
            principal.userId,
            `Withdrawn linked time and meal drafts: ${reason}`,
            timestamp,
          );
      const auditDetails = {
        timeId,
        expenseId,
        reason,
        linkedPairWithdrawal: true,
        ownerOverride: principal.role === 'owner_admin' && principal.userId !== pair.actorId,
      };
      this.audit(principal, 'time.void', 'time_entry', timeId, auditDetails);
      this.audit(principal, 'expense.void', 'expense', expenseId, auditDetails);
      return { timeId, expenseId, alreadyWithdrawn: false };
    });
  }

  updateSkill(principal: Principal, skillId: string, input: { name?: string }): void {
    return this.workforce.updateSkill(principal, skillId, input);
  }

  deleteSkill(principal: Principal, skillId: string): void {
    return this.workforce.deleteSkill(principal, skillId);
  }

  deleteWorkerSkill(principal: Principal, workerId: string, skillId: string): void {
    return this.workforce.deleteWorkerSkill(principal, workerId, skillId);
  }

  updateClient(
    principal: Principal,
    clientId: string,
    input: Partial<ClientInput>,
    expectedVersion: number,
  ): void {
    return this.clients.updateClient(principal, clientId, input, expectedVersion);
  }

  archiveClient(principal: Principal, clientId: string): void {
    const current = this.sqlite
      .prepare('SELECT status,version FROM client WHERE id=?')
      .get(clientId) as { status: LifecycleEntityState; version: number } | undefined;
    if (!current) throw new ValidationError('Client not found');
    this.transitionClient(principal, {
      clientId,
      status: 'archived',
      version: current.version,
      reason: 'Archived by an authorized administrator',
    });
  }

  updateClientContact(
    principal: Principal,
    contactId: string,
    input: Partial<Omit<ClientContactInput, 'clientId'>>,
  ): void {
    return this.clients.updateClientContact(principal, contactId, input);
  }

  deleteClientContact(principal: Principal, contactId: string): void {
    return this.clients.deleteClientContact(principal, contactId);
  }

  updateAssignment(
    principal: Principal,
    assignmentId: string,
    input: Partial<Omit<AssignmentInput, 'projectId' | 'workerId'>> & {
      version: number;
      assignmentRole?: string;
      resolveOutsideTime?: boolean;
      reason?: string;
    },
  ): void {
    return this.workforce.updateAssignment(principal, assignmentId, input);
  }

  previewAssignmentDates(
    principal: Principal,
    assignmentId: string,
    input: { startsOn?: string; endsOn?: string },
  ) {
    return this.workforce.previewAssignmentDates(principal, assignmentId, input);
  }

  deleteAssignment(
    principal: Principal,
    assignmentId: string,
    input: { reason?: string; version?: number; requireNoRecords?: boolean } = {},
  ): void {
    return this.workforce.deleteAssignment(principal, assignmentId, input);
  }

  removeAssignment(
    principal: Principal,
    assignmentId: string,
    input: AssignmentRemovalInput,
  ): { discarded: number; rejected: number } {
    return this.workforce.removeAssignment(principal, assignmentId, input);
  }

  previewAssignmentRemoval(
    principal: Principal,
    assignmentId: string,
    input: { endsOn?: string } = {},
  ) {
    return this.workforce.previewAssignmentRemoval(principal, assignmentId, input);
  }

  listAssignments(principal: Principal) {
    return this.workforce.listAssignments(principal);
  }

  deleteTime(principal: Principal, timeId: string, version: number): void {
    this.assertActive(principal);
    const scope = this.sqlite
      .prepare('SELECT project_id,worker_id,work_date FROM time_entry WHERE id=?')
      .get(timeId) as { project_id: string; worker_id: string; work_date: string } | undefined;
    if (!scope) throw new ValidationError('Time entry not found');
    this.assertProjectObjectAccess(principal, scope.project_id, scope.work_date, scope.worker_id);
    // Owner decision 2026-11-30 (office review): a PM changes or deletes on someone's
    // behalf only what he recorded for them, never the person's own draft.
    if (
      principal.role === 'project_manager' &&
      scope.worker_id !== principal.userId &&
      !this.managerRecorded(principal, 'time_entry', timeId)
    )
      throw new AccessDeniedError('Only the person can change their own draft');
    this.time.deleteTime(principal, timeId, version);
  }

  updateProject(
    principal: Principal,
    input: {
      projectId: string;
      version?: number;
      costCenterCode?: string | null;
      /** Manual reference; '' rebuilds it from client code + cost center. */
      projectNumber?: string | null;
      name?: string;
      poNumber?: string | null;
      /** @deprecated Lifecycle status must be changed through transitionProject. */
      status?: string;
      description?: string | null;
      projectAlias?: string | null;
      timezone?: string;
      billingModel?: string;
      onsiteManager?: string | null;
      siteLocation?: string | null;
      onsiteContactId?: string | null;
      /** Office of the client the invoices go to (migration 0104); null = client address. */
      clientOfficeId?: string | null;
      siteName?: string | null;
      country?: string | null;
      projectManagerId?: string | null;
      expectedHoursPerDay?: number | string;
      expectedMinutesPerDay?: number;
      clientDailyMinimumHours?: number | string | null;
      clientDailyMinimumMinutes?: number | null;
      budgetMinor?: bigint | null;
      revenueBudgetMinor?: bigint | null;
      poCapMinor?: bigint | null;
      fixedPriceMinor?: bigint | null;
      laborBudgetMinutes?: number | null;
      travelBudgetMinor?: bigint | null;
      expenseBudgetMinor?: bigint | null;
      otherCostBudgetMinor?: bigint | null;
      plannedMinutes?: number | null;
      contractNumber?: string | null;
      startDate?: string | null;
      plannedEndDate?: string | null;
      /** @deprecated The close transition owns the actual close date. */
      actualEndDate?: string | null;
      budgetType?: string;
      weeklyCloseEnabled?: boolean;
      dailyReportRequired?: boolean;
      technicalReportingRequired?: boolean;
      notes?: string | null;
    },
  ): void {
    this.assertActive(principal);
    if (!canManageClients(principal))
      throw new AccessDeniedError('Project administration required');
    const allowedBillingModels = [
      'tm',
      'tm_daily_minimum',
      'all_in',
      'capped_tm',
      'milestone',
      'hybrid',
      'internal',
    ];
    this.transaction(() => {
      const existing = this.sqlite
        .prepare('SELECT * FROM project WHERE id=?')
        .get(input.projectId) as Record<string, unknown> | undefined;
      if (!existing) throw new ValidationError('Project not found');
      if (input.version !== undefined && input.version !== Number(existing.version))
        throw new ConflictError('Project changed before update');
      if (input.status !== undefined && input.status !== String(existing.status))
        throw new ConflictError('Project status must be changed through transitionProject');
      const requestedActualEnd =
        input.actualEndDate === undefined ||
        input.actualEndDate === null ||
        input.actualEndDate.trim() === ''
          ? null
          : input.actualEndDate;
      if (
        input.actualEndDate !== undefined &&
        requestedActualEnd !== (existing.actual_end_date as string | null)
      )
        throw new ConflictError('Project close date must be changed through transitionProject');
      const textOrNull = (
        value: string | null | undefined,
        field: string,
        max = 5000,
      ): string | null => {
        if (value === undefined) return null;
        if (value === null || value.trim() === '') return null;
        return assertText(value, field, max);
      };
      const boundedInteger = (
        value: number | null | undefined,
        field: string,
        maximum?: number,
      ): number | null => {
        if (value === undefined || value === null) return null;
        if (!Number.isInteger(value) || value < 0 || (maximum !== undefined && value > maximum))
          throw new ValidationError(`${field} is invalid`);
        return value;
      };
      const boundedMoney = (value: bigint | null | undefined, field: string): number | null => {
        if (value === undefined || value === null) return null;
        if (value < 0n) throw new ValidationError(`${field} cannot be negative`);
        return safeInteger(value);
      };
      const dateOrNull = (value: string | null | undefined, field: string): string | null => {
        if (value === undefined || value === null || value.trim() === '') return null;
        assertDate(value, field);
        return value;
      };
      const name =
        input.name === undefined
          ? String(existing.name)
          : assertText(input.name, 'Project name', 200);
      const poNumber =
        input.poNumber === undefined
          ? (existing.po_number as string | null)
          : textOrNull(input.poNumber, 'PO / reference', 200);
      const billingModel =
        input.billingModel === undefined ? String(existing.billing_model) : input.billingModel;
      if (!allowedBillingModels.includes(billingModel))
        throw new ValidationError('Invalid commercial model');
      const timezone =
        input.timezone === undefined
          ? String(existing.timezone)
          : assertText(input.timezone, 'Timezone', 80);
      if (input.timezone !== undefined && !isValidIanaTimeZone(timezone))
        throw new ValidationError('Project timezone must be a valid IANA time zone');
      // Blank expected hours mean "no expectation" (stored as 0).
      const expectedMinutesPerDay =
        input.expectedHoursPerDay !== undefined && input.expectedHoursPerDay !== ''
          ? boundedInteger(
              Math.round(Number(input.expectedHoursPerDay) * 60),
              'Expected hours per day',
              1440,
            )!
          : input.expectedHoursPerDay === ''
            ? 0
            : input.expectedMinutesPerDay === undefined
              ? Number(existing.expected_minutes_per_day ?? 0)
              : (boundedInteger(input.expectedMinutesPerDay, 'Expected minutes per day', 1440) ??
                0);
      const clientDailyMinimumMinutes =
        input.clientDailyMinimumHours !== undefined
          ? input.clientDailyMinimumHours === null || input.clientDailyMinimumHours === ''
            ? null
            : boundedInteger(
                Math.round(Number(input.clientDailyMinimumHours) * 60),
                'Client daily minimum hours',
                1440,
              )
          : input.clientDailyMinimumMinutes === undefined
            ? (existing.client_daily_minimum_minutes as number | null)
            : boundedInteger(input.clientDailyMinimumMinutes, 'Client daily minimum', 1440);
      const laborBudgetMinutes =
        input.laborBudgetMinutes === undefined
          ? (existing.labor_budget_minutes as number | null)
          : boundedInteger(input.laborBudgetMinutes, 'Labor budget minutes');
      const plannedMinutes =
        input.plannedMinutes === undefined
          ? (existing.planned_minutes as number | null)
          : boundedInteger(input.plannedMinutes, 'Planned minutes');
      const startDate =
        input.startDate === undefined
          ? (existing.start_date as string | null)
          : dateOrNull(input.startDate, 'Start date');
      const plannedEndDate =
        input.plannedEndDate === undefined
          ? (existing.planned_end_date as string | null)
          : dateOrNull(input.plannedEndDate, 'Planned end date');
      if (startDate && plannedEndDate && plannedEndDate < startDate)
        throw new ValidationError('Planned end date must follow the start date');
      const previousProjectManagerId =
        (existing.project_manager_id as string | null | undefined) ?? null;
      const nextProjectManagerId =
        input.projectManagerId === undefined
          ? previousProjectManagerId
          : input.projectManagerId || null;
      const projectManagerChanged =
        input.projectManagerId !== undefined && nextProjectManagerId !== previousProjectManagerId;
      if (input.projectManagerId) {
        const manager = this.sqlite
          .prepare("SELECT 1 FROM user WHERE id=? AND role='project_manager' AND status='active'")
          .get(input.projectManagerId);
        if (!manager) throw new ValidationError('Active project manager not found');
      }
      const siteSettings = projectSiteSettings(
        this.sqlite,
        String(existing.client_id),
        input,
        existing,
        (message) => {
          throw new ValidationError(message);
        },
      );
      const updates: Array<[string, string | number | null]> = [
        ...siteSettings,
        [
          'cost_center_code',
          input.costCenterCode === undefined
            ? (existing.cost_center_code as string | null)
            : assertText(input.costCenterCode ?? '', 'Cost center code', 120),
        ],
        ['name', name],
        ['po_number', poNumber],
        [
          'description',
          input.description === undefined
            ? (existing.description as string | null)
            : textOrNull(input.description, 'Description'),
        ],
        [
          'project_alias',
          input.projectAlias === undefined
            ? (existing.project_alias as string | null)
            : textOrNull(input.projectAlias, 'Project alias', 120),
        ],
        ['timezone', timezone],
        ['billing_model', billingModel],
        [
          'site_name',
          input.siteName === undefined
            ? (existing.site_name as string | null)
            : textOrNull(input.siteName, 'Site name', 200),
        ],
        [
          'country',
          input.country === undefined
            ? (existing.country as string | null)
            : textOrNull(input.country, 'Country', 80),
        ],
        [
          'project_manager_id',
          input.projectManagerId === undefined
            ? (existing.project_manager_id as string | null)
            : input.projectManagerId,
        ],
        ['expected_minutes_per_day', expectedMinutesPerDay],
        ['client_daily_minimum_minutes', clientDailyMinimumMinutes],
        [
          'budget_minor',
          input.budgetMinor === undefined
            ? (existing.budget_minor as number | null)
            : boundedMoney(input.budgetMinor, 'Legacy project budget'),
        ],
        [
          'revenue_budget_minor',
          input.revenueBudgetMinor === undefined
            ? (existing.revenue_budget_minor as number | null)
            : boundedMoney(input.revenueBudgetMinor, 'Revenue budget'),
        ],
        [
          'po_cap_minor',
          input.poCapMinor === undefined
            ? (existing.po_cap_minor as number | null)
            : boundedMoney(input.poCapMinor, 'PO cap'),
        ],
        [
          'fixed_price_minor',
          input.fixedPriceMinor === undefined
            ? (existing.fixed_price_minor as number | null)
            : boundedMoney(input.fixedPriceMinor, 'Fixed price'),
        ],
        ['labor_budget_minutes', laborBudgetMinutes],
        [
          'travel_budget_minor',
          input.travelBudgetMinor === undefined
            ? (existing.travel_budget_minor as number | null)
            : boundedMoney(input.travelBudgetMinor, 'Travel budget'),
        ],
        [
          'expense_budget_minor',
          input.expenseBudgetMinor === undefined
            ? (existing.expense_budget_minor as number | null)
            : boundedMoney(input.expenseBudgetMinor, 'Expense budget'),
        ],
        [
          'other_cost_budget_minor',
          input.otherCostBudgetMinor === undefined
            ? (existing.other_cost_budget_minor as number | null)
            : boundedMoney(input.otherCostBudgetMinor, 'Other cost budget'),
        ],
        ['planned_minutes', plannedMinutes],
        [
          'contract_number',
          input.contractNumber === undefined
            ? (existing.contract_number as string | null)
            : textOrNull(input.contractNumber, 'Contract number', 200),
        ],
        ['start_date', startDate],
        ['planned_end_date', plannedEndDate],
        [
          'budget_type',
          input.budgetType === undefined
            ? String(existing.budget_type ?? 'none')
            : assertText(input.budgetType, 'Budget type', 80),
        ],
        [
          'weekly_close_enabled',
          input.weeklyCloseEnabled === undefined
            ? Number(existing.weekly_close_enabled ?? 0)
            : input.weeklyCloseEnabled
              ? 1
              : 0,
        ],
        [
          'daily_report_required',
          input.dailyReportRequired === undefined
            ? Number(existing.daily_report_required ?? 0)
            : input.dailyReportRequired
              ? 1
              : 0,
        ],
        [
          'technical_reporting_required',
          input.technicalReportingRequired === undefined
            ? Number(existing.technical_reporting_required ?? 0)
            : input.technicalReportingRequired
              ? 1
              : 0,
        ],
        [
          'notes',
          input.notes === undefined
            ? (existing.notes as string | null)
            : textOrNull(input.notes, 'Notes'),
        ],
      ];
      {
        const costCenterCode = String(
          updates.find(([field]) => field === 'cost_center_code')?.[1] ?? '',
        );
        const costCenterChanged =
          input.costCenterCode !== undefined && costCenterCode !== existing.cost_center_code;
        let nextNumber: string | null = null;
        if (input.projectNumber !== undefined && input.projectNumber !== null) {
          if (input.projectNumber.trim()) {
            nextNumber = manualProjectNumber(input.projectNumber);
            if (
              nextNumber.toLowerCase() !== String(existing.project_number).toLowerCase() &&
              this.sqlite
                .prepare('SELECT 1 FROM project WHERE lower(project_number)=lower(?) AND id<>?')
                .get(nextNumber, input.projectId)
            )
              throw new ValidationError('Project reference is already used by another project');
          } else {
            const client = this.sqlite
              .prepare('SELECT client_number,client_code FROM client WHERE id=?')
              .get(String(existing.client_id)) as
              | { client_number: string; client_code: string | null }
              | undefined;
            if (!client) throw new ValidationError('Project client not found');
            nextNumber = uniqueProjectNumber(
              this.sqlite,
              projectReferenceBase(client.client_code, client.client_number, costCenterCode),
              input.projectId,
            );
          }
        } else if (
          costCenterChanged &&
          !this.sqlite.prepare('SELECT 1 FROM invoice WHERE project_id=? LIMIT 1').get(input.projectId)
        ) {
          // A new cost center alone rebuilds the reference only before invoicing;
          // invoiced projects change their reference only when edited explicitly.
          const client = this.sqlite
            .prepare('SELECT client_number,client_code FROM client WHERE id=?')
            .get(String(existing.client_id)) as
            | { client_number: string; client_code: string | null }
            | undefined;
          if (client)
            nextNumber = uniqueProjectNumber(
              this.sqlite,
              projectReferenceBase(client.client_code, client.client_number, costCenterCode),
              input.projectId,
            );
        }
        // Issued invoices keep their frozen snapshot text; the live reference
        // may change (owner decision 2026-11-16).
        if (nextNumber && nextNumber !== existing.project_number)
          updates.push(['project_number', nextNumber]);
      }
      const changed = this.sqlite
        .prepare(
          `UPDATE project SET ${updates.map(([field]) => `${field}=?`).join(',')},updated_at=?,version=version+1 WHERE id=?${input.version !== undefined ? ' AND version=?' : ''}`,
        )
        .run(
          ...updates.map(([, value]) => value),
          now(),
          input.projectId,
          ...(input.version !== undefined ? [input.version] : []),
        );
      if (changed.changes !== 1) throw new ConflictError('Project changed before update');
      if ((poNumber ?? '') !== String(existing.po_number ?? ''))
        releaseCopiedStreamPurchaseOrders(
          this.sqlite,
          principal,
          input.projectId,
          existing.po_number as string | null,
        );
      if (expectedMinutesPerDay !== Number(existing.expected_minutes_per_day ?? 0)) {
        // Keep the weekly expectation used by time screens in step with the
        // project setting. An all-zero schedule means "no expectation".
        const scheduleId = newId();
        const effectiveFrom = todayInTimezone(timezone);
        this.sqlite
          .prepare(
            'INSERT INTO schedule(id,project_id,timezone,monday_minutes,tuesday_minutes,wednesday_minutes,thursday_minutes,friday_minutes,saturday_minutes,sunday_minutes,effective_from) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          )
          .run(
            scheduleId,
            input.projectId,
            timezone,
            ...Array.from({ length: 6 }, () => expectedMinutesPerDay),
            0,
            effectiveFrom,
          );
        this.sqlite
          .prepare('UPDATE project SET expected_schedule_id=? WHERE id=?')
          .run(scheduleId, input.projectId);
        this.audit(principal, 'schedule.create', 'schedule', scheduleId, {
          projectId: input.projectId,
          expectedMinutesPerDay,
        });
      }
      if (projectManagerChanged && previousProjectManagerId) {
        // Team memberships that only gained review rights by becoming project
        // manager stay on the team and give those rights back.
        const reusedMemberships = this.sqlite
          .prepare(
            `SELECT pm.id,
                    (SELECT json_extract(a.details_json,'$.previousCanReview') FROM audit_event a
                      WHERE a.entity_type='project_member' AND a.entity_id=pm.id
                        AND a.action='assignment.update'
                        AND json_extract(a.details_json,'$.operation')='set_project_manager'
                      ORDER BY a.occurred_at DESC,a.id DESC LIMIT 1) previous_can_review,
                    (SELECT json_extract(a.details_json,'$.reusedTeamMembership') FROM audit_event a
                      WHERE a.entity_type='project_member' AND a.entity_id=pm.id
                        AND a.action='assignment.update'
                        AND json_extract(a.details_json,'$.operation')='set_project_manager'
                      ORDER BY a.occurred_at DESC,a.id DESC LIMIT 1) reused
               FROM project_member pm
              WHERE pm.project_id=? AND pm.user_id=? AND pm.assignment_role<>'project_manager'
                AND pm.status='active' AND pm.can_review=1`,
          )
          .all(input.projectId, previousProjectManagerId) as Array<{
          id: string;
          previous_can_review: number | null;
          reused: number | null;
        }>;
        for (const membership of reusedMemberships) {
          if (membership.reused !== 1 || membership.previous_can_review !== 0) continue;
          this.sqlite
            .prepare(
              "UPDATE project_member SET can_review=0,updated_at=?,version=version+1 WHERE id=? AND status='active'",
            )
            .run(now(), membership.id);
          this.audit(principal, 'assignment.update', 'project_member', membership.id, {
            operation: 'replace_project_manager',
            projectId: input.projectId,
            workerId: previousProjectManagerId,
            canReview: false,
          });
        }
        const previousMemberships = this.sqlite
          .prepare(
            "SELECT id,starts_on,ends_on FROM project_member WHERE project_id=? AND user_id=? AND assignment_role='project_manager' AND status='active'",
          )
          .all(input.projectId, previousProjectManagerId) as Array<{
          id: string;
          starts_on: string;
          ends_on: string | null;
        }>;
        const effectiveDate = today();
        for (const membership of previousMemberships) {
          const endsOn =
            membership.starts_on > effectiveDate
              ? membership.starts_on
              : membership.ends_on && membership.ends_on < effectiveDate
                ? membership.ends_on
                : effectiveDate;
          if (endsOn < membership.starts_on)
            throw new ConflictError('Project manager assignment history is inconsistent');
          const deactivated = this.sqlite
            .prepare(
              "UPDATE project_member SET status='inactive',ends_on=?,updated_at=?,version=version+1 WHERE id=? AND status='active'",
            )
            .run(endsOn, now(), membership.id);
          if (deactivated.changes !== 1)
            throw new ConflictError('Project manager assignment changed before replacement');
          this.audit(principal, 'assignment.delete', 'project_member', membership.id, {
            operation: 'replace_project_manager',
            projectId: input.projectId,
            workerId: previousProjectManagerId,
            assignmentRole: 'project_manager',
            endsOn,
          });
        }
      }
      if (projectManagerChanged && nextProjectManagerId) {
        const requestedManagerStartDate = startDate ?? today();
        const occupiedStartDates = new Set(
          (
            this.sqlite
              .prepare('SELECT starts_on FROM project_member WHERE project_id=? AND user_id=?')
              .all(input.projectId, nextProjectManagerId) as Array<{ starts_on: string }>
          ).map((row) => row.starts_on),
        );
        let managerStartDate = requestedManagerStartDate;
        if (occupiedStartDates.has(managerStartDate)) {
          const lowerBound = startDate ?? today();
          if (requestedManagerStartDate > today()) {
            let candidate = requestedManagerStartDate;
            while (occupiedStartDates.has(candidate)) candidate = shiftIsoDate(candidate, 1);
            managerStartDate = candidate;
          } else {
            let candidate = today();
            while (candidate >= lowerBound && occupiedStartDates.has(candidate))
              candidate = shiftIsoDate(candidate, -1);
            if (candidate >= lowerBound && !occupiedStartDates.has(candidate))
              managerStartDate = candidate;
            else {
              candidate = today();
              while (occupiedStartDates.has(candidate)) candidate = shiftIsoDate(candidate, 1);
              managerStartDate = candidate;
            }
          }
        }
        assertOperationalProject(this.sqlite, input.projectId);
        const existingMembership = this.sqlite
          .prepare(
            "SELECT id,status FROM project_member WHERE project_id=? AND user_id=? AND assignment_role='project_manager' AND (status='active' OR starts_on=?) ORDER BY status='active' DESC,starts_on DESC,id LIMIT 1",
          )
          .get(input.projectId, nextProjectManagerId, managerStartDate) as
          | { id: string; status: string }
          | undefined;
        // A person already on the team keeps that single membership: it gains
        // review rights instead of a second, overlapping row (duplicate rows
        // broke the Time and Planning screens).
        const teamMembership = existingMembership
          ? undefined
          : (this.sqlite
              .prepare(
                "SELECT id,can_review FROM project_member WHERE project_id=? AND user_id=? AND status='active' AND (ends_on IS NULL OR ends_on>=?) ORDER BY starts_on,id LIMIT 1",
              )
              .get(input.projectId, nextProjectManagerId, today()) as
              | { id: string; can_review: number }
              | undefined);
        if (teamMembership) {
          const promoted = this.sqlite
            .prepare(
              "UPDATE project_member SET can_review=1,updated_at=?,version=version+1 WHERE id=? AND status='active'",
            )
            .run(now(), teamMembership.id);
          if (promoted.changes !== 1)
            throw new ConflictError('Project manager assignment changed before activation');
          this.audit(principal, 'assignment.update', 'project_member', teamMembership.id, {
            operation: 'set_project_manager',
            projectId: input.projectId,
            workerId: nextProjectManagerId,
            reusedTeamMembership: true,
            previousCanReview: teamMembership.can_review === 1,
            canReview: true,
          });
        } else if (existingMembership) {
          const activated = this.sqlite
            .prepare(
              "UPDATE project_member SET assignment_role='project_manager',ends_on=NULL,can_review=1,status='active',updated_at=?,version=version+1 WHERE id=?",
            )
            .run(now(), existingMembership.id);
          if (activated.changes !== 1)
            throw new ConflictError('Project manager assignment changed before activation');
          this.audit(principal, 'assignment.update', 'project_member', existingMembership.id, {
            operation: 'set_project_manager',
            projectId: input.projectId,
            workerId: nextProjectManagerId,
            assignmentRole: 'project_manager',
            canReview: true,
          });
        } else {
          const membershipId = newId();
          this.sqlite
            .prepare(
              'INSERT INTO project_member(id,project_id,user_id,assignment_role,starts_on,ends_on,planned_minutes,can_review,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
            )
            .run(
              membershipId,
              input.projectId,
              nextProjectManagerId,
              'project_manager',
              managerStartDate,
              null,
              null,
              1,
              'active',
              now(),
              now(),
            );
          this.audit(principal, 'assignment.create', 'project_member', membershipId, {
            operation: 'set_project_manager',
            projectId: input.projectId,
            workerId: nextProjectManagerId,
            assignmentRole: 'project_manager',
            canReview: true,
          });
        }
      }
      this.audit(principal, 'project.update', 'project', input.projectId, {
        fields: Object.fromEntries(updates),
        ...(projectManagerChanged
          ? {
              projectManager: {
                from: previousProjectManagerId,
                to: nextProjectManagerId,
              },
            }
          : {}),
      });
    });
  }

  listAllWorkers(principal: Principal): Record<string, unknown>[] {
    return this.workforce.listAllWorkers(principal) as Record<string, unknown>[];
  }

  listOwnDocuments(principal: Principal): Record<string, unknown>[] {
    return this.listDocuments(principal) as Record<string, unknown>[];
  }

  reserveUpload(
    principal: Principal,
    input: Parameters<V3Repository['reserveUpload']>[1],
  ): ReturnType<V3Repository['reserveUpload']> {
    return new V3Repository(this.sqlite).reserveUpload(principal, input);
  }

  finalizeUpload(
    principal: Principal,
    reservationId: string,
    input: Parameters<V3Repository['finalizeUpload']>[2],
  ): ReturnType<V3Repository['finalizeUpload']> {
    return new V3Repository(this.sqlite).finalizeUpload(principal, reservationId, input);
  }

  /** "Change type" form facts for one committed project document (owner decision 2026-12-08). */
  documentClassification(principal: Principal, documentId: string) {
    return new DocumentClassificationService(this.sqlite).describe(principal, documentId);
  }

  /** Audited type / work-period change of a committed document; bytes never change. */
  reclassifyDocument(principal: Principal, input: ReclassifyDocumentInput) {
    return new DocumentClassificationService(this.sqlite).reclassify(principal, input);
  }

  /**
   * A project's current service reports with work period, uploader and file facts, for the
   * invoice email auto-attach. Owner and finance only; `from`/`to` keep overlapping periods.
   */
  listProjectServiceReports(
    principal: Principal,
    projectId: string,
    range: Readonly<{ from?: string; to?: string }> = {},
  ): ServiceReportListing[] {
    this.assertReadable(principal);
    if (principal.role !== 'owner_admin' && principal.role !== 'finance_admin')
      throw new AccessDeniedError('Owner or finance role required');
    return listServiceReportsForProject(this.sqlite, projectId, range);
  }
}
