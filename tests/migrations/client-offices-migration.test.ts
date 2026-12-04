import { afterEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PortalRepository, createDatabase, integrityCheck } from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture';

/**
 * Migration 0104 client_offices_issuer_group (plan 14 section 9.4, tests U1/U6/U7): upgrading a
 * populated schema-101 database is additive. Every existing row keeps its values, the new
 * columns are NULL (today's behaviour), the new table starts empty, offices cannot be deleted
 * and the new audit actions are registered.
 */
const directories: string[] = [];
const fixtures: B5LifecycleSecurityFixture[] = [];
const original = process.env.JA_MIGRATIONS_PATH;
afterEach(() => {
  fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture);
  directories.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true }));
  if (original === undefined) delete process.env.JA_MIGRATIONS_PATH;
  else process.env.JA_MIGRATIONS_PATH = original;
});

const NEW_COLUMNS: Record<string, string> = {
  client_contact: 'office_id',
  project: 'client_office_id',
  legal_entity: 'issuer_group_id',
};
const NEW_OBJECTS = [
  'client_office',
  'client_office_name_unique',
  'client_office_client_idx',
  'client_office_default_contact_idx',
  'client_office_no_delete',
  'client_office_client_immutable',
  'client_office_default_contact_insert',
  'client_office_default_contact_update',
  'client_contact_office_idx',
  'client_contact_office_insert',
  'client_contact_office_update',
  'client_contact_office_default_client_update',
  'project_client_office_idx',
  'project_client_office_insert',
  'project_client_office_update',
  'legal_entity_issuer_group_idx',
  'invoice_extra_adjustment',
  'invoice_extra_adjustment_active_uq',
  'invoice_extra_adjustment_invoice_idx',
  'invoice_extra_adjustment_draft_insert',
  'invoice_extra_adjustment_append_only',
  'invoice_extra_adjustment_retained',
];
/** Added NOT NULL with a default that keeps today's meaning. */
const DEFAULTED_COLUMNS: Record<string, [string, unknown]> = {
  project_member: ['bill_to_client', 1],
};

function migrationsUpTo(version: number) {
  const directory = mkdtempSync(join(tmpdir(), `ja-offices-schema${version}-`));
  directories.push(directory);
  for (const entry of readdirSync(resolve('migrations')))
    if (entry === 'contracts' || (/^\d{4}_.+\.sql$/.test(entry) && Number(entry.slice(0, 4)) <= version))
      cpSync(join(resolve('migrations'), entry), join(directory, entry), { recursive: true });
  return directory;
}

describe('client offices migration 104', () => {
  it('upgrades a populated schema-101 database additively', () => {
    process.env.JA_MIGRATIONS_PATH = migrationsUpTo(101);
    const f = createB5LifecycleSecurityFixture();
    fixtures.push(f);
    expect(f.sqlite.prepare('SELECT MAX(version) version FROM schema_migration').get()).toEqual({
      version: 101,
    });
    f.repository.createClientContact(f.owner, {
      clientId: f.client.id,
      name: 'Clarissa',
      email: 'clarissa@example.test',
    });
    f.repository.createLegalEntity(f.owner, {
      code: 'UPG',
      legalName: 'Upgrade Entity',
      currency: 'EUR',
      billingAddress: 'Address',
      companyIdentifiers: 'IDs',
    });
    const tables = [
      'client',
      'client_contact',
      'project',
      'project_member',
      'legal_entity',
      'invoice',
      'audit_event',
    ];
    const before = Object.fromEntries(
      tables.map((name) => [name, f.sqlite.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all()]),
    );
    const schema = f.sqlite
      .prepare(
        "SELECT type,name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT IN ('migration_contract_metadata','finance_v2_cutover') AND tbl_name NOT IN ('migration_contract_metadata','finance_v2_cutover') ORDER BY type,name",
      )
      .all() as Array<{ type: string; name: string }>;
    const metadata = f.sqlite
      .prepare('SELECT * FROM migration_contract_metadata ORDER BY migration_version')
      .all();
    f.sqlite.close();

    delete process.env.JA_MIGRATIONS_PATH;
    f.sqlite = createDatabase(join(f.directory, 'app.db')).sqlite;
    const sqlite = f.sqlite;
    expect(sqlite.prepare('SELECT MAX(version) version FROM schema_migration').get()).toEqual({
      version: 104,
    });
    expect(
      sqlite
        .prepare('SELECT * FROM migration_contract_metadata WHERE migration_version<=101 ORDER BY migration_version')
        .all(),
    ).toEqual(metadata);
    expect(
      sqlite
        .prepare('SELECT migration_name FROM migration_contract_metadata WHERE migration_version=104')
        .get(),
    ).toEqual({ migration_name: 'client_offices_issuer_group' });

    // U1: existing rows unchanged; new columns NULL; new table empty.
    for (const name of tables) {
      const rows = sqlite.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all() as Array<
        Record<string, unknown>
      >;
      const column = NEW_COLUMNS[name];
      const defaulted = DEFAULTED_COLUMNS[name];
      const stripped = rows.map((row) => {
        const rest = { ...row };
        if (column) {
          expect(rest[column], `${name}.${column}`).toBeNull();
          delete rest[column];
        }
        if (defaulted) {
          expect(rest[defaulted[0]], `${name}.${defaulted[0]}`).toBe(defaulted[1]);
          delete rest[defaulted[0]];
        }
        return rest;
      });
      expect(stripped, name).toEqual(before[name]);
    }
    expect(sqlite.prepare('SELECT COUNT(*) count FROM client_office').get()).toEqual({ count: 0 });
    expect(sqlite.prepare('SELECT COUNT(*) count FROM invoice_extra_adjustment').get()).toEqual({
      count: 0,
    });
    expect(
      (sqlite.prepare('SELECT COUNT(*) count FROM project_member').get() as { count: number }).count,
    ).toBeGreaterThan(0);
    const after = sqlite
      .prepare(
        "SELECT type,name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT IN ('migration_contract_metadata','finance_v2_cutover') AND tbl_name NOT IN ('migration_contract_metadata','finance_v2_cutover') ORDER BY type,name",
      )
      .all() as Array<{ type: string; name: string }>;
    // Only additions: everything that existed is still there, plus exactly the new objects.
    expect(after.filter((row) => !NEW_OBJECTS.includes(row.name))).toEqual(schema);
    expect(
      after
        .filter((row) => NEW_OBJECTS.includes(row.name))
        .map((row) => row.name)
        .sort(),
    ).toEqual([...NEW_OBJECTS].sort());
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(integrityCheck(sqlite)).toBe('ok');

    // U7: the new audit actions are registered and writable; unknown actions still refused.
    const repository = new PortalRepository(sqlite);
    const office = repository.saveClientOffice(f.owner, {
      clientId: f.client.id,
      name: 'Middle East',
      billingAddress: 'Dubai',
    });
    repository.archiveClientOffice(f.owner, office.id);
    repository.restoreClientOffice(f.owner, office.id);
    expect(
      (
        sqlite
          .prepare(
            "SELECT action FROM audit_action_registry WHERE contract_version='B5-R4' AND owner_packet='R3_OFFICES' ORDER BY action",
          )
          .all() as Array<{ action: string }>
      ).map((row) => row.action),
    ).toEqual([
      'assignment.bill_to_client_change',
      'client_office.archive',
      'client_office.create',
      'client_office.restore',
      'client_office.update',
      'invoice.extra_days_adjust',
      'legal_entity.group_set',
    ]);
    expect(
      sqlite
        .prepare(
          "SELECT entity_type FROM audit_action_registry WHERE contract_version='B5-R4' AND action='assignment.bill_to_client_change'",
        )
        .get(),
    ).toEqual({ entity_type: 'project_member' });
    expect(() =>
      sqlite
        .prepare(
          "INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES('B5-R4','client_office.delete','client_office','user','R3_OFFICES','confidential')",
        )
        .run(),
    ).toThrow(/reviewed manifest/);

    // "Not billed to the client": 0 or 1 only; existing assignments stay billed.
    expect(() => sqlite.prepare('UPDATE project_member SET bill_to_client=2').run()).toThrow(/CHECK/);
    expect(() => sqlite.prepare('UPDATE project_member SET bill_to_client=0').run()).not.toThrow();
    // Days adjustments only on an unissued draft, with a reason.
    expect(() =>
      sqlite
        .prepare(
          "INSERT INTO invoice_extra_adjustment(id,invoice_id,worker_id,item_kind,reason,created_by,created_at) VALUES('a1','missing','b5-worker','per_diem','Agreed with the client','b5-owner','2026-12-04T00:00:00Z')",
        )
        .run(),
    ).toThrow(/unissued draft/);

    // U6: offices are never deleted; office, contact and project stay under one client.
    expect(() => sqlite.prepare('DELETE FROM client_office WHERE id=?').run(office.id)).toThrow(
      /history retained/,
    );
    const other = repository.createClient(f.owner, {
      legalName: 'Other',
      displayName: 'Other',
      currency: 'EUR',
      timezone: 'UTC',
      billingEmail: 'other@example.test',
      billingAddress: 'Other',
    });
    expect(() =>
      sqlite.prepare('UPDATE client_office SET client_id=? WHERE id=?').run(other.id, office.id),
    ).toThrow(/cannot move/);
    expect(() =>
      sqlite.prepare('UPDATE project SET client_office_id=? WHERE id=?').run(office.id, f.project.id),
    ).not.toThrow();
    const foreign = repository.saveClientOffice(f.owner, {
      clientId: other.id,
      name: 'Elsewhere',
      billingAddress: 'Elsewhere',
    });
    expect(() =>
      sqlite.prepare('UPDATE project SET client_office_id=? WHERE id=?').run(foreign.id, f.project.id),
    ).toThrow(/project office must belong/);
    expect(() =>
      sqlite
        .prepare("UPDATE client_contact SET office_id=? WHERE client_id=?")
        .run(foreign.id, f.client.id),
    ).toThrow(/contact office must belong/);
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(integrityCheck(sqlite)).toBe('ok');
  }, 180_000);
});
