<script lang="ts">
  import type { PortalLocale } from '../../portal-i18n';
  import InvoicePairSendReview from '../invoice-actions/InvoicePairSendReview.svelte';

  /**
   * Hours + expenses invoices sent together (Quick invoice). The review, the per-invoice
   * "Attach project files" lists and "Send both" live in invoice-actions/InvoicePairSendReview.
   */
  let { ids, locale, translate }: { ids: string[]; locale: PortalLocale; translate: (key: string) => string } = $props();
</script>

<InvoicePairSendReview {ids} {locale} {translate} />
