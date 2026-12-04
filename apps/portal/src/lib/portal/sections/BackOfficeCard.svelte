<script lang="ts">
  /**
   * R5 Team > person > "Back office" (plan 10, 2.2 and 4; texts plan 12, 4.18).
   * Owner only and only for a finance person (the parent decides; the server re-checks every
   * read and save in BackOfficeAccess). One main switch and the two owner switches; turning
   * "Changes to approved records need my approval" off asks once (offConfirm).
   * Hidden when the database update is missing.
   */
  import { base } from '$app/paths';
  import { onMount } from 'svelte';
  import { backOfficeReason, backOfficeText, type BackOfficeCopyKey } from '../back-office-copy';

  let { personId, personName, locale = 'en' }: { personId: string; personName: string; locale?: string } =
    $props();
  const t = (key: BackOfficeCopyKey, params: Record<string, string | number> = {}) =>
    backOfficeText(locale, key, params);

  type Access = {
    available: boolean;
    eligible: boolean;
    enabled: boolean;
    approvedEditsNeedOwner: boolean;
    seesWorkerPay: boolean;
    version: number | null;
  };
  let access = $state<Access | null>(null);
  let enabled = $state(false);
  let needApproval = $state(true);
  let seePay = $state(false);
  let confirmOff = $state(false);
  let busy = $state(false);
  let message = $state<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const endpoint = $derived(`${base}/app/api/back-office/${encodeURIComponent(personId)}`);
  const dirty = $derived(
    !!access &&
      (enabled !== access.enabled ||
        (enabled &&
          (needApproval !== access.approvedEditsNeedOwner || seePay !== access.seesWorkerPay))),
  );

  function adopt(next: Access) {
    access = next;
    enabled = next.enabled;
    needApproval = next.approvedEditsNeedOwner;
    seePay = next.seesWorkerPay;
  }

  onMount(async () => {
    try {
      const response = await fetch(endpoint, { headers: { accept: 'application/json' } });
      if (!response.ok) return;
      const body = (await response.json()) as { access?: Access };
      if (body.access) adopt(body.access);
    } catch {
      // The card stays hidden; nothing else on the page depends on it.
    }
  });

  async function save() {
    if (!access || busy) return;
    // Switching approval off is a trade of the "only the owner approves" rule: ask once.
    if (enabled && !needApproval && access.approvedEditsNeedOwner !== false && !confirmOff) {
      confirmOff = true;
      return;
    }
    confirmOff = false;
    busy = true;
    message = null;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          enabled,
          approvedEditsNeedOwner: needApproval,
          seesWorkerPay: seePay,
          expectedVersion: access.version,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        access?: Access;
        message?: string;
      };
      if (response.ok && body.access) {
        adopt(body.access);
        message = { tone: 'ok', text: t('saved') };
      } else {
        message = {
          tone: 'error',
          text: body.message ? backOfficeReason(locale, body.message) : t('failed'),
        };
      }
    } catch {
      message = { tone: 'error', text: t('failed') };
    } finally {
      busy = false;
    }
  }
</script>

{#if access?.available && access.eligible}
  <section class="bo-card" aria-labelledby={`bo-title-${personId}`} data-back-office-card>
    <h3 id={`bo-title-${personId}`}>{t('role')}</h3>
    <p class="bo-help">{t('roleHelp')}</p>
    <label class="bo-switch">
      <input type="checkbox" bind:checked={enabled} data-back-office-enabled />
      <span>{t('switchRole')}</span>
    </label>
    {#if enabled}
      <div class="bo-sub">
        <label class="bo-switch">
          <input type="checkbox" bind:checked={needApproval} data-back-office-need-approval />
          <span>{t('needApproval')}</span>
        </label>
        <p class="bo-help">{t('needApprovalHelp')}</p>
        <label class="bo-switch">
          <input type="checkbox" bind:checked={seePay} data-back-office-see-pay />
          <span>{t('seePay')}</span>
        </label>
        <p class="bo-help">{t('seePayHelp')}</p>
      </div>
    {/if}
    {#if confirmOff}
      <div class="bo-confirm" role="alertdialog" aria-labelledby={`bo-confirm-${personId}`}>
        <strong id={`bo-confirm-${personId}`}>{t('offConfirm', { name: personName })}</strong>
        <p>{t('offConfirmBody')}</p>
        <div class="bo-actions">
          <button type="button" class="bo-primary" onclick={save} disabled={busy}
            >{t('offConfirmYes')}</button
          >
          <button type="button" class="bo-secondary" onclick={() => (confirmOff = false)}
            >{t('cancel')}</button
          >
        </div>
      </div>
    {:else}
      <div class="bo-actions">
        <button type="button" class="bo-primary" onclick={save} disabled={!dirty || busy}
          >{busy ? t('saving') : t('save')}</button
        >
      </div>
    {/if}
    {#if message}
      <p class="bo-message" class:bo-message--error={message.tone === 'error'} role="status">
        {message.text}
      </p>
    {/if}
  </section>
{/if}

<style>
  .bo-card {
    display: grid;
    gap: 0.6rem;
    padding: 1rem;
    border: 1px solid var(--portal-border, #d6dce1);
    border-radius: 0.75rem;
    background: var(--portal-surface, #fff);
    min-width: 0;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
  }
  .bo-help {
    margin: 0;
    color: var(--portal-muted, #5b6670);
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }
  .bo-sub {
    display: grid;
    gap: 0.4rem;
    padding-left: 0.25rem;
    border-left: 3px solid var(--portal-border, #d6dce1);
    padding-inline-start: 0.75rem;
  }
  .bo-switch {
    display: flex;
    gap: 0.6rem;
    align-items: flex-start;
    font-weight: 600;
    min-height: 44px;
    align-items: center;
  }
  .bo-switch input {
    width: 1.25rem;
    height: 1.25rem;
    flex: none;
  }
  .bo-confirm {
    display: grid;
    gap: 0.5rem;
    padding: 0.75rem;
    border-radius: 0.5rem;
    background: #fff7e6;
    color: #5c3d00;
  }
  .bo-confirm p {
    margin: 0;
  }
  .bo-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .bo-primary,
  .bo-secondary {
    min-height: 44px;
    padding: 0.5rem 1rem;
    border-radius: 0.5rem;
    font: inherit;
    cursor: pointer;
  }
  .bo-primary {
    border: 0;
    background: var(--portal-accent, #0b5cad);
    color: #fff;
  }
  .bo-primary:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .bo-secondary {
    border: 1px solid var(--portal-border, #d6dce1);
    background: transparent;
  }
  .bo-message {
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    background: #eaf6ee;
    color: #17562f;
  }
  .bo-message--error {
    background: #fdecec;
    color: #8a1c1c;
  }
  @media (max-width: 420px) {
    .bo-actions > button {
      flex: 1 1 100%;
    }
  }
</style>
