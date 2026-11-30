import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { newId, type Principal } from '@ja/domain';
import { recordAuditEvent } from '../../core/audit.ts';
import { assertActiveAccount, assertLiveSession } from '../../core/authorization.ts';
import { runImmediateTransaction } from '../../core/transaction.ts';
import { assertOperationalProject } from '../../core/project-access.ts';
import { AccessDeniedError, ConflictError, ValidationError } from '../../repository.ts';
import {
  TimeEntryRepository,
  type TimeEntryCorrectionInput,
  type TimeEntryInput,
  type TimeEntryUpdateInput,
} from '../time/time-entry-repository.ts';
import {
  readLiveSupplierCoordinatorGrant,
  readSupplierProfile,
  type SupplierProfile,
} from './supplier-access.ts';
import {
  readSupplierProjectRoster,
  type SupplierProjectRosterRow,
} from './supplier-project-roster.ts';

type ProjectScope = Readonly<{ id: string; name: string }>;
type SupplierScope = Readonly<{
  supplierId: string;
  grantId: string;
  startsOn: string;
  endsOn: string | null;
}>;
export type SupplierDto = Readonly<{
  id: string;
  name: string;
  status: string;
  contactEmail?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
}>;
export type SupplierProjectDto = Readonly<{ id: string; name: string }>;
export type SupplierTechnicianDto = Readonly<{
  id: string;
  name: string;
  email: string;
  supplierId: string;
  phone?: string | null;
  company?: string | null;
  contactName?: string | null;
  notes?: string | null;
}>;
export type SupplierGrantDto = Readonly<{
  id: string;
  supplierId: string;
  supplierName: string;
  projectId: string;
  projectName: string;
  coordinatorId: string;
  coordinatorName: string;
  startsOn: string;
  endsOn: string | null;
  status: string;
}>;
export type SupplierOperationalTimeRow = Readonly<{
  id: string;
  workerId: string;
  workerName: string;
  projectId: string;
  projectName: string;
  workDate: string;
  category: string;
  minutes: number;
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number | null;
  summary: string;
  state: string;
  version: number;
  recordedBy: string;
  recordedByName: string;
  isCorrection: number;
  isSuperseded: number;
  /** The reviewer's reason when the entry was sent back or rejected (T07). */
  reviewNote: string | null;
}>;

export type LocalPortalProvisionInput = Readonly<{
  existingUserId?: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'worker' | 'project_manager' | 'finance_admin' | 'auditor_read_only';
  supplierProfile?: SupplierProfile;
  supplierId?: string;
  phone?: string;
  company?: string;
  contactName?: string;
  notes?: string;
}>;

const DATE = /^\d{4}-\d{2}-\d{2}$/u;
/** Categories a supplier coordinator may record for his technicians. They are
 * the canonical time categories of the rest of the app (T21): the form's
 * "Work" is ordinary 'regular' time, never a separate 'work' key. */
export const SUPPLIER_TIME_CATEGORIES: readonly string[] = [
  'regular',
  'overtime',
  'travel',
  'standby',
];
/** Older coordinator forms posted 'work' for ordinary time. */
export function canonicalSupplierTimeCategory(category: string): string {
  const trimmed = String(category ?? '').trim();
  return trimmed === 'work' ? 'regular' : trimmed;
}
/** One canonical category or a field-specific validation error (T21). */
function requiredSupplierTimeCategory(category: string): string {
  const canonical = canonicalSupplierTimeCategory(category);
  if (!canonical) throw new ValidationError('Category is required');
  if (!SUPPLIER_TIME_CATEGORIES.includes(canonical))
    throw new ValidationError('Choose a valid time category');
  return canonical;
}
/** A grant's coordinator membership only scopes the supplier workspace (D3):
 * it is not a billable J&A worker assignment and cannot carry own hours. */
export const SUPPLIER_COORDINATOR_ASSIGNMENT_ROLE = 'supplier_coordinator';
const EMAIL = /^\S+@\S+\.\S+$/u;
const now = (): string => new Date().toISOString();
const today = (): string => now().slice(0, 10);

function assertDate(value: string, field: string): void {
  if (!DATE.test(value)) throw new ValidationError(`${field} must be an ISO date`);
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value)
    throw new ValidationError(`${field} must be an ISO date`);
}

function optionalEnd(value: string | undefined, field = 'End date'): string | null {
  const normalized = value?.trim() || null;
  if (normalized) assertDate(normalized, field);
  return normalized;
}

function requiredText(value: string, field: string, max = 5000): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > max) throw new ValidationError(`${field} is required`);
  return normalized;
}

/**
 * End date of an assignment ended by a grant revocation: today, an earlier
 * planned end, or the last recorded day when work was recorded after today.
 * An assignment that has not started yet is cancelled (end before start),
 * the same convention as an immediate assignment removal.
 */
export function revokedMembershipEnd(
  membership: { starts_on: string; ends_on: string | null },
  current: string,
  lastRecorded: string | null,
): string {
  let end = membership.ends_on && membership.ends_on < current ? membership.ends_on : current;
  if (lastRecorded && lastRecorded > end) end = lastRecorded;
  if (membership.starts_on > current && !lastRecorded) return current;
  return end;
}

/** Operational-only supplier personnel and delegated canonical time workflow. */
export class SupplierWorkforceRepository {
  private readonly sqlite: DatabaseSync;
  private readonly time: TimeEntryRepository;

  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
    this.time = new TimeEntryRepository({
      sqlite,
      transaction: <T>(work: () => T): T => this.transaction(work),
      assertActive: (principal) => this.assertActive(principal),
      assertReadable: (principal) => this.assertActive(principal),
      assertCanReview: () => {
        throw new AccessDeniedError('Supplier coordinators cannot approve time');
      },
      assertDelegatedTimeAccess: (principal, workerId, projectId, workDate) =>
        this.assertCoordinatorScope(principal, workerId, projectId, workDate),
      recordDelegatedTimeEntry: (principal, timeEntryId, workerId, projectId, workDate) => {
        const scope = this.assertCoordinatorScope(principal, workerId, projectId, workDate);
        this.sqlite
          .prepare(
            `INSERT INTO supplier_time_entry_recorder(time_entry_id,supplier_id,recorded_by_user_id,recorded_at)
             VALUES(?,?,?,?)`,
          )
          .run(timeEntryId, scope.supplierId, principal.userId, now());
      },
      assertCanEditCorrectionDraft: (principal, timeEntryId) => {
        const coordinator = this.assertCoordinator(principal);
        const recordedCorrection = this.sqlite
          .prepare(
            `SELECT 1 FROM record_correction_link link
             JOIN supplier_time_entry_recorder recorder ON recorder.time_entry_id=link.correction_id
             WHERE link.record_type='time_entry' AND link.correction_id=? AND link.actor_user_id=?
               AND recorder.recorded_by_user_id=? AND recorder.supplier_id=?`,
          )
          .get(timeEntryId, principal.userId, principal.userId, coordinator.supplierId);
        if (!recordedCorrection)
          throw new AccessDeniedError('Supplier correction draft ownership required');
      },
      audit: (principal, action, entityType, entityId, details) =>
        recordAuditEvent(this.sqlite, principal, action, entityType, entityId, details),
      assertDate,
      assertText: requiredText,
      shiftIsoDate: (value, days) => {
        assertDate(value, 'Date');
        const date = new Date(`${value}T00:00:00.000Z`);
        date.setUTCDate(date.getUTCDate() + days);
        return date.toISOString().slice(0, 10);
      },
      now,
      errors: {
        accessDenied: (message) => {
          throw new AccessDeniedError(message);
        },
        conflict: (message) => {
          throw new ConflictError(message);
        },
        validation: (message) => {
          throw new ValidationError(message);
        },
      },
    });
  }

  private transaction<T>(work: () => T): T {
    return runImmediateTransaction(this.sqlite, 'supplier-workforce', work);
  }

  private assertActive(principal: Principal): void {
    assertActiveAccount(this.sqlite, principal, AccessDeniedError);
    const current = this.sqlite
      .prepare('SELECT role FROM user WHERE id=?')
      .get(principal.userId) as { role: string } | undefined;
    if (!current || current.role !== principal.role)
      throw new AccessDeniedError('Account role changed');
  }

  private assertOwner(principal: Principal): void {
    this.assertActive(principal);
    if (principal.role !== 'owner_admin')
      throw new AccessDeniedError('Owner administration required');
  }

  private assertCoordinator(principal: Principal): { supplierId: string } {
    this.assertActive(principal);
    // A captured Principal is never adequate for this delegation.  Recheck a
    // real unexpired session and the current profile for every operation.
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
    const user = this.sqlite
      .prepare('SELECT role,status FROM user WHERE id=?')
      .get(principal.userId) as { role: string; status: string } | undefined;
    const profile = readSupplierProfile(this.sqlite, principal.userId);
    if (
      !user ||
      user.role !== 'worker' ||
      user.status !== 'active' ||
      profile?.profile !== 'supplier_coordinator'
    )
      throw new AccessDeniedError('Active supplier coordinator access required');
    return { supplierId: profile.supplierId };
  }

  private assertExternalTechnician(principal: Principal): { supplierId: string } {
    this.assertActive(principal);
    const profile = readSupplierProfile(this.sqlite, principal.userId);
    const activeSupplier = profile
      ? this.sqlite
          .prepare("SELECT 1 FROM supplier WHERE id=? AND status='active'")
          .get(profile.supplierId)
      : undefined;
    if (profile?.profile !== 'external_technician' || !activeSupplier)
      throw new AccessDeniedError('Active external technician access required');
    return { supplierId: profile.supplierId };
  }

  private assertSupplier(supplierId: string): void {
    const supplier = this.sqlite
      .prepare("SELECT 1 FROM supplier WHERE id=? AND status='active'")
      .get(supplierId);
    if (!supplier) throw new ValidationError('Active supplier required');
  }

  private assertCoordinatorGrant(
    principal: Principal,
    projectId: string,
    operationDate: string,
  ): SupplierScope {
    const coordinator = this.assertCoordinator(principal);
    assertDate(operationDate, 'Work date');
    const grant = readLiveSupplierCoordinatorGrant(
      this.sqlite,
      principal,
      projectId,
      operationDate,
      today(),
    );
    if (!grant) throw new AccessDeniedError('Current supplier project grant required');
    if (grant.supplierId !== coordinator.supplierId)
      throw new AccessDeniedError('Current supplier project grant required');
    return grant;
  }

  private assertCoordinatorScope(
    principal: Principal,
    workerId: string,
    projectId: string,
    workDate: string,
  ): SupplierScope {
    const scope = this.assertCoordinatorGrant(principal, projectId, workDate);
    const worker = this.sqlite
      .prepare(
        `SELECT 1
           FROM user u
           JOIN supplier_user_profile sup ON sup.user_id=u.id
           JOIN project_member pm ON pm.user_id=u.id AND pm.project_id=?
          WHERE u.id=? AND u.role='worker' AND u.status='active'
            AND sup.profile='external_technician' AND sup.supplier_id=?
            AND pm.status='active' AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)`,
      )
      .get(projectId, workerId, scope.supplierId, workDate, workDate);
    if (!worker) throw new AccessDeniedError('Supplier technician project scope required');
    return scope;
  }

  private assignmentEndWithinCoordinatorGrant(
    principal: Principal,
    scope: SupplierScope,
    requestedEnd: string | null,
  ): string | null {
    if (principal.role === 'owner_admin' || scope.endsOn === null) return requestedEnd;
    if (requestedEnd && requestedEnd > scope.endsOn)
      throw new AccessDeniedError(
        `Assignment cannot extend beyond the coordinator authorization ending ${scope.endsOn}`,
      );
    // A finite delegated authority cannot silently create permanent access.
    return requestedEnd ?? scope.endsOn;
  }

  private assertOwnerOrCoordinatorSupplier(
    principal: Principal,
    supplierId: string,
  ): 'owner' | 'coordinator' {
    this.assertActive(principal);
    if (principal.role === 'owner_admin') return 'owner';
    const coordinator = this.assertCoordinator(principal);
    if (coordinator.supplierId !== supplierId)
      throw new AccessDeniedError('Supplier scope required');
    return 'coordinator';
  }

  listSuppliers(principal: Principal): SupplierDto[] {
    this.assertActive(principal);
    if (principal.role === 'owner_admin')
      return this.sqlite
        .prepare(
          'SELECT id,name,status,contact_email contactEmail,phone,address,notes FROM supplier ORDER BY name,id',
        )
        .all() as SupplierDto[];
    const coordinator = this.assertCoordinator(principal);
    return this.sqlite
      .prepare(
        "SELECT id,name,status,contact_email contactEmail,phone,address,notes FROM supplier WHERE id=? AND status='active'",
      )
      .all(coordinator.supplierId) as SupplierDto[];
  }

  createSupplier(
    principal: Principal,
    input: {
      name: string;
      contactEmail?: string;
      phone?: string;
      address?: string;
      notes?: string;
    },
  ) {
    this.assertOwner(principal);
    const name = requiredText(input.name, 'Supplier name', 200);
    const contactEmail = input.contactEmail?.trim().toLowerCase() || null;
    const phone = input.phone?.trim() || null;
    const address = input.address?.trim() || null;
    const notes = input.notes?.trim() || null;
    if (contactEmail && (!EMAIL.test(contactEmail) || contactEmail.length > 254))
      throw new ValidationError('Supplier email is invalid');
    if (phone && phone.length > 80) throw new ValidationError('Phone is too long');
    if (address && address.length > 500) throw new ValidationError('Address is too long');
    if (notes && notes.length > 5000) throw new ValidationError('Notes are too long');
    return this.transaction(() => {
      const id = newId();
      const timestamp = now();
      try {
        this.sqlite
          .prepare(
            "INSERT INTO supplier(id,name,status,contact_email,phone,address,notes,created_at,updated_at) VALUES(?,?,'active',?,?,?,?,?,?)",
          )
          .run(id, name, contactEmail, phone, address, notes, timestamp, timestamp);
      } catch {
        throw new ConflictError('Supplier name already exists');
      }
      recordAuditEvent(this.sqlite, principal, 'supplier.create', 'supplier', id, { name });
      return { id };
    });
  }

  /** Owner directory includes inactive personnel; operational pickers stay active-only. */
  technicianDirectory(principal: Principal) {
    this.assertOwner(principal);
    return this.sqlite
      .prepare(
        `SELECT u.id,u.name,
      CASE WHEN u.email LIKE 'supplier-tech-%@personnel.invalid' THEN '' ELSE u.email END email,
      u.status,sup.supplier_id supplierId,s.name supplierName,
      directory.phone,directory.company,directory.contact_name contactName,directory.notes,
      EXISTS(SELECT 1 FROM account a WHERE a.user_id=u.id) OR
      EXISTS(SELECT 1 FROM passkey pk WHERE pk.user_id=u.id) hasLogin
      FROM user u JOIN supplier_user_profile sup ON sup.user_id=u.id
      JOIN supplier s ON s.id=sup.supplier_id
      LEFT JOIN supplier_contact_directory directory ON directory.user_id=u.id
      WHERE sup.profile='external_technician' AND u.role='worker' ORDER BY u.name,u.id`,
      )
      .all() as {
      id: string;
      name: string;
      email: string;
      status: string;
      supplierId: string;
      supplierName: string;
      hasLogin: number;
      phone: string | null;
      company: string | null;
      contactName: string | null;
      notes: string | null;
    }[];
  }

  /**
   * Owner-controlled local credential provisioning. The hash is supplied by
   * the portal's Better Auth password implementation; plaintext never enters
   * this repository or any audit payload.
   */
  provisionLocalPortalAccount(principal: Principal, input: LocalPortalProvisionInput) {
    this.assertOwner(principal);
    const name = requiredText(input.name, 'Name', 160);
    const email = input.email.trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) throw new ValidationError('Email is invalid');
    if (!input.passwordHash || input.passwordHash.length < 20)
      throw new ValidationError('Credential hash is invalid');
    if (!['worker', 'project_manager', 'finance_admin', 'auditor_read_only'].includes(input.role))
      throw new ValidationError('Invalid provisioned role');
    const profile = input.supplierProfile;
    if (profile && !['external_technician', 'supplier_coordinator'].includes(profile))
      throw new ValidationError('Invalid supplier profile');
    if (profile && input.role !== 'worker')
      throw new ValidationError('Supplier profiles require the worker role');
    const phone = input.phone?.trim() || null;
    const company = input.company?.trim() || null;
    const contactName = input.contactName?.trim() || null;
    const notes = input.notes?.trim() || null;
    if (phone && phone.length > 80) throw new ValidationError('Phone is too long');
    if (company && company.length > 200) throw new ValidationError('Company is too long');
    if (contactName && contactName.length > 160)
      throw new ValidationError('Contact name is too long');
    if (notes && notes.length > 5000) throw new ValidationError('Notes are too long');

    return this.transaction(() => {
      this.assertOwner(principal);
      assertLiveSession(this.sqlite, principal, AccessDeniedError);
      if (
        this.sqlite
          .prepare("SELECT 1 FROM user WHERE lower(email)=? AND id<>COALESCE(?,'')")
          .get(email, input.existingUserId ?? null)
      )
        throw new ConflictError('An account already exists for this email');
      const timestamp = now();
      const userId = input.existingUserId?.trim() || newId();
      if (input.existingUserId) {
        const existing = this.sqlite
          .prepare(
            `SELECT id,role,status,
                    EXISTS(SELECT 1 FROM account a WHERE a.user_id=user.id) OR
                    EXISTS(SELECT 1 FROM passkey pk WHERE pk.user_id=user.id) has_login
               FROM user WHERE id=?`,
          )
          .get(userId) as
          | { id: string; role: string; status: string; has_login: number }
          | undefined;
        if (!existing || existing.status !== 'active')
          throw new ValidationError('Existing person is not active');
        if (existing.has_login === 1)
          throw new ConflictError('This person already has portal access');
        if (existing.role !== input.role)
          throw new ValidationError('Existing person role does not match the selected access role');
        const existingProfile = this.sqlite
          .prepare('SELECT supplier_id,profile FROM supplier_user_profile WHERE user_id=?')
          .get(userId) as { supplier_id: string; profile: SupplierProfile } | undefined;
        if (
          Boolean(existingProfile) !== Boolean(profile) ||
          (existingProfile &&
            (existingProfile.profile !== profile ||
              existingProfile.supplier_id !== input.supplierId))
        )
          throw new ValidationError('Existing person supplier profile does not match');
        this.sqlite
          .prepare(
            'UPDATE user SET name=?,email=?,email_verified=1,updated_at=?,version=version+1 WHERE id=?',
          )
          .run(name, email, timestamp, userId);
      } else {
        this.sqlite
          .prepare(
            `INSERT INTO user(
               id,name,email,email_verified,role,status,mfa_enrolled,mfa_required,created_at,updated_at,version
             ) VALUES(?,?,?,1,?,'active',0,0,?,?,1)`,
          )
          .run(userId, name, email, input.role, timestamp, timestamp);
      }
      this.sqlite
        .prepare(
          `INSERT INTO account(id,issuer,account_id,provider_id,user_id,password,created_at,updated_at)
           VALUES(?,'local:credential',?,'credential',?,?,?,?)`,
        )
        .run(newId(), userId, userId, input.passwordHash, timestamp, timestamp);

      if (profile && !input.existingUserId) {
        const supplierId = requiredText(input.supplierId ?? '', 'Supplier');
        this.assertSupplier(supplierId);
        this.sqlite
          .prepare(
            `INSERT INTO supplier_user_profile(user_id,supplier_id,profile,created_at,updated_at)
             VALUES(?,?,?,?,?)`,
          )
          .run(userId, supplierId, profile, timestamp, timestamp);
        this.sqlite
          .prepare(
            `INSERT INTO supplier_user_profile_period(
               id,user_id,supplier_id,profile,starts_at,ends_at,created_at
             ) VALUES(?,?,?,?,?,NULL,?)`,
          )
          .run(newId(), userId, supplierId, profile, timestamp, timestamp);
      }
      if (phone || company || contactName || notes)
        this.sqlite
          .prepare(
            `INSERT INTO supplier_contact_directory(
               user_id,phone,company,contact_name,notes,updated_at,updated_by
             ) VALUES(?,?,?,?,?,?,?)
             ON CONFLICT(user_id) DO UPDATE SET
               phone=excluded.phone,company=excluded.company,
               contact_name=excluded.contact_name,notes=excluded.notes,
               updated_at=excluded.updated_at,updated_by=excluded.updated_by`,
          )
          .run(userId, phone, company, contactName, notes, timestamp, principal.userId);
      recordAuditEvent(this.sqlite, principal, 'supplier.technician.add', 'user', userId, {
        role: input.role,
        supplierProfile: profile ?? null,
        supplierId: profile ? (input.supplierId ?? null) : null,
        credential: 'local_password_hash_created',
        existingPerson: Boolean(input.existingUserId),
      });
      return { userId, role: input.role, supplierProfile: profile ?? null };
    });
  }

  private saveContactDirectory(
    principal: Principal,
    userId: string,
    input: {
      phone?: string;
      company?: string;
      contactName?: string;
      notes?: string;
    },
  ): void {
    const phone = input.phone?.trim() || null;
    const company = input.company?.trim() || null;
    const contactName = input.contactName?.trim() || null;
    const notes = input.notes?.trim() || null;
    if (phone && phone.length > 80) throw new ValidationError('Phone is too long');
    if (company && company.length > 200) throw new ValidationError('Company is too long');
    if (contactName && contactName.length > 160)
      throw new ValidationError('Contact name is too long');
    if (notes && notes.length > 5000) throw new ValidationError('Notes are too long');
    if (!phone && !company && !contactName && !notes) {
      this.sqlite.prepare('DELETE FROM supplier_contact_directory WHERE user_id=?').run(userId);
      return;
    }
    this.sqlite
      .prepare(
        `INSERT INTO supplier_contact_directory(
           user_id,phone,company,contact_name,notes,updated_at,updated_by
         ) VALUES(?,?,?,?,?,?,?)
         ON CONFLICT(user_id) DO UPDATE SET
           phone=excluded.phone,company=excluded.company,contact_name=excluded.contact_name,
           notes=excluded.notes,updated_at=excluded.updated_at,updated_by=excluded.updated_by`,
      )
      .run(userId, phone, company, contactName, notes, now(), principal.userId);
  }

  updateSupplier(
    principal: Principal,
    input: {
      id: string;
      name: string;
      contactEmail?: string;
      phone?: string;
      address?: string;
      notes?: string;
    },
  ) {
    return this.transaction(() => {
      this.assertOwner(principal);
      assertLiveSession(this.sqlite, principal, AccessDeniedError);
      const name = requiredText(input.name, 'Supplier name', 200);
      const contactEmail = input.contactEmail?.trim().toLowerCase() || null;
      const phone = input.phone?.trim() || null;
      const address = input.address?.trim() || null;
      const notes = input.notes?.trim() || null;
      if (contactEmail && (!EMAIL.test(contactEmail) || contactEmail.length > 254))
        throw new ValidationError('Supplier email is invalid');
      if (phone && phone.length > 80) throw new ValidationError('Phone is too long');
      if (address && address.length > 500) throw new ValidationError('Address is too long');
      if (notes && notes.length > 5000) throw new ValidationError('Notes are too long');
      const before = this.sqlite.prepare('SELECT name FROM supplier WHERE id=?').get(input.id);
      if (!before) throw new ValidationError('Supplier not found');
      if (this.sqlite.prepare('SELECT 1 FROM supplier WHERE name=? AND id<>?').get(name, input.id))
        throw new ConflictError('Supplier name already exists');
      this.sqlite
        .prepare(
          'UPDATE supplier SET name=?,contact_email=?,phone=?,address=?,notes=?,updated_at=? WHERE id=?',
        )
        .run(name, contactEmail, phone, address, notes, now(), input.id);
      recordAuditEvent(this.sqlite, principal, 'supplier.update', 'supplier', input.id, {
        before,
        after: { name, contactEmail, phone, address, notes },
      });
    });
  }

  setSupplierStatus(principal: Principal, input: { id: string; status: string }) {
    return this.transaction(() => {
      this.assertOwner(principal);
      assertLiveSession(this.sqlite, principal, AccessDeniedError);
      if (!['active', 'inactive'].includes(input.status))
        throw new ValidationError('Invalid supplier status');
      const before = this.sqlite.prepare('SELECT status FROM supplier WHERE id=?').get(input.id);
      if (!before) throw new ValidationError('Supplier not found');
      if (before.status === input.status) return;
      const timestamp = now();
      this.sqlite
        .prepare('UPDATE supplier SET status=?,updated_at=? WHERE id=?')
        .run(input.status, timestamp, input.id);
      if (input.status === 'inactive') {
        // Revoke grants individually so restoration never silently restores delegation.
        const grants = this.sqlite
          .prepare("SELECT id FROM supplier_project_grant WHERE supplier_id=? AND status='active'")
          .all(input.id);
        for (const grant of grants)
          this.revokeProject(principal, { id: String(grant.id), reason: 'Supplier deactivated' });
        this.sqlite
          .prepare(
            'DELETE FROM session WHERE user_id IN (SELECT user_id FROM supplier_user_profile WHERE supplier_id=?)',
          )
          .run(input.id);
      }
      recordAuditEvent(this.sqlite, principal, 'supplier.status', 'supplier', input.id, {
        before,
        after: { status: input.status },
      });
    });
  }

  updateTechnician(
    principal: Principal,
    input: {
      id: string;
      name: string;
      email?: string;
      phone?: string;
      company?: string;
      contactName?: string;
      notes?: string;
    },
  ) {
    return this.transaction(() => {
      this.assertOwner(principal);
      assertLiveSession(this.sqlite, principal, AccessDeniedError);
      const before = this.technicianDirectory(principal).find((row) => row.id === input.id);
      if (!before) throw new ValidationError('Supplier technician required');
      const name = requiredText(input.name, 'Technician name', 160);
      const email = input.email?.trim().toLowerCase() || '';
      if (email && (!EMAIL.test(email) || email.length > 254))
        throw new ValidationError('Technician email is invalid');
      // Login identities must use the existing account-management flow.
      if (before.hasLogin && email !== before.email)
        throw new ValidationError('Manage login email from the account profile');
      const storedEmail = email || `supplier-tech-${input.id}@personnel.invalid`;
      if (
        this.sqlite.prepare('SELECT 1 FROM user WHERE email=? AND id<>?').get(storedEmail, input.id)
      )
        throw new ConflictError('Technician email already belongs to an account');
      this.sqlite
        .prepare(
          'UPDATE user SET name=?,email=?,email_verified=CASE WHEN email=? THEN email_verified ELSE 0 END,updated_at=?,version=version+1 WHERE id=?',
        )
        .run(name, storedEmail, storedEmail, now(), input.id);
      this.saveContactDirectory(principal, input.id, input);
      recordAuditEvent(this.sqlite, principal, 'supplier.technician.update', 'user', input.id, {
        before: { name: before.name, email: before.email },
        after: { name, email },
      });
    });
  }

  setTechnicianStatus(principal: Principal, input: { id: string; status: string }) {
    return this.transaction(() => {
      this.assertOwner(principal);
      assertLiveSession(this.sqlite, principal, AccessDeniedError);
      if (!['active', 'suspended'].includes(input.status))
        throw new ValidationError('Invalid technician status');
      const before = this.technicianDirectory(principal).find((row) => row.id === input.id);
      if (!before || !['active', 'suspended'].includes(before.status))
        throw new ValidationError('Active or suspended supplier technician required');
      if (input.status === 'active') this.assertSupplier(before.supplierId);
      if (before.status === input.status) return;
      this.sqlite
        .prepare('UPDATE user SET status=?,updated_at=?,version=version+1 WHERE id=?')
        .run(input.status, now(), input.id);
      this.sqlite.prepare('DELETE FROM session WHERE user_id=?').run(input.id);
      recordAuditEvent(this.sqlite, principal, 'supplier.technician.status', 'user', input.id, {
        before: { status: before.status },
        after: { status: input.status },
        supplierId: before.supplierId,
      });
    });
  }

  setAccountProfile(
    principal: Principal,
    input: {
      userId: string;
      profile: 'standard' | SupplierProfile;
      supplierId?: string;
    },
  ) {
    this.assertOwner(principal);
    assertLiveSession(this.sqlite, principal, AccessDeniedError);
    return this.transaction(() => {
      const user = this.sqlite.prepare('SELECT id,role FROM user WHERE id=?').get(input.userId) as
        | { id: string; role: string }
        | undefined;
      if (!user) throw new ValidationError('Worker not found');
      if (user.role !== 'worker')
        throw new ValidationError('Only existing worker accounts can receive a supplier profile');
      const existingProfile = readSupplierProfile(this.sqlite, input.userId);
      const requestedSupplierId =
        input.profile === 'standard' ? null : input.supplierId?.trim() || null;
      if (input.profile === 'supplier_coordinator') {
        const loginCapable = this.sqlite
          .prepare(
            `SELECT 1 FROM user u
              WHERE u.id=? AND (
                EXISTS(
                  SELECT 1 FROM account a
                   WHERE a.user_id=u.id AND (a.provider_id<>'credential' OR length(a.password)>0)
                )
                OR EXISTS(SELECT 1 FROM passkey pk WHERE pk.user_id=u.id)
              )`,
          )
          .get(input.userId);
        if (!loginCapable)
          throw new ValidationError('Supplier coordinators require a usable login account');
      }
      const priorSupplierVisibleTime = requestedSupplierId
        ? Boolean(
            this.sqlite
              .prepare(
                `SELECT 1 FROM time_entry t JOIN supplier_user_profile_period period ON period.user_id=t.worker_id
                  WHERE t.worker_id=? AND period.supplier_id<>? AND t.created_at>=period.starts_at
                    AND (period.ends_at IS NULL OR t.created_at<=period.ends_at) LIMIT 1`,
              )
              .get(input.userId, requestedSupplierId),
          )
        : false;
      if (priorSupplierVisibleTime)
        throw new ConflictError(
          'Supplier profile with canonical time history cannot be reassigned',
        );
      const timestamp = now();
      if (input.profile === 'standard') {
        this.sqlite
          .prepare(
            'UPDATE supplier_user_profile_period SET ends_at=? WHERE user_id=? AND ends_at IS NULL',
          )
          .run(timestamp, input.userId);
        this.sqlite.prepare('DELETE FROM supplier_user_profile WHERE user_id=?').run(input.userId);
      } else {
        const supplierId = requiredText(input.supplierId ?? '', 'Supplier');
        this.assertSupplier(supplierId);
        const unchanged =
          existingProfile?.supplierId === supplierId && existingProfile.profile === input.profile;
        if (!unchanged)
          this.sqlite
            .prepare(
              'UPDATE supplier_user_profile_period SET ends_at=? WHERE user_id=? AND ends_at IS NULL',
            )
            .run(timestamp, input.userId);
        this.sqlite
          .prepare(
            `INSERT INTO supplier_user_profile(user_id,supplier_id,profile,created_at,updated_at)
             VALUES(?,?,?,?,?)
             ON CONFLICT(user_id) DO UPDATE SET supplier_id=excluded.supplier_id,profile=excluded.profile,updated_at=excluded.updated_at`,
          )
          .run(input.userId, supplierId, input.profile, timestamp, timestamp);
        if (!unchanged)
          this.sqlite
            .prepare(
              `INSERT INTO supplier_user_profile_period(
                 id,user_id,supplier_id,profile,starts_at,ends_at,created_at
               ) VALUES(?,?,?,?,?,NULL,?)`,
            )
            .run(newId(), input.userId, supplierId, input.profile, timestamp, timestamp);
      }
      // Force all login-bearing accounts to resolve their profile again.  New
      // personnel records have no account/session rows to revoke.
      this.sqlite.prepare('DELETE FROM session WHERE user_id=?').run(input.userId);
      recordAuditEvent(
        this.sqlite,
        principal,
        'supplier.profile.set',
        'supplier_user_profile',
        input.userId,
        {
          profile: input.profile,
          supplierId: input.profile === 'standard' ? null : (input.supplierId ?? null),
        },
      );
      return { userId: input.userId, profile: input.profile };
    });
  }

  grantProject(
    principal: Principal,
    input: {
      supplierId: string;
      projectId: string;
      coordinatorId: string;
      startsOn: string;
      endsOn?: string;
    },
  ) {
    this.assertOwner(principal);
    assertDate(input.startsOn, 'Start date');
    const endsOn = optionalEnd(input.endsOn);
    if (endsOn && endsOn < input.startsOn)
      throw new ValidationError('End date must follow start date');
    return this.transaction(() => {
      this.assertSupplier(input.supplierId);
      assertOperationalProject(this.sqlite, input.projectId);
      const coordinator = this.sqlite
        .prepare(
          `SELECT 1 FROM user u JOIN supplier_user_profile sup ON sup.user_id=u.id
            WHERE u.id=? AND u.role='worker' AND u.status='active'
              AND sup.supplier_id=? AND sup.profile='supplier_coordinator'
              AND (
                EXISTS(
                  SELECT 1 FROM account a
                   WHERE a.user_id=u.id AND (a.provider_id<>'credential' OR length(a.password)>0)
                )
                OR EXISTS(SELECT 1 FROM passkey pk WHERE pk.user_id=u.id)
              )`,
        )
        .get(input.coordinatorId, input.supplierId);
      if (!coordinator) {
        const otherSupplier = this.sqlite
          .prepare(
            "SELECT 1 FROM supplier_user_profile WHERE user_id=? AND profile='supplier_coordinator' AND supplier_id<>?",
          )
          .get(input.coordinatorId, input.supplierId);
        if (otherSupplier)
          throw new ValidationError('This coordinator belongs to another supplier');
        throw new ValidationError('Active supplier coordinator required');
      }
      const project = this.sqlite
        .prepare("SELECT 1 FROM project WHERE id=? AND status IN ('active','planned','paused')")
        .get(input.projectId);
      if (!project) throw new ValidationError('Operational project required');
      const overlappingGrant = this.sqlite
        .prepare(
          `SELECT 1 FROM supplier_project_grant
            WHERE supplier_id=? AND project_id=? AND coordinator_id=? AND status='active'
              AND starts_on<=COALESCE(?, '9999-12-31')
              AND (ends_on IS NULL OR ends_on>=?)
            LIMIT 1`,
        )
        .get(input.supplierId, input.projectId, input.coordinatorId, endsOn, input.startsOn);
      if (overlappingGrant)
        throw new ConflictError('Supplier project grant overlaps an active grant');
      const timestamp = now();
      const existingMember = this.sqlite
        .prepare(
          `SELECT 1 FROM project_member WHERE project_id=? AND user_id=? AND status='active'
             AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?) LIMIT 1`,
        )
        .get(input.projectId, input.coordinatorId, input.startsOn, input.startsOn);
      if (!existingMember) {
        const assignmentId = newId();
        this.sqlite
          .prepare(
            `INSERT INTO project_member(id,project_id,user_id,assignment_role,starts_on,ends_on,planned_minutes,can_review,status,created_at,updated_at)
             VALUES(?,?,?,?,?,?,NULL,0,'active',?,?)`,
          )
          .run(
            assignmentId,
            input.projectId,
            input.coordinatorId,
            SUPPLIER_COORDINATOR_ASSIGNMENT_ROLE,
            input.startsOn,
            endsOn,
            timestamp,
            timestamp,
          );
        recordAuditEvent(
          this.sqlite,
          principal,
          'supplier.assignment.create',
          'project_member',
          assignmentId,
          {
            projectId: input.projectId,
            workerId: input.coordinatorId,
            supplierId: input.supplierId,
            assignmentRole: SUPPLIER_COORDINATOR_ASSIGNMENT_ROLE,
          },
        );
      }
      const id = newId();
      this.sqlite
        .prepare(
          `INSERT INTO supplier_project_grant(
             id,supplier_id,project_id,coordinator_id,starts_on,ends_on,status,created_at,updated_at
           ) VALUES(?,?,?,?,?,?, 'active',?,?)`,
        )
        .run(
          id,
          input.supplierId,
          input.projectId,
          input.coordinatorId,
          input.startsOn,
          endsOn,
          timestamp,
          timestamp,
        );
      recordAuditEvent(
        this.sqlite,
        principal,
        'supplier.grant',
        'supplier_project_grant',
        id,
        input,
      );
      return { id };
    });
  }

  /**
   * Revoking an installation authorization also ends the assignments that the
   * supplier workspace created on that project (T06): the coordinator's
   * scope membership and the supplier's technicians, unless another active
   * authorization still covers them. Recorded history stays inside the ended
   * assignment, so the end date never cuts off a recorded day.
   */
  revokeProject(principal: Principal, input: { id: string; reason?: string }) {
    this.assertOwner(principal);
    const reason = requiredText(input.reason ?? '', 'Reason', 2000);
    return this.transaction(() => {
      const grant = this.sqlite
        .prepare(
          `SELECT id,supplier_id supplierId,project_id projectId,coordinator_id coordinatorId
             FROM supplier_project_grant WHERE id=? AND status='active'`,
        )
        .get(input.id) as
        | { id: string; supplierId: string; projectId: string; coordinatorId: string }
        | undefined;
      if (!grant) throw new ConflictError('Active supplier project grant required');
      const timestamp = now();
      const result = this.sqlite
        .prepare(
          `UPDATE supplier_project_grant
             SET status='revoked',revoked_at=?,revoked_by=?,updated_at=?
           WHERE id=? AND status='active'`,
        )
        .run(timestamp, principal.userId, timestamp, input.id);
      if (result.changes !== 1) throw new ConflictError('Active supplier project grant required');
      const ended = this.endRevokedGrantMemberships(principal, grant, reason);
      recordAuditEvent(
        this.sqlite,
        principal,
        'supplier.revoke',
        'supplier_project_grant',
        input.id,
        { reason, endedAssignmentIds: ended },
      );
      return { id: input.id, endedAssignments: ended.length };
    });
  }

  private endRevokedGrantMemberships(
    principal: Principal,
    grant: { id: string; supplierId: string; projectId: string; coordinatorId: string },
    reason: string,
  ): string[] {
    const current = today();
    const otherActiveGrant = (coordinatorId: string | null) =>
      Boolean(
        this.sqlite
          .prepare(
            `SELECT 1 FROM supplier_project_grant
              WHERE id<>? AND supplier_id=? AND project_id=? AND status='active'
                AND (? IS NULL OR coordinator_id=?)
                AND (ends_on IS NULL OR ends_on>=?) LIMIT 1`,
          )
          .get(grant.id, grant.supplierId, grant.projectId, coordinatorId, coordinatorId, current),
      );
    const candidates: Array<{ id: string; user_id: string; starts_on: string; ends_on: string | null; version: number }> = [];
    if (!otherActiveGrant(grant.coordinatorId))
      candidates.push(
        ...(this.sqlite
          .prepare(
            `SELECT pm.id,pm.user_id,pm.starts_on,pm.ends_on,pm.version FROM project_member pm
              WHERE pm.project_id=? AND pm.user_id=? AND pm.status='active'
                AND (pm.assignment_role=? OR EXISTS(
                  SELECT 1 FROM audit_event a WHERE a.entity_type='project_member'
                     AND a.entity_id=pm.id AND a.action='supplier.assignment.create'))`,
          )
          .all(grant.projectId, grant.coordinatorId, SUPPLIER_COORDINATOR_ASSIGNMENT_ROLE) as typeof candidates),
      );
    if (!otherActiveGrant(null))
      candidates.push(
        ...(this.sqlite
          .prepare(
            `SELECT pm.id,pm.user_id,pm.starts_on,pm.ends_on,pm.version FROM project_member pm
               JOIN supplier_user_profile sup ON sup.user_id=pm.user_id
              WHERE pm.project_id=? AND pm.status='active'
                AND sup.supplier_id=? AND sup.profile='external_technician'
                AND EXISTS(
                  SELECT 1 FROM audit_event a WHERE a.entity_type='project_member'
                     AND a.entity_id=pm.id AND a.action='supplier.assignment.create')`,
          )
          .all(grant.projectId, grant.supplierId) as typeof candidates),
      );
    const endedIds: string[] = [];
    for (const membership of candidates) {
      const lastRecorded = (
        this.sqlite
          .prepare(
            `SELECT MAX(source_date) last FROM (
               SELECT work_date source_date FROM time_entry
                WHERE project_id=? AND worker_id=? AND approval_state<>'void'
               UNION ALL SELECT spent_on FROM expense
                WHERE project_id=? AND worker_id=? AND approval_state<>'void'
               UNION ALL SELECT work_date FROM daily_report
                WHERE project_id=? AND worker_id=? AND approval_state<>'void'
               UNION ALL SELECT report_date FROM technical_report
                WHERE project_id=? AND author_id=? AND approval_state<>'void')`,
          )
          .get(
            grant.projectId,
            membership.user_id,
            grant.projectId,
            membership.user_id,
            grant.projectId,
            membership.user_id,
            grant.projectId,
            membership.user_id,
          ) as { last: string | null }
      ).last;
      const endsOn = revokedMembershipEnd(membership, current, lastRecorded);
      const changed = this.sqlite
        .prepare(
          "UPDATE project_member SET status='inactive',ends_on=?,updated_at=?,version=version+1 WHERE id=? AND status='active' AND version=?",
        )
        .run(endsOn, now(), membership.id, membership.version);
      if (changed.changes !== 1) throw new ConflictError('Assignment changed before revocation');
      recordAuditEvent(this.sqlite, principal, 'assignment.delete', 'project_member', membership.id, {
        operation: 'supplier_grant_revoked',
        grantId: grant.id,
        projectId: grant.projectId,
        workerId: membership.user_id,
        endsOn,
        reason,
      });
      endedIds.push(membership.id);
    }
    return endedIds;
  }

  listGrants(principal: Principal): SupplierGrantDto[] {
    this.assertOwner(principal);
    return this.sqlite
      .prepare(
        `SELECT g.id,g.supplier_id supplierId,s.name supplierName,g.project_id projectId,p.name projectName,
                g.coordinator_id coordinatorId,u.name coordinatorName,g.starts_on startsOn,g.ends_on endsOn,g.status
           FROM supplier_project_grant g JOIN supplier s ON s.id=g.supplier_id
           JOIN project p ON p.id=g.project_id JOIN user u ON u.id=g.coordinator_id
          ORDER BY g.status='active' DESC,s.name,p.name,g.starts_on DESC`,
      )
      .all() as SupplierGrantDto[];
  }

  configuration(principal: Principal) {
    this.assertOwner(principal);
    return {
      users: this.sqlite
        .prepare(
          `SELECT u.id,u.name,sup.supplier_id supplierId,sup.profile
             FROM user u JOIN supplier_user_profile sup ON sup.user_id=u.id
            ORDER BY u.name,u.id`,
        )
        .all(),
      grants: this.listGrants(principal),
    };
  }

  listProjects(principal: Principal): SupplierProjectDto[] {
    this.assertActive(principal);
    if (principal.role === 'owner_admin')
      return this.sqlite
        .prepare(
          "SELECT id,name FROM project WHERE status IN ('active','planned','paused') ORDER BY name,id",
        )
        .all() as SupplierProjectDto[];
    const profile = readSupplierProfile(this.sqlite, principal.userId);
    if (profile?.profile === 'external_technician') {
      this.assertExternalTechnician(principal);
      return this.sqlite
        .prepare(
          `SELECT p.id,p.name FROM project_member pm JOIN project p ON p.id=pm.project_id
            WHERE pm.user_id=? AND pm.status='active' AND p.status IN ('active','planned','paused')
              AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?) ORDER BY p.name,p.id`,
        )
        .all(principal.userId, today(), today()) as ProjectScope[];
    }
    const coordinator = this.assertCoordinator(principal);
    const current = today();
    return this.sqlite
      .prepare(
        `SELECT DISTINCT p.id,p.name FROM supplier_project_grant g
           JOIN project p ON p.id=g.project_id
           JOIN project_member pm ON pm.project_id=g.project_id AND pm.user_id=g.coordinator_id
          WHERE g.supplier_id=? AND g.coordinator_id=? AND g.status='active'
            AND p.status IN ('active','planned','paused')
            AND g.starts_on<=? AND (g.ends_on IS NULL OR g.ends_on>=?)
            AND pm.status='active' AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)
          ORDER BY p.name,p.id`,
      )
      .all(
        coordinator.supplierId,
        principal.userId,
        current,
        current,
        current,
        current,
      ) as SupplierProjectDto[];
  }

  listTechnicians(principal: Principal, projectId?: string): SupplierTechnicianDto[] {
    this.assertActive(principal);
    const isOwner = principal.role === 'owner_admin';
    const supplierId = isOwner ? undefined : this.assertCoordinator(principal).supplierId;
    if (projectId && !isOwner) this.assertCoordinatorGrant(principal, projectId, today());
    const filters = [
      "sup.profile='external_technician'",
      "u.role='worker'",
      "u.status='active'",
      "EXISTS(SELECT 1 FROM supplier active_supplier WHERE active_supplier.id=sup.supplier_id AND active_supplier.status='active')",
    ];
    const values: string[] = [];
    if (supplierId) {
      filters.push('sup.supplier_id=?');
      values.push(supplierId);
    }
    if (projectId) {
      filters.push(`EXISTS(SELECT 1 FROM project_member pm WHERE pm.project_id=? AND pm.user_id=u.id
        AND pm.status='active' AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?))`);
      values.push(projectId, today(), today());
    }
    return this.sqlite
      .prepare(
        `SELECT u.id,u.name,u.email,sup.supplier_id supplierId FROM user u JOIN supplier_user_profile sup ON sup.user_id=u.id
          WHERE ${filters.join(' AND ')} ORDER BY u.name,u.id`,
      )
      .all(...values) as SupplierTechnicianDto[];
  }

  listScheduledTechnicians(principal: Principal, projectId: string): SupplierProjectRosterRow[] {
    this.assertActive(principal);
    const scope =
      principal.role === 'owner_admin'
        ? undefined
        : this.assertCoordinatorGrant(principal, projectId, today());
    return readSupplierProjectRoster(this.sqlite, projectId, scope);
  }

  addTechnician(
    principal: Principal,
    input: {
      supplierId?: string;
      projectId: string;
      name: string;
      email?: string;
      phone?: string;
      company?: string;
      contactName?: string;
      notes?: string;
      startsOn: string;
      endsOn?: string;
    },
  ) {
    assertDate(input.startsOn, 'Start date');
    const requestedEndsOn = optionalEnd(input.endsOn);
    if (requestedEndsOn && requestedEndsOn < input.startsOn)
      throw new ValidationError('End date must follow start date');
    const name = requiredText(input.name, 'Technician name', 160);
    const suppliedEmail = input.email?.trim().toLowerCase() || null;
    if (suppliedEmail && !EMAIL.test(suppliedEmail))
      throw new ValidationError('Technician email is invalid');
    return this.transaction(() => {
      this.assertActive(principal);
      assertOperationalProject(this.sqlite, input.projectId);
      let supplierId: string;
      let endsOn = requestedEndsOn;
      if (principal.role === 'owner_admin') {
        supplierId = requiredText(input.supplierId ?? '', 'Supplier');
        this.assertSupplier(supplierId);
      } else {
        const scope = this.assertCoordinatorGrant(principal, input.projectId, input.startsOn);
        supplierId = scope.supplierId;
        endsOn = this.assignmentEndWithinCoordinatorGrant(principal, scope, requestedEndsOn);
        if (input.supplierId && input.supplierId !== supplierId)
          throw new AccessDeniedError('Supplier scope required');
      }
      // A coordinator cannot use a pre-existing email as a way to claim an
      // account from another supplier.  Personnel creation always inserts.
      if (
        suppliedEmail &&
        this.sqlite.prepare('SELECT 1 FROM user WHERE email=?').get(suppliedEmail)
      )
        throw new ConflictError('Technician email already belongs to an account');
      const id = newId();
      const email = suppliedEmail ?? `supplier-tech-${id}@personnel.invalid`;
      const timestamp = now();
      this.sqlite
        .prepare(
          `INSERT INTO user(id,name,email,email_verified,role,status,mfa_enrolled,created_at,updated_at)
           VALUES(?,?,?,0,'worker','active',0,?,?)`,
        )
        .run(id, name, email, timestamp, timestamp);
      this.sqlite
        .prepare(
          `INSERT INTO supplier_user_profile(user_id,supplier_id,profile,created_at,updated_at)
           VALUES(?,?, 'external_technician',?,?)`,
        )
        .run(id, supplierId, timestamp, timestamp);
      this.sqlite
        .prepare(
          `INSERT INTO supplier_user_profile_period(
             id,user_id,supplier_id,profile,starts_at,ends_at,created_at
           ) VALUES(?,?,?,'external_technician',?,NULL,?)`,
        )
        .run(newId(), id, supplierId, timestamp, timestamp);
      this.saveContactDirectory(principal, id, input);
      const assignmentId = newId();
      this.sqlite
        .prepare(
          `INSERT INTO project_member(id,project_id,user_id,assignment_role,starts_on,ends_on,planned_minutes,can_review,status,created_at,updated_at)
           VALUES(?,?,?,?,?,?,NULL,0,'active',?,?)`,
        )
        .run(
          assignmentId,
          input.projectId,
          id,
          'worker',
          input.startsOn,
          endsOn,
          timestamp,
          timestamp,
        );
      recordAuditEvent(this.sqlite, principal, 'supplier.technician.add', 'user', id, {
        supplierId,
        projectId: input.projectId,
        assignmentId,
        noLoginAccount: true,
      });
      recordAuditEvent(
        this.sqlite,
        principal,
        'supplier.assignment.create',
        'project_member',
        assignmentId,
        {
          supplierId,
          workerId: id,
          projectId: input.projectId,
        },
      );
      return { id, assignmentId };
    });
  }

  assignTechnician(
    principal: Principal,
    input: { workerId: string; projectId: string; startsOn: string; endsOn?: string },
  ) {
    assertDate(input.startsOn, 'Start date');
    const requestedEndsOn = optionalEnd(input.endsOn);
    if (requestedEndsOn && requestedEndsOn < input.startsOn)
      throw new ValidationError('End date must follow start date');
    return this.transaction(() => {
      const profile = readSupplierProfile(this.sqlite, input.workerId);
      const worker = this.sqlite
        .prepare("SELECT 1 FROM user WHERE id=? AND role='worker' AND status='active'")
        .get(input.workerId);
      if (!worker || profile?.profile !== 'external_technician')
        throw new AccessDeniedError('Supplier technician required');
      assertOperationalProject(this.sqlite, input.projectId);
      let supplierId: string;
      let endsOn = requestedEndsOn;
      if (principal.role === 'owner_admin') {
        this.assertOwner(principal);
        const project = this.sqlite
          .prepare("SELECT 1 FROM project WHERE id=? AND status IN ('active','planned','paused')")
          .get(input.projectId);
        if (!project) throw new ValidationError('Operational project required');
        this.assertSupplier(profile.supplierId);
        supplierId = profile.supplierId;
      } else {
        const scope = this.assertCoordinatorGrant(principal, input.projectId, input.startsOn);
        if (profile.supplierId !== scope.supplierId)
          throw new AccessDeniedError('Supplier technician required');
        supplierId = scope.supplierId;
        endsOn = this.assignmentEndWithinCoordinatorGrant(principal, scope, requestedEndsOn);
      }
      const timestamp = now();
      const id = newId();
      try {
        this.sqlite
          .prepare(
            `INSERT INTO project_member(id,project_id,user_id,assignment_role,starts_on,ends_on,planned_minutes,can_review,status,created_at,updated_at)
             VALUES(?,?,?,?,?,?,NULL,0,'active',?,?)`,
          )
          .run(
            id,
            input.projectId,
            input.workerId,
            'worker',
            input.startsOn,
            endsOn,
            timestamp,
            timestamp,
          );
      } catch {
        throw new ConflictError('Technician assignment already exists');
      }
      recordAuditEvent(this.sqlite, principal, 'supplier.assignment.create', 'project_member', id, {
        supplierId,
        workerId: input.workerId,
        projectId: input.projectId,
      });
      return { id };
    });
  }

  private reportRows(
    principal: Principal,
    input: { projectId?: string; from: string; to: string; supplierId?: string },
  ): SupplierOperationalTimeRow[] {
    assertDate(input.from, 'From date');
    assertDate(input.to, 'To date');
    if (input.to < input.from) throw new ValidationError('To date must follow from date');
    this.assertActive(principal);
    let supplierId = input.supplierId;
    const scopedHistoricalIdentity = `
      (
        EXISTS(
          SELECT 1 FROM supplier_user_profile_period period
           WHERE period.user_id=t.worker_id AND period.supplier_id=?
             AND period.profile='external_technician'
             AND t.created_at>=period.starts_at
             AND (period.ends_at IS NULL OR t.created_at<period.ends_at)
             AND (
               NOT EXISTS(SELECT 1 FROM supplier_time_entry_recorder direct_rec WHERE direct_rec.time_entry_id=t.id)
               OR EXISTS(
                 SELECT 1 FROM supplier_time_entry_recorder direct_rec
                  WHERE direct_rec.time_entry_id=t.id AND direct_rec.supplier_id=period.supplier_id
               )
             )
        )
        OR EXISTS(
          SELECT 1 FROM record_correction_link correction_link
          JOIN time_entry source ON source.id=correction_link.original_id
           WHERE correction_link.record_type='time_entry' AND correction_link.correction_id=t.id
             AND (
               EXISTS(
                 SELECT 1 FROM supplier_user_profile_period source_period
                  WHERE source_period.user_id=source.worker_id AND source_period.supplier_id=?
                    AND source_period.profile='external_technician'
                    AND source.created_at>=source_period.starts_at
                    AND (source_period.ends_at IS NULL OR source.created_at<source_period.ends_at)
                    AND (
                      NOT EXISTS(SELECT 1 FROM supplier_time_entry_recorder source_rec WHERE source_rec.time_entry_id=source.id)
                      OR EXISTS(
                        SELECT 1 FROM supplier_time_entry_recorder source_rec
                         WHERE source_rec.time_entry_id=source.id AND source_rec.supplier_id=source_period.supplier_id
                      )
                    )
               )
               OR EXISTS(
                 SELECT 1 FROM supplier_time_entry_recorder source_rec
                  WHERE source_rec.time_entry_id=source.id AND source_rec.supplier_id=?
               )
             )
        )
      )`;
    const unscopedHistoricalIdentity = `
      (
        EXISTS(
          SELECT 1 FROM supplier_user_profile_period period
           WHERE period.user_id=t.worker_id AND period.profile='external_technician'
             AND t.created_at>=period.starts_at
             AND (period.ends_at IS NULL OR t.created_at<period.ends_at)
             AND (
               NOT EXISTS(SELECT 1 FROM supplier_time_entry_recorder direct_rec WHERE direct_rec.time_entry_id=t.id)
               OR EXISTS(
                 SELECT 1 FROM supplier_time_entry_recorder direct_rec
                  WHERE direct_rec.time_entry_id=t.id AND direct_rec.supplier_id=period.supplier_id
               )
             )
        )
        OR EXISTS(
          SELECT 1 FROM record_correction_link correction_link
          JOIN time_entry source ON source.id=correction_link.original_id
           WHERE correction_link.record_type='time_entry' AND correction_link.correction_id=t.id
             AND (
               EXISTS(
                 SELECT 1 FROM supplier_user_profile_period source_period
                  WHERE source_period.user_id=source.worker_id AND source_period.profile='external_technician'
                    AND source.created_at>=source_period.starts_at
                    AND (source_period.ends_at IS NULL OR source.created_at<source_period.ends_at)
                    AND (
                      NOT EXISTS(SELECT 1 FROM supplier_time_entry_recorder source_rec WHERE source_rec.time_entry_id=source.id)
                      OR EXISTS(
                        SELECT 1 FROM supplier_time_entry_recorder source_rec
                         WHERE source_rec.time_entry_id=source.id AND source_rec.supplier_id=source_period.supplier_id
                      )
                    )
               )
               OR EXISTS(
                 SELECT 1 FROM supplier_time_entry_recorder source_rec
                  WHERE source_rec.time_entry_id=source.id
               )
             )
        )
      )`;
    const where: string[] = [];
    const values: string[] = [];
    if (principal.role === 'owner_admin') {
      if (supplierId) {
        // Inactive suppliers remain selectable in the owner's historical reports.
        if (!this.sqlite.prepare('SELECT 1 FROM supplier WHERE id=?').get(supplierId))
          throw new ValidationError('Supplier not found');
        where.push(scopedHistoricalIdentity);
        values.push(supplierId, supplierId, supplierId);
      } else {
        where.push(unscopedHistoricalIdentity);
      }
    } else {
      const coordinator = this.assertCoordinator(principal);
      supplierId = coordinator.supplierId;
      where.push(scopedHistoricalIdentity);
      values.push(supplierId, supplierId, supplierId);
      const current = today();
      where.push(`EXISTS(
        SELECT 1 FROM supplier_project_grant g JOIN project_member pm
          ON pm.project_id=g.project_id AND pm.user_id=g.coordinator_id
        WHERE g.supplier_id=? AND g.coordinator_id=? AND g.project_id=t.project_id
          AND g.status='active' AND g.starts_on<=? AND (g.ends_on IS NULL OR g.ends_on>=?)
          AND g.starts_on<=t.work_date AND (g.ends_on IS NULL OR g.ends_on>=t.work_date)
          AND pm.status='active' AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)
      )`);
      values.push(supplierId, principal.userId, current, current, current, current);
    }
    where.push('t.work_date BETWEEN ? AND ?');
    values.push(input.from, input.to);
    if (input.projectId) {
      // The selected project itself must remain currently delegated.  The SQL
      // scope above then filters each historical row by its own work date.
      if (principal.role !== 'owner_admin')
        this.assertCoordinatorGrant(principal, input.projectId, today());
      where.push('t.project_id=?');
      values.push(input.projectId);
    }
    return this.sqlite
      .prepare(
        `SELECT t.id,t.worker_id workerId,u.name workerName,t.project_id projectId,p.name projectName,
                t.work_date workDate,t.category,t.minutes,t.start_time startTime,t.end_time endTime,
                t.break_minutes breakMinutes,t.activity_summary summary,t.approval_state state,t.version,
                COALESCE(rec.recorded_by_user_id,correction_link.actor_user_id,t.worker_id) recordedBy,
                COALESCE(ru.name,correction_actor.name,u.name) recordedByName,
                EXISTS(SELECT 1 FROM record_correction_link link
                  WHERE link.record_type='time_entry' AND link.correction_id=t.id) isCorrection,
                EXISTS(
                  SELECT 1 FROM record_correction_link rcl JOIN time_entry correction ON correction.id=rcl.correction_id
                   WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id AND correction.approval_state<>'rejected'
                ) isSuperseded,
                  CASE WHEN t.approval_state IN ('needs_changes','rejected') THEN (
                    SELECT ae.reason FROM approval_event ae
                     WHERE ae.entity_type='time' AND ae.entity_id=t.id AND ae.to_state=t.approval_state
                     ORDER BY ae.occurred_at DESC LIMIT 1) END reviewNote
           FROM time_entry t JOIN user u ON u.id=t.worker_id JOIN project p ON p.id=t.project_id
           LEFT JOIN supplier_time_entry_recorder rec ON rec.time_entry_id=t.id
           LEFT JOIN user ru ON ru.id=rec.recorded_by_user_id
           LEFT JOIN record_correction_link correction_link
             ON correction_link.record_type='time_entry' AND correction_link.correction_id=t.id
           LEFT JOIN user correction_actor ON correction_actor.id=correction_link.actor_user_id
          WHERE ${where.join(' AND ')}
          ORDER BY t.work_date,t.created_at,t.id`,
      )
      .all(...values) as SupplierOperationalTimeRow[];
  }

  listTime(
    principal: Principal,
    input: { projectId?: string; from: string; to: string; supplierId?: string },
  ): SupplierOperationalTimeRow[] {
    this.assertActive(principal);
    const profile = readSupplierProfile(this.sqlite, principal.userId);
    if (profile?.profile === 'external_technician') {
      this.assertExternalTechnician(principal);
      assertDate(input.from, 'From date');
      assertDate(input.to, 'To date');
      if (input.to < input.from) throw new ValidationError('To date must follow from date');
      const projectFilter = input.projectId ? ' AND t.project_id=?' : '';
      return this.sqlite
        .prepare(
          `SELECT t.id,t.worker_id workerId,u.name workerName,t.project_id projectId,p.name projectName,
                  t.work_date workDate,t.category,t.minutes,t.start_time startTime,t.end_time endTime,
                  t.break_minutes breakMinutes,t.activity_summary summary,t.approval_state state,t.version,
                  COALESCE(rec.recorded_by_user_id,t.worker_id) recordedBy,COALESCE(ru.name,u.name) recordedByName,
                  EXISTS(SELECT 1 FROM record_correction_link link
                    WHERE link.record_type='time_entry' AND link.correction_id=t.id) isCorrection,
                  EXISTS(
                    SELECT 1 FROM record_correction_link rcl JOIN time_entry correction ON correction.id=rcl.correction_id
                     WHERE rcl.record_type='time_entry' AND rcl.original_id=t.id AND correction.approval_state<>'rejected'
                  ) isSuperseded,
                  CASE WHEN t.approval_state IN ('needs_changes','rejected') THEN (
                    SELECT ae.reason FROM approval_event ae
                     WHERE ae.entity_type='time' AND ae.entity_id=t.id AND ae.to_state=t.approval_state
                     ORDER BY ae.occurred_at DESC LIMIT 1) END reviewNote
             FROM time_entry t JOIN user u ON u.id=t.worker_id JOIN project p ON p.id=t.project_id
             LEFT JOIN supplier_time_entry_recorder rec ON rec.time_entry_id=t.id
             LEFT JOIN user ru ON ru.id=rec.recorded_by_user_id
            WHERE t.worker_id=? AND t.work_date BETWEEN ? AND ?${projectFilter}
              AND (rec.time_entry_id IS NULL OR rec.supplier_id=?)
              AND EXISTS(
                SELECT 1 FROM supplier_user_profile_period period
                 WHERE period.user_id=t.worker_id AND period.supplier_id=? AND period.profile='external_technician'
                   AND t.created_at>=period.starts_at AND (period.ends_at IS NULL OR t.created_at<period.ends_at)
              )
              AND EXISTS(
                SELECT 1 FROM project_member pm WHERE pm.project_id=t.project_id AND pm.user_id=t.worker_id
                  AND pm.status='active' AND pm.starts_on<=t.work_date
                  AND (pm.ends_on IS NULL OR pm.ends_on>=t.work_date)
                  AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)
              )
            ORDER BY t.work_date,t.created_at,t.id`,
        )
        .all(
          principal.userId,
          input.from,
          input.to,
          ...(input.projectId ? [input.projectId] : []),
          profile.supplierId,
          profile.supplierId,
          today(),
          today(),
        ) as SupplierOperationalTimeRow[];
    }
    return this.reportRows(principal, input);
  }

  createTime(principal: Principal, input: TimeEntryInput & { workerId: string }) {
    this.assertCoordinatorScope(principal, input.workerId, input.projectId, input.workDate);
    const category = requiredSupplierTimeCategory(input.category);
    return this.time.createTimeEntryForWorker(principal, input.workerId, { ...input, category });
  }

  /**
   * One identical refusal for every time entry outside the coordinator's own
   * supplier technicians, before any existence or state check (T46): a
   * coordinator cannot learn whether an id is a real J&A entry or a draft.
   */
  private assertSupplierTimeEntryScope(principal: Principal, id: string): void {
    const coordinator = this.assertCoordinator(principal);
    const inScope = this.sqlite
      .prepare(
        `SELECT 1 FROM time_entry t
           JOIN supplier_user_profile sup ON sup.user_id=t.worker_id
          WHERE t.id=? AND sup.profile='external_technician' AND sup.supplier_id=?
          LIMIT 1`,
      )
      .get(String(id ?? ''), coordinator.supplierId);
    if (!inScope) throw new AccessDeniedError('Supplier technician project scope required');
  }

  createTimeBatch(
    principal: Principal,
    input: TimeEntryInput & {
      workerIds: readonly string[];
      requestId: string;
      workerMinutes?: Readonly<Record<string, number>>;
    },
  ): { created: readonly { id: string; version: number }[]; replayed: boolean } {
    const requestId = requiredText(input.requestId, 'Batch request', 200);
    if (requestId.length < 16) throw new ValidationError('Batch request is invalid');
    const workerIds = [...new Set(input.workerIds.map((id) => id.trim()).filter(Boolean))].sort();
    if (workerIds.length === 0) throw new ValidationError('Select at least one technician');
    if (workerIds.length > 100)
      throw new ValidationError('A time batch is limited to 100 technicians');
    const category = requiredSupplierTimeCategory(input.category);
    input = { ...input, category };
    const workerMinutes = input.workerMinutes;
    if (workerMinutes) {
      if (input.startTime || input.endTime || input.breakMinutes)
        throw new ValidationError('Individual hours cannot include a shared time interval');
      if (
        Object.keys(workerMinutes).length !== workerIds.length ||
        workerIds.some(
          (id) =>
            !Number.isInteger(workerMinutes[id]) ||
            workerMinutes[id]! < 1 ||
            workerMinutes[id]! > 1440,
        )
      )
        throw new ValidationError('Enter valid hours for every selected technician');
    }
    return this.transaction(() => {
      // Resolve every object permission before the first insert. The outer
      // transaction then makes the batch all-or-nothing if any row conflicts.
      // Live authorization is deliberately checked again even for a replay.
      const scopes = workerIds.map((workerId) =>
        this.assertCoordinatorScope(principal, workerId, input.projectId, input.workDate),
      );
      const supplierId = scopes[0]?.supplierId;
      if (!supplierId || scopes.some((scope) => scope.supplierId !== supplierId))
        throw new AccessDeniedError('One supplier scope is required for a time batch');
      const payload = JSON.stringify({
        workerIds,
        projectId: input.projectId,
        workDate: input.workDate,
        category: input.category,
        activityCode: input.activityCode?.trim() || null,
        minutes: input.minutes,
        workerMinutes: workerMinutes
          ? workerIds.map((workerId) => [workerId, workerMinutes[workerId]])
          : null,
        summary: input.summary.trim(),
        site: input.site?.trim() || null,
        startTime: input.startTime?.trim() || null,
        endTime: input.endTime?.trim() || null,
        breakMinutes: input.breakMinutes ?? null,
      });
      const payloadSha256 = createHash('sha256').update(payload).digest('hex');
      const prior = this.sqlite
        .prepare(
          `SELECT request_payload_sha256 payloadSha256,result_json resultJson
             FROM supplier_time_batch_request WHERE actor_user_id=? AND request_id=?`,
        )
        .get(principal.userId, requestId) as
        | { payloadSha256: string; resultJson: string }
        | undefined;
      if (prior) {
        if (prior.payloadSha256 !== payloadSha256)
          throw new ConflictError('Batch request was already used with different values');
        const created = JSON.parse(prior.resultJson) as { id: string; version: number }[];
        return { created, replayed: true };
      }
      const names = new Map(
        (
          this.sqlite
            .prepare(`SELECT id,name FROM user WHERE id IN (${workerIds.map(() => '?').join(',')})`)
            .all(...workerIds) as { id: string; name: string }[]
        ).map((row) => [row.id, row.name]),
      );
      const created: { id: string; version: number }[] = [];
      for (const workerId of workerIds) {
        try {
          created.push(
            this.time.createTimeEntryForWorker(principal, workerId, {
              ...input,
              minutes: workerMinutes?.[workerId] ?? input.minutes,
            }),
          );
        } catch (caught) {
          if (caught instanceof ValidationError || caught instanceof ConflictError) {
            const Failure = caught instanceof ConflictError ? ConflictError : ValidationError;
            throw new Failure(
              `No time entry was saved. ${names.get(workerId) ?? 'Technician'}: ${caught.message}`,
            );
          }
          throw caught;
        }
      }
      this.sqlite
        .prepare(
          `INSERT INTO supplier_time_batch_request(
             id,actor_user_id,supplier_id,project_id,request_id,request_payload_sha256,result_json,created_at
           ) VALUES(?,?,?,?,?,?,?,?)`,
        )
        .run(
          newId(),
          principal.userId,
          supplierId,
          input.projectId,
          requestId,
          payloadSha256,
          JSON.stringify(created),
          now(),
        );
      return { created, replayed: false };
    });
  }

  /**
   * Round 2: each side keeps its own drafts. The coordinator sends and edits the drafts he
   * recorded (after his review step); a technician's own drafts are the technician's.
   */
  private assertCoordinatorOwnsDraft(principal: Principal, id: string): void {
    if (readSupplierProfile(this.sqlite, principal.userId)?.profile !== 'supplier_coordinator') return;
    const row = this.sqlite
      .prepare(
        `SELECT t.approval_state,
                COALESCE(rec.recorded_by_user_id,
                  (SELECT link.actor_user_id FROM record_correction_link link
                    WHERE link.record_type='time_entry' AND link.correction_id=t.id LIMIT 1),
                  t.worker_id) recorder
           FROM time_entry t
           LEFT JOIN supplier_time_entry_recorder rec ON rec.time_entry_id=t.id
          WHERE t.id=?`,
      )
      .get(id) as { approval_state: string; recorder: string | null } | undefined;
    if (row && row.approval_state === 'draft' && row.recorder !== principal.userId)
      throw new AccessDeniedError('Only the person who recorded this draft may send or change it');
  }

  submitTime(principal: Principal, input: { id: string; version: number }) {
    this.assertSupplierTimeEntryScope(principal, input.id);
    this.assertCoordinatorOwnsDraft(principal, input.id);
    return this.time.submitTime(principal, input.id, input.version);
  }

  submitTimeBatch(
    principal: Principal,
    entries: readonly { id: string; version: number }[],
  ): { submitted: number } {
    const unique = new Map(entries.map((entry) => [entry.id.trim(), entry.version]));
    unique.delete('');
    if (unique.size === 0) throw new ValidationError('Select at least one draft');
    if (unique.size > 100) throw new ValidationError('A submission batch is limited to 100 drafts');
    return this.transaction(() => {
      for (const id of unique.keys()) {
        this.assertSupplierTimeEntryScope(principal, id);
        this.assertCoordinatorOwnsDraft(principal, id);
      }
      for (const [id, version] of unique) this.time.submitTime(principal, id, version);
      return { submitted: unique.size };
    });
  }

  /**
   * Owner decision 2026-11-30: a supplier coordinator may send a technician's submitted
   * hours back for changes, as the Owner can. Only `submitted` hours (not yet approved by
   * J&A) and only for this coordinator's own technicians on a project and date his
   * current grant covers. Approving and rejecting stay with J&A.
   */
  sendBackTime(principal: Principal, input: { id: string; version: number; reason: string }) {
    const reason = String(input.reason ?? '').trim();
    if (reason.length < 3) throw new ValidationError('Say what needs to change (at least 3 characters)');
    if (reason.length > 2000) throw new ValidationError('The note is limited to 2000 characters');
    if (!Number.isInteger(input.version) || input.version < 1)
      throw new ValidationError('Refresh these hours before sending them back');
    return this.transaction(() => {
      this.assertActive(principal);
      this.assertSupplierTimeEntryScope(principal, input.id);
      const row = this.sqlite
        .prepare(
          'SELECT worker_id workerId,project_id projectId,work_date workDate,approval_state state,version FROM time_entry WHERE id=?',
        )
        .get(input.id) as
        | { workerId: string; projectId: string; workDate: string; state: string; version: number }
        | undefined;
      if (!row) throw new AccessDeniedError('Supplier technician project scope required');
      this.assertCoordinatorScope(principal, row.workerId, row.projectId, row.workDate);
      if (row.state !== 'submitted')
        throw new ConflictError('Only hours waiting for review can be sent back');
      if (row.version !== input.version)
        throw new ConflictError('These hours changed. Refresh and try again');
      const timestamp = now();
      const result = this.sqlite
        .prepare(
          "UPDATE time_entry SET approval_state='needs_changes',approved_by=NULL,approved_at=NULL,updated_at=?,version=version+1 WHERE id=? AND approval_state='submitted' AND version=?",
        )
        .run(timestamp, input.id, row.version);
      if (result.changes !== 1) throw new ConflictError('These hours changed. Refresh and try again');
      this.sqlite
        .prepare(
          'INSERT INTO approval_event(id,entity_type,entity_id,from_state,to_state,actor_id,reason,occurred_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(newId(), 'time', input.id, 'submitted', 'needs_changes', principal.userId, reason, timestamp);
      recordAuditEvent(this.sqlite, principal, 'time.needs_changes', 'time_entry', input.id, {
        reason,
        by: 'supplier_coordinator',
      });
      return { id: input.id, version: row.version + 1 };
    });
  }

  updateTime(principal: Principal, input: TimeEntryUpdateInput) {
    this.assertSupplierTimeEntryScope(principal, input.id);
    this.assertCoordinatorOwnsDraft(principal, input.id);
    if (input.category !== undefined) {
      const category = canonicalSupplierTimeCategory(input.category);
      if (!SUPPLIER_TIME_CATEGORIES.includes(category))
        throw new ValidationError('Choose a valid time category');
      input = { ...input, category };
    }
    return this.time.updateTimeEntry(principal, input);
  }

  discardTime(principal: Principal, input: { id: string; version: number }) {
    this.assertActive(principal);
    this.assertSupplierTimeEntryScope(principal, input.id);
    if (!Number.isInteger(input.version) || input.version < 1)
      throw new ValidationError('Refresh this draft before discarding it');
    const recorder = this.sqlite
      .prepare('SELECT recorded_by_user_id FROM supplier_time_entry_recorder WHERE time_entry_id=?')
      .get(input.id) as { recorded_by_user_id: string } | undefined;
    if (!recorder || recorder.recorded_by_user_id !== principal.userId)
      throw new AccessDeniedError('Only the coordinator who recorded this draft may discard it');
    return this.time.deleteTime(principal, input.id, input.version);
  }

  createTimeCorrection(principal: Principal, input: TimeEntryCorrectionInput) {
    // Form fields first: a missing request or reason reveals nothing about the record.
    if (!String(input.requestId ?? '').trim())
      throw new ValidationError('Correction request is required');
    if (!String(input.reason ?? '').trim()) throw new ValidationError('Correction reason is required');
    this.assertSupplierTimeEntryScope(principal, input.originalId);
    if (input.patch?.category !== undefined) {
      const category = canonicalSupplierTimeCategory(String(input.patch.category));
      if (!SUPPLIER_TIME_CATEGORIES.includes(category))
        throw new ValidationError('Choose a valid time category');
      input = { ...input, patch: { ...input.patch, category } };
    }
    return this.time.createCorrectionDraft(principal, input);
  }

  operationalReport(
    principal: Principal,
    input: { projectId?: string; from: string; to: string; supplierId?: string },
  ) {
    const profile = readSupplierProfile(this.sqlite, principal.userId);
    const rows =
      profile?.profile === 'external_technician'
        ? this.listTime(principal, input)
        : this.reportRows(principal, input);
    const project = input.projectId
      ? profile?.profile === 'external_technician'
        ? (this.sqlite
            .prepare(
              `SELECT p.id,p.name FROM project p JOIN project_member pm ON pm.project_id=p.id
                  WHERE p.id=? AND pm.user_id=? AND pm.status='active'
                    AND pm.starts_on<=? AND (pm.ends_on IS NULL OR pm.ends_on>=?)`,
            )
            .get(input.projectId, principal.userId, today(), today()) as ProjectScope | undefined)
        : (this.sqlite.prepare('SELECT id,name FROM project WHERE id=?').get(input.projectId) as
            | ProjectScope
            | undefined)
      : undefined;
    if (input.projectId && !project) {
      if (profile?.profile === 'external_technician')
        throw new AccessDeniedError('Project assignment access required');
      throw new ValidationError('Project not found');
    }
    const effectiveRows = (
      rows as Array<SupplierOperationalTimeRow & { isSuperseded?: number }>
    ).filter((row) => !row.isSuperseded);
    return {
      project: project ?? { id: 'all', name: 'All allowed projects' },
      from: input.from,
      to: input.to,
      rows: effectiveRows.map(
        ({ projectId: _projectId, projectName: _projectName, ...row }) => row,
      ),
      totalMinutes: effectiveRows.reduce(
        (total, row) =>
          total +
          (row.state === 'rejected' || row.state === 'void' || row.isSuperseded ? 0 : row.minutes),
        0,
      ),
    };
  }
}
