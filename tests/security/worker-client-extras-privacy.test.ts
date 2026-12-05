import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssignmentExtrasRepository, CrewLeaderRepository } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/**
 * Teams call 2026-12-04, item 23 (Álvaro answers 10 and 11): the client side of every
 * Extra (client per diem, client allowance, a client-only allowance whose worker amount is
 * 0 or empty), client rates, internal cost, margins, owner-entered billing on an expense
 * and other people's pay never reach a worker or a crew leader. A client-only allowance is
 * not even named to the worker ("he must not know about it").
 *
 * The test walks the real page data (My Pay, Expenses, Hours, Reports), the expense list
 * and detail projections and the worker statement snapshot for the worker and for a crew
 * leader with a crew member, and fails on any money/rate/commercial key outside the
 * worker's own receipts and refunds, and on any of the distinctive client-side values.
 *
 * Named exception (answer 6 of 2026-12-04, plan 02 §12.1-12.3): the worker sees HIS OWN
 * extras as quantity x worker unit = total in HIS PAY CURRENCY. Those three keys
 * (`unitMinor`, `amountMinor`, `payCurrency`) are allowed on his own extras rows only; the
 * client amounts, client-only items, the project currency and hourly pay stay absent.
 */
const openPortalRepository = vi.fn();
vi.mock('$lib/server/portal-repository', () => ({ openPortalRepository }));
vi.mock('$lib/server/mail-directory', () => ({ listMailboxAccounts: vi.fn(() => []) }));

const { sectionLoad } = await import('../../apps/portal/src/routes/app/[section]/section-load.ts');
const { buildWorkerStatementSnapshot } =
  await import('../../apps/portal/src/routes/app/api/worker-statement/worker-statement-api.ts');
const { OWN_REFUND_MONEY_KEYS, ownPayView } =
  await import('../../apps/portal/src/lib/server/worker-pay-visibility.ts');

const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  openPortalRepository.mockReset();
  for (const value of fixtures.splice(0)) closeB5LifecycleSecurityFixture(value);
});

// Distinctive markers: each must never appear in anything a worker or chief receives.
const CLIENT_RATE = '6173'; // client hourly rate
const COST_RATE = '1489'; // internal cost
const PAY_RATE = '2357'; // the worker's own pay rate (hidden from him too: rate = pay / hours)
const PER_DIEM_CLIENT = '7171';
// The worker's own per diem: shown to him (answer 6), only on his own extras rows.
const PER_DIEM_WORKER = '3131';
const PER_DIEM_WORKER_TOTAL = '6262'; // 2 days x 31.31
const HOURS_PAY = '37712'; // 16 h x 23.57: pay for hours stays hidden (rule of 2026-11-29)
const PAY_TOTAL = '43974'; // hours pay + per diem: a pay total stays hidden
const ALLOWANCE_CLIENT = '8282'; // client-only safety allowance, worker amount empty
const HOTEL_CLIENT = '9393'; // client-only hotel-type allowance of the crew member, worker 0
const CREW_PAY_RATE = '2719'; // the crew member's pay
const OWNER_BILLING = '45454'; // owner-entered client billing amount on an expense
const OWNER_MARKUP = '1717'; // markup basis points on that expense
const SECRETS = [
  CLIENT_RATE,
  COST_RATE,
  PAY_RATE,
  HOURS_PAY,
  PAY_TOTAL,
  PER_DIEM_CLIENT,
  ALLOWANCE_CLIENT,
  HOTEL_CLIENT,
  CREW_PAY_RATE,
  OWNER_BILLING,
  OWNER_MARKUP,
];

const COMMERCIAL_KEY =
  /rate|minor|margin|cost|markup|billing|treatment|invoice|recovery|bps|estimat|tax/iu;
// The worker's own receipt amount and refunds; the statement keeps "0" placeholders.
const OWN_KEYS = new Set<string>([
  ...OWN_REFUND_MONEY_KEYS,
  'amount_minor',
  // Plan 02 section 11: the unit of the worker's own receipt (amount_minor = quantity x unit).
  'unit_amount_minor',
  'reimbursement_amount_minor',
  'reimbursementMinor',
]);
const SNAPSHOT_PLACEHOLDERS = new Set([
  'estimatedApprovedMinor',
  'estimatedPendingMinor',
  'amountMinor',
  'paidAmountMinor',
  'remainingAmountMinor',
]);
// Operational flags whose names merely contain a commercial word.
const OPERATIONAL_KEYS = new Set(['correction_locked', 'payRateHidden']);
// Answer 6 of 2026-12-04: the money of his OWN extras, on his own extras rows only (My Pay
// `pay.extras`, statement `ownExtras`, the expense form's `ownUnitPrices` prefill).
const OWN_EXTRA_MONEY = /\.(?:extras|ownExtras|ownUnitPrices)\[\d+\]\.(?:unitMinor|amountMinor|payCurrency)$/u;
// Where the worker's own per diem amounts may appear (as whole numbers).
const OWN_EXTRA_VALUES = new Set([PER_DIEM_WORKER, PER_DIEM_WORKER_TOTAL]);

function commercialKeys(value: unknown, path = '$'): string[] {
  if (Array.isArray(value))
    return value.flatMap((item, index) => commercialKeys(item, `${path}[${index}]`));
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => [
    ...(COMMERCIAL_KEY.test(key) &&
    !OWN_EXTRA_MONEY.test(`${path}.${key}`) &&
    !OWN_KEYS.has(key) &&
    !OPERATIONAL_KEYS.has(key) &&
    !(SNAPSHOT_PLACEHOLDERS.has(key) && child === '0')
      ? [`${path}.${key}`]
      : []),
    ...commercialKeys(child, `${path}.${key}`),
  ]);
}

/**
 * Leaf values holding a secret as a whole number (number, numeric string or formatted
 * money such as "71.71"). Ids and timestamps are random hex/dates, so a plain substring
 * search would match by chance.
 */
function secretValues(value: unknown, path = '$'): string[] {
  if (Array.isArray(value))
    return value.flatMap((item, index) => secretValues(item, `${path}[${index}]`));
  if (value && typeof value === 'object')
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
      secretValues(child, `${path}.${key}`),
    );
  if (typeof value !== 'number' && typeof value !== 'string') return [];
  const digits = String(value).replace(/[\s.,]/gu, '');
  if (!/^-?\d+$/u.test(digits)) return [];
  const own = OWN_EXTRA_MONEY.test(path);
  return [...SECRETS, ...OWN_EXTRA_VALUES]
    .filter((secret) => !(own && OWN_EXTRA_VALUES.has(secret)))
    .filter((secret) => digits.replace(/^-/u, '') === secret)
    .map((secret) => `${path}=${secret}`);
}

function expectNoClientSide(label: string, value: unknown) {
  const data = JSON.parse(JSON.stringify(value)) as unknown;
  expect({ label, keys: commercialKeys(data) }).toEqual({ label, keys: [] });
  expect({ label, values: secretValues(data) }).toEqual({ label, values: [] });
}

const DAYS = ['2026-08-04', '2026-08-05'];

function seeded(options: { payCurrency?: 'USD' } = {}) {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'item23');
  const finance = stepUpB5Principal(base.sqlite, base.finance, 'item23');
  // The worker is also the crew leader of a crew member (the outsider, assigned here).
  const worker = stepUpB5Principal(base.sqlite, base.worker, 'item23');
  const crewMemberId = base.outsider.userId;
  base.repository.assignWorker(owner, {
    projectId: base.project.id,
    workerId: crewMemberId,
    startsOn: '2026-01-01',
  });
  const crewMember = stepUpB5Principal(
    base.sqlite,
    base.repository.principalFor(crewMemberId),
    'item23',
  );
  // Answer 6 / plan 02 §1: the worker may be paid in another currency than the project's.
  if (options.payCurrency)
    base.sqlite
      .prepare('UPDATE project_member SET pay_currency=? WHERE project_id=? AND user_id=?')
      .run(options.payCurrency, base.project.id, worker.userId);
  for (const [workerId, pay] of [
    [worker.userId, PAY_RATE],
    [crewMemberId, CREW_PAY_RATE],
  ] as const) {
    const payCurrency = workerId === worker.userId ? (options.payCurrency ?? 'EUR') : 'EUR';
    base.v3.createClientLaborRate(finance, {
      projectId: base.project.id,
      workerId,
      currency: 'EUR',
      hourlyRateMinor: BigInt(CLIENT_RATE),
      rateBasis: 'hourly',
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-01-01',
    });
    base.v3.createInternalCostRule(finance, {
      workerId,
      projectId: base.project.id,
      currency: payCurrency,
      hourlyRateMinor: BigInt(COST_RATE),
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-01-01',
    });
    base.v3.createCompensationRule(finance, {
      workerId,
      projectId: base.project.id,
      currency: payCurrency,
      ruleType: 'Hourly',
      rateMinor: BigInt(pay),
      overtimeMethod: 'NONE',
      travelMethod: 'BASE',
      effectiveFrom: '2026-01-01',
    });
  }
  const memberId = (userId: string) =>
    (
      base.sqlite
        .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
        .get(base.project.id, userId) as { id: string }
    ).id;
  const extras = new AssignmentExtrasRepository(base.sqlite);
  // Worker: per diem on both sides, safety allowance billed to the client only (empty).
  extras.set(owner, {
    projectMemberId: memberId(worker.userId),
    expectedVersion: 0,
    perDiemClientMinor: PER_DIEM_CLIENT,
    perDiemWorkerMinor: PER_DIEM_WORKER,
    allowanceBasis: 'day',
    allowanceClientMinor: ALLOWANCE_CLIENT,
    allowanceWorkerMinor: null,
  });
  // Crew member: a client-only allowance whose worker amount is an explicit 0.
  extras.set(owner, {
    projectMemberId: memberId(crewMemberId),
    expectedVersion: 0,
    allowanceBasis: 'day',
    allowanceClientMinor: HOTEL_CLIENT,
    allowanceWorkerMinor: '0',
  });
  for (const day of DAYS) {
    const row = base.repository.createTimeEntry(worker, {
      projectId: base.project.id,
      workDate: day,
      category: 'regular',
      minutes: 480,
      summary: `Commissioning ${day}`,
    });
    base.repository.submitTime(worker, row.id, row.version);
    base.repository.operationalApproveTime(base.manager, row.id, 'approved');
    base.repository.financeApproveTime(finance, row.id, true);
  }
  const crew = new CrewLeaderRepository(base.sqlite);
  crew.grant(owner, {
    projectId: base.project.id,
    chiefUserId: worker.userId,
    workerUserId: crewMemberId,
    startsOn: '2026-01-01',
  });
  for (const [index, day] of DAYS.entries()) {
    const shift = crew.createBatch(worker, {
      projectId: base.project.id,
      workerIds: [crewMemberId],
      requestId: `item23-crew-shift-request-000${index}`,
      workDate: day,
      category: 'regular',
      minutes: 480,
      summary: `Crew work ${day}`,
    }).created[0]!;
    base.repository.submitTime(crewMember, shift.id, shift.version);
    base.repository.operationalApproveTime(base.manager, shift.id, 'approved');
    base.repository.financeApproveTime(finance, shift.id, true);
  }
  // The chief records an expense for the crew member (he may see that one, no refund data).
  const crewExpense = base.repository.createExpense(
    worker,
    {
      projectId: base.project.id,
      spentOn: DAYS[1]!,
      vendor: 'Crew parking',
      category: 'parking',
      description: 'Parking for the crew',
      currency: 'EUR',
      amountMinor: 1250n,
      whoPaid: 'worker',
      receiptRequired: false,
    },
    crewMemberId,
    'item23-crew-expense-request-0001',
  );
  // The worker's own receipt: its amount and refund stay visible to him.
  const own = base.repository.createExpense(worker, {
    projectId: base.project.id,
    spentOn: DAYS[0]!,
    vendor: 'Fuel station',
    category: 'fuel',
    description: 'Own fuel',
    currency: 'EUR',
    amountMinor: 1999n,
    whoPaid: 'worker',
    receiptRequired: false,
  });
  // The gap noted in item 23: the owner enters a client charge under the worker's name
  // (J&A paid it) and the commercial side marks it billable with a markup.
  const ownerEntered = base.repository.createExpense(
    owner,
    {
      projectId: base.project.id,
      spentOn: DAYS[1]!,
      vendor: 'Hotel Central',
      category: 'lodging',
      description: 'Hotel billed to the client',
      currency: 'EUR',
      amountMinor: 40000n,
      whoPaid: 'company',
      receiptRequired: false,
    },
    worker.userId,
    'item23-owner-expense-request-0001',
  );
  base.sqlite
    .prepare(
      `UPDATE expense SET expense_policy_required=0,approval_state='approved',
         client_treatment='reimbursable',billing_treatment='reimbursable_with_markup',
         markup_bps=?,billing_amount_minor=?,commercial_classification_state='classified'
       WHERE id=?`,
    )
    .run(Number(OWNER_MARKUP), Number(OWNER_BILLING), ownerEntered.id);
  base.sqlite
    .prepare("UPDATE expense SET expense_policy_required=0,approval_state='approved' WHERE id=?")
    .run(own.id);
  return { base, owner, finance, worker, crewMember, crewExpense, own, ownerEntered };
}

async function page(
  value: ReturnType<typeof seeded>,
  principal: ReturnType<typeof seeded>['worker'],
  section: string,
  query = '',
) {
  openPortalRepository.mockReturnValue({
    sqlite: {
      prepare: value.base.sqlite.prepare.bind(value.base.sqlite),
      exec: value.base.sqlite.exec.bind(value.base.sqlite),
      close: vi.fn(),
    },
    principal,
    repository: value.base.repository,
    v3: value.base.v3,
  });
  return sectionLoad({
    locals: {
      user: { id: principal.userId, role: principal.role, status: 'active' },
      session: { id: principal.sessionId },
    },
    params: { section },
    url: new URL(`http://localhost/j-aautomation/app/${section}${query}`),
  } as never);
}

describe('item 23: no client-side amount reaches a worker or crew leader', () => {
  it('the owner side really holds every client amount the worker must not see', () => {
    const value = seeded();
    const { base, finance, worker } = value;
    const dryRunRule = base.repository.createBillingRule(finance, {
      projectId: base.project.id,
      legalEntityId: base.repository.createLegalEntity(value.owner, {
        code: 'IT23',
        legalName: 'Item 23 issuer',
        currency: 'EUR',
        billingAddress: 'Test address',
        companyIdentifiers: 'ITEM23',
      }).id,
      streamType: 'labor',
      includeExpenses: false,
      cadenceType: 'custom',
      currency: 'EUR',
      effectiveFrom: '2026-01-01',
    });
    const dryRun = base.repository.invoiceDraftDryRun(
      finance,
      dryRunRule.id,
      '2026-08-01',
      '2026-08-31',
    );
    const invoiceJson = JSON.stringify(dryRun);
    // Client per diem and both client-only allowances are on the client invoice.
    for (const secret of [PER_DIEM_CLIENT, ALLOWANCE_CLIENT, HOTEL_CLIENT])
      expect(invoiceJson).toContain(secret);
    // Unfiltered repository pay (owner side) carries the worker per diem amount.
    const full = base.v3.workerPay(worker, '2026-08-01', '2026-08-31');
    expect(JSON.stringify(full)).toContain(PER_DIEM_WORKER);
    // The detectors below really fire on the unfiltered owner-side data.
    expect(commercialKeys(full)).not.toEqual([]);
    expect(secretValues(full)).not.toEqual([]);
    expect(secretValues(dryRun)).not.toEqual([]);
  });

  it('My Pay shows his own per diem as days x his unit and never names a client-only allowance', async () => {
    const value = seeded();
    for (const principal of [value.worker, value.crewMember]) {
      const data = (await page(
        value,
        principal,
        'pay',
        '?start=2026-08-01&end=2026-08-31',
      )) as Record<string, unknown> & {
        pay: { extras?: Array<Record<string, unknown>>; approvedMinutes: number };
      };
      expectNoClientSide(`pay:${principal.userId}`, data);
      expect(data.pay.approvedMinutes).toBe(960);
      // Answer 10: a worker amount of 0/empty is never shown, not even as a kind.
      expect(JSON.stringify(data)).not.toMatch(/allowance/iu);
      // Key snapshot of what an extra may carry (R1: the worker item's kind; its own name
      // only for an 'other' item; answer 6: his own unit, total and pay currency). Never a
      // `rateMinor`, a project `currency` or a client key.
      for (const extra of data.pay.extras ?? [])
        expect(
          Object.keys(extra).every((key) =>
            [
              'amountMinor',
              'basis',
              'itemKind',
              'itemName',
              'kind',
              'payCurrency',
              'projectId',
              'state',
              'unitMinor',
              'units',
            ].includes(key),
          ),
          Object.keys(extra).join(','),
        ).toBe(true);
    }
    const workerPay = (await page(
      value,
      value.worker,
      'pay',
      '?start=2026-08-01&end=2026-08-31',
    )) as { pay: { extras: unknown[] }; payExpenses: Array<{ id: string }> };
    // Answer 6: "Per diem · 2 days x 31.31 EUR = 62.62 EUR" (EUR is his pay currency here).
    expect(workerPay.pay.extras).toEqual([
      {
        projectId: value.base.project.id,
        state: 'approved',
        kind: 'per_diem',
        itemKind: 'per_diem',
        basis: 'day',
        units: 2,
        unitMinor: PER_DIEM_WORKER,
        amountMinor: PER_DIEM_WORKER_TOTAL,
        payCurrency: 'EUR',
      },
    ]);
    // The owner-entered J&A-paid charge is no refund owed to the worker.
    expect(workerPay.payExpenses.map((row) => row.id)).toEqual([value.own.id]);
    const crewPay = (await page(
      value,
      value.crewMember,
      'pay',
      '?start=2026-08-01&end=2026-08-31',
    )) as { pay: { extras?: unknown[] } };
    expect(crewPay.pay.extras ?? []).toEqual([]);
  });

  it('the worker statement snapshot carries no client side', () => {
    const value = seeded();
    for (const principal of [value.worker, value.crewMember]) {
      const snapshot = buildWorkerStatementSnapshot(
        {
          principal,
          sqlite: value.base.sqlite,
          v3: value.base.v3,
          repository: value.base.repository,
        } as never,
        { id: principal.userId, name: 'Worker' },
        '2026-08-01',
        '2026-08-31',
      );
      expectNoClientSide(`statement:${principal.userId}`, snapshot);
      expect(JSON.stringify(snapshot)).not.toMatch(/allowance/iu);
    }
    // His own per diem is on his statement as days x unit = total; the crew member has none.
    const own = buildWorkerStatementSnapshot(
      {
        principal: value.worker,
        sqlite: value.base.sqlite,
        v3: value.base.v3,
        repository: value.base.repository,
      } as never,
      { id: value.worker.userId, name: 'Worker' },
      '2026-08-01',
      '2026-08-31',
    );
    expect(own.ownExtras).toEqual([
      {
        projectId: value.base.project.id,
        state: 'approved',
        line: 'Per diem · 2 days x 31.31 EUR = 62.62 EUR',
        basis: 'day',
        units: 2,
        unitMinor: PER_DIEM_WORKER,
        amountMinor: PER_DIEM_WORKER_TOTAL,
        payCurrency: 'EUR',
      },
    ]);
    const crew = buildWorkerStatementSnapshot(
      {
        principal: value.crewMember,
        sqlite: value.base.sqlite,
        v3: value.base.v3,
        repository: value.base.repository,
      } as never,
      { id: value.crewMember.userId, name: 'Worker' },
      '2026-08-01',
      '2026-08-31',
    );
    expect(crew).not.toHaveProperty('ownExtras');
  });

  it('Expenses, Hours and Reports page data of the worker / crew leader carry no client side', async () => {
    const value = seeded();
    for (const principal of [value.worker, value.crewMember])
      for (const section of ['expenses', 'time', 'reports'])
        expectNoClientSide(
          `${section}:${principal.userId}`,
          await page(value, principal, section, '?week=2026-08-03&weeks=520'),
        );
  });

  it('expense list and detail projections: own receipts only, no billing, no crew refunds', () => {
    const value = seeded();
    const { base, worker, crewMember, crewExpense, own, ownerEntered } = value;
    const list = base.repository.listExpensesForScope(worker) as Array<Record<string, unknown>>;
    expectNoClientSide('list:chief', list);
    const byId = new Map(list.map((row) => [String(row.id), row]));
    // Key snapshot of the worker's own expense row.
    expect(Object.keys(byId.get(own.id)!).sort()).toMatchInlineSnapshot(`
      [
        "active_correction_id",
        "amount_minor",
        "approval_state",
        "category",
        "client_name",
        "correction_linked",
        "correction_locked",
        "crew_recorded",
        "crew_recorded_by_user_id",
        "currency",
        "description",
        "expected_reimbursement_on",
        "id",
        "linked_pair_time_id",
        "linked_pair_time_state",
        "linked_pair_time_version",
        "occurred_time_local",
        "payment_method",
        "project_id",
        "project_name",
        "project_number",
        "quantity",
        "receipt_document_id",
        "receipt_required",
        "reimbursed_at",
        "reimbursement_amount_minor",
        "reimbursement_reference",
        "reimbursement_state",
        "shared_receipt_allocated",
        "spent_on",
        "time_entry_id",
        "unit_amount_minor",
        "vendor",
        "version",
        "who_paid",
        "worker_id",
        "worker_name",
      ]
    `);
    // The owner-entered client charge is listed under the worker's name (item 23 gap):
    // receipt amount, vendor and description only; never the billing amount or markup.
    expect(byId.get(ownerEntered.id)).toMatchObject({
      amount_minor: 40000,
      who_paid: 'company_direct',
      vendor: 'Hotel Central',
    });
    // The crew member's expense the chief recorded: no refund data of another person.
    const crewRow = byId.get(crewExpense.id)!;
    for (const key of [
      'reimbursement_state',
      'reimbursement_amount_minor',
      'expected_reimbursement_on',
      'reimbursed_at',
      'reimbursement_reference',
    ])
      expect(crewRow).not.toHaveProperty(key);
    expectNoClientSide('detail:own', base.repository.expenseDetail(worker, own.id));
    expectNoClientSide(
      'detail:ownerEntered',
      base.repository.expenseDetail(worker, ownerEntered.id),
    );
    const chiefDetail = base.repository.expenseDetail(worker, crewExpense.id);
    expectNoClientSide('detail:chief-crew', chiefDetail);
    expect(chiefDetail).not.toHaveProperty('reimbursement_amount_minor');
    expectNoClientSide('list:crew', base.repository.listExpensesForScope(crewMember));
    // Hours rows the chief reads for his crew carry no pay or client rate either.
    expectNoClientSide('time:chief', base.repository.listTimeForScope(worker));
  });
});

describe('N4 (plan 00 §5.3, plan 02 §12.2): extras rows on worker surfaces', () => {
  it('a client-only allowance (worker amount empty or 0) builds no row and no day count upstream', () => {
    const value = seeded();
    // Unfiltered owner-side workerPay: addUnit already skips worker NULL and worker 0.
    for (const principal of [value.worker, value.crewMember]) {
      const full = value.base.v3.workerPay(principal, '2026-08-01', '2026-08-31') as {
        extras?: Array<{ kind: string; units: number }>;
      };
      expect(
        (full.extras ?? []).filter((row) => row.kind === 'allowance'),
        `allowance rows for ${principal.userId}`,
      ).toEqual([]);
    }
    // Worker NULL allowance: only the per diem counts the two days.
    const workerFull = value.base.v3.workerPay(value.worker, '2026-08-01', '2026-08-31') as {
      extras: Array<{ kind: string; units: number }>;
    };
    expect(workerFull.extras.map((row) => [row.kind, row.units])).toEqual([['per_diem', 2]]);
    // Worker 0 allowance and no per diem: nothing at all.
    const crewFull = value.base.v3.workerPay(value.crewMember, '2026-08-01', '2026-08-31') as {
      extras?: unknown[];
    };
    expect(crewFull.extras ?? []).toEqual([]);
  });

  it('no extras row, unit count or project currency in any worker payload for client-only items', async () => {
    const value = seeded();
    // Crew member: only a client-only allowance with worker 0 -> no extras, on every surface.
    const crewPay = (await page(
      value,
      value.crewMember,
      'pay',
      '?start=2026-08-01&end=2026-08-31',
    )) as { pay: Record<string, unknown> };
    expect(crewPay.pay.extras ?? []).toEqual([]);
    for (const principal of [value.worker, value.crewMember]) {
      const surfaces: Array<[string, unknown]> = [
        ['pay', await page(value, principal, 'pay', '?start=2026-08-01&end=2026-08-31')],
        ['expenses', await page(value, principal, 'expenses', '?week=2026-08-03&weeks=520')],
        ['reports', await page(value, principal, 'reports', '?week=2026-08-03&weeks=520')],
        [
          'statement',
          buildWorkerStatementSnapshot(
            {
              principal,
              sqlite: value.base.sqlite,
              v3: value.base.v3,
              repository: value.base.repository,
            } as never,
            { id: principal.userId, name: 'Worker' },
            '2026-08-01',
            '2026-08-31',
          ),
        ],
      ];
      for (const [label, data] of surfaces) {
        const json = JSON.stringify(data);
        expect(json, `${label}:${principal.userId}`).not.toMatch(/allowance/iu);
        expect(json, `${label}:${principal.userId}`).not.toContain(ALLOWANCE_CLIENT);
        expect(json, `${label}:${principal.userId}`).not.toContain(HOTEL_CLIENT);
      }
    }
  });

  it('the own per diem row carries days x his unit = total in his pay currency, no project currency key', async () => {
    const value = seeded();
    const data = (await page(value, value.worker, 'pay', '?start=2026-08-01&end=2026-08-31')) as {
      pay: { extras: Array<Record<string, unknown>> };
    };
    expect(data.pay.extras).toHaveLength(1);
    const [row] = data.pay.extras;
    expect(row).toEqual({
      projectId: value.base.project.id,
      state: 'approved',
      kind: 'per_diem',
      // R1 named items: the worker half's own kind.
      itemKind: 'per_diem',
      basis: 'day',
      units: 2,
      // Answer 6 of 2026-12-04: his own unit and total, labelled with his pay currency.
      unitMinor: PER_DIEM_WORKER,
      amountMinor: PER_DIEM_WORKER_TOTAL,
      payCurrency: 'EUR',
    });
    // `currency` (read as the project currency) and `rateMinor` (the hourly-pay name) stay out.
    expect(row).not.toHaveProperty('currency');
    expect(row).not.toHaveProperty('rateMinor');
  });

  it('ownPayView keeps his own unit x days in his pay currency and drops currency, rate and client keys', () => {
    const base = { projectId: 'p1', state: 'approved', kind: 'per_diem', basis: 'day', units: 3 };
    const view = ownPayView({
      currency: 'USD',
      projectIds: ['p1'],
      approvedMinutes: 0,
      pendingMinutes: 0,
      approvedReimbursementMinor: '0',
      pendingReimbursementMinor: '0',
      extras: [
        {
          ...base,
          currency: 'EUR',
          rateMinor: '4000',
          unitMinor: '4000',
          amountMinor: '12000',
          payCurrency: 'USD',
          clientUnitMinor: '5000',
          clientAmountMinor: '15000',
          projectCurrency: 'EUR',
        },
        // Money that does not add up (or has no pay currency) is not shown: count only.
        { ...base, unitMinor: '4000', amountMinor: '99999', payCurrency: 'USD' },
        { ...base, unitMinor: '4000', amountMinor: '12000' },
        // A worker unit of 0 is a client-only item: no row at all.
        { ...base, kind: 'allowance', unitMinor: '0', amountMinor: '0', payCurrency: 'USD' },
      ],
    });
    expect(view.extras).toEqual([
      { ...base, unitMinor: '4000', amountMinor: '12000', payCurrency: 'USD' },
      base,
      base,
    ]);
  });
});

describe('R1 named extras: a client-only item never reaches a worker payload', () => {
  const HOTEL_ONLY = '6464'; // hotel allowance billed to the client, worker amount empty
  const BONUS_ONLY = '5353'; // own-named item billed to the client, worker amount empty
  const SAFETY_ONLY = '4242'; // safety allowance billed to the client, worker 0

  function named() {
    const value = seeded();
    const member = (
      value.base.sqlite
        .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
        .get(value.base.project.id, value.worker.userId) as { id: string }
    ).id;
    new AssignmentExtrasRepository(value.base.sqlite).set(value.owner, {
      projectMemberId: member,
      expectedVersion: 1,
      items: [
        {
          kind: 'per_diem',
          counted: 'day',
          clientUnitMinor: PER_DIEM_CLIENT,
          workerUnitMinor: PER_DIEM_WORKER,
          replacesCategories: ['meals'],
        },
        { kind: 'hotel', counted: 'day', clientUnitMinor: HOTEL_ONLY, workerUnitMinor: null },
        {
          kind: 'other',
          name: 'Danger bonus',
          counted: 'month',
          clientUnitMinor: BONUS_ONLY,
          workerUnitMinor: '',
          invoiceText: 'Danger bonus (client)',
        },
        { kind: 'safety', counted: 'day', clientUnitMinor: SAFETY_ONLY, workerUnitMinor: '0' },
      ],
    });
    return value;
  }

  it('the owner side bills every item; the worker side has only the per diem', () => {
    const value = named();
    const full = value.base.v3.workerPay(value.worker, '2026-08-01', '2026-08-31') as {
      extras: Array<Record<string, unknown>>;
    };
    expect(full.extras.map((row) => [row.itemKind, row.units])).toEqual([['per_diem', 2]]);
    const json = JSON.stringify(full);
    for (const hidden of [HOTEL_ONLY, BONUS_ONLY, SAFETY_ONLY, 'Danger', 'hotel'])
      expect(json).not.toContain(hidden);
  });

  it('no row, name, count or client amount of a client-only item on any worker surface', async () => {
    const value = named();
    const surfaces: Array<[string, unknown]> = [
      ['pay', await page(value, value.worker, 'pay', '?start=2026-08-01&end=2026-08-31')],
      ['expenses', await page(value, value.worker, 'expenses', '?week=2026-08-03&weeks=520')],
      ['reports', await page(value, value.worker, 'reports', '?week=2026-08-03&weeks=520')],
      [
        'statement',
        buildWorkerStatementSnapshot(
          {
            principal: value.worker,
            sqlite: value.base.sqlite,
            v3: value.base.v3,
            repository: value.base.repository,
          } as never,
          { id: value.worker.userId, name: 'Worker' },
          '2026-08-01',
          '2026-08-31',
        ),
      ],
    ];
    for (const [label, data] of surfaces) {
      const json = JSON.stringify(data);
      expect(json, label).not.toMatch(/hotel allowance|danger|allowance/iu);
      expect(json, label).not.toMatch(/"itemKind":"(hotel|other|safety)"/u);
      for (const hidden of [HOTEL_ONLY, BONUS_ONLY, SAFETY_ONLY]) expect(json, label).not.toContain(hidden);
      expectNoClientSide(`${label}:named`, data);
    }
    const pay = surfaces[0]![1] as { pay: { extras: Array<Record<string, unknown>> } };
    expect(pay.pay.extras).toEqual([
      expect.objectContaining({
        kind: 'per_diem',
        itemKind: 'per_diem',
        units: 2,
        unitMinor: PER_DIEM_WORKER,
        amountMinor: PER_DIEM_WORKER_TOTAL,
        payCurrency: 'EUR',
      }),
    ]);
  });
});

describe('answer 6 of 2026-12-04: own extras in HIS pay currency, never the project currency', () => {
  const MEALS_WORKER = '2121'; // his own meals unit, counted by quantity
  const MEALS_CLIENT = '2929'; // the client's meals unit: never his

  function paidInUsd() {
    const value = seeded({ payCurrency: 'USD' });
    const member = (
      value.base.sqlite
        .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
        .get(value.base.project.id, value.worker.userId) as { id: string }
    ).id;
    new AssignmentExtrasRepository(value.base.sqlite).set(value.owner, {
      projectMemberId: member,
      expectedVersion: 1,
      items: [
        {
          kind: 'per_diem',
          counted: 'day',
          clientUnitMinor: PER_DIEM_CLIENT,
          workerUnitMinor: PER_DIEM_WORKER,
        },
        {
          kind: 'meals',
          counted: 'quantity',
          clientUnitMinor: MEALS_CLIENT,
          workerUnitMinor: MEALS_WORKER,
          replacesCategories: ['meals'],
        },
        { kind: 'hotel', counted: 'day', clientUnitMinor: HOTEL_CLIENT, workerUnitMinor: '0' },
      ],
    });
    return value;
  }

  it('My Pay: "Per diem · 2 days x 31.31 USD = 62.62 USD"; no EUR, no client amount, no hours pay', async () => {
    const value = paidInUsd();
    const data = (await page(value, value.worker, 'pay', '?start=2026-08-01&end=2026-08-31')) as {
      pay: { extras: Array<Record<string, unknown>> };
    };
    expect(data.pay.extras).toEqual([
      {
        projectId: value.base.project.id,
        state: 'approved',
        kind: 'per_diem',
        itemKind: 'per_diem',
        basis: 'day',
        units: 2,
        unitMinor: PER_DIEM_WORKER,
        amountMinor: PER_DIEM_WORKER_TOTAL,
        payCurrency: 'USD',
      },
    ]);
    // The project currency never labels his extras; client-only items leave no trace.
    expect(JSON.stringify(data.pay.extras)).not.toContain('EUR');
    // ("Hotel Central" is the vendor of an owner-entered expense; the item never appears.)
    expect(JSON.stringify(data)).not.toMatch(/"itemKind":"hotel"|hotel allowance/iu);
    for (const hidden of [MEALS_CLIENT, PER_DIEM_CLIENT, HOTEL_CLIENT])
      expect(JSON.stringify(data)).not.toContain(hidden);
    expectNoClientSide('pay:usd', data);
  });

  it('statement: the same line in USD; the CSV/PDF source carry it, nothing from the client side', () => {
    const value = paidInUsd();
    for (const locale of ['en', 'es', 'pt'] as const) {
      const snapshot = buildWorkerStatementSnapshot(
        {
          principal: value.worker,
          sqlite: value.base.sqlite,
          v3: value.base.v3,
          repository: value.base.repository,
        } as never,
        { id: value.worker.userId, name: 'Worker' },
        '2026-08-01',
        '2026-08-31',
        locale,
      );
      expectNoClientSide(`statement:usd:${locale}`, snapshot);
      expect(snapshot.ownExtras?.map((row) => row.line)).toEqual([
        {
          en: 'Per diem · 2 days x 31.31 USD = 62.62 USD',
          es: 'Viáticos · 2 días x 31.31 USD = 62.62 USD',
          pt: 'Diária · 2 dias x 31.31 USD = 62.62 USD',
        }[locale],
      ]);
      expect(JSON.stringify(snapshot.ownExtras)).not.toContain('EUR');
    }
  });

  it('expense form: "Amount each" prefill is his own meals unit in USD, never the client unit', async () => {
    const value = paidInUsd();
    const data = (await page(value, value.worker, 'expenses', '?week=2026-08-03&weeks=520')) as {
      ownUnitPrices: Array<Record<string, unknown>>;
    };
    expect(data.ownUnitPrices).toEqual([
      {
        projectId: value.base.project.id,
        category: 'meals',
        unitMinor: MEALS_WORKER,
        payCurrency: 'USD',
      },
    ]);
    expect(JSON.stringify(data)).not.toContain(MEALS_CLIENT);
    expectNoClientSide('expenses:usd', data);
    // The crew member has no such item: no prefill, and never the worker's price.
    const crew = (await page(value, value.crewMember, 'expenses', '?week=2026-08-03&weeks=520')) as {
      ownUnitPrices: unknown[];
    };
    expect(crew.ownUnitPrices).toEqual([]);
    expect(JSON.stringify(crew)).not.toContain(MEALS_WORKER);
  });
});
