import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openPortalRepository } from '../../apps/portal/src/lib/server/portal-repository';
import { POST } from '../../apps/portal/src/routes/app/api/time/owner-controls/batch/+server';

vi.mock('../../apps/portal/src/lib/server/portal-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../apps/portal/src/lib/server/portal-repository')>()),
  openPortalRepository: vi.fn(() => {
    throw new Error('the guards must answer before the repository is opened');
  }),
}));

afterEach(() => vi.clearAllMocks());

const batchSource = readFileSync(
  new URL(
    '../../apps/portal/src/routes/app/api/time/owner-controls/batch/+server.ts',
    import.meta.url,
  ),
  'utf8',
);
const singleSource = readFileSync(
  new URL(
    '../../apps/portal/src/routes/app/api/time/[id]/owner-controls/+server.ts',
    import.meta.url,
  ),
  'utf8',
);

const origin = 'https://portal.example.test';
const valid = {
  operation: 'mark_external',
  reason: 'Invoiced to the client outside the platform',
  reference: 'EXT-1',
  items: [{ id: 'time-1', version: 2 }],
};

async function call(
  body: unknown,
  options: { role?: string | null; origin?: string; raw?: string } = {},
): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
  const role = options.role === undefined ? 'owner_admin' : options.role;
  const request = new Request(`${origin}/app/api/time/owner-controls/batch`, {
    method: 'POST',
    headers: { origin: options.origin ?? origin, 'content-type': 'application/json' },
    body: options.raw ?? JSON.stringify(body),
  });
  const response = await (POST as unknown as (event: unknown) => Promise<Response>)({
    request,
    url: new URL(request.url),
    params: {},
    locals: {
      correlationId: 'corr-1',
      user: role ? { id: 'user-1', role } : null,
      session: role ? { id: 'session-1' } : null,
    },
  });
  return { status: response.status, body: await response.json(), headers: response.headers };
}

describe('POST /app/api/time/owner-controls/batch guards', () => {
  it('requires a session, the same origin and an Owner/Finance role, with no-store responses', async () => {
    const anonymous = await call(valid, { role: null });
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get('cache-control')).toBe('private, no-store');
    const crossSite = await call(valid, { origin: 'https://evil.example.test' });
    expect(crossSite).toMatchObject({ status: 403, body: { success: false, code: 'forbidden' } });
    for (const role of ['project_manager', 'worker', 'auditor_read_only'])
      expect((await call(valid, { role })).status).toBe(403);
    expect(openPortalRepository).not.toHaveBeenCalled();
  });

  it('caps the body at 64 000 characters and rejects unknown keys and misplaced references', async () => {
    expect((await call(null, { raw: 'x'.repeat(64_001) })).status).toBe(413);
    expect((await call(null, { raw: '{not json' })).status).toBe(400);
    const rejected = [
      { ...valid, extra: true },
      { ...valid, items: [{ id: 'time-1', version: 2, minutes: 60 }] },
      { ...valid, operation: 'revert_external' },
      { ...valid, operation: 'edit' },
      { ...valid, reason: 'x'.repeat(2001) },
      { ...valid, items: [] },
      { ...valid, items: [{ id: '../etc', version: 1 }] },
      { ...valid, items: [{ id: 'time-1', version: 0 }] },
    ];
    for (const body of rejected) {
      const response = await call(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(response.body).toMatchObject({ success: false, code: 'validation' });
    }
    expect(openPortalRepository).not.toHaveBeenCalled();
  });

  it('limits Finance to invoiced outside and its undo', async () => {
    const { reference: _reference, ...withoutReference } = valid;
    for (const operation of ['delete', 'reopen'])
      expect(
        (await call({ ...withoutReference, operation }, { role: 'finance_admin' })).status,
      ).toBe(403);
    expect(openPortalRepository).not.toHaveBeenCalled();
  });

  it('keeps the source contract: strict schema, origin check, role allowlist, cap, no-store, BATCH_BLOCKED', () => {
    expect(batchSource).toContain('.strict()');
    expect(batchSource).toContain('z.object({ id, version: z.number().int().min(1), draftInvoiceId: id.nullable().optional() }).strict()');
    expect(batchSource).toContain("request.headers.get('origin') !== url.origin");
    expect(batchSource).toContain("['owner_admin', 'finance_admin'].includes(role)");
    expect(batchSource).toContain("['mark_external', 'revert_external'].includes(input.operation)");
    expect(batchSource).toContain('const BODY_LIMIT = 64_000;');
    expect(batchSource).toContain("'cache-control': 'private, no-store'");
    expect(batchSource).toContain("code: 'BATCH_BLOCKED'");
    expect(batchSource).toContain('applyBatch(context.principal');
    expect(batchSource).toContain('context?.sqlite.close()');
  });

  it('routes single-entry delete/reopen through manageApprovedTime and returns codes', () => {
    expect(singleSource).toContain('controls.manageApprovedTime(context.principal');
    expect(singleSource).not.toContain('new OwnerRecordManagement(');
    expect(singleSource).toContain('caught.block.code');
    expect(singleSource).toContain('caught.block.invoice');
  });
});
