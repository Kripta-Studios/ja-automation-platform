<script lang="ts">
  import { CURRENCIES } from '@ja/money';
  import { base } from '$app/paths';
  import ExpenseDecisionEditor from './ExpenseDecisionEditor.svelte';
  import type { ExpenseDecisionFacts } from '@ja/domain';
  import { goto, invalidateAll } from '$app/navigation';
  import { portalText, type PortalLocale } from '$lib/portal-i18n';
  import { expenseCategories } from '$lib/portal/expense-categories';
  import { inputTextToMinor, minorToInputText, paymentMoney } from '$lib/portal/payment-money';
  import {
    expenseOwnerBlockText,
    expenseOwnerControlsReason,
    expenseOwnerControlsText,
    expenseOwnerFixLabel,
    type ExpenseOwnerControlsCopyKey,
  } from '$lib/portal/expense-owner-controls-copy';
  import { expenseCopy } from '$lib/portal/sections/expense-copy';
  import { backOfficeText } from '$lib/portal/back-office-copy';
  import ExternalIncomeFields from '$lib/portal/ExternalIncomeFields.svelte';
  import type { ReceiptClientCorrection } from '@ja/database';
  import ExpenseClientChargeCorrection from './ExpenseClientChargeCorrection.svelte';
  import ExternalIncomePanel from '$lib/portal/ExternalIncomePanel.svelte';
  import { externalIncomeServerText, externalIncomeText } from '$lib/portal/external-income-copy';

  /**
   * R2 (plan 06, section 3.2): the hours verbs on one expense. "Invoiced outside" and its undo
   * (Owner, Finance); for the Owner: edit (any open state), "Edit and approve" (waiting),
   * reopen as draft and delete. Each action asks for a reason; the server checks every block
   * and answers its code and one fix button. On a draft invoice the change asks first and is
   * resent with the consent. Nothing here sends an email.
   *
   * R5 back office: only the edit form (never invoiced outside, edit and approve, reopen or
   * delete). On an approved expense with the owner's switch on, saving sends a proposal.
   */
  type Block = {
    code: string;
    message: string;
    invoice: { id: string; number: string; state: string } | null;
    fix: { action: string; href: string | null } | null;
  } | null;
  type Receipt = {
    spent_on: string; category: string; vendor: string; description: string; currency: string;
    amount_minor: number; quantity?: number | null; unit_amount_minor?: number | null;
  };
  type Status = {
    financialCorrection?: boolean;
    workerEntitlement?: {currency:string;paidMinor:string;entitlementMinor:string;payableMinor:string;recoverableMinor:string} | null;
    clientChargeCorrections?: readonly ReceiptClientCorrection[];
    sourceCorrection?: {revisionCount: number; removed: boolean; original: Receipt} | null;
    decisions?: ExpenseDecisionFacts;
    version: number;
    approvalState: string;
    classificationState?: string;
    amountMinor: number;
    currency: string;
    externalInvoice: {
      reason: string;
      reference: string | null;
      markedAt: string;
      markedByName: string | null;
    } | null;
    /** Open point 26: the amount invoiced outside (income), while the mark is live. */
    externalIncome?: {
      amountMinor: string;
      currency: string;
      invoiceDate: string;
      reference: string | null;
      version: number;
      batchTotalMinor: string | null;
    } | null;
    externalIncomeAvailable?: boolean;
    canEditExternalIncome?: boolean;
    projectCurrency?: string;
    deleteVoids: boolean;
    returnableReimbursement?: { amountMinor: string; paidOn: string; currency?:string };
    blocks: Record<
      'classify' | 'mark_external' | 'revert_external' | 'delete' | 'reopen' | 'edit' | 'edit_and_approve',
      Block
    >;
    draftInvoice: { invoiceId: string; label: string; releasable: boolean } | null;
    backOffice?: boolean;
    backOfficeProposes?: boolean;
  };
  let {
    id,
    status,
    role,
    locale,
    workerName,
    record,
    startEditing = false,
    onchanged,
  }: {
    id: string;
    startEditing?: boolean;
    status: Status;
    role: string;
    locale: PortalLocale;
    workerName: string;
    record: {
      spent_on: string;
      category: string;
      vendor: string;
      description: string;
      amount_minor: number;
      currency: string;
      client_treatment: string;
      /** R1 quantity x unit (null: a plain amount). */
      quantity?: number | null;
      unit_amount_minor?: number | null;
    };
    /**
     * R2 follow-up: the panel inside the project tab's edit sheet. Called after every saved
     * change instead of leaving the page (delete); the sheet reloads the list.
     */
    onchanged?: (operation: string) => void;
  } = $props();

  const c = (key: ExpenseOwnerControlsCopyKey, params: Record<string, string | number> = {}) =>
    expenseOwnerControlsText(locale, key, params);
  const isOwner = $derived(role === 'owner_admin');
  const correctSource = $derived(isOwner && status.financialCorrection === true);
  type Form = 'outside' | 'edit' | 'manage' | 'return';
  type Operation =
    | 'mark_external'
    | 'revert_external'
    | 'edit'
    | 'edit_and_approve'
    | 'reopen'
    | 'return_reimbursement'
    | 'delete';

  let busy = $state<Operation | null>(null);
  let form = $state<Form | null>(null);
  let message = $state('');
  let failed = $state(false);
  let fix = $state<{ action: string; href: string | null } | null>(null);
  /** The change waiting for the draft-invoice consent (plan 06, 6.5). */
  let pending = $state<{
    operation: Operation;
    payload: Record<string, unknown>;
    label: string;
    invoiceId: string | null;
  } | null>(null);
  let done = $state('');
  let showFollowUp = $state(false);
  /** Plan 06 §11: the day is outside the assignment; one button resends with the extension. */
  let extend = $state<{
    personName: string;
    projectLabel: string;
    date: string;
    operation: Operation;
    payload: Record<string, unknown>;
    reason: string;
  } | null>(null);

  let outsideReason = $state('');
  let outsideReference = $state('');
  // Open point 26: optional amount invoiced outside, sent with the mark.
  let incomeAmount = $state('');
  let incomeCurrency = $state('');
  let incomeDate = $state(new Date().toISOString().slice(0, 10));
  let incomeInvalid = $state(false);
  $effect.pre(() => {
    if (!incomeCurrency) incomeCurrency = status.projectCurrency ?? status.currency;
  });
  let editDate = $state('');
  let editCategory = $state('');
  let editVendor = $state('');
  let editDescription = $state('');
  let editAmount = $state('');
  let editCurrency = $state('');
  let editUsesQuantity = $state(false);
  let editQuantity = $state('');
  let editUnit = $state('');
  let editCharge = $state('');
  let editReimburseWorker = $state<'' | 'yes' | 'no'>('');
  let chargeTouched = $state(false);
  let editReason = $state('');
  let manageReason = $state('');
  let newWorkerAmount = $state('');
  let cancelWorkerEntitlement = $state(false);
  let chargeAmounts = $state<Record<string,string>>({});
  let cancelCharges = $state<Record<string,boolean>>({});
  const changeableCharges = $derived((status.clientChargeCorrections ?? [])
    .filter(charge => !charge.pendingAdjustmentId && !charge.blocked));
  function relatedChanges(remove: boolean): Record<string,unknown> | null {
    if (!correctSource) return {};
    const changes: Array<{invoiceId:string;invoiceVersion:number;correctedChargeMinor:string}> = [];
    for (const charge of changeableCharges) {
      const value = remove ? (cancelCharges[charge.invoiceId] ? '0' : '') : chargeAmounts[charge.invoiceId]?.trim();
      if (!value) continue;
      const parsed = inputTextToMinor(value, charge.currency);
      if (parsed === null) return null;
      if (parsed.toString() !== charge.currentChargeMinor)
        changes.push({invoiceId:charge.invoiceId,invoiceVersion:charge.invoiceVersion,correctedChargeMinor:parsed.toString()});
    }
    const result: Record<string,unknown> = changes.length ? {clientChargeCorrections:changes} : {};
    const worker = status.workerEntitlement;
    const value = remove ? (cancelWorkerEntitlement ? '0' : '') : newWorkerAmount.trim();
    if (worker && value) {
      const parsed = inputTextToMinor(value, worker.currency);
      if (parsed === null) return null;
      if (parsed.toString() !== worker.entitlementMinor) result.correctedReimbursementMinor = parsed.toString();
    }
    return result;
  }
  let returnReason = $state('');
  let returnReference = $state('');
  let returnedOn = $state('');

  $effect.pre(() => {
    void status.version;
    chargeAmounts = {};
    cancelCharges = {};
    newWorkerAmount = '';
    cancelWorkerEntitlement = false;
    editDate = record.spent_on;
    editCategory = record.category;
    editVendor = record.vendor;
    editDescription = record.description;
    editCurrency = record.currency;
    const savedAmount = minorToInputText(record.amount_minor, record.currency);
    editAmount = savedAmount;
    editUsesQuantity = record.quantity != null && record.unit_amount_minor != null;
    editQuantity = record.quantity != null ? String(record.quantity) : '1';
    editUnit =
      record.unit_amount_minor != null
        ? minorToInputText(record.unit_amount_minor, record.currency)
        : savedAmount;
    chargeTouched = false;
    editReimburseWorker = status.decisions?.reimburseWorker == null ? '' : status.decisions.reimburseWorker ? 'yes' : 'no';
    editCharge = status.approvalState === 'approved' && status.classificationState === 'unclassified' ? '' : record.client_treatment === 'non_billable' ? 'non_billable' : 'reimbursable';
  });

  const blockText = (block: NonNullable<Block>) =>
    expenseOwnerBlockText(locale, block.code, { number: block.invoice?.number ?? '' });
  const formOf = (operation: Operation): Form =>
    operation === 'mark_external' || operation === 'revert_external'
      ? 'outside'
      : operation === 'edit' || operation === 'edit_and_approve'
        ? 'edit'
        : operation === 'return_reimbursement'
          ? 'return'
          : 'manage';

  async function send(operation: Operation, payload: Record<string, unknown>, reason: string) {
    if (busy) return;
    form = formOf(operation);
    done = '';
    fix = null;
    pending = null;
    extend = null;
    busy = operation;
    failed = false;
    message = c('saving');
    try {
      const response = await fetch(
        `${base}/app/api/expenses/${encodeURIComponent(id)}/owner-controls`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            operation,
            version: status.version,
            reason: reason.trim(),
            ...payload,
          }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        code?: string;
        invoice?: { id: string; number: string; state: string } | null;
        fix?: { action: string; href: string | null } | null;
        result?: {
          releasedDrafts?: Array<{ label: string; emptied: boolean }>;
          outcome?: string;
          voided?: boolean;
        };
        assignment?: { personName: string; projectLabel: string; date: string } | null;
      };
      if (
        response.status === 409 &&
        body.code === 'no_assignment' &&
        body.assignment &&
        isOwner &&
        payload.ensureAssignment !== true
      ) {
        message = '';
        failed = false;
        extend = { ...body.assignment, operation, payload, reason };
        return;
      }
      if (!response.ok || !body.success) {
        failed = true;
        if (
          response.status === 409 &&
          body.code === 'on_draft_invoice' &&
          body.fix?.action === 'release_draft'
        ) {
          message = '';
          pending = {
            operation,
            payload: { ...payload, releaseDraft: true, draftInvoiceId: body.invoice?.id, reasonText: reason },
            label: body.invoice?.number || status.draftInvoice?.label || '',
            invoiceId: body.invoice?.id ?? status.draftInvoice?.invoiceId ?? null,
          };
          return;
        }
        const reasonText =
          response.status === 409 && body.code
            ? expenseOwnerBlockText(locale, body.code, { number: body.invoice?.number ?? '' })
            : body.message
              ? (externalIncomeServerText(locale, body.message) ??
                expenseOwnerControlsReason(locale, body.message))
              : c('failedUnknown');
        message = c('failed', { reason: reasonText });
        fix = body.fix ?? null;
        return;
      }
      outsideReason = '';
      outsideReference = '';
      incomeAmount = '';
      editReason = '';
      manageReason = '';
      message = '';
      if (correctSource && (operation === 'edit' || operation === 'delete')) {
        if (onchanged) onchanged('receipt_correction');
        else await invalidateAll();
        return;
      }
      if (onchanged) {
        onchanged(operation === 'delete' && body.result?.voided ? 'voided' : operation);
        return;
      }
      if (operation === 'delete') {
        await goto(`${base}/app/expenses?lang=${encodeURIComponent(locale)}&deleted=1`);
        return;
      }
      const released = body.result?.releasedDrafts ?? [];
      showFollowUp = body.result?.outcome === 'proposed' || released.length > 0;
      done =
        body.result?.outcome === 'proposed'
          ? backOfficeText(locale, 'proposed')
          : released.some((draft) => draft.emptied)
            ? c('draftEmptied')
            : released.length
              ? c('draftDone', { label: released.map((draft) => draft.label).join(', ') })
              : operation === 'edit_and_approve'
                ? c('approvedDone')
                : operation === 'reopen'
                  ? c('reopenedDone')
                  : c('saved');
      await invalidateAll();
    } catch {
      failed = true;
      message = c('failed', { reason: c('failedUnknown') });
    } finally {
      busy = null;
    }
  }

  function extendAndSave() {
    const current = extend;
    if (!current) return;
    void send(current.operation, { ...current.payload, ensureAssignment: true }, current.reason);
  }

  function confirmDraft() {
    if (!pending) return;
    const { operation, payload } = pending;
    const { reasonText, ...rest } = payload as Record<string, unknown> & { reasonText: string };
    void send(operation, rest, reasonText);
  }

  function submitOutside(event: SubmitEvent) {
    event.preventDefault();
    if (status.externalInvoice) {
      void send('revert_external', {}, outsideReason);
      return;
    }
    incomeInvalid = false;
    const typed = incomeAmount.trim();
    if (typed && (!/^\d{1,12}(?:[.,]\d{1,2})?$/u.test(typed) || !incomeDate)) {
      incomeInvalid = true;
      form = 'outside';
      failed = true;
      message = externalIncomeText(locale, 'invalid');
      return;
    }
    void send(
      'mark_external',
      {
        ...(outsideReference.trim() ? { reference: outsideReference.trim() } : {}),
        ...(typed
          ? {
              income: {
                amount: typed,
                currency: incomeCurrency || status.projectCurrency || status.currency,
                invoiceDate: incomeDate,
              },
            }
          : {}),
      },
      outsideReason,
    );
  }

  /** Quantity and unit of the form, or null when either is not valid. */
  function quantityValues(): { quantity: number; unitAmountMinor: number } | null {
    const quantity = Number(editQuantity.trim());
    const unit = inputTextToMinor(editUnit, editCurrency);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return null;
    if (unit === null || unit <= 0n) return null;
    return { quantity, unitAmountMinor: Number(unit) };
  }
  const quantityTotal = $derived.by(() => {
    if (!editUsesQuantity) return null;
    void editQuantity;
    void editUnit;
    const values = quantityValues();
    return values ? values.quantity * values.unitAmountMinor : null;
  });

  function saveEdit(operation: 'edit' | 'edit_and_approve') {
    // R1 rule (amount = quantity x unit): a quantity expense sends its quantity and unit and
    // the total is computed; a plain amount clears both.
    let amounts: Record<string, number | null>;
    if (editUsesQuantity) {
      const values = quantityValues();
      if (!values) {
        form = 'edit';
        failed = true;
        message = c('quantityInvalid');
        return;
      }
      amounts = values;
    } else {
      const minor = inputTextToMinor(editAmount, editCurrency);
      if (minor === null || minor <= 0n) {
        form = 'edit';
        failed = true;
        message = c('amountInvalid');
        return;
      }
      amounts = {
        amountMinor: Number(minor),
        ...(record.quantity != null ? { quantity: null, unitAmountMinor: null } : {}),
      };
    }
    const related = relatedChanges(false);
    if (!related) {
      form = 'edit'; failed = true; message = c('amountInvalid'); return;
    }
    void send(
      operation,
      {
        ...related,
        spentOn: editDate,
        category: editCategory.trim(),
        vendor: editVendor.trim(),
        description: editDescription.trim(),
        ...amounts,
        currency: editCurrency,
        ...(!correctSource && editReimburseWorker && (editReimburseWorker==='yes') !== status.decisions?.reimburseWorker ? {reimburseWorker:editReimburseWorker==='yes'} : {}),
        ...(!correctSource && editCharge && (chargeTouched || editCharge !==
        (record.client_treatment === 'non_billable' ? 'non_billable' : 'reimbursable'))
          ? { clientTreatment: editCharge }
          : {}),
      },
      editReason,
    );
  }

  function manage(operation: 'reopen' | 'delete') {
    if (
      operation === 'delete' &&
      !confirm(
        c(correctSource ? 'removeSourceConfirm' : 'deleteConfirmExpense', {
          amount: paymentMoney(
            record.amount_minor,
            record.currency,
            locale === 'pt' ? 'pt-BR' : locale,
          ),
          name: workerName,
        }),
      )
    )
      return;
    void send(operation, operation === 'delete' ? relatedChanges(true) ?? {} : {}, manageReason);
  }

  async function useFix() {
    const current = fix;
    fix = null;
    failed = false;
    message = '';
    if (current?.action === 'edit_instead') form = 'edit';
    else await invalidateAll();
  }

  const outsideBlock = $derived(
    status.externalInvoice ? status.blocks.revert_external : afterDraftConsent(status.blocks.mark_external),
  );
  const showOutside = $derived(
    !status.backOffice &&
      status.approvalState === 'approved' &&
      (status.externalInvoice !== null ||
        !outsideBlock ||
        !['not_classified', 'already_non_billable'].includes(outsideBlock.code)),
  );
  const waiting = $derived(!status.backOffice && status.approvalState === 'submitted');
  const proposes = $derived(
    Boolean(status.backOffice && status.backOfficeProposes && status.approvalState === 'approved'),
  );
  function afterDraftConsent(block: Block): Block {
    return isOwner && block?.fix?.action === 'release_draft' ? null : block;
  }
  const editOnlyBlock = $derived(afterDraftConsent(status.blocks.edit));
  const editBlock = $derived(waiting && !status.blocks.edit_and_approve ? null : editOnlyBlock);
  const deleteBlock = $derived(afterDraftConsent(status.blocks.delete));
  const reopenBlock = $derived(afterDraftConsent(status.blocks.reopen));
  const manageBlock = $derived(deleteBlock && reopenBlock ? deleteBlock : null);
</script>

{#snippet financialChanges(remove: boolean)}
  {#if correctSource && (changeableCharges.length || status.workerEntitlement)}
    <fieldset class="eoc-related">
      <legend>{c('relatedChanges')}</legend>
      {#if !remove}<p>{c('changeOnlyExplicit')}</p>{/if}
      {#each changeableCharges as charge (charge.invoiceId)}
        {@const number = charge.invoiceNumber || charge.invoiceId}
        {#if remove}
          <label class="eoc-check"><input type="checkbox" bind:checked={cancelCharges[charge.invoiceId]} data-remove-related-charge={charge.invoiceId} />
            {c('alsoCredit',{number,amount:paymentMoney(charge.currentChargeMinor,charge.currency,locale)})}</label>
        {:else}
          <label>{number} · {c('newClientCharge',{currency:charge.currency})}
            <input inputmode="decimal" placeholder={minorToInputText(charge.currentChargeMinor,charge.currency)}
              bind:value={chargeAmounts[charge.invoiceId]} data-source-related-charge={charge.invoiceId} />
          </label>
        {/if}
      {/each}
      {#if changeableCharges.length}<p>{c('adjustmentHelp')}</p>{/if}
      {#if status.workerEntitlement}
        {@const w = status.workerEntitlement}
        <p>{c('workerPaid')} · {paymentMoney(w.paidMinor,w.currency,locale)}</p>
        <p>{c('currentWorker')} · {paymentMoney(w.entitlementMinor,w.currency,locale)}</p>
        {#if remove}
          <label class="eoc-check"><input type="checkbox" bind:checked={cancelWorkerEntitlement} data-remove-worker-entitlement />{c('alsoZeroWorker')}</label>
        {:else}
          <label>{c('correctedWorker',{currency:w.currency})}<input inputmode="decimal" bind:value={newWorkerAmount}
            placeholder={minorToInputText(w.entitlementMinor,w.currency)} data-correct-worker-entitlement /></label>
        {/if}
        {@const target = remove ? (cancelWorkerEntitlement ? 0n : BigInt(w.entitlementMinor)) : newWorkerAmount.trim() ? inputTextToMinor(newWorkerAmount,w.currency) : BigInt(w.entitlementMinor)}
        {#if target !== null}
          {@const balance = target-BigInt(w.paidMinor)}
          <output>{balance<0n ? c('workerRecover') : c('workerDue')} · {paymentMoney(balance<0n ? -balance : balance,w.currency,locale)}</output>
        {/if}
        <p>{c('cashHelp')}</p>
      {/if}
    </fieldset>
  {/if}
{/snippet}
{#snippet receiptHistory(receipt: Receipt)}
  <p>{receipt.spent_on} · {receipt.category}{#if receipt.vendor}{' · '}{receipt.vendor}{/if}</p>
  {#if receipt.description}<p>{receipt.description}</p>{/if}
  <p>
    {#if receipt.quantity != null && receipt.unit_amount_minor != null}
      {receipt.quantity} × {paymentMoney(receipt.unit_amount_minor, receipt.currency, locale)} =
    {/if}
    <strong>{paymentMoney(receipt.amount_minor, receipt.currency, locale)}</strong> {receipt.currency}
  </p>
{/snippet}
{#snippet blockedAction(block: NonNullable<Block>)}
  <p class="eoc-help">{c('unavailable', { reason: blockText(block) })}</p>
  {#if block.fix?.href && block.fix.action !== 'edit_instead'}
    <a class="secondary-button eoc-fix" href={`${base}${block.fix.href}`} data-owner-expense-fix
      >{expenseOwnerFixLabel(locale, block.fix.action)}</a
    >
  {/if}
{/snippet}

{#snippet feedback(current: Form)}
  {#if form === current && message}
    <p class="eoc-message" class:is-danger={failed} role={failed ? 'alert' : 'status'}>{message}</p>
  {/if}
  {#if form === current && fix}
    {#if fix.href && fix.action !== 'edit_instead'}
      <a class="secondary-button eoc-fix" href={`${base}${fix.href}`} data-owner-expense-fix
        >{expenseOwnerFixLabel(locale, fix.action)}</a
      >
    {:else}
      <button type="button" class="secondary-button eoc-fix" onclick={useFix} data-owner-expense-fix
        >{expenseOwnerFixLabel(locale, fix.action)}</button
      >
    {/if}
  {/if}
  {#if form === current && extend}
    <div class="eoc-ask" role="alert" data-owner-expense-extend>
      <p>
        <strong
          >{expenseCopy(locale, 'ownerExtendTitle', {
            name: extend.personName,
            project: extend.projectLabel,
            day: extend.date,
          })}</strong
        >
      </p>
      <p>{expenseCopy(locale, 'ownerExtendHelp')}</p>
      <div class="eoc-actions">
        <button
          type="button"
          class="primary-button"
          onclick={extendAndSave}
          disabled={busy !== null}
          data-owner-expense-extend-save>{expenseCopy(locale, 'ownerExtendSave')}</button
        >
      </div>
    </div>
  {/if}
  {#if form === current && pending}
    <div class="eoc-ask" role="alertdialog" aria-live="assertive" data-owner-expense-draft-ask>
      <p>{c('draftAskExpense', { label: pending.label })}</p>
      <div class="eoc-actions">
        <button type="button" class="primary-button" onclick={confirmDraft} disabled={busy !== null}
          >{c('draftYes')}</button
        >
        {#if pending.invoiceId}
          <a
            class="secondary-button eoc-fix"
            href={`${base}/app/billing/invoices/${encodeURIComponent(pending.invoiceId)}`}
            >{expenseOwnerFixLabel(locale, 'release_draft')}</a
          >
        {/if}
      </div>
    </div>
  {/if}
{/snippet}

<section
  class="detail-panel owner-expense-controls"
  data-owner-expense-controls
  aria-labelledby="owner-expense-controls-title"
>
  <h2 id="owner-expense-controls-title">{isOwner ? c('titleOwner') : c('titleFinance')}</h2>
  {#if isOwner && status.sourceCorrection}
    <details class="eoc-block" open={status.sourceCorrection.removed} data-expense-source-history>
      <summary>{c('originalReceipt')}</summary>
      {@render receiptHistory(status.sourceCorrection.original)}
      <h4>{c('currentReceipt')}</h4>
      {#if status.sourceCorrection.removed}<p>{c('removedReceipt')}</p>{:else}{@render receiptHistory(record)}{/if}
    </details>
  {/if}
  {#if isOwner && status.clientChargeCorrections?.length}
    <details class="eoc-block" open={startEditing} id="expense-client-adjustments" data-expense-adjustments>
      <summary>{c('chargeCorrections')}</summary>
      {#each status.clientChargeCorrections as charge (charge.invoiceId)}
        <ExpenseClientChargeCorrection {id} version={status.version} {charge} {locale} />
      {/each}
    </details>
  {/if}
  {#if status.decisions && (isOwner || role === 'finance_admin') && form !== 'edit' && ['approved','locked'].includes(status.approvalState)}
    <ExpenseDecisionEditor {id} version={status.version} {workerName} facts={status.decisions} {locale}
      locked={Boolean(status.blocks.classify || status.draftInvoice)} onSaved={async () => {
        if (onchanged) onchanged('classify'); else await invalidateAll();
      }} />
    {#if isOwner && status.clientChargeCorrections?.length}
      <a href="#expense-client-adjustments" onclick={() => {
        const panel = document.getElementById('expense-client-adjustments');
        if (panel instanceof HTMLDetailsElement) { panel.open = true; panel.querySelector('summary')?.focus(); }
      }}>{c('chargeCorrections')}</a>
    {:else if status.blocks.classify}
      {@render blockedAction(status.blocks.classify)}
    {/if}
  {/if}
  {#if done}<p class={showFollowUp ? 'eoc-done' : 'visually-hidden'} role="status" data-owner-expense-status>{done}</p>{/if}

  {#if isOwner && status.returnableReimbursement}
    <details class="eoc-block" id="expense-reimbursement-return" open>
      <summary>{c('returnTitle')}</summary>
      <div class="eoc-body">
        <p>
          {c('returnHelp', {
            amount: paymentMoney(
              status.returnableReimbursement.amountMinor,
              status.returnableReimbursement.currency ?? status.currency,
              locale,
            ),
          })}
        </p>
        <form
          class="eoc-form"
          onsubmit={(e) => {
            e.preventDefault();
            void send(
              'return_reimbursement',
              { reference: returnReference, returnedOn },
              returnReason,
            );
          }}
        >
          <label
            >{c('returnReference')}<input
              bind:value={returnReference}
              required
              maxlength="200"
            /></label
          >
          <label
            >{c('returnDate')}<input
              type="date"
              bind:value={returnedOn}
              required
              min={status.returnableReimbursement.paidOn}
              max={new Date().toISOString().slice(0, 10)}
            /></label
          >
          <label
            >{c('reason')}<input
              bind:value={returnReason}
              
              maxlength="2000"
            /></label
          >
          {@render feedback('return')}
          <button type="submit" class="secondary-button" disabled={busy !== null}
            >{c('returnTitle')}</button
          >
        </form>
      </div>
    </details>
  {/if}

  {#if showOutside}
    <details class="eoc-block" open={form === 'outside'}>
      <summary>{status.externalInvoice ? c('actOutsideUndo') : c('actOutside')}</summary>
      <div class="eoc-body">
        {#if status.externalInvoice}
          <p class="eoc-notice" data-owner-expense-outside-active>
            {c('outsideActive', {
              date: status.externalInvoice.markedAt.slice(0, 10),
              by: status.externalInvoice.markedByName
                ? c('by', { name: status.externalInvoice.markedByName })
                : '',
            })}
            {#if status.externalInvoice.reference}· {status.externalInvoice.reference}{/if}
          </p>
          {#if status.externalIncomeAvailable}
            <ExternalIncomePanel
              {locale}
              kind="expense"
              {id}
              income={status.externalIncome ?? null}
              canEdit={status.canEditExternalIncome === true}
              projectCurrency={status.projectCurrency ?? status.currency}
              onchanged={onchanged ? () => onchanged('external_income') : undefined}
            />
          {/if}
        {:else}
          <p class="eoc-help">{c('helpOutside')}</p>
        {/if}
        {#if outsideBlock}
          {@render blockedAction(outsideBlock)}
        {:else}
          <form class="eoc-form" novalidate onsubmit={submitOutside}>
            {#if !status.externalInvoice}
              <label
                ><span>{c('reference')}</span><input
                  maxlength="200"
                  autocomplete="off"
                  bind:value={outsideReference}
                /></label
              >
              {#if status.externalIncomeAvailable}
                <ExternalIncomeFields
                  {locale}
                  bind:amount={incomeAmount}
                  bind:currency={incomeCurrency}
                  bind:date={incomeDate}
                  help="helpExpense"
                  invalid={incomeInvalid}
                  idPrefix="eoc-income"
                />
              {/if}
            {/if}
            <label
              ><span>{c('reason')}</span><input
                maxlength="2000"
                autocomplete="off"
                
                placeholder={c('reasonPlaceholder')}
                bind:value={outsideReason}
              /></label
            >
            {@render feedback('outside')}
            <div class="eoc-actions">
              <button
                type="submit"
                class="primary-button"
                disabled={busy !== null}
                data-owner-expense-outside
                >{status.externalInvoice ? c('actOutsideUndo') : c('actOutside')}</button
              >
            </div>
          </form>
        {/if}
      </div>
    </details>
  {/if}

  {#if (isOwner || status.backOffice) && !status.sourceCorrection?.removed}
    <details id="owner-expense-edit" class="eoc-block" open={startEditing || waiting || form === 'edit'}>
      <summary>{waiting ? c('actEditApprove') : c('actEdit')}</summary>
      <div class="eoc-body">
        <p class="eoc-help" data-back-office-proposes={proposes ? '' : undefined}>
          {waiting
            ? c('helpEditApprove')
            : proposes
              ? backOfficeText(locale, 'expenseProposalHelp')
              : correctSource ? c('sourceEffect') : c('helpEdit')}
        </p>
        {#if editBlock}
          {@render blockedAction(editBlock)}
        {:else}
          <form
            class="eoc-form"
            novalidate
            onsubmit={(event) => {
              event.preventDefault();
              saveEdit('edit');
            }}
            data-owner-expense-edit
          >
            <div class="eoc-grid">
              <label
                ><span>{c('date')}</span><input type="date" required bind:value={editDate} /></label
              >
              <label>
                <span>{c('receiptCurrency')}</span>
                <select bind:value={editCurrency} data-owner-expense-currency>
                  {#each CURRENCIES as currency}<option value={currency}>{currency}</option>{/each}
                </select>
              </label>
              {#if editUsesQuantity}
                <label
                  ><span
                    >{c(
                      editCategory.trim() === 'hotel' || editCategory.trim() === 'accommodation'
                        ? 'nights'
                        : 'quantity',
                    )}</span
                  ><input
                    inputmode="numeric"
                    autocomplete="off"
                    required
                    data-owner-expense-quantity
                    bind:value={editQuantity}
                  /></label
                >
                <label
                  ><span>{c('unitAmount', { currency: editCurrency })}</span><input
                    inputmode="decimal"
                    autocomplete="off"
                    required
                    data-owner-expense-unit
                    bind:value={editUnit}
                  /></label
                >
              {:else}
                <label
                  ><span>{c('amount', { currency: editCurrency })}</span><input
                    inputmode="decimal"
                    autocomplete="off"
                    required
                    data-owner-expense-amount
                    bind:value={editAmount}
                  /></label
                >
              {/if}
              <label
                ><span>{c('category')}</span><input
                  maxlength="80"
                  required data-owner-expense-category
                  list={`expense-categories-${id}`}
                  bind:value={editCategory}
                /><datalist id={`expense-categories-${id}`}>
                  {#each expenseCategories as [value, label] (value)}
                    <option {value}>{portalText(locale, label)}</option>
                  {/each}
                </datalist></label
              >
              <label
                ><span>{c('vendor')}</span><input maxlength="200" data-owner-expense-vendor bind:value={editVendor} /></label
              >
            </div>
            <label class="eoc-check"
              ><input
                type="checkbox"
                data-owner-expense-use-quantity
                bind:checked={editUsesQuantity}
              /><span>{c('useQuantity')}</span></label
            >
            {#if editUsesQuantity && quantityTotal !== null}
              <p class="eoc-help" data-owner-expense-quantity-total>
                {c('quantityTotal', {
                  amount: paymentMoney(
                    quantityTotal,
                    editCurrency,
                    locale === 'pt' ? 'pt-BR' : locale,
                  ),
                })}
              </p>
            {/if}
            <label
              ><span>{c('description')}</span><textarea
                rows="2"
                maxlength="5000" data-owner-expense-description
                bind:value={editDescription}
              ></textarea></label
            >
            {#if !correctSource && record.client_treatment !== 'all_in' && !proposes}
              <label
                ><span>{c('chargeCustomer')}</span><select bind:value={editCharge} onchange={() => (chargeTouched = true)}>
                  {#if status.classificationState === 'unclassified'}<option value="">{c('keepDecision')}</option>{/if}
                  <option value="reimbursable">{c('chargeYes')}</option>
                  <option value="non_billable">{c('chargeNo')}</option>
                </select></label
              >
            {/if}
            {#if !correctSource && isOwner && status.decisions && ['draft','submitted','needs_changes','approved'].includes(status.approvalState) && !proposes}
              <label><span>{workerName ? c('namedRefund',{name:workerName}) : c('refundWorker')}</span><select data-owner-worker-decision bind:value={editReimburseWorker} disabled={status.decisions.payer!=='worker' || status.decisions.settled}>
                <option value="">{c('keepDecision')}</option>
                <option value="yes">{c('decisionYes')}</option><option value="no">{c('decisionNo')}</option>
              </select></label>
            {/if}
            {@render financialChanges(false)}
            <label
              ><span>{c('reason')}</span><input
                maxlength="2000"
                autocomplete="off"
                
                placeholder={c('reasonPlaceholder')}
                bind:value={editReason}
              /></label
            >
            {@render feedback('edit')}
            <div class="eoc-actions">
              {#if waiting && !status.blocks.edit_and_approve}
                <button
                  type="button"
                  class="primary-button"
                  disabled={busy !== null}
                  onclick={() => saveEdit('edit_and_approve')}
                  data-owner-expense-edit-approve>{c('saveApprove')}</button
                >
              {/if}
              {#if !editOnlyBlock}
                <button
                  type="submit"
                  class={waiting ? 'secondary-button' : 'primary-button'}
                  disabled={busy !== null}
                  data-owner-expense-edit-submit>{c(correctSource ? 'correctSource' : 'save')}</button
                >
              {/if}
            </div>
          </form>
        {/if}
      </div>
    </details>
  {/if}
  {#if isOwner && !status.sourceCorrection?.removed}
    <details id="owner-expense-manage" data-record-management class="eoc-block" open={startEditing || form === 'manage'}>
      <summary>{c(correctSource ? 'removeSource' : 'manageTitle')}</summary>
      <div class="eoc-body">
        <p class="eoc-help">{correctSource ? c('removeSourceHelp') : c('helpReopen') + ' ' + c('helpDelete')}</p>
        {#if manageBlock}
          {@render blockedAction(manageBlock)}
        {:else}
          <div class="eoc-form">
            {@render financialChanges(true)}
            <label
              ><span>{c('reason')}</span><input
                maxlength="2000"
                autocomplete="off"
                
                placeholder={c('reasonPlaceholder')}
                bind:value={manageReason}
              /></label
            >
            {@render feedback('manage')}
            <div class="eoc-actions">
              {#if !reopenBlock}
                <button
                  type="button"
                  class="secondary-button"
                  disabled={busy !== null}
                  onclick={() => manage('reopen')}
                  data-owner-expense-reopen>{c('actReopen')}</button
                >
              {/if}
              {#if !deleteBlock}
                <button
                  type="button"
                  class="secondary-button eoc-danger"
                  disabled={busy !== null}
                  onclick={() => manage('delete')}
                  data-owner-expense-delete>{c(correctSource ? 'removeSource' : 'actDelete')}</button
                >
              {/if}
            </div>
          </div>
        {/if}
      </div>
    </details>
  {/if}
</section>

<style>
  .owner-expense-controls {
    display: grid;
    gap: 0.75rem;
  }
  .eoc-block {
    border: 1px solid var(--line, #d8dde3);
    border-radius: 0.5rem;
    padding: 0.5rem 0.75rem;
  }
  .eoc-block summary {
    cursor: pointer;
    font-weight: 600;
    min-height: 44px;
    display: flex;
    align-items: center;
  }
  .eoc-body,
  .eoc-form {
    display: grid;
    gap: 0.6rem;
  }
  .eoc-form label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .eoc-form input,
  .eoc-form select,
  .eoc-form textarea {
    min-height: 44px;
    width: 100%;
    box-sizing: border-box;
  }
  .eoc-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: 0.6rem;
  }
  .eoc-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .eoc-actions :global(button),
  .eoc-fix {
    min-height: 44px;
  }
  .eoc-check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
  }
  .eoc-help {
    margin: 0;
    color: var(--muted, #5b6573);
  }
  .eoc-message.is-danger,
  .eoc-danger {
    color: var(--danger, #b42318);
  }
  .eoc-done,
  .eoc-notice,
  .eoc-ask {
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    background: var(--surface-muted, #f3f5f7);
  }
  .eoc-ask {
    display: grid;
    gap: 0.5rem;
  }
</style>
