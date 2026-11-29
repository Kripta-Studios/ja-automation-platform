import { afterEach, describe, expect, it, vi } from 'vitest';
import { PayBillingIntervalRepository, nextOwnPayPeriod, resolvePayInterval } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { payIntervalWithSource } from '../../apps/portal/src/lib/portal/interval-copy.ts';

const openPortalRepository = vi.fn();
vi.mock('$lib/server/portal-repository', () => ({ openPortalRepository }));
const { load } = await import('../../apps/portal/src/routes/app/manage/worker-pay/+page.server.ts');
const { payeeIntervalInfo } =
  await import('../../apps/portal/src/lib/server/subcontractor-settlement.ts');

/**
 * Review 2026-11-29 item 13: the owner's pay review said "Not set", the settlement said
 * "Weekly" and My Pay said "Every 2 weeks" for the same person. One resolver
 * (assignment > person > weekly default) now feeds all three, with its source.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  openPortalRepository.mockReset();
  fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture);
});

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'interval-source');
  const member = base.sqlite
    .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
    .get(base.project.id, base.worker.userId) as { id: string };
  return {
    ...base,
    owner,
    member: member.id,
    intervals: new PayBillingIntervalRepository(base.sqlite),
  };
}

async function ownerReview(f: ReturnType<typeof setup>) {
  openPortalRepository.mockReturnValue({
    sqlite: { prepare: f.sqlite.prepare.bind(f.sqlite), close: vi.fn() },
    principal: f.owner,
    v3: f.v3,
  });
  const data = (await load({
    locals: {
      user: { id: f.owner.userId, role: 'owner_admin' },
      session: { id: f.owner.sessionId },
    },
    url: new URL(`http://localhost/j-aautomation/app/manage/worker-pay?worker=${f.worker.userId}`),
  } as never)) as { payInterval: Record<string, unknown> | null };
  return data.payInterval;
}

describe('one pay interval with its source (item 13)', () => {
  it('uses weekly by default and says so on every screen', async () => {
    const f = setup();
    const resolved = resolvePayInterval(f.sqlite, f.worker.userId);
    expect(resolved).toMatchObject({ interval: 'weekly', source: 'default' });
    expect(payeeIntervalInfo(f.sqlite, `person:${f.worker.userId}`)).toEqual(resolved);
    expect(await ownerReview(f)).toMatchObject({ interval: 'weekly', source: 'default' });
    expect(payIntervalWithSource('en', resolved)).toBe('Weekly (default)');
    expect(payIntervalWithSource('es', resolved)).toBe('Semanal (por defecto)');
    expect(payIntervalWithSource('pt', resolved)).toBe('Semanal (padrão)');
  });

  it('a person setting is labelled as such', () => {
    const f = setup();
    f.intervals.setPersonInterval(f.owner, {
      userId: f.worker.userId,
      interval: 'monthly',
      expectedVersion: 0,
    });
    const resolved = resolvePayInterval(f.sqlite, f.worker.userId);
    expect(resolved).toMatchObject({ interval: 'monthly', source: 'person' });
    expect(payeeIntervalInfo(f.sqlite, `person:${f.worker.userId}`)).toEqual(resolved);
    expect(payIntervalWithSource('en', resolved)).toBe('Monthly (person setting)');
  });

  it('an assignment override (owner-3) is the same on review, settlement and My Pay', async () => {
    const f = setup();
    f.intervals.setAssignmentInterval(f.owner, {
      projectMemberId: f.member,
      interval: 'every_14_days',
      anchorDate: '2026-01-05',
      expectedVersion: 0,
    });
    const resolved = resolvePayInterval(f.sqlite, f.worker.userId);
    expect(nextOwnPayPeriod(f.sqlite, f.worker.userId).interval).toBe('every_14_days');
    expect(resolved).toMatchObject({
      interval: 'every_14_days',
      source: 'assignment',
      projectMemberId: f.member,
      projectName: 'B5 lifecycle fixture',
    });
    expect(payeeIntervalInfo(f.sqlite, `person:${f.worker.userId}`)).toEqual(resolved);
    expect(await ownerReview(f)).toMatchObject({
      interval: 'every_14_days',
      source: 'assignment',
      projectName: 'B5 lifecycle fixture',
    });
    expect(payIntervalWithSource('en', resolved)).toBe(
      'Every 2 weeks (B5 lifecycle fixture assignment)',
    );
    expect(payIntervalWithSource('es', resolved)).toBe(
      'Cada 2 semanas (asignación B5 lifecycle fixture)',
    );
    // On the project itself the assignment wins over a person setting too.
    f.intervals.setPersonInterval(f.owner, {
      userId: f.worker.userId,
      interval: 'monthly',
      expectedVersion: 0,
    });
    expect(
      resolvePayInterval(f.sqlite, f.worker.userId, { projectId: f.project.id }),
    ).toMatchObject({ interval: 'every_14_days', source: 'assignment' });
    // Person-wide, every screen keeps showing the interval My Pay opens with.
    const personWide = resolvePayInterval(f.sqlite, f.worker.userId);
    expect(personWide.interval).toBe(nextOwnPayPeriod(f.sqlite, f.worker.userId).interval);
    expect(payeeIntervalInfo(f.sqlite, `person:${f.worker.userId}`)).toEqual(personWide);
  });
});
