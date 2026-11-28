/**
 * Box grids: cell naming, spans and the row-major layout used to draw a box.
 *
 * A box is a grid of rows x columns. A compartment occupies one cell or, when
 * cells have been merged, a rectangle of them (its span). Columns are lettered
 * (A, B, ... Z, AA, ...) and rows are numbered from 1, so the cell at row index
 * 1, column index 1 is "B2" and a compartment covering A3 to C4 is "A3-C4".
 *
 * Pure and browser-safe: no Node built-ins, no server imports.
 */

/** Limits on a box's grid (rows x columns). */
export const GRID_LIMITS = {
  minRows: 1,
  maxRows: 12,
  minCols: 1,
  maxCols: 24,
} as const;

/** Zero-based position of a cell. */
export type Cell = { rowIdx: number; colIdx: number };

/** A rectangle of cells: top-left cell plus its extent (both at least 1). */
export type Span = Cell & { rowSpan: number; colSpan: number };

/** The most letters a column name can have; far beyond any real box. */
const MAX_COLUMN_LETTERS = 3;

const A_CODE = "A".charCodeAt(0);

function assertIndex(value: number, what: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${what} must be a non-negative integer`);
  }
}

/** Column index to letters: 0 -> "A", 25 -> "Z", 26 -> "AA". */
export function columnLetters(colIdx: number): string {
  assertIndex(colIdx, "column index");
  let n = colIdx + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(A_CODE + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/** Letters to column index ("AA" -> 26); null when the text is not letters. */
export function columnIndex(letters: string): number | null {
  if (!/^[A-Za-z]+$/.test(letters) || letters.length > MAX_COLUMN_LETTERS) {
    return null;
  }
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - A_CODE + 1);
  }
  return n - 1;
}

/** Name of a single cell: column letter(s), then the 1-based row ("B2"). */
export function cellName(rowIdx: number, colIdx: number): string {
  assertIndex(rowIdx, "row index");
  return `${columnLetters(colIdx)}${rowIdx + 1}`;
}

/** Normalises possibly-missing spans to at least 1 and checks the integers. */
function checkedSpan(span: Span): Span {
  assertIndex(span.rowIdx, "row index");
  assertIndex(span.colIdx, "column index");
  if (
    !Number.isInteger(span.rowSpan) ||
    !Number.isInteger(span.colSpan) ||
    span.rowSpan < 1 ||
    span.colSpan < 1
  ) {
    throw new RangeError("spans must be integers of at least 1");
  }
  return span;
}

/**
 * Name of a compartment: the cell name for a single cell, otherwise a range
 * from its top-left to its bottom-right cell with a plain hyphen ("A3-C4").
 */
export function spanName(span: Span): string {
  const s = checkedSpan(span);
  const first = cellName(s.rowIdx, s.colIdx);
  if (s.rowSpan === 1 && s.colSpan === 1) return first;
  return `${first}-${cellName(s.rowIdx + s.rowSpan - 1, s.colIdx + s.colSpan - 1)}`;
}

/** Parses "B2" back to indices; null when it is not a cell name. */
export function parseCellName(name: string): Cell | null {
  const match = /^([A-Za-z]+)([1-9][0-9]{0,3})$/.exec(name.trim());
  if (!match) return null;
  const colIdx = columnIndex(match[1] ?? "");
  if (colIdx === null) return null;
  return { rowIdx: Number(match[2]) - 1, colIdx };
}

/**
 * Parses a cell name ("B2") or a range ("A3-C4") to a span; null when it is
 * neither. A range may be written from either corner ("C4-A3" is "A3-C4").
 */
export function parseSpanName(name: string): Span | null {
  const parts = name.trim().split("-");
  if (parts.length === 1) {
    const cell = parseCellName(parts[0] ?? "");
    return cell ? { ...cell, rowSpan: 1, colSpan: 1 } : null;
  }
  if (parts.length !== 2) return null;
  const a = parseCellName(parts[0] ?? "");
  const b = parseCellName(parts[1] ?? "");
  if (!a || !b) return null;
  const rowIdx = Math.min(a.rowIdx, b.rowIdx);
  const colIdx = Math.min(a.colIdx, b.colIdx);
  return {
    rowIdx,
    colIdx,
    rowSpan: Math.max(a.rowIdx, b.rowIdx) - rowIdx + 1,
    colSpan: Math.max(a.colIdx, b.colIdx) - colIdx + 1,
  };
}

/** The cells a span covers, row by row. */
export function spanCells(span: Span): Cell[] {
  const s = checkedSpan(span);
  const cells: Cell[] = [];
  for (let r = s.rowIdx; r < s.rowIdx + s.rowSpan; r++) {
    for (let c = s.colIdx; c < s.colIdx + s.colSpan; c++) {
      cells.push({ rowIdx: r, colIdx: c });
    }
  }
  return cells;
}

/** True when the two spans share at least one cell. */
export function spansOverlap(a: Span, b: Span): boolean {
  return (
    a.rowIdx < b.rowIdx + b.rowSpan &&
    b.rowIdx < a.rowIdx + a.rowSpan &&
    a.colIdx < b.colIdx + b.colSpan &&
    b.colIdx < a.colIdx + a.colSpan
  );
}

/** True when `inner` lies completely inside `outer`. */
export function spanContains(outer: Span, inner: Span): boolean {
  return (
    inner.rowIdx >= outer.rowIdx &&
    inner.colIdx >= outer.colIdx &&
    inner.rowIdx + inner.rowSpan <= outer.rowIdx + outer.rowSpan &&
    inner.colIdx + inner.colSpan <= outer.colIdx + outer.colSpan
  );
}

/** True when the span lies completely inside a grid of `rows` x `cols`. */
export function spanFits(span: Span, rows: number, cols: number): boolean {
  return (
    span.rowIdx >= 0 &&
    span.colIdx >= 0 &&
    span.rowSpan >= 1 &&
    span.colSpan >= 1 &&
    span.rowIdx + span.rowSpan <= rows &&
    span.colIdx + span.colSpan <= cols
  );
}

export type GridLayout<T extends Span> = {
  rows: number;
  cols: number;
  /** Each placed compartment once, in row-major order of its top-left cell. */
  cells: T[];
  /** Cells of the grid that no compartment covers, row by row. */
  uncovered: Cell[];
  /**
   * Compartments that could not be placed: they stick out of the grid, or
   * overlap one placed earlier. Normally empty.
   */
  rejected: { compartment: T; reason: "outside" | "overlap" }[];
};

/**
 * Lays a box out for rendering. Compartments are ordered row-major by their
 * top-left cell, each appears once with its span, and cells nothing covers are
 * reported so the screen can offer to fill them.
 */
export function layoutGrid<T extends Span>(
  rows: number,
  cols: number,
  compartments: readonly T[],
): GridLayout<T> {
  const sorted = [...compartments].sort(
    (a, b) => a.rowIdx - b.rowIdx || a.colIdx - b.colIdx,
  );
  const taken = new Set<number>();
  const cells: T[] = [];
  const rejected: GridLayout<T>["rejected"] = [];

  for (const compartment of sorted) {
    if (!spanFits(compartment, rows, cols)) {
      rejected.push({ compartment, reason: "outside" });
      continue;
    }
    const covered = spanCells(compartment).map(
      (c) => c.rowIdx * cols + c.colIdx,
    );
    if (covered.some((key) => taken.has(key))) {
      rejected.push({ compartment, reason: "overlap" });
      continue;
    }
    for (const key of covered) taken.add(key);
    cells.push(compartment);
  }

  const uncovered: Cell[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!taken.has(r * cols + c)) uncovered.push({ rowIdx: r, colIdx: c });
    }
  }
  return { rows, cols, cells, uncovered, rejected };
}

/** One step of a location's path, root first. */
export type PathStep = { name: string };

/** Display form of a path: "Office / Shelf A / Box 01 / B2". */
export function formatPath(
  path: readonly PathStep[],
  separator = " / ",
): string {
  return path.map((step) => step.name).join(separator);
}
