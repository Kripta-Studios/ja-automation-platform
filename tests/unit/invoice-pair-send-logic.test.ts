import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PAIR_UNCLEAR_OWNER_ONLY,
  fileOnBothInvoices,
  pairSendAnswer,
  pairPreviewQuery,
  pairSendBody,
  pickerSelection,
  readPairDocuments,
  sameSelection,
  selectionFromPreview,
} from '../../apps/portal/src/lib/portal/invoice-actions/pair-send-logic';
import { PAIR_SEND_COPY_KEYS, pairSendText } from '../../apps/portal/src/lib/portal/invoice-actions/pair-send-copy';
import {
  INVOICE_RECEIPTS_OVERFLOW_LINE,
  invoiceAttachmentLines,
  invoiceEmailPreview,
} from '../../packages/database/src/core/email-preview';

const doc = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  projectId: 'p1',
  filename: `${id}.pdf`,
  mediaType: 'application/pdf',
  byteLength: 1000,
  group: 'report',
  createdAt: '2026-12-01T00:00:00.000Z',
  sensitive: false,
  selectable: true,
  block: null,
  ...extra,
});

describe('pair send: the person\'s file choice', () => {
  const answer = [
    { invoiceId: 'hours', documents: [doc('r1', { defaultSelected: true }), doc('s1', { sensitive: true })], receiptsSummary: { count: 2 } },
    { invoiceId: 'expenses', documents: [doc('r1', { defaultReason: 'sent_with' }), doc('blocked', { selectable: false, block: 'too_large' })] },
  ];

  it('reads both lists in the order of the ids', () => {
    const lists = readPairDocuments(answer, ['expenses', 'hours']);
    expect(lists.map((list) => list.invoiceId)).toEqual(['expenses', 'hours']);
    expect(lists[1]!.receiptsInPdf).toBe(2);
    expect(lists[0]!.documents.map((document) => document.id)).toEqual(['r1', 'blocked']);
    expect(readPairDocuments(null, ['a', 'b']).map((list) => list.documents)).toEqual([[], []]);
  });

  it('starts from the files of the server preview; the receipts second file is never a tick', () => {
    const [hours] = readPairDocuments(answer, ['hours', 'expenses']);
    expect(selectionFromPreview(hours!.documents, ['overflow-id', 'r1'])).toEqual({ ids: ['r1'], ok: [] });
    expect(selectionFromPreview(hours!.documents, ['s1'], ['s1', 'r1'])).toEqual({ ids: ['s1'], ok: ['s1'] });
  });

  it('an unticked default counts as a change; order alone does not', () => {
    const [hours] = readPairDocuments(answer, ['hours', 'expenses']);
    const shown = { ids: ['r1'], ok: [] };
    expect(sameSelection(pickerSelection(hours!.documents, ['r1'], []), shown)).toBe(true);
    expect(sameSelection(pickerSelection(hours!.documents, [], []), shown)).toBe(false);
    expect(sameSelection({ ids: ['a', 'b'], ok: [] }, { ids: ['b', 'a'], ok: [] })).toBe(true);
    expect(sameSelection({ ids: ['s1'], ok: ['s1'] }, { ids: ['s1'], ok: [] })).toBe(false);
  });

  it('finds a file ticked on both invoices', () => {
    expect(fileOnBothInvoices([{ ids: ['r1'], ok: [] }, { ids: ['x', 'r1'], ok: [] }])).toBe('r1');
    expect(fileOnBothInvoices([{ ids: ['r1'], ok: [] }, { ids: [], ok: [] }])).toBeNull();
  });

  it('the preview query marks an explicit (maybe empty) choice; the first load has none', () => {
    expect(pairPreviewQuery(['a', 'b'], null)).toBe('id=a&id=b');
    expect(pairPreviewQuery(['a', 'b'], [{ ids: [], ok: [] }, { ids: [], ok: [] }])).toBe('id=a&id=b&docsChosen=1');
    expect(
      new URLSearchParams(pairPreviewQuery(['a', 'b'], [{ ids: ['d1', 'd2'], ok: ['d2'] }, { ids: ['d3'], ok: [] }])).toString(),
    ).toBe('id=a&id=b&docsChosen=1&doc0=d1&doc0=d2&sensitiveOk0=d2&doc1=d3');
  });

  it('the send always posts both file lists, empty ones included', () => {
    const body = pairSendBody(
      [
        { invoiceId: 'a', fingerprint: 'f'.repeat(64) },
        { invoiceId: 'b', fingerprint: 'e'.repeat(64) },
      ],
      [{ ids: [], ok: [] }, { ids: ['d1'], ok: ['d1'] }],
    );
    expect(body).toEqual({
      emailConfirmed: true,
      invoices: [
        { invoiceId: 'a', fingerprint: 'f'.repeat(64), documentIds: [], sensitiveConfirmedIds: [] },
        { invoiceId: 'b', fingerprint: 'e'.repeat(64), documentIds: ['d1'], sensitiveConfirmedIds: ['d1'] },
      ],
    });
  });

  it('copy exists in en, es and pt with the same placeholders', () => {
    for (const key of PAIR_SEND_COPY_KEYS) {
      const en = pairSendText('en', key);
      const es = pairSendText('es', key);
      const pt = pairSendText('pt', key);
      expect(es).not.toBe(en);
      expect(pt).not.toBe(en);
      const marks = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      expect(marks(es)).toEqual(marks(en));
      expect(marks(pt)).toEqual(marks(en));
    }
  });

  it('the pair review shows the same picker and posts the explicit lists', () => {
    const source = readFileSync('apps/portal/src/lib/portal/invoice-actions/InvoicePairSendReview.svelte', 'utf8');
    expect(source).toContain('<DocumentAttachPicker');
    expect(source).toContain('pairSendBody(previews, previewed)');
    expect(source).toContain('data-quick-invoice-send-both');
  });
});

describe('pair send: already sent / unclear, "Send again"', () => {
  it('reads the send answer', () => {
    expect(pairSendAnswer(200, { deliveries: [] })).toEqual({ kind: 'sent', reused: [], queued: 0 });
    expect(
      pairSendAnswer(200, {
        deliveries: [
          { invoiceId: 'a', deliveries: [{ recipient: 'a@x.test', reused: true }, { recipient: 'b@x.test', status: 'queued' }] },
          { invoiceId: 'b', deliveries: [{ recipient: 'a@x.test', reused: true }] },
        ],
      }),
    ).toEqual({ kind: 'sent', reused: ['a@x.test'], queued: 1 });
    expect(pairSendAnswer(409, { code: 'INVOICE_EMAIL_PAIR_ALREADY_SENT', reusedTo: ['a@x.test', 3] })).toEqual({
      kind: 'reused',
      list: ['a@x.test'],
      ownerOnly: false,
    });
    expect(pairSendAnswer(409, { code: 'INVOICE_EMAIL_PAIR_UNCLEAR', reusedTo: [] })).toMatchObject({ kind: 'unclear' });
    expect(pairSendAnswer(403, { message: PAIR_UNCLEAR_OWNER_ONLY })).toMatchObject({ kind: 'unclear', ownerOnly: true });
    expect(pairSendAnswer(403, { message: 'Forbidden' })).toEqual({ kind: 'failed' });
    expect(pairSendAnswer(409, { message: 'stale' })).toEqual({ kind: 'failed' });
    expect(pairSendAnswer(500, null)).toEqual({ kind: 'failed' });
  });

  it('the owner-only text is the server text', () => {
    const form = readFileSync('apps/portal/src/lib/server/invoice-email-form.ts', 'utf8');
    expect(form).toContain(`'${PAIR_UNCLEAR_OWNER_ONLY}'`);
  });

  it('the review offers "Send again" and posts a nonce only after it', () => {
    const source = readFileSync('apps/portal/src/lib/portal/invoice-actions/InvoicePairSendReview.svelte', 'utf8');
    expect(source).toContain('onclick={reviewAgain}');
    expect(source).toContain('...(resendNonce ? { resendNonce } : {})');
    expect(source).toContain("sendAgainText(locale, 'unclearOwner')");
  });
});

describe('invoice e-mail text: project files vs. the receipts second file', () => {
  const base = { invoiceNumber: 'CP-1', recipient: 'a@example.test', pdfSha256: 'a'.repeat(64), pdfByteLength: 10 };
  const report = { filename: 'Report.pdf', byteLength: 5, sha256: 'b'.repeat(64), documentId: 'r1' };
  const overflow = { filename: 'CP-1-receipts.pdf', byteLength: 7, sha256: 'c'.repeat(64), documentId: 'o1', origin: 'receipts_overflow' };

  it('counts only the chosen project files and names the receipts file separately', () => {
    expect(invoiceAttachmentLines([overflow, report])).toEqual(['Also attached: 1 project file.', INVOICE_RECEIPTS_OVERFLOW_LINE]);
    expect(invoiceAttachmentLines([overflow])).toEqual([INVOICE_RECEIPTS_OVERFLOW_LINE]);
    expect(invoiceAttachmentLines([report, { ...report, documentId: 'r2' }])).toEqual(['Also attached: 2 project files.']);
    expect(invoiceAttachmentLines([])).toEqual([]);
  });

  it('project files only: the text is unchanged (pending rows still verify)', () => {
    expect(invoiceEmailPreview({ ...base, documents: [report] }).body).toBe(
      'Please find your J&A Automation invoice attached.\n\nAlso attached: 1 project file.',
    );
    expect(invoiceEmailPreview({ ...base, documents: [{ filename: 'X.pdf', byteLength: 1, sha256: 'd'.repeat(64) }] }).body).toContain(
      'Also attached: 1 project file.',
    );
  });

  it('the mail worker shape (no documentId, bytes in content) gives the same text and attachments', () => {
    const queued = invoiceEmailPreview({ ...base, documents: [overflow, report] });
    const worker = invoiceEmailPreview({
      ...base,
      documents: [
        { filename: overflow.filename, byteLength: 7, sha256: overflow.sha256, content: Buffer.from('x') } as never,
        { ...report, content: Buffer.from('y') } as never,
      ],
    });
    expect(worker).toEqual(queued);
    expect(queued.body).toBe(
      `Please find your J&A Automation invoice attached.\n\nAlso attached: 1 project file.\n${INVOICE_RECEIPTS_OVERFLOW_LINE}`,
    );
  });
});
