import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * R2 invoice UI wiring (plan 04 sections 8, 9, 13): the invoice page, the billing list, the
 * client directory and the new components use the agreed routes, words and accessibility
 * rules (labels, 44 px targets, keyboard, live regions).
 */
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const dir = 'apps/portal/src/lib/portal/invoice-actions';
const page = () => read('apps/portal/src/routes/app/billing/invoices/[id]/+page.svelte');

describe('invoice page', () => {
  it('offers Fix / Cancel and make a new one / More > Delete for good on issued invoices', () => {
    const source = page();
    expect(source).toContain('<InvoiceAfterIssueActions');
    expect(source).toContain('canFix={canCorrectIssued}');
    expect(source).toContain('canCancel={canCancelAndReplace}');
    expect(source).toContain('canDeleteForGood={isOwner}');
    expect(source).toContain("<summary>{ia('fix')}</summary>");
    // The purge is not shown twice on an issued invoice: it lives under "More".
    expect(source).toMatch(/\{#if isOwner && !\(canManageInvoice && \['issued'/u);
  });

  it('shows the title field on drafts and issued invoices and the send form', () => {
    const source = page();
    expect(source).toContain('<InvoiceTitleField');
    expect(source).toContain("mode={canEditDraft ? 'draft' : 'issued'}");
    expect(source).toContain('<InvoiceSendPanel');
  });

  it('words a cancelled invoice as cancelled, with its replacement link or pending line', () => {
    const source = page();
    expect(source).toContain("invoiceState === 'void' ? ia('cancelled')");
    expect(source).toContain("ia('replacedByLink'");
    expect(source).toContain("ia('replacesLink'");
    expect(source).toContain("ia('pending')");
    expect(source).toContain("ia('pendingFix')");
  });
});

describe('components', () => {
  it('cancel dialog: named question, two verbs, prefilled reason, one idempotency key', () => {
    const source = read(`${dir}/CancelInvoiceDialog.svelte`);
    expect(source).toContain('/cancel-and-replace');
    expect(source).toContain("t('cancelConfirm', { number: invoiceNumber })");
    expect(source).toContain("t('cancelYes')");
    expect(source).toContain("t('cancelNo')");
    expect(source).toContain("reason = openReplacement ? t('cancelReasonDefault') : ''");
    expect(source).toContain('if (openReplacement && result.newInvoice)');
    expect(source).toContain("t('cancelFinance')");
    expect(source).not.toContain('reason.trim().length');
    expect(source).toContain('idempotencyKey = cancelIdempotencyKey(invoiceId, version)');
    expect(source).toContain('aria-labelledby="cancel-invoice-title"');
    expect(source).toContain("method: 'POST'");
    expect(source).not.toMatch(/>\s*\{t\('cancel'\)\}\s*</u);
  });

  it('delete for good: the delete-for-good route, payments shown, typed number, under More', () => {
    const actions = read(`${dir}/InvoiceAfterIssueActions.svelte`);
    expect(actions).toContain('<InvoiceDeleteForGood');
    expect(actions).toContain("<summary>{t('more')}</summary>");
    expect(actions).not.toContain('<OwnerTestDataDelete');
    const source = read(`${dir}/InvoiceDeleteForGood.svelte`);
    expect(source).toContain('/delete-for-good`');
    expect(source).toContain("t('deleteForGoodPayments', { count: plan.payments.count })");
    expect(source).toContain('formatDate(line.date)');
    expect(source).toContain("t('deleteForGoodPaymentsTotal'");
    expect(source).toContain("t('blockPaymentsFix')");
    expect(source).toContain("t('deleteForGoodType', { number: plan.confirmation })");
    expect(source).toContain('fingerprint: plan.fingerprint');
    expect(source).toContain('deleteConfirmationMatches(plan, typed)');
    // The invoice page hands over the payments it already shows (date + amount).
    expect(page()).toContain("filter((entry) => entry.kind === 'payment')");
  });

  it('title: draft through PATCH draft-presentation, issued through POST fix', () => {
    const source = read(`${dir}/InvoiceTitleField.svelte`);
    expect(source).toContain('/draft-presentation`');
    expect(source).toContain("method: 'PATCH'");
    expect(source).toContain('/fix`');
    expect(source).toContain("field: 'invoiceTitle'");
    expect(source).toContain('expectedRevision: Number(revision)');
    expect(source).toContain('<label for="invoice-title-input">');
    expect(source).toContain("t('fixNotSent')");
  });

  it('send form: chips with labels, CC help, inline add through the invoice contacts route', () => {
    const source = read(`${dir}/InvoiceSendFields.svelte`);
    expect(source).toContain("invoiceActionsText(locale, 'ccHelp')");
    expect(source).toContain('/contacts`');
    expect(source).toContain("t('remove', { name: nameFor(email) })");
    expect(source).toContain('{ capture: true }');
    expect(source).not.toContain('emailChoice');
    expect(source).not.toContain('formdata');
    const billing = read('apps/portal/src/lib/portal/sections/BillingSection.svelte');
    expect(billing).toContain('<InvoiceSendPanel');
    expect(billing).not.toContain('action="?/emailInvoice"');
    expect(billing).toContain('<ShowCancelledChip');
    expect(billing).toContain('count={cancelledCount(summaryInvoices)}');
    expect(billing).toContain('withoutCancelled(');
  });

  it('contact archive: Archive + Undo toast + Show archived with Restore', () => {
    const helper = read(`${dir}/contact-archive.ts`);
    expect(helper).toContain("'archiveClientContact' | 'restoreClientContact'");
    expect(helper).toContain('/app/api/invoices/contacts/');
    expect(helper).toContain("archived: '1'");
    expect(helper).toContain('UNDO_TOAST_MS = 10_000');
    const list = read(`${dir}/ArchivedContactsList.svelte`);
    expect(list).toContain('loadArchivedContacts(id)');
    expect(list).toContain("t('showArchived', { count: rows.length })");
    const toast = read(`${dir}/ContactUndoToast.svelte`);
    expect(toast).toContain('aria-live="polite"');
    expect(toast).toContain("t('undo')");
    const directory = read('apps/portal/src/lib/portal/sections/ClientDirectorySection.svelte');
    expect(directory).toContain('!contact.archived_at');
  });

  it('every new interactive control keeps a 44 px target and visible focus', () => {
    for (const file of [
      'CancelInvoiceDialog.svelte',
      'InvoiceAfterIssueActions.svelte',
      'InvoiceTitleField.svelte',
      'InvoiceSendFields.svelte',
      'ShowCancelledChip.svelte',
      'ContactArchiveButton.svelte',
      'ContactUndoToast.svelte',
      'ArchivedContactsList.svelte',
      'InvoiceDeleteForGood.svelte',
    ]) {
      const source = read(`${dir}/${file}`);
      expect(source, file).toMatch(/min-height: 2\.75rem/u);
      expect(source, file).not.toMatch(/font-size:\s*0[;\s]/u);
    }
  });

  it('the send panel loads from GET /send (the duplicate recipients route is gone)', () => {
    expect(existsSync(resolve(process.cwd(), 'apps/portal/src/routes/app/api/invoices/[id]/recipients/+server.ts'))).toBe(false);
    const panel = read('apps/portal/src/lib/portal/invoice-actions/InvoiceSendPanel.svelte');
    expect(panel).toContain('/send`');
    expect(panel).not.toContain('/recipients');
    const route = read('apps/portal/src/routes/app/api/invoices/[id]/send/+server.ts');
    expect(route).toContain('export const GET');
    expect(route).toContain('FINANCE_ROLES');
    // Read only: sending goes through the shared email-preview endpoint and dialog.
    expect(route).not.toContain('export const POST');
    for (const key of ['own:', 'contacts:', 'clientBillingEmail:', 'clientId:', 'myEmail:', 'canAddContact:'])
      expect(route).toContain(key);
  });
});

describe('no e-mail without the confirmation dialog (Álvaro, 2026-12-04)', () => {
  it('the send form previews through the shared endpoint and confirms in EmailConfirmDialog', () => {
    const form = read(`${dir}/InvoiceSendForm.svelte`);
    expect(existsSync(resolve(process.cwd(), `${dir}/InvoiceSendConfirmDialog.svelte`))).toBe(false);
    expect(form).toContain('<EmailConfirmDialog');
    // 2026-12-08: the same shared preview URL, plus the ticked project files (doc= query).
    expect(form).toMatch(/fetchEmailPreview\(\s*withDocumentPreviewQuery\(invoiceEmailPreviewUrl\(base, invoiceId, current\)/u);
    expect(form).toContain('action="?/emailInvoice"');
    // The dialog posts exactly the lists it showed, never the form's current state.
    expect(form).toContain("to: preview.to.join(',')");
    expect(form).toContain("cc: preview.cc.join(',')");
    const dialog = read('apps/portal/src/lib/portal/ui/EmailConfirmDialog.svelte');
    expect(dialog).toContain('name="emailFingerprint" value={preview.fingerprint}');
    expect(dialog).toContain('name="emailConfirmed" value="true"');
    expect(dialog).toContain('dialog.showModal()');
    const endpoint = read('apps/portal/src/routes/app/api/invoices/[id]/email-preview/+server.ts');
    expect(endpoint).toContain("url.searchParams.getAll('to')");
  });

  it('a fix never e-mails: the correction form has no "send the corrected invoice" option', () => {
    const source = page();
    expect(source).not.toContain('sendCorrected');
    expect(source).not.toContain('The corrected invoice email is queued.');
    expect(source).toContain("ia('fixNotSent')");
    expect(source).toContain("ia('sendNewVersion')");
    expect(source).toContain('bind:open={sendPanelOpen}');
  });

  it('no invoice-actions component posts a one-click e-mail', () => {
    for (const file of ['InvoiceSendForm.svelte', 'InvoiceSendFields.svelte', 'InvoiceSendPanel.svelte']) {
      const source = read(`${dir}/${file}`);
      expect(source, file).not.toContain('emailConfirmed: true');
      // Only EmailConfirmDialog carries the preview fingerprint (inline "Add contact" may POST).
      expect(source, file).not.toContain('emailFingerprint');
      expect(source, file).not.toContain('/send`, { method');
    }
  });
});
