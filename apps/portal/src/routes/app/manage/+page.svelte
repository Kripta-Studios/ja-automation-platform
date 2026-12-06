<script lang="ts">
  import ArchivedProjectHistory from '$lib/portal/ui/ArchivedProjectHistory.svelte';
  import { page } from '$app/stores';
  import DirectionIcon from '$lib/portal/ui/DirectionIcon.svelte';
  import DecimalHoursInput from '$lib/portal/ui/DecimalHoursInput.svelte';
  import RecordBrowser from '$lib/portal/ui/RecordBrowser.svelte';
  import { localeDecimalHoursFromMinutes } from '$lib/portal/minute-hours';
  import { base } from '$app/paths';
  import { portalText, normalizePortalLocale } from '$lib/portal-i18n';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import { formatPortalMoney } from '$lib/i18n/format';
  import { SectionCard, StatusBadge, formValidation } from '$lib/portal/ui';
  import ProblemNotice from '$lib/portal/ui/ProblemNotice.svelte';
  import { reportFormFieldErrors } from '$lib/portal/ui/form-validation';
  import type { ProblemData } from '$lib/problem/contract';
  import { onMount, tick } from 'svelte';
  let { data, form } = $props();
  let search = $state('');
  /** Imported placeholders ("None", "N/A", "-") are not names (A7). */
  const meaningful = (value: unknown): string => {
    const text = String(value ?? '').trim();
    return /^(?:none|null|n\/?a|-+|—)$/iu.test(text) ? '' : text;
  };
  const t = (text: string, params?: Record<string, string | number>) =>
    portalText(normalizePortalLocale(data.locale), text, params);
  /** Z3: "1 record" / "5 records". */
  const domainTotal = (domain: { counts: ReadonlyArray<{ count: number }> }) =>
    domain.counts.reduce((sum, value) => sum + value.count, 0);
  const sourceLabels: Readonly<Record<string, string>> = {
    client:'Clients', client_contact:'Contacts', project:'Projects', project_member:'Assignments',
    project_milestone:'Milestones', schedule:'Schedules', user:'Users', invitation:'Invitations',
    supplier:'Suppliers', supplier_user_profile:'Technicians', supplier_project_grant:'Project access',
    planning_assignment:'Planning assignments', skill:'Skills', worker_skill:'Worker skills',
    worker_availability:'Availability', time_entry:'Time entries', daily_report:'Daily reports',
    technical_report:'Technical reports', technical_change:'Technical changes', period_report:'Period reports',
    document:'Documents'
  };
  const catalogSources: Readonly<Record<string,string>> = {
    project_milestone:'project_milestone', planning_assignment:'planning_assignment',
    worker_availability:'worker_availability', technical_change:'technical_change', document:'document'
  };
  function catalogSourceHref(area: string) {
    // Domain totals span all projects allowed by the active history filters.
    return managementHref({area, project:'', type:'', page:'', state:''});
  }
  function domainHref(route: string): string {
    const target = new URL(base + '/app/' + route, $page.url);
    for (const key of ['lang','includeArchived','includeInactive']) {
      const current = $page.url.searchParams.get(key);
      if (current) target.searchParams.set(key,current);
    }
    return target.pathname + target.search;
  }
  const controlled = (domain: 'status' | 'availability' | 'expenseCategory', value: unknown) =>
    translateControlledValue(normalizePortalLocale(data.locale), domain, String(value ?? ''));
  function managementHref(changes: Record<string, string>): string {
    const next = new URL($page.url);
    next.searchParams.delete('focus');
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.searchParams.set(key, value);
      else next.searchParams.delete(key);
    }
    return `${next.pathname}${next.search}`;
  }
  function managementAction(name: string): string {
    const params = new URLSearchParams($page.url.searchParams);
    for (const key of [...params.keys()]) if (key.startsWith('/')) params.delete(key);
    return `?/${name}&${params}`;
  }
  // R2 (plan 06, 10.3): server paging (50 per page) and a state filter for the record lists.
  const pagingCopy = {
    en: { prev: 'Previous', next: 'Next', page: 'Page {page} of {pages} · {total} records', all: 'All states', state: 'State' },
    es: { prev: 'Anterior', next: 'Siguiente', page: 'Página {page} de {pages} · {total} registros', all: 'Todos los estados', state: 'Estado' },
    pt: { prev: 'Anterior', next: 'Próxima', page: 'Página {page} de {pages} · {total} registros', all: 'Todos os estados', state: 'Estado' },
  };
  const paging = $derived(pagingCopy[normalizePortalLocale(data.locale)]);
  const recordPages = $derived(Math.max(1, Math.ceil(data.recordsTotal / data.recordsPageSize)));
  const recordStates = ['draft', 'submitted', 'needs_changes', 'approved', 'rejected', 'void'];
  const inactiveHistory = $derived($page.url.searchParams.get('includeInactive') === '1');
  const inactiveHistoryCopy = {
    en: { show: 'Show inactive workers', hide: 'Show active workers only' },
    es: { show: 'Mostrar trabajadores inactivos', hide: 'Mostrar solo trabajadores activos' },
    pt: { show: 'Mostrar trabalhadores inativos', hide: 'Mostrar apenas trabalhadores ativos' },
  };
  const feedback = $derived.by(() => {
    if (!form) return '';
    const result = form as {
      messageKey?: string;
      messageParams?: Record<string, unknown>;
      message?: string;
    };
    const params = Object.fromEntries(
      Object.entries(result.messageParams ?? {}).filter(
        (entry): entry is [string, string | number] =>
          typeof entry[1] === 'string' || typeof entry[1] === 'number',
      ),
    );
    if (
      result.messageKey === 'action.management.invalidField' &&
      typeof params.fieldLabel === 'string'
    )
      params.fieldLabel = t(params.fieldLabel);
    return t(result.messageKey ?? result.message ?? '', params);
  });
  const formProblem = $derived(
    form?.code && form?.messageKey && form?.correlationId ? (form as ProblemData) : null,
  );
  const failedRecordId = $derived(String(form?.recordId ?? ''));
  const scrollKey = $derived(`management-form-scroll:${data.area || data.recordType}`);
  function rememberManagementScroll(node: HTMLFormElement) {
    const remember = (event: Event) => {
      if (event.defaultPrevented) return;
      try {
        sessionStorage.setItem(scrollKey, JSON.stringify({ top: window.scrollY, at: Date.now() }));
      } catch {
        // Storage is optional; the form must still submit when it is blocked.
      }
    };
    node.addEventListener('submit', remember);
    return { destroy: () => node.removeEventListener('submit', remember) };
  }
  onMount(() => {
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(scrollKey);
      sessionStorage.removeItem(scrollKey);
    } catch {
      // Focus recovery below still works when storage is blocked.
    }
    if (!form || form.success === true || !saved) return;
    try {
      const position = JSON.parse(saved) as { top?: unknown; at?: unknown };
      if (
        typeof position.top !== 'number' ||
        !Number.isFinite(position.top) ||
        typeof position.at !== 'number' ||
        Date.now() - position.at > 300_000
      )
        return;
      void tick().then(() =>
        requestAnimationFrame(() => {
          window.scrollTo({ top: position.top as number, behavior: 'instant' });
          const focused = document.activeElement;
          if (!(focused instanceof HTMLElement)) return;
          const bounds = focused.getBoundingClientRect();
          if (bounds.top < 0 || bounds.bottom > window.innerHeight)
            focused.scrollIntoView({ block: 'nearest' });
        }),
      );
    } catch {
      // A malformed stored position must not hide the form problem.
    }
  });
  const reviewRecordHref = $derived.by(() => {
    const params = new URLSearchParams();
    if ($page.url.searchParams.get('includeArchived') === '1') params.set('includeArchived', '1');
    if (inactiveHistory) params.set('includeInactive', '1');
    if (data.area) params.set('area', data.area);
    else params.set('type', data.recordType);
    if (failedRecordId) params.set('focus', failedRecordId);
    return `${base}/app/manage?${params}`;
  });
  const correctionHref = $derived(
    failedRecordId
      ? `${base}/app/${data.recordType === 'time_entry' ? 'time' : data.recordType === 'expense' ? 'expenses' : 'reports'}/${encodeURIComponent(failedRecordId)}`
      : `${base}/app/${data.recordType === 'time_entry' ? 'time' : data.recordType === 'expense' ? 'expenses' : 'reports'}`,
  );
  const managementRemedyLinks = $derived({
    contact_owner: { label: t('Contact an owner') },
    review_updated_record: { label: t('Review updated record'), href: reviewRecordHref },
    review_linked_invoice: { label: t('Review linked invoice'), href: `${base}/app/billing` },
    review_financial_history: {
      label: t('Review financial history'),
      href: `${base}/app/finance/cash`,
    },
    review_correction_path: { label: t('Review correction path'), href: correctionHref },
  });
  let focusedProblemId = '';
  $effect(() => {
    const id = formProblem?.correlationId;
    if (!id || id === focusedProblemId) return;
    focusedProblemId = id;
    void tick().then(() => {
      const targetForm = [
        ...document.querySelectorAll<HTMLFormElement>('[data-management-record-id]'),
      ].find((candidate) => candidate.dataset.managementRecordId === failedRecordId);
      if (targetForm && formProblem.fieldErrors)
        reportManagementFieldErrors(targetForm, formProblem.fieldErrors);
      const target =
        targetForm?.querySelector<HTMLElement>('[data-validation-summary]') ??
        targetForm?.querySelector<HTMLElement>(
          '[data-management-inline-problem] [data-ui="problem-notice"]',
        ) ??
        document.querySelector<HTMLElement>('[data-management-problem] [data-ui="problem-notice"]');
      target?.focus({ preventScroll: true });
      if (target)
        requestAnimationFrame(() => {
          if (document.activeElement !== target) return;
          const bounds = target.getBoundingClientRect();
          if (bounds.top < 0 || bounds.bottom > window.innerHeight)
            target.scrollIntoView({ block: 'nearest' });
        });
    });
  });
  const types = [
    ['expense', 'Expenses'],
    ['time_entry', 'Time'],
    ['daily_report', 'Daily'],
    ['technical_report', 'Technical / PLC'],
  ] as const;
  const records = $derived(
    data.records.filter((row) =>
      Object.values(row).some((value) =>
        String(value ?? '')
          .toLowerCase()
          .includes(search.toLowerCase()),
      ),
    ),
  );
  const section = $derived(
    data.recordType === 'expense'
      ? 'expenses'
      : data.recordType === 'time_entry'
        ? 'time'
        : 'reports',
  );
  function fieldValue(row: Record<string, unknown> | null, name: string, type: string): string {
    if (
      form &&
      'values' in form &&
      'recordId' in form &&
      form.recordId === String(row?.id ?? '') &&
      form.values &&
      typeof form.values === 'object'
    )
      return String((form.values as Record<string, unknown>)[name] ?? '');
    if (name === 'amount' && row?.amount_minor !== undefined) {
      const raw = String(row.amount_minor).padStart(3, '0');
      return `${raw.slice(0, -2)}.${raw.slice(-2)}`;
    }
    if (!row && type === 'project') return String(data.selectedProjectId ?? '');
    const value = String(row?.[name] ?? '');
    return type === 'datetime-local' ? value.slice(0, 16) : value;
  }
  function reportManagementFieldErrors(
    targetForm: HTMLFormElement,
    fieldErrors: Readonly<Record<string, readonly string[] | string>>,
  ): void {
    const renamed: Array<[HTMLInputElement, string]> = [];
    for (const field of Object.keys(fieldErrors)) {
      const visible = Array.from(targetForm.querySelectorAll<HTMLInputElement>('input')).find(
        (candidate) => candidate.name === `${field}Hours`,
      );
      if (!visible) continue;
      renamed.push([visible, visible.name]);
      visible.name = field;
    }
    try {
      reportFormFieldErrors(targetForm, fieldErrors);
    } finally {
      for (const [input, name] of renamed) input.name = name;
    }
  }
  let catalogPage = $state<typeof data.catalogRows>([]);
  let recordPage = $state<typeof data.records>([]);
</script>

<svelte:head><title>{t('Data management')} · J&amp;A</title></svelte:head>
<div class="management-page">
  <header>
    <h1>{t('Data management')}</h1>
    <p>
      {t(
        'Manage all company records from your Owner account. Changes apply equally to demo and production records.',
      )}
    </p>
    <a class="management-action" href={`${base}/app/manage/worker-pay`}
      >{t('Worker pay review')} <DirectionIcon /></a
    >
  </header>
  <ArchivedProjectHistory url={$page.url} locale={normalizePortalLocale(data.locale)} />
  <p>
    <a
      class="secondary-button"
      href={managementHref({ includeInactive: inactiveHistory ? '' : '1' })}
      >{inactiveHistoryCopy[normalizePortalLocale(data.locale)][
        inactiveHistory ? 'hide' : 'show'
      ]}</a
    >
  </p>
  {#if formProblem}
    <div data-management-problem>
      <ProblemNotice
        problem={formProblem}
        kind={formProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
        remedyLinks={managementRemedyLinks}
      />
    </div>
  {:else if feedback}<p class="management-feedback" role={form?.success ? 'status' : 'alert'}>
      {feedback}
    </p>{/if}
  <nav class="management-tabs" aria-label={t('Management areas')}>
    {#each [['', 'Operational records'], ['planning_assignment', 'Planning'], ['worker_availability', 'Availability'], ['document', 'Documents'], ['technical_change', 'Technical changes'], ['project_milestone', 'Milestones']] as [area, label]}
      <a
        href={managementHref({ area: area ?? '', type: area ? '' : 'expense' })}
        aria-current={(area ? data.area === area : !data.catalog) ? 'page' : undefined}
        >{t(label ?? '')}</a
      >
    {/each}
  </nav>
  {#if data.catalog}
    <SectionCard title={t(data.catalog.title)}>
      {#if data.selectedProjectId && data.area === 'project_milestone'}
        <a
          class="management-action"
          href={`${base}/app/projects/${data.selectedProjectId}?tab=commercial`}
          >{t('Back to project')} <DirectionIcon /></a
        >
      {/if}
      {#if data.area === 'document'}<a
          class="management-action primary-action"
          href={`${base}/app/documents`}>{t('Upload document')} <DirectionIcon /></a
        >{:else}<details open={Boolean(form && 'recordId' in form && form.recordId === '')}>
          <summary>{t('Add record')}</summary>{@render catalogForm(null)}
        </details>{/if}
      <div class="management-records">
        <RecordBrowser
          rows={data.catalogRows}
          bind:visible={catalogPage}
          focusId={data.focusId}
          translate={t}
          statusLabel={(status) => controlled('status', status) || t(status)}
          label="Records"
        />
        {#each catalogPage as row}
          {@const recordAnchor = 'manage-record-' + String(row.id)}
          {@const editorHref = managementHref({focus:String(row.id)}) + '#' + encodeURIComponent(recordAnchor)}
          <article id={recordAnchor}>
            <h2>
              {String(
                row.name ??
                  row.component ??
                  row.safe_filename ??
                  row.original_filename ??
                  data.workers.find((worker) => worker.id === row.worker_id)?.name ??
                  t('Record name unavailable'),
              )}
            </h2>
            <p>
              <a href={editorHref} aria-label={t('Edit') + ' · ' + String(row.name ?? row.component ?? row.id)}>{row.archived_at ? t('Archived') : String(row.starts_at ?? row.due_on ?? '')} · {controlled(
                row.status || row.approval_state ? 'status' : 'availability',
                row.status ?? row.approval_state ?? row.availability,
              )}</a>{#if data.area === 'project_milestone' && row.amount_minor != null && row.currency}
                {' '}· <a href={editorHref}><strong data-milestone-amount
                  >{formatPortalMoney(
                    BigInt(String(row.amount_minor)),
                    normalizePortalLocale(data.locale),
                    String(row.currency),
                  )}</strong
                ></a>{/if}{#if data.area === 'planning_assignment' && row.planned_minutes != null}
                {' '}· {t('Planned hours (optional)')}: <a href={editorHref}>{localeDecimalHoursFromMinutes(row.planned_minutes, normalizePortalLocale(data.locale))} h</a>{/if}
            </p>
            <details
              open={data.focusId === row.id ||
                Boolean(form && 'recordId' in form && form.recordId === row.id)}
            >
              <summary>{t('Edit')}</summary>{@render catalogForm(row)}
            </details>
            {#if data.area === 'project_milestone' && ['draft', 'rejected'].includes(String(row.approval_state ?? ''))}
              <form method="POST" action={`${base}/app/projects?/submitMilestone`}>
                <input type="hidden" name="id" value={String(row.id)} />
                <input type="hidden" name="version" value={String(row.version ?? 1)} />
                <button type="submit" class="management-action primary-action"
                  >{t('Submit for approval now')}</button
                >
              </form>
            {/if}
          </article>
        {:else}<p>{t('No records found')}</p>{/each}
      </div>
    </SectionCard>
  {:else}
    <SectionCard title={t('Operational records')}>
      <nav aria-label={t('Record type')} class="management-tabs">
        {#each types as [type, label]}<a
            href={managementHref({ type, area: '', page: '', state: '' })}
            aria-current={data.recordType === type ? 'page' : undefined}>{t(label ?? '')}</a
          >{/each}
      </nav>
      <div class="management-toolbar">
        <label>{t('Search')}<input type="search" bind:value={search} /></label><a
          class="management-action primary-action"
          href={`${base}/app/${section}`}>{t('Add or edit records')} <DirectionIcon /></a
        >
      </div>
      <nav class="management-tabs" aria-label={paging.state} data-manage-state-filter>
        <a
          href={managementHref({ state: '', page: '' })}
          aria-current={!data.recordState ? 'page' : undefined}>{paging.all}</a
        >
        {#each recordStates as state (state)}<a
            href={managementHref({ state, page: '' })}
            aria-current={data.recordState === state ? 'page' : undefined}
            >{controlled('status', state) || t(state)}</a
          >{/each}
      </nav>
      {#if recordPages > 1}
        <nav class="management-paging" aria-label={paging.page.replace('{page}', String(data.recordsPage)).replace('{pages}', String(recordPages)).replace('{total}', String(data.recordsTotal))} data-manage-paging>
          {#if data.recordsPage > 1}<a class="management-action" href={managementHref({ page: String(data.recordsPage - 1) })}>{paging.prev}</a>{/if}
          <span>{paging.page.replace('{page}', String(data.recordsPage)).replace('{pages}', String(recordPages)).replace('{total}', String(data.recordsTotal))}</span>
          {#if data.recordsPage < recordPages}<a class="management-action" href={managementHref({ page: String(data.recordsPage + 1) })}>{paging.next}</a>{/if}
        </nav>
      {/if}
      <div class="management-records">
        <RecordBrowser
          rows={records}
          bind:visible={recordPage}
          translate={t}
          statusLabel={(status) => controlled('status', status) || t(status)}
          label="Operational records"
        />
        {#each recordPage as row}
          <article id={String(row.id)}>
            <header>
              <strong
                >{String(
                  meaningful(row.vendor) ||
                    meaningful(row.description) ||
                    (row.category ? controlled('expenseCategory', row.category) : '') ||
                    row.summary ||
                    row.system_name ||
                    row.activity_summary ||
                    t('Record name unavailable'),
                )}</strong
              ><StatusBadge text={controlled('status', row.approval_state)} />
            </header>
            <p>
              {row.worker_name} · {row.project_number} · {row.spent_on ??
                row.work_date ??
                row.report_date}
            </p>
            <a
              class="management-action"
              href={`${base}/app/${section}${section === 'reports' ? '/' + row.id : '?edit=' + row.id}`}
              >{t('Open record')} <DirectionIcon /></a
            >
            {#if row.managementBlock}
              <p>{t(row.managementBlock)}</p>
              <div class="management-tabs">
                <a href={`${base}/app/billing`}>{t('Billing')}</a><a
                  href={`${base}/app/finance/cash`}>{t('Payments and settlements')}</a
                ><a href={`${base}/app/reports`}>{t('Reports')}</a><a href={`${base}/app/approvals`}
                  >{t('Corrections')}</a
                ><a href="?area=technical_change">{t('Technical changes')}</a>
              </div>
            {:else}
              <details open={Boolean(form && 'recordId' in form && form.recordId === row.id)}>
                <summary>{t('Manage record')}</summary>
                <form
                  method="POST"
                  action={managementAction('manageRecord')}
                  use:formValidation
                  use:rememberManagementScroll
                  data-management-record-id={row.id}
                >
                  {#if formProblem && failedRecordId === row.id}
                    <div data-management-inline-problem>
                      <ProblemNotice
                        problem={formProblem}
                        kind={formProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
                        remedyLinks={managementRemedyLinks}
                      />
                    </div>
                  {/if}
                  <input type="hidden" name="recordType" value={data.recordType} /><input
                    type="hidden"
                    name="id"
                    value={row.id}
                  /><input type="hidden" name="version" value={row.version} />
                  <label
                    >{t('Correction reason')}<textarea
                      name="reason"
                      value={fieldValue(row, 'reason', 'text')}
                      maxlength="2000"
                    ></textarea></label
                  >
                  <label class="confirmation"
                    ><input type="checkbox" name="confirmed" value="yes" required />{t(
                      'I confirm this change to the selected record.',
                    )}</label
                  >
                  <div class="management-tabs">
                    {#if row.approval_state !== 'draft'}<button name="operation" value="reopen"
                        >{t('Reopen as draft')}</button
                      >{/if}
                    <button name="operation" value="delete" class="destructive-button"
                      >{t('Delete')}</button
                    >
                  </div>
                </form>
              </details>
            {/if}
          </article>
        {:else}<p>{t('No records found')}</p>{/each}
      </div>
    </SectionCard>
  {/if}
  <SectionCard title={t('All management areas')}>
    <div class="management-domains">
      {#each data.domains as domain}
        {#if domain.counts.every((item) => sourceLabels[item.table])}
          <div class="management-domain">
            <a class="domain-title" href={domainHref(domain.route)}>{t(domain.title)} <DirectionIcon /></a>
            <details class="domain-breakdown">
              <summary>{domainTotal(domain)} {t(domainTotal(domain) === 1 ? 'record' : 'records')}</summary>
              <dl>
                {#each domain.counts as item}
                  <div>
                    <dt>{#if catalogSources[item.table]}<a href={catalogSourceHref(catalogSources[item.table]!)}>{t(sourceLabels[item.table]!)}</a>{:else}{t(sourceLabels[item.table]!)}{/if}</dt>
                    <dd>{#if catalogSources[item.table]}<a data-management-source-count href={catalogSourceHref(catalogSources[item.table]!)} aria-label={t(sourceLabels[item.table]!) + ' · ' + item.count}>{item.count}</a>{:else}{item.count}{/if}</dd>
                  </div>
                {/each}
              </dl>
            </details>
          </div>
        {:else}
          <a class="management-domain" href={domainHref(domain.route)}>
            <span class="domain-title">{t(domain.title)} <DirectionIcon /></span>
            <span class="domain-count">{domainTotal(domain)} {t(domainTotal(domain) === 1 ? 'record' : 'records')}</span>
          </a>
        {/if}
      {/each}
    </div>
  </SectionCard>
</div>

{#snippet catalogForm(row: Record<string, unknown> | null)}
  <form
    method="POST"
    action={managementAction('manageCatalog')}
    use:formValidation
    use:rememberManagementScroll
    data-management-record-id={String(row?.id ?? '')}
  >
    {#if formProblem && failedRecordId === String(row?.id ?? '')}
      <div data-management-inline-problem>
        <ProblemNotice
          problem={formProblem}
          kind={formProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
          remedyLinks={managementRemedyLinks}
        />
      </div>
    {/if}
    <input type="hidden" name="kind" value={data.area} /><input
      type="hidden"
      name="id"
      value={String(row?.id ?? '')}
    /><input type="hidden" name="token" value={String(row?.token ?? '')} />
    {#each data.catalog?.fields ?? [] as field}
      <label
        >{t(field.name === 'planned_minutes' ? 'Planned hours (optional)' : field.label)}
        {#if field.name === 'planned_minutes'}<DecimalHoursInput
            id={`catalog-${String(row?.id ?? 'new')}-${field.name}`}
            name={field.name}
            value={fieldValue(row, field.name, field.type)}
            minMinutes={0}
            maxMinutes={10080}
            required={field.required}
            invalidMessage={t('Enter valid decimal hours within the allowed range.')}
            label={t('Planned hours (optional)')}
            data-field={field.name}
          />{:else if field.type === 'project'}<select
            name={field.name}
            value={fieldValue(row, field.name, field.type)}
            required
            ><option value="">{t('Select project')}</option>{#each data.projects as project}<option
                value={project.id}>{project.project_number} — {project.name}</option
              >{/each}</select
          >
        {:else if field.type === 'worker'}<select
            name={field.name}
            value={fieldValue(row, field.name, field.type)}
            required
            ><option value="">{t('Select worker')}</option>{#each data.workers as worker}<option
                value={worker.id}>{worker.name} — {worker.email}</option
              >{/each}</select
          >
        {:else if field.type === 'report'}<select
            name={field.name}
            value={fieldValue(row, field.name, field.type)}
            ><option value="">—</option>{#each data.technicalReports as report}<option
                value={report.id}>{report.system_name}</option
              >{/each}</select
          >
        {:else if field.type === 'select'}<select
            name={field.name}
            value={fieldValue(row, field.name, field.type) || field.options?.[0]}
            required
            >{#each field.options ?? [] as option}<option value={option}
                >{field.name === 'safety_impact'
                  ? t(option === '1' ? 'Yes' : 'No')
                  : controlled(
                      field.name === 'availability' ? 'availability' : 'status',
                      option,
                    )}</option
              >{/each}</select
          >
        {:else}<input
            name={field.name}
            type={field.type}
            value={fieldValue(row, field.name, field.type)}
            required={field.required}
            min={field.type === 'number' ? 0 : undefined}
          />{/if}
      </label>
    {/each}
    <label
      >{t(row ? 'Correction reason' : 'Reason')}<textarea
        name="reason"
        value={fieldValue(row, 'reason', 'text')}
        maxlength="2000"
      ></textarea></label
    >
    <label class="confirmation"
      ><input type="checkbox" name="confirmed" value="yes" required />{t(
        row
          ? 'I confirm this change to the selected record.'
          : 'I confirm creation of this record.',
      )}</label
    >
    <div class="management-tabs">
      <button class="primary-action" name="operation" value={row ? 'update' : 'create'}
        >{t(row ? 'Save changes' : 'Create record')}</button
      >{#if row}{#if data.area === 'document' && row.archived_at}<button
            name="operation"
            value="restore">{t('Restore')}</button
          >{:else}<button name="operation" value="delete" class="destructive-button"
            >{t(data.area === 'document' ? 'Archive' : 'Delete')}</button
          >{/if}{/if}
    </div>
  </form>
{/snippet}

<style>
  .management-page {
    display: grid;
    gap: 24px;
    max-width: 1200px;
    margin: auto;
    padding: clamp(0px, 1vw, 12px);
  }
  .management-page:has([data-management-inline-problem]) > [data-management-problem] {
    display: none;
  }
  .management-page h1 {
    font-size: clamp(1.5rem, 3vw, 2rem);
    font-weight: 700;
    line-height: 1.2;
    margin: 0 0 12px;
  }
  .management-page p {
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  .management-tabs,
  .management-toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    margin: 16px 0;
  }
  .management-tabs a,
  .management-action,
  summary,
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    border: 1px solid var(--ja-control-border);
    border-radius: var(--ja-control-radius);
    background: var(--ja-surface-raised);
    color: var(--ja-text-primary);
    font: inherit;
    font-weight: 600;
    text-decoration: none;
    line-height: 1.4;
    box-shadow: var(--ja-shadow-soft);
    min-height: 44px;
    padding: 12px;
    cursor: pointer;
  }
  .management-tabs a[aria-current] {
    background: var(--ja-primary);
    color: var(--ja-white);
    border-color: var(--ja-primary);
    border-radius: 8px;
    font-weight: 700;
  }
  .management-paging {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0.5rem 0;
  }
  .management-paging a {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }
  .management-records,
  .management-domains {
    display: grid;
    gap: 16px;
  }
  .management-domains {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  }
  article {
    min-width: 0;
    padding: 20px;
    border: 1px solid var(--ja-border-subdued);
    background: var(--ja-canvas);
    border-radius: 12px;
  }
  article header {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
  }
  article strong {
    overflow-wrap: anywhere;
  }
  h2 {
    font-size: 1.05rem;
  }
  label {
    display: grid;
    gap: 8px;
    margin: 12px 0;
  }
  input,
  select,
  textarea {
    width: 100%;
    min-width: 0;
    padding: 10px 12px;
    border: 1px solid var(--ja-control-border);
    border-radius: var(--ja-control-radius);
    background: var(--ja-surface);
    color: var(--ja-text-primary);
    max-width: 100%;
    min-height: 44px;
  }
  .confirmation {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  textarea {
    width: 100%;
    min-height: 88px;
  }
  .management-page > header p,
  article > p {
    color: var(--ja-text-secondary);
  }
  .management-page > header p {
    max-width: 76ch;
    margin-bottom: 0;
  }
  .management-toolbar {
    justify-content: space-between;
  }
  .management-toolbar label {
    flex: 1;
    max-width: 480px;
  }
  .management-page > .management-tabs {
    margin: 0;
    padding: 12px;
    background: var(--ja-surface);
    border: 1px solid var(--ja-border-subdued);
    border-radius: var(--ja-radius);
  }
  .management-action {
    margin-block: 4px 12px;
  }
  .primary-action {
    background: var(--ja-primary);
    color: var(--ja-white);
    border-color: var(--ja-primary);
  }
  .destructive-button {
    background: #fff1f2;
    color: var(--ja-red);
    border-color: var(--ja-red);
  }
  .management-tabs a:hover,
  .management-action:hover,
  summary:hover,
  button:hover {
    border-color: var(--ja-primary);
    box-shadow: 0 0 0 1px var(--ja-primary);
  }
  .primary-action:hover {
    background: var(--ja-primary-hover);
  }
  .destructive-button:hover {
    border-color: var(--ja-red);
    box-shadow: 0 0 0 1px var(--ja-red);
  }
  a:focus-visible,
  summary:focus-visible,
  button:focus-visible,
  input:focus-visible,
  select:focus-visible,
  textarea:focus-visible {
    outline: 3px solid var(--ja-focus-ring);
    outline-offset: 3px;
  }
  details {
    margin-block: 12px;
  }
  summary {
    justify-content: flex-start;
    width: fit-content;
  }
  summary::before {
    content: '+';
    font-size: 1.2rem;
    line-height: 1;
  }
  details[open] > summary::before {
    content: '−';
  }
  details[open] > summary {
    margin-bottom: 16px;
  }
  form {
    padding: 16px;
    border: 1px solid var(--ja-border-subdued);
    border-radius: 12px;
    background: var(--ja-surface);
  }
  .confirmation input {
    width: 20px;
    height: 20px;
    min-height: 20px;
    flex-shrink: 0;
    accent-color: var(--ja-primary);
  }
  .confirmation {
    min-height: 44px;
  }
  .management-feedback {
    padding: 16px;
    border: 1px solid var(--ja-primary);
    background: var(--ja-surface-raised);
    border-radius: 12px;
  }
  .management-feedback[role='alert'] {
    border-color: var(--ja-red);
  }
  .management-domain {
    display: grid;
    gap: 12px;
    padding: 20px;
    border: 1px solid var(--ja-border-strong);
    border-radius: 12px;
    background: var(--ja-canvas);
    color: var(--ja-text-primary);
    text-decoration: none;
  }
  .management-domain:hover {
    border-color: var(--ja-primary);
    background: var(--ja-surface-raised);
  }
  .domain-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-weight: 700;
  }
  .domain-breakdown summary {
    cursor: pointer;
    color: var(--ja-primary);
    min-height: 32px;
  }
  .domain-breakdown dl { margin: .25rem 0 0; }
  .domain-breakdown dl div { display: flex; justify-content: space-between; gap: .75rem; }
  .domain-breakdown dd { margin: 0; font-variant-numeric: tabular-nums; }
  .domain-count {
    color: var(--ja-text-secondary);
    font-size: 0.9rem;
  }
  @media (max-width: 600px) {
    .management-page {
      padding: 0;
    }
    article {
      padding: 16px;
    }
    .management-toolbar {
      align-items: stretch;
      flex-direction: column;
    }
  }
</style>
