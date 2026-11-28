/**
 * Pure logic behind CompartmentMap: which cell an arrow, Home or End key
 * moves to, and which columns a sideways-scrolling map hides. Kept out of the
 * component so it can be tested without a DOM.
 */

import { columnLetters } from "@/lib/grid";

/** A compartment with its extent in cells (spans at least 1). */
export type NavCell = {
  id: string;
  rowIdx: number;
  colIdx: number;
  rowSpan: number;
  colSpan: number;
};

export type NavKey =
  | "ArrowRight"
  | "ArrowLeft"
  | "ArrowDown"
  | "ArrowUp"
  | "Home"
  | "End";

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowRight: [0, 1],
  ArrowLeft: [0, -1],
  ArrowDown: [1, 0],
  ArrowUp: [-1, 0],
};

/** Whether the key is one the map handles. */
export function isNavKey(key: string): key is NavKey {
  return key in ARROWS || key === "Home" || key === "End";
}

/** Which compartment covers each grid position (merged ones cover several). */
export function coverMap(
  cells: readonly NavCell[],
  cols: number,
): Map<number, NavCell> {
  const map = new Map<number, NavCell>();
  for (const cell of cells) {
    for (let r = cell.rowIdx; r < cell.rowIdx + cell.rowSpan; r++) {
      for (let c = cell.colIdx; c < cell.colIdx + cell.colSpan; c++) {
        map.set(r * cols + c, cell);
      }
    }
  }
  return map;
}

/**
 * The compartment a key moves focus to, or undefined when it stays put.
 *
 * Arrows step from the edge of the current compartment (so a merged one is
 * left in one press) and skip positions with no compartment. Home and End go
 * to the first and last compartment that covers the current row, including a
 * merged compartment that starts in an earlier row.
 */
export function nextCompartment(
  cells: readonly NavCell[],
  rows: number,
  cols: number,
  fromId: string,
  key: string,
): NavCell | undefined {
  const here = cells.find((c) => c.id === fromId);
  if (!here) return undefined;
  const cover = coverMap(cells, cols);
  let next: NavCell | undefined;
  const arrow = ARROWS[key];
  if (arrow) {
    const [dr, dc] = arrow;
    let r = dr > 0 ? here.rowIdx + here.rowSpan : here.rowIdx + dr;
    let c = dc > 0 ? here.colIdx + here.colSpan : here.colIdx + dc;
    while (r >= 0 && r < rows && c >= 0 && c < cols) {
      next = cover.get(r * cols + c);
      if (next) break;
      r += dr;
      c += dc;
    }
  } else if (key === "Home") {
    for (let c = 0; c < cols && !next; c++) {
      next = cover.get(here.rowIdx * cols + c);
    }
  } else if (key === "End") {
    for (let c = cols - 1; c >= 0 && !next; c--) {
      next = cover.get(here.rowIdx * cols + c);
    }
  }
  return next && next.id !== here.id ? next : undefined;
}

/** The horizontal extent of something on screen, in px. */
export type Extent = { left: number; right: number };

/**
 * The indices of the columns that are not fully inside the view. A column
 * half under the sticky row-number column counts as hidden.
 */
export function hiddenColumnIndices(
  columns: readonly Extent[],
  view: Extent,
  tolerance = 1,
): number[] {
  const hidden: number[] = [];
  columns.forEach((column, index) => {
    if (
      column.left < view.left - tolerance ||
      column.right > view.right + tolerance
    ) {
      hidden.push(index);
    }
  });
  return hidden;
}

/** Column indices as ranges of letters: [6, 7, 8, 9] is "G–J", [0, 1, 9] is "A–B, J". */
export function formatColumnRanges(indices: readonly number[]): string {
  const sorted = [...indices].sort((a, b) => a - b);
  const ranges: string[] = [];
  let first: number | undefined;
  let last = 0;
  const flush = () => {
    if (first === undefined) return;
    const from = columnLetters(first);
    const to = columnLetters(last);
    ranges.push(from === to ? from : `${from}–${to}`);
  };
  for (const index of sorted) {
    if (first !== undefined && index === last + 1) {
      last = index;
      continue;
    }
    flush();
    first = index;
    last = index;
  }
  flush();
  return ranges.join(", ");
}

/** The hint under a map that scrolls sideways; empty when nothing is hidden. */
export function hiddenColumnsHint(
  columns: readonly Extent[],
  view: Extent,
): string {
  const ranges = formatColumnRanges(hiddenColumnIndices(columns, view));
  return ranges
    ? `Swipe sideways for ${ranges}. Row numbers stay in view.`
    : "";
}
