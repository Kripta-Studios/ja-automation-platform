<script lang="ts">
  import HistoricalOvertimeForm from './HistoricalOvertimeForm.svelte';
  import { onMount } from 'svelte';
  import { base } from '$app/paths';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { journeyMoney } from '../project-invoice-journey';
  import {
    overtimeWeekday,
    projectOvertimeText,
    type ProjectOvertimeCopyKey,
  } from '../project-overtime-copy';

  /**
   * Project "Overtime and double time" card (owner request 2026-12-03, KHS / Middle East;
   * R1 two sides): the project-wide overtime rules with a Client pays / Worker gets column,
   * effective-dated. The worker gets regular hours unless a worker multiplier is set
   * explicitly. Owner and Finance change them (or copy them from another project of the same
   * client); the auditor reads them.
   */
  type Policy = {
    id: string;
    historical?: boolean;
    effectiveTo?: string | null;
    version: number;
    effectiveFrom: string;
    overtimeEnabled: boolean;
    overtimeThresholdMinutes: number | null;
    weeklyThresholdMinutes: number | null;
    weekStartDay: number;
    doubleTimeWeekdays: number[];
    doubleTimeMultiplierBps: number | null;
    clientOvertimeMethod: 'rate_card' | 'multiplier' | 'fixed_rate';
    clientOvertimeMultiplierBps: number | null;
    clientOvertimeRateMinor: number | null;
    workerOvertimePay: 'flat' | 'multiplier';
    workerOvertimeMultiplierBps: number | null;
    overtimeRuleSet: boolean;
  };
  type CopySource = { id: string; name: string; hasRules: boolean };
  type State = {
    currency: string;
    minorDigits: number;
    canEdit: boolean;
    canCorrectHistory: boolean;
    current: Policy | null;
    policies: Policy[];
    copySources: CopySource[];
  };

  let { projectId, locale }: { projectId: string; locale: PortalLocale } = $props();
  const o = (key: ProjectOvertimeCopyKey, params: Record<string, string | number> = {}) =>
    projectOvertimeText(locale, key, params);
  const api = $derived(`${base}/app/api/projects/${encodeURIComponent(projectId)}/overtime`);

  let data = $state<State | null>(null);
  let loadError = $state(false);
  let editing = $state(false);
  let saving = $state(false);
  let message = $state('');
  let messageKind = $state<'success' | 'danger'>('success');

  // Form values (text for exact decimal input; the server converts them without floats).
  let dailyLimit = $state('');
  let weeklyLimit = $state('');
  let weekStartDay = $state(1);
  let doubleDays = $state<number[]>([]);
  let doubleMultiplier = $state('2');
  let clientMethod = $state<'rate_card' | 'multiplier' | 'fixed_rate'>('rate_card');
  let clientMultiplier = $state('1.5');
  let clientRate = $state('');
  let workerPay = $state<'flat' | 'multiplier'>('flat');
  let workerMultiplier = $state('1.5');
  let effectiveFrom = $state('');
  let copyOpen = $state(false);
  let copyFrom = $state('');
  let copyDate = $state('');
  let copying = $state(false);

  const days = [6, 0, 1, 2, 3, 4, 5];
  const hoursText = (minutes: number) => {
    const whole = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (!rest) return String(whole);
    const hundredths = Math.round((rest * 100) / 60);
    return `${whole}.${String(hundredths).padStart(2, '0').replace(/0$/u, '')}`;
  };
  const bpsText = (bps: number | null) => {
    if (bps === null) return '';
    const whole = Math.floor(bps / 10_000);
    const fraction = String(bps % 10_000).padStart(4, '0').replace(/0+$/u, '');
    return fraction ? `${whole}.${fraction}` : String(whole);
  };
  const shown = (value: string) => (locale === 'en' ? value : value.replace('.', ','));
  const money = (minor: number | null) =>
    minor === null ? '—' : journeyMoney(String(minor), data?.currency ?? '', locale);
  /** Exact minor units → "75.00" (integer arithmetic). */
  const plainAmount = (minor: number) => {
    const digits = data?.minorDigits ?? 2;
    if (!digits) return String(minor);
    const scale = 10 ** digits;
    return `${Math.floor(minor / scale)}.${String(minor % scale).padStart(digits, '0')}`;
  };
  const today = new Date().toISOString().slice(0, 10);
  const nextDay = (date: string) =>
    new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const tail = $derived(data?.policies.find((policy) => !policy.historical) ?? null);
  const minDate = $derived(tail ? nextDay(tail.effectiveFrom) : '');

  function priceText(policy: Policy): string {
    if (policy.clientOvertimeMethod === 'multiplier')
      return o('priceMultiplierValue', { value: shown(bpsText(policy.clientOvertimeMultiplierBps)) });
    if (policy.clientOvertimeMethod === 'fixed_rate')
      return o('priceFixedValue', { amount: money(policy.clientOvertimeRateMinor) });
    return o('priceRateCard');
  }
  function workerText(policy: Policy): string {
    return policy.workerOvertimePay === 'multiplier'
      ? o('workerMultiplierValue', { value: shown(bpsText(policy.workerOvertimeMultiplierBps)) })
      : o('optSame');
  }
  function doubleClientText(policy: Policy): string {
    return policy.doubleTimeWeekdays.length
      ? o('workerMultiplierValue', { value: shown(bpsText(policy.doubleTimeMultiplierBps)) })
      : '—';
  }
  function daysText(policy: Policy): string {
    if (!policy.doubleTimeWeekdays.length) return o('noDays');
    return `${policy.doubleTimeWeekdays.map((day) => overtimeWeekday(locale, day)).join(', ')} · ${o('timesValue', { value: shown(bpsText(policy.doubleTimeMultiplierBps)) })}`;
  }

  async function load() {
    loadError = false;
    try {
      const response = await fetch(api, { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as State & { success: boolean };
      data = stateOf(body);
    } catch {
      loadError = true;
    }
  }
  onMount(load);

  function stateOf(body: Partial<State>): State {
    return {
      currency: body.currency ?? data?.currency ?? '',
      minorDigits: body.minorDigits ?? data?.minorDigits ?? 2,
      canCorrectHistory: body.canCorrectHistory ?? false,
      canEdit: body.canEdit ?? data?.canEdit ?? false,
      current: body.current ?? null,
      policies: body.policies ?? [],
      copySources: body.copySources ?? [],
    };
  }

  function openCopy() {
    copyFrom = data?.copySources[0]?.id ?? '';
    copyDate = tail ? (minDate > today ? minDate : today) : today;
    message = '';
    copyOpen = true;
  }

  async function copyRules(event: SubmitEvent) {
    event.preventDefault();
    if (copying || !copyFrom) return;
    copying = true;
    message = '';
    const source = data?.copySources.find((item) => item.id === copyFrom);
    try {
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ copyFromProjectId: copyFrom, effectiveFrom: copyDate }),
      });
      const body = (await response.json().catch(() => ({}))) as Partial<State> & {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || !body.success) {
        messageKind = 'danger';
        message = o('saveFailed', { reason: body.message ?? String(response.status) });
        return;
      }
      data = stateOf(body);
      copyOpen = false;
      messageKind = 'success';
      message = o('copyRulesDone', { project: source?.name ?? '', date: copyDate });
    } catch {
      messageKind = 'danger';
      message = o('saveFailed', { reason: '—' });
    } finally {
      copying = false;
    }
  }

  function openEditor() {
    const current = tail;
    dailyLimit = current?.overtimeEnabled && current.overtimeThresholdMinutes ? hoursText(current.overtimeThresholdMinutes) : '';
    weeklyLimit = current?.weeklyThresholdMinutes ? hoursText(current.weeklyThresholdMinutes) : '';
    weekStartDay = current?.weekStartDay ?? 1;
    doubleDays = [...(current?.doubleTimeWeekdays ?? [])];
    doubleMultiplier = current?.doubleTimeMultiplierBps ? bpsText(current.doubleTimeMultiplierBps) : '2';
    clientMethod = current?.clientOvertimeMethod ?? 'rate_card';
    clientMultiplier = current?.clientOvertimeMultiplierBps ? bpsText(current.clientOvertimeMultiplierBps) : '1.5';
    clientRate = current?.clientOvertimeRateMinor ? plainAmount(current.clientOvertimeRateMinor) : '';
    workerPay = current?.workerOvertimePay ?? 'flat';
    workerMultiplier = current?.workerOvertimeMultiplierBps ? bpsText(current.workerOvertimeMultiplierBps) : '1.5';
    copyOpen = false;
    effectiveFrom = current ? (minDate > today ? minDate : today) : today;
    message = '';
    editing = true;
  }

  function toggleDay(day: number, checked: boolean) {
    const next = doubleDays.filter((value) => value !== day);
    doubleDays = checked ? [...next, day].sort() : next;
    // Suggest Saturday–Friday style weeks: the week starts the day after the premium day.
    if (checked && doubleDays.length === 1) weekStartDay = (day + 1) % 7;
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    message = '';
    const decimal = (value: string) => (value.trim() ? value.trim().replace(',', '.') : null);
    try {
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          effectiveFrom,
          dailyLimitHours: decimal(dailyLimit),
          weeklyLimitHours: decimal(weeklyLimit),
          weekStartDay: Number(weekStartDay),
          doubleTimeWeekdays: doubleDays,
          doubleTimeMultiplier: doubleDays.length ? decimal(doubleMultiplier) : null,
          clientOvertimeMethod: clientMethod,
          clientOvertimeMultiplier: clientMethod === 'multiplier' ? decimal(clientMultiplier) : null,
          clientOvertimeRate: clientMethod === 'fixed_rate' ? decimal(clientRate) : null,
          workerOvertimePay: workerPay,
          workerOvertimeMultiplier: workerPay === 'multiplier' ? decimal(workerMultiplier) : null,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as Partial<State> & {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || !body.success) {
        messageKind = 'danger';
        message = o('saveFailed', { reason: body.message ?? String(response.status) });
        return;
      }
      data = stateOf({ ...body, canEdit: body.canEdit ?? true });
      editing = false;
      messageKind = 'success';
      message = o('saved');
    } catch {
      messageKind = 'danger';
      message = o('saveFailed', { reason: '—' });
    } finally {
      saving = false;
    }
  }
</script>

<section class="project-surface overtime-card" aria-labelledby="project-overtime-title" id="project-overtime" data-project-overtime>
  <div class="surface-heading">
    <div>
      <h2 id="project-overtime-title">{o('title')}</h2>
    </div>
    {#if data && !data.canEdit}<span class="read-only-note">{o('readOnly')}</span>{/if}
  </div>
  <p class="surface-intro">{o('intro')}</p>

  {#if loadError}
    <p class="overtime-message is-danger" role="alert">{o('loadFailed')}</p>
  {:else if !data}
    <p class="overtime-muted">{o('loading')}</p>
  {:else}
    {#if data.current && data.current.overtimeRuleSet}
      <p class="overtime-status" data-overtime-status="on">{o('statusOn')}</p>
    {:else}
      <p class="overtime-muted" data-overtime-status="off" data-overtime-none>{o('noRule')}</p>
    {/if}
    {#if data.current}
      {@const policy = data.current}
      <dl class="overtime-facts" data-overtime-current>
        <div>
          <dt>{o('effectiveFrom')}</dt>
          <dd>{policy.effectiveFrom}</dd>
        </div>
        <div>
          <dt>{o('weeklyLimit')}</dt>
          <dd>{policy.weeklyThresholdMinutes ? o('perWeekValue', { hours: shown(hoursText(policy.weeklyThresholdMinutes)) }) : o('noLimit')}</dd>
        </div>
        <div>
          <dt>{o('weekStarts')}</dt>
          <dd>{overtimeWeekday(locale, policy.weekStartDay)}</dd>
        </div>
        <div>
          <dt>{o('dailyLimit')}</dt>
          <dd>{policy.overtimeEnabled && policy.overtimeThresholdMinutes ? o('perDayValue', { hours: shown(hoursText(policy.overtimeThresholdMinutes)) }) : o('noLimit')}</dd>
        </div>
        <div>
          <dt>{o('doubleTimeDays')}</dt>
          <dd>{daysText(policy)}</dd>
        </div>
      </dl>
      <div class="overtime-sides" role="table" aria-label={o('title')} data-overtime-sides>
        <div class="overtime-sides-row is-head" role="row">
          <span role="columnheader"></span>
          <span role="columnheader">{o('columnClient')}</span>
          <span role="columnheader">{o('columnWorker')}</span>
        </div>
        <div class="overtime-sides-row" role="row">
          <span role="rowheader">{o('rowOvertime')}</span>
          <span role="cell" data-label={o('columnClient')}>{priceText(policy)}</span>
          <span role="cell" data-label={o('columnWorker')} data-overtime-worker>{workerText(policy)}</span>
        </div>
        {#if policy.doubleTimeWeekdays.length}
          <div class="overtime-sides-row" role="row">
            <span role="rowheader">{o('rowDouble')}</span>
            <span role="cell" data-label={o('columnClient')}>{doubleClientText(policy)}</span>
            <span role="cell" data-label={o('columnWorker')}>{workerText(policy)}</span>
          </div>
        {/if}
      </div>
      <p class="overtime-muted">{policy.workerOvertimePay === 'multiplier' ? o('workerSplit') : o('workerPlain')}</p>
    {/if}

    <details class="overtime-how">
      <summary>{o('howTitle')}</summary>
      <ul>
        <li>{o('how1')}</li>
        <li>{o('how2')}</li>
        <li>{o('how3')}</li>
        <li>{o('how4')}</li>
      </ul>
    </details>

    {#if message}
      <p class="overtime-message is-{messageKind}" role={messageKind === 'danger' ? 'alert' : 'status'}>{message}</p>
    {/if}

    {#if data.canEdit && !editing && !copyOpen}
      <div class="overtime-actions is-start">
        <button type="button" class="secondary-button" onclick={openEditor} data-overtime-edit>{o('edit')}</button>
        {#if data.copySources.length}
          <button type="button" class="secondary-button" onclick={openCopy} data-overtime-copy>{o('copyRules')}</button>
        {/if}
      </div>
    {/if}

    {#if data.canCorrectHistory && data.copySources.length && tail && !editing && !copyOpen}
      <HistoricalOvertimeForm {api} {locale} sources={data.copySources} currency={data.currency} onSaved={load} />
    {/if}

    {#if copyOpen && data.canEdit}
      <form class="overtime-form overtime-group" onsubmit={copyRules} data-overtime-copy-form>
        <strong>{o('copyRules')}</strong>
        <small>{o('copyHelp')}</small>
        <label>
          <span>{o('copyFrom')}</span>
          <select name="copyFromProjectId" required bind:value={copyFrom}>
            {#each data.copySources as source (source.id)}
              <option value={source.id}>{source.name}</option>
            {/each}
          </select>
        </label>
        <label class="overtime-date">
          <span>{o('effectiveFrom')}</span>
          <input type="date" name="effectiveFrom" required min={minDate || undefined} bind:value={copyDate} />
          {#if tail}<small>{o('effectiveHelp', { date: tail.effectiveFrom })}</small>{/if}
        </label>
        <div class="overtime-actions">
          <button type="button" class="secondary-button" onclick={() => (copyOpen = false)}>{o('cancel')}</button>
          <button type="submit" class="primary-button" disabled={copying || !copyFrom}>{copying ? o('saving') : o('copySubmit')}</button>
        </div>
      </form>
    {/if}

    {#if editing}
      <form class="overtime-form" onsubmit={save} data-overtime-form>
        <div class="overtime-row">
          <label>
            <span>{o('weeklyLimitField')}</span>
            <input name="weeklyLimit" inputmode="decimal" autocomplete="off" placeholder="40" bind:value={weeklyLimit} />
          </label>
          <label>
            <span>{o('weekStarts')}</span>
            <select name="weekStartDay" bind:value={weekStartDay}>
              {#each days as day (day)}
                <option value={day}>{overtimeWeekday(locale, day)}</option>
              {/each}
            </select>
            <small>{o('weekStartHelp')}</small>
          </label>
          <label>
            <span>{o('dailyLimitField')}</span>
            <input name="dailyLimit" inputmode="decimal" autocomplete="off" placeholder="10" bind:value={dailyLimit} />
          </label>
        </div>

        <fieldset class="overtime-group">
          <legend>{o('doubleTimeDaysField')}</legend>
          <div class="overtime-days">
            {#each days as day (day)}
              <label class="overtime-check">
                <input
                  type="checkbox"
                  name="doubleTimeDay"
                  value={day}
                  checked={doubleDays.includes(day)}
                  onchange={(event) => toggleDay(day, (event.currentTarget as HTMLInputElement).checked)}
                />
                {overtimeWeekday(locale, day)}
              </label>
            {/each}
          </div>
          {#if doubleDays.length}
            <label>
              <span>{o('doubleTimeMultiplier')} · {o('multiplierField')}</span>
              <input name="doubleTimeMultiplier" inputmode="decimal" autocomplete="off" required bind:value={doubleMultiplier} />
            </label>
          {/if}
        </fieldset>

        <div class="overtime-side-columns">
        <fieldset class="overtime-group">
          <legend>{o('columnClient')} · {o('rowOvertime')}</legend>
          <label class="overtime-check">
            <input type="radio" name="clientMethod" value="rate_card" bind:group={clientMethod} />
            {o('priceRateCard')}
          </label>
          <label class="overtime-check">
            <input type="radio" name="clientMethod" value="multiplier" bind:group={clientMethod} />
            {o('priceMultiplier')}
          </label>
          {#if clientMethod === 'multiplier'}
            <label>
              <span>{o('multiplierField')}</span>
              <input name="clientMultiplier" inputmode="decimal" autocomplete="off" required bind:value={clientMultiplier} />
            </label>
          {/if}
          <label class="overtime-check">
            <input type="radio" name="clientMethod" value="fixed_rate" bind:group={clientMethod} />
            {o('priceFixed')}
          </label>
          {#if clientMethod === 'fixed_rate'}
            <label>
              <span>{o('fixedRateField', { currency: data.currency })}</span>
              <input name="clientRate" inputmode="decimal" autocomplete="off" placeholder="75.00" required bind:value={clientRate} />
            </label>
          {/if}
        </fieldset>

        <fieldset class="overtime-group" data-overtime-worker-form>
          <legend>{o('columnWorker')} · {o('rowOvertime')} / {o('rowDouble')}</legend>
          <label class="overtime-check">
            <input type="radio" name="workerPay" value="flat" bind:group={workerPay} />
            {o('optSame')}
          </label>
          <label class="overtime-check">
            <input type="radio" name="workerPay" value="multiplier" bind:group={workerPay} />
            {o('optMultiplier')}
          </label>
          {#if workerPay === 'multiplier'}
            <label>
              <span>{o('multiplierField')}</span>
              <input name="workerMultiplier" inputmode="decimal" autocomplete="off" required bind:value={workerMultiplier} />
            </label>
          {/if}
          <small>{o('workerHelp')}</small>
        </fieldset>
        </div>

        <label class="overtime-date">
          <span>{o('effectiveFrom')}</span>
          <input type="date" name="effectiveFrom" required min={minDate || undefined} bind:value={effectiveFrom} />
          {#if tail}<small>{o('effectiveHelp', { date: tail.effectiveFrom })}</small>{/if}
        </label>

        <div class="overtime-actions">
          <button type="button" class="secondary-button" onclick={() => (editing = false)}>{o('cancel')}</button>
          <button type="submit" class="primary-button" disabled={saving} data-overtime-save>{saving ? o('saving') : o('save')}</button>
        </div>
      </form>
    {/if}

    {#if data.policies.length > 1}
      <details class="overtime-how">
        <summary>{o('history')}</summary>
        <ul>
          {#each data.policies.slice(1) as policy (policy.id)}
            <li>
              {o('since', { date: policy.effectiveFrom })}:
              {policy.weeklyThresholdMinutes ? o('perWeekValue', { hours: shown(hoursText(policy.weeklyThresholdMinutes)) }) : o('noLimit')}
              · {daysText(policy)} · {o('columnClient')}: {priceText(policy)} · {o('columnWorker')}: {workerText(policy)}
            </li>
          {/each}
        </ul>
      </details>
    {/if}
  {/if}
</section>

<style>
  .overtime-card {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }
  .overtime-facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0.6rem 1rem;
    margin: 0;
  }
  .overtime-facts div {
    min-width: 0;
  }
  .overtime-facts dt {
    color: var(--project-muted, #6b6a63);
    font-size: 0.85rem;
  }
  .overtime-facts dd {
    margin: 0.1rem 0 0;
    font-weight: 600;
    overflow-wrap: break-word;
  }
  .overtime-muted,
  .overtime-group small,
  .overtime-row small,
  .overtime-date small {
    margin: 0;
    color: var(--project-muted, #6b6a63);
    font-size: 0.85rem;
  }
  .overtime-how summary {
    cursor: pointer;
    font-weight: 600;
  }
  .overtime-how ul {
    margin: 0.4rem 0 0;
    padding-left: 1.2rem;
    display: grid;
    gap: 0.3rem;
  }
  .overtime-form {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }
  .overtime-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
    gap: 0.75rem;
  }
  .overtime-form label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .overtime-form input:not([type='checkbox']):not([type='radio']),
  .overtime-form select {
    min-height: 2.5rem;
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
  }
  .overtime-group {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
    margin: 0;
    padding: 0.75rem;
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.5rem;
  }
  .overtime-group legend {
    padding: 0 0.25rem;
    font-weight: 600;
  }
  .overtime-days {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
  }
  .overtime-form .overtime-check {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-height: 2.25rem;
  }
  .overtime-date {
    max-width: 20rem;
  }
  .overtime-status {
    margin: 0;
    font-weight: 600;
  }
  .overtime-side-columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
    gap: 0.75rem;
    min-width: 0;
  }
  .overtime-sides {
    display: grid;
    min-width: 0;
    border: 1px solid var(--project-line, #e4e4e2);
    border-radius: 0.5rem;
  }
  .overtime-sides-row {
    display: grid;
    grid-template-columns: minmax(7rem, 0.8fr) 1fr 1fr;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    min-width: 0;
    /* break-word, not anywhere: amounts keep their width (never split). */
    overflow-wrap: break-word;
  }
  .overtime-sides-row + .overtime-sides-row {
    border-top: 1px solid var(--project-line, #e4e4e2);
  }
  .overtime-sides-row.is-head {
    color: var(--project-muted, #6b6a63);
    font-size: 0.85rem;
  }
  .overtime-sides-row [role='rowheader'] {
    font-weight: 600;
  }
  @media (max-width: 40rem) {
    .overtime-sides-row {
      grid-template-columns: 1fr;
      gap: 0.2rem;
    }
    .overtime-sides-row.is-head {
      display: none;
    }
    .overtime-sides-row [role='cell']::before {
      content: attr(data-label) ': ';
      color: var(--project-muted, #6b6a63);
    }
  }
  .overtime-actions.is-start {
    justify-content: flex-start;
  }
  .overtime-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .overtime-message {
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-radius: 0.4rem;
  }
  .overtime-message.is-success {
    background: var(--project-success-bg, #e8f5ec);
  }
  .overtime-message.is-danger {
    background: var(--project-danger-bg, #fdecec);
  }
</style>
