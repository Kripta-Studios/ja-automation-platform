import { OwnerExpenseControls } from '@ja/database';
import type { openPortalRepository } from './portal-repository';

/**
 * OwnerExpenseControls wired to the repository's classification and Owner approval, so
 * "invoiced outside", "charge to client" and "Edit and approve" use the same paths as the
 * Finance and Approvals screens.
 */
export function ownerExpenseControls(
  context: ReturnType<typeof openPortalRepository>,
): OwnerExpenseControls {
  return new OwnerExpenseControls(context.sqlite, {
    classify: (principal, input) =>
      context.repository.classifyExpenseCommercially(principal, input),
    approve: (principal, expenseId) =>
      context.repository.operationalApproveExpense(principal, expenseId, 'approved'),
    ensureAssignment: (principal, input) =>
      context.repository.ownerEnsureCoveringAssignment(principal, input),
  });
}
