/**
 * Plan 02 section 11: the form's "Quantity" box next to "Amount each". Empty or 1 keeps a
 * single amount (stored exactly as before). From 2, the typed amount is the unit and the
 * stored amount is exactly quantity x unit; a bad quantity is left for the schema to refuse
 * ("Type a whole number from 1 to 999."). Call after `amountMinor` holds the typed amount.
 */
export function applyExpenseQuantityField(payload: Record<string, unknown>): void {
  const raw = typeof payload.quantity === 'string' ? payload.quantity.trim() : '';
  delete payload.quantity;
  delete payload.unitAmountMinor;
  if (raw === '' || raw === '1') return;
  payload.quantity = raw;
  // Only a valid quantity multiplies: "0" keeps the typed amount so the quantity is refused.
  if (!/^[1-9]\d{0,2}$/u.test(raw)) return;
  const unit = payload.amountMinor;
  if (typeof unit !== 'string' || !/^\d+$/u.test(unit)) return;
  payload.unitAmountMinor = unit;
  payload.amountMinor = (BigInt(unit) * BigInt(raw)).toString();
}
