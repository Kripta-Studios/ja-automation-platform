import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AccessDeniedError,
  ConflictError,
  ValidationError,
  archiveClientContact,
  clientContactArchiveSupported,
  deleteForGoodPreview,
  deleteInvoiceForGood,
  previewInvoiceEmail,
  invoiceSendForm,
  listClientContactsByArchive,
  normalizeInvoiceTitle,
  queueInvoiceEmailToRecipients,
  restoreClientContact,
  setInvoiceDraftPresentation,
} from '@ja/database';
import { installB5TestDeploymentIdentity } from '../fixtures/b5-test-environment.js';
import { invoiceNumberingDirectories, setupInvoiceNumbering } from '../fixtures/invoice-numbering-fixture';

// R2 invoice title (plan 04 section 8), "Delete for good" router (13.4), contacts archive and
// the send form (9.2, 9.3).
const restores: (() => void)[] = [];
beforeEach(() => restores.push(installB5TestDeploymentIdentity()));
afterEach(() => {
  vi.useRealTimers();
  for (const directory of invoiceNumberingDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
  for (const restore of restores.splice(0).reverse()) restore();
});

type Row = Record<string, unknown>;

/** The schema part of the R2 migration this packet needs (reported for 0103). */
function applyContactArchiveSchema(sqlite: ReturnType<typeof setupInvoiceNumbering>['sqlite']) {
  sqlite.exec(`
ALTER TABLE client_contact ADD COLUMN archived_at TEXT;
DROP TRIGGER audit_action_registry_manifest_guard;
INSERT INTO audit_action_registry(contract_version,action,entity_type,actor_kind,owner_packet,data_classification) VALUES
 ('B5-R4','client_contact.archive','client_contact','user','OWNER_TIME','confidential'),
 ('B5-R4','client_contact.restore','client_contact','user','OWNER_TIME','confidential');
CREATE TRIGGER audit_action_registry_manifest_guard BEFORE INSERT ON audit_action_registry WHEN NOT EXISTS(
 SELECT 1 FROM audit_action_registry reviewed WHERE reviewed.contract_version=NEW.contract_version
 AND reviewed.action=NEW.action AND reviewed.entity_type=NEW.entity_type AND reviewed.actor_kind=NEW.actor_kind
 AND reviewed.owner_packet=NEW.owner_packet AND reviewed.data_classification=NEW.data_classification
)
BEGIN SELECT RAISE(ABORT,'audit action is not in the reviewed manifest'); END;`);
}

function setup() {
  const f = setupInvoiceNumbering('client_project_sequence');
  const p = f.project('001');
  const draft = () => f.repository.createInvoiceDraft(f.finance, p.ruleId, '2026-08-01', '2026-08-31');
  const row = (id: string) =>
    f.sqlite.prepare('SELECT state,version,invoice_number,snapshot_json FROM invoice WHERE id=?').get(id) as Row;
  const snapshot = (id: string) => JSON.parse(String(row(id).snapshot_json)) as Row;
  const issue = (id: string) => {
    f.repository.approveInvoiceDraft(f.finance, id);
    return f.repository.issueInvoice(f.finance, id, 'en');
  };
  return { ...f, p, draft, row, snapshot, issue };
}

describe('R2 invoice title (snapshot only)', () => {
  it('normalizes the typed text: trimmed, one line, 120 characters at most', () => {
    expect(normalizeInvoiceTitle('  Overhaul line 3, November ')).toEqual({ ok: true, title: 'Overhaul line 3, November' });
    expect(normalizeInvoiceTitle('')).toEqual({ ok: true, title: null });
    expect(normalizeInvoiceTitle('x'.repeat(120))).toMatchObject({ ok: true });
    expect(normalizeInvoiceTitle('x'.repeat(121))).toEqual({ ok: false, problem: 'too_long' });
    expect(normalizeInvoiceTitle('a\nb')).toEqual({ ok: false, problem: 'line_break' });
  });

  it('stores the title and recipients on the draft only, audited, and freezes them at issue', () => {
    const f = setup();
    const draft = f.draft();
    const version = Number(f.row(draft.id).version);
    const before = f.snapshot(draft.id);
    expect(before).not.toHaveProperty('invoiceTitle');
    const saved = setInvoiceDraftPresentation(f.sqlite, f.finance, draft.id, {
      expectedVersion: version,
      title: ' <b>Overhaul</b> line 3 ',
      recipients: { to: ['Clarissa@KHS.example'], cc: ['ops@khs.example', 'clarissa@khs.example'] },
    });
    expect(saved).toMatchObject({
      version: version + 1,
      title: '<b>Overhaul</b> line 3',
      recipients: { to: ['clarissa@khs.example'], cc: ['ops@khs.example'] },
      changed: true,
    });
    const after = f.snapshot(draft.id);
    // Only the two keys changed; nothing else in the snapshot moved.
    expect({ ...after, invoiceTitle: undefined, recipients: undefined }).toEqual({
      ...before,
      invoiceTitle: undefined,
      recipients: undefined,
    });
    const audit = f.sqlite
      .prepare("SELECT before_json,after_json FROM audit_event WHERE action='invoice.draft_details_update' AND entity_id=?")
      .all(draft.id) as Row[];
    expect(audit).toHaveLength(1);
    expect(JSON.parse(String(audit[0]!.after_json))).toMatchObject({ invoiceTitle: '<b>Overhaul</b> line 3' });

    expect(() =>
      setInvoiceDraftPresentation(f.sqlite, f.finance, draft.id, { expectedVersion: version + 1, title: 'x'.repeat(121) }),
    ).toThrow('Use 120 characters or fewer.');
    expect(() =>
      setInvoiceDraftPresentation(f.sqlite, f.finance, draft.id, { expectedVersion: version, title: 'Stale' }),
    ).toThrow(/changed in another session/u);

    f.issue(draft.id);
    expect(f.snapshot(draft.id)).toMatchObject({
      invoiceTitle: '<b>Overhaul</b> line 3',
      recipients: { to: ['clarissa@khs.example'], cc: ['ops@khs.example'] },
    });
    expect(() =>
      setInvoiceDraftPresentation(f.sqlite, f.finance, draft.id, {
        expectedVersion: Number(f.row(draft.id).version),
        title: 'Too late',
      }),
    ).toThrow(ConflictError);
  });

  it('issues an invoice without a title with no title key at all (empty = today)', () => {
    const f = setup();
    const draft = f.draft();
    setInvoiceDraftPresentation(f.sqlite, f.finance, draft.id, {
      expectedVersion: Number(f.row(draft.id).version),
      title: '   ',
    });
    f.issue(draft.id);
    const issued = f.snapshot(draft.id);
    expect(issued).not.toHaveProperty('invoiceTitle');
    expect(issued).not.toHaveProperty('recipients');
  });

  it('changes the title of an issued invoice as a new version with the same number ("Fix this invoice")', () => {
    const f = setup();
    const draft = f.draft();
    f.issue(draft.id);
    const before = f.row(draft.id);
    const saved = f.repository.correctIssuedInvoice(f.owner, draft.id, {
      expectedRevision: 1,
      field: 'invoiceTitle',
      value: 'Overhaul line 3',
    });
    expect(saved).toMatchObject({ revisionNumber: 2, invoiceNumber: before.invoice_number });
    expect((saved.snapshot as Row).invoiceTitle).toBe('Overhaul line 3');
    expect(f.row(draft.id)).toEqual(before);
    expect(() =>
      f.repository.correctIssuedInvoice(f.finance, draft.id, { expectedRevision: 2, field: 'invoiceTitle', value: 'x' }),
    ).toThrow(/Owner role required/u);
  });
});

describe('R2 delete for good', () => {
  it('deletes a draft through the draft discard and an issued invoice through the Owner purge only', () => {
    const f = setup();
    const draft = f.draft();
    expect(() => deleteForGoodPreview(f.sqlite, f.finance, draft.id)).toThrow(AccessDeniedError);
    expect(deleteForGoodPreview(f.sqlite, f.owner, draft.id)).toMatchObject({ mode: 'draft', state: 'draft' });
    expect(
      deleteInvoiceForGood(f.sqlite, f.owner, draft.id, {
        reason: 'Test draft',
        expectedVersion: Number(f.row(draft.id).version),
      }),
    ).toMatchObject({ mode: 'draft' });
    expect(f.row(draft.id)).toBeUndefined();

    const second = f.draft();
    const issued = f.issue(second.id);
    const preview = deleteForGoodPreview(f.sqlite, f.owner, second.id);
    if (preview.mode !== 'purge') throw new Error('purge plan expected');
    expect(preview.confirmation).toBe(issued.invoiceNumber);
    expect(preview.plan.freedNumbers).toContain(issued.invoiceNumber);
    expect(preview.blocked).toBeNull();
    expect(() =>
      deleteInvoiceForGood(f.sqlite, f.owner, second.id, {
        reason: 'Created to try the portal',
        confirmation: 'WRONG',
        fingerprint: preview.plan.fingerprint,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      deleteInvoiceForGood(f.sqlite, f.owner, second.id, { reason: 'Created to try the portal', confirmation: issued.invoiceNumber! }),
    ).toThrow(/Review what will be deleted/u);
    const deleted = deleteInvoiceForGood(f.sqlite, f.owner, second.id, {
      reason: 'Created to try the portal',
      confirmation: String(issued.invoiceNumber),
      fingerprint: preview.plan.fingerprint,
    });
    expect(deleted.mode).toBe('purge');
    expect(f.row(second.id)).toBeUndefined();
  });
});

describe('R2 delete for good with payments (owner decision 2026-12-04)', () => {
  it('stays possible, lists every payment in the preview and removes them in the same audited purge', () => {
    const f = setup();
    const draft = f.draft();
    const issued = f.issue(draft.id);
    const invoice = f.sqlite
      .prepare('SELECT issued_at,currency,CAST(total_minor AS TEXT) total FROM invoice WHERE id=?')
      .get(draft.id) as { issued_at: string; currency: string; total: string };
    // Received at the issue instant (a later one may be in the fixture's future).
    const firstAt = invoice.issued_at;
    const secondAt = invoice.issued_at;
    f.repository.recordPayment(f.finance, {
      invoiceId: draft.id,
      amountMinor: 250n,
      currency: invoice.currency,
      receivedAt: firstAt,
      reference: 'Recorded by mistake',
      idempotencyKey: 'r2-delete-paid-1',
    });
    f.repository.recordPayment(f.finance, {
      invoiceId: draft.id,
      amountMinor: 100n,
      currency: invoice.currency,
      receivedAt: secondAt,
      reference: 'Second transfer',
      idempotencyKey: 'r2-delete-paid-2',
    });
    const preview = deleteForGoodPreview(f.sqlite, f.owner, draft.id);
    if (preview.mode !== 'purge') throw new Error('purge plan expected');
    // Not blocked: the confirmation shows the payments instead (count, amounts, dates).
    expect(preview.blocked).toBeNull();
    expect(preview.payments).toBe(2);
    expect(preview.plan.payments).toMatchObject({ count: 2, totalMinor: '350' });
    expect(preview.paymentLines.map((line) => [line.amountMinor, line.currency, line.receivedAt, line.reference])).toEqual([
      ['250', invoice.currency, firstAt, 'Recorded by mistake'],
      ['100', invoice.currency, secondAt, 'Second transfer'],
    ]);
    expect(preview.paymentLines.every((line) => line.invoiceNumber === issued.invoiceNumber && line.reversedMinor === '0')).toBe(
      true,
    );
    // The typed invoice number is still required.
    expect(() =>
      deleteInvoiceForGood(f.sqlite, f.owner, draft.id, {
        reason: 'Payment recorded by mistake',
        confirmation: 'WRONG',
        fingerprint: preview.plan.fingerprint,
      }),
    ).toThrow(ValidationError);
    expect(f.sqlite.prepare('SELECT COUNT(*) n FROM payment WHERE invoice_id=?').get(draft.id)).toEqual({ n: 2 });
    const deleted = deleteInvoiceForGood(f.sqlite, f.owner, draft.id, {
      reason: 'Payment recorded by mistake',
      confirmation: String(issued.invoiceNumber),
      fingerprint: preview.plan.fingerprint,
    });
    expect(deleted.mode).toBe('purge');
    expect(f.row(draft.id)).toBeUndefined();
    expect(f.sqlite.prepare('SELECT COUNT(*) n FROM payment WHERE invoice_id=?').get(draft.id)).toEqual({ n: 0 });
    // Same audit as the existing purge, with the payments it removed.
    const audit = f.sqlite
      .prepare("SELECT action,details_json FROM audit_event WHERE entity_id=? AND action LIKE 'owner.test_data%' ORDER BY rowid DESC LIMIT 1")
      .get(draft.id) as { action: string; details_json: string } | undefined;
    expect(audit).toBeDefined();
    expect(JSON.parse(audit!.details_json)).toMatchObject({ payments: { count: 2, totalMinor: '350' } });
  });
});

describe('R2 contacts archive and send form', () => {
  it('refuses to archive before the R2 schema and never deletes the row after it', () => {
    const f = setup();
    const contact = f.repository.createClientContact(f.owner, {
      clientId: f.client.id,
      name: 'Clarissa',
      email: 'clarissa@khs.example',
      isBillingContact: true,
      isPrimary: true,
    });
    expect(clientContactArchiveSupported(f.sqlite)).toBe(false);
    expect(() => archiveClientContact(f.sqlite, f.owner, contact.id)).toThrow(ConflictError);

    applyContactArchiveSchema(f.sqlite);
    const archived = archiveClientContact(f.sqlite, f.owner, contact.id);
    expect(archived).toMatchObject({ archived: true, contact: { isBillingContact: false, isPrimary: false } });
    expect(f.sqlite.prepare('SELECT COUNT(*) n FROM client_contact WHERE id=?').get(contact.id)).toEqual({ n: 1 });
    expect((f.repository.listClientContacts(f.owner, f.client.id) as Row[]).map((row) => row.id)).not.toContain(contact.id);
    expect((f.repository.listAllClientContacts(f.owner) as Row[]).map((row) => row.id)).not.toContain(contact.id);
    expect(listClientContactsByArchive(f.sqlite, f.owner, f.client.id, { archived: true })).toMatchObject({
      archivedCount: 1,
      contacts: [{ id: contact.id, name: 'Clarissa' }],
    });
    const audit = f.sqlite
      .prepare("SELECT before_json FROM audit_event WHERE action='client_contact.archive' AND entity_id=?")
      .get(contact.id) as Row;
    expect(JSON.parse(String(audit.before_json))).toMatchObject({ name: 'Clarissa', is_billing_contact: 1, is_primary: 1 });

    const restored = restoreClientContact(f.sqlite, f.owner, contact.id);
    expect(restored).toMatchObject({ restored: true, contact: { archivedAt: null, isBillingContact: true, isPrimary: true } });
    expect((f.repository.listClientContacts(f.owner, f.client.id) as Row[]).map((row) => row.id)).toContain(contact.id);
    expect(
      f.sqlite.prepare("SELECT COUNT(*) n FROM audit_event WHERE action='client_contact.restore' AND entity_id=?").get(contact.id),
    ).toEqual({ n: 1 });
  });

  it('prefills Send to in the plan order, never offers an archived contact and queues To and CC in one step', () => {
    const f = setup();
    applyContactArchiveSchema(f.sqlite);
    const clarissa = f.repository.createClientContact(f.owner, {
      clientId: f.client.id,
      name: 'Clarissa',
      email: 'clarissa@khs.example',
    });
    const old = f.repository.createClientContact(f.owner, { clientId: f.client.id, name: 'Old', email: 'old@khs.example' });
    archiveClientContact(f.sqlite, f.owner, old.id);
    f.sqlite.prepare('UPDATE billing_rule SET billing_contact_id=? WHERE id=?').run(clarissa.id, f.p.ruleId);
    const draft = f.draft();
    f.issue(draft.id);

    const form = invoiceSendForm(f.sqlite, f.finance, draft.id);
    expect(form.to).toEqual([{ email: 'clarissa@khs.example', name: 'Clarissa', source: 'billing_contact' }]);
    expect(form.contacts.map((contact) => contact.email)).toEqual(['clarissa@khs.example']);
    expect(form.ownCopyAddress).toBe('finance@example.com');

    // Archived billing contact: the client billing e-mail is the fallback.
    archiveClientContact(f.sqlite, f.owner, clarissa.id);
    expect(invoiceSendForm(f.sqlite, f.finance, draft.id).to).toEqual([
      { email: 'billing@impc.example', name: null, source: 'client' },
    ]);
    restoreClientContact(f.sqlite, f.owner, clarissa.id);

    expect(() =>
      queueInvoiceEmailToRecipients(f.sqlite, f.finance, { invoiceId: draft.id, to: [], emailConfirmed: true }),
    ).toThrow('Add at least one person.');
    expect(() =>
      queueInvoiceEmailToRecipients(f.sqlite, f.finance, {
        invoiceId: draft.id,
        to: ['a@x.example', 'b@x.example', 'c@x.example', 'd@x.example', 'e@x.example', 'f@x.example'],
        emailConfirmed: true,
      }),
    ).toThrow(/at most 5/u);

    // A ready, verified PDF (corrected version) so the deliveries can be queued.
    const previousRoot = process.env.JA_DOCUMENT_ROOT;
    const root = join(f.directory, 'documents');
    process.env.JA_DOCUMENT_ROOT = root;
    try {
      f.repository.correctIssuedInvoice(f.owner, draft.id, { expectedRevision: 1, field: 'invoiceTitle', value: 'November' });
      const bytes = Buffer.from('%PDF-1.4\nr2 send\n%%EOF\n');
      const key = `invoices/${draft.id}/versions/v2-test.pdf`;
      mkdirSync(join(root, 'invoices', draft.id, 'versions'), { recursive: true });
      writeFileSync(join(root, key), bytes);
      f.repository.recordInvoiceRevisionPdf(f.owner, draft.id, 2, {
        storageKey: key,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        byteLength: bytes.byteLength,
      });
      const lists = { to: ['clarissa@khs.example'], cc: ['ops@khs.example'], copyMe: true };
      // Owner rule 2026-12-04: the dialog first shows subject, text, attachment and every
      // address; nothing is queued by the preview.
      const preview = previewInvoiceEmail(f.sqlite, f.finance, { invoiceId: draft.id, ...lists });
      expect(preview).toMatchObject({
        to: ['clarissa@khs.example'],
        cc: ['ops@khs.example', 'finance@example.com'],
        separateDeliveries: true,
        revisionNumber: 2,
      });
      expect(preview.subject).toMatch(/^J&A Automation corrected invoice /u);
      expect(preview.body).toContain('(version 2)');
      expect(preview.attachments).toEqual([
        { filename: expect.stringMatching(/\.pdf$/u), byteLength: bytes.byteLength, sha256: expect.any(String) },
      ]);
      expect(preview.fingerprint).toMatch(/^[0-9a-f]{64}$/u);
      const queuedCount = () =>
        f.sqlite.prepare("SELECT COUNT(*) n FROM outbox_event WHERE topic='invoice.email.requested'").get();
      expect(queuedCount()).toEqual({ n: 0 });
      // Without the dialog's fingerprint, with another one, or with other recipients: refused.
      expect(() =>
        queueInvoiceEmailToRecipients(f.sqlite, f.finance, { invoiceId: draft.id, ...lists, emailConfirmed: true }),
      ).toThrow(/confirmation required/u);
      expect(() =>
        queueInvoiceEmailToRecipients(f.sqlite, f.finance, {
          invoiceId: draft.id,
          ...lists,
          emailConfirmed: true,
          emailFingerprint: 'b'.repeat(64),
        }),
      ).toThrow(/changed after it was previewed/u);
      expect(() =>
        queueInvoiceEmailToRecipients(f.sqlite, f.finance, {
          invoiceId: draft.id,
          ...lists,
          cc: [],
          emailConfirmed: true,
          emailFingerprint: preview.fingerprint,
        }),
      ).toThrow(/changed after it was previewed/u);
      expect(() =>
        queueInvoiceEmailToRecipients(f.sqlite, f.finance, {
          invoiceId: draft.id,
          ...lists,
          emailFingerprint: preview.fingerprint,
        }),
      ).toThrow(/confirmation required/u);
      expect(queuedCount()).toEqual({ n: 0 });
      const sent = queueInvoiceEmailToRecipients(f.sqlite, f.finance, {
        invoiceId: draft.id,
        ...lists,
        emailConfirmed: true,
        emailFingerprint: preview.fingerprint,
      });
      expect(sent.firstName).toBe('Clarissa');
      expect(sent.more).toBe(2);
      expect(sent.deliveries.map((delivery) => [delivery.recipient, delivery.kind, delivery.status])).toEqual([
        ['clarissa@khs.example', 'to', 'queued'],
        ['ops@khs.example', 'cc', 'queued'],
        ['finance@example.com', 'cc', 'queued'],
      ]);
      // The audit keeps what was accepted in the dialog.
      const audit = f.sqlite
        .prepare("SELECT details_json FROM audit_event WHERE action='invoice.send' AND entity_id=? ORDER BY rowid LIMIT 1")
        .get(draft.id) as { details_json: string };
      expect(JSON.parse(audit.details_json)).toMatchObject({
        emailConfirmed: true,
        confirmedPreviewFingerprint: preview.fingerprint,
        subject: preview.subject,
        attachment: preview.attachments[0]!.filename,
        recipientKind: 'to',
      });
      // Same request again: de-duplicated per address, nothing new queued.
      queueInvoiceEmailToRecipients(f.sqlite, f.finance, {
        invoiceId: draft.id,
        ...lists,
        emailConfirmed: true,
        emailFingerprint: preview.fingerprint,
      });
      expect(
        f.sqlite.prepare("SELECT COUNT(*) n FROM outbox_event WHERE topic='invoice.email.requested'").get(),
      ).toEqual({ n: 3 });
      expect(invoiceSendForm(f.sqlite, f.finance, draft.id).alreadySentTo).toHaveLength(3);
      // Each delivery carries the single-address preview the mail worker recomputes before SMTP.
      for (const row of f.sqlite
        .prepare("SELECT payload_json FROM outbox_event WHERE topic='invoice.email.requested'")
        .all() as Array<{ payload_json: string }>) {
        const payload = JSON.parse(row.payload_json);
        expect(payload).toMatchObject({ emailConfirmed: true, confirmedPreviewFingerprint: preview.fingerprint });
        expect(payload.emailFingerprint).toBe(
          previewInvoiceEmail(f.sqlite, f.finance, { invoiceId: draft.id, recipient: payload.recipient }).fingerprint,
        );
      }
    } finally {
      if (previousRoot === undefined) delete process.env.JA_DOCUMENT_ROOT;
      else process.env.JA_DOCUMENT_ROOT = previousRoot;
    }
  });
});
