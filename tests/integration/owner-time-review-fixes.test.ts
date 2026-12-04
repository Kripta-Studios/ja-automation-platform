import { afterEach, describe, expect, it } from 'vitest';
import {
  AssignmentExtrasRepository,
  ConflictError,
  OwnerRecordManagement,
  OwnerTimeControls,
  ValidationError,
  isExternallyInvoiced,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * Review fixes for "invoiced outside the system" and the Owner edit of approved hours
 * (owner request 2026-12-04): marked days carry no client per diem, percentage pay keeps the
 * marked hours, a reopen ends the mark, the edit checks the new date, and the undo restores
 * what the mark changed.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

function setup() {
  const base = createB5LifecycleSecurityFixture();
  fixtures.push(base);
  const f = {
    ...base,
    owner: stepUpB5Principal(base.sqlite, base.owner, 'owner-time-review'),
    finance: stepUpB5Principal(base.sqlite, base.finance, 'owner-time-review'),
  };
  const controls = new OwnerTimeControls(f.sqlite);
  const create = (date: string, minutes: number, summary = `Work ${date}`) =>
    f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary,
    });
  const approve = (id: string, version: number, billable: boolean | null = true) => {
    f.repository.submitTime(f.worker, id, version);
    f.repository.operationalApproveTime(f.manager, id, 'approved');
    if (billable !== null) f.repository.financeApproveTime(f.finance, id, billable);
  };
  const approved = (date: string, minutes = 480, billable: boolean | null = true) => {
    const row = create(date, minutes);
    approve(row.id, row.version, billable);
    return row.id;
  };
  const row = (id: string) =>
    f.sqlite
      .prepare(
        'SELECT approval_state,billability_state,finance_approved_by,finance_approved_at,version FROM time_entry WHERE id=?',
      )
      .get(id) as {
      approval_state: string;
      billability_state: string;
      finance_approved_by: string | null;
      finance_approved_at: string | null;
      version: number;
    };
  const ver = (id: string) => row(id).version;
  const mark = (id: string) =>
    controls.markInvoicedExternally(f.owner, {
      timeEntryId: id,
      version: ver(id),
      reason: 'Invoiced outside',
    });
  const edit = (id: string, changes: Record<string, unknown>) =>
    controls.editApprovedTime(f.owner, {
      timeEntryId: id,
      version: ver(id),
      reason: 'Owner fix',
      workDate: '2026-11-07',
      category: 'regular',
      minutes: 480,
      startTime: null,
      endTime: null,
      breakMinutes: null,
      summary: 'Work 2026-11-07',
      ...changes,
    });
  const settle = (start: string, end: string) => {
    f.sqlite.exec('PRAGMA foreign_keys=OFF');
    f.sqlite
      .prepare(
        `INSERT INTO compensation_settlement(id,worker_id,project_id,compensation_rule_id,period_start,period_end,source_basis,source_amount_minor,amount_minor,currency,state,created_at,updated_at)
         VALUES('cs-review',?,?,'rule-x',?,?,'hours',0,0,'EUR','settled','2026-12-01','2026-12-01')`,
      )
      .run(f.worker.userId, f.project.id, start, end);
    f.sqlite.exec('PRAGMA foreign_keys=ON');
  };
  return { f, controls, create, approve, approved, row, ver, mark, edit, settle };
}

describe('invoiced outside: billing side effects', () => {
  it('leaves marked days out of the client per diem and allowance; non-billable days still count', () => {
    const { f, approved, mark } = setup();
    f.v3.createClientLaborRate(f.finance, {
      projectId: f.project.id,
      workerId: f.worker.userId,
      currency: 'EUR',
      hourlyRateMinor: 6000n,
      rateBasis: 'hourly',
      overtimeMethod: 'NONE',
      effectiveFrom: '2026-08-01',
    });
    const entity = f.repository.createLegalEntity(f.owner, {
      code: 'OTRV',
      legalName: 'Review issuer',
      currency: 'EUR',
      billingAddress: 'Test address',
      companyIdentifiers: 'OTRV',
    });
    const rule = f.repository.createBillingRule(f.finance, {
      projectId: f.project.id,
      legalEntityId: entity.id,
      streamType: 'labor',
      includeExpenses: false,
      cadenceType: 'custom',
      currency: 'EUR',
      effectiveFrom: '2026-08-01',
    });
    const member = f.sqlite
      .prepare('SELECT id FROM project_member WHERE project_id=? AND user_id=?')
      .get(f.project.id, f.worker.userId) as { id: string };
    new AssignmentExtrasRepository(f.sqlite).set(f.owner, {
      projectMemberId: member.id,
      expectedVersion: 0,
      perDiemClientMinor: '5000',
      allowanceBasis: 'day',
      allowanceClientMinor: '2000',
    });
    approved('2026-08-03');
    const outside = approved('2026-08-04');
    approved('2026-08-05', 480, false); // ordinary non-billable day: extras still billed
    mark(outside);
    const extrasOf = () =>
      f.repository
        .billingReadiness(f.finance, rule.id, '2026-08-01', '2026-08-15')
        .assignmentExtras.map((charge) => [charge.kind, charge.units, charge.amountMinor])
        .sort();
    expect(extrasOf()).toEqual([
      ['allowance', 2, '4000'],
      ['per_diem', 2, '10000'],
    ]);
    const draft = f.repository.createInvoiceDraft(f.finance, rule.id, '2026-08-01', '2026-08-15');
    const lines = f.sqlite
      .prepare('SELECT quantity_numerator,snapshot_json FROM invoice_line WHERE invoice_id=?')
      .all(draft.id) as Array<{ quantity_numerator: number; snapshot_json: string }>;
    const extras = lines
      .map((line) => [JSON.parse(line.snapshot_json).extraKind, line.quantity_numerator])
      .filter(([kind]) => typeof kind === 'string')
      .sort();
    expect(extras).toEqual([
      ['allowance', 2],
      ['per_diem', 2],
    ]);
  });

  it('keeps marked hours as eligible client labor for percentage pay', () => {
    const { f, approved, mark } = setup();
    f.v3.createCompensationRule(f.finance, {
      workerId: f.worker.userId,
      projectId: f.project.id,
      currency: 'EUR',
      ruleType: 'PercentageOfEligibleClientLabor',
      percentageBps: 1_000,
      percentageBasis: 'CLIENT_LABOR_BEFORE_TAX',
      effectiveFrom: '2026-08-01',
    });
    f.v3.createClientLaborRate(f.finance, {
      projectId: f.project.id,
      workerId: f.worker.userId,
      currency: 'EUR',
      hourlyRateMinor: 6000n,
      effectiveFrom: '2026-08-01',
      eligibleForPercentage: true,
    });
    approved('2026-08-03', 60);
    const outside = approved('2026-08-04', 60);
    const internal = approved('2026-08-05', 60, false); // agreed non-billable: no percentage
    mark(outside);
    expect(isExternallyInvoiced(f.sqlite, outside)).toBe(true);
    expect(isExternallyInvoiced(f.sqlite, internal)).toBe(false);
    const settled = f.v3.settleCompensation(f.finance, {
      workerId: f.worker.userId,
      projectId: f.project.id,
      periodStart: '2026-08-01',
      periodEnd: '2026-08-15',
    });
    // 10% of two client hours at 60.00 = 12.00 (the agreed non-billable hour earns nothing).
    expect(settled).toEqual([expect.objectContaining({ amountMinor: '1200' })]);
  });
});

describe('invoiced outside: mark lifecycle', () => {
  it('a reopen ends the mark; a later non-billable approval is not shown as invoiced outside', () => {
    const { f, controls, create, approve, ver, mark } = setup();
    const entry = create('2026-11-07', 480);
    approve(entry.id, entry.version);
    mark(entry.id);
    new OwnerRecordManagement(f.sqlite).mutate(f.owner, {
      recordType: 'time_entry',
      id: entry.id,
      version: ver(entry.id),
      operation: 'reopen',
      reason: 'Fix it',
    });
    const reverts = f.sqlite
      .prepare(
        "SELECT reason,metadata_json FROM audit_event WHERE entity_type='time_entry' AND entity_id=? AND action='time.external_invoice_revert'",
      )
      .all(entry.id) as Array<{ reason: string; metadata_json: string }>;
    expect(reverts).toHaveLength(1);
    expect(reverts[0]?.reason).toBe('Reopened as draft: Fix it');
    expect(JSON.parse(reverts[0]!.metadata_json)).toMatchObject({ autoRevert: true });
    approve(entry.id, ver(entry.id), false);
    expect(controls.status(f.finance, entry.id)).toMatchObject({
      externalInvoice: null,
      canRevertExternal: false,
      markExternalBlock: 'These hours are already non-billable.',
    });
    expect(isExternallyInvoiced(f.sqlite, entry.id)).toBe(false);
  });

  it('undo restores pending billability and reopens the Finance review the mark closed', () => {
    const { f, controls, approved, row, ver, mark } = setup();
    const pending = approved('2026-11-07', 480, null);
    expect(row(pending)).toMatchObject({ billability_state: 'pending', finance_approved_at: null });
    mark(pending);
    expect(row(pending).finance_approved_at).not.toBeNull();
    controls.revertInvoicedExternally(f.owner, {
      timeEntryId: pending,
      version: ver(pending),
      reason: 'Marked by mistake',
    });
    expect(row(pending)).toMatchObject({
      billability_state: 'pending',
      finance_approved_by: null,
      finance_approved_at: null,
    });

    const billable = approved('2026-11-09');
    const reviewedAt = row(billable).finance_approved_at;
    mark(billable);
    controls.revertInvoicedExternally(f.owner, {
      timeEntryId: billable,
      version: ver(billable),
      reason: 'Marked by mistake',
    });
    expect(row(billable)).toMatchObject({
      billability_state: 'billable',
      finance_approved_at: reviewedAt,
    });
  });

  it('separates hours locked in a billing draft from invoiced hours', () => {
    const { f, controls, approved } = setup();
    const id = approved('2026-11-07');
    f.sqlite.prepare("UPDATE time_entry SET billing_status='locked' WHERE id=?").run(id);
    expect(controls.status(f.owner, id).markExternalBlock).toBe(
      'These hours are locked in a billing draft. Discard or finish the draft first.',
    );
  });
});

describe('Owner edit of approved hours', () => {
  it('refuses moving hours into a settled worker pay period', () => {
    const { approved, edit, settle } = setup();
    const id = approved('2026-11-07');
    settle('2026-11-16', '2026-11-30');
    expect(() => edit(id, { workDate: '2026-11-20' })).toThrow(
      'These hours are in a worker pay settlement. Adjust the settlement first.',
    );
    expect(() => edit(id, { workDate: '2026-11-20' })).toThrow(ConflictError);
    expect(edit(id, { workDate: '2026-11-08' }).changedFields).toEqual(['work_date']);
  });

  it('refuses a final period report of the new date and refreshes the draft one', () => {
    const { f, approved, edit } = setup();
    const id = approved('2026-11-07');
    const report = (reportId: string, start: string, end: string, state: string) =>
      f.sqlite
        .prepare(
          `INSERT INTO period_report(id,project_id,period_start,period_end,audience,report_type,state,snapshot_json,created_by,created_at,updated_at)
           VALUES(?,?,?,?,'customer','period_summary',?,'{}',?,'2026-12-01','2026-12-01')`,
        )
        .run(reportId, f.project.id, start, end, state, f.owner.userId);
    report('pr-final', '2026-11-16', '2026-11-30', 'final');
    report('pr-draft', '2026-11-09', '2026-11-15', 'draft');
    expect(() => edit(id, { workDate: '2026-11-20' })).toThrow(
      'These hours are in a final period report. Manage the report first.',
    );
    edit(id, { workDate: '2026-11-10' });
    const jobs = f.sqlite
      .prepare("SELECT idempotency_key FROM job WHERE idempotency_key LIKE 'owner-time-edit:%'")
      .all() as Array<{ idempotency_key: string }>;
    expect(jobs.map((job) => job.idempotency_key)).toEqual([
      expect.stringMatching(/:2026-11-09:2026-11-15$/u),
    ]);
  });

  it('accepts an empty summary and up to 5000 characters, and checks the calendar date', () => {
    const { approved, edit, create, approve, ver, f, controls } = setup();
    const blank = create('2026-11-07', 480, '');
    approve(blank.id, blank.version);
    expect(() =>
      controls.editApprovedTime(f.owner, {
        timeEntryId: blank.id,
        version: ver(blank.id),
        reason: 'Fix hours',
        workDate: '2026-11-07',
        category: 'regular',
        minutes: 450,
        startTime: null,
        endTime: null,
        breakMinutes: null,
        summary: '',
      }),
    ).not.toThrow();
    const id = approved('2026-11-09');
    expect(() => edit(id, { workDate: '2026-11-09', summary: 'x'.repeat(5001) })).toThrow(
      ValidationError,
    );
    edit(id, { workDate: '2026-11-09', summary: 'x'.repeat(5000) });
    expect(() => edit(id, { workDate: '2026-02-30' })).toThrow('Enter a valid date');
  });
});

describe('invoiced outside: corrections', () => {
  const MARKED =
    'These hours are marked as invoiced outside the system. Make them billable again first.';

  it('refuses worker and owner override corrections of marked hours; after undo the correction works', () => {
    const { f, controls, approved, mark, ver, row } = setup();
    const id = approved('2026-11-10');
    mark(id);
    expect(isExternallyInvoiced(f.sqlite, id)).toBe(true);
    const input = (requestId: string) => ({
      recordType: 'time_entry' as const,
      originalId: id,
      requestId,
      reason: 'Fix minutes',
      patch: { minutes: 420 },
    });
    expect(() => f.repository.createCorrectionDraft(f.worker, input('mark-corr-worker'))).toThrow(
      ConflictError,
    );
    expect(() => f.repository.createCorrectionDraft(f.worker, input('mark-corr-worker'))).toThrow(
      MARKED,
    );
    expect(() =>
      f.repository.ownerOverrideCorrectionDraft(f.owner, input('mark-corr-owner')),
    ).toThrow(MARKED);
    expect(
      f.sqlite
        .prepare(
          "SELECT COUNT(*) n FROM record_correction_link WHERE record_type='time_entry' AND original_id=?",
        )
        .get(id),
    ).toEqual({ n: 0 });
    expect(row(id).billability_state).toBe('non_billable');

    controls.revertInvoicedExternally(f.owner, {
      timeEntryId: id,
      version: ver(id),
      reason: 'Billable again',
    });
    expect(isExternallyInvoiced(f.sqlite, id)).toBe(false);
    const correction = f.repository.createCorrectionDraft(f.worker, input('mark-corr-after-undo'));
    expect(correction.correctionId).toBeTruthy();
  });
});
