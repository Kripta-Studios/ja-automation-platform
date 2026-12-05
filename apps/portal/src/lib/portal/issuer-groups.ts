/**
 * Plan 04-invoicing.md 1.4 (R3): Billing > Invoice issuers shows one card per company. Rows
 * share a card only through their explicit `issuer_group_id` (set by "Add a currency" or by the
 * owner); rows without one stay single cards. Nothing is grouped by name.
 */
type IssuerRowLike = Readonly<Record<string, unknown>>;

export type IssuerCard<T extends IssuerRowLike> = Readonly<{
  /** `group:<id>` for a company group, `issuer:<id>` for a row on its own. */
  key: string;
  issuerGroupId: string | null;
  /** The company name, shown once on the card (first member in list order). */
  legalName: string;
  /** One member per currency chip, sorted by currency code. */
  members: readonly T[];
}>;

const text = (value: unknown) => (value === null || value === undefined ? '' : String(value));

export function issuerGroupId(row: IssuerRowLike): string | null {
  const value = text(row.issuer_group_id ?? row.issuerGroupId).trim();
  return value ? value : null;
}

/** Groups the issuer rows into cards, keeping the order in which each card first appears. */
export function groupIssuersForList<T extends IssuerRowLike>(rows: readonly T[]): IssuerCard<T>[] {
  const cards = new Map<string, { issuerGroupId: string | null; members: T[] }>();
  for (const row of rows) {
    const group = issuerGroupId(row);
    const key = group ? `group:${group}` : `issuer:${text(row.id)}`;
    const card = cards.get(key) ?? { issuerGroupId: group, members: [] };
    card.members.push(row);
    cards.set(key, card);
  }
  return [...cards.entries()].map(([key, card]) => ({
    key,
    issuerGroupId: card.issuerGroupId,
    legalName: text(card.members[0]?.legal_name ?? card.members[0]?.legalName),
    members: [...card.members].sort((left, right) =>
      text(left.currency).localeCompare(text(right.currency)),
    ),
  }));
}

/** Select option and summary label of an issuer: "J&A Automation LLC · EUR" (plan 04 1.5). */
export function issuerOptionLabel(row: IssuerRowLike): string {
  const name = text(row.legal_name ?? row.legalName).trim();
  const currency = text(row.currency).trim().toUpperCase();
  return currency ? `${name} · ${currency}` : name;
}

/** "USD, EUR" for the card summary line "Invoices in {list}". */
export function issuerCardCurrencies(card: IssuerCard<IssuerRowLike>): string {
  return card.members.map((member) => text(member.currency).toUpperCase()).join(', ');
}
