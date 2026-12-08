export type Readiness = {
  state: 'ready' | 'incomplete' | 'blocked' | 'already_closed';
  reasons: readonly { code: string; sourceId?: string }[];
};

export {
  INVOICE_TEMPLATE_ALIASES,
  INVOICE_TEMPLATE_REGISTRY,
  INVOICE_TEMPLATES,
  getInvoiceTemplate,
  getInvoiceTemplateRegistry,
  invoiceTemplateRegistry,
  renderInvoiceTemplate,
  groupInvoiceLinesByHourType,
  groupInvoiceLinesByWorker,
  resolveInvoiceTemplate,
  validateInvoiceTemplate,
  type InvoiceTemplateDefinition,
  type InvoiceTemplateId,
  type InvoiceTemplateSelector,
  type InvoiceTemplateSnapshot,
  type InvoiceTemplateVersion,
  type RenderedInvoiceTemplate,
} from '@ja/invoice-templates';

export { runArtifactJobs } from './artifact-jobs.ts';
export {
  appendInvoiceReceipts,
  receiptsAppendixOf,
  RECEIPTS_APPENDIX_MAX_BYTES,
  type InvoiceReceiptFile,
  type ReceiptsAppendixResult,
} from './invoice-receipts-appendix.ts';
export type {
  AccountingPackArtifactResult,
  AccountingPackExportType,
  ArtifactJobExecution,
  ArtifactJobContext,
  ArtifactJobRepository,
  ArtifactJobV3,
} from './artifact-jobs.ts';
export {
  ACCOUNTING_PACK_DATA_TEMPLATE_VERSION,
  ACCOUNTING_PACK_PDF_TEMPLATE_VERSION,
  FIELD_REPORT_TEMPLATE_VERSION,
  INVOICE_TEMPLATE_VERSION,
  PERIOD_REPORT_TEMPLATE_VERSION,
  SPREADSHEET_TEMPLATE_VERSION,
  WORKER_STATEMENT_TEMPLATE_VERSION,
  accountingPackExportTemplateVersion,
  localizedPdfRendererVersion,
  localizedPdfTemplateVersion,
  workerStatementRendererVersion,
  type AccountingPackVersionedExportType,
  type LocalizedPdfOwnerType,
} from './report-versions.ts';
export {
  localizePdfJobPayload,
  runLocalizedPdfVariantJob,
  LOCALIZED_PDF_JOB_CAPABILITY,
  LOCALIZED_PDF_JOB_KIND,
  LOCALIZED_PDF_RENDERER_VERSION,
  type LocalizedPdfJobExecution,
  type LocalizedPdfJobPayload,
  type LocalizedPdfJobRepository,
  type LocalizedPdfJobResult,
  type LocalizedPdfJobVariant,
} from './localized-pdf-jobs.ts';

export {
  runWorkerStatementArtifactJob,
  workerStatementJobPayload,
  WORKER_STATEMENT_FORMATS,
  WORKER_STATEMENT_GENERATION_VERSION,
  WORKER_STATEMENT_JOB_CAPABILITY,
  WORKER_STATEMENT_JOB_KIND,
  WORKER_STATEMENT_RENDERER_VERSION,
  assertWorkerStatementSnapshot,
  canonicalWorkerStatementSnapshot,
  workerStatementGenerationVersion,
  type WorkerStatementArtifactStatus,
  type WorkerStatementFormat,
  type WorkerStatementJobArtifact,
  type WorkerStatementJobClaim,
  type WorkerStatementJobExecution,
  type WorkerStatementJobPayload,
  type WorkerStatementJobRepository,
  type WorkerStatementJobResult,
} from './worker-statement-artifacts.ts';

export {
  accountingPackArtifacts,
  accountingPackArtifactBuilders,
  accountingPackCsv,
  accountingPackPdf,
  accountingPackHtml,
  accountingPackXlsx,
  dailyReportPdf,
  dailyReportHtml,
  invoiceCollectionLedgerCsv,
  invoiceCollectionLedgerXlsx,
  invoicePdf,
  periodReportPdf,
  periodReportHtml,
  projectFinanceXlsx,
  renderAccountingPackArtifacts,
  renderHtmlToPdf,
  technicalReportPdf,
  technicalReportHtml,
  workerStatementCsv,
  workerStatementPdf,
  workerStatementHtml,
  REPORT_LOCALES,
  REPORT_TEMPLATE_VERSION,
  toCsv,
  type AccountingPackArtifactBuildResult,
  type AccountingPackArtifactBuilder,
  type AccountingPackSourceSnapshot,
  type InvoiceCollectionLedgerOptions,
  type InvoiceCollectionLedgerRow,
  type InvoicedOutsideLedgerRow,
  type AccountingPackInvoicedOutside,
  type ProjectFinanceEconomics,
  type ReportLocale,
  type WorkerStatementSnapshot,
} from './exports.ts';
export {
  formatReportDate,
  formatReportInteger,
  normalizeReportLocale,
  reportCopy,
  reportLocaleTag,
  translateCalculationBasis,
  translateCalculationType,
  translateReportBoolean,
  translateReportMetric,
  translateReportStatus,
  translateWorkerStatementCategory,
  workerStatementCopy,
  type ReportLocaleInput,
  type ReportCopy,
  type WorkerStatementCopy,
} from './report-i18n.ts';
export function periodReadiness(input: {
  closed: boolean;
  unsubmitted: number;
  unapproved: number;
  lockHeld: boolean;
}): Readiness {
  if (input.closed) return { state: 'already_closed', reasons: [{ code: 'period_closed' }] };
  if (input.lockHeld) return { state: 'blocked', reasons: [{ code: 'billing_lock_held' }] };
  const reasons = [];
  if (input.unsubmitted) reasons.push({ code: 'unsubmitted_records' });
  if (input.unapproved) reasons.push({ code: 'unapproved_records' });
  return reasons.length ? { state: 'incomplete', reasons } : { state: 'ready', reasons: [] };
}

export { expenseRegisterRows, expenseRegisterExport } from './expense-register.ts';
export { hoursRegisterExport, type HoursRegisterInput } from './hours-register.ts';

export { renderInvoiceDocument, invoiceDocumentHtml, invoiceDocumentCss } from './invoice-document.ts';

export { reportPreviewSnapshot } from './report-preview-snapshots.ts';
export { invoicedOutsideCopy, type InvoicedOutsideCopy } from './invoiced-outside-copy.ts';
