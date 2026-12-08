import { projectHourSources } from '$lib/server/project-hour-sources';
import { projectRecords } from '$lib/server/project-records';
import { setAssignmentPurchaseOrder } from '$lib/server/assignment-po';
import { changeAssignmentBillToClient } from '$lib/server/assignment-bill-to-client';
import {
  hidesWorkerPay,
  peopleReviewView,
  personDefaultsView,
  projectFinanceView,
} from '$lib/server/back-office-visibility';
import {
  newPersonExtraItems,
  projectExtraDefaultsValues,
  projectExtrasChecks,
  projectExtrasValues,
  projectSheetContexts,
  saveAssignmentExtras,
  saveProjectExtraDefaults,
} from '$lib/server/assignment-extras-form';
import {
  parsePayIntervalForm,
  projectAssignmentPayIntervals,
  withNextInvoicePeriods,
} from '$lib/server/intervals';
import { error, fail, isActionFailure, redirect } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import {
  isCurrency,
  lastCompletePeriodForCadence,
  type BillingCadence,
  type Currency,
} from '@ja/billing-engine';
import {
  invoicePeriodSchema,
  isValidIanaTimeZone,
  projectRecordIdSchema,
  clientRecordIdSchema,
} from '@ja/schemas';
import { newId } from '@ja/domain';
import { z } from 'zod';
import { projectPersonConfigSchema } from '$lib/server/project-person-default-input';
import {
  AccessDeniedError,
  ConflictError,
  ProjectBillingSetupRepository,
  PayBillingIntervalRepository,
  PayCurrencyRepository,
  projectPayCurrencies,
  clientBillingInterval,
  ExpenseInvoiceSettingsRepository,
  SupplierExpenseRuleRepository,
  supplierExpensePayersForManager,
  expenseArrangementStart,
  projectExpenseArrangement,
  projectExtrasPlacement,
  ProjectPersonDefaultsRepository,
  ProjectDefaultsDateConflictError,
  ValidationError,
  V3ValidationError,
  V3ConflictError,
  V3AccessDeniedError,
  projectCalendarDate,
  issuerHasCanonicalRevision,
  billedDocumentsSettings,
  setAttachBilledDocuments,
} from '@ja/database';
import { actionFail, actionFailure, actionSuccess } from '$lib/server/actions/action-message';
import { createInvoiceDraftResolvingPeriod } from '$lib/server/invoice-draft';
import { defaultLookbackPeriod } from '$lib/server/iso-date';
import { openPortalRepository } from '$lib/server/portal-repository';
import { RateSaveError, saveClientRate } from '$lib/server/rates-core';
import { removePurgedFiles } from '$lib/server/permanent-deletion';
import { emptyProjectHub, projectHubData } from '$lib/server/project-hub';
import type { ProblemData } from '$lib/problem/contract';
import type { PageServerLoad, Actions } from './$types';

function projectHasInvoices(
  sqlite: { prepare?: (sql: string) => { get: (projectId: string) => unknown } },
  projectId: string,
): boolean {
  try {
    return Boolean(
      sqlite.prepare?.('SELECT 1 FROM invoice WHERE project_id=? LIMIT 1').get(projectId),
    );
  } catch {
    // The hint is advisory; never fail the project page because of it.
    return false;
  }
}

function currentPeriod(): { periodStart: string; periodEnd: string } {
  return defaultLookbackPeriod();
}

function cadencePeriod(rule: Readonly<Record<string, unknown>> | undefined): {
  periodStart: string;
  periodEnd: string;
} {
  const fallback = currentPeriod();
  if (!rule) return fallback;
  const cadence = String(rule.cadence_type ?? rule.cadenceType ?? '') as BillingCadence;
  const today = new Date().toISOString().slice(0, 10);
  try {
    const aligned = lastCompletePeriodForCadence(cadence, today, {
      anchorDate: String(rule.anchor_date ?? rule.anchorDate ?? '') || undefined,
      monthlyCutoffDay:
        rule.monthly_cutoff_day == null && rule.monthlyCutoffDay == null
          ? undefined
          : Number(rule.monthly_cutoff_day ?? rule.monthlyCutoffDay),
    });
    if (aligned) return { periodStart: aligned.start, periodEnd: aligned.end };
  } catch {
    // Cadence options that require an anchor fall back to the operational lookback.
  }
  return fallback;
}

function resolvePeriod(
  url: URL,
  correlationId?: string,
): {
  periodStart: string;
  periodEnd: string;
  periodValues: { periodStart: string; periodEnd: string };
  periodProblem: ProblemData | null;
} {
  const fallback = currentPeriod();
  const startValues = url.searchParams.getAll('periodStart');
  const endValues = url.searchParams.getAll('periodEnd');
  const periodValues = {
    periodStart: startValues[0] ?? fallback.periodStart,
    periodEnd: endValues[0] ?? fallback.periodEnd,
  };
  const periodSchema = invoicePeriodSchema.pick({ periodStart: true, periodEnd: true });
  const parsed = periodSchema.safeParse(periodValues);
  const duplicateFields = [
    ...(startValues.length > 1 ? ['periodStart'] : []),
    ...(endValues.length > 1 ? ['periodEnd'] : []),
  ];
  const invalidFields = parsed.success
    ? []
    : parsed.error.issues.flatMap((issue) =>
        issue.path[0] === 'periodStart' || issue.path[0] === 'periodEnd' ? [issue.path[0]] : [],
      );
  const reversed =
    duplicateFields.length === 0 &&
    parsed.success &&
    parsed.data.periodEnd < parsed.data.periodStart;
  const fields = [
    ...new Set([...duplicateFields, ...invalidFields, ...(reversed ? ['periodEnd'] : [])]),
  ];
  if (fields.length === 0 && parsed.success)
    return { ...parsed.data, periodValues, periodProblem: null };
  const duplicate = duplicateFields.length > 0;
  const messageKey = duplicate
    ? 'problem.projectDetail.periodDateDuplicate'
    : reversed
      ? 'problem.projectDetail.periodRangeReversed'
      : 'problem.projectDetail.periodDateInvalid';
  return {
    ...fallback,
    periodValues,
    periodProblem: {
      code: duplicate
        ? 'PROJECT_DETAIL_PERIOD_DATE_DUPLICATE'
        : reversed
          ? 'PROJECT_DETAIL_PERIOD_RANGE_REVERSED'
          : 'PROJECT_DETAIL_PERIOD_DATE_INVALID',
      messageKey,
      message: duplicate
        ? 'A finance period date was supplied more than once. Keep one start date and one end date, then review the period.'
        : reversed
          ? 'The period end is before the start. Choose an end date on or after the start date.'
          : "Enter a valid start and end date for this project's finance period.",
      params: {},
      fieldErrors: Object.fromEntries(fields.map((field) => [field, [messageKey]])),
      remedies: [{ id: 'correct_field' }],
      correlationId: correlationId || randomUUID(),
    },
  };
}

/**
 * Project "Expenses" tab list: the already authorized rows plus what the Expenses
 * pages show for each item — who it is for, whether a receipt is required, and
 * the reviewer's note on a sent-back expense. No money or finance fields added.
 */
function projectExpenseListRows(
  sqlite: import('node:sqlite').DatabaseSync,
  projectId: string,
  rows: ReadonlyArray<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  if (!rows.length) return [...rows];
  try {
    const facts = new Map(
      (
        sqlite
          .prepare(
            `SELECT e.id,e.receipt_required,u.name AS worker_name FROM expense e
               LEFT JOIN user u ON u.id=e.worker_id WHERE e.project_id=?`,
          )
          .all(projectId) as Array<{ id: string; receipt_required: number | null; worker_name: string | null }>
      ).map((row) => [String(row.id), row]),
    );
    const note = sqlite.prepare(
      "SELECT reason FROM approval_event WHERE entity_type='expense' AND entity_id=? AND to_state='needs_changes' ORDER BY occurred_at DESC,id DESC LIMIT 1",
    );
    return rows.map((row) => {
      const fact = facts.get(String(row.id));
      return {
        ...row,
        ...(fact
          ? {
              worker_name: row.worker_name ?? fact.worker_name ?? null,
              receipt_required: row.receipt_required ?? fact.receipt_required ?? 0,
            }
          : {}),
        ...(String(row.approval_state) === 'needs_changes'
          ? { review_note: (note.get(String(row.id)) as { reason?: string } | undefined)?.reason ?? null }
          : {}),
      };
    });
  } catch {
    // The list is a summary; the project page still opens without the extras.
    return [...rows];
  }
}

/** Optional billing-setup data: a failure here must never take the whole project page down. */
function safeBilledDocumentsSettings(...args: Parameters<typeof billedDocumentsSettings>): ReturnType<typeof billedDocumentsSettings> | null {
  try {
    return billedDocumentsSettings(...args);
  } catch (cause) {
    console.error('[project-detail] billedDocumentsSettings failed', cause);
    return null;
  }
}

export const load: PageServerLoad = ({ locals, params, url }) => {
  if (!locals.user) redirect(303, '/j-aautomation/app/login');
  const context = openPortalRepository(locals);
  try {
    const overview = context.repository.projectOverview(context.principal, params.id, {
      includeFinance: false,
    });
    const validProjectTimezone = isValidIanaTimeZone(String(overview.project.timezone ?? ''));
    const financeVisible =
      context.principal.role === 'owner_admin' ||
      context.principal.role === 'finance_admin' ||
      context.principal.role === 'auditor_read_only';
    // R5 (plan 10, 4.3): a back office without "sees worker pay" gets the "Client pays" side,
    // income and invoices; every pay, internal cost, cost and margin field is dropped below.
    const payHidden = hidesWorkerPay(context.principal);
    const defaultPeriod = currentPeriod();
    // Object access is checked by projectOverview before a malformed finance
    // period can reveal whether this project exists. Skip its default finance
    // projection, then calculate only the requested valid period below.
    const { periodStart, periodEnd, periodValues, periodProblem } = financeVisible
      ? resolvePeriod(url, locals.correlationId)
      : {
          ...defaultPeriod,
          periodValues: defaultPeriod,
          periodProblem: null,
        };
    // Each stream carries the period its next invoice covers (owner request 2026-11-25).
    const billingRules = financeVisible
      ? withNextInvoicePeriods(
          context.sqlite,
          context.repository
            .listBillingRules(context.principal)
            .filter((rule) => String(rule.project_id) === params.id),
        )
      : [];
    const latestLaborRule = [...billingRules]
      .filter((rule) => rule.stream_type === 'labor' && Number(rule.enabled) === 1)
      .sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)))[0];
    const latestExpenseRule = [...billingRules]
      .filter((rule) => rule.stream_type === 'expense' && Number(rule.enabled) === 1)
      .sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)))[0];
    const projectRow = overview.project as { client_id?: string };
    const billingSetup =
      financeVisible && validProjectTimezone
        ? new ProjectBillingSetupRepository(context.sqlite, context.repository)
        : null;
    const draftRule = (latestLaborRule ?? billingRules[0]) as
      | (Record<string, unknown> & {
          next_period_start?: string | null;
          next_period_end?: string | null;
        })
      | undefined;
    const invoiceDraftPeriod =
      draftRule?.next_period_start && draftRule.next_period_end
        ? { periodStart: draftRule.next_period_start, periodEnd: draftRule.next_period_end }
        : cadencePeriod(draftRule);
    // Client default invoice interval: prefills a new billing setup and explains where the
    // project's interval comes from.
    const clientInterval =
      financeVisible && projectRow.client_id
        ? clientBillingInterval(context.sqlite, projectRow.client_id)
        : null;
    // R2 (plan 06, section 10): Hours and Expenses tabs by state, Owner/Finance only.
    // Optional: a failure hides the lists and is logged, never breaks the project page.
    let records: ReturnType<typeof projectRecords> = null;
    try {
      records = projectRecords(context, params.id, {
        kind: url.searchParams.get('tab') === 'expenses' ? 'expenses' : 'hours',
        filter: url.searchParams.get('state'),
        weekDate: url.searchParams.get('reviewWeek'),
        hourCategory: url.searchParams.get('hourCategory'),
        person: url.searchParams.get('person'),
        page: Number(url.searchParams.get('page') ?? '1'),
      });
    } catch (caught) {
      console.error('Project records unavailable', {
        correlationId: locals.correlationId,
        cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
      });
    }
    return {
      user: locals.user,
      records,
      hourSources: url.searchParams.get('tab') === 'hours' && ['owner_admin','finance_admin','auditor_read_only','project_manager'].includes(context.principal.role)
        ? projectHourSources(context.sqlite,params.id,String(overview.project.timezone ?? 'UTC'),url.searchParams) : null,
      payHidden,
      periodStart,
      periodEnd,
      periodValues,
      periodProblem,
      invalidProjectTimezone: !validProjectTimezone,
      // Owner-only hint for the reference editor: issued invoices keep their snapshot text.
      projectHasInvoices:
        locals.user.role === 'owner_admin' ? projectHasInvoices(context.sqlite, params.id) : false,
      invoiceDraftStart: invoiceDraftPeriod.periodStart,
      invoiceDraftEnd: invoiceDraftPeriod.periodEnd,
      workers:
        locals.user.role === 'owner_admin'
          ? context.repository.listAllWorkers(context.principal)
          : [],
      siteContacts:
        projectRow.client_id && context.principal.role !== 'worker'
          ? context.repository.listClientContacts(context.principal, projectRow.client_id)
          : [],
      // R3: offices of the project client for the "Office" select (invoices go to this office).
      clientOffices:
        projectRow.client_id &&
        (context.principal.role === 'owner_admin' || context.principal.role === 'finance_admin')
          ? context.repository.listClientOffices(context.principal, projectRow.client_id, {
              includeArchived: true,
            })
          : [],
      billingRules,
      clientBillingInterval: clientInterval,
      // Owner request 2026-11-26: expenses on the same invoice or on a separate invoice.
      expenseInvoice: financeVisible ? projectExpenseInvoiceView(context.sqlite, params.id) : null,
      // "Attach billed reports automatically" per stream (`null`: no open rule for that stream).
      billedDocumentsSettings: financeVisible ? safeBilledDocumentsSettings(context.sqlite, params.id) : null,
      // Owner request 2026-11-25: optional per-person extras (per diem, allowance, overtime).
      assignmentExtras:
        (context.principal.role === 'owner_admin' || context.principal.role === 'finance_admin') &&
        !payHidden
          ? projectExtrasValues(context, params.id, String(overview.project.currency))
          : null,
      // Owner request 2026-12-04: per diem check per person and day (owner/finance only).
      // R5: the extras check, the "Client pays / Worker gets" sheet and the extras defaults
      // carry worker amounts; none for a back office with pay off.
      assignmentExtrasChecks: payHidden ? null : projectExtrasChecks(context, params.id),
      // R1 "Client pays / Worker gets" sheet: hours of both sides and the worker preview.
      assignmentSheets: payHidden
        ? null
        : projectSheetContexts(context, params.id, String(overview.project.currency)),
      // R1 Project Settings > Defaults for new people (Extras items), and the items a person
      // added now starts with.
      extraDefaults: payHidden
        ? null
        : projectExtraDefaultsValues(context, params.id, String(overview.project.currency)),
      newPersonExtras: payHidden
        ? []
        : newPersonExtraItems(context, params.id, String(overview.project.currency)),
      // D4 (2026-11-26): who pays external technicians' expenses (project rule + people).
      supplierExpenseRules:
        context.principal.role === 'owner_admin' || context.principal.role === 'finance_admin'
          ? projectSupplierExpenseRules(context, params.id)
          : null,
      // Item 46 (owner decision): the PM reads who pays back external technicians'
      // expenses (payer and dates only, never amounts).
      supplierExpensePayers:
        context.principal.role === 'project_manager'
          ? (() => {
              try {
                return supplierExpensePayersForManager(context.sqlite, context.principal, params.id);
              } catch (cause) {
                console.error('Supplier expense payers unavailable', cause);
                return null;
              }
            })()
          : null,
      // Owner request 2026-11-25: how often each person on this project is paid.
      assignmentPayIntervals:
        (context.principal.role === 'owner_admin' || context.principal.role === 'finance_admin') &&
        !payHidden
          ? projectAssignmentPayIntervals(context.sqlite, params.id)
          : null,
      // R1: the currency each person is paid in on this project (owner/finance only).
      assignmentPayCurrencies:
        (context.principal.role === 'owner_admin' || context.principal.role === 'finance_admin') &&
        !payHidden
          ? projectPayCurrencies(context.sqlite, params.id)
          : null,
      personDefaults: financeVisible
        ? personDefaultsView(
            new ProjectPersonDefaultsRepository(context.sqlite, context.repository).latest(
              context.principal,
              params.id,
            ),
            payHidden,
          )
        : null,
      personDefaultsRevision: financeVisible
        ? new ProjectPersonDefaultsRepository(context.sqlite, context.repository).revision(
            context.principal,
            params.id,
          )
        : 0,
      // Owner decision 2026-11-25: next CP invoice number of this project (owner may move it forward).
      invoiceCounter:
        context.principal.role === 'owner_admin' || context.principal.role === 'finance_admin'
          ? context.repository.projectInvoiceCounter(context.principal, params.id)
          : null,
      billingSetup: billingSetup
        ? {
            version: billingSetup.currentVersion(context.principal, params.id),
            rulesFingerprint: billingSetup.rulesFingerprint(context.principal, params.id),
            lineLayout: billingSetup.invoiceLineLayout(context.principal, params.id),
            roundHoursUp: billingSetup.invoiceHoursRoundingForSetup(context.principal, params.id),
            roundingPromptFrom: billingSetup.pendingInvoiceRoundingDate(context.principal, params.id),
            roundPaidHoursUp: billingSetup.roundsPaidHoursUp(context.principal, params.id),
            issuingPrerequisites: latestLaborRule
              ? billingSetup.issuingPrerequisites(
                  context.principal,
                  params.id,
                  String(latestLaborRule.effective_from),
                  String(latestLaborRule.legal_entity_id ?? ''),
                  [
                    String(latestLaborRule.tax_profile_id ?? ''),
                    ...(Number(latestLaborRule.include_expenses) === 1 || !latestExpenseRule
                      ? []
                      : [String(latestExpenseRule.tax_profile_id ?? '')]),
                  ],
                )
              : ['billing_setup_required'],
            requestKey: newId(),
            legalEntities: context.repository.listLegalEntities(context.principal),
            taxProfiles: context.repository.listTaxProfiles(context.principal),
            contacts: projectRow.client_id
              ? context.repository.listClientContacts(context.principal, projectRow.client_id)
              : [],
            templates: billingSetup.listTemplates(
              context.principal,
              String(overview.project.currency) as Currency,
            ),
            people: (() => {
              const people = billingSetup.peopleReview(
                context.principal,
                params.id,
                projectCalendarDate(String(overview.project.timezone)),
              );
              return payHidden ? peopleReviewView(people) : people;
            })(),
            payHidden,
          }
        : null,
      overview: {
        ...overview,
        expenses: projectExpenseListRows(context.sqlite, params.id, overview.expenses),
        financial:
          financeVisible && !periodProblem
            ? payHidden
              ? projectFinanceView(
                  context.v3.projectFinance(context.principal, params.id, periodStart, periodEnd),
                )
              : context.v3.projectFinance(context.principal, params.id, periodStart, periodEnd)
            : null,
      },
      documents: context.repository.listDocuments(context.principal, params.id),
      // Hub header, per-person summaries and invoice list (role-narrowed in the helper).
      hub: (() => {
        try {
          return projectHubData(
            context,
            params.id,
            overview.project as { timezone?: unknown; project_manager_id?: unknown },
            { financeVisible },
          );
        } catch (cause) {
          // The hub is a summary; the project page must still open without it.
          console.error('Project hub summary unavailable', {
            projectId: params.id,
            cause: cause instanceof Error ? cause.name : 'unknown',
          });
          return emptyProjectHub();
        }
      })(),
    };
  } catch (caught) {
    if (caught instanceof AccessDeniedError) error(403, 'detail.project.forbidden');
    if (caught instanceof ValidationError && /not found/i.test(caught.message))
      error(404, 'detail.project.notFound');
    error(500, 'detail.project.unavailable');
  } finally {
    context.sqlite.close();
  }
};

const amount = z
  .string()
  .trim()
  .regex(/^\d{1,10}(?:[.,]\d{1,2})?$/);
const personTermsSchema = z
  .object({
    projectId: projectRecordIdSchema,
    projectMemberId: z.uuid(),
    workerId: z.string().min(1).max(200),
    expectedFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    effectiveFrom: z.iso.date(),
    customerHourlyRate: amount,
    customerRateBasis: z.enum(['hourly', 'daily', 'weekly']).default('hourly'),
    internalCostHourlyRate: amount.optional(),
    pinRates: z.preprocess((value) => value === true || value === 'on', z.boolean()).default(false),
    workerPayType: z.enum([
      'Hourly',
      'Daily',
      'FixedPerBillingPeriod',
      'FixedProjectAmount',
      'PercentageOfEligibleClientLabor',
    ]),
    workerPayAmount: amount,
    percentageBasis: z.enum([
      'CLIENT_LABOR_BEFORE_TAX',
      'CLIENT_LABOR_AFTER_APPROVED_DISCOUNT',
      'ISSUED_ELIGIBLE_LABOR',
      'COLLECTED_ELIGIBLE_LABOR',
    ]),
    expensePayer: z.enum(['worker', 'company_card', 'company_direct', 'client', 'third_party']),
    workerReimbursement: z.enum(['at_cost', 'none']),
    reimbursementSource: z.enum(['inherit', 'override']).optional(),
    clientRecovery: z.enum(['at_cost', 'markup', 'included', 'non_billable', 'client_direct']),
    markupPercent: z.union([z.literal(''), amount]),
  })
  .strict()
  .superRefine((value, issue) => {
    if (value.expensePayer !== 'worker' && value.workerReimbursement !== 'none')
      issue.addIssue({
        code: 'custom',
        path: ['workerReimbursement'],
        message: 'Only worker-paid expenses can reimburse a worker',
      });
    if ((value.expensePayer === 'client') !== (value.clientRecovery === 'client_direct'))
      issue.addIssue({
        code: 'custom',
        path: ['clientRecovery'],
        message: 'Client-paid expenses require client-direct recovery',
      });
    if (
      value.clientRecovery === 'markup' &&
      (!value.markupPercent || Number(value.markupPercent.replace(',', '.')) <= 0)
    )
      issue.addIssue({
        code: 'custom',
        path: ['markupPercent'],
        message: 'A positive markup percentage is required',
      });
    if (
      value.clientRecovery !== 'markup' &&
      value.markupPercent &&
      Number(value.markupPercent.replace(',', '.')) > 0
    )
      issue.addIssue({
        code: 'custom',
        path: ['markupPercent'],
        message: 'Markup is only available with markup recovery',
      });
  });

type DetailAction =
  | 'saveProjectPersonDefaults'
  | 'submitMilestone'
  | 'savePeopleTerms'
  | 'savePersonTerms'
  | 'historicalBillingCoverage'
  | 'decideInvoiceRounding'
  | 'saveBillingSetup'
  | 'addIssuerCurrency'
  | 'createInvoiceDraft'
  | 'updateProject'
  | 'deleteProject'
  | 'setClientRate'
  | 'setAssignmentPo'
  | 'setAssignmentBillToClient';
type DetailValues = Record<string, string>;
type DetailProblemKey = `problem.${string}`;
type DetailRule = readonly [
  source: string,
  code: string,
  key: DetailProblemKey,
  copy: string,
  status: number,
  fields?: readonly string[],
  remedy?: string,
];

function detailValues(form: FormData): DetailValues {
  return Object.fromEntries(
    [...form.entries()].filter(([, value]) => typeof value === 'string') as Array<[string, string]>,
  );
}

function personFieldKey(field: string, message: string): DetailProblemKey {
  if (message.startsWith('problem.projectDetail.')) return message as DetailProblemKey;
  if (message === 'Only worker-paid expenses can reimburse a worker')
    return 'problem.projectDetail.personWorkerReimbursementMismatch';
  if (message === 'Client-paid expenses require client-direct recovery')
    return 'problem.projectDetail.personClientRecoveryMismatch';
  if (message === 'A positive markup percentage is required')
    return 'problem.projectDetail.personMarkupRequired';
  if (message === 'Markup is only available with markup recovery')
    return 'problem.projectDetail.personMarkupNotApplicable';
  if (field === 'effectiveFrom') return 'problem.projectDetail.personTermsDateInvalid';
  if (
    ['customerHourlyRate', 'internalCostHourlyRate', 'workerPayAmount', 'markupPercent'].includes(
      field,
    )
  )
    return 'problem.projectDetail.personTermsRateInvalid';
  return 'problem.projectDetail.personTermsInvalid';
}

function billingFieldKey(field: string): DetailProblemKey {
  const keys: Record<string, DetailProblemKey> = {
    projectId: 'problem.projectDetail.billingReferenceInvalid',
    requestKey: 'problem.projectDetail.billingReferenceInvalid',
    expectedVersion: 'problem.projectDetail.billingVersionInvalid',
    expectedRulesFingerprint: 'problem.projectDetail.billingRulesRevisionInvalid',
    mode: 'problem.projectDetail.billingModeInvalid',
    effectiveFrom: 'problem.projectDetail.billingEffectiveDateInvalid',
    legalEntityId: 'problem.projectDetail.billingIssuerRequired',
    laborTaxProfileId: 'problem.projectDetail.billingTaxSelectionInvalid',
    expenseTaxProfileId: 'problem.projectDetail.billingTaxSelectionInvalid',
    cadenceType: 'problem.projectDetail.billingCadenceInvalid',
    expenseCadenceType: 'problem.projectDetail.billingCadenceInvalid',
    anchorDate: 'problem.projectDetail.billingLaborAnchorRequired',
    expenseAnchorDate: 'problem.projectDetail.billingExpenseAnchorRequired',
    monthlyCutoffDay: 'problem.projectDetail.billingCadenceInvalid',
    expenseMonthlyCutoffDay: 'problem.projectDetail.billingCadenceInvalid',
    invoiceLayout: 'problem.projectDetail.billingLayoutInvalid',
    groupingMode: 'problem.projectDetail.billingGroupingInvalid',
    billingContactId: 'problem.projectDetail.billingContactInvalid',
    recipientEmail: 'problem.projectDetail.billingRecipientInvalid',
    paymentTermsDays: 'problem.projectDetail.billingPaymentTermsInvalid',
    templateName: 'problem.projectDetail.billingTemplateNameInvalid',
  };
  return keys[field] ?? 'problem.projectDetail.billingSetupInvalid';
}

function localizedSchemaFields(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
  kind: 'person' | 'billing',
  batch = false,
): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of issues) {
    const path = issue.path.map(String);
    const field = path.at(-1) ?? (batch ? 'rows' : 'form');
    const key = path.length ? path.join('.') : field;
    const messageKey =
      kind === 'person' ? personFieldKey(field, issue.message) : billingFieldKey(field);
    (fields[key] ??= []).push(messageKey);
  }
  return fields;
}

const detailRules: readonly DetailRule[] = [
  [
    'Type the exact reference to confirm permanent deletion',
    'PERMANENT_DELETE_CONFIRMATION_MISMATCH',
    'problem.project.deleteConfirmationMismatch',
    'Type the exact reference shown in the dialog to confirm the permanent deletion.',
    400,
    ['confirmation'],
    'correct_field',
  ],
  [
    'Project reference is already used by another project',
    'PROJECT_REFERENCE_ALREADY_USED',
    'problem.project.referenceAlreadyUsed',
    'This project reference is already used. Enter a different reference or leave it blank to build one automatically.',
    409,
    ['projectNumber'],
    'correct_field',
  ],
  [
    'Project has recorded commercial agreements and cannot be deleted. Please archive the project instead.',
    'PROJECT_DELETE_HAS_COMMERCIAL_AGREEMENTS',
    'problem.project.deleteHasCommercialAgreements',
    'This project has recorded commercial agreements and cannot be deleted. Archive the project instead.',
    409,
    [],
    'review_project_status',
  ],
  [
    'Milestone changed or not found',
    'PROJECT_MILESTONE_CHANGED',
    'problem.milestone.changed',
    'This milestone changed or was removed. Review the current milestone before submitting it.',
    409,
    [],
    'review_updated_record',
  ],
  [
    'Milestone cannot be submitted',
    'PROJECT_MILESTONE_NOT_SUBMITTABLE',
    'problem.milestone.notSubmittable',
    'Only a draft or rejected milestone can be submitted. Review its current state.',
    409,
    [],
    'review_updated_record',
  ],
  [
    'Person commercial terms changed. Reload before saving.',
    'PROJECT_PERSON_TERMS_CHANGED',
    'problem.projectDetail.personTermsChanged',
    'This person’s commercial terms changed while you were editing. Review the current terms before saving.',
    409,
    [],
    'review_person_terms',
  ],
  [
    'Choose an effective date within this active project assignment',
    'PROJECT_PERSON_TERMS_OUTSIDE_ASSIGNMENT',
    'problem.projectDetail.personTermsOutsideAssignment',
    'The effective date must be within an active project assignment. Review the assignment dates.',
    400,
    ['effectiveFrom'],
    'review_person_terms',
  ],
  [
    'Invoice or finalized worker settlement history overlaps these terms. Choose a later effective date.',
    'PROJECT_PERSON_TERMS_HISTORY_LOCKED',
    'problem.projectDetail.personTermsHistoryLocked',
    'An invoice or finalized worker settlement overlaps these terms. Choose a later effective date; existing pay and customer billing remain separate.',
    409,
    ['effectiveFrom'],
    'review_person_terms',
  ],
  [
    'Assignment needs review before commercial terms can be edited',
    'PROJECT_PERSON_TERMS_ASSIGNMENT_REVIEW',
    'problem.projectDetail.personTermsAssignmentReview',
    'This assignment needs review before its commercial terms can change.',
    409,
    [],
    'review_person_terms',
  ],
  [
    'An assignment rate already starts on this date. Choose a later effective date.',
    'PROJECT_PERSON_TERMS_RATE_DATE_USED',
    'problem.projectDetail.personTermsRateDateUsed',
    'An assignment rate already starts on this date. Choose a later effective date.',
    409,
    ['effectiveFrom'],
    'review_person_terms',
  ],
  [
    'A more specific assignment override controls this person. Review advanced commercial terms.',
    'PROJECT_PERSON_TERMS_OVERRIDE_CONTROLS',
    'problem.projectDetail.personTermsOverrideControls',
    'A more specific assignment override controls this person. Review those terms before changing this form.',
    409,
    [],
    'review_person_terms',
  ],
  [
    'An expense policy already starts on this date. Choose a later effective date.',
    'PROJECT_PERSON_TERMS_POLICY_DATE_USED',
    'problem.projectDetail.personTermsPolicyDateUsed',
    'An expense policy already starts on this date. Choose a later effective date.',
    409,
    ['effectiveFrom'],
    'review_person_terms',
  ],
  [
    'Select between one and fifty people',
    'PROJECT_PEOPLE_TERMS_COUNT_INVALID',
    'problem.projectDetail.peopleTermsCountInvalid',
    'Select between one and fifty people before saving their terms.',
    400,
    ['rows'],
    'correct_field',
  ],
  [
    'A person may appear only once in a batch',
    'PROJECT_PEOPLE_TERMS_DUPLICATE_PERSON',
    'problem.projectDetail.peopleTermsDuplicatePerson',
    'A person appears more than once. Keep one entry for each person.',
    400,
    ['rows'],
    'correct_field',
  ],
  [
    'All people must belong to the same project',
    'PROJECT_PEOPLE_TERMS_PROJECT_MISMATCH',
    'problem.projectDetail.peopleTermsProjectMismatch',
    'Every selected person must belong to this project. Review the selection.',
    400,
    ['rows'],
    'review_person_terms',
  ],
  [
    'Worker compensation percentage cannot exceed 100%',
    'PROJECT_PERSON_PAY_PERCENT_INVALID',
    'problem.projectDetail.personPayPercentInvalid',
    'Worker compensation cannot exceed 100%. Correct the worker pay percentage.',
    400,
    ['workerPayAmount'],
    'correct_field',
  ],
  [
    'Expense markup cannot exceed 100%',
    'PROJECT_PERSON_MARKUP_INVALID',
    'problem.projectDetail.personMarkupInvalid',
    'Expense markup cannot exceed 100%. Correct the customer recovery markup.',
    400,
    ['markupPercent'],
    'correct_field',
  ],
  [
    'Project or request reference is invalid',
    'PROJECT_BILLING_REFERENCE_INVALID',
    'problem.projectDetail.billingReferenceInvalid',
    'The billing setup reference is invalid. Review the current setup before saving.',
    400,
    [],
    'review_billing_setup',
  ],
  [
    'Billing setup version is invalid',
    'PROJECT_BILLING_VERSION_INVALID',
    'problem.projectDetail.billingVersionInvalid',
    'The billing setup version is invalid. Review the current setup before saving.',
    400,
    ['expectedVersion'],
    'review_billing_setup',
  ],
  [
    'Billing rules revision is invalid',
    'PROJECT_BILLING_RULES_REVISION_INVALID',
    'problem.projectDetail.billingRulesRevisionInvalid',
    'The billing rules revision is invalid. Review the current setup before saving.',
    400,
    ['expectedRulesFingerprint'],
    'review_billing_setup',
  ],
  [
    'Choose one or two invoices',
    'PROJECT_BILLING_MODE_INVALID',
    'problem.projectDetail.billingModeInvalid',
    'Choose one combined invoice or separate labor and expense invoices.',
    400,
    ['mode'],
    'correct_field',
  ],
  [
    'Effective date is invalid',
    'PROJECT_BILLING_EFFECTIVE_DATE_INVALID',
    'problem.projectDetail.billingEffectiveDateInvalid',
    'Enter a valid billing setup effective date.',
    400,
    ['effectiveFrom'],
    'correct_field',
  ],
  [
    'Select an invoice issuer',
    'PROJECT_BILLING_ISSUER_REQUIRED',
    'problem.projectDetail.billingIssuerRequired',
    'Select an active invoice issuer before saving billing setup.',
    400,
    ['legalEntityId'],
    'review_billing_setup',
  ],
  [
    'Tax profile selection is invalid',
    'PROJECT_BILLING_TAX_SELECTION_INVALID',
    'problem.projectDetail.billingTaxSelectionInvalid',
    'Choose a valid tax profile for the selected invoice issuer.',
    400,
    ['laborTaxProfileId', 'expenseTaxProfileId'],
    'review_billing_setup',
  ],
  [
    'Unsupported billing cadence',
    'PROJECT_BILLING_CADENCE_INVALID',
    'problem.projectDetail.billingCadenceInvalid',
    'Choose a supported billing cadence.',
    400,
    ['cadenceType', 'expenseCadenceType'],
    'correct_field',
  ],
  [
    'Monthly closing day must be from 1 to 28',
    'PROJECT_BILLING_CADENCE_INVALID',
    'problem.projectDetail.billingCadenceInvalid',
    'Choose a monthly closing day from 1 to 28, or leave it empty.',
    400,
    ['monthlyCutoffDay', 'expenseMonthlyCutoffDay'],
    'correct_field',
  ],
  [
    'Labor cadence needs an anchor date',
    'PROJECT_BILLING_LABOR_ANCHOR_REQUIRED',
    'problem.projectDetail.billingLaborAnchorRequired',
    'Choose an anchor date for the labor billing cadence.',
    400,
    ['anchorDate'],
    'correct_field',
  ],
  [
    'Expense cadence needs an anchor date',
    'PROJECT_BILLING_EXPENSE_ANCHOR_REQUIRED',
    'problem.projectDetail.billingExpenseAnchorRequired',
    'Choose an anchor date for the expense billing cadence.',
    400,
    ['expenseAnchorDate'],
    'correct_field',
  ],
  [
    'Unsupported invoice layout',
    'PROJECT_BILLING_LAYOUT_INVALID',
    'problem.projectDetail.billingLayoutInvalid',
    'Choose a supported invoice layout.',
    400,
    ['invoiceLayout'],
    'correct_field',
  ],
  [
    'Unsupported invoice grouping',
    'PROJECT_BILLING_GROUPING_INVALID',
    'problem.projectDetail.billingGroupingInvalid',
    'Choose a supported invoice grouping.',
    400,
    ['groupingMode'],
    'correct_field',
  ],
  [
    'Billing contact is invalid',
    'PROJECT_BILLING_CONTACT_INVALID',
    'problem.projectDetail.billingContactInvalid',
    'Choose a valid billing contact for this client.',
    400,
    ['billingContactId'],
    'correct_field',
  ],
  [
    'Recipient email is invalid',
    'PROJECT_BILLING_RECIPIENT_INVALID',
    'problem.projectDetail.billingRecipientInvalid',
    'Enter a valid invoice recipient email address.',
    400,
    ['recipientEmail'],
    'correct_field',
  ],
  [
    'Payment terms must be between 0 and 365 days',
    'PROJECT_BILLING_PAYMENT_TERMS_INVALID',
    'problem.projectDetail.billingPaymentTermsInvalid',
    'Payment terms must be between 0 and 365 days.',
    400,
    ['paymentTermsDays'],
    'correct_field',
  ],
  [
    'Template name must be between 2 and 100 characters',
    'PROJECT_BILLING_TEMPLATE_NAME_INVALID',
    'problem.projectDetail.billingTemplateNameInvalid',
    'Use 2 to 100 characters for the billing template name.',
    400,
    ['templateName'],
    'correct_field',
  ],
  [
    'Billing setup request key was already used for different settings',
    'PROJECT_BILLING_SETUP_REQUEST_REUSED',
    'problem.projectDetail.billingSetupRequestReused',
    'This billing setup request was already used for different settings. Review the saved setup before submitting again.',
    409,
    [],
    'review_billing_setup',
  ],
  [
    'Billing setup changed. Reload before saving.',
    'PROJECT_BILLING_SETUP_CHANGED',
    'problem.projectDetail.billingSetupChanged',
    'Billing setup changed while you were editing. Review the current settings before saving.',
    409,
    [],
    'review_billing_setup',
  ],
  [
    'Billing rules changed outside this setup. Reload and review before saving.',
    'PROJECT_BILLING_RULES_CHANGED',
    'problem.projectDetail.billingRulesChanged',
    'The project billing rules changed while this form was open. Review them before saving.',
    409,
    [],
    'review_billing_setup',
  ],
  [
    'Existing billing setup changes must start today or later.',
    'PROJECT_BILLING_SETUP_BACKDATE_BLOCKED',
    'problem.projectDetail.billingSetupBackdateBlocked',
    'Changes to an existing billing setup must start today or later. Choose a later effective date.',
    409,
    ['effectiveFrom'],
    'review_billing_setup',
  ],
  [
    'Existing invoice or billing period history overlaps the backdated setup.',
    'PROJECT_BILLING_SETUP_HISTORY_OVERLAP',
    'problem.projectDetail.billingSetupHistoryOverlap',
    'An invoice or billing period overlaps this backdated setup. Choose a later effective date.',
    409,
    ['effectiveFrom'],
    'review_billing_setup',
  ],
  [
    'Saved template no longer exists for this currency',
    'PROJECT_BILLING_TEMPLATE_UNAVAILABLE',
    'problem.projectDetail.billingTemplateUnavailable',
    'The selected billing template is unavailable for this currency. Choose a current template.',
    400,
    ['selectedTemplateId'],
    'review_billing_setup',
  ],
  [
    'Billing contact does not belong to this client',
    'PROJECT_BILLING_CONTACT_MISMATCH',
    'problem.projectDetail.billingContactMismatch',
    'The selected billing contact does not belong to this client. Choose one of the client’s contacts.',
    400,
    ['billingContactId'],
    'review_billing_setup',
  ],
  [
    'The client and issuing entity must be active and use the project currency',
    'PROJECT_BILLING_ISSUER_INVALID',
    'problem.projectDetail.billingIssuerInvalid',
    'The client and invoice issuer must be active and use the project currency. Review the issuer before saving.',
    409,
    ['legalEntityId'],
    'review_billing_setup',
  ],
  [
    'Choose active tax profiles for the issuing entity and project currency',
    'PROJECT_BILLING_TAX_INVALID',
    'problem.projectDetail.billingTaxInvalid',
    'Choose active tax profiles for the invoice issuer and project currency.',
    400,
    ['laborTaxProfileId', 'expenseTaxProfileId'],
    'review_billing_setup',
  ],
  [
    'Overlapping billing rules need Finance review before saving this setup',
    'PROJECT_BILLING_RULES_OVERLAP',
    'problem.projectDetail.billingRulesOverlap',
    'Billing rules overlap. Finance must review them before this setup can be saved.',
    409,
    [],
    'review_billing_setup',
  ],
  [
    'This billing rule has invoice or period history. Choose a later effective date.',
    'PROJECT_BILLING_RULE_HISTORY_LOCKED',
    'problem.projectDetail.billingRuleHistoryLocked',
    'This billing rule has invoice or period history. Choose a later effective date.',
    409,
    ['effectiveFrom'],
    'review_billing_setup',
  ],
  [
    'Expense rule already has billing history. Choose a later effective date.',
    'PROJECT_EXPENSE_RULE_HISTORY_LOCKED',
    'problem.projectDetail.expenseRuleHistoryLocked',
    'The expense rule already has billing history. Choose a later effective date.',
    409,
    ['effectiveFrom'],
    'review_billing_setup',
  ],
  [
    'Existing invoice or billing period history overlaps this effective date. Choose a later date.',
    'PROJECT_BILLING_EFFECTIVE_DATE_OVERLAP',
    'problem.projectDetail.billingEffectiveDateOverlap',
    'An existing invoice or billing period overlaps this effective date. Choose a later date.',
    409,
    ['effectiveFrom'],
    'review_billing_setup',
  ],
  [
    'Billing period end must follow start',
    'PROJECT_INVOICE_PERIOD_REVERSED',
    'problem.projectDetail.invoicePeriodReversed',
    'The billing period end must follow its start. Correct the period dates.',
    400,
    ['periodStart', 'periodEnd'],
    'correct_field',
  ],
  [
    'Replacement draft changed before refresh',
    'PROJECT_INVOICE_DRAFT_CHANGED',
    'problem.projectDetail.invoiceDraftChanged',
    'The invoice draft changed while it was being refreshed. Review the current draft before trying again.',
    409,
    [],
    'review_billing_setup',
  ],
  [
    'Project changed before update',
    'PROJECT_DETAIL_CHANGED',
    'problem.project.stale',
    'This project changed while you were editing. Review its current status before saving again.',
    409,
    [],
    'review_updated_record',
  ],
  [
    'Project status must be changed through transitionProject',
    'PROJECT_DETAIL_STATUS_PROTECTED',
    'problem.projectDetail.statusProtected',
    'Project status changes require the lifecycle controls. Review the current status.',
    409,
    [],
    'review_project_status',
  ],
  [
    'Project close date must be changed through transitionProject',
    'PROJECT_DETAIL_CLOSE_DATE_PROTECTED',
    'problem.projectDetail.closeDateProtected',
    'The close date changes through the project lifecycle controls. Review the current status.',
    409,
    [],
    'review_project_status',
  ],
  [
    'Invalid commercial model',
    'PROJECT_DETAIL_COMMERCIAL_MODEL_INVALID',
    'problem.projectDetail.commercialModelInvalid',
    'Choose a valid commercial model for this project.',
    400,
    ['billingModel'],
    'correct_field',
  ],
  [
    'Planned end date must follow the start date',
    'PROJECT_DETAIL_DATES_INVALID',
    'problem.projectDetail.datesInvalid',
    'The planned end date must be after the start date. Correct the project dates.',
    400,
    ['startDate', 'plannedEndDate'],
    'correct_field',
  ],
  [
    'Active project manager not found',
    'PROJECT_DETAIL_MANAGER_UNAVAILABLE',
    'problem.project.managerUnavailable',
    'The selected project manager is no longer active. Choose an available manager.',
    409,
    ['projectManagerId'],
    'correct_field',
  ],
  [
    'Project client not found',
    'PROJECT_DETAIL_CLIENT_UNAVAILABLE',
    'problem.projectDetail.clientUnavailable',
    'The project client is no longer available. Review the project before changing its settings.',
    409,
    [],
    'review_updated_record',
  ],
  [
    'Cost center code must end in digits for the project number',
    'PROJECT_DETAIL_COST_CENTER_INVALID',
    'problem.projectDetail.costCenterInvalid',
    'The cost center code must end in digits to form a project number. Correct the code.',
    400,
    ['costCenterCode'],
    'correct_field',
  ],
  [
    'Project number cannot change after an invoice was created',
    'PROJECT_DETAIL_NUMBER_LOCKED',
    'problem.projectDetail.numberLocked',
    'An invoice already uses this project number. Keep the current cost center code or review billing history.',
    409,
    ['costCenterCode'],
    'review_billing_setup',
  ],
  [
    'Cost center code is already used by another project for this client',
    'PROJECT_DETAIL_COST_CENTER_DUPLICATE',
    'problem.projectDetail.costCenterDuplicate',
    'Another project for this client uses that cost center code. Choose a different code.',
    409,
    ['costCenterCode'],
    'correct_field',
  ],
  [
    'Project manager assignment history is inconsistent',
    'PROJECT_DETAIL_MANAGER_HISTORY_INVALID',
    'problem.projectDetail.managerHistoryInvalid',
    'Project manager assignment history needs review before replacing the manager.',
    409,
    ['projectManagerId'],
    'review_updated_record',
  ],
  [
    'Project manager assignment changed before replacement',
    'PROJECT_DETAIL_MANAGER_CHANGED',
    'problem.projectDetail.managerChanged',
    'The project manager assignment changed. Review the updated project before replacing the manager.',
    409,
    ['projectManagerId'],
    'review_updated_record',
  ],
  [
    'Project manager assignment changed before activation',
    'PROJECT_DETAIL_MANAGER_CHANGED',
    'problem.projectDetail.managerChanged',
    'The project manager assignment changed. Review the updated project before replacing the manager.',
    409,
    ['projectManagerId'],
    'review_updated_record',
  ],
  [
    'Project has recorded time entries and cannot be deleted. Please archive the project instead.',
    'PROJECT_DELETE_HAS_TIME',
    'problem.project.deleteHasTime',
    'This project has time entries and cannot be deleted. Archive the project instead.',
    409,
    [],
    'review_project_status',
  ],
  [
    'Project has recorded expenses and cannot be deleted. Please archive the project instead.',
    'PROJECT_DELETE_HAS_EXPENSES',
    'problem.project.deleteHasExpenses',
    'This project has expenses and cannot be deleted. Archive the project instead.',
    409,
    [],
    'review_project_status',
  ],
  [
    'Project has generated invoices and cannot be deleted. Please archive the project instead.',
    'PROJECT_DELETE_HAS_INVOICES',
    'problem.project.deleteHasInvoices',
    'This project has invoices and cannot be deleted. Archive the project instead.',
    409,
    [],
    'review_project_status',
  ],
  [
    'Project has recorded daily field reports and cannot be deleted. Please archive the project instead.',
    'PROJECT_DELETE_HAS_DAILY_REPORTS',
    'problem.project.deleteHasDailyReports',
    'This project has daily field reports and cannot be deleted. Archive the project instead.',
    409,
    [],
    'review_project_status',
  ],
  [
    'Project has recorded technical reports and cannot be deleted. Please archive the project instead.',
    'PROJECT_DELETE_HAS_TECHNICAL_REPORTS',
    'problem.project.deleteHasTechnicalReports',
    'This project has technical reports and cannot be deleted. Archive the project instead.',
    409,
    [],
    'review_project_status',
  ],
];

function detailFailure(
  cause: unknown,
  action: DetailAction,
  values: DetailValues,
  projectId: string,
) {
  const extras = { action, actionName: action, values };
  const make = (
    status: number,
    code: string,
    key: DetailProblemKey,
    copy: string,
    fields: readonly string[] = [],
    remedy = 'review_updated_record',
  ) => {
    const fieldErrors = Object.fromEntries(fields.filter(Boolean).map((field) => [field, [key]]));
    return actionFail(status, key, {}, copy, {
      ...extras,
      code,
      fields: fieldErrors,
      fieldErrors,
      remedies: [{ id: remedy, projectId, recordId: values.id || undefined }],
    });
  };
  if (cause instanceof AccessDeniedError || cause instanceof V3AccessDeniedError) {
    if (cause.message === 'Read-only role')
      return make(
        403,
        'PROJECT_DETAIL_READ_ONLY_ROLE',
        'problem.projectDetail.readOnlyRole',
        'Your role is read-only. Contact an owner if this project needs to change.',
        [],
        'contact_owner',
      );
    if (cause.message === 'Active account required')
      return make(
        403,
        'PROJECT_DETAIL_ACCOUNT_INACTIVE',
        'problem.projectDetail.accountUnavailable',
        'Your account is no longer active. Contact an owner before changing this project.',
        [],
        'contact_owner',
      );
    if (cause.message === 'Live authenticated session required')
      return make(
        401,
        'PROJECT_DETAIL_SESSION_EXPIRED',
        'problem.projectDetail.sessionExpired',
        'Your session expired. Sign in again before continuing.',
        [],
        'sign_in_again',
      );
    if (cause.message === 'Project milestone administration required')
      return make(
        403,
        'PROJECT_MILESTONE_ROLE_REQUIRED',
        'problem.milestone.roleRequired',
        'You cannot submit this milestone. Contact the project owner or an authorized manager.',
        [],
        'contact_owner',
      );
    if (cause.message === 'Only the owner can delete records permanently')
      return make(
        403,
        'PERMANENT_DELETE_OWNER_ONLY',
        'problem.project.ownerDeleteOnly',
        'Only the owner can delete projects and clients permanently.',
        [],
        'contact_owner',
      );
    if (cause.message === 'Project administration required')
      return make(
        403,
        'PROJECT_DETAIL_OWNER_REQUIRED',
        'problem.projectDetail.ownerRequired',
        'Only an authorized project owner can change or delete this project.',
        [],
        'contact_owner',
      );
    if (cause.message === 'Finance role required')
      return make(
        403,
        'PROJECT_DETAIL_FINANCE_REQUIRED',
        'problem.finance.roleRequired',
        'Finance access is required for this change.',
        [],
        'contact_owner',
      );
    if (cause.message === 'Authenticated role changed; sign in again')
      return make(
        403,
        'PROJECT_DETAIL_ROLE_CHANGED',
        'problem.projectDetail.roleChanged',
        'Your access changed while this form was open. Sign in again before continuing.',
        [],
        'sign_in_again',
      );
  }
  if (
    !(cause instanceof ConflictError) &&
    !(cause instanceof ValidationError) &&
    !(cause instanceof V3ConflictError) &&
    !(cause instanceof V3ValidationError)
  )
    return actionFailure(cause, extras);
  const matched = detailRules.find(([message]) => message === cause.message);
  if (matched) return make(matched[4], matched[1], matched[2], matched[3], matched[5], matched[6]);
  if (cause.message === 'Project not found')
    return make(
      404,
      'PROJECT_DETAIL_NOT_FOUND',
      'problem.projectDetail.notFound',
      'This project is no longer available. Review the project list.',
      [],
      'review_projects',
    );
  if (cause.message === 'Person terms reference is invalid')
    return make(
      400,
      'PROJECT_PERSON_TERMS_REFERENCE_INVALID',
      'problem.projectDetail.personTermsReferenceInvalid',
      'This person’s commercial terms reference is invalid. Review the person and assignment before saving.',
      [],
      'review_person_terms',
    );
  if (cause.message === 'Person terms effective date is invalid')
    return make(
      400,
      'PROJECT_PERSON_TERMS_DATE_INVALID',
      'problem.projectDetail.personTermsDateInvalid',
      'Enter a valid effective date for this person’s terms.',
      ['effectiveFrom'],
      'correct_field',
    );
  if (cause.message === 'Money exceeds safe SQLite integer range')
    return make(
      400,
      'PROJECT_DETAIL_MONEY_TOO_LARGE',
      'problem.projectDetail.moneyTooLarge',
      'An amount is too large to save. Enter a smaller exact amount.',
      [],
      'correct_field',
    );
  const rateField =
    /^(Customer hourly rate|Internal hourly cost|Worker compensation|Expense markup) must be a non-negative amount with at most two decimals$/u.exec(
      cause.message,
    )?.[1];
  if (rateField) {
    const field =
      rateField === 'Customer hourly rate'
        ? 'customerHourlyRate'
        : rateField === 'Worker compensation'
          ? 'workerPayAmount'
          : rateField === 'Internal hourly cost'
            ? 'internalCostHourlyRate'
            : 'markupPercent';
    return make(
      400,
      'PROJECT_PERSON_TERMS_RATE_INVALID',
      'problem.projectDetail.personTermsRateInvalid',
      'Enter a non-negative amount with at most two decimals for the highlighted commercial term.',
      [field],
      'correct_field',
    );
  }
  const invalidField =
    /^(Project name|PO \/ reference|Timezone|Cost center code|Project alias|Site name|Country|Description|Contract number|Budget type|Notes|Start date|Planned end date|Expected hours per day|Expected minutes per day|Client daily minimum hours|Client daily minimum|Labor budget minutes|Planned minutes|Legacy project budget|Revenue budget|PO cap|Fixed price|Travel budget|Expense budget|Other cost budget) (?:is invalid|is required|must be an ISO date|cannot be negative)$/u.exec(
      cause.message,
    )?.[1];
  if (invalidField) {
    const fieldNames: Record<string, string> = {
      'Project name': 'name',
      'PO / reference': 'poNumber',
      Timezone: 'timezone',
      'Cost center code': 'costCenterCode',
      'Project alias': 'projectAlias',
      'Site name': 'siteName',
      'On-site manager': 'onsiteManager',
      'Site location': 'siteLocation',
      'On-site contact': 'onsiteContactId',
      Country: 'country',
      Description: 'description',
      'Contract number': 'contractNumber',
      'Budget type': 'budgetType',
      Notes: 'notes',
      'Start date': 'startDate',
      'Planned end date': 'plannedEndDate',
      'Expected hours per day': 'expectedHoursPerDay',
      'Expected minutes per day': 'expectedMinutesPerDay',
      'Client daily minimum hours': 'clientDailyMinimumHours',
      'Client daily minimum': 'clientDailyMinimumHours',
      'Labor budget minutes': 'laborBudgetMinutes',
      'Planned minutes': 'plannedMinutes',
      'Legacy project budget': 'budgetMinor',
      'Revenue budget': 'revenueBudgetMinor',
      'PO cap': 'poCapMinor',
      'Fixed price': 'fixedPriceMinor',
      'Travel budget': 'travelBudgetMinor',
      'Expense budget': 'expenseBudgetMinor',
      'Other cost budget': 'otherCostBudgetMinor',
    };
    return make(
      400,
      'PROJECT_DETAIL_FIELD_INVALID',
      'problem.projectDetail.fieldInvalid',
      'A project field is missing or invalid. Correct the highlighted field before saving.',
      [fieldNames[invalidField] ?? ''],
      'correct_field',
    );
  }
  return actionFailure(cause, extras);
}
/** D4: the external technicians' expense rule of the project; a failing read hides the panel. */
function projectSupplierExpenseRules(
  context: ReturnType<typeof openPortalRepository>,
  projectId: string,
) {
  try {
    return new SupplierExpenseRuleRepository(context.sqlite).view(context.principal, projectId);
  } catch (cause) {
    console.error('Supplier expense rules unavailable', cause);
    return null;
  }
}

/** The project's expense invoice setting in plain terms, with the day each choice would start. */
function projectExpenseInvoiceView(sqlite: ReturnType<typeof openPortalRepository>['sqlite'], projectId: string) {
  try {
    const arrangement = projectExpenseArrangement(sqlite, projectId);
    return {
      mode: arrangement.mode,
      source: arrangement.source,
      streams: arrangement.streams,
      clientMode: arrangement.clientMode,
      sameFrom: expenseArrangementStart(sqlite, projectId, 'same'),
      separateFrom: expenseArrangementStart(sqlite, projectId, 'separate'),
      // Per diem and allowances while expenses are on a separate invoice (owner answer 14).
      extrasPlacement: projectExtrasPlacement(sqlite, projectId),
    };
  } catch {
    // Not readable here (e.g. a schema without billing streams): the line is simply not shown.
    return null;
  }
}

export const actions: Actions = {
  submitProjectRecord: async ({ request, locals, params }) => {
    const failure = (status: 400 | 401 | 403 | 409 | 500) => fail(status, { projectRecordSent: false });
    if (!locals.user || !locals.session) return failure(401);
    if (locals.user.role !== 'owner_admin') return failure(403);
    const data = await request.formData();
    const record = z.object({
      kind: z.enum(['hours', 'expenses']),
      id: z.string().min(1).max(200),
      version: z.coerce.number().int().positive(),
      linkedDraft: z.object({ id: z.string().min(1).max(200), version: z.coerce.number().int().positive() }).optional(),
    }).safeParse({
      kind: data.get('kind'), id: data.get('id'), version: data.get('version'),
      linkedDraft: data.has('linkedId') || data.has('linkedVersion')
        ? { id: data.get('linkedId'), version: data.get('linkedVersion') } : undefined,
    });
    if (!record.success) return failure(400);
    const context = openPortalRepository(locals);
    try {
      context.repository.submitProjectRecord(context.principal, { projectId: params.id, ...record.data });
      return { projectRecordSent: true };
    } catch (cause) {
      if (cause instanceof AccessDeniedError) return failure(403);
      if (cause instanceof ConflictError) return failure(409);
      if (cause instanceof ValidationError) return failure(400);
      console.error('Project record submission failed', { correlationId: locals.correlationId });
      return failure(500);
    } finally {
      context.sqlite.close();
    }
  },
  /** D4: who pays the external technicians' expenses on this project (Owner/Finance, audited). */
  setSupplierExpenseRule: async ({ request, locals, params }) => {
    const data = await request.formData();
    const extras = { action: 'setSupplierExpenseRule', actionName: 'setSupplierExpenseRule' };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extras,
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
      });
    const carrier = String(data.get('carrier') ?? '');
    const effectiveFrom = String(data.get('effectiveFrom') ?? '').trim();
    if (!['', 'ja', 'supplier'].includes(carrier) || (effectiveFrom && !/^\d{4}-\d{2}-\d{2}$/u.test(effectiveFrom)))
      return actionFail(400, 'action.error.validation', {}, 'Choose who pays and the start date', {
        ...extras,
        code: 'SUPPLIER_EXPENSE_RULE_INVALID',
      });
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const change = new SupplierExpenseRuleRepository(context.sqlite).setProjectRule(
        context.principal,
        {
          projectId: params.id,
          carrier: carrier as '' | 'ja' | 'supplier',
          effectiveFrom: effectiveFrom || null,
        },
      );
      return {
        ...actionSuccess('action.projects.projectUpdated', {}, 'Expense rule saved'),
        ...extras,
        supplierExpenseFrom: change.effectiveFrom,
      };
    } catch (cause) {
      const status =
        cause instanceof AccessDeniedError || cause instanceof V3AccessDeniedError
          ? 403
          : cause instanceof ConflictError
            ? 409
            : cause instanceof ValidationError
              ? 400
              : 500;
      if (status === 500) {
        console.error('Supplier expense rule failed', cause);
        return actionFail(500, 'action.error.unavailable', {}, undefined, {
          ...extras,
          code: 'SUPPLIER_EXPENSE_RULE_FAILED',
        });
      }
      const reason = cause instanceof Error ? cause.message : undefined;
      return actionFail(
        status,
        status === 409 ? 'action.error.conflict' : status === 403 ? 'action.error.forbidden' : 'action.error.validation',
        {},
        reason,
        {
          ...extras,
          code: 'SUPPLIER_EXPENSE_RULE_FAILED',
          ...(reason ? { supplierExpenseMessage: reason } : {}),
        },
      );
    } finally {
      context?.sqlite.close();
    }
  },
  /** Per diem and allowances on the expenses invoice (default) or the hours invoice (audited). */
  setExtrasPlacement: async ({ request, locals, params }) => {
    const data = await request.formData();
    const extras = { action: 'setExtrasPlacement', actionName: 'setExtrasPlacement' };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extras,
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
      });
    const placement = String(data.get('extrasPlacement') ?? '');
    if (placement !== 'hours' && placement !== 'expenses')
      return actionFail(400, 'action.error.validation', {}, 'Choose where per diem and allowances go', {
        ...extras,
        code: 'EXTRAS_PLACEMENT_INVALID',
      });
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      new ExpenseInvoiceSettingsRepository(context.sqlite, context.repository).setProjectExtrasPlacement(
        context.principal,
        { projectId: params.id, placement },
      );
      return { ...actionSuccess('action.projects.projectUpdated', {}, 'Saved'), ...extras };
    } catch (cause) {
      const status =
        cause instanceof AccessDeniedError || cause instanceof V3AccessDeniedError
          ? 403
          : cause instanceof ConflictError
            ? 409
            : cause instanceof ValidationError
              ? 400
              : 500;
      if (status === 500) {
        console.error('Extras placement failed', cause);
        return actionFail(500, 'action.error.unavailable', {}, undefined, {
          ...extras,
          code: 'EXTRAS_PLACEMENT_FAILED',
        });
      }
      const reason = cause instanceof Error ? cause.message : undefined;
      return actionFail(
        status,
        status === 409 ? 'action.error.conflict' : status === 403 ? 'action.error.forbidden' : 'action.error.validation',
        {},
        reason,
        { ...extras, code: 'EXTRAS_PLACEMENT_FAILED', ...(reason ? { expenseInvoiceMessage: reason } : {}) },
      );
    } finally {
      context?.sqlite.close();
    }
  },
  /**
   * Billing setup "Attach billed reports automatically" for the hours (`labor`) or expenses
   * stream: fields `streamType` and `attachBilledDocuments` ('true' | 'false'). Audited.
   */
  setAttachBilledDocuments: async ({ request, locals, params }) => {
    const data = await request.formData();
    const extras = { action: 'setAttachBilledDocuments', actionName: 'setAttachBilledDocuments' };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extras,
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
      });
    const streamType = String(data.get('streamType') ?? '');
    const value = String(data.get('attachBilledDocuments') ?? '');
    if ((streamType !== 'labor' && streamType !== 'expense') || (value !== 'true' && value !== 'false'))
      return actionFail(400, 'action.error.invalid', {}, 'Choose on or off', {
        ...extras,
        code: 'ATTACH_BILLED_DOCUMENTS_INVALID',
      });
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const saved = setAttachBilledDocuments(context.sqlite, context.principal, {
        projectId: params.id,
        streamType,
        attach: value === 'true',
      });
      return {
        ...actionSuccess('action.projects.projectUpdated', {}, 'Saved'),
        ...extras,
        attachBilledDocuments: saved.attachBilledDocuments,
        streamType,
      };
    } catch (cause) {
      const status =
        cause instanceof AccessDeniedError || cause instanceof V3AccessDeniedError
          ? 403
          : cause instanceof ConflictError
            ? 409
            : cause instanceof ValidationError
              ? 400
              : 500;
      if (status === 500) {
        console.error('Attach billed documents setting failed', cause);
        return actionFail(500, 'action.error.unavailable', {}, undefined, {
          ...extras,
          code: 'ATTACH_BILLED_DOCUMENTS_FAILED',
        });
      }
      const reason = cause instanceof Error ? cause.message : undefined;
      return actionFail(
        status,
        status === 409 ? 'action.error.conflict' : status === 403 ? 'action.error.forbidden' : 'action.error.validation',
        {},
        reason,
        { ...extras, code: 'ATTACH_BILLED_DOCUMENTS_FAILED', ...(reason ? { expenseInvoiceMessage: reason } : {}) },
      );
    } finally {
      context?.sqlite.close();
    }
  },
  /** Expenses on the same invoice or on a separate one: rearranges the project's streams (audited). */
  setExpenseInvoice: async ({ request, locals, params }) => {
    const data = await request.formData();
    const extras = { action: 'setExpenseInvoice', actionName: 'setExpenseInvoice' };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extras,
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
      });
    const mode = String(data.get('expenseInvoice') ?? '');
    if (mode !== 'same' && mode !== 'separate')
      return actionFail(400, 'action.error.validation', {}, 'Choose where expenses are invoiced', {
        ...extras,
        code: 'EXPENSE_INVOICE_INVALID',
      });
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const change = new ExpenseInvoiceSettingsRepository(context.sqlite, context.repository).setProjectMode(
        context.principal,
        { projectId: params.id, mode },
      );
      return {
        ...actionSuccess('action.projects.projectUpdated', {}, 'Expense invoicing saved'),
        ...extras,
        expenseInvoiceFrom: change.effectiveFrom,
      };
    } catch (cause) {
      const status =
        cause instanceof AccessDeniedError || cause instanceof V3AccessDeniedError
          ? 403
          : cause instanceof ConflictError
            ? 409
            : cause instanceof ValidationError
              ? 400
              : 500;
      if (status === 500) {
        console.error('Expense invoice setting failed', cause);
        return actionFail(500, 'action.error.unavailable', {}, undefined, {
          ...extras,
          code: 'EXPENSE_INVOICE_FAILED',
        });
      }
      const reason = cause instanceof Error ? cause.message : undefined;
      return actionFail(
        status,
        status === 409 ? 'action.error.conflict' : status === 403 ? 'action.error.forbidden' : 'action.error.validation',
        {},
        reason,
        { ...extras, code: 'EXPENSE_INVOICE_FAILED', ...(reason ? { expenseInvoiceMessage: reason } : {}) },
      );
    } finally {
      context?.sqlite.close();
    }
  },
  saveProjectPersonDefaults: async ({ request, locals, params }) => {
    const values = detailValues(await request.formData());
    const schema = projectPersonConfigSchema.safeExtend({
      projectId: projectRecordIdSchema,
      effectiveFrom: z.iso.date(),
      expectedRevision: z.coerce.number().int().nonnegative(),
    });
    const parsed = schema.safeParse(values);
    if (!parsed.success)
      return actionFail(
        400,
        'problem.projectDetail.personTermsInvalid',
        {},
        'Review the project defaults and correct the highlighted fields.',
        {
          action: 'saveProjectPersonDefaults',
          actionName: 'saveProjectPersonDefaults',
          values,
          fields: localizedSchemaFields(parsed.error.issues, 'person'),
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      if (!locals.user || !['owner_admin', 'finance_admin'].includes(locals.user.role ?? ''))
        throw new AccessDeniedError('Finance role required');
      if (parsed.data.projectId !== params.id) throw new AccessDeniedError('Finance role required');
      context = openPortalRepository(locals);
      const { projectId, effectiveFrom, expectedRevision, ...config } = parsed.data;
      new ProjectPersonDefaultsRepository(context.sqlite, context.repository).save(
        context.principal,
        { projectId, effectiveFrom, expectedRevision, config },
      );
      return {
        ...actionSuccess(
          'action.projects.personDefaultsSaved',
          {},
          'Project defaults saved. Existing person agreements are unchanged.',
        ),
        action: 'saveProjectPersonDefaults',
      };
    } catch (caught) {
      if (caught instanceof ProjectDefaultsDateConflictError)
        return actionFail(409, 'action.error.failed', {}, caught.message, {
          code: caught.code,
          action: 'saveProjectPersonDefaults',
          actionName: 'saveProjectPersonDefaults',
          values,
          fields: { effectiveFrom: [caught.message] },
        });
      const response = detailFailure(caught, 'saveProjectPersonDefaults', values, params.id ?? '');
      if (caught instanceof ConflictError || caught instanceof ValidationError)
        return actionFail(
          caught instanceof ConflictError ? 409 : 400,
          'action.error.failed',
          {},
          caught.message,
          { action: 'saveProjectPersonDefaults', actionName: 'saveProjectPersonDefaults', values },
        );
      return response;
    } finally {
      context?.sqlite.close();
    }
  },
  submitMilestone: async ({ request, locals, params }) => {
    const raw = detailValues(await request.formData());
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        action: 'submitMilestone',
        actionName: 'submitMilestone',
        values: raw,
        remedies: [{ id: 'sign_in_again' }],
      });
    const parsed = z
      .object({ id: z.string().uuid(), version: z.coerce.number().int().positive() })
      .safeParse(raw);
    if (!parsed.success)
      return actionFail(
        400,
        'problem.milestone.invalid',
        {},
        'This milestone reference is invalid. Review the current milestone.',
        {
          code: 'PROJECT_MILESTONE_INVALID',
          action: 'submitMilestone',
          actionName: 'submitMilestone',
          values: raw,
          fieldErrors: parsed.error.flatten().fieldErrors,
          remedies: [{ id: 'review_updated_record', projectId: params.id }],
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const milestone = context.sqlite
        .prepare('SELECT project_id FROM project_milestone WHERE id=?')
        .get(parsed.data.id) as { project_id: string } | undefined;
      if (!milestone || milestone.project_id !== params.id)
        return actionFail(
          404,
          'problem.milestone.notFound',
          {},
          'This milestone is no longer available on this project. Review the milestone list.',
          {
            code: 'PROJECT_MILESTONE_NOT_FOUND',
            action: 'submitMilestone',
            actionName: 'submitMilestone',
            values: raw,
            remedies: [{ id: 'review_updated_record', projectId: params.id }],
          },
        );
      context.repository.submitProjectMilestone(
        context.principal,
        parsed.data.id,
        parsed.data.version,
      );
      return actionSuccess(
        'action.projects.milestoneSubmitted',
        {},
        'Milestone submitted for review',
      );
    } catch (caught) {
      return detailFailure(caught, 'submitMilestone', raw, params.id ?? '');
    } finally {
      context?.sqlite.close();
    }
  },
  savePeopleTerms: async ({ request, locals, params }) => {
    const raw = detailValues(await request.formData());
    const values = { rows: String(raw.rows ?? '') };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        action: 'savePeopleTerms',
        actionName: 'savePeopleTerms',
        values,
        remedies: [{ id: 'sign_in_again' }],
      });
    if (locals.user.role !== 'owner_admin' && locals.user.role !== 'finance_admin')
      return detailFailure(
        new AccessDeniedError('Finance role required'),
        'savePeopleTerms',
        values,
        params.id ?? '',
      );
    let candidate: unknown;
    try {
      candidate = JSON.parse(String(raw.rows ?? ''));
    } catch {
      return actionFail(
        400,
        'problem.projectDetail.peopleTermsInvalid',
        {},
        'The selected people terms are invalid. Review the selection and try again.',
        {
          code: 'PROJECT_PEOPLE_TERMS_INVALID',
          action: 'savePeopleTerms',
          actionName: 'savePeopleTerms',
          values,
          fieldErrors: { rows: ['problem.projectDetail.peopleTermsInvalid'] },
          remedies: [{ id: 'review_person_terms', projectId: params.id }],
        },
      );
    }
    const parsed = z.array(personTermsSchema).min(1).max(50).safeParse(candidate);
    if (!parsed.success)
      return actionFail(
        400,
        'problem.projectDetail.peopleTermsInvalid',
        {},
        'The selected people terms are invalid. Review the highlighted fields.',
        {
          code: 'PROJECT_PEOPLE_TERMS_INVALID',
          action: 'savePeopleTerms',
          actionName: 'savePeopleTerms',
          values,
          fields: localizedSchemaFields(parsed.error.issues, 'person', true),
          remedies: [{ id: 'review_person_terms', projectId: params.id }],
        },
      );
    if (parsed.data.some((row) => row.projectId !== params.id))
      return actionFail(
        403,
        'problem.projectDetail.personProjectMismatch',
        {},
        'A selected person does not belong to this project. Review the selection.',
        {
          code: 'PROJECT_PEOPLE_TERMS_PROJECT_MISMATCH',
          action: 'savePeopleTerms',
          actionName: 'savePeopleTerms',
          values,
          remedies: [{ id: 'review_person_terms', projectId: params.id }],
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const result = new ProjectBillingSetupRepository(
        context.sqlite,
        context.repository,
      ).savePeopleTerms(context.principal, parsed.data);
      return {
        ...actionSuccess(
          'action.finance.assignmentCommercialReferencesSaved',
          result,
          'Selected people terms saved',
        ),
        action: 'savePeopleTerms',
      };
    } catch (caught) {
      return detailFailure(caught, 'savePeopleTerms', values, params.id ?? '');
    } finally {
      context?.sqlite.close();
    }
  },
  savePersonTerms: async ({ request, locals, params }) => {
    const raw = detailValues(await request.formData());
    const values = raw;
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        action: 'savePersonTerms',
        actionName: 'savePersonTerms',
        values,
        remedies: [{ id: 'sign_in_again' }],
      });
    if (locals.user.role !== 'owner_admin' && locals.user.role !== 'finance_admin')
      return detailFailure(
        new AccessDeniedError('Finance role required'),
        'savePersonTerms',
        values,
        params.id ?? '',
      );
    const parsed = personTermsSchema.safeParse(raw);
    if (!parsed.success)
      return actionFail(
        400,
        'problem.projectDetail.personTermsInvalid',
        {},
        'The person’s commercial terms contain invalid fields. Correct the highlighted fields.',
        {
          code: 'PROJECT_PERSON_TERMS_INVALID',
          action: 'savePersonTerms',
          actionName: 'savePersonTerms',
          values,
          fields: localizedSchemaFields(parsed.error.issues, 'person'),
          remedies: [{ id: 'correct_field', projectId: params.id }],
        },
      );
    if (parsed.data.projectId !== params.id)
      return actionFail(
        403,
        'problem.projectDetail.personProjectMismatch',
        {},
        'The selected person belongs to another project. Review the assignment.',
        {
          code: 'PROJECT_PERSON_TERMS_PROJECT_MISMATCH',
          action: 'savePersonTerms',
          actionName: 'savePersonTerms',
          values,
          remedies: [{ id: 'review_person_terms', projectId: params.id }],
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const result = new ProjectBillingSetupRepository(
        context.sqlite,
        context.repository,
      ).savePersonTerms(context.principal, parsed.data);
      return {
        ...actionSuccess(
          'action.finance.assignmentCommercialReferencesSaved',
          result,
          'Person commercial terms saved',
        ),
        action: 'savePersonTerms',
        workerId: parsed.data.workerId,
      };
    } catch (caught) {
      return detailFailure(caught, 'savePersonTerms', values, params.id ?? '');
    } finally {
      context?.sqlite.close();
    }
  },
  historicalBillingCoverage: async ({ request, locals, params }) => {
    const values = detailValues(await request.formData());
    if (!locals.user || locals.user.role !== 'owner_admin')
      return detailFailure(
        new AccessDeniedError('Owner role required'),
        'historicalBillingCoverage',
        {},
        params.id,
      );
    const context = openPortalRepository(locals);
    try {
      const setup = new ProjectBillingSetupRepository(context.sqlite, context.repository);
      if (values.stage === 'preview')
        return {
          historicalCoveragePreview: setup.previewHistoricalCoverage(
            context.principal,
            params.id,
            values.startDate ?? '',
          ),
        };
      if (values.stage !== 'apply')
        throw new ValidationError('Preview the date range before confirming.');
      setup.applyHistoricalCoverage(
        context.principal,
        params.id,
        values.startDate ?? '',
        Number(values.version),
        values.token ?? '',
      );
      return actionSuccess('action.projects.projectUpdated');
    } catch (error) {
      if (error instanceof ValidationError || error instanceof ConflictError)
        return fail(error instanceof ConflictError ? 409 : 400, {
          historicalCoverageError: error.message,
        });
      return detailFailure(error, 'historicalBillingCoverage', values, params.id);
    } finally {
      context.sqlite.close();
    }
  },
  decideInvoiceRounding: async ({ request, locals, params }) => {
    const values = detailValues(await request.formData());
    if (!locals.user || locals.user.role !== 'owner_admin')
      return detailFailure(new AccessDeniedError('Owner role required'), 'decideInvoiceRounding', {}, params.id);
    if (values.choice !== 'yes' && values.choice !== 'no')
      return actionFail(400, 'action.error.invalid', {}, 'Choose whether to round invoice hours.');
    const context = openPortalRepository(locals);
    try {
      new ProjectBillingSetupRepository(context.sqlite, context.repository).decideInvoiceRounding(
        context.principal, params.id, values.startDate ?? '', values.choice === 'yes',
      );
      return actionSuccess('action.projects.projectUpdated');
    } catch (error) {
      return detailFailure(error, 'decideInvoiceRounding', values, params.id);
    } finally {
      context.sqlite.close();
    }
  },
  saveBillingSetup: async ({ request, locals, params }) => {
    const raw = detailValues(await request.formData());
    const values = raw;
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        action: 'saveBillingSetup',
        actionName: 'saveBillingSetup',
        values,
        remedies: [{ id: 'sign_in_again' }],
      });
    if (locals.user.role !== 'owner_admin' && locals.user.role !== 'finance_admin')
      return detailFailure(
        new AccessDeniedError('Finance role required'),
        'saveBillingSetup',
        values,
        params.id ?? '',
      );
    const schema = z
      .object({
        projectId: projectRecordIdSchema,
        expectedVersion: z.coerce.number().int().nonnegative(),
        expectedRulesFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
        requestKey: z.uuid(),
        selectedTemplateId: z.union([z.literal(''), z.uuid()]).optional(),
        mode: z.enum(['combined', 'separate']),
        effectiveFrom: z.iso.date(),
        // Empty when no company invoices in the project currency yet: the invoice part is then
        // skipped and only the rates are saved (plan 04-invoicing.md section 2).
        legalEntityId: z.union([
          z.literal(''),
          z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/),
        ]),
        // Part A: unsaved per-person rates, pay and expense rules (JSON rows), saved first.
        peopleRows: z.string().max(200_000).optional(),
        laborTaxProfileId: z.union([
          z.literal(''),
          z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/),
        ]),
        expenseTaxProfileId: z.union([
          z.literal(''),
          z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/),
        ]),
        cadenceType: z.enum([
          'weekly',
          'every_14_days',
          'semi_monthly',
          'monthly',
          'milestone',
          'manual',
        ]),
        expenseCadenceType: z.enum([
          'weekly',
          'every_14_days',
          'semi_monthly',
          'monthly',
          'milestone',
          'manual',
        ]),
        anchorDate: z.union([z.literal(''), z.iso.date()]).optional(),
        expenseAnchorDate: z.union([z.literal(''), z.iso.date()]).optional(),
        // Monthly invoices: optional closing day (owner request 2026-11-25).
        monthlyCutoffDay: z
          .union([z.literal(''), z.coerce.number().int().min(1).max(28)])
          .optional(),
        expenseMonthlyCutoffDay: z
          .union([z.literal(''), z.coerce.number().int().min(1).max(28)])
          .optional(),
        invoiceLayout: z.enum(['default', 'labor-detailed', 'labor-summary']),
        groupingMode: z.enum(['detail', 'summary', 'by_worker', 'by_day', 'by_category']),
        lineLayout: z.enum(['worker', 'detailed', 'hour_type']).optional(),
        billingContactId: z.union([z.literal(''), clientRecordIdSchema]).optional(),
        recipientEmail: z.union([z.literal(''), z.email().max(254)]).optional(),
        paymentTermsDays: z.coerce.number().int().min(0).max(365),
        autoGenerateDraft: z.enum(['true', 'false']).transform((value) => value === 'true'),
        roundHoursUp: z
          .enum(['true', 'false'])
          .optional()
          .transform((value) => value === 'true'),
        roundPaidHoursUp: z
          .enum(['true', 'false'])
          .optional()
          .transform((value) => value === 'true'),
        // "Tax on hours" project switch (R0 N2); the percent is converted to basis points
        // (exact, no floats) by the billing setup repository.
        hoursTaxEnabled: z
          .enum(['true', 'false'])
          .optional()
          .transform((value) => value === 'true'),
        hoursTaxName: z.string().trim().max(160).optional(),
        hoursTaxPercent: z
          .union([z.literal(''), z.string().trim().regex(/^\d{1,3}(?:[.,]\d{1,2})?$/)])
          .optional(),
        saveAsTemplate: z.enum(['true', 'false']).transform((value) => value === 'true'),
        templateName: z.string().trim().max(100).optional(),
      })
      .strict()
      .superRefine((value, issue) => {
        if (value.cadenceType === 'every_14_days' && !value.anchorDate)
          issue.addIssue({
            code: 'custom',
            path: ['anchorDate'],
            message: 'Choose a labor cadence anchor date',
          });
        if (
          value.mode === 'separate' &&
          value.expenseCadenceType === 'every_14_days' &&
          !value.expenseAnchorDate
        )
          issue.addIssue({
            code: 'custom',
            path: ['expenseAnchorDate'],
            message: 'Choose an expense cadence anchor date',
          });
        if (value.hoursTaxEnabled && !value.hoursTaxName)
          issue.addIssue({
            code: 'custom',
            path: ['hoursTaxName'],
            message: 'Enter the name printed on the invoice',
          });
        if (value.hoursTaxEnabled && !value.hoursTaxPercent)
          issue.addIssue({
            code: 'custom',
            path: ['hoursTaxPercent'],
            message: 'Enter the percent, for example 8.5',
          });
        if (value.saveAsTemplate && (value.templateName?.length ?? 0) < 2)
          issue.addIssue({
            code: 'custom',
            path: ['templateName'],
            message: 'Use at least two characters for the template name',
          });
      })
      .safeParse(raw);
    if (!schema.success)
      return actionFail(
        400,
        'problem.projectDetail.billingSetupInvalid',
        {},
        'Billing setup has invalid fields. Correct the highlighted settings.',
        {
          code: 'PROJECT_BILLING_SETUP_INVALID',
          action: 'saveBillingSetup',
          actionName: 'saveBillingSetup',
          values,
          fields: localizedSchemaFields(schema.error.issues, 'billing'),
          remedies: [{ id: 'review_billing_setup', projectId: params.id }],
        },
      );
    if (schema.data.projectId !== params.id)
      return actionFail(
        403,
        'problem.projectDetail.billingProjectMismatch',
        {},
        'This billing setup belongs to another project. Review the selected project.',
        {
          code: 'PROJECT_BILLING_SETUP_PROJECT_MISMATCH',
          action: 'saveBillingSetup',
          actionName: 'saveBillingSetup',
          values,
          remedies: [{ id: 'review_billing_setup', projectId: params.id }],
        },
      );
    let peopleTerms: z.infer<typeof personTermsSchema>[] = [];
    if (schema.data.peopleRows) {
      let candidate: unknown;
      try {
        candidate = JSON.parse(schema.data.peopleRows);
      } catch {
        candidate = null;
      }
      const parsedPeople = z.array(personTermsSchema).max(50).safeParse(candidate);
      if (!parsedPeople.success || parsedPeople.data.some((row) => row.projectId !== params.id))
        return actionFail(
          400,
          'problem.projectDetail.peopleTermsInvalid',
          {},
          'The selected people terms are invalid. Review the selection and try again.',
          {
            code: 'PROJECT_PEOPLE_TERMS_INVALID',
            action: 'saveBillingSetup',
            actionName: 'saveBillingSetup',
            values,
            fieldErrors: { peopleRows: ['problem.projectDetail.peopleTermsInvalid'] },
            remedies: [{ id: 'review_person_terms', projectId: params.id }],
          },
        );
      peopleTerms = parsedPeople.data;
    }
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const setup = new ProjectBillingSetupRepository(context.sqlite, context.repository);
      const { hoursTaxEnabled, hoursTaxName, hoursTaxPercent, peopleRows, ...setupFields } =
        schema.data;
      void peopleRows;
      const issuerWasReady =
        schema.data.legalEntityId !== '' &&
        issuerHasCanonicalRevision(context.sqlite, schema.data.legalEntityId);
      const outcome = setup.saveRatesAndInvoice(context.principal, {
        projectId: params.id,
        peopleTerms,
        invoice: {
        ...setupFields,
        ...(hoursTaxEnabled
          ? { hoursTax: { name: hoursTaxName ?? '', percent: hoursTaxPercent ?? '' } }
          : {}),
        selectedTemplateId: schema.data.selectedTemplateId || undefined,
        anchorDate: schema.data.anchorDate || undefined,
        expenseAnchorDate: schema.data.expenseAnchorDate || undefined,
        monthlyCutoffDay:
          schema.data.cadenceType === 'monthly' && typeof schema.data.monthlyCutoffDay === 'number'
            ? schema.data.monthlyCutoffDay
            : undefined,
        expenseMonthlyCutoffDay:
          schema.data.expenseCadenceType === 'monthly' &&
          typeof schema.data.expenseMonthlyCutoffDay === 'number'
            ? schema.data.expenseMonthlyCutoffDay
            : undefined,
        billingContactId: schema.data.billingContactId || undefined,
        recipientEmail: schema.data.recipientEmail || undefined,
        },
      });
      if (!outcome.invoice) {
        const projectCurrency = String(
          (
            context.sqlite.prepare('SELECT currency FROM project WHERE id=?').get(params.id) as
              | { currency?: string }
              | undefined
          )?.currency ?? '',
        );
        return {
          ...actionSuccess(
            'action.billing.ratesSavedInvoicePending',
            { currency: projectCurrency },
            `Rates are saved. Invoices need a company in ${projectCurrency}.`,
          ),
          action: 'saveBillingSetup',
          saved: outcome.saved,
          pending: outcome.pending,
          reason: outcome.reason,
        };
      }
      const result = outcome.invoice;
      const split = { action: 'saveBillingSetup', saved: outcome.saved, pending: outcome.pending };
      // N1: say so when this save made the issuer able to invoice in the project currency.
      const issuerCurrency = String(
        (
          context.sqlite
            .prepare('SELECT currency FROM legal_entity WHERE id=?')
            .get(schema.data.legalEntityId) as { currency?: string } | undefined
        )?.currency ?? '',
      );
      if (
        !issuerWasReady &&
        issuerHasCanonicalRevision(context.sqlite, schema.data.legalEntityId)
      )
        return {
          ...actionSuccess(
            'action.billing.streamSavedIssuerReady',
            { version: result.version, currency: issuerCurrency },
            `Project billing setup saved. This company can now invoice in ${issuerCurrency}.`,
          ),
          ...split,
        };
      return {
        ...actionSuccess('action.billing.setupSaved', { version: result.version }, 'Saved.'),
        ...split,
      };
    } catch (caught) {
      return detailFailure(caught, 'saveBillingSetup', values, params.id ?? '');
    } finally {
      context?.sqlite.close();
    }
  },
  /**
   * Plan 04-invoicing.md section 2: the "Add EUR to J&A Automation LLC" button under the yellow
   * note. Owner only; it is the existing "Add a currency" path (the copy is born ready when the
   * source company has its canonical identity, N1), in the project currency.
   */
  addIssuerCurrency: async ({ request, locals, params }) => {
    const raw = detailValues(await request.formData());
    const values = { sourceLegalEntityId: String(raw.sourceLegalEntityId ?? '') };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        action: 'addIssuerCurrency',
        actionName: 'addIssuerCurrency',
        values,
        remedies: [{ id: 'sign_in_again' }],
      });
    if (locals.user.role !== 'owner_admin')
      return detailFailure(
        new AccessDeniedError('Owner role required'),
        'addIssuerCurrency',
        values,
        params.id ?? '',
      );
    const source = z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/)
      .safeParse(values.sourceLegalEntityId);
    if (!source.success)
      return actionFail(
        400,
        'problem.projectDetail.billingSetupInvalid',
        {},
        'Billing setup has invalid fields. Correct the highlighted settings.',
        {
          code: 'PROJECT_ADD_ISSUER_CURRENCY_INVALID',
          action: 'addIssuerCurrency',
          actionName: 'addIssuerCurrency',
          values,
          remedies: [{ id: 'review_billing_setup', projectId: params.id }],
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const currency = String(
        (
          context.sqlite.prepare('SELECT currency FROM project WHERE id=?').get(params.id) as
            | { currency?: string }
            | undefined
        )?.currency ?? '',
      );
      if (!isCurrency(currency)) throw new ValidationError('Project not found');
      const added = context.repository.addLegalEntityCurrency(context.principal, {
        sourceLegalEntityId: source.data,
        currency,
      });
      return {
        ...(added.ready
          ? actionSuccess(
              'action.billing.issuerReady',
              { currency },
              `This company can now invoice in ${currency}.`,
            )
          : actionSuccess('action.billing.legalEntitySaved', {}, 'Legal entity saved')),
        action: 'addIssuerCurrency',
      };
    } catch (caught) {
      return detailFailure(caught, 'addIssuerCurrency', values, params.id ?? '');
    } finally {
      context?.sqlite.close();
    }
  },
  createInvoiceDraft: async ({ request, locals, params }) => {
    const object = detailValues(await request.formData());
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        action: 'createInvoiceDraft',
        actionName: 'createInvoiceDraft',
        values: object,
        remedies: [{ id: 'sign_in_again' }],
      });
    if (locals.user.role !== 'owner_admin' && locals.user.role !== 'finance_admin')
      return detailFailure(
        new AccessDeniedError('Finance role required'),
        'createInvoiceDraft',
        object,
        params.id ?? '',
      );
    const parsed = invoicePeriodSchema.safeParse(object);
    if (!parsed.success)
      return actionFail(
        400,
        'problem.projectDetail.invoicePeriodInvalid',
        {},
        'Choose a valid billing stream and period before creating a draft.',
        {
          code: 'PROJECT_INVOICE_PERIOD_INVALID',
          action: 'createInvoiceDraft',
          actionName: 'createInvoiceDraft',
          values: object,
          fieldErrors: parsed.error.flatten().fieldErrors,
          remedies: [{ id: 'correct_field', projectId: params.id }],
        },
      );
    if (!params.id)
      return actionFail(
        400,
        'problem.projectDetail.notFound',
        {},
        'This project is no longer available. Review the project list.',
        {
          code: 'PROJECT_DETAIL_NOT_FOUND',
          action: 'createInvoiceDraft',
          actionName: 'createInvoiceDraft',
          values: object,
          remedies: [{ id: 'review_projects' }],
        },
      );

    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const projectRules = context.repository
        .listBillingRules(context.principal)
        .filter((rule) => String(rule.project_id) === params.id);
      if (!projectRules.some((rule) => String(rule.id) === parsed.data.billingRuleId))
        return actionFail(
          409,
          'problem.projectDetail.invoiceRuleUnavailable',
          {},
          'The selected billing stream is no longer available on this project. Review the current streams.',
          {
            code: 'PROJECT_INVOICE_RULE_UNAVAILABLE',
            action: 'createInvoiceDraft',
            actionName: 'createInvoiceDraft',
            values: object,
            remedies: [{ id: 'review_billing_setup', projectId: params.id }],
          },
        );
      const result = createInvoiceDraftResolvingPeriod(context, parsed.data);
      if (isActionFailure(result)) {
        const failure = result.data as Record<string, unknown> | undefined;
        if (!failure || typeof failure.messageKey !== 'string')
          return actionFailure(new Error('Invoice draft failure missing problem data'), {
            action: 'createInvoiceDraft',
            actionName: 'createInvoiceDraft',
            values: object,
          });
        return actionFail(
          result.status,
          failure.messageKey as `problem.${string}` | `action.${string}`,
          (failure.params ?? {}) as Record<string, string | number | boolean | null>,
          String(failure.message ?? ''),
          {
            ...failure,
            action: 'createInvoiceDraft',
            actionName: 'createInvoiceDraft',
            values: object,
          },
        );
      }
      return result;
    } catch (e) {
      return detailFailure(e, 'createInvoiceDraft', object, params.id ?? '');
    } finally {
      context?.sqlite.close();
    }
  },
  updateProject: async ({ request, locals, params }) => {
    const data = await request.formData();
    const values = detailValues(data);
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        action: 'updateProject',
        actionName: 'updateProject',
        values,
        remedies: [{ id: 'sign_in_again' }],
      });
    const projectId = data.get('projectId')?.toString();
    if (!projectId || projectId !== params.id)
      return actionFail(
        400,
        'problem.projectDetail.notFound',
        {},
        'This project is no longer available. Review the project list.',
        {
          code: 'PROJECT_DETAIL_NOT_FOUND',
          action: 'updateProject',
          actionName: 'updateProject',
          values,
          remedies: [{ id: 'review_projects' }],
        },
      );
    const versionValue = data.get('version')?.toString().trim();
    const version = versionValue === undefined ? Number.NaN : Number(versionValue);
    if (!versionValue || !Number.isInteger(version) || version < 1)
      return actionFail(
        400,
        'problem.projectDetail.versionInvalid',
        {},
        'The project version is missing or invalid. Review the current project before saving.',
        {
          code: 'PROJECT_DETAIL_VERSION_INVALID',
          action: 'updateProject',
          actionName: 'updateProject',
          values,
          fieldErrors: { version: ['problem.projectDetail.versionInvalid'] },
          remedies: [{ id: 'review_updated_record', projectId }],
        },
      );
    let invalidField: string | null = null;

    const text = (name: string): string | undefined => {
      const value = data.get(name);
      return value === null ? undefined : value.toString();
    };
    const integer = (name: string, nullable = false): number | null | undefined => {
      const value = text(name);
      if (value === undefined) return undefined;
      if (value.trim() === '') return nullable ? null : undefined;
      const parsed = Number(value);
      if (!Number.isInteger(parsed)) {
        invalidField = name;
        return undefined;
      }
      return parsed;
    };
    const moneyMinor = (name: string): bigint | null | undefined => {
      const value = text(name);
      if (value === undefined) return undefined;
      if (value.trim() === '') return null;
      try {
        return BigInt(value);
      } catch {
        invalidField = name;
        return undefined;
      }
    };
    const hoursToMinutes = (
      hoursName: string,
      minutesName: string,
      nullable = false,
    ): number | null | undefined => {
      const hoursVal = text(hoursName);
      if (hoursVal !== undefined) {
        if (hoursVal.trim() === '') return nullable ? null : undefined;
        const parsed = Number(hoursVal);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 24) {
          invalidField = hoursName;
          return undefined;
        }
        return Math.round(parsed * 60);
      }
      return integer(minutesName, nullable);
    };

    const update = {
      projectId,
      version,
      costCenterCode: text('costCenterCode'),
      projectNumber: text('projectNumber'),
      name: text('name') ?? undefined,
      poNumber: text('poNumber'),
      description: text('description'),
      projectAlias: text('projectAlias'),
      timezone: text('timezone') ?? undefined,
      billingModel: text('billingModel') ?? undefined,
      siteName: text('siteName'),
      onsiteManager: text('onsiteManager'),
      siteLocation: text('siteLocation'),
      onsiteContactId: text('onsiteContactId'),
      clientOfficeId: text('clientOfficeId'),
      country: text('country'),
      projectManagerId: text('projectManagerId') || null,
      // Blank expected hours = no expectation.
      expectedHoursPerDay: text('expectedHoursPerDay')?.trim() === '' ? '' : undefined,
      expectedMinutesPerDay:
        hoursToMinutes('expectedHoursPerDay', 'expectedMinutesPerDay') ?? undefined,
      clientDailyMinimumMinutes: hoursToMinutes(
        'clientDailyMinimumHours',
        'clientDailyMinimumMinutes',
        true,
      ),
      budgetMinor: moneyMinor('budgetMinor'),
      revenueBudgetMinor: moneyMinor('revenueBudgetMinor'),
      poCapMinor: moneyMinor('poCapMinor'),
      fixedPriceMinor: moneyMinor('fixedPriceMinor'),
      laborBudgetMinutes: integer('laborBudgetMinutes', true),
      travelBudgetMinor: moneyMinor('travelBudgetMinor'),
      expenseBudgetMinor: moneyMinor('expenseBudgetMinor'),
      otherCostBudgetMinor: moneyMinor('otherCostBudgetMinor'),
      plannedMinutes: integer('plannedMinutes', true),
      contractNumber: text('contractNumber'),
      startDate: text('startDate'),
      plannedEndDate: text('plannedEndDate'),
      budgetType: text('budgetType') ?? undefined,
      weeklyCloseEnabled: data.get('weeklyCloseEnabled') === 'on',
      dailyReportRequired: data.get('dailyReportRequired') === 'on',
      technicalReportingRequired: data.get('technicalReportingRequired') === 'on',
      notes: text('notes'),
    };
    if (invalidField)
      return actionFail(
        400,
        'problem.projectDetail.fieldInvalid',
        {},
        'A project field is missing or invalid. Correct the highlighted field before saving.',
        {
          code: 'PROJECT_DETAIL_FIELD_INVALID',
          action: 'updateProject',
          actionName: 'updateProject',
          values,
          fieldErrors: { [invalidField]: ['problem.projectDetail.fieldInvalid'] },
          remedies: [{ id: 'correct_field', projectId }],
        },
      );

    if (update.timezone !== undefined && !isValidIanaTimeZone(update.timezone))
      return actionFail(
        400,
        'problem.project.timezoneInvalid',
        {},
        'Enter a valid IANA time zone, such as Europe/Madrid or UTC, then save again.',
        {
          code: 'PROJECT_TIMEZONE_INVALID',
          action: 'updateProject',
          actionName: 'updateProject',
          values,
          fieldErrors: { timezone: ['problem.project.timezoneInvalid'] },
          remedies: [{ id: 'correct_field', projectId }],
        },
      );

    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      context.repository.updateProject(context.principal, update);
      return actionSuccess('action.projects.projectUpdated', {}, 'Project updated');
    } catch (e) {
      return detailFailure(e, 'updateProject', values, projectId);
    } finally {
      context?.sqlite.close();
    }
  },
  /**
   * Inline "rate missing → set it here" (owner directive 2026-11-16). Saves a
   * project-wide client hourly rate, or a person override when workerId is
   * given. Authorization and currency checks stay in V3 createClientLaborRate.
   */
  setClientRate: async ({ request, locals, params }) => {
    const data = await request.formData();
    const values = detailValues(data);
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        actionName: 'setClientRate',
        values,
        remedies: [{ id: 'sign_in_again' }],
      });
    const parsed = z
      .object({
        workerId: z.string().trim().max(200).default(''),
        rate: amount,
        effectiveFrom: z.iso.date(),
      })
      .safeParse({
        workerId: values.workerId ?? '',
        rate: values.rate ?? '',
        effectiveFrom: values.effectiveFrom ?? '',
      });
    if (!parsed.success)
      return actionFail(
        400,
        'problem.projectDetail.personTermsRateInvalid',
        {},
        'Enter a valid rate, for example 85 or 85.50.',
        {
          code: 'PROJECT_CLIENT_RATE_INVALID',
          actionName: 'setClientRate',
          values,
          fieldErrors: { rate: ['problem.projectDetail.personTermsRateInvalid'] },
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      // Object-level access check before any write.
      context.repository.projectOverview(context.principal, params.id, { includeFinance: false });
      if (parsed.data.workerId) {
        const member = context.sqlite
          .prepare('SELECT 1 FROM project_member WHERE project_id=? AND user_id=? LIMIT 1')
          .get(params.id, parsed.data.workerId);
        if (!member) throw new ValidationError('Worker is not assigned to this project');
      }
      // Same core as Finance and invoice preparation: dated person override that is
      // verified to win the rate resolution, never back-dated over an issued invoice.
      try {
        saveClientRate(context.sqlite, context.v3, context.principal, {
          projectId: params.id,
          workerId: parsed.data.workerId,
          amount: parsed.data.rate,
          basis: 'hourly',
          effectiveFrom: parsed.data.effectiveFrom,
        });
      } catch (error) {
        if (!(error instanceof RateSaveError)) throw error;
        if (error.assignment) return fail(400, { success: false, actionName: 'setClientRate', rateAssignment: error.assignment, values });
        throw error.code === 'already_invoiced' || error.code === 'same_day'
          ? new ConflictError(`Client rate not saved: ${error.code}`)
          : new ValidationError(`Client rate not saved: ${error.code}`);
      }
      return actionSuccess('action.projects.projectUpdated', {}, 'Client rate saved');
    } catch (e) {
      return detailFailure(e, 'setClientRate', values, params.id);
    } finally {
      context?.sqlite.close();
    }
  },
  /** PO per assignment (Team tab): printed on that person's invoices; project PO is the fallback. */
  /** Owner sets the number of the project's next issued invoice (CP-<client>-<NNN>). */
  setInvoiceCounter: async ({ request, locals, params }) => {
    const data = await request.formData();
    const raw = String(data.get('nextSequence') ?? '').trim();
    const extras = { action: 'setInvoiceCounter', actionName: 'setInvoiceCounter' };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extras,
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
      });
    if (!/^\d{1,6}$/u.test(raw) || Number(raw) < 1)
      return actionFail(
        400,
        'action.error.validation',
        {},
        'Enter a whole number such as 3 or 003.',
        {
          ...extras,
          code: 'INVOICE_COUNTER_INVALID',
          counterMessage: 'Enter a whole number such as 3 or 003.',
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const saved = context.repository.setProjectInvoiceCounter(context.principal, params.id, {
        nextSequence: Number(raw),
        reason: String(data.get('reason') ?? ''),
      });
      return {
        ...actionSuccess('action.projects.projectUpdated', { number: saved.nextNumber }, 'Saved'),
        ...extras,
        counterNumber: saved.nextNumber,
      };
    } catch (cause) {
      const status =
        cause instanceof AccessDeniedError || cause instanceof V3AccessDeniedError
          ? 403
          : cause instanceof ConflictError
            ? 409
            : cause instanceof ValidationError
              ? 400
              : 500;
      if (status === 500) {
        // Unexpected: a keyed, localized message only (no internal error text).
        console.error('Invoice counter save failed', cause);
        return actionFail(500, 'action.error.unavailable', {}, undefined, {
          ...extras,
          code: 'INVOICE_COUNTER_FAILED',
        });
      }
      // Validation / conflict: the repository's explanation of what to change.
      const reason = cause instanceof Error ? cause.message : undefined;
      return actionFail(
        status,
        status === 409
          ? 'action.error.conflict'
          : status === 403
            ? 'action.error.forbidden'
            : 'action.error.validation',
        {},
        reason,
        {
          ...extras,
          code: status === 409 ? 'INVOICE_COUNTER_CONFLICT' : 'INVOICE_COUNTER_FAILED',
          ...(reason ? { counterMessage: reason } : {}),
        },
      );
    } finally {
      context?.sqlite.close();
    }
  },
  setProjectExtraDefaults: async ({ request, locals, params }) => {
    const data = await request.formData();
    const values = Object.fromEntries(
      [...data.entries()].map(([key, value]) => [key, typeof value === 'string' ? value : '']),
    );
    const meta = { action: 'setProjectExtraDefaults', actionName: 'setProjectExtraDefaults' };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...meta,
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
      });
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const saved = saveProjectExtraDefaults(context, params.id, values);
      if (!saved.ok)
        return actionFail(400, 'action.error.validation', {}, saved.message, {
          ...meta,
          code: 'PROJECT_EXTRA_DEFAULTS_INVALID',
          extrasMessage: saved.message,
        });
      return {
        ...actionSuccess('action.projects.projectUpdated', {}, 'Defaults saved'),
        ...meta,
        extraDefaults: saved.values,
      };
    } catch (cause) {
      const status =
        cause instanceof AccessDeniedError || cause instanceof V3AccessDeniedError
          ? 403
          : cause instanceof ConflictError
            ? 409
            : cause instanceof ValidationError
              ? 400
              : 500;
      if (status === 500) {
        console.error('Project extras defaults save failed', cause);
        return actionFail(500, 'action.error.unavailable', {}, undefined, {
          ...meta,
          code: 'PROJECT_EXTRA_DEFAULTS_FAILED',
        });
      }
      const reason = cause instanceof Error ? cause.message : undefined;
      return actionFail(
        status,
        status === 409
          ? 'action.error.conflict'
          : status === 403
            ? 'action.error.forbidden'
            : 'action.error.validation',
        {},
        reason,
        {
          ...meta,
          code: status === 409 ? 'PROJECT_EXTRA_DEFAULTS_CONFLICT' : 'PROJECT_EXTRA_DEFAULTS_FAILED',
          ...(reason ? { extrasMessage: reason } : {}),
        },
      );
    } finally {
      context?.sqlite.close();
    }
  },
  setAssignmentExtras: async ({ request, locals, params }) => {
    const data = await request.formData();
    const values = Object.fromEntries(
      [...data.entries()].map(([key, value]) => [key, typeof value === 'string' ? value : '']),
    );
    const extras = { action: 'setAssignmentExtras', actionName: 'setAssignmentExtras' };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extras,
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
      });
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const saved = saveAssignmentExtras(context, params.id, values);
      if (!saved.ok)
        return actionFail(400, 'action.error.validation', {}, saved.error.message, {
          ...extras,
          code: 'ASSIGNMENT_EXTRAS_INVALID',
          extrasField: saved.error.field,
          extrasMessage: saved.error.message,
        });
      return {
        ...actionSuccess('action.projects.projectUpdated', {}, 'Extras saved'),
        ...extras,
        assignmentId: saved.assignmentId,
        extrasValues: saved.values,
      };
    } catch (cause) {
      const status =
        cause instanceof AccessDeniedError || cause instanceof V3AccessDeniedError
          ? 403
          : cause instanceof ConflictError
            ? 409
            : cause instanceof ValidationError
              ? 400
              : 500;
      if (status === 500) {
        // Unexpected: a keyed, localized message only (no internal error text).
        console.error('Assignment extras save failed', cause);
        return actionFail(500, 'action.error.unavailable', {}, undefined, {
          ...extras,
          code: 'ASSIGNMENT_EXTRAS_FAILED',
        });
      }
      // Validation / conflict: the repository's explanation of what to change.
      const reason = cause instanceof Error ? cause.message : undefined;
      return actionFail(
        status,
        status === 409
          ? 'action.error.conflict'
          : status === 403
            ? 'action.error.forbidden'
            : 'action.error.validation',
        {},
        reason,
        {
          ...extras,
          code: status === 409 ? 'ASSIGNMENT_EXTRAS_CONFLICT' : 'ASSIGNMENT_EXTRAS_FAILED',
          ...(reason ? { extrasMessage: reason } : {}),
        },
      );
    } finally {
      context?.sqlite.close();
    }
  },
  setAssignmentPayInterval: async ({ request, locals, params }) => {
    const data = await request.formData();
    const extras = { action: 'setAssignmentPayInterval', actionName: 'setAssignmentPayInterval' };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extras,
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
      });
    const assignmentId = String(data.get('assignmentId') ?? '');
    const parsed = parsePayIntervalForm(data);
    if (!parsed.ok || !/^[A-Za-z0-9_-]{1,200}$/u.test(assignmentId))
      return actionFail(
        400,
        'action.error.validation',
        {},
        'Choose how often this person is paid.',
        {
          ...extras,
          code: 'PAY_INTERVAL_INVALID',
          fieldErrors: parsed.ok ? { assignmentId: ['Choose an assignment.'] } : parsed.fieldErrors,
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const member = context.sqlite
        .prepare('SELECT id FROM project_member WHERE id=? AND project_id=?')
        .get(assignmentId, params.id);
      if (!member)
        return actionFail(404, 'action.error.validation', {}, 'Assignment not found.', {
          ...extras,
          code: 'PAY_INTERVAL_ASSIGNMENT_NOT_FOUND',
        });
      new PayBillingIntervalRepository(context.sqlite).setAssignmentInterval(context.principal, {
        projectMemberId: assignmentId,
        ...parsed.value,
      });
      return {
        ...actionSuccess('action.finance.payIntervalSaved', {}, 'Pay interval saved'),
        ...extras,
      };
    } catch (cause) {
      return actionFailure(cause, extras);
    } finally {
      context?.sqlite.close();
    }
  },
  setAssignmentPayCurrency: async ({ request, locals, params }) => {
    const data = await request.formData();
    const extras = { action: 'setAssignmentPayCurrency', actionName: 'setAssignmentPayCurrency' };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extras,
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
      });
    const assignmentId = String(data.get('assignmentId') ?? '');
    const payCurrency = String(data.get('payCurrency') ?? '')
      .trim()
      .toUpperCase();
    if (!/^[A-Za-z0-9_-]{1,200}$/u.test(assignmentId) || !/^(?:[A-Z]{3})?$/u.test(payCurrency))
      return actionFail(400, 'action.error.validation', {}, 'Choose a pay currency.', {
        ...extras,
        code: 'PAY_CURRENCY_INVALID',
      });
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const member = context.sqlite
        .prepare('SELECT id FROM project_member WHERE id=? AND project_id=?')
        .get(assignmentId, params.id);
      if (!member)
        return actionFail(404, 'action.error.validation', {}, 'Assignment not found.', {
          ...extras,
          code: 'PAY_CURRENCY_ASSIGNMENT_NOT_FOUND',
        });
      new PayCurrencyRepository(context.sqlite).set(context.principal, {
        projectMemberId: assignmentId,
        payCurrency: payCurrency || null,
      });
      return {
        ...actionSuccess('action.finance.payCurrencySaved', {}, 'Pay currency saved'),
        ...extras,
      };
    } catch (cause) {
      // A refusal (fixed after settlement, unsupported code) carries its own explanation.
      const reason =
        cause instanceof ConflictError || cause instanceof ValidationError
          ? cause.message
          : undefined;
      if (reason)
        return actionFail(
          cause instanceof ConflictError ? 409 : 400,
          cause instanceof ConflictError ? 'action.error.conflict' : 'action.error.validation',
          {},
          reason,
          {
            ...extras,
            code: cause instanceof ConflictError ? 'PAY_CURRENCY_FIXED' : 'PAY_CURRENCY_INVALID',
            payCurrencyMessage: reason,
          },
        );
      return actionFailure(cause, extras);
    } finally {
      context?.sqlite.close();
    }
  },
  setAssignmentPo: async ({ request, locals, params }) => {
    const data = await request.formData();
    const values = detailValues(data);
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        actionName: 'setAssignmentPo',
        values,
        remedies: [{ id: 'sign_in_again' }],
      });
    const parsed = z
      .object({
        assignmentId: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/u),
        version: z.coerce.number().int().positive(),
        poNumber: z.string().trim().max(200),
      })
      .safeParse({
        assignmentId: values.assignmentId ?? '',
        version: values.version ?? '',
        poNumber: values.poNumber ?? '',
      });
    if (!parsed.success)
      return actionFail(
        400,
        'action.error.invalid',
        {},
        'Enter a PO number of at most 200 characters.',
        {
          code: 'PROJECT_ASSIGNMENT_PO_INVALID',
          actionName: 'setAssignmentPo',
          values,
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const saved = setAssignmentPurchaseOrder(context, { projectId: params.id, ...parsed.data });
      return actionSuccess(
        'action.projects.projectUpdated',
        { poNumber: saved.poNumber ?? '' },
        'PO saved',
      );
    } catch (e) {
      return detailFailure(e, 'setAssignmentPo', values, params.id);
    } finally {
      context?.sqlite.close();
    }
  },
  // Item 30: "Billed to the client" per person on the project (Owner / Finance, audited).
  setAssignmentBillToClient: async ({ request, locals, params }) => {
    const data = await request.formData();
    const values = detailValues(data);
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        actionName: 'setAssignmentBillToClient',
        values,
        remedies: [{ id: 'sign_in_again' }],
      });
    const parsed = z
      .object({
        assignmentId: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/u),
        version: z.coerce.number().int().positive(),
        billToClient: z.enum(['yes', 'no']),
        reason: z.string().trim().max(500),
        confirmed: z.enum(['yes', 'no']),
      })
      .safeParse({
        assignmentId: values.assignmentId ?? '',
        version: values.version ?? '',
        billToClient: values.billToClient ?? '',
        reason: values.reason ?? '',
        confirmed: values.confirmed === 'yes' ? 'yes' : 'no',
      });
    if (!parsed.success)
      return actionFail(400, 'action.error.invalid', {}, 'Check the switch and the reason.', {
        code: 'PROJECT_ASSIGNMENT_BILL_TO_CLIENT_INVALID',
        actionName: 'setAssignmentBillToClient',
        values,
      });
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const result = changeAssignmentBillToClient(context, {
        projectId: params.id,
        assignmentId: parsed.data.assignmentId,
        version: parsed.data.version,
        billToClient: parsed.data.billToClient === 'yes',
        reason: parsed.data.reason,
        confirmed: parsed.data.confirmed === 'yes',
      });
      const impact = {
        entries: String(result.impact.approvedEntries),
        minutes: String(result.impact.approvedMinutes),
        drafts: String(result.impact.draftInvoices),
      };
      return actionSuccess(
        'action.projects.projectUpdated',
        result.saved
          ? { saved: 'yes', billToClient: result.billToClient ? 'yes' : 'no', ...impact }
          : { saved: 'no', ...impact },
        result.saved ? 'Saved' : 'Confirm the change',
      );
    } catch (e) {
      return detailFailure(e, 'setAssignmentBillToClient', values, params.id);
    } finally {
      context?.sqlite.close();
    }
  },
  deleteProject: async ({ request, locals, params }) => {
    const data = await request.formData();
    const values = detailValues(data);
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        code: 'PROJECT_DETAIL_SIGN_IN_REQUIRED',
        action: 'deleteProject',
        actionName: 'deleteProject',
        values,
        remedies: [{ id: 'sign_in_again' }],
      });
    const projectId = data.get('projectId')?.toString();
    if (!projectId || projectId !== params.id)
      return actionFail(
        400,
        'problem.projectDetail.notFound',
        {},
        'This project is no longer available. Review the project list.',
        {
          code: 'PROJECT_DETAIL_NOT_FOUND',
          action: 'deleteProject',
          actionName: 'deleteProject',
          values,
          remedies: [{ id: 'review_projects' }],
        },
      );
    let context: ReturnType<typeof openPortalRepository> | undefined;
    try {
      context = openPortalRepository(locals);
      const deleted = context.repository.deleteProject(
        context.principal,
        projectId,
        data.get('confirmation')?.toString() ?? '',
      );
      context.sqlite.close();
      context = undefined;
      await removePurgedFiles(deleted.storageKeys);
    } catch (e) {
      return detailFailure(e, 'deleteProject', values, projectId);
    } finally {
      context?.sqlite.close();
    }
    redirect(303, '/j-aautomation/app/projects?deleted=project');
  },
};
