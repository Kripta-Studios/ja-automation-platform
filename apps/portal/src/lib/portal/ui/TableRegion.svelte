<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/stores';
  import { normalizePortalLocale, portalText } from '$lib/portal-i18n';
  import { looksLikeMoneyToken } from '$lib/portal/money-token';

  export type TableMobileMode = 'cards' | 'scroll';
  export type TableCardCell = {
    label: string;
    value: string;
    href?: string;
    ariaLabel?: string;
    /** A formatted amount: never split inside itself. Detected when omitted. */
    money?: boolean;
  };
  export type TableCardAction = { href: string; label: string; ariaLabel?: string };
  export type TableCardRow = {
    id?: string;
    cells: TableCardCell[];
    /**
     * Optional row-level action for the card representation. The action is
     * rendered inside the same card as its source row, so a mobile card never
     * relies on a detached action list to remain reachable.
     */
    href?: string;
    linkLabel?: string;
    linkAriaLabel?: string;
    secondaryActions?: TableCardAction[];
  };

  type RegionNameProps =
    | { label: string; ariaLabel?: never }
    | { label?: never; ariaLabel: string };

  type SharedProps = {
    id?: string;
    headingId?: string;
    scrollInstructionId?: string;
    scrollInstruction?: string;
    detailsLabel?: string;
    class?: string;
    children?: Snippet;
  } & Record<string, unknown>;

  type ScrollProps = {
    mobileMode: 'scroll';
    cardRows?: never;
  };

  type CardsProps = {
    mobileMode: 'cards';
    cardRows: TableCardRow[];
  };

  type PrimitiveProps = RegionNameProps & SharedProps & (ScrollProps | CardsProps);

  let {
    label,
    ariaLabel,
    id: regionId,
    headingId: _headingId,
    scrollInstructionId,
    scrollInstruction: suppliedScrollInstruction,
    detailsLabel: suppliedDetailsLabel,
    mobileMode,
    cardRows,
    class: className = '',
    children,
    ...rest
  }: PrimitiveProps = $props();
  // The defaults follow the page language (the English text used to show in ES/PT).
  const locale = $derived(
    normalizePortalLocale($page.url.searchParams.get('lang') ?? $page.data.locale),
  );
  const scrollInstruction = $derived(
    suppliedScrollInstruction ?? portalText(locale, 'Scroll horizontally to review all columns.'),
  );
  const detailsLabel = $derived(suppliedDetailsLabel ?? portalText(locale, 'Open details'));

  // Svelte's component id is stable across SSR and hydration, unlike a module
  // counter. A caller-provided id remains authoritative when supplied.
  const componentId = $props.id();

  const accessibleName = $derived.by(() => {
    const normalizedLabel = label?.trim() ?? '';
    const normalizedAriaLabel = ariaLabel?.trim() ?? '';
    if (!normalizedLabel && !normalizedAriaLabel) {
      throw new Error('TableRegion requires a non-empty label or ariaLabel.');
    }
    return normalizedLabel || normalizedAriaLabel;
  });

  const stableRegionId = $derived.by(() => {
    const suppliedId = regionId?.trim() ?? '';
    return suppliedId || `table-region-${slug(accessibleName)}-${componentId}`;
  });

  const instructionId = $derived.by(() => {
    const suppliedId = scrollInstructionId?.trim() ?? '';
    const heading = _headingId?.trim() ?? '';
    if (suppliedId && suppliedId !== heading && suppliedId !== stableRegionId) return suppliedId;
    return `${stableRegionId}-scroll-instruction`;
  });

  const normalizedCardRows = $derived.by(() => {
    if (mobileMode !== 'cards') return [] as TableCardRow[];
    if (!Array.isArray(cardRows)) {
      throw new Error(
        'TableRegion cards mode requires structured cardRows with visible label and value text.',
      );
    }

    return cardRows.map((row, rowIndex) => {
      if (!row || !Array.isArray(row.cells)) {
        throw new Error(`TableRegion card row ${rowIndex + 1} must provide a cells array.`);
      }

      return {
        id: typeof row.id === 'string' && row.id.trim() ? row.id.trim() : `${rowIndex + 1}`,
        cells: row.cells.map((cell, cellIndex) => {
          if (!cell || typeof cell !== 'object') {
            throw new Error(
              `TableRegion card row ${rowIndex + 1}, cell ${cellIndex + 1} must provide label and value text.`,
            );
          }
          const normalizedLabel = typeof cell?.label === 'string' ? cell.label.trim() : '';
          if (!normalizedLabel) {
            throw new Error(
              `TableRegion card row ${rowIndex + 1}, cell ${cellIndex + 1} requires a non-empty label.`,
            );
          }
          return {
            label: normalizedLabel,
            href: cell.href,
            ariaLabel: cell.ariaLabel,
            value: typeof cell.value === 'string' ? cell.value : String(cell.value ?? ''),
          };
        }),
        href: typeof row.href === 'string' && row.href.trim() ? row.href.trim() : undefined,
        linkLabel:
          typeof row.linkLabel === 'string' && row.linkLabel.trim()
            ? row.linkLabel.trim()
            : undefined,
        linkAriaLabel:
          typeof row.linkAriaLabel === 'string' && row.linkAriaLabel.trim()
            ? row.linkAriaLabel.trim()
            : undefined,
        secondaryActions: Array.isArray(row.secondaryActions)
          ? row.secondaryActions
              .filter(
                (action): action is TableCardAction =>
                  Boolean(action) &&
                  typeof action.href === 'string' &&
                  action.href.trim().length > 0 &&
                  typeof action.label === 'string' &&
                  action.label.trim().length > 0,
              )
              .map((action) => ({
                href: action.href.trim(),
                label: action.label.trim(),
                ariaLabel:
                  typeof action.ariaLabel === 'string' && action.ariaLabel.trim()
                    ? action.ariaLabel.trim()
                    : undefined,
              }))
          : [],
      };
    });
  });

  const forwarded = $derived.by(() =>
    Object.fromEntries(
      Object.entries(rest).filter(
        ([name]) =>
          ![
            'data-ui',
            'data-table-region',
            'data-mobile-representation',
            'data-card-label-contract',
            'aria-label',
            'aria-labelledby',
            'aria-describedby',
            'role',
            'tabindex',
            'id',
          ].includes(name) &&
          (name.startsWith('data-') || name.startsWith('aria-') || name === 'hidden'),
      ),
    ),
  );

  function slug(value: string): string {
    return (
      value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'data'
    );
  }

  // Z7: "Scroll horizontally…" is shown only while the table really is wider
  // than its region; it stays available to screen readers either way.
  let overflowing = $state(false);
  function trackOverflow(region: HTMLElement) {
    if (typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      overflowing = region.scrollWidth > region.clientWidth + 1;
    };
    const observer = new ResizeObserver(measure);
    const observeChildren = () => {
      observer.observe(region);
      for (const child of Array.from(region.children)) observer.observe(child);
    };
    observeChildren();
    const mutations = new MutationObserver(() => {
      observer.disconnect();
      observeChildren();
      measure();
    });
    mutations.observe(region, { childList: true });
    measure();
    return {
      destroy() {
        observer.disconnect();
        mutations.disconnect();
      },
    };
  }

  function handleKeydown(event: KeyboardEvent): void {
    const region = event.currentTarget as HTMLElement;
    if (region.scrollWidth <= region.clientWidth + 1) return;
    const distance = Math.max(region.clientWidth * 0.8, 160);
    if (event.key === 'ArrowRight') {
      region.scrollBy({ left: distance, behavior: 'auto' });
      event.preventDefault();
    } else if (event.key === 'ArrowLeft') {
      region.scrollBy({ left: -distance, behavior: 'auto' });
      event.preventDefault();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  {...forwarded}
  id={stableRegionId}
  data-ui="table-region"
  data-table-region
  data-mobile-representation={mobileMode}
  data-card-label-contract={mobileMode === 'cards' ? 'cardRows' : undefined}
  class={`ui-table-region ${className}`.trim()}
  role="region"
  aria-label={accessibleName}
  aria-describedby={mobileMode === 'scroll' ? instructionId : undefined}
  tabindex={mobileMode === 'scroll' ? 0 : undefined}
  onkeydown={handleKeydown}
  use:trackOverflow
>
  {#if mobileMode === 'scroll'}
    <p
      class="ui-table-region-instruction"
      class:visually-hidden={!overflowing}
      data-table-overflowing={overflowing ? 'true' : 'false'}
      id={instructionId}
    >
      {scrollInstruction}
    </p>
    {@render children?.()}
  {:else}
    {#if children}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="ui-table-region-desktop"
        data-table-region-desktop
        role="group"
        tabindex="0"
        aria-label={accessibleName}
        aria-describedby={instructionId}
        onkeydown={handleKeydown}
      >
        <p class="ui-table-region-instruction visually-hidden" id={instructionId}>
          {scrollInstruction}
        </p>
        {@render children()}
      </div>
    {/if}
    <div class="ui-table-region-cards" data-table-region-cards>
      {#each normalizedCardRows as row, rowIndex}
        <article data-row={row.id ?? `${rowIndex + 1}`}>
          {#each row.cells as cell, cellIndex}
            {@const labelId = `${stableRegionId}-row-${rowIndex + 1}-cell-${cellIndex + 1}-label`}
            <div data-label={cell.label} aria-labelledby={labelId}>
              <span id={labelId} class="ui-table-region-card-label" data-card-semantic-label>
                {cell.label}
              </span>
              {#if cell.href}
                <a
                  class="ui-table-region-card-value"
                  class:ja-money={('money' in cell ? cell.money : undefined) ?? looksLikeMoneyToken(cell.value)}
                  href={cell.href}
                  aria-label={cell.ariaLabel}>{cell.value}</a
                >
              {:else}
                <span
                  class="ui-table-region-card-value"
                  class:ja-money={('money' in cell ? cell.money : undefined) ?? looksLikeMoneyToken(cell.value)}>{cell.value}</span
                >
              {/if}
            </div>
          {/each}
          {#if row.href}
            <a
              class="ui-table-region-card-action"
              data-card-action
              href={row.href}
              aria-label={row.linkAriaLabel || row.linkLabel || detailsLabel}
            >
              {row.linkLabel || detailsLabel}
            </a>
          {/if}
          {#if row.secondaryActions?.length}
            <div class="ui-table-region-card-secondary-actions" data-card-secondary-actions>
              {#each row.secondaryActions as action}
                <a href={action.href} aria-label={action.ariaLabel || action.label}
                  >{action.label}</a
                >
              {/each}
            </div>
          {/if}
        </article>
      {/each}
    </div>
  {/if}
</div>

<style>
  .ui-table-region-card-action {
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-width: 0;
    min-height: var(--ja-target-min, 2.75rem);
    margin-top: 0.7rem;
    padding: 0.55rem 0.8rem;
    border: 1px solid var(--portal-border-strong, var(--ja-steel, #c4c4bf));
    border-radius: 0.5rem;
    background: var(--portal-surface, var(--ja-white, #fff));
    color: var(--portal-accent, var(--ja-accent, #53524c));
    font: inherit;
    font-weight: 750;
    text-decoration: none;
  }

  /* break-word (not anywhere) keeps an unbreakable token's min-content, and
     amounts carry .ja-money, so long text still breaks but money never does. */
  .ui-table-region-card-value {
    min-width: 0;
    overflow-wrap: break-word;
  }

  .ui-table-region-card-action:hover {
    text-decoration: underline;
  }

  .ui-table-region-card-secondary-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.75rem;
    margin-top: 0.55rem;
  }

  .ui-table-region-card-secondary-actions a {
    display: inline-flex;
    min-height: var(--ja-target-min, 2.75rem);
    align-items: center;
    color: var(--portal-accent, var(--ja-accent, #53524c));
    font-size: 0.82rem;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 0.16em;
  }

  .ui-table-region-card-action:focus-visible,
  .ui-table-region-desktop:focus-visible {
    outline: 3px solid color-mix(in srgb, var(--portal-accent, #53524c) 32%, transparent);
    outline-offset: 2px;
  }
</style>
