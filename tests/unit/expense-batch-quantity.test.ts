import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/portal-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/server/portal-repository')>()),
  openPortalRepository: vi.fn(),
}));
vi.mock('@ja/database', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ja/database')>()),
  recordAuditEvent: vi.fn(),
}));

import { openPortalRepository } from '$lib/server/portal-repository';
import { expenseActions } from '../../apps/portal/src/lib/server/actions/expense-actions';
import {
  expenseQuantityNumber,
  expenseQuantityTotalLine,
  expenseQuantityTotalMinor,
} from '../../apps/portal/src/lib/portal/sections/expense-quantity-form';

/**
 * Plan 02 section 11 (owner addendum 2026-12-04): the Quantity box next to the amount in
 * "Add several" (createExpenseBatch) and the weekly table (createExpenseWeek), same rule as
 * the single form: 4 x 40.00 = 160.00 exactly, empty or 1 keeps a single amount.
 */
const projectId = '11111111-1111-4111-8111-111111111111';
let sqlite: DatabaseSync;
const createExpense = vi.fn();

type Result = { status?: number; data?: Record<string, unknown> };
const action = (name: string) =>
  (expenseActions as unknown as Record<string, (event: unknown) => Promise<unknown>>)[name]!;

function batchRequest(rows: Array<{ amount: string; quantity?: string }>): Request {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('currency', 'USD');
  form.set('requestId', 'batch-quantity-000000001');
  form.set('rowCount', String(rows.length));
  rows.forEach((row, index) => {
    form.set(`spentOn_${index}`, '2026-11-18');
    form.set(`category_${index}`, 'meals');
    form.set(`amount_${index}`, row.amount);
    if (row.quantity !== undefined) form.set(`quantity_${index}`, row.quantity);
  });
  return new Request('http://localhost/app/expenses?/createExpenseBatch', {
    method: 'POST',
    body: form,
  });
}
const runBatch = async (request: Request) =>
  (await action('createExpenseBatch')({
    locals: {},
    request,
    params: { section: 'expenses' },
  })) as Result;

function weekRequest(entries: Array<Record<string, unknown>>): Request {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('currency', 'USD');
  form.set('whoPaid', 'worker');
  form.set('weekStart', '2026-11-16');
  form.set('requestId', 'week-quantity-0000000001');
  form.set('entries', JSON.stringify(entries));
  return new Request('http://localhost/app/expenses?/createExpenseWeek', {
    method: 'POST',
    body: form,
  });
}
const runWeek = async (request: Request) =>
  (await action('createExpenseWeek')({
    locals: {},
    request,
    params: { section: 'expenses' },
  })) as Result;

beforeEach(() => {
  vi.clearAllMocks();
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE document(id TEXT, sha256 TEXT, byte_length INTEGER);
    CREATE TABLE project_member(id TEXT, project_id TEXT, user_id TEXT, status TEXT, starts_on TEXT, ends_on TEXT);
    CREATE TABLE assignment_expense_policy(project_member_id TEXT, payer TEXT, category TEXT,
      effective_from TEXT, effective_to TEXT, version INTEGER);
    CREATE TABLE audit_event(actor_id TEXT, action TEXT, details_json TEXT);
  `);
  sqlite
    .prepare("INSERT INTO project_member VALUES('m1',?,'worker-1','active','2026-01-01',NULL)")
    .run(projectId);
  let n = 0;
  createExpense.mockImplementation(() => ({ id: `expense-${++n}`, version: 1 }));
  vi.mocked(openPortalRepository).mockReturnValue({
    principal: { userId: 'worker-1', role: 'worker' },
    sqlite,
    v3: { reserveUpload: vi.fn(), finalizeUpload: vi.fn(), cancelUploadReservation: vi.fn() },
    repository: { createExpense, submitExpense: vi.fn(), removeUnreferencedReceipt: vi.fn() },
  } as unknown as ReturnType<typeof openPortalRepository>);
});

describe('Add several: quantity x amount each', () => {
  it('stores 4 x 40.00 = 160.00 exactly, and single amounts as before', async () => {
    const result = await runBatch(
      batchRequest([
        { amount: '40.00', quantity: '4' },
        { amount: '12.50', quantity: '1' },
        { amount: '7', quantity: '' },
        { amount: '9.99' },
      ]),
    );
    expect(result.status).toBeUndefined();
    expect(createExpense).toHaveBeenCalledTimes(4);
    const inputs = createExpense.mock.calls.map((call) => call[1]);
    expect(inputs[0]).toMatchObject({ amountMinor: 16000n, quantity: 4, unitAmountMinor: 4000n });
    for (const [index, minor] of [
      [1, 1250n],
      [2, 700n],
      [3, 999n],
    ] as const) {
      expect(inputs[index].amountMinor).toBe(minor);
      expect(inputs[index].quantity).toBeUndefined();
      expect(inputs[index].unitAmountMinor).toBeUndefined();
    }
  });

  it.each(['0', '1000', '1.5', 'four'])(
    'refuses quantity %s on its row, saving nothing',
    async (q) => {
      const result = await runBatch(
        batchRequest([{ amount: '10.00' }, { amount: '40.00', quantity: q }]),
      );
      expect(result.status).toBe(400);
      expect(result.data).toMatchObject({
        code: 'EXPENSE_QUANTITY_INVALID',
        batchRow: 1,
        fieldErrors: { quantity_1: ['problem.expense.quantityBad'] },
      });
      expect(createExpense).not.toHaveBeenCalled();
    },
  );
});

describe('Weekly table: quantity x amount each', () => {
  it('stores 4 x 40.00 = 160.00 exactly, and single amounts as before', async () => {
    const result = await runWeek(
      weekRequest([
        {
          spentOn: '2026-11-16',
          amount: '40.00',
          quantity: '4',
          description: 'Meals',
          category: 'meals',
        },
        {
          spentOn: '2026-11-17',
          amount: '40.00',
          quantity: 4,
          description: 'Meals',
          category: 'meals',
        },
        { spentOn: '2026-11-18', amount: '12.50', description: 'Taxi', category: 'meals' },
        {
          spentOn: '2026-11-19',
          amount: '8',
          quantity: '1',
          description: 'Meal',
          category: 'meals',
        },
      ]),
    );
    expect(result.status).toBeUndefined();
    const inputs = createExpense.mock.calls.map((call) => call[1]);
    expect(inputs[0]).toMatchObject({ amountMinor: 16000n, quantity: 4, unitAmountMinor: 4000n });
    expect(inputs[1]).toMatchObject({ amountMinor: 16000n, quantity: 4, unitAmountMinor: 4000n });
    expect(inputs[2].amountMinor).toBe(1250n);
    expect(inputs[2].quantity).toBeUndefined();
    expect(inputs[3].amountMinor).toBe(800n);
    expect(inputs[3].quantity).toBeUndefined();
  });

  it('refuses a quantity over 999, saving nothing', async () => {
    const result = await runWeek(
      weekRequest([
        {
          spentOn: '2026-11-16',
          amount: '40.00',
          quantity: '1000',
          description: 'Meals',
          category: 'meals',
        },
      ]),
    );
    expect(result.status).toBe(400);
    expect(result.data).toMatchObject({ code: 'EXPENSE_WEEK_ROW_INVALID' });
    expect(Object.keys(result.data?.fieldErrors as object)).toContain('quantity_0');
    expect(createExpense).not.toHaveBeenCalled();
  });
});

describe('quantity box helpers (shared by the forms)', () => {
  it('reads the box and gives the exact total line', () => {
    expect(expenseQuantityNumber('')).toBe(1);
    expect(expenseQuantityNumber('4')).toBe(4);
    expect(expenseQuantityNumber('0')).toBe(0);
    expect(expenseQuantityNumber('1000')).toBe(0);
    expect(expenseQuantityTotalMinor('4', '40.00', 'USD')).toBe(16000n);
    // 3 x 0.10 is exactly 0.30 (no floating point).
    expect(expenseQuantityTotalMinor('3', '0.10', 'USD')).toBe(30n);
    expect(expenseQuantityTotalLine('en', '4', '40.00', 'USD')).toMatch(
      /^4 x .*40\.00 = .*160\.00$/u,
    );
    expect(expenseQuantityTotalLine('en', '1', '40.00', 'USD')).toBe('');
  });
});
