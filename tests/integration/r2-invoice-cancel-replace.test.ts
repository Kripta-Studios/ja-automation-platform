import { afterEach, describe, expect, it } from 'vitest';
import {
  AccessDeniedError,
  InvoiceLifecycleBlockedError,
  cancelInvoiceAndPrepareReplacement,
  cancelInvoicePreview,
  cancelledInvoiceSettings,
  filterInvoicesForList,
  includeCancelledFromQuery,
  invoiceReplacementStates,
} from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import {
  quickInvoiceCreate,
  quickInvoicePreview,
} from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { linkReplacement } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';

// R2 "Cancel and make a new one" (plan 04 section 13.3, tests plan 16 section 7.4 CR1-CR9):
// one transaction voids the invoice and frees its sources; nothing is hard-deleted.
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

type Row = Record<string, unknown>;
const period = { periodStart: '2026-08-01', periodEnd: '2026-08-31' };

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'r2-cancel');
  const worker = stepUpB5Principal(f.sqlite, f.worker, 'r2-cancel');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'r2-cancel');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 10000n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'R2CR',
    legalName: 'R2 issuer',
    currency: 'EUR',
    billingAddress: 'Madrid test address',
    companyIdentifiers: 'R2-ISSUER',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'R2 issuer',
    taxIdentifier: 'R2-ISSUER',
    addressLine1: 'Madrid test address',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'R2 cancel fixture',
    idempotencyKey: 'r2-cancel-revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'R2 cancel fixture',
    idempotencyKey: 'r2-cancel-assignment',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: 'R2CR',
    digits: 6,
    effectiveFrom: '2026-01-01',
    accountantApprovedAt: '2026-01-01T00:00:00Z',
  });
  f.repository.createBillingRule(finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    cadenceType: 'custom',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
  });
  const time = (date: string, minutes: number) => {
    const row = f.repository.createTimeEntry(worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: 'R2 cancel labor',
    });
    f.repository.submitTime(worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
    return row.id;
  };
  const context = (principal: typeof finance) =>
    ({ sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal }) as unknown as Parameters<
      typeof quickInvoicePreview
    >[0];
  const issue = (requestKey: string) => {
    const preview = quickInvoicePreview(context(finance), { projectId: f.project.id, ...period });
    expect(preview.state).toBe('ready');
    const created = quickInvoiceCreate(context(finance), {
      projectId: f.project.id,
      ...period,
      expectedTotalMinor: preview.totalMinor,
      requestKey,
    });
    if (!created.ok) throw new Error(`draft expected: ${created.reason}`);
    // Title and recipients chosen on the draft travel to the replacement prefill.
    const draft = f.sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(created.invoiceId) as Row;
    const snapshot = JSON.parse(String(draft.snapshot_json));
    f.sqlite
      .prepare('UPDATE invoice SET snapshot_json=? WHERE id=?')
      .run(
        JSON.stringify({ ...snapshot, invoiceTitle: 'Overhaul line 3', recipients: { to: ['clarissa@khs.example'], cc: ['copy@khs.example'] } }),
        created.invoiceId,
      );
    f.repository.issueReviewedInvoice(finance, created.invoiceId, preview.totalMinor);
    return created.invoiceId;
  };
  const row = (id: string) =>
    f.sqlite
      .prepare('SELECT state,version,invoice_number,snapshot_json,pdf_sha256,CAST(total_minor AS TEXT) total FROM invoice WHERE id=?')
      .get(id) as Row;
  return { f, finance, owner, worker, time, issue, row, context };
}

describe('R2 cancel and make a new one', () => {
  it('voids, releases every hours entry in one step and returns the replacement prefill (CR1, CR3, CR8)', () => {
    const s = setup();
    const t1 = s.time('2026-08-20', 90);
    const t2 = s.time('2026-08-21', 60);
    const invoiceId = s.issue('r2-cancel-1');
    const before = s.row(invoiceId);
    const preview = cancelInvoicePreview(s.f.sqlite, s.owner, invoiceId);
    expect(preview.blocked).toBeNull();
    expect(preview.willRelease).toMatchObject({ time: 2, expense: 0, milestone: 0 });
    expect(preview.reasonDefault).toBe('No reason provided.');

    const result = cancelInvoiceAndPrepareReplacement(s.f.sqlite, s.owner, invoiceId, {
      expectedVersion: Number(before.version),
      idempotencyKey: 'cancel-request-0001',
    });
    expect(result).toMatchObject({
      cancelledInvoiceId: invoiceId,
      cancelledNumber: before.invoice_number,
      reason: 'No reason provided.',
      released: { time: 2, expense: 0, milestone: 0, extraDays: 0, extraMonths: 0 },
      replayed: false,
      newInvoice: {
        projectId: s.f.project.id,
        periodStart: '2026-08-01',
        periodEnd: '2026-08-31',
        stream: 'labor',
        replacesInvoiceId: invoiceId,
        prefill: {
          lineGrouping: 'worker',
          extrasOn: 'setting',
          title: 'Overhaul line 3',
          recipients: { to: ['clarissa@khs.example'], cc: ['copy@khs.example'] },
        },
      },
    });
    // No amount override (and no days adjustment) is part of the prefill; the office is (R3).
    expect(Object.keys(result.newInvoice.prefill).sort()).toEqual(
      ['extrasOn', 'lineGrouping', 'officeId', 'purchaseNo', 'recipients', 'title'].sort(),
    );
    expect(result.newInvoice.prefill.officeId).toBeNull();
    const settings = cancelledInvoiceSettings(s.f.sqlite, s.owner, s.f.project.id, invoiceId);
    expect(settings).toMatchObject({
      title: 'Overhaul line 3', recipients: { to: ['clarissa@khs.example'], cc: ['copy@khs.example'] },
    });
    expect(cancelledInvoiceSettings(s.f.sqlite, s.owner, 'unrelated-project', invoiceId)).toBeNull();
    expect(() => cancelledInvoiceSettings(s.f.sqlite, s.worker, s.f.project.id, invoiceId))
      .toThrow(AccessDeniedError);
    const after = s.row(invoiceId);
    expect(after.state).toBe('void');
    // History unchanged: snapshot, number, total and PDF hash.
    expect({ ...after, state: before.state, version: before.version }).toEqual(before);
    for (const id of [t1, t2])
      expect(s.f.sqlite.prepare('SELECT invoice_id,billing_status FROM time_entry WHERE id=?').get(id)).toEqual({
        invoice_id: null,
        billing_status: 'unlocked',
      });
    expect(
      s.f.sqlite.prepare('SELECT COUNT(*) n FROM invoice_void_source_release WHERE invoice_id=?').get(invoiceId),
    ).toEqual({ n: 2 });
    const audit = s.f.sqlite
      .prepare("SELECT action,metadata_json FROM audit_event WHERE entity_id=? AND action='invoice.void'")
      .all(invoiceId) as Row[];
    expect(audit).toHaveLength(1);
    expect(JSON.parse(String(audit[0]!.metadata_json))).toMatchObject({ reason: 'No reason provided.' });
    // The records are ready to invoice again.
    expect(quickInvoicePreview(s.context(s.finance), { projectId: s.f.project.id, ...period }).state).toBe('ready');
  });

  it('answers the same request key with the same result and no second void (CR7)', () => {
    const s = setup();
    s.time('2026-08-20', 60);
    const invoiceId = s.issue('r2-cancel-2');
    const version = Number(s.row(invoiceId).version);
    const input = { expectedVersion: version, reason: 'Wrong hours', idempotencyKey: 'cancel-request-0002' };
    const first = cancelInvoiceAndPrepareReplacement(s.f.sqlite, s.finance, invoiceId, input);
    const second = cancelInvoiceAndPrepareReplacement(s.f.sqlite, s.finance, invoiceId, input);
    expect(() => s.f.repository.voidInvoice(s.finance, invoiceId, input.reason, 'cancel-replace:' + input.idempotencyKey)).not.toThrow();
    expect(() => s.f.repository.voidInvoice(s.finance, invoiceId, 'Different note', 'cancel-replace:' + input.idempotencyKey)).toThrow(/already used/);
    expect(second).toEqual({ ...first, replayed: true });
    expect(
      s.f.sqlite.prepare("SELECT COUNT(*) n FROM invoice_event WHERE invoice_id=? AND event_type='void'").get(invoiceId),
    ).toEqual({ n: 1 });
    expect(() =>
      cancelInvoiceAndPrepareReplacement(s.f.sqlite, s.finance, invoiceId, { ...input, reason: 'Other reason' }),
    ).toThrow(/already used/u);
  });

  it('refuses a changed version, payments, a credit note and a non-issued invoice with a code and writes nothing (CR6)', () => {
    const s = setup();
    s.time('2026-08-20', 60);
    const invoiceId = s.issue('r2-cancel-3');
    const version = Number(s.row(invoiceId).version);
    const attempt = (key: string, expectedVersion = version) => {
      try {
        cancelInvoiceAndPrepareReplacement(s.f.sqlite, s.owner, invoiceId, { expectedVersion, idempotencyKey: key });
      } catch (error) {
        expect(error).toBeInstanceOf(InvoiceLifecycleBlockedError);
        return error as InvoiceLifecycleBlockedError;
      }
      throw new Error('refusal expected');
    };
    expect(attempt('cancel-changed-01', version + 7).code).toBe('CHANGED');

    s.f.v3.recordPayment(s.finance, {
      invoiceId,
      amountMinor: 1000n,
      currency: 'EUR',
      receivedAt: new Date().toISOString(),
      idempotencyKey: 'r2-payment-0001',
    });
    const paid = attempt('cancel-payment-01', Number(s.row(invoiceId).version));
    expect(paid.code).toBe('HAS_PAYMENTS');
    expect(paid.fix?.href).toContain('#payments');
    expect(cancelInvoicePreview(s.f.sqlite, s.owner, invoiceId).blocked?.code).toBe('HAS_PAYMENTS');

    const s2 = setup();
    s2.time('2026-08-20', 60);
    const second = s2.issue('r2-cancel-4');
    const credit = s2.f.repository.createInvoiceAdjustment(s2.finance, {
      originalInvoiceId: second,
      adjustmentType: 'credit',
      amountMinor: 500n,
      reason: 'Goodwill',
      idempotencyKey: 'r2-credit-0001',
    });
    for (const repository of [s2.f.repository, s2.f.v3])
      expect(() => repository.voidInvoice(s2.finance, second, '', 'linked-credit-blocked')).toThrow(/credit note/);
    try {
      cancelInvoiceAndPrepareReplacement(s2.f.sqlite, s2.owner, second, {
        expectedVersion: Number(s2.row(second).version),
        idempotencyKey: 'cancel-credit-0001',
      });
      throw new Error('refusal expected');
    } catch (error) {
      expect((error as InvoiceLifecycleBlockedError).code).toBe('HAS_CREDIT_NOTE');
      expect((error as InvoiceLifecycleBlockedError).fix?.href).toContain(credit.id);
    }
    try {
      cancelInvoiceAndPrepareReplacement(s2.f.sqlite, s2.owner, credit.id, {
        expectedVersion: Number(s2.row(credit.id).version),
        idempotencyKey: 'cancel-draft-00001',
      });
      throw new Error('refusal expected');
    } catch (error) {
      expect((error as InvoiceLifecycleBlockedError).code).toBe('NOT_ISSUED');
    }
    expect(s.row(invoiceId).state).not.toBe('void');
    expect(s2.row(second).state).not.toBe('void');
    expect(s.f.sqlite.prepare("SELECT COUNT(*) n FROM invoice_event WHERE event_type='void'").get()).toEqual({ n: 0 });
    expect(s2.f.sqlite.prepare("SELECT COUNT(*) n FROM invoice_event WHERE event_type='void'").get()).toEqual({ n: 0 });
  });

  it('is limited to Owner and Finance with a live session', () => {
    const s = setup();
    s.time('2026-08-20', 60);
    const invoiceId = s.issue('r2-cancel-5');
    const version = Number(s.row(invoiceId).version);
    for (const principal of [s.worker, s.f.manager, s.f.outsider, { ...s.owner, sessionId: undefined }])
      expect(() =>
        cancelInvoiceAndPrepareReplacement(s.f.sqlite, principal, invoiceId, {
          expectedVersion: version,
          idempotencyKey: 'cancel-role-00001',
        }),
      ).toThrow(AccessDeniedError);
    expect(s.row(invoiceId).state).not.toBe('void');
  });

  it('hides cancelled invoices by default and links the replacement both ways (CR4, CR5, CR9)', () => {
    const s = setup();
    s.time('2026-08-20', 60);
    const invoiceId = s.issue('r2-cancel-6');
    cancelInvoiceAndPrepareReplacement(s.f.sqlite, s.owner, invoiceId, {
      expectedVersion: Number(s.row(invoiceId).version),
      idempotencyKey: 'cancel-request-0006',
    });
    const list = s.f.repository.listInvoices(s.finance);
    expect(filterInvoicesForList(list).rows.map((row) => row.id)).not.toContain(invoiceId);
    expect(filterInvoicesForList(list).cancelledCount).toBe(1);
    expect(filterInvoicesForList(list, { includeCancelled: true }).rows.map((row) => row.id)).toContain(invoiceId);
    expect(includeCancelledFromQuery(new URLSearchParams(''))).toBe(false);
    expect(includeCancelledFromQuery(new URLSearchParams('cancelled=show'))).toBe(true);

    // Closed New invoice without issuing: still cancelled, "not replaced yet".
    let states = invoiceReplacementStates(s.f.sqlite, [{ id: invoiceId, state: 'void' }]);
    expect(states.get(invoiceId)).toMatchObject({ pendingReplacement: true, replacedBy: null });

    const replacement = s.issue('r2-cancel-6-new');
    linkReplacement(s.context(s.owner) as never, s.f.project.id, replacement, invoiceId);
    states = invoiceReplacementStates(s.f.sqlite, [
      { id: invoiceId, state: 'void' },
      { id: replacement, state: String(s.row(replacement).state) },
    ]);
    expect(states.get(invoiceId)).toMatchObject({
      pendingReplacement: false,
      replacedBy: { invoiceId: replacement, number: s.row(replacement).invoice_number },
    });
    expect(states.get(replacement)).toMatchObject({
      replaces: { invoiceId, number: s.row(invoiceId).invoice_number },
    });
    // The next number is used; the cancelled number is not reused.
    expect(s.row(replacement).invoice_number).not.toBe(s.row(invoiceId).invoice_number);
  });
});
