export type SnapshotHourMetric = 'actual' | 'approved' | 'billable';
type Row = Record<string, unknown>;
export type SnapshotHourLine = {
  sourceId?: string;
  date: string;
  worker: string;
  category: string;
  minutes: number;
  minimum: boolean;
};

function records(value: unknown): Row[] {
  return Array.isArray(value)
    ? value.filter((row): row is Row => row !== null && typeof row === 'object')
    : [];
}

function minutes(value: unknown): number {
  const count = Number(value);
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

/** Only saved snapshot fields are evidence for the version being displayed. */
export function snapshotHourLines(report: Row, metric: SnapshotHourMetric, internal: boolean) {
  const finance = internal ? (report.financialSummary as Row | undefined) : undefined;
  const economic = Array.isArray(finance?.timeEconomics);
  const rows = economic ? records(finance?.timeEconomics) : records(report.timeSummary);
  const savedIds = new Set(records(report.timeSummary).map((row) => row.id));
  const lines: SnapshotHourLine[] = [];
  for (const row of rows) {
    const approved =
      row.approved === true || ['approved', 'locked'].includes(String(row.approvalState));
    if (!approved) continue;
    const count =
      metric === 'billable'
        ? minutes(row.clientBillableMinutes)
        : minutes(economic ? row.actualMinutes : row.minutes);
    if (count)
      lines.push({
        sourceId: typeof row.id === 'string' && savedIds.has(row.id) ? row.id : undefined,
        date: String(row.workDate ?? row.date ?? ''),
        worker: String(row.workerName ?? row.worker ?? row.workerDisplay ?? ''),
        category: String(row.category ?? ''),
        minutes: count,
        minimum: false,
      });
  }
  if (metric === 'billable') {
    for (const row of records(finance?.dailyMinimumAdjustments)) {
      const count = minutes(row.adjustmentMinutes);
      if (count)
        lines.push({
          date: String(row.workDate ?? ''),
          worker: String(row.workerName ?? ''),
          category: '',
          minutes: count,
          minimum: true,
        });
    }
  }
  return lines.sort((a, b) => a.date.localeCompare(b.date) || a.worker.localeCompare(b.worker));
}
