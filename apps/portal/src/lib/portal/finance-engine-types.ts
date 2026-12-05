/**
 * Browser-side shapes of the R4 finance endpoints (plan 08 section 8). Amounts are exact
 * minor-unit strings; one entry per currency, never combined.
 */
export type FinanceTotals = {
  currency: string;
  incomeMinor: string;
  invoicedIncomeMinor: string;
  notInvoicedIncomeMinor: string;
  costMinor: string;
  payCostMinor: string;
  extrasCostMinor: string;
  expenseCostMinor: string;
  profitMinor: string;
  marginBps: string | null;
  overheadMinor: string | null;
  profitAfterOverheadMinor: string | null;
  estimate: boolean;
  oldCostRule: boolean;
  noPayCount: number;
  toDecide: { count: number; costMinor: string };
  unconverted: Array<{ currency: string; amountMinor: string }>;
  /** `incomeMinor`: income typed as invoiced outside (open point 26), already in income. */
  outside: { costMinor: string; minutes: number; incomeMinor?: string };
};

export type FinanceSummaryCurrency = FinanceTotals & {
  waitingApproval: { timeCount: number; expenseCount: number };
};

export type FinanceSummaryData = {
  period: { key: string; from: string; to: string };
  basis: 'work_date';
  currencies: FinanceSummaryCurrency[];
};

/** "Show everything in {currency} at today's rate" (display only, always an estimate). */
export type FinanceOneCurrencyData = {
  currency: string;
  today: string;
  incomeMinor: string;
  costMinor: string;
  profitMinor: string;
  marginBps: string | null;
  estimate: true;
  rates: Array<{ currency: string; rate: string; rateDate: string }>;
  missing: string[];
};

export type FinanceBreakdownBy = 'project' | 'client' | 'month' | 'invoice' | 'worker';
export const FINANCE_BREAKDOWN_TABS: readonly FinanceBreakdownBy[] = [
  'project',
  'client',
  'month',
  'invoice',
  'worker',
];

export type FinanceBreakdownRowData = {
  key: string;
  label: string | null;
  sublabel: string | null;
  incomeMinor: string | null;
  costMinor: string;
  profitMinor: string | null;
  marginBps: string | null;
  state: 'frozen' | 'final' | 'estimate';
  flags: string[];
  excludedFromProfit?: true;
  fixed: boolean;
  invoiceState?: string;
};

export type FinanceBreakdownData = {
  ok: true;
  by: FinanceBreakdownBy;
  currency: string;
  rows: FinanceBreakdownRowData[];
  total: FinanceTotals;
  nextCursor: string | null;
};

export type FinanceLineGroupData = {
  key: string;
  side: 'income' | 'cost';
  kind: string;
  extraKind: string | null;
  name: string | null;
  workerId: string | null;
  workerName: string | null;
  unit: 'minute' | 'day' | 'month' | 'unit';
  unitMinor: string | null;
  currency: string;
  convertedCurrency: string;
  quantity: string;
  amountMinor: string;
  convertedMinor: string | null;
  rateSource: string | null;
  state: 'frozen' | 'final' | 'estimate' | 'unconverted';
  basis: string;
  flags: string[];
  lineCount: number;
  firstDate: string;
  lastDate: string;
  rates: Array<{ rate: string; rateDate: string | null }>;
};

export type FinanceLineData = {
  id: string;
  projectId: string;
  workerId: string | null;
  workerName: string | null;
  invoiceId: string | null;
  date: string;
  source: { kind: string; id: string; version: number };
  side: 'income' | 'cost';
  kind: string;
  extraKind?: string;
  name: string | null;
  quantity: string;
  unit: 'minute' | 'day' | 'month' | 'unit';
  unitMinor: string | null;
  amountMinor: string;
  currency: string;
  convertedMinor: string | null;
  convertedCurrency: string;
  rate: string | null;
  rateDate: string | null;
  rateSource: string | null;
  state: 'frozen' | 'final' | 'estimate' | 'unconverted';
  basis: string;
  flags: string[];
};

/** Tile -> breakdown tab it opens (plan 08 10.1). */
export const TILE_TAB: Readonly<Record<'income' | 'cost' | 'profit', FinanceBreakdownBy>> = {
  income: 'project',
  cost: 'worker',
  profit: 'project',
};
