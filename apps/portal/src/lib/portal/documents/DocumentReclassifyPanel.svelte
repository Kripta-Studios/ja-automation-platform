<script lang="ts">
  /**
   * "Change type" on the Documents list (owner decision 2026-12-08): the owner, finance or the
   * uploader re-types a committed document and sets its work date. Only the type and the work
   * period change; the server audits who, when and from → to.
   */
  import { page } from '$app/state';
  import ProblemNotice from '../ui/ProblemNotice.svelte';
  import type { ProblemData } from '../../problem/contract';
  import type { PortalLocale } from '../../portal-i18n';
  import type { DocumentClassificationData } from '../portal-data';
  import { documentKindText } from '../document-labels';
  import DocumentKindFields from './DocumentKindFields.svelte';
  import { documentKindCopy, type DocumentKindCopyKey } from './document-kind-copy';

  let {
    locale,
    view,
    form = null,
    remedyLinks = {},
    backHref,
    today,
  }: {
    locale: PortalLocale;
    view: DocumentClassificationData | null | undefined;
    form?: unknown;
    remedyLinks?: Readonly<Record<string, { label: string; href?: string; reload?: boolean }>>;
    backHref: string;
    today: string;
  } = $props();

  const c = (key: DocumentKindCopyKey, values: Record<string, string | number> = {}) =>
    documentKindCopy(locale, key, values);
  type Result = ProblemData & {
    success?: boolean;
    actionName?: string;
    messageKey?: string;
    values?: Record<string, unknown>;
  };
  const result = $derived(form as Result | null | undefined);
  // Post to the same Documents URL (keeps ?reclassify=<id>, page, filters): a bare
  // "?/reclassifyDocument" dropped the query, so the panel closed and neither "Type saved"
  // nor the refusal (e.g. the missing "I understand" tick) was shown next to the form.
  const actionHref = $derived.by(() => {
    const params = new URLSearchParams(page.url.search);
    for (const key of [...params.keys()]) if (key.startsWith('/')) params.delete(key);
    if (view?.id) params.set('reclassify', view.id);
    const query = params.toString();
    return `?${query ? `${query}&` : ''}/reclassifyDocument`;
  });
  const failed = $derived(
    result?.success === false && result.actionName === 'reclassifyDocument' ? result : null,
  );
  const saved = $derived(
    result?.success === true && result.messageKey === 'action.documents.reclassified',
  );
  const values = $derived.by((): Record<string, string> => {
    const raw = failed?.values;
    return raw && typeof raw === 'object'
      ? Object.fromEntries(
          Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        )
      : {};
  });
  // The hours linked are the uploader's: name them when the uploader is someone else.
  const uploader = $derived(view as (typeof view & { uploaderName?: string; uploaderIsYou?: boolean }) | null | undefined);
  const linkTimeLabel = $derived(
    !uploader || uploader.uploaderIsYou !== false
      ? ''
      : uploader.uploaderName
        ? c('linkTimeOf', { name: uploader.uploaderName })
        : c('linkTimeUploader'),
  );
  const linkedDates = $derived(
    (view?.linkedExpenses ?? []).map((expense) => expense.spentOn).join(', '),
  );
</script>

<div class="detail-card doc-reclassify" data-document-reclassify>
  {#if view}
    <h3>{c('changeTypeTitle', { file: view.filename })}</h3>
    <p class="form-help">{c('current', { type: documentKindText(view.artifactType, locale) })}</p>
    {#if saved}
      <p class="doc-reclassify-saved" role="status">
        {c('saved', { type: documentKindText(view.artifactType, locale) })}
      </p>
    {/if}
    {#if view.canReclassify}
      <p class="form-help">{c('changeTypeHelp')}</p>
      {#if failed}<ProblemNotice problem={failed} {remedyLinks} />{/if}
      {#key `${view.id}:${view.version}`}
        <form method="POST" action={actionHref} class="doc-reclassify-form">
          <input type="hidden" name="documentId" value={view.id} />
          <input type="hidden" name="version" value={view.version} />
          <div class="doc-reclassify-fields">
            <DocumentKindFields
              {locale}
              {today}
              idPrefix="doc-reclassify"
              initialKind={values.documentKind ?? view.kind}
              initialOtherLabel={values.artifactType ?? view.otherLabel}
              initialFrom={values.workDateFrom ?? view.workDateFrom ?? ''}
              initialTo={values.workDateTo ?? view.workDateTo ?? ''}
              initialMode={values.workDateMode ?? ''}
              {linkTimeLabel}
            />
          </div>
          {#if view.linkedExpenses.length}
            <div class="doc-reclassify-warning" role="note" data-document-linked-expense>
              <p>{c('linkedExpenseWarning', { count: view.linkedExpenses.length, dates: linkedDates })}</p>
              <label class="doc-reclassify-confirm">
                <input type="checkbox" name="confirmLinkedExpense" value="on" />
                <span>{c('confirmLinkedExpense')}</span>
              </label>
            </div>
          {/if}
          <label class="doc-reclassify-reason" for="doc-reclassify-reason">
            <span>{c('reason')}</span>
            <input id="doc-reclassify-reason" name="reason" maxlength="500" value={values.reason ?? ''} />
          </label>
          <div class="form-actions">
            <button type="submit">{c('save')}</button>
            <a class="secondary-button" href={backHref}>{c('cancel')}</a>
          </div>
        </form>
      {/key}
    {:else}
      <p class="form-help" role="note">{c(`blocked_${view.blockedReason ?? 'not_yours'}`)}</p>
      <a class="secondary-button" href={backHref}>{c('cancel')}</a>
    {/if}
  {:else}
    <p role="note">{c('unavailable')}</p>
    <a class="secondary-button" href={backHref}>{c('cancel')}</a>
  {/if}
</div>

<style>
  .doc-reclassify-form {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }
  .doc-reclassify-fields {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.85rem;
  }
  .doc-reclassify-fields :global(select),
  .doc-reclassify-fields :global(input:not([type='radio']):not([type='checkbox'])),
  .doc-reclassify-reason input {
    width: 100%;
    min-height: 44px;
    box-sizing: border-box;
  }
  .doc-reclassify-reason {
    display: grid;
    gap: 0.25rem;
  }
  .doc-reclassify-warning {
    border-inline-start: 4px solid var(--warning, #b45309);
    padding: 0.5rem 0.75rem;
    background: var(--warning-surface, rgb(180 83 9 / 0.08));
    border-radius: 0.25rem;
  }
  .doc-reclassify-warning p {
    margin: 0 0 0.5rem;
  }
  .doc-reclassify-confirm {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
  }
  .doc-reclassify-confirm input {
    width: 1.25rem;
    height: 1.25rem;
    margin: 0;
  }
  .doc-reclassify-saved {
    font-weight: 600;
  }
  .form-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
