import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expenseCategoryWord } from '@ja/invoice-templates';
import { formatMinorPlain } from '@ja/money';

/**
 * Receipts appendix of an issued invoice (plan 04 §11, owner answer 19): the receipts of the
 * invoice's expense lines are appended after the invoice pages, in line order. Images become one
 * captioned A4 page each, PDF receipts keep their pages (each on a captioned A4 page), and an
 * expense without a usable receipt is listed on a short note page; the invoice still issues.
 *
 * The receipts to use are frozen in the issued snapshot (`receiptsAppendix`, document id + sha256).
 * A file whose bytes no longer match stops the render; a re-render of the same snapshot produces
 * the same bytes. Snapshots without the key (hours invoices, everything issued before R3) return
 * the invoice bytes untouched.
 *
 * pdf-lib and sharp are asynchronous while the artifact job contract is synchronous, so the merge
 * runs in a short-lived child Node process, the same way the Chromium render does.
 */

export const RECEIPTS_APPENDIX_MAX_BYTES = 15 * 1024 * 1024;

type Locale = 'en' | 'es' | 'pt';

export type ReceiptsAppendixItem = Readonly<{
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
}>;

export type ReceiptsAppendixSnapshot = Readonly<{
  version: 1;
  included: boolean;
  printMissingNote: boolean;
  items: readonly ReceiptsAppendixItem[];
}>;

export type InvoiceReceiptFile = Readonly<{
  documentId: string;
  storageKey: string;
  sha256: string;
  byteLength: number;
  mediaType: string;
}>;

export type ReceiptsAppendixManifestItem = Readonly<{
  expenseId: string;
  documentId: string | null;
  sha256: string | null;
  status: 'appended' | 'listed' | 'omitted';
  pages: number;
  reason?: string;
}>;

export type ReceiptsAppendixResult = Readonly<{
  bytes: Uint8Array;
  /** Present only when the receipts did not fit under the size limit (plan 04 §11.6). */
  separateReceipts?: Uint8Array;
  manifest: readonly ReceiptsAppendixManifestItem[];
}>;

export type ReceiptsAppendixSources = Readonly<{
  /** Frozen receipt locations for this invoice (authorized by the issued snapshot). */
  files: () => readonly InvoiceReceiptFile[];
  /** Read one private stored file. */
  read: (storageKey: string) => Uint8Array;
  /** File name printed when the receipts travel as a second file. */
  separateFileName?: string;
  maxBytes?: number;
}>;

export function receiptsAppendixOf(snapshot: unknown): ReceiptsAppendixSnapshot | undefined {
  if (typeof snapshot !== 'object' || snapshot === null) return undefined;
  const value = (snapshot as Record<string, unknown>).receiptsAppendix;
  if (typeof value !== 'object' || value === null) return undefined;
  const appendix = value as ReceiptsAppendixSnapshot;
  if (appendix.version !== 1 || !Array.isArray(appendix.items))
    throw new Error('Unsupported receipts appendix snapshot');
  return appendix;
}

const MONTHS: Readonly<Record<Locale, readonly string[]>> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'],
  pt: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],
};

const TEXTS: Readonly<
  Record<
    Locale,
    Readonly<{
      receipt: string;
      of: string;
      missingTitle: string;
      missingOne: string;
      missingMany: string;
      reasons: Readonly<Record<string, string>>;
      separateTitle: string;
      separateBody: string;
    }>
  >
> = {
  en: {
    receipt: 'Receipt',
    of: 'of',
    missingTitle: 'Expenses without a receipt',
    missingOne: '1 expense has no receipt.',
    missingMany: '{count} expenses have no receipt.',
    reasons: {
      missing: 'No receipt was sent',
      unsupported_type: 'Cannot be attached (file type)',
      unavailable: 'Not available',
      unreadable: 'The file could not be read',
    },
    separateTitle: 'Receipts sent as a separate file',
    separateBody:
      'The receipts are too large to include in this file. They are sent as {file} ({count} receipts, {pages} pages). SHA-256: {sha}',
  },
  es: {
    receipt: 'Recibo',
    of: 'de',
    missingTitle: 'Gastos sin recibo',
    missingOne: '1 gasto no tiene recibo.',
    missingMany: '{count} gastos no tienen recibo.',
    reasons: {
      missing: 'No se envió recibo',
      unsupported_type: 'No se puede adjuntar (tipo de archivo)',
      unavailable: 'No disponible',
      unreadable: 'No se pudo leer el archivo',
    },
    separateTitle: 'Recibos enviados en un archivo aparte',
    separateBody:
      'Los recibos son demasiado grandes para este archivo. Se envían como {file} ({count} recibos, {pages} páginas). SHA-256: {sha}',
  },
  pt: {
    receipt: 'Recibo',
    of: 'de',
    missingTitle: 'Despesas sem recibo',
    missingOne: '1 despesa não tem recibo.',
    missingMany: '{count} despesas não têm recibo.',
    reasons: {
      missing: 'Nenhum recibo enviado',
      unsupported_type: 'Não pode ser anexado (tipo de arquivo)',
      unavailable: 'Não disponível',
      unreadable: 'Não foi possível ler o arquivo',
    },
    separateTitle: 'Recibos enviados em um arquivo separado',
    separateBody:
      'Os recibos são grandes demais para este arquivo. São enviados como {file} ({count} recibos, {pages} páginas). SHA-256: {sha}',
  },
};

const localeOf = (value: unknown): Locale => {
  const text = typeof value === 'string' ? value.toLowerCase() : '';
  return text.startsWith('es') ? 'es' : text.startsWith('pt') ? 'pt' : 'en';
};

const dateText = (isoDate: string, locale: Locale): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/u.exec(isoDate);
  if (!match) return isoDate;
  const month = MONTHS[locale][Number(match[2]) - 1] ?? match[2];
  return `${Number(match[3])} ${month} ${match[1]}`;
};

const amountText = (minor: string, currency: string): string => {
  try {
    return `${formatMinorPlain(minor, currency)} ${currency}`;
  } catch {
    return `${minor} ${currency}`;
  }
};

const resolvedModule = (name: string): string => {
  try {
    return pathToFileURL(createRequire(import.meta.url).resolve(name)).href;
  } catch {
    return name;
  }
};

/** Child process: stdin JSON in, stdout JSON out. Keep it free of anything time- or env-based. */
const mergeScript = (pdfLibUrl: string, sharpUrl: string): string => `
import * as pdfLib from ${JSON.stringify(pdfLibUrl)};
import { createHash } from 'node:crypto';
let sharp = null;
try { sharp = (await import(${JSON.stringify(sharpUrl)})).default; } catch { sharp = null; }
const { PDFDocument, StandardFonts, rgb } = pdfLib;
let raw = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) raw += chunk;
const input = JSON.parse(raw);
const A4 = [595.28, 841.89];
const MARGIN = 36;
const invoiceBytes = Buffer.from(input.invoicePdf, 'base64');
const sources = input.items.map((item) => ({ ...item, bytes: item.file ? Buffer.from(item.file, 'base64') : null }));
const fill = (template, values) => template.replace(/\\{(\\w+)\\}/g, (_, key) => String(values[key] ?? ''));

async function prepare(maxSide, quality) {
  const prepared = [];
  for (const item of sources) {
    if (!item.bytes) { prepared.push({ item, status: item.listed ? 'listed' : 'omitted', reason: item.reason }); continue; }
    try {
      if (item.mediaType === 'application/pdf') {
        const source = await PDFDocument.load(item.bytes, { updateMetadata: false });
        const count = source.getPageCount();
        if (count < 1) throw new Error('EMPTY_PDF');
        prepared.push({ item, status: 'appended', kind: 'pdf', source, pages: count });
      } else if (sharp) {
        const jpeg = await sharp(item.bytes)
          .rotate()
          .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
          .flatten({ background: '#ffffff' })
          .jpeg({ quality })
          .toBuffer();
        prepared.push({ item, status: 'appended', kind: 'jpg', image: jpeg, pages: 1 });
      } else if (item.mediaType === 'image/jpeg' || item.mediaType === 'image/png') {
        prepared.push({ item, status: 'appended', kind: item.mediaType === 'image/png' ? 'png' : 'jpg', image: item.bytes, pages: 1 });
      } else throw new Error('IMAGE_CONVERTER_UNAVAILABLE');
    } catch {
      prepared.push({ item, status: 'listed', reason: 'unreadable' });
    }
  }
  return prepared;
}

function writer(doc, font, bold) {
  const charset = new Set(font.getCharacterSet());
  const safe = (text) => Array.from(String(text)).map((c) => (charset.has(c.codePointAt(0)) ? c : '?')).join('');
  const wrap = (text, size, width, typeface = font) => {
    const lines = [];
    let line = '';
    for (const word of safe(text).split(/\\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word;
      if (line && typeface.widthOfTextAtSize(next, size) > width) { lines.push(line); line = word; }
      else line = next;
    }
    if (line) lines.push(line);
    return lines;
  };
  return { safe, wrap };
}

function caption(page, text, font, safe) {
  page.drawText(safe(text), { x: MARGIN, y: A4[1] - MARGIN - 10, size: 10, font, color: rgb(0.06, 0.18, 0.24) });
  page.drawLine({ start: { x: MARGIN, y: A4[1] - MARGIN - 18 }, end: { x: A4[0] - MARGIN, y: A4[1] - MARGIN - 18 }, thickness: 0.75, color: rgb(0.85, 0.88, 0.91) });
}

function fitBox(width, height) {
  const boxWidth = A4[0] - MARGIN * 2;
  const boxHeight = A4[1] - MARGIN * 2 - 28;
  const scale = Math.min(boxWidth / width, boxHeight / height, 1);
  const w = width * scale;
  const h = height * scale;
  return { x: (A4[0] - w) / 2, y: MARGIN + (boxHeight - h), width: w, height: h };
}

/** Pages listing text paragraphs, inserted at index; returns the number of pages. */
function textPages(doc, index, title, paragraphs, font, bold, tools) {
  const width = A4[0] - MARGIN * 2;
  let page = null;
  let y = 0;
  let pages = 0;
  const newPage = () => {
    page = doc.insertPage(index + pages, A4);
    pages += 1;
    y = A4[1] - MARGIN - 14;
    page.drawText(tools.safe(title), { x: MARGIN, y, size: 14, font: bold, color: rgb(0.06, 0.18, 0.24) });
    y -= 26;
  };
  newPage();
  for (const paragraph of paragraphs) {
    for (const line of tools.wrap(paragraph, 10, width)) {
      if (y < MARGIN + 12) newPage();
      page.drawText(line, { x: MARGIN, y, size: 10, font, color: rgb(0.09, 0.13, 0.17) });
      y -= 14;
    }
    y -= 6;
  }
  return pages;
}

async function build(baseBytes, prepared, options) {
  const doc = baseBytes
    ? await PDFDocument.load(baseBytes, { updateMetadata: false })
    : await PDFDocument.create({ updateMetadata: false });
  // The second file carries its own name, so two invoices with the same receipts never produce
  // byte-identical files (each is recorded as its own document).
  if (!baseBytes && options.title) doc.setTitle(String(options.title));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const tools = writer(doc, font, bold);
  const appendixStart = doc.getPageCount();
  const appended = prepared.filter((entry) => entry.status === 'appended');
  const total = appended.length;
  let ordinal = 0;
  if (options.receipts) for (const entry of appended) {
    ordinal += 1;
    const head = input.texts.receipt + ' ' + ordinal + ' ' + input.texts.of + ' ' + total + ' · ' + entry.item.captionTail;
    if (entry.kind === 'pdf') {
      const indices = entry.source.getPageIndices();
      const embedded = await doc.embedPdf(entry.source, indices);
      embedded.forEach((form, pageIndex) => {
        const page = doc.addPage(A4);
        caption(page, entry.pages > 1 ? head + ' (' + (pageIndex + 1) + '/' + entry.pages + ')' : head, font, tools.safe);
        page.drawPage(form, fitBox(form.width, form.height));
      });
    } else {
      const image = entry.kind === 'png' ? await doc.embedPng(entry.image) : await doc.embedJpg(entry.image);
      const page = doc.addPage(A4);
      caption(page, head, font, tools.safe);
      page.drawImage(image, fitBox(image.width, image.height));
    }
  }
  const notes = [];
  const missing = prepared.filter((entry) => entry.status === 'listed');
  if (input.printMissingNote && missing.length) {
    notes.push({
      title: input.texts.missingTitle,
      paragraphs: [
        missing.length === 1 ? input.texts.missingOne : fill(input.texts.missingMany, { count: missing.length }),
        ...missing.map((entry) => entry.item.captionTail + ' — ' + (input.texts.reasons[entry.reason] ?? input.texts.reasons.unavailable)),
      ],
    });
  }
  if (options.separate) notes.push({ title: input.texts.separateTitle, paragraphs: [fill(input.texts.separateBody, options.separate)] });
  let inserted = 0;
  for (const note of notes) inserted += textPages(doc, appendixStart + inserted, note.title, note.paragraphs, font, bold, tools);
  return await doc.save();
}

const manifestOf = (prepared) => prepared.map((entry) => ({
  expenseId: entry.item.expenseId,
  documentId: entry.item.documentId ?? null,
  sha256: entry.item.sha256 ?? null,
  status: entry.status,
  pages: entry.status === 'appended' ? entry.pages : 0,
  ...(entry.reason ? { reason: entry.reason } : {}),
}));

let prepared = await prepare(2000, 80);
let merged = await build(invoiceBytes, prepared, { receipts: true });
const hasImages = prepared.some((entry) => entry.status === 'appended' && entry.kind !== 'pdf');
if (merged.byteLength > input.maxBytes && hasImages) {
  prepared = await prepare(1400, 70);
  merged = await build(invoiceBytes, prepared, { receipts: true });
}
const result = { manifest: manifestOf(prepared) };
if (merged.byteLength > input.maxBytes) {
  const receiptsOnly = await build(null, prepared, { receipts: true, title: input.separateFileName });
  const appended = prepared.filter((entry) => entry.status === 'appended');
  const sha = createHash('sha256').update(receiptsOnly).digest('hex');
  merged = await build(invoiceBytes, prepared, {
    receipts: false,
    separate: { file: input.separateFileName, count: appended.length, pages: appended.reduce((sum, entry) => sum + entry.pages, 0), sha },
  });
  result.separateReceipts = Buffer.from(receiptsOnly).toString('base64');
}
result.pdf = Buffer.from(merged).toString('base64');
process.stdout.write(JSON.stringify(result));
`;

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Append the frozen receipts to an issued invoice PDF. Returns the invoice bytes unchanged (same
 * buffer) when the snapshot has no receipts appendix or the appendix was switched off.
 */
export function appendInvoiceReceipts(
  invoicePdf: Uint8Array,
  snapshot: unknown,
  sources: ReceiptsAppendixSources,
): ReceiptsAppendixResult {
  const appendix = receiptsAppendixOf(snapshot);
  if (!appendix || !appendix.included || appendix.items.length === 0)
    return { bytes: invoicePdf, manifest: [] };
  const locale = localeOf((snapshot as Record<string, unknown>).locale);
  const texts = TEXTS[locale];
  const wanted = appendix.items.filter((item) => item.included && item.documentId);
  const files = wanted.length ? sources.files() : [];
  const byDocument = new Map(files.map((file) => [file.documentId, file]));
  const items = appendix.items.map((item) => {
    const captionTail = [
      expenseCategoryWord(item.category, locale),
      dateText(item.spentOn, locale),
      amountText(item.amountMinor, item.currency),
    ].join(' · ');
    const common = {
      expenseId: item.expenseId,
      documentId: item.documentId,
      sha256: item.sha256,
      captionTail,
    };
    if (!item.included || !item.documentId)
      // Sensitive receipts left out by the owner and duplicates are not listed for the client.
      return {
        ...common,
        listed: item.reason !== 'sensitive' && item.reason !== 'duplicate',
        reason: item.reason ?? 'missing',
      };
    const file = byDocument.get(item.documentId);
    if (!file || file.sha256 !== item.sha256 || file.byteLength !== item.byteLength)
      throw new Error('Invoice receipt no longer matches the issued snapshot');
    const bytes = sources.read(file.storageKey);
    if (bytes.byteLength !== item.byteLength || sha256Hex(bytes) !== item.sha256)
      throw new Error(`Invoice receipt ${item.documentId} does not match its frozen sha256`);
    return {
      ...common,
      mediaType: item.mediaType,
      file: Buffer.from(bytes).toString('base64'),
    };
  });
  const input = JSON.stringify({
    invoicePdf: Buffer.from(invoicePdf).toString('base64'),
    items,
    texts,
    printMissingNote: appendix.printMissingNote,
    maxBytes: sources.maxBytes ?? RECEIPTS_APPENDIX_MAX_BYTES,
    separateFileName: sources.separateFileName ?? 'receipts.pdf',
  });
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', mergeScript(resolvedModule('pdf-lib'), resolvedModule('sharp'))],
    { input, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 },
  );
  if (result.status !== 0 || !result.stdout.trim())
    throw new Error(`Receipts appendix build failed: ${result.stderr?.trim() || 'no output'}`);
  const output = JSON.parse(result.stdout) as {
    pdf: string;
    separateReceipts?: string;
    manifest: ReceiptsAppendixManifestItem[];
  };
  return {
    bytes: new Uint8Array(Buffer.from(output.pdf, 'base64')),
    ...(output.separateReceipts
      ? { separateReceipts: new Uint8Array(Buffer.from(output.separateReceipts, 'base64')) }
      : {}),
    manifest: output.manifest,
  };
}
