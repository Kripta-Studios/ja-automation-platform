import type { OverviewBulkOp, OverviewSelectable } from '../time-overview-types';

/** The last bulk change, shown above the list until the next navigation or action. */
export type OverviewBulkBanner = {
  operation: OverviewBulkOp;
  count: number;
  minutes: number;
  reference: string | null;
  /** Applied entries with their new versions (Undo of "invoiced outside"). */
  applied: Array<{ id: string; version: number | null }>;
  state: 'done' | 'undoing' | 'undone' | 'undo_failed';
};

/**
 * Selected entries of the Hours overview list (Owner/Finance), keyed by id. Survives paging
 * of the drill-down; the overview clears it when another filter changes and after a change.
 */
export class OverviewSelection {
  items = $state<Record<string, OverviewSelectable>>({});
  banner = $state<OverviewBulkBanner | null>(null);
  bannerElement: HTMLElement | null = null;

  get list(): OverviewSelectable[] {
    return Object.values(this.items);
  }
  get count(): number {
    return Object.keys(this.items).length;
  }
  get minutes(): number {
    return this.list.reduce((sum, item) => sum + item.minutes, 0);
  }
  get projects(): string[] {
    return this.list
      .map((item) => item.project_label)
      .filter((label, index, labels) => labels.indexOf(label) === index);
  }
  has(id: string): boolean {
    return Object.hasOwn(this.items, id);
  }
  toggle(item: OverviewSelectable, on: boolean): void {
    if (on) this.items = { ...this.items, [item.id]: item };
    else this.remove([item.id]);
  }
  add(items: ReadonlyArray<OverviewSelectable>): void {
    const next = { ...this.items };
    for (const item of items) next[item.id] = item;
    this.items = next;
  }
  remove(ids: Iterable<string>): void {
    const next = { ...this.items };
    for (const id of ids) delete next[id];
    this.items = next;
  }
  clear(): void {
    if (this.count) this.items = {};
  }
  /**
   * New data arrived: refresh versions and allowed changes of the selected entries; when the
   * list of changeable entries is complete, entries that left it are unticked.
   */
  refresh(selectable: ReadonlyArray<OverviewSelectable>, complete: boolean): void {
    if (!this.count) return;
    const fresh = Object.fromEntries(selectable.map((item) => [item.id, item]));
    const next: Record<string, OverviewSelectable> = {};
    let changed = false;
    for (const [id, item] of Object.entries(this.items)) {
      const update = Object.hasOwn(fresh, id) ? fresh[id] : undefined;
      if (update) {
        next[id] = update;
        if (update.version !== item.version || update.ops.join() !== item.ops.join())
          changed = true;
      } else if (complete) changed = true;
      else next[id] = item;
    }
    if (changed) this.items = next;
  }
  focusBanner(): void {
    this.bannerElement?.focus();
  }
}
