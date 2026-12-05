import { afterEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createDatabase, integrityCheck } from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture';

const directories: string[] = [];
const fixtures: B5LifecycleSecurityFixture[] = [];
const original = process.env.JA_MIGRATIONS_PATH;
afterEach(() => {
  fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture);
  directories.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true }));
  if (original === undefined) delete process.env.JA_MIGRATIONS_PATH;
  else process.env.JA_MIGRATIONS_PATH = original;
});

function seedVoidedInvoice(f: B5LifecycleSecurityFixture) {
  const { sqlite, repository, project } = f;
  const worker = stepUpB5Principal(sqlite, f.worker, 'migration78-worker');
  const finance = stepUpB5Principal(sqlite, f.finance, 'migration78-finance');
  const time = repository.createTimeEntry(worker, {
    projectId: project.id,
    workDate: '2026-08-20',
    category: 'regular',
    minutes: 60,
    summary: 'Labor invoiced before upgrade',
  });
  repository.submitTime(worker, time.id, time.version);
  repository.operationalApproveTime(f.manager, time.id, 'approved');
  repository.financeApproveTime(finance, time.id, true);

  const invoiceId = 'void-invoice-77';
  const lineId = 'void-line-77';
  const issuedAt = '2026-09-01T10:00:00.000Z';
  const voidedAt = '2026-09-02T10:00:00.000Z';
  const snapshot = JSON.stringify({ workDate: '2026-08-20', minutes: 60, totalMinor: 12345 });
  // Seed the fields and lifecycle of schema 77 directly. Current invoice generation
  // requires later schema columns that do not exist on the database being upgraded.
  sqlite
    .prepare(
      `INSERT INTO invoice(
         id,project_id,stream_type,state,currency,subtotal_minor,total_minor,
         period_start,period_end,created_at,updated_at
       ) VALUES(?,?,'labor','draft','EUR',12345,12345,'2026-08-01','2026-08-31',?,?)`,
    )
    .run(invoiceId, project.id, issuedAt, issuedAt);
  sqlite
    .prepare(
      `INSERT INTO invoice_line(
         id,invoice_id,description,quantity_numerator,quantity_denominator,
         unit_price_minor,subtotal_minor,source_type,source_id,snapshot_json
       ) VALUES(?,?,'Labor invoiced before upgrade',1,1,12345,12345,'time',?,?)`,
    )
    .run(lineId, invoiceId, time.id, snapshot);
  sqlite
    .prepare(
      `INSERT INTO invoice_source(
         source_link_id,invoice_id,invoice_line_id,source_type,source_id,source_version,locked_at,
         allocated_net_minor,allocated_tax_minor,allocated_gross_minor,created_at
       ) VALUES('void-link-77',?,?,'time',?,(SELECT version FROM time_entry WHERE id=?),?,12345,0,12345,?)`,
    )
    .run(invoiceId, lineId, time.id, time.id, issuedAt, issuedAt);
  sqlite
    .prepare("UPDATE time_entry SET invoice_id=?,billing_status='locked' WHERE id=?")
    .run(invoiceId, time.id);
  sqlite
    .prepare(
      `UPDATE invoice SET state='issued',invoice_number='OLD-0001',issued_at=?,snapshot_json=?
       WHERE id=?`,
    )
    .run(issuedAt, snapshot, invoiceId);
  // A void in schema 77 retains the live source link and the lock.
  sqlite
    .prepare(
      `INSERT INTO invoice_event(id,invoice_id,event_type,reason,actor_id,occurred_at,idempotency_key)
       VALUES('void-event-77',?,'void','Voided before upgrade',?,?,'void-before-78')`,
    )
    .run(invoiceId, f.owner.userId, voidedAt);
  sqlite
    .prepare(
      "UPDATE invoice SET state='void',voided_at=?,updated_at=?,version=version+1 WHERE id=?",
    )
    .run(voidedAt, voidedAt, invoiceId);
  return { invoiceId, timeId: time.id };
}

describe('void invoice source release migration78', () => {
  it('releases sources of invoices voided before the upgrade and keeps their history', () => {
    const prior = mkdtempSync(join(tmpdir(), 'ja-void-schema77-'));
    directories.push(prior);
    for (const entry of readdirSync(resolve('migrations')))
      if (
        entry === 'contracts' ||
        (/^\d{4}_.+\.sql$/.test(entry) && Number(entry.slice(0, 4)) <= 77)
      )
        cpSync(join(resolve('migrations'), entry), join(prior, entry), { recursive: true });
    process.env.JA_MIGRATIONS_PATH = prior;
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    expect(f.sqlite.prepare('SELECT MAX(version) version FROM schema_migration').get()).toEqual({
      version: 77,
    });
    const { invoiceId, timeId } = seedVoidedInvoice(f);
    const loadTime = () =>
      f.sqlite.prepare('SELECT invoice_id,billing_status FROM time_entry WHERE id=?').get(timeId);
    expect(loadTime()).toEqual({ invoice_id: invoiceId, billing_status: 'locked' });
    const loadInvoice = () => f.sqlite.prepare('SELECT * FROM invoice WHERE id=?').get(invoiceId);
    const loadLines = () =>
      f.sqlite.prepare('SELECT * FROM invoice_line WHERE invoice_id=?').all(invoiceId);
    const invoiceBefore = loadInvoice();
    const linesBefore = loadLines();
    const sourceColumns =
      'source_link_id,invoice_id,invoice_line_id,source_type,source_id,source_version,locked_at,allocated_net_minor,allocated_tax_minor,allocated_gross_minor,created_at';
    const links = f.sqlite
      .prepare(`SELECT ${sourceColumns} FROM invoice_source WHERE invoice_id=? ORDER BY 1`)
      .all(invoiceId);
    expect(links).toHaveLength(1);
    f.sqlite.close();
    process.env.JA_MIGRATIONS_PATH = resolve('migrations');
    f.sqlite = createDatabase(join(f.directory, 'app.db')).sqlite;
    expect(f.sqlite.prepare('SELECT MAX(version) version FROM schema_migration').get()).toEqual({
      version: 109,
    });
    expect(loadInvoice()).toEqual(invoiceBefore);
    expect(loadLines()).toEqual(linesBefore);
    expect(
      f.sqlite
        .prepare(
          `SELECT ${sourceColumns} FROM invoice_void_source_release WHERE invoice_id=? ORDER BY 1`,
        )
        .all(invoiceId),
    ).toEqual(links);
    expect(
      f.sqlite
        .prepare(
          'SELECT void_event_id,actor_id,legacy_pointer FROM invoice_void_source_release WHERE invoice_id=?',
        )
        .get(invoiceId),
    ).toEqual({ void_event_id: 'void-event-77', actor_id: f.owner.userId, legacy_pointer: 0 });
    expect(
      f.sqlite.prepare('SELECT COUNT(*) n FROM invoice_source WHERE invoice_id=?').get(invoiceId),
    ).toEqual({ n: 0 });
    expect(loadTime()).toEqual({ invoice_id: null, billing_status: 'unlocked' });
    expect(f.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(integrityCheck(f.sqlite)).toBe('ok');
  }, 60_000);
});
