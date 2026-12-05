import { describe, expect, it } from 'vitest';
import { helpWorkflows } from '../../apps/portal/src/lib/portal/help-workflows';
import { extrasText } from '../../apps/portal/src/lib/portal/assignment-extras-copy';
import { translate } from '../../apps/portal/src/lib/i18n/catalog';
import { pluralKey } from '../../apps/portal/src/lib/portal/plural';
import { expenseCopy } from '../../apps/portal/src/lib/portal/sections/expense-copy';
import { explicitCoverageLiterals } from '../../apps/portal/src/lib/i18n/coverage-literals';

/** UI problems the manual writers found on 2026-11-30, each traced to its cause. */
describe('manual review 2026-11-30: screen copy', () => {
  it('uses the "1 …" text only for exactly one (Portuguese calls 0 singular)', () => {
    const has = () => true;
    expect(pluralKey('pt', 'saveSendAll', { n: 0 }, has)).toBe('saveSendAll');
    expect(pluralKey('pt', 'saveSendAll', { n: 1 }, has)).toBe('saveSendAllOne');
    expect(expenseCopy('pt', 'saveSendAll', { n: 0 })).toBe('Salvar e enviar 0 despesas');
    expect(expenseCopy('pt', 'saveSendAll', { n: 1 })).toBe('Salvar e enviar 1 despesa');
    expect(expenseCopy('es', 'saveSendAll', { n: 0 })).toBe('Guardar y enviar 0 gastos');
  });

  it('keeps the case of the English label in generated translations', () => {
    expect(translate('es', 'Password')).toBe('Contraseña');
    expect(translate('pt', 'Password')).toBe('Senha');
    expect(translate('es', 'Phone')).toBe('Teléfono');
    expect(translate('es', 'AMOUNT')).toBe('IMPORTE');
    expect(translate('pt', 'to')).toBe('até');
    // Every generated value of a capitalised key starts with a capital letter.
    for (const [key, values] of Object.entries(explicitCoverageLiterals))
      if (/^[A-Z][a-z]/u.test(key))
        for (const value of values) expect(value, key).not.toMatch(/^\p{Ll}/u);
  });

  it('translates the assignment relation in the settlements worker picker', () => {
    expect(translate('es', 'Current project assignment')).toBe('Asignación actual al proyecto');
    expect(translate('pt', 'Past project assignment')).toBe('Atribuição anterior ao projeto');
  });

  it('uses one word for each status and for receipts', () => {
    expect(translate('es', 'Needs changes')).toBe('Requiere cambios');
    expect(translate('pt', 'Needs changes')).toBe('Precisa de ajustes');
    expect(translate('pt', 'Reviewer note')).toBe('Nota do revisor');
    expect(translate('pt', 'Receipt expense')).toBe('Despesa com recibo');
    expect(translate('pt', 'Choose a saved receipt')).toBe('Escolha um recibo salvo');
  });

  it.each([
    ['en', 'Your hourly rate is private.'],
    ['es', 'Tu tarifa por hora es privada.'],
    ['pt', 'Sua tarifa por hora é privada.'],
  ] as const)('explains private hourly rates and visible worker allowances in %s', (locale, rateNote) => {
    const topics = helpWorkflows('worker', undefined, locale);
    expect(topics.find(({ id }) => id === 'pay')?.body).toContain(rateNote);
    const extras = topics.find(({ id }) => id === 'workerExtras');
    expect(extras?.route).toBe('pay');
    expect(extras?.body).toContain(extrasText(locale, 'payExtras'));
  });

  it('field sweep wording: replaced records, standby, existing correction', () => {
    expect(translate('es', 'Replaced by the correction (not counted)')).toBe(
      'Sustituido por la corrección (no cuenta)',
    );
    expect(translate('pt', 'Standby reason')).toBe('Motivo do plantão / espera');
    expect(translate('es', 'Standby reason')).not.toContain('disponibilidad');
    expect(translate('es', 'An existing correction is')).toBe('Estado de la corrección existente:');
    expect(translate('es', 'Project')).toBe('Proyecto');
  });
});

