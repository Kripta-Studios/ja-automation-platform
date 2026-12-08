/**
 * Which Documents rows are ticked for "Send selected (N)". Browser-only state (it is changed
 * only from click handlers, never during server rendering), kept while the person pages or
 * searches the list. Only files of one project can be ticked at a time: the first ticked file
 * fixes the project until the selection is sent or cleared. Files without a project (private)
 * are never offered.
 */
export const DOCUMENT_SEND_MAX_COUNT = 20;
/** The bar's one "why some rows cannot be ticked" line; disabled ticks point to it. */
export const DOCUMENT_SEND_HINT_ID = 'document-send-bar-hint';

export type SelectableRow = { id: string; projectId: string; projectLabel: string; filename: string };

class DocumentSendSelection {
  projectId = $state<string | null>(null);
  projectLabel = $state('');
  ids = $state<string[]>([]);
  /** The send dialog's project and preselected files, or null when it is closed. */
  dialog = $state<{ projectId: string; projectLabel: string; ids: string[] } | null>(null);

  has(id: string): boolean {
    return this.ids.includes(id);
  }

  /** Why this row cannot be ticked now, or null. */
  blocked(row: Pick<SelectableRow, 'id' | 'projectId'>): 'otherProject' | 'maxCount' | null {
    if (this.has(row.id)) return null;
    if (this.projectId && this.projectId !== row.projectId) return 'otherProject';
    if (this.ids.length >= DOCUMENT_SEND_MAX_COUNT) return 'maxCount';
    return null;
  }

  toggle(row: SelectableRow, checked: boolean): void {
    if (!row.projectId) return;
    if (!checked) {
      this.ids = this.ids.filter((id) => id !== row.id);
      if (!this.ids.length) this.reset();
      return;
    }
    if (this.blocked(row)) return;
    this.projectId = row.projectId;
    this.projectLabel = row.projectLabel;
    this.ids = [...this.ids, row.id];
  }

  /** "Send selected (N)". */
  openSelected(): void {
    if (this.projectId && this.ids.length)
      this.dialog = { projectId: this.projectId, projectLabel: this.projectLabel, ids: [...this.ids] };
  }

  /** The row's own "Send": that file alone; the ticked rows stay ticked. */
  sendOne(row: SelectableRow): void {
    if (!row.projectId) return;
    this.dialog = { projectId: row.projectId, projectLabel: row.projectLabel, ids: [row.id] };
  }

  close(): void {
    this.dialog = null;
  }

  /** After a send: untick the files that went. */
  sent(ids: readonly string[]): void {
    this.ids = this.ids.filter((id) => !ids.includes(id));
    if (!this.ids.length) this.reset();
  }

  reset(): void {
    this.projectId = null;
    this.projectLabel = '';
    this.ids = [];
  }
}

export const documentSendSelection = new DocumentSendSelection();
