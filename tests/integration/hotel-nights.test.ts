import { afterEach, describe, expect, it } from 'vitest';
import {
  AssignmentExpensePolicyRepository,
  AssignmentExtrasRepository,
  assignmentExtrasCheck,
  storeEcbRates,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Owner decision 2026-12-05: the hotel allowance is counted by nights. The worker's hotel
 * claim is "5 nights x 80.00 USD"; the client invoice bills the same 5 nights x the client
 * hotel price (100.00 EUR), even when the hotel item does not list the claim category. On one
 * invoice the owner adds or removes nights with a reason: an added night is billed once, a
 * removed night stays open and the next invoice carries it back.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
const SLOW = 240_000;
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

const ECB_08 = { rate: '0.8', rateSource: 'ECB' } as const;
const REASON = 'Late checkout agreed with the client';

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'hotel-nights'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'hotel-nights'),
    worker: stepUpB5Principal(base.sqlite, base.worker, 'hotel-nights'),
  };
  const legal = f.repository.createLegalEntity(f.owner, {
    code: 'HOTEL',
    legalName: 'Hotel nights issuer',
    currency: 'EUR',
    billingAddress: 'Test address',
    companyIdentifiers: 'HOTEL-NIGHTS',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(f.finance, {
    legacyLegalEntityId: legal.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Hotel nights issuer S.L.',
    taxIdentifier: 'ESB33334444',
    registrationIdentifier: 'HOTEL-REG-1',
    addressLine1: 'Calle 1',
    addressLine2: null,
    locality: 'Madrid',
    region: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Issuing company for hotel nights tests',
    idempotencyKey: 'hotel-nights:revision',
  } as never) as { revisionId: string };
  f.v3.assignCanonicalLegalEntityToProject(f.finance, {
    projectId: f.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Bind project to its issuing company',
    idempotencyKey: 'hotel-nights:assignment',
  });
  const tax = f.repository.createTaxProfile(f.finance, {
    name: 'No tax',
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
    components: [{ name: 'No tax', basisPoints: 0 }],
  });
  const rule = f.repository.createBillingRule(f.finance, {
    projectId: f.project.id,
    legalEntityId: legal.id,
    streamType: 'expense',
    cadenceType: 'monthly',
    taxProfileId: tax.id,
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
  });
  const member = (
    f.sqlite
      .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
      .get(f.project.id, f.worker.userId) as { id: string }
  ).id;
  new AssignmentExpensePolicyRepository(f.sqlite).create(f.finance, {
    projectMemberId: member,
    payer: 'worker',
    category: null,
    effectiveFrom: '2026-01-01',
    workerReimbursement: 'at_cost',
    clientRecovery: 'at_cost',
    reason: 'Receipts are recharged to the client',
  });
  // Hotel allowance counted by nights: client 100.00 EUR, worker 80.00 USD. "Replaces worker
  // claims for" is left empty: a hotel claim still maps to the hotel item.
  const saved = new AssignmentExtrasRepository(f.sqlite).set(f.owner, {
    projectMemberId: member,
    expectedVersion: 0,
    items: [
      {
        kind: 'hotel',
        counted: 'quantity',
        clientUnitMinor: '10000',
        workerUnitMinor: '8000',
        replacesCategories: [],
      },
    ],
  });
  const hotelItemId = saved.extras?.items.find((item) => item.kind === 'hotel')?.id;
  if (!hotelItemId) throw new Error('Hotel item not saved');
  const approved = (category: string, spentOn: string, amountMinor: bigint, quantity?: number) => {
    const row = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn,
      vendor: 'Vendor',
      category,
      description: `${category} receipt`,
      currency: 'USD',
      amountMinor,
      whoPaid: 'worker',
      receiptRequired: false,
      ...(quantity ? { quantity, unitAmountMinor: amountMinor / BigInt(quantity) } : {}),
    } as never);
    f.repository.submitExpense(f.worker, row.id, row.version);
    storeEcbRates(f.sqlite, [{ date: spentOn, rates: { USD: '1.25' } }], new Date().toISOString());
    const result = f.repository.operationalApproveExpense(f.owner, row.id, 'approved', undefined, {
      confirmation: ECB_08,
    });
    expect(result.ownerClassification).toMatchObject({ state: 'classified' });
    return row.id;
  };
  const draft = (start: string, end: string, extras?: Array<Record<string, unknown>>) =>
    f.repository.withInvoiceOverrides(extras ? { people: [], extras: extras as never } : null, () =>
      f.repository.createInvoiceDraft(f.finance, rule.id, start, end),
    ) as { id: string };
  const lines = (invoiceId: string) =>
    f.sqlite
      .prepare(
        `SELECT description,quantity_numerator quantity,unit_price_minor unit,subtotal_minor subtotal,source_type
           FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
      )
      .all(invoiceId) as Array<{ description: string; quantity: number; unit: number; subtotal: number; source_type: string }>;
  const subtotal = (invoiceId: string) =>
    (f.sqlite.prepare('SELECT subtotal_minor FROM invoice WHERE id=?').get(invoiceId) as { subtotal_minor: number })
      .subtotal_minor;
  return { f, rule, member, hotelItemId, approved, draft, lines, subtotal, workerId: f.worker.userId };
}

describe('hotel allowance counted by nights', { timeout: SLOW }, () => {
  it('bills 5 nights x 100.00 EUR from a 5 x 80.00 USD hotel claim; an added night is billed once', () => {
    const s = setup();
    const hotel = s.approved('hotel', '2026-08-10', 40_000n, 5);
    expect(
      s.f.sqlite
        .prepare(
          'SELECT quantity,unit_amount_minor,billing_amount_minor,assignment_extra_item_id FROM expense WHERE id=?',
        )
        .get(hotel),
    ).toEqual({ quantity: 5, unit_amount_minor: 8_000, billing_amount_minor: 50_000, assignment_extra_item_id: s.hotelItemId });

    // The per-day check lists the nights on both sides (owner / finance view).
    expect(assignmentExtrasCheck(s.f.sqlite, s.member).nights).toEqual([
      {
        date: '2026-08-10',
        expenseId: hotel,
        key: 'hotel',
        kind: 'hotel',
        name: null,
        nights: 5,
        clientUnitMinor: '10000',
        workerUnitMinor: '8000',
        workerCurrency: 'USD',
        invoiced: null,
      },
    ]);

    const invoice = s.draft('2026-08-01', '2026-08-31', [
      { workerId: s.workerId, itemKind: 'hotel', addQuantity: 1, reason: REASON },
    ]);
    const billed = s.lines(invoice.id);
    expect(billed).toHaveLength(2);
    expect(billed[0]).toMatchObject({ quantity: 5, unit: 10_000, subtotal: 50_000, source_type: 'expense' });
    expect(billed[0]!.description).toContain('Hotel · 5 nights x 100.00');
    expect(billed[1]).toMatchObject({ quantity: 1, unit: 10_000, subtotal: 10_000, source_type: 'billing_adjustment' });
    expect(billed[1]!.description).toMatch(/^Hotel allowance · .* · \+1 night x 100\.00$/u);
    // The worker's own price never reaches the client invoice.
    expect(billed.map((line) => line.description).join('\n')).not.toMatch(/80\.00|USD/u);
    expect(s.subtotal(invoice.id)).toBe(60_000);
    // Stored with its reason; the quantity is the token "q:1" in add_units_json.
    expect(
      s.f.sqlite
        .prepare(
          'SELECT item_kind,add_units_json,remove_units_json,reason FROM invoice_extra_adjustment WHERE invoice_id=? AND superseded_at IS NULL',
        )
        .all(invoice.id),
    ).toEqual([{ item_kind: 'hotel', add_units_json: '["q:1"]', remove_units_json: '[]', reason: REASON }]);

    // Refreshing the draft keeps 6 nights (the stored adjustment), never 7.
    const version = (s.f.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(invoice.id) as { version: number })
      .version;
    const refreshed = s.f.repository.refreshInvoiceDraft(s.f.finance, invoice.id, version) as { id: string };
    expect(s.subtotal(refreshed.id)).toBe(60_000);
    s.f.repository.approveInvoiceDraft(s.f.finance, refreshed.id);

    // The next invoice has no hotel night left: the added night was billed once.
    s.approved('parking', '2026-09-05', 1_000n);
    const next = s.draft('2026-09-01', '2026-09-30');
    expect(s.lines(next.id).map((line) => line.source_type)).toEqual(['expense']);
    expect(s.subtotal(next.id)).toBe(800);
  });

  it('a removed night is not billed and the next invoice carries it back once', () => {
    const s = setup();
    s.approved('hotel', '2026-08-10', 40_000n, 5);
    // A reason is required.
    expect(() =>
      s.draft('2026-08-01', '2026-08-31', [{ workerId: s.workerId, itemKind: 'hotel', removeQuantity: 1 }]),
    ).toThrow(/reason|why/iu);
    // Never more nights than the invoice holds.
    expect(() =>
      s.draft('2026-08-01', '2026-08-31', [
        { workerId: s.workerId, itemKind: 'hotel', removeQuantity: 6, reason: REASON },
      ]),
    ).toThrow(/Only 5 nights/u);
    const first = s.draft('2026-08-01', '2026-08-31', [
      { workerId: s.workerId, itemKind: 'hotel', removeQuantity: 1, reason: 'Client paid one night directly' },
    ]);
    const billed = s.lines(first.id);
    expect(billed).toHaveLength(1);
    expect(billed[0]).toMatchObject({ quantity: 4, unit: 10_000, subtotal: 40_000 });
    expect(billed[0]!.description).toContain('Hotel · 4 nights x 100.00 · 1 night left for a later invoice');
    expect(s.subtotal(first.id)).toBe(40_000);
    s.f.repository.approveInvoiceDraft(s.f.finance, first.id);

    // September: the open night comes back at the same client price.
    s.approved('parking', '2026-09-05', 1_000n);
    const second = s.draft('2026-09-01', '2026-09-30');
    const carried = s.lines(second.id).find((line) => line.source_type === 'billing_adjustment');
    expect(carried).toMatchObject({ quantity: 1, unit: 10_000, subtotal: 10_000 });
    expect(carried!.description).toMatch(/^Hotel allowance · .* · 1 night carried x 100\.00$/u);
    expect(s.subtotal(second.id)).toBe(10_800);
    s.f.repository.approveInvoiceDraft(s.f.finance, second.id);

    // October: nothing left to carry (5 nights billed in all, never 6).
    s.approved('parking', '2026-10-05', 1_000n);
    const third = s.draft('2026-10-01', '2026-10-31');
    expect(s.lines(third.id).map((line) => line.source_type)).toEqual(['expense']);
  });
});
