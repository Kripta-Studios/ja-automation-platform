import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AccessDeniedError,
  BackOfficeAccess,
  ConflictError,
  EmailConfirmationError,
  emailPreviewFingerprint,
  ValidationError,
  WorkerMessageRepository,
  hasEmailConsent,
  quarantineUnconfirmedEmail,
  type WorkerMessageInput,
} from '@ja/database';
import { workerMessageEmail, workerMessageSentence, type Principal } from '@ja/domain';
import { resolveMailDelivery } from '../../apps/portal/src/lib/server/outbox-mail-delivery.ts';
import {
  closeB5LifecycleSecurityFixture,
  createB5LifecycleSecurityFixture,
  seedB5User,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';

/**
 * R5 typed messages to workers (plan 10 section 5; plan 16 R5-MS and R5-EM).
 * Rule from Álvaro (2026-12-04): no e-mail ever leaves without the sender accepting the exact
 * preview; the send carries emailConfirmed: true and the preview fingerprint, else it is refused.
 */
// Each test builds a migrated database; on a loaded 4-CPU host that can pass 30 s.
vi.setConfig({ testTimeout: 180_000 });
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));

let sequence = 0;
const requestId = () => `request-${Date.now()}-${(sequence += 1)}`;

/** A database from before migration 0106: the R5 tables and the role guard are not there yet. */
function withoutR5Schema(sqlite: { exec(sql: string): void }) {
  sqlite.exec(
    'DROP TRIGGER user_role_back_office_guard; DROP TABLE user_capability; DROP TABLE worker_message;',
  );
}

function setup(options: { schema?: boolean } = {}) {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  if (options.schema === false) withoutR5Schema(f.sqlite);
  seedB5User(f.sqlite, 'b5-back-office-b', 'finance_admin');
  seedB5User(f.sqlite, 'b5-worker-two', 'worker');
  seedB5User(f.sqlite, 'b5-suspended', 'worker');
  f.sqlite.prepare("UPDATE user SET status='suspended' WHERE id='b5-suspended'").run();
  f.sqlite.prepare("UPDATE user SET name='Izac Andrade' WHERE id=?").run(f.worker.userId);
  f.sqlite.prepare("UPDATE user SET name='Antonny' WHERE id=?").run(f.owner.userId);
  f.sqlite.prepare("UPDATE user SET name='Pedro Back Office' WHERE id=?").run(f.finance.userId);
  f.repository.assignWorker(f.owner, {
    projectId: f.project.id,
    workerId: 'b5-worker-two',
    startsOn: '2026-01-01',
  });
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'msg-owner');
  const plainFinance = stepUpB5Principal(
    f.sqlite,
    { userId: 'b5-back-office-b', role: 'finance_admin', projectIds: new Set() },
    'msg-finance-b',
  );
  const financeSession = stepUpB5Principal(f.sqlite, f.finance, 'msg-back-office');
  let backOffice: Principal = financeSession;
  let backOfficeB: Principal = plainFinance;
  if (options.schema !== false) {
    const access = new BackOfficeAccess(f.sqlite);
    for (const userId of [f.finance.userId, 'b5-back-office-b'])
      access.set(owner, {
        userId,
        enabled: true,
        approvedEditsNeedOwner: true,
        seesWorkerPay: false,
        expectedVersion: null,
      });
    backOffice = f.repository.principalFor(f.finance.userId, financeSession.sessionId);
    backOfficeB = f.repository.principalFor('b5-back-office-b', plainFinance.sessionId);
  }
  const messages = new WorkerMessageRepository(f.sqlite);
  const base = (extra: Partial<WorkerMessageInput> = {}): WorkerMessageInput => ({
    requestId: requestId(),
    recipients: [f.worker.userId],
    projectId: f.project.id,
    topic: 'hours',
    dateFrom: '2026-11-16',
    dateTo: '2026-11-17',
    body: 'We need them today to send the invoice.',
    ...extra,
  });
  const outbox = () =>
    f.sqlite.prepare('SELECT id,topic,aggregate_id,idempotency_key,payload_json FROM outbox_event').all() as Array<{
      id: string;
      topic: string;
      aggregate_id: string;
      idempotency_key: string;
      payload_json: string;
    }>;
  const verifyEmail = (userId: string) =>
    f.sqlite
      .prepare("UPDATE user SET email_verified=1,email=? WHERE id=?")
      .run(`${userId}@j-aautomation.com`, userId);
  return { f, owner, plainFinance, backOffice, backOfficeB, messages, base, outbox, verifyEmail };
}

describe('who may send and read (M1, M2, MS1, MS3)', () => {
  it('only the owner and the back office send; plain finance, PM, worker and auditor are refused', () => {
    const { f, owner, backOffice, plainFinance, messages, base } = setup();
    seedB5User(f.sqlite, 'b5-plain', 'finance_admin');
    seedB5User(f.sqlite, 'b5-auditor', 'auditor_read_only');
    const plain = stepUpB5Principal(
      f.sqlite,
      { userId: 'b5-plain', role: 'finance_admin', projectIds: new Set() },
      'msg-plain',
    );
    const auditor = stepUpB5Principal(
      f.sqlite,
      { userId: 'b5-auditor', role: 'auditor_read_only', projectIds: new Set() },
      'msg-auditor',
    );
    for (const actor of [plain, f.manager, f.worker, auditor])
      expect(() => messages.send(actor, base())).toThrow(AccessDeniedError);
    expect(messages.send(owner, base()).sent).toHaveLength(1);
    expect(messages.send(backOffice, base({ topic: 'other', dateFrom: null, dateTo: null })).sent).toHaveLength(1);
    expect(plainFinance.userId).toBe('b5-back-office-b');
  });

  it('a worker never reads, closes or cancels another worker’s message; lists stay his own', () => {
    const { f, owner, messages, base } = setup();
    const sent = messages.send(owner, base({ recipients: [f.worker.userId, 'b5-worker-two'] }));
    const mine = sent.sent.find((row) => row.userId === f.worker.userId)!.messageId;
    const theirs = sent.sent.find((row) => row.userId === 'b5-worker-two')!.messageId;
    const other = stepUpB5Principal(
      f.sqlite,
      f.repository.principalFor('b5-worker-two'),
      'msg-worker-two',
    );
    expect(messages.listOwn(f.worker).map((row) => row.id)).toEqual([mine]);
    expect(() => messages.get(f.worker, theirs)).toThrow('Message not found');
    expect(() => messages.close(f.worker, theirs, 'done')).toThrow('Message not found');
    expect(() => messages.close(f.worker, theirs, 'cancel')).toThrow('Message not found');
    expect(messages.close(other, theirs, 'done').status).toBe('done');
    // The recipient cannot cancel (only the sender or the owner).
    expect(() => messages.close(f.worker, mine, 'cancel')).toThrow(AccessDeniedError);
    // Inbox: the notice is visible only to its recipient, with the message fields.
    const inbox = f.repository.listNotifications(f.worker);
    const notice = inbox.find((row) => row.kind === 'worker_message') as
      | { worker_message: { messageId: string; topic: string; senderName: string } | null; target: string }
      | undefined;
    expect(notice?.worker_message).toMatchObject({ messageId: mine, topic: 'hours', senderName: 'Antonny' });
    expect(notice?.target).toBe('/app/time?day=2026-11-16&focus=hours');
    expect(f.repository.listNotifications(owner).some((row) => row.kind === 'worker_message')).toBe(false);
  });

  it('back office A cannot cancel B’s message; the owner cancels any (M4)', () => {
    const { f, owner, backOffice, backOfficeB, messages, base } = setup();
    const sent = messages.send(backOfficeB, base());
    const id = sent.sent[0]!.messageId;
    expect(() => messages.close(backOffice, id, 'cancel')).toThrow('Message not found');
    expect(messages.listSent(backOffice).rows).toHaveLength(0);
    expect(messages.listSent(owner).rows.map((row) => row.id)).toEqual([id]);
    expect(messages.close(owner, id, 'cancel')).toMatchObject({ status: 'cancelled', doneBy: 'sender' });
    expect(() => messages.close(owner, id, 'cancel')).toThrow(ConflictError);
    // The worker's Home no longer shows it; the notice is marked read.
    expect(messages.listOwn(f.worker, { openOnly: true })).toHaveLength(0);
    expect(
      f.sqlite.prepare("SELECT COUNT(*) n FROM audit_event WHERE action='worker_message.cancel'").get(),
    ).toEqual({ n: 1 });
  });
});

describe('recipients and limits (M3, M5, MS2, MS8, MS9)', () => {
  it('skips a person not on the project, a suspended or unknown id with the same answer', () => {
    const { f, owner, messages, base } = setup();
    const result = messages.send(
      owner,
      base({ recipients: [f.worker.userId, f.outsider.userId, 'no-such-user', 'b5-suspended'] }),
    );
    expect(result.sent.map((row) => row.userId)).toEqual([f.worker.userId]);
    expect(result.skipped).toEqual([
      { userId: f.outsider.userId, code: 'not_on_project' },
      { userId: 'no-such-user', code: 'not_on_project' },
      { userId: 'b5-suspended', code: 'not_on_project' },
    ]);
    expect(f.sqlite.prepare('SELECT COUNT(*) n FROM worker_message').get()).toEqual({ n: 1 });
  });

  it('the same requestId returns the first answer and writes nothing; the same ask within 24 h is skipped', () => {
    const { owner, messages, base, f } = setup();
    const input = base();
    const first = messages.send(owner, input);
    const again = messages.send(owner, input);
    expect(again).toMatchObject({ batchId: first.batchId, sent: first.sent, replayed: true });
    expect(f.sqlite.prepare('SELECT COUNT(*) n FROM worker_message').get()).toEqual({ n: 1 });
    const repeat = messages.send(owner, base());
    expect(repeat.skipped).toEqual([{ userId: f.worker.userId, code: 'already_asked_today' }]);
    // Other dates are a new ask.
    expect(messages.send(owner, base({ dateFrom: '2026-11-18', dateTo: null })).sent).toHaveLength(1);
  });

  it('refuses 51 recipients and stops at 200 messages per sender per day', () => {
    const { owner, messages, base, f } = setup();
    expect(() =>
      messages.send(owner, base({ recipients: Array.from({ length: 51 }, (_, index) => `u${index}`) })),
    ).toThrow(ValidationError);
    const now = new Date().toISOString();
    const insert = f.sqlite.prepare(
      `INSERT INTO worker_message(id,batch_id,recipient_user_id,sender_user_id,sender_role,topic,body,request_id,created_at)
       VALUES(?,?,?,?,'owner_admin','other','x',?,?)`,
    );
    for (let index = 0; index < 200; index += 1)
      insert.run(`seed-${index}`, 'seed-batch', 'b5-worker-two', owner.userId, `seed-${index}`, now);
    expect(messages.send(owner, base()).skipped).toEqual([{ userId: f.worker.userId, code: 'daily_limit' }]);
  });
});

describe('text (M6, M12, MS4-MS7, MS11)', () => {
  it('keeps the typed text as written, removes control characters and refuses 501 characters', () => {
    const { owner, messages, base, f } = setup();
    const script = '<script>alert(1)</script><img src=x onerror=alert(1)> https://evil.test/x';
    const sent = messages.send(owner, base({ topic: 'other', dateFrom: null, dateTo: null, body: `${script}\r\nLine 2 ‏😀\u0007` }));
    const row = f.sqlite.prepare('SELECT body FROM worker_message WHERE id=?').get(sent.sent[0]!.messageId) as {
      body: string;
    };
    expect(row.body).toBe(`${script}\nLine 2 ‏😀`);
    const exactly500 = '😀'.repeat(500);
    expect(messages.send(owner, base({ topic: 'other', dateFrom: null, dateTo: null, body: exactly500, recipients: ['b5-worker-two'] })).sent).toHaveLength(1);
    expect(() =>
      messages.send(owner, base({ topic: 'other', dateFrom: null, dateTo: null, body: `${exactly500}a` })),
    ).toThrow('Use 500 characters or fewer.');
    expect(() => messages.send(owner, base({ topic: 'other', dateFrom: null, dateTo: null, body: '   ' }))).toThrow(
      ValidationError,
    );
  });

  it('renders the fixed sentence in the reader’s language; the e-mail subject never comes from the body', () => {
    const message = {
      topic: 'hours' as const,
      projectName: 'Erbil Overhaul',
      dateFrom: '2026-11-25',
      dateTo: '2026-11-25',
      body: 'Hola\r\nBcc: victim@example.test',
    };
    expect(workerMessageSentence('en', message)).toBe('Please send your hours for 25 Nov on Erbil Overhaul.');
    expect(workerMessageSentence('es', message)).toBe('Por favor, envía tus horas del 25 nov en Erbil Overhaul.');
    expect(workerMessageSentence('pt', message)).toBe('Por favor, envie suas horas de 25 nov em Erbil Overhaul.');
    expect(workerMessageSentence('en', { ...message, dateTo: '2026-11-27' })).toBe(
      'Please send your hours for 25-27 Nov on Erbil Overhaul.',
    );
    const email = workerMessageEmail('es', { ...message, senderName: 'Antonny' });
    expect(email.subject).toBe('J&A Automation: mensaje sobre Horas');
    expect(email.subject).not.toMatch(/[\r\n]/u);
    expect(email.text).toContain('Mensaje de Antonny');
    expect(email.text).toContain('Abre la app para responder enviando lo que falta.');
  });
});

describe('e-mail only after the accepted preview (M8-M10, EM1-EM6)', () => {
  it('no tick: no outbox row; the in-app message exists', () => {
    const { owner, messages, base, outbox, verifyEmail, f } = setup();
    verifyEmail(f.worker.userId);
    const result = messages.send(owner, base());
    expect(result.emailsQueued).toBe(0);
    expect(outbox()).toHaveLength(0);
    expect(messages.listOwn(f.worker)).toHaveLength(1);
  });

  it('a tick without the accepted preview, or with another fingerprint, is refused and writes nothing', () => {
    const { owner, messages, base, outbox, verifyEmail, f } = setup();
    verifyEmail(f.worker.userId);
    const input = base({ emailCopy: true, emailLocale: 'es' });
    expect(() => messages.send(owner, input)).toThrow(EmailConfirmationError);
    expect(() => messages.send(owner, { ...input, emailConfirmed: true })).toThrow(EmailConfirmationError);
    expect(() =>
      messages.send(owner, { ...input, emailConfirmed: true, emailFingerprint: 'a'.repeat(64) }),
    ).toThrow('The email changed after it was previewed.');
    expect(outbox()).toHaveLength(0);
    expect(f.sqlite.prepare('SELECT COUNT(*) n FROM worker_message').get()).toEqual({ n: 0 });
    // The preview names every recipient, the exact subject and text, no CC and no attachment.
    const preview = messages.preview(owner, input);
    expect(preview.emails).toEqual([
      {
        userId: f.worker.userId,
        kind: 'worker-message',
        to: [`${f.worker.userId}@j-aautomation.com`],
        cc: [],
        subject: 'J&A Automation: mensaje sobre Horas',
        body: [
          'Mensaje de Antonny',
          'Por favor, envía tus horas del 16-17 nov en B5 lifecycle fixture.',
          'We need them today to send the invoice.',
          'Abre la app para responder enviando lo que falta.',
        ].join('\n\n'),
        attachments: [],
      },
    ]);
    // Changing the text after the preview invalidates the confirmation.
    expect(() =>
      messages.send(owner, {
        ...input,
        body: 'Another text',
        emailConfirmed: true,
        emailFingerprint: preview.emailFingerprint!,
      }),
    ).toThrow(EmailConfirmationError);
  });

  it('the accepted preview queues exactly one row per recipient; delivery reads the database and ignores forged values', () => {
    const { owner, messages, base, outbox, verifyEmail, f } = setup();
    verifyEmail(f.worker.userId);
    // b5-worker-two has no verified address: in-app only.
    const input = base({ recipients: [f.worker.userId, 'b5-worker-two'], emailCopy: true, emailLocale: 'en' });
    const preview = messages.preview(owner, input);
    expect(preview.recipients.map((row) => [row.userId, row.hasEmail])).toEqual([
      [f.worker.userId, true],
      ['b5-worker-two', false],
    ]);
    const result = messages.send(owner, { ...input, emailConfirmed: true, emailFingerprint: preview.emailFingerprint! });
    expect(result.emailsQueued).toBe(1);
    const rows = outbox();
    expect(rows).toHaveLength(1);
    const messageId = result.sent.find((row) => row.userId === f.worker.userId)!.messageId;
    expect(rows[0]).toMatchObject({
      topic: 'worker-message.email.requested',
      aggregate_id: messageId,
      idempotency_key: `worker-message:${messageId}`,
    });
    const payload = JSON.parse(rows[0]!.payload_json) as Record<string, unknown>;
    expect(payload).toMatchObject({ messageId, userId: f.worker.userId, emailConfirmed: true, locale: 'en' });
    expect(hasEmailConsent('worker-message.email.requested', payload)).toBe(true);
    expect(hasEmailConsent('worker-message.email.requested', { ...payload, emailConfirmed: false })).toBe(false);
    // Each row carries the canonical fingerprint of its own e-mail (email-preview.ts).
    const { userId: _userId, ...shown } = preview.emails[0]!;
    expect(payload.emailFingerprint).toBe(emailPreviewFingerprint(shown));
    expect(payload.batchFingerprint).toBe(preview.emailFingerprint);
    // A forged recipient in the stored payload is ignored: the address comes from the user row.
    f.sqlite
      .prepare('UPDATE outbox_event SET payload_json=? WHERE id=?')
      .run(JSON.stringify({ ...payload, recipient: 'attacker@example.test' }), rows[0]!.id);
    const request = {
      eventId: rows[0]!.id,
      topic: 'worker-message.email.requested' as const,
      aggregateId: messageId,
      idempotencyKey: `worker-message:${messageId}`,
      attempts: 1,
      payload: {},
    };
    const delivery = resolveMailDelivery(f.sqlite, request, undefined);
    expect(delivery).toMatchObject({
      recipient: `${f.worker.userId}@j-aautomation.com`,
      subject: 'J&A Automation: message about Hours',
    });
    expect(delivery === 'already-delivered' ? '' : delivery.body).toBe(preview.emails[0]!.body);
    // Text changed after acceptance (sender renamed): nothing is sent.
    f.sqlite.prepare("UPDATE user SET name='Someone Else' WHERE id=?").run(owner.userId);
    expect(() => resolveMailDelivery(f.sqlite, request, undefined)).toThrow(/EMAIL_PREVIEW_MISMATCH/u);
    f.sqlite.prepare("UPDATE user SET name='Antonny' WHERE id=?").run(owner.userId);
    // Suspended recipient or cancelled message: not sent.
    f.sqlite.prepare("UPDATE user SET status='suspended' WHERE id=?").run(f.worker.userId);
    expect(() => resolveMailDelivery(f.sqlite, request, undefined)).toThrow(/unavailable/u);
    f.sqlite.prepare("UPDATE user SET status='active' WHERE id=?").run(f.worker.userId);
    messages.close(owner, messageId, 'cancel');
    expect(
      f.sqlite.prepare('SELECT last_error FROM outbox_event WHERE id=?').get(rows[0]!.id),
    ).toEqual({ last_error: 'MESSAGE_CANCELLED' });
    expect(() => resolveMailDelivery(f.sqlite, request, undefined)).toThrow();
  });

  it('an unconfirmed worker-message row is quarantined; notification e-mail stays quarantined (M10)', () => {
    const { f } = setup();
    const now = new Date().toISOString();
    const insert = f.sqlite.prepare(
      'INSERT INTO outbox_event(id,topic,aggregate_id,idempotency_key,payload_json,available_at,created_at) VALUES(?,?,?,?,?,?,?)',
    );
    insert.run('o1', 'worker-message.email.requested', 'm1', 'k1', JSON.stringify({ messageId: 'm1' }), now, now);
    insert.run('o2', 'notification.email.requested', 'n1', 'k2', JSON.stringify({ emailConfirmed: true }), now, now);
    quarantineUnconfirmedEmail(f.sqlite);
    expect(f.sqlite.prepare('SELECT id,last_error FROM outbox_event ORDER BY id').all()).toEqual([
      { id: 'o1', last_error: 'EMAIL_NOT_CONFIRMED' },
      { id: 'o2', last_error: 'EMAIL_NOT_CONFIRMED' },
    ]);
    // Automatic notices still create no outbox row.
    f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: '2026-11-16',
      category: 'regular',
      minutes: 60,
      summary: 'x',
    });
    expect(f.sqlite.prepare("SELECT COUNT(*) n FROM outbox_event WHERE id NOT IN ('o1','o2')").get()).toEqual({ n: 0 });
  });
});

describe('auto "Done" (M7, MS10)', () => {
  const sendHours = (f: B5LifecycleSecurityFixture, date: string) => {
    const row = f.repository.createTimeEntry(f.worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes: 480,
      summary: `Work ${date}`,
    });
    return row;
  };

  it('closes when hours for every expected day of the range are sent; a draft closes nothing', () => {
    const { f, owner, messages, base } = setup();
    // Mon 16 and Tue 17 Nov 2026 are expected (default schedule Mon-Sat).
    const sent = messages.send(owner, base());
    const id = sent.sent[0]!.messageId;
    const monday = sendHours(f, '2026-11-16');
    expect(messages.listOwn(f.worker)[0]).toMatchObject({ id, status: 'open' });
    f.repository.submitTime(f.worker, monday.id, monday.version);
    const tuesday = sendHours(f, '2026-11-17');
    expect(messages.listOwn(f.worker)[0]).toMatchObject({ status: 'open' });
    f.repository.submitTime(f.worker, tuesday.id, tuesday.version);
    expect(messages.listOwn(f.worker)[0]).toMatchObject({ id, status: 'done', doneBy: 'auto' });
    // The sender's list reads "Done".
    expect(messages.listSent(owner).rows[0]).toMatchObject({ status: 'done', doneBy: 'auto' });
  });

  it('an expenses message closes when an expense is sent; "other" only by hand', () => {
    const { f, owner, messages, base } = setup();
    const expensesMessage = messages.send(owner, base({ topic: 'expenses', dateFrom: null, dateTo: null }));
    const other = messages.send(owner, base({ topic: 'other', dateFrom: null, dateTo: null, recipients: [f.worker.userId] }));
    const expense = f.repository.createExpense(f.worker, {
      projectId: f.project.id,
      spentOn: '2026-11-16',
      category: 'meals',
      currency: 'EUR',
      amountMinor: 4000n,
      description: 'Dinner',
      vendor: 'Restaurant',
      whoPaid: 'worker',
      clientTreatment: 'reimbursable',
      receiptRequired: false,
    });
    f.repository.submitExpense(f.worker, expense.id, expense.version);
    const rows = messages.listOwn(f.worker);
    expect(rows.find((row) => row.id === expensesMessage.sent[0]!.messageId)).toMatchObject({
      status: 'done',
      doneBy: 'auto',
    });
    expect(rows.find((row) => row.id === other.sent[0]!.messageId)).toMatchObject({ status: 'open' });
  });
});

describe('schema missing', () => {
  it('answers "needs the database update" and lists nothing', () => {
    const { f, owner, messages, base } = setup({ schema: false });
    expect(() => messages.send(owner, base())).toThrow(/needs the database update/u);
    expect(messages.listOwn(f.worker)).toEqual([]);
  });
});
