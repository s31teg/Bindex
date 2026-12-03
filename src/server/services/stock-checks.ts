import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { archivedWords } from "@/lib/archived-words";
import type { StockCheckStatus } from "@/lib/domain";
import { STOCK_CHECK_STATUSES } from "@/lib/domain";
import { isGridSpace, spanName } from "@/lib/grid";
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
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { ancestorsOf } from "./locations";
import {
  assertActiveLocation,
  isUuid,
  locationInfo,
  lockLocationTreeShared,
  MAX_QUANTITY,
  rowsOf,
  setCount,
  translateServiceError,
} from "./stock";

/** The place a line's place is in, for the map position of a compartment or a bin. */
const parentPlace = alias(locations, "parent_place");

/**
 * Stock checks: a counting session over one place and everything inside it.
 *
 * Starting a check snapshots the expected quantity of every stock row in the
 * subtree. Counting only writes to the check's lines, so a check can be
 * interrupted and resumed on a phone. Nothing touches stock until
 * `commitCheck`, which writes one "count" movement per counted line through
 * the stock service (so the ledger rules hold) in a single transaction.
 *
 * A count describes the place when it was made, so commit sets a counted line
 * to the count plus the movements recorded after it (`commitQty`, which
 * getCheck reports for every line of an open check). Lines whose stock moved
 * are reported as `changedSinceSnapshot`.
 *
 * The check row is locked (`FOR UPDATE` by commit and abandon, `FOR SHARE` by
 * every line edit), so a commit never races a late count.
 */

const UNIQUE_OPEN_CONSTRAINT = "stock_checks_one_open_per_scope_uq";
const MAX_NOTE_LENGTH = 500;
const DEFAULT_PAGE = 20;
const MAX_PAGE = 100;

// --- Types ---------------------------------------------------------------------------

export type CheckHeader = {
  id: string;
  scopeLocationId: string;
  /** Formatted path of the scope ("Garage / Cabinet / Box 01"). */
  scopePath: string;
  status: StockCheckStatus;
  note: string | null;
  startedAt: Date;
  committedAt: Date | null;
};

export type CheckProgress = {
  total: number;
  counted: number;
  uncounted: number;
  /**
   * Counted lines that Finish would change: for an open check, those whose
   * `commitQty` is not their `currentQty`; for a committed one, the lines the
   * commit wrote a movement for (`result.adjusted`); 0 once abandoned.
   */
  differences: number;
  /** Open check only: lines whose stock now differs from the snapshot. */
  changedSinceSnapshot: number;
};

/** What a committed check wrote to the ledger (all zero before that). */
export type CheckResult = {
  adjusted: number;
  totalAdded: number;
  totalRemoved: number;
};

export type CheckGrid = {
  /** "B2" or, for a merged compartment, "A3-C4"; a bin's own name ("Bin 2"). */
  name: string;
  /** Cells: a bin on a drawer's grid counts cells of 21 mm. */
  rowIdx: number;
  colIdx: number;
  rowSpan: number;
  colSpan: number;
};

export type CheckLine = {
  itemId: string;
  itemCode: string | null;
  itemName: string;
  itemSpec: string | null;
  unit: string;
  locationId: string;
  expectedQty: number;
  /** Null until counted. */
  countedQty: number | null;
  countedAt: Date | null;
  /** The stock quantity right now (0 when the place has no row). */
  currentQty: number;
  /** Open check only: the stock moved since the snapshot. */
  changedSinceSnapshot: boolean;
  /**
   * Open check only (else 0): the sum of the movements of this item and place
   * recorded after the line was counted. 0 for a line not counted.
   */
  movedSinceCount: number;
  /**
   * Open check only (else null): the quantity Finish would set, the count plus
   * `movedSinceCount` and never below 0. Null for a line not counted.
   */
  commitQty: number | null;
};

export type CheckGroup = {
  locationId: string;
  path: string;
  code: string | null;
  kind: string;
  /** Position on its place's map: a compartment in its box, or a bin with a spot on a drawer's grid (cells of 21 mm, named by the bin's name). */
  grid: CheckGrid | null;
  lines: CheckLine[];
};

export type CheckDetail = CheckHeader & {
  progress: CheckProgress;
  /** What the commit wrote; zeros while the check is not committed. */
  result: CheckResult;
  groups: CheckGroup[];
};

export type CheckSummary = CheckProgress & CheckResult;

export type CheckListItem = CheckHeader & { summary: CheckSummary };

export type StartedCheck = CheckHeader & { lineCount: number };

export type LineRef = { itemId: string; locationId: string };

export type CountedLine = {
  itemId: string;
  locationId: string;
  expectedQty: number;
  countedQty: number | null;
  countedAt: Date | null;
};

export type CommitSummary = {
  /** Lines compared with the stock: counted lines, plus uncounted ones when treated as zero. */
  linesCounted: number;
  /** Lines that needed a movement. */
  adjusted: number;
  /** Lines whose count already matched the stock. */
  unchanged: number;
  totalAdded: number;
  /** A positive number: the total taken away. */
  totalRemoved: number;
  /** Lines whose stock at commit time differs from the snapshot. */
  changedSinceSnapshot: {
    itemId: string;
    locationId: string;
    expectedQty: number;
    countedQty: number | null;
    stockAtCommit: number;
  }[];
};

// --- Helpers -------------------------------------------------------------------------

async function transact<T>(
  db: Database,
  fn: (tx: Database) => Promise<T>,
): Promise<T> {
  try {
    return await db.transaction((tx) => fn(tx));
  } catch (error) {
    throw translateServiceError(error);
  }
}

function requireId(value: unknown, field: string): string {
  if (!isUuid(value)) {
    throw new NotFoundError(
      field === "check" ? "Stock check not found" : `${field} not found`,
      { details: { [field === "check" ? "checkId" : `${field}Id`]: value } },
    );
  }
  return value;
}

function checkActor(actor: string): void {
  if (typeof actor !== "string" || actor.trim() === "") {
    throw new ValidationError("An actor is required");
  }
}

function checkQuantity(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > MAX_QUANTITY
  ) {
    throw new ValidationError(
      `countedQty must be a whole number of 0 or more and at most ${MAX_QUANTITY}`,
      { details: { field: "countedQty" } },
    );
  }
  return value;
}

function pageSize(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_PAGE;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new ValidationError("limit must be a whole number of 1 or more");
  }
  return Math.min(limit, MAX_PAGE);
}

type CheckRow = typeof stockChecks.$inferSelect;

/** Loads and locks a check, and requires it to be open. */
async function lockOpenCheck(
  tx: Database,
  checkId: string,
  mode: "update" | "share",
): Promise<CheckRow> {
  requireId(checkId, "check");
  const [row] = await tx
    .select()
    .from(stockChecks)
    .where(eq(stockChecks.id, checkId))
    .for(mode);
  if (!row) {
    throw new NotFoundError("Stock check not found", { details: { checkId } });
  }
  if (row.status !== "open") {
    throw new ConflictError(`This stock check is already ${row.status}`, {
      details: { checkId, status: row.status },
    });
  }
  return row;
}

async function headers(
  db: Database,
  rows: CheckRow[],
): Promise<Map<string, CheckHeader>> {
  const infos = await locationInfo(
    db,
    rows.map((r) => r.scopeLocationId),
  );
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        scopeLocationId: r.scopeLocationId,
        scopePath: infos.get(r.scopeLocationId)?.path ?? "?",
        status: r.status,
        note: r.note,
        startedAt: r.startedAt,
        committedAt: r.committedAt,
      },
    ]),
  );
}

const asNumber = (column: ReturnType<typeof sql>) => column.mapWith(Number);

/**
 * The stock movements of a line's item and place recorded after the line was
 * counted (0 when not counted). A count describes the place when it was made,
 * so commitCheck keeps these on top of it, and getCheck reports the same
 * number: the one fragment both read, so they cannot drift. It names the
 * `stock_check_lines` columns, so the query must select from that table.
 */
const MOVED_SINCE_COUNT = sql`coalesce((
  select sum(m.delta) from stock_movements m
  where m.item_id = ${stockCheckLines.itemId}
    and m.location_id = ${stockCheckLines.locationId}
    and ${stockCheckLines.countedAt} is not null
    and m.created_at > ${stockCheckLines.countedAt}
), 0)`;

/** The quantity Finish sets for a counted line: the count plus what moved since, never below 0. */
function commitQtyOf(countedQty: number, movedSinceCount: number): number {
  return Math.max(0, countedQty + movedSinceCount);
}

/**
 * Line counts per check: total, counted, differing and changed since the
 * snapshot. `differences` is the open-check definition (a counted line whose
 * commit would write a movement); the caller replaces it for a finished check.
 */
async function progressFor(
  db: Database,
  checkIds: string[],
): Promise<Map<string, CheckProgress>> {
  const result = new Map<string, CheckProgress>();
  if (checkIds.length === 0) return result;
  const rows = await db
    .select({
      checkId: stockCheckLines.checkId,
      total: asNumber(sql`count(*)::int`),
      counted: asNumber(sql`count(${stockCheckLines.countedQty})::int`),
      differences: asNumber(
        sql`(count(*) filter (where case when ${stockChecks.status} = 'open' and ${stockCheckLines.countedQty} is not null then greatest(0, ${stockCheckLines.countedQty} + ${MOVED_SINCE_COUNT}) <> coalesce(${stock.qty}, 0) else false end))::int`,
      ),
      changed: asNumber(
        sql`(count(*) filter (where coalesce(${stock.qty}, 0) <> ${stockCheckLines.expectedQty}))::int`,
      ),
    })
    .from(stockCheckLines)
    .innerJoin(stockChecks, eq(stockChecks.id, stockCheckLines.checkId))
    .leftJoin(
      stock,
      and(
        eq(stock.itemId, stockCheckLines.itemId),
        eq(stock.locationId, stockCheckLines.locationId),
      ),
    )
    .where(inArray(stockCheckLines.checkId, checkIds))
    .groupBy(stockCheckLines.checkId);
  for (const row of rows) {
    result.set(row.checkId, {
      total: row.total,
      counted: row.counted,
      uncounted: row.total - row.counted,
      differences: row.differences,
      changedSinceSnapshot: row.changed,
    });
  }
  return result;
}

const EMPTY_PROGRESS: CheckProgress = {
  total: 0,
  counted: 0,
  uncounted: 0,
  differences: 0,
  changedSinceSnapshot: 0,
};

/** What each check's movements added and removed. */
async function resultsFor(
  db: Database,
  checkIds: string[],
): Promise<Map<string, CheckResult>> {
  const result = new Map<string, CheckResult>();
  if (checkIds.length === 0) return result;
  const rows = await db
    .select({
      checkId: stockMovements.stockCheckId,
      adjusted: asNumber(sql`count(*)::int`),
      added: asNumber(
        sql`coalesce(sum(${stockMovements.delta}) filter (where ${stockMovements.delta} > 0), 0)::bigint`,
      ),
      removed: asNumber(
        sql`coalesce(-sum(${stockMovements.delta}) filter (where ${stockMovements.delta} < 0), 0)::bigint`,
      ),
    })
    .from(stockMovements)
    .where(inArray(stockMovements.stockCheckId, checkIds))
    .groupBy(stockMovements.stockCheckId);
  for (const row of rows) {
    if (row.checkId) {
      result.set(row.checkId, {
        adjusted: row.adjusted,
        totalAdded: row.added,
        totalRemoved: row.removed,
      });
    }
  }
  return result;
}

const NO_RESULT: CheckResult = { adjusted: 0, totalAdded: 0, totalRemoved: 0 };

/** Open: what Finish would change now; committed: what the commit wrote; abandoned: nothing. */
function differencesOf(
  status: StockCheckStatus,
  result: CheckResult,
  open: () => number,
): number {
  if (status === "open") return open();
  return status === "committed" ? result.adjusted : 0;
}

async function findOpenFor(
  db: Database,
  locationId: string,
): Promise<CheckRow | null> {
  const [row] = await db
    .select()
    .from(stockChecks)
    .where(
      and(
        eq(stockChecks.scopeLocationId, locationId),
        eq(stockChecks.status, "open"),
      ),
    );
  return row ?? null;
}

function openConflict(
  check: { id: string; scopeLocationId: string },
  requestedScopeId?: string,
) {
  const overlap =
    requestedScopeId !== undefined &&
    requestedScopeId !== check.scopeLocationId;
  return new ConflictError(
    overlap
      ? "A stock check is already open for a place that overlaps this one"
      : "A stock check is already open for this place",
    {
      details: { checkId: check.id, scopeLocationId: check.scopeLocationId },
    },
  );
}

/**
 * An open check whose scope is the place itself, one of its ancestors or one
 * of its descendants. Two such checks would count the same stock rows, and the
 * second commit would overwrite the first.
 */
async function findOverlappingOpen(
  db: Database,
  locationId: string,
): Promise<CheckRow | null> {
  const rows = rowsOf<{ id: string }>(
    await db.execute(sql`
      with recursive up as (
        select id, parent_id from locations where id = ${locationId}
        union all
        select p.id, p.parent_id from locations p join up u on p.id = u.parent_id
      ), down as (
        select id from locations where id = ${locationId}
        union all
        select l.id from locations l join down d on l.parent_id = d.id
      )
      select c.id from stock_checks c
      where c.status = 'open'
        and (c.scope_location_id in (select id from up)
          or c.scope_location_id in (select id from down))
      order by (c.scope_location_id = ${locationId}) desc, c.started_at
      limit 1
    `),
  );
  const id = rows[0]?.id;
  if (!id) return null;
  const [row] = await db
    .select()
    .from(stockChecks)
    .where(eq(stockChecks.id, id));
  return row ?? null;
}

// --- startCheck ----------------------------------------------------------------------

/**
 * Starts a check over a place and everything inside it, with one line per
 * stock row in the subtree (a row at quantity 0 included: "lives here, empty"),
 * leaving out an archived place and everything beneath it.
 * A scope that is archived, or inside an archived place, is refused with a
 * ConflictError whose `details.reason` is "archived" and `details.id` the
 * nearest archived place (nothing is written); every road to a check, the
 * page, the confirm action and the REST API, passes through here.
 * When the scope, one of its ancestors or one of its descendants already has
 * an open check, throws a ConflictError whose `details.checkId` is that check,
 * so the caller can resume it.
 */
export async function startCheck(
  db: Database,
  input: { scopeLocationId: string; note?: string },
  actor: string,
): Promise<StartedCheck> {
  checkActor(actor);
  const scopeId = requireId(input.scopeLocationId, "location");
  const note = input.note?.trim() || null;
  if (note && note.length > MAX_NOTE_LENGTH) {
    throw new ValidationError(
      `note must be at most ${MAX_NOTE_LENGTH} characters`,
      { details: { field: "note" } },
    );
  }
  try {
    return await transact(db, async (tx) => {
      // The shared side of the tree lock, before any other lock: a merge, a
      // split or a move holds the exclusive side while it looks for open checks
      // and changes the places, so a check cannot start in the middle of one.
      await lockLocationTreeShared(tx);
      const [scope] = await tx
        .select({ id: locations.id })
        .from(locations)
        .where(eq(locations.id, scopeId));
      if (!scope) {
        throw new NotFoundError("Location not found", {
          details: { locationId: scopeId },
        });
      }
      // An archived place, or a place inside one, is not counted: the nearest
      // archived place is named, with the words the place's own page uses.
      const archived = (await ancestorsOf(tx, scopeId)).find((n) => n.archived);
      if (archived) {
        throw new ConflictError(archivedWords(archived.name, "count"), {
          details: {
            reason: "archived",
            id: archived.id,
            scopeLocationId: scopeId,
          },
        });
      }
      // Starts are serialised so two overlapping scopes cannot both slip past
      // the check below (the unique index only covers an identical scope).
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('stock_check_start'))`,
      );
      const existing = await findOverlappingOpen(tx, scopeId);
      if (existing) throw openConflict(existing, scopeId);

      const [created] = await tx
        .insert(stockChecks)
        .values({ scopeLocationId: scopeId, note })
        .returning();
      if (!created) throw new ConflictError("Could not start the check");
      // The walk down the tree stops at an archived place, as the place tree's
      // skipArchived does: a place is archived only when everything in it is at
      // 0, so a line there would count nothing. The scope itself is used as given.
      await tx.execute(sql`
        with recursive sub as (
          select id from locations where id = ${scopeId}
          union all
          select l.id from locations l join sub s on l.parent_id = s.id
          where l.archived_at is null
        )
        insert into stock_check_lines (check_id, item_id, location_id, expected_qty)
        select ${created.id}, s.item_id, s.location_id, s.qty
        from stock s
        join items i on i.id = s.item_id and i.archived_at is null
        where s.location_id in (select id from sub)
      `);
      const [count] = await tx
        .select({ n: asNumber(sql`count(*)::int`) })
        .from(stockCheckLines)
        .where(eq(stockCheckLines.checkId, created.id));
      const header = (await headers(tx, [created])).get(created.id);
      if (!header) throw new ConflictError("Could not start the check");
      return { ...header, lineCount: count?.n ?? 0 };
    });
  } catch (error) {
    // Two starts raced: the second hit the unique index. Report the winner.
    if (
      error instanceof ConflictError &&
      (error.details as { constraint?: string } | undefined)?.constraint ===
        UNIQUE_OPEN_CONSTRAINT
    ) {
      const winner = await findOpenFor(db, scopeId);
      if (winner) throw openConflict(winner);
    }
    throw error;
  }
}

// --- getCheck ------------------------------------------------------------------------

/**
 * The check with its lines grouped by place (compartments in grid order inside
 * their box), each line carrying the snapshot, the count and the quantity in
 * stock right now, plus progress counts.
 */
export async function getCheck(db: Database, id: string): Promise<CheckDetail> {
  requireId(id, "check");
  const [row] = await db
    .select()
    .from(stockChecks)
    .where(eq(stockChecks.id, id));
  if (!row) {
    throw new NotFoundError("Stock check not found", {
      details: { checkId: id },
    });
  }
  const header = (await headers(db, [row])).get(row.id) as CheckHeader;
  const isOpen = row.status === "open";

  const lineRows = await db
    .select({
      itemId: stockCheckLines.itemId,
      itemName: items.name,
      itemSpec: items.spec,
      unit: items.unit,
      itemCode: publicCodes.code,
      locationId: stockCheckLines.locationId,
      expectedQty: stockCheckLines.expectedQty,
      countedQty: stockCheckLines.countedQty,
      countedAt: stockCheckLines.countedAt,
      currentQty: sql<number>`coalesce(${stock.qty}, 0)`.mapWith(Number),
      movedSinceCount: asNumber(isOpen ? MOVED_SINCE_COUNT : sql`0`),
      kind: locations.kind,
      parentId: locations.parentId,
      name: locations.name,
      rowIdx: locations.rowIdx,
      colIdx: locations.colIdx,
      rowSpan: locations.rowSpan,
      colSpan: locations.colSpan,
      parentKind: parentPlace.kind,
      parentGridRows: parentPlace.gridRows,
      parentGridCols: parentPlace.gridCols,
    })
    .from(stockCheckLines)
    .innerJoin(items, eq(items.id, stockCheckLines.itemId))
    .innerJoin(locations, eq(locations.id, stockCheckLines.locationId))
    .leftJoin(parentPlace, eq(parentPlace.id, locations.parentId))
    .leftJoin(publicCodes, eq(publicCodes.itemId, stockCheckLines.itemId))
    .leftJoin(
      stock,
      and(
        eq(stock.itemId, stockCheckLines.itemId),
        eq(stock.locationId, stockCheckLines.locationId),
      ),
    )
    .where(eq(stockCheckLines.checkId, id));

  const placeIds = new Set<string>();
  for (const r of lineRows) {
    placeIds.add(r.locationId);
    if (r.parentId) placeIds.add(r.parentId);
  }
  const infos = await locationInfo(db, [...placeIds]);

  type Entry = {
    group: CheckGroup;
    parentPath: string;
    rowIdx: number;
    colIdx: number;
    name: string;
  };
  const entries = new Map<string, Entry>();
  for (const r of lineRows) {
    let entry = entries.get(r.locationId);
    if (!entry) {
      // A compartment, or a box standing on a bin grid, has a place on its map.
      const isCell =
        r.rowIdx !== null &&
        r.colIdx !== null &&
        isGridSpace(
          { kind: r.kind, rowIdx: r.rowIdx },
          r.parentKind === null
            ? null
            : {
                kind: r.parentKind,
                gridRows: r.parentGridRows,
                gridCols: r.parentGridCols,
              },
        );
      entry = {
        group: {
          locationId: r.locationId,
          path: infos.get(r.locationId)?.path ?? "?",
          code: infos.get(r.locationId)?.code ?? null,
          kind: r.kind,
          grid:
            isCell && r.rowIdx !== null && r.colIdx !== null
              ? {
                  // A compartment is named by its cell ("B2"); a bin by its own
                  // name ("Bin 2"), because its spans count cells of 21 mm.
                  name:
                    r.kind === "compartment"
                      ? spanName({
                          rowIdx: r.rowIdx,
                          colIdx: r.colIdx,
                          rowSpan: r.rowSpan,
                          colSpan: r.colSpan,
                        })
                      : r.name,
                  rowIdx: r.rowIdx,
                  colIdx: r.colIdx,
                  rowSpan: r.rowSpan,
                  colSpan: r.colSpan,
                }
              : null,
          lines: [],
        },
        parentPath: r.parentId ? (infos.get(r.parentId)?.path ?? "") : "",
        rowIdx: r.rowIdx ?? -1,
        colIdx: r.colIdx ?? -1,
        name: r.name,
      };
      entries.set(r.locationId, entry);
    }
    entry.group.lines.push({
      itemId: r.itemId,
      itemCode: r.itemCode ?? null,
      itemName: r.itemName,
      itemSpec: r.itemSpec,
      unit: r.unit,
      locationId: r.locationId,
      expectedQty: r.expectedQty,
      countedQty: r.countedQty,
      countedAt: r.countedAt,
      currentQty: r.currentQty,
      changedSinceSnapshot: isOpen && r.currentQty !== r.expectedQty,
      movedSinceCount: r.movedSinceCount,
      commitQty:
        isOpen && r.countedQty !== null
          ? commitQtyOf(r.countedQty, r.movedSinceCount)
          : null,
    });
  }

  const collator = new Intl.Collator("en", { numeric: true });
  const ordered = [...entries.values()].sort(
    (a, b) =>
      collator.compare(a.parentPath, b.parentPath) ||
      a.rowIdx - b.rowIdx ||
      a.colIdx - b.colIdx ||
      collator.compare(a.name, b.name) ||
      (a.group.locationId < b.group.locationId ? -1 : 1),
  );
  const groups = ordered.map((e) => {
    e.group.lines.sort(
      (a, b) =>
        collator.compare(a.itemName, b.itemName) ||
        collator.compare(a.itemSpec ?? "", b.itemSpec ?? "") ||
        (a.itemId < b.itemId ? -1 : 1),
    );
    return e.group;
  });

  const all = groups.flatMap((g) => g.lines);
  const counted = all.filter((l) => l.countedQty !== null).length;
  const result =
    row.status === "committed"
      ? ((await resultsFor(db, [id])).get(id) ?? NO_RESULT)
      : NO_RESULT;
  const progress: CheckProgress = {
    total: all.length,
    counted,
    uncounted: all.length - counted,
    differences: differencesOf(
      row.status,
      result,
      () =>
        all.filter((l) => l.commitQty !== null && l.commitQty !== l.currentQty)
          .length,
    ),
    changedSinceSnapshot: all.filter((l) => l.changedSinceSnapshot).length,
  };
  return { ...header, progress, result, groups };
}

// --- Counting ------------------------------------------------------------------------

async function editLine(
  db: Database,
  checkId: string,
  ref: LineRef,
  values: { countedQty: number | null },
): Promise<CountedLine> {
  const itemId = requireId(ref.itemId, "item");
  const locationId = requireId(ref.locationId, "location");
  return transact(db, async (tx) => {
    await lockOpenCheck(tx, checkId, "share");
    const [row] = await tx
      .update(stockCheckLines)
      .set({
        countedQty: values.countedQty,
        countedAt: values.countedQty === null ? null : sql`now()`,
      })
      .where(
        and(
          eq(stockCheckLines.checkId, checkId),
          eq(stockCheckLines.itemId, itemId),
          eq(stockCheckLines.locationId, locationId),
        ),
      )
      .returning();
    if (!row) {
      throw new NotFoundError(
        "That item is not on this check at that place; add it as a found item",
        { details: { checkId, itemId, locationId } },
      );
    }
    return toCounted(row);
  });
}

function toCounted(row: typeof stockCheckLines.$inferSelect): CountedLine {
  return {
    itemId: row.itemId,
    locationId: row.locationId,
    expectedQty: row.expectedQty,
    countedQty: row.countedQty,
    countedAt: row.countedAt,
  };
}

/** Records a count for a line of an open check. Repeating it overwrites the earlier count. */
export async function countLine(
  db: Database,
  checkId: string,
  input: LineRef & { countedQty: number },
): Promise<CountedLine> {
  const countedQty = checkQuantity(input.countedQty);
  return editLine(db, checkId, input, { countedQty });
}

/**
 * Counts a line as "the place holds what the system says it holds now": the
 * stock in that place at this moment (0 when there is no row), read in the same
 * transaction, with `countedAt` now. It is not the snapshot: if stock moved
 * since the check started, the commit must not undo that movement. The line's
 * `expectedQty` stays as the snapshot.
 */
export async function markMatches(
  db: Database,
  checkId: string,
  ref: LineRef,
): Promise<CountedLine> {
  const itemId = requireId(ref.itemId, "item");
  const locationId = requireId(ref.locationId, "location");
  return transact(db, async (tx) => {
    await lockOpenCheck(tx, checkId, "share");
    const [current] = await tx
      .select({ qty: stock.qty })
      .from(stock)
      .where(and(eq(stock.itemId, itemId), eq(stock.locationId, locationId)));
    const [row] = await tx
      .update(stockCheckLines)
      .set({ countedQty: current?.qty ?? 0, countedAt: sql`now()` })
      .where(
        and(
          eq(stockCheckLines.checkId, checkId),
          eq(stockCheckLines.itemId, itemId),
          eq(stockCheckLines.locationId, locationId),
        ),
      )
      .returning();
    if (!row) {
      throw new NotFoundError("That item is not on this check at that place", {
        details: { checkId, itemId, locationId },
      });
    }
    return toCounted(row);
  });
}

/** Takes a line back to uncounted. */
export async function clearCount(
  db: Database,
  checkId: string,
  ref: LineRef,
): Promise<CountedLine> {
  return editLine(db, checkId, ref, { countedQty: null });
}

/**
 * Adds something found where it was not expected (expected 0) and counts it.
 * The place must be inside the check's scope and neither archived nor under
 * an archived place, whatever the count. If the item is already a line at that place, the count
 * is overwritten and the snapshot kept.
 */
export async function addFoundItem(
  db: Database,
  checkId: string,
  input: LineRef & { countedQty: number },
): Promise<CountedLine> {
  const itemId = requireId(input.itemId, "item");
  const locationId = requireId(input.locationId, "location");
  const countedQty = checkQuantity(input.countedQty);
  return transact(db, async (tx) => {
    const check = await lockOpenCheck(tx, checkId, "share");
    const [item] = await tx
      .select({ id: items.id })
      .from(items)
      .where(eq(items.id, itemId));
    if (!item) {
      throw new NotFoundError("Item not found", { details: { itemId } });
    }
    const [place] = await tx
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.id, locationId));
    if (!place) {
      throw new NotFoundError("Location not found", {
        details: { locationId },
      });
    }
    const inside = rowsOf<{ id: string }>(
      await tx.execute(sql`
        with recursive up as (
          select id, parent_id from locations where id = ${locationId}
          union all
          select p.id, p.parent_id from locations p join up u on p.id = u.parent_id
        )
        select id from up where id = ${check.scopeLocationId}
      `),
    );
    if (inside.length === 0) {
      throw new ValidationError(
        "That place is outside the area this check covers",
        { details: { checkId, locationId } },
      );
    }
    // A found item is never added in an archived place or under one, whatever
    // the count: such a place holds nothing.
    await assertActiveLocation(tx, locationId);
    const [row] = await tx
      .insert(stockCheckLines)
      .values({
        checkId,
        itemId,
        locationId,
        expectedQty: 0,
        countedQty,
        countedAt: sql`now()`,
      })
      .onConflictDoUpdate({
        target: [
          stockCheckLines.checkId,
          stockCheckLines.itemId,
          stockCheckLines.locationId,
        ],
        set: { countedQty, countedAt: sql`now()` },
      })
      .returning();
    if (!row) throw new ConflictError("Could not record the found item");
    return toCounted(row);
  });
}

// --- commitCheck ---------------------------------------------------------------------

/**
 * Applies the check in one transaction: every counted line gets a "count"
 * movement for the difference between its count and the stock at commit time
 * (nothing is written when they already agree), linked to the check. A count
 * describes the place when it was made, so movements recorded after
 * `counted_at` are kept: the stock is set to the counted number plus those. Uncounted
 * lines are left alone unless `treatUncountedAsZero`, which counts them as 0.
 * If any line fails (for example it would put stock into an archived place)
 * nothing is written and the check stays open.
 */
export async function commitCheck(
  db: Database,
  id: string,
  options: { treatUncountedAsZero?: boolean } = {},
  actor: string,
): Promise<CommitSummary> {
  checkActor(actor);
  const treatUncountedAsZero = options.treatUncountedAsZero === true;
  return transact(db, async (tx) => {
    await lockOpenCheck(tx, id, "update");
    const lines = await tx
      .select({
        itemId: stockCheckLines.itemId,
        locationId: stockCheckLines.locationId,
        expectedQty: stockCheckLines.expectedQty,
        countedQty: stockCheckLines.countedQty,
        currentQty: sql<number>`coalesce(${stock.qty}, 0)`.mapWith(Number),
        // Stock that moved after the line was counted: the count describes the
        // shelf at counted_at, so these movements still apply on top of it.
        movedSinceCount: asNumber(MOVED_SINCE_COUNT),
      })
      .from(stockCheckLines)
      .leftJoin(
        stock,
        and(
          eq(stock.itemId, stockCheckLines.itemId),
          eq(stock.locationId, stockCheckLines.locationId),
        ),
      )
      .where(eq(stockCheckLines.checkId, id))
      // A fixed order keeps two commits from waiting on each other's rows.
      .orderBy(stockCheckLines.locationId, stockCheckLines.itemId);

    const summary: CommitSummary = {
      linesCounted: 0,
      adjusted: 0,
      unchanged: 0,
      totalAdded: 0,
      totalRemoved: 0,
      changedSinceSnapshot: [],
    };
    for (const line of lines) {
      const counted = line.countedQty ?? (treatUncountedAsZero ? 0 : null);
      if (counted === null) {
        // Not compared, but still reported when its stock moved.
        if (line.currentQty !== line.expectedQty) {
          summary.changedSinceSnapshot.push({
            itemId: line.itemId,
            locationId: line.locationId,
            expectedQty: line.expectedQty,
            countedQty: null,
            stockAtCommit: line.currentQty,
          });
        }
        continue;
      }
      // The count as of counted_at plus what was taken out or received since.
      const target =
        line.countedQty === null
          ? counted
          : commitQtyOf(counted, line.movedSinceCount);
      const result = await setCount(
        tx,
        {
          itemId: line.itemId,
          locationId: line.locationId,
          quantity: target,
          reason: "count",
          stockCheckId: id,
        },
        actor,
      );
      summary.linesCounted += 1;
      // setCount reports counted minus the stock it found under its row lock.
      const stockAtCommit = target - result.difference;
      if (result.movement) {
        summary.adjusted += 1;
        if (result.difference > 0) summary.totalAdded += result.difference;
        else summary.totalRemoved += -result.difference;
      } else {
        summary.unchanged += 1;
      }
      if (stockAtCommit !== line.expectedQty) {
        summary.changedSinceSnapshot.push({
          itemId: line.itemId,
          locationId: line.locationId,
          expectedQty: line.expectedQty,
          countedQty: counted,
          stockAtCommit,
        });
      }
    }
    if (treatUncountedAsZero) {
      await tx
        .update(stockCheckLines)
        .set({ countedQty: 0, countedAt: sql`now()` })
        .where(
          and(
            eq(stockCheckLines.checkId, id),
            sql`${stockCheckLines.countedQty} is null`,
          ),
        );
    }
    await tx
      .update(stockChecks)
      .set({ status: "committed", committedAt: sql`now()` })
      .where(eq(stockChecks.id, id));
    return summary;
  });
}

// --- getCheckChanges -----------------------------------------------------------------

/** One movement a check wrote. */
export type CheckChangeRow = {
  itemId: string;
  locationId: string;
  delta: number;
  /** The quantity in that place right after this movement. */
  after: number;
};

/**
 * Every movement a check wrote (`stock_movements.stock_check_id`), oldest
 * first, each with the quantity the place held right after it, summed from the
 * ledger (every movement of that item and place up to and including this one).
 * Read from the ledger by the check's id, so a busy place cannot push a line out.
 */
export async function getCheckChanges(
  db: Database,
  checkId: string,
): Promise<CheckChangeRow[]> {
  requireId(checkId, "check");
  const rows = rowsOf<{
    item_id: string;
    location_id: string;
    delta: number | string;
    after: number | string;
  }>(
    await db.execute(sql`
      select m.item_id, m.location_id, m.delta,
        (select coalesce(sum(x.delta), 0) from stock_movements x
          where x.item_id = m.item_id
            and x.location_id = m.location_id
            and x.id <= m.id) as after
      from stock_movements m
      where m.stock_check_id = ${checkId}
      order by m.id
    `),
  );
  return rows.map((r) => ({
    itemId: r.item_id,
    locationId: r.location_id,
    delta: Number(r.delta),
    after: Number(r.after),
  }));
}

// --- abandonCheck --------------------------------------------------------------------

/** Closes an open check without changing any stock. */
export async function abandonCheck(
  db: Database,
  id: string,
): Promise<CheckHeader> {
  return transact(db, async (tx) => {
    const row = await lockOpenCheck(tx, id, "update");
    const [updated] = await tx
      .update(stockChecks)
      .set({ status: "abandoned" })
      .where(eq(stockChecks.id, id))
      .returning();
    const header = (await headers(tx, [updated ?? row])).get(id);
    if (!header) throw new NotFoundError("Stock check not found");
    return header;
  });
}

// --- listChecks, getOpenCheckFor -----------------------------------------------------

async function withSummaries(
  db: Database,
  rows: CheckRow[],
): Promise<CheckListItem[]> {
  const ids = rows.map((r) => r.id);
  const [heads, progress, results] = await Promise.all([
    headers(db, rows),
    progressFor(db, ids),
    resultsFor(db, ids),
  ]);
  return rows.map((r) => {
    const counts = progress.get(r.id) ?? EMPTY_PROGRESS;
    const result = results.get(r.id) ?? NO_RESULT;
    return {
      ...(heads.get(r.id) as CheckHeader),
      summary: {
        ...counts,
        // The same three-way rule as getCheck's progress.differences.
        differences: differencesOf(r.status, result, () => counts.differences),
        // "Changed since the snapshot" means something only while the check is
        // open: after a commit every adjusted line differs from its snapshot by
        // design, and an abandoned check is no longer compared with anything.
        // getCheck's progress says the same.
        changedSinceSnapshot:
          r.status === "open" ? counts.changedSinceSnapshot : 0,
        ...result,
      },
    };
  });
}

/**
 * `started_at` as UTC text in one fixed layout. `started_at::text` follows the
 * session's DateStyle ("SQL, DMY" gives "27/11/2026 ..."), so a cursor made
 * from it could be refused by decodeCursor on the next page.
 */
const STARTED_AT_TEXT = sql<string>`to_char(${stockChecks.startedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function encodeCursor(startedAt: string, id: string): string {
  return Buffer.from(JSON.stringify([startedAt, id])).toString("base64url");
}

function decodeCursor(cursor: string): { startedAt: string; id: string } {
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    );
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === "string" &&
      typeof parsed[1] === "string" &&
      // The layout STARTED_AT_TEXT writes, or the ISO text older cursors carry.
      /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:\d{2})?)$/.test(
        parsed[0],
      ) &&
      isUuid(parsed[1])
    ) {
      return { startedAt: parsed[0], id: parsed[1] };
    }
  } catch {
    // fall through
  }
  throw new ValidationError("Invalid cursor");
}

/** Checks newest first with each one's scope path and summary. */
export async function listChecks(
  db: Database,
  options: { status?: StockCheckStatus; limit?: number; cursor?: string } = {},
): Promise<{ checks: CheckListItem[]; nextCursor: string | null }> {
  const limit = pageSize(options.limit);
  if (
    options.status !== undefined &&
    !STOCK_CHECK_STATUSES.includes(options.status)
  ) {
    throw new ValidationError(
      `status must be one of ${STOCK_CHECK_STATUSES.join(", ")}`,
    );
  }
  const cursor = options.cursor ? decodeCursor(options.cursor) : null;
  const conditions = [
    options.status ? eq(stockChecks.status, options.status) : undefined,
    cursor
      ? sql`(${stockChecks.startedAt}, ${stockChecks.id}) < (${cursor.startedAt}::timestamptz, ${cursor.id}::uuid)`
      : undefined,
  ].filter((c) => c !== undefined);
  const rows = await db
    .select({
      check: stockChecks,
      startedRaw: STARTED_AT_TEXT,
    })
    .from(stockChecks)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(stockChecks.startedAt), desc(stockChecks.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    checks: await withSummaries(
      db,
      page.map((r) => r.check),
    ),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor(last.startedRaw, last.check.id)
        : null,
  };
}

/** The open check whose scope is exactly this place, or null. */
export async function getOpenCheckFor(
  db: Database,
  locationId: string,
): Promise<CheckListItem | null> {
  if (!isUuid(locationId)) return null;
  const row = await findOpenFor(db, locationId);
  if (!row) return null;
  return (await withSummaries(db, [row]))[0] ?? null;
}
