<script lang="ts">
  import type { PortalLocale } from '../../portal-i18n';
  import { backOfficeText } from '../back-office-copy';
  import { expenseOwnerControlsText } from '../expense-owner-controls-copy';
  import { timeOwnerControlsText } from '../time-owner-controls-copy';
  import { money, hours } from '../portal-format';
  type Change = { key: string; before: string | number | null; after: string | number | null };
  let {
    proposal,
    locale,
    currency,
  }: {
    proposal: { actor: string; changes: Change[] };
    locale: PortalLocale;
    currency: string;
  } = $props();

  function label(key: string) {
    switch (key) {
      case 'spent_on':
      case 'work_date':
        return timeOwnerControlsText(locale, 'date');
      case 'category':
        return timeOwnerControlsText(locale, 'category');
      case 'activity_summary':
        return timeOwnerControlsText(locale, 'summary');
      case 'start_time':
        return timeOwnerControlsText(locale, 'start');
      case 'end_time':
        return timeOwnerControlsText(locale, 'end');
      case 'minutes':
        return backOfficeText(locale, 'workingTime');
      case 'break_minutes':
        return backOfficeText(locale, 'breakDuration');
      case 'description':
      case 'vendor':
      case 'quantity':
        return expenseOwnerControlsText(locale, key);
      case 'amount_minor':
        return expenseOwnerControlsText(locale, 'amount', { currency });
      case 'unit_amount_minor':
        return expenseOwnerControlsText(locale, 'unitAmount', { currency });
      default:
        return key;
    }
  }

  function display(key: string, value: Change['after']) {
    if (value === null || value === '') return '—';
    if (key === 'amount_minor' || key === 'unit_amount_minor')
      return money(value, currency, locale);
    if (key === 'minutes' || key === 'break_minutes') return hours(value);
    return String(value);
  }
</script>

<div class="proposal" data-back-office-proposal>
  <strong
    >{backOfficeText(locale, 'proposalTitle', {
      name: proposal.actor || backOfficeText(locale, 'role'),
    })}</strong
  >
  <table>
    <thead
      ><tr
        ><th>{backOfficeText(locale, 'field')}</th><th>{backOfficeText(locale, 'previousValue')}</th
        ><th>{backOfficeText(locale, 'proposedValue')}</th></tr
      ></thead
    >
    <tbody>
      {#each proposal.changes as change (change.key)}
        <tr
          ><th scope="row">{label(change.key)}</th><td>{display(change.key, change.before)}</td><td
            >{display(change.key, change.after)}</td
          ></tr
        >
      {/each}
    </tbody>
  </table>
</div>

<style>
  .proposal {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  table {
    width: 100%;
    table-layout: fixed;
  }
  th,
  td {
    padding: 0.3rem;
    text-align: start;
    vertical-align: top;
  }
</style>
