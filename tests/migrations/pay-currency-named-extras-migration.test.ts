import { afterEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { createDatabase, integrityCheck, recordAuditEvent } from '@ja/database';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture';

/**
 * Migration 0102 (R1, plan 14 section 9.2): pay currency per person and project, named extras
 * items, project extras defaults, expense quantity x unit. Additive only: no business table is
 * rebuilt and no business row changes. Plan 14 section 11.3: U1 (upgrade keeps rows, new
 * columns NULL), U6 (append-only / recreated triggers), U7 (audit registry).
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

const NOW = '2026-11-10T10:00:00.000Z';
const BUSINESS_TABLES = [
  'user',
  'client',
  'project',
  'project_member',
  'assignment_extra',
  'expense',
  'time_entry',
  'invoice',
  'compensation_rule',
  'compensation_settlement',
  'audit_event',
  'audit_action_registry',
] as const;
const NEW_ACTIONS = [
  'assignment.pay_currency_set',
  'project.extra_defaults_set',
  'expense.claim_cover_choice',
];
// Reviewed actions 0103 (owner R2 fixes), 0104 (client offices), 0105 (finance engine) and
// 0106 (back office, worker messages) and 0107 (amount invoiced outside) add after this migration on a full upgrade.
const LATER_ACTIONS = [
  'client_office.create',
  'client_office.update',
  'client_office.archive',
  'client_office.restore',
  'legal_entity.group_set',
  'assignment.bill_to_client_change',
  'invoice.extra_days_adjust',
  'time.owner_edit_approve',
  'expense.owner_edit',
  'expense.owner_edit_approve',
  'expense.external_invoice_mark',
  'expense.external_invoice_revert',
  'invoice.draft_source_release',
  'client_contact.archive',
  'client_contact.restore',
  'invoice.cost_recalculated',
  'access.back_office_grant',
  'access.back_office_switch',
  'access.back_office_revoke',
  'record.back_office_change_request',
  'record.back_office_edit',
  'worker_message.send',
  'worker_message.cancel',
  'time.external_invoice_income',
  'expense.external_invoice_income',
  // 0111 (owner project currency change)
  'project.currency_change',
];
const orderOf = (name: string) => (name === 'audit_action_registry' ? '1,2,3,4' : 'rowid');
const NEW_COLUMNS: Record<string, string[]> = {
  project_member: ['pay_currency'],
  assignment_extra: ['worker_currency'],
  expense: ['quantity', 'unit_amount_minor', 'assignment_extra_item_id'],
};
// Columns later migrations add on a full upgrade, with their defaults for existing rows.
const LATER_COLUMNS: Record<string, Record<string, unknown>> = {
  expense: { reimbursement_override: null },
  project: { client_office_id: null },
  project_member: { bill_to_client: 1 },
  client_contact: { office_id: null, archived_at: null },
  legal_entity: { issuer_group_id: null },
};

function triggerSql(s: DatabaseSync, name: string): string {
  return (
    s.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?").get(name) as {
      sql: string;
    }
  ).sql;
}

function memberId(f: B5LifecycleSecurityFixture): string {
  return (
    f.sqlite
      .prepare("SELECT id FROM project_member WHERE project_id=? AND user_id='b5-worker'")
      .get(f.project.id) as { id: string }
  ).id;
}

function insertExpense(
  s: DatabaseSync,
  projectId: string,
  id: string,
  amount: number,
  extra: { quantity?: number | null; unit?: number | null; invoiceId?: string | null } = {},
): void {
  const hasQuantity = Boolean(
    s.prepare("SELECT 1 FROM pragma_table_info('expense') WHERE name='quantity'").get(),
  );
  if (hasQuantity)
    s.prepare(
      `INSERT INTO expense(id,project_id,worker_id,spent_on,category,currency,amount_minor,client_treatment,
         invoice_id,created_at,updated_at,quantity,unit_amount_minor)
       VALUES(?,?,'b5-worker','2026-11-09','meals','EUR',?,'reimbursable',?,?,?,?,?)`,
    ).run(
      id,
      projectId,
      amount,
      extra.invoiceId ?? null,
      NOW,
      NOW,
      extra.quantity ?? null,
      extra.unit ?? null,
    );
  else
    s.prepare(
      `INSERT INTO expense(id,project_id,worker_id,spent_on,category,currency,amount_minor,client_treatment,
         invoice_id,created_at,updated_at)
       VALUES(?,?,'b5-worker','2026-11-09','meals','EUR',?,'reimbursable',?,?,?)`,
    ).run(id, projectId, amount, extra.invoiceId ?? null, NOW, NOW);
}

function insertExtra(s: DatabaseSync, id: string, member: string, version: number): void {
  s.prepare(
    `INSERT INTO assignment_extra(id,project_member_id,version,currency,per_diem_client_minor,per_diem_worker_minor,
       created_by,created_at) VALUES(?,?,?,'EUR',5000,4000,'b5-owner',?)`,
  ).run(id, member, version, NOW);
}

/** Seeds legacy rows at schema 101 (raw SQL, so the seed does not depend on new code). */
function seed101(f: B5LifecycleSecurityFixture): void {
  const s = f.sqlite;
  insertExtra(s, 'pcne-extra-1', memberId(f), 1);
  insertExpense(s, f.project.id, 'pcne-expense-draft', 12000);
  insertExpense(s, f.project.id, 'pcne-expense-invoiced', 3000, { invoiceId: 'pcne-invoice' });
  s.prepare(
    `INSERT INTO compensation_rule(id,worker_id,project_id,currency,rate_minor,rate_basis,effective_from,created_at,updated_at)
     VALUES('pcne-rule','b5-worker',?,'EUR',3000,'hourly','2026-01-01',?,?)`,
  ).run(f.project.id, NOW, NOW);
  s.prepare(
    `INSERT INTO compensation_settlement(id,worker_id,project_id,compensation_rule_id,period_start,period_end,
       source_basis,source_amount_minor,amount_minor,currency,state,settled_at,created_at,updated_at)
     VALUES('pcne-settlement','b5-worker',?,'pcne-rule','2026-11-02','2026-11-08','APPROVED_TIME',600,3000,'EUR','estimated',NULL,?,?)`,
  ).run(f.project.id, NOW, NOW);
}

function upgradedFrom101(): {
  f: B5LifecycleSecurityFixture;
  before: Record<string, unknown[]>;
  triggers101: Record<string, string>;
  metadata101: unknown[];
} {
  const prior = mkdtempSync(join(tmpdir(), 'ja-pay-currency-schema101-'));
  directories.push(prior);
  for (const entry of readdirSync(resolve('migrations')))
    if (entry === 'contracts' || (/^\d{4}_.+\.sql$/u.test(entry) && Number(entry.slice(0, 4)) <= 101))
      cpSync(join(resolve('migrations'), entry), join(prior, entry), { recursive: true });
  process.env.JA_MIGRATIONS_PATH = prior;
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  expect(f.sqlite.prepare('SELECT MAX(version) version FROM schema_migration').get()).toEqual({
    version: 101,
  });
  seed101(f);
  const before = Object.fromEntries(
    BUSINESS_TABLES.map((name) => [
      name,
      f.sqlite.prepare(`SELECT * FROM "${name}" ORDER BY ${orderOf(name)}`).all(),
    ]),
  );
  const triggers101 = Object.fromEntries(
    ['invoiced_expense_no_update', 'draft_invoice_expense_source_no_update'].map((name) => [
      name,
      triggerSql(f.sqlite, name),
    ]),
  );
  const metadata101 = f.sqlite
    .prepare('SELECT * FROM migration_contract_metadata ORDER BY migration_version')
    .all();
  f.sqlite.close();
  process.env.JA_MIGRATIONS_PATH = resolve('migrations');
  f.sqlite = createDatabase(join(f.directory, 'app.db')).sqlite;
  return { f, before, triggers101, metadata101 };
}

// Each test migrates two databases through every migration; the shared VPS is slow.
describe('pay currency and named extras migration102', { timeout: 180_000 }, () => {
  it('upgrades a populated schema 101 additively and keeps every row (U1, U7)', () => {
    const { f, before, metadata101 } = upgradedFrom101();
    const s = f.sqlite;
    // 0103 (owner R2 fixes), 0105 (finance engine), 0106 (back office) and 0107 (amount invoiced outside) run after 0102 on a full upgrade.
    expect(s.prepare('SELECT MAX(version) version FROM schema_migration').get()).toEqual({
      version: 111,
    });
    expect(
      s
        .prepare('SELECT migration_name FROM migration_contract_metadata WHERE migration_version=102')
        .get(),
    ).toEqual({ migration_name: 'pay_currency_named_extras' });
    expect(
      s
        .prepare('SELECT * FROM migration_contract_metadata WHERE migration_version<=101 ORDER BY migration_version')
        .all(),
    ).toEqual(metadata101);
    expect(integrityCheck(s)).toBe('ok');
    expect(s.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(s.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });

    for (const name of BUSINESS_TABLES) {
      const added = NEW_COLUMNS[name] ?? [];
      const rows = s.prepare(`SELECT * FROM "${name}" ORDER BY ${orderOf(name)}`).all() as Record<
        string,
        unknown
      >[];
      if (name === 'audit_action_registry') {
        expect(
          rows.filter(
            (row) =>
              !NEW_ACTIONS.includes(String(row.action)) &&
              !LATER_ACTIONS.includes(String(row.action)),
          ),
          name,
        ).toEqual(before[name]);
        continue;
      }
      expect(
        rows.map((row) => {
          const copy = { ...row };
          for (const column of added) {
            expect(copy[column], `${name}.${column}`).toBeNull();
            delete copy[column];
          }
          for (const [column, value] of Object.entries(LATER_COLUMNS[name] ?? {}))
            if (column in copy && !(column in ((before[name] as Record<string, unknown>[])[0] ?? {}))) {
              expect(copy[column], `${name}.${column}`).toBe(value);
              delete copy[column];
            }
          return copy;
        }),
        name,
      ).toEqual(before[name]);
    }
    for (const table of ['assignment_extra_item', 'project_extra_default', 'project_extra_default_item'])
      expect(s.prepare(`SELECT count(*) count FROM ${table}`).get(), table).toEqual({ count: 0 });
    for (const [table, columns] of Object.entries(NEW_COLUMNS))
      for (const column of columns)
        expect(
          s.prepare(`SELECT "notnull" FROM pragma_table_info('${table}') WHERE name=?`).get(column),
          `${table}.${column}`,
        ).toEqual({ notnull: 0 });
    // No business table was rebuilt: the settlement keeps its original UNIQUE and no component.
    expect(
      s.prepare("SELECT 1 FROM pragma_table_info('compensation_settlement') WHERE name='component'").get(),
    ).toBeUndefined();
    expect(
      s.prepare("SELECT 1 FROM sqlite_master WHERE name LIKE '%_v101' OR name LIKE '%_v102'").get(),
    ).toBeUndefined();

    // Reviewed actions: each new one can be written, an unknown one is still refused.
    expect(
      s
        .prepare(
          `SELECT action,entity_type,actor_kind,owner_packet,data_classification FROM audit_action_registry
           WHERE action IN ('assignment.pay_currency_set','project.extra_defaults_set','expense.claim_cover_choice')
           ORDER BY action`,
        )
        .all(),
    ).toEqual([
      {
        action: 'assignment.pay_currency_set',
        entity_type: 'project_member',
        actor_kind: 'user',
        owner_packet: 'WP-EXTRAS',
        data_classification: 'restricted',
      },
      {
        action: 'expense.claim_cover_choice',
        entity_type: 'expense',
        actor_kind: 'user',
        owner_packet: 'WP-EXTRAS',
        data_classification: 'restricted',
      },
      {
        action: 'project.extra_defaults_set',
        entity_type: 'project',
        actor_kind: 'user',
        owner_packet: 'WP-EXTRAS',
        data_classification: 'restricted',
      },
    ]);
    const principal = { userId: 'b5-owner', correlationId: 'pcne-correlation' };
    for (const [action, entityType, entityId] of [
      ['assignment.pay_currency_set', 'project_member', memberId(f)],
      ['project.extra_defaults_set', 'project', f.project.id],
      ['expense.claim_cover_choice', 'expense', 'pcne-expense-draft'],
    ] as const)
      expect(
        () => recordAuditEvent(s, principal, action, entityType, entityId, { reason: 'test' }),
        action,
      ).not.toThrow();
    expect(() =>
      recordAuditEvent(s, principal, 'expense.claim_cover_unknown', 'expense', 'pcne-expense-draft', {}),
    ).toThrow();
    expect(() =>
      s
        .prepare(
          `INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification)
           VALUES('B5-R4','expense.unreviewed','expense','user','WP-EXTRAS','restricted')`,
        )
        .run(),
    ).toThrow(/reviewed manifest/u);
  });

  it('keeps quantity x unit exact on insert and update; legacy rows keep working', () => {
    const { f } = upgradedFrom101();
    const s = f.sqlite;
    const p = f.project.id;
    insertExpense(s, p, 'pcne-q-ok', 16000, { quantity: 4, unit: 4000 });
    expect(() => insertExpense(s, p, 'pcne-q-bad', 15000, { quantity: 4, unit: 4000 })).toThrow(
      /quantity x unit amount/u,
    );
    expect(() => insertExpense(s, p, 'pcne-q-half', 4000, { quantity: 1 })).toThrow(
      /quantity x unit amount/u,
    );
    expect(() => insertExpense(s, p, 'pcne-u-half', 4000, { unit: 4000 })).toThrow(
      /quantity x unit amount/u,
    );
    expect(() => insertExpense(s, p, 'pcne-q-zero', 0, { quantity: 0, unit: 4000 })).toThrow(
      /CHECK/u,
    );
    expect(() => insertExpense(s, p, 'pcne-q-big', 0, { quantity: 10000, unit: 0 })).toThrow(
      /CHECK/u,
    );
    expect(() => insertExpense(s, p, 'pcne-u-neg', -4, { quantity: 1, unit: -4 })).toThrow(
      /CHECK/u,
    );
    // Update: the three numbers must agree after every change.
    expect(() =>
      s.prepare("UPDATE expense SET amount_minor=17000 WHERE id='pcne-q-ok'").run(),
    ).toThrow(/quantity x unit amount/u);
    expect(() => s.prepare("UPDATE expense SET quantity=5 WHERE id='pcne-q-ok'").run()).toThrow(
      /quantity x unit amount/u,
    );
    expect(() =>
      s.prepare("UPDATE expense SET quantity=NULL WHERE id='pcne-q-ok'").run(),
    ).toThrow(/quantity x unit amount/u);
    s.prepare("UPDATE expense SET quantity=5,amount_minor=20000 WHERE id='pcne-q-ok'").run();
    s.prepare(
      "UPDATE expense SET quantity=NULL,unit_amount_minor=NULL,amount_minor=19000 WHERE id='pcne-q-ok'",
    ).run();
    // A legacy expense (no quantity) is edited exactly as before.
    s.prepare("UPDATE expense SET amount_minor=12500 WHERE id='pcne-expense-draft'").run();
    s.prepare(
      "UPDATE expense SET quantity=3,unit_amount_minor=4000,amount_minor=12000 WHERE id='pcne-expense-draft'",
    ).run();
    expect(
      s
        .prepare("SELECT amount_minor,quantity,unit_amount_minor FROM expense WHERE id='pcne-expense-draft'")
        .get(),
    ).toEqual({ amount_minor: 12000, quantity: 3, unit_amount_minor: 4000 });
  });

  it('protects the new expense columns on invoiced and draft-invoice expenses (U6)', () => {
    const { f, triggers101 } = upgradedFrom101();
    const s = f.sqlite;
    const added = {
      invoiced_expense_no_update:
        '  NEW.quantity IS NOT OLD.quantity OR\n  NEW.unit_amount_minor IS NOT OLD.unit_amount_minor OR\n  NEW.assignment_extra_item_id IS NOT OLD.assignment_extra_item_id OR\n',
      draft_invoice_expense_source_no_update:
        ' OR\n  NEW.quantity IS NOT OLD.quantity OR NEW.unit_amount_minor IS NOT OLD.unit_amount_minor OR\n  NEW.assignment_extra_item_id IS NOT OLD.assignment_extra_item_id',
    };
    // Same text as schema 101, plus only the three new columns.
    for (const [name, lines] of Object.entries(added)) {
      const current = triggerSql(s, name);
      expect(current, name).toContain(lines);
      expect(current.replace(lines, ''), name).toBe(triggers101[name]);
    }
    // Still refuses what it refused before, and now a change of the new columns.
    expect(() =>
      s.prepare("UPDATE expense SET amount_minor=1 WHERE id='pcne-expense-invoiced'").run(),
    ).toThrow(/invoiced expense is immutable/u);
    expect(() =>
      s
        .prepare(
          "UPDATE expense SET quantity=1,unit_amount_minor=3000 WHERE id='pcne-expense-invoiced'",
        )
        .run(),
    ).toThrow(/invoiced expense is immutable/u);
    insertExtra(s, 'pcne-extra-2', memberId(f), 2);
    s.prepare(
      `INSERT INTO assignment_extra_item(id,assignment_extra_id,position,kind,counted,client_unit_minor,worker_unit_minor)
       VALUES('pcne-item-meals','pcne-extra-2',1,'meals','quantity',5000,4000)`,
    ).run();
    expect(() =>
      s
        .prepare(
          "UPDATE expense SET assignment_extra_item_id='pcne-item-meals' WHERE id='pcne-expense-invoiced'",
        )
        .run(),
    ).toThrow(/invoiced expense is immutable/u);
    // Not invoiced: the link can be set; a dangling link is refused by the foreign key.
    s.prepare(
      "UPDATE expense SET assignment_extra_item_id='pcne-item-meals' WHERE id='pcne-expense-draft'",
    ).run();
    expect(() =>
      s
        .prepare("UPDATE expense SET assignment_extra_item_id='missing' WHERE id='pcne-expense-draft'")
        .run(),
    ).toThrow(/FOREIGN KEY/u);
  });

  it('keeps extras items append-only and on the current version only (U6)', () => {
    const { f } = upgradedFrom101();
    const s = f.sqlite;
    const item = s.prepare(
      `INSERT INTO assignment_extra_item(id,assignment_extra_id,position,kind,name,counted,client_unit_minor,
         worker_unit_minor,invoice_text,replaces_categories_json) VALUES(?,?,?,?,?,?,?,?,?,?)`,
    );
    item.run('pcne-i1', 'pcne-extra-1', 1, 'per_diem', null, 'day', 5000, 4000, null, '["meals"]');
    item.run('pcne-i2', 'pcne-extra-1', 2, 'other', 'Laundry', 'month', 2000, null, 'Laundry', '[]');
    expect(() =>
      item.run('pcne-i3', 'pcne-extra-1', 3, 'other', null, 'day', 1000, null, null, '[]'),
    ).toThrow(/CHECK/u);
    expect(() =>
      item.run('pcne-i4', 'pcne-extra-1', 4, 'hotel', null, 'day', null, null, null, '[]'),
    ).toThrow(/CHECK/u);
    expect(() =>
      item.run('pcne-i5', 'pcne-extra-1', 5, 'hotel', null, 'day', 0, null, null, '[]'),
    ).toThrow(/CHECK/u);
    expect(() =>
      item.run('pcne-i6', 'pcne-extra-1', 1, 'hotel', null, 'day', 100, null, null, '[]'),
    ).toThrow(/UNIQUE/u);
    expect(() =>
      item.run('pcne-i7', 'pcne-extra-1', 6, 'bonus', null, 'day', 100, null, null, '[]'),
    ).toThrow(/CHECK/u);
    expect(() =>
      item.run('pcne-i8', 'pcne-extra-1', 7, 'hotel', null, 'day', 100, null, null, 'meals'),
    ).toThrow(/CHECK/u);
    expect(() => s.prepare("UPDATE assignment_extra_item SET position=9 WHERE id='pcne-i1'").run()).toThrow(
      /append-only/u,
    );
    expect(() => s.prepare("DELETE FROM assignment_extra_item WHERE id='pcne-i1'").run()).toThrow(
      /append-only/u,
    );
    // A newer version makes the old one history: no more items on it.
    insertExtra(s, 'pcne-extra-2', memberId(f), 2);
    expect(() =>
      item.run('pcne-i9', 'pcne-extra-1', 8, 'meals', null, 'day', 100, null, null, '[]'),
    ).toThrow(/current version/u);
    item.run('pcne-i10', 'pcne-extra-2', 1, 'meals', null, 'quantity', 5000, 4000, null, '["meals"]');
    expect(() =>
      item.run('pcne-i11', 'missing-extra', 1, 'meals', null, 'day', 100, null, null, '[]'),
    ).toThrow(/FOREIGN KEY/u);
    // worker_currency on an Extras version follows the ISO shape.
    expect(() =>
      s
        .prepare(
          `INSERT INTO assignment_extra(id,project_member_id,version,currency,created_by,created_at,worker_currency)
           VALUES('pcne-extra-3',?,3,'EUR','b5-owner',?,'usd')`,
        )
        .run(memberId(f), NOW),
    ).toThrow(/CHECK/u);
    s.prepare(
      `INSERT INTO assignment_extra(id,project_member_id,version,currency,created_by,created_at,worker_currency)
       VALUES('pcne-extra-3',?,3,'EUR','b5-owner',?,'USD')`,
    ).run(memberId(f), NOW);
  });

  it('versions project extras defaults append-only', () => {
    const { f } = upgradedFrom101();
    const s = f.sqlite;
    const def = s.prepare(
      `INSERT INTO project_extra_default(id,project_id,version,effective_from,created_by,created_at)
       VALUES(?,?,?,?,'b5-owner',?)`,
    );
    def.run('pcne-d1', f.project.id, 1, '2026-11-01', NOW);
    expect(() => def.run('pcne-d3', f.project.id, 3, null, NOW)).toThrow(/version does not follow/u);
    expect(() => def.run('pcne-dx', f.project.id, 2, '2026-13-01', NOW)).toThrow(/CHECK/u);
    def.run('pcne-d2', f.project.id, 2, null, NOW);
    const item = s.prepare(
      `INSERT INTO project_extra_default_item(id,project_extra_default_id,position,kind,counted,client_unit_minor,
         worker_unit_minor,worker_currency) VALUES(?,?,?,?,?,?,?,?)`,
    );
    item.run('pcne-di1', 'pcne-d2', 1, 'per_diem', 'day', 5000, 4000, 'USD');
    item.run('pcne-di2', 'pcne-d2', 2, 'safety', 'month', 10000, null, null);
    expect(() => item.run('pcne-di3', 'pcne-d2', 3, 'meals', 'day', 100, 100, 'Usd')).toThrow(
      /CHECK/u,
    );
    expect(() => s.prepare("UPDATE project_extra_default SET version=5 WHERE id='pcne-d1'").run()).toThrow(
      /append-only/u,
    );
    expect(() => s.prepare("DELETE FROM project_extra_default WHERE id='pcne-d1'").run()).toThrow(
      /append-only/u,
    );
    expect(() =>
      s.prepare("UPDATE project_extra_default_item SET worker_unit_minor=1 WHERE id='pcne-di1'").run(),
    ).toThrow(/append-only/u);
    expect(() => s.prepare("DELETE FROM project_extra_default_item WHERE id='pcne-di1'").run()).toThrow(
      /append-only/u,
    );
  });

  it('fixes the pay currency once pay is approved or settled', () => {
    const { f } = upgradedFrom101();
    const s = f.sqlite;
    const member = memberId(f);
    const setCurrency = (value: string | null) =>
      s.prepare('UPDATE project_member SET pay_currency=? WHERE id=?').run(value, member);
    expect(() => setCurrency('usd')).toThrow(/CHECK/u);
    expect(() => setCurrency('US')).toThrow(/CHECK/u);
    // Only an estimated settlement: the currency can still change.
    setCurrency('USD');
    setCurrency(null);
    setCurrency('USD');
    s.prepare("UPDATE compensation_settlement SET state='settled',settled_at=? WHERE id='pcne-settlement'").run(
      NOW,
    );
    expect(() => setCurrency('EUR')).toThrow(/pay currency is fixed/u);
    expect(() => setCurrency(null)).toThrow(/pay currency is fixed/u);
    // Writing the same value, or another column, is not a change.
    setCurrency('USD');
    s.prepare('UPDATE project_member SET planned_minutes=600 WHERE id=?').run(member);
    // Other people on the project are not affected.
    const manager = (
      s
        .prepare("SELECT id FROM project_member WHERE project_id=? AND user_id='b5-manager'")
        .get(f.project.id) as { id: string }
    ).id;
    s.prepare("UPDATE project_member SET pay_currency='GBP' WHERE id=?").run(manager);
    expect(s.prepare('SELECT pay_currency FROM project_member WHERE id=?').get(member)).toEqual({
      pay_currency: 'USD',
    });
  });
});
