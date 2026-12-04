/** Headings inside the "More" disclosure. Items without a group render in a plain list. */
export type NavGroup = 'management' | 'finance' | 'account';

export type NavItem = {
  section: string;
  label: string;
  icon: string;
  href?: string;
  financeOnly?: boolean;
  /** Short label for the phone bar (at most ~10 characters in every locale). */
  shortLabel?: string;
  /** Presentation group inside "More"; `account` items live only in the account menu. */
  group?: NavGroup;
};

export type PortalRole =
  | 'worker'
  | 'project_manager'
  | 'finance_admin'
  | 'owner_admin'
  | 'auditor_read_only';

/**
 * The navigation contract is deliberately a projection of permissions, not a
 * list of every route the portal happens to expose.  Route authorization still
 * lives on the server; this contract keeps the role's normal workflow legible
 * and prevents confidential destinations from becoming navigation clutter.
 */
export type PortalNavigation = {
  primary: readonly NavItem[];
  secondary: readonly NavItem[];
  admin: readonly NavItem[];
  security: readonly NavItem[];
  /**
   * Optional phone bar projection. Always the same objects as `primary` so the
   * active-item identity still works; never adds a destination.
   */
  mobile?: readonly NavItem[];
};

export type NavSubsection = { label: string; href: string };
export type NavShortcut = NavItem & { parentLabel: string };

/** Search existing role-authorized destinations down to their visible settings. */
export function navigationShortcutsFor(
  items: readonly NavItem[],
  itemHref: (item: NavItem) => string,
  role?: string | null,
): NavShortcut[] {
  const seen = new Set(items.map(itemHref));
  return items.flatMap((item) =>
    subsectionsForNavItem(item, itemHref(item), role).flatMap((shortcut) => {
      if (seen.has(shortcut.href)) return [];
      seen.add(shortcut.href);
      return [{ ...item, ...shortcut, parentLabel: item.label }];
    }),
  );
}

/** Carry only an authorized project selection between the related finance views. */
export function financeProjectNavigationHref(
  href: string,
  {
    base,
    section,
    url,
    projectId,
  }: { base: string; section: string; url: URL; projectId?: string },
): string {
  if (section !== 'finance' || !projectId) return href;
  const target = new URL(href, url);
  const financePath = `${base}/app/finance`;
  const views = ['overview', 'economic', 'commercial'];
  if (
    url.pathname.replace(/\/+$/u, '') !== financePath ||
    target.origin !== url.origin ||
    target.pathname.replace(/\/+$/u, '') !== financePath ||
    !views.includes(url.searchParams.get('view') || 'overview') ||
    !views.includes(target.searchParams.get('view') || 'overview') ||
    target.searchParams.has('project')
  )
    return href;
  target.searchParams.set('project', projectId);
  return `${target.pathname}${target.search}${target.hash}`;
}

/**
 * Only link to sections that the destination renders for this role. The
 * ordinary row remains the page link; these are optional shortcuts into its
 * existing tabs and stable element IDs.
 */
export function subsectionsForNavItem(
  item: NavItem,
  href: string,
  role?: string | null,
): readonly NavSubsection[] {
  const link = (label: string, hash?: string, params?: Record<string, string>): NavSubsection => {
    const target = new URL(href, 'https://portal.invalid');
    for (const [key, value] of Object.entries(params ?? {})) target.searchParams.set(key, value);
    if (hash) target.hash = hash;
    return { label, href: `${target.pathname}${target.search}${target.hash}` };
  };
  const owner = role === 'owner_admin';
  const finance = role === 'finance_admin' || owner;

  if (item.section === 'today' && role === 'worker')
    return [
      link('Your workday', '#agenda-heading'),
      link('Upcoming assignments', '#upcoming-assignments-heading'),
    ];
  if (item.section === 'today' && (owner || role === 'project_manager'))
    return [
      link('Field operations overview', '#dashboard-overview'),
      link('Active project board', '#dashboard-project-board'),
    ];
  // Time and Expenses open on their overview; the former list anchors
  // (#time-records, #expense-records, #time-owner-batch-title) no longer
  // exist, so no shortcut points at them.
  if (item.section === 'time' || item.section === 'expenses') return [];
  if (item.section === 'reports')
    return [
      link('Daily', '#report-panel-daily', { view: 'daily' }),
      link('Technical / PLC', '#report-panel-technical', { view: 'technical' }),
      link('Client Sign-off', '#report-panel-signoff', { view: 'signoff' }),
    ];
  if (item.section === 'projects' && item.label === 'Projects')
    return role === 'project_manager'
      ? [link('Authorized projects'), link('Assign worker', undefined, { action: 'assign-worker' })]
      : owner || role === 'finance_admin'
        ? [
            link('Project calendar', '#project-calendar'),
            link('Project register', '#project-register'),
            ...(owner ? [link('Assignment history', '#assignment-history', { history: '1' })] : []),
          ]
        : [];
  if (item.section === 'projects' && item.label === 'Clients')
    return [
      link('Filter clients', '#client-directory-filters'),
      link('Clients', '#client-directory-list'),
    ];
  if (item.section === 'projects' && item.label === 'Team')
    return [
      link('Specialists', '#team-panel-specialists', { directory: 'specialists' }),
      link('Search team', '#team-search', { directory: 'specialists' }),
    ];
  if (item.section === 'approvals')
    return [
      link('Time', '#approval-queue', { tab: 'time' }),
      link('Expenses', '#approval-queue', { tab: 'expenses' }),
      link('Reports', '#approval-queue', { tab: 'reports' }),
    ];
  if (item.section === 'planning')
    return [
      link('Planning', '#planning-day-agenda'),
      ...(owner || role === 'project_manager'
        ? [link('Publish assignment', '#planning-create-form')]
        : []),
      ...(owner ? [link('Manage worker expertise', '#planning-skills')] : []),
    ];
  if (item.section === 'documents')
    return [
      link('Register a private artifact', '#document-upload'),
      link('Documents', '#document-list'),
    ];
  if (item.section === 'supplier' && item.label !== 'Operational report') {
    const workspace = (label: string, action: string): NavSubsection =>
      link(label, '#supplier-workspace', { workspaceAction: action });
    return owner
      ? [
          workspace('Supplier directory', 'directory'),
          workspace('Supplier setup', 'setup'),
          workspace('Supplier access', 'authorize'),
          workspace('Supplier personnel', 'personnel'),
          workspace('Supplier report', 'report'),
        ]
      : [
          workspace('Supplier personnel', 'personnel'),
          workspace('Supplier time', 'time'),
          workspace('Supplier report', 'report'),
        ];
  }
  if (item.section === 'supplier' && item.label === 'Operational report')
    return [
      link('Project', '#supplier-report-project'),
      link('Operational report', '#supplier-report'),
    ];
  if (item.section === 'crew')
    return owner
      ? [link('Assign a crew chief', '#crew-assign'), link('Crew delegations', '#crew-delegations')]
      : [link('Project', '#crew-project'), link('Work date', '#crew-date')];
  if (item.section === 'manage' && owner)
    return [
      link('Operational records', undefined, { type: 'expense' }),
      link('Planning', undefined, { area: 'planning_assignment' }),
      link('Availability', undefined, { area: 'worker_availability' }),
      link('Documents', undefined, { area: 'document' }),
      link('Technical changes', undefined, { area: 'technical_change' }),
      link('Milestones', undefined, { area: 'project_milestone' }),
    ];
  if (item.section === 'finance' && item.label === 'Money')
    return [
      link('Forecast and budget control', '#finance-alerts'),
      link('Source records', '#finance-source-records', { view: 'economic' }),
    ];
  if (item.section === 'finance' && item.label === 'Budgets and forecast')
    return [
      link('Portfolio views', '#finance-source-records', { source: 'portfolio' }),
      link('Workers', '#finance-source-records', { source: 'workers' }),
      link('Time', '#finance-source-records', { source: 'time' }),
      link('Expenses', '#finance-source-records', { source: 'expenses' }),
      link('Compensation settlements', '#worker-payments', { source: 'settlements' }),
    ];
  if (item.section === 'finance' && item.label === 'Rates' && finance)
    return [
      link('How labor terms are selected', '#commercial-terms-summary'),
      link('Worker compensation', '#finance-worker-compensation', {
        task: 'Worker compensation',
      }),
      link('Internal loaded cost', '#finance-internal-cost-form', {
        task: 'Internal loaded cost',
      }),
      link('Project issuing authority', '#project-issuing-authority', {
        task: 'Project issuing authority',
      }),
      link('Project commercial and time policy', '#project-commercial-policy', {
        task: 'Project commercial and time policy',
      }),
    ];
  if (item.section === 'billing')
    return [
      link('Invoices', undefined, { view: 'invoices' }),
      link('Billing streams', undefined, { view: 'streams' }),
      ...(finance ? [link('Configure billing', undefined, { view: 'setup' })] : []),
    ];
  if (item.section === 'ledger')
    return [
      link('Filter collections', '#collections-ledger-filters'),
      link('Collections / Ledger', '#collections-ledger-register'),
    ];
  if (item.section === 'accounting')
    return [
      ...(finance ? [link('Generate monthly Accounting Pack', '#accounting-generate')] : []),
      link('Accounting Pack register', '#accounting-register'),
    ];
  if (item.section === 'pay')
    return [
      link('Worker statement', '#pay-export-title'),
      link('Own activity detail', '#pay-activity-title'),
      link('Reimbursement status', '#pay-reimbursements-title'),
    ];
  if (item.section === 'profile')
    return [
      link('Expertise and availability', '#profile-skills'),
      link('Profile & security', '#account-mfa'),
    ];
  return [];
}

/**
 * Resolve the authenticated user's landing destination. Finance roles do not
 * have an operational Today destination in their allowlist, so the portal
 * root must land on the read-only Finance Overview instead of rendering a
 * page with no active navigation item.
 */
export function portalLandingForRole(base: string, role?: string | null): string {
  // Finance starts on Home: what needs them (ready to invoice, overdue, drafts, approvals).
  if (role === 'auditor_read_only') {
    return `${base}/app/finance?view=overview`;
  }
  return `${base}/app/`;
}

const item = (
  section: string,
  label: string,
  icon: string,
  href?: string,
  extra: Pick<NavItem, 'shortLabel' | 'group'> = {},
): NavItem => ({
  section,
  label,
  icon,
  ...(href ? { href } : {}),
  ...extra,
});
const grouped = (group: NavGroup, entry: NavItem): NavItem => ({ ...entry, group });

/**
 * Return the allowlisted navigation for a role.  Unknown or missing roles use
 * the worker-safe menu so an incomplete session cannot reveal administrative
 * or financial destinations through the shell.
 */
export type PortalNavigationOptions = Readonly<{
  /** The worker holds an active crew-chief delegation today. */
  crewChief?: boolean;
  /**
   * R5: a finance_admin with the back-office capability (plan 10, 8.1). Still a projection:
   * the server decides access. Pay destinations only with "sees worker pay" on.
   */
  backOffice?: Readonly<{ seesWorkerPay: boolean }> | null;
}>;

export function portalNavigationForRole(
  base: string,
  role?: string | null,
  workforceProfile?: string,
  options: PortalNavigationOptions = {},
): PortalNavigation {
  const route = (section: string, view?: string): string =>
    `${base}/app/${section}${view ? `?view=${encodeURIComponent(view)}` : ''}`;

  if (workforceProfile === 'external_technician' || workforceProfile === 'supplier_coordinator') {
    const coordinator = workforceProfile === 'supplier_coordinator';
    // One "My team" entry (personnel, team hours and report are tabs inside
    // it) instead of three overlapping entries; Time is the person's own.
    const myTeam = item('supplier', 'My team', '◌', undefined, { shortLabel: 'Team' });
    const time = item('time', 'Time', '◷');
    const expenses = item('expenses', 'Expenses', '◇');
    const reports = item('reports', 'Reports', '▤');
    const operationalReport = item('supplier', 'Operational report', '▤', route('supplier/report'), {
      shortLabel: 'Report',
    });
    if (coordinator)
      // D3 (round 2): the coordinator records his team's hours in My team and never
      // his own hours or expenses, so Time and Expenses are not offered (they only
      // redirected to My team).
      // T57 (round 3): nor a personal daily-report page ("Tell the office what you did
      // today"): field capture refuses coordinators, so his report is the operational one.
      return {
        primary: [myTeam, operationalReport],
        mobile: [myTeam, operationalReport],
        secondary: [item('profile', 'Profile', '◎'), item('help', 'Help', '?')],
        admin: [],
        security: [],
      };
    return {
      // Field work only (R9/W5): the digital-worker tools are not part of a
      // field worker's navigation (their routes keep their own authorization).
      primary: [time, expenses, reports],
      secondary: [operationalReport, item('profile', 'Profile', '◎'), item('help', 'Help', '?')],
      admin: [],
      security: [],
    };
  }

  // Crew hours only for an active crew chief (T44/T73): then it sits in the
  // daily bar next to the chief's own Time; everyone else never sees it.
  const workerToday = item('today', 'Today', '⌂');
  const workerTime = item('time', 'Time', '◷');
  const workerCrew = item('crew', 'Crew hours', '◌', undefined, { shortLabel: 'Crew' });
  const workerExpenses = item('expenses', 'Expenses', '◇');
  const worker: PortalNavigation = {
    primary: [
      workerToday,
      workerTime,
      ...(options.crewChief ? [workerCrew] : []),
      workerExpenses,
      item('reports', 'Reports', '▤'),
    ],
    secondary: [item('pay', 'My Pay', '$'), item('profile', 'Profile', '◎')],
    admin: [],
    security: [],
    ...(options.crewChief ? { mobile: [workerToday, workerTime, workerCrew, workerExpenses] } : {}),
  };

  switch (role) {
    case 'project_manager': {
      // Daily PM work first; everything else sits under "More".
      const home = item('today', 'Home', '⌂');
      const approve = item('approvals', 'Approve', '✓');
      const time = item('time', 'Time', '◷');
      const expenses = item('expenses', 'Expenses', '◇');
      const projects = item('projects', 'Projects', '▦');
      return {
        primary: [home, approve, time, expenses, projects],
        secondary: [
          grouped('management', item('projects', 'Team', '◌', route('projects', 'team'))),
          grouped('management', item('planning', 'Planning', '⌘')),
          grouped('management', item('reports', 'Reports', '▤')),
          grouped('management', item('documents', 'Documents', '▧')),
          grouped('account', item('pay', 'My Pay', '$')),
          grouped('account', item('profile', 'Profile', '◎')),
        ],
        admin: [],
        security: [],
        mobile: [home, approve, time, projects],
      };
    }
    case 'finance_admin': {
      if (options.backOffice) {
        // R5 back office: the finance menu with Time and Expenses, because he edits them.
        // Finance cannot approve, so the approval page is "Waiting for approval" (8.4).
        const home = item('today', 'Home', '⌂');
        const time = item('time', 'Time', '◷');
        const expenses = item('expenses', 'Expenses', '◇');
        const invoices = item('billing', 'Invoices', '◫');
        const pay = options.backOffice.seesWorkerPay;
        return {
          primary: [home, time, expenses, item('projects', 'Projects', '▦'), invoices, item('ledger', 'Payments', '▤')],
          secondary: [
            item('approvals', 'Waiting for approval', '✓'),
            grouped('finance', item('finance', 'Money', '↗', route('finance', 'overview'))),
            grouped('finance', item('finance', 'Cash calendar', '▥', route('finance/cash'))),
            grouped('finance', item('finance', 'Currency conversions', '↔', route('finance/conversions'))),
            ...(pay
              ? [
                  grouped('finance', item('finance', 'Rates', '⚙', route('finance', 'commercial'))),
                  grouped(
                    'finance',
                    item('finance', 'Subcontractor settlement', '▤', route('finance/subcontractors')),
                  ),
                  grouped('finance', item('accounting', 'Accounting', '▥')),
                ]
              : []),
            item('documents', 'Documents', '▧'),
            item('profile', 'Profile', '◎'),
          ],
          admin: [],
          security: [],
          mobile: [home, time, expenses, invoices],
        };
      }
      return {
        primary: [
          item('today', 'Home', '⌂'),
          item('finance', 'Money', '↗', route('finance', 'overview')),
          item('projects', 'Projects', '▦'),
          item('billing', 'Invoices', '◫'),
          item('ledger', 'Payments', '▤'),
        ],
        secondary: [
          // Finance cannot approve (operationalApproverRoles): same page, honest label (8.4).
          item('approvals', 'Waiting for approval', '✓'),
          grouped('finance', item('finance', 'Cash calendar', '▥', route('finance/cash'))),
          grouped(
            'finance',
            item('finance', 'Subcontractor settlement', '▤', route('finance/subcontractors')),
          ),
          grouped('finance', item('finance', 'Currency conversions', '↔', route('finance/conversions'))),
          grouped('finance', item('accounting', 'Accounting', '▥')),
          grouped('finance', item('finance', 'Rates', '⚙', route('finance', 'commercial'))),
          item('documents', 'Documents', '▧'),
          item('profile', 'Profile', '◎'),
        ],
        admin: [],
        security: [],
      };
    }
    case 'owner_admin': {
      // Five daily jobs (Time and Expenses stay separate screens) and one
      // "More" with two plain headings. Nothing is removed: every former
      // destination is still in "More", the account menu or the search.
      const home = item('today', 'Home', '⌂');
      const approve = item('approvals', 'Approve', '✓');
      const time = item('time', 'Time', '◷');
      const expenses = item('expenses', 'Expenses', '◇');
      const projects = item('projects', 'Projects', '▦');
      const invoices = item('billing', 'Invoices', '◫');
      return {
        primary: [home, approve, time, expenses, projects, invoices],
        secondary: [
          grouped('management', item('projects', 'Clients', '◉', route('projects', 'clients'))),
          grouped('management', item('projects', 'Team', '◌', route('projects', 'team'))),
          grouped('management', item('supplier', 'Suppliers', '◌')),
          grouped('management', item('planning', 'Planning', '⌘')),
          grouped('management', item('crew', 'Crew hours', '◌')),
          grouped('management', item('documents', 'Documents', '▧')),
          grouped('management', item('reports', 'Reports', '▤')),
          grouped('finance', item('finance', 'Money', '↗', route('finance', 'overview'))),
          grouped('finance', item('ledger', 'Payments', '▤')),
          grouped('finance', item('finance', 'Cash calendar', '▥', route('finance/cash'))),
          grouped(
            'finance',
            item('finance', 'Subcontractor settlement', '▤', route('finance/subcontractors')),
          ),
          grouped('finance', item('finance', 'Currency conversions', '↔', route('finance/conversions'))),
          grouped('finance', item('finance', 'Rates', '⚙', route('finance', 'commercial'))),
          grouped('finance', item('accounting', 'Accounting', '▥')),
          grouped('account', item('profile', 'Profile', '◎')),
        ],
        admin: [grouped('finance', item('manage', 'Data management', '⚙'))],
        security: [grouped('finance', item('audit', 'Audit', '⌁'))],
        mobile: [home, approve, time, invoices],
      };
    }
    case 'auditor_read_only': {
      const auditorMoney = item('finance', 'Money', '↗', route('finance', 'overview'));
      const auditorProjects = item('projects', 'Projects', '▦');
      const auditorInvoices = item('billing', 'Invoices', '◫');
      const auditorPayments = item('ledger', 'Payments', '▤');
      return {
        // Read-only entries for every area the auditor may read (R6); the
        // server still enforces read-only access on each page and action.
        primary: [
          auditorMoney,
          auditorProjects,
          item('time', 'Time', '◷'),
          item('expenses', 'Expenses', '◇'),
          auditorInvoices,
          auditorPayments,
        ],
        secondary: [
          item('finance', 'Budgets and forecast', '∑', route('finance', 'economic')),
          item('accounting', 'Accounting', '▥'),
          item('profile', 'Profile', '◎'),
        ],
        admin: [],
        security: [item('audit', 'Audit', '⌁')],
        // Phone bar: the money registers the auditor reads most (T74).
        mobile: [auditorMoney, auditorInvoices, auditorPayments, auditorProjects],
      };
    }
    case 'worker':
    default:
      return worker;
  }
}

/** Short alias for callers that only need the role projection. */
export const navigationForRole = portalNavigationForRole;

/**
 * Project the role-authorized primary navigation onto the compact phone bar.
 * The drawer remains the source of truth for secondary and administrative
 * destinations; this helper only limits presentation and never adds routes.
 */
export function mobilePrimaryNavigationFor(navigation: PortalNavigation): readonly NavItem[] {
  const primary = new Set(navigation.primary);
  const mobile = navigation.mobile?.filter((entry) => primary.has(entry)) ?? [];
  return mobile.length ? mobile.slice(0, 4) : navigation.primary.slice(0, 4);
}

/** Destinations shown inside the sidebar's "More" disclosure, in display order. */
export function moreNavigationGroups(
  navigation: Pick<PortalNavigation, 'secondary' | 'admin' | 'security'>,
): Array<{ group: NavGroup | 'other'; items: NavItem[] }> {
  const order: Array<NavGroup | 'other'> = ['other', 'management', 'finance'];
  const all = [...navigation.secondary, ...navigation.admin, ...navigation.security];
  return order
    .map((group) => ({
      group,
      items: all.filter((entry) => (entry.group ?? 'other') === group),
    }))
    .filter((entry) => entry.items.length > 0);
}

export type PortalNavigationLocation = {
  base: string;
  section: string;
  url: URL;
  role?: string | null;
  itemHref: (item: NavItem) => string;
};

/**
 * Identify one destination from its route and view, independently of filters,
 * sorting, pagination or language. Pass the complete navigation, including
 * secondary views, even when rendering only the compact primary phone bar.
 */
export function activeNavItem(
  items: readonly NavItem[],
  { base, section, url, role, itemHref }: PortalNavigationLocation,
): NavItem | undefined {
  const pathname = (target: URL): string => target.pathname.replace(/\/+$/u, '');
  const root = `${base}/app`;
  const current = pathname(url) === root ? new URL(portalLandingForRole(base, role), url) : url;
  const currentPath = pathname(current);
  const candidates = items.map((item) => ({ item, target: new URL(itemHref(item), url) }));
  const matchingPaths = candidates.filter(({ target }) => {
    const targetPath = pathname(target);
    return (
      targetPath === currentPath ||
      (targetPath !== root && currentPath.startsWith(`${targetPath}/`))
    );
  });
  // A supplier's operational report is a distinct destination beneath the
  // supplier section. Prefer the closest route before comparing query views.
  const closestPathLength = Math.max(...matchingPaths.map(({ target }) => pathname(target).length));
  const available = matchingPaths.length
    ? matchingPaths.filter(({ target }) => pathname(target).length === closestPathLength)
    : candidates.filter(({ item }) => item.section === section);
  const view = current.searchParams.get('view') ?? '';
  return (
    available.find(({ target }) => (target.searchParams.get('view') ?? '') === view) ??
    available.find(({ target }) => !target.searchParams.get('view')) ??
    available[0]
  )?.item;
}

export function isNavItemActive(
  item: NavItem,
  items: readonly NavItem[],
  location: PortalNavigationLocation,
): boolean {
  return activeNavItem(items, location) === item;
}

/** Personal inbox access follows the server's internal-workforce role boundary. */
export function portalGlobalNavigationForRole(
  role?: string | null,
  workforceProfile?: string,
): readonly NavItem[] {
  if (
    workforceProfile ||
    !['worker', 'project_manager', 'finance_admin', 'owner_admin', 'auditor_read_only'].includes(
      role ?? '',
    )
  )
    return [];
  return [item('notifications', 'Notifications', '♧')];
}

/**
 * Keep the account menu a small, role-safe projection of the navigation that
 * the shell already received, including authorized personal destinations.
 */
export function accountNavigationFor(
  navigation: PortalNavigation,
  globalNavigation: readonly NavItem[] = [],
): NavItem[] {
  const seen = new Set<string>();
  const allowedSections = new Set(['pay', 'documents', 'profile', 'notifications']);
  const candidates = [
    ...navigation.primary,
    ...navigation.secondary,
    ...navigation.admin,
    ...navigation.security,
    ...globalNavigation,
  ];

  return candidates.filter((item) => {
    if (!allowedSections.has(item.section) || seen.has(item.section)) return false;
    seen.add(item.section);
    return true;
  });
}

/**
 * Compatibility projections for older browser helpers.  The shell no longer
 * composes these independent lists; all production navigation goes through
 * `portalNavigationForRole` above.
 */
export const primaryNavigation: NavItem[] = [...portalNavigationForRole('', 'worker').primary];
export const secondaryNavigation: NavItem[] = [...portalNavigationForRole('', 'worker').secondary];
export function adminNavigation(base: string): NavItem[] {
  const owner = portalNavigationForRole(base, 'owner_admin');
  return [...owner.primary, ...owner.secondary, ...owner.security];
}
export const securityNavigation: NavItem[] = [
  ...portalNavigationForRole('', 'owner_admin').security,
];

export const portalTitles: Record<string, string> = {
  today: 'Today',
  workflow: 'Digital workers',
  time: 'Time entries',
  reports: 'Daily and technical reports',
  expenses: 'Expenses and receipts',
  projects: 'Projects',
  pay: 'My Pay',
  documents: 'Documents',
  notifications: 'Notifications',
  profile: 'Profile and security',
  planning: 'Resource planning',
  approvals: 'Approval queue',
  billing: 'Invoices',
  finance: 'Project finance',
  ledger: 'Payments',
  accounting: 'Monthly Accounting Pack',
  audit: 'Audit log',
};

/** Titles for navigation items that share a route but expose a query view. */
export const portalViewTitles: Record<string, Record<string, string>> = {
  projects: {
    clients: 'Clients',
    team: 'Team',
  },
  reports: {
    technical: 'PLC / technical reports',
  },
  billing: {
    invoices: 'Invoices',
    streams: 'Billing streams',
  },
  finance: {
    overview: 'Money',
    economic: 'Budgets and forecast',
    commercial: 'Rates',
  },
};

export function portalTitleFor(section: string, view?: string | null): string {
  return (view && portalViewTitles[section]?.[view]) || portalTitles[section] || '';
}
