import { error, fail, redirect } from '@sveltejs/kit';
import { openPortalRepository } from '$lib/server/portal-repository';
import { assertLiveSession, AccessDeniedError } from '@ja/database';
import { invoiceDocumentSnapshot } from '$lib/server/invoice-draft-preview';
import { billingActionFailure, billingActions } from '$lib/server/actions/billing-actions';
import { actionFail, actionSuccess } from '$lib/server/actions/action-message';
import { decimalToMinor } from '$lib/server/action-utils';
import { formObject } from '$lib/server/action-utils';
import { base } from '$app/paths';
import { ConflictError, InvoiceFxError, ValidationError, canRecalculateInvoiceCost, listInvoiceEmailHistory } from '@ja/database';
import { ensureInvoiceRevisionPdf } from '$lib/server/invoice-revision-pdf';
import { UNCLEAR_RESEND_OWNER_ONLY, queueInvoiceEmailFromDialog } from '$lib/server/invoice-email-form';

import { quickInvoiceBillTo } from '$lib/server/quick-invoice-bill-to';
import { invoiceExtrasMoveOffer, moveInvoiceExtrasFromDraft } from '$lib/server/invoice-extras-move';
import {
  DraftCurrencyInputError,
  changeDraftInvoiceCurrency,
  draftCurrencyPanel,
  parseDraftCurrencyFx,
} from '$lib/server/invoice-draft-currency';
import type { Actions, PageServerLoad } from './$types';

function invoiceLineMinor(value: string | undefined, currency: unknown): string | undefined {
  if (value === undefined) return undefined;
  const signed = value.startsWith('-');
  const minor = decimalToMinor((signed ? value.slice(1) : value).replace(',', '.'), currency);
  return minor === undefined ? undefined : signed ? `-${minor}` : minor;
}

export const load: PageServerLoad = ({ locals, params, url }) => {
  if (!locals.user) redirect(303, '/j-aautomation/app/login');
  const context = openPortalRepository(locals);
  try {
    assertLiveSession(context.sqlite, context.principal, AccessDeniedError);
    const preview = context.repository.invoicePreview(context.principal, params.id);
    const requested = url.searchParams.get('lang')?.trim().toLowerCase();
    const locale = requested === 'es' || requested === 'pt' ? requested : 'en';
    const state = String((preview.invoice as Record<string, unknown>).state ?? '');
    // Exact issue blockers (real issue path in a rolled-back savepoint) for the Issue button.
    const issueCheck =
      ['draft', 'approved'].includes(state) &&
      ['owner_admin', 'finance_admin'].includes(context.principal.role)
        ? context.repository.invoiceIssueDryRun(context.principal, params.id)
        : null;
    // Current balance for the one-step "Record payment" panel (finance roles only).
    let balance: {
      outstandingMinor: string;
      collectedMinor: string;
      creditedMinor: string;
      currency: string;
      /** Payments and reversals in date order, for the read-only history (T12 round 2). */
      history: Array<{ kind: 'payment' | 'reversal'; date: string; amountMinor: string }>;
    } | null = null;
    // Plan 08 6.5: the cost-freeze state for "Recalculate cost with today's rules" (owner /
    // finance; never a back office with pay hidden). Only the three keys the action needs.
    let costRecalc: { costBasis: unknown; costRevision: unknown; costFrozenAt: unknown } | null = null;
    if (
      ['issued', 'sent', 'partially_paid', 'overdue', 'paid'].includes(state) &&
      ['owner_admin', 'finance_admin', 'auditor_read_only'].includes(context.principal.role)
    ) {
      const row = context.v3
        .masterLedger(context.principal, { projectId: String((preview.invoice as Record<string, unknown>).project_id ?? '') })
        .find((entry) => entry.invoiceId === params.id);
      if (row && canRecalculateInvoiceCost(context.principal))
        costRecalc = { costBasis: row.costBasis, costRevision: row.costRevision, costFrozenAt: row.costFrozenAt };
      if (row)
        balance = {
          // What the client still owes: net of payments and of credit notes (T12).
          outstandingMinor: String(row.netOutstandingMinor ?? row.outstandingMinor),
          collectedMinor: String(row.collectedMinor),
          creditedMinor: String(row.appliedCreditMinor ?? '0'),
          currency: String(row.currency),
          history: [
            ...((row.payments ?? []) as Array<Record<string, unknown>>).map((payment) => ({
              kind: 'payment' as const,
              date: String(payment.received_at ?? '').slice(0, 10),
              amountMinor: String(payment.grossAmountMinor ?? '0'),
            })),
            ...((row.paymentReversals ?? []) as Array<Record<string, unknown>>).map((reversal) => ({
              kind: 'reversal' as const,
              date: String(reversal.effectiveAt ?? '').slice(0, 10),
              amountMinor: String(reversal.amountMinor ?? '0'),
            })),
          ].sort((a, b) => a.date.localeCompare(b.date)),
        };
    }
    // R3 "Bill to" options for an unissued draft (finance roles only).
    const invoiceRow = preview.invoice as Record<string, unknown>;
    const billToOptions =
      state === 'draft' && ['owner_admin', 'finance_admin'].includes(context.principal.role)
        ? quickInvoiceBillTo(
            context,
            String(invoiceRow.project_id ?? ''),
            invoiceRow.billing_rule_id ? String(invoiceRow.billing_rule_id) : null,
          )
        : null;
    // "Put them on the hours / expenses invoice" on an open draft (plan 04 §6.5); null otherwise.
    const extrasMove = state === 'draft' ? invoiceExtrasMoveOffer(context, params.id) : null;
    // "Currency" of a saved draft: change the rate or go back to the project currency (owner / finance).
    let draftCurrency: ReturnType<typeof draftCurrencyPanel> = null;
    if (state === 'draft') {
      try {
        draftCurrency = draftCurrencyPanel(context, params.id);
      } catch {
        draftCurrency = null;
      }
    }
    // Who got this invoice by e-mail, with which project files (owner / finance only).
    let emailHistory: ReturnType<typeof listInvoiceEmailHistory> = [];
    if (!['draft', 'approved'].includes(state) && ['owner_admin', 'finance_admin'].includes(context.principal.role)) {
      try {
        emailHistory = listInvoiceEmailHistory(context.sqlite, context.principal, params.id);
      } catch {
        emailHistory = [];
      }
    }
    return {
      user: locals.user,
      preview,
      billToOptions,
      issueCheck,
      balance,
      extrasMove,
      draftCurrency,
      costRecalc,
      emailHistory,
      documentSnapshot: invoiceDocumentSnapshot(preview, locale),
    };
  } catch {
    error(404, 'detail.invoice.notFound');
  } finally {
    context.sqlite.close();
  }
};

const asBilling = <T extends { params: Record<string, string> }>(event: T) => ({
  ...event,
  params: { ...event.params, section: 'billing' },
});

export const actions: Actions = {
  /** R3: office and recipients of this unissued draft ('project' / '' / office id; list or default). */
  setInvoiceBillTo: async ({ locals, request, params }) => {
    if (!locals.user) return fail(401, { success: false, action: 'setInvoiceBillTo' });
    const form = await request.formData();
    const office = String(form.get('office') ?? 'project');
    const recipientsMode = String(form.get('recipientsMode') ?? 'default');
    const list = (field: string) => String(form.get(field) ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    const context = openPortalRepository(locals);
    try {
      context.repository.setInvoiceDraftBillTo(context.principal, params.id, {
        office: office === 'project' ? 'default' : { officeId: office || null },
        recipients: recipientsMode === 'list' ? { to: list('recipients'), cc: list('cc') } : 'default',
      });
      return { success: true, action: 'setInvoiceBillTo' };
    } catch (caught) {
      if (caught instanceof AccessDeniedError)
        return fail(403, { success: false, action: 'setInvoiceBillTo', message: caught.message });
      if (caught instanceof ValidationError || caught instanceof ConflictError)
        return fail(400, { success: false, action: 'setInvoiceBillTo', message: caught.message });
      throw caught;
    } finally {
      context.sqlite.close();
    }
  },
  /** R3: inline "Add contact" from Bill to: a real, audited contact of the invoice client. */
  addBillToContact: async ({ locals, request, params }) => {
    if (!locals.user) return fail(401, { success: false, action: 'addBillToContact' });
    const form = await request.formData();
    const context = openPortalRepository(locals);
    try {
      const row = context.sqlite
        .prepare('SELECT p.client_id FROM invoice i JOIN project p ON p.id=i.project_id WHERE i.id=?')
        .get(params.id) as { client_id: string } | undefined;
      if (!row) throw new ValidationError('Invoice not found');
      const email = String(form.get('email') ?? '').trim();
      const officeId = String(form.get('officeId') ?? '').trim();
      context.repository.createClientContact(context.principal, {
        clientId: row.client_id,
        name: String(form.get('name') ?? ''),
        email,
        ...(officeId ? { officeId } : {}),
      });
      return { success: true, action: 'addBillToContact', email: email.toLowerCase() };
    } catch (caught) {
      if (caught instanceof AccessDeniedError)
        return fail(403, { success: false, action: 'addBillToContact', message: caught.message });
      if (caught instanceof ValidationError || caught instanceof ConflictError)
        return fail(400, { success: false, action: 'addBillToContact', message: caught.message });
      throw caught;
    } finally {
      context.sqlite.close();
    }
  },
  updateInvoiceDraftDetails: (event) => billingActions.updateInvoiceDraftDetails(asBilling(event)),
  issueInvoice: (event) => billingActions.issueReviewedInvoice(asBilling(event)),
  sendInvoice: (event) => billingActions.sendInvoice(asBilling(event)),
  recordPayment: (event) => billingActions.recordPayment(asBilling(event)),
  deleteInvoice: (event) => billingActions.deleteInvoice(asBilling(event)),
  /**
   * Inline invoice editing (2026-11-25): one clicked field of the rendered draft is saved
   * through the matching reviewed path. Header texts and line descriptions stay on this
   * draft unless "also update the record" is ticked; rate/hours change this invoice only.
   * Bank and payee fields are company-wide issuer settings (owner-only, audited, notified).
   */
  editInvoiceField: async ({ locals, request, params }) => {
    const extra = { actionName: 'editInvoiceField', correlationId: locals.correlationId };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extra,
        code: 'INVOICE_SIGN_IN_REQUIRED',
      });
    const object = (await formObject(request).catch(() => null)) as Record<string, string> | null;
    const field = String(object?.field ?? '');
    const value = String(object?.value ?? '');
    const version = Number(object?.version);
    const also = object?.alsoUpdateRecord === 'on' || object?.alsoUpdateRecord === 'true';
    if (!object || !field || !Number.isSafeInteger(version) || version < 0)
      return actionFail(400, 'action.error.validation', {}, 'Reload the invoice and try again.', {
        ...extra,
        code: 'INVOICE_EDIT_INVALID',
      });
    const context = openPortalRepository(locals);
    try {
      const repository = context.repository;
      const principal = context.principal;
      if (field === 'invoiceNumber') {
        // Owner chooses the number this draft is issued with (empty = automatic number).
        repository.setDraftInvoiceNumber(principal, params.id, { expectedVersion: version, number: value });
      } else if (['client', 'clientAddress', 'projectName', 'costCenter', 'lineDescription'].includes(field)) {
        repository.updateInvoiceDraftPresentation(principal, params.id, {
          expectedVersion: version,
          field: (field === 'client' ? 'clientName' : field) as never,
          value,
          lineKey: object.lineKey,
          alsoUpdateRecord: also,
        });
      } else if (field === 'line') {
        // Only values the user actually changed are applied.
        const changed = (name: string) => {
          const next = object[name]?.trim() ?? '';
          const before = object[`original${name.charAt(0).toUpperCase()}${name.slice(1)}`]?.trim() ?? '';
          return next && next !== before ? next : undefined;
        };
        const rate = changed('rate');
        const quantity = changed('quantity') ?? changed('hours');
        const currency = rate
          ? context.sqlite.prepare('SELECT currency FROM invoice WHERE id=?').get(params.id)?.currency
          : undefined;
        const rateMinor = invoiceLineMinor(rate, currency);
        if (rate && rateMinor === undefined)
          return actionFail(400, 'action.error.validation', {}, 'Enter a valid unit price.', {
            ...extra, code: 'INVOICE_EDIT_LINE_INVALID',
            fieldErrors: { rate: ['Enter an amount, for example 85.00'] },
          });
        repository.editDraftInvoiceLine(principal, params.id, {
          expectedVersion: version,
          lineId: String(object.lineId ?? ''),
          description: changed('description') ?? changed('value'),
          quantity,
          rateMinor,
        });
      } else if (
        [
          'bankSwiftNumber',
          'bankAccountNumber',
          'bankName',
          'beneficiary',
          'bankAchRouting',
          'bankWireRouting',
          'bankSwiftEur',
        ].includes(field)
      ) {
        repository.updateIssuerDocumentSettings(principal, {
          legalEntityId: object.legalEntityId,
          currency: object.currency,
          expectedVersion: Number(object.settingsVersion ?? 0),
          [field]: value,
        });
      } else if (['purchaseNo', 'invoiceDate', 'dueDate', 'paymentTermsDays', 'pastDueNotice'].includes(field)) {
        repository.updateInvoiceDraftCustomizations(principal, params.id, {
          expectedVersion: version,
          ...(field === 'pastDueNotice'
            ? { termsAndInstructions: { pastDueNotice: value } }
            : field === 'paymentTermsDays'
              ? { paymentTermsDays: Number(value) }
              : { [field]: value }),
          ...(also && ['purchaseNo', 'paymentTermsDays', 'pastDueNotice'].includes(field)
            ? {
                applyToFutureInvoices: true,
                expectedProjectVersion: Number(object.projectVersion) || undefined,
                expectedBillingRuleVersion: Number(object.billingRuleVersion) || undefined,
              }
            : {}),
        } as never);
      } else
        return actionFail(400, 'action.error.validation', {}, 'This part of the invoice cannot be edited here.', {
          ...extra,
          code: 'INVOICE_EDIT_FIELD_UNSUPPORTED',
        });
    } catch (caught) {
      return billingActionFailure(caught, 'editInvoiceField', context.principal.role);
    } finally {
      context.sqlite.close();
    }
    return actionSuccess('action.billing.invoiceDraftDetailsSaved', {}, 'Invoice saved.');
  },
  /**
   * Correct an ISSUED invoice (owner decision 2026-11-25): same number, new version. The
   * clicked value is saved as version 2 (3 ...); version 1 and its PDF stay in the history.
   * The corrected PDF is rendered at once. Saving never emails anyone: "send the corrected
   * invoice" only asks the page to open the email preview, and the email is queued by
   * `emailInvoice` after the user confirms it there (owner rule 2026-12-04).
   */
  correctIssuedInvoice: async ({ locals, request, params }) => {
    const extra = { actionName: 'correctIssuedInvoice', correlationId: locals.correlationId };
    const fail = (status: number, message: string, code: string) =>
      actionFail(status, 'action.error.validation', {}, message, {
        ...extra,
        code,
        inlineMessage: message,
      });
    if (!locals.user) return fail(401, 'Sign in again to save.', 'INVOICE_SIGN_IN_REQUIRED');
    const object = (await formObject(request).catch(() => null)) as Record<string, string> | null;
    const field = String(object?.field ?? '');
    const revision = Number(object?.revision);
    if (!object || !field || !Number.isSafeInteger(revision) || revision < 1)
      return fail(400, 'Reload the invoice and try again.', 'INVOICE_CORRECTION_INVALID');
    const changed = (name: string) => {
      const next = object[name]?.trim() ?? '';
      const before =
        object[`original${name.charAt(0).toUpperCase()}${name.slice(1)}`]?.trim() ?? '';
      return next && next !== before ? next : undefined;
    };
    const rate = field === 'line' ? changed('rate') : undefined;
    const amount = field === 'line' ? changed('amount') : undefined;
    const context = openPortalRepository(locals);
    try {
      const currency = rate || amount
        ? context.sqlite.prepare('SELECT currency FROM invoice WHERE id=?').get(params.id)?.currency
        : undefined;
      const rateMinor = invoiceLineMinor(rate, currency);
      const amountMinor = invoiceLineMinor(amount, currency);
      if ((rate && rateMinor === undefined) || (amount && amountMinor === undefined))
        return fail(400, 'Enter a valid amount in the invoice currency.', 'INVOICE_CORRECTION_AMOUNT');
      const saved = context.repository.correctIssuedInvoice(context.principal, params.id, {
        expectedRevision: revision,
        field: field as never,
        value: object.value,
        lineId: object.lineId,
        description: field === 'line' ? changed('description') ?? changed('value') : undefined,
        quantity: field === 'line' ? changed('quantity') ?? changed('hours') : undefined,
        unitPriceMinor: rateMinor === undefined ? undefined : BigInt(rateMinor),
        amountMinor: amountMinor === undefined ? undefined : BigInt(amountMinor),
        reason: object.reason,
      });
      let pdfReady = false;
      try {
        pdfReady = (await ensureInvoiceRevisionPdf(context, params.id, saved.revisionNumber)).ready;
      } catch (cause) {
        // The version is saved; its PDF is rendered again on the next save or download.
        console.error('Corrected invoice PDF render failed', { invoiceId: params.id, cause });
      }
      return {
        ...actionSuccess('action.billing.invoiceVersionSaved', {}, 'Corrected invoice saved.'),
        ...extra,
        revisionNumber: saved.revisionNumber,
        invoiceNumber: saved.invoiceNumber,
        pdfReady,
        previewEmail:
          object.sendCorrected === 'on' || object.sendCorrected === 'true'
            ? String(object.recipient ?? '').slice(0, 254)
            : null,
      };
    } catch (caught) {
      if (caught instanceof AccessDeniedError)
        return fail(403, 'Only the owner can correct an issued invoice.', 'INVOICE_CORRECTION_FORBIDDEN');
      if (caught instanceof ConflictError)
        return fail(409, caught.message, 'INVOICE_CORRECTION_CONFLICT');
      if (caught instanceof ValidationError)
        return fail(400, caught.message, 'INVOICE_CORRECTION_INVALID');
      return billingActionFailure(caught, 'correctIssuedInvoice', context.principal.role);
    } finally {
      context.sqlite.close();
    }
  },
  /**
   * Queue the invoice email the user just reviewed in the preview dialog. The
   * database refuses it unless emailConfirmed and the preview fingerprint match.
   */
  emailInvoice: async ({ locals, request, params }) => {
    const extra = { actionName: 'emailInvoice', correlationId: locals.correlationId };
    const fail = (status: number, message: string, code: string) =>
      actionFail(status, 'action.error.validation', {}, message, {
        ...extra,
        code,
        inlineMessage: message,
      });
    if (!locals.user) return fail(401, 'Sign in again to send.', 'INVOICE_SIGN_IN_REQUIRED');
    const object = (await formObject(request).catch(() => null)) as Record<string, string> | null;
    if (!object) return fail(400, 'Reload the invoice and try again.', 'INVOICE_EMAIL_INVALID');
    const context = openPortalRepository(locals);
    try {
      const result = queueInvoiceEmailFromDialog(context.sqlite, context.principal, params.id, object);
      if (result.status === 'uncertain')
        return fail(
          409,
          'A delivery request for this invoice, recipient and PDF is already uncertain. Check the mail server before sending again.',
          'BILLING_EMAIL_DELIVERY_UNCERTAIN',
        );
      return {
        ...actionSuccess(`action.billing.invoiceEmail.${result.status}`, {}, 'Invoice email request recorded'),
        ...extra,
        email: result.status,
        ...(result.firstName ? { firstName: result.firstName, more: result.more ?? 0 } : {}),
        // Addresses that already had this exact e-mail: nothing new was sent to them.
        reusedTo: result.reusedTo ?? [],
      };
    } catch (caught) {
      if (caught instanceof AccessDeniedError)
        return caught.message === UNCLEAR_RESEND_OWNER_ONLY
          ? fail(403, UNCLEAR_RESEND_OWNER_ONLY, 'INVOICE_EMAIL_RESEND_OWNER_ONLY')
          : fail(403, 'Only finance or the owner can email an invoice.', 'INVOICE_EMAIL_FORBIDDEN');

      if (caught instanceof ConflictError) return fail(409, caught.message, 'INVOICE_EMAIL_CONFLICT');
      if (caught instanceof ValidationError) return fail(400, caught.message, 'INVOICE_EMAIL_INVALID');
      return billingActionFailure(caught, 'emailInvoice', context.principal.role);
    } finally {
      context.sqlite.close();
    }
  },
  /**
   * "Put them on the hours invoice" / "Put them on the expenses invoice" (plan 04 §6.5), after
   * the confirmation dialog. A draft left with nothing is deleted only when the dialog said so
   * (deleteEmptyDraft); then the page goes to the receiving draft, or to Billing.
   */
  moveInvoiceExtras: async ({ locals, request, params, url }) => {
    const extra = { actionName: 'moveInvoiceExtras', correlationId: locals.correlationId };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extra,
        code: 'INVOICE_SIGN_IN_REQUIRED',
      });
    const object = await formObject(request).catch(() => null);
    const version = Number(object?.version);
    const placement = object?.placement;
    if (
      !object ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      (placement !== 'hours' && placement !== 'expenses')
    )
      return actionFail(400, 'action.error.validation', {}, 'Reload the invoice and try again.', {
        ...extra,
        code: 'INVOICE_EXTRAS_MOVE_INVALID',
      });
    const context = openPortalRepository(locals);
    let target: string;
    try {
      const moved = moveInvoiceExtrasFromDraft(context, params.id, {
        placement,
        expectedVersion: version,
        deleteEmptyDraft: object.deleteEmptyDraft === 'on' || object.deleteEmptyDraft === 'true',
      });
      const lang = url.searchParams.get('lang');
      const langQuery = lang ? `lang=${encodeURIComponent(lang)}` : '';
      target = moved.nextInvoiceId
        ? `${base}/app/billing/invoices/${encodeURIComponent(moved.nextInvoiceId)}?extrasMoved=1${langQuery ? `&${langQuery}` : ''}`
        : `${base}/app/billing${langQuery ? `?${langQuery}` : ''}`;
    } catch (caught) {
      return billingActionFailure(caught, 'moveInvoiceExtras', context.principal.role);
    } finally {
      context.sqlite.close();
    }
    redirect(303, target);
  },
  /**
   * "Currency" of a saved draft (fx review 2026-12-09): apply or change the per-invoice rate, or
   * go back to the project currency (fx empty / null). The draft is rebuilt by the same engine
   * path as New invoice (rate checked against the server's proposal, fx_apply / fx_clear audit).
   * Answers JSON for the panel: the draft id to show (a period draft may get a new id).
   */
  changeInvoiceCurrency: async ({ locals, request, params }) => {
    const extra = { actionName: 'changeInvoiceCurrency', correlationId: locals.correlationId };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extra,
        code: 'INVOICE_SIGN_IN_REQUIRED',
      });
    const object = await formObject(request).catch(() => null);
    const version = Number(object?.version);
    if (!object || !Number.isSafeInteger(version) || version < 1)
      return actionFail(400, 'action.error.validation', {}, 'Reload the invoice and try again.', {
        ...extra,
        code: 'INVOICE_CURRENCY_VERSION_REQUIRED',
      });
    const context = openPortalRepository(locals);
    try {
      const fx = parseDraftCurrencyFx(object.fx);
      const result = changeDraftInvoiceCurrency(context, params.id, { expectedVersion: version, fx });
      return {
        ...actionSuccess('action.billing.invoiceDraftDetailsSaved', {}, 'Invoice saved.'),
        action: 'changeInvoiceCurrency',
        invoiceId: result.id,
        ratesConverted: result.ratesConverted,
        ratesRemoved: result.ratesRemoved,
      };
    } catch (caught) {
      // The rate moved, is stale or cannot be proposed: the panel explains it (fx-api.md codes).
      if (caught instanceof InvoiceFxError)
        return fail(caught.code === 'FX_INVALID' ? 400 : 409, {
          success: false,
          action: 'changeInvoiceCurrency',
          code: caught.code,
          message: caught.message,
          ...(caught.proposal ? { proposal: caught.proposal } : {}),
        });
      if (caught instanceof DraftCurrencyInputError)
        return actionFail(400, 'action.error.validation', {}, caught.message, {
          ...extra,
          code: 'INVOICE_CURRENCY_INVALID',
        });
      return billingActionFailure(caught, 'changeInvoiceCurrency', context.principal.role);
    } finally {
      context.sqlite.close();
    }
  },
  /** Round 2: rebuild a stale draft from the current hours, rates and settings. */
  refreshInvoiceDraft: async ({ locals, request, params, url }) => {
    const extra = { actionName: 'refreshInvoiceDraft', correlationId: locals.correlationId };
    if (!locals.user)
      return actionFail(401, 'action.error.unauthenticated', {}, undefined, {
        ...extra,
        code: 'INVOICE_SIGN_IN_REQUIRED',
      });
    const object = await formObject(request).catch(() => null);
    const version = Number(object?.version);
    if (!object || !Number.isSafeInteger(version) || version < 1)
      return actionFail(400, 'action.error.validation', {}, 'Reload the invoice and try again.', {
        ...extra,
        code: 'INVOICE_REFRESH_VERSION_REQUIRED',
      });
    const context = openPortalRepository(locals);
    let target: string;
    try {
      const result = context.repository.refreshInvoiceDraft(context.principal, params.id, version);
      const lang = url.searchParams.get('lang');
      target = `${base}/app/billing/invoices/${encodeURIComponent(result.id)}?refreshed=1${lang ? `&lang=${encodeURIComponent(lang)}` : ''}`;
    } catch (caught) {
      return billingActionFailure(caught, 'refreshInvoiceDraft', context.principal.role);
    } finally {
      context.sqlite.close();
    }
    redirect(303, target);
  },
};
