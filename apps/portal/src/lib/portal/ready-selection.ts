export const READY_SELECTION_LIMIT = 1000;

export type ReadySourceRef = {
  type: 'time' | 'expense' | 'milestone' | 'minimum_top_up';
  id: string;
  version: number;
  amountMinor: string;
};

export function encodeReadySelection(refs: readonly ReadySourceRef[]): string {
  return '#' + new URLSearchParams({ sources: JSON.stringify(refs) }).toString();
}

/** A broken or duplicate reference invalidates the entire reviewed selection. */
export function parseReadySelection(hash: string): ReadySourceRef[] | null {
  try {
    const params = new URLSearchParams(hash.replace(/^#/u, ''));
    const values = params.getAll('sources');
    if (values.length !== 1) return null;
    const refs: unknown = JSON.parse(values[0]!);
    if (!Array.isArray(refs) || !refs.length || refs.length > READY_SELECTION_LIMIT) return null;
    const keys = new Set<string>();
    for (const ref of refs) {
      if (
        !ref ||
        !['time', 'expense', 'milestone', 'minimum_top_up'].includes(ref.type) ||
        typeof ref.id !== 'string' ||
        !ref.id.trim() ||
        ref.id.length > 200 ||
        !Number.isSafeInteger(ref.version) ||
        ref.version < 1 ||
        typeof ref.amountMinor !== 'string' ||
        !/^-?\d{1,20}$/u.test(ref.amountMinor)
      )
        return null;
      const key = ref.type + ':' + ref.id;
      if (keys.has(key)) return null;
      keys.add(key);
    }
    return refs;
  } catch {
    return null;
  }
}
