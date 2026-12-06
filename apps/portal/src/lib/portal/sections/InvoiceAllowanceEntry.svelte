<script lang="ts">
  import { base } from '$app/paths';
  import { deserialize } from '$app/forms';
  import type { PortalLocale } from '$lib/portal-i18n';
  import type { InvoiceAssignmentTerms } from '$lib/server/billing-quick-invoice';
  import {
    emptyExtras,
    extrasFields,
    type ExtrasValues,
    type ExtraItemValues,
  } from '../assignment-extras-copy';
  import { extraItemDisplayName } from '../client-worker-terms-copy';
  import { invoiceExtraDaysText, type InvoiceExtraDaysCopyKey } from '../invoice-extra-days-copy';
  import { journeyMoney } from '../project-invoice-journey';
  type Kind = 'per_diem' | 'safety';
  type Preview = {
    days: {
      date: string;
      status: string;
      workerStatus: string;
      reason?: string | null;
      invoice?: string | null;
    }[];
    clientCurrency: string;
    workerCurrency: string;
    clientMinor: string;
    workerMinor: string;
    includedDays: number;
    workerDays: number;
  };
  let {
    projects,
    projectId = '',
    locale,
    onSavedStateChange,
  }: {
    projects: readonly { id: string; name: string; number?: string }[];
    projectId?: string;
    locale: PortalLocale;
    onSavedStateChange?: (saved: boolean) => void;
  } = $props();
  const copy = (key: InvoiceExtraDaysCopyKey, params: Record<string, string | number> = {}) =>
    invoiceExtraDaysText(locale, key, params);
  const localToday = new Date();
  const today = [
    localToday.getFullYear(),
    String(localToday.getMonth() + 1).padStart(2, '0'),
    String(localToday.getDate()).padStart(2, '0'),
  ].join('-');
  let chosenProject = $state('');
  const project = $derived(
    chosenProject || projectId || (projects.length === 1 ? projects[0]!.id : ''),
  );
  let terms = $state<InvoiceAssignmentTerms | null>(null);
  let memberId = $state('');
  const person = $derived(terms?.people.find((row) => row.id === memberId));
  let kind = $state<Kind>('per_diem');
  let effectiveFrom = $state('');
  let periodStart = $state(today.slice(0, 7) + '-01');
  let periodEnd = $state(today);
  let clientRate = $state('');
  let workerRate = $state('');
  let preview = $state<{ key: string; value: Preview } | null>(null);
  let saveError = $state('');
  let lookupError = $state('');
  let previewError = $state('');
  let saving = $state(false);
  let savedKey = $state('');
  let revision = $state(0);
  let reload = $state(0);
  const currency = $derived(terms?.currency || '');
  const payCurrency = $derived(person?.values?.workerCurrency || currency);
  const previewKey = $derived(
    JSON.stringify([
      project,
      memberId,
      kind,
      clientRate,
      workerRate,
      effectiveFrom,
      periodStart,
      periodEnd,
      revision,
    ]),
  );
  const result = $derived(preview?.key === previewKey ? preview.value : null);
  $effect(() => onSavedStateChange?.(Boolean(savedKey && savedKey === previewKey)));
  const valid = $derived(
    Boolean(
      project && person && effectiveFrom && periodStart && periodEnd && periodEnd >= periodStart,
    ),
  );

  function populate(id: string, item: Kind) {
    memberId = id;
    kind = item;
    saveError = '';
    savedKey = '';
    const worker = terms?.people.find((row) => row.id === id);
    const rate = worker?.values?.items?.find((i) => i.kind === item);
    clientRate = rate?.client ?? '';
    workerRate = rate?.worker ?? '';
  }
  function selectWorker(id: string) {
    const worker = terms?.people.find((row) => row.id === id);
    populate(id, kind);
    if (worker)
      effectiveFrom = worker.values?.version
        ? today < worker.startsOn
          ? worker.startsOn
          : worker.endsOn && today > worker.endsOn
            ? worker.endsOn
            : today
        : worker.startsOn;
  }
  $effect(() => {
    const id = project;
    void reload;
    const controller = new AbortController();
    terms = null;
    memberId = '';
    saveError = '';
    lookupError = '';
    savedKey = '';
    if (!id) return;
    void fetch(
      base +
        '/app/api/billing/quick-invoice?' +
        new URLSearchParams({ inventory: 'assignmentTerms', projectId: id }),
      { signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = (await response.json()) as InvoiceAssignmentTerms;
        if (!controller.signal.aborted) {
          terms = data;
          if (data.people.length === 1) selectWorker(data.people[0]!.id);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) lookupError = copy('loadError');
      });
    return () => controller.abort();
  });
  $effect(() => {
    const key = previewKey;
    const ok = valid;
    const query = new URLSearchParams({
      inventory: 'allowancePreview',
      projectId: project,
      assignmentId: memberId,
      kind,
      effectiveFrom,
      periodStart,
      periodEnd,
      clientRate,
      workerRate,
      expectedVersion: String(person?.values?.version ?? 0),
    });
    const controller = new AbortController();
    preview = null;
    previewError = '';
    if (!ok) return;
    const timer = setTimeout(
      () =>
        void fetch(base + '/app/api/billing/quick-invoice?' + query, { signal: controller.signal })
          .then(async (response) => {
            const body = await response.json();
            if (!response.ok || !body.success)
              throw new Error(body.detail || copy('entryPreviewFailed'));
            if (!controller.signal.aborted) preview = { key, value: body.preview };
          })
          .catch((e: Error) => {
            if (!controller.signal.aborted) previewError = e.message || copy('entryPreviewFailed');
          }),
      160,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  });
  const stateLabel = (state: string) =>
    copy(
      (
        {
          included: 'entryIncluded',
          held: 'entryBilled',
          settled: 'entrySettled',
          claim_held: 'entryClaimHeld',
          pending: 'entryPending',
        } as Record<string, InvoiceExtraDaysCopyKey>
      )[state] ?? 'entryExcluded',
    );
  async function save() {
    if (!person || !terms || !result || saving) return;
    saving = true;
    saveError = '';
    savedKey = '';
    const before = person.values ?? emptyExtras();
    const item = before.items?.find((row) => row.kind === kind);
    const replacement: ExtraItemValues = {
      name: '',
      invoiceText: '',
      replaces: [],
      ...item,
      kind,
      counted: 'day',
      client: clientRate,
      worker: workerRate,
    };
    const others = (before.items ?? []).filter((row) => row.kind !== kind);
    const items =
      Number(clientRate.replace(',', '.')) > 0 || Number(workerRate.replace(',', '.')) > 0
        ? [...others, replacement]
        : others;
    const fields = extrasFields({ ...before, items, effectiveFrom });
    const data = new FormData();
    for (const [k, v] of Object.entries(fields)) data.set(k, v);
    data.set('assignmentId', person.id);
    try {
      const response = await fetch(
        base + '/app/projects/' + encodeURIComponent(project) + '?/setAssignmentExtras',
        {
          method: 'POST',
          body: data,
          headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
        },
      );
      const action = deserialize(await response.text());
      if (action.type !== 'success') {
        saveError =
          action.type === 'failure' && typeof action.data?.extrasMessage === 'string'
            ? action.data.extrasMessage
            : copy('saveTermsFailed');
        return;
      }
      const updated = action.data?.extrasValues as ExtrasValues | undefined;
      if (updated) {
        effectiveFrom = updated.appliesFrom || person.startsOn;
        terms = {
          ...terms,
          people: terms.people.map((row) =>
            row.id === memberId ? { ...row, values: updated } : row,
          ),
        } as InvoiceAssignmentTerms;
      }
      revision++;
      savedKey = previewKey;
    } catch {
      saveError = copy('saveTermsFailed');
    } finally {
      saving = false;
    }
  }
</script>

<section data-allowance-entry>
  <p>{copy('entryHelp')}</p>
  <fieldset disabled={saving}>
    <label
      >{copy('entryProject')}<select
        data-allowance-project
        value={project}
        onchange={(event) => (chosenProject = event.currentTarget.value)}
      >
        <option value="" disabled>—</option>{#each projects as item (item.id)}<option
            value={item.id}>{item.number ? item.number + ' · ' : ''}{item.name}</option
          >{/each}
      </select></label
    >
    {#if lookupError}<p role="alert">{lookupError}</p>
      <button type="button" onclick={() => reload++}>{copy('load')}</button>{/if}
    {#if terms}
      <label
        >{copy('rateWorker')}<select
          data-allowance-assignment
          value={memberId}
          onchange={(event) => selectWorker(event.currentTarget.value)}
        >
          <option value="" disabled>{copy('chooseAssignment')}</option
          >{#each terms.people as row (row.id)}<option value={row.id}
              >{row.name} · {row.startsOn}{row.endsOn ? ' – ' + row.endsOn : ''}</option
            >{/each}
        </select></label
      >
      {#if !terms.people.length}<p>{copy('noEditableAssignments')}</p>{/if}
    {/if}
    {#if person}
      <label
        >{copy('entryItem')}<select
          data-allowance-kind
          value={kind}
          onchange={(event) => populate(memberId, event.currentTarget.value as Kind)}
        >
          <option value="per_diem">{extraItemDisplayName(locale, 'per_diem')}</option><option
            value="safety">{extraItemDisplayName(locale, 'safety')}</option
          >
        </select></label
      >
      <label
        >{copy('entryEffective')}<input
          type="date"
          data-allowance-effective
          bind:value={effectiveFrom}
          min={person.startsOn}
          max={person.endsOn ?? undefined}
        /></label
      >
      <label
        >{copy('entryClient', { currency })}<input
          data-allowance-client
          inputmode="decimal"
          bind:value={clientRate}
          disabled={!person.billable}
        /></label
      >
      <label
        >{copy('entryWorker', { currency: payCurrency })}<input
          data-allowance-worker
          inputmode="decimal"
          bind:value={workerRate}
        /></label
      >
      <label
        >{copy('entryFrom')}<input
          type="date"
          data-allowance-start
          bind:value={periodStart}
        /></label
      >
      <label
        >{copy('entryThrough')}<input
          type="date"
          data-allowance-end
          bind:value={periodEnd}
        /></label
      >
    {/if}
  </fieldset>
  {#if periodEnd && periodStart && periodEnd < periodStart}<p role="alert">
      {copy('entryRange')}
    </p>{/if}
  {#if previewError}<p role="alert">{previewError}</p>{/if}
  {#if result}
    <section data-allowance-preview>
      <h4>{copy('entryPreview')}</h4>
      <div class="amount">
        {copy('entryClientTotal', { days: result.includedDays })}<strong
          >{journeyMoney(result.clientMinor, result.clientCurrency, locale)}</strong
        >
      </div>
      <div class="amount">
        {copy('entryWorkerTotal', { days: result.workerDays })}<strong
          >{journeyMoney(result.workerMinor, result.workerCurrency, locale)}</strong
        >
      </div>
      {#if result.days.length}
        <table>
          <thead
            ><tr
              ><th>{copy('entryWorkDate')}</th><th>{copy('entryClientStatus')}</th><th
                >{copy('entryWorkerStatus')}</th
              ></tr
            ></thead
          >
          <tbody
            >{#each result.days as day (day.date)}<tr
                ><td
                  >{day.date}{#if day.reason === 'before_effective_date'}<small
                      >{copy('entryBeforeRate')}</small
                    >{:else if day.reason === 'sent_back' || day.reason === 'draft' || day.reason === 'no_worked_hours'}<small
                      >{copy('entryUnapproved')}</small
                    >{/if}</td
                ><td>{stateLabel(day.status)}{day.invoice ? ' · ' + day.invoice : ''}</td><td
                  >{stateLabel(day.workerStatus)}</td
                ></tr
              >{/each}</tbody
          >
        </table>
      {:else}<p>{copy('entryNoDays')}</p>{/if}
    </section>
  {:else if valid && !previewError}<p role="status">{copy('entryBusy')}</p>{/if}
  {#if person}
    <button
      type="button"
      class="primary-button"
      data-allowance-save
      disabled={!result || saving}
      onclick={save}>{copy('saveRates')}</button
    >
    {#if saveError}<p role="alert">{saveError}</p>{/if}
    {#if savedKey === previewKey}<a
        class="secondary-button"
        data-allowance-invoice
        href={base +
          '/app/billing?' +
          new URLSearchParams({ newInvoice: '1', project, periodStart, periodEnd, lang: locale })}
        >{copy('entryOpenInvoice')}</a
      >{/if}
  {/if}
</section>

<style>
  fieldset {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    gap: 0.75rem;
    border: 0;
    padding: 0;
    min-width: 0;
  }
  label {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  input,
  select {
    min-width: 0;
    max-width: 100%;
    min-height: 44px;
  }
  [data-allowance-preview] {
    margin-block: 0.8rem;
  }
  .amount {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem;
  }
  table {
    width: 100%;
    margin-block: 0.6rem;
    overflow-wrap: anywhere;
  }
  th,
  td {
    text-align: start;
    padding: 0.25rem;
  }
</style>
