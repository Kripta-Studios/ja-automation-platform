import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Owner rule 2026-12-04: the app never sends an email by itself. Every email is
 * shown first (recipients, subject, text, attachments) and queued only after the
 * user presses "Send email"; the server refuses anything without that
 * confirmation and the preview's fingerprint.
 */
const queueInvoiceEmail = vi.fn();
const correctIssuedInvoice = vi.fn();
const createInvitation = vi.fn();
const ensureInvoiceRevisionPdf = vi.fn();
const close = vi.fn();

vi.mock('$lib/server/portal-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/server/portal-repository')>()),
  openPortalRepository: () => ({
    repository: { correctIssuedInvoice },
    v3: { createInvitation },
    principal: { userId: 'owner-1', role: 'owner_admin' },
    sqlite: { close },
  }),
}));
vi.mock('$lib/server/invoice-revision-pdf', () => ({ ensureInvoiceRevisionPdf }));
vi.mock('@ja/database', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ja/database')>()),
  queueInvoiceEmail,
}));

const { actions: invoiceActions } =
  await import('../../apps/portal/src/routes/app/billing/invoices/[id]/+page.server.ts');
const { billingActions } =
  await import('../../apps/portal/src/lib/server/actions/billing-actions.ts');
const { accessActions } =
  await import('../../apps/portal/src/lib/server/actions/access-actions.ts');

const invoiceId = '00000000-0000-4000-8000-000000000321';
const fingerprint = 'e'.repeat(64);

function event(form: Record<string, string>, params: Record<string, string>) {
  const body = new FormData();
  for (const [name, value] of Object.entries(form)) body.set(name, value);
  return {
    locals: {
      correlationId: 'no-autonomous-email',
      user: { id: 'owner-1', email: 'antonny.luty@j-aautomation.com', role: 'owner_admin' },
      session: { id: 'session-1' },
    },
    params,
    request: new Request('http://localhost/app/billing', { method: 'POST', body }),
    url: new URL('http://localhost/app/billing'),
  } as never;
}

beforeEach(() => {
  vi.resetAllMocks();
  queueInvoiceEmail.mockReturnValue({
    id: 'event-1',
    status: 'queued',
    recipient: 'b@example.test',
  });
  correctIssuedInvoice.mockReturnValue({ revisionNumber: 2, invoiceNumber: 'CP-1' });
  ensureInvoiceRevisionPdf.mockResolvedValue({ ready: true });
  createInvitation.mockReturnValue({ id: 'invite-1', token: 't'.repeat(43), expiresAt: '' });
});

describe('corrected invoices', () => {
  it('saving a correction with "send the corrected invoice" ticked queues no email', async () => {
    const result = (await invoiceActions.correctIssuedInvoice!(
      event(
        {
          field: 'dueDate',
          revision: '1',
          value: '2026-12-31',
          sendCorrected: 'on',
          recipient: 'billing@client.example',
        },
        { id: invoiceId },
      ),
    )) as Record<string, unknown>;
    expect(correctIssuedInvoice).toHaveBeenCalledOnce();
    expect(queueInvoiceEmail).not.toHaveBeenCalled();
    // The page only opens the email preview for this recipient.
    expect(result).toMatchObject({ previewEmail: 'billing@client.example', pdfReady: true });
    expect(result).not.toHaveProperty('email');
  });

  it('the invoice page forwards only the dialog confirmation, never an implicit one', async () => {
    await invoiceActions.emailInvoice!(
      event({ recipient: 'billing@client.example' }, { id: invoiceId }),
    );
    expect(queueInvoiceEmail).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), {
      invoiceId,
      recipient: 'billing@client.example',
      emailConfirmed: false,
      emailFingerprint: '',
    });
    await invoiceActions.emailInvoice!(
      event(
        {
          recipient: 'billing@client.example',
          emailConfirmed: 'true',
          emailFingerprint: fingerprint,
        },
        { id: invoiceId },
      ),
    );
    expect(queueInvoiceEmail).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), {
      invoiceId,
      recipient: 'billing@client.example',
      emailConfirmed: true,
      emailFingerprint: fingerprint,
    });
  });
});

describe('billing register email', () => {
  it('"Yes" alone is not a confirmation; the dialog fields are passed through as given', async () => {
    await billingActions.emailInvoice(
      event(
        { invoiceId, recipient: 'billing@client.example', emailChoice: 'yes' },
        { section: 'billing' },
      ),
    );
    expect(queueInvoiceEmail).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ emailConfirmed: false, emailFingerprint: '' }),
    );
    await billingActions.emailInvoice(
      event(
        {
          invoiceId,
          recipient: 'billing@client.example',
          emailChoice: 'yes',
          emailConfirmed: 'true',
          emailFingerprint: fingerprint,
        },
        { section: 'billing' },
      ),
    );
    expect(queueInvoiceEmail).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ emailConfirmed: true, emailFingerprint: fingerprint }),
    );
  });
});

describe('invitations', () => {
  it('passes the preview fingerprint so the repository can refuse an unconfirmed email', async () => {
    await accessActions.createInvitation(
      event(
        { email: 'new@example.test', role: 'worker', expiresInDays: '7', emailChoice: 'yes' },
        { section: 'projects' },
      ),
    );
    expect(createInvitation.mock.calls[0]![1]).toMatchObject({
      emailConfirmed: true,
      emailFingerprint: '',
    });
    await accessActions.createInvitation(
      event(
        { email: 'manual@example.test', role: 'worker', expiresInDays: '7', emailChoice: 'no' },
        { section: 'projects' },
      ),
    );
    expect(createInvitation.mock.calls[1]![1]).toMatchObject({ emailConfirmed: false });
  });
});

describe('outbox writers', () => {
  const root = process.cwd();
  const files = (directory: string): string[] =>
    readdirSync(directory).flatMap((name) => {
      const path = join(directory, name);
      if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : files(path);
      return /\.(ts|js|mjs|svelte)$/u.test(name) && !/\.test\./u.test(name) ? [path] : [];
    });

  it('only the confirmed paths can insert into the mail outbox', () => {
    const writers = ['packages/database/src', 'apps/portal/src', 'deployment/scripts']
      .flatMap((directory) => files(join(root, directory)))
      .filter((path) =>
        /INSERT\s+(?:OR\s+\w+\s+)?INTO\s+outbox_event/iu.test(readFileSync(path, 'utf8')),
      )
      .map((path) => relative(root, path))
      .sort();
    expect(writers).toEqual([
      'apps/portal/src/lib/server/public-form.ts',
      // 2026-12-08: owner/finance "Send project files", only after the confirmed preview fingerprint.
      'packages/database/src/domains/documents/project-documents-email.ts',
      'packages/database/src/domains/invoices/invoice-email.ts',
      // R5: the e-mail copy of a typed message to workers.
      'packages/database/src/domains/notifications/worker-message-repository.ts',
      'packages/database/src/v3-repository.ts',
    ]);
    // Each of them checks the accepted preview's fingerprint before inserting.
    expect(
      readFileSync(join(root, 'packages/database/src/domains/invoices/invoice-email.ts'), 'utf8'),
    ).toContain('assertEmailConfirmed(');
    expect(readFileSync(join(root, 'packages/database/src/v3-repository.ts'), 'utf8')).toContain(
      'assertEmailConfirmed(',
    );
    expect(
      readFileSync(
        join(root, 'packages/database/src/domains/notifications/worker-message-repository.ts'),
        'utf8',
      ),
    ).toContain('assertEmailBatchConfirmed(');
    expect(readFileSync(join(root, 'apps/portal/src/lib/server/public-form.ts'), 'utf8')).toContain(
      'emailPreviewFingerprint(preview) !== raw.emailFingerprint',
    );
  });
});
