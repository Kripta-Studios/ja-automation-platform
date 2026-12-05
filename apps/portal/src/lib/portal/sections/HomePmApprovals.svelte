<script lang="ts">
  /**
   * Open point 22 (plan 10, 3.1): on the owner's Home, the unread approvals project managers
   * made, one card per batch. "Open" opens the notice (it is then read) with every record.
   */
  import { page } from '$app/state';
  import {
    pmApprovalTitle,
    pmApprovalWord,
    type PmApprovalNoticeView,
  } from '../../notifications/pm-approval-copy';
  import PmApprovalLines from './PmApprovalLines.svelte';

  let { base, locale = 'en' }: { base: string; locale?: string } = $props();
  type Row = { id: string; createdAt: string; notice: PmApprovalNoticeView | null };
  const rows = $derived(
    ((page.data as { pmApprovals?: Row[] }).pmApprovals ?? []).filter(
      (row): row is Row & { notice: PmApprovalNoticeView } => Boolean(row.notice),
    ),
  );
  const lang = $derived(locale === 'es' || locale === 'pt' ? locale : 'en');
  const detailHref = (row: Row) =>
    `${base}/app/notifications/${encodeURIComponent(row.id)}?lang=${lang}`;
</script>

{#if rows.length}
  <section
    class="home-pm-approvals"
    aria-labelledby="home-pm-approvals-title"
    data-home-pm-approvals
  >
    <h2 id="home-pm-approvals-title">{pmApprovalWord(locale, 'homeTitle')}</h2>
    {#each rows as row (row.id)}
      <article class="home-pm-approval" data-home-pm-approval={row.id}>
        <strong>{pmApprovalTitle(locale, row.notice)}</strong>
        <PmApprovalLines notice={row.notice} {locale} {base} max={3} moreHref={detailHref(row)} />
        <a class="home-pm-approval-open" href={detailHref(row)}>{pmApprovalWord(locale, 'open')}</a>
      </article>
    {/each}
  </section>
{/if}

<style>
  .home-pm-approvals {
    display: grid;
    gap: 0.75rem;
    margin: 0 0 1rem;
  }
  .home-pm-approvals h2 {
    margin: 0;
    font-size: 1rem;
  }
  .home-pm-approval {
    display: grid;
    gap: 0.5rem;
    padding: 0.9rem 1rem;
    border-radius: 0.75rem;
    border: 1px solid var(--portal-border, #d6dce1);
    background: var(--portal-surface, #fff);
    min-width: 0;
  }
  .home-pm-approval-open {
    justify-self: start;
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0.4rem 1rem;
    border-radius: 0.5rem;
    border: 1px solid var(--portal-border, #d6dce1);
    font-weight: 600;
    text-decoration: none;
    color: inherit;
  }
</style>
