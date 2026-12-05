import { afterEach, describe, expect, it } from 'vitest';
import type { Principal } from '@ja/domain';
import {
  AccessDeniedError,
  AssignmentExtrasRepository,
  ConflictError,
  FinanceEngine,
  assignmentExtrasCheck,
  billToClientImpact,
  setAssignmentBillToClient,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  liveB5Principal,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Item 30 (plan 10 section 7): "Billed to the client" per person on a project. A crew chief
 * switched off is paid and costed as usual, but his hours and his client per diem never reach
 * a client invoice or "Ready to invoice". Issued invoices never change.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'bill');
  const finance = stepUpB5Principal(base.sqlite, base.finance, 'bill');
  // The chief is the fixture worker; a second (billed) crew member joins the project.
  base.repository.assignWorker(base.owner, {
    projectId: base.project.id,
    workerId: 'b5-outsider',
    startsOn: '2026-01-01',
  });
  const crew = liveB5Principal(base.sqlite, base.repository.principalFor('b5-outsider'));
  const chief = base.worker;
  for (const person of [chief, crew]) {
    base.v3.createClientLaborRate(finance, {
      projectId: base.project.id,
      workerId: person.userId,
      currency: 'EUR',
      hourlyRateMinor: 6000n,
      rateBasis: 'hourly',
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-08-01',
    });
    base.v3.createInternalCostRule(finance, {
      workerId: person.userId,
      projectId: base.project.id,
      currency: 'EUR',
      hourlyRateMinor: 1500n,
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-08-01',
    });
    base.v3.createCompensationRule(finance, {
      workerId: person.userId,
      projectId: base.project.id,
      currency: 'EUR',
      ruleType: 'Hourly',
      rateMinor: 2000n,
      overtimeMethod: 'NONE',
      travelMethod: 'BASE',
      effectiveFrom: '2026-08-01',
    });
  }
  const entity = base.repository.createLegalEntity(owner, {
    code: 'NBIL',
    legalName: 'Not billed issuer',
    currency: 'EUR',
    billingAddress: 'Test Street 1, Madrid',
    companyIdentifiers: 'ES-NBIL-TEST',
  });
  const revision = base.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Not billed issuer S.L.',
    taxIdentifier: 'ESB12345678',
    registrationIdentifier: 'NBIL-TEST-001',
    addressLine1: 'Test Street 1',
    locality: 'Madrid',
    region: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Bill-to-client test issuer',
    idempotencyKey: 'bill-to-client:revision',
  });
  base.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: base.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Bind the test project',
    idempotencyKey: 'bill-to-client:assignment',
  });
  const tax = base.repository.createTaxProfile(finance, {
    name: 'Zero tax',
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
    components: [{ name: 'No tax', basisPoints: 0 }],
  });
  const rule = base.repository.createBillingRule(finance, {
    projectId: base.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    includeExpenses: false,
    cadenceType: 'custom',
    taxProfileId: tax.id,
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
  });
  base.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: 'NBIL',
    digits: 6,
    effectiveFrom: '2026-01-01',
    accountantApprovedAt: '2026-01-01T00:00:00.000Z',
  });
  const memberOf = (userId: string) =>
    base.sqlite
      .prepare('SELECT id,version FROM project_member WHERE project_id=? AND user_id=?')
      .get(base.project.id, userId) as { id: string; version: number };
  const time = (person: Principal, date: string, minutes = 480) => {
    const row = base.repository.createTimeEntry(person, {
      projectId: base.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: `Work ${date}`,
    });
    base.repository.submitTime(person, row.id, row.version);
    base.repository.operationalApproveTime(base.manager, row.id, 'approved');
    base.repository.financeApproveTime(finance, row.id, true);
    return row.id;
  };
  const dryRun = (start: string, end: string) => {
    const result = base.repository.invoiceDraftDryRun(finance, rule.id, start, end);
    if (!result.ok) throw new Error(`Dry run blocked: ${JSON.stringify(result.reasons)}`);
    return result;
  };
  const timeSources = (result: ReturnType<typeof dryRun>) =>
    result.lines.filter((line) => line.sourceType === 'time').map((line) => line.sourceId);
  const extraLines = (result: ReturnType<typeof dryRun>) =>
    result.lines.filter((line) =>
      Boolean(JSON.parse(line.snapshotJson ?? '{}').extraKind as string | undefined),
    );
  const setBilled = (billToClient: boolean, by: Principal = owner, reason = 'Crew chief') => {
    const member = memberOf(chief.userId);
    return setAssignmentBillToClient(base.sqlite, by, {
      projectId: base.project.id,
      assignmentId: member.id,
      version: member.version,
      billToClient,
      reason,
    });
  };
  const finance3 = () =>
    base.v3.projectFinance(finance, base.project.id) as Record<string, unknown>;
  return {
    ...base,
    owner,
    finance,
    chief,
    crew,
    rule,
    memberOf,
    time,
    dryRun,
    timeSources,
    extraLines,
    setBilled,
    finance3,
  };
}

describe('"Billed to the client" per person (item 30)', () => {
  it('switched off: no hours or client per diem on the invoice, pay and cost unchanged', () => {
    const f = setup();
    new AssignmentExtrasRepository(f.sqlite).set(f.owner, {
      projectMemberId: f.memberOf(f.chief.userId).id,
      expectedVersion: 0,
      perDiemClientMinor: '5000',
      perDiemWorkerMinor: '3000',
    });
    const chiefA = f.time(f.chief, '2026-08-03');
    const chiefB = f.time(f.chief, '2026-08-04');
    const crewA = f.time(f.crew, '2026-08-03');
    const before = f.dryRun('2026-08-01', '2026-08-15');
    expect(f.timeSources(before).sort()).toEqual([chiefA, chiefB, crewA].sort());
    expect(f.extraLines(before)).toHaveLength(1);
    const payBefore = f.v3.workerPay(f.chief, '2026-08-01', '2026-08-15');
    const financeBefore = f.finance3();
    // R4 finance engine (cost lines): income and cost of the chief, by side.
    const engine = () => {
      const lines = new FinanceEngine(f.sqlite)
        .projectEconomics(f.project.id, '2026-08-01', '2026-08-15', f.finance)
        .lines.filter((line) => line.workerId === f.chief.userId);
      const sum = (side: 'income' | 'cost') =>
        lines.filter((line) => line.side === side).reduce((total, line) => total + BigInt(line.amountMinor), 0n);
      return { income: sum('income'), cost: sum('cost') };
    };
    const engineBefore = engine();
    expect(engineBefore.income).toBe(96000n + 2n * 5000n);
    expect(engineBefore.cost).toBeGreaterThan(0n);

    const saved = f.setBilled(false);
    expect(saved).toMatchObject({
      billToClient: false,
      impact: { approvedEntries: 2, approvedMinutes: 960, draftInvoices: 0 },
    });
    const audit = f.sqlite
      .prepare(
        "SELECT entity_id,before_json,after_json,reason,details_json FROM audit_event WHERE action='assignment.bill_to_client_change'",
      )
      .all() as Array<Record<string, string>>;
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ entity_id: f.memberOf(f.chief.userId).id, reason: 'Crew chief' });
    expect(JSON.parse(audit[0]!.details_json)).toMatchObject({
      before: { billToClient: true },
      after: { billToClient: false },
      approvedEntries: 2,
    });

    // Invoice: only the crew member's 8 h; no line at all for the chief, no client per diem.
    const after = f.dryRun('2026-08-01', '2026-08-15');
    expect(f.timeSources(after)).toEqual([crewA]);
    expect(f.extraLines(after)).toEqual([]);
    expect(after.totals.subtotalMinor).toBe('48000');
    expect(JSON.stringify(after.lines)).not.toContain(chiefA);
    expect(
      f.repository.billingReadiness(f.finance, f.rule.id, '2026-08-01', '2026-08-15')
        .assignmentExtras,
    ).toEqual([]);
    // Stored hours are not rewritten.
    expect(
      f.sqlite
        .prepare('SELECT DISTINCT billability_state state FROM time_entry WHERE worker_id=?')
        .all(f.chief.userId),
    ).toEqual([{ state: 'billable' }]);

    // Pay (hours and worker per diem) is identical.
    const payAfter = f.v3.workerPay(f.chief, '2026-08-01', '2026-08-15');
    expect(payAfter.estimatedApprovedMinor).toBe(payBefore.estimatedApprovedMinor);
    expect(payAfter.estimatedApprovedMinor).toBe(String(2 * 8 * 2000 + 2 * 3000));
    // Cost unchanged; income and "Ready to invoice" lose exactly his 16 h.
    const financeAfter = f.finance3();
    expect(financeAfter.directLaborCostMinor).toBe(financeBefore.directLaborCostMinor);
    expect(financeAfter.workerCompensationMinor).toBe(financeBefore.workerCompensationMinor);
    expect(BigInt(String(financeBefore.laborRevenueMinor)) - BigInt(String(financeAfter.laborRevenueMinor))).toBe(96000n);
    expect(BigInt(String(financeBefore.approvedUnbilledWipMinor)) - BigInt(String(financeAfter.approvedUnbilledWipMinor))).toBe(96000n);
    // R4 finance engine: no income for his hours or client per diem; his cost stays.
    expect(engine()).toEqual({ income: 0n, cost: engineBefore.cost });
    // The per diem check: client side empty, worker side unchanged.
    const check = assignmentExtrasCheck(f.sqlite, f.memberOf(f.chief.userId).id);
    expect(check.totals).toMatchObject({ clientMinor: '0', workerMinor: '6000' });
  });

  it('new hours of a not-billed person (also sent later from a draft) stay off the invoice', () => {
    const f = setup();
    f.setBilled(false);
    // An unsent draft of his never blocks the invoice.
    f.repository.createTimeEntry(f.chief, {
      projectId: f.project.id,
      workDate: '2026-08-05',
      category: 'regular',
      minutes: 240,
      summary: 'Offline draft',
    });
    const crewA = f.time(f.crew, '2026-08-03');
    expect(f.timeSources(f.dryRun('2026-08-01', '2026-08-15'))).toEqual([crewA]);
    f.time(f.chief, '2026-08-06');
    expect(f.timeSources(f.dryRun('2026-08-01', '2026-08-15'))).toEqual([crewA]);
    // A period with only his hours has nothing to invoice.
    f.time(f.chief, '2026-08-20');
    expect(
      f.repository.invoiceDraftDryRun(f.finance, f.rule.id, '2026-08-16', '2026-08-31'),
    ).toMatchObject({ ok: false, reasons: [{ code: 'no_billable_sources' }] });
  });

  it('switching back on returns his un-invoiced hours to the invoice, billed once', () => {
    const f = setup();
    const chiefA = f.time(f.chief, '2026-08-03');
    f.setBilled(false);
    expect(
      f.repository.invoiceDraftDryRun(f.finance, f.rule.id, '2026-08-01', '2026-08-15'),
    ).toMatchObject({ ok: false, reasons: [{ code: 'no_billable_sources' }] });
    const back = f.setBilled(true, f.finance, '');
    expect(back).toMatchObject({ billToClient: true, impact: { approvedEntries: 1 } });
    const draft = f.repository.createInvoiceDraft(f.finance, f.rule.id, '2026-08-01', '2026-08-15');
    const lines = f.sqlite
      .prepare("SELECT source_id FROM invoice_line WHERE invoice_id=? AND source_type='time'")
      .all(draft.id);
    expect(lines).toEqual([{ source_id: chiefA }]);
    // A stale version is refused; an unchanged value writes nothing.
    expect(() =>
      setAssignmentBillToClient(f.sqlite, f.owner, {
        projectId: f.project.id,
        assignmentId: f.memberOf(f.chief.userId).id,
        version: 1,
        billToClient: false,
      }),
    ).toThrow(ConflictError);
    const version = f.memberOf(f.chief.userId).version;
    f.setBilled(true);
    expect(f.memberOf(f.chief.userId).version).toBe(version);
  });

  it('never changes an issued invoice; a draft holding his hours turns stale and loses them', () => {
    const f = setup();
    const chiefA = f.time(f.chief, '2026-08-03');
    const crewA = f.time(f.crew, '2026-08-03');
    const issued = f.repository.createInvoiceDraft(f.finance, f.rule.id, '2026-08-01', '2026-08-15');
    f.repository.approveInvoiceDraft(f.finance, issued.id);
    expect(f.repository.issueInvoice(f.finance, issued.id)).toMatchObject({ issued: true });
    const snapshot = () => ({
      invoice: f.sqlite
        .prepare(
          'SELECT state,invoice_number,subtotal_minor,total_minor,snapshot_json FROM invoice WHERE id=?',
        )
        .get(issued.id),
      lines: f.sqlite
        .prepare('SELECT * FROM invoice_line WHERE invoice_id=? ORDER BY rowid')
        .all(issued.id),
      sources: f.sqlite
        .prepare('SELECT id,invoice_id FROM time_entry WHERE id IN (?,?) ORDER BY id')
        .all(chiefA, crewA),
    });
    const issuedBefore = snapshot();
    expect(issuedBefore.lines.map((line) => line.source_id).sort()).toEqual([chiefA, crewA].sort());

    // A draft of the next period holds his hours.
    const chiefB = f.time(f.chief, '2026-08-20');
    const crewB = f.time(f.crew, '2026-08-20');
    const draft = f.repository.createInvoiceDraft(f.finance, f.rule.id, '2026-08-16', '2026-08-31');
    expect(billToClientImpact(f.sqlite, f.memberOf(f.chief.userId).id)).toEqual({
      approvedEntries: 1,
      approvedMinutes: 480,
      draftInvoices: 1,
    });

    f.setBilled(false);
    expect(snapshot()).toEqual(issuedBefore);
    const dry = f.repository.invoiceIssueDryRun(f.finance, draft.id);
    expect(dry.ok).toBe(false);
    if (!dry.ok) expect(dry.reasons[0]).toEqual({ code: 'stale_billing_configuration' });
    const version = Number(
      (f.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(draft.id) as { version: number })
        .version,
    );
    const rebuilt = f.repository.refreshInvoiceDraft(f.finance, draft.id, version);
    const rebuiltSources = f.sqlite
      .prepare("SELECT source_id FROM invoice_line WHERE invoice_id=? AND source_type='time'")
      .all(rebuilt.id)
      .map((row) => row.source_id);
    expect(rebuiltSources).toEqual([crewB]);
    expect(rebuiltSources).not.toContain(chiefB);
    // Switching back does not touch the issued invoice either.
    f.setBilled(true);
    expect(snapshot()).toEqual(issuedBefore);
  });

  it('customer period report leaves him off (invoiced hours stay); internal report keeps him', () => {
    const f = setup();
    const chiefA = f.time(f.chief, '2026-08-03');
    const crewA = f.time(f.crew, '2026-08-03');
    const issued = f.repository.createInvoiceDraft(f.finance, f.rule.id, '2026-08-01', '2026-08-15');
    f.repository.approveInvoiceDraft(f.finance, issued.id);
    expect(f.repository.issueInvoice(f.finance, issued.id)).toMatchObject({ issued: true });
    const issuedInvoice = () =>
      f.sqlite
        .prepare('SELECT state,invoice_number,total_minor,snapshot_json FROM invoice WHERE id=?')
        .get(issued.id);
    const issuedBefore = issuedInvoice();
    const chiefB = f.time(f.chief, '2026-08-20');
    const crewB = f.time(f.crew, '2026-08-20');
    const stamp = '2026-09-01T10:00:00.000Z';
    for (const audience of ['internal', 'customer'] as const)
      f.sqlite
        .prepare(
          `INSERT INTO period_report(id,project_id,period_start,period_end,audience,report_type,state,
             snapshot_json,snapshot_version,snapshot_sha256,created_by,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(`nb-${audience}`, f.project.id, '2026-08-01', '2026-08-31', audience, 'periodic',
          'draft', '{}', 1, null, f.finance.userId, stamp, stamp);
    const refresh = () => {
      const reports = f.v3.refreshPeriodReports(f.finance, {
        projectId: f.project.id,
        periodStart: '2026-08-01',
        periodEnd: '2026-08-31',
      });
      const ids = (audience: string) =>
        (
          (reports.find((report) => report.audience === audience)!.snapshot.timeSummary ??
            []) as Array<{ id: string }>
        )
          .map((row) => row.id)
          .sort();
      return { customer: ids('customer'), internal: ids('internal') };
    };
    const all = [chiefA, chiefB, crewA, crewB].sort();
    expect(refresh()).toEqual({ customer: all, internal: all });

    f.setBilled(false);
    const after = refresh();
    // His un-invoiced hours leave the customer hour sheet; the 3 Aug hours already on the
    // issued invoice stay so the signed report keeps covering that invoice.
    expect(after.customer).toEqual([chiefA, crewA, crewB].sort());
    expect(after.customer).not.toContain(chiefB);
    expect(after.internal).toEqual(all);
    const customerSources = f.sqlite
      .prepare("SELECT source_id FROM report_source WHERE report_id='nb-customer' AND source_type='time_entry'")
      .all()
      .map((row) => row.source_id);
    expect(customerSources).not.toContain(chiefB);
    expect(issuedInvoice()).toEqual(issuedBefore);

    f.setBilled(true);
    expect(refresh()).toEqual({ customer: all, internal: all });
  });

  it('only Owner / Finance switch it; worker payloads carry nothing of it', () => {
    const f = setup();
    f.time(f.chief, '2026-08-03');
    expect(() => f.setBilled(false, f.manager)).toThrow(AccessDeniedError);
    expect(() => f.setBilled(false, f.chief)).toThrow(AccessDeniedError);
    f.setBilled(false);
    const pay = JSON.stringify(f.v3.workerPay(f.chief, '2026-08-01', '2026-08-15'));
    const ownTime = JSON.stringify(f.repository.listTimeForScope(f.chief));
    for (const payload of [pay, ownTime]) {
      expect(payload).not.toMatch(/billToClient|bill_to_client|not_billed|notBilled/u);
    }
    // The worker still sees his own hours as usual.
    expect(ownTime).toContain('2026-08-03');
  });
});
