<script lang="ts">
  import { base } from '$app/paths';
  import { invalidateAll } from '$app/navigation';
  import type { PortalLocale } from '$lib/portal-i18n';
  import { currencyChoices, currencyOptionLabel } from '$lib/portal/currencies';

  let { locale, currency, projectId, issuerId, display, openStream, onChanged }: {
    locale: PortalLocale;
    currency: string;
    projectId: string;
    issuerId?: string | null;
    display?: string;
    openStream?: () => void;
    /** Called after the project's invoice currency changed (re-price the composer). */
    onChanged?: (currency: string) => void | Promise<void>;
  } = $props();
  const id = $props.id();
  let open = $state(false);
  let panel: HTMLSpanElement;

  type Issuer = { id: string; code: string; name: string; canIssue: boolean; hasBank: boolean; sameCompany: boolean; startsTooLate: boolean; usable: boolean };
  type Check = {
    projectVersion: number;
    current: string;
    target: string;
    blockers: Array<{ code: string; count: number }>;
    streams: number;
    issuer: { currentId: string | null; currentName: string | null; required: boolean; choices: Issuer[]; suggested: string | null };
    tax: {
      needed: boolean;
      currentName: string | null;
      choices: Array<{ id: string; name: string; basisPoints: number; legalEntityId: string | null }>;
      suggested: Record<string, string | null>;
    };
    rates: { inTarget: number; inCurrent: number; entryRates: number };
    payKept: number;
    owner: boolean;
    confirmationRequired: boolean;
    consequences: {
      issuedInvoices: number;
      issuedTotals: Array<{ currency: string; totalMinor: string }>;
      openInvoices: number;
      lockedOpenInvoices?: Array<{ id: string; reason: string }>;
      unbilledReceipts: number;
      billedReceipts: number;
      settlements: number;
      periodsInProgress: number;
      financialRecords: number;
      appliesFrom: string | null;
      strandedHours: number;
      strandedReceipts: number;
    };
  };

  let selected = $state('');
  let check = $state<Check | null>(null);
  let checking = $state(false);
  let saving = $state(false);
  let problem = $state('');
  let done = $state('');
  let issuerChoice = $state('');
  let taxChoice = $state('');
  let confirmed = $state(false);
  let controller: AbortController | null = null;
  const api = `${base}/app/api/billing/stream-currency`;
  const target = $derived(selected || currency);

  const translations = {
    en: {
      title: 'Invoice currency',
      info: 'Client hourly rates and invoice totals use the billing stream’s currency, set from the project. Its issuer and tax profile must use the same currency.',
      receipts: 'Keep the original currency on each receipt. Confirm its converted value before billing it to the client.',
      projectBilling: 'Project billing',
      streamSettings: 'Billing stream settings',
      issuerSettings: 'Issuer settings',
      conversions: 'Review receipt conversions',
      invoiceIn: 'Invoice in',
      checking: 'Checking what changes…',
      cannot: (cur: string) => `This project can’t switch to ${cur}:`,
      blockers: {
        same_currency: () => 'It already invoices in this currency.',
        project_inactive: () => 'The project is closed or archived.',
        open_invoice: (n: number) => `It has ${n} open invoice draft${n === 1 ? '' : 's'}. Finish or delete ${n === 1 ? 'it' : 'them'} first.`,
        issued_invoice: (n: number) => `It already issued ${n} invoice${n === 1 ? '' : 's'} in its currency. Only the owner can change its currency now.`,
        financial_history: () => 'It already has amounts recorded in its currency (classified receipts, pay or cost records). Only the owner can change its currency now.',
        period_in_progress: () => 'A billing period is in progress. Close it first.',
        no_issuer: (_n: number, cur: string) => `No issuing company can invoice in ${cur} yet. Add ${cur} to your company in issuer settings.`,
        open_invoice_locked: (n: number) => `${n} unissued invoice${n === 1 ? ' has' : 's have'} a number, a kept PDF or a payment and can’t be discarded. Void ${n === 1 ? 'it' : 'them'} first.`,
      } as Record<string, (n: number, cur: string) => string>,
      changes: (cur: string, streams: number) =>
        streams
          ? `The project and its ${streams === 1 ? 'billing stream' : `${streams} billing streams`} invoice in ${cur} from now on.`
          : `The project invoices in ${cur} from now on.`,
      issuer: 'Issuer',
      noBank: (cur: string) => `This issuer has no ${cur} bank details yet; invoices print without them.`,
      addBank: 'Add bank details',
      addCurrency: (cur: string) => `Add ${cur} to your company`,
      tax: 'Tax profile',
      noTax: 'No tax',
      noTaxProfile: (cur: string, name: string | null) =>
        `No ${cur} tax profile matches ${name ?? 'the current one'}. Choose one, or invoice without tax until you add one.`,
      taxSettings: 'Tax profiles',
      ratesTarget: (cur: string) => `${cur} hourly rates already exist for this project and will be used.`,
      ratesNone: (cur: string, old: string, n: number) =>
        n
          ? `Hourly rates are not converted: the ${n} ${old} rate${n === 1 ? '' : 's'} stop${n === 1 ? 's' : ''} applying. Each person’s hours will ask for a ${cur} rate on this invoice.`
          : `No hourly rates yet. Each person’s hours will ask for a ${cur} rate on this invoice.`,
      entryRates: (old: string, n: number) => `${n} hour entr${n === 1 ? 'y' : 'ies'} with their own ${old} rate will ask for a new rate too.`,
      pay: (old: string) => `People on the project keep being paid in ${old}.`,
      amounts: (cur: string) => `Other amounts on the project (budget, PO cap, fixed fee, per diems) keep their numbers and are read in ${cur}.`,
      use: (cur: string) => `Use ${cur} for this project’s invoices`,
      moneyTitle: (old: string) => `This project already has money recorded in ${old}:`,
      issued: (n: number, old: string) => `${n} issued invoice${n === 1 ? '' : 's'} stay${n === 1 ? 's' : ''} in ${old} with ${n === 1 ? 'its' : 'their'} totals, payments and credit notes unchanged.`,
      drafts: (n: number, cur: string) => `${n} open draft${n === 1 ? '' : 's'} will be discarded; ${n === 1 ? 'its' : 'their'} hours and receipts return to “not invoiced” so you can rebuild ${n === 1 ? 'it' : 'them'} in ${cur}.`,
      kept: (n: number, old: string) => `${n} unsent invoice${n === 1 ? '' : 's'} with a number, PDF or payment stay${n === 1 ? 's' : ''} as ${n === 1 ? 'it is' : 'they are'}, in ${old}.`,
      receiptsReset: (n: number, cur: string) => `${n} receipt${n === 1 ? '' : 's'} not invoiced yet lose${n === 1 ? 's' : ''} ${n === 1 ? 'its' : 'their'} converted amount and must be converted to ${cur} again (Money › Currency conversions or this invoice).`,
      receiptsBilled: (n: number) => `${n} receipt${n === 1 ? '' : 's'} already invoiced stay${n === 1 ? 's' : ''} as billed.`,
      settled: (n: number, old: string) => `${n} approved or settled pay record${n === 1 ? '' : 's'} stay${n === 1 ? 's' : ''} in ${old}.`,
      periods: (n: number) => `${n} billing period${n === 1 ? '' : 's'} in progress keep ${n === 1 ? 'its' : 'their'} dates; totals are rebuilt in the new currency.`,
      appliesFrom: (cur: string, day: string, old: string) => `This project invoices in ${cur} from ${day}. Days before that stay in ${old}: what is already invoiced keeps ${old}, and no new invoice can include those days.`,
      stranded: (h: number, r: number, old: string) => `${h} hour entr${h === 1 ? 'y' : 'ies'} and ${r} receipt${r === 1 ? '' : 's'} dated before that are not invoiced yet and can no longer be invoiced (their days are already invoiced in ${old}).`,
      reports: (old: string, cur: string) => `Project totals and profit for this project will add ${old} and ${cur} amounts together.`,
      ownerOnly: 'Only the owner can change the currency of a project that already has money recorded.',
      understand: (old: string, cur: string) => `I understand: what is already invoiced stays in ${old}, and this project invoices in ${cur} from now on.`,
      saving: 'Saving…',
      saved: (cur: string) => `This project now invoices in ${cur}.`,
      denied: 'Only Finance or the owner can change the invoice currency.',
      failed: 'The currency could not be checked. Try again.',
    },
    es: {
      title: 'Moneda de la factura',
      info: 'Las tarifas por hora del cliente y los totales de la factura usan la moneda del proyecto asignada al flujo de facturación. El emisor y el perfil fiscal deben usar esa misma moneda.',
      receipts: 'Conserva la moneda original de cada recibo. Confirma su importe convertido antes de facturarlo al cliente.',
      projectBilling: 'Facturación del proyecto',
      streamSettings: 'Configuración del flujo de facturación',
      issuerSettings: 'Configuración del emisor',
      conversions: 'Revisar conversiones de recibos',
      invoiceIn: 'Facturar en',
      checking: 'Comprobando qué cambia…',
      cannot: (cur: string) => `Este proyecto no puede pasar a ${cur}:`,
      blockers: {
        same_currency: () => 'Ya factura en esta moneda.',
        project_inactive: () => 'El proyecto está cerrado o archivado.',
        open_invoice: (n: number) => `Tiene ${n} borrador${n === 1 ? '' : 'es'} de factura abierto${n === 1 ? '' : 's'}. Termínalo${n === 1 ? '' : 's'} o elimínalo${n === 1 ? '' : 's'} primero.`,
        issued_invoice: (n: number) => `Ya emitió ${n} factura${n === 1 ? '' : 's'} en su moneda. Ahora solo el propietario puede cambiar su moneda.`,
        financial_history: () => 'Ya tiene importes registrados en su moneda (recibos clasificados, pagos o costes). Ahora solo el propietario puede cambiar su moneda.',
        period_in_progress: () => 'Hay un periodo de facturación en curso. Ciérralo primero.',
        no_issuer: (_n: number, cur: string) => `Ningún emisor puede facturar en ${cur} todavía. Añade ${cur} a tu empresa en la configuración del emisor.`,
        open_invoice_locked: (n: number) => `${n} factura${n === 1 ? '' : 's'} sin emitir tiene${n === 1 ? '' : 'n'} número, PDF guardado o cobro y no se puede${n === 1 ? '' : 'n'} descartar. Anúla${n === 1 ? 'la' : 'las'} primero.`,
      } as Record<string, (n: number, cur: string) => string>,
      changes: (cur: string, streams: number) =>
        streams
          ? `El proyecto y ${streams === 1 ? 'su flujo de facturación' : `sus ${streams} flujos de facturación`} facturan en ${cur} a partir de ahora.`
          : `El proyecto factura en ${cur} a partir de ahora.`,
      issuer: 'Emisor',
      noBank: (cur: string) => `Este emisor aún no tiene datos bancarios en ${cur}; las facturas se imprimen sin ellos.`,
      addBank: 'Añadir datos bancarios',
      addCurrency: (cur: string) => `Añadir ${cur} a tu empresa`,
      tax: 'Perfil fiscal',
      noTax: 'Sin impuestos',
      noTaxProfile: (cur: string, name: string | null) =>
        `Ningún perfil fiscal en ${cur} coincide con ${name ?? 'el actual'}. Elige uno o factura sin impuestos hasta que añadas uno.`,
      taxSettings: 'Perfiles fiscales',
      ratesTarget: (cur: string) => `Ya existen tarifas por hora en ${cur} para este proyecto y se usarán.`,
      ratesNone: (cur: string, old: string, n: number) =>
        n
          ? `Las tarifas por hora no se convierten: ${n === 1 ? 'la tarifa' : `las ${n} tarifas`} en ${old} dejan de aplicarse. Las horas de cada persona pedirán una tarifa en ${cur} en esta factura.`
          : `Aún no hay tarifas por hora. Las horas de cada persona pedirán una tarifa en ${cur} en esta factura.`,
      entryRates: (old: string, n: number) => `${n} registro${n === 1 ? '' : 's'} de horas con tarifa propia en ${old} también pedirá${n === 1 ? '' : 'n'} una tarifa nueva.`,
      pay: (old: string) => `Las personas del proyecto siguen cobrando en ${old}.`,
      amounts: (cur: string) => `Los demás importes del proyecto (presupuesto, límite de la OC, precio fijo, dietas) mantienen sus cifras y se leen en ${cur}.`,
      use: (cur: string) => `Usar ${cur} en las facturas de este proyecto`,
      moneyTitle: (old: string) => `Este proyecto ya tiene importes registrados en ${old}:`,
      issued: (n: number, old: string) => `${n} factura${n === 1 ? '' : 's'} emitida${n === 1 ? '' : 's'} sigue${n === 1 ? '' : 'n'} en ${old}, con sus totales, cobros y abonos sin cambios.`,
      drafts: (n: number, cur: string) => `Se descartará${n === 1 ? '' : 'n'} ${n} borrador${n === 1 ? '' : 'es'} abierto${n === 1 ? '' : 's'}; sus horas y recibos vuelven a “sin facturar” para rehacerlo${n === 1 ? '' : 's'} en ${cur}.`,
      kept: (n: number, old: string) => `${n === 1 ? 'Se conserva' : 'Se conservan'} tal cual, en ${old}, ${n} factura${n === 1 ? '' : 's'} sin enviar con número, PDF o pago.`,
      receiptsReset: (n: number, cur: string) => `${n} recibo${n === 1 ? '' : 's'} sin facturar pierde${n === 1 ? '' : 'n'} su importe convertido y hay que convertirlo${n === 1 ? '' : 's'} de nuevo a ${cur} (Dinero › Conversiones de moneda o esta factura).`,
      receiptsBilled: (n: number) => `${n} recibo${n === 1 ? '' : 's'} ya facturado${n === 1 ? '' : 's'} se queda${n === 1 ? '' : 'n'} como se facturó.`,
      settled: (n: number, old: string) => `${n} pago${n === 1 ? '' : 's'} aprobado${n === 1 ? '' : 's'} o liquidado${n === 1 ? '' : 's'} sigue${n === 1 ? '' : 'n'} en ${old}.`,
      periods: (n: number) => `${n} periodo${n === 1 ? '' : 's'} de facturación en curso mantiene${n === 1 ? '' : 'n'} sus fechas; los totales se rehacen en la nueva moneda.`,
      appliesFrom: (cur: string, day: string, old: string) => `Este proyecto factura en ${cur} desde el ${day}. Los días anteriores se quedan en ${old}: lo ya facturado sigue en ${old} y ninguna factura nueva puede incluir esos días.`,
      stranded: (h: number, r: number, old: string) => `${h} registro${h === 1 ? '' : 's'} de horas y ${r} recibo${r === 1 ? '' : 's'} anteriores sin facturar ya no se podrán facturar (sus días ya están facturados en ${old}).`,
      reports: (old: string, cur: string) => `Los totales y el beneficio de este proyecto sumarán importes en ${old} y ${cur}.`,
      ownerOnly: 'Solo el propietario puede cambiar la moneda de un proyecto que ya tiene importes registrados.',
      understand: (old: string, cur: string) => `Entiendo: lo ya facturado sigue en ${old} y este proyecto factura en ${cur} a partir de ahora.`,
      saving: 'Guardando…',
      saved: (cur: string) => `Este proyecto ahora factura en ${cur}.`,
      denied: 'Solo Finanzas o el propietario pueden cambiar la moneda de la factura.',
      failed: 'No se pudo comprobar la moneda. Inténtalo de nuevo.',
    },
    pt: {
      title: 'Moeda da fatura',
      info: 'As tarifas horárias do cliente e os totais da fatura usam a moeda do projeto atribuída ao fluxo de faturação. O emitente e o perfil fiscal têm de usar essa mesma moeda.',
      receipts: 'Mantém a moeda original de cada recibo. Confirma o valor convertido antes de o faturar ao cliente.',
      projectBilling: 'Faturação do projeto',
      streamSettings: 'Definições do fluxo de faturação',
      issuerSettings: 'Definições do emitente',
      conversions: 'Rever conversões de recibos',
      invoiceIn: 'Faturar em',
      checking: 'A verificar o que muda…',
      cannot: (cur: string) => `Este projeto não pode passar para ${cur}:`,
      blockers: {
        same_currency: () => 'Já fatura nesta moeda.',
        project_inactive: () => 'O projeto está fechado ou arquivado.',
        open_invoice: (n: number) => `Tem ${n} rascunho${n === 1 ? '' : 's'} de fatura aberto${n === 1 ? '' : 's'}. Conclui-${n === 1 ? 'o' : 'os'} ou elimina-${n === 1 ? 'o' : 'os'} primeiro.`,
        issued_invoice: (n: number) => `Já emitiu ${n} fatura${n === 1 ? '' : 's'} na sua moeda. Agora só o proprietário pode mudar a moeda.`,
        financial_history: () => 'Já tem valores registados na sua moeda (recibos classificados, pagamentos ou custos). Agora só o proprietário pode mudar a moeda.',
        period_in_progress: () => 'Há um período de faturação em curso. Fecha-o primeiro.',
        no_issuer: (_n: number, cur: string) => `Nenhum emitente pode faturar em ${cur} ainda. Adiciona ${cur} à tua empresa nas definições do emitente.`,
        open_invoice_locked: (n: number) => `${n} fatura${n === 1 ? '' : 's'} por emitir tem${n === 1 ? '' : ''} número, PDF guardado ou pagamento e não pode ser descartada. Anula-${n === 1 ? 'a' : 'as'} primeiro.`,
      } as Record<string, (n: number, cur: string) => string>,
      changes: (cur: string, streams: number) =>
        streams
          ? `O projeto e ${streams === 1 ? 'o seu fluxo de faturação' : `os seus ${streams} fluxos de faturação`} faturam em ${cur} a partir de agora.`
          : `O projeto fatura em ${cur} a partir de agora.`,
      issuer: 'Emitente',
      noBank: (cur: string) => `Este emitente ainda não tem dados bancários em ${cur}; as faturas são impressas sem eles.`,
      addBank: 'Adicionar dados bancários',
      addCurrency: (cur: string) => `Adicionar ${cur} à tua empresa`,
      tax: 'Perfil fiscal',
      noTax: 'Sem imposto',
      noTaxProfile: (cur: string, name: string | null) =>
        `Nenhum perfil fiscal em ${cur} corresponde a ${name ?? 'o atual'}. Escolhe um ou fatura sem imposto até adicionares um.`,
      taxSettings: 'Perfis fiscais',
      ratesTarget: (cur: string) => `Já existem tarifas horárias em ${cur} para este projeto e serão usadas.`,
      ratesNone: (cur: string, old: string, n: number) =>
        n
          ? `As tarifas horárias não são convertidas: ${n === 1 ? 'a tarifa' : `as ${n} tarifas`} em ${old} deixam de se aplicar. As horas de cada pessoa vão pedir uma tarifa em ${cur} nesta fatura.`
          : `Ainda não há tarifas horárias. As horas de cada pessoa vão pedir uma tarifa em ${cur} nesta fatura.`,
      entryRates: (old: string, n: number) => `${n} registo${n === 1 ? '' : 's'} de horas com tarifa própria em ${old} também ${n === 1 ? 'vai' : 'vão'} pedir uma tarifa nova.`,
      pay: (old: string) => `As pessoas do projeto continuam a ser pagas em ${old}.`,
      amounts: (cur: string) => `Os outros valores do projeto (orçamento, limite da OC, preço fixo, ajudas de custo) mantêm os números e passam a ler-se em ${cur}.`,
      use: (cur: string) => `Usar ${cur} nas faturas deste projeto`,
      moneyTitle: (old: string) => `Este projeto já tem valores registados em ${old}:`,
      issued: (n: number, old: string) => `${n} fatura${n === 1 ? '' : 's'} emitida${n === 1 ? '' : 's'} continua${n === 1 ? '' : 'm'} em ${old}, com totais, pagamentos e notas de crédito sem alterações.`,
      drafts: (n: number, cur: string) => `${n} rascunho${n === 1 ? '' : 's'} aberto${n === 1 ? '' : 's'} ${n === 1 ? 'será descartado' : 'serão descartados'}; as horas e recibos voltam a “por faturar” para ${n === 1 ? 'o' : 'os'} refazeres em ${cur}.`,
      kept: (n: number, old: string) => `${n} fatura${n === 1 ? '' : 's'} por enviar com número, PDF ou pagamento ${n === 1 ? 'fica' : 'ficam'} como ${n === 1 ? 'está' : 'estão'}, em ${old}.`,
      receiptsReset: (n: number, cur: string) => `${n} recibo${n === 1 ? '' : 's'} por faturar perde${n === 1 ? '' : 'm'} o valor convertido e tem de ser convertido de novo para ${cur} (Dinheiro › Conversões de moeda ou esta fatura).`,
      receiptsBilled: (n: number) => `${n} recibo${n === 1 ? '' : 's'} já faturado${n === 1 ? '' : 's'} fica${n === 1 ? '' : 'm'} como foi faturado.`,
      settled: (n: number, old: string) => `${n} pagamento${n === 1 ? '' : 's'} aprovado${n === 1 ? '' : 's'} ou liquidado${n === 1 ? '' : 's'} continua${n === 1 ? '' : 'm'} em ${old}.`,
      periods: (n: number) => `${n} período${n === 1 ? '' : 's'} de faturação em curso mantém${n === 1 ? '' : ''} as datas; os totais são refeitos na nova moeda.`,
      appliesFrom: (cur: string, day: string, old: string) => `Este projeto fatura em ${cur} a partir de ${day}. Os dias anteriores ficam em ${old}: o que já foi faturado fica em ${old} e nenhuma fatura nova pode incluir esses dias.`,
      stranded: (h: number, r: number, old: string) => `${h} registo${h === 1 ? '' : 's'} de horas e ${r} recibo${r === 1 ? '' : 's'} anteriores por faturar já não podem ser faturados (os seus dias já estão faturados em ${old}).`,
      reports: (old: string, cur: string) => `Os totais e o lucro deste projeto vão somar valores em ${old} e ${cur}.`,
      ownerOnly: 'Só o proprietário pode mudar a moeda de um projeto que já tem valores registados.',
      understand: (old: string, cur: string) => `Compreendo: o que já foi faturado fica em ${old} e este projeto fatura em ${cur} a partir de agora.`,
      saving: 'A guardar…',
      saved: (cur: string) => `Este projeto fatura agora em ${cur}.`,
      denied: 'Só as Finanças ou o proprietário podem mudar a moeda da fatura.',
      failed: 'Não foi possível verificar a moeda. Tenta novamente.',
    },
  } as const;
  const copy = $derived(translations[locale] ?? translations.en);
  /** "1 Sep 2026" in the locale (a calendar day). */
  const dayText = (day: string) => {
    const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
    return Number.isNaN(date.getTime())
      ? day
      : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
  };

  /** The company's "Add a currency" form (Billing setup, issuer list), the currency preselected. */
  const addCurrencyHref = (entity: string, currency: string) =>
    `${base}/app/billing?view=setup&addCurrency=${encodeURIComponent(currency)}&addCurrencyEntity=${encodeURIComponent(entity)}&lang=${locale}#issuer-add-currency-${encodeURIComponent(entity)}`;
  const issuerSettingsHref = (entity: string) =>
    `${base}/app/billing?view=setup&issuerSettings=${encodeURIComponent(entity)}&lang=${locale}#issuer-settings-${encodeURIComponent(entity)}`;
  const taxSettingsHref = $derived(`${base}/app/billing?view=setup&setup=tax&lang=${locale}`);

  const chosenIssuer = $derived(check?.issuer.choices.find((choice) => choice.id === issuerChoice) ?? null);
  const taxOptions = $derived(
    check ? check.tax.choices.filter((profile) => profile.legalEntityId === null || profile.legalEntityId === issuerChoice) : [],
  );
  const canSave = $derived(
    !!check && check.target === target && !check.blockers.length && !saving &&
      (!check.issuer.required || !!chosenIssuer?.usable) &&
      (!check.confirmationRequired || confirmed),
  );

  function reset(): void {
    controller?.abort();
    check = null;
    problem = '';
    checking = false;
  }

  async function review(next: string): Promise<void> {
    reset();
    done = '';
    confirmed = false;
    if (!next || next === currency) return;
    const current = new AbortController();
    controller = current;
    checking = true;
    try {
      const params = new URLSearchParams({ projectId, currency: next });
      const response = await fetch(`${api}?${params}`, { headers: { accept: 'application/json' }, signal: current.signal });
      const body = (await response.json().catch(() => ({}))) as { check?: Check; detail?: string };
      if (current.signal.aborted) return;
      if (response.ok && body.check) {
        check = body.check;
        issuerChoice = body.check.issuer.suggested ?? '';
        taxChoice = body.check.tax.suggested[issuerChoice] ?? '';
      } else problem = response.status === 403 ? copy.denied : (body.detail ?? copy.failed);
    } catch {
      if (!current.signal.aborted) problem = copy.failed;
    } finally {
      if (controller === current) checking = false;
    }
  }

  function formatTotal(total: { currency: string; totalMinor: string }): string {
    try {
      const digits = new Intl.NumberFormat('en', { style: 'currency', currency: total.currency }).resolvedOptions().maximumFractionDigits ?? 2;
      const minor = BigInt(total.totalMinor);
      const negative = minor < 0n;
      const abs = negative ? -minor : minor;
      const scale = 10n ** BigInt(digits);
      // Grouped like every other amount ("USD 76,000.00", not "USD 76000.00").
      const whole = (abs / scale).toLocaleString('en-US');
      const text = digits ? `${whole}.${(abs % scale).toString().padStart(digits, '0')}` : whole;
      return `${negative ? '-' : ''}${total.currency} ${text}`;
    } catch {
      return `${total.currency} ${total.totalMinor}`;
    }
  }

  function chooseIssuer(next: string): void {
    issuerChoice = next;
    taxChoice = check?.tax.suggested[next] ?? '';
  }

  async function save(): Promise<void> {
    if (!check || !canSave) return;
    saving = true;
    problem = '';
    const chosen = check.target;
    try {
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          projectId,
          currency: chosen,
          expectedProjectVersion: check.projectVersion,
          ...(check.issuer.required ? { legalEntityId: issuerChoice } : {}),
          ...(check.tax.needed ? { taxProfileId: taxChoice || null } : {}),
          ...(check.confirmationRequired ? { confirmed } : {}),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { success?: boolean; detail?: string };
      if (!response.ok || !body.success) {
        problem = response.status === 403 ? copy.denied : (body.detail ?? copy.failed);
        if (response.status === 409) {
          // Something changed meanwhile: show the fresh pre-flight with the reason.
          const reason = problem;
          await review(chosen);
          problem = reason;
        }
        return;
      }
      check = null;
      selected = '';
      done = copy.saved(chosen);
      if (typeof window !== 'undefined')
        window.dispatchEvent(new CustomEvent('ja:invoice-currency-changed', { detail: { projectId, currency: chosen } }));
      if (onChanged) await onChanged(chosen);
      else await invalidateAll();
    } catch {
      problem = copy.failed;
    } finally {
      saving = false;
    }
  }
</script>

<button type="button" class="currency-trigger" class:ja-money={!!display} popovertarget={id} aria-expanded={open} aria-controls={id} aria-label={`${display ?? currency} · ${copy.title}`}>
  {display ?? currency}
</button>
<span bind:this={panel} {id} popover="auto" role="dialog" aria-label={copy.title} class="currency-panel" ontoggle={(event) => { open = event.newState === 'open'; if (!open) { reset(); selected = ''; done = ''; } }}>
  <b>{copy.title} · {currency}</b>
  <label class="field">
    <span>{copy.invoiceIn}</span>
    <select value={target} onchange={(event) => { selected = event.currentTarget.value; void review(selected); }} disabled={saving}>
      {#each currencyChoices(currency) as code (code)}
        <option value={code}>{currencyOptionLabel(code, locale)}</option>
      {/each}
    </select>
  </label>

  <span class="status" aria-live="polite">
    {#if done}<span class="paragraph ok">{done}</span>{/if}
    {#if checking}<span class="paragraph">{copy.checking}</span>{/if}
    {#if problem}<span class="paragraph problem" role="alert">{problem}</span>{/if}
  </span>

  {#if check && check.target === target}
    {#if check.blockers.length}
      <span class="paragraph problem">
        <b>{copy.cannot(check.target)}</b>
        {#each check.blockers as blocker (blocker.code)}
          <span class="item">{copy.blockers[blocker.code]?.(blocker.count, check.target) ?? blocker.code}</span>
        {/each}
        {#if check.blockers.some((blocker) => blocker.code === 'no_issuer') && check.issuer.currentId}
          <a href={addCurrencyHref(check.issuer.currentId, check.target)} data-quick-currency-add-currency>{copy.addCurrency(check.target)}</a>
        {/if}
      </span>
    {:else}
      <span class="paragraph" role="list">
        <span class="item" role="listitem">{copy.changes(check.target, check.streams)}</span>
        {#if check.issuer.required}
          <span class="item" role="listitem">
            {#if check.issuer.choices.filter((choice) => choice.usable).length > 1}
              <label class="field">
                <span>{copy.issuer}</span>
                <select value={issuerChoice} onchange={(event) => chooseIssuer(event.currentTarget.value)}>
                  {#each check.issuer.choices.filter((choice) => choice.usable) as choice (choice.id)}
                    <option value={choice.id}>{choice.name} ({choice.code})</option>
                  {/each}
                </select>
              </label>
            {:else if chosenIssuer}
              {copy.issuer}: {chosenIssuer.name} ({chosenIssuer.code})
            {/if}
            {#if chosenIssuer && !chosenIssuer.hasBank}
              <span class="note">{copy.noBank(check.target)} <a href={issuerSettingsHref(chosenIssuer.id)}>{copy.addBank}</a></span>
            {/if}
            {#if !chosenIssuer?.sameCompany && check.issuer.currentId}
              <a href={addCurrencyHref(check.issuer.currentId, check.target)} data-quick-currency-add-currency>{copy.addCurrency(check.target)}</a>
            {/if}
          </span>
        {/if}
        {#if check.tax.needed}
          <span class="item" role="listitem">
            <label class="field">
              <span>{copy.tax}</span>
              <select bind:value={taxChoice}>
                {#each taxOptions as profile (profile.id)}
                  <option value={profile.id}>{profile.name} · {(profile.basisPoints / 100).toLocaleString(locale)}%</option>
                {/each}
                <option value="">{copy.noTax}</option>
              </select>
            </label>
            {#if !check.tax.suggested[issuerChoice]}
              <span class="note">{copy.noTaxProfile(check.target, check.tax.currentName)} <a href={taxSettingsHref}>{copy.taxSettings}</a></span>
            {/if}
          </span>
        {/if}
        <span class="item" role="listitem">
          {check.rates.inTarget ? copy.ratesTarget(check.target) : copy.ratesNone(check.target, check.current, check.rates.inCurrent)}
          {#if check.rates.entryRates}{' '}{copy.entryRates(check.current, check.rates.entryRates)}{/if}
        </span>
        {#if check.payKept}<span class="item" role="listitem">{copy.pay(check.current)}</span>{/if}
        <span class="item" role="listitem">{copy.amounts(check.target)}</span>
      </span>
      {#if check.confirmationRequired}
        {@const c = check.consequences}
        <span class="paragraph warning">
          <b>{copy.moneyTitle(check.current)}</b>
          {#if c.issuedInvoices}<span class="item">{copy.issued(c.issuedInvoices, check.current)}{#each c.issuedTotals as total (total.currency)}{' '}(<span class="ja-money">{formatTotal(total)}</span>){/each}</span>{/if}
          {#if c.openInvoices}<span class="item">{copy.drafts(c.openInvoices, check.target)}</span>{/if}
          {#if c.lockedOpenInvoices?.length}<span class="item">{copy.kept(c.lockedOpenInvoices.length, check.current)}</span>{/if}
          {#if c.unbilledReceipts}<span class="item">{copy.receiptsReset(c.unbilledReceipts, check.target)} <a href={`${base}/app/finance/conversions?lang=${locale}`}>{copy.conversions}</a></span>{/if}
          {#if c.billedReceipts}<span class="item">{copy.receiptsBilled(c.billedReceipts)}</span>{/if}
          {#if c.settlements}<span class="item">{copy.settled(c.settlements, check.current)}</span>{/if}
          {#if c.periodsInProgress}<span class="item">{copy.periods(c.periodsInProgress)}</span>{/if}
          {#if c.appliesFrom}<span class="item" data-currency-applies-from={c.appliesFrom}>{copy.appliesFrom(check.target, dayText(c.appliesFrom), check.current)}</span>{/if}
          {#if c.strandedHours || c.strandedReceipts}<span class="item">{copy.stranded(c.strandedHours, c.strandedReceipts, check.current)}</span>{/if}
          {#if c.issuedInvoices}<span class="item">{copy.reports(check.current, check.target)}</span>{/if}
        </span>
        {#if check.owner}
          <label class="confirm">
            <input type="checkbox" bind:checked={confirmed} />
            <span>{copy.understand(check.current, check.target)}</span>
          </label>
        {:else}
          <span class="paragraph problem">{copy.ownerOnly}</span>
        {/if}
      {/if}
      <button type="button" class="use" disabled={!canSave} aria-busy={saving} onclick={save}>
        {saving ? copy.saving : copy.use(check.target)}
      </button>
    {/if}
  {/if}

  {#if target === currency}
    <span class="paragraph">{copy.info}</span>
    <a href={`${base}/app/projects/${encodeURIComponent(projectId)}?tab=billing&lang=${locale}#project-panel-billing`}>{copy.projectBilling}</a>
    {#if openStream}
      <button type="button" class="link" onclick={() => { panel.hidePopover(); openStream?.(); }}>{copy.streamSettings}</button>
    {/if}
    {#if issuerId}
      <a href={issuerSettingsHref(issuerId)}>{copy.issuerSettings}</a>
    {/if}
    <span class="paragraph">{copy.receipts}</span>
    <a href={`${base}/app/finance/conversions?lang=${locale}`}>{copy.conversions}</a>
  {/if}
</span>

<style>
  .currency-trigger, .currency-panel button.link {
    background: transparent;
    border: 0;
    padding: 0;
    color: inherit;
    font: inherit;
    text-decoration: underline dotted;
    text-underline-offset: .2em;
    cursor: pointer;
  }
  .currency-panel {
    width: min(24rem, calc(100vw - 2rem));
    max-height: 80vh;
    overflow: auto;
    border: 1px solid var(--ja-border, #cbd5e1);
    border-radius: .6rem;
    padding: 1rem;
    background: var(--ja-surface, white);
    color: var(--ja-ink, #172033);
    text-align: start;
    font: 400 .95rem/1.5 system-ui, sans-serif;
    box-sizing: border-box;
  }
  .currency-panel .paragraph { display: block; margin: .65rem 0; }
  .currency-panel .item { display: block; margin: .45rem 0; overflow-wrap: break-word; }
  .currency-panel .note { display: block; margin-top: .25rem; font-size: .88rem; color: var(--ja-text-secondary, #475569); }
  .currency-panel .problem { color: var(--ja-danger, #b42318); }
  .currency-panel .ok { color: var(--ja-status-success, #15803d); }
  .currency-panel a, .currency-panel button.link { display: block; width: fit-content; margin-block: .4rem; text-decoration: underline; }
  .currency-panel .note a { display: inline; }
  .currency-panel .field { display: grid; gap: .25rem; margin: .65rem 0; font-weight: 600; }
  .currency-panel select {
    width: 100%;
    min-height: 2.5rem;
    border: 1px solid var(--ja-border, #cbd5e1);
    border-radius: .45rem;
    padding: .35rem .5rem;
    background: var(--ja-surface, white);
    color: inherit;
    font: 400 .95rem/1.3 system-ui, sans-serif;
  }
  .currency-panel button.use {
    display: block;
    width: 100%;
    min-height: 2.75rem;
    margin-top: .75rem;
    border: 0;
    border-radius: .45rem;
    padding: .5rem .75rem;
    background: var(--ja-primary, #292925);
    color: var(--ja-surface, #fff);
    font: 600 .95rem/1.3 system-ui, sans-serif;
    cursor: pointer;
  }
  .currency-panel .warning { padding: .6rem .7rem; border-radius: .45rem; background: var(--ja-surface-muted, #f8fafc); border: 1px solid var(--ja-border-strong, #94a3b8); }
  .currency-panel .confirm { display: grid; grid-template-columns: auto 1fr; gap: .5rem; align-items: start; margin: .65rem 0; font-weight: 600; }
  .currency-panel .confirm input { width: 1.25rem; height: 1.25rem; margin: .15rem 0 0; }
  .currency-panel button.use:disabled { opacity: .55; cursor: not-allowed; }
</style>
