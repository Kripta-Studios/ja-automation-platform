import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AccessDeniedError,
  ConflictError,
  PortalRepository,
  V3Repository,
  ValidationError,
  createDatabase,
} from '@ja/database';
import { archiveClientContact, invoiceSendForm } from '../../packages/database/src/domains/invoices/invoice-contacts.ts';
import type { Principal } from '@ja/domain';
import { projectInputSchema } from '@ja/schemas';
import { invoiceDocumentHtml } from '@ja/reporting';
import { invoiceDocumentSnapshot } from '../../apps/portal/src/lib/server/invoice-draft-preview.ts';
import { stepUpB5Principal } from '../fixtures/b5-lifecycle-security-fixture.ts';
import { installB5TestDeploymentIdentity } from '../fixtures/b5-test-environment.js';

/**
 * R3 offices (plan 04-invoicing section 10): a client has several offices; contacts and the
 * project point to one; a draft is billed to the project office unless it chooses another; the
 * office and the recipients are frozen at issue and never change afterwards.
 */
const directories: string[] = [];
const restores: (() => void)[] = [];
beforeEach(() => restores.push(installB5TestDeploymentIdentity()));
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  for (const restore of restores.splice(0).reverse()) restore();
});

function seedUser(sqlite: ReturnType<typeof createDatabase>['sqlite'], id: string, role: string) {
  const now = new Date().toISOString();
  sqlite
    .prepare(
      'INSERT INTO user(id,name,email,role,status,email_verified,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
    )
    .run(
      id,
      id,
      role === 'owner_admin' ? 'antonny.luty@j-aautomation.com' : `${id}@example.com`,
      role,
      'active',
      1,
      now,
      now,
    );
}

function setup() {
  const directory = mkdtempSync(join(tmpdir(), 'ja-client-offices-'));
  directories.push(directory);
  const { sqlite } = createDatabase(join(directory, 'app.db'));
  const repository = new PortalRepository(sqlite);
  const v3 = new V3Repository(sqlite);
  seedUser(sqlite, 'owner', 'owner_admin');
  seedUser(sqlite, 'finance', 'finance_admin');
  seedUser(sqlite, 'worker', 'worker');
  const sessionTime = new Date().toISOString();
  sqlite
    .prepare(
      'INSERT INTO session(id,token,user_id,expires_at,created_at,updated_at,step_up_at) VALUES(?,?,?,?,?,?,?)',
    )
    .run(
      'offices-finance',
      'offices-finance-token',
      'finance',
      new Date(Date.now() + 3_600_000).toISOString(),
      sessionTime,
      sessionTime,
      sessionTime,
    );
  const owner: Principal = { userId: 'owner', role: 'owner_admin', projectIds: new Set() };
  const finance: Principal = {
    userId: 'finance',
    role: 'finance_admin',
    projectIds: new Set(),
    sessionId: 'offices-finance',
  };
  const worker: Principal = { userId: 'worker', role: 'worker', projectIds: new Set() };
  const client = repository.createClient(owner, {
    legalName: 'KHS GmbH',
    displayName: 'KHS',
    currency: 'USD',
    timezone: 'UTC',
    billingEmail: 'ap@khs.example',
    billingAddress: 'KHS head office, Dortmund',
    taxId: 'DE123',
  });
  const other = repository.createClient(owner, {
    legalName: 'Other Client',
    displayName: 'Other',
    currency: 'USD',
    timezone: 'UTC',
    billingEmail: 'ap@other.example',
    billingAddress: 'Other address',
  });
  const entity = repository.createLegalEntity(owner, {
    code: 'OFF',
    legalName: 'Offices Entity',
    currency: 'USD',
    billingAddress: 'Configured address',
    companyIdentifiers: 'Configured identifiers',
  });
  const revision = v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Offices Entity',
    taxIdentifier: 'ESOFFICES001',
    addressLine1: 'Configured address',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'USD',
    timezone: 'UTC',
    reason: 'Offices fixture issuer',
    idempotencyKey: 'offices:legal-entity-revision',
  });
  repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: 'OFF',
    digits: 6,
    effectiveFrom: '2026-01-01',
    accountantApprovedAt: '2026-01-01T00:00:00.000Z',
  });
  const tax = repository.createTaxProfile(finance, {
    name: 'No tax',
    currency: 'USD',
    effectiveFrom: '2026-01-01',
    components: [{ name: 'No tax', basisPoints: 0 }],
  });
  let projects = 0;
  const project = (input: { clientOfficeId?: string | null; billingContactId?: string } = {}) => {
    projects += 1;
    const created = repository.createProject(owner, {
      costCenterCode: `QA-OFFICES-${projects}`,
      clientId: client.id,
      name: `Offices project ${projects}`,
      timezone: 'UTC',
      currency: 'USD',
      billingModel: 'all_in',
      fixedPriceMinor: 10_000n,
      ...(input.clientOfficeId !== undefined ? { clientOfficeId: input.clientOfficeId } : {}),
    });
    v3.assignCanonicalLegalEntityToProject(finance, {
      projectId: created.id,
      legalEntityRevisionId: revision.revisionId,
      effectiveFrom: '2026-01-01',
      reason: 'Offices fixture assignment',
      idempotencyKey: `offices:assignment:${projects}`,
    });
    const rule = repository.createBillingRule(finance, {
      projectId: created.id,
      legalEntityId: entity.id,
      streamType: 'labor',
      cadenceType: 'custom',
      taxProfileId: tax.id,
      currency: 'USD',
      effectiveFrom: '2026-01-01',
      ...(input.billingContactId ? { billingContactId: input.billingContactId } : {}),
    });
    return { id: created.id, ruleId: rule.id };
  };
  const draft = (ruleId: string) =>
    repository.createInvoiceDraft(finance, ruleId, '2026-08-01', '2026-08-31').id;
  const snapshotOf = (invoiceId: string) =>
    JSON.parse(
      (
        sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(invoiceId) as {
          snapshot_json: string;
        }
      ).snapshot_json,
    ) as Record<string, unknown>;
  return { sqlite, repository, owner, finance, worker, client, other, project, draft, snapshotOf };
}

describe('client offices', () => {
  it('creates projects with an optional office from the posted form and rejects mismatched offices atomically', () => {
    const f = setup();
    const office = f.repository.saveClientOffice(f.owner, {
      clientId: f.client.id, name: 'Regional office', billingAddress: 'North Street',
    });
    const fields = {
      clientId: f.client.id, costCenterCode: 'QA-OFFICE', name: 'Project with office',
      timezone: 'UTC', billingModel: 'tm', currency: 'USD',
    };
    const create = (clientId: string, clientOfficeId?: string) =>
      f.repository.createProject(f.owner, projectInputSchema.parse({ ...fields, clientId, clientOfficeId }));
    const officeOf = (id: string) => f.sqlite.prepare('SELECT client_office_id FROM project WHERE id=?').get(id);
    expect(officeOf(create(f.client.id, office.id).id)).toEqual({ client_office_id: office.id });
    expect(officeOf(create(f.client.id, '').id)).toEqual({ client_office_id: null });
    expect(officeOf(create(f.client.id).id)).toEqual({ client_office_id: null });
    const count = () => f.sqlite.prepare('SELECT count(*) AS total FROM project').get();
    const before = count();
    expect(() => create(f.other.id, office.id)).toThrow(/belong/);
    f.repository.archiveClientOffice(f.owner, office.id);
    expect(() => create(f.client.id, office.id)).toThrow(/archived/);
    expect(count()).toEqual(before);
    f.sqlite.close();
  }, 180_000);

  it('creates, edits, archives (never deletes) and restores offices', () => {
    const f = setup();
    const clarissa = f.repository.createClientContact(f.owner, {
      clientId: f.client.id,
      name: 'Clarissa',
      email: 'Clarissa@KHS.example',
    });
    const office = f.repository.saveClientOffice(f.owner, {
      clientId: f.client.id,
      name: 'Middle East',
      billingAddress: 'KHS Middle East, Dubai',
      taxId: 'AE-TRN-1',
      defaultContactId: clarissa.id,
    });
    expect(office).toMatchObject({ version: 1, created: true });
    // The contact moves under her office.
    f.repository.updateClientContact(f.owner, clarissa.id, { officeId: office.id });
    expect(
      (f.repository.listClientContacts(f.owner, f.client.id) as Array<Record<string, unknown>>).find(
        (row) => row.id === clarissa.id,
      )?.office_id,
    ).toBe(office.id);

    expect(() =>
      f.repository.saveClientOffice(f.owner, {
        clientId: f.client.id,
        name: ' middle east ',
        billingAddress: 'Duplicate',
      }),
    ).toThrow(ConflictError);
    expect(() =>
      f.repository.saveClientOffice(f.worker, {
        clientId: f.client.id,
        name: 'Brazil',
        billingAddress: 'São Paulo',
      }),
    ).toThrow(AccessDeniedError);
    // A contact of another client can never be an office's main contact (code and trigger).
    const stranger = f.repository.createClientContact(f.owner, {
      clientId: f.other.id,
      name: 'Stranger',
      email: 'x@other.example',
    });
    expect(() =>
      f.repository.saveClientOffice(f.owner, {
        clientId: f.client.id,
        name: 'Brazil',
        billingAddress: 'São Paulo',
        defaultContactId: stranger.id,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      f.sqlite.prepare('UPDATE client_office SET default_contact_id=? WHERE id=?').run(stranger.id, office.id),
    ).toThrow(/office contact must belong/);
    expect(() =>
      f.repository.updateClientContact(f.owner, stranger.id, { officeId: office.id }),
    ).toThrow(ValidationError);

    const edited = f.repository.saveClientOffice(f.owner, {
      clientId: f.client.id,
      officeId: office.id,
      expectedVersion: 1,
      name: 'Middle East (Dubai)',
      billingAddress: 'KHS Middle East, Dubai, UAE',
      taxId: 'AE-TRN-1',
      defaultContactId: clarissa.id,
    });
    expect(edited).toEqual({ id: office.id, version: 2, created: false });
    expect(() =>
      f.repository.saveClientOffice(f.owner, {
        clientId: f.client.id,
        officeId: office.id,
        expectedVersion: 1,
        name: 'Stale',
        billingAddress: 'Stale',
      }),
    ).toThrow(ConflictError);

    f.repository.archiveClientOffice(f.owner, office.id);
    expect(f.repository.listClientOffices(f.owner, f.client.id)).toEqual([]);
    expect(
      f.repository.listClientOffices(f.owner, f.client.id, { includeArchived: true })[0],
    ).toMatchObject({ id: office.id, name: 'Middle East (Dubai)', default_contact_name: 'Clarissa' });
    // Archived: not offered for new projects, cannot be edited, cannot be deleted at all.
    expect(() => f.project({ clientOfficeId: office.id })).toThrow(/archived/);
    expect(() =>
      f.repository.saveClientOffice(f.owner, {
        clientId: f.client.id,
        officeId: office.id,
        name: 'X',
        billingAddress: 'Y',
      }),
    ).toThrow(ConflictError);
    expect(() => f.sqlite.prepare('DELETE FROM client_office WHERE id=?').run(office.id)).toThrow(
      /client office history retained/,
    );

    f.repository.restoreClientOffice(f.owner, office.id);
    expect(f.repository.listClientOffices(f.owner, f.client.id).map((row) => row.id)).toEqual([
      office.id,
    ]);
    const actions = (
      f.sqlite
        .prepare("SELECT action FROM audit_event WHERE entity_type='client_office' ORDER BY rowid")
        .all() as Array<{ action: string }>
    ).map((row) => row.action);
    expect(actions).toEqual([
      'client_office.create',
      'client_office.update',
      'client_office.archive',
      'client_office.restore',
    ]);
  }, 180_000);

  it('bills a draft to the project office and its main contact, most specific first', () => {
    const f = setup();
    const clarissa = f.repository.createClientContact(f.owner, {
      clientId: f.client.id,
      name: 'Clarissa',
      email: 'clarissa@khs.example',
    });
    const middleEast = f.repository.saveClientOffice(f.owner, {
      clientId: f.client.id,
      name: 'Middle East',
      billingAddress: 'KHS Middle East, Dubai',
      taxId: 'AE-TRN-1',
      defaultContactId: clarissa.id,
    });
    const brazil = f.repository.saveClientOffice(f.owner, {
      clientId: f.client.id,
      name: 'Brazil',
      billingAddress: 'KHS Brasil, São Paulo',
    });
    const joao = f.repository.createClientContact(f.owner, {
      clientId: f.client.id,
      name: 'João',
      email: 'joao@khs.example',
      officeId: brazil.id,
    });

    // 4. Client level: no office anywhere = today's behaviour.
    const plain = f.project();
    const plainDraft = f.draft(plain.ruleId);
    const plainPreview = f.repository.invoicePreview(f.finance, plainDraft).invoice as Record<string, unknown>;
    expect(plainPreview.client_billing_address).toBe('KHS head office, Dortmund');
    expect(plainPreview.bill_to).toMatchObject({
      officeId: null,
      officeSource: 'none',
      recipients: { to: ['ap@khs.example'], cc: [] },
      recipientsSource: 'client',
    });

    // 3. Office level: the project points to Middle East.
    const me = f.project({ clientOfficeId: middleEast.id });
    const meDraft = f.draft(me.ruleId);
    expect(invoiceSendForm(f.sqlite, f.finance, meDraft).to).toMatchObject([{ email: 'clarissa@khs.example', source: 'office' }]);
    let preview = f.repository.invoicePreview(f.finance, meDraft).invoice as Record<string, unknown>;
    expect(preview.client_billing_address).toBe('KHS Middle East, Dubai');
    expect(preview.client_tax_id).toBe('AE-TRN-1');
    expect(preview.client_legal_name).toBe('KHS GmbH');
    expect(preview.bill_to).toMatchObject({
      officeId: middleEast.id,
      officeName: 'Middle East',
      officeSource: 'project',
      recipients: { to: ['clarissa@khs.example'], cc: [] },
      recipientNames: ['Clarissa'],
      recipientsSource: 'office',
    });

    // An office without a main contact falls back to its own contacts.
    const br = f.project({ clientOfficeId: brazil.id });
    expect(f.repository.invoiceBillTo(f.finance, f.draft(br.ruleId))).toMatchObject({
      recipients: { to: ['joao@khs.example'] },
      recipientsSource: 'office',
    });

    // 2. Project level: the billing contact of the stream wins over the office contact.
    const withContact = f.project({ clientOfficeId: middleEast.id, billingContactId: joao.id });
    expect(f.repository.invoiceBillTo(f.finance, f.draft(withContact.ruleId))).toMatchObject({
      officeName: 'Middle East',
      recipients: { to: ['joao@khs.example'] },
      recipientsSource: 'project',
    });

    // 1. This invoice: another office (its people follow), then explicit recipients, then none.
    let billTo = f.repository.setInvoiceDraftBillTo(f.finance, meDraft, {
      office: { officeId: brazil.id },
    }).billTo;
    expect(billTo).toMatchObject({
      officeName: 'Brazil',
      officeSource: 'invoice',
      recipients: { to: ['joao@khs.example'] },
    });
    preview = f.repository.invoicePreview(f.finance, meDraft).invoice as Record<string, unknown>;
    expect(preview.client_billing_address).toBe('KHS Brasil, São Paulo');
    // The inline address edit of the draft still wins over the office address.
    billTo = f.repository.setInvoiceDraftBillTo(f.finance, meDraft, {
      recipients: { to: ['Clarissa@khs.example', 'new.person@khs.example'] },
    }).billTo;
    expect(billTo).toMatchObject({
      recipients: { to: ['clarissa@khs.example', 'new.person@khs.example'], cc: [] },
      recipientNames: ['Clarissa', 'new.person@khs.example'],
      recipientsSource: 'invoice',
    });
    billTo = f.repository.setInvoiceDraftBillTo(f.finance, meDraft, { recipients: { to: [] } }).billTo;
    expect(billTo).toMatchObject({ recipients: { to: [], cc: [] }, recipientsSource: 'invoice' });
    expect(invoiceSendForm(f.sqlite, f.finance, meDraft).to).toEqual([]);
    billTo = f.repository.setInvoiceDraftBillTo(f.finance, meDraft, {
      office: { officeId: null },
      recipients: 'default',
    }).billTo;
    expect(billTo).toMatchObject({ officeId: null, recipients: { to: ['ap@khs.example'] } });
    billTo = f.repository.setInvoiceDraftBillTo(f.finance, meDraft, { office: 'default' }).billTo;
    expect(billTo).toMatchObject({ officeId: middleEast.id, officeSource: 'project' });
    archiveClientContact(f.sqlite, stepUpB5Principal(f.sqlite, f.owner, 'office-contact-archive'), clarissa.id);
    expect(invoiceSendForm(f.sqlite, f.finance, meDraft).to).toMatchObject([{ email: 'ap@khs.example', source: 'client' }]);

    expect(() =>
      f.repository.setInvoiceDraftBillTo(f.finance, meDraft, { recipients: { to: ['not-an-email'] } }),
    ).toThrow(ValidationError);
    const foreign = f.repository.saveClientOffice(f.owner, {
      clientId: f.other.id,
      name: 'Elsewhere',
      billingAddress: 'Elsewhere',
    });
    expect(() =>
      f.repository.setInvoiceDraftBillTo(f.finance, meDraft, { office: { officeId: foreign.id } }),
    ).toThrow(ValidationError);
    expect(() =>
      f.repository.setInvoiceDraftBillTo(f.worker, meDraft, { office: 'default' }),
    ).toThrow(AccessDeniedError);
    // Project settings: the office is changed on the project (same client only).
    f.repository.updateProject(f.owner, { projectId: plain.id, clientOfficeId: brazil.id });
    expect(f.repository.invoiceBillTo(f.finance, plainDraft)).toMatchObject({ officeName: 'Brazil' });
    expect(() =>
      f.repository.updateProject(f.owner, { projectId: plain.id, clientOfficeId: foreign.id }),
    ).toThrow(ValidationError);
    expect(() =>
      f.sqlite.prepare('UPDATE project SET client_office_id=? WHERE id=?').run(foreign.id, plain.id),
    ).toThrow(/project office must belong/);
  }, 180_000);

  it('freezes the office and the recipients at issue; later office edits change nothing', () => {
    const f = setup();
    const clarissa = f.repository.createClientContact(f.owner, {
      clientId: f.client.id,
      name: 'Clarissa',
      email: 'clarissa@khs.example',
    });
    const office = f.repository.saveClientOffice(f.owner, {
      clientId: f.client.id,
      name: 'Middle East',
      billingAddress: 'KHS Middle East, Dubai',
      taxId: 'AE-TRN-1',
      defaultContactId: clarissa.id,
    });
    const project = f.project({ clientOfficeId: office.id });
    const invoiceId = f.draft(project.ruleId);
    f.repository.setInvoiceDraftBillTo(f.finance, invoiceId, {
      recipients: { to: ['clarissa@khs.example'], cc: ['controller@khs.example'] },
    });
    // A rebuilt draft keeps its own bill-to choice.
    const version = (
      f.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(invoiceId) as { version: number }
    ).version;
    const invoiceId2 = f.repository.refreshInvoiceDraft(f.finance, invoiceId, version).id;
    expect(f.snapshotOf(invoiceId2).recipients).toEqual({
      to: ['clarissa@khs.example'],
      cc: ['controller@khs.example'],
    });
    const issuedId = invoiceId2;
    f.repository.approveInvoiceDraft(f.finance, issuedId);
    f.repository.issueInvoice(f.finance, issuedId);

    const issued = f.snapshotOf(issuedId);
    expect(issued.billTo).toEqual({
      officeId: office.id,
      officeName: 'Middle East',
      address: 'KHS Middle East, Dubai',
      taxId: 'AE-TRN-1',
    });
    expect(issued.recipients).toEqual({
      to: ['clarissa@khs.example'],
      cc: ['controller@khs.example'],
    });
    expect(issued.client).toMatchObject({
      legalName: 'KHS GmbH',
      billingAddress: 'KHS Middle East, Dubai',
      taxId: 'AE-TRN-1',
    });
    const row = () =>
      f.sqlite
        .prepare('SELECT snapshot_json,calculation_hash FROM invoice WHERE id=?')
        .get(issuedId) as Record<string, unknown>;
    const before = row();
    const html = () => {
      const preview = f.repository.invoicePreview(f.finance, issuedId);
      return invoiceDocumentHtml(invoiceDocumentSnapshot(preview as never, 'en'));
    };
    const htmlBefore = html();
    expect(htmlBefore).toContain('Middle East');
    expect(htmlBefore).toContain('KHS Middle East, Dubai');
    // The issued snapshot itself renders the same office (this is what the PDF job prints).
    expect(invoiceDocumentHtml({ ...issued, state: 'issued' } as never)).toContain(
      'data-invoice-bill-to-office>Middle East<',
    );

    // Rename, re-address, change the main contact, archive: the issued invoice never moves.
    f.repository.saveClientOffice(f.owner, {
      clientId: f.client.id,
      officeId: office.id,
      name: 'Gulf',
      billingAddress: 'Somewhere else entirely',
      taxId: 'CHANGED',
    });
    f.repository.archiveClientOffice(f.owner, office.id);
    f.repository.updateClient(f.owner, f.client.id, { billingAddress: 'Moved HQ' }, 1);
    expect(row()).toEqual(before);
    expect(html()).toBe(htmlBefore);
    expect(invoiceSendForm(f.sqlite, f.finance, issuedId).cc).toMatchObject([
      { email: 'controller@khs.example', source: 'invoice' },
      { email: 'antonny.luty@j-aautomation.com', source: 'owner_copy' },
    ]);
    expect(() => f.repository.setInvoiceDraftBillTo(f.finance, issuedId, { office: 'default' })).toThrow(
      ConflictError,
    );
  }, 180_000);

  it('keeps invoices of clients without offices exactly as before (no billTo key)', () => {
    const f = setup();
    const project = f.project();
    const invoiceId = f.draft(project.ruleId);
    f.repository.approveInvoiceDraft(f.finance, invoiceId);
    f.repository.issueInvoice(f.finance, invoiceId);
    const issued = f.snapshotOf(invoiceId);
    expect(issued).not.toHaveProperty('billTo');
    expect(issued).not.toHaveProperty('recipients');
    expect((issued.client as Record<string, unknown>).billingAddress).toBe('KHS head office, Dortmund');
    expect(invoiceDocumentHtml({ ...issued, state: 'issued' } as never)).not.toContain(
      'data-invoice-bill-to-office',
    );
  }, 180_000);
});
