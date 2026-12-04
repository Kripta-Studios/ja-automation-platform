import { randomUUID } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  ConflictError,
  EmailConfirmationError,
  EmailConfirmationRequiredError,
  ValidationError,
} from '@ja/database';

/**
 * Shared conventions of the R5 message routes (same as api/time/[id]/owner-controls):
 * session, same-origin (CSRF), JSON body of bounded size, typed errors -> 400/403/404/409.
 */
export const headers = {
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u);
export const messageIdSchema = id;

export const messageInputSchema = z
  .object({
    requestId: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/u),
    recipients: z.array(id).min(1).max(50),
    projectId: id.nullable().optional(),
    topic: z.enum(['hours', 'expenses', 'daily_report', 'other']),
    dateFrom: z.iso.date().nullable().optional(),
    dateTo: z.iso.date().nullable().optional(),
    body: z.string().max(4000).nullable().optional(),
    emailCopy: z.boolean().optional(),
    emailLocale: z.enum(['en', 'es', 'pt']).optional(),
    /** Set only by the confirmation dialog, after the user accepted the shown e-mail. */
    emailConfirmed: z.boolean().optional(),
    emailFingerprint: z
      .string()
      .regex(/^[a-f0-9]{64}$/u)
      .optional(),
  })
  .strict();

export type GuardResult = { ok: true; correlationId: string } | { ok: false; response: Response };

export function guardRequest(
  locals: App.Locals,
  request: Request,
  url: URL,
  options: { mutation: boolean },
): GuardResult {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session)
    return {
      ok: false,
      response: json({ success: false, correlationId }, { status: 401, headers }),
    };
  if (options.mutation && request.headers.get('origin') !== url.origin)
    return {
      ok: false,
      response: json({ success: false, correlationId }, { status: 403, headers }),
    };
  return { ok: true, correlationId };
}

export async function readJson(request: Request, limit = 10_000): Promise<unknown | Response> {
  const text = await request.text();
  if (text.length > limit) return json({ success: false }, { status: 413, headers });
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return json({ success: false }, { status: 400, headers });
  }
}

export function failure(caught: unknown, correlationId: string, label: string): Response {
  const code = (caught as { code?: unknown })?.code;
  const status =
    caught instanceof AccessDeniedError
      ? 403
      : caught instanceof ValidationError && (caught as Error).message === 'Message not found'
        ? 404
        : caught instanceof EmailConfirmationRequiredError ||
          caught instanceof EmailConfirmationError ||
          caught instanceof ConflictError
          ? 409
          : caught instanceof ValidationError
            ? 400
            : 500;
  if (status === 500)
    console.error(`${label} failed`, {
      correlationId,
      cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
    });
  return json(
    {
      success: false,
      ...(typeof code === 'string' ? { code } : {}),
      message: status === 500 ? 'Nothing was sent. Try again.' : (caught as Error).message,
      correlationId,
    },
    { status, headers },
  );
}
