<script lang="ts">
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { documentEmailText, type DocumentEmailCopyKey } from './document-email-copy';
  import {
    blockText,
    defaultNoteText,
    formatBytes,
    groupedDocuments,
    mediaTypeLabel,
    orderedSelection,
    projectDocumentsHref,
    selectAllThatFit,
    selectionTotals,
    type AttachableDocumentOption,
    type DocumentEmailLimits,
    type EmailDocumentGroup,
  } from './document-email-logic';

  /**
   * "Attach project files" (owner request 2026-12-08): one checkbox per project file that may
   * travel with the e-mail, grouped Reports / Receipts not in the invoice PDF / Other files.
   * Blocked rows are disabled with the reason. "Select all that fit" never goes over the
   * limits; the meter shows the chosen size against the 15 MB limit. A sensitive file needs
   * its own "I checked this file can go to the client" tick. The server checks all of it again.
   */
  let {
    documents = [],
    limits,
    locale,
    projectId = '',
    idPrefix = 'attach',
    selected = $bindable<string[]>([]),
    sensitiveOk = $bindable<string[]>([]),
    problem = '',
    problemDocumentId = '',
    disabled = false,
    receiptsInPdf = 0,
    onchange,
  }: {
    documents?: AttachableDocumentOption[];
    limits: DocumentEmailLimits;
    locale: PortalLocale;
    /** For "Open this project's documents" (Documents filtered by the project). */
    projectId?: string;
    idPrefix?: string;
    selected?: string[];
    sensitiveOk?: string[];
    /** Already translated problem shown under the list (set by the parent on Review). */
    problem?: string;
    problemDocumentId?: string;
    disabled?: boolean;
    /** Invoice send form: receipts already inside the invoice PDF (one summary line). */
    receiptsInPdf?: number;
    onchange?: () => void;
  } = $props();

  const t = (key: DocumentEmailCopyKey, params: Record<string, string | number> = {}) =>
    documentEmailText(locale, key, params);

  const groupTitle: Record<EmailDocumentGroup, DocumentEmailCopyKey> = {
    report: 'groupReport',
    receipt: 'groupReceipt',
    other: 'groupOther',
  };

  const groups = $derived(groupedDocuments(documents));
  const totals = $derived(selectionTotals(documents, selected));
  const over = $derived(totals.bytes > limits.maxBytes || totals.count > limits.maxCount);
  const hasBilledDefaults = $derived(documents.some((document) => document.defaultSelected));
  const selectableCount = $derived(documents.filter((document) => document.selectable).length);
  const allChosen = $derived(selectableCount > 0 && totals.count >= selectableCount);
  const href = $derived(projectDocumentsHref(base, projectId || documents[0]?.projectId || '', locale));
  const ids = $derived({
    help: `${idPrefix}-attach-help`,
    meter: `${idPrefix}-attach-meter`,
    problem: `${idPrefix}-attach-problem`,
  });

  function changed(): void {
    onchange?.();
  }
  function toggle(id: string, checked: boolean): void {
    selected = checked
      ? orderedSelection(documents, [...selected, id])
      : selected.filter((item) => item !== id);
    if (!checked) sensitiveOk = sensitiveOk.filter((item) => item !== id);
    changed();
  }
  function confirm(id: string, checked: boolean): void {
    sensitiveOk = checked ? [...sensitiveOk.filter((item) => item !== id), id] : sensitiveOk.filter((item) => item !== id);
    changed();
  }
  function selectAll(): void {
    selected = selectAllThatFit(documents, selected, limits);
    changed();
  }
  function clear(): void {
    selected = [];
    sensitiveOk = [];
    changed();
  }
  const dateOf = (value: string | null) => (value ? value.slice(0, 10) : '');
  function meta(document: AttachableDocumentOption): string {
    const who = document.uploaderName
      ? t('uploadedBy', { name: document.uploaderName, date: dateOf(document.createdAt) })
      : dateOf(document.createdAt);
    const period =
      document.workDateFrom && document.workDateTo && document.workDateFrom !== document.workDateTo
        ? `${dateOf(document.workDateFrom)} – ${dateOf(document.workDateTo)}`
        : dateOf(document.workDateFrom);
    return [mediaTypeLabel(document.mediaType), formatBytes(document.byteLength, locale), period, who]
      .filter(Boolean)
      .join(' · ');
  }
</script>

<fieldset
  class="attach-picker"
  aria-describedby={`${ids.help} ${ids.meter}${problem ? ` ${ids.problem}` : ''}`}
  data-document-attach-picker
  {disabled}
>
  <legend class="attach-picker__legend">{t('attachLegend')}</legend>
  <p id={ids.help} class="attach-picker__help">{hasBilledDefaults ? `${t('attachHelp')} ${t('billedTickedHelp')}` : t('attachHelp')}</p>
  {#if receiptsInPdf > 0}
    <p class="attach-picker__help" data-document-attach-receipts-in-pdf={receiptsInPdf}>{t('receiptsInPdf', { count: receiptsInPdf })}</p>
  {/if}

  {#if !documents.length}
    <div class="attach-picker__empty" data-document-attach-empty>
      <p class="attach-picker__empty-title">{t('emptyTitle')}</p>
      <p class="attach-picker__help">{t('emptyHelp')}</p>
      <a class="secondary-button attach-picker__link" {href} data-document-attach-open-documents>{t('openDocuments')}</a>
    </div>
  {:else}
    <div class="attach-picker__toolbar">
      <button
        type="button"
        class="secondary-button"
        onclick={selectAll}
        disabled={disabled || !selectableCount || allChosen}
        data-document-attach-select-all>{t('selectAll')}</button
      >
      <button
        type="button"
        class="secondary-button"
        onclick={clear}
        disabled={disabled || !selected.length}
        data-document-attach-clear>{t('clearAll')}</button
      >
    </div>

    <div id={ids.meter} class="attach-picker__meter" class:attach-picker__meter--over={over} data-document-attach-meter>
      <meter
        min="0"
        max={limits.maxBytes}
        value={Math.min(totals.bytes, limits.maxBytes)}
        high={limits.maxBytes * 0.9}
        optimum={0}
        aria-label={t('meterLabel')}
      ></meter>
      <p aria-live="polite" data-document-attach-total={totals.bytes}>
        <span>{t('meter', { used: formatBytes(totals.bytes, locale), limit: formatBytes(limits.maxBytes, locale) })}</span>
        <span>· {totals.count ? t('chosenCount', { count: totals.count }) : t('noneChosen')}</span>
      </p>
      {#if over}
        <p class="attach-picker__warning" role="alert" data-document-attach-over>
          {totals.count > limits.maxCount
            ? t('tooMany', { max: limits.maxCount })
            : t('overLimit', { used: formatBytes(totals.bytes, locale), limit: formatBytes(limits.maxBytes, locale) })}
        </p>
      {/if}
    </div>

    {#each groups as entry (entry.group)}
      <div class="attach-picker__group" role="group" aria-labelledby={`${idPrefix}-attach-group-${entry.group}`}>
        <p id={`${idPrefix}-attach-group-${entry.group}`} class="attach-picker__group-title">{t(groupTitle[entry.group])}</p>
        <ul class="attach-picker__list">
          {#each entry.documents as document (document.id)}
            {@const checked = selected.includes(document.id)}
            {@const rowId = `${idPrefix}-attach-${document.id}`}
            {@const note = defaultNoteText(document, locale, checked)}
            <li
              class="attach-picker__row"
              class:attach-picker__row--blocked={!document.selectable}
              class:attach-picker__row--problem={problemDocumentId === document.id}
              data-document-attach-row={document.id}
              data-document-attach-block={document.block ?? undefined}
              data-document-attach-default={document.defaultSelected ? 'ticked' : undefined}
            >
              <label class="attach-picker__main" for={rowId}>
                <input
                  id={rowId}
                  type="checkbox"
                  {checked}
                  disabled={disabled || !document.selectable}
                  aria-describedby={`${rowId}-meta`}
                  onchange={(event) => toggle(document.id, event.currentTarget.checked)}
                  data-document-attach-check={document.id}
                />
                <span class="attach-picker__text">
                  <span class="attach-picker__name">{document.filename}</span>
                  <span id={`${rowId}-meta`} class="attach-picker__meta">
                    {meta(document)}{#if document.block}<span class="attach-picker__reason">{' '}· {blockText(locale, document.block)}</span>{/if}
                  </span>
                  {#if note}<span class="attach-picker__note" data-document-attach-note={document.defaultReason}>{note}</span>{/if}
                </span>
                {#if document.sensitive}<span class="attach-picker__badge">{t('sensitiveBadge')}</span>{/if}
              </label>
              {#if document.sensitive && checked}
                <label class="attach-picker__confirm" for={`${rowId}-ok`}>
                  <input
                    id={`${rowId}-ok`}
                    type="checkbox"
                    checked={sensitiveOk.includes(document.id)}
                    {disabled}
                    aria-invalid={problemDocumentId === document.id ? 'true' : undefined}
                    onchange={(event) => confirm(document.id, event.currentTarget.checked)}
                    data-document-attach-sensitive-ok={document.id}
                  />
                  <span>{t('sensitiveTick')}</span>
                </label>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
    {/each}

    <a class="attach-picker__more" {href} data-document-attach-open-documents>{t('openDocuments')}</a>
  {/if}

  {#if problem}
    <p id={ids.problem} class="attach-picker__warning" role="alert" data-document-attach-problem>{problem}</p>
  {/if}
</fieldset>

<style>
  .attach-picker {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .attach-picker p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .attach-picker__legend {
    padding: 0;
    font-weight: 600;
  }
  .attach-picker__help {
    color: var(--muted, #6b6a64);
    font-size: 0.9rem;
  }
  .attach-picker__empty {
    display: grid;
    gap: 0.4rem;
    justify-items: start;
    padding: 0.75rem;
    border: 1px dashed var(--line, #d8d6cf);
    border-radius: 0.6rem;
  }
  .attach-picker__empty-title {
    font-weight: 600;
  }
  .attach-picker__link,
  .attach-picker__toolbar button {
    min-height: 2.75rem;
  }
  .attach-picker__toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .attach-picker__meter {
    display: grid;
    gap: 0.25rem;
  }
  .attach-picker__meter meter {
    width: 100%;
    height: 0.6rem;
  }
  .attach-picker__meter p {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.3rem;
    font-size: 0.9rem;
  }
  .attach-picker__warning {
    color: var(--danger, #b42318);
    font-weight: 600;
  }
  .attach-picker__group {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .attach-picker__group-title {
    font-size: 0.85rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    color: var(--muted, #6b6a64);
  }
  .attach-picker__list {
    display: grid;
    gap: 0.35rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .attach-picker__row {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--line, #e7e5df);
    border-radius: 0.6rem;
    background: var(--ja-surface, #fff);
  }
  .attach-picker__row--blocked {
    opacity: 0.7;
  }
  .attach-picker__row--problem {
    border-color: var(--danger, #b42318);
  }
  .attach-picker__main,
  .attach-picker__confirm {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 2.75rem;
    min-width: 0;
    cursor: pointer;
  }
  .attach-picker__row--blocked .attach-picker__main {
    cursor: not-allowed;
  }
  .attach-picker__main input,
  .attach-picker__confirm input {
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
    margin: 0;
  }
  .attach-picker__main input:focus-visible,
  .attach-picker__confirm input:focus-visible,
  .attach-picker__more:focus-visible {
    outline: 2px solid var(--ja-focus, #2563eb);
    outline-offset: 2px;
  }
  .attach-picker__text {
    display: grid;
    flex: 1 1 auto;
    min-width: 0;
    line-height: 1.3;
  }
  .attach-picker__name {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .attach-picker__meta {
    color: var(--muted, #6b6a64);
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .attach-picker__reason {
    font-style: italic;
  }
  .attach-picker__note {
    color: var(--ja-success, #1f6f43);
    font-size: 0.85rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .attach-picker__badge {
    flex: none;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    background: var(--ja-warning-soft, #fef3c7);
    color: var(--ja-warning-text, #7a4a00);
    font-size: 0.8rem;
    font-weight: 700;
  }
  .attach-picker__confirm {
    padding-left: 1.85rem;
    font-size: 0.9rem;
  }
  .attach-picker__more {
    justify-self: start;
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
  }
  @media (max-width: 30rem) {
    .attach-picker__main {
      flex-wrap: wrap;
    }
    .attach-picker__badge {
      margin-left: 1.85rem;
    }
    .attach-picker__confirm {
      padding-left: 0;
    }
  }
</style>
