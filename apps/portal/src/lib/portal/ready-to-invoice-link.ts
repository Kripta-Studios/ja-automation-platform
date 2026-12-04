/**
 * "Ready to invoice" amounts open the hours behind them (owner request 2026-12-03): the Hours
 * overview of that project, filtered to approved, billable hours on no invoice yet. Each entry
 * there opens its record, where it can be corrected or (Owner, test data) deleted.
 */
export function readyToInvoiceHoursHref(base: string, projectId: string, locale: string): string {
  const params = new URLSearchParams({
    view: 'overview',
    project: projectId,
    status: 'unbilled',
    period: 'custom',
    from: '2020-01-01',
    to: new Date().toISOString().slice(0, 10),
    // Open the entry list right away (all rows x all columns), where hours can be selected.
    cell: '*|*',
    lang: locale,
  });
  return `${base}/app/time?${params.toString()}`;
}
