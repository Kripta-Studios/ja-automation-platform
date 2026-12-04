<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { contactsText } from '../client-contacts-copy';
  import InvoiceSendFields from './InvoiceSendFields.svelte';
  import InvoiceSendConfirmDialog from './InvoiceSendConfirmDialog.svelte';
  import { sentSummary, type ContactOption, type SendLists } from './invoice-actions-logic';

  /**
   * The send form (invoice page and billing list). Pressing "Send" never sends: it opens the
   * confirmation dialog with the exact subject, text, attachment names and every To / CC
   * address. Only the dialog's own button queues the e-mail (POST /app/api/invoices/[id]/send
   * with `emailConfirmed: true` and the previewed fingerprint). Then "Sent to {name} and
   * {count} more." is shown.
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

  let fields = $state<ReturnType<typeof InvoiceSendFields>>();
  let confirmOpen = $state(false);
  let lists = $state<SendLists>({ to: [], cc: [], copyMe: false });
  let notice = $state('');

  function review(event: SubmitEvent): void {
    // The fields' capture-phase check already stopped an invalid submit.
    event.preventDefault();
    if (!fields || confirmOpen || !pdfReady) return;
    const current = fields.recipients();
    // "Send me a copy" is already in CC here, so the dialog shows that address too.
    lists = { to: current.to, cc: current.cc, copyMe: false };
    notice = '';
    confirmOpen = true;
  }

  async function sent(answer: Record<string, unknown>, shown: { to: string[]; cc: string[] }): Promise<void> {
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

<form onsubmit={review} novalidate data-invoice-send-review>
  <InvoiceSendFields
    bind:this={fields}
    {invoiceId}
    {locale}
    {contacts}
    {prefill}
    {clientId}
    {myEmail}
    {pdfReady}
    {canAddContact}
    {idPrefix}
    {notice}
  />
</form>
<InvoiceSendConfirmDialog
  {invoiceId}
  {invoiceNumber}
  {locale}
  {lists}
  {alreadySentTo}
  bind:open={confirmOpen}
  onsent={(answer, shown) => void sent(answer, shown)}
/>
