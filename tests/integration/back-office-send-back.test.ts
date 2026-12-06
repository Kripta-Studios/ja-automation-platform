import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccessDeniedError, BackOfficeAccess } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  signInB5Principal,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * R5 (plan 10, section 3 "Send back a record to the worker", 8.4): the back office returns
 * waiting hours or expenses to the worker with a reason. It never approves and never rejects
 * (B1, B7). Plain finance (no capability) keeps today's rule: no operational decision at all.
 */
vi.setConfig({ testTimeout: 180_000 });
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'bo-send-back');
  const financeSession = stepUpB5Principal(f.sqlite, f.finance, 'bo-send-back');
  const worker = signInB5Principal(f.sqlite, f.worker, 'bo-send-back');
  const submittedTime = (workDate: string) => {
    const entry = f.repository.createTimeEntry(worker, {
      projectId: f.project.id,
      workDate,
      category: 'regular',
      minutes: 480,
      summary: 'Work',
    });
    f.repository.submitTime(worker, entry.id, entry.version);
    return entry.id;
  };
  const submittedExpense = () => {
    const id = f.repository.createExpense(worker, {
      projectId: f.project.id,
      spentOn: '2026-11-17',
      vendor: 'Taxi',
      category: 'transport',
      description: 'Taxi to site',
      currency: 'EUR',
      amountMinor: 2_500n,
      whoPaid: 'worker',
      receiptRequired: false,
    } as never).id;
    const version = Number(
      (f.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(id) as { version: number })
        .version,
    );
    f.repository.submitExpense(worker, id, version);
    return id;
  };
  const grant = () =>
    new BackOfficeAccess(f.sqlite).set(owner, {
      userId: f.finance.userId,
      enabled: true,
      approvedEditsNeedOwner: false,
      seesWorkerPay: false,
      expectedVersion: null,
    });
  const backOffice = () => f.repository.principalFor(f.finance.userId, financeSession.sessionId);
  const state = (table: 'time_entry' | 'expense', id: string) =>
    (
      f.sqlite.prepare(`SELECT approval_state FROM ${table} WHERE id=?`).get(id) as {
        approval_state: string;
      }
    ).approval_state;
  return { f, financeSession, submittedTime, submittedExpense, grant, backOffice, state };
}

describe('back office "Send back"', () => {
  it('requires the back-office grant to send hours back with or without a note', () => {
    const { f, financeSession, submittedTime, grant, backOffice, state } = setup();
    const first = submittedTime('2026-11-16');
    expect(() =>
      f.repository.operationalApproveTime(financeSession, first, 'needs_changes', 'Wrong day'),
    ).toThrow(AccessDeniedError);
    expect(state('time_entry', first)).toBe('submitted');

    grant();
    const withoutNote = submittedTime('2026-11-17');
    f.repository.operationalApproveTime(backOffice(), withoutNote, 'needs_changes');
    expect(state('time_entry', withoutNote)).toBe('needs_changes');
    f.repository.operationalApproveTime(backOffice(), first, 'needs_changes', 'Wrong day');
    expect(state('time_entry', first)).toBe('needs_changes');
    const event = f.sqlite
      .prepare(
        "SELECT actor_id,reason FROM approval_event WHERE entity_type='time' AND entity_id=? AND to_state='needs_changes'",
      )
      .get(first) as { actor_id: string; reason: string };
    expect(event).toEqual({ actor_id: f.finance.userId, reason: 'Wrong day' });
  });

  it('never approves or rejects, even with "changes need my approval" off (B1, B7)', () => {
    const { f, submittedTime, grant, backOffice, state } = setup();
    grant();
    const entry = submittedTime('2026-11-18');
    expect(() => f.repository.operationalApproveTime(backOffice(), entry, 'approved')).toThrow(
      AccessDeniedError,
    );
    expect(() =>
      f.repository.operationalApproveTime(backOffice(), entry, 'rejected', 'Not needed'),
    ).toThrow(AccessDeniedError);
    expect(state('time_entry', entry)).toBe('submitted');
  });

  it('sends back a waiting expense; never approves it', () => {
    const { f, submittedExpense, grant, backOffice, state } = setup();
    grant();
    const expense = submittedExpense();
    expect(() => f.repository.operationalApproveExpense(backOffice(), expense, 'approved')).toThrow(
      AccessDeniedError,
    );
    f.repository.operationalApproveExpense(backOffice(), expense, 'needs_changes', 'Add receipt');
    expect(state('expense', expense)).toBe('needs_changes');
  });

  it('a revoked back office loses "Send back" on the next request', () => {
    const { f, submittedTime, grant, backOffice, financeSession } = setup();
    grant();
    const entry = submittedTime('2026-11-19');
    const owner = stepUpB5Principal(f.sqlite, f.owner, 'bo-send-back-revoke');
    const version = Number(
      (
        f.sqlite
          .prepare("SELECT version FROM user_capability WHERE user_id=? AND capability='back_office'")
          .get(f.finance.userId) as { version: number }
      ).version,
    );
    new BackOfficeAccess(f.sqlite).set(owner, {
      userId: f.finance.userId,
      enabled: false,
      approvedEditsNeedOwner: true,
      seesWorkerPay: false,
      expectedVersion: version,
    });
    expect(() =>
      f.repository.operationalApproveTime(backOffice(), entry, 'needs_changes', 'Wrong day'),
    ).toThrow(AccessDeniedError);
    expect(() =>
      f.repository.operationalApproveTime(financeSession, entry, 'needs_changes', 'Wrong day'),
    ).toThrow(AccessDeniedError);
  });
});
