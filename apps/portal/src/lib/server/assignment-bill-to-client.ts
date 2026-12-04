import {
  AccessDeniedError,
  billToClientImpact,
  setAssignmentBillToClient,
  type BillToClientImpact,
} from '@ja/database';
import type { openPortalRepository } from './portal-repository';

type Context = ReturnType<typeof openPortalRepository>;

export type BillToClientResult =
  | { saved: false; impact: BillToClientImpact }
  | { saved: true; billToClient: boolean; version: number; impact: BillToClientImpact };

/**
 * Team › person: "Billed to the client" (item 30, plan 10 section 7). Owner / Finance only.
 * When approved hours not yet invoiced would leave or enter billing, or a draft holds them, the
 * first call only returns the counts (the form asks once); `confirmed` then saves.
 */
export function changeAssignmentBillToClient(
  context: Context,
  input: {
    projectId: string;
    assignmentId: string;
    version: number;
    billToClient: boolean;
    reason: string;
    confirmed: boolean;
  },
): BillToClientResult {
  if (!['owner_admin', 'finance_admin'].includes(context.principal.role))
    throw new AccessDeniedError('Owner or Finance role required');
  const member = context.sqlite
    .prepare('SELECT project_id,bill_to_client FROM project_member WHERE id=?')
    .get(input.assignmentId) as { project_id: string; bill_to_client: number } | undefined;
  if (!member || member.project_id !== input.projectId)
    throw new AccessDeniedError('Assignment is not on this project');
  // Object-level access to the project (throws for projects outside the caller's scope).
  context.repository.projectOverview(context.principal, input.projectId, { includeFinance: false });
  const impact = billToClientImpact(context.sqlite, input.assignmentId);
  const changes = (Number(member.bill_to_client) === 1) !== input.billToClient;
  if (changes && !input.confirmed && (impact.approvedEntries > 0 || impact.draftInvoices > 0))
    return { saved: false, impact };
  const saved = setAssignmentBillToClient(context.sqlite, context.principal, {
    projectId: input.projectId,
    assignmentId: input.assignmentId,
    version: input.version,
    billToClient: input.billToClient,
    reason: input.reason,
  });
  return { saved: true, ...saved };
}
