import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  AssignmentExpensePolicyRepository,
  assertLiveSession,
  ProjectBillingSetupRepository,
  payCurrencyForWorker,
  resolveInvoiceIssuerAuthority,
  invoiceIssuerCoverageIssue,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { BillingPreviewBusy, runBillingPreview } from '$lib/server/billing-preview-transaction';
import { applyProjectExpenseConditions } from '$lib/server/expense-conditions';
import { billingActionFailure } from '$lib/server/actions/billing-actions';

const scopeSchema = z
  .object({
    projectId: z.string().min(1).max(200),
    billingRuleId: z.string().min(1).max(200),
    periodStart: z.iso.date(),
    periodEnd: z.iso.date(),
  })
  .strict();
const refSchema = z
  .object({
    type: z.enum(['time', 'expense','milestone','minimum_top_up']),
    id: z.string().min(1).max(200),
    version: z.number().int().positive(),
  })
  .strict();
const selectionSchema = scopeSchema.extend({
  sources: z.array(refSchema).min(1).max(1000),
  expectedReady: z.object({
    currency: z.string().regex(/^[A-Z]{3}$/u),
    sources: z.array(refSchema.extend({ amountMinor: z.string().regex(/^-?\d{1,20}$/u) })).min(1).max(1000),
  }).strict().optional(),
});
const commandSchema = z.discriminatedUnion('operation', [
  selectionSchema.extend({ operation: z.literal('preview') }),
  selectionSchema.extend({
    operation: z.literal('create'),
    requestKey: z.string().trim().min(8).max(200),
  }),
  z
    .object({
      operation: z.literal('approveSources'),
      projectId: z.string().min(1).max(200),
      sources: z.array(refSchema.extend({type:z.enum(['time','expense'])})).min(1).max(1000),
    })
    .strict(),
  z
    .object({
      operation: z.literal('applyExpenseConditions'),
      projectId: z.string().min(1).max(200),
      source: refSchema.refine((source) => source.type === 'expense'),
      requestKey: z.string().trim().min(8).max(200),
    })
    .strict(),
  z
    .object({
      operation: z.literal('refreshInvoice'),
      projectId: z.string().min(1).max(200),
      invoiceId: z.string().min(1).max(200),
      expectedVersion: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      operation: z.enum(['approveInvoice', 'issueInvoice']),
      projectId: z.string().min(1).max(200),
      invoiceId: z.string().min(1).max(200),
      locale: z.enum(['en', 'es', 'pt']).default('en'),
    })
    .strict(),
]);
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
function response(value: unknown, status = 200) {
  return json(value, { status, headers });
}
function denied(status: number, code: string, correlationId: string) {
  return response({ success: false, code, correlationId }, status);
}
function authorize(context: ReturnType<typeof openPortalRepository>) {
  assertLiveSession(context.sqlite, context.principal, AccessDeniedError);
  if (!['owner_admin', 'finance_admin'].includes(context.principal.role))
    throw new AccessDeniedError('Active Finance or Owner role required');
}
function invoiceState(
  context: ReturnType<typeof openPortalRepository>,
  projectId: string,
  invoiceId: string,
) {
  const preview = context.repository.invoicePreview(context.principal, invoiceId);
  const invoice = preview.invoice as Record<string, unknown>;
  if (String(invoice.project_id) !== projectId)
    throw new AccessDeniedError('Invoice is outside the selected project');
  return {
    id: String(invoice.id),
    state: String(invoice.state),
    number: invoice.invoice_number ? String(invoice.invoice_number) : null,
    pdfStatus: String(invoice.pdf_status ?? 'pending'),
    version: Number(invoice.version),
    currency: String(invoice.currency),
    totalMinor: String(invoice.total_minor),
  };
}
function failure(caught: unknown, operation: string, correlationId: string) {
  if (caught instanceof BillingPreviewBusy)
    return json({ success: false, code: 'INVOICE_COMPOSER_UNAVAILABLE', correlationId },
      { status: 503, headers: { ...headers, 'retry-after': '1' } });
  try {
    const mapped = billingActionFailure(caught, operation);
    return response({ ...mapped.data, success: false, correlationId }, mapped.status);
  } catch {
    console.error('Invoice composer failed', {
      correlationId,
      operation,
      cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
    });
    return denied(500, 'INVOICE_COMPOSER_UNAVAILABLE', correlationId);
  }
}

export const GET: RequestHandler = ({ locals, url }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session)
    return denied(401, 'INVOICE_COMPOSER_SIGN_IN', correlationId);
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    authorize(context);
    if (url.searchParams.has('rateWorker')) {
      const parsed = z
        .object({
          projectId: z.string().min(1).max(200),
          rateWorker: z.string().min(1).max(200),
          category: z.string().min(1).max(100),
          date: z.iso.date(),
        })
        .safeParse(Object.fromEntries(url.searchParams));
      if (!parsed.success) return denied(400, 'INVALID_RATE_SCOPE', correlationId);
      const { projectId, rateWorker, category, date } = parsed.data;
      const terms = context.v3.resolveAssignmentCommercialTerms(
        context.principal,
        projectId,
        rateWorker,
        category,
        date,
      );
      if (!terms.assignmentId) return denied(409, 'RATE_ASSIGNMENT_UNAVAILABLE', correlationId);
      const client = terms.clientLaborRate;
      const { workerCompensation: pay, internalCost: cost } =
        category === 'regular'
          ? terms
          : context.v3.resolveAssignmentCommercialTerms(
              context.principal,
              projectId,
              rateWorker,
              'regular',
              date,
            );
      const project = context.sqlite
        .prepare('SELECT currency FROM project WHERE id=?')
        .get(projectId)!;
      const payCurrency =
        payCurrencyForWorker(context.sqlite, projectId, rateWorker) ?? String(project.currency);
      const rate = (
        minor: unknown,
        currency: string,
        basis: string,
        type: string,
        from: string,
      ) => ({ amount: String(minor), currency, basis, type, from });
      return response({
        success: true,
        terms: {
          client: client
            ? rate(
                client.rateBasis === 'hourly' ? client.hourlyRateMinor : client.unitRateMinor,
                client.currency,
                client.rateBasis,
                '',
                client.provenance.effectiveFrom,
              )
            : null,
          pay: pay
            ? {
                ...rate(
                  pay.rateMinor,
                  pay.currency,
                  pay.rateBasis,
                  pay.ruleType,
                  pay.provenance.effectiveFrom,
                ),
                percentageBps: pay.percentageBps,
              }
            : null,
          cost: cost
            ? rate(cost.hourlyRateMinor, cost.currency, 'hourly', '', cost.provenance.effectiveFrom)
            : null,
          currency: String(project.currency),
          payCurrency,
        },
      });
    }
    if (url.searchParams.has('invoiceId')) {
      const projectId = url.searchParams.get('projectId') ?? '';
      const invoiceId = url.searchParams.get('invoiceId') ?? '';
      if (!projectId || !invoiceId)
        return denied(400, 'INVOICE_COMPOSER_SELECTION_INVALID', correlationId);
      return response({ success: true, invoice: invoiceState(context, projectId, invoiceId) });
    }
    if ([...url.searchParams.keys()].some((key) => url.searchParams.getAll(key).length !== 1))
      return denied(400, 'INVOICE_COMPOSER_SELECTION_INVALID', correlationId);
    const parsed = scopeSchema.extend({ inventory: z.literal('project').optional() }).safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) return denied(400, 'INVOICE_COMPOSER_SELECTION_INVALID', correlationId);
    const input = parsed.data;
    const inventory = context.repository.invoiceCompositionSources(context.principal, {
      ...input,
      includeAllProjectTime: input.inventory === 'project',
      includeAllProjectMilestones: input.inventory === 'project',
      includeAllProjectExpenses: input.inventory === 'project',
    });
    const rule = context.repository
      .listBillingRules(context.principal)
      .find(
        (row) =>
          String(row.id) === input.billingRuleId && String(row.project_id) === input.projectId,
      )!;
    const issuerId = String(rule.legal_entity_id ?? '');
    const setup = new ProjectBillingSetupRepository(context.sqlite, context.repository);
    const issues = setup.issuingPrerequisites(
      context.principal,
      input.projectId,
      input.periodStart,
      issuerId,
      [String(rule.tax_profile_id ?? '')],
    );
    if (
      !resolveInvoiceIssuerAuthority(
        context.sqlite,
        input.projectId,
        issuerId,
        inventory.currency,
        input.periodStart,
        input.periodEnd,
      )
    ) {
      if (!issues.includes('canonical_legal_entity_revision_required'))
        issues.push('canonical_legal_entity_revision_required');
    }
    const expensePolicies = inventory.sources
      .filter(
        (source) => source.type === 'expense' && source.classificationState === 'unclassified',
      )
      .map((source) => {
        const policy = new AssignmentExpensePolicyRepository(context!.sqlite).preview(
          context!.principal,
          source.id,
        );
        return {
          sourceId: source.id,
          available:
            policy.issues.length === 0 &&
            !!policy.policy &&
            !!policy.clientTreatment &&
            !!policy.billingTreatment,
          clientRecoveryMinor: policy.clientRecoveryMinor,
          currency: policy.projectCurrency,
        };
      });
    const options = context.v3
      .listCanonicalLegalEntityRevisionOptions(context.principal)
      .filter((row) => row.legalEntityId === issuerId);
    return response({
      success: true,
      ...inventory,
      expensePolicies,
      issuing: {
        issues,
        legalEntityId: issuerId,
        revisions: options,
        coverage: issues.includes('canonical_legal_entity_revision_required')
          ? invoiceIssuerCoverageIssue(
              context.sqlite,
              input.projectId,
              issuerId,
              inventory.currency,
              input.periodStart,
              input.periodEnd,
            )
          : null,
        assignmentRequestKey: randomUUID(),
        canManageNumbering: context.principal.role === 'owner_admin',
      },
    });
  } catch (caught) {
    return failure(caught, 'invoiceCompositionSources', correlationId);
  } finally {
    context?.sqlite.close();
  }
};

export const POST: RequestHandler = async ({ locals, request, url }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session)
    return denied(401, 'INVOICE_COMPOSER_SIGN_IN', correlationId);
  if (request.headers.get('origin') !== url.origin)
    return denied(403, 'INVOICE_COMPOSER_ORIGIN', correlationId);
  if (Number(request.headers.get('content-length') ?? 0) > 250_000)
    return denied(413, 'INVOICE_COMPOSER_SELECTION_INVALID', correlationId);
  const raw = await request.text();
  if (raw.length > 250_000) return denied(413, 'INVOICE_COMPOSER_SELECTION_INVALID', correlationId);
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return denied(400, 'INVOICE_COMPOSER_SELECTION_INVALID', correlationId);
  }
  const parsed = commandSchema.safeParse(value);
  if (!parsed.success) return denied(400, 'INVOICE_COMPOSER_SELECTION_INVALID', correlationId);
  let context: ReturnType<typeof openPortalRepository> | undefined;
  const command = parsed.data;
  try {
    context = openPortalRepository(locals);
    authorize(context);
    if (command.operation === 'applyExpenseConditions') {
      const result = applyProjectExpenseConditions(context, command);
      return response({ success: true, ...result });
    }
    if (command.operation === 'approveSources') {
      const sources = context.repository.approveInvoiceCompositionSources(
        context.principal,
        command,
      );
      return response({ success: true, sources });
    }
    if (command.operation === 'preview')
      return response({
        success: true,
        ...await runBillingPreview(context, (current) =>
          current.repository.invoiceCompositionPreview(current.principal, command)),
      });
    if (command.operation === 'create') {
      const draft = context.repository.createSelectedInvoiceDraft(context.principal, command);
      return response({
        success: true,
        ...draft,
        invoice: invoiceState(context, command.projectId, draft.id),
      });
    }
    if (command.operation === 'refreshInvoice') {
      invoiceState(context, command.projectId, command.invoiceId);
      context.repository.refreshSelectedInvoiceDraft(
        context.principal,
        command.invoiceId,
        command.expectedVersion,
      );
      return response({
        success: true,
        invoice: invoiceState(context, command.projectId, command.invoiceId),
      });
    }
    invoiceState(context, command.projectId, command.invoiceId);
    if (command.operation === 'approveInvoice')
      context.repository.approveInvoiceDraft(context.principal, command.invoiceId);
    else {
      const current = invoiceState(context, command.projectId, command.invoiceId);
      if (current.state === 'draft')
        context.repository.approveInvoiceDraft(context.principal, command.invoiceId);
      context.repository.issueInvoice(context.principal, command.invoiceId, command.locale);
    }
    return response({
      success: true,
      invoice: invoiceState(context, command.projectId, command.invoiceId),
    });
  } catch (caught) {
    return failure(caught, command.operation, correlationId);
  } finally {
    context?.sqlite.close();
  }
};
