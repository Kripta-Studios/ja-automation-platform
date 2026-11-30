import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupplierWorkforceRepository } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

const openSupplierContext = vi.fn();
vi.mock('$lib/server/supplier-context', async (importOriginal) => {
  const original = await importOriginal<typeof import('$lib/server/supplier-context')>();
  return { ...original, openSupplierContext };
});
const { actions } = await import('../../apps/portal/src/routes/app/supplier/+page.server.ts');

const fixtures: B5LifecycleSecurityFixture[] = [];
function setup() {
  const fixture = createB5LifecycleSecurityFixture();
  fixtures.push(fixture);
  const supplier = new SupplierWorkforceRepository(fixture.sqlite);
  const usePrincipal = (principal = fixture.owner) =>
    openSupplierContext.mockReturnValue({
      principal,
      supplier,
      sqlite: { prepare: fixture.sqlite.prepare.bind(fixture.sqlite), close: vi.fn() },
    });
  usePrincipal();
  return { fixture, supplier, usePrincipal };
}
function event(values: Record<string, string>) {
  return {
    locals: { correlationId: 'supplier-action-test' },
    request: new Request('http://localhost/j-aautomation/app/supplier', {
      method: 'POST',
      body: new URLSearchParams(values),
    }),
  } as never;
}
async function submit(operation: keyof typeof actions, values: Record<string, string>) {
  return actions[operation]!(event(values));
}
function prepareCoordinator(
  fixture: B5LifecycleSecurityFixture,
  supplier: SupplierWorkforceRepository,
) {
  const record = supplier.createSupplier(fixture.owner, { name: 'Supplier action test' });
  const timestamp = new Date().toISOString();
  fixture.sqlite
    .prepare(
      `INSERT INTO account(id,issuer,account_id,provider_id,user_id,password,created_at,updated_at)
       VALUES(?,?,?,'credential',?,?,?,?)`,
    )
    .run(
      'supplier-action-test-credential',
      'local:credential',
      'supplier-action-test-account',
      fixture.worker.userId,
      'fixture-credential-hash',
      timestamp,
      timestamp,
    );
  Object.assign(
    fixture.owner,
    stepUpB5Principal(fixture.sqlite, fixture.owner, 'supplier-action-profile-owner'),
  );
  supplier.setAccountProfile(fixture.owner, {
    userId: fixture.worker.userId,
    profile: 'supplier_coordinator',
    supplierId: record.id,
  });
  supplier.grantProject(fixture.owner, {
    supplierId: record.id,
    projectId: fixture.project.id,
    coordinatorId: fixture.worker.userId,
    startsOn: '2026-01-01',
  });
  return {
    record,
    coordinator: stepUpB5Principal(fixture.sqlite, fixture.worker, 'supplier-action-coordinator'),
  };
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) closeB5LifecycleSecurityFixture(fixture);
  vi.clearAllMocks();
});

/** Consistency fixes 2026-11-30 (supplier): B1, B3, B10 on the real page actions. */
describe('supplier consistency fixes (2026-11-30)', () => {
  function team() {
    const { fixture, supplier, usePrincipal } = setup();
    const { coordinator } = prepareCoordinator(fixture, supplier);
    const technician = supplier.addTechnician(coordinator, {
      projectId: fixture.project.id,
      name: 'Technician Consistency',
      startsOn: '2026-01-01',
    });
    usePrincipal(coordinator);
    const workDate = new Date().toISOString().slice(0, 10);
    const draft = (minutes: number, summary: string) =>
      supplier.createTime(coordinator, {
        workerId: technician.id,
        projectId: fixture.project.id,
        workDate,
        category: 'work',
        minutes,
        summary,
      });
    const state = (id: string) =>
      (
        fixture.sqlite.prepare('SELECT approval_state s FROM time_entry WHERE id=?').get(id) as {
          s: string;
        }
      ).s;
    return { fixture, supplier, coordinator, technician, workDate, draft, state };
  }

  it('B3: sends only the drafts that were ticked', async () => {
    const { draft, state } = team();
    const first = draft(60, 'Ticked');
    const second = draft(90, 'Held back');
    const result = await submit('submitTimeBatch', {
      entries: JSON.stringify([{ id: first.id, version: first.version }]),
      reviewed: 'yes',
    });
    expect(result).toMatchObject({ success: true, outcome: { submittedCount: 1 } });
    expect(state(first.id)).toBe('submitted');
    expect(state(second.id)).toBe('draft');
  });

  it('B1: accepts H:MM per person and blocks a person-day above 24 h, saving nothing', async () => {
    const { fixture, technician, workDate, draft } = team();
    draft(20 * 60, 'Long day already');
    const count = () =>
      (fixture.sqlite.prepare('SELECT count(*) n FROM time_entry').get() as { n: number }).n;
    const before = count();
    const values = {
      requestId: 'supplier-consistency-day-limit',
      workerIds: technician.id,
      projectId: fixture.project.id,
      workDate,
      category: 'regular',
      summary: '',
      batchMode: 'individual',
      workerHours: JSON.stringify({ [technician.id]: '4:30' }),
    };
    const result = (await submit('createTimeBatch', values)) as { status?: number };
    expect(result.status).toBe(400);
    expect(count()).toBe(before);
    const ok = await submit('createTimeBatch', {
      ...values,
      requestId: 'supplier-consistency-day-ok',
      workerHours: JSON.stringify({ [technician.id]: '3:45' }),
    });
    expect(ok).toMatchObject({ success: true, outcome: { createdCount: 1, totalMinutes: 225 } });
  });

  it('B10: the send-back note needs 3 to 2000 characters', async () => {
    const { supplier, coordinator, draft, state } = team();
    const entry = draft(60, 'Waiting for J&A');
    supplier.submitTime(coordinator, { id: entry.id, version: entry.version });
    const version = entry.version + 1;
    expect(
      await submit('sendBackTime', { id: entry.id, version: String(version), reason: ' ok ' }),
    ).toMatchObject({
      status: 400,
      data: {
        code: 'SUPPLIER_SEND_BACK_REASON_REQUIRED',
        fieldErrors: { reason: [expect.any(String)] },
      },
    });
    expect(
      await submit('sendBackTime', {
        id: entry.id,
        version: String(version),
        reason: 'x'.repeat(2001),
      }),
    ).toMatchObject({ status: 400, data: { code: 'SUPPLIER_SEND_BACK_REASON_TOO_LONG' } });
    expect(state(entry.id)).toBe('submitted');
    expect(
      await submit('sendBackTime', {
        id: entry.id,
        version: String(version),
        reason: 'Wrong date, please fix',
      }),
    ).toMatchObject({ success: true });
    expect(state(entry.id)).toBe('needs_changes');
  });
});
