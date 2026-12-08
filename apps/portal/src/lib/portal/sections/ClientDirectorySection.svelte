<script lang="ts">
  import { beforeNavigate } from '$app/navigation';
  import { useViewPreferences } from '../ui/view-preferences.svelte';
  import { page } from '$app/stores';
  import { base } from '$app/paths';
  import RecordBrowser from '../ui/RecordBrowser.svelte';
  import {
    ProblemNotice,
    SectionCard,
    StatusBadge,
    formValidation,
    reportFormFieldErrors,
  } from '../ui';
  import { onMount, tick, untrack } from 'svelte';
  import { pendingWorkspaceTargetIds } from '../ui/workspace-navigation';
  import { normalizePortalLocale, portalText } from '$lib/portal-i18n';
  import { projectUxRound2Text } from '$lib/portal/project-ux-round2-copy';
  import { confirmDirtyForms, dirtyFormGuard } from '../dirty-form-guard';
  import { disclosure } from '../ui/disclosure';
  import {
    managementProblem,
    contactProblemMatches,
    retainedContactValue,
    retainedContactCheck,
  } from '../management-recovery';
  import type { PortalRow } from '../portal-data';
  import ClientWorkCalendar from './ClientWorkCalendar.svelte';
  import PermanentDeleteDialog from '../ui/PermanentDeleteDialog.svelte';
  import type { ClientCalendarEntry } from '../client-work-calendar';
  import type { ClientDirectoryPage } from '../client-directory';
  import { goto } from '$app/navigation';
  import { paymentMoney } from '../payment-money';
  import { documentLanguage } from '$lib/i18n/context';
  import { scaleCopy, scaleLocaleTag } from './scale-shell-copy';
  import ContactArchiveButton from '../invoice-actions/ContactArchiveButton.svelte';
  import ContactUndoToast from '../invoice-actions/ContactUndoToast.svelte';
  import ArchivedContactsList from '../invoice-actions/ArchivedContactsList.svelte';

  /**
   * An authorized directory projection. The route owns authorization and only
   * passes rows that the current principal may inspect; this component never
   * fetches a broader CRM projection or invents contact/site data.
   */
  export type ClientDirectoryProps = {
    clients: PortalRow[];
    contacts?: PortalRow[];
    projects?: PortalRow[];
    calendarEntries?: ClientCalendarEntry[];
    calendarMonth?: string;
    calendarLocale?: string;
    canViewWorkCalendar?: boolean;
    canManageContacts?: boolean;
    /** Owner only: permanent deletion of a client with all its projects. */
    canDeletePermanently?: boolean;
    form?: unknown;
    translate: (value: string) => string;
    controlledValue?: (domain: 'status', value: unknown) => string;
    /** Server-paged list (scale). Absent or mode 'focus' renders the full cards. */
    directory?: ClientDirectoryPage;
  };

  let {
    clients,
    contacts = [],
    projects = [],
    calendarEntries = [],
    calendarMonth = new Date().toISOString().slice(0, 7),
    calendarLocale = 'en-US',
    canViewWorkCalendar = false,
    canManageContacts = false,
    canDeletePermanently = false,
    form,
    translate,
    controlledValue,
    directory,
  }: ClientDirectoryProps = $props();
  const listMode = $derived(directory?.mode === 'list');

  let search = $state('');
  let addingForClientId = $state<string | null>(null);
  let editingContactId = $state<string | null>(null);
  let restoredClientId = $state('');
  const normalizedSearch = $derived(
    search
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/gu, '')
      .toLocaleLowerCase(calendarLocale),
  );
  const contactProblem = $derived(managementProblem(form));
  const problemLocale = $derived(normalizePortalLocale(calendarLocale));
  const ux = (
    key: Parameters<typeof projectUxRound2Text>[1],
    params?: Record<string, string | number>,
  ) => projectUxRound2Text(problemLocale, key, params);
  const failedClientId = $derived.by(() => {
    if (!canManageContacts || !contactProblem) return '';
    if (contactProblem.actionName === 'createClientContact')
      return String(contactProblem.values?.clientId ?? '');
    const contactId = contactProblem.values?.contactId;
    const contact = contacts.find((row) => value(row, 'id') === contactId);
    return contact ? value(contact, 'client_id', 'clientId') : '';
  });
  const requestedClientContext = $derived.by(() => {
    const requestedClient = clientForTarget($page.url.searchParams.get('client') ?? '');
    const requestedFocus = clientForTarget($page.url.searchParams.get('focus') ?? '');
    let requestedHash = '';
    try {
      requestedHash = clientForTarget(decodeURIComponent($page.url.hash.slice(1)));
    } catch {
      // A malformed fragment cannot broaden the authorized client projection.
    }
    return {
      action: $page.url.searchParams.get('action'),
      requestedClient,
      requestedFocus,
      requestedHash,
    };
  });
  const focusedClientId = $derived.by(() => {
    const { requestedClient, requestedFocus, requestedHash } = requestedClientContext;
    return failedClientId || requestedHash || requestedClient || requestedFocus || restoredClientId;
  });
  const focusedClientContext = $derived.by(() => {
    const { action, requestedClient, requestedFocus, requestedHash } = requestedClientContext;
    return Boolean(
      failedClientId ||
      requestedHash ||
      requestedFocus ||
      restoredClientId ||
      (requestedClient && action !== 'new-project'),
    );
  });
  onMount(() => {
    // Shared restoration keeps identifiers only. Resolve them against the
    // authorized projection before asking the pager to reveal the record.
    restoredClientId = pendingWorkspaceTargetIds().map(clientForTarget).find(Boolean) ?? '';
  });
  const contactRemedies = $derived({
    correct_fields: { label: portalText(problemLocale, 'problem.remedy.correctField') },
    add_billing_contact: {
      label: translate('Add contact'),
      ...(failedClientId ? { href: `#client-contacts-${failedClientId}` } : {}),
    },
    review_billing_contact: {
      label: translate('Billing contact'),
      ...(failedClientId ? { href: `#client-contacts-${failedClientId}` } : {}),
    },
    review_client_projects: {
      label: translate('Projects and sites'),
      ...(failedClientId ? { href: `#client-projects-${failedClientId}` } : {}),
    },
    review_updated_record: {
      label: portalText(problemLocale, 'problem.remedy.reviewUpdatedRecord'),
      href: `${base}/app/projects?view=clients`,
      reload: true,
    },
    contact_owner: { label: portalText(problemLocale, 'problem.remedy.contactOwner') },
  });
  $effect(() => {
    if (!canManageContacts || !contactProblem) return;
    const submitted = contactProblem.values;
    if (
      contactProblem.actionName === 'createClientContact' &&
      typeof submitted?.clientId === 'string'
    )
      addingForClientId = clients.some((client) => id(client) === submitted.clientId)
        ? submitted.clientId
        : null;
    if (
      contactProblem.actionName === 'updateClientContact' &&
      typeof submitted?.contactId === 'string'
    )
      editingContactId = contacts.some((contact) => value(contact, 'id') === submitted.contactId)
        ? submitted.contactId
        : null;
    void tick().then(() => {
      const action = contactProblem.actionName;
      const record = action === 'createClientContact' ? submitted?.clientId : submitted?.contactId;
      if (typeof record !== 'string') return;
      const formId =
        action === 'createClientContact'
          ? `client-contact-new-${record}`
          : `client-contact-edit-${record}`;
      const target = document.getElementById(formId);
      if (target instanceof HTMLFormElement)
        reportFormFieldErrors(target, contactProblem.fieldErrors);
    });
  });

  function value(row: PortalRow, ...keys: string[]): string {
    for (const key of keys) {
      const candidate = row[key];
      if (candidate !== null && candidate !== undefined && String(candidate).trim())
        return String(candidate);
    }
    return '';
  }

  function id(row: PortalRow): string {
    return value(row, 'id', 'client_id');
  }

  function clientForTarget(target: string): string {
    const client = clients.find((row) => {
      const clientId = id(row);
      return (
        target === clientId ||
        [
          `client-directory-client-${clientId}`,
          `client-contacts-${clientId}`,
          `client-contacts-section-${clientId}`,
          `client-projects-${clientId}`,
          `client-projects-section-${clientId}`,
          `client-contact-new-${clientId}`,
        ].includes(target)
      );
    });
    if (client) return id(client);
    const contact = contacts.find((row) => {
      const contactId = value(row, 'id');
      return (
        target === contactId ||
        [
          `client-contact-${contactId}`,
          `client-contact-edit-${contactId}`,
          `client-contact-delete-${contactId}`,
        ].includes(target)
      );
    });
    const clientId = contact ? value(contact, 'client_id', 'clientId') : '';
    return clients.some((row) => id(row) === clientId) ? clientId : '';
  }

  function clientName(row: PortalRow): string {
    return value(row, 'display_name', 'legal_name', 'name') || translate('Unnamed client');
  }

  function statusLabel(row: PortalRow): string {
    const status = value(row, 'status') || 'active';
    return controlledValue?.('status', status) || translate(status);
  }

  function projectStatusLabel(project: PortalRow): string {
    const status = value(project, 'status');
    return status
      ? controlledValue?.('status', status) || translate(status)
      : translate('Status unavailable');
  }

  function clientStatus(row: PortalRow): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
    switch (value(row, 'status')) {
      case 'active':
        return 'success';
      case 'archived':
        return 'neutral';
      case 'suspended':
        return 'warning';
      default:
        return 'neutral';
    }
  }

  function belongsTo(row: PortalRow, client: PortalRow): boolean {
    const clientId = id(client);
    if (!clientId) return false;
    return value(row, 'client_id', 'clientId') === clientId;
  }

  // R2 (plan 04 section 9.2): archived contacts stay as rows but leave every list and picker.
  let archivedToast = $state<{ id: string; name: string } | null>(null);
  function clientContacts(client: PortalRow): PortalRow[] {
    return contacts.filter((contact) => belongsTo(contact, client) && !contact.archived_at);
  }

  function archivedClientContacts(client: PortalRow): PortalRow[] {
    return contacts.filter((contact) => belongsTo(contact, client) && Boolean(contact.archived_at));
  }

  function clientProjects(client: PortalRow): PortalRow[] {
    return projects.filter((project) => belongsTo(project, client));
  }

  function clientWorkEntries(client: PortalRow): ClientCalendarEntry[] {
    const projectIds = new Set(clientProjects(client).map((project) => value(project, 'id')));
    const clientId = id(client);
    return calendarEntries.filter(
      (entry) => entry.client_id === clientId && projectIds.has(entry.project_id),
    );
  }

  function projectLabel(project: PortalRow): string {
    const number = value(project, 'project_number', 'projectNumber');
    const name = value(project, 'name', 'project_name');
    return [number, name].filter(Boolean).join(' · ') || translate('Authorized project');
  }

  function projectSite(project: PortalRow): string {
    return value(project, 'site_name', 'site', 'plant_site');
  }

  function matches(client: PortalRow): boolean {
    if (!normalizedSearch) return true;
    const related = [...clientContacts(client), ...clientProjects(client)];
    const haystack = [
      clientName(client),
      value(client, 'client_number', 'client_code', 'billing_email', 'billing_address'),
      ...related.flatMap((row) => [
        value(row, 'name', 'project_name', 'project_number', 'role', 'title'),
        value(
          row,
          'email',
          'phone',
          'company',
          'location',
          'notes',
          'site_name',
          'site',
          'plant_site',
        ),
      ]),
    ]
      .join(' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/gu, '')
      .toLowerCase();
    return haystack.includes(normalizedSearch);
  }

  const visibleClients = $derived(
    (clients ?? []).filter((client) =>
      focusedClientContext
        ? id(client) === focusedClientId || (Boolean(normalizedSearch) && matches(client))
        : matches(client),
    ),
  );
  let clientPage = $state<typeof visibleClients>([]);

  // The server-paged list keeps its search in ?find=; saved preferences only
  // apply to the focused (full card) view.
  if (untrack(() => directory?.mode) !== 'list') useViewPreferences({
    scope: 'client-directory',
    user: () => `${$page.data.user?.id ?? ''}:${$page.data.user?.role ?? ''}`,
    url: () => $page.url,
    defaults: { search: '' },
    query: { search: 'q' },
    get: () => ({ search }),
    set: (saved) => {
      search = saved.search;
    },
  });

  beforeNavigate((navigation) => {
    if (navigation.willUnload) return;
    if (
      !confirmDirtyForms(
        document.querySelector<HTMLElement>('[data-client-directory]'),
        translate('Discard unsaved changes?'),
      )
    ) {
      navigation.cancel();
      return;
    }
    const destination = navigation.to?.url;
    if (
      destination?.pathname === $page.url.pathname &&
      destination.searchParams.get('view') === 'clients' &&
      !destination.searchParams.has('focus') &&
      !destination.searchParams.has('client') &&
      !destination.searchParams.has('action') &&
      !destination.hash
    )
      restoredClientId = '';
  });

  function allClientsHref(): string {
    const url = new URL($page.url);
    url.search = '';
    url.searchParams.set('view', 'clients');
    url.searchParams.set('lang', problemLocale);
    if (search.trim()) url.searchParams.set('q', search.trim());
    url.hash = '';
    return `${url.pathname}${url.search}`;
  }

  function confirmContactFormTransition(): boolean {
    return confirmDirtyForms(
      document.querySelector<HTMLElement>('[data-client-directory]'),
      translate('Discard unsaved changes?'),
    );
  }

  function toggleNewContact(clientId: string): void {
    if (!confirmContactFormTransition()) return;
    addingForClientId = addingForClientId === clientId ? null : clientId;
    if (addingForClientId) editingContactId = null;
  }

  function toggleEditContact(contactId: string): void {
    if (!confirmContactFormTransition()) return;
    editingContactId = editingContactId === contactId ? null : contactId;
    if (editingContactId) addingForClientId = null;
  }

  function closeContactForm(formId: string, mode: 'new' | 'edit'): void {
    const form = document.getElementById(formId);
    if (
      !confirmDirtyForms(
        form instanceof HTMLElement ? form : null,
        translate('Discard unsaved changes?'),
      )
    )
      return;
    if (mode === 'new') addingForClientId = null;
    else editingContactId = null;
  }

  function isContactFlagEnabled(row: PortalRow, field: string): boolean {
    const candidate = row[field];
    return candidate === true || candidate === 1 || candidate === '1';
  }

  function mailto(email: string): string {
    return `mailto:${email.trim().replace(/[\r\n]/gu, '')}`;
  }

  function tel(phone: string): string {
    const compact = phone.replace(/[^0-9+*#;,]/gu, '');
    return compact ? `tel:${compact}` : `tel:${encodeURIComponent(phone)}`;
  }
  const sc = (key: Parameters<typeof scaleCopy>[1], params?: Record<string, string | number>) =>
    scaleCopy(problemLocale, key, params);
  const fmt = (value: number) => new Intl.NumberFormat(scaleLocaleTag[problemLocale]).format(value);
  let findValue = $state(untrack(() => directory?.find ?? ''));
  let findTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    // Follow the URL (Clear, back button) unless the person is typing.
    const next = directory?.find ?? '';
    untrack(() => {
      const active = document.activeElement as HTMLInputElement | null;
      if (active?.name !== 'find' && findValue !== next) findValue = next;
    });
  });
  function listHref(changes: Record<string, string | null>): string {
    const url = new URL($page.url);
    url.hash = '';
    for (const [key, next] of Object.entries(changes)) {
      if (next === null || next === '') url.searchParams.delete(key);
      else url.searchParams.set(key, next);
    }
    url.searchParams.set('view', 'clients');
    url.searchParams.set('lang', problemLocale);
    return `${url.pathname}${url.search}`;
  }
  function findChanged(next: string): void {
    findValue = next;
    clearTimeout(findTimer);
    findTimer = setTimeout(() => {
      void goto(listHref({ find: next.trim() || null, page: null }), {
        keepFocus: true,
        noScroll: true,
        replaceState: true,
      });
    }, 300);
  }
  function owedLabel(owed: Array<{ currency: string; minor: string }>): string {
    return owed
      .map((row) => paymentMoney(row.minor, row.currency, documentLanguage(problemLocale)))
      .join(' + ');
  }
  function projectsLabel(count: number): string {
    return count === 0
      ? sc('noOpenProjects')
      : count === 1
        ? sc('oneOpenProject')
        : sc('openProjects', { count: fmt(count) });
  }
</script>

<div
  id="client-directory"
  class="client-directory"
  data-client-directory
  data-workspace-target="client-directory"
  tabindex="-1"
>
  {#if listMode && directory}
    <header class="client-directory__header">
      <div>
        <h2>{translate('Clients')}</h2>
        <p class="client-directory__scope" data-client-scope>
          {sc('clientsScope', {
            status: directory.includeArchived ? sc('clientsWithArchived') : sc('clientsActive'),
            total: fmt(directory.total),
          })}
        </p>
      </div>
      {#if canManageContacts}
        <a
          class="primary-button client-directory__new"
          href={`${base}/app/projects?view=clients&action=new-client&lang=${encodeURIComponent(problemLocale)}`}
        >
          {translate('Create client')}
        </a>
      {/if}
    </header>
    <form
      id="client-directory-filters"
      class="client-directory__filter client-directory__finder"
      method="GET"
      action={`${base}/app/projects`}
      aria-label={translate('Filter clients')}
      data-sveltekit-keepfocus
      data-sveltekit-noscroll
    >
      <input type="hidden" name="view" value="clients" />
      <input type="hidden" name="lang" value={problemLocale} />
      {#if directory.includeArchived}<input type="hidden" name="includeArchived" value="1" />{/if}
      <label>
        <span>{sc('clientsFind')}</span>
        <input
          name="find"
          value={findValue}
          oninput={(event) => findChanged(event.currentTarget.value)}
          type="search"
          autocomplete="off"
          placeholder={sc('clientsFindHint')}
        />
      </label>
      <button type="submit" class="secondary-button">{sc('search')}</button>
      {#if directory.find}
        <a class="secondary-button" href={listHref({ find: null, page: null })}>{sc('clear')}</a>
      {/if}
    </form>
    <div id="client-directory-list" class="client-directory__list">
      <RecordBrowser
        rows={directory.rows}
        controlled
        {translate}
        label="Clients"
        filtersEnabled={false}
        showEmpty={false}
        server={{
          summary: directory.total
            ? sc('showing', {
                from: fmt((directory.page - 1) * directory.pageSize + 1),
                to: fmt(Math.min(directory.total, directory.page * directory.pageSize)),
                total: fmt(directory.total),
              })
            : sc('showingNone'),
          prevHref: directory.page > 1 ? listHref({ page: String(directory.page - 1) }) : undefined,
          nextHref:
            directory.page < directory.pages
              ? listHref({ page: String(directory.page + 1) })
              : undefined,
          prevLabel: sc('previous'),
          nextLabel: sc('next'),
        }}
      >
        {#snippet children(rows)}
          {#if rows.length === 0}
            <p class="client-directory__empty client-directory__empty--large" role="status">
              {directory.find ? ux('noClientMatches') : ux('noAuthorizedClients')}
            </p>
          {:else}
            <ul class="client-directory__rows" data-client-rows>
              {#each rows as row (row.id)}
                <li
                  id={`client-directory-client-${row.id}`}
                  class="client-row"
                  data-client-id={row.id}
                  data-workspace-target={`client-directory-client-${row.id}`}
                  tabindex="-1"
                >
                  <a
                    class="client-row__main"
                    data-client-open-page
                    href={`${base}/app/clients/${encodeURIComponent(row.id)}?lang=${encodeURIComponent(problemLocale)}`}
                  >
                    <strong>{row.name || translate('Unnamed client')}</strong>
                    <small
                      >{row.code || translate('No client number')}{#if row.primaryContact?.name}
                        {' '}· {row.primaryContact.name}{/if}</small
                    >
                  </a>
                  <a class="client-row__projects" href={`${base}/app/clients/${encodeURIComponent(row.id)}?lang=${problemLocale}&projectScope=open#client-projects-title`}>{projectsLabel(row.openProjects)}</a>
                  {#if row.owed}
                    <a href={`${base}/app/clients/${encodeURIComponent(row.id)}?lang=${problemLocale}&invoiceScope=outstanding#client-invoices-title`} class="client-row__owed" class:is-owed={row.owed.length > 0}
                      >{row.owed.length ? `${sc('owed')}: ${owedLabel(row.owed)}` : sc('nothingOwed')}</a
                    >
                  {/if}
                  {#if row.status !== 'active'}
                    <StatusBadge
                      variant={row.status === 'archived' ? 'neutral' : 'warning'}
                      text={controlledValue?.('status', row.status) || translate(row.status)}
                    />
                  {/if}
                  <a
                    class="client-row__contacts"
                    href={listHref({ client: row.id, find: null, page: null })}
                    >{sc('manageContacts')} · {fmt(row.contacts)}</a
                  >
                </li>
              {/each}
            </ul>
          {/if}
        {/snippet}
      </RecordBrowser>
    </div>
  {:else}
  <header class="client-directory__header">
    <div>
      <p class="client-directory__eyebrow">{translate('AUTHORIZED DIRECTORY')}</p>
      <h2>{translate('Clients')}</h2>
      <p>{translate('Authorized client contacts, sites and project context.')}</p>
    </div>
    <div>
      {#if canManageContacts}
        <a
          class="primary-button client-directory__create"
          href={`${base}/app/projects?view=clients&action=new-client&lang=${encodeURIComponent(problemLocale)}`}
        >
          {translate('Create client')}
        </a>
      {/if}
      <span class="client-directory__count" aria-live="polite"
        >{ux('showingClients', {
          shown: clientPage.length,
          total: visibleClients.length,
        })}</span
      >
    </div>
  </header>

  {#if focusedClientContext && focusedClientId}
    {@const focusedClient = clients.find((client) => id(client) === focusedClientId)}
    {#if focusedClient}
      <div class="client-directory__focus" role="status">
        <span>{ux('focusedClient', { name: clientName(focusedClient) })}</span>
        <a class="secondary-button" href={allClientsHref()}>{ux('allClients')}</a>
      </div>
    {/if}
  {/if}

  <form
    id="client-directory-filters"
    class="client-directory__filter"
    aria-label={translate('Filter clients')}
    onsubmit={(event) => event.preventDefault()}
  >
    <label>
      <span>{translate('Search clients')}</span>
      <input
        bind:value={search}
        type="search"
        autocomplete="off"
        placeholder={translate('Company, contact, phone or site')}
      />
    </label>
    {#if search}
      <button type="button" class="secondary-button" onclick={() => (search = '')}
        >{ux('clearClientSearch')}</button
      >
    {/if}
  </form>

  <div id="client-directory-list" class="client-directory__list">
    <RecordBrowser
      rows={visibleClients}
      bind:visible={clientPage}
      focusId={focusedClientId}
      {translate}
      label="Clients"
      filtersEnabled={false}
      showEmpty={false}
    />
    {#if visibleClients.length === 0}
      <p class="client-directory__empty client-directory__empty--large" role="status">
        {normalizedSearch ? ux('noClientMatches') : ux('noAuthorizedClients')}
      </p>
    {/if}
    {#each clientPage as client}
      {@const clientId = id(client)}
      {@const relatedContacts = clientContacts(client)}
      {@const relatedProjects = clientProjects(client)}
      {@const sites = [...new Set(relatedProjects.map(projectSite).filter(Boolean))]}
      <SectionCard
        title={clientName(client)}
        class="client-directory__card"
        id={`client-directory-client-${clientId}`}
        data-client-id={clientId || undefined}
        data-workspace-target={`client-directory-client-${clientId}`}
        tabindex="-1"
      >
        <div class="client-directory__identity">
          <div>
            <span class="client-directory__number"
              >{[value(client, 'client_code'), value(client, 'client_number')]
                .filter(Boolean)
                .join(' · ') || translate('No client number')}</span
            >
            {#if value(client, 'legal_name') && value(client, 'legal_name') !== clientName(client)}
              <span class="client-directory__legal">{value(client, 'legal_name')}</span>
            {/if}
          </div>
          <StatusBadge variant={clientStatus(client)} text={statusLabel(client)} />
        </div>

        <p class="client-directory__open">
          <a
            class="client-directory__action primary-button"
            data-client-open-page
            href={`${base}/app/clients/${encodeURIComponent(clientId)}?lang=${encodeURIComponent(problemLocale)}`}
            >{ux('openClientPage')}</a
          >
        </p>
        {#if canManageContacts}
          <div class="directory-actions">
            <a
              class="secondary-button"
              href={`${base}/app/projects?action=update-client&client=${encodeURIComponent(clientId)}&lang=${encodeURIComponent(problemLocale)}`}
              >{translate('Edit client')}</a
            >
            {#if value(client, 'status') === 'archived'}
              <details class="client-directory__restore" data-client-restore>
                <summary class="secondary-button">{translate('Restore client')}</summary>
                <form method="POST" action="?view=clients&/transitionClient">
                  <input type="hidden" name="clientId" value={clientId} />
                  <input type="hidden" name="version" value={value(client, 'version') || '1'} />
                  <input type="hidden" name="status" value="restore" />
                  <label
                    >{translate('Reason')}<input
                      name="reason"
                      maxlength="2000"
                      autocomplete="off"
                    /></label
                  >
                  <button type="submit" class="primary-button">{translate('Restore client')}</button>
                </form>
              </details>
            {:else}
              <a
                class="secondary-button"
                href={`${base}/app/projects?action=new-project&client=${encodeURIComponent(clientId)}&lang=${encodeURIComponent(problemLocale)}`}
                >{translate('New Project')}</a
              >
              <a
                class="secondary-button"
                href={`${base}/app/projects?lang=${encodeURIComponent(problemLocale)}#client-controls-${clientId}`}
                >{translate('Archive')}</a
              >
            {/if}
            {#if canDeletePermanently && clientId}
              <PermanentDeleteDialog
                kind="client"
                recordId={clientId}
                action="?view=clients&/deleteClient"
                {base}
                locale={problemLocale}
                compact
              />
            {/if}
          </div>
        {/if}
        <dl class="client-directory__facts">
          {#if value(client, 'billing_address')}
            <div>
              <dt>{translate('Address')}</dt>
              <dd>{value(client, 'billing_address')}</dd>
            </div>
          {/if}
          {#if value(client, 'billing_email')}
            <div>
              <dt>{translate('Billing contact')}</dt>
              <dd>
                <a href={mailto(value(client, 'billing_email'))}>{value(client, 'billing_email')}</a
                >
              </dd>
            </div>
          {/if}
          {#if value(client, 'currency')}
            <div>
              <dt>{translate('Currency')}</dt>
              <dd>{value(client, 'currency')}</dd>
            </div>
          {/if}
        </dl>

        <div class="client-directory__groups">
          <section
            id={`client-contacts-section-${clientId}`}
            aria-labelledby={`client-contacts-${clientId}`}
            data-workspace-target={`client-contacts-section-${clientId}`}
            tabindex="-1"
          >
            <div class="client-directory__group-heading">
              <h3 id={`client-contacts-${clientId}`}>{translate('Contacts')}</h3>
              {#if canManageContacts}
                <button
                  type="button"
                  class="client-directory__action primary-button"
                  aria-expanded={addingForClientId === clientId}
                  aria-controls={`client-contact-new-${clientId}`}
                  data-workspace-open={`client-contact-new-${clientId}`}
                  onclick={() => toggleNewContact(clientId)}>{translate('Add contact')}</button
                >
              {/if}
            </div>
            {#if canManageContacts && addingForClientId === clientId}
              <form
                id={`client-contact-new-${clientId}`}
                data-workspace-target={`client-contact-new-${clientId}`}
                tabindex="-1"
                method="POST"
                action={`?view=clients&client=${encodeURIComponent(clientId)}&/createClientContact`}
                class="client-directory__contact-form"
                use:formValidation
                use:dirtyFormGuard={{
                  initialDirty: Boolean(
                    contactProblemMatches(contactProblem, 'createClientContact', clientId),
                  ),
                }}
              >
                {#if contactProblemMatches(contactProblem, 'createClientContact', clientId) && contactProblem}
                  <ProblemNotice
                    problem={contactProblem}
                    locale={problemLocale}
                    remedyLinks={contactRemedies}
                  />
                {/if}
                <input type="hidden" name="clientId" value={clientId} />
                <label
                  ><span>{translate('Name')}</span><input
                    value={retainedContactValue(
                      contactProblem,
                      'createClientContact',
                      clientId,
                      'name',
                    )}
                    name="name"
                    autocomplete="name"
                    minlength="2"
                    maxlength="160"
                    required
                  /></label
                >
                <label
                  ><span>{translate('Email')}</span><input
                    value={retainedContactValue(
                      contactProblem,
                      'createClientContact',
                      clientId,
                      'email',
                    )}
                    name="email"
                    autocomplete="email"
                    maxlength="254"
                    type="email"
                  /></label
                >
                <label
                  ><span>{translate('Phone')}</span><input
                    value={retainedContactValue(
                      contactProblem,
                      'createClientContact',
                      clientId,
                      'phone',
                    )}
                    name="phone"
                    autocomplete="tel"
                    maxlength="60"
                  /></label
                >
                <label
                  ><span>{translate('Role')}</span><input
                    value={retainedContactValue(
                      contactProblem,
                      'createClientContact',
                      clientId,
                      'role',
                    )}
                    name="role"
                    autocomplete="organization-title"
                    maxlength="120"
                  /></label
                >
                <label
                  ><span>{translate('Company')}</span><input
                    value={retainedContactValue(
                      contactProblem,
                      'createClientContact',
                      clientId,
                      'company',
                    )}
                    name="company"
                    autocomplete="organization"
                    maxlength="200"
                  /></label
                >
                <label
                  ><span>{translate('Location')}</span><input
                    value={retainedContactValue(
                      contactProblem,
                      'createClientContact',
                      clientId,
                      'location',
                    )}
                    name="location"
                    autocomplete="address-line1"
                    maxlength="500"
                  /></label
                >
                <label
                  ><span>{translate('Contact type')}</span><select
                    name="contactType"
                    value={retainedContactValue(
                      contactProblem,
                      'createClientContact',
                      clientId,
                      'contactType',
                      'general',
                    )}
                  >
                    <option value="general">{translate('General')}</option>
                    <option value="onsite">{translate('Onsite')}</option>
                  </select></label
                >
                <label class="client-directory__notes-field"
                  ><span>{translate('Personal notes')}</span><textarea name="notes" maxlength="5000"
                    >{retainedContactValue(
                      contactProblem,
                      'createClientContact',
                      clientId,
                      'notes',
                    )}</textarea
                  ></label
                >
                <label class="client-directory__check"
                  ><input
                    name="isPrimary"
                    type="checkbox"
                    checked={retainedContactCheck(
                      contactProblem,
                      'createClientContact',
                      clientId,
                      'isPrimary',
                    )}
                  /><span>{translate('Primary contact')}</span></label
                >
                <label class="client-directory__check"
                  ><input
                    name="isBillingContact"
                    type="checkbox"
                    checked={retainedContactCheck(
                      contactProblem,
                      'createClientContact',
                      clientId,
                      'isBillingContact',
                    )}
                  /><span>{translate('Billing contact')}</span></label
                >
                <div class="client-directory__form-actions">
                  <button type="submit" class="client-directory__action primary-button"
                    >{translate('Save contact')}</button
                  >
                  <button
                    type="button"
                    class="client-directory__action client-directory__action--quiet secondary-button"
                    onclick={() => closeContactForm(`client-contact-new-${clientId}`, 'new')}
                    >{translate('Cancel')}</button
                  >
                </div>
              </form>
            {/if}
            <div class="client-directory__contact-list">
              {#each relatedContacts as contact}
                <article
                  id={`client-contact-${value(contact, 'id')}`}
                  class="client-directory__contact"
                  data-workspace-target={`client-contact-${value(contact, 'id')}`}
                  tabindex="-1"
                >
                  <strong>{value(contact, 'name') || translate('Unnamed contact')}</strong>
                  {#if isContactFlagEnabled(contact, 'is_primary') || isContactFlagEnabled(contact, 'is_billing_contact')}
                    <div
                      class="client-directory__contact-flags"
                      aria-label={translate('Contact purpose')}
                    >
                      {#if isContactFlagEnabled(contact, 'is_primary')}
                        <span>{ux('primaryContact')}</span>
                      {/if}
                      {#if isContactFlagEnabled(contact, 'is_billing_contact')}
                        <span>{ux('billingContact')}</span>
                      {/if}
                    </div>
                  {/if}
                  <span
                    >{value(contact, 'role') ||
                      translate('Contact')}{#if value(contact, 'contact_type') === 'onsite'}
                      {' '}· {translate('Onsite contact')}{/if}</span
                  >
                  {#if value(contact, 'company')}<span>{value(contact, 'company')}</span>{/if}
                  {#if value(contact, 'email')}
                    <a
                      href={mailto(value(contact, 'email'))}
                      aria-label={`${translate('Email')}: ${value(contact, 'name') || value(contact, 'email')}`}
                      >{value(contact, 'email')}</a
                    >
                  {:else}<span>{translate('No email')}</span>{/if}
                  {#if value(contact, 'phone')}<a
                      href={tel(value(contact, 'phone'))}
                      aria-label={`${translate('Phone')}: ${value(contact, 'name') || value(contact, 'phone')}`}
                      >{value(contact, 'phone')}</a
                    >{/if}
                  {#if value(contact, 'location')}<span>{value(contact, 'location')}</span>{/if}
                  {#if value(contact, 'notes')}
                    <p class="client-directory__contact-notes">{value(contact, 'notes')}</p>
                  {/if}
                  {#if canManageContacts}
                    {#if contactProblemMatches(contactProblem, 'deleteClientContact', value(contact, 'id')) && contactProblem}
                      <ProblemNotice
                        problem={contactProblem}
                        locale={problemLocale}
                        remedyLinks={contactRemedies}
                      />
                    {/if}
                    <div class="client-directory__contact-actions" data-contact-actions>
                      <button
                        type="button"
                        class="client-directory__action primary-button"
                        aria-expanded={editingContactId === value(contact, 'id')}
                        aria-controls={`client-contact-edit-${value(contact, 'id')}`}
                        data-workspace-open={`client-contact-edit-${value(contact, 'id')}`}
                        onclick={() => toggleEditContact(value(contact, 'id'))}
                        >{translate('Edit contact')}</button
                      >
                      <span
                        id={`client-contact-delete-${value(contact, 'id')}`}
                        class="client-directory__archive"
                        data-workspace-target={`client-contact-delete-${value(contact, 'id')}`}
                        tabindex="-1"
                      >
                        <ContactArchiveButton
                          contactId={value(contact, 'id')}
                          name={value(contact, 'name') || value(contact, 'email')}
                          locale={problemLocale}
                          onarchived={(archived) => (archivedToast = archived)}
                        />
                      </span>
                    </div>
                    {#if editingContactId === value(contact, 'id')}
                      <form
                        id={`client-contact-edit-${value(contact, 'id')}`}
                        data-workspace-target={`client-contact-edit-${value(contact, 'id')}`}
                        tabindex="-1"
                        method="POST"
                        action={`?view=clients&client=${encodeURIComponent(clientId)}&/updateClientContact`}
                        class="client-directory__contact-form"
                        use:formValidation
                        use:dirtyFormGuard={{
                          initialDirty: Boolean(
                            contactProblemMatches(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                            ),
                          ),
                        }}
                      >
                        {#if contactProblemMatches(contactProblem, 'updateClientContact', value(contact, 'id')) && contactProblem}
                          <ProblemNotice
                            problem={contactProblem}
                            locale={problemLocale}
                            remedyLinks={contactRemedies}
                          />
                        {/if}
                        <input type="hidden" name="contactId" value={value(contact, 'id')} />
                        <input type="hidden" name="isPrimaryPresent" value="yes" />
                        <input type="hidden" name="isBillingContactPresent" value="yes" />
                        <label
                          ><span>{translate('Name')}</span><input
                            name="name"
                            autocomplete="name"
                            minlength="2"
                            maxlength="160"
                            value={retainedContactValue(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                              'name',
                              value(contact, 'name'),
                            )}
                            required
                          /></label
                        >
                        <label
                          ><span>{translate('Email')}</span><input
                            name="email"
                            autocomplete="email"
                            maxlength="254"
                            type="email"
                            value={retainedContactValue(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                              'email',
                              value(contact, 'email'),
                            )}
                          /></label
                        >
                        <label
                          ><span>{translate('Phone')}</span><input
                            name="phone"
                            autocomplete="tel"
                            maxlength="60"
                            value={retainedContactValue(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                              'phone',
                              value(contact, 'phone'),
                            )}
                          /></label
                        >
                        <label
                          ><span>{translate('Role')}</span><input
                            name="role"
                            autocomplete="organization-title"
                            maxlength="120"
                            value={retainedContactValue(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                              'role',
                              value(contact, 'role'),
                            )}
                          /></label
                        >
                        <label
                          ><span>{translate('Company')}</span><input
                            name="company"
                            autocomplete="organization"
                            maxlength="200"
                            value={retainedContactValue(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                              'company',
                              value(contact, 'company'),
                            )}
                          /></label
                        >
                        <label
                          ><span>{translate('Location')}</span><input
                            name="location"
                            autocomplete="address-line1"
                            maxlength="500"
                            value={retainedContactValue(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                              'location',
                              value(contact, 'location'),
                            )}
                          /></label
                        >
                        <label
                          ><span>{translate('Contact type')}</span><select
                            name="contactType"
                            value={retainedContactValue(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                              'contactType',
                              value(contact, 'contact_type') || 'general',
                            )}
                          >
                            <option value="general">{translate('General')}</option>
                            <option value="onsite">{translate('Onsite')}</option>
                          </select></label
                        >
                        <label class="client-directory__notes-field"
                          ><span>{translate('Personal notes')}</span><textarea
                            name="notes"
                            maxlength="5000"
                            >{retainedContactValue(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                              'notes',
                              value(contact, 'notes'),
                            )}</textarea
                          ></label
                        >
                        <label class="client-directory__check"
                          ><input
                            name="isPrimary"
                            type="checkbox"
                            checked={retainedContactCheck(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                              'isPrimary',
                              Boolean(contact.is_primary),
                            )}
                          /><span>{translate('Primary contact')}</span></label
                        >
                        <label class="client-directory__check"
                          ><input
                            name="isBillingContact"
                            type="checkbox"
                            checked={retainedContactCheck(
                              contactProblem,
                              'updateClientContact',
                              value(contact, 'id'),
                              'isBillingContact',
                              Boolean(contact.is_billing_contact),
                            )}
                          /><span>{translate('Billing contact')}</span></label
                        >
                        <div class="client-directory__form-actions">
                          <button type="submit" class="client-directory__action primary-button"
                            >{translate('Update contact')}</button
                          >
                          <button
                            type="button"
                            class="client-directory__action client-directory__action--quiet secondary-button"
                            onclick={() =>
                              closeContactForm(
                                `client-contact-edit-${value(contact, 'id')}`,
                                'edit',
                              )}>{translate('Cancel')}</button
                          >
                        </div>
                      </form>
                    {/if}
                  {/if}
                </article>
              {:else}
                <p class="client-directory__empty">{translate('No contacts recorded.')}</p>
              {/each}
            </div>
            {#if canManageContacts}
              <ArchivedContactsList contacts={archivedClientContacts(client)} {clientId} locale={problemLocale} />
            {/if}
          </section>

          <section
            id={`client-projects-section-${clientId}`}
            aria-labelledby={`client-projects-${clientId}`}
            data-workspace-target={`client-projects-section-${clientId}`}
            tabindex="-1"
          >
            <div class="client-directory__group-heading">
              <h3 id={`client-projects-${clientId}`}>{translate('Projects and sites')}</h3>
              {#if relatedProjects.length > 0}
                <a
                  class="secondary-button"
                  data-client-scoped-project-register
                  aria-label={`${ux('clientProjectRegister')}: ${clientName(client)}`}
                  href={`${base}/app/projects?client=${encodeURIComponent(clientId)}&status=&lang=${encodeURIComponent(problemLocale)}`}
                  >{ux('clientProjectRegister')}</a
                >
              {/if}
            </div>
            <div class="client-directory__project-list">
              {#each relatedProjects as project}
                <article class="client-directory__project">
                  <a href={`${base}/app/projects/${encodeURIComponent(value(project, 'id'))}`}
                    ><strong>{projectLabel(project)}</strong></a
                  >
                  <span>{projectStatusLabel(project)}</span>
                  {#if projectSite(project)}<small>{projectSite(project)}</small>{/if}
                </article>
              {:else}
                <p class="client-directory__empty">
                  {ux('noClientProjects')}
                </p>
                {#if canManageContacts}
                  <a
                    class="secondary-button"
                    data-client-scoped-project-create
                    href={`${base}/app/projects?action=new-project&client=${encodeURIComponent(clientId)}&lang=${encodeURIComponent(problemLocale)}`}
                    >{ux('newProjectForClient')}</a
                  >
                {/if}
              {/each}
            </div>
            {#if sites.length > 0}
              <p class="client-directory__sites">
                <span>{translate('Sites / plants')}</span>
                {sites.join(' · ')}
              </p>
            {/if}
          </section>
        </div>
        {#if canViewWorkCalendar && relatedProjects.length > 0}
          <details use:disclosure class="client-directory__calendar-disclosure">
            <summary class="secondary-button">
              {ux('actualWorkCalendar', { count: relatedProjects.length })}
            </summary>
            <ClientWorkCalendar
              {clientId}
              entries={clientWorkEntries(client)}
              month={calendarMonth}
              locale={calendarLocale}
              {translate}
              {controlledValue}
            />
          </details>
        {/if}
      </SectionCard>
    {:else}
      <p class="client-directory__empty client-directory__empty--large">
        {translate('No authorized clients found.')}
      </p>
    {/each}
  </div>
  {/if}
  <ContactUndoToast bind:contact={archivedToast} locale={problemLocale} />
</div>

<style>
  .client-directory__new {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0.5rem 1.1rem;
    white-space: nowrap;
  }
  .client-directory__finder {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.6rem;
  }
  .client-directory__finder label {
    flex: 1 1 18rem;
    display: grid;
    gap: 0.3rem;
  }
  .client-directory__finder input {
    min-height: 44px;
  }
  .client-directory__finder > a {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }
  .client-directory__scope {
    margin: 0.25rem 0 0;
    font-weight: 600;
  }
  .client-directory__rows {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
    border: 1px solid #dfe3e8;
    border-radius: 10px;
    background: #fff;
  }
  .client-row {
    display: grid;
    grid-template-columns: minmax(12rem, 2fr) minmax(8rem, 1fr) minmax(9rem, 1.2fr) auto auto;
    gap: 0.75rem;
    align-items: center;
    padding: 0.4rem 0.75rem;
    min-height: 52px;
  }
  .client-row + .client-row {
    border-top: 1px solid #eceff2;
  }
  .client-row__main {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
    min-height: 44px;
    align-content: center;
    text-decoration: none;
    color: inherit;
  }
  .client-row__main strong {
    color: #183247;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .client-row__main small,
  .client-row__projects,
  .client-row__owed {
    color: #56574f;
    font-size: 0.88rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .client-row__owed {
    white-space: normal;
    overflow: visible;
    text-overflow: clip;
  }
  .client-row__owed.is-owed {
    color: #8a3b12;
    font-weight: 650;
  }
  .client-row__contacts {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    font-size: 0.88rem;
    white-space: nowrap;
  }
  @media (max-width: 720px) {
    .client-row {
      grid-template-columns: 1fr auto;
      gap: 0.1rem 0.75rem;
      padding: 0.5rem 0.75rem;
    }
    .client-row__main {
      grid-column: 1 / -1;
    }
  }

  .client-directory {
    display: grid;
    gap: 1rem;
  }

  .client-directory__header,
  .client-directory__identity,
  .client-directory__focus {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .client-directory__eyebrow {
    margin: 0 0 0.35rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    font-weight: 800;
    letter-spacing: 0.12em;
  }

  .client-directory h2,
  .client-directory h3 {
    margin: 0;
    color: var(--portal-ink, #20201d);
  }

  .client-directory__header p:last-child {
    margin: 0.35rem 0 0;
    color: var(--portal-muted, #67675f);
  }

  .client-directory__count {
    display: grid;
    min-width: 2.75rem;
    min-height: 2.75rem;
    place-items: center;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 999px;
    color: var(--portal-ink, #20201d);
    font-weight: 800;
  }

  .client-directory__create {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 5.5rem;
    max-width: 100%;
    padding: 1.3rem 2.5rem;
    border: 1px solid transparent;
    border-radius: 0.45rem;
    background: var(--ja-red, #a12c2a);
    color: var(--ja-white, #fff);
    font-size: 1.25rem;
    font-weight: 800;
    text-align: center;
    text-decoration: none;
    overflow-wrap: anywhere;
  }

  .client-directory__create:hover {
    background: var(--ja-red-dark, #8f1d14);
  }

  .client-directory__focus {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    padding: 0.75rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.6rem;
    background: var(--portal-wash, #f8f8f7);
    font-weight: 750;
  }

  .client-directory__focus a,
  .client-directory__filter button {
    display: inline-flex;
    min-height: var(--ja-target-min, 2.75rem);
    align-items: center;
    justify-content: center;
    padding: 0.45rem 0.7rem;
  }

  @media (min-width: 768px) {
    .client-directory__create {
      width: 20rem;
    }
  }

  .client-directory__filter {
    padding: 0.9rem 1rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.75rem;
    background: var(--portal-surface, #fff);
  }

  .client-directory__filter button {
    align-self: end;
  }

  .client-directory__focus a:focus-visible,
  .client-directory__filter button:focus-visible {
    outline: 3px solid var(--ja-focus-ring, #275dad);
    outline-offset: 2px;
  }

  .client-directory__filter label {
    display: grid;
    gap: 0.35rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    font-weight: 700;
  }

  .client-directory input {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    min-height: var(--ja-target-min, 2.75rem);
    border: 1px solid var(--ja-control-border, #67675f);
    border-radius: 0.5rem;
    padding: 0.55rem 0.7rem;
    background: var(--portal-surface, #fff);
    color: var(--portal-ink, #20201d);
    font: inherit;
  }

  .client-directory select,
  .client-directory textarea {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    min-height: var(--ja-target-min, 2.75rem);
    border: 1px solid var(--ja-control-border, #67675f);
    border-radius: 0.5rem;
    padding: 0.55rem 0.7rem;
    background: var(--portal-surface, #fff);
    color: var(--portal-ink, #20201d);
    font: inherit;
  }

  .client-directory textarea {
    min-height: 5rem;
    resize: vertical;
  }

  .client-directory input:focus-visible,
  .client-directory select:focus-visible,
  .client-directory textarea:focus-visible,
  .client-directory button:focus-visible,
  .client-directory a:focus-visible {
    outline: 3px solid color-mix(in srgb, var(--portal-accent, #53524c) 32%, transparent);
    outline-offset: 2px;
  }

  .client-directory__list {
    display: grid;
    gap: 1rem;
  }

  :global(.client-directory__card) {
    display: grid;
    gap: 1rem;
  }

  .client-directory__identity {
    align-items: center;
  }

  .client-directory__identity > div,
  .client-directory__contact,
  .client-directory__project {
    display: grid;
    gap: 0.2rem;
  }

  .client-directory__number,
  .client-directory__legal,
  .client-directory__contact span,
  .client-directory__project span,
  .client-directory__project small,
  .client-directory__empty,
  .client-directory__sites {
    color: var(--portal-muted, #63625b);
  }

  .client-directory__number {
    font-size: 0.8125rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .client-directory__legal {
    font-size: 0.82rem;
  }

  .client-directory__facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.75rem;
    margin: 0;
  }

  .client-directory__facts div {
    min-width: 0;
    padding: 0.7rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--portal-surface, #fff) 92%, var(--portal-wash, #f2f2f1));
  }

  .client-directory__facts dt {
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .client-directory__facts dd {
    margin: 0.2rem 0 0;
    overflow-wrap: anywhere;
    font-weight: 700;
  }

  .client-directory__groups {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
  }

  .client-directory__groups section {
    min-width: 0;
  }

  .client-directory h3 {
    margin-bottom: 0.55rem;
    font-size: 0.95rem;
  }

  .client-directory__group-heading,
  .client-directory__contact-actions,
  .client-directory__form-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem;
  }

  .client-directory__contact-actions {
    justify-content: flex-start;
    margin-top: 0.55rem;
    position: relative;
    z-index: 2;
  }

  .client-directory__archive {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .client-directory__action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: var(--ja-target-min, 2.75rem);
    border: 1px solid var(--ja-primary, #64625b);
    border-radius: 0.6rem;
    padding: 0.58rem 0.9rem;
    background: var(--ja-primary, #64625b);
    color: #fff;
    box-shadow: 0 0.3rem 0.8rem rgb(16 32 47 / 0.12);
    font: inherit;
    font-size: 0.8125rem;
    font-weight: 800;
    line-height: 1.1;
    cursor: pointer;
  }

  .client-directory__action--quiet {
    color: var(--ja-primary-hover, #51504a);
    background: var(--ja-surface, #fff);
    box-shadow: none;
  }

  .client-directory__contact-form {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
    margin: 0 0 0.75rem;
    padding: 0.75rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.55rem;
    background: var(--portal-surface, #fff);
  }

  .client-directory__contact-form label:not(.client-directory__check) {
    display: grid;
    gap: 0.3rem;
    color: var(--portal-muted, #63625b);
    font-size: 0.8125rem;
    font-weight: 800;
  }

  .client-directory__contact-form :global([data-ui='problem-notice']),
  .client-directory__contact-form :global([data-validation-summary]) {
    grid-column: 1 / -1;
  }

  .client-directory__notes-field {
    grid-column: 1 / -1;
  }

  .client-directory__contact-notes {
    margin: 0.25rem 0 0;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .client-directory__check {
    display: flex;
    min-height: var(--ja-target-min, 2.75rem);
    align-items: center;
    gap: 0.5rem;
    font-size: 0.82rem;
    font-weight: 750;
  }

  .client-directory__check input {
    width: 1.1rem;
    min-height: 1.1rem;
  }

  .client-directory__form-actions {
    grid-column: 1 / -1;
    justify-content: flex-start;
  }

  .client-directory__contact-list,
  .client-directory__project-list {
    display: grid;
    gap: 0.5rem;
  }

  .client-directory__contact-flags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .client-directory__contact-flags span {
    width: fit-content;
    padding: 0.2rem 0.45rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 999px;
    background: var(--portal-surface, #fff);
    color: var(--portal-ink, #20201d);
    font-size: 0.75rem;
    font-weight: 750;
  }

  .client-directory__calendar-disclosure {
    display: grid;
    gap: 0.65rem;
  }

  .client-directory__calendar-disclosure > summary {
    width: fit-content;
    min-height: var(--ja-target-min, 2.75rem);
    cursor: pointer;
  }

  .client-directory__facts a {
    color: inherit;
    overflow-wrap: anywhere;
  }

  .client-directory__contact,
  .client-directory__project {
    min-width: 0;
    padding: 0.7rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.5rem;
    background: var(--portal-wash, #f8f8f7);
  }

  .client-directory__contact a {
    display: inline-flex;
    min-height: var(--ja-target-min, 2.75rem);
    align-items: center;
    overflow-wrap: anywhere;
    color: var(--portal-accent, #53524c);
    font-size: 0.82rem;
    font-weight: 700;
  }

  .client-directory__sites {
    margin: 0.6rem 0 0;
    font-size: 0.82rem;
  }

  .client-directory__sites span {
    display: block;
    margin-bottom: 0.15rem;
    color: var(--portal-ink, #20201d);
    font-size: 0.8125rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .client-directory__empty {
    margin: 0;
    padding: 0.6rem;
    border: 1px dashed var(--portal-border, #dfdedc);
    font-size: 0.82rem;
  }

  .client-directory__empty--large {
    padding: 1.25rem;
    text-align: center;
  }

  @media (max-width: 640px) {
    .client-directory__header,
    .client-directory__identity {
      align-items: stretch;
      flex-direction: column;
    }

    .client-directory__count {
      width: fit-content;
    }

    .client-directory__groups,
    .client-directory__contact-form {
      grid-template-columns: 1fr;
    }

    .client-directory__contact-actions,
    .client-directory__archive,
    .client-directory__contact-actions button,
    .client-directory__form-actions,
    .client-directory__form-actions button {
      width: 100%;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .client-directory * {
      scroll-behavior: auto !important;
      transition-duration: 0.01ms !important;
      animation-duration: 0.01ms !important;
    }
  }
  .client-directory__restore {
    flex-basis: 100%;
  }
  .client-directory__restore summary {
    display: inline-flex;
    width: auto;
  }
  .client-directory__restore form {
    display: grid;
    gap: 0.5rem;
    max-width: 32rem;
    margin-top: 0.5rem;
  }
</style>
