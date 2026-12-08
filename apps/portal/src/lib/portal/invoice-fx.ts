/**
 * Per-invoice currency (FX overlay) on the New invoice composer: shared shapes and the pure
 * live-preview math (fx-contract.md / fx-api.md). The project keeps its currency (functional);
 * this one invoice is printed and paid in another (document) currency at one recorded rate.
 *
 * The preview uses the same exact helpers as the server (convertExact: half away from zero, no
 * floats; hourly amount = converted rate × minutes / 60), so what the owner sees before Apply
 * matches what the engine computes. The server re-prices authoritatively on Apply.
 */
import { convertExact, exactMoney, formatDecimal, isCurrency, parseRate } from '@ja/billing-engine';

export type FxSource = 'ECB' | 'ECB_USD_PEG' | 'manual';

/** GET /app/api/currency/rates?purpose=invoice → proposal (fx-api.md §1). */
export type FxProposal = {
  from: string;
  to: string;
  rate: string | null;
  source: 'ECB' | 'ECB_USD_PEG' | null;
  rateDate: string | null;
  stale: boolean;
  businessDaysOld: number | null;
  staleAfterBusinessDays?: number;
  manualRequired: boolean;
  legs: Record<string, string> | null;
  peg: { pair: string; rate: string } | null;
};

/** overrides.fx sent with preview / create / issue (fx-api.md §2). */
export type FxOverride = {
  currency: string;
  rate: string;
  source: FxSource;
  rateDate: string | null;
  staleAcknowledged?: boolean;
  note?: string;
};

/** preview.fx once applied (fx-api.md §2). */
export type FxApplied = {
  functionalCurrency: string;
  documentCurrency: string;
  rate: string;
  rateSource: FxSource;
  rateDate: string | null;
  stale: boolean;
  staleAcknowledged: boolean;
  proposal: FxProposal | null;
  functionalSubtotalMinor: string;
  functionalTaxMinor?: string;
  functionalTotalMinor?: string;
  /** One per invoice line. */
  lines?: Array<{
    sourceType: string;
    sourceId: string;
    description: string;
    method: 'unit_price' | 'amount' | 'original_amount';
    fromUnitMinor: string | null;
    toUnitMinor: string | null;
    fromSubtotalMinor: string;
    toSubtotalMinor: string;
  }>;
  bank?: { ok: boolean; source: 'own' | 'issuer_group' | 'missing' };
  blockers?: string[];
};

/** One composer row in the project currency, as the live preview needs it. */
export type FxRow = {
  id: string;
  name: string;
  /** Hourly rows recompute the amount from the converted rate (rate × hours = amount). */
  hourly: boolean;
  minutes: number;
  unitMinor: string | null;
  amountMinor: string;
};

export type FxPreviewRow = {
  id: string;
  name: string;
  hourly: boolean;
  fromUnitMinor: string | null;
  toUnitMinor: string | null;
  fromAmountMinor: string;
  toAmountMinor: string;
};

const RATE = /^\d{1,9}(?:[.,]\d{1,10})?$/u;

/** The rate text as the server accepts it ("3.9902"; "3,9902" is read the same), or null. */
export function normalizeRate(text: string): string | null {
  const value = String(text ?? '').trim();
  if (!RATE.test(value)) return null;
  const parsed = parseRate(value);
  return parsed ? formatDecimal(parsed) : null;
}

/** Same rate as the proposal (typed "3,99020" = "3.9902")? Then it keeps the proposal's source. */
export function sourceFor(typed: string, proposal: Pick<FxProposal, 'rate' | 'source'> | null): FxSource {
  const rate = normalizeRate(typed);
  const proposed = proposal?.rate ? normalizeRate(proposal.rate) : null;
  return rate && proposed && proposal?.source && rate === proposed ? proposal.source : 'manual';
}

const halfAway = (numerator: bigint, denominator: bigint): bigint => {
  const sign = numerator < 0n ? -1n : 1n;
  const abs = numerator < 0n ? -numerator : numerator;
  return sign * (abs / denominator + ((abs % denominator) * 2n >= denominator ? 1n : 0n));
};

/** One amount converted at `rate` (1 from = rate to), exact; null when it cannot be converted. */
export function convertMinor(minor: string | null, from: string, to: string, rate: string): string | null {
  if (minor === null || !isCurrency(from) || !isCurrency(to) || from === to) return null;
  const parsed = normalizeRate(rate);
  if (!parsed) return null;
  try {
    return convertExact(exactMoney(from, BigInt(minor)), parsed, to).target.minorUnits.toString();
  } catch {
    return null;
  }
}

/**
 * Live preview per row: unit rate converted, then (hourly) amount = converted rate × minutes / 60
 * so the printed rate × hours equals the amount; other rows convert the amount itself.
 */
export function previewFxRows(rows: readonly FxRow[], from: string, to: string, rate: string): FxPreviewRow[] {
  return rows.map((row) => {
    const toUnit = convertMinor(row.unitMinor, from, to, rate);
    const byRate = row.hourly && toUnit !== null && row.minutes > 0;
    const toAmount = byRate
      ? halfAway(BigInt(toUnit) * BigInt(row.minutes), 60n).toString()
      : (convertMinor(row.amountMinor, from, to, rate) ?? '0');
    return {
      id: row.id,
      name: row.name,
      hourly: row.hourly,
      fromUnitMinor: row.unitMinor,
      toUnitMinor: toUnit,
      fromAmountMinor: row.amountMinor,
      toAmountMinor: toAmount,
    };
  });
}

/** Rows of an applied conversion, back in the project currency (to preview a new rate). */
export function rowsFromApplied(applied: FxApplied): FxRow[] {
  return (applied.lines ?? []).map((line, index) => ({
    id: `${index}|${line.sourceType}|${line.sourceId}`,
    name: line.description,
    hourly: false,
    minutes: 0,
    unitMinor: line.fromUnitMinor,
    amountMinor: line.fromSubtotalMinor,
  }));
}

export const sumMinor = (values: readonly string[]): string =>
  values.reduce((total, value) => total + BigInt(value || '0'), 0n).toString();

/** "3.9902" → "3,9902" in es / pt. */
export const rateText = (rate: string, locale: string): string => (locale === 'en' ? rate : rate.replace('.', ','));

/** "2026-12-07" → "07/12/2026". */
export function fxDate(day: string | null): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(day ?? '');
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

/** Today in the browser, YYYY-MM-DD (the invoice date the proposal is asked for). */
export function localToday(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
