import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackOfficeAccess, BackOfficeChanges, OwnerTimeControls } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { applyR5Schema } from '../fixtures/r5-schema.ts';

/** R5: the hours panel offers the back office "Edit" (never invoiced outside), B2/B4 via UI path. */
vi.setConfig({ testTimeout: 180_000 });
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

describe('time entry panel for the back office', () => {
  it('can edit (proposal with the switch on), cannot mark invoiced outside; plain finance cannot edit', () => {
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    applyR5Schema(f.sqlite);
    const owner = stepUpB5Principal(f.sqlite, f.owner, 'bo-status-owner');
    const financeSession = stepUpB5Principal(f.sqlite, f.finance, 'bo-status-finance');
    const entry = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: '2026-11-16',
      category: 'regular',
      minutes: 480,
      summary: 'Work',
    });
    const submitted = f.repository.submitTime(f.worker, entry.id, entry.version);
    const controls = new OwnerTimeControls(f.sqlite);
    const plain = controls.status(financeSession, entry.id);
    expect(plain.canOwnerEdit).toBe(false);
    expect(plain.backOffice).toBeUndefined();
    new BackOfficeAccess(f.sqlite).set(owner, {
      userId: f.finance.userId,
      enabled: true,
      approvedEditsNeedOwner: true,
      seesWorkerPay: false,
      expectedVersion: null,
    });
    const backOffice = f.repository.principalFor(f.finance.userId, financeSession.sessionId);
    const status = controls.status(backOffice, entry.id);
    expect(status).toMatchObject({
      canOwnerEdit: true,
      canMarkExternal: false,
      canRevertExternal: false,
      backOffice: true,
      backOfficeProposes: true,
    });
    // Waiting hours: saved in place with the reason, still waiting.
    const version = Number((submitted as { version?: number }).version ?? entry.version + 1);
    const saved = new BackOfficeChanges(f.sqlite).editTime(backOffice, {
      timeEntryId: entry.id,
      version,
      reason: 'Worker said 9 hours',
      workDate: '2026-11-16',
      category: 'regular',
      minutes: 540,
      startTime: null,
      endTime: null,
      breakMinutes: null,
      summary: 'Work',
    });
    expect(saved.outcome).toBe('saved');
    expect(
      f.sqlite.prepare('SELECT minutes,approval_state FROM time_entry WHERE id=?').get(entry.id),
    ).toMatchObject({ minutes: 540, approval_state: 'submitted' });
  });
});
