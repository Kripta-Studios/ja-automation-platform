import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import {
  createFieldCapture,
  type CaptureInput,
} from '../../packages/database/src/domains/field-capture/index.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/**
 * Plan 02 section 11 (owner addendum 2026-12-04): the combined capture page gets the same
 * Quantity box as the Expenses form. 4 x 40.00 = 160.00 is stored exactly with its quantity
 * and unit; empty or 1 keeps a single amount; a total that is not quantity x unit is refused.
 */
const openPortalRepository = vi.fn();
vi.mock('$lib/server/portal-repository', () => ({ openPortalRepository }));
const { actions } =
  await import('../../apps/portal/src/routes/app/workflow/capture/+page.server.ts');

const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  openPortalRepository.mockReset();
  for (const value of fixtures.splice(0)) closeB5LifecycleSecurityFixture(value);
});
function fixture() {
  const value = createB5LifecycleSecurityFixture();
  fixtures.push(value);
  return value;
}
function input(projectId: string, key: string): CaptureInput {
  return {
    requestKey: `capture_qty_${key}_1234567890`,
    projectId,
    workDate: '2026-10-11',
    workSummary: 'Crew meals on site.',
    expense: {
      category: 'meals',
      description: 'Meals for the crew',
      currency: 'EUR',
      amountMinor: '16000',
      quantity: 4,
      unitAmountMinor: '4000',
      whoPaid: 'worker',
    },
  };
}
const expenseRow = (sqlite: DatabaseSync, id: string) =>
  sqlite
    .prepare(
      'SELECT CAST(amount_minor AS TEXT) amount_minor,quantity,CAST(unit_amount_minor AS TEXT) unit_amount_minor FROM expense WHERE id=?',
    )
    .get(id);

describe('field capture: expense quantity x unit', () => {
  it('stores 4 x 40.00 = 160.00 with its quantity and unit, and replays identically', () => {
    const value = fixture();
    const worker = stepUpB5Principal(value.sqlite, value.worker, 'capture-qty');
    const request = input(value.project.id, 'a');
    const first = createFieldCapture(value.sqlite, value.repository, worker, request);
    expect(expenseRow(value.sqlite, first.records[0]!.id)).toEqual({
      amount_minor: '16000',
      quantity: 4,
      unit_amount_minor: '4000',
    });
    expect(createFieldCapture(value.sqlite, value.repository, worker, request)).toEqual({
      ...first,
      replayed: true,
    });
  });

  it('refuses a total that is not quantity x unit, or a bad quantity, before any write', () => {
    const value = fixture();
    const worker = stepUpB5Principal(value.sqlite, value.worker, 'capture-qty-bad');
    const request = input(value.project.id, 'b');
    for (const expense of [
      { ...request.expense!, amountMinor: '15000' },
      { ...request.expense!, unitAmountMinor: undefined },
      { ...request.expense!, quantity: undefined },
    ])
      expect(() =>
        createFieldCapture(value.sqlite, value.repository, worker, { ...request, expense }),
      ).toThrow('Expense amount must equal quantity x unit amount');
    for (const quantity of [0, 1000, 1.5])
      expect(() =>
        createFieldCapture(value.sqlite, value.repository, worker, {
          ...request,
          expense: { ...request.expense!, quantity, amountMinor: '4000' },
        }),
      ).toThrow('Expense quantity must be a whole number from 1 to 999');
    expect(value.sqlite.prepare('SELECT count(*) n FROM expense').get()).toMatchObject({ n: 0 });
    expect(value.sqlite.prepare('SELECT count(*) n FROM capture_request').get()).toMatchObject({
      n: 0,
    });
  });

  it('keeps a single amount exactly as before', () => {
    const value = fixture();
    const worker = stepUpB5Principal(value.sqlite, value.worker, 'capture-qty-one');
    const request = input(value.project.id, 'c');
    const { quantity: _q, unitAmountMinor: _u, ...single } = request.expense!;
    const result = createFieldCapture(value.sqlite, value.repository, worker, {
      ...request,
      expense: { ...single, amountMinor: '12000' },
    });
    expect(expenseRow(value.sqlite, result.records[0]!.id)).toEqual({
      amount_minor: '12000',
      quantity: null,
      unit_amount_minor: null,
    });
  });
});

describe('capture page action: the Quantity box', () => {
  function post(value: B5LifecycleSecurityFixture, fields: Record<string, string>) {
    const worker = stepUpB5Principal(
      value.sqlite,
      value.worker,
      `capture-page-${fields.requestKey}`,
    );
    // The action closes its connection; keep the fixture's open for the assertions.
    const sqlite = new Proxy(value.sqlite, {
      get(target, prop) {
        if (prop === 'close') return () => undefined;
        const member = Reflect.get(target, prop, target) as unknown;
        return typeof member === 'function' ? member.bind(target) : member;
      },
    });
    openPortalRepository.mockReturnValue({
      sqlite,
      repository: value.repository,
      principal: worker,
    });
    const form = new FormData();
    for (const [key, field] of Object.entries({
      confirmed: 'yes',
      projectId: value.project.id,
      workDate: '2026-10-11',
      workSummary: 'Crew meals on site.',
      includeExpense: 'on',
      expenseCategory: 'meals',
      expenseDescription: 'Meals for the crew',
      currency: 'EUR',
      whoPaid: 'worker',
      ...fields,
    }))
      form.set(key, field);
    return actions.default!({
      request: new Request('http://localhost/app/workflow/capture', { method: 'POST', body: form }),
      locals: { user: { id: worker.userId } },
    } as never) as Promise<
      Record<string, unknown> & { status?: number; data?: { message?: string } }
    >;
  }
  const created = (result: Record<string, unknown>) =>
    (result.result as { records: Array<{ id: string }> }).records[0]!.id;

  it('stores 4 x 40.00 = 160.00 from "Amount each" and "Quantity"', async () => {
    const value = fixture();
    const result = await post(value, {
      requestKey: 'capture_page_qty_4_123456',
      amount: '40.00',
      quantity: '4',
    });
    expect(result.success).toBe(true);
    expect(expenseRow(value.sqlite, created(result))).toEqual({
      amount_minor: '16000',
      quantity: 4,
      unit_amount_minor: '4000',
    });
  });

  it.each(['', '1'])('quantity "%s" keeps a single amount', async (quantity) => {
    const value = fixture();
    const result = await post(value, {
      requestKey: `capture_page_qty_one_${quantity || 'empty'}_1234`,
      amount: '120,00',
      quantity,
    });
    expect(result.success).toBe(true);
    expect(expenseRow(value.sqlite, created(result))).toEqual({
      amount_minor: '12000',
      quantity: null,
      unit_amount_minor: null,
    });
  });

  it.each(['0', '1000', '1.5', 'four'])(
    'refuses quantity "%s" and saves nothing',
    async (quantity) => {
      const value = fixture();
      const result = await post(value, {
        requestKey: 'capture_page_qty_bad_123456',
        amount: '40.00',
        quantity,
        locale: 'es',
      });
      expect(result.status).toBe(400);
      expect(result.data?.message).toBe('Escribe un número entero entre 1 y 999.');
      expect(value.sqlite.prepare('SELECT count(*) n FROM expense').get()).toMatchObject({ n: 0 });
    },
  );
});
