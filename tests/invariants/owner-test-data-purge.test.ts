import { afterEach, describe, expect, it } from 'vitest';
import { AccessDeniedError, ConflictError, OwnerTestDataPurge, ValidationError } from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { quickInvoicePreview } from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceIssue } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';
import { readCashMovements } from '../../apps/portal/src/lib/server/cash-calendar.ts';

/**
 * Owner decision 2026-12-02: test records (issued invoices, payments, credit notes, expenses,
 * reimbursements, hours, settlements) can be deleted for good by the Owner, and the numbers
 * of deleted invoices can be used again.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'purge');
  const worker = stepUpB5Principal(f.sqlite, f.worker, 'purge');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'purge');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 10000n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'PRG',
    legalName: 'Purge issuer',
    currency: 'EUR',
    billingAddress: 'Madrid test address',
    companyIdentifiers: 'PRG-ISSUER',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Purge issuer',
    taxIdentifier: 'PRG-ISSUER',
    addressLine1: 'Madrid test address',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Purge fixture authority',
    idempotencyKey: 'purge-issuer-revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Purge fixture authority',
    idempotencyKey: 'purge-issuer-assignment',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: 'A',
    digits: 4,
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
  const time = (date: string, minutes = 480) => {
    const row = f.repository.createTimeEntry(worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: `Test work ${date}`,
    });
    f.repository.submitTime(worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
    return row.id;
  };
  const context = (principal: typeof owner) =>
    ({ sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal }) as unknown as Parameters<
      typeof quickInvoicePreview
    >[0];
  const issue = (periodStart: string, periodEnd: string, key: string, number?: string) => {
    const scope = { projectId: f.project.id, periodStart, periodEnd };
    const preview = quickInvoicePreview(context(owner), scope);
    expect(preview.state).toBe('ready');
    const issued = quickInvoiceIssue(context(owner), {
      ...scope,
      expectedTotalMinor: preview.totalMinor,
      requestKey: key,
      locale: 'en',
      ...(number ? {} : {}),
    });
    if (!issued.ok) throw new Error(`issue failed: ${issued.reason}`);
    return issued;
  };
  const purge = new OwnerTestDataPurge(f.sqlite);
  const run = (target: Parameters<OwnerTestDataPurge['preview']>[1]) => {
    const plan = purge.preview(owner, target);
    return purge.purge(owner, target, { reason: 'Created to try the portal', confirmation: plan.confirmation, fingerprint: plan.fingerprint });
  };
  return { f, owner, finance, worker, entity, time, issue, purge, run, context };
}

const count = (env: ReturnType<typeof setup>, sql: string, ...params: unknown[]) =>
  Number((env.f.sqlite.prepare(sql).get(...(params as never[])) as { n: number }).n);

describe('owner test data purge', () => {
  it('deletes a paid issued invoice with payment, reversal and credit note; its hours become open again', () => {
    const env = setup();
    const { f, finance } = env;
    const hours = [env.time('2026-08-03'), env.time('2026-08-04')];
    const issued = env.issue('2026-08-01', '2026-08-31', 'purge-paid');
    expect(issued.number).toBe('A-2026-0001');
    const payment = f.v3.recordPayment(finance, {
      invoiceId: issued.invoiceId,
      amountMinor: 160000n,
      currency: 'EUR',
      receivedAt: new Date().toISOString(),
      idempotencyKey: 'purge-payment',
    });
    f.v3.reversePayment(finance, {
      paymentId: (f.sqlite.prepare('SELECT id FROM payment WHERE invoice_id=?').get(issued.invoiceId) as { id: string }).id,
      amountMinor: 1000n,
      effectiveAt: new Date().toISOString(),
      reasonCode: 'bank_return',
      reason: 'Partial return for the test',
      idempotencyKey: 'purge-reversal',
    });
    void payment;
    const credit = f.repository.createInvoiceAdjustment(finance, {
      originalInvoiceId: issued.invoiceId,
      adjustmentType: 'credit',
      amountMinor: 500n,
      reason: 'Test credit note',
      idempotencyKey: 'purge-credit',
    });
    const plan = env.purge.preview(env.owner, { kind: 'invoice', id: issued.invoiceId });
    expect(plan.confirmation).toBe('A-2026-0001');
    expect(plan.blockers).toEqual([]);
    expect(plan.invoices.length).toBeGreaterThanOrEqual(2);
    expect(plan.payments.count).toBe(1);
    expect(plan.payments.reversals).toBe(1);
    expect(plan.released.timeEntries).toBe(2);
    expect(plan.freedNumbers).toContain('A-2026-0001');
    // Wrong confirmation or a stale preview changes nothing.
    expect(() =>
      env.purge.purge(env.owner, { kind: 'invoice', id: issued.invoiceId }, { reason: 'Test data', confirmation: 'A-2026-0002', fingerprint: plan.fingerprint }),
    ).toThrow(ValidationError);
    expect(() =>
      env.purge.purge(env.owner, { kind: 'invoice', id: issued.invoiceId }, { reason: 'Test data', confirmation: plan.confirmation, fingerprint: 'x' }),
    ).toThrow(ConflictError);
    const triggersBefore = count(env, "SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger'");
    env.run({ kind: 'invoice', id: issued.invoiceId });
    expect(count(env, 'SELECT COUNT(*) n FROM invoice')).toBe(0);
    expect(count(env, 'SELECT COUNT(*) n FROM invoice_line')).toBe(0);
    expect(count(env, 'SELECT COUNT(*) n FROM payment')).toBe(0);
    expect(count(env, 'SELECT COUNT(*) n FROM invoice_payment_reversal_event')).toBe(0);
    expect(count(env, 'SELECT COUNT(*) n FROM invoice_adjustment')).toBe(0);
    expect(count(env, "SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger'")).toBe(triggersBefore);
    expect(count(env, `SELECT COUNT(*) n FROM time_entry WHERE invoice_id IS NULL AND id IN (?,?)`, ...hours)).toBe(2);
    expect(count(env, "SELECT COUNT(*) n FROM audit_event WHERE action='owner.test_data.purge' AND entity_id=?", issued.invoiceId)).toBe(1);
    void credit;
    // Guards are back: an ordinary issued invoice still cannot be deleted directly.
    const again = env.issue('2026-08-01', '2026-08-31', 'purge-again');
    expect(again.number).toBe('A-2026-0001');
    expect(() => f.sqlite.prepare('DELETE FROM invoice WHERE id=?').run(again.invoiceId)).toThrow();
    // The cash calendar no longer shows the deleted invoice.
    const movements = readCashMovements({ sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal: env.owner } as never);
    expect(movements.filter((movement) => movement.sourceId === issued.invoiceId)).toEqual([]);
  });

  it('deletes an invoice together with its hours, and frees the last number for the next invoice', () => {
    const env = setup();
    env.time('2026-08-03');
    const first = env.issue('2026-08-01', '2026-08-15', 'purge-a1');
    env.time('2026-08-20');
    const second = env.issue('2026-08-16', '2026-08-31', 'purge-a2');
    expect([first.number, second.number]).toEqual(['A-2026-0001', 'A-2026-0002']);
    env.run({ kind: 'invoice', id: second.invoiceId, includeSources: true });
    expect(count(env, "SELECT COUNT(*) n FROM time_entry WHERE work_date='2026-08-20'")).toBe(0);
    env.time('2026-08-21');
    const next = env.issue('2026-08-16', '2026-08-31', 'purge-a2-again');
    expect(next.number).toBe('A-2026-0002');
  });

  it('frees a number in the middle of the series so the owner can type it on a draft', () => {
    const env = setup();
    const { f } = env;
    env.time('2026-08-03');
    const first = env.issue('2026-08-01', '2026-08-15', 'purge-m1');
    env.time('2026-08-20');
    env.issue('2026-08-16', '2026-08-31', 'purge-m2');
    env.run({ kind: 'invoice', id: first.invoiceId });
    // The counter stays after A-2026-0002; A-2026-0001 is free to be typed.
    const preview = quickInvoicePreview(env.context(env.owner), { projectId: f.project.id, periodStart: '2026-08-01', periodEnd: '2026-08-15' });
    const created = f.repository.createInvoiceDraft(env.owner, preview.stream!.id, '2026-08-01', '2026-08-15');
    const version = (f.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(created.id) as { version: number }).version;
    f.repository.setDraftInvoiceNumber(env.owner, created.id, { expectedVersion: version, number: 'A-2026-0001' });
    f.repository.approveInvoiceDraft(env.owner, created.id);
    f.repository.issueInvoice(env.owner, created.id, 'en');
    expect((f.sqlite.prepare('SELECT invoice_number n FROM invoice WHERE id=?').get(created.id) as { n: string }).n).toBe('A-2026-0001');
  });

  it('deletes an expense that was reimbursed, or only its reimbursement', () => {
    const env = setup();
    const { f, worker } = stepWorker(env);
    const make = (date: string) => {
      const row = f.repository.createExpense(worker, {
        projectId: f.project.id,
        spentOn: date,
        vendor: 'Hotel',
        category: 'hotel',
        description: 'Test stay',
        currency: 'EUR',
        amountMinor: 5000n,
        whoPaid: 'worker',
        receiptRequired: false,
      });
      f.repository.submitExpense(worker, row.id, row.version);
      f.repository.operationalApproveExpense(f.manager, row.id, 'approved');
      // No assignment expense policy in this fixture: the full amount is owed to the worker.
      f.sqlite.prepare('UPDATE expense SET expense_policy_required=0 WHERE id=?').run(row.id);
      f.v3.recordReimbursement(env.finance, { expenseId: row.id, reference: `TRF-${date}` });
      return row.id;
    };
    const kept = make('2026-08-05');
    const gone = make('2026-08-06');
    env.run({ kind: 'reimbursement', expenseId: kept });
    expect(f.sqlite.prepare('SELECT reimbursement_state s,reimbursed_at r FROM expense WHERE id=?').get(kept)).toEqual({ s: 'pending', r: null });
    const plan = env.purge.preview(env.owner, { kind: 'expense', id: gone });
    expect(plan.reimbursements).toHaveLength(1);
    env.run({ kind: 'expense', id: gone });
    expect(count(env, 'SELECT COUNT(*) n FROM expense WHERE id=?', gone)).toBe(0);
  });

  it('deletes hours inside a worker pay settlement together with the settlement and its payments', () => {
    const env = setup();
    const { f } = env;
    const id = env.time('2026-08-03');
    let rule = (f.sqlite.prepare('SELECT id FROM compensation_rule WHERE worker_id=? LIMIT 1').get(f.worker.userId) as { id: string } | undefined)?.id;
    if (!rule) {
      rule = 'rule-test';
      f.sqlite
        .prepare(
          "INSERT INTO compensation_rule(id,worker_id,project_id,currency,rate_minor,rate_basis,effective_from,created_at,updated_at) VALUES(?,?,?,'EUR',2500,'hourly','2026-01-01','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')",
        )
        .run(rule, f.worker.userId, f.project.id);
    }
    f.sqlite
      .prepare(
        `INSERT INTO compensation_settlement(id,worker_id,project_id,compensation_rule_id,period_start,period_end,source_basis,source_amount_minor,percentage_bps,amount_minor,currency,state,settled_at,created_at,updated_at)
         SELECT 'settlement-test',?,?,?,'2026-08-01','2026-08-31','hours',0,0,20000,'EUR','settled','2026-09-01T00:00:00Z','2026-09-01T00:00:00Z','2026-09-01T00:00:00Z'`,
      )
      .run(f.worker.userId, f.project.id, rule);
    f.sqlite
      .prepare(
        `INSERT INTO worker_compensation_payment_event(id,settlement_id,event_type,payee_kind,payee_user_id,amount_minor,currency,paid_on,reference,created_by,created_at,idempotency_key)
         VALUES('pay-test','settlement-test','payment','person',?,5000,'EUR','2026-09-02','TRF-1',?,'2026-09-02T00:00:00Z','pay-test')`,
      )
      .run(f.worker.userId, env.owner.userId);
    const plan = env.purge.preview(env.owner, { kind: 'time_entry', id });
    expect(plan.settlements.map((s) => s.id)).toEqual(['settlement-test']);
    env.run({ kind: 'time_entry', id });
    expect(count(env, "SELECT COUNT(*) n FROM compensation_settlement WHERE id='settlement-test'")).toBe(0);
    expect(count(env, "SELECT COUNT(*) n FROM worker_compensation_payment_event WHERE settlement_id='settlement-test'")).toBe(0);
    expect(count(env, 'SELECT COUNT(*) n FROM time_entry WHERE id=?', id)).toBe(0);
  });

  it('blocks hours on another invoice and denies every role but the owner', () => {
    const env = setup();
    const id = env.time('2026-08-03');
    env.issue('2026-08-01', '2026-08-31', 'purge-block');
    expect(env.purge.preview(env.owner, { kind: 'time_entry', id }).blockers[0]).toMatch(/Delete that invoice first/u);
    for (const principal of [env.finance, env.f.manager, env.worker])
      expect(() => env.purge.preview(principal, { kind: 'time_entry', id })).toThrow(AccessDeniedError);
  });
});

function stepWorker(env: ReturnType<typeof setup>) {
  return { f: env.f, worker: env.worker };
}
