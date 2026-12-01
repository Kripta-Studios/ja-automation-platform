import { renderHtmlToPdf, xlsxFromSheets } from './exports.ts';

/**
 * Hours register (Hours overview download) as Excel or PDF. The caller passes
 * already authorized, already localized cells (operational fields only, never
 * money); hours stay a plain decimal number so spreadsheets can sum them. CSV
 * is produced by the portal's localized CSV helper.
 */
export type HoursRegisterInput = Readonly<{
  /** Reader-facing column headings, in order. */
  header: readonly string[];
  /** One row per entry, same order as `header`. */
  rows: ReadonlyArray<readonly string[]>;
  /** Index of the date column (real Excel dates) and of the decimal hours column. */
  dateColumn: number;
  hoursColumn: number;
  title: string;
  /** Period, number of entries and total, already worded for the reader. */
  summary: string;
  empty: string;
  /** `lang` attribute of the PDF document. */
  lang: string;
  /** PDF only: hours as the reader writes them (decimal mark); Excel keeps the number. */
  displayHours?: (value: string) => string;
}>;

const escape = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
  );

export function hoursRegisterExport(input: HoursRegisterInput, format: 'xlsx' | 'pdf'): Uint8Array {
  const keys = input.header.map((_, index) => `c${index}`);
  if (format === 'xlsx')
    return xlsxFromSheets([
      {
        name: input.title,
        columns: keys,
        headerLabels: Object.fromEntries(keys.map((key, index) => [key, input.header[index]!])),
        rows: input.rows.map((row) => Object.fromEntries(keys.map((key, index) => [key, row[index] ?? '']))),
        dateColumns: [keys[input.dateColumn]!],
        numericColumns: [keys[input.hoursColumn]!],
      },
    ]);
  const body = input.rows
    .map(
      (row) =>
        `<tr>${input.header
          .map(
            (_, index) =>
              index === input.hoursColumn
                ? `<td class="num">${escape(input.displayHours ? input.displayHours(row[index] ?? '') : row[index])}</td>`
                : `<td>${escape(row[index])}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('');
  return renderHtmlToPdf(
    `<!doctype html><html lang="${escape(input.lang)}"><head><meta charset="utf-8"><style>
@page{size:A4 landscape;margin:12mm 14mm 16mm}
*{box-sizing:border-box}body{margin:0;font:8.5pt Arial,sans-serif;line-height:1.35;color:#183247}h1{font-size:20pt;margin:0 0 3mm}p{margin:2mm 0}
table{border-collapse:collapse;width:100%;margin-top:5mm}th,td{padding:1.6mm 2mm;text-align:left;overflow-wrap:break-word;vertical-align:top;border-bottom:1px solid #e2e8f0}th{background:#eaf0f4;border-block:1px solid #cbd5e1}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}tbody tr:nth-child(even){background:#f6f8fa}.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
</style></head><body><h1>J&amp;A · ${escape(input.title)}</h1><p>${escape(input.summary)}</p><table><thead><tr>${input.header
      .map((label, index) => `<th${index === input.hoursColumn ? ' class="num"' : ''}>${escape(label)}</th>`)
      .join('')}</tr></thead><tbody>${body || `<tr><td colspan="${input.header.length}">${escape(input.empty)}</td></tr>`}</tbody></table></body></html>`,
  );
}
