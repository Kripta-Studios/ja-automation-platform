export type TimeAssignmentSpan = { from: string; through: string | null };

/** Give the closest actual assignment boundary, including dates between two contracts. */
export function suggestedTimeAssignmentDate(spans: readonly TimeAssignmentSpan[], day: string): string | null {
  if (!day || spans.some(({ from, through }) => day >= from && (!through || day <= through))) return null;
  const timestamp = Date.parse(day);
  let closest: string | null = null;
  let distance = Infinity;
  for (const { from, through } of spans) {
    const boundary = day < from ? from : through;
    if (!boundary) continue;
    const gap = Math.abs(timestamp - Date.parse(boundary));
    if (gap < distance) {
      closest = boundary;
      distance = gap;
    }
  }
  return closest;
}
