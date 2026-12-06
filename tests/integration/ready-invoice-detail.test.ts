import { afterEach, expect, it, vi } from 'vitest';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';
import { load } from '../../apps/portal/src/routes/app/finance/ready/+page.server';
const state = vi.hoisted(() => ({ context: null as unknown }));
vi.mock('$lib/server/portal-repository', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  openPortalRepository: () => state.context,
}));
let fixture: B5LifecycleSecurityFixture;
afterEach(() => {
  if (fixture) closeB5LifecycleSecurityFixture(fixture);
});
it('reconciles Home and Money to project source amounts across dates, applies portfolio scope, and denies workers', async () => {
  const f = (fixture = createB5LifecycleSecurityFixture());
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'ready-detail-owner');
  const worker = stepUpB5Principal(f.sqlite, f.worker, 'ready-detail-worker');
  const sqlite = new Proxy(f.sqlite, {
    get(target, key) {
      if (key === 'close') return () => undefined;
      const member = Reflect.get(target, key);
      return typeof member === 'function' ? member.bind(target) : member;
    },
  });
  const read = async (query: string, principal = owner) => {
    state.context = { principal, sqlite, v3: f.v3, repository: f.repository };
    return await load({
      locals: { user: { id: principal.userId }, session: { id: principal.sessionId } },
      url: new URL('http://localhost/app/finance/ready?' + query),
    } as never);
  };
  f.sqlite.prepare("UPDATE project SET status='active' WHERE id=?").run(f.project.id);
  const milestone = f.sqlite
    .prepare(`INSERT INTO project_milestone(id,project_id,name,description,amount_minor,currency,due_on,approval_state,created_at,updated_at)
    VALUES(?,?,?,'',?,'EUR',?,'approved',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);
  milestone.run('first-milestone', f.project.id, 'Previous year', 120000, '2025-08-01');
  milestone.run('second-milestone', f.project.id, 'Current year', 192000, '2026-08-01');
  f.v3.createClientLaborRate(owner, {
    projectId: f.project.id,
    workerId: worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 6550n,
    effectiveFrom: '2026-01-01',
  });
  const entry = f.repository.createTimeEntry(worker, {
    projectId: f.project.id,
    workDate: '2026-08-03',
    category: 'regular',
    minutes: 90,
    summary: 'Commissioning',
  });
  f.repository.submitTime(worker, entry.id, entry.version);
  f.repository.operationalApproveTime(owner, entry.id, 'approved');
  const sources = [
    { description: 'Previous year', amount: '120000' },
    { description: 'Current year', amount: '192000' },
    {
      id: entry.id,
      minutes: 90,
      amount: '9825',
      description: 'Commissioning',
      rates: [{ category: 'regular', minutes: 90, rateMinor: '6550', rateBasis: 'hourly' }],
    },
  ];
  const total = '321825';
  expect(await read('project=' + f.project.id)).toMatchObject({
    kind: 'project',
    total,
    canCreateInvoice: true,
    periodStart: '2025-08-01',
    periodEnd: '2026-08-03',
    sources,
  });
  for (const q of ['scope=home', 'currency=EUR']) {
    expect(await read(q)).toMatchObject({
      groups: [
        { currency: 'EUR', total, projects: [{ id: f.project.id, amount: total, sources }] },
      ],
    });
  }
  expect(await read('currency=USD')).toMatchObject({ groups: [] });
  f.sqlite.prepare("UPDATE project SET status='archived' WHERE id=?").run(f.project.id);
  expect(await read('currency=EUR')).toMatchObject({ groups: [] });
  expect(await read('scope=home')).toMatchObject({ groups: [] });
  expect(await read('currency=EUR&includeArchived=1')).toMatchObject({ groups: [{ total }] });
  await expect(read('project=' + f.project.id, worker)).rejects.toMatchObject({ status: 403 });
});
