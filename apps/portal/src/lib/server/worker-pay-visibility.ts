/**
 * Owner request 2026-11-29 (Antonny): workers must not see rates. A pay amount
 * divided by its hours IS the rate, so the person's own pay screens and their
 * downloadable statement show hours, approval and payment status only — never
 * compensation money (pay estimates, per-line pay, allowances, settlement
 * amounts). Their own expense refunds stay visible: those are receipts they
 * paid, not a rate.
 *
 * The redaction happens on the server so the amounts never reach the browser
 * or the generated PDF/CSV. Owner and finance views are untouched.
 */
type Minorish = string | number | bigint | null | undefined;
type PayLike = {
  estimatedApprovedMinor?: Minorish;
  estimatedPendingMinor?: Minorish;
  currencyBreakdown?: ReadonlyArray<Record<string, unknown>>;
  projectProgress?: ReadonlyArray<Record<string, unknown>>;
  extras?: ReadonlyArray<Record<string, unknown>>;
  [key: string]: unknown;
};

const COMPENSATION_KEYS = ['estimatedApprovedMinor', 'estimatedPendingMinor'] as const;
const SETTLEMENT_MONEY_KEYS = ['amountMinor', 'paidAmountMinor', 'remainingAmountMinor'] as const;

function zeroCompensation<T extends Record<string, unknown>>(row: T): T {
  const copy: Record<string, unknown> = { ...row };
  for (const key of COMPENSATION_KEYS) if (key in copy) copy[key] = '0';
  return copy as T;
}

/** Own pay with every compensation amount set to "0" (shape kept for the validators). */
export function redactOwnPay<T extends PayLike>(pay: T): T {
  return {
    ...zeroCompensation(pay),
    ...(pay.currencyBreakdown
      ? { currencyBreakdown: pay.currencyBreakdown.map((row) => zeroCompensation(row)) }
      : {}),
    ...(pay.projectProgress
      ? { projectProgress: pay.projectProgress.map((row) => zeroCompensation(row)) }
      : {}),
    // Allowances / per diem keep their count (days, months) but not their amount.
    ...(pay.extras ? { extras: pay.extras.map((row) => ({ ...row, amountMinor: '0' })) } : {}),
  } as T;
}

/** Own settlements keep project, period, state and dates; amounts become "0". */
export function redactOwnSettlements<T extends Record<string, unknown>>(
  settlements: readonly T[],
): T[] {
  return settlements.map((row) => {
    const copy: Record<string, unknown> = { ...row };
    for (const key of SETTLEMENT_MONEY_KEYS)
      if (key in copy && copy[key] !== null && copy[key] !== undefined) copy[key] = '0';
    return copy as T;
  });
}
