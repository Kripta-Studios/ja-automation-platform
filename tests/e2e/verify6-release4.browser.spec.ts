import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import tls from 'node:tls';
import { DatabaseSync } from 'node:sqlite';
import { createDatabase } from '@ja/database';
import { invoicePdf } from '@ja/reporting';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  parseSignedOutboxRequest,
  resolveMailDelivery,
  sendStalwartMail,
} from '../../apps/portal/src/lib/server/outbox-mail-delivery.ts';
import { signIn } from './auth.js';

/**
 * Local-only verification (verify6) of release-4 send journeys in a real browser, run with
 * verify6-release4.browser.config.ts against a disposable demo-seeded database:
 *  7a owner "Change type" receipt -> Service report (work date) with the expense warning,
 *  7b worker upload with Type "Service report",
 *  5  invoice "Send to" with billed service reports pre-ticked, untick / Clear selection,
 *     confirm dialog, "Send email", delivered to an in-process SMTP sink,
 *  6  Documents "Send selected (N)" -> "Send project files" -> delivered to the sink.
 * Every step appends the on-screen English text to $JA_VERIFY6_SHOTS/labels.jsonl.
 */
test.skip(process.env.JA_DOCSEND_BROWSER !== '1', 'Local-only');
test.describe.configure({ mode: 'serial' });
test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'laptop-1280', 'Stateful: laptop only'));

const shots = process.env.JA_VERIFY6_SHOTS ?? '/tmp/claude-verify6-shots';
const port = process.env.JA_DOCSEND_PORT ?? '4387';
const app = new URL(`http://127.0.0.1:${port}/j-aautomation/app`);
const INVOICE_NUMBER = 'DEMO-2026-00001';
const REPORT_FILE = 'Informe_técnico_día_12 – Señal.pdf';
const RECEIPT_FILE = 'fuel-demo-receipt.pdf';
const NOTES_FILE = 'Site notes 14 Aug.pdf';
const tinyPdf = (tag: string) =>
  Buffer.from(
    `%PDF-1.4\n% ${tag}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`,
  );

const db = () => new DatabaseSync(process.env.JA_E2E_DATABASE_PATH!);
function one<T>(sql: string, ...args: Array<string | number | null>): T | undefined {
  const sqlite = db();
  try {
    return sqlite.prepare(sql).get(...args) as T | undefined;
  } finally {
    sqlite.close();
  }
}
const projectId = (number: string) => one<{ id: string }>('SELECT id FROM project WHERE project_number=?', number)!.id;
const sha = (bytes: Buffer | Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

async function shot(page: Page, name: string) {
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
}
async function record(step: string, what: string, target: Locator | string) {
  mkdirSync(shots, { recursive: true });
  const text =
    typeof target === 'string' ? target : await target.innerText({ timeout: 5000 }).catch((error) => `<<${String(error).slice(0, 160)}>>`);
  appendFileSync(join(shots, 'labels.jsonl'), JSON.stringify({ step, what, text }) + '\n');
}
async function visit(page: Page, url: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180_000 });
      await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined);
      return;
    } catch (error) {
      if (attempt >= 2) throw error;
    }
  }
}

/** A STARTTLS SMTP sink on 127.0.0.1 keeping every accepted message (as in document-send spec). */
async function startSmtpSink() {
  const directory = mkdtempSync(join(tmpdir(), 'claude-verify6-sink-'));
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
  const sinkPort = await new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port));
  });
  return {
    port: sinkPort,
    recipients,
    messages: () => messages.map((lines) => lines.join('\r\n')),
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function attachments(raw: string) {
  const boundary = /boundary="([^"]+)"/u.exec(raw)?.[1];
  if (!boundary) return [];
  return raw
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((part) => {
      const [head = '', ...rest] = part.replace(/^\r\n/u, '').split('\r\n\r\n');
      const headers = head.replace(/\r\n[ \t]+/gu, ' ');
      const parts = [...headers.matchAll(/filename\*(\d+)\*=([^;\r\n]+)/giu)]
        .sort((a, b) => Number(a[1]) - Number(b[1]))
        .map((m) => m[2]!.replace(/^UTF-8''/iu, ''))
        .join('');
      const star = /filename\*=UTF-8''([^;\r\n]+)/iu.exec(headers)?.[1] ?? (parts || undefined);
      const plainName = /filename="([^"]+)"/u.exec(headers)?.[1];
      return {
        disposition: /^Content-Disposition: (.*)$/imu.exec(headers)?.[1] ?? '',
        contentType: /^Content-Type: ([^;\r\n]+)/imu.exec(headers)?.[1] ?? '',
        filename: star ? decodeURIComponent(star) : (plainName ?? null),
        bytes: Buffer.from(rest.join('\r\n\r\n').trim().replace(/\r\n/gu, ''), 'base64').length,
      };
    })
    .filter((part) => /attachment/iu.test(part.disposition));
}
function headerOf(raw: string, name: string): string | null {
  const head = raw.split('\r\n\r\n')[0]!.replace(/\r\n[ \t]+/gu, ' ');
  return new RegExp(`^${name}: (.*)$`, 'imu').exec(head)?.[1] ?? null;
}

/** Deliver every queued email of `topic` since `since` to a local SMTP sink. */
async function deliver(topic: string, since: string) {
  const { sqlite } = createDatabase(process.env.JA_E2E_DATABASE_PATH!);
  const sink = await startSmtpSink();
  try {
    const rows = sqlite
      .prepare('SELECT * FROM outbox_event WHERE topic=? AND created_at>=? ORDER BY created_at')
      .all(topic, since) as Array<Record<string, unknown>>;
    for (const row of rows) {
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
      const delivery = resolveMailDelivery(sqlite, request, undefined, {
        documentRoot: process.env.JA_E2E_DOCUMENT_ROOT,
        replyTo: process.env.JA_VERIFY6_REPLY_TO || undefined,
      });
      if (delivery === 'already-delivered') continue;
      await sendStalwartMail(delivery, {
        smtpUrl: `smtp://127.0.0.1:${sink.port}`,
        username: 'no-reply@j-aautomation.com',
        password: 'test-only-password-with-adequate-length',
        rejectUnauthorized: false,
      });
    }
    const messages = sink.messages();
    mkdirSync(shots, { recursive: true });
    messages.forEach((message, index) => writeFileSync(join(shots, `${topic}-${index}.eml`), message));
    return { rows: rows.length, messages, recipients: [...sink.recipients] };
  } finally {
    await sink.close();
    sqlite.close();
  }
}
function summarize(raw: string) {
  const dispositions = [...raw.replace(/\r\n[ \t]+/gu, ' ').matchAll(/^Content-Disposition: attachment.*$/gimu)].map((m) => m[0]);
  return {
    from: headerOf(raw, 'From'),
    to: headerOf(raw, 'To'),
    cc: headerOf(raw, 'Cc'),
    replyTo: headerOf(raw, 'Reply-To'),
    subject: headerOf(raw, 'Subject'),
    dispositions,
    attachments: attachments(raw).map(({ filename, contentType, bytes }) => ({ filename, contentType, bytes })),
  };
}

/** The issued demo invoice has no rendered PDF in a fresh seed: render it locally once. */
function makeInvoicePdfReady(): string {
  const sqlite = db();
  try {
    const row = sqlite
      .prepare('SELECT id,snapshot_json,pdf_status FROM invoice WHERE invoice_number=?')
      .get(INVOICE_NUMBER) as { id: string; snapshot_json: string; pdf_status: string };
    if (row.pdf_status === 'ready') return row.id;
    const pdf = invoicePdf(JSON.parse(row.snapshot_json));
    const key = `invoices/${row.id}/original.pdf`;
    mkdirSync(dirname(join(process.env.JA_E2E_DOCUMENT_ROOT!, key)), { recursive: true });
    writeFileSync(join(process.env.JA_E2E_DOCUMENT_ROOT!, key), pdf);
    sqlite
      .prepare(
        "UPDATE invoice SET pdf_status='ready',pdf_storage_key=?,pdf_sha256=?,pdf_byte_length=?,pdf_generated_at=? WHERE id=?",
      )
      .run(key, sha(pdf), pdf.length, new Date().toISOString(), row.id);
    return row.id;
  } finally {
    sqlite.close();
  }
}

test('7a. Owner: Documents -> Change type (receipt -> Service report, work date)', async ({ page }) => {
  await signIn(page, 'owner', app);
  await visit(page, `${app.href}/documents?lang=en`);
  const doc = one<{ id: string }>(
    `SELECT d.id FROM document d JOIN project p ON p.id=d.project_id
     WHERE p.project_number='C-0002-P-002' AND d.original_filename=?`,
    RECEIPT_FILE,
  )!;
  const link = page.locator(`a[href*="reclassify=${doc.id}"]`).first();
  await link.scrollIntoViewIfNeeded();
  await record('7a', 'change type link', link);
  await record('7a', 'row of the receipt', page.locator(`[data-document-send-tick="${doc.id}"]`).locator('xpath=ancestor::*[self::article or self::li or self::tr][1]'));
  await shot(page, '7a-01-documents');
  await link.click();
  const panel = page.locator('[data-document-reclassify]');
  await expect(panel).toBeVisible({ timeout: 60_000 });
  await panel.scrollIntoViewIfNeeded();
  await record('7a', 'panel before', panel);
  await shot(page, '7a-02-change-type-form');
  await panel.locator('[data-document-kind]').selectOption('service_report');
  await expect(panel.locator('[data-document-work-date]')).toBeVisible();
  await panel.locator('input[name="workDateFrom"]').fill('2026-08-12');
  await record('7a', 'panel with service report', panel);
  const warning = panel.locator('[data-document-linked-expense]');
  await record('7a', 'linked expense warning count', String(await warning.count()));
  // Save without the tick first: the server must refuse.
  if (await warning.count()) {
    await panel.getByRole('button', { name: 'Save type' }).click();
    await page.waitForLoadState('networkidle');
    await record('7a', 'save without I understand tick', page.locator('[data-document-reclassify]'));
    await shot(page, '7a-03-without-tick');
    expect(one<{ artifact_type: string }>('SELECT artifact_type FROM document WHERE id=?', doc.id)?.artifact_type).toBe('receipt');
    await page.locator('[data-document-reclassify] [data-document-kind]').selectOption('service_report');
    await page.locator('[data-document-reclassify] input[name="workDateFrom"]').fill('2026-08-12');
    await page.locator('[data-document-reclassify] input[name="confirmLinkedExpense"]').check();
  }
  await page.locator('[data-document-reclassify] input[name="reason"]').fill('Uploaded as receipt by mistake');
  await shot(page, '7a-04-change-type-filled');
  await page.locator('[data-document-reclassify]').getByRole('button', { name: 'Save type' }).click();
  await page.waitForLoadState('networkidle');
  const status = page.locator('[data-document-reclassify] [role="status"]');
  await expect(status).toBeVisible({ timeout: 30_000 });
  await record('7a', 'after save', page.locator('[data-document-reclassify]'));
  await shot(page, '7a-05-saved');
  const row = one<{ artifact_type: string; artifact_metadata_json: string | null }>(
    'SELECT artifact_type, artifact_metadata_json FROM document WHERE id=?',
    doc.id,
  );
  await record('7a', 'db row', JSON.stringify(row));
  expect(row?.artifact_type).toBe('service_report');
  expect(row?.artifact_metadata_json ?? '').toContain('2026-08-12');
});

test('7b. Worker: Register a private artifact with Type "Service report"', async ({ page }) => {
  await signIn(page, 'worker2', app);
  await visit(page, `${app.href}/documents?lang=en`);
  const form = page.locator('form[action="?/uploadPrivateDocument"]');
  if (!(await form.isVisible())) {
    const toggle = page.locator('summary', { hasText: 'Register a private artifact' }).first();
    await record('7b', 'panel toggle', toggle);
    await toggle.click();
  }
  await expect(form).toBeVisible({ timeout: 60_000 });
  await form.scrollIntoViewIfNeeded();
  await record('7b', 'upload form', form);
  await shot(page, '7b-01-upload-form');
  await form.locator('select[name="projectId"]').selectOption(projectId('C-0002-P-002'));
  await form.locator('[data-document-kind]').selectOption('service_report');
  await form.locator('input[name="workDateFrom"]').fill('2026-08-12');
  await form.locator('textarea[name="description"]').fill('Service report for 12 August');
  await record('7b', 'upload form with service report', form);
  const pdf = tinyPdf('report-12');
  await form.locator('input[type="file"]').setInputFiles({ name: REPORT_FILE, mimeType: 'application/pdf', buffer: pdf });
  await shot(page, '7b-02-upload-filled');
  const submit = form.getByRole('button', { name: 'Upload and register hash' });
  await record('7b', 'submit button', submit);
  await submit.click();
  await page.waitForLoadState('networkidle');
  await expect
    .poll(() => one<{ n: number }>('SELECT count(*) n FROM document WHERE original_filename=?', REPORT_FILE)?.n, { timeout: 60_000 })
    .toBe(1);
  await page.waitForTimeout(1000);
  await shot(page, '7b-03-uploaded');
  await record('7b', 'after upload status/alerts', page.locator('[role="status"], [role="alert"]').first());
  const row = one<{ artifact_type: string; artifact_metadata_json: string | null; state: string }>(
    'SELECT artifact_type, artifact_metadata_json, state FROM document WHERE original_filename=?',
    REPORT_FILE,
  );
  await record('7b', 'db row', JSON.stringify(row));
  expect(row?.artifact_type).toBe('service_report');
  expect(row?.state).toBe('committed');
});

test('7c. Worker uploads "Other"; owner changes it to Service report (no expense link)', async ({ page }) => {
  await signIn(page, 'worker2', app);
  await visit(page, `${app.href}/documents?lang=en`);
  const form = page.locator('form[action="?/uploadPrivateDocument"]');
  if (!(await form.isVisible())) await page.locator('summary', { hasText: 'Register a private artifact' }).first().click();
  await expect(form).toBeVisible({ timeout: 60_000 });
  await form.locator('select[name="projectId"]').selectOption(projectId('C-0002-P-002'));
  await form.locator('[data-document-kind]').selectOption('other');
  await form.locator('input[name="artifactType"]').fill('Site notes');
  await form.locator('textarea[name="description"]').fill('Notes from the site, 14 August');
  await form.locator('input[type="file"]').setInputFiles({ name: NOTES_FILE, mimeType: 'application/pdf', buffer: tinyPdf('notes-14') });
  await form.getByRole('button', { name: 'Upload and register hash' }).click();
  await expect
    .poll(() => one<{ n: number }>('SELECT count(*) n FROM document WHERE original_filename=?', NOTES_FILE)?.n, { timeout: 60_000 })
    .toBe(1);
  const doc = one<{ id: string; artifact_type: string }>('SELECT id, artifact_type FROM document WHERE original_filename=?', NOTES_FILE)!;
  await record('7c', 'uploaded type', doc.artifact_type);
  await page.context().clearCookies();
  await signIn(page, 'owner', app);
  await visit(page, `${app.href}/documents?lang=en&reclassify=${doc.id}`);
  const panel = page.locator('[data-document-reclassify]');
  await expect(panel).toBeVisible({ timeout: 60_000 });
  await record('7c', 'panel', panel);
  await panel.locator('[data-document-kind]').selectOption('service_report');
  await panel.locator('input[name="workDateFrom"]').fill('2026-08-14');
  await panel.getByRole('button', { name: 'Save type' }).click();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[data-document-reclassify] [role="status"]')).toBeVisible({ timeout: 30_000 });
  await record('7c', 'after save', page.locator('[data-document-reclassify] [role="status"]'));
  await shot(page, '7c-01-saved');
  expect(one<{ artifact_type: string }>('SELECT artifact_type FROM document WHERE id=?', doc.id)?.artifact_type).toBe('service_report');
});

test('5. Invoice -> Send to: billed service reports pre-ticked, untick, clear, send', async ({ page }) => {
  const invoiceId = makeInvoicePdfReady();
  const fuel = one<{ id: string }>('SELECT id FROM document WHERE original_filename=? AND project_id=?', RECEIPT_FILE, projectId('C-0002-P-002'))!.id;
  const report = one<{ id: string }>('SELECT id FROM document WHERE original_filename=?', REPORT_FILE)!.id;
  const notes = one<{ id: string }>('SELECT id FROM document WHERE original_filename=?', NOTES_FILE)!.id;
  const since = new Date(Date.now() - 1000).toISOString();
  await signIn(page, 'owner', app);
  await visit(page, `${app.href}/billing/invoices/${invoiceId}?lang=en`);
  const panel = page.locator('[data-invoice-send-panel]');
  await expect(panel).toBeVisible({ timeout: 60_000 });
  await panel.scrollIntoViewIfNeeded();
  await record('5', 'send panel summary', panel.locator('summary').first());
  await shot(page, '5-01-invoice');
  await expect(async () => {
    if (!(await panel.evaluate((el) => (el as HTMLDetailsElement).open))) await panel.locator('summary').first().click();
    await expect(panel.locator('[data-invoice-send-form]')).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 60_000 });
  const attach = panel.locator('[data-invoice-send-attach]');
  await expect(attach).toBeVisible({ timeout: 60_000 });
  await record('5', 'attach summary', attach.locator('summary'));
  if (!(await attach.evaluate((el) => (el as HTMLDetailsElement).open))) await attach.locator('summary').click();
  const picker = attach.locator('[data-document-attach-picker]');
  await expect(picker).toBeVisible();
  await record('5', 'picker', picker);
  await record('5', 'send form', panel.locator('[data-invoice-send-form]'));
  await shot(page, '5-02-send-open');
  const check = (id: string) => picker.locator(`[data-document-attach-check="${id}"]`);
  const ticked = await picker.locator('[data-document-attach-check]:checked').evaluateAll((els) => els.map((el) => el.getAttribute('data-document-attach-check')));
  await record('5', 'pre-ticked ids', JSON.stringify({ ticked, fuel, report, notes }));
  await record('5', 'notes row', picker.locator(`[data-document-attach-row="${notes}"]`));
  expect.soft(await check(notes).isChecked(), 'reclassified (unlinked) report pre-ticked').toBe(true);
  await record('5', 'fuel row', picker.locator(`[data-document-attach-row="${fuel}"]`));
  await record('5', 'report row', picker.locator(`[data-document-attach-row="${report}"]`));
  await expect(check(report)).toBeChecked();
  // By design (document-email.ts) a file that is still the receipt of an unbilled expense stays
  // "sensitive" and in the Receipts group, so it is never ticked by default: recorded, not asserted.
  await record('5', 'fuel (reclassified, still an expense receipt) pre-ticked?', String(await check(fuel).isChecked()));
  // Untick one: the summary count drops.
  await check(report).uncheck();
  await expect(check(report)).not.toBeChecked();
  await expect(attach.locator('summary')).toHaveText('Attach project files (1 of 8 chosen)');
  await page.waitForTimeout(1000);
  await record('5', 'report checkbox after untick + 1s', String(await check(report).isChecked()));
  await record('5', 'summary after untick + 1s', attach.locator('summary'));
  // As a person would: click the file name (the label) to tick and untick it again.
  const name = picker.locator(`[data-document-attach-row="${report}"] .attach-picker__name`);
  await name.click();
  await page.waitForTimeout(500);
  await record('5', 'after clicking name once', `${await check(report).isChecked()} | ${await attach.locator('summary').innerText()}`);
  await name.click();
  await page.waitForTimeout(500);
  await record('5', 'after clicking name twice', `${await check(report).isChecked()} | ${await attach.locator('summary').innerText()}`);
  await shot(page, '5-02b-after-untick');
  await record('5', 'summary after untick', attach.locator('summary'));
  await record('5', 'meter after untick', picker.locator('[data-document-attach-meter]'));
  // Clear selection: nothing chosen.
  await picker.getByRole('button', { name: 'Clear selection' }).click();
  await expect(picker.locator('[data-document-attach-check]:checked')).toHaveCount(0);
  await expect(attach.locator('summary')).toHaveText('Attach project files (8 available)');
  await record('5', 'summary after Clear selection', attach.locator('summary'));
  await shot(page, '5-03-cleared');
  await check(report).check();
  await check(fuel).check();
  await check(notes).check();
  for (const id of [report, fuel, notes]) {
    const ok = picker.locator(`[data-document-attach-sensitive-ok="${id}"]`);
    if (await ok.count()) {
      await record('5', `sensitive tick ${id}`, ok.locator('xpath=..'));
      await ok.check();
    }
  }
  // Recipients: only one To address (local sink anyway).
  const chips = panel.locator('[data-invoice-send-chip] button');
  await record('5', 'prefilled chips', String(await panel.locator('[data-invoice-send-chip]').allInnerTexts()));
  while ((await chips.count()) > 0) await chips.first().click();
  const copyMe = panel.locator('[data-invoice-send-copy-me]');
  if ((await copyMe.count()) && (await copyMe.isChecked())) await copyMe.uncheck();
  await panel.locator('[data-invoice-send-input="to"]').fill('ap.verify6@example.test');
  await panel.locator('[data-invoice-send-input="to"]').press('Enter');
  await expect(panel.locator('[data-invoice-send-chip="to"]')).toHaveCount(1);
  await shot(page, '5-04-ready');
  const sendButton = panel.locator('[data-invoice-send]');
  await record('5', 'send button', sendButton);
  await sendButton.click();
  const confirm = page.locator('[data-email-confirm-dialog]');
  await expect(confirm).toBeVisible({ timeout: 60_000 });
  await record('5', 'confirm dialog', confirm);
  await expect(confirm.locator(`[data-email-attachment="${report}"]`)).toContainText(REPORT_FILE);
  await expect(confirm.locator(`[data-email-attachment="${fuel}"]`)).toContainText(RECEIPT_FILE);
  await expect(confirm.locator('[data-email-attachment="invoice"]')).toHaveCount(1);
  await shot(page, '5-05-confirm');
  await confirm.locator('[data-email-confirm-send]').click();
  const done = panel.locator('[data-invoice-send-done]').or(page.locator('[data-invoice-lifecycle-notice]'));
  await expect(done.first()).toBeVisible({ timeout: 60_000 });
  await record('5', 'after Send email', done.first());
  await shot(page, '5-06-sent');
  const result = await deliver('invoice.email.requested', since);
  const summaries = result.messages.map(summarize);
  await record('5', 'smtp', JSON.stringify({ rows: result.rows, recipients: result.recipients, summaries }));
  expect(result.messages).toHaveLength(1);
  const names = summaries[0]!.attachments.map((file) => file.filename);
  expect(names).toContain(REPORT_FILE);
  expect(names).toContain(RECEIPT_FILE);
  expect(names).toContain(NOTES_FILE);
  expect(names).toHaveLength(4);
  expect(summaries[0]!.dispositions.join('\n')).toContain("filename*=UTF-8''");
  expect(summaries[0]!.replyTo).toBeTruthy();
});

test('6. Documents -> Send selected (N) -> Send project files -> Send email', async ({ page }) => {
  const project = projectId('C-0002-P-002');
  const docs = ['airfare-ticket-demo.pdf', 'meals-demo-receipt.pdf', REPORT_FILE].map(
    (name) => one<{ id: string; bytes: number }>('SELECT id, byte_length bytes FROM document WHERE original_filename=? AND project_id=?', name, project)!,
  );
  const since = new Date(Date.now() - 1000).toISOString();
  await signIn(page, 'owner', app);
  await visit(page, `${app.href}/documents?lang=en`);
  const bar = page.locator('[data-document-send-bar]');
  const sendSelected = bar.locator('[data-document-send-selected]');
  for (const [index, document] of docs.entries()) {
    const tick = page.locator(`[data-document-send-tick="${document.id}"] input[type="checkbox"]`);
    await tick.scrollIntoViewIfNeeded();
    if (index === 0) await record('6', 'tick label', page.locator(`[data-document-send-tick="${document.id}"]`));
    await expect(async () => {
      if (await tick.isChecked()) await tick.uncheck();
      await tick.check();
      await expect(sendSelected).toHaveText(`Send selected (${index + 1})`, { timeout: 1000 });
    }).toPass({ timeout: 30_000 });
  }
  await record('6', 'bottom bar', bar);
  await shot(page, '6-01-ticked');
  await sendSelected.click();
  const dialog = page.locator('dialog[data-document-send-dialog]');
  await expect(dialog.locator('[data-document-send-form]')).toBeVisible({ timeout: 60_000 });
  await record('6', 'dialog', dialog);
  const chips = dialog.locator('[data-document-send-chip] button');
  await record('6', 'prefilled chips', String(await dialog.locator('[data-document-send-chip]').allInnerTexts()));
  while ((await chips.count()) > 0) await chips.first().click();
  const toBoxes = dialog.getByRole('checkbox', { name: /^Send to: /u });
  await record('6', 'send-to checkbox count', String(await toBoxes.count()));
  await toBoxes.first().check();
  for (const document of docs) {
    const ok = dialog.locator(`[data-document-send-sensitive-ok="${document.id}"]`);
    if (await ok.count()) await ok.check();
  }
  await shot(page, '6-02-dialog');
  const review = dialog.locator('[data-document-send-review]');
  await record('6', 'review button', review);
  await review.click();
  const confirm = page.locator('[data-email-confirm-dialog]').last();
  await expect(confirm).toBeVisible({ timeout: 60_000 });
  await record('6', 'confirm dialog', confirm);
  for (const document of docs) await expect(confirm.locator(`[data-email-attachment="${document.id}"]`)).toHaveCount(1);
  await shot(page, '6-03-confirm');
  await confirm.locator('[data-email-confirm-send]').click();
  await expect(dialog.locator('[data-document-send-done]')).toBeVisible({ timeout: 60_000 });
  await record('6', 'done', dialog.locator('[data-document-send-done]'));
  await shot(page, '6-04-done');
  const result = await deliver('project-documents.email.requested', since);
  const summaries = result.messages.map(summarize);
  await record('6', 'smtp', JSON.stringify({ rows: result.rows, recipients: result.recipients, summaries }));
  expect(result.messages).toHaveLength(1);
  expect(summaries[0]!.attachments.map((file) => file.filename).sort()).toEqual(
    ['airfare-ticket-demo.pdf', 'meals-demo-receipt.pdf', REPORT_FILE].sort(),
  );
});
