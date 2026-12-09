<script lang="ts">
  /**
   * Document "Type" + "Work date" fields (owner decision 2026-12-08). Posts `documentKind`,
   * `artifactType` (the name for "Other"), `workDateMode`, `workDateFrom`, `workDateTo` and
   * `linkTimeEntries`. Used by the Documents upload form and the "Change type" form.
   */
  import { untrack } from 'svelte';
  import Field from '../ui/Field.svelte';
  import type { PortalLocale } from '../../portal-i18n';
  import {
    DOCUMENT_KIND_OPTIONS,
    documentKindCopy,
    documentKindOptionText,
    isDocumentKindOption,
    type DocumentKindCopyKey,
  } from './document-kind-copy';

  let {
    locale,
    idPrefix = 'doc',
    today,
    initialKind = '',
    initialOtherLabel = '',
    initialFrom = '',
    initialTo = '',
    initialMode = '',
    showLinkTime = true,
    linkTimeChecked = true,
    linkTimeLabel = '',
  }: {
    locale: PortalLocale;
    idPrefix?: string;
    /** The person's local calendar day (YYYY-MM-DD), the default work date. */
    today: string;
    initialKind?: string;
    initialOtherLabel?: string;
    initialFrom?: string;
    initialTo?: string;
    initialMode?: string;
    showLinkTime?: boolean;
    linkTimeChecked?: boolean;
    /** Replaces "Link to my time entries…" when the hours are someone else's (Change type). */
    linkTimeLabel?: string;
  } = $props();

  const c = (key: DocumentKindCopyKey) => documentKindCopy(locale, key);
  let kind = $state(untrack(() => (isDocumentKindOption(initialKind) ? initialKind : '')));
  let mode = $state(
    untrack(() =>
      initialMode === 'period' || (initialTo && initialFrom && initialTo !== initialFrom)
        ? 'period'
        : 'day',
    ),
  );
  let from = $state(untrack(() => initialFrom || today));
  let to = $state(untrack(() => initialTo || initialFrom || today));
  const id = (name: string) => `${idPrefix}-${name}`;
</script>

<Field id={id('kind')} label={c('type')} required data-field="documentKind">
  <select
    id={id('kind')}
    name="documentKind"
    bind:value={kind}
    required
    aria-describedby={kind === 'service_report' ? id('kind-help') : undefined}
    data-document-kind
  >
    <option value="" disabled>{c('chooseType')}</option>
    {#each DOCUMENT_KIND_OPTIONS as option (option)}
      <option value={option}>{documentKindOptionText(locale, option)}</option>
    {/each}
  </select>
  {#if kind === 'service_report'}
    <p class="doc-kind-help" id={id('kind-help')}>{c('serviceReportHelp')}</p>
  {/if}
</Field>

{#if kind === 'other'}
  <Field id={id('other')} label={c('otherLabel')} required data-field="artifactType">
    <input
      id={id('other')}
      name="artifactType"
      maxlength="100"
      required
      value={initialOtherLabel}
      placeholder={c('otherPlaceholder')}
    />
  </Field>
{/if}

{#if kind === 'service_report'}
  <fieldset class="doc-work-date" data-field="workDateFrom" data-document-work-date>
    <legend>{c('workDate')}</legend>
    <div class="doc-work-mode">
      <label class="doc-choice"
        ><input type="radio" name="workDateMode" value="day" bind:group={mode} />
        <span>{c('oneDay')}</span></label
      >
      <label class="doc-choice"
        ><input type="radio" name="workDateMode" value="period" bind:group={mode} />
        <span>{c('period')}</span></label
      >
    </div>
    <div class="doc-work-dates">
      <label for={id('from')}>
        <span>{mode === 'period' ? c('from') : c('day')}</span>
        <input
          id={id('from')}
          type="date"
          name="workDateFrom"
          bind:value={from}
          required
          onchange={() => {
            if (mode === 'period' && to < from) to = from;
          }}
        />
      </label>
      {#if mode === 'period'}
        <label for={id('to')}>
          <span>{c('to')}</span>
          <input id={id('to')} type="date" name="workDateTo" bind:value={to} min={from} required />
        </label>
      {/if}
    </div>
    {#if showLinkTime}
      <label class="doc-choice doc-link-time">
        <input type="checkbox" name="linkTimeEntries" value="on" checked={linkTimeChecked} />
        <span>{linkTimeLabel || c('linkTime')}</span>
      </label>
    {/if}
  </fieldset>
{/if}

<style>
  .doc-kind-help {
    margin: 0.35rem 0 0;
    font-size: 0.875rem;
    color: var(--muted, inherit);
  }
  .doc-work-date {
    grid-column: 1 / -1;
    margin: 0;
    padding: 0.75rem;
    border: 1px solid var(--border, rgb(0 0 0 / 0.15));
    border-radius: 0.5rem;
    min-width: 0;
    display: grid;
    gap: 0.6rem;
  }
  .doc-work-date legend {
    padding: 0 0.25rem;
    font-weight: 600;
  }
  .doc-work-mode,
  .doc-work-dates {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
  }
  .doc-work-dates label {
    display: grid;
    gap: 0.25rem;
    flex: 1 1 9rem;
    min-width: 0;
  }
  .doc-work-dates input {
    width: 100%;
    min-height: 44px;
    box-sizing: border-box;
  }
  .doc-choice {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
  }
  .doc-choice input {
    width: 1.25rem;
    height: 1.25rem;
    margin: 0;
  }
</style>
