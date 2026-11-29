import { afterEach, describe, expect, it } from 'vitest';
import { NotificationRepository } from '../../packages/database/src/domains/notifications/notification-repository.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { notificationCopy } from '../../apps/portal/src/lib/notifications/copy.ts';

/**
 * Review 2026-11-29 item 29 (owner decision): the worker is told when the pay of a period
 * is scheduled and when it is paid, with dates only (no amount), once per period.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'pay-notice');
  const rule = f.v3.createCompensationRule(finance, {
    workerId: f.worker.userId,
    projectId: f.project.id,
    currency: 'EUR',
    ruleType: 'Hourly',
    rateMinor: 4_321n,
    effectiveFrom: '2026-01-01',
  });
  const now = new Date().toISOString();
  f.sqlite
    .prepare(
      `INSERT INTO compensation_settlement(
         id,worker_id,project_id,compensation_rule_id,period_start,period_end,source_basis,
         source_amount_minor,amount_minor,currency,state,settled_at,expected_payment_on,created_at,updated_at
       ) VALUES('pay-notice-settlement',?,?,?,'2026-11-16','2026-11-22','approved_labor',
         86420,86420,'EUR','settled',?,?,?,?)`,
    )
    .run(f.worker.userId, f.project.id, rule.id, now, day(3), now, now);
  const notices = new NotificationRepository({
    sqlite: f.sqlite,
    transaction: (work) => work(),
    now: () => new Date().toISOString(),
  });
  const rows = () =>
    f.sqlite
      .prepare(
        "SELECT user_id,subject_id FROM notification WHERE kind='pay_period_status' ORDER BY created_at,id",
      )
      .all() as Array<{ user_id: string; subject_id: string }>;
  return { ...f, finance, notices, rows };
}

describe('pay period status notifications (item 29)', () => {
  it('tells the worker once when the pay is scheduled and again when it is paid, no amounts', () => {
    const f = setup();
    f.notices.dispatchBusinessNotifications();
    f.notices.dispatchBusinessNotifications();
    expect(f.rows()).toEqual([
      {
        user_id: f.worker.userId,
        subject_id: `settlement:pay-notice-settlement:pay:scheduled:${day(3)}:2026-11-16:2026-11-22`,
      },
    ]);
    f.v3.recordCompensationPayment(f.finance, {
      settlementId: 'pay-notice-settlement',
      payeeKind: 'person',
      payeeId: f.worker.userId,
      amountMinor: 86_420n,
      currency: 'EUR',
      paidOn: day(0),
      reference: 'Bank transfer 1',
      idempotencyKey: 'pay-notice-payment-1',
    });
    f.notices.dispatchBusinessNotifications();
    const subjects = f.rows().map((row) => row.subject_id);
    expect(subjects).toHaveLength(2);
    expect(subjects[1]).toBe(
      `settlement:pay-notice-settlement:pay:paid:${day(0)}:2026-11-16:2026-11-22`,
    );
    // Only the worker hears about it; nothing carries an amount.
    expect(new Set(f.rows().map((row) => row.user_id))).toEqual(new Set([f.worker.userId]));
    expect(JSON.stringify(f.rows())).not.toMatch(/86420|864\.20|4321/u);
    // The worker's inbox shows it and links to My Pay.
    const inbox = f.repository.listNotifications(f.worker, {}) as Array<Record<string, unknown>>;
    const notice = inbox.find((row) => row.kind === 'pay_period_status');
    expect(notice).toMatchObject({ target: '/app/pay', source_unavailable: false });
    expect(JSON.stringify(notice)).not.toMatch(/86420|4321/u);
    for (const locale of ['en', 'es', 'pt'])
      expect(notificationCopy('pay_period_status', locale).subject).not.toMatch(
        /J&A Automation notification/u,
      );
  });

  it('does not announce old payments when it first runs', () => {
    const f = setup();
    f.sqlite
      .prepare("UPDATE compensation_settlement SET expected_payment_on='2026-01-10' WHERE id=?")
      .run('pay-notice-settlement');
    f.notices.dispatchBusinessNotifications();
    expect(f.rows()).toEqual([]);
  });
});
