import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { liveProjectHourInvoiceIdSql, projectHourBillingStateSql } from '../../apps/portal/src/lib/server/project-hour-billing.ts';

it('buckets worked minutes by real invoice ownership and honors dated billing rules', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE project(id TEXT PRIMARY KEY, billing_model TEXT, fixed_price_minor INTEGER);
      CREATE TABLE time_entry(id TEXT PRIMARY KEY, project_id TEXT DEFAULT 'p', worker_id TEXT DEFAULT 'w',
        minutes INTEGER DEFAULT 30, category TEXT DEFAULT 'regular', work_date TEXT DEFAULT '2026-03-01',
        approval_state TEXT DEFAULT 'approved', billability_state TEXT DEFAULT 'billable', invoice_id TEXT);
      CREATE TABLE invoice(id TEXT PRIMARY KEY, project_id TEXT DEFAULT 'p', state TEXT, created_at TEXT);
      CREATE TABLE invoice_source(invoice_id TEXT, source_type TEXT DEFAULT 'time', source_id TEXT);
      CREATE TABLE invoice_commercial_source_manifest(invoice_id TEXT, source_type TEXT DEFAULT 'time', source_id TEXT, disposition TEXT);
      CREATE TABLE project_member(project_id TEXT, user_id TEXT, starts_on TEXT, ends_on TEXT, bill_to_client INTEGER);
      CREATE TABLE project_commercial_policy(project_id TEXT, effective_from TEXT, effective_to TEXT, version INTEGER, travel_client_billable INTEGER);
      CREATE TABLE record_correction_link(record_type TEXT DEFAULT 'time_entry',original_id TEXT, correction_id TEXT);
      CREATE TABLE audit_event(entity_id TEXT,entity_type TEXT DEFAULT 'time_entry',action TEXT,occurred_at TEXT);
      INSERT INTO project VALUES ('p','tm',NULL),('fixed','all_in',12000),('internal','internal',NULL);
      INSERT INTO invoice(id,state) VALUES ('old','void'),('d','draft'),('a','approved'),('i','issued');
      INSERT INTO time_entry(id) VALUES ('outside'),('reverted'),('linked'),('held'),('direct-draft'),('void-link'),
        ('consumed'),('cap'),('excluded'),('plain'),('submitted'),('travel'),('nonbill'),('fixed-fee'),('internal'),
        ('superseded'),('replacement'),('no-client'),('old-day'),('unlinked-locked');
      UPDATE time_entry SET billability_state='non_billable' WHERE id IN ('outside','nonbill');
      INSERT INTO audit_event(entity_id,action,occurred_at) VALUES
        ('outside','time.external_invoice_mark','2026-04-01'),
        ('reverted','time.external_invoice_mark','2026-04-01'),
        ('reverted','time.external_invoice_revert','2026-04-02');
      UPDATE time_entry SET invoice_id='d' WHERE id='direct-draft';
      UPDATE time_entry SET invoice_id='old' WHERE id='void-link';
      UPDATE time_entry SET approval_state='submitted' WHERE id='submitted';
      UPDATE time_entry SET approval_state='locked' WHERE id='unlinked-locked';
      UPDATE time_entry SET project_id='fixed' WHERE id='fixed-fee';
      UPDATE time_entry SET project_id='internal' WHERE id='internal';
      UPDATE time_entry SET worker_id='other' WHERE id='no-client';
      UPDATE time_entry SET category='travel' WHERE id IN ('travel','old-day');
      UPDATE time_entry SET work_date='2026-01-01' WHERE id='old-day';
      INSERT INTO project_member VALUES ('p','other','2026-01-01',NULL,0);
      INSERT INTO project_commercial_policy VALUES ('p','2026-02-01',NULL,1,0);
      INSERT INTO record_correction_link(original_id,correction_id) VALUES ('superseded','replacement');
      INSERT INTO invoice_source(invoice_id,source_id) VALUES ('i','linked'),('a','held'),('i','cap');
      INSERT INTO invoice_commercial_source_manifest(invoice_id,source_id,disposition) VALUES
        ('i','consumed','partially_included'),('i','cap','blocked'),('d','excluded','excluded');
    `);
    const rows = db.prepare(`SELECT t.id,${projectHourBillingStateSql(db)} bucket,
      ${liveProjectHourInvoiceIdSql()} holder FROM time_entry t ORDER BY t.id`).all();
    const ids = (bucket: string) => rows.filter((row) => row.bucket === bucket).map((row) => row.id);
    expect(ids('hours_invoiced')).toEqual(['consumed','linked','outside']);
    expect(ids('hours_not_invoiced')).toEqual([
      'cap','direct-draft','excluded','held','old-day','plain','replacement','reverted','unlinked-locked','void-link',
    ]);
    expect(rows.find((row) => row.id === 'held')?.holder).toBe('a');
    expect(rows.find((row) => row.id === 'excluded')?.holder).toBeNull();
    expect(rows.find((row) => row.id === 'cap')?.holder).toBeNull();
  } finally {
    db.close();
  }
});
