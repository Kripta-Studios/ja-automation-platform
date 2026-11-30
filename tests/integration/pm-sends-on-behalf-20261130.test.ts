import { afterEach, describe, expect, it } from 'vitest';
import { AccessDeniedError } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  liveB5Principal,
  seedB5User,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/**
 * Owner decision 2026-11-30: a project manager sends the hours and expenses he records
 * for someone on his own project (before, they stayed drafts for the worker or owner).
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) closeB5LifecycleSecurityFixture(fixture);
});
const monday = '2026-11-23';

function setup() {
  const fixture = createB5LifecycleSecurityFixture();
  fixtures.push(fixture);
  return fixture;
}
const state = (f: B5LifecycleSecurityFixture, table: string, id: string) =>
  (f.sqlite.prepare(`SELECT approval_state s FROM ${table} WHERE id=?`).get(id) as { s: string }).s;

describe('project manager sends on behalf (2026-11-30)', () => {
  it('sends the week of hours he logged for a worker on his project', () => {
    const f = setup();
    const entry = f.repository.createTimeEntry(
      f.manager,
      {
        projectId: f.project.id,
        workDate: monday,
        category: 'regular',
        minutes: 480,
        summary: 'Panel wiring',
      },
      f.worker.userId,
    );
    const result = f.repository.submitTimeWeek(f.manager, f.worker.userId, monday, [entry]);
    expect(result.timeSubmitted).toBe(1);
    expect(state(f, 'time_entry', entry.id)).toBe('submitted');
  });

  it('sends an expense he recorded for a worker on his project', () => {
    const f = setup();
    const expense = f.repository.createExpense(
      f.manager,
      {
        projectId: f.project.id,
        spentOn: monday,
        vendor: 'Hotel Essential',
        category: 'hotel',
        description: 'Project lodging',
        currency: 'EUR',
        amountMinor: 10_000n,
        whoPaid: 'worker',
        clientTreatment: 'reimbursable',
        receiptRequired: false,
      },
      f.worker.userId,
    );
    f.repository.submitExpense(f.manager, expense.id, expense.version);
    expect(state(f, 'expense', expense.id)).toBe('submitted');
  });

  it('cannot send for someone outside his projects, and a worker still cannot send for others', () => {
    const f = setup();
    // A worker's own draft on a project the PM does not manage.
    seedB5User(f.sqlite, 'pm-other-pm', 'project_manager');
    const draft = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: monday,
      category: 'regular',
      minutes: 60,
      summary: 'Own',
    });
    const otherPm = liveB5Principal(f.sqlite, f.repository.principalFor('pm-other-pm'));
    expect(() => f.repository.submitTimeWeek(otherPm, f.worker.userId, monday, [draft])).toThrow();
    expect(state(f, 'time_entry', draft.id)).toBe('draft');
    expect(() => f.repository.submitTimeWeek(f.outsider, f.worker.userId, monday, [draft])).toThrow(
      AccessDeniedError,
    );
  });

  it("never sends the person's own drafts (they may still be editing them)", () => {
    const f = setup();
    const own = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: monday,
      category: 'regular',
      minutes: 120,
      summary: 'Still writing this',
    });
    const mine = f.repository.createTimeEntry(
      f.manager,
      {
        projectId: f.project.id,
        workDate: monday,
        category: 'travel',
        minutes: 60,
        summary: 'Drive',
      },
      f.worker.userId,
    );
    // The PM's view shows both drafts; only the one he recorded is sent.
    const result = f.repository.submitTimeWeek(f.manager, f.worker.userId, monday, [own, mine]);
    expect(result.timeSubmitted).toBe(1);
    expect(state(f, 'time_entry', mine.id)).toBe('submitted');
    expect(state(f, 'time_entry', own.id)).toBe('draft');
    expect(() => f.repository.submitTime(f.manager, own.id, own.version)).toThrow(
      AccessDeniedError,
    );
    // Office review 2026-11-30: nor change or delete it.
    expect(() =>
      f.repository.updateTimeEntry(f.manager, { id: own.id, version: own.version, minutes: 30 }),
    ).toThrow('Only the person can change their own draft');
    expect(() => f.repository.deleteTime(f.manager, own.id, own.version)).toThrow(AccessDeniedError);
    expect(state(f, 'time_entry', own.id)).toBe('draft');
    const ownExpense = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn: monday,
      vendor: 'Own lunch',
      category: 'meals',
      description: 'Lunch',
      currency: 'EUR',
      amountMinor: 1_500n,
      whoPaid: 'worker',
      clientTreatment: 'reimbursable',
      receiptRequired: false,
    });
    expect(() => f.repository.submitExpense(f.manager, ownExpense.id, ownExpense.version)).toThrow(
      AccessDeniedError,
    );
    expect(state(f, 'expense', ownExpense.id)).toBe('draft');
  });
});
