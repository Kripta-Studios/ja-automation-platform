<script lang="ts">
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import type { ExpenseDecisionFacts } from '@ja/domain';
  import type { PortalLocale } from '$lib/portal-i18n';
  import {
    expenseOwnerControlsText,
    type ExpenseOwnerControlsCopyKey,
  } from './expense-owner-controls-copy';
  type Change = { chargeClient?: boolean; reimburseWorker?: boolean };
  type Choice = '' | 'yes' | 'no';
  let {
    id,
    version,
    workerName,
    facts,
    locale,
    disabled = false,
    locked = false,
    showClient = true,
    onSaving,
    onSaved,
  }: {
    id: string;
    version: number;
    workerName: string;
    facts: ExpenseDecisionFacts;
    locale: PortalLocale;
    disabled?: boolean;
    locked?: boolean;
    showClient?: boolean;
    onSaving?: (busy: boolean) => void;
    onSaved?: (change: Change) => void | Promise<void>;
  } = $props();
  const c = (k: ExpenseOwnerControlsCopyKey, params: Record<string, string | number> = {}) =>
    expenseOwnerControlsText(locale, k, params);
  const choice = (v: boolean | null): Choice => (v === null ? '' : v ? 'yes' : 'no');
  let picks = $state<{ key: string; worker?: Choice; client?: Choice }>({ key: '' });
  let saving = $state(false);
  let problem = $state('');
  const key = $derived(id + ':' + version);
  const worker = $derived(
    (key === picks.key ? picks.worker : undefined) ?? choice(facts.reimburseWorker),
  );
  const client = $derived(
    (key === picks.key ? picks.client : undefined) ?? choice(facts.chargeClient),
  );
  const name = $derived(workerName || c('payerWorker'));
  const paidBy = $derived(
    facts.payer === 'worker'
      ? name
      : facts.payer === 'client'
        ? c('payerClient')
        : facts.payer === 'supplier'
          ? c('payerSupplier')
          : facts.payer === 'company'
            ? c('payerCompany')
            : facts.payer,
  );
  const change = $derived.by(() => {
    const next: Change = {};
    if (
      worker &&
      worker !== choice(facts.reimburseWorker) &&
      !facts.settled &&
      facts.payer === 'worker'
    )
      next.reimburseWorker = worker === 'yes';
    if (showClient && client && client !== choice(facts.chargeClient) && facts.payer !== 'client')
      next.chargeClient = client === 'yes';
    return next;
  });
  function pick(side: 'worker' | 'client', value: Choice) {
    picks = { ...(picks.key === key ? picks : {}), key, [side]: value };
    problem = '';
  }
  async function save() {
    if (disabled || locked || facts.settled || saving || !Object.keys(change).length) return;
    const submitted = { ...change };
    saving = true;
    problem = '';
    onSaving?.(true);
    try {
      const response = await fetch(base + '/app/api/expenses/owner-controls/batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'classify',
          items: [{ id, version }],
          classification: submitted,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const message = result.blocked?.[0]?.message ?? result.message;
        problem =
          message === 'Choose whether to reimburse the worker for this expense'
            ? c('chooseRefund')
            : message || c('decisionSaveError');
        return;
      }
      if (onSaved) await onSaved(submitted);
      else await invalidateAll();
      picks = { key: '' };
    } catch {
      problem = c('decisionSaveError');
    } finally {
      saving = false;
      onSaving?.(false);
    }
  }
</script>

<div class="decisions" data-expense-decisions={id}>
  <details data-expense-decision-help><summary>{c('decisionPurpose')}</summary><p>{c('decisionEffect')}</p></details>
  {#if facts.payer}<small>{c('paidByReceipt', { name: paidBy })}</small>{/if}
  <div class="choices">
    <label
      >{workerName ? c('namedRefund', { name: workerName }) : c('refundWorker')}
      <select
        value={worker}
        data-worker-decision
        disabled={disabled || locked || facts.settled || saving || facts.payer !== 'worker'}
        onchange={(e) => pick('worker', e.currentTarget.value as Choice)}
      >
        {#if facts.reimburseWorker === null}<option value="">{c('unknownDecision')}</option>{/if}
        <option value="yes">{c('decisionYes')}</option><option value="no">{c('decisionNo')}</option>
      </select>
    </label>
    {#if showClient}<label
        >{c('chargeCustomer')}
        <select
          value={client}
          data-client-decision
          disabled={disabled || locked || facts.settled || saving || facts.payer === 'client'}
          onchange={(e) => pick('client', e.currentTarget.value as Choice)}
        >
          {#if facts.chargeClient === null}<option value="">{c('unknownDecision')}</option>{/if}
          <option value="yes">{c('decisionYes')}</option><option value="no"
            >{c('decisionNo')}</option
          >
        </select>
      </label>{/if}
    {#if !locked && !facts.settled}<button
        type="button"
        class="secondary-button"
        disabled={disabled || saving || !Object.keys(change).length}
        onclick={save}
        data-save-expense-decisions>{c('saveReceiptDecisions')}</button
      >{/if}
  </div>
  {#if facts.settled}<small>{c('settledDecision')}</small>{:else if locked}<small
      >{c('lockedDecision')}</small
    >{:else if facts.payer && facts.payer !== 'worker'}<small>{c('workerFundsOnly')}</small>{/if}
  {#if problem}<p role="alert">{problem}</p>{/if}
</div>

<style>
  .decisions {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .choices {
    display: flex;
    align-items: end;
    gap: 0.65rem;
    flex-wrap: wrap;
  }
  .choices label {
    display: grid;
    gap: 0.25rem;
    font-weight: 600;
    min-width: 0;
  }
  select,
  button {
    min-height: 40px;
    max-width: 100%;
  }
  small {
    overflow-wrap: anywhere;
  }
</style>
