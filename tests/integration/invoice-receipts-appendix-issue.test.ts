import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { OwnerExpenseControls, saveReceiptWithClientCorrections, listReceiptClientCorrections, stageReceiptClientCorrection, ExpenseInvoiceSettingsRepository, previewInvoiceEmailPair, queueInvoiceEmailPair, queueInvoiceEmailToRecipients, setInvoiceDraftPresentation } from '@ja/database';
import { invoicePdf, renderInvoiceDocument, runArtifactJobs, type InvoiceTemplateSnapshot } from '@ja/reporting';
import {
  createB5LifecycleSecurityFixture,
  closeB5LifecycleSecurityFixture,
  stepUpB5Principal,
  type B5LifecycleSecurityFixture,
} from '../fixtures/b5-lifecycle-security-fixture.ts';
import {
  quickInvoiceCreate,
  quickInvoicePreview,
} from '../../apps/portal/src/lib/server/billing-quick-invoice.ts';
import { quickInvoiceSetExpenseTreatment } from '../../apps/portal/src/lib/server/billing-quick-invoice-fixes.ts';

/**
 * Plan 04 §11 / owner answer 19: an issued expenses invoice carries the receipts the workers sent,
 * together at the end of its PDF. The issue freezes the receipt documents by sha256; the PDF job
 * appends exactly those files. An hours invoice is unchanged.
 */
const fixtures: B5LifecycleSecurityFixture[] = [];
afterEach(() => fixtures.splice(0).forEach(closeB5LifecycleSecurityFixture));
const period = { periodStart: '2026-08-01', periodEnd: '2026-08-31' };
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function setup() {
  const f = createB5LifecycleSecurityFixture();
  fixtures.push(f);
  const root = join(f.directory, 'documents');
  mkdirSync(root, { recursive: true });
  const finance = stepUpB5Principal(f.sqlite, f.finance, 'receipts-appendix');
  const worker = stepUpB5Principal(f.sqlite, f.worker, 'receipts-appendix');
  const owner = stepUpB5Principal(f.sqlite, f.owner, 'receipts-appendix');
  f.v3.createClientLaborRate(finance, {
    projectId: f.project.id,
    workerId: f.worker.userId,
    currency: 'EUR',
    hourlyRateMinor: 10000n,
    overtimeMethod: 'NONE',
    effectiveFrom: '2026-08-01',
  });
  const entity = f.repository.createLegalEntity(owner, {
    code: 'RCPT',
    legalName: 'Receipts appendix issuer',
    currency: 'EUR',
    billingAddress: 'Madrid test address',
    companyIdentifiers: 'RCPT-ISSUER',
  });
  const revision = f.v3.createCanonicalLegalEntityRevision(finance, {
    legacyLegalEntityId: entity.id,
    effectiveFrom: '2026-01-01',
    legalName: 'Receipts appendix issuer',
    taxIdentifier: 'RCPT-ISSUER',
    addressLine1: 'Madrid test address',
    locality: 'Madrid',
    postalCode: '28001',
    countryCode: 'ES',
    baseCurrency: 'EUR',
    timezone: 'Europe/Madrid',
    reason: 'Receipts appendix fixture authority',
    idempotencyKey: 'rcpt-issuer-revision',
  });
  f.v3.assignCanonicalLegalEntityToProject(finance, {
    projectId: f.project.id,
    legalEntityRevisionId: revision.revisionId,
    effectiveFrom: '2026-01-01',
    reason: 'Receipts appendix fixture authority',
    idempotencyKey: 'rcpt-issuer-assignment',
  });
  f.repository.createInvoiceNumberPolicy(owner, {
    legalEntityId: entity.id,
    prefix: '123',
    digits: 6,
    effectiveFrom: '2026-01-01',
    accountantApprovedAt: '2026-01-01T00:00:00.000Z',
    numberFormat: 'client_project_sequence',
  });
  const tax = f.repository.createTaxProfile(finance, {
    legalEntityId: entity.id,
    name: 'IVA 21',
    currency: 'EUR',
    effectiveFrom: '2026-01-01',
    components: [{ name: 'IVA', basisPoints: 2100 }],
  }) as { id: string };
  f.repository.createBillingRule(finance, {
    projectId: f.project.id,
    legalEntityId: entity.id,
    streamType: 'labor',
    cadenceType: 'monthly',
    currency: 'EUR',
    effectiveFrom: '2026-08-01',
    paymentTermsDays: 45,
    taxProfileId: tax.id,
  });
  const time = (date: string, minutes: number) => {
    const row = f.repository.createTimeEntry(worker, {
      projectId: f.project.id,
      workDate: date,
      category: 'regular',
      minutes,
      summary: 'Receipts appendix labor',
    });
    f.repository.submitTime(worker, row.id, row.version);
    f.repository.operationalApproveTime(f.manager, row.id, 'approved');
    f.repository.financeApproveTime(finance, row.id, true);
  };
  const version = (id: string) =>
    (f.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(id) as { version: number })
      .version;
  const context = (principal: typeof finance) =>
    ({ sqlite: f.sqlite, repository: f.repository, v3: f.v3, principal }) as unknown as Parameters<
      typeof quickInvoicePreview
    >[0];
  /** A stored, committed receipt document owned by the worker. */
  const receipt = (bytes: Uint8Array, mediaType: string, options: { sensitive?: boolean } = {}) => {
    const id = randomUUID();
    const storageKey = `receipts/${id}`;
    mkdirSync(dirname(join(root, storageKey)), { recursive: true });
    writeFileSync(join(root, storageKey), bytes);
    const now = new Date().toISOString();
    f.sqlite
      .prepare(
        `INSERT INTO document(id,project_id,owner_id,sha256,media_type,byte_length,state,storage_key,
                              original_filename,sensitive,sensitivity,scan_status,
                              artifact_classification,classification_provenance,created_at,updated_at)
         VALUES(?,?,?,?,?,?,'committed',?,?,?,?,'not_scanned','receipt','native',?,?)`,
      )
      .run(
        id,
        f.project.id,
        f.worker.userId,
        sha(bytes),
        mediaType,
        bytes.byteLength,
        storageKey,
        `receipt-${id}`,
        options.sensitive ? 1 : 0,
        options.sensitive ? 'sensitive' : 'internal',
        now,
        now,
      );
    return id;
  };
  const expense = (
    date: string,
    amountMinor: bigint,
    category: string,
    receiptDocumentId: string | null,
    treatment: 'reimbursable' | 'non_billable' = 'reimbursable',
  ) => {
    const row = f.repository.createExpense(worker, {
      projectId: f.project.id,
      spentOn: date,
      vendor: 'Vendor',
      category,
      description: 'Worker paid expense',
      currency: 'EUR',
      amountMinor,
      whoPaid: 'worker',
      receiptRequired: false,
    });
    if (receiptDocumentId)
      f.sqlite
        .prepare('UPDATE expense SET receipt_document_id=? WHERE id=?')
        .run(receiptDocumentId, row.id);
    f.repository.submitExpense(worker, row.id, version(row.id));
    quickInvoiceSetExpenseTreatment(context(owner), {
      projectId: f.project.id,
      source: { type: 'expense', id: row.id, version: version(row.id) },
      treatment,
      markupBps: 0,
      requestKey: `rcpt-classify-${row.id}`,
    });
    f.repository.operationalApproveExpense(f.manager, row.id, 'approved');
    f.repository.financeApproveExpense(finance, row.id);
    return row.id;
  };
  const settings = new ExpenseInvoiceSettingsRepository(f.sqlite, f.repository);
  return { f, root, finance, owner, worker, time, expense, receipt, context, settings };
}

async function receiptPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of ['Hotel folio page 1', 'Hotel folio page 2'])
    doc.addPage([595.28, 841.89]).drawText(text, { x: 50, y: 700, font });
  return doc.save();
}

const image = (color: string, format: 'jpeg' | 'png') =>
  sharp({ create: { width: 320, height: 240, channels: 3, background: color } })
    [format]()
    .toBuffer()
    .then((buffer) => new Uint8Array(buffer));

describe('issued expenses invoice with the receipts appendix', () => {
  it('prints the chosen September dates with the selected August receipt on the issued customer document', () => {
    const { f, finance, expense } = setup();
    const issuer = f.sqlite
      .prepare(
        "SELECT legal_entity_id FROM billing_rule WHERE project_id=? AND stream_type='labor'",
      )
      .get(f.project.id)!;
    const rule = f.repository.createBillingRule(finance, {
      projectId: f.project.id,
      legalEntityId: String(issuer.legal_entity_id),
      streamType: 'expense',
      cadenceType: 'monthly',
      currency: 'EUR',
      effectiveFrom: '2026-08-01',
    });
    const receipt = expense('2026-08-03', 192000n, 'ground_transport', null);
    const other = expense('2026-08-04', 120000n, 'hotel', null);
    const projectId = f.project.id;
    const scope = {
      projectId,
      billingRuleId: rule.id,
      periodStart: '2026-09-10',
      periodEnd: '2026-09-11',
    };
    const source = f.repository
      .invoiceCompositionSources(finance, { ...scope, includeAllProjectExpenses: true })
      .sources.find((row) => row.id === receipt)!;
    const draft = f.repository.createSelectedInvoiceDraft(finance, {
      ...scope,
      sources: [source],
      requestKey: 'customer-document-independent-service-date',
    });
    f.repository.approveInvoiceDraft(finance, draft.id);
    f.repository.issueInvoice(finance, draft.id, 'en');
    const issued = f.sqlite
      .prepare('SELECT state,snapshot_json FROM invoice WHERE id=?')
      .get(draft.id)!;
    expect(issued.state).toBe('issued');
    const snapshot = JSON.parse(String(issued.snapshot_json)) as InvoiceTemplateSnapshot;
    const document = renderInvoiceDocument(snapshot).bodyHtml;
    expect(
      document.match(/<p[^>]*data-invoice-document-title="expenses"[^>]*>[^<]*<\/p>/u)?.[0],
    ).toContain('2026-09-10 – 2026-09-11');
    const row = document.match(
      new RegExp('<tr[^>]*data-invoice-source-id="' + receipt + '"[^>]*>([\\s\\S]*?)</tr>', 'u'),
    )?.[1];
    expect(row).toContain('2026-08-03');
    expect(document).not.toContain('data-invoice-source-id="' + other + '"');
    expect(snapshot.calculation).toMatchObject({ currency: 'EUR', subtotalMinor: '192000' });
  });

  it('keeps issued receipt corrections atomic with a selected client adjustment', () => {
    const { f, owner, finance, time, expense, context, settings } = setup();
    settings.setProjectMode(owner, { projectId: f.project.id, mode: 'separate' });
    time('2026-08-03',480);
    const id=expense('2026-08-04',5000n,'hotel',null);
    const scope={projectId:f.project.id,...period};
    const view=quickInvoicePreview(context(owner),scope);
    const pair=quickInvoiceCreate(context(owner),{...scope,expectedTotalMinor:view.totalMinor,expectedCompanionTotalMinor:view.companion!.totalMinor,requestKey:'linked-expense-source-correction'});
    if (!pair.ok || !pair.companion) throw new Error('Expected receipt invoice');
    const invoiceId=pair.companion.invoiceId;
    f.repository.approveInvoiceDraft(finance,invoiceId);
    f.repository.issueInvoice(finance,invoiceId,'en');
    const controls=new OwnerExpenseControls(f.sqlite);
    const status=controls.status(owner,id);
    expect(status.financialCorrection).toBe(true);
    const raw=()=>f.sqlite.prepare('SELECT * FROM expense WHERE id=?').get(id)!;
    const original=raw();
    const [charge]=listReceiptClientCorrections(f.sqlite,owner,id);
    const source={expenseId:id,version:status.version,reason:'Correct supplier receipt'};
    const targets=[{invoiceId,invoiceVersion:charge!.invoiceVersion,correctedChargeMinor:'4300'}];
    const save=(date:string)=>saveReceiptWithClientCorrections(f.sqlite,f.repository,owner,source,targets,changed=>
      controls.editExpense(owner,{...source,spentOn:date,category:'hotel',vendor:'Updated hotel',description:'Reconciled',amountMinor:4300,currency:'EUR'},changed));
    expect(()=>save('invalid')).toThrow();
    expect(listReceiptClientCorrections(f.sqlite,owner,id)[0]!.pendingAdjustmentId).toBeNull();
    expect(raw()).toEqual(original);
    const edited=save(String(original.spent_on));
    expect(f.repository.expenseDetail(owner,id)).toMatchObject({vendor:'Updated hotel',amount_minor:4300,version:edited.version});
    expect(raw()).toEqual(original);
    expect(listReceiptClientCorrections(f.sqlite,owner,id)[0]!.pendingAdjustmentId).toBeTruthy();
    controls.manageExpense(owner,{...source,version:edited.version,operation:'delete'});
    expect(f.repository.listExpensesForScope(owner).some(row=>row.id===id)).toBe(false);
    expect(raw()).toEqual(original);
    expect(listReceiptClientCorrections(f.sqlite,owner,id)[0]!.originalChargeMinor).toBe('5000');
  });

  it('issues receipt corrections with independent net, tax and gross and preserves paid cash', () => {
    const { f, owner, finance, time, expense, context, settings } = setup();
    settings.setProjectMode(owner, { projectId: f.project.id, mode: 'separate' });
    time('2026-08-03', 480);
    const expenseId = expense('2026-08-04', 5000n, 'hotel', null);
    const scope = { projectId: f.project.id, ...period };
    const view = quickInvoicePreview(context(owner), scope);
    const created = quickInvoiceCreate(context(owner), {
      ...scope, expectedTotalMinor: view.totalMinor, expectedCompanionTotalMinor: view.companion!.totalMinor,
      requestKey: 'rated-receipt-original',
    });
    if (!created.ok || !created.companion) throw new Error('Expected receipt draft');
    const invoiceId=created.companion.invoiceId;
    f.sqlite.prepare('UPDATE invoice_line SET tax_minor=1000,tax_amount_minor=1000,tax_bps=2000,net_amount_minor=5000,gross_amount_minor=6000 WHERE invoice_id=? AND source_id=?').run(invoiceId,expenseId);
    f.sqlite.prepare('UPDATE invoice SET subtotal_minor=5000,tax_minor=1000,total_minor=6000 WHERE id=?').run(invoiceId);
    const issue=(id:string)=>{f.repository.approveInvoiceDraft(finance,id);f.repository.issueInvoice(finance,id,'en');};
    // Import a historical rated receipt. Today's regular invoice generator applies its
    // automatic sales tax to hours only. All correction documents below use normal issuance.
    issue(created.invoiceId);
    const issuer=f.sqlite.prepare('SELECT tenant_id,deployment_id,legal_entity_revision_id,configuration_revision_id,snapshot_json FROM invoice WHERE id=?').get(created.invoiceId)!;
    const historicalLine=f.sqlite.prepare('SELECT * FROM invoice_line WHERE invoice_id=? AND source_id=?').get(invoiceId,expenseId)!;
    const issuedAt=new Date().toISOString();
    const historical=JSON.parse(String(issuer.snapshot_json));
    historical.invoice={...historical.invoice,id:invoiceId,currency:'EUR',subtotal_minor:'5000',tax_minor:'1000',total_minor:'6000'};
    historical.lines=[historicalLine];
    const snapshot=JSON.stringify(historical);
    f.sqlite.prepare(`UPDATE invoice SET state='issued',invoice_number=?,issued_at=?,snapshot_json=?,calculation_hash=?,
      tenant_id=?,deployment_id=?,legal_entity_revision_id=?,configuration_revision_id=? WHERE id=?`).run(
      'LEGACY-TAX-'+invoiceId,issuedAt,snapshot,createHash('sha256').update(snapshot).digest('hex'),
      issuer.tenant_id,issuer.deployment_id,issuer.legal_entity_revision_id,issuer.configuration_revision_id,invoiceId);
    f.repository.recordPayment(finance,{invoiceId,amountMinor:6000n,currency:'EUR',receivedAt:new Date().toISOString(),reference:'Original transfer',idempotencyKey:'rated-receipt-payment'});
    const documents=()=>listReceiptClientCorrections(f.sqlite,owner,expenseId)[0]!;
    const version=Number(f.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(expenseId)!.version);
    const command=(target:string,tax?:string)=>({expenseId,invoiceId,version,invoiceVersion:documents().invoiceVersion,correctedChargeMinor:target,...(tax===undefined?{}:{correctedTaxMinor:tax})});
    const stage=(request:ReturnType<typeof command>)=>stageReceiptClientCorrection(f.sqlite,f.repository,owner,request);
    const ledger=(id:string)=>f.v3.masterLedger(owner,{projectId:f.project.id}).find(row=>row.invoiceId===id);
    expect(documents()).toMatchObject({blocked:false,taxCanEdit:true,currentTaxMinor:'1000',currentChargeMinor:'6000'});
    const partial=command('3000');
    const credit=stage(partial);
    expect(stage(partial)).toEqual(credit);
    expect(()=>stage(command('3000','3100'))).toThrow();
    issue(credit.adjustmentInvoiceId);
    expect(ledger(credit.adjustmentInvoiceId)).toMatchObject({subtotalMinor:'-2500',taxMinor:'-500',totalMinor:'-3000'});
    expect(documents()).toMatchObject({currentTaxMinor:'500',currentChargeMinor:'3000'});
    expect(()=>stage(command('3000','3100'))).toThrow(/tax/i);
    const reclassify=stage(command('3000','300'));
    expect(reclassify.adjustmentInvoiceIds).toHaveLength(1);
    reclassify.adjustmentInvoiceIds.forEach(issue);
    expect(ledger(reclassify.adjustmentInvoiceIds[0]!)).toMatchObject({subtotalMinor:'200',taxMinor:'-200',totalMinor:'0',netOutstandingMinor:'0'});
    const removal=stage(command('0','0'));
    removal.adjustmentInvoiceIds.forEach(issue);
    expect(ledger(removal.adjustmentInvoiceId)).toMatchObject({subtotalMinor:'-2700',taxMinor:'-300',totalMinor:'-3000'});
    expect(documents()).toMatchObject({currentTaxMinor:'0',currentChargeMinor:'0'});
    expect(ledger(invoiceId)).toMatchObject({subtotalMinor:'5000',taxMinor:'1000',totalMinor:'6000',grossPaymentsMinor:'6000'});
    const stamp = new Date().toISOString().slice(0,10);
    const pack = f.v3.createAccountingPack(finance,stamp,stamp).snapshot as {
      invoiceRegister:Array<{invoiceId:string;netMinor:string;taxMinor:string;grossMinor:string}>
    };
    expect(pack.invoiceRegister.find(row=>row.invoiceId===reclassify.adjustmentInvoiceId)).toMatchObject({
      netMinor:'200',taxMinor:'-200',grossMinor:'0'
    });
    for(const id of [credit.adjustmentInvoiceId,...reclassify.adjustmentInvoiceIds,removal.adjustmentInvoiceId]){
      const line=f.sqlite.prepare('SELECT subtotal_minor net,tax_minor tax,total_minor gross,snapshot_json FROM invoice WHERE id=?').get(id)!;
      expect(Number(line.net)+Number(line.tax)).toBe(line.gross);
      const frozen=JSON.parse(String(line.snapshot_json));
      expect(frozen.lines[0]).toMatchObject({subtotal_minor:String(line.net),tax_amount_minor:String(line.tax),gross_amount_minor:String(line.gross)});
    }
  });
  it('stages and issues an exact receipt credit against a paid invoice while preserving cash and historical sources', () => {
    const { f, owner, finance, worker, time, expense, context, settings } = setup();
    settings.setProjectMode(owner, { projectId: f.project.id, mode: 'separate' });
    time('2026-08-03', 480);
    const id = expense('2026-08-04', 5000n, 'hotel', null);
    const other = expense('2026-08-05', 2500n, 'hotel', null);
    const scope = { projectId: f.project.id, ...period };
    const view = quickInvoicePreview(context(owner), scope);
    const pair = quickInvoiceCreate(context(owner), {
      ...scope,
      expectedTotalMinor: view.totalMinor,
      expectedCompanionTotalMinor: view.companion!.totalMinor,
      requestKey: 'expense-adjustment-fixture',
    });
    if (!pair.ok || !pair.companion) throw new Error('Expected the separate receipt invoice');
    const invoiceId = pair.companion.invoiceId;
    f.repository.approveInvoiceDraft(finance, invoiceId);
    f.repository.issueInvoice(finance, invoiceId, 'en');
    f.repository.recordPayment(finance, {
      invoiceId,
      amountMinor: 7500n,
      currency: 'EUR',
      receivedAt: new Date().toISOString(),
      reference: 'Received transfer',
      idempotencyKey: 'receipt-client-adjustment-paid',
    });
    const original = () =>
      f.sqlite.prepare('SELECT * FROM invoice_line WHERE invoice_id=? ORDER BY id').all(invoiceId);
    const originalLines = original();
    const [charge] = listReceiptClientCorrections(f.sqlite, owner, id);
    expect(charge).toMatchObject({
      invoiceId,
      invoiceState: 'paid',
      originalChargeMinor: '5000',
      currentChargeMinor: '5000',
      collectedMinor: '7500',
      outstandingMinor: '0',
      pendingAdjustmentId: null,
    });
    const version = Number(
      f.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(id)!.version,
    );
    const input = {
      expenseId: id,
      version,
      invoiceId,
      invoiceVersion: charge!.invoiceVersion,
      correctedChargeMinor: '0',
      reason: 'Duplicate on customer bill',
    };
    const stage = (value: typeof input = input) =>
      stageReceiptClientCorrection(f.sqlite, f.repository, owner, value);
    expect(() => stageReceiptClientCorrection(f.sqlite, f.repository, worker, input)).toThrow(
      /owner/i,
    );
    expect(() => stage({ ...input, invoiceId: pair.invoiceId })).toThrow(/no charge/i);
    const staged = stage();
    expect(stage()).toEqual(staged);
    expect(staged.amountMinor).toBe('-5000');
    expect(listReceiptClientCorrections(f.sqlite, owner, id)[0]).toMatchObject({
      currentChargeMinor: '5000',
      pendingAdjustmentId: staged.adjustmentInvoiceId,
    });
    expect(() => stage({ ...input, correctedChargeMinor: '3000' })).toThrow(/changed/i);
    f.repository.approveInvoiceDraft(finance, staged.adjustmentInvoiceId);
    f.repository.issueInvoice(finance, staged.adjustmentInvoiceId, 'en');
    expect(stage()).toEqual(staged);
    expect(listReceiptClientCorrections(f.sqlite, owner, id)[0]).toMatchObject({
      currentChargeMinor: '0',
      collectedMinor: '7500',
      outstandingMinor: '0',
      pendingAdjustmentId: null,
    });
    expect(listReceiptClientCorrections(f.sqlite, owner, other)[0]).toMatchObject({
      currentChargeMinor: '2500',
      blocked: false,
    });
    const otherVersion = Number(
      f.sqlite.prepare('SELECT version FROM expense WHERE id=?').get(other)!.version,
    );
    const correctOther = (target: string) => {
      const current = listReceiptClientCorrections(f.sqlite, owner, other)[0]!;
      return stage({
        ...input,
        expenseId: other,
        version: otherVersion,
        invoiceVersion: current.invoiceVersion,
        correctedChargeMinor: target,
      });
    };
    const issue = (documentId: string) => {
      f.repository.approveInvoiceDraft(finance, documentId);
      f.repository.issueInvoice(finance, documentId, 'en');
    };
    const debit = correctOther('3500');
    issue(debit.adjustmentInvoiceId);
    expect(listReceiptClientCorrections(f.sqlite, owner, other)[0]).toMatchObject({
      currentChargeMinor: '3500',
    });
    const remove = correctOther('0');
    expect(remove.amountMinor).toBe('-3500');
    expect(remove.adjustmentInvoiceIds).toHaveLength(2);
    for (const creditId of remove.adjustmentInvoiceIds) issue(creditId);
    const balances = f.v3.masterLedger(owner, { projectId: f.project.id });
    expect(balances.find((doc) => doc.invoiceId === debit.adjustmentInvoiceId)).toMatchObject({
      netOutstandingMinor: '0',
    });
    expect(listReceiptClientCorrections(f.sqlite, owner, other)[0]).toMatchObject({
      currentChargeMinor: '0',
      pendingAdjustmentIds: [],
    });
    expect(original()).toEqual(originalLines);
    expect(
      f.sqlite.prepare('SELECT COUNT(*) n FROM payment WHERE invoice_id=?').get(invoiceId),
    ).toEqual({ n: 1 });
  });
  it('reviews two distinct frozen recipient lists, rolls both back on a stale preview and reuses accepted deliveries', () => {
    const { f, root, owner, finance, worker, time, expense, context, settings } = setup();
    settings.setProjectMode(owner, { projectId: f.project.id, mode: 'separate' });
    time('2026-08-03', 480);
    expense('2026-08-04', 5000n, 'hotel', null);
    const input = { projectId: f.project.id, ...period };
    const view = quickInvoicePreview(context(owner), input);
    const pair = quickInvoiceCreate(context(owner), { ...input, expectedTotalMinor: view.totalMinor,
      expectedCompanionTotalMinor: view.companion!.totalMinor, requestKey: 'email-pair-preview' });
    if (!pair.ok || !pair.companion) throw new Error('Two drafts required');
    const ids = [pair.invoiceId, pair.companion.invoiceId];
    const previousRoot = process.env.JA_DOCUMENT_ROOT;
    process.env.JA_DOCUMENT_ROOT = root;
    try {
      mkdirSync(join(root, 'invoices'), { recursive: true });
      for (const [index, id] of ids.entries()) {
        const version = Number(f.sqlite.prepare('SELECT version FROM invoice WHERE id=?').get(id)?.version);
        setInvoiceDraftPresentation(f.sqlite, finance, id, { expectedVersion: version,
          recipients: { to: ['to' + index + '@example.test'], cc: ['cc' + index + '@example.test'] } });
        f.repository.approveInvoiceDraft(finance, id);
        f.repository.issueInvoice(finance, id, 'en');
        const key = 'invoices/' + id + '.pdf';
        const bytes = Buffer.from('%PDF-1.4\n' + id + '\n%%EOF');
        writeFileSync(join(root, key), bytes);
        f.v3.recordInvoicePdf(finance, id, key, sha(bytes), bytes.byteLength);
      }
      const count = () => Number(f.sqlite.prepare("SELECT count(*) n FROM outbox_event WHERE topic='invoice.email.requested'").get()?.n);
      expect(() => previewInvoiceEmailPair(f.sqlite, worker, ids)).toThrow();
      const reviews = previewInvoiceEmailPair(f.sqlite, owner, ids);
      expect(reviews.map(r => [r.to, r.cc, r.attachments[0]!.filename])).toEqual(ids.map((_, i) =>
        [['to' + i + '@example.test'], ['cc' + i + '@example.test', 'antonny.luty@j-aautomation.com'], reviews[i]!.invoiceNumber + '.pdf']));
      const invoices = reviews.map(r => ({ invoiceId: r.invoiceId, fingerprint: r.fingerprint }));
      expect(count()).toBe(0);
      expect(() => queueInvoiceEmailPair(f.sqlite, owner, { invoices, emailConfirmed: false })).toThrow();
      expect(() => queueInvoiceEmailPair(f.sqlite, owner, { invoices: [invoices[0]!, { ...invoices[1]!, fingerprint: '0'.repeat(64) }], emailConfirmed: true })).toThrow();
      expect(count()).toBe(0);
      const first = reviews[0]!;
      const accepted = queueInvoiceEmailToRecipients(f.sqlite, finance, { invoiceId: first.invoiceId,
        to: first.to, cc: first.cc, emailConfirmed: true, emailFingerprint: first.fingerprint });
      for (const item of accepted.deliveries)
        f.sqlite.prepare('UPDATE outbox_event SET delivered_at=? WHERE id=?').run(new Date().toISOString(), item.id);
      expect(count()).toBe(3);
      const result = queueInvoiceEmailPair(f.sqlite, finance, { invoices, emailConfirmed: true });
      expect(result.map(r => r.deliveries.map(item => item.status))).toEqual([['accepted', 'accepted', 'accepted'], ['queued', 'queued', 'queued']]);
      expect(count()).toBe(6);
      // Sent again unchanged: the same deliveries, flagged as reused (nothing new queued).
      expect(queueInvoiceEmailPair(f.sqlite, finance, { invoices, emailConfirmed: true })).toEqual(
        result.map(r => ({ ...r, deliveries: r.deliveries.map(item => ({ ...item, reused: true })) })),
      );

      expect(count()).toBe(6);
    } finally {
      if (previousRoot === undefined) delete process.env.JA_DOCUMENT_ROOT;
      else process.env.JA_DOCUMENT_ROOT = previousRoot;
    }
  });
  it('freezes the receipts at issue, appends them to the PDF and leaves the hours invoice unchanged', async () => {
    const env = setup();
    const { f, root, finance, owner, time, expense, receipt, context, settings } = env;
    const clientId = (
      f.sqlite.prepare('SELECT client_id FROM project WHERE id=?').get(f.project.id) as {
        client_id: string;
      }
    ).client_id;
    settings.setClientMode(owner, { clientId, mode: 'separate', expectedVersion: 0 });
    time('2026-08-03', 480);
    const taxiReceipt = receipt(await image('#cc0000', 'jpeg'), 'image/jpeg');
    const mealReceipt = receipt(await image('#00aa00', 'png'), 'image/png');
    const hotelReceipt = receipt(await receiptPdf(), 'application/pdf');
    const privateReceipt = receipt(await image('#0000cc', 'jpeg'), 'image/jpeg', {
      sensitive: true,
    });
    const taxi = expense('2026-08-04', 5006n, 'ground_transport', taxiReceipt);
    const meal = expense('2026-08-05', 2500n, 'meals', mealReceipt);
    const hotel = expense('2026-08-06', 12000n, 'hotel', hotelReceipt);
    const parking = expense('2026-08-07', 800n, 'parking', null);
    const privateOne = expense('2026-08-08', 900n, 'other', privateReceipt);
    // An approved expense of the same project that is not on the invoice: never appended.
    const unbilledReceipt = receipt(await image('#999999', 'jpeg'), 'image/jpeg');
    const internalExpense = expense('2026-08-09', 3700n, 'parking', unbilledReceipt, 'non_billable');

    const input = { projectId: f.project.id, ...period, expenseInvoice: 'setting' as const };
    const preview = quickInvoicePreview(context(owner), input);
    expect(preview.expenseChoice?.openCount).toBe(5);
    const created = quickInvoiceCreate(context(owner), {
      ...input,
      expectedTotalMinor: preview.totalMinor,
      expectedCompanionTotalMinor: preview.companion!.totalMinor,
      requestKey: 'rcpt-two-drafts',
    });
    if (!created.ok) throw new Error(created.reason);
    const hoursId = created.invoiceId;
    const expensesId = created.companion!.invoiceId;
    for (const id of [hoursId, expensesId]) {
      f.repository.approveInvoiceDraft(finance, id);
      f.repository.issueInvoice(finance, id, 'en');
    }

    const snapshotOf = (id: string) =>
      JSON.parse(
        (
          f.sqlite.prepare('SELECT snapshot_json FROM invoice WHERE id=?').get(id) as {
            snapshot_json: string;
          }
        ).snapshot_json,
      ) as Record<string, unknown>;
    const hoursSnapshot = snapshotOf(hoursId);
    const expensesSnapshot = snapshotOf(expensesId);
    const customerInvoice = renderInvoiceDocument(expensesSnapshot as InvoiceTemplateSnapshot).bodyHtml;
    for (const id of [taxi, meal, hotel, parking, privateOne]) {
      expect(customerInvoice).toContain(`data-invoice-source-id="${id}"`);
    }
    expect(customerInvoice).not.toContain(`data-invoice-source-id="${internalExpense}"`);
    expect(hoursSnapshot).not.toHaveProperty('receiptsAppendix');
    const appendix = expensesSnapshot.receiptsAppendix as {
      included: boolean;
      printMissingNote: boolean;
      items: Array<Record<string, unknown>>;
    };
    expect(appendix).toMatchObject({ version: 1, included: true, printMissingNote: true });
    // Only the invoice's own expenses, in line order, each with its frozen document hash.
    expect(appendix.items.map((item) => item.expenseId).sort()).toEqual(
      [taxi, meal, hotel, parking, privateOne].sort(),
    );
    const byExpense = new Map(appendix.items.map((item) => [item.expenseId, item]));
    expect(byExpense.get(taxi)).toMatchObject({
      documentId: taxiReceipt,
      included: true,
      mediaType: 'image/jpeg',
      sha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
    });
    expect(byExpense.get(parking)).toMatchObject({
      documentId: null,
      included: false,
      reason: 'missing',
    });
    expect(byExpense.get(privateOne)).toMatchObject({
      included: false,
      sensitive: true,
      reason: 'sensitive',
    });
    const appendixJson = JSON.stringify(appendix);
    expect(appendixJson).not.toContain(unbilledReceipt);
    // Worker privacy: no worker identity, reimbursement or cost data in the frozen appendix.
    expect(appendixJson).not.toContain(f.worker.userId);
    expect(appendixJson).not.toMatch(/reimburs|whoPaid|worker/iu);
    // The appendix reads private receipts on the invoice's behalf, like a download.
    expect(
      f.sqlite
        .prepare(
          "SELECT document_id,user_id FROM document_access_event WHERE action='invoice_receipts_appendix' ORDER BY document_id",
        )
        .all(),
    ).toEqual(
      [taxiReceipt, mealReceipt, hotelReceipt]
        .sort()
        .map((id) => ({ document_id: id, user_id: finance.userId })),
    );

    const run = runArtifactJobs({ repository: f.repository, v3: f.v3, documentRoot: root });
    expect(run.failed).toBe(0);
    const pdfOf = (id: string) => {
      const row = f.sqlite
        .prepare(
          'SELECT pdf_status,pdf_storage_key,pdf_sha256,pdf_byte_length FROM invoice WHERE id=?',
        )
        .get(id) as {
        pdf_status: string;
        pdf_storage_key: string;
        pdf_sha256: string;
        pdf_byte_length: number;
      };
      expect(row.pdf_status).toBe('ready');
      const bytes = new Uint8Array(readFileSync(join(root, row.pdf_storage_key)));
      expect(sha(bytes)).toBe(row.pdf_sha256);
      expect(bytes.byteLength).toBe(Number(row.pdf_byte_length));
      return bytes;
    };

    // Hours invoice: exactly the plain invoice render, byte for byte.
    const hoursPdf = pdfOf(hoursId);
    expect(sha(hoursPdf)).toBe(sha(invoicePdf(hoursSnapshot as InvoiceTemplateSnapshot)));

    // Expenses invoice: invoice pages, the note (parking), then 1 + 1 + 2 receipt pages.
    const plain = await PDFDocument.load(invoicePdf(expensesSnapshot as InvoiceTemplateSnapshot));
    const merged = await PDFDocument.load(pdfOf(expensesId));
    expect(merged.getPageCount()).toBe(plain.getPageCount() + 1 + 4);
  }, 300_000);
});
