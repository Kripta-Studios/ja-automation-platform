import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/portal-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/server/portal-repository')>()),
  openPortalRepository: vi.fn(),
}));

import type { Principal } from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import {
  parseReportBatchItems,
  reportActions,
} from '../../apps/portal/src/lib/server/actions/operations-actions';
import {
  stepUpB5Principal,
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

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

function submittedDaily(date: string) {
  const worker = stepUpB5Principal(fixture.sqlite, fixture.worker, `report-batch-${date}`);
  const report = fixture.repository.createDailyReport(worker, {
    projectId: fixture.project.id,
    workDate: date,
    summary: `Report ${date}`,
    tasksCompleted: 'Work done',
    downtimeMinutes: 0,
    safetyRelated: false,
  });
  fixture.repository.submitReport(worker, 'daily', report.id, report.version);
  return fixture.sqlite
    .prepare('SELECT id,version FROM daily_report WHERE id=?')
    .get(report.id) as {
    id: string;
    version: number;
  };
}

const stateOf = (id: string) =>
  (
    fixture.sqlite.prepare('SELECT approval_state FROM daily_report WHERE id=?').get(id) as {
      approval_state: string;
    }
  ).approval_state;

async function approveReports(items: string[]) {
  const body = new FormData();
  for (const item of items) body.append('item', item);
  return reportActions.approveReportBatch({
    params: { section: 'approvals' },
    locals: { user: { id: 'reviewer' } },
    request: new Request('http://local.test/approvals', { method: 'POST', body }),
  } as never);
}

describe('approveReportBatch (approve visible reports together)', () => {
  it('approves every pinned report with its own approval event', async () => {
    const monday = submittedDaily('2026-08-17');
    const tuesday = submittedDaily('2026-08-18');
    useReviewer(fixture.manager);
    const result = await approveReports([
      `daily:${monday.id}:${monday.version}`,
      `daily:${tuesday.id}:${tuesday.version}`,
    ]);
    expect(result).toMatchObject({ success: true });
    expect(stateOf(monday.id)).toBe('approved');
    expect(stateOf(tuesday.id)).toBe('approved');
    const events = fixture.sqlite
      .prepare(
        "SELECT COUNT(*) n FROM approval_event WHERE entity_type='daily_report' AND to_state='approved'",
      )
      .get() as { n: number };
    expect(events.n).toBe(2);
  });

  it('rolls the whole batch back when one report changed since the reviewer saw it', async () => {
    const monday = submittedDaily('2026-08-17');
    const tuesday = submittedDaily('2026-08-18');
    useReviewer(fixture.manager);
    const result = await approveReports([
      `daily:${monday.id}:${monday.version}`,
      `daily:${tuesday.id}:${tuesday.version + 1}`,
    ]);
    expect(result).toMatchObject({ status: 409 });
    expect(stateOf(monday.id)).toBe('submitted');
    expect(stateOf(tuesday.id)).toBe('submitted');
  });

  it('rejects malformed, repeated or hour tokens', () => {
    const id = '11111111-2222-4333-8444-555555555555';
    expect(parseReportBatchItems([`daily:${id}:2`])).toEqual([{ type: 'daily', id, version: 2 }]);
    expect(parseReportBatchItems([`time:${id}:2`])).toBeUndefined();
    expect(parseReportBatchItems([`daily:${id}:2`, `daily:${id}:3`])).toBeUndefined();
    expect(parseReportBatchItems([])).toBeUndefined();
  });
});
