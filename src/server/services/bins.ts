import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  BIN_GRID_LIMITS,
  type BinChange,
  binPlace,
  binSize,
  type CellSize,
  freeUnitsArea,
  gridSizeSpaced,
  gridUnits,
  HEIGHT_LIMITS,
  HEIGHT_MESSAGE,
  isHeight,
  liftFirstText,
  rectToUnits,
  toUnits,
  unitsText,
} from "@/lib/bin-grid";
import type { LocationKind } from "@/lib/domain";
import {
  type Cell,
  columnLetters,
  gridKind,
  isBinGrid,
  layoutGrid,
  type Span,
  spanFits,
  spansOverlap,
} from "@/lib/grid";
import { items, locations, publicCodes, stock } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  isAppError,
  PG_UNIQUE_VIOLATION,
  pgErrorInfo,
  ValidationError,
} from "@/server/errors";
import {
  ancestorsOf,
  archiveLocation,
  cleanName,
  type GridItem,
  insertLocation,
  type Location,
  lockTreeExclusive,
  moveLocation,
  requireLocation,
  toGridItem,
  totalsOf,
  translateLocationError,
} from "./locations";
import { minQtyInForceSql } from "./minimum";
import { sizeKey } from "./size-order";
import { isUuid, rowsOf } from "./stock";

/**
 * Bin grids: the Gridfinity grid of a drawer, shelf or other place, and the
 * bins (child boxes) on it. See docs/architecture.md.
 *
 * A bin grid counts in cells of 21 mm, half a Gridfinity unit: `grid_rows`,
 * `grid_cols` and every bin's `row_idx`, `col_idx`, `row_span` and `col_span`
 * are cells, so a 9 x 6 drawer is 18 x 12 and a 1 x 5 bin spans 2 x 10. This
 * service never sees units; the REST adapter and the screens convert with
 * `toCells` from `@/lib/bin-grid`.
 *
 * Every service here first checks that the place is a bin grid, so none of
 * them can touch an organiser box (whose cells are compartments, changed with
 * merge, split and resize in the locations service), and no compartment
 * service can touch a drawer. Every change of a grid takes the exclusive tree
 * lock first and then the grid's own row, so two requests cannot leave a grid
 * its map cannot draw. No bin change writes a stock movement: stock rows
 * point at the bin, which keeps its code and its rows when it moves.
 */

// --- Words --------------------------------------------------------------------------

/** The sentence for a half-unit change at the left, and at the back, of a grid. */
export const HALF_AT_LEFT =
  "A half unit can be added or removed only at the right or the front. Choose Right, or add a whole unit at the left.";
export const HALF_AT_BACK =
  "A half unit can be added or removed only at the right or the front. Choose Front, or add a whole unit at the back.";

/** The sentence for a grid place taken between the look and the write. */
export const PLACE_TAKEN = "That place on the grid is taken now; try again.";

// --- Types --------------------------------------------------------------------------

/** A bin as the screens and the API show it: its cells, its units and its words. */
export type BinSummary = {
  id: string;
  code: string | null;
  name: string;
  parentId: string | null;
  archived: boolean;
  /** Cells (21 mm): null while the bin is off the grid. */
  rowIdx: number | null;
  colIdx: number | null;
  rowSpan: number;
  colSpan: number;
  /** The same in units of 42 mm: `col` and `row` are null while the bin is off the grid. */
  col: number | null;
  row: number | null;
  across: number;
  deep: number;
  /** Its position in words ("A1-A5", "B2, right half"); null while off the grid. */
  place: string | null;
  /** Its size in units, across by front to back ("1×5", "0.5×1"). */
  size: string;
  /** Height in units of 7 mm; null when it is not recorded. */
  heightUnits: number | null;
};

/** A bin on a grid with what it holds: everything in the bin's own subtree. */
export type BinView = BinSummary & { items: GridItem[] };

export type BinGrid = {
  id: string;
  name: string;
  code: string | null;
  gridKind: "bins";
  /** Cells per unit: 2. `rows` and `cols`, and every position and span below, count cells. */
  cellsPerUnit: 2;
  rows: number;
  cols: number;
  /** The grid's size in units (a half is 0.5). */
  across: number;
  deep: number;
  /** Bins on the grid, row-major by top-left cell. */
  bins: BinView[];
  /** Cells no bin covers, row by row. */
  free: Cell[];
  /** Free space in units of area: 4 free cells make 1, so halves are decimals. */
  freeUnits: number;
  /** Bins in the place that are not on the grid (lifted out, or there before it). */
  offGrid: BinView[];
  /** Items kept in the place itself rather than in a bin. */
  items: GridItem[];
  /**
   * The height a new bin starts with: the height of the bin made most recently
   * in this place or, while it has no bin, in any bin grid; null when there is
   * none or the newest one has no height.
   */
  newBinHeight: number | null;
  /**
   * The number the next bin is named with: one more than the highest "Bin <n>"
   * any child of the place uses, an archived one too (a name that was printed is
   * never reused). "Fill" says "Bins 13 to 39" from it.
   */
  nextBinNumber: number;
  /** For readers written for organiser boxes: always empty on a bin grid. */
  compartments: [];
  uncovered: [];
};

/** What `arrangeBins` answers. */
export type ArrangeResult = {
  gridId: string;
  /** Every bin the changes touched, as it is now (a deleted one is left out). */
  bins: BinSummary[];
  /** Things the owner should know that are not errors ("D4-E5 is taken now, so Bin 4 stays off the grid."). */
  notes: string[];
  /**
   * The exact reverse: applying it with `arrangeBins` on the same grid gives
   * back the start. Empty when there is nothing to undo (a delete, or nothing
   * changed).
   */
  undo: BinChange[];
};

export type GridSideChoice = { cols: "right" | "left"; rows: "front" | "back" };

/** What the grid-level services answer to be undone with. */
export type GridUndo =
  | { removeGrid: true }
  | { addGrid: { rows: number; cols: number } }
  | {
      resizeGrid: { rows: number; cols: number; at: GridSideChoice };
    };

/** A place with a grid, as the grid-level services answer: cells and units. */
export type GridInfo = {
  id: string;
  name: string;
  code: string | null;
  kind: LocationKind;
  /** The grid in cells of 21 mm; null when the place has no grid. */
  rows: number | null;
  cols: number | null;
  /** The same in units of 42 mm (a half is 0.5). */
  across: number | null;
  deep: number | null;
  cellsPerUnit: 2 | null;
};

function infoOf(place: Location): GridInfo {
  return {
    id: place.id,
    name: place.name,
    code: place.code,
    kind: place.kind,
    rows: place.gridRows,
    cols: place.gridCols,
    across: place.gridCols === null ? null : toUnits(place.gridCols),
    deep: place.gridRows === null ? null : toUnits(place.gridRows),
    cellsPerUnit: isBinGrid(place) ? 2 : null,
  };
}

// --- Checks of the place ------------------------------------------------------------

const FLAT_KINDS: readonly LocationKind[] = ["drawer", "shelf", "other"];

/**
 * Refuses a place that is not a bin grid (`has`), or a place that cannot get
 * one (`none`): an organiser box with the design's sentence, a place with no
 * grid, a place that is not a flat place, a place that already has a grid.
 */
function assertBinPlace(place: Location, wants: "has" | "none"): void {
  if (gridKind(place) === "organiser") {
    throw new ValidationError(
      `${place.name} is an organiser box; change its compartments with Merge or split.`,
      { details: { id: place.id, reason: "organiser" } },
    );
  }
  if (!FLAT_KINDS.includes(place.kind)) {
    throw new ValidationError(
      "A grid goes on a drawer, a shelf or another flat place.",
      { details: { id: place.id, kind: place.kind } },
    );
  }
  const hasGrid = place.gridRows !== null && place.gridCols !== null;
  if (wants === "has" && !hasGrid) {
    throw new ValidationError(`${place.name} has no grid. Add a grid first.`, {
      details: { id: place.id, reason: "no-grid" },
    });
  }
  if (wants === "none" && hasGrid) {
    throw new ConflictError(`${place.name} already has a grid.`, {
      details: { id: place.id, reason: "has-grid" },
    });
  }
}

/** Refuses a place that is archived or inside an archived place. */
async function assertPlaceActive(tx: Database, place: Location): Promise<void> {
  const archived = (await ancestorsOf(tx, place.id)).find((n) => n.archived);
  if (archived) {
    throw new ConflictError(
      `${archived.name} is archived. Unarchive it first.`,
      { details: { id: archived.id, place: place.id, reason: "archived" } },
    );
  }
}

/**
 * The exclusive tree lock, then the place's row: the one order every grid
 * change takes its locks in. Refuses anything but an active bin grid (or, for
 * `addGrid`, an active place that can get one).
 */
async function lockPlace(
  tx: Database,
  placeId: string,
  wants: "has" | "none",
): Promise<Location> {
  await lockTreeExclusive(tx);
  await requireLocation(tx, placeId);
  await tx
    .select({ id: locations.id })
    .from(locations)
    .where(eq(locations.id, placeId))
    .for("update");
  const place = await requireLocation(tx, placeId);
  assertBinPlace(place, wants);
  await assertPlaceActive(tx, place);
  return place;
}

async function inTx<T>(
  db: Database,
  fn: (tx: Database) => Promise<T>,
): Promise<T> {
  try {
    return await db.transaction((tx) => fn(tx));
  } catch (error) {
    throw translateBinError(error);
  }
}

/** A unique violation on the cell index under a race is "taken now"; the rest as usual. */
function translateBinError(error: unknown): unknown {
  if (isAppError(error)) return error;
  const info = pgErrorInfo(error);
  if (
    info?.code === PG_UNIQUE_VIOLATION &&
    info.constraint === "locations_compartment_cell_uq"
  ) {
    return new ConflictError(PLACE_TAKEN, {
      details: { constraint: info.constraint, reason: "taken" },
      cause: error,
    });
  }
  return translateLocationError(error);
}

// --- Heights ------------------------------------------------------------------------

/** A height as the database keeps it: null, or a whole number from 1 to 30. */
function checkedHeight(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (!isHeight(value)) {
    throw new ValidationError(HEIGHT_MESSAGE, {
      details: { heightUnits: value, ...HEIGHT_LIMITS },
    });
  }
  return value;
}

// --- Rectangles ---------------------------------------------------------------------

function checkedRect(rect: Span): Span {
  for (const [key, min] of [
    ["rowIdx", 0],
    ["colIdx", 0],
    ["rowSpan", 1],
    ["colSpan", 1],
  ] as const) {
    const value = rect?.[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < min) {
      throw new ValidationError(
        `${key} must be a whole number of cells of at least ${min}`,
        { details: { [key]: value } },
      );
    }
  }
  return {
    rowIdx: rect.rowIdx,
    colIdx: rect.colIdx,
    rowSpan: rect.rowSpan,
    colSpan: rect.colSpan,
  };
}

/** "A1-A6 does not fit: the grid is 6 units front to back." */
function boundsProblem(rect: Span, rows: number, cols: number): string | null {
  if (spanFits(rect, rows, cols)) return null;
  const reasons: string[] = [];
  const units = (cells: number) =>
    `${unitsText(toUnits(cells))} ${toUnits(cells) === 1 ? "unit" : "units"}`;
  if (rect.colIdx + rect.colSpan > cols) {
    reasons.push(`${units(cols)} across`);
  }
  if (rect.rowIdx + rect.rowSpan > rows) {
    reasons.push(`${units(rows)} front to back`);
  }
  return `${binPlace(rect)} does not fit: the grid is ${reasons.join(" and ")}.`;
}

function spanOf(row: {
  rowIdx: number | null;
  colIdx: number | null;
  rowSpan: number;
  colSpan: number;
}): Span | null {
  return row.rowIdx === null || row.colIdx === null
    ? null
    : {
        rowIdx: row.rowIdx,
        colIdx: row.colIdx,
        rowSpan: row.rowSpan,
        colSpan: row.colSpan,
      };
}

function summaryOf(row: Location): BinSummary {
  const span = spanOf(row);
  const units = rectToUnits({
    rowIdx: row.rowIdx ?? 0,
    colIdx: row.colIdx ?? 0,
    rowSpan: row.rowSpan,
    colSpan: row.colSpan,
  });
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    parentId: row.parentId,
    archived: row.archivedAt !== null,
    rowIdx: span ? span.rowIdx : null,
    colIdx: span ? span.colIdx : null,
    rowSpan: row.rowSpan,
    colSpan: row.colSpan,
    col: span ? units.col : null,
    row: span ? units.row : null,
    across: units.across,
    deep: units.deep,
    place: span ? binPlace(span) : null,
    size: binSize(row),
    heightUnits: row.heightUnits,
  };
}

async function loadChildren(
  tx: Database,
  parentId: string,
): Promise<Location[]> {
  const rows = await tx
    .select({ location: locations, code: publicCodes.code })
    .from(locations)
    .leftJoin(publicCodes, eq(publicCodes.locationId, locations.id))
    .where(eq(locations.parentId, parentId))
    .orderBy(asc(locations.rowIdx), asc(locations.colIdx), asc(locations.name));
  return rows.map((r) => ({ ...r.location, code: r.code }));
}

/**
 * Whether a child of a grid can be arranged on it: any box. A box with no grid
 * of its own is a bin; an organiser box placed on the grid is arranged the same
 * way (its label and its page stay an organiser box's).
 */
function isBinRow(row: Pick<Location, "kind">): boolean {
  return row.kind === "box";
}

// --- Reading ------------------------------------------------------------------------

type ItemRow = {
  locationId: string;
  itemId: string;
  name: string;
  spec: string | null;
  qty: number;
  minQty: number | null;
  minQtyInForce: number | null;
};

async function stockedIn(
  db: Database,
  locationIds: readonly string[],
): Promise<ItemRow[]> {
  if (locationIds.length === 0) return [];
  return (
    db
      .select({
        locationId: stock.locationId,
        itemId: items.id,
        name: items.name,
        spec: items.spec,
        qty: stock.qty,
        minQty: items.minQty,
        minQtyInForce: sql<
          number | null
        >`${minQtyInForceSql(items.kind, items.minQty)}`,
      })
      .from(stock)
      .innerJoin(items, eq(items.id, stock.itemId))
      // An archived item "leaves searches and lists": it is not on the map.
      .where(
        and(
          inArray(stock.locationId, [...locationIds]),
          isNull(items.archivedAt),
        ),
      )
      .orderBy(
        sql`lower(${items.name})`,
        sizeKey(items.specNorm),
        asc(items.id),
      )
  );
}

/**
 * The height a new bin starts with in a grid: the newest bin made in it (a
 * box with no grid of its own), or, when it has none, the newest bin on any
 * bin grid. Null when there is no bin at all, or when the newest has no height.
 */
export async function newBinHeight(
  db: Database,
  gridId: string,
): Promise<number | null> {
  const query = (own: boolean) =>
    db.execute(sql`
      select b.height_units
        from locations b
        join locations g on g.id = b.parent_id
       where b.kind = 'box'
         and g.grid_rows is not null and g.kind in ('drawer', 'shelf', 'other')
         ${own ? sql`and g.id = ${gridId}` : sql``}
       order by b.created_at desc,
                -- Bins added in one call share a time: the highest number is the last.
                coalesce(substring(b.name from '^[Bb][Ii][Nn] +([0-9]{1,9})$')::int, 0) desc,
                b.id desc
       limit 1
    `);
  for (const own of [true, false]) {
    const [row] = rowsOf<{ height_units: number | null }>(await query(own));
    if (row) {
      return row.height_units === null ? null : Number(row.height_units);
    }
  }
  return null;
}

/** What a bin says about itself in a list: where it sits (null while it is off the grid), its size and its height. */
export type BinWords = {
  place: string | null;
  size: string;
  heightUnits: number | null;
};

/**
 * The words of each of these places that is a bin (a box with no grid, in a
 * drawer, shelf or other place that has one), for lists that name where
 * something is: assistants are told "Bin 3 (C1-C5)". Places that are not bins
 * are not in the answer. One statement; reads only.
 */
export async function binPlaceWords(
  db: Database,
  locationIds: readonly string[],
): Promise<Map<string, BinWords>> {
  const ids = [...new Set(locationIds.filter((id) => isUuid(id)))];
  const result = new Map<string, BinWords>();
  if (ids.length === 0) return result;
  const rows = rowsOf<{
    id: string;
    row_idx: number | null;
    col_idx: number | null;
    row_span: number;
    col_span: number;
    height_units: number | null;
  }>(
    await db.execute(sql`
      select b.id, b.row_idx, b.col_idx, b.row_span, b.col_span, b.height_units
        from locations b join locations g on g.id = b.parent_id
       where b.id = any(${`{${ids.join(",")}}`}::uuid[])
         and b.kind = 'box' and b.grid_rows is null
         and g.grid_rows is not null and g.kind in ('drawer', 'shelf', 'other')
    `),
  );
  for (const row of rows) {
    const span = spanOf({
      rowIdx: row.row_idx === null ? null : Number(row.row_idx),
      colIdx: row.col_idx === null ? null : Number(row.col_idx),
      rowSpan: Number(row.row_span),
      colSpan: Number(row.col_span),
    });
    result.set(row.id, {
      place: span ? binPlace(span) : null,
      size: binSize({
        rowSpan: Number(row.row_span),
        colSpan: Number(row.col_span),
      }),
      heightUnits: row.height_units === null ? null : Number(row.height_units),
    });
  }
  return result;
}

/**
 * A bin grid for rendering: its size in cells and in units, the bins on it
 * with what each holds (everything in its own subtree), the free cells, the
 * bins off the grid, the items kept in the place itself, and the height a new
 * bin starts with. Refuses an organiser box and a place without a grid.
 */
export async function getBinGrid(
  db: Database,
  placeId: string,
): Promise<BinGrid> {
  const place = await requireLocation(db, placeId);
  assertBinPlace(place, "has");
  const rows = place.gridRows as number;
  const cols = place.gridCols as number;
  const everyChild = await loadChildren(db, placeId);
  const bins = everyChild.filter((c) => isBinRow(c) && c.archivedAt === null);

  // Every active place in each bin's subtree, so a bin shows what a sub-place holds.
  const nodeToBin = new Map<string, string>();
  if (bins.length > 0) {
    const closure = rowsOf<{ bin_id: string; node_id: string }>(
      await db.execute(sql`
        with recursive sub as (
          select id as bin_id, id as node_id from locations
           where parent_id = ${placeId} and kind = 'box'
             and archived_at is null
          union all
          select s.bin_id, l.id from locations l
            join sub s on l.parent_id = s.node_id
           where l.archived_at is null
        )
        select bin_id, node_id from sub
      `),
    );
    for (const r of closure) nodeToBin.set(r.node_id, r.bin_id);
  }
  const stocked = await stockedIn(db, [...nodeToBin.keys(), placeId]);
  const totals = await totalsOf(
    db,
    stocked.map((r) => r.itemId),
  );
  const perBin = new Map<string, Map<string, ItemRow>>();
  const kept: GridItem[] = [];
  for (const row of stocked) {
    if (row.locationId === placeId) {
      kept.push(toGridItem(row, totals));
      continue;
    }
    const binId = nodeToBin.get(row.locationId);
    if (!binId) continue;
    const merged = perBin.get(binId) ?? new Map<string, ItemRow>();
    const have = merged.get(row.itemId);
    merged.set(
      row.itemId,
      have ? { ...have, qty: have.qty + row.qty } : { ...row },
    );
    perBin.set(binId, merged);
  }
  const view = (row: Location): BinView => ({
    ...summaryOf(row),
    items: [...(perBin.get(row.id)?.values() ?? [])].map((r) =>
      toGridItem(r, totals),
    ),
  });

  const placed = bins.filter((b) => b.rowIdx !== null);
  const layout = layoutGrid(
    rows,
    cols,
    placed.map((b) => ({ ...(spanOf(b) as Span), id: b.id })),
  );
  const byId = new Map(placed.map((b) => [b.id, b]));
  const onGrid = layout.cells.map((c) => view(byId.get(c.id) as Location));
  const free = layout.uncovered;
  const { across, deep } = gridUnits(rows, cols);
  return {
    id: place.id,
    name: place.name,
    code: place.code,
    gridKind: "bins",
    cellsPerUnit: 2,
    rows,
    cols,
    across,
    deep,
    bins: onGrid,
    free,
    freeUnits: freeUnitsArea(free.length),
    offGrid: bins.filter((b) => b.rowIdx === null).map(view),
    items: kept,
    newBinHeight: await newBinHeight(db, placeId),
    nextBinNumber: nextBinNumberOf(everyChild.map((c) => c.name)),
    compartments: [],
    uncovered: [],
  };
}

async function summaries(
  tx: Database,
  ids: readonly string[],
): Promise<BinSummary[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .select({ location: locations, code: publicCodes.code })
    .from(locations)
    .leftJoin(publicCodes, eq(publicCodes.locationId, locations.id))
    .where(inArray(locations.id, [...ids]));
  const byId = new Map(
    rows.map((r) => [
      r.location.id,
      summaryOf({ ...r.location, code: r.code }),
    ]),
  );
  return ids.flatMap((id) => {
    const found = byId.get(id);
    return found ? [found] : [];
  });
}

// --- The grid itself: add, remove, resize --------------------------------------------

function checkedSize(
  rows: unknown,
  cols: unknown,
): { rows: number; cols: number } {
  const { minRows, maxRows, minCols, maxCols } = BIN_GRID_LIMITS;
  if (
    typeof rows !== "number" ||
    typeof cols !== "number" ||
    !Number.isInteger(rows) ||
    !Number.isInteger(cols) ||
    rows < minRows ||
    rows > maxRows ||
    cols < minCols ||
    cols > maxCols
  ) {
    throw new ValidationError(
      `A grid is 1 to ${BIN_GRID_LIMITS.maxAcross} units across and 1 to ${BIN_GRID_LIMITS.maxDeep} units front to back, in steps of half a unit.`,
      { details: { rows, cols, ...BIN_GRID_LIMITS } },
    );
  }
  return { rows, cols };
}

export type AddGridResult = {
  place: GridInfo;
  /** The boxes already in the place that took one unit (2 x 2 cells): the arrival rule. */
  arrived: string[];
  undo: GridUndo;
};

/**
 * Gives a drawer, shelf or other place a grid of `rows` x `cols` cells (2 to 24
 * by 2 to 48; 2 cells are a unit). Refused for an organiser box, a place that
 * is not flat, one with a grid already, an archived place and one inside an
 * archived place. In the same transaction every box already in the place that
 * is not archived and has the footprint of one cell takes one unit (2 x 2
 * cells), off the grid: the arrival rule, so a box made there before the grid
 * is not read as a 0.5 x 0.5 bin.
 */
export async function addGrid(
  db: Database,
  placeId: string,
  rows: number,
  cols: number,
): Promise<AddGridResult> {
  const size = checkedSize(rows, cols);
  return inTx(db, async (tx) => {
    await lockPlace(tx, placeId, "none");
    await tx
      .update(locations)
      .set({ gridRows: size.rows, gridCols: size.cols })
      .where(eq(locations.id, placeId));
    const arrived = await tx
      .update(locations)
      .set({ rowSpan: 2, colSpan: 2 })
      .where(
        and(
          eq(locations.parentId, placeId),
          eq(locations.kind, "box"),
          isNull(locations.archivedAt),
          eq(locations.rowSpan, 1),
          eq(locations.colSpan, 1),
        ),
      )
      .returning({ id: locations.id });
    return {
      place: infoOf(await requireLocation(tx, placeId)),
      arrived: arrived.map((r) => r.id),
      undo: { removeGrid: true },
    };
  });
}

export type RemoveGridResult = {
  place: GridInfo;
  undo: GridUndo;
};

/**
 * Takes the grid off a place. Refused while any bin has a position on it. The
 * children's spans stay as they are (nothing reads the spans of a box in a
 * plain place, and the next grid keeps them as one unit).
 */
export async function removeGrid(
  db: Database,
  placeId: string,
): Promise<RemoveGridResult> {
  return inTx(db, async (tx) => {
    const place = await lockPlace(tx, placeId, "has");
    const placed = (await loadChildren(tx, placeId)).filter(
      (c) => c.rowIdx !== null,
    );
    if (placed.length > 0) {
      throw new ConflictError(liftFirstText(placed.length), {
        details: {
          reason: "bins-on-grid",
          bins: placed.slice(0, 20).map((b) => b.id),
        },
      });
    }
    await tx
      .update(locations)
      .set({ gridRows: null, gridCols: null })
      .where(eq(locations.id, placeId));
    return {
      place: infoOf(await requireLocation(tx, placeId)),
      undo: {
        addGrid: {
          rows: place.gridRows as number,
          cols: place.gridCols as number,
        },
      },
    };
  });
}

/** "column I", "columns H-I", "row 6", "rows 5-6": the lines of a grid that would go. */
function linesText(
  axis: "col" | "row",
  fromCell: number,
  toCell: number,
): string {
  const first = Math.floor(fromCell / 2);
  const last = Math.floor((toCell - 1) / 2);
  const name = (u: number) =>
    axis === "col" ? columnLetters(u) : String(u + 1);
  const noun = axis === "col" ? "column" : "row";
  return first === last
    ? `${noun} ${name(first)}`
    : `${noun}s ${name(first)}-${name(last)}`;
}

function namesText(names: readonly string[]): string {
  const shown = names.slice(0, 4);
  const more = names.length - shown.length;
  const list =
    shown.length > 1
      ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`
      : (shown[0] ?? "");
  return more > 0 ? `${shown.join(", ")} and ${more} more` : list;
}

export type ResizeGridResult = {
  place: GridInfo;
  /** The undo is null when nothing changed. */
  undo: GridUndo | null;
};

/**
 * Changes a bin grid's size in cells. Growing adds free cells; shrinking is
 * refused while a bin sits in a line that would go or straddles it. `at` says
 * where the change is made: at the right or the front nothing moves; at the
 * left or the back every bin is shifted by the same number of cells, in two
 * UPDATE steps (the first adds 1000, the second subtracts 1000 less the shift:
 * one step can fail the unique index when a row of bins moves by one). A change
 * of a half unit (an odd number of cells) is made only at the right or the
 * front, because units are counted from the back-left corner: at the left or
 * the back it would put every whole bin half a unit off its units.
 */
export async function resizeGrid(
  db: Database,
  placeId: string,
  size: { rows: number; cols: number },
  at: Partial<GridSideChoice> = {},
): Promise<ResizeGridResult> {
  const { rows, cols } = checkedSize(size.rows, size.cols);
  const side: GridSideChoice = {
    cols: at.cols ?? "right",
    rows: at.rows ?? "front",
  };
  if (!["right", "left"].includes(side.cols)) {
    throw new ValidationError("Choose Right or Left for the columns.");
  }
  if (!["front", "back"].includes(side.rows)) {
    throw new ValidationError("Choose Front or Back for the rows.");
  }
  return inTx(db, async (tx) => {
    const place = await lockPlace(tx, placeId, "has");
    const oldRows = place.gridRows as number;
    const oldCols = place.gridCols as number;
    if (rows === oldRows && cols === oldCols) {
      return { place: infoOf(place), undo: null };
    }
    const dCols = cols - oldCols;
    const dRows = rows - oldRows;
    if (side.cols === "left" && dCols % 2 !== 0) {
      throw new ValidationError(HALF_AT_LEFT, {
        details: { reason: "half-at-left" },
      });
    }
    if (side.rows === "back" && dRows % 2 !== 0) {
      throw new ValidationError(HALF_AT_BACK, {
        details: { reason: "half-at-back" },
      });
    }

    const children = await loadChildren(tx, placeId);
    const placed = children.filter((c) => c.rowIdx !== null);

    // Shrinking: the cells that go, and the bins that sit in or across them.
    const going: { cells: [number, number]; axis: "col" | "row" }[] = [];
    if (dCols < 0) {
      going.push({
        axis: "col",
        cells: side.cols === "right" ? [cols, oldCols] : [0, -dCols],
      });
    }
    if (dRows < 0) {
      going.push({
        axis: "row",
        cells: side.rows === "front" ? [rows, oldRows] : [0, -dRows],
      });
    }
    if (going.length > 0) {
      const inTheWay = placed.filter((b) =>
        going.some(({ axis, cells }) => {
          const from = (axis === "col" ? b.colIdx : b.rowIdx) as number;
          const to = from + (axis === "col" ? b.colSpan : b.rowSpan);
          return from < cells[1] && cells[0] < to;
        }),
      );
      if (inTheWay.length > 0) {
        const lines = going
          .map(({ axis, cells }) => linesText(axis, cells[0], cells[1]))
          .join(" and ");
        throw new ConflictError(
          `Cannot shrink to ${gridSizeSpaced(rows, cols)}: ${namesText(inTheWay.map((b) => b.name))} ${inTheWay.length === 1 ? "sits" : "sit"} in ${lines}. Move or lift ${inTheWay.length === 1 ? "it" : "them"} out first.`,
          {
            details: {
              reason: "bins-in-the-way",
              bins: inTheWay.slice(0, 20).map((b) => b.id),
            },
          },
        );
      }
    }

    // Left and back: shift every positioned child, in two steps.
    const shiftCols = side.cols === "left" && dCols !== 0;
    const shiftRows = side.rows === "back" && dRows !== 0;
    if (placed.length > 0 && (shiftCols || shiftRows)) {
      const O = 1000;
      await tx.execute(sql`
        update locations
           set row_idx = row_idx + ${shiftRows ? O : 0}::int,
               col_idx = col_idx + ${shiftCols ? O : 0}::int
         where parent_id = ${placeId} and row_idx is not null
      `);
      await tx.execute(sql`
        update locations
           set row_idx = row_idx - ${shiftRows ? O - dRows : 0}::int,
               col_idx = col_idx - ${shiftCols ? O - dCols : 0}::int
         where parent_id = ${placeId} and row_idx is not null
      `);
    }
    await tx
      .update(locations)
      .set({ gridRows: rows, gridCols: cols })
      .where(eq(locations.id, placeId));
    return {
      place: infoOf(await requireLocation(tx, placeId)),
      undo: { resizeGrid: { rows: oldRows, cols: oldCols, at: side } },
    };
  });
}

// --- A bin's height ------------------------------------------------------------------

export type SetHeightResult = {
  bin: BinSummary;
  /** The height before, so a screen can word "Bin 4 is 9U high now." and send it back. */
  previous: number | null;
  /** The reverse, as an `arrangeBins` change (or call `setHeight` with `previous`). */
  undo: BinChange;
};

/**
 * Sets a box's height in units of 7 mm (1 to 30) or clears it (null). It is
 * the one writer of the column: REST PATCH and the bin's Height card call it,
 * and `arrangeBins` does the same work for its `setHeight` change. It writes
 * no stock movement and no position, and works on any box (a bin moved to a
 * shelf keeps its height and the owner may clear it); a place that is not a
 * box is refused with "Only a bin has a height."
 */
export async function setHeight(
  db: Database,
  binId: string,
  heightUnits: number | null,
): Promise<SetHeightResult> {
  const height = checkedHeight(heightUnits);
  return inTx(db, async (tx) => {
    await requireLocation(tx, binId);
    await tx
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.id, binId))
      .for("update");
    const bin = await requireLocation(tx, binId);
    if (bin.kind !== "box") {
      throw new ValidationError("Only a bin has a height.", {
        details: { id: bin.id, kind: bin.kind },
      });
    }
    if (bin.archivedAt) {
      throw new ConflictError(`${bin.name} is archived. Unarchive it first.`, {
        details: { id: bin.id, reason: "archived" },
      });
    }
    await tx
      .update(locations)
      .set({ heightUnits: height })
      .where(eq(locations.id, binId));
    return {
      bin: summaryOf(await requireLocation(tx, binId)),
      previous: bin.heightUnits,
      undo: { op: "setHeight", binId, heightUnits: bin.heightUnits },
    };
  });
}

// --- Checks that need the database ---------------------------------------------------

/**
 * Refuses a move or a removal while an open stock check covers the bin: its
 * scope is the bin, a place above it or above where it goes, or it has a line
 * in the bin's subtree. A check's lines name places, so moving or archiving
 * under it would leave a count on the wrong place.
 */
async function assertNoOpenCheck(
  tx: Database,
  bin: Location,
  places: readonly (string | null)[],
  action: "move" | "remove" | "restore",
): Promise<void> {
  const seeds = [bin.id, ...places.filter((p): p is string => p !== null)];
  const [open] = rowsOf<{ id: string; scope_name: string }>(
    await tx.execute(sql`
      with recursive up as (
        select id, parent_id from locations
         where id in (${sql.join(
           seeds.map((s) => sql`${s}`),
           sql`, `,
         )})
        union
        select p.id, p.parent_id from locations p join up u on p.id = u.parent_id
      ),
      sub as (
        select id from locations where id = ${bin.id}
        union all
        select l.id from locations l join sub s on l.parent_id = s.id
      )
      select c.id, l.name as scope_name
        from stock_checks c
        join locations l on l.id = c.scope_location_id
       where c.status = 'open'
         and (c.scope_location_id in (select id from up)
           or exists (
                select 1 from stock_check_lines sl
                 where sl.check_id = c.id
                   and sl.location_id in (select id from sub)))
       order by (c.scope_location_id = ${bin.id}) desc, c.started_at
       limit 1
    `),
  );
  if (!open) return;
  throw new ConflictError(
    `A stock check of ${open.scope_name} is open. Finish or abandon it, then ${
      action === "restore" ? "put the bin back" : `${action} the bin`
    }.`,
    {
      details: {
        reason: "open-check",
        checkId: open.id,
        scope: open.scope_name,
        action,
      },
    },
  );
}

/** Refuses a removal while the bin (or a place in it) holds stock above 0. */
async function assertEmptyOfStock(tx: Database, bin: Location): Promise<void> {
  const held = rowsOf<{ name: string }>(
    await tx.execute(sql`
      with recursive sub as (
        select id from locations where id = ${bin.id}
        union all
        select l.id from locations l join sub s on l.parent_id = s.id
      )
      select i.name
        from stock s
        join sub on sub.id = s.location_id
        join items i on i.id = s.item_id
       where s.qty > 0
       group by i.id, i.name
       order by lower(i.name)
    `),
  );
  if (held.length === 0) return;
  throw new ConflictError(
    `${bin.name} still holds ${namesText(held.map((h) => h.name))}. Put it in another bin first.`,
    {
      details: {
        reason: "holds-stock",
        bin: bin.id,
        items: held.slice(0, 20).map((h) => h.name),
      },
    },
  );
}

/** Whether anything refers to the bin: stock, ledger, a check, a printed label, a photo, a list of loose contents, a child. */
async function isInUse(tx: Database, binId: string): Promise<boolean> {
  const [row] = rowsOf<{ used: boolean }>(
    await tx.execute(sql`
      select (
        exists (select 1 from stock where location_id = ${binId})
        or exists (select 1 from stock_movements where location_id = ${binId})
        or exists (select 1 from stock_check_lines where location_id = ${binId})
        or exists (select 1 from stock_checks where scope_location_id = ${binId})
        or exists (select 1 from label_print_jobs
                    where location_id = ${binId} and status <> 'cancelled')
        or exists (select 1 from photos where location_id = ${binId})
        or exists (select 1 from loose_contents
                    where location_id = ${binId} and cardinality(lines) > 0)
        or exists (select 1 from locations where parent_id = ${binId})
      ) as used
    `),
  );
  return row?.used === true;
}

// --- arrangeBins -----------------------------------------------------------------------

/** A child of a grid as the plan sees it: where it is, or will be, once the changes are written. */
type Slot = {
  id: string;
  name: string;
  archived: boolean;
  bin: boolean;
  /** Where it will sit; null when off the grid. */
  pos: Cell | null;
  rowSpan: number;
  colSpan: number;
  /** Whether the database holds a position for it right now. */
  dbPlaced: boolean;
};

type GridModel = {
  place: Location;
  rows: number;
  cols: number;
  slots: Map<string, Slot>;
};

function rectOfSlot(slot: Slot): Span | null {
  return slot.pos
    ? {
        rowIdx: slot.pos.rowIdx,
        colIdx: slot.pos.colIdx,
        rowSpan: slot.rowSpan,
        colSpan: slot.colSpan,
      }
    : null;
}

function slotOf(row: Location): Slot {
  return {
    id: row.id,
    name: row.name,
    archived: row.archivedAt !== null,
    bin: isBinRow(row),
    pos:
      row.rowIdx !== null && row.colIdx !== null
        ? { rowIdx: row.rowIdx, colIdx: row.colIdx }
        : null,
    rowSpan: row.rowSpan,
    colSpan: row.colSpan,
    dbPlaced: row.rowIdx !== null || row.colIdx !== null,
  };
}

/** The active slot whose cells overlap `rect`, other than `except`. */
function occupant(
  model: GridModel,
  rect: Span,
  except?: string,
): Slot | undefined {
  for (const slot of model.slots.values()) {
    if (slot.id === except || slot.archived) continue;
    const other = rectOfSlot(slot);
    if (other && spansOverlap(other, rect)) return slot;
  }
  return undefined;
}

/** One more than the highest "Bin <n>" among some names. */
function nextBinNumberOf(names: Iterable<string>): number {
  let highest = 0;
  for (const name of names) {
    const match = /^bin\s+(\d+)$/i.exec(name.trim());
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return highest + 1;
}

/** The next "Bin <n>": one more than the highest number any child uses, archived included. */
function nextBinName(model: GridModel): string {
  return `Bin ${nextBinNumberOf([...model.slots.values()].map((s) => s.name))}`;
}

async function writePosition(tx: Database, id: string, rect: Span | null) {
  await tx
    .update(locations)
    .set(
      rect
        ? {
            rowIdx: rect.rowIdx,
            colIdx: rect.colIdx,
            rowSpan: rect.rowSpan,
            colSpan: rect.colSpan,
          }
        : { rowIdx: null, colIdx: null },
    )
    .where(eq(locations.id, id));
}

/** Gives a bin that is off the grid (or removed) a footprint. */
async function writeSpans(tx: Database, slot: Slot, spans: CellSize) {
  await tx
    .update(locations)
    .set({ rowSpan: spans.rowSpan, colSpan: spans.colSpan })
    .where(eq(locations.id, slot.id));
  slot.rowSpan = spans.rowSpan;
  slot.colSpan = spans.colSpan;
}

/** The final layout of a grid: every placed bin inside the grid and no two over one cell. */
function assertLayout(model: GridModel, moved: ReadonlySet<string>): void {
  const owner = new Map<number, Slot>();
  const slots = [...model.slots.values()].filter(
    (s) => !s.archived && s.pos !== null,
  );
  // Bins nobody moved first, so a refusal names the one that was moved.
  slots.sort((a, b) => Number(moved.has(a.id)) - Number(moved.has(b.id)));
  for (const slot of slots) {
    const rect = rectOfSlot(slot) as Span;
    const problem = boundsProblem(rect, model.rows, model.cols);
    if (problem) {
      throw new ValidationError(problem, {
        details: { reason: "outside", bin: slot.id },
      });
    }
    for (let r = rect.rowIdx; r < rect.rowIdx + rect.rowSpan; r++) {
      for (let c = rect.colIdx; c < rect.colIdx + rect.colSpan; c++) {
        const key = r * model.cols + c;
        const other = owner.get(key);
        if (other) {
          throw new ConflictError(
            `${slot.name} does not fit at ${binPlace(rect)}: ${other.name} is in the way.`,
            {
              details: { reason: "overlap", bin: slot.id, inTheWay: other.id },
            },
          );
        }
        owner.set(key, slot);
      }
    }
  }
}

/** A slot's footprint in cells. */
function footprintOf(slot: Slot): CellSize {
  return { rowSpan: slot.rowSpan, colSpan: slot.colSpan };
}

/** A bin's footprint as the database holds it now. */
async function currentFootprint(tx: Database, id: string): Promise<CellSize> {
  const row = await requireLocation(tx, id);
  return { rowSpan: row.rowSpan, colSpan: row.colSpan };
}

/** A footprint as the service takes it: whole numbers of cells, at least 1 each way. */
function checkedSpans(spans: CellSize): CellSize {
  for (const key of ["rowSpan", "colSpan"] as const) {
    const value = spans?.[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
      throw new ValidationError(
        `${key} must be a whole number of cells of at least 1`,
        { details: { [key]: value } },
      );
    }
  }
  return { rowSpan: spans.rowSpan, colSpan: spans.colSpan };
}

const MAX_CHANGES = 500;

/**
 * Applies a list of changes to the bins of a bin grid, in one transaction,
 * and answers with the bins touched, any notes and the exact reverse.
 *
 * Order: the exclusive tree lock; every grid touched, `FOR UPDATE`, in id
 * order; each change is applied to a plan and to the database, except that
 * every position that changes is cleared first and set last (so two bins can
 * swap places under the unique index); then the layout of every grid touched
 * is checked (inside the grid, no two bins over one cell) and refused whole if
 * it fails. Nothing is written when anything is refused. No stock moves.
 *
 * The changes are in cells (see `BinChange`). `add` names the bin "Bin <n>" and
 * gives it a code; `delete` is for the undo of an add and refuses a bin that
 * was ever used or labelled; `remove` archives (never deletes); `restore`
 * brings a removed bin back, and with `ifTaken: "refuse"` (what an undo uses)
 * refuses rather than leave it off the grid when its old place is taken.
 */
export async function arrangeBins(
  db: Database,
  gridId: string,
  changes: readonly BinChange[],
): Promise<ArrangeResult> {
  if (!Array.isArray(changes) || changes.length > MAX_CHANGES) {
    throw new ValidationError(
      `Give between 0 and ${MAX_CHANGES} changes at a time.`,
    );
  }
  return inTx(db, async (tx) => {
    await lockTreeExclusive(tx);
    const gridPlace = await requireLocation(tx, gridId);
    assertBinPlace(gridPlace, "has");
    await assertPlaceActive(tx, gridPlace);

    // Which grids this call touches: the place itself, the grids that bins it
    // names sit on, and the grids bins are moved to. Read under the tree lock,
    // which every change of a parent takes.
    const named = changes.flatMap((c) => ("binId" in c ? [c.binId] : []));
    const binRows = new Map<string, Location>();
    for (const id of new Set(named)) {
      binRows.set(id, await requireLocation(tx, id));
    }
    const wanted = new Set<string>([gridId]);
    for (const row of binRows.values()) {
      if (row.parentId) wanted.add(row.parentId);
    }
    for (const c of changes) {
      if (c.op === "moveTo" && c.parentId) wanted.add(c.parentId);
    }
    const lockOrder = [...wanted].sort();
    const places = new Map<string, Location>();
    for (const id of lockOrder) {
      await requireLocation(tx, id);
      await tx
        .select({ id: locations.id })
        .from(locations)
        .where(eq(locations.id, id))
        .for("update");
      places.set(id, await requireLocation(tx, id));
    }

    const grids = new Map<string, GridModel>();
    for (const id of lockOrder) {
      const place = places.get(id) as Location;
      if (!isBinGrid(place)) continue;
      const slots = new Map<string, Slot>();
      for (const child of await loadChildren(tx, id)) {
        slots.set(child.id, slotOf(child));
      }
      grids.set(id, {
        place,
        rows: place.gridRows as number,
        cols: place.gridCols as number,
        slots,
      });
    }
    const grid = grids.get(gridId) as GridModel;

    const undo: BinChange[] = [];
    const notes: string[] = [];
    const touched: string[] = [];
    const deleted = new Set<string>();
    /** Bins whose position the database must be given at the end. */
    const moved = new Set<string>();
    const touch = (id: string) => {
      if (!touched.includes(id)) touched.push(id);
    };

    const slotInGrid = (
      binId: string,
      model: GridModel = grid,
      allowArchived = false,
    ): Slot => {
      const slot = model.slots.get(binId);
      if (!slot || !slot.bin) {
        throw new ValidationError(
          `${binRows.get(binId)?.name ?? "That place"} is not a bin of ${model.place.name}.`,
          { details: { binId, grid: model.place.id } },
        );
      }
      if (slot.archived && !allowArchived) {
        throw new ConflictError(`${slot.name} is removed. Put it back first.`, {
          details: { binId, reason: "removed" },
        });
      }
      return slot;
    };

    const clearInDb = async (slot: Slot) => {
      if (slot.dbPlaced) {
        await writePosition(tx, slot.id, null);
        slot.dbPlaced = false;
      }
    };

    const fit = (model: GridModel, rect: Span) => {
      const problem = boundsProblem(rect, model.rows, model.cols);
      if (problem) {
        throw new ValidationError(problem, {
          details: { reason: "outside", rect },
        });
      }
    };

    for (const change of changes) {
      switch (change.op) {
        case "add": {
          const height = checkedHeight(change.heightUnits);
          const rect = checkedRect(change.rect);
          fit(grid, rect);
          const name =
            change.name === undefined
              ? nextBinName(grid)
              : cleanName(change.name);
          let created: Location;
          try {
            created = await insertLocation(tx, {
              parentId: gridId,
              kind: "box",
              name,
              rowSpan: rect.rowSpan,
              colSpan: rect.colSpan,
              heightUnits: height,
            });
          } catch (error) {
            throw translateLocationError(error, name);
          }
          grid.slots.set(created.id, {
            id: created.id,
            name,
            archived: false,
            bin: true,
            pos: { rowIdx: rect.rowIdx, colIdx: rect.colIdx },
            rowSpan: rect.rowSpan,
            colSpan: rect.colSpan,
            dbPlaced: false,
          });
          moved.add(created.id);
          touch(created.id);
          undo.unshift({ op: "delete", binId: created.id });
          break;
        }

        case "place": {
          const slot = slotInGrid(change.binId);
          const rect = checkedRect(change.rect);
          fit(grid, rect);
          const before = rectOfSlot(slot);
          const old = footprintOf(slot);
          const resized =
            rect.rowSpan !== old.rowSpan || rect.colSpan !== old.colSpan;
          undo.unshift(
            before
              ? { op: "place", binId: slot.id, rect: before }
              : {
                  op: "liftOut",
                  binId: slot.id,
                  ...(resized ? { spans: old } : {}),
                },
          );
          await clearInDb(slot);
          slot.pos = { rowIdx: rect.rowIdx, colIdx: rect.colIdx };
          slot.rowSpan = rect.rowSpan;
          slot.colSpan = rect.colSpan;
          moved.add(slot.id);
          touch(slot.id);
          break;
        }

        case "liftOut": {
          const slot = slotInGrid(change.binId);
          const before = rectOfSlot(slot);
          const old = footprintOf(slot);
          const spans = change.spans ? checkedSpans(change.spans) : old;
          const resized =
            spans.rowSpan !== old.rowSpan || spans.colSpan !== old.colSpan;
          touch(slot.id);
          if (!before && !resized) break;
          undo.unshift(
            before
              ? { op: "place", binId: slot.id, rect: before }
              : { op: "liftOut", binId: slot.id, spans: old },
          );
          if (before) {
            await clearInDb(slot);
            slot.pos = null;
            moved.delete(slot.id);
          }
          if (resized) await writeSpans(tx, slot, spans);
          break;
        }

        case "remove": {
          const slot = slotInGrid(change.binId);
          const bin = binRows.get(slot.id) as Location;
          await assertNoOpenCheck(tx, bin, [gridId], "remove");
          await assertEmptyOfStock(tx, bin);
          const before = rectOfSlot(slot);
          const old = footprintOf(slot);
          const spans = change.spans ? checkedSpans(change.spans) : old;
          const resized =
            spans.rowSpan !== old.rowSpan || spans.colSpan !== old.colSpan;
          await archiveLocation(tx, slot.id);
          slot.dbPlaced = false;
          slot.archived = true;
          slot.pos = null;
          moved.delete(slot.id);
          if (resized) await writeSpans(tx, slot, spans);
          touch(slot.id);
          undo.unshift({
            op: "restore",
            binId: slot.id,
            ...(before ? { rect: before } : {}),
            ...(resized && !before ? { spans: old } : {}),
            ifTaken: "refuse",
          });
          break;
        }

        case "restore": {
          const slot = slotInGrid(change.binId, grid, true);
          if (!slot.archived) {
            throw new ConflictError(`${slot.name} is not removed.`, {
              details: { binId: slot.id, reason: "not-removed" },
            });
          }
          // The undo of a removal that a check refused is refused for the same
          // reason: a count named the bin's places while it was away.
          await assertNoOpenCheck(
            tx,
            binRows.get(slot.id) as Location,
            [gridId],
            "restore",
          );
          const rect =
            change.rect === undefined ? null : checkedRect(change.rect);
          if (rect) fit(grid, rect);
          const taken = rect ? occupant(grid, rect, slot.id) : undefined;
          if (rect && taken && change.ifTaken === "refuse") {
            throw new ConflictError(
              `${binPlace(rect)} is taken now, so ${slot.name} cannot go back there. Move ${taken.name} first.`,
              {
                details: {
                  reason: "restore-taken",
                  binId: slot.id,
                  inTheWay: taken.id,
                },
              },
            );
          }
          const old = footprintOf(slot);
          await tx
            .update(locations)
            .set({ archivedAt: null })
            .where(eq(locations.id, slot.id));
          slot.archived = false;
          touch(slot.id);
          if (rect && !taken) {
            // Back on the grid at the footprint the rectangle says.
            undo.unshift({
              op: "remove",
              binId: slot.id,
              ...(rect.rowSpan !== old.rowSpan || rect.colSpan !== old.colSpan
                ? { spans: old }
                : {}),
            });
            slot.pos = { rowIdx: rect.rowIdx, colIdx: rect.colIdx };
            slot.rowSpan = rect.rowSpan;
            slot.colSpan = rect.colSpan;
            moved.add(slot.id);
          } else {
            // Off the grid, at the footprint asked for (or the one it had).
            const spans = change.spans ? checkedSpans(change.spans) : old;
            const resized =
              spans.rowSpan !== old.rowSpan || spans.colSpan !== old.colSpan;
            if (resized) await writeSpans(tx, slot, spans);
            undo.unshift({
              op: "remove",
              binId: slot.id,
              ...(resized ? { spans: old } : {}),
            });
            if (rect && taken) {
              notes.push(
                `${binPlace(rect)} is taken now, so ${slot.name} stays off the grid.`,
              );
            }
          }
          break;
        }

        case "delete": {
          const slot = slotInGrid(change.binId, grid, true);
          if (await isInUse(tx, slot.id)) {
            throw new ConflictError(
              `${slot.name} is in use now. Lift it out or remove it instead.`,
              { details: { reason: "in-use", binId: slot.id } },
            );
          }
          await tx.delete(locations).where(eq(locations.id, slot.id));
          grid.slots.delete(slot.id);
          moved.delete(slot.id);
          deleted.add(slot.id);
          break;
        }

        case "setHeight": {
          const slot = slotInGrid(change.binId);
          const height = checkedHeight(change.heightUnits);
          const bin = binRows.get(slot.id) as Location;
          const [current] = await tx
            .select({ height: locations.heightUnits })
            .from(locations)
            .where(eq(locations.id, slot.id));
          await tx
            .update(locations)
            .set({ heightUnits: height })
            .where(eq(locations.id, slot.id));
          touch(slot.id);
          undo.unshift({
            op: "setHeight",
            binId: slot.id,
            heightUnits: current?.height ?? bin.heightUnits,
          });
          break;
        }

        case "moveTo": {
          const bin = binRows.get(change.binId) as Location;
          if (!isBinRow(bin)) {
            throw new ValidationError(`${bin.name} is not a bin.`, {
              details: { binId: bin.id },
            });
          }
          if (bin.archivedAt) {
            throw new ConflictError(
              `${bin.name} is removed. Put it back first.`,
              { details: { binId: bin.id, reason: "removed" } },
            );
          }
          const fromId = bin.parentId;
          if (fromId !== gridId && change.parentId !== gridId) {
            throw new ValidationError(
              `${bin.name} is not a bin of ${gridPlace.name}.`,
              { details: { binId: bin.id, grid: gridId } },
            );
          }
          if (change.rect !== undefined && change.spans !== undefined) {
            throw new ValidationError(
              "A move names a rect or a size, not both.",
              { details: { binId: bin.id } },
            );
          }
          if (fromId === change.parentId) {
            // Moving within the grid is a placement.
            const rect =
              change.rect === undefined ? null : checkedRect(change.rect);
            const slot = slotInGrid(bin.id);
            const before = rectOfSlot(slot);
            const old = footprintOf(slot);
            if (!rect) {
              // Off the grid it stays, or it is lifted out; a size, when named, is the footprint it keeps.
              const spans = change.spans ? checkedSpans(change.spans) : old;
              const resized =
                spans.rowSpan !== old.rowSpan || spans.colSpan !== old.colSpan;
              touch(slot.id);
              if (!before && !resized) break;
              undo.unshift(
                before
                  ? { op: "place", binId: slot.id, rect: before }
                  : { op: "liftOut", binId: slot.id, spans: old },
              );
              if (before) {
                await clearInDb(slot);
                slot.pos = null;
                moved.delete(slot.id);
              }
              if (resized) await writeSpans(tx, slot, spans);
              break;
            }
            fit(grid, rect);
            const resized =
              rect.rowSpan !== old.rowSpan || rect.colSpan !== old.colSpan;
            undo.unshift(
              before
                ? { op: "place", binId: slot.id, rect: before }
                : {
                    op: "liftOut",
                    binId: slot.id,
                    ...(resized ? { spans: old } : {}),
                  },
            );
            await clearInDb(slot);
            slot.pos = { rowIdx: rect.rowIdx, colIdx: rect.colIdx };
            slot.rowSpan = rect.rowSpan;
            slot.colSpan = rect.colSpan;
            moved.add(slot.id);
            touch(slot.id);
            break;
          }
          const target =
            change.parentId === null ? null : places.get(change.parentId);
          if (change.rect !== undefined) {
            if (!target || !isBinGrid(target)) {
              throw new ValidationError(
                `${target?.name ?? "The top level"} has no grid, so ${bin.name} cannot be placed on it.`,
                { details: { binId: bin.id } },
              );
            }
            fit(grids.get(target.id) as GridModel, checkedRect(change.rect));
          }
          await assertNoOpenCheck(tx, bin, [fromId, change.parentId], "move");
          // The footprint the bin has now: the plan's when it sits on a grid of
          // this call, else the row's as the database has it.
          const source = fromId ? grids.get(fromId) : undefined;
          const sourceSlot = source?.slots.get(bin.id);
          const was: CellSize = sourceSlot
            ? footprintOf(sourceSlot)
            : await currentFootprint(tx, bin.id);
          // moveLocation refuses a target that cannot hold a box, clears the
          // bin's position and applies the arrival rule (a 1 x 1 footprint
          // arriving from a place that is not a bin grid takes 2 x 2).
          await moveLocation(tx, bin.id, change.parentId);
          const after = await requireLocation(tx, bin.id);
          const before = sourceSlot ? rectOfSlot(sourceSlot) : null;
          source?.slots.delete(bin.id);
          moved.delete(bin.id);
          const rect =
            change.rect === undefined ? null : checkedRect(change.rect);
          // A size, when named, is the footprint the bin lands with in place of
          // the arrival rule's; a rect carries its own.
          let landed: CellSize = {
            rowSpan: after.rowSpan,
            colSpan: after.colSpan,
          };
          if (rect) {
            landed = { rowSpan: rect.rowSpan, colSpan: rect.colSpan };
          } else if (change.spans) {
            landed = checkedSpans(change.spans);
            if (
              landed.rowSpan !== after.rowSpan ||
              landed.colSpan !== after.colSpan
            ) {
              await tx
                .update(locations)
                .set({ rowSpan: landed.rowSpan, colSpan: landed.colSpan })
                .where(eq(locations.id, bin.id));
            }
          }
          const model = target ? grids.get(target.id) : undefined;
          if (model) {
            model.slots.set(bin.id, {
              id: bin.id,
              name: bin.name,
              archived: false,
              bin: true,
              pos: rect ? { rowIdx: rect.rowIdx, colIdx: rect.colIdx } : null,
              rowSpan: landed.rowSpan,
              colSpan: landed.colSpan,
              dbPlaced: false,
            });
            if (rect) moved.add(bin.id);
          }
          touch(bin.id);
          // Back to where it was: on the old grid at its old rectangle (which
          // carries the footprint), else at the footprint it had, when the
          // move changed it.
          const changed =
            landed.rowSpan !== was.rowSpan || landed.colSpan !== was.colSpan;
          undo.unshift({
            op: "moveTo",
            binId: bin.id,
            parentId: fromId,
            ...(before ? { rect: before } : {}),
            ...(!before && changed ? { spans: was } : {}),
          });
          break;
        }

        default: {
          const unknown = change as { op?: unknown };
          throw new ValidationError(`Unknown change: ${String(unknown.op)}`, {
            details: { op: unknown.op },
          });
        }
      }
    }

    // The layout of every grid touched, as it will be.
    for (const model of grids.values()) assertLayout(model, moved);

    // Positions are set last, after every one that changed was cleared.
    for (const model of grids.values()) {
      for (const slot of model.slots.values()) {
        if (!moved.has(slot.id) || slot.archived) continue;
        const rect = rectOfSlot(slot);
        if (rect) {
          await writePosition(tx, slot.id, rect);
          slot.dbPlaced = true;
        }
      }
    }

    // Once more, from what the database now holds (a defence against the plan being wrong).
    for (const [id, model] of grids) {
      const fresh = await loadChildren(tx, id);
      const rects = fresh
        .filter((c) => c.archivedAt === null)
        .flatMap((c) => {
          if ((c.rowIdx === null) !== (c.colIdx === null)) {
            throw new ConflictError(PLACE_TAKEN, {
              details: { reason: "half-position", bin: c.id },
            });
          }
          const span = spanOf(c);
          return span ? [{ ...span, id: c.id, name: c.name }] : [];
        });
      const layout = layoutGrid(model.rows, model.cols, rects);
      if (layout.rejected.length > 0) {
        throw new ConflictError(PLACE_TAKEN, {
          details: {
            reason: "layout",
            bins: layout.rejected.map((r) => r.compartment.id),
          },
        });
      }
    }

    return {
      gridId,
      bins: await summaries(
        tx,
        touched.filter((id) => !deleted.has(id)),
      ),
      notes,
      undo,
    };
  });
}
