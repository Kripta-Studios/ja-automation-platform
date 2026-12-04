<script lang="ts">
  /**
   * R5 message sheet (plan 10, 5.1; texts plan 12, 4.19) with the confirmation step Álvaro
   * required on 2026-12-04: "Check and send" asks the server for a preview (who gets it, who is
   * skipped and why, the text, the channel and, with the e-mail tick, every e-mail exactly as
   * it will leave: To, CC, subject, text, attachments). Only "Yes, send" sends, and with an
   * e-mail it carries emailConfirmed: true and the preview fingerprint; the server refuses an
   * e-mail without them. The e-mail tick starts off on every open and is never remembered.
   */
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import { tick } from 'svelte';
  import { workerMessageSentence, type WorkerMessageTopic } from '@ja/domain';
  import {
    workerMessagesReason,
    workerMessagesText,
    type WorkerMessagesCopyKey,
  } from '../worker-messages-copy';

  type Person = { id: string; name: string };
  type Project = { id: string; name: string };
  type Preview = {
    topic: WorkerMessageTopic;
    projectName: string | null;
    dateFrom: string | null;
    dateTo: string | null;
    body: string | null;
    recipients: Array<{ userId: string; name: string; skipped: string | null; hasEmail: boolean }>;
    // The canonical EmailPreview of @ja/database (core/email-preview.ts) plus the recipient id.
    emails: Array<{
      userId: string;
      kind: 'worker-message';
      to: string[];
      cc: string[];
      subject: string;
      body: string;
      attachments: Array<{ filename: string; byteLength: number; sha256: string }>;
    }>;
    emailFingerprint: string | null;
  };

  let {
    recipients,
    projects = [],
    projectId = null,
    topic: initialTopic = 'hours',
    dateFrom: initialFrom = null,
    dateTo: initialTo = null,
    locale = 'en',
    onclose,
    onsent,
  }: {
    recipients: Person[];
    projects?: Project[];
    projectId?: string | null;
    topic?: WorkerMessageTopic;
    dateFrom?: string | null;
    dateTo?: string | null;
    locale?: string;
    onclose: () => void;
    onsent?: (count: number) => void;
  } = $props();

  const t = (key: WorkerMessagesCopyKey, params: Record<string, string | number> = {}) =>
    workerMessagesText(locale, key, params);
  const uid = $props.id();
  const newRequestId = () =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

  // svelte-ignore state_referenced_locally
  let topic = $state<WorkerMessageTopic>(initialTopic);
  // svelte-ignore state_referenced_locally
  let project = $state<string>(projectId ?? '');
  // svelte-ignore state_referenced_locally
  let dateFrom = $state<string>(initialFrom ?? '');
  // svelte-ignore state_referenced_locally
  let dateTo = $state<string>(initialTo ?? '');
  let body = $state('');
  let emailCopy = $state(false);
  // svelte-ignore state_referenced_locally
  let emailLocale = $state<'en' | 'es' | 'pt'>(
    locale === 'es' || locale === 'pt' ? locale : 'en',
  );
  let step = $state<'form' | 'confirm'>('form');
  let preview = $state<Preview | null>(null);
  let busy = $state(false);
  let error = $state('');
  let requestId = newRequestId();
  let dialog: HTMLElement | undefined = $state();

  const bodyLength = $derived([...body.trim()].length);
  const tooLong = $derived(bodyLength > 500);
  const topics: Array<[WorkerMessageTopic, WorkerMessagesCopyKey]> = [
    ['hours', 'topicHours'],
    ['expenses', 'topicExpenses'],
    ['daily_report', 'topicReport'],
    ['other', 'topicOther'],
  ];
  const title = $derived(
    recipients.length === 1
      ? t('sheetTitle', { name: recipients[0]!.name })
      : t('sheetTitleMany', { count: recipients.length }),
  );
  const willSend = $derived(preview ? preview.recipients.filter((row) => !row.skipped) : []);
  const skipped = $derived(preview ? preview.recipients.filter((row) => row.skipped) : []);
  const sentence = $derived(preview ? workerMessageSentence(locale, preview) : null);

  function payload(confirmed: boolean) {
    return {
      requestId,
      recipients: recipients.map((person) => person.id),
      projectId: project || null,
      topic,
      dateFrom: dateFrom || null,
      dateTo: dateTo || null,
      body: body.trim() ? body : null,
      emailCopy,
      emailLocale,
      ...(confirmed && preview?.emailFingerprint
        ? { emailConfirmed: true, emailFingerprint: preview.emailFingerprint }
        : {}),
    };
  }

  async function post(path: string, data: unknown) {
    const response = await fetch(`${base}/app/api/worker-messages${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(data),
    });
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: response.ok, json };
  }

  async function check() {
    if (busy || tooLong) return;
    busy = true;
    error = '';
    try {
      const { ok, json } = await post('/preview', payload(false));
      if (!ok) {
        error = json.message ? workerMessagesReason(locale, String(json.message)) : t('failed');
        return;
      }
      preview = json.preview as Preview;
      step = 'confirm';
      await tick();
      dialog?.querySelector<HTMLElement>('[data-confirm-title]')?.focus();
    } catch {
      error = t('failed');
    } finally {
      busy = false;
    }
  }

  async function send() {
    if (busy || !preview || !willSend.length) return;
    busy = true;
    error = '';
    try {
      const { ok, json } = await post('', payload(true));
      if (!ok) {
        error = json.message ? workerMessagesReason(locale, String(json.message)) : t('failed');
        // A changed e-mail must be checked again: back to a fresh preview.
        if (json.code === 'EMAIL_CONFIRMATION_REQUIRED' || json.code === 'EMAIL_PREVIEW_CHANGED')
          step = 'form';
        return;
      }
      const sent = Array.isArray(json.sent) ? json.sent.length : 0;
      requestId = newRequestId();
      onsent?.(sent);
      await invalidateAll();
      onclose();
    } catch {
      error = t('failed');
    } finally {
      busy = false;
    }
  }

  const skipLabel = (code: string | null) =>
    code === 'not_on_project'
      ? t('skipNotOnProject')
      : code === 'inactive'
        ? t('skipInactive')
        : code === 'already_asked_today'
          ? t('skipToday')
          : t('skipLimit');

  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !busy) onclose();
  }
</script>

<svelte:window {onkeydown} />

<div class="wms-backdrop" role="presentation" onclick={() => !busy && onclose()}></div>
<div
  class="wms"
  role="dialog"
  aria-modal="true"
  aria-labelledby={`${uid}-title`}
  bind:this={dialog}
  data-worker-message-sheet
>
  <header class="wms-head">
    <h2 id={`${uid}-title`}>{step === 'confirm' ? t('confirmTitle') : title}</h2>
    <button type="button" class="wms-x" onclick={onclose} disabled={busy} aria-label={t('close')}
      >×</button
    >
  </header>

  {#if step === 'form'}
    <form
      class="wms-body"
      onsubmit={(event) => {
        event.preventDefault();
        void check();
      }}
    >
      <fieldset class="wms-topics">
        <legend>{t('topic')}</legend>
        {#each topics as [value, key] (value)}
          <label class="wms-chip" class:is-on={topic === value}>
            <input type="radio" name="topic" {value} bind:group={topic} />
            {t(key)}
          </label>
        {/each}
      </fieldset>
      {#if projects.length}
        <label class="wms-field">
          <span>{t('project')}</span>
          <select bind:value={project}>
            <option value="">{t('noProject')}</option>
            {#each projects as option (option.id)}
              <option value={option.id}>{option.name}</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if topic !== 'expenses'}
        <div class="wms-dates">
          <label class="wms-field">
            <span>{t('dateFrom')}</span>
            <input type="date" bind:value={dateFrom} />
          </label>
          <label class="wms-field">
            <span>{t('dateTo')}</span>
            <input type="date" bind:value={dateTo} min={dateFrom || undefined} />
          </label>
        </div>
      {/if}
      <label class="wms-field">
        <span>{t('text')}</span>
        <textarea rows="4" bind:value={body} aria-describedby={`${uid}-text-help`}></textarea>
        <small id={`${uid}-text-help`} class:wms-warn={tooLong}
          >{tooLong ? t('tooLong') : `${t('textHelp')} ${t('textHint')}`} ({bodyLength}/500)</small
        >
      </label>
      <label class="wms-tick">
        <input type="checkbox" bind:checked={emailCopy} data-worker-message-email />
        <span>{t('alsoEmail')}</span>
      </label>
      {#if emailCopy}
        <label class="wms-field">
          <span>{t('emailLanguage')}</span>
          <select bind:value={emailLocale}>
            <option value="en">English</option>
            <option value="es">Español</option>
            <option value="pt">Português</option>
          </select>
        </label>
      {/if}
      {#if error}<p class="wms-error" role="alert">{error}</p>{/if}
      <div class="wms-actions">
        <button type="submit" class="wms-primary" disabled={busy || tooLong}
          >{busy ? t('sending') : t('next')}</button
        >
        <button type="button" class="wms-secondary" onclick={onclose} disabled={busy}
          >{t('close')}</button
        >
      </div>
    </form>
  {:else if preview}
    <div class="wms-body" data-worker-message-confirm>
      <p class="wms-intro" tabindex="-1" data-confirm-title>{t('confirmIntro')}</p>
      <section>
        <h3>{t('confirmWho')}</h3>
        {#if willSend.length}
          <ul class="wms-list">
            {#each willSend as row (row.userId)}<li>{row.name}</li>{/each}
          </ul>
        {:else}
          <p class="wms-error">{t('nobody')}</p>
        {/if}
        {#if skipped.length}
          <p class="wms-muted">{t('skippedTitle')}:</p>
          <ul class="wms-list wms-muted">
            {#each skipped as row (row.userId)}
              <li>{row.name || '—'} · {skipLabel(row.skipped)}</li>
            {/each}
          </ul>
        {/if}
      </section>
      <section>
        <h3>{t('confirmText')}</h3>
        <div class="wms-quote">
          {#if sentence}<p><strong>{sentence}</strong></p>{/if}
          {#if preview.body}<p class="wms-pre">{preview.body}</p>{/if}
        </div>
        {#if sentence}<p class="wms-muted">{t('confirmTextNote')}</p>{/if}
      </section>
      <section>
        <h3>{t('confirmChannel')}</h3>
        <p data-confirm-channel>
          {preview.emails.length === 0
            ? t('channelApp')
            : preview.emails.length === 1
              ? t('channelEmailOne')
              : t('channelEmail', { count: preview.emails.length })}
        </p>
        {#if emailCopy}
          {#each preview.recipients.filter((row) => !row.skipped && !row.hasEmail) as row (row.userId)}
            <p class="wms-muted">{t('noEmail', { name: row.name })}</p>
          {/each}
        {/if}
        {#each preview.emails as email (email.userId)}
          <dl class="wms-email" data-confirm-email>
            <dt>{t('emailTo')}</dt>
            <dd>{email.to.join(', ')}</dd>
            <dt>{t('emailCc')}</dt>
            <dd>{email.cc.length ? email.cc.join(', ') : t('none')}</dd>
            <dt>{t('emailSubject')}</dt>
            <dd>{email.subject}</dd>
            <dt>{t('emailBody')}</dt>
            <dd class="wms-pre">{email.body}</dd>
            <dt>{t('emailAttachments')}</dt>
            <dd>{email.attachments.length ? email.attachments.map((file) => file.filename).join(', ') : t('none')}</dd>
          </dl>
        {/each}
      </section>
      {#if error}<p class="wms-error" role="alert">{error}</p>{/if}
      <div class="wms-actions">
        <button
          type="button"
          class="wms-primary"
          onclick={send}
          disabled={busy || !willSend.length}
          data-worker-message-confirm-send
          >{busy
            ? t('sending')
            : preview.emails.length
              ? t('confirmSendEmail')
              : t('confirmSend')}</button
        >
        <button
          type="button"
          class="wms-secondary"
          onclick={() => {
            step = 'form';
            preview = null;
          }}
          disabled={busy}>{t('back')}</button
        >
      </div>
    </div>
  {/if}
</div>

<style>
  .wms-backdrop {
    position: fixed;
    inset: 0;
    background: rgb(15 23 32 / 45%);
    z-index: 60;
  }
  .wms {
    position: fixed;
    z-index: 61;
    inset: auto 0 0 0;
    max-height: 92vh;
    overflow-y: auto;
    background: var(--portal-surface, #fff);
    border-radius: 1rem 1rem 0 0;
    box-shadow: 0 -8px 32px rgb(0 0 0 / 18%);
    padding: 1rem;
    box-sizing: border-box;
  }
  @media (min-width: 768px) {
    .wms {
      inset: 50% auto auto 50%;
      transform: translate(-50%, -50%);
      width: min(40rem, calc(100vw - 2rem));
      border-radius: 1rem;
    }
  }
  .wms-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }
  .wms-head h2 {
    margin: 0;
    font-size: 1.15rem;
    overflow-wrap: anywhere;
  }
  .wms-x {
    min-width: 44px;
    min-height: 44px;
    border: 0;
    background: transparent;
    font-size: 1.5rem;
    cursor: pointer;
  }
  .wms-body {
    display: grid;
    gap: 0.9rem;
    margin-top: 0.75rem;
  }
  .wms-body h3 {
    margin: 0 0 0.35rem;
    font-size: 0.95rem;
  }
  .wms-topics {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .wms-topics legend {
    font-weight: 600;
    margin-bottom: 0.35rem;
  }
  .wms-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 44px;
    padding: 0 0.85rem;
    border: 1px solid var(--portal-border, #d6dce1);
    border-radius: 999px;
    cursor: pointer;
  }
  .wms-chip.is-on {
    border-color: var(--portal-accent, #0b5cad);
    background: #e8f1fb;
    font-weight: 600;
  }
  .wms-chip input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .wms-field {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  .wms-field span {
    font-weight: 600;
  }
  .wms-field input,
  .wms-field select,
  .wms-field textarea {
    min-height: 44px;
    font: inherit;
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--portal-border, #c5ccd3);
    border-radius: 0.5rem;
    box-sizing: border-box;
    width: 100%;
  }
  .wms-field small {
    color: var(--portal-muted, #5b6670);
  }
  .wms-dates {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.6rem;
  }
  .wms-tick {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    min-height: 44px;
    font-weight: 600;
  }
  .wms-tick input {
    width: 1.25rem;
    height: 1.25rem;
  }
  .wms-warn,
  .wms-error {
    color: #8a1c1c !important;
  }
  .wms-error {
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    background: #fdecec;
  }
  .wms-intro {
    margin: 0;
    padding: 0.6rem 0.8rem;
    border-radius: 0.5rem;
    background: #fff7e6;
    color: #5c3d00;
  }
  .wms-list {
    margin: 0;
    padding-left: 1.2rem;
  }
  .wms-muted {
    color: var(--portal-muted, #5b6670);
    margin: 0.25rem 0 0;
  }
  .wms-quote {
    padding: 0.6rem 0.8rem;
    border-left: 3px solid var(--portal-accent, #0b5cad);
    background: #f5f8fb;
    border-radius: 0.25rem;
  }
  .wms-quote p {
    margin: 0 0 0.35rem;
  }
  .wms-pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .wms-email {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 0.25rem 0.75rem;
    margin: 0.5rem 0 0;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--portal-border, #d6dce1);
    border-radius: 0.5rem;
  }
  .wms-email dt {
    font-weight: 600;
  }
  .wms-email dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .wms-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .wms-primary,
  .wms-secondary {
    min-height: 44px;
    padding: 0.5rem 1.1rem;
    border-radius: 0.5rem;
    font: inherit;
    cursor: pointer;
  }
  .wms-primary {
    border: 0;
    background: var(--portal-accent, #0b5cad);
    color: #fff;
    font-weight: 600;
  }
  .wms-primary:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .wms-secondary {
    border: 1px solid var(--portal-border, #d6dce1);
    background: transparent;
  }
  @media (max-width: 420px) {
    .wms-actions > button {
      flex: 1 1 100%;
    }
    .wms-email {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
