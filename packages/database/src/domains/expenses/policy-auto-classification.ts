import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import {
  claimCoverFor,
  clientUnitPricingFor,
  readExpenseQuantityFacts,
  type ClaimCoverChoice,
  type ClientUnitPricing,
} from './expense-quantity.ts';
import type {
  ExpenseCommercialClassificationInput,
  ExpenseCommercialClassificationResult,
} from '../finance/expense-commercial-classification-repository.ts';
import {
  CurrencyConversionError,
  currentCurrencyConversion,
  recordCurrencyConversion,
  type CurrencyConversionRecord,
} from '../fx/currency-conversion.ts';
import { proposeExchangeRate } from '../fx/exchange-rates.ts';
import { hasReimbursementOverrideColumn, receiptReimbursementSql } from './own-reimbursement.ts';
import { settledChoiceConflict } from './claim-cover-pay.ts';
import { convertExact, formatMinorPlain, isCurrency, money } from '@ja/money';
import {
  AssignmentExpensePolicyRepository,
  type AssignmentExpensePolicy,
} from './assignment-expense-policy-repository.ts';

/**
 * Owner request 2026-12-04 (call items 8 and 10): an expense approved by the Owner is
 * classified in the same step from the person's dated expense policy, converted into the
 * project currency at the stored official ECB rate of the expense date, and a meals / per diem
 * claim on a day already covered by the client per diem in Extras is never recharged to the
 * client (the worker's reimbursement is unaffected).
 */

type ExpenseFacts = {
  id: string;
  project_id: string;
  worker_id: string;
  spent_on: string;
  category: string;
  who_paid: string;
  currency: string;
  amount_minor: number;
  tax_amount_minor: number | null;
  version: number;
  approval_state: string;
  commercial_classification_state: string;
  project_currency: string;
};

function readExpense(sqlite: DatabaseSync, expenseId: string): ExpenseFacts | undefined {
  return sqlite
    .prepare(
      `SELECT e.id,e.project_id,e.worker_id,e.spent_on,e.category,e.who_paid,e.currency,
              e.amount_minor,e.tax_amount_minor,e.version,e.approval_state,
              e.commercial_classification_state,p.currency project_currency
         FROM expense e JOIN project p ON p.id=e.project_id WHERE e.id=?`,
    )
    .get(expenseId) as ExpenseFacts | undefined;
}

export type EcbExpenseConversionOutcome =
  | Readonly<{ status: 'same_currency' }>
  | Readonly<{ status: 'existing' | 'created'; record: CurrencyConversionRecord }>
  | Readonly<{
      status: 'no_rate';
      sourceCurrency: string;
      projectCurrency: string;
      spentOn: string;
    }>;

/**
 * The audited conversion of a foreign-currency expense into the project currency: the current
 * conversion of exactly this receipt amount when one exists, otherwise a new one at the stored
 * ECB rate for the expense date (latest published day on or before it, never a stale one).
 * `no_rate` when no usable ECB rate is stored: nothing is guessed or written.
 */
export function ensureEcbExpenseConversion(
  sqlite: DatabaseSync,
  principal: Principal,
  expenseId: string,
  input: Readonly<{ idempotencyKey: string; note: string }>,
): EcbExpenseConversionOutcome {
  const expense = readExpense(sqlite, expenseId);
  if (!expense) throw new ValidationError('Expense not found');
  if (expense.currency === expense.project_currency) return { status: 'same_currency' };
  const current = currentCurrencyConversion(sqlite, 'expense', expenseId, expense.project_currency);
  if (current && current.sourceAmountMinor === String(expense.amount_minor))
    return { status: 'existing', record: current };
  const proposal = proposeExchangeRate(
    sqlite,
    expense.currency,
    expense.project_currency,
    expense.spent_on,
  );
  if (!proposal || proposal.stale)
    return {
      status: 'no_rate',
      sourceCurrency: expense.currency,
      projectCurrency: expense.project_currency,
      spentOn: expense.spent_on,
    };
  try {
    const record = recordCurrencyConversion(sqlite, principal, {
      sourceKind: 'expense',
      sourceId: expenseId,
      targetCurrency: expense.project_currency,
      rate: proposal.rate,
      rateSource: 'ECB',
      note: `${input.note} (ECB ${proposal.rateDate})`,
      idempotencyKey: input.idempotencyKey,
      expectedCurrentId: current?.id ?? null,
    });
    return { status: 'created', record };
  } catch (caught) {
    if (caught instanceof CurrencyConversionError) {
      if (caught.code === 'access_denied') throw new AccessDeniedError(caught.message);
      if (caught.code === 'invalid' || caught.code === 'not_found')
        throw new ValidationError(caught.message);
      throw new ConflictError(caught.message);
    }
    throw caught;
  }
}

/** True when the person's Extras in force on `date` bill the client a per diem. */
export function clientPerDiemCoversDay(
  sqlite: DatabaseSync,
  input: Readonly<{ projectId: string; workerId: string; date: string }>,
): boolean {
  return (
    claimCoverFor(sqlite, {
      project_id: input.projectId,
      worker_id: input.workerId,
      spent_on: input.date,
      category: 'meals',
      quantity: null,
    }).client !== null
  );
}

export type PolicyClassificationPlan = Readonly<{
  policy: AssignmentExpensePolicy;
  clientTreatment: ExpenseCommercialClassificationInput['clientTreatment'];
  billingTreatment: ExpenseCommercialClassificationInput['billingTreatment'];
  markupBps: number;
  /** Set when the plan departs from the policy (recorded as an explained override). */
  overrideReason: string | null;
  /** The Extras item that already charges the client for this day (claim not recharged). */
  coveredBy: Readonly<{ itemKind: string; itemName: string | null }> | null;
  /** Client line = same quantity x the item's client unit (plan 02 section 11). */
  clientUnitPricing: ClientUnitPricing | null;
}>;

function itemLabel(kind: string, name: string | null): string {
  return name ?? kind.replace(/_/gu, ' ');
}

/**
 * The commercial treatment the dated assignment policy gives this expense, with the per diem
 * rule applied: a meals / per diem claim on a day the client per diem covers is not recharged.
 * Null when no policy applies (the issue says why).
 */
export function policyClassificationPlan(
  sqlite: DatabaseSync,
  expenseId: string,
): { plan: PolicyClassificationPlan | null; issue: string | null } {
  const expense = readExpense(sqlite, expenseId);
  if (!expense) return { plan: null, issue: 'expense_not_found' };
  const resolution = new AssignmentExpensePolicyRepository(sqlite).resolve({
    projectId: expense.project_id,
    workerId: expense.worker_id,
    spentOn: expense.spent_on,
    category: expense.category,
    whoPaid: expense.who_paid,
  });
  if (!resolution.policy) return { plan: null, issue: resolution.issue };
  const policy = resolution.policy;
  const clientTreatment =
    policy.clientRecovery === 'at_cost' || policy.clientRecovery === 'markup'
      ? 'reimbursable'
      : policy.clientRecovery === 'included'
        ? 'all_in'
        : 'non_billable';
  const billingTreatment =
    policy.clientRecovery === 'at_cost'
      ? 'reimbursable_at_cost'
      : policy.clientRecovery === 'markup'
        ? 'reimbursable_plus_markup'
        : policy.clientRecovery === 'included'
          ? 'all_in'
          : policy.clientRecovery === 'client_direct'
            ? 'client_direct'
            : 'internal_non_billable';
  const facts = readExpenseQuantityFacts(sqlite, expenseId);
  const payerCanBeBilled = expense.who_paid !== 'client' && billingTreatment !== 'client_direct';
  const pricing = facts && payerCanBeBilled ? clientUnitPricingFor(sqlite, facts) : null;
  if (pricing)
    return {
      plan: {
        policy,
        clientTreatment: 'reimbursable',
        billingTreatment: 'allowance_per_diem',
        markupBps: 0,
        overrideReason: `Billed by the Extras item ${itemLabel(pricing.itemKind, pricing.itemName)}: ${pricing.quantity} x ${formatMinorPlain(pricing.unitMinor, pricing.currency)} = ${formatMinorPlain(pricing.totalMinor, pricing.currency)} ${pricing.currency} at the client unit price.`,
        coveredBy: null,
        clientUnitPricing: pricing,
      },
      issue: null,
    };
  const cover = facts ? claimCoverFor(sqlite, facts).client : null;
  if (clientTreatment === 'reimbursable' && cover)
    return {
      plan: {
        policy,
        clientTreatment: 'non_billable',
        billingTreatment: 'internal_non_billable',
        markupBps: 0,
        overrideReason: `Client per diem in Extras covers ${expense.spent_on}: ${expense.category} claim is not recharged to the client (covered by ${itemLabel(cover.itemKind, cover.itemName)}); worker reimbursement follows the expense policy.`,
        coveredBy: { itemKind: cover.itemKind, itemName: cover.itemName },
        clientUnitPricing: null,
      },
      issue: null,
    };
  return {
    plan: {
      policy,
      clientTreatment,
      billingTreatment,
      markupBps: policy.markupBps,
      overrideReason: null,
      coveredBy: null,
      clientUnitPricing: null,
    },
    issue: null,
  };
}

export type OwnerApprovalClassificationOutcome =
  | Readonly<{
      state: 'classified';
      perDiemCovered: boolean;
      conversion: 'none' | 'existing' | 'created';
      /** Set when the client line is the quantity x the Extras item's client unit. */
      clientUnitPricing?: ClientUnitPricing | null;
    }>
  | Readonly<{
      state: 'needs_rate';
      sourceCurrency: string;
      projectCurrency: string;
      spentOn: string;
    }>
  | Readonly<{
      /** Plan 04 section 7.2: an ECB rate is proposed; the owner confirms it before billing. */
      state: 'needs_confirmation';
      sourceCurrency: string;
      projectCurrency: string;
      spentOn: string;
      proposedRate: string;
      rateDate: string;
    }>
  | Readonly<{ state: 'not_classified'; reason: string }>;

/** The rate the owner confirmed in the approval dialog: the ECB proposal, or one he typed. */
export type OwnerRateConfirmation = Readonly<{ rate: string; rateSource: 'ECB' | 'manual' }>;

type Classify = (
  principal: Principal,
  input: ExpenseCommercialClassificationInput,
) => ExpenseCommercialClassificationResult;

const AUTO_REASON = 'Classified from the person expense policy on owner approval';

/**
 * What the approval dialog shows for a foreign receipt: the ECB rate of the expense date
 * (latest published day on or before it) and the converted amount, or null when no usable
 * ECB rate is stored (the owner types the rate). Nothing is written.
 */
export function ownerApprovalRateProposal(
  sqlite: DatabaseSync,
  expenseId: string,
): Readonly<{
  sourceCurrency: string;
  projectCurrency: string;
  spentOn: string;
  amountMinor: string;
  proposal: Readonly<{ rate: string; rateDate: string; convertedMinor: string }> | null;
  existing: Readonly<{ rate: string; rateSource: string; convertedMinor: string }> | null;
}> | null {
  const expense = readExpense(sqlite, expenseId);
  if (!expense || expense.currency === expense.project_currency) return null;
  const current = currentCurrencyConversion(sqlite, 'expense', expenseId, expense.project_currency);
  const proposal = proposeExchangeRate(
    sqlite,
    expense.currency,
    expense.project_currency,
    expense.spent_on,
  );
  const usable = proposal && !proposal.stale ? proposal : null;
  return {
    sourceCurrency: expense.currency,
    projectCurrency: expense.project_currency,
    spentOn: expense.spent_on,
    amountMinor: String(expense.amount_minor),
    proposal:
      usable && isCurrency(expense.currency) && isCurrency(expense.project_currency)
        ? {
            rate: usable.rate,
            rateDate: usable.rateDate,
            convertedMinor: convertExact(
              money(expense.currency, BigInt(expense.amount_minor)),
              usable.rate,
              expense.project_currency,
            ).target.minorUnits.toString(),
          }
        : null,
    existing:
      current && current.sourceAmountMinor === String(expense.amount_minor)
        ? {
            rate: current.rate,
            rateSource: current.rateSource,
            convertedMinor: current.targetAmountMinor,
          }
        : null,
  };
}

function confirmedConversion(
  sqlite: DatabaseSync,
  principal: Principal,
  expense: ExpenseFacts,
  confirmation: OwnerRateConfirmation,
): CurrencyConversionRecord {
  const current = currentCurrencyConversion(
    sqlite,
    'expense',
    expense.id,
    expense.project_currency,
  );
  try {
    return recordCurrencyConversion(sqlite, principal, {
      sourceKind: 'expense',
      sourceId: expense.id,
      targetCurrency: expense.project_currency,
      rate: confirmation.rate,
      rateSource: confirmation.rateSource,
      note:
        confirmation.rateSource === 'ECB'
          ? 'ECB rate confirmed by the owner on approval'
          : 'Rate typed by the owner on approval',
      idempotencyKey: `owner-approval-rate:${expense.id}:${expense.amount_minor}:${confirmation.rateSource}:${confirmation.rate}`,
      expectedCurrentId: current?.id ?? null,
    });
  } catch (caught) {
    if (caught instanceof CurrencyConversionError) {
      if (caught.code === 'access_denied') throw new AccessDeniedError(caught.message);
      if (caught.code === 'invalid' || caught.code === 'not_found')
        throw new ValidationError(caught.message);
      // The ECB rate on screen is no longer the stored one: the whole approval is refused.
      throw new ConflictError(caught.message);
    }
    throw caught;
  }
}

/**
 * Classify a just-approved expense from its assignment policy, inside the caller's approval
 * transaction (plan 04 section 7.1 R1: approving an expense on a "charge to client" rule makes
 * it billable in the same step). A foreign receipt needs the conversion the owner confirmed in
 * the approval dialog (`confirmation`), or an earlier confirmed conversion of exactly this
 * amount; otherwise the expense is approved, stays unclassified and the outcome carries the
 * proposed ECB rate (`needs_confirmation`) or says none is stored (`needs_rate`). A confirmed
 * rate that is no longer the stored ECB rate refuses the whole approval. Other refusals roll
 * back to the savepoint and leave the expense unclassified. The caller audits the outcome.
 */
export function classifyOnOwnerApproval(
  sqlite: DatabaseSync,
  principal: Principal,
  expenseId: string,
  classify: Classify,
  confirmation: OwnerRateConfirmation | null = null,
): OwnerApprovalClassificationOutcome {
  const before = readExpense(sqlite, expenseId);
  if (!before || before.commercial_classification_state !== 'unclassified')
    return { state: 'not_classified', reason: 'already_classified' };
  const { plan, issue } = policyClassificationPlan(sqlite, expenseId);
  if (!plan) return { state: 'not_classified', reason: issue ?? 'missing_policy' };
  if (Number(before.tax_amount_minor ?? 0) !== 0)
    return { state: 'not_classified', reason: 'tax_review_required' };
  let conversionStatus: 'none' | 'existing' | 'created' = 'none';
  if (before.currency !== before.project_currency) {
    const current = currentCurrencyConversion(
      sqlite,
      'expense',
      expenseId,
      before.project_currency,
    );
    if (current && current.sourceAmountMinor === String(before.amount_minor))
      conversionStatus = 'existing';
    else if (!confirmation) {
      const proposal = proposeExchangeRate(
        sqlite,
        before.currency,
        before.project_currency,
        before.spent_on,
      );
      const base = {
        sourceCurrency: before.currency,
        projectCurrency: before.project_currency,
        spentOn: before.spent_on,
      };
      return proposal && !proposal.stale
        ? {
            state: 'needs_confirmation',
            ...base,
            proposedRate: proposal.rate,
            rateDate: proposal.rateDate,
          }
        : { state: 'needs_rate', ...base };
    } else {
      // Outside the savepoint: a stale confirmation refuses the approval itself.
      confirmedConversion(sqlite, principal, before, confirmation);
      conversionStatus = 'created';
    }
  }
  try {
    return runImmediateTransaction(
      sqlite,
      'owner-approval-classification',
      (): OwnerApprovalClassificationOutcome => {
        const current = readExpense(sqlite, expenseId)!;
        const pricing = plan.clientUnitPricing;
        classify(principal, {
          expenseId,
          expectedVersion: current.version,
          clientTreatment: plan.clientTreatment,
          billingTreatment: plan.billingTreatment,
          markupBps: plan.markupBps,
          taxBps: 0,
          reason: plan.overrideReason ?? AUTO_REASON,
          idempotencyKey: `owner-approval-classification:${expenseId}:${current.version}`,
          overrideExpensePolicy: plan.overrideReason !== null,
          clientUnitPricing: pricing
            ? {
                assignmentExtraItemId: pricing.assignmentExtraItemId,
                quantity: pricing.quantity,
                unitMinor: Number(pricing.unitMinor),
              }
            : null,
        });
        return {
          state: 'classified',
          perDiemCovered: plan.coveredBy !== null,
          conversion: conversionStatus,
          ...(pricing ? { clientUnitPricing: pricing } : {}),
        };
      },
    );
  } catch (caught) {
    // The savepoint rolled back any partial classification.
    if (caught instanceof ValidationError || caught instanceof ConflictError)
      return { state: 'not_classified', reason: caught.message };
    throw caught;
  }
}

/**
 * Plan 02 section 10, worker side: the owner chooses to pay the per diem (the claim is not
 * refunded) or the claim (refunded; the item's worker units for that day are skipped, stored
 * with the claim id on the audit event). Never automatic; refused when no per diem with a
 * worker amount covers the claim day, or once the claim is reimbursed.
 */
export function applyClaimCoverChoice(
  sqlite: DatabaseSync,
  principal: Principal,
  expenseId: string,
  choice: ClaimCoverChoice,
): void {
  if (principal.role !== 'owner_admin')
    throw new AccessDeniedError('Only the owner chooses how a covered claim is paid');
  if (choice !== 'per_diem' && choice !== 'claim')
    throw new ValidationError('Choose the per diem or the claim');
  const facts = readExpenseQuantityFacts(sqlite, expenseId);
  if (!facts) throw new ValidationError('Expense not found');
  const row = sqlite
    .prepare(
      `SELECT approval_state,commercial_classification_state,${receiptReimbursementSql(sqlite, 'expense')} receipt_reimbursement,
              CAST(reimbursement_amount_minor AS TEXT) reimbursement_amount_minor,
              reimbursement_state,reimbursed_at,invoice_id,version
         FROM expense WHERE id=?`,
    )
    .get(expenseId) as {
    approval_state: string;
    commercial_classification_state: string;
    receipt_reimbursement: number;
    reimbursement_amount_minor: string | null;
    reimbursement_state: string | null;
    reimbursed_at: string | null;
    invoice_id: string | null;
    version: number;
  };
  if (facts.who_paid !== 'worker')
    throw new ValidationError('Only a claim the worker paid can be covered by the per diem');
  if (['void', 'rejected'].includes(row.approval_state))
    throw new ConflictError('Withdrawn or rejected expense cannot change');
  if (row.reimbursement_state === 'reimbursed' || row.reimbursed_at)
    throw new ConflictError('This claim is already reimbursed');
  const cover = claimCoverFor(sqlite, facts).worker;
  if (!cover) throw new ValidationError('No per diem with a worker amount covers this claim day');
  // A settled period keeps what it paid: the choice cannot add the claim or drop the claim.
  const settled = settledChoiceConflict(sqlite, {
    projectId: facts.project_id,
    workerId: facts.worker_id,
    expenseId,
    date: facts.spent_on,
    itemKind: cover.itemKind,
    choice,
  });
  if (settled) throw new ConflictError(settled);
  const classified =
    row.receipt_reimbursement === 1 && row.commercial_classification_state === 'classified';
  const refund =
    choice === 'per_diem'
      ? { amount: '0', state: 'not_applicable' }
      : { amount: facts.amount_minor, state: 'pending' };
  if (classified) {
    const supportsOverride = hasReimbursementOverrideColumn(sqlite);
    const changed = sqlite
      .prepare(
        `UPDATE expense SET reimbursement_amount_minor=?,reimbursement_state=?,
                ${supportsOverride ? "reimbursement_override=CASE WHEN reimbursement_override IS NULL THEN NULL ELSE ? END," : ''}
                version=version+1,updated_at=?
          WHERE id=? AND version=? AND invoice_id IS NULL
            AND COALESCE(reimbursement_state,'pending')<>'reimbursed' AND reimbursed_at IS NULL`,
      )
      .run(
        BigInt(refund.amount), refund.state,
        ...(supportsOverride ? [choice === 'claim' ? 1 : 0] : []),
        new Date().toISOString(), expenseId, row.version,
      );
    if (changed.changes !== 1) throw new ConflictError('Expense changed before the choice');
  }
  recordAuditEvent(sqlite, principal, 'expense.claim_cover_choice', 'expense', expenseId, {
    projectId: facts.project_id,
    choice,
    itemId: cover.itemId,
    itemKind: cover.itemKind,
    itemName: cover.itemName,
    // The days whose item worker units are skipped when the claim is paid instead.
    days: [facts.spent_on],
    workerUnitMinor: cover.workerUnitMinor,
    workerCurrency: cover.workerCurrency,
    before: {
      reimbursementAmountMinor: row.reimbursement_amount_minor,
      reimbursementState: row.reimbursement_state,
    },
    after: classified
      ? { reimbursementAmountMinor: refund.amount, reimbursementState: refund.state }
      : { appliedOnClassification: true },
  });
}
