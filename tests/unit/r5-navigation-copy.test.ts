import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hubText } from '../../apps/portal/src/lib/portal/project-hub-copy.ts';
import {
  mobilePrimaryNavigationFor,
  portalNavigationForRole,
} from '../../apps/portal/src/lib/portal-navigation.ts';
import { translate } from '../../apps/portal/src/lib/i18n/catalog.ts';
import {
  BACK_OFFICE_COPY_KEYS,
  backOfficeText,
} from '../../apps/portal/src/lib/portal/back-office-copy.ts';
import {
  WORKER_MESSAGES_COPY_KEYS,
  workerMessagesText,
} from '../../apps/portal/src/lib/portal/worker-messages-copy.ts';
import { approvalQueueText } from '../../apps/portal/src/lib/portal/sections/approval-queue-copy.ts';
import { notificationCopy } from '../../apps/portal/src/lib/notifications/copy.ts';
import { backOfficeRouteBlocked } from '../../apps/portal/src/lib/server/back-office-visibility.ts';
import { WORKER_MESSAGE_COPY_KEYS, workerMessageText } from '@ja/domain';

/** R5 navigation (plan 10, 8.1 and 8.4; plan 16 NV1 = V1-V3) and the new copy modules. */
const labels = (nav: ReturnType<typeof portalNavigationForRole>) =>
  [...nav.primary, ...nav.secondary, ...nav.admin, ...nav.security].map((item) => item.label);

describe('navigation (V1, V2)', () => {
  it('finance reads the approval page as "Waiting for approval"; approvers keep "Approve"', () => {
    expect(labels(portalNavigationForRole('', 'finance_admin'))).toContain('Waiting for approval');
    expect(labels(portalNavigationForRole('', 'finance_admin'))).not.toContain('Approve');
    expect(labels(portalNavigationForRole('', 'owner_admin'))).toContain('Approve');
    expect(labels(portalNavigationForRole('', 'project_manager'))).toContain('Approve');
  });

  it('back office: finance menu with Time and Expenses; pay items only with "sees worker pay"', () => {
    const off = portalNavigationForRole('', 'finance_admin', undefined, {
      backOffice: { seesWorkerPay: false },
    });
    expect(off.primary.map((item) => item.label)).toEqual([
      'Home',
      'Time',
      'Expenses',
      'Projects',
      'Invoices',
      'Payments',
    ]);
    expect(mobilePrimaryNavigationFor(off).map((item) => item.label)).toEqual([
      'Home',
      'Time',
      'Expenses',
      'Invoices',
    ]);
    for (const hidden of ['Rates', 'Subcontractor settlement', 'Accounting', 'Approve', 'Audit', 'Data management'])
      expect(labels(off)).not.toContain(hidden);
    expect(labels(off)).toContain('Waiting for approval');
    const on = portalNavigationForRole('', 'finance_admin', undefined, {
      backOffice: { seesWorkerPay: true },
    });
    for (const shown of ['Rates', 'Subcontractor settlement', 'Accounting'])
      expect(labels(on)).toContain(shown);
  });

  it('every new menu label is translated', () => {
    for (const locale of ['es', 'pt'] as const)
      expect(translate(locale, 'Waiting for approval')).not.toBe('Waiting for approval');
    expect(translate('es', 'Waiting for approval')).toBe('Pendiente de aprobar');
    expect(translate('pt', 'Waiting for approval')).toBe('Aguardando aprovação');
  });
});

describe('copy modules (en/es/pt, plan 12 4.18 and 4.19)', () => {
  it('every key has three non-empty texts', () => {
    for (const locale of ['en', 'es', 'pt'] as const) {
      for (const key of BACK_OFFICE_COPY_KEYS)
        expect(backOfficeText(locale, key).trim(), `${locale}:${key}`).not.toBe('');
      for (const key of WORKER_MESSAGES_COPY_KEYS)
        expect(workerMessagesText(locale, key).trim(), `${locale}:${key}`).not.toBe('');
      for (const key of WORKER_MESSAGE_COPY_KEYS)
        expect(workerMessageText(locale, key).trim(), `${locale}:${key}`).not.toBe('');
    }
  });

  it('uses the catalogue wording', () => {
    expect(backOfficeText('en', 'needApproval')).toBe('Changes to approved records need my approval');
    expect(backOfficeText('es', 'seePay')).toBe('Puede ver el pago de los trabajadores');
    expect(backOfficeText('pt', 'offConfirm', { name: 'Pedro' })).toBe(
      'Deixar Pedro alterar registros aprovados sem consultar você?',
    );
    expect(workerMessagesText('en', 'missingHours', { days: '25 Nov' })).toBe('No hours for 25 Nov');
    expect(workerMessagesText('es', 'sendMany', { count: 4 })).toBe('Escribir a 4 personas');
    expect(workerMessagesText('pt', 'alsoEmail')).toBe('Enviar também por e-mail');
    expect(workerMessageText('es', 'title', { sender: 'Antonny' })).toBe('Mensaje de Antonny');
    expect(approvalQueueText('en', 'helpBackOffice')).toBe(
      'Only the owner approves. You can open, fix and send back.',
    );
  });

  it('the two R5 notification kinds have their own subject in each language', () => {
    for (const kind of ['worker_message', 'back_office_change'])
      for (const locale of ['en', 'es', 'pt'] as const)
        expect(notificationCopy(kind, locale).subject).not.toBe(notificationCopy('unknown_kind', locale).subject);
  });
});

describe('back-office route blocks (B11, B14, B20)', () => {
  const q = (value = '') => new URLSearchParams(value);
  it('refuses pay destinations with pay off, allows them with pay on', () => {
    const off = { seesWorkerPay: false };
    const on = { seesWorkerPay: true };
    for (const [route, query] of [
      ['/finance', 'view=commercial'],
      ['/finance', 'view=economic'],
      ['/finance/subcontractors', ''],
      ['/finance/subcontractors/export', ''],
      ['/accounting', ''],
      ['/accounting/__data.json', ''],
      ['/api/accounting-pack/abc/pdf', ''],
      ['/api/worker-statement/csv', ''],
      ['/api/projects/p1/finance-export', ''],
    ] as const) {
      expect(backOfficeRouteBlocked(route, q(query), off), `${route}?${query}`).toBe(true);
      expect(backOfficeRouteBlocked(route, q(query), on), `${route}?${query}`).toBe(false);
    }
    for (const route of ['/finance', '/billing', '/time', '/expenses', '/projects', '/ledger'])
      expect(backOfficeRouteBlocked(route, q('view=overview'), off), route).toBe(false);
  });
  it('refuses Audit and Data management in both positions; plain finance is untouched', () => {
    for (const backOffice of [{ seesWorkerPay: false }, { seesWorkerPay: true }])
      for (const route of ['/audit', '/manage', '/manage/worker-pay'])
        expect(backOfficeRouteBlocked(route, q(), backOffice)).toBe(true);
    expect(backOfficeRouteBlocked('/finance', q('view=commercial'), undefined)).toBe(false);
    expect(backOfficeRouteBlocked('/accounting', q(), null)).toBe(false);
  });
});

describe('project action row on phones (V4, plan 10 8.2)', () => {
  const source = readFileSync(
    'apps/portal/src/lib/portal/sections/ProjectActionRow.svelte',
    'utf8',
  );
  it('shows five buttons below 768 px and puts the rest under "More"; one line from 768 px', () => {
    expect(source).toContain('const PHONE_VISIBLE = 5;');
    expect(source).toMatch(/class:par-extra=\{index >= PHONE_VISIBLE\}/u);
    expect(source).toMatch(/<details class="par-more"[^>]*>\s*<summary class="par-btn">\{h\('actMore'\)\}/u);
    expect(source).toMatch(/@media \(max-width: 767\.98px\)[\s\S]*\.par-item\.par-extra \{\s*display: none;/u);
    // No sideways scroll: the row wraps, it never scrolls.
    expect(source).not.toMatch(/overflow-x:\s*(auto|scroll)/u);
    expect(hubText('es', 'actMore')).toBe('Más');
    expect(hubText('pt', 'actMore')).toBe('Mais');
  });
});
