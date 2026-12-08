/**
 * Per-line edits on the New invoice composer (owner request 2026-12-08, Antonny: "couldn't
 * change this rate"). Shared contract between the composer UI (InvoiceQuickCreate.svelte) and
 * the quick-invoice engine (lib/server/billing-quick-invoice.ts).
 *
 * Every row the composer shows (one line per hour type, one line per worker, one line per day
 * and worker) carries a stable `editKey` and the `sourceIds` of the records it adds up. The
 * user can change the row's description, hours (quantity), rate and amount, or remove it.
 *
 * - Edits travel in `overrides.lines` (invoice-only; persisted with the draft's other overrides
 *   so a rebuilt draft keeps them). Keys are computed from the row's ORIGINAL identity (before
 *   any edit), so they stay stable while the user edits the rate.
 * - Removal travels in `leaveOut.sources`: those records are not selected, so they stay open for
 *   a later invoice (same semantics as the existing per-person leave-out).
 * - Amount is a convenience in the UI: the rate is derived as amount / hours (see
 *   `rateFromAmount`); the engine only receives rate and quantity.
 */

/** One edited row, as sent by the composer. All fields optional; absent = unchanged. */
export type InvoiceLineEdit = {
  /** `editKey` of the row (from the preview). */
  key: string;
  /** Layout the key belongs to. */
  layout: 'hour_type' | 'worker' | 'detailed';
  /** Records the row adds up when it was edited (lets the engine match a row exactly). */
  sourceIds: string[];
  /** New printed description, 1–500 characters. */
  description?: string;
  /** New unit price in minor units (per hour for hourly rows), e.g. "5000" = 50.00. */
  rateMinor?: string;
  /** New billed quantity in minutes for hourly rows (spread over the members in proportion). */
  billedMinutes?: number;
  /**
   * Currency `rateMinor` was typed in. Sent only while the invoice is converted to another
   * currency (overrides.fx): absent = the project currency. The engine ignores a rateMinor whose
   * currency is not the invoice's current one (description and hours still apply).
   */
  currency?: string;
};

/** Extra fields the preview adds to every composer row (hour-type rows and labor groups). */
export type InvoiceLineEditable = {
  editKey: string;
  sourceIds: string[];
  /** People whose records the row adds up (an hour-type row can add up several workers). */
  workerCount: number;
  /** Description printed for the row (after any edit). */
  description: string;
  /** Applied edit for this row, echoed back (absent = not edited). */
  edit?: Omit<InvoiceLineEdit, 'key' | 'layout' | 'sourceIds'>;
};

const MONEY = /^\d{1,12}(?:[.,]\d{1,2})?$/u;
const HOURS = /^\d{1,5}(?:[.,]\d{1,2})?$|^\d{1,5}:[0-5]\d$/u;

/** "45", "45.5", "45,50" → minor units "4550"; invalid → null. */
export function parseMoneyMinor(text: string): string | null {
  const value = text.trim();
  if (!MONEY.test(value)) return null;
  const [whole, fraction = ''] = value.replace(',', '.').split('.');
  return String(BigInt(whole!) * 100n + BigInt((fraction + '00').slice(0, 2)));
}

/** "12", "12.5", "12,25", "12:30" → minutes; invalid → null. */
export function parseHoursMinutes(text: string): number | null {
  const value = text.trim();
  if (!HOURS.test(value)) return null;
  if (value.includes(':')) {
    const [h, m] = value.split(':');
    return Number(h) * 60 + Number(m);
  }
  return Math.round(Number(value.replace(',', '.')) * 60);
}

/** Amount for a quantity in minutes at a rate (minor units), rounded half up to the cent. */
export function amountMinorFor(minutes: number, rateMinor: string): string {
  const total = BigInt(minutes) * BigInt(rateMinor);
  return String((total + 30n) / 60n);
}

/**
 * Rate (minor units per hour) that makes `minutes` cost `amountMinor`, rounded half up.
 * `exact` is false when no cent rate gives that amount exactly (the UI shows the real amount).
 */
export function rateFromAmount(minutes: number, amountMinor: string): { rateMinor: string; exact: boolean } | null {
  if (!Number.isSafeInteger(minutes) || minutes <= 0) return null;
  const amount = BigInt(amountMinor);
  const rate = (amount * 60n + BigInt(minutes) / 2n) / BigInt(minutes);
  return { rateMinor: String(rate), exact: amountMinorFor(minutes, String(rate)) === String(amount) };
}

/**
 * Splits `total` minutes over members in proportion to their current minutes (largest
 * remainder), so the parts add up exactly. Members with 0 minutes get 0 unless all are 0.
 */
export function spreadMinutes(total: number, members: readonly number[]): number[] {
  if (!members.length) return [];
  const sum = members.reduce((a, b) => a + b, 0);
  if (sum <= 0) return members.map((_, i) => (i === members.length - 1 ? total : 0));
  const raw = members.map((m) => (total * m) / sum);
  const parts = raw.map(Math.floor);
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    parts[i]! += 1;
    left -= 1;
  }
  return parts;
}
