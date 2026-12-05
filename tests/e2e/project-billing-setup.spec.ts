import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { PortalRepository } from '@ja/database';
import { portal, signIn } from './auth.js';
import { readE2EFixturePointer } from './environment.js';
import { e2eCostCenter } from './project-cost-center.js';

test('owner configures one or two customer invoices from the project at phone, tablet and desktop widths', async ({
  page,
}, testInfo) => {
  test.skip(!['phone-360', 'phone-390', 'tablet-768', 'desktop'].includes(testInfo.project.name));
  const db = new DatabaseSync(readE2EFixturePointer().databasePath);
  const name = `Project billing setup ${testInfo.project.name} ${randomUUID()}`;
  try {
    await signIn(page, 'owner');
    await page.goto(portal('/projects'));
    await page.getByRole('button', { name: 'New project', exact: true }).click();
    const create = page.locator('form[action="?/createProject"]');
    const clientId = await create
      .locator('[name="clientId"] option[value]:not([value=""])')
      .first()
      .getAttribute('value');
    if (!clientId) throw new Error('An active client is required for project billing setup');
    await create.locator('[name="clientId"]').selectOption(clientId);
    await create.locator('[name="name"]').fill(name);
    await create
      .locator('[name="costCenterCode"]')
      .fill(e2eCostCenter('QA-BILL-SETUP', 14, testInfo.project.name, 1));
    await create.getByRole('button', { name: 'Create project', exact: true }).click();
    await expect
      .poll(() => db.prepare('SELECT id FROM project WHERE name=?').get(name))
      .toBeTruthy();
    const project = db.prepare('SELECT id FROM project WHERE name=?').get(name) as { id: string };
    await page.goto(portal(`/projects/${project.id}?tab=billing`));
    const setup = page.getByRole('region', { name: 'Project billing setup' });
    await expect(setup).toBeVisible();
    await expect(setup.getByText('One invoice with two sections')).toBeVisible();
    await expect(setup.locator('[name="mode"]')).toHaveValue('combined');
    await setup.getByRole('button', { name: 'Continue' }).click();
    await expect(setup.getByText('2. Billing details')).toBeVisible();
    const issuerSelect = setup.getByLabel('Invoice issuer (J&A Automation)');
    const issuerId = await issuerSelect.locator('option:not([value=""])').first().getAttribute('value');
    if (!issuerId) throw new Error('The fixture requires an eligible invoicing company.');
    await issuerSelect.selectOption(issuerId);
    await expect(setup.getByLabel('Labor tax profile')).toHaveValue('');
    const issuer = (
      await setup
        .getByLabel('Invoice issuer (J&A Automation)')
        .locator('option:checked')
        .textContent()
    )
      ?.replace(/ \([^)]*\)$/, '')
      .trim();
    const cadence = await setup
      .getByLabel('Labor billing cadence')
      .locator('option:checked')
      .textContent();
    const layout = await setup.getByLabel('Invoice layout').locator('option:checked').textContent();
    await setup.getByRole('button', { name: 'Continue' }).click();
    await expect(setup.getByText('3. Review each person')).toBeVisible();
    await setup.getByRole('button', { name: 'Continue' }).click();
    await expect(setup.getByText('4. Review and save')).toBeVisible();
    const review = setup.locator('dl.review');
    await expect(
      review
        .locator('div')
        .filter({ has: page.locator('dt', { hasText: 'Invoice issuer (J&A Automation)' }) })
        .locator('dd'),
    ).toHaveText(issuer ?? '');
    await expect(
      review
        .locator('div')
        .filter({ has: page.locator('dt', { hasText: 'Labor tax profile' }) })
        .locator('dd'),
    ).toHaveText('No tax profile configured');
    await expect(
      review
        .locator('div')
        .filter({ has: page.locator('dt', { hasText: 'Labor billing cadence' }) })
        .locator('dd'),
    ).toHaveText(cadence ?? '');
    await expect(
      review
        .locator('div')
        .filter({ has: page.locator('dt', { hasText: 'Invoice layout' }) })
        .locator('dd'),
    ).toHaveText(layout ?? '');
    await setup.getByLabel('Save these defaults as a reusable template').check();
    await setup.getByLabel('Template name').fill(`QA invoice ${testInfo.project.name}`);
    const viewport = page.viewportSize();
    if (!viewport) throw new Error('Viewport is required');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    ).toBe(true);
    const saveBox = await setup.getByRole('button', { name: 'Save billing setup' }).boundingBox();
    expect(saveBox).not.toBeNull();
    expect(saveBox!.height).toBeGreaterThanOrEqual(44);
    expect(saveBox!.x + saveBox!.width).toBeLessThanOrEqual(viewport.width + 1);
    await setup.getByRole('button', { name: 'Save billing setup' }).click();
    await expect
      .poll(() =>
        db
          .prepare(
            'SELECT mode FROM project_billing_setup_revision WHERE project_id=? AND version=1',
          )
          .get(project.id),
      )
      .toEqual({ mode: 'combined' });
    expect(
      db
        .prepare('SELECT stream_type,include_expenses FROM billing_rule WHERE project_id=?')
        .all(project.id),
    ).toEqual([{ stream_type: 'labor', include_expenses: 1 }]);
    await page.reload();
    await expect(page.getByRole('region', { name: 'Project billing setup' })).toBeVisible();
    await expect(setup.getByRole('button', { name: 'Review billing setup' })).toBeVisible();
    await setup.getByRole('button', { name: 'Review billing setup' }).click();
    const templateOption = page
      .getByRole('region', { name: 'Project billing setup' })
      .getByLabel('Start from a saved template')
      .locator('option')
      .filter({ hasText: `QA invoice ${testInfo.project.name}` });
    await expect(templateOption).toContainText(`QA invoice ${testInfo.project.name}`);
    await setup
      .getByLabel('Start from a saved template')
      .selectOption((await templateOption.getAttribute('value')) ?? '');
    await expect(setup.locator('[name="mode"]')).toHaveValue('combined');
    await setup.getByText('Two separate invoices').click();
    await expect(setup.locator('[name="mode"]')).toHaveValue('separate');
    await setup.getByRole('button', { name: 'Continue' }).click();
    await expect(setup.getByLabel('Expense tax profile', { exact: true })).toBeVisible();
    await setup.getByRole('button', { name: 'Continue' }).click();
    await setup.getByRole('button', { name: 'Continue' }).click();
    await setup.getByRole('button', { name: 'Save billing setup' }).click();
    await expect
      .poll(() =>
        db
          .prepare(
            'SELECT mode FROM project_billing_setup_revision WHERE project_id=? AND version=2',
          )
          .get(project.id),
      )
      .toEqual({ mode: 'separate' });
    expect(
      db
        .prepare(
          'SELECT stream_type,include_expenses FROM billing_rule WHERE project_id=? AND enabled=1 ORDER BY stream_type',
        )
        .all(project.id),
    ).toEqual([
      { stream_type: 'expense', include_expenses: 0 },
      { stream_type: 'labor', include_expenses: 0 },
    ]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    ).toBe(true);
    if (testInfo.project.name === 'desktop') {
      await page.reload();
      await setup.getByRole('button', { name: 'Review billing setup' }).click();
      await expect(setup.locator('[name="mode"]')).toHaveValue('separate');
      await expect(setup.getByText('Billing setup saved')).toBeVisible();
      await expect(
        setup.getByText('Assign an issuing legal entity revision to this project.'),
      ).toBeVisible();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByLabel('Recipient email').fill('qa-billing@example.test');
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.locator('[name="expectedVersion"]').evaluate((input) => {
        (input as HTMLInputElement).value = '0';
      });
      await setup.getByRole('button', { name: 'Save billing setup' }).click();
      await expect(setup.getByRole('alert')).toContainText('Check billing setup fields');
      await expect(setup.locator('[name="recipientEmail"]')).toHaveValue('qa-billing@example.test');
      await expect(setup.getByRole('button', { name: 'Save billing setup' })).toBeEnabled();
      expect(
        db
          .prepare('SELECT COUNT(*) count FROM project_billing_setup_revision WHERE project_id=?')
          .get(project.id),
      ).toEqual({ count: 2 });
      await page.reload();
      await setup.getByRole('button', { name: 'Review billing setup' }).click();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByLabel('Recipient email').fill('qa-billing@example.test');
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.locator('[name="recipientEmail"]').evaluate((input) => {
        (input as HTMLInputElement).value = 'invalid-address';
      });
      await setup.getByRole('button', { name: 'Save billing setup' }).click();
      await expect(setup.getByText('2. Billing details')).toBeVisible();
      await expect(setup.getByLabel('Recipient email')).toHaveAttribute('aria-invalid', 'true');
      await expect(setup.getByLabel('Recipient email')).toHaveAttribute(
        'aria-describedby',
        'billing-setup-recipientEmail-error',
      );
      await expect(setup.locator('#billing-setup-recipientEmail-error')).toHaveText(
        'Enter a valid invoice recipient email address.',
      );
      await expect(
        page
          .getByRole('dialog', { name: 'Complete the action step by step' })
          .getByLabel('Recipient email'),
      ).toBeFocused();
      await expect(setup.getByLabel('Recipient email')).toHaveValue('invalid-address');
      await page.reload();
      await setup.getByRole('button', { name: 'Review billing setup' }).click();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByLabel('Labor billing cadence').selectOption('every_14_days');
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByRole('button', { name: 'Save billing setup' }).click();
      await expect(setup.getByText('2. Billing details')).toBeVisible();
      await expect(setup.getByLabel('Labor cadence anchor date')).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      await expect(
        page
          .getByRole('dialog', { name: 'Complete the action step by step' })
          .getByLabel('Labor cadence anchor date'),
      ).toBeFocused();
      await page.reload();
      await setup.getByRole('button', { name: 'Review billing setup' }).click();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByLabel('Expense billing cadence').selectOption('every_14_days');
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByRole('button', { name: 'Save billing setup' }).click();
      await expect(setup.getByText('2. Billing details')).toBeVisible();
      await expect(setup.getByLabel('Expense cadence anchor date')).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      await expect(
        page
          .getByRole('dialog', { name: 'Complete the action step by step' })
          .getByLabel('Expense cadence anchor date'),
      ).toBeFocused();
      await page.reload();
      await setup.getByRole('button', { name: 'Review billing setup' }).click();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByRole('button', { name: 'Continue' }).click();
      await setup.getByLabel('Save these defaults as a reusable template').check();
      await setup.getByLabel('Template name').fill('A');
      await setup.getByRole('button', { name: 'Save billing setup' }).click();
      await expect(setup.getByText('4. Review and save')).toBeVisible();
      await expect(setup.getByLabel('Template name')).toHaveAttribute('aria-invalid', 'true');
      await expect(
        page
          .getByRole('dialog', { name: 'Complete the action step by step' })
          .getByLabel('Template name'),
      ).toBeFocused();
    }
  } finally {
    db.close();
  }
});

test('billing setup labels translate in Spanish and Portuguese', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  const db = new DatabaseSync(readE2EFixturePointer().databasePath);
  try {
    const row = db
      .prepare("SELECT id FROM project WHERE currency='USD' ORDER BY created_at DESC LIMIT 1")
      .get() as { id: string } | undefined;
    if (!row) throw new Error('A project is required for locale verification');
    await signIn(page, 'owner');
    async function openSetup(locale: string) {
      await page.goto(portal(`/projects/${row!.id}?tab=billing&lang=${locale}`));
      const review = page.getByRole('button', {
        name:
          locale === 'es'
            ? 'Revisar la configuración de facturación'
            : 'Revisar a configuração de faturamento',
        exact: true,
      });
      if (await review.isVisible()) await review.click();
    }
    await openSetup('es');
    await expect(page.getByText('Una factura con dos secciones')).toBeVisible();
    await openSetup('pt');
    await expect(page.getByText('Uma fatura com duas seções')).toBeVisible();
    for (const [locale, monthly, standard, detailed, summary, noTax] of [
      ['es', 'Mensual', 'Estándar', 'Detallado', 'Resumen', 'Sin perfil fiscal configurado'],
      ['pt', 'Mensal', 'Padrão', 'Detalhado', 'Resumo', 'Nenhum perfil tributário configurado'],
    ]) {
      await openSetup(locale!);
      const setup = page.locator('.billing-setup');
      await setup.locator('.actions button[type="button"]').last().click();
      await setup
        .locator('select')
        .filter({ has: page.locator('option[value="monthly"]') })
        .first()
        .selectOption('monthly');
      const layoutSelect = setup
        .locator('select')
        .filter({ has: page.locator('option[value="labor-detailed"]') });
      await layoutSelect.selectOption('default');
      await setup.locator('select[aria-label]').first().selectOption('');
      await setup.locator('.actions button[type="button"]').last().click();
      await setup.locator('.actions button[type="button"]').last().click();
      await expect(setup.locator('dl.review')).toContainText(monthly!);
      await expect(setup.locator('dl.review')).toContainText(standard!);
      await expect(setup.locator('dl.review')).toContainText(noTax!);
      for (const [value, label] of [
        ['labor-detailed', detailed],
        ['labor-summary', summary],
      ]) {
        await setup.locator('.actions button[type="button"]').first().click();
        await setup.locator('.actions button[type="button"]').first().click();
        await layoutSelect.selectOption(value!);
        await setup.locator('.actions button[type="button"]').last().click();
        await setup.locator('.actions button[type="button"]').last().click();
        await expect(setup.locator('dl.review')).toContainText(label!);
      }
    }
  } finally {
    db.close();
  }
});

test('owner saves different project-person rates, pay and expense treatment inline', async ({
  page,
}, testInfo) => {
  test.skip(!['phone-360', 'tablet-768', 'desktop'].includes(testInfo.project.name));
  const db = new DatabaseSync(readE2EFixturePointer().databasePath);
  try {
    const repository = new PortalRepository(db);
    const ownerRow = db
      .prepare("SELECT id FROM user WHERE email='owner@demo.jaautomation.test'")
      .get() as { id: string } | undefined;
    const client = db
      .prepare("SELECT id FROM client WHERE status='active' AND currency='USD' LIMIT 1")
      .get() as { id: string } | undefined;
    const workers = db
      .prepare(
        "SELECT id,name FROM user WHERE role='worker' AND status='active' ORDER BY id LIMIT 2",
      )
      .all() as Array<{ id: string; name: string }>;
    if (!ownerRow || !client || workers.length !== 2)
      throw new Error('Owner, USD client and two workers required');
    const owner = repository.principalFor(ownerRow.id);
    const project = repository.createProject(owner, {
      clientId: client.id,
      name: `Project person terms ${randomUUID()}`,
      costCenterCode: e2eCostCenter('QA-PERSON', 14, testInfo.project.name, 2),
      currency: 'USD',
      timezone: 'Europe/Madrid',
      billingModel: 'tm',
      startDate: '2026-01-01',
    });
    const futureDate = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    for (const [index, worker] of workers.entries())
      repository.assignWorker(owner, {
        projectId: project.id,
        workerId: worker.id,
        startsOn: index === 1 ? futureDate : '2026-01-01',
      });
    await signIn(page, 'owner');
    await page.goto(portal(`/projects/${project.id}?tab=billing`));
    const setup = page.getByRole('region', { name: 'Project billing setup' });
    await setup.getByRole('button', { name: 'Continue' }).click();
    await setup.getByRole('button', { name: 'Continue' }).click();
    const firstPerson = setup.locator('.person-terms').filter({
      has: page.getByRole('heading', { name: workers[0]!.name }),
    });
    const secondPerson = setup.locator('.person-terms').filter({
      has: page.getByRole('heading', { name: workers[1]!.name }),
    });
    await expect(secondPerson.getByLabel('Terms effective from')).toHaveValue(futureDate);
    await firstPerson.getByLabel('Customer hourly rate (USD)').fill('55.00');
    await firstPerson.getByLabel('Internal hourly cost (USD)').fill('20.00');
    await firstPerson.getByLabel('Worker compensation rate (USD)').fill('30.00');
    await setup.getByLabel('Copy draft terms from').selectOption(workers[0]!.id);
    await secondPerson.getByLabel('Select this person for bulk actions').check();
    await setup.getByRole('button', { name: 'Apply to selected people' }).click();
    await expect(secondPerson.getByLabel('Customer hourly rate (USD)')).toHaveValue('55.00');
    await expect(secondPerson.getByLabel('Internal hourly cost (USD)')).toHaveValue('20.00');
    await expect(secondPerson.getByLabel('Worker compensation rate (USD)')).toHaveValue('30.00');
    await secondPerson.getByLabel('Customer hourly rate (USD)').fill('70.00');
    await secondPerson.getByLabel('Internal hourly cost (USD)').fill('35.00');
    await secondPerson.getByLabel('Worker compensation rate (USD)').fill('45.00');
    await secondPerson.getByLabel('Charge customer for expense').selectOption('markup');
    await secondPerson.getByLabel('Expense markup percentage').fill('10');
    await secondPerson.getByLabel('Expense payer').selectOption('company_card');
    await secondPerson.getByLabel('Charge customer for expense').selectOption('included');
    await firstPerson.getByLabel('Select this person for bulk actions').check();
    await setup.getByRole('button', { name: 'Save selected people' }).click();
    await expect(setup.getByText('3. Review each person')).toBeVisible();
    await expect
      .poll(() =>
        db
          .prepare(
            'SELECT COUNT(*) count FROM assignment_rate_override o JOIN project_member pm ON pm.id=o.project_member_id WHERE pm.project_id=?',
          )
          .get(project.id),
      )
      .toEqual({ count: 2 });
    await page.reload();
    await setup.getByRole('button', { name: 'Continue' }).click();
    await setup.getByRole('button', { name: 'Continue' }).click();
    for (const [index, customer, internal, pay] of [
      [0, '55.00', '20.00', '30.00'],
      [1, '70.00', '35.00', '45.00'],
    ] as const) {
      const person = setup
        .locator('.person-terms')
        .filter({ has: page.getByRole('heading', { name: workers[index]!.name }) });
      await expect(person.getByLabel('Customer hourly rate (USD)')).toHaveValue(customer);
      await expect(person.getByLabel('Internal hourly cost (USD)')).toHaveValue(internal);
      await expect(person.getByLabel('Worker compensation rate (USD)')).toHaveValue(pay);
    }
    expect(
      db
        .prepare(
          'SELECT hourly_rate_minor FROM client_labor_rate WHERE project_id=? ORDER BY hourly_rate_minor',
        )
        .all(project.id),
    ).toEqual([{ hourly_rate_minor: 5500 }, { hourly_rate_minor: 7000 }]);
    expect(
      db
        .prepare(
          'SELECT hourly_rate_minor FROM internal_cost_rule WHERE project_id=? ORDER BY hourly_rate_minor',
        )
        .all(project.id),
    ).toEqual([{ hourly_rate_minor: 2000 }, { hourly_rate_minor: 3500 }]);
    expect(
      db
        .prepare(
          'SELECT payer,worker_reimbursement,client_recovery FROM assignment_expense_policy ep JOIN project_member pm ON pm.id=ep.project_member_id WHERE pm.project_id=? ORDER BY payer',
        )
        .all(project.id),
    ).toEqual([
      { payer: 'company_card', worker_reimbursement: 'none', client_recovery: 'included' },
      { payer: 'worker', worker_reimbursement: 'at_cost', client_recovery: 'at_cost' },
    ]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    ).toBe(true);
  } finally {
    db.close();
  }
});

test('missing issuer shows a recovery path before billing setup can continue', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  const db = new DatabaseSync(readE2EFixturePointer().databasePath);
  try {
    const repository = new PortalRepository(db);
    const ownerRow = db
      .prepare("SELECT id FROM user WHERE email='owner@demo.jaautomation.test'")
      .get() as { id: string } | undefined;
    if (!ownerRow) throw new Error('Owner fixture is required');
    const owner = repository.principalFor(ownerRow.id);
    const client = repository.createClient(owner, {
      legalName: `Missing issuer client ${randomUUID()}`,
      displayName: 'Missing issuer client',
      currency: 'BRL',
      timezone: 'America/Sao_Paulo',
      billingEmail: 'billing@example.test',
      billingAddress: 'Test address, São Paulo',
    });
    const project = repository.createProject(owner, {
      clientId: client.id,
      name: `Missing issuer project ${randomUUID()}`,
      costCenterCode: e2eCostCenter('QA-BILLING-PREREQUISITE', 14, testInfo.project.name, 3),
      timezone: 'America/Sao_Paulo',
      currency: 'BRL',
      billingModel: 'tm',
      startDate: '2026-01-01',
    });
    await signIn(page, 'owner');
    await page.goto(portal(`/projects/${project.id}?tab=billing`));
    const setup = page.getByRole('region', { name: 'Project billing setup' });
    await setup.getByRole('button', { name: 'Continue' }).click();
    await expect(setup.getByRole('alert')).toContainText('An active invoice issuer');
    await expect(setup.getByRole('link', { name: 'Configure invoice issuers' })).toHaveAttribute(
      'href',
      /\/app\/finance\?view=commercial&project=/,
    );
    await expect(setup.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(
      db
        .prepare('SELECT COUNT(*) count FROM project_billing_setup_revision WHERE project_id=?')
        .get(project.id),
    ).toEqual({ count: 0 });
  } finally {
    db.close();
  }
});
