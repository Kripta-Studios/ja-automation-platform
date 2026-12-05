import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/portal-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/server/portal-repository')>()),
  openPortalRepository: vi.fn(),
}));

import type { Principal } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { approvalActions } from '../../apps/portal/src/lib/server/actions/approval-actions';
import {
  stepUpB5Principal,
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/**
 * Open point 22 through the real "Approve all" action: a project manager's batch is one in-app
 * notice for the owner (never an e-mail); a refused batch leaves none; the owner's batch none.
 */
vi.setConfig({ testTimeout: 180_000 });
let fixture: B5LifecycleSecurityFixture;
beforeEach(() => {
  vi.resetAllMocks();
  fixture = createB5LifecycleSecurityFixture();
});
afterEach(() => closeB5LifecycleSecurityFixture(fixture));

function useReviewer(principal: Principal) {
  vi.mocked(openPortalRepository).mockReturnValue({
    repository: fixture.repository,
    principal,
    sqlite: new Proxy(fixture.sqlite, {
      get(target, key) {
        if (key === 'close') return () => undefined;
        const member = Reflect.get(target, key) as unknown;
        return typeof member === 'function' ? member.bind(target) : member;
      },
    }),
  } as unknown as ReturnType<typeof openPortalRepository>);
}

function submittedTime(date: string) {
  const worker = stepUpB5Principal(fixture.sqlite, fixture.worker, `pm-notice-${date}`);
  const row = fixture.repository.createTimeEntry(worker, {
    projectId: fixture.project.id,
    workDate: date,
    category: 'regular',
    minutes: 480,
    summary: `Work ${date}`,
  });
  fixture.repository.submitTime(worker, row.id, row.version);
  return fixture.sqlite.prepare('SELECT id,version FROM time_entry WHERE id=?').get(row.id) as {
    id: string;
    version: number;
  };
}

async function approveBatch(items: string[]) {
  const body = new FormData();
  for (const item of items) body.append('item', item);
  return approvalActions.approveBatch({
    params: { section: 'approvals' },
    locals: { user: { id: 'reviewer' } },
    request: new Request('http://local.test/approvals', { method: 'POST', body }),
  } as never);
}

const ownerNotices = () =>
  fixture.sqlite
    .prepare("SELECT subject_id FROM notification WHERE user_id=? AND kind='pm_approval'")
    .all(fixture.owner.userId) as Array<{ subject_id: string }>;
const outboxCount = () =>
  Number((fixture.sqlite.prepare('SELECT COUNT(*) n FROM outbox_event').get() as { n: number }).n);

describe('"Approve all" by a project manager notifies the owner once', () => {
  it('groups the batch in one notice and queues no e-mail', async () => {
    const monday = submittedTime('2026-08-17');
    const tuesday = submittedTime('2026-08-18');
    const outboxBefore = outboxCount();
    useReviewer(fixture.manager);
    const result = await approveBatch([
      `time:${monday.id}:${monday.version}`,
      `time:${tuesday.id}:${tuesday.version}`,
    ]);
    expect(result).toMatchObject({ success: true });
    const notices = ownerNotices();
    expect(notices).toHaveLength(1);
    expect(notices[0]!.subject_id).toContain(`t.${monday.id}`);
    expect(notices[0]!.subject_id).toContain(`t.${tuesday.id}`);
    expect(outboxCount()).toBe(outboxBefore);
  });

  it('a refused batch leaves no notice', async () => {
    const monday = submittedTime('2026-08-17');
    const tuesday = submittedTime('2026-08-18');
    useReviewer(fixture.manager);
    const result = await approveBatch([
      `time:${monday.id}:${monday.version}`,
      `time:${tuesday.id}:${tuesday.version + 1}`,
    ]);
    expect(result).toMatchObject({ status: 409 });
    expect(ownerNotices()).toHaveLength(0);
  });

  it("the owner's own batch creates no notice", async () => {
    const monday = submittedTime('2026-08-17');
    useReviewer(stepUpB5Principal(fixture.sqlite, fixture.owner, 'pm-notice-owner'));
    const result = await approveBatch([`time:${monday.id}:${monday.version}`]);
    expect(result).toMatchObject({ success: true });
    expect(ownerNotices()).toHaveLength(0);
  });
});
