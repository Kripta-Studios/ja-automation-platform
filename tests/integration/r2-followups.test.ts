import { afterEach, describe, expect, it } from 'vitest';
import {
  OwnerExpenseBlockedError,
  OwnerExpenseControls,
  OwnerTimeBatchBlockedError,
  OwnerTimeBlockedError,
  OwnerTimeControls,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * R2 follow-ups (plan 06 §5.5, §7, §11; plan 12 catalogue 4.14):
 * - "Edit and approve" tells the worker what changed with one in-app notice (never an email);
 * - a change that puts hours or an expense on a day outside the assignment is refused with
 *   `no_assignment` (who, project, day) and saved with `ensureAssignment`, which extends the
 *   assignment in the same transaction; bulk "Edit hours" does the same per row;
 * - hours sent together with an expense (`linked_request`) or whose expense was refunded
 *   (`reimbursed`) cannot be deleted, reopened or moved, and say where to fix it.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'r2-followups');
  const ensureAssignment = (
    principal: typeof owner,
    input: { projectId: string; workerId: string; date: string; reason: string },
  ) => base.repository.ownerEnsureCoveringAssignment(principal, input);
  const time = new OwnerTimeControls(base.sqlite, { ensureAssignment });
  const expenses = new OwnerExpenseControls(base.sqlite, {
    classify: (principal, input) => base.repository.classifyExpenseCommercially(principal, input),
    approve: (principal, id) =>
      base.repository.operationalApproveExpense(principal, id, 'approved'),
    ensureAssignment,
  });
  const timeRow = (id: string) =>
    base.sqlite.prepare('SELECT * FROM time_entry WHERE id=?').get(id) as
      | Record<string, string | number | null>
      | undefined;
  const expenseRow = (id: string) =>
    base.sqlite.prepare('SELECT * FROM expense WHERE id=?').get(id) as
      | Record<string, string | number | null>
      | undefined;
  const submittedTime = (date: string, minutes = 480) => {
    const row = base.repository.createTimeEntry(base.worker, {
      projectId: base.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: `Work ${date}`,
    });
    base.repository.submitTime(base.worker, row.id, row.version);
    return row.id;
  };
  const approvedTime = (date: string, minutes = 480) => {
    const id = submittedTime(date, minutes);
    base.repository.operationalApproveTime(base.manager, id, 'approved');
    return id;
  };
  const submittedExpense = (date = '2026-08-20') => {
    const id = base.repository.createExpense(base.worker, {
      projectId: base.project.id,
      spentOn: date,
      vendor: 'Restaurant',
      category: 'meals',
      description: 'Dinner',
      currency: 'EUR',
      amountMinor: 2_500n,
      whoPaid: 'worker',
      receiptRequired: false,
    } as never).id;
    base.repository.submitExpense(base.worker, id, Number(expenseRow(id)!.version));
    return id;
  };
  /** The worker's assignment ends on `date` (days after it are outside the assignment). */
  const endAssignment = (date: string) =>
    base.sqlite
      .prepare("UPDATE project_member SET ends_on=? WHERE project_id=? AND user_id='b5-worker'")
      .run(date, base.project.id);
  const covers = (date: string) =>
    Boolean(
      base.sqlite
        .prepare(
          `SELECT 1 FROM project_member WHERE project_id=? AND user_id='b5-worker' AND status='active'
             AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?)`,
        )
        .get(base.project.id, date, date),
    );
  const timeEdit = (id: string, change: Record<string, unknown>) => {
    const row = timeRow(id)!;
    return {
      timeEntryId: id,
      version: Number(row.version),
      reason: 'Owner correction',
      workDate: String(row.work_date),
      category: String(row.category),
      minutes: Number(row.minutes),
      startTime: null,
      endTime: null,
      breakMinutes: null,
      summary: String(row.activity_summary ?? ''),
      ...change,
    };
  };
  const emails = () =>
    Number(
      (
        base.sqlite
          .prepare(
            "SELECT COUNT(*) count FROM outbox_event WHERE topic LIKE 'notification.email%'",
          )
          .get() as { count: number }
      ).count,
    );
  return {
    ...base,
    owner,
    time,
    expenses,
    timeRow,
    expenseRow,
    submittedTime,
    approvedTime,
    submittedExpense,
    endAssignment,
    covers,
    timeEdit,
    emails,
  };
}

describe('R2 follow-ups', () => {
  it('"Edit and approve" tells the worker what changed, in the app only', () => {
    const f = setup();
    const id = f.submittedTime('2026-08-18', 480);
    const emailsBefore = f.emails();
    const result = f.time.editAndApprove(
      f.owner,
      f.timeEdit(id, { minutes: 540, category: 'overtime', reason: 'One more hour, overtime' }),
      (entryId) => f.repository.operationalApproveTime(f.owner, entryId, 'approved'),
    );
    expect(result.approved).toBe(true);
    expect(f.timeRow(id)).toMatchObject({ approval_state: 'approved', minutes: 540 });
    const notices = f.sqlite
      .prepare("SELECT kind,subject_id FROM notification WHERE user_id='b5-worker'")
      .all() as Array<{ kind: string; subject_id: string }>;
    expect(notices).toEqual([
      { kind: 'owner_edited_time', subject_id: `time:${id}:v${result.version}` },
    ]);
    expect(f.emails()).toBe(emailsBefore);
    const inbox = f.repository.listNotifications(f.worker) as Array<Record<string, unknown>>;
    const notice = inbox.find((row) => row.kind === 'owner_edited_time')!;
    expect(notice).toBeDefined();
    expect(notice.source_unavailable).toBe(false);
    expect(notice.target).toBe(`/app/time/${id}`);
    expect(notice.owner_changes).toEqual([
      { field: 'category', before: 'regular', after: 'overtime' },
      { field: 'minutes', before: 480, after: 540 },
    ]);
    expect(notice.owner_note).toBe('One more hour, overtime');
  });

  it('does not notify when "Edit and approve" changed nothing', () => {
    const f = setup();
    const id = f.submittedTime('2026-08-18', 480);
    f.time.editAndApprove(f.owner, f.timeEdit(id, {}), (entryId) =>
      f.repository.operationalApproveTime(f.owner, entryId, 'approved'),
    );
    expect(
      f.sqlite.prepare("SELECT COUNT(*) count FROM notification WHERE user_id='b5-worker'").get(),
    ).toEqual({ count: 0 });
  });

  it('tells the worker what changed on an expense, without billing fields', () => {
    const f = setup();
    const id = f.submittedExpense();
    const result = f.expenses.editAndApprove(f.owner, {
      expenseId: id,
      version: Number(f.expenseRow(id)!.version),
      reason: 'Receipt shows 30 EUR',
      spentOn: '2026-08-20',
      category: 'meals',
      vendor: 'Restaurant',
      description: 'Dinner',
      amountMinor: 3_000,
    });
    expect(result.approved).toBe(true);
    const inbox = f.repository.listNotifications(f.worker) as Array<Record<string, unknown>>;
    const notice = inbox.find((row) => row.kind === 'owner_edited_expense')!;
    expect(notice.owner_changes).toEqual([{ field: 'amount', before: 2500, after: 3000 }]);
    expect(notice.owner_changes_currency).toBe('EUR');
    expect(JSON.stringify(notice)).not.toMatch(/client_treatment|billing|assignment_extra/u);
  });

  it('refuses an edit onto a day outside the assignment, then extends it and saves', () => {
    const f = setup();
    const id = f.approvedTime('2026-08-18');
    f.endAssignment('2026-08-31');
    let caught: unknown;
    try {
      f.time.editApprovedTime(f.owner, f.timeEdit(id, { workDate: '2026-09-02' }));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(OwnerTimeBlockedError);
    const blocked = (caught as OwnerTimeBlockedError).block;
    expect(blocked.code).toBe('no_assignment');
    expect(blocked.fix).toEqual({ action: 'extend_assignment', href: null });
    expect(blocked.assignment).toMatchObject({ date: '2026-09-02', workerId: 'b5-worker' });
    expect(f.timeRow(id)!.work_date).toBe('2026-08-18');
    expect(f.covers('2026-09-02')).toBe(false);

    f.time.editApprovedTime(
      f.owner,
      f.timeEdit(id, { workDate: '2026-09-02', ensureAssignment: true }),
    );
    expect(f.timeRow(id)).toMatchObject({ work_date: '2026-09-02', approval_state: 'approved' });
    expect(f.covers('2026-09-02')).toBe(true);
  });

  it('extends the assignment for an expense moved outside it', () => {
    const f = setup();
    const id = f.submittedExpense('2026-08-20');
    f.endAssignment('2026-08-31');
    const values = {
      expenseId: id,
      version: Number(f.expenseRow(id)!.version),
      reason: 'Wrong day',
      spentOn: '2026-09-03',
      category: 'meals',
      vendor: 'Restaurant',
      description: 'Dinner',
    };
    expect(() => f.expenses.editExpense(f.owner, values)).toThrow(OwnerExpenseBlockedError);
    try {
      f.expenses.editExpense(f.owner, values);
    } catch (error) {
      expect((error as OwnerExpenseBlockedError).block.code).toBe('no_assignment');
    }
    f.expenses.editExpense(f.owner, { ...values, ensureAssignment: true });
    expect(f.expenseRow(id)!.spent_on).toBe('2026-09-03');
    expect(f.covers('2026-09-03')).toBe(true);
  });

  it('bulk "Edit hours" lists rows outside the assignment and continues with the extension', () => {
    const f = setup();
    const inside = f.approvedTime('2026-08-18');
    const outside = f.approvedTime('2026-09-04');
    f.endAssignment('2026-08-31');
    const items = () =>
      [inside, outside].map((id) => ({ id, version: Number(f.timeRow(id)!.version) }));
    let caught: unknown;
    try {
      f.time.applyBatch(f.owner, {
        operation: 'edit',
        reason: 'All travel',
        change: { category: 'travel' },
        items: items(),
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(OwnerTimeBatchBlockedError);
    expect((caught as OwnerTimeBatchBlockedError).blocked.map((row) => [row.id, row.code])).toEqual(
      [[outside, 'no_assignment']],
    );
    expect(f.timeRow(inside)!.category).toBe('regular');

    const result = f.time.applyBatch(f.owner, {
      operation: 'edit',
      reason: 'All travel',
      change: { category: 'travel' },
      ensureAssignment: true,
      items: items(),
    });
    expect(result.count).toBe(2);
    expect(f.timeRow(outside)!.category).toBe('travel');
    expect(f.covers('2026-09-04')).toBe(true);
  });

  it('hours sent with an expense (linked_request) cannot be deleted or moved', () => {
    const f = setup();
    const id = f.approvedTime('2026-08-18');
    const expense = f.submittedExpense('2026-08-18');
    f.sqlite.prepare('UPDATE expense SET time_entry_id=? WHERE id=?').run(id, expense);
    f.sqlite
      .prepare(
        `INSERT INTO operational_time_expense_request(actor_user_id,request_id,payload_sha256,time_entry_id,expense_id,created_at)
         VALUES('b5-worker','r2-followups-linked-0001',?,?,?,?)`,
      )
      .run('a'.repeat(64), id, expense, new Date().toISOString());
    const status = f.time.status(f.owner, id);
    expect(status.blocks.delete?.code).toBe('linked_request');
    expect(status.blocks.delete?.fix).toEqual({
      action: 'open_request',
      href: `/app/expenses/${expense}`,
    });
    expect(() => f.time.editApprovedTime(f.owner, f.timeEdit(id, { workDate: '2026-08-19' }))).toThrow(
      OwnerTimeBlockedError,
    );
    // Other fields of the same day can still be fixed.
    f.time.editApprovedTime(f.owner, f.timeEdit(id, { minutes: 450 }));
    expect(f.timeRow(id)!.minutes).toBe(450);
  });

  it('hours whose expense was refunded (reimbursed) say where to change the refund', () => {
    const f = setup();
    const id = f.approvedTime('2026-08-18');
    const expense = f.submittedExpense('2026-08-18');
    f.sqlite
      .prepare('UPDATE expense SET time_entry_id=?,reimbursed_at=? WHERE id=?')
      .run(id, new Date().toISOString(), expense);
    const status = f.time.status(f.owner, id);
    expect(status.blocks.reopen?.code).toBe('reimbursed');
    expect(status.blocks.reopen?.fix).toEqual({
      action: 'open_refund',
      href: `/app/expenses/${expense}`,
    });
  });
});
