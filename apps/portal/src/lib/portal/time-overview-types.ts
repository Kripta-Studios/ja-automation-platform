import type { WeeklyHoursMarkerData } from './sections/weekly-hours-copy';
/** Server-built Hours overview payload (see lib/server/time-overview.ts). */
export type OverviewStatus = 'draft' | 'submitted' | 'approved' | 'needs_changes';
export type OverviewBucket = {
  minutes: number;
  entries: number;
  by: Record<OverviewStatus, number>;
};
export type OverviewLine = { key: string; label: string; bucket: OverviewBucket };
export type OverviewEntry = {
  id: string;
  worker_id: string;
  worker_name: string;
  project_id: string;
  project_number: string;
  project_name: string;
  work_date: string;
  category: string;
  minutes: number;
  approval_state: string;
  /** Optional per-day detail (shown in the drill-down when present). */
  start_time?: string | null;
  end_time?: string | null;
  break_minutes?: number | null;
  note?: string;
};
export type OverviewSheet = {
  id: string;
  projectId: string;
  workerId: string;
  weekStart: string;
  filename: string;
};
/**
 * Owner/Finance changes offered from the overview list. `edit` (R2 follow-up) is the bulk
 * "Edit hours": one change (type, hours or hours added) for every selected row; Owner only.
 */
export type OverviewBulkOp = 'mark_external' | 'revert_external' | 'delete' | 'reopen' | 'edit';
export const OVERVIEW_BULK_OPS: ReadonlyArray<OverviewBulkOp> = [
  'mark_external',
  'revert_external',
  'reopen',
  'delete',
  'edit',
];
/** Why a change is not allowed (block code) and the invoice that holds the entry, if any. */
export type OverviewBillingBlock = {
  code: string;
  invoice: { id: string; number: string; state: string } | null;
  /** R2: the server's next step (plan 06 section 7); `href` has no base path. */
  fix?: { action: string; href: string | null } | null;
};
export type OverviewBillingRow = {
  version: number;
  outside: boolean;
  reference: string | null;
  billability: string;
  /** `null` means the change is allowed for the viewer. */
  ops: Record<OverviewBulkOp, OverviewBillingBlock | null>;
};
export type OverviewSelectable = {
  id: string;
  version: number;
  minutes: number;
  project_id: string;
  project_label: string;
  work_date: string;
  worker_name: string;
  ops: OverviewBulkOp[];
};
export type OverviewDrillBilling = {
  canOwner: boolean;
  /** Per entry of the current page. */
  rows: Record<string, OverviewBillingRow>;
  /** Every matching entry of the drill with an allowed change (count <= 200), else this page. */
  selectable: OverviewSelectable[];
  tooMany: boolean;
};
export type TimeOverviewGroup = 'worker' | 'project' | 'day';
export type TimeOverviewData = {
  period: string;
  from: string;
  to: string;
  workerId: string;
  status: string;
  find: string;
  group: TimeOverviewGroup;
  show: number;
  total: OverviewBucket;
  rowCount: number;
  rows: OverviewLine[];
  others: { count: number; bucket: OverviewBucket } | null;
  columns: OverviewLine[];
  otherColumn: { count: number; bucket: OverviewBucket } | null;
  /** `${rowKey}|${columnKey}`; the "Other" column uses columnKey `~other`. */
  cells: Record<string, OverviewBucket>;
  anomalies: { over12: number; weekend: number; missing: number };
  workers: Array<[string, string]>;
  drill: {
    a: string;
    b: string;
    bucket: OverviewBucket;
    page: number;
    pageSize: number;
    count: number;
    entries: OverviewEntry[];
    workerId: string;
    firstDate: string;
    hasSubmitted: boolean;
    /** Signed activity sheets for the worker/project weeks on this page. */
    sheets?: OverviewSheet[];
    /** Owner/Finance only: billing state and allowed changes of the entries (bulk list). */
    billing?: OverviewDrillBilling;
  } | null;
  /**
   * Items 17/27: hours per worker and project week in the period (the project's own week
   * start), from the invoice's weekly classification. Minutes only; review roles only.
   */
  weeklyHours?: {
    markers: WeeklyHoursMarkerData[];
    total: number;
    projectNames: Record<string, string>;
  };
};


/** Keys used by the overview for the aggregated "Other" column and "Others" row. */
export const OTHER_KEY = '~other';
export const OTHERS_ROW = '~others';
