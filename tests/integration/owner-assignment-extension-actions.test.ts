import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Principal } from '@ja/domain';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/**
 * Teams call 2026-12-04, item 24: "This person has no assignment on this project for that
 * day" happens a lot. The owner's one-step remedy ("Extend the assignment to this day and
 * save") resends the same form with ensureAssignment=1. This drives the real Hours and
 * Expenses actions on a real database: the first post explains the problem with the
 * person/project/day the screen shows, the resend saves and extends the assignment, and
 * other roles still cannot use it.
 */
const openPortalRepository = vi.fn();
vi.mock('$lib/server/portal-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/server/portal-repository')>()),
  openPortalRepository,
}));

const { expenseActions } = await import('../../apps/portal/src/lib/server/actions/expense-actions');
const { timeActions } = await import('../../apps/portal/src/lib/server/actions/time-actions');

const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  openPortalRepository.mockReset();
  for (const value of fixtures.splice(0)) closeB5LifecycleSecurityFixture(value);
});

const PERSON = 'b5-outsider'; // a worker with no assignment on the fixture project
const WEEK = '2026-08-17';
const DAY = '2026-08-18';

function fixture() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'item24-owner');
  const manager: Principal = {
    ...stepUpB5Principal(base.sqlite, base.manager, 'item24-manager'),
    projectIds: new Set([base.project.id]),
  };
  const finance = stepUpB5Principal(base.sqlite, base.finance, 'item24-finance');
  const signIn = (principal: Principal) =>
    openPortalRepository.mockReturnValue({
      sqlite: {
        prepare: base.sqlite.prepare.bind(base.sqlite),
        exec: base.sqlite.exec.bind(base.sqlite),
        close: vi.fn(),
      },
      principal,
      repository: base.repository,
      v3: base.v3,
    });
  const assignments = () =>
    base.sqlite
      .prepare(
        "SELECT starts_on,ends_on FROM project_member WHERE project_id=? AND user_id=? AND status='active'",
      )
      .all(base.project.id, PERSON);
  return { ...base, owner, manager, finance, signIn, assignments };
}

function post(action: string, section: string, fields: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return {
    request: new Request(`http://localhost/app/${section}?/${action}`, {
      method: 'POST',
      body: form,
    }),
    params: { section },
    locals: {},
  } as never;
}

const expenseForm = (projectId: string, ensureAssignment: string) => ({
  requestId: '33333333-3333-4333-8333-333333333333',
  workerId: PERSON,
  timeEntryId: '',
  ensureAssignment,
  projectId,
  spentOn: DAY,
  amount: '42.50',
  currency: 'EUR',
  category: 'fuel',
  vendor: 'Fuel station',
  description: 'Owner recorded fuel',
  paymentMethod: '',
  whoPaid: 'worker',
});

const weekForm = (projectId: string, ensureAssignment: string) => ({
  weekStart: WEEK,
  workerId: PERSON,
  intent: 'save',
  cells: JSON.stringify([{ projectId, category: 'regular', workDate: DAY, hours: '8' }]),
  expected: '[]',
  ensureAssignment,
});

const expectExtensionProblem = (response: unknown, projectId: string) =>
  expect(response).toMatchObject({
    status: 409,
    data: {
      code: 'OWNER_ASSIGNMENT_EXTENSION_AVAILABLE',
      ownerAssignment: {
        projectId,
        workerId: PERSON,
        date: DAY,
        projectOpen: true,
        personName: expect.any(String),
        projectLabel: expect.stringContaining(' · '),
      },
    },
  });

describe('item 24: owner "Extend the assignment to this day and save"', () => {
  it('Expenses: explains the problem, then the one-step resend saves and extends', async () => {
    const value = fixture();
    value.signIn(value.owner);
    const first = await expenseActions.createExpense(
      post('createExpense', 'expenses', expenseForm(value.project.id, '')),
    );
    expectExtensionProblem(first, value.project.id);
    expect(
      value.sqlite.prepare('SELECT COUNT(*) count FROM expense WHERE worker_id=?').get(PERSON),
    ).toEqual({ count: 0 });
    expect(value.assignments()).toEqual([]);

    const second = await expenseActions.createExpense(
      post('createExpense', 'expenses', expenseForm(value.project.id, '1')),
    );
    expect(JSON.stringify(second)).not.toContain('OWNER_ASSIGNMENT_EXTENSION_AVAILABLE');
    expect(
      value.sqlite
        .prepare('SELECT amount_minor,spent_on FROM expense WHERE worker_id=?')
        .all(PERSON),
    ).toEqual([{ amount_minor: 4250, spent_on: DAY }]);
    expect(value.assignments()).toEqual([{ starts_on: DAY, ends_on: DAY }]);
  });

  it('Hours: explains the problem on the week sheet, then the resend saves and extends', async () => {
    const value = fixture();
    value.signIn(value.owner);
    const first = await timeActions.saveTimeWeek(
      post('saveTimeWeek', 'time', weekForm(value.project.id, '')),
    );
    expectExtensionProblem(first, value.project.id);
    expect(value.assignments()).toEqual([]);

    const second = await timeActions.saveTimeWeek(
      post('saveTimeWeek', 'time', weekForm(value.project.id, '1')),
    );
    expect(JSON.stringify(second)).not.toContain('OWNER_ASSIGNMENT_EXTENSION_AVAILABLE');
    expect(
      value.sqlite
        .prepare('SELECT minutes,work_date FROM time_entry WHERE worker_id=?')
        .all(PERSON),
    ).toEqual([{ minutes: 480, work_date: DAY }]);
    expect(value.assignments()).toEqual([{ starts_on: DAY, ends_on: DAY }]);
  });

  it('permissions are unchanged: a PM or Finance posting ensureAssignment=1 gets no extension', async () => {
    const value = fixture();
    for (const principal of [value.manager, value.finance]) {
      value.signIn(principal);
      const expense = await expenseActions.createExpense(
        post('createExpense', 'expenses', expenseForm(value.project.id, '1')),
      );
      expect(JSON.stringify(expense)).not.toContain('OWNER_ASSIGNMENT_EXTENSION_AVAILABLE');
      expect(expense).toMatchObject({ status: expect.any(Number) });
      const week = await timeActions.saveTimeWeek(
        post('saveTimeWeek', 'time', weekForm(value.project.id, '1')),
      );
      expect(JSON.stringify(week)).not.toContain('OWNER_ASSIGNMENT_EXTENSION_AVAILABLE');
      expect(week).toMatchObject({ status: expect.any(Number) });
    }
    expect(value.assignments()).toEqual([]);
    expect(
      value.sqlite.prepare('SELECT COUNT(*) count FROM expense WHERE worker_id=?').get(PERSON),
    ).toEqual({ count: 0 });
    expect(
      value.sqlite.prepare('SELECT COUNT(*) count FROM time_entry WHERE worker_id=?').get(PERSON),
    ).toEqual({ count: 0 });
  });
});
