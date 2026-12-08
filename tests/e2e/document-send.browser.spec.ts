import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import { createDatabase } from '@ja/database';
import { expect, test, type Page } from '@playwright/test';
import {
  parseSignedOutboxRequest,
  resolveMailDelivery,
  sendStalwartMail,
} from '../../apps/portal/src/lib/server/outbox-mail-delivery.ts';
import { signIn } from './auth.js';

/**
 * "Send project files" in the browser (see document-send.browser.config.ts): the owner ticks two
 * files of one project in Documents, presses "Send selected (2)", ticks a person of the project,
 * checks the email and presses "Send email". The queued request is then delivered to a local
 * SMTP sink and the captured message must carry both files. A worker sees no send controls.
 */
test.skip(process.env.JA_DOCSEND_BROWSER !== '1', 'Local-only: run with document-send.browser.config.ts');

const PROJECT_ID = '01a25702-955f-7458-872b-f717ff4104ec';
const FILES = ['hotel-folio-demo.pdf', 'rental-car-invoice-demo.pdf'];
const TOPIC = 'project-documents.email.requested';
const shots = process.env.JA_DOCSEND_SHOTS ?? '/tmp/claude-docsend-shots';

const app = (port: string) => new URL(`http://127.0.0.1:${port}/j-aautomation/app`);
const portUrl = () => app(process.env.JA_DOCSEND_PORT ?? '4387');

async function shot(page: Page, name: string, project: string) {
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${project}-${name}.png`), fullPage: false });
}

/** A STARTTLS SMTP sink on 127.0.0.1 that keeps every accepted message (same as the integration test). */
async function startSmtpSink() {
  const directory = mkdtempSync(join(tmpdir(), 'claude-docsend-sink-'));
  const keyPath = join(directory, 'key.pem');
  const certificatePath = join(directory, 'cert.pem');
  const generated = spawnSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', certificatePath, '-subj', '/CN=localhost', '-days', '1'],
    { encoding: 'utf8' },
  );
  if (generated.status !== 0) throw new Error('Unable to create test TLS certificate');
  const secureContext = tls.createSecureContext({ key: readFileSync(keyPath), cert: readFileSync(certificatePath) });
  const messages: string[][] = [];
  const recipients: string[] = [];
  const server = net.createServer((plain) => {
    let data = false;
    let buffered = '';
    let current: string[] = [];
    const attach = (socket: net.Socket, secure: boolean) => {
      socket.setEncoding('utf8');
      const onData = (chunk: string | Buffer) => {
        buffered += chunk.toString();
        for (;;) {
          const newline = buffered.indexOf('\n');
          if (newline < 0) return;
          const line = buffered.slice(0, newline).replace(/\r$/u, '');
          buffered = buffered.slice(newline + 1);
          if (data) {
            if (line === '.') {
              data = false;
              messages.push(current);
              current = [];
              socket.write('250 2.0.0 queued\r\n');
            } else current.push(line.startsWith('..') ? line.slice(1) : line);
            continue;
          }
          const command = line.toUpperCase();
          if (command.startsWith('EHLO '))
            socket.write(secure ? '250-localhost\r\n250 AUTH PLAIN\r\n' : '250-localhost\r\n250 STARTTLS\r\n');
          else if (command === 'STARTTLS')
            socket.write('220 ready\r\n', () => {
              socket.off('data', onData);
              buffered = '';
              attach(new tls.TLSSocket(socket, { isServer: true, secureContext }), true);
            });
          else if (command.startsWith('AUTH PLAIN ')) socket.write('235 ok\r\n');
          else if (command.startsWith('RCPT TO:')) {
            recipients.push(line.slice(8).trim());
            socket.write('250 ok\r\n');
          } else if (command.startsWith('MAIL FROM:')) socket.write('250 ok\r\n');
          else if (command === 'DATA') {
            data = true;
            socket.write('354 go\r\n');
          } else if (command === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('500 unsupported\r\n');
        }
      };
      socket.on('data', onData);
    };
    plain.write('220 localhost sink\r\n');
    attach(plain, false);
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port));
  });
  return {
    port,
    recipients,
    messages: () => messages.map((lines) => lines.join('\r\n')),
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

/** Attachment parts of a raw multipart message: content type, filename and decoded size. */
function attachments(raw: string) {
  const boundary = /boundary="([^"]+)"/u.exec(raw)?.[1];
  if (!boundary) return [];
  return raw
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((part) => {
      const [head = '', ...rest] = part.replace(/^\r\n/u, '').split('\r\n\r\n');
      const headers = head.replace(/\r\n[ \t]+/gu, ' ');
      const star = /filename\*=UTF-8''([^;\r\n]+)/u.exec(headers)?.[1];
      const plainName = /filename="([^"]+)"/u.exec(headers)?.[1];
      return {
        disposition: /^Content-Disposition: ([^;\r\n]+)/imu.exec(headers)?.[1] ?? '',
        contentType: /^Content-Type: ([^;\r\n]+)/imu.exec(headers)?.[1] ?? '',
        filename: star ? decodeURIComponent(star) : (plainName ?? null),
        bytes: Buffer.from(rest.join('\r\n\r\n').trim().replace(/\r\n/gu, ''), 'base64').length,
      };
    })
    .filter((part) => /attachment/iu.test(part.disposition));
}

test('Owner sends two ticked documents to a project contact; the email carries both files', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  const { sqlite } = createDatabase(process.env.JA_E2E_DATABASE_PATH!);
  try {
    const documents = sqlite
      .prepare(
        `SELECT id,original_filename name,byte_length bytes FROM document
         WHERE project_id=? AND state='committed' AND archived_at IS NULL AND original_filename IN (?,?)
         ORDER BY original_filename`,
      )
      .all(PROJECT_ID, ...FILES) as Array<{ id: string; name: string; bytes: number }>;
    expect(documents).toHaveLength(2);
    const startedAt = new Date(Date.now() - 1000).toISOString();

    await signIn(page, 'owner', portUrl());
    await page.goto(`${portUrl().href}/documents`);
    await page.waitForLoadState('networkidle');
    const bar = page.locator('[data-document-send-bar]');
    const sendSelected = bar.locator('[data-document-send-selected]');
    // A tick made before the page has hydrated is lost; tick again until the bar counts it.
    for (const [index, document] of documents.entries()) {
      const tick = page.locator(`[data-document-send-tick="${document.id}"] input[type="checkbox"]`);
      await tick.scrollIntoViewIfNeeded();
      await expect(async () => {
        if (await tick.isChecked()) await tick.uncheck();
        await tick.check();
        await expect(sendSelected).toHaveText(`Send selected (${index + 1})`, { timeout: 1000 });
      }).toPass({ timeout: 30_000 });
    }
    await expect(bar).toBeVisible();
    await expect(sendSelected).toHaveText('Send selected (2)');
    // Files of another project cannot be ticked now; the reason is written once, in the bar.
    const other = page.locator('[data-document-send-tick] input:disabled').first();
    await expect(other).toHaveAttribute('aria-describedby', 'document-send-bar-hint');
    await expect(page.locator('#document-send-bar-hint')).toHaveCount(1);
    await expect(page.locator('#document-send-bar-hint')).toContainText('Send or clear them');
    await shot(page, '1-ticked', project);

    await sendSelected.click();
    const dialog = page.locator('dialog[data-document-send-dialog]');
    await expect(dialog.locator('[data-document-send-form]')).toBeVisible({ timeout: 30_000 });
    for (const document of documents)
      await expect(dialog.locator(`[data-document-send-file="${document.id}"] input[type="checkbox"]`).first()).toBeChecked();
    // Only the contact picked here: remove any prefilled address, then tick Morgan Lee "To".
    const chips = dialog.locator('[data-document-send-chip] button');
    while ((await chips.count()) > 0) await chips.first().click();
    await dialog.getByRole('checkbox', { name: 'Send to: Morgan Lee', exact: true }).check();
    await expect(dialog.locator('[data-document-send-chip="to"]')).toHaveCount(1);
    // A distinct subject per viewport so each run is a new email, not "already sent".
    const subject = dialog.locator('[data-document-send-subject]');
    await subject.fill(`${await subject.inputValue()} (${project})`);
    await shot(page, '2-dialog', project);

    const previewed = page.waitForResponse((response) => response.url().includes('/documents/email-preview'));
    await dialog.locator('[data-document-send-review]').click();
    expect((await previewed).status()).toBe(200);
    const confirm = page.locator('[data-email-confirm-dialog]');
    await expect(confirm).toBeVisible();
    await expect(confirm.locator('[data-email-to]')).toHaveText('morgan.lee@northline.demo');
    for (const document of documents)
      await expect(confirm.locator(`[data-email-attachment="${document.id}"]`)).toContainText(document.name);
    await shot(page, '3-confirm', project);
    await confirm.locator('[data-email-confirm-send]').click();
    await expect(dialog.locator('[data-document-send-done]')).toBeVisible({ timeout: 30_000 });
    await expect(dialog.locator('[data-document-send-done]')).toContainText('morgan.lee@northline.demo');
    await shot(page, '4-done', project);
    await dialog.getByRole('button', { name: 'Close' }).last().click();
    // The sent files are unticked again.
    await expect(page.locator('[data-document-send-bar]')).toHaveCount(0);

    // Exactly one request was queued; deliver it to the local sink and read the message.
    const rows = sqlite
      .prepare('SELECT * FROM outbox_event WHERE topic=? AND created_at>=? ORDER BY created_at')
      .all(TOPIC, startedAt) as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    sqlite.prepare('UPDATE outbox_event SET attempts=1 WHERE id=?').run(row.id as string);
    const request = parseSignedOutboxRequest(
      JSON.stringify({
        eventId: row.id,
        topic: row.topic,
        aggregateId: row.aggregate_id,
        idempotencyKey: row.idempotency_key,
        attempts: 1,
        payload: JSON.parse(String(row.payload_json)),
      }),
    );
    const delivery = resolveMailDelivery(sqlite, request, undefined, { documentRoot: process.env.JA_E2E_DOCUMENT_ROOT });
    if (delivery === 'already-delivered') throw new Error('unexpected already-delivered');
    const sink = await startSmtpSink();
    try {
      await sendStalwartMail(delivery, {
        smtpUrl: `smtp://127.0.0.1:${sink.port}`,
        username: 'no-reply@j-aautomation.com',
        password: 'test-only-password-with-adequate-length',
        rejectUnauthorized: false,
      });
      expect(sink.messages()).toHaveLength(1);
      expect(sink.recipients.join(' ')).toContain('morgan.lee@northline.demo');
      const files = attachments(sink.messages()[0]!);
      expect(files.map((file) => file.filename).sort()).toEqual([...FILES].sort());
      expect(files.map((file) => file.contentType)).toEqual(['application/pdf', 'application/pdf']);
      expect(files.map((file) => file.bytes).sort()).toEqual(documents.map((document) => document.bytes).sort());
      testInfo.annotations.push({
        type: 'captured',
        description: JSON.stringify({ to: sink.recipients, attachments: files }),
      });
    } finally {
      await sink.close();
    }
  } finally {
    sqlite.close();
  }
});

test('A worker sees no send controls in Documents', async ({ page }, testInfo) => {
  await signIn(page, 'worker', portUrl());
  const response = await page.goto(`${portUrl().href}/documents`);
  await page.waitForLoadState('networkidle');
  expect(response?.status()).toBeLessThan(500);
  await expect(page.locator('[data-document-send-tick]')).toHaveCount(0);
  await expect(page.locator('[data-document-send-one]')).toHaveCount(0);
  await expect(page.locator('[data-document-send-bar]')).toHaveCount(0);
  await shot(page, '5-worker', testInfo.project.name);
  // The server refuses the send form for a worker too.
  const form = await page.request.get(`${portUrl().href}/api/projects/${PROJECT_ID}/documents/send-form`);
  expect(form.status()).toBe(403);
});
