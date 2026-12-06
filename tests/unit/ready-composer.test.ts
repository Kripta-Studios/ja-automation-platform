import { expect, it } from 'vitest';
import {
  readReadyComposerSelection,
  readyComposerKeys,
} from '../../apps/portal/src/lib/portal/ready-composer';
import { encodeReadySelection } from '../../apps/portal/src/lib/portal/ready-selection';
import { readyInvoiceHref, readyRuleGroups } from '../../apps/portal/src/lib/portal/ready-detail';

const url = new URL(
  'https://app.test/app/billing?mode=selected-sources&project=p&billingRuleId=combined&currency=EUR&periodStart=2026-09-01&periodEnd=2026-09-02',
);
const refs = [
  { type: 'time', id: 'time', version: 3, amountMinor: '10000' },
  { type: 'expense', id: 'hotel', version: 1, amountMinor: '2000' },
] as const;
const hash = encodeReadySelection(refs);

it('retains individual daily minima and undated milestones across the Ready invoice handoff', () => {
  const rows = [
    { type: 'milestone', id: 'm', version: 3, amount: '190000', day: '', eligibleRuleIds: ['fixed'], undatedRuleStarts: { fixed: '2026-03-01' } },
    { type: 'minimum_top_up', id: 'daily-minimum:p:w:2026-09-10', version: 1, amount: '5000', day: '2026-09-10', eligibleRuleIds: ['labor'] },
    { type: 'time', id: 't', version: 2, amount: '5000', day: '2026-09-10', eligibleRuleIds: ['labor','combined'] },
  ];
  expect(readyInvoiceHref('', 'en', 'p', 'EUR', rows)).toBe('');
  const groups = readyRuleGroups(rows);
  expect(groups.map(group => group.map(row => row.id))).toEqual([[rows[1]!.id,'t'],['m']]);
  for (const row of rows.slice(0, 2)) {
    const target = new URL(readyInvoiceHref('', 'en', 'p', 'EUR', [row]), 'https://app.test');
    const selected = readReadyComposerSelection(target, target.hash);
    expect(selected?.sources).toEqual([{type:row.type,id:row.id,version:row.version,amountMinor:row.amount}]);
    expect(selected?.periodStart).toBe(row.day || '2026-03-01');
  }
});
const selection = readReadyComposerSelection(url, hash)!;
const rows = refs.map((ref) => ({
  ...ref,
  billingState: 'unlocked',
  containingInvoice: null,
  selectedDependencies: [],
}));

it('restores exactly the reviewed hours and expenses with the selected amounts', () => {
  expect(selection.sources).toEqual(refs);
  expect(readyComposerKeys(selection, 'EUR', [...rows, { ...rows[1]!, id: 'other' }])).toEqual([
    'time:time',
    'expense:hotel',
  ]);
});

it('rejects malformed or incomplete handoffs before opening the composer', () => {
  expect(readReadyComposerSelection(url, '')).toBeNull();
  expect(readReadyComposerSelection(url, encodeReadySelection([refs[0], refs[0]]))).toBeNull();
  for (const field of ['project', 'billingRuleId', 'currency', 'periodStart', 'periodEnd']) {
    const incomplete = new URL(url);
    incomplete.searchParams.delete(field);
    expect(readReadyComposerSelection(incomplete, hash)).toBeNull();
  }
  const invalidDate = new URL(url);
  invalidDate.searchParams.set('periodStart', '2026-02-31');
  expect(readReadyComposerSelection(invalidDate, hash)).toBeNull();
});

it('blocks missing, changed, held and newly grouped rows without substituting other records', () => {
  expect(readyComposerKeys(selection, 'USD', rows)).toBeNull();
  expect(readyComposerKeys(selection, 'EUR', [rows[0]!])).toBeNull();
  for (const change of [
    { version: 4 },
    { containingInvoice: { id: 'existing' } },
    { billingState: 'invoiced' },
    { selectedDependencies: ['time', 'other'] },
  ]) {
    expect(readyComposerKeys(selection, 'EUR', [{ ...rows[0]!, ...change }, rows[1]!])).toBeNull();
  }
});
