import type { DatabaseSync } from 'node:sqlite';
import { canManageBilling, newId, type Principal } from '@ja/domain';

type ErrorFactory = (message: string) => never;

export type ClientOvertimeMethod = 'rate_card' | 'multiplier' | 'fixed_rate';
export type WorkerOvertimePay = 'flat' | 'multiplier';

/**
 * Project overtime rules (migration 0100, owner request 2026-12-03). Left out of an input,
 * each value is carried over from the current policy, so the older commercial-policy form
 * never resets them.
 */
export type ProjectOvertimeRulesInput = Readonly<{
  weeklyThresholdMinutes?: number | null;
  /** 0 = Sunday .. 6 = Saturday. */
  weekStartDay?: number;
  /** Weekdays (0 = Sunday .. 6 = Saturday) billed as double time. */
  doubleTimeWeekdays?: readonly number[];
  doubleTimeMultiplierBps?: number | null;
  clientOvertimeMethod?: ClientOvertimeMethod;
  clientOvertimeMultiplierBps?: number | null;
  clientOvertimeRateMinor?: number | null;
  workerOvertimePay?: WorkerOvertimePay;
  workerOvertimeMultiplierBps?: number | null;
}>;

export type ProjectCommercialPolicyInput = Readonly<{
  projectId: string;
  effectiveFrom: string;
  overtimeEnabled: boolean;
  overtimeThresholdMinutes: number | null;
  travelClientBillable: boolean;
  customerSignoffRequired: boolean;
}> &
  ProjectOvertimeRulesInput;

export type ProjectOvertimeRules = Readonly<{
  weeklyThresholdMinutes: number | null;
  weekStartDay: number;
  doubleTimeWeekdays: readonly number[];
  doubleTimeMultiplierBps: number | null;
  clientOvertimeMethod: ClientOvertimeMethod;
  clientOvertimeMultiplierBps: number | null;
  clientOvertimeRateMinor: number | null;
  workerOvertimePay: WorkerOvertimePay;
  workerOvertimeMultiplierBps: number | null;
}>;

export type ProjectCommercialPolicy = Readonly<{
  id: string;
  projectId: string;
  supersedesPolicyId: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  overtimeEnabled: boolean;
  overtimeThresholdMinutes: number | null;
  travelClientBillable: boolean;
  customerSignoffRequired: boolean;
  createdBy: string;
  version: number;
}> &
  ProjectOvertimeRules;

type ProjectCommercialPolicyRow = Readonly<{
  id: string;
  project_id: string;
  supersedes_policy_id: string | null;
  effective_from: string;
  effective_to: string | null;
  overtime_enabled: number;
  overtime_threshold_minutes: number | null;
  travel_client_billable: number;
  customer_signoff_required: number;
  created_by: string;
  version: number;
  weekly_overtime_threshold_minutes: number | null;
  week_start_day: number;
  double_time_weekdays: number;
  double_time_multiplier_bps: number | null;
  client_overtime_method: ClientOvertimeMethod;
  client_overtime_multiplier_bps: number | null;
  client_overtime_rate_minor: number | null;
  worker_overtime_pay: WorkerOvertimePay;
  worker_overtime_multiplier_bps: number | null;
}>;

const POLICY_COLUMNS = `id,project_id,supersedes_policy_id,effective_from,effective_to,
  overtime_enabled,overtime_threshold_minutes,travel_client_billable,
  customer_signoff_required,created_by,version,
  weekly_overtime_threshold_minutes,week_start_day,double_time_weekdays,
  double_time_multiplier_bps,client_overtime_method,client_overtime_multiplier_bps,
  client_overtime_rate_minor,worker_overtime_pay,worker_overtime_multiplier_bps`;

const DEFAULT_OVERTIME_RULES: ProjectOvertimeRules = {
  weeklyThresholdMinutes: null,
  weekStartDay: 1,
  doubleTimeWeekdays: [],
  doubleTimeMultiplierBps: null,
  clientOvertimeMethod: 'rate_card',
  clientOvertimeMultiplierBps: null,
  clientOvertimeRateMinor: null,
  workerOvertimePay: 'flat',
  workerOvertimeMultiplierBps: null,
};

function weekdayMask(days: readonly number[]): number {
  return days.reduce((mask, day) => mask | (1 << day), 0);
}

function weekdaysOf(mask: number): number[] {
  return [0, 1, 2, 3, 4, 5, 6].filter((day) => mask & (1 << day));
}

function isMultiplierBps(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 10_000 && (value as number) <= 50_000;
}

/** Resolve and validate the overtime rules of a new policy (carry-over, then checks). */
export function resolveOvertimeRules(
  input: ProjectOvertimeRulesInput,
  previous: ProjectOvertimeRules | null,
  validation: ErrorFactory,
): ProjectOvertimeRules {
  const base = previous ?? DEFAULT_OVERTIME_RULES;
  const pick = <K extends keyof ProjectOvertimeRules>(key: K): ProjectOvertimeRules[K] =>
    (input[key] === undefined ? base[key] : input[key]) as ProjectOvertimeRules[K];
  const rules: ProjectOvertimeRules = {
    weeklyThresholdMinutes: pick('weeklyThresholdMinutes'),
    weekStartDay: pick('weekStartDay'),
    doubleTimeWeekdays: [...new Set(pick('doubleTimeWeekdays'))].sort(),
    doubleTimeMultiplierBps: pick('doubleTimeMultiplierBps'),
    clientOvertimeMethod: pick('clientOvertimeMethod'),
    clientOvertimeMultiplierBps: pick('clientOvertimeMultiplierBps'),
    clientOvertimeRateMinor: pick('clientOvertimeRateMinor'),
    workerOvertimePay: pick('workerOvertimePay'),
    workerOvertimeMultiplierBps: pick('workerOvertimeMultiplierBps'),
  };
  const weekly = rules.weeklyThresholdMinutes;
  if (weekly !== null && (!Number.isInteger(weekly) || weekly < 60 || weekly > 10_080))
    return validation('Weekly overtime limit must be between 1 and 168 hours');
  if (!Number.isInteger(rules.weekStartDay) || rules.weekStartDay < 0 || rules.weekStartDay > 6)
    return validation('Week start day is invalid');
  if (
    !Array.isArray(rules.doubleTimeWeekdays) ||
    rules.doubleTimeWeekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
  )
    return validation('Double-time weekdays are invalid');
  // A value that belongs to an option not chosen is dropped (stored as NULL), not refused.
  if (rules.doubleTimeWeekdays.length > 0 && !isMultiplierBps(rules.doubleTimeMultiplierBps))
    return validation('Double-time multiplier must be between 1.00 and 5.00');
  if (!['rate_card', 'multiplier', 'fixed_rate'].includes(rules.clientOvertimeMethod))
    return validation('Client overtime price is invalid');
  if (rules.clientOvertimeMethod === 'multiplier') {
    if (!isMultiplierBps(rules.clientOvertimeMultiplierBps))
      return validation('Client overtime multiplier must be between 1.00 and 5.00');
  }
  if (rules.clientOvertimeMethod === 'fixed_rate') {
    const rate = rules.clientOvertimeRateMinor;
    if (!Number.isSafeInteger(rate) || (rate as number) < 1 || (rate as number) > 100_000_000_000)
      return validation('Client overtime rate must be more than 0');
  }
  if (!['flat', 'multiplier'].includes(rules.workerOvertimePay))
    return validation('Worker overtime pay is invalid');
  // Owner decision 2026-12-03 (KHS): the client is charged the premiums, the worker is paid
  // flat. The column admits a multiplier for later; until worker pay applies the weekly and
  // double-time rules it is refused, so a stored rule never claims pay it does not make. A
  // person's own overtime pay stays in Team > Extras > Overtime (worker).
  if (rules.workerOvertimePay === 'multiplier')
    return validation('Worker pay from the project overtime rules is flat; set a person’s overtime pay in Team › Extras');
  return {
    ...rules,
    doubleTimeMultiplierBps:
      rules.doubleTimeWeekdays.length === 0 ? null : rules.doubleTimeMultiplierBps,
    clientOvertimeMultiplierBps:
      rules.clientOvertimeMethod === 'multiplier' ? rules.clientOvertimeMultiplierBps : null,
    clientOvertimeRateMinor:
      rules.clientOvertimeMethod === 'fixed_rate' ? rules.clientOvertimeRateMinor : null,
    workerOvertimeMultiplierBps: null,
  };
}

export type ProjectCommercialPolicyRepositoryDependencies = Readonly<{
  sqlite: DatabaseSync;
  transaction: <T>(work: () => T) => T;
  assertActive: (principal: Principal) => void;
  assertReadable: (principal: Principal) => void;
  audit: (
    principal: Principal,
    action: string,
    entityType: string,
    entityId: string,
    details: unknown,
  ) => void;
  now: () => string;
  errors: Readonly<{
    accessDenied: ErrorFactory;
    conflict: ErrorFactory;
    validation: ErrorFactory;
  }>;
}>;

function assertIsoDate(value: string, field: string, validation: ErrorFactory): void {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return validation(`${field} must be an ISO date`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value)
    return validation(`${field} must be an ISO date`);
}

function assertProjectId(value: string, validation: ErrorFactory): void {
  if (typeof value !== 'string' || !value.trim()) return validation('Project id is required');
}

function mapPolicy(row: ProjectCommercialPolicyRow): ProjectCommercialPolicy {
  return {
    id: row.id,
    projectId: row.project_id,
    supersedesPolicyId: row.supersedes_policy_id,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    overtimeEnabled: row.overtime_enabled === 1,
    overtimeThresholdMinutes: row.overtime_threshold_minutes,
    travelClientBillable: row.travel_client_billable === 1,
    customerSignoffRequired: row.customer_signoff_required === 1,
    createdBy: row.created_by,
    version: row.version,
    ...overtimeRulesOf(row),
  };
}

function overtimeRulesOf(row: ProjectCommercialPolicyRow): ProjectOvertimeRules {
  return {
    weeklyThresholdMinutes: row.weekly_overtime_threshold_minutes,
    weekStartDay: row.week_start_day,
    doubleTimeWeekdays: weekdaysOf(row.double_time_weekdays),
    doubleTimeMultiplierBps: row.double_time_multiplier_bps,
    clientOvertimeMethod: row.client_overtime_method,
    clientOvertimeMultiplierBps: row.client_overtime_multiplier_bps,
    clientOvertimeRateMinor: row.client_overtime_rate_minor,
    workerOvertimePay: row.worker_overtime_pay,
    workerOvertimeMultiplierBps: row.worker_overtime_multiplier_bps,
  };
}

function isSqliteConflict(error: unknown): boolean {
  return (
    error instanceof Error &&
    /commercial policy|UNIQUE constraint|FOREIGN KEY constraint|constraint failed/iu.test(
      error.message,
    )
  );
}

export class ProjectCommercialPolicyRepository {
  private readonly deps: ProjectCommercialPolicyRepositoryDependencies;

  constructor(deps: ProjectCommercialPolicyRepositoryDependencies) {
    this.deps = deps;
  }

  private assertCanWrite(principal: Principal): void {
    this.deps.assertActive(principal);
    if (!canManageBilling(principal)) return this.deps.errors.accessDenied('Finance role required');
  }

  private assertCanRead(principal: Principal): void {
    this.deps.assertReadable(principal);
    if (!canManageBilling(principal) && principal.role !== 'auditor_read_only')
      return this.deps.errors.accessDenied('Finance role required');
  }

  private assertProjectExists(projectId: string): void {
    if (!this.deps.sqlite.prepare('SELECT 1 FROM project WHERE id=?').get(projectId))
      return this.deps.errors.validation('Project not found');
  }

  private assertPolicyInput(input: ProjectCommercialPolicyInput): void {
    const { validation } = this.deps.errors;
    assertProjectId(input.projectId, validation);
    assertIsoDate(input.effectiveFrom, 'Effective from', validation);
    if (typeof input.overtimeEnabled !== 'boolean')
      return validation('Overtime enabled must be a boolean');
    if (input.overtimeEnabled) {
      if (
        !Number.isInteger(input.overtimeThresholdMinutes) ||
        input.overtimeThresholdMinutes === null ||
        input.overtimeThresholdMinutes < 1 ||
        input.overtimeThresholdMinutes > 1440
      )
        return validation('Overtime threshold is required when overtime is enabled');
    } else if (input.overtimeThresholdMinutes !== null) {
      return validation('Overtime threshold must be null when overtime is disabled');
    }
    if (typeof input.travelClientBillable !== 'boolean')
      return validation('Travel client billability must be a boolean');
    if (typeof input.customerSignoffRequired !== 'boolean')
      return validation('Customer sign-off requirement must be a boolean');
  }

  createProjectCommercialPolicy(
    principal: Principal,
    input: ProjectCommercialPolicyInput,
  ): ProjectCommercialPolicy {
    this.assertCanWrite(principal);
    this.assertPolicyInput(input);
    return this.deps.transaction(() => {
      this.assertProjectExists(input.projectId);
      const tail = this.deps.sqlite
        .prepare(
          `SELECT ${POLICY_COLUMNS}
           FROM project_commercial_policy
           WHERE project_id=?
             AND NOT EXISTS(
               SELECT 1 FROM project_commercial_policy successor
               WHERE successor.supersedes_policy_id=project_commercial_policy.id
             )
           ORDER BY version DESC, effective_from DESC, id DESC
           LIMIT 1`,
        )
        .get(input.projectId) as ProjectCommercialPolicyRow | undefined;
      if (tail && input.effectiveFrom <= tail.effective_from)
        return this.deps.errors.conflict(
          'Commercial policy effective date must follow the current policy tail',
        );
      const overtime = resolveOvertimeRules(
        input,
        tail ? overtimeRulesOf(tail) : null,
        this.deps.errors.validation,
      );

      const id = newId();
      const version = tail ? tail.version + 1 : 1;
      try {
        this.deps.sqlite
          .prepare(
            `INSERT INTO project_commercial_policy(
               id,project_id,supersedes_policy_id,effective_from,effective_to,
               overtime_enabled,overtime_threshold_minutes,travel_client_billable,
               customer_signoff_required,created_by,created_at,version,
               weekly_overtime_threshold_minutes,week_start_day,double_time_weekdays,
               double_time_multiplier_bps,client_overtime_method,client_overtime_multiplier_bps,
               client_overtime_rate_minor,worker_overtime_pay,worker_overtime_multiplier_bps
             ) VALUES(?,?,?,?,NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            id,
            input.projectId,
            tail?.id ?? null,
            input.effectiveFrom,
            input.overtimeEnabled ? 1 : 0,
            input.overtimeThresholdMinutes,
            input.travelClientBillable ? 1 : 0,
            input.customerSignoffRequired ? 1 : 0,
            principal.userId,
            this.deps.now(),
            version,
            overtime.weeklyThresholdMinutes,
            overtime.weekStartDay,
            weekdayMask(overtime.doubleTimeWeekdays),
            overtime.doubleTimeMultiplierBps,
            overtime.clientOvertimeMethod,
            overtime.clientOvertimeMultiplierBps,
            overtime.clientOvertimeRateMinor,
            overtime.workerOvertimePay,
            overtime.workerOvertimeMultiplierBps,
          );
      } catch (error) {
        if (isSqliteConflict(error))
          return this.deps.errors.conflict(
            'Commercial policy changed or overlaps the current tail',
          );
        throw error;
      }
      const row = this.deps.sqlite
        .prepare(
          `SELECT ${POLICY_COLUMNS} FROM project_commercial_policy WHERE id=?`,
        )
        .get(id) as ProjectCommercialPolicyRow | undefined;
      if (!row) return this.deps.errors.conflict('Commercial policy was not created');
      const policy = mapPolicy(row);
      this.deps.audit(
        principal,
        'project_commercial_policy.create',
        'project_commercial_policy',
        policy.id,
        {
          projectId: input.projectId,
          commercialPolicyId: policy.id,
          commercialPolicyVersion: policy.version,
          effectiveFrom: policy.effectiveFrom,
          overtimeEnabled: policy.overtimeEnabled,
          overtimeThresholdMinutes: policy.overtimeThresholdMinutes,
          travelClientBillable: policy.travelClientBillable,
          customerSignoffRequired: policy.customerSignoffRequired,
          weeklyOvertimeThresholdMinutes: policy.weeklyThresholdMinutes,
          weekStartDay: policy.weekStartDay,
          doubleTimeWeekdays: policy.doubleTimeWeekdays,
          doubleTimeMultiplierBps: policy.doubleTimeMultiplierBps,
          clientOvertimeMethod: policy.clientOvertimeMethod,
          clientOvertimeMultiplierBps: policy.clientOvertimeMultiplierBps,
          clientOvertimeRateMinor: policy.clientOvertimeRateMinor,
          workerOvertimePay: policy.workerOvertimePay,
          workerOvertimeMultiplierBps: policy.workerOvertimeMultiplierBps,
        },
      );
      return policy;
    });
  }

  listProjectCommercialPolicies(
    principal: Principal,
    projectId: string,
  ): readonly ProjectCommercialPolicy[] {
    this.assertCanRead(principal);
    assertProjectId(projectId, this.deps.errors.validation);
    this.assertProjectExists(projectId);
    const rows = this.deps.sqlite
      .prepare(
        `SELECT ${POLICY_COLUMNS}
         FROM project_commercial_policy
         WHERE project_id=?
         ORDER BY version ASC, effective_from ASC, id ASC`,
      )
      .all(projectId) as ProjectCommercialPolicyRow[];
    return rows.map(mapPolicy);
  }

  resolveProjectCommercialPolicy(
    principal: Principal,
    projectId: string,
    onDate: string,
  ): ProjectCommercialPolicy {
    this.assertCanRead(principal);
    assertProjectId(projectId, this.deps.errors.validation);
    assertIsoDate(onDate, 'Policy date', this.deps.errors.validation);
    this.assertProjectExists(projectId);
    const row = this.deps.sqlite
      .prepare(
        `SELECT ${POLICY_COLUMNS}
         FROM project_commercial_policy
         WHERE project_id=? AND effective_from<=?
         ORDER BY effective_from DESC, version DESC, id DESC
         LIMIT 1`,
      )
      .get(projectId, onDate) as ProjectCommercialPolicyRow | undefined;
    if (!row) return this.deps.errors.validation('No commercial policy is effective on this date');
    return mapPolicy(row);
  }
}
