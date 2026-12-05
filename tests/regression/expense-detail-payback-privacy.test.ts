import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Review finding 2026-12-04: the expense detail page loaded the worker's reimbursement state
 * and date with its own query and returned them to every role. They are worker-private
 * (apps/portal/AGENTS.md): only Owner/Finance/Auditor and the expense's own worker see them.
 */
const { openPortalRepository } = vi.hoisted(() => ({ openPortalRepository: vi.fn() }));
vi.mock('$lib/server/portal-repository', () => ({ openPortalRepository }));
vi.mock('$lib/server/actions/operations-actions', () => ({ reportActions: {} }));
vi.mock('$lib/server/actions/expense-actions', () => ({ expenseActions: {} }));
vi.mock('$lib/server/expense-time-options', () => ({ expenseTimeOptions: () => [] }));
const { load } = await import('../../apps/portal/src/routes/app/expenses/[id]/+page.server');

let sqlite: DatabaseSync;

function openDatabase() {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE deployment_identity(singleton INTEGER, tenant_id TEXT);
    INSERT INTO deployment_identity VALUES(1,'tenant');
    CREATE TABLE record_correction_link(record_type TEXT,original_id TEXT,correction_id TEXT,
      tenant_id TEXT,actor_user_id TEXT,created_at TEXT);
    CREATE TABLE expense(id TEXT,project_id TEXT,worker_id TEXT,approval_state TEXT,invoice_id TEXT,
      billing_state TEXT,billing_lock_id TEXT,reimbursement_state TEXT,reimbursed_at TEXT);
    INSERT INTO expense VALUES('exp','project','worker','approved',NULL,'unlocked',NULL,
      'reimbursed','2026-12-01T10:00:00Z');
    CREATE TABLE crew_shared_expense_allocation_group(expense_id TEXT,completed INTEGER);
    CREATE TABLE operational_time_expense_request(expense_id TEXT,time_entry_id TEXT);
    CREATE TABLE crew_expense_recorder(expense_id TEXT,recorded_by_user_id TEXT);
    CREATE TABLE project_member(project_id TEXT,user_id TEXT,status TEXT,can_review INTEGER,
      starts_on TEXT,ends_on TEXT);
    CREATE TABLE audit_event(actor_id TEXT,entity_type TEXT,entity_id TEXT,action TEXT);
  `);
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  if (sqlite?.isOpen) sqlite.close();
});

async function detail(role: string, userId: string) {
  // The page closes its database when it returns: one fresh database per load.
  openDatabase();
  openPortalRepository.mockReturnValue({
    principal: { userId, role, projectIds: new Set(['project']) },
    repository: {
      pendingBackOfficeChanges: vi.fn(() => 0),
      expenseDetail: vi.fn(() => ({
        id: 'exp',
        project_id: 'project',
        worker_id: 'worker',
        approval_state: 'approved',
        spent_on: '2026-11-30',
      })),
      canOpenProject: () => true,
    },
    sqlite,
  });
  return (await load({
    locals: { user: { id: userId, role, status: 'active' } },
    params: { id: 'exp' },
    url: new URL('https://example.test/j-aautomation/app/expenses/exp'),
    cookies: { get: () => undefined },
  } as never)) as Record<string, unknown>;
}

describe('expense detail payback privacy', () => {
  it('hides the reimbursement state and date from a PM and from a crew chief', async () => {
    for (const [role, userId] of [
      ['project_manager', 'pm'],
      ['worker', 'crew-chief'],
    ]) {
      const page = await detail(role!, userId!);
      expect(page.reimbursementState, role).toBeNull();
      expect(page.reimbursedAt, role).toBeNull();
    }
  });

  it('keeps them for the expense owner, Owner, Finance and the auditor', async () => {
    for (const [role, userId] of [
      ['worker', 'worker'],
      ['owner_admin', 'owner'],
      ['finance_admin', 'finance'],
      ['auditor_read_only', 'auditor'],
    ]) {
      const page = await detail(role!, userId!);
      expect(page.reimbursementState, role).toBe('reimbursed');
      expect(page.reimbursedAt, role).toBe('2026-12-01T10:00:00Z');
    }
  });
});
