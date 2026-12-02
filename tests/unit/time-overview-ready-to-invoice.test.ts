import { describe, expect, it } from 'vitest';
import { overviewEntries } from '../../apps/portal/src/lib/server/time-overview.ts';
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

describe('hours overview "Ready to invoice" filter', () => {
  it('keeps only approved, billable hours on no invoice', () => {
    const { entries } = overviewEntries(
      [
        row('ready', 'approved', 'billable', null),
        row('locked-ready', 'locked', 'billable', null),
        row('invoiced', 'approved', 'billable', 'inv-1'),
        row('draft', 'draft', 'pending', null),
        row('not-billable', 'approved', 'non_billable', null),
      ],
      { workerId: '', status: 'unbilled', find: '' },
    );
    expect(entries.map((entry) => entry.id)).toEqual(['ready', 'locked-ready']);
  });

  it('links to the project hours overview with the filter', () => {
    const href = readyToInvoiceHoursHref('/j-aautomation', 'project-cp020-bbs-mexico', 'en');
    expect(href).toContain('/j-aautomation/app/time?view=overview&project=project-cp020-bbs-mexico&status=unbilled&period=custom&from=2020-01-01');
  });
});
