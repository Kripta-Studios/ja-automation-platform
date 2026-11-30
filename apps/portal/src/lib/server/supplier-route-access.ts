/** Restricted workforce accounts use a positive operational route allowlist.
 * Object authorization remains mandatory in each allowed handler. */
export type RestrictedWorkforceProfile = 'external_technician' | 'supplier_coordinator';

export function supplierRouteAllowed(path: string, profile: RestrictedWorkforceProfile): boolean {
  const route = path.replace(/\/__data\.json$/u, '').replace(/\/$/u, '') || '/';
  if (
    profile === 'external_technician' &&
    ['/workflow', '/workflow/capture', '/api/workflow/extract'].includes(route)
  )
    return true;
  // B8: the receipt reader (Add expense) and the capture page are open to coordinators too.
  // The reader only turns the uploaded file into text (live session, active account, one
  // read per person every 10 s) and reads or stores no records. The capture page shows a
  // coordinator only the pointer to the supplier workspace, and the field-capture
  // repository refuses coordinator captures.
  if (
    profile === 'supplier_coordinator' &&
    ['/workflow/capture', '/api/workflow/extract'].includes(route)
  )
    return true;
  if (
    [
      '/',
      '/login',
      '/time',
      '/crew',
      '/expenses',
      '/reports',
      '/profile',
      // Own password only: the handler re-checks the live session and changes
      // nothing but the signed-in person's credentials.
      '/profile/password',
      '/help',
      '/supplier',
      '/supplier/report',
      '/supplier/report.csv',
      // The in-app "not available under your access" page (T18). It shows no data.
      '/restricted',
      '/mfa-enrollment',
      '/service-worker.js',
      '/manifest.webmanifest',
      '/icon-192.png',
      '/icon-512.png',
      '/api/expenses/crew-workers',
      '/api/expenses/time-options',
      '/api/expenses/description-default',
    ].includes(route)
  )
    return true;
  if (/^\/(time|expenses|reports)\/[^/]+$/u.test(route)) {
    // These named routes are management/customer-wide views, not own records.
    return !['/expenses/export', '/reports/review', '/reports/period', '/reports/export'].includes(
      route,
    );
  }
  if (/^\/crew\/time\/[^/]+$/u.test(route)) return true;
  // Own operational report previews and receipt links use these nested endpoints.
  // The handlers retain live-session, report ownership and document classification checks.
  if (/^\/reports\/(?!period\/|review\/|export\/)[^/]+\/preview$/u.test(route)) return true;
  if (/^\/api\/documents\/[^/]+$/u.test(route)) return true;
  if (/^\/help\/[^/]+(?:\/download)?$/u.test(route)) return true;
  if (/^\/api\/auth(?:\/|$)/u.test(route)) return true;
  if (route === '/api/security/mfa') return true;
  // The localized artifact repository allows workers only their own daily/technical reports.
  if (/^\/api\/localized-pdf(?:\/|$)/u.test(route)) return true;
  if (/^\/api\/reports\/[^/]+\/attachments(?:\/|$)/u.test(route)) return true;
  return false;
}

/**
 * D3: a supplier coordinator records his technicians' hours in the supplier
 * workspace; he has no own J&A timesheet or expense claims (the repository
 * refuses them). Opening Time or Expenses leads to the team's hours instead
 * of an empty personal timesheet, and Reports to the operational report.
 * Earlier own records stay readable by id.
 */
export function supplierCoordinatorOwnRecordRedirect(
  section: string | undefined,
  profile: string | undefined,
): string | null {
  if (profile !== 'supplier_coordinator') return null;
  if (section === 'time') return 'supplier?workspaceAction=time';
  if (section === 'expenses') return 'supplier';
  // T57: no personal daily reports either (field capture refuses coordinators); the
  // Reports list leads to the supplier's operational report. Own report pages by id stay.
  if (section === 'reports') return 'supplier/report';
  return null;
}
