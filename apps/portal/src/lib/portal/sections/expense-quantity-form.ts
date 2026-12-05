import type { PortalLocale } from '$lib/portal-i18n';
import { inputTextToMinor } from '../payment-money';
import { money } from '../portal-format';
import { expenseCopy, expenseLocaleTag } from './expense-copy';

/**
 * Plan 02 section 11: the "Quantity" box next to the amount ("4 meals x 40.00"), shared by
 * the Expenses form, "Add several" and the combined capture page. Empty or 1 keeps a single
 * amount; 2 to 999 makes the typed amount the amount of one unit.
 */

/** Whole number 1 to 999 typed in the box; 0 when the text is not one (empty counts as 1). */
export function expenseQuantityNumber(text: string): number {
  const value = String(text ?? '').trim();
  if (value === '') return 1;
  return /^[1-9]\d{0,2}$/u.test(value) ? Number(value) : 0;
}

/** True when the box holds something other than empty or a whole number from 1 to 999. */
export function expenseQuantityBad(text: string): boolean {
  return expenseQuantityNumber(text) === 0;
}

/** Exact total in minor units of `quantity x amount` (never floating point); null if unknown. */
export function expenseQuantityTotalMinor(
  quantityText: string,
  amountText: string,
  currency: string,
): bigint | null {
  const quantity = expenseQuantityNumber(quantityText);
  const unit = inputTextToMinor(String(amountText ?? '').trim(), currency);
  if (quantity < 1 || unit === null || unit <= 0n) return null;
  return unit * BigInt(quantity);
}

/** "4 x 40.00 = 160.00" for 2 or more; '' for a single amount or an incomplete row. */
export function expenseQuantityTotalLine(
  locale: PortalLocale,
  quantityText: string,
  amountText: string,
  currency: string,
): string {
  const quantity = expenseQuantityNumber(quantityText);
  if (quantity < 2) return '';
  const unit = inputTextToMinor(String(amountText ?? '').trim(), currency);
  if (unit === null || unit <= 0n) return '';
  const tag = expenseLocaleTag[locale];
  return expenseCopy(locale, 'totalLine', {
    qty: quantity,
    unit: money(unit.toString(), currency, tag),
    total: money((unit * BigInt(quantity)).toString(), currency, tag),
  });
}
