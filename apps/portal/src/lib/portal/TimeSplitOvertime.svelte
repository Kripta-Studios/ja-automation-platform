<script lang="ts">
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { clockHoursFromMinutes } from '$lib/portal/minute-hours';
  import { projectOvertimeText, type ProjectOvertimeCopyKey } from '$lib/portal/project-overtime-copy';

  /**
   * "Split into overtime" (owner request 2026-12-03): Owner and Finance move part of one
   * entry's hours to overtime in one audited action, e.g. 10:30 → 8:00 work + 2:30 overtime.
   */
  let {
    id,
    version,
    minutes,
    approvalState,
    role,
    locale,
  }: {
    id: string;
    version: number;
    minutes: number;
    approvalState: string;
    role: string;
    locale: PortalLocale;
  } = $props();

  const o = (key: ProjectOvertimeCopyKey, params: Record<string, string | number> = {}) =>
    projectOvertimeText(locale, key, params);
  let hoursText = $state('');
  let reason = $state('');
  let busy = $state(false);
  let message = $state('');
  let failed = $state(false);
  let done = $state<{ regularEntryId: string; overtimeEntryId: string } | null>(null);
  // One key per attempt on this page: a retried request replays instead of splitting twice.
  let requestKey = '';

  /** "2.5" / "2,5" / "2:30" → minutes (exact for quarter hours; rounded to the minute). */
  const overtimeMinutes = $derived.by(() => {
    const text = hoursText.trim();
    const clock = /^(\d{1,2}):([0-5]\d)$/u.exec(text);
    if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
    const decimal = /^(\d{1,2})(?:[.,](\d{1,2}))?$/u.exec(text);
    if (!decimal) return null;
    return Number(decimal[1]) * 60 + Math.round((Number((decimal[2] ?? '').padEnd(2, '0')) * 60) / 100);
  });
  const valid = $derived(overtimeMinutes !== null && overtimeMinutes > 0 && overtimeMinutes < minutes);
  const effect = $derived(
    approvalState === 'draft' ? o('splitDraft') : role === 'owner_admin' ? o('splitApprovedOwner') : o('splitApprovedFinance'),
  );

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !valid || overtimeMinutes === null) {
      failed = true;
      message = o('splitInvalid');
      return;
    }
    busy = true;
    message = '';
    requestKey ||= `split-${id.slice(-12)}-${Date.now().toString(36)}`;
    try {
      const response = await fetch(`${base}/app/api/time/${encodeURIComponent(id)}/split-overtime`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          version,
          overtimeMinutes,
          reason: reason.trim() || o('splitReasonDefault'),
          requestKey,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        result?: { regularEntryId: string; overtimeEntryId: string; regularMinutes: number; overtimeMinutes: number };
      };
      if (!response.ok || !body.success || !body.result) {
        failed = true;
        message = o('saveFailed', { reason: body.message ?? String(response.status) });
        return;
      }
      failed = false;
      done = body.result;
      message = o('splitDone', {
        regular: clockHoursFromMinutes(body.result.regularMinutes),
        overtime: clockHoursFromMinutes(body.result.overtimeMinutes),
      });
    } catch {
      failed = true;
      message = o('saveFailed', { reason: '—' });
    } finally {
      busy = false;
    }
  }
</script>

<details class="split-overtime" data-split-overtime>
  <summary>{o('splitTitle')}</summary>
  <p class="split-help">{o('splitIntro')} {effect}</p>
  {#if done}
    <p class="split-message is-success" role="status">{message}</p>
    <p class="split-links">
      <a href={`${base}/app/time/${encodeURIComponent(done.regularEntryId)}?lang=${locale}`}>{clockHoursFromMinutes(minutes - (overtimeMinutes ?? 0))}</a>
      ·
      <a href={`${base}/app/time/${encodeURIComponent(done.overtimeEntryId)}?lang=${locale}`} data-split-overtime-link>{o('splitOpen')}</a>
    </p>
  {:else}
    <form class="split-form" onsubmit={submit}>
      <label>
        <span>{o('splitHours')}</span>
        <input name="overtimeHours" inputmode="decimal" autocomplete="off" placeholder="2.5" required bind:value={hoursText} />
      </label>
      {#if valid && overtimeMinutes !== null}
        <p class="split-preview" data-split-preview>
          {o('splitPreview', {
            total: clockHoursFromMinutes(minutes),
            regular: clockHoursFromMinutes(minutes - overtimeMinutes),
            overtime: clockHoursFromMinutes(overtimeMinutes),
          })}
        </p>
      {/if}
      <label>
        <span>{o('splitReason')}</span>
        <input name="reason" maxlength="2000" autocomplete="off" placeholder={o('splitReasonDefault')} bind:value={reason} />
      </label>
      {#if message}<p class="split-message" class:is-danger={failed} role="alert">{message}</p>{/if}
      <div class="split-actions">
        <button type="submit" class="primary-button" disabled={busy || !valid} data-split-submit>{busy ? o('saving') : o('splitSubmit')}</button>
      </div>
    </form>
  {/if}
</details>

<style>
  .split-overtime {
    margin-top: 1rem;
    padding: 0.85rem 1rem;
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.5rem;
    background: var(--project-surface, #fff);
  }
  .split-overtime summary {
    cursor: pointer;
    font-weight: 600;
  }
  .split-help {
    margin: 0.5rem 0;
    color: var(--project-muted, #5f5e57);
    font-size: 0.9rem;
  }
  .split-form {
    display: grid;
    gap: 0.6rem;
    max-width: 28rem;
  }
  .split-form label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .split-form input {
    min-height: 2.5rem;
    width: 100%;
    box-sizing: border-box;
  }
  .split-preview {
    margin: 0;
    font-weight: 600;
  }
  .split-message {
    margin: 0;
    padding: 0.45rem 0.7rem;
    border-radius: 0.4rem;
    background: #e8f5ec;
  }
  .split-message.is-danger {
    background: #fdecec;
  }
  .split-actions {
    display: flex;
    justify-content: flex-end;
  }
</style>
