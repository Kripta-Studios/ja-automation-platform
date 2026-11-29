import { DatabaseSync } from 'node:sqlite';
import { ownPayView } from '../../apps/portal/src/lib/server/worker-pay-visibility';
import { PortalRepository } from '../../packages/database/src/repository';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { openPortalRepository } = vi.hoisted(() => ({ openPortalRepository: vi.fn() }));
vi.mock('$lib/server/portal-repository', () => ({ openPortalRepository }));
vi.mock('@ja/database', () => ({
  MailIdentityRepository: class {},
  // My Pay opens on the next pay period when a pay interval is set (2026-11-25): none here.
  nextOwnPayPeriod: () => ({
    interval: null,
    anchorDate: null,
    source: 'none',
    period: null,
    lastPaidEnd: null,
  }),
  describePayInterval: () => ({
    interval: 'weekly',
    source: 'default',
    projectMemberId: null,
    projectNumber: null,
    projectName: null,
  }),
  CrewLeaderRepository: class {
    projects() {
      return [];
    }
  },
}));
vi.mock('$lib/server/mail-directory', () => ({ listMailboxAccounts: vi.fn() }));
const { sectionLoad } = await import('../../apps/portal/src/routes/app/[section]/section-load.ts');
let sqlite: DatabaseSync;
let repository: ReturnType<typeof setupRepository>;
const historicalPay = {
  currency: 'USD',
  approvedMinutes: 60,
  pendingMinutes: 15,
  estimatedApprovedMinor: '9007199254740993',
  estimatedPendingMinor: '25',
  currencyBreakdown: [
    {
      currency: 'USD',
      estimatedApprovedMinor: '9007199254740993',
      estimatedPendingMinor: '25',
      approvedReimbursementMinor: '100',
      pendingReimbursementMinor: '125',
    },
  ],
  projectIds: ['expired-project'],
  projectProgress: [
    {
      projectId: 'expired-project',
      projectName: 'Private expired project',
      budgetMinor: '999999',
      plannedMinutes: 600,
    },
  ],
};
type LoadedSection = {
  projects: Array<{ id: string }>;
  timeAssignments: Array<{
    project_id: string;
    worker_id: string;
    starts_on: string;
    ends_on: string;
  }>;
  weekEntries: unknown[];
  pay: typeof historicalPay;
  payExpenses: ReturnType<ReturnType<typeof setupRepository>['listWorkerStatementExpenses']>;
};
function setupRepository() {
  return {
    // T41: the expired project of a historical pay row does not open any more.
    canOpenProject: vi.fn(() => false),
    searchSuggestions: vi.fn(() => []),
    search: vi.fn(() => []),
    listAssignedProjects: vi.fn(() => [{ id: 'current-project' }]),
    listOwnTimeWeek: vi.fn(() => ({ weekStart: '2026-09-28', weekEnd: '2026-10-04', rows: [] })),
    listTimeForScope: vi.fn(() => []),
    listExpensesForScope: vi.fn(() => []),
    listWorkerStatementTime: vi.fn(() => []),
    listWorkerStatementExpenses: vi.fn(() => [
      {
        id: 'historic-expense',
        projectNumber: 'Historical own project',
        spentOn: '2026-09-20',
        vendor: 'Own receipt',
        description: 'Own historical reimbursement',
        category: 'meals',
        reimbursementAmountMinor: '9007199254740993',
        currency: 'USD',
        approvalState: 'approved',
        reimbursementState: 'paid',
        expectedReimbursementOn: '2026-09-25',
        reimbursedAt: '2026-09-25T12:00:00Z',
      },
    ]),
    expenseDetail: vi.fn(() => {
      throw new Error('Current operational access denied');
    }),
  };
}
function event(section: string) {
  return {
    locals: {
      user: { id: 'worker', role: 'worker', status: 'active' },
      session: { id: 'worker-session' },
    },
    params: { section },
    url: new URL(
      `http://localhost/j-aautomation/app/${section}?week=2026-09-28&start=2026-09-01&end=2026-09-30`,
    ),
  } as never;
}
beforeEach(() => {
  vi.clearAllMocks();
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE user(id TEXT,role TEXT,status TEXT);
    INSERT INTO user VALUES('worker','worker','active');
    CREATE TABLE session(id TEXT,token TEXT,user_id TEXT,expires_at TEXT);
    INSERT INTO session VALUES('worker-session','token','worker','2027-01-01T00:00:00Z');
    CREATE TABLE supplier_user_profile(user_id TEXT,profile TEXT,supplier_id TEXT);
    CREATE TABLE supplier(id TEXT,status TEXT);
    CREATE TABLE supplier_project_grant(supplier_id TEXT,coordinator_id TEXT,project_id TEXT,status TEXT,starts_on TEXT,ends_on TEXT);
    CREATE TABLE daily_report(id TEXT,project_id TEXT,worker_id TEXT,work_date TEXT,summary TEXT);
    CREATE TABLE technical_report(id TEXT,project_id TEXT,author_id TEXT,report_date TEXT,system_name TEXT,change_summary TEXT);
    CREATE TABLE expense(id TEXT,project_id TEXT,worker_id TEXT,spent_on TEXT,vendor TEXT,description TEXT,category TEXT,receipt_document_id TEXT);
    CREATE TABLE document(id TEXT,project_id TEXT,owner_id TEXT,safe_filename TEXT,original_filename TEXT,media_type TEXT,created_at TEXT,artifact_type TEXT,state TEXT,archived_at TEXT,artifact_metadata_json TEXT);
    CREATE TABLE project(id TEXT,status TEXT);
    CREATE TABLE project_member(project_id TEXT,user_id TEXT,status TEXT,starts_on TEXT,ends_on TEXT);
    CREATE TABLE schedule(project_id TEXT,effective_from TEXT,effective_to TEXT,monday_minutes INTEGER,tuesday_minutes INTEGER,wednesday_minutes INTEGER,thursday_minutes INTEGER,friday_minutes INTEGER,saturday_minutes INTEGER,sunday_minutes INTEGER);
    INSERT INTO project VALUES('current-project','active'),('expired-project','active');
    INSERT INTO project_member VALUES('current-project','worker','active','2026-09-30','2026-10-03'),('expired-project','worker','active','2026-09-01','2026-09-30');
    INSERT INTO schedule VALUES('current-project','2026-09-01',NULL,480,480,480,480,480,0,0),('expired-project','2026-09-01',NULL,600,600,600,600,600,0,0);
  `);
  sqlite.exec(`
    ALTER TABLE project ADD COLUMN timezone TEXT;
    ALTER TABLE project ADD COLUMN name TEXT;
    ALTER TABLE project ADD COLUMN project_number TEXT;
    ALTER TABLE project ADD COLUMN po_number TEXT;
    -- Time reviewer outcomes (audit T07/T76): returned/rejected entries, recorders, PM names.
    ALTER TABLE project ADD COLUMN project_manager_id TEXT;
    ALTER TABLE user ADD COLUMN name TEXT;
    ALTER TABLE user ADD COLUMN email TEXT;
    CREATE TABLE time_entry(id TEXT,project_id TEXT,worker_id TEXT,work_date TEXT,category TEXT,minutes INTEGER,approval_state TEXT,submitted_at TEXT);
    CREATE TABLE approval_event(id TEXT,entity_type TEXT,entity_id TEXT,from_state TEXT,to_state TEXT,actor_id TEXT,reason TEXT,occurred_at TEXT);
    CREATE TABLE record_correction_link(record_type TEXT,original_id TEXT,correction_id TEXT);
    CREATE TABLE crew_time_entry_recorder(time_entry_id TEXT,recorded_by_user_id TEXT);
    CREATE TABLE supplier_time_entry_recorder(time_entry_id TEXT,recorded_by_user_id TEXT);
    UPDATE project SET timezone='UTC',name=id,project_number=id;
    INSERT INTO expense VALUES('expired-expense','expired-project','worker','2026-09-30','','Expired expense summary','meals',NULL);
    INSERT INTO daily_report VALUES('expired-report','expired-project','worker','2026-09-30','Expired report summary');
    ALTER TABLE expense ADD COLUMN approval_state TEXT DEFAULT 'draft';
  `);
  repository = setupRepository();
  openPortalRepository.mockReturnValue({
    sqlite,
    principal: { userId: 'worker', role: 'worker', projectIds: new Set(['current-project']) },
    repository,
    v3: { workerPay: vi.fn(() => historicalPay), listCompensationSettlements: vi.fn(() => []) },
  });
});
afterEach(() => {
  if (sqlite.isOpen) sqlite.close();
  vi.useRealTimers();
});

describe('operational section loader safe Worker DTOs', () => {
  it('only sends dated assignments for the visible project, without projecting scheduled hours or pay', async () => {
    const data = (await sectionLoad(event('time'))) as unknown as LoadedSection;
    expect(data.timeAssignments).toEqual([
      {
        project_id: 'current-project',
        worker_id: 'worker',
        starts_on: '2026-09-30',
        ends_on: '2026-10-03',
      },
    ]);
    expect(data.weekEntries).toEqual([]);
    expect(JSON.stringify(data)).not.toContain('expired-project');
    expect(JSON.stringify(data)).not.toContain('Private expired project');
    expect(data).not.toHaveProperty('timesheet');
    expect(data).not.toHaveProperty('weeklyPay');
  });

  it.each([
    ['overlapping', '2026-10-04'],
    ['hidden-only', '2026-10-01'],
  ])(
    'excludes an %s future hidden project from dated Time assignments',
    async (_scenario, currentEndsOn) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-09-30T12:00:00Z'));
      sqlite.exec(`
        UPDATE project_member SET status='inactive' WHERE project_id='expired-project';
        UPDATE project_member SET starts_on='2026-09-28',ends_on='${currentEndsOn}' WHERE project_id='current-project';
        INSERT INTO project VALUES('future-hidden-project','active','UTC','Private future project','Future project number',NULL,NULL);
        INSERT INTO project_member VALUES('future-hidden-project','worker','active','2026-10-02','2026-10-04');
        INSERT INTO schedule VALUES('future-hidden-project','2026-09-01',NULL,600,600,600,600,600,0,0);
      `);
      const data = (await sectionLoad(event('time'))) as unknown as LoadedSection;
      expect(data.timeAssignments).toEqual([
        {
          project_id: 'current-project',
          worker_id: 'worker',
          starts_on: '2026-09-28',
          ends_on: currentEndsOn,
        },
      ]);
      expect(data.weekEntries).toEqual([]);
      expect(data.projects).toEqual([{ id: 'current-project' }]);
      expect(repository.listTimeForScope).toHaveBeenCalled();
      for (const hidden of [
        'future-hidden-project',
        'Private future project',
        'Future project number',
      ])
        expect(JSON.stringify(data)).not.toContain(hidden);
    },
  );

  it.each([
    ['another worker', 'another-worker', 'active', 'active'],
    ['inactive membership', 'worker', 'inactive', 'active'],
    ['archived project', 'worker', 'active', 'archived'],
  ])(
    'excludes an unrelated %s from dated Time assignments',
    async (_scenario, workerId, memberStatus, projectStatus) => {
      sqlite.exec(`
      UPDATE project_member SET status='inactive' WHERE project_id='expired-project';
      UPDATE project_member SET starts_on='2026-09-28',ends_on='2026-10-04' WHERE project_id='current-project';
      INSERT INTO project VALUES('unrelated-project','${projectStatus}','UTC','Private unrelated project','Unrelated number',NULL,NULL);
      INSERT INTO project_member VALUES('unrelated-project','${workerId}','${memberStatus}','2026-10-02','2026-10-04');
    `);
      const data = (await sectionLoad(event('time'))) as unknown as LoadedSection;
      expect(data.timeAssignments).toEqual([
        {
          project_id: 'current-project',
          worker_id: 'worker',
          starts_on: '2026-09-28',
          ends_on: '2026-10-04',
        },
      ]);
      expect(data.weekEntries).toEqual([]);
      expect(JSON.stringify(data)).not.toContain('unrelated-project');
    },
  );

  it.each(['external_technician', 'supplier_coordinator'])(
    'preserves the existing dated operational scope for a %s profile',
    async (profile) => {
      sqlite.exec(`
        INSERT INTO supplier_user_profile VALUES('worker','${profile}','supplier');
        INSERT INTO supplier VALUES('supplier','active');
        INSERT INTO supplier_project_grant VALUES('supplier','worker','current-project','active','2026-09-30','2026-10-03');
        INSERT INTO project VALUES('future-hidden-project','active','UTC','Private future project','Future project number',NULL,NULL);
        INSERT INTO project_member VALUES('future-hidden-project','worker','active','2026-10-02','2026-10-04');
      `);
      const data = (await sectionLoad(event('time'))) as unknown as LoadedSection;
      expect(data.timeAssignments).toEqual([
        {
          project_id: 'current-project',
          worker_id: 'worker',
          starts_on: '2026-09-30',
          ends_on: '2026-10-03',
        },
      ]);
      expect(data.weekEntries).toEqual([]);
      expect(data.projects).toEqual([{ id: 'current-project' }]);
      expect(data).not.toHaveProperty('weeklyPay');
      expect(JSON.stringify(data)).not.toContain('estimatedApprovedMinor');
      expect(JSON.stringify(data)).not.toContain('future-hidden-project');
      expect(JSON.stringify(data)).not.toContain('expired-project');
    },
  );

  it('returns no entries or assignments for authoritative empty current scope', async () => {
    repository.listAssignedProjects.mockReturnValue([]);
    const data = (await sectionLoad(event('time'))) as unknown as LoadedSection;
    expect(data.projects).toEqual([]);
    expect(data.timeAssignments).toEqual([]);
    expect(data.weekEntries).toEqual([]);
    expect(JSON.stringify(data)).not.toContain('expired-project');
    expect(data).not.toHaveProperty('weeklyPay');
  });

  it('does not serialize statement/pay payloads on the Expenses route', async () => {
    const data = (await sectionLoad(event('expenses'))) as unknown as LoadedSection;
    expect(data).not.toHaveProperty('pay');
    expect(data).not.toHaveProperty('weeklyPay');
    expect(data).not.toHaveProperty('payExpenses');
    expect(JSON.stringify(data)).not.toContain('historic-expense');
    expect(repository.listWorkerStatementExpenses).not.toHaveBeenCalled();
  });

  it('preserves own historical My Pay reimbursement fields without requiring current expense detail access', async () => {
    const data = (await sectionLoad(event('pay'))) as unknown as LoadedSection;
    // Owner request 2026-11-29: the person's own pay screen carries no
    // compensation money (amount ÷ hours would reveal the rate). Hours and
    // reimbursements stay; no compensation estimate (or budget) is sent at all.
    expect(data.pay).toEqual(ownPayView(historicalPay));
    expect(data.pay).not.toHaveProperty('estimatedApprovedMinor');
    expect(JSON.stringify(data.pay)).not.toContain('budgetMinor');
    expect(JSON.stringify(data.pay)).not.toContain('9007199254740993');
    expect(data.pay.approvedReimbursementMinor).toBe(historicalPay.approvedReimbursementMinor);
    expect((data as unknown as { compensationHidden: boolean }).compensationHidden).toBe(true);
    // T41: the expired project is listed as text, never linked to a 403 page.
    expect((data as unknown as { payOpenableProjectIds: string[] }).payOpenableProjectIds).toEqual(
      [],
    );
    expect(data.payExpenses).toEqual(repository.listWorkerStatementExpenses.mock.results[0]?.value);
    expect(data.payExpenses[0]).toMatchObject({
      reimbursementAmountMinor: '9007199254740993',
      expectedReimbursementOn: '2026-09-25',
      reimbursedAt: '2026-09-25T12:00:00Z',
    });
    expect(repository.expenseDetail).not.toHaveBeenCalled();
  });
});

describe('actual search result serialization in Worker operational loaders', () => {
  it.each(['time', 'expenses'])(
    '%s excludes expired project/record metadata at the project-local boundary',
    async (section) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-09-30T12:00:00Z'));
      sqlite.exec("UPDATE project SET timezone='Pacific/Kiritimati' WHERE id='expired-project'");
      const principal = {
        userId: 'worker',
        role: 'worker' as const,
        sessionId: 'worker-session',
        projectIds: new Set(['current-project']),
      };
      const actual = new PortalRepository(sqlite);
      repository.searchSuggestions.mockImplementation(
        () => actual.searchSuggestions(principal) as never[],
      );
      repository.search.mockImplementation(() => actual.search(principal, 'Expired') as never[]);
      const input = event(section) as unknown as { url: URL };
      input.url.searchParams.set('q', 'Expired');
      const data = await sectionLoad(input as never);
      const serialized = JSON.stringify(data);
      for (const secret of [
        'expired-project',
        'expired-expense',
        'Expired expense summary',
        'expired-report',
        'Expired report summary',
      ])
        expect(serialized).not.toContain(secret);
    },
  );

  it.each(['time', 'expenses'])(
    '%s retains legitimate current project suggestions and own record result before expiry',
    async (section) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-09-30T02:00:00Z'));
      sqlite.exec("UPDATE project SET timezone='America/New_York' WHERE id='expired-project'");
      const principal = {
        userId: 'worker',
        role: 'worker' as const,
        sessionId: 'worker-session',
        projectIds: new Set(['current-project', 'expired-project']),
      };
      const actual = new PortalRepository(sqlite);
      repository.searchSuggestions.mockImplementation(
        () => actual.searchSuggestions(principal) as never[],
      );
      const data = await sectionLoad(event(section));
      expect(JSON.stringify(data)).toContain('expired-project');
      expect(JSON.stringify(data)).toContain('expired-expense');
    },
  );
});
