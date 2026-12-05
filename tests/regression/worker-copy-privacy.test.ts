import { describe, expect, it } from 'vitest';
import { WORKER_MESSAGE_COPY_KEYS, workerMessageText } from '@ja/domain';
import { notificationCopy } from '../../apps/portal/src/lib/notifications/copy';
import {
  PAY_SUMMARY_KEYS,
  paySummaryText,
} from '../../apps/portal/src/lib/portal/pay-summary-copy';
import {
  expenseCopy,
  type ExpenseCopyKey,
} from '../../apps/portal/src/lib/portal/sections/expense-copy';
import { WORKER_PAY_KEYS, workerPayCopy } from '../../apps/portal/src/lib/portal/worker-pay-copy';

// The expense catalogue also supplies finance and owner actions. These keys feed the worker's
// capture form, receipt, totals, review and submission states. "Who paid" can legitimately
// identify a client as payer, without describing the client's rate or bill.
const WORKER_EXPENSE_KEYS = [
  'title',
  'intro',
  'supplierTechnicianNote',
  'add',
  'editTitle',
  'date',
  'project',
  'chooseProject',
  'person',
  'choosePerson',
  'me',
  'category',
  'chooseCategory',
  'more',
  'moreCategories',
  'amount',
  'quantity',
  'quantityHelp',
  'amountEach',
  'totalLine',
  'quantityBad',
  'nights',
  'nightsHelp',
  'amountPerNight',
  'nightsLine',
  'currency',
  'receipt',
  'receiptAction',
  'receiptReplace',
  'receiptHint',
  'receiptRemove',
  'receiptOnFile',
  'note',
  'noteHint',
  'policyHint',
  'save',
  'saveChanges',
  'saving',
  'cancel',
  'deleteDraft',
  'separateExpense',
  'linkedTime',
  'mine',
  'week',
  'total',
  'drafts',
  'draftsOne',
  'submitWeek',
  'confirmTitle',
  'confirmBody',
  'confirmSubmit',
  'submit',
  'noReceipt',
  'reviewerNote',
  'fix',
  'openCorrection',
  'edit',
  'withTime',
  'empty',
  'emptyFiltered',
  'noProjects',
  'statusDraft',
  'statusSubmitted',
  'statusApproved',
  'statusNeedsChanges',
  'statusRejected',
  'statusReimbursed',
  'statusWithdrawn',
  'catMeals',
  'catHotel',
  'catFuel',
  'catTransport',
  'catMaterials',
  'catOther',
  'savedAnother',
  'addAnother',
  'recent',
  'sendsWithTime',
] as const satisfies readonly ExpenseCopyKey[];

const commercialWords = {
  en: /\b(client pays|charged? to (the )?client|invoice total|tax(?:es)?|profits?|margins?|income)\b/iu,
  es: /\b(cliente paga|paga el cliente|cobr(?:ar|ado) al cliente|total de (?:la )?factura|impuestos?|ganancias?|beneficios?|marg(?:en|enes)|márgenes|ingresos?)\b/iu,
  pt: /\b(cliente paga|cobrar (?:ao|do) cliente|cobrado (?:ao|do) cliente|total da fatura|impostos?|lucros?|marg(?:em|ens)|receitas?)\b/iu,
};

describe('worker copy privacy', () => {
  it('keeps invoice amounts and company finances out of worker text', () => {
    for (const locale of ['en', 'es', 'pt'] as const) {
      const notice = notificationCopy('worker_message', locale);
      const visible = [
        ...PAY_SUMMARY_KEYS.map((key) => [key, paySummaryText(locale, key)]),
        ...WORKER_PAY_KEYS.map((key) => [key, workerPayCopy(locale, key)]),
        ...WORKER_EXPENSE_KEYS.map((key) => [key, expenseCopy(locale, key)]),
        ...WORKER_MESSAGE_COPY_KEYS.map((key) => [key, workerMessageText(locale, key)]),
        ['worker_message.subject', notice.subject],
        ['worker_message.body', notice.body],
      ];
      for (const [key, copy] of visible)
        expect(copy, `${key} [${locale}]`).not.toMatch(commercialWords[locale]);
    }
  });

  it('uses the singular warning for one time record and counts zero correctly', () => {
    expect(workerPayCopy('en', 'missingRules', { count: 1 })).toMatch(/^1 time record has/u);
    expect(workerPayCopy('es', 'missingRules', { count: 1 })).toMatch(
      /^1 registro de horas no tiene/u,
    );
    expect(workerPayCopy('pt', 'missingRules', { count: 0 })).toMatch(
      /^0 registros de horas não têm/u,
    );
  });
});
