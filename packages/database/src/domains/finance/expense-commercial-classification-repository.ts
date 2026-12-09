import { storedAuditReason } from '../../core/optional-audit-reason.ts';
import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, type Principal } from '@ja/domain';
import { add, applyBasisPoints, isCurrency, money, type Currency } from '@ja/money';
import {
  convertedExpenseProjection,
  currentCurrencyConversion,
} from '../fx/currency-conversion.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { canonicalJson, sha256 } from '../../core/canonical-json.ts';
import {
  AssignmentExpensePolicyRepository,
  type AssignmentExpensePolicy,
} from '../expenses/assignment-expense-policy-repository.ts';
import { settledPeriodOf } from '../expenses/claim-cover-pay.ts';
import { claimCoverChoice } from '../expenses/expense-quantity.ts';
import {
  ensureCommand,
  ensureEvidence,
  type FinanceCommandInput,
} from './finance-command-writer.ts';

type ErrorFactory = (message: string) => never;
type DbRow = Record<string, unknown>;
type Deployment = Readonly<{ tenantId: string; deploymentId: string }>;

export type ExpenseCommercialClassificationInput = Readonly<{
  expenseId: string;
  expectedVersion: number;
  clientTreatment: 'all_in' | 'reimbursable' | 'non_billable';
  billingTreatment:
    | 'reimbursable_at_cost'
    | 'reimbursable_plus_markup'
    | 'all_in'
    | 'internal_non_billable'
    | 'client_direct'
    | 'allowance_per_diem'
    | 'informational';
  markupBps: number;
  taxBps: number;
  reason?: string;
  idempotencyKey: string;
  overrideExpensePolicy?: boolean;
  /** Explicit finance decision about the receipt, independent of client recovery. */
  reimburseWorker?: boolean;
  /** Finance elected the treatment of this receipt, independently of assignment defaults. */
  receiptDecision?: boolean;
  keepClientAmounts?: boolean;
  /**
   * Exact conversion of a foreign-currency expense into the project currency, entered by
   * Finance/Owner (the rate the bank used, or the converted amount). Recorded on the
   * classification revision and in the audit event; never guessed.
   */
  conversion?: Readonly<{
    projectCurrencyAmountMinor: number;
    /** Decimal text "1 source unit = rate project units", when entered as a rate. */
    rate: string | null;
    /** Rate in basis points when it is exactly representable (else null). */
    rateBps: number | null;
  }> | null;
  /**
   * Plan 02 section 11: the client line of a per-unit expense is the expense quantity x the
   * client unit of the Extras item that bills it (project currency, no conversion). The
   * billing amount is then exactly quantity x unit and the item link is stored on the expense.
   */
  clientUnitPricing?: Readonly<{
    assignmentExtraItemId: string;
    quantity: number;
    unitMinor: number;
  }> | null;
}>;

export type ExpenseCommercialClassificationResult = Readonly<{
  id: string;
  version: number;
  classificationState: 'classified';
}>;

export type CanonicalExpenseLegalEntityAuthority = Readonly<{
  revisionId: string;
  baseCurrency?: string;
}>;

export type ExpenseCommercialClassificationRepositoryDependencies = Readonly<{
  sqlite: DatabaseSync;
  transaction: <T>(work: () => T) => T;
  assertLiveSession: (principal: Principal) => void;
  now: () => string;
  resolveCanonicalProjectLegalEntity: (
    principal: Principal,
    projectId: string,
    onDate: string,
  ) => CanonicalExpenseLegalEntityAuthority;
  errors: Readonly<{
    accessDenied: ErrorFactory;
    conflict: ErrorFactory;
    validation: ErrorFactory;
  }>;
}>;

const COMMAND_CONTRACT = 'client-essential-finance-command-v1';
const CLASSIFICATION_CONTRACT = 'expense-classification-revision-v1';

function rowValue<T>(row: DbRow | undefined, key: string): T | undefined {
  return row?.[key] as T | undefined;
}

function isSqliteConflict(error: unknown): boolean {
  return (
    error instanceof Error &&
    /constraint|immutable|unique|foreign key|classification|authority|pointer/iu.test(error.message)
  );
}

export class ExpenseCommercialClassificationRepository {
  private readonly deps: ExpenseCommercialClassificationRepositoryDependencies;

  constructor(deps: ExpenseCommercialClassificationRepositoryDependencies) {
    this.deps = deps;
  }

  private failValidation(message: string): never {
    return this.deps.errors.validation(message);
  }

  private failConflict(message: string): never {
    return this.deps.errors.conflict(message);
  }

  private assertActiveFinancePrincipal(principal: Principal): void {
    const user = this.deps.sqlite
      .prepare('SELECT status,role FROM user WHERE id=?')
      .get(principal.userId) as { status: string; role: string } | undefined;
    if (!user || user.status !== 'active')
      return this.deps.errors.accessDenied('Active finance principal required');
    if (
      !canManageBilling(principal) ||
      (user.role !== 'owner_admin' && user.role !== 'finance_admin')
    )
      return this.deps.errors.accessDenied('Finance role required');
  }

  private deployment(): Deployment {
    const row = this.deps.sqlite
      .prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1')
      .get() as { tenant_id: string; deployment_id: string } | undefined;
    if (!row) return this.failValidation('Deployment identity is not configured');
    return { tenantId: row.tenant_id, deploymentId: row.deployment_id };
  }

  private text(value: unknown, field: string, max = 500): string {
    if (typeof value !== 'string') return this.failValidation(`${field} is required`);
    const clean = value.trim();
    if (!clean) return this.failValidation(`${field} is required`);
    if (clean.length > max) return this.failValidation(`${field} is too long`);
    return clean;
  }

  private isoDate(value: unknown, field: string): string {
    const clean = this.text(value, field, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(clean))
      return this.failValidation(`${field} must be an ISO date`);
    const date = new Date(`${clean}T00:00:00.000Z`);
    if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== clean)
      return this.failValidation(`${field} must be an ISO date`);
    return clean;
  }

  private normalizeInput(
    input: ExpenseCommercialClassificationInput,
  ): ExpenseCommercialClassificationInput & { reason: string } {
    const markupBps = input.markupBps ?? 0;
    const taxBps = input.taxBps ?? 0;
    if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1)
      return this.failValidation('Expected expense version is invalid');
    if (!['all_in', 'reimbursable', 'non_billable'].includes(input.clientTreatment))
      return this.failValidation('Client treatment is invalid');
    const billingTreatments = [
      'reimbursable_at_cost',
      'reimbursable_plus_markup',
      'all_in',
      'internal_non_billable',
      'client_direct',
      'allowance_per_diem',
      'informational',
    ] as const;
    if (!billingTreatments.includes(input.billingTreatment))
      return this.failValidation('Billing treatment is invalid');
    if (!Number.isSafeInteger(markupBps) || markupBps < 0 || markupBps > 10_000)
      return this.failValidation('Markup basis points are invalid');
    if (!Number.isSafeInteger(taxBps) || taxBps < 0 || taxBps > 100_000)
      return this.failValidation('Tax basis points are invalid');
    const validPair =
      (input.clientTreatment === 'all_in' && input.billingTreatment === 'all_in') ||
      (input.clientTreatment === 'reimbursable' &&
        ['reimbursable_at_cost', 'reimbursable_plus_markup', 'allowance_per_diem'].includes(
          input.billingTreatment,
        )) ||
      (input.clientTreatment === 'non_billable' &&
        ['internal_non_billable', 'informational', 'client_direct'].includes(
          input.billingTreatment,
        ));
    if (!validPair) return this.failValidation('Client and billing treatments are contradictory');
    if (input.billingTreatment === 'reimbursable_plus_markup') {
      if (markupBps <= 0)
        return this.failValidation('Markup basis points are required for marked-up reimbursement');
    } else if (markupBps !== 0) {
      return this.failValidation('Markup is only allowed for marked-up reimbursement');
    }
    return {
      expenseId: this.text(input.expenseId, 'Expense id', 200),
      expectedVersion: input.expectedVersion,
      clientTreatment: input.clientTreatment,
      billingTreatment: input.billingTreatment,
      markupBps,
      taxBps,
      reason: this.text(storedAuditReason(input.reason), 'Reason', 2000),
      idempotencyKey: this.text(input.idempotencyKey, 'Idempotency key', 240),
      overrideExpensePolicy: input.overrideExpensePolicy === true,
      reimburseWorker: input.reimburseWorker,
      receiptDecision: input.receiptDecision === true,
      keepClientAmounts: input.keepClientAmounts === true,
      conversion: (() => {
        const conversion = input.conversion;
        if (!conversion) return null;
        if (
          !Number.isSafeInteger(conversion.projectCurrencyAmountMinor) ||
          conversion.projectCurrencyAmountMinor <= 0
        )
          return this.failValidation('Converted amount is invalid');
        if (conversion.rate !== null && !/^\d{1,6}(?:\.\d{1,8})?$/u.test(conversion.rate))
          return this.failValidation('Conversion rate is invalid');
        if (conversion.rateBps !== null && (!Number.isSafeInteger(conversion.rateBps) || conversion.rateBps <= 0))
          return this.failValidation('Conversion rate is invalid');
        return {
          projectCurrencyAmountMinor: conversion.projectCurrencyAmountMinor,
          rate: conversion.rate,
          rateBps: conversion.rateBps,
        };
      })(),
      clientUnitPricing: (() => {
        const pricing = input.clientUnitPricing;
        if (!pricing) return null;
        if (input.clientTreatment !== 'reimbursable')
          return this.failValidation('A client unit price needs a billable treatment');
        if (
          !Number.isSafeInteger(pricing.quantity) ||
          pricing.quantity < 1 ||
          pricing.quantity > 9999 ||
          !Number.isSafeInteger(pricing.unitMinor) ||
          pricing.unitMinor <= 0 ||
          !Number.isSafeInteger(pricing.quantity * pricing.unitMinor)
        )
          return this.failValidation('Client unit price is invalid');
        return {
          assignmentExtraItemId: this.text(pricing.assignmentExtraItemId, 'Extras item id', 200),
          quantity: pricing.quantity,
          unitMinor: pricing.unitMinor,
        };
      })(),
    };
  }

  private commandDescriptor(
    payload: Readonly<Record<string, unknown>>,
    revisionId: string,
    normalized: ExpenseCommercialClassificationInput,
    spentOn: string,
    createdAt: string,
  ): FinanceCommandInput {
    return {
      operation: 'expense.classify',
      targetKind: 'expense_classification',
      targetSemanticId: revisionId,
      targetContractVersion: CLASSIFICATION_CONTRACT,
      idempotencyKey: normalized.idempotencyKey,
      effectiveAt: spentOn,
      payload,
      createdAt,
      contractVersion: COMMAND_CONTRACT,
      evidenceNamespace: 'client-essential',
      evidenceIdPrefix: 'ce',
      commandIdPrefix: 'ce-cmd',
      currency: null,
      amountMinor: null,
    };
  }

  private appendFinanceChange(
    deployment: Deployment,
    expenseId: string,
    evidenceId: string,
    evidenceHash: string,
    commandId: string,
    spentOn: string,
    createdAt: string,
  ): void {
    const changeId = `ce-finance-change-expense-classification-${sha256(
      `${deployment.tenantId}:${deployment.deploymentId}:${expenseId}:${evidenceId}`,
    ).slice(0, 40)}`;
    try {
      this.deps.sqlite
        .prepare(
          `INSERT INTO finance_change_event(
             change_id,tenant_id,deployment_id,entity_kind,entity_id,change_kind,
             effective_at,evidence_type,evidence_id,evidence_hash,command_id,created_at
           ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          changeId,
          deployment.tenantId,
          deployment.deploymentId,
          'expense',
          expenseId,
          'classify',
          spentOn,
          'expense_classification_revision',
          evidenceId,
          evidenceHash,
          commandId,
          createdAt,
        );
    } catch (error) {
      if (isSqliteConflict(error))
        return this.failConflict('Expense classification change conflicted');
      throw error;
    }
  }

  classifyExpenseCommercially(
    principal: Principal,
    input: ExpenseCommercialClassificationInput,
  ): ExpenseCommercialClassificationResult {
    this.assertActiveFinancePrincipal(principal);
    this.deps.assertLiveSession(principal);
    const normalized = this.normalizeInput(input);
    return this.deps.transaction(() => {
      const deployment = this.deployment();
      const expense = this.deps.sqlite
        .prepare(
          `SELECT id,project_id,spent_on,worker_id,category,currency,amount_minor,who_paid,
                  client_treatment,billing_treatment,markup_bps,tax_amount_minor,
                  project_currency_amount_minor,billing_amount_minor,fx_rate_bps,approval_state,
                  billing_state,billing_lock_id,invoice_id,version,
                  commercial_classification_state,expense_policy_required,assignment_expense_policy_id,
                  reimbursement_amount_minor,reimbursement_state,reimbursed_at,reimbursement_override,assignment_extra_item_id
             FROM expense WHERE id=?`,
        )
        .get(normalized.expenseId) as DbRow | undefined;
      if (!expense) return this.failValidation('Expense not found');
      if (['void', 'rejected'].includes(String(rowValue(expense, 'approval_state'))))
        return this.failConflict('Withdrawn or rejected expense cannot be classified');
      if (
        this.deps.sqlite
          .prepare(
            "SELECT 1 FROM record_correction_link rcl JOIN expense correction ON correction.id=rcl.correction_id WHERE rcl.record_type='expense' AND rcl.original_id=? AND correction.approval_state<>'rejected' LIMIT 1",
          )
          .get(normalized.expenseId)
      )
        return this.failConflict('Superseded expense is immutable');
      const projectId = this.text(rowValue(expense, 'project_id'), 'Expense project id', 200);
      const project = this.deps.sqlite
        .prepare('SELECT currency FROM project WHERE id=?')
        .get(projectId) as { currency: string } | undefined;
      if (!project) return this.failValidation('Expense project not found');
      const spentOn = this.isoDate(rowValue(expense, 'spent_on'), 'Expense spent date');
      const whoPaid = this.text(rowValue(expense, 'who_paid'), 'Expense payer', 40);
      if (
        !['worker', 'company', 'company_card', 'company_direct', 'client', 'third_party'].includes(
          whoPaid,
        )
      )
        return this.failValidation('Expense payer is invalid');
      if (rowValue<string | null>(expense, 'invoice_id') !== null)
        return this.failConflict('Invoiced expense is immutable');
      if (
        rowValue<string | null>(expense, 'billing_state') !== 'unlocked' ||
        rowValue<string | null>(expense, 'billing_lock_id') !== null
      )
        return this.failConflict('Expense is locked for billing');
      const sourceLock = this.deps.sqlite
        .prepare(
          `SELECT 1 FROM invoice_source s
            LEFT JOIN invoice i ON i.id=s.invoice_id
           WHERE s.source_type='expense' AND s.source_id=?
             AND (s.locked_at IS NOT NULL OR i.state IN('draft','approved','issued','sent','partially_paid','paid','overdue','void','credited'))
           LIMIT 1`,
        )
        .get(normalized.expenseId);
      if (sourceLock) return this.failConflict('Expense is locked by an invoice source');

      // Resolve the canonical authority before any finance row is written.
      // A missing or ambiguous assignment therefore leaves zero new state.
      const authority = this.deps.resolveCanonicalProjectLegalEntity(principal, projectId, spentOn);
      const legalEntityRevisionId = this.text(
        authority.revisionId,
        'Canonical legal-entity revision id',
        200,
      );
      const createdAt = this.deps.now();
      const sourceCurrency = this.text(
        rowValue(expense, 'currency'),
        'Expense currency',
        3,
      ).toUpperCase();
      const authorityCurrency = this.text(
        authority.baseCurrency,
        'Canonical legal-entity base currency',
        3,
      ).toUpperCase();
      const projectCurrency = this.text(project.currency, 'Project currency', 3).toUpperCase();
      if (authorityCurrency !== projectCurrency) {
        // After an owner currency change with invoices, the receipt's day is still covered by the
        // old issuing authority: those days are closed for new invoices (plain message).
        const closedFrom = (
          this.deps.sqlite
            .prepare(
              `SELECT date(MAX(substr(a.effective_to,1,10)),'+1 day') d FROM effective_project_legal_entity_assignment a
                 JOIN legal_entity_revision r ON r.revision_id=a.legal_entity_revision_id
                WHERE a.project_id=? AND a.effective_to IS NOT NULL AND upper(r.base_currency)<>?`,
            )
            .get(projectId, projectCurrency) as { d: string | null } | undefined
        )?.d;
        if (closedFrom && spentOn < closedFrom)
          return this.failConflict(
            `This receipt is dated before ${closedFrom}, when the project started invoicing in ${projectCurrency}. Those days stay in ${authorityCurrency} and cannot be invoiced any more.`,
          );
        return this.failConflict('Canonical legal-entity currency does not match project currency');
      }
      const sourceAmountMinor = rowValue<number>(expense, 'amount_minor');
      if (!Number.isSafeInteger(sourceAmountMinor) || (sourceAmountMinor ?? 0) <= 0)
        return this.failValidation('Expense amount is invalid');
      const previousOverride = rowValue<number | null>(expense, 'reimbursement_override');
      const keepWorkerOverride = normalized.reimburseWorker === undefined && previousOverride != null;
      const captureDecision = keepWorkerOverride && rowValue(expense, 'commercial_classification_state') === 'unclassified' &&
        rowValue(expense, 'reimbursement_amount_minor') == null ? previousOverride === 1 : undefined;
      const workerDecision = normalized.reimburseWorker ?? captureDecision;
      const policyRequired = rowValue<number>(expense, 'expense_policy_required') === 1;
      const firstPolicyClassification =
        policyRequired && rowValue(expense, 'commercial_classification_state') !== 'classified';
      let selectedPolicyId =
        rowValue<string | null>(expense, 'assignment_expense_policy_id') ?? null;
      let policy: Pick<
        AssignmentExpensePolicy,
        'clientRecovery' | 'markupBps' | 'workerReimbursement'
      > | null = null;
      let workerReimbursementMinor: number | null = null;
      let reimbursementState: string | null = null;
      if (policyRequired) {
        if (firstPolicyClassification) {
          const resolution = new AssignmentExpensePolicyRepository(this.deps.sqlite).resolve({
            projectId,
            workerId: this.text(rowValue(expense, 'worker_id'), 'Expense worker id', 200),
            spentOn,
            category: this.text(rowValue(expense, 'category'), 'Expense category', 80),
            whoPaid,
          });
          if (resolution.policy) {
            selectedPolicyId = resolution.policy.id;
            policy = resolution.policy;
          } else if (!normalized.receiptDecision) {
            return this.failValidation(`Assignment expense policy is required: ${resolution.issue}`);
          } else if (whoPaid === 'worker' && normalized.reimburseWorker === undefined && !keepWorkerOverride &&
                     rowValue(expense, 'reimbursement_amount_minor') == null) {
            return this.failValidation('Choose whether to reimburse the worker for this expense');
          } else {
            // Finance can classify a single receipt without inventing a rule for future claims.
            workerReimbursementMinor = whoPaid === 'worker' ? Number(rowValue(expense, 'reimbursement_amount_minor') ?? 0) : 0;
            reimbursementState = workerReimbursementMinor > 0 ? 'pending' : 'not_applicable';
          }
        } else if (selectedPolicyId) {
          const bound = this.deps.sqlite
            .prepare(
              'SELECT client_recovery,markup_bps,worker_reimbursement FROM assignment_expense_policy WHERE id=?',
            )
            .get(selectedPolicyId) as
            | {
                client_recovery: AssignmentExpensePolicy['clientRecovery'];
                markup_bps: number;
                worker_reimbursement: AssignmentExpensePolicy['workerReimbursement'];
              }
            | undefined;
          if (!bound) return this.failConflict('Selected assignment expense policy is missing');
          policy = {
            clientRecovery: bound.client_recovery,
            markupBps: bound.markup_bps,
            workerReimbursement: bound.worker_reimbursement,
          };
        }
      }
      if (policy) {
        const expectedClientTreatment =
          policy.clientRecovery === 'at_cost' || policy.clientRecovery === 'markup'
            ? 'reimbursable'
            : policy.clientRecovery === 'included'
              ? 'all_in'
              : 'non_billable';
        const expectedBillingTreatment =
          policy.clientRecovery === 'at_cost'
            ? 'reimbursable_at_cost'
            : policy.clientRecovery === 'markup'
              ? 'reimbursable_plus_markup'
              : policy.clientRecovery === 'included'
                ? 'all_in'
                : policy.clientRecovery === 'client_direct'
                  ? 'client_direct'
                  : 'internal_non_billable';
        const policyMatchesInput =
          normalized.clientTreatment === expectedClientTreatment &&
          normalized.billingTreatment === expectedBillingTreatment &&
          normalized.markupBps === policy.markupBps;
        if (!policyMatchesInput && !normalized.overrideExpensePolicy)
          return this.failValidation('Expense classification conflicts with the assignment policy');
        // Plan 02 section 10: a claim the owner chose to cover by the per diem is not refunded;
        // "Pay the claim instead" refunds it whatever the per diem would have paid.
        const coverChoice =
          firstPolicyClassification && whoPaid === 'worker'
            ? claimCoverChoice(this.deps.sqlite, normalized.expenseId)
            : null;
        if (firstPolicyClassification && coverChoice === 'per_diem') {
          workerReimbursementMinor = 0;
          reimbursementState = 'not_applicable';
        } else if (firstPolicyClassification) {
          if (normalized.reimburseWorker ?? (keepWorkerOverride ? previousOverride === 1 : policy.workerReimbursement === 'at_cost' || coverChoice === 'claim')) {
            // The worker is reimbursed what they paid, in the receipt currency
            // (expense.currency). A client/project-currency conversion only drives
            // billing (project_currency_amount_minor / billing_amount_minor) and must
            // never rewrite what the company owes the worker. A foreign receipt still
            // needs an exact conversion first (fail closed: no foreign obligation whose
            // project-currency cost is unknown), but only to project the cost.
            const converted =
              sourceCurrency !== projectCurrency && isCurrency(projectCurrency)
                ? currentCurrencyConversion(this.deps.sqlite, 'expense', normalized.expenseId, projectCurrency)
                : null;
            if (
              sourceCurrency !== projectCurrency &&
              !(converted && converted.sourceAmountMinor === String(sourceAmountMinor)) &&
              !normalized.conversion
            )
              return this.failValidation(
                'Expense reimbursement requires an exact currency conversion',
              );
            workerReimbursementMinor = sourceAmountMinor as number;
            reimbursementState = 'pending';
          } else {
            workerReimbursementMinor = 0;
            reimbursementState = 'not_applicable';
          }
        }
      }
      if (workerDecision !== undefined) {
        if (typeof workerDecision !== 'boolean' || (normalized.reimburseWorker !== undefined && !normalized.overrideExpensePolicy))
          return this.failValidation('Explicit reimbursement requires a finance override');
        if (workerDecision && whoPaid !== 'worker')
          return this.failValidation('Only an expense paid by the worker can be refunded to the worker');
        if (rowValue(expense, 'reimbursed_at') || ['paid', 'reimbursed'].includes(String(rowValue(expense, 'reimbursement_state'))))
          return this.failConflict('The worker reimbursement was already paid');
        if (settledPeriodOf(this.deps.sqlite, { projectId, workerId: String(rowValue(expense, 'worker_id')) }, spentOn))
          return this.failConflict('The worker pay period is already settled');
        const cover = claimCoverChoice(this.deps.sqlite, normalized.expenseId);
        if ((cover === 'per_diem' && workerDecision) || (cover === 'claim' && !workerDecision))
          return this.failConflict('Review the existing per diem or claim decision before changing reimbursement');
        workerReimbursementMinor = workerDecision ? sourceAmountMinor as number : 0;
        reimbursementState = workerDecision ? 'pending' : 'not_applicable';
      }
      const updateReimbursement = (firstPolicyClassification && !keepWorkerOverride) || workerDecision !== undefined;
      let projectCurrencyAmountMinor: number | null = null;
      let billingAmountMinor: number | null = null;
      let taxAmountMinor: number | null = null;
      const conversion = sourceCurrency === authorityCurrency ? null : (normalized.conversion ?? null);
      if (sourceCurrency === authorityCurrency || conversion) {
        // Foreign currency: every amount below is derived from the entered exact conversion.
        const baseMinor = conversion ? conversion.projectCurrencyAmountMinor : (sourceAmountMinor as number);
        const sourceMoney = money(authorityCurrency as Currency, BigInt(baseMinor));
        const billingMoney =
          normalized.billingTreatment === 'reimbursable_plus_markup'
            ? add(sourceMoney, applyBasisPoints(sourceMoney, normalized.markupBps))
            : normalized.clientTreatment === 'reimbursable'
              ? sourceMoney
              : money(authorityCurrency as Currency, 0n);
        const taxMoney = applyBasisPoints(billingMoney, normalized.taxBps);
        const toSafeMinor = (value: bigint, field: string): number => {
          const converted = Number(value);
          if (!Number.isSafeInteger(converted) || converted < 0)
            return this.failValidation(`${field} is outside the supported exact-money range`);
          return converted;
        };
        projectCurrencyAmountMinor = baseMinor;
        billingAmountMinor = toSafeMinor(billingMoney.minorUnits, 'Billing amount');
        taxAmountMinor = toSafeMinor(taxMoney.minorUnits, 'Tax amount');
      }
      if (sourceCurrency !== authorityCurrency && isCurrency(authorityCurrency)) {
        // A foreign-currency expense is projected only through an explicit,
        // audited conversion into the project currency (migration 0082).
        const conversion = currentCurrencyConversion(
          this.deps.sqlite,
          'expense',
          normalized.expenseId,
          authorityCurrency,
        );
        if (conversion && conversion.sourceAmountMinor === String(sourceAmountMinor)) {
          const projection = convertedExpenseProjection(
            BigInt(conversion.targetAmountMinor),
            authorityCurrency,
            {
              client_treatment: normalized.clientTreatment,
              billing_treatment: normalized.billingTreatment,
              markup_bps: normalized.markupBps,
            },
            normalized.taxBps,
          );
          const safe = (value: bigint, field: string): number => {
            const converted = Number(value);
            if (!Number.isSafeInteger(converted) || converted < 0)
              return this.failValidation(`${field} is outside the supported exact-money range`);
            return converted;
          };
          projectCurrencyAmountMinor = safe(projection.projectCurrencyAmountMinor, 'Converted amount');
          billingAmountMinor = safe(projection.billingAmountMinor, 'Billing amount');
          taxAmountMinor = safe(projection.taxAmountMinor, 'Tax amount');
        }
      }
      if (workerDecision && sourceCurrency !== authorityCurrency && projectCurrencyAmountMinor === null)
        return this.failValidation('Expense reimbursement requires an exact currency conversion');
      const unitPricing = normalized.clientUnitPricing ?? null;
      if (unitPricing && isCurrency(authorityCurrency)) {
        // The client pays the item's unit price for the same quantity: the worker's amount
        // never reaches the invoice and no conversion applies to this line.
        const billing = money(
          authorityCurrency as Currency,
          BigInt(unitPricing.quantity) * BigInt(unitPricing.unitMinor),
        );
        billingAmountMinor = Number(billing.minorUnits);
        taxAmountMinor = Number(applyBasisPoints(billing, normalized.taxBps).minorUnits);
      }
      if (normalized.keepClientAmounts) {
        if (!normalized.receiptDecision || normalized.reimburseWorker === undefined ||
            normalized.clientTreatment !== rowValue(expense, 'client_treatment') ||
            normalized.billingTreatment !== rowValue(expense, 'billing_treatment'))
          return this.failValidation('Review the existing client treatment in Finance first');
        projectCurrencyAmountMinor = rowValue<number | null>(expense, 'project_currency_amount_minor') ?? null;
        billingAmountMinor = rowValue<number | null>(expense, 'billing_amount_minor') ?? null;
        taxAmountMinor = rowValue<number | null>(expense, 'tax_amount_minor') ?? null;
      } else if (normalized.receiptDecision && normalized.clientTreatment === 'reimbursable' && billingAmountMinor === null) {
        return this.failValidation('Enter a verified currency conversion for this expense before charging the client');
      }
      const seriesId = `ce-expense-classification-series-${sha256(
        `${deployment.tenantId}:${deployment.deploymentId}:${normalized.expenseId}`,
      ).slice(0, 40)}`;
      const revisionId = `ce-expense-classification-revision-${sha256(
        `${deployment.tenantId}:${deployment.deploymentId}:${normalized.expenseId}:${normalized.idempotencyKey}`,
      ).slice(0, 40)}`;
      const commandPayload = {
        schema_version: CLASSIFICATION_CONTRACT,
        revision_id: revisionId,
        series_id: seriesId,
        expense_id: normalized.expenseId,
        project_id: projectId,
        legal_entity_revision_id: legalEntityRevisionId,
        expected_version: normalized.expectedVersion,
        client_treatment: normalized.clientTreatment,
        billing_treatment: normalized.billingTreatment,
        markup_bps: normalized.markupBps,
        tax_bps: normalized.taxBps,
        source_currency: sourceCurrency,
        source_amount_minor: String(sourceAmountMinor),
        assignment_expense_policy_id: selectedPolicyId,
        assignment_expense_policy_override: normalized.overrideExpensePolicy === true,
        ...(normalized.receiptDecision ? { receipt_decision: true } : {}),
        ...(workerDecision !== undefined ? { reimburse_worker: workerDecision } : {}),
        ...(captureDecision !== undefined ? { worker_decision_from_capture: true } : {}),
        worker_reimbursement_minor: updateReimbursement
          ? String(workerReimbursementMinor)
          : rowValue(expense, 'reimbursement_amount_minor') == null
            ? null
            : String(rowValue(expense, 'reimbursement_amount_minor')),
        project_currency: projectCurrency,
        project_currency_amount_minor:
          projectCurrencyAmountMinor === null ? null : String(projectCurrencyAmountMinor),
        billing_amount_minor: billingAmountMinor === null ? null : String(billingAmountMinor),
        tax_amount_minor: taxAmountMinor === null ? null : String(taxAmountMinor),
        ...(conversion
          ? { conversion: { rate: conversion.rate, rate_bps: conversion.rateBps, entered_by: principal.userId } }
          : {}),
        ...(unitPricing
          ? {
              client_unit_pricing: {
                assignment_extra_item_id: unitPricing.assignmentExtraItemId,
                quantity: unitPricing.quantity,
                unit_minor: String(unitPricing.unitMinor),
              },
            }
          : {}),
        reason: normalized.reason,
      };
      const command = ensureCommand(
        this.deps.sqlite,
        deployment,
        principal,
        this.commandDescriptor(commandPayload, revisionId, normalized, spentOn, createdAt),
        this.failConflict.bind(this),
      );

      const existingRevision = this.deps.sqlite
        .prepare(
          `SELECT id,series_id,expense_id,revision_number,predecessor_revision_id,
                  project_id,legal_entity_revision_id,command_id
             FROM expense_classification_revision WHERE id=?`,
        )
        .get(revisionId) as DbRow | undefined;
      if (existingRevision) {
        if (
          rowValue(existingRevision, 'series_id') !== seriesId ||
          rowValue(existingRevision, 'expense_id') !== normalized.expenseId ||
          rowValue(existingRevision, 'command_id') !== command.commandId
        )
          return this.failConflict('Expense classification replay is not exact');
        return {
          id: normalized.expenseId,
          version: normalized.expectedVersion + 1,
          classificationState: 'classified',
        };
      }

      const currentVersion = Number(rowValue(expense, 'version'));
      if (!Number.isSafeInteger(currentVersion) || currentVersion < 1)
        return this.failConflict('Expense version is invalid');
      if (currentVersion !== normalized.expectedVersion)
        return this.failConflict('Expense version is stale');

      const tail = this.deps.sqlite
        .prepare(
          `SELECT id,revision_number FROM expense_classification_revision
            WHERE series_id=? ORDER BY revision_number DESC LIMIT 1`,
        )
        .get(seriesId) as { id: string; revision_number: number } | undefined;
      const revisionNumber = (tail?.revision_number ?? 0) + 1;
      const predecessorRevisionId = tail?.id ?? null;
      if (!tail) {
        try {
          this.deps.sqlite
            .prepare(
              `INSERT INTO expense_classification_series(
                 id,expense_id,tenant_id,deployment_id,tail_revision_id,current_authority_event_id
               ) VALUES(?,?,?,?,NULL,NULL)`,
            )
            .run(seriesId, normalized.expenseId, deployment.tenantId, deployment.deploymentId);
        } catch (error) {
          if (isSqliteConflict(error))
            return this.failConflict('Expense classification series conflicted');
          throw error;
        }
      }

      // Operational intake preserves the legacy payer vocabulary
      // (`company_card`/`company_direct`), while the canonical finance
      // classification deliberately has one company category.  This is a
      // lossless normalization of the payer axis, not a financial amount
      // calculation.
      const classification =
        whoPaid === 'company_card' || whoPaid === 'company_direct'
          ? 'company'
          : (whoPaid as 'worker' | 'company' | 'client' | 'third_party');
      const responsibility =
        normalized.clientTreatment === 'reimbursable' ? 'client' : 'not_applicable';
      const billable =
        normalized.billingTreatment === 'reimbursable_at_cost' ||
        normalized.billingTreatment === 'reimbursable_plus_markup' ||
        normalized.billingTreatment === 'client_direct' ||
        normalized.billingTreatment === 'allowance_per_diem'
          ? 1
          : 0;
      const revisionBytes = Buffer.from(
        canonicalJson({
          schema_version: CLASSIFICATION_CONTRACT,
          revision_id: revisionId,
          series_id: seriesId,
          expense_id: normalized.expenseId,
          revision_number: revisionNumber,
          predecessor_revision_id: predecessorRevisionId,
          tenant_id: deployment.tenantId,
          deployment_id: deployment.deploymentId,
          project_id: projectId,
          legal_entity_revision_id: legalEntityRevisionId,
          currency: sourceCurrency,
          classification,
          responsibility,
          third_party_payer_kind: null,
          billable,
          markup_bps: normalized.markupBps,
          tax_bps: normalized.taxBps,
          source_amount_minor: String(sourceAmountMinor),
          project_currency: projectCurrency,
          project_currency_amount_minor:
            projectCurrencyAmountMinor === null ? null : String(projectCurrencyAmountMinor),
          billing_amount_minor: billingAmountMinor === null ? null : String(billingAmountMinor),
          tax_amount_minor: taxAmountMinor === null ? null : String(taxAmountMinor),
          ...(conversion ? { conversion_rate: conversion.rate, conversion_rate_bps: conversion.rateBps } : {}),
          effective_at: spentOn,
          expected_version: normalized.expectedVersion,
          reason: normalized.reason,
          assignmentExpensePolicyId: selectedPolicyId,
          assignmentExpensePolicyOverride: normalized.overrideExpensePolicy === true,
          created_at: createdAt,
          created_by: principal.userId,
          command_id: command.commandId,
        }),
      );
      const revisionHash = sha256(revisionBytes);
      const evidenceId = `ce-expense-classification-evidence-${revisionId}`;
      ensureEvidence(
        this.deps.sqlite,
        evidenceId,
        'expense_classification_revision',
        CLASSIFICATION_CONTRACT,
        `expense-classification:${revisionId}`,
        revisionBytes,
        createdAt,
        this.failConflict.bind(this),
      );
      try {
        this.deps.sqlite
          .prepare(
            `INSERT INTO expense_classification_revision(
               id,series_id,expense_id,revision_number,predecessor_revision_id,
               tenant_id,deployment_id,project_id,legal_entity_revision_id,currency,
               classification,responsibility,third_party_payer_kind,billable,markup_bps,tax_bps,
               effective_at,reason,revision_hash,created_at,created_by,command_id
             ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            revisionId,
            seriesId,
            normalized.expenseId,
            revisionNumber,
            predecessorRevisionId,
            deployment.tenantId,
            deployment.deploymentId,
            projectId,
            legalEntityRevisionId,
            sourceCurrency,
            classification,
            responsibility,
            null,
            billable,
            normalized.markupBps,
            normalized.taxBps,
            spentOn,
            normalized.reason,
            revisionHash,
            createdAt,
            principal.userId,
            command.commandId,
          );
      } catch (error) {
        if (isSqliteConflict(error))
          return this.failConflict('Expense classification revision conflicted');
        throw error;
      }

      const authorityEventId = `ce-expense-classification-authority-${sha256(
        `${seriesId}:${revisionId}:${predecessorRevisionId ?? 'genesis'}`,
      ).slice(0, 40)}`;
      const authorityEventType = predecessorRevisionId ? 'supersede' : 'activate';
      const authorityEventHash = sha256(
        canonicalJson({
          schema_version: 'finance-authority-event-v1',
          authority_event_id: authorityEventId,
          series_id: seriesId,
          revision_id: revisionId,
          prior_authority_event_id:
            rowValue<string | null>(
              this.deps.sqlite
                .prepare(
                  'SELECT current_authority_event_id FROM expense_classification_series WHERE id=?',
                )
                .get(seriesId) as DbRow | undefined,
              'current_authority_event_id',
            ) ?? null,
          event_type: authorityEventType,
          effective_at: spentOn,
          reason: normalized.reason,
          principal_id: principal.userId,
          command_id: command.commandId,
          created_at: createdAt,
        }),
      );
      const currentAuthorityEventId =
        rowValue<string | null>(
          this.deps.sqlite
            .prepare(
              'SELECT current_authority_event_id FROM expense_classification_series WHERE id=?',
            )
            .get(seriesId) as DbRow | undefined,
          'current_authority_event_id',
        ) ?? null;
      try {
        this.deps.sqlite
          .prepare(
            `INSERT INTO expense_classification_authority_event(
               id,series_id,revision_id,prior_authority_event_id,event_type,effective_at,
               reason,principal_id,command_id,event_hash,created_at
             ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            authorityEventId,
            seriesId,
            revisionId,
            currentAuthorityEventId,
            authorityEventType,
            spentOn,
            normalized.reason,
            principal.userId,
            command.commandId,
            authorityEventHash,
            createdAt,
          );
      } catch (error) {
        if (isSqliteConflict(error))
          return this.failConflict('Expense classification authority conflicted');
        throw error;
      }

      const pointerUpdate = currentAuthorityEventId
        ? this.deps.sqlite
            .prepare(
              `UPDATE expense_classification_series
                  SET tail_revision_id=?,current_authority_event_id=?
                WHERE id=? AND tail_revision_id=? AND current_authority_event_id=?`,
            )
            .run(
              revisionId,
              authorityEventId,
              seriesId,
              predecessorRevisionId,
              currentAuthorityEventId,
            )
        : this.deps.sqlite
            .prepare(
              `UPDATE expense_classification_series
                  SET tail_revision_id=?,current_authority_event_id=?
                WHERE id=? AND tail_revision_id IS NULL AND current_authority_event_id IS NULL`,
            )
            .run(revisionId, authorityEventId, seriesId);
      if (pointerUpdate.changes !== 1)
        return this.failConflict('Expense classification authority changed concurrently');

      const projection = this.deps.sqlite
        .prepare(
          `UPDATE expense
              SET client_treatment=?,billing_treatment=?,markup_bps=?,
                  billing_amount_minor=?,project_currency_amount_minor=?,
                  tax_amount_minor=?,fx_rate_bps=?,assignment_extra_item_id=?,
                  assignment_expense_policy_id=CASE WHEN expense_policy_required=1 AND commercial_classification_state<>'classified' THEN ? ELSE assignment_expense_policy_id END,
                  reimbursement_override=COALESCE(?,reimbursement_override),
                  reimbursement_amount_minor=CASE WHEN ? THEN ? ELSE reimbursement_amount_minor END,
                  reimbursement_state=CASE WHEN ? THEN ? ELSE reimbursement_state END,
                  commercial_classification_state='classified',version=version+1,updated_at=?
            WHERE id=? AND version=? AND invoice_id IS NULL
              AND billing_state='unlocked' AND billing_lock_id IS NULL
              AND approval_state NOT IN ('void','rejected')`,
        )
        .run(
          normalized.clientTreatment,
          normalized.billingTreatment,
          normalized.markupBps,
          billingAmountMinor,
          projectCurrencyAmountMinor,
          taxAmountMinor,
          normalized.keepClientAmounts ? rowValue<number | null>(expense, 'fx_rate_bps') ?? null : conversion?.rateBps ?? null,
          normalized.keepClientAmounts ? rowValue<string | null>(expense, 'assignment_extra_item_id') ?? null : unitPricing?.assignmentExtraItemId ?? null,
          selectedPolicyId,
          normalized.reimburseWorker === undefined ? null : Number(normalized.reimburseWorker),
          Number(updateReimbursement),
          workerReimbursementMinor,
          Number(updateReimbursement),
          reimbursementState,
          createdAt,
          normalized.expenseId,
          normalized.expectedVersion,
        );
      if (projection.changes !== 1)
        return this.failConflict('Expense changed or became locked during classification');

      this.appendFinanceChange(
        deployment,
        normalized.expenseId,
        evidenceId,
        revisionHash,
        command.commandId,
        spentOn,
        createdAt,
      );
      recordAuditEvent(
        this.deps.sqlite,
        { ...principal, correlationId: command.commandId },
        'expense.classify',
        'expense',
        normalized.expenseId,
        {
          projectId,
          before: {
            clientTreatment: rowValue(expense, 'client_treatment'),
            billingTreatment: rowValue(expense, 'billing_treatment'),
            markupBps: rowValue(expense, 'markup_bps'),
            billingAmountMinor: rowValue(expense, 'billing_amount_minor'),
            projectCurrencyAmountMinor: rowValue(expense, 'project_currency_amount_minor'),
            taxAmountMinor: rowValue(expense, 'tax_amount_minor'),
            fxRateBps: rowValue(expense, 'fx_rate_bps'),
            version: normalized.expectedVersion,
            classificationState: rowValue(expense, 'commercial_classification_state'),
            ...(workerDecision !== undefined ? { reimbursementState: rowValue(expense, 'reimbursement_state'), reimbursementAmountMinor: rowValue(expense, 'reimbursement_amount_minor') } : {}),
          },
          after: {
            clientTreatment: normalized.clientTreatment,
            billingTreatment: normalized.billingTreatment,
            markupBps: normalized.markupBps,
            billingAmountMinor,
            ...(workerDecision !== undefined ? { reimburseWorker: workerDecision, reimbursementAmountMinor: workerReimbursementMinor, reimbursementCurrency: sourceCurrency } : {}),
            projectCurrencyAmountMinor,
            taxAmountMinor,
            fxRateBps: conversion?.rateBps ?? null,
            ...(unitPricing
              ? {
                  clientUnitPricing: {
                    assignmentExtraItemId: unitPricing.assignmentExtraItemId,
                    quantity: unitPricing.quantity,
                    unitMinor: String(unitPricing.unitMinor),
                  },
                }
              : {}),
            ...(conversion
              ? {
                  conversion: {
                    from: sourceCurrency,
                    to: projectCurrency,
                    sourceAmountMinor: String(sourceAmountMinor),
                    projectCurrencyAmountMinor: String(conversion.projectCurrencyAmountMinor),
                    rate: conversion.rate,
                  },
                }
              : {}),
            version: normalized.expectedVersion + 1,
            classificationState: 'classified',
            revisionId,
          },
          reason: normalized.reason,
          commandId: command.commandId,
          commandHash: command.commandHash,
        },
      );
      return {
        id: normalized.expenseId,
        version: normalized.expectedVersion + 1,
        classificationState: 'classified',
      };
    });
  }
}
