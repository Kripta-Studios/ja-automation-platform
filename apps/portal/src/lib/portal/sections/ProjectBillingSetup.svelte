<script lang="ts">
  import HistoricalBillingCoverage from './HistoricalBillingCoverage.svelte';
  import { base } from '$app/paths';
  import { invoiceLineGroupingText } from '../invoice-line-grouping-copy';
  import { intervalCopy, intervalLabel, periodRange, type IntervalCopyKey } from '../interval-copy';
  import { expenseInvoiceSummary, expenseInvoiceText, type ExpenseInvoiceCopyKey } from '../expense-invoice-copy';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { onMount, tick, untrack } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { page } from '$app/state';
  import type { ProjectPersonDefaults } from '@ja/database';
  import { StatusBadge } from '$lib/portal/ui';
  import { localizedServerFieldMessage } from '$lib/portal/ui/form-validation';
  import { projectCopy } from '$lib/portal/project-ux-round3-copy';
  import { basisPointsToPercent, hoursTaxText } from '$lib/portal/hours-tax-copy';
  import { requestFinanceGuidedRecovery } from '../finance-guided-recovery';
  import { personDisplayName } from '../display-name';
  import { translateControlledValue } from '$lib/i18n/controlled-values';
  import { normalizePortalLocale } from '$lib/portal-i18n';
  import { billingFixText } from '../billing-fix-copy';
  import { backOfficeText } from '../back-office-copy';
  type Row = Record<string, unknown>;
  type SetupTemplate = {
    id: string;
    name: string;
    version: number;
    config: Record<string, unknown>;
  };

  let {
    projectId,
    currency,
    timezone,
    commercialModel,
    poCap,
    rules,
    legalEntities,
    taxProfiles,
    contacts,
    templates,
    people,
    personDefaults,
    version,
    rulesFingerprint,
    roundingPromptFrom = null,
    roundHoursUp: savedRoundHoursUp = false,
    lineLayout: savedLayout = null,
    roundPaidHoursUp: savedRoundPaidHoursUp = false,
    issuingPrerequisites,
    requestKey,
    canEdit,
    canEditProject,
    canAddIssuerCurrency = false,
    onEditProject,
    form,
    t,
    locale,
    clientInterval = null,
    expenseInvoice = null,
    payHidden = false,
    personDraftStatus = $bindable<(() => { dirty: boolean; pending: boolean }) | null>(null),
  }: {
    projectId: string;
    currency: string;
    timezone: string;
    commercialModel: string;
    poCap: string;
    rules: Row[];
    legalEntities: Row[];
    taxProfiles: Row[];
    contacts: Row[];
    templates: SetupTemplate[];
    personDefaults: ProjectPersonDefaults | null;
    people: Array<{
      id: string;
      name: string;
      customerRate: string | null;
      customerRateAmount: string;
      customerRateBasis?: string;
      internalCostAmount: string;
      defaultOrigin: string | null;
      scheduledRateDates: string[];
      scheduledExpenseDates: string[];
      payConfigured: boolean;
      payType: string;
      payAmount: string;
      percentageBasis: string;
      expenseConfigured: boolean;
      activeExpensePayers: string[];
      expensePayer: string;
      workerReimbursement: string;
      reimbursementSource: 'inherit' | 'override';
      inheritedWorkerReimbursement: string | null;
      reimbursementReviewDate: string;
      clientRecovery: string;
      markupPercent: string;
      assignmentId: string;
      termsEffectiveFrom: string;
      termsFingerprint: string;
      needsReview: boolean;
      issues: string[];
      managerOnly?: boolean;
    }>;
    version: number;
    rulesFingerprint: string;
    roundingPromptFrom?: string | null;
    roundHoursUp?: boolean;
    lineLayout?: string | null;
    roundPaidHoursUp?: boolean;
    issuingPrerequisites: string[];
    requestKey: string;
    canEdit: boolean;
    canEditProject: boolean;
    /** Owner only: "Add EUR to J&A Automation LLC" (existing add-currency path). */
    canAddIssuerCurrency?: boolean;
    onEditProject: (field?: string) => void;
    form?: unknown;
    t: (key: string) => string;
    locale: string;
    /** Client default invoice interval (prefills a new setup; owner request 2026-11-25). */
    clientInterval?: {
      cadence: string | null;
      anchorDate: string | null;
      monthlyCutoffDay: number | null;
    } | null;
    /** Expenses on the same or a separate invoice (owner request 2026-11-26). */
    /** R5: back office without "sees worker pay": read-only "Client pays" list, no pay forms. */
    payHidden?: boolean;
    expenseInvoice?: {
      mode: 'same' | 'separate';
      source: 'project' | 'client' | 'default';
      streams: string;
      clientMode: 'same' | 'separate' | null;
      sameFrom: string | null;
      separateFrom: string | null;
      /** Per diem and allowances while expenses are on a separate invoice (owner answer 14). */
      extrasPlacement?: 'hours' | 'expenses';
    } | null;
    personDraftStatus?: (() => { dirty: boolean; pending: boolean }) | null;
  } = $props();
  const ec = (key: ExpenseInvoiceCopyKey, params: Record<string, string | number> = {}) =>
    expenseInvoiceText(locale as PortalLocale, key, params);
  let expenseEditing = $state(false);
  let expenseChoice = $state<'same' | 'separate'>('same');
  let expenseSaving = $state(false);
  let expenseMessage = $state('');
  let extrasSaving = $state(false);
  // "Attach billed service reports to invoice emails" per open hours/expenses stream
  // (billing_rule.invoice_preview_defaults_json.attachBilledDocuments, absent = on).
  const billedDocs = $derived(
    (page.data as { billedDocumentsSettings?: { labor: boolean | null; expense: boolean | null } | null })
      .billedDocumentsSettings ?? null,
  );
  const billedDocsStreams = $derived(
    billedDocs ? (['labor', 'expense'] as const).filter((stream) => billedDocs[stream] !== null) : [],
  );
  let attachSaving = $state(false);
  let attachMessage = $state('');
  const attachCopy = $derived(
    (
      {
        en: { label: 'Attach billed service reports to invoice emails', hours: 'hours invoice', expenses: 'expenses invoice', saved: 'Saved.', failed: 'Could not save. Try again.' },
        es: { label: 'Adjuntar los informes de servicio facturados a los correos de factura', hours: 'factura de horas', expenses: 'factura de gastos', saved: 'Guardado.', failed: 'No se pudo guardar. Inténtalo de nuevo.' },
        pt: { label: 'Anexar os relatórios de serviço faturados aos e-mails da fatura', hours: 'fatura de horas', expenses: 'fatura de despesas', saved: 'Guardado.', failed: 'Não foi possível guardar. Tenta de novo.' },
      } as const
    )[normalizePortalLocale(locale) as 'en' | 'es' | 'pt'] ?? {
      label: 'Attach billed service reports to invoice emails', hours: 'hours invoice', expenses: 'expenses invoice', saved: 'Saved.', failed: 'Could not save. Try again.',
    },
  );
  const submitAttachBilledDocuments: SubmitFunction = ({ formData, formElement }) => {
    const box = formElement.querySelector<HTMLInputElement>('input[type="checkbox"]');
    formData.set('attachBilledDocuments', String(Boolean(box?.checked)));
    attachSaving = true;
    attachMessage = '';
    return async ({ result, update }) => {
      attachSaving = false;
      attachMessage = result.type === 'success' ? attachCopy.saved : attachCopy.failed;
      await update({ reset: false });
    };
  };
  const expenseDate = (value: string) =>
    new Date(`${value}T12:00:00Z`).toLocaleDateString(
      locale === 'es' ? 'es-ES' : locale === 'pt' ? 'pt-BR' : 'en-GB',
      { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' },
    );

  const entityChoices = $derived(
    legalEntities.filter((item) => String(item.currency) === currency),
  );
  const matchingTax = (entityId: string) =>
    taxProfiles.filter(
      (item) =>
        String(item.currency) === currency &&
        (item.legal_entity_id === null || String(item.legal_entity_id) === entityId),
    );

  const ic = (key: IntervalCopyKey, params: Record<string, string | number> = {}) =>
    intervalCopy(locale, key, params);
  const layoutLabels: Record<string, string> = {
    default: 'Standard',
    'labor-detailed': 'Detailed',
    'labor-summary': 'Summary',
  };
  const layoutLabel = (value: string): string => t(layoutLabels[value] ?? value);
  const taxLabel = (id: string): string =>
    String(
      taxProfiles.find((profile) => String(profile.id) === id)?.name ??
        t('No tax profile configured'),
    );
  type ActionFeedback = {
    action?: string;
    success?: boolean;
    message?: string;
    fields?: Record<string, string[]>;
    fieldErrors?: Record<string, string[]>;
    messageKey?: string;
    values?: Record<string, string>;
    /** Split save (plan 04-invoicing.md section 2). */
    saved?: string[];
    pending?: string[];
    reason?: string;
  };
  const feedback = $derived.by((): ActionFeedback | null => {
    if (!form || typeof form !== 'object' || !('action' in form)) return null;
    return form as ActionFeedback;
  });
  let editingSetup = $state(false);
  // Plan 04-invoicing.md section 2: rates were saved and the invoice part waits for a company
  // in the project currency.
  const invoicePending = $derived(
    feedback?.action === 'saveBillingSetup' &&
      feedback.success === true &&
      feedback.reason === 'no_issuer',
  );
  /** Companies (one per legal name) in another currency that the project currency can be added to. */
  const issuerSources = $derived.by(() => {
    const seen: string[] = [];
    const sources: Row[] = [];
    for (const entity of legalEntities) {
      if (String(entity.currency) === currency) continue;
      const name = String(entity.legal_name ?? '').trim().toLowerCase();
      if (!name || seen.includes(name)) continue;
      seen.push(name);
      sources.push(entity);
    }
    return sources;
  });
  const setupFailure = $derived(
    feedback?.action === 'saveBillingSetup' && !feedback.success ? feedback : null,
  );
  const personFailure = $derived(
    (feedback?.action === 'savePersonTerms' || feedback?.action === 'savePeopleTerms') &&
      !feedback.success
      ? feedback
      : null,
  );
  const personAction = $derived(
    feedback?.action === 'savePersonTerms' || feedback?.action === 'savePeopleTerms',
  );
  const showSetup = $derived(
    version === 0 ||
      editingSetup ||
      Boolean(setupFailure) ||
      Boolean(personFailure) ||
      page.url.searchParams.get('billingStep') === 'people',
  );
  let billingSetupForm = $state<HTMLFormElement>();
  $effect(() => {
    const current = setupFailure;
    if (!current) return;
    void tick().then(() =>
      requestFinanceGuidedRecovery(
        current,
        billingSetupForm,
        'saveBillingSetup',
        'problem.projectDetail.billingSetupInvalid',
        t('Review billing setup'),
      ),
    );
  });
  $effect(() => {
    const current = personFailure;
    if (!current) return;
    step = 3;
    void tick().then(() => {
      const id =
        current.action === 'savePeopleTerms'
          ? 'selected-person-terms'
          : `person-terms-${current.values?.workerId ?? ''}`;
      const form = document.getElementById(id);
      requestFinanceGuidedRecovery(
        current,
        form instanceof HTMLFormElement ? form : undefined,
        current.action ?? 'savePersonTerms',
        'problem.projectDetail.personTermsInvalid',
        t('Check person terms fields'),
      );
    });
  });
  function personRecoveryFields(workerId: string, name: string): string {
    const index = failedBatchRows.findIndex((row) => row.workerId === workerId);
    return index < 0 ? name : `${name} ${index}.${name}`;
  }
  const failedValues = $derived(setupFailure?.values ?? {});
  const personFailedValues = $derived(personFailure?.values ?? {});
  const failedPerson = $derived(people.find((person) => person.id === personFailedValues.workerId));
  const namedPersonFailureMessage = $derived(
    people.reduce(
      (message, person) =>
        person.id && person.name ? message.replaceAll(person.id, person.name) : message,
      t(personFailure?.messageKey ?? personFailure?.message ?? 'Check person terms fields'),
    ),
  );
  const failedBatchRows = $derived.by(() => {
    try {
      const rows = JSON.parse(personFailedValues.rows ?? '[]');
      return Array.isArray(rows) ? (rows as Array<Record<string, string>>) : [];
    } catch {
      return [] as Array<Record<string, string>>;
    }
  });
  const localizeMessages = (messages: readonly string[] | undefined): string =>
    messages?.map((message) => localizedServerFieldMessage(locale, message)).join(', ') ?? '';
  const personFieldError = (workerId: string, name: string): string => {
    if (personFailedValues.workerId === workerId)
      return localizeMessages((personFailure?.fields ?? personFailure?.fieldErrors)?.[name]);
    const batchIndex = failedBatchRows.findIndex((row) => row.workerId === workerId);
    return batchIndex < 0
      ? ''
      : localizeMessages(
          (personFailure?.fields ?? personFailure?.fieldErrors)?.[`${batchIndex}.${name}`],
        );
  };
  const fieldError = (name: string): string => localizeMessages(setupFailure?.fields?.[name]);
  const errorId = (name: string): string => `billing-setup-${name}-error`;
  function failedStep(): number {
    const fields = Object.keys(setupFailure?.fields ?? {});
    if (fields.some((field) => ['mode', 'effectiveFrom'].includes(field))) return 1;
    if (fields.some((field) => ['selectedTemplateId'].includes(field))) return 1;
    if (fields.some((field) => ['templateName', 'saveAsTemplate'].includes(field))) return 4;
    if (
      fields.some((field) =>
        [
          'legalEntityId',
          'laborTaxProfileId',
          'expenseTaxProfileId',
          'hoursTaxName',
          'hoursTaxPercent',
          'cadenceType',
          'expenseCadenceType',
          'anchorDate',
          'expenseAnchorDate',
          'monthlyCutoffDay',
          'expenseMonthlyCutoffDay',
          'invoiceLayout',
          'groupingMode',
          'billingContactId',
          'recipientEmail',
          'paymentTermsDays',
          'autoGenerateDraft',
        ].includes(field),
      )
    )
      return 2;
    return 4;
  }

  // Setup saves remount the wizard. Person saves retain it and reconcile only
  // saved and clean people against the canonical loader response.
  function initialValues() {
    const saved = (key: string, fallback: string): string =>
      typeof failedValues[key] === 'string' ? failedValues[key] : fallback;
    const active = rules
      .filter((rule) => Number(rule.enabled ?? 1) === 1)
      .sort(
        (a, b) =>
          String(b.effective_from).localeCompare(String(a.effective_from)) ||
          Number(b.version) - Number(a.version),
      );
    const labor = active.find((rule) => rule.stream_type === 'labor');
    const expense = active.find(
      (rule) =>
        rule.stream_type === 'expense' &&
        labor &&
        String(rule.effective_from) <= String(labor.effective_from) &&
        (!rule.effective_to || String(rule.effective_to) >= String(labor.effective_from)),
    );
    // N1 auto-pick: the issuer already stored on the billing rule (asked once) stays; otherwise
    // one is picked only when exactly one active issuer uses the project currency. With two or
    // more the select starts empty and asks which company sends these invoices.
    const sameCurrency = legalEntities.filter((item) => String(item.currency) === currency);
    const firstEntityId = String(
      (labor?.legal_entity_id &&
      sameCurrency.some((item) => String(item.id) === String(labor.legal_entity_id))
        ? labor.legal_entity_id
        : undefined) ??
        (sameCurrency.length === 1 ? sameCurrency[0]!.id : undefined) ??
        '',
    );
    return {
      mode: saved(
        'mode',
        // A new setup starts from the client default (expenses on a separate invoice or not).
        !labor
          ? expenseInvoice?.clientMode === 'separate'
            ? 'separate'
            : 'combined'
          : Number(labor.include_expenses ?? 0) === 1
            ? 'combined'
            : 'separate',
      ) as 'combined' | 'separate',
      effectiveFrom: saved(
        'effectiveFrom',
        String(labor?.effective_from ?? '') > projectDate()
          ? String(labor?.effective_from)
          : projectDate(),
      ),
      legalEntityId: saved('legalEntityId', firstEntityId),
      laborTaxProfileId: saved('laborTaxProfileId', String(labor?.tax_profile_id ?? '')),
      expenseTaxProfileId: saved(
        'expenseTaxProfileId',
        String(expense?.tax_profile_id ?? labor?.tax_profile_id ?? ''),
      ),
      // A new setup starts from the client's default invoice interval.
      cadenceType: saved(
        'cadenceType',
        String(labor?.cadence_type ?? clientInterval?.cadence ?? 'monthly'),
      ),
      expenseCadenceType: saved(
        'expenseCadenceType',
        String(
          expense?.cadence_type ?? labor?.cadence_type ?? clientInterval?.cadence ?? 'monthly',
        ),
      ),
      anchorDate: saved(
        'anchorDate',
        String(labor ? (labor.anchor_date ?? '') : (clientInterval?.anchorDate ?? '')),
      ),
      expenseAnchorDate: saved('expenseAnchorDate', String(expense?.anchor_date ?? '')),
      monthlyCutoffDay: saved(
        'monthlyCutoffDay',
        String(labor ? (labor.monthly_cutoff_day ?? '') : (clientInterval?.monthlyCutoffDay ?? '')),
      ),
      expenseMonthlyCutoffDay: saved(
        'expenseMonthlyCutoffDay',
        String(expense?.monthly_cutoff_day ?? ''),
      ),
      invoiceLayout: saved('invoiceLayout', String(labor?.template_id ?? 'default')),
      groupingMode: saved('groupingMode', String(labor?.grouping_mode ?? 'by_worker')),
      lineLayout: saved('lineLayout', savedLayout ?? 'auto'),
      billingContactId: saved('billingContactId', String(labor?.billing_contact_id ?? '')),
      recipientEmail: saved('recipientEmail', String(labor?.recipient_email ?? '')),
      paymentTermsDays: Number(saved('paymentTermsDays', String(labor?.payment_terms_days ?? 30))),
      autoGenerateDraft:
        saved(
          'autoGenerateDraft',
          Number(labor?.auto_generate_draft ?? 0) === 1 ? 'true' : 'false',
        ) === 'true',
    };
  }
  function projectDate(): string {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const value = (kind: 'year' | 'month' | 'day') =>
      parts.find((part) => part.type === kind)?.value ?? '';
    return `${value('year')}-${value('month')}-${value('day')}`;
  }
  const initial = initialValues();
  // Initial wizard state is snapshotted. Person-only saves do not remount it.
  const initialFailure = untrack(() => ({
    active: Boolean(setupFailure),
    personActive: Boolean(personAction),
    step: failedStep(),
    values: { ...failedValues },
  }));
  let step = $state(
    initialFailure.personActive || page.url.searchParams.get('billingStep') === 'people'
      ? 3
      : initialFailure.active
        ? initialFailure.step
        : 1,
  );
  type PersonDraft = {
    effectiveFrom: string;
    customerHourlyRate: string;
    customerRateBasis: string;
    internalCostHourlyRate: string;
    workerPayType: string;
    workerPayAmount: string;
    percentageBasis: string;
    expensePayer: string;
    workerReimbursement: string;
    reimbursementSource: string;
    clientRecovery: string;
    markupPercent: string;
  };
  const expensePayers = [
    'worker',
    'company_card',
    'company_direct',
    'client',
    'third_party',
  ] as const;
  type ExpensePayer = (typeof expensePayers)[number];
  type ExpenseDraft = Pick<
    PersonDraft,
    'reimbursementSource' | 'workerReimbursement' | 'clientRecovery' | 'markupPercent'
  >;
  // Only visited draft choices are retained; loader DTOs do not contain every payer's policy.
  // This component-local cache is excluded from dirty comparisons and save payloads.
  const payerExpenseDrafts = new SvelteMap<string, SvelteMap<ExpensePayer, ExpenseDraft>>();
  function changeExpensePayer(workerId: string, value: string): void {
    const draft = personDrafts[workerId];
    const nextPayer = expensePayers.find((payer) => payer === value);
    if (!draft || !nextPayer || draft.expensePayer === nextPayer) return;
    const previousPayer = expensePayers.find((payer) => payer === draft.expensePayer);
    const snapshots =
      payerExpenseDrafts.get(workerId) ?? new SvelteMap<ExpensePayer, ExpenseDraft>();
    if (previousPayer)
      snapshots.set(previousPayer, {
        reimbursementSource: draft.reimbursementSource,
        workerReimbursement: draft.workerReimbursement,
        clientRecovery: draft.clientRecovery,
        markupPercent: draft.markupPercent,
      });
    payerExpenseDrafts.set(workerId, snapshots);
    draft.expensePayer = nextPayer;
    const retained = snapshots.get(nextPayer);
    if (retained) Object.assign(draft, retained);
    if (nextPayer !== 'worker') draft.workerReimbursement = 'none';
    if (nextPayer === 'client') draft.clientRecovery = 'client_direct';
    else if (draft.clientRecovery === 'client_direct') draft.clientRecovery = 'at_cost';
  }
  function savedPersonDraft(person: (typeof people)[number]): PersonDraft {
    return {
      effectiveFrom: person.termsEffectiveFrom,
      customerHourlyRate: person.customerRateAmount,
      customerRateBasis: person.customerRateBasis ?? 'hourly',
      internalCostHourlyRate: person.internalCostAmount,
      workerPayType: person.payType,
      workerPayAmount: person.payAmount,
      percentageBasis: person.percentageBasis,
      expensePayer: person.expensePayer,
      workerReimbursement: person.workerReimbursement,
      reimbursementSource: person.reimbursementSource,
      clientRecovery: person.clientRecovery,
      markupPercent: person.markupPercent,
    };
  }
  // Baselines and concurrency tokens belong to the draft, not reactive loader props.
  let personBaselines = $state(
    untrack(() =>
      Object.fromEntries(
        people.map((person) => [
          person.id,
          {
            draft: savedPersonDraft(person),
            assignmentId: person.assignmentId,
            fingerprint: person.termsFingerprint,
          },
        ]),
      ),
    ),
  );
  const initialPersonDrafts = untrack(
    () =>
      Object.fromEntries(
        people.map((person) => {
          const failed =
            personFailedValues.workerId === person.id
              ? personFailedValues
              : (failedBatchRows.find((row) => row.workerId === person.id) ?? {});
          const value = (key: keyof PersonDraft, fallback: string) => failed[key] ?? fallback;
          return [
            person.id,
            {
              effectiveFrom: value('effectiveFrom', person.termsEffectiveFrom),
              customerHourlyRate: value('customerHourlyRate', person.customerRateAmount),
              customerRateBasis: value('customerRateBasis', person.customerRateBasis ?? 'hourly'),
              internalCostHourlyRate: value('internalCostHourlyRate', person.internalCostAmount),
              workerPayType: value('workerPayType', person.payType),
              workerPayAmount: value('workerPayAmount', person.payAmount),
              percentageBasis: value('percentageBasis', person.percentageBasis),
              expensePayer: value('expensePayer', person.expensePayer),
              workerReimbursement: value('workerReimbursement', person.workerReimbursement),
              reimbursementSource: value('reimbursementSource', person.reimbursementSource),
              clientRecovery: value('clientRecovery', person.clientRecovery),
              markupPercent: value('markupPercent', person.markupPercent),
            } satisfies PersonDraft,
          ];
        }),
      ) as Record<string, PersonDraft>,
  );
  let personDrafts = $state(initialPersonDrafts);
  let personSubmitting = $state('');
  let pinRatePersonIds = $state<string[]>(
    untrack(() =>
      people
        .filter((person) => {
          const failed =
            personFailedValues.workerId === person.id
              ? personFailedValues
              : failedBatchRows.find((row) => row.workerId === person.id);
          return (
            failed?.pinRates === 'on' ||
            failed?.pinRates === 'true' ||
            String(failed?.pinRates) === 'true'
          );
        })
        .map((person) => person.id),
    ),
  );
  let bulkSourceId = $state(untrack(() => people[0]?.id ?? ''));
  let personNavigatorId = $state(untrack(() => people[0]?.id ?? ''));
  let selectedPersonIds = $state<string[]>(
    untrack(() =>
      failedBatchRows
        .map((row) => row.workerId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  );
  let batchSubmitting = $state(false);
  let personSaveNotice = $state('');
  let personRefreshRequired = $state(false);
  const personSaveBusy = $derived(Boolean(personSubmitting) || batchSubmitting);
  function personIsDirty(workerId: string): boolean {
    const draft = personDrafts[workerId];
    const baseline = personBaselines[workerId]?.draft;
    return Boolean(
      draft &&
      (!baseline ||
        pinRatePersonIds.includes(workerId) ||
        Object.keys(draft).some(
          (key) => draft[key as keyof PersonDraft] !== baseline[key as keyof PersonDraft],
        )),
    );
  }
  const dirtyPersonCount = $derived(people.filter((person) => personIsDirty(person.id)).length);
  const dirtyPersonMessage = $derived(
    t(
      dirtyPersonCount === 1
        ? '{count} person with unsaved changes'
        : '{count} people with unsaved changes',
    ).replace('{count}', String(dirtyPersonCount)),
  );
  const navigatorPersonAvailable = $derived(
    people.some((person) => person.id === personNavigatorId && Boolean(personDrafts[person.id])),
  );
  $effect(() => {
    if (!people.some((person) => person.id === personNavigatorId))
      personNavigatorId = people[0]?.id ?? '';
  });
  onMount(() => {
    personDraftStatus = () => ({
      dirty: canEdit && !submitted && Object.keys(personDrafts).some(personIsDirty),
      pending: personSaveBusy,
    });
    return () => {
      personDraftStatus = null;
    };
  });
  const personControlId = (workerId: string, name: string): string =>
    `person-terms-${workerId}-${name}`;
  const personErrorId = (workerId: string, name: string): string =>
    `${personControlId(workerId, name)}-error`;
  const personHeadingId = (workerId: string): string => personControlId(workerId, 'heading');
  function goToPerson(): void {
    if (personSaveBusy || !navigatorPersonAvailable) return;
    const heading = document.getElementById(personHeadingId(personNavigatorId));
    heading?.scrollIntoView({ block: 'start' });
    heading?.focus({ preventScroll: true });
  }
  function personFieldCaption(workerId: string, name: string): string {
    const captions: Record<string, string> = {
      effectiveFrom: 'Terms effective from',
      customerHourlyRate: 'Customer hourly rate',
      internalCostHourlyRate: 'Internal hourly cost',
      workerPayType: 'Worker compensation method',
      workerPayAmount:
        personDrafts[workerId]?.workerPayType === 'PercentageOfEligibleClientLabor'
          ? 'Worker compensation percentage'
          : 'Worker compensation rate',
      percentageBasis: 'Percentage basis',
      expensePayer: 'Expense payer',
      workerReimbursement: 'Reimburse worker',
      reimbursementSource: 'Worker reimbursement source',
      clientRecovery: 'Charge customer for expense',
      markupPercent: 'Expense markup percentage',
    };
    return t(captions[name] ?? 'Check person terms fields');
  }
  const personErrors = $derived.by(() =>
    people.flatMap((person) =>
      Object.keys(personDrafts[person.id] ?? {}).flatMap((name) => {
        const message = personFieldError(person.id, name);
        return message ? [{ workerId: person.id, name, personName: person.name, message }] : [];
      }),
    ),
  );
  function focusPersonControl(workerId: string, name: string): void {
    const field = document.getElementById(personControlId(workerId, name));
    field?.scrollIntoView({ block: 'center' });
    field?.focus({ preventScroll: true });
  }
  async function focusPersonErrors(): Promise<void> {
    step = 3;
    await tick();
    const summary = document.querySelector<HTMLElement>('[data-person-terms-errors]');
    summary?.scrollIntoView({ block: 'center' });
    summary?.focus({ preventScroll: true });
  }
  function reconcilePersonSave(savedIds: Set<string>, dirtySiblings: Set<string>): void {
    for (const person of people) {
      if (dirtySiblings.has(person.id)) continue;
      const draft = savedPersonDraft(person);
      payerExpenseDrafts.delete(person.id);
      personDrafts[person.id] = { ...draft };
      personBaselines[person.id] = {
        draft,
        assignmentId: person.assignmentId,
        fingerprint: person.termsFingerprint,
      };
      if (savedIds.has(person.id))
        pinRatePersonIds = pinRatePersonIds.filter((id) => id !== person.id);
    }
  }
  const submitPersonTerms: SubmitFunction = ({ formData, cancel }) => {
    if (personSaveBusy || personRefreshRequired) {
      cancel();
      return;
    }
    const workerId = String(formData.get('workerId') ?? '');
    const savedIds = new Set<string>(workerId ? [workerId] : selectedPersonIds);
    const dirtySiblings = new Set(
      Object.keys(personDrafts).filter((id) => !savedIds.has(id) && personIsDirty(id)),
    );
    personSaveNotice = '';
    if (workerId) personSubmitting = workerId;
    else batchSubmitting = true;
    return async ({ result, update }) => {
      let committed = false;
      try {
        if (result.type === 'success' && result.data?.success === true) {
          committed = true;
          await update({ reset: false, invalidateAll: true });
          reconcilePersonSave(savedIds, dirtySiblings);
        } else if (result.type === 'failure' || result.type === 'success') {
          await update({ reset: false, invalidateAll: false });
          await focusPersonErrors();
        } else if (result.type === 'redirect') {
          personSubmitting = '';
          batchSubmitting = false;
          await update({ reset: false, invalidateAll: false });
        } else {
          personRefreshRequired = true;
          personSaveNotice = t(
            'The person save result is unknown. Review the latest terms before trying again.',
          );
          await focusPersonErrors();
        }
      } catch {
        // A transport/refresh failure is never retried as another financial POST.
        personRefreshRequired = true;
        personSaveNotice = t(
          committed
            ? 'Person terms were saved, but could not be refreshed. Reload the page to review them.'
            : 'The person save result is unknown. Review the latest terms before trying again.',
        );
        await focusPersonErrors();
      } finally {
        personSubmitting = '';
        batchSubmitting = false;
      }
    };
  };
  let selectedTemplateId = $state(initialFailure.values.selectedTemplateId ?? '');
  let mode = $state<'combined' | 'separate'>(initial.mode);
  let effectiveFrom = $state(initial.effectiveFrom);
  let legalEntityId = $state(initial.legalEntityId);
  let laborTaxProfileId = $state(initial.laborTaxProfileId);
  let expenseTaxProfileId = $state(initial.expenseTaxProfileId);
  let cadenceType = $state(initial.cadenceType);
  let expenseCadenceType = $state(initial.expenseCadenceType);
  let anchorDate = $state(initial.anchorDate);
  let expenseAnchorDate = $state(initial.expenseAnchorDate);
  let monthlyCutoffDay = $state(initial.monthlyCutoffDay);
  let expenseMonthlyCutoffDay = $state(initial.expenseMonthlyCutoffDay);
  // "Invoice: Monthly, closing on day 25 · Next invoice covers 26 Oct – 25 Nov"
  const nextLaborRule = $derived(
    rules
      .filter((rule) => rule.stream_type === 'labor' && Number(rule.enabled ?? 1) === 1)
      .sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)))[0],
  );
  let invoiceLayout = $state(initial.invoiceLayout);
  let legacyGrouping = $state(initial.groupingMode);
  let lineLayout = $state(initial.lineLayout);
  const groupingMode = $derived(lineLayout === 'auto' ? legacyGrouping : lineLayout === 'worker' ? 'by_worker' : lineLayout === 'detailed' ? 'by_day' : 'by_category');
  let billingContactId = $state(initial.billingContactId);
  let recipientEmail = $state(initial.recipientEmail);
  let paymentTermsDays = $state(initial.paymentTermsDays);
  let autoGenerateDraft = $state(initial.autoGenerateDraft);
  // "Tax on hours" (R0 N2): on when the labor stream uses a one-rate profile (the kind the
  // switch creates); name and percent come from that profile. Saving creates or reuses it.
  const simpleHoursTax = (id: string): { name: string; percent: string } | null => {
    const profile = taxProfiles.find((item) => String(item.id) === id);
    if (!profile) return null;
    let components: Array<{ name?: unknown; basisPoints?: unknown; compound?: unknown }> = [];
    try {
      components = JSON.parse(String(profile.components_json ?? '[]'));
    } catch {
      return null;
    }
    const [only] = components;
    if (components.length !== 1 || !only || Number(only.compound) === 1) return null;
    const basisPoints = Number(only.basisPoints);
    if (!Number.isInteger(basisPoints) || basisPoints < 1) return null;
    return { name: String(profile.name ?? only.name ?? ''), percent: basisPointsToPercent(basisPoints) };
  };
  const savedHoursTax = untrack(() => simpleHoursTax(initial.laborTaxProfileId));
  let hoursTaxOn = $state(
    initialFailure.values.hoursTaxEnabled === undefined
      ? Boolean(savedHoursTax)
      : initialFailure.values.hoursTaxEnabled === 'true',
  );
  let hoursTaxName = $state(initialFailure.values.hoursTaxName ?? savedHoursTax?.name ?? 'Tax');
  let hoursTaxPercent = $state(initialFailure.values.hoursTaxPercent ?? savedHoursTax?.percent ?? '');
  function toggleHoursTax(on: boolean): void {
    hoursTaxOn = on;
    // Off removes the tax from the project's new invoices; on replaces any advanced choice.
    if (expenseTaxProfileId === laborTaxProfileId) expenseTaxProfileId = '';
    laborTaxProfileId = '';
  }
  let roundHoursUp = $state(
    initialFailure.values.roundHoursUp === undefined
      ? untrack(() => savedRoundHoursUp)
      : initialFailure.values.roundHoursUp === 'true',
  );
  let roundPaidHoursUp = $state(
    initialFailure.values.roundPaidHoursUp === undefined
      ? untrack(() => savedRoundPaidHoursUp)
      : initialFailure.values.roundPaidHoursUp === 'true',
  );
  let saveAsTemplate = $state(initialFailure.values.saveAsTemplate === 'true');
  let templateName = $state(initialFailure.values.templateName ?? '');
  let submitted = $state(false);

  $effect(() => {
    if (setupFailure) submitted = false;
  });

  $effect(() => {
    if (!setupFailure?.fields) return;
    let cancelled = false;
    let frame: number | undefined;
    void tick().then(() => {
      if (cancelled) return;
      // The project page first restores its form and focuses its generic
      // notice. Focus this wizard's field after that recovery has settled.
      frame = requestAnimationFrame(() => {
        if (cancelled) return;
        const firstInvalid = document.querySelector<HTMLElement>(
          '.billing-setup [aria-invalid="true"]',
        );
        firstInvalid?.focus();
      });
    });
    return () => {
      cancelled = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  });

  function copyDraftToSelected(): void {
    const source = personDrafts[bulkSourceId];
    if (!source) return;
    for (const workerId of selectedPersonIds) {
      if (workerId === bulkSourceId || !personDrafts[workerId]) continue;
      payerExpenseDrafts.delete(workerId);
      personDrafts[workerId] = {
        ...source,
        effectiveFrom: personDrafts[workerId].effectiveFrom,
      };
    }
  }

  function personPayload(person: (typeof people)[number]) {
    const draft = personDrafts[person.id];
    const baseline = personBaselines[person.id];
    if (!draft || !baseline) return null;
    return {
      projectId,
      projectMemberId: baseline.assignmentId,
      workerId: person.id,
      expectedFingerprint: baseline.fingerprint,
      effectiveFrom: draft.effectiveFrom,
      customerHourlyRate: draft.customerHourlyRate,
      customerRateBasis: draft.customerRateBasis,
      internalCostHourlyRate: draft.internalCostHourlyRate,
      pinRates: pinRatePersonIds.includes(person.id),
      workerPayType: draft.workerPayType,
      workerPayAmount: draft.workerPayAmount,
      percentageBasis: draft.percentageBasis,
      expensePayer: draft.expensePayer,
      workerReimbursement: draft.workerReimbursement,
      reimbursementSource: draft.reimbursementSource,
      clientRecovery: draft.clientRecovery,
      markupPercent: draft.clientRecovery === 'markup' ? draft.markupPercent : '',
    };
  }

  /** Part A of the split save: every person whose rates, pay or expense rules changed. */
  const dirtyPeopleRows = $derived(
    people
      .filter((person) => personIsDirty(person.id))
      .map(personPayload)
      .filter((row) => row !== null),
  );
  const availableTaxes = $derived(matchingTax(legalEntityId));
  /** T65: people by display name ("Gabriel Lamoglia", not the login). */
  const personLabel = (name: string): string => personDisplayName(name) || name;
  /** T65: the commercial model in words ("Time & materials"), never the code 'tm'. */
  const commercialModelLabel = $derived(
    translateControlledValue(normalizePortalLocale(locale), 'billingModel', commercialModel) ||
      commercialModel,
  );
  const missingPeople = $derived(
    people.filter(
      (person) =>
        // T65: a project-manager-only assignment is not billed and needs no terms.
        !person.managerOnly &&
        (person.needsReview ||
        !person.customerRate ||
        !person.payConfigured ||
        !person.expenseConfigured),
    ),
  );
  function personProblems(person: (typeof people)[number]): string[] {
    const problems: string[] = [];
    if (person.managerOnly) return problems;
    if (!person.customerRate)
      problems.push(t('Set a customer hourly rate effective for this assignment.'));
    if (!person.payConfigured) problems.push(t('Set this person’s compensation method and rate.'));
    if (!person.expenseConfigured)
      problems.push(
        t(
          'Set who pays expenses and how the customer is charged. Worker reimbursement follows the project default unless Finance sets a person override.',
        ),
      );
    if (person.issues.includes('missing_internal_cost_rule'))
      problems.push(t('Set an internal cost rule in Finance to complete project economics.'));
    if (person.issues.some((issue) => issue.includes('ambiguous')))
      problems.push(
        t(
          'Conflicting assignments or commercial rules overlap on the effective date. Review their dates in Finance.',
        ),
      );
    if (person.issues.some((issue) => issue.includes('unavailable') || issue.includes('override')))
      problems.push(
        t(
          'A linked commercial rule is unavailable for this assignment or date. Review its scope and effective dates in Finance.',
        ),
      );
    if (person.needsReview && problems.length === 0)
      problems.push(
        t('Review the assignment and commercial rules for the effective date in Finance.'),
      );
    return problems;
  }
  const selectedTemplate = $derived(templates.find((entry) => entry.id === selectedTemplateId));
  const templateModified = $derived(
    Boolean(
      selectedTemplate &&
      [
        ['mode', mode],
        ['legalEntityId', legalEntityId],
        ['laborTaxProfileId', laborTaxProfileId],
        ...(mode === 'separate' ? [['expenseTaxProfileId', expenseTaxProfileId]] : []),
        ['cadenceType', cadenceType],
        ...(mode === 'separate' ? [['expenseCadenceType', expenseCadenceType]] : []),
        ['anchorDate', anchorDate],
        ...(mode === 'separate' ? [['expenseAnchorDate', expenseAnchorDate]] : []),
        ['invoiceLayout', invoiceLayout],
        ['groupingMode', groupingMode],
        ...(lineLayout !== 'auto' ? [['lineLayout', lineLayout]] : []),
        ['paymentTermsDays', paymentTermsDays],
        ['autoGenerateDraft', autoGenerateDraft],
      ].some(([key, value]) => selectedTemplate.config[String(key)] !== value),
    ),
  );

  function applyTemplate(id: string): void {
    selectedTemplateId = id;
    const selected = templates.find((entry) => entry.id === id);
    if (!selected) return;
    const values = selected.config;
    mode = values.mode === 'separate' ? 'separate' : 'combined';
    const entity = String(values.legalEntityId ?? '');
    if (entityChoices.some((entry) => String(entry.id) === entity)) legalEntityId = entity;
    const laborTax = String(values.laborTaxProfileId ?? '');
    if (matchingTax(legalEntityId).some((entry) => String(entry.id) === laborTax))
      laborTaxProfileId = laborTax;
    const expenseTax = String(values.expenseTaxProfileId ?? '');
    if (matchingTax(legalEntityId).some((entry) => String(entry.id) === expenseTax))
      expenseTaxProfileId = expenseTax;
    const templateHoursTax = values.hoursTax as { name?: unknown; basisPoints?: unknown } | undefined;
    hoursTaxOn = Boolean(templateHoursTax);
    if (templateHoursTax) {
      hoursTaxName = String(templateHoursTax.name ?? hoursTaxName);
      hoursTaxPercent = basisPointsToPercent(Number(templateHoursTax.basisPoints ?? 0));
    }
    cadenceType = String(values.cadenceType ?? cadenceType);
    expenseCadenceType = String(values.expenseCadenceType ?? expenseCadenceType);
    anchorDate = String(values.anchorDate ?? '');
    expenseAnchorDate = String(values.expenseAnchorDate ?? '');
    invoiceLayout = String(values.invoiceLayout ?? invoiceLayout);
    legacyGrouping = String(values.groupingMode ?? legacyGrouping);
    lineLayout = String(values.lineLayout ?? 'auto');
    paymentTermsDays = Number(values.paymentTermsDays ?? paymentTermsDays);
    autoGenerateDraft = values.autoGenerateDraft === true;
  }

  async function showStep(nextStep: number): Promise<void> {
    step = nextStep;
    await tick();
    const fieldset = document.querySelector<HTMLElement>(
      '.billing-setup > form[action*="saveBillingSetup"] > fieldset',
    );
    fieldset?.scrollIntoView({ block: 'start' });
    const legend = fieldset?.querySelector<HTMLElement>('legend');
    legend?.setAttribute('tabindex', '-1');
    legend?.focus({ preventScroll: true });
  }

  function previous(): void {
    if (step > 1) void showStep(step - 1);
  }

  function next(): void {
    if (step < 4) void showStep(step + 1);
  }
</script>

<section class="billing-setup" aria-label={t('Project billing setup')}>
  <div class="billing-setup__intro">
    <div>
      <h3>{t(canEdit ? 'Configure this project’s invoices' : 'Project invoice setup')}</h3>
      <p>
        {t(
          canEdit
            ? 'Choose how approved hours and customer-chargeable expenses become invoices. Worker reimbursement follows the project default unless a person override is set in Finance; customer expense charges remain separate.'
            : 'Finance or an owner can configure invoice rules for approved hours and customer-chargeable expenses. This view is read only.',
        )}
      </p>
    </div>
    {#if canEdit && showSetup}<span>{t('Step')} {step} / 4</span>{/if}
  </div>

  {#if canAddIssuerCurrency && version > 0}
    <HistoricalBillingCoverage {form} {locale} {projectId} {t} />
  {/if}

  {#if roundingPromptFrom}
    <form method="POST" action="?/decideInvoiceRounding&tab=billing" data-invoice-rounding-prompt>
      <fieldset>
        <legend>{projectCopy(locale, 'roundPrompt')}</legend>
        <p>{projectCopy(locale, 'roundPromptBody')}</p>
        <label>
          {projectCopy(locale, 'roundPromptFrom')}
          <input required type="date" name="startDate" value={roundingPromptFrom} />
        </label>
        <button type="submit" name="choice" value="yes">{projectCopy(locale, 'roundPromptYes')}</button>
        <button type="submit" name="choice" value="no">{projectCopy(locale, 'roundPromptNo')}</button>
      </fieldset>
    </form>
  {/if}

  <p class="billing-setup__interval" data-project-invoice-interval>
    {#if nextLaborRule}
      <strong
        >{ic('invoiced', {
          interval: intervalLabel(
            locale,
            String(nextLaborRule.cadence_type),
            nextLaborRule.monthly_cutoff_day as number | null,
          ),
        })}</strong
      >
      <span>({ic('fromProject')})</span>
      {#if nextLaborRule.next_period_start && nextLaborRule.next_period_end}
        <span
          >· {ic('nextInvoice', {
            range: periodRange(
              locale,
              String(nextLaborRule.next_period_start),
              String(nextLaborRule.next_period_end),
            ),
          })}</span
        >
      {:else if String(nextLaborRule.cadence_type) === 'milestone'}
        <span>· {ic('noPeriodMilestone')}</span>
      {:else if String(nextLaborRule.cadence_type) === 'manual'}
        <span>· {ic('noPeriodManual')}</span>
      {/if}
    {:else if clientInterval?.cadence}
      <strong
        >{ic('invoiced', {
          interval: intervalLabel(locale, clientInterval.cadence, clientInterval.monthlyCutoffDay),
        })}</strong
      >
      <span>({ic('fromClient')})</span>
    {/if}
  </p>

  {#if expenseInvoice}
    {@const setting = expenseInvoice}
    <div class="billing-setup__expenses" data-project-expense-invoice={setting.mode}>
      <p class="billing-setup__interval">
        <strong>{ec('title')}: {expenseInvoiceSummary(locale as PortalLocale, setting.mode, setting.source)}</strong>
        <span>· {ec(setting.mode === 'separate' ? 'separateHelp' : 'sameHelp')}</span>
        {#if canEdit && !expenseEditing && setting.streams !== 'none'}
          <button
            type="button"
            class="billing-setup__linkbtn"
            onclick={() => {
              expenseChoice = setting.mode;
              expenseMessage = '';
              expenseEditing = true;
            }}
            data-project-expense-invoice-edit>{ec('change')}</button
          >
        {/if}
      </p>
      {#if setting.streams === 'none'}
        <p class="billing-setup__muted">{ec('projectNeedsSetup')}</p>
      {/if}
      {#if expenseMessage}<p class="billing-setup__muted" role="status">{expenseMessage}</p>{/if}
      {#if expenseEditing}
        {@const from = expenseChoice === 'separate' ? setting.separateFrom : setting.sameFrom}
        <form
          method="POST"
          action="?/setExpenseInvoice"
          class="billing-setup__expense-form"
          use:enhance={() => {
            expenseSaving = true;
            return async ({ result, update }) => {
              expenseSaving = false;
              if (result.type === 'success') {
                expenseEditing = false;
                expenseMessage = ec('saved');
                await update({ reset: false });
              } else {
                const data = (result.type === 'failure' ? result.data : null) as { expenseInvoiceMessage?: string } | null;
                expenseMessage = data?.expenseInvoiceMessage ?? ec('saveFailed');
              }
            };
          }}
        >
          <fieldset>
            <legend class="billing-setup__sr">{ec('title')}</legend>
            {#each ['same', 'separate'] as const as option (option)}
              <label class="billing-setup__expense-option"
                ><input
                  type="radio"
                  name="expenseInvoice"
                  value={option}
                  bind:group={expenseChoice}
                  data-project-expense-invoice-option={option}
                /><span
                  ><strong>{ec(option)}</strong><small>{ec(option === 'separate' ? 'separateHelp' : 'sameHelp')}</small></span
                ></label
              >
            {/each}
          </fieldset>
          {#if from && expenseChoice !== setting.mode}
            <p class="billing-setup__muted" data-project-expense-invoice-from>{ec('appliesFrom', { date: expenseDate(from) })}</p>
          {/if}
          <div class="billing-setup__expense-actions">
            <button type="button" class="secondary-button" onclick={() => (expenseEditing = false)}>{ec('cancel')}</button>
            <button
              type="submit"
              class="primary-button"
              disabled={expenseSaving || expenseChoice === setting.mode}
              data-project-expense-invoice-save>{expenseSaving ? ec('saving') : ec('save')}</button
            >
          </div>
        </form>
      {/if}
      {#if setting.streams === 'separate' && setting.extrasPlacement}
        {@const placement = setting.extrasPlacement}
        <form
          method="POST"
          action="?/setExtrasPlacement"
          class="billing-setup__expense-form"
          data-project-extras-placement={placement}
          use:enhance={() => {
            extrasSaving = true;
            return async ({ result, update }) => {
              extrasSaving = false;
              if (result.type === 'success') {
                expenseMessage = ec('saved');
                await update({ reset: false });
              } else {
                const data = (result.type === 'failure' ? result.data : null) as { expenseInvoiceMessage?: string } | null;
                expenseMessage = data?.expenseInvoiceMessage ?? ec('saveFailed');
              }
            };
          }}
        >
          <fieldset disabled={!canEdit || extrasSaving}>
            <legend>{ec('extrasLabel')}</legend>
            {#each ['expenses', 'hours'] as const as option (option)}
              <label class="billing-setup__expense-option"
                ><input
                  type="radio"
                  name="extrasPlacement"
                  value={option}
                  checked={placement === option}
                  onchange={(event) => (event.currentTarget as HTMLInputElement).form?.requestSubmit()}
                  data-project-extras-placement-option={option}
                /><span
                  ><strong>{ec(option === 'hours' ? 'extrasHours' : 'extrasExpenses')}</strong><small>{ec('extrasHelp')}</small></span
                ></label
              >
            {/each}
          </fieldset>
        </form>
      {/if}
    </div>
  {/if}

  {#if canEdit && billedDocsStreams.length}
    <div class="billing-setup__expenses" data-project-attach-billed-documents>
      {#each billedDocsStreams as stream (stream)}
        <form method="POST" action="?/setAttachBilledDocuments" use:enhance={submitAttachBilledDocuments}>
          <input type="hidden" name="streamType" value={stream} />
          <label class="billing-setup__expense-option"
            ><input
              type="checkbox"
              checked={billedDocs?.[stream] !== false}
              disabled={attachSaving}
              onchange={(event) => (event.currentTarget as HTMLInputElement).form?.requestSubmit()}
              data-project-attach-billed-documents-stream={stream}
            /><span
              >{attachCopy.label}{billedDocsStreams.length > 1
                ? ` (${stream === 'labor' ? attachCopy.hours : attachCopy.expenses})`
                : ''}</span
            ></label
          >
        </form>
      {/each}
      {#if attachMessage}<p class="billing-setup__muted" role="status">{attachMessage}</p>{/if}
    </div>
  {/if}

  {#if version > 0}
    <div class:warning={issuingPrerequisites.length > 0} class="readiness-note" role="status">
      <strong>{t('Billing setup saved')}</strong>
      {#if issuingPrerequisites.length > 0}
        <p>{t('Invoice issuance still needs these prerequisites:')}</p>
        <ul>
          {#each [...new Set(issuingPrerequisites)] as issue}
            <li>
              {issue === 'canonical_legal_entity_revision_required'
                ? t('Assign an issuing legal entity revision to this project.')
                : issue === 'missing_accountant_approved_number_policy'
                  ? t('Approve an invoice numbering policy for the issuer.')
                  : issue === 'tax_profile_not_effective'
                    ? t('Choose a tax profile effective for this billing date.')
                    : t('Complete the project billing setup.')}
              {#if issue === 'canonical_legal_entity_revision_required'}
                <a
                  href={`${base}/app/finance?view=commercial&project=${encodeURIComponent(projectId)}&task=Project%20issuing%20authority&lang=${encodeURIComponent(locale)}`}
                  >{t('Project issuing authority')}</a
                >
              {:else if issue === 'missing_accountant_approved_number_policy'}
                <a
                  href={`${base}/app/billing?view=setup&setup=numbering&project=${encodeURIComponent(projectId)}&lang=${encodeURIComponent(locale)}`}
                  >{t('Invoice numbering policy')}</a
                >
              {:else if issue === 'tax_profile_not_effective'}
                <button
                  type="button"
                  class="secondary-button"
                  onclick={() => {
                    editingSetup = true;
                    void showStep(2);
                  }}>{t('Labor tax profile')}</button
                >
              {:else}
                <button type="button" class="secondary-button" onclick={() => (editingSetup = true)}
                  >{t('Review billing setup')}</button
                >
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p>
          {t(
            'Issuing prerequisites are configured. Invoice readiness also checks approved sources and period rules.',
          )}
        </p>
      {/if}
    </div>
  {/if}

  {#if canEdit && !showSetup}
    <button type="button" class="secondary-button" onclick={() => (editingSetup = true)}
      >{t('Review billing setup')}</button
    >
  {/if}

  {#if canEdit && showSetup}
    {#if setupFailure}
      <div class="warning" role="alert">
        <strong>{t('Check billing setup fields')}</strong>
        {#if setupFailure.message}<p>{t(setupFailure.message)}</p>{/if}
        {#if setupFailure.fields}
          <ul>
            {#each Object.entries(setupFailure.fields) as [field, messages]}<li>
                {t(field)}: {localizeMessages(messages)}
              </li>{/each}
          </ul>
        {/if}
      </div>
    {/if}
    {#if invoicePending}
      <div class="warning" role="status" data-invoice-pending>
        <p>{projectCopy(locale, 'ratesSavedInvoicePending', { currency })}</p>
        {#if entityChoices.length === 0}
          {#if canAddIssuerCurrency && issuerSources.length === 1}
            <form method="POST" action="?/addIssuerCurrency&tab=billing" data-add-issuer-currency>
              <input type="hidden" name="sourceLegalEntityId" value={issuerSources[0]!.id} />
              <button type="submit" class="secondary-button"
                >{projectCopy(locale, 'addCurrencyToCompany', {
                  currency,
                  company: String(issuerSources[0]!.legal_name),
                })}</button
              >
            </form>
          {:else if issuerSources.length > 1}
            <a class="secondary-button" href={`${base}/app/billing?view=setup&setup=entity`}
              >{projectCopy(locale, 'chooseCompany')}</a
            >
          {:else}
            <a href={`${base}/app/billing?view=setup&setup=entity`}
              >{billingFixText(locale, 'createIssuerForCurrency', { currency })}</a
            >
          {/if}
        {/if}
      </div>
    {/if}
    <form
      method="POST"
      action="?/saveBillingSetup&tab=billing"
      bind:this={billingSetupForm}
      onsubmit={(event) => {
        // Unsaved person rates travel with this form (part A), so nothing is discarded.
        if (personSaveBusy) {
          event.preventDefault();
          return;
        }
        submitted = true;
      }}
    >
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="expectedVersion" value={version} />
      <input type="hidden" name="expectedRulesFingerprint" value={rulesFingerprint} />
      <input type="hidden" name="requestKey" value={requestKey} />
      <input type="hidden" name="selectedTemplateId" value={selectedTemplateId} />
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="effectiveFrom" value={effectiveFrom} />
      <input type="hidden" name="legalEntityId" value={legalEntityId} />
      <input type="hidden" name="laborTaxProfileId" value={hoursTaxOn ? '' : laborTaxProfileId} />
      <input
        type="hidden"
        name="expenseTaxProfileId"
        value={hoursTaxOn ? '' : expenseTaxProfileId}
      />
      <input type="hidden" name="hoursTaxEnabled" value={hoursTaxOn ? 'true' : 'false'} />
      <input type="hidden" name="hoursTaxName" value={hoursTaxOn ? hoursTaxName : ''} />
      <input type="hidden" name="hoursTaxPercent" value={hoursTaxOn ? hoursTaxPercent : ''} />
      <input type="hidden" name="cadenceType" value={cadenceType} />
      <input type="hidden" name="expenseCadenceType" value={expenseCadenceType} />
      <input type="hidden" name="anchorDate" value={anchorDate} />
      <input type="hidden" name="expenseAnchorDate" value={expenseAnchorDate} />
      <input
        type="hidden"
        name="monthlyCutoffDay"
        value={cadenceType === 'monthly' ? monthlyCutoffDay : ''}
      />
      <input
        type="hidden"
        name="expenseMonthlyCutoffDay"
        value={mode === 'separate' && expenseCadenceType === 'monthly'
          ? expenseMonthlyCutoffDay
          : ''}
      />
      <input type="hidden" name="invoiceLayout" value={invoiceLayout} />
      <input type="hidden" name="groupingMode" value={groupingMode} />
      {#if lineLayout !== 'auto'}<input type="hidden" name="lineLayout" value={lineLayout} />{/if}
      <input type="hidden" name="billingContactId" value={billingContactId} />
      <input type="hidden" name="recipientEmail" value={recipientEmail} />
      <input type="hidden" name="paymentTermsDays" value={paymentTermsDays} />
      <input type="hidden" name="autoGenerateDraft" value={autoGenerateDraft ? 'true' : 'false'} />
      <input type="hidden" name="roundHoursUp" value={roundHoursUp ? 'true' : 'false'} />
      <input type="hidden" name="roundPaidHoursUp" value={roundPaidHoursUp ? 'true' : 'false'} />
      <input type="hidden" name="saveAsTemplate" value={saveAsTemplate ? 'true' : 'false'} />
      <input type="hidden" name="templateName" value={templateName} />
      <!-- Part A: unsaved per-person rates and pay are saved with this form, issuer or not. -->
      <input
        type="hidden"
        name="peopleRows"
        value={dirtyPeopleRows.length ? JSON.stringify(dirtyPeopleRows) : ''}
      />

      {#if step === 1 || setupFailure}
        <fieldset>
          <legend>{t('1. Invoice arrangement')}</legend>
          <label
            >{t('Start from a saved template')}
            <select
              value={selectedTemplateId}
              data-recovery-field="selectedTemplateId"
              onchange={(event) => applyTemplate(event.currentTarget.value)}
              aria-invalid={Boolean(fieldError('selectedTemplateId'))}
              aria-describedby={fieldError('selectedTemplateId')
                ? errorId('selectedTemplateId')
                : undefined}
            >
              <option value="">{t('Configure from scratch')}</option>
              {#each templates as template}
                <option value={template.id}>{template.name} · v{template.version}</option>
              {/each}
            </select>
          </label>
          {#if fieldError('selectedTemplateId')}<small
              id={errorId('selectedTemplateId')}
              class="warning">{fieldError('selectedTemplateId')}</small
            >{/if}
          <p class="hint">
            {t('A template fills defaults only. Review the project and each person before saving.')}
          </p>
          <p class="hint">
            {t('Current commercial model')}: <strong>{commercialModelLabel}</strong> · {t(
              'Current PO cap',
            )}: {#if canEditProject}<button type="button" class="text-button" data-commercial-cap onclick={() => onEditProject('poCapMinor')}>{poCap}</button>{:else}<strong>{poCap}</strong>{/if}. {#if canEditProject}<button
                type="button"
                class="text-button"
                onclick={() => onEditProject()}>{t('Edit project commercial model or cap')}</button
              >{/if}
          </p>
          {#if commercialModel === 'all_in' && expenseInvoice?.mode === 'separate'}
            <!-- Finance review 2026-11-29: "all-in" contradicts expenses billed on their own invoice. -->
            <p class="warning" data-all-in-separate-expenses>{ec('allInSeparate')}</p>
          {/if}
          {#if entityChoices.length === 0}
            <!-- T65: say on the first step that saving needs an issuer in the project currency. -->
            <p class="warning" role="alert" data-issuer-required-step1>
              {billingFixText(locale, 'issuerMissingForCurrency', { currency })}
              <a href={`${base}/app/billing?view=setup&setup=entity`}
                >{billingFixText(locale, 'createIssuerForCurrency', { currency })}</a
              >
            </p>
          {/if}
          <div class="choice-grid">
            <label class:selected={mode === 'combined'}>
              <input type="radio" value="combined" data-recovery-field="mode" bind:group={mode} />
              <strong>{t('One invoice with two sections')}</strong>
              <small
                >{t(
                  'Approved labor and billable expenses appear on the same invoice, with separate section totals.',
                )}</small
              >
            </label>
            <label class:selected={mode === 'separate'}>
              <input type="radio" value="separate" data-recovery-field="mode" bind:group={mode} />
              <strong>{t('Two separate invoices')}</strong>
              <small
                >{t(
                  'Labor and expenses use separate invoice drafts and may use different cadence and tax profiles.',
                )}</small
              >
            </label>
          </div>
          <label
            >{t('Configuration effective from')}
            <input
              type="date"
              data-recovery-field="effectiveFrom"
              bind:value={effectiveFrom}
              required
              aria-invalid={Boolean(fieldError('effectiveFrom'))}
              aria-describedby={fieldError('effectiveFrom') ? errorId('effectiveFrom') : undefined}
            />
          </label>
          {#if fieldError('effectiveFrom')}<small id={errorId('effectiveFrom')} class="warning"
              >{fieldError('effectiveFrom')}</small
            >{/if}
        </fieldset>
      {/if}
      {#if step === 2 || setupFailure}
        <fieldset>
          <legend>{t('2. Billing details')}</legend>
          <div class="field-grid">
            <label
              >{t('Invoice issuer (J&A Automation)')}
              <select
                data-recovery-field="legalEntityId"
                bind:value={legalEntityId}
                required={entityChoices.length > 0}
                aria-invalid={Boolean(fieldError('legalEntityId'))}
                aria-describedby={fieldError('legalEntityId')
                  ? errorId('legalEntityId')
                  : undefined}
                onchange={() => {
                  if (
                    !matchingTax(legalEntityId).some(
                      (item) => String(item.id) === laborTaxProfileId,
                    )
                  )
                    laborTaxProfileId = '';
                  if (
                    !matchingTax(legalEntityId).some(
                      (item) => String(item.id) === expenseTaxProfileId,
                    )
                  )
                    expenseTaxProfileId = '';
                }}
              >
                <option value="">{t('Select entity')}</option>
                {#each entityChoices as entity}<option value={entity.id}
                    >{entity.legal_name} · {entity.currency}</option
                  >{/each}
              </select>
            </label>
            {#if fieldError('legalEntityId')}<small id={errorId('legalEntityId')} class="warning"
                >{fieldError('legalEntityId')}</small
              >{/if}
            <label>{t('Project currency')}<input value={currency} readonly /></label>
            <div class="hours-tax" data-hours-tax={hoursTaxOn ? 'on' : 'off'}>
              <label class="check"
                ><input
                  type="checkbox"
                  data-recovery-field="hoursTaxEnabled"
                  checked={hoursTaxOn}
                  onchange={(event) => toggleHoursTax(event.currentTarget.checked)}
                />{hoursTaxText(locale, 'label')}</label
              >
              <p class="hint">{hoursTaxText(locale, 'help')}</p>
              {#if hoursTaxOn}
                <div class="hours-tax__fields">
                  <label
                    >{hoursTaxText(locale, 'name')}<input
                      data-recovery-field="hoursTaxName"
                      bind:value={hoursTaxName}
                      maxlength="160"
                      required
                      aria-invalid={Boolean(fieldError('hoursTaxName'))}
                      aria-describedby={fieldError('hoursTaxName')
                        ? errorId('hoursTaxName')
                        : undefined}
                    /></label
                  >
                  {#if fieldError('hoursTaxName')}<small
                      id={errorId('hoursTaxName')}
                      class="warning">{fieldError('hoursTaxName')}</small
                    >{/if}
                  <label
                    >{hoursTaxText(locale, 'percent')}<input
                      data-recovery-field="hoursTaxPercent"
                      bind:value={hoursTaxPercent}
                      inputmode="decimal"
                      placeholder="8.5"
                      pattern={'\\d{1,3}([.,]\\d{1,2})?'}
                      required
                      aria-invalid={Boolean(fieldError('hoursTaxPercent'))}
                      aria-describedby={fieldError('hoursTaxPercent')
                        ? errorId('hoursTaxPercent')
                        : undefined}
                    /></label
                  >
                  {#if fieldError('hoursTaxPercent')}<small
                      id={errorId('hoursTaxPercent')}
                      class="warning">{fieldError('hoursTaxPercent')}</small
                    >{/if}
                </div>
              {:else}
                <details class="hours-tax__advanced" open={Boolean(laborTaxProfileId) || undefined}>
                  <summary>{hoursTaxText(locale, 'advanced')}</summary>
                  <label
                    >{t('Labor tax profile')}
                    <select
                      aria-label={t('Labor tax profile')}
                      data-recovery-field="laborTaxProfileId"
                      bind:value={laborTaxProfileId}
                      aria-invalid={Boolean(fieldError('laborTaxProfileId'))}
                      aria-describedby={fieldError('laborTaxProfileId')
                        ? errorId('laborTaxProfileId')
                        : undefined}
                    >
                      <option value="">{t('No tax profile configured')}</option>
                      {#each availableTaxes as tax}<option value={tax.id}>{tax.name}</option
                        >{/each}
                    </select>
                  </label>
                </details>
              {/if}
            </div>
            {#if fieldError('laborTaxProfileId')}<small
                id={errorId('laborTaxProfileId')}
                class="warning">{fieldError('laborTaxProfileId')}</small
              >{/if}
            <label
              >{t('Labor billing cadence')}
              <select
                data-recovery-field="cadenceType"
                bind:value={cadenceType}
                aria-invalid={Boolean(fieldError('cadenceType'))}
                aria-describedby={fieldError('cadenceType') ? errorId('cadenceType') : undefined}
              >
                <option value="weekly">{ic('weekly')}</option><option value="every_14_days"
                  >{ic('every_14_days')}</option
                >
                <option value="semi_monthly">{ic('semi_monthly')}</option><option value="monthly"
                  >{ic('monthly')}</option
                >
                <option value="milestone">{ic('milestone')}</option>
                <option value="manual">{t('Manual')}</option>
              </select>
            </label>
            {#if fieldError('cadenceType')}<small id={errorId('cadenceType')} class="warning"
                >{fieldError('cadenceType')}</small
              >{/if}
            {#if cadenceType === 'every_14_days'}<label
                >{t('Labor cadence anchor date')}<input
                  type="date"
                  data-recovery-field="anchorDate"
                  bind:value={anchorDate}
                  required
                  aria-invalid={Boolean(fieldError('anchorDate'))}
                  aria-describedby={fieldError('anchorDate') ? errorId('anchorDate') : undefined}
                /></label
              >{/if}
            {#if fieldError('anchorDate')}<small id={errorId('anchorDate')} class="warning"
                >{fieldError('anchorDate')}</small
              >{/if}
            {#if cadenceType === 'monthly'}<label
                >{ic('cutoffDay')}<input
                  type="number"
                  min="1"
                  max="28"
                  inputmode="numeric"
                  data-recovery-field="monthlyCutoffDay"
                  bind:value={monthlyCutoffDay}
                  aria-invalid={Boolean(fieldError('monthlyCutoffDay'))}
                /><small>{ic('cutoffHelp')}</small></label
              >{/if}
            {#if fieldError('monthlyCutoffDay')}<small class="warning"
                >{fieldError('monthlyCutoffDay')}</small
              >{/if}
            {#if mode === 'separate' && !hoursTaxOn}
              <label
                >{t('Expense tax profile')}
                <select
                  aria-label={t('Expense tax profile')}
                  data-recovery-field="expenseTaxProfileId"
                  bind:value={expenseTaxProfileId}
                  aria-invalid={Boolean(fieldError('expenseTaxProfileId'))}
                  aria-describedby={fieldError('expenseTaxProfileId')
                    ? errorId('expenseTaxProfileId')
                    : undefined}
                >
                  <option value="">{t('No tax profile configured')}</option>
                  {#each availableTaxes as tax}<option value={tax.id}>{tax.name}</option>{/each}
                </select>
              </label>
              {#if fieldError('expenseTaxProfileId')}<small
                  id={errorId('expenseTaxProfileId')}
                  class="warning">{fieldError('expenseTaxProfileId')}</small
                >{/if}
              <label
                >{t('Expense billing cadence')}
                <select
                  data-recovery-field="expenseCadenceType"
                  bind:value={expenseCadenceType}
                  aria-invalid={Boolean(fieldError('expenseCadenceType'))}
                  aria-describedby={fieldError('expenseCadenceType')
                    ? errorId('expenseCadenceType')
                    : undefined}
                >
                  <option value="weekly">{ic('weekly')}</option><option value="every_14_days"
                    >{ic('every_14_days')}</option
                  >
                  <option value="semi_monthly">{ic('semi_monthly')}</option><option value="monthly"
                    >{ic('monthly')}</option
                  >
                  <option value="milestone">{ic('milestone')}</option>
                  <option value="manual">{t('Manual')}</option>
                </select>
              </label>
              {#if fieldError('expenseCadenceType')}<small
                  id={errorId('expenseCadenceType')}
                  class="warning">{fieldError('expenseCadenceType')}</small
                >{/if}
              {#if expenseCadenceType === 'every_14_days'}<label
                  >{t('Expense cadence anchor date')}<input
                    type="date"
                    data-recovery-field="expenseAnchorDate"
                    bind:value={expenseAnchorDate}
                    required
                    aria-invalid={Boolean(fieldError('expenseAnchorDate'))}
                    aria-describedby={fieldError('expenseAnchorDate')
                      ? errorId('expenseAnchorDate')
                      : undefined}
                  /></label
                >{/if}
              {#if fieldError('expenseAnchorDate')}<small
                  id={errorId('expenseAnchorDate')}
                  class="warning">{fieldError('expenseAnchorDate')}</small
                >{/if}
              {#if expenseCadenceType === 'monthly'}<label
                  >{ic('cutoffDay')}<input
                    type="number"
                    min="1"
                    max="28"
                    inputmode="numeric"
                    data-recovery-field="expenseMonthlyCutoffDay"
                    bind:value={expenseMonthlyCutoffDay}
                  /></label
                >{/if}
            {/if}
            <label
              >{t('Invoice layout')}
              <select
                data-recovery-field="invoiceLayout"
                bind:value={invoiceLayout}
                aria-invalid={Boolean(fieldError('invoiceLayout'))}
                aria-describedby={fieldError('invoiceLayout')
                  ? errorId('invoiceLayout')
                  : undefined}
              >
                <option value="default">{t('Standard')}</option><option value="labor-detailed"
                  >{t('Detailed')}</option
                >
                <option value="labor-summary">{t('Summary')}</option>
              </select>
            </label>
            {#if fieldError('invoiceLayout')}<small id={errorId('invoiceLayout')} class="warning"
                >{fieldError('invoiceLayout')}</small
              >{/if}
            <label
              >{t('Line grouping')}
              <select
                data-recovery-field="groupingMode"
                bind:value={lineLayout}
                aria-invalid={Boolean(fieldError('groupingMode'))}
                aria-describedby={fieldError('groupingMode') ? errorId('groupingMode') : undefined}
              >
                <option value="auto">{invoiceLineGroupingText(normalizePortalLocale(locale), 'autoLayout')}</option>
                <option value="hour_type">{invoiceLineGroupingText(normalizePortalLocale(locale), 'byType')}</option>
                <option value="worker">{invoiceLineGroupingText(normalizePortalLocale(locale), 'label')}</option>
                <option value="detailed">{invoiceLineGroupingText(normalizePortalLocale(locale), 'byDay')}</option>
              </select>
            </label>
            {#if fieldError('groupingMode')}<small id={errorId('groupingMode')} class="warning"
                >{fieldError('groupingMode')}</small
              >{/if}
            <label
              >{t('Billing contact')}
              <select
                data-recovery-field="billingContactId"
                bind:value={billingContactId}
                aria-invalid={Boolean(fieldError('billingContactId'))}
                aria-describedby={fieldError('billingContactId')
                  ? errorId('billingContactId')
                  : undefined}
              >
                <option value="">{t('Use client default')}</option>
                {#each contacts as contact}<option value={contact.id}>{contact.name}</option>{/each}
              </select>
            </label>
            {#if fieldError('billingContactId')}<small
                id={errorId('billingContactId')}
                class="warning">{fieldError('billingContactId')}</small
              >{/if}
            <label
              >{t('Recipient email')}
              <input
                type="email"
                data-recovery-field="recipientEmail"
                bind:value={recipientEmail}
                autocomplete="email"
                aria-invalid={Boolean(fieldError('recipientEmail'))}
                aria-describedby={fieldError('recipientEmail')
                  ? errorId('recipientEmail')
                  : undefined}
              />
            </label>
            {#if fieldError('recipientEmail')}<small id={errorId('recipientEmail')} class="warning"
                >{fieldError('recipientEmail')}</small
              >{/if}
            <label
              >{t('Payment terms (days)')}
              <input
                type="number"
                min="0"
                max="365"
                step="1"
                data-recovery-field="paymentTermsDays"
                bind:value={paymentTermsDays}
                required
                aria-invalid={Boolean(fieldError('paymentTermsDays'))}
                aria-describedby={fieldError('paymentTermsDays')
                  ? errorId('paymentTermsDays')
                  : undefined}
              />
            </label>
            {#if fieldError('paymentTermsDays')}<small
                id={errorId('paymentTermsDays')}
                class="warning">{fieldError('paymentTermsDays')}</small
              >{/if}
          </div>
          <label class="check"
            ><input
              type="checkbox"
              data-recovery-field="autoGenerateDraft"
              bind:checked={autoGenerateDraft}
            />{t('Automatically prepare drafts for review')}</label
          >
          <p class="hint">{t('Invoices are never issued or sent automatically.')}</p>
          <label class="check"
            ><input
              type="checkbox"
              data-recovery-field="roundHoursUp"
              bind:checked={roundHoursUp}
            />{projectCopy(locale, 'roundHoursUp')}</label
          >
          <p class="hint">{projectCopy(locale, 'roundHoursUpHint')}</p>
          <label class="check"
            ><input
              type="checkbox"
              data-recovery-field="roundPaidHoursUp"
              bind:checked={roundPaidHoursUp}
            />{projectCopy(locale, 'roundPay')}</label
          >
          <p class="hint">{projectCopy(locale, 'roundPayHelp')}</p>
          {#if entityChoices.length === 0}
            <p class="warning" role="alert">
              {billingFixText(locale, 'issuerMissingForCurrency', { currency })}
              <a
                href={`${base}/app/finance?view=commercial&project=${encodeURIComponent(projectId)}`}
                >{t('Configure invoice issuers')}</a
              >
            </p>
            <p class="hint" data-issuer-only-for-invoices>
              {projectCopy(locale, 'issuerOnlyForInvoices')}
            </p>
          {/if}
        </fieldset>
      {/if}
      {#if step === 3 && payHidden}
        <fieldset id="project-person-conditions" tabindex="-1" data-person-terms-pay-hidden>
          <legend>{t('3. Review each person')}</legend>
          <p class="hint">{backOfficeText(locale, 'payHiddenNote')}</p>
          <table class="client-pays-table">
            <thead>
              <tr>
                <th scope="col">{t('Person')}</th>
                <th scope="col">{backOfficeText(locale, 'clientPays', { currency })}</th>
                <th scope="col">{backOfficeText(locale, 'expenseRule')}</th>
              </tr>
            </thead>
            <tbody>
              {#each people as person (person.id)}
                <tr>
                  <th scope="row">{personLabel(person.name)}</th>
                  <td>{person.customerRate ?? backOfficeText(locale, 'noClientRate')}</td>
                  <td>{person.expenseConfigured ? t('Configured') : t('Missing')}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </fieldset>
      {/if}
      {#if step === 3 && !payHidden}
        <fieldset id="project-person-conditions" tabindex="-1">
          <legend>{t('3. Review each person')}</legend>
          <p>
            {t(
              'Set each assigned person’s customer charge, compensation and expense treatment here. Save each person before continuing.',
            )}
          </p>
          {#if people.length > 1}
            <div class="person-navigation">
              <label for={`person-terms-navigator-${projectId}`}>
                {t('Person')}
                <select
                  id={`person-terms-navigator-${projectId}`}
                  bind:value={personNavigatorId}
                  disabled={personSaveBusy}
                >
                  {#each people as person}<option value={person.id}>{personLabel(person.name)}</option>{/each}
                </select>
              </label>
              <button
                type="button"
                class="secondary-button"
                disabled={personSaveBusy || !navigatorPersonAvailable}
                onclick={goToPerson}>{t('Go to person')}</button
              >
            </div>
          {/if}
          {#if canEdit && people.length > 0}
            <p class="hint" role="status" aria-live="polite" aria-atomic="true">
              {dirtyPersonMessage}
            </p>
          {/if}
          {#if personFailure || personSaveNotice}<div
              class="warning"
              role="alert"
              tabindex="-1"
              data-person-terms-errors
            >
              <strong>{t('Check person terms fields')}</strong>
              {#if failedPerson}
                <p>{personLabel(failedPerson.name)}</p>
              {/if}
              {#if personSaveNotice}<p>{personSaveNotice}</p>{/if}
              {#if personFailure && namedPersonFailureMessage}<p>
                  {namedPersonFailureMessage}
                </p>{/if}
              {#if personErrors.length}<ul>
                  {#each personErrors as error}<li>
                      <a
                        href={`#${personControlId(error.workerId, error.name)}`}
                        onclick={(event) => {
                          event.preventDefault();
                          focusPersonControl(error.workerId, error.name);
                        }}>{error.personName} · {personFieldCaption(error.workerId, error.name)}</a
                      >: {error.message}
                    </li>{/each}
                </ul>{/if}
            </div>{/if}
          {#if canEdit && people.length > 1}
            <div class="bulk-defaults">
              <label
                >{t('Copy draft terms from')}
                <select bind:value={bulkSourceId}>
                  {#each people as person}<option value={person.id}>{personLabel(person.name)}</option>{/each}
                </select>
              </label>
              <button
                type="button"
                class="secondary-button"
                disabled={selectedPersonIds.length === 0 || personSaveBusy}
                onclick={copyDraftToSelected}
              >
                {t('Apply to selected people')}
              </button>
              <button
                type="button"
                class="primary-button"
                disabled={selectedPersonIds.length === 0 || personSaveBusy || personRefreshRequired}
                onclick={() => {
                  (
                    document.getElementById('selected-person-terms') as HTMLFormElement
                  )?.requestSubmit();
                }}>{batchSubmitting ? t('Saving…') : t('Save selected people')}</button
              >
              <p class="hint">
                {t(
                  'Copies the source person’s draft terms, keeping each selected person’s effective date. Review the terms and dates, then save together or individually. Existing agreements change only when saved.',
                )}
              </p>
            </div>
          {/if}
          <div class="people-list" inert={personSaveBusy}>
            {#each people as person}
              {@const draft = personDrafts[person.id]}
              {#if draft}
                <div class="person-terms">
                  <div class="person-heading">
                    <h4 id={personHeadingId(person.id)} tabindex="-1">{personLabel(person.name)}</h4>
                    {#if person.managerOnly}<StatusBadge
                        variant="neutral"
                        text={billingFixText(locale, 'managerNotBilled')}
                      />{/if}
                    {#if canEdit && personIsDirty(person.id)}
                      <StatusBadge variant="warning" text={t('Unsaved changes')} />
                    {/if}
                  </div>
                  {#if person.scheduledRateDates.length || person.scheduledExpenseDates.length}<p
                      class="hint"
                    >
                      {t(
                        'Future person terms are saved. Current values remain in effect until their effective date.',
                      )}
                      {t('Rates and pay')}: {person.scheduledRateDates.join(', ') || t('Unchanged')} ·
                      {t('Expense terms')}: {person.scheduledExpenseDates.join(', ') ||
                        t('Unchanged')} ·
                      <a href={`${base}/app/finance?view=commercial&project=${projectId}`}
                        >{t('Review scheduled commercial terms')}</a
                      >
                    </p>{/if}
                  {#if person.defaultOrigin}<p class="hint">
                      {t(
                        'Started from saved project defaults. Later person agreements are independent.',
                      )}
                    </p>{/if}
                  {#if canEdit && personDefaults}<button
                      type="button"
                      class="secondary-button"
                      onclick={() => {
                        payerExpenseDrafts.delete(person.id);
                        Object.assign(draft, personDefaults.config);
                        draft.customerRateBasis =
                          personDefaults.config.customerRateBasis ?? 'hourly';
                        draft.reimbursementSource = 'override';
                        if (!pinRatePersonIds.includes(person.id))
                          pinRatePersonIds = [...pinRatePersonIds, person.id];
                        if (draft.effectiveFrom < personDefaults.effectiveFrom)
                          draft.effectiveFrom = personDefaults.effectiveFrom;
                      }}>{t('Use project defaults in this draft')}</button
                    >
                    <p class="hint">
                      {t('Review the effective date and save person terms to apply these values.')}
                    </p>{/if}
                  {#if canEdit && people.length > 1}
                    <label class="bulk-select"
                      ><input
                        type="checkbox"
                        checked={selectedPersonIds.includes(person.id)}
                        onchange={(event) => {
                          selectedPersonIds = event.currentTarget.checked
                            ? [...selectedPersonIds, person.id]
                            : selectedPersonIds.filter((id) => id !== person.id);
                        }}
                      />{t('Select this person for bulk actions')}</label
                    >
                  {/if}
                  <p class="hint">
                    {t('Current customer rate')}: {#if canEdit}<button type="button" class="text-button" data-current-customer-rate={person.id} onclick={() => focusPersonControl(person.id, 'customerHourlyRate')}>{person.customerRate ?? t('Missing')}</button>{:else}{person.customerRate ?? t('Missing')}{/if} · {t(
                      'Worker pay',
                    )}: {person.payConfigured ? t('Configured') : t('Missing')} · {t(
                      'Expense policy',
                    )}: {person.expenseConfigured ? t('Configured') : t('Missing')}
                  </p>
                  {#if personProblems(person).length > 0}
                    <ul
                      class="warning"
                      aria-label={`${personLabel(person.name)}: ${t('Commercial setup needs attention')}`}
                    >
                      {#each personProblems(person) as problem}<li>{problem}</li>{/each}
                    </ul>
                  {/if}
                  {#if canEdit}
                    <label class="bulk-select"
                      ><input
                        type="checkbox"
                        checked={pinRatePersonIds.includes(person.id)}
                        onchange={(event) => {
                          pinRatePersonIds = event.currentTarget.checked
                            ? [...pinRatePersonIds, person.id]
                            : pinRatePersonIds.filter((id) => id !== person.id);
                        }}
                      />{t('Save these rates as explicit person overrides')}</label
                    >
                    <p class="hint">
                      {t(
                        'Changed rates become person overrides. Select this option to also preserve rates that currently match a default. Unchanged rates keep their current source otherwise.',
                      )}
                    </p>
                    <div class="person-fields">
                      <label
                        >{t('Terms effective from')}<input
                          type="date"
                          id={personControlId(person.id, 'effectiveFrom')}
                          data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                          data-recovery-field={personRecoveryFields(person.id, 'effectiveFrom')}
                          aria-describedby={personFieldError(person.id, 'effectiveFrom')
                            ? personErrorId(person.id, 'effectiveFrom')
                            : undefined}
                          disabled={personSaveBusy}
                          bind:value={draft.effectiveFrom}
                          aria-invalid={Boolean(personFieldError(person.id, 'effectiveFrom'))}
                          required
                        />{#if personFieldError(person.id, 'effectiveFrom')}<span
                            class="warning"
                            id={personErrorId(person.id, 'effectiveFrom')}
                            >{personFieldError(person.id, 'effectiveFrom')}</span
                          >{/if}</label
                      >
                      <label
                        >{t('Customer billing unit')}
                        <select
                          data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                          data-recovery-field={personRecoveryFields(person.id, 'customerRateBasis')}
                          bind:value={draft.customerRateBasis}
                          disabled={personSaveBusy}
                        >
                          <option value="hourly">{t('Hourly')}</option>
                          <option value="daily">{t('Daily')}</option>
                          <option value="weekly">{t('Weekly')}</option>
                        </select>
                        <small
                          >{t(
                            'Charge the full rate once per person for each worked day or Monday–Sunday week with approved work. Actual hours and worker pay remain independent.',
                          )}</small
                        >
                      </label>
                      <label
                        >{t(
                          draft.customerRateBasis === 'daily'
                            ? 'Customer daily rate'
                            : draft.customerRateBasis === 'weekly'
                              ? 'Customer weekly rate'
                              : 'Customer hourly rate',
                        )} ({currency})<input
                          type="text"
                          inputmode="decimal"
                          id={personControlId(person.id, 'customerHourlyRate')}
                          data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                          data-recovery-field={personRecoveryFields(
                            person.id,
                            'customerHourlyRate',
                          )}
                          aria-describedby={personFieldError(person.id, 'customerHourlyRate')
                            ? personErrorId(person.id, 'customerHourlyRate')
                            : undefined}
                          disabled={personSaveBusy}
                          bind:value={draft.customerHourlyRate}
                          aria-invalid={Boolean(personFieldError(person.id, 'customerHourlyRate'))}
                          required
                        />{#if personFieldError(person.id, 'customerHourlyRate')}<span
                            class="warning"
                            id={personErrorId(person.id, 'customerHourlyRate')}
                            >{personFieldError(person.id, 'customerHourlyRate')}</span
                          >{/if}</label
                      >
                      <label
                        >{t('Internal hourly cost')} ({currency})<input
                          type="text"
                          inputmode="decimal"
                          id={personControlId(person.id, 'internalCostHourlyRate')}
                          data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                          data-recovery-field={personRecoveryFields(
                            person.id,
                            'internalCostHourlyRate',
                          )}
                          aria-describedby={personFieldError(person.id, 'internalCostHourlyRate')
                            ? personErrorId(person.id, 'internalCostHourlyRate')
                            : undefined}
                          disabled={personSaveBusy}
                          bind:value={draft.internalCostHourlyRate}
                          aria-invalid={Boolean(
                            personFieldError(person.id, 'internalCostHourlyRate'),
                          )}
                          required
                        />{#if personFieldError(person.id, 'internalCostHourlyRate')}<span
                            class="warning"
                            id={personErrorId(person.id, 'internalCostHourlyRate')}
                            >{personFieldError(person.id, 'internalCostHourlyRate')}</span
                          >{/if}</label
                      >
                      <label
                        >{t('Worker compensation method')}<select
                          id={personControlId(person.id, 'workerPayType')}
                          data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                          data-recovery-field={personRecoveryFields(person.id, 'workerPayType')}
                          aria-describedby={personFieldError(person.id, 'workerPayType')
                            ? personErrorId(person.id, 'workerPayType')
                            : undefined}
                          aria-invalid={Boolean(personFieldError(person.id, 'workerPayType'))}
                          disabled={personSaveBusy}
                          bind:value={draft.workerPayType}
                        >
                          <option value="Hourly">{t('Hourly')}</option><option value="Daily"
                            >{t('Daily')}</option
                          >
                          <option value="FixedPerBillingPeriod"
                            >{t('Fixed per billing period')}</option
                          >
                          <option value="FixedProjectAmount">{t('Fixed project amount')}</option>
                          <option value="PercentageOfEligibleClientLabor"
                            >{t('Percentage of eligible client labor')}</option
                          >
                        </select>{#if personFieldError(person.id, 'workerPayType')}<span
                            class="warning"
                            id={personErrorId(person.id, 'workerPayType')}
                            >{personFieldError(person.id, 'workerPayType')}</span
                          >{/if}</label
                      >
                      <label
                        >{draft.workerPayType === 'PercentageOfEligibleClientLabor'
                          ? t('Worker compensation percentage')
                          : t('Worker compensation rate')}
                        {draft.workerPayType === 'PercentageOfEligibleClientLabor'
                          ? '(%)'
                          : `(${currency})`}<input
                          type="text"
                          inputmode="decimal"
                          id={personControlId(person.id, 'workerPayAmount')}
                          data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                          data-recovery-field={personRecoveryFields(person.id, 'workerPayAmount')}
                          aria-describedby={personFieldError(person.id, 'workerPayAmount')
                            ? personErrorId(person.id, 'workerPayAmount')
                            : undefined}
                          disabled={personSaveBusy}
                          bind:value={draft.workerPayAmount}
                          aria-invalid={Boolean(personFieldError(person.id, 'workerPayAmount'))}
                          required
                        />{#if personFieldError(person.id, 'workerPayAmount')}<span
                            class="warning"
                            id={personErrorId(person.id, 'workerPayAmount')}
                            >{personFieldError(person.id, 'workerPayAmount')}</span
                          >{/if}</label
                      >
                      {#if draft.workerPayType === 'PercentageOfEligibleClientLabor'}<label
                          >{t('Percentage basis')}<select
                            id={personControlId(person.id, 'percentageBasis')}
                            data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                            data-recovery-field={personRecoveryFields(person.id, 'percentageBasis')}
                            aria-describedby={personFieldError(person.id, 'percentageBasis')
                              ? personErrorId(person.id, 'percentageBasis')
                              : undefined}
                            aria-invalid={Boolean(personFieldError(person.id, 'percentageBasis'))}
                            disabled={personSaveBusy}
                            bind:value={draft.percentageBasis}
                            ><option value="CLIENT_LABOR_BEFORE_TAX"
                              >{t('Client labor before tax')}</option
                            ><option value="CLIENT_LABOR_AFTER_APPROVED_DISCOUNT"
                              >{t('Client labor after approved discount')}</option
                            ><option value="ISSUED_ELIGIBLE_LABOR"
                              >{t('Issued eligible labor')}</option
                            ><option value="COLLECTED_ELIGIBLE_LABOR"
                              >{t('Collected eligible labor')}</option
                            ></select
                          >{#if personFieldError(person.id, 'percentageBasis')}<span
                              class="warning"
                              id={personErrorId(person.id, 'percentageBasis')}
                              >{personFieldError(person.id, 'percentageBasis')}</span
                            >{/if}</label
                        >{/if}
                      <label
                        >{t('Expense payer')}<select
                          id={personControlId(person.id, 'expensePayer')}
                          data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                          data-recovery-field={personRecoveryFields(person.id, 'expensePayer')}
                          aria-describedby={personFieldError(person.id, 'expensePayer')
                            ? personErrorId(person.id, 'expensePayer')
                            : undefined}
                          aria-invalid={Boolean(personFieldError(person.id, 'expensePayer'))}
                          disabled={personSaveBusy}
                          value={draft.expensePayer}
                          onchange={(event) =>
                            changeExpensePayer(person.id, event.currentTarget.value)}
                          ><option value="worker">{t('Worker')}</option><option value="company_card"
                            >{t('Company card')}</option
                          ><option value="company_direct">{t('Company direct')}</option><option
                            value="client">{t('Client')}</option
                          ><option value="third_party">{t('Third party')}</option></select
                        >{#if personFieldError(person.id, 'expensePayer')}<span
                            class="warning"
                            id={personErrorId(person.id, 'expensePayer')}
                            >{personFieldError(person.id, 'expensePayer')}</span
                          >{/if}</label
                      >
                      <label
                        >{t('Worker reimbursement source')}<select
                          id={personControlId(person.id, 'reimbursementSource')}
                          data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                          data-recovery-field={personRecoveryFields(
                            person.id,
                            'reimbursementSource',
                          )}
                          aria-describedby={personFieldError(person.id, 'reimbursementSource')
                            ? personErrorId(person.id, 'reimbursementSource')
                            : undefined}
                          aria-invalid={Boolean(personFieldError(person.id, 'reimbursementSource'))}
                          disabled={personSaveBusy}
                          bind:value={draft.reimbursementSource}
                          onchange={(event) => {
                            if (
                              event.currentTarget.value === 'inherit' &&
                              draft.expensePayer === 'worker' &&
                              draft.effectiveFrom === person.reimbursementReviewDate &&
                              person.inheritedWorkerReimbursement !== null
                            )
                              draft.workerReimbursement = person.inheritedWorkerReimbursement;
                          }}
                          ><option value="inherit">{t('Use project reimbursement default')}</option
                          ><option value="override">{t('Override for this person')}</option></select
                        >{#if personFieldError(person.id, 'reimbursementSource')}<span
                            class="warning"
                            id={personErrorId(person.id, 'reimbursementSource')}
                            >{personFieldError(person.id, 'reimbursementSource')}</span
                          >{/if}</label
                      >
                      {#if draft.reimbursementSource === 'inherit'}
                        <p
                          class="hint"
                          data-inherited-reimbursement
                          tabindex="-1"
                          id={personControlId(person.id, 'workerReimbursement')}
                          data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                          data-recovery-field={personRecoveryFields(
                            person.id,
                            'workerReimbursement',
                          )}
                          aria-invalid={Boolean(personFieldError(person.id, 'workerReimbursement'))}
                          aria-describedby={personFieldError(person.id, 'workerReimbursement')
                            ? personErrorId(person.id, 'workerReimbursement')
                            : undefined}
                        >
                          {t('Reimburse worker')}: {draft.expensePayer !== 'worker'
                            ? t('No reimbursement')
                            : draft.effectiveFrom === person.reimbursementReviewDate &&
                                person.inheritedWorkerReimbursement !== null
                              ? t(
                                  person.inheritedWorkerReimbursement === 'at_cost'
                                    ? 'At cost'
                                    : 'No reimbursement',
                                )
                              : t(
                                  'Inherited reimbursement is resolved for the effective date when saved.',
                                )}
                          {#if personFieldError(person.id, 'workerReimbursement')}<span
                              class="warning"
                              id={personErrorId(person.id, 'workerReimbursement')}
                              >{personFieldError(person.id, 'workerReimbursement')}</span
                            >{/if}
                        </p>
                      {:else}
                        <label
                          >{t('Reimburse worker')}<select
                            id={personControlId(person.id, 'workerReimbursement')}
                            data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                            data-recovery-field={personRecoveryFields(
                              person.id,
                              'workerReimbursement',
                            )}
                            aria-describedby={personFieldError(person.id, 'workerReimbursement')
                              ? personErrorId(person.id, 'workerReimbursement')
                              : undefined}
                            aria-invalid={Boolean(
                              personFieldError(person.id, 'workerReimbursement'),
                            )}
                            bind:value={draft.workerReimbursement}
                            disabled={personSaveBusy ||
                              draft.expensePayer !== 'worker' ||
                              draft.reimbursementSource === 'inherit'}
                            ><option value="at_cost">{t('At cost')}</option><option value="none"
                              >{t('No reimbursement')}</option
                            ></select
                          >{#if personFieldError(person.id, 'workerReimbursement')}<span
                              class="warning"
                              id={personErrorId(person.id, 'workerReimbursement')}
                              >{personFieldError(person.id, 'workerReimbursement')}</span
                            >{/if}</label
                        >
                      {/if}
                      <label
                        >{t('Charge customer for expense')}<select
                          id={personControlId(person.id, 'clientRecovery')}
                          data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                          data-recovery-field={personRecoveryFields(person.id, 'clientRecovery')}
                          aria-describedby={personFieldError(person.id, 'clientRecovery')
                            ? personErrorId(person.id, 'clientRecovery')
                            : undefined}
                          aria-invalid={Boolean(personFieldError(person.id, 'clientRecovery'))}
                          bind:value={draft.clientRecovery}
                          disabled={personSaveBusy || draft.expensePayer === 'client'}
                          ><option value="at_cost">{t('At cost')}</option><option value="markup"
                            >{t('Cost plus markup')}</option
                          ><option value="included">{t('Included in labor price')}</option><option
                            value="non_billable">{t('Do not charge customer')}</option
                          ><option value="client_direct">{t('Client pays directly')}</option
                          ></select
                        >{#if personFieldError(person.id, 'clientRecovery')}<span
                            class="warning"
                            id={personErrorId(person.id, 'clientRecovery')}
                            >{personFieldError(person.id, 'clientRecovery')}</span
                          >{/if}</label
                      >
                      {#if draft.clientRecovery === 'markup'}<label
                          >{t('Expense markup percentage')}<input
                            type="text"
                            inputmode="decimal"
                            id={personControlId(person.id, 'markupPercent')}
                            data-recovery-form={`person-terms-${person.id} selected-person-terms`}
                            data-recovery-field={personRecoveryFields(person.id, 'markupPercent')}
                            aria-describedby={personFieldError(person.id, 'markupPercent')
                              ? personErrorId(person.id, 'markupPercent')
                              : undefined}
                            disabled={personSaveBusy}
                            bind:value={draft.markupPercent}
                            aria-invalid={Boolean(personFieldError(person.id, 'markupPercent'))}
                            required
                          />{#if personFieldError(person.id, 'markupPercent')}<span
                              class="warning"
                              id={personErrorId(person.id, 'markupPercent')}
                              >{personFieldError(person.id, 'markupPercent')}</span
                            >{/if}</label
                        >{/if}
                    </div>
                    <p class="hint" data-expense-billability-help>
                      {t(
                        'Non-billable means the expense is not charged to the customer. Worker reimbursement is separate: J&A can reimburse a worker for a $100 expense while charging the customer $0.',
                      )}
                    </p>
                    <p class="hint">
                      {t(
                        'Expense treatment applies to the selected payer only. Policies for other payers remain active.',
                      )}
                      {t('project.personTerms.payerDraftHelp')}
                    </p>
                    {#if person.activeExpensePayers.filter((payer) => payer !== draft.expensePayer).length > 0}
                      <p class="warning">
                        {t('Other active expense payer policies')}: {person.activeExpensePayers
                          .filter((payer) => payer !== draft.expensePayer)
                          .join(', ')}. {t(
                          'To stop reimbursing worker-paid claims, set the project default or a person override in Finance.',
                        )}
                      </p>
                    {/if}
                    <p class="hint">
                      {t(
                        'Existing terms on the same date are immutable. Choose a later effective date to change them.',
                      )}
                    </p>
                    <button
                      type="button"
                      class="secondary-button"
                      disabled={personSaveBusy || personRefreshRequired}
                      onclick={() => {
                        (
                          document.getElementById(`person-terms-${person.id}`) as HTMLFormElement
                        )?.requestSubmit();
                      }}
                      >{personSubmitting === person.id
                        ? t('Saving…')
                        : t('Save person terms')}</button
                    >
                  {/if}
                </div>
              {/if}
            {:else}<p class="warning">
                {t('No workers are assigned. Add people before issuing invoices.')}
              </p>{/each}
          </div>
          {#if missingPeople.length > 0}
            <div class="warning" role="status">
              <strong>{t('Commercial setup needs attention')}</strong>
              <p>
                {t(
                  'Review these people and save the missing or conflicting terms before preparing their records for billing.',
                )}
              </p>
              <ul>
                {#each missingPeople as person}<li>
                    <strong>{personLabel(person.name)}:</strong>
                    {personProblems(person).join(' ')}
                  </li>{/each}
              </ul>
            </div>
          {/if}
          <a href={`${base}/app/finance?view=commercial&project=${encodeURIComponent(projectId)}`}
            >{t('Advanced commercial rules')}</a
          >
        </fieldset>
      {/if}
      {#if step === 4 || setupFailure}
        <fieldset>
          <legend>{t('4. Review and save')}</legend>
          <dl class="review">
            <div>
              <dt>{t('Invoice arrangement')}</dt>
              <dd>
                {mode === 'combined'
                  ? t('One invoice with two sections')
                  : t('Two separate invoices')}
              </dd>
            </div>
            <div>
              <dt>{t('Effective from')}</dt>
              <dd>{effectiveFrom}</dd>
            </div>
            <div>
              <dt>{t('Currency')}</dt>
              <dd>{currency}</dd>
            </div>
            <div>
              <dt>{t('Invoice issuer (J&A Automation)')}</dt>
              <dd>
                {(() => {
                  const chosen = entityChoices.find((entity) => String(entity.id) === legalEntityId);
                  return chosen ? `${String(chosen.legal_name)} · ${String(chosen.currency)}` : '—';
                })()}
              </dd>
            </div>
            {#if hoursTaxOn}<div>
                <dt>{hoursTaxText(locale, 'label')}</dt>
                <dd>{hoursTaxName} {hoursTaxPercent}%</dd>
              </div>{:else}<div>
                <dt>{t('Labor tax profile')}</dt>
                <dd>{taxLabel(laborTaxProfileId)}</dd>
              </div>{/if}
            {#if mode === 'separate' && !hoursTaxOn}<div>
                <dt>{t('Expense tax profile')}</dt>
                <dd>{taxLabel(expenseTaxProfileId)}</dd>
              </div>{/if}
            <div>
              <dt>{t('Labor billing cadence')}</dt>
              <dd>
                {intervalLabel(
                  locale,
                  cadenceType,
                  cadenceType === 'monthly' ? monthlyCutoffDay : null,
                )}
              </dd>
            </div>
            {#if mode === 'separate'}<div>
                <dt>{t('Expense billing cadence')}</dt>
                <dd>
                  {intervalLabel(
                    locale,
                    expenseCadenceType,
                    expenseCadenceType === 'monthly' ? expenseMonthlyCutoffDay : null,
                  )}
                </dd>
              </div>{/if}
            <div>
              <dt>{t('Invoice layout')}</dt>
              <dd>{layoutLabel(invoiceLayout)}</dd>
            </div>
            <div>
              <dt>{t('People needing terms')}</dt>
              <dd>{missingPeople.length}</dd>
            </div>
          </dl>
          {#if selectedTemplate}
            <p class="hint">
              {t('Selected template')}:
              <strong>{selectedTemplate.name} · v{selectedTemplate.version}</strong>. {templateModified
                ? t('Defaults were adjusted for this project; review the choices above.')
                : t('Template defaults are unchanged; per-person agreements remain independent.')}
            </p>
          {/if}
          <label class="check"
            ><input
              type="checkbox"
              data-recovery-field="saveAsTemplate"
              bind:checked={saveAsTemplate}
            />{t('Save these defaults as a reusable template')}</label
          >
          {#if saveAsTemplate}<label
              >{t('Template name')}<input
                data-recovery-field="templateName"
                bind:value={templateName}
                maxlength="100"
                required
                aria-invalid={Boolean(fieldError('templateName'))}
                aria-describedby={fieldError('templateName') ? errorId('templateName') : undefined}
              /></label
            >{/if}
          {#if fieldError('templateName')}<small id={errorId('templateName')} class="warning"
              >{fieldError('templateName')}</small
            >{/if}
          <p class="hint">
            {t(
              'Saving changes future invoice preparation. Issued invoices keep their original totals and rules.',
            )}
          </p>
        </fieldset>
      {/if}
      {#if step === 4 && entityChoices.length === 0}
        <p class="warning" role="alert" data-issuer-required-to-save>
          {billingFixText(locale, 'issuerMissingForCurrency', { currency })}
          <a
            href={`${base}/app/finance?view=commercial&project=${encodeURIComponent(projectId)}`}
            >{t('Configure invoice issuers')}</a
          >
        </p>
      {/if}
      <div class="actions">
        {#if step > 1}<button type="button" class="secondary-button" onclick={previous}
            >{t('Back')}</button
          >{/if}
        {#if step < 4}<button
            type="button"
            class="primary-button"
            onclick={next}>{t('Continue')}</button
          >
        {:else}<button
            type="submit"
            class="primary-button"
            disabled={submitted}
            >{submitted ? t('Saving…') : t('Save billing setup')}</button
          >{/if}
      </div>
    </form>
    {#each payHidden ? [] : people as person}
      {@const draft = personDrafts[person.id]}
      {@const baseline = personBaselines[person.id]}
      {#if draft && baseline}
        <form
          id={`person-terms-${person.id}`}
          method="POST"
          action="?/savePersonTerms&tab=billing"
          class="hidden-person-form"
          use:enhance={submitPersonTerms}
        >
          <input type="hidden" name="projectId" value={projectId} />
          <input
            type="hidden"
            name="projectMemberId"
            value={baseline.assignmentId}
          />
          <input type="hidden" name="workerId" value={person.id} />
          <input
            type="hidden"
            name="expectedFingerprint"
            value={baseline.fingerprint}
          />
          <input type="hidden" name="effectiveFrom" value={draft.effectiveFrom} />
          <input type="hidden" name="customerHourlyRate" value={draft.customerHourlyRate} />
          <input type="hidden" name="customerRateBasis" value={draft.customerRateBasis} />
          <input
            type="hidden"
            name="pinRates"
            value={pinRatePersonIds.includes(person.id) ? 'on' : ''}
          />
          <input type="hidden" name="internalCostHourlyRate" value={draft.internalCostHourlyRate} />
          <input type="hidden" name="workerPayType" value={draft.workerPayType} />
          <input type="hidden" name="workerPayAmount" value={draft.workerPayAmount} />
          <input type="hidden" name="percentageBasis" value={draft.percentageBasis} />
          <input type="hidden" name="expensePayer" value={draft.expensePayer} />
          <input type="hidden" name="workerReimbursement" value={draft.workerReimbursement} />
          <input type="hidden" name="reimbursementSource" value={draft.reimbursementSource} />
          <input type="hidden" name="clientRecovery" value={draft.clientRecovery} />
          <input
            type="hidden"
            name="markupPercent"
            value={draft.clientRecovery === 'markup' ? draft.markupPercent : ''}
          />
        </form>
      {/if}
    {/each}
    <form
      id="selected-person-terms"
      method="POST"
      action="?/savePeopleTerms&tab=billing"
      class="hidden-person-form"
      use:enhance={submitPersonTerms}
    >
      <input
        type="hidden"
        name="rows"
        value={JSON.stringify(
          people.filter((person) => selectedPersonIds.includes(person.id)).map(personPayload),
        )}
      />
    </form>
  {/if}
</section>

<style>
  .client-pays-table {
    width: 100%;
    border-collapse: collapse;
  }
  .client-pays-table th,
  .client-pays-table td {
    padding: 0.5rem 0.25rem;
    text-align: left;
    border-bottom: 1px solid var(--line, #d0d5dd);
    overflow-wrap: anywhere;
  }
  /* The rate column holds amounts: never split them (names still wrap). */
  .client-pays-table td {
    overflow-wrap: break-word;
  }
  .billing-setup__expenses {
    margin: 0 0 0.75rem;
  }
  .billing-setup__expenses .billing-setup__interval {
    align-items: center;
    margin-bottom: 0.25rem;
  }
  .billing-setup__muted {
    margin: 0.25rem 0;
    color: var(--ja-text-secondary, #57574f);
    font-size: 0.9rem;
  }
  .billing-setup__sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .billing-setup__linkbtn {
    min-height: 2.75rem;
    padding: 0 0.5rem;
    border: 0;
    background: none;
    color: var(--ja-accent, #1d4ed8);
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    cursor: pointer;
  }
  .billing-setup__expense-form {
    display: grid;
    gap: 0.6rem;
    max-width: 40rem;
  }
  .billing-setup__expense-form fieldset {
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .billing-setup__expense-option {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    min-height: 2.75rem;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--ja-line, #e4e4e2);
    border-radius: 0.6rem;
    cursor: pointer;
  }
  .billing-setup__expense-option input {
    flex: none;
    width: 1.15rem;
    height: 1.15rem;
    margin-top: 0.15rem;
  }
  .billing-setup__expense-option span {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }
  .billing-setup__expense-option small {
    color: var(--ja-text-secondary, #57574f);
  }
  .billing-setup__expense-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .billing-setup__interval {
    margin: 0.25rem 0 0.75rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .billing-setup {
    border: 1px solid var(--ja-line, #e4e4e2);
    padding: clamp(1rem, 2vw, 1.5rem);
    background: white;
  }
  .readiness-note li {
    margin-block: 0.5rem;
  }
  .readiness-note li a {
    display: flex;
    align-items: center;
    min-height: 2.75rem;
  }
  .billing-setup__intro {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    align-items: flex-start;
  }
  .billing-setup__intro h3 {
    margin: 0 0 0.35rem;
  }
  .billing-setup__intro p,
  .hint {
    color: var(--ja-steel, #686760);
    line-height: 1.45;
  }
  .billing-setup__intro > span {
    white-space: nowrap;
    font-weight: 750;
  }
  fieldset {
    scroll-margin-top: 6rem;
    display: grid;
    gap: 1rem;
    min-width: 0;
    margin: 1rem 0 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    font-size: 1.08rem;
    font-weight: 800;
  }
  label {
    display: grid;
    gap: 0.35rem;
    font-weight: 700;
  }
  input,
  select {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.75rem;
    border: 1px solid var(--ja-line, #bbb);
    border-radius: 0.4rem;
    padding: 0.6rem;
    background: white;
    color: inherit;
    font: inherit;
  }
  input:focus-visible,
  select:focus-visible,
  button:focus-visible,
  a:focus-visible {
    outline: 3px solid var(--ja-teal, #706e66);
    outline-offset: 2px;
  }
  .choice-grid,
  .field-grid,
  .person-fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.8rem;
  }
  .person-terms {
    border: 1px solid var(--ja-line, #ddd);
    border-radius: 0.5rem;
    padding: 1rem;
    min-width: 0;
  }
  .person-terms h4 {
    margin: 0;
    scroll-margin-top: 6rem;
  }
  .person-terms h4:focus {
    outline: 3px solid var(--ja-teal, #706e66);
    outline-offset: 2px;
  }
  .person-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .person-navigation {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: end;
    gap: 0.6rem;
  }
  .bulk-select {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 2.75rem;
    cursor: pointer;
  }
  .bulk-select input[type='checkbox'] {
    box-sizing: border-box;
    flex: 0 0 1.2rem;
    width: 1.2rem;
    height: 1.2rem;
    min-width: 1.2rem;
    min-height: 1.2rem;
    max-width: 1.2rem;
    margin: 0;
    padding: 0;
  }
  .person-fields {
    margin: 0.8rem 0;
  }
  .hidden-person-form {
    display: none;
  }
  .choice-grid label {
    grid-template-columns: auto 1fr;
    align-content: start;
    border: 2px solid var(--ja-line, #ddd);
    border-radius: 0.5rem;
    padding: 1rem;
    cursor: pointer;
  }
  .choice-grid label.selected {
    border-color: var(--ja-teal, #706e66);
    background: #f6f7f5;
  }
  .choice-grid input {
    width: auto;
    min-height: auto;
    grid-row: 1 / span 2;
  }
  .choice-grid small {
    grid-column: 2;
    font-weight: 400;
    line-height: 1.45;
  }
  .hours-tax {
    display: grid;
    gap: 0.45rem;
    grid-column: 1 / -1;
  }
  .hours-tax .hint {
    margin: 0;
  }
  .hours-tax__fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: 0.75rem;
  }
  .hours-tax__advanced summary {
    cursor: pointer;
    min-height: 2.75rem;
    display: flex;
    align-items: center;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  .check input {
    width: 1.2rem;
    min-height: 1.2rem;
  }
  .people-list {
    display: grid;
    gap: 0.45rem;
  }
  .people-list > div {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    padding: 0.75rem;
    border: 1px solid var(--ja-line, #ddd);
  }
  .people-list > .person-terms {
    display: block;
  }
  .warning {
    padding: 0.7rem;
    background: #fff8e7;
    border-inline-start: 3px solid #b2771a;
  }
  .review {
    display: grid;
    gap: 0.4rem;
    margin: 0;
  }
  .review div {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    border-bottom: 1px solid var(--ja-line, #ddd);
    padding: 0.5rem 0;
  }
  .review dd {
    margin: 0;
    font-weight: 750;
    text-align: right;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.6rem;
    padding-top: 1rem;
  }
  .actions button {
    min-height: 2.75rem;
    padding: 0.65rem 1rem;
    border-radius: 0.4rem;
    font: inherit;
    font-weight: 750;
    cursor: pointer;
  }
  .text-button {
    border: 0;
    background: transparent;
    color: var(--ja-teal, #706e66);
    text-decoration: underline;
    font: inherit;
    font-weight: 750;
    cursor: pointer;
  }
  .secondary-button {
    border: 1px solid var(--ja-line, #bbb);
    background: white;
  }
  .primary-button {
    border: 1px solid var(--ja-teal, #706e66);
    background: var(--ja-teal, #706e66);
    color: white;
  }
  @media (max-width: 640px) {
    .choice-grid,
    .field-grid,
    .person-fields,
    .person-navigation {
      grid-template-columns: 1fr;
    }
    .billing-setup__intro {
      flex-direction: column;
    }
    .actions button {
      flex: 1;
    }
  }
</style>
