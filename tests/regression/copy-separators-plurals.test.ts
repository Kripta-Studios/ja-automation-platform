import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPluralOne, joinParts } from '../../apps/portal/src/lib/portal/plural';
import { hubText } from '../../apps/portal/src/lib/portal/project-hub-copy';
import { supplierExpenseText } from '../../apps/portal/src/lib/portal/supplier-expense-copy';
import { expenseCopy } from '../../apps/portal/src/lib/portal/sections/expense-copy';
import { settlementText } from '../../apps/portal/src/routes/app/finance/subcontractors/copy';
import { quickInvoiceText } from '../../apps/portal/src/lib/portal/billing-quick-invoice-copy';

// Triage item 34 (owner-13, supplier-4): separators, plurals and contradictions.
describe('plural words follow the page language', () => {
  it('uses Intl.PluralRules', () => {
    expect(isPluralOne('en', 1)).toBe(true);
    expect(isPluralOne('en', 2)).toBe(false);
    expect(isPluralOne('es', 1)).toBe(true);
    expect(isPluralOne('pt', 1)).toBe(true);
    expect(isPluralOne('pt', 3)).toBe(false);
    expect(isPluralOne('en', undefined)).toBe(false);
  });

  it('never prints "1 workers", "(s)" or "1 não enviadas"', () => {
    expect(settlementText('en', 'workers', { count: 1 })).toBe('1 worker');
    expect(settlementText('en', 'workers', { count: 3 })).toBe('3 workers');
    expect(settlementText('es', 'workers', { count: 1 })).toBe('1 trabajador');
    expect(supplierExpenseText('en', 'recoverCount', { count: 1 })).toBe('1 expense');
    expect(supplierExpenseText('pt', 'recoverCount', { count: 2 })).toBe('2 despesas');
    expect(hubText('en', 'figInDrafts', { count: 1 })).toBe('already in 1 draft invoice');
    expect(hubText('en', 'figInDrafts', { count: 2 })).toBe('already in 2 draft invoices');
    expect(hubText('es', 'attOverdue', { count: 1 })).toBe('1 factura vencida');
    expect(hubText('pt', 'attDrafts', { count: 4 })).toBe('4 rascunhos de fatura não emitidos');
    expect(expenseCopy('pt', 'drafts', { n: 1 })).toBe('1 não enviada');
    expect(expenseCopy('pt', 'drafts', { n: 2 })).toBe('2 não enviadas');
    for (const locale of ['en', 'es', 'pt'])
      for (const count of [1, 2])
        for (const key of ['figInDrafts', 'attDrafts', 'attOverdue'] as const)
          expect(hubText(locale, key, { count })).not.toContain('(');
  });

  it('the draft page no longer says an issued invoice can never change', () => {
    for (const locale of ['en', 'es', 'pt'] as const)
      expect(quickInvoiceText(locale, 'issueHelp')).toMatch(/version|versión|versão/u);
  });

  it('joins parts with one space on each side of the dot', () => {
    expect(joinParts(['C-0020-P-001', 'BBS Mexico', '', null])).toBe('C-0020-P-001 · BBS Mexico');
  });
});

// Svelte 5 removes whitespace at the start of a tag or block, so "{a}{#if b} · {b}{/if}"
// rendered "C-0020-P-001· BBS Mexico". A separator that starts a tag or block must be
// written with an explicit {' '}.
describe('no separator loses its leading space', () => {
  const pattern =
    /(\{#if [^}\n]*\}|\{:else(?: if [^}\n]*)?\}|\{#each [^}\n]*\}|(?<![=\-/])>)([ \t]*\n?[ \t]*)(?=·)/gu;
  function files(directory: string): string[] {
    return readdirSync(directory).flatMap((name) => {
      const path = join(directory, name);
      return statSync(path).isDirectory()
        ? files(path)
        : path.endsWith('.svelte')
          ? [path]
          : [];
    });
  }

  it('finds none in the portal markup', () => {
    const offenders: string[] = [];
    for (const file of files(resolve(process.cwd(), 'apps/portal/src'))) {
      const source = readFileSync(file, 'utf8');
      const scriptEnd = source.lastIndexOf('</script>');
      let markup = scriptEnd >= 0 ? source.slice(scriptEnd) : source;
      const styleStart = markup.indexOf('<style');
      if (styleStart >= 0) markup = markup.slice(0, styleStart);
      for (const match of markup.matchAll(pattern)) {
        if (!match[2]) continue;
        if (match[1] === '>') {
          const open = markup.lastIndexOf('<', match.index);
          if (open >= 0 && markup[open + 1] === '/') continue;
        }
        offenders.push(`${file}: ${markup.slice(match.index, match.index + 40)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('a date with an abbreviation point does not double the sentence period', () => {
  it('prints "antes de 20 de nov." once in Portuguese', () => {
    const text = supplierExpenseText('pt', 'techSupplierSince', {
      project: 'BBS Mexico',
      supplier: 'Acme',
      date: '20 de nov.',
    });
    expect(text).not.toMatch(/\.\.(?!\.)/);
    expect(text.endsWith('antes de 20 de nov.')).toBe(true);
    expect(
      supplierExpenseText('en', 'techSupplierSince', {
        project: 'P',
        supplier: 'S',
        date: 'Nov 20',
      }),
    ).toMatch(/before Nov 20\.$/);
  });
});
