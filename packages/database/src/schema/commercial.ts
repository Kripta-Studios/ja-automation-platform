import { AnySQLiteColumn, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from './identity.ts';
import { projects } from './projects.ts';
import { lifecycle } from './shared.ts';

export const clientLaborRates = sqliteTable('client_labor_rate', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull(),
  workerId: text('worker_id'),
  category: text('category'),
  currency: text('currency').notNull(),
  hourlyRateMinor: integer('hourly_rate_minor').notNull(),
  effectiveFrom: text('effective_from').notNull(),
  effectiveTo: text('effective_to'),
  ...lifecycle,
  rateBasis: text('rate_basis'),
  unitRateMinor: integer('unit_rate_minor'),
  overtimeMethod: text('overtime_method'),
  overtimeMultiplierBps: integer('overtime_multiplier_bps'),
  overtimeRateMinor: integer('overtime_rate_minor'),
  eligibleForPercentage: integer('eligible_for_percentage', { mode: 'boolean' }),
  notes: text('notes'),
  version: integer('version').notNull().default(1),
});

export const internalCostRules = sqliteTable('internal_cost_rule', {
  id: text('id').primaryKey(),
  workerId: text('worker_id').notNull(),
  projectId: text('project_id'),
  currency: text('currency').notNull(),
  hourlyRateMinor: integer('hourly_rate_minor').notNull(),
  effectiveFrom: text('effective_from').notNull(),
  effectiveTo: text('effective_to'),
  ...lifecycle,
  overtimeMethod: text('overtime_method'),
  overtimeMultiplierBps: integer('overtime_multiplier_bps'),
  overtimeRateMinor: integer('overtime_rate_minor'),
  costMethod: text('cost_method'),
  notes: text('notes'),
  version: integer('version').notNull().default(1),
});

export const compensationRules = sqliteTable('compensation_rule', {
  id: text('id').primaryKey(),
  workerId: text('worker_id').notNull(),
  projectId: text('project_id'),
  currency: text('currency').notNull(),
  rateMinor: integer('rate_minor').notNull(),
  rateBasis: text('rate_basis').notNull(),
  effectiveFrom: text('effective_from').notNull(),
  effectiveTo: text('effective_to'),
  ...lifecycle,
  dailyGuaranteeMinutes: integer('daily_guarantee_minutes'),
  workerVisible: integer('worker_visible', { mode: 'boolean' }),
  ruleType: text('rule_type'),
  percentageBps: integer('percentage_bps'),
  percentageBasis: text('percentage_basis'),
  settlementTrigger: text('settlement_trigger'),
  overtimeMethod: text('overtime_method'),
  overtimeMultiplierBps: integer('overtime_multiplier_bps'),
  overtimeRateMinor: integer('overtime_rate_minor'),
  weekendMethod: text('weekend_method'),
  travelMethod: text('travel_method'),
  standbyMethod: text('standby_method'),
  fixedPeriodMinor: integer('fixed_period_minor'),
  fixedProjectMinor: integer('fixed_project_minor'),
  notes: text('notes'),
  version: integer('version').notNull().default(1),
});

export const compensationSettlements = sqliteTable('compensation_settlement', {
  id: text('id').primaryKey(),
  workerId: text('worker_id').notNull(),
  projectId: text('project_id').notNull(),
  compensationRuleId: text('compensation_rule_id').notNull(),
  periodStart: text('period_start').notNull(),
  periodEnd: text('period_end').notNull(),
  sourceBasis: text('source_basis').notNull(),
  sourceAmountMinor: integer('source_amount_minor').notNull(),
  percentageBps: integer('percentage_bps'),
  amountMinor: integer('amount_minor').notNull(),
  currency: text('currency').notNull(),
  state: text('state').notNull(),
  settledAt: text('settled_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  expectedPaymentOn: text('expected_payment_on'),
});

export const workerCompensationPaymentEvents = sqliteTable(
  'worker_compensation_payment_event',
  {
    id: text('id').primaryKey(),
    settlementId: text('settlement_id').notNull(),
    eventType: text('event_type').notNull(),
    reversesEventId: text('reverses_event_id').references(
      (): AnySQLiteColumn => workerCompensationPaymentEvents.id,
      { onUpdate: 'restrict', onDelete: 'restrict' },
    ),
    payeeKind: text('payee_kind').notNull(),
    payeeUserId: text('payee_user_id'),
    payeeSupplierId: text('payee_supplier_id'),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    paidOn: text('paid_on').notNull(),
    reference: text('reference').notNull(),
    note: text('note'),
    createdBy: text('created_by').notNull(),
    createdAt: text('created_at').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
  },
  (table) => [
    index('worker_compensation_payment_settlement_idx').on(
      table.settlementId,
      table.paidOn,
      table.createdAt,
    ),
  ],
);

export const projectCommercialPolicies = sqliteTable(
  'project_commercial_policy',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onUpdate: 'restrict', onDelete: 'restrict' }),
    supersedesPolicyId: text('supersedes_policy_id')
      .unique()
      .references((): AnySQLiteColumn => projectCommercialPolicies.id, {
        onUpdate: 'restrict',
        onDelete: 'restrict',
      }),
    effectiveFrom: text('effective_from').notNull(),
    effectiveTo: text('effective_to'),
    overtimeEnabled: integer('overtime_enabled', { mode: 'boolean' }).notNull(),
    overtimeThresholdMinutes: integer('overtime_threshold_minutes'),
    travelClientBillable: integer('travel_client_billable', { mode: 'boolean' }).notNull(),
    customerSignoffRequired: integer('customer_signoff_required', { mode: 'boolean' }).notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id, { onUpdate: 'restrict', onDelete: 'restrict' }),
    createdAt: text('created_at').notNull(),
    version: integer('version').notNull(),
    // Project overtime rules (migration 0100).
    weeklyOvertimeThresholdMinutes: integer('weekly_overtime_threshold_minutes'),
    weekStartDay: integer('week_start_day').notNull().default(1),
    doubleTimeWeekdays: integer('double_time_weekdays').notNull().default(0),
    doubleTimeMultiplierBps: integer('double_time_multiplier_bps'),
    clientOvertimeMethod: text('client_overtime_method').notNull().default('rate_card'),
    clientOvertimeMultiplierBps: integer('client_overtime_multiplier_bps'),
    clientOvertimeRateMinor: integer('client_overtime_rate_minor'),
    workerOvertimePay: text('worker_overtime_pay').notNull().default('flat'),
    workerOvertimeMultiplierBps: integer('worker_overtime_multiplier_bps'),
    // "Add overhead per hour" switch (migration 0105); NULL = off.
    overheadEnabled: integer('overhead_enabled', { mode: 'boolean' }),
    historicalUntil: text('historical_until'),
  },
  (table) => [
    index('project_commercial_policy_lookup_idx').on(
      table.projectId,
      table.effectiveFrom,
      table.effectiveTo,
    ),
  ],
);

export const assignmentRateOverrides = sqliteTable('assignment_rate_override', {
  id: text('id').primaryKey(),
  projectMemberId: text('project_member_id').notNull(),
  timeCategory: text('time_category'),
  activityCode: text('activity_code'),
  compensationRuleId: text('compensation_rule_id'),
  internalCostRuleId: text('internal_cost_rule_id'),
  clientLaborRateId: text('client_labor_rate_id'),
  effectiveFrom: text('effective_from').notNull(),
  effectiveTo: text('effective_to'),
  priority: integer('priority').notNull(),
  version: integer('version').notNull().default(1),
  ...lifecycle,
});

/** Columns shared by an Extras item and a project default item (migration 0102). */
const extraItemColumns = () => ({
  position: integer('position').notNull(),
  /** per_diem | meals | safety | hotel | travel | other */
  kind: text('kind').notNull(),
  name: text('name'),
  /** day | month | quantity */
  counted: text('counted').notNull(),
  clientUnitMinor: integer('client_unit_minor'),
  workerUnitMinor: integer('worker_unit_minor'),
  invoiceText: text('invoice_text'),
  replacesCategoriesJson: text('replaces_categories_json').notNull().default('[]'),
});

/** Named items of one append-only assignment_extra version (migration 0102). */
export const assignmentExtraItems = sqliteTable('assignment_extra_item', {
  id: text('id').primaryKey(),
  assignmentExtraId: text('assignment_extra_id').notNull(),
  ...extraItemColumns(),
});

/** Append-only versions of a project's "Defaults for new people" (migration 0102). */
export const projectExtraDefaults = sqliteTable('project_extra_default', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id),
  version: integer('version').notNull(),
  effectiveFrom: text('effective_from'),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: text('created_at').notNull(),
});

export const projectExtraDefaultItems = sqliteTable('project_extra_default_item', {
  id: text('id').primaryKey(),
  projectExtraDefaultId: text('project_extra_default_id')
    .notNull()
    .references(() => projectExtraDefaults.id),
  ...extraItemColumns(),
  /** Currency of worker_unit_minor; applies only to people paid in it. NULL = project currency. */
  workerCurrency: text('worker_currency'),
});
