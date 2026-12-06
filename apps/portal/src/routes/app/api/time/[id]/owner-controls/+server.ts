import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  BackOfficeChanges,
  ConflictError,
  OwnerTimeBlockedError,
  OwnerTimeControls,
  ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { externalIncomeBody, externalIncomeEdit } from '$lib/server/external-income-input';

/**
 * Owner/Finance controls on hours (owner request 2026-12-04, BBS Mexico; R2 plan 06):
 * - mark_external / revert_external: "Invoiced outside the system" (Owner, Finance)
 * - edit: Owner edits waiting, sent back or approved, not-invoiced hours in place
 * - edit_and_approve: Owner fixes waiting hours and approves them in one step (single entry)
 * - delete / reopen: the existing Owner record management, offered on the entry itself
 *   (through OwnerTimeControls.manageApprovedTime; a reopen ends an invoiced-outside mark)
 * `releaseDraft: true` (mark_external, edit, delete, reopen) is the consent to take the hours
 * off their draft invoice in the same transaction; without it the answer is 409
 * on_draft_invoice with the draft in `invoice` and `fix.action='release_draft'`.
 * - external_income: type, change or remove the amount invoiced outside on hours already
 *   marked (Owner, Finance; open point 26). mark_external takes it too, as `income`.
 * Every operation needs a reason and writes one audit event. Failures keep `message` and add a
 * stable `code` (block code, 'validation', 'forbidden' or 'error'), the blocking `invoice`
 * and the next step `fix` ({ action, href } with href relative to the portal base path).
 * `ensureAssignment: true` (edit, edit_and_approve; Owner) extends the person's assignment to
 * the new day in the same transaction; without it a day outside the assignment answers 409
 * no_assignment with `assignment` ({ personName, projectLabel, date }) for the notice.
 *
 * GET answers the panel data of one entry ({ status, record }) for the in-place edit sheet of
 * the project Hours tab (Owner, Finance).
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
const reason = z.string().trim().max(2000).default('');
const version = z.number().int().min(1);
const releaseDraft = z.boolean().optional();
const draftInvoiceId = id.optional();
/** Plan 06 §11: extend (or create) the assignment when the new day is outside it. */
const ensureAssignment = z.boolean().optional();
const clock = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u)
  .nullable();
const bodySchema = z.discriminatedUnion('operation', [
  z
    .object({
      operation: z.literal('mark_external'),
      version,
      reason,
      reference: z.string().trim().max(200).optional(),
      releaseDraft,
      draftInvoiceId,
      income: externalIncomeBody.optional(),
    })
    .strict(),
  z.object({ operation: z.literal('revert_external'), version, reason }).strict(),
  z.object({ operation: z.literal('external_income'), ...externalIncomeEdit }).strict(),
  z.object({ operation: z.literal('delete'), version, reason, releaseDraft, draftInvoiceId }).strict(),
  z.object({ operation: z.literal('reopen'), version, reason, releaseDraft, draftInvoiceId }).strict(),
  z
    .object({
      operation: z.literal('edit'),
      workerId: id.optional(),
      projectId: id.optional(),
      version,
      reason,
      workDate: z.iso.date(),
      category: z.string().min(1).max(40),
      minutes: z.number().int().min(1).max(1440),
      startTime: clock,
      endTime: clock,
      breakMinutes: z.number().int().min(0).max(1439).nullable(),
      summary: z.string().trim().max(5000),
      releaseDraft,
      draftInvoiceId,
      ensureAssignment,
    })
    .strict(),
  z
    .object({
      operation: z.literal('edit_and_approve'),
      workerId: id.optional(),
      projectId: id.optional(),
      version,
      reason,
      workDate: z.iso.date(),
      category: z.string().min(1).max(40),
      minutes: z.number().int().min(1).max(1440),
      startTime: clock,
      endTime: clock,
      breakMinutes: z.number().int().min(0).max(1439).nullable(),
      summary: z.string().trim().max(5000),
      ensureAssignment,
    })
    .strict(),
]);

export const POST: RequestHandler = async ({ locals, request, url, params }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session)
    return json({ success: false, correlationId }, { status: 401, headers });
  if (request.headers.get('origin') !== url.origin)
    return json(
      { success: false, code: 'forbidden', invoice: null, correlationId },
      { status: 403, headers },
    );
  const role = String(locals.user.role);
  if (!['owner_admin', 'finance_admin'].includes(role))
    return json(
      { success: false, code: 'forbidden', invoice: null, correlationId },
      { status: 403, headers },
    );
  const entry = id.safeParse(params.id);
  const text = await request.text();
  if (text.length > 10_000)
    return json({ success: false, correlationId }, { status: 413, headers });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(
      { success: false, code: 'validation', invoice: null, correlationId },
      { status: 400, headers },
    );
  }
  const parsed = bodySchema.safeParse(body);
  if (!entry.success || !parsed.success)
    return json(
      {
        success: false,
        message: 'Check the values and the reason.',
        code: 'validation',
        invoice: null,
        correlationId,
      },
      { status: 400, headers },
    );
  const input = parsed.data;
  // R5: the back office edits hours (never deletes, reopens or marks invoiced outside; the
  // server refuses those too). The capability is re-read from the database in BackOfficeChanges.
  const backOffice = role === 'finance_admin' && Boolean(locals.user.backOffice);
  if (
    role !== 'owner_admin' &&
    !['mark_external', 'revert_external', 'external_income'].includes(input.operation) &&
    !(backOffice && input.operation === 'edit' && input.workerId === undefined && input.projectId === undefined)
  )
    return json(
      { success: false, code: 'forbidden', invoice: null, correlationId },
      { status: 403, headers },
    );
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const repository = context.repository;
    const controls = new OwnerTimeControls(context.sqlite, {
      ensureAssignment: (principal, value) =>
        repository.ownerEnsureCoveringAssignment(principal, value),
    });
    let result: unknown;
    if (input.operation === 'mark_external')
      result = controls.markInvoicedExternally(context.principal, {
        timeEntryId: entry.data,
        version: input.version,
        reason: input.reason,
        reference: input.reference ?? null,
        releaseDraft: input.releaseDraft === true,
        draftInvoiceId: input.draftInvoiceId,
        income: input.income ?? null,
      });
    else if (input.operation === 'external_income')
      result = controls.setExternalIncome(context.principal, {
        timeEntryId: entry.data,
        reason: input.reason,
        income: input.income,
        incomeVersion: input.incomeVersion,
      });
    else if (input.operation === 'revert_external')
      result = controls.revertInvoicedExternally(context.principal, {
        timeEntryId: entry.data,
        version: input.version,
        reason: input.reason,
      });
    else if (input.operation === 'edit_and_approve') {
      const principal = context.principal;
      result = controls.editAndApprove(
        principal,
        {
          timeEntryId: entry.data,
          projectId: input.projectId,
          workerId: input.workerId,
          version: input.version,
          reason: input.reason,
          workDate: input.workDate,
          category: input.category,
          minutes: input.minutes,
          startTime: input.startTime,
          endTime: input.endTime,
          breakMinutes: input.breakMinutes,
          summary: input.summary,
          ensureAssignment: input.ensureAssignment === true,
        },
        (timeEntryId) => repository.operationalApproveTime(principal, timeEntryId, 'approved'),
      );
    } else if (input.operation === 'edit' && backOffice)
      // Not approved: saved in place with the reason. Approved: a proposal the owner approves
      // (switch on, default) or a direct change with an owner notice (switch off).
      result = new BackOfficeChanges(context.sqlite).editTime(context.principal, {
        timeEntryId: entry.data,
        version: input.version,
        reason: input.reason,
        workDate: input.workDate,
        category: input.category,
        minutes: input.minutes,
        startTime: input.startTime,
        endTime: input.endTime,
        breakMinutes: input.breakMinutes,
        summary: input.summary,
      });
    else if (input.operation === 'edit')
      result = controls.editApprovedTime(context.principal, {
        timeEntryId: entry.data,
        workerId: input.workerId,
        projectId: input.projectId,
        version: input.version,
        reason: input.reason,
        workDate: input.workDate,
        category: input.category,
        minutes: input.minutes,
        startTime: input.startTime,
        endTime: input.endTime,
        breakMinutes: input.breakMinutes,
        summary: input.summary,
        releaseDraft: input.releaseDraft === true,
        draftInvoiceId: input.draftInvoiceId,
        ensureAssignment: input.ensureAssignment === true,
      });
    else
      result = controls.manageApprovedTime(context.principal, {
        timeEntryId: entry.data,
        version: input.version,
        operation: input.operation,
        reason: input.reason,
        releaseDraft: input.releaseDraft === true,
        draftInvoiceId: input.draftInvoiceId,
      });
    return json({ success: true, operation: input.operation, result }, { headers });
  } catch (caught) {
    const status =
      caught instanceof AccessDeniedError
        ? 403
        : caught instanceof ConflictError
          ? 409
          : caught instanceof ValidationError
            ? 400
            : 500;
    if (status === 500)
      console.error('Owner time control failed', {
        correlationId,
        operation: input.operation,
        cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
      });
    const code =
      caught instanceof OwnerTimeBlockedError
        ? caught.block.code
        : status === 403
          ? 'forbidden'
          : status === 400
            ? 'validation'
            : status === 409
              ? /changed\. Reload before continuing/u.test((caught as Error).message)
                ? 'stale'
                : 'record_blocked'
              : 'error';
    return json(
      {
        success: false,
        message:
          status === 500
            ? 'The change could not be saved. Nothing changed.'
            : (caught as Error).message,
        code,
        invoice: caught instanceof OwnerTimeBlockedError ? caught.block.invoice : null,
        fix: caught instanceof OwnerTimeBlockedError ? caught.block.fix : null,
        assignment:
          caught instanceof OwnerTimeBlockedError ? (caught.block.assignment ?? null) : null,
        correlationId,
      },
      { status, headers },
    );
  } finally {
    context?.sqlite.close();
  }
};

/** The entry's panel data for the project tab's edit sheet (same DTO as the entry page). */
export const GET: RequestHandler = async ({ locals, params }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session)
    return json({ success: false, correlationId }, { status: 401, headers });
  if (!['owner_admin', 'finance_admin'].includes(String(locals.user.role)))
    return json({ success: false, code: 'forbidden', correlationId }, { status: 403, headers });
  const entry = id.safeParse(params.id);
  if (!entry.success)
    return json({ success: false, code: 'validation', correlationId }, { status: 400, headers });
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const status = new OwnerTimeControls(context.sqlite).status(context.principal, entry.data);
    const row = context.sqlite
      .prepare(
        `SELECT id,version,project_id,worker_id,approval_state,work_date,category,minutes,start_time,end_time,
                break_minutes,activity_summary FROM time_entry WHERE id=?`,
      )
      .get(entry.data) as Record<string, string | number | null> | undefined;
    if (!row)
      return json({ success: false, code: 'not_found', correlationId }, { status: 404, headers });
    return json(
      {
        success: true,
        status,
        record: {
          id: String(row.id),
          worker_id: String(row.worker_id),
          project_id: String(row.project_id),
          version: Number(row.version),
          approval_state: String(row.approval_state),
          work_date: String(row.work_date),
          category: String(row.category),
          minutes: Number(row.minutes),
          start_time: row.start_time ? String(row.start_time) : null,
          end_time: row.end_time ? String(row.end_time) : null,
          break_minutes: row.break_minutes == null ? null : Number(row.break_minutes),
          activity_summary: String(row.activity_summary ?? ''),
        },
      },
      { headers },
    );
  } catch (caught) {
    const status =
      caught instanceof AccessDeniedError ? 403 : caught instanceof ValidationError ? 404 : 500;
    if (status === 500)
      console.error('Owner time panel unavailable', {
        correlationId,
        cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
      });
    return json({ success: false, code: status === 403 ? 'forbidden' : status === 404 ? 'not_found' : 'error', correlationId }, { status, headers });
  } finally {
    context?.sqlite.close();
  }
};
