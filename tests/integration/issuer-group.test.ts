import { afterEach, describe, expect, it } from 'vitest';
import { AccessDeniedError, ConflictError, ensureIssuerReady } from '@ja/database';
import { readIssuerDocumentSettings } from '../../packages/database/src/domains/billing/issuer-document-settings.ts';
import { recordAuditEvent } from '../../packages/database/src/core/audit.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/**
 * Plan 04-invoicing.md 1.4 (R3): one company, several currencies on screen. The group is
 * explicit (`legal_entity.issuer_group_id`), audited as `legal_entity.group_set`, and never
 * derived from the company name.
 */
const opened: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  for (const fixture of opened.splice(0)) closeB5LifecycleSecurityFixture(fixture);
});

function setup() {
  const base = createB5LifecycleSecurityFixture();
  opened.push(base);
  const owner = stepUpB5Principal(base.sqlite, base.owner, 'issuer-group');
  const finance = stepUpB5Principal(base.sqlite, base.finance, 'issuer-group');
  const usd = base.repository.createLegalEntity(owner, {
    code: 'JA-TEST',
    legalName: 'J&A Test Holdings LLC',
    currency: 'USD',
    billingAddress: '1 Main Street, Houston TX',
  });
  const group = (id: string) =>
    (
      base.sqlite.prepare('SELECT issuer_group_id g FROM legal_entity WHERE id=?').get(id) as {
        g: string | null;
      }
    ).g;
  const groupAudits = (id: string) =>
    (
      base.sqlite
        .prepare(
          `SELECT details_json FROM audit_event WHERE action='legal_entity.group_set'
             AND entity_type='legal_entity' AND entity_id=? ORDER BY occurred_at,rowid`,
        )
        .all(id) as Array<{ details_json: string }>
    ).map((row) => JSON.parse(row.details_json) as Record<string, unknown>);
  return { ...base, owner, finance, usd, group, groupAudits };
}

describe('issuer group (plan 04 1.4)', () => {
  it('applies only the changed fields to selected currencies in the same group, atomically and owner-only', () => {
    const f = setup();
    const eur = f.repository.addLegalEntityCurrency(f.owner, { sourceLegalEntityId: f.usd.id, currency: 'EUR' });
    const read = () => readIssuerDocumentSettings(f.sqlite, eur.id, 'EUR');
    const before = read();
    const source = readIssuerDocumentSettings(f.sqlite, f.usd.id, 'USD');
    const target = { legalEntityId: eur.id, currency: 'EUR', expectedVersion: before.version };
    const update = {
      legalEntityId: f.usd.id, currency: 'USD', expectedVersion: source.version,
      bankName: 'Owner bank', companyPhone: '+15552229999', propagateTo: [target],
    };
    expect(() => f.repository.updateIssuerDocumentSettings(f.finance, update)).toThrow(AccessDeniedError);
    expect(() => f.repository.updateIssuerDocumentSettings(f.owner, {
      ...update, propagateTo: [{ ...target, expectedVersion: before.version + 1 }],
    })).toThrow(ConflictError);
    const unrelated = f.repository.createLegalEntity(f.owner, { code: 'OTHER-EUR', legalName: 'Other', currency: 'EUR', billingAddress: 'Test' });
    expect(() => f.repository.updateIssuerDocumentSettings(f.owner, {
      ...update, propagateTo: [target, { ...target, legalEntityId: unrelated.id }],
    })).toThrow('this issuer');
    expect(read()).toEqual(before);
    expect(readIssuerDocumentSettings(f.sqlite, f.usd.id, 'USD')).toEqual(source);
    f.repository.updateIssuerDocumentSettings(f.owner, update);
    expect(read()).toEqual({ ...before, version: before.version + 1, bankName: 'Owner bank', companyPhone: '+15552229999' });
    const audits = f.sqlite.prepare("SELECT entity_id FROM audit_event WHERE action='issuer_document_settings.update' AND entity_id IN (?,?)").all(f.usd.id + ':USD', eur.id + ':EUR');
    expect(audits.map((a) => a.entity_id)).toEqual(expect.arrayContaining([f.usd.id + ':USD', eur.id + ':EUR']));
  });

  it('"Add a currency" puts the source and the copy in one new group, audited', () => {
    const f = setup();
    expect(f.group(f.usd.id)).toBeNull();

    const eur = f.repository.addLegalEntityCurrency(f.owner, {
      sourceLegalEntityId: f.usd.id,
      currency: 'EUR',
    });

    expect(eur.issuerGroupId).toEqual(expect.any(String));
    expect(f.group(f.usd.id)).toBe(eur.issuerGroupId);
    expect(f.group(eur.id)).toBe(eur.issuerGroupId);
    expect(f.groupAudits(f.usd.id)).toEqual([
      expect.objectContaining({
        reason: 'add_currency',
        createdGroup: true,
        before: { issuerGroupId: null },
        after: { issuerGroupId: eur.issuerGroupId },
        groupedWithLegalEntityId: eur.id,
      }),
    ]);
    expect(f.groupAudits(eur.id)).toEqual([
      expect.objectContaining({
        reason: 'add_currency',
        createdGroup: false,
        after: { issuerGroupId: eur.issuerGroupId },
        groupedWithLegalEntityId: f.usd.id,
      }),
    ]);

    // A third currency from the copy joins the same group; the group is not recreated.
    const gbp = f.repository.addLegalEntityCurrency(f.owner, {
      sourceLegalEntityId: eur.id,
      currency: 'GBP',
    });
    expect(gbp.issuerGroupId).toBe(eur.issuerGroupId);
    expect(f.groupAudits(f.usd.id)).toHaveLength(1);
    expect(f.groupAudits(eur.id)).toHaveLength(1);
    expect(f.groupAudits(gbp.id)).toHaveLength(1);

    // The list carries the group so the screen can show one card with three chips.
    const listed = f.repository
      .listLegalEntities(f.owner)
      .filter((row) => row.issuer_group_id === eur.issuerGroupId)
      .map((row) => row.currency)
      .sort();
    expect(listed).toEqual(['EUR', 'GBP', 'USD']);
  });

  it('never groups by name: a separately created issuer with the same name stays alone', () => {
    const f = setup();
    const eur = f.repository.createLegalEntity(f.owner, {
      code: 'JA-TEST-EUR',
      legalName: 'J&A Test Holdings LLC',
      currency: 'EUR',
      billingAddress: '1 Main Street, Houston TX',
    });
    expect(f.group(eur.id)).toBeNull();
    expect(f.group(f.usd.id)).toBeNull();
    // ensureIssuerReady has no audited source for it: nothing is grouped.
    ensureIssuerReady(f.sqlite, f.owner, { legalEntityId: eur.id });
    expect(f.group(eur.id)).toBeNull();
    expect(f.groupAudits(eur.id)).toEqual([]);
  });

  it('owner joins and leaves a group explicitly; each change is audited, no-ops are not', () => {
    const f = setup();
    const eur = f.repository.createLegalEntity(f.owner, {
      code: 'JA-EU',
      legalName: 'J&A Test Holdings Europe',
      currency: 'EUR',
      billingAddress: 'Calle Mayor 1, Madrid',
    });

    const joined = f.repository.setLegalEntityGroup(f.owner, {
      legalEntityId: eur.id,
      sameCompanyAsLegalEntityId: f.usd.id,
    });
    expect(joined.changed).toBe(true);
    expect(f.group(eur.id)).toBe(joined.issuerGroupId);
    expect(f.group(f.usd.id)).toBe(joined.issuerGroupId);
    expect(f.groupAudits(eur.id)).toEqual([
      expect.objectContaining({
        reason: 'owner',
        before: { issuerGroupId: null },
        after: { issuerGroupId: joined.issuerGroupId },
        groupedWithLegalEntityId: f.usd.id,
      }),
    ]);
    const audit = f.sqlite
      .prepare(
        `SELECT actor_id,before_json,after_json FROM audit_event
          WHERE action='legal_entity.group_set' AND entity_id=?`,
      )
      .get(eur.id) as { actor_id: string; before_json: string; after_json: string };
    expect(audit.actor_id).toBe(f.owner.userId);
    expect(JSON.parse(audit.after_json)).toEqual({ issuerGroupId: joined.issuerGroupId });

    // Same request again: nothing changes, nothing is audited.
    expect(
      f.repository.setLegalEntityGroup(f.owner, {
        legalEntityId: eur.id,
        sameCompanyAsLegalEntityId: f.usd.id,
      }).changed,
    ).toBe(false);
    expect(f.groupAudits(eur.id)).toHaveLength(1);

    // Leave the group: audited with the group it left.
    const left = f.repository.setLegalEntityGroup(f.owner, {
      legalEntityId: eur.id,
      sameCompanyAsLegalEntityId: null,
    });
    expect(left).toEqual({ legalEntityId: eur.id, issuerGroupId: null, changed: true });
    expect(f.group(eur.id)).toBeNull();
    expect(f.group(f.usd.id)).toBe(joined.issuerGroupId);
    expect(f.groupAudits(eur.id)[1]).toMatchObject({
      reason: 'owner',
      cleared: true,
      before: { issuerGroupId: joined.issuerGroupId },
      after: { issuerGroupId: null },
    });
    expect(
      f.repository.setLegalEntityGroup(f.owner, {
        legalEntityId: eur.id,
        sameCompanyAsLegalEntityId: null,
      }).changed,
    ).toBe(false);
    expect(f.groupAudits(eur.id)).toHaveLength(2);
  });

  it('refuses a second row in one currency, and is owner-only', () => {
    const f = setup();
    const eur = f.repository.addLegalEntityCurrency(f.owner, {
      sourceLegalEntityId: f.usd.id,
      currency: 'EUR',
    });
    const otherEur = f.repository.createLegalEntity(f.owner, {
      code: 'OTHER-EUR',
      legalName: 'Other Company GmbH',
      currency: 'EUR',
      billingAddress: 'Hauptstrasse 1, Berlin',
    });
    expect(() =>
      f.repository.setLegalEntityGroup(f.owner, {
        legalEntityId: otherEur.id,
        sameCompanyAsLegalEntityId: f.usd.id,
      }),
    ).toThrow(ConflictError);
    expect(() =>
      f.repository.setLegalEntityGroup(f.owner, {
        legalEntityId: otherEur.id,
        sameCompanyAsLegalEntityId: eur.id,
      }),
    ).toThrow(ConflictError);
    expect(f.group(otherEur.id)).toBeNull();
    expect(f.groupAudits(otherEur.id)).toEqual([]);

    expect(() =>
      f.repository.setLegalEntityGroup(f.finance, {
        legalEntityId: eur.id,
        sameCompanyAsLegalEntityId: null,
      }),
    ).toThrow(AccessDeniedError);
    expect(f.group(eur.id)).toBe(eur.issuerGroupId);
  });

  it('ensureIssuerReady groups an older copy with the source its audit event names, once', () => {
    const f = setup();
    // An older "Add a currency" copy: the row and its creation audit event, no group.
    const copy = f.repository.createLegalEntity(f.owner, {
      code: 'JA-TEST-EUR',
      legalName: 'J&A Test Holdings LLC',
      currency: 'EUR',
      billingAddress: '1 Main Street, Houston TX',
    });
    recordAuditEvent(f.sqlite, f.owner, 'legal_entity.create', 'legal_entity', copy.id, {
      code: 'JA-TEST-EUR',
      addedCurrencyCopy: true,
      sourceLegalEntityId: f.usd.id,
    });

    ensureIssuerReady(f.sqlite, f.owner, { legalEntityId: copy.id });
    const issuerGroupId = f.group(copy.id);
    expect(issuerGroupId).toEqual(expect.any(String));
    expect(f.group(f.usd.id)).toBe(issuerGroupId);
    expect(f.groupAudits(copy.id)).toEqual([
      expect.objectContaining({ reason: 'add_currency_source' }),
    ]);

    // The owner separates it; a later readiness check does not undo that choice.
    f.repository.setLegalEntityGroup(f.owner, {
      legalEntityId: copy.id,
      sameCompanyAsLegalEntityId: null,
    });
    ensureIssuerReady(f.sqlite, f.owner, { legalEntityId: copy.id });
    expect(f.group(copy.id)).toBeNull();
    expect(f.groupAudits(copy.id)).toHaveLength(2);
  });
});
