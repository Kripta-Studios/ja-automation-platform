import { afterEach, describe, expect, it } from 'vitest';
import {
  AssignmentExtrasRepository,
  ConflictError,
  ExpenseInvoiceSettingsRepository,
  ReadinessError,
} from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { quickInvoiceCreate, quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceSetExpenseTreatment } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import {
  invoiceExtrasMoveOffer,
  moveInvoiceExtrasFromDraft,
} from '../../apps/portal/src/lib/server/invoice-extras-move.ts';

/**
 * Invoice page of an open draft: "Put them on the hours invoice" / "Put them on the expenses
 * invoice" (owner answer 14, plan 04 §6.5). The button is offered from a rolled-back run of the
 * real move; an expenses draft holding only per diem is deleted only after the confirmation.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));
const period = { periodStart: '2026-08-01', periodEnd: '2026-08-31' };

function setup(options: { separate?: boolean } = {}) {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'extras-placement');
  const worker = stepUpB5Principal(f.sqlite, f.worker, 'extras-placement');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'extras-placement');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 5000n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'XPLC',
    legalName: 'Extras placement issuer',
    currency: 'EUR',
    billingAddress: 'Madrid test address',
    companyIdentifiers: 'XPLC-ISSUER',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Extras placement issuer',
    taxIdentifier: 'XPLC-ISSUER',
    addressLine1: 'Madrid test address',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Extras placement fixture authority',
    idempotencyKey: 'xplc-issuer-revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Extras placement fixture authority',
    idempotencyKey: 'xplc-issuer-assignment',
  });
  const tax = f.repository.createTaxProfile(finance, {
    legalEntityId: entity.id,
    name: 'Tax 8.5',
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
    components: [{ name: 'Tax', basisPoints: 850 }],
  }) as { id: string };
  f.repository.createBillingRule(finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    cadenceType: 'monthly',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
    paymentTermsDays: 30,
    taxProfileId: tax.id,
  });
  const member = (
    f.sqlite.prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?').get(f.project.id, f.worker.userId) as {
      id: string;
    }
  ).id;
  new AssignmentExtrasRepository(f.sqlite).set(owner, {
    projectMemberId: member,
    expectedVersion: 0,
    perDiemClientMinor: '5000',
  });
  const settings = new ExpenseInvoiceSettingsRepository(f.sqlite, f.repository);
  if (options.separate !== false) settings.setProjectMode(owner, { projectId: f.project.id, mode: 'separate' });
  const time = (date: string, minutes: number) => {
    const row = f.repository.createTimeEntry(worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: 'Alesayi work',
    });
    f.repository.submitTime(worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
    return row.id;
  };
  const version = (id: string) =>
    (f.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(id) as { version: number }).version;
  const context = (principal: typeof finance) =>
    ({ sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal }) as unknown as Parameters<
      typeof quickInvoicePreview
    >[0];
  const expense = (date: string, amountMinor: bigint, vendor: string) => {
    const row = f.repository.createExpense(worker, {
      projectId: f.project.id,
      spentOn: date,
      vendor,
      category: 'ground_transport',
      description: vendor,
      currency: 'EUR',
      amountMinor,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    f.repository.submitExpense(worker, row.id, version(row.id));
    quickInvoiceSetExpenseTreatment(context(owner), {
      projectId: f.project.id,
      source: { type: 'expense', id: row.id, version: version(row.id) },
      treatment: 'reimbursable',
      markupBps: 0,
      requestKey: `xplc-classify-${row.id}`,
    });
    f.repository.operationalApproveExpense(f.manager, row.id, 'approved');
    f.repository.financeApproveExpense(finance, row.id);
    return row.id;
  };
  const rule = (stream: 'labor' | 'expense') =>
    (
      f.sqlite
        .prepare('SELECT id FROM billing_rule WHERE project_id=? AND stream_type=? AND enabled=1 AND effective_to IS NULL')
        .get(f.project.id, stream) as { id: string }
    ).id;
  /** Per diem days on an invoice (from the line snapshots). */
  const perDiemDays = (invoiceId: string) =>
    (
      f.sqlite
        .prepare(
          `SELECT unit.value day FROM invoice_line line, json_each(line.snapshot_json,'$.extraUnits') unit
            WHERE line.invoice_id=? AND line.source_type='billing_adjustment'
              AND json_extract(line.snapshot_json,'$.extraKind')='per_diem' ORDER BY 1`,
        )
        .all(invoiceId) as Array<{ day: string }>
    ).map((row) => row.day);
  const invoice = (id: string) =>
    f.sqlite
      .prepare(
        `SELECT stream_type,state,CAST(subtotal_minor AS TEXT) subtotal,CAST(tax_minor AS TEXT) tax,
                CAST(total_minor AS TEXT) total,json_extract(snapshot_json,'$.extrasPlacement') extrasPlacement
           FROM invoice WHERE id=?`,
      )
      .get(id) as { stream_type: string; state: string; subtotal: string; tax: string; total: string; extrasPlacement: string | null };
  /** True when approving the draft is refused because its calculation changed (rolled back). */
  const stale = (id: string) => {
    f.sqlite.exec('SAVEPOINT stale_probe');
    try {
      f.repository.approveInvoiceDraft(finance, id);
      return false;
    } catch (error) {
      if (error instanceof ReadinessError && error.reasons.some((reason) => reason.code === 'stale_billing_configuration'))
        return true;
      throw error;
    } finally {
      f.sqlite.exec('ROLLBACK TO stale_probe');
      f.sqlite.exec('RELEASE stale_probe');
    }
  };
  const draft = (stream: 'labor' | 'expense', placement?: 'setting' | 'hours' | 'expenses') =>
    f.repository.withExtrasPlacement(placement ?? null, () =>
      f.repository.createInvoiceDraft(finance, rule(stream), period.periodStart, period.periodEnd),
    ).id;
  const days = () => {
    time('2026-08-08', 480);
    time('2026-08-09', 480);
    time('2026-08-10', 480);
  };
  return { f, finance, owner, settings, time, expense, context, rule, perDiemDays, invoice, stale, draft, days };
}

function version(f: B5LifecycleSecurityFixture, id: string): number {
  return Number((f.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(id) as { version: number }).version);
}

function pair(env: ReturnType<typeof setup>, key: string) {
  const { owner, context } = env;
  const input = { projectId: env.f.project.id, ...period, expenseInvoice: 'setting' as const };
  const preview = quickInvoicePreview(context(owner), input);
  const created = quickInvoiceCreate(context(owner), {
    ...input,
    expectedTotalMinor: preview.totalMinor,
    expectedCompanionTotalMinor: preview.companion!.totalMinor,
    requestKey: key,
  });
  if (!created.ok) throw new Error(created.reason);
  return { hours: created.invoiceId, expenses: created.companion!.invoiceId };
}

const audits = (f: B5LifecycleSecurityFixture) =>
  (f.sqlite.prepare('SELECT COUNT(*) n FROM audit_event').get() as { n: number }).n;

describe('invoice page: move per diem and allowances on an open draft', () => {
  it('both directions from the draft pages; the offer itself changes nothing', () => {
    const env = setup();
    const { f, finance, context, perDiemDays } = env;
    env.days();
    env.expense('2026-08-09', 3000n, 'Taxi');
    const { hours, expenses } = pair(env, 'xpage-pair');
    expect(perDiemDays(expenses)).toHaveLength(3);
    const before = audits(f);
    expect(invoiceExtrasMoveOffer(context(finance), expenses)).toEqual({
      placement: 'hours',
      current: 'expenses',
      deletesThis: false,
      deletesOther: false,
    });
    // The hours draft offers to pull them onto itself.
    expect(invoiceExtrasMoveOffer(context(finance), hours)).toMatchObject({ placement: 'hours', current: 'expenses' });
    expect(audits(f)).toBe(before);
    expect(perDiemDays(expenses)).toHaveLength(3);
    expect(perDiemDays(hours)).toEqual([]);

    // From the expenses draft page: "Put them on the hours invoice".
    const toHours = moveInvoiceExtrasFromDraft(context(finance), expenses, {
      placement: 'hours',
      expectedVersion: version(f, expenses),
      deleteEmptyDraft: false,
    });
    expect(toHours.deletedThis).toBe(false);
    const expensesNow = toHours.nextInvoiceId!;
    expect(env.invoice(expensesNow)).toMatchObject({ stream_type: 'expense', total: '3000', extrasPlacement: 'hours' });
    const hoursNow = (
      f.sqlite
        .prepare("SELECT id FROM invoice WHERE project_id=? AND stream_type='labor' AND state='draft'")
        .get(f.project.id) as { id: string }
    ).id;
    expect(perDiemDays(hoursNow)).toHaveLength(3);
    expect(env.invoice(hoursNow)).toMatchObject({ tax: '10200', extrasPlacement: 'hours' });
    expect(env.stale(hoursNow)).toBe(false);
    expect(env.stale(expensesNow)).toBe(false);

    // Now the hours draft offers the way back, and the expenses draft offers to pull them.
    expect(invoiceExtrasMoveOffer(context(finance), hoursNow)).toMatchObject({
      placement: 'expenses',
      current: 'hours',
      deletesThis: false,
    });
    expect(invoiceExtrasMoveOffer(context(finance), expensesNow)).toMatchObject({ placement: 'expenses' });
    const toExpenses = moveInvoiceExtrasFromDraft(context(finance), hoursNow, {
      placement: 'expenses',
      expectedVersion: version(f, hoursNow),
      deleteEmptyDraft: false,
    });
    expect(env.invoice(toExpenses.nextInvoiceId!)).toMatchObject({ stream_type: 'labor', total: '130200' });
    expect(perDiemDays(toExpenses.nextInvoiceId!)).toEqual([]);
    const expensesBack = (
      f.sqlite
        .prepare("SELECT id FROM invoice WHERE project_id=? AND stream_type='expense' AND state='draft'")
        .get(f.project.id) as { id: string }
    ).id;
    expect(perDiemDays(expensesBack)).toHaveLength(3);
    expect(env.invoice(expensesBack)).toMatchObject({ total: '18000', tax: '0', extrasPlacement: 'expenses' });
  });

  it('a stale page (old version) is refused without changing anything', () => {
    const env = setup();
    const { f, finance, context, perDiemDays } = env;
    env.days();
    env.expense('2026-08-09', 3000n, 'Taxi');
    const { expenses } = pair(env, 'xpage-stale');
    expect(() =>
      moveInvoiceExtrasFromDraft(context(finance), expenses, {
        placement: 'hours',
        expectedVersion: version(f, expenses) - 1,
        deleteEmptyDraft: false,
      }),
    ).toThrow(ConflictError);
    expect(perDiemDays(expenses)).toHaveLength(3);
  });

  it('an expenses draft holding only per diem: deleted only after the confirmation, the hours draft gets the days', () => {
    const env = setup();
    const { f, finance, owner, context, perDiemDays } = env;
    env.days();
    const expenses = env.draft('expense');
    const hours = env.draft('labor');
    expect(perDiemDays(expenses)).toHaveLength(3);
    expect(perDiemDays(hours)).toEqual([]);
    const offer = invoiceExtrasMoveOffer(context(finance), expenses);
    expect(offer).toEqual({ placement: 'hours', current: 'expenses', deletesThis: true, deletesOther: false });
    // The hours page says the expenses draft will be deleted.
    expect(invoiceExtrasMoveOffer(context(finance), hours)).toMatchObject({
      placement: 'hours',
      deletesThis: false,
      deletesOther: true,
    });
    expect(f.sqlite.prepare('SELECT 1 FROM invoice WHERE id=?').get(expenses)).toBeTruthy();
    // Without the confirmation flag the move is refused, nothing changes.
    expect(() =>
      moveInvoiceExtrasFromDraft(context(finance), expenses, {
        placement: 'hours',
        expectedVersion: version(f, expenses),
        deleteEmptyDraft: false,
      }),
    ).toThrow(ConflictError);
    expect(perDiemDays(expenses)).toHaveLength(3);
    // Confirmed: the empty expenses draft is deleted, the page goes to the hours draft.
    const moved = moveInvoiceExtrasFromDraft(context(owner), expenses, {
      placement: 'hours',
      expectedVersion: version(f, expenses),
      deleteEmptyDraft: true,
    });
    expect(moved.deletedThis).toBe(true);
    expect(f.sqlite.prepare('SELECT 1 FROM invoice WHERE id=?').get(expenses)).toBeUndefined();
    expect(env.invoice(moved.nextInvoiceId!)).toMatchObject({ stream_type: 'labor', extrasPlacement: 'hours' });
    expect(perDiemDays(moved.nextInvoiceId!)).toEqual(['2026-08-08', '2026-08-09', '2026-08-10']);
    expect(env.stale(moved.nextInvoiceId!)).toBe(false);
    expect(
      f.sqlite
        .prepare(
          "SELECT json_extract(details_json,'$.via') via FROM audit_event WHERE action='invoice.delete_draft' AND entity_id=?",
        )
        .get(expenses),
    ).toEqual({ via: 'moveInvoiceExtras' });
  });

  it.each([false, true])('requires a matching hours draft even when other expenses remain (%s)', (hasExpense) => {
    const env = setup();
    const { f, finance, context, perDiemDays } = env;
    env.days();
    if (hasExpense) env.expense('2026-08-09', 3000n, 'Taxi');
    const expenses = env.draft('expense');
    const before = audits(f);
    const expectedVersion = version(f, expenses);
    expect(invoiceExtrasMoveOffer(context(finance), expenses)).toMatchObject({
      placement: 'hours', current: 'expenses', missingHoursDraft: true, deletesThis: false,
    });
    expect(() => moveInvoiceExtrasFromDraft(context(finance), expenses, {
      placement: 'hours', expectedVersion, deleteEmptyDraft: true,
    })).toThrow(ConflictError);
    expect(perDiemDays(expenses)).toHaveLength(3);
    expect(version(f, expenses)).toBe(expectedVersion);
    expect(audits(f)).toBe(before);
    env.draft('labor');
    const available = invoiceExtrasMoveOffer(context(finance), expenses);
    expect(available?.placement).toBe('hours');
    expect(available?.missingHoursDraft).toBeFalsy();
  });

  it('issued or approved invoices, other roles and a single shared invoice show nothing', () => {
    const env = setup();
    const { f, finance, context } = env;
    env.days();
    env.expense('2026-08-09', 3000n, 'Taxi');
    const { hours, expenses } = pair(env, 'xpage-issued');
    expect(invoiceExtrasMoveOffer(context(finance), expenses)).not.toBeNull();
    expect(invoiceExtrasMoveOffer({ ...context(finance), principal: f.manager } as never, expenses)).toBeNull();
    f.repository.approveInvoiceDraft(finance, hours);
    expect(invoiceExtrasMoveOffer(context(finance), hours)).toBeNull();
    // Issued (the fixture has no ready billing period to run the issue path): mark it as such.
    f.sqlite
      .prepare("UPDATE invoice SET state='issued',invoice_number='XPAGE-001',issued_at=? WHERE id=?")
      .run('2026-09-01T09:00:00.000Z', expenses);
    expect(env.invoice(expenses).state).toBe('issued');
    expect(invoiceExtrasMoveOffer(context(finance), expenses)).toBeNull();
    expect(() =>
      moveInvoiceExtrasFromDraft(context(finance), expenses, {
        placement: 'hours',
        expectedVersion: version(f, expenses),
        deleteEmptyDraft: false,
      }),
    ).toThrow(ConflictError);

    const single = setup({ separate: false });
    single.days();
    const one = single.draft('labor');
    expect(single.perDiemDays(one)).toHaveLength(3);
    expect(invoiceExtrasMoveOffer(single.context(single.finance), one)).toBeNull();
  });
});
