import type { CashMovement } from '../server/cash-calendar';

export type CashFilter =
  | 'all'
  | 'collected'
  | 'receivable'
  | 'overdue'
  | 'not_due'
  | 'payable'
  | 'paid'
  | 'unconfirmed'
  | 'incoming'
  | 'outgoing';
export const cashFilters: CashFilter[] = [
  'all',
  'collected',
  'receivable',
  'overdue',
  'not_due',
  'payable',
  'paid',
  'unconfirmed',
  'incoming',
  'outgoing',
];
export function matchesCashFilter(item: CashMovement, filter: CashFilter, today: string): boolean {
  const incoming = item.kind === 'customer_receipt' || item.kind === 'receipt_reversal';
  const receivable = incoming && item.basis === 'expected';
  const overdue = receivable && Boolean(item.dueDate && item.dueDate < today);
  switch (filter) {
    case 'collected':
      return incoming && item.basis === 'actual';
    case 'receivable':
      return receivable;
    case 'overdue':
      return overdue;
    case 'not_due':
      return receivable && !overdue;
    case 'payable':
      return !incoming && item.basis === 'expected';
    case 'paid':
      return !incoming && item.basis === 'actual';
    case 'unconfirmed':
      return item.basis === 'needs_confirmation';
    // T61: cash in / cash out are sides, not signs. A reversal nets against the side of the
    // payment it reverses (a reversed worker payment is not money received, a bounced
    // customer receipt is not money paid out).
    case 'incoming':
      return item.basis === 'actual' && incoming;
    case 'outgoing':
      return item.basis === 'actual' && !incoming;
    default:
      return true;
  }
}

/** Exact source sums. Numbers are used only for bounded chart geometry in the UI. */
export function ownerFinanceSummary(
  movements: readonly CashMovement[],
  today: string,
  projectCurrencies: readonly string[] = [],
) {
  const monthStarts = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() - 5 + index);
    return date.toISOString().slice(0, 10);
  });
  // The company's main currency comes first (the one most projects are invoiced in), so one
  // foreign receipt never turns the default view into that currency; ties: most movements,
  // then alphabetical. Currencies are never combined.
  const weight = new Map<string, [number, number]>();
  for (const currency of projectCurrencies) {
    const entry = weight.get(currency) ?? [0, 0];
    entry[0] += 1;
    weight.set(currency, entry);
  }
  for (const item of movements) {
    const entry = weight.get(item.currency) ?? [0, 0];
    entry[1] += 1;
    weight.set(item.currency, entry);
  }
  const ordered = [...weight.keys()].sort((a, b) => a.localeCompare(b));
  const main = [...ordered].sort((a, b) => {
    const [pa, ma] = weight.get(a)!;
    const [pb, mb] = weight.get(b)!;
    return pb - pa || mb - ma || a.localeCompare(b);
  })[0];
  return {
    today,
    currencies: (main ? [main, ...ordered.filter((currency) => currency !== main)] : ordered)
      .map((currency) => {
        const rows = movements.filter((item) => item.currency === currency);
        const sum = (filter: CashFilter, selected = rows) =>
          selected
            .filter((item) => matchesCashFilter(item, filter, today))
            .reduce((total, item) => total + BigInt(item.amountMinor), 0n)
            .toString();
        return {
          currency,
          collected: sum('collected'),
          receivable: sum('receivable'),
          overdue: sum('overdue'),
          not_due: sum('not_due'),
          payable: (-BigInt(sum('payable'))).toString(),
          paid: (-BigInt(sum('paid'))).toString(),
          unconfirmed: (-BigInt(sum('unconfirmed'))).toString(),
          months: monthStarts.map((from) => {
            const date = new Date(`${from}T00:00:00Z`);
            date.setUTCMonth(date.getUTCMonth() + 1);
            date.setUTCDate(0);
            const to = date.toISOString().slice(0, 10);
            const period = rows.filter((item) => item.date && item.date >= from && item.date <= to);
            return {
              from,
              to,
              incoming: sum('incoming', period),
              outgoing: (-BigInt(sum('outgoing', period))).toString(),
            };
          }),
        };
      }),
  };
}
/**
 * R5: with `payHidden` (back office without "sees worker pay") the server sends receipts only:
 * `payable`, `paid`, `unconfirmed` and `months[].outgoing` are absent.
 */
export type OwnerFinanceSummary = ReturnType<typeof ownerFinanceSummary> & { payHidden?: boolean };
