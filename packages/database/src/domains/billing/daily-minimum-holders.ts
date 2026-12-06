import type { DatabaseSync } from 'node:sqlite';

export function dailyMinimumLineId(projectId: string, workerId: string, date: string) {
  return `${projectId}:${workerId}:${date}:daily-minimum`;
}

export function dailyMinimumHolders(sqlite: DatabaseSync, projectId: string) {
  const rows = sqlite
    .prepare(
      `SELECT l.source_id AS sourceId,i.id,i.state,i.invoice_number AS number,i.version,CAST(l.subtotal_minor AS TEXT) AS amountMinor,
       json_extract(l.snapshot_json,'$.workerId') AS workerId,json_extract(l.snapshot_json,'$.workDate') AS workDate,
       CAST(l.unit_price_minor AS TEXT) AS rateMinor,l.quantity_numerator AS minutes,u.name AS worker
     FROM invoice_line l JOIN invoice i ON i.id=l.invoice_id LEFT JOIN user u ON u.id=json_extract(l.snapshot_json,'$.workerId')
     WHERE i.project_id=? AND i.state NOT IN ('void','cancelled','superseded')
       AND l.source_type='billing_adjustment' AND l.source_id LIKE '%:daily-minimum'`,
    )
    .all(projectId) as {
    sourceId: string;
    id: string;
    state: string;
    number: string | null;
    version: number;
    amountMinor: string;
    workerId: string | null;
    worker: string | null;
    workDate: string | null;
    rateMinor: string;
    minutes: number;
  }[];
  return new Map(rows.map(({ sourceId, ...invoice }) => [sourceId, invoice]));
}
