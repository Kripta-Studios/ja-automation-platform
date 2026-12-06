import { describe, expect, it } from 'vitest';
import {
  buildTimeOverview,
  overviewEntries,
  overviewFilters,
  overviewPeriod,
  OTHER_KEY,
} from '$lib/server/time-overview';
import { buildExpenseOverview, captureExpenses } from '$lib/server/expense-overview';
import { suggestedOrder } from '$lib/portal/searchable-selects';

const timeRow = (i: number, worker: number, project: number, minutes = 60, state = 'submitted') => ({
  id: `t${i}`,
  worker_id: `w${worker}`,
  worker_name: `Wörker ${String(worker).padStart(3, '0')}`,
  project_id: `p${project}`,
  project_number: `P-${project}`,
  project_name: `Project ${project}`,
  work_date: '2026-11-17',
  category: 'regular',
  minutes,
  approval_state: state,
  rate_minor: 999,
});

describe('hours overview at scale', () => {
  const rows = Array.from({ length: 600 }, (_, i) => timeRow(i, i % 40, i % 25, 30 + (i % 40) * 5));
  const params = new URLSearchParams('view=overview&period=this_week');
  const period = overviewPeriod(params, '2026-11-17');

  it('drills a status subtotal within the active worker and period scope', () => {
    const p = new URLSearchParams('worker=w1&cell=*|*&cellStatus=approved');
    const filters = overviewFilters(p);
    const { entries, workers } = overviewEntries([
      timeRow(1, 1, 1, 60, 'approved'), timeRow(2, 1, 1, 30, 'locked'),
      timeRow(3, 1, 1, 270, 'submitted'), timeRow(4, 2, 1, 240, 'approved'),
    ], filters);
    const data = buildTimeOverview({ entries, workers, filters, period, params: p, today: '2026-11-17' });
    expect(data.total.minutes).toBe(360);
    expect(data.total.by.approved).toBe(90);
    expect(data.drill?.bucket.minutes).toBe(90);
    expect(data.drill?.entries.map((row) => row.id)).toEqual(['t1', 't2']);
  });

  it('sends top rows, top columns + Other and no per-entry list without a drill-down', () => {
    const filters = overviewFilters(params);
    const { entries, workers } = overviewEntries(rows, filters);
    const data = buildTimeOverview({ entries, workers, period, filters, params, today: '2026-11-17' });
    expect(data.rows).toHaveLength(15);
    expect(data.rowCount).toBe(40);
    expect(data.others?.count).toBe(25);
    expect(data.columns).toHaveLength(10);
    expect(data.otherColumn?.count).toBe(15);
    expect(data.drill).toBeNull();
    // Rows sorted by hours, largest first; totals add up.
    expect(data.rows[0]!.bucket.minutes).toBeGreaterThanOrEqual(data.rows[1]!.bucket.minutes);
    const shown = data.rows.reduce((sum, row) => sum + row.bucket.minutes, 0);
    expect(shown + data.others!.bucket.minutes).toBe(data.total.minutes);
    // Operational fields only.
    expect(JSON.stringify(data)).not.toMatch(/rate_minor|999/u);
  });

  it('pages the drill-down and supports the Other column', () => {
    const p = new URLSearchParams(`${params}&cell=*|${OTHER_KEY}&cpage=2`);
    const filters = overviewFilters(p);
    const { entries, workers } = overviewEntries(rows, filters);
    const data = buildTimeOverview({ entries, workers, period, filters, params: p, today: '2026-11-17' });
    expect(data.drill?.page).toBe(2);
    expect(data.drill?.entries.length).toBeLessThanOrEqual(25);
    expect(data.drill?.count).toBe(data.otherColumn?.bucket.entries);
  });

  it('search is accent-insensitive on worker and project', () => {
    const p = new URLSearchParams(`${params}&find=worker 007`);
    const { entries } = overviewEntries(rows, overviewFilters(p));
    expect(new Set(entries.map((entry) => entry.worker_id))).toEqual(new Set(['w7']));
    const q = new URLSearchParams(`${params}&find=p-24`);
    expect(overviewEntries(rows, overviewFilters(q)).entries.every((e) => e.project_id === 'p24')).toBe(true);
  });
});

const expenseRow = (i: number, worker: number, spent = '2026-11-10', state = 'submitted', currency = 'USD') => ({
  id: `e${i}`,
  worker_id: `w${worker}`,
  worker_name: `Person ${worker}`,
  project_id: `p${i % 3}`,
  project_number: `P-${i % 3}`,
  project_name: 'Plant',
  category: i % 2 ? 'meals' : 'fuel',
  vendor: i === 7 ? 'Café Ñandú' : 'Shell',
  spent_on: spent,
  amount_minor: String(1000 + i),
  currency,
  approval_state: state,
});

describe('expenses at scale', () => {
  const rows = Array.from({ length: 300 }, (_, i) => expenseRow(i, i % 60, i % 2 ? '2026-11-10' : '2026-11-12', 'submitted', i % 5 ? 'USD' : 'EUR'));

  it('carries the authorized source description and unit values into the opened expense', () => {
    const source = { ...expenseRow(1, 1), description: 'Hotel nights', version: 3,
      quantity: 5, unit_amount_minor: '2250', amount_minor: '11250', currency: 'USD' };
    const params = new URLSearchParams('open=w1');
    const opened = buildExpenseOverview([source], params, '2026-11-17').open;
    expect(opened?.items[0]).toMatchObject({
      description: 'Hotel nights', version: 3, quantity: 5, unit_amount_minor: '2250',
      amount_minor: '11250', currency: 'USD',
    });
    const hidden = buildExpenseOverview([expenseRow(1, 1)], params, '2026-11-17').open;
    expect(hidden?.items[0]).not.toHaveProperty('unit_amount_minor');
  });

  it('overview aggregates exactly per currency, top 15 groups, one opened group paged', () => {
    const data = buildExpenseOverview(rows, new URLSearchParams('view=overview&open=w1&opage=1'), '2026-11-17');
    expect(data.count).toBe(300);
    const usd = rows.filter((row) => row.currency === 'USD').reduce((sum, row) => sum + BigInt(row.amount_minor), 0n);
    expect(data.sums.find(([currency]) => currency === 'USD')?.[1]).toBe(usd.toString());
    expect(data.groups).toHaveLength(15);
    expect(data.groupCount).toBe(60);
    expect(data.others?.count).toBe(45);
    expect(data.open?.id).toBe('w1');
    expect(data.open?.items.length).toBe(5);
  });

  it('applies the currency and status drilldowns to the same source receipts', () => {
    const source = [
      expenseRow(1, 1, '2026-11-10', 'approved', 'EUR'),
      expenseRow(2, 1, '2026-11-10', 'submitted', 'EUR'),
      expenseRow(3, 1, '2026-11-10', 'approved', 'USD'),
    ];
    const params = new URLSearchParams('currency=eur&status=approved&open=w1');
    const data = buildExpenseOverview(source, params, '2026-11-17');
    expect(data.currency).toBe('EUR');
    expect(data.count).toBe(1);
    expect(data.sums).toEqual([['EUR', String(source[0]!.amount_minor)]]);
    expect(data.open?.items.map(row => row.id)).toEqual(['e1']);
  });
  it('offers bulk selection only for the open filtered group, bounded at 200 rows', () => {
    const many = Array.from({ length: 205 }, (_, i) => expenseRow(i, 1));
    const query = new URLSearchParams('open=w1&opage=2');
    const seen: string[][] = [];
    const select = (items: Record<string, unknown>[], fullGroup: boolean) => {
      seen.push(items.map(row => String(row.id)));
      return { owner: true, rows: [], fullGroup };
    };
    expect(buildExpenseOverview(many, query, '2026-11-17').open?.bulk).toBeUndefined();
    const large = buildExpenseOverview(many, query, '2026-11-17', select);
    expect(large.open?.bulk?.fullGroup).toBe(false);
    expect(seen[0]).toEqual(large.open?.items.map(row => row.id));
    expect(seen[0]).toHaveLength(25);
    query.set('category', 'meals');
    const small = buildExpenseOverview(many, query, '2026-11-17', select);
    expect(small.open?.bulk?.fullGroup).toBe(true);
    expect(new Set(seen[1])).toEqual(new Set(many.filter(row => row.category === 'meals').map(row => row.id)));
  });

  it('search matches vendor without accents and amounts', () => {
    expect(buildExpenseOverview(rows, new URLSearchParams('find=cafe nandu'), '2026-11-17').count).toBe(1);
    expect(buildExpenseOverview(rows, new URLSearchParams('find=10.07'), '2026-11-17').count).toBe(1);
  });

  it('capture keeps only the person’s recent and open items', () => {
    const mine = [
      expenseRow(1, 9, '2026-11-16'),
      expenseRow(2, 9, '2026-06-01', 'approved'),
      expenseRow(3, 9, '2026-05-01', 'draft'),
      expenseRow(4, 8, '2026-11-16'),
    ];
    const result = captureExpenses(mine, { userId: 'w9', createdByMe: null, weeks: 4, today: '2026-11-17' });
    expect(result.records.map((row) => row.id)).toEqual(['e1', 'e3']);
    expect(result.olderCount).toBe(1);
  });

  it("keeps the expense a link opens even when someone else recorded it (Owner's Open record)", () => {
    const rows = [expenseRow(1, 9, '2026-11-16'), expenseRow(2, 8, '2026-08-10', 'approved')];
    const opened = captureExpenses(rows, {
      userId: 'w9',
      createdByMe: null,
      weeks: 4,
      today: '2026-11-17',
      editId: 'e2',
    });
    expect(opened.records.map((row) => row.id)).toEqual(['e1', 'e2']);
    const plain = captureExpenses(rows, { userId: 'w9', createdByMe: null, weeks: 4, today: '2026-11-17' });
    expect(plain.records.map((row) => row.id)).toEqual(['e1']);
  });
});

describe('long pickers', () => {
  it('puts the empty choice, recent picks, then assigned people first', () => {
    const options = [
      { value: '' },
      { value: 'a' },
      { value: 'b', priority: true },
      { value: 'c' },
      { value: 'd' },
    ];
    expect(suggestedOrder(options, ['d'])).toEqual({ order: [0, 4, 2, 1, 3], suggested: 2 });
  });
});
