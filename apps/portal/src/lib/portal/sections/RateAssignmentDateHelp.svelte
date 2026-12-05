<script lang="ts">
  import type { RateAssignmentWindow } from '../rate-assignment-window';
  import { moneyText } from '../money-copy';

  let { locale, assignment, onuse }: {
    locale: string;
    assignment: RateAssignmentWindow;
    onuse: (date: string, button: HTMLButtonElement) => void;
  } = $props();
</script>

<div data-rate-assignment-help>
  <p role="alert">{moneyText(locale, assignment.through ? 'rateWindowClosed' : 'rateWindowOpen', {
    person: assignment.person, project: assignment.project, from: assignment.from, through: assignment.through ?? '',
  })}</p>
  <button type="button" class="secondary-button" onclick={(event) => onuse(assignment.suggested, event.currentTarget)}>
    {moneyText(locale, 'useRateDate', { date: assignment.suggested })}
  </button>
</div>
