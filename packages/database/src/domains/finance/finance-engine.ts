import { datedPolicyTable } from '../commercial/policy-dates.ts';
/**
 * R4 finance engine (plan 08): builds the economic lines of a project for a period of work
 * dates and adds them up. It has no price logic of its own; each line comes from the code
 * that already prices that thing:
 *
 * | Line                         | Priced by                                                  |
 * |------------------------------|------------------------------------------------------------|
 * | Income on a live invoice     | the invoice lines (issued: frozen; draft: not invoiced yet) |
 * | Income hours, not invoiced   | PortalRepository.financeEngineUninvoicedLabor (draft steps) |
 * | Income extras, not invoiced  | clientExtraCharges (same as the draft)                      |
 * | Income expenses, top-ups     | projectFinanceCore (approved unbilled sources)              |
 * | Cost hours (pay)             | compensationAmount through projectFinanceCore               |
 * | Cost pay rounding            | ceil per worker + pay type + rate (plan 02 8.3)             |
 * | Cost extras (worker side)    | workerExtraCharges (same as My Pay)                        |
 * | Refunds, company expenses    | projectFinanceCore expense economics + rule 3.5             |
 * | Issued invoice cost          | finance_internal_cost_snapshot (R4 kinds, else old kinds)   |
 * | Income invoiced outside      | external_invoice_income (typed by owner/finance, point 26)  |
 *
 * Money is bigint inside and decimal strings in the lines. One conversion (and one half-up
 * rounding) per cost line, at the ECB rate of the work or expense date (`proposeExchangeRate`,
 * latest publication on or before that day). Live converted figures are `estimate`.
 */
import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, type Principal } from '@ja/domain';
import { convertExact, hourlyRateForMinutes, isCurrency, money, type Currency } from '@ja/money';
import { correctedExpenseIds } from '../expenses/current-expense.ts';
import { dailyMinimumHolders, dailyMinimumLineId } from '../billing/daily-minimum-holders.ts';
import { workerExtraCharges, type ExtraCharge } from '../commercial/assignment-extras.ts';
import { EXTRA_ITEM_KINDS, extraItemLabel } from '../commercial/extra-items.ts';
import { withCommercialRuleSnapshot } from '../commercial/assignment-commercial-terms.ts';
import { currentCurrencyConversion } from '../fx/currency-conversion.ts';
import { proposeExchangeRate } from '../fx/exchange-rates.ts';
import {
  claimCoverChoice,
  claimCoverFor,
  readExpenseQuantityFacts,
} from '../expenses/expense-quantity.ts';
import { EXTERNALLY_INVOICED_TIME_SQL } from '../owner/owner-time-external-mark.ts';
import {
  EXTERNALLY_INVOICED_EXPENSE_SQL,
  hasExternalIncomeSchema,
} from '../owner/external-invoice-income.ts';
import { PortalRepository } from '../../repository.ts';
import { V3Repository, type FinanceEngineCollector } from '../../v3-repository.ts';
import {
  R4_COST_SNAPSHOT_KINDS,
  type EconomicExtraKind,
  type EconomicLine,
  type EconomicLineBasis,
  type EconomicLineFlag,
  type EconomicLineKind,
  type EconomicLineState,
  type EconomicRateSource,
} from './economic-lines.ts';
import { hasR4CostSnapshotSchema, hasR4OverheadSchema } from './finance-engine-schema.ts';
import {
  currentInvoiceFunctionalAmountSql,
  functionalShareMinor,
  invoiceFunctionalCurrencySql,
  invoiceFxInverseRate,
  invoiceLineFunctionalMinor,
  invoiceSnapshotFx,
  type InvoiceSnapshotFx,
} from '../billing/invoice-fx.ts';
import { costPayCurrency, payRoundingEnabled } from './pay-terms-adapter.ts';

export const ISSUED_INVOICE_STATES: ReadonlySet<string> = new Set([
  'issued',
  'sent',
  'partially_paid',
  'paid',
  'overdue',
]);
const DEAD_INVOICE_STATES = ['void', 'cancelled', 'superseded'];

export class FinanceAccessError extends Error {}

/** Owner, finance and the read-only auditor read finance figures; nobody else. */
export function assertFinanceEngineReadable(principal: Principal): void {
  if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
    throw new FinanceAccessError('Finance role required');
}

export type ProjectEconomics = {
  projectId: string;
  projectNumber: string;
  projectName: string;
  clientId: string;
  clientName: string;
  currency: string;
  /** Work-value columns used by Money for the same project and date window. */
  workOverview: Pick<ReturnType<V3Repository['projectFinance']>,
    'revenueCandidateMinor' | 'directLaborCostMinor' | 'expenseCostMinor' | 'billingDecisionMinutes' | 'missingRateCount'>;
  lines: EconomicLine[];
  waiting: { timeCount: number; expenseCount: number };
  /** Live invoices of the project: id -> number, state and issue date. */
  invoices: Map<string, { number: string | null; state: string; issuedAt: string | null; issued: boolean }>;
  overheadOn: boolean;
};

type InvoiceRow = {
  id: string;
  state: string;
  invoice_number: string | null;
  issued_at: string | null;
  period_start: string;
  period_end: string;
  subtotal: string;
  credit_note: number;
  has_period_lines: number;
  /** Printed in another currency (snapshot.fx): the invoice snapshot, else null. */
  fx_snapshot: string | null;
  /** Current functional (project currency) subtotal of an fx invoice, else null. */
  functional_subtotal: string | null;
};

/**
 * Income of an invoice printed in another currency (fx-contract section 5): the amount stays
 * in the document currency, the converted amount is its frozen functional value at the
 * invoice's own rate. Nothing for an invoice in the project currency (lines unchanged).
 */
function invoiceFxIncome(fx: InvoiceSnapshotFx | null, functionalMinor: bigint) {
  if (!fx) return {};
  return {
    currency: fx.documentCurrency,
    convertedMinor: functionalMinor.toString(),
    rate: invoiceFxInverseRate(fx.rate),
    rateDate: fx.rateDate ?? null,
    rateSource: 'confirmed' as const,
    confirmedRateSource: fx.rateSource === 'ECB' ? ('ECB' as const) : ('manual' as const),
  };
}

type LineRow = {
  id: string;
  invoice_id: string;
  description: string;
  quantity_numerator: number;
  quantity_denominator: number;
  unit_price_minor: string;
  subtotal_minor: string;
  source_type: string;
  source_id: string;
  snapshot_json: string | null;
};

type SnapshotRow = {
  snapshot_id: string;
  source_kind: string;
  source_id: string;
  source_version: number;
  currency: string;
  amount_minor: string;
  effective_at: string;
  created_at: string;
  invoice_id: string | null;
  cost_revision: number | null;
  worker_id: string | null;
  line_name: string | null;
  quantity: number | null;
  quantity_unit: string | null;
  unit_amount_minor: string | null;
  original_currency: string | null;
  original_amount_minor: string | null;
  fx_rate_decimal: string | null;
  fx_rate_date: string | null;
  fx_source: string | null;
  terms_json: string | null;
};

const HOURS_KIND: Record<string, EconomicLineKind> = {
  regular: 'hours',
  standby: 'hours',
  overtime: 'overtime',
  double_time: 'double_time',
  travel: 'travel',
};

function parse(json: string | null): Record<string, unknown> {
  if (!json) return {};
  try {
    const value = JSON.parse(json) as unknown;
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const iso = (value: unknown): string => String(value ?? '').slice(0, 10);

/** One ECB rate per (from, to, day), cached for a read. */
export class EcbRates {
  private readonly cache = new Map<string, { rate: string; rateDate: string } | null>();
  constructor(private readonly sqlite: DatabaseSync) {}
  on(from: string, to: string, date: string): { rate: string; rateDate: string } | null {
    const key = `${from}:${to}:${date}`;
    if (!this.cache.has(key)) {
      const proposal = proposeExchangeRate(this.sqlite, from, to, date);
      this.cache.set(key, proposal ? { rate: proposal.rate, rateDate: proposal.rateDate } : null);
    }
    return this.cache.get(key) ?? null;
  }
}

/** Conversion part of a cost line: same currency, ECB of the day (estimate) or no rate. */
export function convertCost(
  rates: EcbRates,
  amountMinor: bigint,
  currency: string,
  projectCurrency: string,
  date: string,
): Pick<EconomicLine, 'convertedMinor' | 'rate' | 'rateDate' | 'rateSource' | 'state'> {
  if (currency === projectCurrency)
    return { convertedMinor: amountMinor.toString(), rate: null, rateDate: null, rateSource: 'same', state: 'final' };
  const rate = isCurrency(currency) && isCurrency(projectCurrency) ? rates.on(currency, projectCurrency, date) : null;
  if (!rate)
    return { convertedMinor: null, rate: null, rateDate: null, rateSource: null, state: 'unconverted' };
  const negative = amountMinor < 0n;
  const absolute = negative ? -amountMinor : amountMinor;
  const converted =
    absolute === 0n
      ? 0n
      : convertExact(money(currency as Currency, absolute), rate.rate, projectCurrency as Currency).target
          .minorUnits;
  return {
    convertedMinor: (negative ? -converted : converted).toString(),
    rate: rate.rate,
    rateDate: rate.rateDate,
    rateSource: 'ECB',
    state: 'estimate',
  };
}

export class FinanceEngine {
  private readonly portal: PortalRepository;
  private readonly v3: V3Repository;
  readonly rates: EcbRates;

  constructor(private readonly sqlite: DatabaseSync) {
    this.portal = new PortalRepository(sqlite);
    this.v3 = new V3Repository(sqlite);
    this.rates = new EcbRates(sqlite);
  }

  /** Projects a finance reader may see (owner, finance and auditor see every project). */
  projects(
    principal: Principal,
    filters: Readonly<{ projectId?: string; clientId?: string; includeArchived?: boolean }> = {},
  ): Array<{ id: string; currency: string; clientId: string }> {
    assertFinanceEngineReadable(principal);
    const where: string[] = [];
    const values: string[] = [];
    if (filters.projectId) {
      where.push('p.id=?');
      values.push(filters.projectId);
    }
    if (filters.clientId) {
      where.push('p.client_id=?');
      values.push(filters.clientId);
    }
    if (filters.includeArchived === false) where.push("p.status<>'archived'");
    return (
      this.sqlite
        .prepare(
          `SELECT p.id,p.currency,p.client_id clientId FROM project p
            ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY p.project_number,p.id`,
        )
        .all(...values) as Array<{ id: string; currency: string; clientId: string }>
    );
  }

  /**
   * Every economic line of one project whose date is in [from, to]. Public entry points
   * (`projects`, the API) check the principal first. The principal prices the hours that are
   * not invoiced yet (client rate reads are finance reads); without one (the issue
   * transaction, which needs the cost lines only) that income is left out.
   */
  projectEconomics(
    projectId: string,
    from: string,
    to: string,
    principal: Principal | null = null,
    /**
     * "Recalculate cost with today's rules" (plan 08 6.5): the cost of these issued invoices
     * is priced live (pay, rounding, worker extras, expenses) instead of read from their
     * frozen rows. Income is untouched.
     */
    options: Readonly<{ liveCostInvoiceIds?: ReadonlySet<string> }> = {},
  ): ProjectEconomics {
    // One rule snapshot for the whole read: the pay side (projectFinanceCore) and the income
    // not invoiced yet (the draft's rate steps) resolve the same rules for every entry.
    return withCommercialRuleSnapshot(this.sqlite, () =>
      this.readProjectEconomics(projectId, from, to, principal, options.liveCostInvoiceIds ?? new Set()),
    );
  }

  private readProjectEconomics(
    projectId: string,
    from: string,
    to: string,
    principal: Principal | null,
    liveCost: ReadonlySet<string>,
  ): ProjectEconomics {
    const project = this.sqlite
      .prepare(
        `SELECT p.id,p.project_number,p.name,p.currency,p.client_id,p.billing_model,p.fixed_price_minor,
                c.display_name client_name
           FROM project p JOIN client c ON c.id=p.client_id WHERE p.id=?`,
      )
      .get(projectId) as
      | {
          id: string;
          project_number: string;
          name: string;
          currency: string;
          client_id: string;
          billing_model: string;
          fixed_price_minor: number | null;
          client_name: string;
        }
      | undefined;
    if (!project) throw new FinanceAccessError('Project not found');
    const currency = project.currency;
    const lines: EconomicLine[] = [];
    const base = { projectId, clientId: project.client_id, convertedCurrency: currency };
    const inPeriod = (date: string) => date >= from && date <= to;
    const workerNames = new Map<string, string>();
    const workerName = (id: string | null): string | null => {
      if (!id) return null;
      if (!workerNames.has(id)) {
        const row = this.sqlite.prepare('SELECT name FROM user WHERE id=?').get(id) as { name: string } | undefined;
        workerNames.set(id, row?.name ?? '');
      }
      return workerNames.get(id) ?? null;
    };
    const counters = new Map<string, number>();
    const push = (
      line: Omit<EconomicLine, 'id' | 'projectId' | 'clientId' | 'convertedCurrency' | 'workerName'> & {
        workerName?: string | null;
      },
    ) => {
      const stem = `${line.source.kind}:${line.source.id}:${line.side}:${line.kind}`;
      const n = (counters.get(stem) ?? 0) + 1;
      counters.set(stem, n);
      lines.push({
        ...base,
        ...line,
        workerName: line.workerName ?? workerName(line.workerId),
        id: `${stem}:${n}`,
      });
    };

    // ---- Live invoices of the project overlapping the period -------------------------------
    const invoiceRows = this.sqlite
      .prepare(
        `WITH period AS (SELECT ? AS first_day, ? AS last_day)
         SELECT i.id,i.state,i.invoice_number,i.issued_at,i.period_start,i.period_end,
                CASE WHEN i.period_end>=period.first_day AND i.period_start<=period.last_day THEN 1
                     WHEN EXISTS (SELECT 1 FROM invoice_line l
                       LEFT JOIN expense e ON l.source_type='expense' AND e.id=l.source_id
                       WHERE l.invoice_id=i.id AND (
                         COALESCE(e.spent_on,json_extract(l.snapshot_json,'$.work_date'),
                           json_extract(l.snapshot_json,'$.workDate'),json_extract(l.snapshot_json,'$.due_on'))
                           BETWEEN period.first_day AND period.last_day
                         OR EXISTS (SELECT 1 FROM json_each(l.snapshot_json,'$.extraUnits') u
                           WHERE (CASE WHEN length(u.value)=7 THEN u.value||'-01' ELSE u.value END)
                                 BETWEEN period.first_day AND period.last_day))) THEN 1
                     ELSE 0 END AS has_period_lines,
                CAST(COALESCE((SELECT r.subtotal_minor FROM invoice_revision r WHERE r.invoice_id=i.id
                  ORDER BY r.revision_number DESC LIMIT 1),i.subtotal_minor) AS TEXT) subtotal,
                CASE WHEN json_extract(i.snapshot_json,'$.fx.version') IS NULL THEN NULL ELSE i.snapshot_json END fx_snapshot,
                CASE WHEN json_extract(i.snapshot_json,'$.fx.version') IS NULL THEN NULL
                     ELSE CAST(${currentInvoiceFunctionalAmountSql('i', 'subtotal', 'NULL')} AS TEXT) END functional_subtotal,
                EXISTS(SELECT 1 FROM invoice_adjustment ia WHERE ia.adjustment_invoice_id=i.id
                  AND ia.adjustment_type='credit') credit_note
           FROM invoice i CROSS JOIN period
          WHERE i.project_id=? AND i.state NOT IN (${DEAD_INVOICE_STATES.map(() => '?').join(',')})`,
      )
      .all(from, to, projectId, ...DEAD_INVOICE_STATES) as InvoiceRow[];
    const invoices: ProjectEconomics['invoices'] = new Map();
    for (const row of invoiceRows)
      invoices.set(row.id, {
        number: row.invoice_number,
        state: row.state,
        issuedAt: row.issued_at,
        issued: ISSUED_INVOICE_STATES.has(row.state),
      });
    const issued = (invoiceId: string | null | undefined): boolean =>
      Boolean(invoiceId && invoices.get(invoiceId)?.issued);
    // Cost side only: an invoice being recalculated is priced as if not issued yet.
    const costIssued = (invoiceId: string | null | undefined): boolean =>
      issued(invoiceId) && !liveCost.has(invoiceId!);

    // Credit notes: one negative income line in the month of their issue date (plan 7).
    for (const invoice of invoiceRows) {
      if (invoice.credit_note !== 1) continue;
      const date = iso(invoice.issued_at ?? invoice.period_end);
      if (!ISSUED_INVOICE_STATES.has(invoice.state) || !inPeriod(date)) continue;
      const creditFx = invoiceSnapshotFx(invoice.fx_snapshot);
      push({
        workerId: null,
        invoiceId: invoice.id,
        date,
        source: { kind: 'invoice', id: invoice.id, version: 1 },
        side: 'income',
        kind: 'credit_note',
        name: invoice.invoice_number,
        quantity: '1',
        unit: 'unit',
        unitMinor: invoice.subtotal,
        amountMinor: invoice.subtotal,
        currency,
        convertedMinor: invoice.subtotal,
        rate: null,
        rateDate: null,
        rateSource: 'same',
        state: 'frozen',
        basis: 'invoiced',
        termSource: 'invoice',
        flags: [],
        ...invoiceFxIncome(
          creditFx,
          creditFx
            ? BigInt(invoice.functional_subtotal ?? functionalShareMinor(BigInt(invoice.subtotal), creditFx).toString())
            : 0n,
        ),
      });
    }

    const overlapping = invoiceRows.filter(
      (invoice) => invoice.credit_note !== 1 && invoice.has_period_lines === 1,
    );
    const expenseDates = new Map<string, ExpenseFacts>();
    const expenseInfo = (id: string): ExpenseFacts => {
      if (!expenseDates.has(id)) {
        const row = this.sqlite
          .prepare(
            `SELECT e.spent_on,e.worker_id,e.quantity,i.kind item_kind,i.name item_name
               FROM expense e LEFT JOIN assignment_extra_item i ON i.id=e.assignment_extra_item_id
              WHERE e.id=?`,
          )
          .get(id) as
          | { spent_on: string; worker_id: string | null; quantity: number | null; item_kind: string | null; item_name: string | null }
          | undefined;
        expenseDates.set(id, {
          spentOn: row?.spent_on ?? '',
          workerId: row?.worker_id ?? null,
          quantity: row?.quantity ?? null,
          item: row?.item_kind ? { kind: row.item_kind, name: row.item_name } : null,
        });
      }
      return expenseDates.get(id)!;
    };
    for (const invoice of overlapping) {
      const frozen = ISSUED_INVOICE_STATES.has(invoice.state);
      const state: EconomicLineState = frozen ? 'frozen' : 'final';
      const basis: EconomicLineBasis = frozen ? 'invoiced' : 'not_invoiced';
      const fallbackDate = iso(invoice.issued_at ?? invoice.period_end);
      const fx = invoiceSnapshotFx(invoice.fx_snapshot);
      const rows = this.sqlite
        .prepare(
          `SELECT id,invoice_id,description,quantity_numerator,quantity_denominator,
                  CAST(unit_price_minor AS TEXT) unit_price_minor,CAST(subtotal_minor AS TEXT) subtotal_minor,
                  source_type,source_id,snapshot_json
             FROM invoice_line WHERE invoice_id=? ORDER BY rowid`,
        )
        .all(invoice.id) as LineRow[];
      let linesTotal = 0n;
      let linesFunctional = 0n;
      for (const row of rows) {
        const snapshot = parse(row.snapshot_json);
        const amount = BigInt(row.subtotal_minor);
        linesTotal += amount;
        const lineFunctional = fx ? invoiceLineFunctionalMinor(row, amount, fx) : amount;
        linesFunctional += lineFunctional;
        const fxIncome = invoiceFxIncome(fx, lineFunctional);
        const common = {
          invoiceId: invoice.id,
          side: 'income' as const,
          currency,
          rate: null,
          rateDate: null,
          rateSource: 'same' as const,
          state,
          basis,
          termSource: 'invoice' as const,
          flags: [] as EconomicLineFlag[],
        };
        if (row.source_type === 'time') {
          const date = iso(snapshot.work_date ?? fallbackDate);
          if (!inPeriod(date)) continue;
          const minutes = row.quantity_denominator === 60;
          push({
            ...common,
            workerId: snapshot.worker_id ? String(snapshot.worker_id) : null,
            date,
            source: { kind: 'time', id: row.source_id, version: Number(snapshot.sourceVersion ?? snapshot.version ?? 1) },
            kind: HOURS_KIND[String(snapshot.hoursLabel ?? 'regular')] ?? 'hours',
            name: null,
            quantity: String(row.quantity_numerator),
            unit: minutes ? 'minute' : 'unit',
            unitMinor: row.unit_price_minor,
            amountMinor: amount.toString(),
            convertedMinor: amount.toString(),
            ...fxIncome,
          });
        } else if (row.source_type === 'expense') {
          const info = expenseInfo(row.source_id);
          const date = iso(info.spentOn || fallbackDate);
          if (!inPeriod(date)) continue;
          // R1 quantity x unit: the invoice line carries the quantity when it was billed per unit.
          const billedQuantity =
            row.quantity_denominator === 1 && row.quantity_numerator > 1 ? row.quantity_numerator : info.quantity;
          push({
            ...common,
            workerId: info.workerId,
            date,
            source: { kind: 'expense', id: row.source_id, version: 1 },
            kind: 'expense_recharge',
            ...extraOfExpense(info),
            name: row.description,
            ...quantityOf(amount, billedQuantity),
            amountMinor: amount.toString(),
            convertedMinor: amount.toString(),
            ...fxIncome,
          });
        } else if (row.source_type === 'billing_adjustment' && snapshot.extraKind) {
          const units = Array.isArray(snapshot.extraUnits) ? snapshot.extraUnits.map(String) : [];
          const rate = BigInt(String(snapshot.rateMinor ?? '0'));
          // R1 named items: `extraItemKind` / `extraItemName`; pre-R1 lines only `extraKind`.
          const itemKind = economicExtraKind(snapshot.extraItemKind);
          const extraKind: EconomicExtraKind = itemKind ?? (snapshot.extraKind === 'per_diem' ? 'per_diem' : 'safety');
          const itemName = typeof snapshot.extraItemName === 'string' ? snapshot.extraItemName : null;
          const workerId = snapshot.workerId ? String(snapshot.workerId) : null;
          const month = snapshot.extraBasis === 'month';
          const exact = units.length > 0 && rate * BigInt(units.length) === amount;
          const pieces = exact
            ? units.map((unit) => ({ unit, amount: rate, quantity: 1 }))
            : [{ unit: units[0] ?? fallbackDate, amount, quantity: Math.max(units.length, 1) }];
          // fx: each piece's functional share; the last one keeps the line's exact total.
          let functionalLeft = lineFunctional;
          const pieceFunctional = pieces.map((piece, index) => {
            const value =
              index === pieces.length - 1 || !fx ? functionalLeft : functionalShareMinor(piece.amount, fx);
            functionalLeft -= value;
            return value;
          });
          for (const [index, piece] of pieces.entries()) {
            const date = month ? `${piece.unit.slice(0, 7)}-01` : iso(piece.unit);
            if (!inPeriod(date)) continue;
            push({
              ...common,
              workerId,
              date,
              source: { kind: 'extra', id: `${row.source_id}:${piece.unit}`, version: 1 },
              kind: 'extra',
              extraKind,
              name: extraItemLabel({ kind: extraKind, name: itemName }),
              quantity: String(piece.quantity),
              unit: month ? 'month' : 'day',
              unitMinor: exact ? rate.toString() : null,
              amountMinor: piece.amount.toString(),
              convertedMinor: piece.amount.toString(),
              ...invoiceFxIncome(fx, pieceFunctional[index]!),
            });
          }
        } else {
          const date = iso(snapshot.workDate ?? (row.source_type === 'milestone' ? snapshot.due_on ?? invoice.period_end : fallbackDate));
          if (!inPeriod(date)) continue;
          const kind: EconomicLineKind =
            row.source_type === 'milestone'
              ? 'milestone'
              : row.source_id.endsWith(':daily-minimum')
                ? 'minimum_top_up'
                : 'adjustment';
          push({
            ...common,
            workerId: snapshot.workerId ? String(snapshot.workerId) : null,
            date,
            source: { kind: row.source_type === 'milestone' ? 'milestone' : 'adjustment', id: row.source_id, version: Number(snapshot.version ?? 1) },
            kind,
            name: row.description,
            quantity: '1',
            unit: 'unit',
            unitMinor: amount.toString(),
            amountMinor: amount.toString(),
            convertedMinor: amount.toString(),
            ...fxIncome,
          });
        }
      }
      // A corrected issued invoice (invoice_revision) or a discount line: the difference
      // between the current subtotal and the lines keeps "income of an invoice = its subtotal".
      const difference = BigInt(invoice.subtotal) - linesTotal;
      if (difference !== 0n && inPeriod(fallbackDate))
        push({
          invoiceId: invoice.id,
          workerId: null,
          date: fallbackDate,
          source: { kind: 'invoice', id: invoice.id, version: 1 },
          side: 'income',
          kind: 'adjustment',
          name: invoice.invoice_number,
          quantity: '1',
          unit: 'unit',
          unitMinor: difference.toString(),
          amountMinor: difference.toString(),
          currency,
          convertedMinor: difference.toString(),
          rate: null,
          rateDate: null,
          rateSource: 'same',
          state,
          basis,
          termSource: 'invoice',
          flags: [],
          ...invoiceFxIncome(
            fx,
            fx ? BigInt(invoice.functional_subtotal ?? linesFunctional.toString()) - linesFunctional : 0n,
          ),
        });
    }

    // ---- Live calculation (projectFinanceCore with the pay collector) -----------------------
    const { finance, collector } = this.v3.financeEngineProjectInput(projectId, from, to);
    const outside = new Set(
      (
        this.sqlite
          .prepare(
            `SELECT t.id FROM time_entry t WHERE t.project_id=? AND t.work_date BETWEEN ? AND ?
               AND ${EXTERNALLY_INVOICED_TIME_SQL}`,
          )
          .all(projectId, from, to) as Array<{ id: string }>
      ).map((row) => row.id),
    );
    // Open point 26: hours invoiced outside whose outside amount was typed. Their income is
    // that amount and their cost counts in Profit (flag `invoiced_outside`, basis invoiced).
    const pricedOutside = this.externalIncomeLines(projectId, from, to, currency);
    const pricedTime = new Set(
      pricedOutside.filter((line) => line.source.kind === 'time').map((line) => line.source.id),
    );
    const pricedExpense = new Set(
      pricedOutside.filter((line) => line.source.kind === 'expense').map((line) => line.source.id),
    );
    for (const id of pricedTime) outside.delete(id);
    // Income is a finance read: without a principal (the issue transaction) only cost is built.
    if (principal) for (const line of pricedOutside) push(line);
    const fixedOrInternal =
      project.billing_model === 'internal' ||
      (project.billing_model === 'all_in' && project.fixed_price_minor !== null);

    // Income not invoiced yet: hours, rounding and client extras priced by the draft's steps.
    // Records on a draft / approved invoice are priced by that invoice's lines (read above).
    const heldByDraft = new Set<string>();
    for (const [invoiceId, info] of invoices) {
      if (info.issued) continue;
      for (const row of this.sqlite
        .prepare('SELECT source_type,source_id FROM invoice_source WHERE invoice_id=?')
        .all(invoiceId) as Array<{ source_type: string; source_id: string }>)
        heldByDraft.add(`${row.source_type}:${row.source_id}`);
    }
    const draftTime = new Set(
      [...heldByDraft].filter((key) => key.startsWith('time:')).map((key) => key.slice('time:'.length)),
    );
    if (!fixedOrInternal && principal) {
      const labor = this.portal.financeEngineUninvoicedLabor(principal, projectId, from, to, draftTime);
      for (const hour of labor.hours) {
        push({
          invoiceId: null,
          workerId: hour.workerId,
          date: hour.workDate,
          source: { kind: 'time', id: hour.sourceId, version: hour.sourceVersion },
          side: 'income',
          kind: HOURS_KIND[hour.hoursLabel] ?? 'hours',
          name: null,
          quantity: String(hour.minutes),
          unit: hour.unit === 'hourly' ? 'minute' : 'unit',
          unitMinor: hour.rateMinor.toString(),
          amountMinor: hour.amountMinor.toString(),
          currency,
          convertedMinor: hour.amountMinor.toString(),
          rate: null,
          rateDate: null,
          rateSource: 'same',
          state: 'final',
          basis: 'not_invoiced',
          termSource: 'project',
          flags: [],
        });
      }
      for (const round of labor.rounding)
        push({
          invoiceId: null,
          workerId: round.workerId,
          date: round.lastDate,
          source: { kind: 'time', id: round.lastSourceId, version: 1 },
          side: 'income',
          kind: 'hours_rounding',
          name: round.hoursLabel,
          quantity: String(round.minutes),
          unit: 'minute',
          unitMinor: round.rateMinor.toString(),
          amountMinor: round.amountMinor.toString(),
          currency,
          convertedMinor: round.amountMinor.toString(),
          rate: null,
          rateDate: null,
          rateSource: 'same',
          state: 'final',
          basis: 'not_invoiced',
          termSource: 'project',
          flags: [],
        });
      for (const charge of labor.extras) this.pushExtraUnits(push, charge, 'income', currency, inPeriod, null, 'not_invoiced');
    }
    if (project.billing_model !== 'internal' && principal) {
      const heldMinimums = dailyMinimumHolders(this.sqlite,projectId);
      for (const source of (finance.approvedUnbilledSources ?? []) as Array<Record<string, unknown>>) {
        const type = String(source.sourceType);
        if (type !== 'expense' && type !== 'minimum_top_up' && type !== 'milestone') continue;
        if (fixedOrInternal && type === 'minimum_top_up') continue;
        if (heldByDraft.has(`${type}:${String(source.sourceId)}`)) continue;
        if (type === 'minimum_top_up' && heldMinimums.has(dailyMinimumLineId(projectId,String(source.workerId),String(source.workDate))))
          continue;
        const amount = String(source.amountMinor ?? '0');
        const date = iso(source.spentOn ?? source.workDate ?? source.dueOn ?? to);
        if (!inPeriod(date)) continue;
        const facts = type === 'expense' ? expenseInfo(String(source.sourceId)) : null;
        push({
          invoiceId: null,
          workerId: source.workerId ? String(source.workerId) : null,
          date,
          source: {
            kind: type === 'expense' ? 'expense' : type === 'milestone' ? 'milestone' : 'adjustment',
            id: String(source.sourceId),
            version: Number(source.sourceVersion ?? 1),
          },
          side: 'income',
          kind: type === 'expense' ? 'expense_recharge' : type === 'milestone' ? 'milestone' : 'minimum_top_up',
          ...(facts ? extraOfExpense(facts) : {}),
          name: facts?.item ? extraItemLabel(facts.item) : null,
          ...quantityOf(BigInt(amount), facts?.quantity ?? null),
          amountMinor: amount,
          currency,
          convertedMinor: amount,
          rate: null,
          rateDate: null,
          rateSource: 'same',
          state: 'final',
          basis: 'not_invoiced',
          termSource: 'project',
          flags: [],
        });
      }
    }

    // ---- Cost of issued invoices: frozen rows --------------------------------------------
    const r4Schema = hasR4CostSnapshotSchema(this.sqlite);
    const revisedExpenses = correctedExpenseIds(this.sqlite, projectId);
    const frozenR4 = new Set<string>();
    if (r4Schema)
      for (const [invoiceId, info] of invoices) {
        if (!info.issued || liveCost.has(invoiceId)) continue;
        const rows = this.r4SnapshotRows(invoiceId);
        if (rows.length === 0) continue;
        frozenR4.add(invoiceId);
        for (const row of rows) {
          const terms = parse(row.terms_json);
          const date = iso(terms.date ?? row.effective_at);
          if (!inPeriod(date)) continue;
          const unconverted = terms.unconverted === true;
          const snapshot: Parameters<typeof push>[0] = {
            invoiceId,
            workerId: row.worker_id,
            workerName: typeof terms.workerName === 'string' ? terms.workerName : undefined,
            date,
            source: {
              kind: (terms.sourceKind as EconomicLine['source']['kind']) ?? 'time',
              id: String(terms.sourceId ?? row.source_id),
              version: row.source_version,
            },
            side: 'cost',
            kind: (terms.kind as EconomicLineKind) ?? 'hours',
            ...(terms.extraKind ? { extraKind: terms.extraKind as EconomicExtraKind } : {}),
            name: row.line_name,
            quantity: String(row.quantity ?? 1),
            unit: (row.quantity_unit as EconomicLine['unit']) ?? 'unit',
            unitMinor: row.unit_amount_minor,
            amountMinor: row.original_amount_minor ?? row.amount_minor,
            currency: row.original_currency ?? row.currency,
            convertedMinor: unconverted ? null : row.amount_minor,
            ...(terms.confirmedRateSource === 'ECB' || terms.confirmedRateSource === 'manual'
              ? { confirmedRateSource: terms.confirmedRateSource } : {}),
            rate: row.fx_rate_decimal,
            rateDate: row.fx_rate_date,
            rateSource: unconverted ? null : ((row.fx_source as EconomicRateSource | null) ?? 'same'),
            state: unconverted ? 'unconverted' : 'frozen',
            basis: (terms.basis as EconomicLineBasis) ?? 'invoiced',
            termSource: 'invoice',
            flags: [],
          };
          push(snapshot);
          if (snapshot.source.kind === 'expense' && revisedExpenses.has(snapshot.source.id)) {
            const reverse = (amount: string) => (-BigInt(amount)).toString();
            push({ ...snapshot, name: 'Receipt cost correction', amountMinor: reverse(snapshot.amountMinor),
              unitMinor: snapshot.unitMinor === null ? null : reverse(snapshot.unitMinor),
              convertedMinor: snapshot.convertedMinor === null ? null : reverse(snapshot.convertedMinor) });
          }
        }
      }

    // ---- Live cost: pay, overhead, rounding, worker extras, expenses ----------------------
    const overheadOn = this.overheadOn(projectId, from, to);
    const payRounding = payRoundingEnabled(this.sqlite, projectId);
    type PayLine = {
      workerId: string;
      date: string;
      kind: EconomicLineKind;
      rateMinor: bigint | null;
      currency: string;
      minutes: number;
      amount: bigint;
      basis: EconomicLineBasis;
      invoiceId: string | null;
      sourceId: string;
    };
    const livePay: PayLine[] = [];
    const payCurrencies = new Map<string, string>();
    // R1: one pay currency per person per project (project_member.pay_currency).
    const payCurrencyOn = (workerId: string, date: string): string => {
      let value = payCurrencies.get(workerId);
      if (value === undefined) {
        value = costPayCurrency(this.sqlite, { projectId, workerId, date, projectCurrency: currency });
        payCurrencies.set(workerId, value);
      }
      return value;
    };
    const daysByWorker = new Map<string, Map<string, { basis: Set<EconomicLineBasis>; invoices: Set<string> }>>();
    for (const entry of (finance.timeEconomics ?? []) as Array<Record<string, unknown>>) {
      if (entry.approved !== true) continue;
      const id = String(entry.id);
      const workerId = String(entry.workerId);
      const date = String(entry.workDate);
      const invoiceId = entry.invoiceId ? String(entry.invoiceId) : null;
      const onIssued = costIssued(invoiceId);
      const priced = pricedTime.has(id);
      const basis: EconomicLineBasis = outside.has(id)
        ? 'outside'
        : priced
          ? 'invoiced'
          : entry.billabilityState === 'non_billable'
            ? 'not_billable'
            : onIssued
              ? 'invoiced'
              : 'not_invoiced';
      const pricedFlags: EconomicLineFlag[] = priced ? ['invoiced_outside'] : [];
      if (Number(entry.actualMinutes ?? 0) > 0) {
        const days = daysByWorker.get(workerId) ?? new Map();
        const day = days.get(date) ?? { basis: new Set(), invoices: new Set() };
        day.basis.add(basis);
        if (onIssued && invoiceId) day.invoices.add(invoiceId);
        days.set(date, day);
        daysByWorker.set(workerId, days);
      }
      if (onIssued && invoiceId && frozenR4.has(invoiceId)) continue;
      if (onIssued && invoiceId) {
        const old = this.oldSnapshotAmount(invoiceId, 'time', id);
        if (old !== null) {
          push({
            invoiceId,
            workerId,
            date,
            source: { kind: 'time', id, version: Number(entry.version ?? 1) },
            side: 'cost',
            kind: 'hours',
            name: null,
            quantity: String(entry.actualMinutes ?? 0),
            unit: 'minute',
            unitMinor: null,
            amountMinor: old.toString(),
            currency,
            convertedMinor: old.toString(),
            rate: null,
            rateDate: null,
            rateSource: 'same',
            state: 'frozen',
            basis,
            termSource: 'invoice',
            flags: ['old_cost_rule'],
          });
          continue;
        }
      }
      const items = collector.payItems.get(id) ?? [];
      const topUp = collector.topUps.get(id) ?? 0n;
      items.forEach((item, index) => {
        const amount = item.amountMinor + (index === 0 ? topUp : 0n);
        const payCurrency = item.configured
          ? item.currency
          : payCurrencyOn(workerId, date);
        const kind: EconomicLineKind =
          item.payCategory === 'travel' ? 'travel' : item.payCategory === 'overtime' ? 'overtime' : 'hours';
        livePay.push({
          workerId,
          date,
          kind,
          rateMinor: item.rateMinor,
          currency: payCurrency,
          minutes: item.minutes,
          amount,
          basis,
          invoiceId,
          sourceId: id,
        });
        push({
          invoiceId,
          workerId,
          date,
          source: { kind: 'time', id, version: Number(entry.version ?? 1) },
          side: 'cost',
          kind,
          name: null,
          quantity: String(item.minutes),
          unit: 'minute',
          unitMinor: item.rateMinor === null ? null : item.rateMinor.toString(),
          amountMinor: amount.toString(),
          currency: payCurrency,
          ...convertCost(this.rates, amount, payCurrency, currency, date),
          basis,
          termSource: item.configured ? 'person' : null,
          flags: item.configured ? pricedFlags : [...pricedFlags, 'no_pay_set'],
        });
      });
      if (overheadOn.has(date)) {
        const overhead = collector.overhead.get(id) ?? 0n;
        if (overhead > 0n)
          push({
            invoiceId,
            workerId,
            date,
            source: { kind: 'time', id, version: Number(entry.version ?? 1) },
            side: 'cost',
            kind: 'overhead',
            name: null,
            quantity: String(entry.actualMinutes ?? 0),
            unit: 'minute',
            unitMinor: null,
            amountMinor: overhead.toString(),
            currency,
            convertedMinor: overhead.toString(),
            rate: null,
            rateDate: null,
            rateSource: 'same',
            state: 'final',
            basis,
            termSource: 'project',
            flags: pricedFlags,
          });
      }
    }
    if (payRounding)
      for (const round of payRoundingLines(livePay)) {
        push({
          invoiceId: round.invoiceId,
          workerId: round.workerId,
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
          ...convertCost(this.rates, round.amount, round.currency, currency, round.date),
          basis: round.basis,
          termSource: 'project',
          flags: round.basis === 'invoiced' && round.invoiceId === null ? ['invoiced_outside'] : [],
        });
      }

    // Worker extras, as they accrue: each day with approved hours of the person (plan 2.3.1).
    for (const [workerId, days] of daysByWorker) {
      const liveDays = [...days.entries()].filter(
        ([, day]) => ![...day.invoices].some((invoiceId) => invoices.get(invoiceId)?.issued),
      );
      if (liveDays.length === 0) continue;
      const charges = workerExtraCharges(this.sqlite, {
        projectId,
        workerId,
        days: liveDays.map(([date]) => date),
      });
      for (const charge of charges) {
        const basisOf = (unit: string): EconomicLineBasis => {
          const day = days.get(unit) ?? liveDays.find(([date]) => date.startsWith(unit))?.[1];
          if (!day) return 'not_invoiced';
          if (day.basis.size === 1 && day.basis.has('outside')) return 'outside';
          if (day.basis.size === 1 && day.basis.has('not_billable')) return 'not_billable';
          return 'not_invoiced';
        };
        this.pushExtraUnits(push, charge, 'cost', currency, inPeriod, basisOf, 'not_invoiced', liveDays.map(([date]) => date));
      }
    }

    // Expenses (rule 3.5): money already spent is always visible.
    for (const expense of (finance.expenseEconomics ?? []) as Array<Record<string, unknown>>) {
      if (!['approved', 'locked'].includes(String(expense.approvalState))) continue;
      const treatment = String(expense.treatment ?? '');
      const paidBy = String(expense.paidBy ?? '');
      if (paidBy === 'client' || treatment === 'client_direct') continue;
      const id = String(expense.id);
      const date = String(expense.spentOn);
      if (!inPeriod(date)) continue;
      const invoiceId = expense.invoiceId ? String(expense.invoiceId) : null;
      const onIssued = costIssued(invoiceId);

      const kind: EconomicLineKind = paidBy === 'worker' ? 'expense_refund' : 'company_expense';
      const workerId = expense.workerId ? String(expense.workerId) : null;
      const basis: EconomicLineBasis = onIssued || pricedExpense.has(id) ? 'invoiced' : 'not_invoiced';
      // A settled reimbursement correction changes current cost without rewriting the issued snapshot.
      if (!revisedExpenses.has(id) && onIssued && invoiceId && expense.correctedSettlementMinor != null) {
        const original = frozenR4.has(invoiceId)
          ? lines.filter(line => line.invoiceId === invoiceId && line.kind === 'expense_refund' &&
                line.source.kind === 'expense' && line.source.id === id)
          : [];
        const old = frozenR4.has(invoiceId) ? null : this.oldSnapshotAmount(invoiceId, 'expense', id);
        if (frozenR4.has(invoiceId) || old !== null) {
          const receiptCurrency = String(expense.reimbursementCurrency ?? expense.recordedCurrency);
          // A legacy snapshot stores only a project currency amount. Reverse it in its recorded
          // currency, then value the current entitlement independently in the receipt currency.
          const corrected = BigInt(String(expense.correctedSettlementMinor));
          const comparable = original.every(line => line.currency === receiptCurrency);
          const parts = comparable && (old === null || currency === receiptCurrency)
            ? [{ amount: corrected - original.reduce((sum,line) => sum + BigInt(line.amountMinor), old ?? 0n), unit: receiptCurrency }]
            : [...original.map(line => ({amount:-BigInt(line.amountMinor),unit:line.currency})),
                ...(old === null ? [] : [{amount:-old,unit:currency}]), {amount:corrected,unit:receiptCurrency}];
          for (const part of parts) {
            if (part.amount === 0n) continue;
            push({ invoiceId: null, workerId, date, source:{kind:'expense',id,version:1}, side:'cost', kind:'expense_refund',
              name:'Worker reimbursement correction', quantity:'1', unit:'unit',unitMinor:null, amountMinor:part.amount.toString(),
              currency:part.unit, ...convertCost(this.rates,part.amount,part.unit,currency,date), basis,termSource:null,flags:[] });
          }
        }
      }
      if (!revisedExpenses.has(id) && onIssued && invoiceId && frozenR4.has(invoiceId)) continue;
      if (!revisedExpenses.has(id) && onIssued && invoiceId) {
        const old = this.oldSnapshotAmount(invoiceId, 'expense', id);
        if (old !== null) {
          if (old !== 0n)
            push({
              invoiceId,
              workerId,
              date,
              source: { kind: 'expense', id, version: 1 },
              side: 'cost',
              kind,
              name: String(expense.description ?? ''),
              quantity: '1',
              unit: 'unit',
              unitMinor: null,
              amountMinor: old.toString(),
              currency,
              convertedMinor: old.toString(),
              rate: null,
              rateDate: null,
              rateSource: 'same',
              state: 'frozen',
              basis,
              termSource: 'invoice',
              flags: ['old_cost_rule'],
            });
          continue;
        }
      }
      // Rule 3.3 #2 (plan 02 section 10): a claim covered by the per diem is cost only when the
      // owner pays it. "Pay the per diem": the per diem line is the cost, not the claim. Not
      // chosen yet: the approved claim stands (the per diem day is held, see
      // workerExtraCharges) and waits in "To decide".
      const cover = paidBy === 'worker' ? claimCoverState(this.sqlite, id) : null;
      if (cover === 'per_diem') continue;
      const costLine = expenseCostLine(this.rates, expense, currency);
      if (!costLine) continue;
      const conversion = costLine.rateSource === 'confirmed' &&
        this.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='currency_conversion'").get()
        ? currentCurrencyConversion(this.sqlite, 'expense', id, currency)
        : null;
      const confirmedFx = conversion && conversion.sourceCurrency === costLine.currency &&
        conversion.sourceAmountMinor === costLine.amountMinor && conversion.targetAmountMinor === costLine.convertedMinor
        ? { rate: conversion.rate, rateDate: conversion.rateDate, confirmedRateSource: conversion.rateSource }
        : {};
      const line =
        cover === 'pending'
          ? {
              ...costLine,
              flags: [
                ...new Set<EconomicLineFlag>([...costLine.flags, 'claim_replaced', 'to_decide']),
              ],
            }
          : costLine;
      // R1: the worker's quantity x unit, and the named Extras item a quantity claim belongs to.
      const facts = expenseInfo(id);
      push({
        invoiceId,
        workerId,
        date,
        source: { kind: 'expense', id, version: 1 },
        side: 'cost',
        kind,
        ...extraOfExpense(facts),
        name: String(expense.description ?? ''),
        ...quantityOf(BigInt(line.amountMinor), revisedExpenses.has(id) ? Number(expense.quantity ?? 1) : facts.quantity),
        ...line,
        ...confirmedFx,
        basis,
        termSource: null,
        ...(pricedExpense.has(id) ? { flags: [...line.flags, 'invoiced_outside' as const] } : {}),
      });
    }

    // Waiting for approval: shown apart, in no total (rule 3.2 #3).
    const pending = (state: unknown) => String(state) === 'submitted';
    const waiting = {
      timeCount: ((finance.timeEconomics ?? []) as Array<Record<string, unknown>>).filter(
        (entry) => entry.approved !== true && pending(entry.approvalState),
      ).length,
      expenseCount: ((finance.expenseEconomics ?? []) as Array<Record<string, unknown>>).filter((expense) =>
        pending(expense.approvalState),
      ).length,
    };

    return {
      projectId,
      projectNumber: project.project_number,
      projectName: project.name,
      clientId: project.client_id,
      clientName: project.client_name,
      currency,
      lines,
      workOverview: {
        revenueCandidateMinor: finance.revenueCandidateMinor,
        directLaborCostMinor: finance.directLaborCostMinor,
        expenseCostMinor: finance.expenseCostMinor,
        billingDecisionMinutes: finance.billingDecisionMinutes,
        missingRateCount: finance.missingRateCount,
      },
      waiting,
      invoices,
      overheadOn: overheadOn.size > 0,
    };
  }

  /**
   * Open point 26: one income line per time entry or expense invoiced outside the system with
   * its outside amount typed, while the mark is live. Amount in the outside invoice's
   * currency, converted once at the ECB rate of the outside invoice date (an estimate; the
   * same currency is final). The line date is the work or expense date, so the income sits in
   * the same period as its cost. Without the table: no lines (today's rule).
   */
  private externalIncomeLines(
    projectId: string,
    from: string,
    to: string,
    projectCurrency: string,
  ): Array<Omit<EconomicLine, 'id' | 'projectId' | 'clientId' | 'convertedCurrency' | 'workerName'>> {
    if (!hasExternalIncomeSchema(this.sqlite)) return [];
    type Row = {
      source_id: string;
      worker_id: string | null;
      day: string;
      minutes: number | null;
      category: string | null;
      description: string | null;
      version: number;
      amount_minor: number | bigint;
      currency: string;
      invoice_date: string;
      reference: string | null;
    };
    const time = this.sqlite
      .prepare(
        `SELECT t.id source_id,t.worker_id,t.work_date day,t.minutes,t.category,NULL description,t.version,
                x.amount_minor,x.currency,x.invoice_date,x.reference
           FROM external_invoice_income x JOIN time_entry t ON t.id=x.time_entry_id
          WHERE t.project_id=? AND t.work_date BETWEEN ? AND ? AND ${EXTERNALLY_INVOICED_TIME_SQL}
          ORDER BY t.work_date,t.id`,
      )
      .all(projectId, from, to) as Row[];
    const expenses = this.sqlite
      .prepare(
        `SELECT e.id source_id,e.worker_id,e.spent_on day,NULL minutes,NULL category,e.description,e.version,
                x.amount_minor,x.currency,x.invoice_date,x.reference
           FROM external_invoice_income x JOIN expense e ON e.id=x.expense_id
          WHERE e.project_id=? AND e.spent_on BETWEEN ? AND ? AND ${EXTERNALLY_INVOICED_EXPENSE_SQL}
          ORDER BY e.spent_on,e.id`,
      )
      .all(projectId, from, to) as Row[];
    const lines: Array<Omit<EconomicLine, 'id' | 'projectId' | 'clientId' | 'convertedCurrency' | 'workerName'>> = [];
    for (const [kind, rows] of [
      ['time', time],
      ['expense', expenses],
    ] as const)
      for (const row of rows) {
        const amount = BigInt(row.amount_minor);
        const isTime = kind === 'time';
        lines.push({
          invoiceId: null,
          workerId: row.worker_id,
          date: iso(row.day),
          source: { kind, id: row.source_id, version: Number(row.version ?? 1) },
          side: 'income',
          kind: isTime ? (HOURS_KIND[String(row.category ?? 'regular')] ?? 'hours') : 'expense_recharge',
          name: row.reference,
          quantity: isTime ? String(row.minutes ?? 0) : '1',
          unit: isTime ? 'minute' : 'unit',
          unitMinor: null,
          amountMinor: amount.toString(),
          currency: row.currency,
          ...convertCost(this.rates, amount, row.currency, projectCurrency, row.invoice_date),
          basis: 'invoiced',
          termSource: null,
          flags: ['invoiced_outside'],
        });
      }
    return lines;
  }

  private pushExtraUnits(
    push: (line: Omit<EconomicLine, 'id' | 'projectId' | 'clientId' | 'convertedCurrency' | 'workerName'>) => void,
    charge: ExtraCharge,
    side: 'income' | 'cost',
    projectCurrency: string,
    inPeriod: (date: string) => boolean,
    basisOf: ((unit: string) => EconomicLineBasis) | null,
    fallbackBasis: EconomicLineBasis,
    workedDays: readonly string[] = [],
  ): void {
    // R1 named items (plan 02 section 2.3): the item's own kind and name; the worker side is
    // already in the person's pay currency (assignment_extra.worker_currency).
    const extraKind: EconomicExtraKind =
      economicExtraKind(charge.itemKind) ?? (charge.kind === 'per_diem' ? 'per_diem' : 'safety');
    const name =
      side === 'income' && charge.invoiceText
        ? charge.invoiceText
        : extraItemLabel({ kind: extraKind, name: charge.itemName });
    for (const unit of charge.units) {
      const month = charge.basis === 'month';
      const date = month
        ? ([...workedDays].sort().find((day) => day.startsWith(unit)) ?? `${unit}-01`)
        : unit;
      if (!inPeriod(date)) continue;
      const conversion =
        side === 'income'
          ? {
              convertedMinor: charge.rateMinor.toString(),
              rate: null,
              rateDate: null,
              rateSource: 'same' as const,
              state: 'final' as const,
            }
          : convertCost(this.rates, charge.rateMinor, charge.currency, projectCurrency, date);
      push({
        invoiceId: null,
        workerId: charge.workerId,
        date,
        source: { kind: 'extra', id: `${charge.extraId}:${charge.itemKey}:${unit}`, version: charge.extraVersion },
        side,
        kind: 'extra',
        extraKind,
        name,
        quantity: '1',
        unit: month ? 'month' : 'day',
        unitMinor: charge.rateMinor.toString(),
        amountMinor: charge.rateMinor.toString(),
        currency: side === 'income' ? projectCurrency : charge.currency,
        ...conversion,
        basis: basisOf ? basisOf(unit) : fallbackBasis,
        termSource: 'person',
        flags: [],
      });
    }
  }

  /** Days of the period on which "Add overhead per hour" is on for the project. */
  private overheadOn(projectId: string, from: string, to: string): Set<string> {
    const days = new Set<string>();
    if (!hasR4OverheadSchema(this.sqlite)) return days;
    const policies = this.sqlite
      .prepare(
        `SELECT effective_from,effective_to,overhead_enabled FROM ${datedPolicyTable(this.sqlite)}
          WHERE project_id=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?)
          ORDER BY effective_from,version`,
      )
      .all(projectId, to, from) as Array<{ effective_from: string; effective_to: string | null; overhead_enabled: number | null }>;
    if (!policies.some((policy) => policy.overhead_enabled === 1)) return days;
    for (let day = from; day <= to; day = nextDay(day)) {
      const policy = [...policies]
        .reverse()
        .find((row) => row.effective_from <= day && (row.effective_to === null || row.effective_to >= day));
      if (policy?.overhead_enabled === 1) days.add(day);
    }
    return days;
  }

  /** Rows of the highest cost revision of an issued invoice (plan 6.4, step 1). */
  r4SnapshotRows(invoiceId: string): SnapshotRow[] {
    if (!hasR4CostSnapshotSchema(this.sqlite)) return [];
    const kinds = R4_COST_SNAPSHOT_KINDS;
    return this.sqlite
      .prepare(
        `SELECT snapshot_id,source_kind,source_id,source_version,currency,CAST(amount_minor AS TEXT) amount_minor,
                effective_at,created_at,invoice_id,cost_revision,worker_id,line_name,quantity,quantity_unit,
                CAST(unit_amount_minor AS TEXT) unit_amount_minor,original_currency,
                CAST(original_amount_minor AS TEXT) original_amount_minor,fx_rate_decimal,fx_rate_date,fx_source,terms_json
           FROM finance_internal_cost_snapshot
          WHERE invoice_id=? AND source_kind IN (${kinds.map(() => '?').join(',')})
            AND cost_revision=(SELECT MAX(cost_revision) FROM finance_internal_cost_snapshot WHERE invoice_id=?)
          ORDER BY effective_at,snapshot_id`,
      )
      .all(invoiceId, ...kinds, invoiceId) as SnapshotRow[];
  }

  /** Old-rule frozen cost of one source of an issued invoice (plan 6.4, step 2). */
  private oldSnapshotAmount(invoiceId: string, kind: 'time' | 'expense', sourceId: string): bigint | null {
    const row = this.sqlite
      .prepare(
        `SELECT CAST(s.amount_minor AS TEXT) amount_minor
           FROM invoice_source src
           JOIN invoice i ON i.id=src.invoice_id
           JOIN finance_internal_cost_snapshot s ON s.source_kind=src.source_type AND s.source_id=src.source_id
            AND s.source_version=src.source_version AND s.currency=${invoiceFunctionalCurrencySql('i')}
            AND (src.source_hash IS NULL OR s.source_hash=src.source_hash)
          WHERE src.invoice_id=? AND src.source_type=? AND src.source_id=?
          ORDER BY s.created_at DESC LIMIT 1`,
      )
      .get(invoiceId, kind, sourceId) as { amount_minor: string } | undefined;
    return row ? BigInt(row.amount_minor) : null;
  }
}

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/**
 * C2 pay rounding (plan 02 8.3): one line per pay line = worker + pay type + hourly rate +
 * currency (+ invoice and basis, so a rounding never mixes an invoice with work outside it).
 * The line's minutes go up to the next full hour; the line amount is
 * hours(rounded) x rate - hours(real) x rate, exact.
 */
export function payRoundingLines<
  T extends {
    workerId: string;
    date: string;
    kind: EconomicLineKind;
    rateMinor: bigint | null;
    currency: string;
    minutes: number;
    basis: EconomicLineBasis;
    invoiceId: string | null;
    sourceId: string;
  },
>(lines: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const line of lines) {
    if (line.rateMinor === null || line.minutes <= 0) continue;
    const key = JSON.stringify([
      line.invoiceId,
      line.basis,
      line.workerId,
      line.kind,
      line.rateMinor.toString(),
      line.currency,
    ]);
    const group = groups.get(key) ?? [];
    group.push(line);
    groups.set(key, group);
  }
  const output: Array<{
    workerId: string;
    kind: EconomicLineKind;
    rateMinor: bigint;
    currency: string;
    minutes: number;
    amount: bigint;
    date: string;
    basis: EconomicLineBasis;
    invoiceId: string | null;
    sourceId: string;
  }> = [];
  for (const group of groups.values()) {
    const minutes = group.reduce((sum, line) => sum + line.minutes, 0);
    const rounded = Math.ceil(minutes / 60) * 60;
    if (rounded === minutes) continue;
    const first = group[0]!;
    const rate = money(first.currency as Currency, first.rateMinor!);
    const amount = hourlyRateForMinutes(rate, rounded).minorUnits - hourlyRateForMinutes(rate, minutes).minorUnits;
    const last = [...group].sort((a, b) => a.date.localeCompare(b.date) || a.sourceId.localeCompare(b.sourceId)).at(-1)!;
    output.push({
      workerId: first.workerId,
      kind: first.kind,
      rateMinor: first.rateMinor!,
      currency: first.currency,
      minutes: rounded - minutes,
      amount,
      date: last.date,
      basis: first.basis,
      invoiceId: first.invoiceId,
      sourceId: last.sourceId,
    });
  }
  return output;
}

/**
 * Cost of one approved expense (C4 refund or C5 company expense) with the rule of plan 3.5:
 * a confirmed conversion wins and is never re-converted; an unconfirmed foreign amount is an
 * ECB estimate of the expense date; a currency without a rate is "unconverted".
 */
type ExpenseFacts = Readonly<{
  spentOn: string;
  workerId: string | null;
  /** R1 quantity (NULL = a single amount). */
  quantity: number | null;
  /** The named Extras item a quantity expense is billed through (R1), if any. */
  item: Readonly<{ kind: string; name: string | null }> | null;
}>;

function economicExtraKind(value: unknown): EconomicExtraKind | null {
  return typeof value === 'string' && (EXTRA_ITEM_KINDS as readonly string[]).includes(value)
    ? (value as EconomicExtraKind)
    : null;
}

/** The Extras item of an expense line (only when the expense is billed through one). */
function extraOfExpense(facts: ExpenseFacts): { extraKind?: EconomicExtraKind } {
  const kind = facts.item ? economicExtraKind(facts.item.kind) : null;
  return kind ? { extraKind: kind } : {};
}

/**
 * Quantity x unit of an amount (R1 expense quantity): the quantity when the amount divides
 * exactly into it, else one unit of the whole amount. Never rounded.
 */
export function quantityOf(
  amount: bigint,
  quantity: number | null,
): { quantity: string; unit: 'unit'; unitMinor: string } {
  if (quantity !== null && Number.isSafeInteger(quantity) && quantity > 1 && amount % BigInt(quantity) === 0n)
    return { quantity: String(quantity), unit: 'unit', unitMinor: (amount / BigInt(quantity)).toString() };
  return { quantity: '1', unit: 'unit', unitMinor: amount.toString() };
}

/**
 * Claim cover of a worker claim for the cost side: 'per_diem' (the owner pays the per diem,
 * the claim is no cost), 'claim' (the claim is paid), 'pending' (covered, not chosen yet),
 * null (not covered by a per diem with a worker amount).
 */
function claimCoverState(
  sqlite: DatabaseSync,
  expenseId: string,
): 'per_diem' | 'claim' | 'pending' | null {
  const choice = claimCoverChoice(sqlite, expenseId);
  if (choice) return choice;
  const facts = readExpenseQuantityFacts(sqlite, expenseId);
  if (!facts || facts.who_paid !== 'worker') return null;
  return claimCoverFor(sqlite, facts).worker ? 'pending' : null;
}

export function expenseCostLine(
  rates: EcbRates,
  expense: Record<string, unknown>,
  projectCurrency: string,
): Pick<
  EconomicLine,
  'amountMinor' | 'currency' | 'convertedMinor' | 'rate' | 'rateDate' | 'rateSource' | 'state' | 'flags'
> | null {
  const recordedCurrency = String((expense.paidBy === 'worker' ? expense.reimbursementCurrency : null) ?? expense.recordedCurrency ?? projectCurrency);
  const recorded = BigInt(String(expense.recordedAmountMinor ?? '0'));
  const reimbursement =
    expense.reimbursementAmountMinor === null || expense.reimbursementAmountMinor === undefined
      ? null
      : BigInt(String(expense.reimbursementAmountMinor));
  const original = String(expense.paidBy) === 'worker' && reimbursement !== null ? reimbursement : recorded;
  if (original === 0n) return null;
  const flags: EconomicLineFlag[] = [];
  const unclassified = expense.classificationState === 'unclassified';
  if (unclassified) flags.push('unclassified', 'to_decide');
  else if (
    String(expense.treatment ?? '').startsWith('reimbursable') &&
    String(expense.revenueMinor ?? '0') === '0' &&
    !expense.invoiceId
  )
    flags.push('to_decide');
  const known = expense.costMinor === null || expense.costMinor === undefined ? null : String(expense.costMinor);
  if (recordedCurrency === projectCurrency) {
    const amount = known !== null && known !== '0' ? known : original.toString();
    return {
      amountMinor: amount,
      currency: projectCurrency,
      convertedMinor: amount,
      rate: null,
      rateDate: null,
      rateSource: 'same',
      state: 'final',
      flags,
    };
  }
  if (known !== null && known !== '0')
    return {
      amountMinor: original.toString(),
      currency: recordedCurrency,
      convertedMinor: known,
      rate: null,
      rateDate: null,
      rateSource: 'confirmed',
      state: 'final',
      flags,
    };
  const converted = convertCost(rates, original, recordedCurrency, projectCurrency, String(expense.spentOn));
  return {
    amountMinor: original.toString(),
    currency: recordedCurrency,
    ...converted,
    flags: converted.state === 'estimate' ? [...flags, 'conversion_not_confirmed'] : flags,
  };
}

export type { FinanceEngineCollector };
