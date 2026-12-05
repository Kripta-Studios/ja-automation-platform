import type { DatabaseSync } from 'node:sqlite';
import { canManageClients, newId, type Principal } from '@ja/domain';
import { activeClientContactSql } from '../invoices/client-contact-archive-schema.ts';
import type { ClientRepositoryDependencies } from './client-repository.ts';

/**
 * Client offices (R3, migration 0104; plan 04-invoicing section 10).
 *
 * An office is an address and people of the same client, never another legal entity: the
 * invoice keeps the client's legal name. Offices are archived, never deleted. A project points
 * to the office its invoices go to; a draft invoice may choose another office or other
 * recipients; at issue the office and the recipients are frozen in the invoice snapshot.
 */

export type ClientOfficeInput = Readonly<{
  clientId: string;
  name: string;
  billingAddress: string;
  taxId?: string | null;
  defaultContactId?: string | null;
}>;

export type ClientOfficeRow = Readonly<{
  id: string;
  client_id: string;
  name: string;
  billing_address: string;
  tax_id: string | null;
  default_contact_id: string | null;
  default_contact_name: string | null;
  default_contact_email: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}>;

const officeSchemaCache = new WeakMap<DatabaseSync, boolean>();

/**
 * True once migration 0104 is applied. Upgrade tests and a rollback window open databases at an
 * older schema; office-aware code then behaves exactly as before offices existed.
 */
export function clientOfficesAvailable(sqlite: DatabaseSync): boolean {
  let available = officeSchemaCache.get(sqlite);
  if (available === undefined) {
    available = Boolean(
      sqlite.prepare("SELECT 1 FROM pragma_table_info('project') WHERE name='client_office_id'").get(),
    );
    officeSchemaCache.set(sqlite, available);
  }
  return available;
}

const OFFICE_COLUMNS = `o.id,o.client_id,o.name,o.billing_address,o.tax_id,o.default_contact_id,
  dc.name default_contact_name,dc.email default_contact_email,o.archived_at,o.created_at,o.updated_at,o.version`;

const isDuplicateOfficeName = (error: unknown): boolean =>
  error instanceof Error && error.message.includes('client_office_name_unique');

export class ClientOfficeRepository {
  private readonly deps: ClientRepositoryDependencies;

  constructor(deps: ClientRepositoryDependencies) {
    this.deps = deps;
  }

  /** Active offices first (by name); archived ones only when asked for. */
  listClientOffices(
    principal: Principal,
    clientId: string,
    options: { includeArchived?: boolean } = {},
  ): ClientOfficeRow[] {
    const { deps } = this;
    deps.assertReadable(principal);
    if (
      !canManageClients(principal) &&
      principal.role !== 'auditor_read_only' &&
      principal.role !== 'project_manager'
    )
      return deps.accessDenied('Client administration required');
    if (principal.role === 'project_manager') {
      const ids = [...principal.projectIds];
      if (
        ids.length === 0 ||
        !deps.sqlite
          .prepare(
            `SELECT 1 FROM project WHERE client_id=? AND id IN (${ids.map(() => '?').join(',')}) LIMIT 1`,
          )
          .get(clientId, ...ids)
      )
        return deps.accessDenied('Client office is outside the project scope');
    }
    return deps.sqlite
      .prepare(
        `SELECT ${OFFICE_COLUMNS} FROM client_office o LEFT JOIN client_contact dc ON dc.id=o.default_contact_id
          WHERE o.client_id=?${options.includeArchived ? '' : ' AND o.archived_at IS NULL'}
          ORDER BY o.archived_at IS NOT NULL, lower(o.name)`,
      )
      .all(clientId) as ClientOfficeRow[];
  }

  /** Every office of every client, for client pickers on management screens. */
  listAllClientOffices(principal: Principal): ClientOfficeRow[] {
    const { deps } = this;
    deps.assertReadable(principal);
    if (!canManageClients(principal) && principal.role !== 'auditor_read_only')
      return deps.accessDenied('Client administration required');
    return deps.sqlite
      .prepare(
        `SELECT ${OFFICE_COLUMNS} FROM client_office o LEFT JOIN client_contact dc ON dc.id=o.default_contact_id
          ORDER BY o.client_id, o.archived_at IS NOT NULL, lower(o.name)`,
      )
      .all() as ClientOfficeRow[];
  }

  /** Creates an office (no `officeId`) or updates one with optimistic locking. */
  saveClientOffice(
    principal: Principal,
    input: ClientOfficeInput & { officeId?: string; expectedVersion?: number },
  ): { id: string; version: number; created: boolean } {
    const { deps } = this;
    deps.assertActive(principal);
    if (!canManageClients(principal)) return deps.accessDenied('Client administration required');
    const name = deps.assertText(input.name, 'Office name', 120).trim();
    if (!name) return deps.validation('Office name is required');
    if (typeof input.billingAddress !== 'string' || !input.billingAddress.trim())
      return deps.validation('Invoice address is required');
    const billingAddress = deps.assertText(input.billingAddress, 'Invoice address', 2000);
    const taxId = input.taxId?.replace(/\s+/gu, ' ').trim() || null;
    if (taxId && taxId.length > 64) return deps.validation('Tax ID is too long');
    const defaultContactId = input.defaultContactId?.trim() || null;
    return deps.transaction(() => {
      if (!deps.sqlite.prepare('SELECT 1 FROM client WHERE id=?').get(input.clientId))
        return deps.validation('Client not found');
      if (defaultContactId && !this.contactBelongs(defaultContactId, input.clientId))
        return deps.validation('Main contact must be a contact of this client');
      const timestamp = deps.now();
      try {
        if (!input.officeId) {
          const id = newId();
          deps.sqlite
            .prepare(
              'INSERT INTO client_office(id,client_id,name,billing_address,tax_id,default_contact_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
            )
            .run(id, input.clientId, name, billingAddress, taxId, defaultContactId, timestamp, timestamp);
          deps.audit(principal, 'client_office.create', 'client_office', id, {
            clientId: input.clientId,
            after: { name, billingAddress, taxId, defaultContactId },
          });
          return { id, version: 1, created: true };
        }
        const existing = this.office(input.officeId);
        if (!existing || existing.client_id !== input.clientId)
          return deps.validation('Office not found');
        if (existing.archived_at) return deps.conflict('Restore the office before changing it');
        if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion)
          return deps.conflict('Office changed. Reload before saving.');
        const updated = deps.sqlite
          .prepare(
            'UPDATE client_office SET name=?,billing_address=?,tax_id=?,default_contact_id=?,updated_at=?,version=version+1 WHERE id=? AND version=? AND archived_at IS NULL',
          )
          .run(name, billingAddress, taxId, defaultContactId, timestamp, existing.id, existing.version);
        if (updated.changes !== 1) return deps.conflict('Office changed. Reload before saving.');
        deps.audit(principal, 'client_office.update', 'client_office', existing.id, {
          clientId: existing.client_id,
          before: {
            name: existing.name,
            billingAddress: existing.billing_address,
            taxId: existing.tax_id,
            defaultContactId: existing.default_contact_id,
          },
          after: { name, billingAddress, taxId, defaultContactId },
          version: existing.version,
        });
        return { id: existing.id, version: existing.version + 1, created: false };
      } catch (error) {
        if (isDuplicateOfficeName(error))
          return deps.conflict('This client already has an office with that name');
        throw error;
      }
    });
  }

  /**
   * Archive keeps the row: projects, contacts and issued invoices that name it keep working.
   * An archived office is no longer offered for new projects or invoices.
   */
  archiveClientOffice(principal: Principal, officeId: string): { id: string; version: number } {
    return this.setArchived(principal, officeId, true);
  }

  restoreClientOffice(principal: Principal, officeId: string): { id: string; version: number } {
    return this.setArchived(principal, officeId, false);
  }

  private setArchived(principal: Principal, officeId: string, archive: boolean) {
    const { deps } = this;
    deps.assertActive(principal);
    if (!canManageClients(principal)) return deps.accessDenied('Client administration required');
    return deps.transaction(() => {
      const existing = this.office(officeId);
      if (!existing) return deps.validation('Office not found');
      if (Boolean(existing.archived_at) === archive)
        return { id: existing.id, version: existing.version };
      const timestamp = deps.now();
      try {
        deps.sqlite
          .prepare(
            'UPDATE client_office SET archived_at=?,updated_at=?,version=version+1 WHERE id=? AND version=?',
          )
          .run(archive ? timestamp : null, timestamp, existing.id, existing.version);
      } catch (error) {
        if (isDuplicateOfficeName(error))
          return deps.conflict('An active office of this client already has that name');
        throw error;
      }
      deps.audit(
        principal,
        archive ? 'client_office.archive' : 'client_office.restore',
        'client_office',
        existing.id,
        {
          clientId: existing.client_id,
          before: { ...existing },
          version: existing.version,
        },
      );
      return { id: existing.id, version: existing.version + 1 };
    });
  }

  private office(officeId: string) {
    return this.deps.sqlite.prepare('SELECT * FROM client_office WHERE id=?').get(officeId) as
      | {
          id: string;
          client_id: string;
          name: string;
          billing_address: string;
          tax_id: string | null;
          default_contact_id: string | null;
          archived_at: string | null;
          version: number;
        }
      | undefined;
  }

  private contactBelongs(contactId: string, clientId: string) {
    return Boolean(
      this.deps.sqlite
        .prepare('SELECT 1 FROM client_contact WHERE id=? AND client_id=?')
        .get(contactId, clientId),
    );
  }
}

/**
 * Validates an office chosen for a contact, project or invoice: it must belong to the client
 * and be active, unless it is the value already stored (an archived office stays where it is).
 */
export function assertOfficeForClient(
  sqlite: DatabaseSync,
  officeId: string | null,
  clientId: string,
  currentOfficeId: string | null,
  validation: (message: string) => never,
): string | null {
  if (!officeId) return null;
  const row = sqlite
    .prepare('SELECT client_id,archived_at FROM client_office WHERE id=?')
    .get(officeId) as { client_id: string; archived_at: string | null } | undefined;
  if (!row || row.client_id !== clientId) return validation('Office must belong to this client');
  if (row.archived_at && officeId !== currentOfficeId)
    return validation('This office is archived. Restore it first.');
  return officeId;
}

// ---------------------------------------------------------------------------------------------
// Bill to / send to (plan 04 section 10.2): most specific wins, empty = follow the level above.
// ---------------------------------------------------------------------------------------------

export type InvoiceRecipients = { to: string[]; cc: string[] };

/** What a draft chose for itself. `undefined` = follow the project / office / client. */
export type DraftBillToChoice = Readonly<{
  /** `null` = no office on this invoice (client address); a string = that office. */
  officeId?: string | null;
  recipients?: InvoiceRecipients;
}>;

export type ResolvedBillTo = Readonly<{
  officeId: string | null;
  officeName: string | null;
  /** Office invoice address (null: no office, the client address applies). */
  officeAddress: string | null;
  officeTaxId: string | null;
  officeSource: 'invoice' | 'project' | 'none';
  /** The office was archived after it was chosen (still printed; shown as a warning). */
  officeArchived: boolean;
  recipients: InvoiceRecipients;
  recipientNames: string[];
  recipientsSource: 'invoice' | 'project' | 'office' | 'client' | 'none';
}>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
export const MAX_INVOICE_RECIPIENTS = 5;

function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      return objectOf(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function emailList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().toLowerCase())
        .filter((item) => EMAIL.test(item) && item.length <= 254),
    ),
  ].slice(0, MAX_INVOICE_RECIPIENTS);
}

/** Normalizes and checks a recipient list typed or picked on a screen. */
export function normalizeInvoiceRecipients(
  input: { to?: readonly string[]; cc?: readonly string[] },
  validation: (message: string) => never,
): InvoiceRecipients {
  const check = (list: readonly string[] | undefined, label: string) => {
    const values = (list ?? []).map((item) => String(item).trim().toLowerCase()).filter(Boolean);
    if (values.length > MAX_INVOICE_RECIPIENTS)
      return validation(`${label}: at most ${MAX_INVOICE_RECIPIENTS} addresses`);
    for (const value of values)
      if (!EMAIL.test(value) || value.length > 254) return validation(`${label}: ${value} is not an e-mail address`);
    return [...new Set(values)];
  };
  return { to: check(input.to, 'Send to'), cc: check(input.cc, 'Copy to') };
}

/** The draft's own choice, read from its snapshot keys `billTo` and `recipients`. */
export function draftBillToChoice(snapshot: unknown): DraftBillToChoice {
  const object = objectOf(snapshot);
  const billTo = objectOf(object.billTo);
  const recipients = object.recipients;
  return {
    ...('officeId' in billTo
      ? { officeId: typeof billTo.officeId === 'string' && billTo.officeId ? billTo.officeId : null }
      : {}),
    ...(recipients && typeof recipients === 'object' && !Array.isArray(recipients)
      ? {
          recipients: {
            to: emailList((recipients as Record<string, unknown>).to),
            cc: emailList((recipients as Record<string, unknown>).cc),
          },
        }
      : {}),
  };
}

/**
 * Resolves the office and the recipients of one invoice from its draft choice, its project,
 * its billing stream and its client. Read-only; used by the draft screens and at issue.
 */
export function resolveInvoiceBillTo(sqlite: DatabaseSync, invoiceId: string): ResolvedBillTo {
  const available = clientOfficesAvailable(sqlite);
  const row = sqlite
    .prepare(
      `SELECT i.snapshot_json,p.client_id,${available ? 'p.client_office_id' : 'NULL client_office_id'},br.billing_contact_id,br.recipient_email,c.billing_email
         FROM invoice i JOIN project p ON p.id=i.project_id JOIN client c ON c.id=p.client_id
         LEFT JOIN billing_rule br ON br.id=i.billing_rule_id WHERE i.id=?`,
    )
    .get(invoiceId) as
    | {
        snapshot_json: string | null;
        client_id: string;
        client_office_id: string | null;
        billing_contact_id: string | null;
        recipient_email: string | null;
        billing_email: string | null;
      }
    | undefined;
  if (!row) throw new Error('Invoice not found');
  const choice = draftBillToChoice(row.snapshot_json);
  return resolveBillTo(sqlite, {
    clientId: row.client_id,
    projectOfficeId: row.client_office_id,
    billingContactId: row.billing_contact_id,
    recipientEmail: row.recipient_email,
    clientBillingEmail: row.billing_email,
    choice: available ? choice : { ...(choice.recipients ? { recipients: choice.recipients } : {}) },
  });
}

export function resolveBillTo(
  sqlite: DatabaseSync,
  input: Readonly<{
    clientId: string;
    projectOfficeId: string | null;
    billingContactId: string | null;
    recipientEmail: string | null;
    clientBillingEmail: string | null;
    choice: DraftBillToChoice;
  }>,
): ResolvedBillTo {
  const { choice } = input;
  const officeSource: ResolvedBillTo['officeSource'] =
    choice.officeId !== undefined
      ? choice.officeId
        ? 'invoice'
        : 'none'
      : input.projectOfficeId
        ? 'project'
        : 'none';
  const officeId = choice.officeId !== undefined ? choice.officeId : input.projectOfficeId;
  const office = officeId
    ? (sqlite
        .prepare(
          'SELECT id,name,billing_address,tax_id,default_contact_id,archived_at FROM client_office WHERE id=? AND client_id=?',
        )
        .get(officeId, input.clientId) as
        | {
            id: string;
            name: string;
            billing_address: string;
            tax_id: string | null;
            default_contact_id: string | null;
            archived_at: string | null;
          }
        | undefined)
    : undefined;
  const contactEmail = (contactId: string | null) =>
    contactId
      ? ((
          sqlite
            .prepare(`SELECT email FROM client_contact WHERE id=? AND client_id=?${activeClientContactSql(sqlite)}`)
            .get(contactId, input.clientId) as { email: string | null } | undefined
        )?.email ?? null)
      : null;
  const single = (value: string | null | undefined) => emailList(value ? [value] : []);

  let recipients: InvoiceRecipients = { to: [], cc: [] };
  let recipientsSource: ResolvedBillTo['recipientsSource'] = 'none';
  // The project's billing contact belongs to the project's own office; an invoice that moved to
  // another office follows that office's people instead.
  const projectLevelApplies = officeSource !== 'invoice' || officeId === input.projectOfficeId;
  const projectTo = projectLevelApplies
    ? single(contactEmail(input.billingContactId) ?? input.recipientEmail)
    : [];
  if (choice.recipients) {
    recipients = choice.recipients;
    recipientsSource = 'invoice';
  } else if (projectTo.length) {
    recipients = { to: projectTo, cc: [] };
    recipientsSource = 'project';
  } else if (office) {
    const officeTo = single(
      contactEmail(office.default_contact_id) ??
        (
          sqlite
            .prepare(
              `SELECT email FROM client_contact WHERE office_id=? AND client_id=? AND email IS NOT NULL AND trim(email)<>''${activeClientContactSql(sqlite)}
                ORDER BY is_billing_contact DESC,is_primary DESC,name LIMIT 1`,
            )
            .get(office.id, input.clientId) as { email: string } | undefined
        )?.email,
    );
    if (officeTo.length) {
      recipients = { to: officeTo, cc: [] };
      recipientsSource = 'office';
    }
  }
  if (recipientsSource === 'none' && !choice.recipients) {
    const clientTo = single(input.clientBillingEmail);
    if (clientTo.length) {
      recipients = { to: clientTo, cc: [] };
      recipientsSource = 'client';
    }
  }
  const nameOf = sqlite.prepare(
    'SELECT name FROM client_contact WHERE client_id=? AND lower(email)=? ORDER BY is_billing_contact DESC,is_primary DESC,name LIMIT 1',
  );
  const recipientNames = recipients.to.map(
    (email) =>
      (nameOf.get(input.clientId, email) as { name: string } | undefined)?.name ?? email,
  );
  return {
    officeId: office?.id ?? null,
    officeName: office?.name ?? null,
    officeAddress: office?.billing_address ?? null,
    officeTaxId: office?.tax_id ?? null,
    officeSource: office ? officeSource : 'none',
    officeArchived: Boolean(office?.archived_at),
    recipients,
    recipientNames,
    recipientsSource,
  };
}
