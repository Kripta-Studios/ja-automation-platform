import type { PortalLocale } from '$lib/portal-i18n';

/*
 * Open point 26 (Álvaro 2026-12-05): the collection ledger also lists what was invoiced
 * OUTSIDE the system (amounts typed on hours / expenses marked "invoiced outside"), clearly
 * apart from the invoices of the system: own rows, own type and status, own subtotal, never in
 * receivables, aging, overdue or collections. Same words in the screen and the CSV.
 */

export type InvoicedOutsideLedgerRow = Readonly<{
  rowId: string;
  reference: string | null;
  invoiceDate: string;
  projectId?: string;
  projectNumber: string;
  projectName: string;
  clientId?: string;
  clientNumber: string;
  clientName: string;
  currency: string;
  amountMinor: string;
  timeEntryCount?: number;
  expenseCount?: number;
}>;

export type InvoicedOutsideFilters = Readonly<{
  project?: string;
  client?: string;
  currency?: string;
  status?: string;
  aging?: string;
  query?: string;
}>;

/** The status filter value that shows only these rows. */
export const OUTSIDE_STATUS = 'outside';

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/gu, '')
    .toLowerCase();

/**
 * Same project / client / currency / search filters as the invoices. They have no aging or
 * payment status, so an aging filter or a status other than "outside" leaves them out.
 */
export function outsideMatches<T extends InvoicedOutsideLedgerRow>(
  rows: readonly T[],
  filters: InvoicedOutsideFilters,
): T[] {
  const query = fold(filters.query?.trim() ?? '');
  return rows.filter((row) => {
    if (filters.aging) return false;
    if (filters.status && filters.status !== OUTSIDE_STATUS) return false;
    if (filters.client && row.clientId !== filters.client) return false;
    if (filters.project && row.projectId !== filters.project) return false;
    if (filters.currency && row.currency !== filters.currency) return false;
    if (!query) return true;
    return fold(
      [row.reference, row.clientNumber, row.clientName, row.projectNumber, row.projectName]
        .filter(Boolean)
        .join(' '),
    ).includes(query);
  });
}

/** One subtotal per currency (currencies are never combined). */
export function outsideSubtotals(
  rows: readonly InvoicedOutsideLedgerRow[],
): Array<{ currency: string; amountMinor: string; count: number }> {
  const totals = new Map<string, { amount: bigint; count: number }>();
  for (const row of rows) {
    if (!/^-?\d+$/u.test(row.amountMinor)) continue;
    const total = totals.get(row.currency) ?? { amount: 0n, count: 0 };
    total.amount += BigInt(row.amountMinor);
    total.count += 1;
    totals.set(row.currency, total);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, total]) => ({
      currency,
      amountMinor: total.amount.toString(),
      count: total.count,
    }));
}

type Triple = readonly [en: string, es: string, pt: string];

const copy = {
  title: ['Invoiced outside the system', 'Facturado fuera del sistema', 'Faturado fora do sistema'],
  help: [
    'Amounts typed on hours or expenses invoiced outside. Not receivables: no aging, payments or balance, and not in the totals above.',
    'Importes escritos en horas o gastos facturados fuera. No son pendientes de cobro: sin antigüedad, pagos ni saldo, y fuera de los totales de arriba.',
    'Valores digitados em horas ou despesas faturadas fora. Não são valores a receber: sem antiguidade, pagamentos nem saldo, e fora dos totais acima.',
  ],
  type: ['Type', 'Tipo', 'Tipo'],
  reference: ['Reference', 'Referencia', 'Referência'],
  invoiceDate: ['Invoice date', 'Fecha de factura', 'Data da fatura'],
  clientProject: ['Client / project', 'Cliente / proyecto', 'Cliente / projeto'],
  amount: ['Amount', 'Importe', 'Valor'],
  status: ['Status', 'Estado', 'Status'],
  statusValue: ['Outside the system', 'Fuera del sistema', 'Fora do sistema'],
  records: ['Records', 'Registros', 'Registros'],
  noReference: ['No reference', 'Sin referencia', 'Sem referência'],
  subtotal: [
    'Invoiced outside the system',
    'Facturado fuera del sistema',
    'Faturado fora do sistema',
  ],
  hiddenByFilter: [
    'Hidden by the aging or status filter: they have no aging or payment status.',
    'Ocultos por el filtro de antigüedad o estado: no tienen antigüedad ni estado de pago.',
    'Ocultos pelo filtro de antiguidade ou status: não têm antiguidade nem status de pagamento.',
  ],
  none: [
    'No amounts invoiced outside match these filters.',
    'Ningún importe facturado fuera coincide con estos filtros.',
    'Nenhum valor faturado fora corresponde a estes filtros.',
  ],
  source: ['Source', 'Origen', 'Origem'],
  inSystem: ['In the system', 'En el sistema', 'No sistema'],
} as const satisfies Record<string, Triple>;

export type InvoicedOutsideCopyKey = keyof typeof copy;

export function invoicedOutsideText(
  locale: PortalLocale | string,
  key: InvoicedOutsideCopyKey,
): string {
  return copy[key][locale === 'es' ? 1 : locale === 'pt' ? 2 : 0];
}
