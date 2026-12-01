<script lang="ts" generics="T extends Record<string, unknown>">
  import DirectionIcon from './DirectionIcon.svelte';
  import type { Snippet } from 'svelte';
  import { onMount, untrack } from 'svelte';
  import { get } from 'svelte/store';
  import { afterNavigate, replaceState } from '$app/navigation';
  import { page as route } from '$app/stores';
  import {
    readOperationalRegisterState,
    writeOperationalRegisterState,
  } from '../sections/operational-register';
  import {
    browseRecords,
    focusRecordBrowser,
    readRecordBrowserUrl,
    recordBrowserParamPrefix,
    recordState,
    restoreRecordBrowserState,
    writeRecordBrowserUrl,
    type RecordBrowserState,
  } from './record-browser';
  let {
    rows,
    visible = $bindable<T[]>([]),
    status = $bindable(''),
    children,
    label = 'Records',
    translate = (text: string) => text,
    statusLabel = (value: string) => translate(value),
    pageSize = 8,
    focusId = '',
    contextKey = '',
    filtersEnabled = true,
    controlled = false,
    resetKey = '',
    showEmpty = true,
    beforeChange = () => true,
    statusless = false,
    initialOrder = 'priority',
    server,
  }: {
    rows: T[];
    visible?: T[];
    status?: string;
    children?: Snippet<[T[]]>;
    label?: string;
    translate?: (text: string) => string;
    statusLabel?: (value: string) => string;
    pageSize?: number;
    focusId?: string;
    contextKey?: string;
    filtersEnabled?: boolean;
    controlled?: boolean;
    resetKey?: string;
    showEmpty?: boolean;
    beforeChange?: () => boolean;
    statusless?: boolean;
    initialOrder?: 'priority' | 'newest' | 'name';
    /**
     * Server-side paging (scale): rows are already one server page. The pager
     * shows the server summary and links to the neighbouring pages instead of
     * slicing in the browser.
     */
    server?: {
      summary: string;
      prevHref?: string;
      nextHref?: string;
      prevLabel?: string;
      nextLabel?: string;
    };
  } = $props();
  const preferredOrder = untrack(() =>
    statusless && initialOrder === 'priority' ? 'newest' : initialOrder,
  );
  let search = $state('');
  let order = $state<string>(preferredOrder);
  let page = $state(0);
  const statuses = $derived(
    [...new Set([...rows.map(recordState), status].filter(Boolean))].sort(),
  );
  const filtered = $derived(
    controlled
      ? [...rows]
      : browseRecords(
          rows,
          filtersEnabled ? search : '',
          filtersEnabled && !statusless ? status : '',
          order,
        ),
  );
  $effect(() => {
    visible = filtered.slice(current * pageSize, (current + 1) * pageSize);
  });
  const pages = $derived(Math.max(1, Math.ceil(filtered.length / pageSize)));
  const current = $derived(Math.min(page, pages - 1));
  const defaults: RecordBrowserState = untrack(() => ({
    search: '',
    status,
    order: preferredOrder,
    page: 0,
  }));
  let criteria = '';
  let mounted = $state(false);
  let restoredKey = $state<string | null>(null);
  let appliedFocus = '';
  const storageKey = $derived(
    `ja-record-browser:${$route.data.user?.id ?? $route.data.managementUser?.id ?? ''}:${$route.data.user?.role ?? $route.data.managementUser?.role ?? ''}:${$route.url.pathname}:${label}:${contextKey}`,
  );
  // B12: criteria also live in the URL (reload, copied link, Back from a record).
  const urlPrefix = $derived(recordBrowserParamPrefix(label, contextKey));
  let routerReady = $state(false);
  onMount(() => {
    mounted = true;
  });
  // The first afterNavigate runs just before the router accepts replaceState.
  afterNavigate(() => {
    queueMicrotask(() => {
      routerReady = true;
    });
  });
  function syncUrl(state: RecordBrowserState): void {
    if (!routerReady) return;
    try {
      const url = new URL(window.location.href);
      // Registers without search/status still keep their sort and page.
      const shown = filtersEnabled ? state : { ...state, search: '', status: defaults.status };
      const next = writeRecordBrowserUrl(url, urlPrefix, shown, defaults);
      if (next.search !== url.search) replaceState(next, get(route).state);
    } catch {
      /* The register stays usable without the address bar. */
    }
  }

  // A SvelteKit query/context navigation can reuse this component. Restore the
  // incoming context before any writer can copy the outgoing filters into it.
  $effect(() => {
    if (!mounted || controlled) return;
    const key = storageKey;
    const snapshot = { search, status, order, page };
    const nextCriteria = JSON.stringify([search, status, order, pageSize]);
    if (restoredKey !== key) {
      const fromUrl = readRecordBrowserUrl(new URLSearchParams(window.location.search), urlPrefix);
      const saved = fromUrl ?? readOperationalRegisterState<Record<string, unknown>>(key);
      const restored = restoreRecordBrowserState(saved, defaults, filtersEnabled);
      if (statusless && ['priority', 'status'].includes(restored.order))
        restored.order = preferredOrder;
      if (statusless) restored.status = '';
      criteria = JSON.stringify([restored.search, restored.status, restored.order, pageSize]);
      appliedFocus = '';
      restoredKey = key;
      search = restored.search;
      status = restored.status;
      order = restored.order;
      page = restored.page;
      return;
    }
    if (criteria !== nextCriteria) {
      criteria = nextCriteria;
      page = 0;
      snapshot.page = 0;
    }
    writeOperationalRegisterState(key, snapshot);
    syncUrl(snapshot);
  });
  let appliedResetKey = $state('');
  $effect(() => {
    if (!controlled || appliedResetKey === resetKey) return;
    page = 0;
    appliedResetKey = resetKey;
  });
  // Focus is an explicit navigation request, not a permanent filter lock.
  // Retry when the row arrives, but never broaden the server/parent projection.
  $effect(() => {
    const key = storageKey;
    if (!mounted || (!controlled && restoredKey !== key)) return;
    const request = focusId ? JSON.stringify([key, focusId]) : '';
    if (!request) {
      appliedFocus = '';
      return;
    }
    if (appliedFocus === request) return;
    const focused = focusRecordBrowser(
      rows,
      { search, status, order, page },
      focusId,
      pageSize,
      filtersEnabled,
      controlled,
    );
    if (!focused) return;
    appliedFocus = request;
    criteria = JSON.stringify([focused.search, focused.status, focused.order, pageSize]);
    search = focused.search;
    status = focused.status;
    order = focused.order;
    page = focused.page;
  });
</script>

<div class="record-browser" aria-label={translate(label)}>
  {#if !controlled}<div class="record-browser__controls">
      {#if filtersEnabled}
        <label
          >{translate('Search')}<input
            type="search"
            value={search}
            oninput={(event) => {
              if (beforeChange()) search = event.currentTarget.value;
              else event.currentTarget.value = search;
            }}
            aria-label={`${translate('Search')}: ${translate(label)}`}
          /></label
        >
        {#if !statusless}<label
            >{translate('Status')}<select
              value={status}
              onchange={(event) => {
                if (beforeChange()) status = event.currentTarget.value;
                else event.currentTarget.value = status;
              }}
              ><option value="">{translate('All')}</option>{#each statuses as item}<option
                  value={item}>{statusLabel(item)}</option
                >{/each}</select
            ></label
          >{/if}
      {/if}
      <label
        >{translate('Sort by')}<select
          value={order}
          onchange={(event) => {
            if (beforeChange()) order = event.currentTarget.value;
            else event.currentTarget.value = order;
          }}
          >{#if !statusless}<option value="priority">{translate('Needs attention first')}</option
            >{/if}<option value="oldest">{translate('Oldest first')}</option><option value="newest"
            >{translate('Newest first')}</option
          ><option value="name">{translate('Name')}</option>{#if !statusless}<option value="status"
              >{translate('Status')}</option
            >{/if}</select
        ></label
      >
    </div>{/if}
  {#if server}
    <nav class="record-browser__pages" aria-label={`${translate(label)}: ${translate('Pages')}`}>
      {#if server.prevHref}<a href={server.prevHref} rel="prev" data-record-browser-prev
          ><DirectionIcon direction="left" /> {server.prevLabel ?? translate('Previous')}</a
        >{/if}
      <span role="status" data-record-browser-summary>{server.summary}</span>
      {#if server.nextHref}<a href={server.nextHref} rel="next" data-record-browser-next
          >{server.nextLabel ?? translate('Next')} <DirectionIcon /></a
        >{/if}
    </nav>
  {:else}
    <nav class="record-browser__pages" aria-label={`${translate(label)}: ${translate('Pages')}`}>
      {#if pages > 1}<button
          type="button"
          disabled={current === 0}
          onclick={() => {
            if (beforeChange()) page = current - 1;
          }}><DirectionIcon direction="left" /> {translate('Previous')}</button
        >{/if}
      <span role="status"
        >{filtered.length ? current * pageSize + 1 : 0}–{Math.min(
          (current + 1) * pageSize,
          filtered.length,
        )} / {filtered.length}</span
      >
      {#if pages > 1}<button
          type="button"
          disabled={current + 1 >= pages}
          onclick={() => {
            if (beforeChange()) page = current + 1;
          }}>{translate('Next')} <DirectionIcon /></button
        >{/if}
    </nav>
  {/if}
  {@render children?.(
    server ? filtered : filtered.slice(current * pageSize, (current + 1) * pageSize),
  )}
  {#if showEmpty && !filtered.length}<p role="status">{translate('No matching records.')}</p>{/if}
</div>
