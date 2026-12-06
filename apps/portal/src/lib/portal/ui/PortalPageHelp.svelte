<script lang="ts">
  import type { PortalLocale } from '$lib/portal-i18n';

  let {
    base,
    locale,
    path,
    view,
    tab,
    role,
    profile,
    crewChief,
    backOffice,
  }: {
    base: string;
    locale: PortalLocale;
    path: string;
    view: string | null;
    tab: string | null;
    role?: string;
    profile?: string;
    crewChief: boolean;
    backOffice: boolean;
  } = $props();

  const copy = {
    en: { open: 'Help for this page', guide: 'Open task guide', all: 'Open Help' },
    es: { open: 'Ayuda para esta página', guide: 'Abrir la guía de la tarea', all: 'Abrir Ayuda' },
    pt: { open: 'Ajuda para esta página', guide: 'Abrir o guia da tarefa', all: 'Abrir Ajuda' },
  };
  const section = $derived(path.split('/')[0] || 'today');
  const sections: Record<string, string> = {
    today: 'navigation',
    time: 'time',
    expenses: 'expenses',
    finance: 'economics',
    billing: 'billing',
    manage: 'teamDirectory',
    crew: 'crew',
    reports: 'reports',
    approvals: 'approvals',
    projects: 'projects',
    clients: 'officesContacts',
    planning: 'planning',
    documents: 'documents',
    pay: 'pay',
    notifications: 'notifications',
    profile: 'profile',
    audit: 'audit',
    supplier: 'supplier',
    accounting: 'accounting',
    ledger: 'cash',
  };
  const candidates = $derived.by(() => {
    const defaults = [sections[section], 'navigation'];
    if (section === 'finance') {
      if (path === 'finance/ready') return ['invoiceFromProject', 'billing', ...defaults];
      if (view === 'payments') return ['cash', ...defaults];
      if (view === 'overview') return ['profit', ...defaults];
    }
    if (section === 'billing') {
      if (path.startsWith('billing/invoices/')) return ['fixInvoice', ...defaults];
      if (view === 'payments' || view === 'ledger') return ['cash', ...defaults];
    }
    if (section === 'projects') {
      if (view === 'team') return ['teamDirectory', ...defaults];
      if (view === 'clients') return ['officesContacts', ...defaults];
      if (tab === 'hours') return ['projectHours', ...defaults];
    }
    if (section === 'supplier' && path === 'supplier') return ['supplier-team', ...defaults];
    if (section === 'time' && view === 'missing') return ['messagesMissing', ...defaults];
    if (profile) return ['supplier-' + section, ...defaults];
    if (section === 'time' && role === 'finance_admin') return ['fixRecords', ...defaults];
    return defaults;
  });
  const helpHref = $derived(base + '/app/help?lang=' + locale);
  const popupId = $props.id();
  type Topic = { id: string; title: string; body: string };
  let topic = $state<Promise<Topic | undefined>>();
  function load() {
    // Load the existing role-filtered manual only when the person asks for it.
    topic ??= import('../help-workflows').then(({ helpWorkflows }) => {
      const guides = helpWorkflows(role ?? 'worker', profile, locale, { crewChief, backOffice });
      for (const id of candidates) {
        const match = guides.find((guide) => guide.id === id);
        if (match) return match;
      }
    });
  }
</script>

{#if sections[section]}
  <button
    type="button"
    class="page-help-button"
    popovertarget={popupId}
    aria-label={copy[locale].open}
    title={copy[locale].open}
    data-page-help
  >
    <svg
      viewBox="0 0 24 24"
      width="21"
      height="21"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9a2.45 2.45 0 0 1 4.8.65c0 1.65-2.4 1.96-2.4 3.6M12 16.25h.01" />
    </svg>
  </button>
  <section
    id={popupId}
    class="portal-page-guide"
    popover="auto"
    aria-label={copy[locale].open}
    ontoggle={(event) => {
      if (event.newState === 'open') load();
    }}
  >
    {#await topic}
      <a href={helpHref}>{copy[locale].all}</a>
    {:then guide}
      {#if guide}
        <h2>{guide.title}</h2>
        <p>{guide.body}</p>
        <a href={helpHref + '#guide-' + guide.id}>{copy[locale].guide}</a>
      {:else}
        <a href={helpHref}>{copy[locale].all}</a>
      {/if}
    {:catch}
      <a href={helpHref}>{copy[locale].all}</a>
    {/await}
  </section>
{/if}

<style>
  .page-help-button {
    display: inline-grid;
    place-items: center;
    flex: 0 0 auto;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .portal-page-guide {
    position: fixed;
    inset: 4.5rem 1rem auto auto;
    margin: 0;
    padding: 1rem;
    width: min(28rem, calc(100vw - 2rem));
    max-height: 65dvh;
    overflow-y: auto;
    box-sizing: border-box;
    border: 1px solid var(--ja-control-border, #ccc);
    border-radius: 0.65rem;
    background: var(--ja-white, white);
    color: var(--ja-ink, #202020);
    box-shadow: 0 6px 24px #0002;
    text-align: start;
  }
  .portal-page-guide h2 {
    font-size: 1.1rem;
    margin: 0;
  }
  .portal-page-guide p {
    margin: 0.65rem 0;
    line-height: 1.5;
  }
  .portal-page-guide a {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    text-decoration: underline;
  }
</style>
