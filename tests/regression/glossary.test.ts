import { describe, expect, it } from 'vitest';
import { WORKER_MESSAGE_COPY_KEYS, workerMessageText } from '@ja/domain';
import {
  BACK_OFFICE_COPY_KEYS,
  backOfficeText,
} from '../../apps/portal/src/lib/portal/back-office-copy';
import {
  CLIENT_CONTACTS_COPY_KEYS,
  contactsText,
} from '../../apps/portal/src/lib/portal/client-contacts-copy';
import { termsText } from '../../apps/portal/src/lib/portal/client-worker-terms-copy';
import {
  EXPENSE_OWNER_CONTROLS_COPY_KEYS,
  expenseOwnerControlsText,
} from '../../apps/portal/src/lib/portal/expense-owner-controls-copy';
import {
  GLOSSARY_COPY_KEYS,
  glossaryText,
  type GlossaryCopyKey,
} from '../../apps/portal/src/lib/portal/glossary-copy';
import {
  INVOICE_ACTIONS_COPY_KEYS,
  invoiceActionsText,
} from '../../apps/portal/src/lib/portal/invoice-actions-copy';
import { moneyText } from '../../apps/portal/src/lib/portal/money-copy';
import {
  PROJECT_RECORDS_COPY_KEYS,
  projectRecordsText,
} from '../../apps/portal/src/lib/portal/project-records-copy';
import { TIME_BULK_COPY_KEYS, timeBulkText } from '../../apps/portal/src/lib/portal/time-bulk-copy';
import {
  TIME_OWNER_CONTROLS_COPY_KEYS,
  timeOwnerControlsText,
} from '../../apps/portal/src/lib/portal/time-owner-controls-copy';
import {
  WORKER_MESSAGES_COPY_KEYS,
  workerMessagesText,
} from '../../apps/portal/src/lib/portal/worker-messages-copy';

/**
 * Plan 12, sections 1 and 6.4: new copy uses one word per concept. Walks every key of the
 * tuple modules (the ones that export <NAME>_COPY_KEYS) in en, es and pt and fails on a banned
 * variant of section 1.2, with word boundaries. Only the context-free variants are checked:
 * words that are banned for one concept but right for another ("Remove this extra", "Cancel"
 * on a dialog, "Delete" for a record) need a reader, not a regex.
 *
 * A new tuple module is covered by adding one line to MODULES. Old object modules (money,
 * approval queue, catalogue) are cleaned in R5 one module at a time and are not walked yet.
 */
type Locale = 'en' | 'es' | 'pt';
const LOCALES: readonly Locale[] = ['en', 'es', 'pt'];
type Module = Readonly<{ keys: readonly string[]; text: (locale: Locale, key: string) => string }>;
const module = <K extends string>(
  keys: readonly K[],
  text: (locale: Locale, key: K) => string,
): Module => ({ keys, text: (locale, key) => text(locale, key as K) });

const MODULES: Readonly<Record<string, Module>> = {
  backOffice: module(BACK_OFFICE_COPY_KEYS, backOfficeText),
  clientContacts: module(CLIENT_CONTACTS_COPY_KEYS, contactsText),
  expenseOwnerControls: module(EXPENSE_OWNER_CONTROLS_COPY_KEYS, expenseOwnerControlsText),
  glossary: module(GLOSSARY_COPY_KEYS, glossaryText),
  invoiceActions: module(INVOICE_ACTIONS_COPY_KEYS, invoiceActionsText),
  projectRecords: module(PROJECT_RECORDS_COPY_KEYS, projectRecordsText),
  timeBulk: module(TIME_BULK_COPY_KEYS, timeBulkText),
  timeOwnerControls: module(TIME_OWNER_CONTROLS_COPY_KEYS, timeOwnerControlsText),
  workerMessage: module(WORKER_MESSAGE_COPY_KEYS, workerMessageText),
  workerMessages: module(WORKER_MESSAGES_COPY_KEYS, workerMessagesText),
};

/** Plan 12, 1.2: the variants that are wrong whatever the sentence. */
const BANNED: Readonly<Record<Locale, readonly string[]>> = {
  en: [
    'Customer',
    'Customers',
    'Buyer',
    'Employee',
    'Employees',
    'Technician',
    'Technicians',
    'Daily allowance',
    'Subsistence',
    'Meal money',
    'Bonus',
    'Supplement',
    'Surcharge',
    'Extra hours',
    'Extra time',
    'Double hours',
    '2x hours',
    'Straight time',
    'Salary',
    'Wage',
    'Wages',
    'Compensation',
    'Recharge',
    'Recharged',
    'Rebill',
    'Reimbursement',
    'Reimbursed',
    'Payback',
    'Paid back',
    'Uplift',
    'Round off',
    'Nearest',
    'Amend',
    'Void',
    'Voided',
    'Annul',
    'Invalidate',
    'Erase',
    'Purge',
    'Wipe',
    'Issuer',
    'Legal entity',
    'Revenue',
    'Turnover',
    'Work value',
    'Spend',
    'Contribution',
    'Earnings',
    'Non-billable',
    'Unbillable',
    'tax profile',
    'billing rule',
    'snapshot',
    'fingerprint',
    'effective from',
  ],
  es: [
    'Comprador',
    'Consumidor',
    'Empleado',
    'Empleados',
    'Técnico',
    'Técnicos',
    'Operario',
    'Dieta',
    'Dietas',
    'Plus',
    'Pluses',
    'Suplemento',
    'Bono',
    'Horas extraordinarias',
    'Sobretiempo',
    'Tiempo extra',
    'Tiempo doble',
    'Doble tiempo',
    'Sueldo',
    'Nómina',
    'Salario',
    'Compensación',
    'Repercutir',
    'Repercuten',
    'Refacturar',
    'Devolución',
    'Recargo',
    'Rectificar',
    'Enmendar',
    'Invalidar',
    'Borrar',
    'Suprimir',
    'Purgar',
    'Emisor',
    'Entidad legal',
    'Ventas',
    'Valor del trabajo',
    'Costo',
    'Beneficio',
    'Utilidad',
    'No facturable',
    'perfil fiscal',
    'regla de facturación',
    'instantánea',
  ],
  pt: [
    'Consumidor',
    'Freguês',
    'Funcionário',
    'Funcionários',
    'Técnico',
    'Técnicos',
    'Colaborador',
    'Ajuda de custo',
    'Bônus',
    'Suplemento',
    'Subsídio',
    'Sobretempo',
    'Horas dobradas',
    'Tempo dobrado',
    'Salário',
    'Remuneração',
    'Compensação',
    'Repassar',
    'Repassadas',
    'Refaturar',
    'Devolução',
    'Estorno',
    'Sobretaxa',
    'Retificar',
    'Emendar',
    'Anular',
    'Invalidar',
    'Estornar',
    'Apagar',
    // 'Remover' is banned for deleting a record only; "Remover este extra" (plan 12, 4.4) is right.
    'Purgar',
    'Emissor',
    'Entidade legal',
    'Vendas',
    'Ganho',
    'Não faturável',
    'perfil fiscal',
    'regra de faturamento',
    'instantâneo',
  ],
};

/**
 * Allowed exceptions, `module.key.locale` -> reason. Plan 12, 6.4 names three: the legacy PDF
 * slot "Plus de seguridad / peligrosidad" (4.21), the role "External technician", and pt
 * "Estorne" in payment messages (only "Estorno" / "Estornar" are banned, so it needs no row).
 */
const ALLOWED: Readonly<Record<string, string>> = {};

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const bannedPattern = (word: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, 'iu');
const ROLE_NAME = /External technician|Técnico externo/giu;

describe('glossary (plan 12, 1.2 and 6.4)', () => {
  it('every tuple module is free of the banned variants in en, es and pt', () => {
    const found: string[] = [];
    for (const [name, { keys, text }] of Object.entries(MODULES))
      for (const key of keys)
        for (const locale of LOCALES) {
          const value = text(locale, key).replace(ROLE_NAME, '');
          for (const word of BANNED[locale])
            if (bannedPattern(word).test(value) && !ALLOWED[`${name}.${key}.${locale}`])
              found.push(`${name}.${key} [${locale}] "${word}": ${value}`);
        }
    expect(found).toEqual([]);
  });

  it('each allowed exception names a real key and gives a reason', () => {
    for (const [entry, reason] of Object.entries(ALLOWED)) {
      const [name, key, locale] = entry.split('.');
      expect(MODULES[name!]?.keys, entry).toContain(key);
      expect(LOCALES, entry).toContain(locale);
      expect(reason.length, entry).toBeGreaterThan(10);
    }
  });

  it('the labels that name a concept use the glossary word', () => {
    const labels: ReadonlyArray<[GlossaryCopyKey, (locale: Locale) => string]> = [
      ['clientSide', (locale) => termsText(locale, 'colClient', { currency: 'EUR' })],
      ['workerSide', (locale) => termsText(locale, 'colWorker', { currency: 'EUR' })],
      ['perDiem', (locale) => termsText(locale, 'kindPerDiem')],
      ['income', (locale) => moneyText(locale, 'income')],
      ['cost', (locale) => moneyText(locale, 'cost')],
      ['profit', (locale) => moneyText(locale, 'profit')],
      ['cancel', (locale) => invoiceActionsText(locale, 'cancel')],
    ];
    for (const [concept, label] of labels)
      for (const locale of LOCALES)
        expect(label(locale).toLowerCase(), `${concept} [${locale}]`).toContain(
          glossaryText(locale, concept).toLowerCase(),
        );
  });

  it('the glossary itself has three non-empty words per concept', () => {
    for (const key of GLOSSARY_COPY_KEYS)
      for (const locale of LOCALES) expect(glossaryText(locale, key).trim(), key).not.toBe('');
    expect(glossaryText('es', 'perDiem')).toBe('Viáticos');
    expect(glossaryText('es', 'allowance')).toBe('Complemento');
  });
});

// Cognates, abbreviations and substitution templates intentionally shared with English.
const SHARED_WORDING: Readonly<Record<string, string>> = {
  'backOffice.role': 'Back office',
  'backOffice.proposalLine': '{field}: {before} -> {after} · {reason}',
  'clientContacts.fieldEmail': 'E-mail',
  'expenseOwnerControls.bulkApply': '{action} ({count})',
  'expenseOwnerControls.decisionNo': 'No',
  'glossary.extras': 'Extras',
  'glossary.backOffice': 'Back office',
  'invoiceActions.sendCcLabel': 'CC',
  'invoiceActions.deleteForGoodPaymentsTotal': 'Total: {amount}',
  'timeOwnerControls.total': 'Total: {hours} h',
  'workerMessages.emailCc': 'CC',
};

// Short control labels marked L in the agreed catalogue (plan 12, section 4).
const SHORT_LABELS = new Set(
  `actDelete actEdit actEditApprove actExpenses actHours actions actOutside actReport actSendBack
  add addContact addCurrency addItem addOffice afterDay afterWeek alsoEmail amountEach appliesFrom
  approveCharge approveNoCharge archive askOnce billedHours byPerson cancel cancelled cancelReason
  cardExpenses cardExtras cardHours cardTitle cc charge chargeAnyway clientUnit colClient colWorker
  confirmAmount contact copyFrom copyMe copyRules counted deleteDraft deleteForGood doubleDays download
  draftNeedsRefresh earlier emailSubject estimate expenses extraDays extrasTitle finish firstNumber fix
  income invoiceText issue issueBoth itemName layout markDone missing more needApproval newInvoice
  notBilled offices oneCurrency options pay payCurrency peopleLinkButton period placement printNote
  private projectOffice projectTitle proposalTitle quantity rate reason refund remove replaces restore
  role roundMode roundPay rowDouble rowOvertime save saveApprove saveDraft seePay send sendBoth
  sendMany sendTo showArchived showCancelled stApproved stInvoiced stNotSent stOnDraft stOutside
  stRejected stSentBack stSettled stWaiting switchRole tax taxName taxPercent terms text title
  titleFor topic travelCounts weekStart workerUnit`.split(/\s+/u),
);

function placeholders(value: string): string[] {
  return [...new Set(value.match(/\{\w+\}/gu) ?? [])].sort();
}

describe('shared copy contracts in English, Spanish and Portuguese', () => {
  it('translates each tuple, preserves its parameters and supplies singular counts', () => {
    for (const [name, { keys, text }] of Object.entries(MODULES)) {
      for (const key of keys) {
        const english = text('en', key);
        const id = `${name}.${key}`;
        for (const locale of LOCALES) {
          const value = text(locale, key);
          const context = `${id} [${locale}]`;
          expect(value.trim(), context).not.toBe('');
          expect(value, context).not.toMatch(/ {2}|\(s\)|\s$/u);
          expect(placeholders(value), context).toEqual(placeholders(english));
          if (locale !== 'en' && value === english)
            expect(SHARED_WORDING[id], context).toBe(english);
        }
        if (!key.endsWith('One') && /\{(?:count|n)\}\s+[\w-]+s\b/iu.test(english))
          expect(keys, id).toContain(`${key}One`);
      }
    }
    expect(expenseOwnerControlsText('es', 'bulkSizeLimit', { count: 1 })).toBe(
      'Selecciona hasta 1 gasto para esta acción.',
    );
    expect(expenseOwnerControlsText('pt', 'bulkSizeLimit', { count: 50 })).toBe(
      'Selecione até 50 despesas para esta ação.',
    );
    expect(timeBulkText('en', 'projectsCount', { n: 1 })).toBe('1 project');
    expect(timeBulkText('pt', 'projectsCount', { n: 0 })).toBe('0 projetos');
  });

  it('keeps form labels and help lines within the agreed mobile copy limits', () => {
    for (const [name, { keys, text }] of Object.entries(MODULES)) {
      for (const key of keys) {
        const help = /(?:help|hint)$/iu.test(key);
        if (!help && !SHORT_LABELS.has(key) && !key.endsWith('Label')) continue;
        for (const locale of LOCALES) {
          // This owner switch must distinguish approving an edit from approving a record.
          // Section 4.18 specifies this full label in all three languages.
          const limit =
            name === 'backOffice' && key === 'needApproval'
              ? locale === 'en'
                ? 44
                : 60
              : help
                ? locale === 'en'
                  ? 120
                  : 150
                : locale === 'en'
                  ? 40
                  : 55;
          expect([...text(locale, key)].length, `${name}.${key} [${locale}]`).toBeLessThanOrEqual(
            limit,
          );
        }
      }
    }
  });
});
