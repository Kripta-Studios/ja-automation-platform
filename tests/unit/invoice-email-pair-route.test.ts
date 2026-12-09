import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * GET/POST /app/api/invoices/email-pair: the pair review passes the person's file choice for
 * both invoices to the database exactly (docsChosen=1 with empty lists = the PDFs only), and
 * the send posts both lists. Database calls are mocked; the database rules have their own
 * integration tests (invoice-billed-documents.test.ts).
 */
const state = vi.hoisted(() => ({
  preview: vi.fn(),
  queue: vi.fn(),
  list: vi.fn(),
  close: vi.fn(),
}));

vi.mock('@ja/database', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ja/database')>()),
  previewInvoiceEmailPair: state.preview,
  queueInvoiceEmailPair: state.queue,
  listInvoiceAttachableDocuments: state.list,
}));
vi.mock('$lib/server/portal-repository', () => ({
  openPortalRepository: () => ({
    sqlite: { close: state.close },
    principal: { role: 'owner_admin', userId: 'owner-1', sessionId: 'session-1' },
  }),
}));

const { GET, POST } = await import('../../apps/portal/src/routes/app/api/invoices/email-pair/+server');

const A = 'invoice-hours';
const B = 'invoice-expenses';
const locals = {
  correlationId: 'pair-route',
  user: { id: 'owner-1', role: 'owner_admin' },
  session: { id: 'session-1' },
};
const get = (query: string) =>
  GET({ locals, url: new URL(`http://localhost/app/api/invoices/email-pair?${query}`) } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  state.preview.mockReturnValue([{ invoiceId: A }, { invoiceId: B }]);
  state.queue.mockReturnValue([]);
  state.list.mockReturnValue({
    documents: [],
    defaultDocumentIds: [],
    attachBilledDocuments: true,
    receiptsSummary: { count: 0, inPdf: true },
    limits: { maxCount: 20, maxBytes: 1, messageMaxBytes: 1 },
  });
});

describe('email-pair route', () => {
  it('first load: no choice, the server defaults (pair rule) apply', async () => {
    const response = await get(`id=${A}&id=${B}`);
    expect(response.status).toBe(200);
    expect(state.preview.mock.calls[0]![2]).toEqual([A, B]);
    expect(state.preview.mock.calls[0]![3]).toEqual([]);
    // Each list is built with the other invoice as the pair.
    expect(state.list.mock.calls.map((call) => [call[2], call[3]])).toEqual([
      [A, { pairedInvoiceId: B }],
      [B, { pairedInvoiceId: A }],
    ]);
  });

  it('docsChosen=1 with nothing ticked: both e-mails get an explicit empty list', async () => {
    await get(`id=${A}&id=${B}&docsChosen=1`);
    expect(state.preview.mock.calls[0]![3]).toEqual([
      { documentIds: [], sensitiveConfirmedIds: [] },
      { documentIds: [], sensitiveConfirmedIds: [] },
    ]);
  });

  it('docsChosen=1 with files: each invoice gets its own list', async () => {
    await get(`id=${A}&id=${B}&docsChosen=1&doc1=report-1&sensitiveOk1=report-1`);
    expect(state.preview.mock.calls[0]![3]).toEqual([
      { documentIds: [], sensitiveConfirmedIds: [] },
      { documentIds: ['report-1'], sensitiveConfirmedIds: ['report-1'] },
    ]);
  });

  it('the send passes both explicit lists (empty ones included) to the database', async () => {
    const body = {
      emailConfirmed: true,
      invoices: [
        { invoiceId: A, fingerprint: 'a'.repeat(64), documentIds: [], sensitiveConfirmedIds: [] },
        { invoiceId: B, fingerprint: 'b'.repeat(64), documentIds: ['report-1'], sensitiveConfirmedIds: [] },
      ],
    };
    const request = new Request('http://localhost/app/api/invoices/email-pair', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const response = (await POST({ locals, request, url: new URL(request.url) } as never)) as Response;
    expect(response.status).toBe(200);
    expect(state.queue.mock.calls[0]![2]).toEqual(body);
  });

  it('already sent / unclear: 409 with the code and addresses; "Send again" posts its nonce', async () => {
    const { InvoiceEmailPairResendError } = await import('@ja/database');
    const post = (body: unknown) => {
      const request = new Request('http://localhost/app/api/invoices/email-pair', {
        method: 'POST',
        headers: { origin: 'http://localhost', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return POST({ locals, request, url: new URL(request.url) } as never) as Promise<Response>;
    };
    const invoices = [
      { invoiceId: A, fingerprint: 'a'.repeat(64) },
      { invoiceId: B, fingerprint: 'b'.repeat(64) },
    ];
    state.queue.mockImplementationOnce(() => {
      throw new InvoiceEmailPairResendError('unclear', ['client@example.test']);
    });
    const refused = await post({ emailConfirmed: true, invoices });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      success: false,
      code: 'INVOICE_EMAIL_PAIR_UNCLEAR',
      reason: 'unclear',
      reusedTo: ['client@example.test'],
    });
    const nonce = 'n'.repeat(24);
    expect((await post({ emailConfirmed: true, invoices, resendNonce: nonce })).status).toBe(200);
    expect(state.queue.mock.calls[1]![2]).toMatchObject({ resendNonce: nonce });
    expect((await post({ emailConfirmed: true, invoices, resendNonce: 'short' })).status).toBe(400);
  });

  it('a send without the confirmation is refused before the database', async () => {
    const request = new Request('http://localhost/app/api/invoices/email-pair', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: JSON.stringify({ invoices: [] }),
    });
    const response = (await POST({ locals, request, url: new URL(request.url) } as never)) as Response;
    expect(response.status).toBe(400);
    expect(state.queue).not.toHaveBeenCalled();
  });
});
