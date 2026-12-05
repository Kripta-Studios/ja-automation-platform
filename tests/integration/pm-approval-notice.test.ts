import { afterEach, describe, expect, it, vi } from 'vitest';
import { listOwnerPmApprovalNotices } from '@ja/database';
import { withAssignmentFinanceTransaction } from '../../apps/portal/src/lib/server/actions/assignment-finance.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Open point 22 (plan 10, 3.1; Álvaro 2026-12-05): project managers keep approving hours and
 * expenses on their projects, and every active owner gets one in-app `pm_approval` notice per
 * approval (a batch is one notice). Never an e-mail. Owner approvals create no notice.
 */
vi.setConfig({ testTimeout: 180_000 });
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'pm-approval-notice');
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
  const submittedExpense = (date: string, amountMinor = 2_500n) => {
    const id = base.repository.createExpense(base.worker, {
      projectId: base.project.id,
      spentOn: date,
      vendor: 'Restaurant',
      category: 'meals',
      description: 'Dinner',
      currency: 'EUR',
      amountMinor,
      whoPaid: 'worker',
      receiptRequired: false,
    } as never).id;
    const { version } = base.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(id) as {
      version: number;
    };
    base.repository.submitExpense(base.worker, id, Number(version));
    return id;
  };
  const notices = (userId: string) =>
    base.sqlite
      .prepare(
        "SELECT id,subject_id,read_at FROM notification WHERE user_id=? AND kind='pm_approval'",
      )
      .all(userId) as Array<{ id: string; subject_id: string; read_at: string | null }>;
  const outboxCount = () =>
    Number((base.sqlite.prepare('SELECT COUNT(*) n FROM outbox_event').get() as { n: number }).n);
  return { base, owner, submittedTime, submittedExpense, notices, outboxCount };
}

describe('project manager approvals notify the owner (open point 22)', () => {
  it('one PM approval creates exactly one in-app owner notice and queues no e-mail', () => {
    const { base, owner, submittedTime, notices, outboxCount } = setup();
    const id = submittedTime('2026-08-18', 450);
    const outboxBefore = outboxCount();

    base.repository.operationalApproveTime(base.manager, id, 'approved');

    const rows = notices(base.owner.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.read_at).toBeNull();
    expect(outboxCount()).toBe(outboxBefore);
    // Nobody else is told: not the manager, not the worker, not finance.
    for (const userId of [base.manager.userId, base.worker.userId, base.finance.userId])
      expect(notices(userId)).toHaveLength(0);

    // The owner's inbox names who approved what, where and when, with a link to the record.
    const view = base.repository.getNotification(owner, rows[0]!.id) as Record<string, unknown>;
    expect(view).toMatchObject({
      kind: 'pm_approval',
      source_unavailable: false,
      target: `/app/time/${id}`,
      project_id: base.project.id,
      record_date: '2026-08-18',
    });
    expect(view.actor_name).toBeTruthy();
    expect(view.pm_approval).toMatchObject({
      count: 1,
      timeCount: 1,
      expenseCount: 0,
      minutes: 450,
      records: [expect.objectContaining({ type: 'time', id, minutes: 450 })],
    });
    // And on Home while unread.
    expect(listOwnerPmApprovalNotices(base.sqlite, owner)).toHaveLength(1);
    base.repository.markNotificationRead(owner, rows[0]!.id);
    expect(listOwnerPmApprovalNotices(base.sqlite, owner)).toHaveLength(0);
  });

  it('a batch of PM approvals is one notice listing every record', () => {
    const { base, owner, submittedTime, submittedExpense, notices, outboxCount } = setup();
    const first = submittedTime('2026-08-18', 480);
    const second = submittedTime('2026-08-19', 300);
    const expense = submittedExpense('2026-08-19', 4_550n);
    const outboxBefore = outboxCount();

    base.repository.withPmApprovalBatch(() => {
      base.repository.operationalApproveTime(base.manager, first, 'approved');
      base.repository.operationalApproveTime(base.manager, second, 'approved');
      base.repository.operationalApproveExpense(base.manager, expense, 'approved');
    });

    const rows = notices(base.owner.userId);
    expect(rows).toHaveLength(1);
    expect(outboxCount()).toBe(outboxBefore);
    const view = base.repository.getNotification(owner, rows[0]!.id) as {
      pm_approval: {
        count: number;
        timeCount: number;
        expenseCount: number;
        minutes: number;
        amounts: Array<{ currency: string; amountMinor: number }>;
        records: Array<{ type: string; id: string }>;
        dateFrom: string;
        dateTo: string;
      };
    };
    expect(view.pm_approval).toMatchObject({
      count: 3,
      timeCount: 2,
      expenseCount: 1,
      minutes: 780,
      amounts: [{ currency: 'EUR', amountMinor: 4_550 }],
      dateFrom: '2026-08-18',
      dateTo: '2026-08-19',
    });
    expect(view.pm_approval.records.map((record) => record.id)).toEqual([first, second, expense]);

    // A later, separate approval is a new notice.
    const third = submittedTime('2026-08-20');
    base.repository.operationalApproveTime(base.manager, third, 'approved');
    expect(notices(base.owner.userId)).toHaveLength(2);
  });

  it('a batch that fails leaves no notice behind (all or nothing, like "Approve all")', () => {
    const { base, submittedTime, notices } = setup();
    const first = submittedTime('2026-08-18');
    const second = submittedTime('2026-08-19');
    expect(() =>
      base.repository.withPmApprovalBatch(() =>
        withAssignmentFinanceTransaction(base.sqlite, () => {
          base.repository.operationalApproveTime(base.manager, first, 'approved');
          base.repository.operationalApproveTime(base.manager, second, 'approved');
          throw new Error('stop');
        }),
      ),
    ).toThrow('stop');
    expect(notices(base.owner.userId)).toHaveLength(0);
    // The same scope that commits is one notice.
    base.repository.withPmApprovalBatch(() =>
      withAssignmentFinanceTransaction(base.sqlite, () => {
        base.repository.operationalApproveTime(base.manager, first, 'approved');
        base.repository.operationalApproveTime(base.manager, second, 'approved');
      }),
    );
    expect(notices(base.owner.userId)).toHaveLength(1);
  });

  it('send back, reject and owner approvals create no notice', () => {
    const { base, owner, submittedTime, notices } = setup();
    const returned = submittedTime('2026-08-18');
    const rejected = submittedTime('2026-08-19');
    base.repository.operationalApproveTime(base.manager, returned, 'needs_changes', 'Wrong day');
    base.repository.operationalApproveTime(base.manager, rejected, 'rejected', 'Duplicate');
    const ownerApproved = submittedTime('2026-08-20');
    base.repository.operationalApproveTime(owner, ownerApproved, 'approved');
    expect(notices(base.owner.userId)).toHaveLength(0);
  });

  it('only the owner can read the notice', () => {
    const { base, submittedTime } = setup();
    const id = submittedTime('2026-08-18');
    base.repository.operationalApproveTime(base.manager, id, 'approved');
    // Even a forged row for the manager is masked.
    base.sqlite
      .prepare(
        "INSERT INTO notification(id,user_id,kind,subject_id,created_at) SELECT 'forged',?,kind,subject_id,created_at FROM notification WHERE kind='pm_approval' LIMIT 1",
      )
      .run(base.manager.userId);
    const view = base.repository.getNotification(base.manager, 'forged') as Record<string, unknown>;
    expect(view).toMatchObject({ kind: 'workspace_activity', source_unavailable: true });
    expect(view.pm_approval ?? null).toBeNull();
    expect(listOwnerPmApprovalNotices(base.sqlite, base.manager)).toEqual([]);
  });
});
