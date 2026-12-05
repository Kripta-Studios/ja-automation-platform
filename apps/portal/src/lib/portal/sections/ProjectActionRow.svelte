<script lang="ts">
  /**
   * R5 project action row (plan 10, 8.2): one row of links under the project title, on every
   * tab. Each button opens a screen that already exists; the server still decides access.
   * Roles: owner, back office and project manager review; owner, finance and back office
   * bill; owner and back office see "Missing" and send messages. A count of 0 hides the
   * number, not the button. Phone (below 768 px): five large buttons on two lines, the rest
 * under "More" (no sideways scroll). 768 px and wider: one line, every button.
   */
  import { base } from '$app/paths';
  import { hubText, type ProjectHubCopyKey } from '../project-hub-copy';
  import WorkerMessageSheet from './WorkerMessageSheet.svelte';

  let {
    projectId,
    role,
    backOffice = false,
    locale = 'en',
    hoursCount = 0,
    expensesCount = 0,
    missingCount = 0,
    people = [],
    newInvoiceHref,
    tabHref,
  }: {
    projectId: string;
    role: string;
    backOffice?: boolean;
    locale?: string;
    hoursCount?: number;
    expensesCount?: number;
    missingCount?: number;
    people?: Array<{ id: string; name: string }>;
    /** The project's existing "New invoice" target (quick invoice, or billing setup first). */
    newInvoiceHref: string;
    tabHref: (tab: 'team' | 'hours' | 'expenses' | 'invoices' | 'settings', extra?: string) => string;
  } = $props();
  const h = (key: ProjectHubCopyKey, params: Record<string, string | number> = {}) =>
    hubText(locale, key, params);
  const owner = $derived(role === 'owner_admin');
  const finance = $derived(role === 'finance_admin');
  const reviewer = $derived(owner || backOffice || role === 'project_manager');
  const biller = $derived(owner || finance);
  const messenger = $derived(owner || backOffice);
  const label = (text: string, count: number) => (count > 0 ? `${text} (${count})` : text);
  let messageOpen = $state(false);
  /** Phones (below 768 px) show this many buttons; the rest sit under "More". */
  const PHONE_VISIBLE = 5;
  type Action = { act: string; label: string; href?: string; onclick?: () => void };
  const actions = $derived.by((): Action[] => [
    ...(reviewer
      ? [
          { act: 'hours', label: label(h('actReviewHours'), hoursCount), href: tabHref('hours') },
          {
            act: 'expenses',
            label: label(h('actReviewExpenses'), expensesCount),
            href: tabHref('expenses'),
          },
        ]
      : []),
    ...(biller
      ? [
          { act: 'terms', label: h('actTerms'), href: tabHref('team') },
          {
            act: 'billing',
            label: h('actBillingSetup'),
            href: tabHref('settings', '&group=billing'),
          },
          { act: 'invoice', label: h('actNewInvoice'), href: newInvoiceHref },
        ]
      : []),
    ...(messenger
      ? [
          {
            act: 'missing',
            label: label(h('actMissing'), missingCount),
            href: `${base}/app/time?view=missing&project=${encodeURIComponent(projectId)}&lang=${locale}`,
          },
          ...(people.length
            ? [{ act: 'message', label: h('actMessage'), onclick: () => (messageOpen = true) }]
            : []),
        ]
      : []),
  ]);
</script>

{#snippet action(item: Action)}
  {#if item.href}
    <a class="par-btn" href={item.href} data-act={item.act}>{item.label}</a>
  {:else}
    <button type="button" class="par-btn" onclick={item.onclick} data-act={item.act}
      >{item.label}</button
    >
  {/if}
{/snippet}

{#if actions.length}
  <nav class="par no-print" aria-label={h('actionRow')} data-project-action-row>
    {#each actions as item, index (item.act)}
      <span class="par-item" class:par-extra={index >= PHONE_VISIBLE}>{@render action(item)}</span>
    {/each}
    {#if actions.length > PHONE_VISIBLE}
      <details class="par-more" data-act="more">
        <summary class="par-btn">{h('actMore')}</summary>
        <div class="par-more-list">
          {#each actions.slice(PHONE_VISIBLE) as item (item.act)}{@render action(item)}{/each}
        </div>
      </details>
    {/if}
  </nav>
{/if}

{#if messageOpen}
  <WorkerMessageSheet
    recipients={people.slice(0, 50)}
    projects={[]}
    {projectId}
    topic="other"
    {locale}
    onclose={() => (messageOpen = false)}
  />
{/if}

<style>
  .par {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0 0 1rem;
    min-width: 0;
  }
  .par-item {
    display: contents;
  }
  .par-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0.4rem 0.9rem;
    border: 1px solid var(--portal-border, #d6dce1);
    border-radius: 0.5rem;
    background: var(--portal-surface, #fff);
    color: inherit;
    font: inherit;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    white-space: nowrap;
  }
  .par-more {
    display: none;
    position: relative;
  }
  .par-more > summary {
    list-style: none;
  }
  .par-more > summary::-webkit-details-marker {
    display: none;
  }
  .par-more-list {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }
  @media (max-width: 767.98px) {
    .par-item.par-extra {
      display: none;
    }
    .par-more {
      display: block;
      flex: 1 1 calc(50% - 0.5rem);
    }
    .par-more[open] {
      flex-basis: 100%;
    }
    .par-btn {
      flex: 1 1 calc(50% - 0.5rem);
      white-space: normal;
      text-align: center;
    }
    .par-more > summary,
    .par-more-list > .par-btn {
      width: 100%;
      box-sizing: border-box;
    }
  }
</style>
