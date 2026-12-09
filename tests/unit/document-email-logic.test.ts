import { describe, expect, it } from 'vitest';
import {
  confirmedSensitive,
  defaultNoteText,
  documentEmailFields,
  formatBytes,
  orderedSelection,
  projectDocumentsHref,
  readAttachableDocuments,
  readDocumentEmailLimits,
  selectAllThatFit,
  selectionProblem,
  selectionTotals,
  withDocumentPreviewQuery,
} from '../../apps/portal/src/lib/portal/documents/document-email-logic';
import { documentEmailText } from '../../apps/portal/src/lib/portal/documents/document-email-copy';

const MB = 1024 * 1024;
const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  projectId: 'p1',
  filename: `${id}.pdf`,
  mediaType: 'application/pdf',
  byteLength: MB,
  group: 'report',
  uploaderName: 'Izac',
  createdAt: '2026-12-01T10:00:00.000Z',
  workDateFrom: null,
  workDateTo: null,
  sensitive: false,
  selectable: true,
  block: null,
  ...extra,
});

describe('attach picker logic (send project files with the invoice)', () => {
  const documents = readAttachableDocuments([
    row('r1'),
    row('o1', { group: 'other', byteLength: 6 * MB }),
    row('c1', { group: 'receipt', block: 'in_invoice_pdf', selectable: false }),
    row('s1', { group: 'report', sensitive: true, byteLength: 9 * MB }),
    row('bad', { byteLength: -1 }),
    { nope: true },
  ]);
  const limits = readDocumentEmailLimits({ maxCount: 20, maxBytes: 15 * MB, messageMaxBytes: 18 * MB });

  it('reads only well-formed rows and never treats a blocked row as selectable', () => {
    expect(documents.map((document) => document.id)).toEqual(['r1', 'o1', 'c1', 's1']);
    expect(documents.find((document) => document.id === 'c1')?.selectable).toBe(false);
    expect(readAttachableDocuments([row('x', { block: 'too_large', selectable: true })])[0]?.selectable).toBe(false);
    expect(readDocumentEmailLimits(null)).toEqual({ maxCount: 20, maxBytes: 15 * MB, messageMaxBytes: 18 * MB });
  });

  it('keeps the screen order (reports, receipts, other) and drops blocked or unknown ids', () => {
    expect(orderedSelection(documents, ['o1', 'c1', 'zzz', 'r1'])).toEqual(['r1', 'o1']);
    expect(selectionTotals(documents, ['o1', 'r1'])).toEqual({ count: 2, bytes: 7 * MB });
  });

  it('"Select all that fit" never goes over the size limit', () => {
    const chosen = selectAllThatFit(documents, [], limits);
    expect(chosen).toEqual(['r1', 's1']);
    expect(selectionTotals(documents, chosen).bytes).toBeLessThanOrEqual(limits.maxBytes);
    expect(selectAllThatFit(documents, [], { ...limits, maxCount: 1 })).toEqual(['r1']);
  });

  it('asks for the sensitive tick and for staying under the limits', () => {
    expect(selectionProblem(documents, ['r1', 's1'], [], limits)).toMatchObject({
      key: 'sensitiveMissing',
      documentId: 's1',
    });
    expect(selectionProblem(documents, ['r1', 's1'], ['s1'], limits)).toBeNull();
    expect(selectionProblem(documents, ['o1', 's1', 'r1'], ['s1'], limits)?.key).toBe('overLimit');
    expect(selectionProblem(documents, ['r1', 'o1'], [], { ...limits, maxCount: 1 })?.key).toBe('tooMany');
    expect(confirmedSensitive(documents, ['r1'], ['s1'])).toEqual([]);
  });

  it('builds the preview query and the single comma-separated form fields', () => {
    expect(withDocumentPreviewQuery('/x/email-preview?to=a%40b.example', ['r1', 's1'], ['s1'])).toBe(
      '/x/email-preview?to=a%40b.example&doc=r1&doc=s1&sensitiveOk=s1',
    );
    expect(withDocumentPreviewQuery('/x?to=a', [], [])).toBe('/x?to=a');
    expect(documentEmailFields(['r1', 's1'], ['s1'])).toEqual({
      attachDocumentIds: 'r1,s1',
      sensitiveConfirmedDocumentIds: 's1',
    });
    expect(documentEmailFields([], [])).toEqual({});
  });

  it('sends an explicit empty choice (invoice PDF only) once the picker was shown', () => {
    expect(withDocumentPreviewQuery('/x?to=a', [], [], true)).toBe('/x?to=a&docsChosen=1');
    expect(withDocumentPreviewQuery('/x', ['r1'], [], true)).toBe('/x?docsChosen=1&doc=r1');
    expect(documentEmailFields([], [], true)).toEqual({ attachDocumentIds: '', sensitiveConfirmedDocumentIds: '' });
  });

  it('formats sizes per language and links to Documents filtered by the project', () => {
    expect(formatBytes(4.2 * MB, 'en')).toBe('4.2 MB');
    expect(formatBytes(4.2 * MB, 'es')).toBe('4,2 MB');
    expect(formatBytes(15 * MB, 'pt')).toBe('15 MB');
    expect(formatBytes(300 * 1024, 'en')).toBe('300 KB');
    expect(projectDocumentsHref('/j', 'p 1', 'es')).toBe('/j/app/documents?project=p+1&lang=es#document-list');
  });

  it('has en / es / pt copy with plurals', () => {
    expect(documentEmailText('en', 'attachSummary', { count: 1 })).toBe('Attach project files (1 available)');
    expect(documentEmailText('es', 'attachSummary', { count: 3 })).toBe('Adjuntar archivos del proyecto (3 disponibles)');
    expect(documentEmailText('pt', 'emptyTitle')).toBe('Ainda não há documentos do projeto');
    expect(documentEmailText('pt', 'chosenCount', { count: 1 })).toBe('1 arquivo escolhido');
  });
});

describe('billed reports ticked by default (invoice send form)', () => {
  const [billed, fresh, again, sentElsewhere, together, big, plain] = readAttachableDocuments([
    row('b1', { defaultSelected: true, defaultReason: 'billed_worker_upload' }),
    row('b2', { defaultSelected: true, defaultReason: 'service_report', defaultNew: true }),
    row('b3', { defaultSelected: true, defaultReason: 'previously_sent' }),
    row('d1', { defaultSelected: false, defaultReason: 'already_sent', defaultInvoiceNumber: 'CP-009-3001' }),
    row('d2', { defaultSelected: false, defaultReason: 'sent_with', defaultInvoiceNumber: 'CP-009-3100' }),
    row('d3', { defaultSelected: false, defaultReason: 'over_budget' }),
    row('d4'),
  ]);

  it('reads the default fields and keeps them optional', () => {
    expect(billed).toMatchObject({ defaultSelected: true, defaultReason: 'billed_worker_upload', defaultNew: false });
    expect(plain).toMatchObject({ defaultSelected: false, defaultReason: null, defaultInvoiceNumber: null });
  });

  it('says why a row is ticked or not, in en, es and pt', () => {
    expect(defaultNoteText(billed!, 'en')).toBe('Report for billed work, already ticked');
    expect(defaultNoteText(fresh!, 'en')).toBe('New report for billed work, already ticked');
    expect(defaultNoteText(again!, 'es')).toBe('Enviado antes con esta factura, marcado otra vez');
    expect(defaultNoteText(sentElsewhere!, 'en')).toBe('Already sent with invoice CP-009-3001');
    expect(defaultNoteText(sentElsewhere!, 'pt')).toBe('Já enviado com a fatura CP-009-3001');
    expect(defaultNoteText(together!, 'es')).toBe('Va con la factura CP-009-3100 en este envío');
    expect(defaultNoteText(big!, 'pt')).toBe('Não marcado: não cabe em um e-mail');
    expect(defaultNoteText(plain!, 'en')).toBe('');
    expect(documentEmailText('en', 'receiptsInPdf', { count: 1 })).toBe('1 receipt is already inside the invoice PDF.');
    expect(documentEmailText('es', 'receiptsInPdf', { count: 2 })).toBe('2 recibos ya están dentro del PDF de la factura.');
  });

  it('follows the tick: no "already ticked" once the owner unticks a row', () => {
    expect(defaultNoteText(billed!, 'en', true)).toBe('Report for billed work, already ticked');
    expect(defaultNoteText(billed!, 'en', false)).toBe('Report for billed work');
    expect(defaultNoteText(fresh!, 'en', false)).toBe('New report for billed work');
    expect(defaultNoteText(fresh!, 'es', false)).toBe('Nuevo informe del trabajo facturado');
    expect(defaultNoteText(again!, 'en', false)).toBe('Sent before with this invoice');
    expect(defaultNoteText(again!, 'pt', false)).toBe('Enviado antes com esta fatura');
    expect(defaultNoteText(big!, 'en', true)).toBe('');
    expect(defaultNoteText(sentElsewhere!, 'en', true)).toBe('Already sent with invoice CP-009-3001');
  });
});
