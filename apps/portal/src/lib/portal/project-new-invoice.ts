/**
 * N5 (R0, 2026-12-07): the "New invoice" button on the project Invoices tab.
 *
 * Always visible to the roles that can create invoices (owner_admin, finance_admin).
 * When the project has no invoice setup (no active billing stream, or no issuing
 * company on any active stream) the button opens the missing step, Settings →
 * "Rates, pay and invoicing", with "Finish invoice setup first." instead of being
 * hidden. Otherwise it opens New invoice with this project preselected.
 * PM, worker and auditor never see it.
 */

/** A billing_rule row as the project page receives it (`enabled`, `legal_entity_id` are read). */
export type ProjectNewInvoiceRule = Readonly<Record<string, unknown>>;

export type ProjectNewInvoiceTarget = 'hidden' | 'setup' | 'create';

/** Query value that asks the billing settings group to show "Finish invoice setup first.". */
export const INVOICE_SETUP_NOTICE = 'invoice';

const INVOICE_ROLES: ReadonlySet<string> = new Set(['owner_admin', 'finance_admin']);

export function canCreateProjectInvoice(role: string): boolean {
  return INVOICE_ROLES.has(role);
}

/** No active billing stream, or no active stream names an issuing company. */
export function projectInvoiceSetupMissing(rules: readonly ProjectNewInvoiceRule[]): boolean {
  const active = rules.filter((rule) => String(rule.enabled) === '1');
  return !active.some((rule) => String(rule.legal_entity_id ?? '').trim() !== '');
}

export function projectNewInvoiceTarget(
  role: string,
  rules: readonly ProjectNewInvoiceRule[],
): ProjectNewInvoiceTarget {
  if (!canCreateProjectInvoice(role)) return 'hidden';
  return projectInvoiceSetupMissing(rules) ? 'setup' : 'create';
}
