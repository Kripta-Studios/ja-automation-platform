import { v7 as uuidv7 } from 'uuid';

export {
  ACCOUNTING_PACK_COST_FX_SCHEMA,
  ACCOUNTING_PACK_DATA_TEMPLATE_VERSION,
  ACCOUNTING_PACK_PDF_TEMPLATE_VERSION,
  FIELD_REPORT_TEMPLATE_VERSION,
  INVOICE_TEMPLATE_VERSION,
  PERIOD_REPORT_TEMPLATE_VERSION,
  SPREADSHEET_TEMPLATE_VERSION,
  WORKER_STATEMENT_TEMPLATE_VERSION,
  accountingPackExportTemplateVersion,
  localizedPdfRendererVersion,
  localizedPdfTemplateVersion,
  workerStatementRendererVersion,
  type AccountingPackVersionedExportType,
  type LocalizedPdfOwnerType,
} from './report-versions.ts';

export const roles = [
  'owner_admin',
  'finance_admin',
  'project_manager',
  'worker',
  'auditor_read_only',
] as const;
export type Role = (typeof roles)[number];
export const approvalStates = [
  'draft',
  'submitted',
  'needs_changes',
  'approved',
  'locked',
  'rejected',
] as const;
export type ApprovalState = (typeof approvalStates)[number];
export const syncOutcomes = ['accepted', 'conflict', 'rejected'] as const;

export type Principal = Readonly<{
  userId: string;
  role: Role;
  projectIds: ReadonlySet<string>;
  sessionId?: string;
  correlationId?: string;
  /**
   * R5: present only for a finance_admin who holds the active `back_office` capability
   * (table user_capability). Absent = not back office. The server re-reads the row on
   * every request (principalFor), so a revoke takes effect on the next request.
   */
  backOffice?: BackOfficeSwitches;
}>;
/** The two owner switches of a back-office user (plan 10, section 4). */
export type BackOfficeSwitches = Readonly<{
  /** On (default): a change to an approved record is a proposal the owner approves. */
  approvedEditsNeedOwner: boolean;
  /** Off (default): no worker pay, cost or profit. */
  seesWorkerPay: boolean;
}>;
export type OwnedRecord = Readonly<{ ownerId: string; projectId: string }>;

export const newId = (): string => uuidv7();

export function canReadRecord(principal: Principal, record: OwnedRecord): boolean {
  if (
    principal.role === 'owner_admin' ||
    principal.role === 'finance_admin' ||
    principal.role === 'auditor_read_only'
  )
    return true;
  if (!principal.projectIds.has(record.projectId)) return false;
  return principal.role === 'project_manager' || principal.userId === record.ownerId;
}

export const canManageClients = (principal: Principal): boolean =>
  principal.role === 'owner_admin' || principal.role === 'finance_admin';

export const canManageBilling = (principal: Principal): boolean =>
  principal.role === 'owner_admin' || principal.role === 'finance_admin';

/**
 * Company bank and payee details (SWIFT/BIC, account/IBAN, bank, beneficiary) print on every
 * invoice of an issuing company. Owner decision D1 (2026-11-23): only these roles change them.
 */
export const issuerPayeeEditorRoles: readonly Role[] = ['owner_admin'];
export const canEditIssuerPayeeDetails = (principal: Pick<Principal, 'role'>): boolean =>
  issuerPayeeEditorRoles.includes(principal.role);

export const canReviewProject = (principal: Principal, projectId: string): boolean =>
  principal.role === 'owner_admin' ||
  (principal.role === 'project_manager' && principal.projectIds.has(projectId));

/**
 * Operational (owner/PM) approval of time and expenses. Owner decision D6
 * (2026-11-23): Finance does not take the operational approval step; it only
 * reviews already-approved work for billing and pay. Flip by editing this list.
 */
export const operationalApproverRoles: readonly Role[] = ['owner_admin', 'project_manager'];

export const canDecideOperationalApproval = (principal: Pick<Principal, 'role'>): boolean =>
  operationalApproverRoles.includes(principal.role);

export const canManageAssignments = (principal: Principal, projectId: string): boolean =>
  principal.role === 'owner_admin' ||
  (principal.role === 'project_manager' && principal.projectIds.has(projectId));

/*
 * R5 back office (plan 10, sections 2-3). A back-office user is a finance_admin with one
 * capability row. These helpers are the only place that decides the back-office rights;
 * the removal list (void, invoiced outside, issuer, pay, profit) is short on purpose.
 */
type CapabilityPrincipal = Pick<Principal, 'role'> & Partial<Pick<Principal, 'backOffice'>>;

export const isBackOffice = (principal: CapabilityPrincipal): boolean =>
  principal.role === 'finance_admin' && Boolean(principal.backOffice);

/** Edit hours or expenses that are not approved (draft, waiting, sent back), with a reason. */
export const canEditUnapprovedRecords = (principal: CapabilityPrincipal): boolean =>
  principal.role === 'owner_admin' || isBackOffice(principal);

/** Change an approved record in place (it stays approved). Back office only with switch 1 off. */
export const canEditApprovedDirectly = (principal: CapabilityPrincipal): boolean =>
  principal.role === 'owner_admin' ||
  (isBackOffice(principal) && principal.backOffice?.approvedEditsNeedOwner === false);

/** Propose a change to an approved record (a correction the owner approves). */
export const canProposeApprovedChange = (principal: CapabilityPrincipal): boolean =>
  principal.role === 'finance_admin';

/** Mark hours "invoiced outside the system" and undo it: owner and plain finance. */
export const canMarkInvoicedOutside = (principal: CapabilityPrincipal): boolean =>
  principal.role === 'owner_admin' ||
  (principal.role === 'finance_admin' && !isBackOffice(principal));

/** Cancel (void) an issued invoice: owner and plain finance. */
export const canVoidInvoice = (principal: CapabilityPrincipal): boolean =>
  principal.role === 'owner_admin' ||
  (principal.role === 'finance_admin' && !isBackOffice(principal));

/** Issuer (company that invoices) writes: owner and plain finance; bank/payee stay owner-only. */
export const canEditIssuer = (principal: CapabilityPrincipal): boolean =>
  principal.role === 'owner_admin' ||
  (principal.role === 'finance_admin' && !isBackOffice(principal));

/** Worker pay (hourly pay, worker-side extras, settlements). Back office only with switch 2 on. */
export const canSeeWorkerPay = (principal: CapabilityPrincipal): boolean =>
  principal.role === 'owner_admin' ||
  (principal.role === 'finance_admin' &&
    (!isBackOffice(principal) || principal.backOffice?.seesWorkerPay === true));

/** Cost, profit and margin follow worker pay: whoever sees profit can work out the pay. */
export const canSeeProfit = (principal: CapabilityPrincipal): boolean => canSeeWorkerPay(principal);

/** Typed messages to workers and the "Missing" list actions. */
export const canMessageWorkers = (principal: CapabilityPrincipal): boolean =>
  principal.role === 'owner_admin' || isBackOffice(principal);

const transitions: Record<ApprovalState, readonly ApprovalState[]> = {
  draft: ['submitted'],
  submitted: ['needs_changes', 'approved', 'rejected'],
  needs_changes: ['submitted'],
  approved: ['locked'],
  locked: [],
  rejected: ['draft'],
};

export function transitionApproval(from: ApprovalState, to: ApprovalState): ApprovalState {
  if (!transitions[from].includes(to))
    throw new Error(`Invalid approval transition: ${from} -> ${to}`);
  return to;
}

export type OfflineMutation<T = unknown> = Readonly<{
  mutationId: string;
  entityType: string;
  entityId: string;
  baseVersion: number;
  createdAt: string;
  payload: T;
  attachments: readonly string[];
}>;

export type SyncResult =
  | { outcome: 'accepted'; version: number }
  | { outcome: 'conflict'; authoritativeVersion: number; fields: readonly string[] }
  | { outcome: 'rejected'; reason: string };

export * from './worker-message-text.ts';

export { expenseDecisionFacts, proportionalReceiptTax, type ExpenseDecisionFacts } from './expense-decisions.ts';
