import type { DatabaseSync } from 'node:sqlite';
import { canManageClients, newId, type Principal } from '@ja/domain';
import type { Currency } from '@ja/money';
import { isValidIanaTimeZone } from '@ja/schemas';
import { activeClientContactSql } from '../invoices/client-contact-archive-schema.ts';
import { assertOfficeForClient, clientOfficesAvailable } from './client-offices.ts';

export type ClientInput = Readonly<{
  clientCode?: string;
  legalName: string;
  displayName: string;
  currency: Currency;
  timezone: string;
  billingEmail?: string;
  billingContactName?: string;
  billingAddress: string;
  paymentTermsDays?: number;
  poReference?: string;
  /** Client tax identification (VAT / NIF / CNPJ / EIN), printed on new invoices. */
  taxId?: string;
  notes?: string;
}>;

export type ClientContactInput = Readonly<{
  clientId: string;
  name: string;
  email?: string;
  phone?: string;
  role?: string;
  company?: string;
  location?: string;
  notes?: string;
  contactType?: 'general' | 'onsite';
  isBillingContact?: boolean;
  isPrimary?: boolean;
  /** Office of the client this contact works at (migration 0104); null = the whole client. */
  officeId?: string | null;
}>;

type ErrorFactory = (message: string) => never;

type ClientRow = Readonly<{
  id: string;
  client_code: string | null;
  legal_name: string;
  display_name: string;
  currency: Currency;
  timezone: string;
  billing_email: string | null;
  billing_address: string | null;
  po_reference: string | null;
  tax_id?: string | null;
  payment_terms_days: number;
  notes: string | null;
  status: string;
  version: number;
}>;

type ClientContactRow = Readonly<{
  id?: string;
  client_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: string | null;
  company: string | null;
  location: string | null;
  notes: string | null;
  contact_type: 'general' | 'onsite' | string;
  is_billing_contact: number;
  is_primary: number;
  office_id?: string | null;
}>;

export type ClientRepositoryDependencies = Readonly<{
  sqlite: DatabaseSync;
  transaction: <T>(work: () => T) => T;
  assertActive: (principal: Principal) => void;
  assertReadable: (principal: Principal) => void;
  audit: (
    principal: Principal,
    action: string,
    entityType: string,
    entityId: string,
    details: unknown,
  ) => void;
  nextSequence: (scope: string, scopeId: string) => number;
  now: () => string;
  assertText: (value: string, field: string, max?: number) => string;
  accessDenied: ErrorFactory;
  conflict: ErrorFactory;
  validation: ErrorFactory;
}>;

const isValidEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const isDuplicateClientCode = (error: unknown): boolean =>
  error instanceof Error &&
  error.message.includes("UNIQUE constraint failed: index 'client_client_code_unique'");

const isIsoCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp.getTime()) && timestamp.toISOString().slice(0, 10) === value;
};

export class ClientRepository {
  private readonly deps: ClientRepositoryDependencies;

  constructor(deps: ClientRepositoryDependencies) {
    this.deps = deps;
  }

  createClient(principal: Principal, input: ClientInput) {
    const { deps } = this;
    deps.assertActive(principal);
    if (!canManageClients(principal)) return deps.accessDenied('Client administration required');
    const legalName = deps.assertText(input.legalName, 'Legal name', 300);
    const displayName = deps.assertText(input.displayName, 'Display name', 160);
    const clientCode = input.clientCode?.trim()
      ? deps.assertText(input.clientCode.trim(), 'Client code', 40)
      : null;
    const timezone = deps.assertText(input.timezone, 'Timezone', 100);
    if (!isValidIanaTimeZone(timezone))
      return deps.validation('Timezone must be a valid IANA time zone');
    if (typeof input.billingAddress !== 'string')
      return deps.validation('Billing address is required for new clients');
    const billingAddress = deps.assertText(input.billingAddress, 'Billing address', 2000);
    const billingEmail =
      typeof input.billingEmail === 'string'
        ? input.billingEmail.trim().toLowerCase() || null
        : null;
    if (billingEmail && !isValidEmail(billingEmail))
      return deps.validation('Billing email is invalid');
    const billingContactName = input.billingContactName?.trim() || null;
    if (!billingEmail && !billingContactName)
      return deps.validation('A billing contact name or billing email is required');
    if (billingContactName && billingContactName.length > 160)
      return deps.validation('Billing contact name is too long');
    const poReference = input.poReference?.trim() || null;
    if (poReference && poReference.length > 200)
      return deps.validation('PO / reference is too long');
    const notes = input.notes?.trim() || null;
    if (notes && notes.length > 5000) return deps.validation('Client notes are too long');
    const paymentTermsDays = input.paymentTermsDays ?? 30;
    if (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 365)
      return deps.validation('Payment terms must be an integer between 0 and 365 days');
    return deps.transaction(() => {
      const sequence = deps.nextSequence('client', 'global');
      const id = newId();
      const clientNumber = `C-${String(sequence).padStart(4, '0')}`;
      const timestamp = deps.now();
      try {
        deps.sqlite
          .prepare(
            'INSERT INTO client(id,client_number,client_code,legal_name,display_name,status,currency,timezone,billing_email,billing_address,po_reference,payment_terms_days,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          )
          .run(
            id,
            clientNumber,
            clientCode,
            legalName,
            displayName,
            'active',
            input.currency,
            timezone,
            billingEmail,
            billingAddress,
            poReference,
            paymentTermsDays,
            notes,
            timestamp,
            timestamp,
          );
      } catch (error) {
        if (isDuplicateClientCode(error)) return deps.conflict('Client code already in use');
        throw error;
      }
      if (billingContactName) {
        const contactId = newId();
        deps.sqlite
          .prepare(
            'INSERT INTO client_contact(id,client_id,name,email,phone,role,is_billing_contact,is_primary,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
          )
          .run(
            contactId,
            id,
            deps.assertText(billingContactName, 'Billing contact name', 160),
            billingEmail,
            null,
            'billing',
            1,
            1,
            timestamp,
            timestamp,
          );
        deps.audit(principal, 'client_contact.create', 'client_contact', contactId, {
          clientId: id,
          isBillingContact: true,
          isPrimary: true,
        });
      }
      deps.audit(principal, 'client.create', 'client', id, { clientNumber, clientCode });
      return { id, clientNumber, clientCode };
    });
  }

  createClientContact(principal: Principal, input: ClientContactInput) {
    const { deps } = this;
    deps.assertActive(principal);
    if (!canManageClients(principal)) return deps.accessDenied('Client administration required');
    if (!deps.sqlite.prepare('SELECT 1 FROM client WHERE id=?').get(input.clientId))
      return deps.validation('Client not found');
    const role = input.role?.trim() ? deps.assertText(input.role, 'Contact role', 120) : null;
    const company = input.company?.trim()
      ? deps.assertText(input.company, 'Contact company', 200)
      : null;
    const location = input.location?.trim()
      ? deps.assertText(input.location, 'Contact location', 500)
      : null;
    const notes = input.notes?.trim() ? deps.assertText(input.notes, 'Contact notes', 5000) : null;
    const contactType = input.contactType ?? 'general';
    if (contactType !== 'general' && contactType !== 'onsite')
      return deps.validation('Contact type is invalid');
    const id = newId();
    const timestamp = deps.now();
    return deps.transaction(() => {
      const officeId = assertOfficeForClient(
        deps.sqlite,
        input.officeId?.trim() || null,
        input.clientId,
        null,
        deps.validation,
      );
      if (input.isPrimary)
        deps.sqlite
          .prepare('UPDATE client_contact SET is_primary=0 WHERE client_id=?')
          .run(input.clientId);
      deps.sqlite
        .prepare(
          `INSERT INTO client_contact(id,client_id,name,email,phone,role,company,location,notes,contact_type,is_billing_contact,is_primary,created_at,updated_at${officeId ? ',office_id' : ''}) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?${officeId ? ',?' : ''})`,
        )
        .run(
          id,
          input.clientId,
          deps.assertText(input.name, 'Contact name', 160),
          input.email?.trim().toLowerCase() || null,
          input.phone?.trim() || null,
          role,
          company,
          location,
          notes,
          contactType,
          input.isBillingContact ? 1 : 0,
          input.isPrimary ? 1 : 0,
          timestamp,
          timestamp,
          ...(officeId ? [officeId] : []),
        );
      deps.audit(principal, 'client_contact.create', 'client_contact', id, {
        clientId: input.clientId,
        isBillingContact: Boolean(input.isBillingContact),
        ...(officeId ? { officeId } : {}),
      });
      return { id };
    });
  }

  listClientContacts(principal: Principal, clientId: string) {
    const { deps } = this;
    deps.assertReadable(principal);
    if (
      !canManageClients(principal) &&
      principal.role !== 'auditor_read_only' &&
      principal.role !== 'project_manager'
    )
      return deps.accessDenied('Client administration required');
    if (!deps.sqlite.prepare('SELECT 1 FROM client WHERE id=?').get(clientId))
      return deps.validation('Client not found');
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
        return deps.accessDenied('Client contact is outside the project scope');
    }
    return deps.sqlite
      .prepare(
        // R2: archived contacts are listed only under "Show archived". R3: each contact's office.
        `SELECT id,client_id,name,email,phone,role,company,location,notes,contact_type,is_billing_contact,is_primary,${clientOfficesAvailable(deps.sqlite) ? 'office_id' : 'NULL office_id'},created_at,updated_at FROM client_contact WHERE client_id=?${activeClientContactSql(deps.sqlite)} ORDER BY is_primary DESC,name`,
      )
      .all(clientId);
  }

  listAllClientContacts(principal: Principal) {
    const { deps } = this;
    deps.assertReadable(principal);
    if (
      principal.role !== 'owner_admin' &&
      principal.role !== 'finance_admin' &&
      principal.role !== 'auditor_read_only' &&
      principal.role !== 'project_manager'
    )
      return deps.accessDenied('Client contacts are restricted to management roles');
    const projectIds = principal.role === 'project_manager' ? [...principal.projectIds] : [];
    if (principal.role === 'project_manager' && projectIds.length === 0) return [];
    const restriction = projectIds.length
      ? ` AND EXISTS (SELECT 1 FROM project p WHERE p.client_id=cc.client_id AND p.id IN (${projectIds.map(() => '?').join(',')}))`
      : '';
    return deps.sqlite
      .prepare(
        `SELECT cc.id,cc.client_id,cc.name,cc.email,cc.phone,cc.role,cc.company,cc.location,cc.notes,cc.contact_type,cc.is_billing_contact,cc.is_primary,${clientOfficesAvailable(deps.sqlite) ? 'cc.office_id' : 'NULL office_id'},
                c.client_number,c.display_name
         FROM client_contact cc JOIN client c ON c.id=cc.client_id
         WHERE 1=1${restriction}${activeClientContactSql(deps.sqlite, 'cc')} ORDER BY c.client_number,cc.is_primary DESC,cc.name`,
      )
      .all(...projectIds);
  }

  /**
   * Calendar projection of actual time records only. Planned worker assignments
   * are intentionally absent; role-specific access is enforced before rows
   * leave the repository, and the DTO never includes financial fields.
   */
  listClientCalendarEntries(principal: Principal, from: string, to: string) {
    const { deps } = this;
    deps.assertReadable(principal);
    if (!['owner_admin', 'finance_admin', 'project_manager'].includes(principal.role))
      return deps.accessDenied('Client work calendar is restricted to management roles');
    if (!isIsoCalendarDate(from) || !isIsoCalendarDate(to) || from > to)
      return deps.validation('Calendar dates must be valid ordered ISO dates');
    const spanDays =
      (new Date(`${to}T00:00:00.000Z`).getTime() - new Date(`${from}T00:00:00.000Z`).getTime()) /
      86_400_000;
    if (spanDays > 61) return deps.validation('Calendar range cannot exceed 62 days');

    const clauses = [
      't.work_date BETWEEN ? AND ?',
      "t.approval_state NOT IN ('rejected','void')",
      `NOT EXISTS (
        SELECT 1
          FROM record_correction_link rcl
          JOIN time_entry correction ON correction.id=rcl.correction_id
         WHERE rcl.record_type='time_entry'
           AND ((rcl.original_id=t.id AND correction.approval_state IN ('approved','locked'))
             OR (rcl.correction_id=t.id AND correction.approval_state NOT IN ('approved','locked')
               AND NOT EXISTS (SELECT 1 FROM time_entry superseded WHERE superseded.id=rcl.original_id AND superseded.approval_state IN ('rejected','void'))))
      )`,
    ];
    const values: Array<string> = [from, to];
    if (principal.role === 'project_manager') {
      const projectIds = [...principal.projectIds];
      if (projectIds.length === 0) return [];
      clauses.push(`t.project_id IN (${projectIds.map(() => '?').join(',')})`);
      values.push(...projectIds);
      clauses.push("p.status IN ('active','planned','paused')");
      clauses.push(
        `EXISTS (
          SELECT 1 FROM project_member pm_scope
           WHERE pm_scope.project_id=t.project_id
             AND pm_scope.user_id=?
             AND pm_scope.status='active'
             AND pm_scope.starts_on<=t.work_date
             AND (pm_scope.ends_on IS NULL OR pm_scope.ends_on>=t.work_date)
        )`,
      );
      values.push(principal.userId);
    }
    return deps.sqlite
      .prepare(
        `SELECT t.work_date,t.project_id,p.client_id,p.project_number,p.name project_name,
                p.site_name,u.id worker_id,u.name worker_name,t.minutes,t.approval_state
           FROM time_entry t
           JOIN project p ON p.id=t.project_id
           JOIN client c ON c.id=p.client_id
           JOIN user u ON u.id=t.worker_id
          WHERE ${clauses.join(' AND ')}
          ORDER BY t.work_date,p.project_number,u.name,t.id`,
      )
      .all(...values) as Array<{
      work_date: string;
      project_id: string;
      client_id: string;
      project_number: string;
      project_name: string;
      site_name: string | null;
      worker_id: string;
      worker_name: string;
      minutes: number;
      approval_state: string;
    }>;
  }

  listClients(principal: Principal) {
    const { deps } = this;
    deps.assertReadable(principal);
    if (!canManageClients(principal) && principal.role !== 'auditor_read_only')
      return deps.accessDenied('Client administration required');
    return deps.sqlite
      .prepare(
        `SELECT id,client_number,client_code,display_name,legal_name,status,currency,timezone,billing_email,
                billing_address,po_reference,tax_id,payment_terms_days,notes,version,
                (SELECT name FROM client_contact WHERE client_id=client.id AND is_billing_contact=1${activeClientContactSql(deps.sqlite)}
                 ORDER BY is_primary DESC,id LIMIT 1) AS billing_contact_name
         FROM client ORDER BY client_number`,
      )
      .all();
  }

  updateClient(
    principal: Principal,
    clientId: string,
    input: Partial<ClientInput>,
    expectedVersion: number,
  ) {
    const { deps } = this;
    deps.assertActive(principal);
    if (!canManageClients(principal)) return deps.accessDenied('Client administration required');
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1)
      return deps.validation('Client version is required');
    return deps.transaction(() => {
      const existing = deps.sqlite.prepare('SELECT * FROM client WHERE id=?').get(clientId) as
        | ClientRow
        | undefined;
      if (!existing) return deps.validation('Client not found');
      if (existing.version !== expectedVersion)
        return deps.conflict('Client changed before update');

      const legalName =
        input.legalName !== undefined
          ? deps.assertText(input.legalName, 'Legal name', 300)
          : existing.legal_name;
      const displayName =
        input.displayName !== undefined
          ? deps.assertText(input.displayName, 'Display name', 160)
          : existing.display_name;
      const clientCode =
        input.clientCode === undefined
          ? existing.client_code
          : input.clientCode.trim()
            ? deps.assertText(input.clientCode.trim(), 'Client code', 40)
            : null;
      const currency = input.currency !== undefined ? input.currency : existing.currency;
      const timezone =
        input.timezone !== undefined
          ? deps.assertText(input.timezone, 'Timezone', 100)
          : existing.timezone;
      if (input.timezone !== undefined && !isValidIanaTimeZone(timezone))
        return deps.validation('Timezone must be a valid IANA time zone');
      const billingEmail =
        input.billingEmail !== undefined
          ? typeof input.billingEmail === 'string'
            ? input.billingEmail.trim().toLowerCase() || null
            : null
          : existing.billing_email;
      if (billingEmail && !isValidEmail(billingEmail))
        return deps.validation('Billing email is invalid');
      const billingAddress =
        input.billingAddress !== undefined
          ? deps.assertText(input.billingAddress, 'Billing address', 2000)
          : existing.billing_address;
      if (!billingAddress || !billingAddress.trim())
        return deps.validation('Billing address is required');
      const poReference =
        input.poReference !== undefined ? input.poReference?.trim() || null : existing.po_reference;
      if (poReference && poReference.length > 200)
        return deps.validation('PO / reference is too long');
      const notes = input.notes !== undefined ? input.notes?.trim() || null : existing.notes;
      if (notes && notes.length > 5000) return deps.validation('Client notes are too long');
      const taxId =
        input.taxId !== undefined
          ? input.taxId?.replace(/\s+/gu, ' ').trim() || null
          : (existing.tax_id ?? null);
      if (taxId && taxId.length > 64) return deps.validation('Tax ID is too long');
      // An archived contact is never the billing contact the setup edits (R2).
      const existingContact = deps.sqlite
        .prepare(
          `SELECT id,name FROM client_contact WHERE client_id=? AND is_billing_contact=1${activeClientContactSql(deps.sqlite)} ORDER BY is_primary DESC,id LIMIT 1`,
        )
        .get(clientId) as { id: string; name: string } | undefined;
      const normalizedBillingContactName =
        input.billingContactName !== undefined
          ? input.billingContactName.trim() || null
          : existingContact?.name?.trim() || null;
      if (!billingEmail && !normalizedBillingContactName)
        return deps.validation('A billing contact name or billing email is required');
      if (normalizedBillingContactName && normalizedBillingContactName.length > 160)
        return deps.validation('Billing contact name is too long');
      if (input.billingContactName !== undefined) {
        if (normalizedBillingContactName) {
          if (existingContact) {
            deps.sqlite
              .prepare(
                'UPDATE client_contact SET name=?,email=?,is_billing_contact=1,is_primary=1,updated_at=? WHERE id=?',
              )
              .run(normalizedBillingContactName, billingEmail, deps.now(), existingContact.id);
          } else {
            deps.sqlite
              .prepare(
                'INSERT INTO client_contact(id,client_id,name,email,phone,role,is_billing_contact,is_primary,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
              )
              .run(
                newId(),
                clientId,
                normalizedBillingContactName,
                billingEmail,
                null,
                'billing',
                1,
                1,
                deps.now(),
                deps.now(),
              );
          }
        } else if (existingContact) {
          // Preserve the contact record for history while removing its bill-to role.
          deps.sqlite
            .prepare('UPDATE client_contact SET is_billing_contact=0,updated_at=? WHERE id=?')
            .run(deps.now(), existingContact.id);
        }
      }
      if (
        input.billingContactName === undefined &&
        input.billingEmail !== undefined &&
        existingContact
      ) {
        deps.sqlite
          .prepare('UPDATE client_contact SET email=?,updated_at=? WHERE id=?')
          .run(billingEmail, deps.now(), existingContact.id);
      }
      const paymentTermsDays =
        input.paymentTermsDays !== undefined ? input.paymentTermsDays : existing.payment_terms_days;
      if (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 365)
        return deps.validation('Payment terms must be an integer between 0 and 365 days');

      let updated;
      try {
        updated = deps.sqlite
          .prepare(
            'UPDATE client SET client_code=?, legal_name=?, display_name=?, currency=?, timezone=?, billing_email=?, billing_address=?, po_reference=?, tax_id=?, payment_terms_days=?, notes=?, updated_at=?,version=version+1 WHERE id=? AND version=?',
          )
          .run(
            clientCode,
            legalName,
            displayName,
            currency,
            timezone,
            billingEmail,
            billingAddress,
            poReference,
            taxId,
            paymentTermsDays,
            notes,
            deps.now(),
            clientId,
            expectedVersion,
          );
      } catch (error) {
        if (isDuplicateClientCode(error)) return deps.conflict('Client code already in use');
        throw error;
      }
      if (updated.changes !== 1) return deps.conflict('Client changed before update');

      deps.audit(principal, 'client.update', 'client', clientId, {
        version: expectedVersion,
        ...(taxId !== (existing.tax_id ?? null) ? { taxIdChanged: true } : {}),
      });
    });
  }

  updateClientContact(principal: Principal, contactId: string, input: Partial<ClientContactInput>) {
    const { deps } = this;
    deps.assertActive(principal);
    if (!canManageClients(principal)) return deps.accessDenied('Client administration required');
    return deps.transaction(() => {
      const existing = deps.sqlite
        .prepare('SELECT * FROM client_contact WHERE id=?')
        .get(contactId) as ClientContactRow | undefined;
      if (!existing) return deps.validation('Contact not found');

      const name =
        input.name !== undefined ? deps.assertText(input.name, 'Contact name', 160) : existing.name;
      const email =
        input.email !== undefined ? input.email?.trim().toLowerCase() || null : existing.email;
      const phone = input.phone !== undefined ? input.phone?.trim() || null : existing.phone;
      const role =
        input.role !== undefined
          ? input.role?.trim()
            ? deps.assertText(input.role, 'Contact role', 120)
            : null
          : existing.role;
      const company =
        input.company !== undefined
          ? input.company?.trim()
            ? deps.assertText(input.company, 'Contact company', 200)
            : null
          : existing.company;
      const location =
        input.location !== undefined
          ? input.location?.trim()
            ? deps.assertText(input.location, 'Contact location', 500)
            : null
          : existing.location;
      const notes =
        input.notes !== undefined
          ? input.notes?.trim()
            ? deps.assertText(input.notes, 'Contact notes', 5000)
            : null
          : existing.notes;
      const contactType = input.contactType ?? existing.contact_type;
      if (contactType !== 'general' && contactType !== 'onsite')
        return deps.validation('Contact type is invalid');
      const isBillingContact =
        input.isBillingContact !== undefined
          ? input.isBillingContact
            ? 1
            : 0
          : existing.is_billing_contact;
      const isPrimary =
        input.isPrimary !== undefined ? (input.isPrimary ? 1 : 0) : existing.is_primary;
      const currentOfficeId = existing.office_id ?? null;
      const officeId =
        input.officeId !== undefined
          ? assertOfficeForClient(
              deps.sqlite,
              input.officeId?.trim() || null,
              existing.client_id,
              currentOfficeId,
              deps.validation,
            )
          : currentOfficeId;

      const client = deps.sqlite
        .prepare('SELECT billing_email FROM client WHERE id=?')
        .get(existing.client_id) as { billing_email: string | null } | undefined;
      if (!client) return deps.validation('Client not found');
      if (isBillingContact === 0 && !client.billing_email) {
        const alternate = deps.sqlite
          .prepare(
            'SELECT 1 FROM client_contact WHERE client_id=? AND is_billing_contact=1 AND id<>? LIMIT 1',
          )
          .get(existing.client_id, contactId);
        if (!alternate) return deps.validation('A billing email or billing contact is required');
      }

      if (input.isPrimary) {
        deps.sqlite
          .prepare('UPDATE client_contact SET is_primary=0 WHERE client_id=?')
          .run(existing.client_id);
      }

      deps.sqlite
        .prepare(
          `UPDATE client_contact SET name=?, email=?, phone=?, role=?, company=?, location=?, notes=?, contact_type=?, is_billing_contact=?, is_primary=?, updated_at=?${officeId !== currentOfficeId ? ', office_id=?' : ''} WHERE id=?`,
        )
        .run(
          name,
          email,
          phone,
          role,
          company,
          location,
          notes,
          contactType,
          isBillingContact,
          isPrimary,
          deps.now(),
          ...(officeId !== currentOfficeId ? [officeId] : []),
          contactId,
        );

      deps.audit(
        principal,
        'client_contact.update',
        'client_contact',
        contactId,
        officeId !== currentOfficeId ? { officeId: { before: currentOfficeId, after: officeId } } : {},
      );
    });
  }

  deleteClientContact(principal: Principal, contactId: string) {
    const { deps } = this;
    deps.assertActive(principal);
    if (!canManageClients(principal)) return deps.accessDenied('Client administration required');
    return deps.transaction(() => {
      const existing = deps.sqlite
        .prepare('SELECT * FROM client_contact WHERE id=?')
        .get(contactId) as ClientContactRow | undefined;
      if (!existing) return deps.validation('Contact not found');

      const projectReference = deps.sqlite
        .prepare('SELECT 1 FROM project WHERE onsite_contact_id=? LIMIT 1')
        .get(contactId);
      if (projectReference)
        throw deps.conflict('Client contact is linked to a project and cannot be deleted');
      if (
        clientOfficesAvailable(deps.sqlite) &&
        deps.sqlite.prepare('SELECT 1 FROM client_office WHERE default_contact_id=? LIMIT 1').get(contactId)
      )
        throw deps.conflict(
          'Client contact is the main contact of an office. Choose another main contact first.',
        );

      // Contacts referenced by billing configuration are part of an
      // auditable historical chain.  There is no archive/deactivate column
      // in the reviewed schema, so keep the contact and return a controlled
      // 409 instead of relying on SQLite's FK exception.  Unreferenced
      // contacts remain hard-deletable to support the requested CRUD flow.
      const reference = deps.sqlite
        .prepare('SELECT COUNT(*) AS count FROM billing_rule WHERE billing_contact_id=?')
        .get(contactId) as { count: number } | undefined;
      if ((reference?.count ?? 0) > 0)
        throw deps.conflict(
          'Client contact is referenced by billing history and cannot be deleted',
        );

      if (existing.is_billing_contact === 1) {
        const client = deps.sqlite
          .prepare('SELECT billing_email FROM client WHERE id=?')
          .get(existing.client_id) as { billing_email: string | null } | undefined;
        if (!client) return deps.validation('Client not found');
        if (!client.billing_email) {
          const alternate = deps.sqlite
            .prepare(
              'SELECT 1 FROM client_contact WHERE client_id=? AND is_billing_contact=1 AND id<>? LIMIT 1',
            )
            .get(existing.client_id, contactId);
          if (!alternate) return deps.validation('A billing email or billing contact is required');
        }
      }

      try {
        const deleted = deps.sqlite.prepare('DELETE FROM client_contact WHERE id=?').run(contactId);
        if (deleted.changes !== 1) throw deps.conflict('Contact changed before deletion');
      } catch (error) {
        if (error instanceof Error && /SQLITE_CONSTRAINT|FOREIGN KEY/i.test(error.message))
          throw deps.conflict(
            'Client contact is referenced by billing history and cannot be deleted',
          );
        throw error;
      }
      deps.audit(principal, 'client_contact.delete', 'client_contact', contactId, {
        clientId: existing.client_id,
      });
    });
  }

  deleteClient(principal: Principal, clientId: string) {
    const { deps } = this;
    deps.assertActive(principal);
    if (!canManageClients(principal)) return deps.accessDenied('Client administration required');
    return deps.transaction(() => {
      const existing = deps.sqlite
        .prepare('SELECT id, client_number, display_name FROM client WHERE id=?')
        .get(clientId) as { id: string; client_number: string; display_name: string } | undefined;
      if (!existing) return deps.validation('Client not found');

      // Check if client has any projects
      const projectCount = deps.sqlite
        .prepare('SELECT COUNT(*) AS count FROM project WHERE client_id=?')
        .get(clientId) as { count: number } | undefined;
      if ((projectCount?.count ?? 0) > 0) {
        throw deps.conflict(
          'Client has associated projects and cannot be deleted. Please delete or archive its projects first.',
        );
      }

      // Check if client has any invoices
      const invoiceCount = deps.sqlite
        .prepare(
          'SELECT COUNT(*) AS count FROM invoice WHERE project_id IN (SELECT id FROM project WHERE client_id=?)',
        )
        .get(clientId) as { count: number } | undefined;
      if ((invoiceCount?.count ?? 0) > 0) {
        throw deps.conflict(
          'Client is referenced by invoice history and cannot be deleted. Please archive the client instead.',
        );
      }

      // Offices are archived, never deleted (migration 0104): a client with offices is archived.
      if (
        clientOfficesAvailable(deps.sqlite) &&
        deps.sqlite.prepare('SELECT 1 FROM client_office WHERE client_id=? LIMIT 1').get(clientId)
      )
        throw deps.conflict(
          'Client has offices and cannot be deleted. Please archive the client instead.',
        );

      // Safe to delete child contacts and client
      deps.sqlite.prepare('DELETE FROM client_contact WHERE client_id=?').run(clientId);
      const deleted = deps.sqlite.prepare('DELETE FROM client WHERE id=?').run(clientId);
      if (deleted.changes !== 1) throw deps.conflict('Client changed before deletion');

      deps.audit(principal, 'lifecycle.transition', 'client', clientId, {
        fromState: 'active',
        toState: 'deleted',
        reason: 'Hard delete empty client',
        clientNumber: existing.client_number,
        displayName: existing.display_name,
      });
      return { id: clientId, clientNumber: existing.client_number };
    });
  }
}
