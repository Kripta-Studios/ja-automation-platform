<script lang="ts">
  import { base } from '$app/paths';
  import { goto, invalidateAll } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { clockHoursFromMinutes } from '$lib/portal/minute-hours';
  import {
    timeOwnerControlsReason,
    timeOwnerControlsText,
    type TimeOwnerControlsCopyKey,
  } from '$lib/portal/time-owner-controls-copy';

  /**
   * Owner/Finance controls on approved hours (owner request 2026-12-04, BBS Mexico):
   * "Invoiced outside the system" (Owner, Finance), and for the Owner: edit approved hours,
   * reopen as draft or delete. Every action asks for a reason and is audited server-side.
   */
  type Status = {
    externalInvoice: {
      reason: string;
      reference: string | null;
      markedAt: string;
      markedByName: string | null;
    } | null;
    canMarkExternal: boolean;
    markExternalBlock: string | null;
    canRevertExternal: boolean;
    canOwnerEdit: boolean;
    ownerEditBlock: string | null;
    canOwnerManage: boolean;
    ownerManageBlock: string | null;
  };
  let {
    id,
    version,
    status,
    role,
    locale,
    record,
  }: {
    id: string;
    version: number;
    status: Status;
    role: string;
    locale: PortalLocale;
    record: {
      work_date: string;
      category: string;
      minutes: number;
      start_time: string | null;
      end_time: string | null;
      break_minutes: number | null;
      activity_summary: string;
    };
  } = $props();

  const c = (key: TimeOwnerControlsCopyKey, params: Record<string, string | number> = {}) =>
    timeOwnerControlsText(locale, key, params);
  const isOwner = $derived(role === 'owner_admin');
  const dateText = (iso: string) =>
    new Date(iso).toLocaleDateString(
      locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB',
    );

  let busy = $state<string | null>(null);
  let message = $state('');
  let failed = $state(false);
  let activeForm = $state<string | null>(null);

  // "Invoiced outside the system"
  let externalReason = $state('');
  let externalReference = $state('');
  let revertReason = $state('');
  // Owner edit (initial values from the entry; the form is re-created after each save)
  let editDate = $state('');
  let editCategory = $state('regular');
  let editHours = $state('');
  let editUseTimes = $state(false);
  let editStart = $state('');
  let editEnd = $state('');
  let editBreak = $state('');
  let editSummary = $state('');
  let editReason = $state('');
  let manageReason = $state('');

  $effect.pre(() => {
    // Reset the edit form whenever the entry version changes (after a save and reload).
    void version;
    editDate = record.work_date;
    editCategory = record.category;
    editHours = clockHoursFromMinutes(record.minutes);
    editUseTimes = Boolean(record.start_time && record.end_time);
    editStart = record.start_time ?? '';
    editEnd = record.end_time ?? '';
    editBreak = record.break_minutes ? clockHoursFromMinutes(record.break_minutes) : '';
    editSummary = record.activity_summary ?? '';
  });

  /** "7.5" / "7,5" / "7:30" → minutes (null when invalid). */
  function durationMinutes(text: string): number | null {
    const value = text.trim();
    if (!value) return 0;
    const clock = /^(\d{1,2}):([0-5]\d)$/u.exec(value);
    if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
    const decimal = /^(\d{1,2})(?:[.,](\d{1,2}))?$/u.exec(value);
    if (!decimal) return null;
    return (
      Number(decimal[1]) * 60 + Math.round((Number((decimal[2] ?? '').padEnd(2, '0')) * 60) / 100)
    );
  }
  const clockMinutes = (value: string) =>
    /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value)
      ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
      : null;
  const editBreakMinutes = $derived(editUseTimes ? durationMinutes(editBreak) : null);
  const editMinutes = $derived.by(() => {
    if (!editUseTimes) {
      const minutes = durationMinutes(editHours);
      return minutes !== null && minutes > 0 && minutes <= 1440 ? minutes : null;
    }
    const start = clockMinutes(editStart);
    const end = clockMinutes(editEnd);
    if (start === null || end === null || start === end || editBreakMinutes === null) return null;
    const result = ((end - start + 1440) % 1440) - editBreakMinutes;
    return result > 0 ? result : null;
  });

  async function send(operation: string, payload: Record<string, unknown>, reason: string) {
    if (busy) return;
    if (reason.trim().length < 3) {
      failed = true;
      activeForm = operation;
      message = c('reasonRequired');
      return;
    }
    busy = operation;
    activeForm = operation;
    message = c('saving');
    failed = false;
    try {
      const response = await fetch(
        `${base}/app/api/time/${encodeURIComponent(id)}/owner-controls`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ operation, version, reason: reason.trim(), ...payload }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || !body.success) {
        failed = true;
        message = c('failed', {
          reason: timeOwnerControlsReason(locale, body.message ?? String(response.status)),
        });
        return;
      }
      message = c('saved');
      externalReason = '';
      externalReference = '';
      revertReason = '';
      editReason = '';
      manageReason = '';
      if (operation === 'delete') {
        await goto(`${base}/app/time?lang=${encodeURIComponent(locale)}`);
        return;
      }
      await invalidateAll();
    } catch {
      failed = true;
      message = c('failed', { reason: '—' });
    } finally {
      busy = null;
    }
  }

  function submitExternal(event: SubmitEvent) {
    event.preventDefault();
    void send(
      'mark_external',
      externalReference.trim() ? { reference: externalReference.trim() } : {},
      externalReason,
    );
  }
  function submitRevert(event: SubmitEvent) {
    event.preventDefault();
    void send('revert_external', {}, revertReason);
  }
  function submitEdit(event: SubmitEvent) {
    event.preventDefault();
    if (editMinutes === null) {
      failed = true;
      activeForm = 'edit';
      message = c('hoursInvalid');
      return;
    }
    void send(
      'edit',
      {
        workDate: editDate,
        category: editCategory,
        minutes: editMinutes,
        startTime: editUseTimes ? editStart : null,
        endTime: editUseTimes ? editEnd : null,
        breakMinutes: editUseTimes ? (editBreakMinutes ?? 0) : null,
        summary: editSummary.trim(),
      },
      editReason,
    );
  }
  function submitManage(operation: 'reopen' | 'delete') {
    if (operation === 'delete' && manageReason.trim().length >= 3 && !confirm(c('deleteConfirm')))
      return;
    void send(operation, {}, manageReason);
  }
  const showExternal = $derived(
    status.externalInvoice !== null ||
      status.canMarkExternal ||
      status.markExternalBlock !== 'These hours are already non-billable.',
  );
</script>

<section
  class="detail-panel owner-time-controls"
  data-owner-time-controls
  aria-labelledby="owner-time-controls-title"
>
  <h2 id="owner-time-controls-title">{isOwner ? c('titleOwner') : c('titleFinance')}</h2>

  {#if status.externalInvoice}
    <div class="otc-notice" data-external-invoice-active>
      <p>
        <strong>
          {c('externalActive', {
            date: dateText(status.externalInvoice.markedAt),
            by: status.externalInvoice.markedByName
              ? c('by', { name: status.externalInvoice.markedByName })
              : '',
          })}
        </strong>
      </p>
      {#if status.externalInvoice.reference}
        <p>{c('referenceLabel')}: {status.externalInvoice.reference}</p>
      {/if}
      <p>{c('reasonLabel')}: {status.externalInvoice.reason}</p>
    </div>
    {#if status.canRevertExternal}
      <details class="otc-block">
        <summary>{c('revertTitle')}</summary>
        <p class="otc-help">{c('revertIntro')}</p>
        <form class="otc-form" onsubmit={submitRevert}>
          <label>
            <span>{c('reasonLabel')}</span>
            <input
              name="reason"
              maxlength="2000"
              autocomplete="off"
              required
              minlength="3"
              placeholder={c('reasonPlaceholder')}
              bind:value={revertReason}
            />
          </label>
          {#if message && activeForm === 'revert_external'}<p
              class="otc-message"
              class:is-danger={failed}
              role="alert"
            >
              {message}
            </p>{/if}
          <div class="otc-actions">
            <button type="submit" disabled={busy !== null} data-external-invoice-revert
              >{c('revertSubmit')}</button
            >
          </div>
        </form>
      </details>
    {/if}
  {:else if showExternal}
    <details class="otc-block" open={activeForm === 'mark_external'}>
      <summary>{c('externalTitle')}</summary>
      <p class="otc-help">{c('externalIntro')}</p>
      {#if status.canMarkExternal}
        <form class="otc-form" onsubmit={submitExternal}>
          <label>
            <span>{c('externalReference')}</span>
            <input
              name="reference"
              maxlength="200"
              autocomplete="off"
              bind:value={externalReference}
            />
          </label>
          <label>
            <span>{c('reasonLabel')}</span>
            <input
              name="reason"
              maxlength="2000"
              autocomplete="off"
              required
              minlength="3"
              placeholder={c('reasonPlaceholder')}
              bind:value={externalReason}
            />
          </label>
          {#if message && activeForm === 'mark_external'}<p
              class="otc-message"
              class:is-danger={failed}
              role="alert"
            >
              {message}
            </p>{/if}
          <div class="otc-actions">
            <button
              type="submit"
              class="primary-button"
              disabled={busy !== null}
              data-external-invoice-mark>{c('externalSubmit')}</button
            >
          </div>
        </form>
      {:else if status.markExternalBlock}
        <p class="otc-help">
          {c('unavailable', { reason: timeOwnerControlsReason(locale, status.markExternalBlock) })}
        </p>
      {/if}
    </details>
  {/if}

  {#if isOwner}
    <details class="otc-block" open={activeForm === 'edit'}>
      <summary>{c('editTitle')}</summary>
      <p class="otc-help">{c('editIntro')}</p>
      {#if status.canOwnerEdit}
        <form class="otc-form" onsubmit={submitEdit} data-owner-time-edit>
          <div class="otc-grid">
            <label>
              <span>{c('date')}</span>
              <input name="workDate" type="date" required bind:value={editDate} />
            </label>
            <label>
              <span>{c('category')}</span>
              <select name="category" bind:value={editCategory}>
                <option value="regular">{c('work')}</option>
                <option value="overtime">{c('overtime')}</option>
                <option value="travel">{c('travel')}</option>
                <option value="standby">{c('standby')}</option>
                {#if !['regular', 'overtime', 'travel', 'standby'].includes(record.category)}
                  <option value={record.category}>{record.category}</option>
                {/if}
              </select>
            </label>
          </div>
          <label class="otc-check">
            <input type="checkbox" bind:checked={editUseTimes} />
            <span>{c('useTimes')}</span>
          </label>
          {#if editUseTimes}
            <div class="otc-grid">
              <label
                ><span>{c('start')}</span><input
                  name="startTime"
                  type="time"
                  step="60"
                  required
                  bind:value={editStart}
                /></label
              >
              <label
                ><span>{c('end')}</span><input
                  name="endTime"
                  type="time"
                  step="60"
                  required
                  bind:value={editEnd}
                /></label
              >
              <label
                ><span>{c('breakHours')}</span><input
                  name="breakHours"
                  inputmode="decimal"
                  placeholder="0:00"
                  bind:value={editBreak}
                /></label
              >
            </div>
          {:else}
            <label>
              <span>{c('hours')}</span>
              <input
                name="hours"
                inputmode="decimal"
                autocomplete="off"
                required
                bind:value={editHours}
              />
            </label>
          {/if}
          <p class="otc-total" data-owner-time-edit-total>
            {c('total', { hours: editMinutes === null ? '—' : clockHoursFromMinutes(editMinutes) })}
          </p>
          <label>
            <span>{c('summary')}</span>
            <textarea name="summary" rows="2" maxlength="2000" required bind:value={editSummary}
            ></textarea>
          </label>
          <label>
            <span>{c('reasonLabel')}</span>
            <input
              name="reason"
              maxlength="2000"
              autocomplete="off"
              required
              minlength="3"
              placeholder={c('reasonPlaceholder')}
              bind:value={editReason}
            />
          </label>
          {#if message && activeForm === 'edit'}<p
              class="otc-message"
              class:is-danger={failed}
              role="alert"
            >
              {message}
            </p>{/if}
          <div class="otc-actions">
            <button
              type="submit"
              class="primary-button"
              disabled={busy !== null}
              data-owner-time-edit-submit>{c('editSubmit')}</button
            >
          </div>
        </form>
      {:else if status.ownerEditBlock}
        <p class="otc-help">
          {c('unavailable', { reason: timeOwnerControlsReason(locale, status.ownerEditBlock) })}
        </p>
      {/if}
    </details>

    <details class="otc-block" open={activeForm === 'reopen' || activeForm === 'delete'}>
      <summary>{c('manageTitle')}</summary>
      <p class="otc-help">{c('manageIntro')}</p>
      {#if status.canOwnerManage}
        <div class="otc-form">
          <label>
            <span>{c('reasonLabel')}</span>
            <input
              name="reason"
              maxlength="2000"
              autocomplete="off"
              required
              minlength="3"
              placeholder={c('reasonPlaceholder')}
              bind:value={manageReason}
            />
          </label>
          {#if message && (activeForm === 'reopen' || activeForm === 'delete')}<p
              class="otc-message"
              class:is-danger={failed}
              role="alert"
            >
              {message}
            </p>{/if}
          <div class="otc-actions">
            <button
              type="button"
              disabled={busy !== null}
              onclick={() => submitManage('reopen')}
              data-owner-time-reopen>{c('reopenSubmit')}</button
            >
            <button
              type="button"
              class="destructive-button"
              disabled={busy !== null}
              onclick={() => submitManage('delete')}
              data-owner-time-delete>{c('deleteSubmit')}</button
            >
          </div>
        </div>
      {:else if status.ownerManageBlock}
        <p class="otc-help">
          {c('unavailable', { reason: timeOwnerControlsReason(locale, status.ownerManageBlock) })}
        </p>
      {/if}
    </details>
  {/if}
</section>

<style>
  .owner-time-controls {
    display: grid;
    gap: 0.75rem;
  }
  .otc-block {
    padding: 0.85rem 1rem;
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.5rem;
    background: var(--project-surface, #fff);
  }
  .otc-block summary {
    cursor: pointer;
    font-weight: 600;
  }
  .otc-notice {
    padding: 0.75rem 1rem;
    border-radius: 0.5rem;
    background: #eef4fb;
    border: 1px solid #c9dcf0;
  }
  .otc-notice p {
    margin: 0.2rem 0;
    overflow-wrap: anywhere;
  }
  .otc-help {
    margin: 0.5rem 0;
    color: var(--project-muted, #5f5e57);
    font-size: 0.9rem;
  }
  .otc-form {
    display: grid;
    gap: 0.6rem;
    max-width: 34rem;
  }
  .otc-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.6rem;
  }
  .otc-form label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .otc-form label.otc-check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .otc-form input:not([type='checkbox']),
  .otc-form select,
  .otc-form textarea {
    min-height: 2.5rem;
    width: 100%;
    box-sizing: border-box;
  }
  .otc-total {
    margin: 0;
    font-weight: 600;
  }
  .otc-message {
    margin: 0;
    padding: 0.45rem 0.7rem;
    border-radius: 0.4rem;
    background: #e8f5ec;
  }
  .otc-message.is-danger {
    background: #fdecec;
  }
  .otc-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .otc-actions button {
    min-height: 2.75rem;
  }
</style>
