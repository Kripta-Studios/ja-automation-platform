import { calculateTaxComponents } from '@ja/billing-engine';
import { money, type Currency } from '@ja/money';

type TaxLine = { id: string; source_type: string; source_id: string; subtotal_minor: string };
export function taxableInvoiceHours(line: { source_type: string; source_id: string }): boolean {
  return line.source_type === 'time' || line.source_type === 'repeat_time' || (line.source_type === 'billing_adjustment' && line.source_id.endsWith(':daily-minimum'));
}

/** Allocate the rounded profile tax by largest remainder in stable invoice row order. */
export function invoiceHoursTax(
  currency: Currency,
  components: readonly { basisPoints: number; compound: boolean }[],
  lines: readonly TaxLine[],
) {
  const hours = lines.filter(taxableInvoiceHours);
  const base = hours.reduce((sum, line) => sum + BigInt(line.subtotal_minor), 0n);
  const tax = base > 0n ? calculateTaxComponents(money(currency, base), components).total : money(currency, 0n);
  const allocations = hours.map((line, index) => {
    const product = tax.minorUnits * BigInt(line.subtotal_minor);
    return { id: line.id, index, share: base > 0n ? product / base : 0n, remainder: base > 0n ? product % base : 0n };
  });
  let remaining = tax.minorUnits - allocations.reduce((sum, item) => sum + item.share, 0n);
  for (const item of [...allocations].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  )) {
    if (remaining <= 0n) break;
    item.share += 1n;
    remaining -= 1n;
  }
  return { tax, allocations };
}
