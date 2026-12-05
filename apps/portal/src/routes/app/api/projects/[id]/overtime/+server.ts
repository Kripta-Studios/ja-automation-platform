import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import { AccessDeniedError, ConflictError, ValidationError } from '@ja/database';
import { currencyMinorDigits, parseMajorToMinor } from '@ja/money';
import { openPortalRepository } from '$lib/server/portal-repository';

/**
 * Project "Overtime" card (owner request 2026-12-03, KHS): the project-wide overtime rules
 * and price on the effective-dated project commercial policy. GET lists the versions; POST
 * saves a new version from its effective date (the policy chain is append-only), either from
 * the form or copied from another project of the same client. Owner and Finance change it; the
 * auditor reads it. Travel and customer sign-off settings are kept. Client and worker sides are
 * separate: the worker is paid flat unless a worker multiplier is set explicitly.
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const projectId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
/** "1.5" → 15000 basis points, exactly (string arithmetic, never floats). */
const multiplier = z
  .string()
  .trim()
  .regex(/^\d{1,2}(?:[.,]\d{1,4})?$/u)
  .transform((text) => {
    const [whole, fraction = ''] = text.replace(',', '.').split('.');
    return Number(whole) * 10_000 + Number(fraction.padEnd(4, '0'));
  });
const hours = z
  .string()
  .trim()
  .regex(/^\d{1,3}(?:[.,]\d{1,2})?$/u)
  .transform((text) => {
    const [whole, fraction = ''] = text.replace(',', '.').split('.');
    // Hundredths of an hour → minutes, rounded to the minute (8.5 → 510, 37.75 → 2265).
    return Number(whole) * 60 + Math.round((Number(fraction.padEnd(2, '0')) * 60) / 100);
  });
const bodySchema = z
  .object({
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    dailyLimitHours: hours.nullable(),
    weeklyLimitHours: hours.nullable(),
    weekStartDay: z.number().int().min(0).max(6),
    doubleTimeWeekdays: z.array(z.number().int().min(0).max(6)).max(7),
    doubleTimeMultiplier: multiplier.nullable(),
    clientOvertimeMethod: z.enum(['rate_card', 'multiplier', 'fixed_rate']),
    clientOvertimeMultiplier: multiplier.nullable(),
    clientOvertimeRate: z.string().trim().max(20).nullable(),
    workerOvertimePay: z.enum(['flat', 'multiplier']).default('flat'),
    workerOvertimeMultiplier: multiplier.nullable().default(null),
  })
  .strict();
const copySchema = z
  .object({
    copyFromProjectId: projectId,
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  })
  .strict();

const historical = z.object({
  action: z.enum(['previewHistorical','applyHistorical']),
  copyFromProjectId: projectId,
  from: z.string().max(10), to: z.string().max(10),
  token: z.string().max(64).optional(), reason: z.string().max(500).optional(),
}).strict();

type Context = ReturnType<typeof openPortalRepository>;

function failure(caught: unknown, correlationId: string) {
  const status =
    caught instanceof AccessDeniedError
      ? 403
      : caught instanceof ConflictError
        ? 409
        : caught instanceof ValidationError
          ? 400
          : 500;
  if (status === 500)
    console.error('Project overtime rules failed', {
      correlationId,
      cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
    });
  return json(
    {
      success: false,
      message: status === 500 ? 'The overtime rules could not be saved. Nothing changed.' : (caught as Error).message,
      correlationId,
    },
    { status, headers },
  );
}

function state(context: Context, id: string) {
  const project = context.sqlite
    .prepare('SELECT id,currency FROM project WHERE id=?')
    .get(id) as { id: string; currency: string } | undefined;
  if (!project) throw new ValidationError('Project not found');
  const policies = context.repository.listProjectCommercialPolicies(context.principal, id);
  const today = new Date().toISOString().slice(0, 10);
  const current =
    [...policies].reverse().find((policy) => policy.effectiveFrom <= today && (!policy.effectiveTo || policy.effectiveTo >= today)) ?? null;
  return {
    currency: project.currency,
    minorDigits: currencyMinorDigits(project.currency),
    canCorrectHistory: context.principal.role === 'owner_admin',
    canEdit: ['owner_admin', 'finance_admin'].includes(context.principal.role),
    current,
    policies: [...policies].reverse(),
    copySources: copySources(context, id),
  };
}

/** Other projects of the same client, for "Copy rules from another project of this client". */
function copySources(context: Context, id: string) {
  if (!['owner_admin', 'finance_admin'].includes(context.principal.role)) return [];
  const rows = context.sqlite
    .prepare(
      `SELECT p.id,p.name,p.project_number
         FROM project p JOIN project self ON self.client_id=p.client_id
        WHERE self.id=? AND p.id<>self.id
        ORDER BY p.name,p.id`,
    )
    .all(id) as Array<{ id: string; name: string; project_number: string | null }>;
  return rows
    .map((row) => {
      const policies = context.repository.listProjectCommercialPolicies(context.principal, row.id);
      return {
        id: row.id,
        name: row.project_number ? `${row.project_number} · ${row.name}` : row.name,
        hasRules: policies.some((policy) => policy.overtimeRuleSet),
      };
    })
    .filter((row) => row.hasRules);
}

export const GET: RequestHandler = ({ locals, params }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return json({ success: false, correlationId }, { status: 401, headers });
  if (!['owner_admin', 'finance_admin', 'auditor_read_only'].includes(String(locals.user.role)))
    return json({ success: false, correlationId }, { status: 403, headers });
  const id = projectId.safeParse(params.id);
  if (!id.success) return json({ success: false, correlationId }, { status: 400, headers });
  let context: Context | undefined;
  try {
    context = openPortalRepository(locals);
    return json({ success: true, ...state(context, id.data) }, { headers });
  } catch (caught) {
    return failure(caught, correlationId);
  } finally {
    context?.sqlite.close();
  }
};

export const POST: RequestHandler = async ({ locals, request, url, params }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return json({ success: false, correlationId }, { status: 401, headers });
  if (request.headers.get('origin') !== url.origin)
    return json({ success: false, correlationId }, { status: 403, headers });
  if (!['owner_admin', 'finance_admin'].includes(String(locals.user.role)))
    return json({ success: false, correlationId }, { status: 403, headers });
  const id = projectId.safeParse(params.id);
  const text = await request.text();
  if (text.length > 10_000) return json({ success: false, correlationId }, { status: 413, headers });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ success: false, correlationId }, { status: 400, headers });
  }
  const history = historical.safeParse(body);
  if (id.success && history.success) {
    if (locals.user.role !== 'owner_admin') return json({ success: false, correlationId }, { status: 403, headers });
    const data = history.data;
    const context = openPortalRepository(locals);
    const input = { projectId: id.data, sourceProjectId: data.copyFromProjectId, from: data.from, to: data.to };
    try {
      if (data.action === 'previewHistorical')
        return json({ success:true, preview:context.repository.previewHistoricalOvertime(context.principal,input) },{headers});
      context.repository.applyHistoricalOvertime(context.principal,input,data.token ?? '',data.reason ?? '');
      return json({ success:true,...state(context,id.data) },{headers});
    } catch (caught) {
      return failure(caught, correlationId);
    } finally { context.sqlite.close(); }
  }
  const copy = copySchema.safeParse(body);
  if (id.success && copy.success) {
    let context: Context | undefined;
    try {
      context = openPortalRepository(locals);
      context.repository.copyProjectOvertimeRules(context.principal, {
        projectId: id.data,
        sourceProjectId: copy.data.copyFromProjectId,
        effectiveFrom: copy.data.effectiveFrom,
      });
      return json({ success: true, ...state(context, id.data) }, { headers });
    } catch (caught) {
      return failure(caught, correlationId);
    } finally {
      context?.sqlite.close();
    }
  }
  const parsed = bodySchema.safeParse(body);
  if (!id.success || !parsed.success)
    return json({ success: false, message: 'Check the overtime fields.', correlationId }, { status: 400, headers });
  const input = parsed.data;
  let context: Context | undefined;
  try {
    context = openPortalRepository(locals);
    const before = state(context, id.data);
    const tail = before.policies.find((policy) => !policy.historical) ?? null;
    let clientOvertimeRateMinor: number | null = null;
    if (input.clientOvertimeMethod === 'fixed_rate') {
      const minor = parseMajorToMinor(input.clientOvertimeRate ?? '', before.currency);
      if (minor === null || minor <= 0n) throw new ValidationError('Client overtime rate must be more than 0');
      clientOvertimeRateMinor = Number(minor);
    }
    const daily = input.dailyLimitHours;
    const weekly = input.weeklyLimitHours;
    if (daily !== null && (daily < 1 || daily > 1440))
      throw new ValidationError('Daily overtime limit must be between 0:01 and 24 hours');
    context.repository.createProjectCommercialPolicy(context.principal, {
      projectId: id.data,
      effectiveFrom: input.effectiveFrom,
      overtimeEnabled: daily !== null,
      overtimeThresholdMinutes: daily,
      // Not on this card: kept from the current version (defaults as without a policy).
      travelClientBillable: tail?.travelClientBillable ?? true,
      customerSignoffRequired: tail?.customerSignoffRequired ?? false,
      weeklyThresholdMinutes: weekly,
      weekStartDay: input.weekStartDay,
      doubleTimeWeekdays: input.doubleTimeWeekdays,
      doubleTimeMultiplierBps: input.doubleTimeWeekdays.length ? input.doubleTimeMultiplier : null,
      clientOvertimeMethod: input.clientOvertimeMethod,
      clientOvertimeMultiplierBps:
        input.clientOvertimeMethod === 'multiplier' ? input.clientOvertimeMultiplier : null,
      clientOvertimeRateMinor,
      workerOvertimePay: input.workerOvertimePay,
      workerOvertimeMultiplierBps:
        input.workerOvertimePay === 'multiplier' ? input.workerOvertimeMultiplier : null,
    });
    return json({ success: true, ...state(context, id.data) }, { headers });
  } catch (caught) {
    return failure(caught, correlationId);
  } finally {
    context?.sqlite.close();
  }
};
