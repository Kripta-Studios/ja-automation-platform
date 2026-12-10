/**
 * Per-invoice currency (FX overlay) on the New invoice composer: shared shapes and the pure
 * live-preview math (fx-contract.md / fx-api.md). The project keeps its currency (functional);
 * this one invoice is printed and paid in another (document) currency at one recorded rate.
 *
 * The preview uses the same exact helpers as the server (convertExact: half away from zero, no
 * floats; hourly amount = converted rate × minutes / 60), so what the owner sees before Apply
 * matches what the engine computes. The server re-prices authoritatively on Apply.
 */
import { CURRENCY_MINOR_DIGITS, convertExact, exactMoney, formatDecimal, isCurrency, parseRate } from '@ja/billing-engine';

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
  /** The invoice date the proposal was asked for (browser date); the server checks against it. */
  invoiceDate?: string;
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
    /** The line's quantity (hours as minutes / 60 for time lines). */
    quantityNumerator?: number;
    quantityDenominator?: number;
    /** A rate the owner typed on this row (in the document currency), when it differs from the conversion. */
    typedUnitMinor?: string | null;
  }>;
  bank?: { ok: boolean; source: 'own' | 'issuer_group' | 'standard' | 'missing' };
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
  /**
   * Priced from its unit like the server ('unit_price' lines): amount = converted unit ×
   * quantityNumerator / quantityDenominator (exact, half away), so the preview equals the server.
   */
  priced?: boolean;
  quantityNumerator?: number;
  quantityDenominator?: number;
  /**
   * A rate the owner typed on this row and the currency it was typed in: a new rate converts
   * it exactly like Apply does (convertTypedRate), instead of converting the original price.
   */
  typedUnit?: { minor: string; currency: string };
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

/** A document-currency amount back in the functional currency at `rate` (half away, like the server). */
export function inverseMinor(minor: string, documentCurrency: string, functional: string, rate: string): string | null {
  if (!isCurrency(documentCurrency) || !isCurrency(functional) || documentCurrency === functional) return null;
  const parsed = parseRate(normalizeRate(rate) ?? '');
  if (!parsed || parsed.units <= 0n || !/^-?\d+$/u.test(minor)) return null;
  const numerator = BigInt(minor) * 10n ** BigInt(parsed.scale) * 10n ** BigInt(CURRENCY_MINOR_DIGITS[functional]);
  const denominator = parsed.units * 10n ** BigInt(CURRENCY_MINOR_DIGITS[documentCurrency]);
  return halfAway(numerator, denominator).toString();
}

/**
 * A rate the owner typed on a row, in the invoice's new currency (Apply / Change / Reset of the
 * per-invoice currency). `typedIn` is the currency it was typed in, `target` the new invoice
 * currency; `appliedRate` the conversion in force (to read a document-currency rate back) and
 * `newRate` the rate being applied. Same currency: unchanged. Project currency -> document:
 * converted at the new rate. Document -> project: converted back. Document -> another document
 * currency: back, then forward. Null when it cannot be converted (the rate is then dropped).
 */
export function convertTypedRate(
  minor: string,
  typedIn: string,
  target: string,
  functional: string,
  appliedRate: string | null,
  newRate: string | null,
): string | null {
  if (typedIn === target) return minor;
  const base = typedIn === functional ? minor : appliedRate ? inverseMinor(minor, typedIn, functional, appliedRate) : null;
  if (base === null) return null;
  if (target === functional) return base;
  return newRate ? convertMinor(base, functional, target, newRate) : null;
}

/**
 * Row edits when the invoice currency changes: each typed rate is converted (convertTypedRate)
 * and tagged with the new currency; one that cannot be converted is dropped (its description
 * and hours stay). Counts what was converted and dropped, for the note on screen.
 */
export function convertLineEditRates<T extends { rateMinor?: string; currency?: string }>(
  lines: readonly T[],
  context: Readonly<{ functional: string; appliedRate: string | null; target: FxOverride | null }>,
): { lines: T[]; converted: number; dropped: number } {
  const target = context.target?.currency ?? context.functional;
  let converted = 0;
  let dropped = 0;
  const next = lines.map((item) => {
    const { currency, ...rest } = item;
    if (rest.rateMinor === undefined) return rest as T;
    const typedIn = currency ?? context.functional;
    const rate = convertTypedRate(rest.rateMinor, typedIn, target, context.functional, context.appliedRate, context.target?.rate ?? null);
    if (rate === null) {
      dropped++;
      const { rateMinor: _rate, ...kept } = rest;
      return kept as T;
    }
    if (typedIn !== target) converted++;
    return (target === context.functional ? { ...rest, rateMinor: rate } : { ...rest, rateMinor: rate, currency: target }) as T;
  });
  return { lines: next, converted, dropped };
}

/**
 * Live preview per row: unit rate converted, then (hourly) amount = converted rate × minutes / 60
 * so the printed rate × hours equals the amount; other rows convert the amount itself. A row
 * with a typed rate (typedUnit) previews that rate converted like Apply converts it.
 */
export function previewFxRows(
  rows: readonly FxRow[],
  from: string,
  to: string,
  rate: string,
  appliedRate: string | null = null,
): FxPreviewRow[] {
  return rows.map((row) => {
    // A typed rate that cannot be converted is dropped by Apply: preview the original price.
    const toUnit =
      (row.typedUnit ? convertTypedRate(row.typedUnit.minor, row.typedUnit.currency, to, from, appliedRate, rate) : null) ??
      convertMinor(row.unitMinor, from, to, rate);
    const numerator = row.quantityNumerator ?? 0;
    const denominator = row.quantityDenominator ?? 0;
    const byQuantity =
      (row.priced || row.hourly) && toUnit !== null && Number.isSafeInteger(numerator) && numerator > 0 &&
      Number.isSafeInteger(denominator) && denominator > 0;
    const byRate = row.hourly && toUnit !== null && row.minutes > 0;
    const toAmount = byQuantity
      ? halfAway(BigInt(toUnit!) * BigInt(numerator), BigInt(denominator)).toString()
      : byRate
        ? halfAway(BigInt(toUnit!) * BigInt(row.minutes), 60n).toString()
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
  return (applied.lines ?? []).map((line, index) => {
    // A line the server priced from its unit (hours × rate) is previewed the same way.
    const priced =
      line.method === 'unit_price' && line.fromUnitMinor !== null &&
      (line.quantityNumerator ?? 0) > 0 && (line.quantityDenominator ?? 0) > 0;
    const numerator = line.quantityNumerator ?? 0;
    const denominator = line.quantityDenominator ?? 0;
    const time = line.sourceType === 'time';
    // A rate the owner typed (in the invoice currency): the project-currency side shows that rate
    // read back at the applied rate (EUR 50.00/h, not the project's EUR 45.00/h), so "from" and
    // "to" in the "Change rate" preview describe the same price.
    const typedFrom =
      priced && line.typedUnitMinor
        ? inverseMinor(line.typedUnitMinor, applied.documentCurrency, applied.functionalCurrency, applied.rate)
        : null;
    return {
      id: `${index}|${line.sourceType}|${line.sourceId}`,
      name: line.description,
      hourly: priced && time,
      minutes: priced && time && (numerator * 60) % denominator === 0 ? (numerator * 60) / denominator : 0,
      unitMinor: typedFrom ?? line.fromUnitMinor,
      amountMinor:
        typedFrom !== null
          ? halfAway(BigInt(typedFrom) * BigInt(numerator), BigInt(denominator)).toString()
          : line.fromSubtotalMinor,
      ...(priced ? { priced: true, quantityNumerator: numerator, quantityDenominator: denominator } : {}),
      ...(priced && line.typedUnitMinor ? { typedUnit: { minor: line.typedUnitMinor, currency: applied.documentCurrency } } : {}),
    };
  });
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
