export type ExpenseDecisionFacts = Readonly<{
  payer: string;
  reimburseWorker: boolean | null;
  chargeClient: boolean | null;
  settled: boolean;
}>;

/** Read the persisted receipt decisions independently; an unset choice can still need review. */
export function expenseDecisionFacts(row: Readonly<Record<string, unknown>>): ExpenseDecisionFacts {
  const payer = String(row.who_paid ?? '');
  const settled =
    Boolean(row.reimbursed_at) || ['paid', 'reimbursed'].includes(String(row.reimbursement_state));
  const classified = ['classified', 'legacy_classified'].includes(
    String(row.commercial_classification_state),
  );
  const override = row.reimbursement_override;
  let reimburseWorker: boolean | null = null;
  if (settled) reimburseWorker = true;
  else if (override != null) reimburseWorker = Number(override) === 1;
  else if (payer && payer !== 'worker') reimburseWorker = false;
  else if (classified && row.reimbursement_amount_minor != null)
    reimburseWorker = BigInt(String(row.reimbursement_amount_minor)) > 0n;
  else if (classified && row.reimbursement_state === 'not_applicable') reimburseWorker = false;

  const treatment = String(row.billing_treatment ?? '');
  const chargeClient = classified
    ? treatment.startsWith('reimbursable') || treatment === 'allowance_per_diem'
    : null;
  return { payer, reimburseWorker, chargeClient, settled };
}


/** Preserve the tax share when only the gross receipt charge changes, rounded to the nearest minor unit. */
export function proportionalReceiptTax(target: bigint, sourceGross: bigint, sourceTax: bigint): bigint {
  return sourceGross > 0n ? (target * sourceTax + sourceGross / 2n) / sourceGross : 0n;
}
