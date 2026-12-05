<script lang="ts">
  import { SectionCard, StatusBadge } from '../ui';
  import {
    invoicedOutsideText,
    outsideSubtotals,
    type InvoicedOutsideLedgerRow,
  } from '../invoiced-outside-ledger';
  import type { PortalLocale } from '../../portal-i18n';

  /*
   * Open point 26: what was invoiced outside the system, under the invoice ledger and apart
   * from it. Own type and status, own subtotal per currency; never receivables, aging,
   * overdue or collections (the totals above do not include it).
   */
  type Props = {
    rows: readonly InvoicedOutsideLedgerRow[];
    /** Rows exist but an aging / status filter hides them (they have neither). */
    hiddenByFilter: boolean;
    locale: PortalLocale;
    money: (minor: string, currency: string) => string;
  };

  let { rows, hiddenByFilter, locale, money }: Props = $props();
  const text = (key: Parameters<typeof invoicedOutsideText>[1]) => invoicedOutsideText(locale, key);
  const subtotals = $derived(outsideSubtotals(rows));
  const records = (row: InvoicedOutsideLedgerRow) =>
    (row.timeEntryCount ?? 0) + (row.expenseCount ?? 0);
</script>

<SectionCard id="collections-ledger-outside" title={text('title')} collapsible>
  <div data-ledger-outside>
    <p class="outside-ledger__help">{text('help')}</p>
    {#if hiddenByFilter}
      <p role="status" data-ledger-outside-hidden>{text('hiddenByFilter')}</p>
    {:else if rows.length === 0}
      <p role="status">{text('none')}</p>
    {:else}
      <div class="outside-ledger__scroll">
        <table class="outside-ledger__table">
          <caption class="sr-only">{text('title')}</caption>
          <thead>
            <tr>
              <th scope="col">{text('type')}</th>
              <th scope="col">{text('reference')}</th>
              <th scope="col">{text('clientProject')}</th>
              <th scope="col">{text('invoiceDate')}</th>
              <th scope="col" class="outside-ledger__amount">{text('amount')}</th>
              <th scope="col">{text('status')}</th>
              <th scope="col" class="outside-ledger__amount">{text('records')}</th>
            </tr>
          </thead>
          <tbody>
            {#each rows as row (row.rowId)}
              <tr data-ledger-outside-row={row.rowId} data-source="outside">
                <td>{text('title')}</td>
                <td>{row.reference ?? text('noReference')}</td>
                <td>
                  {[row.clientName, row.clientNumber].filter(Boolean).join(' · ') || '—'}
                  <br /><small
                    >{[row.projectName, row.projectNumber].filter(Boolean).join(' · ') || '—'}</small
                  >
                </td>
                <td>{row.invoiceDate}</td>
                <td class="outside-ledger__amount">{money(row.amountMinor, row.currency)}</td>
                <td><StatusBadge variant="neutral" text={text('statusValue')} /></td>
                <td class="outside-ledger__amount">{records(row)}</td>
              </tr>
            {/each}
          </tbody>
          <tfoot>
            {#each subtotals as subtotal (subtotal.currency)}
              <tr data-ledger-outside-subtotal={subtotal.currency}>
                <th scope="row" colspan="4">{text('subtotal')} · {subtotal.currency}</th>
                <td class="outside-ledger__amount"
                  ><strong>{money(subtotal.amountMinor, subtotal.currency)}</strong></td
                >
                <td colspan="2"></td>
              </tr>
            {/each}
          </tfoot>
        </table>
      </div>
    {/if}
  </div>
</SectionCard>

<style>
  .outside-ledger__help {
    margin: 0 0 0.75rem;
    color: var(--portal-muted, #67675f);
  }
  .outside-ledger__scroll {
    max-width: 100%;
    overflow-x: auto;
  }
  .outside-ledger__table {
    width: 100%;
    border-collapse: collapse;
  }
  .outside-ledger__table th,
  .outside-ledger__table td {
    padding: 0.5rem;
    border-bottom: 1px solid var(--ja-line, #d9dee5);
    text-align: start;
    vertical-align: top;
  }
  .outside-ledger__table .outside-ledger__amount {
    text-align: end;
    white-space: nowrap;
  }
  .outside-ledger__table tfoot th,
  .outside-ledger__table tfoot td {
    border-bottom: 0;
  }
</style>
