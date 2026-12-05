import { expect, it, vi } from 'vitest';
import { POST } from '../../apps/portal/src/routes/app/api/billing/quick-invoice/+server';

const mocks = vi.hoisted(() => ({
  createContact: vi.fn(() => ({ id: 'contact-once' })),
  close: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('$lib/server/portal-repository', () => ({
  openPortalRepository: () => ({
    sqlite: { prepare: () => ({ get: () => ({ client_id: 'client' }) }), close: mocks.close },
    principal: { role: 'owner_admin' },
    repository: { createClientContact: mocks.createContact },
  }),
}));
vi.mock('$lib/server/billing-preview-transaction', async (importActual) => ({
  ...(await importActual<typeof import('../../apps/portal/src/lib/server/billing-preview-transaction')>()),
  runBillingPreview: mocks.refresh,
}));

it('confirms the saved contact once even when the subsequent quote fails', async () => {
  mocks.refresh.mockRejectedValueOnce(new Error('preview unavailable'));
  const url = new URL('http://localhost/app/api/billing/quick-invoice');
  const response = await POST({
    locals: { user: { id: 'owner' }, session: { id: 'session' } }, url,
    request: new Request(url, {
      method: 'POST', headers: { origin: url.origin, 'content-type': 'application/json' },
      body: JSON.stringify({
        operation: 'addContact', projectId: 'project', periodStart: '2026-11-01',
        periodEnd: '2026-11-30', name: 'Billing contact', email: 'billing@example.test',
      }),
    }),
  } as never);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    success: true, result: { id: 'contact-once' }, refreshRequired: true,
  });
  expect(mocks.createContact).toHaveBeenCalledTimes(1);
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
  expect(mocks.close).toHaveBeenCalledOnce();
});
