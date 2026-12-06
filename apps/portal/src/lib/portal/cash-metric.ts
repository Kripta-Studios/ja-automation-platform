export type CashMetric =
  | 'expectedInMinor'
  | 'expectedOutMinor'
  | 'expectedNetMinor'
  | 'actualNetMinor'
  | 'unconfirmedMinor';

export function cashBucket(item: {
  basis: string;
  amountMinor: string;
}): Exclude<CashMetric, 'expectedNetMinor'> {
  if (item.basis === 'actual') return 'actualNetMinor';
  if (item.basis === 'needs_confirmation') return 'unconfirmedMinor';
  return BigInt(item.amountMinor) >= 0n ? 'expectedInMinor' : 'expectedOutMinor';
}

export function contributesToCashMetric(
  item: { basis: string; amountMinor: string },
  metric: CashMetric,
) {
  const bucket = cashBucket(item);
  return (
    bucket === metric ||
    (metric === 'expectedNetMinor' &&
      (bucket === 'expectedInMinor' || bucket === 'expectedOutMinor'))
  );
}
