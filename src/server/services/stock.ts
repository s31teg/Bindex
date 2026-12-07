import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { MOVEMENT_REASONS } from "@/lib/domain";
import { type StockState, stockState } from "@/lib/stock-state";
import { items, locations, stock, stockMovements } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import {
  ConflictError,
  InsufficientStockError,
  isAppError,
  NotFoundError,
  PG_NUMERIC_OUT_OF_RANGE,
  pgErrorInfo,
  translateDbError,
  ValidationError,
} from "@/server/errors";
import { coveringCompartment } from "./hidden-cells";
import { defaultMinQtySql, minQtyInForceSql } from "./minimum";
import { sizeKey } from "./size-order";

/**
 * The stock ledger. Quantity changes only by inserting stock_movements; the
 * database trigger keeps `stock` in step (docs/migrations.md). Every write
 * takes the actor label as its third argument and an optional idempotency key:
 * repeating a key returns the original result and writes nothing.
 *
 * Idempotency keys live on the movements themselves (a unique column), so a
 * race between two identical requests resolves in the database. The second leg
 * of a move is stored as "<key>#2". Undo movements are stored under the
 * reserved key "undo:<movement id>[:<key>]", which is also how "a movement can
 * be undone once" is enforced.
 */

// --- Shared helpers (also used by items.ts and availability.ts) -----------------

/** Rows of a raw `db.execute()` result, whichever driver produced it. */
export function rowsOf<T = Record<string, unknown>>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

/** Largest quantity a single movement or a single place may hold (stock.qty is an int4). */
export const MAX_QUANTITY = 1_000_000_000;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a canonical UUID string. Anything else would fail in PostgreSQL with a raw 22P02. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/**
 * Turns the database failures the constraint mapper in `errors.ts` does not
 * know into domain errors, so none of them reaches an adapter as a 500:
 *
 * - 40P01 (deadlock) and 40001 (serialisation failure): a retryable conflict;
 * - 22003 (numeric value out of range): a validation error;
 * - 22P02 (malformed id or number): a validation error.
 *
 * Everything else goes through `translateDbError`.
 */
export function translateServiceError(error: unknown): unknown {
  if (isAppError(error)) return error;
  if (pgErrorInfo(error)?.code === PG_NUMERIC_OUT_OF_RANGE) {
    return new ValidationError(
      `A quantity is out of range (at most ${MAX_QUANTITY} in one place)`,
      { cause: error },
    );
  }
  return translateDbError(error);
}

/** `db.transaction` with database errors turned into domain errors. */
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

export const PATH_SEPARATOR = " / ";

export type LocationInfo = { path: string; code: string | null };

/**
 * Formatted path ("Garage / Cabinet / Box 01 / B2": every ancestor's name from
 * the root, joined with " / ") and short code for each location, in one query.
 */
export async function locationInfo(
  db: Database,
  ids: readonly string[],
): Promise<Map<string, LocationInfo>> {
  const unique = [...new Set(ids)];
  const result = new Map<string, LocationInfo>();
  if (unique.length === 0) return result;
  const list = sql.join(
    unique.map((id) => sql`${id}`),
    sql`, `,
  );
  const rows = rowsOf<{ leaf: string; path: string; code: string | null }>(
    await db.execute(sql`
      with recursive chain as (
        select l.id as leaf, l.id, l.parent_id, l.name, 0 as depth
        from locations l where l.id in (${list})
        union all
        select c.leaf, p.id, p.parent_id, p.name, c.depth + 1
        from chain c join locations p on p.id = c.parent_id
      ),
      paths as (
        select leaf, string_agg(name, ${PATH_SEPARATOR} order by depth desc) as path
        from chain group by leaf
      )
      select paths.leaf, paths.path, pc.code
      from paths left join public_codes pc on pc.location_id = paths.leaf
    `),
  );
  for (const row of rows) {
    result.set(row.leaf, { path: row.path, code: row.code ?? null });
  }
  return result;
}

async function pathOf(db: Database, locationId: string): Promise<string> {
  return (await locationInfo(db, [locationId])).get(locationId)?.path ?? "?";
}

async function requireItem(db: Database, itemId: string) {
  if (!isUuid(itemId)) {
    throw new NotFoundError("Item not found", { details: { itemId } });
  }
  const [row] = await db
    .select({ id: items.id, name: items.name, spec: items.spec })
    .from(items)
    .where(eq(items.id, itemId));
  if (!row) throw new NotFoundError("Item not found", { details: { itemId } });
  return row;
}

async function requireLocation(db: Database, locationId: string) {
  if (!isUuid(locationId)) {
    throw new NotFoundError("Location not found", { details: { locationId } });
  }
  const [row] = await db
    .select({ id: locations.id })
    .from(locations)
    .where(eq(locations.id, locationId));
  if (!row) {
    throw new NotFoundError("Location not found", { details: { locationId } });
  }
  return row;
}

/** Quantity on hand at one place, locking the row for the rest of the transaction. */
async function lockedQuantity(
  db: Database,
  itemId: string,
  locationId: string,
): Promise<number | null> {
  return (
    (await lockStockRows(db, itemId, [locationId])).get(locationId) ?? null
  );
}

/**
 * Locks an item's stock rows at the given places, always in location-id order,
 * and returns their quantities (a place with no row is absent from the map).
 * Every code path that needs more than one row of an item goes through here,
 * so two transactions can never wait on each other in opposite order (a move
 * A to B against a move B to A, or either against an undo).
 */
async function lockStockRows(
  db: Database,
  itemId: string,
  locationIds: readonly string[],
): Promise<Map<string, number>> {
  const rows = await db
    .select({ locationId: stock.locationId, qty: stock.qty })
    .from(stock)
    .where(
      and(
        eq(stock.itemId, itemId),
        inArray(stock.locationId, [...new Set(locationIds)]),
      ),
    )
    .orderBy(stock.locationId)
    .for("update");
  return new Map(rows.map((r) => [r.locationId, r.qty]));
}

/**
 * Takes the shared side of the location-tree lock. Writes that put stock
 * somewhere hold it until the transaction ends; `archiveLocation` and
 * `moveLocation` take the exclusive side, so a place cannot be archived or
 * moved while stock is arriving in it. Must come before any row lock.
 */
export async function lockLocationTreeShared(db: Database): Promise<void> {
  await db.execute(
    sql`select pg_advisory_xact_lock_shared(hashtext('bindex.locations.tree'))`,
  );
}

/**
 * Throws unless the place exists and neither it nor any ancestor is archived.
 * Call it before stock is written into a place (receiving, counting up,
 * moving in, assigning, placing a new item). It also takes the shared
 * location-tree lock, which closes the race with `archiveLocation`.
 */
export async function assertActiveLocation(
  db: Database,
  locationId: string,
): Promise<void> {
  if (!isUuid(locationId)) {
    throw new NotFoundError("Location not found", { details: { locationId } });
  }
  await lockLocationTreeShared(db);
  const chain = rowsOf<{
    id: string;
    name: string;
    archived: boolean;
    kind: string;
    parent_id: string | null;
    row_idx: number | null;
    col_idx: number | null;
  }>(
    await db.execute(sql`
      with recursive up as (
        select id, parent_id, name, kind, row_idx, col_idx,
               archived_at is not null as archived, 0 as depth
          from locations where id = ${locationId}
        union all
        select p.id, p.parent_id, p.name, p.kind, p.row_idx, p.col_idx,
               p.archived_at is not null, u.depth + 1
          from locations p join up u on p.id = u.parent_id
      )
      select id, name, archived, kind, parent_id, row_idx, col_idx
        from up order by depth
    `),
  );
  if (chain.length === 0) {
    throw new NotFoundError("Location not found", { details: { locationId } });
  }
  const archived = chain.find((node) => node.archived);
  if (archived?.id === locationId && archived.kind === "compartment") {
    // A cell a merge hid: name the compartment that took its place.
    const covering = await coveringCompartment(db, {
      parentId: archived.parent_id,
      rowIdx: archived.row_idx === null ? null : Number(archived.row_idx),
      colIdx: archived.col_idx === null ? null : Number(archived.col_idx),
    });
    if (covering) {
      throw new ConflictError(
        `${archived.name} is part of ${covering.name} now. Put it in ${covering.name}, or split ${covering.name} first.`,
        {
          details: {
            locationId,
            archivedId: archived.id,
            mergedInto: covering,
          },
        },
      );
    }
  }
  if (archived) {
    throw new ConflictError(
      `"${archived.name}" is archived; unarchive it before putting stock in it`,
      { details: { locationId, archivedId: archived.id } },
    );
  }
}

const KEY_PATTERN = /^[A-Za-z0-9._~:-]{1,128}$/;
const RESERVED_KEY_PREFIX = "undo:";

function checkKey(key: string | undefined): string | undefined {
  if (key === undefined) return undefined;
  if (!KEY_PATTERN.test(key) || key.startsWith(RESERVED_KEY_PREFIX)) {
    throw new ValidationError(
      "idempotencyKey must be 1-128 characters of letters, digits and . _ ~ : - and must not start with 'undo:'",
    );
  }
  return key;
}

function checkActor(actor: string): string {
  if (typeof actor !== "string" || actor.trim() === "") {
    throw new ValidationError("An actor is required");
  }
  return actor;
}

function checkInt(
  value: unknown,
  field: string,
  min: number,
  max = MAX_QUANTITY,
): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    const bound =
      min === 0
        ? " of 0 or more"
        : min === 1
          ? " of 1 or more"
          : min < 0
            ? ` between ${min} and ${max}`
            : "";
    const limit = min < 0 ? "" : ` and at most ${max}`;
    throw new ValidationError(
      `${field} must be a whole number${bound}${limit}`,
      {
        details: { field },
      },
    );
  }
  return value;
}

export type MovementRecord = {
  id: number;
  itemId: string;
  locationId: string;
  delta: number;
  reason: (typeof MOVEMENT_REASONS)[number];
  transferId: string | null;
  stockCheckId: string | null;
  note: string | null;
  actor: string;
  idempotencyKey: string | null;
  createdAt: Date;
};

type MovementInsert = typeof stockMovements.$inferInsert;

/** Inserts a ledger row; null when the idempotency key was already used. */
async function insertMovement(
  db: Database,
  values: MovementInsert,
): Promise<MovementRecord | null> {
  try {
    const [row] = await db
      .insert(stockMovements)
      .values(values)
      .onConflictDoNothing({ target: stockMovements.idempotencyKey })
      .returning();
    return row ?? null;
  } catch (error) {
    throw translateDbError(error);
  }
}

async function movementByKey(
  db: Database,
  key: string,
): Promise<MovementRecord | null> {
  const [row] = await db
    .select()
    .from(stockMovements)
    .where(eq(stockMovements.idempotencyKey, key));
  return row ?? null;
}

/**
 * The movement an idempotency key already produced, or null. A caller that
 * chooses the place from the item's stock (the scan screen's take-out takes
 * from the place holding the most) asks first, so a request that is repeated
 * with the same key names the place of the first one even when the stock has
 * moved on, and is answered as a replay instead of refused as a different
 * request.
 */
export async function findMovementByKey(
  db: Database,
  key: string,
): Promise<MovementRecord | null> {
  return movementByKey(db, checkKey(key) ?? key);
}

/** Sum of the ledger at one place up to and including a movement: the quantity it left behind. */
async function quantityAfter(
  db: Database,
  movement: MovementRecord,
): Promise<number> {
  const [row] = await db
    .select({
      total:
        sql<number>`coalesce(sum(${stockMovements.delta}), 0)::bigint`.mapWith(
          Number,
        ),
    })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.itemId, movement.itemId),
        eq(stockMovements.locationId, movement.locationId),
        sql`${stockMovements.id} <= ${movement.id}`,
      ),
    );
  return row?.total ?? 0;
}

function overdraw(
  have: number,
  wanted: number,
  path: string,
  itemId: string,
  locationId: string,
): InsufficientStockError {
  return new InsufficientStockError(`Only ${have} in ${path}`, {
    details: { itemId, locationId, available: have, requested: wanted },
  });
}

function tooMany(
  have: number,
  added: number,
  itemId: string,
  locationId: string,
): ValidationError {
  return new ValidationError(
    `A place holds at most ${MAX_QUANTITY}; there are already ${have}`,
    { details: { itemId, locationId, quantity: have, requested: added } },
  );
}

// --- adjustStock ---------------------------------------------------------------------

export type AdjustStockInput = {
  itemId: string;
  /** May be omitted only when the item has exactly one stock row. */
  locationId?: string;
  /** Positive to add, negative to remove. Never 0. */
  delta: number;
  reason: "receive" | "consume" | "adjust";
  note?: string;
  idempotencyKey?: string;
};

export type AdjustStockResult = {
  movement: MovementRecord;
  /** Quantity at that location after this movement. */
  quantity: number;
  /** True when the idempotency key had been used before and nothing was written. */
  replayed: boolean;
};

async function resolveLocationFor(
  db: Database,
  itemId: string,
  locationId: string | undefined,
): Promise<string> {
  const item = await requireItem(db, itemId);
  if (locationId) {
    await requireLocation(db, locationId);
    return locationId;
  }
  const rows = await db
    .select({ locationId: stock.locationId, qty: stock.qty })
    .from(stock)
    .where(eq(stock.itemId, itemId));
  const only = rows[0];
  if (rows.length === 1 && only) return only.locationId;
  const label = item.spec ? `${item.name} (${item.spec})` : item.name;
  if (rows.length === 0) {
    throw new ValidationError(
      `${label} has no location yet; give a locationId or place it first`,
      { details: { itemId, locations: [] } },
    );
  }
  const infos = await locationInfo(
    db,
    rows.map((r) => r.locationId),
  );
  const listed = rows
    .slice()
    .sort((a, b) => b.qty - a.qty)
    .map((r) => ({
      locationId: r.locationId,
      path: infos.get(r.locationId)?.path ?? "?",
      code: infos.get(r.locationId)?.code ?? null,
      quantity: r.qty,
    }));
  throw new ValidationError(
    `${label} is in ${rows.length} places; say which: ${listed
      .map((l) => `${l.path} (${l.quantity})`)
      .join(", ")}`,
    { details: { itemId, locations: listed } },
  );
}

async function replayOne(
  db: Database,
  existing: MovementRecord,
  expected: { itemId: string; locationId?: string; delta: number },
): Promise<AdjustStockResult> {
  if (
    existing.itemId !== expected.itemId ||
    existing.delta !== expected.delta ||
    (expected.locationId !== undefined &&
      existing.locationId !== expected.locationId)
  ) {
    throw new ConflictError(
      "That idempotency key was already used for a different request",
      { details: { idempotencyKey: existing.idempotencyKey } },
    );
  }
  return {
    movement: existing,
    quantity: await quantityAfter(db, existing),
    replayed: true,
  };
}

export async function adjustStock(
  db: Database,
  input: AdjustStockInput,
  actor: string,
): Promise<AdjustStockResult> {
  checkActor(actor);
  const key = checkKey(input.idempotencyKey);
  const delta = checkInt(input.delta, "delta", -MAX_QUANTITY);
  if (delta === 0) throw new ValidationError("delta must not be 0");
  if (!["receive", "consume", "adjust"].includes(input.reason)) {
    throw new ValidationError("reason must be receive, consume or adjust");
  }
  if (input.reason === "receive" && delta < 0) {
    throw new ValidationError("A receive must add stock (delta above 0)");
  }
  if (input.reason === "consume" && delta > 0) {
    throw new ValidationError("A consume must remove stock (delta below 0)");
  }

  return transact(db, async (tx) => {
    if (key) {
      const existing = await movementByKey(tx, key);
      if (existing) {
        return replayOne(tx, existing, {
          itemId: input.itemId,
          locationId: input.locationId,
          delta,
        });
      }
    }
    const locationId = await resolveLocationFor(
      tx,
      input.itemId,
      input.locationId,
    );
    // Stock must not arrive in an archived place (and takes the shared tree lock).
    if (delta > 0) await assertActiveLocation(tx, locationId);
    const have = await lockedQuantity(tx, input.itemId, locationId);
    if (key) {
      // An identical request may have committed while this one waited for the row.
      const existing = await movementByKey(tx, key);
      if (existing) {
        return replayOne(tx, existing, {
          itemId: input.itemId,
          locationId,
          delta,
        });
      }
    }
    if (delta < 0 && (have ?? 0) + delta < 0) {
      throw overdraw(
        have ?? 0,
        -delta,
        await pathOf(tx, locationId),
        input.itemId,
        locationId,
      );
    }
    if (delta > 0 && (have ?? 0) + delta > MAX_QUANTITY) {
      throw tooMany(have ?? 0, delta, input.itemId, locationId);
    }
    const movement = await insertMovement(tx, {
      itemId: input.itemId,
      locationId,
      delta,
      reason: input.reason,
      note: input.note?.trim() || null,
      actor,
      idempotencyKey: key ?? null,
    });
    if (!movement) {
      // Lost a race with an identical request that committed first.
      const existing = key ? await movementByKey(tx, key) : null;
      if (existing) {
        return replayOne(tx, existing, {
          itemId: input.itemId,
          locationId,
          delta,
        });
      }
      throw new ConflictError("Could not record the movement");
    }
    return {
      movement,
      quantity: (have ?? 0) + delta,
      replayed: false,
    };
  });
}

// --- setCount --------------------------------------------------------------------------

export type SetCountInput = {
  itemId: string;
  locationId: string;
  /** The quantity actually counted. */
  quantity: number;
  /** Defaults to "count" inside a stock check and "adjust" otherwise. */
  reason?: "adjust" | "count";
  stockCheckId?: string;
  note?: string;
  idempotencyKey?: string;
};

export type SetCountResult = {
  /** Null when the count already matched and nothing was written. */
  movement: MovementRecord | null;
  quantity: number;
  /** Counted minus what the system had (0 when nothing changed). */
  difference: number;
  replayed: boolean;
};

/**
 * A repeated key must repeat the same count: same item, place and quantity.
 * (A count that already matched writes no movement, so it has no key to
 * replay; repeating it simply reports the no-op again.)
 */
async function replayCount(
  db: Database,
  existing: MovementRecord,
  expected: { itemId: string; locationId: string; quantity: number },
): Promise<SetCountResult> {
  const after = await quantityAfter(db, existing);
  if (
    existing.itemId !== expected.itemId ||
    existing.locationId !== expected.locationId ||
    (existing.reason !== "adjust" && existing.reason !== "count") ||
    after !== expected.quantity
  ) {
    throw new ConflictError(
      "That idempotency key was already used for a different request",
      { details: { idempotencyKey: existing.idempotencyKey } },
    );
  }
  return {
    movement: existing,
    quantity: after,
    difference: existing.delta,
    replayed: true,
  };
}

/**
 * Sets the quantity at one place to what was counted, by writing one movement
 * for the difference. A count that already matches writes nothing (and so is
 * not recorded: `movement` is null). Counting up in an archived place (or one
 * under an archived place) is refused; counting down there is fine.
 */
export async function setCount(
  db: Database,
  input: SetCountInput,
  actor: string,
): Promise<SetCountResult> {
  checkActor(actor);
  const key = checkKey(input.idempotencyKey);
  const quantity = checkInt(input.quantity, "quantity", 0);
  const reason = input.reason ?? (input.stockCheckId ? "count" : "adjust");
  if (reason !== "adjust" && reason !== "count") {
    throw new ValidationError("reason must be adjust or count");
  }

  return transact(db, async (tx) => {
    const expected = {
      itemId: input.itemId,
      locationId: input.locationId,
      quantity,
    };
    if (key) {
      const existing = await movementByKey(tx, key);
      if (existing) return replayCount(tx, existing, expected);
    }
    await requireItem(tx, input.itemId);
    await requireLocation(tx, input.locationId);
    await lockLocationTreeShared(tx);
    const have =
      (await lockedQuantity(tx, input.itemId, input.locationId)) ?? 0;
    if (key) {
      // An identical request may have committed while this one waited for the row.
      const existing = await movementByKey(tx, key);
      if (existing) return replayCount(tx, existing, expected);
    }
    const difference = quantity - have;
    if (difference === 0) {
      return { movement: null, quantity: have, difference: 0, replayed: false };
    }
    // Counting up puts stock into the place; a count down never does.
    if (difference > 0) await assertActiveLocation(tx, input.locationId);
    const movement = await insertMovement(tx, {
      itemId: input.itemId,
      locationId: input.locationId,
      delta: difference,
      reason,
      stockCheckId: input.stockCheckId ?? null,
      note: input.note?.trim() || null,
      actor,
      idempotencyKey: key ?? null,
    });
    if (!movement) {
      const existing = key ? await movementByKey(tx, key) : null;
      if (existing) return replayCount(tx, existing, expected);
      throw new ConflictError("Could not record the count");
    }
    return { movement, quantity, difference, replayed: false };
  });
}

// --- moveStock -------------------------------------------------------------------------

export type MoveStockInput = {
  itemId: string;
  fromLocationId: string;
  toLocationId: string;
  quantity: number;
  /** When the whole quantity moves, delete the emptied source row instead of leaving it at 0. */
  removeEmptySource?: boolean;
  note?: string;
  idempotencyKey?: string;
};

export type MoveStockResult = {
  transferId: string;
  quantity: number;
  from: { locationId: string; quantity: number };
  to: { locationId: string; quantity: number };
  /** The two legs: first the removal, then the addition. */
  movements: [MovementRecord, MovementRecord];
  replayed: boolean;
};

async function stockRow(db: Database, itemId: string, locationId: string) {
  const [row] = await db
    .select({ qty: stock.qty })
    .from(stock)
    .where(and(eq(stock.itemId, itemId), eq(stock.locationId, locationId)));
  return row?.qty ?? 0;
}

async function transferLegs(
  db: Database,
  transferId: string,
): Promise<[MovementRecord, MovementRecord] | null> {
  const legs = await db
    .select()
    .from(stockMovements)
    .where(eq(stockMovements.transferId, transferId))
    .orderBy(stockMovements.id);
  const [first, second] = legs;
  return legs.length === 2 && first && second ? [first, second] : null;
}

export async function moveStock(
  db: Database,
  input: MoveStockInput,
  actor: string,
): Promise<MoveStockResult> {
  checkActor(actor);
  const key = checkKey(input.idempotencyKey);
  const quantity = checkInt(input.quantity, "quantity", 1);
  if (input.fromLocationId === input.toLocationId) {
    throw new ValidationError("Source and destination are the same place");
  }

  const replay = async (
    tx: Database,
    first: MovementRecord,
  ): Promise<MoveStockResult> => {
    const legs = first.transferId
      ? await transferLegs(tx, first.transferId)
      : null;
    if (
      !legs ||
      first.itemId !== input.itemId ||
      first.locationId !== input.fromLocationId ||
      legs[1].locationId !== input.toLocationId ||
      -first.delta !== quantity
    ) {
      throw new ConflictError(
        "That idempotency key was already used for a different request",
      );
    }
    return {
      transferId: legs[0].transferId as string,
      quantity,
      from: {
        locationId: input.fromLocationId,
        quantity: await stockRow(tx, input.itemId, input.fromLocationId),
      },
      to: {
        locationId: input.toLocationId,
        quantity: await stockRow(tx, input.itemId, input.toLocationId),
      },
      movements: legs,
      replayed: true,
    };
  };

  return transact(db, async (tx) => {
    if (key) {
      const existing = await movementByKey(tx, key);
      if (existing) return replay(tx, existing);
    }
    await requireItem(tx, input.itemId);
    await requireLocation(tx, input.fromLocationId);
    // Stock may leave an archived place but must not arrive in one.
    await assertActiveLocation(tx, input.toLocationId);
    // Lock both rows in one fixed order (by location id, whichever is the
    // source), so a move A to B and a move B to A cannot deadlock.
    const locked = await lockStockRows(tx, input.itemId, [
      input.fromLocationId,
      input.toLocationId,
    ]);
    if (key) {
      // An identical request may have committed while this one waited for the rows.
      const existing = await movementByKey(tx, key);
      if (existing) return replay(tx, existing);
    }
    const have = locked.get(input.fromLocationId) ?? 0;
    if (have < quantity) {
      throw overdraw(
        have,
        quantity,
        await pathOf(tx, input.fromLocationId),
        input.itemId,
        input.fromLocationId,
      );
    }
    const there = locked.get(input.toLocationId) ?? 0;
    if (there + quantity > MAX_QUANTITY) {
      throw tooMany(there, quantity, input.itemId, input.toLocationId);
    }
    const transferId = randomUUID();
    const note = input.note?.trim() || null;
    const out = await insertMovement(tx, {
      itemId: input.itemId,
      locationId: input.fromLocationId,
      delta: -quantity,
      reason: "move",
      transferId,
      note,
      actor,
      idempotencyKey: key ?? null,
    });
    if (!out) {
      const existing = key ? await movementByKey(tx, key) : null;
      if (existing) return replay(tx, existing);
      throw new ConflictError("Could not record the move");
    }
    const inn = await insertMovement(tx, {
      itemId: input.itemId,
      locationId: input.toLocationId,
      delta: quantity,
      reason: "move",
      transferId,
      note,
      actor,
      idempotencyKey: key ? `${key}#2` : null,
    });
    if (!inn) throw new ConflictError("Could not record the move");

    let fromQty = have - quantity;
    if (input.removeEmptySource && fromQty === 0) {
      await tx
        .delete(stock)
        .where(
          and(
            eq(stock.itemId, input.itemId),
            eq(stock.locationId, input.fromLocationId),
            eq(stock.qty, 0),
          ),
        );
      fromQty = 0;
    }
    return {
      transferId,
      quantity,
      from: { locationId: input.fromLocationId, quantity: fromQty },
      to: {
        locationId: input.toLocationId,
        quantity: await stockRow(tx, input.itemId, input.toLocationId),
      },
      movements: [out, inn],
      replayed: false,
    };
  });
}

// --- assign / unassign -------------------------------------------------------------------

export type Placement = {
  itemId: string;
  locationId: string;
  quantity: number;
  /** False when the item already lived there. */
  created: boolean;
};

/** Says an item lives at a place (a stock row with quantity 0). Idempotent. */
export async function assignLocation(
  db: Database,
  itemId: string,
  locationId: string,
): Promise<Placement> {
  return transact(db, async (tx) => {
    await requireItem(tx, itemId);
    // Not into an archived place, where the item would be hidden from the tree.
    await assertActiveLocation(tx, locationId);
    const inserted = await tx
      .insert(stock)
      .values({ itemId, locationId, qty: 0 })
      .onConflictDoNothing()
      .returning({ qty: stock.qty });
    if (inserted.length > 0) {
      return { itemId, locationId, quantity: 0, created: true };
    }
    return {
      itemId,
      locationId,
      quantity: await stockRow(tx, itemId, locationId),
      created: false,
    };
  });
}

/** Removes an empty "lives here" row. Refused while any quantity is left. */
export async function unassignLocation(
  db: Database,
  itemId: string,
  locationId: string,
): Promise<void> {
  return transact(db, async (tx) => {
    const have =
      isUuid(itemId) && isUuid(locationId)
        ? await lockedQuantity(tx, itemId, locationId)
        : null;
    if (have === null) {
      throw new NotFoundError("That item is not assigned to that location", {
        details: { itemId, locationId },
      });
    }
    if (have > 0) {
      throw new ConflictError(
        `Still ${have} in ${await pathOf(tx, locationId)}; move or use them first`,
        { details: { itemId, locationId, quantity: have } },
      );
    }
    await tx
      .delete(stock)
      .where(
        and(
          eq(stock.itemId, itemId),
          eq(stock.locationId, locationId),
          eq(stock.qty, 0),
        ),
      );
  });
}

// --- undoMovement -------------------------------------------------------------------------

export type UndoResult = {
  /** The movements this one reverses (both legs of a transfer). */
  undone: number[];
  /** The compensating movements written. */
  movements: MovementRecord[];
  replayed: boolean;
};

const undoKey = (id: number, key?: string) =>
  key ? `undo:${id}:${key}` : `undo:${id}`;

/**
 * Undo movements written for any of these movements. An undo is stored under
 * "undo:<id>" or "undo:<id>:<caller key>" and always on the same item as the
 * movement it reverses, so the lookup is narrowed by item and rides the
 * (item_id, created_at) index. A prefix match on the key itself cannot use the
 * unique index unless the database collation is "C", and a range rewrite of it
 * is wrong under other collations.
 */
async function existingUndos(
  db: Database,
  itemId: string,
  ids: number[],
): Promise<MovementRecord[]> {
  const keys = ids.flatMap((id) => [
    sql`${stockMovements.idempotencyKey} = ${`undo:${id}`}`,
    sql`${stockMovements.idempotencyKey} like ${`undo:${id}:%`}`,
  ]);
  return db
    .select()
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.itemId, itemId),
        sql`(${sql.join(keys, sql` or `)})`,
      ),
    )
    .orderBy(stockMovements.id);
}

/**
 * Whether an undo of this movement is in the ledger, whoever wrote it (the scan screen's pop-up, the item's page, the
 * API). Writes nothing. A caller that answers a repeated idempotency key as its first press asks this before it says
 * the stock was taken: a movement that was put back is not one. The movement's row is locked FOR SHARE first, and an
 * undo locks it FOR UPDATE, so inside the caller's transaction the two take turns: an undo already under way is
 * waited for and then seen, and one that starts later waits until the caller has answered.
 */
export async function movementWasUndone(
  db: Database,
  movement: MovementRecord,
): Promise<boolean> {
  await db
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .where(eq(stockMovements.id, movement.id))
    .for("share");
  return (await existingUndos(db, movement.itemId, [movement.id])).length > 0;
}

/**
 * Reverses a movement with new movements (the ledger is never edited). A
 * transfer is reversed as a whole. Refused when it would take a place below 0,
 * when the movement was already undone, and for a movement that is itself an
 * undo.
 */
export async function undoMovement(
  db: Database,
  movementId: number,
  actor: string,
  options: { idempotencyKey?: string } = {},
): Promise<UndoResult> {
  checkActor(actor);
  const key = checkKey(options.idempotencyKey);
  checkInt(movementId, "movementId", 1, Number.MAX_SAFE_INTEGER);

  return transact(db, async (tx) => {
    const [target] = await tx
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.id, movementId));
    if (!target) {
      throw new NotFoundError("Movement not found", {
        details: { movementId },
      });
    }
    if (target.idempotencyKey?.startsWith(RESERVED_KEY_PREFIX)) {
      throw new ConflictError("That movement is itself an undo");
    }
    const legs = target.transferId
      ? await tx
          .select()
          .from(stockMovements)
          .where(eq(stockMovements.transferId, target.transferId))
          .orderBy(stockMovements.id)
      : [target];
    const legIds = legs.map((leg) => leg.id);

    // Serialise concurrent undos of the same movement.
    await tx
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(inArray(stockMovements.id, legIds))
      .orderBy(stockMovements.id)
      .for("update");

    const done = await existingUndos(tx, target.itemId, legIds);
    if (done.length > 0) {
      const mine = key
        ? done.filter((m) =>
            legIds.some((id) => m.idempotencyKey === undoKey(id, key)),
          )
        : [];
      if (key && mine.length === legIds.length) {
        return { undone: legIds, movements: mine, replayed: true };
      }
      throw new ConflictError("That movement was already undone", {
        details: { movementId },
      });
    }

    // Check every affected place before writing anything.
    const byPlace = new Map<string, number>();
    for (const leg of legs) {
      byPlace.set(
        leg.locationId,
        (byPlace.get(leg.locationId) ?? 0) - leg.delta,
      );
    }
    // Putting stock back must not put it into an archived place.
    for (const [locationId, change] of byPlace) {
      if (change > 0) await assertActiveLocation(tx, locationId);
    }
    // Lock every affected row in the same order moveStock uses.
    const locked = await lockStockRows(tx, target.itemId, [...byPlace.keys()]);
    for (const [locationId, change] of [...byPlace].sort(([a], [b]) =>
      a < b ? -1 : 1,
    )) {
      const have = locked.get(locationId) ?? 0;
      if (have + change < 0) {
        throw new InsufficientStockError(
          `Cannot undo: only ${have} left in ${await pathOf(tx, locationId)}`,
          {
            details: {
              itemId: target.itemId,
              locationId,
              available: have,
              requested: -change,
            },
          },
        );
      }
      if (have + change > MAX_QUANTITY) {
        throw tooMany(have, change, target.itemId, locationId);
      }
    }

    const transferId = target.transferId ? randomUUID() : null;
    const written: MovementRecord[] = [];
    for (const leg of legs) {
      const row = await insertMovement(tx, {
        itemId: leg.itemId,
        locationId: leg.locationId,
        delta: -leg.delta,
        reason: transferId ? "move" : "adjust",
        transferId,
        note: `Undo of movement #${leg.id}`,
        actor,
        idempotencyKey: undoKey(leg.id, key),
      });
      if (!row) throw new ConflictError("That movement was already undone");
      written.push(row);
    }
    return { undone: legIds, movements: written, replayed: false };
  });
}

// --- listMovements ---------------------------------------------------------------------------

export type MovementView = MovementRecord & {
  itemName: string;
  itemSpec: string | null;
  locationPath: string;
  /** True once an undo has been written for it. */
  undone: boolean;
  /** True for a movement written by undoMovement. */
  isUndo: boolean;
};

const DEFAULT_PAGE = 30;
const MAX_PAGE = 100;

function pageSize(limit: number | undefined, fallback = DEFAULT_PAGE): number {
  if (limit === undefined) return fallback;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new ValidationError("limit must be a whole number of 1 or more");
  }
  return Math.min(limit, MAX_PAGE);
}

/** Movements newest first, with the item and place names filled in. */
export async function listMovements(
  db: Database,
  options: {
    itemId?: string;
    locationId?: string;
    limit?: number;
    cursor?: string;
  } = {},
): Promise<{ movements: MovementView[]; nextCursor: string | null }> {
  const limit = pageSize(options.limit);
  let before: number | undefined;
  if (options.cursor !== undefined) {
    if (!/^\d{1,15}$/.test(options.cursor)) {
      throw new ValidationError("Invalid cursor");
    }
    before = Number(options.cursor);
  }
  for (const [field, value] of [
    ["itemId", options.itemId],
    ["locationId", options.locationId],
  ] as const) {
    if (value !== undefined && !isUuid(value)) {
      throw new ValidationError(`${field} must be a valid id`, {
        details: { field },
      });
    }
  }
  const conditions = [
    options.itemId ? eq(stockMovements.itemId, options.itemId) : undefined,
    options.locationId
      ? eq(stockMovements.locationId, options.locationId)
      : undefined,
    before !== undefined ? lt(stockMovements.id, before) : undefined,
  ].filter((c) => c !== undefined);

  const rows = await db
    .select({
      movement: stockMovements,
      itemName: items.name,
      itemSpec: items.spec,
      // An undo sits on the same item, so the item index narrows the search;
      // a prefix match on the key alone would scan the whole ledger per row.
      undone: sql<boolean>`exists (
        select 1 from stock_movements u
        where u.item_id = ${stockMovements.itemId}
          and (u.idempotency_key = 'undo:' || ${stockMovements.id}::text
            or u.idempotency_key like 'undo:' || ${stockMovements.id}::text || ':%')
      )`,
    })
    .from(stockMovements)
    .innerJoin(items, eq(items.id, stockMovements.itemId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(stockMovements.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const infos = await locationInfo(
    db,
    page.map((r) => r.movement.locationId),
  );
  const movements = page.map((r) => ({
    ...r.movement,
    itemName: r.itemName,
    itemSpec: r.itemSpec,
    locationPath: infos.get(r.movement.locationId)?.path ?? "?",
    undone: r.undone === true,
    isUndo: r.movement.idempotencyKey?.startsWith(RESERVED_KEY_PREFIX) ?? false,
  }));
  const last = movements.at(-1);
  return {
    movements,
    nextCursor: hasMore && last ? String(last.id) : null,
  };
}

// --- lowStock, reorderList -------------------------------------------------------------------

export type LowStockItem = {
  itemId: string;
  code: string | null;
  name: string;
  spec: string | null;
  unit: string;
  quantity: number;
  /** The item's own minimum; null for a part listed by the default minimum. */
  minQty: number | null;
  /** The minimum the item is listed and judged on (never null in this list). */
  minQtyInForce: number;
  state: StockState;
};

type LowRow = {
  id: string;
  code: string | null;
  name: string;
  spec: string | null;
  unit: string;
  qty: number;
  min_qty: number | null;
  min_in_force: number | null;
  p_supplier: string | null;
  p_product_name: string | null;
  p_product_code: string | null;
  p_url: string | null;
  p_pack_qty: number | null;
  p_price_minor: number | null;
  p_currency: string | null;
};

/**
 * Packs to order to get back above the minimum in force: ceil(max(1, min - have + 1) / pack).
 * 0 for an item that is already above its minimum in force (or above 0 when
 * none is in force): nothing needs buying. Null when no pack size is known.
 */
export function packsToBuy(
  minQty: number | null | undefined,
  quantity: number,
  packQty: number | null | undefined,
): number | null {
  if (!packQty || packQty < 1) return null;
  if (quantity > (minQty ?? 0)) return 0;
  const wanted = Math.max(1, (minQty ?? 0) - quantity + 1);
  return Math.ceil(wanted / packQty);
}

async function itemsWithSupplier(
  db: Database,
  options: { onlyLow: boolean; limit?: number },
): Promise<LowRow[]> {
  // The default minimum joins as one row (`dm.d`), so no sub-select sits in
  // the window or the ORDER BY, and the shortage is written once.
  const minInForce = minQtyInForceSql(sql`i.kind`, sql`i.min_qty`, sql`dm.d`);
  const shortage = sql`(coalesce(q.qty, 0) - coalesce(${minInForce}, 0))`;
  const lowCondition = options.onlyLow
    ? sql`and ${minInForce} is not null and coalesce(q.qty, 0) <= ${minInForce}`
    : sql``;
  const limit = options.limit ? sql`limit ${options.limit}` : sql``;
  // Items as short as each other and of one name go by size. The key is worked
  // out only for those, not for all. The cost grows with how many items tie on
  // both: on PostgreSQL 14, 5000 empty items of 300 names (about 17 to a name,
  // a third with a minimum) take about 50 ms against about 11 ms without the
  // size; a list where few items share a name and a shortage costs almost
  // nothing more.
  const tiedSizeKey = sql`case when count(*) over (
        partition by ${shortage}, lower(i.name)
      ) > 1 then ${sizeKey(sql`i.spec_norm`)} end`;
  return rowsOf<LowRow>(
    await db.execute(sql`
      select i.id, pc.code, i.name, i.spec, i.unit,
             coalesce(q.qty, 0)::bigint as qty, i.min_qty,
             ${minInForce} as min_in_force,
             sl.supplier as p_supplier, sl.product_name as p_product_name,
             sl.product_code as p_product_code, sl.url as p_url,
             sl.pack_qty as p_pack_qty, sl.price_minor as p_price_minor,
             sl.currency as p_currency
      from items i
      cross join (select ${defaultMinQtySql} as d) dm
      left join (select item_id, sum(qty)::bigint as qty from stock group by item_id) q
        on q.item_id = i.id
      left join public_codes pc on pc.item_id = i.id
      left join lateral (
        select * from supplier_links s
        where s.item_id = i.id
        order by s.is_primary desc, s.created_at, s.id
        limit 1
      ) sl on true
      where i.archived_at is null ${lowCondition}
      order by ${shortage} asc, lower(i.name),
               ${tiedSizeKey}, i.id
      ${limit}
    `),
  );
}

/** Items at or below their minimum in force, worst first; items as short as each other go by name, then by size. Items with no minimum in force are never listed. */
export async function lowStock(
  db: Database,
  options: { limit?: number } = {},
): Promise<LowStockItem[]> {
  const rows = await itemsWithSupplier(db, {
    onlyLow: true,
    limit: pageSize(options.limit, MAX_PAGE),
  });
  return rows.map((r) => {
    const quantity = Number(r.qty);
    const minQtyInForce = Number(r.min_in_force);
    return {
      itemId: r.id,
      code: r.code,
      name: r.name,
      spec: r.spec,
      unit: r.unit,
      quantity,
      minQty: r.min_qty === null ? null : Number(r.min_qty),
      minQtyInForce,
      state: stockState(quantity, minQtyInForce),
    };
  });
}

export type ReorderLine = Omit<LowStockItem, "minQty" | "minQtyInForce"> & {
  minQty: number | null;
  minQtyInForce: number | null;
  supplier: {
    supplier: string;
    productName: string | null;
    productCode: string | null;
    url: string;
    packQty: number | null;
    priceMinor: number | null;
    currency: string | null;
  } | null;
  packQty: number | null;
  /** Null when no pack size is known; 0 when the item is above its minimum in force. */
  packsToBuy: number | null;
};

/**
 * Reorder list: with `onlyLow` (the default) the items at or below their
 * minimum in force; without it every active item. Each line carries the primary supplier
 * link, if any. Lines with no supplier are kept so the person can add one.
 */
export async function reorderList(
  db: Database,
  options: { onlyLow?: boolean } = {},
): Promise<ReorderLine[]> {
  const rows = await itemsWithSupplier(db, {
    onlyLow: options.onlyLow ?? true,
  });
  return rows.map((r) => {
    const quantity = Number(r.qty);
    const minQty = r.min_qty === null ? null : Number(r.min_qty);
    const minQtyInForce =
      r.min_in_force === null ? null : Number(r.min_in_force);
    const packQty = r.p_pack_qty === null ? null : Number(r.p_pack_qty);
    return {
      itemId: r.id,
      code: r.code,
      name: r.name,
      spec: r.spec,
      unit: r.unit,
      quantity,
      minQty,
      minQtyInForce,
      state: stockState(quantity, minQtyInForce),
      supplier: r.p_url
        ? {
            supplier: r.p_supplier ?? "",
            productName: r.p_product_name,
            productCode: r.p_product_code,
            url: r.p_url,
            packQty,
            priceMinor:
              r.p_price_minor === null ? null : Number(r.p_price_minor),
            currency: r.p_currency ? r.p_currency.trim() : null,
          }
        : null,
      packQty,
      packsToBuy: packsToBuy(minQtyInForce, quantity, packQty),
    };
  });
}
