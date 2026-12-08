import { describe, expect, it } from 'vitest';
import { EMAIL_DOCUMENT_LIMITS } from '@ja/database';
import {
  DOCUMENT_SEND_COPY,
  documentSendCopy,
} from '../../apps/portal/src/lib/portal/documents/document-send-copy';
import {
  DEFAULT_SEND_LIMITS,
  defaultBody,
  defaultSubject,
  documentSendProblem,
  groupRecipients,
  idField,
  initialSelection,
  readSendForm,
  selectionBytes,
  sentWhat,
  type SendableDocument,
} from '../../apps/portal/src/lib/portal/documents/document-send-logic';

const doc = (id: string, extra: Partial<SendableDocument> = {}): SendableDocument => ({
  id,
  projectId: 'p1',
  filename: `${id}.pdf`,
  mediaType: 'application/pdf',
  byteLength: 1000,
  group: 'report',
  artifactType: 'service_report',
  classification: 'internal',
  sensitivity: 'internal',
  uploaderName: 'Izac',
  createdAt: '2026-12-08T10:00:00Z',
  workDateFrom: null,
  workDateTo: null,
  sensitive: false,
  alreadyInReceiptsAppendix: false,
  selectable: true,
  block: null,
  ...extra,
});

const base = {
  recipientProblem: null,
  sensitiveOk: [] as string[],
  limits: DEFAULT_SEND_LIMITS,
  subject: 'Service reports — P-1',
  body: 'Hello',
};

describe('send project files from Documents (owner request 2026-12-08)', () => {
  it('uses the same limits as the server', () => {
    expect(DEFAULT_SEND_LIMITS).toEqual({ ...EMAIL_DOCUMENT_LIMITS });
  });

  it('has every string in three languages with the same placeholders', () => {
    for (const [key, tuple] of Object.entries(DOCUMENT_SEND_COPY)) {
      const names = (text: string) => [...text.matchAll(/\{(\w+)\}/gu)].map((match) => match[1]).sort();
      expect(tuple.every(Boolean), key).toBe(true);
      expect(names(tuple[1]), key).toEqual(names(tuple[0]));
      expect(names(tuple[2]), key).toEqual(names(tuple[0]));
    }
    expect(documentSendCopy('es', 'sendSelected', { count: 2 })).toBe('Enviar seleccionados (2)');
  });

  it('keeps the chosen order and leaves out blocked, unknown and duplicate files', () => {
    const documents = [doc('a'), doc('b', { selectable: false, block: 'unsupported_type' }), doc('c')];
    expect(initialSelection(['c', 'x', 'b', 'a', 'c'], documents, DEFAULT_SEND_LIMITS)).toEqual({
      selected: ['c', 'a'],
      leftOut: ['x', 'b', 'c'],
    });
    expect(selectionBytes(['a', 'c', 'zz'], documents)).toBe(2000);
  });

  it('stops the preview for missing recipients, copy, files, size and sensitive ticks', () => {
    const documents = [doc('a'), doc('s', { sensitive: true }), doc('big', { byteLength: 16 * 1024 * 1024 })];
    expect(documentSendProblem({ ...base, recipientProblem: 'noRecipient', selected: ['a'], documents })).toBe(
      'noRecipient',
    );
    expect(documentSendProblem({ ...base, subject: 'a\nb', selected: ['a'], documents })).toBe('subjectBad');
    expect(documentSendProblem({ ...base, subject: 'x'.repeat(201), selected: ['a'], documents })).toBe('subjectBad');
    expect(documentSendProblem({ ...base, body: '  \n', selected: ['a'], documents })).toBe('bodyBad');
    expect(documentSendProblem({ ...base, selected: [], documents })).toBe('noFiles');
    expect(documentSendProblem({ ...base, selected: ['big'], documents })).toBe('meterOver');
    expect(documentSendProblem({ ...base, selected: ['a', 's'], documents })).toBe('sensitiveMissing');
    expect(documentSendProblem({ ...base, selected: ['a', 's'], sensitiveOk: ['s'], documents })).toBeNull();
    const many = Array.from({ length: 21 }, (_, index) => doc(`d${index}`, { byteLength: 1 }));
    expect(documentSendProblem({ ...base, selected: many.map((item) => item.id), documents: many })).toBe(
      'tooManyFiles',
    );
  });

  it('prefills subject and message from what is chosen', () => {
    const project = { projectNumber: 'P-0012', projectName: 'Line 3' };
    expect(defaultSubject('en', { ...project, groups: ['report', 'report'] })).toBe('Service reports — P-0012 Line 3');
    expect(defaultSubject('es', { ...project, groups: ['report', 'other'] })).toBe(
      'Documentos del proyecto — P-0012 Line 3',
    );
    expect(defaultSubject('pt', { ...project, groups: ['report'], invoiceNumber: 'INV-7' })).toBe(
      'Fatura INV-7 e documentos do projeto — P-0012 Line 3',
    );
    const body = defaultBody('en', { ...project, groups: ['report'], sender: 'Antonny' });
    expect(body).toContain('the service reports for project P-0012 Line 3');
    expect(body.endsWith('Antonny')).toBe(true);
    expect(defaultBody('en', { ...project, groups: [], sender: '' }).endsWith('Kind regards,')).toBe(true);
  });

  it('groups people by heading with each address once', () => {
    const grouped = groupRecipients([
      { email: 'team@x.example', name: 'T', group: 'team_member', role: null },
      { email: 'Bill@x.example', name: 'B', group: 'billing_contact', role: null },
      { email: 'bill@x.example', name: 'B2', group: 'client_contact', role: null },
      { email: 'c@x.example', name: 'C', group: 'client_contact', role: 'PM' },
    ]);
    expect(grouped.map((item) => [item.group, item.people.map((person) => person.email)])).toEqual([
      ['billing_contact', ['Bill@x.example']],
      ['client_contact', ['c@x.example']],
      ['team_member', ['team@x.example']],
    ]);
  });

  it('reads the send-form answer and sends ids as one comma field', () => {
    expect(readSendForm({ success: false })).toBeNull();
    const form = readSendForm({ form: { projectId: 'p1', documents: [doc('a')], recipients: [{ name: 'x' }] } });
    expect(form?.limits).toEqual(DEFAULT_SEND_LIMITS);
    expect(form?.recipients).toEqual([]);
    expect(idField(['a', 'b'])).toBe('a,b');
    expect(sentWhat('en', 2)).toBe('2 files');
    expect(sentWhat('es', 1, 'INV-7')).toBe('la factura INV-7 y 1 archivo');
  });
});
