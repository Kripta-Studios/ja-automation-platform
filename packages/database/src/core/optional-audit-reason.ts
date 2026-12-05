/**
 * Legacy audit columns require nonempty text and some enforce a minimum length.
 * Preserve a short user note verbatim inside a labeled value, and distinguish an
 * omitted note from an explanation the user actually supplied.
 */
export function storedAuditReason(value: string | null | undefined, minimumLength = 1): string {
  const note = value?.trim();
  if (!note) return 'No reason provided.';
  return note.length < minimumLength ? `Note: ${note}` : note;
}
