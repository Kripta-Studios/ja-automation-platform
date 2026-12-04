<script lang="ts">
  /**
   * R5 project action row (plan 10, 8.2): one row of links under the project title, on every
   * tab. Each button opens a screen that already exists; the server still decides access.
   * Roles: owner, back office and project manager review; owner, finance and back office
   * bill; owner and back office see "Missing" and send messages. A count of 0 hides the
   * number, not the button. Phone: the row wraps into large buttons (no sideways scroll).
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
</script>

{#if reviewer || biller}
  <nav class="par no-print" aria-label={h('actionRow')} data-project-action-row>
    {#if reviewer}
      <a class="par-btn" href={tabHref('hours')} data-act="hours"
        >{label(h('actReviewHours'), hoursCount)}</a
      >
      <a class="par-btn" href={tabHref('expenses')} data-act="expenses"
        >{label(h('actReviewExpenses'), expensesCount)}</a
      >
    {/if}
    {#if biller}
      <a class="par-btn" href={tabHref('team')} data-act="terms">{h('actTerms')}</a>
      <a class="par-btn" href={tabHref('settings', '&group=billing')} data-act="billing"
        >{h('actBillingSetup')}</a
      >
      <a class="par-btn" href={newInvoiceHref} data-act="invoice"
        >{h('actNewInvoice')}</a
      >
    {/if}
    {#if messenger}
      <a
        class="par-btn"
        href={`${base}/app/time?view=missing&project=${encodeURIComponent(projectId)}&lang=${locale}`}
        data-act="missing">{h('actMissing')}</a
      >
      {#if people.length}
        <button type="button" class="par-btn" onclick={() => (messageOpen = true)} data-act="message"
          >{h('actMessage')}</button
        >
      {/if}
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
  @media (max-width: 480px) {
    .par-btn {
      flex: 1 1 calc(50% - 0.5rem);
      white-space: normal;
      text-align: center;
    }
  }
</style>
