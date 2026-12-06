import { z } from 'zod';

/**
 * Open point 26: the optional "Amount invoiced outside" sent with "Invoiced outside the
 * system" (hours and expenses, single and bulk) and with its later edit. The amount is the
 * typed text ("1200.50" or "1200,50"); the server parses it exactly for the currency.
 */
export const externalIncomeBody = z
  .object({
    amount: z.string().trim().min(1).max(20),
    currency: z.string().regex(/^[A-Z]{3}$/u),
    invoiceDate: z.iso.date(),
    reference: z.string().trim().max(200).optional(),
  })
  .strict();

/** The edit of the amount on hours or an expense already marked (null removes it). */
export const externalIncomeEdit = {
  reason: z.string().trim().max(2000).default(''),
  income: externalIncomeBody.nullable(),
  incomeVersion: z.number().int().min(1).nullable(),
};
