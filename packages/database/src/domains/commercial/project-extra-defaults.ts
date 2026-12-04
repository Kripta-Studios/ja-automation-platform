import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, newId, type Principal } from '@ja/domain';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { recordAuditEvent } from '../../core/audit.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import {
  AssignmentExtrasRepository,
  assignmentExtrasVersions,
  type AssignmentExtrasView,
} from './assignment-extras.ts';
import {
  normalizeExtraItems,
  parseCategoriesJson,
  sameExtraItems,
  type ExtraCounted,
  type ExtraItem,
  type ExtraItemInput,
  type ExtraItemKind,
} from './extra-items.ts';

/**
 * Project Settings > "Defaults for new people", Extras card (plan 02 sections 2.3.2 and 4;
 * plan 12 section 4.3). Append-only versions of named items per project (migration 0102).
 *
 * The defaults are a template: when a person is added to the project, the items are copied
 * into his first Extras version (his own, audited, and editable). People already on the
 * project do not change when the defaults change. A default worker amount is in the
 * currency it was saved in (`worker_currency`, the project currency in project mode) and is
 * copied only to a person paid in that currency; it is never converted.
 */
export type ProjectExtraDefaultItem = ExtraItem & Readonly<{ workerCurrency: string }>;

export type ProjectExtraDefaults = Readonly<{
  id: string;
  projectId: string;
  version: number;
  effectiveFrom: string | null;
  createdAt: string;
  items: readonly ProjectExtraDefaultItem[];
}>;

type DefaultRow = {
  id: string;
  project_id: string;
  version: number;
  effective_from: string | null;
  created_at: string;
};

type DefaultItemRow = {
  id: string;
  position: number;
  kind: ExtraItemKind;
  name: string | null;
  counted: ExtraCounted;
  client_unit_minor: string | null;
  worker_unit_minor: string | null;
  invoice_text: string | null;
  replaces_categories_json: string | null;
  worker_currency: string | null;
};

function defaultsReady(sqlite: DatabaseSync): boolean {
  return (
    (
      sqlite
        .prepare(
          `SELECT COUNT(*) n FROM sqlite_master WHERE type='table'
             AND name IN ('project_extra_default','project_extra_default_item')`,
        )
        .get() as { n: number }
    ).n === 2
  );
}

/** The newest defaults version of a project (null: none, or before migration 0102). */
export function latestProjectExtraDefaults(
  sqlite: DatabaseSync,
  projectId: string,
): ProjectExtraDefaults | null {
  if (!defaultsReady(sqlite)) return null;
  const row = sqlite
    .prepare(
      `SELECT d.id,d.project_id,d.version,d.effective_from,d.created_at FROM project_extra_default d
        WHERE d.project_id=? ORDER BY d.version DESC LIMIT 1`,
    )
    .get(projectId) as DefaultRow | undefined;
  if (!row) return null;
  const currency = (
    sqlite.prepare('SELECT currency FROM project WHERE id=?').get(projectId) as
      | { currency: string }
      | undefined
  )?.currency;
  const items = (
    sqlite
      .prepare(
        `SELECT id,position,kind,name,counted,CAST(client_unit_minor AS TEXT) client_unit_minor,
                CAST(worker_unit_minor AS TEXT) worker_unit_minor,invoice_text,
                replaces_categories_json,worker_currency
           FROM project_extra_default_item WHERE project_extra_default_id=? ORDER BY position`,
      )
      .all(row.id) as DefaultItemRow[]
  ).map(
    (item): ProjectExtraDefaultItem => ({
      id: item.id,
      position: Number(item.position),
      kind: item.kind,
      name: item.name,
      counted: item.counted,
      clientUnitMinor: item.client_unit_minor,
      workerUnitMinor: item.worker_unit_minor,
      invoiceText: item.invoice_text,
      replacesCategories: parseCategoriesJson(item.replaces_categories_json),
      workerCurrency: item.worker_currency ?? currency ?? '',
    }),
  );
  return {
    id: row.id,
    projectId: row.project_id,
    version: Number(row.version),
    effectiveFrom: row.effective_from,
    createdAt: row.created_at,
    items,
  };
}

/**
 * The defaults as the items of one person's first Extras version: a worker amount saved in
 * another currency than his pay currency is left empty (never converted); an item left with
 * no amount at all is dropped.
 */
export function projectExtraDefaultsForPerson(
  defaults: ProjectExtraDefaults | null,
  payCurrency: string,
): ExtraItemInput[] {
  if (!defaults) return [];
  return defaults.items.flatMap((item) => {
    const worker = item.workerCurrency === payCurrency ? item.workerUnitMinor : null;
    if (item.clientUnitMinor === null && worker === null) return [];
    return [
      {
        kind: item.kind,
        name: item.name,
        counted: item.counted,
        clientUnitMinor: item.clientUnitMinor,
        workerUnitMinor: worker,
        invoiceText: item.invoiceText,
        replacesCategories: item.replacesCategories,
      },
    ];
  });
}

export class ProjectExtraDefaultsRepository {
  constructor(private readonly sqlite: DatabaseSync) {}

  private assertFinance(principal: Principal): void {
    assertActiveAccount(this.sqlite, principal, AccessDeniedError);
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
    const current = this.sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(principal.userId) as { role: string; status: string } | undefined;
    if (
      !canManageBilling(principal) ||
      !current ||
      current.status !== 'active' ||
      !['owner_admin', 'finance_admin'].includes(current.role)
    )
      throw new AccessDeniedError('Owner or Finance role required');
  }

  get(principal: Principal, projectId: string): ProjectExtraDefaults | null {
    this.assertFinance(principal);
    return latestProjectExtraDefaults(this.sqlite, projectId);
  }

  /** Save the defaults as a new version (audited). Unchanged items write nothing. */
  set(
    principal: Principal,
    input: Readonly<{
      projectId: string;
      /** Current defaults version (0 when none yet): a concurrent change is a conflict. */
      expectedVersion: number;
      items: readonly ExtraItemInput[];
      reason?: string | null;
    }>,
  ): ProjectExtraDefaults | null {
    this.assertFinance(principal);
    if (!defaultsReady(this.sqlite))
      throw new ValidationError('Defaults for new people need the latest database update');
    if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0)
      throw new ValidationError('Current defaults version required');
    const items = normalizeExtraItems(input.items);
    const reason =
      typeof input.reason === 'string' && input.reason.trim()
        ? input.reason.trim().slice(0, 2000)
        : null;
    return runImmediateTransaction(this.sqlite, 'project-extra-defaults', () => {
      const project = this.sqlite
        .prepare('SELECT id,currency FROM project WHERE id=?')
        .get(input.projectId) as { id: string; currency: string } | undefined;
      if (!project) throw new ValidationError('Project not found');
      const current = latestProjectExtraDefaults(this.sqlite, project.id);
      if ((current?.version ?? 0) !== input.expectedVersion)
        throw new ConflictError('Defaults changed. Reload before saving.');
      // Project mode has no pay currency picker: worker amounts are in the project currency.
      const workerCurrency = project.currency;
      const unchanged =
        (!current && !items.length) ||
        (current &&
          sameExtraItems(current.items, items) &&
          current.items.every((item) => item.workerCurrency === workerCurrency));
      if (unchanged) return current;
      const id = newId();
      const version = (current?.version ?? 0) + 1;
      const now = new Date().toISOString();
      this.sqlite
        .prepare(
          `INSERT INTO project_extra_default(id,project_id,version,effective_from,created_by,created_at)
           VALUES(?,?,?,NULL,?,?)`,
        )
        .run(id, project.id, version, principal.userId, now);
      const insert = this.sqlite.prepare(
        `INSERT INTO project_extra_default_item(id,project_extra_default_id,position,kind,name,counted,
           client_unit_minor,worker_unit_minor,invoice_text,replaces_categories_json,worker_currency)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      );
      for (const item of items)
        insert.run(
          newId(),
          id,
          item.position,
          item.kind,
          item.name,
          item.counted,
          item.clientUnitMinor,
          item.workerUnitMinor,
          item.invoiceText,
          JSON.stringify(item.replacesCategories),
          item.workerUnitMinor === null ? null : workerCurrency,
        );
      const audit = (list: readonly Omit<ExtraItem, 'id'>[]) =>
        list.map((item) => ({
          kind: item.kind,
          name: item.name,
          counted: item.counted,
          clientUnitMinor: item.clientUnitMinor,
          workerUnitMinor: item.workerUnitMinor,
          invoiceText: item.invoiceText,
          replacesCategories: item.replacesCategories,
        }));
      recordAuditEvent(this.sqlite, principal, 'project.extra_defaults_set', 'project', project.id, {
        projectId: project.id,
        projectExtraDefaultId: id,
        version,
        currency: project.currency,
        workerCurrency,
        before: current ? { items: audit(current.items) } : null,
        after: { items: audit(items) },
        ...(reason ? { reason } : {}),
      });
      return latestProjectExtraDefaults(this.sqlite, project.id);
    });
  }

  /**
   * Copy the project's defaults into the first Extras version of a newly added person.
   * Nothing happens when the person already has Extras or the project has no defaults.
   */
  applyToAssignment(principal: Principal, projectMemberId: string): AssignmentExtrasView | null {
    this.assertFinance(principal);
    const member = this.sqlite
      .prepare(
        `SELECT pm.id,pm.project_id,p.currency FROM project_member pm JOIN project p ON p.id=pm.project_id
          WHERE pm.id=? AND pm.status='active'`,
      )
      .get(projectMemberId) as { id: string; project_id: string; currency: string } | undefined;
    if (!member) throw new ValidationError('Project assignment is unavailable');
    if (assignmentExtrasVersions(this.sqlite, member.id).length) return null;
    const payCurrency = this.payCurrency(member.id) ?? member.currency;
    const items = projectExtraDefaultsForPerson(
      latestProjectExtraDefaults(this.sqlite, member.project_id),
      payCurrency,
    );
    if (!items.length) return null;
    return new AssignmentExtrasRepository(this.sqlite).set(principal, {
      projectMemberId: member.id,
      expectedVersion: 0,
      items,
      reason: 'Defaults for new people',
    });
  }

  // TODO(pay-currency): use payCurrencyFor(sqlite, projectMemberId) once it lands.
  private payCurrency(projectMemberId: string): string | null {
    const hasColumn = (
      this.sqlite.prepare('PRAGMA table_info(project_member)').all() as { name: string }[]
    ).some((column) => column.name === 'pay_currency');
    if (!hasColumn) return null;
    return (
      (
        this.sqlite.prepare('SELECT pay_currency FROM project_member WHERE id=?').get(projectMemberId) as
          | { pay_currency: string | null }
          | undefined
      )?.pay_currency ?? null
    );
  }
}
