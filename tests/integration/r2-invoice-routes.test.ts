import { describe, expect, it } from 'vitest';
import * as list from '../../apps/portal/src/routes/app/api/invoices/+server.ts';
import * as cancel from '../../apps/portal/src/routes/app/api/invoices/[id]/cancel-and-replace/+server.ts';
import * as deleteForGood from '../../apps/portal/src/routes/app/api/invoices/[id]/delete-for-good/+server.ts';
import * as fix from '../../apps/portal/src/routes/app/api/invoices/[id]/fix/+server.ts';
import * as presentation from '../../apps/portal/src/routes/app/api/invoices/[id]/draft-presentation/+server.ts';
import * as send from '../../apps/portal/src/routes/app/api/invoices/[id]/send/+server.ts';
import * as addContact from '../../apps/portal/src/routes/app/api/invoices/[id]/contacts/+server.ts';
import * as contacts from '../../apps/portal/src/routes/app/api/invoices/contacts/+server.ts';
import * as contact from '../../apps/portal/src/routes/app/api/invoices/contacts/[contactId]/+server.ts';

// R2 invoice lifecycle routes: session, role, origin and body checks answer before any
// database work (plan 16 section 7: every new route per role, and with no session).
const origin = 'https://portal.example';
type Handler = (event: never) => Response | Promise<Response>;

function event(role: string | null, init: { method?: string; body?: unknown; origin?: string; search?: string } = {}) {
  const url = new URL(`${origin}/app/api/invoices/inv-1${init.search ?? ''}`);
  const request = new Request(url, {
    method: init.method ?? 'GET',
    headers: { origin: init.origin ?? origin, 'content-type': 'application/json' },
    ...(init.method && init.method !== 'GET' ? { body: JSON.stringify(init.body ?? {}) } : {}),
  });
  return {
    url,
    request,
    params: { id: 'inv-1', contactId: 'contact-1' },
    locals: {
      correlationId: 'test-correlation',
      user: role ? { id: 'u1', name: 'U', email: 'u@example.test', role } : null,
      session: role ? { id: 's1', userId: 'u1', expiresAt: new Date(Date.now() + 60_000) } : null,
    },
  } as never;
}

const writes: Array<[string, Handler, string[]]> = [
  ['cancel-and-replace POST', cancel.POST as Handler, ['owner_admin', 'finance_admin']],
  ['delete-for-good POST', deleteForGood.POST as Handler, ['owner_admin']],
  ['fix POST', fix.POST as Handler, ['owner_admin']],
  ['draft-presentation PATCH', presentation.PATCH as Handler, ['owner_admin', 'finance_admin']],
  ['send POST', send.POST as Handler, ['owner_admin', 'finance_admin']],
  ['contacts POST', addContact.POST as Handler, ['owner_admin', 'finance_admin']],
  ['contact archive POST', contact.POST as Handler, ['owner_admin', 'finance_admin']],
];
const reads: Array<[string, Handler, string[]]> = [
  ['list GET', list.GET as Handler, ['owner_admin', 'finance_admin', 'auditor_read_only']],
  ['cancel preview GET', cancel.GET as Handler, ['owner_admin', 'finance_admin']],
  ['delete-for-good GET', deleteForGood.GET as Handler, ['owner_admin']],
  ['send form GET', send.GET as Handler, ['owner_admin', 'finance_admin']],
  ['contacts GET', contacts.GET as Handler, ['owner_admin', 'finance_admin']],
];
const roles = [
  'owner_admin',
  'finance_admin',
  'project_manager',
  'worker',
  'crew_leader',
  'supplier_user',
  'auditor_read_only',
];

describe('R2 invoice routes refuse before touching the database', () => {
  it.each(writes)('%s: 401 without session, 403 for other roles and cross-origin, 400 for a bad body', async (_name, handler, allowed) => {
    expect((await handler(event(null, { method: 'POST' }))).status).toBe(401);
    for (const role of roles.filter((candidate) => !allowed.includes(candidate)))
      expect((await handler(event(role, { method: 'POST', body: {} }))).status).toBe(403);
    expect((await handler(event(allowed[0]!, { method: 'POST', body: {}, origin: 'https://evil.example' }))).status).toBe(403);
    const bad = await handler(event(allowed[0]!, { method: 'POST', body: { unexpected: true } }));
    expect(bad.status).toBe(400);
    expect(bad.headers.get('cache-control')).toBe('private, no-store');
  });

  it.each(reads)('%s: 401 without session and 403 for other roles', async (_name, handler, allowed) => {
    expect((await handler(event(null))).status).toBe(401);
    for (const role of roles.filter((candidate) => !allowed.includes(candidate)))
      expect((await handler(event(role))).status).toBe(403);
  });
});
