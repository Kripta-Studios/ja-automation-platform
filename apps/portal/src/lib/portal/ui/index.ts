export { default as SectionCard } from './SectionCard.svelte';
export { default as FormCard } from './FormCard.svelte';
export { default as FormSection } from './FormSection.svelte';
export { default as Field } from './Field.svelte';
export { default as FieldGroup } from './FieldGroup.svelte';
export { default as ActionBar } from './ActionBar.svelte';
export { default as StatusBadge } from './StatusBadge.svelte';
export { default as TableRegion } from './TableRegion.svelte';
export { default as ResponsiveSheet } from './ResponsiveSheet.svelte';
export { default as Toast } from './Toast.svelte';
export { default as ToastRegion } from './ToastRegion.svelte';
export { default as ProblemNotice } from './ProblemNotice.svelte';
export { default as HoursInput } from './HoursInput.svelte';
export { default as CurrencySelect } from './CurrencySelect.svelte';
export { default as LocalizedPdfPanel } from './localized-pdf/LocalizedPdfPanel.svelte';
export { default as formValidation } from './form-validation';
export {
  attachFormValidation,
  enhanceFormValidation,
  formValidation as attach,
  reportFormFieldErrors,
} from './form-validation';
export type FieldGroupColumns = '1' | '2' | '3' | 'auto';
export type StatusVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral';
export type ToastVariant = 'success' | 'warning' | 'danger' | 'info';
export type ToastItem = {
  id: string;
  message: string;
  title?: string;
  variant?: ToastVariant;
  autoDismiss?: boolean;
  durationMs?: number;
  closeLabel?: string;
};
export type TableMobileMode = 'cards' | 'scroll';
export type TableCardCell = { label: string; value: string; href?: string; ariaLabel?: string };
export type TableCardAction = { href: string; label: string; ariaLabel?: string };
export type TableCardRow = {
  id?: string;
  cells: TableCardCell[];
  href?: string;
  linkLabel?: string;
  linkAriaLabel?: string;
  secondaryActions?: TableCardAction[];
};
export { default as SendBackReasonField } from './SendBackReasonField.svelte';
