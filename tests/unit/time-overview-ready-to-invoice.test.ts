import { describe, expect, it } from 'vitest';
import {
  overviewBillingCandidates,
  overviewBillingSets,
  overviewDrillBilling,
  overviewEntries,
  buildTimeOverview,
  type OverviewOwnerStatus,
} from '../../apps/portal/src/lib/server/time-overview.ts';
import { readyToInvoiceHoursHref } from '../../apps/portal/src/lib/portal/ready-to-invoice-link.ts';

/** "Ready to invoice" amounts open the hours behind them (owner request 2026-12-03). */
const row = (id: string, approval: string, billability: string, invoiceId: string | null) => ({
  id,
  worker_id: 'w1',
  worker_name: 'Lucas Machuca',
  project_id: 'p1',
  project_number: 'C-0020-P-001',
  project_name: 'BBS Mexico',
  work_date: '2026-11-07',
  minutes: 630,
  approval_state: approval,
  billability_state: billability,
  invoice_id: invoiceId,
});

const rows = [
  row('ready', 'approved', 'billable', null),
  row('locked-ready', 'locked', 'billable', null),
  row('pending', 'approved', 'pending', null),
  row('held', 'approved', 'billable', null),
  row('replaced', 'approved', 'pending', null),
  row('invoiced', 'approved', 'billable', 'inv-1'),
  row('draft', 'draft', 'pending', null),
  row('not-billable', 'approved', 'non_billable', null),
  row('outside', 'approved', 'non_billable', null),
];
const sets = {
  held: new Set(['held']),
  replaced: new Set(['replaced']),
  outside: new Set(['outside']),
};
const ids = (status: string, billing?: typeof sets) =>
  overviewEntries(rows, { workerId: '', status, find: '' }, billing).entries.map(
    (entry) => entry.id,
  );

describe('hours overview "Ready to invoice" filter', () => {
  it('without billing facts (other roles) keeps only approved, billable hours on no invoice', () => {
    expect(ids('unbilled')).toEqual(['ready', 'locked-ready', 'held']);
  });

  it('with billing facts (Owner/Finance) uses the project hub rule', () => {
    // Pending billability counts; hours held by a live invoice or replaced by an approved
    // correction do not.
    expect(ids('unbilled', sets)).toEqual(['ready', 'locked-ready', 'pending']);
  });

  it('"Invoiced outside" lists the marked hours, and is ignored without billing facts', () => {
    expect(ids('invoiced_outside', sets)).toEqual(['outside']);
    expect(ids('invoiced_outside')).toEqual(ids(''));
  });

  it('other statuses are unchanged by billing facts', () => {
    expect(ids('approved', sets)).toEqual(ids('approved'));
    expect(ids('draft', sets)).toEqual(['draft']);
  });

  it('asks for billing facts only for the cheap candidates of the two billing statuses', () => {
    expect(overviewBillingCandidates(rows, 'unbilled')).toEqual([
      'ready',
      'locked-ready',
      'pending',
      'held',
      'replaced',
    ]);
    expect(overviewBillingCandidates(rows, 'invoiced_outside')).toEqual([
      'not-billable',
      'outside',
    ]);
    let calls = 0;
    const facts = (wanted: string[]) => {
      calls += 1;
      return new Map(
        wanted.map((id) => [
          id,
          {
            held: id === 'held',
            replaced: id === 'replaced',
            external: id === 'outside' ? { reference: 'EXT-1' } : null,
          },
        ]),
      );
    };
    expect(overviewBillingSets(rows, 'approved', facts)).toEqual({
      held: new Set(),
      replaced: new Set(),
      outside: new Set(),
    });
    expect(calls).toBe(0);
    const outside = overviewBillingSets(rows, 'invoiced_outside', facts);
    expect([...outside.outside]).toEqual(['outside']);
    const unbilled = overviewBillingSets(rows, 'unbilled', facts);
    expect([...unbilled.held]).toEqual(['held']);
    expect([...unbilled.replaced]).toEqual(['replaced']);
    expect(calls).toBe(2);
  });

  it('links to the project hours list with the filter and the entries open', () => {
    const href = readyToInvoiceHoursHref('/j-aautomation', 'project-cp020-bbs-mexico', 'en');
    expect(href).toContain(
      '/j-aautomation/app/time?view=overview&project=project-cp020-bbs-mexico&status=unbilled&period=custom&from=2020-01-01',
    );
    const params = new URL(href, 'https://example.test').searchParams;
    expect(params.get('cell')).toBe('*|*');
    expect(params.get('lang')).toBe('en');
  });
});

describe('Owner/Finance drill-down billing payload', () => {
  const allowed = {
    mark_external: null,
    revert_external: null,
    delete: null,
    reopen: null,
    edit: null,
  };
  const status = (
    ops: Partial<OverviewOwnerStatus['ops']>,
    external: string | null = null,
  ): OverviewOwnerStatus => ({
    version: 3,
    minutes: 630,
    billabilityState: external ? 'non_billable' : 'billable',
    external: external === null ? null : { reference: external || null },
    ops: { ...allowed, ...ops },
  });
  const invoice = { id: 'inv-1', number: 'CP-IMPC-001', state: 'issued' };

  it('lists selectable entries with their allowed changes and the reason for blocked rows', () => {
    const { entries } = overviewEntries(
      [
        row('a', 'approved', 'billable', null),
        row('b', 'approved', 'non_billable', null),
        row('c', 'approved', 'billable', null),
      ],
      { workerId: '', status: '', find: '' },
    );
    let all: typeof entries | null = null;
    const overview = buildTimeOverview({
      entries,
      workers: [],
      period: { period: 'custom', from: '2026-11-01', to: '2026-11-30' },
      filters: { workerId: '', status: '', find: '' },
      params: new URLSearchParams('cell=*|*'),
      drillMatches: { limit: 200, receive: (matching) => (all = matching) },
    });
    expect(all).not.toBeNull();
    const blocked = { code: 'on_invoice', message: 'On invoice', invoice };
    const billing = overviewDrillBilling({
      canOwner: false,
      pageEntries: overview.drill!.entries,
      allEntries: all,
      statuses: new Map([
        ['a', status({ revert_external: { code: 'not_external', message: '', invoice: null } })],
        ['b', status({ mark_external: { code: 'already_external', message: '', invoice: null } }, 'EXT-9')],
        [
          'c',
          status({
            mark_external: blocked,
            revert_external: blocked,
            delete: blocked,
            reopen: blocked,
            edit: blocked,
          }),
        ],
      ]),
    });
    expect(billing.tooMany).toBe(false);
    expect(billing.selectable.map((item) => [item.id, item.ops])).toEqual([
      ['a', ['mark_external', 'reopen', 'delete', 'edit']],
      ['b', ['revert_external', 'reopen', 'delete', 'edit']],
    ]);
    expect(billing.rows.b).toMatchObject({ outside: true, reference: 'EXT-9', version: 3 });
    expect(billing.rows.c!.ops.mark_external).toEqual({ code: 'on_invoice', invoice, fix: null });
    // Safe DTO: server messages are not sent, the UI translates the code.
    expect(JSON.stringify(billing)).not.toContain('message');
  });

  it('offers draft release for owner changes and the finance mark, with the original block still visible', () => {
    const { entries } = overviewEntries([row('a', 'approved', 'billable', null)], { workerId: '', status: '', find: '' });
    const draft = { code: 'on_draft_invoice', invoice: { ...invoice, state: 'draft' }, fix: { action: 'release_draft', href: '/app/billing/invoices/inv-1' } };
    const statuses = new Map([['a', status({ edit: draft, delete: draft, reopen: draft, mark_external: draft, revert_external: { code: 'not_external', invoice: null } })]]);
    const asRole = (canOwner: boolean) => overviewDrillBilling({ canOwner, pageEntries: entries, allEntries: entries, statuses });
    expect(asRole(true).selectable[0]?.ops).toEqual(['mark_external', 'reopen', 'delete', 'edit']);
    expect(asRole(false).selectable[0]?.ops).toEqual(['mark_external']);
    expect(asRole(true).rows.a?.ops.edit).toEqual(draft);
  });

  it('does not hand over every entry when the drill is larger than the limit', () => {
    const many = Array.from({ length: 3 }, (_, index) => row(`e${index}`, 'approved', 'billable', null));
    const { entries } = overviewEntries(many, { workerId: '', status: '', find: '' });
    let all: unknown = null;
    buildTimeOverview({
      entries,
      workers: [],
      period: { period: 'custom', from: '2026-11-01', to: '2026-11-30' },
      filters: { workerId: '', status: '', find: '' },
      params: new URLSearchParams('cell=*|*'),
      drillMatches: { limit: 2, receive: (matching) => (all = matching) },
    });
    expect(all).toBeNull();
  });
});
