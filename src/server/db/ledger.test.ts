import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  assertNoDrift,
  expectDbError,
  resetData,
  rowsOf,
  setupTestDb,
} from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../test/helpers/factories";
import {
  InsufficientStockError,
  pgErrorInfo,
  translateDbError,
} from "../errors";
import { stock, stockDrift, stockMovements } from "./schema";

const t = setupTestDb();

async function qtyOf(
  itemId: string,
  locationId: string,
): Promise<number | undefined> {
  const [row] = await t.db
    .select({ qty: stock.qty })
    .from(stock)
    .where(
      sql`${stock.itemId} = ${itemId} and ${stock.locationId} = ${locationId}`,
    );
  return row?.qty;
}

describe("ledger trigger", () => {
  it("creates the stock row on the first movement", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    expect(await qtyOf(item.id, place.id)).toBeUndefined();
    await makeMovement(t.db, item.id, place.id, 25, { reason: "initial" });
    expect(await qtyOf(item.id, place.id)).toBe(25);
  });

  it("adds later movements to the same row and bumps updated_at", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 10);
    const [before] = await t.db
      .select()
      .from(stock)
      .where(eq(stock.itemId, item.id));
    await new Promise((done) => setTimeout(done, 15));
    await makeMovement(t.db, item.id, place.id, -4);
    await makeMovement(t.db, item.id, place.id, 1);
    const rows = await t.db
      .select()
      .from(stock)
      .where(eq(stock.itemId, item.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.qty).toBe(7);
    expect(rows[0]?.updatedAt.getTime()).toBeGreaterThan(
      before?.updatedAt.getTime() ?? 0,
    );
  });

  it("keeps separate rows per location", async () => {
    const item = await makeItem(t.db);
    const a = await makeLocation(t.db);
    const b = await makeLocation(t.db);
    await makeMovement(t.db, item.id, a.id, 5);
    await makeMovement(t.db, item.id, b.id, 3);
    expect(await qtyOf(item.id, a.id)).toBe(5);
    expect(await qtyOf(item.id, b.id)).toBe(3);
  });

  it("can take stock down to exactly zero and keeps the row", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 5);
    await makeMovement(t.db, item.id, place.id, -5);
    expect(await qtyOf(item.id, place.id)).toBe(0);
  });

  it("rejects an overdraw and writes nothing", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 3);
    const error = await makeMovement(t.db, item.id, place.id, -4).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).not.toBeNull();
    expect(pgErrorInfo(error)).toMatchObject({
      code: "23514",
      constraint: "stock_qty_non_negative",
    });
    expect(translateDbError(error)).toBeInstanceOf(InsufficientStockError);
    expect(await qtyOf(item.id, place.id)).toBe(3);
    const ledger = await t.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.itemId, item.id));
    expect(ledger.map((row) => row.delta)).toEqual([3]);
  });

  it("applies concurrent first movements without losing any", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await Promise.all(
      Array.from({ length: 12 }, () =>
        makeMovement(t.db, item.id, place.id, 2),
      ),
    );
    expect(await qtyOf(item.id, place.id)).toBe(24);
  });

  it("rejects a removal from a place the item was never in", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await expect(makeMovement(t.db, item.id, place.id, -1)).rejects.toThrow();
    expect(await qtyOf(item.id, place.id)).toBeUndefined();
    const ledger = await t.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.itemId, item.id));
    expect(ledger).toHaveLength(0);
  });

  it("rolls the ledger row back with a failed transaction", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 2);
    await expect(
      t.db.transaction(async (tx) => {
        await makeMovement(tx, item.id, place.id, 5);
        await makeMovement(tx, item.id, place.id, -100);
      }),
    ).rejects.toThrow();
    expect(await qtyOf(item.id, place.id)).toBe(2);
  });

  it("rejects a zero delta and an unknown reason", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await expect(makeMovement(t.db, item.id, place.id, 0)).rejects.toThrow();
    await expect(
      t.db.execute(
        sql`insert into stock_movements (item_id, location_id, delta, reason, actor) values (${item.id}, ${place.id}, 1, 'steal', 'user:test')`,
      ),
    ).rejects.toThrow();
  });

  it("makes a repeated idempotency key fail instead of double counting", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 4, { idempotencyKey: "req-1" });
    await expect(
      makeMovement(t.db, item.id, place.id, 4, { idempotencyKey: "req-1" }),
    ).rejects.toThrow();
    expect(await qtyOf(item.id, place.id)).toBe(4);
  });
});

describe("append-only ledger", () => {
  it("rejects UPDATE", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    const movement = await makeMovement(t.db, item.id, place.id, 5);
    await expectDbError(
      t.db
        .update(stockMovements)
        .set({ delta: 6 })
        .where(eq(stockMovements.id, movement.id)),
      /append-only/,
    );
    await expectDbError(
      t.db
        .update(stockMovements)
        .set({ note: "edited" })
        .where(eq(stockMovements.id, movement.id)),
      /append-only/,
    );
    expect(await qtyOf(item.id, place.id)).toBe(5);
  });

  it("rejects DELETE", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    const movement = await makeMovement(t.db, item.id, place.id, 5);
    await expectDbError(
      t.db.delete(stockMovements).where(eq(stockMovements.id, movement.id)),
      /append-only/,
    );
    const rows = await t.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.id, movement.id));
    expect(rows).toHaveLength(1);
  });

  it("rejects TRUNCATE, directly and through a cascade, and leaves stock intact", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 5);
    const before = (await t.db.select().from(stockMovements)).length;
    await expectDbError(
      t.db.execute(sql`truncate table stock_movements`),
      /append-only/,
    );
    await expectDbError(
      t.db.execute(sql`truncate table items cascade`),
      /append-only/,
    );
    expect(await qtyOf(item.id, place.id)).toBe(5);
    expect(await t.db.select().from(stockMovements)).toHaveLength(before);
  });

  it("pins search_path on the ledger trigger functions", async () => {
    const rows = rowsOf<{ proname: string; proconfig: string[] | null }>(
      await t.db.execute(
        sql`select proname, proconfig from pg_proc
            where proname in ('stock_movements_apply', 'stock_movements_append_only')`,
      ),
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.proconfig, row.proname).toContain(
        "search_path=public, pg_catalog",
      );
    }
  });

  it("restricts deleting an item or location that has history", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 1);
    await expect(
      t.db.execute(sql`delete from items where id = ${item.id}`),
    ).rejects.toThrow();
    await expect(
      t.db.execute(sql`delete from locations where id = ${place.id}`),
    ).rejects.toThrow();
  });
});

describe("stock_drift view", () => {
  it("is empty after normal movements, including an empty home row", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    const home = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 12);
    await makeMovement(t.db, item.id, place.id, -2);
    // "Lives here and is empty": a zero row with no movements is not drift.
    await t.db
      .insert(stock)
      .values({ itemId: item.id, locationId: home.id, qty: 0 });
    await assertNoDrift(t.db);
    expect(await t.db.select().from(stockDrift)).toEqual([]);
  });

  it("shows a stock row whose quantity was changed directly", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 10);
    await t.db.update(stock).set({ qty: 11 }).where(eq(stock.itemId, item.id));
    try {
      const drift = await t.db
        .select()
        .from(stockDrift)
        .where(eq(stockDrift.itemId, item.id));
      expect(drift).toEqual([
        { itemId: item.id, locationId: place.id, stockQty: 11, ledgerQty: 10 },
      ]);
      await expect(assertNoDrift(t.db)).rejects.toThrow(
        /stock_drift is not empty/,
      );
    } finally {
      await t.db
        .update(stock)
        .set({ qty: 10 })
        .where(eq(stock.itemId, item.id));
    }
  });

  it("shows stock that has no movements", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await t.db
      .insert(stock)
      .values({ itemId: item.id, locationId: place.id, qty: 4 });
    try {
      const drift = await t.db
        .select()
        .from(stockDrift)
        .where(eq(stockDrift.itemId, item.id));
      expect(drift).toEqual([
        { itemId: item.id, locationId: place.id, stockQty: 4, ledgerQty: 0 },
      ]);
    } finally {
      await t.db.delete(stock).where(eq(stock.itemId, item.id));
    }
  });

  it("shows movements that have no stock row", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 6);
    await t.db.delete(stock).where(eq(stock.itemId, item.id));
    try {
      const drift = await t.db
        .select()
        .from(stockDrift)
        .where(eq(stockDrift.itemId, item.id));
      expect(drift).toEqual([
        { itemId: item.id, locationId: place.id, stockQty: 0, ledgerQty: 6 },
      ]);
    } finally {
      await t.db
        .insert(stock)
        .values({ itemId: item.id, locationId: place.id, qty: 6 });
    }
  });
});

describe("resetData", () => {
  it("empties the tables but not the schema", async () => {
    const item = await makeItem(t.db);
    const place = await makeLocation(t.db);
    await makeMovement(t.db, item.id, place.id, 1);
    await resetData(t.db);
    const result = await t.db.execute(
      sql`select count(*)::int as n from stock_movements`,
    );
    expect(rowsOf<{ n: number }>(result)[0]?.n).toBe(0);
    await makeMovement(
      t.db,
      (await makeItem(t.db)).id,
      (await makeLocation(t.db)).id,
      1,
    );
  });

  it("leaves the TRUNCATE guard switched on afterwards", async () => {
    await resetData(t.db);
    await expectDbError(
      t.db.execute(sql`truncate table stock_movements`),
      /append-only/,
    );
  });
});
