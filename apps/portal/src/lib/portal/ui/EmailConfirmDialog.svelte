<script lang="ts" module>
  /** The exact email the server will queue, as returned by an email-preview endpoint. */
  export type EmailPreviewData = {
    to: string[];
    cc: string[];
    subject: string;
    body: string;
    /** Project files carry their document id; `sensitive` ones were ticked in the form. */
    attachments: {
      filename: string;
      byteLength?: number;
      documentId?: string;
      sensitive?: boolean;
    }[];
    /** All attachments together (sent when project files are attached). */
    totalBytes?: number;
    fingerprint: string;
  };

  /** Load a preview from a portal email-preview endpoint; throws with the server message. */
  export async function fetchEmailPreview(url: string): Promise<EmailPreviewData> {
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || typeof data.fingerprint !== 'string')
      throw new Error(
        typeof data.error === 'string' ? data.error : 'The email preview is unavailable.',
      );
    return data as unknown as EmailPreviewData;
  }
</script>

<script lang="ts">
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';

  /**
   * Owner rule 2026-12-04: no email leaves the app until the person has seen
   * its recipients, subject, text and attachments and pressed "Send email".
   * The form posts the preview fingerprint; the server refuses anything else.
   */
  let {
    preview = null,
    action,
    fields = {},
    notes = [],
    t,
    onclose,
    onresult,
  }: {
    preview: EmailPreviewData | null;
    action: string;
    fields?: Record<string, string>;
    /** Extra lines shown under the email (already translated), e.g. "each address gets its own email". */
    notes?: string[];
    t: (key: string) => string;
    onclose?: () => void;
    onresult?: (result: { type: string; data?: Record<string, unknown> }) => void;
  } = $props();

  let dialog = $state<HTMLDialogElement | null>(null);
  let sending = $state(false);
  let error = $state('');

  $effect(() => {
    if (!dialog) return;
    if (preview && !dialog.open) {
      error = '';
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!preview && dialog.open) dialog.close();
  });

  const size = (bytes?: number) =>
    typeof bytes === 'number' && bytes > 0
      ? bytes >= 1024 * 1024
        ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`
      : '';

  const submit: SubmitFunction = () => {
    sending = true;
    error = '';
    return async ({ result, update }) => {
      sending = false;
      if (result.type === 'failure') {
        const data = (result.data ?? {}) as Record<string, unknown>;
        error = t(
          (typeof data.inlineMessage === 'string' && data.inlineMessage) ||
            (typeof data.message === 'string' && data.message) ||
            'The email was not sent.',
        );
        onresult?.({ type: result.type, data });
        return;
      }
      onresult?.({
        type: result.type,
        data: result.type === 'success' ? (result.data as Record<string, unknown>) : undefined,
      });
      dialog?.close();
      await update({ reset: false });
    };
  };
</script>

<dialog
  bind:this={dialog}
  class="email-confirm no-print"
  aria-labelledby="email-confirm-title"
  data-email-confirm-dialog
  onclose={() => onclose?.()}
>
  {#if preview}
    <form method="POST" {action} use:enhance={submit}>
      <h2 id="email-confirm-title">{t('Check the email before sending')}</h2>
      <p class="email-confirm__lead">{t('Nothing is sent until you press Send email.')}</p>
      <dl>
        <div>
          <dt>{t('Recipients (To)')}</dt>
          <dd data-email-to>{preview.to.join(', ')}</dd>
        </div>
        <div>
          <dt>{t('Copy (CC)')}</dt>
          <dd data-email-cc>{preview.cc.length ? preview.cc.join(', ') : t('None')}</dd>
        </div>
        <div>
          <dt>{t('Subject')}</dt>
          <dd data-email-subject>{preview.subject}</dd>
        </div>
        <div>
          <dt>{t('Message text')}</dt>
          <dd><pre class="email-confirm__body" data-email-body>{preview.body}</pre></dd>
        </div>
        <div>
          <dt>{t('Attachments')}</dt>
          <dd data-email-attachments>
            {#if preview.attachments.length}
              <ul>
                {#each preview.attachments as attachment}
                  <li data-email-attachment={attachment.documentId ?? 'invoice'}>
                    {attachment.filename}{size(attachment.byteLength)
                      ? ` (${size(attachment.byteLength)})`
                      : ''}{#if attachment.sensitive}<span class="email-confirm__sensitive"
                        >{' · '}{t('sensitive, confirmed')}</span
                      >{/if}
                  </li>
                {/each}
              </ul>
              {#if preview.attachments.length > 1 && size(preview.totalBytes)}
                <p class="email-confirm__total" data-email-attachments-total={preview.totalBytes}>
                  {t('Total size')}: {size(preview.totalBytes)}
                </p>
              {/if}
            {:else}
              {t('None')}
            {/if}
          </dd>
        </div>
      </dl>
      {#each notes.filter(Boolean) as note}
        <p class="email-confirm__note" data-email-confirm-note>{note}</p>
      {/each}
      {#each Object.entries(fields) as [name, value]}
        <input type="hidden" {name} {value} />
      {/each}
      <input type="hidden" name="emailConfirmed" value="true" />
      <input type="hidden" name="emailFingerprint" value={preview.fingerprint} />
      {#if error}<p class="email-confirm__error" role="alert">{error}</p>{/if}
      <div class="email-confirm__actions">
        <button type="submit" disabled={sending} data-email-confirm-send
          >{sending ? t('Sending email') : t('Send email')}</button
        >
        <button type="button" class="secondary-button" onclick={() => dialog?.close()}
          >{t('Cancel')}</button
        >
      </div>
    </form>
  {/if}
</dialog>

<style>
  .email-confirm {
    width: min(40rem, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    border: 1px solid var(--border, #d0d5dd);
    border-radius: 12px;
    padding: 1.25rem;
    background: var(--surface, #fff);
    color: inherit;
  }
  .email-confirm::backdrop {
    background: rgb(15 23 42 / 45%);
  }
  .email-confirm h2 {
    margin: 0 0 0.25rem;
    font-size: 1.15rem;
  }
  .email-confirm__lead {
    margin: 0 0 1rem;
  }
  .email-confirm dl {
    display: grid;
    gap: 0.6rem;
    margin: 0 0 1rem;
  }
  .email-confirm dl div {
    display: grid;
    gap: 0.15rem;
  }
  .email-confirm dt {
    font-weight: 600;
    font-size: 0.85rem;
  }
  .email-confirm dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .email-confirm dd ul {
    margin: 0;
    padding-left: 1.1rem;
  }
  .email-confirm__body {
    margin: 0;
    white-space: pre-wrap;
    font: inherit;
    max-height: 14rem;
    overflow: auto;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--border, #d0d5dd);
    border-radius: 8px;
  }
  .email-confirm__note {
    margin: 0 0 0.75rem;
  }
  .email-confirm__total {
    margin: 0.35rem 0 0;
    font-weight: 600;
  }
  .email-confirm__sensitive {
    font-weight: 600;
  }
  .email-confirm__error {
    color: var(--danger, #b42318);
  }
  .email-confirm__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .email-confirm__actions button {
    min-height: 44px;
  }
</style>
