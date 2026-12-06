import { expect, it } from 'vitest';
import { totalsJson, totalsOf } from '@ja/database';
import {
  createFinanceEngineFixture,
  closeFinanceEngineFixture,
} from '../fixtures/finance-engine-fixture.ts';

it('allows pricing an approved entry awaiting finance review without approving its billing', () => {
  const f = createFinanceEngineFixture();
  try {
    f.setup({});
    const id = f.time('2026-11-09', 60);
    f.sqlite.prepare("UPDATE time_entry SET billability_state='pending',finance_approved_by=NULL,finance_approved_at=NULL WHERE id=?").run(id);
    const original = f.v3.timeEntryHourlyRates(f.owner, id);
    expect(original.client.editable).toBe(true);
    const saved = f.v3.setTimeEntryHourlyRates(f.owner, id, { expectedVersion: original.version, clientRateMinor: '7100' });
    expect(saved.client.overrideMinor).toBe('7100');
    expect(f.sqlite.prepare('SELECT billability_state,finance_approved_at,invoice_id FROM time_entry WHERE id=?').get(id))
      .toEqual({ billability_state: 'pending', finance_approved_at: null, invoice_id: null });
    f.sqlite.prepare("UPDATE time_entry SET billability_state='non_billable' WHERE id=?").run(id);
    expect(f.v3.timeEntryHourlyRates(f.owner, id).client).toMatchObject({ editable: false, block: 'not_billable' });
  } finally {
    closeFinanceEngineFixture(f);
  }
});

it('prices a single approved time entry consistently before and after issue', () => {
  const f = createFinanceEngineFixture();
  try {
    f.setup({});
    const day = '2026-11-09';
    const id = f.time(day, 60),
      other = f.time('2026-11-10', 60);
    const original = f.v3.timeEntryHourlyRates(f.finance, id);
    expect(original).toMatchObject({
      client: { rateMinor: '5000', overrideMinor: null, editable: true },
      worker: { rateMinor: '3000', editable: true },
    });
    expect(() => f.v3.timeEntryHourlyRates(f.worker, id)).toThrow();
    const update = (
      expectedVersion: number,
      clientRateMinor: string | null,
      workerRateMinor?: string | null,
    ) =>
      f.v3.setTimeEntryHourlyRates(f.finance, id, {
        expectedVersion,
        clientRateMinor,
        workerRateMinor,
      });
    const zero = update(original.version, '0', '0');
    expect(zero).toMatchObject({ client: { rateMinor: '0' }, worker: { rateMinor: '0' } });
    expect(() => update(original.version, '1')).toThrow(/changed/i);
    const reset = update(zero.version, null, null);
    expect(reset.client.rateMinor).toBe('5000');
    const changed = update(reset.version, '12000', '4400');
    expect(f.v3.timeEntryHourlyRates(f.finance, other)).toMatchObject({
      client: { rateMinor: '5000' },
      worker: { rateMinor: '3000' },
    });
    const totals = () =>
      totalsJson(
        totalsOf(f.engine().projectEconomics(f.project.id, day, day, f.finance).lines, 'EUR'),
      );
    expect(totals()).toMatchObject({ incomeMinor: '12000', costMinor: '4400' });
    const next = f.v3.timeEntryHourlyRates(f.owner, other);
    f.v3.setTimeEntryHourlyRates(f.owner, other, {
      expectedVersion: next.version,
      clientRateMinor: '6500',
      workerRateMinor: '4000',
    });
    f.payCurrency('USD');
    const changedCurrency = f.v3.timeEntryHourlyRates(f.owner, other);
    expect(changedCurrency.worker).toMatchObject({
      currency: 'USD',
      rateMinor: null,
      overrideMinor: null,
      staleOverride: { amountMinor: '4000', currency: 'EUR' },
    });
    expect(() =>
      f.v3.setTimeEntryHourlyRates(f.owner, other, {
        expectedVersion: changedCurrency.version,
        workerRateMinor: '4100',
        expectedWorkerCurrency: 'EUR',
      }),
    ).toThrow(/currency changed/);
    const clientOnly = f.v3.setTimeEntryHourlyRates(f.owner, other, {
      expectedVersion: changedCurrency.version,
      clientRateMinor: '6600',
    });
    expect(clientOnly.worker.staleOverride).toEqual({ amountMinor: '4000', currency: 'EUR' });
    const cleared = f.v3.setTimeEntryHourlyRates(f.owner, other, {
      expectedVersion: clientOnly.version,
      workerRateMinor: null,
    });
    expect(cleared.worker.staleOverride).toBeNull();
    f.payCurrency(null);
    f.v3.setTimeEntryHourlyRates(f.owner, other, {
      expectedVersion: cleared.version,
      workerRateMinor: '4000',
    });
    f.v3.supersedeCompensationRule(
      f.finance,
      String(
        f.sqlite
          .prepare(
            "SELECT id FROM compensation_rule WHERE project_id=? AND worker_id=? AND rule_type='Hourly'",
          )
          .get(f.project.id, f.worker.userId)?.id,
      ),
      {
        workerId: f.worker.userId,
        projectId: f.project.id,
        currency: 'EUR',
        ruleType: 'Daily',
        rateBasis: 'daily',
        rateMinor: 22000n,
        effectiveFrom: '2026-11-10',
      },
    );
    const dailyRates = f.v3.timeEntryHourlyRates(f.owner, other);
    expect(dailyRates.worker).toMatchObject({
      rateMinor: null,
      overrideMinor: null,
      editable: false,
      block: 'not_hourly',
    });
    expect(
      f.v3.subcontractorSettlementPreview(f.owner, {
        workerIds: [f.worker.userId],
        periodStart: '2026-11-10',
        periodEnd: '2026-11-10',
      }),
    ).toContainEqual(
      expect.objectContaining({ timeEntryId: other, rateMinor: '22000', ruleType: 'Daily' }),
    );
    f.sqlite.prepare('UPDATE time_entry SET worker_id=? WHERE id=?').run(f.owner.userId, other);
    expect(
      f.sqlite
        .prepare(
          'SELECT worker_hourly_override_minor,client_hourly_override_minor FROM time_entry WHERE id=?',
        )
        .get(other),
    ).toEqual({ worker_hourly_override_minor: null, client_hourly_override_minor: 6600 });
    const reportTime = new Date().toISOString();
    f.sqlite
      .prepare(
        `INSERT INTO period_report(id,project_id,period_start,period_end,audience,report_type,state,snapshot_json,
      pdf_storage_key,pdf_sha256,pdf_byte_length,created_by,created_at,updated_at)
      VALUES('hourly-rates-final',?,?,?,'customer','period','final','{}','reports/final.pdf',?,32,?,?,?)`,
      )
      .run(f.project.id, day, '2026-11-10', 'a'.repeat(64), f.owner.userId, reportTime, reportTime);
    f.sqlite
      .prepare(
        "INSERT INTO report_source(report_id,source_type,source_id) VALUES('hourly-rates-final','time_entry',?)",
      )
      .run(other);
    const protectedRates = f.v3.timeEntryHourlyRates(f.owner, other);
    expect(protectedRates.client.block).toBe('final_report');
    expect(() =>
      f.v3.setTimeEntryHourlyRates(f.owner, other, {
        expectedVersion: protectedRates.version,
        clientRateMinor: null,
      }),
    ).toThrow(/final_report/);
    const pay = f.v3.workerPay(f.worker, day, day);
    expect(pay.estimatedApprovedMinor).toBe('4400');
    expect(
      f.v3.settleCompensation(f.finance, {
        workerId: f.worker.userId,
        projectId: f.project.id,
        periodStart: day,
        periodEnd: day,
      }),
    ).toContainEqual(
      expect.objectContaining({ state: 'settled', currency: 'EUR', amountMinor: '4400' }),
    );
    expect(f.v3.timeEntryHourlyRates(f.finance, id)).toMatchObject({
      client: { editable: true },
      worker: { editable: false, block: 'settlement_locked' },
    });
    expect(() => update(changed.version, '12000', '5000')).toThrow(/settlement_locked/);
    const invoice = f.issue(day, day);
    expect(f.sqlite.prepare('SELECT subtotal_minor FROM invoice WHERE id=?').get(invoice)).toEqual({
      subtotal_minor: 12000,
    });
    expect(totals()).toMatchObject({ incomeMinor: '12000', costMinor: '4400' });
    expect(f.v3.timeEntryHourlyRates(f.finance, id).client.block).toBe('invoice_locked');
    expect(() => update(changed.version, '300')).toThrow();
  } finally {
    closeFinanceEngineFixture(f);
  }
}, 300_000);
