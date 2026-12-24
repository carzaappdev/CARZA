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

/**
 * The rows of a CSV file, as a spreadsheet saves one: cells between commas (or semicolons, or tabs,
 * whichever the first line uses), in quotes where a cell holds one of those, a quote or a line break.
 * An empty line is a row of one empty cell, so a row's place in the list is its place in the sheet.
 */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '');
  const first = body.slice(0, body.search(/[\r\n]|$/));
  const between = [',', ';', '\t'].reduce((a, b) =>
    first.split(b).length > first.split(a).length ? b : a,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body.charAt(i);
    if (quoted) {
      if (c !== '"') cell += c;
      else if (body.charAt(i + 1) === '"') cell += body.charAt(++i);
      else quoted = false;
    } else if (c === '"' && !cell) {
      quoted = true;
    } else if (c === between) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && body.charAt(i + 1) === '\n') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else {
      cell += c;
    }
  }
  return cell || row.length ? [...rows, [...row, cell]] : rows;
}
