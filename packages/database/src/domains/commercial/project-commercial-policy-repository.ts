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
  /**
   * True when any overtime rule is set: the daily limit, the weekly limit or a double-time
   * weekday (owner call 2026-12-04, item 18). The stored `overtimeEnabled` flag only reflects
   * the daily limit, so screens read this instead.
   */
  overtimeRuleSet: boolean;
}> &
  ProjectOvertimeRules;

export type CopyProjectOvertimeRulesInput = Readonly<{
  projectId: string;
  sourceProjectId: string;
  effectiveFrom: string;
}>;

/** Any overtime rule set (daily limit, weekly limit or double-time weekday). */
export function hasAnyOvertimeRule(
  policy: Pick<ProjectCommercialPolicy, 'overtimeEnabled' | 'weeklyThresholdMinutes' | 'doubleTimeWeekdays'>,
): boolean {
  return (
    policy.overtimeEnabled ||
    policy.weeklyThresholdMinutes !== null ||
    policy.doubleTimeWeekdays.length > 0
  );
}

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
  // Owner decision 2026-12-04 (answer 8): the worker gets the regular rate for derived overtime
  // ('flat', the default) unless the owner explicitly sets a worker multiplier here. The client
  // can pay a premium while the worker stays flat. A person's own overtime pay in
  // Team › Extras › Overtime (worker) still wins over this project rule.
  if (
    rules.workerOvertimePay === 'multiplier' &&
    !isMultiplierBps(rules.workerOvertimeMultiplierBps)
  )
    return validation('Worker overtime multiplier must be between 1.00 and 5.00');
  return {
    ...rules,
    doubleTimeMultiplierBps:
      rules.doubleTimeWeekdays.length === 0 ? null : rules.doubleTimeMultiplierBps,
    clientOvertimeMultiplierBps:
      rules.clientOvertimeMethod === 'multiplier' ? rules.clientOvertimeMultiplierBps : null,
    clientOvertimeRateMinor:
      rules.clientOvertimeMethod === 'fixed_rate' ? rules.clientOvertimeRateMinor : null,
    workerOvertimeMultiplierBps:
      rules.workerOvertimePay === 'multiplier' ? rules.workerOvertimeMultiplierBps : null,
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
  const rules = overtimeRulesOf(row);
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
    overtimeRuleSet: hasAnyOvertimeRule({
      overtimeEnabled: row.overtime_enabled === 1,
      weeklyThresholdMinutes: rules.weeklyThresholdMinutes,
      doubleTimeWeekdays: rules.doubleTimeWeekdays,
    }),
    ...rules,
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
    return this.createPolicyVersion(principal, input, null);
  }

  /**
   * "Copy rules from another project of this client": the overtime rules of the source
   * project's version in force on `effectiveFrom` become a new effective version of this
   * project (append-only, audited as `project_commercial_policy.create` with the source).
   * Travel and customer sign-off stay this project's own. Later changes to the source do not
   * follow.
   */
  copyProjectOvertimeRules(
    principal: Principal,
    input: CopyProjectOvertimeRulesInput,
  ): ProjectCommercialPolicy {
    this.assertCanWrite(principal);
    const { validation } = this.deps.errors;
    assertProjectId(input.projectId, validation);
    assertProjectId(input.sourceProjectId, validation);
    assertIsoDate(input.effectiveFrom, 'Effective from', validation);
    if (input.projectId === input.sourceProjectId)
      return validation('Choose another project to copy the rules from');
    return this.deps.transaction(() => {
      const projects = this.deps.sqlite
        .prepare('SELECT id,client_id FROM project WHERE id IN (?,?)')
        .all(input.projectId, input.sourceProjectId) as Array<{ id: string; client_id: string }>;
      const target = projects.find((project) => project.id === input.projectId);
      const source = projects.find((project) => project.id === input.sourceProjectId);
      if (!target || !source) return validation('Project not found');
      if (target.client_id !== source.client_id)
        return validation('Rules can only be copied from a project of the same client');
      const from = this.policyRowOn(input.sourceProjectId, input.effectiveFrom);
      if (!from || !hasAnyOvertimeRule(mapPolicy(from)))
        return validation('That project has no overtime rules to copy');
      const own = this.tailRow(input.projectId);
      const rules = overtimeRulesOf(from);
      return this.createPolicyVersion(
        principal,
        {
          projectId: input.projectId,
          effectiveFrom: input.effectiveFrom,
          overtimeEnabled: from.overtime_enabled === 1,
          overtimeThresholdMinutes: from.overtime_enabled === 1 ? from.overtime_threshold_minutes : null,
          travelClientBillable: own ? own.travel_client_billable === 1 : true,
          customerSignoffRequired: own ? own.customer_signoff_required === 1 : false,
          ...rules,
        },
        { copiedFromProjectId: source.id, copiedFromPolicyId: from.id },
      );
    });
  }

  private tailRow(projectId: string): ProjectCommercialPolicyRow | undefined {
    return this.deps.sqlite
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
      .get(projectId) as ProjectCommercialPolicyRow | undefined;
  }

  private policyRowOn(projectId: string, onDate: string): ProjectCommercialPolicyRow | undefined {
    return this.deps.sqlite
      .prepare(
        `SELECT ${POLICY_COLUMNS}
         FROM project_commercial_policy
         WHERE project_id=? AND effective_from<=?
         ORDER BY effective_from DESC, version DESC, id DESC
         LIMIT 1`,
      )
      .get(projectId, onDate) as ProjectCommercialPolicyRow | undefined;
  }

  private createPolicyVersion(
    principal: Principal,
    input: ProjectCommercialPolicyInput,
    copied: Readonly<{ copiedFromProjectId: string; copiedFromPolicyId: string }> | null,
  ): ProjectCommercialPolicy {
    this.assertCanWrite(principal);
    this.assertPolicyInput(input);
    return this.deps.transaction(() => {
      this.assertProjectExists(input.projectId);
      const tail = this.tailRow(input.projectId);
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
          overtimeRuleSet: policy.overtimeRuleSet,
          ...(copied ?? {}),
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
    const row = this.policyRowOn(projectId, onDate);
    if (!row) return this.deps.errors.validation('No commercial policy is effective on this date');
    return mapPolicy(row);
  }
}
