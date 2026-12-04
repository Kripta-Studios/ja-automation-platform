<script lang="ts">
  /**
   * Project Settings > "Defaults for new people", Extras items (plan 02 section 4). The same
   * "Client pays / Worker gets" sheet in project mode: no person, no pay currency, no
   * expenses. People added later start with these items; people already on the project do
   * not change.
   */
  import { deserialize } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import type { ExtraItemValues, ExtrasValues } from '$lib/portal/assignment-extras-copy';
  import { emptyExtras } from '$lib/portal/assignment-extras-copy';
  import { termsText } from '$lib/portal/client-worker-terms-copy';
  import ClientPaysWorkerGetsSheet from './ClientPaysWorkerGetsSheet.svelte';

  let {
    currency,
    locale,
    defaults,
    canEdit = false,
  }: {
    currency: string;
    locale: string;
    defaults: { version: number; items: ExtraItemValues[] };
    canEdit?: boolean;
  } = $props();

  const fresh = (): ExtrasValues => ({
    ...emptyExtras(),
    version: defaults.version,
    items: defaults.items.map((item) => ({ ...item, replaces: [...item.replaces] })),
  });
  let values = $state<ExtrasValues>(fresh());
  let busy = $state(false);
  let message = $state('');
  let failed = $state(false);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !canEdit) return;
    busy = true;
    message = '';
    try {
      const body = new FormData();
      body.set('version', String(values.version));
      body.set('items', JSON.stringify(values.items ?? []));
      const response = await fetch('?/setProjectExtraDefaults', {
        method: 'POST',
        body,
        headers: { 'x-sveltekit-action': 'true', accept: 'application/json' },
      });
      const result = deserialize(await response.text());
      if (result.type === 'success') {
        failed = false;
        message = termsText(locale, 'savedProject');
        await invalidateAll();
        values = fresh();
      } else {
        failed = true;
        const data =
          result.type === 'failure' ? (result.data as { extrasMessage?: string } | null) : null;
        message = data?.extrasMessage ?? termsText(locale, 'saveFailed');
      }
    } catch {
      failed = true;
      message = termsText(locale, 'saveFailed');
    } finally {
      busy = false;
    }
  }
</script>

<section class="project-extra-defaults" data-project-extra-defaults>
  <h3>{termsText(locale, 'projectTitle')} · {termsText(locale, 'cardExtras')}</h3>
  <form onsubmit={save}>
    <fieldset disabled={!canEdit || busy}>
      <ClientPaysWorkerGetsSheet
        bind:values
        mode="project"
        {currency}
        workerCurrency={currency}
        {locale}
        idPrefix="project-defaults"
      />
    </fieldset>
    {#if message}<p class:project-extra-defaults-error={failed} role={failed ? 'alert' : 'status'}>
        {message}
      </p>{/if}
    {#if canEdit}
      <button type="submit" class="primary-button" disabled={busy} data-project-extra-defaults-save
        >{termsText(locale, 'save')}</button
      >
    {/if}
  </form>
</section>

<style>
  .project-extra-defaults {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }
  .project-extra-defaults h3 {
    margin: 0;
  }
  .project-extra-defaults fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .project-extra-defaults-error {
    color: var(--project-danger, #a1261b);
  }
</style>
