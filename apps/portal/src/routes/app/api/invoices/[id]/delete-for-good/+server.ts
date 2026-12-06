import { rmSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { deleteForGoodPreview, deleteInvoiceForGood } from '@ja/database';
import { privateArtifactRoot } from '$lib/server/private-artifact-access';
import { OWNER_ROLES, deny, gate, headers, idSchema, readJson, withContext } from '../../lifecycle-http';

/**
 * More > "Delete for good" (plan 04, 13.4). Owner only.
 * Draft / approved: the existing draft discard ("Delete draft").
 * Issued: the existing Owner purge (plan, fingerprint, typed number, reason, audit), not widened.
 * GET returns the plan; POST deletes exactly that plan and removes its stored files.
 */
const bodySchema = z
  .object({
    reason: z.string().trim().max(2000).optional(),
    expectedVersion: z.number().int().min(1).optional(),
    confirmation: z.string().trim().min(1).max(200).optional(),
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/u).optional(),
    includeSources: z.boolean().optional(),
  })
  .strict();

export const GET: RequestHandler = ({ locals, params, url }) => {
  const { correlationId, refused } = gate(locals, OWNER_ROLES, null);
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  if (!invoiceId.success) return deny(400, correlationId);
  const includeSources = url.searchParams.get('includeSources') === '1';
  return withContext(locals, correlationId, 'Delete for good preview', 'The invoice could not be read.', (context) =>
    json(
      { success: true, preview: deleteForGoodPreview(context.sqlite, context.principal, invoiceId.data, { includeSources }) },
      { headers },
    ),
  );
};

export const POST: RequestHandler = async ({ locals, params, request, url }) => {
  const { correlationId, refused } = gate(locals, OWNER_ROLES, { request, url });
  if (refused) return refused;
  const invoiceId = idSchema.safeParse(params.id);
  const read = await readJson(request, 10_000);
  if (!read.ok) return deny(read.status, correlationId);
  const parsed = bodySchema.safeParse(read.body);
  if (!invoiceId.success || !parsed.success) return deny(400, correlationId, 'Check the reason and the typed number.');
  return withContext(
    locals,
    correlationId,
    'Delete for good',
    'The deletion could not be completed. Nothing was deleted.',
    (context) => {
      const result = deleteInvoiceForGood(context.sqlite, context.principal, invoiceId.data, parsed.data);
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
      return json(
        {
          success: true,
          mode: result.mode,
          invoiceId: result.invoiceId,
          ...(result.mode === 'purge' ? { plan: result.plan } : {}),
          filesRemoved,
        },
        { headers },
      );
    },
  );
};
