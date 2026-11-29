import { afterEach, describe, expect, it } from 'vitest';
import { AssignmentExtrasRepository } from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import {
  quickInvoiceCreate,
  quickInvoicePreview,
  quickInvoiceProjects,
} from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';

const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));
const period = { periodStart: '2026-08-01', periodEnd: '2026-08-31' };

function setup(options: { includeExpenses?: boolean } = {}) {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'late-extras');
  const worker = stepUpB5Principal(f.sqlite, f.worker, 'late-extras');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'late-extras');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 10000n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'LATE',
    legalName: 'Late extras issuer',
    currency: 'EUR',
    billingAddress: 'Madrid test address',
    companyIdentifiers: 'LATE-ISSUER',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Late extras issuer S.L.',
    taxIdentifier: 'ESB12345679',
    addressLine1: 'Calle de la Industria 42',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Late extras fixture',
    idempotencyKey: 'late:revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Late extras fixture project',
    idempotencyKey: 'late:assignment',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: '123',
    digits: 6,
    effectiveFrom: '2026-01-01',
    accountantApprovedAt: '2026-01-01T00:00:00.000Z',
    numberFormat: 'client_project_sequence',
  });
  f.repository.createBillingRule(finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
    ...(options.includeExpenses ? { includeExpenses: true } : {}),
  });
  const memberOf = (userId: string) =>
    (
      f.sqlite
        .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
        .get(f.project.id, userId) as { id: string }
    ).id;
  const extras = (userId: string, effectiveFrom?: string) =>
    new AssignmentExtrasRepository(f.sqlite).set(owner, {
      projectMemberId: memberOf(userId),
      expectedVersion: 0,
      perDiemClientMinor: '5000',
      perDiemWorkerMinor: '2500',
      ...(effectiveFrom ? { effectiveFrom } : {}),
    });
  const time = (principal: typeof worker, date: string, minutes: number) => {
    const row = f.repository.createTimeEntry(principal, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: 'Late extras labor',
    });
    f.repository.submitTime(principal, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
    return row.id;
  };
  const context = {
    sqlite: f.sqlite,
    repository: f.repository,
    v3: f.v3,
    principal: finance,
  } as unknown as Parameters<typeof quickInvoicePreview>[0];
  return { f, finance, owner, worker, time, extras, context, workerId: f.worker.userId };
}

describe('quick invoice: extras on their own', () => {
  it('a left-out person without a client rate does not block an extras-only invoice', () => {
    const s = setup();
    const other = s.f.outsider;
    s.f.repository.assignWorker(s.f.owner, {
      projectId: s.f.project.id,
      workerId: other.userId,
      startsOn: '2026-01-01',
    });
    const otherPrincipal = stepUpB5Principal(s.f.sqlite, other, 'late-other');
    s.time(s.worker, '2026-08-03', 480);
    s.time(otherPrincipal, '2026-08-04', 120);
    s.extras(s.workerId);
    const input = {
      projectId: s.f.project.id,
      ...period,
      leaveOut: { hours: [s.workerId, other.userId], expenses: [] },
    };
    const preview = quickInvoicePreview(s.context, input);
    expect(preview.state).toBe('ready');
    // Only the per diem of the worked day: 1 × 50.00.
    expect(preview.subtotalMinor).toBe('5000');
    // The left-out person's missing client rate neither blocks nor asks for a rate here.
    expect(preview.attention?.some((item) => item.kind === 'clientRate')).toBe(false);
    expect(preview.attention?.some((item) => item.blocks === 'create')).toBe(false);
    const created = quickInvoiceCreate(s.context, {
      ...input,
      expectedTotalMinor: preview.totalMinor,
      requestKey: 'late-extras-only',
    });
    expect(created.ok).toBe(true);
    // Leaving nobody out, the missing rate is asked for again (and blocks).
    const everyone = quickInvoicePreview(s.context, { projectId: s.f.project.id, ...period });
    expect(everyone.attention?.find((item) => item.kind === 'clientRate')).toMatchObject({
      blocks: 'create',
      people: [expect.objectContaining({ workerId: other.userId })],
    });
  });

  it("a left-out person's expense waiting for a client decision does not block an extras-only invoice", () => {
    const s = setup({ includeExpenses: true });
    s.time(s.worker, '2026-08-03', 480);
    s.extras(s.workerId);
    const row = s.f.repository.createExpense(s.worker, {
      projectId: s.f.project.id,
      spentOn: '2026-08-03',
      vendor: 'Hotel',
      category: 'hotel',
      description: 'Undecided stay',
      currency: 'EUR',
      amountMinor: 15000n,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    const version = () =>
      (
        s.f.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(row.id) as {
          version: number;
        }
      ).version;
    s.f.repository.submitExpense(s.worker, row.id, version());
    s.f.repository.operationalApproveExpense(s.f.manager, row.id, 'approved');
    const input = {
      projectId: s.f.project.id,
      ...period,
      leaveOut: { hours: [s.workerId], expenses: [s.workerId] },
    };
    // With the expense on the invoice, the client decision is asked for.
    const withExpense = quickInvoicePreview(s.context, { projectId: s.f.project.id, ...period });
    expect(withExpense.attention?.find((item) => item.kind === 'expenseTreatment')).toMatchObject({
      expenseIds: [row.id],
    });
    const preview = quickInvoicePreview(s.context, input);
    expect(preview.subtotalMinor).toBe('5000');
    // The left-out expense asks for no client decision and blocks nothing here.
    expect(preview.attention?.some((item) => item.kind === 'expenseTreatment')).toBe(false);
    expect(preview.attention?.some((item) => item.blocks === 'create')).toBe(false);
    const created = quickInvoiceCreate(s.context, {
      ...input,
      expectedTotalMinor: preview.totalMinor,
      requestKey: 'late-extras-expense-left-out',
    });
    expect(created.ok).toBe(true);
  });

  it('per diem added after the hours were invoiced is still billable', () => {
    const s = setup();
    s.time(s.worker, '2026-08-03', 480);
    s.time(s.worker, '2026-08-04', 480);
    // The hours are invoiced (and issued) before the per diem exists.
    const input = { projectId: s.f.project.id, ...period };
    const firstInput = {
      projectId: s.f.project.id,
      periodStart: '2026-07-15',
      periodEnd: '2026-08-20',
    };
    const first = quickInvoicePreview(s.context, firstInput);
    const created = quickInvoiceCreate(s.context, {
      ...firstInput,
      expectedTotalMinor: first.totalMinor,
      requestKey: 'late-hours-1',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    s.f.repository.approveInvoiceDraft(s.finance, created.invoiceId);
    s.f.repository.issueInvoice(s.finance, created.invoiceId, 'en');
    s.extras(s.workerId, '2026-08-04');
    const later = quickInvoicePreview(s.context, input);
    // The project list starts "Since last invoice" at the first day whose per diem is open.
    const listed = quickInvoiceProjects(s.context).find((project) => project.id === s.f.project.id);
    expect(listed?.lastInvoicedThrough).toBe('2026-08-20');
    expect(listed?.extrasFrom).toBe('2026-08-04');
    // Only the new per diem is billable (8/4; 8/3 is before it applies): 1 × 50.00, listed as
    // extras not billed yet.
    expect(later.state).toBe('ready');
    expect(later.subtotalMinor).toBe('5000');
    expect(later.groups.filter((group) => group.extraKind)).toEqual([
      expect.objectContaining({ extraKind: 'per_diem', units: 1, notBilledYet: true }),
    ]);
    const since = quickInvoicePreview(s.context, {
      projectId: s.f.project.id,
      periodStart: listed!.extrasFrom!,
      periodEnd: '2026-08-31',
    });
    expect(since.subtotalMinor).toBe('5000');
    const extrasOnly = quickInvoiceCreate(s.context, {
      ...input,
      expectedTotalMinor: later.totalMinor,
      requestKey: 'late-extras-2',
    });
    expect(extrasOnly.ok).toBe(true);
    if (!extrasOnly.ok) return;
    s.f.repository.approveInvoiceDraft(s.finance, extrasOnly.invoiceId);
    // Billed once: nothing left afterwards.
    expect(
      quickInvoiceProjects(s.context).find((project) => project.id === s.f.project.id)?.extrasFrom,
    ).toBeNull();
  });
});
