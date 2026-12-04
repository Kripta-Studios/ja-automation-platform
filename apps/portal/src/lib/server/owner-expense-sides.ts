import type { DatabaseSync } from 'node:sqlite';
import { expenseSidesFor, ownerApprovalRateProposal, policyClassificationPlan } from '@ja/database';

/**
 * Owner-only facts for one pending expense in the approval queue (plan 02 sections 10-11,
 * plan 04 section 7): the two side lines (Worker gets / Client pays), whether a per diem
 * already covers the claim day on each side, whether approving charges it to the client, and
 * for a foreign receipt the ECB rate proposed for confirmation. Never sent to a worker or PM:
 * it carries client prices and the worker's pay.
 */
export function ownerExpenseSides(
  sqlite: DatabaseSync,
  expenseId: string,
): Record<string, unknown> {
  const sides = expenseSidesFor(sqlite, expenseId);
  if (!sides) return {};
  const { plan } = policyClassificationPlan(sqlite, expenseId);
  const rate = ownerApprovalRateProposal(sqlite, expenseId);
  const out: Record<string, unknown> = {
    owner_sides: true,
    owner_charge: plan ? (plan.clientTreatment === 'reimbursable' ? 'on' : 'off') : 'unknown',
  };
  if (sides.quantity !== null && sides.unitAmountMinor !== null) {
    out.expense_quantity = sides.quantity;
    out.expense_unit_minor = sides.unitAmountMinor;
  }
  if (sides.clientPricing) {
    out.client_quantity = sides.clientPricing.quantity;
    out.client_unit_minor = sides.clientPricing.unitMinor;
    out.client_total_minor = sides.clientPricing.totalMinor;
    out.client_currency = sides.clientPricing.currency;
  }
  if (sides.cover.client) {
    out.cover_client_kind = sides.cover.client.itemKind;
    out.cover_client_name = sides.cover.client.itemName ?? '';
  }
  if (sides.cover.worker) {
    out.cover_worker_kind = sides.cover.worker.itemKind;
    out.cover_worker_name = sides.cover.worker.itemName ?? '';
    out.cover_worker_unit_minor = sides.cover.worker.workerUnitMinor;
    out.cover_worker_currency = sides.cover.worker.workerCurrency;
    out.cover_choice = sides.choice ?? '';
  }
  if (rate) {
    out.rate_project_currency = rate.projectCurrency;
    out.rate_spent_on = rate.spentOn;
    if (rate.existing) {
      out.rate_existing = rate.existing.rate;
      out.rate_existing_converted_minor = rate.existing.convertedMinor;
    } else if (rate.proposal) {
      out.rate_proposed = rate.proposal.rate;
      out.rate_date = rate.proposal.rateDate;
      out.rate_converted_minor = rate.proposal.convertedMinor;
    } else out.rate_missing = true;
  }
  return out;
}
