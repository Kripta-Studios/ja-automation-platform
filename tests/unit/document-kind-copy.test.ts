import { describe, expect, it } from 'vitest';
import { DOCUMENT_KINDS, artifactTypeForKind, parseWorkPeriod } from '@ja/database';
import {
  DOCUMENT_KIND_OPTIONS,
  documentKindCopy,
  documentKindOptionText,
  workPeriodText,
} from '../../apps/portal/src/lib/portal/documents/document-kind-copy';
import { documentKindText } from '../../apps/portal/src/lib/portal/document-labels';
import {
  auditActionText,
  auditDisplayAction,
} from '../../apps/portal/src/lib/portal/audit-action-labels';

describe('document type copy (owner decision 2026-12-08)', () => {
  it('offers exactly the kinds the server accepts, in three languages', () => {
    expect([...DOCUMENT_KIND_OPTIONS]).toEqual([...DOCUMENT_KINDS]);
    for (const locale of ['en', 'es', 'pt'] as const)
      for (const kind of DOCUMENT_KIND_OPTIONS) expect(documentKindOptionText(locale, kind)).toBeTruthy();
    expect(documentKindOptionText('es', 'service_report')).toBe('Informe de servicio');
    expect(documentKindOptionText('pt', 'service_report')).toBe('Relatório de serviço');
    expect(documentKindText('service_report', 'en')).toBe('Service report');
    expect(documentKindCopy('pt', 'changeTypeTitle', { file: 'a.pdf' })).toBe('Mudar tipo · a.pdf');
  });

  it('formats a work day and a work period', () => {
    expect(workPeriodText('en', '2026-12-03', '2026-12-03')).toBe('Dec 3, 2026');
    expect(workPeriodText('en', '2026-12-03', '2026-12-05')).toMatch(/^Dec 3\s*[–-]\s*5, 2026$/);
    expect(workPeriodText('es', '2026-12-03', null)).toBe('3 dic 2026');
    expect(workPeriodText('en', 'not-a-date', '2026-12-05')).toBe('');
  });

  it('validates the work period and the "Other" name', () => {
    expect(parseWorkPeriod('2026-12-03')).toEqual({
      workDateFrom: '2026-12-03',
      workDateTo: '2026-12-03',
    });
    expect(parseWorkPeriod('2026-12-01', '2026-12-05')).toEqual({
      workDateFrom: '2026-12-01',
      workDateTo: '2026-12-05',
    });
    expect(() => parseWorkPeriod('2026-12-05', '2026-12-01')).toThrow(/before its start/);
    expect(() => parseWorkPeriod('2026-02-30')).toThrow(/Work date is invalid/);
    expect(() => parseWorkPeriod('2026-01-01', '2026-12-31')).toThrow(/too long/);
    expect(artifactTypeForKind('service_report')).toBe('service_report');
    expect(artifactTypeForKind('other', '  Site photos ')).toBe('Site photos');
    expect(() => artifactTypeForKind('other', ' ')).toThrow(/name is required/);
  });

  it('reads a document type change in the audit history by what happened', () => {
    expect(
      auditDisplayAction('owner.catalog.update', JSON.stringify({ change: 'document.reclassify' })),
    ).toBe('document.reclassify');
    expect(auditDisplayAction('owner.catalog.update', '{}')).toBe('owner.catalog.update');
    expect(auditActionText('document.reclassify', 'es')).toBe('Cambio de tipo de documento');
  });
});
