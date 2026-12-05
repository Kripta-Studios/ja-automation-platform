<script lang="ts">
  /**
   * Open point 22: the records a project manager approved, one line each
   * ("Mon, Dec 1 · Izac Andrade · 8:00 h · P-0042 Al Jomaih"). With `base` every line links to
   * its record; inside another link (the inbox row) the lines are plain text.
   */
  import {
    pmApprovalLine,
    pmApprovalWord,
    type PmApprovalNoticeView,
  } from '../../notifications/pm-approval-copy';

  let {
    notice,
    locale = 'en',
    base = null,
    max = 0,
    moreHref = null,
  }: {
    notice: PmApprovalNoticeView;
    locale?: string;
    /** Set to link each line to its record. */
    base?: string | null;
    /** 0 shows every record. */
    max?: number;
    moreHref?: string | null;
  } = $props();
  const shown = $derived(max > 0 ? notice.records.slice(0, max) : notice.records);
  const hidden = $derived(notice.records.length - shown.length);
  const lang = $derived(locale === 'es' || locale === 'pt' ? locale : 'en');
</script>

<ul class="pm-approval-lines" data-pm-approval-lines>
  {#each shown as record (`${record.type}:${record.id}`)}
    <li data-pm-approval-record={record.id}>
      {#if base !== null}
        <a href={`${base}${record.target}?lang=${lang}`}>{pmApprovalLine(locale, record)}</a>
      {:else}
        {pmApprovalLine(locale, record)}
      {/if}
    </li>
  {/each}
  {#if hidden > 0}
    <li class="pm-approval-more">
      {#if moreHref}<a href={moreHref}>{pmApprovalWord(locale, 'more', { count: hidden })}</a
        >{:else}{pmApprovalWord(locale, 'more', { count: hidden })}{/if}
    </li>
  {/if}
</ul>

<style>
  .pm-approval-lines {
    display: grid;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
    min-width: 0;
  }
  .pm-approval-lines li {
    overflow-wrap: anywhere;
  }
  .pm-approval-lines a {
    display: inline-flex;
    align-items: center;
    min-height: 32px;
  }
  .pm-approval-more {
    color: var(--portal-muted, #5b6670);
  }
</style>
