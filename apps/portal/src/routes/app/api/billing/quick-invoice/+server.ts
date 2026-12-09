import { CURRENCIES } from '@ja/billing-engine';
import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  ConflictError,
  InvoiceFxError,
  V3AccessDeniedError,
  V3ConflictError,
  V3ValidationError,
  ValidationError,
} from '@ja/database';
import { allowanceRulePreview } from '$lib/server/allowance-rule-preview';
import { openPortalRepository } from '$lib/server/portal-repository';
import { BillingPreviewBusy, runBillingPreview } from '$lib/server/billing-preview-transaction';
import { quickInvoiceBillTo } from '$lib/server/quick-invoice-bill-to';
import { billingActionFailure } from '$lib/server/actions/billing-actions';
import { RateSaveError, amountMinor } from '$lib/server/rates-core';
import {
  quickInvoiceCreate,
  quickInvoicePreview,
  quickInvoiceProjects,
  quickInvoiceProjectExtras,
  quickInvoiceAssignmentTerms,
} from '$lib/server/billing-quick-invoice';
import {
  quickInvoiceApplyExpenseConditions,
  quickInvoiceCorrectHours,
  quickInvoiceIncludePending,
  quickInvoiceSetTax,
  quickInvoiceWorkerEntries,
  quickInvoiceIssue,
  quickInvoiceSetExpenseTreatment,
  quickInvoiceSetIssuer,
  quickInvoiceSetIssuerBank,
  quickInvoiceSetProjectPurchaseOrder,
  quickInvoiceSetRate,
  quickInvoiceSetupBilling,
  quickInvoiceSetupExpenseBilling,
  quickInvoiceUpdateClient,
  linkReplacement,
} from '$lib/server/billing-quick-invoice-fixes';

const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const scopeSchema = z
  .object({
    projectId: z.string().min(1).max(200),
    periodStart: z.iso.date(),
    periodEnd: z.iso.date(),
    focusHour: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/u).optional(),
    customDates: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
    billingRuleId: z.string().min(1).max(200).optional(),
    /** Expenses on the same or a separate invoice ('setting' = the project's setting). */
    expenseInvoice: z.enum(['setting', 'same', 'separate']).optional(),
    /** Per diem and allowances with a separate expense invoice ('setting' = the project's). */
    extrasOn: z.enum(['setting', 'hours', 'expenses']).optional(),
  })
  .strict()
  .refine((value) => value.periodEnd >= value.periodStart, { path: ['periodEnd'] });
const idSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/u);
/** A composition source id (time entries, receipts, daily-minimum top-ups "…:daily-minimum"). */
const sourceIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_:.-]{0,399}$/u);
const decimal = z.string().trim().regex(/^\d{1,10}(?:[.,]\d{1,2})?$/u);
/** A day (YYYY-MM-DD) or, for a monthly allowance, a month (YYYY-MM). */
const extraUnit = z.union([z.iso.date(), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u)]);
/**
 * "Change for this invoice only". A rate arrives as decimal text (or the minor units the
 * preview echoed), billed hours as decimal hours (or minutes); the server converts them.
 */
const overridesSchema = z
  .object({
    people: z
      .array(
        z
          .object({
            workerId: idSchema,
            // per_diem / allowance (and overtime) with billed 0: left out of this invoice.
            // travel (R3): billed travel hours, a key of its own.
            category: z
              .enum(['regular', 'overtime', 'double_time', 'travel', 'per_diem', 'allowance'])
              .nullable()
              .optional(),
            rate: decimal.optional(),
            rateMinor: z.string().regex(/^\d{1,12}$/u).nullable().optional(),
            billedHours: decimal.optional(),
            billedMinutes: z.number().int().min(0).max(10_000_000).nullable().optional(),
          })
          .strict(),
      )
      .max(200)
      .default([]),
    tax: z
      .union([
        z.object({ mode: z.literal('profile'), taxProfileId: idSchema }).strict(),
        z.object({ mode: z.literal('exempt') }).strict(),
      ])
      .nullable()
      .optional(),
    purchaseNo: z.string().trim().max(200).nullable().optional(),
    /** R3: per diem / allowance days added to or removed from this invoice, optional note. */
    extras: z
      .array(
        z
          .object({
            workerId: idSchema,
            /** Named item kind (R1); 'allowance' = "Safety allowance"; 'other' needs itemName. */
            itemKind: z.enum(['per_diem', 'meals', 'safety', 'allowance', 'hotel', 'travel', 'other']),
            itemName: z.string().trim().min(1).max(60).optional(),
            addDays: z.array(extraUnit).max(62).default([]),
            removeDays: z.array(extraUnit).max(62).default([]),
            /** Nights (units) of an item counted by quantity, e.g. the hotel allowance. */
            addNights: z.number().int().min(0).max(99).optional(),
            removeNights: z.number().int().min(0).max(99).optional(),
            reason: z.string().trim().max(2000).optional(),
          })
          .strict(),
      )
      .max(200)
      .optional(),
    /**
     * Rows edited on New invoice (owner request 2026-12-08): description, billed minutes and
     * rate of one printed row, by the row's `editKey` (see lib/portal/invoice-line-edits.ts).
     */
    lines: z
      .array(
        z
          .object({
            key: z.string().min(3).max(600).regex(/^[hwd]\|[^\p{Cc}]+$/u),
            layout: z.enum(['hour_type', 'worker', 'detailed']),
            sourceIds: z.array(sourceIdSchema).max(2000).default([]),
            description: z.string().trim().min(1).max(500).optional(),
            rateMinor: z.string().regex(/^\d{1,12}$/u).optional(),
            billedMinutes: z.number().int().min(0).max(10_000_000).optional(),
            /** Currency the rate was typed in (per-invoice currency); absent = project currency. */
            currency: z.string().regex(/^[A-Z]{3}$/u).optional(),
          })
          .strict(),
      )
      .max(500)
      .optional(),
    /**
     * Per-invoice currency (fx-api.md): print and charge this invoice in `currency` at `rate`
     * (1 project currency = rate). null = back to the project currency.
     */
    fx: z
      .object({
        currency: z.string().regex(/^[A-Z]{3}$/u),
        rate: z.string().trim().regex(/^\d{1,9}(?:[.,]\d{1,10})?$/u),
        source: z.enum(['ECB', 'ECB_USD_PEG', 'manual']),
        rateDate: z.iso.date().nullable(),
        staleAcknowledged: z.boolean().optional(),
        note: z.string().trim().max(500).optional(),
        /** The invoice date the screen asked the proposal for (its own date). */
        invoiceDate: z.iso.date().optional(),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();
type OverridesInput = z.infer<typeof overridesSchema>;

/** overrides.fx as the engine reads it (undefined = not sent, null = cleared). */
function engineFx(value: OverridesInput | undefined | null) {
  if (!value || value.fx === undefined) return undefined;
  if (value.fx === null) return null;
  return {
    currency: value.fx.currency,
    rate: value.fx.rate,
    source: value.fx.source,
    rateDate: value.fx.rateDate,
    ...(value.fx.staleAcknowledged !== undefined ? { staleAcknowledged: value.fx.staleAcknowledged } : {}),
    ...(value.fx.note ? { note: value.fx.note } : {}),
    ...(value.fx.invoiceDate ? { invoiceDate: value.fx.invoiceDate } : {}),
  };
}

/** The currency each row edit's rate was typed in (aligned with overrides.lines). */
function engineLineCurrencies(value: OverridesInput | undefined | null) {
  if (!value?.lines?.some((line) => line.currency !== undefined)) return undefined;
  return value.lines.map((line) => line.currency ?? null);
}

function engineOverrides(value: OverridesInput | undefined | null) {
  if (!value) return null;
  return {
    people: value.people.map((person) => ({
      workerId: person.workerId,
      category: person.category ?? null,
      rateMinor:
        person.rate !== undefined ? amountMinorAllowZero(person.rate) : (person.rateMinor ?? null),
      billedMinutes:
        person.billedHours !== undefined
          ? hoursToMinutes(person.billedHours)
          : (person.billedMinutes ?? null),
    })),
    tax: value.tax ?? null,
    purchaseNo: value.purchaseNo ?? null,
    ...(value.extras?.length
      ? {
          extras: value.extras.map((item) => ({
            workerId: item.workerId,
            itemKind: item.itemKind,
            ...(item.itemName ? { itemName: item.itemName } : {}),
            addUnits: item.addDays,
            removeUnits: item.removeDays,
            addQuantity: item.addNights ?? null,
            removeQuantity: item.removeNights ?? null,
            reason: item.reason ?? null,
          })),
        }
      : {}),
    ...(value.lines?.length
      ? {
          lines: value.lines.map((line) => ({
            key: line.key,
            layout: line.layout,
            sourceIds: line.sourceIds,
            ...(line.description !== undefined ? { description: line.description } : {}),
            ...(line.rateMinor !== undefined ? { rateMinor: line.rateMinor } : {}),
            ...(line.billedMinutes !== undefined ? { billedMinutes: line.billedMinutes } : {}),
          })),
        }
      : {}),
  };
}

function amountMinorAllowZero(text: string): string {
  if (/^0+(?:[.,]0{1,2})?$/u.test(text.trim())) return '0';
  return amountMinor(text).toString();
}

/** Decimal hours (up to 2 decimals) to whole minutes, rounded half up. */
function hoursToMinutes(text: string): number {
  const [whole, fraction = ''] = text.trim().replace(',', '.').split('.');
  const hundredths = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Math.floor((hundredths * 60 + 50) / 100);
}

const repeatChargesSchema = z.array(z.object({
  invoiceId: idSchema, revision: z.number().int().positive(), lineId: idSchema,
  unit: extraUnit.optional(), confirmed: z.literal(true), reason: z.string().trim().max(500).default(''),
}).strict()).max(200);
const scopeFields = {
  repeatCharges: repeatChargesSchema.optional(),
  customDates: z.boolean().optional(),
  projectId: z.string().min(1).max(200),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  billingRuleId: z.string().min(1).max(200).optional(),
  expenseInvoice: z.enum(['setting', 'same', 'separate']).optional(),
  extrasOn: z.enum(['setting', 'hours', 'expenses']).optional(),
  overrides: overridesSchema.optional(),
  /** Unclassified expenses left out of this invoice (they stay unclassified). */
  excludedExpenseIds: z.array(idSchema).max(1000).optional(),
  includedExpenseIds: z.array(idSchema).max(1000).optional(),
  /** People whose hours / expenses are left out of this invoice (they stay open). */
  leaveOut: z
    .object({
      hours: z.array(idSchema).max(200).default([]),
      expenses: z.array(idSchema).max(200).default([]),
      /** Records of rows removed on New invoice (they stay open for a later invoice). */
      sources: z.array(sourceIdSchema).max(5000).optional(),
    })
    .strict()
    .optional(),
};
const leaveOutSchema = scopeFields.leaveOut;
/** Split by PO: the parts the user saw ("PO=total|…"); null/absent = one invoice. */
const splitGuard = z.string().max(8000).nullable().optional();
/** Separate expense invoice: the total the user saw (absent/null = no expense invoice). */
const companionGuard = z.string().regex(/^\d{1,18}$/u).nullable().optional();
const requestKey = z.string().trim().min(8).max(200);
/** Time lines one row per worker (default) or one row per time entry. */
const lineGrouping = z.enum(['worker', 'detailed', 'hour_type']).optional();
/** R2: title on the invoice (the domain checks 120 characters, one line). */
const title = z.string().max(500).nullable().optional();
/** R3 "Bill to": another office (null = no office, the client address) for this invoice only. */
const officeChoice = idSchema.nullable().optional();
/**
 * R2/R3 "Send to" / CC: the people this invoice is addressed to (may be empty); absent or null =
 * the default. The domain normalizes and checks each address.
 */
const recipientEmail = z.string().max(254);
const recipientsChoice = z
  .object({
    to: z.array(recipientEmail).max(5).default([]),
    cc: z.array(recipientEmail).max(5).default([]),
  })
  .strict()
  .nullable()
  .optional();
const refSchema = z
  .object({ type: z.enum(['time', 'expense']), id: z.string().min(1).max(200), version: z.number().int().positive() })
  .strict();
const money = z.string().trim().regex(/^\d{1,10}(?:[.,]\d{1,2})?$/u);
const createSchema = z
  .object({
    ...scopeFields,
    expectedTotalMinor: z.string().regex(/^\d{1,18}$/u),
    requestKey,
    expectedSplit: splitGuard,
    expectedCompanionTotalMinor: companionGuard,
    replacesInvoiceId: idSchema.optional(),
    lineGrouping,
    title,
    officeId: officeChoice,
    recipients: recipientsChoice,
  })
  .strict();
/** One request per fix; every write re-checks scope server side and returns the new preview. */
const operationSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('preview'), ...scopeFields, focusHour: idSchema.optional() }).strict(),
  z
    .object({
      operation: z.literal('create'),
      ...scopeFields,
      expectedTotalMinor: z.string().regex(/^\d{1,18}$/u),
      requestKey,
      expectedSplit: splitGuard,
      expectedCompanionTotalMinor: companionGuard,
      replacesInvoiceId: idSchema.optional(),
      lineGrouping,
      title,
      officeId: officeChoice,
      recipients: recipientsChoice,
    })
    .strict(),
  z
    .object({
      operation: z.literal('issue'),
      ...scopeFields,
      expectedTotalMinor: z.string().regex(/^\d{1,18}$/u),
      requestKey,
      locale: z.enum(['en', 'es', 'pt']).default('en'),
      purchaseNo: z.string().trim().max(200).optional(),
      expectedSplit: splitGuard,
      expectedCompanionTotalMinor: companionGuard,
      replacesInvoiceId: idSchema.optional(),
      lineGrouping,
      title,
      officeId: officeChoice,
      recipients: recipientsChoice,
    })
    .strict(),
  z
    .object({
      operation: z.literal('addContact'),
      ...scopeFields,
      name: z.string().trim().min(2).max(160),
      email: z.email().max(254),
      officeId: idSchema.nullable().optional(),
    })
    .strict(),
  z.object({ operation: z.literal('includePending'), ...scopeFields, sources: z.array(refSchema).min(1).max(1000), requestKey }).strict(),
  z
    .object({
      operation: z.literal('setRate'),
      ...scopeFields,
      kind: z.enum(['client', 'cost', 'pay']),
      alsoCost: z.boolean().optional(),
      workerId: idSchema,
      amount: money,
      effectiveFrom: z.iso.date(),
      scope: z.literal('project').default('project'),
      appliesTo: z.enum(['project', 'person']).default('person'),
    })
    .strict(),
  z
    .object({
      operation: z.literal('setExpenseTreatment'),
      receiptOnly: z.boolean().optional(),
      reimburseWorker: z.boolean().optional(),
      ...scopeFields,
      source: refSchema,
      treatment: z.enum(['reimbursable', 'all_in', 'non_billable']),
      markupBps: z.number().int().min(0).max(10_000).default(0),
      requestKey,
      conversion: z
        .object({
          rate: z.string().trim().max(24).optional(),
          convertedAmount: z.string().trim().max(24).optional(),
        })
        .strict()
        .optional(),
    })
    .strict(),
  z.object({ operation: z.literal('applyExpenseConditions'), ...scopeFields, source: refSchema, requestKey }).strict(),
  z
    .object({
      operation: z.literal('updateClient'),
      ...scopeFields,
      clientId: idSchema,
      expectedVersion: z.number().int().positive(),
      billingAddress: z.string().trim().min(1).max(500).optional(),
      billingEmail: z.union([z.email().max(254), z.literal('')]).optional(),
      legalName: z.string().trim().min(1).max(300).optional(),
      taxId: z.string().trim().max(64).optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal('setTax'),
      ...scopeFields,
      scope: z.enum(['invoice', 'fromPeriod']),
      tax: z.union([
        z.object({ profileId: idSchema }).strict(),
        z.object({ name: z.string().trim().min(1).max(160), basisPoints: z.number().int().min(0).max(100_000) }).strict(),
        z.object({ none: z.literal(true) }).strict(),
      ]),
    })
    .strict(),
  z
    .object({
      operation: z.literal('correctHours'),
      ...scopeFields,
      source: refSchema,
      hours: decimal,
      reason: z.string().trim().max(2000).optional().default(''),
      requestKey,
    })
    .strict(),
  z
    .object({
      operation: z.literal('setProjectPurchaseOrder'),
      ...scopeFields,
      expectedVersion: z.number().int().positive(),
      value: z.string().trim().max(200),
    })
    .strict(),
  z
    .object({
      operation: z.literal('setupBilling'),
      ...scopeFields,
      legalEntityId: idSchema,
      tax: z.union([
        z.object({ profileId: idSchema }).strict(),
        z.object({ name: z.string().trim().min(1).max(160), basisPoints: z.number().int().min(0).max(100_000) }).strict(),
        z.object({ none: z.literal(true) }).strict(),
      ]),
      cadence: z.enum(['manual', 'weekly', 'monthly']).default('manual'),
    })
    .strict(),
  z.object({ operation: z.literal('setupExpenseBilling'), ...scopeFields }).strict(),
  z.object({ operation: z.literal('setIssuer'), ...scopeFields, legalEntityId: idSchema }).strict(),
  z
    .object({
      operation: z.literal('setIssuerBank'),
      ...scopeFields,
      legalEntityId: idSchema,
      currency: z.enum(CURRENCIES),
      expectedVersion: z.number().int().nonnegative(),
      bankName: z.string().trim().min(1).max(300),
      bankAccountNumber: z.string().trim().min(1).max(160),
    })
    .strict(),
]);

function billToFields(command: {
  officeId?: string | null;
  recipients?: { to: string[]; cc: string[] } | null;
}) {
  return {
    ...(command.officeId !== undefined ? { officeId: command.officeId } : {}),
    ...(command.recipients ? { recipients: command.recipients } : {}),
  };
}

function denied(status: number, code: string, correlationId: string) {
  return json({ success: false, code, correlationId }, { status, headers });
}

function failure(caught: unknown, operation: string, correlationId: string) {
  // Per-invoice currency: the rate changed, is stale or cannot be proposed (fx-api.md).
  if (caught instanceof InvoiceFxError)
    return json(
      {
        success: false,
        code: caught.code,
        message: caught.message,
        ...(caught.proposal ? { proposal: caught.proposal } : {}),
        correlationId,
      },
      { status: caught.code === 'FX_INVALID' ? 400 : 409, headers },
    );
  if (caught instanceof BillingPreviewBusy)
    return json({ success: false, code: 'QUICK_INVOICE_UNAVAILABLE', correlationId },
      { status: 503, headers: { ...headers, 'retry-after': '1' } });
  if (caught instanceof AccessDeniedError || caught instanceof V3AccessDeniedError)
    return denied(403, 'QUICK_INVOICE_ACCESS_REQUIRED', correlationId);
  // Inline fixes show the domain's own explanation (validation/conflict text only).
  const detail =
    caught instanceof ValidationError ||
    caught instanceof ConflictError ||
    caught instanceof V3ValidationError ||
    caught instanceof V3ConflictError
      ? caught.message.slice(0, 300)
      : undefined;
  try {
    const mapped = billingActionFailure(caught, operation);
    return json(
      { ...(mapped.data as object), ...(detail ? { detail } : {}), success: false, correlationId },
      { status: mapped.status, headers },
    );
  } catch {
    console.error('Quick invoice failed', {
      correlationId,
      operation,
      cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
    });
    return denied(500, 'QUICK_INVOICE_UNAVAILABLE', correlationId);
  }
}

export const GET: RequestHandler = async ({ locals, url }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return denied(401, 'QUICK_INVOICE_SIGN_IN', correlationId);
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    if (url.searchParams.get('inventory') === 'allowancePreview') {
      const checked = z.object({
        projectId: idSchema, assignmentId: idSchema, kind: z.enum(['per_diem','safety']),
        effectiveFrom: z.iso.date(), periodStart: z.iso.date(), periodEnd: z.iso.date(),
        clientRate: z.string().max(20).optional(), workerRate: z.string().max(20).optional(),
        expectedVersion: z.string().regex(/^\d{1,9}$/u).transform(Number).optional(),
      }).safeParse(Object.fromEntries(url.searchParams));
      if (!checked.success) return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      return json({ success: true, preview: await allowanceRulePreview(context, checked.data) }, { headers });
    }
    if (url.searchParams.get('inventory') === 'assignmentTerms') {
      const projectId = idSchema.safeParse(url.searchParams.get('projectId'));
      if (!projectId.success) return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      return json({ success: true, ...quickInvoiceAssignmentTerms(context, projectId.data) }, { headers });
    }
    if (url.searchParams.get('inventory') === 'extras') {
      const projectId = idSchema.safeParse(url.searchParams.get('projectId'));
      if (!projectId.success) return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      return json({ success: true, people: quickInvoiceProjectExtras(context, projectId.data) }, { headers });
    }
    if (!url.searchParams.has('projectId'))
      return json({ success: true, projects: quickInvoiceProjects(context) }, { headers });
    const raw: Record<string, string> = Object.fromEntries(url.searchParams);
    if (!raw.billingRuleId) delete raw.billingRuleId;
    let repeatCharges: z.infer<typeof repeatChargesSchema> = [];
    if (raw.repeatCharges !== undefined) {
      if (raw.repeatCharges.length > 20000) return denied(413, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      try {
        repeatCharges = repeatChargesSchema.parse(JSON.parse(raw.repeatCharges));
      } catch {
        return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      }
      delete raw.repeatCharges;
    }
    let overrides: ReturnType<typeof engineOverrides> = null;
    let fx: ReturnType<typeof engineFx> = undefined;
    let lineEditCurrencies: ReturnType<typeof engineLineCurrencies> = undefined;
    if (raw.overrides) {
      if (raw.overrides.length > 150_000) return denied(413, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      let decoded: unknown;
      try {
        decoded = JSON.parse(raw.overrides);
      } catch {
        return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      }
      const checked = overridesSchema.safeParse(decoded);
      if (!checked.success) return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      overrides = engineOverrides(checked.data);
      fx = engineFx(checked.data);
      lineEditCurrencies = engineLineCurrencies(checked.data);
    }
    let leaveOut: { hours: string[]; expenses: string[]; sources?: string[] } | null = null;
    if (raw.leaveOut) {
      if (raw.leaveOut.length > 150_000) return denied(413, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      let decoded: unknown;
      try {
        decoded = JSON.parse(raw.leaveOut);
      } catch {
        return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      }
      const checked = leaveOutSchema.safeParse(decoded);
      if (!checked.success || !checked.data) return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      leaveOut = checked.data;
    }
    delete raw.leaveOut;
    const detail = raw.detail;
    const offset = Number(raw.offset ?? 0);
    const excluded = (raw.excluded ?? '').split(',').filter(Boolean);
    const included = (raw.included ?? '').split(',').filter(Boolean);
    if ([excluded, included].some(ids => ids.length > 1000 || ids.some(id => !idSchema.safeParse(id).success)))
      return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
    delete raw.excluded;
    delete raw.included;
    delete raw.overrides;
    delete raw.detail;
    delete raw.offset;
    const parsed = scopeSchema.safeParse(raw);
    if (!parsed.success) return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
    if (detail) {
      const worker = /^worker:([A-Za-z0-9][A-Za-z0-9_-]{0,199})$/u.exec(detail);
      if (!worker || !Number.isSafeInteger(offset) || offset < 0)
        return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
      return json(
        { success: true, ...await runBillingPreview(context, (current) =>
          quickInvoiceWorkerEntries(current, { ...parsed.data, workerId: worker[1]!, offset })) },
        { headers },
      );
    }
    const preview = await runBillingPreview(context, (current) => {
      const quote = quickInvoicePreview(current, {
        ...parsed.data, repeatCharges, overrides, excludedExpenseIds: excluded, includedExpenseIds: included, leaveOut,
        ...(fx !== undefined ? { fx } : {}),
        ...(lineEditCurrencies ? { lineEditCurrencies } : {}),
      });
      return { ...quote, billTo: quickInvoiceBillTo(current, parsed.data.projectId, quote.stream?.id ?? null) };
    });
    return json({ success: true, preview }, { headers });
  } catch (caught) {
    return failure(caught, 'quickInvoicePreview', correlationId);
  } finally {
    context?.sqlite.close();
  }
};

export const POST: RequestHandler = async ({ locals, request, url }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return denied(401, 'QUICK_INVOICE_SIGN_IN', correlationId);
  if (request.headers.get('origin') !== url.origin)
    return denied(403, 'QUICK_INVOICE_ORIGIN', correlationId);
  const raw = await request.text();
  if (raw.length > 200_000) return denied(413, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
  }
  // Older clients post the create payload without an operation.
  if (value && typeof value === 'object' && !('operation' in value)) {
    const legacy = createSchema.safeParse(value);
    if (!legacy.success) return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
    value = { operation: 'create', ...legacy.data };
  }
  const parsed = operationSchema.safeParse(value);
  if (!parsed.success || parsed.data.periodEnd < parsed.data.periodStart)
    return denied(400, 'QUICK_INVOICE_SELECTION_INVALID', correlationId);
  const command = parsed.data;
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    const scope = {
      projectId: command.projectId,
      periodStart: command.periodStart,
      periodEnd: command.periodEnd,
      customDates: command.customDates,
      ...(command.billingRuleId ? { billingRuleId: command.billingRuleId } : {}),
      ...(command.expenseInvoice ? { expenseInvoice: command.expenseInvoice } : {}),
      ...(command.extrasOn ? { extrasOn: command.extrasOn } : {}),
      overrides: engineOverrides(command.overrides),
      ...(engineFx(command.overrides) !== undefined ? { fx: engineFx(command.overrides) } : {}),
      ...(engineLineCurrencies(command.overrides) ? { lineEditCurrencies: engineLineCurrencies(command.overrides) } : {}),
      excludedExpenseIds: command.excludedExpenseIds ?? [],
      includedExpenseIds: command.includedExpenseIds ?? [],
      repeatCharges: command.repeatCharges ?? [],
      leaveOut: command.leaveOut ?? null,
    };
    context = openPortalRepository(locals);
    if (command.operation === 'preview') {
      const preview = await runBillingPreview(context, current => {
        const quote = quickInvoicePreview(current, { ...scope, focusHour: command.focusHour });
        return { ...quote, billTo: quickInvoiceBillTo(current, scope.projectId, quote.stream?.id ?? null) };
      });
      return json({ success: true, preview }, { headers });
    }
    if (command.operation === 'create') {
      const result = quickInvoiceCreate(context, {
        ...scope,
        expectedTotalMinor: command.expectedTotalMinor,
        requestKey: command.requestKey,
        expectedSplit: command.expectedSplit ?? null,
        expectedCompanionTotalMinor: command.expectedCompanionTotalMinor ?? null,
        ...(command.lineGrouping ? { lineGrouping: command.lineGrouping } : {}),
        ...(command.title ? { title: command.title } : {}),
        ...billToFields(command),
      });
      if (result.ok && command.replacesInvoiceId)
        linkReplacement(context, command.projectId, result.invoiceId, command.replacesInvoiceId);
      return json({ success: result.ok, ...result }, { status: result.ok ? 200 : 409, headers });
    }
    if (command.operation === 'issue') {
      const result = quickInvoiceIssue(context, {
        ...scope,
        expectedTotalMinor: command.expectedTotalMinor,
        requestKey: command.requestKey,
        locale: command.locale,
        ...(command.purchaseNo ? { purchaseNo: command.purchaseNo } : {}),
        expectedSplit: command.expectedSplit ?? null,
        expectedCompanionTotalMinor: command.expectedCompanionTotalMinor ?? null,
        replacesInvoiceId: command.replacesInvoiceId ?? null,
        ...(command.lineGrouping ? { lineGrouping: command.lineGrouping } : {}),
        ...(command.title ? { title: command.title } : {}),
        ...billToFields(command),
      });
      return json({ success: result.ok, ...result }, { status: result.ok ? 200 : 409, headers });
    }
    let result: unknown = null;
    switch (command.operation) {
      case 'includePending':
        result = quickInvoiceIncludePending(context, { ...scope, sources: command.sources, requestKey: command.requestKey });
        break;
      case 'setRate':
        result = quickInvoiceSetRate(context, command);
        break;
      case 'setExpenseTreatment':
        result = quickInvoiceSetExpenseTreatment(context, command);
        break;
      case 'applyExpenseConditions':
        result = quickInvoiceApplyExpenseConditions(context, command);
        break;
      case 'updateClient':
        quickInvoiceUpdateClient(context, command);
        break;
      case 'setProjectPurchaseOrder':
        quickInvoiceSetProjectPurchaseOrder(context, command);
        break;
      case 'setupBilling':
        result = quickInvoiceSetupBilling(context, { ...command, effectiveFrom: command.periodStart });
        break;
      case 'setupExpenseBilling':
        result = quickInvoiceSetupExpenseBilling(context, { projectId: command.projectId });
        break;
      case 'setIssuer':
        result = quickInvoiceSetIssuer(context, command);
        break;
      case 'setIssuerBank':
        quickInvoiceSetIssuerBank(context, command);
        break;
      case 'addContact': {
        // Inline "Add contact" on Bill to: a real, audited client contact of the project client.
        const project = context.sqlite
          .prepare('SELECT client_id FROM project WHERE id=?')
          .get(command.projectId) as { client_id: string } | undefined;
        if (!project) throw new ValidationError('Project not found');
        result = context.repository.createClientContact(context.principal, {
          clientId: project.client_id,
          name: command.name,
          email: command.email,
          ...(command.officeId ? { officeId: command.officeId } : {}),
        });
        break;
      }
      case 'setTax':
        result = quickInvoiceSetTax(context, { ...scope, scope: command.scope, tax: command.tax });
        break;
      case 'correctHours':
        result = quickInvoiceCorrectHours(context, {
          ...scope,
          source: command.source,
          minutes: hoursToMinutes(command.hours),
          reason: command.reason,
          requestKey: command.requestKey,
        });
        break;
    }
    // One round trip: the fix and the recalculated preview.
    // A new stream: setupBilling lets the screen pick it; expense setup opens the expense stream.
    const previewScope =
      command.operation === 'setupBilling'
        ? { ...scope, billingRuleId: undefined }
        : command.operation === 'setupExpenseBilling'
          ? { ...scope, billingRuleId: (result as { billingRuleId: string }).billingRuleId }
          : scope;
    try {
      const preview = await runBillingPreview(context, (current) => {
        const quote = quickInvoicePreview(current, previewScope);
        return { ...quote, billTo: quickInvoiceBillTo(current, command.projectId, quote.stream?.id ?? null) };
      });
      return json({ success: true, result, preview }, { headers });
    } catch (caught) {
      // The command already committed. A failed refresh must never invite another POST.
      const lostAccess = caught instanceof AccessDeniedError || caught instanceof V3AccessDeniedError;
      console.warn('Quick invoice refresh deferred after save', {
        correlationId, operation: command.operation, cause: caught instanceof Error ? caught.name : 'unknown',
      });
      return json({ success: true, ...(lostAccess ? {} : { result }), refreshRequired: true }, { headers });
    }
  } catch (caught) {
    if (caught instanceof RateSaveError)
      return json(
        { success: false, code: `RATE_${caught.code.toUpperCase()}`, rateCode: caught.code, correlationId },
        { status: caught.code === 'forbidden' ? 403 : 400, headers },
      );
    return failure(caught, command.operation === 'create' ? 'createDraft' : `quickInvoice.${command.operation}`, correlationId);
  } finally {
    context?.sqlite.close();
  }
};
