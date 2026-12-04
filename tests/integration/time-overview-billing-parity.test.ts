import { afterEach, describe, expect, it } from 'vitest';
import { OwnerTimeControls } from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import { projectHubData } from '../../apps/portal/src/lib/server/project-hub';
import {
  overviewBillingSets,
  overviewEntries,
} from '../../apps/portal/src/lib/server/time-overview';

/**
 * Owner request 2026-12-04 (BBS Mexico): "Review these hours" under the project's
 * "Approved, not invoiced" figure opens the Hours list filtered to Ready to invoice. Its total
 * must be the hub figure: pending billability included, hours held by a draft invoice and
 * originals replaced by an approved correction left out, hours invoiced outside left out.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

describe('hours list "Ready to invoice" equals the project hub figure', () => {
  it('matches for pending, draft-held, replaced and invoiced-outside hours', () => {
    const base = createB5LifecycleSecurityFixture();
    fixtures.push(base);
    const f = {
      ...base,
      owner: stepUpB5Principal(base.sqlite, base.owner, 'overview-parity'),
      finance: stepUpB5Principal(base.sqlite, base.finance, 'overview-parity'),
    };
    const controls = new OwnerTimeControls(f.sqlite);
    const version = (id: string) =>
      Number(
        (
          f.sqlite.prepare('SELECT version FROM time_entry WHERE id=?').get(id) as {
            version: number;
          }
        ).version,
      );
    const approvedTime = (date: string, minutes: number, financeReview = true) => {
      const row = f.repository.createTimeEntry(f.worker, {
        projectId: f.project.id,
        workDate: date,
        category: 'regular',
        minutes,
        summary: `Work ${date}`,
      });
      f.repository.submitTime(f.worker, row.id, row.version);
      f.repository.operationalApproveTime(f.manager, row.id, 'approved');
      if (financeReview) f.repository.financeApproveTime(f.finance, row.id, true);
      return row.id;
    };

    const ready = approvedTime('2026-11-02', 480);
    const pending = approvedTime('2026-11-03', 240, false);
    const held = approvedTime('2026-11-04', 120);
    const replaced = approvedTime('2026-11-05', 300);
    const outside = approvedTime('2026-11-06', 360);

    // A live draft invoice holds `held`.
    const timestamp = new Date().toISOString();
    f.sqlite
      .prepare(
        `INSERT INTO invoice(id,project_id,invoice_number,stream_type,state,currency,created_at,updated_at)
         VALUES(?,?,NULL,'labor','draft','EUR',?,?)`,
      )
      .run('inv-parity-draft', f.project.id, timestamp, timestamp);
    f.sqlite
      .prepare(
        `INSERT INTO invoice_source(source_link_id,invoice_id,source_type,source_id,source_version)
         VALUES(?,?,'time',?,1)`,
      )
      .run('src-parity-held', 'inv-parity-draft', held);
    // `replaced` has an approved correction (which itself counts once).
    const correction = f.repository.createCorrectionDraft(f.worker, {
      recordType: 'time_entry',
      originalId: replaced,
      requestId: 'overview-parity-replaced-0001',
      reason: 'Fix the minutes',
      patch: { minutes: 270 },
    });
    f.repository.submitTime(f.worker, correction.correctionId, 1);
    f.repository.operationalApproveTime(f.manager, correction.correctionId, 'approved');
    // `outside` was invoiced outside the platform.
    controls.markInvoicedExternally(f.owner, {
      timeEntryId: outside,
      version: version(outside),
      reason: 'Invoiced to the client outside the platform',
      reference: 'EXT-16',
    });

    const hub = projectHubData(
      { sqlite: f.sqlite, principal: f.owner, repository: f.repository, v3: f.v3 } as never,
      f.project.id,
      { timezone: 'UTC' },
      { financeVisible: true },
    );

    for (const principal of [f.owner, f.finance]) {
      const rows = f.repository.listTimeForScope(principal, {
        projectId: f.project.id,
        from: '2020-01-01',
        to: '2026-12-31',
      }) as Array<Record<string, unknown>>;
      const billing = overviewBillingSets(rows, 'unbilled', (ids) =>
        controls.billingFacts(principal, ids),
      );
      const { entries } = overviewEntries(
        rows,
        { workerId: '', status: 'unbilled', find: '' },
        billing,
      );
      const ids = entries.map((entry) => entry.id).sort();
      expect(ids).toEqual([ready, pending, correction.correctionId].sort());
      expect(entries.reduce((sum, entry) => sum + entry.minutes, 0)).toBe(
        hub.finance!.unbilledMinutes,
      );

      const outsideSets = overviewBillingSets(rows, 'invoiced_outside', (ids) =>
        controls.billingFacts(principal, ids),
      );
      expect(
        overviewEntries(
          rows,
          { workerId: '', status: 'invoiced_outside', find: '' },
          outsideSets,
        ).entries.map((entry) => entry.id),
      ).toEqual([outside]);
    }
    expect(hub.finance!.unbilledMinutes).toBe(480 + 240 + 270);
  });
});
