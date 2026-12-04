import { randomUUID } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AccessDeniedError,
  ConflictError,
  InvoiceLifecycleBlockedError,
  V3AccessDeniedError,
  V3ConflictError,
  V3ValidationError,
  ValidationError,
} from '@ja/database';
import { openPortalRepository } from '$lib/server/portal-repository';

/**
 * Shared HTTP shape of the R2 invoice lifecycle routes (not a route: no "+" prefix).
 * 401 no session, 403 wrong role / cross-origin write, 413 body too large, 400 invalid input,
 * 409 conflict ({ code, fix } when the refusal has a fix button), 500 with a correlation id.
 */
export const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
export const idSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,199}$/u);
export const FINANCE_ROLES = ['owner_admin', 'finance_admin'] as const;
export const OWNER_ROLES = ['owner_admin'] as const;
export const CLIENT_ADMIN_ROLES = ['owner_admin', 'finance_admin'] as const;

type Locals = App.Locals;
export type LifecycleContext = ReturnType<typeof openPortalRepository>;

export function deny(status: 401 | 403 | 404 | 413 | 400, correlationId: string, message?: string) {
  return json({ success: false, ...(message ? { message } : {}), correlationId }, { status, headers });
}

/** Session, role and (for writes) same-origin checks. Returns a response when refused. */
export function gate(
  locals: Locals,
  roles: readonly string[],
  write: { request: Request; url: URL } | null,
): { correlationId: string; refused: Response | null } {
  const correlationId = locals.correlationId || randomUUID();
  if (!locals.user || !locals.session) return { correlationId, refused: deny(401, correlationId) };
  if (write && write.request.headers.get('origin') !== write.url.origin)
    return { correlationId, refused: deny(403, correlationId) };
  if (!roles.includes(String(locals.user.role ?? ''))) return { correlationId, refused: deny(403, correlationId) };
  return { correlationId, refused: null };
}

export async function readJson(request: Request, limit: number): Promise<{ ok: true; body: unknown } | { ok: false; status: 400 | 413 }> {
  const text = await request.text();
  if (text.length > limit) return { ok: false, status: 413 };
  try {
    return { ok: true, body: text ? JSON.parse(text) : {} };
  } catch {
    return { ok: false, status: 400 };
  }
}

export function failure(caught: unknown, correlationId: string, label: string, fallback: string) {
  if (caught instanceof InvoiceLifecycleBlockedError)
    return json(
      { success: false, code: caught.code, message: caught.message, fix: caught.fix, correlationId },
      { status: 409, headers },
    );
  const status =
    caught instanceof AccessDeniedError || caught instanceof V3AccessDeniedError
      ? 403
      : caught instanceof ConflictError || caught instanceof V3ConflictError
        ? 409
        : caught instanceof ValidationError || caught instanceof V3ValidationError
          ? 400
          : 500;
  if (status === 500)
    console.error(`${label} failed`, {
      correlationId,
      cause: caught instanceof Error ? { name: caught.name, message: caught.message } : 'unknown',
    });
  return json(
    { success: false, message: status === 500 ? fallback : (caught as Error).message, correlationId },
    { status, headers },
  );
}

/** Opens the repository, runs the work, maps errors, always closes the database. */
export async function withContext(
  locals: Locals,
  correlationId: string,
  label: string,
  fallback: string,
  work: (context: LifecycleContext) => Response | Promise<Response>,
): Promise<Response> {
  let context: LifecycleContext | undefined;
  try {
    context = openPortalRepository(locals);
    return await work(context);
  } catch (caught) {
    return failure(caught, correlationId, label, fallback);
  } finally {
    context?.sqlite.close();
  }
}
