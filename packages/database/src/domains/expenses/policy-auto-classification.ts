import type { DatabaseSync } from 'node:sqlite';
import type { Principal } from '@ja/domain';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import { AssignmentExtrasResolver } from '../commercial/assignment-extras.ts';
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

/** Categories that the client per diem in Extras already pays for. */
export const PER_DIEM_COVERED_CATEGORIES: ReadonlySet<string> = new Set(['meals', 'per_diem']);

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
  const extras = new AssignmentExtrasResolver(sqlite, input.projectId).on(
    input.workerId,
    input.date,
  );
  return extras?.perDiemClientMinor != null && BigInt(extras.perDiemClientMinor) > 0n;
}

export type PolicyClassificationPlan = Readonly<{
  policy: AssignmentExpensePolicy;
  clientTreatment: ExpenseCommercialClassificationInput['clientTreatment'];
  billingTreatment: ExpenseCommercialClassificationInput['billingTreatment'];
  markupBps: number;
  /** Set when the plan departs from the policy (recorded as an explained override). */
  overrideReason: string | null;
}>;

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
  if (
    clientTreatment === 'reimbursable' &&
    PER_DIEM_COVERED_CATEGORIES.has(expense.category) &&
    clientPerDiemCoversDay(sqlite, {
      projectId: expense.project_id,
      workerId: expense.worker_id,
      date: expense.spent_on,
    })
  )
    return {
      plan: {
        policy,
        clientTreatment: 'non_billable',
        billingTreatment: 'internal_non_billable',
        markupBps: 0,
        overrideReason: `Client per diem in Extras covers ${expense.spent_on}: ${expense.category} claim is not recharged to the client; worker reimbursement follows the expense policy.`,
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
    },
    issue: null,
  };
}

export type OwnerApprovalClassificationOutcome =
  | Readonly<{
      state: 'classified';
      perDiemCovered: boolean;
      conversion: 'none' | 'existing' | 'created';
    }>
  | Readonly<{
      state: 'needs_rate';
      sourceCurrency: string;
      projectCurrency: string;
      spentOn: string;
    }>
  | Readonly<{ state: 'not_classified'; reason: string }>;

type Classify = (
  principal: Principal,
  input: ExpenseCommercialClassificationInput,
) => ExpenseCommercialClassificationResult;

const AUTO_REASON = 'Classified from the person expense policy on owner approval';

/**
 * Classify a just-approved expense from its assignment policy, inside the caller's approval
 * transaction. Never blocks the approval: when no policy applies, no ECB rate is stored for the
 * expense date, or classification is refused, every write of this step is rolled back to its
 * savepoint and the expense stays unclassified. The caller audits the returned outcome.
 */
export function classifyOnOwnerApproval(
  sqlite: DatabaseSync,
  principal: Principal,
  expenseId: string,
  classify: Classify,
): OwnerApprovalClassificationOutcome {
  const before = readExpense(sqlite, expenseId);
  if (!before || before.commercial_classification_state !== 'unclassified')
    return { state: 'not_classified', reason: 'already_classified' };
  const { plan, issue } = policyClassificationPlan(sqlite, expenseId);
  if (!plan) return { state: 'not_classified', reason: issue ?? 'missing_policy' };
  if (Number(before.tax_amount_minor ?? 0) !== 0)
    return { state: 'not_classified', reason: 'tax_review_required' };
  try {
    return runImmediateTransaction(
      sqlite,
      'owner-approval-classification',
      (): OwnerApprovalClassificationOutcome => {
        const conversion = ensureEcbExpenseConversion(sqlite, principal, expenseId, {
          idempotencyKey: `owner-approval-ecb:${expenseId}:${before.amount_minor}`,
          note: 'Official ECB rate applied on owner approval',
        });
        // Nothing was written: approve, leave unclassified, flag the missing rate.
        if (conversion.status === 'no_rate')
          return {
            state: 'needs_rate',
            sourceCurrency: conversion.sourceCurrency,
            projectCurrency: conversion.projectCurrency,
            spentOn: conversion.spentOn,
          };
        const current = readExpense(sqlite, expenseId)!;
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
        });
        return {
          state: 'classified',
          perDiemCovered: plan.overrideReason !== null,
          conversion: conversion.status === 'same_currency' ? 'none' : conversion.status,
        };
      },
    );
  } catch (caught) {
    // The savepoint rolled back the conversion and any partial classification.
    if (caught instanceof ValidationError || caught instanceof ConflictError)
      return { state: 'not_classified', reason: caught.message };
    throw caught;
  }
}
