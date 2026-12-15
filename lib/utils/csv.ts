/**
 * Build one CSV cell: always quoted, inner quotes doubled, and newlines
 * flattened. Values that a spreadsheet would run as a formula (starting with
 * = + - @, tab or carriage return) get a leading apostrophe so Excel/Sheets
 * show them as text instead of executing them (CSV/formula injection).
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let text = String(value).replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

/** Join cells into one CSV row. */
export function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(",");
}
