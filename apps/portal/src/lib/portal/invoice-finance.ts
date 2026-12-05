/**
 * Cost · Profit · Margin of one invoice in the invoice lists (plan 08 10.2), read from the
 * `masterLedger` row (which reads the frozen cost of plan 08 6.4). The page never calculates
 * money here: it only picks the ledger's exact strings and says which state they are in.
 */

type LedgerLike = Record<string, unknown> | null | undefined;

export type InvoiceFinanceCell =
  | { kind: 'none' }
  | { kind: 'incomplete'; missing: number; knownCostMinor: string; oldRule: boolean }
  | {
      kind: 'known';
      costMinor: string;
      profitMinor: string;
      marginBps: string | null;
      oldRule: boolean;
      negative: boolean;
      /** A draft: live cost, tagged "estimate" until the invoice is issued (plan 08 10.2). */
      estimate: boolean;
    };

export type DraftProfitLike = Readonly<{
  costMinor: string;
  profitMinor: string;
  marginBps: string | null;
  noPayCount: number;
  unconvertedCount: number;
}>;

const text = (row: LedgerLike, key: string): string => {
  const value = row?.[key];
  return value === null || value === undefined ? '' : String(value);
};

export function invoiceIsVoid(row: LedgerLike): boolean {
  return text(row, 'billingStatus') === 'void' || text(row, 'paymentStatus') === 'void';
}

export function invoiceFinanceCell(row: LedgerLike): InvoiceFinanceCell {
  if (!row || invoiceIsVoid(row)) return { kind: 'none' };
  const oldRule = text(row, 'costBasis') === 'old_rule';
  const missing = Array.isArray(row.directCostMissingSourceIds)
    ? row.directCostMissingSourceIds.length
    : 0;
  if (row.directCostComplete === false || text(row, 'directCostComplete') === 'false')
    return { kind: 'incomplete', missing, knownCostMinor: text(row, 'directCostKnownMinor') || '0', oldRule };
  const costMinor = text(row, 'directCostMinor');
  const profitMinor = text(row, 'contributionMinor');
  if (!costMinor || !profitMinor) return { kind: 'none' };
  const marginBps = text(row, 'contributionMarginBps') || null;
  return {
    kind: 'known',
    costMinor,
    profitMinor,
    marginBps,
    oldRule,
    negative: profitMinor.startsWith('-'),
    estimate: false,
  };
}

/** The estimate of a draft / approved invoice (server `draftInvoiceProfits`), if any. */
export function draftFinanceCell(draft: DraftProfitLike | null | undefined): InvoiceFinanceCell {
  if (!draft) return { kind: 'none' };
  const missing = draft.noPayCount + draft.unconvertedCount;
  if (missing > 0) return { kind: 'incomplete', missing, knownCostMinor: draft.costMinor, oldRule: false };
  return {
    kind: 'known',
    costMinor: draft.costMinor,
    profitMinor: draft.profitMinor,
    marginBps: draft.marginBps,
    oldRule: false,
    negative: draft.profitMinor.startsWith('-'),
    estimate: true,
  };
}

const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

/**
 * Query of "the calculation" for one invoice: the lines endpoint filtered by project and
 * invoice over the invoice's service period (the lines follow the work date; the endpoint
 * accepts at most 366 days). Null when the ledger row lacks the project or the dates.
 */
export function invoiceCalculationQuery(row: LedgerLike): URLSearchParams | null {
  const invoiceId = text(row, 'invoiceId');
  const projectId = text(row, 'projectId');
  const currency = text(row, 'currency');
  if (!invoiceId || !projectId || !/^[A-Z]{3}$/u.test(currency)) return null;
  const day = (value: string) => (/^\d{4}-\d{2}-\d{2}/u.test(value) ? value.slice(0, 10) : '');
  const issued = day(text(row, 'issueDate'));
  const to = day(text(row, 'periodEnd')) || issued;
  let from = day(text(row, 'periodStart'));
  if (!to) return null;
  if (!from || from > to) from = iso(Date.parse(`${to}T00:00:00Z`) - 366 * DAY);
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY > 366)
    from = iso(Date.parse(`${to}T00:00:00Z`) - 366 * DAY);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(from) || !/^\d{4}-\d{2}-\d{2}$/u.test(to)) return null;
  return new URLSearchParams({ currency, period: 'custom', from, to, projectId, invoiceId });
}
