import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  groupIssuersForList,
  issuerCardCurrencies,
  issuerOptionLabel,
} from '../../apps/portal/src/lib/portal/issuer-groups';

/** Plan 04-invoicing.md 1.4 / 1.5: one card per company, selects labelled "Name · CUR". */
const rows = [
  {
    id: 'ja-eur',
    code: 'JA-EUR',
    legal_name: 'J&A Automation LLC',
    currency: 'EUR',
    issuer_group_id: 'g1',
  },
  {
    id: 'ja-usa',
    code: 'JA-USA',
    legal_name: 'J&A Automation LLC',
    currency: 'USD',
    issuer_group_id: 'g1',
  },
  // Same name, no group: stays its own card (nothing is grouped by name).
  {
    id: 'ja-gbp',
    code: 'JA-GBP',
    legal_name: 'J&A Automation LLC',
    currency: 'GBP',
    issuer_group_id: null,
  },
  { id: 'other', code: 'OTHER', legal_name: 'Other GmbH', currency: 'EUR' },
];

describe('issuer list grouping', () => {
  it('shows one card per explicit group with a chip per currency, others stay single', () => {
    const cards = groupIssuersForList(rows);
    expect(cards.map((card) => card.key)).toEqual(['group:g1', 'issuer:ja-gbp', 'issuer:other']);
    expect(cards[0]).toMatchObject({ issuerGroupId: 'g1', legalName: 'J&A Automation LLC' });
    expect(cards[0]!.members.map((member) => member.currency)).toEqual(['EUR', 'USD']);
    expect(issuerCardCurrencies(cards[0]!)).toBe('EUR, USD');
    expect(cards[1]!.members.map((member) => member.id)).toEqual(['ja-gbp']);
    expect(cards[2]!.issuerGroupId).toBeNull();
  });

  it('labels issuer options as company name and currency', () => {
    expect(issuerOptionLabel(rows[0]!)).toBe('J&A Automation LLC · EUR');
    expect(issuerOptionLabel({ legalName: 'Other GmbH', currency: 'chf' })).toBe(
      'Other GmbH · CHF',
    );
  });

  it('billing setup selects and the issuer list use the grouped data and the label', () => {
    const billing = readFileSync(
      'apps/portal/src/lib/portal/sections/BillingSection.svelte',
      'utf8',
    );
    expect(billing).toContain('groupIssuersForList(data.legalEntities ?? [])');
    expect(billing).toContain('{#each issuerCards as card (card.key)}');
    expect(billing).toContain('data-issuer-chip=');
    expect(billing).toContain('action="?/setLegalEntityGroup"');
    // No issuer option is labelled by code any more.
    expect(billing).not.toMatch(/rowValue\(entity, 'code'\)\} — \{rowValue\(/);
    expect(billing.match(/\{issuerOptionLabel\(entity\)\}/g)?.length).toBeGreaterThanOrEqual(3);
    const setup = readFileSync(
      'apps/portal/src/lib/portal/sections/ProjectBillingSetup.svelte',
      'utf8',
    );
    expect(setup).toContain('>{entity.legal_name} · {entity.currency}</option');
  });
});
