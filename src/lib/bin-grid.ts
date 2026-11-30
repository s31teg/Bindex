/**
 * Bin grids: the Gridfinity grid of a drawer, shelf or other place.
 *
 * A bin grid counts in cells of 21 mm, half a Gridfinity unit of 42 mm: its
 * size and the position and spans of every bin on it are stored in cells, so a
 * 9 x 6 drawer is 18 x 12 cells and a 1 x 5 bin spans 2 x 10. The owner reads
 * and types units ("9 x 6", "1x5", "0.5x1"); everything here converts between
 * the two and words the result. Columns are lettered left to right, rows are
 * numbered from the back (row 1 at the back, drawn at the top).
 *
 * A height is in Gridfinity units of 7 mm, 1 to 30, written "6U".
 *
 * Pure and browser-safe: no Node built-ins, no server imports.
 */

import {
  type Cell,
  columnLetters,
  type Span,
  spanFits,
  spanName,
  spansOverlap,
} from "./grid";
import { charLength } from "./labels/text";

// --- Sizes and limits ---------------------------------------------------------------

/** One cell of a bin grid, in millimetres: half a Gridfinity unit. */
export const CELL_MM = 21;
/** One Gridfinity unit across, in millimetres. */
export const UNIT_MM = 42;
/** Cells in one unit, in each direction. */
export const CELLS_PER_UNIT = 2;
/** Clearance the guides leave round a baseplate inside a drawer, in millimetres. */
export const CLEARANCE_MM = 1;
/** One unit of a bin's height, in millimetres. */
export const HEIGHT_UNIT_MM = 7;
/** What the stacking lip adds to a bin's height, in millimetres. */
export const STACKING_LIP_MM = 4.4;

/**
 * Limits of a bin grid. In cells: 2 to 48 across and 2 to 24 front to back
 * (a unit is 2 cells); in units: 1 to 24 across and 1 to 12 front to back.
 * Half a unit may be added to either, so cells and units agree.
 */
export const BIN_GRID_LIMITS = {
  minRows: 2,
  maxRows: 24,
  minCols: 2,
  maxCols: 48,
  minDeep: 1,
  maxDeep: 12,
  minAcross: 1,
  maxAcross: 24,
} as const;

/** A bin's height in units of 7 mm. */
export const HEIGHT_LIMITS = { min: 1, max: 30 } as const;

/** The sentence for a height that is not a whole number from 1 to 30. */
export const HEIGHT_MESSAGE =
  "A height is a whole number of units of 7 mm, 1 to 30.";

/** The sentence for a position or size that is not a multiple of half a unit. */
export const STEP_MESSAGE =
  "Positions and sizes are in units of 42 mm, in steps of 0.5.";

/** Thrown by `toCells` for a number of units that is not a multiple of 0.5. */
export class StepError extends RangeError {
  constructor() {
    super(STEP_MESSAGE);
    this.name = "StepError";
  }
}

// --- Units and cells ---------------------------------------------------------------

/** True for 0.5, 1, 1.5 ...: a whole number of cells. */
export function isHalfStep(units: number): boolean {
  return Number.isFinite(units) && Number.isInteger(units * CELLS_PER_UNIT);
}

/**
 * Units to cells (2 a unit on a bin grid; pass 1 for an organiser box). Throws
 * `StepError`, whose message is the sentence, for 0.25 or anything else that is
 * not a whole number of cells.
 */
export function toCells(
  units: number,
  perUnit: number = CELLS_PER_UNIT,
): number {
  const cells = units * perUnit;
  if (!Number.isFinite(units) || !Number.isInteger(cells))
    throw new StepError();
  return cells;
}

/** Cells to units (a half is 0.5). */
export function toUnits(
  cells: number,
  perUnit: number = CELLS_PER_UNIT,
): number {
  return cells / perUnit;
}

/** "9", "9.5", "0.5": a number of units as the owner reads it. */
export function unitsText(units: number): string {
  if (Number.isInteger(units)) return String(units);
  return String(Math.round(units * 100) / 100);
}

/** A rectangle in units from the back-left corner: what the API and the owner use. */
export type UnitRect = {
  col: number;
  row: number;
  across: number;
  deep: number;
};

/** Units to the cells the database stores. Throws `StepError` for a quarter. */
export function rectToCells(rect: UnitRect): Span {
  return {
    rowIdx: toCells(rect.row),
    colIdx: toCells(rect.col),
    rowSpan: toCells(rect.deep),
    colSpan: toCells(rect.across),
  };
}

/** The cells a bin or a grid stores, as units. */
export function rectToUnits(span: Span): UnitRect {
  return {
    col: toUnits(span.colIdx),
    row: toUnits(span.rowIdx),
    across: toUnits(span.colSpan),
    deep: toUnits(span.rowSpan),
  };
}

// --- The grid's size ----------------------------------------------------------------

/** A grid's size in units from its cells: 18 x 12 cells is 9 across and 6 deep. */
export function gridUnits(
  rows: number,
  cols: number,
): { across: number; deep: number } {
  return { across: toUnits(cols), deep: toUnits(rows) };
}

/** "9×6" (columns first, as the map is read), "9.5×6". */
export function gridSizeText(rows: number, cols: number): string {
  const { across, deep } = gridUnits(rows, cols);
  return `${unitsText(across)}×${unitsText(deep)}`;
}

/** "9 × 6" with spaces, for a sentence: "Added a 9 × 6 grid to Drawer 2." */
export function gridSizeSpaced(rows: number, cols: number): string {
  const { across, deep } = gridUnits(rows, cols);
  return `${unitsText(across)} × ${unitsText(deep)}`;
}

/** What one axis of the inside size gives. */
export type InsideSize = {
  /** Units, with a half when `half` was asked for and there is room for it; 0 when there is no room for one. */
  units: number;
  /** Whole units that fit (1 mm of clearance, then 42 mm each). */
  wholeUnits: number;
  /** Millimetres of baseplate the units take. */
  baseplateMm: number;
  /** Millimetres left over, the 1 mm of clearance included. */
  spareMm: number;
  /** The spare, after the whole units, leaves room for half a unit (21 mm or more after the clearance). */
  halfOffered: boolean;
  /** A half unit is in `units`. */
  halfUsed: boolean;
  /** The spare is under 3 mm: check that the plate fits. */
  tight: boolean;
};

/**
 * Units from an inside size in millimetres: `floor((mm - 1) / 42)`, one
 * millimetre of clearance as the guides leave. With `half`, and when the spare
 * leaves room for it, half a unit more (`floor((mm - 1) / 21) / 2`). A drawer
 * under 43 mm has no room for a unit: `units` is 0.
 */
export function unitsFromMillimetres(
  mm: number,
  options: { half?: boolean } = {},
): InsideSize {
  const clear = Math.max(0, mm - CLEARANCE_MM);
  const wholeUnits = Math.floor(clear / UNIT_MM);
  const spareAfterWhole = clear - wholeUnits * UNIT_MM;
  const halfOffered = wholeUnits >= 1 && spareAfterWhole >= CELL_MM;
  const halfUsed = options.half === true && halfOffered;
  const units = wholeUnits + (halfUsed ? 0.5 : 0);
  const baseplateMm = units * UNIT_MM;
  const spareMm = units === 0 ? Math.max(0, mm) : Math.round(mm - baseplateMm);
  return {
    units,
    wholeUnits,
    baseplateMm,
    spareMm,
    halfOffered,
    halfUsed,
    tight: units > 0 && spareMm < 3,
  };
}

// --- Words for a bin: its place and its size --------------------------------------

/**
 * A bin's position in words, from its cells. Columns and rows keep their unit
 * names, so "B2" always means the same 42 mm square, and a half is named after
 * the units it touches: "B2, right half", "D3-E4, left half of E",
 * "F3-G3, right half of F and left half of G", "A2-A3, back half of 3",
 * "B2, back-right quarter". A whole bin is named as `spanName` names it
 * ("A1-A5"). Row 1 is at the back.
 */
export function binPlace(span: Span): string {
  const end = {
    row: span.rowIdx + span.rowSpan,
    col: span.colIdx + span.colSpan,
  };
  const firstRow = Math.floor(span.rowIdx / CELLS_PER_UNIT);
  const lastRow = Math.floor((end.row - 1) / CELLS_PER_UNIT);
  const firstCol = Math.floor(span.colIdx / CELLS_PER_UNIT);
  const lastCol = Math.floor((end.col - 1) / CELLS_PER_UNIT);
  const range = spanName({
    rowIdx: firstRow,
    colIdx: firstCol,
    rowSpan: lastRow - firstRow + 1,
    colSpan: lastCol - firstCol + 1,
  });
  const parts: string[] = [];
  if (span.rowSpan === 1 && span.colSpan === 1) {
    const back = span.rowIdx % 2 === 0 ? "back" : "front";
    const side = span.colIdx % 2 === 0 ? "left" : "right";
    parts.push(`${back}-${side} quarter`);
  } else {
    if (span.colSpan === 1) {
      parts.push(span.colIdx % 2 === 0 ? "left half" : "right half");
    } else {
      if (span.colIdx % 2 === 1) {
        parts.push(`right half of ${columnLetters(firstCol)}`);
      }
      if (end.col % 2 === 1) {
        parts.push(`left half of ${columnLetters(lastCol)}`);
      }
    }
    if (span.rowSpan === 1) {
      parts.push(span.rowIdx % 2 === 0 ? "back half" : "front half");
    } else {
      if (span.rowIdx % 2 === 1) parts.push(`front half of ${firstRow + 1}`);
      if (end.row % 2 === 1) parts.push(`back half of ${lastRow + 1}`);
    }
  }
  return parts.length === 0 ? range : `${range}, ${parts.join(" and ")}`;
}

/** A bin's size in units, across by front to back: "1×5", "0.5×1", "1.5×2". */
export function binSize(span: Pick<Span, "rowSpan" | "colSpan">): string {
  return `${unitsText(toUnits(span.colSpan))}×${unitsText(toUnits(span.rowSpan))}`;
}

/** The size as it is spoken: "1 by 5", "0.5 by 1". */
export function binSizeSpoken(span: Pick<Span, "rowSpan" | "colSpan">): string {
  return `${unitsText(toUnits(span.colSpan))} by ${unitsText(toUnits(span.rowSpan))}`;
}

/** The size with the height after it: "1×5 · 6U"; just the size without one. */
export function binSizeAndHeight(
  span: Pick<Span, "rowSpan" | "colSpan">,
  heightUnits: number | null | undefined,
): string {
  const height = heightText(heightUnits);
  return height ? `${binSize(span)} · ${height}` : binSize(span);
}

/**
 * What an assistant is told about a bin: "bin at A1-A5, 1×5, 6U high",
 * "bin at F3, right half, 0.5×1, 3U high"; without a height "bin at A1-A5,
 * 1×5"; off the grid "bin off the grid, 1×5". `span` is the bin's cells.
 */
export function binDescription(
  span: Span | null,
  footprint: Pick<Span, "rowSpan" | "colSpan">,
  heightUnits: number | null | undefined,
): string {
  const parts = [
    span ? `bin at ${binPlace(span)}` : "bin off the grid",
    binSize(footprint),
  ];
  if (heightUnits !== null && heightUnits !== undefined) {
    parts.push(`${heightUnits}U high`);
  }
  return parts.join(", ");
}

/** A drawer's grid size for an assistant: "9 × 6 Gridfinity units", "9.5 × 6 Gridfinity units". */
export function gridDescription(rows: number, cols: number): string {
  return `${gridSizeSpaced(rows, cols)} Gridfinity units`;
}

/** A bin grid's size as "rows x columns" in units, deep by across: "6x9", "6x9.5". */
export function gridUnitsRowsByCols(rows: number, cols: number): string {
  const { across, deep } = gridUnits(rows, cols);
  return `${unitsText(deep)}x${unitsText(across)}`;
}

/** Every edge on a unit line: the bin has standard footprint and moves on whole units. */
export function isWholeBin(span: Span): boolean {
  return (
    span.rowIdx % 2 === 0 &&
    span.colIdx % 2 === 0 &&
    span.rowSpan % 2 === 0 &&
    span.colSpan % 2 === 0
  );
}

/**
 * Where a bin lands when the owner taps `tapped` to say where it goes: a whole
 * bin goes on the unit the cell is in (whichever half or quarter the thumb
 * hits), a bin with a half edge goes on the cell tapped. The bin keeps its size.
 */
export function moveTarget(bin: Span, tapped: Cell): Span {
  const whole = isWholeBin(bin);
  return {
    rowIdx: whole
      ? Math.floor(tapped.rowIdx / CELLS_PER_UNIT) * CELLS_PER_UNIT
      : tapped.rowIdx,
    colIdx: whole
      ? Math.floor(tapped.colIdx / CELLS_PER_UNIT) * CELLS_PER_UNIT
      : tapped.colIdx,
    rowSpan: bin.rowSpan,
    colSpan: bin.colSpan,
  };
}

/** Where a bin would land on a grid it is not on yet, and why it cannot when it cannot. */
export type SpotCheck =
  | { kind: "ok"; rect: Span }
  | { kind: "outside" }
  | { kind: "blocked"; by: string[] };

/**
 * The spot a bin takes on another grid when the owner taps `tapped`: its
 * back-left corner goes there (on the tapped unit for a whole bin, on the
 * tapped cell for a bin with a half edge: `moveTarget`), and it keeps its size.
 * `footprint` is the bin's size in cells; `taken` are the bins already on the
 * grid, by name.
 */
export function spotAt(
  footprint: Pick<Span, "rowSpan" | "colSpan">,
  tapped: Cell,
  grid: { rows: number; cols: number },
  taken: readonly { name: string; span: Span }[],
): SpotCheck {
  const rect = moveTarget({ rowIdx: 0, colIdx: 0, ...footprint }, tapped);
  if (!spanFits(rect, grid.rows, grid.cols)) return { kind: "outside" };
  const by = taken.filter((t) => spansOverlap(t.span, rect)).map((t) => t.name);
  return by.length > 0 ? { kind: "blocked", by } : { kind: "ok", rect };
}

/** The rectangle two opposite corner cells make (either order), both corners included. */
export function rectFromCorners(a: Cell, b: Cell): Span {
  const rowIdx = Math.min(a.rowIdx, b.rowIdx);
  const colIdx = Math.min(a.colIdx, b.colIdx);
  return {
    rowIdx,
    colIdx,
    rowSpan: Math.max(a.rowIdx, b.rowIdx) - rowIdx + 1,
    colSpan: Math.max(a.colIdx, b.colIdx) - colIdx + 1,
  };
}

// --- Free space ---------------------------------------------------------------------

/** Cells of the grid that no rectangle covers, row by row. */
export function freeCells(
  rows: number,
  cols: number,
  taken: readonly Span[],
): Cell[] {
  const covered = new Set<number>();
  for (const s of taken) {
    for (let r = s.rowIdx; r < s.rowIdx + s.rowSpan; r++) {
      for (let c = s.colIdx; c < s.colIdx + s.colSpan; c++) {
        covered.add(r * cols + c);
      }
    }
  }
  const free: Cell[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!covered.has(r * cols + c)) free.push({ rowIdx: r, colIdx: c });
    }
  }
  return free;
}

/** Free space in units of area: 4 free cells make 1, so halves show as decimals. */
export function freeUnitsArea(freeCellCount: number): number {
  return freeCellCount / (CELLS_PER_UNIT * CELLS_PER_UNIT);
}

/** "27", "26.5": the free space as the summary line says it. */
export function freeUnitsText(freeCellCount: number): string {
  return unitsText(freeUnitsArea(freeCellCount));
}

// --- The map's axes ------------------------------------------------------------------

/** For each unit column and unit row, whether the map draws it split into cells. */
export type MapAxes = { cols: boolean[]; rows: boolean[] };

/**
 * Which units the map draws split. A unit is split when a bin's edge lies
 * inside it (a half edge cuts it), when the grid's own edge does (a grid of
 * 9.5 units across ends in half a unit), or, with `halfUnits`, always (the
 * "Half units" button). `children` are the placed bins, in cells. Whole units
 * that no half edge cuts are drawn as before; a split unit is two tracks of at
 * least 44 px, so every target stays 44 px.
 */
export function binMapAxes(
  rows: number,
  cols: number,
  children: readonly Span[],
  halfUnits = false,
): MapAxes {
  const axis = (cells: number, edges: readonly number[]): boolean[] => {
    const units = Math.ceil(cells / CELLS_PER_UNIT);
    const split = Array.from({ length: units }, () => halfUnits);
    if (cells % CELLS_PER_UNIT === 1) split[units - 1] = true;
    for (const edge of edges) {
      if (edge % CELLS_PER_UNIT === 1) {
        const unit = (edge - 1) / CELLS_PER_UNIT;
        if (unit >= 0 && unit < units) split[unit] = true;
      }
    }
    return split;
  };
  return {
    cols: axis(
      cols,
      children.flatMap((c) => [c.colIdx, c.colIdx + c.colSpan]),
    ),
    rows: axis(
      rows,
      children.flatMap((c) => [c.rowIdx, c.rowIdx + c.rowSpan]),
    ),
  };
}

/** One track the map draws along an axis: a whole unit, or one cell of a split one. */
export type MapTrack = {
  /** The unit the track belongs to (0 is A, or row 1). */
  unit: number;
  /** The first cell the track covers, and how many (2 for a whole unit, else 1). */
  fromCell: number;
  cells: number;
  /** Whether the unit is split. */
  split: boolean;
};

/** The tracks of one axis, in order: a whole unit is one, a split unit is one per cell. */
export function mapTracks(
  split: readonly boolean[],
  cellCount: number,
): MapTrack[] {
  const tracks: MapTrack[] = [];
  for (let unit = 0; unit < split.length; unit++) {
    const from = unit * CELLS_PER_UNIT;
    const cells = Math.min(CELLS_PER_UNIT, cellCount - from);
    if (split[unit]) {
      for (let i = 0; i < cells; i++) {
        tracks.push({ unit, fromCell: from + i, cells: 1, split: true });
      }
    } else {
      tracks.push({ unit, fromCell: from, cells, split: false });
    }
  }
  return tracks;
}

/**
 * The tracks of one axis that a run of cells touches: `start` is the index of
 * the first track, `count` how many. A track the run only partly covers is
 * taken whole, so an outline drawn for a cell choice the map does not split
 * still covers what the map draws.
 */
export function trackExtent(
  tracks: readonly MapTrack[],
  fromCell: number,
  cells: number,
): { start: number; count: number } {
  const end = fromCell + cells;
  let start = -1;
  let last = -1;
  tracks.forEach((track, index) => {
    if (track.fromCell + track.cells > fromCell && track.fromCell < end) {
      if (start === -1) start = index;
      last = index;
    }
  });
  return start === -1
    ? { start: 0, count: 0 }
    : { start, count: last - start + 1 };
}

/**
 * The free areas the map draws: one for each pair of tracks (a whole unit, or
 * one cell of a split unit) that no rectangle of `taken` covers. Each is the
 * cells its two tracks cover, so a free whole unit is 2 x 2 cells and a free
 * half is 1 x 2.
 */
export function drawnFreeAreas(
  rows: number,
  cols: number,
  axes: MapAxes,
  taken: readonly Span[],
): Span[] {
  const covered = new Set<number>();
  for (const s of taken) {
    for (let r = s.rowIdx; r < s.rowIdx + s.rowSpan; r++) {
      for (let c = s.colIdx; c < s.colIdx + s.colSpan; c++) {
        covered.add(r * cols + c);
      }
    }
  }
  const rowTracks = mapTracks(axes.rows, rows);
  const colTracks = mapTracks(axes.cols, cols);
  const areas: Span[] = [];
  for (const rt of rowTracks) {
    for (const ct of colTracks) {
      let free = true;
      for (let r = rt.fromCell; free && r < rt.fromCell + rt.cells; r++) {
        for (let c = ct.fromCell; c < ct.fromCell + ct.cells; c++) {
          if (covered.has(r * cols + c)) {
            free = false;
            break;
          }
        }
      }
      if (free) {
        areas.push({
          rowIdx: rt.fromCell,
          colIdx: ct.fromCell,
          rowSpan: rt.cells,
          colSpan: ct.cells,
        });
      }
    }
  }
  return areas;
}

/**
 * Whether the map draws every edge of a rectangle of cells as the edge of a
 * track: a choice of free cells that "Half units" split stays drawn only while
 * the map still splits them.
 */
export function isDrawn(
  span: Span,
  axes: MapAxes,
  rows: number,
  cols: number,
): boolean {
  const edges = (split: readonly boolean[], count: number) => {
    const set = new Set<number>([count]);
    for (const track of mapTracks(split, count)) set.add(track.fromCell);
    return set;
  };
  const rowEdges = edges(axes.rows, rows);
  const colEdges = edges(axes.cols, cols);
  return (
    rowEdges.has(span.rowIdx) &&
    rowEdges.has(span.rowIdx + span.rowSpan) &&
    colEdges.has(span.colIdx) &&
    colEdges.has(span.colIdx + span.colSpan)
  );
}

/**
 * Every whole unit (2 x 2 cells on unit lines) that no rectangle covers, row by
 * row: what "Fill the free units" gives a 1 x 1 bin each. Free halves and
 * quarters are left out.
 */
export function wholeFreeUnits(
  rows: number,
  cols: number,
  taken: readonly Span[],
): Span[] {
  const free = new Set(
    freeCells(rows, cols, taken).map((c) => c.rowIdx * cols + c.colIdx),
  );
  const units: Span[] = [];
  for (let r = 0; r + 1 < rows; r += CELLS_PER_UNIT) {
    for (let c = 0; c + 1 < cols; c += CELLS_PER_UNIT) {
      if (
        free.has(r * cols + c) &&
        free.has(r * cols + c + 1) &&
        free.has((r + 1) * cols + c) &&
        free.has((r + 1) * cols + c + 1)
      ) {
        units.push({ rowIdx: r, colIdx: c, rowSpan: 2, colSpan: 2 });
      }
    }
  }
  return units;
}

/**
 * A free area's name for a screen reader: "C6, free unit" for a whole unit,
 * "F4, left half, free" for a half, "B2, back-right quarter, free" for a quarter.
 * `span` is the cells the map's track covers.
 */
export function freeCellName(span: Span): string {
  return isWholeBin(span)
    ? `${binPlace(span)}, free unit`
    : `${binPlace(span)}, free`;
}

// --- A tool's name in a narrow bin ------------------------------------------------------

/**
 * Splits a tool's name for a bin one unit wide: a name that starts with a number
 * and a unit keeps them together ("2.5 mm" then "hex driver", "1/4 in" then
 * "socket"), any other after its first word ("T10" then "Torx driver"). `rest`
 * is empty when the name is one word.
 */
export function splitToolName(name: string): { head: string; rest: string } {
  const text = name.trim().replace(/\s+/gu, " ");
  const measured =
    /^(\d+(?:[./,]\d+)?\s?(?:mm|cm|in|inch|")(?=\s|$))\s*(.*)$/iu.exec(text);
  if (measured) {
    return { head: measured[1] ?? text, rest: measured[2] ?? "" };
  }
  const [head = "", ...rest] = text.split(" ");
  return { head, rest: rest.join(" ") };
}

// --- Heights --------------------------------------------------------------------------

/** True for a whole number of units from 1 to 30. */
export function isHeight(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= HEIGHT_LIMITS.min &&
    value <= HEIGHT_LIMITS.max
  );
}

/** "6U", or null when no height is recorded. */
export function heightText(
  heightUnits: number | null | undefined,
): string | null {
  return heightUnits === null || heightUnits === undefined
    ? null
    : `${heightUnits}U`;
}

/** Millimetres without the stacking lip. */
export function heightMm(heightUnits: number): number {
  return heightUnits * HEIGHT_UNIT_MM;
}

/** Millimetres with the stacking lip, rounded to the millimetre: what a ruler reads. */
export function heightWithLipMm(heightUnits: number): number {
  return Math.round(heightUnits * HEIGHT_UNIT_MM + STACKING_LIP_MM);
}

/** "6U, 42 millimetres high": how a height is spoken. */
export function heightSpoken(
  heightUnits: number | null | undefined,
): string | null {
  return heightUnits === null || heightUnits === undefined
    ? null
    : `${heightUnits}U, ${heightMm(heightUnits)} millimetres high`;
}

/** One choice of the height field: "6U · 42 mm, 46 with lip". */
export type HeightOption = {
  /** The stored value; null is "Not recorded". */
  value: number | null;
  label: string;
};

/** The label of one option: "1U · 7 mm, 11 with lip", "30U · 210 mm, 214 with lip". */
export function heightOption(heightUnits: number | null): HeightOption {
  if (heightUnits === null) return { value: null, label: "Not recorded" };
  return {
    value: heightUnits,
    label: `${heightUnits}U · ${heightMm(heightUnits)} mm, ${heightWithLipMm(heightUnits)} with lip`,
  };
}

/** "Not recorded", then 1U to 30U. */
export function heightOptions(): HeightOption[] {
  const options = [heightOption(null)];
  for (let h = HEIGHT_LIMITS.min; h <= HEIGHT_LIMITS.max; h++) {
    options.push(heightOption(h));
  }
  return options;
}

// --- Labels ---------------------------------------------------------------------------

/**
 * What the third line of a bin's label says, in `max` characters: "BIN 1×5 6U";
 * when that is longer, "BIN " is left out ("1.5×1.5 6U"), and when that is
 * still longer the height is left out too. Without a height: "BIN 1×5".
 */
export function binLabelText(
  span: Pick<Span, "rowSpan" | "colSpan">,
  heightUnits: number | null | undefined,
  max: number,
): string {
  const size = binSize(span);
  const height = heightText(heightUnits);
  const candidates = height
    ? [`BIN ${size} ${height}`, `${size} ${height}`, size]
    : [`BIN ${size}`, size];
  return (
    candidates.find((text) => charLength(text) <= max) ??
    candidates[candidates.length - 1] ??
    size
  );
}

/** The full text, for a label with room: "BIN 1.5×1.5 6U". */
export function binLabelFull(
  span: Pick<Span, "rowSpan" | "colSpan">,
  heightUnits: number | null | undefined,
): string {
  const height = heightText(heightUnits);
  return height ? `BIN ${binSize(span)} ${height}` : `BIN ${binSize(span)}`;
}

/** A drawer's own label: "GRID 9×6", "GRID 9.5×6". */
export function gridLabelText(rows: number, cols: number): string {
  return `GRID ${gridSizeText(rows, cols)}`;
}

/**
 * Where to stick a bin's label, shown under the 35 × 15 mm label: on the label
 * tab or the front wall for a bin a unit or more across, on the side wall or a
 * lid for a bin under one unit across (its front is about 20 mm wide).
 */
export function binLabelAdvice(span: Pick<Span, "colSpan">): string {
  return span.colSpan < CELLS_PER_UNIT
    ? "Stick it on the side wall or on top of a lid: it is wider than this bin's front."
    : "Stick it on the bin's label tab, where you see it from above, or on the front wall of a bin 3U or taller.";
}

// --- Changes, in cells and in units ---------------------------------------------------

/** What `restore` does when the bin's old units are taken: leave it off the grid, or refuse. */
export type IfTaken = "offGrid" | "refuse";

/** A bin's footprint in cells: how many rows and columns of cells it covers. */
export type CellSize = { rowSpan: number; colSpan: number };

/** A bin's footprint in units: `deep` rows front to back, `across` columns. */
export type UnitSize = { across: number; deep: number };

/**
 * A change to the bins of a grid, in the cells the database stores (the
 * service's own language). `spans` on `liftOut`, `remove` and `restore` leaves
 * the bin with that footprint (what an undo of a placement or a restore says, so the
 * footprint a bin had off the grid is given back exactly). `spans` on `moveTo`
 * does the same for a move that names no `rect`: the bin lands with that
 * footprint instead of the one the arrival rule gives it (what the undo of a
 * move that changed the footprint says).
 */
export type BinChange<R = Span, S = CellSize> =
  | { op: "add"; rect: R; name?: string; heightUnits?: number | null }
  | { op: "place"; binId: string; rect: R }
  | {
      op: "moveTo";
      binId: string;
      parentId: string | null;
      rect?: R;
      spans?: S;
    }
  | { op: "liftOut"; binId: string; spans?: S }
  | { op: "remove"; binId: string; spans?: S }
  | { op: "restore"; binId: string; rect?: R; ifTaken?: IfTaken; spans?: S }
  | { op: "delete"; binId: string }
  | { op: "setHeight"; binId: string; heightUnits: number | null };

/** The same change with its rectangle and footprint in units (what REST takes and answers; `spans` is `size`). */
export type UnitBinChange =
  | Exclude<
      BinChange<UnitRect, UnitSize>,
      | { op: "moveTo" }
      | { op: "liftOut" }
      | { op: "remove" }
      | { op: "restore" }
    >
  | {
      op: "moveTo";
      binId: string;
      parentId: string | null;
      rect?: UnitRect;
      size?: UnitSize;
    }
  | { op: "liftOut"; binId: string; size?: UnitSize }
  | { op: "remove"; binId: string; size?: UnitSize }
  | {
      op: "restore";
      binId: string;
      rect?: UnitRect;
      ifTaken?: IfTaken;
      size?: UnitSize;
    };

/** Units to cells. Throws `StepError` for a rectangle that is not in steps of half a unit. */
export function changeToCells(change: UnitBinChange): BinChange {
  if (
    change.op === "moveTo" ||
    change.op === "liftOut" ||
    change.op === "remove" ||
    change.op === "restore"
  ) {
    const { size, ...rest } = change;
    const spans =
      size === undefined
        ? {}
        : {
            spans: {
              rowSpan: toCells(size.deep),
              colSpan: toCells(size.across),
            },
          };
    const rect =
      "rect" in rest && rest.rect !== undefined
        ? { rect: rectToCells(rest.rect) }
        : {};
    return { ...rest, ...rect, ...spans } as BinChange;
  }
  if ("rect" in change && change.rect !== undefined) {
    return { ...change, rect: rectToCells(change.rect) } as BinChange;
  }
  return change as BinChange;
}

/** Cells to units. */
export function changeToUnits(change: BinChange): UnitBinChange {
  if (
    change.op === "moveTo" ||
    change.op === "liftOut" ||
    change.op === "remove" ||
    change.op === "restore"
  ) {
    const { spans, ...rest } = change;
    const size =
      spans === undefined
        ? {}
        : {
            size: {
              across: toUnits(spans.colSpan),
              deep: toUnits(spans.rowSpan),
            },
          };
    const rect =
      "rect" in rest && rest.rect !== undefined
        ? { rect: rectToUnits(rest.rect) }
        : {};
    return { ...rest, ...rect, ...size } as UnitBinChange;
  }
  if ("rect" in change && change.rect !== undefined) {
    return { ...change, rect: rectToUnits(change.rect) } as UnitBinChange;
  }
  return change as UnitBinChange;
}

/** Why a grid cannot be removed while bins are on it; the service refuses with this sentence and the screen says it under the button. */
export function liftFirstText(binsOnGrid: number): string {
  return `Lift the bins off the grid first: ${binsOnGrid} ${binsOnGrid === 1 ? "bin sits" : "bins sit"} on it.`;
}
