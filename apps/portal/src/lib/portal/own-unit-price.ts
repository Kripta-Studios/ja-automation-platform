/**
 * The person's own worker unit price for an expense category on a project (plan 02 §11
 * rule 4): built on the server by `ownExpenseUnitPrices` from his own Extras items counted by
 * quantity. Used by the expense forms to prefill "Amount each"; the person may override it.
 */
export type OwnExpenseUnitPrice = Readonly<{
  projectId: string;
  category: string;
  /** Worker unit in minor units of `payCurrency`. */
  unitMinor: string;
  payCurrency: string;
}>;

/** The prefill for one project and category, or null. */
export function ownUnitPriceFor(
  prices: readonly OwnExpenseUnitPrice[] | null | undefined,
  projectId: string,
  category: string,
): OwnExpenseUnitPrice | null {
  return (
    (prices ?? []).find((price) => price.projectId === projectId && price.category === category) ??
    null
  );
}
