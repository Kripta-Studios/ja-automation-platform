import { describe, expect, it } from 'vitest';
import {
  INVOICE_ACTIONS_COPY_KEYS,
  invoiceActionsText,
} from '../../apps/portal/src/lib/portal/invoice-actions-copy';
import {
  CLIENT_CONTACTS_COPY_KEYS,
  contactsText,
} from '../../apps/portal/src/lib/portal/client-contacts-copy';
import {
  activeContacts,
  addRecipient,
  cancelBlock,
  cancelBodyText,
  cancelIdempotencyKey,
  cancelledCount,
  emailLooksValid,
  invoiceTitleProblem,
  normalizeInvoiceTitle,
  prefillRecipients,
  readCancelAndReplace,
  removeRecipient,
  replacementHref,
  sendFormProblem,
  sentSummary,
  snapshotInvoiceTitle,
  withoutCancelled,
  appHref,
  deleteConfirmationMatches,
  readDeleteForGood,
  readSendFormData,
  readSendPreview,
  sendConfirmBody,
  sendPreviewBody,
} from '../../apps/portal/src/lib/portal/invoice-actions/invoice-actions-logic';

/** R2 invoice UI (plan 04 sections 8, 9 and 13; catalogue 12 sections 4.11, 4.12, 4.16). */

const locales = ['en', 'es', 'pt'] as const;
const placeholders = (value: string) =>
  [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe('R2 invoice copy (tuple contract)', () => {
  const modules = [
    { name: 'invoiceActionsText', keys: INVOICE_ACTIONS_COPY_KEYS, text: invoiceActionsText },
    { name: 'contactsText', keys: CLIENT_CONTACTS_COPY_KEYS, text: contactsText },
  ] as const;
  // Same word in the three languages on purpose (proper forms, symbols, cognates).
  const invariant = new Set([
    'contactsText:send',
    'contactsText:sending',
    'contactsText:restore',
    'contactsText:fieldEmail',
    'invoiceActionsText:cancelReason',
    'invoiceActionsText:titleCount',
    'invoiceActionsText:partEntriesOne',
    'invoiceActionsText:sendCcLabel',
    'invoiceActionsText:deleteForGoodPaymentsTotal',
  ]);

  for (const module of modules)
    it(`${module.name}: three texts, same placeholders, no "(s)", no stray spaces`, () => {
      for (const key of module.keys) {
        const texts = locales.map((locale) =>
          // Read the raw text: pass no params so placeholders stay visible.
          (module.text as (locale: string, key: string) => string)(locale, key),
        );
        for (const value of texts) {
          expect(value.trim(), `${module.name}.${key}`).not.toBe('');
          expect(value, `${module.name}.${key}`).not.toMatch(/\(s\)|\s{2}|\s$/u);
        }
        expect(placeholders(texts[1]), `${module.name}.${key} es`).toEqual(placeholders(texts[0]));
        expect(placeholders(texts[2]), `${module.name}.${key} pt`).toEqual(placeholders(texts[0]));
        if (!invariant.has(`${module.name}:${key}`) && !/^\{?\w*\}?$/u.test(texts[0]))
          expect(
            texts[1] !== texts[0] || texts[2] !== texts[0],
            `${module.name}.${key} must be translated`,
          ).toBe(true);
      }
    });

  it('uses the exact catalogue texts for the three actions and the filter chip', () => {
    expect(locales.map((l) => invoiceActionsText(l, 'fix'))).toEqual([
      'Fix this invoice',
      'Corregir esta factura',
      'Corrigir esta fatura',
    ]);
    expect(locales.map((l) => invoiceActionsText(l, 'cancel'))).toEqual([
      'Cancel and make a new one',
      'Anular y hacer una nueva',
      'Cancelar e fazer uma nova',
    ]);
    expect(locales.map((l) => invoiceActionsText(l, 'deleteForGood'))).toEqual([
      'Delete for good',
      'Eliminar para siempre',
      'Excluir para sempre',
    ]);
    expect(locales.map((l) => invoiceActionsText(l, 'showCancelled'))).toEqual([
      'Show cancelled',
      'Ver anuladas',
      'Ver canceladas',
    ]);
    expect(invoiceActionsText('en', 'cancelConfirm', { number: 'CP-009-3100-001' })).toBe(
      'Cancel invoice CP-009-3100-001?',
    );
    expect(invoiceActionsText('es', 'deleteForGoodType', { number: 'CP-009-3100-001' })).toBe(
      'Escribe CP-009-3100-001 para eliminar',
    );
    expect(locales.map((l) => contactsText(l, 'archived'))).toEqual([
      'Contact archived.',
      'Contacto archivado.',
      'Contato arquivado.',
    ]);
    expect(contactsText('pt', 'showArchived', { count: 1 })).toBe('Ver arquivados (1)');
  });

  it('never calls the dialog buttons a bare "Cancel" (catalogue rule 1.3)', () => {
    for (const locale of locales) {
      expect(invoiceActionsText(locale, 'cancelYes')).not.toMatch(/^(Cancel|Cancelar|Anular)$/u);
      expect(invoiceActionsText(locale, 'cancelNo')).not.toMatch(/^(Cancel|Cancelar|Anular)$/u);
    }
  });

  it('keeps banned words out of the new invoice texts (glossary 1.2)', () => {
    const banned = /\b(void|annul|amend|rectificar|invalidar|estornar|purge|snapshot|revision)\b/iu;
    for (const key of INVOICE_ACTIONS_COPY_KEYS)
      for (const locale of locales)
        expect(invoiceActionsText(locale, key), `${locale}.${key}`).not.toMatch(banned);
  });
});

describe('cancelled invoices hidden by default (CR9)', () => {
  const rows = [
    { id: 'a', state: 'sent' },
    { id: 'b', state: 'void' },
    { id: 'c', state: 'draft' },
  ];
  it('hides void rows until "Show cancelled" is on, but keeps the opened one', () => {
    expect(withoutCancelled(rows, false).map((row) => row.id)).toEqual(['a', 'c']);
    expect(withoutCancelled(rows, true).map((row) => row.id)).toEqual(['a', 'b', 'c']);
    expect(withoutCancelled(rows, false, 'b').map((row) => row.id)).toEqual(['a', 'b', 'c']);
    expect(cancelledCount(rows)).toBe(1);
  });
});

describe('invoice title (TT1)', () => {
  it('accepts empty (= today), refuses 121 characters and line breaks', () => {
    expect(invoiceTitleProblem('')).toBeNull();
    expect(invoiceTitleProblem('x'.repeat(120))).toBeNull();
    expect(invoiceTitleProblem('x'.repeat(121))).toBe('titleTooLong');
    expect(invoiceTitleProblem(`  ${'x'.repeat(120)}  `)).toBeNull();
    expect(invoiceTitleProblem('Overhaul\nline 3')).toBe('titleOneLine');
    expect(normalizeInvoiceTitle('  Overhaul line 3, November ')).toBe('Overhaul line 3, November');
  });
  it('reads the snapshot key and treats an absent key as empty', () => {
    expect(snapshotInvoiceTitle({ invoiceTitle: 'Line 3' })).toBe('Line 3');
    expect(snapshotInvoiceTitle(null, '{"invoiceTitle":"From JSON"}')).toBe('From JSON');
    expect(snapshotInvoiceTitle({}, undefined, 'not json')).toBe('');
  });
});

describe('cancel and make a new one (CR1, CR3, CR6)', () => {
  it('builds the confirmation body from the released parts, singular twins included', () => {
    expect(cancelBodyText('en', { time: 7, expense: 0, extraDays: 6 })).toBe(
      '7 hours entries and 6 extras days go back to "ready to invoice".',
    );
    expect(cancelBodyText('es', { time: 7, expense: 0, extraDays: 6 })).toBe(
      '7 registros de horas y 6 días de extras vuelven a «listo para facturar».',
    );
    expect(cancelBodyText('pt', { time: 1, expense: 2, extraDays: 0 })).toBe(
      '1 registro de horas e 2 despesas voltam para "pronto para faturar".',
    );
    expect(cancelBodyText('en', { time: 1, expense: 0, extraDays: 0 })).toBe(
      '1 hours entry goes back to "ready to invoice".',
    );
    expect(cancelBodyText('en', { time: 0, expense: 0, extraDays: 0 })).toBeNull();
    expect(cancelBodyText('en', null)).toBeNull();
  });

  it('turns each 409 code into one block message with its fix button', () => {
    const fallback = { paymentsHref: '/pay', creditNoteHref: '/credit', reloadHref: '/reload' };
    expect(cancelBlock('en', { code: 'HAS_PAYMENTS' }, fallback)).toEqual({
      code: 'HAS_PAYMENTS',
      message: 'This invoice has payments. Reverse them first.',
      fixLabel: 'Open payments',
      fixHref: '/pay',
    });
    expect(
      cancelBlock('es', { code: 'HAS_CREDIT_NOTE', fix: { href: '/j/app/billing?credit=1' } }, fallback)
        ?.fixHref,
    ).toBe('/j/app/billing?credit=1');
    expect(cancelBlock('en', { code: 'CHANGED', fix: { href: 'https://evil.example' } }, fallback)?.fixHref).toBe(
      '/reload',
    );
    expect(cancelBlock('en', { code: 'OTHER' }, fallback)).toBeNull();
  });

  it('reads the 200 answer and opens New invoice prefilled without amount overrides', () => {
    const result = readCancelAndReplace({
      cancelledInvoiceId: 'inv-1',
      cancelledNumber: 'CP-009-3100-001',
      released: { time: 7, expense: 0, extraDays: 6 },
      newInvoice: {
        projectId: 'p-1',
        periodStart: '2026-11-27',
        periodEnd: '2026-12-02',
        stream: 'labor',
        replacesInvoiceId: 'inv-1',
        prefill: {
          lineGrouping: 'worker',
          title: 'Overhaul line 3',
          recipients: { to: ['clarissa@khs.example'], cc: [] },
          purchaseNo: 'PO-7',
          rateMinor: 999,
        },
      },
    });
    expect(result?.released).toEqual({ time: 7, expense: 0, extraDays: 6 });
    const href = replacementHref('/j', 'es', result!.newInvoice!);
    const url = new URL(href, 'https://portal.example');
    expect(url.pathname).toBe('/j/app/billing');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      project: 'p-1',
      newInvoice: '1',
      periodStart: '2026-11-27',
      periodEnd: '2026-12-02',
      stream: 'labor',
      replaces: 'inv-1',
      lineGrouping: 'worker',
      title: 'Overhaul line 3',
      purchaseNo: 'PO-7',
      to: 'clarissa@khs.example',
      lang: 'es',
    });
    expect(href).not.toContain('rate');
    expect(readCancelAndReplace({ cancelledNumber: 'x' })).toBeNull();
  });

  it('makes one idempotency key per opened dialog', () => {
    const first = cancelIdempotencyKey('inv-1', 4);
    expect(first).toMatch(/^cancel-replace:inv-1:4:/u);
    expect(cancelIdempotencyKey('inv-1', 4)).not.toBe(first);
  });
});

describe('send form (CT1, CT2)', () => {
  const contactRows = [
    { id: 'c1', client_id: 'k', client_number: '009', name: 'Clarissa', email: 'clarissa@khs.example', role: 'AP', is_billing_contact: 1 },
    { id: 'c2', client_id: 'k', client_number: '009', name: 'Old', email: 'old@khs.example', archived_at: '2026-12-20T10:00:00Z' },
    { id: 'c3', client_id: 'k', client_number: '009', name: 'No mail', email: '' },
    { id: 'c4', client_id: 'other', client_number: '010', name: 'Elsewhere', email: 'x@other.example' },
  ];

  it('never offers an archived contact, a contact without e-mail or another client', () => {
    expect(activeContacts(contactRows, { clientId: 'k' }).map((c) => c.id)).toEqual(['c1']);
    expect(activeContacts(contactRows, { clientNumber: '009' }).map((c) => c.id)).toEqual(['c1']);
    expect(activeContacts(contactRows, {})).toEqual([]);
  });

  it('prefills in the plan order: own recipients, billing contact, client e-mail', () => {
    const contacts = activeContacts(contactRows, { clientId: 'k' });
    expect(
      prefillRecipients({
        own: { to: ['own@khs.example'], cc: ['boss@khs.example', 'own@khs.example'] },
        contacts,
        clientBillingEmail: 'billing@khs.example',
      }),
    ).toEqual({ to: ['own@khs.example'], cc: ['boss@khs.example'] });
    expect(prefillRecipients({ contacts, clientBillingEmail: 'billing@khs.example' })).toEqual({
      to: ['clarissa@khs.example'],
      cc: [],
    });
    expect(prefillRecipients({ contacts: [], clientBillingEmail: 'billing@khs.example' })).toEqual({
      to: ['billing@khs.example'],
      cc: [],
    });
    expect(prefillRecipients({ contacts: [], clientBillingEmail: 'not an address' })).toEqual({
      to: [],
      cc: [],
    });
  });

  it('adds each address once, at most five per box, and checks them before sending', () => {
    let list: string[] = [];
    for (const email of ['a@x.io', 'A@X.io', 'b@x.io', 'c@x.io', 'd@x.io', 'e@x.io', 'f@x.io'])
      list = addRecipient(list, email);
    expect(list).toEqual(['a@x.io', 'b@x.io', 'c@x.io', 'd@x.io', 'e@x.io']);
    expect(removeRecipient(list, 'B@x.io')).toEqual(['a@x.io', 'c@x.io', 'd@x.io', 'e@x.io']);
    expect(sendFormProblem([], [])).toBe('noRecipient');
    expect(sendFormProblem(['a@x.io'], ['bad address'])).toBe('emailBad');
    expect(sendFormProblem(['a@x.io'], ['b@x.io'])).toBeNull();
    expect(emailLooksValid('clarissa@khs.example')).toBe(true);
    expect(emailLooksValid('clarissa@khs')).toBe(false);
    expect(emailLooksValid('a b@khs.example')).toBe(false);
  });

  it('says who received it, by name when the contact is known', () => {
    const contacts = activeContacts(contactRows, { clientId: 'k' });
    expect(sentSummary('en', ['clarissa@khs.example'], ['me@ja.example'], contacts)).toBe(
      'Sent to Clarissa and 1 more.',
    );
    expect(sentSummary('es', ['clarissa@khs.example'], [], contacts)).toBe('Enviado a Clarissa.');
    expect(sentSummary('pt', ['new@khs.example'], [], contacts)).toBe('Enviado para new@khs.example.');
  });
});

describe('send confirmation (no e-mail without the dialog)', () => {
  const answer = {
    success: true,
    preview: {
      invoiceId: 'inv-1',
      invoiceNumber: 'CP-009-3100-001',
      subject: 'Invoice CP-009-3100-001',
      body: 'Dear Clarissa,\n\nPlease find attached invoice CP-009-3100-001.',
      attachments: [{ filename: 'CP-009-3100-001.pdf', byteLength: 1200 }],
      to: ['clarissa@khs.example'],
      cc: ['me@ja.example'],
      separateDeliveries: true,
      fingerprint: 'a'.repeat(64),
    },
  };

  it('reads the preview the server gives (subject, text, attachment name, To, CC, fingerprint)', () => {
    const preview = readSendPreview(answer);
    expect(preview).toMatchObject({
      subject: 'Invoice CP-009-3100-001',
      attachments: ['CP-009-3100-001.pdf'],
      to: ['clarissa@khs.example'],
      cc: ['me@ja.example'],
      fingerprint: 'a'.repeat(64),
    });
    expect(preview?.text).toContain('Please find attached');
  });

  it('refuses a preview missing anything the dialog must show (never a blind send)', () => {
    for (const missing of ['subject', 'body', 'attachments', 'to', 'fingerprint']) {
      const partial = { preview: { ...answer.preview, [missing]: missing === 'to' || missing === 'attachments' ? [] : '' } };
      expect(readSendPreview(partial), missing).toBeNull();
    }
    expect(readSendPreview(null)).toBeNull();
  });

  it('asks for a preview first and confirms exactly the lists that were shown', () => {
    expect(sendPreviewBody({ to: ['a@x.io'], cc: [], copyMe: true })).toEqual({
      to: ['a@x.io'],
      cc: [],
      copyMe: true,
      preview: true,
    });
    const preview = readSendPreview(answer)!;
    expect(sendConfirmBody(preview)).toEqual({
      to: ['clarissa@khs.example'],
      cc: ['me@ja.example'],
      copyMe: false,
      emailConfirmed: true,
      fingerprint: 'a'.repeat(64),
    });
  });

  it('reads the send form of GET /send with the server prefill', () => {
    const data = readSendFormData({
      success: true,
      form: {
        clientId: 'k',
        to: [{ email: 'clarissa@khs.example', name: 'Clarissa', source: 'billing_contact' }],
        cc: [],
        contacts: [{ id: 'c1', name: 'Clarissa', email: 'clarissa@khs.example', role: 'AP' }],
        ownCopyAddress: 'me@ja.example',
        alreadySentTo: ['old@khs.example'],
      },
    });
    expect(data).toMatchObject({
      clientId: 'k',
      myEmail: 'me@ja.example',
      prefill: { to: ['clarissa@khs.example'], cc: [] },
      alreadySentTo: ['old@khs.example'],
    });
    expect(data?.contacts.map((contact) => contact.id)).toEqual(['c1']);
    expect(readSendFormData({ success: false })).toBeNull();
  });

  it('says in en/es/pt that each address gets its own email', () => {
    expect(locales.map((l) => invoiceActionsText(l, 'ccHelp'))).toEqual([
      'Each address gets its own email.',
      'Cada dirección recibe su propio correo.',
      'Cada endereço recebe seu próprio e-mail.',
    ]);
    expect(invoiceActionsText('en', 'sendYes', { count: 1 })).toBe('Send the email');
    expect(invoiceActionsText('en', 'sendYes', { count: 3 })).toBe('Send 3 emails');
  });
});

describe('delete for good with payments (shown, then typed number)', () => {
  const plan = {
    confirmation: 'CP-009-3100-001',
    invoices: [{ id: 'inv-1', number: 'CP-009-3100-001', state: 'paid', totalMinor: '150000', currency: 'EUR', client: 'KHS' }],
    payments: { count: 2, totalMinor: '150000', reversals: 0 },
    timeEntries: [],
    expenses: [],
    released: { timeEntries: 7, expenses: 2, milestones: 0 },
    settlements: [],
    reimbursements: [],
    freedNumbers: ['CP-009-3100-001'],
    files: 1,
    blockers: [],
    fingerprint: 'b'.repeat(64),
  };

  it('reads the purge plan with the payments the page shows (dates and amounts)', () => {
    const preview = readDeleteForGood(
      { success: true, preview: { mode: 'purge', version: 3, number: 'CP-009-3100-001', confirmation: 'CP-009-3100-001', plan, payments: 2, blocked: null } },
      '',
      [
        { date: '2026-11-20', amountMinor: '100000' },
        { date: '2026-11-28', amountMinor: '50000' },
      ],
    );
    expect(preview?.mode).toBe('purge');
    if (preview?.mode !== 'purge') return;
    expect(preview.payments.count).toBe(2);
    expect(preview.payments.lines).toEqual([
      { date: '2026-11-20', amountMinor: '100000' },
      { date: '2026-11-28', amountMinor: '50000' },
    ]);
    expect(preview.payments.totalMinor).toBe('150000');
    expect(preview.currency).toBe('EUR');
    expect(preview.released).toEqual({ time: 7, expense: 2 });
    expect(preview.blocked).toBeNull();
    expect(deleteConfirmationMatches(preview, ' cp-009-3100-001 ')).toBe(true);
    expect(deleteConfirmationMatches(preview, 'CP-009-3100-00')).toBe(false);
  });

  it('a plan without a valid fingerprint can never be confirmed', () => {
    expect(
      readDeleteForGood({ preview: { mode: 'purge', confirmation: 'X', plan: { ...plan, fingerprint: 'nope' } } }, ''),
    ).toBeNull();
    expect(readDeleteForGood({ preview: { mode: 'draft', version: 2 } }, '')).toEqual({ mode: 'draft', version: 2 });
  });

  it('words the payments in en/es/pt, singular and plural', () => {
    expect(invoiceActionsText('en', 'deleteForGoodPayments', { count: 1 })).toBe(
      'This invoice has 1 payment. It is deleted with it.',
    );
    expect(invoiceActionsText('es', 'deleteForGoodPayments', { count: 2 })).toBe(
      'Esta factura tiene 2 pagos. Se eliminan con ella.',
    );
  });
});

describe('server fix links', () => {
  it('prefixes the base path once and drops anything off-site', () => {
    expect(appHref('', '/app/billing/invoices/x#payments')).toBe('/app/billing/invoices/x#payments');
    expect(appHref('/portal', '/app/billing')).toBe('/portal/app/billing');
    expect(appHref('/portal', '/portal/app/billing')).toBe('/portal/app/billing');
    expect(appHref('', '//evil.example/x')).toBe('');
    expect(appHref('', 'https://evil.example/x')).toBe('');
  });
});
