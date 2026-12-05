<script lang="ts">
  let { label, text }: { label: string; text: string } = $props();
  const id = $props.id();
  let open = $state(false);
</script>

<button
  type="button"
  class="metric-explanation-trigger"
  aria-label={label}
  aria-controls={id}
  aria-expanded={open}
  aria-describedby={open ? id : undefined}
  popovertarget={id}
><span aria-hidden="true">?</span></button>
<span
  {id}
  popover="auto"
  class="metric-explanation-body"
  role="note"
  ontoggle={(event) => (open = event.newState === 'open')}
>{text}</span>

<style>
  .metric-explanation-trigger {
    display: inline-grid;
    place-items: center;
    vertical-align: middle;
    inline-size: 1.75rem;
    block-size: 1.75rem;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ja-steel, #475569);
    cursor: pointer;
  }
  .metric-explanation-trigger span {
    display: grid;
    place-items: center;
    inline-size: 1rem;
    block-size: 1rem;
    border: 1px solid currentColor;
    border-radius: 50%;
    font: 600 0.75rem/1 system-ui, sans-serif;
  }
  .metric-explanation-trigger:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 1px;
    border-radius: 0.25rem;
  }
  .metric-explanation-body {
    box-sizing: border-box;
    position: fixed;
    inset: 0;
    margin: auto;
    inline-size: max-content;
    max-inline-size: min(22rem, calc(100vw - 2rem));
    block-size: fit-content;
    padding: 0.75rem 1rem;
    border: 1px solid var(--ja-border, #cbd5e1);
    border-radius: 0.5rem;
    background: var(--ja-surface, white);
    color: var(--ja-ink, #17212b);
    box-shadow: 0 0.25rem 1rem #0002;
    font: 400 0.875rem/1.5 system-ui, sans-serif;
    text-align: start;
    text-transform: none;
    letter-spacing: normal;
    white-space: normal;
  }
  @supports (position-area: bottom) {
    .metric-explanation-body {
      inset: auto;
      margin: 0.25rem;
      position-area: bottom span-right;
      position-try-fallbacks: flip-inline, flip-block, flip-block flip-inline;
    }
  }
</style>
