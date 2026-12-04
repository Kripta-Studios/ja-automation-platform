import { randomUUID } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  ConflictError,
  OwnerTimeBlockedError,
  OwnerTimeControls,
  ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';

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
 * Every operation needs a reason and writes one audit event. Failures keep `message` and add a
 * stable `code` (block code, 'validation', 'forbidden' or 'error'), the blocking `invoice`
 * and the next step `fix` ({ action, href } with href relative to the portal base path).
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
const reason = z.string().trim().min(3).max(2000);
const version = z.number().int().min(1);
const releaseDraft = z.boolean().optional();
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
    })
    .strict(),
  z.object({ operation: z.literal('revert_external'), version, reason }).strict(),
  z.object({ operation: z.literal('delete'), version, reason, releaseDraft }).strict(),
  z.object({ operation: z.literal('reopen'), version, reason, releaseDraft }).strict(),
  z
    .object({
      operation: z.literal('edit'),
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
    })
    .strict(),
  z
    .object({
      operation: z.literal('edit_and_approve'),
      version,
      reason,
      workDate: z.iso.date(),
      category: z.string().min(1).max(40),
      minutes: z.number().int().min(1).max(1440),
      startTime: clock,
      endTime: clock,
      breakMinutes: z.number().int().min(0).max(1439).nullable(),
      summary: z.string().trim().max(5000),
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
  if (role !== 'owner_admin' && !['mark_external', 'revert_external'].includes(input.operation))
    return json(
      { success: false, code: 'forbidden', invoice: null, correlationId },
      { status: 403, headers },
    );
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const controls = new OwnerTimeControls(context.sqlite);
    let result: unknown;
    if (input.operation === 'mark_external')
      result = controls.markInvoicedExternally(context.principal, {
        timeEntryId: entry.data,
        version: input.version,
        reason: input.reason,
        reference: input.reference ?? null,
        releaseDraft: input.releaseDraft === true,
      });
    else if (input.operation === 'revert_external')
      result = controls.revertInvoicedExternally(context.principal, {
        timeEntryId: entry.data,
        version: input.version,
        reason: input.reason,
      });
    else if (input.operation === 'edit_and_approve') {
      const principal = context.principal;
      const repository = context.repository;
      result = controls.editAndApprove(
        principal,
        {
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
        },
        (timeEntryId) => repository.operationalApproveTime(principal, timeEntryId, 'approved'),
      );
    } else if (input.operation === 'edit')
      result = controls.editApprovedTime(context.principal, {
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
        releaseDraft: input.releaseDraft === true,
      });
    else
      result = controls.manageApprovedTime(context.principal, {
        timeEntryId: entry.data,
        version: input.version,
        operation: input.operation,
        reason: input.reason,
        releaseDraft: input.releaseDraft === true,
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
        correlationId,
      },
      { status, headers },
    );
  } finally {
    context?.sqlite.close();
  }
};
