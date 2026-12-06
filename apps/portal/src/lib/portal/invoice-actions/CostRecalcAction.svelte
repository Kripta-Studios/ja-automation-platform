<script lang="ts">
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import {
    costRecalcBlockKey,
    costRecalcOffered,
    costRecalcRequestKey,
    costRecalcText,
    costWasRecalculated,
    type CostRecalcCopyKey,
  } from '../cost-recalc-copy';
  import { financePercent } from '../finance-line-text';

  /**
   * "Recalculate cost with today's rules" on one issued invoice (plan 08 6.5). Shown in the
   * invoice's profit panel to owner and finance only (the page gets no cost at all for a back
   * office with pay hidden, and the server refuses it anyway). One confirmation shows the old
   * and the new cost / profit / margin and asks for a reason; then the label becomes
   * "Cost recalculated on {date}" and the previous figure stays one click away.
   */
  type Side = {
    costRevision: number;
    costMinor: string | null;
    knownCostMinor: string;
    complete: boolean;
    profitMinor: string | null;
    marginBps: string | null;
  };
  type Preview = {
    invoiceNumber: string | null;
    currency: string;
    eligible: boolean;
    block: string | null;
    current: Side | null;
    recalculated: (Side & { overheadMinor: string; noPayCount: number; unconvertedCount: number }) | null;
    history: Array<{ at: string; beforeCostMinor: string | null; afterCostMinor: string | null; reason: string | null }>;
  };

  let {
    invoiceId,
    invoiceNumber,
    ledger,
    locale,
    money,
  }: {
    invoiceId: string;
    invoiceNumber: string;
    ledger: Record<string, unknown> | null | undefined;
    locale: string;
    money: (minor: string, currency?: string) => string;
  } = $props();

  const t = (key: CostRecalcCopyKey, params: Record<string, string | number> = {}) =>
    costRecalcText(locale, key, params);
  const api = $derived(`${base}/app/api/invoices/${encodeURIComponent(invoiceId)}/cost-recalc`);
  const offered = $derived(costRecalcOffered(ledger));
  const recalculated = $derived(costWasRecalculated(ledger));

  let dialog = $state<HTMLDialogElement>();

  let preview = $state<Preview | null>(null);
  let loading = $state(false);
  let loadFailed = $state(false);
  let reason = $state('');
  let busy = $state(false);
  let failure = $state('');
  let showPrevious = $state(false);
  let history = $state<Preview['history'] | null>(null);
  let requestKey = '';

  function day(value: unknown): string {
    const raw = String(value ?? '');
    if (!/^\d{4}-\d{2}-\d{2}/u.test(raw)) return raw;
    try {
      return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
        new Date(`${raw.slice(0, 10)}T00:00:00Z`),
      );
    } catch {
      return raw.slice(0, 10);
    }
  }
  const costText = (side: Side | null | undefined, currency: string) =>
    !side ? '—' : side.costMinor !== null ? money(side.costMinor, currency) : `${money(side.knownCostMinor, currency)} (${t('incomplete')})`;
  const profitText = (side: Side | null | undefined, currency: string) =>
    side?.profitMinor ? money(side.profitMinor, currency) : '—';

  async function load(): Promise<Preview | null> {
    loading = true;
    loadFailed = false;
    try {
      const response = await fetch(api, {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload = (await response.json().catch(() => null)) as { preview?: Preview } | null;
      if (!response.ok || !payload?.preview) {
        loadFailed = true;
        return null;
      }
      return payload.preview;
    } catch {
      loadFailed = true;
      return null;
    } finally {
      loading = false;
    }
  }

  async function start(): Promise<void> {
    preview = null;
    reason = '';
    failure = '';
    requestKey = costRecalcRequestKey('recalc');
    dialog?.showModal();
    preview = await load();
  }

  let historyError = $state(false);
  async function loadHistory(): Promise<void> {
    historyError = false;
    const invoice = invoiceId;
    const result = await load();
    if (invoice !== invoiceId) return;
    if (result) history = result.history;
    else historyError = true;
  }

  $effect(() => {
    void invoiceId;
    showPrevious = false;
    history = null;
    historyError = false;
  });

  async function togglePrevious(): Promise<void> {
    showPrevious = !showPrevious;
    if (showPrevious && history === null) await loadHistory();
  }

  async function confirm(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy || !preview?.eligible || !preview.current) return;
    busy = true;
    failure = '';
    try {
      const response = await fetch(api, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          reason: reason.trim(),
          requestKey,
          expectedRevision: preview.current.costRevision,
        }),
      });
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        failure = response.status === 409 && payload?.message ? payload.message : t('failed');
        return;
      }
      dialog?.close();
      history = null;
      await invalidateAll();
    } catch {
      failure = t('failed');
    } finally {
      busy = false;
    }
  }
</script>

{#if offered}
  <div class="cost-recalc" data-cost-recalc={recalculated ? 'recalculated' : 'old_rule'}>
    {#if recalculated}
      <p class="cost-recalc__label" data-cost-recalc-done>
        <span class="cost-recalc__tag">{t('done', { date: day(ledger?.costFrozenAt) })}</span>
        <button type="button" class="cost-recalc__link" aria-expanded={showPrevious} onclick={togglePrevious}
          >{t(showPrevious ? 'hidePrevious' : 'seePrevious')}</button
        >
      </p>
      {#if showPrevious}
        {#if historyError}
          <p role="alert">{t('loadFailed')}</p>
          <button type="button" class="cost-recalc__link" onclick={loadHistory}>{t('retry')}</button>
        {:else if history === null}<p class="cost-recalc__muted">{t('loading')}</p>
        {:else}
          <ul class="cost-recalc__history" data-cost-recalc-history>
            {#each history as entry}
              <li>
                {t('previousLine', {
                  date: day(entry.at),
                  old: entry.beforeCostMinor ? money(entry.beforeCostMinor) : '—',
                  new: entry.afterCostMinor ? money(entry.afterCostMinor) : '—',
                  reason: entry.reason ?? '',
                })}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    {/if}
    <button type="button" class="secondary-button" onclick={start} data-cost-recalc-open>{t('button')}</button>
  </div>

  <dialog
    bind:this={dialog}
    class="cost-recalc-dialog no-print"
    aria-labelledby={`cost-recalc-title-${invoiceId}`}
    data-cost-recalc-dialog
  >
    <form method="dialog" onsubmit={confirm} novalidate>
      <h2 id={`cost-recalc-title-${invoiceId}`}>{t('confirmTitle', { number: invoiceNumber })}</h2>
      {#if loading}<p>{t('loading')}</p>
      {:else if loadFailed}<p class="cost-recalc-dialog__error" role="alert">{t('loadFailed')}</p>
      {:else if preview}
        {@const blockKey = costRecalcBlockKey(preview.block)}
        {#if blockKey}
          <p class="cost-recalc-dialog__block" role="alert" data-cost-recalc-block={preview.block}>{t(blockKey)}</p>
        {:else if preview.current && preview.recalculated}
          <p data-cost-recalc-body>
            {t('confirmBody', {
              old: costText(preview.current, preview.currency),
              new: costText(preview.recalculated, preview.currency),
            })}
          </p>
          <p class="cost-recalc__muted" data-cost-recalc-profit>
            {t('profitLine', {
              old: profitText(preview.current, preview.currency),
              new: profitText(preview.recalculated, preview.currency),
              oldPct: financePercent(locale, preview.current.marginBps),
              newPct: financePercent(locale, preview.recalculated.marginBps),
            })}
          </p>
          {#if preview.recalculated.overheadMinor !== '0'}
            <p class="cost-recalc__muted">
              {t('overheadNote', { amount: money(preview.recalculated.overheadMinor, preview.currency) })}
            </p>
          {/if}
          {#if preview.recalculated.noPayCount > 0}
            <p class="cost-recalc-dialog__warning">{t('noPayNote', { count: preview.recalculated.noPayCount })}</p>
          {/if}
          {#if preview.recalculated.unconvertedCount > 0}
            <p class="cost-recalc-dialog__warning">
              {t('unconvertedNote', { count: preview.recalculated.unconvertedCount })}
            </p>
          {/if}
          <label class="cost-recalc-dialog__field">
            <span>{t('reason')}</span>
            <textarea
              bind:value={reason}
              name="reason"
              rows="2"
              maxlength="500"
              data-cost-recalc-reason
            ></textarea>
          </label>

        {/if}
      {/if}
      {#if failure}<p class="cost-recalc-dialog__error" role="alert">{failure}</p>{/if}
      <div class="cost-recalc-dialog__actions">
        <button type="button" class="secondary-button" onclick={() => dialog?.close()}
          >{preview?.eligible ? t('confirmNo') : t('close')}</button
        >
        {#if preview?.eligible}
          <button type="submit" class="primary-button" disabled={busy} data-cost-recalc-confirm
            >{busy ? t('working') : t('confirmYes')}</button
          >
        {/if}
      </div>
    </form>
  </dialog>
{/if}

<style>
  .cost-recalc {
    display: grid;
    gap: 0.4rem;
    justify-items: start;
    min-width: 0;
  }
  .cost-recalc p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .cost-recalc__label {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .cost-recalc__tag {
    font-size: 0.85rem;
    padding: 0.1rem 0.45rem;
    border-radius: 0.4rem;
    background: var(--ja-surface-muted, #f2f1ec);
  }
  .cost-recalc__link {
    border: 0;
    background: none;
    padding: 0;
    min-height: 2.75rem;
    color: var(--ja-link, #1d4ed8);
    text-decoration: underline;
    cursor: pointer;
    font: inherit;
  }
  .cost-recalc__muted {
    color: var(--ja-muted, #5f5d57);
  }
  .cost-recalc__history {
    margin: 0;
    padding-left: 1.1rem;
    overflow-wrap: anywhere;
  }
  .cost-recalc button.secondary-button {
    min-height: 2.75rem;
  }
  .cost-recalc-dialog {
    width: min(34rem, calc(100vw - 2rem));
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
  .cost-recalc-dialog__warning {
    padding: 0.6rem 0.75rem;
    border-radius: 0.6rem;
    background: var(--ja-warning-soft, #fff7e6);
  }
  .cost-recalc-dialog__block {
    padding: 0.75rem;
    border-radius: 0.6rem;
    background: var(--ja-surface-muted, #f2f1ec);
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
