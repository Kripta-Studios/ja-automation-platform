<script lang="ts">
  import MetricExplanation from '$lib/portal/ui/MetricExplanation.svelte';
  import { expenseExplanation } from '$lib/portal/expense-explanations';
  /**
   * R2 (plan 06 sections 5.5 and 8): one change for the ticked expenses of a project tab.
   * Invoiced outside and its undo (Owner, Finance), reopen, delete and "change category or
   * charge" (Owner). All or nothing on the server: a refused batch keeps the panel open, lists
   * the blocked rows grouped by reason with their fix button, and "Untick these" removes them
   * while the reason stays typed. Rows on draft invoices are asked about first. No email.
   */
  import { tick } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { paymentMoney } from '$lib/portal/payment-money';
  import type { ExpenseBulkOp as Op, ExpenseSelectable } from '../expense-overview-types';
  import {
    expenseOwnerBlockText,
    expenseOwnerControlsReason,
    expenseOwnerControlsText,
    expenseOwnerFixLabel,
    type ExpenseOwnerControlsCopyKey,
  } from '$lib/portal/expense-owner-controls-copy';

  type Blocked = {
    id: string;
    code: string;
    message: string;
    invoice: { id: string; number: string; state: string } | null;
    fix: { action: string; href: string | null } | null;
    spentOn: string | null;
    workerName: string | null;
    amountMinor: number | null;
    currency: string | null;
  };

  let {
    locale,
    selected,
    canOwner,
    onremove,
    onclear,
  }: {
    locale: PortalLocale;
    selected: ExpenseSelectable[];
    canOwner: boolean;
    onremove: (ids: string[]) => void;
    onclear: () => void;
  } = $props();

  const c = (key: ExpenseOwnerControlsCopyKey, params: Record<string, string | number> = {}) =>
    expenseOwnerControlsText(locale, key, params);
  const money = (minor: number, currency: string) =>
    paymentMoney(minor, currency, locale === 'pt' ? 'pt-BR' : locale);
  const totals = $derived.by(() => {
    const sums: Record<string, number> = {};
    for (const item of selected)
      sums[item.currency] = (sums[item.currency] ?? 0) + item.amountMinor;
    return Object.entries(sums)
      .map(([currency, minor]) => money(minor, currency))
      .join(' + ');
  });
  const labels: Record<Op, ExpenseOwnerControlsCopyKey> = {
    classify: 'classifySelected',
    mark_external: 'actOutside',
    revert_external: 'actOutsideUndo',
    reopen: 'actReopen',
    delete: 'actDelete',
    edit: 'bulkEdit',
  };
  const ops = $derived(
    (['classify', 'mark_external', 'revert_external', 'edit', 'reopen', 'delete'] as Op[]).filter(
      (op) =>
        (canOwner || op === 'classify' || op === 'mark_external' || op === 'revert_external') &&
        selected.some((item) => item.ops.includes(op)),
    ),
  );
  const eligible = (operation: Op) => selected.filter(item => item.ops.includes(operation));
  const canCount = (operation: Op) => eligible(operation).length;
  const exclusions = $derived.by(() => {
    if (!op) return [];
    const messages = new SvelteSet<string>();
    for (const item of selected) {
      const code = item.restrictions?.[op];
      if (code) messages.add(expenseOwnerBlockText(locale, code, { number: item.invoice?.number ?? '' }));
    }
    return [...messages];
  });

  const formId = $props.id();
  const commonWorkerName = $derived.by(() => {
    const first = selected[0];
    return first?.workerId && selected.every(item => item.workerId === first.workerId) ? first.workerName : '';
  });
  const chargeId = `${formId}-charge`;
  const refundId = `${formId}-refund`;
  let op = $state<Op | null>(null);
  let reason = $state('');
  let reference = $state('');
  let changeKind = $state<'category' | 'clientTreatment'>('category');
  let category = $state('');
  let chargeClient = $state<'' | 'yes' | 'no'>('');
  let reimburseWorker = $state<'' | 'yes' | 'no'>('');
  let charge = $state<'reimbursable' | 'non_billable'>('reimbursable');
  let saving = $state(false);
  let failure = $state('');
  let fillMissingRefundOnly = $state(false);
  let conversionNeeded = $state(false);
  let done = $state('');
  let canUndo = $state(false);
  let blocked = $state<Blocked[] | null>(null);
  let blockedTotal = $state(0);
  let confirmedHolders = $state<Record<string, string>>({});
  let drafts = $state<Array<{ id: string; label: string }> | null>(null);
  let applyButton = $state<HTMLButtonElement | null>(null);

  const groups = $derived.by(() => {
    const out: Array<{ key: string; first: Blocked; rows: Blocked[] }> = [];
    for (const item of blocked ?? []) {
      const key = item.invoice ? `${item.code}:${item.invoice.id}` : item.code;
      const group = out.find((candidate) => candidate.key === key);
      if (group) group.rows.push(item);
      else out.push({ key, first: item, rows: [item] });
    }
    return out;
  });

  function choose(next: Op) {
    op = next;
    fillMissingRefundOnly = false;
    chargeClient = '';
    reimburseWorker = '';
    failure = '';
    conversionNeeded = false;
    blocked = null;
    drafts = null;
    done = '';
  }

  async function apply(releaseDraft = false) {
    if (!op || saving || (op === 'classify' && !chargeClient && !reimburseWorker)) return;
    failure = '';
    conversionNeeded = false;
    const targets = eligible(op);
    if (!targets.length) return;
    if (targets.length > (op === 'mark_external' || op === 'revert_external' ? 200 : 50)) {
      failure = c('bulkSizeLimit', { count: op === 'mark_external' || op === 'revert_external' ? 200 : 50 });
      return;
    }
    const change =
      op === 'edit'
        ? changeKind === 'category'
          ? { category: category.trim() }
          : { clientTreatment: charge }
        : undefined;
    if (op === 'edit' && changeKind === 'category' && !category.trim()) {
      failure = c('unavailable', { reason: expenseOwnerBlockText(locale, 'invalid_edit') });
      return;
    }
    saving = true;
    try {
      const response = await fetch(`${base}/app/api/expenses/owner-controls/batch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          operation: op,
          reason: reason.trim(),
          ...(op === 'mark_external' && reference.trim() ? { reference: reference.trim() } : {}),
          ...(change ? { change } : {}),
          ...(op === 'classify' && fillMissingRefundOnly ? { fillMissingRefundOnly: true } : {}),
          ...(op === 'classify' ? { classification: {
            ...(chargeClient ? { chargeClient: chargeClient === 'yes' } : {}),
            ...(reimburseWorker ? { reimburseWorker: reimburseWorker === 'yes' } : {}),
          } } : {}),
          ...(releaseDraft ? { releaseDraft: true } : {}),
          items: targets.map((item) => ({
            id: item.id, version: item.version,
            ...(releaseDraft ? { draftInvoiceId: confirmedHolders[item.id] ?? null } : {}),
          })),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        code?: string;
        message?: string;
        count?: number;
        skipped?: number;
        applied?: Array<{version:number|null}>;
        blocked?: Blocked[];
        drafts?: Array<{ id: string; label: string }>;
      };
      if (response.ok && body.success) {
        canUndo = op === 'delete' && Boolean(body.applied?.some(row => row.version !== null));
        done = body.skipped ? c('skipped', { changed: body.count ?? 0, skipped: body.skipped }) : c('bulkDone', { count: body.count ?? targets.length });
        op = null;
        reason = '';
        reference = '';
        blocked = null;
        drafts = null;
        onremove(targets.map(item => item.id));
        await invalidateAll();
        return;
      }
      if (body.code === 'BATCH_BLOCKED' && body.blocked) {
        const onlyDrafts = body.blocked.every(
          (item) => item.code === 'on_draft_invoice' && item.fix?.action === 'release_draft',
        );
        if (onlyDrafts && !releaseDraft && body.drafts?.length) {
          confirmedHolders = Object.fromEntries(body.blocked.flatMap(row => row.invoice ? [[row.id, row.invoice.id]] : []));
          drafts = body.drafts;
          blocked = null;
          return;
        }
        drafts = null;
        blocked = body.blocked;
        blockedTotal = targets.length;
        return;
      }
      if (body.message === 'Choose whether to reimburse the worker for this expense') {
        if (op === 'edit' && changeKind === 'clientTreatment') {
          op = 'classify';
          chargeClient = charge === 'reimbursable' ? 'yes' : 'no';
        }
        fillMissingRefundOnly = true;
        failure = c('chooseRefund');
        return;
      }
      conversionNeeded = /currency conversion/i.test(body.message ?? '');
      failure = c('failed', {
        reason: body.message
          ? expenseOwnerControlsReason(locale, body.message)
          : c('failedUnknown'),
      });
    } catch {
      failure = c('failed', { reason: c('failedUnknown') });
    } finally {
      saving = false;
    }
  }

  async function untick() {
    onremove((blocked ?? []).map((item) => item.id));
    blocked = null;
    await tick();
    applyButton?.focus();
  }
</script>

{#if done}
  <p class:ebb-done={canUndo} class:sr-only={!canUndo} role="status" data-expense-bulk-done><span class="sr-only">{done}</span>
    {#if canUndo}<a href={`${base}/app/expenses?view=overview#expense-undo-list`}>{c('undoDelete')}</a>{/if}
  </p>
{/if}
{#if selected.length}
  <section class="ebb" aria-label={c('bulkWhat')} data-expense-bulk-bar>
    <p class="ebb-summary">
      <strong>{c('bulkSelected', { count: selected.length, totals })}</strong> <MetricExplanation {...expenseExplanation(locale, 'totals')} />
      <button type="button" class="secondary-button" onclick={onclear}>{c('bulkClear')}</button>
    </p>
    {#if !ops.length}<p class="ebb-help">{c('bulkReadOnly')}</p>{/if}
    <div class="ebb-actions">
      {#each ops as current (current)}
        <button
          type="button"
          class:primary-button={op === current}
          class:secondary-button={op !== current}
          aria-pressed={op === current}
          onclick={() => choose(current)}
          data-expense-bulk-op={current}
          >{c('bulkApply', { action: c(labels[current]), count: canCount(current) })}</button
        >
      {/each}
    </div>
    {#if op}
      <div class="ebb-sheet">
        {#if canCount(op) < selected.length}
          <p class="ebb-help">{c('bulkExcluded', { count: selected.length - canCount(op) })}</p>
        {/if}
        {#each exclusions as message (message)}<p class="ebb-help">{message}</p>{/each}
        {#if op === 'classify'}
          <fieldset class="ebb-choice">
            <legend>{c('classifySelected')}</legend>
            <div><label for={chargeId}>{c('chargeCustomer')}</label> <MetricExplanation {...expenseExplanation(locale, 'charge')} />
            <select id={chargeId} bind:value={chargeClient}>
              <option value="">{c('keepDecision')}</option>
              <option value="yes">{c('decisionYes')}</option><option value="no">{c('decisionNo')}</option>
            </select></div>
            <div><label for={refundId}>{commonWorkerName ? c('namedRefund', { name: commonWorkerName }) : c('refundWorker')}</label> <MetricExplanation {...expenseExplanation(locale, 'refund')} />
            <select id={refundId} data-expense-bulk-refund aria-describedby={`${refundId}-hint`} bind:value={reimburseWorker}>
              <option value="">{c('keepDecision')}</option>
              <option value="yes">{c('decisionYes')}</option><option value="no">{c('decisionNo')}</option>
            </select></div>
            <p class="ebb-help" id={`${refundId}-hint`}>{c('bulkRefundHint')}</p>
          </fieldset>
        {/if}
        {#if op === 'edit'}
          <p class="ebb-help">{c('bulkEditHelp')}</p>
          <fieldset class="ebb-choice">
            <label
              ><input type="radio" value="category" bind:group={changeKind} />
              {c('category')}</label
            >
            <label
              ><input type="radio" value="clientTreatment" bind:group={changeKind} />
              {c('charge')}</label
            >
          </fieldset>
          {#if changeKind === 'category'}
            <label
              ><span>{c('bulkNewCategory')}</span><input
                maxlength="80"
                bind:value={category}
              /></label
            >
          {:else}
            <label
              ><span>{c('charge')}</span><select bind:value={charge}>
                <option value="reimbursable">{c('chargeYes')}</option>
                <option value="non_billable">{c('chargeNo')}</option>
              </select></label
            >
          {/if}
        {/if}
        {#if op === 'mark_external'}
          <label
            ><span>{c('reference')}</span><input maxlength="200" bind:value={reference} /></label
          >
        {/if}
        <label
          ><span>{c('reason')}</span><input
            maxlength="2000"
            
            placeholder={c('reasonPlaceholder')}
            bind:value={reason}
          /></label
        >
        {#if failure}
          <p class="ebb-error" role="alert">{failure}</p>
          {#if conversionNeeded}
            <a href={`${base}/app/finance/conversions?${new URLSearchParams({ ...(canCount(op) === 1 ? { expense: eligible(op)[0]!.id } : {}), lang: locale })}#convert`}>{c('convert')}</a>
          {/if}
        {/if}
        {#if drafts}
          <div class="ebb-ask" role="alertdialog" data-expense-bulk-drafts>
            <p>
              {c('bulkDrafts', {
                count: canCount(op),
                labels: drafts.map((draft) => draft.label).join(', '),
              })}
            </p>
            <button
              type="button"
              class="primary-button"
              disabled={saving}
              onclick={() => apply(true)}>{c('draftYes')}</button
            >
          </div>
        {/if}
        {#if blocked}
          <div class="ebb-blocked" role="alert" data-expense-bulk-blocked>
            <p><strong>{c('bulkNothingChanged')}</strong></p>
            <p>{c('bulkBlockedTitle', { count: blocked.length, total: blockedTotal })}</p>
            {#each groups as group (group.key)}
              <div class="ebb-group">
                <p>
                  {expenseOwnerBlockText(locale, group.first.code, {
                    number: group.first.invoice?.number ?? '',
                  })}
                </p>
                <ul>
                  {#each group.rows as row (row.id)}
                    <li>
                      {row.spentOn ?? ''} · {row.workerName ?? ''}
                      {#if row.amountMinor !== null && row.currency}· {money(
                          row.amountMinor,
                          row.currency,
                        )}{/if}
                    </li>
                  {/each}
                </ul>
                {#if group.first.fix?.href && group.first.fix.action !== 'edit_instead'}
                  <a class="secondary-button" href={`${base}${group.first.fix.href}`}
                    >{expenseOwnerFixLabel(locale, group.first.fix.action)}</a
                  >
                {:else if group.first.fix?.action === 'reload'}
                  <button type="button" class="secondary-button" onclick={() => invalidateAll()}
                    >{expenseOwnerFixLabel(locale, 'reload')}</button
                  >
                {/if}
              </div>
            {/each}
            <button type="button" class="secondary-button" onclick={untick} data-expense-bulk-untick
              >{c('bulkUntick')}</button
            >
          </div>
        {/if}
        <div class="ebb-actions">
          <button
            type="button"
            class="primary-button"
            bind:this={applyButton}
            disabled={saving || !canCount(op) || (op === 'classify' && !chargeClient && !reimburseWorker)}
            onclick={() => apply(false)}
            data-expense-bulk-apply
            >{c('bulkApply', { action: c(labels[op]), count: canCount(op) })}</button
          >
          <button type="button" class="secondary-button" onclick={() => (op = null)}
            >{c('bulkCancel')}</button
          >
        </div>
      </div>
    {/if}
  </section>
{/if}

<style>
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .ebb {
    position: sticky;
    bottom: 0;
    z-index: 5;
    display: grid;
    gap: 0.5rem;
    padding: 0.75rem;
    border: 1px solid var(--ja-control-border, #b8c0cc);
    border-radius: 0.5rem;
    background: var(--ja-white, #fff);
    box-shadow: 0 -2px 8px rgb(0 0 0 / 8%);
  }
  .ebb-summary,
  .ebb-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
  }
  .ebb button,
  .ebb a,
  .ebb input,
  .ebb select {
    min-height: 44px;
  }
  .ebb-sheet,
  .ebb-blocked,
  .ebb-ask,
  .ebb-group {
    display: grid;
    gap: 0.5rem;
  }
  .ebb-sheet label {
    display: grid;
    gap: 0.25rem;
  }
  .ebb-choice {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    border: 0;
    padding: 0;
    margin: 0;
  }
  .ebb-choice label {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .ebb-choice > div {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
  }
  .ebb-choice > div > select {
    grid-column: 1 / -1;
  }
  .ebb-help {
    margin: 0;
    color: var(--ja-steel, #5b6573);
  }
  .ebb-error {
    margin: 0;
    color: var(--ja-status-danger, #b42318);
  }
  .ebb-blocked,
  .ebb-ask,
  .ebb-done {
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    background: var(--ja-surface-muted, #f3f5f7);
  }
  .ebb-group ul {
    margin: 0;
    padding-left: 1.2rem;
  }
  @media (max-width: 620px) {
    .ebb {
      position: fixed;
      left: 16px;
      right: 16px;
      bottom: calc(4.5rem + env(safe-area-inset-bottom, 0px));
      max-height: 70vh;
      overflow-y: auto;
    }
  }
</style>
