import { afterEach, describe, expect, it } from 'vitest';
import {
  AccessDeniedError,
  ConflictError,
  SupplierWorkforceRepository,
  ValidationError,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  seedB5User,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/** Owner decision 2026-11-30: the supplier coordinator may send a technician's hours back. */
const fixtures: B5LifecycleSecurityFixture[] = [];
const today = new Date().toISOString().slice(0, 10);
afterEach(() => {
  for (const fixture of fixtures.splice(0)) closeB5LifecycleSecurityFixture(fixture);
});

function seedCredential(fixture: B5LifecycleSecurityFixture, userId: string): void {
  const timestamp = new Date().toISOString();
  fixture.sqlite
    .prepare(
      `INSERT INTO account(id,issuer,account_id,provider_id,user_id,password,created_at,updated_at)
       VALUES(?,?,?,'credential',?,?,?,?)`,
    )
    .run(
      `sb-${userId}`,
      'local:credential',
      `credential-${userId}`,
      userId,
      'hash',
      timestamp,
      timestamp,
    );
}

function setup() {
  const fixture = createB5LifecycleSecurityFixture();
  fixtures.push(fixture);
  const suppliers = new SupplierWorkforceRepository(fixture.sqlite);
  const supplier = suppliers.createSupplier(fixture.owner, { name: 'Field supplier' });
  seedCredential(fixture, fixture.worker.userId);
  Object.assign(fixture.owner, stepUpB5Principal(fixture.sqlite, fixture.owner, 'sb-owner'));
  fixture.sqlite
    .prepare("UPDATE project_member SET status='inactive',ends_on='2026-01-01' WHERE user_id=?")
    .run(fixture.worker.userId);
  suppliers.setAccountProfile(fixture.owner, {
    userId: fixture.worker.userId,
    profile: 'supplier_coordinator',
    supplierId: supplier.id,
  });
  suppliers.grantProject(fixture.owner, {
    supplierId: supplier.id,
    projectId: fixture.project.id,
    coordinatorId: fixture.worker.userId,
    startsOn: today,
  });
  const coordinator = stepUpB5Principal(fixture.sqlite, fixture.worker, 'sb-coordinator');
  const technician = suppliers.addTechnician(coordinator, {
    projectId: fixture.project.id,
    name: 'Technician One',
    startsOn: today,
  });
  const entry = suppliers.createTime(coordinator, {
    workerId: technician.id,
    projectId: fixture.project.id,
    workDate: today,
    category: 'work',
    minutes: 480,
    summary: 'Cabinet wiring',
  });
  suppliers.submitTime(coordinator, { id: entry.id, version: entry.version });
  const version = () =>
    (
      fixture.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(entry.id) as {
        version: number;
      }
    ).version;
  const state = () =>
    (
      fixture.sqlite
        .prepare('SELECT approval_state s FROM time_entry WHERE id=?')
        .get(entry.id) as {
        s: string;
      }
    ).s;
  return { fixture, suppliers, supplier, coordinator, technician, entry, version, state };
}

describe('supplier coordinator sends technician hours back (2026-11-30)', () => {
  it('moves submitted hours to Needs changes with his note, audited', () => {
    const { fixture, suppliers, coordinator, entry, version, state } = setup();
    expect(state()).toBe('submitted');
    expect(() =>
      suppliers.sendBackTime(coordinator, { id: entry.id, version: version(), reason: ' ' }),
    ).toThrow(ValidationError);
    suppliers.sendBackTime(coordinator, {
      id: entry.id,
      version: version(),
      reason: 'Split the travel time',
    });
    expect(state()).toBe('needs_changes');
    expect(
      fixture.sqlite
        .prepare(
          "SELECT actor_id actor,reason FROM approval_event WHERE entity_type='time' AND entity_id=? AND to_state='needs_changes'",
        )
        .get(entry.id),
    ).toEqual({ actor: coordinator.userId, reason: 'Split the travel time' });
    // The technician's report shows the note, and the coordinator can correct it.
    const listed = suppliers
      .listTime(coordinator, { projectId: fixture.project.id, from: today, to: today })
      .find((row) => row.id === entry.id);
    expect(listed).toMatchObject({ state: 'needs_changes', reviewNote: 'Split the travel time' });
    // Twice is refused: only hours waiting for review can be sent back.
    expect(() =>
      suppliers.sendBackTime(coordinator, { id: entry.id, version: version(), reason: 'Again' }),
    ).toThrow(ConflictError);
  });

  it('cannot send back approved hours or stale versions, and only the coordinator can', () => {
    const { fixture, suppliers, entry, version, coordinator } = setup();
    expect(() =>
      suppliers.sendBackTime(coordinator, {
        id: entry.id,
        version: version() - 1,
        reason: 'Stale',
      }),
    ).toThrow(ConflictError);
    fixture.repository.operationalApproveTime(fixture.owner, entry.id, 'approved');
    expect(() =>
      suppliers.sendBackTime(coordinator, { id: entry.id, version: version(), reason: 'Late' }),
    ).toThrow(ConflictError);

    // Someone who is not this supplier's coordinator gets the generic scope refusal.
    seedB5User(fixture.sqlite, 'sb-plain-worker', 'worker');
    const plain = stepUpB5Principal(
      fixture.sqlite,
      fixture.repository.principalFor('sb-plain-worker'),
      'sb-plain',
    );
    expect(() =>
      suppliers.sendBackTime(plain, { id: entry.id, version: version(), reason: 'Not mine' }),
    ).toThrow(AccessDeniedError);
  });
});
