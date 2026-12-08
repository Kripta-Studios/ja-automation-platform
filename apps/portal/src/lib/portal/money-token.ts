/**
 * True when a display string is one whole formatted amount, e.g. "$19,031.25",
 * "EUR 1,080.00", "1.080,00 €", "-US$ 70,00" or "1 234,50 CHF".
 *
 * Used to mark generic value cells with `.ja-money` (white-space: nowrap) so a
 * narrow layout never splits an amount inside itself. Text with words, several
 * amounts ("A · B") or dates does not match and keeps its normal wrapping.
 */
const SPACE = '[\\s\\u00a0\\u202f]?';
const SIGN = '[-\\u2212+]?';
const CURRENCY = '(?:[A-Z]{1,3}\\p{Sc}|\\p{Sc}|[A-Z]{3})';
const NUMBER = "\\d{1,3}(?:[.,'\\u00a0\\u202f ]?\\d{3})*(?:[.,]\\d+)?";
const MONEY_TOKEN = new RegExp(
  `^${SIGN}${SPACE}(?:${CURRENCY}${SPACE}${SIGN}${NUMBER}|${NUMBER}${SPACE}${CURRENCY})$`,
  'u',
);

export function looksLikeMoneyToken(value: unknown): boolean {
  const text = String(value ?? '').trim();
  return text.length > 0 && text.length <= 40 && MONEY_TOKEN.test(text);
}
