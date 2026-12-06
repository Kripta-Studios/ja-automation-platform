import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { json, type RequestHandler } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  ConflictError,
  OwnerTestDataPurge,
  ValidationError,
  type TestDataTarget,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';
import { privateArtifactRoot } from '$lib/server/private-artifact-access';

/**
 * Owner-only deletion of records created to try the portal (owner decision 2026-12-02).
 * GET returns exactly what would be deleted; POST deletes it when the Owner confirms that
 * same list (fingerprint), gives a reason and types the confirmation word.
 */
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
const targetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('invoice'), id, includeSources: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal('expense'), id }).strict(),
  z.object({ kind: z.literal('time_entry'), id }).strict(),
  z.object({ kind: z.literal('reimbursement'), expenseId: id }).strict(),
  z.object({ kind: z.literal('settlement'), id }).strict(),
]);
const purgeSchema = z
  .object({
    target: targetSchema,
    reason: z.string().trim().max(2000).default(''),
    confirmation: z.string().trim().min(1).max(200),
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/u),
  })
  .strict();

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
    console.error('Owner test data deletion failed', {
      correlationId,
      cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
    });
  return json(
    {
      success: false,
      message: status === 500 ? 'The deletion could not be completed. Nothing was deleted.' : (caught as Error).message,
      correlationId,
    },
    { status, headers },
  );
}

export const GET: RequestHandler = ({ locals, url }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return json({ success: false, correlationId }, { status: 401, headers });
  if (locals.user.role !== 'owner_admin') return json({ success: false, correlationId }, { status: 403, headers });
  const kind = url.searchParams.get('kind');
  const raw =
    kind === 'reimbursement'
      ? { kind, expenseId: url.searchParams.get('id') }
      : kind === 'invoice'
        ? { kind, id: url.searchParams.get('id'), includeSources: url.searchParams.get('includeSources') === '1' }
        : { kind, id: url.searchParams.get('id') };
  const target = targetSchema.safeParse(raw);
  if (!target.success) return json({ success: false, correlationId }, { status: 400, headers });
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const plan = new OwnerTestDataPurge(context.sqlite).preview(context.principal, target.data as TestDataTarget);
    return json({ success: true, plan }, { headers });
  } catch (caught) {
    return failure(caught, correlationId);
  } finally {
    context?.sqlite.close();
  }
};

export const POST: RequestHandler = async ({ locals, request, url }) => {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return json({ success: false, correlationId }, { status: 401, headers });
  if (request.headers.get('origin') !== url.origin)
    return json({ success: false, correlationId }, { status: 403, headers });
  if (locals.user.role !== 'owner_admin') return json({ success: false, correlationId }, { status: 403, headers });
  const text = await request.text();
  if (text.length > 20_000) return json({ success: false, correlationId }, { status: 413, headers });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ success: false, correlationId }, { status: 400, headers });
  }
  const parsed = purgeSchema.safeParse(body);
  if (!parsed.success) return json({ success: false, correlationId }, { status: 400, headers });
  let context: ReturnType<typeof openPortalRepository> | undefined;
  try {
    context = openPortalRepository(locals);
    const result = new OwnerTestDataPurge(context.sqlite).purge(context.principal, parsed.data.target as TestDataTarget, {
      reason: parsed.data.reason,
      confirmation: parsed.data.confirmation,
      fingerprint: parsed.data.fingerprint,
    });
    // Stored PDFs and receipts go once the records are gone (never outside the file root).
    const root = privateArtifactRoot();
    let filesRemoved = 0;
    for (const key of result.storageKeys) {
      const path = resolve(root, key);
      if (!path.startsWith(root + sep)) continue;
      try {
        rmSync(path, { force: true });
        filesRemoved += 1;
      } catch {
        /* a missing or locked file does not undo the deletion */
      }
    }
    return json({ success: true, plan: result.plan, filesRemoved }, { headers });
  } catch (caught) {
    return failure(caught, correlationId);
  } finally {
    context?.sqlite.close();
  }
};
