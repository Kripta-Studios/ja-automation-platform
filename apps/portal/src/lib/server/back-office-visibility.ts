/**
 * R5 back-office visibility (plan 10, 4.3), next to worker-pay-visibility.ts.
 *
 * A back-office user is a finance_admin, so he inherits every finance screen. With "sees
 * worker pay" off (the default) the pay destinations answer 403 on the server: Rates
 * (commercial terms carry worker pay), Detailed analysis (compensation and cost), the
 * subcontractor settlement, the Accounting pack, worker statements and the project finance
 * export. Audit and Data management are refused in both positions (B20).
 *
 * The rule is applied in hooks.server.ts before any loader runs, from the switches read live
 * from the database on every request. Hiding menu items is never the protection.
 *
 * TODO(R5, plan 10 4.3 / B12): mixed screens (Money and Home tiles, project page, Team sheet)
 * still need a per-payload key allowlist that drops cost, profit and margin for a back-office
 * user with pay off. Until then those tiles follow the finance projection.
 */

/** Routes refused to every back-office user, whatever the switches. */
const ALWAYS_BLOCKED = [/^\/audit(?:\/|$)/u, /^\/manage(?:\/|$)/u];

/** Routes refused while "sees worker pay" is off. */
const PAY_BLOCKED = [
  /^\/finance\/subcontractors(?:\/|$)/u,
  /^\/accounting(?:\/|$)/u,
  /^\/api\/accounting-pack(?:\/|$)/u,
  /^\/api\/worker-statement(?:\/|$)/u,
  /^\/api\/projects\/[^/]+\/finance-export(?:\/|$)/u,
  /^\/pay(?:\/|$)/u,
];

/** Finance views that carry worker pay, cost or profit. */
const PAY_FINANCE_VIEWS = new Set(['commercial', 'economic']);

export type BackOfficeSwitchesView = Readonly<{ seesWorkerPay: boolean }>;

/**
 * True when this request must be refused for a back-office user. `route` is the path below
 * the portal base (for example "/finance"), without a trailing "/__data.json".
 */
export function backOfficeRouteBlocked(
  route: string,
  searchParams: URLSearchParams,
  backOffice: BackOfficeSwitchesView | undefined | null,
): boolean {
  if (!backOffice) return false;
  const path = route.replace(/\/__data\.json$/u, '').replace(/\/+$/u, '') || '/';
  if (ALWAYS_BLOCKED.some((pattern) => pattern.test(path))) return true;
  if (backOffice.seesWorkerPay) return false;
  if (PAY_BLOCKED.some((pattern) => pattern.test(path))) return true;
  if (path === '/finance' && PAY_FINANCE_VIEWS.has(searchParams.get('view') ?? ''))
    return true;
  return false;
}
