import type { DatabaseSync } from 'node:sqlite';
import { verifiedExpenseProjectAmountMinor } from '../fx/currency-conversion.ts';
import { projectRefundMinor } from './own-reimbursement.ts';
import { currentExpenseSql } from './current-expense.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';

export type SettledExpenseCorrection = {
  currency: string;
  paidMinor: string;
  entitlementMinor: string;
  payableMinor: string;
  recoverableMinor: string;
};

function balance(
  currency: string,
  paidMinor: string,
  entitlementMinor: string,
): SettledExpenseCorrection {
  const difference = BigInt(entitlementMinor) - BigInt(paidMinor);
  return {
    currency,
    paidMinor,
    entitlementMinor,
    payableMinor: difference > 0n ? difference.toString() : '0',
    recoverableMinor: difference < 0n ? (-difference).toString() : '0',
  };
}

export function settledEntitlementSql(alias = 'e'): string {
  return `(SELECT json_extract(a.details_json,'$.entitlementMinor') FROM audit_event a
    WHERE a.entity_type='expense' AND a.entity_id=${alias}.id AND a.action='expense.owner_edit'
      AND json_extract(a.details_json,'$.kind')='settled_reimbursement_entitlement'
    ORDER BY a.rowid DESC LIMIT 1)`;
}

export function settledExpenseCorrection(
  sqlite: DatabaseSync,
  expenseId: string,
): SettledExpenseCorrection | null {
  const row = sqlite
    .prepare(
      `SELECT a.details_json, CASE WHEN e.reimbursed_at IS NOT NULL OR e.reimbursement_state IN ('reimbursed','paid') THEN CAST(COALESCE(e.reimbursement_amount_minor,e.amount_minor) AS TEXT) ELSE '0' END paid_minor FROM audit_event a JOIN expense e ON e.id=a.entity_id WHERE a.entity_type='expense'
    AND entity_id=? AND action='expense.owner_edit' AND json_extract(details_json,'$.kind')='settled_reimbursement_entitlement'
    ORDER BY a.rowid DESC LIMIT 1`,
    )
    .get(expenseId) as { details_json: string; paid_minor: string } | undefined;
  if (!row) return null;
  const details = JSON.parse(row.details_json) as SettledExpenseCorrection;
  return balance(details.currency, row.paid_minor, details.entitlementMinor);
}

export function workerEntitlementForEdit(
  sqlite: DatabaseSync,
  expenseId: string,
): SettledExpenseCorrection | null {
  const prior = settledExpenseCorrection(sqlite, expenseId);
  if (prior) return prior;
  const paid = sqlite
    .prepare(
      `SELECT currency,CAST(COALESCE(reimbursement_amount_minor,amount_minor) AS TEXT) amount FROM expense
    WHERE id=? AND who_paid='worker' AND (reimbursed_at IS NOT NULL OR reimbursement_state IN ('reimbursed','paid'))`,
    )
    .get(expenseId);
  return paid ? balance(String(paid.currency), String(paid.amount), String(paid.amount)) : null;
}

/** The payment belongs to the currency and receipt valuation at the time of transfer. */
export function settledEntitlementProjectMinor(
  sqlite: DatabaseSync,
  expenseId: string,
  settlement: SettledExpenseCorrection,
  projectCurrency: string,
): string | null {
  if (settlement.entitlementMinor === '0' || settlement.currency === projectCurrency)
    return settlement.entitlementMinor;
  const source = sqlite
    .prepare(
      `SELECT id,currency,spent_on,CAST(amount_minor AS TEXT) amount_minor,
    CAST(project_currency_amount_minor AS TEXT) project_currency_amount_minor FROM expense WHERE id=?`,
    )
    .get(expenseId) as {
    id: string;
    currency: string;
    spent_on: string;
    amount_minor: string;
    project_currency_amount_minor: string | null;
  };
  if (source.currency !== settlement.currency) return null;
  return projectRefundMinor(
    settlement.entitlementMinor,
    source.amount_minor,
    settlement.currency,
    projectCurrency,
    verifiedExpenseProjectAmountMinor(sqlite, { ...source, project_currency: projectCurrency }),
  );
}

/** Run inside the source correction transaction, before advancing its optimistic version. */
export function recordSettledExpenseEntitlementCorrection(
  sqlite: DatabaseSync,
  input: {
    expenseId: string;
    expectedVersion: number;
    correctedMinor: string;
    actorUserId: string;
    reason?: string;
    correlationId?: string;
  },
): SettledExpenseCorrection {
  if (
    !sqlite
      .prepare("SELECT 1 FROM user WHERE id=? AND role='owner_admin' AND status='active'")
      .get(input.actorUserId)
  )
    throw new AccessDeniedError('Active owner required to correct a settled reimbursement');
  if (
    !/^\d{1,16}$/.test(input.correctedMinor) ||
    BigInt(input.correctedMinor) > BigInt(Number.MAX_SAFE_INTEGER)
  )
    throw new ValidationError('Enter a nonnegative reimbursement in minor units');
  const previous = settledExpenseCorrection(sqlite, input.expenseId);
  const expense = sqlite
    .prepare(
      `SELECT project_id,currency,CAST(COALESCE(reimbursement_amount_minor, amount_minor) AS TEXT) paid_minor
    FROM expense WHERE id=? AND who_paid='worker' AND (?=1 OR reimbursed_at IS NOT NULL OR reimbursement_state IN ('reimbursed','paid'))`,
    )
    .get(input.expenseId, previous ? 1 : 0) as
    | { project_id: string; currency: string; paid_minor: string }
    | undefined;
  const version = sqlite
    .prepare(`SELECT version FROM ${currentExpenseSql(sqlite)} WHERE id=?`)
    .get(input.expenseId)?.version;
  if (!expense || version !== input.expectedVersion)
    throw new ConflictError('Settled expense changed. Reload the expense.');
  const target = balance(
    previous?.currency ?? expense.currency,
    previous?.paidMinor ?? expense.paid_minor,
    BigInt(input.correctedMinor).toString(),
  );
  if ((previous?.entitlementMinor ?? target.paidMinor) !== target.entitlementMinor)
    recordAuditEvent(
      sqlite,
      { userId: input.actorUserId, correlationId: input.correlationId },
      'expense.owner_edit',
      'expense',
      input.expenseId,
      {
        kind: 'settled_reimbursement_entitlement',
        projectId: expense.project_id,
        ...target,
        before: previous ?? balance(expense.currency, expense.paid_minor, expense.paid_minor),
        after: target,
        reason: input.reason?.trim() || null,
        sourceVersion: input.expectedVersion,
      },
    );
  return target;
}
