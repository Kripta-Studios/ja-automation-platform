import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from '@ja/database';
import { aquarexInquirySchema, contactSchema } from '@ja/schemas';
import type { RequestEvent } from '@sveltejs/kit';
import { acceptPublicForm } from '../../apps/portal/src/lib/server/public-form.ts';
import { installB5TestDeploymentIdentity } from '../fixtures/b5-test-environment.js';

const roots: string[] = [];
const environmentNames = [
  'JA_DATABASE_PATH',
  'JA_AUTH_SECRET',
  'JA_ALLOWED_ORIGINS',
  'NODE_ENV',
] as const;
const previousEnvironment = new Map<string, string | undefined>();
let restoreDeploymentIdentity: (() => void) | undefined;

beforeEach(() => {
  restoreDeploymentIdentity = installB5TestDeploymentIdentity();
  for (const name of environmentNames) previousEnvironment.set(name, process.env[name]);
  const root = mkdtempSync(join(tmpdir(), 'ja-astra-public-intake-'));
  roots.push(root);
  process.env.JA_DATABASE_PATH = join(root, 'app.db');
  process.env.JA_AUTH_SECRET = 'test-only-public-intake-secret-with-32-bytes';
  process.env.JA_ALLOWED_ORIGINS = 'http://localhost:5173';
  process.env.NODE_ENV = 'test';
});

afterEach(() => {
  for (const name of environmentNames) {
    const value = previousEnvironment.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  previousEnvironment.clear();
  restoreDeploymentIdentity?.();
  restoreDeploymentIdentity = undefined;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const aquarexPayload = (changes: Record<string, unknown> = {}) => ({
  emailChoice: 'yes',
  name: 'Aquarex Requester',
  company: 'Example Plant',
  email: 'requester@example.com',
  phone: '',
  site: 'Example Plant, Ohio',
  message: 'Please share the Aquarex technical information for this application.',
  website: '',
  ...changes,
});

const eventFor = (
  payload: unknown,
  options: Readonly<{ key?: string; client?: string }> = {},
): RequestEvent => {
  const headers = new Headers({
    origin: 'http://localhost:5173',
    'content-type': 'application/json',
  });
  if (options.key) headers.set('idempotency-key', options.key);
  return {
    request: new Request('http://localhost/j-aautomation/api/public/aquarex', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    }),
    getClientAddress: () => options.client ?? '198.51.100.14',
  } as unknown as RequestEvent;
};

const readJson = async (response: Response): Promise<Record<string, unknown>> =>
  (await response.json()) as Record<string, unknown>;

describe('Aquarex public intake durability', () => {
  it('replays the original inquiry for a same-key retry and rejects payload reuse', async () => {
    const key = 'aquarex-browser-request-0001';
    const first = await acceptPublicForm(
      eventFor(aquarexPayload(), { key }),
      'aquarex',
      aquarexInquirySchema,
    );
    const firstBody = await readJson(first);
    expect(first.status).toBe(202);
    expect(firstBody.accepted).toBe(true);
    expect(firstBody.replayed).toBeUndefined();

    const replay = await acceptPublicForm(
      eventFor(aquarexPayload(), { key }),
      'aquarex',
      aquarexInquirySchema,
    );
    const replayBody = await readJson(replay);
    expect(replay.status).toBe(202);
    expect(replayBody).toMatchObject({
      accepted: true,
      inquiryId: firstBody.inquiryId,
      replayed: true,
    });

    const conflict = await acceptPublicForm(
      eventFor(aquarexPayload({ company: 'Different Plant' }), { key }),
      'aquarex',
      aquarexInquirySchema,
    );
    expect(conflict.status).toBe(409);

    const database = createDatabase(process.env.JA_DATABASE_PATH).sqlite;
    try {
      expect(
        database.prepare("SELECT count(*) count FROM public_inquiry WHERE kind='aquarex'").get(),
      ).toEqual({
        count: 1,
      });
      const event = database
        .prepare('SELECT idempotency_key,payload_json FROM outbox_event WHERE topic=?')
        .get('public-inquiry.received') as { idempotency_key: string; payload_json: string };
      expect(event.idempotency_key).toMatch(/^[a-f0-9]{64}$/u);
      expect(JSON.parse(event.payload_json)).toMatchObject({
        inquiryId: firstBody.inquiryId,
        kind: 'aquarex',
        payloadHash: expect.stringMatching(/^[a-f0-9]{64}$/u),
      });
    } finally {
      database.close();
    }
  });

  it('keeps contact submissions independent when no idempotency key is supplied', async () => {
    const payload = {
      emailChoice: 'yes',
      name: 'Contact Requester',
      company: 'Example Plant',
      email: 'contact@example.com',
      phone: '',
      site: 'Example Plant, Ohio',
      industry: 'Food and beverage',
      projectType: 'Controls upgrade',
      platform: 'PLC',
      preferredContact: 'email',
      message: 'Please contact us about a controls upgrade.',
      website: '',
    };
    const first = await acceptPublicForm(eventFor(payload), 'project-inquiry', contactSchema);
    const second = await acceptPublicForm(eventFor(payload), 'project-inquiry', contactSchema);
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect((await readJson(first)).inquiryId).not.toBe((await readJson(second)).inquiryId);

    const database = createDatabase(process.env.JA_DATABASE_PATH).sqlite;
    try {
      expect(database.prepare('SELECT count(*) count FROM public_inquiry').get()).toEqual({
        count: 2,
      });
    } finally {
      database.close();
    }
  });

  it('scopes Aquarex keys by source and rejects unbounded keys', async () => {
    const key = 'aquarex-browser-request-0002';
    const first = await acceptPublicForm(
      eventFor(aquarexPayload(), { key, client: '198.51.100.14' }),
      'aquarex',
      aquarexInquirySchema,
    );
    const second = await acceptPublicForm(
      eventFor(aquarexPayload(), { key, client: '198.51.100.15' }),
      'aquarex',
      aquarexInquirySchema,
    );
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect((await readJson(first)).inquiryId).not.toBe((await readJson(second)).inquiryId);

    const tooLong = await acceptPublicForm(
      eventFor(aquarexPayload(), { key: 'x'.repeat(201) }),
      'aquarex',
      aquarexInquirySchema,
    );
    expect(tooLong.status).toBe(400);

    const database = createDatabase(process.env.JA_DATABASE_PATH).sqlite;
    try {
      expect(
        database.prepare("SELECT count(*) count FROM public_inquiry WHERE kind='aquarex'").get(),
      ).toEqual({
        count: 2,
      });
    } finally {
      database.close();
    }
  });

  it('returns a controlled rate-limit response without closing the database early', async () => {
    const responses = [] as Response[];
    for (let index = 0; index < 6; index += 1) {
      responses.push(
        await acceptPublicForm(
          eventFor(aquarexPayload({ email: `requester-${index}@example.com` })),
          'aquarex',
          aquarexInquirySchema,
        ),
      );
    }
    expect(responses.slice(0, 5).every((response) => response.status === 202)).toBe(true);
    expect(responses[5].status).toBe(429);
    expect(responses[5].headers.get('retry-after')).toBe('600');

    const database = createDatabase(process.env.JA_DATABASE_PATH).sqlite;
    try {
      expect(database.prepare('SELECT count(*) count FROM public_inquiry').get()).toEqual({
        count: 5,
      });
    } finally {
      database.close();
    }
  });
});

it('requires a decision, records declined requests without mail and binds retries to that decision', async () => {
  for (const emailChoice of [undefined, true, '']) {
    const response = await acceptPublicForm(
      eventFor(aquarexPayload({ emailChoice })),
      'aquarex',
      aquarexInquirySchema,
    );
    expect(response.status).toBe(400);
  }
  const key = 'email-declined-request-0001';
  const response = await acceptPublicForm(
    eventFor(aquarexPayload({ emailChoice: 'no' }), { key }),
    'aquarex',
    aquarexInquirySchema,
  );
  expect(response.status).toBe(202);
  const db = createDatabase(process.env.JA_DATABASE_PATH).sqlite;
  try {
    expect(db.prepare('SELECT count(*) n FROM public_inquiry').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT delivered_at,failed_at,last_error FROM outbox_event').get()).toEqual({
      delivered_at: null,
      failed_at: expect.any(String),
      last_error: 'EMAIL_DECLINED',
    });
  } finally {
    db.close();
  }
  const retry = await acceptPublicForm(
    eventFor(aquarexPayload({ emailChoice: 'no' }), { key }),
    'aquarex',
    aquarexInquirySchema,
  );
  expect(retry.status).toBe(202);
  const changed = await acceptPublicForm(
    eventFor(aquarexPayload({ emailChoice: 'yes' }), { key }),
    'aquarex',
    aquarexInquirySchema,
  );
  expect(changed.status).toBe(409);
});

it('emails a public inquiry only after the visitor accepted the exact preview', async () => {
  const previousRecipient = process.env.JA_FORM_RECIPIENT;
  process.env.JA_FORM_RECIPIENT = 'antonny.luty@j-aautomation.com';
  try {
    const counts = () => {
      const db = createDatabase(process.env.JA_DATABASE_PATH).sqlite;
      try {
        return {
          inquiries: Number(db.prepare('SELECT count(*) n FROM public_inquiry').get()?.n),
          queued: Number(
            db
              .prepare(
                'SELECT count(*) n FROM outbox_event WHERE failed_at IS NULL AND delivered_at IS NULL',
              )
              .get()?.n,
          ),
        };
      } finally {
        db.close();
      }
    };
    // Step 1: the preview shows recipient, subject and text and stores nothing.
    const previewResponse = await acceptPublicForm(
      eventFor(aquarexPayload({ emailPreview: true }), { client: '198.51.100.20' }),
      'aquarex',
      aquarexInquirySchema,
    );
    expect(previewResponse.status).toBe(200);
    const { preview } = (await readJson(previewResponse)) as {
      preview: { to: string[]; cc: string[]; subject: string; body: string; fingerprint: string };
    };
    expect(preview).toMatchObject({
      to: ['antonny.luty@j-aautomation.com'],
      cc: [],
      subject: 'New Aquarex inquiry',
      body: expect.stringContaining('Aquarex Requester'),
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/u),
    });
    expect(preview.body).not.toContain('emailChoice');
    expect(counts()).toEqual({ inquiries: 0, queued: 0 });
    // "Yes" without the confirmation keeps the request but queues no email.
    const unconfirmed = await acceptPublicForm(
      eventFor(aquarexPayload(), { client: '198.51.100.21' }),
      'aquarex',
      aquarexInquirySchema,
    );
    expect(unconfirmed.status).toBe(202);
    expect(await readJson(unconfirmed)).toMatchObject({
      accepted: true,
      email: 'not_sent',
      emailReason: 'EMAIL_CONFIRMATION_REQUIRED',
    });
    expect(counts()).toEqual({ inquiries: 1, queued: 0 });
    // A fingerprint for different text is refused and nothing is stored.
    const changed = await acceptPublicForm(
      eventFor(
        aquarexPayload({
          message: 'A different message than the one that was previewed by the visitor.',
          emailConfirmed: true,
          emailFingerprint: preview.fingerprint,
        }),
        { client: '198.51.100.22' },
      ),
      'aquarex',
      aquarexInquirySchema,
    );
    expect(changed.status).toBe(409);
    expect(counts()).toEqual({ inquiries: 1, queued: 0 });
    // Step 2: the accepted preview queues exactly one email.
    const confirmed = await acceptPublicForm(
      eventFor(aquarexPayload({ emailConfirmed: true, emailFingerprint: preview.fingerprint }), {
        client: '198.51.100.23',
      }),
      'aquarex',
      aquarexInquirySchema,
    );
    expect(confirmed.status).toBe(202);
    expect(await readJson(confirmed)).toMatchObject({ accepted: true, email: 'queued' });
    expect(counts()).toEqual({ inquiries: 2, queued: 1 });
  } finally {
    if (previousRecipient === undefined) delete process.env.JA_FORM_RECIPIENT;
    else process.env.JA_FORM_RECIPIENT = previousRecipient;
  }
});
