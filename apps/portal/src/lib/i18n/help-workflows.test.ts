import { describe, expect, it } from 'vitest';
import { termsText } from '../portal/client-worker-terms-copy';
import { extrasText } from '../portal/assignment-extras-copy';
import { projectOvertimeText } from '../portal/project-overtime-copy';
import { expenseInvoiceText } from '../portal/expense-invoice-copy';
import { quickInvoiceText } from '../portal/billing-quick-invoice-copy';
import { timeOwnerControlsText } from '../portal/time-owner-controls-copy';
import { invoiceActionsText } from '../portal/invoice-actions-copy';
import { moneyText } from '../portal/money-copy';
import { clientOfficesText } from '../portal/client-offices-copy';
import { helpWorkflows } from '../portal/help-workflows';
import { portalText } from '../portal-i18n';
import { translate } from './catalog';
import { workerMessageText } from '@ja/domain';
import { backOfficeText } from '../portal/back-office-copy';
import { workerMessagesText } from '../portal/worker-messages-copy';

describe('localized help workflow labels', () => {
  it.each(['en', 'es', 'pt'] as const)('shows the crew instructions only for a delegated worker in %s', (locale) => {
    expect(helpWorkflows('worker', undefined, locale).some(guide => guide.id === 'crew')).toBe(false);
    const guide = helpWorkflows('worker', undefined, locale, { crewChief: true }).find(guide => guide.id === 'crew');
    expect(guide?.route).toBe('crew');
    expect(guide?.body).toMatch({ en: /shift/, es: /turno/, pt: /turno/ }[locale]);
  });
  it.each(['es', 'pt'] as const)(
    'uses the same %s labels as the operational controls',
    (locale) => {
      const topics = helpWorkflows('owner_admin', undefined, locale);
      for (const [route, labels] of [
        ['time', ['Log time', 'Save draft', 'Submit']],
        ['expenses', ['Record expense', 'Approved', 'Worker reimbursement queue']],
        ['reports', ['Daily', 'Technical / PLC', 'Client Sign-off']],
        ['approvals', ['Project approvals']],
        ['projects', ['Team', 'Planning']],
        [
          'finance?view=economic',
          [
            'Source records',
            'Compensation settlements',
            'Expected worker payment',
          ],
        ],
        ['ledger', ['Collections / Ledger', 'Cash calendar']],
        ['accounting', ['Generate pack', 'Queued', 'Ready', 'Failed', 'Finalize']],
        ['supplier/report', ['Owner', 'Operational report']],
      ] as const) {
        const topic = topics.find((entry) => entry.route === route);
        expect(topic, route).toBeDefined();
        for (const label of labels) {
          expect(topic!.body, `${route}: ${label}`).toContain(translate(locale, label));
          expect(topic!.body, `${route}: untranslated ${label}`).not.toContain(label);
        }
      }
      const navigation = topics.find((entry) => entry.route === '');
      expect(navigation, 'role-resolved application landing').toBeDefined();
      expect(navigation!.title).toBe(
        locale === 'es'
          ? 'Buscar secciones, tareas y registros'
          : 'Encontrar seções, tarefas e registros',
      );
      // One search (Ctrl/⌘ K) with the same label as the top bar (audit T29).
      expect(navigation!.body).toContain(`${portalText(locale, 'Search')} (Ctrl/⌘ K)`);
      expect(navigation!.body).not.toContain('Shift K');
      expect(navigation!.body).toContain(portalText(locale, 'My team'));

      const billing = topics.find((entry) => entry.route === 'billing');
      expect(billing).toBeDefined();
      expect(billing!.title).toBe(
        locale === 'es'
          ? 'Preparar, revisar y emitir una factura'
          : 'Preparar, revisar e emitir uma fatura',
      );
      const billingClaims =
        locale === 'es'
          ? [
              'Período completo o hito',
              'Trabajador, Mostrar y Tipo de registro',
              'Quitar selección',
              'recuentos visibles/seleccionados',
              'tres etapas, 12 detalles y nueve accesos directos',
              'Editar ajustes del flujo seleccionado',
              translate(locale, 'New effective-dated conditions'),
              'no se creó ni emitió ningún borrador',
              'no bloquean un borrador',
              'no lo emite ni lo envía',
            ]
          : [
              'Período completo ou marco',
              'Trabalhador, Mostrar e Tipo de registro',
              'Limpar seleção',
              'quantidades visíveis/selecionadas',
              'três etapas, 12 detalhes e nove atalhos diretos',
              'Editar configurações do fluxo selecionado',
              translate(locale, 'New effective-dated conditions'),
              'nenhum rascunho foi criado ou emitido',
              'não bloqueiam um rascunho',
              'não o emite nem envia',
            ];
      for (const claim of billingClaims) expect(billing!.body, claim).toContain(claim);
      expect(billing!.body).toContain(
        locale === 'es' ? 'nunca una selección parcial' : 'nunca uma seleção parcial',
      );
      expect(JSON.stringify(topics)).not.toContain('{{');
    },
  );

  it('keeps supplier guides limited to their operational routes', () => {
    const routes = helpWorkflows('worker', 'external_technician', 'pt').map((entry) => entry.route);
    expect(routes).toEqual(['', 'time', 'expenses', 'reports', 'supplier/report']);
    expect(
      helpWorkflows('worker', 'supplier_coordinator', 'es').map((entry) => entry.route),
      // D3: the coordinator logs no own hours or expenses, so no time/expense guides.
    ).toEqual(['', 'supplier', 'reports', 'supplier/report']);
    const supplier = helpWorkflows('worker', 'external_technician', 'en');
    expect(supplier.some((entry) => entry.route === 'billing')).toBe(false);
    expect(supplier.some((entry) => entry.route === 'finance?view=economic')).toBe(false);
    expect(
      helpWorkflows('auditor_read_only', undefined, 'en').some(
        (entry) => entry.route === 'billing',
      ),
    ).toBe(false);
    expect(
      helpWorkflows('owner_admin', undefined, 'en').some((entry) => entry.route === 'billing'),
    ).toBe(true);
    expect(
      helpWorkflows('finance_admin', undefined, 'en').some((entry) => entry.route === 'billing'),
    ).toBe(true);
  });

  // Audit T81: supplier accounts never get the J&A worker claims (project
  // manager review, worker reimbursement queue, client sign-off by finance).
  it.each(['en', 'es', 'pt'] as const)(
    'gives supplier accounts their own %s guidance',
    (locale) => {
      for (const profile of ['supplier_coordinator', 'external_technician']) {
        const topics = helpWorkflows('worker', profile, locale);
        const text = JSON.stringify(topics);
        expect(text).not.toContain('{{');
        expect(text).not.toContain(translate(locale, 'Worker reimbursement queue'));
        expect(text).not.toContain(translate(locale, 'Client Sign-off'));
        expect(text).not.toMatch(
          /project reviewer|responsable del proyecto|responsável do projeto/,
        );
        const time = topics.find((entry) => entry.route === 'time');
        if (profile === 'supplier_coordinator') expect(time).toBeUndefined();
        else expect(time!.body).toContain('J&A');
      }
      const coordinator = helpWorkflows('worker', 'supplier_coordinator', locale);
      const team = coordinator.find((entry) => entry.route === 'supplier');
      expect(team!.body).toContain(portalText(locale, 'Record team hours'));
      expect(
        helpWorkflows('worker', 'external_technician', locale).some(
          (entry) => entry.route === 'supplier',
        ),
      ).toBe(false);
    },
  );
});

describe('help names the real controls (B13)', () => {
  it.each(['en', 'es', 'pt'] as const)(
    'uses the supplier and approvals button names in %s',
    (locale) => {
      const coordinator = helpWorkflows('worker', 'supplier_coordinator', locale);
      const team = coordinator.find((topic) => topic.route === 'supplier')!;
      expect(team.body).not.toMatch(/\{\{|\{count\}/u);
      const expected = {
        en: ['Save selected drafts', 'Send N drafts to J&A', 'Send back for changes'],
        es: [
          'Guardar borradores seleccionados',
          'Enviar N borradores a J&A',
          'Devolver para cambios',
        ],
        pt: ['Salvar rascunhos selecionados', 'Enviar N rascunhos à J&A', 'Devolver para ajustes'],
      }[locale];
      for (const label of expected) expect(team.body).toContain(label);

      const approvals = helpWorkflows('project_manager', undefined, locale).find(
        (topic) => topic.route === 'approvals',
      )!;
      expect(approvals.body).not.toMatch(/\{\{|\(N\)/u);
      expect(approvals.body).toContain(
        { en: 'Approve week', es: 'Aprobar semana', pt: 'Aprovar semana' }[locale],
      );
    },
  );
});

describe('R5 help topics (plan 12, section 7)', () => {
  it.each(['en', 'es', 'pt'] as const)('name the real %s controls of the R5 screens', (locale) => {
    const owner = helpWorkflows('owner_admin', undefined, locale);
    const missing = owner.find((topic) => topic.route === 'time?view=missing');
    const backOffice = owner.find((topic) => topic.route === 'projects?view=team');
    expect(missing).toBeDefined();
    expect(backOffice).toBeDefined();
    for (const key of ['missing', 'send', 'alsoEmail', 'next', 'stDone'] as const)
      expect(missing!.body, key).toContain(workerMessagesText(locale, key));
    expect(missing!.body).toContain(portalText(locale, 'Home'));
    for (const key of ['switchRole', 'needApproval', 'seePay'] as const)
      expect(backOffice!.body, key).toContain(backOfficeText(locale, key));
    expect(backOffice!.body).toContain(portalText(locale, 'Team'));

    const worker = helpWorkflows('worker', undefined, locale);
    const messages = worker.find(
      (topic) => topic.title === { en: 'Messages from the office', es: 'Mensajes de la oficina', pt: 'Mensagens do escritório' }[locale],
    );
    expect(messages).toBeDefined();
    expect(messages!.body).toContain(workerMessageText(locale, 'markDone'));
    expect(messages!.body).toContain(portalText(locale, 'Home'));
    for (const topics of [owner, worker]) expect(JSON.stringify(topics)).not.toContain('{{');
  });

  it('shows "Missing" to the owner and the back office, not to plain finance or workers', () => {
    const has = (topics: ReturnType<typeof helpWorkflows>) =>
      topics.some((topic) => topic.route === 'time?view=missing');
    expect(has(helpWorkflows('owner_admin', undefined, 'en'))).toBe(true);
    expect(has(helpWorkflows('finance_admin', undefined, 'en', { backOffice: true }))).toBe(true);
    expect(has(helpWorkflows('finance_admin', undefined, 'en'))).toBe(false);
    expect(has(helpWorkflows('worker', undefined, 'en'))).toBe(false);
    expect(has(helpWorkflows('project_manager', undefined, 'en'))).toBe(false);
    // Granting back office stays the owner's: no topic for finance or the back office.
    expect(
      helpWorkflows('finance_admin', undefined, 'en', { backOffice: true }).some(
        (topic) => topic.route === 'projects?view=team',
      ),
    ).toBe(false);
    // The worker topic is for workers only; supplier accounts keep their own guides.
    expect(
      helpWorkflows('worker', 'external_technician', 'en').some(
        (topic) => topic.title === 'Messages from the office',
      ),
    ).toBe(false);
  });
});

describe('project, invoice and pay guides', () => {
  it.each(['en', 'es', 'pt'] as const)('links each %s guide to its controls', (locale) => {
    const owner = helpWorkflows('owner_admin', undefined, locale);
    const worker = helpWorkflows('worker', undefined, locale);
    for (const [id, route, labels] of [
      ['economics', 'finance?view=economic', [moneyText(locale, 'detailed')]],
      ['twoSides', 'projects', [termsText(locale, 'title'), termsText(locale, 'sourceProject')]],
      ['extrasHelp', 'projects', [termsText(locale, 'addItem'), extrasText(locale, 'checkTitle')]],
      ['overtimeSides', 'projects', [projectOvertimeText(locale, 'title')]],
      ['invoiceSettings', 'projects', [expenseInvoiceText(locale, 'extrasLabel'), '10 h 20 min', '21 h']],
      ['invoiceFromProject', 'projects', [quickInvoiceText(locale, 'newInvoice'), quickInvoiceText(locale, 'issueButton')]],
      ['fixRecords', 'time', [timeOwnerControlsText(locale, 'actEditApprove')]],
      ['fixInvoice', 'billing', [invoiceActionsText(locale, 'fix'), invoiceActionsText(locale, 'cancel'), invoiceActionsText(locale, 'deleteForGood')]],
      ['profit', 'finance?view=overview', [moneyText(locale, 'income'), moneyText(locale, 'cost'), moneyText(locale, 'profit')]],
      ['officesContacts', 'clients', [clientOfficesText(locale, 'section')]],
    ] as const) {
      const guide = owner.find((topic) => topic.id === id);
      expect(guide?.route, id).toBe(route);
      for (const label of labels) expect(guide?.body, id).toContain(label);
      expect(worker.map((topic) => topic.id)).not.toContain(id);
    }
    const extras = worker.find((topic) => topic.id === 'workerExtras');
    expect(extras?.route).toBe('pay');
    expect(extras?.body).toContain(extrasText(locale, 'payExtras'));
    expect(extras?.body).not.toContain(termsText(locale, 'title'));
    for (const profile of ['chief', 'supplier_coordinator', 'external_technician']) {
      const guides = helpWorkflows('worker', profile, locale);
      expect(guides.map((guide) => guide.id)).not.toContain('fixRecords');
    }
    for (const guides of [owner, worker]) {
      expect(new Set(guides.map((guide) => guide.id)).size).toBe(guides.length);
      expect(JSON.stringify(guides)).not.toMatch(/\{[a-z{]/i);
    }
  });
});
