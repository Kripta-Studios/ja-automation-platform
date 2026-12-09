<script lang="ts">
  import { CURRENCIES } from '$lib/portal/currencies';
  import { groupIssuersForList, issuerCardCurrencies, issuerOptionLabel } from '../issuer-groups';
  import { round2Text } from '../ux-round2-copy';
  import { readReadyComposerSelection, type ReadyComposerSelection } from '../ready-composer';
  import { readyDetailHref, readyDetailCopy } from '../ready-detail';
  import ProjectInvoiceComposer from './ProjectInvoiceComposer.svelte';
  import InvoiceQuickCreate, { type AdvancedScope } from './InvoiceQuickCreate.svelte';
  import IssuerOtherCurrencyBank from './IssuerOtherCurrencyBank.svelte';
  import { invoiceActionsText } from '../invoice-actions-copy';
  import { quickInvoiceText } from '../billing-quick-invoice-copy';
  import { journeyText } from '../project-invoice-journey';
  import { useAssistantSurfaceRequest } from '../assistant/surface-request.svelte';
  import { useViewPreferences } from '../ui/view-preferences.svelte';
  import DirectionIcon from '../ui/DirectionIcon.svelte';
  import { disclosure } from '../ui/disclosure.js';
  import { type BillingCadence } from '@ja/billing-engine';
  import {
    compatibleBillingPeriod,
    suggestedBillingPeriod,
    type BillingPeriodStream,
  } from '../billing-period-recovery';
  import RecordBrowser from '../ui/RecordBrowser.svelte';
  import { base } from '$app/paths';
  import { enhance } from '$app/forms';
  import { page } from '$app/stores';
  import { beforeNavigate, invalidateAll, replaceState } from '$app/navigation';
  import { onMount, tick } from 'svelte';
  import { portalText, type PortalLocale } from '../../portal-i18n';
  import type { ControlledValueDomain } from '../../i18n/controlled-values';
  import type { PortalData, PortalRow as Row } from '../portal-data';
  import { ResponsiveSheet, SectionCard, StatusBadge, TableRegion } from '../ui';
  import ProblemNotice from '../ui/ProblemNotice.svelte';
  import {
    privateDownloadFilename,
    typedPrivateDownloadProblem,
  } from '../ui/private-document-download';
  import type { ProblemData } from '../../problem/contract';
  import type { TableCardAction, TableCardRow } from '../ui';
  import {
    billingReadinessMessageKey,
    billingReadinessReviewPath,
    billingReadinessRecoveryRequest,
  } from '../billing-readiness';
  import { clockHoursFromMinutes } from '../minute-hours';
  import { requestGuidedRecovery } from '../guided-recovery/events';
  import { localizedServerFieldMessage } from '../ui/form-validation';
  import { reversalRecoveryState } from '../billing-reversal-recovery';
  import { formatTaxBasisPoints, taxProfileComponents } from '../tax-profile-presentation';
  import { dirtyFormGuard, hasUnsavedFormChanges } from '../dirty-form-guard';
  import { billingStreamDefaults } from '../billing-stream-defaults';
  import { billingFixText } from '../billing-fix-copy';
  import { confirmBeforeSubmit } from '../ui/confirm-submit';
  import { intervalLabel } from '../interval-copy';
  import ShowCancelledChip from '../invoice-actions/ShowCancelledChip.svelte';
  import InvoiceSendPanel from '../invoice-actions/InvoiceSendPanel.svelte';
  import {
    cancelledCount,
    withoutCancelled,
  } from '../invoice-actions/invoice-actions-logic';
  import { moneyText } from '../money-copy';
  import { financePercent } from '../finance-line-text';
  import { draftFinanceCell, invoiceCalculationQuery, invoiceFinanceCell } from '../invoice-finance';
  import FinanceCalculation from './FinanceCalculation.svelte';
  import CostRecalcAction from '../invoice-actions/CostRecalcAction.svelte';
  import CostRecalcBulk from '../invoice-actions/CostRecalcBulk.svelte';

  const draftPeriodWarning: ProblemData = {
    code: 'WARNING_BILLING_DRAFT_PERIOD_SCOPE',
    messageKey: 'problem.billing.warningDraftPeriodScope',
    params: {},
    fieldErrors: {},
    remedies: [{ id: 'review_selected_period' }],
    correlationId: '',
  };
  const issueInvoiceWarning: ProblemData = {
    code: 'WARNING_BILLING_ISSUE_LOCKS_DRAFT',
    messageKey: 'problem.billing.warningIssueLocksDraft',
    params: {},
    fieldErrors: {},
    remedies: [{ id: 'review_invoice' }],
    correlationId: '',
  };
  const uncertainDeliveryWarning: ProblemData = {
    code: 'WARNING_BILLING_DELIVERY_UNCERTAIN',
    messageKey: 'problem.billing.warningDeliveryUncertain',
    params: {},
    fieldErrors: {},
    remedies: [{ id: 'review_delivery_status' }],
    correlationId: '',
  };
  const adjustmentWarning: ProblemData = {
    code: 'WARNING_BILLING_ADJUSTMENT_AUDIT',
    messageKey: 'problem.billing.warningAdjustmentAudit',
    params: {},
    fieldErrors: {},
    remedies: [{ id: 'review_invoice' }],
    correlationId: '',
  };
  const discardDraftWarning: ProblemData = {
    code: 'WARNING_BILLING_DISCARD_DRAFT',
    messageKey: 'problem.warning.billingDiscardDraft',
    params: {},
    fieldErrors: {},
    remedies: [{ id: 'review_invoice' }],
    correlationId: '',
  };
  const discardApprovedWarning: ProblemData = {
    code: 'WARNING_BILLING_DISCARD_APPROVED',
    messageKey: 'problem.warning.billingDiscardApproved',
    params: {},
    fieldErrors: {},
    remedies: [{ id: 'review_invoice' }],
    correlationId: '',
  };
  const archiveStreamWarning: ProblemData = {
    code: 'WARNING_BILLING_ARCHIVE_STREAM',
    messageKey: 'problem.warning.billingArchiveStream',
    params: {},
    fieldErrors: {},
    remedies: [{ id: 'review_invoice' }],
    correlationId: '',
  };
  const streamNoTaxProfileWarning: ProblemData = {
    code: 'WARNING_BILLING_STREAM_NO_TAX_PROFILE',
    messageKey: 'problem.warning.billingStreamNoTaxProfile',
    params: {},
    fieldErrors: {},
    remedies: [{ id: 'create_tax_profile' }],
    correlationId: '',
  };
  const historicalIssueMarkersProblem: ProblemData = {
    code: 'BILLING_INVOICE_HISTORICAL_ISSUE_MARKERS',
    messageKey: 'problem.billing.historicalIssueMarkers',
    params: {},
    fieldErrors: {},
    remedies: [{ id: 'review_invoice' }],
    correlationId: '',
  };
  const invoiceStreamRequiredProblem = (selectedProject: boolean): ProblemData => ({
    code: 'WARNING_BILLING_INVOICE_NEEDS_ACTIVE_STREAM',
    messageKey: selectedProject
      ? 'problem.warning.billingInvoiceNeedsSelectedStream'
      : 'problem.warning.billingInvoiceNeedsStream',
    params: {},
    fieldErrors: {},
    remedies: [{ id: 'new_billing_stream' }],
    correlationId: '',
  });

  type BillingStage = 'all' | 'wip' | 'drafts' | 'outstanding' | 'overdue' | 'credits' | 'paid';
  type BillingWorkspace = 'invoices' | 'streams' | 'setup';
  type BillingSetupAction = 'stream' | 'entity' | 'tax' | 'numbering';
  type InvoiceCreationMode = 'records' | 'whole_period';
  type InvoiceComposerScope = {
    billingRuleId: string;
    periodStart: string;
    periodEnd: string;
  };
  type InvoiceComposerHandle = {
    getScope: () => InvoiceComposerScope;
    canSwitchMode: () => boolean;
    setScope: (scope: InvoiceComposerScope) => Promise<boolean>;
    revalidateKeepingSelection: () => Promise<{
      preservedCount: number;
      invalidatedCount: number;
      invalidatedRefs: Array<{ type: ReadyComposerSelection['sources'][number]['type']; id: string }>;
      previewRefreshed: boolean;
    }>;
  };
  let invoiceScopeProjectId = $state('');
  type InvoicePdfStatus = 'queued' | 'running' | 'ready' | 'failed' | 'unavailable';

  const setupActions: ReadonlyArray<{ id: BillingSetupAction; label: string }> = [
    { id: 'stream', label: 'New billing stream' },
    { id: 'entity', label: 'New invoice issuer' },
    { id: 'tax', label: 'New tax profile' },
    { id: 'numbering', label: 'Invoice numbering policy' },
  ];

  type LedgerPayment = {
    id?: unknown;
    grossAmountMinor?: unknown;
    reversedMinor?: unknown;
    netAmountMinor?: unknown;
    currency?: unknown;
    received_at?: unknown;
    reference?: unknown;
  };

  type LedgerReversal = {
    id?: unknown;
    originalPaymentId?: unknown;
    amountMinor?: unknown;
    currency?: unknown;
    effectiveAt?: unknown;
    reasonCode?: unknown;
    reason?: unknown;
  };

  type BillingLedgerRow = {
    invoiceId?: unknown;
    invoiceNumber?: unknown;
    grossPaymentsMinor?: unknown;
    paymentReversalsMinor?: unknown;
    netCollectedMinor?: unknown;
    outstandingMinor?: unknown;
    paymentStatus?: unknown;
    firstPaymentDate?: unknown;
    lastPaymentDate?: unknown;
    paidAt?: unknown;
    payments?: LedgerPayment[];
    paymentReversals?: LedgerReversal[];
  };

  type IssueBlocker = {
    code: string;
    sourceId?: string;
    deepLink?: string;
  };

  type BillingReadinessPreview = {
    state: 'ready' | 'incomplete' | 'already_closed';
    streamType: string;
    includedSourceCount: number;
    excludedSourceCount: number;
    hasPositiveFixedFee: boolean;
    hasPositiveDraftAmount: boolean;
    includedExpenseRows: Array<{
      id: string;
      spentOn: string;
      category: string;
      description: string;
      amountMinor: string;
    }>;
    includedExpenseSubtotalMinor: string;
    reasons: Array<{ code?: string; sourceId?: string }>;
    timeReadiness?: {
      recordCount: number;
      minutes: number;
      groups: Array<{ status: string; recordCount: number; minutes: number }>;
      records: Array<{ sourceId: string; workDate: string; minutes: number; status: string }>;
    } | null;
    nearbyApprovedTimeDates?: Array<{ workDate: string; minutes: number }>;
    existingInvoiceId?: string | null;
    existingInvoiceState?: string | null;
  };

  type BillingActionResult = {
    invoiceEmailRecipient?: string;
    invoiceEmailId?: string;
    success?: boolean;
    message?: string;
    messageKey?: unknown;
    messageParams?: Record<string, unknown>;
    reasons?: unknown;
    issueBlocker?: unknown;
    code?: unknown;
    deepLink?: unknown;
    billingRuleId?: unknown;
    periodStart?: unknown;
    periodEnd?: unknown;
    params?: unknown;
    fieldErrors?: unknown;
    remedies?: unknown;
    correlationId?: unknown;
    billingOperation?: unknown;
    values?: unknown;
  } | null;

  let {
    data,
    form,
    isAuditor,
    availableProjects,
    locale = 'en',
    translate,
    controlledValue,
    formatMoney,
  }: {
    data: PortalData;
    form?: BillingActionResult;
    isAuditor: boolean;
    availableProjects: Row[];
    locale?: PortalLocale;
    translate: (value: string) => string;
    controlledValue: (domain: ControlledValueDomain, value: unknown) => string;
    /** The canonical exact-money formatter. This component never calculates money. */
    formatMoney: (minor: unknown, currency: string) => string;
  } = $props();

  const canManageBilling = $derived(
    !isAuditor && ['owner_admin', 'finance_admin'].includes(String(data.user.role ?? '')),
  );
  let search = $state('');
  const billingStageFromQuery = (value: string | null): BillingStage =>
    value && ['all', 'wip', 'drafts', 'outstanding', 'overdue', 'credits', 'paid'].includes(value)
      ? (value as BillingStage)
      : 'all';
  let projectFilter = $state($page.url.searchParams.get('project')?.trim() ?? '');
  let stageFilter = $state<BillingStage>(
    billingStageFromQuery($page.url.searchParams.get('stage')?.trim() ?? null),
  );
  const legacyBillingTabs = ['settings', 'streams'];
  function requestedBillingWorkspace(params: URLSearchParams): string | null {
    const view = params.get('view')?.trim();
    if (view) return view;
    // Existing links use the settings tab name instead of the workspace view.
    return legacyBillingTabs.includes(params.get('tab') ?? '') ? 'streams' : null;
  }
  const billingWorkspaceFromValue = (value: string | null): BillingWorkspace =>
    value === 'streams' || (value === 'setup' && canManageBilling) ? value : 'invoices';
  let workspace = $state(
    billingWorkspaceFromValue(requestedBillingWorkspace($page.url.searchParams)),
  );
  let setupAction = $state<BillingSetupAction>('stream');
  let issuerSettingsSavingId = $state('');
  // "Issuer payment and contact settings" opened by the person: kept open across a save. The
  // `open={...}` expression re-runs whenever `data` changes (same render effect as its count),
  // which folded the section shut after "Save AED bank details" (browser check 2026-12-09).
  let issuerDocumentSettingsOpen = $state(false);
  let selectedIssuerSettings = $state<{ id: string; mode: 'edit' | 'remove' } | null>(null);
  let addingIssuerSettings = $state(false);
  let selectedTaxProfileId = $state('');
  const setupCopy = $derived(
    {
      en: {
        addSettings: 'Add payment and contact settings',
        removeSettings: 'Clear payment and contact settings',
        confirmRemove: 'I confirm clearing these settings for future drafts.',
        removeHelp:
          'This clears the payment and contact fields for this issuer and currency. Issued invoices retain their saved details.',
        noSettings: 'No payment or contact settings configured.',
        configured: 'Configured',
        allConfigured:
          'All listed issuers already have settings. Choose Edit or create a new invoice issuer.',
        projectDefaults:
          'PO reference and currency come from the project. Payment terms and billing email use the client defaults; a unique primary billing contact is selected when available. You can edit these defaults.',
        fallbackTerms:
          'No client payment terms are configured. Review the 30-day default before saving.',
        chooseSettingsIssuer: 'Choose the invoice issuer for the new settings.',
        archiveIssuer: 'Archive invoice issuer',
        archiveIssuerHelp:
          'Archiving removes the issuer from active billing setup. Review linked billing streams before confirming. Issued invoice history is retained.',
        confirmArchiveIssuer: 'I have reviewed linked streams and confirm archiving this issuer.',
        addCurrency: 'Add a currency',
        addCurrencyHelp:
          'Creates the same issuer in another currency: same legal name, address, tax ID, bank and contact details, with its own invoice numbering. You can still change the bank details for this currency under Payment and contact settings.',
        addCurrencyCode: 'Code of the new issuer (optional)',
        addCurrencySubmit: 'Add currency',
        finishSetup: 'Finish setup',
        finishSetupHelp:
          'This issuer cannot invoice yet: it has no company record for its currency. Finish setup copies the company details from the issuer it was copied from.',
        finishSetupSource: 'Copy the company details from',
        finishSetupSourceAuto: 'The issuer it was copied from',
        groupCurrencies: 'Invoices in {list}',
        currencyChips: 'Currencies of this company',
        bankAndContact: 'Bank and contact details ({currency})',
        numbering: 'Invoice numbering ({currency})',
        groupTitle: 'Same company',
        groupHelp:
          'Shows the currencies of one company on one card. Each currency keeps its own bank, contact details and numbering.',
        groupChoose: 'Same company as',
        groupNone: 'Its own company',
        groupSave: 'Save',
      },
      es: {
        addSettings: 'Añadir configuración de pago y contacto',
        removeSettings: 'Vaciar configuración de pago y contacto',
        confirmRemove: 'Confirmo vaciar esta configuración para futuros borradores.',
        removeHelp:
          'Se vacían los campos de pago y contacto de este emisor y moneda. Las facturas emitidas conservan sus datos guardados.',
        noSettings: 'Sin configuración de pago ni contacto.',
        configured: 'Configurado',
        allConfigured:
          'Todos los emisores de la lista ya tienen configuración. Elige Editar o crea un nuevo emisor de facturas.',
        projectDefaults:
          'La referencia PO y la moneda vienen del proyecto. Los términos de pago y el email usan los valores del cliente; se selecciona su contacto principal de facturación cuando es único. Puedes editar estos valores.',
        fallbackTerms:
          'El cliente no tiene términos de pago configurados. Revisa el valor inicial de 30 días antes de guardar.',
        chooseSettingsIssuer: 'Elige el emisor de facturas para la nueva configuración.',
        archiveIssuer: 'Archivar emisor de facturas',
        archiveIssuerHelp:
          'El archivo retira el emisor de la configuración activa de facturación. Revisa los flujos vinculados antes de confirmar. Se conserva el historial de facturas emitidas.',
        confirmArchiveIssuer: 'He revisado los flujos vinculados y confirmo archivar este emisor.',
        addCurrency: 'Añadir una moneda',
        addCurrencyHelp:
          'Crea el mismo emisor en otra moneda: mismo nombre legal, dirección, identificación fiscal, datos bancarios y de contacto, con su propia numeración de facturas. Puedes cambiar los datos bancarios de esta moneda en Configuración de pago y contacto.',
        addCurrencyCode: 'Código del nuevo emisor (opcional)',
        addCurrencySubmit: 'Añadir moneda',
        finishSetup: 'Terminar configuración',
        finishSetupHelp:
          'Este emisor aún no puede facturar: le falta el registro de empresa para su moneda. Terminar configuración copia los datos de la empresa del emisor del que se copió.',
        finishSetupSource: 'Copiar los datos de la empresa de',
        finishSetupSourceAuto: 'El emisor del que se copió',
        groupCurrencies: 'Factura en {list}',
        currencyChips: 'Monedas de esta empresa',
        bankAndContact: 'Datos bancarios y de contacto ({currency})',
        numbering: 'Numeración de facturas ({currency})',
        groupTitle: 'Misma empresa',
        groupHelp:
          'Muestra las monedas de una empresa en una sola tarjeta. Cada moneda conserva su banco, sus datos de contacto y su numeración.',
        groupChoose: 'Misma empresa que',
        groupNone: 'Empresa propia',
        groupSave: 'Guardar',
      },
      pt: {
        addSettings: 'Adicionar configurações de pagamento e contato',
        removeSettings: 'Limpar configurações de pagamento e contato',
        confirmRemove: 'Confirmo limpar estas configurações para futuros rascunhos.',
        removeHelp:
          'Os campos de pagamento e contato deste emissor e moeda serão limpos. As faturas emitidas mantêm os dados salvos.',
        noSettings: 'Sem configurações de pagamento ou contato.',
        configured: 'Configurado',
        allConfigured:
          'Todos os emissores da lista já têm configurações. Escolha Editar ou crie um novo emissor de faturas.',
        projectDefaults:
          'A referência PO e a moeda vêm do projeto. Os termos de pagamento e o email usam os padrões do cliente; seu contato principal de faturamento é selecionado quando é único. Você pode editar estes valores.',
        fallbackTerms:
          'O cliente não tem termos de pagamento configurados. Revise o padrão de 30 dias antes de salvar.',
        chooseSettingsIssuer: 'Escolha o emissor de faturas para as novas configurações.',
        archiveIssuer: 'Arquivar emissor de faturas',
        archiveIssuerHelp:
          'O arquivamento remove o emissor das configurações ativas de faturamento. Revise os fluxos vinculados antes de confirmar. O histórico de faturas emitidas é preservado.',
        confirmArchiveIssuer: 'Revisei os fluxos vinculados e confirmo arquivar este emissor.',
        addCurrency: 'Adicionar uma moeda',
        addCurrencyHelp:
          'Cria o mesmo emissor em outra moeda: mesmo nome legal, endereço, identificação fiscal, dados bancários e de contato, com numeração de faturas própria. Você ainda pode alterar os dados bancários desta moeda em Configurações de pagamento e contato.',
        addCurrencyCode: 'Código do novo emissor (opcional)',
        addCurrencySubmit: 'Adicionar moeda',
        finishSetup: 'Concluir configuração',
        finishSetupHelp:
          'Este emissor ainda não pode faturar: falta o registro da empresa para a sua moeda. Concluir configuração copia os dados da empresa do emissor de onde foi copiado.',
        finishSetupSource: 'Copiar os dados da empresa de',
        finishSetupSourceAuto: 'O emissor de onde foi copiado',
        groupCurrencies: 'Fatura em {list}',
        currencyChips: 'Moedas desta empresa',
        bankAndContact: 'Dados bancários e de contato ({currency})',
        numbering: 'Numeração de faturas ({currency})',
        groupTitle: 'Mesma empresa',
        groupHelp:
          'Mostra as moedas de uma empresa em um único cartão. Cada moeda mantém seu banco, seus dados de contato e sua numeração.',
        groupChoose: 'Mesma empresa que',
        groupNone: 'Empresa própria',
        groupSave: 'Salvar',
      },
    }[locale],
  );
  const issuerDocumentFields = [
    ['bankSwiftNumber', 'Bank Swift Number'],
    ['bankAccountNumber', 'Bank Account Number'],
    ['bankName', 'Bank Name'],
    ['beneficiary', 'Beneficiary'],
    ['bankAchRouting', 'ACH routing number'],
    ['bankWireRouting', 'Wire routing number (domestic)'],
    ['bankSwiftEur', 'SWIFT code for EUR payments'],
    ['companyDivision', 'Division'],
    ['companyPhone', 'Phone'],
    ['companyEmail', 'Email'],
    ['companyWebsite', 'Website'],
  ] as const;
  /** "Add EUR to your company" (New invoice): open this company's "Add a currency" form, preselected. */
  const addCurrencyIntent = $derived({
    currency: $page.url.searchParams.get('addCurrency') ?? '',
    entity: $page.url.searchParams.get('addCurrencyEntity') ?? '',
  });
  /** "Add bank details" (invoice page / New invoice): the other-currency bank editor, preselected. */
  const addBankCurrency = $derived($page.url.searchParams.get('addBankCurrency') ?? '');
  const addCurrencyCard = (card: { members: readonly Row[] }) =>
    Boolean(addCurrencyIntent.entity) &&
    card.members.some((member) => rowValue(member, 'id') === addCurrencyIntent.entity);
  const issuerSettingsIntent = $derived.by(() => {
    if (selectedIssuerSettings) return selectedIssuerSettings;
    if (billingFailureOperation === 'updateIssuerDocumentSettings') {
      return {
        id: billingFailureValues.legalEntityId ?? '',
        mode: issuerDocumentFields.every(([name]) => billingFailureValues[name] === '')
          ? ('remove' as const)
          : ('edit' as const),
      };
    }
    const id = $page.url.searchParams.get('issuerSettings');
    return id ? { id, mode: 'edit' as const } : null;
  });
  const taxProfileEditId = $derived.by(() =>
    selectedTaxProfileId ||
      (['updateTaxProfile', 'archiveTaxProfile'].includes(billingFailureOperation)
        ? billingFailureValues.taxProfileId
        : $page.url.searchParams.get('taxProfile')) ||
      '',
  );
  function hasIssuerSettings(entity: Row): boolean {
    return issuerDocumentFields.some(([name]) => Boolean(issuerSetting(entity, name)));
  }
  const issuerSettingsCardRows = $derived(
    (data.legalEntities ?? []).map(
      (entity): TableCardRow => ({
        id: rowValue(entity, 'id'),
        cells: [
          {
            label: translate('Invoice issuer (J&A Automation)'),
            value: rowValue(entity, 'legal_name', 'legalName'),
          },
          { label: translate('Currency'), value: rowValue(entity, 'currency') },
          { label: translate('Bank Name'), value: issuerSetting(entity, 'bankName') || '—' },
          { label: translate('Email'), value: issuerSetting(entity, 'companyEmail') || '—' },
          {
            label: translate('Status'),
            value: hasIssuerSettings(entity) ? setupCopy.configured : setupCopy.noSettings,
          },
        ],
        href: `${base}/app/billing?view=setup&setup=entity&issuerSettings=${encodeURIComponent(rowValue(entity, 'id'))}#issuer-settings-${encodeURIComponent(rowValue(entity, 'id'))}`,
        linkLabel: translate('Edit'),
      }),
    ),
  );
  function taxComponentsText(profile: Row): string {
    const components = taxProfileComponents(profile.components_json);
    if (components === null)
      return translate(
        'Tax component details are unavailable. Reload this page to review the current profile.',
      );
    return (
      components
        .map(
          (component) =>
            `${component.name} · ${formatTaxBasisPoints(component.basisPoints)} · ${translate(component.compound ? 'Compound tax' : 'Non-compound tax')}`,
        )
        .join('; ') || translate('No tax components recorded.')
    );
  }
  const taxProfileCardRows = $derived(
    (data.taxProfiles ?? []).map(
      (profile): TableCardRow => ({
        id: rowValue(profile, 'id'),
        cells: [
          { label: translate('Name'), value: rowValue(profile, 'name') },
          {
            label: translate('Invoice issuer (J&A Automation)'),
            value:
              rowValue(profile, 'legal_entity_code', 'legalEntityCode') ||
              translate('Global profile'),
          },
          { label: translate('Currency'), value: rowValue(profile, 'currency') },
          {
            label: translate('Effective from'),
            value: rowValue(profile, 'effective_from', 'effectiveFrom'),
          },
          { label: translate('Tax components'), value: taxComponentsText(profile) },
          {
            label: translate('Status'),
            value: controlledValue('status', rowValue(profile, 'status')),
          },
        ],
        href: `${base}/app/billing?view=setup&setup=tax&taxProfile=${encodeURIComponent(rowValue(profile, 'id'))}#tax-profile-${encodeURIComponent(rowValue(profile, 'id'))}-editor`,
        linkLabel: translate('Manage tax profile'),
      }),
    ),
  );
  async function openIssuerSettings(id: string, mode: 'edit' | 'remove' = 'edit') {
    if (
      Array.from(document.querySelectorAll<HTMLFormElement>('[data-issuer-settings-form]')).some(
        hasUnsavedFormChanges,
      ) &&
      !window.confirm(translate('Discard unsaved changes?'))
    )
      return;
    addingIssuerSettings = false;
    selectedIssuerSettings = { id, mode };
    await tick();
    const editor = document.getElementById(`issuer-settings-${id}`);
    editor?.scrollIntoView({ block: 'nearest' });
    editor
      ?.querySelector<HTMLElement>('input:not([type="hidden"]), button')
      ?.focus({ preventScroll: true });
  }
  async function openTaxProfile(id: string, archive = false) {
    if (
      id !== taxProfileEditId &&
      Array.from(document.querySelectorAll<HTMLFormElement>('[data-tax-profile-form]')).some(
        hasUnsavedFormChanges,
      ) &&
      !window.confirm(translate('Discard unsaved changes?'))
    )
      return;
    selectedTaxProfileId = id;
    await tick();
    const editor = document.getElementById(`tax-profile-${id}-${archive ? 'archive' : 'editor'}`);
    editor?.scrollIntoView({ block: 'nearest' });
    editor
      ?.querySelector<HTMLElement>('input:not([type="hidden"]), button')
      ?.focus({ preventScroll: true });
  }
  function confirmBillingDirectoryChanges(): boolean {
    const forms = document.querySelectorAll<HTMLFormElement>(
      '[data-issuer-settings-form], [data-tax-profile-form]',
    );
    return (
      !Array.from(forms).some(hasUnsavedFormChanges) ||
      window.confirm(translate('Discard unsaved changes?'))
    );
  }
  beforeNavigate((navigation) => {
    if (!confirmBillingDirectoryChanges()) navigation.cancel();
  });
  function issuerSetting(entity: Row, name: string): string {
    const settings: unknown = entity.document_settings;
    return settings && typeof settings === 'object' && !Array.isArray(settings)
      ? String((settings as Record<string, unknown>)[name] ?? '')
      : '';
  }
  function issuerSettingsGuard(formElement: HTMLFormElement, options: { initialDirty?: boolean }) {
    let guard = dirtyFormGuard(formElement, options);
    let disposed = false;
    const reset = () =>
      queueMicrotask(() => {
        if (disposed) return;
        guard.destroy();
        guard = dirtyFormGuard(formElement);
      });
    formElement.addEventListener('reset', reset);
    return {
      update(next: { initialDirty?: boolean }) {
        guard.update(next);
      },
      destroy() {
        disposed = true;
        formElement.removeEventListener('reset', reset);
        guard.destroy();
      },
    };
  }
  function resetIssuerSettings(event: Event, entity: Row) {
    event.preventDefault();
    const formElement = event.currentTarget as HTMLFormElement;
    for (const [name] of issuerDocumentFields) {
      const control = formElement.elements.namedItem(name);
      if (control instanceof HTMLInputElement) control.value = issuerSetting(entity, name);
    }
    for (const target of formElement.querySelectorAll<HTMLInputElement>('input[name="propagateTo"]'))
      target.checked = false;
    const version = formElement.elements.namedItem('expectedVersion');
    if (version instanceof HTMLInputElement)
      version.value = issuerSetting(entity, 'version') || '0';
  }
  let invoiceSetupRequired = $state(false);
  let invoiceSetupSelectedProject = $state(false);
  let invoiceSetupTargetProjectId = $state<string | null>(null);
  // A native failure can render the selected invoice immediately on the server.
  // Explicit user selection or closing the drawer takes precedence afterward.
  let selectedInvoiceIntent = $state<string | null>(null);
  let selectedInvoiceIntentProblemId = $state('');
  let invoicePdfBusyId = $state('');
  let invoicePdfFailure = $state<{
    id: string;
    surface: 'table' | 'drawer';
    problem: ProblemData;
  } | null>(null);
  let invoicePdfOpenedId = $state('');
  let invoicePdfController: AbortController | null = null;
  let invoicePdfDisposed = false;
  let invoicePdfPopup: Window | null = null;
  let invoicePdfObjectUrls: Array<{ url: string; timer: number; external?: boolean }> = [];
  const invoicePdfMessageKeys: Record<string, ProblemData['messageKey']> = {
    INVOICE_PDF_SIGN_IN_REQUIRED: 'problem.invoice.pdfSignInRequired',
    INVOICE_PDF_UNAVAILABLE: 'problem.invoice.pdfUnavailable',
    INVOICE_PDF_NOT_READY: 'problem.invoice.pdfNotReady',
    INVOICE_PDF_INTEGRITY_BLOCKED: 'problem.invoice.pdfIntegrityBlocked',
    INVOICE_PDF_SERVICE_UNAVAILABLE: 'problem.invoice.pdfServiceUnavailable',
  };
  const invoicePdfRemedyIds = new Set([
    'sign_in_again',
    'review_invoice',
    'review_billing',
    'contact_finance',
    'retry_download',
  ]);
  const invoicePdfRemedyLinks = $derived({
    sign_in_again: { label: translate('Sign in again'), href: `${base}/app/login` },
    review_invoice: {
      label: translate('Review invoice'),
      href: invoicePdfFailure?.id
        ? `${base}/app/billing/invoices/${encodeURIComponent(invoicePdfFailure.id)}`
        : `${base}/app/billing?view=invoices`,
    },
    review_billing: {
      label: translate('Review billing setup'),
      href: `${base}/app/billing?view=invoices`,
    },
    contact_finance: { label: translate('Contact a finance administrator') },
    retry_download: { label: translate('Download PDF'), href: '#invoice-pdf-retry' },
  });
  function invoicePdfFallback(
    kind: 'network' | 'invalid' | 'signIn' | 'popup',
    reference = '',
  ): ProblemData {
    const definition = (
      {
        network: [
          'INVOICE_PDF_NETWORK_UNAVAILABLE',
          'problem.invoice.pdfNetworkUnavailable',
          'retry_download',
        ],
        invalid: [
          'INVOICE_PDF_INVALID_RESPONSE',
          'problem.invoice.pdfInvalidResponse',
          'review_invoice',
        ],
        signIn: [
          'INVOICE_PDF_SIGN_IN_REQUIRED',
          'problem.invoice.pdfSignInRequired',
          'sign_in_again',
        ],
        popup: ['INVOICE_PDF_POPUP_BLOCKED', 'problem.invoice.pdfPopupBlocked', 'retry_download'],
      } as const
    )[kind];
    return {
      code: definition[0],
      messageKey: definition[1],
      params: {},
      fieldErrors: {},
      remedies: [{ id: definition[2] }],
      correlationId: /^[A-Za-z0-9._:-]{8,96}$/u.test(reference) ? reference : '',
    };
  }
  function cancelInvoicePdf(): void {
    invoicePdfController?.abort();
    invoicePdfController = null;
    invoicePdfPopup?.close();
    invoicePdfPopup = null;
    invoicePdfBusyId = '';
    for (const { url, timer, external } of invoicePdfObjectUrls) {
      if (external) continue;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }
    invoicePdfObjectUrls = invoicePdfObjectUrls.filter((entry) => entry.external);
  }
  beforeNavigate(cancelInvoicePdf);
  onMount(() => () => {
    invoicePdfDisposed = true;
    cancelInvoicePdf();
  });
  async function showInvoicePdfFailure(
    id: string,
    surface: 'table' | 'drawer',
    problem: ProblemData,
    controller: AbortController,
  ): Promise<void> {
    if (invoicePdfDisposed || invoicePdfController !== controller || controller.signal.aborted)
      return;
    invoicePdfFailure = { id, surface, problem };
    await tick();
    if (invoicePdfDisposed || invoicePdfController !== controller || controller.signal.aborted)
      return;
    const notice = document.querySelector<HTMLElement>(
      `[data-invoice-pdf-problem="${surface}"] [data-ui="problem-notice"]`,
    );
    notice?.focus({ preventScroll: true });
    const bounds = notice?.getBoundingClientRect();
    if (bounds && (bounds.top < 88 || bounds.bottom > window.innerHeight - 96))
      notice?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  function prepareInvoicePdfPopup(popup: Window): boolean {
    try {
      popup.opener = null;
      popup.document.title = translate('PDF');
      popup.document.documentElement.lang = locale;
      const body = popup.document.body;
      body.replaceChildren();
      body.style.cssText = 'font: 1rem/1.5 system-ui, sans-serif; margin: 1.5rem; color: #181716';
      const status = popup.document.createElement('p');
      status.textContent = translate('Loading');
      const fallback = popup.document.createElement('p');
      fallback.textContent = translate('problem.invoice.pdfPreviewFallback');
      body.append(status, fallback);
      return true;
    } catch {
      popup.close();
      return false;
    }
  }
  function showInvoicePdfPopup(popup: Window, url: string, filename: string): boolean {
    try {
      const doc = popup.document;
      const body = doc.body;
      body.querySelector('p')?.remove();
      const link = doc.createElement('a');
      link.href = url;
      link.download = filename;
      link.textContent = translate('Download PDF');
      link.style.cssText =
        'display: inline-block; margin: .5rem 0 1rem; min-height: 2.75rem; color: #0645ad';
      const frame = doc.createElement('iframe');
      frame.title = translate('PDF');
      frame.style.cssText = 'display: block; width: 100%; height: 78vh; border: 1px solid #d6d5d2';
      body.append(link, frame);
      frame.src = url;
      return true;
    } catch {
      popup.close();
      return false;
    }
  }
  function onInvoicePdfRemedyClick(
    event: MouseEvent,
    id: string,
    surface: 'table' | 'drawer',
  ): void {
    if (!(event.target instanceof Element)) return;
    const retry = event.target.closest<HTMLAnchorElement>('a[href="#invoice-pdf-retry"]');
    if (
      !retry ||
      !event.currentTarget ||
      !(event.currentTarget instanceof Element) ||
      !event.currentTarget.contains(retry)
    )
      return;
    event.preventDefault();
    void getInvoicePdf(id, 'download', surface);
  }
  function onInvoicePdfLinkClick(
    event: MouseEvent,
    id: string,
    mode: 'open' | 'download',
    surface: 'table' | 'drawer',
  ): void {
    if (event.defaultPrevented || (event.button !== 0 && event.button !== 1)) return;
    event.preventDefault();
    void getInvoicePdf(id, mode, surface);
  }
  async function getInvoicePdf(
    id: string,
    mode: 'open' | 'download',
    surface: 'table' | 'drawer',
  ): Promise<void> {
    if (invoicePdfBusyId || invoicePdfDisposed) return;
    const controller = new AbortController();
    invoicePdfController = controller;
    invoicePdfBusyId = id;
    invoicePdfFailure = null;
    invoicePdfOpenedId = '';
    let popup: Window | null = null;
    if (mode === 'open') {
      try {
        popup = window.open('about:blank', '_blank');
        if (popup && !prepareInvoicePdfPopup(popup)) popup = null;
      } catch {
        /* Browser popup policy. */
      }
      invoicePdfPopup = popup;
      if (!popup) {
        await showInvoicePdfFailure(id, surface, invoicePdfFallback('popup'), controller);
        invoicePdfController = null;
        invoicePdfBusyId = '';
        return;
      }
    }
    const current = () =>
      !invoicePdfDisposed && invoicePdfController === controller && !controller.signal.aborted;
    try {
      const response = await fetch(`${base}/app/api/invoices/${encodeURIComponent(id)}/pdf`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
        headers: { accept: 'application/pdf, application/json' },
      });
      if (!current()) {
        popup?.close();
        return;
      }
      const reference = response.headers.get('x-correlation-id') ?? '';
      if (response.redirected) {
        const destination = new URL(response.url);
        popup?.close();
        await showInvoicePdfFailure(
          id,
          surface,
          invoicePdfFallback(
            destination.origin === location.origin && destination.pathname.endsWith('/app/login')
              ? 'signIn'
              : 'invalid',
            reference,
          ),
          controller,
        );
        return;
      }
      if (!response.ok) {
        const payload = response.headers
          .get('content-type')
          ?.toLowerCase()
          .includes('application/json')
          ? await response.json().catch(() => null)
          : null;
        if (!current()) {
          popup?.close();
          return;
        }
        popup?.close();
        await showInvoicePdfFailure(
          id,
          surface,
          typedPrivateDownloadProblem(
            payload,
            invoicePdfMessageKeys,
            invoicePdfRemedyIds,
            reference,
          ) ?? invoicePdfFallback(response.status === 401 ? 'signIn' : 'invalid', reference),
          controller,
        );
        return;
      }
      const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      const disposition = response.headers.get('content-disposition');
      if (type !== 'application/pdf' || !disposition?.toLowerCase().startsWith('attachment')) {
        popup?.close();
        await showInvoicePdfFailure(
          id,
          surface,
          invoicePdfFallback('invalid', reference),
          controller,
        );
        return;
      }
      const file = await response.blob();
      if (!current()) {
        popup?.close();
        return;
      }
      const length = response.headers.get('content-length');
      if (
        file.size < 8 ||
        (length && Number(length) !== file.size) ||
        (await file.slice(0, 5).text()) !== '%PDF-'
      ) {
        popup?.close();
        await showInvoicePdfFailure(
          id,
          surface,
          invoicePdfFallback('invalid', reference),
          controller,
        );
        return;
      }
      if (!current()) {
        popup?.close();
        return;
      }
      const url = URL.createObjectURL(file);
      const releaseUrl = () => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        invoicePdfObjectUrls = invoicePdfObjectUrls.filter((entry) => entry.url !== url);
      };
      const timer = window.setTimeout(releaseUrl, mode === 'open' ? 3_600_000 : 60_000);
      invoicePdfObjectUrls.push({ url, timer, external: mode === 'open' });
      if (mode === 'open' && popup) {
        if (
          showInvoicePdfPopup(popup, url, privateDownloadFilename(disposition, `invoice-${id}.pdf`))
        ) {
          popup.addEventListener('pagehide', releaseUrl, { once: true });
          invoicePdfPopup = null;
          invoicePdfOpenedId = id;
        } else {
          await showInvoicePdfFailure(id, surface, invoicePdfFallback('popup'), controller);
        }
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = privateDownloadFilename(disposition, `invoice-${id}.pdf`);
        link.hidden = true;
        document.body.append(link);
        link.click();
        link.remove();
      }
    } catch {
      popup?.close();
      if (current())
        await showInvoicePdfFailure(id, surface, invoicePdfFallback('network'), controller);
    } finally {
      if (invoicePdfPopup === popup) invoicePdfPopup = null;
      if (invoicePdfController === controller) {
        invoicePdfController = null;
        invoicePdfBusyId = '';
      }
    }
  }
  const paymentDraft = $derived.by((): Record<string, string> | null => {
    if (form?.success !== false || form.billingOperation !== 'recordPayment') return null;
    const values = form.values;
    if (!values || typeof values !== 'object' || Array.isArray(values)) return null;
    return Object.fromEntries(
      Object.entries(values).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  });
  const reversalDraft = $derived.by((): Record<string, string> | null => {
    if (form?.success !== false || form.billingOperation !== 'reversePayment') return null;
    const values = form.values;
    if (!values || typeof values !== 'object' || Array.isArray(values)) return null;
    return Object.fromEntries(
      Object.entries(values).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  });
  const reversalInvoiceId = $derived.by(() => {
    const paymentId = reversalDraft?.paymentId;
    if (!paymentId) return '';
    const ledger = (data.ledger ?? []).find(
      (row) =>
        Array.isArray((row as BillingLedgerRow).payments) &&
        (row as BillingLedgerRow).payments?.some(
          (payment) => String(payment.id ?? '') === paymentId,
        ),
    ) as BillingLedgerRow | undefined;
    return String(
      ledger?.invoiceId ?? (ledger as Record<string, unknown> | undefined)?.invoice_id ?? '',
    );
  });
  const billingFailureOperation = $derived(
    form?.success === false ? String(form.billingOperation ?? '') : '',
  );
  const billingFailureValues = $derived.by((): Record<string, string> => {
    const values = form?.success === false ? form.values : null;
    if (!values || typeof values !== 'object' || Array.isArray(values)) return {};
    return Object.fromEntries(
      Object.entries(values).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  });
  const invoiceFailureId = $derived(
    billingFailureValues.invoiceId ||
      billingFailureValues.originalInvoiceId ||
      String(form?.invoiceEmailId ?? ''),
  );
  const selectedInvoiceId = $derived.by(() =>
    (selectedInvoiceIntent !== null &&
    (!billingProblem?.correlationId ||
      selectedInvoiceIntentProblemId === billingProblem.correlationId)
      ? selectedInvoiceIntent
      : null) ??
      paymentDraft?.invoiceId ??
      (reversalInvoiceId || invoiceFailureId || $page.url.searchParams.get('invoice') || ''),
  );
  let invoiceWizardOpen = $state(false);
  let streamEditorRuleId = $state('');
  let streamEditorReturnsToInvoice = $state(false);
  let streamEditorFocusAction = $state<'settings' | 'archive' | 'close'>('settings');
  let streamEditorReturnFocusId = $state('');
  let streamEditorDirty = $state(false);
  let streamEditorSaving = $state(false);
  let streamEditorAnnouncement = $state('');
  let streamEditorFallbackError = $state('');
  let streamUpdateFailureNonce = $state(0);
  let invoiceCreationMode = $state<InvoiceCreationMode>('records');
  let readySelection = $state<ReadyComposerSelection | null>(null);
  let recordComposer = $state<InvoiceComposerHandle | null>(null);
  let recordComposerModeLocked = $state(false);
  let recordComposerHasUnresolvedOperation = $state(false);
  let recordComposerSafeToLeave = $state(false);
  let invoiceWizardStep = $state(1);
  let wizardRuleId = $state('');
  let wizardPeriodStart = $state('');
  let wizardPeriodEnd = $state('');
  let wizardPeriodAlignment = $state<{ start: string; end: string } | null>(null);
  let wizardReadiness = $state<BillingReadinessPreview | null>(null);
  let wizardReadinessLoading = $state(false);
  let wizardReadinessController: AbortController | null = null;
  let wizardReadinessDisposed = false;
  function cancelWizardReadiness(): void {
    wizardReadinessController?.abort();
    wizardReadinessController = null;
    wizardReadinessLoading = false;
  }
  beforeNavigate(cancelWizardReadiness);
  onMount(() => () => {
    wizardReadinessDisposed = true;
    cancelWizardReadiness();
  });
  $effect(() => {
    if (!invoiceWizardOpen && wizardReadinessController) cancelWizardReadiness();
  });
  $effect(() => {
    if (!streamEditorRuleId || !streamEditorDirty) return;
    const guardUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guardUnload);
    return () => window.removeEventListener('beforeunload', guardUnload);
  });
  beforeNavigate((navigation) => {
    if (
      !streamEditorRuleId ||
      !streamEditorDirty ||
      window.confirm(
        translate('Discard your unsaved changes? Your entered information will be lost.'),
      )
    )
      return;
    navigation.cancel();
  });
  let wizardReadinessError = $state('');
  let wizardReadinessRemedy = $state('');
  let wizardReadinessReference = $state('');
  let wizardReadinessAlert = $state<HTMLDivElement>();
  $effect(() => {
    if (!wizardReadinessError) return;
    void tick().then(() => wizardReadinessAlert?.focus());
  });
  function billingRuleServerFieldError(message: string): { field: string; message: string } | null {
    if (/^payment terms must be between 0 and 365 days$/iu.test(message))
      return {
        field: 'paymentTermsDays',
        message:
          locale === 'es'
            ? 'Introduce un número entero entre 0 y 365 días.'
            : locale === 'pt'
              ? 'Insira um número inteiro entre 0 e 365 dias.'
              : 'Enter a whole number from 0 to 365 days.',
      };
    if (/^recipient email is invalid$/iu.test(message))
      return {
        field: 'recipientEmail',
        message:
          locale === 'es'
            ? 'Introduce un correo electrónico válido o deja el campo vacío.'
            : locale === 'pt'
              ? 'Insira um e-mail válido ou deixe o campo em branco.'
              : 'Enter a valid email address or leave this optional field blank.',
      };
    if (/^past due notice is too long$/iu.test(message))
      return {
        field: 'pastDueNotice',
        message:
          locale === 'es'
            ? 'Usa un máximo de 2.000 caracteres.'
            : locale === 'pt'
              ? 'Use no máximo 2.000 caracteres.'
              : 'Use no more than 2,000 characters.',
      };
    if (/^unsupported invoice template$/iu.test(message))
      return {
        field: 'templateId',
        message:
          locale === 'es'
            ? 'Elige una de las plantillas disponibles.'
            : locale === 'pt'
              ? 'Escolha um dos modelos disponíveis.'
              : 'Choose one of the available invoice templates.',
      };
    return null;
  }
  function billingRuleSubmittedFieldError(
    values: Record<string, string>,
  ): { field: string; message: string } | null {
    const rawTerms = values.paymentTermsDays;
    if (rawTerms === undefined) return null;
    const terms = Number(rawTerms);
    if (Number.isInteger(terms) && terms >= 0 && terms <= 365) return null;
    return billingRuleServerFieldError('Payment terms must be between 0 and 365 days');
  }
  const billingProblem = $derived.by((): ProblemData | null => {
    if (!form || form.success !== false) return null;
    if (form.billingOperation === 'updateBillingRule') {
      const returnedFieldErrors =
        form.fieldErrors && typeof form.fieldErrors === 'object' && !Array.isArray(form.fieldErrors)
          ? (form.fieldErrors as Record<string, unknown>)
          : null;
      const hasReturnedFieldErrors = Boolean(
        returnedFieldErrors && Object.keys(returnedFieldErrors).length > 0,
      );
      const fieldError = hasReturnedFieldErrors
        ? null
        : ((typeof form.message === 'string' ? billingRuleServerFieldError(form.message) : null) ??
          (form.messageKey === 'action.error.invalid'
            ? billingRuleSubmittedFieldError(billingFailureValues)
            : null));
      if (fieldError)
        return {
          code: 'BILLING_STREAM_FIELDS_INVALID',
          messageKey: 'problem.billing.streamFieldsInvalid',
          message: translate('Check the billing stream fields before saving.'),
          params: {},
          fieldErrors: { [fieldError.field]: [fieldError.message] },
          remedies: [{ id: 'review_billing_setup' }],
          correlationId: String(
            form.correlationId ||
              `billing-stream-update-${streamUpdateFailureNonce}-${form.message}`,
          ),
        };
    }
    if (typeof form.code !== 'string' || typeof form.messageKey !== 'string') return null;
    return {
      code: form.code,
      messageKey: form.messageKey as ProblemData['messageKey'],
      message: typeof form.message === 'string' ? form.message : undefined,
      params:
        form.params && typeof form.params === 'object'
          ? (form.params as ProblemData['params'])
          : {},
      fieldErrors:
        form.fieldErrors && typeof form.fieldErrors === 'object'
          ? (form.fieldErrors as ProblemData['fieldErrors'])
          : {},
      remedies: Array.isArray(form.remedies) ? (form.remedies as ProblemData['remedies']) : [],
      correlationId: String(form.correlationId ?? ''),
    };
  });
  function problemFor(operation: string, field?: string, id?: string): boolean {
    if (!billingProblem || billingFailureOperation !== operation) return false;
    return !field || billingFailureValues[field] === id;
  }
  function invoiceProblemFormAvailable(
    operation: string,
    state: string,
    creditNote: boolean,
  ): boolean {
    if (operation === 'setInvoicePlanningDates')
      return (
        canManageBilling &&
        (['draft', 'approved'].includes(state) ||
          billingProblem?.code === 'BILLING_PLANNING_INVOICE_LOCKED')
      );
    if (operation === 'emailInvoice')
      return !isAuditor && ['issued', 'sent', 'partially_paid', 'paid', 'overdue'].includes(state);
    if (operation === 'approveInvoice') return !isAuditor && state === 'draft';
    if (operation === 'deleteInvoice')
      return (
        !isAuditor &&
        (state === 'draft' || (state === 'approved' && data.user.role === 'owner_admin'))
      );
    if (operation === 'recalculateApprovedInvoice' || operation === 'issueInvoice')
      return !isAuditor && state === 'approved';
    if (operation === 'restoreCreditNoteState')
      return !isAuditor && creditNote && state === 'overdue';
    if (operation === 'sendInvoice') return !isAuditor && state === 'issued';
    if (operation === 'voidInvoice')
      return (
        canVoidInvoice && ['issued', 'sent', 'partially_paid', 'paid', 'overdue'].includes(state)
      );
    if (operation === 'createInvoiceAdjustment')
      return !isAuditor && ['issued', 'sent', 'partially_paid', 'paid', 'overdue'].includes(state);
    return false;
  }
  type BillingRecoveryOptions = {
    operation: string;
    problem: ProblemData | null;
    values: Record<string, string>;
    field?: string;
    id?: string;
  };
  function recoveryOptions(operation: string, field?: string, id?: string): BillingRecoveryOptions {
    return { operation, problem: billingProblem, values: billingFailureValues, field, id };
  }
  let nextBillingFormId = 0;
  function recoverBillingForm(formElement: HTMLFormElement, initial: BillingRecoveryOptions) {
    const formId = ++nextBillingFormId;
    let submitted: Map<string, string> | null = null;
    let lastProblemId = '';
    const originalDescriptions = new WeakMap<HTMLElement, string | null>();
    const scrollInput = document.createElement('input');
    scrollInput.type = 'hidden';
    scrollInput.name = 'viewportScrollY';
    formElement.append(scrollInput);
    const drawerScrollInput = document.createElement('input');
    drawerScrollInput.type = 'hidden';
    drawerScrollInput.name = 'drawerScrollTop';
    formElement.append(drawerScrollInput);
    const drawerBody = formElement
      .closest('[data-ui="responsive-sheet"]')
      ?.querySelector<HTMLElement>('.responsive-sheet-body');
    const capture = () => {
      scrollInput.value = String(Math.max(0, Math.round(window.scrollY)));
      drawerScrollInput.value = String(Math.max(0, Math.round(drawerBody?.scrollTop ?? 0)));
    };
    const onSubmit = () => {
      capture();
      submitted = new Map(
        Array.from(new FormData(formElement).entries()).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      );
    };
    const onFormData = (event: Event) => {
      capture();
      const data = (event as FormDataEvent).formData;
      data.set('viewportScrollY', scrollInput.value);
      data.set('drawerScrollTop', drawerScrollInput.value);
      submitted = new Map(
        Array.from(data.entries()).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      );
    };
    formElement.addEventListener('submit', onSubmit, true);
    formElement.addEventListener('formdata', onFormData);
    window.addEventListener('scroll', capture, { passive: true });
    drawerBody?.addEventListener('scroll', capture, { passive: true });
    capture();
    const apply = (options: BillingRecoveryOptions) => {
      const { operation, problem, values, field, id } = options;
      if (!problem || billingFailureOperation !== operation || (field && values[field] !== id))
        return;
      if (lastProblemId === problem.correlationId) return;
      lastProblemId = problem.correlationId;
      formElement
        .querySelectorAll('[data-billing-recovery-error], [data-billing-recovery-summary]')
        .forEach((node) => node.remove());
      formElement
        .querySelectorAll<HTMLElement>('[data-billing-recovery-invalid]')
        .forEach((node) => {
          node.removeAttribute('data-billing-recovery-invalid');
          node.removeAttribute('aria-invalid');
          const originalDescription = originalDescriptions.get(node);
          if (originalDescription === null || originalDescription === undefined)
            node.removeAttribute('aria-describedby');
          else node.setAttribute('aria-describedby', originalDescription);
        });
      for (const [name, value] of Object.entries(values)) {
        if (name === 'viewportScrollY' || name === 'drawerScrollTop') continue;
        const control = Array.from(formElement.elements).find(
          (element): element is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
            (element instanceof HTMLInputElement ||
              element instanceof HTMLSelectElement ||
              element instanceof HTMLTextAreaElement) &&
            element.name === name,
        );
        if (!control) continue;
        if (
          submitted &&
          (control instanceof HTMLInputElement && control.type === 'checkbox'
            ? control.checked !== submitted.has(name)
            : control.value !== submitted.get(name))
        )
          continue;
        if (control instanceof HTMLInputElement && control.type === 'checkbox')
          control.checked = value === 'true' || value === 'on' || value === '1';
        else {
          control.value = value;
          // Keep bound default fields in sync with native/enhanced recovery.
          // The submitted-value comparison above preserves edits made while saving.
          if (
            operation === 'createBillingRule' &&
            ['poNumberOverride', 'paymentTermsDays', 'recipientEmail'].includes(name)
          )
            control.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      if (operation === 'createTaxProfile') {
        const percent = formElement.querySelector<HTMLInputElement>(
          'input[name="componentPercent"]',
        );
        const basisPoints = formElement.querySelector<HTMLInputElement>(
          'input[name="componentBasisPoints"]',
        );
        const value = percent ? percentToBps(percent.value) : null;
        if (basisPoints && value !== null) basisPoints.value = value;
      }
      const visibleErrors: Array<{
        control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
        message: string;
      }> = [];
      for (const [name, messages] of Object.entries(problem.fieldErrors)) {
        const control = Array.from(formElement.elements).find(
          (element): element is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
            (element instanceof HTMLInputElement ||
              element instanceof HTMLSelectElement ||
              element instanceof HTMLTextAreaElement) &&
            element.name === name &&
            !(element instanceof HTMLInputElement && element.type === 'hidden'),
        );
        if (!control || !messages?.length) continue;
        const message = localizedServerFieldMessage(
          String($page.data.locale ?? 'en'),
          messages[0] ?? '',
        );
        const inputId = control.id || `billing-recovery-${formId}-${name}`;
        control.id = inputId;
        const errorId = `${inputId}-error`;
        if (!originalDescriptions.has(control))
          originalDescriptions.set(control, control.getAttribute('aria-describedby'));
        control.setAttribute('aria-invalid', 'true');
        control.setAttribute(
          'aria-describedby',
          [originalDescriptions.get(control), errorId].filter(Boolean).join(' '),
        );
        control.dataset.billingRecoveryInvalid = '';
        const small = document.createElement('small');
        small.id = errorId;
        small.dataset.fieldErrorFor = inputId;
        small.dataset.billingRecoveryError = '';
        small.setAttribute('role', 'alert');
        small.textContent = message;
        control.insertAdjacentElement('afterend', small);
        visibleErrors.push({ control, message });
      }
      if (visibleErrors.length > 0) {
        const summary = document.createElement('div');
        summary.dataset.ui = 'validation-summary';
        summary.dataset.billingRecoverySummary = '';
        summary.tabIndex = -1;
        summary.setAttribute('role', 'alert');
        const heading = document.createElement('strong');
        heading.textContent = translate('Check the highlighted fields');
        const list = document.createElement('ul');
        for (const { control, message } of visibleErrors) {
          const item = document.createElement('li');
          const link = document.createElement('a');
          link.href = `#${control.id}`;
          link.textContent = `${control.closest('label')?.querySelector('span')?.textContent?.trim() || control.name}: ${message}`;
          item.append(link);
          list.append(item);
        }
        summary.append(heading, list);
        formElement.prepend(summary);
      }
      const scroll = /^\d{1,7}$/.test(values.viewportScrollY ?? '')
        ? Number(values.viewportScrollY)
        : null;
      const drawerScroll = /^\d{1,7}$/.test(values.drawerScrollTop ?? '')
        ? Number(values.drawerScrollTop)
        : null;
      void tick().then(() =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const failureNotice = Array.from(
              formElement.parentElement?.querySelectorAll<HTMLElement>(
                '[data-ui="problem-notice"][data-kind="error"]',
              ) ?? [],
            ).find((notice) => notice.dataset.problemCode === problem.code);
            const target =
              visibleErrors.length > 0
                ? formElement.querySelector<HTMLElement>('[data-billing-recovery-summary]')
                : (visibleErrors[0]?.control ?? failureNotice);
            target?.focus({ preventScroll: true });
            if (drawerScroll !== null)
              drawerBody?.scrollTo({ top: drawerScroll, behavior: 'instant' });
            if (scroll !== null) window.scrollTo({ top: scroll, behavior: 'instant' });
            if (target && document.activeElement === target) {
              const bounds = target.getBoundingClientRect();
              if (bounds.top < 72 || bounds.bottom > window.innerHeight - 72)
                target.scrollIntoView({ block: 'center', inline: 'nearest' });
            }
          }),
        ),
      );
    };
    apply(initial);
    return {
      update(next: BillingRecoveryOptions) {
        apply(next);
      },
      destroy() {
        formElement.removeEventListener('submit', onSubmit, true);
        formElement.removeEventListener('formdata', onFormData);
        window.removeEventListener('scroll', capture);
        drawerBody?.removeEventListener('scroll', capture);
        scrollInput.remove();
        drawerScrollInput.remove();
      },
    };
  }
  const paymentFieldErrors = $derived.by(() => {
    if (!billingProblem || !paymentDraft?.invoiceId) return [];
    const fields = billingProblem.fieldErrors;
    const definitions = [
      { name: 'amount', source: 'amountMinor', label: 'Payment amount' },
      { name: 'currency', source: 'currency', label: 'Currency' },
      { name: 'receivedOn', source: 'receivedAt', label: 'Received on' },
      { name: 'reference', source: 'reference', label: 'Payment reference / note' },
    ] as const;
    return definitions.flatMap(({ name, source, label }) => {
      const raw = fields[source]?.[0] ?? fields[name]?.[0];
      return raw
        ? [
            {
              name,
              label,
              message: localizedServerFieldMessage(String($page.data.locale ?? 'en'), raw),
            },
          ]
        : [];
    });
  });
  const reversalFieldErrors = $derived.by(() => {
    if (!billingProblem || !reversalDraft?.paymentId) return [];
    const fields = billingProblem.fieldErrors;
    const definitions = [
      { name: 'amount', source: 'amountMinor', label: 'Reversal amount' },
      { name: 'effectiveOn', source: 'effectiveOn', label: 'Effective date' },
      { name: 'reasonCode', source: 'reasonCode', label: 'Reason code' },
      { name: 'reason', source: 'reason', label: 'Reason' },
    ] as const;
    return definitions.flatMap(({ name, source, label }) => {
      const raw = fields[source]?.[0] ?? fields[name]?.[0];
      return raw
        ? [
            {
              name,
              label,
              message: localizedServerFieldMessage(String($page.data.locale ?? 'en'), raw),
            },
          ]
        : [];
    });
  });
  function paymentError(name: string): string | undefined {
    if (selectedInvoiceId !== paymentDraft?.invoiceId) return undefined;
    return paymentFieldErrors.find((field) => field.name === name)?.message;
  }
  function reversalError(name: string, paymentId: string): string | undefined {
    if (reversalDraft?.paymentId !== paymentId || selectedInvoiceId !== reversalInvoiceId)
      return undefined;
    return reversalFieldErrors.find((field) => field.name === name)?.message;
  }
  let focusedProblemId = '';
  let focusedPaymentFieldsId = '';
  let focusedReversalFieldsId = '';
  let restoredReversalScrollId = '';
  let restoredPaymentScrollId = '';
  function rememberReversalScroll(form: HTMLFormElement) {
    const drawerBody = form
      .closest('[data-ui="responsive-sheet"]')
      ?.querySelector<HTMLElement>('.responsive-sheet-body');
    const viewportInput = form.elements.namedItem('viewportScrollY') as HTMLInputElement | null;
    const drawerInput = form.elements.namedItem('drawerScrollTop') as HTMLInputElement | null;
    const capture = () => {
      if (viewportInput) viewportInput.value = String(Math.max(0, Math.round(window.scrollY)));
      if (drawerInput)
        drawerInput.value = String(Math.max(0, Math.round(drawerBody?.scrollTop ?? 0)));
    };
    capture();
    window.addEventListener('scroll', capture, { passive: true });
    drawerBody?.addEventListener('scroll', capture, { passive: true });
    form.addEventListener('submit', capture, true);
    return {
      destroy() {
        window.removeEventListener('scroll', capture);
        drawerBody?.removeEventListener('scroll', capture);
        form.removeEventListener('submit', capture, true);
      },
    };
  }
  $effect(() => {
    const id = billingProblem?.correlationId;
    if (
      !id ||
      id === restoredPaymentScrollId ||
      billingProblem?.code !== 'BILLING_PAYMENT_EXCEEDS_BALANCE' ||
      !paymentDraft?.invoiceId ||
      selectedInvoiceId !== paymentDraft.invoiceId
    )
      return;
    restoredPaymentScrollId = id;
    const viewport = /^\d{1,7}$/.test(paymentDraft.viewportScrollY ?? '')
      ? parseInt(paymentDraft.viewportScrollY ?? '', 10)
      : null;
    const drawer = /^\d{1,7}$/.test(paymentDraft.drawerScrollTop ?? '')
      ? parseInt(paymentDraft.drawerScrollTop ?? '', 10)
      : null;
    void tick().then(() =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const drawerBody = document.querySelector<HTMLElement>(
            '[data-ui="billing-section"] [data-ui="responsive-sheet"] .responsive-sheet-body',
          );
          if (drawer !== null) drawerBody?.scrollTo({ top: drawer, behavior: 'instant' });
          if (viewport !== null) window.scrollTo({ top: viewport, behavior: 'instant' });
          const notice = document.querySelector<HTMLElement>(
            '[data-billing-payment-problem] [data-ui="problem-notice"]',
          );
          notice?.focus({ preventScroll: true });
          if (notice && document.activeElement === notice) {
            const bounds = notice.getBoundingClientRect();
            if (bounds.top < 72 || bounds.bottom > window.innerHeight - 72)
              notice.scrollIntoView({ block: 'center', inline: 'nearest' });
          }
        }),
      ),
    );
  });
  $effect(() => {
    const id = billingProblem?.correlationId;
    if (!id || id === restoredReversalScrollId || !reversalDraft?.paymentId) return;
    if (
      !/^\d{1,7}$/.test(String(reversalDraft.viewportScrollY ?? '')) ||
      !/^\d{1,7}$/.test(String(reversalDraft.drawerScrollTop ?? ''))
    )
      return;
    const viewport = Number(reversalDraft.viewportScrollY);
    const drawer = Number(reversalDraft.drawerScrollTop);
    if (
      !Number.isSafeInteger(viewport) ||
      viewport < 0 ||
      !Number.isSafeInteger(drawer) ||
      drawer < 0
    )
      return;
    restoredReversalScrollId = id;
    void tick().then(() =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          document
            .querySelector<HTMLElement>(
              '[data-ui="billing-section"] [data-ui="responsive-sheet"] .responsive-sheet-body',
            )
            ?.scrollTo({ top: drawer, behavior: 'instant' });
          window.scrollTo({ top: viewport, behavior: 'instant' });
          if (billingProblem?.code === 'BILLING_REVERSAL_EXCEEDS_REMAINING') {
            const notice = document.querySelector<HTMLElement>(
              '[data-billing-payment-problem] [data-ui="problem-notice"]',
            );
            notice?.focus({ preventScroll: true });
            if (notice && document.activeElement === notice) {
              const bounds = notice.getBoundingClientRect();
              if (bounds.top < 72 || bounds.bottom > window.innerHeight - 72)
                notice.scrollIntoView({ block: 'center', inline: 'nearest' });
            }
          }
        }),
      ),
    );
  });
  const problemRemedyLinks = $derived({
    correct_field: { label: translate('problem.remedy.correctField') },
    review_record: {
      label: translate('Review updated record'),
      href: `${base}/app/billing?view=invoices`,
    },
    review_invoice: {
      label: translate('Review invoice'),
      href: `${base}/app/billing?view=invoices`,
    },
    review_selected_period: { label: translate('Review selected period') },
    review_delivery_status: {
      label: translate('Review delivery status'),
      href: '#invoice-email-deliveries',
    },
    review_ledger: {
      label: translate('Review invoice ledger'),
      href:
        billingProblem?.code === 'BILLING_PAYMENT_EXCEEDS_BALANCE' && paymentDraft?.invoiceId
          ? `${base}/app/billing?view=invoices&invoice=${encodeURIComponent(paymentDraft.invoiceId)}#invoice-collections`
          : billingProblem?.code === 'BILLING_REVERSAL_EXCEEDS_REMAINING' && reversalInvoiceId
            ? `${base}/app/billing?view=invoices&invoice=${encodeURIComponent(reversalInvoiceId)}#invoice-collections`
            : selectedInvoiceId
              ? '#invoice-collections'
              : `${base}/app/billing?view=invoices`,
      reload:
        billingProblem?.code === 'BILLING_PAYMENT_EXCEEDS_BALANCE' ||
        billingProblem?.code === 'BILLING_REVERSAL_EXCEEDS_REMAINING',
    },
    review_billing_setup: {
      label: readinessReasons().some((reason) => reason.code === 'missing_client_rate')
        ? translate('Client labor rate')
        : translate('Review billing setup'),
      href: readinessReasons().some((reason) => reason.code === 'missing_client_rate')
        ? readinessActionHref(
            readinessReasons().filter((reason) => reason.code === 'missing_client_rate'),
          )
        : `${base}/app/billing?view=setup`,
    },
    review_pending_records: {
      label: translate('Review pending records'),
      href: readinessActionHref(),
    },
    review_accounting_pack: {
      label: translate('Review accounting pack'),
      href: `${base}/app/accounting`,
    },
    contact_finance: { label: translate('Contact a finance administrator') },
    contact_owner: { label: translate('Contact an owner') },
    sign_in_again: { label: translate('Sign in again'), href: `${base}/app/login` },
  });
  function invoiceReviewRemedyLinks(invoiceId: string) {
    return {
      ...problemRemedyLinks,
      review_invoice: {
        label: translate('Review invoice'),
        href: `${base}/app/billing/invoices/${encodeURIComponent(invoiceId)}`,
      },
    };
  }
  $effect(() => {
    const id = billingProblem?.correlationId;
    const inWizard = invoiceWizardOpen && form?.billingRuleId !== undefined;
    const inPaymentDrawer = Boolean(
      (paymentDraft?.invoiceId && selectedInvoiceId === paymentDraft.invoiceId) ||
      (reversalDraft?.paymentId && selectedInvoiceId === reversalInvoiceId),
    );
    const inInvoiceDrawer = Boolean(invoiceFailureId && selectedInvoiceId === invoiceFailureId);
    const inTaxRecovery = canManageBilling && (taxProfileUnavailable || taxProfileRetryDenied);
    const focusKey = `${id}:${inPaymentDrawer || inInvoiceDrawer ? 'drawer' : inWizard ? 'wizard' : inTaxRecovery ? 'tax-recovery' : 'page'}`;
    if (!id || focusKey === focusedProblemId) return;
    focusedProblemId = focusKey;
    if (
      inPaymentDrawer &&
      (paymentFieldErrors.length || reversalFieldErrors.length) &&
      billingProblem?.code !== 'BILLING_PAYMENT_EXCEEDS_BALANCE' &&
      billingProblem?.code !== 'BILLING_REVERSAL_EXCEEDS_REMAINING'
    )
      return;
    void tick().then(() => {
      const selector =
        inPaymentDrawer || inInvoiceDrawer
          ? '[data-billing-invoice-problem] [data-ui="problem-notice"], [data-billing-payment-problem] [data-ui="problem-notice"], [data-billing-planning-problem] [data-ui="problem-notice"]'
          : inTaxRecovery
            ? '[data-tax-recovery] [data-ui="problem-notice"]'
            : inWizard
              ? '.billing-section__invoice-wizard [data-ui="problem-notice"]'
              : '[data-ui="billing-section"] > [data-ui="problem-notice"]';
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const notice = document.querySelector<HTMLElement>(selector);
          notice?.focus({ preventScroll: true });
          if (notice && document.activeElement === notice) {
            const bounds = notice.getBoundingClientRect();
            if (bounds.top < 72 || bounds.bottom > window.innerHeight - 72)
              notice.scrollIntoView({ block: 'center', inline: 'nearest' });
          }
        });
      });
    });
  });
  $effect(() => {
    const id = billingProblem?.correlationId;
    if (
      !id ||
      !paymentDraft?.invoiceId ||
      selectedInvoiceId !== paymentDraft.invoiceId ||
      !paymentFieldErrors.length ||
      billingProblem?.code === 'BILLING_PAYMENT_EXCEEDS_BALANCE'
    )
      return;
    if (id === focusedPaymentFieldsId) return;
    focusedPaymentFieldsId = id;
    void tick().then(() => {
      const target = document.querySelector<HTMLElement>(
        paymentFieldErrors.length > 1
          ? '[data-billing-payment-summary]'
          : `#billing-payment-${paymentFieldErrors[0]?.name}`,
      );
      (
        target ??
        document.querySelector<HTMLElement>(
          '[data-billing-payment-problem] [data-ui="problem-notice"]',
        )
      )?.focus({ preventScroll: true });
    });
  });
  $effect(() => {
    const id = billingProblem?.correlationId;
    const paymentId = reversalDraft?.paymentId;
    if (
      !id ||
      !paymentId ||
      selectedInvoiceId !== reversalInvoiceId ||
      !reversalFieldErrors.length ||
      billingProblem?.code === 'BILLING_REVERSAL_EXCEEDS_REMAINING'
    )
      return;
    if (id === focusedReversalFieldsId) return;
    focusedReversalFieldsId = id;
    void tick().then(() => {
      const targetId =
        reversalFieldErrors.length > 1
          ? `billing-reversal-${paymentId}-summary`
          : `billing-reversal-${paymentId}-${reversalFieldErrors[0]?.name}`;
      (
        document.getElementById(targetId) ??
        document.querySelector<HTMLElement>(
          '[data-billing-payment-problem] [data-ui="problem-notice"]',
        )
      )?.focus({ preventScroll: true });
    });
  });

  const todayIso = $derived(new Date().toISOString().slice(0, 10));

  function streamPeriodConfiguration(rule: Row): BillingPeriodStream {
    const cadence = rowValue(rule, 'cadence_type', 'cadenceType').toLowerCase() as BillingCadence;
    const monthlyCutoffRaw = rowValue(rule, 'monthly_cutoff_day', 'monthlyCutoffDay');
    return {
      cadence,
      effectiveFrom: rowValue(rule, 'effective_from', 'effectiveFrom'),
      effectiveTo: rowValue(rule, 'effective_to', 'effectiveTo') || undefined,
      anchorDate: rowValue(rule, 'anchor_date', 'anchorDate') || undefined,
      monthlyCutoffDay: monthlyCutoffRaw ? parseInt(monthlyCutoffRaw, 10) : undefined,
    };
  }

  function streamDraftPeriod(rule: Row): { start: string; end: string } {
    return (
      suggestedBillingPeriod(streamPeriodConfiguration(rule), todayIso) ?? { start: '', end: '' }
    );
  }

  function readinessReasons(): Array<{ code?: string; sourceId?: string }> {
    if (!form || !Array.isArray(form.reasons)) return [];
    return form.reasons as Array<{ code?: string; sourceId?: string }>;
  }

  function readinessActionHref(reasons = readinessReasons()): string {
    return `${base}/app${billingReadinessReviewPath(
      reasons.map((reason) => String(reason.code ?? '')),
      rowValue(wizardRule, 'project_id', 'projectId'),
      { start: wizardPeriodStart, end: wizardPeriodEnd },
      reasons.find((reason) =>
        [
          'missing_client_rate',
          'ambiguous_client_rate',
          'missing_expense_classification',
          'missing_internal_cost',
          'missing_compensation_rule',
        ].includes(String(reason.code)),
      )?.sourceId,
    )}`;
  }

  function wizardReadinessRecovery() {
    return wizardReadiness
      ? billingReadinessRecoveryRequest(
          wizardReadiness,
          {
            projectId: rowValue(wizardRule, 'project_id', 'projectId'),
            period: { start: wizardPeriodStart, end: wizardPeriodEnd },
            portalPath: `${base}/app`,
          },
          (key, params) => portalText(locale, key, params),
        )
      : null;
  }

  function timeReadinessLabel(status: string): string {
    const labels: Record<string, [string, string, string]> = {
      pending_submission: ['Awaiting submission', 'Pendiente de enviar', 'Aguardando envio'],
      pending_operational_approval: [
        'Awaiting operational approval',
        'Pendiente de aprobación operativa',
        'Aguardando aprovação operacional',
      ],
      pending_finance_review: [
        'Approved operationally; awaiting Finance billability decision',
        'Aprobado operativamente; pendiente de decisión de facturabilidad de Finanzas',
        'Aprovado operacionalmente; aguardando decisão de faturabilidade de Finanças',
      ],
      finance_nonbillable: [
        'Finance marked non-billable',
        'Finanzas marcó como no facturable',
        'Finanças marcou como não faturável',
      ],
      already_billed: ['Already billed', 'Ya facturado', 'Já faturado'],
      reserved_in_draft: [
        'Reserved in an invoice draft',
        'Reservado en un borrador de factura',
        'Reservado em um rascunho de fatura',
      ],
      reserved_in_approved_invoice: [
        'Reserved in an approved invoice',
        'Reservado en una factura aprobada',
        'Reservado em uma fatura aprovada',
      ],
      pending_correction: [
        'Original time awaiting correction approval',
        'Horas originales pendientes de aprobar la corrección',
        'Horas originais aguardando aprovação da correção',
      ],
      excluded_by_policy: [
        'Excluded by client billing policy',
        'Excluido por la política de facturación del cliente',
        'Excluído pela política de faturamento do cliente',
      ],
      missing_client_rate: [
        'Missing client rate',
        'Falta la tarifa del cliente',
        'Falta a tarifa do cliente',
      ],
      eligible: [
        'Eligible for this invoice',
        'Elegible para esta factura',
        'Elegível para esta fatura',
      ],
    };
    const value = labels[status];
    return value ? value[locale === 'es' ? 1 : locale === 'pt' ? 2 : 0] : status;
  }

  function timeReadinessText(english: string, spanish: string, portuguese: string): string {
    return locale === 'es' ? spanish : locale === 'pt' ? portuguese : english;
  }

  function timeReadinessHours(minutes: number): string {
    const hours = clockHoursFromMinutes(minutes);
    return hours === '—' ? hours : `${hours} h`;
  }

  function reopenBlockedSelection(): void {
    const ruleId = String(form?.billingRuleId ?? '');
    if (ruleId) {
      wizardRuleId = ruleId;
      wizardPeriodStart = String(form?.periodStart ?? '');
      wizardPeriodEnd = String(form?.periodEnd ?? '');
    }
    invoiceWizardStep = 4;
    invoiceWizardOpen = true;
  }

  $effect(() => {
    if (!billingProblem || form?.billingRuleId === undefined) return;
    wizardRuleId = String(form.billingRuleId);
    wizardPeriodStart = String(form.periodStart ?? '');
    wizardPeriodEnd = String(form.periodEnd ?? '');
    invoiceWizardStep = 12;
    invoiceWizardOpen = true;
  });

  function clearInvoiceSetupWarning(): void {
    invoiceSetupRequired = false;
    invoiceSetupSelectedProject = false;
    invoiceSetupTargetProjectId = null;
  }

  function selectBillingWorkspace(
    next: BillingWorkspace,
    action = setupAction,
    departureConfirmed = false,
  ): boolean {
    if (
      workspace === 'setup' &&
      (next !== 'setup' || action !== setupAction) &&
      !departureConfirmed &&
      !confirmBillingDirectoryChanges()
    )
      return false;
    workspace = next;
    setupAction = action;
    const url = new URL(location.href);
    url.searchParams.set('view', next);
    if (legacyBillingTabs.includes(url.searchParams.get('tab') ?? ''))
      url.searchParams.delete('tab');
    if (projectFilter) url.searchParams.set('project', projectFilter);
    else url.searchParams.delete('project');
    if (stageFilter !== 'all') url.searchParams.set('stage', stageFilter);
    else url.searchParams.delete('stage');
    if (next === 'setup') url.searchParams.set('setup', action);
    else url.searchParams.delete('setup');
    // Keep the current document and scroll position while making refresh and
    // returning from an invoice restore the workspace the user selected.
    replaceState(url, $page.state);
    return true;
  }

  async function showSetupAction(
    action: BillingSetupAction,
    preserveInvoicePrerequisite = false,
    departureConfirmed = false,
  ): Promise<void> {
    if (!selectBillingWorkspace('setup', action, departureConfirmed)) return;
    if (!preserveInvoicePrerequisite) clearInvoiceSetupWarning();
    await tick();
    const form =
      document.querySelector<HTMLElement>(`[data-billing-setup-form="${action}"]`) ??
      document.querySelector<HTMLElement>('.billing-section__config-form');
    const prerequisiteNotice =
      action === 'stream' && invoiceSetupRequired
        ? document.querySelector<HTMLElement>(
            '[data-problem-code="WARNING_BILLING_INVOICE_NEEDS_ACTIVE_STREAM"]',
          )
        : null;
    (prerequisiteNotice ?? form)?.scrollIntoView({
      block: prerequisiteNotice ? 'center' : 'start',
    });
    if (prerequisiteNotice) prerequisiteNotice.focus({ preventScroll: true });
    else
      form?.querySelector<HTMLElement>('input:not([type="hidden"]), select, textarea')?.focus({
        preventScroll: true,
      });
  }

  const invoices = $derived(data.invoices ?? []);
  const billingRules = $derived(
    (data.billingRules ?? []).map((rule): Row & { browser_status: string } => ({
      ...rule,
      browser_status:
        String(rule.enabled) === '1'
          ? 'active'
          : String(rule.enabled) === '0'
            ? 'archived'
            : 'unknown',
    })),
  );
  const activeWizardRules = $derived(billingRules.filter((rule) => String(rule.enabled) === '1'));
  $effect(() => {
    if (!invoiceSetupRequired) return;
    const targetProjectId = invoiceSetupTargetProjectId;
    if (
      activeWizardRules.some(
        (rule) => !targetProjectId || rowValue(rule, 'project_id', 'projectId') === targetProjectId,
      )
    )
      clearInvoiceSetupWarning();
  });
  const visibleBillingRules = $derived(
    billingRules.filter(
      (rule) => !projectFilter || rowValue(rule, 'project_id', 'projectId') === projectFilter,
    ),
  );
  let billingRulePage = $state<Row[]>([]);
  const streamFocusId = $derived($page.url.searchParams.get('focus')?.trim() ?? '');
  const wizardRule = $derived(billingRules.find((rule) => rowValue(rule, 'id') === wizardRuleId));
  const streamEditorRule = $derived(
    billingRules.find((rule) => rowValue(rule, 'id') === streamEditorRuleId),
  );
  const streamEditorProjectId = $derived(rowValue(streamEditorRule, 'project_id', 'projectId'));
  const streamEditorContext = $derived.by(() =>
    [
      rowValue(streamEditorRule, 'client_number', 'clientNumber'),
      rowValue(streamEditorRule, 'client_name', 'clientName'),
      rowValue(streamEditorRule, 'project_number', 'projectNumber'),
      rowValue(streamEditorRule, 'project_name', 'projectName'),
      controlledValue('billingStream', rowValue(streamEditorRule, 'stream_type', 'streamType')),
      `${rowValue(streamEditorRule, 'effective_from', 'effectiveFrom')} → ${rowValue(streamEditorRule, 'effective_to', 'effectiveTo') || '…'}`,
    ]
      .filter(Boolean)
      .join(' · '),
  );
  const wizardProjectId = $derived(invoiceScopeProjectId);
  const wizardContextProjectId = $derived(
    invoiceScopeProjectId || rowValue(wizardRule, 'project_id', 'projectId'),
  );
  const wizardContextProject = $derived(
    availableProjects.find((project) => rowValue(project, 'id') === wizardContextProjectId),
  );
  const wizardRuleOptions = $derived(
    activeWizardRules.filter(
      (rule) => !wizardProjectId || rowValue(rule, 'project_id', 'projectId') === wizardProjectId,
    ),
  );
  const recordModeAvailable = $derived(
    Boolean(wizardRuleId) &&
      ['labor', 'expense', 'milestone'].includes(rowValue(wizardRule, 'stream_type', 'streamType')) &&
      activeWizardRules.some(
        (rule) =>
          (!invoiceScopeProjectId ||
            rowValue(rule, 'project_id', 'projectId') === invoiceScopeProjectId) &&
          ['labor', 'expense', 'milestone'].includes(rowValue(rule, 'stream_type', 'streamType')),
      ),
  );
  const wizardHasNoBillableSources = $derived(
    wizardReadiness?.state === 'ready' &&
      !wizardReadiness.hasPositiveDraftAmount &&
      (!wizardReadiness.existingInvoiceId || wizardReadiness.existingInvoiceState === 'draft'),
  );
  const wizardEmptySourcesMessage = $derived(
    (wizardReadiness?.includedSourceCount ?? 0) > 0
      ? 'The eligible records total zero billable amount. Review rates, included hours, milestone amounts, and the billing setup.'
      : wizardReadiness?.streamType === 'expense'
        ? 'No approved, unbilled expenses are available in this period. Choose another period or approve the expenses first.'
        : wizardReadiness?.streamType === 'milestone'
          ? 'No approved, unbilled milestones are available in this period. Choose another period or approve a milestone first.'
          : 'No billable labor records are available in this period. Choose another period or review the time and billing setup.',
  );
  const wizardStepLabels = [
    'Client / project',
    'Billing stream',
    'Labor / expenses',
    'Period',
    'Included records',
    'Excluded / pending',
    'Taxes',
    'Invoice data',
    'Banking / payment',
    'Commercial adjustments',
    'Preview',
    'Save / issue',
  ];
  // Every detail is shown automatically within its stage and is also directly reachable.
  const wizardMainSteps = [1, 4, 12];
  const wizardMainStep = $derived(invoiceWizardStep <= 3 ? 1 : invoiceWizardStep <= 6 ? 2 : 3);
  const wizardStageSections = [
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9, 10, 11, 12],
  ];

  async function visitWizardSection(section: number): Promise<void> {
    invoiceWizardStep = section;
    await tick();
    const target = document.getElementById(`invoice-wizard-section-${section}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  const wizardMainLabels = $derived([
    translate('Client / project'),
    translate('Period'),
    timeReadinessText('Review and save', 'Revisar y guardar', 'Revisar e salvar'),
  ]);
  let setupProjectId = $state('');
  let setupStreamType = $state('labor');
  let setupCadence = $state('weekly');
  let setupCurrency = $state('');
  let setupPoNumber = $state('');
  let setupPaymentTermsDays = $state('30');
  let setupRecipientEmail = $state('');
  let setupLegalEntityId = $state('');
  let setupTaxProfileId = $state('');
  let setupContactId = $state('');
  const setupProject = $derived(
    availableProjects.find((project) => rowValue(project, 'id') === setupProjectId),
  );
  const setupProjectDefaults = $derived(billingStreamDefaults(setupProject, data.contacts ?? []));
  function applySetupProjectDefaults(
    projectId: string,
    formElement?: HTMLFormElement | null,
  ): void {
    setupProjectId = projectId;
    const defaults = billingStreamDefaults(
      availableProjects.find((project) => rowValue(project, 'id') === projectId),
      data.contacts ?? [],
    );
    setupCurrency = defaults.currency;
    // The stream follows the project/client PO unless a different one is typed here; never
    // copy it (a copy goes stale when the project PO changes).
    setupPoNumber = '';
    setupPaymentTermsDays = defaults.paymentTermsDays;
    setupRecipientEmail = defaults.recipientEmail;
    setupContactId = defaults.billingContactId;
    setupLegalEntityId = rowValue(
      (data.legalEntities ?? []).find(
        (entity) =>
          rowValue(entity, 'code') === 'JA-USA' &&
          rowValue(entity, 'currency') === setupCurrency &&
          rowValue(entity, 'status') === 'active',
      ) ?? {},
      'id',
    );
    setupTaxProfileId = '';
    setupCadence = 'weekly';
    // Dates, templates and automation belong to the previous project selection.
    // Apply this only for a deliberate selection, never data refresh or failure recovery.
    for (const [name, value] of [
      ['streamType', 'labor'],
      ['templateId', 'default'],
      ['effectiveFrom', ''],
      ['anchorDate', ''],
      ['semiMonthlyRule', '1_15_16_end'],
    ] as const) {
      const control = formElement?.elements.namedItem(name);
      if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement)
        control.value = value;
    }
    setupStreamType = 'labor';
    const automatic = formElement?.elements.namedItem('autoGenerateDraft');
    if (automatic instanceof HTMLInputElement) automatic.checked = false;
  }
  const setupEligibleIssuers = $derived(
    (data.legalEntities ?? []).filter(
      (entity) =>
        setupProjectId &&
        rowValue(entity, 'currency') === setupCurrency &&
        rowValue(entity, 'status') === 'active',
    ),
  );
  const setupIssuerUnavailableProblem = $derived.by((): ProblemData | null => {
    if (!setupProject || !setupCurrency || setupEligibleIssuers.length > 0) return null;
    return {
      code: 'BILLING_SETUP_NO_ACTIVE_ISSUER_FOR_CURRENCY',
      messageKey: 'problem.billing.noActiveIssuerForProjectCurrency',
      params: {
        projectName: rowValue(setupProject, 'name', 'project_name', 'projectName'),
        currency: setupCurrency,
      },
      fieldErrors: {},
      remedies: [
        { id: canManageIssuerAndNumbering ? 'configure_invoice_issuer' : 'contact_owner' },
      ],
      correlationId: '',
    };
  });
  const ledgerRows = $derived(data.ledger ?? []);
  const taxProfileFailure = $derived(
    Boolean(
      billingProblem && ['updateTaxProfile', 'archiveTaxProfile'].includes(billingFailureOperation),
    ),
  );
  const taxProfileRetryDenied = $derived(
    taxProfileFailure &&
      [
        'BILLING_FINANCE_REQUIRED',
        'ACTION_ERROR_FORBIDDEN',
        'ACTION_ERROR_UNAUTHENTICATED',
      ].includes(billingProblem?.code ?? ''),
  );
  const taxProfileUnavailable = $derived(
    taxProfileFailure &&
      (billingProblem?.code === 'BILLING_TAX_PROFILE_UNAVAILABLE' ||
        !(data.taxProfiles ?? []).some(
          (profile) => rowValue(profile, 'id') === billingFailureValues.taxProfileId,
        )),
  );
  let taxProfileRefresh = $state<'idle' | 'refreshing' | 'done' | 'failed'>('idle');
  let refreshedTaxProfileProblem = '';
  let observedTaxProfileProblem = '';
  $effect(() => {
    const problemId = billingProblem?.correlationId ?? '';
    if (problemId !== observedTaxProfileProblem) {
      observedTaxProfileProblem = problemId;
      taxProfileRefresh = 'idle';
    }
    if (
      !problemId ||
      problemId === refreshedTaxProfileProblem ||
      billingProblem?.code !== 'BILLING_TAX_PROFILE_UNAVAILABLE'
    )
      return;
    refreshedTaxProfileProblem = problemId;
    taxProfileRefresh = 'refreshing';
    void invalidateAll()
      .then(() => {
        if (billingProblem?.correlationId === problemId) taxProfileRefresh = 'done';
      })
      .catch(() => {
        if (billingProblem?.correlationId === problemId) taxProfileRefresh = 'failed';
      });
  });
  const canManageIssuerAndNumbering = $derived(data.user.role === 'owner_admin');
  // Decision D1: bank and payee details printed on every invoice are owner-only.
  const canEditIssuerPayee = $derived(data.user.role === 'owner_admin');
  const issuerPayeeFieldNames: readonly string[] = [
    'bankSwiftNumber',
    'bankAccountNumber',
    'bankName',
    'beneficiary',
    'bankAchRouting',
    'bankWireRouting',
    'bankSwiftEur',
  ];
  const numberingEntityId = $derived(
    (data.legalEntities ?? []).some(
      (entity) => rowValue(entity, 'id') === $page.url.searchParams.get('numberingEntity'),
    )
      ? ($page.url.searchParams.get('numberingEntity') ?? '')
      : '',
  );
  const canVoidInvoice = $derived(['owner_admin', 'finance_admin'].includes(String(data.user.role)));
  // Plan 04 1.4: one card per company (explicit issuer group), a chip per currency.
  const issuerCards = $derived(groupIssuersForList(data.legalEntities ?? []));
  function relatedIssuerCurrencies(entity: Row) {
    const group = issuerCards.find((card) => card.members.some((member) => member.id === entity.id));
    return group?.members.filter((member) => member.id !== entity.id) ?? [];
  }
  let issuerCardChoice = $state<Record<string, string>>({});
  function issuerCardMember(card: (typeof issuerCards)[number]): Row {
    const wanted =
      issuerCardChoice[card.key] ??
      billingFailureValues.legalEntityId ??
      billingFailureValues.sourceLegalEntityId ??
      '';
    return card.members.find((member) => rowValue(member, 'id') === wanted) ?? card.members[0]!;
  }

  useViewPreferences({
    scope: 'billing',
    user: () => `${data.user.id}:${data.user.role}`,
    url: () => $page.url,
    defaults: {
      search: '',
      projectFilter: '',
      stageFilter: 'all',
      workspace: 'invoices',
      setupAction: 'stream',
    },
    query: {
      search: 'q',
      projectFilter: 'project',
      stageFilter: 'stage',
      workspace: 'view',
      setupAction: 'setup',
    },
    validate: (saved) => ({
      ...saved,
      // Shallow tab changes update the address bar without reloading the page URL.
      workspace: billingWorkspaceFromValue(
        requestedBillingWorkspace(new URLSearchParams(window.location.search)) ?? saved.workspace,
      ),
      projectFilter: (data.projects ?? []).some(
        (project) => String(project.id) === saved.projectFilter,
      )
        ? saved.projectFilter
        : '',
    }),
    get: () => ({ search, projectFilter, stageFilter, workspace, setupAction }),
    set: (saved) => {
      search = saved.search;
      projectFilter = saved.projectFilter;
      stageFilter = billingStageFromQuery(saved.stageFilter);
      if (!billingProblem) {
        workspace = billingWorkspaceFromValue(saved.workspace);
        setupAction = setupActions.some((action) => action.id === saved.setupAction)
          ? (saved.setupAction as BillingSetupAction)
          : 'stream';
      }
    },
  });
  let restoredBillingLocationId = '';
  $effect(() => {
    const id = billingProblem?.correlationId;
    if (!id || id === restoredBillingLocationId) return;
    restoredBillingLocationId = id;
    if (
      [
        'createBillingRule',
        'createLegalEntity',
        'createTaxProfile',
        'createInvoiceNumberPolicy',
        'updateLegalEntity',
        'updateIssuerDocumentSettings',
        'archiveLegalEntity',
        'setLegalEntityGroup',
        'updateTaxProfile',
        'archiveTaxProfile',
      ].includes(billingFailureOperation)
    ) {
      workspace = 'setup';
      setupAction =
        billingFailureOperation.includes('LegalEntity') ||
        billingFailureOperation === 'updateIssuerDocumentSettings'
          ? 'entity'
          : billingFailureOperation.includes('TaxProfile')
            ? 'tax'
            : billingFailureOperation === 'createInvoiceNumberPolicy'
              ? 'numbering'
              : 'stream';
      if (billingFailureOperation === 'createBillingRule') {
        setupProjectId = billingFailureValues.projectId ?? '';
        setupCurrency = rowValue(
          availableProjects.find((project) => rowValue(project, 'id') === setupProjectId),
          'currency',
        );
        setupCadence = billingFailureValues.cadenceType ?? 'weekly';
        void tick().then(() => {
          setupLegalEntityId = billingFailureValues.legalEntityId ?? '';
          setupContactId = billingFailureValues.billingContactId ?? '';
          void tick().then(() => (setupTaxProfileId = billingFailureValues.taxProfileId ?? ''));
        });
      }
    } else if (
      !streamEditorRuleId &&
      ['updateBillingRule', 'archiveBillingRule', 'closePeriod'].includes(billingFailureOperation)
    ) {
      workspace = 'streams';
    } else if (billingFailureOperation && billingFailureOperation !== 'createDraft') {
      workspace = 'invoices';
    }
  });

  function rowValue(row: Row | Record<string, unknown> | undefined, ...keys: string[]): string {
    if (!row) return '';
    const source = row as Record<string, unknown>;
    for (const key of keys) {
      const value = source[key];
      if (value !== null && value !== undefined && value !== '') return String(value);
    }
    return '';
  }

  function savedSemiMonthlyRuleProblem(rule: Row): ProblemData | null {
    if (rowValue(rule, 'enabled') !== '1') return null;
    const cadence = rowValue(rule, 'cadence_type', 'cadenceType');
    const split = rowValue(rule, 'semi_monthly_rule', 'semiMonthlyRule');
    if (cadence !== 'semi_monthly' || !split || split === '1_15_16_end') return null;
    const canReviewSetup = ['owner_admin', 'finance_admin'].includes(String(data.user.role ?? ''));
    return {
      code: 'BILLING_SAVED_SEMI_MONTHLY_RULE_NOT_APPLIED',
      messageKey: canReviewSetup
        ? 'problem.billing.savedSemiMonthlyRuleNotApplied'
        : 'problem.billing.savedSemiMonthlyRuleContactFinance',
      params: {},
      fieldErrors: {},
      remedies: [{ id: canReviewSetup ? 'review_billing_setup' : 'contact_finance' }],
      correlationId: '',
    };
  }

  function ledgerForInvoice(invoiceId: unknown): BillingLedgerRow | undefined {
    const id = String(invoiceId ?? '');
    return ledgerRows.find((row) => {
      const candidate = row as Record<string, unknown>;
      return String(candidate.invoiceId ?? candidate.invoice_id ?? '') === id;
    }) as BillingLedgerRow | undefined;
  }

  // FX invoices: cost and profit are in the project (functional) currency, not the printed one.
  function invoiceFinanceCurrency(invoice: Row): string {
    const id = rowValue(invoice, 'id');
    const ledger = ledgerForInvoice(id) as Record<string, unknown> | undefined;
    const draft = data.draftProfit?.[id] as { currency?: unknown } | undefined;
    return String(ledger?.functionalCurrency ?? draft?.currency ?? invoiceCurrency(invoice));
  }

  // R4 (plan 08 10.2): Cost · Profit · Margin of issued invoices, from the ledger row.
  const financeWord = (key: 'costTile' | 'profit' | 'marginPct') => moneyText(locale, key);
  // R5: a back office with "sees worker pay" off gets no cost from the server; no columns either.
  const showInvoiceFinance = $derived(!data.ledgerCostHidden);
  let invoiceCalculationOpen = $state('');
  // Drafts are not in the ledger: their estimate comes from data.draftProfit (tag "estimate").
  function invoiceFinance(invoiceId: unknown) {
    const ledger = ledgerForInvoice(invoiceId);
    if (ledger) return invoiceFinanceCell(ledger as Record<string, unknown>);
    return draftFinanceCell(data.draftProfit?.[String(invoiceId ?? '')]);
  }
  /** "See the calculation" of a draft: the same lines query, from the invoice row. */
  function draftCalculationQuery(invoice: Row): URLSearchParams | null {
    if (!data.draftProfit?.[rowValue(invoice, 'id')]) return null;
    return invoiceCalculationQuery({
      invoiceId: rowValue(invoice, 'id'),
      projectId: rowValue(invoice, 'project_id', 'projectId'),
      currency: invoiceCurrency(invoice),
      periodStart: rowValue(invoice, 'period_start', 'periodStart'),
      periodEnd: rowValue(invoice, 'period_end', 'periodEnd'),
    });
  }
  function invoiceProfitShort(invoiceId: unknown, currency: string): string {
    const cell = invoiceFinance(invoiceId);
    if (cell.kind === 'incomplete') return moneyText(locale, 'costIncomplete', { count: cell.missing });
    if (cell.kind !== 'known') return '—';
    const short = moneyText(locale, 'profitShort', {
      amount: formatMoney(cell.profitMinor, currency),
      percent: financePercent(locale, cell.marginBps),
    });
    return cell.estimate ? `${short} · ${moneyText(locale, 'estimate')}` : short;
  }
  function openInvoiceProfit(invoice: Row): void {
    invoiceCalculationOpen = rowValue(invoice, 'id');
    openInvoice(invoice);
    void tick().then(() => jumpInvoiceSection('invoice-profit'));
  }

  function automationBlockers(rule: Row): string[] {
    const raw = rowValue(rule, 'automation_blocking_reasons', 'automationBlockingReasons');
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((reason) =>
          typeof reason === 'string'
            ? reason
            : reason && typeof reason === 'object' && 'code' in reason
              ? String(reason.code)
              : '',
        )
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  function invoiceState(invoice: Row): string {
    return rowValue(invoice, 'state').toLowerCase();
  }

  function financeDraftHasKnownLinkedLines(invoice: Row): boolean {
    // These counts are optional in the invoice projection. Absence is unknown, not zero;
    // the repository remains authoritative if the invoice changes before submission.
    return [
      'invoice_source_count',
      'invoiceSourceCount',
      'invoice_line_count',
      'invoiceLineCount',
    ].some((key) => {
      const count = (invoice as Record<string, unknown>)[key];
      return typeof count === 'number'
        ? Number.isSafeInteger(count) && count > 0
        : typeof count === 'string' && /^[1-9]\d*$/.test(count);
    });
  }

  function isCreditNoteInvoice(invoice: Row): boolean {
    return (
      rowValue(invoice, 'stream_type', 'streamType') === 'adjustment' &&
      rowValue(invoice, 'total_minor', 'totalMinor').startsWith('-')
    );
  }

  function balanceLabel(invoice: Row): string {
    return isCreditNoteInvoice(invoice) ? translate('Credit balance') : translate('Outstanding');
  }

  function balanceDisplay(invoice: Row, ledger: BillingLedgerRow | undefined): string {
    if (!ledger) return '—';
    const amount = String(ledger.outstandingMinor ?? '0');
    return formatMoney(
      isCreditNoteInvoice(invoice) && amount.startsWith('-') ? amount.slice(1) : amount,
      invoiceCurrency(invoice),
    );
  }

  function invoiceStage(invoice: Row): Exclude<BillingStage, 'all'> | null {
    const state = invoiceState(invoice);
    const ledger = ledgerForInvoice(rowValue(invoice, 'id'));
    const paymentState = String(ledger?.paymentStatus ?? '').toLowerCase();
    if (
      isCreditNoteInvoice(invoice) &&
      ['issued', 'sent', 'partially_paid', 'paid', 'overdue'].includes(state)
    )
      return 'credits';
    if (state === 'overdue' || paymentState === 'overdue') return 'overdue';
    if (['wip', 'ready'].includes(state)) return 'wip';
    if (['draft', 'approved'].includes(state)) return 'drafts';
    if (state === 'paid' || paymentState === 'paid') return 'paid';
    if (['issued', 'sent', 'partially_paid'].includes(state)) return 'outstanding';
    return null;
  }

  /** "Outstanding" is everything still owed, overdue included (audit 2026-11-22 T12). */
  function invoiceInStage(invoice: Row, stage: Exclude<BillingStage, 'all'>): boolean {
    const own = invoiceStage(invoice);
    return own === stage || (stage === 'outstanding' && own === 'overdue');
  }

  // Summary cards count the same project/search scope as the register; only
  // their stage differs. This keeps a project handoff's totals meaningful.
  const summaryInvoices = $derived.by(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return invoices.filter((invoice) => {
      const invoiceProject = rowValue(invoice, 'project_id', 'projectId');
      const matchesProject = !projectFilter || invoiceProject === projectFilter;
      const matchesSearch =
        !normalizedSearch ||
        [
          rowValue(invoice, 'id'),
          rowValue(invoice, 'invoice_number', 'invoiceNumber'),
          rowValue(invoice, 'project_number', 'projectNumber'),
          rowValue(invoice, 'project_name', 'projectName'),
          invoiceProjectIdentity(invoice),
          rowValue(invoice, 'client_code', 'clientCode'),
          rowValue(invoice, 'client_number', 'clientNumber'),
          rowValue(invoice, 'client_name', 'clientName'),
          rowValue(invoice, 'cost_center_code', 'costCenterCode'),
          rowValue(invoice, 'stream_type', 'streamType'),
          rowValue(invoice, 'currency'),
          rowValue(invoice, 'state'),
          rowValue(invoice, 'period_start', 'periodStart'),
          rowValue(invoice, 'period_end', 'periodEnd'),
        ]
          .join(' ')
          .toLowerCase()
          .includes(normalizedSearch);
      return matchesProject && matchesSearch;
    });
  });

  // R2 (plan 04 section 13.3): cancelled invoices are hidden until "Show cancelled" is on.
  let showCancelled = $state(false);
  const visibleInvoices = $derived(
    withoutCancelled(
      summaryInvoices.filter(
        (invoice) => stageFilter === 'all' || invoiceInStage(invoice, stageFilter),
      ),
      showCancelled,
      selectedInvoiceId,
    ),
  );
  let openSendInvoiceId = $state('');

  const selectedInvoice = $derived(
    invoices.find((invoice) => rowValue(invoice, 'id') === selectedInvoiceId),
  );
  let reviewedInvoiceHashId = '';
  $effect(() => {
    const requested = $page.url.searchParams.get('invoice');
    if (
      !requested ||
      requested !== selectedInvoiceId ||
      !selectedInvoice ||
      !['#invoice-collections', '#invoice-profit'].includes($page.url.hash) ||
      reviewedInvoiceHashId === requested + $page.url.hash
    )
      return;
    const target = $page.url.hash.slice(1);
    reviewedInvoiceHashId = requested + $page.url.hash;
    if (target === 'invoice-profit' && showInvoiceFinance) invoiceCalculationOpen = requested;
    void tick().then(() =>
      requestAnimationFrame(() => {
        const heading = document.getElementById(target);
        heading?.scrollIntoView({ block: 'start', inline: 'nearest' });
        heading?.focus({ preventScroll: true });
      }),
    );
  });
  const billingProblemByForm = $derived.by(() => {
    if (!billingProblem) return false;
    if (
      streamEditorRuleId &&
      ['updateBillingRule', 'archiveBillingRule', 'closePeriod'].includes(
        billingFailureOperation,
      ) &&
      billingFailureValues.billingRuleId === streamEditorRuleId
    )
      return true;
    if (invoiceWizardOpen && billingFailureOperation === 'createDraft') return true;
    if (selectedInvoice && invoiceFailureId === selectedInvoiceId) return true;
    if (
      (paymentDraft?.invoiceId && paymentDraft.invoiceId === selectedInvoiceId) ||
      (reversalDraft?.paymentId && reversalInvoiceId && reversalInvoiceId === selectedInvoiceId)
    )
      return true;
    if (workspace === 'setup' && canManageBilling) {
      if (billingFailureOperation === 'createBillingRule' && setupAction === 'stream') return true;
      if (billingFailureOperation === 'createTaxProfile' && setupAction === 'tax') return true;
      if (
        canManageIssuerAndNumbering &&
        ((billingFailureOperation === 'createLegalEntity' && setupAction === 'entity') ||
          (billingFailureOperation === 'createInvoiceNumberPolicy' && setupAction === 'numbering'))
      )
        return true;
      if (
        canManageIssuerAndNumbering &&
        ['updateLegalEntity', 'archiveLegalEntity'].includes(billingFailureOperation) &&
        (data.legalEntities ?? []).some(
          (entity) => rowValue(entity, 'id') === billingFailureValues.legalEntityId,
        )
      )
        return true;
      if (taxProfileFailure) return true;
      if (
        billingFailureOperation === 'updateIssuerDocumentSettings' &&
        (data.legalEntities ?? []).some(
          (entity) => rowValue(entity, 'id') === billingFailureValues.legalEntityId,
        )
      )
        return true;
    }
    return (
      workspace === 'streams' &&
      canManageBilling &&
      ['updateBillingRule', 'archiveBillingRule', 'closePeriod'].includes(
        billingFailureOperation,
      ) &&
      billingRules.some(
        (rule) =>
          rowValue(rule, 'id') === billingFailureValues.billingRuleId &&
          rule.browser_status === 'active',
      )
    );
  });

  const invoiceCardRows = $derived.by((): TableCardRow[] =>
    invoicePage.map((invoice) => {
      const id = rowValue(invoice, 'id');
      const secondaryActions: TableCardAction[] = [];
      const documentHref = `${base}/app/billing/invoices/${encodeURIComponent(id)}?lang=${locale}`;
      secondaryActions.push({href: documentHref + '#invoice-calculation', label: invoiceActionsText(locale, 'invoiceCalculation')});
      if (ledgerForInvoice(id) && ['issued','sent','partially_paid','overdue','paid'].includes(invoiceState(invoice)))
        secondaryActions.push({href: documentHref + '#invoice-balance', label: invoiceActionsText(locale, 'balanceCalculation')});
      if (showInvoiceFinance && invoiceFinance(id).kind !== 'none')
        secondaryActions.push({href: `${base}/app/billing?view=invoices&invoice=${encodeURIComponent(id)}&lang=${locale}#invoice-profit`, label: moneyText(locale, 'seeCalc')});
      const projectHref = invoiceProjectHref(invoice);
      if (projectHref) {
        secondaryActions.push({
          href: projectHref,
          label: journeyText(locale, 'openProject'),
          ariaLabel: `${journeyText(locale, 'openProject')}: ${invoiceProjectIdentity(invoice) || invoiceTitle(invoice)}`,
        });
      }
      if (!hasDraftPreview(invoice) && invoicePdfStatus(invoice) === 'ready') {
        secondaryActions.push({
          href: `${base}/app/api/invoices/${encodeURIComponent(id)}/pdf`,
          label: journeyText(locale, 'downloadReadyPdf'),
          ariaLabel: `${journeyText(locale, 'downloadReadyPdf')}: ${invoiceTitle(invoice)}`,
        });
      }
      return {
        id,
        href: `${base}/app/billing/invoices/${encodeURIComponent(id)}?lang=${locale}`,
        linkLabel: journeyText(locale, 'openInvoice'),
        linkAriaLabel: `${journeyText(locale, 'openInvoice')}: ${invoiceTitle(invoice)} · ${invoiceProjectIdentity(invoice)} · ${invoiceServicePeriod(invoice)} · ${id.slice(-8)}`,
        cells: [
          {
            label: translate('Invoice'),
            value: invoiceTitle(invoice),
          },
          {
            label: translate('Client'),
            value: invoiceClientName(invoice),
          },
          {
            label: translate('Project'),
            value: invoiceProjectLine(invoice),
          },
          {
            label: journeyText(locale, 'servicePeriod'),
            value: invoiceServicePeriod(invoice),
          },
          {
            label: translate('Total'),
            value: invoiceTotal(invoice),
          },
          ...(!showInvoiceFinance || invoiceFinance(id).kind === 'none'
            ? []
            : [
                {
                  // Below 768 the three columns are one line: "Profit 1,545.00 EUR · 42.0%".
                  label: moneyText(locale, 'profit'),
                  value: invoiceProfitShort(id, invoiceFinanceCurrency(invoice)),
                },
              ]),
          {
            label: translate('Status'),
            value: invoiceStatusText(invoice),
          },
          {
            label: quickInvoiceText(locale, 'due'),
            value: invoiceDue(invoice),
          },
        ],
        secondaryActions,
      };
    }),
  );

  function stageLabel(stage: BillingStage): string {
    switch (stage) {
      case 'wip':
        return translate('WIP / Ready');
      case 'drafts':
        return journeyText(locale, 'draftsAwaitingIssue');
      case 'outstanding':
        return translate('Outstanding');
      case 'overdue':
        return translate('Overdue');
      case 'credits':
        return translate('Credit balances');
      case 'paid':
        return translate('Paid');
      default:
        return translate('All invoices');
    }
  }

  function statusVariant(value: unknown): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
    switch (String(value ?? '').toLowerCase()) {
      case 'paid':
        return 'success';
      case 'issued':
      case 'sent':
      case 'partially_paid':
      case 'approved':
        return 'info';
      case 'overdue':
        return 'danger';
      case 'draft':
        return 'neutral';
      case 'wip':
      case 'ready':
        return 'warning';
      case 'void':
      case 'voided':
        return 'danger';
      case 'credited':
      case 'credit_note':
      case 'credit':
        return 'warning';
      default:
        return 'neutral';
    }
  }

  function dateValue(value: unknown): string {
    const raw = String(value ?? '').trim();
    if (!raw) return '—';
    return raw.replace('T', ' ').slice(0, 16);
  }

  function isoDateAttr(value: unknown): string {
    const raw = String(value ?? '').trim();
    return raw ? raw.slice(0, 10) : '';
  }

  function openInvoice(invoice: Row): void {
    selectedInvoiceIntent = rowValue(invoice, 'id');
    selectedInvoiceIntentProblemId = billingProblem?.correlationId ?? '';
  }

  function closeInvoice(): void {
    selectedInvoiceIntent = '';
    selectedInvoiceIntentProblemId = billingProblem?.correlationId ?? '';
  }

  function jumpInvoiceSection(id: string): void {
    const target = document.getElementById(id);
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  }

  function chooseWizardRule(ruleId: string): void {
    wizardRuleId = ruleId;
    const rule = billingRules.find((candidate) => rowValue(candidate, 'id') === ruleId);
    const period = rule ? streamDraftPeriod(rule) : { start: '', end: '' };
    wizardPeriodStart = period.start;
    wizardPeriodEnd = period.end;
    wizardPeriodAlignment = null;
    wizardReadiness = null;
    wizardReadinessError = '';
    wizardReadinessRemedy = '';
    wizardReadinessReference = '';
  }

  function resetWizardReadiness(): void {
    cancelWizardReadiness();
    wizardPeriodAlignment = null;
    wizardReadiness = null;
    wizardReadinessError = '';
    wizardReadinessRemedy = '';
    wizardReadinessReference = '';
  }

  async function checkWizardPeriod(preserveSelectedDates = false): Promise<void> {
    resetWizardReadiness();
    if (!wizardRuleId || !wizardPeriodStart || !wizardPeriodEnd) {
      wizardReadinessError = translate('Select a billing stream and valid period first.');
      wizardReadinessRemedy = 'review_selected_period';
      return;
    }
    const selected = { start: wizardPeriodStart, end: wizardPeriodEnd };
    const compatible = wizardRule
      ? compatibleBillingPeriod(streamPeriodConfiguration(wizardRule), selected)
      : null;
    if (
      !preserveSelectedDates &&
      compatible &&
      (compatible.start !== selected.start || compatible.end !== selected.end)
    ) {
      wizardPeriodAlignment = selected;
      wizardPeriodStart = compatible.start;
      wizardPeriodEnd = compatible.end;
    }
    wizardReadinessLoading = true;
    const controller = new AbortController();
    wizardReadinessController = controller;
    const scope = {
      billingRuleId: wizardRuleId,
      periodStart: wizardPeriodStart,
      periodEnd: wizardPeriodEnd,
    };
    const currentRequest = () =>
      !wizardReadinessDisposed &&
      !controller.signal.aborted &&
      wizardReadinessController === controller &&
      wizardRuleId === scope.billingRuleId &&
      wizardPeriodStart === scope.periodStart &&
      wizardPeriodEnd === scope.periodEnd;
    try {
      const query = new URLSearchParams(scope);
      const response = await fetch(`${base}/app/api/billing/readiness?${query.toString()}`, {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      if (!currentRequest()) return;
      if (!response.ok) {
        const problem = (await response.json().catch(() => null)) as Partial<ProblemData> | null;
        if (!currentRequest()) return;
        wizardReadinessError = translate(
          problem?.messageKey ?? 'problem.billing.readinessUnavailable',
        );
        wizardReadinessRemedy = problem?.remedies?.[0]?.id ?? 'retry_readiness';
        wizardReadinessReference = problem?.correlationId ?? '';
        if (problem?.code === 'BILLING_READINESS_AMBIGUOUS_CLIENT_RATE') {
          requestGuidedRecovery({
            problem: {
              code: problem.code,
              messageKey: problem.messageKey ?? 'problem.billing.readinessAmbiguousClientRate',
              params: problem.params ?? {},
              fieldErrors: {},
              remedies: [],
              correlationId: problem.correlationId ?? '',
            },
            links: [
              {
                label: translate('billing.readiness.configureSaleRate'),
                href: readinessActionHref([{ code: 'ambiguous_client_rate' }]),
              },
            ],
          });
        }
        return;
      }
      const preview = (await response.json()) as BillingReadinessPreview;
      if (!currentRequest()) return;
      wizardReadiness = preview;
      if (wizardReadiness.state === 'incomplete' && wizardReadiness.reasons.length) {
        const recovery = wizardReadinessRecovery();
        if (recovery) requestGuidedRecovery(recovery);
      }
    } catch {
      if (!currentRequest()) return;
      wizardReadinessError = translate('problem.billing.readinessUnavailable');
      wizardReadinessRemedy = 'retry_readiness';
    } finally {
      if (wizardReadinessController === controller) {
        wizardReadinessController = null;
        wizardReadinessLoading = false;
      }
    }
  }

  useAssistantSurfaceRequest({
    url: () => $page.url,
    surfaces: ['invoice-create'],
    activate: () => {
      if (
        !canManageBilling ||
        invoiceWizardOpen ||
        quickInvoiceOpen ||
        selectedInvoiceIntent ||
        billingProblem
      )
        return;
      openQuickInvoice();
    },
    deactivate: () => {
      if (!billingProblem) invoiceWizardOpen = false;
      quickInvoiceOpen = false;
    },
  });

  /** The default path: one screen with project, dates and the exact amount. */
  let quickInvoiceOpen = $state(false);
  function openQuickInvoice(): void {
    clearInvoiceSetupWarning();
    quickInvoiceOpen = true;
  }
  /** "Create replacement invoice" on a void invoice opens New invoice with its scope. */
  const quickInvoicePrefill = (() => {
    const params = $page.url.searchParams;
    if (params.get('newInvoice') !== '1') return null;
    const date = (value: string | null) => (value && /^\d{4}-\d{2}-\d{2}$/u.test(value) ? value : '');
    return {
      periodStart: date(params.get('periodStart')),
      periodEnd: date(params.get('periodEnd')),
      billingRuleId: params.get('billingRuleId')?.trim() ?? '',
      replacement: Boolean(params.get('replaces')),
      replacesInvoiceId: /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/u.test(params.get('replaces') ?? '')
        ? String(params.get('replaces'))
        : '',
      // R3: "Cancel and make a new one" carries the office and the recipients (plan 04 13.3).
      officeId: /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/u.test(params.get('office') ?? '')
        ? String(params.get('office'))
        : '',
      recipients: params.has('to') || params.has('cc') ? {
        to: (params.get('to') ?? '').split(',').map((item) => item.trim()).filter(Boolean).slice(0, 5),
        cc: (params.get('cc') ?? '').split(',').map((item) => item.trim()).filter(Boolean).slice(0, 5),
      } : null,
    };
  })();

  let invalidReadySelection = $state(false);
  let projectHourSelection = $state<Array<{ id: string; version: number }>>([]);
  onMount(() => {
    if (!canManageBilling) return;
    if ($page.url.searchParams.get('mode') === 'selected-sources') {
      const selection = readReadyComposerSelection($page.url, window.location.hash);
      const matchingRule = selection && activeWizardRules.some(rule =>
        rowValue(rule, 'id') === selection.billingRuleId &&
        rowValue(rule, 'project_id', 'projectId') === selection.projectId &&
        rowValue(rule, 'currency') === selection.currency &&
        ['labor','expense','milestone'].includes(rowValue(rule, 'stream_type', 'streamType')));
      if (!selection || !matchingRule) {
        invalidReadySelection = true;
        return;
      }
      startInvoiceWizard(false, selection, [], selection);
    } else if ($page.url.searchParams.get('mode') === 'selected-hours') {
      const encoded = new URLSearchParams(window.location.hash.slice(1)).get('hours') ?? '';
      const entries = encoded.split(',');
      if (!entries.length || entries.length > 1000) return;
      const refs = entries.map(entry => /^([a-zA-Z0-9_-]{1,200}):([1-9]\d{0,8})$/u.exec(entry));
      if (refs.some(ref => !ref)) return;
      startInvoiceWizard(false, undefined, refs.map(ref => ({ id: ref![1]!, version: Number.parseInt(ref![2]!, 10) })));
    } else if (quickInvoicePrefill) openQuickInvoice();
  });
  /** Advanced: the record-by-record composer, pre-set to the quick screen's scope. */
  function openAdvancedComposer(scope: AdvancedScope): void {
    quickInvoiceOpen = false;
    startInvoiceWizard(false, scope);
  }

  function adoptRecordComposerScope(scope: InvoiceComposerScope): void {
    if (!scope.billingRuleId) return;
    const changed =
      wizardRuleId !== scope.billingRuleId ||
      wizardPeriodStart !== scope.periodStart ||
      wizardPeriodEnd !== scope.periodEnd;
    wizardRuleId = scope.billingRuleId;
    wizardPeriodStart = scope.periodStart;
    wizardPeriodEnd = scope.periodEnd;
    if (changed) resetWizardReadiness();
  }

  function handleRecordComposerScope(scope: InvoiceComposerScope): void {
    if (invoiceCreationMode !== 'records') return;
    adoptRecordComposerScope(scope);
  }

  function updateRecordComposerState(state: {
    canSwitchMode: boolean;
    hasUnresolvedOperation: boolean;
    safeToLeave: boolean;
    scope: InvoiceComposerScope;
  }): void {
    recordComposerModeLocked = !state.canSwitchMode;
    recordComposerHasUnresolvedOperation = state.hasUnresolvedOperation;
    recordComposerSafeToLeave = state.safeToLeave;
    if (
      !state.hasUnresolvedOperation ||
      !state.scope.billingRuleId ||
      invoiceCreationMode === 'records'
    )
      return;
    const restoredRule = activeWizardRules.find(
      (candidate) => rowValue(candidate, 'id') === state.scope.billingRuleId,
    );
    if (!restoredRule) return;
    invoiceScopeProjectId = rowValue(restoredRule, 'project_id', 'projectId');
    wizardRuleId = state.scope.billingRuleId;
    wizardPeriodStart = state.scope.periodStart;
    wizardPeriodEnd = state.scope.periodEnd;
    invoiceCreationMode = 'records';
    invoiceWizardStep = 1;
  }

  async function switchInvoiceCreationMode(next: InvoiceCreationMode): Promise<void> {
    if (readySelection || next === invoiceCreationMode || recordComposerModeLocked) return;
    const composer = recordComposer;
    if (!composer?.canSwitchMode()) return;
    if (next === 'whole_period') {
      if (recordModeAvailable) {
        const scope = composer.getScope();
        if (!scope.billingRuleId) return;
        adoptRecordComposerScope(scope);
      } else if (!wizardRuleId) {
        return;
      }
      invoiceCreationMode = 'whole_period';
      invoiceWizardStep = 1;
      return;
    }
    if (!recordModeAvailable || !wizardRuleId) return;
    const applied = await composer.setScope({
      billingRuleId: wizardRuleId,
      periodStart: wizardPeriodStart,
      periodEnd: wizardPeriodEnd,
    });
    if (!applied) return;
    invoiceCreationMode = 'records';
    invoiceWizardStep = 1;
  }

  function openInvoiceForRule(ruleId: string, mode: InvoiceCreationMode = 'records'): void {
    readySelection = null;
    projectHourSelection = [];
    const selectedRule = activeWizardRules.find(
      (candidate) => rowValue(candidate, 'id') === ruleId,
    );
    if (!selectedRule) return;
    invoiceScopeProjectId = rowValue(selectedRule, 'project_id', 'projectId');
    cancelWizardReadiness();
    clearInvoiceSetupWarning();
    chooseWizardRule(ruleId);
    const effectiveMode = ['labor', 'expense','milestone'].includes(
      rowValue(selectedRule, 'stream_type', 'streamType'),
    )
      ? mode
      : 'whole_period';
    invoiceCreationMode = effectiveMode;
    invoiceWizardStep = 1;
    invoiceWizardOpen = true;
  }

  function openBillingStreamEditor(
    ruleId: string,
    returnToInvoice = false,
    focusAction: 'settings' | 'archive' | 'close' = 'settings',
  ): void {
    if (returnToInvoice && invoiceCreationMode === 'records' && !recordComposer?.canSwitchMode()) {
      streamEditorAnnouncement = timeReadinessText(
        'Finish the current invoice operation before editing this stream.',
        'Termina la operación de factura actual antes de editar este flujo.',
        'Conclua a operação atual da fatura antes de editar este fluxo.',
      );
      return;
    }
    const selectedRule = billingRules.find((candidate) => rowValue(candidate, 'id') === ruleId);
    if (!selectedRule || selectedRule.browser_status !== 'active') return;
    streamEditorRuleId = ruleId;
    streamEditorReturnsToInvoice = returnToInvoice;
    streamEditorFocusAction = focusAction;
    streamEditorReturnFocusId =
      returnToInvoice && document.activeElement instanceof HTMLElement
        ? document.activeElement.id
        : '';
    streamEditorDirty = false;
    streamEditorFallbackError = '';
    streamEditorAnnouncement = '';
    if (!returnToInvoice) invoiceWizardOpen = false;
    void tick().then(() => {
      const focusTarget =
        focusAction === 'archive'
          ? document.getElementById('billing-stream-archive')
          : focusAction === 'close'
            ? document.getElementById('billing-stream-close')
            : document.getElementById('billing-stream-editor-heading');
      focusTarget?.focus({ preventScroll: true });
      focusTarget?.scrollIntoView({ block: 'nearest' });
    });
  }

  async function leaveBillingStreamEditor(
    confirmDiscard = true,
    completingSave = false,
  ): Promise<void> {
    if (!streamEditorRuleId || (streamEditorSaving && !completingSave)) return;
    if (
      confirmDiscard &&
      streamEditorDirty &&
      !window.confirm(
        translate('Discard your unsaved changes? Your entered information will be lost.'),
      )
    )
      return;
    const ruleId = streamEditorRuleId;
    const returnToInvoice = streamEditorReturnsToInvoice;
    streamEditorRuleId = '';
    streamEditorReturnsToInvoice = false;
    streamEditorFocusAction = 'settings';
    streamEditorDirty = false;
    streamEditorFallbackError = '';
    if (streamFocusId === ruleId) {
      const url = new URL(location.href);
      url.searchParams.delete('focus');
      replaceState(url, $page.state);
    }
    await tick();
    if (returnToInvoice)
      (
        (streamEditorReturnFocusId && document.getElementById(streamEditorReturnFocusId)) ||
        document.getElementById(`invoice-edit-stream-${ruleId}`) ||
        document.getElementById('invoice-wizard-heading-2')
      )?.focus({ preventScroll: true });
  }

  function streamEditorSavedMessage(result?: {
    invalidatedCount: number;
    preservedCount: number | null;
    previewRefreshed: boolean;
    revalidationFailed?: boolean;
    readinessFailed?: boolean;
  }): string {
    const noInvoice = timeReadinessText(
      'No invoice draft was created or issued.',
      'No se creó ni se emitió ninguna factura.',
      'Nenhum rascunho de fatura foi criado ou emitido.',
    );
    if (!streamEditorReturnsToInvoice)
      return `${timeReadinessText('Billing stream settings saved.', 'Se guardaron los ajustes del flujo de facturación.', 'As configurações do fluxo de faturamento foram salvas.')} ${noInvoice}`;
    if (result?.revalidationFailed)
      return timeReadinessText(
        'Stream settings saved. No invoice draft was created or issued. The selected dates and source selection were kept, but revalidation could not be confirmed. Check the period and selected records before saving.',
        'Se guardaron los ajustes del flujo. No se creó ni se emitió ninguna factura. Se conservaron las fechas y los registros seleccionados, pero no se pudo confirmar la revalidación. Comprueba el período y los registros antes de guardar.',
        'As configurações do fluxo foram salvas. Nenhum rascunho foi criado ou emitido. As datas e os registros selecionados foram mantidos, mas não foi possível confirmar a revalidação. Confira o período e os registros antes de salvar.',
      );
    if (result?.invalidatedCount) {
      const count = result.invalidatedCount;
      const status = result.readinessFailed
        ? timeReadinessText(
            'Period readiness could not be refreshed; review the dates and records before saving.',
            'No se pudo actualizar la preparación del período; revisa las fechas y los registros antes de guardar.',
            'Não foi possível atualizar a prontidão do período; confira as datas e os registros antes de salvar.',
          )
        : result.preservedCount === 0 && !result.previewRefreshed
          ? timeReadinessText(
              'No source records are selected, so no record preview was needed; period readiness was refreshed.',
              'No hay registros seleccionados, así que no se necesitaba una vista previa; se actualizó la preparación del período.',
              'Nenhum registro está selecionado, então não era necessária uma prévia; a prontidão do período foi atualizada.',
            )
          : !result.previewRefreshed
            ? timeReadinessText(
                'The current record preview could not be refreshed; review the selected dates and records before saving.',
                'No se pudo actualizar la vista previa de registros; revisa las fechas y los registros seleccionados antes de guardar.',
                'Não foi possível atualizar a prévia de registros; confira as datas e os registros selecionados antes de salvar.',
              )
            : timeReadinessText(
                'Readiness and preview were refreshed.',
                'Se actualizaron la preparación y la vista previa.',
                'A prontidão e a prévia foram atualizadas.',
              );
      return timeReadinessText(
        `Stream settings saved. No invoice draft was created or issued. ${count} selected source ${count === 1 ? 'record is' : 'records are'} no longer eligible and ${count === 1 ? 'was' : 'were'} removed. ${status}`,
        `Se guardaron los ajustes del flujo. No se creó ni se emitió ninguna factura. Se quitaron ${count} ${count === 1 ? 'registro seleccionado que ya no es elegible' : 'registros seleccionados que ya no son elegibles'}. ${status}`,
        `As configurações do fluxo foram salvas. Nenhum rascunho foi criado ou emitido. ${count} ${count === 1 ? 'registro selecionado deixou' : 'registros selecionados deixaram'} de ser elegível e ${count === 1 ? 'foi removido' : 'foram removidos'}. ${status}`,
      );
    }
    if (result?.readinessFailed)
      return timeReadinessText(
        'Stream settings saved. No invoice draft was created or issued. Period readiness could not be refreshed; review the dates and records before saving.',
        'Se guardaron los ajustes del flujo. No se creó ni se emitió ninguna factura. No se pudo actualizar la preparación del período; revisa las fechas y los registros antes de guardar.',
        'As configurações do fluxo foram salvas. Nenhum rascunho foi criado ou emitido. Não foi possível atualizar a prontidão do período; revise as datas e os registros antes de salvar.',
      );
    if (result?.preservedCount === 0 && !result.previewRefreshed)
      return timeReadinessText(
        'Stream settings saved. No invoice draft was created or issued. No source records are selected, so no record preview was needed; period readiness was refreshed.',
        'Se guardaron los ajustes del flujo. No se creó ni se emitió ninguna factura. No hay registros seleccionados, así que no se necesitaba una vista previa de registros; se actualizó la preparación del período.',
        'As configurações do fluxo foram salvas. Nenhum rascunho foi criado ou emitido. Nenhum registro está selecionado, então não era necessária uma prévia de registros; a prontidão do período foi atualizada.',
      );
    if (!result?.previewRefreshed)
      return timeReadinessText(
        'Stream settings saved. No invoice draft was created or issued, but the current readiness or preview could not be refreshed. Review the selected dates and records before saving.',
        'Se guardaron los ajustes del flujo. No se creó ni se emitió ninguna factura, pero no se pudo actualizar la preparación o la vista previa. Revisa las fechas y los registros antes de guardar.',
        'As configurações do fluxo foram salvas. Nenhum rascunho foi criado ou emitido, mas não foi possível atualizar a prontidão ou a prévia. Revise as datas e os registros antes de salvar.',
      );
    return timeReadinessText(
      result?.preservedCount === null
        ? 'Stream settings saved. No invoice draft was created or issued. The same project and dates were kept; whole-period readiness was refreshed.'
        : 'Stream settings saved. No invoice draft was created or issued. The same project, dates, and selected records were kept; readiness and preview were refreshed.',
      result?.preservedCount === null
        ? 'Se guardaron los ajustes del flujo. No se creó ni se emitió ninguna factura. Se conservaron el proyecto y las fechas; se actualizó la preparación del período completo.'
        : 'Se guardaron los ajustes del flujo. No se creó ni se emitió ninguna factura. Se conservaron el proyecto, las fechas y los registros seleccionados; se actualizaron la preparación y la vista previa.',
      result?.preservedCount === null
        ? 'As configurações do fluxo foram salvas. Nenhum rascunho foi criado ou emitido. O mesmo projeto e as datas foram mantidos; a prontidão do período completo foi atualizada.'
        : 'As configurações do fluxo foram salvas. Nenhum rascunho foi criado ou emitido. O mesmo projeto, as datas e os registros selecionados foram mantidos; a prontidão e a prévia foram atualizadas.',
    );
  }

  async function finishBillingStreamSave(): Promise<void> {
    streamEditorDirty = false;
    streamEditorFallbackError = '';
    if (!streamEditorReturnsToInvoice) {
      streamEditorAnnouncement = streamEditorSavedMessage();
      return;
    }

    resetWizardReadiness();

    let invalidatedCount = 0;
    let preservedCount: number | null = null;
    let previewRefreshed = true;
    let revalidationFailed = false;
    let readinessFailed = false;
    try {
      if (invoiceCreationMode === 'records') {
        const composer = recordComposer;
        if (!composer) throw new Error('The invoice composer is not available for revalidation.');
        const result = await composer.revalidateKeepingSelection();
        invalidatedCount = result.invalidatedCount;
        preservedCount = result.preservedCount;
        previewRefreshed = result.previewRefreshed;
      }
    } catch {
      revalidationFailed = true;
      previewRefreshed = false;
    }
    if (!revalidationFailed) {
      await checkWizardPeriod(true);
      readinessFailed = Boolean(wizardReadinessError || !wizardReadiness);
    }
    streamEditorAnnouncement = streamEditorSavedMessage({
      invalidatedCount,
      preservedCount,
      previewRefreshed,
      revalidationFailed,
      readinessFailed,
    });
    await leaveBillingStreamEditor(false, true);
  }

  async function finishBillingLifecycleAction(operation: 'archive' | 'close'): Promise<void> {
    streamEditorDirty = false;
    streamEditorFallbackError = '';
    if (operation === 'archive') {
      const ruleId = streamEditorRuleId;
      streamEditorRuleId = '';
      streamEditorReturnsToInvoice = false;
      await invalidateAll();
      streamEditorAnnouncement = timeReadinessText(
        'Billing stream archived. Existing invoice history remains unchanged.',
        'Flujo de facturación archivado. El historial de facturas existente no cambia.',
        'Fluxo de faturamento arquivado. O histórico de faturas existente permanece inalterado.',
      );
      await tick();
      document.querySelector<HTMLElement>(`[data-billing-rule="${CSS.escape(ruleId)}"]`)?.focus();
      return;
    }
    streamEditorAnnouncement = timeReadinessText(
      'The selected period was closed. No invoice was created or issued.',
      'El período seleccionado se cerró. No se creó ni se emitió ninguna factura.',
      'O período selecionado foi fechado. Nenhuma fatura foi criada ou emitida.',
    );
    await invalidateAll();
  }

  async function showNewEffectiveDatedConditions(): Promise<void> {
    const projectId = streamEditorProjectId;
    await leaveBillingStreamEditor();
    if (streamEditorRuleId) return;
    if (projectId && setupProjectId !== projectId) applySetupProjectDefaults(projectId);
    await showSetupAction('stream');
  }

  $effect(() => {
    if (
      !streamFocusId ||
      !canManageBilling ||
      streamEditorRuleId ||
      invoiceWizardOpen ||
      !billingRules.some(
        (rule) => rowValue(rule, 'id') === streamFocusId && rule.browser_status === 'active',
      )
    )
      return;
    openBillingStreamEditor(streamFocusId);
  });

  function openNewBillingStream(): void {
    if (projectFilter && setupProjectId !== projectFilter) applySetupProjectDefaults(projectFilter);
    void showSetupAction('stream');
  }

  function startInvoiceWizard(departureConfirmed = false, scope?: AdvancedScope, hourRefs: typeof projectHourSelection = [], ready: ReadyComposerSelection | null = null): void {
    recordComposerSafeToLeave = false;
    readySelection = ready;
    invalidReadySelection = false;
    projectHourSelection = hourRefs;
    const scopeProjectId = scope?.projectId ?? projectFilter;
    invoiceScopeProjectId = scopeProjectId;
    const hourHandoff = projectHourSelection.length > 0;
    const availableRules = hourHandoff ? activeWizardRules.filter(rule => rowValue(rule, 'stream_type', 'streamType') === 'labor') : activeWizardRules;
    const eligibleRules = scopeProjectId
      ? availableRules.filter(rule => rowValue(rule, 'project_id', 'projectId') === scopeProjectId)
      : availableRules;
    if (eligibleRules.length === 0) {
      invoiceSetupSelectedProject = availableProjects.some(
        (project) => rowValue(project, 'id') === projectFilter,
      );
      if (invoiceSetupSelectedProject && setupProjectId !== projectFilter)
        applySetupProjectDefaults(projectFilter);
      invoiceSetupTargetProjectId = invoiceSetupSelectedProject ? projectFilter : null;
      invoiceSetupRequired = true;
      void showSetupAction('stream', true, departureConfirmed);
      return;
    }
    clearInvoiceSetupWarning();
    const requestedRule = scope?.billingRuleId ?? $page.url.searchParams.get('billingRuleId');
    const requestedRuleIsEligible = eligibleRules.some(
      (rule) => rowValue(rule, 'id') === requestedRule,
    );
    const from = $page.url.searchParams.get('periodStart') ?? '';
    const to = $page.url.searchParams.get('periodEnd') ?? '';
    const covering = hourHandoff ? eligibleRules.filter(rule =>
      rowValue(rule, 'effective_from', 'effectiveFrom') <= from &&
      (!rowValue(rule, 'effective_to', 'effectiveTo') || rowValue(rule, 'effective_to', 'effectiveTo') >= to),
    ).sort((a, b) => rowValue(b, 'effective_from', 'effectiveFrom').localeCompare(rowValue(a, 'effective_from', 'effectiveFrom'))) : [];
    const selectedRuleId = requestedRuleIsEligible ? requestedRule! : rowValue(covering[0] ?? eligibleRules[0], 'id');
    chooseWizardRule(selectedRuleId);
    const selectedRule = eligibleRules.find((rule) => rowValue(rule, 'id') === selectedRuleId);
    const selectedRuleSupportsRecords = (scope && rowValue(selectedRule, 'stream_type', 'streamType') === 'milestone') || ['labor', 'expense'].includes(
      rowValue(selectedRule, 'stream_type', 'streamType'),
    );
    const requestedMode = !scope && $page.url.searchParams.get('mode') === 'whole-period';
    invoiceCreationMode =
      requestedMode || !selectedRuleSupportsRecords ? 'whole_period' : 'records';
    invoiceWizardStep = 1;
    const requestedStart = scope?.periodStart ?? $page.url.searchParams.get('periodStart');
    const requestedEnd = scope?.periodEnd ?? $page.url.searchParams.get('periodEnd');
    if (
      requestedStart &&
      requestedEnd &&
      /^\d{4}-\d{2}-\d{2}$/.test(requestedStart) &&
      /^\d{4}-\d{2}-\d{2}$/.test(requestedEnd) &&
      requestedStart <= requestedEnd
    ) {
      wizardPeriodStart = requestedStart;
      wizardPeriodEnd = requestedEnd;
    }
    invoiceWizardOpen = true;
  }

  function openInvoiceFromCard(event: MouseEvent): void {
    if ((event.target as HTMLElement | null)?.closest('a, button, [data-card-secondary-actions]'))
      return;
    const article = (event.target as HTMLElement | null)?.closest('[data-row]');
    if (!(article instanceof HTMLElement)) return;
    const id = article.getAttribute('data-row') ?? '';
    const invoice = visibleInvoices.find((row) => rowValue(row, 'id') === id);
    if (!invoice) return;
    event.preventDefault();
    openInvoice(invoice);
  }

  function percentToBps(raw: string): string | null {
    const value = raw.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(value)) return null;
    const [whole, fraction = ''] = value.split('.');
    const paddedFraction = `${fraction}00`.slice(0, 2);
    const digits = `${whole}${paddedFraction}`.replace(/^0+(?=\d)/, '') || '0';
    return BigInt(digits) <= 10_000n ? digits : null;
  }

  function minorToDecimal(value: unknown): string {
    const raw = String(value ?? '').trim();
    if (!/^\d+$/.test(raw)) return '0.00';
    const normalized = raw.replace(/^0+(?=\d)/, '').padStart(3, '0');
    return `${normalized.slice(0, -2)}.${normalized.slice(-2)}`;
  }

  function asIssueBlocker(value: unknown): IssueBlocker | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const source = value as Record<string, unknown>;
    const code = String(source.code ?? '').trim();
    if (!code) return undefined;
    const deepLink = String(source.deepLink ?? source.deep_link ?? '').trim();
    const sourceId = String(source.sourceId ?? source.source_id ?? '').trim();
    return {
      code,
      ...(sourceId ? { sourceId } : {}),
      ...(deepLink ? { deepLink } : {}),
    };
  }

  function blockerFromReasons(value: unknown): IssueBlocker | undefined {
    if (Array.isArray(value)) {
      for (const reason of value) {
        const blocker = asIssueBlocker(reason);
        if (blocker) return blocker;
      }
      return undefined;
    }
    return asIssueBlocker(value);
  }

  const issueBlocker = $derived.by(() => {
    if (!form || billingFailureOperation !== 'issueInvoice') return undefined;
    return blockerFromReasons(form.reasons) ?? asIssueBlocker(form.issueBlocker);
  });

  function invoiceIssueBlocker(invoice: Row): IssueBlocker | undefined {
    const source = invoice as Record<string, unknown>;
    return (
      asIssueBlocker(source.issueBlocker) ??
      asIssueBlocker(source.issue_blocker) ??
      blockerFromReasons(source.issueBlockers ?? source.issue_blockers)
    );
  }

  function blockerHref(blocker: IssueBlocker): string | undefined {
    if (!blocker.deepLink) return undefined;
    return blocker.deepLink.startsWith('/') ? `${base}${blocker.deepLink}` : blocker.deepLink;
  }

  function blockerMessage(blocker: IssueBlocker): string {
    if (blocker.code === 'customer_signoff_required')
      return translate('Customer sign-off is required before this invoice can be issued.');
    return translate('Invoice issue is blocked until billing readiness is complete.');
  }

  function projectLabel(project: Row): string {
    const number = rowValue(project, 'project_number', 'projectNumber');
    const name = rowValue(project, 'name', 'project_name', 'projectName');
    const currency = rowValue(project, 'currency');
    return [number, name, currency ? `(${currency})` : ''].filter(Boolean).join(' — ');
  }

  function invoiceProjectIdentity(invoice: Row): string {
    const projectId = rowValue(invoice, 'project_id', 'projectId');
    const project = (data.projects ?? []).find(
      (candidate) => rowValue(candidate, 'id') === projectId,
    );
    const projectName =
      rowValue(invoice, 'project_name', 'projectName') ||
      rowValue(project, 'name', 'project_name', 'projectName');
    const projectNumber = rowValue(invoice, 'project_number', 'projectNumber');
    const costCenter = rowValue(invoice, 'cost_center_code', 'costCenterCode');
    const poNumber = rowValue(invoice, 'po_number', 'poNumber');
    return [
      [projectNumber, projectName].filter(Boolean).join(' · '),
      costCenter ? `${translate('Cost center')}: ${costCenter}` : '',
      poNumber ? `PO: ${poNumber}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  function projectBillingHref(projectId: string): string {
    return `${base}/app/projects/${encodeURIComponent(projectId)}?tab=billing&billingStep=people&lang=${locale}#project-person-conditions`;
  }

  function invoiceProjectHref(invoice: Row): string | undefined {
    const projectId = rowValue(invoice, 'project_id', 'projectId');
    return projectId &&
      (data.projects ?? []).some((project) => rowValue(project, 'id') === projectId)
      ? projectBillingHref(projectId)
      : undefined;
  }

  function invoiceServicePeriod(invoice: Row): string {
    const start = dateValue(rowValue(invoice, 'period_start', 'periodStart'));
    const end = dateValue(rowValue(invoice, 'period_end', 'periodEnd'));
    if (start === '—' && end === '—') return '—';
    return start === end ? start : `${start} → ${end}`;
  }

  const filterProjectLabel = $derived.by(() => {
    const project = availableProjects.find((row) => rowValue(row, 'id') === projectFilter);
    return project ? projectLabel(project) : '';
  });

  function invoiceProjectLine(invoice: Row): string {
    const projectId = rowValue(invoice, 'project_id', 'projectId');
    const project = (data.projects ?? []).find((row) => rowValue(row, 'id') === projectId);
    return (
      [
        rowValue(invoice, 'project_number', 'projectNumber'),
        rowValue(invoice, 'project_name', 'projectName') ||
          rowValue(project, 'name', 'project_name', 'projectName'),
      ]
        .filter(Boolean)
        .join(' · ') || '—'
    );
  }

  function invoiceClientName(invoice: Row): string {
    return (
      rowValue(invoice, 'client_name', 'clientName') ||
      rowValue(invoice, 'client_code', 'clientCode') ||
      '—'
    );
  }

  function invoiceDue(invoice: Row): string {
    // D15: a credit note is not collected, so it has no due date to show.
    if (isCreditNoteInvoice(invoice)) return '—';
    const raw = rowValue(
      invoice,
      'due_at',
      'dueAt',
      'due_on',
      'dueOn',
      'due_date',
      'dueDate',
      'expected_collection_on',
      'expectedCollectionOn',
    );
    return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : '—';
  }

  function invoiceCurrency(invoice: Row): string {
    return rowValue(invoice, 'currency') || 'USD';
  }

  function invoiceTotal(invoice: Row): string {
    return formatMoney(rowValue(invoice, 'total_minor', 'totalMinor'), invoiceCurrency(invoice));
  }

  function invoiceStatus(invoice: Row): string {
    if (invoiceState(invoice) === 'superseded') return translate('Superseded');
    return (
      controlledValue('status', rowValue(invoice, 'state')) ||
      rowValue(invoice, 'state') ||
      translate('Unknown')
    );
  }

  function invoiceStatusText(invoice: Row): string {
    const status = invoiceStatus(invoice);
    return invoiceState(invoice) === 'paid' ? `✓ ${status}` : status;
  }

  function invoicePdfStatus(invoice: Row): InvoicePdfStatus {
    const status = rowValue(invoice, 'pdf_status', 'pdfStatus').toLowerCase();
    if (status === 'ready') return 'ready';
    if (status === 'failed') return 'failed';
    if (status === 'rendering' || status === 'running' || status === 'processing') return 'running';
    if (status === 'queued' || status === 'pending') return 'queued';
    return 'unavailable';
  }

  function hasDraftPreview(invoice: Row): boolean {
    const number = invoice.invoice_number ?? invoice.invoiceNumber;
    const issuedAt = invoice.issued_at ?? invoice.issuedAt;
    return (
      ['draft', 'approved'].includes(invoiceState(invoice)) &&
      (number === null || number === undefined) &&
      (issuedAt === null || issuedAt === undefined)
    );
  }

  function groupingLabel(mode: string): string {
    const labels: Record<string, string> = {
      summary: 'Summary',
      detail: 'Detail',
      by_worker: 'By worker',
      by_day: 'By day',
      by_category: 'By category',
    };
    return labels[mode] ? translate(labels[mode]) : mode || '—';
  }

  function templateLabel(template: string): string {
    const labels: Record<string, string> = {
      default: 'Default',
      'labor-detailed': 'Labor detailed',
      'labor-summary': 'Labor summary',
      'expenses-detailed': 'Expenses detailed',
      'fixed-milestone': 'Fixed milestone',
    };
    return labels[template] ? translate(labels[template]) : template || '—';
  }

  function streamStatusLabel(state: string): string {
    const labels: Record<string, string> = {
      active: 'Active',
      archived: 'Archived',
      unknown: 'Unknown',
    };
    return translate(labels[state] ?? state);
  }

  function invoiceTitle(invoice: Row): string {
    if (invoiceState(invoice) === 'superseded') {
      const number = rowValue(invoice, 'invoice_number', 'invoiceNumber');
      const project = invoiceProjectIdentity(invoice);
      const period = [
        rowValue(invoice, 'period_start', 'periodStart'),
        rowValue(invoice, 'period_end', 'periodEnd'),
      ]
        .filter(Boolean)
        .join(' – ');
      return [translate('Superseded approved invoice'), number || project, period]
        .filter(Boolean)
        .join(' · ');
    }
    const number = rowValue(invoice, 'invoice_number', 'invoiceNumber');
    if (number) return number;
    // D15 (round 2): an unissued credit note (a negative credit adjustment) is not an invoice.
    const creditDraft =
      rowValue(invoice, 'stream_type', 'streamType') === 'adjustment' &&
      /^-\d+$/u.test(rowValue(invoice, 'total_minor', 'totalMinor'));
    return creditDraft ? quickInvoiceText(locale, 'draftCreditNote') : translate('Draft invoice');
  }

  function paymentLabel(payment: LedgerPayment | undefined): string {
    if (!payment) return translate('Payment');
    const reference = String(payment.reference ?? '').trim();
    if (
      reference &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(reference)
    )
      return `${translate('Payment')} · ${reference}`;
    const received = calendarDateValue(payment.received_at);
    return received && received !== '—'
      ? `${translate('Payment')} · ${received}`
      : translate('Payment');
  }

  function paymentStatus(ledger: BillingLedgerRow | undefined, invoice?: Row): string {
    if (!ledger) return translate('No ledger row');
    const own = controlledValue('status', ledger.paymentStatus) || translate('Unpaid');
    // T60: one vocabulary with the invoice page. An overdue invoice reads "Overdue" here too,
    // with the partial payment as a detail instead of a second, different state.
    const payment = String(ledger.paymentStatus ?? '').toLowerCase();
    if (invoice && invoiceStage(invoice) === 'overdue' && payment !== 'paid' && payment !== 'overdue')
      return payment === 'partially_paid'
        ? `${controlledValue('status', 'overdue')} · ${own}`
        : controlledValue('status', 'overdue');
    return own;
  }

  /** Business dates (issue, collection, payment, reversal) are calendar days: never show the
   * synthetic end-of-day time a date-only entry is stored with (T60). */
  function calendarDateValue(value: unknown): string {
    const raw = String(value ?? '').trim();
    return raw ? raw.slice(0, 10) : '—';
  }

  function lifecycleStage(state: string): 'draft' | 'approved' | 'issued' | 'collected' {
    if (state === 'paid') return 'collected';
    if (['issued', 'sent', 'partially_paid', 'overdue'].includes(state)) return 'issued';
    if (state === 'approved') return 'approved';
    return 'draft';
  }

  function nextStepCopy(state: string, isCreditNote = false): string {
    if (isCreditNote && ['issued', 'sent', 'partially_paid', 'paid', 'overdue'].includes(state))
      return translate(
        'This issued credit is a balance owed to the customer. Review its allocation or refund in the ledger; do not record a customer payment.',
      );
    if (state === 'superseded')
      return translate(
        'This approved version was replaced. Its amounts and lines remain available for review.',
      );
    if (state === 'draft')
      return translate(
        'Approve this draft after Finance has reviewed the lines. The client does not receive it yet.',
      );
    if (state === 'approved')
      return translate(
        'Issue to assign the invoice number, lock the snapshot and generate the client PDF.',
      );
    if (['issued', 'sent', 'partially_paid', 'overdue'].includes(state))
      return translate(
        'Record money received from the client. That is the only path that counts as collected.',
      );
    if (state === 'paid') return translate('Issued invoices are never changed; fix mistakes with a credit note');
    return translate('No lifecycle action available');
  }
  let invoicePage = $state<typeof visibleInvoices>([]);
</script>

<div class="billing-section" data-ui="billing-section">
  <header class="billing-section__context">
    <div>
      <!-- T84: the page title (Invoices) is the only title; no eyebrow or second 'Billing' heading. -->
      <p>
        {quickInvoiceText(locale, canManageBilling ? 'landingIntro' : 'landingIntroReadOnly')}
      </p>
    </div>
    {#if isAuditor}
      <span class="billing-section__read-only" role="status">{translate('Read-only review')}</span>
    {:else if canManageBilling}
      <button
        type="button"
        class="primary-button"
        onclick={openQuickInvoice}
        data-assistant-target="invoice-create">{quickInvoiceText(locale, 'newInvoice')}</button
      >
    {/if}
  </header>
  {#if invalidReadySelection}
    <p role="alert">{timeReadinessText('Reopen the amount breakdown to select current records.', 'Vuelve al desglose del importe para seleccionar registros actuales.', 'Volte à composição do valor para selecionar os registos atuais.')}
      <a href={readyDetailHref(base, locale, { project: projectFilter })}>{readyDetailCopy[locale].link}</a>
    </p>
  {/if}
  {#if billingProblem && !billingProblemByForm}
    <ProblemNotice
      problem={billingProblem}
      kind={billingProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
      remedyLinks={problemRemedyLinks}
    />
  {/if}
  {#if streamEditorAnnouncement && !streamEditorRuleId && !invoiceWizardOpen}
    <p class="billing-section__stream-editor-feedback" role="status" aria-live="polite">
      {streamEditorAnnouncement}
    </p>
  {/if}
  {#if form?.success && String(form.messageKey ?? '').startsWith('action.billing.invoiceDraft') && form.messageParams?.invoiceId}
    <p role="status">
      <a
        class="secondary-button"
        href={`${base}/app/billing/invoices/${encodeURIComponent(String(form.messageParams.invoiceId))}`}
        >{translate('Open invoice')} <DirectionIcon /></a
      >
    </p>
  {:else if form?.success && form.messageKey === 'action.billing.invoiceAlreadyExists' && form.messageParams?.invoiceId}
    <p role="status">
      <a
        class="secondary-button"
        href={`${base}/app/billing/invoices/${encodeURIComponent(String(form.messageParams.invoiceId))}`}
        >{translate('Open existing invoice')} <DirectionIcon /></a
      >
    </p>
  {/if}

  {#if quickInvoiceOpen && canManageBilling && !invoiceWizardOpen && !streamEditorRuleId}
    <ResponsiveSheet
      open={true}
      title={quickInvoiceText(locale, 'newInvoice')}
      closeLabel={translate('Close')}
      size="wide"
      onclose={() => (quickInvoiceOpen = false)}
    >
      <InvoiceQuickCreate
        {locale}
        {translate}
        role={String(data.user?.role ?? '')}
        initialProjectId={projectFilter}
        initialPeriodStart={quickInvoicePrefill?.periodStart ?? ''}
        initialPeriodEnd={quickInvoicePrefill?.periodEnd ?? ''}
        initialBillingRuleId={quickInvoicePrefill?.billingRuleId ?? ''}
        initialStreamType={$page.url.searchParams.get('tab') === 'expenses' ? 'expense' : ''}
        replacement={quickInvoicePrefill?.replacement ?? false}
        replacesInvoiceId={quickInvoicePrefill?.replacesInvoiceId ?? ''}
        initialOfficeId={data.replacementSettings?.office ?? (quickInvoicePrefill?.officeId || 'project')}
        initialRecipients={data.replacementSettings ? data.replacementSettings.recipients : quickInvoicePrefill?.recipients ?? null}
        initialSettings={data.replacementSettings}
        onAdvancedRecords={openAdvancedComposer}
        onStreamSettings={(ruleId) => openBillingStreamEditor(ruleId)}
      />
    </ResponsiveSheet>
  {/if}

  {#if (invoiceWizardOpen || streamEditorRuleId) && canManageBilling}
    <ResponsiveSheet
      open={true}
      title={streamEditorRuleId
        ? timeReadinessText(
            'Billing stream settings',
            'Ajustes del flujo de facturación',
            'Configurações do fluxo de faturamento',
          )
        : translate('Create invoice')}
      description={streamEditorRuleId
        ? streamEditorContext
        : timeReadinessText(
            'Review the details below; all sections stay visible.',
            'Revisa los detalles; todas las secciones siguen visibles.',
            'Revise os detalhes; todas as seções continuam visíveis.',
          )}
      closeLabel={translate('Close')}
      size="wide"
      protectChanges={!streamEditorRuleId && !(invoiceCreationMode === 'records' && recordComposerSafeToLeave)}
      onclose={() => {
        if (streamEditorRuleId) void leaveBillingStreamEditor(true);
        else invoiceWizardOpen = false;
      }}
    >
      {#if streamEditorRule}
        <details
          id={`billing-stream-${streamEditorRuleId}`}
          class="billing-section__rule-editor billing-section__stream-editor-disclosure"
          open
        >
          <summary>{translate('Manage stream')}</summary>
          <section
            class="billing-section__stream-editor-surface"
            aria-labelledby="billing-stream-editor-heading"
            data-billing-stream-editor={streamEditorRuleId}
            data-returns-to-invoice={streamEditorReturnsToInvoice}
          >
            <header class="billing-section__stream-editor-heading">
              <div>
                <h2 id="billing-stream-editor-heading" tabindex="-1">
                  {timeReadinessText(
                    'Edit this billing stream',
                    'Editar este flujo de facturación',
                    'Editar este fluxo de faturamento',
                  )}
                </h2>
                <p>
                  {timeReadinessText(
                    'The saved stream below is the exact client, project, service, cadence and effective date range selected for this invoice.',
                    'El flujo guardado es el cliente, proyecto, servicio, frecuencia y período efectivo exactos seleccionados para esta factura.',
                    'O fluxo salvo é o cliente, projeto, serviço, frequência e período efetivo exatos selecionados para esta fatura.',
                  )}
                </p>
              </div>
              <dl class="billing-section__stream-editor-context">
                <div>
                  <dt>{translate('Client')}</dt>
                  <dd>
                    {rowValue(streamEditorRule, 'client_number', 'clientNumber')} · {rowValue(
                      streamEditorRule,
                      'client_name',
                      'clientName',
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{translate('Project')}</dt>
                  <dd>
                    {rowValue(streamEditorRule, 'project_number', 'projectNumber')} · {rowValue(
                      streamEditorRule,
                      'project_name',
                      'projectName',
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{translate('Stream')}</dt>
                  <dd>
                    {controlledValue(
                      'billingStream',
                      rowValue(streamEditorRule, 'stream_type', 'streamType'),
                    )} · {controlledValue(
                      'billingStream',
                      rowValue(streamEditorRule, 'cadence_type', 'cadenceType'),
                    )} · {rowValue(streamEditorRule, 'currency')}
                  </dd>
                </div>
                <div>
                  <dt>{translate('Effective')}</dt>
                  <dd>
                    {rowValue(streamEditorRule, 'effective_from', 'effectiveFrom')} → {rowValue(
                      streamEditorRule,
                      'effective_to',
                      'effectiveTo',
                    ) || '…'}
                  </dd>
                </div>
              </dl>
            </header>

            {#if streamEditorAnnouncement}
              <p class="billing-section__stream-editor-feedback" role="status" aria-live="polite">
                {streamEditorAnnouncement}
              </p>
            {/if}
            {#if streamEditorFallbackError}
              <p
                class="billing-section__stream-editor-feedback billing-section__stream-editor-feedback--error"
                role="alert"
              >
                {streamEditorFallbackError}
              </p>
            {/if}

            <div class="billing-section__stream-editor-grid">
              <section
                class="billing-section__stream-editor-panel"
                aria-labelledby="billing-stream-settings-heading"
              >
                <h3 id="billing-stream-settings-heading">
                  {timeReadinessText(
                    'Invoice defaults',
                    'Valores predeterminados de factura',
                    'Padrões da fatura',
                  )}
                </h3>
                <p>
                  {timeReadinessText(
                    'These values are saved on this stream and set defaults for future drafts. Issued invoice snapshots and history do not change.',
                    'Estos valores se guardan en este flujo y definen valores iniciales para futuros borradores. Las facturas emitidas y su historial no cambian.',
                    'Estes valores são salvos neste fluxo e definem padrões para futuros rascunhos. As faturas emitidas e seu histórico não mudam.',
                  )}
                </p>
                {#if problemFor('updateBillingRule', 'billingRuleId', streamEditorRuleId) && billingProblem}
                  <ProblemNotice
                    problem={billingProblem}
                    kind="error"
                    remedyLinks={problemRemedyLinks}
                  />
                {/if}
                <form
                  method="POST"
                  action="?/updateBillingRule"
                  class="billing-section__stream-editor-form billing-section__inline-form"
                  data-billing-stream-update-form
                  aria-busy={streamEditorSaving}
                  oninput={() => (streamEditorDirty = true)}
                  onchange={() => (streamEditorDirty = true)}
                  use:recoverBillingForm={recoveryOptions(
                    'updateBillingRule',
                    'billingRuleId',
                    streamEditorRuleId,
                  )}
                  use:enhance={({ cancel }) => {
                    if (streamEditorSaving) {
                      cancel();
                      return;
                    }
                    streamEditorSaving = true;
                    streamEditorFallbackError = '';
                    return async ({ result, update }) => {
                      try {
                        if (result.type !== 'success') streamUpdateFailureNonce += 1;
                        await update({ reset: false });
                        if (result.type === 'success') {
                          await finishBillingStreamSave();
                        } else if (result.type === 'failure') {
                          streamEditorDirty = true;
                          if (!billingProblem)
                            streamEditorFallbackError = String(
                              form?.message ||
                                timeReadinessText(
                                  'Check the billing stream fields before saving.',
                                  'Revisa los campos del flujo antes de guardar.',
                                  'Confira os campos do fluxo antes de salvar.',
                                ),
                            );
                        } else if (result.type === 'error') {
                          streamEditorDirty = true;
                          streamEditorFallbackError =
                            result.error.message ||
                            timeReadinessText(
                              'Could not save billing stream settings. Your entered values remain here.',
                              'No se pudieron guardar los ajustes. Tus datos siguen aquí.',
                              'Não foi possível salvar as configurações. Seus dados continuam aqui.',
                            );
                        }
                      } catch {
                        streamEditorDirty = true;
                        streamEditorFallbackError = timeReadinessText(
                          'Could not save billing stream settings. Your entered values remain here.',
                          'No se pudieron guardar los ajustes. Tus datos siguen aquí.',
                          'Não foi possível salvar as configurações. Seus dados continuam aqui.',
                        );
                      } finally {
                        streamEditorSaving = false;
                      }
                    };
                  }}
                >
                  <input type="hidden" name="billingRuleId" value={streamEditorRuleId} />
                  <label>
                    <span>{translate('Invoice template')}</span>
                    <select
                      name="templateId"
                      value={rowValue(streamEditorRule, 'template_id', 'templateId')}
                    >
                      <option value="default">{translate('Default')}</option>
                      <option value="labor-detailed">{translate('Labor detailed')}</option>
                      <option value="labor-summary">{translate('Labor summary')}</option>
                      <option value="expenses-detailed">{translate('Expenses detailed')}</option>
                      <option value="fixed-milestone">{translate('Fixed milestone')}</option>
                    </select>
                    <small
                      >{timeReadinessText(
                        'Origin: this saved stream. Impact: controls line presentation on future drafts; issued invoices keep their snapshots.',
                        'Origen: este flujo guardado. Efecto: define cómo se presentan las líneas en futuros borradores; las facturas emitidas conservan su copia.',
                        'Origem: este fluxo salvo. Efeito: define a apresentação das linhas em futuros rascunhos; faturas emitidas mantêm suas cópias.',
                      )}</small
                    >
                  </label>
                  <label>
                    <span
                      >{translate('Recipient email')} · {timeReadinessText(
                        'optional',
                        'opcional',
                        'opcional',
                      )}</span
                    >
                    <input
                      name="recipientEmail"
                      type="email"
                      value={rowValue(streamEditorRule, 'recipient_email', 'recipientEmail')}
                    />
                    <small
                      >{timeReadinessText(
                        'Origin: the saved recipient for this stream. Optional; leaving it blank does not block creating a draft. Use this exact field to change the value.',
                        'Origen: destinatario guardado para este flujo. Es opcional; dejarlo vacío no impide crear un borrador. Cambia el valor en este campo.',
                        'Origem: destinatário salvo neste fluxo. É opcional; deixá-lo em branco não impede criar um rascunho. Altere o valor neste campo.',
                      )}</small
                    >
                  </label>
                  <label>
                    <span>{translate('Payment terms (days)')}</span>
                    <input
                      name="paymentTermsDays"
                      type="number"
                      min="0"
                      max="365"
                      value={rowValue(streamEditorRule, 'payment_terms_days', 'paymentTermsDays') ||
                        '30'}
                    />
                    <small
                      >{timeReadinessText(
                        'Origin: the saved stream setting (30 days when no value is saved). Impact: future draft due dates. Edit the number here.',
                        'Origen: ajuste guardado en el flujo (30 días si no hay un valor guardado). Efecto: vencimiento de futuros borradores. Cambia el número aquí.',
                        'Origem: configuração salva no fluxo (30 dias quando não há valor salvo). Efeito: vencimento de futuros rascunhos. Altere o número aqui.',
                      )}</small
                    >
                  </label>
                  <label>
                    <span
                      >{translate('Past Due Notice')} · {timeReadinessText(
                        'optional',
                        'opcional',
                        'opcional',
                      )}</span
                    >
                    <textarea name="pastDueNotice" rows="3" maxlength="2000"
                      >{rowValue(streamEditorRule, 'past_due_notice', 'pastDueNotice')}</textarea
                    >
                    <small
                      >{timeReadinessText(
                        'Origin: text saved on this stream. Optional reminder wording; it does not change invoice amounts or issue a reminder by itself.',
                        'Origen: texto guardado en este flujo. El recordatorio es opcional; no cambia importes ni envía avisos por sí solo.',
                        'Origem: texto salvo neste fluxo. O lembrete é opcional; não altera valores nem envia avisos por conta própria.',
                      )}</small
                    >
                  </label>
                  <label>
                    <span
                      >{translate('PO reference')} · {timeReadinessText(
                        'optional',
                        'opcional',
                        'opcional',
                      )}</span
                    >
                    <input
                      name="poNumberOverride"
                      value={rowValue(streamEditorRule, 'po_number_override', 'poNumberOverride')}
                    />
                    <small
                      >{timeReadinessText(
                        'Origin: the stream’s saved override. Optional reference text for future drafts; edit or clear it here.',
                        'Origen: valor alternativo guardado en este flujo. Es una referencia opcional para futuros borradores; cámbiala o bórrala aquí.',
                        'Origem: substituição salva neste fluxo. Referência opcional para futuros rascunhos; altere ou limpe aqui.',
                      )}</small
                    >
                  </label>
                  <div class="billing-section__stream-editor-grouping">
                    <p data-billing-grouping-help>
                      {translate(
                        'Grouping cannot be customized here. Invoice layout follows the selected template.',
                      )}
                    </p>
                    <p data-billing-saved-grouping>
                      <strong>{translate('Saved grouping setting')}:</strong>
                      {groupingLabel(rowValue(streamEditorRule, 'grouping_mode', 'groupingMode'))}
                    </p>
                  </div>
                  <label class="billing-section__checkbox">
                    <input type="hidden" name="autoGenerateDraftPresent" value="1" />
                    <input
                      name="autoGenerateDraft"
                      type="checkbox"
                      checked={String(
                        rowValue(streamEditorRule, 'auto_generate_draft', 'autoGenerateDraft'),
                      ) === '1'}
                    />
                    <span>{translate('Automatically prepare draft after period close')}</span>
                    <small
                      >{timeReadinessText(
                        'Origin: the saved stream setting. When enabled, eligible periods may be prepared automatically; creation still follows billing readiness.',
                        'Origen: ajuste guardado en el flujo. Al activarlo, los períodos elegibles pueden prepararse automáticamente; se siguen aplicando los requisitos de facturación.',
                        'Origem: configuração salva no fluxo. Quando ativada, períodos elegíveis podem ser preparados automaticamente; a prontidão de faturamento continua valendo.',
                      )}</small
                    >
                  </label>
                  <div class="billing-section__stream-editor-actions">
                    <button type="submit" disabled={streamEditorSaving}
                      >{streamEditorSaving
                        ? translate('Saving…')
                        : translate('Save billing stream')}</button
                    >
                    <button
                      type="button"
                      class="secondary-button"
                      onclick={() => void leaveBillingStreamEditor(true)}
                      disabled={streamEditorSaving}>{translate('Cancel')}</button
                    >
                  </div>
                </form>
                <p class="billing-section__effective-note">
                  {translate(
                    'Cadence and commercial conditions use effective-dated streams. Create a successor for a future change so historic periods are never reinterpreted.',
                  )}
                </p>
                <button
                  type="button"
                  class="secondary-button"
                  onclick={() => void showNewEffectiveDatedConditions()}
                  >{translate('New effective-dated conditions')}</button
                >
              </section>

              {#if !streamEditorReturnsToInvoice}
                <aside
                  class="billing-section__stream-editor-panel billing-section__stream-editor-lifecycle"
                  aria-labelledby="billing-stream-lifecycle-heading"
                >
                  <h3 id="billing-stream-lifecycle-heading">
                    {timeReadinessText(
                      'Stream lifecycle',
                      'Ciclo del flujo',
                      'Ciclo de vida do fluxo',
                    )}
                  </h3>
                  <p>
                    {timeReadinessText(
                      'These actions apply to stream availability or source billing status. They do not create, approve or issue an invoice.',
                      'Estas acciones afectan la disponibilidad del flujo o el estado de facturación de los registros. No crean, aprueban ni emiten una factura.',
                      'Estas ações afetam a disponibilidade do fluxo ou o status de faturamento dos registros. Elas não criam, aprovam nem emitem uma fatura.',
                    )}
                  </p>
                  {#if problemFor('archiveBillingRule', 'billingRuleId', streamEditorRuleId) && billingProblem}
                    <ProblemNotice
                      problem={billingProblem}
                      kind="error"
                      remedyLinks={problemRemedyLinks}
                    />
                  {/if}
                  <div
                    id="billing-stream-archive"
                    tabindex="-1"
                    class="billing-section__stream-editor-lifecycle-action"
                  >
                    <ProblemNotice
                      problem={archiveStreamWarning}
                      kind="warning"
                      remedyLinks={problemRemedyLinks}
                    />
                    <form
                      method="POST"
                      action="?/archiveBillingRule"
                      use:recoverBillingForm={recoveryOptions(
                        'archiveBillingRule',
                        'billingRuleId',
                        streamEditorRuleId,
                      )}
                      use:enhance={({ cancel }) => {
                        if (!confirm(translate('Archive this billing rule?'))) {
                          cancel();
                          return;
                        }
                        if (streamEditorSaving) {
                          cancel();
                          return;
                        }
                        streamEditorSaving = true;
                        return async ({ result, update }) => {
                          try {
                            await update({ reset: false });
                            if (result.type === 'success')
                              await finishBillingLifecycleAction('archive');
                            else if (result.type === 'error')
                              streamEditorFallbackError =
                                result.error.message ||
                                translate('Could not archive billing stream.');
                          } finally {
                            streamEditorSaving = false;
                          }
                        };
                      }}
                    >
                      <input type="hidden" name="billingRuleId" value={streamEditorRuleId} />
                      <button type="submit" class="danger" disabled={streamEditorSaving}
                        >{translate('Archive billing stream')}</button
                      >
                    </form>
                  </div>
                  {#if problemFor('closePeriod', 'billingRuleId', streamEditorRuleId) && billingProblem}
                    <ProblemNotice
                      problem={billingProblem}
                      kind="error"
                      remedyLinks={problemRemedyLinks}
                    />
                  {/if}
                  <details
                    id="billing-stream-close"
                    class="billing-section__close-sources"
                    open={streamEditorFocusAction === 'close' ||
                      problemFor('closePeriod', 'billingRuleId', streamEditorRuleId)}
                    tabindex="-1"
                  >
                    <summary>{translate('Close sources')}</summary>
                    <p>
                      {translate(
                        'Close sources after the invoice is issued so leftover work cannot be billed twice.',
                      )}
                    </p>
                    <form
                      method="POST"
                      action="?/closePeriod"
                      class="billing-section__period-form"
                      aria-busy={streamEditorSaving}
                      oninput={() => (streamEditorDirty = true)}
                      onchange={() => (streamEditorDirty = true)}
                      use:recoverBillingForm={recoveryOptions(
                        'closePeriod',
                        'billingRuleId',
                        streamEditorRuleId,
                      )}
                      use:enhance={({ cancel }) => {
                        if (streamEditorSaving) {
                          cancel();
                          return;
                        }
                        streamEditorSaving = true;
                        return async ({ result, update }) => {
                          try {
                            await update({ reset: false });
                            if (result.type === 'success')
                              await finishBillingLifecycleAction('close');
                            else if (result.type === 'error')
                              streamEditorFallbackError =
                                result.error.message || translate('Could not close this period.');
                          } finally {
                            streamEditorSaving = false;
                          }
                        };
                      }}
                    >
                      <input type="hidden" name="billingRuleId" value={streamEditorRuleId} />
                      <label
                        ><span>{translate('Close period start')}</span><input
                          name="periodStart"
                          type="date"
                          value={streamDraftPeriod(streamEditorRule).start}
                          required
                        /></label
                      >
                      <label
                        ><span>{translate('Close period end')}</span><input
                          name="periodEnd"
                          type="date"
                          value={streamDraftPeriod(streamEditorRule).end}
                          required
                        /></label
                      >
                      <label
                        ><span>{translate('Report language')}</span><select name="reportLocale"
                          ><option value="en">{translate('English')}</option><option value="pt"
                            >{translate('Português (BR)')}</option
                          ><option value="es">{translate('Spanish')}</option></select
                        ></label
                      >
                      <button type="submit" disabled={streamEditorSaving}
                        >{translate('Close sources')}</button
                      >
                    </form>
                  </details>
                </aside>
              {:else}
                <aside
                  class="billing-section__stream-editor-panel billing-section__stream-editor-lifecycle"
                >
                  <h3>
                    {timeReadinessText(
                      'Stream lifecycle',
                      'Ciclo del flujo',
                      'Ciclo de vida do fluxo',
                    )}
                  </h3>
                  <p>
                    {timeReadinessText(
                      'Archive and close-period actions remain available from the billing streams workspace, outside this invoice context.',
                      'Las acciones de archivo y cierre de período están disponibles en el espacio de flujos, fuera de esta factura.',
                      'As ações de arquivamento e fechamento de período ficam no espaço de fluxos, fora deste contexto de fatura.',
                    )}
                  </p>
                </aside>
              {/if}
            </div>
          </section>
        </details>
      {/if}
      {#if invoiceWizardOpen && !streamEditorRuleId && streamEditorAnnouncement}
        <p class="billing-section__stream-editor-feedback" role="status" aria-live="polite">
          {streamEditorAnnouncement}
        </p>
      {/if}
      <div
        class="billing-section__creation-modes"
        hidden={Boolean(streamEditorRuleId)}
        inert={Boolean(streamEditorRuleId)}
        aria-hidden={Boolean(streamEditorRuleId)}
        role="group"
        aria-label={journeyText(locale, 'creationMode')}
        data-invoice-creation-modes
      >
        <button
          type="button"
          aria-pressed={invoiceCreationMode === 'records'}
          disabled={recordComposerModeLocked || !recordModeAvailable}
          class:billing-section__creation-mode--active={invoiceCreationMode === 'records'}
          onclick={() => void switchInvoiceCreationMode('records')}
        >
          <strong>{journeyText(locale, 'recordMode')}</strong>
          <span>
            {timeReadinessText(
              'Choose approved hours and expenses, then review each source before saving.',
              'Elige horas y gastos aprobados y revisa cada registro antes de guardar.',
              'Escolha horas e despesas aprovadas e revise cada registro antes de salvar.',
            )}
          </span>
        </button>
        <button
          type="button"
          aria-pressed={invoiceCreationMode === 'whole_period'}
          disabled={Boolean(readySelection) || recordComposerModeLocked}
          class:billing-section__creation-mode--active={invoiceCreationMode === 'whole_period'}
          onclick={() => void switchInvoiceCreationMode('whole_period')}
        >
          <strong>{journeyText(locale, 'wholePeriodMode')}</strong>
          <span>
            {timeReadinessText(
              'Use the configured amount or milestone for a complete period.',
              'Usa el importe configurado o el hito para un período completo.',
              'Use o valor configurado ou o marco para um período completo.',
            )}
          </span>
        </button>
      </div>
      {#if wizardRuleId}
        <aside
          class="billing-section__creation-context"
          hidden={Boolean(streamEditorRuleId)}
          inert={Boolean(streamEditorRuleId)}
          aria-hidden={Boolean(streamEditorRuleId)}
          data-invoice-creation-context
          aria-label={journeyText(locale, 'projectContext')}
        >
          <span>{journeyText(locale, 'projectContext')}</span>
          {#if wizardContextProjectId}
            {#if wizardContextProject}
              <a href={projectBillingHref(wizardContextProjectId)}>
                {projectLabel(wizardContextProject) || wizardContextProjectId}
              </a>
            {:else}<strong>{wizardContextProjectId}</strong>{/if}
          {/if}
          <small>
            {translate('Billing stream')}:
            {controlledValue('billingStream', rowValue(wizardRule, 'stream_type', 'streamType'))}
            · {controlledValue(
              'billingStream',
              rowValue(wizardRule, 'cadence_type', 'cadenceType'),
            )}
          </small>
          {#if invoiceCreationMode === 'records'}
            <div class="billing-section__record-stream-edit">
              <span>
                {timeReadinessText(
                  'This stream’s saved settings apply to the selected project and dates.',
                  'Los ajustes guardados de este flujo se aplican al proyecto y las fechas seleccionados.',
                  'As configurações salvas deste fluxo se aplicam ao projeto e às datas selecionados.',
                )}
              </span>
              {#if recordComposerModeLocked}
                <small id={`invoice-stream-record-edit-help-${wizardRuleId}`}>
                  {timeReadinessText(
                    'Finish the current invoice operation before editing this stream.',
                    'Termina la operación de factura actual antes de editar este flujo.',
                    'Conclua a operação atual da fatura antes de editar este fluxo.',
                  )}
                </small>
              {/if}
              <button
                id={`invoice-stream-record-edit-${wizardRuleId}`}
                type="button"
                class="secondary-button"
                disabled={recordComposerModeLocked}
                title={recordComposerModeLocked
                  ? timeReadinessText(
                      'Finish the current invoice operation before editing this stream.',
                      'Termina la operación de factura actual antes de editar este flujo.',
                      'Conclua a operação atual da fatura antes de editar este fluxo.',
                    )
                  : undefined}
                aria-describedby={recordComposerModeLocked
                  ? `invoice-stream-record-edit-help-${wizardRuleId}`
                  : undefined}
                aria-label={`${timeReadinessText('Edit selected stream settings', 'Editar ajustes del flujo seleccionado', 'Editar configurações do fluxo selecionado')} · ${wizardContextProject ? projectLabel(wizardContextProject) : rowValue(wizardRule, 'project_number', 'projectNumber')} · ${controlledValue('billingStream', rowValue(wizardRule, 'stream_type', 'streamType'))} · ${rowValue(wizardRule, 'effective_from', 'effectiveFrom')}`}
                onclick={() => openBillingStreamEditor(wizardRuleId, true)}
              >
                {timeReadinessText(
                  'Edit selected stream settings',
                  'Editar ajustes del flujo seleccionado',
                  'Editar configurações do fluxo selecionado',
                )}
              </button>
            </div>
          {/if}
        </aside>
      {/if}
      {#if recordComposerHasUnresolvedOperation}
        <p
          class="billing-section__creation-resume"
          data-invoice-resume-context
          role="status"
          hidden={Boolean(streamEditorRuleId)}
          inert={Boolean(streamEditorRuleId)}
          aria-hidden={Boolean(streamEditorRuleId)}
        >
          {journeyText(locale, 'uncertain')}
        </p>
      {/if}
      <div
        class="billing-section__creation-surface"
        data-invoice-creation-mode="records"
        hidden={Boolean(streamEditorRuleId) || invoiceCreationMode !== 'records'}
        inert={Boolean(streamEditorRuleId) || invoiceCreationMode !== 'records'}
        aria-hidden={Boolean(streamEditorRuleId) || invoiceCreationMode !== 'records'}
      >
        <ProjectInvoiceComposer
          bind:this={recordComposer}
          showProjectContext={false}
          projectId={invoiceScopeProjectId || undefined}
          rules={activeWizardRules}
          projects={availableProjects}
          projectTimezone={rowValue(wizardContextProject, 'timezone')}
          {locale}
          role={String(data.user.role)}
          {readySelection}
          initialTimeRefs={projectHourSelection}
          initialRuleId={wizardRuleId}
          initialPeriodStart={wizardPeriodStart}
          initialPeriodEnd={wizardPeriodEnd}
          onScopeChange={handleRecordComposerScope}
          onStateChange={updateRecordComposerState}
          userId={String(data.user.id)}
        />
      </div>
      <div
        class="billing-section__creation-surface"
        data-invoice-creation-mode="whole_period"
        hidden={Boolean(streamEditorRuleId) || invoiceCreationMode !== 'whole_period'}
        inert={Boolean(streamEditorRuleId) || invoiceCreationMode !== 'whole_period'}
        aria-hidden={Boolean(streamEditorRuleId) || invoiceCreationMode !== 'whole_period'}
      >
        <form
          method="POST"
          action="?/createDraft"
          class="billing-section__invoice-wizard"
          data-assistant-target="invoice-create"
        >
          {#if billingProblem}
            <ProblemNotice
              problem={billingProblem}
              kind={billingProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
              remedyLinks={problemRemedyLinks}
            />
          {/if}
          <input type="hidden" name="billingRuleId" value={wizardRuleId} />
          <input type="hidden" name="periodStart" value={wizardPeriodStart} />
          <input type="hidden" name="periodEnd" value={wizardPeriodEnd} />
          <ol class="billing-section__wizard-progress" aria-label={translate('Invoice steps')}>
            {#each wizardMainSteps as step, index}
              <li aria-current={wizardMainStep === index + 1 ? 'step' : undefined}>
                <button
                  type="button"
                  onclick={() => void visitWizardSection(step === 12 ? 7 : step)}
                >
                  <span>{index + 1}</span>{wizardMainLabels[index]}
                </button>
              </li>
            {/each}
          </ol>
          <p class="billing-section__wizard-mobile-progress" aria-live="polite">
            {translate('Invoice steps')} · {wizardMainStep}/3 · {wizardMainLabels[
              wizardMainStep - 1
            ]}
          </p>
          <nav
            class="billing-section__wizard-reference"
            aria-label={timeReadinessText(
              'Billing details',
              'Detalles de facturación',
              'Detalhes do faturamento',
            )}
            data-invoice-details-overview
          >
            <strong
              >{timeReadinessText(
                'All invoice details',
                'Todos los detalles de la factura',
                'Todos os detalhes da fatura',
              )}</strong
            >
            <p>
              {timeReadinessText(
                'All 12 details appear in these three stages; use a link to jump.',
                'Los 12 detalles se muestran en estas tres etapas; usa un enlace para ir a uno.',
                'Os 12 detalhes aparecem nestas três etapas; use um link para ir a um.',
              )}
            </p>
            {#each wizardStageSections as sections, stage}
              <div class="billing-section__wizard-detail-group">
                <span>{stage + 1}. {wizardMainLabels[stage]}</span>
                <div>
                  {#each sections.filter((section) => !wizardMainSteps.includes(section)) as section}
                    <button
                      type="button"
                      class="secondary-button"
                      onclick={() => void visitWizardSection(section)}
                    >
                      {translate(wizardStepLabels[section - 1] ?? '')}
                    </button>
                  {/each}
                </div>
              </div>
            {/each}
          </nav>

          {#if wizardMainStep === 1}
            <section
              id="invoice-wizard-section-1"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-1"
              data-invoice-detail="1"
            >
              <h3 id="invoice-wizard-heading-1">{translate('Client / project')}</h3>
              <p>
                {translate('Choose the project whose approved source records will be billed.')}
              </p>
              <label>
                <span>{translate('Project and billing stream')}</span>
                <select
                  value={wizardRuleId}
                  onchange={(event) => chooseWizardRule(event.currentTarget.value)}
                  required
                >
                  {#each wizardRuleOptions as rule}
                    <option value={rowValue(rule, 'id')}>
                      {rowValue(rule, 'client_number', 'clientNumber')} · {rowValue(
                        rule,
                        'client_name',
                        'clientName',
                      )} — {rowValue(rule, 'project_number', 'projectNumber')} · {controlledValue(
                        'billingStream',
                        rowValue(rule, 'stream_type', 'streamType'),
                      )} · {controlledValue(
                        'billingStream',
                        rowValue(rule, 'cadence_type', 'cadenceType'),
                      )} ·
                      {rowValue(rule, 'currency')}
                    </option>
                  {/each}
                </select>
              </label>
            </section>
          {/if}
          {#if wizardMainStep === 1}
            <section
              id="invoice-wizard-section-2"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-2"
              data-invoice-detail="2"
            >
              <h3 id="invoice-wizard-heading-2">{translate('Billing stream')}</h3>
              <p data-invoice-configuration-help>
                {timeReadinessText(
                  'These saved settings apply to this exact project and stream. Edit them here without leaving the invoice wizard; period dates and current record selection stay in context.',
                  'Estos ajustes guardados corresponden a este proyecto y flujo. Edítalos aquí sin salir del asistente; se conservan el período y los registros seleccionados.',
                  'Estas configurações salvas pertencem a este projeto e fluxo. Edite aqui sem sair do assistente; o período e os registros selecionados ficam no contexto.',
                )}
              </p>
              <p>
                {translate(
                  'Labor and expenses approved for customer billing use independent streams, cadence and tax configuration. Non-billable expenses are excluded even if J&A reimburses the worker.',
                )}
              </p>
              <dl>
                <div>
                  <dt>{translate('Stream')}</dt>
                  <dd>
                    {controlledValue(
                      'billingStream',
                      rowValue(wizardRule, 'stream_type', 'streamType'),
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{translate('Cadence')}</dt>
                  <dd>
                    {controlledValue(
                      'billingStream',
                      rowValue(wizardRule, 'cadence_type', 'cadenceType'),
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{translate('Tax profile')}</dt>
                  <dd>
                    {rowValue(wizardRule, 'tax_profile_name', 'taxProfileName') ||
                      translate('No tax profile configured')}
                  </dd>
                </div>
                <div>
                  <dt>{translate('Invoice template')}</dt>
                  <dd>{templateLabel(rowValue(wizardRule, 'template_id', 'templateId'))}</dd>
                </div>
              </dl>
              <button
                id={`invoice-stream-invoice-edit-${wizardRuleId}`}
                type="button"
                class="secondary-button"
                aria-label={`${timeReadinessText('Edit selected stream settings', 'Editar ajustes del flujo seleccionado', 'Editar configurações do fluxo selecionado')} · ${wizardContextProject ? projectLabel(wizardContextProject) : rowValue(wizardRule, 'project_number', 'projectNumber')} · ${controlledValue('billingStream', rowValue(wizardRule, 'stream_type', 'streamType'))} · ${rowValue(wizardRule, 'effective_from', 'effectiveFrom')}`}
                onclick={() => openBillingStreamEditor(wizardRuleId, true)}
                >{timeReadinessText(
                  'Edit selected stream settings',
                  'Editar ajustes del flujo seleccionado',
                  'Editar configurações do fluxo selecionado',
                )}</button
              >
              <p class="billing-section__field-origin">
                {timeReadinessText(
                  'Origin: this stream supplies the tax profile and invoice template shown here. The tax profile is read-only in the stream editor; to change it, choose Edit selected stream settings, then New effective-dated conditions and explicitly select a profile. With no profile, the draft adds no tax. Template edits apply to future drafts; issued invoices keep their snapshots.',
                  'Origen: este flujo proporciona el perfil fiscal y la plantilla mostrados aquí. El perfil fiscal es de solo lectura en el editor; para cambiarlo, elige Editar ajustes del flujo seleccionado y luego Nuevas condiciones con fecha de vigencia para seleccionar un perfil. Sin perfil, el borrador no añade impuestos. Los cambios de plantilla se aplican a futuros borradores; las facturas emitidas conservan su copia.',
                  'Origem: este fluxo fornece o perfil fiscal e o modelo exibidos aqui. O perfil fiscal é somente leitura no editor; para alterá-lo, escolha Editar configurações do fluxo selecionado e depois Novas condições com data de vigência para selecionar um perfil. Sem perfil, o rascunho não inclui imposto. Alterações no modelo valem para futuros rascunhos; faturas emitidas mantêm suas cópias.',
                )}
              </p>
            </section>
          {/if}
          {#if wizardMainStep === 1}
            <section
              id="invoice-wizard-section-3"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-3"
              data-invoice-detail="3"
            >
              <h3 id="invoice-wizard-heading-3">{translate('Labor / expenses')}</h3>
              <p>
                {translate(
                  'This stream includes one source family only, preventing the same labor or expense from being invoiced twice.',
                )}
              </p>
              <dl>
                <div>
                  <dt>{translate('Source')}</dt>
                  <dd>
                    {controlledValue(
                      'billingStream',
                      rowValue(wizardRule, 'stream_type', 'streamType'),
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{translate('Saved grouping setting')}</dt>
                  <dd>
                    {groupingLabel(rowValue(wizardRule, 'grouping_mode', 'groupingMode'))}
                  </dd>
                </div>
              </dl>
              <p data-billing-grouping-help>
                {translate(
                  'Grouping cannot be customized here. Invoice layout follows the selected template.',
                )}
              </p>
            </section>
          {/if}
          {#if wizardMainStep === 2}
            <section
              id="invoice-wizard-section-4"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-4"
              data-invoice-detail="4"
            >
              <h3 id="invoice-wizard-heading-4">{translate('Period')}</h3>
              <p>
                {timeReadinessText(
                  'The suggested dates come from this stream’s configured cadence. Checking incompatible dates aligns them with the stream and shows the change before creating the draft.',
                  'Las fechas sugeridas siguen la frecuencia del flujo. Comprobar fechas incompatibles las ajusta al flujo y muestra el cambio antes de crear el borrador.',
                  'As datas sugeridas seguem a frequência do fluxo. Verificar datas incompatíveis ajusta-as ao fluxo e mostra a alteração antes de criar o rascunho.',
                )}
              </p>
              <div class="billing-section__wizard-fields">
                <label
                  ><span>{translate('Period start')}</span><input
                    data-billing-wizard-period-start
                    bind:value={wizardPeriodStart}
                    oninput={resetWizardReadiness}
                    type="date"
                    required
                  /></label
                >
                <label
                  ><span>{translate('Period end')}</span><input
                    bind:value={wizardPeriodEnd}
                    oninput={resetWizardReadiness}
                    type="date"
                    required
                  /></label
                >
              </div>
              {#if wizardPeriodAlignment}
                <p role="alert" data-billing-period-aligned>
                  {timeReadinessText(
                    'The entered period did not match the billing cadence or effective dates. The compatible period is selected for review before creating the draft.',
                    'El período introducido no coincidía con la frecuencia o las fechas de vigencia. Se ha seleccionado el período compatible para revisarlo antes de crear el borrador.',
                    'O período informado não correspondia à frequência ou às datas de vigência. O período compatível foi selecionado para revisão antes de criar o rascunho.',
                  )}
                  <strong
                    >{wizardPeriodAlignment.start} – {wizardPeriodAlignment.end} → {wizardPeriodStart}
                    –
                    {wizardPeriodEnd}</strong
                  >
                </p>
              {/if}
              <button
                type="button"
                class="secondary-button"
                disabled={wizardReadinessLoading ||
                  !wizardRuleId ||
                  !wizardPeriodStart ||
                  !wizardPeriodEnd}
                onclick={() => checkWizardPeriod(true)}
                >{wizardReadinessLoading
                  ? translate('Checking period…')
                  : translate('Check selected period')}</button
              >
              {#if wizardReadinessError}
                <div
                  role="alert"
                  tabindex="-1"
                  bind:this={wizardReadinessAlert}
                  data-billing-readiness-problem
                >
                  <p>{wizardReadinessError}</p>
                  {#if wizardReadinessReference}
                    <small>{translate('Reference')}: {wizardReadinessReference}</small>
                  {/if}
                  {#if wizardReadinessRemedy === 'review_billing_setup'}
                    <a href={`${base}/app/billing?view=setup`}
                      >{translate('Review billing setup')}</a
                    >
                  {:else if wizardReadinessRemedy === 'review_client_rates'}
                    <a href={readinessActionHref([{ code: 'ambiguous_client_rate' }])}
                      >{translate('billing.readiness.configureSaleRate')}</a
                    >
                  {:else if wizardReadinessRemedy === 'sign_in_again'}
                    <a href={`${base}/app/login`}>{translate('Sign in again')}</a>
                  {:else if wizardReadinessRemedy === 'contact_finance'}
                    <span>{translate('Contact a finance administrator')}</span>
                  {:else if wizardReadinessRemedy === 'contact_owner'}
                    <span>{translate('Contact an owner')}</span>
                  {:else if wizardReadinessRemedy === 'review_selected_period'}
                    <button
                      type="button"
                      class="secondary-button"
                      onclick={() =>
                        document
                          .querySelector<HTMLInputElement>('[data-billing-wizard-period-start]')
                          ?.focus()}>{translate('Review selected period')}</button
                    >
                  {:else if wizardReadinessRemedy === 'retry_readiness'}
                    <button type="button" class="secondary-button" onclick={() => checkWizardPeriod(true)}
                      >{translate('Retry')}</button
                    >
                  {/if}
                </div>
              {/if}
              {#if wizardReadiness?.reasons.some((reason) => reason.code === 'pending_time_finance_review')}
                <div role="status" data-pending-time-finance-review>
                  <p>
                    {translate('action.billing.readiness.pendingTimeFinanceReview')}
                    {#if wizardReadiness.timeReadiness}
                      {#each wizardReadiness.timeReadiness.groups.filter((group) => group.status === 'pending_finance_review') as group}
                        <strong
                          >{timeReadinessHours(group.minutes)} · {group.recordCount}
                          {timeReadinessText('records', 'registros', 'registros')}</strong
                        >
                      {/each}
                    {/if}
                  </p>
                  <a
                    href={readinessActionHref(
                      wizardReadiness.reasons.filter(
                        (reason) => reason.code === 'pending_time_finance_review',
                      ),
                    )}>{translate('billing.readiness.reviewFinancial')}</a
                  >
                </div>
              {/if}
              {#if wizardReadiness?.timeReadiness}
                <div data-billing-time-readiness>
                  <h4>
                    {timeReadinessText(
                      'Actual time in selected period',
                      'Horas reales en el período seleccionado',
                      'Horas reais no período selecionado',
                    )}
                  </h4>
                  <p data-billing-readiness-counts>
                    {wizardReadinessRecovery()?.problem.params.counts}
                  </p>
                  <p>
                    {wizardPeriodStart} – {wizardPeriodEnd} ({timeReadinessText(
                      'inclusive',
                      'inclusive',
                      'inclusive',
                    )}):
                    {timeReadinessHours(wizardReadiness.timeReadiness.minutes)}
                    · {wizardReadiness.timeReadiness.recordCount}
                    {timeReadinessText('records', 'registros', 'registros')}
                  </p>
                  {#if wizardReadiness.timeReadiness.records.length}
                    <ul>
                      {#each wizardReadiness.timeReadiness.records.slice(0, 20) as record}
                        <li>
                          {record.workDate} · {timeReadinessHours(record.minutes)} · {timeReadinessLabel(
                            record.status,
                          )}
                        </li>
                      {/each}
                    </ul>
                    {#if wizardReadiness.timeReadiness.records.length > 20}
                      <p>
                        {timeReadinessText(
                          'Showing the first 20 records. Use the records view for the full period.',
                          'Se muestran los primeros 20 registros. Consulta la vista de registros para ver el período completo.',
                          'São mostrados os primeiros 20 registros. Consulte a visualização de registros para ver o período completo.',
                        )}
                      </p>
                    {/if}
                  {:else}
                    <p>
                      {timeReadinessText(
                        'No active time records have a worked date inside the selected period.',
                        'No hay registros de horas activos con fecha de trabajo dentro del período seleccionado.',
                        'Não há registros de horas ativos com data de trabalho dentro do período selecionado.',
                      )}
                    </p>
                    {#if wizardReadiness.nearbyApprovedTimeDates?.length}
                      <p>
                        {timeReadinessText(
                          'Approved time on other worked dates',
                          'Horas aprobadas en otras fechas de trabajo',
                          'Horas aprovadas em outras datas de trabalho',
                        )}:
                      </p>
                      <ul>
                        {#each wizardReadiness.nearbyApprovedTimeDates as date}
                          <li>{date.workDate} · {timeReadinessHours(date.minutes)}</li>
                        {/each}
                      </ul>
                    {/if}
                  {/if}
                </div>
              {/if}
              {#if wizardReadiness?.reasons.some((reason) => reason.code === 'missing_client_rate')}
                <div role="alert" data-billing-missing-client-rate>
                  <p>
                    {timeReadinessText(
                      'Configure the customer sale rate for this project and the worked dates below. Internal cost is a separate Finance value.',
                      'Configura la tarifa de venta al cliente para este proyecto y las fechas de trabajo siguientes. El coste interno es un valor de Finanzas independiente.',
                      'Configure a tarifa de venda ao cliente para este projeto e as datas de trabalho abaixo. O custo interno é um valor de Finanças separado.',
                    )}
                  </p>
                  <ul>
                    {#each wizardReadiness.timeReadiness?.records.filter( (record) => wizardReadiness?.reasons.some((reason) => reason.code === 'missing_client_rate' && reason.sourceId === record.sourceId), ) ?? [] as record}<li
                      >
                        {record.workDate} · {timeReadinessHours(record.minutes)}
                      </li>{/each}
                  </ul>
                  <a
                    href={readinessActionHref(
                      wizardReadiness.reasons.filter(
                        (reason) => reason.code === 'missing_client_rate',
                      ),
                    )}>{translate('billing.readiness.configureSaleRate')}</a
                  >
                </div>
              {/if}
              {#if wizardReadiness?.existingInvoiceId}
                <p role="status">
                  {translate('An invoice already exists for this stream and period.')}
                  {controlledValue('status', wizardReadiness.existingInvoiceState)}
                </p>
                <a
                  class="secondary-button"
                  href={`${base}/app/billing/invoices/${encodeURIComponent(wizardReadiness.existingInvoiceId)}`}
                  >{translate('Open existing invoice')} <DirectionIcon /></a
                >
              {/if}
            </section>
          {/if}
          {#if wizardMainStep === 2}
            <section
              id="invoice-wizard-section-5"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-5"
              data-invoice-detail="5"
            >
              <h3 id="invoice-wizard-heading-5">{translate('Included records')}</h3>
              <p>
                {translate(
                  'The draft includes approved, eligible and unbilled records from this exact period. The generated draft preserves a source-by-source snapshot for review.',
                )}
              </p>
              <p>
                {translate(
                  'Eligibility and totals are calculated by the billing engine when the draft is saved; the browser does not duplicate those calculations.',
                )}
              </p>
              {#if wizardReadiness}
                <dl>
                  <div>
                    <dt>{translate('Included source records')}</dt>
                    <dd>{wizardReadiness.includedSourceCount}</dd>
                  </div>
                  <div>
                    <dt>{translate('Period readiness')}</dt>
                    <dd>
                      {wizardHasNoBillableSources
                        ? translate(
                            wizardReadiness.includedSourceCount > 0
                              ? 'No positive billable amount'
                              : 'No billable records',
                          )
                        : controlledValue('status', wizardReadiness.state)}
                    </dd>
                  </div>
                </dl>
                {#if wizardHasNoBillableSources}<p role="alert">
                    {translate(wizardEmptySourcesMessage)}
                  </p>{/if}
                {#if wizardReadiness.includedExpenseRows?.length}
                  <h4>{translate('Eligible expenses')}</h4>
                  <table class="billing-section__table">
                    <thead
                      ><tr
                        ><th>{translate('Date')}</th><th>{translate('Category')}</th><th
                          >{translate('Description')}</th
                        ><th>{translate('Customer amount')}</th></tr
                      ></thead
                    >
                    <tbody
                      >{#each wizardReadiness.includedExpenseRows as expense}<tr>
                          <td>{expense.spentOn}</td><td
                            >{controlledValue('expenseCategory', expense.category)}</td
                          >
                          <td>{expense.description}</td><td
                            >{formatMoney(
                              expense.amountMinor,
                              rowValue(wizardRule, 'currency'),
                            )}</td
                          >
                        </tr>{/each}</tbody
                    >
                    <tfoot
                      ><tr
                        ><th colspan="3"
                          >{translate('Eligible expense subtotal before caps and adjustments')}</th
                        ><td
                          >{formatMoney(
                            wizardReadiness.includedExpenseSubtotalMinor,
                            rowValue(wizardRule, 'currency'),
                          )}</td
                        ></tr
                      ></tfoot
                    >
                  </table>
                {/if}
              {:else}
                <p>
                  {timeReadinessText(
                    'Check the selected period above to see these records.',
                    'Comprueba el período seleccionado arriba para ver estos registros.',
                    'Verifique o período selecionado acima para ver estes registros.',
                  )}
                </p>
              {/if}
            </section>
          {/if}
          {#if wizardMainStep === 2}
            <section
              id="invoice-wizard-section-6"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-6"
              data-invoice-detail="6"
            >
              <h3 id="invoice-wizard-heading-6">{translate('Excluded / pending')}</h3>
              <p>
                {translate(
                  'Pending approvals, active corrections, missing rates or required reports block this exact period. The result explains each exclusion and keeps your selected dates.',
                )}
              </p>
              {#if wizardReadiness}
                <dl>
                  <div>
                    <dt>{translate('Excluded or pending source records')}</dt>
                    <dd>{wizardReadiness.excludedSourceCount}</dd>
                  </div>
                </dl>
                {#if wizardReadiness.reasons.length}
                  <ul>
                    {#each wizardReadiness.reasons as reason}
                      <li>{translate(billingReadinessMessageKey(reason.code))}</li>
                    {/each}
                  </ul>
                {:else}
                  <p>{translate('No blocking conditions were found for this exact period.')}</p>
                {/if}
              {:else}
                <p>
                  {timeReadinessText(
                    'Check the selected period above to see these records.',
                    'Comprueba el período seleccionado arriba para ver estos registros.',
                    'Verifique o período selecionado acima para ver estes registros.',
                  )}
                </p>
              {/if}
              <a class="secondary-button" href={readinessActionHref(wizardReadiness?.reasons ?? [])}
                >{translate('Review pending records')}</a
              >
            </section>
          {/if}
          {#if wizardMainStep === 3}
            <section
              id="invoice-wizard-section-7"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-7"
              data-invoice-detail="7"
            >
              <h3 id="invoice-wizard-heading-7">{translate('Taxes')}</h3>
              <p data-invoice-review-help>
                {timeReadinessText(
                  'Review copied billing details and optional adjustments before saving; changes are still a draft until Finance issues the invoice.',
                  'Revisa los datos copiados y los ajustes opcionales antes de guardar; seguirá siendo un borrador hasta que Finanzas emita la factura.',
                  'Revise os dados copiados e os ajustes opcionais antes de salvar; a fatura continua como rascunho até ser emitida por Finanças.',
                )}
              </p>
              <button
                type="button"
                class="secondary-button"
                id={`invoice-stream-tax-edit-${wizardRuleId}`}
                onclick={() => openBillingStreamEditor(wizardRuleId, true)}
                >{timeReadinessText(
                  'Edit the selected stream',
                  'Editar el flujo seleccionado',
                  'Editar o fluxo selecionado',
                )}</button
              >
              <p>
                {translate(
                  'A selected tax profile calculates tax. Without one, the draft adds no tax.',
                )}
              </p>
              <dl>
                <div>
                  <dt>{translate('Tax profile')}</dt>
                  <dd>
                    {rowValue(wizardRule, 'tax_profile_name', 'taxProfileName') ||
                      translate('No tax profile configured')}
                  </dd>
                </div>
                <div>
                  <dt>{translate('Currency')}</dt>
                  <dd>{rowValue(wizardRule, 'currency')}</dd>
                </div>
              </dl>
              <p class="billing-section__field-origin">
                {timeReadinessText(
                  'Origin: this profile is selected on the current stream. Its effective tax components apply to draft preview; a missing profile adds no tax. The invoice editor cannot change the profile. To choose another, open Edit selected stream settings, then New effective-dated conditions and explicitly select a profile for the applicable dates.',
                  'Origen: el perfil está seleccionado en el flujo actual. Sus componentes fiscales vigentes se aplican a la vista previa; sin perfil no se añade impuesto. El editor de facturas no puede cambiar el perfil. Para elegir otro, abre Editar ajustes del flujo seleccionado y luego Nuevas condiciones con fecha de vigencia para seleccionar un perfil para las fechas aplicables.',
                  'Origem: este perfil foi selecionado no fluxo atual. Seus componentes fiscais vigentes são aplicados à prévia; sem perfil, nenhum imposto é adicionado. O editor de faturas não pode alterar o perfil. Para escolher outro, abra Editar configurações do fluxo selecionado e depois Novas condições com data de vigência para selecionar um perfil para as datas aplicáveis.',
                )}
              </p>
            </section>
          {/if}
          {#if wizardMainStep === 3}
            <section
              id="invoice-wizard-section-8"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-8"
              data-invoice-detail="8"
            >
              <h3 id="invoice-wizard-heading-8">{translate('Invoice data')}</h3>
              <p>
                {translate(
                  'The invoice issuer is your company. The customer legal name comes from the client used to create this project.',
                )}
              </p>
              <dl>
                <div>
                  <dt>{translate('Invoice issuer')}</dt>
                  <dd>
                    {rowValue(wizardRule, 'legal_entity_code', 'legalEntityCode') || '—'}
                    <small
                      >{timeReadinessText(
                        'Origin: invoice issuer saved on the selected stream; controls issuer identity on this draft.',
                        'Origen: emisor guardado en el flujo seleccionado; define la identidad del emisor en este borrador.',
                        'Origem: emissor salvo no fluxo selecionado; define a identidade do emissor neste rascunho.',
                      )}</small
                    >
                  </dd>
                </div>
                <div>
                  <dt>{translate('Customer legal entity')}</dt>
                  <dd>
                    {rowValue(wizardRule, 'client_legal_name', 'clientLegalName') || '—'}<small
                      >{timeReadinessText(
                        'Origin: legal record on the client for this project; copied to the draft for review.',
                        'Origen: datos legales del cliente de este proyecto; se copian al borrador para revisión.',
                        'Origem: dados legais do cliente deste projeto; são copiados para o rascunho para revisão.',
                      )}</small
                    >
                  </dd>
                </div>
                <div>
                  <dt>{translate('Customer billing address')}</dt>
                  <dd>
                    {rowValue(wizardRule, 'client_billing_address', 'clientBillingAddress') || '—'}
                    <small
                      >{timeReadinessText(
                        'Origin: billing address on the client record; copied to the draft for review.',
                        'Origen: dirección de facturación del registro del cliente; se copia al borrador para revisión.',
                        'Origem: endereço de cobrança no cadastro do cliente; copiado para o rascunho para revisão.',
                      )}</small
                    >
                  </dd>
                </div>
                <div>
                  <dt>
                    {translate('Recipient email')} · {timeReadinessText(
                      'optional',
                      'opcional',
                      'opcional',
                    )}
                  </dt>
                  <dd>
                    {rowValue(wizardRule, 'recipient_email', 'recipientEmail') || '—'}
                    <small
                      >{timeReadinessText(
                        'Origin: recipient saved on the selected stream. Optional; blank does not block draft creation.',
                        'Origen: destinatario guardado en el flujo seleccionado. Es opcional; dejarlo vacío no impide crear un borrador.',
                        'Origem: destinatário salvo no fluxo selecionado. É opcional; deixá-lo em branco não impede criar um rascunho.',
                      )}</small
                    >
                  </dd>
                </div>
                <div>
                  <dt>{translate('PO reference')}</dt>
                  <dd>
                    {rowValue(wizardRule, 'po_number_override', 'poNumberOverride') || '—'}<small
                      >{timeReadinessText(
                        'Origin: PO reference setting on the selected stream; used as invoice reference text.',
                        'Origen: referencia PO configurada en el flujo seleccionado; se usa como texto de referencia de la factura.',
                        'Origem: referência de PO configurada no fluxo selecionado; usada como texto de referência da fatura.',
                      )}</small
                    >
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                class="secondary-button"
                id={`invoice-stream-data-edit-${wizardRuleId}`}
                aria-label={timeReadinessText(
                  'Edit selected recipient and PO reference settings',
                  'Editar destinatario y referencia PO del flujo',
                  'Editar destinatário e referência de PO do fluxo',
                )}
                onclick={() => openBillingStreamEditor(wizardRuleId, true)}
                >{timeReadinessText(
                  'Edit selected stream settings',
                  'Editar ajustes del flujo seleccionado',
                  'Editar configurações do fluxo selecionado',
                )}</button
              >
            </section>
          {/if}
          {#if wizardMainStep === 3}
            <section
              id="invoice-wizard-section-9"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-9"
              data-invoice-detail="9"
            >
              <h3 id="invoice-wizard-heading-9">{translate('Banking / payment')}</h3>
              <p>
                {translate(
                  'Payment terms come from the billing stream. Review payment instructions on the draft before issuing.',
                )}
              </p>
              <dl>
                <div>
                  <dt>{translate('Issuing entity')}</dt>
                  <dd>
                    {rowValue(wizardRule, 'legal_entity_code', 'legalEntityCode') || '—'}
                    <small
                      >{timeReadinessText(
                        'Origin: issuer selected on the billing stream; payment instructions are reviewed on the draft.',
                        'Origen: emisor seleccionado en el flujo; las instrucciones de pago se revisan en el borrador.',
                        'Origem: emissor selecionado no fluxo; as instruções de pagamento são revisadas no rascunho.',
                      )}</small
                    >
                  </dd>
                </div>
                <div>
                  <dt>{translate('Payment terms (days)')}</dt>
                  <dd>
                    {rowValue(wizardRule, 'payment_terms_days', 'paymentTermsDays') || '30'}<small
                      >{timeReadinessText(
                        'Origin: payment terms saved on this stream (30 days if no value is saved). Impact: due date on future drafts.',
                        'Origen: condiciones guardadas en este flujo (30 días si no hay valor guardado). Efecto: vencimiento de futuros borradores.',
                        'Origem: condições salvas neste fluxo (30 dias se não houver valor salvo). Efeito: vencimento de futuros rascunhos.',
                      )}</small
                    >
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                class="secondary-button"
                id={`invoice-stream-payment-edit-${wizardRuleId}`}
                aria-label={timeReadinessText(
                  'Edit selected payment terms',
                  'Editar condiciones de pago seleccionadas',
                  'Editar condições de pagamento selecionadas',
                )}
                onclick={() => openBillingStreamEditor(wizardRuleId, true)}
                >{timeReadinessText(
                  'Edit selected stream settings',
                  'Editar ajustes del flujo seleccionado',
                  'Editar configurações do fluxo selecionado',
                )}</button
              >
            </section>
          {/if}
          {#if wizardMainStep === 3}
            <section
              id="invoice-wizard-section-10"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-10"
              data-invoice-detail="10"
            >
              <h3 id="invoice-wizard-heading-10">{translate('Commercial adjustments')}</h3>
              <p>
                {translate(
                  'Correct a wrong source record in Time or Expenses. A commercial adjustment changes only what is billed and never overwrites the actual work record.',
                )}
              </p>
              <p>
                {translate(
                  'Manual commercial adjustments are added to the reviewable draft with a reason and audit trail before issue.',
                )}
              </p>
            </section>
          {/if}
          {#if wizardMainStep === 3}
            <section
              id="invoice-wizard-section-11"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-11"
              data-invoice-detail="11"
            >
              <h3 id="invoice-wizard-heading-11">{translate('Preview')}</h3>
              <dl>
                <div>
                  <dt>{translate('Customer legal entity')}</dt>
                  <dd>{rowValue(wizardRule, 'client_legal_name', 'clientLegalName')}</dd>
                </div>
                <div>
                  <dt>{translate('Project')}</dt>
                  <dd>{rowValue(wizardRule, 'project_number', 'projectNumber')}</dd>
                </div>
                <div>
                  <dt>{translate('Period')}</dt>
                  <dd>
                    {wizardPeriodStart && wizardPeriodEnd
                      ? `${wizardPeriodStart} → ${wizardPeriodEnd}`
                      : translate('Choose dates in the Period step to preview this invoice.')}
                  </dd>
                </div>
              </dl>
              {#if wizardReadiness?.includedExpenseRows?.length}
                <h4>{translate('Eligible expenses')}</h4>
                <table class="billing-section__table">
                  <thead
                    ><tr
                      ><th>{translate('Date')}</th><th>{translate('Description')}</th><th
                        >{translate('Customer amount')}</th
                      ></tr
                    ></thead
                  >
                  <tbody
                    >{#each wizardReadiness.includedExpenseRows as expense}<tr>
                        <td>{expense.spentOn}</td><td>{expense.description}</td>
                        <td>{formatMoney(expense.amountMinor, rowValue(wizardRule, 'currency'))}</td
                        >
                      </tr>{/each}</tbody
                  >
                  <tfoot
                    ><tr
                      ><th colspan="2"
                        >{translate('Eligible expense subtotal before caps and adjustments')}</th
                      ><td
                        >{formatMoney(
                          wizardReadiness.includedExpenseSubtotalMinor,
                          rowValue(wizardRule, 'currency'),
                        )}</td
                      ></tr
                    ></tfoot
                  >
                </table>
              {/if}
              <p>
                {translate(
                  'Save draft builds a reviewable snapshot. It does not issue, number, send or collect the invoice.',
                )}
              </p>
              {#if !wizardReadiness}<p role="status">
                  {translate('Check the selected billing period before saving a draft.')}
                </p>{/if}
            </section>
          {/if}
          {#if wizardMainStep === 3}
            <section
              id="invoice-wizard-section-12"
              tabindex="-1"
              aria-labelledby="invoice-wizard-heading-12"
              data-invoice-detail="12"
            >
              <h3 id="invoice-wizard-heading-12">{wizardMainLabels[2]}</h3>
              <dl data-invoice-review-summary>
                <div>
                  <dt>{translate('Project')}</dt>
                  <dd>
                    {wizardContextProject
                      ? projectLabel(wizardContextProject)
                      : rowValue(wizardRule, 'project_number', 'projectNumber')}
                  </dd>
                </div>
                <div>
                  <dt>{translate('Period')}</dt>
                  <dd>{wizardPeriodStart || '—'} → {wizardPeriodEnd || '—'}</dd>
                </div>
                <div>
                  <dt>{translate('Invoice issuer')}</dt>
                  <dd>
                    {rowValue(wizardRule, 'legal_entity_code', 'legalEntityCode') ||
                      translate('Missing')}
                  </dd>
                </div>
                <div>
                  <dt>{translate('Tax profile')}</dt>
                  <dd>
                    {rowValue(wizardRule, 'tax_profile_name', 'taxProfileName') ||
                      translate('No tax profile configured')}
                  </dd>
                </div>
                {#if wizardReadiness}
                  <div>
                    <dt>{translate('Included source records')}</dt>
                    <dd>{wizardReadiness.includedSourceCount}</dd>
                  </div>
                  <div>
                    <dt>{translate('Excluded or pending source records')}</dt>
                    <dd>{wizardReadiness.excludedSourceCount}</dd>
                  </div>
                {/if}
              </dl>
              {#if wizardReadiness?.state === 'ready' && !wizardHasNoBillableSources}<p>
                  {translate(
                    'Save the draft now. Finance can then review lines and adjustments, approve it, issue the immutable numbered version, send it and register collections.',
                  )}
                </p>{/if}
              <ProblemNotice
                problem={draftPeriodWarning}
                kind="warning"
                remedyLinks={problemRemedyLinks}
              />
              {#if wizardHasNoBillableSources}
                <p role="status">
                  {translate(wizardEmptySourcesMessage)}
                </p>
                {#if wizardReadiness?.existingInvoiceId}
                  <a
                    class="secondary-button"
                    href={`${base}/app/billing/invoices/${encodeURIComponent(wizardReadiness.existingInvoiceId)}`}
                    >{translate('Open existing invoice')} <DirectionIcon /></a
                  >
                {/if}
                <button
                  type="button"
                  class="secondary-button"
                  onclick={() => void visitWizardSection(4)}
                  >{translate('Period')} <DirectionIcon /></button
                >
              {:else if !wizardReadiness || wizardReadiness.state === 'incomplete'}
                <p role="status">
                  {translate('Resolve the period readiness issues before saving an invoice draft.')}
                </p>
                {#each wizardReadinessRecovery()?.links ?? [] as link}
                  <a class="secondary-button" href={link.href}>{link.label}</a>
                {/each}
                <button type="button" class="secondary-button" onclick={() => checkWizardPeriod(true)}
                  >{translate('Check selected period')}</button
                >
              {/if}
              {#if wizardReadiness?.existingInvoiceId && wizardReadiness.existingInvoiceState !== 'draft'}
                <a
                  class="primary-button"
                  href={`${base}/app/billing/invoices/${encodeURIComponent(wizardReadiness.existingInvoiceId)}`}
                  >{translate('Open existing invoice')} <DirectionIcon /></a
                >
              {:else}
                <button
                  type="submit"
                  disabled={!wizardRuleId ||
                    !wizardPeriodStart ||
                    !wizardPeriodEnd ||
                    !wizardReadiness ||
                    wizardReadiness.state === 'incomplete' ||
                    wizardHasNoBillableSources}>{translate('Save invoice draft')}</button
                >
              {/if}
            </section>
          {/if}

          <div class="billing-section__wizard-actions">
            <button
              type="button"
              class="secondary-button"
              disabled={wizardMainStep === 1}
              onclick={() => void visitWizardSection(wizardMainStep === 3 ? 4 : 1)}
              >{translate('Previous')}</button
            >
            {#if wizardMainStep < 3}
              <button
                type="button"
                onclick={() => void visitWizardSection(wizardMainStep === 1 ? 4 : 7)}
                >{translate('Next')}</button
              >
            {/if}
          </div>
        </form>
      </div>
    </ResponsiveSheet>
  {/if}

  {#if issueBlocker}
    <aside class="billing-section__issue-blocker" data-issue-blocker role="alert">
      <div>
        <strong>{translate('Invoice issue blocked')}</strong>
        <span>{blockerMessage(issueBlocker)}</span>
      </div>
      {#if blockerHref(issueBlocker)}
        <a href={blockerHref(issueBlocker)}>{translate('Open sign-off')}</a>
      {/if}
    </aside>
  {/if}

  {#if readinessReasons().length > 0}
    <aside class="billing-section__issue-blocker" data-billing-readiness role="alert">
      <div>
        <strong>{translate(String(form?.messageKey ?? 'Error'))}</strong>
        <ul>
          {#each readinessReasons() as reason}
            <li>{translate(billingReadinessMessageKey(reason.code))}</li>
          {/each}
        </ul>
      </div>
      <div class="billing-section__blocker-actions">
        <a class="secondary-button" href={readinessActionHref()}
          >{translate('Review pending records')}</a
        >
        <button type="button" onclick={reopenBlockedSelection}
          >{translate('Choose another period')}</button
        >
      </div>
    </aside>
  {/if}

  <div class="billing-section__workspace" role="tablist" aria-label={translate('Billing')}>
    <button
      type="button"
      role="tab"
      aria-selected={workspace === 'invoices'}
      class:billing-section__workspace-tab--active={workspace === 'invoices'}
      class="billing-section__workspace-tab"
      onclick={() => {
        clearInvoiceSetupWarning();
        selectBillingWorkspace('invoices');
      }}>{quickInvoiceText(locale, 'tabInvoices')}</button
    >
    <button
      type="button"
      role="tab"
      aria-selected={workspace === 'streams'}
      class:billing-section__workspace-tab--active={workspace === 'streams'}
      class="billing-section__workspace-tab"
      onclick={() => {
        clearInvoiceSetupWarning();
        selectBillingWorkspace('streams');
      }}>{quickInvoiceText(locale, 'tabStreams')}</button
    >
    {#if canManageBilling}
      <button
        type="button"
        role="tab"
        aria-selected={workspace === 'setup'}
        class:billing-section__workspace-tab--active={workspace === 'setup'}
        class="billing-section__workspace-tab"
        onclick={() => {
          clearInvoiceSetupWarning();
          selectBillingWorkspace('setup');
        }}>{quickInvoiceText(locale, 'tabSetup')}</button
      >
    {/if}
  </div>

  {#if workspace === 'invoices'}

    <form
      class="billing-section__filters"
      aria-label={translate('Filter billing')}
      onsubmit={(event) => event.preventDefault()}
    >
      <label>
        <span>{translate('Search invoices')}</span>
        <input
          bind:value={search}
          data-billing-invoice-search
          type="search"
          placeholder={translate('Invoice, project or period')}
        />
      </label>
      <ShowCancelledChip
        {locale}
        bind:pressed={showCancelled}
        count={cancelledCount(summaryInvoices)}
      />
      <label>
        <span>{translate('Status')}</span>
        <select bind:value={stageFilter}>
          <option value="all">{translate('All invoices')}</option>
          <option value="wip">{translate('WIP / Ready')}</option>
          <option value="drafts">{journeyText(locale, 'draftsAwaitingIssue')}</option>
          <option value="outstanding">{translate('Outstanding')}</option>
          <option value="overdue">{translate('Overdue')}</option>
          <option value="credits">{translate('Credit balances')}</option>
          <option value="paid">{translate('Paid')}</option>
        </select>
      </label>
      {#if projectFilter}
        <span class="billing-section__filter-chip"
          >{translate('Project')}: {filterProjectLabel || projectFilter}</span
        >
      {/if}
      <button
        type="button"
        class="secondary-button"
        hidden={!search && !projectFilter && stageFilter === 'all'}
        onclick={() => {
          search = '';
          projectFilter = '';
          stageFilter = 'all';
        }}>{translate('Clear filters')}</button
      >
    </form>
  {/if}

  {#if workspace === 'setup' && canManageBilling}
    <details class="billing-section__config" id="billing-setup-workspace" open>
      <summary class="primary-button">{translate('Configure billing')}</summary>
      <div class="billing-section__config-body">
        <div class="billing-section__config-heading">
          <div>
            <h3>{translate('Billing configuration')}</h3>
            <p>
              {translate(
                'Configure effective billing streams and source rules. Configuration does not create actual time or payments.',
              )}
            </p>
          </div>
        </div>

        <nav class="billing-section__setup-actions" aria-label={translate('Configure billing')}>
          <!-- T48: owner-only setup actions are not offered to finance (the note below says why). -->
          {#each setupActions.filter((action) => canManageIssuerAndNumbering || (action.id !== 'entity' && action.id !== 'numbering')) as action}
            <button
              type="button"
              id={action.id === 'entity'
                ? 'billing-issuer-setup-action'
                : action.id === 'tax'
                  ? 'billing-tax-setup-action'
                  : undefined}
              aria-pressed={setupAction === action.id}
              onclick={() => void showSetupAction(action.id)}
            >
              {translate(action.label)}
            </button>
          {/each}
        </nav>
        <p class="billing-section__setup-help">
          {translate(
            'Choose one action. The portal will show only the fields needed for that task.',
          )}
        </p>
        {#if !canManageIssuerAndNumbering}
          <p class="billing-section__setup-help">
            {translate('Legal entities and invoice numbering policies require owner access.')}
          </p>
        {/if}

        <div class="billing-section__directories">
          <details
            class="billing-reference-directory billing-section__issuer-directory"
            open={[
              'updateLegalEntity',
              'archiveLegalEntity',
              'finishIssuerSetup',
              'setLegalEntityGroup',
            ].includes(billingFailureOperation) || Boolean(addCurrencyIntent.entity)}
            use:disclosure
          >
            <summary
              >{translate('Invoice issuers (J&A Automation)')}
              <span class="disclosure-count">{data.legalEntities?.length ?? 0}</span></summary
            >
            {#if canManageIssuerAndNumbering}
              <div class="billing-section__directory-toolbar">
                <button
                  type="button"
                  class="secondary-button"
                  onclick={() => void showSetupAction('entity')}
                  >{translate('New invoice issuer')}</button
                >
              </div>
            {/if}
            <table class="billing-section__table billing-section__issuer-table">
              <thead>
                <tr>
                  <th scope="col">{translate('Code')}</th>
                  <th scope="col">{translate('Legal name')}</th>
                  <th scope="col">{translate('Currency')}</th>
                  {#if canManageIssuerAndNumbering}<th scope="col">{translate('Edit')}</th>{/if}
                </tr>
              </thead>
              <tbody>
                {#each issuerCards as card (card.key)}
                  {@const entity = issuerCardMember(card)}
                  <tr data-issuer-card={card.key}>
                    <td
                      ><span class="billing-section__issuer-mobile-label">{translate('Code')}</span
                      >{rowValue(entity, 'code')}</td
                    >
                    <td
                      ><span class="billing-section__issuer-mobile-label"
                        >{translate('Legal name')}</span
                      >{card.legalName}{#if card.members.length > 1}<small
                          class="billing-section__issuer-group-summary"
                          >{setupCopy.groupCurrencies.replace(
                            '{list}',
                            issuerCardCurrencies(card),
                          )}</small
                        >{/if}</td
                    >
                    <td
                      ><span class="billing-section__issuer-mobile-label"
                        >{translate('Currency')}</span
                      ><span
                        class="billing-section__issuer-chips"
                        role="group"
                        aria-label={setupCopy.currencyChips}
                        >{#each card.members as member (rowValue(member, 'id'))}<button
                            type="button"
                            class="billing-section__issuer-chip"
                            data-issuer-chip={rowValue(member, 'currency')}
                            aria-pressed={rowValue(member, 'id') === rowValue(entity, 'id')}
                            aria-label={issuerOptionLabel(member)}
                            onclick={() => {
                              issuerCardChoice = {
                                ...issuerCardChoice,
                                [card.key]: rowValue(member, 'id'),
                              };
                            }}>{rowValue(member, 'currency')}</button
                          >{/each}</span
                      ></td
                    >
                    {#if canManageIssuerAndNumbering}<td>
                        <p class="billing-section__directory-row-actions">
                          <a
                            href={`${base}/app/billing?view=setup&setup=entity&issuerSettings=${encodeURIComponent(rowValue(entity, 'id'))}#issuer-settings-${encodeURIComponent(rowValue(entity, 'id'))}`}
                            >{setupCopy.bankAndContact.replace(
                              '{currency}',
                              rowValue(entity, 'currency'),
                            )}</a
                          >
                          <a
                            href={`${base}/app/billing?view=setup&setup=numbering&numberingEntity=${encodeURIComponent(rowValue(entity, 'id'))}#billing-numbering-policy`}
                            >{setupCopy.numbering.replace(
                              '{currency}',
                              rowValue(entity, 'currency'),
                            )}</a
                          >
                        </p>
                        {#if entity.issuer_ready === false}
                          <!-- N1: an issuer row without its canonical company record cannot issue. -->
                          <form
                            method="POST"
                            action="?/finishIssuerSetup"
                            class="billing-section__config-form"
                            data-issuer-finish-setup
                            use:enhance
                          >
                            {#if problemFor('finishIssuerSetup', 'legalEntityId', rowValue(entity, 'id'))}
                              <ProblemNotice
                                problem={billingProblem!}
                                kind="error"
                                remedyLinks={problemRemedyLinks}
                              />
                            {/if}
                            <p>{setupCopy.finishSetupHelp}</p>
                            <input
                              type="hidden"
                              name="legalEntityId"
                              value={rowValue(entity, 'id')}
                            />
                            <label
                              ><span>{setupCopy.finishSetupSource}</span><select
                                name="sourceLegalEntityId"
                                ><option value="">{setupCopy.finishSetupSourceAuto}</option
                                >{#each (data.legalEntities ?? []).filter((source) => source.issuer_ready === true && rowValue(source, 'id') !== rowValue(entity, 'id')) as source (rowValue(source, 'id'))}<option
                                    value={rowValue(source, 'id')}
                                    >{rowValue(source, 'legal_name', 'legalName')} · {rowValue(
                                      source,
                                      'currency',
                                    )}</option
                                  >{/each}</select
                              ></label
                            >
                            <button type="submit">{setupCopy.finishSetup}</button>
                          </form>
                        {/if}
                        <details
                          open={problemFor(
                            'updateLegalEntity',
                            'legalEntityId',
                            rowValue(entity, 'id'),
                          )}
                        >
                          <summary>{translate('Edit issuer')}</summary>
                          {#if problemFor('updateLegalEntity', 'legalEntityId', rowValue(entity, 'id'))}
                            <ProblemNotice
                              problem={billingProblem!}
                              kind="error"
                              remedyLinks={problemRemedyLinks}
                            />
                          {/if}
                          <form
                            method="POST"
                            action="?/updateLegalEntity"
                            class="billing-section__config-form"
                            use:recoverBillingForm={recoveryOptions(
                              'updateLegalEntity',
                              'legalEntityId',
                              rowValue(entity, 'id'),
                            )}
                          >
                            <input
                              type="hidden"
                              name="legalEntityId"
                              value={rowValue(entity, 'id')}
                            />
                            <label
                              ><span>{translate('Legal name')}</span><input
                                name="legalName"
                                value={rowValue(entity, 'legal_name', 'legalName')}
                                required
                              /></label
                            >
                            <label
                              ><span>{translate('Currency')}</span><input
                                name="currency"
                                value={rowValue(entity, 'currency')}
                                readonly
                              /></label
                            >
                            <label
                              ><span>{translate('Issuer address and phone')}</span><textarea
                                name="billingAddress"
                                rows="3"
                                required
                                >{rowValue(entity, 'billing_address', 'billingAddress')}</textarea
                              ></label
                            >
                            <label
                              ><span>{translate('Tax or registration identifier (optional)')}</span
                              ><textarea name="companyIdentifiers" rows="2"
                                >{rowValue(
                                  entity,
                                  'company_identifiers',
                                  'companyIdentifiers',
                                )}</textarea
                              ></label
                            >
                            <button type="submit">{translate('Save issuer')}</button>
                          </form>
                        </details>
                        <details
                          open={problemFor(
                            'archiveLegalEntity',
                            'legalEntityId',
                            rowValue(entity, 'id'),
                          )}
                        >
                          <summary>{setupCopy.archiveIssuer}</summary>
                          {#if problemFor('archiveLegalEntity', 'legalEntityId', rowValue(entity, 'id'))}
                            <ProblemNotice
                              problem={billingProblem!}
                              kind="error"
                              remedyLinks={problemRemedyLinks}
                            />
                          {/if}
                          <form
                            method="POST"
                            action="?/archiveLegalEntity"
                            class="billing-section__config-form"
                            use:recoverBillingForm={recoveryOptions(
                              'archiveLegalEntity',
                              'legalEntityId',
                              rowValue(entity, 'id'),
                            )}
                            use:enhance
                          >
                            <h4>{setupCopy.archiveIssuer}</h4>
                            <p>{setupCopy.archiveIssuerHelp}</p>
                            <input
                              type="hidden"
                              name="legalEntityId"
                              value={rowValue(entity, 'id')}
                            />
                            <label class="billing-section__checkbox"
                              ><input type="checkbox" required /><span
                                >{setupCopy.confirmArchiveIssuer}</span
                              ></label
                            >
                            <button type="submit" class="danger">{setupCopy.archiveIssuer}</button>
                          </form>
                        </details>
                        <details
                          open={problemFor(
                            'setLegalEntityGroup',
                            'legalEntityId',
                            rowValue(entity, 'id'),
                          )}
                        >
                          <summary>{setupCopy.groupTitle}</summary>
                          {#if problemFor('setLegalEntityGroup', 'legalEntityId', rowValue(entity, 'id'))}
                            <ProblemNotice
                              problem={billingProblem!}
                              kind="error"
                              remedyLinks={problemRemedyLinks}
                            />
                          {/if}
                          <form
                            method="POST"
                            action="?/setLegalEntityGroup"
                            class="billing-section__config-form"
                            data-issuer-group-form
                            use:enhance
                          >
                            <p>{setupCopy.groupHelp}</p>
                            <input
                              type="hidden"
                              name="legalEntityId"
                              value={rowValue(entity, 'id')}
                            />
                            <label
                              ><span>{setupCopy.groupChoose}</span><select
                                name="sameCompanyAsLegalEntityId"
                                value={card.issuerGroupId && card.members.length > 1
                                  ? rowValue(
                                      card.members.find(
                                        (member) =>
                                          rowValue(member, 'id') !== rowValue(entity, 'id'),
                                      ) ?? entity,
                                      'id',
                                    )
                                  : ''}
                                ><option value="">{setupCopy.groupNone}</option
                                >{#each (data.legalEntities ?? []).filter((other) => rowValue(other, 'id') !== rowValue(entity, 'id') && rowValue(other, 'currency') !== rowValue(entity, 'currency')) as other (rowValue(other, 'id'))}<option
                                    value={rowValue(other, 'id')}>{issuerOptionLabel(other)}</option
                                  >{/each}</select
                              ></label
                            >
                            <button type="submit">{setupCopy.groupSave}</button>
                          </form>
                        </details>
                        <details
                          id={`issuer-add-currency-${addCurrencyCard(card) ? addCurrencyIntent.entity : rowValue(entity, 'id')}`}
                          open={problemFor(
                            'addLegalEntityCurrency',
                            'sourceLegalEntityId',
                            rowValue(entity, 'id'),
                          ) || addCurrencyCard(card)}
                        >
                          <summary>{setupCopy.addCurrency}</summary>
                          {#if problemFor('addLegalEntityCurrency', 'sourceLegalEntityId', rowValue(entity, 'id'))}
                            <ProblemNotice
                              problem={billingProblem!}
                              kind="error"
                              remedyLinks={problemRemedyLinks}
                            />
                          {/if}
                          <form
                            method="POST"
                            action="?/addLegalEntityCurrency"
                            class="billing-section__config-form"
                            data-issuer-add-currency
                            use:recoverBillingForm={recoveryOptions(
                              'addLegalEntityCurrency',
                              'sourceLegalEntityId',
                              rowValue(entity, 'id'),
                            )}
                          >
                            <h4>{setupCopy.addCurrency}</h4>
                            <p>{setupCopy.addCurrencyHelp}</p>
                            <input
                              type="hidden"
                              name="sourceLegalEntityId"
                              value={rowValue(entity, 'id')}
                            />
                            <label
                              ><span>{translate('Currency')}</span><select name="currency" required
                                >{#each CURRENCIES.filter((code) => code !== rowValue(entity, 'currency')) as code (code)}<option
                                    value={code}
                                    selected={addCurrencyCard(card) && addCurrencyIntent.currency === code}>{code}</option
                                  >{/each}</select
                              ></label
                            >
                            <label
                              ><span>{setupCopy.addCurrencyCode}</span><input
                                name="code"
                                maxlength="40"
                                placeholder={`${rowValue(entity, 'code')}-EUR`}
                              /></label
                            >
                            <button type="submit">{setupCopy.addCurrencySubmit}</button>
                          </form>
                        </details>
                      </td>{/if}
                  </tr>
                {:else}
                  <tr
                    ><td colspan={canManageIssuerAndNumbering ? 4 : 3}
                      >{translate('No invoice issuers recorded.')}</td
                    ></tr
                  >
                {/each}
              </tbody>
            </table>
          </details>
          <details
            id="issuer-document-settings"
            class="billing-reference-directory billing-section__settings-directory"
            open={issuerDocumentSettingsOpen ||
              Boolean($page.url.searchParams.get('issuerSettings')) ||
              billingFailureOperation === 'updateIssuerDocumentSettings'}
            ontoggle={(event) => (issuerDocumentSettingsOpen = event.currentTarget.open)}
            use:disclosure
          >
            <summary
              >{translate('issuerSettings.title')}
              <span class="disclosure-count">{data.legalEntities?.length ?? 0}</span></summary
            >
            <p>{translate('issuerSettings.help')}</p>
            <div class="billing-section__directory-toolbar">
              <button
                type="button"
                class="secondary-button"
                onclick={() => {
                  addingIssuerSettings = true;
                }}>{setupCopy.addSettings}</button
              >
            </div>
            {#if addingIssuerSettings}
              <div class="billing-section__config-form">
                <label
                  ><span>{setupCopy.chooseSettingsIssuer}</span>
                  <select
                    value=""
                    onchange={(event) => {
                      if (event.currentTarget.value)
                        void openIssuerSettings(event.currentTarget.value);
                    }}
                  >
                    <option value="">{translate('Select legal entity')}</option>
                    {#each (data.legalEntities ?? []).filter((entity) => !hasIssuerSettings(entity)) as entity}
                      <option value={rowValue(entity, 'id')}
                        >{rowValue(entity, 'legal_name', 'legalName')} · {rowValue(
                          entity,
                          'currency',
                        )}</option
                      >
                    {/each}
                  </select>
                </label>
                {#if !(data.legalEntities ?? []).some((entity) => !hasIssuerSettings(entity))}
                  <p>
                    {(data.legalEntities ?? []).length
                      ? setupCopy.allConfigured
                      : translate('No invoice issuers recorded.')}
                  </p>
                  {#if canManageIssuerAndNumbering}<button
                      type="button"
                      onclick={() => void showSetupAction('entity')}
                      >{translate('New invoice issuer')}</button
                    >{/if}
                {/if}
                <button
                  type="button"
                  class="secondary-button"
                  onclick={() => {
                    addingIssuerSettings = false;
                  }}>{translate('Cancel')}</button
                >
              </div>
            {/if}
            <TableRegion
              label={translate('issuerSettings.title')}
              mobileMode="cards"
              cardRows={issuerSettingsCardRows}
            >
              <table class="billing-section__table billing-section__directory-table">
                <caption class="sr-only">{translate('issuerSettings.title')}</caption>
                <thead
                  ><tr>
                    <th scope="col">{translate('Invoice issuer (J&A Automation)')}</th>
                    <th scope="col">{translate('Currency')}</th>
                    <th scope="col">{translate('Bank Name')}</th>
                    <th scope="col">{translate('Email')}</th>
                    <th scope="col">{translate('Status')}</th>
                    <th scope="col">{translate('Actions')}</th>
                  </tr></thead
                >
                <tbody>
                  {#each data.legalEntities ?? [] as entity}
                    <tr data-issuer-settings-row={rowValue(entity, 'id')}>
                      <td
                        ><strong>{rowValue(entity, 'legal_name', 'legalName')}</strong><small
                          >{rowValue(entity, 'code')}</small
                        ></td
                      >
                      <td>{rowValue(entity, 'currency')}</td>
                      <td
                        >{issuerSetting(entity, 'bankName') || '—'}<small
                          >{issuerSetting(entity, 'beneficiary')}</small
                        ></td
                      >
                      <td
                        >{issuerSetting(entity, 'companyEmail') || '—'}<small
                          >{issuerSetting(entity, 'companyPhone')}</small
                        ></td
                      >
                      <td
                        ><StatusBadge
                          tone={hasIssuerSettings(entity) ? 'success' : 'neutral'}
                          text={hasIssuerSettings(entity)
                            ? setupCopy.configured
                            : setupCopy.noSettings}
                        /></td
                      >
                      <td
                        ><div class="billing-section__directory-row-actions">
                          <button
                            type="button"
                            class="secondary-button"
                            onclick={() => void openIssuerSettings(rowValue(entity, 'id'))}
                            >{translate('Edit')}</button
                          >
                          <button
                            type="button"
                            class="secondary-button"
                            disabled={!hasIssuerSettings(entity)}
                            onclick={() =>
                              void openIssuerSettings(rowValue(entity, 'id'), 'remove')}
                            >{setupCopy.removeSettings}</button
                          >
                        </div></td
                      >
                    </tr>
                  {/each}
                </tbody>
              </table>
            </TableRegion>
            {#if !(data.legalEntities ?? []).length}<p class="billing-section__empty">
                {translate('No invoice issuers recorded.')}
              </p>{/if}
            {#each data.legalEntities ?? [] as entity}
              {#if issuerSettingsIntent?.id === rowValue(entity, 'id')}
                {#key `${rowValue(entity, 'id')}:${issuerSetting(entity, 'version')}:${issuerSettingsIntent.mode}`}
                  <section
                    id={`issuer-settings-${rowValue(entity, 'id')}`}
                    class="billing-section__directory-editor"
                    aria-label={rowValue(entity, 'legal_name', 'legalName')}
                  >
                    <h4>
                      {issuerSettingsIntent.mode === 'remove'
                        ? setupCopy.removeSettings
                        : translate('Edit')} · {rowValue(entity, 'legal_name', 'legalName')} · {rowValue(
                        entity,
                        'currency',
                      )}
                    </h4>
                    {#if problemFor('updateIssuerDocumentSettings', 'legalEntityId', rowValue(entity, 'id'))}
                      <ProblemNotice
                        problem={billingProblem!}
                        kind="error"
                        remedyLinks={problemRemedyLinks}
                      />
                      <a href={$page.url.href}>{translate('Refresh')}</a>
                    {/if}
                    {#if issuerSettingsIntent.mode === 'remove'}
                      <form
                        method="POST"
                        action="?/updateIssuerDocumentSettings"
                        class="billing-section__config-form"
                        data-issuer-settings-form
                        use:issuerSettingsGuard={{ initialDirty: false }}
                        use:recoverBillingForm={recoveryOptions(
                          'updateIssuerDocumentSettings',
                          'legalEntityId',
                          rowValue(entity, 'id'),
                        )}
                        use:enhance
                      >
                        <p>{setupCopy.removeHelp}</p>
                        <input type="hidden" name="legalEntityId" value={rowValue(entity, 'id')} />
                        <input type="hidden" name="currency" value={rowValue(entity, 'currency')} />
                        <input
                          type="hidden"
                          name="expectedVersion"
                          value={issuerSetting(entity, 'version') || '0'}
                        />
                        {#each issuerDocumentFields as [name]}<input
                            type="hidden"
                            {name}
                            value=""
                          />{/each}
                        <label class="billing-section__checkbox"
                          ><input type="checkbox" required /><span>{setupCopy.confirmRemove}</span
                          ></label
                        >
                        <button type="submit" class="danger">{setupCopy.removeSettings}</button>
                        <button
                          type="button"
                          class="secondary-button"
                          onclick={() => void openIssuerSettings(rowValue(entity, 'id'))}
                          >{translate('Cancel')}</button
                        >
                      </form>
                    {:else}
                      <form
                        method="POST"
                        action="?/updateIssuerDocumentSettings"
                        class="billing-section__config-form"
                        data-issuer-settings-form
                        onreset={(event) => resetIssuerSettings(event, entity)}
                        use:issuerSettingsGuard={{
                          initialDirty: problemFor(
                            'updateIssuerDocumentSettings',
                            'legalEntityId',
                            rowValue(entity, 'id'),
                          ),
                        }}
                        use:recoverBillingForm={recoveryOptions(
                          'updateIssuerDocumentSettings',
                          'legalEntityId',
                          rowValue(entity, 'id'),
                        )}
                        use:enhance={({ cancel }) => {
                          if (issuerSettingsSavingId) {
                            cancel();
                            return;
                          }
                          issuerSettingsSavingId = rowValue(entity, 'id');
                          return async ({ update }) => {
                            try {
                              await update({ reset: false });
                            } finally {
                              issuerSettingsSavingId = '';
                            }
                          };
                        }}
                      >
                        <input type="hidden" name="legalEntityId" value={rowValue(entity, 'id')} />
                        <input type="hidden" name="currency" value={rowValue(entity, 'currency')} />
                        <input
                          type="hidden"
                          name="expectedVersion"
                          value={issuerSetting(entity, 'version') || '0'}
                        />
                        <p data-issuer-payee-note>
                          {billingFixText(
                            locale,
                            canEditIssuerPayee ? 'payeeOwnerOnlyNote' : 'payeeReadOnlyNote',
                          )}
                        </p>
                        {#each issuerDocumentFields as [name, label]}
                          <label
                            ><span>{translate(label)}</span><input
                              {name}
                              type={name === 'companyEmail' ? 'email' : 'text'}
                              value={issuerSetting(entity, name)}
                              maxlength={name === 'companyPhone'
                                ? 80
                                : name === 'companyEmail'
                                  ? 254
                                  : name === 'companyWebsite'
                                    ? 500
                                    : ['bankAchRouting', 'bankWireRouting'].includes(name)
                                      ? 40
                                      : ['bankSwiftNumber', 'bankAccountNumber', 'bankSwiftEur'].includes(
                                            name,
                                          )
                                        ? 160
                                        : 300}
                              inputmode={['bankAchRouting', 'bankWireRouting'].includes(name)
                                ? 'numeric'
                                : undefined}
                              disabled={Boolean(issuerSettingsSavingId)}
                              readonly={issuerPayeeFieldNames.includes(name) && !canEditIssuerPayee}
                            /></label
                          >
                        {/each}
                        {#if canEditIssuerPayee && relatedIssuerCurrencies(entity).length}
                          <fieldset data-issuer-propagate-currencies>
                            <legend>{billingFixText(locale, 'applyIssuerCurrencies')}</legend>
                            {#each relatedIssuerCurrencies(entity) as sibling (sibling.id)}
                              <label class="billing-section__checkbox">
                                <input type="checkbox" name="propagateTo" value={JSON.stringify({
                                  legalEntityId: rowValue(sibling, 'id'), currency: rowValue(sibling, 'currency'),
                                  expectedVersion: Number(issuerSetting(sibling, 'version') || 0),
                                })} />
                                <span>{rowValue(sibling, 'legal_name', 'legalName')} · {rowValue(sibling, 'currency')}</span>
                              </label>
                            {/each}
                          </fieldset>
                        {/if}
                        <button type="submit" disabled={Boolean(issuerSettingsSavingId)}
                          >{translate(
                            issuerSettingsSavingId === rowValue(entity, 'id')
                              ? 'Saving'
                              : 'issuerSettings.save',
                          )}</button
                        >
                        <button
                          type="reset"
                          class="secondary-button"
                          disabled={Boolean(issuerSettingsSavingId)}>{translate('Cancel')}</button
                        >
                      </form>
                      <button
                        type="button"
                        class="secondary-button"
                        disabled={!hasIssuerSettings(entity)}
                        onclick={() => void openIssuerSettings(rowValue(entity, 'id'), 'remove')}
                        >{setupCopy.removeSettings}</button
                      >
                      <!-- Per-invoice currency: bank accounts for invoices printed in another currency. -->
                      <IssuerOtherCurrencyBank
                        {locale}
                        entityId={rowValue(entity, 'id')}
                        entityCurrency={rowValue(entity, 'currency')}
                        settings={Array.isArray(entity.other_currency_settings)
                          ? (entity.other_currency_settings as unknown as Array<{ currency: string; version: number }>)
                          : []}
                        canEdit={canEditIssuerPayee}
                        disabled={Boolean(issuerSettingsSavingId)}
                        initialCurrency={addBankCurrency}
                      />
                    {/if}
                  </section>
                {/key}
              {/if}
            {/each}
          </details>
          <details
            class="billing-reference-directory billing-section__settings-directory"
            data-tax-profile-directory
            open={Boolean($page.url.searchParams.get('taxProfile')) ||
              ['updateTaxProfile', 'archiveTaxProfile'].includes(billingFailureOperation)}
            use:disclosure
          >
            <summary
              >{translate('Tax profiles')}
              <span class="disclosure-count">{data.taxProfiles?.length ?? 0}</span></summary
            >
            <p>
              {translate(
                'To change rates, dates or currency, create a new tax profile and explicitly select it in the applicable billing stream. Its effective date does not automatically replace another profile.',
              )}
            </p>
            <p>
              {translate(
                'This list shows active profiles. Archived profiles leave this list; their components and issued invoice history are retained.',
              )}
            </p>
            {#if taxProfileUnavailable || taxProfileRetryDenied}
              <div data-tax-recovery>
                <ProblemNotice
                  problem={billingProblem!}
                  kind="error"
                  remedyLinks={problemRemedyLinks}
                />
                <p>
                  {#if taxProfileRefresh === 'refreshing'}{translate(
                      'Refreshing current tax profile information…',
                    )}
                  {:else if taxProfileRefresh === 'done'}{translate(
                      'Current profile information has been refreshed. The submitted change was not retried. Copy any entered name before leaving this view.',
                    )}
                  {:else if taxProfileRefresh === 'failed'}{translate(
                      'Current profile information could not be refreshed. Your entered name is retained. Check your connection and reload to review the profile.',
                    )}
                  {:else}{translate(
                      'Review the current profile and your access before retrying. Copy any entered name before reloading this page.',
                    )}{/if}
                </p>
                {#if billingFailureValues.name !== undefined}
                  <dl class="record-facts" data-tax-retained-name>
                    <div>
                      <dt>{translate('Entered name (not saved)')}</dt>
                      <dd>{billingFailureValues.name || translate('Empty')}</dd>
                    </div>
                  </dl>
                {/if}
              </div>
            {/if}
            <div class="billing-section__directory-toolbar">
              <button
                type="button"
                class="secondary-button"
                onclick={() => void showSetupAction('tax')}>{translate('New tax profile')}</button
              >
            </div>
            <TableRegion
              label={translate('Tax profiles')}
              mobileMode="cards"
              cardRows={taxProfileCardRows}
            >
              <table class="billing-section__table billing-section__directory-table">
                <caption class="sr-only">{translate('Tax profiles')}</caption>
                <thead
                  ><tr>
                    <th scope="col">{translate('Name')}</th>
                    <th scope="col">{translate('Invoice issuer (J&A Automation)')}</th>
                    <th scope="col">{translate('Currency')}</th>
                    <th scope="col">{translate('Effective from')}</th>
                    <th scope="col">{translate('Tax components')}</th>
                    <th scope="col">{translate('Status')}</th>
                    <th scope="col">{translate('Actions')}</th>
                  </tr></thead
                >
                <tbody>
                  {#each data.taxProfiles ?? [] as profile}
                    <tr data-tax-profile-row={rowValue(profile, 'id')}>
                      <td><strong>{rowValue(profile, 'name')}</strong></td>
                      <td
                        >{rowValue(profile, 'legal_entity_code', 'legalEntityCode') ||
                          translate('Global profile')}</td
                      >
                      <td>{rowValue(profile, 'currency')}</td>
                      <td>{rowValue(profile, 'effective_from', 'effectiveFrom')}</td>
                      <td>{taxComponentsText(profile)}</td>
                      <td
                        ><StatusBadge
                          tone="success"
                          text={controlledValue('status', rowValue(profile, 'status'))}
                        /></td
                      >
                      <td
                        ><div class="billing-section__directory-row-actions">
                          <button
                            type="button"
                            class="secondary-button"
                            onclick={() => void openTaxProfile(rowValue(profile, 'id'))}
                            >{translate('Edit')}</button
                          >
                          <button
                            type="button"
                            class="secondary-button"
                            onclick={() => void openTaxProfile(rowValue(profile, 'id'), true)}
                            >{translate('Archive tax profile')}</button
                          >
                        </div></td
                      >
                    </tr>
                  {/each}
                </tbody>
              </table>
            </TableRegion>
            {#if !(data.taxProfiles ?? []).length}<p class="billing-section__empty">
                {translate('No tax profiles recorded.')}
              </p>{/if}
            {#each data.taxProfiles ?? [] as profile}
              {@const profileId = rowValue(profile, 'id')}
              {@const components = taxProfileComponents(profile.components_json)}
              {#if taxProfileEditId === profileId}
                <div id={`tax-profile-${profileId}-editor`}>
                  <SectionCard
                    title={rowValue(profile, 'name')}
                    headingId={`tax-profile-${profileId}-title`}
                    class="billing-section__tax-profile"
                    data-tax-profile={profileId}
                  >
                    <dl class="record-facts">
                      <div>
                        <dt>{translate('Invoice issuer (J&A Automation)')}</dt>
                        <dd>
                          {rowValue(profile, 'legal_entity_code', 'legalEntityCode') ||
                            translate('Global profile')}
                        </dd>
                      </div>
                      <div>
                        <dt>{translate('Currency')}</dt>
                        <dd>{rowValue(profile, 'currency')}</dd>
                      </div>
                      <div>
                        <dt>{translate('Effective from')}</dt>
                        <dd>{rowValue(profile, 'effective_from', 'effectiveFrom')}</dd>
                      </div>
                      <div>
                        <dt>{translate('Status')}</dt>
                        <dd>{controlledValue('status', rowValue(profile, 'status'))}</dd>
                      </div>
                    </dl>
                    <h4>{translate('Tax components')}</h4>
                    <ul data-tax-components>
                      {#if components === null}<li>
                          {translate(
                            'Tax component details are unavailable. Reload this page to review the current profile.',
                          )}
                        </li>
                      {:else}{#each components as component}
                          <li>
                            {component.name} · {formatTaxBasisPoints(component.basisPoints)} · {translate(
                              component.compound ? 'Compound tax' : 'Non-compound tax',
                            )}
                          </li>
                        {:else}<li>{translate('No tax components recorded.')}</li>{/each}{/if}
                    </ul>
                    {#if !taxProfileRetryDenied && !(taxProfileUnavailable && profileId === billingFailureValues.taxProfileId)}<details
                        class="billing-section__rule-editor"
                        open={taxProfileEditId === profileId ||
                          problemFor('updateTaxProfile', 'taxProfileId', profileId) ||
                          problemFor('archiveTaxProfile', 'taxProfileId', profileId)}
                      >
                        <summary class="secondary-button">{translate('Manage tax profile')}</summary
                        >
                        <div class="billing-section__rule-actions">
                          {#if problemFor('updateTaxProfile', 'taxProfileId', profileId)}
                            <ProblemNotice
                              problem={billingProblem!}
                              kind="error"
                              remedyLinks={problemRemedyLinks}
                            />
                          {/if}
                          <form
                            method="POST"
                            action="?/updateTaxProfile"
                            class="billing-section__config-form"
                            data-tax-profile-form
                            use:issuerSettingsGuard={{
                              initialDirty: problemFor(
                                'updateTaxProfile',
                                'taxProfileId',
                                profileId,
                              ),
                            }}
                            use:recoverBillingForm={recoveryOptions(
                              'updateTaxProfile',
                              'taxProfileId',
                              profileId,
                            )}
                            use:enhance
                          >
                            <h4>{translate('Rename tax profile')}</h4>
                            <p>
                              {translate(
                                'Renaming changes only the profile name. Rates, dates, currency and issued invoice snapshots stay unchanged.',
                              )}
                            </p>
                            <input type="hidden" name="taxProfileId" value={profileId} />
                            <label
                              ><span>{translate('Name')}</span><input
                                name="name"
                                value={rowValue(profile, 'name')}
                                maxlength="160"
                                required
                              /></label
                            >
                            <label class="billing-section__checkbox"
                              ><input
                                name="confirmTaxProfileChange"
                                type="checkbox"
                                required
                              /><span>{translate('I confirm this profile rename.')}</span></label
                            >
                            <button type="submit">{translate('Rename tax profile')}</button>
                          </form>
                          {#if problemFor('archiveTaxProfile', 'taxProfileId', profileId)}
                            <ProblemNotice
                              problem={billingProblem!}
                              kind="error"
                              remedyLinks={problemRemedyLinks}
                            />
                          {/if}
                          <form
                            method="POST"
                            id={`tax-profile-${profileId}-archive`}
                            action="?/archiveTaxProfile"
                            class="billing-section__config-form"
                            data-tax-profile-form
                            use:issuerSettingsGuard={{
                              initialDirty: problemFor(
                                'archiveTaxProfile',
                                'taxProfileId',
                                profileId,
                              ),
                            }}
                            use:recoverBillingForm={recoveryOptions(
                              'archiveTaxProfile',
                              'taxProfileId',
                              profileId,
                            )}
                            use:enhance
                          >
                            <h4>{translate('Archive tax profile')}</h4>
                            <p>
                              {translate(
                                'Streams using an archived profile cannot create new invoice drafts until a replacement profile is explicitly selected. An approved invoice using this profile must be issued or recalculated before archiving. Issued invoices stay unchanged.',
                              )}
                            </p>
                            <input type="hidden" name="taxProfileId" value={profileId} />
                            <label class="billing-section__checkbox"
                              ><input
                                name="confirmTaxProfileChange"
                                type="checkbox"
                                required
                              /><span
                                >{translate(
                                  'I have reviewed linked streams and confirm archiving this profile.',
                                )}</span
                              ></label
                            >
                            <button type="submit" class="danger"
                              >{translate('Archive tax profile')}</button
                            >
                          </form>
                        </div>
                      </details>{/if}
                  </SectionCard>
                </div>
              {/if}
            {/each}
          </details>
        </div>

        {#if setupAction === 'stream'}
          {#if problemFor('createBillingRule')}
            <ProblemNotice
              problem={billingProblem!}
              kind="error"
              remedyLinks={problemRemedyLinks}
            />
          {/if}
          {#if invoiceSetupRequired}
            <ProblemNotice
              problem={invoiceStreamRequiredProblem(invoiceSetupSelectedProject)}
              kind="warning"
              remedyLinks={{
                new_billing_stream: {
                  label: translate('New billing stream'),
                  href: '#billing-new-stream-project',
                },
              }}
            />
          {/if}
          {#if setupIssuerUnavailableProblem}
            <div id="billing-issuer-unavailable">
              <ProblemNotice
                problem={setupIssuerUnavailableProblem}
                kind="error"
                remedyLinks={{
                  configure_invoice_issuer: {
                    label: translate('New invoice issuer'),
                    href: '#billing-issuer-setup-action',
                  },
                  contact_owner: { label: translate('Contact an owner') },
                }}
              />
            </div>
          {/if}
          <form
            method="POST"
            action="?/createBillingRule"
            data-assistant-target={invoiceSetupRequired ? 'invoice-create' : undefined}
            class="billing-section__config-form"
            data-billing-setup-form="stream"
            data-billing-new-stream
            use:recoverBillingForm={recoveryOptions('createBillingRule')}
            use:enhance={({ formElement }) =>
              async ({ result, update }) => {
                await update({ reset: false });
                if (result.type === 'success') {
                  formElement.reset();
                  applySetupProjectDefaults('', formElement);
                }
              }}
          >
            <h4>{translate('New billing stream')}</h4>
            <fieldset class="billing-section__field-group">
              <legend>{translate('Project and service')}</legend>
              <label>
                <span>{translate('Project')}</span>
                <select
                  id="billing-new-stream-project"
                  name="projectId"
                  bind:value={setupProjectId}
                  onchange={(event) =>
                    applySetupProjectDefaults(event.currentTarget.value, event.currentTarget.form)}
                  required
                >
                  <option value="">{translate('Select project')}</option>
                  {#each availableProjects as project}
                    <option value={rowValue(project, 'id')}>{projectLabel(project)}</option>
                  {/each}
                </select>
              </label>
              {#if setupProject}<p>{setupCopy.projectDefaults}</p>{/if}
              <label>
                <span>{translate('Stream')}</span>
                <select name="streamType" bind:value={setupStreamType} required>
                  <option value="labor">{translate('Labor')}</option>
                  <option value="expense">{translate('Expenses')}</option>
                  <option value="milestone">{translate('Milestone')}</option>
                  <option value="other">{translate('Other')}</option>
                </select>
              </label>
              {#if setupStreamType === 'expense'}
                <p data-expense-billability-help>
                  {translate(
                    'An expense stream invoices only approved expenses marked for customer billing. Non-billable expenses are not charged to the customer; worker reimbursement is configured separately.',
                  )}
                </p>
              {/if}
            </fieldset>
            <fieldset class="billing-section__field-group">
              <legend>{translate('Schedule')}</legend>
              <label>
                <span>{translate('Cadence')}</span>
                <select name="cadenceType" bind:value={setupCadence} required>
                  <!-- FIN-11: the same interval words as client, project and settlement. -->
                  <option value="weekly">{intervalLabel(locale, 'weekly')}</option>
                  <option value="every_14_days">{intervalLabel(locale, 'every_14_days')}</option>
                  <option value="semi_monthly">{intervalLabel(locale, 'semi_monthly')}</option>
                  <option value="monthly">{intervalLabel(locale, 'monthly')}</option>
                  <option value="custom">{translate('Custom')}</option>
                  <option value="milestone">{translate('Milestone')}</option>
                  <option value="manual">{translate('Manual')}</option>
                </select>
              </label>
              <label>
                <span>{translate('Effective from')}</span>
                <input name="effectiveFrom" type="date" required />
              </label>
              <label hidden={!['weekly', 'every_14_days', 'custom'].includes(setupCadence)}>
                <span>{translate('Anchor date')}</span>
                <input
                  name="anchorDate"
                  type="date"
                  required={setupCadence === 'every_14_days'}
                  oninvalid={(event) =>
                    event.currentTarget.closest('label')?.removeAttribute('hidden')}
                />
              </label>
              <label hidden={setupCadence !== 'semi_monthly'}>
                <span>{translate('Semi-monthly rule')}</span>
                <select
                  name="semiMonthlyRule"
                  aria-describedby="billing-semi-monthly-rule-help"
                  required={setupCadence === 'semi_monthly'}
                  oninvalid={(event) =>
                    event.currentTarget.closest('label')?.removeAttribute('hidden')}
                >
                  {#if billingProblem?.code === 'BILLING_SEMI_MONTHLY_RULE_INVALID' && billingFailureValues.semiMonthlyRule === ''}
                    <option value="" disabled selected
                      >{translate('Choose the full-month split')}</option
                    >
                  {/if}
                  {#if billingFailureOperation === 'createBillingRule' && billingFailureValues.semiMonthlyRule && billingFailureValues.semiMonthlyRule !== '1_15_16_end'}
                    <option value={billingFailureValues.semiMonthlyRule} disabled selected>
                      {translate('Previously entered unsupported rule')}
                    </option>
                  {/if}
                  <option value="1_15_16_end">
                    {translate('Days 1–15 and 16–month end')}
                  </option>
                </select>
              </label>
              <p id="billing-semi-monthly-rule-help" hidden={setupCadence !== 'semi_monthly'}>
                {translate('Semi-monthly billing currently covers both halves of each month.')}
              </p>
            </fieldset>
            <fieldset class="billing-section__field-group">
              <legend>{translate('Issuer and tax')}</legend>
              <label>
                <span>{translate('Invoice issuer (J&A Automation)')}</span>
                <select
                  name="legalEntityId"
                  bind:value={setupLegalEntityId}
                  onchange={() => {
                    setupTaxProfileId = '';
                  }}
                  aria-describedby={setupIssuerUnavailableProblem
                    ? 'billing-issuer-unavailable'
                    : undefined}
                  required
                >
                  <option value="">{translate('Select legal entity')}</option>
                  {#each setupEligibleIssuers as entity}
                    <option value={rowValue(entity, 'id')}>
                      {issuerOptionLabel(entity)}
                    </option>
                  {/each}
                </select>
              </label>
              <label>
                <span>{translate('Tax profile')}</span>
                <select name="taxProfileId" bind:value={setupTaxProfileId}>
                  <option value="">{translate('No tax profile configured')}</option>
                  {#each (data.taxProfiles ?? []).filter((profile) => setupLegalEntityId && rowValue(profile, 'currency') === setupCurrency && rowValue(profile, 'status') === 'active' && (!rowValue(profile, 'legal_entity_id', 'legalEntityId') || rowValue(profile, 'legal_entity_id', 'legalEntityId') === setupLegalEntityId)) as profile}
                    <option value={rowValue(profile, 'id')}>
                      {rowValue(profile, 'name')} ({rowValue(profile, 'currency')})
                    </option>
                  {/each}
                </select>
              </label>
              {#if !setupTaxProfileId}
                <div class="billing-section__no-tax-warning">
                  <ProblemNotice
                    problem={streamNoTaxProfileWarning}
                    kind="warning"
                    {locale}
                    remedyLinks={{
                      create_tax_profile: {
                        label: portalText(locale, 'problem.remedy.createTaxProfile'),
                        href: '#billing-tax-setup-action',
                      },
                    }}
                  />
                </div>
              {/if}
              <label>
                <span>{translate('Currency')}</span>
                <input name="currency" value={setupCurrency} readonly required />
              </label>
            </fieldset>
            <fieldset class="billing-section__field-group">
              <legend>{translate('Delivery')}</legend>
              <label>
                <span>{translate('Invoice template')}</span>
                <select name="templateId" required>
                  <option value="default">{translate('Default')}</option>
                  <option value="labor-detailed">{translate('Labor detailed')}</option>
                  <option value="labor-summary">{translate('Labor summary')}</option>
                  <option value="expenses-detailed">{translate('Expenses detailed')}</option>
                  <option value="fixed-milestone">{translate('Fixed milestone')}</option>
                </select>
              </label>
              <label>
                <span>{translate('Recipient email')}</span>
                <input name="recipientEmail" type="email" bind:value={setupRecipientEmail} />
              </label>
              <label>
                <span>{translate('Billing contact')}</span>
                <select name="billingContactId" bind:value={setupContactId}>
                  <option value="">{translate('Use recipient email')}</option>
                  {#each (data.contacts ?? []).filter((contact) => setupProject && rowValue(contact, 'client_id', 'clientId') === rowValue(setupProject, 'client_id', 'clientId')) as contact}
                    <option value={rowValue(contact, 'id')}>
                      {rowValue(contact, 'client_number', 'clientNumber')} · {rowValue(
                        contact,
                        'name',
                      )} ·
                      {rowValue(contact, 'email') || translate('no email')}
                    </option>
                  {/each}
                </select>
              </label>
              <label>
                <span>{translate('Payment terms (days)')}</span>
                <input
                  name="paymentTermsDays"
                  type="number"
                  min="0"
                  max="365"
                  value={setupPaymentTermsDays}
                  oninput={(event) => {
                    setupPaymentTermsDays = event.currentTarget.value;
                  }}
                  required
                />
                {#if setupProject && !setupProjectDefaults.hasClientPaymentTerms}<small
                    >{setupCopy.fallbackTerms}</small
                  >{/if}
              </label>
              <label>
                <span>{translate('PO reference')}</span>
                <input
                  name="poNumberOverride"
                  bind:value={setupPoNumber}
                  placeholder={setupProjectDefaults.poNumber}
                />
              </label>
              <p data-billing-grouping-help>
                {translate(
                  'Grouping cannot be customized here. Invoice layout follows the selected template.',
                )}
              </p>
              <label class="billing-section__checkbox">
                <input name="autoGenerateDraft" type="checkbox" />
                <span>{translate('Generate drafts when the stream is due')}</span>
              </label>
              <button type="submit">{translate('Save billing stream')}</button>
            </fieldset>
          </form>
        {/if}

        <div class="billing-section__config-compact-grid">
          {#if setupAction === 'entity' && canManageIssuerAndNumbering}
            {#if problemFor('createLegalEntity')}
              <ProblemNotice
                problem={billingProblem!}
                kind="error"
                remedyLinks={problemRemedyLinks}
              />
            {/if}
            <form
              method="POST"
              action="?/createLegalEntity"
              class="billing-section__config-form"
              data-billing-setup-form="entity"
              use:recoverBillingForm={recoveryOptions('createLegalEntity')}
              use:enhance
            >
              <h4>{translate('New invoice issuer')}</h4>
              <label><span>{translate('Code')}</span><input name="code" required /></label>
              <label
                ><span>{translate('Legal name')}</span><input name="legalName" required /></label
              >
              <label>
                <span>{translate('Currency')}</span>
                <select name="currency">{#each CURRENCIES as code (code)}<option value={code}>{code}</option>{/each}</select>
              </label>
              <label
                ><span>{translate('Issuer address and phone')}</span><textarea
                  name="billingAddress"
                  rows="3"
                  required
                ></textarea></label
              >
              <label
                ><span>{translate('Tax or registration identifier (optional)')}</span><textarea
                  name="companyIdentifiers"
                  rows="2"
                ></textarea></label
              >
              <button type="submit">{translate('Save legal entity')}</button>
            </form>
          {/if}

          {#if setupAction === 'tax'}
            {#if problemFor('createTaxProfile')}
              <ProblemNotice
                problem={billingProblem!}
                kind="error"
                remedyLinks={problemRemedyLinks}
              />
            {/if}
            <form
              method="POST"
              action="?/createTaxProfile"
              class="billing-section__config-form"
              data-billing-setup-form="tax"
              use:recoverBillingForm={recoveryOptions('createTaxProfile')}
              use:enhance
            >
              <h4>{translate('New tax profile')}</h4>
              <label>
                <span>{translate('Invoice issuer (J&A Automation)')}</span>
                <select name="legalEntityId">
                  <option value="">{translate('Global profile')}</option>
                  {#each data.legalEntities ?? [] as entity}
                    <option value={rowValue(entity, 'id')}>{issuerOptionLabel(entity)}</option>
                  {/each}
                </select>
              </label>
              <label><span>{translate('Name')}</span><input name="name" required /></label>
              <label>
                <span>{translate('Currency')}</span>
                <select name="currency">{#each CURRENCIES as code (code)}<option value={code}>{code}</option>{/each}</select>
              </label>
              <label
                ><span>{translate('Effective from')}</span><input
                  name="effectiveFrom"
                  type="date"
                  required
                /></label
              >
              <label
                ><span>{translate('Component')}</span><input
                  name="componentName"
                  value="VAT / sales tax"
                  required
                /></label
              >
              <label
                ><span>{translate('Tax rate')}</span><input
                  name="componentPercent"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value="0"
                  required
                  oninput={(event) => {
                    const parsed = percentToBps(event.currentTarget.value);
                    if (parsed === null) {
                      event.currentTarget.setCustomValidity(
                        translate('Enter a valid percentage from 0 to 100.'),
                      );
                      event.currentTarget.setAttribute('aria-invalid', 'true');
                      return;
                    }
                    event.currentTarget.setCustomValidity('');
                    event.currentTarget.removeAttribute('aria-invalid');
                    const form = event.currentTarget.form;
                    const hidden = form?.elements.namedItem(
                      'componentBasisPoints',
                    ) as HTMLInputElement | null;
                    if (!hidden) return;
                    hidden.value = parsed;
                  }}
                /><input type="hidden" name="componentBasisPoints" value="0" /></label
              >
              <label class="billing-section__checkbox"
                ><input name="componentCompound" type="checkbox" /><span
                  >{translate('Compound tax')}</span
                ></label
              >
              <button type="submit">{translate('Save tax profile')}</button>
            </form>
          {/if}

          {#if setupAction === 'numbering' && canManageIssuerAndNumbering}
            {#if problemFor('createInvoiceNumberPolicy')}
              <ProblemNotice
                problem={billingProblem!}
                kind="error"
                remedyLinks={problemRemedyLinks}
              />
            {/if}
            <form
              id="billing-numbering-policy"
              tabindex="-1"
              method="POST"
              action="?/createInvoiceNumberPolicy"
              class="billing-section__config-form"
              data-billing-setup-form="numbering"
              use:recoverBillingForm={recoveryOptions('createInvoiceNumberPolicy')}
              use:enhance
            >
              <h4>{translate('Invoice numbering policy')}</h4>
              <label>
                <span>{translate('Legal entity')}</span>
                <select name="legalEntityId" required value={numberingEntityId}>
                  <option value="">{translate('Select entity')}</option>
                  {#each data.legalEntities ?? [] as entity}
                    <option value={rowValue(entity, 'id')}>{issuerOptionLabel(entity)}</option>
                  {/each}
                </select>
              </label>
              <label>
                <span>{translate('Number format')}</span>
                <select name="numberFormat">
                  <option value="client_project_sequence"
                    >{translate('Per client and project: CP-<client code>-001')}</option
                  >
                  <option value="prefix_year_sequence"
                    >{translate('Prefix and year: <prefix>-2026-000001')}</option
                  >
                </select>
                <small
                  >{translate(
                    'Other projects of the same client add their cost center (CP-<client code>-<cost center>-001). Credit notes keep their own CN series.',
                  )}</small
                >
              </label>
              <label
                ><span>{translate('Prefix')}</span><input
                  name="prefix"
                  value="JA-"
                  required
                /></label
              >
              <label
                ><span>{translate('Digits')}</span><input
                  name="digits"
                  type="number"
                  min="4"
                  max="10"
                  value="6"
                  required
                /></label
              >
              <label
                ><span>{translate('Effective from')}</span><input
                  name="effectiveFrom"
                  type="date"
                  required
                /></label
              >
              <label
                ><span>{translate('Accountant approved at')}</span><input
                  name="accountantApprovedAt"
                  type="datetime-local"
                  required
                /></label
              >
              <button type="submit">{translate('Save numbering policy')}</button>
            </form>
          {/if}
        </div>
      </div>
    </details>
  {/if}

  {#if workspace === 'streams'}
    <SectionCard title={translate('Billing streams')} class="billing-section__rules">
      <div class="billing-section__section-intro">
        <p>
          {translate(
            canManageBilling
              ? 'A billing stream sets cadence, template and tax for one project. Create the draft here. Approve, issue and collect in Invoices.'
              : 'A billing stream sets cadence, template and tax for one project. Read only: Finance creates, approves and issues the invoices.',
          )}
        </p>
        <div class="billing-section__section-intro-actions">
          <span>{visibleBillingRules.length}</span>
          {#if canManageBilling}
            <button type="button" class="secondary-button" onclick={openNewBillingStream}
              >{translate('New billing stream')}</button
            >
          {/if}
        </div>
      </div>
      <p class="billing-section__stream-guidance">
        {translate(
          'Eligibility blockers stay on the affected stream or invoice. Review approved sources and the effective date interval before creating a draft.',
        )}
      </p>
      <RecordBrowser
        rows={visibleBillingRules}
        bind:visible={billingRulePage}
        translate={(key) => streamStatusLabel(key)}
        label="Billing streams"
        contextKey={projectFilter || 'all-projects'}
        focusId={streamFocusId}
      />
      {#if visibleBillingRules.length > 0}
        <div class="billing-section__rule-list" aria-live="polite">
          <table class="billing-section__table">
            <caption class="sr-only">{translate('Billing streams')}</caption>
            <thead>
              <tr>
                <th scope="col">{translate('Project')}</th>
                <th scope="col">{translate('Cadence')}</th>
                <th scope="col">{translate('Tax profile')}</th>
                <th scope="col">{translate(canManageBilling ? 'Actions' : 'Details')}</th>
              </tr>
            </thead>
            <tbody>
              {#each billingRulePage as rule}
                {@const streamContext = [
                  rowValue(rule, 'project_number', 'projectNumber'),
                  rowValue(rule, 'project_name', 'projectName'),
                  controlledValue('billingStream', rowValue(rule, 'stream_type', 'streamType')),
                  rowValue(rule, 'effective_from', 'effectiveFrom'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                <tr data-billing-rule={rowValue(rule, 'id')}>
                  <td>
                    <span class="billing-section__rule-mobile-label">{translate('Project')}</span>
                    {#if rowValue(rule, 'project_id', 'projectId')}
                      <a href={projectBillingHref(rowValue(rule, 'project_id', 'projectId'))}>
                        <strong>{rowValue(rule, 'project_number', 'projectNumber')}</strong>
                        {#if rowValue(rule, 'project_name', 'projectName')}<span
                            class="billing-section__project-name"
                            >{rowValue(rule, 'project_name', 'projectName')}</span
                          >{/if}
                      </a>
                    {:else}
                      <strong>{rowValue(rule, 'project_number', 'projectNumber')}</strong>
                    {/if}
                    <small>
                      {controlledValue(
                        'billingStream',
                        rowValue(rule, 'stream_type', 'streamType'),
                      ) || rowValue(rule, 'stream_type', 'streamType')}
                    </small>
                  </td>
                  <td>
                    <span class="billing-section__rule-mobile-label">{translate('Cadence')}</span>
                    <StatusBadge
                      variant={rule.browser_status === 'active' ? 'success' : 'neutral'}
                      text={streamStatusLabel(String(rule.browser_status ?? 'unknown'))}
                    />
                    {controlledValue(
                      'billingStream',
                      rowValue(rule, 'cadence_type', 'cadenceType'),
                    )}
                    · {rowValue(rule, 'currency')}
                    {#if rule.browser_status === 'active'}
                      <small>
                        {translate('Effective')}: {rowValue(
                          rule,
                          'effective_from',
                          'effectiveFrom',
                        )}
                        → {rowValue(rule, 'effective_to', 'effectiveTo') || '…'}
                      </small>
                    {:else}
                      <small
                        >{translate('Effective from')}: {rowValue(
                          rule,
                          'effective_from',
                          'effectiveFrom',
                        ) || '—'}</small
                      >
                      <small
                        >{translate('Effective to')}: {rowValue(
                          rule,
                          'effective_to',
                          'effectiveTo',
                        ) || '—'}</small
                      >
                    {/if}
                    <small>
                      {rule.browser_status === 'active'
                        ? String(rowValue(rule, 'auto_generate_draft', 'autoGenerateDraft')) === '1'
                          ? translate('Automatic draft enabled')
                          : translate('Automatic draft disabled')
                        : String(rowValue(rule, 'auto_generate_draft', 'autoGenerateDraft')) === '1'
                          ? translate('Saved automatic draft setting: enabled')
                          : translate('Saved automatic draft setting: disabled')}
                    </small>
                    {#if rule.browser_status === 'active' && String(rowValue(rule, 'auto_generate_draft', 'autoGenerateDraft')) === '1'}
                      <small>
                        {translate('Next period')}: {streamDraftPeriod(rule).start || '—'} → {streamDraftPeriod(
                          rule,
                        ).end || '—'}
                      </small>
                      <small>
                        {translate('Last run')}: {dateValue(
                          rowValue(rule, 'automation_last_run', 'automationLastRun'),
                        )} · {controlledValue(
                          'status',
                          rowValue(rule, 'automation_last_result', 'automationLastResult') ||
                            'not_run',
                        )}
                      </small>
                      {#if automationBlockers(rule).length > 0}
                        <small class="billing-section__automation-blocker">
                          {translate('Blocking reason')}: {automationBlockers(rule)
                            .map((reason) => translate(billingReadinessMessageKey(reason)))
                            .join(' · ')}
                        </small>
                      {/if}
                    {/if}
                  </td>
                  <td>
                    <span class="billing-section__rule-mobile-label"
                      >{translate('Tax profile')}</span
                    >
                    {rowValue(rule, 'tax_profile_name', 'taxProfileName') ||
                      translate('No tax profile')}
                  </td>
                  <td>
                    <span class="billing-section__rule-mobile-label"
                      >{translate(canManageBilling ? 'Actions' : 'Details')}</span
                    >
                    {#if savedSemiMonthlyRuleProblem(rule)}
                      <ProblemNotice
                        problem={savedSemiMonthlyRuleProblem(rule)!}
                        kind="warning"
                        remedyLinks={problemRemedyLinks}
                      />
                    {/if}
                    {#if canManageBilling && rule.browser_status === 'active'}
                      <div class="billing-section__stream-create-actions">
                        <button
                          type="button"
                          class="primary-button"
                          aria-label={`${translate('Create invoice')} · ${streamContext}`}
                          onclick={() => openInvoiceForRule(rowValue(rule, 'id'), 'records')}
                          >{translate('Create invoice')}</button
                        >
                        <button
                          type="button"
                          class="secondary-button"
                          aria-label={`${journeyText(locale, 'wholePeriod')} · ${streamContext}`}
                          onclick={() => openInvoiceForRule(rowValue(rule, 'id'), 'whole_period')}
                          >{journeyText(locale, 'wholePeriod')}</button
                        >
                      </div>
                      <details class="billing-section__direct-draft-entry">
                        <summary
                          aria-label={`${round2Text(locale, 'enterPeriod')} · ${streamContext}`}
                          >{round2Text(locale, 'enterPeriod')}</summary
                        >
                        <form
                          method="POST"
                          action="?/createDraft"
                          class="billing-section__period-form"
                        >
                          <input type="hidden" name="billingRuleId" value={rowValue(rule, 'id')} />
                          <div class="billing-section__period-warning">
                            <ProblemNotice
                              problem={draftPeriodWarning}
                              kind="warning"
                              remedyLinks={problemRemedyLinks}
                            />
                          </div>
                          <label
                            ><span>{translate('Period start')}</span><input
                              name="periodStart"
                              type="date"
                              value={streamDraftPeriod(rule).start}
                              required
                            /></label
                          >
                          <label
                            ><span>{translate('Period end')}</span><input
                              name="periodEnd"
                              type="date"
                              value={streamDraftPeriod(rule).end}
                              required
                            /></label
                          >
                          <button type="submit">{translate('Create invoice draft')}</button>
                        </form>
                      </details>
                      <div
                        class="billing-section__stream-row-actions"
                        aria-label={translate('Billing stream actions')}
                      >
                        <button
                          id={`invoice-edit-stream-${rowValue(rule, 'id')}`}
                          type="button"
                          class="secondary-button"
                          aria-label={`${timeReadinessText('Edit stream settings', 'Editar ajustes del flujo', 'Editar configurações do fluxo')} · ${streamContext}`}
                          onclick={() => openBillingStreamEditor(rowValue(rule, 'id'))}
                          >{timeReadinessText(
                            'Edit stream settings',
                            'Editar ajustes del flujo',
                            'Editar configurações do fluxo',
                          )}</button
                        >
                        <button
                          type="button"
                          class="secondary-button"
                          aria-label={`${translate('Archive billing stream')} · ${streamContext}`}
                          onclick={() =>
                            openBillingStreamEditor(rowValue(rule, 'id'), false, 'archive')}
                          >{translate('Archive billing stream')}</button
                        >
                        <button
                          type="button"
                          class="secondary-button"
                          aria-label={`${translate('Close sources')} · ${streamContext}`}
                          onclick={() =>
                            openBillingStreamEditor(rowValue(rule, 'id'), false, 'close')}
                          >{translate('Close sources')}</button
                        >
                      </div>
                    {:else if rule.browser_status !== 'active' || !canManageBilling}
                      <!-- Read-only roles (auditor) see the saved settings instead of an empty cell (Z1). -->
                      <details
                        id={`billing-stream-${rowValue(rule, 'id')}`}
                        class="billing-section__saved-stream"
                        data-saved-stream={rowValue(rule, 'id')}
                      >
                        <summary>{translate('Saved stream settings')}</summary>
                        {#if rule.browser_status !== 'active'}
                          <p>
                            {translate(
                              rule.browser_status === 'archived'
                                ? 'Archived streams retain saved settings and history. Use a new active stream for future billing.'
                                : 'This stream’s availability is unknown. Review the current billing setup before making changes.',
                            )}
                          </p>
                        {/if}
                        <dl class="record-facts">
                          <div>
                            <dt>{translate('Invoice template')}</dt>
                            <dd>{templateLabel(rowValue(rule, 'template_id', 'templateId'))}</dd>
                          </div>
                          <div>
                            <dt>{translate('Saved grouping setting')}</dt>
                            <dd>
                              {groupingLabel(rowValue(rule, 'grouping_mode', 'groupingMode'))}
                            </dd>
                          </div>
                          <div>
                            <dt>{translate('Recipient email')}</dt>
                            <dd>{rowValue(rule, 'recipient_email', 'recipientEmail') || '—'}</dd>
                          </div>
                          <div>
                            <dt>{translate('Payment terms (days)')}</dt>
                            <dd>
                              {rowValue(rule, 'payment_terms_days', 'paymentTermsDays') || '—'}
                            </dd>
                          </div>
                          <div>
                            <dt>{translate('PO reference')}</dt>
                            <dd>
                              {rowValue(rule, 'po_number_override', 'poNumberOverride') || '—'}
                            </dd>
                          </div>
                        </dl>
                      </details>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {:else}
        <div class="billing-section__empty" role="status">
          <strong>{translate('No billing streams configured.')}</strong>
          {#if canManageBilling}<span
              >{translate('Create an effective-dated stream to prepare an invoice draft.')}</span
            >{/if}
          {#if canManageBilling}
            <button type="button" class="primary-button" onclick={openNewBillingStream}
              >{translate('New billing stream')}</button
            >
          {/if}
        </div>
      {/if}
    </SectionCard>
  {/if}

  {#if workspace === 'invoices'}
    <SectionCard
      title={quickInvoiceText(locale, 'tabInvoices')}
      class="billing-section__invoices"
    >
      <div class="billing-section__section-intro">
        <p>
          {stageFilter === 'all'
            ? translate('All invoices')
            : `${stageLabel(stageFilter)} · ${translate('filtered')}`}
        </p>
        <span>{visibleInvoices.length}</span>
      </div>

      <RecordBrowser
        rows={visibleInvoices}
        bind:visible={invoicePage}
        {translate}
        statusLabel={(value) => controlledValue('status', value)}
        label="Billing"
        filtersEnabled={false}
        showEmpty={false}
      />
      {#if showInvoiceFinance && canManageBilling}
        <CostRecalcBulk
          ledger={ledgerRows as ReadonlyArray<Record<string, unknown>>}
          {locale}
          money={(minor, code) => formatMoney(minor, code)}
        />
      {/if}
      {#if visibleInvoices.length > 0 || selectedInvoice}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="billing-section__invoice-list"
          data-billing-invoice-list
          aria-live="polite"
          onclick={openInvoiceFromCard}
        >
          <TableRegion
            class="billing-section__table-region"
            ariaLabel={translate('Invoice register')}
            mobileMode="cards"
            cardRows={invoiceCardRows}
          >
            <table class="billing-section__table billing-section__invoice-register">
              <caption class="sr-only">{translate('Invoice register')}</caption>
              <thead>
                <tr>
                  <th scope="col">{translate('Invoice')}</th>
                  <th scope="col">{translate('Client')} / {translate('Project')}</th>
                  <th scope="col">{journeyText(locale, 'servicePeriod')}</th>
                  <th scope="col" class="billing-section__num">{translate('Total')}</th>
                  {#if showInvoiceFinance}
                    <th scope="col" class="billing-section__num">{financeWord('costTile')}</th>
                    <th scope="col" class="billing-section__num">{financeWord('profit')}</th>
                    <th scope="col" class="billing-section__num">{financeWord('marginPct')}</th>
                  {/if}
                  <th scope="col">{translate('Status')}</th>
                  <th scope="col">{quickInvoiceText(locale, 'due')}</th>
                  <th scope="col"><span class="sr-only">{translate('Actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {#each invoicePage as invoice}
                  {@const invoiceId = rowValue(invoice, 'id')}
                  {@const invoiceStateValue = invoiceState(invoice)}
                  {@const ledger = ledgerForInvoice(invoiceId)}
                  {@const pdfStatus = invoicePdfStatus(invoice)}
                  {@const draftPreview = hasDraftPreview(invoice)}
                  {@const finance = invoiceFinance(invoiceId)}
                  {@const financeCurrency = invoiceFinanceCurrency(invoice)}
                  {@const documentHref = `${base}/app/billing/invoices/${encodeURIComponent(invoiceId)}?lang=${locale}`}
                  {@const projectHref = invoiceProjectHref(invoice)}
                  {@const showBalance = ledger && ['issued','sent','partially_paid','overdue','paid'].includes(invoiceStateValue)}
                  <tr
                    data-invoice-row={invoiceId}
                    data-invoice-state={invoiceStateValue}
                    data-invoice-issued-on={isoDateAttr(rowValue(invoice, 'issued_at', 'issuedAt'))}
                  >
                    <td>
                      <a
                        href={`${base}/app/billing/invoices/${encodeURIComponent(invoiceId)}?lang=${locale}`}
                        aria-label={`${journeyText(locale, 'openInvoice')}: ${invoiceTitle(invoice)} · ${invoiceProjectIdentity(invoice)} · ${invoiceServicePeriod(invoice)} · ${invoiceId.slice(-8)}`}
                      >
                        <strong>{invoiceTitle(invoice)}</strong>
                      </a>
                    </td>
                    <td>
                      <span class="billing-section__client">{invoiceClientName(invoice)}</span>
                      {#if projectHref}<a class="billing-section__project-line" href={projectHref}>{invoiceProjectLine(invoice)}</a>
                      {:else}<small class="billing-section__project-line">{invoiceProjectLine(invoice)}</small>{/if}
                    </td>
                    <td>{invoiceServicePeriod(invoice)}</td>
                    <td class="billing-section__num"><a href={`${base}/app/billing/invoices/${encodeURIComponent(invoiceId)}?lang=${locale}#invoice-calculation`}
                      aria-label={`${invoiceActionsText(locale, 'invoiceCalculation')} · ${invoiceTitle(invoice)} · ${invoiceTotal(invoice)}`}>{invoiceTotal(invoice)}</a></td>
                    {#if showInvoiceFinance}
                    <td class="billing-section__num" data-invoice-cost={finance.kind}>
                      {#if finance.kind === 'known'}<button type="button" class="billing-section__profit-link" onclick={() => openInvoiceProfit(invoice)}
                        aria-label={`${moneyText(locale, 'seeCalc')} · ${invoiceTitle(invoice)} · ${formatMoney(finance.costMinor, financeCurrency)}`}>{formatMoney(finance.costMinor, financeCurrency)}</button>
                      {:else if finance.kind === 'incomplete'}<button type="button" class="billing-section__profit-link billing-section__finance-warn" onclick={() => openInvoiceProfit(invoice)}
                          >{moneyText(locale, 'costIncomplete', { count: finance.missing })}</button
                        >
                      {:else}—{/if}
                      {#if finance.kind !== 'none' && finance.oldRule}<small
                          class="billing-section__finance-tag"
                          title={moneyText(locale, 'costOldHelp')}>{moneyText(locale, 'costOld')}</small
                        >{/if}
                    </td>
                    <td class="billing-section__num" data-invoice-profit={finance.kind}>
                      {#if finance.kind === 'known'}<button
                          type="button"
                          class="billing-section__profit-link"
                          class:billing-section__profit-link--negative={finance.negative}
                          aria-label={`${moneyText(locale, 'seeCalc')}: ${invoiceTitle(invoice)}`}
                          onclick={() => openInvoiceProfit(invoice)}
                          >{formatMoney(finance.profitMinor, financeCurrency)}</button
                        >{#if finance.estimate}<small
                            class="billing-section__finance-tag"
                            data-invoice-profit-estimate
                            title={moneyText(locale, 'estimateHelp')}>{moneyText(locale, 'estimate')}</small
                          >{/if}{:else}—{/if}
                    </td>
                    <td class="billing-section__num">
                      {#if finance.kind === 'known'}<button type="button" class="billing-section__profit-link" onclick={() => openInvoiceProfit(invoice)}
                        aria-label={`${moneyText(locale, 'seeCalc')} · ${invoiceTitle(invoice)} · ${financePercent(locale, finance.marginBps)}`}>{financePercent(locale, finance.marginBps)}</button>{:else}—{/if}
                    </td>
                    {/if}
                    <td>
                      <a href={documentHref + (showBalance ? '#invoice-balance' : '')}>
                        <StatusBadge variant={statusVariant(invoiceStateValue)} text={invoiceStatusText(invoice)}
                          data-invoice-status={invoiceStateValue} aria-label={invoiceStatus(invoice)} />
                      </a>
                      {#if showBalance}
                        <a class="billing-section__project-line ja-money" href={documentHref + '#invoice-balance'}>{balanceDisplay(invoice, ledger)}</a>
                      {/if}
                      <span hidden data-invoice-pdf-status={pdfStatus}
                        data-invoice-pdf-preview={draftPreview ? 'preview' : undefined}></span>
                    </td>
                    <td>{invoiceDue(invoice)}</td>
                    <td>
                      <button
                        type="button"
                        class="secondary-button"
                        onclick={() => openInvoice(invoice)}>{translate(canManageBilling ? 'Manage' : 'View')}</button
                      >
                      {#if canManageBilling && ((invoiceStateValue === 'approved' && draftPreview && data.user.role === 'owner_admin') || (invoiceStateValue === 'draft' && draftPreview && !(data.user.role === 'finance_admin' && financeDraftHasKnownLinkedLines(invoice))) || (!isCreditNoteInvoice(invoice) && rowValue(invoice, 'stream_type', 'streamType') !== 'adjustment' && ['issued', 'sent', 'partially_paid', 'paid', 'overdue'].includes(invoiceStateValue)))}
                        <a class="billing-section__project-line" href={`${base}/app/billing/invoices/${encodeURIComponent(invoiceId)}?lang=${locale}#invoice-remove`}>
                          {invoiceActionsText(locale, draftPreview ? 'deleteDraft' : 'cancelOnly')}
                          <span class="sr-only">{rowValue(invoice, 'invoice_number', 'invoiceNumber')}</span>
                        </a>
                      {/if}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </TableRegion>
          {#if selectedInvoice}
            {@const invoice = selectedInvoice}
            {@const invoiceId = rowValue(invoice, 'id')}
            {@const invoiceStateValue = invoiceState(invoice)}
            {@const canRecordPayment = ['issued', 'sent', 'partially_paid', 'overdue'].includes(
              invoiceStateValue,
            )}
            {@const paymentRetryBlocked =
              billingProblem?.code === 'BILLING_IDEMPOTENCY_REUSED' &&
              paymentDraft?.invoiceId === invoiceId}
            {@const paymentProblemForInvoice = Boolean(
              (billingFailureOperation === 'recordPayment' &&
                paymentDraft?.invoiceId === invoiceId) ||
              (billingFailureOperation === 'reversePayment' &&
                reversalDraft?.paymentId &&
                reversalInvoiceId === invoiceId),
            )}
            {@const isCreditNote = isCreditNoteInvoice(invoice)}
            {@const ledger = ledgerForInvoice(invoiceId)}
            {@const currency = invoiceCurrency(invoice)}
            {@const rowBlocker = invoiceIssueBlocker(invoice)}
            {@const pdfStatus = invoicePdfStatus(invoice)}
            {@const draftPreview = hasDraftPreview(invoice)}
            {@const currentLifecycle = lifecycleStage(invoiceStateValue)}
            {@const drawerFinance = invoiceFinance(invoiceId)}
            {@const calculationQuery = ledger
              ? invoiceCalculationQuery(ledger as Record<string, unknown>)
              : draftCalculationQuery(invoice)}
            {@const historicalIssueMarkers =
              ['draft', 'approved'].includes(invoiceStateValue) &&
              Boolean(
                rowValue(invoice, 'invoice_number', 'invoiceNumber', 'issued_at', 'issuedAt'),
              )}
            {@const planningEditable =
              canManageBilling &&
              ['draft', 'approved'].includes(invoiceStateValue) &&
              !historicalIssueMarkers}
            {@const planningLockedFailure =
              canManageBilling &&
              billingProblem?.code === 'BILLING_PLANNING_INVOICE_LOCKED' &&
              problemFor('setInvoicePlanningDates', 'invoiceId', invoiceId)}
            <ResponsiveSheet
              open={true}
              title={invoiceTitle(invoice)}
              description={rowValue(invoice, 'project_number', 'projectNumber')}
              closeLabel={translate('Close')}
              onclose={closeInvoice}
            >
              {#if billingProblem && paymentProblemForInvoice}
                <div data-billing-payment-problem>
                  <ProblemNotice
                    problem={billingProblem}
                    kind={billingProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
                    status={billingProblem.code === 'BILLING_PAYMENT_EXCEEDS_BALANCE' &&
                    billingProblem.params.remainingMinor !== undefined &&
                    billingProblem.params.currency
                      ? `${balanceLabel(invoice)}: ${formatMoney(billingProblem.params.remainingMinor, String(billingProblem.params.currency))}`
                      : billingProblem.code === 'BILLING_REVERSAL_EXCEEDS_REMAINING' &&
                          billingProblem.params.remainingMinor !== undefined &&
                          billingProblem.params.currency
                        ? `${translate('problem.billing.reversalRemainingLabel')}: ${formatMoney(billingProblem.params.remainingMinor, String(billingProblem.params.currency))}`
                        : undefined}
                    remedyLinks={problemRemedyLinks}
                  />
                </div>
              {/if}
              {#if billingProblem && invoiceFailureId === invoiceId && !paymentProblemForInvoice && !invoiceProblemFormAvailable(billingFailureOperation, invoiceStateValue, isCreditNote)}
                <div data-billing-invoice-problem>
                  <ProblemNotice
                    problem={billingProblem}
                    kind={billingProblem.code === 'UNEXPECTED_ERROR' ? 'service' : 'error'}
                    remedyLinks={problemRemedyLinks}
                  />
                  {#if billingFailureOperation === 'voidInvoice' && billingFailureValues.reason}
                    <p data-billing-void-attempted-reason>
                      <strong>{translate('Void reason')}:</strong>
                      {billingFailureValues.reason}
                    </p>
                  {/if}
                </div>
              {/if}
              <article class="billing-section__invoice" data-invoice-row={invoiceId}>
                <nav class="billing-section__drawer-tabs" aria-label={translate('Jump to')}>
                  <button type="button" onclick={() => jumpInvoiceSection('invoice-overview')}
                    >{translate('Overview')}</button
                  >
                  <button type="button" onclick={() => jumpInvoiceSection('invoice-collections')}
                    >{translate('Collections')}</button
                  >
                  <button type="button" onclick={() => jumpInvoiceSection('invoice-lifecycle')}
                    >{translate('Lifecycle')}</button
                  >
                </nav>
                <div class="billing-section__invoice-heading" id="invoice-overview" tabindex="-1">
                  <div>
                    <strong
                      >{invoiceTitle(invoice)} · {rowValue(
                        invoice,
                        'project_number',
                        'projectNumber',
                      )}</strong
                    >
                    <small>
                      {controlledValue(
                        'billingStream',
                        rowValue(invoice, 'stream_type', 'streamType'),
                      )} ·
                      {invoiceStatus(invoice)} · {invoiceTotal(invoice)} · {translate('Currency')}: {currency}
                    </small>
                  </div>
                  <StatusBadge
                    variant={statusVariant(invoiceStateValue)}
                    text={invoiceStatusText(invoice)}
                    data-invoice-status={invoiceStateValue}
                    aria-label={invoiceStatus(invoice)}
                  />
                </div>
                {#if showInvoiceFinance && drawerFinance.kind !== 'none'}
                  <section
                    class="billing-section__invoice-profit"
                    id="invoice-profit"
                    tabindex="-1"
                    aria-label={moneyText(locale, 'profit')}
                    data-invoice-profit-panel={drawerFinance.kind}
                  >
                    <dl>
                      {#if drawerFinance.kind === 'known'}
                        <div>
                          <dt>{financeWord('costTile')}</dt>
                          <dd>{formatMoney(drawerFinance.costMinor, currency)}</dd>
                        </div>
                        <div>
                          <dt>{financeWord('profit')}</dt>
                          <dd class:billing-section__finance-negative={drawerFinance.negative}>
                            {formatMoney(drawerFinance.profitMinor, currency)}
                          </dd>
                        </div>
                        <div>
                          <dt>{financeWord('marginPct')}</dt>
                          <dd>{financePercent(locale, drawerFinance.marginBps)}</dd>
                        </div>
                      {:else}
                        <div>
                          <dt>{financeWord('costTile')}</dt>
                          <dd class="billing-section__finance-warn">
                            {moneyText(locale, 'costIncomplete', { count: drawerFinance.missing })}
                          </dd>
                        </div>
                      {/if}
                    </dl>
                    {#if drawerFinance.kind === 'known' && drawerFinance.estimate}<p
                        class="billing-section__finance-note"
                        data-invoice-profit-estimate
                      >
                        <span class="billing-section__finance-tag">{moneyText(locale, 'estimate')}</span>
                        {moneyText(locale, 'estimateHelp')}
                      </p>{/if}
                    {#if drawerFinance.oldRule}<p class="billing-section__finance-note">
                        <span class="billing-section__finance-tag">{moneyText(locale, 'costOld')}</span>
                        {moneyText(locale, 'costOldHelp')}
                      </p>{/if}
                    {#if canManageBilling && ledger}
                      <CostRecalcAction
                        {invoiceId}
                        invoiceNumber={invoiceTitle(invoice)}
                        ledger={ledger as Record<string, unknown>}
                        {locale}
                        money={(minor, code) => formatMoney(minor, code ?? currency)}
                      />
                    {/if}
                    {#if calculationQuery}
                      <button
                        type="button"
                        class="secondary-button"
                        aria-expanded={invoiceCalculationOpen === invoiceId}
                        onclick={() =>
                          (invoiceCalculationOpen = invoiceCalculationOpen === invoiceId ? '' : invoiceId)}
                        >{moneyText(locale, invoiceCalculationOpen === invoiceId ? 'hideCalc' : 'seeCalc')}</button
                      >
                      {#if invoiceCalculationOpen === invoiceId}
                        <FinanceCalculation
                          query={calculationQuery}
                          {locale}
                          money={(minor, code) => formatMoney(minor, code ?? currency)}
                          id={invoiceId}
                        />
                      {/if}
                    {/if}
                  </section>
                {/if}
                <ol
                  class="billing-section__lifecycle"
                  id="invoice-lifecycle"
                  tabindex="-1"
                  aria-label={translate('Invoice timeline')}
                >
                  {#each ['draft', 'approved', 'issued', 'collected'] as step}
                    {@const status =
                      ['draft', 'approved', 'issued', 'collected'].indexOf(step) <
                      ['draft', 'approved', 'issued', 'collected'].indexOf(currentLifecycle)
                        ? 'done'
                        : step === currentLifecycle
                          ? 'current'
                          : 'upcoming'}
                    <li
                      class="billing-section__lifecycle-step"
                      data-lifecycle-status={status}
                      aria-current={status === 'current' ? 'step' : undefined}
                    >
                      {step === 'draft'
                        ? translate('Draft invoice')
                        : step === 'approved'
                          ? translate('Approved')
                          : step === 'issued'
                            ? translate('Issue invoice')
                            : translate('Collected')}
                    </li>
                  {/each}
                </ol>

                <div
                  class="billing-section__invoice-dates"
                  aria-label={translate('Invoice timeline')}
                >
                  <div>
                    <span>{translate('Planned issue')}</span><strong
                      >{calendarDateValue(rowValue(invoice, 'planned_issue_on', 'plannedIssueOn'))}</strong
                    >
                  </div>
                  <div>
                    <span>{translate('Actual issue')}</span><strong
                      >{calendarDateValue(rowValue(invoice, 'issued_at', 'issuedAt'))}</strong
                    >
                  </div>
                  <div>
                    <span>{translate('Expected collection')}</span><strong
                      >{calendarDateValue(
                        rowValue(invoice, 'expected_collection_on', 'expectedCollectionOn'),
                      )}</strong
                    >
                  </div>
                  <div>
                    <span>{translate('Actual collection')}</span><strong
                      >{calendarDateValue(ledger?.paidAt ?? ledger?.lastPaymentDate)}</strong
                    >
                  </div>
                </div>

                {#if planningEditable || planningLockedFailure}
                  {#if problemFor('setInvoicePlanningDates', 'invoiceId', invoiceId)}
                    <div data-billing-planning-problem>
                      <ProblemNotice
                        problem={billingProblem!}
                        kind="error"
                        status={planningLockedFailure ? invoiceStatus(invoice) : undefined}
                        remedyLinks={problemRemedyLinks}
                      />
                    </div>
                  {/if}
                  {#if planningLockedFailure}
                    <p class="billing-section__planning-attempt-note">
                      {translate('problem.billing.planningAttemptNotSaved')}
                    </p>
                  {/if}
                  <form
                    method="POST"
                    action="?/setInvoicePlanningDates"
                    class="billing-section__planning-form"
                    aria-label={translate('Plan invoice dates')}
                    use:recoverBillingForm={recoveryOptions(
                      'setInvoicePlanningDates',
                      'invoiceId',
                      invoiceId,
                    )}
                  >
                    <fieldset disabled={!planningEditable}>
                      <legend>{translate('Planned and expected dates')}</legend>
                      <p>
                        {translate(
                          'Planning and expected values are directional controls. They never count as actual time, paid cash, or collected revenue.',
                        )}
                      </p>
                      <div class="billing-section__planning-fields">
                        <label
                          ><span>{translate('Planned issue')}</span><input
                            name="plannedIssueOn"
                            type="date"
                            value={rowValue(invoice, 'planned_issue_on', 'plannedIssueOn')}
                          /></label
                        >
                        <label
                          ><span>{translate('Expected collection')}</span><input
                            name="expectedCollectionOn"
                            type="date"
                            value={rowValue(
                              invoice,
                              'expected_collection_on',
                              'expectedCollectionOn',
                            )}
                          /></label
                        >
                        <input type="hidden" name="invoiceId" value={invoiceId} />
                        <input
                          type="hidden"
                          name="expectedVersion"
                          value={rowValue(invoice, 'version')}
                        />
                        {#if planningEditable}
                          <button type="submit">{translate('Save planning dates')}</button>
                        {/if}
                      </div>
                    </fieldset>
                  </form>
                {/if}

                <h3 id="invoice-collections" tabindex="-1">{translate('Collections')}</h3>
                <p class="billing-section__timeline-note">
                  {translate('Only payments you record count as collected')}
                </p>

                {#if ledger}
                  <div class="billing-section__invoice-ledger">
                    <span
                      >{translate('Collected')}:
                      <strong>{formatMoney(ledger.netCollectedMinor, currency)}</strong></span
                    >
                    <span
                      >{balanceLabel(invoice)}:
                      <strong>{balanceDisplay(invoice, ledger)}</strong></span
                    >
                    <span
                      >{translate('Payment state')}: <strong>{paymentStatus(ledger, invoice)}</strong></span
                    >
                  </div>
                {/if}

                {#if rowBlocker}
                  <aside
                    class="billing-section__row-blocker"
                    data-invoice-issue-blocker
                    role="alert"
                  >
                    <span>{blockerMessage(rowBlocker)}</span>
                    {#if blockerHref(rowBlocker)}<a href={blockerHref(rowBlocker)}
                        >{translate('Open sign-off')}</a
                      >{/if}
                  </aside>
                {/if}

                {#if ledger}
                  <details
                    class="billing-section__payment-history"
                    open={Boolean(reversalDraft?.paymentId) && reversalInvoiceId === invoiceId}
                  >
                    <summary>{translate('Collections and reversals')}</summary>
                    <div class="billing-section__history-summary">
                      <span
                        >{translate('Gross')}: {formatMoney(
                          ledger.grossPaymentsMinor,
                          currency,
                        )}</span
                      >
                      <span
                        >{translate('Reversals')}: {formatMoney(
                          ledger.paymentReversalsMinor,
                          currency,
                        )}</span
                      >
                      <span
                        >{translate('Net')}: {formatMoney(ledger.netCollectedMinor, currency)}</span
                      >
                    </div>
                    {#each ledger.payments ?? [] as payment}
                      {@const paymentId = String(payment.id ?? '')}
                      {@const reversalRecovery = reversalRecoveryState(
                        payment.netAmountMinor,
                        reversalDraft?.paymentId,
                        paymentId,
                      )}
                      <article class="billing-section__payment-row">
                        <div>
                          <strong>{paymentLabel(payment)}</strong>
                          <small>
                            {formatMoney(
                              payment.grossAmountMinor,
                              String(payment.currency ?? currency),
                            )} ·
                            {calendarDateValue(payment.received_at)} · {String(
                              payment.reference ?? translate('No reference'),
                            )}
                          </small>
                          <small>
                            {translate('Reversed')}: {formatMoney(
                              payment.reversedMinor,
                              String(payment.currency ?? currency),
                            )} ·
                            {translate('Net')}: {formatMoney(
                              payment.netAmountMinor,
                              String(payment.currency ?? currency),
                            )}
                          </small>
                        </div>
                        {#if canManageBilling && !['void', 'credited'].includes(invoiceStateValue) && reversalRecovery.visible}
                          {#if !reversalRecovery.canSubmit}
                            <p class="billing-section__timeline-note">
                              {translate('problem.billing.reversalNoRemaining')}
                            </p>
                          {/if}
                          {#if reversalDraft?.paymentId === paymentId && reversalFieldErrors.length > 1}
                            <div
                              data-ui="validation-summary"
                              id={`billing-reversal-${paymentId}-summary`}
                              tabindex="-1"
                              role="alert"
                            >
                              <strong>{translate('Check the highlighted fields')}</strong>
                              <ul>
                                {#each reversalFieldErrors as field (field.name)}
                                  <li>
                                    <a href={`#billing-reversal-${paymentId}-${field.name}`}
                                      >{translate(field.label)}: {field.message}</a
                                    >
                                  </li>
                                {/each}
                              </ul>
                            </div>
                          {/if}
                          <form
                            method="POST"
                            action="?/reversePayment"
                            class="billing-section__payment-form"
                            use:rememberReversalScroll
                            use:enhance={(input) =>
                              confirmBeforeSubmit(() =>
                                billingFixText(locale, 'confirmReversePayment', {
                                  amount: `${String(input.formData.get('amount') ?? '')} ${rowValue(invoice, 'currency')}`.trim(),
                                }),
                              )(input)}
                          >
                            <input type="hidden" name="paymentId" value={paymentId} />
                            <input type="hidden" name="viewportScrollY" value="0" />
                            <input type="hidden" name="drawerScrollTop" value="0" />
                            <label
                              ><span>{translate('Reversal amount')}</span><input
                                id={`billing-reversal-${paymentId}-amount`}
                                name="amount"
                                inputmode="decimal"
                                type="number"
                                min="0.01"
                                step="0.01"
                                max={minorToDecimal(payment.netAmountMinor)}
                                value={reversalDraft?.paymentId === paymentId
                                  ? reversalDraft.amount
                                  : minorToDecimal(payment.netAmountMinor)}
                                aria-invalid={Boolean(reversalError('amount', paymentId))}
                                aria-describedby={reversalError('amount', paymentId)
                                  ? `billing-reversal-${paymentId}-amount-error`
                                  : undefined}
                                required
                              />{#if reversalError('amount', paymentId)}<small
                                  id={`billing-reversal-${paymentId}-amount-error`}
                                  data-field-error-for={`billing-reversal-${paymentId}-amount`}
                                  role="alert">{reversalError('amount', paymentId)}</small
                                >{/if}</label
                            >
                            <label
                              ><span>{translate('Effective date')}</span><input
                                id={`billing-reversal-${paymentId}-effectiveOn`}
                                name="effectiveOn"
                                type="date"
                                value={reversalDraft?.paymentId === paymentId
                                  ? reversalDraft.effectiveOn
                                  : ''}
                                aria-invalid={Boolean(reversalError('effectiveOn', paymentId))}
                                aria-describedby={reversalError('effectiveOn', paymentId)
                                  ? `billing-reversal-${paymentId}-effectiveOn-error`
                                  : undefined}
                                required
                              />{#if reversalError('effectiveOn', paymentId)}<small
                                  id={`billing-reversal-${paymentId}-effectiveOn-error`}
                                  data-field-error-for={`billing-reversal-${paymentId}-effectiveOn`}
                                  role="alert">{reversalError('effectiveOn', paymentId)}</small
                                >{/if}</label
                            >
                            <label
                              ><span>{translate('Reason code')}</span><select
                                id={`billing-reversal-${paymentId}-reasonCode`}
                                name="reasonCode"
                                value={reversalDraft?.paymentId === paymentId
                                  ? reversalDraft.reasonCode
                                  : 'bank_return'}
                                aria-invalid={Boolean(reversalError('reasonCode', paymentId))}
                                aria-describedby={reversalError('reasonCode', paymentId)
                                  ? `billing-reversal-${paymentId}-reasonCode-error`
                                  : undefined}
                                ><option value="bank_return">{translate('Bank return')}</option
                                ><option value="duplicate">{translate('Duplicate')}</option><option
                                  value="entry_correction">{translate('Entry correction')}</option
                                ><option value="other">{translate('Other')}</option></select
                              >{#if reversalError('reasonCode', paymentId)}<small
                                  id={`billing-reversal-${paymentId}-reasonCode-error`}
                                  data-field-error-for={`billing-reversal-${paymentId}-reasonCode`}
                                  role="alert">{reversalError('reasonCode', paymentId)}</small
                                >{/if}</label
                            >
                            <label
                              ><span>{translate('Reason')}</span><input
                                id={`billing-reversal-${paymentId}-reason`}
                                name="reason"
                                value={reversalDraft?.paymentId === paymentId
                                  ? reversalDraft.reason
                                  : ''}
                                aria-invalid={Boolean(reversalError('reason', paymentId))}
                                aria-describedby={reversalError('reason', paymentId)
                                  ? `billing-reversal-${paymentId}-reason-error`
                                  : undefined}
                              />{#if reversalError('reason', paymentId)}<small
                                  id={`billing-reversal-${paymentId}-reason-error`}
                                  data-field-error-for={`billing-reversal-${paymentId}-reason`}
                                  role="alert">{reversalError('reason', paymentId)}</small
                                >{/if}</label
                            >
                            <input
                              type="hidden"
                              name="idempotencyKey"
                              value={`reversal-${String(payment.id ?? '')}-${String(payment.netAmountMinor ?? '0')}`}
                            />
                            <button type="submit" disabled={!reversalRecovery.canSubmit}
                              >{translate('Reverse payment')}</button
                            >
                          </form>
                        {/if}
                      </article>
                    {:else}
                      <p class="billing-section__empty">{translate('No payments recorded.')}</p>
                    {/each}
                    {#if (ledger.paymentReversals?.length ?? 0) > 0}
                      <div class="billing-section__reversal-table">
                        <table>
                          <caption>{translate('Immutable reversal history')}</caption>
                          <thead
                            ><tr
                              ><th scope="col">{translate('Payment')}</th><th scope="col"
                                >{translate('Amount')}</th
                              ><th scope="col">{translate('Effective date')}</th><th scope="col"
                                >{translate('Reason code')}</th
                              ><th scope="col">{translate('Reason')}</th></tr
                            ></thead
                          >
                          <tbody>
                            {#each ledger.paymentReversals ?? [] as reversal}
                              {@const originalPayment = (ledger.payments ?? []).find(
                                (payment) =>
                                  String(payment.id ?? '') ===
                                  String(reversal.originalPaymentId ?? ''),
                              )}
                              <tr
                                ><td>{paymentLabel(originalPayment)}</td><td
                                  >{formatMoney(
                                    reversal.amountMinor,
                                    String(reversal.currency ?? currency),
                                  )}</td
                                ><td>{calendarDateValue(reversal.effectiveAt)}</td><td
                                  >{controlledValue('status', reversal.reasonCode)}</td
                                ><td>{String(reversal.reason ?? '—')}</td></tr
                              >
                            {/each}
                          </tbody>
                        </table>
                      </div>
                    {/if}
                  </details>
                {/if}

                <div class="billing-section__invoice-actions">
                  <div class="billing-section__next-step">
                    <strong>{translate('Next step')}</strong>
                    <p>{nextStepCopy(invoiceStateValue, isCreditNote)}</p>
                  </div>
                  <div class="billing-section__invoice-toolbar">
                    <a
                      class="secondary-button"
                      href={`${base}/app/billing/invoices/${encodeURIComponent(invoiceId)}`}
                      >{translate('Preview')}</a
                    >
                    <span
                      class="billing-section__artifact-status"
                      data-invoice-pdf-status={pdfStatus}
                      data-invoice-pdf-preview={draftPreview ? 'preview' : undefined}
                      aria-live="polite"
                    >
                      {translate('PDF')} · {translate(
                        draftPreview
                          ? 'Preview'
                          : pdfStatus === 'unavailable'
                            ? 'Unavailable'
                            : pdfStatus,
                      )}
                    </span>
                    {#if draftPreview}
                      <p class="billing-section__artifact-note" data-invoice-preview-help>
                        {translate(
                          'Preview is available before issuance. The final PDF is generated after issuance.',
                        )}
                      </p>
                    {:else if pdfStatus === 'ready'}
                      {#if invoicePdfFailure?.id === invoiceId && invoicePdfFailure.surface === 'drawer'}
                        <div
                          data-invoice-pdf-problem="drawer"
                          onclick={(event) => onInvoicePdfRemedyClick(event, invoiceId, 'drawer')}
                          role="presentation"
                        >
                          <ProblemNotice
                            problem={invoicePdfFailure.problem}
                            kind="error"
                            remedyLinks={invoicePdfRemedyLinks}
                            {locale}
                          />
                        </div>
                      {/if}
                      <a
                        class="secondary-button"
                        href={`${base}/app/api/invoices/${encodeURIComponent(invoiceId)}/pdf`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${translate('Open PDF')}: ${invoiceTitle(invoice)}`}
                        aria-disabled={Boolean(invoicePdfBusyId)}
                        onclick={(event) =>
                          onInvoicePdfLinkClick(event, invoiceId, 'open', 'drawer')}
                        onauxclick={(event) =>
                          onInvoicePdfLinkClick(event, invoiceId, 'open', 'drawer')}
                        >{translate('Open PDF')}</a
                      >
                      <a
                        class="secondary-button"
                        href={`${base}/app/api/invoices/${encodeURIComponent(invoiceId)}/pdf`}
                        download
                        aria-label={`${translate('Download PDF')}: ${invoiceTitle(invoice)}`}
                        aria-disabled={Boolean(invoicePdfBusyId)}
                        onclick={(event) =>
                          onInvoicePdfLinkClick(event, invoiceId, 'download', 'drawer')}
                        onauxclick={(event) =>
                          onInvoicePdfLinkClick(event, invoiceId, 'download', 'drawer')}
                        >{translate('Download PDF')}</a
                      >
                      {#if invoicePdfOpenedId === invoiceId}
                        <p class="billing-section__artifact-note" role="status">
                          {translate('problem.invoice.pdfPreviewFallback')}
                        </p>
                      {/if}
                    {:else if pdfStatus === 'failed'}
                      <span class="billing-section__artifact-note" role="alert"
                        >{translate('Failed')}</span
                      >
                    {:else if pdfStatus === 'queued' || pdfStatus === 'running'}
                      <span class="billing-section__artifact-note" role="status"
                        >{translate('PDF')} · {translate(pdfStatus)}</span
                      >
                    {:else}
                      <span class="billing-section__artifact-note" role="status"
                        >{translate('Unavailable')}</span
                      >
                    {/if}
                  </div>
                  {#if !isAuditor && ['issued', 'sent', 'partially_paid', 'paid', 'overdue'].includes(invoiceStateValue)}
                    <details
                      class="billing-section__action-panel"
                      open={openSendInvoiceId === invoiceId || problemFor('emailInvoice', 'invoiceId', invoiceId)}
                      ontoggle={(event) => {
                        if (event.currentTarget.open) openSendInvoiceId = invoiceId;
                        else if (openSendInvoiceId === invoiceId) openSendInvoiceId = '';
                      }}
                    >
                      <summary>{translate('Send by email')}</summary>
                      {#if problemFor('emailInvoice', 'invoiceId', invoiceId)}
                        <ProblemNotice
                          problem={billingProblem!}
                          kind="error"
                          remedyLinks={problemRemedyLinks}
                        />
                      {/if}
                      {#if (data.invoiceEmailDeliveries ?? []).some((delivery) => delivery.invoiceId === invoiceId && delivery.status === 'uncertain')}
                        <ProblemNotice
                          problem={uncertainDeliveryWarning}
                          kind="warning"
                          remedyLinks={problemRemedyLinks}
                        />
                      {/if}
                      <!-- Álvaro 2026-12-04: no e-mail without the confirmation dialog (subject, text, attachment, To and CC). -->
                      <div class="billing-section__payment-form" data-billing-send>
                        <p>
                          {translate(
                            'You will see the exact email (recipients, subject, text and PDF) before anything is sent.',
                          )}
                        </p>
                        {#if openSendInvoiceId === invoiceId || problemFor('emailInvoice', 'invoiceId', invoiceId)}
                          {#key invoiceId}
                            <InvoiceSendPanel inline {invoiceId} {locale}
                              invoiceNumber={rowValue(invoice, 'invoice_number', 'invoiceNumber')}
                              pdfReady={pdfStatus === 'ready'}
                              canSendAgainAfterUnclear={String(data.user?.role ?? '') === 'owner_admin'} />

                          {/key}
                        {/if}
                      </div>
                      <div id="invoice-email-deliveries">
                        {#each (data.invoiceEmailDeliveries ?? []).filter((delivery) => delivery.invoiceId === invoiceId) as delivery}
                          <p role="status">
                            {delivery.recipient}: {translate(
                              delivery.status === 'uncertain'
                                ? 'Delivery uncertain; check mail server before retrying'
                                : delivery.status === 'accepted'
                                  ? 'Accepted by SMTP server'
                                  : delivery.status === 'sending'
                                    ? 'Email sending'
                                    : delivery.status === 'failed'
                                      ? 'Email failed; administrator action required'
                                      : delivery.status === 'retrying'
                                        ? 'Email delivery error; automatic retry pending'
                                        : 'Email queued',
                            )}
                          </p>
                        {/each}
                      </div>
                    </details>
                  {/if}
                  {#if historicalIssueMarkers}
                    <ProblemNotice
                      problem={historicalIssueMarkersProblem}
                      kind="error"
                      remedyLinks={{
                        review_invoice: {
                          label: translate('Review linked invoice'),
                          href: `${base}/app/billing/invoices/${encodeURIComponent(invoiceId)}`,
                        },
                      }}
                    />
                  {:else if isAuditor}
                    <span class="billing-section__read-only"
                      >{translate('Issued invoices are never changed; fix mistakes with a credit note')}</span
                    >
                  {:else if invoiceStateValue === 'draft'}
                    {#if problemFor('approveInvoice', 'invoiceId', invoiceId)}
                      <ProblemNotice
                        problem={billingProblem!}
                        kind="error"
                        remedyLinks={problemRemedyLinks}
                      />
                    {/if}
                    <form
                      method="POST"
                      action="?/approveInvoice"
                      use:recoverBillingForm={recoveryOptions(
                        'approveInvoice',
                        'invoiceId',
                        invoiceId,
                      )}
                    >
                      <input type="hidden" name="invoiceId" value={invoiceId} />
                      <button type="submit">{translate('Approve')}</button>
                    </form>
                    {#if problemFor('deleteInvoice', 'invoiceId', invoiceId)}
                      <ProblemNotice
                        problem={billingProblem!}
                        kind="error"
                        remedyLinks={problemRemedyLinks}
                      />
                    {/if}
                    {#if data.user.role === 'finance_admin' && financeDraftHasKnownLinkedLines(invoice)}
                      <!-- T48: a neutral note instead of a red error and a disabled discard form. -->
                      <p class="billing-section__read-only" data-finance-discard-owner-only>
                        {billingFixText(locale, 'financeDiscardOwnerOnly')}
                      </p>
                    {:else}
                      <ProblemNotice
                        problem={discardDraftWarning}
                        kind="warning"
                        remedyLinks={invoiceReviewRemedyLinks(invoiceId)}
                      />
                    {/if}
{#if !(data.user.role === 'finance_admin' && financeDraftHasKnownLinkedLines(invoice))}
                    <form
                      method="POST"
                      action="?/deleteInvoice"
                      use:recoverBillingForm={recoveryOptions(
                        'deleteInvoice',
                        'invoiceId',
                        invoiceId,
                      )}
                    >
                      <input type="hidden" name="version" value={invoice.version} />
                      <input type="hidden" name="invoiceId" value={invoiceId} />
                      <label
                        >{translate('Correction reason')}<input
                          name="reason"
                          maxlength="2000"
                        /></label
                      >
                      <button type="submit" class="danger">{translate('Discard draft')}</button>
                    </form>
                    {/if}
                  {:else if invoiceStateValue === 'approved'}
                    {#if problemFor('recalculateApprovedInvoice', 'invoiceId', invoiceId)}
                      <ProblemNotice
                        problem={billingProblem!}
                        kind="error"
                        remedyLinks={problemRemedyLinks}
                      />
                    {/if}
                    <form
                      method="POST"
                      action="?/recalculateApprovedInvoice"
                      use:recoverBillingForm={recoveryOptions(
                        'recalculateApprovedInvoice',
                        'invoiceId',
                        invoiceId,
                      )}
                    >
                      <input type="hidden" name="version" value={invoice.version} />
                      <input type="hidden" name="invoiceId" value={invoiceId} />
                      <label
                        >{translate('Recalculation reason')}<input
                          name="reason"
                          maxlength="2000"
                        /></label
                      >
                      <button type="submit">{translate('Recalculate and review draft')}</button>
                    </form>
                    {#if data.user.role === 'owner_admin'}
                      {#if problemFor('deleteInvoice', 'invoiceId', invoiceId)}
                        <ProblemNotice
                          problem={billingProblem!}
                          kind="error"
                          remedyLinks={problemRemedyLinks}
                        />
                      {/if}
                      <ProblemNotice
                        problem={discardApprovedWarning}
                        kind="warning"
                        remedyLinks={invoiceReviewRemedyLinks(invoiceId)}
                      />
                      <form
                        method="POST"
                        action="?/deleteInvoice"
                        use:recoverBillingForm={recoveryOptions(
                          'deleteInvoice',
                          'invoiceId',
                          invoiceId,
                        )}
                      >
                        <input type="hidden" name="version" value={invoice.version} />
                        <input type="hidden" name="invoiceId" value={invoiceId} />
                        <label
                          >{translate('Correction reason')}<input
                            name="reason"
                            maxlength="2000"
                          /></label
                        >
                        <button class="danger">{translate('Discard draft')}</button>
                      </form>
                    {/if}
                    {#if problemFor('issueInvoice', 'invoiceId', invoiceId)}
                      <ProblemNotice
                        problem={billingProblem!}
                        kind="error"
                        remedyLinks={problemRemedyLinks}
                      />
                    {/if}
                    <ProblemNotice
                      problem={issueInvoiceWarning}
                      kind="warning"
                      remedyLinks={problemRemedyLinks}
                    />
                    <form
                      method="POST"
                      action="?/issueInvoice"
                      class="billing-section__primary-form"
                      use:recoverBillingForm={recoveryOptions(
                        'issueInvoice',
                        'invoiceId',
                        invoiceId,
                      )}
                    >
                      <input type="hidden" name="invoiceId" value={invoiceId} />
                      <label
                        ><span>{translate('Report language')}</span><select name="reportLocale"
                          ><option value="en">EN</option><option value="pt">PT-BR</option><option
                            value="es">ES</option
                          ></select
                        ></label
                      >
                      <button type="submit">{translate('Issue invoice')}</button>
                    </form>
                  {:else if ['issued', 'sent', 'partially_paid', 'paid', 'overdue'].includes(invoiceStateValue) || paymentDraft?.invoiceId === invoiceId}
                    {#if isCreditNote && invoiceStateValue === 'overdue'}
                      {#if problemFor('restoreCreditNoteState', 'invoiceId', invoiceId)}
                        <ProblemNotice
                          problem={billingProblem!}
                          kind="error"
                          remedyLinks={problemRemedyLinks}
                        />
                      {/if}
                      <form
                        method="POST"
                        action="?/restoreCreditNoteState"
                        use:recoverBillingForm={recoveryOptions(
                          'restoreCreditNoteState',
                          'invoiceId',
                          invoiceId,
                        )}
                      >
                        <input type="hidden" name="invoiceId" value={invoiceId} />
                        <p>
                          {translate(
                            'A credit note cannot be overdue. Restore its issued status before accounting finalization.',
                          )}
                        </p>
                        <button type="submit">{translate('Restore credit note status')}</button>
                      </form>
                    {/if}
                    {#if isCreditNote}
                      <p class="billing-section__timeline-note">
                        {translate(
                          'A credit balance is not a customer payment. Use the ledger to review it.',
                        )}
                      </p>
                      <a
                        class="secondary-button"
                        href={`${base}/app/ledger?project=${encodeURIComponent(rowValue(invoice, 'project_id', 'projectId'))}`}
                        >{translate('Review credit in ledger')} <DirectionIcon /></a
                      >
                    {:else if canRecordPayment || paymentDraft?.invoiceId === invoiceId}
                      <details
                        class="billing-section__action-panel"
                        open={paymentDraft?.invoiceId === invoiceId}
                      >
                        <summary>{translate('Record payment')}</summary>
                        <p>
                          {translate(
                            'Record money received from the client. That is the only path that counts as collected.',
                          )}
                        </p>
                        {#if paymentDraft?.invoiceId === invoiceId && paymentFieldErrors.length > 1}
                          <div
                            data-ui="validation-summary"
                            data-billing-payment-summary
                            tabindex="-1"
                            role="alert"
                          >
                            <strong>{translate('Check the highlighted fields')}</strong>
                            <ul>
                              {#each paymentFieldErrors as field (field.name)}
                                <li>
                                  <a href={`#billing-payment-${field.name}`}
                                    >{translate(field.label)}: {field.message}</a
                                  >
                                </li>
                              {/each}
                            </ul>
                          </div>
                        {/if}
                        <form
                          method="POST"
                          action="?/recordPayment"
                          class="billing-section__payment-form"
                          use:enhance={(input) =>
                            confirmBeforeSubmit(() =>
                              billingFixText(locale, 'confirmRecordPayment', {
                                amount: `${String(input.formData.get('amount') ?? '')} ${rowValue(invoice, 'currency')}`.trim(),
                              }),
                            )(input)}
                          use:rememberReversalScroll
                        >
                          <input type="hidden" name="viewportScrollY" value="0" />
                          <input type="hidden" name="drawerScrollTop" value="0" />
                          <input type="hidden" name="invoiceId" value={invoiceId} />
                          <label
                            ><span>{translate('Payment amount')}</span><input
                              id="billing-payment-amount"
                              name="amount"
                              inputmode="decimal"
                              type="number"
                              min="0.01"
                              step="0.01"
                              max={minorToDecimal(
                                ledger?.outstandingMinor ??
                                  rowValue(invoice, 'total_minor', 'totalMinor'),
                              )}
                              value={paymentDraft?.invoiceId === invoiceId
                                ? paymentDraft.amount
                                : ''}
                              aria-invalid={Boolean(paymentError('amount'))}
                              aria-describedby={paymentError('amount')
                                ? 'billing-payment-amount-error'
                                : undefined}
                              required
                            />{#if paymentError('amount')}<small
                                id="billing-payment-amount-error"
                                data-field-error-for="billing-payment-amount"
                                role="alert">{paymentError('amount')}</small
                              >{/if}</label
                          >
                          <label
                            ><span>{translate('Currency')}</span><input
                              id="billing-payment-currency"
                              name="currency"
                              value={currency}
                              readonly
                              aria-readonly="true"
                              aria-invalid={Boolean(paymentError('currency'))}
                              aria-describedby={paymentError('currency')
                                ? 'billing-payment-currency-error'
                                : undefined}
                              required
                            />{#if paymentError('currency')}<small
                                id="billing-payment-currency-error"
                                data-field-error-for="billing-payment-currency"
                                role="alert">{paymentError('currency')}</small
                              >{/if}</label
                          >
                          <label
                            ><span>{translate('Received on')}</span><input
                              id="billing-payment-receivedOn"
                              name="receivedOn"
                              type="date"
                              value={paymentDraft?.invoiceId === invoiceId
                                ? paymentDraft.receivedOn
                                : todayIso}
                              aria-invalid={Boolean(paymentError('receivedOn'))}
                              aria-describedby={paymentError('receivedOn')
                                ? 'billing-payment-receivedOn-error'
                                : undefined}
                              required
                            />{#if paymentError('receivedOn')}<small
                                id="billing-payment-receivedOn-error"
                                data-field-error-for="billing-payment-receivedOn"
                                role="alert">{paymentError('receivedOn')}</small
                              >{/if}</label
                          >
                          <label
                            ><span>{translate('Payment reference / note')}</span><input
                              id="billing-payment-reference"
                              name="reference"
                              value={paymentDraft?.invoiceId === invoiceId
                                ? paymentDraft.reference
                                : ''}
                              aria-invalid={Boolean(paymentError('reference'))}
                              aria-describedby={paymentError('reference')
                                ? 'billing-payment-reference-error'
                                : undefined}
                              required
                            />{#if paymentError('reference')}<small
                                id="billing-payment-reference-error"
                                data-field-error-for="billing-payment-reference"
                                role="alert">{paymentError('reference')}</small
                              >{/if}</label
                          >
                          <input
                            name="idempotencyKey"
                            type="hidden"
                            value={rowValue(invoice, 'paymentCommandToken') ||
                              `payment-${invoiceId}-${currency}`}
                          />
                          <button type="submit" disabled={!canRecordPayment || paymentRetryBlocked}
                            >{translate('Record payment')}</button
                          >
                        </form>
                      </details>
                    {/if}
                    <details
                      class="billing-section__action-panel"
                      open={problemFor('createInvoiceAdjustment', 'originalInvoiceId', invoiceId)}
                    >
                      <summary>{translate('Create adjustment')}</summary>
                      <p>
                        {translate(
                          'Open a credit or debit draft. The issued bill stays unchanged.',
                        )}
                      </p>
                      {#if problemFor('createInvoiceAdjustment', 'originalInvoiceId', invoiceId)}
                        <div data-billing-invoice-problem>
                          <ProblemNotice
                            problem={billingProblem!}
                            kind="error"
                            remedyLinks={problemRemedyLinks}
                          />
                        </div>
                      {/if}
                      <ProblemNotice
                        problem={adjustmentWarning}
                        kind="warning"
                        remedyLinks={problemRemedyLinks}
                      />
                      <form
                        method="POST"
                        action="?/createInvoiceAdjustment"
                        class="billing-section__payment-form"
                        use:recoverBillingForm={recoveryOptions(
                          'createInvoiceAdjustment',
                          'originalInvoiceId',
                          invoiceId,
                        )}
                      >
                        <input type="hidden" name="originalInvoiceId" value={invoiceId} />
                        <label
                          ><span>{translate('Adjustment type')}</span><select name="adjustmentType"
                            ><option value="credit">{translate('Credit')}</option><option
                              value="debit">{translate('Debit')}</option
                            ><option value="correction">{translate('Correction')}</option></select
                          ></label
                        >
                        <label
                          ><span>{translate('Adjustment amount')}</span><input
                            name="amount"
                            inputmode="decimal"
                            type="number"
                            min="0.01"
                            step="0.01"
                            required
                          /></label
                        >
                        <label
                          ><span>{translate('Adjustment reason')}</span><input
                            name="reason"
                          /></label
                        >
                        <button type="submit">{translate('Create adjustment')}</button>
                      </form>
                    </details>
                    {#if canVoidInvoice || invoiceStateValue === 'issued'}
                      <details
                        class="billing-section__action-panel"
                        open={problemFor('sendInvoice', 'invoiceId', invoiceId) ||
                          problemFor('voidInvoice', 'invoiceId', invoiceId)}
                      >
                        <summary>{translate('More actions')}</summary>
                        {#if invoiceStateValue === 'issued'}
                          <p>
                            {translate(
                              'Mark sent records a manual delivery only. It does not send an email.',
                            )}
                          </p>
                          {#if problemFor('sendInvoice', 'invoiceId', invoiceId)}
                            <ProblemNotice
                              problem={billingProblem!}
                              kind="error"
                              remedyLinks={problemRemedyLinks}
                            />
                          {/if}
                          <form
                            method="POST"
                            action="?/sendInvoice"
                            use:recoverBillingForm={recoveryOptions(
                              'sendInvoice',
                              'invoiceId',
                              invoiceId,
                            )}
                          >
                            <input type="hidden" name="invoiceId" value={invoiceId} />
                            <input
                              type="hidden"
                              name="idempotencyKey"
                              value={`send-${invoiceId}`}
                            />
                            <button type="submit">{translate('Mark sent')}</button>
                          </form>
                        {/if}
                        {#if canVoidInvoice}
                          {#if problemFor('voidInvoice', 'invoiceId', invoiceId)}
                            <div data-billing-invoice-problem>
                              <ProblemNotice
                                problem={billingProblem!}
                                kind="error"
                                remedyLinks={problemRemedyLinks}
                              />
                            </div>
                          {/if}
                          <form
                            method="POST"
                            action="?/voidInvoice"
                            class="billing-section__payment-form"
                            use:recoverBillingForm={recoveryOptions(
                              'voidInvoice',
                              'invoiceId',
                              invoiceId,
                            )}
                          >
                            <input type="hidden" name="invoiceId" value={invoiceId} />
                            <input
                              type="hidden"
                              name="idempotencyKey"
                              value={`void-${invoiceId}`}
                            />
                            <label
                              ><span>{translate('Void reason')}</span><input
                                name="reason"
                              /></label
                            >
                            <button type="submit" class="danger">{translate('Void')}</button>
                          </form>
                        {/if}
                      </details>
                    {/if}
                  {:else if invoiceStateValue === 'void' && canManageBilling && !isCreditNote && rowValue(invoice, 'period_start') && rowValue(invoice, 'period_end')}
                    <p>{quickInvoiceText(locale, 'voidHelp')}</p>
                    <a
                      class="primary-button"
                      data-invoice-create-replacement
                      href={`${base}/app/billing?${new URLSearchParams({
                        project: rowValue(invoice, 'project_id'),
                        newInvoice: '1',
                        periodStart: rowValue(invoice, 'period_start'),
                        periodEnd: rowValue(invoice, 'period_end'),
                        ...(rowValue(invoice, 'billing_rule_id')
                          ? { billingRuleId: rowValue(invoice, 'billing_rule_id') }
                          : {}),
                        replaces: invoiceId,
                        lang: locale,
                      })}`}
                      data-sveltekit-reload>{quickInvoiceText(locale, 'createReplacement')}</a
                    >
                  {:else}
                    <span class="billing-section__read-only"
                      >{translate('No lifecycle action available')}</span
                    >
                  {/if}
                </div>
              </article>
            </ResponsiveSheet>
          {/if}
        </div>
      {:else}
        <div class="billing-section__empty" role="status">
          <strong>{translate('No invoices match this view.')}</strong>
          <span
            >{translate(
              canManageBilling
                ? 'Adjust filters or build a draft from an authorized billing stream.'
                : 'billing.invoiceRegister.readOnlyEmptyHelp',
            )}</span
          >
        </div>
      {/if}
    </SectionCard>
  {/if}
</div>

<style>
  .billing-section__saved-stream :global(.record-facts dd) {
    white-space: normal;
    overflow-wrap: anywhere;
    text-overflow: clip;
  }
  [data-tax-profile-directory] :global(.record-facts dd),
  [data-tax-profile-directory] :global(.ui-card-heading),
  [data-tax-components] li {
    min-width: 0;
    white-space: normal;
    overflow-wrap: anywhere;
    overflow: visible;
    text-overflow: clip;
  }

  .billing-section__issuer-mobile-label {
    display: none;
  }

  .billing-section__issuer-directory {
    grid-column: 1 / -1;
    min-width: 0;
  }

  .billing-section__issuer-group-summary {
    display: block;
    color: var(--portal-muted, #5f5d58);
  }

  .billing-section__issuer-chips {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .billing-section__issuer-chip {
    min-width: 2.75rem;
    min-height: 2.75rem;
    padding: 0 0.75rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font-weight: 600;
  }

  .billing-section__issuer-chip[aria-pressed='true'] {
    border-color: var(--portal-accent, #53524c);
    background: color-mix(in srgb, var(--portal-accent, #53524c) 10%, transparent);
  }

  .billing-section__settings-directory {
    grid-column: 1 / -1;
    min-width: 0;
  }

  .billing-section__directory-toolbar,
  .billing-section__directory-row-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0.75rem 0;
  }

  .billing-section__directory-row-actions {
    margin: 0;
  }

  .billing-section__directory-toolbar button,
  .billing-section__directory-row-actions button {
    min-height: 2.75rem;
  }

  .billing-section__directory-table {
    min-width: 52rem;
  }

  .billing-section__directory-table td {
    max-width: 18rem;
    overflow-wrap: anywhere;
  }

  .billing-section__directory-editor {
    min-width: 0;
    margin-top: 1rem;
    padding: 1rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.65rem;
    overflow-wrap: anywhere;
  }

  .billing-section__issuer-table th:last-child,
  .billing-section__issuer-table td:last-child {
    width: 21rem;
  }

  .billing-section__issuer-table .billing-section__config-form {
    grid-template-columns: minmax(0, 1fr);
  }

  .billing-section__table {
    width: 100%;
    border-collapse: collapse;
  }

  .billing-section .billing-section__invoice-list .billing-section__invoice-register {
    width: 100%;
    table-layout: auto;
    min-width: 62rem;
  }
  .billing-section__invoice-register th,
  .billing-section__invoice-register td {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .billing-section__invoice-register td:nth-child(5),
  .billing-section__invoice-register td:nth-child(6) {
    white-space: nowrap;
    overflow-wrap: normal;
    padding-inline: 0.5rem;
  }
  .billing-section__invoice-register td {
    font-size: 0.8125rem;
  }
  .billing-section__invoice-register td:last-child button {
    padding: 0.5rem;
    font-size: 0.8125rem;
    overflow-wrap: normal;
  }
  .billing-section__invoice-register td :global([data-ui='status-badge']) {
    overflow-wrap: normal;
  }

  .billing-section__rule-mobile-label {
    display: none;
  }

  .billing-section__table th,
  .billing-section__table td {
    padding: 0.65rem 0.7rem;
    border-bottom: 1px solid var(--portal-border, #dfdedc);
    text-align: left;
    vertical-align: top;
  }

  .billing-section__table td small {
    display: block;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
  }


  .billing-section__table td .billing-section__period-form {
    margin-bottom: 0.5rem;
  }

  .billing-section__table thead th {
    position: sticky;
    top: 0;
    background: var(--portal-surface, #fff);
    font-size: 0.8125rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .billing-section__table tbody tr:hover {
    background: color-mix(in srgb, var(--portal-accent, #53524c) 6%, #fff);
  }

  .billing-section__project-name {
    display: block;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    font-weight: 500;
  }

  .billing-section__stream-create-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .billing-section__stream-row-actions {
    display: grid;
    gap: 0.45rem;
    min-width: 10rem;
    margin-top: 0.55rem;
  }

  .billing-section__stream-row-actions button {
    width: 100%;
    white-space: normal;
    text-align: start;
  }

  .billing-section__stream-editor-feedback {
    margin: 0.65rem 0;
    padding: 0.75rem 0.9rem;
    border: 1px solid var(--portal-border-strong, #c4c4bf);
    border-inline-start: 0.3rem solid var(--portal-accent, #53524c);
    border-radius: 0.55rem;
    background: var(--portal-surface-muted, #f7f7f4);
    color: var(--portal-ink, #20201d);
    line-height: 1.5;
  }

  .billing-section__stream-editor-feedback--error {
    border-inline-start-color: var(--portal-danger, #a40f18);
  }

  .billing-section__stream-editor-disclosure > summary {
    box-sizing: border-box;
    width: fit-content;
    margin: 0 0 0.75rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--portal-border-strong, #c4c4bf);
    border-radius: 0.5rem;
    color: var(--portal-ink, #20201d);
    cursor: pointer;
    font-weight: 700;
    list-style: none;
  }

  .billing-section__stream-editor-disclosure > summary::-webkit-details-marker {
    display: none;
  }

  .billing-section__stream-editor-surface {
    display: grid;
    gap: 1rem;
    min-width: 0;
    padding: 0 0 0.5rem;
  }

  .billing-section__stream-editor-heading {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(18rem, 0.8fr);
    align-items: start;
    gap: 1rem;
    padding-bottom: 0.8rem;
    border-bottom: 1px solid var(--portal-border, #dfdedc);
  }

  .billing-section__stream-editor-heading h2 {
    margin: 0;
    font-size: clamp(1.3rem, 2vw, 1.8rem);
    line-height: 1.2;
  }

  .billing-section__stream-editor-heading p,
  .billing-section__stream-editor-panel > p {
    margin: 0.45rem 0 0;
    color: var(--portal-muted, #67675f);
    line-height: 1.5;
  }

  .billing-section__stream-editor-context {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem 1rem;
    margin: 0;
    padding: 0.75rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.6rem;
    background: var(--portal-surface-muted, #f7f7f4);
  }

  .billing-section__stream-editor-context > div {
    min-width: 0;
  }

  .billing-section__stream-editor-context dt {
    color: var(--portal-muted, #67675f);
    font-size: 0.75rem;
    font-weight: 750;
    text-transform: uppercase;
  }

  .billing-section__stream-editor-context dd {
    margin: 0.15rem 0 0;
    overflow-wrap: anywhere;
    font-weight: 650;
  }

  .billing-section__stream-editor-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.6fr) minmax(15rem, 0.8fr);
    align-items: start;
    gap: 1rem;
  }

  .billing-section__stream-editor-panel {
    display: grid;
    align-content: start;
    gap: 0.8rem;
    min-width: 0;
    padding: 1rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.7rem;
    background: var(--portal-surface, #fff);
  }

  .billing-section__stream-editor-panel h3 {
    margin: 0;
    font-size: 1.1rem;
  }

  .billing-section__stream-editor-form {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.8rem 1rem;
    padding: 0.25rem 0 0;
    border: 0;
  }

  .billing-section__stream-editor-form > label {
    display: grid;
    align-content: start;
    gap: 0.35rem;
    min-width: 0;
  }

  .billing-section__stream-editor-form > label > span {
    font-weight: 650;
  }

  .billing-section__stream-editor-form > label small,
  .billing-section__field-origin {
    display: block;
    margin: 0;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .billing-section__stream-editor-form .billing-section__checkbox {
    display: grid !important;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.35rem 0.6rem !important;
    grid-column: 1 / -1;
  }

  .billing-section__stream-editor-form .billing-section__checkbox input[type='checkbox'] {
    grid-row: span 2;
    margin-top: 0.2rem;
  }

  .billing-section__stream-editor-form .billing-section__checkbox small {
    grid-column: 2;
  }

  .billing-section__stream-editor-grouping,
  .billing-section__stream-editor-actions {
    grid-column: 1 / -1;
  }

  .billing-section__stream-editor-grouping {
    display: grid;
    gap: 0.4rem;
    padding: 0.65rem 0.75rem;
    border-inline-start: 0.2rem solid var(--portal-border-strong, #c4c4bf);
    background: var(--portal-surface-muted, #f7f7f4);
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    line-height: 1.45;
  }

  .billing-section__stream-editor-grouping p {
    margin: 0;
  }

  .billing-section__stream-editor-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    padding-top: 0.5rem;
  }

  .billing-section__stream-editor-actions button {
    min-height: 2.75rem;
  }

  .billing-section__stream-editor-lifecycle-action {
    scroll-margin-top: 1rem;
  }

  .billing-section__stream-editor-lifecycle-action form {
    margin-top: 0.45rem;
  }

  .billing-section__stream-editor-lifecycle :global([data-ui='problem-notice']) {
    margin-bottom: 0.7rem;
  }

  .billing-section__invoice-wizard dd small {
    display: block;
    margin-top: 0.25rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    line-height: 1.4;
  }

  .billing-section__direct-draft-entry {
    display: grid;
    gap: 0.65rem;
    margin-top: 0.65rem;
  }

  .billing-section__direct-draft-entry > summary {
    width: fit-content;
    min-height: 2.75rem;
    box-sizing: border-box;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--portal-border-strong, #c4c4bf);
    border-radius: 0.5rem;
    color: var(--portal-ink, #20201d);
    cursor: pointer;
    font-size: 0.82rem;
    font-weight: 750;
    list-style: none;
  }

  .billing-section__direct-draft-entry > summary::-webkit-details-marker {
    display: none;
  }

  .billing-section__stream-guidance {
    max-width: 58rem;
    margin: 0;
    color: var(--portal-muted, #67675f);
    font-size: 0.875rem;
  }

  .billing-section__section-intro-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.6rem;
  }

  .billing-section__section-intro-actions > span {
    color: var(--portal-muted, #67675f);
    font-variant-numeric: tabular-nums;
    font-weight: 750;
  }

  .billing-section__directories {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
    margin-bottom: 1.25rem;
  }

  .billing-section__drawer-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-bottom: 0.85rem;
  }

  .billing-section__drawer-tabs button {
    min-height: 2.75rem;
    padding: 0.4rem 0.8rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 999px;
    background: #fff;
    color: var(--portal-ink, #20201d);
    font: inherit;
    font-weight: 650;
  }

  .billing-section__drawer-tabs button:hover {
    background: var(--portal-ink, #20201d);
    border-color: var(--portal-ink, #20201d);
    color: #fff;
  }

  .billing-section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    container-name: billing-section;
    container-type: inline-size;
    gap: 1.25rem;
  }

  .billing-section > * {
    min-width: 0;
  }

  .billing-section__workspace {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .billing-section__workspace-tab {
    min-height: 2.75rem;
    padding: 0.55rem 1rem;
    border: 1px solid var(--portal-line, #e1e1de);
    border-radius: 999px;
    background: #fff;
    color: var(--portal-ink, #20201d);
    font-weight: 650;
  }

  .billing-section__workspace-tab--active,
  .billing-section__workspace-tab[aria-selected='true'] {
    background: var(--portal-ink, #20201d);
    border-color: var(--portal-ink, #20201d);
    color: #fff;
  }

  .billing-section__workspace-tab:focus-visible {
    outline: 2px solid var(--portal-accent, #706e66);
    outline-offset: 2px;
  }

  .billing-section__context {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
  }

  .billing-section__context > div {
    min-width: 0;
  }

  .billing-section__context p:last-child {
    max-width: 48rem;
    margin: 0.4rem 0 0;
    color: var(--portal-muted, #67675f);
  }

  .billing-section__read-only {
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    font-weight: 700;
  }

  .billing-section :global([data-ui='status-badge'][data-invoice-status='issued']),
  .billing-section :global([data-ui='status-badge'][data-invoice-status='sent']),
  .billing-section :global([data-ui='status-badge'][data-invoice-status='partially_paid']) {
    color: #585750;
    border-color: #9d9b94;
    background: #efefed;
  }

  .billing-section :global([data-ui='status-badge'][data-invoice-status='paid']) {
    color: #17663a;
    border-color: #4da876;
    background: #dff4e5;
  }

  .billing-section :global([data-ui='status-badge'][data-invoice-status='draft']) {
    color: #63625b;
    border-color: #bcbbb6;
    background: #f3f3f2;
  }

  .billing-section :global([data-ui='status-badge'][data-invoice-status='void']),
  .billing-section :global([data-ui='status-badge'][data-invoice-status='voided']) {
    color: #8a252b;
    border-color: #cb6d72;
    background: #fbe4e4;
  }

  .billing-section :global([data-ui='status-badge'][data-invoice-status='credited']),
  .billing-section :global([data-ui='status-badge'][data-invoice-status='credit_note']),
  .billing-section :global([data-ui='status-badge'][data-invoice-status='credit']) {
    color: #80520b;
    border-color: #d6a54b;
    background: #fff1cc;
  }

  .billing-section__issue-blocker,
  .billing-section__row-blocker {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.9rem 1rem;
    border: 1px solid
      color-mix(in srgb, var(--portal-danger, #b42318) 44%, var(--portal-border, #dfdedc));
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--portal-danger, #b42318) 7%, var(--portal-surface, #fff));
  }

  .billing-section__issue-blocker > div,
  .billing-section__row-blocker {
    display: grid;
    gap: 0.25rem;
  }

  .billing-section__issue-blocker span,
  .billing-section__row-blocker span {
    color: var(--portal-muted, #67675f);
    font-size: 0.86rem;
  }

  .billing-section__issue-blocker a,
  .billing-section__row-blocker a {
    color: var(--portal-accent, #53524c);
    font-weight: 750;
    white-space: nowrap;
  }








  .billing-section__filters {
    display: grid;
    grid-template-columns: minmax(16rem, 2fr) minmax(12rem, 1fr) minmax(12rem, 1fr) auto;
    align-items: end;
    gap: 0.75rem;
    padding: 0.9rem 1rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--portal-surface, #fff) 92%, var(--portal-wash, #f2f2f1));
  }

  .billing-section__filters label,
  .billing-section__config-form label,
  .billing-section__inline-form label,
  .billing-section__period-form label,
  .billing-section__payment-form label,
  .billing-section__invoice-actions > form > label {
    display: grid;
    gap: 0.35rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    font-weight: 650;
  }

  .billing-section__filters input,
  .billing-section__filters select,
  .billing-section__config-form input,
  .billing-section__config-form select,
  .billing-section__config-form textarea,
  .billing-section__inline-form input,
  .billing-section__inline-form select,
  .billing-section__period-form input,
  .billing-section__period-form select,
  .billing-section__payment-form input,
  .billing-section__payment-form select,
  .billing-section__invoice-actions input,
  .billing-section__invoice-actions select {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.75rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--portal-border-strong, #c4c4bf);
    border-radius: 0.5rem;
    background: var(--portal-surface, #fff);
    color: var(--portal-ink, #20201d);
    font: inherit;
  }

  .billing-section__filters button,
  .billing-section__config button,
  .billing-section__rule-actions button,
  .billing-section__invoice-actions button,
  .billing-section__invoice-actions a,
  .billing-section__payment-form button,
  .billing-section__rule-editor summary {
    min-height: 2.75rem;
  }

  .billing-section__config {
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.75rem;
    background: var(--portal-surface, #fff);
  }

  .billing-section__config > summary {
    box-sizing: border-box;
    width: fit-content;
    margin: 0.9rem;
    cursor: pointer;
    list-style: none;
  }

  .billing-section__config > summary::-webkit-details-marker,
  .billing-section__rule-editor > summary::-webkit-details-marker,
  .billing-section__payment-history > summary::-webkit-details-marker {
    display: none;
  }

  .billing-section__config-body {
    display: grid;
    gap: 1rem;
    padding: 0 1rem 1rem;
    border-top: 1px solid var(--portal-border, #dfdedc);
  }

  .billing-section__config-body > .billing-section__config-form[data-billing-new-stream] {
    order: 0;
  }

  .billing-section__config-body > .billing-section__config-compact-grid {
    order: 1;
  }

  .billing-section__config-body > .billing-section__directories {
    order: 2;
  }

  .billing-section__config-heading h3,
  .billing-section__config-form h4 {
    margin: 0;
    color: var(--portal-ink, #20201d);
  }

  .billing-section__config-heading p,
  .billing-section__setup-help,
  .billing-section__section-intro p {
    margin: 0.35rem 0 0;
    color: var(--portal-muted, #67675f);
  }

  .billing-section__setup-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem;
  }

  .billing-section__setup-actions button {
    min-height: 2.75rem;
    padding: 0.5rem 0.9rem;
    border: 1px solid var(--portal-border-strong, #c4c4bf);
    border-radius: 999px;
    background: var(--portal-surface, #fff);
    color: var(--portal-ink, #20201d);
    cursor: pointer;
    font: inherit;
    font-weight: 700;
  }

  .billing-section__setup-actions button[aria-pressed='true'] {
    border-color: var(--portal-accent, #53524c);
    background: var(--portal-accent, #53524c);
    color: #fff;
  }

  .billing-section__config-form {
    scroll-margin-top: 6rem;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.75rem;
    padding: 1rem 0;
    border-bottom: 1px solid var(--portal-border, #dfdedc);
  }

  .billing-section__config-form h4,
  .billing-section__config-form > p,
  .billing-section__config-form > button {
    grid-column: 1 / -1;
  }

  .billing-section__issuer-table summary {
    min-height: 2.75rem;
    padding: 0.5rem 0;
    box-sizing: border-box;
    cursor: pointer;
  }

  .billing-section__field-group {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: start;
    gap: 0.75rem;
    min-width: 0;
    margin: 0;
    padding: 0.85rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.65rem;
  }

  .billing-section__field-group legend {
    grid-column: 1 / -1;
    padding: 0 0.15rem;
    color: var(--portal-ink, #20201d);
    font-weight: 750;
  }

  .billing-section__field-group > p,
  .billing-section__field-group > .billing-section__no-tax-warning,
  .billing-section__field-group > button {
    grid-column: 1 / -1;
  }

  .billing-section__field-group > p {
    margin: 0;
    color: var(--portal-muted, #67675f);
    line-height: 1.5;
  }

  .billing-section__no-tax-warning {
    min-width: 0;
  }

  .billing-section__no-tax-warning :global([data-ui='problem-notice']) {
    box-sizing: border-box;
    width: 100%;
  }

  .billing-section__creation-modes {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
    margin-bottom: 1rem;
  }

  .billing-section__creation-modes button {
    display: grid;
    gap: 0.3rem;
    min-height: 5.25rem;
    padding: 0.8rem 0.9rem;
    border: 1px solid var(--portal-border-strong, #c4c4bf);
    border-radius: 0.65rem;
    background: var(--portal-surface, #fff);
    color: var(--portal-ink, #20201d);
    cursor: pointer;
    font: inherit;
    text-align: left;
  }

  .billing-section__creation-modes button:hover,
  .billing-section__creation-mode--active {
    border-color: var(--portal-accent, #53524c) !important;
    background: color-mix(in srgb, var(--portal-accent, #53524c) 8%, #fff) !important;
  }

  .billing-section__creation-modes button span {
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    line-height: 1.4;
  }

  .billing-section__creation-context {
    display: grid;
    gap: 0.2rem;
    margin: 0 0 1rem;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.6rem;
    background: var(--portal-surface-muted, #f7f7f4);
  }

  .billing-section__creation-context > span {
    color: var(--portal-muted, #67675f);
    font-size: 0.75rem;
    font-weight: 750;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .billing-section__creation-context > a {
    color: var(--portal-accent, #53524c);
    font-weight: 750;
  }

  .billing-section__creation-context > small {
    color: var(--portal-muted, #67675f);
  }

  .billing-section__record-stream-edit {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    margin-top: 0.25rem;
  }

  .billing-section__record-stream-edit > span {
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    line-height: 1.4;
  }

  .billing-section__record-stream-edit > button {
    flex: 0 0 auto;
    min-height: 2.75rem;
  }

  .billing-section__creation-resume {
    margin: 0 0 1rem;
    color: var(--portal-muted, #67675f);
  }

  .billing-section__creation-surface[hidden] {
    display: none;
  }

  .billing-section__config-form [hidden] {
    display: none;
  }

  .billing-section__config-form textarea {
    min-height: 5rem;
    resize: vertical;
  }

  .billing-section__checkbox {
    display: flex !important;
    align-items: center;
    gap: 0.5rem !important;
    min-height: 2.75rem;
  }

  .billing-section__checkbox input {
    width: auto;
    min-height: auto;
  }

  .billing-section__config-compact-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }

  .billing-section__config-compact-grid .billing-section__config-form {
    grid-template-columns: 1fr;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.65rem;
    padding: 0.9rem;
  }

  .billing-section__section-intro {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .billing-section__section-intro > span {
    color: var(--portal-muted, #67675f);
    font-variant-numeric: tabular-nums;
    font-weight: 750;
  }

  .billing-section__rule-list,
  .billing-section__invoice-list {
    display: grid;
    gap: 0.75rem;
  }

  .billing-section__invoice {
    display: grid;
    gap: 0.9rem;
    padding: 1rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.7rem;
    background: var(--portal-surface, #fff);
  }

  .billing-section__rule-editor[open] {
    width: 100%;
    min-width: 0;
  }

  .billing-section__invoice-heading > div {
    display: grid;
    gap: 0.25rem;
  }

  .billing-section__invoice small,
  .billing-section__payment-row small {
    color: var(--portal-muted, #67675f);
  }

  .billing-section__rule-editor > summary,
  .billing-section__payment-history > summary,
  .billing-section__action-panel > summary,
  .billing-section__close-sources > summary {
    box-sizing: border-box;
    width: fit-content;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--portal-border-strong, #c4c4bf);
    border-radius: 0.5rem;
    color: var(--portal-ink, #20201d);
    cursor: pointer;
    font-size: 0.82rem;
    font-weight: 750;
    list-style: none;
  }

  .billing-section__rule-actions {
    box-sizing: border-box;
    display: grid;
    gap: 0.8rem;
    width: min(48rem, 100%);
    min-width: 0;
    margin-top: 0.65rem;
    padding: 0.85rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.65rem;
    background: var(--portal-wash, #f9f9f8);
  }

  .billing-section__inline-form,
  .billing-section__period-form,
  .billing-section__payment-form {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.65rem;
  }

  .billing-section__period-warning {
    flex: 1 1 100%;
    width: 100%;
  }

  .billing-section__inline-form > label,
  .billing-section__period-form > label,
  .billing-section__payment-form > label {
    flex: 1 1 10rem;
  }

  .billing-section__invoice-heading {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .billing-section__invoice-dates {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.65rem;
  }

  .billing-section__invoice-dates > div {
    display: grid;
    gap: 0.25rem;
    padding: 0.65rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.5rem;
  }

  .billing-section__invoice-dates span,
  .billing-section__invoice-ledger span {
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
  }

  .billing-section__invoice-dates strong,
  .billing-section__invoice-ledger strong {
    font-variant-numeric: tabular-nums;
  }

  .billing-section__timeline-note {
    margin: -0.2rem 0 0;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
  }

  .billing-section__planning-form {
    padding: 0.8rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.65rem;
    background: var(--portal-wash, #f9f9f8);
  }

  .billing-section__planning-attempt-note {
    margin: 0 0 0.65rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.875rem;
  }

  .billing-section__planning-form fieldset {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .billing-section__planning-form legend {
    padding: 0;
    color: var(--portal-ink, #20201d);
    font-weight: 750;
  }

  .billing-section__planning-form p {
    max-width: 58rem;
    margin: 0;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
  }

  .billing-section__planning-fields {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: end;
    gap: 0.65rem;
  }

  .billing-section__planning-fields label {
    display: grid;
    gap: 0.35rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    font-weight: 650;
  }

  .billing-section__planning-fields input {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.75rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--portal-border-strong, #c4c4bf);
    border-radius: 0.5rem;
    background: var(--portal-surface, #fff);
    color: var(--portal-ink, #20201d);
    font: inherit;
  }

  .billing-section__planning-fields button {
    min-height: 2.75rem;
  }

  .billing-section__invoice-ledger,
  .billing-section__history-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 1.25rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
  }

  .billing-section__payment-history {
    display: grid;
    gap: 0.75rem;
  }

  .billing-section__payment-row {
    display: grid;
    gap: 0.7rem;
    padding: 0.75rem;
    border-left: 3px solid var(--portal-border-strong, #c4c4bf);
    background: var(--portal-wash, #f9f9f8);
  }

  .billing-section__payment-row > div:first-child {
    display: grid;
    gap: 0.25rem;
  }

  .billing-section__lifecycle {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .billing-section__lifecycle-step {
    padding: 0.35rem 0.75rem;
    border-radius: 999px;
    background: var(--portal-wash, #f9f9f8);
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    font-weight: 750;
  }

  .billing-section__lifecycle-step[data-lifecycle-status='done'] {
    background: #efefed;
    color: #585750;
  }

  .billing-section__lifecycle-step[data-lifecycle-status='current'] {
    background: var(--portal-ink, #20201d);
    color: #fff;
  }

  .billing-section__invoice-actions {
    display: grid;
    gap: 0.85rem;
    padding-top: 0.35rem;
    border-top: 1px solid var(--portal-border, #dfdedc);
  }

  .billing-section__next-step {
    display: grid;
    gap: 0.35rem;
    padding: 0.85rem 0.95rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.65rem;
    background: var(--portal-wash, #f9f9f8);
  }

  .billing-section__next-step p {
    margin: 0;
    color: var(--portal-muted, #67675f);
    max-width: 48rem;
  }

  .billing-section__invoice-toolbar,
  .billing-section__primary-form,
  .billing-section__invoice-actions > form {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.65rem;
  }

  .billing-section__invoice-toolbar [data-invoice-pdf-problem],
  .billing-section__invoice-toolbar .billing-section__artifact-note[role='status'] {
    flex-basis: 100%;
    min-width: 0;
  }

  .billing-section__invoice-actions form > label,
  .billing-section__payment-form > label {
    min-width: 11rem;
  }

  .billing-section__payment-form [data-field-error-for] {
    display: block;
    margin-block-start: 0.25rem;
    color: var(--ja-danger, #a40f18);
    font-size: 0.82rem;
    font-weight: 700;
  }

  .billing-section__payment-form [aria-invalid='true'] {
    border-color: var(--ja-danger, #a40f18);
  }

  .billing-section :global([data-billing-recovery-error]) {
    display: block;
    margin-block-start: 0.25rem;
    color: var(--ja-danger, #a40f18);
    font-size: 0.82rem;
    font-weight: 700;
  }

  .billing-section :global([data-billing-recovery-invalid]) {
    border-color: var(--ja-danger, #a40f18);
  }

  .billing-section :global([data-billing-recovery-summary]) {
    display: grid;
    gap: 0.35rem;
    padding: 0.75rem;
    border: 1px solid var(--ja-danger, #a40f18);
    border-radius: 0.5rem;
    color: var(--ja-danger, #a40f18);
  }

  .billing-section__action-panel,
  .billing-section__close-sources {
    display: grid;
    gap: 0.65rem;
  }

  .billing-section__action-panel[open],
  .billing-section__close-sources[open] {
    padding: 0.85rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.65rem;
    background: var(--portal-wash, #f9f9f8);
  }

  .billing-section__action-panel p,
  .billing-section__close-sources p {
    margin: 0;
    color: var(--portal-muted, #67675f);
    font-size: 0.82rem;
    max-width: 48rem;
  }

  .billing-section__reversal-table {
    overflow-x: auto;
  }

  .billing-section__reversal-table table {
    width: 100%;
    border-collapse: collapse;
  }

  .billing-section__reversal-table th,
  .billing-section__reversal-table td {
    padding: 0.65rem;
    border-bottom: 1px solid var(--portal-border, #dfdedc);
    text-align: left;
    vertical-align: top;
  }

  .billing-section__reversal-table th {
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .billing-section__empty {
    display: grid;
    gap: 0.3rem;
    padding: 1.25rem 0.5rem;
    color: var(--portal-muted, #67675f);
    text-align: center;
  }

  .billing-section__invoice-wizard {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    min-width: 0;
    width: 100%;
  }

  .billing-section__invoice-wizard > * {
    min-width: 0;
    max-width: 100%;
  }

  .billing-section__invoice-wizard select {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }

  .billing-section__wizard-mobile-progress {
    display: none;
  }

  .billing-section__invoice-wizard label {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
  }
  .billing-section__invoice-wizard input,
  .billing-section__invoice-wizard select {
    width: 100%;
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
  }
  .billing-section__wizard-reference {
    min-width: 0;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.5rem;
    padding: 0.5rem 0.6rem;
  }
  .billing-section__wizard-reference > p {
    margin: 0.25rem 0 0.4rem;
    color: var(--portal-muted, #67675f);
    font-size: 0.8125rem;
    line-height: 1.3;
  }
  .billing-section__wizard-detail-group {
    display: grid;
    gap: 0.25rem;
    margin-top: 0.45rem;
  }
  .billing-section__wizard-detail-group > span {
    font-weight: 650;
  }
  .billing-section__wizard-detail-group > div {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .billing-section__wizard-detail-group button {
    min-height: 2.75rem;
    max-width: 100%;
    padding: 0.4rem 0.55rem;
    white-space: normal;
    text-align: left;
    font-size: 0.8125rem;
    line-height: 1.2;
  }
  .billing-section__invoice-wizard [data-invoice-detail] {
    padding: 1rem;
    border: 1px solid var(--portal-border, #dfdedc);
    border-radius: 0.5rem;
    scroll-margin-top: 1rem;
    overflow-wrap: anywhere;
  }
  .billing-section__invoice-wizard [data-invoice-detail]:focus-visible,
  .billing-section__wizard-reference button:focus-visible {
    outline: 2px solid var(--portal-accent, #53524c);
    outline-offset: 3px;
  }
  .billing-section__wizard-progress {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .billing-section__wizard-progress button {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    width: 100%;
    padding: 0.55rem;
    border: 1px solid var(--portal-border, #dfdedc);
    background: var(--portal-wash, #f9f9f8);
    color: var(--portal-ink, #20201d);
    text-align: left;
  }

  .billing-section__wizard-progress li[aria-current='step'] button {
    border-color: var(--portal-accent, #53524c);
    background: color-mix(in srgb, var(--portal-accent, #53524c) 10%, white);
  }

  .billing-section__wizard-progress span {
    display: inline-grid;
    place-items: center;
    min-width: 1.45rem;
    min-height: 1.45rem;
    border-radius: 999px;
    background: var(--portal-ink, #20201d);
    color: white;
    font-size: 0.8125rem;
  }

  .billing-section__invoice-wizard section,
  .billing-section__invoice-wizard dl {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
    min-width: 0;
  }

  .billing-section__invoice-wizard section > * {
    min-width: 0;
  }

  .billing-section__invoice-wizard section > h3,
  .billing-section__invoice-wizard section > p,
  .billing-section__invoice-wizard dl,
  .billing-section__invoice-wizard dd {
    margin: 0;
  }

  .billing-section__invoice-wizard dl > div {
    display: grid;
    grid-template-columns: minmax(8rem, 0.4fr) 1fr;
    gap: 0.6rem;
    padding-bottom: 0.5rem;
    border-bottom: 1px solid var(--portal-border, #dfdedc);
  }

  .billing-section__invoice-wizard dt {
    color: var(--portal-muted, #67675f);
  }

  .billing-section__wizard-fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }

  .billing-section__wizard-actions {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--portal-border, #dfdedc);
  }

  .billing-section__automation-blocker {
    color: var(--portal-danger, #9f2430);
  }

  .billing-section__effective-note {
    max-width: 48rem;
    margin: 0;
    color: var(--portal-muted, #67675f);
  }

  .billing-section button:focus-visible,
  .billing-section a:focus-visible,
  .billing-section input:focus-visible,
  .billing-section select:focus-visible,
  .billing-section textarea:focus-visible,
  .billing-section summary:focus-visible {
    outline: 3px solid color-mix(in srgb, var(--portal-accent, #53524c) 32%, transparent);
    outline-offset: 2px;
  }

  @media (max-width: 52rem) {
    .billing-section__stream-editor-heading,
    .billing-section__stream-editor-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .billing-section__stream-editor-context {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .billing-section__filters {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .billing-section__filters label:first-child,
    .billing-section__filters button {
      grid-column: 1 / -1;
    }

    .billing-section__config-form,
    .billing-section__config-compact-grid {
      grid-template-columns: 1fr 1fr;
    }

    .billing-section__field-group {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .billing-section__invoice-dates {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @container billing-section (max-width: 50rem) {
    .billing-section__filters {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .billing-section__filters label:first-child,
    .billing-section__filters button {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 760px) {
    .billing-section__stream-editor-form {
      grid-template-columns: minmax(0, 1fr);
    }

    .billing-section__stream-editor-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .billing-section__stream-editor-context {
      grid-template-columns: minmax(0, 1fr);
    }

    .billing-section__rule-list .billing-section__table,
    .billing-section__rule-list .billing-section__table tbody,
    .billing-section__rule-list .billing-section__table tr,
    .billing-section__rule-list .billing-section__table td {
      display: block;
      box-sizing: border-box;
      width: 100%;
      min-width: 0;
    }

    .billing-section__rule-list .billing-section__table thead {
      display: none;
    }

    .billing-section__rule-list .billing-section__table tbody tr {
      margin-bottom: 0.75rem;
      padding: 0.5rem;
      border: 1px solid var(--portal-border, #dfdedc);
      border-radius: 0.65rem;
    }

    .billing-section__rule-list .billing-section__table td {
      padding: 0.35rem 0.5rem;
      border: 0;
    }

    .billing-section__rule-mobile-label {
      display: block;
      margin-bottom: 0.2rem;
      color: var(--portal-muted, #67675f);
      font-size: 0.8125rem;
      font-weight: 700;
    }

    .billing-section__issuer-table,
    .billing-section__issuer-table tbody,
    .billing-section__issuer-table tr,
    .billing-section__issuer-table td {
      display: block;
      box-sizing: border-box;
      width: 100%;
      min-width: 0;
    }

    .billing-section__issuer-table thead {
      display: none;
    }

    .billing-section__issuer-table tbody tr {
      margin-bottom: 0.75rem;
      padding: 0.5rem;
      border: 1px solid var(--portal-border, #dfdedc);
      border-radius: 0.65rem;
    }

    .billing-section__issuer-table td {
      padding: 0.35rem 0.5rem;
      border: 0;
    }

    .billing-section__issuer-table th:last-child,
    .billing-section__issuer-table td:last-child {
      width: 100%;
    }

    .billing-section__issuer-mobile-label {
      display: block;
      color: var(--portal-muted, #67675f);
      font-size: 0.8125rem;
      font-weight: 700;
    }

    .billing-section__issuer-table td details,
    .billing-section__issuer-table td :global([data-ui='problem-notice']) {
      box-sizing: border-box;
      width: 100%;
      min-width: 0;
    }

    .billing-section__context,
    .billing-section__invoice-heading {
      align-items: flex-start;
      flex-direction: column;
    }

    .billing-section__workspace {
      display: grid;
      grid-template-columns: 1fr;
    }

    .billing-section__setup-actions {
      display: grid;
      grid-template-columns: 1fr;
    }

    .billing-section__setup-actions button {
      width: 100%;
    }

    .billing-section__workspace-tab {
      width: 100%;
    }


    .billing-section__filters,
    .billing-section__config-form,
    .billing-section__config-compact-grid,
    .billing-section__field-group,
    .billing-section__directories,
    .billing-section__invoice-dates,
    .billing-section__planning-fields,
    .billing-section__wizard-fields {
      grid-template-columns: 1fr;
    }

    .billing-section__invoice-wizard dl > div {
      grid-template-columns: minmax(0, 1fr);
      gap: 0.25rem;
    }

    .billing-section__wizard-progress button {
      flex-direction: column;
      align-items: flex-start;
      height: 100%;
      font-size: 0.8125rem;
      overflow-wrap: anywhere;
    }
    .billing-section__wizard-mobile-progress {
      display: block;
      margin: 0;
      color: var(--portal-muted, #67675f);
    }

    .billing-section__filters label:first-child,
    .billing-section__filters button,
    .billing-section__config-form h4,
    .billing-section__config-form > button {
      grid-column: auto;
    }

    .billing-section__config > summary,
    .billing-section__invoice-toolbar > a,
    .billing-section__invoice-actions > form,
    .billing-section__invoice-actions > form > button,
    .billing-section__invoice-actions > form > label,
    .billing-section__primary-form,
    .billing-section__rule-editor,
    .billing-section__rule-editor > summary {
      width: 100%;
    }

    .billing-section__config > summary {
      width: calc(100% - 1.8rem);
    }

    .billing-section__rule-actions,
    .billing-section__inline-form,
    .billing-section__period-form,
    .billing-section__payment-form,
    .billing-section__invoice-actions > form {
      display: grid;
      min-width: 0;
      width: 100%;
    }

    .billing-section__invoice-actions > form > label,
    .billing-section__inline-form > label,
    .billing-section__period-form > label,
    .billing-section__payment-form > label {
      min-width: 0;
      width: 100%;
    }

    .billing-section__issue-blocker,
    .billing-section__row-blocker {
      flex-direction: column;
    }

    .billing-section__section-intro-actions {
      justify-content: flex-start;
    }

    .billing-section__creation-modes {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.5rem;
      margin-bottom: 0.65rem;
    }

    .billing-section__creation-modes button {
      min-height: 0;
      gap: 0.2rem;
      padding: 0.55rem;
    }

    .billing-section__creation-modes button strong {
      font-size: 0.8125rem;
      line-height: 1.2;
    }

    .billing-section__creation-modes button span {
      font-size: 0.7rem;
      line-height: 1.25;
    }

    .billing-section__record-stream-edit {
      align-items: stretch;
      flex-direction: column;
      gap: 0.4rem;
    }

    .billing-section__record-stream-edit > button {
      width: 100%;
    }

    .billing-section__wizard-mobile-progress {
      display: none;
    }

    .billing-section__wizard-reference {
      padding: 0.4rem;
    }

    .billing-section__wizard-detail-group {
      margin-top: 0.35rem;
    }

    .billing-section__wizard-detail-group > span {
      font-size: 0.75rem;
    }

    .billing-section__wizard-detail-group > div {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.3rem;
    }

    .billing-section__wizard-detail-group button {
      min-height: 2.75rem;
      padding: 0.3rem 0.35rem;
      font-size: 0.7rem;
    }

    .billing-section__stream-create-actions {
      display: grid;
      grid-template-columns: 1fr;
    }

    .billing-section__stream-row-actions,
    .billing-section__stream-row-actions button {
      width: 100%;
      min-width: 0;
    }

    .billing-section__stream-create-actions button,
    .billing-section__direct-draft-entry > summary {
      width: 100%;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .billing-section * {
      scroll-behavior: auto;
    }
  }
  .billing-section__invoice-register td.billing-section__num small {
    display: block;
    white-space: normal;
  }
  .billing-section__profit-link {
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    font-variant-numeric: tabular-nums;
    color: var(--ja-link, #0b5cad);
    text-decoration: underline;
    cursor: pointer;
  }
  .billing-section__profit-link--negative,
  .billing-section__finance-negative {
    color: #b42318;
    font-weight: 700;
  }
  .billing-section__finance-warn {
    color: #8a4b00;
    font-weight: 600;
  }
  .billing-section__finance-tag {
    display: inline-block;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: #fff4e5;
    color: #8a4b00;
    font-size: 0.8rem;
    font-weight: 600;
  }
  .billing-section__invoice-profit {
    display: grid;
    gap: 0.6rem;
    margin: 0.75rem 0;
    padding: 0.75rem;
    border: 1px solid var(--ja-line, #d9dee5);
    border-radius: 12px;
    min-width: 0;
  }
  .billing-section__invoice-profit dl {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.5rem;
    margin: 0;
  }
  .billing-section__invoice-profit dt {
    font-size: 0.85rem;
    color: var(--ja-steel, #5b6573);
  }
  .billing-section__invoice-profit dd {
    margin: 0;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .billing-section__finance-note {
    margin: 0;
    color: var(--ja-steel, #5b6573);
  }
  .billing-section__invoice-register .billing-section__num {
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .billing-section__invoice-register td {
    vertical-align: top;
  }
  .billing-section__invoice-register td:nth-child(3),
  .billing-section__invoice-register td:nth-child(9),
  .billing-section__invoice-register td:last-child {
    white-space: nowrap;
  }
  .billing-section__invoice-register td:nth-child(2),
  .billing-section__invoice-register th:nth-child(2) {
    min-width: 12rem;
  }
  .billing-section__invoice-register td:first-child {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .billing-section__client {
    display: block;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .billing-section__project-line {
    display: block;
    color: var(--ja-text-secondary, #57574f);
    overflow-wrap: anywhere;
  }
  .billing-section__filter-chip {
    align-self: end;
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    padding: 0 0.75rem;
    border-radius: 999px;
    background: var(--ja-surface-raised, #eeeee9);
    font-size: 0.8rem;
    font-weight: 700;
  }
</style>
