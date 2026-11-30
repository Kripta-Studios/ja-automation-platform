import { translateControlledValue } from '$lib/i18n/controlled-values';
import { expenseCategories } from './expense-categories';

/**
 * Browser review 2026-11-30: when a worker leaves the note empty, the server stores a
 * default description in the recorder's language ("Hotel expense", "Gasto: Combustible").
 * Shown to someone else, or next to the category, it read in the wrong language or
 * repeated the category ("Hotel expense · Alojamiento (hotel)"). Screens recognise that
 * generated text and show the category in the page language instead.
 */
export function isGeneratedExpenseDescription(description: unknown, category: unknown): boolean {
  const text = String(description ?? '').trim();
  if (!text) return false;
  if (['Expense', 'Gasto', 'Despesa'].includes(text)) return true;
  const value = String(category ?? '');
  if (!value) return false;
  const english = expenseCategories.find(([key]) => key === value)?.[1];
  if (english && text === `${english} expense`) return true;
  return (
    text === `Gasto: ${translateControlledValue('es', 'expenseCategory', value)}` ||
    text === `Despesa: ${translateControlledValue('pt', 'expenseCategory', value)}`
  );
}

/** The person's own note, or '' when the stored text is only the generated default. */
export function shownExpenseDescription(description: unknown, category: unknown): string {
  return isGeneratedExpenseDescription(description, category) ? '' : String(description ?? '');
}
