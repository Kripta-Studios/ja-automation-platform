import { z } from 'zod';

const shortText = z.string().trim().min(1).max(160);
const message = z.string().trim().min(20).max(5_000);
const honeypot = z.string().max(0).optional().default('');

export const contactSchema = z.object({
  name: shortText,
  company: shortText,
  email: z.email().max(254),
  phone: z.string().trim().max(40).optional().default(''),
  site: shortText,
  industry: shortText,
  projectType: shortText,
  platform: z.string().trim().max(160).optional().default(''),
  preferredContact: z.enum(['email', 'phone']),
  message,
  website: honeypot,
});

export const aquarexInquirySchema = contactSchema.pick({
  name: true,
  company: true,
  email: true,
  phone: true,
  site: true,
  message: true,
  website: true,
});

export const careerInterestSchema = z.object({
  name: shortText,
  email: z.email().max(254),
  location: shortText,
  profile: shortText,
  platforms: z.string().trim().max(500),
  travel: z.enum(['yes', 'limited', 'no']),
  message,
  website: honeypot,
});

export const supportSchema = z.object({
  name: shortText,
  company: shortText,
  email: z.email().max(254),
  phone: shortText,
  site: shortText,
  platform: shortText,
  urgency: z.enum(['production_stopped', 'degraded', 'planned']),
  message,
  website: honeypot,
});

export const offlineMutationSchema = z.object({
  mutationId: z.uuid(),
  entityType: shortText,
  entityId: z.uuid(),
  baseVersion: z.int().nonnegative(),
  createdAt: z.iso.datetime(),
  payload: z.record(z.string(), z.unknown()),
  attachments: z.array(z.uuid()).max(20),
});

/** Keep aligned with CURRENCIES in @ja/money (curated ISO 4217 list). */
export const currencySchema = z.enum([
  'USD',
  'EUR',
  'MXN',
  'BRL',
  'CAD',
  'GBP',
  'CHF',
  'ARS',
  'CNY',
  'JPY',
]);
export const reportLocaleSchema = z.enum(['en', 'pt', 'es']);
export const uuidSchema = z.uuid();
export const isValidIanaTimeZone = (value: string): boolean => {
  const timeZone = value.trim();
  if (!timeZone || timeZone.length > 100 || /^[+-]\d/.test(timeZone)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0);
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
};
export const clientTimeZoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(isValidIanaTimeZone, 'problem.client.timezoneInvalid');
// Imported clients retain stable, non-UUID IDs. The repository checks that
// these IDs refer to an active client before accepting a mutation.
export const clientRecordIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
// Imported projects also retain stable non-UUID IDs (for example
// project-cp020-dfw). Repository authorization verifies the referenced row.
export const projectRecordIdSchema = clientRecordIdSchema;
export const minorUnitsSchema = z.string().regex(/^\d+$/, 'Use non-negative integer minor units');
const optionalMinorUnitsSchema = z
  .union([z.literal(''), minorUnitsSchema])
  .optional()
  .transform((value) => (value ? BigInt(value) : undefined));
const isoDateSchema = z.iso.date();
const requiredText = (maximum: number) => z.string().trim().min(1).max(maximum);
const optionalText = (maximum: number) =>
  z
    .string()
    .trim()
    .max(maximum)
    .optional()
    .transform((value) => value || undefined);
const integerFromForm = (minimum: number, maximum: number) =>
  z.coerce.number().int().min(minimum).max(maximum);

export const clientInputSchema = z
  .object({
    clientCode: optionalText(40),
    legalName: z.string().trim().min(2).max(300),
    displayName: z.string().trim().min(2).max(160),
    currency: currencySchema,
    timezone: clientTimeZoneSchema,
    billingEmail: z.union([z.literal(''), z.email().max(254)]).optional(),
    billingContactName: z.preprocess(
      (value) => (typeof value === 'string' && !value.trim() ? undefined : value),
      z.string().trim().min(2).max(160).optional(),
    ),
    billingAddress: z.string().trim().min(5).max(2000),
    paymentTermsDays: z.coerce.number().int().min(0).max(365).default(30),
    poReference: z.string().trim().max(200).optional(),
    notes: z.string().trim().max(5000).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (!value.billingEmail && !value.billingContactName) {
      context.addIssue({
        code: 'custom',
        path: ['billingEmail'],
        message: 'A billing contact name or billing email is required',
      });
    }
  });

/**
 * The client editor is deliberately an allowlisted partial update.  Identity
 * and optimistic-concurrency fields remain mandatory so a browser cannot
 * submit an unversioned or over-posted client mutation.
 */
export const clientUpdateInputSchema = z
  .object({
    clientId: clientRecordIdSchema,
    version: z.coerce.number().int().positive(),
    clientCode: z
      .union([z.literal(''), z.string().trim().max(40)])
      .optional()
      .transform((value) => (value === '' ? null : value)),
    legalName: z.string().trim().min(2).max(300).optional(),
    displayName: z.string().trim().min(2).max(160).optional(),
    currency: currencySchema.optional(),
    timezone: clientTimeZoneSchema.optional(),
    billingEmail: z.union([z.literal(''), z.email().max(254)]).optional(),
    billingContactName: z.union([z.literal(''), z.string().trim().min(2).max(160)]).optional(),
    billingAddress: z.string().trim().min(5).max(2000).optional(),
    paymentTermsDays: z.coerce.number().int().min(0).max(365).optional(),
    poReference: z.string().trim().max(200).optional(),
    taxId: z.string().trim().max(64).optional(),
    notes: z.string().trim().max(5000).optional(),
  })
  .strict();

export const projectInputSchema = z
  .object({
    clientId: clientRecordIdSchema,
    /** Required for new Essential projects; legacy rows remain nullable in storage. */
    costCenterCode: z.string().trim().min(1).max(120),
    projectNumber: z.string().trim().max(120).optional(),
    name: z.string().trim().min(2).max(200),
    description: z.string().trim().max(5000).optional(),
    projectAlias: z.string().trim().max(120).optional(),
    timezone: z.string().trim().min(1).max(100),
    currency: currencySchema,
    billingModel: z.enum([
      'tm',
      'tm_daily_minimum',
      'all_in',
      'capped_tm',
      'milestone',
      'hybrid',
      'internal',
    ]),
    siteName: z.string().trim().max(200).optional(),
    onsiteManager: z.string().trim().max(200).optional(),
    siteLocation: z.string().trim().max(500).optional(),
    clientOfficeId: z.union([z.literal(''), clientRecordIdSchema]).optional(),
    onsiteContactId: z.union([z.literal(''), clientRecordIdSchema]).optional(),
    onsiteContactName: z.string().trim().max(160).optional(),
    onsiteContactEmail: z.union([z.literal(''), z.email().max(254)]).optional(),
    onsiteContactPhone: z.string().trim().max(60).optional(),
    onsiteContactRole: z.string().trim().max(120).optional(),
    country: z.string().trim().max(100).optional(),
    expectedHoursPerDay: z.union([z.literal(''), z.coerce.number().min(0).max(24)]).optional(),
    // Optional: blank means no expected hours (owner decision 2026-11-16).
    expectedMinutesPerDay: z.coerce.number().int().min(0).max(1440).default(0),
    clientDailyMinimumHours: z.union([z.literal(''), z.coerce.number().min(0).max(24)]).optional(),
    clientDailyMinimumMinutes: z
      .union([z.literal(''), z.coerce.number().int().min(0).max(1440)])
      .optional(),
    poNumber: z.string().trim().max(100).optional(),
    contractNumber: z.string().trim().max(160).optional(),
    projectManagerId: z.union([z.literal(''), uuidSchema]).optional(),
    startDate: z.union([z.literal(''), z.iso.date()]).optional(),
    plannedEndDate: z.union([z.literal(''), z.iso.date()]).optional(),
    budgetType: z
      .enum(['none', 'revenue', 'purchase_order', 'labor', 'travel', 'expense', 'combined'])
      .default('none'),
    revenueBudgetMinor: optionalMinorUnitsSchema,
    poCapMinor: optionalMinorUnitsSchema,
    fixedPriceMinor: optionalMinorUnitsSchema,
    laborBudgetMinutes: z
      .union([z.literal(''), z.coerce.number().int().nonnegative()])
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    travelBudgetMinor: optionalMinorUnitsSchema,
    expenseBudgetMinor: optionalMinorUnitsSchema,
    otherCostBudgetMinor: optionalMinorUnitsSchema,
    weeklyCloseEnabled: z.coerce.boolean().default(false),
    dailyReportRequired: z.coerce.boolean().default(false),
    technicalReportingRequired: z.coerce.boolean().default(false),
    notes: z.string().trim().max(5000).optional(),
  })
  .strict()
  .transform((data) => {
    const expectedMinutes =
      data.expectedHoursPerDay !== undefined && data.expectedHoursPerDay !== ''
        ? Math.round(Number(data.expectedHoursPerDay) * 60)
        : data.expectedMinutesPerDay;
    const clientDailyMinimumMinutes =
      data.clientDailyMinimumHours !== undefined && data.clientDailyMinimumHours !== ''
        ? Math.round(Number(data.clientDailyMinimumHours) * 60)
        : data.clientDailyMinimumMinutes === '' || data.clientDailyMinimumMinutes === undefined
          ? undefined
          : data.clientDailyMinimumMinutes;
    return {
      ...data,
      expectedMinutesPerDay: expectedMinutes,
      clientDailyMinimumMinutes,
    };
  });

export const clientContactInputSchema = z.object({
  clientId: clientRecordIdSchema,
  name: z.string().trim().min(2).max(160),
  email: z.union([z.literal(''), z.email().max(254)]).optional(),
  phone: z.string().trim().max(60).optional(),
  role: z.string().trim().max(120).optional(),
  company: z.string().trim().max(200).optional(),
  location: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(5000).optional(),
  contactType: z.enum(['general', 'onsite']).default('general'),
  isBillingContact: z.coerce.boolean().default(false),
  isPrimary: z.coerce.boolean().default(false),
});

export const milestoneInputSchema = z.object({
  projectId: projectRecordIdSchema,
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(5000).optional(),
  amountMinor: minorUnitsSchema.transform((value) => BigInt(value)),
  dueOn: z.union([z.literal(''), z.iso.date()]).optional(),
});

export const scheduleInputSchema = z.object({
  projectId: projectRecordIdSchema,
  timezone: z.string().trim().min(1).max(100),
  mondayMinutes: z.coerce.number().int().min(0).max(1440).default(600),
  tuesdayMinutes: z.coerce.number().int().min(0).max(1440).default(600),
  wednesdayMinutes: z.coerce.number().int().min(0).max(1440).default(600),
  thursdayMinutes: z.coerce.number().int().min(0).max(1440).default(600),
  fridayMinutes: z.coerce.number().int().min(0).max(1440).default(600),
  saturdayMinutes: z.coerce.number().int().min(0).max(1440).default(600),
  sundayMinutes: z.coerce.number().int().min(0).max(1440).default(0),
  effectiveFrom: z.iso.date(),
});

export const skillInputSchema = z.object({
  code: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(160),
});

export const workerSkillInputSchema = z.object({
  workerId: uuidSchema,
  skillId: uuidSchema,
  proficiency: z.coerce.number().int().min(1).max(5),
});

export const availabilityInputSchema = z
  .object({
    id: uuidSchema.optional(),
    version: z.coerce.number().int().positive().optional(),
    workerId: uuidSchema,
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    availability: z.enum(['available', 'unavailable', 'tentative']),
    note: z.string().trim().max(1000).optional(),
  })
  .refine((input) => (input.id !== undefined) === (input.version !== undefined), {
    message: 'Availability id and version are required together',
    path: ['version'],
  })
  .refine((input) => Date.parse(input.endsAt) > Date.parse(input.startsAt), {
    message: 'Availability end must follow start',
    path: ['endsAt'],
  });

export const assignmentInputSchema = z.object({
  projectId: projectRecordIdSchema,
  workerId: z.string().min(1).max(100),
  startsOn: z.iso.date(),
  endsOn: z.union([z.literal(''), z.iso.date()]).optional(),
  plannedMinutes: z
    .union([z.literal(''), z.coerce.number().int().nonnegative()])
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
});

const optionalClockTime = z
  .union([z.literal(''), z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm')])
  .optional()
  .transform((value) => value || undefined);

export const timeInputSchema = z
  .object({
    projectId: projectRecordIdSchema,
    workDate: z.iso.date(),
    category: z.enum([
      'regular',
      'commissioning',
      'overtime',
      'weekend_holiday',
      'travel',
      'standby',
      'remote_support',
      'training',
      'internal',
    ]),
    activityCode: z.string().trim().max(100).optional(),
    minutes: z
      .union([z.literal(''), z.coerce.number().int().min(0).max(1440)])
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    startTime: optionalClockTime,
    endTime: optionalClockTime,
    breakMinutes: z
      .union([z.literal(''), z.coerce.number().int().min(0).max(1440)])
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    // Activity summary is optional: the owner removed it from Log time.
    summary: z.string().trim().max(5000).optional().default(''),
  })
  .superRefine((input, context) => {
    const hasStart = input.startTime !== undefined;
    const hasEnd = input.endTime !== undefined;
    if (hasStart !== hasEnd) {
      context.addIssue({
        code: 'custom',
        path: [hasStart ? 'endTime' : 'startTime'],
        message: 'Start and end time are required together',
      });
      return;
    }
    if (!hasStart || !hasEnd) {
      if (input.minutes === undefined) {
        context.addIssue({
          code: 'custom',
          path: ['minutes'],
          message: 'Minutes are required when no time interval is provided',
        });
      }
      if (input.breakMinutes !== undefined && input.breakMinutes !== 0) {
        context.addIssue({
          code: 'custom',
          path: ['breakMinutes'],
          message: 'Break minutes require a time interval',
        });
      }
      return;
    }
    const startTime = input.startTime as string;
    const endTime = input.endTime as string;
    const startMinutes = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3));
    const endMinutes = Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3));
    const breakMinutes = input.breakMinutes ?? 0;
    // An end at or before the start is an overnight shift that ends the next
    // day; it stays attributed to the start date. Equal times are invalid.
    const elapsedMinutes =
      endMinutes > startMinutes ? endMinutes - startMinutes : endMinutes + 1440 - startMinutes;
    if (endMinutes === startMinutes) {
      context.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'End time must be later on the same day',
      });
    } else if (breakMinutes >= elapsedMinutes) {
      context.addIssue({
        code: 'custom',
        path: ['breakMinutes'],
        message: 'Break must leave positive working time',
      });
    }
  })
  .transform((input) => {
    if (input.startTime === undefined || input.endTime === undefined) {
      const {
        startTime: _startTime,
        endTime: _endTime,
        breakMinutes: _breakMinutes,
        ...legacy
      } = input;
      return {
        ...legacy,
        minutes: input.minutes as number,
        startTime: undefined,
        endTime: undefined,
        breakMinutes: undefined,
      };
    }
    const startMinutes =
      Number(input.startTime.slice(0, 2)) * 60 + Number(input.startTime.slice(3));
    const endMinutes = Number(input.endTime.slice(0, 2)) * 60 + Number(input.endTime.slice(3));
    const breakMinutes = input.breakMinutes ?? 0;
    return {
      ...input,
      startTime: input.startTime,
      endTime: input.endTime,
      breakMinutes,
      minutes:
        (endMinutes > startMinutes ? endMinutes - startMinutes : endMinutes + 1440 - startMinutes) -
        breakMinutes,
    };
  });

export const versionedRecordSchema = z.object({
  id: uuidSchema,
  version: z.coerce.number().int().positive(),
});

/** Plan 02 section 11 / plan 12 4.9: the forms accept 1 to 999 of the same thing. */
export const EXPENSE_QUANTITY_MAX = 999;
export const EXPENSE_QUANTITY_MISMATCH = 'Expense amount must equal quantity x unit amount';
export const expenseQuantitySchema = z.coerce
  .number()
  .int('Enter a whole number from 1 to 999')
  .min(1, 'Enter a whole number from 1 to 999')
  .max(EXPENSE_QUANTITY_MAX, 'Enter a whole number from 1 to 999');

export const expenseInputSchema = z
  .object({
    projectId: projectRecordIdSchema,
    spentOn: z.iso.date(),
    occurredTimeLocal: z
      .union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)])
      .optional()
      .transform((value) => value || undefined),
    timeEntryId: z
      .union([z.literal(''), uuidSchema])
      .optional()
      .transform((value) => value || undefined),
    vendor: z.string().trim().max(200).default(''),
    category: z.enum([
      'hotel',
      'rental_car',
      'fuel',
      'tolls',
      'parking',
      'airfare',
      'ground_transport',
      'meals',
      'per_diem',
      'materials',
      'tools',
      'shipping',
      'phone_data',
      'visa_permit',
      'other',
    ]),
    description: z.string().trim().min(3).max(5000),
    currency: currencySchema,
    amountMinor: minorUnitsSchema.transform((value) => BigInt(value)),
    /**
     * Plan 02 section 11: several of the same thing (4 meals). The amount is then the total and
     * equals quantity x unitAmountMinor exactly. Both absent: a single amount (unchanged).
     */
    quantity: expenseQuantitySchema.optional(),
    unitAmountMinor: minorUnitsSchema.transform((value) => BigInt(value)).optional(),
    whoPaid: z.enum(['worker', 'company_card', 'company_direct', 'client', 'third_party']),
    paymentMethod: z.string().trim().max(80).optional(),
    receiptRequired: z.coerce.boolean().default(false),
    receiptDocumentId: z.union([z.literal(''), uuidSchema]).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.quantity === undefined && value.unitAmountMinor === undefined) return;
    if (
      value.quantity === undefined ||
      value.unitAmountMinor === undefined ||
      BigInt(value.quantity) * value.unitAmountMinor !== value.amountMinor
    )
      context.addIssue({
        code: 'custom',
        path: ['quantity'],
        message: EXPENSE_QUANTITY_MISMATCH,
      });
  });

export const approvalDecisionSchema = z
  .object({
    id: uuidSchema,
    type: z.enum(['time', 'expense']),
    decision: z.enum(['approved', 'needs_changes', 'rejected']),
    // Same rule as every other send-back note: 3 to 2,000 characters.
    reason: z.string().trim().max(2000).optional(),
  })
  .superRefine((value, context) => {
    if (value.decision !== 'approved' && (value.reason?.length ?? 0) < 3)
      context.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'A reason is required',
      });
  });

export const financeDecisionSchema = z.object({
  id: uuidSchema,
  type: z.enum(['time', 'expense']),
  billable: z.enum(['yes', 'no']).optional(),
});

const commercialPolicyBooleanSchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0', 'on', 'off'])])
  .transform((value) => value === true || value === 'true' || value === '1' || value === 'on');

export const projectCommercialPolicyInputSchema = z
  .object({
    projectId: projectRecordIdSchema,
    effectiveFrom: z.iso.date(),
    overtimeEnabled: commercialPolicyBooleanSchema,
    overtimeThresholdMinutes: z.preprocess(
      (value) => (value === '' || value === undefined ? null : value),
      z.union([z.null(), z.coerce.number().int().min(1).max(1440)]),
    ),
    travelClientBillable: commercialPolicyBooleanSchema,
    customerSignoffRequired: commercialPolicyBooleanSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.overtimeEnabled && value.overtimeThresholdMinutes === null)
      context.addIssue({
        code: 'custom',
        path: ['overtimeThresholdMinutes'],
        message: 'An overtime threshold is required when overtime is enabled',
      });
    if (!value.overtimeEnabled && value.overtimeThresholdMinutes !== null)
      context.addIssue({
        code: 'custom',
        path: ['overtimeThresholdMinutes'],
        message: 'The overtime threshold must be empty when overtime is disabled',
      });
  });

export const unusedProjectIssuingAuthorityReplacementInputSchema = z
  .object({
    originalAssignmentId: z
      .string()
      .trim()
      .regex(
        /^ce-project-legal-entity-assignment-[0-9a-f]{40}$/u,
        'problem.finance.input.unusedIssuerReplacement',
      ),
    legalEntityRevisionId: z
      .string()
      .trim()
      .regex(
        /^ce-legal-entity-revision-[0-9a-f]{40}$/u,
        'problem.finance.input.unusedIssuerReplacement',
      ),
    reason: z
      .string()
      .trim()
      .min(5, 'problem.finance.input.unusedIssuerReplacement')
      .max(2000, 'problem.finance.input.unusedIssuerReplacement'),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'problem.finance.input.unusedIssuerReplacement')
      .max(240, 'problem.finance.input.unusedIssuerReplacement'),
  })
  .strict();

export const projectLegalEntityAssignmentInputSchema = z
  .object({
    projectId: projectRecordIdSchema,
    legalEntityRevisionId: z
      .string()
      .trim()
      .regex(/^ce-legal-entity-revision-[0-9a-f]{40}$/u),
    effectiveFrom: isoDateSchema,
    effectiveTo: z.preprocess(
      (value) => (value === '' || value === undefined ? undefined : value),
      isoDateSchema.optional(),
    ),
    reason: z.string().trim().min(5).max(2000),
    idempotencyKey: z.string().trim().min(8).max(240),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.effectiveTo !== undefined && value.effectiveTo <= value.effectiveFrom)
      context.addIssue({
        code: 'custom',
        path: ['effectiveTo'],
        message: 'Effective to must follow effective from',
      });
  });

const nullablePlanningDateSchema = z.preprocess(
  (value) => (value === '' ? null : value),
  z.union([z.null(), isoDateSchema]),
);

/**
 * Finance-only commercial interpretation of operational expense truth.
 * This contract is intentionally strict so Worker/PM or forged browser
 * fields cannot cross the server action boundary.
 */
export const expenseCommercialClassificationInputSchema = z
  .object({
    expenseId: uuidSchema,
    expectedVersion: z.coerce.number().int().positive(),
    clientTreatment: z.enum(['all_in', 'reimbursable', 'non_billable']),
    billingTreatment: z.enum([
      'reimbursable_at_cost',
      'reimbursable_plus_markup',
      'all_in',
      'internal_non_billable',
      'client_direct',
      'allowance_per_diem',
      'informational',
    ]),
    markupBps: z.coerce.number().int().min(0).max(10_000).default(0),
    taxBps: z.coerce.number().int().min(0).max(100_000).default(0),
    reason: z.string().trim().min(1).max(2000),
    idempotencyKey: z.string().trim().min(8).max(240),
    overrideExpensePolicy: z
      .enum(['true'])
      .optional()
      .transform((value) => value === 'true'),
  })
  .strict();

export const expensePlanningDatesInputSchema = z
  .object({
    expenseId: uuidSchema,
    expectedReimbursementOn: nullablePlanningDateSchema,
    expectedRecoveryOn: nullablePlanningDateSchema,
    expectedVersion: z.coerce.number().int().positive(),
  })
  .strict();

export const compensationSettlementPlanningInputSchema = z
  .object({
    settlementId: uuidSchema,
    expectedPaymentOn: nullablePlanningDateSchema,
    expectedPreviousPaymentOn: nullablePlanningDateSchema,
  })
  .strict();

export const compensationPaymentInputSchema = z
  .object({
    settlementId: uuidSchema,
    payeeKind: z.enum(['person', 'supplier']),
    payeeId: uuidSchema,
    amountMinor: minorUnitsSchema.transform((value) => BigInt(value)),
    currency: currencySchema,
    paidOn: isoDateSchema,
    reference: z.string().trim().min(1).max(200),
    note: z.string().trim().max(2000).optional(),
    idempotencyKey: z.string().trim().min(8).max(240),
  })
  .strict();

export const compensationPaymentReversalInputSchema = z
  .object({
    paymentEventId: uuidSchema,
    reversedOn: isoDateSchema,
    reason: z.string().trim().min(3).max(2000),
    idempotencyKey: z.string().trim().min(8).max(240),
  })
  .strict();

/**
 * Invoice records created before UUID adoption use a scoped, lower-case
 * `invoice-…` identifier (for example, `invoice-cp020-013`).  Keep that
 * compatibility at the invoice boundary only; other record identifiers stay
 * UUID-only.
 */
export const invoiceRecordIdSchema = z.union([
  uuidSchema,
  z
    .string()
    .regex(/^invoice-[a-z0-9]+(?:-[a-z0-9]+)*$/u)
    .max(100),
]);

export const invoicePlanningDatesInputSchema = z
  .object({
    invoiceId: invoiceRecordIdSchema,
    plannedIssueOn: nullablePlanningDateSchema,
    expectedCollectionOn: nullablePlanningDateSchema,
    expectedVersion: z.coerce.number().int().positive(),
  })
  .strict();

/** Draft presentation edits never authorize changes to issued accounting history. */
export const invoiceDraftDetailsInputSchema = z
  .object({
    expectedVersion: z.coerce.number().int().positive(),
    expectedBillingRuleVersion: z.coerce.number().int().positive().optional(),
    invoiceDate: z.iso.date().optional(),
    dueDate: z.union([z.iso.date(), z.literal('')]).optional(),
    paymentTermsDays: z.coerce.number().int().min(0).max(365).optional(),
    expectedProjectVersion: z.coerce.number().int().positive().optional(),
    expectedIssuerSettingsVersion: z.coerce.number().int().nonnegative().optional(),
    purchaseNo: z.string().trim().max(160).optional(),
    termsAndInstructions: z
      .object({
        bankSwiftNumber: z.string().trim().max(160).optional(),
        bankAccountNumber: z.string().trim().max(160).optional(),
        bankName: z.string().trim().max(300).optional(),
        beneficiary: z.string().trim().max(300).optional(),
        bankAchRouting: z.string().trim().max(40).optional(),
        bankWireRouting: z.string().trim().max(40).optional(),
        bankSwiftEur: z.string().trim().max(160).optional(),
        pastDueNotice: z.string().trim().max(2000).optional(),
      })
      .strict()
      .optional(),
    companyInfo: z
      .object({
        name: z.string().trim().max(300).optional(),
        division: z.string().trim().max(300).optional(),
        phone: z.string().trim().max(80).optional(),
        address: z.string().trim().max(2000).optional(),
        email: z.union([z.email().max(254), z.literal('')]).optional(),
        website: z.string().trim().max(500).optional(),
      })
      .strict()
      .optional(),
    discountMinor: z.string().regex(/^\d+$/u).optional(),
    /** PO / payment terms edits apply to this draft only unless explicitly carried forward. */
    applyToFutureInvoices: z.boolean().optional(),
  })
  .strict();

/** SWIFT/BIC: 4 bank letters, 2 country letters, 2 location characters, optional 3-character branch. */
export function isValidBic(value: string): boolean {
  return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/u.test(
    value.replace(/\s+/gu, '').toUpperCase(),
  );
}

/** US ABA routing transit number: 9 digits with the 3-7-1 weighted checksum (spaces/dashes ignored). */
export function isValidAbaRoutingNumber(value: string): boolean {
  const digits = value.replace(/[\s-]+/gu, '');
  if (!/^[0-9]{9}$/u.test(digits)) return false;
  const weights = [3, 7, 1, 3, 7, 1, 3, 7, 1];
  const sum = weights.reduce((total, weight, index) => total + weight * Number(digits[index]), 0);
  return sum % 10 === 0;
}

/** A value written like an IBAN (country letters + check digits first), spaces ignored. */
export function looksLikeIban(value: string): boolean {
  return /^[A-Z]{2}[0-9]{2}[A-Z0-9]/u.test(value.replace(/\s+/gu, '').toUpperCase());
}

/** ISO 13616 mod-97 checksum. */
export function isValidIban(value: string): boolean {
  const compact = value.replace(/\s+/gu, '').toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/u.test(compact)) return false;
  const rearranged = `${compact.slice(4)}${compact.slice(0, 4)}`;
  let remainder = 0;
  for (const character of rearranged) {
    const digits = /[A-Z]/u.test(character) ? String(character.charCodeAt(0) - 55) : character;
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** Account numbers: an IBAN must pass its checksum; domestic numbers are digits, spaces and dashes. */
export function isValidBankAccountNumber(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (looksLikeIban(trimmed)) return isValidIban(trimmed);
  return /^[0-9][0-9 -]{3,40}$/u.test(trimmed);
}

export const issuerDocumentSettingsInputSchema = z
  .object({
    legalEntityId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u),
    currency: currencySchema,
    expectedVersion: z.coerce.number().int().nonnegative(),
    propagateTo: z.array(z.object({
      legalEntityId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u),
      currency: currencySchema,
      expectedVersion: z.number().int().nonnegative(),
    }).strict()).max(50).optional(),
    bankSwiftNumber: z.string().trim().max(160).optional(),
    bankAccountNumber: z.string().trim().max(160).optional(),
    bankName: z.string().trim().max(300).optional(),
    beneficiary: z.string().trim().max(300).optional(),
    bankAchRouting: z.string().trim().max(40).optional(),
    bankWireRouting: z.string().trim().max(40).optional(),
    bankSwiftEur: z.string().trim().max(160).optional(),
    companyDivision: z.string().trim().max(300).optional(),
    companyPhone: z.string().trim().max(80).optional(),
    companyEmail: z.union([z.email().max(254), z.literal('')]).optional(),
    companyWebsite: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.bankSwiftNumber && !isValidBic(value.bankSwiftNumber))
      context.addIssue({
        code: 'custom',
        path: ['bankSwiftNumber'],
        message: 'Enter a SWIFT/BIC code of 8 or 11 characters, for example WFBIUS6S.',
      });
    if (value.bankSwiftEur && !isValidBic(value.bankSwiftEur))
      context.addIssue({
        code: 'custom',
        path: ['bankSwiftEur'],
        message: 'Enter a SWIFT/BIC code of 8 or 11 characters, for example BOFAUS6S.',
      });
    for (const name of ['bankAchRouting', 'bankWireRouting'] as const)
      if (value[name] && !isValidAbaRoutingNumber(value[name]))
        context.addIssue({
          code: 'custom',
          path: [name],
          message: 'Enter the 9-digit US routing number (ABA), for example 026009593.',
        });
    if (value.bankAccountNumber && !isValidBankAccountNumber(value.bankAccountNumber))
      context.addIssue({
        code: 'custom',
        path: ['bankAccountNumber'],
        message: looksLikeIban(value.bankAccountNumber)
          ? 'This IBAN is not valid. Check the digits.'
          : 'Enter the account number with digits only, or a valid IBAN.',
      });
  });

export const invoicePeriodSchema = z.object({
  billingRuleId: uuidSchema,
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
});

export const billingRuleInputSchema = z.object({
  projectId: projectRecordIdSchema,
  legalEntityId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/),
  streamType: z.enum(['labor', 'expense', 'milestone', 'other']),
  includeExpenses: z
    .union([z.boolean(), z.enum(['true', 'false', 'on', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === 'on' || value === '1')
    .default(false),
  cadenceType: z.enum([
    'weekly',
    'every_14_days',
    'semi_monthly',
    'monthly',
    'custom',
    'milestone',
    'manual',
  ]),
  anchorDate: z.union([z.literal(''), isoDateSchema]).optional(),
  taxProfileId: z
    .union([z.literal(''), uuidSchema])
    .optional()
    .transform((value) => value || undefined),
  currency: currencySchema,
  templateId: z.string().trim().min(1).max(100).default('default'),
  recipientEmail: z.union([z.literal(''), z.email().max(254)]).optional(),
  // Imported contacts retain stable IDs; repository verifies project-client membership.
  billingContactId: z.union([z.literal(''), clientRecordIdSchema]).optional(),
  paymentTermsDays: z.coerce.number().int().min(0).max(365).default(30),
  pastDueNotice: z.string().trim().max(2000).optional(),
  fixedAmountMinor: minorUnitsSchema
    .optional()
    .transform((value) => (value ? BigInt(value) : undefined)),
  includedMinutes: z.coerce.number().int().nonnegative().optional(),
  monthlyCutoffDay: z.coerce.number().int().min(1).max(28).optional(),
  poNumberOverride: z.string().trim().max(100).optional(),
  semiMonthlyRule: z.string().trim().min(1).max(80).default('1_15_16_end'),
  groupingMode: z
    .enum(['detail', 'summary', 'by_worker', 'by_day', 'by_category'])
    .default('summary'),
  autoGenerateDraft: z.coerce.boolean().default(false),
  effectiveFrom: isoDateSchema,
});

export const invoiceIdSchema = z.object({
  invoiceId: invoiceRecordIdSchema,
  reportLocale: reportLocaleSchema.default('en'),
});

export const compensationSettlementInputSchema = z.object({
  workerId: uuidSchema,
  projectId: projectRecordIdSchema,
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
});

export const reimbursementInputSchema = z.object({
  expenseId: uuidSchema,
  amountMinor: minorUnitsSchema.optional(),
  reference: z.string().trim().min(1).max(200),
});

export const compensationRuleInputSchema = z.object({
  workerId: uuidSchema,
  projectId: z.union([z.literal(''), projectRecordIdSchema]).optional(),
  currency: currencySchema,
  ruleType: z.enum([
    'Hourly',
    'Daily',
    'FixedPerBillingPeriod',
    'FixedProjectAmount',
    'PercentageOfEligibleClientLabor',
    'CustomApprovedAdjustment',
  ]),
  rateMinor: minorUnitsSchema.optional().transform((value) => (value ? BigInt(value) : undefined)),
  rateBasis: z.enum(['hourly', 'daily']).default('hourly'),
  percentageBps: z.coerce.number().int().min(0).max(10000).optional(),
  percentageBasis: z
    .enum([
      'CLIENT_LABOR_BEFORE_TAX',
      'CLIENT_LABOR_AFTER_APPROVED_DISCOUNT',
      'ISSUED_ELIGIBLE_LABOR',
      'COLLECTED_ELIGIBLE_LABOR',
    ])
    .optional(),
  settlementTrigger: z
    .enum(['ON_APPROVED_BILLABLE_LABOR', 'ON_INVOICE_ISSUE', 'ON_CLIENT_PAYMENT'])
    .default('ON_APPROVED_BILLABLE_LABOR'),
  dailyGuaranteeMinutes: z.coerce.number().int().min(0).max(1440).optional(),
  overtimeMethod: z
    .enum([
      'NONE',
      'FIXED_RATE',
      'BASE_RATE_MULTIPLIER',
      'FIXED_ADDITION_PER_HOUR',
      'PERCENTAGE_OF_ELIGIBLE_CLIENT_OVERTIME',
    ])
    .default('NONE'),
  overtimeMultiplierBps: z.coerce.number().int().min(0).max(100000).optional(),
  overtimeRateMinor: minorUnitsSchema
    .optional()
    .transform((value) => (value ? BigInt(value) : undefined)),
  weekendMethod: z
    .enum(['BASE', 'NONE', 'FIXED_RATE', 'BASE_RATE_MULTIPLIER', 'FIXED_ADDITION_PER_HOUR'])
    .default('BASE'),
  travelMethod: z
    .enum(['BASE', 'NONE', 'FIXED_RATE', 'BASE_RATE_MULTIPLIER', 'FIXED_ADDITION_PER_HOUR'])
    .default('BASE'),
  standbyMethod: z
    .enum(['BASE', 'NONE', 'FIXED_RATE', 'BASE_RATE_MULTIPLIER', 'FIXED_ADDITION_PER_HOUR'])
    .default('BASE'),
  effectiveFrom: z.iso.date(),
  effectiveTo: z.union([z.literal(''), z.iso.date()]).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export const clientLaborRateInputSchema = z.object({
  rateBasis: z.enum(['hourly', 'daily', 'weekly']).default('hourly'),
  unitRateMinor: minorUnitsSchema
    .optional()
    .transform((value) => (value === undefined ? undefined : BigInt(value))),
  projectId: projectRecordIdSchema,
  workerId: z.union([z.literal(''), uuidSchema]).optional(),
  category: z.string().trim().max(100).optional(),
  currency: currencySchema,
  hourlyRateMinor: minorUnitsSchema.transform((value) => BigInt(value)),
  effectiveFrom: z.iso.date(),
  effectiveTo: z.union([z.literal(''), z.iso.date()]).optional(),
  overtimeMethod: z
    .enum(['NONE', 'FIXED_RATE', 'BASE_RATE_MULTIPLIER', 'FIXED_ADDITION_PER_HOUR'])
    .default('BASE_RATE_MULTIPLIER'),
  overtimeMultiplierBps: z.coerce.number().int().min(0).max(100000).optional(),
  overtimeRateMinor: minorUnitsSchema
    .optional()
    .transform((value) => (value ? BigInt(value) : undefined)),
  eligibleForPercentage: z.coerce.boolean().default(true),
  notes: z.string().trim().max(2000).optional(),
});

export const internalCostRuleInputSchema = z.object({
  workerId: uuidSchema,
  projectId: z.union([z.literal(''), projectRecordIdSchema]).optional(),
  currency: currencySchema,
  hourlyRateMinor: minorUnitsSchema.transform((value) => BigInt(value)),
  effectiveFrom: z.iso.date(),
  effectiveTo: z.union([z.literal(''), z.iso.date()]).optional(),
  overtimeMethod: z
    .enum(['NONE', 'FIXED_RATE', 'BASE_RATE_MULTIPLIER', 'FIXED_ADDITION_PER_HOUR'])
    .default('BASE_RATE_MULTIPLIER'),
  overtimeMultiplierBps: z.coerce.number().int().min(0).max(100000).optional(),
  overtimeRateMinor: minorUnitsSchema
    .optional()
    .transform((value) => (value ? BigInt(value) : undefined)),
  costMethod: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export const assignmentRateOverrideInputSchema = z.object({
  projectMemberId: uuidSchema,
  timeCategory: z.string().trim().max(100).optional(),
  activityCode: z.string().trim().max(100).optional(),
  compensationRuleId: z.union([z.literal(''), uuidSchema]).optional(),
  internalCostRuleId: z.union([z.literal(''), uuidSchema]).optional(),
  clientLaborRateId: z.union([z.literal(''), uuidSchema]).optional(),
  effectiveFrom: z.iso.date(),
  effectiveTo: z.union([z.literal(''), z.iso.date()]).optional(),
  priority: z.coerce.number().int().min(0).max(1000).default(0),
});

export const billingCloseSchema = invoicePeriodSchema.extend({
  reportLocale: reportLocaleSchema.default('en'),
});
export const accountingPackPeriodSchema = z.object({
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  reportLocale: reportLocaleSchema.default('en'),
});
export const voidInvoiceSchema = z.object({
  invoiceId: invoiceRecordIdSchema,
  reason: z.string().trim().min(5).max(2000),
  idempotencyKey: z.string().trim().min(8).max(200),
});
export const invitationInputSchema = z.object({
  email: z.email().max(254),
  role: z.enum(['owner_admin', 'finance_admin', 'project_manager', 'worker', 'auditor_read_only']),
  expiresInDays: z.coerce.number().int().min(1).max(14).default(7),
});

export const legalEntityInputSchema = z.object({
  code: z.string().trim().min(2).max(40),
  legalName: z.string().trim().min(2).max(300),
  currency: currencySchema,
  billingAddress: z.string().trim().min(5).max(2000),
  companyIdentifiers: z.string().trim().max(1000).default(''),
});

/** The same issuer in another currency (owner request 2026-12-04). */
export const legalEntityCurrencyInputSchema = z.object({
  sourceLegalEntityId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u),
  currency: currencySchema,
  code: z
    .string()
    .trim()
    .max(40)
    .regex(/^$|^[A-Za-z0-9][A-Za-z0-9_-]*$/u)
    .default(''),
});

export const invoiceNumberPolicyInputSchema = z.object({
  // Default issuers can retain a historical identifier rather than a UUID.
  // The repository still validates the selected active issuer and Owner authority.
  legalEntityId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u),
  prefix: z.string().trim().min(1).max(30),
  digits: z.coerce.number().int().min(4).max(10),
  effectiveFrom: z.iso.date(),
  accountantApprovedAt: z.iso.datetime(),
  /** "prefix_year_sequence" (<prefix>-<year>-<n>) or "client_project_sequence" (CP-<client>-<NNN>). */
  numberFormat: z.enum(['prefix_year_sequence', 'client_project_sequence']).optional(),
});

export const taxProfileInputSchema = z.object({
  legalEntityId: z
    .union([z.literal(''), z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u)])
    .optional(),
  name: z.string().trim().min(2).max(160),
  currency: currencySchema,
  effectiveFrom: z.iso.date(),
  componentName: z.string().trim().min(1).max(160),
  componentBasisPoints: z.coerce.number().int().min(0).max(100_000),
  componentCompound: z.coerce.boolean().default(false),
});
export const invitationAcceptSchema = z.object({
  token: z.string().trim().min(40).max(100),
  name: z.string().trim().min(2).max(160),
  password: z.string().min(12).max(200),
});
export const sendInvoiceSchema = z.object({
  invoiceId: invoiceRecordIdSchema,
  idempotencyKey: z.string().trim().min(8).max(200),
});

export const invoiceAdjustmentSchema = z.object({
  originalInvoiceId: invoiceRecordIdSchema,
  adjustmentType: z.enum(['credit', 'debit', 'correction']),
  amountMinor: z
    .string()
    .regex(/^\d+$/)
    .transform((value) => BigInt(value)),
  reason: z.string().trim().min(5).max(2000),
});

export const paymentInputSchema = z.object({
  invoiceId: invoiceRecordIdSchema,
  amountMinor: minorUnitsSchema.transform((value) => BigInt(value)),
  currency: currencySchema,
  receivedAt: z.iso.datetime(),
  // A payment must remain traceable in the ledger.  The v3 repository accepts
  // this as its immutable payment reference, so do not allow an empty note to
  // cross the action boundary.
  reference: z.string().trim().min(1).max(200),
  idempotencyKey: z.string().trim().min(8).max(200),
});

export const paymentReversalInputSchema = z.object({
  paymentId: uuidSchema,
  amountMinor: minorUnitsSchema.transform((value) => BigInt(value)),
  effectiveOn: isoDateSchema,
  reasonCode: z.enum(['bank_return', 'duplicate', 'entry_correction', 'other']),
  reason: z.string().trim().min(1).max(2000),
  idempotencyKey: z.string().trim().min(8).max(200),
});

export const dailyReportInputSchema = z.object({
  projectId: projectRecordIdSchema,
  workDate: isoDateSchema,
  siteShift: optionalText(160),
  summary: requiredText(5000),
  tasksCompleted: requiredText(5000),
  problemsFound: optionalText(5000),
  correctiveActions: optionalText(5000),
  clientDecisions: optionalText(5000),
  downtimeMinutes: integerFromForm(0, 1440).default(0),
  standbyReason: optionalText(2000),
  blockers: optionalText(2000),
  openItems: optionalText(3000),
  nextDayPlan: optionalText(3000),
  safetyRelated: z.boolean().default(false),
  customerContact: optionalText(200),
});

export type TechnicalReportChangeFields = Readonly<{
  problemSymptom: string;
  diagnosisRootCause: string;
  changePerformed: string;
}>;

const TECHNICAL_REPORT_CHANGE_SCHEMA = 'ja.technical-report.change.v1';

export function encodeTechnicalReportChange(fields: TechnicalReportChangeFields): string {
  return JSON.stringify({ schema: TECHNICAL_REPORT_CHANGE_SCHEMA, ...fields });
}

export function decodeTechnicalReportChange(value: unknown): TechnicalReportChangeFields | null {
  if (typeof value !== 'string' || !value.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    if (
      parsed.schema !== TECHNICAL_REPORT_CHANGE_SCHEMA ||
      typeof parsed.problemSymptom !== 'string' ||
      typeof parsed.diagnosisRootCause !== 'string' ||
      typeof parsed.changePerformed !== 'string'
    )
      return null;
    return {
      problemSymptom: parsed.problemSymptom,
      diagnosisRootCause: parsed.diagnosisRootCause,
      changePerformed: parsed.changePerformed,
    };
  } catch {
    return null;
  }
}

export const technicalReportInputSchema = z
  .object({
    projectId: projectRecordIdSchema,
    reportDate: isoDateSchema,
    systemName: requiredText(200),
    plantSite: optionalText(200),
    areaLine: optionalText(200),
    stationMachine: optionalText(200),
    systemType: optionalText(160),
    plcPlatform: optionalText(160),
    controller: optionalText(160),
    hmiScada: optionalText(160),
    networkProtocol: optionalText(160),
    softwareVersion: optionalText(160),
    programReference: optionalText(300),
    // `changeSummary` remains accepted for historical clients. New portal
    // submissions use the three explicit Client Essential fields below and
    // persist them as one versioned, atomically reviewed source value.
    changeSummary: optionalText(20000),
    problemSymptom: optionalText(5000),
    diagnosisRootCause: optionalText(5000),
    changePerformed: optionalText(5000),
    safetyRelated: z.boolean().default(false),
    productionImpact: optionalText(3000),
    validation: optionalText(5000),
    validationResult: optionalText(3000),
    openRisk: optionalText(3000),
    rollbackPlan: optionalText(5000),
  })
  .superRefine((value, context) => {
    const structured = [value.problemSymptom, value.diagnosisRootCause, value.changePerformed];
    if (!value.changeSummary && structured.some((entry) => !entry))
      for (const [index, path] of [
        [0, 'problemSymptom'],
        [1, 'diagnosisRootCause'],
        [2, 'changePerformed'],
      ] as const)
        if (!structured[index])
          context.addIssue({
            code: 'custom',
            path: [path],
            message: 'Problem, diagnosis, and change performed are required',
          });
    if (value.safetyRelated && !value.validation)
      context.addIssue({
        code: 'custom',
        path: ['validation'],
        message: 'Safety-related changes require validation detail',
      });
    if (value.safetyRelated && !value.rollbackPlan)
      context.addIssue({
        code: 'custom',
        path: ['rollbackPlan'],
        message: 'Safety-related changes require rollback detail',
      });
  })
  .transform((value) => ({
    ...value,
    changeSummary:
      value.problemSymptom && value.diagnosisRootCause && value.changePerformed
        ? encodeTechnicalReportChange({
            problemSymptom: value.problemSymptom,
            diagnosisRootCause: value.diagnosisRootCause,
            changePerformed: value.changePerformed,
          })
        : (value.changeSummary as string),
  }));

export const technicalChangeInputSchema = z
  .object({
    projectId: projectRecordIdSchema,
    technicalReportId: z.union([z.literal(''), uuidSchema]).optional(),
    component: requiredText(200),
    originalBehavior: optionalText(5000),
    rootCause: optionalText(5000),
    changeMade: requiredText(5000),
    reason: optionalText(5000),
    safetyImpact: z.boolean().default(false),
    productionImpact: optionalText(5000),
    validation: optionalText(5000),
    validationResult: optionalText(5000),
    openRisk: optionalText(5000),
    rollbackInformation: optionalText(5000),
  })
  .superRefine((value, context) => {
    if (value.safetyImpact && !value.validation)
      context.addIssue({
        code: 'custom',
        path: ['validation'],
        message: 'Safety-impacting changes require validation detail',
      });
    if (value.safetyImpact && !value.rollbackInformation)
      context.addIssue({
        code: 'custom',
        path: ['rollbackInformation'],
        message: 'Safety-impacting changes require rollback detail',
      });
  });

export const technicalChangeDecisionSchema = z.object({
  id: uuidSchema,
  decision: z.enum(['approved', 'needs_changes', 'rejected']),
  reason: optionalText(2000),
});

export const planningAssignmentInputSchema = z.object({
  projectId: projectRecordIdSchema,
  workerId: uuidSchema,
  startsAt: z.iso.datetime(),
  endsAt: z.preprocess(
    (value) => (value === '' || value == null ? undefined : value),
    z.iso.datetime().optional(),
  ),
  plannedMinutes: z.preprocess(
    (value) => (value === '' || value == null ? undefined : value),
    integerFromForm(0, 10080).optional(),
  ),
  site: optionalText(200),
  requiredSkill: optionalText(160),
});

export const reportDecisionSchema = z
  .object({
    type: z.enum(['daily', 'technical']),
    id: uuidSchema,
    decision: z.enum(['approved', 'needs_changes']),
    reason: optionalText(2000),
  })
  .superRefine((value, context) => {
    if (value.decision === 'needs_changes' && (value.reason?.length ?? 0) < 3)
      context.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'A reason is required',
      });
  });
