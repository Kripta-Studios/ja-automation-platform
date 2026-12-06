<script lang="ts">
  import DirectionIcon from '$lib/portal/ui/DirectionIcon.svelte';
  import { base } from '$app/paths';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/stores';
  import { tick } from 'svelte';
  import { paymentMoney } from '$lib/portal/payment-money';
  import { clockHoursFromMinutes } from '$lib/portal/minute-hours';
  import { portalText, normalizePortalLocale } from '$lib/portal-i18n';
  import { ProblemNotice, TableRegion } from '$lib/portal/ui';
  import type { ProblemData } from '$lib/problem/contract';
  import { intervalCopy, payIntervalWithSource, periodRange } from '$lib/portal/interval-copy';
  import {
    paymentStateText,
    refundStateText,
    workerPayCopy,
    type WorkerPayCopyKey,
  } from '$lib/portal/worker-pay-copy';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  let { data } = $props();
  const locale = $derived(normalizePortalLocale(data.locale));
  const t = (value: string) => portalText(locale, value);
  const hours = (minutes: unknown): string => {
    const value = clockHoursFromMinutes(minutes);
    return value === '—' ? value : `${value} h`;
  };
  const filterProblem = $derived((data.filterProblem ?? null) as ProblemData | null);
  const problemFields = $derived(Object.keys(filterProblem?.fieldErrors ?? {}));
  const firstProblemField = $derived(problemFields[0] ?? 'worker');
  let problemContainer = $state<HTMLDivElement>();
  const dateInvalid = (name: string) =>
    filterProblem?.fieldErrors[name]?.includes('problem.workerPay.periodDateInvalid') ?? false;
  const fieldError = (name: string) => {
    const key = filterProblem?.fieldErrors[name]?.[0];
    return key ? t(key) : undefined;
  };
  const fieldErrorText = (name: string) =>
    (filterProblem?.fieldErrors[name] ?? []).map((key) => t(key)).join(' ');
  const fieldLabel = (name: string) =>
    name === 'worker' ? t('Worker') : name === 'start' ? t('From') : t('Through');
  function rememberFilterScroll(event: SubmitEvent): void {
    const input = (event.currentTarget as HTMLFormElement).elements.namedItem('viewportScrollY');
    if (input instanceof HTMLInputElement)
      input.value = String(Math.max(0, Math.round(window.scrollY)));
  }
  function focusFilterProblem(): void {
    const container = problemContainer;
    if (!container || !filterProblem) return;
    void tick().then(() =>
      requestAnimationFrame(() => {
        if (!container.isConnected) return;
        const target =
          container.querySelector<HTMLElement>('[data-ui="validation-summary"]') ??
          container.querySelector<HTMLElement>('[data-ui="problem-notice"]');
        if (!target) return;
        const scroll = $page.url.searchParams.get('viewportScrollY');
        if (scroll && /^\d{1,7}$/.test(scroll)) window.scrollTo(0, Number(scroll));
        if (document.activeElement !== target && !target.contains(document.activeElement))
          target.focus({ preventScroll: true });
        const bounds = target.getBoundingClientRect();
        const headerClearance = 88;
        if (bounds.top < headerClearance) window.scrollBy(0, bounds.top - headerClearance);
        else if (bounds.bottom > window.innerHeight - 24)
          window.scrollBy(0, bounds.bottom - (window.innerHeight - 24));
      }),
    );
  }
  $effect(() => {
    if (filterProblem && problemContainer) focusFilterProblem();
  });
  afterNavigate(() => setTimeout(focusFilterProblem, 0));
  const wp = (key: WorkerPayCopyKey, params: Record<string, string | number> = {}) =>
    workerPayCopy(locale, key, params);
  // Review 2026-11-29 item 7: expenses finance has not classified yet are listed (and
  // owed) at their receipt amount, the same rule as the reimbursement totals.
  const awaitingClassification = (row: Record<string, unknown>) =>
    Number(row.awaitingClassification ?? 0) === 1;
  const hasEstimatedRefunds = $derived(
    (data.expenses ?? []).some((row) => awaitingClassification(row as Record<string, unknown>)),
  );
  // Review 2026-11-29 item 8: the printed report is handed to the worker, so every state
  // and category is in the page language, never a raw code.
  const timeCategory = (value: unknown) =>
    translateControlledValue(locale, 'timeCategory', String(value ?? '')) || '—';
  const approval = (value: unknown) =>
    translateControlledValue(locale, 'status', String(value ?? '')) || '—';
  const expenseCategory = (value: unknown) =>
    translateControlledValue(locale, 'expenseCategory', String(value ?? '')) || '—';
  const printedOn = new Date().toISOString().slice(0, 10);
  const sumMinor = (rows: Array<Record<string, unknown>>, key: string, currency: string) =>
    rows
      .filter((row) => String(row.currency) === currency && /^-?\d+$/u.test(String(row[key] ?? '')))
      .reduce((total, row) => total + BigInt(String(row[key])), 0n);
  /** One summary row per currency: hours, pay, refunds, paid, still to pay. */
  const summaryRows = $derived.by(() => {
    const pay = data.pay;
    if (!pay) return [];
    const breakdown = pay.currencyBreakdown ?? [];
    const settlements = (data.settlements ?? []) as Array<Record<string, unknown>>;
    const expenses = (data.expenses ?? []) as Array<Record<string, unknown>>;
    const progress = (pay.projectProgress ?? []) as Array<Record<string, unknown>>;
    return breakdown.map((row) => {
      const currency = String(row.currency);
      const owed = (data.outstanding ?? []).find((entry) => entry.currency === currency);
      const minutes =
        breakdown.length === 1
          ? Number(pay.approvedMinutes ?? 0)
          : progress
              .filter((entry) => String(entry.currency) === currency)
              .reduce((total, entry) => total + Number(entry.approvedMinutes ?? 0), 0);
      const refundsPaid = sumMinor(
        expenses.filter((entry) => entry.reimbursementState === 'reimbursed'),
        'reimbursementAmountMinor',
        currency,
      );
      return {
        currency,
        minutes,
        pay: String(row.estimatedApprovedMinor),
        pending: String(row.estimatedPendingMinor),
        refunds: String(row.approvedReimbursementMinor),
        paid: String(sumMinor(settlements, 'paidAmountMinor', currency) + refundsPaid),
        toPay: String(
          BigInt(owed?.settlementMinor ?? '0') + BigInt(owed?.reimbursementMinor ?? '0'),
        ),
      };
    });
  });
  const amount = (minor: unknown, currency: unknown) =>
    paymentMoney(
      minor,
      String(currency ?? 'USD'),
      locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-US',
    );
</script>

<svelte:head><title>{t('Worker pay review')} · J&amp;A</title></svelte:head>
<section class="owner-pay">
  <a href={`${base}/app/manage`} class="back-link"
    ><DirectionIcon direction="left" /> {t('Data management')}</a
  >
  <header>
    <h1>{t('Worker pay review')}</h1>
    <p>
      {t(
        'Current approved and pending worker compensation, reimbursements, and settlement status.',
      )}
    </p>
  </header>
  <section class="pay-card worker-pay-filter">
    <h2>{t('Select worker and period')}</h2>
    {#if filterProblem}
      <div bind:this={problemContainer} data-worker-pay-filter-problem>
        <ProblemNotice
          problem={filterProblem}
          remedyLinks={{
            correct_field: {
              label: t('problem.remedy.correctField'),
              href: `#worker-pay-${firstProblemField}`,
            },
          }}
        />
        <p>{t('problem.workerPay.filterNotApplied')}</p>
        {#if problemFields.length > 1}
          <div data-ui="validation-summary" tabindex="-1">
            <strong>{t('Check the highlighted fields')}</strong>
            <ul>
              {#each problemFields as name}
                <li><a href={`#worker-pay-${name}`}>{fieldLabel(name)}: {fieldError(name)}</a></li>
              {/each}
            </ul>
          </div>
        {/if}
      </div>
    {/if}
    <form method="GET" class="pay-filters" onsubmit={rememberFilterScroll}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="viewportScrollY" value="" />
      <label
        >{t('Worker')}
        <select
          id="worker-pay-worker"
          name="worker"
          required
          value={data.requestedWorkerId ?? ''}
          aria-invalid={Boolean(fieldError('worker'))}
          aria-describedby={fieldError('worker') ? 'worker-pay-worker-error' : undefined}
        >
          <option value="">{t('Select worker')}</option>
          {#if data.requestedWorkerId && !data.selectedWorker}<option
              value={data.requestedWorkerId}
              disabled>{t('problem.workerPay.unavailableWorkerOption')}</option
            >{/if}
          {#each data.workers as worker}<option value={worker.id}
              >{worker.name}{worker.inactive ? ` (${t('Inactive')})` : ''}</option
            >{/each}
        </select>
        {#if fieldError('worker')}<small id="worker-pay-worker-error"
            >{fieldErrorText('worker')}</small
          >{/if}
      </label>
      <label
        >{t('From')}<input
          id="worker-pay-start"
          name="start"
          type={dateInvalid('start') ? 'text' : 'date'}
          required
          value={data.periodStart}
          aria-invalid={Boolean(fieldError('start'))}
          aria-describedby={fieldError('start') ? 'worker-pay-start-error' : undefined}
        />{#if fieldError('start')}<small id="worker-pay-start-error"
            >{fieldErrorText('start')}</small
          >{/if}</label
      >
      <label
        >{t('Through')}<input
          id="worker-pay-end"
          name="end"
          type={dateInvalid('end') ? 'text' : 'date'}
          required
          value={data.periodEnd}
          aria-invalid={Boolean(fieldError('end'))}
          aria-describedby={fieldError('end') ? 'worker-pay-end-error' : undefined}
        />{#if fieldError('end')}<small id="worker-pay-end-error">{fieldErrorText('end')}</small
          >{/if}</label
      >
      <button type="submit">{t('Apply period')}</button>
    </form>
  </section>

  {#if data.selectedWorker && data.pay}
    <!-- Review 2026-11-29 item 8: printed (or saved as PDF) for the worker, with the
         J&A letterhead and one summary table; the screen view keeps its cards. -->
    <div class="print-letterhead" data-print-letterhead>
      <img src={`${base}/app/logo.png`} alt="J&amp;A Automation" />
      <div>
        <strong>J&amp;A Automation</strong>
        <span>{wp('reportTitle')}</span>
      </div>
      <dl>
        <div>
          <dt>{wp('reportWorker')}</dt>
          <dd>{data.selectedWorker.name}</dd>
        </div>
        <div>
          <dt>{wp('reportPeriod')}</dt>
          <dd>{periodRange(locale, data.periodStart, data.periodEnd)}</dd>
        </div>
        <div>
          <dt></dt>
          <dd>{wp('reportPrinted', { date: printedOn })}</dd>
        </div>
      </dl>
    </div>
    <section class="pay-card print-only" aria-labelledby="owner-pay-print-summary-title">
      <h2 id="owner-pay-print-summary-title">{wp('summaryTitle')}</h2>
      <table class="print-summary" data-print-summary>
        <thead
          ><tr
            ><th>{wp('summaryCurrency')}</th><th>{wp('summaryHours')}</th><th>{wp('summaryPay')}</th
            ><th>{wp('summaryPending')}</th><th>{wp('summaryRefunds')}</th><th
              >{wp('summaryPaid')}</th
            ><th>{wp('summaryToPay')}</th></tr
          ></thead
        >
        <tbody>
          {#each summaryRows as row (row.currency)}
            <tr
              ><td>{row.currency}</td><td>{hours(row.minutes)}</td><td
                >{amount(row.pay, row.currency)}</td
              ><td>{amount(row.pending, row.currency)}</td><td
                >{amount(row.refunds, row.currency)}</td
              ><td>{amount(row.paid, row.currency)}</td><td
                ><strong>{amount(row.toPay, row.currency)}</strong></td
              ></tr
            >
          {/each}
        </tbody>
      </table>
      <p class="muted">{wp('reportEstimates')}</p>
    </section>
    <section class="pay-card screen-only" aria-labelledby="owner-pay-summary-title">
      <div class="owner-pay-title-row">
        <h2 id="owner-pay-summary-title">
          {data.selectedWorker.name} · {t('Compensation statement')}
        </h2>
        <!-- Owner request 2026-11-29: workers no longer see pay amounts; the owner
             prints or saves this statement as PDF and sends it to them. -->
        <button type="button" class="print-trigger" onclick={() => window.print()}
          >{t('Print report')}</button
        >
      </div>
      <p class="muted">
        {data.periodStart} → {data.periodEnd} · {t('Estimates are not proof of payment.')}
      </p>
      <p class="pay-interval-line" data-pay-interval-line>
        <strong
          >{intervalCopy(locale, 'paid', {
            interval: payIntervalWithSource(locale, data.payInterval),
          })}</strong
        >
        {#if data.payInterval?.nextStart && data.payInterval.nextEnd}
          <span
            >· {intervalCopy(locale, 'nextPay', {
              range: periodRange(locale, data.payInterval.nextStart, data.payInterval.nextEnd),
            })}</span
          >
          {#if data.payInterval.nextStart !== data.periodStart || data.payInterval.nextEnd !== data.periodEnd}
            <a
              href={`${base}/app/manage/worker-pay?worker=${encodeURIComponent(data.selectedWorker.id)}&start=${data.payInterval.nextStart}&end=${data.payInterval.nextEnd}`}
              >{intervalCopy(locale, 'usePeriod')}</a
            >
          {/if}
        {/if}
      </p>
      <div class="money-grid">
        {#each data.pay.currencyBreakdown as row}
          <div class="money-item">
            <span>{t('Approved compensation')} · {row.currency}</span>
            <strong>{amount(row.estimatedApprovedMinor, row.currency)}</strong>
          </div>
          <div class="money-item">
            <span>{t('Pending compensation')} · {row.currency}</span>
            <strong>{amount(row.estimatedPendingMinor, row.currency)}</strong>
          </div>
          <div class="money-item">
            <span>{t('Approved reimbursements')} · {row.currency}</span>
            <strong>{amount(row.approvedReimbursementMinor, row.currency)}</strong>
          </div>
          <div class="money-item">
            <span>{t('Pending reimbursements')} · {row.currency}</span>
            <strong>{amount(row.pendingReimbursementMinor, row.currency)}</strong>
          </div>
        {/each}
      </div>
      <p>
        {t('Approved hours')}: {hours(data.pay.approvedMinutes)} · {t('Pending actual time')}:
        {hours(data.pay.pendingMinutes)}
      </p>
      {#if data.pay.missingCompensationRules > 0}<p
          class="missing-rules"
          role="status"
          data-missing-pay-rules
        >
          <!-- Review 2026-11-29 item 24: the owner fixes missing pay rules here; the
               worker's My Pay no longer shows this alert. -->
          {wp('missingRules', { count: data.pay.missingCompensationRules })}
          <a
            href={`${base}/app/projects?view=team&person=${encodeURIComponent(data.selectedWorker.id)}&tab=pay`}
            >{wp('missingRulesLink')}</a
          >
        </p>{/if}
    </section>

    <section class="pay-card screen-only" aria-labelledby="owner-pay-outstanding-title">
      <h2 id="owner-pay-outstanding-title">{t('Payment still outstanding')}</h2>
      <p class="muted">
        {t('Reviewed settlements and approved reimbursements awaiting actual payment.')}
      </p>
      {#each data.outstanding as row}
        <p>
          {row.currency} · {t('Unpaid reviewed settlements')}:
          <strong>{amount(row.settlementMinor, row.currency)}</strong>
          · {t('Approved reimbursements awaiting payment')}:
          <strong>{amount(row.reimbursementMinor, row.currency)}</strong>
          {#if row.recoverableMinor}{' · '}{t('Reimbursement overpayment')}: <strong>{amount(row.recoverableMinor, row.currency)}</strong>{/if}
        </p>
      {:else}
        <p>
          {t('No reviewed payments or approved reimbursements are outstanding in this period.')}
        </p>
      {/each}
      {#if hasEstimatedRefunds}<p class="muted" data-outstanding-estimate>
          {wp('outstandingEstimate')}
        </p>{/if}
    </section>

    <section
      class="pay-card"
      class:print-empty={data.activities.length === 0}
      aria-labelledby="owner-pay-activities-title"
    >
      <h2 id="owner-pay-activities-title">{t('Activity detail')}</h2>
      <TableRegion
        class="table-scroll"
        mobileMode="scroll"
        label={t('Activity detail')}
        scrollInstruction={wp('scrollHint')}
      >
        <table>
          <thead
            ><tr
              ><th>{t('Date')}</th><th>{t('Project')}</th><th>{t('Category')}</th><th
                >{t('Activity')}</th
              ><th>{t('Actual hours')}</th><th>{t('Approval')}</th></tr
            ></thead
          >
          <tbody>
            {#each data.activities as row}
              <tr
                ><td>{String(row.date)}</td><td
                  >{String(row.projectNumber)} · {String(row.projectName)}</td
                ><td>{timeCategory(row.category)}</td><td>{String(row.activitySummary ?? '—')}</td
                ><td>{hours(row.actualMinutes)}</td><td>{approval(row.approvalState)}</td></tr
              >
            {:else}<tr><td colspan="6">{t('No activity recorded in this period.')}</td></tr>{/each}
          </tbody>
        </table>
      </TableRegion>
    </section>

    <section
      class="pay-card"
      class:print-empty={data.settlements.length === 0}
      aria-labelledby="owner-pay-settlements-title"
    >
      <h2 id="owner-pay-settlements-title">{t('Settlement status')}</h2>
      <p class="muted">{t('A reviewed settlement is not proof of payment.')}</p>
      <TableRegion
        class="table-scroll"
        mobileMode="scroll"
        label={t('Settlement status')}
        scrollInstruction={wp('scrollHint')}
      >
        <table>
          <thead
            ><tr
              ><th>{t('Project / period')}</th><th>{t('Payment state')}</th><th
                >{t('Expected payment')}</th
              ><th>{t('Latest actual payment')}</th><th>{t('Reviewed settlement')}</th><th
                >{t('Actual paid')}</th
              ><th>{t('Remaining')}</th></tr
            ></thead
          >
          <tbody>
            {#each data.settlements as row}
              <tr
                ><td
                  >{String(row.projectNumber)} · {String(row.periodStart)} → {String(
                    row.periodEnd,
                  )}</td
                ><td>{paymentStateText(locale, row.paymentState)}</td><td
                  >{String(row.expectedPaymentOn ?? '—')}</td
                ><td>{String(row.actualPaymentOn ?? '—')}</td><td
                  >{amount(row.amountMinor, row.currency)}</td
                ><td>{amount(row.paidAmountMinor, row.currency)}</td><td
                  >{amount(row.remainingAmountMinor, row.currency)}</td
                ></tr
              >
            {:else}<tr><td colspan="7">{t('No settlements in this period.')}</td></tr>{/each}
          </tbody>
        </table>
      </TableRegion>
    </section>

    <section
      class="pay-card"
      class:print-empty={data.expenses.length === 0}
      aria-labelledby="owner-pay-expenses-title"
    >
      <h2 id="owner-pay-expenses-title">{t('Reimbursements')}</h2>
      <TableRegion
        class="table-scroll"
        mobileMode="scroll"
        label={t('Reimbursements')}
        scrollInstruction={wp('scrollHint')}
      >
        <table>
          <thead
            ><tr
              ><th>{t('Date')}</th><th>{t('Project')}</th><th>{t('Expense')}</th><th
                >{t('Approval')}</th
              ><th>{t('Reimbursement state')}</th><th>{t('Expected reimbursement')}</th><th
                >{t('Actual reimbursement')}</th
              ><th>{t('Amount')}</th></tr
            ></thead
          >
          <tbody>
            {#each data.expenses as row}
              <tr
                ><td>{String(row.spentOn)}</td><td>{String(row.projectNumber)}</td><td
                  >{row.vendor ? `${String(row.vendor)} · ` : ''}{expenseCategory(row.category)}</td
                ><td>{approval(row.approvalState)}</td><td
                  >{refundStateText(locale, row.reimbursementState)}</td
                ><td>{String(row.expectedReimbursementOn ?? '—')}</td><td
                  >{String(row.reimbursedAt ?? '—').slice(0, 10)}</td
                ><td
                  >{amount(
                    row.reimbursementAmountMinor,
                    row.currency,
                  )}{#if awaitingClassification(row)}<br /><small
                      class="estimate-tag"
                      data-awaiting-classification>{wp('awaitingClassification')}</small
                    >{/if}</td
                ></tr
              >
            {:else}<tr><td colspan="8">{t('No reimbursements in this period.')}</td></tr>{/each}
          </tbody>
        </table>
      </TableRegion>
    </section>
  {:else if !filterProblem}
    <p class="empty-note">{t('Select a worker to review their current pay statement.')}</p>
  {/if}
</section>

<style>
  .owner-pay-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }
  .print-letterhead,
  .print-only {
    display: none;
  }
  .missing-rules {
    padding: 0.6rem 0.8rem;
    border-left: 4px solid var(--ja-status-warning, #a15c00);
    background: var(--ja-status-warning-soft, #fff6e5);
  }
  @page {
    margin: 12mm;
  }
  .pay-interval-line {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
  }
  .owner-pay {
    display: grid;
    gap: 1rem;
    max-width: 100%;
    min-width: 0;
  }
  .owner-pay header h1,
  .pay-card h2 {
    margin: 0 0 0.5rem;
  }
  .owner-pay header p,
  .muted {
    color: var(--text-muted, #536173);
  }
  .back-link {
    width: fit-content;
  }
  .pay-card {
    min-width: 0;
    padding: clamp(1rem, 2vw, 1.5rem);
    border: 1px solid var(--border, #ccd4df);
    border-radius: 0.8rem;
    background: var(--surface, #fff);
  }
  .pay-filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    align-items: end;
    gap: 0.8rem;
  }
  .pay-filters label {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
    font-weight: 600;
  }
  .pay-filters input,
  .pay-filters select,
  .pay-filters button {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    min-height: 2.75rem;
    padding: 0.5rem 0.65rem;
  }
  .pay-filters [aria-invalid='true'] {
    border: 2px solid var(--ja-status-danger, #a40f18);
  }
  .pay-filters small {
    color: var(--ja-status-danger, #a40f18);
    font-weight: 500;
  }
  .money-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: 0.7rem;
    margin: 1rem 0;
  }
  .money-item {
    display: grid;
    gap: 0.3rem;
    padding: 0.8rem;
    border: 1px solid var(--border, #ccd4df);
    border-radius: 0.5rem;
  }
  .money-item strong {
    font-size: 1.3rem;
  }
  :global(.owner-pay .table-scroll) {
    max-width: 100%;
    overflow-x: auto;
  }
  table {
    width: 100%;
    min-width: 43rem;
    border-collapse: collapse;
  }
  th,
  td {
    text-align: left;
    padding: 0.65rem;
    border-bottom: 1px solid var(--border, #ccd4df);
    vertical-align: top;
  }
  th {
    white-space: nowrap;
  }
  .empty-note {
    padding: 1rem;
  }
  .estimate-tag {
    color: var(--text-muted, #536173);
    font-size: 0.8rem;
  }
  @media (max-width: 600px) {
    .pay-filters,
    .money-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  /* Review 2026-11-29 item 8: no clipped columns on A4/Letter, headings kept with their
     tables, empty sections left out, the J&A letterhead and one summary table. Last in
     the sheet so it overrides the screen rules above. */
  @media print {
    .back-link,
    .worker-pay-filter,
    .print-trigger,
    .screen-only,
    .print-empty,
    .pay-interval-line a,
    .owner-pay > header {
      display: none !important;
    }
    :global(.portal-chrome),
    :global(.skip-link),
    :global(.workspace-back),
    :global(.bottom-nav),
    :global(.owner-pay .ui-table-region-instruction) {
      display: none !important;
    }
    .print-letterhead {
      display: grid;
      grid-template-columns: auto 1fr auto;
      align-items: center;
      gap: 0 1rem;
      padding-bottom: 0.5rem;
      border-bottom: 2px solid #1f2a37;
    }
    .print-letterhead img {
      height: 14mm;
      width: auto;
    }
    .print-letterhead > div {
      display: grid;
    }
    .print-letterhead strong {
      font-size: 14pt;
    }
    .print-letterhead dl {
      margin: 0;
      display: grid;
      gap: 0.1rem;
      font-size: 9pt;
      text-align: right;
    }
    .print-letterhead dl div {
      display: flex;
      gap: 0.35rem;
      justify-content: flex-end;
    }
    .print-letterhead dt {
      font-weight: 600;
    }
    .print-letterhead dd {
      margin: 0;
    }
    .print-only {
      display: block;
    }
    .owner-pay {
      gap: 0.6rem;
      font-size: 9.5pt;
    }
    .pay-card {
      padding: 0;
      border: 0;
      border-radius: 0;
    }
    .pay-card h2 {
      font-size: 11.5pt;
      break-after: avoid;
      page-break-after: avoid;
    }
    .pay-card .muted {
      break-before: avoid;
      break-after: avoid;
    }
    :global(.owner-pay .table-scroll) {
      overflow: visible !important;
      max-width: none !important;
      break-before: avoid;
    }
    table {
      min-width: 0 !important;
      width: 100%;
      font-size: 8.5pt;
    }
    thead {
      display: table-header-group;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    th {
      white-space: normal;
    }
    th,
    td {
      padding: 0.25rem 0.3rem;
      overflow-wrap: break-word;
    }
    td:first-child {
      white-space: nowrap;
    }
    :global(html),
    :global(body) {
      background: #fff !important;
    }
  }
</style>
