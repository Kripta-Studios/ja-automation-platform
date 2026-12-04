import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessDeniedError } from '@ja/database';

vi.mock('$lib/server/portal-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/server/portal-repository')>()),
  openPortalRepository: vi.fn(),
}));

import { openPortalRepository } from '$lib/server/portal-repository';
import { expenseActions } from '../../apps/portal/src/lib/server/actions/expense-actions';

/**
 * Review 2026-11-29: the single "Add expense" form always posts the owner's
 * hidden `ensureAssignment` field. The strict expense schema rejected it, so
 * every save returned 400 "Review the highlighted fields" with nothing
 * highlighted (no expense was saved in production from 25 to 29 Nov). This
 * posts the fields the real form renders, as the browser does.
 */
const projectId = '11111111-1111-4111-8111-111111111111';
const reached = new AccessDeniedError('Project assignment access required');

function realFormRequest(action: string, extra: Record<string, string>): Request {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    requestId: '33333333-3333-4333-8333-333333333333',
    workerId: '',
    timeEntryId: '',
    ensureAssignment: '',
    projectId,
    spentOn: '2026-11-27',
    amount: '12.50',
    currency: 'USD',
    category: 'parking',
    vendor: 'Parking',
    description: '',
    paymentMethod: '',
    whoPaid: 'worker',
    ...extra,
  }))
    form.set(key, value);
  return new Request(`http://localhost/app/expenses?/${action}`, { method: 'POST', body: form });
}

const close = vi.fn();
const exec = vi.fn();
const createExpense = vi.fn();
const updateExpense = vi.fn();
const expenseDetail = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  createExpense.mockImplementation(() => {
    throw reached;
  });
  updateExpense.mockImplementation(() => {
    throw reached;
  });
  vi.mocked(openPortalRepository).mockReturnValue({
    principal: { userId: 'worker-1', role: 'worker' },
    sqlite: { close, exec, prepare: () => ({ get: () => undefined, all: () => [] }) },
    v3: {},
    repository: { createExpense, updateExpense, expenseDetail },
  } as unknown as ReturnType<typeof openPortalRepository>);
});

describe('single expense form contract (fields the browser really posts)', () => {
  it.each(['', '1'])(
    'createExpense accepts the hidden ensureAssignment=%j and reaches the repository',
    async (ensureAssignment) => {
      const response = await expenseActions.createExpense({
        request: realFormRequest('createExpense', { ensureAssignment, submitNow: 'on' }),
        params: { section: 'expenses' },
        locals: {},
      } as never);
      expect(JSON.stringify(response)).not.toContain('EXPENSE_FIELDS_INVALID');
      expect(JSON.stringify(response)).not.toContain('EXPENSE_NOT_SAVED');
      expect(createExpense).toHaveBeenCalledOnce();
      const options = createExpense.mock.calls[0]?.[4] as { ensureAssignment?: boolean };
      // Only the owner may ask to extend/create the assignment.
      expect(options?.ensureAssignment).toBe(false);
    },
  );

  it('updateExpense ignores the create-only ensureAssignment field', async () => {
    // Edit mode renders id/version/amountCurrency instead of the create fields.
    const form = new FormData();
    for (const [key, value] of Object.entries({
      ensureAssignment: '',
      id: '44444444-4444-4444-8444-444444444444',
      version: '1',
      spentOn: '2026-11-27',
      amount: '12.50',
      amountCurrency: 'USD',
      category: 'parking',
      vendor: 'Parking',
      description: '',
      paymentMethod: '',
    }))
      form.set(key, value);
    const response = await expenseActions.updateExpense({
      request: new Request('http://localhost/app/expenses?/updateExpense', {
        method: 'POST',
        body: form,
      }),
      params: { section: 'expenses' },
      locals: {},
    } as never);
    expect(JSON.stringify(response)).not.toContain('EXPENSE_FIELDS_INVALID');
    expect(JSON.stringify(response)).not.toContain('EXPENSE_NOT_SAVED');
  });

  it('updateExpense scales the amount by the stored expense currency, not the posted one', async () => {
    vi.mocked(openPortalRepository).mockReturnValue({
      principal: { userId: 'worker-1', role: 'worker' },
      sqlite: { close, exec, prepare: () => ({ get: () => ({ currency: 'JPY' }), all: () => [] }) },
      v3: {},
      repository: { createExpense, updateExpense, expenseDetail },
    } as unknown as ReturnType<typeof openPortalRepository>);
    const form = new FormData();
    for (const [key, value] of Object.entries({
      id: '44444444-4444-4444-8444-444444444444',
      version: '1',
      spentOn: '2026-11-27',
      amount: '1000',
      amountCurrency: 'USD',
      category: 'parking',
      vendor: 'Parking',
      description: '',
      paymentMethod: '',
    }))
      form.set(key, value);
    await expenseActions.updateExpense({
      request: new Request('http://localhost/app/expenses?/updateExpense', {
        method: 'POST',
        body: form,
      }),
      params: { section: 'expenses' },
      locals: {},
    } as never);
    expect(updateExpense).toHaveBeenCalledOnce();
    expect(updateExpense.mock.calls[0]?.[1]).toMatchObject({ amountMinor: 1000n });
  });

  it('a root-level schema failure says "not saved" instead of pointing at unmarked fields', async () => {
    const response = await expenseActions.createExpense({
      request: realFormRequest('createExpense', { unexpectedField: 'x' }),
      params: { section: 'expenses' },
      locals: {},
    } as never);
    expect(response).toMatchObject({
      status: 400,
      data: { code: 'EXPENSE_NOT_SAVED', messageKey: 'problem.expense.notSaved', fieldErrors: {} },
    });
    expect(createExpense).not.toHaveBeenCalled();
  });
});
