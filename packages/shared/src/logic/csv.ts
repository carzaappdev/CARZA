/**
 * One CSV cell, quoted when needed. Cells that a spreadsheet would run as a formula (=, +, -, @, tab, CR)
 * get a leading apostrophe, so a signup named "=HYPERLINK(...)" stays text when the export is opened.
 */
export function csvCell(value: string | null | undefined) {
  let v = value ?? '';
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\r\n']/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
}

/** A CSV document (CRLF line endings, as spreadsheets expect) from a header row and data rows. */
export function toCsv(rows: (string | null | undefined)[][]) {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
