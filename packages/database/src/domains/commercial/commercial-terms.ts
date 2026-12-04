import type { DatabaseSync } from 'node:sqlite';
import { ValidationError } from '../../repository.ts';
import {
  AssignmentExpensePolicyRepository,
  type ClientRecoveryMode,
} from '../expenses/assignment-expense-policy-repository.ts';
import { loadInvoiceOverrides, overrideRateFor } from '../billing/invoice-line-overrides.ts';
import {
  resolveAssignmentCommercialTerms,
  type ClientLaborRateRow,
  type CommercialTermsIssue,
  type RuleProvenance,
  type SelectedCommercialRule,
} from './assignment-commercial-terms.ts';
import { AssignmentExtrasResolver, type AssignmentExtras } from './assignment-extras.ts';
import type { OvertimeMethod } from '@ja/billing-engine';

/**
 * One read-only reader for "Client pays / Worker gets" (plan 02, section 7). For one person on
 * one project on one day it returns both halves of every commercial term, each with the level
 * it came from: this invoice > this person > project > built-in default. Empty follows the
 * level above; a 0 amount or multiplier reads as empty; a client overtime price of 0 is never
 * used and is reported as an issue.
 *
 * It delegates to the existing storage readers (resolveAssignmentCommercialTerms,
 * AssignmentExtrasResolver, AssignmentExpensePolicyRepository, invoice overrides). The project
 * overtime policy and the billing setup revision are read here with the same row selection as
 * their repositories, because those repositories require a principal. Nothing is written.
 *
 * The client half is always in the project currency; the worker half in the person's pay
 * currency (`project_member.pay_currency` when that column exists, else the project currency).
 * Money is bigint minor units; multipliers are basis points; minutes are integers.
 */
export type CommercialTermSource = 'invoice' | 'person' | 'project' | 'default';
export type SourcedTerm<T> = Readonly<{
  value: T | null;
  source: CommercialTermSource;
  ruleId: string | null;
  effectiveFrom: string | null;
}>;
export type CommercialOvertimeRule =
  | Readonly<{ method: 'same' }>
  | Readonly<{ method: 'multiplier'; bps: number }>
  | Readonly<{ method: 'fixed'; rateMinor: bigint }>;
export type CommercialExtraKind = 'per_diem' | 'meals' | 'safety' | 'hotel' | 'travel' | 'other';
export type CommercialExtraCounted = 'day' | 'month' | 'quantity';

export type ExtraItemTerms = Readonly<{
  /** assignment_extra_item.id, or 'legacy:per_diem' / 'legacy:allowance'. */
  itemId: string;
  kind: CommercialExtraKind;
  name: string | null;
  counted: CommercialExtraCounted;
  replacesCategories: readonly string[];
  client: Readonly<{ unitMinor: bigint | null; invoiceText: string | null }>;
  worker: Readonly<{ unitMinor: bigint | null }>;
  source: CommercialTermSource;
}>;

export type CommercialTermsIssueCode =
  | CommercialTermsIssue['code']
  | 'client_overtime_zero'
  | 'worker_pay_not_hourly'
  | 'worker_pay_currency_mismatch'
  | 'extras_client_currency_mismatch'
  | 'extras_worker_currency_mismatch';
export type ResolvedTermsIssue = Readonly<{
  code: CommercialTermsIssueCode;
  side: 'client' | 'worker';
}>;

export type WorkerSideTerms = Readonly<{
  currency: string;
  hourly: SourcedTerm<{ rateMinor: bigint; basis: 'hourly' | 'daily' }>;
  overtime: SourcedTerm<CommercialOvertimeRule>;
  expenses: SourcedTerm<{ refund: boolean }>;
  roundHoursUp: SourcedTerm<boolean>;
}>;

export type ProjectWeekTerms = Readonly<{
  startDay: number;
  weeklyLimitMinutes: number | null;
  doubleTimeWeekdays: number;
  dailyLimitMinutes: number | null;
}>;

export type ResolvedTerms = Readonly<{
  projectId: string;
  workerId: string;
  date: string;
  assignmentId: string | null;
  client: Readonly<{
    currency: string;
    hourly: SourcedTerm<{ rateMinor: bigint; basis: 'hourly' | 'daily' | 'weekly' }>;
    overtime: SourcedTerm<CommercialOvertimeRule>;
    doubleTimeBps: number | null;
    expenses: SourcedTerm<{ charge: 'at_cost' | 'markup' | 'no'; markupBps: number }>;
    taxOnHours: SourcedTerm<{ name: string; bps: number }>;
    roundHoursUp: SourcedTerm<boolean>;
    extrasOn: SourcedTerm<'expenses_invoice' | 'hours_invoice'>;
  }>;
  worker: WorkerSideTerms;
  week: ProjectWeekTerms;
  extras: readonly ExtraItemTerms[];
  issues: readonly ResolvedTermsIssue[];
  /** Flat view of the level each field came from, e.g. `{ 'client.hourly': 'person' }`. */
  source: Readonly<Record<string, CommercialTermSource>>;
}>;

export type WorkerExtraItemTerms = Readonly<{
  itemId: string;
  kind: CommercialExtraKind;
  name: string | null;
  counted: CommercialExtraCounted;
  unitMinor: bigint;
  source: CommercialTermSource;
}>;

/** The worker half only: the type has no client key and no client amount anywhere. */
export type WorkerTerms = Readonly<{
  projectId: string;
  workerId: string;
  date: string;
  assignmentId: string | null;
  worker: WorkerSideTerms;
  week: ProjectWeekTerms;
  extras: readonly WorkerExtraItemTerms[];
  issues: readonly ResolvedTermsIssue[];
}>;

export type ResolveTermsOptions = Readonly<{
  /** A draft invoice whose "this invoice only" overrides take precedence. */
  invoiceId?: string;
  /** Hour category priced (default 'regular'). */
  category?: string;
  activityCode?: string | null;
  /** Expense category for the expense rule (default: the person's general rule). */
  expenseCategory?: string;
}>;

type PolicyRow = Readonly<{
  id: string;
  effective_from: string;
  overtime_enabled: number;
  overtime_threshold_minutes: number | null;
  weekly_overtime_threshold_minutes: number | null;
  week_start_day: number | null;
  double_time_weekdays: number | null;
  double_time_multiplier_bps: number | null;
  client_overtime_method: 'rate_card' | 'multiplier' | 'fixed_rate';
  client_overtime_multiplier_bps: number | null;
  client_overtime_rate_minor: number | string | null;
  worker_overtime_pay: 'flat' | 'multiplier';
  worker_overtime_multiplier_bps: number | null;
}>;

type SetupRow = Readonly<{
  id: string;
  version: number;
  effective_from: string;
  mode: 'combined' | 'separate';
  config_json: string;
}>;

type ItemRow = Readonly<{
  id: string;
  kind: CommercialExtraKind;
  name: string | null;
  counted: CommercialExtraCounted;
  client_unit_minor: string | null;
  worker_unit_minor: string | null;
  invoice_text: string | null;
  replaces_categories_json: string | null;
  worker_currency?: string | null;
}>;

const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const DEFAULT_WEEK_START_DAY = 1;

function sourced<T>(
  value: T | null,
  source: CommercialTermSource,
  ruleId: string | null = null,
  effectiveFrom: string | null = null,
): SourcedTerm<T> {
  return { value, source, ruleId, effectiveFrom };
}

/** A stored amount, or null when empty or 0 (plan 02 section 5: 0 reads as empty). */
function amount(value: string | number | bigint | null | undefined): bigint | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!/^\d+$/u.test(text)) return null;
  const parsed = BigInt(text);
  return parsed > 0n ? parsed : null;
}

/** A multiplier in basis points, or null when empty or 0. */
function bps(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function ruleLevel(provenance: RuleProvenance): CommercialTermSource {
  return provenance.source === 'project_default' ? 'project' : 'person';
}

/** The overtime rule carried by a rate row (client rate card or pay rule), null when NONE. */
function rateCardOvertime(rule: {
  overtime_method: OvertimeMethod;
  overtime_multiplier_bps: number | null;
  overtime_rate_minor: string | null;
}): CommercialOvertimeRule | null {
  if (rule.overtime_method === 'BASE_RATE_MULTIPLIER') {
    const multiplier = bps(rule.overtime_multiplier_bps);
    return multiplier === null ? null : { method: 'multiplier', bps: multiplier };
  }
  if (rule.overtime_method === 'FIXED_RATE') {
    const rate = amount(rule.overtime_rate_minor);
    return rate === null ? null : { method: 'fixed', rateMinor: rate };
  }
  return null;
}

function parseCategories(json: string | null): readonly string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export class CommercialTerms {
  private readonly hasPayCurrency: boolean;
  private readonly hasExtraWorkerCurrency: boolean;
  private readonly hasExtraItems: boolean;
  private readonly hasProjectDefaults: boolean;

  constructor(private readonly sqlite: DatabaseSync) {
    // Migration 0102 (pay currency, named extras items) may or may not be applied yet.
    this.hasPayCurrency = this.hasColumn('project_member', 'pay_currency');
    this.hasExtraWorkerCurrency = this.hasColumn('assignment_extra', 'worker_currency');
    this.hasExtraItems = this.hasTable('assignment_extra_item');
    this.hasProjectDefaults =
      this.hasTable('project_extra_default') && this.hasTable('project_extra_default_item');
  }

  private hasTable(name: string): boolean {
    return Boolean(
      this.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name),
    );
  }

  private hasColumn(table: string, column: string): boolean {
    return (this.sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some(
      (row) => row.name === column,
    );
  }

  resolve(
    projectId: string,
    workerId: string,
    date: string,
    opts: ResolveTermsOptions = {},
  ): ResolvedTerms {
    if (typeof date !== 'string' || !DATE.test(date))
      throw new ValidationError('Commercial terms date must be an ISO date');
    const project = this.sqlite
      .prepare('SELECT currency FROM project WHERE id=?')
      .get(projectId) as { currency: string } | undefined;
    if (!project) throw new ValidationError('Project not found');
    const category = opts.category ?? 'regular';
    const issues: ResolvedTermsIssue[] = [];
    const terms = resolveAssignmentCommercialTerms(this.sqlite, {
      projectId,
      workerId,
      workDate: date,
      category,
      activityCode: opts.activityCode ?? null,
    });
    for (const found of terms.issues)
      if (!found.code.includes('internal_cost'))
        issues.push({
          code: found.code,
          side: found.code.includes('client') ? 'client' : 'worker',
        });
    const assignmentId = terms.assignmentId;
    const workerCurrency = this.payCurrency(assignmentId) ?? project.currency;
    const policy = this.policyOn(projectId, date);
    const setup = this.setupRevision(projectId);
    const config = setup ? (JSON.parse(setup.config_json) as Record<string, unknown>) : null;
    const invoice = opts.invoiceId ? loadInvoiceOverrides(this.sqlite, opts.invoiceId) : null;
    const extrasResolver = new AssignmentExtrasResolver(this.sqlite, projectId);
    const extra = extrasResolver.on(workerId, date);

    // Client rate per hour: this invoice > this person > project.
    const clientRate = terms.clientLaborRate;
    const invoiceRate = invoice ? overrideRateFor(invoice, workerId, category) : null;
    const clientHourly =
      invoiceRate !== null
        ? sourced(
            {
              rateMinor: invoiceRate,
              basis: clientRate ? clientBasis(clientRate.rule) : ('hourly' as const),
            },
            'invoice',
            opts.invoiceId ?? null,
          )
        : clientRate
          ? sourced(
              { rateMinor: clientRateMinor(clientRate.rule), basis: clientBasis(clientRate.rule) },
              ruleLevel(clientRate.provenance),
              clientRate.rule.id,
              clientRate.rule.effective_from,
            )
          : sourced<{ rateMinor: bigint; basis: 'hourly' | 'daily' | 'weekly' }>(null, 'default');

    const clientOvertime = this.clientOvertime(
      invoice ? overrideRateFor(invoice, workerId, 'overtime') : null,
      opts.invoiceId ?? null,
      extra,
      policy,
      clientRate,
      issues,
    );

    // Worker pay per hour: this person only (compensation rule), in the pay currency.
    const pay = terms.workerCompensation;
    let workerHourly = sourced<{ rateMinor: bigint; basis: 'hourly' | 'daily' }>(null, 'default');
    if (pay) {
      if (pay.rule.currency !== workerCurrency)
        issues.push({ code: 'worker_pay_currency_mismatch', side: 'worker' });
      else if (pay.rule.rule_type !== 'Hourly')
        issues.push({ code: 'worker_pay_not_hourly', side: 'worker' });
      else
        workerHourly = sourced(
          {
            rateMinor: BigInt(pay.rule.rate_minor),
            basis: pay.rule.rate_basis === 'daily' ? 'daily' : 'hourly',
          },
          'person',
          pay.rule.id,
          pay.rule.effective_from,
        );
    }

    const workerOvertime = this.workerOvertime(extra, pay, policy);
    const { clientExpenses, workerExpenses } = this.expenses(
      projectId,
      workerId,
      date,
      assignmentId,
      opts.expenseCategory ?? '',
    );
    const taxOnHours = this.taxOnHours(invoice, opts.invoiceId ?? null, setup, config);
    const roundHoursUp = setup
      ? sourced(config?.roundHoursUp === true, 'project', setup.id, setup.effective_from)
      : sourced(false, 'default');
    const roundPaidHoursUp = setup
      ? sourced(config?.roundPaidHoursUp === true, 'project', setup.id, setup.effective_from)
      : sourced(false, 'default');
    const extrasOn = sourced<'expenses_invoice' | 'hours_invoice'>(
      setup?.mode === 'separate' ? 'expenses_invoice' : 'hours_invoice',
      'default',
    );
    const extras = this.extraItems(
      projectId,
      date,
      extra,
      project.currency,
      workerCurrency,
      issues,
    );

    const client = {
      currency: project.currency,
      hourly: clientHourly,
      overtime: clientOvertime,
      doubleTimeBps: bps(policy?.double_time_multiplier_bps),
      expenses: clientExpenses,
      taxOnHours,
      roundHoursUp,
      extrasOn,
    };
    const worker: WorkerSideTerms = {
      currency: workerCurrency,
      hourly: workerHourly,
      overtime: workerOvertime,
      expenses: workerExpenses,
      roundHoursUp: roundPaidHoursUp,
    };
    const source: Record<string, CommercialTermSource> = {};
    for (const [key, value] of Object.entries(client))
      if (value && typeof value === 'object' && 'source' in value)
        source[`client.${key}`] = value.source;
    for (const [key, value] of Object.entries(worker))
      if (value && typeof value === 'object' && 'source' in value)
        source[`worker.${key}`] = value.source;
    return {
      projectId,
      workerId,
      date,
      assignmentId,
      client,
      worker,
      week: {
        startDay:
          policy && Number.isInteger(policy.week_start_day)
            ? Number(policy.week_start_day)
            : DEFAULT_WEEK_START_DAY,
        weeklyLimitMinutes: policy?.weekly_overtime_threshold_minutes ?? null,
        doubleTimeWeekdays: policy?.double_time_weekdays ?? 0,
        dailyLimitMinutes:
          policy?.overtime_enabled === 1 ? (policy.overtime_threshold_minutes ?? null) : null,
      },
      extras,
      issues,
      source,
    };
  }

  /** The worker half only. Worker screens call this, never `resolve`. */
  resolveForWorker(projectId: string, workerId: string, date: string): WorkerTerms {
    const full = this.resolve(projectId, workerId, date);
    return {
      projectId: full.projectId,
      workerId: full.workerId,
      date: full.date,
      assignmentId: full.assignmentId,
      worker: full.worker,
      week: full.week,
      extras: full.extras.flatMap((item) =>
        item.worker.unitMinor === null
          ? []
          : [
              {
                itemId: item.itemId,
                kind: item.kind,
                name: item.name,
                counted: item.counted,
                unitMinor: item.worker.unitMinor,
                source: item.source,
              },
            ],
      ),
      issues: full.issues.filter((found) => found.side === 'worker'),
    };
  }

  private payCurrency(assignmentId: string | null): string | null {
    if (!this.hasPayCurrency || !assignmentId) return null;
    const row = this.sqlite
      .prepare('SELECT pay_currency FROM project_member WHERE id=?')
      .get(assignmentId) as { pay_currency: string | null } | undefined;
    return row?.pay_currency ?? null;
  }

  /** Same row as ProjectCommercialPolicyRepository / effectiveBillingTimePolicy select. */
  private policyOn(projectId: string, date: string): PolicyRow | null {
    return (
      (this.sqlite
        .prepare(
          `SELECT id,effective_from,overtime_enabled,overtime_threshold_minutes,
                  weekly_overtime_threshold_minutes,week_start_day,double_time_weekdays,
                  double_time_multiplier_bps,client_overtime_method,client_overtime_multiplier_bps,
                  CAST(client_overtime_rate_minor AS TEXT) client_overtime_rate_minor,
                  worker_overtime_pay,worker_overtime_multiplier_bps
             FROM project_commercial_policy
            WHERE project_id=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?)
            ORDER BY effective_from DESC,version DESC,id DESC LIMIT 1`,
        )
        .get(projectId, date, date) as PolicyRow | undefined) ?? null
    );
  }

  /** Latest billing setup revision (the row ProjectBillingSetupRepository reads). */
  private setupRevision(projectId: string): SetupRow | null {
    return (
      (this.sqlite
        .prepare(
          `SELECT id,version,effective_from,mode,config_json FROM project_billing_setup_revision
            WHERE project_id=? ORDER BY version DESC LIMIT 1`,
        )
        .get(projectId) as SetupRow | undefined) ?? null
    );
  }

  /** Client overtime: this invoice > this person > project > rate card > same as regular. */
  private clientOvertime(
    invoiceRate: bigint | null,
    invoiceId: string | null,
    extra: AssignmentExtras | null,
    policy: PolicyRow | null,
    clientRate: SelectedCommercialRule<ClientLaborRateRow> | null,
    issues: ResolvedTermsIssue[],
  ): SourcedTerm<CommercialOvertimeRule> {
    if (invoiceRate !== null && invoiceRate > 0n)
      return sourced({ method: 'fixed', rateMinor: invoiceRate }, 'invoice', invoiceId);
    if (extra?.overtimeClient) {
      const value = BigInt(extra.overtimeClient.value);
      return sourced(
        extra.overtimeClient.method === 'rate'
          ? { method: 'fixed', rateMinor: value }
          : { method: 'multiplier', bps: Number(value) },
        'person',
        extra.id,
        extra.effectiveFrom,
      );
    }
    // A legacy person row holding a client overtime rate of 0 is never used (it would bill
    // overtime at nothing): it reads as empty and is reported.
    if (extra && this.zeroClientOvertime(extra.id))
      issues.push({ code: 'client_overtime_zero', side: 'client' });
    if (policy && policy.client_overtime_method === 'fixed_rate') {
      const rate = amount(policy.client_overtime_rate_minor);
      if (rate === null) {
        issues.push({ code: 'client_overtime_zero', side: 'client' });
        return sourced<CommercialOvertimeRule>(null, 'project', policy.id, policy.effective_from);
      }
      return sourced(
        { method: 'fixed', rateMinor: rate },
        'project',
        policy.id,
        policy.effective_from,
      );
    }
    if (policy && policy.client_overtime_method === 'multiplier') {
      const multiplier = bps(policy.client_overtime_multiplier_bps);
      if (multiplier !== null)
        return sourced(
          { method: 'multiplier', bps: multiplier },
          'project',
          policy.id,
          policy.effective_from,
        );
    }
    const card = clientRate ? rateCardOvertime(clientRate.rule) : null;
    if (card && clientRate)
      return sourced(
        card,
        ruleLevel(clientRate.provenance),
        clientRate.rule.id,
        clientRate.rule.effective_from,
      );
    return sourced({ method: 'same' }, 'default');
  }

  private zeroClientOvertime(extraId: string): boolean {
    const row = this.sqlite
      .prepare(
        `SELECT overtime_client_method method,CAST(overtime_client_value AS TEXT) value
           FROM assignment_extra WHERE id=?`,
      )
      .get(extraId) as { method: string | null; value: string | null } | undefined;
    return Boolean(row?.method === 'rate' && row.value !== null && amount(row.value) === null);
  }

  /** Worker overtime: this person (extras, then own pay rule) > project > same as regular. */
  private workerOvertime(
    extra: AssignmentExtras | null,
    pay: ReturnType<typeof resolveAssignmentCommercialTerms>['workerCompensation'],
    policy: PolicyRow | null,
  ): SourcedTerm<CommercialOvertimeRule> {
    if (extra?.overtimeWorker) {
      const value = BigInt(extra.overtimeWorker.value);
      return sourced(
        extra.overtimeWorker.method === 'rate'
          ? { method: 'fixed', rateMinor: value }
          : { method: 'multiplier', bps: Number(value) },
        'person',
        extra.id,
        extra.effectiveFrom,
      );
    }
    const card = pay ? rateCardOvertime(pay.rule) : null;
    if (card && pay) return sourced(card, 'person', pay.rule.id, pay.rule.effective_from);
    if (policy) {
      const multiplier = bps(policy.worker_overtime_multiplier_bps);
      return sourced(
        policy.worker_overtime_pay === 'multiplier' && multiplier !== null
          ? { method: 'multiplier', bps: multiplier }
          : { method: 'same' },
        'project',
        policy.id,
        policy.effective_from,
      );
    }
    return sourced({ method: 'same' }, 'default');
  }

  private expenses(
    projectId: string,
    workerId: string,
    date: string,
    assignmentId: string | null,
    category: string,
  ): {
    clientExpenses: ResolvedTerms['client']['expenses'];
    workerExpenses: WorkerSideTerms['expenses'];
  } {
    const repository = new AssignmentExpensePolicyRepository(this.sqlite);
    const resolution = repository.resolve({
      projectId,
      workerId,
      spentOn: date,
      category,
      whoPaid: 'worker',
    });
    const preference = assignmentId
      ? repository.effectiveReimbursementPreference(projectId, assignmentId, date)
      : null;
    const policy = resolution.policy;
    const clientExpenses = policy
      ? sourced(
          { charge: clientCharge(policy.clientRecovery), markupBps: policy.markupBps },
          'person' as const,
          policy.id,
          policy.effectiveFrom,
        )
      : sourced<{ charge: 'at_cost' | 'markup' | 'no'; markupBps: number }>(
          { charge: 'no', markupBps: 0 },
          'default',
        );
    let workerExpenses: WorkerSideTerms['expenses'];
    if (preference?.workerOverride != null)
      workerExpenses = sourced(
        { refund: (policy?.workerReimbursement ?? preference.workerOverride) === 'at_cost' },
        'person',
        policy?.id ?? null,
        preference.overrideEffectiveFrom,
      );
    else if (preference?.projectDefault != null)
      workerExpenses = sourced(
        { refund: (policy?.workerReimbursement ?? preference.projectDefault) === 'at_cost' },
        'project',
        policy?.id ?? null,
        preference.projectEffectiveFrom,
      );
    else if (policy)
      workerExpenses = sourced(
        { refund: policy.workerReimbursement === 'at_cost' },
        'person',
        policy.id,
        policy.effectiveFrom,
      );
    else workerExpenses = sourced({ refund: true }, 'default');
    return { clientExpenses, workerExpenses };
  }

  /** Tax on hours: this invoice (exempt / profile) > project switch (billing setup) > off. */
  private taxOnHours(
    invoice: ReturnType<typeof loadInvoiceOverrides>,
    invoiceId: string | null,
    setup: SetupRow | null,
    config: Record<string, unknown> | null,
  ): ResolvedTerms['client']['taxOnHours'] {
    if (invoice?.tax?.mode === 'exempt') return sourced(null, 'invoice', invoiceId);
    if (invoice?.tax?.mode === 'profile') {
      const profile = this.taxProfile(invoice.tax.taxProfileId);
      return sourced(profile, 'invoice', invoice.tax.taxProfileId);
    }
    const hoursTax = config?.hoursTax as { name?: unknown; basisPoints?: unknown } | undefined;
    if (
      setup &&
      hoursTax &&
      typeof hoursTax.name === 'string' &&
      Number.isInteger(hoursTax.basisPoints) &&
      Number(hoursTax.basisPoints) > 0
    )
      return sourced(
        { name: hoursTax.name, bps: Number(hoursTax.basisPoints) },
        'project',
        setup.id,
        setup.effective_from,
      );
    return sourced<{ name: string; bps: number }>(null, 'default');
  }

  private taxProfile(taxProfileId: string): { name: string; bps: number } | null {
    const rows = this.sqlite
      .prepare(
        `SELECT name,basis_points FROM tax_component WHERE tax_profile_id=?
          ORDER BY calculation_order,id`,
      )
      .all(taxProfileId) as { name: string; basis_points: number }[];
    if (!rows.length) return null;
    return {
      name: rows.map((row) => row.name).join(' + '),
      bps: rows.reduce((total, row) => total + Number(row.basis_points), 0),
    };
  }

  /**
   * Named items in force: the person's Extras version (its items, or the two legacy columns)
   * over the project's "Defaults for new people" items, field by field (empty follows the
   * project). A project default worker amount applies only in its own worker currency.
   */
  private extraItems(
    projectId: string,
    date: string,
    extra: AssignmentExtras | null,
    projectCurrency: string,
    workerCurrency: string,
    issues: ResolvedTermsIssue[],
  ): ExtraItemTerms[] {
    const person = extra ? this.personItems(extra) : [];
    const clientOk = !extra || extra.currency === projectCurrency;
    let personWorkerCurrency = extra?.currency ?? projectCurrency;
    if (extra && this.hasExtraWorkerCurrency) {
      const row = this.sqlite
        .prepare('SELECT worker_currency FROM assignment_extra WHERE id=?')
        .get(extra.id) as { worker_currency: string | null } | undefined;
      personWorkerCurrency = row?.worker_currency ?? extra.currency;
    }
    const workerOk = personWorkerCurrency === workerCurrency;
    if (extra && !clientOk && person.some((row) => amount(row.client_unit_minor) !== null))
      issues.push({ code: 'extras_client_currency_mismatch', side: 'client' });
    if (extra && !workerOk && person.some((row) => amount(row.worker_unit_minor) !== null))
      issues.push({ code: 'extras_worker_currency_mismatch', side: 'worker' });
    const defaults = this.projectDefaultItems(projectId, date);
    const key = (row: ItemRow) => (row.kind === 'other' ? `other:${row.name ?? ''}` : row.kind);
    const byKey = new Map(defaults.map((row) => [key(row), row]));
    const items: ExtraItemTerms[] = [];
    const used = new Set<string>();
    for (const row of person) {
      const fallback = byKey.get(key(row));
      used.add(key(row));
      const ownClient = clientOk ? amount(row.client_unit_minor) : null;
      const ownWorker = workerOk ? amount(row.worker_unit_minor) : null;
      const client = ownClient ?? (fallback ? amount(fallback.client_unit_minor) : null);
      const worker =
        ownWorker ??
        (fallback && (fallback.worker_currency ?? projectCurrency) === workerCurrency
          ? amount(fallback.worker_unit_minor)
          : null);
      if (client === null && worker === null) continue;
      items.push({
        itemId: row.id,
        kind: row.kind,
        name: row.name,
        counted: row.counted,
        replacesCategories: parseCategories(row.replaces_categories_json),
        client: {
          unitMinor: client,
          invoiceText: row.invoice_text ?? (ownClient === null ? (fallback?.invoice_text ?? null) : null),
        },
        worker: { unitMinor: worker },
        source: ownClient !== null || ownWorker !== null ? 'person' : 'project',
      });
    }
    for (const row of defaults) {
      if (used.has(key(row))) continue;
      const client = amount(row.client_unit_minor);
      const worker =
        (row.worker_currency ?? projectCurrency) === workerCurrency
          ? amount(row.worker_unit_minor)
          : null;
      if (client === null && worker === null) continue;
      items.push({
        itemId: row.id,
        kind: row.kind,
        name: row.name,
        counted: row.counted,
        replacesCategories: parseCategories(row.replaces_categories_json),
        client: { unitMinor: client, invoiceText: row.invoice_text },
        worker: { unitMinor: worker },
        source: 'project',
      });
    }
    return items;
  }

  /** Items of one Extras version; a version without items reads its legacy columns. */
  private personItems(extra: AssignmentExtras): ItemRow[] {
    const rows: ItemRow[] = this.hasExtraItems
      ? (this.sqlite
          .prepare(
            `SELECT id,kind,name,counted,CAST(client_unit_minor AS TEXT) client_unit_minor,
                    CAST(worker_unit_minor AS TEXT) worker_unit_minor,invoice_text,
                    replaces_categories_json
               FROM assignment_extra_item WHERE assignment_extra_id=? ORDER BY position`,
          )
          .all(extra.id) as ItemRow[])
      : [];
    return rows.length ? rows : legacyItems(extra);
  }

  /** Items of the project's extras defaults version in force on `date` (none before 0102). */
  private projectDefaultItems(projectId: string, date: string): ItemRow[] {
    if (!this.hasProjectDefaults) return [];
    return this.sqlite
      .prepare(
        `SELECT i.id,i.kind,i.name,i.counted,CAST(i.client_unit_minor AS TEXT) client_unit_minor,
                CAST(i.worker_unit_minor AS TEXT) worker_unit_minor,i.invoice_text,
                i.replaces_categories_json,i.worker_currency
           FROM project_extra_default_item i
          WHERE i.project_extra_default_id=(
            SELECT d.id FROM project_extra_default d
             WHERE d.project_id=? AND (d.effective_from IS NULL OR d.effective_from<=?)
             ORDER BY d.version DESC LIMIT 1)
          ORDER BY i.position`,
      )
      .all(projectId, date) as ItemRow[];
  }
}

function legacyItems(extra: AssignmentExtras): ItemRow[] {
  return [
    {
      id: 'legacy:per_diem',
      kind: 'per_diem',
      name: 'Per diem',
      counted: 'day',
      client_unit_minor: extra.perDiemClientMinor,
      worker_unit_minor: extra.perDiemWorkerMinor,
      invoice_text: null,
      replaces_categories_json: null,
    },
    {
      id: 'legacy:allowance',
      kind: 'safety',
      name: 'Safety allowance',
      counted: extra.allowanceBasis ?? 'day',
      client_unit_minor: extra.allowanceClientMinor,
      worker_unit_minor: extra.allowanceWorkerMinor,
      invoice_text: null,
      replaces_categories_json: null,
    },
  ];
}

function clientBasis(rule: ClientLaborRateRow): 'hourly' | 'daily' | 'weekly' {
  return rule.rate_basis === 'daily' || rule.rate_basis === 'weekly' ? rule.rate_basis : 'hourly';
}

function clientRateMinor(rule: ClientLaborRateRow): bigint {
  return clientBasis(rule) === 'hourly'
    ? BigInt(rule.hourly_rate_minor)
    : BigInt(rule.unit_rate_minor ?? '0');
}

function clientCharge(mode: ClientRecoveryMode): 'at_cost' | 'markup' | 'no' {
  return mode === 'at_cost' ? 'at_cost' : mode === 'markup' ? 'markup' : 'no';
}
