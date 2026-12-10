import type { DatabaseSync } from 'node:sqlite';
import {
  convertExact,
  convertInverseExact,
  divideRounded,
  formatDecimal,
  isCurrency,
  money,
  parseRate,
  type Currency,
} from '@ja/money';
import {
  FX_STALE_BUSINESS_DAYS,
  proposeInvoiceExchangeRate,
  type InvoiceRateProposal,
  type InvoiceRateSource,
} from '../fx/exchange-rates.ts';
import { readIssuerDocumentSettings } from './issuer-document-settings.ts';
import { currentInvoiceColumnSql, invoiceRevisionsAvailable } from './invoice-current-version.ts';
import { InvoiceLineLabels } from './invoice-line-labels.ts';
import { invoiceHoursTax } from './invoice-hours-tax.ts';

/**
 * Per-invoice currency conversion (FX overlay, fx-contract.md). The project keeps its
 * (functional) currency; one invoice is printed and paid in another (document) currency. Lines
 * are built in the functional currency exactly as before, then converted at ONE recorded rate.
 * Invoices without `snapshot.fx` are untouched (byte-identical).
 */

export const INVOICE_FX_SOURCES = ['ECB', 'ECB_USD_PEG', 'manual'] as const;
export const INVOICE_FX_NOTE_MAX = 500;
/** Rate text accepted on apply: > 0, at most 9 integer digits and 10 decimals. */
const RATE_TEXT = /^\d{1,9}(?:[.,]\d{1,10})?$/u;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** What the screen sends (overrides.fx). */
export type InvoiceFxInput = Readonly<{
  currency: string;
  rate: string;
  source: InvoiceRateSource;
  rateDate: string | null;
  staleAcknowledged?: boolean;
  note?: string;
  /**
   * The invoice date the screen asked the proposal for (the browser's date). Used as the
   * proposal date when it is within one day of the server's (UTC) date, so a US evening or a
   * Dubai morning sees the same proposal as the server checks.
   */
  invoiceDate?: string;
}>;

/** The proposal date of an apply: the screen's invoice date when within one day of `serverToday`. */
export function invoiceFxProposalDate(requested: string | undefined | null, serverToday: string): string {
  if (!requested || !ISO_DATE.test(requested)) return serverToday;
  const days = (Date.parse(`${requested}T00:00:00Z`) - Date.parse(`${serverToday}T00:00:00Z`)) / 86_400_000;
  return Number.isFinite(days) && Math.abs(days) <= 1 ? requested : serverToday;
}

export type InvoiceFxProposalRecord = Readonly<{
  rate: string;
  source: 'ECB' | 'ECB_USD_PEG';
  rateDate: string;
  legs: Readonly<Record<string, string>>;
  peg: Readonly<{ pair: string; rate: string }> | null;
  businessDaysOld: number;
  stale: boolean;
}>;

/** A validated rate, ready to apply (also what a rebuild re-applies from the snapshot). */
export type ResolvedInvoiceFx = Readonly<{
  functionalCurrency: Currency;
  documentCurrency: Currency;
  rate: string;
  rateSource: InvoiceRateSource;
  rateDate: string | null;
  proposal: InvoiceFxProposalRecord | null;
  stale: boolean;
  staleAcknowledged: boolean;
  note: string | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
}>;

export type InvoiceFxBank = Readonly<{
  legalEntityId: string;
  currency: string;
  /**
   * own: a saved account for this currency (override); issuer_group: a sibling company's account
   * (owner flag); standard: the company's usual account (its own-currency settings), printed when
   * no account is saved for this currency; missing: the company has no bank account at all.
   */
  source: 'own' | 'issuer_group' | 'standard' | 'missing';
}>;

/** invoice.snapshot_json.fx */
export type InvoiceSnapshotFx = ResolvedInvoiceFx &
  Readonly<{
    version: 1;
    functionalSubtotalMinor: string;
    functionalTaxMinor: string;
    functionalTotalMinor: string;
    bank: InvoiceFxBank;
  }>;

/** invoice_line.snapshot_json.fx */
export type InvoiceLineFx = Readonly<{
  sourceCurrency: string;
  sourceUnitPriceMinor: string;
  sourceSubtotalMinor: string;
  /** Converted values right after conversion (an edit later changes the line, not these). */
  convertedUnitPriceMinor: string;
  convertedSubtotalMinor: string;
  method: 'unit_price' | 'amount' | 'original_amount';
  functionalSubtotalMinor: string;
}>;

export type InvoiceFxErrorCode =
  | 'FX_INVALID'
  | 'FX_PROPOSAL_CHANGED'
  | 'FX_STALE_UNCONFIRMED'
  | 'FX_RATE_REQUIRED'
  | 'FX_REPEAT_CHARGE_CURRENCY';

export class InvoiceFxError extends Error {
  constructor(
    readonly code: InvoiceFxErrorCode,
    message: string,
    readonly proposal: InvoiceRateProposal | null = null,
  ) {
    super(message);
    this.name = 'InvoiceFxError';
  }
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value === 'string' && value) {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** The fx block of an invoice snapshot, or null (no conversion). */
export function invoiceSnapshotFx(snapshotJson: unknown): InvoiceSnapshotFx | null {
  const fx = object(snapshotJson).fx as Partial<InvoiceSnapshotFx> | undefined;
  if (!fx || typeof fx !== 'object' || fx.version !== 1) return null;
  if (!isCurrency(fx.functionalCurrency) || !isCurrency(fx.documentCurrency)) return null;
  if (typeof fx.rate !== 'string' || !parseRate(fx.rate)) return null;
  return fx as InvoiceSnapshotFx;
}

/** The fx block of an invoice line snapshot, or null. */
export function invoiceLineFx(line: Readonly<Record<string, unknown>>): InvoiceLineFx | null {
  const fx = object(line.snapshot_json ?? line.snapshotJson).fx as Partial<InvoiceLineFx> | undefined;
  if (!fx || typeof fx !== 'object' || typeof fx.sourceUnitPriceMinor !== 'string') return null;
  return fx as InvoiceLineFx;
}

/**
 * The project (functional) currency of an invoice: authority, tax profile, PO cap, cost and
 * accounting comparisons use this, never the printed document currency.
 */
export function invoiceFunctionalCurrency(row: Readonly<{ currency?: unknown; snapshot_json?: unknown }>): string {
  return invoiceSnapshotFx(row.snapshot_json)?.functionalCurrency ?? String(row.currency);
}

/** SQL: an invoice's subtotal in the functional currency (PO cap, budget, notifications). */
export function invoiceFunctionalSubtotalSql(alias?: string): string {
  const prefix = alias ? `${alias}.` : '';
  return `COALESCE(CAST(json_extract(${prefix}snapshot_json,'$.fx.functionalSubtotalMinor') AS INTEGER),${prefix}subtotal_minor)`;
}

/** SQL: an invoice's functional (project) currency, for an invoice table alias. */
export function invoiceFunctionalCurrencySql(alias?: string): string {
  const prefix = alias ? `${alias}.` : '';
  return `COALESCE(json_extract(${prefix}snapshot_json,'$.fx.functionalCurrency'),${prefix}currency)`;
}

/**
 * SQL: the CURRENT version (migration 0092 invoice_revision) of an invoice amount in the
 * functional currency. `base` is the document-currency expression used today for the same
 * value (for example currentInvoiceColumnSql(...)); it is returned unchanged for invoices
 * without snapshot.fx, so their results are identical.
 */
export function currentInvoiceFunctionalAmountSql(
  alias: string,
  column: 'subtotal' | 'tax' | 'total',
  base: string,
  revisions = true,
): string {
  if (!/^[a-z_][a-z0-9_]*$/u.test(alias)) throw new Error('Unsafe invoice alias');
  const path = `'$.fx.functional${column.charAt(0).toUpperCase()}${column.slice(1)}Minor'`;
  const own = `CAST(json_extract(${alias}.snapshot_json,${path}) AS INTEGER)`;
  if (!revisions) return `COALESCE(${own},${base})`;
  const latest = `(SELECT CAST(json_extract(fx_version.snapshot_json,${path}) AS INTEGER) FROM invoice_revision fx_version WHERE fx_version.invoice_id=${alias}.id ORDER BY fx_version.revision_number DESC LIMIT 1)`;
  return `CASE WHEN json_extract(${alias}.snapshot_json,'$.fx.version') IS NULL THEN ${base} ELSE COALESCE(${latest},${own},${base}) END`;
}

/**
 * A document-currency amount of an fx invoice in the functional currency, keeping a full
 * amount exact: when `documentMinor` equals the document total the frozen functional total is
 * returned (no ±1 from the inverse rounding).
 */
export function functionalShareMinor(
  documentMinor: bigint,
  fx: Pick<InvoiceSnapshotFx, 'rate' | 'documentCurrency' | 'functionalCurrency'>,
  whole?: Readonly<{ documentMinor: bigint; functionalMinor: bigint }>,
): bigint {
  if (whole && documentMinor === whole.documentMinor) return whole.functionalMinor;
  if (documentMinor === 0n) return 0n;
  return functionalMinor(documentMinor, fx);
}

/**
 * Collections (payments and reversals) of an fx invoice in the functional currency, allocated in
 * proportion to the invoice (fx review 2026-12-09): after each event the functional amount
 * collected so far is round(document collected so far x functional total / document total), and
 * each event books the difference. A full payment is exactly the functional total and split
 * payments add up to it, so a paid invoice never shows a few cents left (or -0.04) after the
 * per-payment inverse-rate rounding. `documentMinor` is positive for a payment and negative for
 * a reversal; the shares returned are positive amounts in event order.
 */
export function proportionalFunctionalShares(
  documentAmounts: readonly bigint[],
  whole: Readonly<{ documentMinor: bigint; functionalMinor: bigint }>,
): bigint[] {
  const functionalAt = (cumulative: bigint) => proportionalFunctionalMinor(cumulative, whole);
  let cumulative = 0n;
  return documentAmounts.map((amount) => {
    const before = functionalAt(cumulative);
    cumulative += amount;
    const share = functionalAt(cumulative) - before;
    return share < 0n ? -share : share;
  });
}

/**
 * A cumulative document-currency amount collected on an fx invoice in the functional currency:
 * round(collected x functional total / document total), half away from zero. The total of
 * proportionalFunctionalShares up to an event equals this value of the cumulative amount.
 */
export function proportionalFunctionalMinor(
  cumulativeDocumentMinor: bigint,
  whole: Readonly<{ documentMinor: bigint; functionalMinor: bigint }>,
): bigint {
  let documentTotal = whole.documentMinor;
  let functionalTotal = whole.functionalMinor;
  if (documentTotal < 0n) {
    documentTotal = -documentTotal;
    functionalTotal = -functionalTotal;
  }
  return documentTotal === 0n ? 0n : divideRounded(cumulativeDocumentMinor * functionalTotal, documentTotal);
}

/**
 * The functional value of every payment and payment reversal of invoice `invoiceId`, keyed by
 * their ids (proportionalFunctionalShares, in received / effective order over the invoice's
 * CURRENT version). Null when the invoice is not converted (amounts are already functional).
 * The accounting pack, the pack ledger and project economics all use this one allocation.
 */
export function invoiceFxCollectionShares(sqlite: DatabaseSync, invoiceId: string): Map<string, bigint> | null {
  const documentTotal = currentInvoiceColumnSql(sqlite, 'i', 'total_minor');
  const invoice = sqlite
    .prepare(
      `SELECT i.snapshot_json,CAST(${documentTotal} AS TEXT) document_total,
              CAST(${currentInvoiceFunctionalAmountSql('i', 'total', documentTotal, invoiceRevisionsAvailable(sqlite))} AS TEXT) functional_total
         FROM invoice i WHERE i.id=?`,
    )
    .get(invoiceId) as { snapshot_json: string | null; document_total: string; functional_total: string } | undefined;
  if (!invoice || !invoiceSnapshotFx(invoice.snapshot_json)) return null;
  const events = sqlite
    .prepare(
      `SELECT id,CAST(amount_minor AS TEXT) amount_minor,at,kind FROM (
         SELECT id,amount_minor,received_at at,0 kind,created_at FROM payment WHERE invoice_id=?
         UNION ALL
         SELECT id,-amount_minor,effective_at at,1 kind,created_at FROM invoice_payment_reversal_event WHERE invoice_id=?
       ) ORDER BY at,kind,created_at,id`,
    )
    .all(invoiceId, invoiceId) as Array<{ id: string; amount_minor: string }>;
  const shares = proportionalFunctionalShares(
    events.map((event) => BigInt(event.amount_minor)),
    { documentMinor: BigInt(invoice.document_total ?? '0'), functionalMinor: BigInt(invoice.functional_total ?? '0') },
  );
  return new Map(events.map((event, index) => [event.id, shares[index]!]));
}

/**
 * The functional value of one invoice line of an fx invoice: the value written by
 * finalizeInvoiceFxLines, else the inverse conversion of its document amount.
 */
export function invoiceLineFunctionalMinor(
  line: Readonly<Record<string, unknown>>,
  documentMinor: bigint,
  fx: Pick<InvoiceSnapshotFx, 'rate' | 'documentCurrency' | 'functionalCurrency'>,
): bigint {
  const lineFx = invoiceLineFx(line);
  if (lineFx && /^-?\d+$/u.test(String(lineFx.functionalSubtotalMinor ?? ''))) return BigInt(lineFx.functionalSubtotalMinor);
  return functionalShareMinor(documentMinor, fx);
}

/**
 * The applied rate read the other way ("1 document = x functional", 10 decimals), as the
 * finance engine records the rate of a line (1 line currency = rate project currency).
 */
export function invoiceFxInverseRate(rate: string): string | null {
  const parsed = parseRate(rate);
  if (!parsed) return null;
  const scale = 10;
  const units = divideRounded(10n ** BigInt(parsed.scale + scale), parsed.units);
  return units > 0n ? formatDecimal({ units, scale }) : null;
}

/**
 * A line as the row-edit keys see it: the pre-conversion unit price, so the keys of composer row
 * edits do not change when a rate is applied, changed or reset.
 */
export function fxKeyLine<T extends Readonly<Record<string, unknown>>>(line: T): T {
  const fx = invoiceLineFx(line);
  if (!fx) return line;
  return 'unitPriceMinor' in line && !('unit_price_minor' in line)
    ? { ...line, unitPriceMinor: fx.sourceUnitPriceMinor }
    : { ...line, unit_price_minor: fx.sourceUnitPriceMinor };
}

/** Canonical text of a typed rate ("3,99020" -> "3.9902"), or null when invalid. */
export function normalizeInvoiceFxRate(text: string): string | null {
  const value = String(text ?? '').trim();
  if (!RATE_TEXT.test(value)) return null;
  const parsed = parseRate(value);
  return parsed ? formatDecimal(parsed) : null;
}

function proposalRecord(proposal: InvoiceRateProposal): InvoiceFxProposalRecord {
  return {
    rate: proposal.rate,
    source: proposal.source,
    rateDate: proposal.rateDate,
    legs: proposal.legs,
    peg: proposal.peg,
    businessDaysOld: proposal.businessDaysOld,
    stale: proposal.stale,
  };
}

/**
 * Validate a requested rate against the functional currency and (for ECB / peg sources) the
 * server's own proposal for the invoice date. A manual rate is accepted as typed.
 */
export function resolveInvoiceFx(
  sqlite: DatabaseSync,
  input: InvoiceFxInput,
  context: Readonly<{
    functionalCurrency: string;
    invoiceDate: string;
    today?: string;
    actorUserId: string | null;
    at: string;
  }>,
): ResolvedInvoiceFx {
  const functional = context.functionalCurrency;
  const document = String(input?.currency ?? '');
  if (!isCurrency(functional) || !isCurrency(document))
    throw new InvoiceFxError('FX_INVALID', 'Choose a supported currency for this invoice.');
  if (document === functional)
    throw new InvoiceFxError('FX_INVALID', 'The invoice is already in the project currency.');
  if (!(INVOICE_FX_SOURCES as readonly string[]).includes(String(input.source)))
    throw new InvoiceFxError('FX_INVALID', 'Unknown rate source.');
  const rate = normalizeInvoiceFxRate(input.rate);
  if (!rate) throw new InvoiceFxError('FX_INVALID', 'Enter the rate as a number, for example 3.9902.');
  if (input.rateDate !== null && input.rateDate !== undefined && !ISO_DATE.test(String(input.rateDate)))
    throw new InvoiceFxError('FX_INVALID', 'The rate date is invalid.');
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > INVOICE_FX_NOTE_MAX)
    throw new InvoiceFxError('FX_INVALID', `Use at most ${INVOICE_FX_NOTE_MAX} characters in the note.`);
  const today = context.today ?? context.at.slice(0, 10);
  const proposal = proposeInvoiceExchangeRate(sqlite, functional, document, context.invoiceDate, today);
  const staleAcknowledged = input.staleAcknowledged === true;
  if (input.source !== 'manual') {
    if (!proposal)
      throw new InvoiceFxError('FX_RATE_REQUIRED', 'No published rate for this currency: type the rate.');
    // USD <-> a USD-pegged currency: the rate is the peg itself, whatever the day.
    const pegOnly = proposal.source === 'ECB_USD_PEG' && !Object.keys(proposal.legs ?? {}).length;
    if (
      proposal.rate !== rate ||
      proposal.source !== input.source ||
      (!pegOnly && (input.rateDate ?? null) !== proposal.rateDate)
    )
      throw new InvoiceFxError('FX_PROPOSAL_CHANGED', 'The proposed rate changed. Check the new rate.', proposal);
    if (proposal.stale && !staleAcknowledged)
      throw new InvoiceFxError(
        'FX_STALE_UNCONFIRMED',
        `The rate is more than ${FX_STALE_BUSINESS_DAYS} business days old. Confirm it to use it.`,
        proposal,
      );
  }
  const manual = input.source === 'manual';
  return {
    functionalCurrency: functional,
    documentCurrency: document,
    rate,
    rateSource: input.source,
    rateDate: manual ? (input.rateDate ?? today) : proposal!.rateDate,
    proposal: proposal ? proposalRecord(proposal) : null,
    stale: manual ? false : proposal!.stale,
    staleAcknowledged: manual ? false : staleAcknowledged,
    note: note || null,
    confirmedBy: context.actorUserId,
    confirmedAt: context.at,
  };
}

/** The rate recorded on a draft, to apply again unchanged when it is rebuilt (never re-proposed). */
export function invoiceFxFromSnapshot(snapshotJson: unknown): ResolvedInvoiceFx | null {
  const fx = invoiceSnapshotFx(snapshotJson);
  if (!fx) return null;
  return {
    functionalCurrency: fx.functionalCurrency,
    documentCurrency: fx.documentCurrency,
    rate: fx.rate,
    rateSource: fx.rateSource,
    rateDate: fx.rateDate ?? null,
    proposal: fx.proposal ?? null,
    stale: Boolean(fx.stale),
    staleAcknowledged: Boolean(fx.staleAcknowledged),
    note: fx.note ?? null,
    confirmedBy: fx.confirmedBy ?? null,
    confirmedAt: fx.confirmedAt ?? null,
  };
}

/** Same rate, same record: used to decide whether to audit an apply / clear. */
export function sameInvoiceFx(left: ResolvedInvoiceFx | null, right: ResolvedInvoiceFx | null): boolean {
  if (!left || !right) return left === right;
  return (
    left.functionalCurrency === right.functionalCurrency &&
    left.documentCurrency === right.documentCurrency &&
    left.rate === right.rate &&
    left.rateSource === right.rateSource &&
    left.rateDate === right.rateDate &&
    left.staleAcknowledged === right.staleAcknowledged &&
    (left.note ?? null) === (right.note ?? null)
  );
}

type LineRow = {
  id: string;
  description: string;
  quantity_numerator: number;
  quantity_denominator: number;
  unit_price_minor: number | bigint;
  subtotal_minor: number | bigint;
  unit_amount_minor: number | bigint | null;
  net_amount_minor: number | bigint | null;
  gross_amount_minor: number | bigint | null;
  source_type: string;
  source_id: string;
  snapshot_json: string | null;
};

const big = (value: unknown): bigint => BigInt(String(value ?? 0));

export type AppliedInvoiceFx = Readonly<{
  documentCurrency: Currency;
  documentSubtotalMinor: bigint;
  lines: Array<{
    lineId: string;
    description: string;
    method: InvoiceLineFx['method'];
    fromUnitMinor: string;
    toUnitMinor: string;
    fromSubtotalMinor: string;
    toSubtotalMinor: string;
  }>;
}>;

/**
 * Convert every line of draft `invoiceId` (built in the functional currency) to the document
 * currency at `fx.rate` (fx-contract section 5 step 2). Writes unit and amount columns like a
 * draft line edit, plus `snapshot.fx` on each line. Returns the document subtotal.
 */
export function applyInvoiceFxToLines(
  sqlite: DatabaseSync,
  invoiceId: string,
  projectId: string,
  fx: ResolvedInvoiceFx,
): AppliedInvoiceFx {
  const functional = fx.functionalCurrency;
  const document = fx.documentCurrency;
  const lines = sqlite
    .prepare(
      `SELECT id,description,quantity_numerator,quantity_denominator,CAST(unit_price_minor AS TEXT) unit_price_minor,
              CAST(subtotal_minor AS TEXT) subtotal_minor,CAST(unit_amount_minor AS TEXT) unit_amount_minor,
              CAST(net_amount_minor AS TEXT) net_amount_minor,CAST(gross_amount_minor AS TEXT) gross_amount_minor,
              source_type,source_id,snapshot_json
         FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
    )
    .all(invoiceId) as LineRow[];
  const update = sqlite.prepare(`UPDATE invoice_line
      SET description=?,quantity_numerator=?,quantity_denominator=?,unit_price_minor=?,subtotal_minor=?,
          unit_amount_minor=CASE WHEN unit_amount_minor IS NULL THEN NULL ELSE ? END,
          net_amount_minor=CASE WHEN net_amount_minor IS NULL THEN NULL ELSE ? END,
          gross_amount_minor=CASE WHEN gross_amount_minor IS NULL THEN NULL ELSE ?+COALESCE(tax_amount_minor,tax_minor,0) END,
          snapshot_json=? WHERE id=?`);
  const convert = (value: bigint) => convertExact(money(functional, value), fx.rate, document).target.minorUnits;
  let labels: InvoiceLineLabels | null = null;
  let subtotal = 0n;
  const report: AppliedInvoiceFx['lines'] = [];
  for (const line of lines) {
    const snapshot = object(line.snapshot_json);
    if (snapshot.fx) {
      // Already converted (should not happen on a freshly built draft): keep as is.
      subtotal += big(line.subtotal_minor);
      continue;
    }
    const numerator = Number(line.quantity_numerator);
    const denominator = Number(line.quantity_denominator) || 1;
    const unit = big(line.unit_price_minor);
    const amount = big(line.subtotal_minor);
    let method: InvoiceLineFx['method'] = 'amount';
    let toUnit: bigint;
    let toAmount: bigint;
    let quantityNumerator = numerator;
    let quantityDenominator = denominator;
    let description = line.description;
    const priced =
      Number.isSafeInteger(numerator) &&
      numerator > 0 &&
      divideRounded(BigInt(numerator) * unit, BigInt(denominator)) === amount &&
      !snapshot.capApplied;
    const originalCurrency = String(snapshot.currency ?? '');
    const atCost =
      line.source_type === 'expense' &&
      originalCurrency === document &&
      snapshot.amount_minor !== undefined &&
      snapshot.project_currency_amount_minor !== undefined &&
      snapshot.project_currency_amount_minor !== null &&
      String(snapshot.billing_amount_minor ?? snapshot.project_currency_amount_minor) ===
        String(snapshot.project_currency_amount_minor) &&
      big(snapshot.billing_amount_minor ?? snapshot.project_currency_amount_minor) === amount &&
      !snapshot.capApplied &&
      snapshot.nightsLeftOpen === undefined &&
      snapshot.billedExpenseUnits === undefined;
    if (atCost) {
      // The receipt was in the document currency and is billed at cost: bill the receipt itself.
      method = 'original_amount';
      toAmount = big(snapshot.amount_minor);
      if (numerator > 0 && denominator === 1 && toAmount % BigInt(numerator) === 0n) toUnit = toAmount / BigInt(numerator);
      else {
        toUnit = toAmount;
        quantityNumerator = 1;
        quantityDenominator = 1;
      }
    } else if (priced) {
      method = 'unit_price';
      toUnit = convert(unit);
      toAmount = divideRounded(BigInt(numerator) * toUnit, BigInt(denominator));
    } else {
      toAmount = convert(amount);
      // A zero-quantity line (a day already covered) keeps its quantity and converts its price.
      if (!(numerator > 0)) toUnit = convert(unit);
      else if (numerator === denominator) toUnit = toAmount;
      else if (numerator > 0 && (toAmount * BigInt(denominator)) % BigInt(numerator) === 0n)
        toUnit = (toAmount * BigInt(denominator)) / BigInt(numerator);
      else {
        toUnit = toAmount;
        quantityNumerator = 1;
        quantityDenominator = 1;
      }
    }
    if (line.source_type === 'expense' && snapshot.id && snapshot.spent_on) {
      // An expense line prints its unit amounts: regenerate it in the document currency when it
      // still reads as the engine wrote it.
      try {
        labels ??= new InvoiceLineLabels(sqlite, projectId);
        const row = snapshot as unknown as Parameters<InvoiceLineLabels['expenseDescription']>[0];
        if (labels.expenseDescription(row, functional) === line.description) {
          const converted = {
            ...row,
            billing_amount_minor: toAmount,
            project_currency_amount_minor: toAmount,
          };
          description = labels.expenseDescription(converted, document);
        }
      } catch {
        // Keep the engine's wording.
      }
    }
    const lineFx: InvoiceLineFx = {
      sourceCurrency: functional,
      sourceUnitPriceMinor: unit.toString(),
      sourceSubtotalMinor: amount.toString(),
      convertedUnitPriceMinor: toUnit.toString(),
      convertedSubtotalMinor: toAmount.toString(),
      method,
      functionalSubtotalMinor: amount.toString(),
    };
    const nextSnapshot: Record<string, unknown> = { ...snapshot, fx: lineFx };
    if (snapshot.capApplied) {
      nextSnapshot.allocatedSubtotalMinor = toAmount.toString();
      if (snapshot.originalSubtotalMinor !== undefined)
        nextSnapshot.originalSubtotalMinor = convert(big(snapshot.originalSubtotalMinor)).toString();
    }
    update.run(
      description,
      quantityNumerator,
      quantityDenominator,
      toUnit,
      toAmount,
      toUnit,
      toAmount,
      toAmount,
      JSON.stringify(nextSnapshot),
      line.id,
    );
    subtotal += toAmount;
    report.push({
      lineId: line.id,
      description,
      method,
      fromUnitMinor: unit.toString(),
      toUnitMinor: toUnit.toString(),
      fromSubtotalMinor: amount.toString(),
      toSubtotalMinor: toAmount.toString(),
    });
  }
  return { documentCurrency: document, documentSubtotalMinor: subtotal, lines: report };
}

/**
 * The functional value of each line after the row / draft edits (fx-contract section 5 step 5):
 * an unchanged line keeps its exact source amount; an edited one is converted back. Writes the
 * line's `fx.functionalSubtotalMinor` and returns the functional subtotal.
 */
export function finalizeInvoiceFxLines(sqlite: DatabaseSync, invoiceId: string, fx: ResolvedInvoiceFx): bigint {
  const lines = sqlite
    .prepare('SELECT id,CAST(subtotal_minor AS TEXT) subtotal_minor,snapshot_json FROM invoice_line WHERE invoice_id=? ORDER BY rowid')
    .all(invoiceId) as Array<{ id: string; subtotal_minor: string; snapshot_json: string | null }>;
  const update = sqlite.prepare('UPDATE invoice_line SET snapshot_json=? WHERE id=?');
  let functional = 0n;
  for (const line of lines) {
    const snapshot = object(line.snapshot_json);
    const lineFx = snapshot.fx as InvoiceLineFx | undefined;
    const amount = big(line.subtotal_minor);
    const value =
      lineFx && String(amount) === lineFx.convertedSubtotalMinor
        ? big(lineFx.sourceSubtotalMinor)
        : functionalMinor(amount, fx);
    functional += value;
    if (lineFx && lineFx.functionalSubtotalMinor !== value.toString())
      update.run(JSON.stringify({ ...snapshot, fx: { ...lineFx, functionalSubtotalMinor: value.toString() } }), line.id);
  }
  return functional;
}

/** A document-currency amount in the functional currency (inverse conversion, half away). */
export function functionalMinor(documentMinor: bigint, fx: Pick<ResolvedInvoiceFx, 'rate' | 'documentCurrency' | 'functionalCurrency'>): bigint {
  return convertInverseExact(money(fx.documentCurrency, documentMinor), fx.rate, fx.functionalCurrency).minorUnits;
}

/** One tax rule of a tax profile (tax_component), as the invoice tax is computed with. */
export type InvoiceFxTaxComponent = Readonly<{ basisPoints: number; compound: boolean }>;

/**
 * The tax of an fx invoice in the functional (project) currency (fx review 2026-12-09): the SAME
 * tax rules the document tax uses (invoiceHoursTax: the profile's components on the taxable
 * hours lines, rounded once) applied to the functional value of each line, NOT the document tax
 * converted back. 160 h x EUR 45.00 at 21 % is EUR 7,200.00 + EUR 1,512.00 in EUR, while the AED
 * tax 6,033.22 read back at 3.9902 would be EUR 1,512.01. The functional net is the EUR value of
 * the lines (the source amounts, edited lines converted back), so the functional tax is the rate
 * on that net and functional net + tax = functional total, exactly like an invoice in the project
 * currency. Every consumer (accounting pack, finance dashboards, budgets, notifications) reads
 * this one value from snapshot.fx.functionalTaxMinor; none recomputes it.
 *
 * `lines` are invoice_line rows (id, source_type, source_id, subtotal_minor in the document
 * currency, snapshot_json); each line's functional value is its frozen `fx.functionalSubtotalMinor`
 * (finalizeInvoiceFxLines) unless `functionalOf` gives it (a corrected line on a new version).
 */
export function invoiceFxFunctionalTax(
  fx: Pick<ResolvedInvoiceFx, 'rate' | 'documentCurrency' | 'functionalCurrency'>,
  components: readonly InvoiceFxTaxComponent[],
  lines: readonly Readonly<Record<string, unknown>>[],
  functionalOf?: (line: Readonly<Record<string, unknown>>, index: number) => bigint | null | undefined,
): bigint {
  if (!components.length || !lines.length) return 0n;
  const functionalLines = lines.map((line, index) => {
    const document = /^-?\d+$/u.test(String(line.subtotal_minor ?? '')) ? BigInt(String(line.subtotal_minor)) : 0n;
    const value = functionalOf?.(line, index) ?? invoiceLineFunctionalMinor(line, document, fx);
    return {
      id: String(line.id ?? index),
      source_type: String(line.source_type ?? ''),
      source_id: String(line.source_id ?? ''),
      subtotal_minor: value.toString(),
    };
  });
  return invoiceHoursTax(fx.functionalCurrency, components, functionalLines).tax.minorUnits;
}

/**
 * invoiceFxFunctionalTax for a draft's stored lines (call after finalizeInvoiceFxLines). Zero when
 * the document tax is zero (exempt / no taxable hours), so both figures always agree on "no tax".
 */
export function invoiceFxFunctionalTaxOfDraft(
  sqlite: DatabaseSync,
  invoiceId: string,
  fx: Pick<ResolvedInvoiceFx, 'rate' | 'documentCurrency' | 'functionalCurrency'>,
  components: readonly InvoiceFxTaxComponent[],
  documentTaxMinor: bigint,
): bigint {
  if (documentTaxMinor === 0n) return 0n;
  const lines = sqlite
    .prepare(
      `SELECT id,source_type,source_id,CAST(subtotal_minor AS TEXT) subtotal_minor,snapshot_json
         FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
    )
    .all(invoiceId) as Array<Record<string, unknown>>;
  return invoiceFxFunctionalTax(fx, components, lines);
}

/** Whether a same-issuer-group entity's bank account may be printed (owner opt-in flag). */
export function invoiceFxGroupBankFallbackAllowed(): boolean {
  return process.env.JA_FX_ALLOW_GROUP_BANK_FALLBACK === '1';
}

/**
 * The company's standard account (its own-currency settings) as printed on an invoice in another
 * currency (owner decision 2026-12-10: one Bank of America account for every currency). Fields
 * that only work for one currency are left off: the ACH routing number only on USD invoices
 * (US domestic transfers), the "SWIFT code for EUR payments" only on EUR invoices, and the
 * domestic wire routing number on every non-EUR invoice (as on USD invoices). Account number,
 * SWIFT, bank name and beneficiary always print.
 */
export function standardBankForDocumentCurrency<
  T extends { bankAchRouting: string; bankWireRouting: string; bankSwiftEur: string },
>(settings: T, documentCurrency: string): T {
  const currency = documentCurrency.toUpperCase();
  return {
    ...settings,
    bankAchRouting: currency === 'USD' ? settings.bankAchRouting : '',
    bankWireRouting: currency === 'EUR' ? '' : settings.bankWireRouting,
    bankSwiftEur: currency === 'EUR' ? settings.bankSwiftEur : '',
  };
}

/**
 * Bank and company details printed on a document-currency invoice (fx-contract section 6): the
 * entity's own (entity, document currency) settings row (an optional override), else (only with
 * JA_FX_ALLOW_GROUP_BANK_FALLBACK=1) an active sibling entity of the same issuer group in that
 * currency, else the company's standard account (source 'standard', see
 * standardBankForDocumentCurrency). Only a company with no bank account at all gets 'missing'
 * (issue is then blocked with issuer_bank_details_missing_for_currency).
 */
export function readIssuerDocumentSettingsForDocument(
  sqlite: DatabaseSync,
  legalEntityId: string,
  functionalCurrency: string,
  documentCurrency: string,
): { settings: ReturnType<typeof readIssuerDocumentSettings>; bank: InvoiceFxBank } {
  const own = sqlite
    .prepare(
      `SELECT s.* FROM issuer_document_settings s JOIN deployment_identity d
         ON d.tenant_id=s.tenant_id AND d.deployment_id=s.deployment_id AND d.singleton=1
       WHERE s.legal_entity_id=? AND s.currency=?`,
    )
    .get(legalEntityId, documentCurrency) as Record<string, unknown> | undefined;
  const functionalSettings = readIssuerDocumentSettings(sqlite, legalEntityId, functionalCurrency);
  if (own && String(own.bank_account_number ?? '').trim()) {
    const pick = (column: string, fallback: string) =>
      own[column] === null || own[column] === undefined ? fallback : String(own[column]);
    return {
      settings: {
        ...functionalSettings,
        currency: documentCurrency,
        version: Number(own.version ?? 0),
        bankSwiftNumber: pick('bank_swift_number', ''),
        bankAccountNumber: pick('bank_account_number', ''),
        bankName: pick('bank_name', ''),
        beneficiary: pick('beneficiary', functionalSettings.beneficiary),
        bankAchRouting: pick('bank_ach_routing_number', ''),
        bankWireRouting: pick('bank_wire_routing_number', ''),
        bankSwiftEur: pick('bank_swift_eur', ''),
      },
      bank: { legalEntityId, currency: documentCurrency, source: 'own' },
    };
  }
  // Printing a sibling company's account on this company's invoice needs the owner's approval
  // (fx-contract section 6): off unless JA_FX_ALLOW_GROUP_BANK_FALLBACK=1.
  const sibling = !invoiceFxGroupBankFallbackAllowed()
    ? undefined
    : sqlite
    .prepare(
      `SELECT other.id FROM legal_entity me JOIN legal_entity other
         ON other.issuer_group_id=me.issuer_group_id AND other.id<>me.id
       WHERE me.id=? AND me.issuer_group_id IS NOT NULL AND other.currency=? AND other.status='active'
       ORDER BY other.code,other.id LIMIT 1`,
    )
    .get(legalEntityId, documentCurrency) as { id: string } | undefined;
  if (sibling) {
    const settings = readIssuerDocumentSettings(sqlite, sibling.id, documentCurrency);
    if (settings.bankAccountNumber.trim())
      return {
        settings: { ...settings, legalEntityId, companyDivision: functionalSettings.companyDivision },
        bank: { legalEntityId: sibling.id, currency: documentCurrency, source: 'issuer_group' },
      };
  }
  if (functionalSettings.bankAccountNumber.trim())
    return {
      settings: { ...standardBankForDocumentCurrency(functionalSettings, documentCurrency), currency: documentCurrency },
      bank: { legalEntityId, currency: functionalCurrency, source: 'standard' },
    };
  return {
    settings: functionalSettings,
    bank: { legalEntityId, currency: functionalCurrency, source: 'missing' },
  };
}

/** The issue blockers an fx draft carries (fx-contract section 5). */
export function invoiceFxIssueBlockers(snapshotJson: unknown): string[] {
  const fx = invoiceSnapshotFx(snapshotJson);
  if (!fx) return [];
  const blockers: string[] = [];
  if (fx.bank?.source === 'missing') blockers.push('issuer_bank_details_missing_for_currency');
  if (fx.stale && !fx.staleAcknowledged && fx.rateSource !== 'manual') blockers.push('fx_rate_stale_unconfirmed');
  return blockers;
}

/** The snapshot block of an applied rate. */
export function invoiceSnapshotFxBlock(
  fx: ResolvedInvoiceFx,
  totals: Readonly<{ functionalSubtotalMinor: bigint; functionalTaxMinor: bigint }>,
  bank: InvoiceFxBank,
): InvoiceSnapshotFx {
  return {
    version: 1,
    functionalCurrency: fx.functionalCurrency,
    documentCurrency: fx.documentCurrency,
    rate: fx.rate,
    rateSource: fx.rateSource,
    rateDate: fx.rateDate,
    proposal: fx.proposal,
    stale: fx.stale,
    staleAcknowledged: fx.staleAcknowledged,
    note: fx.note,
    confirmedBy: fx.confirmedBy,
    confirmedAt: fx.confirmedAt,
    functionalSubtotalMinor: totals.functionalSubtotalMinor.toString(),
    functionalTaxMinor: totals.functionalTaxMinor.toString(),
    functionalTotalMinor: (totals.functionalSubtotalMinor + totals.functionalTaxMinor).toString(),
    bank,
  };
}

/** Audit details of an apply (invoice.fx_apply). */
export function invoiceFxAuditDetails(
  projectId: string,
  fx: InvoiceSnapshotFx,
  document: Readonly<{ subtotalMinor: bigint; taxMinor: bigint }>,
) {
  return {
    projectId,
    functionalCurrency: fx.functionalCurrency,
    documentCurrency: fx.documentCurrency,
    rate: fx.rate,
    rateSource: fx.rateSource,
    rateDate: fx.rateDate,
    proposal: fx.proposal,
    stale: fx.stale,
    staleAcknowledged: fx.staleAcknowledged,
    note: fx.note,
    functionalSubtotalMinor: fx.functionalSubtotalMinor,
    functionalTaxMinor: fx.functionalTaxMinor,
    functionalTotalMinor: fx.functionalTotalMinor,
    documentSubtotalMinor: document.subtotalMinor.toString(),
    documentTaxMinor: document.taxMinor.toString(),
    documentTotalMinor: (document.subtotalMinor + document.taxMinor).toString(),
    bank: fx.bank,
  };
}
