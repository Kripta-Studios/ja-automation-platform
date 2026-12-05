<script lang="ts">
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import {
    costRecalcBlockKey,
    costRecalcRequestKey,
    costRecalcText,
    type CostRecalcCopyKey,
  } from '../cost-recalc-copy';
  import { invoiceIsVoid } from '../invoice-finance';

  /**
   * Bulk "Recalculate cost with today's rules" in the billing list (plan 08 6.5): the issued
   * invoices whose cost is still frozen with the old rule, each with a tick (all ticked to
   * start). One confirmation lists old and new cost per invoice and asks for one reason; the
   * server recalculates the ones that qualify in one transaction and skips the others.
   */
  type Side = { costMinor: string | null; knownCostMinor: string };
  type Preview = {
    invoiceId: string;
    invoiceNumber: string | null;
    currency: string;
    eligible: boolean;
    block: string | null;
    current: Side | null;
    recalculated: Side | null;
  };

  let {
    ledger,
    locale,
    money,
  }: {
    ledger: ReadonlyArray<Record<string, unknown>>;
    locale: string;
    money: (minor: string, currency: string) => string;
  } = $props();

  const t = (key: CostRecalcCopyKey, params: Record<string, string | number> = {}) =>
    costRecalcText(locale, key, params);
  const api = `${base}/app/api/invoices/cost-recalc`;
  const oldRule = $derived(
    ledger.filter((row) => row.costBasis === 'old_rule' && !invoiceIsVoid(row) && typeof row.invoiceId === 'string'),
  );

  let dialog = $state<HTMLDialogElement>();
  let reasonInput = $state<HTMLTextAreaElement>();
  let expanded = $state(false);
  let unticked = $state<Record<string, true>>({});
  let previews = $state<Preview[] | null>(null);
  let loadFailed = $state(false);
  let reason = $state('');
  let reasonError = $state(false);
  let busy = $state(false);
  let failure = $state('');
  let result = $state('');
  let requestKey = '';

  const selected = $derived(oldRule.map((row) => String(row.invoiceId)).filter((id) => !unticked[id]));
  const eligible = $derived((previews ?? []).filter((row) => row.eligible));
  const costText = (side: Side | null, currency: string) =>
    !side ? '—' : side.costMinor !== null ? money(side.costMinor, currency) : `${money(side.knownCostMinor, currency)} (${t('incomplete')})`;

  function toggle(id: string, checked: boolean): void {
    const next = { ...unticked };
    if (checked) delete next[id];
    else next[id] = true;
    unticked = next;
  }

  async function start(): Promise<void> {
    if (selected.length === 0) return;
    previews = null;
    loadFailed = false;
    reason = '';
    reasonError = false;
    failure = '';
    requestKey = costRecalcRequestKey('recalc-bulk');
    dialog?.showModal();
    try {
      const response = await fetch(`${api}?ids=${encodeURIComponent(selected.join(','))}`, {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload = (await response.json().catch(() => null)) as { previews?: Preview[] } | null;
      if (!response.ok || !Array.isArray(payload?.previews)) loadFailed = true;
      else previews = payload.previews;
    } catch {
      loadFailed = true;
    }
  }

  async function confirm(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy || eligible.length === 0) return;
    if (!reason.trim()) {
      reasonError = true;
      reasonInput?.focus();
      return;
    }
    busy = true;
    failure = '';
    try {
      const response = await fetch(api, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ invoiceIds: eligible.map((row) => row.invoiceId), reason: reason.trim(), requestKey }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { results?: unknown[]; skipped?: unknown[]; message?: string }
        | null;
      if (!response.ok) {
        failure = response.status === 409 && payload?.message ? payload.message : t('failed');
        return;
      }
      result = t('bulkDone', {
        done: payload?.results?.length ?? 0,
        skipped: (payload?.skipped?.length ?? 0) + (selected.length - eligible.length),
      });
      dialog?.close();
      unticked = {};
      await invalidateAll();
    } catch {
      failure = t('failed');
    } finally {
      busy = false;
    }
  }
</script>

{#if oldRule.length > 0 || result}
  <section class="cost-recalc-bulk no-print" data-cost-recalc-bulk>
    {#if result}<p role="status" data-cost-recalc-bulk-result>{result}</p>{/if}
    {#if oldRule.length > 0}
      <button
        type="button"
        class="cost-recalc-bulk__toggle"
        aria-expanded={expanded}
        onclick={() => (expanded = !expanded)}>{t('bulkIntro', { count: oldRule.length })}</button
      >
      {#if expanded}
        <ul class="cost-recalc-bulk__list">
          {#each oldRule as row (row.invoiceId)}
            {@const id = String(row.invoiceId)}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={!unticked[id]}
                  onchange={(event) => toggle(id, event.currentTarget.checked)}
                  data-cost-recalc-pick={id}
                />
                <span>{String(row.invoiceNumber ?? id)} · {String(row.projectName ?? '')}</span>
              </label>
            </li>
          {/each}
        </ul>
        <button
          type="button"
          class="secondary-button"
          disabled={selected.length === 0}
          onclick={start}
          data-cost-recalc-bulk-open>{t('bulkButton', { count: selected.length })}</button
        >
      {/if}
    {/if}
  </section>

  <dialog bind:this={dialog} class="cost-recalc-dialog no-print" aria-labelledby="cost-recalc-bulk-title" data-cost-recalc-bulk-dialog>
    <form method="dialog" onsubmit={confirm} novalidate>
      <h2 id="cost-recalc-bulk-title">{t('confirmTitleBulk', { count: eligible.length || selected.length })}</h2>
      <p>{t('confirmBodyBulk')}</p>
      {#if loadFailed}<p class="cost-recalc-dialog__error" role="alert">{t('loadFailed')}</p>
      {:else if previews === null}<p>{t('loading')}</p>
      {:else}
        <div class="cost-recalc-dialog__table">
          <table>
            <thead>
              <tr>
                <th scope="col">{t('colInvoice')}</th>
                <th scope="col">{t('colOld')}</th>
                <th scope="col">{t('colNew')}</th>
              </tr>
            </thead>
            <tbody>
              {#each previews as row (row.invoiceId)}
                {@const blockKey = costRecalcBlockKey(row.block)}
                <tr data-cost-recalc-row={row.invoiceId}>
                  <td>{row.invoiceNumber ?? row.invoiceId}</td>
                  <td>{costText(row.current, row.currency)}</td>
                  <td>{blockKey ? t(blockKey) : costText(row.recalculated, row.currency)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if eligible.length > 0}
          <label class="cost-recalc-dialog__field">
            <span>{t('reason')}</span>
            <textarea
              bind:this={reasonInput}
              bind:value={reason}
              name="reason"
              rows="2"
              maxlength="500"
              required
              aria-invalid={reasonError}
              oninput={() => (reasonError = false)}
              data-cost-recalc-bulk-reason
            ></textarea>
          </label>
          {#if reasonError}<p class="cost-recalc-dialog__error" role="alert">{t('reasonEmpty')}</p>{/if}
        {/if}
      {/if}
      {#if failure}<p class="cost-recalc-dialog__error" role="alert">{failure}</p>{/if}
      <div class="cost-recalc-dialog__actions">
        <button type="button" class="secondary-button" onclick={() => dialog?.close()}
          >{eligible.length > 0 ? t('confirmNo') : t('close')}</button
        >
        {#if eligible.length > 0}
          <button type="submit" class="primary-button" disabled={busy} data-cost-recalc-bulk-confirm
            >{busy ? t('working') : t('confirmYes')}</button
          >
        {/if}
      </div>
    </form>
  </dialog>
{/if}

<style>
  .cost-recalc-bulk {
    display: grid;
    gap: 0.5rem;
    justify-items: start;
    margin: 0 0 0.75rem;
    min-width: 0;
  }
  .cost-recalc-bulk p {
    margin: 0;
  }
  .cost-recalc-bulk__toggle {
    border: 0;
    background: none;
    padding: 0;
    min-height: 2.75rem;
    color: var(--ja-link, #1d4ed8);
    text-decoration: underline;
    cursor: pointer;
    font: inherit;
    text-align: left;
  }
  .cost-recalc-bulk__list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.25rem;
    max-width: 100%;
  }
  .cost-recalc-bulk__list label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    min-height: 2.75rem;
    overflow-wrap: anywhere;
  }
  .cost-recalc-bulk button.secondary-button {
    min-height: 2.75rem;
  }
  .cost-recalc-dialog {
    width: min(38rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    overflow: auto;
    border: 1px solid var(--line, #d8d6cf);
    border-radius: var(--ja-radius, 1rem);
    padding: 0;
    background: var(--ja-surface, #fff);
    color: inherit;
  }
  .cost-recalc-dialog::backdrop {
    background: rgb(15 23 42 / 0.45);
  }
  .cost-recalc-dialog form {
    display: grid;
    gap: 0.75rem;
    padding: 1.1rem;
    min-width: 0;
  }
  .cost-recalc-dialog h2 {
    margin: 0;
    font-size: 1.15rem;
    overflow-wrap: anywhere;
  }
  .cost-recalc-dialog p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .cost-recalc-dialog__table {
    overflow-x: auto;
    max-width: 100%;
  }
  .cost-recalc-dialog__table table {
    width: 100%;
    border-collapse: collapse;
  }
  .cost-recalc-dialog__table th,
  .cost-recalc-dialog__table td {
    text-align: left;
    padding: 0.35rem 0.5rem;
    border-bottom: 1px solid var(--line, #d8d6cf);
    overflow-wrap: anywhere;
  }
  .cost-recalc-dialog__field {
    display: grid;
    gap: 0.3rem;
    font-weight: 600;
  }
  .cost-recalc-dialog__field textarea {
    width: 100%;
    box-sizing: border-box;
    min-height: 2.75rem;
    font: inherit;
    font-weight: 400;
  }
  .cost-recalc-dialog__error {
    color: var(--ja-danger, #a1261b);
  }
  .cost-recalc-dialog__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.6rem;
  }
  .cost-recalc-dialog__actions button {
    min-height: 2.75rem;
  }
  @media (max-width: 420px) {
    .cost-recalc-dialog__actions {
      flex-direction: column-reverse;
      align-items: stretch;
    }
  }
</style>
