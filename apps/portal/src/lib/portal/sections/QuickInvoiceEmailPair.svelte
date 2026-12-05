<script lang="ts">
  import { onMount } from 'svelte';
  import { base } from '$app/paths';
  import type { PortalLocale } from '../../portal-i18n';
  import { contactsText } from '../client-contacts-copy';
  import type { EmailPreviewData } from '../ui/EmailConfirmDialog.svelte';

  let { ids, locale, translate }: { ids: string[]; locale: PortalLocale; translate: (key: string) => string } = $props();
  type Preview = EmailPreviewData & { invoiceId: string; invoiceNumber: string };
  let previews = $state<Preview[]>([]);
  let busy = $state(false);
  let error = $state<'preview' | 'send' | null>(null);
  let completed = $state(false);
  const endpoint = base + '/app/api/invoices/email-pair';

  async function review() {
    busy = true;
    error = null;
    previews = [];
    try {
      const query = new URLSearchParams(ids.map(id => ['id', id]));
      const response = await fetch(endpoint + '?' + query.toString(), { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error();
      const body = await response.json() as { previews: Preview[] };
      if (body.previews.length !== 2) throw new Error();
      previews = body.previews;
    } catch {
      error = 'preview';
    } finally {
      busy = false;
    }
  }

  async function send() {
    if (busy || completed || previews.length !== 2) return;
    busy = true;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ emailConfirmed: true, invoices: previews.map(({ invoiceId, fingerprint }) => ({ invoiceId, fingerprint })) }),
      });
      if (!response.ok) throw new Error();
      completed = true;
    } catch {
      previews = [];
      error = 'send';
    } finally {
      busy = false;
    }
  }

  onMount(() => { void review(); });
</script>

<section data-quick-invoice-email-pair aria-busy={busy}>
  {#if completed}
    <p role="status">{contactsText(locale, 'pairRecorded')}</p>
  {:else}
    <h3>{translate('Check the email before sending')}</h3>
    {#each previews as email (email.invoiceId)}
      <details open>
        <summary>{email.invoiceNumber}</summary>
        <dl>
          <dt>{translate('Recipients (To)')}</dt><dd>{email.to.join(', ')}</dd>
          <dt>{translate('Copy (CC)')}</dt><dd>{email.cc.join(', ') || translate('None')}</dd>
          <dt>{translate('Subject')}</dt><dd>{email.subject}</dd>
          <dt>{translate('Message text')}</dt><dd class="message">{email.body}</dd>
          <dt>{translate('Attachments')}</dt><dd>{email.attachments.map(item => item.filename).join(', ')}</dd>
        </dl>
      </details>
    {/each}
    {#if error}
      <p role="alert">{contactsText(locale, error === 'preview' ? 'pairPreviewFailed' : 'pairSendFailed')}</p>
      <button type="button" disabled={busy} onclick={review}>{translate('Try again')}</button>
    {:else if previews.length === 2}
      <p>{contactsText(locale, 'pairConfirmHelp')}</p>
      <button type="button" data-quick-invoice-send-both disabled={busy} onclick={send}>
        {contactsText(locale, busy ? 'sending' : 'sendBoth')}
      </button>
    {/if}
  {/if}
</section>

<style>
  dd { margin-inline-start: 0; overflow-wrap: anywhere; }
  dt { font-weight: 600; margin-top: .5rem; }
  details { margin-block: .75rem; }
  .message { white-space: pre-wrap; }
</style>
