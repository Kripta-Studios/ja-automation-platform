/** Server-built Expenses overview payload (see lib/server/expense-overview.ts). */
import type { PortalRow } from './portal-data';
import type { ExpenseStatus } from './sections/expense-status';

export type ExpenseBulkOp = 'classify' | 'mark_external' | 'revert_external' | 'reopen' | 'delete' | 'edit';
export type ExpenseSelectable = {
  id: string;
  version: number;
  amountMinor: number;
  currency: string;
  date: string;
  workerId: string;
  workerName: string;
  ops: ExpenseBulkOp[];
  restrictions?: Partial<Record<ExpenseBulkOp, string>>;
  invoice?: { id: string; number: string };
};

export type ExpenseOverviewBulk = {
  owner: boolean;
  fullGroup: boolean;
  rows: ExpenseSelectable[];
};

export type ExpenseOverviewPeriod = 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth' | 'custom';
export type ExpenseOverviewGroup = 'worker' | 'project';
/** One exact total per currency: [currency, minor units as a decimal string]. */
export type ExpenseSums = Array<[string, string]>;
export type ExpenseBreakdown = Array<{ status: ExpenseStatus; count: number }>;

export type ExpenseOverviewData = {
  period: ExpenseOverviewPeriod;
  from: string;
  to: string;
  project: string;
  worker: string;
  status: string;
  category: string;
  currency: string;
  receipt: string;
  find: string;
  group: ExpenseOverviewGroup;
  /** People with expenses in the visible scope, most recent first. */
  people?: Array<{ id: string; name: string }>;
  show: number;
  count: number;
  sums: ExpenseSums;
  breakdown: ExpenseBreakdown;
  quick: { missing: number; needsChanges: number; submitted: number };
  groupCount: number;
  groups: Array<{ id: string; name: string; count: number; sums: ExpenseSums; breakdown: ExpenseBreakdown }>;
  others: { count: number; items: number; sums: ExpenseSums } | null;
  categories: Array<{ category: string; count: number; sums: ExpenseSums; share: number }>;
  open: {
    id: string;
    name: string;
    page: number;
    pageSize: number;
    count: number;
    items: PortalRow[];
    bulk?: ExpenseOverviewBulk;
  } | null;
};
