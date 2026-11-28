import "server-only";

/**
 * CSV for the export. RFC 4180 quoting, CRLF line ends, and a guard against
 * spreadsheet formula injection: a text cell that starts with =, +, -, @, a
 * tab or a carriage return gets a leading apostrophe, so opening the file in a
 * spreadsheet never runs something an item's name happened to contain.
 * Numbers are written as they are (a negative number is not text).
 */

export type CsvCell = string | number | boolean | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csv(
  header: readonly string[],
  rows: readonly (readonly CsvCell[])[],
): string {
  return [header, ...rows]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n")
    .concat("\r\n");
}
