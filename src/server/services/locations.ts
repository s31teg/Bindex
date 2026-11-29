import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { parseCode } from "@/lib/codes";
import type { LocationKind } from "@/lib/domain";
import {
  type Cell,
  cellName,
  formatPath,
  GRID_LIMITS,
  layoutGrid,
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
  locations,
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
import { sizeKey } from "./size-order";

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
  /** Distinct items with a stock row anywhere in this node's subtree. */
  itemCount: number;
  /** Sum of quantities in the subtree. */
  totalQty: number;
  /**
   * How many of those items are low or out, judged on each item's total
   * quantity in all places against its minimum (as Inventory judges it), not on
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
  /** The item's state: its total against its minimum, as Inventory says it. */
  state: StockState;
};

export type GridCompartment = Span & {
  id: string;
  code: string | null;
  name: string;
  items: GridItem[];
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
  /** The item's state: its total against its minimum, as Inventory says it. */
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

function cleanName(value: unknown): string {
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
function translateLocationError(error: unknown, name?: string): unknown {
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

async function requireLocation(db: Database, id: string): Promise<Location> {
  if (!UUID_PATTERN.test(id)) {
    throw new NotFoundError("Place not found", { details: { id } });
  }
  const found = await fetchLocation(db, id);
  if (!found) throw new NotFoundError("Place not found", { details: { id } });
  return found;
}

/** Locks a box's row for the rest of the transaction, so grid edits queue up. */
async function lockBox(db: Database, boxId: string): Promise<Location> {
  if (UUID_PATTERN.test(boxId)) {
    await db
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.id, boxId))
      .for("update");
  }
  const box = await requireLocation(db, boxId);
  if (box.kind !== "box" || box.gridRows === null || box.gridCols === null) {
    throw new ValidationError(`"${box.name}" is not a box with a grid`, {
      details: { id: box.id, kind: box.kind },
    });
  }
  return box;
}

async function insertLocation(
  tx: Database,
  values: typeof locations.$inferInsert,
): Promise<Location> {
  const [row] = await tx.insert(locations).values(values).returning();
  if (!row) throw new Error("insert returned no row");
  const code = await allocateCode(tx, { locationId: row.id });
  return { ...row, code };
}

type CompartmentRow = Span & { id: string; name: string; code: string | null };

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
      and(eq(locations.parentId, boxId), eq(locations.kind, "compartment")),
    )
    .orderBy(asc(locations.rowIdx), asc(locations.colIdx));
  return rows.map((r) => ({
    ...r,
    rowIdx: r.rowIdx ?? 0,
    colIdx: r.colIdx ?? 0,
  }));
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
};

/**
 * For each of these locations that is in use, what uses it: a stock row, ledger
 * history, or a stock check. Each of them restricts deleting the location.
 * Locations nothing refers to are absent from the map.
 */
async function occupancyOf(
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
async function ancestorsOf(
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
async function assertCanContain(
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
  if (parent.kind === "compartment") {
    throw new ValidationError(
      `"${parent.name}" is a compartment; it holds items, not other places`,
    );
  }
  if (childKind !== "compartment" && parent.gridRows !== null) {
    throw new ValidationError(
      `"${parent.name}" is a box with a grid; its cells are compartments. Resize or merge the grid instead of adding a place to it`,
    );
  }
  return parent;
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
  const sort = cleanSort(input.sort);
  return inTransaction(
    db,
    async (tx) => {
      if (input.parentId)
        await assertCanContain(tx, input.parentId, input.kind);
      return insertLocation(tx, {
        parentId: input.parentId ?? null,
        kind: input.kind,
        name,
        notes,
        sort,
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
  const sort = cleanSort(input.sort);
  return inTransaction(
    db,
    async (tx) => {
      if (input.parentId) await assertCanContain(tx, input.parentId, "box");
      const box = await insertLocation(tx, {
        parentId: input.parentId ?? null,
        kind: "box",
        name,
        notes,
        sort,
        gridRows: rows,
        gridCols: cols,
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

function namesOf(rows: readonly { name: string }[]): string {
  return rows.map((r) => r.name).join(", ");
}

/**
 * Throws a ConflictError naming the compartment already called like one of the
 * `names` about to be written (names are unique within a box, ignoring case).
 * `siblings` are the box's compartments that will still exist.
 */
function assertNamesFree(
  action: string,
  names: readonly string[],
  siblings: readonly { id: string; name: string; code: string | null }[],
): void {
  for (const name of names) {
    const clash = siblings.find(
      (c) => c.name.toLowerCase() === name.toLowerCase(),
    );
    if (clash) {
      throw new ConflictError(
        `${action}: a new cell would be called "${name}", but the compartment "${clash.name}"${clash.code ? ` (${clash.code})` : ""} already has that name. Rename it first`,
        {
          details: {
            name,
            compartmentId: clash.id,
            constraint: "locations_sibling_name_uq",
          },
        },
      );
    }
  }
}

/**
 * Merges the cells of a rectangle into one compartment. The rectangle must lie
 * inside the grid and be exactly covered by existing compartments. At most one
 * of them may have been used (a stock row, ledger history or a stock check);
 * that one survives, otherwise the top-left one. Cells that are empty now but
 * were used before count as used: their history cannot be deleted. It is moved and resized to the rectangle and
 * renamed to the range ("A3-C4"); the others are deleted.
 */
export async function mergeCompartments(
  db: Database,
  boxId: string,
  rect: Span,
): Promise<Location> {
  checkRect(rect);
  const rangeName = spanName(rect);
  return inTransaction(
    db,
    async (tx) => {
      const box = await lockBox(tx, boxId);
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
          { details: { compartments: straddling.map((c) => c.id) } },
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
          { details: { cells: missing } },
        );
      }

      const occupancy = await occupancyOf(
        tx,
        touched.map((c) => c.id),
      );
      // A cell that holds stock, has ledger history or a stock check cannot be
      // deleted, so it is the one that has to survive the merge.
      const holding = touched.filter((c) => occupancy.has(c.id));
      if (holding.length > 1) {
        const anyStock = holding.some((c) => occupancy.get(c.id)?.stock);
        throw new ConflictError(
          `Cannot merge ${rangeName}: ${holding
            .map(
              (c) =>
                `${c.name} ${describeOccupancy(occupancy.get(c.id) as Occupancy)}`,
            )
            .join(", ")}. A merge keeps at most one cell that has been used; ${
            anyStock ? "move the stock out of the others, but note that " : ""
          }a cell with stock history cannot be removed, because its history stays in the ledger`,
          {
            details: {
              compartments: holding.map((c) => ({
                id: c.id,
                name: c.name,
                code: c.code,
                ...occupancy.get(c.id),
              })),
            },
          },
        );
      }

      const survivor =
        holding[0] ??
        touched.find(
          (c) => c.rowIdx === rect.rowIdx && c.colIdx === rect.colIdx,
        );
      if (!survivor) throw new Error("exact cover without a top-left cell");

      const others = touched.filter((c) => c.id !== survivor.id);
      if (others.length > 0) {
        await tx.delete(locations).where(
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
          name: rangeName,
        })
        .where(eq(locations.id, survivor.id));
      return requireLocation(tx, survivor.id);
    },
    rangeName,
  );
}

/**
 * Splits a merged compartment back into single cells. The original keeps its
 * stock and its short code at the top-left cell; the other cells get new
 * compartments. Returns all resulting compartments, row-major (original first).
 */
export async function splitCompartment(
  db: Database,
  compartmentId: string,
): Promise<Location[]> {
  return inTransaction(db, async (tx) => {
    const first = await requireLocation(tx, compartmentId);
    if (first.kind !== "compartment" || !first.parentId) {
      throw new ValidationError(`"${first.name}" is not a compartment`);
    }
    await lockBox(tx, first.parentId);
    const comp = await requireLocation(tx, compartmentId);
    if (comp.rowSpan === 1 && comp.colSpan === 1) {
      throw new ValidationError(
        `${comp.name} is a single cell; nothing to split`,
      );
    }
    const span: Span = {
      rowIdx: comp.rowIdx ?? 0,
      colIdx: comp.colIdx ?? 0,
      rowSpan: comp.rowSpan,
      colSpan: comp.colSpan,
    };
    // The cell names this will write must be free among the box's other compartments.
    assertNamesFree(
      `Cannot split "${comp.name}"`,
      spanCells(span).map((cell) => cellName(cell.rowIdx, cell.colIdx)),
      (await loadCompartments(tx, first.parentId)).filter(
        (c) => c.id !== comp.id,
      ),
    );
    await tx
      .update(locations)
      .set({
        rowSpan: 1,
        colSpan: 1,
        name: cellName(span.rowIdx, span.colIdx),
      })
      .where(eq(locations.id, comp.id));
    const result: Location[] = [await requireLocation(tx, comp.id)];
    for (const cell of spanCells(span).slice(1)) {
      result.push(
        await insertCell(tx, first.parentId, cell.rowIdx, cell.colIdx),
      );
    }
    return result;
  });
}

/**
 * Changes a box's grid. Growing adds compartments for the new cells. Shrinking
 * removes the compartments past the new edge, but only when none of them has a
 * stock row, ledger history or a stock check and no merged compartment
 * straddles the edge.
 */
export async function resizeBox(
  db: Database,
  boxId: string,
  size: { rows: number; cols: number },
): Promise<{
  box: Location;
  added: Location[];
  removed: { id: string; name: string; code: string | null }[];
}> {
  const { rows, cols } = checkGrid(size.rows, size.cols);
  return inTransaction(db, async (tx) => {
    const box = await lockBox(tx, boxId);
    const oldRows = box.gridRows ?? 0;
    const oldCols = box.gridCols ?? 0;
    if (rows === oldRows && cols === oldCols) {
      return { box, added: [], removed: [] };
    }

    const existing = await loadCompartments(tx, boxId);
    const outside = existing.filter(
      (c) => c.rowIdx >= rows || c.colIdx >= cols,
    );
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
      outside.map((c) => c.id),
    );
    const blocking = outside.filter((c) => occupancy.has(c.id));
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
    assertNamesFree(
      `Cannot resize "${box.name}" to ${rows} x ${cols}`,
      layoutGrid(rows, cols, keptCells)
        .uncovered.filter(
          (cell) => cell.rowIdx >= oldRows || cell.colIdx >= oldCols,
        )
        .map((cell) => cellName(cell.rowIdx, cell.colIdx)),
      keptCells,
    );
    if (outside.length > 0) {
      await tx.delete(locations).where(
        inArray(
          locations.id,
          outside.map((c) => c.id),
        ),
      );
    }
    await tx
      .update(locations)
      .set({ gridRows: rows, gridCols: cols })
      .where(eq(locations.id, boxId));

    const kept = existing.filter((c) => !outside.includes(c));
    const layout = layoutGrid(rows, cols, kept);
    const added: Location[] = [];
    for (const cell of layout.uncovered) {
      if (cell.rowIdx >= oldRows || cell.colIdx >= oldCols) {
        added.push(await insertCell(tx, boxId, cell.rowIdx, cell.colIdx));
      }
    }
    return {
      box: await requireLocation(tx, boxId),
      added,
      removed: outside.map((c) => ({ id: c.id, name: c.name, code: c.code })),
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
      await requireLocation(tx, id);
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
    try {
      await tx
        .update(locations)
        .set({ parentId: newParentId })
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
    await tx
      .update(locations)
      .set({ archivedAt: new Date() })
      .where(eq(locations.id, id));
    return requireLocation(tx, id);
  });
}

/** Brings an archived location back. Its parent must not be archived. */
export async function unarchiveLocation(
  db: Database,
  id: string,
): Promise<Location> {
  return inTransaction(db, async (tx) => {
    const loc = await requireLocation(tx, id);
    if (!loc.archivedAt) return loc;
    const chain = await ancestorsOf(tx, id);
    const archivedParent = chain.slice(1).find((node) => node.archived);
    if (archivedParent) {
      throw new ConflictError(
        `Cannot unarchive "${loc.name}" while "${archivedParent.name}" is archived; unarchive that first`,
        { details: { id: archivedParent.id } },
      );
    }
    await tx
      .update(locations)
      .set({ archivedAt: null })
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
});

const asOccupancy = (r: RemovalReasons): Occupancy => ({
  stock: r.assigned,
  onHand: r.onHand,
  history: r.history,
  check: r.check,
});

const onlyAssigned = (r: RemovalReasons) =>
  r.assigned && !r.onHand && !r.history && !r.check;

async function removalStateOf(
  tx: Database,
  loc: Location,
): Promise<RemovalState> {
  const sub = await subtreeOf(tx, loc.id);
  const ids = sub.map((s) => s.id);
  const occupancy = await occupancyOf(tx, ids);
  const [assignedRow] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(stock)
    .where(and(inArray(stock.locationId, ids), sql`${stock.qty} = 0`));
  const assignedItems = Number(assignedRow?.n ?? 0);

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
    next,
    sentences: {
      why,
      advice,
      refusal,
      delete: why
        ? `${loc.name} cannot be deleted because ${why}. ${advice}`
        : "Delete removes it and every place inside it. This cannot be undone.",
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
 * Deletes a location and everything under it, but only when nothing in the
 * subtree has a stock row or ledger history. Otherwise archive it instead.
 * Returns how many locations were removed.
 */
export async function deleteLocation(
  db: Database,
  id: string,
): Promise<{ deleted: number }> {
  return inTransaction(db, async (tx) => {
    const loc = await requireLocation(tx, id);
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
    return { deleted: sub.length };
  });
}

// --- Reads -------------------------------------------------------------------

export type LocationDetail = Location & {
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
  return {
    ...found,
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
      select c.root_id, s.item_id, sum(s.qty)::bigint as qty, i.min_qty,
             t.qty as item_qty
        from closure c
        join stock s on s.location_id = c.node_id
        join items i on i.id = s.item_id and i.archived_at is null
        join item_total t on t.item_id = s.item_id
       group by c.root_id, s.item_id, i.min_qty, t.qty
    ),
    agg as (
      select root_id,
             count(*)::int as item_count,
             coalesce(sum(qty), 0)::bigint as total_qty,
             (count(*) filter (where item_qty = 0 or (min_qty is not null and item_qty <= min_qty)))::int as low_or_out,
             (count(*) filter (where item_qty = 0))::int as out_count
        from per_item group by root_id
    )
    select l.id, l.parent_id, l.kind, l.name, l.notes, c.code, l.sort,
           l.archived_at is not null as archived,
           l.grid_rows, l.grid_cols, l.row_idx, l.col_idx, l.row_span, l.col_span,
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
      itemCount: Number(r.item_count),
      totalQty: Number(r.total_qty),
      lowOrOutCount: Number(r.low_or_out),
      outCount: Number(r.out_count),
      children: [],
    };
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
async function totalsOf(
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
 * The state a row of one place shows: the item's total against its minimum, the
 * one rule Inventory, the low-stock list and Reorder use.
 */
function itemState(totalQty: number, minQty: number | null): StockState {
  return stockState(totalQty, minQty);
}

function toGridItem(
  row: {
    itemId: string;
    name: string;
    spec: string | null;
    qty: number;
    minQty: number | null;
  },
  totals: ReadonlyMap<string, number>,
): GridItem {
  const totalQty = totals.get(row.itemId) ?? row.qty;
  return { ...row, totalQty, state: itemState(totalQty, row.minQty) };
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
  return {
    id: box.id,
    name: box.name,
    code: box.code,
    rows: box.gridRows,
    cols: box.gridCols,
    compartments: layout.cells.map((c) => ({
      ...c,
      items: byLocation.get(c.id) ?? [],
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
      state: itemState(totalQty, r.minQty),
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
