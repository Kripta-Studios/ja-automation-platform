<script lang="ts">
  import { base } from '$app/paths';
  import { goto } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { ownerTestDataState, ownerTestDataText, type OwnerTestDataCopyKey } from '$lib/portal/owner-test-data-copy';

  /**
   * Owner-only "Delete test data" (owner decision 2026-12-02). Shows exactly what goes before
   * anything is deleted; the Owner gives a reason and types the confirmation word.
   */
  type Kind = 'invoice' | 'expense' | 'time_entry';
  type Plan = {
    confirmation: string;
    invoices: Array<{ id: string; number: string | null; state: string; creditNote: boolean; totalMinor: string; currency: string; client: string; payments: number }>;
    payments: { count: number; totalMinor: string; reversals: number };
    timeEntries: Array<{ id: string; workDate: string; worker: string; minutes: number }>;
    expenses: Array<{ id: string; spentOn: string; worker: string; amountMinor: string; currency: string; reimbursed: boolean }>;
    released: { timeEntries: number; expenses: number };
    settlements: Array<{ id: string; worker: string; periodStart: string; periodEnd: string; amountMinor: string; currency: string; payments: number }>;
    reimbursements: Array<{ expenseId: string; amountMinor: string; currency: string }>;
    freedNumbers: string[];
    files: number;
    blockers: string[];
    fingerprint: string;
  };

  let {
    kind,
    id,
    locale,
    returnHref,
    reimbursed = false,
    labels = {},
  }: {
    kind: Kind;
    id: string;
    locale: PortalLocale;
    returnHref: string;
    reimbursed?: boolean;
    /** R2 "Delete for good" wording on the invoice page (plan 04 section 13.4): same purge. */
    labels?: { summary?: string; confirm?: (word: string) => string; delete?: string };
  } = $props();

  const w = (key: OwnerTestDataCopyKey, params: Record<string, string | number> = {}) =>
    ownerTestDataText(locale, key, params);
  const api = `${base}/app/api/owner/test-data`;
  let includeSources = $state(false);
  let onlyReimbursement = $state(false);
  let plan = $state<Plan | null>(null);
  let loading = $state(false);
  let deleting = $state(false);
  let reason = $state('');
  let typed = $state('');
  let message = $state('');
  let done = $state(false);

  const target = $derived(
    kind === 'expense' && onlyReimbursement
      ? { kind: 'reimbursement' as const, expenseId: id }
      : kind === 'invoice'
        ? { kind, id, includeSources }
        : { kind, id },
  );
  const accepted = $derived(
    plan
      ? [plan.confirmation, ...(plan.confirmation === 'DELETE' ? ['ELIMINAR', 'EXCLUIR'] : [])].some(
          (word) => word.toLocaleUpperCase() === typed.trim().toLocaleUpperCase(),
        )
      : false,
  );
  /** The word shown to type: the invoice number, else DELETE in the page language. */
  const word = $derived(
    plan?.confirmation === 'DELETE' ? (locale === 'es' ? 'ELIMINAR' : locale === 'pt' ? 'EXCLUIR' : 'DELETE') : (plan?.confirmation ?? ''),
  );
  const canDelete = $derived(Boolean(plan && !plan.blockers.length && accepted && reason.trim().length >= 3 && !deleting));

  function money(minor: string, currency: string): string {
    try {
      const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
      const value = Number(minor) / 10 ** digits;
      return new Intl.NumberFormat(locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US', {
        style: 'currency',
        currency,
      }).format(value);
    } catch {
      return `${currency} ${minor}`;
    }
  }
  const hours = (minutes: number) => (minutes / 60).toFixed(2).replace('.', locale === 'en' ? '.' : ',');

  async function review(): Promise<void> {
    loading = true;
    message = '';
    plan = null;
    typed = '';
    try {
      const params = new URLSearchParams(
        target.kind === 'reimbursement'
          ? { kind: 'reimbursement', id }
          : { kind: target.kind, id, ...(target.kind === 'invoice' && includeSources ? { includeSources: '1' } : {}) },
      );
      const response = await fetch(`${api}?${params}`, { headers: { accept: 'application/json' } });
      const body = (await response.json()) as { success?: boolean; plan?: Plan; message?: string };
      if (body.success && body.plan) plan = body.plan;
      else message = body.message ?? w('failed');
    } catch {
      message = w('failed');
    } finally {
      loading = false;
    }
  }

  async function purge(): Promise<void> {
    if (!plan || !canDelete) return;
    deleting = true;
    message = '';
    try {
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ target, reason: reason.trim(), confirmation: typed.trim(), fingerprint: plan.fingerprint }),
      });
      const body = (await response.json()) as { success?: boolean; message?: string };
      if (body.success) {
        done = true;
        setTimeout(() => void goto(returnHref, { invalidateAll: true }), 900);
      } else {
        message = `${response.status === 409 && /changed/iu.test(body.message ?? '') ? w('changed') : (body.message ?? '')} ${w('failed')}`.trim();
        if (response.status === 409) await review();
      }
    } catch {
      message = w('failed');
    } finally {
      deleting = false;
    }
  }

  function reset(): void {
    plan = null;
    typed = '';
    message = '';
  }
</script>

<details class="owner-test-data no-print" data-owner-test-data={kind}>
  <summary>{labels.summary ?? w('title')}</summary>
  <div class="owner-test-data__body">
    <p class="owner-test-data__intro">{w('intro')}</p>
    {#if kind === 'invoice'}
      <label class="owner-test-data__option">
        <input type="checkbox" bind:checked={includeSources} onchange={reset} data-owner-test-data-include-sources />
        <span><strong>{w('includeSources')}</strong><small>{w('includeSourcesHelp')}</small></span>
      </label>
    {/if}
    {#if kind === 'expense' && reimbursed}
      <label class="owner-test-data__option">
        <input type="checkbox" bind:checked={onlyReimbursement} onchange={reset} data-owner-test-data-only-reimbursement />
        <span><strong>{w('onlyReimbursement')}</strong></span>
      </label>
    {/if}
    {#if !plan}
      <button type="button" class="secondary-button" disabled={loading} onclick={review} data-owner-test-data-review
        >{loading ? w('loading') : w('review')}</button
      >
    {:else}
      <section class="owner-test-data__plan" aria-live="polite" data-owner-test-data-plan>
        {#if plan.blockers.length}
          <div class="owner-test-data__blocked" role="alert">
            <strong>{w('blocked')}</strong>
            <ul>{#each plan.blockers as blocker (blocker)}<li>{blocker}</li>{/each}</ul>
          </div>
        {:else}
          <h3>{w('willDelete')}</h3>
          {#if plan.invoices.length}
            <h4>{w('invoices')}</h4>
            <ul>
              {#each plan.invoices as invoice (invoice.id)}
                <li data-owner-test-data-invoice={invoice.number ?? invoice.id}>
                  <strong>{invoice.number ?? w('draft')}</strong> · {invoice.client} · {money(invoice.totalMinor, invoice.currency)}
                  <small>({ownerTestDataState(locale, invoice.state)})</small>
                </li>
              {/each}
            </ul>
            {#if plan.payments.count}
              <p>{w('payments', { count: plan.payments.count, amount: money(plan.payments.totalMinor, plan.invoices[0]?.currency ?? 'USD'), reversals: plan.payments.reversals })}</p>
            {/if}
          {/if}
          {#if plan.timeEntries.length}
            <h4>{w('hours')} · {plan.timeEntries.length}</h4>
            <ul class="owner-test-data__compact">
              {#each plan.timeEntries.slice(0, 12) as entry (entry.id)}
                <li>{entry.workDate} · {entry.worker} · {hours(entry.minutes)} h</li>
              {/each}
              {#if plan.timeEntries.length > 12}<li>… +{plan.timeEntries.length - 12}</li>{/if}
            </ul>
          {/if}
          {#if plan.expenses.length}
            <h4>{w('expenses')} · {plan.expenses.length}</h4>
            <ul class="owner-test-data__compact">
              {#each plan.expenses.slice(0, 12) as expense (expense.id)}
                <li>{expense.spentOn} · {expense.worker} · {money(expense.amountMinor, expense.currency)}{#if expense.reimbursed}{' '}· {w('reimbursed')}{/if}</li>
              {/each}
              {#if plan.expenses.length > 12}<li>… +{plan.expenses.length - 12}</li>{/if}
            </ul>
          {/if}
          {#if plan.settlements.length}
            <h4>{w('settlements')}</h4>
            <ul class="owner-test-data__compact">
              {#each plan.settlements as settlement (settlement.id)}
                <li>{settlement.worker} · {settlement.periodStart} → {settlement.periodEnd} · {money(settlement.amountMinor, settlement.currency)}</li>
              {/each}
            </ul>
          {/if}
          {#if plan.reimbursements.length}
            <h4>{w('reimbursements')}</h4>
            <ul class="owner-test-data__compact">
              {#each plan.reimbursements as item (item.expenseId)}<li>{money(item.amountMinor, item.currency)}</li>{/each}
            </ul>
          {/if}
          {#if plan.released.timeEntries || plan.released.expenses}
            <p>{w('released', { time: plan.released.timeEntries, expenses: plan.released.expenses })}</p>
          {/if}
          {#each plan.freedNumbers as number (number)}
            <p class="owner-test-data__freed" data-owner-test-data-freed>{w('freed', { number })}</p>
          {/each}
          {#if plan.files}<p>{w('files', { count: plan.files })}</p>{/if}
          {#if !plan.invoices.length && !plan.timeEntries.length && !plan.expenses.length && !plan.settlements.length && !plan.reimbursements.length}
            <p>{w('nothing')}</p>
          {/if}
          <label class="owner-test-data__field">
            <span>{w('reason')}</span>
            <input bind:value={reason} maxlength="2000" placeholder={w('reasonPlaceholder')} data-owner-test-data-reason />
          </label>
          <label class="owner-test-data__field">
            <span>{labels.confirm ? labels.confirm(word) : w('confirm', { word })}</span>
            <input bind:value={typed} autocomplete="off" spellcheck="false" data-owner-test-data-confirm />
          </label>
          <div class="owner-test-data__actions">
            <button type="button" class="danger-button" disabled={!canDelete || done} onclick={purge} data-owner-test-data-delete
              >{deleting ? w('deleting') : (labels.delete ?? w('delete'))}</button
            >
            <button type="button" class="secondary-button" onclick={reset}>{w('cancel')}</button>
          </div>
        {/if}
      </section>
    {/if}
    {#if done}<p class="owner-test-data__done" role="status">{w('done')}</p>{/if}
    {#if message}<p class="owner-test-data__message" role="alert">{message}</p>{/if}
  </div>
</details>

<style>
  .owner-test-data {
    max-width: 70rem;
    margin: 1rem auto;
    border: 1px solid var(--ja-status-danger, #dc2626);
    border-radius: var(--ja-radius, 1rem);
    background: var(--ja-surface, #fff);
  }
  .owner-test-data summary {
    cursor: pointer;
    min-height: 2.75rem;
    display: flex;
    align-items: center;
    padding: 0.5rem 1.1rem;
    font-weight: 700;
    color: var(--ja-danger, #a1261b);
  }
  .owner-test-data__body {
    display: grid;
    gap: 0.75rem;
    padding: 0 1.1rem 1.1rem;
    min-width: 0;
  }
  .owner-test-data__intro,
  .owner-test-data small {
    color: var(--muted, #6b6a64);
  }
  .owner-test-data__option {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    min-height: var(--ja-target-min, 2.75rem);
    cursor: pointer;
  }
  .owner-test-data__option input {
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
    margin-top: 0.15rem;
  }
  .owner-test-data__option span {
    display: grid;
    gap: 0.15rem;
  }
  .owner-test-data__plan {
    display: grid;
    gap: 0.5rem;
    padding: 0.9rem;
    border-radius: 0.75rem;
    background: var(--ja-danger-soft, #fdf1ef);
    overflow-wrap: anywhere;
  }
  .owner-test-data__plan h3,
  .owner-test-data__plan h4 {
    margin: 0.25rem 0 0;
  }
  .owner-test-data__plan h3 {
    font-size: 1rem;
  }
  .owner-test-data__plan h4 {
    font-size: 0.9rem;
  }
  .owner-test-data__plan ul {
    margin: 0;
    padding-left: 1.1rem;
  }
  .owner-test-data__compact {
    font-size: 0.85rem;
  }
  .owner-test-data__freed {
    margin: 0;
    font-weight: 600;
  }
  .owner-test-data__blocked {
    color: var(--ja-danger, #a1261b);
  }
  .owner-test-data__field {
    display: grid;
    gap: 0.3rem;
  }
  .owner-test-data__field input {
    min-height: 2.75rem;
    width: 100%;
    box-sizing: border-box;
  }
  .owner-test-data__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }
  .owner-test-data__message {
    color: var(--ja-danger, #a1261b);
  }
  .owner-test-data__done {
    font-weight: 600;
  }
</style>
