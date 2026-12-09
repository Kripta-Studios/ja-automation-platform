import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  invoiceFunctionalCurrency,
  invoiceFxIssueBlockers,
  invoiceLineFx,
  invoiceSnapshotFx,
  type InvoiceFxInput,
  type PortalRepository,
} from '@ja/database';
import { canManageBilling, type Principal } from '@ja/domain';
import { convertLineEditRates, type FxApplied, type FxOverride, type FxRow } from '$lib/portal/invoice-fx';

/**
 * "Currency" on the page of a SAVED draft (fx review 2026-12-09). New invoice only links to a
 * draft that already exists for its dates, so the per-invoice currency (rate change, or back to
 * the project currency) is changed here, through the same engine path as the composer: the
 * draft is rebuilt inside `withInvoiceFx` (the rate is checked against the server's proposal;
 * the engine audits 'fx_apply' / 'fx_clear'), keeping its id, its row edits and its own edits.
 */
type Context = { sqlite: DatabaseSync; repository: PortalRepository; principal: Principal };
type Row = Record<string, unknown>;

/** Streams that may be printed in another currency (same rule as New invoice). */
const FX_STREAMS = new Set(['labor', 'expense', 'milestone']);

export type DraftCurrencyPanel = {
  invoiceId: string;
  version: number;
  /** Project (functional) currency. */
  functionalCurrency: string;
  /** Currency the draft is in now. */
  documentCurrency: string;
  /** The recorded conversion (null = the draft is in the project currency). */
  applied: FxApplied | null;
  /** The draft's lines in the project currency, for the preview before a first conversion. */
  rows: FxRow[];
  issuerId: string | null;
  /** Rates typed on rows of this draft (they are converted, or removed, with the currency). */
  typedRates: number;
};

const halfAway = (numerator: bigint, denominator: bigint): bigint => {
  const sign = numerator < 0n ? -1n : 1n;
  const abs = numerator < 0n ? -numerator : numerator;
  return sign * (abs / denominator + ((abs % denominator) * 2n >= denominator ? 1n : 0n));
};

function parse(value: unknown): Row {
  if (typeof value !== 'string' || !value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Row) : {};
  } catch {
    return {};
  }
}

const minorText = (value: unknown): string | null => {
  const text = typeof value === 'bigint' ? value.toString() : String(value ?? '');
  return /^-?\d+$/u.test(text) ? text : null;
};

type DraftRow = {
  id: string;
  state: string;
  stream_type: string;
  currency: string;
  version: number;
  snapshot_json: string | null;
  invoice_number: string | null;
  rule_currency: string | null;
  legal_entity_id: string | null;
};

function draftRow(sqlite: DatabaseSync, invoiceId: string): DraftRow | undefined {
  return sqlite
    .prepare(
      `SELECT i.id,i.state,i.stream_type,i.currency,i.version,i.snapshot_json,i.invoice_number,
              br.currency rule_currency,br.legal_entity_id
         FROM invoice i LEFT JOIN billing_rule br ON br.id=i.billing_rule_id
        WHERE i.id=?`,
    )
    .get(invoiceId) as DraftRow | undefined;
}

function lineRows(sqlite: DatabaseSync, invoiceId: string): Row[] {
  return sqlite
    .prepare(
      `SELECT id,description,source_type,source_id,quantity_numerator,quantity_denominator,
              CAST(unit_price_minor AS TEXT) unit_price_minor,CAST(subtotal_minor AS TEXT) subtotal_minor,snapshot_json
         FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
    )
    .all(invoiceId) as Row[];
}

/** The rates typed on this draft: New invoice row edits and draft-page line rates. */
function typedRateCount(snapshot: Row): number {
  const edits = Array.isArray(snapshot.lineEdits) ? (snapshot.lineEdits as Row[]) : [];
  const pricing = snapshot.linePricing && typeof snapshot.linePricing === 'object' ? (snapshot.linePricing as Record<string, Row>) : {};
  return (
    edits.filter((edit) => minorText(edit.rateMinor) !== null).length +
    Object.values(pricing).filter((edit) => edit && minorText(edit.rateMinor) !== null).length
  );
}

/** The recorded conversion of a draft as the panel shows it (same shape as New invoice's preview.fx). */
function appliedOf(snapshotJson: unknown, lines: readonly Row[]): FxApplied | null {
  const fx = invoiceSnapshotFx(snapshotJson);
  if (!fx) return null;
  return {
    functionalCurrency: fx.functionalCurrency,
    documentCurrency: fx.documentCurrency,
    rate: fx.rate,
    rateSource: fx.rateSource,
    rateDate: fx.rateDate,
    stale: fx.stale,
    staleAcknowledged: fx.staleAcknowledged,
    proposal: (fx.proposal ?? null) as FxApplied['proposal'],
    functionalSubtotalMinor: fx.functionalSubtotalMinor,
    functionalTaxMinor: fx.functionalTaxMinor,
    functionalTotalMinor: fx.functionalTotalMinor,
    lines: lines.flatMap((line) => {
      const lineFx = invoiceLineFx(line);
      if (!lineFx) return [];
      const unit = minorText(line.unit_price_minor);
      return [
        {
          sourceType: String(line.source_type ?? ''),
          sourceId: String(line.source_id ?? ''),
          description: String(line.description ?? ''),
          method: lineFx.method,
          fromUnitMinor: lineFx.sourceUnitPriceMinor,
          toUnitMinor: unit,
          fromSubtotalMinor: lineFx.sourceSubtotalMinor,
          toSubtotalMinor: minorText(line.subtotal_minor) ?? '0',
          quantityNumerator: Number(line.quantity_numerator),
          quantityDenominator: Number(line.quantity_denominator) || 1,
          // A rate typed on a row (in this currency): "Change rate" previews it converted.
          typedUnitMinor: parse(line.snapshot_json).rowEdit && unit !== lineFx.convertedUnitPriceMinor ? unit : null,
        },
      ];
    }),
    bank: { ok: fx.bank?.source !== 'missing', source: fx.bank?.source ?? 'missing' },
    blockers: invoiceFxIssueBlockers(snapshotJson),
  };
}

/** The draft's lines in the project currency (preview before a first conversion). */
function rowsOf(lines: readonly Row[]): FxRow[] {
  return lines.map((line, index) => {
    const unit = minorText(line.unit_price_minor);
    const amount = minorText(line.subtotal_minor) ?? '0';
    const numerator = Number(line.quantity_numerator);
    const denominator = Number(line.quantity_denominator) || 1;
    // Priced from its unit like the server ('unit_price'): amount = unit x quantity, exactly.
    const priced =
      unit !== null && Number.isSafeInteger(numerator) && numerator > 0 && Number.isSafeInteger(denominator) &&
      halfAway(BigInt(unit) * BigInt(numerator), BigInt(denominator)).toString() === amount;
    const time = priced && line.source_type === 'time';
    return {
      id: `${index}|${String(line.source_type ?? '')}|${String(line.source_id ?? '')}`,
      name: String(line.description ?? ''),
      hourly: time,
      minutes: time && (numerator * 60) % denominator === 0 ? (numerator * 60) / denominator : 0,
      unitMinor: priced ? unit : null,
      amountMinor: amount,
      ...(priced ? { priced: true, quantityNumerator: numerator, quantityDenominator: denominator } : {}),
    };
  });
}

/**
 * The "Currency" block of a draft's page, or null when it does not apply: not an unissued draft,
 * not owner / finance, or a stream New invoice does not convert (adjustments, recoveries).
 */
export function draftCurrencyPanel(context: Context, invoiceId: string): DraftCurrencyPanel | null {
  if (!canManageBilling(context.principal) || !['owner_admin', 'finance_admin'].includes(context.principal.role)) return null;
  const draft = draftRow(context.sqlite, invoiceId);
  if (!draft || draft.state !== 'draft' || draft.invoice_number || !FX_STREAMS.has(draft.stream_type)) return null;
  const lines = lineRows(context.sqlite, invoiceId);
  const applied = appliedOf(draft.snapshot_json, lines);
  const functionalCurrency = applied?.functionalCurrency ?? draft.rule_currency ?? invoiceFunctionalCurrency(draft);
  return {
    invoiceId,
    version: Number(draft.version),
    functionalCurrency,
    documentCurrency: String(draft.currency),
    applied,
    rows: applied ? [] : rowsOf(lines),
    issuerId: draft.legal_entity_id ? String(draft.legal_entity_id) : null,
    typedRates: typedRateCount(parse(draft.snapshot_json)),
  };
}

/** The form value `fx`: the same strict shape as New invoice's overrides.fx; null = back to the project currency. */
const fxSchema = z
  .object({
    currency: z.string().regex(/^[A-Z]{3}$/u),
    rate: z.string().trim().regex(/^\d{1,9}(?:[.,]\d{1,10})?$/u),
    source: z.enum(['ECB', 'ECB_USD_PEG', 'manual']),
    rateDate: z.iso.date().nullable(),
    staleAcknowledged: z.boolean().optional(),
    note: z.string().trim().max(500).optional(),
    invoiceDate: z.iso.date().optional(),
  })
  .strict()
  .nullable();

export class DraftCurrencyInputError extends Error {}

/** Reads the posted `fx` (JSON text; empty or "null" = back to the project currency). */
export function parseDraftCurrencyFx(text: unknown): InvoiceFxInput | null {
  const raw = typeof text === 'string' ? text.trim() : '';
  let value: unknown = null;
  if (raw && raw !== 'null') {
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      throw new DraftCurrencyInputError('The currency could not be read. Reload the page and try again.');
    }
  }
  const checked = fxSchema.safeParse(value);
  if (!checked.success) throw new DraftCurrencyInputError('Check the currency and the rate, then try again.');
  const fx = checked.data;
  if (!fx) return null;
  return {
    currency: fx.currency,
    rate: fx.rate,
    source: fx.source,
    rateDate: fx.rateDate,
    ...(fx.staleAcknowledged !== undefined ? { staleAcknowledged: fx.staleAcknowledged } : {}),
    ...(fx.note ? { note: fx.note } : {}),
    ...(fx.invoiceDate ? { invoiceDate: fx.invoiceDate } : {}),
  };
}

/**
 * Rates typed on New invoice rows (snapshot `lineEdits`) are in the draft's current currency and
 * carry no currency of their own: convert them to the new currency exactly like New invoice does
 * on Apply / Reset (convertLineEditRates); one that cannot be converted is removed (its
 * description and hours stay). Returns the snapshot text to store, or null when unchanged.
 */
function convertedLineEdits(
  snapshot: Row,
  context: Readonly<{ current: string; functional: string; appliedRate: string | null; target: FxOverride | null }>,
): { snapshotJson: string | null; converted: number; dropped: number } {
  const edits = Array.isArray(snapshot.lineEdits) ? (snapshot.lineEdits as Row[]) : [];
  const targetCurrency = context.target?.currency ?? context.functional;
  if (!edits.length || targetCurrency === context.current) return { snapshotJson: null, converted: 0, dropped: 0 };
  const typed = edits.map((edit) =>
    minorText(edit.rateMinor) === null ? edit : { ...edit, rateMinor: String(edit.rateMinor), currency: context.current },
  ) as Array<Row & { rateMinor?: string; currency?: string }>;
  const result = convertLineEditRates(typed, {
    functional: context.functional,
    appliedRate: context.appliedRate,
    target: context.target,
  });
  if (!result.converted && !result.dropped) return { snapshotJson: null, converted: 0, dropped: 0 };
  const lineEdits = result.lines.map(({ currency: _currency, ...edit }) => edit);
  return { snapshotJson: JSON.stringify({ ...snapshot, lineEdits }), ...result };
}

/**
 * Apply / change the rate of a saved draft, or take it back to the project currency (fx null).
 * One transaction: the draft's typed row rates are converted to the new currency, then the draft
 * is rebuilt at the requested rate (InvoiceFxError FX_PROPOSAL_CHANGED / FX_STALE_UNCONFIRMED /
 * FX_RATE_REQUIRED / FX_INVALID reach the caller as is). Returns the draft id (a period draft
 * may come back with a new id) and how many typed rates were converted or removed.
 */
export function changeDraftInvoiceCurrency(
  context: Context,
  invoiceId: string,
  input: Readonly<{ expectedVersion: number; fx: InvoiceFxInput | null }>,
): { id: string; ratesConverted: number; ratesRemoved: number } {
  const sqlite = context.sqlite;
  const savepoint = 'invoice_draft_currency_change';
  sqlite.exec(`SAVEPOINT ${savepoint}`);
  try {
    const draft = draftRow(sqlite, invoiceId);
    if (!draft || draft.state !== 'draft' || !FX_STREAMS.has(draft.stream_type) || draft.invoice_number)
      throw new DraftCurrencyInputError('Only an unissued draft can change its currency.');
    const snapshot = parse(draft.snapshot_json);
    const recorded = invoiceSnapshotFx(draft.snapshot_json);
    const functional = recorded?.functionalCurrency ?? draft.rule_currency ?? invoiceFunctionalCurrency(draft);
    if (input.fx && input.fx.currency === functional) throw new DraftCurrencyInputError('Choose a currency other than the project currency.');
    let converted = 0;
    let dropped = 0;
    // Nothing is written before the rebuild checks the role and the draft version.
    if (Number(draft.version) === Number(input.expectedVersion)) {
      const edits = convertedLineEdits(snapshot, {
        current: String(draft.currency),
        functional,
        appliedRate: recorded?.rate ?? null,
        target: input.fx as FxOverride | null,
      });
      if (edits.snapshotJson) {
        sqlite.prepare('UPDATE invoice SET snapshot_json=? WHERE id=? AND version=?').run(edits.snapshotJson, invoiceId, draft.version);
        converted = edits.converted;
        dropped = edits.dropped;
      }
    }
    const result = context.repository.withInvoiceFx(input.fx, () =>
      context.repository.refreshInvoiceDraft(context.principal, invoiceId, input.expectedVersion),
    );
    const rebuilt = sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(result.id) as { snapshot_json: string | null } | undefined;
    const pricingDropped = Number(parse(rebuilt?.snapshot_json).linePricingRatesDropped ?? 0);
    sqlite.exec(`RELEASE SAVEPOINT ${savepoint}`);
    return {
      id: result.id,
      ratesConverted: converted,
      ratesRemoved: dropped + (Number.isSafeInteger(pricingDropped) && pricingDropped > 0 ? pricingDropped : 0),
    };
  } catch (error) {
    try {
      sqlite.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      sqlite.exec(`RELEASE SAVEPOINT ${savepoint}`);
    } catch {
      // Keep the original error.
    }
    throw error;
  }
}
