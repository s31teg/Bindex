import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { PgTransaction } from "drizzle-orm/pg-core";
import { parseCode } from "@/lib/codes";
import type { LocationKind } from "@/lib/domain";
import {
  type Cell,
  cellName,
  cellsNeedingNew,
  cellsPerUnit,
  formatPath,
  GRID_LIMITS,
  gridKind,
  isBinGrid,
  layoutGrid,
  oldSpan,
  type Span,
  spanCells,
  spanContains,
  spanFits,
  spanName,
  spansOverlap,
} from "@/lib/grid";
import { type StockState, stockState } from "@/lib/stock-state";
import {
  items,
  labelPrintJobs,
  locations,
  photos,
  publicCodes,
  stock,
  stockCheckLines,
  stockChecks,
  stockMovements,
} from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  isAppError,
  NotFoundError,
  PG_UNIQUE_VIOLATION,
  pgErrorInfo,
  translateDbError,
  ValidationError,
} from "@/server/errors";
import { allocateCode } from "./codes";
import { type CoveringCompartment, coveringCompartment } from "./hidden-cells";
import { isLowSql, minQtyInForceSql } from "./minimum";
import { sizeKey } from "./size-order";
import { moveStock } from "./stock";

export { formatPath } from "@/lib/grid";

/**
 * Locations: one tree for rooms, furniture, organiser boxes and their
 * compartments. See docs/architecture.md.
 *
 * Rules the database cannot express are enforced here: a compartment's cell and
 * span must fit its box's grid and must not overlap a sibling; only boxes have
 * grids; compartments exist only directly under a box (docs/migrations.md).
 *
 * Every mutation runs in one transaction, and a service called with a
 * transaction handle joins the caller's transaction as a savepoint.
 */

// --- Types -------------------------------------------------------------------

/** A location row plus its short code (null only for rows made outside this service). */
export type Location = typeof locations.$inferSelect & { code: string | null };

/** One step of a location's path. */
export type PathNode = {
  id: string;
  name: string;
  kind: LocationKind;
  code: string | null;
};

export type TreeNode = {
  id: string;
  parentId: string | null;
  kind: LocationKind;
  name: string;
  code: string | null;
  /** The place's notes as typed; lists show their first line beside the name. */
  notes: string | null;
  sort: number;
  archived: boolean;
  gridRows: number | null;
  gridCols: number | null;
  rowIdx: number | null;
  colIdx: number | null;
  rowSpan: number;
  colSpan: number;
  /** A bin's height in Gridfinity units of 7 mm; null when none is recorded. */
  heightUnits: number | null;
  /**
   * What a cell of this place's grid is: 1 for an organiser box (a compartment),
   * 2 for a bin grid (21 mm, half a Gridfinity unit), null when it has no
   * grid. The raw `gridRows`, `gridCols`, `rowIdx`, `colIdx`, `rowSpan` and
   * `colSpan` count cells.
   */
  cellsPerUnit: 1 | 2 | null;
  /** Distinct items with a stock row anywhere in this node's subtree. */
  itemCount: number;
  /** Sum of quantities in the subtree. */
  totalQty: number;
  /**
   * How many of those items are low or out, judged on each item's total
   * quantity in all places against its minimum in force (as Inventory judges it), not on
   * the part held inside this subtree.
   */
  lowOrOutCount: number;
  /** The "out" part of `lowOrOutCount`. */
  outCount: number;
  children: TreeNode[];
};

export type GridItem = {
  itemId: string;
  name: string;
  spec: string | null;
  /** The quantity in this place. */
  qty: number;
  /** The item's total quantity in every place. */
  totalQty: number;
  minQty: number | null;
  /** The minimum `state` is judged on: `minQty`, or for a part with none the default minimum. */
  minQtyInForce: number | null;
  /** The item's state: its total against its minimum in force, as Inventory says it. */
  state: StockState;
};

export type GridCompartment = Span & {
  id: string;
  code: string | null;
  name: string;
  items: GridItem[];
  /**
   * For a merged compartment that hid cells: what its split gives back, the
   * compartment itself first and then the cells down each column ("D3", "D4",
   * "E3-F4"). Null for a single cell and for a compartment
   * merged before cells were hidden, which has nothing to bring back.
   */
  mergedFrom: string[] | null;
};

export type BoxGrid = {
  id: string;
  name: string;
  code: string | null;
  rows: number;
  cols: number;
  /** Compartments row-major by top-left cell, each once, with its span. */
  compartments: GridCompartment[];
  /** Cells no compartment covers (a compartment was deleted). */
  uncovered: Cell[];
  /** Items stocked on the box itself rather than in a compartment. */
  items: GridItem[];
};

export type ContentRow = {
  itemId: string;
  name: string;
  spec: string | null;
  kind: "part" | "tool";
  unit: string;
  /** The quantity in this place. */
  qty: number;
  /** The item's total quantity in every place. */
  totalQty: number;
  minQty: number | null;
  /** The minimum `state` is judged on: `minQty`, or for a part with none the default minimum. */
  minQtyInForce: number | null;
  /** The item's state: its total against its minimum in force, as Inventory says it. */
  state: StockState;
  locationId: string;
  /** Path of the exact location holding this stock, root first. */
  path: PathNode[];
  pathText: string;
};

export type SearchHit = {
  id: string;
  name: string;
  kind: LocationKind;
  code: string | null;
  path: PathNode[];
  pathText: string;
  archived: boolean;
};

// --- Small helpers -----------------------------------------------------------

const NAME_MAX = 120;
const NOTES_MAX = 2000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = Record<string, unknown>;

/** Rows of a raw `db.execute()` result, whichever driver produced it. */
function rowsOf<T = Row>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

function idList(ids: readonly string[]) {
  return sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
}

export function cleanName(value: unknown): string {
  if (typeof value !== "string") {
    throw new ValidationError("A name is required");
  }
  const name = value.trim();
  if (name.length === 0) throw new ValidationError("A name is required");
  if (name.length > NAME_MAX) {
    throw new ValidationError(`A name can be at most ${NAME_MAX} characters`);
  }
  return name;
}

function cleanNotes(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const notes = value.trim();
  if (notes.length > NOTES_MAX) {
    throw new ValidationError(`Notes can be at most ${NOTES_MAX} characters`);
  }
  return notes.length === 0 ? null : notes;
}

function cleanSort(value: number | undefined): number {
  if (value === undefined) return 0;
  if (!Number.isInteger(value) || Math.abs(value) > 2_000_000_000) {
    throw new ValidationError("Sort must be a whole number");
  }
  return value;
}

function checkGrid(
  rows: unknown,
  cols: unknown,
): { rows: number; cols: number } {
  const { minRows, maxRows, minCols, maxCols } = GRID_LIMITS;
  if (
    typeof rows !== "number" ||
    !Number.isInteger(rows) ||
    rows < minRows ||
    rows > maxRows
  ) {
    throw new ValidationError(
      `A box has between ${minRows} and ${maxRows} rows`,
      { details: { rows } },
    );
  }
  if (
    typeof cols !== "number" ||
    !Number.isInteger(cols) ||
    cols < minCols ||
    cols > maxCols
  ) {
    throw new ValidationError(
      `A box has between ${minCols} and ${maxCols} columns`,
      { details: { cols } },
    );
  }
  return { rows, cols };
}

function checkRect(rect: Span): void {
  for (const [key, min] of [
    ["rowIdx", 0],
    ["colIdx", 0],
    ["rowSpan", 1],
    ["colSpan", 1],
  ] as const) {
    const value = rect[key];
    if (!Number.isInteger(value) || value < min) {
      throw new ValidationError(
        `${key} must be a whole number of at least ${min}`,
        { details: { [key]: value } },
      );
    }
  }
}

/**
 * Turns database failures into domain errors, with a message that says what to
 * do about a name clash. `name` is the name being written, when there is one.
 */
export function translateLocationError(error: unknown, name?: string): unknown {
  if (isAppError(error)) return error;
  const info = pgErrorInfo(error);
  if (info?.code === PG_UNIQUE_VIOLATION) {
    if (
      info.constraint === "locations_sibling_name_uq" ||
      info.constraint === "locations_root_name_uq"
    ) {
      return new ConflictError(
        `There is already a place called "${name ?? "that"}" here. Names must be unique within one place, ignoring upper and lower case; choose another name.`,
        {
          details: {
            constraint: info.constraint,
            ...(name === undefined ? {} : { name }),
          },
          cause: error,
        },
      );
    }
    if (info.constraint === "locations_compartment_cell_uq") {
      return new ConflictError("That cell already has a compartment", {
        details: { constraint: info.constraint },
        cause: error,
      });
    }
  }
  return translateDbError(error);
}

async function inTransaction<T>(
  db: Database,
  fn: (tx: Database) => Promise<T>,
  name?: string,
): Promise<T> {
  try {
    return await db.transaction((tx) => fn(tx));
  } catch (error) {
    throw translateLocationError(error, name);
  }
}

async function fetchLocation(
  db: Database,
  id: string,
): Promise<Location | null> {
  const [row] = await db
    .select({ location: locations, code: publicCodes.code })
    .from(locations)
    .leftJoin(publicCodes, eq(publicCodes.locationId, locations.id))
    .where(eq(locations.id, id));
  return row ? { ...row.location, code: row.code } : null;
}

export async function requireLocation(
  db: Database,
  id: string,
): Promise<Location> {
  if (!UUID_PATTERN.test(id)) {
    throw new NotFoundError("Place not found", { details: { id } });
  }
  const found = await fetchLocation(db, id);
  if (!found) throw new NotFoundError("Place not found", { details: { id } });
  return found;
}

/**
 * The exclusive side of the location-tree lock, held to the end of the
 * transaction. Stock arriving in a place, a check starting and every change of
 * the tree or a grid take this lock first, before any row lock (see
 * `lockLocationTreeShared` in stock.ts), so none of them can slip in between a
 * grid change's look at the stock and its moves.
 */
export async function lockTreeExclusive(db: Database): Promise<void> {
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtext('bindex.locations.tree'))`,
  );
}

/**
 * Locks an organiser box for a change of its compartments: the exclusive tree
 * lock first, then the box's row, so grid edits queue up in one order. Refuses
 * a place that is not a box with a grid, an archived box and a box inside an
 * archived place.
 */
async function lockBox(db: Database, boxId: string): Promise<Location> {
  if (UUID_PATTERN.test(boxId)) {
    await lockTreeExclusive(db);
    await db
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.id, boxId))
      .for("update");
  }
  return requireEditableBox(db, boxId);
}

/** The checks of `lockBox` without the locks: a box with a grid, not archived. */
async function requireEditableBox(
  db: Database,
  boxId: string,
): Promise<Location> {
  const box = await requireLocation(db, boxId);
  if (box.kind !== "box" || box.gridRows === null || box.gridCols === null) {
    throw new ValidationError(`"${box.name}" is not a box with a grid`, {
      details: { id: box.id, kind: box.kind },
    });
  }
  const archived = (await ancestorsOf(db, box.id)).find((n) => n.archived);
  if (archived) {
    throw new ConflictError(
      `${archived.name} is archived. Unarchive it before changing its compartments.`,
      { details: { id: archived.id, box: box.id, reason: "archived" } },
    );
  }
  return box;
}

/**
 * Refuses a merge or a split while an open stock check covers the box: its
 * scope is the box, a place above it or one of its compartments (a hidden one
 * too), or it has a line on one of them. A check's lines name compartments, so
 * moving stock between them under it would leave the count on the wrong cell.
 */
async function assertNoOpenCheck(
  tx: Database,
  box: Location,
  action: "merge" | "split",
): Promise<void> {
  const rows = rowsOf<{ id: string; scope_id: string; scope_name: string }>(
    await tx.execute(sql`
      with recursive up as (
        select id, parent_id from locations where id = ${box.id}
        union all
        select p.id, p.parent_id from locations p join up u on p.id = u.parent_id
      )
      select c.id, l.id as scope_id, l.name as scope_name
        from stock_checks c
        join locations l on l.id = c.scope_location_id
       where c.status = 'open'
         and (c.scope_location_id in (select id from up)
           or c.scope_location_id in (select id from locations where parent_id = ${box.id})
           or exists (
                select 1 from stock_check_lines sl
                  join locations cl on cl.id = sl.location_id
                 where sl.check_id = c.id and cl.parent_id = ${box.id}))
       order by (c.scope_location_id = ${box.id}) desc, c.started_at
       limit 1
    `),
  );
  const open = rows[0];
  if (!open) return;
  throw new ConflictError(
    `A stock check of ${open.scope_name} is open and covers ${box.name}. Finish or abandon it, then ${action}.`,
    {
      details: {
        reason: "open-check",
        checkId: open.id,
        scope: open.scope_name,
        box: box.name,
        action,
      },
    },
  );
}

export async function insertLocation(
  tx: Database,
  values: typeof locations.$inferInsert,
): Promise<Location> {
  const [row] = await tx.insert(locations).values(values).returning();
  if (!row) throw new Error("insert returned no row");
  const code = await allocateCode(tx, { locationId: row.id });
  return { ...row, code };
}

type CompartmentRow = Span & { id: string; name: string; code: string | null };

/**
 * The compartments a box shows: every active one. The cells a merge hid are
 * archived, so they are not here; `loadHiddenCompartments` reads those.
 */
async function loadCompartments(
  tx: Database,
  boxId: string,
): Promise<CompartmentRow[]> {
  const rows = await tx
    .select({
      id: locations.id,
      name: locations.name,
      rowIdx: locations.rowIdx,
      colIdx: locations.colIdx,
      rowSpan: locations.rowSpan,
      colSpan: locations.colSpan,
      code: publicCodes.code,
    })
    .from(locations)
    .leftJoin(publicCodes, eq(publicCodes.locationId, locations.id))
    .where(
      and(
        eq(locations.parentId, boxId),
        eq(locations.kind, "compartment"),
        isNull(locations.archivedAt),
      ),
    )
    .orderBy(asc(locations.rowIdx), asc(locations.colIdx));
  return rows.map((r) => ({
    ...r,
    rowIdx: r.rowIdx ?? 0,
    colIdx: r.colIdx ?? 0,
  }));
}

/** The compartments a merge hid, in map order. */
async function loadHiddenCompartments(
  tx: Database,
  boxId: string,
): Promise<CompartmentRow[]> {
  const rows = await tx
    .select({
      id: locations.id,
      name: locations.name,
      rowIdx: locations.rowIdx,
      colIdx: locations.colIdx,
      rowSpan: locations.rowSpan,
      colSpan: locations.colSpan,
      code: publicCodes.code,
    })
    .from(locations)
    .leftJoin(publicCodes, eq(publicCodes.locationId, locations.id))
    .where(
      and(
        eq(locations.parentId, boxId),
        eq(locations.kind, "compartment"),
        sql`${locations.archivedAt} is not null`,
      ),
    )
    .orderBy(asc(locations.rowIdx), asc(locations.colIdx));
  return rows.map((r) => ({
    ...r,
    rowIdx: r.rowIdx ?? 0,
    colIdx: r.colIdx ?? 0,
  }));
}

/** A hidden compartment with the time its merge hid it, as a fixed-width text that sorts. */
type StampedCell = CompartmentRow & { stamp: string };

async function loadHiddenStamped(
  db: Database,
  boxId: string,
): Promise<StampedCell[]> {
  return rowsOf<{
    id: string;
    name: string;
    code: string | null;
    row_idx: number;
    col_idx: number;
    row_span: number;
    col_span: number;
    stamp: string;
  }>(
    await db.execute(sql`
      select l.id, l.name, c.code, l.row_idx, l.col_idx, l.row_span, l.col_span,
             to_char(l.archived_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') as stamp
        from locations l
        left join public_codes c on c.location_id = l.id
       where l.parent_id = ${boxId} and l.kind = 'compartment'
         and l.archived_at is not null
       order by l.row_idx, l.col_idx
    `),
  ).map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code ?? null,
    rowIdx: Number(r.row_idx),
    colIdx: Number(r.col_idx),
    rowSpan: Number(r.row_span),
    colSpan: Number(r.col_span),
    stamp: r.stamp,
  }));
}

/** What a merged compartment's split gives back (see `GridCompartment.mergedFrom`). */
function mergedFromOf(
  compartment: Span & { name: string },
  hidden: readonly StampedCell[],
): string[] | null {
  if (compartment.rowSpan === 1 && compartment.colSpan === 1) return null;
  const inside = hidden.filter(
    (h) =>
      h.rowIdx >= compartment.rowIdx &&
      h.rowIdx < compartment.rowIdx + compartment.rowSpan &&
      h.colIdx >= compartment.colIdx &&
      h.colIdx < compartment.colIdx + compartment.colSpan,
  );
  if (inside.length === 0) return null;
  const latest = inside.reduce((m, h) => (h.stamp > m ? h.stamp : m), "");
  const layer = inside
    .filter((h) => h.stamp === latest)
    // Down each column, left to right: "D3, D4 and E3-F4".
    .sort((a, b) => a.colIdx - b.colIdx || a.rowIdx - b.rowIdx);
  return [spanName(oldSpan(compartment, layer)), ...layer.map((h) => h.name)];
}

/** "B3", "B3 and A4", "B3, A4 and B4". */
function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Why a location cannot simply be deleted. */
type Occupancy = {
  /** A stock row exists (even with quantity 0: the item is assigned here). */
  stock: boolean;
  /** Some stock row has a quantity above 0: stock is on hand. */
  onHand: boolean;
  /** Any ledger movement ever named this place; the ledger is permanent. */
  history: boolean;
  /** A stock check is scoped to it or has a line for it. */
  check: boolean;
  /** A bin in a bin grid whose label was printed: its code must keep opening it. Left out when false. */
  label?: boolean;
};

/**
 * For each of these locations that is in use, what uses it: a stock row, ledger
 * history, or a stock check. Each of them restricts deleting the location.
 * Locations nothing refers to are absent from the map.
 */
export async function occupancyOf(
  tx: Database,
  ids: readonly string[],
): Promise<Map<string, Occupancy>> {
  const result = new Map<string, Occupancy>();
  if (ids.length === 0) return result;
  const list = [...ids];
  const mark = (id: string, field: Exclude<keyof Occupancy, "onHand">) => {
    const entry = result.get(id) ?? {
      stock: false,
      onHand: false,
      history: false,
      check: false,
    };
    entry[field] = true;
    result.set(id, entry);
  };
  for (const r of await tx
    .select({
      id: stock.locationId,
      onHand: sql<boolean>`bool_or(${stock.qty} > 0)`,
    })
    .from(stock)
    .where(inArray(stock.locationId, list))
    .groupBy(stock.locationId)) {
    mark(r.id, "stock");
    if (r.onHand) {
      const entry = result.get(r.id);
      if (entry) entry.onHand = true;
    }
  }
  for (const r of await tx
    .selectDistinct({ id: stockMovements.locationId })
    .from(stockMovements)
    .where(inArray(stockMovements.locationId, list))) {
    mark(r.id, "history");
  }
  for (const r of await tx
    .selectDistinct({ id: stockChecks.scopeLocationId })
    .from(stockChecks)
    .where(inArray(stockChecks.scopeLocationId, list))) {
    mark(r.id, "check");
  }
  for (const r of await tx
    .selectDistinct({ id: stockCheckLines.locationId })
    .from(stockCheckLines)
    .where(inArray(stockCheckLines.locationId, list))) {
    mark(r.id, "check");
  }
  return result;
}

/**
 * Which of these places are bins (a box inside a place with a bin grid) with a
 * label that was printed (a job that was not cancelled). Deleting one would
 * leave the printed code opening nothing, so a bin like that is archived, never
 * deleted. Organiser boxes and every other place are not asked.
 */
async function labelledBinsOf(
  tx: Database,
  ids: readonly string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await tx
    .selectDistinct({ id: labelPrintJobs.locationId })
    .from(labelPrintJobs)
    .innerJoin(locations, eq(locations.id, labelPrintJobs.locationId))
    .where(
      and(
        inArray(labelPrintJobs.locationId, [...ids]),
        sql`${labelPrintJobs.status} <> 'cancelled'`,
        sql`${locations.kind} = 'box'`,
        sql`exists (select 1 from locations p
                     where p.id = ${locations.parentId}
                       and p.kind in ('drawer', 'shelf', 'other')
                       and p.grid_rows is not null
                       and p.grid_cols is not null)`,
      ),
    );
  return new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
}

/**
 * "holds stock", "has an item assigned to it", "has stock history", "has a
 * stock check" for one place. A stock row with quantity 0 only means an item
 * is assigned there; "holds stock" is for stock that is on hand.
 */
function describeOccupancy(o: Occupancy): string {
  const parts: string[] = [];
  if (o.onHand) parts.push("holds stock");
  else if (o.stock) parts.push("has an item assigned to it");
  if (o.history) parts.push("has stock history");
  if (o.check) parts.push("has a stock check");
  if (o.label) parts.push("has a printed label");
  return parts.join(" and ");
}

/**
 * The reasons found among several places, as a plural phrase. When every place
 * has the same reasons: "hold stock and have stock history"; when they differ,
 * all the reasons found: "hold stock, have stock history or have a stock check".
 */
function describeOccupancyKinds(all: readonly Occupancy[]): string {
  const reasons = (o: Occupancy) => {
    const parts: string[] = [];
    if (o.onHand) parts.push("hold stock");
    else if (o.stock) parts.push("have an item assigned to them");
    if (o.history) parts.push("have stock history");
    if (o.check) parts.push("have a stock check");
    if (o.label) parts.push("have a printed label");
    return parts;
  };
  const each = all.map(reasons);
  const first = each[0] ?? [];
  const same = each.every((r) => r.join("|") === first.join("|"));
  const union = [...new Set(each.flat())];
  // "hold stock, have stock history or have a stock check"
  const either =
    union.length > 1
      ? `${union.slice(0, -1).join(", ")} or ${union.at(-1)}`
      : (union[0] ?? "");
  return same ? first.join(" and ") : either;
}

/** The location and everything beneath it, with depth (root 0). */
async function subtreeOf(
  tx: Database,
  rootId: string,
  options: { skipArchived?: boolean } = {},
): Promise<{ id: string; depth: number }[]> {
  // With skipArchived, archived descendants (and everything under them) are
  // left out; the root itself is always kept.
  const visible = options.skipArchived
    ? sql`where l.archived_at is null`
    : sql``;
  const result = await tx.execute(sql`
    with recursive sub as (
      select id, 0 as depth from locations where id = ${rootId}
      union all
      select l.id, s.depth + 1 from locations l join sub s on l.parent_id = s.id
      ${visible}
    )
    select id, depth::int as depth from sub
  `);
  return rowsOf<{ id: string; depth: number }>(result).map((r) => ({
    id: r.id,
    depth: Number(r.depth),
  }));
}

/** The location and its ancestors, nearest first, with whether each is archived. */
export async function ancestorsOf(
  tx: Database,
  id: string,
): Promise<{ id: string; name: string; archived: boolean }[]> {
  const result = await tx.execute(sql`
    with recursive up as (
      select id, parent_id, name, archived_at is not null as archived, 0 as depth
        from locations where id = ${id}
      union all
      select p.id, p.parent_id, p.name, p.archived_at is not null, u.depth + 1
        from locations p join up u on p.id = u.parent_id
    )
    select id, name, archived from up order by depth
  `);
  return rowsOf<{ id: string; name: string; archived: boolean }>(result);
}

/** Paths (root first) for many locations in one query. */
export async function getPaths(
  db: Database,
  ids: readonly string[],
): Promise<Map<string, PathNode[]>> {
  const unique = [...new Set(ids)];
  const paths = new Map<string, PathNode[]>();
  if (unique.length === 0) return paths;
  const result = await db.execute(sql`
    with recursive up as (
      select l.id as leaf, l.id, l.parent_id, 0 as depth
        from locations l where l.id in (${idList(unique)})
      union all
      select u.leaf, p.id, p.parent_id, u.depth + 1
        from up u join locations p on p.id = u.parent_id
    )
    select u.leaf, l.id, l.name, l.kind, c.code
      from up u
      join locations l on l.id = u.id
      left join public_codes c on c.location_id = l.id
     order by u.leaf, u.depth desc
  `);
  for (const row of rowsOf<{
    leaf: string;
    id: string;
    name: string;
    kind: LocationKind;
    code: string | null;
  }>(result)) {
    const list = paths.get(row.leaf) ?? [];
    list.push({ id: row.id, name: row.name, kind: row.kind, code: row.code });
    paths.set(row.leaf, list);
  }
  return paths;
}

/** What a location may contain, checked before something is put under it. */
export async function assertCanContain(
  tx: Database,
  parentId: string,
  childKind: LocationKind,
): Promise<Location> {
  const parent = await requireLocation(tx, parentId);
  const chain = await ancestorsOf(tx, parentId);
  const archived = chain.find((node) => node.archived);
  if (archived) {
    throw new ConflictError(
      `"${archived.name}" is archived; unarchive it before putting anything in it`,
      { details: { id: archived.id } },
    );
  }
  if (parent.kind === "bag") {
    throw new ValidationError(
      `"${parent.name}" is a bag; it holds things, not other places`,
    );
  }
  if (parent.kind === "storage_box" && childKind === "storage_box") {
    throw new ValidationError(
      `"${parent.name}" is a storage box; another storage box does not go inside it`,
    );
  }
  if (parent.kind === "compartment") {
    throw new ValidationError(
      `"${parent.name}" is a compartment; it holds items, not other places`,
    );
  }
  const kind = gridKind(parent);
  if (kind === "bins" && childKind === "compartment") {
    // A Gridfinity grid holds boxes (its bins), places and items, never a cell.
    throw new ValidationError(
      `"${parent.name}" has a grid of bins; its bins are boxes, not compartments`,
    );
  }
  if (
    kind !== "bins" &&
    childKind !== "compartment" &&
    parent.gridRows !== null
  ) {
    throw new ValidationError(
      `"${parent.name}" is a box with a grid; its cells are compartments. Resize or merge the grid instead of adding a place to it`,
    );
  }
  return parent;
}

/**
 * The `sort` that puts a place last in a storage box: one more than the highest
 * `sort` among the box's places, archived ones included; 0 when it has none.
 * Read inside the transaction, after `assertCanContain`. It takes the box's
 * row lock first and holds it to the end of the transaction, so places made or
 * moved into the box (and `addBags`, which takes the same lock) at the same
 * moment queue up and none reads the highest `sort` another is about to take.
 */
export async function nextSortIn(
  tx: Database,
  storageBoxId: string,
): Promise<number> {
  await tx
    .select({ id: locations.id })
    .from(locations)
    .where(eq(locations.id, storageBoxId))
    .for("update");
  const [row] = await tx
    .select({ highest: sql<number | null>`max(${locations.sort})` })
    .from(locations)
    .where(eq(locations.parentId, storageBoxId));
  return row?.highest === null || row?.highest === undefined
    ? 0
    : Number(row.highest) + 1;
}

/**
 * The arrival rule. A box is one cell wide and deep (a 1 x 1 footprint) until it
 * stands on a bin grid, where a cell is half a Gridfinity unit: a box that
 * arrives there with that footprint takes one whole unit, 2 x 2 cells, off the
 * grid. Without it a box brought from a shelf would read as a 0.5 x 0.5 bin.
 */
function arrivalSpans(
  kind: LocationKind,
  parent: Pick<Location, "kind" | "gridRows" | "gridCols"> | null,
): { rowSpan: number; colSpan: number } | Record<string, never> {
  return kind === "box" && parent !== null && isBinGrid(parent)
    ? { rowSpan: 2, colSpan: 2 }
    : {};
}

function pathLabel(path: PathNode[] | undefined, fallback: string): string {
  return path && path.length > 0 ? formatPath(path) : fallback;
}

// --- Create ------------------------------------------------------------------

export type CreateLocationInput = {
  parentId?: string | null;
  kind: LocationKind;
  name: string;
  notes?: string | null;
  sort?: number;
};

/**
 * Creates a location of any kind except a compartment (compartments come from
 * `createBox` and `createCompartment`). A "box" made here has no grid: it is a
 * single bin. Allocates its short code in the same transaction.
 */
export async function createLocation(
  db: Database,
  input: CreateLocationInput,
): Promise<Location> {
  if (input.kind === "compartment") {
    throw new ValidationError(
      "Compartments are the cells of a box: create the box with createBox, or add a missing cell with createCompartment",
    );
  }
  const name = cleanName(input.name);
  const notes = cleanNotes(input.notes);
  const given = cleanSort(input.sort);
  return inTransaction(
    db,
    async (tx) => {
      const parent = input.parentId
        ? await assertCanContain(tx, input.parentId, input.kind)
        : null;
      // A place made in a storage box without a sort goes last in it.
      const sort =
        input.sort === undefined && parent?.kind === "storage_box"
          ? await nextSortIn(tx, parent.id)
          : given;
      return insertLocation(tx, {
        parentId: input.parentId ?? null,
        kind: input.kind,
        name,
        notes,
        sort,
        ...arrivalSpans(input.kind, parent),
      });
    },
    name,
  );
}

export type CreateBoxInput = {
  parentId?: string | null;
  name: string;
  rows: number;
  cols: number;
  notes?: string | null;
  sort?: number;
};

/**
 * Creates an organiser box and one compartment per cell, named "A1", "B1", ...
 * (column letter, then row), each with its own short code, in one transaction.
 * Compartments are returned row-major.
 */
export async function createBox(
  db: Database,
  input: CreateBoxInput,
): Promise<{ box: Location; compartments: Location[] }> {
  const name = cleanName(input.name);
  const { rows, cols } = checkGrid(input.rows, input.cols);
  const notes = cleanNotes(input.notes);
  const given = cleanSort(input.sort);
  return inTransaction(
    db,
    async (tx) => {
      const parent = input.parentId
        ? await assertCanContain(tx, input.parentId, "box")
        : null;
      const sort =
        input.sort === undefined && parent?.kind === "storage_box"
          ? await nextSortIn(tx, parent.id)
          : given;
      const box = await insertLocation(tx, {
        parentId: input.parentId ?? null,
        kind: "box",
        name,
        notes,
        sort,
        gridRows: rows,
        gridCols: cols,
        ...arrivalSpans("box", parent),
      });
      const compartments: Location[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          compartments.push(await insertCell(tx, box.id, r, c));
        }
      }
      return { box, compartments };
    },
    name,
  );
}

function insertCell(
  tx: Database,
  boxId: string,
  rowIdx: number,
  colIdx: number,
): Promise<Location> {
  return insertLocation(tx, {
    parentId: boxId,
    kind: "compartment",
    name: cellName(rowIdx, colIdx),
    rowIdx,
    colIdx,
  });
}

export type CreateCompartmentInput = Partial<
  Pick<Span, "rowSpan" | "colSpan">
> &
  Cell & { name?: string; notes?: string | null };

/**
 * Adds a compartment to a box where no compartment is (for example after one
 * was deleted). The span must fit the grid and overlap no sibling. Named from
 * its cells unless `name` is given.
 */
export async function createCompartment(
  db: Database,
  boxId: string,
  input: CreateCompartmentInput,
): Promise<Location> {
  const span: Span = {
    rowIdx: input.rowIdx,
    colIdx: input.colIdx,
    rowSpan: input.rowSpan ?? 1,
    colSpan: input.colSpan ?? 1,
  };
  checkRect(span);
  const notes = cleanNotes(input.notes);
  const given = input.name === undefined ? undefined : cleanName(input.name);
  const name = given ?? spanName(span);
  return inTransaction(
    db,
    async (tx) => {
      const box = await lockBox(tx, boxId);
      if (!spanFits(span, box.gridRows ?? 0, box.gridCols ?? 0)) {
        throw new ValidationError(
          `${spanName(span)} does not fit the ${box.gridRows} x ${box.gridCols} grid of "${box.name}"`,
        );
      }
      const clash = (await loadCompartments(tx, boxId)).find((c) =>
        spansOverlap(c, span),
      );
      if (clash) {
        throw new ConflictError(
          `${spanName(span)} overlaps the compartment ${clash.name}`,
          { details: { id: clash.id } },
        );
      }
      return insertLocation(tx, {
        parentId: boxId,
        kind: "compartment",
        name,
        notes,
        rowIdx: span.rowIdx,
        colIdx: span.colIdx,
        rowSpan: span.rowSpan,
        colSpan: span.colSpan,
      });
    },
    name,
  );
}

// --- Grid editing ------------------------------------------------------------

/** One part's share of a compartment: how much of an item goes to one cell. */
export type SplitPlacement = { itemId: string; cellId: string; qty: number };

/** A compartment named for the answer of a merge or a split. */
export type NamedCell = { id: string; code: string | null; name: string };

export type MergeResult = {
  /** The compartment the others were merged into (the top-left one). */
  compartment: Location;
  /** The compartments the merge hid: their codes, names and history are kept. */
  hidden: NamedCell[];
  /**
   * Exactly what takes the merge back while nothing has changed in the new
   * compartment: a split with these placements. Per part it says what the
   * top-left compartment held before (to it), what each other cell gave (to
   * that cell) and every 0 home ("lives here, empty") in the cell it was in.
   */
  undo: { split: { compartmentId: string; placements: SplitPlacement[] } };
};

export type SplitResult = {
  /** Everything the split left: the compartment itself, the cells brought back and the new ones. */
  compartments: Location[];
  /** The hidden cells the split brought back, with their old codes. */
  restored: NamedCell[];
  /** Cells that had no compartment to bring back and got a new one, with a new code. */
  created: NamedCell[];
  /** The parts that left the compartment and where they went. */
  moved: SplitPlacement[];
  /** What takes the split back: a merge of the same rectangle. */
  undo: { merge: Span };
};

/** The label stored on the stock movements of a merge or split when no actor is given. */
const SYSTEM_ACTOR = "system";

function namesOf(rows: readonly { name: string }[]): string {
  return rows.map((r) => r.name).join(", ");
}

/** A compartment's name and place, for the checks of names (hidden ones included). */
type SiblingName = {
  id: string;
  name: string;
  code: string | null;
  /** Where it sits: "B3". */
  position: string;
  /** The merged compartment that hides it, when it is hidden. */
  hiddenIn: string | null;
};

/**
 * Every compartment of a box by name, hidden ones too, because
 * `locations_sibling_name_uq` counts them. A hidden one says which merged
 * compartment it is in.
 */
async function siblingNames(
  tx: Database,
  boxId: string,
): Promise<SiblingName[]> {
  const active = await loadCompartments(tx, boxId);
  const hidden = await loadHiddenCompartments(tx, boxId);
  const plain = (c: CompartmentRow): SiblingName => ({
    id: c.id,
    name: c.name,
    code: c.code,
    position: spanName(c),
    hiddenIn: null,
  });
  return [
    ...active.map(plain),
    ...hidden.map((c) => ({
      ...plain(c),
      hiddenIn:
        active.find((a) =>
          spansOverlap(a, {
            rowIdx: c.rowIdx,
            colIdx: c.colIdx,
            rowSpan: 1,
            colSpan: 1,
          }),
        )?.name ?? null,
    })),
  ];
}

/**
 * Throws a ConflictError naming the compartment already called like one of the
 * `names` about to be written (names are unique within a box, ignoring case).
 * `siblings` are the box's compartments that will still exist, hidden ones
 * included: a hidden cell keeps its name.
 */
function assertNamesFree(
  action: string,
  names: readonly string[],
  siblings: readonly SiblingName[],
  what = "a new cell",
): void {
  for (const name of names) {
    const clash = siblings.find(
      (c) => c.name.toLowerCase() === name.toLowerCase(),
    );
    if (!clash) continue;
    const details = {
      name,
      compartmentId: clash.id,
      constraint: "locations_sibling_name_uq",
      reason: clash.hiddenIn ? "name-hidden" : "name",
      position: clash.position,
      hiddenIn: clash.hiddenIn,
    };
    if (clash.hiddenIn) {
      throw new ConflictError(
        `${action}: ${clash.position}, hidden in ${clash.hiddenIn}, is called ${name}. Rename it first.`,
        { details },
      );
    }
    throw new ConflictError(
      `${action}: ${what} would be called "${name}", but the compartment "${clash.name}"${clash.code ? ` (${clash.code})` : ""} already has that name. Rename it first`,
      { details },
    );
  }
}

/**
 * A merge's layer is stamped with the database's `now()`, which is fixed when
 * the transaction begins, before the tree lock. A merge that began before
 * another merge of the same box committed would stamp its layer older than
 * that merge's, and a split would then take the wrong one as the latest. After
 * the lock, so with every earlier merge of the box committed, refuse such a
 * merge whole: nothing is changed and trying again stamps a later time.
 */
async function assertLayerClockAhead(
  tx: Database,
  box: Location,
): Promise<void> {
  const [row] = rowsOf<{ ahead: boolean }>(
    await tx.execute(sql`
      select now() > coalesce(max(archived_at), '-infinity'::timestamptz) as ahead
        from locations
       where parent_id = ${box.id} and kind = 'compartment'
    `),
  );
  if (row && row.ahead === false) {
    throw new ConflictError(
      `Another change to ${box.name} was saved at the same moment. Try again.`,
      { details: { box: box.id, reason: "clock" } },
    );
  }
}

type StockRow = { itemId: string; locationId: string; qty: number };

/**
 * Merges the cells of a rectangle into one compartment. The rectangle must lie
 * inside the grid and be exactly covered by existing compartments. The top-left
 * one survives: it takes the rectangle's span and its range for a name (a name
 * the owner typed is kept). The others are hidden, not deleted: they keep their
 * codes, names and history, are marked archived at the database's `now()` (the
 * time of this merge's stock movements, which is how a split finds the cells
 * one merge hid) and no longer hold stock. What they held moves into the
 * survivor with ledger moves, whole, so a part held in two of them is one row
 * there. A merged compartment inside the rectangle is hidden with its span and
 * its own hidden cells stay hidden.
 *
 * Returns what the merge did and `undo`, which a split applies to put every
 * part back in the cell it came from (see `MergeResult`). Refused while an
 * open stock check covers the box.
 */
export async function mergeCompartments(
  db: Database,
  boxId: string,
  rect: Span,
  actor: string = SYSTEM_ACTOR,
): Promise<MergeResult> {
  checkRect(rect);
  const rangeName = spanName(rect);
  return inTransaction(
    db,
    async (tx) => {
      const box = await lockBox(tx, boxId);
      await assertNoOpenCheck(tx, box, "merge");
      await assertLayerClockAhead(tx, box);
      if (rect.rowSpan * rect.colSpan < 2) {
        throw new ValidationError("Choose at least two cells to merge");
      }
      if (!spanFits(rect, box.gridRows ?? 0, box.gridCols ?? 0)) {
        throw new ValidationError(
          `${rangeName} does not fit the ${box.gridRows} x ${box.gridCols} grid of "${box.name}"`,
        );
      }
      const touched = (await loadCompartments(tx, boxId)).filter((c) =>
        spansOverlap(c, rect),
      );

      const straddling = touched.filter((c) => !spanContains(rect, c));
      if (straddling.length > 0) {
        throw new ConflictError(
          `${namesOf(straddling)} reaches outside ${rangeName}. Include all of it in the selection, or split it first`,
          {
            details: {
              reason: "straddles",
              range: rangeName,
              compartments: straddling.map((c) => c.id),
              names: straddling.map((c) => c.name),
            },
          },
        );
      }

      const covered = new Set<string>();
      for (const c of touched) {
        for (const cell of spanCells(c)) {
          covered.add(`${cell.rowIdx}:${cell.colIdx}`);
        }
      }
      const missing = spanCells(rect).filter(
        (cell) => !covered.has(`${cell.rowIdx}:${cell.colIdx}`),
      );
      if (missing.length > 0) {
        throw new ConflictError(
          `${rangeName} has no compartment at ${missing
            .map((m) => cellName(m.rowIdx, m.colIdx))
            .join(", ")}. Add the missing cells first`,
          {
            details: {
              reason: "uncovered",
              range: rangeName,
              cells: missing,
              names: missing.map((m) => cellName(m.rowIdx, m.colIdx)),
            },
          },
        );
      }

      const top = touched.find(
        (c) => c.rowIdx === rect.rowIdx && c.colIdx === rect.colIdx,
      );
      if (!top) throw new Error("exact cover without a top-left cell");
      const others = touched.filter((c) => c.id !== top.id);
      if (others.length === 0) {
        // The rectangle is one compartment already (merged a moment ago, say):
        // there is nothing to merge, and an Undo of nothing would only confuse.
        throw new ValidationError(
          `${rangeName} is one compartment already. Choose two or more compartments to merge`,
          { details: { reason: "one-compartment", range: rangeName } },
        );
      }

      // The survivor is named by the range, unless the owner gave it a name.
      const newName = top.name === spanName(top) ? rangeName : top.name;
      if (newName !== top.name) {
        assertNamesFree(
          `Cannot merge ${rangeName}`,
          [newName],
          (await siblingNames(tx, boxId)).filter((c) => c.id !== top.id),
          "the merged compartment",
        );
      }

      // Lock every stock row of the rectangle's compartments, in (place, item)
      // order, before reading them: nothing can change a quantity between the
      // read and the moves, and two grid changes cannot wait on each other.
      const rows: StockRow[] = await tx
        .select({
          itemId: stock.itemId,
          locationId: stock.locationId,
          qty: stock.qty,
        })
        .from(stock)
        .where(
          inArray(
            stock.locationId,
            touched.map((c) => c.id),
          ),
        )
        .orderBy(asc(stock.locationId), asc(stock.itemId))
        .for("update");

      const itemIds = [...new Set(rows.map((r) => r.itemId))].sort();
      const placements: SplitPlacement[] = [];
      for (const itemId of itemIds) {
        const held = new Map(
          rows
            .filter((r) => r.itemId === itemId)
            .map((r) => [r.locationId, r.qty]),
        );
        // What the survivor held (to it), then what each other cell gave.
        for (const c of [top, ...others]) {
          const qty = held.get(c.id);
          if (qty !== undefined) placements.push({ itemId, cellId: c.id, qty });
        }
      }

      for (const p of placements) {
        if (p.cellId === top.id) continue;
        if (p.qty > 0) {
          await moveStock(
            tx,
            {
              itemId: p.itemId,
              fromLocationId: p.cellId,
              toLocationId: top.id,
              quantity: p.qty,
              removeEmptySource: true,
              note: `Merged into ${rangeName}`,
            },
            actor,
          );
        } else {
          // "Lives here, empty": the home moves with the part, as a 0 row.
          await tx
            .delete(stock)
            .where(
              and(
                eq(stock.itemId, p.itemId),
                eq(stock.locationId, p.cellId),
                eq(stock.qty, 0),
              ),
            );
        }
      }
      for (const itemId of itemIds) {
        await tx
          .insert(stock)
          .values({ itemId, locationId: top.id, qty: 0 })
          .onConflictDoNothing();
      }

      // Hide last. `now()` is the transaction's time, the same as the
      // `created_at` of the movements above.
      if (others.length > 0) {
        await tx
          .update(locations)
          .set({ archivedAt: sql`now()` })
          .where(
            inArray(
              locations.id,
              others.map((c) => c.id),
            ),
          );
      }
      await tx
        .update(locations)
        .set({
          rowIdx: rect.rowIdx,
          colIdx: rect.colIdx,
          rowSpan: rect.rowSpan,
          colSpan: rect.colSpan,
          name: newName,
        })
        .where(eq(locations.id, top.id));
      return {
        compartment: await requireLocation(tx, top.id),
        hidden: others.map((c) => ({ id: c.id, code: c.code, name: c.name })),
        undo: { split: { compartmentId: top.id, placements } },
      };
    },
    rangeName,
  );
}

/** The cells one merge hid inside a rectangle: the latest layer. */
type Layer = { ts: string | null; cells: CompartmentRow[] };

/**
 * The compartments the latest merge inside `rect` hid: the hidden ones whose
 * top-left cell lies in the rectangle and whose `archived_at` is the latest
 * there. One merge hides its cells at one time, so they share it; older merges
 * (the cells a merged compartment hid before it was merged again) are older.
 * `ts` is the time as the database writes it, so comparing it loses nothing to
 * a JavaScript date's milliseconds. With no layer, the compartment was merged
 * before hiding existed and has none.
 */
async function loadLayer(
  tx: Database,
  boxId: string,
  rect: Span,
): Promise<Layer> {
  const rows = rowsOf<{
    id: string;
    name: string;
    code: string | null;
    row_idx: number;
    col_idx: number;
    row_span: number;
    col_span: number;
    ts: string;
  }>(
    await tx.execute(sql`
      with inside as (
        select l.id, l.name, l.row_idx, l.col_idx, l.row_span, l.col_span, l.archived_at
          from locations l
         where l.parent_id = ${boxId} and l.kind = 'compartment'
           and l.archived_at is not null
           and l.row_idx >= ${rect.rowIdx} and l.row_idx < ${rect.rowIdx + rect.rowSpan}
           and l.col_idx >= ${rect.colIdx} and l.col_idx < ${rect.colIdx + rect.colSpan}
      )
      select i.id, i.name, c.code, i.row_idx, i.col_idx, i.row_span, i.col_span,
             i.archived_at::text as ts
        from inside i
        left join public_codes c on c.location_id = i.id
       where i.archived_at = (select max(archived_at) from inside)
       order by i.row_idx, i.col_idx
    `),
  );
  return {
    ts: rows[0]?.ts ?? null,
    cells: rows.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code ?? null,
      rowIdx: Number(r.row_idx),
      colIdx: Number(r.col_idx),
      rowSpan: Number(r.row_span),
      colSpan: Number(r.col_span),
    })),
  };
}

/** Where one part goes on a split: the suggestion, and "as before" when it applies. */
export type PartPlan = {
  itemId: string;
  /** What the compartment holds of it now. */
  qty: number;
  /** The one cell that gets the whole part when it is not divided: where most of it came from. */
  cellId: string;
  /**
   * When the part came from two or more cells and has not changed since the
   * merge: each cell and what it held then, so it can go back as it was.
   */
  asBefore: { cellId: string; qty: number }[] | null;
};

/**
 * Where each part goes when a compartment is split, from the ledger of the
 * merge that made it: `ts` is that merge's time, `cells` are the cells it hid
 * (the top-left compartment `topId` counts with what it held before). A part
 * that came from several cells and still holds what the merge left it "goes
 * back as before"; otherwise the cell that gave the most of it gets it, and a
 * part nothing moved (kept at 0, put in after the merge) goes to the top-left
 * cell. A hand move made before the merge is not a merge move: only movements
 * written at the merge's own time with its note count.
 */
async function planParts(
  tx: Database,
  topId: string,
  ts: string | null,
  cells: readonly { id: string }[],
  parts: readonly { itemId: string; qty: number }[],
): Promise<PartPlan[]> {
  if (parts.length === 0) return [];
  const legs = ts
    ? await tx
        .select({
          id: stockMovements.id,
          itemId: stockMovements.itemId,
          locationId: stockMovements.locationId,
          delta: stockMovements.delta,
        })
        .from(stockMovements)
        .where(
          and(
            inArray(
              stockMovements.itemId,
              parts.map((p) => p.itemId),
            ),
            sql`${stockMovements.createdAt} = ${ts}::timestamptz`,
            eq(stockMovements.reason, "move"),
            sql`${stockMovements.note} like 'Merged into %'`,
            inArray(stockMovements.locationId, [
              topId,
              ...cells.map((c) => c.id),
            ]),
          ),
        )
    : [];
  const plans: PartPlan[] = [];
  for (const part of parts) {
    const mine = legs.filter((l) => l.itemId === part.itemId);
    const into = mine.filter((l) => l.locationId === topId && l.delta > 0);
    if (into.length === 0) {
      plans.push({
        itemId: part.itemId,
        qty: part.qty,
        cellId: topId,
        asBefore: null,
      });
      continue;
    }
    const lastIn = Math.max(...into.map((l) => l.id));
    const [after] = await tx
      .select({
        total:
          sql<number>`coalesce(sum(${stockMovements.delta}), 0)::bigint`.mapWith(
            Number,
          ),
      })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.itemId, part.itemId),
          eq(stockMovements.locationId, topId),
          sql`${stockMovements.id} <= ${lastIn}`,
        ),
      );
    const balance = after?.total ?? 0;
    const gave = into.reduce((sum, l) => sum + l.delta, 0);
    const before = balance - gave;
    // The top-left cell first, then the others in map order.
    const sources = [
      { cellId: topId, qty: before },
      ...cells.map((c) => ({
        cellId: c.id,
        qty: -mine
          .filter((l) => l.locationId === c.id && l.delta < 0)
          .reduce((sum, l) => sum + l.delta, 0),
      })),
    ].filter((s) => s.qty > 0);
    const most = sources.reduce<{ cellId: string; qty: number } | null>(
      (best, s) => (best === null || s.qty > best.qty ? s : best),
      null,
    );
    plans.push({
      itemId: part.itemId,
      qty: part.qty,
      cellId: most?.cellId ?? topId,
      asBefore:
        part.qty === balance && sources.length >= 2
          ? sources.map((s) => ({ cellId: s.cellId, qty: s.qty }))
          : null,
    });
  }
  return plans;
}

/** Everything a split would do, read without changing anything. */
export type SplitPlan = {
  compartment: {
    id: string;
    name: string;
    rowIdx: number;
    colIdx: number;
    rowSpan: number;
    colSpan: number;
  };
  /**
   * The cells the split brings back that a part can go to: the compartment
   * itself first (at the span it goes back to), then the hidden cells it
   * restores, in map order.
   */
  cells: (Span & { id: string; code: string | null; name: string })[];
  /** Cells that get a new compartment and a new code. */
  newCells: string[];
  /** Where each part goes by default. */
  parts: PartPlan[];
};

/** What a split of this compartment would do and where each part would go by default. */
export async function getSplitPlan(
  db: Database,
  compartmentId: string,
): Promise<SplitPlan> {
  const comp = await requireLocation(db, compartmentId);
  if (comp.kind !== "compartment" || !comp.parentId) {
    throw new ValidationError(`"${comp.name}" is not a compartment`);
  }
  const rect: Span = {
    rowIdx: comp.rowIdx ?? 0,
    colIdx: comp.colIdx ?? 0,
    rowSpan: comp.rowSpan,
    colSpan: comp.colSpan,
  };
  const layer = await loadLayer(db, comp.parentId, rect);
  const kept =
    layer.cells.length > 0 ? oldSpan(rect, layer.cells) : singleCell(rect);
  const fresh = cellsNeedingNew(rect, kept, layer.cells);
  const parts = await db
    .select({ itemId: stock.itemId, qty: stock.qty })
    .from(stock)
    .where(eq(stock.locationId, comp.id))
    .orderBy(asc(stock.itemId));
  return {
    compartment: { id: comp.id, name: comp.name, ...rect },
    cells: [
      {
        ...kept,
        id: comp.id,
        code: comp.code,
        name: keptName(comp, kept),
      },
      ...layer.cells,
    ],
    newCells: fresh.map((c) => cellName(c.rowIdx, c.colIdx)),
    parts:
      layer.cells.length === 0
        ? parts.map((p) => ({
            itemId: p.itemId,
            qty: p.qty,
            cellId: comp.id,
            asBefore: null,
          }))
        : await planParts(db, comp.id, layer.ts, layer.cells, parts),
  };
}

function singleCell(rect: Span): Span {
  return { rowIdx: rect.rowIdx, colIdx: rect.colIdx, rowSpan: 1, colSpan: 1 };
}

/** A compartment's name once it goes back to `span`: the range, unless the owner typed a name. */
function keptName(comp: Location, span: Span): string {
  const current: Span = {
    rowIdx: comp.rowIdx ?? 0,
    colIdx: comp.colIdx ?? 0,
    rowSpan: comp.rowSpan,
    colSpan: comp.colSpan,
  };
  return comp.name === spanName(current) ? spanName(span) : comp.name;
}

/**
 * Checks the placements of a split against what the compartment holds: every
 * part in it is placed once per cell, in whole numbers of 0 or more, in cells
 * the split brings back, and each part's quantities add up to what the
 * compartment holds of it. Anything else means the compartment changed since
 * the placements were made, or they were never right.
 */
function checkPlacements(
  comp: Pick<Location, "name">,
  held: ReadonlyMap<string, number>,
  names: ReadonlyMap<string, string>,
  placements: readonly SplitPlacement[],
  allowed: ReadonlySet<string>,
): void {
  const fail = (itemId: string, why: string): never => {
    throw new ValidationError(
      `The placements do not match what ${comp.name} holds: ${names.get(itemId) ?? itemId} ${why}`,
      {
        details: {
          reason: "placements",
          itemId,
          itemName: names.get(itemId) ?? null,
          compartment: comp.name,
        },
      },
    );
  };
  const seen = new Set<string>();
  const sums = new Map<string, number>();
  for (const p of placements) {
    if (!Number.isSafeInteger(p.qty) || p.qty < 0) {
      fail(p.itemId, "has a quantity that is not a whole number of 0 or more");
    }
    if (!held.has(p.itemId)) fail(p.itemId, "is not in it");
    if (!allowed.has(p.cellId)) {
      fail(p.itemId, "is placed in a cell this split does not bring back");
    }
    const key = `${p.itemId}:${p.cellId}`;
    if (seen.has(key)) fail(p.itemId, "is placed twice in one cell");
    seen.add(key);
    sums.set(p.itemId, (sums.get(p.itemId) ?? 0) + p.qty);
  }
  for (const [itemId, qty] of held) {
    if (!sums.has(itemId)) fail(itemId, "is not placed");
    if (sums.get(itemId) !== qty) {
      fail(
        itemId,
        `holds ${qty}, but the placements add up to ${sums.get(itemId)}`,
      );
    }
  }
}

/**
 * Splits a merged compartment. It goes back to the span it had before the
 * latest merge that made it (see `oldSpan`), and the cells that merge hid are
 * unhidden at their own spans, with their own codes and names; any cell no
 * compartment covers after that gets a new compartment with a new code. A
 * compartment merged before cells were hidden has none to bring back: it
 * becomes its top-left cell and the others are new, as it always did.
 *
 * What the compartment holds goes to the cells the split brings back. With
 * `placements` (the sheet's choices, or an Undo's) each part goes where they
 * say; they are checked against what it holds now and refused when they do not
 * add up. Without them each part goes whole to the cell it mostly came from
 * (`planParts`). Cells are unhidden first, so a part can go into one of them.
 * Refused while an open stock check covers the box.
 */
export async function splitCompartment(
  db: Database,
  compartmentId: string,
  options: { placements?: readonly SplitPlacement[]; actor?: string } = {},
): Promise<SplitResult> {
  const actor = options.actor ?? SYSTEM_ACTOR;
  return inTransaction(db, async (tx) => {
    const first = await requireLocation(tx, compartmentId);
    if (first.kind !== "compartment" || !first.parentId) {
      throw new ValidationError(`"${first.name}" is not a compartment`);
    }
    const box = await lockBox(tx, first.parentId);
    const comp = await requireLocation(tx, compartmentId);
    if (comp.archivedAt) {
      const covering = await coveringCompartment(tx, comp);
      throw new ConflictError(
        covering
          ? `${comp.name} is part of ${covering.name}. Split ${covering.name} to bring it back.`
          : `${comp.name} is hidden`,
        { details: { reason: "hidden", mergedInto: covering } },
      );
    }
    if (comp.rowSpan === 1 && comp.colSpan === 1) {
      throw new ValidationError(
        `${comp.name} is a single cell; nothing to split`,
      );
    }
    await assertNoOpenCheck(tx, box, "split");
    const rect: Span = {
      rowIdx: comp.rowIdx ?? 0,
      colIdx: comp.colIdx ?? 0,
      rowSpan: comp.rowSpan,
      colSpan: comp.colSpan,
    };
    const rangeName = spanName(rect);
    const layer = await loadLayer(tx, box.id, rect);
    const kept =
      layer.cells.length > 0 ? oldSpan(rect, layer.cells) : singleCell(rect);
    const fresh = cellsNeedingNew(rect, kept, layer.cells);
    const newName = keptName(comp, kept);

    // The names this will write must be free among the box's other compartments.
    assertNamesFree(
      `Cannot split "${comp.name}"`,
      [
        ...(newName === comp.name ? [] : [newName]),
        ...fresh.map((cell) => cellName(cell.rowIdx, cell.colIdx)),
      ],
      (await siblingNames(tx, box.id)).filter((c) => c.id !== comp.id),
    );

    // What the compartment holds, locked before it is read.
    const held = await tx
      .select({ itemId: stock.itemId, qty: stock.qty })
      .from(stock)
      .where(eq(stock.locationId, comp.id))
      .orderBy(asc(stock.itemId))
      .for("update");
    const heldBy = new Map(held.map((h) => [h.itemId, h.qty]));

    let placements: readonly SplitPlacement[];
    if (options.placements) {
      const names = new Map<string, string>();
      if (held.length > 0) {
        for (const row of await tx
          .select({ id: items.id, name: items.name, spec: items.spec })
          .from(items)
          .where(
            inArray(
              items.id,
              held.map((h) => h.itemId),
            ),
          )) {
          names.set(row.id, row.spec ? `${row.name} ${row.spec}` : row.name);
        }
      }
      checkPlacements(
        comp,
        heldBy,
        names,
        options.placements,
        new Set([comp.id, ...layer.cells.map((c) => c.id)]),
      );
      placements = options.placements;
    } else {
      placements = (
        layer.cells.length === 0
          ? held.map((h) => ({ itemId: h.itemId, cellId: comp.id, qty: h.qty }))
          : (await planParts(tx, comp.id, layer.ts, layer.cells, held)).map(
              (p) => ({ itemId: p.itemId, cellId: p.cellId, qty: p.qty }),
            )
      ) satisfies SplitPlacement[];
    }

    // Unhide first, so a part can go into a cell that was hidden.
    if (layer.cells.length > 0) {
      await tx
        .update(locations)
        .set({ archivedAt: null })
        .where(
          inArray(
            locations.id,
            layer.cells.map((c) => c.id),
          ),
        );
    }
    await tx
      .update(locations)
      .set({ rowSpan: kept.rowSpan, colSpan: kept.colSpan, name: newName })
      .where(eq(locations.id, comp.id));
    const created: Location[] = [];
    for (const cell of fresh) {
      created.push(await insertCell(tx, box.id, cell.rowIdx, cell.colIdx));
    }

    // The parts: moves out of the compartment, then the 0 homes, then the
    // compartment's own row goes when no placement names it.
    for (const p of placements) {
      if (p.cellId === comp.id || p.qty === 0) continue;
      await moveStock(
        tx,
        {
          itemId: p.itemId,
          fromLocationId: comp.id,
          toLocationId: p.cellId,
          quantity: p.qty,
          note: `Split from ${rangeName}`,
        },
        actor,
      );
    }
    for (const p of placements) {
      if (p.cellId === comp.id || p.qty !== 0) continue;
      await tx
        .insert(stock)
        .values({ itemId: p.itemId, locationId: p.cellId, qty: 0 })
        .onConflictDoNothing();
    }
    for (const h of held) {
      if (
        placements.some((p) => p.itemId === h.itemId && p.cellId === comp.id)
      ) {
        continue;
      }
      await tx
        .delete(stock)
        .where(
          and(
            eq(stock.itemId, h.itemId),
            eq(stock.locationId, comp.id),
            eq(stock.qty, 0),
          ),
        );
    }

    const restoredRows = await Promise.all(
      layer.cells.map((c) => requireLocation(tx, c.id)),
    );
    const everything = [
      await requireLocation(tx, comp.id),
      ...restoredRows,
      ...created,
    ].sort(
      (a, b) =>
        (a.rowIdx ?? 0) - (b.rowIdx ?? 0) || (a.colIdx ?? 0) - (b.colIdx ?? 0),
    );
    return {
      compartments: everything,
      restored: layer.cells.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
      })),
      created: created.map((c) => ({ id: c.id, code: c.code, name: c.name })),
      moved: placements.filter((p) => p.cellId !== comp.id && p.qty > 0),
      undo: { merge: rect },
    };
  });
}

/** What a resize would do to a box (nothing is written by reading it). */
export type ResizePlan = {
  rows: number;
  cols: number;
  /** The compartments past the new edge, in the order the map reads them. */
  removes: {
    id: string;
    name: string;
    code: string | null;
    /** How many cells a merge hid inside it; they go with it. */
    hiddenCells: number;
  }[];
  /** How many empty compartments a grow would add. */
  adds: number;
};

type ResizeAssessment = {
  /** The visible compartments past the new edge. */
  outside: CompartmentRow[];
  /** The cells a merge hid inside them. */
  hiddenOutside: CompartmentRow[];
  /** The cells a grow would give a compartment. */
  added: Cell[];
};

/**
 * What a resize of `box` to `rows` x `cols` would remove and add, after every
 * check that can refuse it: a merged compartment across the new edge, a
 * compartment past the edge with a stock row, ledger history or a stock check,
 * and a new cell whose name is taken. `resizeBox` and `getResizePlan` both
 * decide here, so they refuse in the same words. Writes nothing.
 */
async function assessResize(
  tx: Database,
  box: Location,
  rows: number,
  cols: number,
): Promise<ResizeAssessment> {
  const oldRows = box.gridRows ?? 0;
  const oldCols = box.gridCols ?? 0;
  const existing = await loadCompartments(tx, box.id);
  // The cells a merge hid lie inside the compartment that covers them, so
  // they go past the new edge exactly when it does. They count with it: a
  // merged compartment is removed only when none of them was ever used.
  const hidden = await loadHiddenCompartments(tx, box.id);
  const hiddenOutside = hidden.filter(
    (c) => c.rowIdx >= rows || c.colIdx >= cols,
  );
  const outside = existing.filter((c) => c.rowIdx >= rows || c.colIdx >= cols);
  const straddling = existing.filter(
    (c) => !outside.includes(c) && !spanFits(c, rows, cols),
  );
  if (straddling.length > 0) {
    throw new ConflictError(
      `Cannot shrink "${box.name}" to ${rows} x ${cols}: ${namesOf(straddling)} is merged across the new edge. Split it first`,
      { details: { compartments: straddling.map((c) => c.id) } },
    );
  }
  const occupancy = await occupancyOf(
    tx,
    [...outside, ...hiddenOutside].map((c) => c.id),
  );
  const blocking = [...outside, ...hiddenOutside].filter((c) =>
    occupancy.has(c.id),
  );
  if (blocking.length > 0) {
    throw new ConflictError(
      `Cannot shrink "${box.name}" to ${rows} x ${cols}: ${blocking
        .map(
          (c) =>
            `${c.name} ${describeOccupancy(occupancy.get(c.id) as Occupancy)}`,
        )
        .join(
          ", ",
        )}. Move the stock out first; a cell with stock history cannot be removed`,
      {
        details: {
          compartments: blocking.map((c) => ({
            id: c.id,
            name: c.name,
            code: c.code,
            ...occupancy.get(c.id),
          })),
        },
      },
    );
  }
  // Cells added by growing are named from their position; refuse up front,
  // naming the compartment, when a kept one has been renamed to that name.
  const keptCells = existing.filter((c) => !outside.includes(c));
  const goingIds = new Set([...outside, ...hiddenOutside].map((c) => c.id));
  const added = layoutGrid(rows, cols, keptCells).uncovered.filter(
    (cell) => cell.rowIdx >= oldRows || cell.colIdx >= oldCols,
  );
  assertNamesFree(
    `Cannot resize "${box.name}" to ${rows} x ${cols}`,
    added.map((cell) => cellName(cell.rowIdx, cell.colIdx)),
    (await siblingNames(tx, box.id)).filter((c) => !goingIds.has(c.id)),
  );
  return { outside, hiddenOutside, added };
}

/** Refuses when the compartments to remove are not exactly the ones the owner was shown. */
function assertShown(
  box: Location,
  removing: readonly { id: string }[],
  shown: readonly string[] | undefined,
): void {
  if (shown === undefined) return;
  const now = new Set(removing.map((c) => c.id));
  const then = new Set(shown);
  if (now.size === then.size && [...now].every((id) => then.has(id))) return;
  throw new ConflictError(
    `${box.name} changed since this was shown. Close this and press Resize grid again.`,
    { details: { reason: "resize-changed" } },
  );
}

/**
 * What changing a box's grid to `rows` x `cols` would remove and add, without
 * doing it: the compartments past the new edge in map order (with how many
 * hidden cells each carries) and how many empty ones a grow would add. It
 * refuses what `resizeBox` refuses, in the same words, and writes nothing.
 */
export async function getResizePlan(
  db: Database,
  boxId: string,
  size: { rows: number; cols: number },
): Promise<ResizePlan> {
  const { rows, cols } = checkGrid(size.rows, size.cols);
  // One transaction, so the reads agree with each other; nothing is written.
  return inTransaction(db, async (tx) => {
    const box = await requireEditableBox(tx, boxId);
    if (rows === box.gridRows && cols === box.gridCols) {
      return { rows, cols, removes: [], adds: 0 };
    }
    const { outside, hiddenOutside, added } = await assessResize(
      tx,
      box,
      rows,
      cols,
    );
    return {
      rows,
      cols,
      removes: outside.map((c) => ({
        id: c.id,
        name: c.name,
        code: c.code,
        hiddenCells: hiddenOutside.filter((h) => spansOverlap(c, h)).length,
      })),
      adds: added.length,
    };
  });
}

/**
 * Changes a box's grid. Growing adds compartments for the new cells. Shrinking
 * removes the compartments past the new edge, but only when none of them has a
 * stock row, ledger history or a stock check and no merged compartment
 * straddles the edge. With `expectRemoved` (the ids the owner was shown by
 * `getResizePlan`) it also refuses, changing nothing, when the compartments
 * that would be removed are not exactly those.
 */
export async function resizeBox(
  db: Database,
  boxId: string,
  size: { rows: number; cols: number },
  options: { expectRemoved?: readonly string[] } = {},
): Promise<{
  box: Location;
  added: Location[];
  removed: { id: string; name: string; code: string | null }[];
  /** The size the box had just before, read under its lock: what an Undo of a grow goes back to. */
  before: { rows: number; cols: number };
}> {
  const { rows, cols } = checkGrid(size.rows, size.cols);
  return inTransaction(db, async (tx) => {
    const box = await lockBox(tx, boxId);
    // A box that passed lockBox has a grid; the 0 is only for the types.
    const before = { rows: box.gridRows ?? 0, cols: box.gridCols ?? 0 };
    if (rows === box.gridRows && cols === box.gridCols) {
      assertShown(box, [], options.expectRemoved);
      return { box, added: [], removed: [], before };
    }

    const { outside, hiddenOutside, added } = await assessResize(
      tx,
      box,
      rows,
      cols,
    );
    assertShown(box, outside, options.expectRemoved);
    const goingIds = [...outside, ...hiddenOutside].map((c) => c.id);
    if (goingIds.length > 0) {
      await tx.delete(locations).where(inArray(locations.id, goingIds));
    }
    await tx
      .update(locations)
      .set({ gridRows: rows, gridCols: cols })
      .where(eq(locations.id, boxId));

    const made: Location[] = [];
    for (const cell of added) {
      made.push(await insertCell(tx, boxId, cell.rowIdx, cell.colIdx));
    }
    return {
      box: await requireLocation(tx, boxId),
      added: made,
      removed: outside.map((c) => ({ id: c.id, name: c.name, code: c.code })),
      before,
    };
  });
}

// --- Update, move, archive, delete -------------------------------------------

export type UpdateLocationInput = {
  name?: string;
  /** null clears the notes. */
  notes?: string | null;
  sort?: number;
};

/** Renames a location, edits its notes or changes its sort order. */
export async function updateLocation(
  db: Database,
  id: string,
  input: UpdateLocationInput,
): Promise<Location> {
  const patch: Partial<typeof locations.$inferInsert> = {};
  if (input.name !== undefined) patch.name = cleanName(input.name);
  if (input.notes !== undefined) patch.notes = cleanNotes(input.notes);
  if (input.sort !== undefined) patch.sort = cleanSort(input.sort);
  return inTransaction(
    db,
    async (tx) => {
      const loc = await requireLocation(tx, id);
      if (
        patch.name !== undefined &&
        loc.kind === "compartment" &&
        loc.parentId
      ) {
        // A hidden cell keeps its name, and names are unique in a box: say which
        // hidden cell has it, since it is not on the map.
        const wanted = patch.name.toLowerCase();
        const clash = (await siblingNames(tx, loc.parentId)).find(
          (c) =>
            c.id !== id &&
            c.hiddenIn !== null &&
            c.name.toLowerCase() === wanted,
        );
        if (clash) {
          throw new ConflictError(
            `${patch.name} is already the name of ${clash.position}, hidden in ${clash.hiddenIn}. Choose another name.`,
            {
              details: {
                reason: "name-hidden",
                position: clash.position,
                hiddenIn: clash.hiddenIn,
                constraint: "locations_sibling_name_uq",
              },
            },
          );
        }
      }
      if (Object.keys(patch).length > 0) {
        await tx.update(locations).set(patch).where(eq(locations.id, id));
      }
      return requireLocation(tx, id);
    },
    patch.name,
  );
}

/**
 * Moves a location under another (null for the top level). A location cannot
 * move under itself or its descendants, and a compartment cannot leave its box.
 */
export async function moveLocation(
  db: Database,
  id: string,
  newParentId: string | null,
): Promise<Location> {
  return inTransaction(db, async (tx) => {
    // Two moves at once could each look fine and together form a loop.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('bindex.locations.tree'))`,
    );
    const loc = await requireLocation(tx, id);
    if (loc.parentId === newParentId) return loc;
    if (loc.kind === "compartment") {
      throw new ValidationError(
        `${loc.name} is a compartment and cannot leave its box`,
      );
    }
    if (newParentId !== null) {
      const parent = await requireLocation(tx, newParentId);
      const chain = await ancestorsOf(tx, newParentId);
      if (chain.some((node) => node.id === id)) {
        throw new ConflictError(
          `Cannot move "${loc.name}" under "${parent.name}": a place cannot go inside itself or anything it contains`,
          { details: { id, newParentId } },
        );
      }
      await assertCanContain(tx, newParentId, loc.kind);
    }
    // A place that moves leaves its spot on the old grid: positions are set
    // only by the bin services. A box brought onto a bin grid from a place that
    // is not one takes the footprint of one unit (the arrival rule).
    const oldParent = loc.parentId
      ? await requireLocation(tx, loc.parentId)
      : null;
    const newParent = newParentId
      ? await requireLocation(tx, newParentId)
      : null;
    const arrives =
      loc.kind === "box" &&
      loc.rowSpan === 1 &&
      loc.colSpan === 1 &&
      newParent !== null &&
      isBinGrid(newParent) &&
      !(oldParent !== null && isBinGrid(oldParent));
    // A place arriving in a storage box goes last there; one leaving a storage
    // box for a place that is not one sits among its new siblings by name.
    let sort: number | undefined;
    if (newParent?.kind === "storage_box") {
      sort = await nextSortIn(tx, newParent.id);
    } else if (oldParent?.kind === "storage_box") {
      sort = 0;
    }
    try {
      await tx
        .update(locations)
        .set({
          parentId: newParentId,
          ...(loc.rowIdx !== null || loc.colIdx !== null
            ? { rowIdx: null, colIdx: null }
            : {}),
          ...(arrives ? { rowSpan: 2, colSpan: 2 } : {}),
          ...(sort === undefined ? {} : { sort }),
        })
        .where(eq(locations.id, id));
    } catch (error) {
      // Name the place that was moved, not "that".
      throw translateLocationError(error, loc.name);
    }
    return requireLocation(tx, id);
  });
}

/**
 * Archives a location (hides it and everything under it from default views).
 * Refused while any location in its subtree holds stock with quantity > 0.
 */
export async function archiveLocation(
  db: Database,
  id: string,
): Promise<Location> {
  return inTransaction(db, async (tx) => {
    // Exclusive side of the tree lock: waits for stock arriving in the subtree
    // (which holds the shared side) and keeps new stock out until we commit.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('bindex.locations.tree'))`,
    );
    const loc = await requireLocation(tx, id);
    if (loc.kind === "compartment") {
      throw new ValidationError(
        `${loc.name} is a compartment; archive its box instead`,
      );
    }
    if (loc.archivedAt) return loc;
    const sub = await subtreeOf(tx, id);
    const holding = await tx
      .selectDistinct({ id: stock.locationId })
      .from(stock)
      .where(
        and(
          inArray(
            stock.locationId,
            sub.map((s) => s.id),
          ),
          sql`${stock.qty} > 0`,
        ),
      );
    if (holding.length > 0) {
      const paths = await getPaths(
        tx,
        holding.map((h) => h.id),
      );
      const here = holding.some((h) => h.id === id);
      const belowPlaces = holding
        .filter((h) => h.id !== id)
        .map((h) => ({ id: h.id, label: pathLabel(paths.get(h.id), h.id) }))
        .sort((a, b) => a.label.localeCompare(b.label));
      const below = belowPlaces.map((p) => p.label);
      const parts: string[] = [];
      if (here) parts.push("it holds stock");
      if (below.length === 1) {
        parts.push(`1 place in it holds stock (${below[0]})`);
      } else if (below.length > 1) {
        parts.push(
          `${below.length} places in it hold stock (${below.slice(0, 5).join("; ")}${below.length > 5 ? "; ..." : ""})`,
        );
      }
      throw new ConflictError(
        `Cannot archive "${loc.name}": ${parts.join(", and ")}. Move the stock out first.`,
        {
          details: {
            // The places the message names, in the message's order: this
            // place first when it holds stock itself, then those beneath it
            // by path.
            locations: [
              ...(here ? [id] : []),
              ...belowPlaces.map((p) => p.id),
            ].slice(0, 20),
          },
        },
      );
    }
    // An archived place has no spot on a map: a bin's position is cleared with it.
    await tx
      .update(locations)
      .set({
        archivedAt: new Date(),
        ...(loc.rowIdx !== null || loc.colIdx !== null
          ? { rowIdx: null, colIdx: null }
          : {}),
      })
      .where(eq(locations.id, id));
    return requireLocation(tx, id);
  });
}

/**
 * Brings an archived location back. Its parent must not be archived. A hidden
 * compartment is refused: only a split of the compartment that covers it brings
 * it back. A box returns off the grid (its position was cleared when it was
 * archived), with the footprint of one unit when it is on a bin grid and has
 * only one cell's.
 */
export async function unarchiveLocation(
  db: Database,
  id: string,
): Promise<Location> {
  return inTransaction(db, async (tx) => {
    const loc = await requireLocation(tx, id);
    if (!loc.archivedAt) return loc;
    if (loc.kind === "compartment") {
      const covering = await coveringCompartment(tx, loc);
      throw new ConflictError(
        covering
          ? `${loc.name} is part of ${covering.name}. Split ${covering.name} to bring it back.`
          : `${loc.name} is a hidden compartment and cannot be brought back on its own`,
        { details: { id, reason: "hidden", mergedInto: covering } },
      );
    }
    const chain = await ancestorsOf(tx, id);
    const archivedParent = chain.slice(1).find((node) => node.archived);
    if (archivedParent) {
      throw new ConflictError(
        `Cannot unarchive "${loc.name}" while "${archivedParent.name}" is archived; unarchive that first`,
        { details: { id: archivedParent.id } },
      );
    }
    const parent = loc.parentId
      ? await requireLocation(tx, loc.parentId)
      : null;
    await tx
      .update(locations)
      .set({
        archivedAt: null,
        ...(loc.kind === "box" &&
        loc.rowSpan === 1 &&
        loc.colSpan === 1 &&
        parent !== null &&
        isBinGrid(parent)
          ? { rowSpan: 2, colSpan: 2 }
          : {}),
      })
      .where(eq(locations.id, id));
    return requireLocation(tx, id);
  });
}

const COMPARTMENT_STAYS =
  "A compartment that has been used stays part of its box and can be left empty";

/** Whether any place at or under this one has stock on hand (quantity above 0). */
async function hasStockOnHand(tx: Database, rootId: string): Promise<boolean> {
  const sub = await subtreeOf(tx, rootId);
  const [row] = await tx
    .select({ id: stock.locationId })
    .from(stock)
    .where(
      and(
        inArray(
          stock.locationId,
          sub.map((s) => s.id),
        ),
        sql`${stock.qty} > 0`,
      ),
    )
    .limit(1);
  return Boolean(row);
}

// --- Removing a place --------------------------------------------------------------

/** Why one place cannot simply be deleted. */
export type RemovalReasons = {
  /** An item is assigned here (a stock row), with or without quantity. */
  assigned: boolean;
  /** Stock is on hand here (quantity above 0). */
  onHand: boolean;
  /** A ledger movement ever named this place; the ledger is permanent. */
  history: boolean;
  /** A stock check is scoped to it or has a line for it. */
  check: boolean;
  /** A bin whose label was printed (its code is out in the world); present only when true. */
  label?: boolean;
};

/** A place that blocks a delete, with its path. */
export type RemovalBlocker = RemovalReasons & { id: string; path: string };

/**
 * The step that will really work next:
 * - delete: nothing blocks it.
 * - unassign: only items assigned to places (quantity 0, no history, no check)
 *   block it; take them off and it can be deleted.
 * - move-stock: stock is on hand; move it out, then archive it. The history
 *   that leaves behind means it can never be deleted.
 * - archive: history or a stock check blocks the delete; archiving works.
 * - stays: a used compartment stays part of its box.
 * - none: nothing more can be done (it is archived already).
 */
export type RemovalNext =
  | "delete"
  | "unassign"
  | "move-stock"
  | "archive"
  | "stays"
  | "none";

/** What deleting or archiving a place would do, as plain data. */
export type RemovalState = {
  id: string;
  name: string;
  kind: LocationKind;
  archived: boolean;
  /** deleteLocation would succeed. */
  canDelete: boolean;
  /** archiveLocation would change something and succeed. */
  canArchive: boolean;
  /** The place's own blockers; null when it has none. */
  own: RemovalReasons | null;
  /**
   * The blockers among the places inside it: how many, the first five by path,
   * and the ids of up to 20 of them.
   */
  inside: { total: number; shown: RemovalBlocker[]; ids: string[] };
  /** Stock is on hand (quantity above 0) in the place itself and/or below it. */
  stockOnHand: { here: boolean; inside: boolean };
  /** Stock rows at quantity 0 in it and below it: items assigned, nothing in hand. */
  assignedItems: number;
  /** The live places of kind bag directly in this storage box; 0 for any other place. */
  bagCount: number;
  /** A label of it or of a place under it was sent or printed from the browser. */
  labelSent: boolean;
  /** A photo, and a list of loose contents, on it or on a place under it: what a delete takes with it. */
  loose: { photo: boolean; list: boolean };
  next: RemovalNext;
  /** The finished English sentences. */
  sentences: {
    /** Why it cannot be deleted ("it has a stock check, and 1 place in it ..."); null when it can. */
    why: string | null;
    /** What to do next, one or two sentences. */
    advice: string;
    /** The ConflictError message of deleteLocation; null when it can be deleted. */
    refusal: string | null;
    /** For a screen: the delete paragraph of the "Archive or delete" card (the reasons and the next step). */
    delete: string;
    /** The reasons alone, as a sentence, for a screen that gives the next step elsewhere; null when it can be deleted. */
    deleteWhy: string | null;
    /** For a screen: the archive paragraph of the card. */
    archive: string;
  };
};

const reasonsOf = (o: Occupancy): RemovalReasons => ({
  assigned: o.stock,
  onHand: o.onHand,
  history: o.history,
  check: o.check,
  ...(o.label ? { label: true } : {}),
});

const asOccupancy = (r: RemovalReasons): Occupancy => ({
  stock: r.assigned,
  onHand: r.onHand,
  history: r.history,
  check: r.check,
  ...(r.label ? { label: true } : {}),
});

const onlyAssigned = (r: RemovalReasons) =>
  r.assigned && !r.onHand && !r.history && !r.check && !r.label;

/** The last sentence of the delete text when something in the subtree has a photo or a list. */
const LOOSE_GOES_TOO = " Its photos and lists of loose contents go with it.";

async function removalStateOf(
  tx: Database,
  loc: Location,
): Promise<RemovalState> {
  const sub = await subtreeOf(tx, loc.id);
  const ids = sub.map((s) => s.id);
  const occupancy = await occupancyOf(tx, ids);
  for (const labelled of await labelledBinsOf(tx, ids)) {
    const entry = occupancy.get(labelled) ?? {
      stock: false,
      onHand: false,
      history: false,
      check: false,
    };
    entry.label = true;
    occupancy.set(labelled, entry);
  }
  const [assignedRow] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(stock)
    .where(and(inArray(stock.locationId, ids), sql`${stock.qty} = 0`));
  const assignedItems = Number(assignedRow?.n ?? 0);

  // A photo or a list of loose contents anywhere in the subtree goes with a
  // delete; it never blocks one, nor an archive.
  const [looseRow] = rowsOf<{ photo: boolean; list: boolean }>(
    await tx.execute(sql`
      select
        exists (select 1 from locations where id in (${idList(ids)}) and photo_id is not null) as photo,
        exists (select 1 from loose_contents
                 where location_id in (${idList(ids)}) and cardinality(lines) > 0) as list
    `),
  );
  const loose = {
    photo: looseRow?.photo === true,
    list: looseRow?.list === true,
  };
  const hasLooseContents = loose.photo || loose.list;

  // What a screen says before a delete: how many bags go, and whether a
  // printed label will then open nothing. Neither blocks anything.
  let bagCount = 0;
  if (loc.kind === "storage_box") {
    const [bags] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(locations)
      .where(
        and(
          eq(locations.parentId, loc.id),
          eq(locations.kind, "bag"),
          isNull(locations.archivedAt),
        ),
      );
    bagCount = Number(bags?.n ?? 0);
  }
  const [sentRow] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(labelPrintJobs)
    .where(
      and(
        inArray(labelPrintJobs.locationId, ids),
        inArray(labelPrintJobs.status, ["sent", "browser"]),
      ),
    );
  const labelSent = Number(sentRow?.n ?? 0) > 0;

  const ownOccupancy = occupancy.get(loc.id) ?? null;
  const insideIds = [...occupancy.keys()].filter((oid) => oid !== loc.id);
  const paths = await getPaths(tx, insideIds);
  const insideBlockers: RemovalBlocker[] = insideIds
    .map((oid) => ({
      id: oid,
      path: pathLabel(paths.get(oid), oid),
      ...reasonsOf(occupancy.get(oid) as Occupancy),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
  const shown = insideBlockers.slice(0, 5);

  const own = ownOccupancy ? reasonsOf(ownOccupancy) : null;
  const stockOnHand = {
    here: Boolean(own?.onHand),
    inside: insideBlockers.some((b) => b.onHand),
  };
  const anyOnHand = stockOnHand.here || stockOnHand.inside;
  const canDelete = occupancy.size === 0;
  const isCompartment = loc.kind === "compartment";
  const archived = Boolean(loc.archivedAt);
  const canArchive = !isCompartment && !archived && !anyOnHand;
  const allReasons = [...(own ? [own] : []), ...insideBlockers];
  const everyAssignedOnly = allReasons.every(onlyAssigned);

  let next: RemovalNext;
  if (canDelete) next = "delete";
  else if (anyOnHand) next = "move-stock";
  else if (everyAssignedOnly) next = "unassign";
  else if (isCompartment) next = "stays";
  else if (archived) next = "none";
  else next = "archive";

  // The reasons, the place's own first, then the places inside it.
  const parts: string[] = [];
  if (ownOccupancy) parts.push(`it ${describeOccupancy(ownOccupancy)}`);
  if (insideBlockers.length > 0) {
    const all = insideBlockers.map(asOccupancy);
    const where = shown.map((b) => b.path);
    const more = insideBlockers.length > 5 ? "; ..." : "";
    if (insideBlockers.length === 1) {
      parts.push(
        `1 place in it ${describeOccupancy(all[0] as Occupancy)} (${where[0]})`,
      );
    } else {
      parts.push(
        `${insideBlockers.length} places in it ${describeOccupancyKinds(all)} (${where.join("; ")}${more})`,
      );
    }
  }
  const why = parts.length > 0 ? parts.join(", and ") : null;

  let advice: string;
  switch (next) {
    case "delete":
      advice = "Nothing blocks it, so it can be deleted.";
      break;
    case "unassign": {
      const items = assignedItems === 1 ? "the item" : "the items";
      const to =
        insideBlockers.length === 0
          ? "it"
          : own
            ? "it and to places inside it"
            : insideBlockers.length === 1
              ? "a place inside it"
              : "places inside it";
      advice = `Move ${items} assigned to ${to} to another place first, then it can be deleted.${
        canArchive ? " Or archive it instead." : ""
      }`;
      break;
    }
    case "move-stock":
      advice = isCompartment
        ? `Move the stock out first. ${COMPARTMENT_STAYS}.`
        : archived
          ? "Move the stock out first."
          : "Move the stock out first, then archive it.";
      break;
    case "stays": {
      const boxHoldsStock = loc.parentId
        ? await hasStockOnHand(tx, loc.parentId)
        : false;
      advice = `${COMPARTMENT_STAYS}. ${
        boxHoldsStock
          ? "To archive the whole box, empty it first."
          : "The whole box can be archived."
      }`;
      break;
    }
    case "none":
      advice = "It is already archived, so it stays out of the way.";
      break;
    default:
      advice = "Archive it instead.";
  }

  const refusal = why ? `Cannot delete "${loc.name}": ${why}. ${advice}` : null;

  let archiveSentence: string;
  if (archived) {
    archiveSentence = "It is archived.";
  } else if (isCompartment) {
    archiveSentence = "A compartment is archived with its box, not on its own.";
  } else if (canArchive) {
    archiveSentence = "Archive hides it from the list and keeps its history.";
  } else if (stockOnHand.here && stockOnHand.inside) {
    archiveSentence = `${loc.name} and something inside it hold stock, so it cannot be archived. Move that stock out first.`;
  } else if (stockOnHand.here) {
    archiveSentence = `${loc.name} holds stock, so it cannot be archived. Move the stock out first.`;
  } else {
    archiveSentence = `Something inside ${loc.name} holds stock, so it cannot be archived. Move that stock out first.`;
  }

  return {
    id: loc.id,
    name: loc.name,
    kind: loc.kind,
    archived,
    canDelete,
    canArchive,
    own,
    inside: {
      total: insideBlockers.length,
      shown,
      ids: insideBlockers.slice(0, 20).map((b) => b.id),
    },
    stockOnHand,
    assignedItems,
    bagCount,
    labelSent,
    loose,
    next,
    sentences: {
      why,
      advice,
      refusal,
      delete: why
        ? `${loc.name} cannot be deleted because ${why}. ${advice}`
        : `Delete removes it and every place inside it. This cannot be undone.${
            hasLooseContents ? LOOSE_GOES_TOO : ""
          }`,
      deleteWhy: why ? `${loc.name} cannot be deleted because ${why}.` : null,
      archive: archiveSentence,
    },
  };
}

/**
 * What deleting or archiving a place would do: whether each can work, what
 * blocks a delete (the place's own reasons and those of the places inside it),
 * whether stock is on hand, the next step that will really work, and the
 * finished sentences. deleteLocation throws its refusal from this same data,
 * so the screens and the REST message cannot disagree.
 */
export async function getRemovalState(
  db: Database,
  id: string,
): Promise<RemovalState> {
  return removalStateOf(db, await requireLocation(db, id));
}

/**
 * A compartment that covers hidden cells, or that is hidden itself, cannot be
 * deleted: it would leave cells nothing covers, and a label of a hidden cell
 * would open nothing. Split the merged compartment first.
 */
async function assertCompartmentCanGo(
  tx: Database,
  loc: Location,
): Promise<void> {
  if (loc.archivedAt) {
    const covering = await coveringCompartment(tx, loc);
    throw new ConflictError(
      covering
        ? `${loc.name} is part of ${covering.name}. Split ${covering.name} first.`
        : `${loc.name} is a hidden compartment`,
      { details: { reason: "hidden", mergedInto: covering } },
    );
  }
  if (loc.parentId === null || (loc.rowSpan === 1 && loc.colSpan === 1)) return;
  const span: Span = {
    rowIdx: loc.rowIdx ?? 0,
    colIdx: loc.colIdx ?? 0,
    rowSpan: loc.rowSpan,
    colSpan: loc.colSpan,
  };
  const under = (await loadHiddenCompartments(tx, loc.parentId)).filter((c) =>
    spansOverlap(span, {
      rowIdx: c.rowIdx,
      colIdx: c.colIdx,
      rowSpan: 1,
      colSpan: 1,
    }),
  );
  if (under.length > 0) {
    throw new ConflictError(
      `${loc.name} covers the hidden cells ${joinNames(under.map((c) => c.name))}. Split it first.`,
      { details: { reason: "covers-hidden", names: under.map((c) => c.name) } },
    );
  }
}

/**
 * Deletes a location and everything under it, but only when nothing in the
 * subtree has a stock row or ledger history. Otherwise archive it instead.
 * Returns how many locations were removed.
 */
export async function deleteLocation(
  db: Database,
  id: string,
): Promise<{ deleted: number }> {
  const { result, freed } = await inTransaction(db, async (tx) => {
    const loc = await requireLocation(tx, id);
    if (loc.kind === "compartment") await assertCompartmentCanGo(tx, loc);
    const state = await removalStateOf(tx, loc);
    if (!state.canDelete && state.sentences.refusal) {
      throw new ConflictError(state.sentences.refusal, {
        details: {
          archive: state.canArchive,
          next: state.next,
          stockOnHand: state.stockOnHand.here || state.stockOnHand.inside,
          locations: [...(state.own ? [id] : []), ...state.inside.ids].slice(
            0,
            20,
          ),
        },
      });
    }
    const sub = await subtreeOf(tx, id);
    // The photos of the places going: a row is deleted when nothing else uses
    // it (no item, no draft, no place outside the subtree). One an item also
    // has stays; the foreign key detaches it from the place. The loose
    // contents rows go by the foreign key's cascade.
    const subIds = sub.map((s) => s.id);
    const freed = await tx
      .delete(photos)
      .where(
        sql`${photos.locationId} in (${idList(subIds)})
          and ${photos.itemId} is null and ${photos.intakeId} is null
          and not exists (select 1 from items where items.primary_photo_id = ${photos.id})
          and not exists (select 1 from locations
                           where locations.photo_id = ${photos.id}
                             and locations.id not in (${idList(subIds)}))`,
      )
      .returning({
        id: photos.id,
        storageKey: photos.storageKey,
        thumbKey: photos.thumbKey,
      });
    // Deepest first: the parent reference restricts deleting a parent early.
    const depths = [...new Set(sub.map((s) => s.depth))].sort((a, b) => b - a);
    for (const depth of depths) {
      await tx.delete(locations).where(
        inArray(
          locations.id,
          sub.filter((s) => s.depth === depth).map((s) => s.id),
        ),
      );
    }
    return { result: { deleted: sub.length }, freed };
  });
  // Their files go once the delete has committed. Inside a caller's own
  // transaction the hourly clean-up removes them (the rows are gone by then).
  if (freed.length > 0 && !(db instanceof PgTransaction)) {
    // Loaded here and not at the top: media.ts needs the native sharp module,
    // which the admin command-line bundle must not load for its other commands
    // (scripts/cli/bundle.test.ts), and it reaches this file through the demo data.
    const { removeFilesIfUnshared } = await import("./media");
    for (const row of freed) await removeFilesIfUnshared(db, row);
  }
  return result;
}

// --- Reads -------------------------------------------------------------------

export type LocationDetail = Location & {
  /**
   * For a compartment a merge hid: the compartment that covers it now (the one
   * on the map). Left out for every other place.
   */
  mergedInto?: CoveringCompartment | null;
  /** From the top of the tree down to this location, inclusive. */
  path: PathNode[];
  /** Same, without this location. */
  ancestors: PathNode[];
  pathText: string;
};

/** A location by id or short code (any case, with the forgiving code input), or null. */
export async function getLocation(
  db: Database,
  idOrCode: string,
): Promise<LocationDetail | null> {
  const input = idOrCode.trim();
  let found: Location | null = null;
  if (UUID_PATTERN.test(input)) {
    found = await fetchLocation(db, input);
  } else {
    const code = parseCode(input);
    if (code) {
      const [row] = await db
        .select({ id: publicCodes.locationId })
        .from(publicCodes)
        .where(eq(publicCodes.code, code));
      if (row?.id) found = await fetchLocation(db, row.id);
    }
  }
  if (!found) return null;
  const path = (await getPaths(db, [found.id])).get(found.id) ?? [];
  const hidden = found.kind === "compartment" && found.archivedAt !== null;
  return {
    ...found,
    ...(hidden ? { mergedInto: await coveringCompartment(db, found) } : {}),
    path,
    ancestors: path.slice(0, -1),
    pathText: formatPath(path),
  };
}

/** A place a new item can be given as its home, for the add screens. */
export type NewItemPlace = {
  id: string;
  /** The short code the place's page lives at; null only for a row made outside this service. */
  code: string | null;
  /** "Office / Shelf A / Box 01 / B2", as paths are written everywhere else. */
  path: string;
};

/**
 * The place named by a short code or an id, when a new item can live there:
 * null for an unknown one, an archived one, and one inside an archived place.
 * The add screens ignore such a place quietly rather than refuse the page.
 */
export async function findPlaceForNewItem(
  db: Database,
  idOrCode: string | null | undefined,
): Promise<NewItemPlace | null> {
  if (!idOrCode || idOrCode.trim() === "") return null;
  const found = await getLocation(db, idOrCode);
  if (!found || found.archivedAt) return null;
  const chain = await ancestorsOf(db, found.id);
  if (chain.some((node) => node.archived)) return null;
  return { id: found.id, code: found.code, path: found.pathText };
}

/** Path from the top of the tree to the location, root first, location last. */
export async function getPath(db: Database, id: string): Promise<PathNode[]> {
  const path = UUID_PATTERN.test(id)
    ? (await getPaths(db, [id])).get(id)
    : undefined;
  if (!path) throw new NotFoundError("Place not found", { details: { id } });
  return path;
}

/** Direct children of a location (null for the top level), in display order. */
export async function listChildren(
  db: Database,
  parentId: string | null,
  options: { includeArchived?: boolean } = {},
): Promise<Location[]> {
  const rows = await db
    .select({ location: locations, code: publicCodes.code })
    .from(locations)
    .leftJoin(publicCodes, eq(publicCodes.locationId, locations.id))
    .where(
      and(
        parentId === null
          ? sql`${locations.parentId} is null`
          : eq(locations.parentId, parentId),
        options.includeArchived
          ? undefined
          : sql`${locations.archivedAt} is null`,
      ),
    )
    .orderBy(
      asc(locations.sort),
      asc(locations.rowIdx),
      asc(locations.colIdx),
      sql`lower(${locations.name})`,
    );
  return rows.map((r) => ({ ...r.location, code: r.code }));
}

/**
 * The whole tree in one recursive query, each node carrying the number of
 * distinct items in its subtree, their total quantity and how many are low or
 * out. Archived places (and everything under them) are left out unless asked.
 */
export async function getTree(
  db: Database,
  options: { includeArchived?: boolean } = {},
): Promise<TreeNode[]> {
  const hideArchived = options.includeArchived
    ? sql``
    : sql`and l.archived_at is null`;
  const hideArchivedRoot = options.includeArchived
    ? sql``
    : sql`and archived_at is null`;
  const result = await db.execute(sql`
    with recursive vis as (
      select id, parent_id from locations where parent_id is null ${hideArchivedRoot}
      union all
      select l.id, l.parent_id from locations l join vis v on l.parent_id = v.id
        where true ${hideArchived}
    ),
    closure as (
      select id as root_id, id as node_id from vis
      union all
      select c.root_id, v.id from closure c join vis v on v.parent_id = c.node_id
    ),
    item_total as (
      select item_id, sum(qty)::bigint as qty from stock group by item_id
    ),
    per_item as (
      select c.root_id, s.item_id, sum(s.qty)::bigint as qty,
             ${minQtyInForceSql(sql`i.kind`, sql`i.min_qty`)} as min_in_force,
             t.qty as item_qty
        from closure c
        join stock s on s.location_id = c.node_id
        join items i on i.id = s.item_id and i.archived_at is null
        join item_total t on t.item_id = s.item_id
       group by c.root_id, s.item_id, i.kind, i.min_qty, t.qty
    ),
    agg as (
      select root_id,
             count(*)::int as item_count,
             coalesce(sum(qty), 0)::bigint as total_qty,
             (count(*) filter (where item_qty = 0 or ${isLowSql(sql`item_qty`, sql`min_in_force`)}))::int as low_or_out,
             (count(*) filter (where item_qty = 0))::int as out_count
        from per_item group by root_id
    )
    select l.id, l.parent_id, l.kind, l.name, l.notes, c.code, l.sort,
           l.archived_at is not null as archived,
           l.grid_rows, l.grid_cols, l.row_idx, l.col_idx, l.row_span, l.col_span,
           l.height_units,
           coalesce(a.item_count, 0) as item_count,
           coalesce(a.total_qty, 0) as total_qty,
           coalesce(a.low_or_out, 0) as low_or_out,
           coalesce(a.out_count, 0) as out_count
      from vis v
      join locations l on l.id = v.id
      left join public_codes c on c.location_id = l.id
      left join agg a on a.root_id = l.id
     order by l.sort, l.row_idx, l.col_idx, lower(l.name), l.id
  `);
  const nodes = new Map<string, TreeNode>();
  const order: TreeNode[] = [];
  const num = (v: unknown) =>
    v === null || v === undefined ? null : Number(v);
  for (const r of rowsOf<Row>(result)) {
    const node: TreeNode = {
      id: r.id as string,
      parentId: (r.parent_id as string | null) ?? null,
      kind: r.kind as LocationKind,
      name: r.name as string,
      code: (r.code as string | null) ?? null,
      notes: (r.notes as string | null) ?? null,
      sort: Number(r.sort),
      archived: Boolean(r.archived),
      gridRows: num(r.grid_rows),
      gridCols: num(r.grid_cols),
      rowIdx: num(r.row_idx),
      colIdx: num(r.col_idx),
      rowSpan: Number(r.row_span),
      colSpan: Number(r.col_span),
      heightUnits: num(r.height_units),
      cellsPerUnit: null,
      itemCount: Number(r.item_count),
      totalQty: Number(r.total_qty),
      lowOrOutCount: Number(r.low_or_out),
      outCount: Number(r.out_count),
      children: [],
    };
    node.cellsPerUnit = cellsPerUnit(node);
    nodes.set(node.id, node);
    order.push(node);
  }
  const roots: TreeNode[] = [];
  for (const node of order) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

/**
 * Each item's total quantity over every place (archived places too, as
 * Inventory counts it). A screen about one place shows the quantity held there
 * but judges the item on this total.
 */
export async function totalsOf(
  db: Database,
  itemIds: readonly string[],
): Promise<Map<string, number>> {
  const totals = new Map<string, number>();
  if (itemIds.length === 0) return totals;
  const rows = await db
    .select({
      itemId: stock.itemId,
      qty: sql<string>`coalesce(sum(${stock.qty}), 0)::bigint`,
    })
    .from(stock)
    .where(inArray(stock.itemId, [...new Set(itemIds)]))
    .groupBy(stock.itemId);
  for (const r of rows) totals.set(r.itemId, Number(r.qty));
  return totals;
}

/**
 * The state a row of one place shows: the item's total against its minimum in
 * force, the one rule every screen and list uses.
 */
function itemState(totalQty: number, minQtyInForce: number | null): StockState {
  return stockState(totalQty, minQtyInForce);
}

export function toGridItem(
  row: {
    itemId: string;
    name: string;
    spec: string | null;
    qty: number;
    minQty: number | null;
    minQtyInForce: number | null;
  },
  totals: ReadonlyMap<string, number>,
): GridItem {
  const totalQty = totals.get(row.itemId) ?? row.qty;
  return { ...row, totalQty, state: itemState(totalQty, row.minQtyInForce) };
}

/**
 * A box for rendering: grid size, each compartment with its span, name, code
 * and the items in it, plus the cells nothing covers.
 */
export async function getBoxGrid(
  db: Database,
  boxId: string,
): Promise<BoxGrid> {
  const box = await requireLocation(db, boxId);
  if (box.kind !== "box" || box.gridRows === null || box.gridCols === null) {
    throw new ValidationError(`"${box.name}" is not a box with a grid`, {
      details: { id: box.id, kind: box.kind },
    });
  }
  const comps = await loadCompartments(db, boxId);
  const stocked = await db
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
    .innerJoin(locations, eq(locations.id, stock.locationId))
    // An archived item "leaves searches and lists": it is not on the map.
    .where(
      and(
        sql`(${locations.parentId} = ${boxId} or ${locations.id} = ${boxId})`,
        isNull(items.archivedAt),
      ),
    )
    // By name, then by size for items that share one (3x6, 3x8, 3x10).
    .orderBy(sql`lower(${items.name})`, sizeKey(items.specNorm), asc(items.id));

  const totals = await totalsOf(
    db,
    stocked.map((r) => r.itemId),
  );
  const byLocation = new Map<string, GridItem[]>();
  for (const row of stocked) {
    const list = byLocation.get(row.locationId) ?? [];
    list.push(toGridItem(row, totals));
    byLocation.set(row.locationId, list);
  }
  const layout = layoutGrid(box.gridRows, box.gridCols, comps);
  const hidden = await loadHiddenStamped(db, boxId);
  return {
    id: box.id,
    name: box.name,
    code: box.code,
    rows: box.gridRows,
    cols: box.gridCols,
    compartments: layout.cells.map((c) => ({
      ...c,
      items: byLocation.get(c.id) ?? [],
      mergedFrom: mergedFromOf(c, hidden),
    })),
    uncovered: layout.uncovered,
    items: byLocation.get(boxId) ?? [],
  };
}

/**
 * The items held in a location (and, with `recursive`, everything under it),
 * one row per stock row with the quantity and the path of the exact location.
 * Like `getTree`, a recursive read leaves out archived places beneath the
 * start unless `includeArchived` is set.
 */
export async function getContents(
  db: Database,
  locationId: string,
  options: { recursive?: boolean; includeArchived?: boolean } = {},
): Promise<ContentRow[]> {
  await requireLocation(db, locationId);
  const ids = options.recursive
    ? (
        await subtreeOf(db, locationId, {
          skipArchived: !options.includeArchived,
        })
      ).map((s) => s.id)
    : [locationId];
  const rows = await db
    .select({
      itemId: items.id,
      name: items.name,
      spec: items.spec,
      kind: items.kind,
      unit: items.unit,
      qty: stock.qty,
      minQty: items.minQty,
      minQtyInForce: sql<
        number | null
      >`${minQtyInForceSql(items.kind, items.minQty)}`,
      locationId: stock.locationId,
      size: sizeKey(items.specNorm),
    })
    .from(stock)
    .innerJoin(items, eq(items.id, stock.itemId))
    .where(
      and(
        inArray(stock.locationId, ids),
        // Archived items leave lists, as they leave searches.
        options.includeArchived ? undefined : isNull(items.archivedAt),
      ),
    )
    .orderBy(sql`lower(${items.name})`, sizeKey(items.specNorm), asc(items.id));
  const paths = await getPaths(
    db,
    rows.map((r) => r.locationId),
  );
  const totals = await totalsOf(
    db,
    rows.map((r) => r.itemId),
  );
  const result = rows.map((r) => {
    const path = paths.get(r.locationId) ?? [];
    const totalQty = totals.get(r.itemId) ?? r.qty;
    return {
      ...r,
      totalQty,
      state: itemState(totalQty, r.minQtyInForce),
      path,
      pathText: formatPath(path),
    };
  });
  // By name, then by size (the key is bytes, so a plain comparison is its
  // order); the same item and size in two places go by where the stock is.
  return result
    .sort(
      (a, b) =>
        a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
        (a.size < b.size ? -1 : a.size > b.size ? 1 : 0) ||
        a.pathText.localeCompare(b.pathText),
    )
    .map(({ size: _size, ...row }) => row);
}

/** Escapes LIKE wildcards, using "!" as the escape character. */
function likeEscape(text: string): string {
  return text.replace(/[!%_]/g, (ch) => `!${ch}`);
}

/**
 * Finds locations by name, by any ancestor's name ("garage shelf" finds Shelf
 * A in the Garage) or by short code. Each word must appear somewhere in the
 * full path. Best matches first: exact code, exact name, name prefix, name
 * contains, then shallower before deeper.
 */
export async function searchLocations(
  db: Database,
  query: string,
  options: { includeArchived?: boolean; limit?: number } = {},
): Promise<SearchHit[]> {
  const text = query.trim();
  if (text.length === 0) return [];
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const words = text.split(/\s+/);
  const code = parseCode(text);
  const wordMatches = sql.join(
    words.map(
      (w) =>
        sql`lower(t.path_text) like lower(${`%${likeEscape(w)}%`}) escape '!'`,
    ),
    sql` and `,
  );
  const first = words[0] ?? text;
  const result = await db.execute(sql`
    with recursive tree as (
      select id, name, kind, name::text as path_text,
             archived_at is not null as archived, 0 as depth
        from locations where parent_id is null
      union all
      select l.id, l.name, l.kind, t.path_text || ' / ' || l.name,
             t.archived or l.archived_at is not null, t.depth + 1
        from locations l join tree t on l.parent_id = t.id
    )
    select t.id, t.name, t.kind, c.code, t.archived,
           case
             when c.code = ${code} then 0
             when lower(t.name) = lower(${text}) then 1
             when lower(t.name) like lower(${`${likeEscape(first)}%`}) escape '!' then 2
             when lower(t.name) like lower(${`%${likeEscape(first)}%`}) escape '!' then 3
             else 4
           end as rank
      from tree t
      left join public_codes c on c.location_id = t.id
     where (${options.includeArchived ? sql`true` : sql`not t.archived`})
       and (c.code = ${code} or (${wordMatches}))
     order by rank, t.depth, lower(t.name), t.id
     limit ${limit}
  `);
  const rows = rowsOf<{
    id: string;
    name: string;
    kind: LocationKind;
    code: string | null;
    archived: boolean;
  }>(result);
  const paths = await getPaths(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) => {
    const path = paths.get(r.id) ?? [];
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      code: r.code ?? null,
      path,
      pathText: formatPath(path),
      archived: Boolean(r.archived),
    };
  });
}
