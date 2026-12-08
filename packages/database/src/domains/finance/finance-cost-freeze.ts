/**
 * R4 freeze per invoice (plan 08 section 6). Runs inside the issue transaction, while the
 * invoice is still `approved`, right before `freezeInvoiceDirectCosts` writes the 0020 kinds.
 * For each cost line of the records on the invoice one append-only row of an R4 kind is
 * written with the original currency, the rate, its date and source; the amount in the
 * invoice currency stays in `amount_minor`. Income needs no freeze (the issued snapshot and
 * `invoice_source` hold it).
 *
 * The function also returns the mirror amounts of the 0020 kinds (`time` = pay of the entry,
 * `expense` = refund or company cost), so the previous build still reads a complete hours
 * and expenses cost after a rollback. A source with an unconverted piece gets no mirror
 * amount (the previous build then shows the cost as incomplete, which is the truth).
 *
 * Without the R4 schema nothing happens here and the old freeze runs unchanged.
 */
import type { DatabaseSync } from 'node:sqlite';
import { canonicalJson, sha256 as canonicalSha256 } from '../../core/canonical-json.ts';
import { PAY_KINDS, snapshotKindOf, type EconomicLine } from './economic-lines.ts';
import { FinanceEngine, convertCost, payRoundingLines } from './finance-engine.ts';
import { payRoundingEnabled } from './pay-terms-adapter.ts';
import { hasR4CostSnapshotSchema } from './finance-engine-schema.ts';

export type CostMirror = ReadonlyMap<string, bigint | null>;

/**
 * Cost lines that belong to one invoice (approved, not issued yet, or a recalculation).
 * `recalculate` prices an issued invoice with today's rules instead of reading its frozen
 * rows (plan 08 6.5, finance-cost-recalc.ts).
 */
export function invoiceCostLines(
  sqlite: DatabaseSync,
  invoiceId: string,
  options: Readonly<{ recalculate?: boolean }> = {},
): EconomicLine[] {
  const invoice = sqlite
    .prepare('SELECT project_id,period_start,period_end FROM invoice WHERE id=?')
    .get(invoiceId) as { project_id: string; period_start: string; period_end: string } | undefined;
  if (!invoice) return [];
  const sources = sqlite
    .prepare('SELECT source_type,source_id FROM invoice_source WHERE invoice_id=?')
    .all(invoiceId) as Array<{ source_type: string; source_id: string }>;
  const times = new Set(sources.filter((s) => s.source_type === 'time').map((s) => s.source_id));
  const expenses = new Set(sources.filter((s) => s.source_type === 'expense').map((s) => s.source_id));
  if (times.size === 0 && expenses.size === 0) return [];
  const range = sqlite
    .prepare(
      `SELECT MIN(d) start,MAX(d) end FROM (
         SELECT work_date d FROM time_entry WHERE id IN (SELECT source_id FROM invoice_source WHERE invoice_id=? AND source_type='time')
         UNION ALL
         SELECT spent_on d FROM expense WHERE id IN (SELECT source_id FROM invoice_source WHERE invoice_id=? AND source_type='expense'))`,
    )
    .get(invoiceId, invoiceId) as { start: string | null; end: string | null };
  const from = [range.start ?? invoice.period_start, invoice.period_start].sort()[0]!;
  const to = [range.end ?? invoice.period_end, invoice.period_end].sort().at(-1)!;
  return costLinesForSources(sqlite, {
    projectId: invoice.project_id,
    from,
    to,
    times,
    expenses,
    invoiceKey: invoiceId,
    ...(options.recalculate ? { liveCostInvoiceIds: new Set([invoiceId]) } : {}),
  });
}

/**
 * Cost lines of a set of records (the records of one invoice, or of a New invoice preview):
 * pay and overhead of the time entries, the worker extras of their worker-days (plus `days`),
 * the cost of the expenses, and the pay rounding per pay line of this set.
 */
export function costLinesForSources(
  sqlite: DatabaseSync,
  input: Readonly<{
    projectId: string;
    from: string;
    to: string;
    times: ReadonlySet<string>;
    expenses: ReadonlySet<string>;
    /** Extra worker-days (`${workerId}:${date}`) carried by extras lines of the set. */
    days?: ReadonlySet<string>;
    invoiceKey: string;
    /** Issued invoices whose cost is priced live (a recalculation, plan 08 6.5). */
    liveCostInvoiceIds?: ReadonlySet<string>;
  }>,
): EconomicLine[] {
  const { times, expenses } = input;
  const invoiceId = input.invoiceKey;
  const invoice = { project_id: input.projectId };
  const from = input.from;
  const to = input.to;
  const engine = new FinanceEngine(sqlite);
  const economics = engine.projectEconomics(invoice.project_id, from, to, null, {
    liveCostInvoiceIds: input.liveCostInvoiceIds ?? new Set(),
  });
  const days = new Set<string>(input.days ?? []);
  for (const line of economics.lines)
    if (line.side === 'cost' && line.source.kind === 'time' && times.has(line.source.id) && line.workerId)
      days.add(`${line.workerId}:${line.date}`);
  const selected = economics.lines.filter((line) => {
    if (line.side !== 'cost' || line.kind === 'pay_rounding') return false;
    if (line.source.kind === 'time') return times.has(line.source.id);
    if (line.source.kind === 'expense') return expenses.has(line.source.id);
    if (line.source.kind === 'extra') return Boolean(line.workerId && days.has(`${line.workerId}:${line.date}`));
    return false;
  });
  // Pay rounding per pay line of THIS invoice (the live view rounds the not-invoiced work as
  // one set; an invoice rounds its own records).
  if (payRoundingEnabled(sqlite, invoice.project_id)) {
    const pay = selected
      .filter((line) => PAY_KINDS.has(line.kind) && line.unitMinor !== null)
      .map((line) => ({
        workerId: line.workerId ?? '',
        date: line.date,
        kind: line.kind,
        rateMinor: BigInt(line.unitMinor!),
        currency: line.currency,
        minutes: Number(line.quantity),
        basis: line.basis,
        invoiceId,
        sourceId: line.source.id,
        workerName: line.workerName,
      }));
    let n = 0;
    for (const round of payRoundingLines(pay)) {
      n += 1;
      selected.push({
        id: `time:${round.sourceId}:cost:pay_rounding:${n}`,
        projectId: invoice.project_id,
        clientId: economics.clientId,
        workerId: round.workerId,
        workerName: pay.find((line) => line.workerId === round.workerId)?.workerName ?? null,
        invoiceId,
        date: round.date,
        source: { kind: 'time', id: round.sourceId, version: 1 },
        side: 'cost',
        kind: 'pay_rounding',
        name: round.kind,
        quantity: String(round.minutes),
        unit: 'minute',
        unitMinor: round.rateMinor.toString(),
        amountMinor: round.amount.toString(),
        currency: round.currency,
        convertedCurrency: economics.currency,
        ...convertCost(engine.rates, round.amount, round.currency, economics.currency, round.date),
        basis: round.basis,
        termSource: 'project',
        flags: [],
      });
    }
  }
  return selected;
}

function snapshotSourceId(invoiceId: string, line: EconomicLine): string {
  if (line.kind === 'pay_rounding')
    return `${invoiceId}:${line.workerId ?? ''}:${line.name ?? line.kind}:${line.unitMinor ?? ''}`;
  return line.source.id;
}

/**
 * Writes the rows of one cost revision. Returns the mirror amounts per `time:<id>` and
 * `expense:<id>`, or null when the R4 schema is missing.
 */
export function freezeInvoiceCostLines(
  sqlite: DatabaseSync,
  input: Readonly<{
    invoiceId: string;
    legalEntityRevisionId: string | null;
    createdAt: string;
    revision?: number;
    lines?: readonly EconomicLine[];
  }>,
): CostMirror | null {
  if (!hasR4CostSnapshotSchema(sqlite)) return null;
  const deployment = sqlite
    .prepare('SELECT tenant_id,deployment_id FROM deployment_identity WHERE singleton=1')
    .get() as { tenant_id: string; deployment_id: string } | undefined;
  if (!deployment) throw new Error('Deployment identity is not configured');
  // Cost amounts are in the project (functional) currency: an invoice printed in another
  // currency (snapshot.fx) still freezes its costs in the functional one.
  const invoice = sqlite
    .prepare(
      "SELECT project_id,COALESCE(json_extract(snapshot_json,'$.fx.functionalCurrency'),currency) currency FROM invoice WHERE id=?",
    )
    .get(input.invoiceId) as
    | { project_id: string; currency: string }
    | undefined;
  if (!invoice) throw new Error('Invoice not found');
  const revision = input.revision ?? 1;
  const lines = input.lines ?? invoiceCostLines(sqlite, input.invoiceId);
  const insert = sqlite.prepare(
    `INSERT INTO finance_internal_cost_snapshot(
       snapshot_id,tenant_id,deployment_id,project_id,legal_entity_revision_id,source_kind,source_id,
       source_version,source_hash,currency,amount_minor,effective_at,created_at,invoice_id,cost_revision,
       worker_id,line_name,quantity,quantity_unit,unit_amount_minor,original_currency,original_amount_minor,
       fx_rate_decimal,fx_rate_date,fx_source,terms_json
     ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  const mirror = new Map<string, bigint | null>();
  for (const line of lines) {
    const kind = snapshotKindOf(line);
    if (!kind) continue;
    const unconverted = line.convertedMinor === null;
    const terms = {
      kind: line.kind,
      ...(line.extraKind ? { extraKind: line.extraKind } : {}),
      date: line.date,
      basis: line.basis === 'not_invoiced' ? 'invoiced' : line.basis,
      sourceKind: line.source.kind,
      sourceId: line.source.id,
      workerName: line.workerName,
      termSource: line.termSource,
      ...(line.confirmedRateSource ? { confirmedRateSource: line.confirmedRateSource } : {}),
      flags: line.flags,
      ...(unconverted ? { unconverted: true } : {}),
    };
    const canonical = canonicalJson({
      invoiceId: input.invoiceId,
      costRevision: revision,
      lineId: line.id,
      kind,
      date: line.date,
      quantity: line.quantity,
      unitMinor: line.unitMinor,
      amountMinor: line.amountMinor,
      currency: line.currency,
      convertedMinor: line.convertedMinor,
      rate: line.rate,
      rateDate: line.rateDate,
    });
    const hash = canonicalSha256(canonical);
    insert.run(
      `finance-cost-line-${hash.slice(0, 48)}`,
      deployment.tenant_id,
      deployment.deployment_id,
      invoice.project_id,
      input.legalEntityRevisionId,
      kind,
      snapshotSourceId(input.invoiceId, line),
      line.source.version,
      hash,
      invoice.currency,
      unconverted ? 0n : BigInt(line.convertedMinor!),
      `${line.date}T00:00:00.000Z`,
      input.createdAt,
      input.invoiceId,
      revision,
      line.workerId,
      line.name === null ? null : line.name.slice(0, 200),
      Number(line.quantity),
      line.unit,
      line.unitMinor === null ? null : BigInt(line.unitMinor),
      line.currency,
      BigInt(line.amountMinor),
      line.rate,
      line.rateDate,
      unconverted ? null : line.rateSource,
      JSON.stringify(terms),
    );
    if (kind === 'pay' || kind === 'refund' || kind === 'company_expense') {
      const key = `${kind === 'pay' ? 'time' : 'expense'}:${line.source.id}`;
      const previous = mirror.has(key) ? mirror.get(key)! : 0n;
      mirror.set(key, previous === null || unconverted ? null : previous + BigInt(line.convertedMinor!));
    }
  }
  return mirror;
}
