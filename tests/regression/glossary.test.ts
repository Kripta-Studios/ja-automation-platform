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
import {
  TIME_BULK_COPY_KEYS,
  timeBulkText,
} from '../../apps/portal/src/lib/portal/time-bulk-copy';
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
