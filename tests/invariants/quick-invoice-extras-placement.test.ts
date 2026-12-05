import { afterEach, describe, expect, it } from 'vitest';
import {
  AssignmentExtrasRepository,
  ConflictError,
  ExpenseInvoiceSettingsRepository,
  ReadinessError,
  projectExtrasPlacement,
} from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { quickInvoiceCreate, quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceSetExpenseTreatment } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';

/**
 * Per diem and allowances with expenses on a separate invoice (owner answer 14, plan 04 §6):
 * they go on the expenses invoice by default, "Put them on the hours invoice" moves them, they
 * are never taxed, and a day billed on any live invoice of the project is skipped everywhere.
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

describe('per diem and allowances with a separate expense invoice', () => {
  it('Alesayi: per diem 3 × 50.00 + expenses on the expenses invoice; the hours invoice has none', () => {
    const env = setup();
    const { f, owner, context, perDiemDays, invoice } = env;
    env.days();
    env.expense('2026-08-08', 6000n, 'Visa');
    env.expense('2026-08-09', 3000n, 'Taxi');
    const input = { projectId: f.project.id, ...period, expenseInvoice: 'setting' as const };
    const preview = quickInvoicePreview(context(owner), input);
    expect(preview.state).toBe('ready');
    expect(preview.extrasChoice).toEqual({ placement: 'expenses', projectPlacement: 'expenses', on: 'setting' });
    // Hours: 24 h × 50.00 = 1,200.00; tax 8.5% = 102.00; no per diem.
    expect([preview.subtotalMinor, preview.taxMinor, preview.totalMinor]).toEqual(['120000', '10200', '130200']);
    expect(preview.groups.some((group) => group.extraKind)).toBe(false);
    // Expenses: per diem 3 × 50.00 + 60.00 + 30.00, never taxed.
    expect(preview.companion).toMatchObject({ state: 'ready', subtotalMinor: '24000', taxMinor: '0', totalMinor: '24000' });
    expect(
      preview.companion!.groups.filter((group) => group.extraKind).map((group) => [group.extraKind, group.units, group.amountMinor]),
    ).toEqual([['per_diem', 3, '15000']]);
    // The per diem switch of the person is offered although the line is on the expenses invoice.
    expect(preview.components?.[0]?.perDiem).toEqual({ available: true, included: true });
    const created = quickInvoiceCreate(context(owner), {
      ...input,
      expectedTotalMinor: preview.totalMinor,
      expectedCompanionTotalMinor: preview.companion!.totalMinor,
      requestKey: 'xplc-alesayi',
    });
    if (!created.ok) throw new Error(created.reason);
    expect(invoice(created.invoiceId)).toMatchObject({ stream_type: 'labor', total: '130200', tax: '10200', extrasPlacement: 'setting' });
    expect(invoice(created.companion!.invoiceId)).toMatchObject({
      stream_type: 'expense',
      total: '24000',
      tax: '0',
      extrasPlacement: 'setting',
    });
    expect(perDiemDays(created.invoiceId)).toEqual([]);
    expect(perDiemDays(created.companion!.invoiceId)).toEqual(['2026-08-08', '2026-08-09', '2026-08-10']);
    expect(env.stale(created.invoiceId)).toBe(false);
    expect(env.stale(created.companion!.invoiceId)).toBe(false);
  });

  it('"Put them on the hours invoice": per diem on the hours invoice, untaxed; nothing on the expenses invoice', () => {
    const env = setup();
    const { f, owner, context, perDiemDays, invoice } = env;
    env.days();
    env.expense('2026-08-09', 3000n, 'Taxi');
    const input = { projectId: f.project.id, ...period, expenseInvoice: 'setting' as const, extrasOn: 'hours' as const };
    const preview = quickInvoicePreview(context(owner), input);
    expect(preview.extrasChoice).toMatchObject({ placement: 'hours', on: 'hours' });
    // 1,200.00 + 150.00; tax only on the hours (102.00).
    expect([preview.subtotalMinor, preview.taxMinor, preview.totalMinor]).toEqual(['135000', '10200', '145200']);
    expect(preview.companion).toMatchObject({ totalMinor: '3000' });
    const created = quickInvoiceCreate(context(owner), {
      ...input,
      expectedTotalMinor: preview.totalMinor,
      expectedCompanionTotalMinor: preview.companion!.totalMinor,
      requestKey: 'xplc-hours',
    });
    if (!created.ok) throw new Error(created.reason);
    expect(perDiemDays(created.invoiceId)).toHaveLength(3);
    expect(perDiemDays(created.companion!.invoiceId)).toEqual([]);
    expect(invoice(created.invoiceId).extrasPlacement).toBe('hours');
    expect(invoice(created.companion!.invoiceId).extrasPlacement).toBe('hours');
    // The project setting is untouched by a per-invoice choice; both drafts are fresh.
    expect(projectExtrasPlacement(f.sqlite, f.project.id)).toBe('expenses');
    expect(env.stale(created.invoiceId)).toBe(false);
    expect(env.stale(created.companion!.invoiceId)).toBe(false);
  });

  it('keeps projects with expenses on the same invoice as today (per diem on the single invoice)', () => {
    const env = setup({ separate: false });
    const { f, finance, context, perDiemDays } = env;
    env.days();
    const preview = quickInvoicePreview(context(finance), { projectId: f.project.id, ...period });
    expect(preview.extrasChoice ?? null).toBeNull();
    expect([preview.subtotalMinor, preview.taxMinor]).toEqual(['135000', '10200']);
    const id = env.draft('labor');
    expect(perDiemDays(id)).toHaveLength(3);
    expect(env.invoice(id).extrasPlacement).toBeNull();
  });
});

describe('duplicate-billing guard across the two invoices (plan 04 §6.4)', () => {
  it('expenses invoice first, then hours invoice: 0 per diem; after cancel + flip the hours invoice gets the 3 days', () => {
    const env = setup();
    const { f, owner, settings, perDiemDays } = env;
    env.days();
    const expenses = env.draft('expense');
    expect(perDiemDays(expenses)).toHaveLength(3);
    // Even asked to carry them, the hours invoice gets no day already on the expenses invoice.
    const hours = env.draft('labor', 'hours');
    expect(perDiemDays(hours)).toEqual([]);
    // Cancel the expenses invoice, put them on the hours invoice in the project setting.
    f.repository.deleteInvoice(owner, expenses, 'Wrong invoice');
    settings.setProjectExtrasPlacement(owner, { projectId: f.project.id, placement: 'hours' });
    expect(projectExtrasPlacement(f.sqlite, f.project.id)).toBe('hours');
    const hoursAgain = env.draft('labor', 'setting');
    expect(perDiemDays(hoursAgain)).toEqual(['2026-08-08', '2026-08-09', '2026-08-10']);
    // The expenses invoice now gets none (it is not the carrier, and the days are billed).
    expect(() => env.draft('expense')).toThrow(ReadinessError);
    expect(perDiemDays(hoursAgain)).toHaveLength(3);
  });

  it('hours invoice first, then expenses invoice: the days are never billed twice', () => {
    const env = setup();
    const { f, owner, settings, perDiemDays } = env;
    env.days();
    env.expense('2026-08-09', 3000n, 'Taxi');
    settings.setProjectExtrasPlacement(owner, { projectId: f.project.id, placement: 'hours' });
    const hours = env.draft('labor');
    expect(perDiemDays(hours)).toHaveLength(3);
    // Back to the expenses invoice in the project setting: the expenses draft gets no day the
    // hours draft holds, and the hours draft (following the setting) needs a refresh.
    settings.setProjectExtrasPlacement(owner, { projectId: f.project.id, placement: 'expenses' });
    const expenses = env.draft('expense');
    expect(perDiemDays(expenses)).toEqual([]);
    expect(env.stale(hours)).toBe(true);
    expect(env.stale(expenses)).toBe(false);
    // Refresh the giver, then the receiver: the days move once.
    const refreshedHours = f.repository.refreshInvoiceDraft(env.finance, hours, version(f, hours)).id;
    expect(perDiemDays(refreshedHours)).toEqual([]);
    expect(env.stale(expenses)).toBe(true);
    const refreshedExpenses = f.repository.refreshInvoiceDraft(env.finance, expenses, version(f, expenses)).id;
    expect(perDiemDays(refreshedExpenses)).toHaveLength(3);
    expect(env.stale(refreshedHours)).toBe(false);
    expect(env.stale(refreshedExpenses)).toBe(false);
  });

  it('moving between two open drafts rebuilds the giver then the receiver in one step (§6.5)', () => {
    const env = setup();
    const { f, owner, context, perDiemDays, invoice } = env;
    env.days();
    env.expense('2026-08-09', 3000n, 'Taxi');
    const input = { projectId: f.project.id, ...period, expenseInvoice: 'setting' as const };
    const first = quickInvoicePreview(context(owner), input);
    const created = quickInvoiceCreate(context(owner), {
      ...input,
      expectedTotalMinor: first.totalMinor,
      expectedCompanionTotalMinor: first.companion!.totalMinor,
      requestKey: 'xplc-pair',
    });
    if (!created.ok) throw new Error(created.reason);
    expect(perDiemDays(created.companion!.invoiceId)).toHaveLength(3);
    const moved = f.repository.moveInvoiceExtras(env.finance, { ...period, projectId: f.project.id, placement: 'hours' });
    expect(moved.invoiceIds).toHaveLength(2);
    const [expenseId, laborId] = moved.invoiceIds as [string, string];
    expect(invoice(expenseId)).toMatchObject({ stream_type: 'expense', total: '3000', extrasPlacement: 'hours' });
    expect(invoice(laborId)).toMatchObject({ stream_type: 'labor', total: '145200', tax: '10200', extrasPlacement: 'hours' });
    expect(perDiemDays(laborId)).toHaveLength(3);
    expect(perDiemDays(expenseId)).toEqual([]);
    expect(env.stale(laborId)).toBe(false);
    expect(env.stale(expenseId)).toBe(false);
    expect(
      f.sqlite
        .prepare(
          "SELECT COUNT(*) n FROM audit_event WHERE action='invoice.draft_details_update' AND json_extract(details_json,'$.field')='extrasPlacement'",
        )
        .get(),
    ).toEqual({ n: 2 });
    // New invoice with "Put them on the expenses invoice" on those dates moves them back.
    const back = quickInvoicePreview(context(owner), { ...input, extrasOn: 'expenses' });
    expect(back.extrasChoice).toMatchObject({ placement: 'expenses' });
    expect(back.totalMinor).toBe('130200');
    expect(back.companion?.totalMinor).toBe('18000');
    // The preview changed nothing.
    expect(perDiemDays(laborId)).toHaveLength(3);
  });

  it('an expenses draft holding only per diem cannot be emptied by a move (clear message)', () => {
    const env = setup();
    const { f, perDiemDays } = env;
    env.days();
    const expenses = env.draft('expense');
    expect(perDiemDays(expenses)).toHaveLength(3);
    expect(env.invoice(expenses)).toMatchObject({ total: '15000', tax: '0' });
    expect(() =>
      f.repository.moveInvoiceExtras(env.finance, { ...period, projectId: f.project.id, placement: 'hours' }),
    ).toThrow(ConflictError);
    expect(perDiemDays(expenses)).toHaveLength(3);
  });

  it('carries a separately chosen historical allowance day to the expenses invoice', () => {
    const env = setup();
    const { f, owner, context, perDiemDays } = env;
    env.time('2026-08-08', 60);
    const input = {
      projectId: f.project.id, periodStart: '2026-08-08', periodEnd: '2026-08-09',
      customDates: true, expenseInvoice: 'setting' as const,
      overrides: { extras: [{ workerId: f.worker.userId, itemKind: 'per_diem', addUnits: ['2026-08-02'], reason: 'Agreed day' }] },
    };
    const preview = quickInvoicePreview(context(owner), input);
    expect(preview.companion).toMatchObject({ state: 'ready', subtotalMinor: '10000' });
    const saved = quickInvoiceCreate(context(owner), { ...input, expectedTotalMinor: preview.totalMinor,
      expectedCompanionTotalMinor: preview.companion!.totalMinor, requestKey: 'dated-allowance-companion' });
    if (!saved.ok) throw new Error(saved.reason);
    expect(perDiemDays(saved.invoiceId)).toEqual([]);
    expect(perDiemDays(saved.companion!.invoiceId)).toEqual(['2026-08-02','2026-08-08']);
  });
  it('per diem left out of the expenses invoice stays open for a later invoice', () => {
    const env = setup();
    const { f, owner, context, perDiemDays } = env;
    env.days();
    env.expense('2026-08-09', 3000n, 'Taxi');
    const input = {
      projectId: f.project.id,
      ...period,
      expenseInvoice: 'setting' as const,
      overrides: { people: [{ workerId: f.worker.userId, category: 'per_diem', billedMinutes: 0 }] },
    };
    const preview = quickInvoicePreview(context(owner), input);
    expect(preview.companion).toMatchObject({ state: 'ready', totalMinor: '3000' });
    expect(preview.components?.[0]?.perDiem).toEqual({ available: true, included: false });
    const created = quickInvoiceCreate(context(owner), {
      ...input,
      expectedTotalMinor: preview.totalMinor,
      expectedCompanionTotalMinor: preview.companion!.totalMinor,
      requestKey: 'xplc-leave-out',
    });
    if (!created.ok) throw new Error(created.reason);
    expect(perDiemDays(created.invoiceId)).toEqual([]);
    expect(perDiemDays(created.companion!.invoiceId)).toEqual([]);
    // The days are still open: the expenses invoice picks them up without the switch.
    const companion = created.companion!.invoiceId;
    f.repository.deleteInvoice(owner, companion, 'Bill the per diem too');
    expect(perDiemDays(env.draft('expense'))).toHaveLength(3);
  });
});

function version(f: B5LifecycleSecurityFixture, id: string): number {
  return (f.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(id) as { version: number }).version;
}
