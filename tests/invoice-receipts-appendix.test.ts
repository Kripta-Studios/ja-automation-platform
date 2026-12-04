import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { PDFArray, PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  appendInvoiceReceipts,
  type InvoiceReceiptFile,
} from '../packages/reporting/src/invoice-receipts-appendix.ts';

/** Plan 04 §11: receipts appended at the end of an issued expenses invoice. */

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function textPdf(pages: readonly string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) doc.addPage([595.28, 841.89]).drawText(text, { x: 50, y: 700, font });
  return doc.save();
}

const image = (color: string, format: 'jpeg' | 'png') =>
  sharp({ create: { width: 300, height: 200, channels: 3, background: color } })
    [format]()
    .toBuffer()
    .then((buffer) => new Uint8Array(buffer));

/** Text drawn on one page (pdf-lib writes standard-font text as hex strings). */
function pageText(doc: PDFDocument, index: number): string {
  const page = doc.getPage(index);
  const contents = page.node.Contents();
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => doc.context.lookup(ref))
      : [contents];
  let text = '';
  for (const stream of streams) {
    if (!(stream instanceof PDFRawStream)) continue;
    const filter = stream.dict.get(PDFName.of('Filter'));
    const raw = stream.getContents();
    const body = Buffer.from(filter ? inflateSync(raw) : raw).toString('latin1');
    for (const match of body.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/gu))
      // WinAnsi is latin1 except for a few code points such as the em dash (0x97).
      text += Buffer.from(match[1]!, 'hex').toString('latin1').replace(/\x97/gu, '—') + '\n';
  }
  return text;
}

type Item = {
  expenseId: string;
  documentId: string | null;
  sha256: string | null;
  byteLength: number | null;
  mediaType: string | null;
  category: string;
  spentOn: string;
  amountMinor: string;
  currency: string;
  sensitive: boolean;
  included: boolean;
  reason?: string;
};

function fixture(
  receipts: ReadonlyArray<
    { bytes: Uint8Array; mediaType: string } | { reason: string; sensitive?: boolean }
  >,
  locale = 'en',
) {
  const store = new Map<string, Uint8Array>();
  const files: InvoiceReceiptFile[] = [];
  const items: Item[] = receipts.map((receipt, index) => {
    const base = {
      expenseId: `expense-${index + 1}`,
      category: index === 0 ? 'Ground transport' : 'Meals',
      spentOn: `2026-11-0${index + 1}`,
      amountMinor: String(5006 + index),
      currency: 'USD',
    };
    if ('reason' in receipt)
      return {
        ...base,
        documentId: receipt.reason === 'missing' ? null : `document-${index + 1}`,
        sha256: null,
        byteLength: null,
        mediaType: receipt.reason === 'unsupported_type' ? 'image/heic' : null,
        sensitive: receipt.sensitive ?? false,
        included: false,
        reason: receipt.reason,
      };
    const documentId = `document-${index + 1}`;
    const storageKey = `documents/receipts/${documentId}`;
    store.set(storageKey, receipt.bytes);
    files.push({
      documentId,
      storageKey,
      sha256: sha(receipt.bytes),
      byteLength: receipt.bytes.byteLength,
      mediaType: receipt.mediaType,
    });
    return {
      ...base,
      documentId,
      sha256: sha(receipt.bytes),
      byteLength: receipt.bytes.byteLength,
      mediaType: receipt.mediaType,
      sensitive: false,
      included: true,
    };
  });
  const snapshot = {
    locale,
    invoiceNumber: 'CP-TEST-001',
    receiptsAppendix: { version: 1 as const, included: true, printMissingNote: true, items },
  };
  const reads: string[] = [];
  const sources = {
    files: () => files,
    read: (key: string) => {
      reads.push(key);
      const bytes = store.get(key);
      if (!bytes) throw new Error('missing file');
      return bytes;
    },
  };
  return { snapshot, sources, reads, store };
}

describe('invoice receipts appendix', () => {
  it('appends two image receipts and a two-page PDF receipt after the invoice, in line order', async () => {
    const invoice = await textPdf(['Invoice page 1', 'Invoice page 2']);
    const pdfReceipt = await textPdf(['Hotel folio 1', 'Hotel folio 2']);
    const { snapshot, sources } = fixture([
      { bytes: await image('#ff0000', 'jpeg'), mediaType: 'image/jpeg' },
      { bytes: await image('#00ff00', 'png'), mediaType: 'image/png' },
      { bytes: pdfReceipt, mediaType: 'application/pdf' },
    ]);
    const result = appendInvoiceReceipts(invoice, snapshot, sources);
    const merged = await PDFDocument.load(result.bytes);
    // 2 invoice pages + 1 + 1 image pages + 2 PDF receipt pages; no missing note.
    expect(merged.getPageCount()).toBe(6);
    expect(pageText(merged, 0)).toContain('Invoice page 1');
    expect(pageText(merged, 1)).toContain('Invoice page 2');
    expect(pageText(merged, 2)).toContain(
      'Receipt 1 of 3 · Ground transport · 1 Nov 2026 · 50.06 USD',
    );
    expect(pageText(merged, 3)).toContain('Receipt 2 of 3 · Meals · 2 Nov 2026 · 50.07 USD');
    expect(pageText(merged, 4)).toContain('Receipt 3 of 3 · Meals · 3 Nov 2026 · 50.08 USD (1/2)');
    expect(pageText(merged, 5)).toContain('Receipt 3 of 3 · Meals · 3 Nov 2026 · 50.08 USD (2/2)');
    expect(result.manifest.map((item) => [item.expenseId, item.status, item.pages])).toEqual([
      ['expense-1', 'appended', 1],
      ['expense-2', 'appended', 1],
      ['expense-3', 'appended', 2],
    ]);
    expect(result.separateReceipts).toBeUndefined();
    // Re-rendering the same snapshot and files gives the same bytes (frozen artifact).
    expect(sha(appendInvoiceReceipts(invoice, snapshot, sources).bytes)).toBe(sha(result.bytes));
  });

  it('lists missing, HEIC and unreadable receipts on a note page and still produces the invoice', async () => {
    const invoice = await textPdf(['Invoice page 1']);
    const { snapshot, sources } = fixture(
      [
        { reason: 'missing' },
        { bytes: await image('#0000ff', 'jpeg'), mediaType: 'image/jpeg' },
        { reason: 'unsupported_type' },
        {
          bytes: new TextEncoder().encode('%PDF-1.7 not really a pdf'),
          mediaType: 'application/pdf',
        },
        { reason: 'sensitive', sensitive: true },
      ],
      'es',
    );
    const result = appendInvoiceReceipts(invoice, snapshot, sources);
    const merged = await PDFDocument.load(result.bytes);
    // Invoice, note page, the one readable receipt.
    expect(merged.getPageCount()).toBe(3);
    const note = pageText(merged, 1);
    expect(note).toContain('Gastos sin recibo');
    expect(note).toContain('3 gastos no tienen recibo.');
    expect(note).toContain('Transporte terrestre · 1 nov 2026 · 50.06 USD — No se envió recibo');
    expect(note).toContain(
      'Comidas · 3 nov 2026 · 50.08 USD — No se puede adjuntar (tipo de archivo)',
    );
    expect(note).toContain('Comidas · 4 nov 2026 · 50.09 USD — No se pudo leer el archivo');
    // A private receipt the owner did not tick is neither attached nor described to the client.
    expect(note).not.toContain('50.10');
    expect(pageText(merged, 2)).toContain('Recibo 1 de 1 · Comidas · 2 nov 2026 · 50.07 USD');
    expect(result.manifest.map((item) => [item.status, item.reason ?? null])).toEqual([
      ['listed', 'missing'],
      ['appended', null],
      ['listed', 'unsupported_type'],
      ['listed', 'unreadable'],
      ['omitted', 'sensitive'],
    ]);
  });

  it('returns an hours invoice untouched without reading any receipt', async () => {
    const invoice = await textPdf(['Hours invoice']);
    let asked = false;
    const result = appendInvoiceReceipts(
      invoice,
      { locale: 'en', invoiceNumber: 'CP-HOURS-001', lines: [] },
      {
        files: () => {
          asked = true;
          return [];
        },
        read: () => {
          asked = true;
          return new Uint8Array();
        },
      },
    );
    expect(result.bytes).toBe(invoice);
    expect(asked).toBe(false);
  });

  it('stops instead of producing a different file when a frozen receipt changed', async () => {
    const invoice = await textPdf(['Invoice']);
    const { snapshot, sources, store } = fixture([
      { bytes: await image('#ff0000', 'jpeg'), mediaType: 'image/jpeg' },
    ]);
    const replaced = await image('#00ff00', 'jpeg');
    const [key] = [...store.keys()];
    store.set(key!, replaced);
    expect(() => appendInvoiceReceipts(invoice, snapshot, sources)).toThrow(/frozen sha256/u);
  });

  it('sends the receipts as a second file when they do not fit under the size limit', async () => {
    const invoice = await textPdf(['Invoice page 1']);
    const { snapshot, sources } = fixture([
      { bytes: await image('#ff0000', 'jpeg'), mediaType: 'image/jpeg' },
      { bytes: await textPdf(['Folio']), mediaType: 'application/pdf' },
    ]);
    const result = appendInvoiceReceipts(invoice, snapshot, {
      ...sources,
      maxBytes: 1024,
      separateFileName: 'CP-TEST-001-receipts.pdf',
    });
    expect(result.separateReceipts).toBeDefined();
    const receipts = await PDFDocument.load(result.separateReceipts!);
    expect(receipts.getPageCount()).toBe(2);
    expect(pageText(receipts, 0)).toContain('Receipt 1 of 2');
    const merged = await PDFDocument.load(result.bytes);
    expect(merged.getPageCount()).toBe(2);
    const note = pageText(merged, 1);
    expect(note).toContain('Receipts sent as a separate file');
    expect(note).toContain('CP-TEST-001-receipts.pdf');
    expect(note.replace(/\s+/gu, '')).toContain(sha(result.separateReceipts!));
  });
});
