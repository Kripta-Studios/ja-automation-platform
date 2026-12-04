<script lang="ts">
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import { portalText, type PortalLocale } from '$lib/portal-i18n';
  import { contactsText } from '../client-contacts-copy';
  import { invoiceActionsText } from '../invoice-actions-copy';
  import EmailConfirmDialog, {
    fetchEmailPreview,
    type EmailPreviewData,
  } from '../ui/EmailConfirmDialog.svelte';
  import InvoiceSendFields from './InvoiceSendFields.svelte';
  import { invoiceEmailPreviewUrl, sentSummary, type ContactOption } from './invoice-actions-logic';

  /**
   * The send form (invoice page and billing list). Pressing "Send" never sends (owner rule
   * 2026-12-04): it loads the exact e-mail from GET /app/api/invoices/[id]/email-preview for
   * the To / CC lists and opens the shared EmailConfirmDialog (recipients, subject, text,
   * attachments). Only the dialog's "Send email" posts `?/emailInvoice` with the previewed
   * lists, `emailConfirmed` and the preview fingerprint; each address gets its own e-mail.
   * Then "Sent to {name} and {count} more." is shown.
   */
  let {
    invoiceId,
    invoiceNumber = '',
    locale,
    contacts = [],
    prefill = { to: [], cc: [] },
    clientId = '',
    myEmail = '',
    pdfReady = true,
    canAddContact = false,
    alreadySentTo = [],
    idPrefix = 'invoice-send',
    onsent,
  }: {
    invoiceId: string;
    invoiceNumber?: string;
    locale: PortalLocale;
    contacts?: ContactOption[];
    prefill?: { to: string[]; cc: string[] };
    clientId?: string;
    myEmail?: string;
    pdfReady?: boolean;
    canAddContact?: boolean;
    alreadySentTo?: string[];
    idPrefix?: string;
    onsent?: (message: string) => void;
  } = $props();

  const t = (key: string) => portalText(locale, key);

  let fields = $state<ReturnType<typeof InvoiceSendFields>>();
  let preview = $state<EmailPreviewData | null>(null);
  let loading = $state(false);
  let notice = $state('');

  const notes = $derived.by(() => {
    if (!preview) return [];
    const total = preview.to.length + preview.cc.length;
    const shown = [...preview.to, ...preview.cc].map((email) => email.toLowerCase());
    const repeated = alreadySentTo.filter((email) => shown.includes(email.toLowerCase()));
    return [
      `${invoiceActionsText(locale, total === 1 ? 'sendSeparateOne' : 'sendSeparate', { count: total })} ${invoiceActionsText(locale, 'ccHelp')}`,
      repeated.length ? invoiceActionsText(locale, 'sendAlready', { list: repeated.join(', ') }) : '',
    ];
  });

  async function review(event: SubmitEvent): Promise<void> {
    // The fields' capture-phase check already stopped an invalid submit.
    event.preventDefault();
    if (!fields || preview || loading || !pdfReady) return;
    // "Send me a copy" is already in CC here, so the dialog shows that address too.
    const current = fields.recipients();
    notice = '';
    loading = true;
    try {
      preview = await fetchEmailPreview(invoiceEmailPreviewUrl(base, invoiceId, current));
    } catch (cause) {
      notice = `${t(cause instanceof Error ? cause.message : 'The email preview is unavailable.')} ${invoiceActionsText(locale, 'sendNothingSent')}`;
    } finally {
      loading = false;
    }
  }

  async function sent(answer: Record<string, unknown>, shown: EmailPreviewData): Promise<void> {
    const name = typeof answer.firstName === 'string' && answer.firstName ? answer.firstName : '';
    notice = name
      ? Number(answer.more) > 0
        ? contactsText(locale, 'sentMore', { name, count: Number(answer.more) })
        : contactsText(locale, 'sent', { name })
      : sentSummary(locale, shown.to, shown.cc, contacts);
    onsent?.(notice);
    await invalidateAll();
  }
</script>

<form onsubmit={review} novalidate data-invoice-send-review data-invoice-number={invoiceNumber}>
  <InvoiceSendFields
    bind:this={fields}
    {invoiceId}
    {locale}
    {contacts}
    {prefill}
    {clientId}
    {myEmail}
    pdfReady={pdfReady && !loading}
    {canAddContact}
    {idPrefix}
    {notice}
  />
</form>
<EmailConfirmDialog
  {preview}
  action="?/emailInvoice"
  fields={preview
    ? { invoiceId, to: preview.to.join(','), cc: preview.cc.join(','), emailChoice: 'yes' }
    : {}}
  {notes}
  {t}
  onclose={() => (preview = null)}
  onresult={(result) => {
    const shown = preview;
    if (result.type === 'success' && shown) void sent(result.data ?? {}, shown);
  }}
/>
