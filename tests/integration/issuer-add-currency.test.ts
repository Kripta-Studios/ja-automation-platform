import { afterEach, describe, expect, it } from 'vitest';
import { newId } from '@ja/domain';
import {
  AccessDeniedError,
  ConflictError,
  ProjectBillingSetupRepository,
  ValidationError,
} from '@ja/database';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.js';

/** Owner request 2026-12-04: J&A Automation invoices in any currency (EUR and USD). */
const opened: B5LifecycleSecurityFixture[] = [];
afterEach(() => {
  for (const fixture of opened.splice(0)) closeB5LifecycleSecurityFixture(fixture);
});

function setup() {
  const fixture = createB5LifecycleSecurityFixture();
  opened.push(fixture);
  const usd = fixture.repository.createLegalEntity(fixture.owner, {
    code: 'JA-TEST',
    legalName: 'J&A Test Holdings LLC',
    currency: 'USD',
    billingAddress: '1 Main Street, Houston TX',
    companyIdentifiers: 'EIN 00-0000000',
  });
  const liveOwner = stepUpB5Principal(fixture.sqlite, fixture.owner, 'issuer-currency');
  return { ...fixture, usd, liveOwner };
}

function entity(value: ReturnType<typeof setup>, id: string) {
  return value.sqlite
    .prepare(
      'SELECT code,legal_name,currency,billing_address,company_identifiers,status FROM legal_entity WHERE id=?',
    )
    .get(id) as Record<string, string>;
}

describe('issuer in another currency', () => {
  it('copies the issuer into EUR without duplicating prefix/year numbering', () => {
    const value = setup();
    value.repository.createInvoiceNumberPolicy(value.owner, {
      legalEntityId: value.usd.id,
      prefix: 'JA',
      digits: 6,
      effectiveFrom: '2026-01-01',
      accountantApprovedAt: '2026-01-01T09:00:00.000Z',
      numberFormat: 'prefix_year_sequence',
    });

    const result = value.repository.addLegalEntityCurrency(value.liveOwner, {
      sourceLegalEntityId: value.usd.id,
      currency: 'EUR',
    });

    expect(result.code).toBe('JA-TEST-EUR');
    // Numbering is not separate per currency: a prefix/year policy is not duplicated.
    expect(result.copiedNumberPolicies).toBe(0);
    expect(entity(value, result.id)).toEqual({
      code: 'JA-TEST-EUR',
      legal_name: 'J&A Test Holdings LLC',
      currency: 'EUR',
      billing_address: '1 Main Street, Houston TX',
      company_identifiers: 'EIN 00-0000000',
      status: 'active',
    });
    expect(entity(value, value.usd.id).currency).toBe('USD');
    expect(
      value.sqlite
        .prepare('SELECT COUNT(*) n FROM invoice_number_policy WHERE legal_entity_id=?')
        .get(result.id),
    ).toEqual({ n: 0 });
    const audit = value.sqlite
      .prepare(
        "SELECT details_json FROM audit_event WHERE action='legal_entity.create' AND entity_id=?",
      )
      .get(result.id) as { details_json: string };
    expect(JSON.parse(audit.details_json)).toMatchObject({
      addedCurrencyCopy: true,
      sourceLegalEntityId: value.usd.id,
      currency: 'EUR',
    });
  });

  it('copies the bank and contact details of the source issuer into the new currency', () => {
    const value = setup();
    const deployment = value.sqlite
      .prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1')
      .get() as { tenant_id: string; deployment_id: string };
    value.sqlite
      .prepare(
        `INSERT INTO issuer_document_settings(tenant_id,deployment_id,legal_entity_id,currency,
           bank_swift_number,bank_account_number,bank_name,beneficiary,company_division,
           company_phone,company_email,company_website,bank_ach_routing_number,
           bank_wire_routing_number,bank_swift_eur,version,created_at,updated_at,updated_by)
         VALUES(?,?,?,'USD','CHASUS33','000123456789','Chase Bank','J&A Test Holdings LLC',
           'Automation','+1 555 0100','billing@example.test','example.test','111000614',
           '021000021','CHASDEFX',1,?,?,?)`,
      )
      .run(
        deployment.tenant_id,
        deployment.deployment_id,
        value.usd.id,
        '2026-01-01T00:00:00.000Z',
        '2026-01-01T00:00:00.000Z',
        value.owner.userId,
      );
    const result = value.repository.addLegalEntityCurrency(value.liveOwner, {
      sourceLegalEntityId: value.usd.id,
      currency: 'EUR',
    });
    const columns = `bank_swift_number,bank_account_number,bank_name,beneficiary,company_division,
      company_phone,company_email,company_website,bank_ach_routing_number,
      bank_wire_routing_number,bank_swift_eur`;
    const copied = value.sqlite
      .prepare(`SELECT currency,${columns} FROM issuer_document_settings WHERE legal_entity_id=?`)
      .get(result.id) as Record<string, string>;
    const source = value.sqlite
      .prepare(`SELECT ${columns} FROM issuer_document_settings WHERE legal_entity_id=?`)
      .get(value.usd.id) as Record<string, string>;
    expect(copied).toEqual({ currency: 'EUR', ...source });
    expect(copied.bank_account_number).toBe('000123456789');
  });

  it('keeps client/project numbering as is, since it already counts per project', () => {
    const value = setup();
    value.repository.createInvoiceNumberPolicy(value.owner, {
      legalEntityId: value.usd.id,
      prefix: '123',
      digits: 6,
      effectiveFrom: '2026-10-01',
      accountantApprovedAt: '2026-10-01T09:00:00.000Z',
      numberFormat: 'client_project_sequence',
    });
    const result = value.repository.addLegalEntityCurrency(value.liveOwner, {
      sourceLegalEntityId: value.usd.id,
      currency: 'EUR',
      code: 'ja-eur',
    });
    expect(result.code).toBe('JA-EUR');
    expect(
      value.sqlite
        .prepare('SELECT prefix,number_format FROM invoice_number_policy WHERE legal_entity_id=?')
        .get(result.id),
    ).toEqual({ prefix: '123', number_format: 'client_project_sequence' });
  });

  it('makes the EUR copy available to a EUR project billing setup', () => {
    const value = setup();
    const result = value.repository.addLegalEntityCurrency(value.liveOwner, {
      sourceLegalEntityId: value.usd.id,
      currency: 'EUR',
    });
    const project = value.sqlite
      .prepare('SELECT currency FROM project WHERE id=?')
      .get(value.project.id) as { currency: string };
    expect(project.currency).toBe('EUR');
    const finance = stepUpB5Principal(value.sqlite, value.finance, 'billing-setup');
    const service = new ProjectBillingSetupRepository(value.sqlite, value.repository);
    const saved = service.save(finance, {
      projectId: value.project.id,
      expectedVersion: 0,
      expectedRulesFingerprint: service.rulesFingerprint(finance, value.project.id),
      requestKey: newId(),
      mode: 'separate',
      effectiveFrom: '2026-08-01',
      legalEntityId: result.id,
      laborTaxProfileId: null,
      expenseTaxProfileId: null,
      cadenceType: 'manual',
      expenseCadenceType: 'manual',
      invoiceLayout: 'default',
      groupingMode: 'by_worker',
      paymentTermsDays: 30,
      autoGenerateDraft: false,
      saveAsTemplate: false,
    });
    expect(saved).toBeTruthy();
    const streams = value.sqlite
      .prepare('SELECT stream_type,currency FROM billing_rule WHERE project_id=? ORDER BY 1')
      .all(value.project.id);
    expect(streams).toEqual([
      { stream_type: 'expense', currency: 'EUR' },
      { stream_type: 'labor', currency: 'EUR' },
    ]);
  });

  it('refuses a duplicate currency, the same currency, and non-owner roles', () => {
    const value = setup();
    value.repository.addLegalEntityCurrency(value.liveOwner, {
      sourceLegalEntityId: value.usd.id,
      currency: 'EUR',
    });
    expect(() =>
      value.repository.addLegalEntityCurrency(value.liveOwner, {
        sourceLegalEntityId: value.usd.id,
        currency: 'EUR',
        code: 'JA-EUR-2',
      }),
    ).toThrow(ConflictError);
    expect(() =>
      value.repository.addLegalEntityCurrency(value.liveOwner, {
        sourceLegalEntityId: value.usd.id,
        currency: 'USD',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      value.repository.addLegalEntityCurrency(value.finance, {
        sourceLegalEntityId: value.usd.id,
        currency: 'GBP',
      }),
    ).toThrow(AccessDeniedError);
  });
});
