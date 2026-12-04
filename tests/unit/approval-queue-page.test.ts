import { describe, expect, it } from 'vitest';
import {
  approvalQueueHref,
  filterQueueRows,
  groupQueueRows,
  parseApprovalQueueQuery,
  queueFilterOptions,
  queueTotals,
  searchKey,
} from '../../apps/portal/src/lib/portal/approval-queue-page';

const workers: Record<string, string> = { w1: 'José Núñez', w2: 'Ana Lima' };
const projects: Record<string, string> = {
  p1: 'P-001 São Paulo plant Acme',
  p2: 'P-002 Valencia line Beta',
};
const labels = {
  worker: (id: string) => workers[id] ?? '',
  projectSearch: (id: string) => projects[id] ?? '',
};

const rows = [
  { type: 'time', id: 't1', worker_id: 'w1', project_id: 'p1', date: '2026-11-10', amount: 480 },
  { type: 'time', id: 't2', worker_id: 'w1', project_id: 'p2', date: '2026-11-11', amount: 240 },
  { type: 'time', id: 't3', worker_id: 'w2', project_id: 'p1', date: '2026-11-03', amount: 60 },
  {
    type: 'expense',
    id: 'e1',
    worker_id: 'w2',
    project_id: 'p2',
    date: '2026-11-12',
    expense_currency: 'EUR',
    expense_amount_minor: '1250',
  },
  { type: 'daily', id: 'd1', worker_id: 'w1', project_id: 'p1', date: '2026-11-12' },
];

describe('approval queue page shaping', () => {
  it('parses tab, filters and paging from the URL with safe defaults', () => {
    const query = parseApprovalQueueQuery(
      new URLSearchParams('tab=expenses&search=%20jose%20&week=2026-11-09&show=33&view=approved'),
    );
    expect(query).toMatchObject({
      tab: 'expenses',
      search: 'jose',
      week: '2026-11-09',
      view: 'approved',
      show: 50,
    });
    expect(
      parseApprovalQueueQuery(new URLSearchParams('tab=bogus&week=2026-11-31&show=-4')),
    ).toMatchObject({ tab: 'time', week: '', show: 20, view: 'pending' });
    // Items 17/27: a project week may start on any weekday (Saturday on KHS projects).
    expect(parseApprovalQueueQuery(new URLSearchParams('week=2026-11-07')).week).toBe('2026-11-07');
    expect(parseApprovalQueueQuery(new URLSearchParams(''), 'reports').tab).toBe('reports');
    expect(parseApprovalQueueQuery(new URLSearchParams('show=999999')).show).toBe(400);
  });

  it('searches worker, project and client without accents or case', () => {
    expect(searchKey('José NÚÑEZ')).toBe('jose nunez');
    const ids = (search: string) =>
      filterQueueRows(rows, { search, worker: '', project: '', week: '' }, labels).map(
        (row) => row.id,
      );
    expect(ids('jose')).toEqual(['t1', 't2', 'd1']);
    expect(ids('sao paulo')).toEqual(['t1', 't3', 'd1']);
    expect(ids('beta ana')).toEqual(['e1']);
    expect(ids('nobody')).toEqual([]);
  });

  it('applies worker, project and week filters together', () => {
    const found = filterQueueRows(
      rows,
      { search: '', worker: 'w1', project: 'p1', week: '2026-11-09' },
      labels,
    ).map((row) => row.id);
    expect(found).toEqual(['t1', 'd1']);
  });

  it('groups by worker and Monday week, oldest week first', () => {
    const groups = groupQueueRows(rows, 'time', (id) => workers[id] ?? '');
    expect(groups.map((group) => [group.key, group.rows.map((row) => row.id)])).toEqual([
      ['time:w2:2026-11-02', ['t3']],
      ['time:w1:2026-11-09', ['t1', 't2']],
    ]);
  });

  it('builds filter options and exact totals per currency', () => {
    const options = queueFilterOptions(rows, {
      worker: (id) => workers[id] ?? '',
      project: (id) => projects[id] ?? '',
    });
    expect(options.workers.map(([id]) => id)).toEqual(['w2', 'w1']);
    expect(options.weeks).toEqual(['2026-11-09', '2026-11-02']);
    expect(queueTotals(rows)).toEqual({
      timeCount: 3,
      minutes: 780,
      expenseCount: 1,
      expenseTotals: [{ currency: 'EUR', minor: '1250' }],
    });
  });
});

describe('approvalQueueHref (B11)', () => {
  it('uses only params the queue reads and lands on the record week', () => {
    const href = approvalQueueHref('/base', {
      type: 'time',
      projectId: 'p1',
      workerId: 'w1',
      date: '2026-11-26',
      state: 'submitted',
      lang: 'es',
    });
    expect(href).toBe('/base/app/approvals?tab=time&project=p1&worker=w1&week=2026-11-23&lang=es');
    const query = parseApprovalQueueQuery(new URL(href, 'http://x').searchParams);
    expect(query).toMatchObject({ tab: 'time', project: 'p1', worker: 'w1', week: '2026-11-23' });
    expect(href).not.toMatch(/status=|[?&]q=/u);
  });

  it('opens the approved list for decided hours and expenses, not for reports or Finance', () => {
    expect(approvalQueueHref('', { type: 'expense', projectId: 'p2', state: 'approved' })).toBe(
      '/app/approvals?tab=expenses&project=p2&view=approved',
    );
    expect(
      approvalQueueHref('', {
        type: 'expense',
        projectId: 'p2',
        state: 'approved',
        financeReview: true,
      }),
    ).toBe('/app/approvals?tab=expenses&project=p2');
    expect(approvalQueueHref('', { type: 'daily', projectId: 'p2', state: 'approved' })).toBe(
      '/app/approvals?tab=reports&project=p2',
    );
  });
});

describe('approval queue project weeks (items 17/27)', () => {
  // Saturday-start project p1: the server sets week_start from the project's overtime rules.
  const khsRows = [
    { id: 'a', type: 'time', worker_id: 'w1', project_id: 'p1', date: '2026-11-07', week_start: '2026-11-07', amount: 600 },
    { id: 'b', type: 'time', worker_id: 'w1', project_id: 'p1', date: '2026-11-09', week_start: '2026-11-07', amount: 600 },
    { id: 'c', type: 'time', worker_id: 'w1', project_id: 'p1', date: '2026-11-14', week_start: '2026-11-14', amount: 600 },
    { id: 'd', type: 'time', worker_id: 'w1', project_id: 'p2', date: '2026-11-09', amount: 60 },
  ];

  it('groups a Saturday-start project by its own week and keeps Monday weeks without rules', () => {
    const groups = groupQueueRows(khsRows, 'time', (id) => workers[id] ?? '');
    expect(groups.map((group) => [group.key, group.rows.map((row) => row.id)])).toEqual([
      ['time:w1:2026-11-07', ['a', 'b']],
      ['time:w1:2026-11-09', ['d']],
      ['time:w1:2026-11-14', ['c']],
    ]);
  });

  it('filters by the project week, and older Monday links still find the record', () => {
    const ids = (week: string) =>
      filterQueueRows(khsRows, { search: '', worker: '', project: '', week }, labels).map((row) => row.id);
    expect(ids('2026-11-07')).toEqual(['a', 'b']);
    expect(ids('2026-11-09')).toEqual(['b', 'c', 'd']);
  });
});
