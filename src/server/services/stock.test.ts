import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../test/helpers/factories";
import { locations, stock, stockMovements } from "../db/schema";
import {
  ConflictError,
  InsufficientStockError,
  isAppError,
  NotFoundError,
  ValidationError,
} from "../errors";
import { allocateCode } from "./codes";
import { createItem, searchItems } from "./items";
import {
  archiveLocation,
  createBox,
  createLocation,
  mergeCompartments,
} from "./locations";
import { setDefaultMinQty } from "./minimum";
import { clearSetting } from "./settings";
import {
  adjustStock,
  assertActiveLocation,
  assignLocation,
  isUuid,
  listMovements,
  locationInfo,
  lowStock,
  movementWasUndone,
  moveStock,
  packsToBuy,
  reorderList,
  setCount,
  translateServiceError,
  unassignLocation,
  undoMovement,
} from "./stock";
import { addSupplierLink } from "./suppliers";

const t = setupTestDb();
const actor = "user:test";

beforeEach(async () => {
  await resetData(t.db);
});

async function qtyAt(itemId: string, locationId: string) {
  const rows = await t.db.select().from(stock).where(eq(stock.itemId, itemId));
  return rows.find((r) => r.locationId === locationId)?.qty;
}

async function ledgerCount(itemId: string) {
  return (
    await t.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.itemId, itemId))
  ).length;
}

/** A box "Box 01" holding a compartment "B2", plus a second place. */
async function setup(initial = 10) {
  const box = await makeLocation(t.db, { name: "Box 01" });
  const cell = await makeLocation(t.db, {
    name: "B2",
    kind: "compartment",
    parentId: box.id,
    rowIdx: 1,
    colIdx: 1,
  });
  const other = await makeLocation(t.db, { name: "Drawer 3", kind: "drawer" });
  const item = await makeItem(t.db, {
    name: "Heat-Insert Nut",
    spec: "M3×5×4",
  });
  if (initial > 0) {
    await makeMovement(t.db, item.id, cell.id, initial, { reason: "initial" });
  }
  return { box, cell, other, item };
}

describe("locationInfo", () => {
  it("formats the path from the root and includes the short code", async () => {
    const { cell, box } = await setup();
    const code = await allocateCode(t.db, { locationId: cell.id });
    const infos = await locationInfo(t.db, [cell.id, box.id, cell.id]);
    expect(infos.get(cell.id)).toEqual({ path: "Box 01 / B2", code });
    expect(infos.get(box.id)).toEqual({ path: "Box 01", code: null });
    expect((await locationInfo(t.db, [])).size).toBe(0);
  });
});

describe("adjustStock", () => {
  it("receives and consumes, returning the new quantity", async () => {
    const { item, cell } = await setup(10);
    const received = await adjustStock(
      t.db,
      {
        itemId: item.id,
        locationId: cell.id,
        delta: 5,
        reason: "receive",
        note: " restock ",
      },
      "token:abc",
    );
    expect(received).toMatchObject({ quantity: 15, replayed: false });
    expect(received.movement).toMatchObject({
      delta: 5,
      reason: "receive",
      note: "restock",
      actor: "token:abc",
    });
    const used = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -3, reason: "consume" },
      actor,
    );
    expect(used.quantity).toBe(12);
    expect(await qtyAt(item.id, cell.id)).toBe(12);
    const corrected = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -2, reason: "adjust" },
      actor,
    );
    expect(corrected.quantity).toBe(10);
  });

  it("can take stock to exactly zero and keeps the row", async () => {
    const { item, cell } = await setup(4);
    const r = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -4, reason: "consume" },
      actor,
    );
    expect(r.quantity).toBe(0);
    expect(await qtyAt(item.id, cell.id)).toBe(0);
  });

  it("rejects an overdraw with the place named and writes nothing", async () => {
    const { item, cell } = await setup(7);
    const error = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -8, reason: "consume" },
      actor,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InsufficientStockError);
    expect((error as Error).message).toBe("Only 7 in Box 01 / B2");
    expect((error as InsufficientStockError).details).toMatchObject({
      available: 7,
      requested: 8,
    });
    expect(await qtyAt(item.id, cell.id)).toBe(7);
    expect(await ledgerCount(item.id)).toBe(1);
  });

  it("rejects removing from a place the item is not in", async () => {
    const { item, other } = await setup(7);
    await expect(
      adjustStock(
        t.db,
        { itemId: item.id, locationId: other.id, delta: -1, reason: "consume" },
        actor,
      ),
    ).rejects.toThrow("Only 0 in Drawer 3");
  });

  it("receiving into a new place creates its stock row", async () => {
    const { item, other } = await setup(1);
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: other.id, delta: 2, reason: "receive" },
      actor,
    );
    expect(await qtyAt(item.id, other.id)).toBe(2);
  });

  it("uses the only location when none is given", async () => {
    const { item, cell } = await setup(3);
    const r = await adjustStock(
      t.db,
      { itemId: item.id, delta: -1, reason: "consume" },
      actor,
    );
    expect(r.movement.locationId).toBe(cell.id);
    expect(r.quantity).toBe(2);
  });

  it("asks which place when the item has several, listing them", async () => {
    const { item, cell, other } = await setup(3);
    await makeMovement(t.db, item.id, other.id, 9);
    const error = await adjustStock(
      t.db,
      { itemId: item.id, delta: -1, reason: "consume" },
      actor,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as Error).message).toContain("Drawer 3 (9)");
    expect((error as Error).message).toContain("Box 01 / B2 (3)");
    const listed = (error as ValidationError).details?.locations as {
      locationId: string;
      path: string;
      quantity: number;
    }[];
    expect(listed.map((l) => [l.locationId, l.path, l.quantity])).toEqual([
      [other.id, "Drawer 3", 9],
      [cell.id, "Box 01 / B2", 3],
    ]);
    expect(await ledgerCount(item.id)).toBe(2);
  });

  it("asks for a place when the item has none", async () => {
    const { item } = await setup(0);
    await expect(
      adjustStock(
        t.db,
        { itemId: item.id, delta: 1, reason: "receive" },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("validates its input", async () => {
    const { item, cell } = await setup(3);
    const base = { itemId: item.id, locationId: cell.id };
    const bad = [
      { ...base, delta: 0, reason: "adjust" as const },
      { ...base, delta: 1.5, reason: "adjust" as const },
      { ...base, delta: -1, reason: "receive" as const },
      { ...base, delta: 1, reason: "consume" as const },
      { ...base, delta: 1, reason: "move" as never },
    ];
    for (const input of bad) {
      await expect(adjustStock(t.db, input, actor)).rejects.toBeInstanceOf(
        ValidationError,
      );
    }
    await expect(
      adjustStock(t.db, { ...base, delta: 1, reason: "receive" }, " "),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      adjustStock(
        t.db,
        { ...base, delta: 1, reason: "receive", idempotencyKey: "undo:1" },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      adjustStock(
        t.db,
        { ...base, delta: 1, reason: "receive", idempotencyKey: "has space" },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      adjustStock(
        t.db,
        {
          itemId: "00000000-0000-4000-8000-000000000000",
          locationId: cell.id,
          delta: 1,
          reason: "receive",
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      adjustStock(
        t.db,
        {
          itemId: item.id,
          locationId: "00000000-0000-4000-8000-000000000000",
          delta: 1,
          reason: "receive",
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await ledgerCount(item.id)).toBe(1);
  });
});

describe("idempotency", () => {
  it("replays the original result and writes nothing the second time", async () => {
    const { item, cell } = await setup(10);
    const input = {
      itemId: item.id,
      locationId: cell.id,
      delta: -4,
      reason: "consume" as const,
      idempotencyKey: "req-1",
    };
    const first = await adjustStock(t.db, input, actor);
    expect(first).toMatchObject({ quantity: 6, replayed: false });
    // Other changes happen in between; the replay still reports the original.
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: 5, reason: "receive" },
      actor,
    );
    const second = await adjustStock(t.db, input, actor);
    expect(second.replayed).toBe(true);
    expect(second.movement.id).toBe(first.movement.id);
    expect(second.quantity).toBe(6);
    expect(await qtyAt(item.id, cell.id)).toBe(11);
    expect(await ledgerCount(item.id)).toBe(3);
  });

  it("replays even when the original would now overdraw", async () => {
    const { item, cell } = await setup(5);
    const input = {
      itemId: item.id,
      locationId: cell.id,
      delta: -5,
      reason: "consume" as const,
      idempotencyKey: "all-of-it",
    };
    await adjustStock(t.db, input, actor);
    const again = await adjustStock(t.db, input, actor);
    expect(again.replayed).toBe(true);
    expect(await qtyAt(item.id, cell.id)).toBe(0);
  });

  it("refuses a key reused for a different request", async () => {
    const { item, cell } = await setup(10);
    await adjustStock(
      t.db,
      {
        itemId: item.id,
        locationId: cell.id,
        delta: -1,
        reason: "consume",
        idempotencyKey: "k",
      },
      actor,
    );
    await expect(
      adjustStock(
        t.db,
        {
          itemId: item.id,
          locationId: cell.id,
          delta: -2,
          reason: "consume",
          idempotencyKey: "k",
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await qtyAt(item.id, cell.id)).toBe(9);
  });

  it("applies one of many concurrent identical requests", async () => {
    const { item, cell } = await setup(20);
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        adjustStock(
          t.db,
          {
            itemId: item.id,
            locationId: cell.id,
            delta: -3,
            reason: "consume",
            idempotencyKey: "race",
          },
          actor,
        ),
      ),
    );
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(new Set(results.map((r) => r.movement.id)).size).toBe(1);
    expect(await qtyAt(item.id, cell.id)).toBe(17);
    expect(await ledgerCount(item.id)).toBe(2);
  });

  it("does not let concurrent consumers overdraw", async () => {
    const { item, cell } = await setup(5);
    const settled = await Promise.allSettled(
      Array.from({ length: 4 }, () =>
        adjustStock(
          t.db,
          {
            itemId: item.id,
            locationId: cell.id,
            delta: -2,
            reason: "consume",
          },
          actor,
        ),
      ),
    );
    const ok = settled.filter((s) => s.status === "fulfilled").length;
    expect(ok).toBe(2);
    for (const s of settled) {
      if (s.status === "rejected") {
        expect(s.reason).toBeInstanceOf(InsufficientStockError);
      }
    }
    expect(await qtyAt(item.id, cell.id)).toBe(1);
  });
});

describe("setCount", () => {
  it("writes one movement for the difference, up or down", async () => {
    const { item, cell } = await setup(10);
    const up = await setCount(
      t.db,
      { itemId: item.id, locationId: cell.id, quantity: 14 },
      actor,
    );
    expect(up).toMatchObject({ quantity: 14, difference: 4, replayed: false });
    expect(up.movement).toMatchObject({ delta: 4, reason: "adjust" });
    const down = await setCount(
      t.db,
      { itemId: item.id, locationId: cell.id, quantity: 6, reason: "count" },
      actor,
    );
    expect(down.movement).toMatchObject({ delta: -8, reason: "count" });
    expect(await qtyAt(item.id, cell.id)).toBe(6);
    expect(await ledgerCount(item.id)).toBe(3);
  });

  it("writes nothing when the count matches", async () => {
    const { item, cell } = await setup(10);
    const same = await setCount(
      t.db,
      { itemId: item.id, locationId: cell.id, quantity: 10 },
      actor,
    );
    expect(same).toEqual({
      movement: null,
      quantity: 10,
      difference: 0,
      replayed: false,
    });
    expect(await ledgerCount(item.id)).toBe(1);
  });

  it("counts to zero and from a place with no row", async () => {
    const { item, cell, other } = await setup(3);
    await setCount(
      t.db,
      { itemId: item.id, locationId: cell.id, quantity: 0 },
      actor,
    );
    expect(await qtyAt(item.id, cell.id)).toBe(0);
    await setCount(
      t.db,
      { itemId: item.id, locationId: other.id, quantity: 7 },
      actor,
    );
    expect(await qtyAt(item.id, other.id)).toBe(7);
    const none = await setCount(
      t.db,
      { itemId: item.id, locationId: other.id, quantity: 7 },
      actor,
    );
    expect(none.movement).toBeNull();
  });

  it("is idempotent and validates", async () => {
    const { item, cell } = await setup(10);
    const input = {
      itemId: item.id,
      locationId: cell.id,
      quantity: 12,
      idempotencyKey: "count-1",
    };
    const first = await setCount(t.db, input, actor);
    const again = await setCount(t.db, input, actor);
    expect(again.replayed).toBe(true);
    expect(again.movement?.id).toBe(first.movement?.id);
    expect(again.quantity).toBe(12);
    expect(await ledgerCount(item.id)).toBe(2);
    await expect(
      setCount(
        t.db,
        { itemId: item.id, locationId: cell.id, quantity: -1 },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      setCount(
        t.db,
        { itemId: item.id, locationId: cell.id, quantity: 1.5 },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("moveStock", () => {
  it("writes two movements sharing a transfer id", async () => {
    const { item, cell, other } = await setup(10);
    const r = await moveStock(
      t.db,
      {
        itemId: item.id,
        fromLocationId: cell.id,
        toLocationId: other.id,
        quantity: 4,
      },
      actor,
    );
    expect(r.from).toEqual({ locationId: cell.id, quantity: 6 });
    expect(r.to).toEqual({ locationId: other.id, quantity: 4 });
    const [out, inn] = r.movements;
    expect(out).toMatchObject({
      delta: -4,
      reason: "move",
      locationId: cell.id,
    });
    expect(inn).toMatchObject({
      delta: 4,
      reason: "move",
      locationId: other.id,
    });
    expect(out.transferId).toBe(r.transferId);
    expect(inn.transferId).toBe(r.transferId);
    expect(await qtyAt(item.id, cell.id)).toBe(6);
    expect(await qtyAt(item.id, other.id)).toBe(4);
  });

  it("leaves the emptied source at 0, or removes it on request", async () => {
    const { item, cell, other } = await setup(5);
    await moveStock(
      t.db,
      {
        itemId: item.id,
        fromLocationId: cell.id,
        toLocationId: other.id,
        quantity: 5,
      },
      actor,
    );
    expect(await qtyAt(item.id, cell.id)).toBe(0);
    expect(await qtyAt(item.id, other.id)).toBe(5);

    const third = await makeLocation(t.db, { name: "Shelf 9" });
    await moveStock(
      t.db,
      {
        itemId: item.id,
        fromLocationId: other.id,
        toLocationId: third.id,
        quantity: 5,
        removeEmptySource: true,
      },
      actor,
    );
    expect(await qtyAt(item.id, other.id)).toBeUndefined();
    expect(await qtyAt(item.id, third.id)).toBe(5);
  });

  it("keeps the source row on a partial move even with removeEmptySource", async () => {
    const { item, cell, other } = await setup(5);
    await moveStock(
      t.db,
      {
        itemId: item.id,
        fromLocationId: cell.id,
        toLocationId: other.id,
        quantity: 2,
        removeEmptySource: true,
      },
      actor,
    );
    expect(await qtyAt(item.id, cell.id)).toBe(3);
  });

  it("is atomic: an overdraw or unknown destination changes nothing", async () => {
    const { item, cell, other } = await setup(5);
    await expect(
      moveStock(
        t.db,
        {
          itemId: item.id,
          fromLocationId: cell.id,
          toLocationId: other.id,
          quantity: 6,
        },
        actor,
      ),
    ).rejects.toThrow("Only 5 in Box 01 / B2");
    await expect(
      moveStock(
        t.db,
        {
          itemId: item.id,
          fromLocationId: cell.id,
          toLocationId: "00000000-0000-4000-8000-000000000000",
          quantity: 1,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await qtyAt(item.id, cell.id)).toBe(5);
    expect(await ledgerCount(item.id)).toBe(1);
  });

  it("rolls back the first leg when the second cannot be written", async () => {
    const { item, cell, other } = await setup(5);
    // A pre-existing movement already holds the key the second leg will use.
    await makeMovement(t.db, item.id, other.id, 1, {
      idempotencyKey: "atom#2",
    });
    await expect(
      moveStock(
        t.db,
        {
          itemId: item.id,
          fromLocationId: cell.id,
          toLocationId: other.id,
          quantity: 2,
          idempotencyKey: "atom",
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await qtyAt(item.id, cell.id)).toBe(5);
    expect(await qtyAt(item.id, other.id)).toBe(1);
    expect(await ledgerCount(item.id)).toBe(2);
  });

  it("refuses a move to the same place or of nothing", async () => {
    const { item, cell, other } = await setup(5);
    await expect(
      moveStock(
        t.db,
        {
          itemId: item.id,
          fromLocationId: cell.id,
          toLocationId: cell.id,
          quantity: 1,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      moveStock(
        t.db,
        {
          itemId: item.id,
          fromLocationId: cell.id,
          toLocationId: other.id,
          quantity: 0,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("replays a repeated key without moving twice", async () => {
    const { item, cell, other } = await setup(10);
    const input = {
      itemId: item.id,
      fromLocationId: cell.id,
      toLocationId: other.id,
      quantity: 3,
      idempotencyKey: "mv-1",
    };
    const first = await moveStock(t.db, input, actor);
    const again = await moveStock(t.db, input, actor);
    expect(again.replayed).toBe(true);
    expect(again.transferId).toBe(first.transferId);
    expect(again.movements.map((m) => m.id)).toEqual(
      first.movements.map((m) => m.id),
    );
    expect(await qtyAt(item.id, cell.id)).toBe(7);
    expect(await qtyAt(item.id, other.id)).toBe(3);
    expect(await ledgerCount(item.id)).toBe(3);
    await expect(
      moveStock(t.db, { ...input, quantity: 4 }, actor),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("assignLocation and unassignLocation", () => {
  it("assigns an empty home, idempotently, and unassigns it", async () => {
    const { item, cell, other } = await setup(0);
    const first = await assignLocation(t.db, item.id, cell.id);
    expect(first).toEqual({
      itemId: item.id,
      locationId: cell.id,
      quantity: 0,
      created: true,
    });
    expect(await assignLocation(t.db, item.id, cell.id)).toMatchObject({
      created: false,
      quantity: 0,
    });
    await assignLocation(t.db, item.id, other.id);
    await unassignLocation(t.db, item.id, cell.id);
    expect(await qtyAt(item.id, cell.id)).toBeUndefined();
    expect(await qtyAt(item.id, other.id)).toBe(0);
    await expect(
      unassignLocation(t.db, item.id, cell.id),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("reports the existing quantity when assigning where stock already is", async () => {
    const { item, cell } = await setup(6);
    expect(await assignLocation(t.db, item.id, cell.id)).toMatchObject({
      created: false,
      quantity: 6,
    });
  });

  it("refuses to unassign while stock remains", async () => {
    const { item, cell } = await setup(6);
    await expect(unassignLocation(t.db, item.id, cell.id)).rejects.toThrow(
      /Still 6 in Box 01 \/ B2/,
    );
    expect(await qtyAt(item.id, cell.id)).toBe(6);
  });

  it("refuses unknown items and places", async () => {
    const { item, cell } = await setup(0);
    await expect(
      assignLocation(t.db, "00000000-0000-4000-8000-000000000000", cell.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      assignLocation(t.db, item.id, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("can unassign a place that had history, leaving no drift", async () => {
    const { item, cell } = await setup(5);
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -5, reason: "consume" },
      actor,
    );
    await unassignLocation(t.db, item.id, cell.id);
    expect(await qtyAt(item.id, cell.id)).toBeUndefined();
  });
});

describe("undoMovement", () => {
  it("reverses a single movement with a new one", async () => {
    const { item, cell } = await setup(10);
    const used = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -4, reason: "consume" },
      actor,
    );
    const undo = await undoMovement(t.db, used.movement.id, "user:other");
    expect(undo.undone).toEqual([used.movement.id]);
    expect(undo.replayed).toBe(false);
    expect(undo.movements).toHaveLength(1);
    expect(undo.movements[0]).toMatchObject({
      delta: 4,
      locationId: cell.id,
      actor: "user:other",
      reason: "adjust",
    });
    expect(await qtyAt(item.id, cell.id)).toBe(10);
    // The history is kept: the original is still there.
    expect(await ledgerCount(item.id)).toBe(3);
  });

  it("reverses both legs of a transfer", async () => {
    const { item, cell, other } = await setup(10);
    const moved = await moveStock(
      t.db,
      {
        itemId: item.id,
        fromLocationId: cell.id,
        toLocationId: other.id,
        quantity: 6,
      },
      actor,
    );
    // Undo via either leg.
    const undo = await undoMovement(t.db, moved.movements[1].id, actor);
    expect(undo.undone).toEqual(moved.movements.map((m) => m.id));
    expect(undo.movements).toHaveLength(2);
    expect(undo.movements[0]?.transferId).toBeTruthy();
    expect(undo.movements[0]?.transferId).toBe(undo.movements[1]?.transferId);
    expect(undo.movements[0]?.transferId).not.toBe(moved.transferId);
    expect(await qtyAt(item.id, cell.id)).toBe(10);
    expect(await qtyAt(item.id, other.id)).toBe(0);
  });

  it("refuses a second undo, of either leg, and of an undo", async () => {
    const { item, cell, other } = await setup(10);
    const moved = await moveStock(
      t.db,
      {
        itemId: item.id,
        fromLocationId: cell.id,
        toLocationId: other.id,
        quantity: 6,
      },
      actor,
    );
    const undo = await undoMovement(t.db, moved.movements[0].id, actor);
    await expect(
      undoMovement(t.db, moved.movements[0].id, actor),
    ).rejects.toThrow(/already undone/);
    await expect(
      undoMovement(t.db, moved.movements[1].id, actor),
    ).rejects.toBeInstanceOf(ConflictError);
    const [firstUndo] = undo.movements;
    await expect(undoMovement(t.db, firstUndo?.id ?? 0, actor)).rejects.toThrow(
      /itself an undo/,
    );
    expect(await qtyAt(item.id, cell.id)).toBe(10);
    expect(await ledgerCount(item.id)).toBe(5);
  });

  it("refuses when it would overdraw, and writes nothing", async () => {
    const { item, cell, other } = await setup(10);
    const received = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: 5, reason: "receive" },
      actor,
    );
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -12, reason: "consume" },
      actor,
    );
    const error = await undoMovement(t.db, received.movement.id, actor).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(InsufficientStockError);
    expect((error as Error).message).toBe(
      "Cannot undo: only 3 left in Box 01 / B2",
    );
    expect(await ledgerCount(item.id)).toBe(3);

    // A transfer whose destination has since been used cannot be undone either,
    // and the source is not touched.
    const moved = await moveStock(
      t.db,
      {
        itemId: item.id,
        fromLocationId: cell.id,
        toLocationId: other.id,
        quantity: 2,
      },
      actor,
    );
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: other.id, delta: -1, reason: "consume" },
      actor,
    );
    await expect(
      undoMovement(t.db, moved.movements[0].id, actor),
    ).rejects.toBeInstanceOf(InsufficientStockError);
    expect(await qtyAt(item.id, cell.id)).toBe(1);
    expect(await qtyAt(item.id, other.id)).toBe(1);
  });

  it("can be undone once even when raced", async () => {
    const { item, cell } = await setup(10);
    const used = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -4, reason: "consume" },
      actor,
    );
    const settled = await Promise.allSettled(
      Array.from({ length: 4 }, () =>
        undoMovement(t.db, used.movement.id, actor),
      ),
    );
    expect(settled.filter((s) => s.status === "fulfilled")).toHaveLength(1);
    for (const s of settled) {
      if (s.status === "rejected")
        expect(s.reason).toBeInstanceOf(ConflictError);
    }
    expect(await qtyAt(item.id, cell.id)).toBe(10);
  });

  it("replays with the same idempotency key and refuses a different one", async () => {
    const { item, cell } = await setup(10);
    const used = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -4, reason: "consume" },
      actor,
    );
    const first = await undoMovement(t.db, used.movement.id, actor, {
      idempotencyKey: "u-1",
    });
    const again = await undoMovement(t.db, used.movement.id, actor, {
      idempotencyKey: "u-1",
    });
    expect(again.replayed).toBe(true);
    expect(again.movements.map((m) => m.id)).toEqual(
      first.movements.map((m) => m.id),
    );
    await expect(
      undoMovement(t.db, used.movement.id, actor, { idempotencyKey: "u-2" }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await qtyAt(item.id, cell.id)).toBe(10);
  });

  it("refuses an unknown movement", async () => {
    await expect(undoMovement(t.db, 999_999, actor)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("marks movements as undone in listMovements", async () => {
    const { item, cell } = await setup(10);
    const used = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -4, reason: "consume" },
      actor,
    );
    await undoMovement(t.db, used.movement.id, actor);
    const { movements } = await listMovements(t.db, { itemId: item.id });
    expect(movements.map((m) => [m.delta, m.undone, m.isUndo])).toEqual([
      [4, false, true],
      [-4, true, false],
      [10, false, false],
    ]);
  });
});

describe("listMovements", () => {
  it("lists newest first with item and place names, and filters", async () => {
    const { item, cell, other } = await setup(10);
    const second = await makeItem(t.db, { name: "Washer", spec: null });
    await makeMovement(t.db, second.id, other.id, 7);
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -1, reason: "consume" },
      actor,
    );
    const all = await listMovements(t.db, { limit: 10 });
    expect(all.movements.map((m) => m.itemName)).toEqual([
      "Heat-Insert Nut",
      "Washer",
      "Heat-Insert Nut",
    ]);
    expect(all.movements[0]).toMatchObject({
      itemSpec: "M3×5×4",
      locationPath: "Box 01 / B2",
      delta: -1,
    });
    expect(all.movements[1]).toMatchObject({
      itemSpec: null,
      locationPath: "Drawer 3",
    });
    expect(
      (await listMovements(t.db, { itemId: second.id })).movements,
    ).toHaveLength(1);
    expect(
      (await listMovements(t.db, { locationId: cell.id })).movements,
    ).toHaveLength(2);
  });

  it("pages with a cursor without repeats", async () => {
    const { item, cell } = await setup(0);
    for (let i = 0; i < 7; i++) await makeMovement(t.db, item.id, cell.id, 1);
    const seen: number[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page = await listMovements(t.db, { limit: 3, cursor });
      seen.push(...page.movements.map((m) => m.id));
      cursor = page.nextCursor ?? undefined;
      if (!cursor) break;
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
    expect(seen).toEqual([...seen].sort((a, b) => b - a));
    await expect(listMovements(t.db, { cursor: "x" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(listMovements(t.db, { limit: 0 })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe("lowStock and reorderList", () => {
  it("packsToBuy follows ceil(max(1, min - have + 1) / pack)", () => {
    expect(packsToBuy(10, 3, 20)).toBe(1); // wants 8
    expect(packsToBuy(10, 0, 5)).toBe(3); // wants 11
    expect(packsToBuy(10, 10, 5)).toBe(1); // wants max(1, 1) = 1
    expect(packsToBuy(10, 4, 3)).toBe(3); // wants 7
    expect(packsToBuy(null, 0, 4)).toBe(1);
    expect(packsToBuy(10, 3, null)).toBeNull();
    expect(packsToBuy(10, 3, 0)).toBeNull();
  });

  it("lists items at or below their minimum, worst first, skipping the rest", async () => {
    const box = await makeLocation(t.db);
    const mk = async (
      name: string,
      q: number,
      min: number | null,
      extra = {},
    ) => {
      const item = await makeItem(t.db, { name, minQty: min, ...extra });
      if (q > 0) await makeMovement(t.db, item.id, box.id, q);
      else
        await t.db
          .insert(stock)
          .values({ itemId: item.id, locationId: box.id });
      return item;
    };
    const out = await mk("Out", 0, 5);
    const low = await mk("Low", 3, 5);
    const edge = await mk("Edge", 5, 5);
    await mk("Fine", 6, 5);
    await mk("No minimum", 0, null);
    await mk("Archived low", 1, 5, { archivedAt: new Date() });
    const rows = await lowStock(t.db);
    expect(rows.map((r) => [r.name, r.quantity, r.minQty, r.state])).toEqual([
      ["Out", 0, 5, "out"],
      ["Low", 3, 5, "low"],
      ["Edge", 5, 5, "low"],
    ]);
    expect(rows.map((r) => r.itemId)).toEqual([out.id, low.id, edge.id]);
    expect(await lowStock(t.db, { limit: 2 })).toHaveLength(2);
  });

  it("reorder list carries the primary link, pack size and packs to buy", async () => {
    const box = await makeLocation(t.db);
    const nuts = await makeItem(t.db, { name: "Nuts", minQty: 10 });
    await makeMovement(t.db, nuts.id, box.id, 3);
    await addSupplierLink(t.db, nuts.id, {
      url: "https://bindex.example.com/other",
      supplier: "Other",
    });
    const primary = await addSupplierLink(t.db, nuts.id, {
      url: "https://bindex.example.com/p?id=1&utm_source=x",
      productName: "Heat-Insert Nut (20PCS) - AB012",
      priceMinor: 499,
      currency: "gbp",
      isPrimary: true,
    });
    const bare = await makeItem(t.db, { name: "No supplier", minQty: 2 });
    await t.db.insert(stock).values({ itemId: bare.id, locationId: box.id });
    const fine = await makeItem(t.db, { name: "Plenty", minQty: 1 });
    await makeMovement(t.db, fine.id, box.id, 50);

    const low = await reorderList(t.db);
    expect(low.map((r) => r.name).sort()).toEqual(["No supplier", "Nuts"]);
    const nutsLine = low.find((r) => r.itemId === nuts.id);
    expect(nutsLine).toMatchObject({
      quantity: 3,
      minQty: 10,
      state: "low",
      packQty: 20,
      packsToBuy: 1,
      supplier: {
        url: "https://bindex.example.com/p?id=1",
        productCode: "AB012",
        packQty: 20,
        priceMinor: 499,
        currency: "GBP",
      },
    });
    expect(primary.url).toBe("https://bindex.example.com/p?id=1");
    const bareLine = low.find((r) => r.itemId === bare.id);
    expect(bareLine).toMatchObject({
      supplier: null,
      packQty: null,
      packsToBuy: null,
    });

    const everything = await reorderList(t.db, { onlyLow: false });
    expect(everything.map((r) => r.name).sort()).toEqual([
      "No supplier",
      "Nuts",
      "Plenty",
    ]);
  });
});

// --- Repairs ---------------------------------------------------------------------------

const BILLION = 1_000_000_000;
const MISSING = "00000000-0000-4000-8000-000000000000";

/** An error shaped like the ones `pg` and PGlite throw. */
function pgError(code: string) {
  return Object.assign(new Error(`database error ${code}`), { code });
}

describe("lowStock and reorderList with a default minimum", () => {
  afterEach(async () => {
    await clearSetting(t.db, "defaultMinQty");
  });

  it("list a part with no minimum of its own, and leave out a tool, an own 5 at 6 and an own 0 at 1", async () => {
    const box = await makeLocation(t.db);
    const mk = async (
      name: string,
      q: number,
      min: number | null,
      kind: "part" | "tool" = "part",
    ) => {
      const item = await makeItem(t.db, { name, minQty: min, kind });
      if (q > 0) await makeMovement(t.db, item.id, box.id, q);
      else
        await t.db
          .insert(stock)
          .values({ itemId: item.id, locationId: box.id });
      return item;
    };
    const empty = await mk("Empty part", 0, null);
    const seven = await mk("Seven part", 7, null);
    const tool = await mk("Empty tool", 0, null, "tool");
    const own = await mk("Own five", 6, 5);
    const never = await mk("Own zero", 1, 0);
    await addSupplierLink(t.db, seven.id, {
      url: "https://bindex.example.com/p/seven",
      packQty: 4,
      isPrimary: true,
    });
    const ids = new Set([empty, seven, tool, own, never].map((i) => i.id));
    const mine = <T extends { itemId: string }>(rows: T[]) =>
      rows.filter((r) => ids.has(r.itemId));

    expect(mine(await lowStock(t.db))).toEqual([]);
    await setDefaultMinQty(t.db, 10);

    const rows = mine(await lowStock(t.db));
    expect(
      rows.map((r) => [r.name, r.quantity, r.minQty, r.minQtyInForce, r.state]),
    ).toEqual([
      ["Empty part", 0, null, 10, "out"],
      ["Seven part", 7, null, 10, "low"],
    ]);

    const line = mine(await reorderList(t.db)).find(
      (l) => l.itemId === seven.id,
    );
    // ceil(max(1, 10 - 7 + 1) / 4)
    expect(line).toMatchObject({
      minQty: null,
      minQtyInForce: 10,
      state: "low",
      packQty: 4,
      packsToBuy: 1,
    });
    const every = mine(await reorderList(t.db, { onlyLow: false }));
    expect(every.map((l) => [l.name, l.minQtyInForce, l.state])).toEqual([
      ["Empty part", 10, "out"],
      ["Seven part", 10, "low"],
      ["Empty tool", null, "out"],
      ["Own five", 5, "ok"],
      ["Own zero", 0, "ok"],
    ]);
  });
});

describe("translateServiceError", () => {
  it("turns a deadlock or serialisation failure into a retryable conflict", () => {
    for (const code of ["40P01", "40001"]) {
      const error = translateServiceError(pgError(code));
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as ConflictError).details).toEqual({ retryable: true });
    }
  });

  it("turns numeric overflow and malformed values into validation errors", () => {
    expect(translateServiceError(pgError("22003"))).toBeInstanceOf(
      ValidationError,
    );
    expect(translateServiceError(pgError("22P02"))).toBeInstanceOf(
      ValidationError,
    );
  });

  it("keeps domain errors and unknown errors as they are", () => {
    const known = new NotFoundError("x");
    expect(translateServiceError(known)).toBe(known);
    const other = new Error("boom");
    expect(translateServiceError(other)).toBe(other);
  });
});

describe("moveStock lock order", () => {
  it("survives opposite moves of one item running at once (no deadlock)", async (ctx) => {
    if (t.kind !== "postgres") ctx.skip();
    const a = await makeLocation(t.db, { name: "A" });
    const b = await makeLocation(t.db, { name: "B" });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, a.id, 100);
    await makeMovement(t.db, item.id, b.id, 100);
    const settled = await Promise.allSettled(
      Array.from({ length: 40 }, (_, i) =>
        moveStock(
          t.db,
          {
            itemId: item.id,
            fromLocationId: i % 2 === 0 ? a.id : b.id,
            toLocationId: i % 2 === 0 ? b.id : a.id,
            quantity: 1,
          },
          actor,
        ),
      ),
    );
    const failures = settled.filter((s) => s.status === "rejected");
    expect(failures.map((f) => String(f.reason))).toEqual([]);
    expect(
      ((await qtyAt(item.id, a.id)) ?? 0) + ((await qtyAt(item.id, b.id)) ?? 0),
    ).toBe(200);
  });

  it("an undo of a transfer and moves in both directions do not deadlock", async (ctx) => {
    if (t.kind !== "postgres") ctx.skip();
    const a = await makeLocation(t.db, { name: "A" });
    const b = await makeLocation(t.db, { name: "B" });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, a.id, 100);
    await makeMovement(t.db, item.id, b.id, 100);
    const transfers = [];
    for (let i = 0; i < 6; i++) {
      transfers.push(
        await moveStock(
          t.db,
          {
            itemId: item.id,
            fromLocationId: a.id,
            toLocationId: b.id,
            quantity: 1,
          },
          actor,
        ),
      );
    }
    const settled = await Promise.allSettled([
      ...transfers.map((tr) => undoMovement(t.db, tr.movements[0].id, actor)),
      ...Array.from({ length: 12 }, (_, i) =>
        moveStock(
          t.db,
          {
            itemId: item.id,
            fromLocationId: i % 2 === 0 ? b.id : a.id,
            toLocationId: i % 2 === 0 ? a.id : b.id,
            quantity: 1,
          },
          actor,
        ),
      ),
    ]);
    for (const s of settled) {
      if (s.status === "rejected") expect(isAppError(s.reason)).toBe(true);
    }
    expect(settled.filter((s) => s.status === "rejected")).toHaveLength(0);
  });
});

describe("quantity limits", () => {
  it("refuses a delta beyond a billion with a validation error", async () => {
    const { item, cell } = await setup(0);
    for (const delta of [3_000_000_000, BILLION + 1, -(BILLION + 1)]) {
      await expect(
        adjustStock(
          t.db,
          { itemId: item.id, locationId: cell.id, delta, reason: "adjust" },
          actor,
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await ledgerCount(item.id)).toBe(0);
  });

  it("refuses to take one place past a billion, by receive, move or undo", async () => {
    const { item, cell, other } = await setup(0);
    await adjustStock(
      t.db,
      {
        itemId: item.id,
        locationId: cell.id,
        delta: BILLION,
        reason: "receive",
      },
      actor,
    );
    await expect(
      adjustStock(
        t.db,
        { itemId: item.id, locationId: cell.id, delta: 1, reason: "receive" },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await adjustStock(
      t.db,
      {
        itemId: item.id,
        locationId: other.id,
        delta: BILLION,
        reason: "receive",
      },
      actor,
    );
    await expect(
      moveStock(
        t.db,
        {
          itemId: item.id,
          fromLocationId: cell.id,
          toLocationId: other.id,
          quantity: 1,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await qtyAt(item.id, cell.id)).toBe(BILLION);
    expect(await qtyAt(item.id, other.id)).toBe(BILLION);
  });

  it("refuses a count or move quantity beyond a billion", async () => {
    const { item, cell, other } = await setup(5);
    await expect(
      setCount(
        t.db,
        { itemId: item.id, locationId: cell.id, quantity: 3_000_000_000 },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      moveStock(
        t.db,
        {
          itemId: item.id,
          fromLocationId: cell.id,
          toLocationId: other.id,
          quantity: 3_000_000_000,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("keeps the item list working when one item totals more than an int4", async () => {
    const places = await Promise.all(
      [1, 2, 3].map((n) => makeLocation(t.db, { name: `Bin ${n}` })),
    );
    const item = await makeItem(t.db, { name: "Socket cap screw" });
    for (const place of places) {
      await adjustStock(
        t.db,
        {
          itemId: item.id,
          locationId: place.id,
          delta: BILLION,
          reason: "receive",
        },
        actor,
      );
    }
    const found = await searchItems(t.db, {});
    expect(found.items[0]?.quantity).toBe(3 * BILLION);
    const { countsByState } = await import("./items");
    expect((await countsByState(t.db)).all).toBe(1);
    const low = await lowStock(t.db);
    expect(low).toEqual([]);
    const list = await reorderList(t.db, { onlyLow: false });
    expect(list[0]?.quantity).toBe(3 * BILLION);
  });
});

describe("archived places", () => {
  async function archivedShelf() {
    const room = await createLocation(t.db, { kind: "room", name: "Room" });
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf",
      parentId: room.id,
    });
    const open = await createLocation(t.db, { kind: "room", name: "Open" });
    await archiveLocation(t.db, room.id);
    return { room, shelf, open };
  }

  it("refuses stock arriving in an archived place or one beneath it", async () => {
    const { room, shelf } = await archivedShelf();
    const item = await makeItem(t.db);
    for (const place of [room, shelf]) {
      await expect(
        adjustStock(
          t.db,
          {
            itemId: item.id,
            locationId: place.id,
            delta: 7,
            reason: "receive",
          },
          actor,
        ),
      ).rejects.toThrow(/archived/);
      await expect(
        setCount(
          t.db,
          { itemId: item.id, locationId: place.id, quantity: 7 },
          actor,
        ),
      ).rejects.toBeInstanceOf(ConflictError);
      await expect(
        assignLocation(t.db, item.id, place.id),
      ).rejects.toBeInstanceOf(ConflictError);
      await expect(
        createItem(
          t.db,
          {
            kind: "part",
            name: "Placed",
            placement: { locationId: place.id, quantity: 1 },
          },
          actor,
        ),
      ).rejects.toBeInstanceOf(ConflictError);
    }
    expect(await t.db.select().from(stock)).toHaveLength(0);
    expect(await ledgerCount(item.id)).toBe(0);
  });

  it("refuses a move into an archived place, but allows moving out of one", async () => {
    const { shelf, open } = await archivedShelf();
    // Stock that predates the archive can still be evacuated.
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, shelf.id, 5);
    await expect(
      moveStock(
        t.db,
        {
          itemId: item.id,
          fromLocationId: open.id,
          toLocationId: shelf.id,
          quantity: 1,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    await moveStock(
      t.db,
      {
        itemId: item.id,
        fromLocationId: shelf.id,
        toLocationId: open.id,
        quantity: 5,
      },
      actor,
    );
    expect(await qtyAt(item.id, open.id)).toBe(5);
    // Taking stock away or counting down in an archived place is fine.
    const other = await makeItem(t.db);
    await makeMovement(t.db, other.id, shelf.id, 5);
    await adjustStock(
      t.db,
      { itemId: other.id, locationId: shelf.id, delta: -2, reason: "consume" },
      actor,
    );
    await setCount(
      t.db,
      { itemId: other.id, locationId: shelf.id, quantity: 0 },
      actor,
    );
    expect(await qtyAt(other.id, shelf.id)).toBe(0);
  });

  it("refuses an undo that would put stock back into an archived place", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Room" });
    const item = await makeItem(t.db);
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: room.id, delta: 5, reason: "receive" },
      actor,
    );
    const consume = await adjustStock(
      t.db,
      { itemId: item.id, locationId: room.id, delta: -5, reason: "consume" },
      actor,
    );
    await archiveLocation(t.db, room.id);
    await expect(
      undoMovement(t.db, consume.movement.id, actor),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("reports an unknown place as not found", async () => {
    await expect(assertActiveLocation(t.db, MISSING)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(assertActiveLocation(t.db, "zzz")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("an archive and a receive racing never leave stock in an archived place", async (ctx) => {
    if (t.kind !== "postgres") ctx.skip();
    for (let round = 0; round < 5; round++) {
      const room = await createLocation(t.db, {
        kind: "room",
        name: `Room ${round}`,
      });
      const shelf = await createLocation(t.db, {
        kind: "shelf",
        name: "Shelf",
        parentId: room.id,
      });
      const item = await makeItem(t.db);
      await Promise.allSettled([
        archiveLocation(t.db, room.id),
        adjustStock(
          t.db,
          {
            itemId: item.id,
            locationId: shelf.id,
            delta: 4,
            reason: "receive",
          },
          actor,
        ),
      ]);
      const [row] = await t.db
        .select({ archivedAt: locations.archivedAt })
        .from(locations)
        .where(eq(locations.id, room.id));
      const held = (await qtyAt(item.id, shelf.id)) ?? 0;
      expect(Boolean(row?.archivedAt) && held > 0).toBe(false);
    }
  });
});

describe("idempotency keys on counts and races", () => {
  it("refuses a setCount key reused for a different quantity", async () => {
    const { item, cell } = await setup(0);
    const first = await setCount(
      t.db,
      {
        itemId: item.id,
        locationId: cell.id,
        quantity: 1,
        idempotencyKey: "c1",
      },
      actor,
    );
    expect(first.replayed).toBe(false);
    const again = await setCount(
      t.db,
      {
        itemId: item.id,
        locationId: cell.id,
        quantity: 1,
        idempotencyKey: "c1",
      },
      actor,
    );
    expect(again).toMatchObject({ replayed: true, quantity: 1 });
    await expect(
      setCount(
        t.db,
        {
          itemId: item.id,
          locationId: cell.id,
          quantity: 9,
          idempotencyKey: "c1",
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await qtyAt(item.id, cell.id)).toBe(1);
  });

  it("identical concurrent counts all report the one movement as written once", async () => {
    const { item, cell } = await setup(0);
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        setCount(
          t.db,
          {
            itemId: item.id,
            locationId: cell.id,
            quantity: 5,
            idempotencyKey: "c-race",
          },
          actor,
        ),
      ),
    );
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(results.every((r) => r.movement !== null)).toBe(true);
    expect(new Set(results.map((r) => r.movement?.id)).size).toBe(1);
    expect(await ledgerCount(item.id)).toBe(1);
  });

  it("identical concurrent keyed removals replay instead of overdrawing", async () => {
    const { item, cell } = await setup(5);
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        adjustStock(
          t.db,
          {
            itemId: item.id,
            locationId: cell.id,
            delta: -5,
            reason: "consume",
            idempotencyKey: "all-of-it",
          },
          actor,
        ),
      ),
    );
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await qtyAt(item.id, cell.id)).toBe(0);
  });

  it("an adjust key reused for another place is refused even without a location given", async () => {
    const { item, cell, other } = await setup(0);
    await adjustStock(
      t.db,
      {
        itemId: item.id,
        locationId: cell.id,
        delta: 2,
        reason: "receive",
        idempotencyKey: "k-place",
      },
      actor,
    );
    await expect(
      adjustStock(
        t.db,
        {
          itemId: item.id,
          locationId: other.id,
          delta: 2,
          reason: "receive",
          idempotencyKey: "k-place",
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("ids that are not UUIDs", () => {
  it("answers not found rather than a database error", async () => {
    const { item, cell } = await setup(3);
    expect(isUuid("zzz")).toBe(false);
    expect(isUuid(item.id)).toBe(true);
    await expect(
      adjustStock(
        t.db,
        { itemId: "zzz", locationId: cell.id, delta: 1, reason: "receive" },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      adjustStock(
        t.db,
        { itemId: item.id, locationId: "zzz", delta: 1, reason: "receive" },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      setCount(
        t.db,
        { itemId: item.id, locationId: "zzz", quantity: 1 },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      moveStock(
        t.db,
        {
          itemId: item.id,
          fromLocationId: cell.id,
          toLocationId: "zzz",
          quantity: 1,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(assignLocation(t.db, item.id, "zzz")).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(unassignLocation(t.db, "zzz", cell.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("validates ids used as list filters", async () => {
    await expect(listMovements(t.db, { itemId: "zzz" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      listMovements(t.db, { locationId: "zzz" }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      searchItems(t.db, { locationId: "zzz" }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("packsToBuy for items that are not low", () => {
  it("is 0 above the minimum and in the all-items reorder view", async () => {
    expect(packsToBuy(10, 500, 20)).toBe(0);
    expect(packsToBuy(10, 11, 20)).toBe(0);
    expect(packsToBuy(null, 1, 20)).toBe(0);
    expect(packsToBuy(10, 10, 20)).toBe(1);
    expect(packsToBuy(10, 500, null)).toBeNull();

    const box = await makeLocation(t.db);
    const plenty = await makeItem(t.db, { name: "Plenty", minQty: 10 });
    await makeMovement(t.db, plenty.id, box.id, 500);
    await addSupplierLink(t.db, plenty.id, {
      url: "https://bindex.example.com/plenty",
      packQty: 20,
    });
    const line = (await reorderList(t.db, { onlyLow: false })).find(
      (r) => r.itemId === plenty.id,
    );
    expect(line?.packsToBuy).toBe(0);
  });
});

describe("listMovements undone flag", () => {
  it("is set for plain and keyed undos, and only for the undone movement", async () => {
    const { item, cell } = await setup(0);
    const one = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: 5, reason: "receive" },
      actor,
    );
    const two = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: 3, reason: "receive" },
      actor,
    );
    const three = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: 2, reason: "receive" },
      actor,
    );
    await undoMovement(t.db, one.movement.id, actor);
    await undoMovement(t.db, two.movement.id, actor, {
      idempotencyKey: "u-two",
    });
    const { movements } = await listMovements(t.db, { itemId: item.id });
    const flag = (id: number) => movements.find((m) => m.id === id)?.undone;
    expect(flag(one.movement.id)).toBe(true);
    expect(flag(two.movement.id)).toBe(true);
    expect(flag(three.movement.id)).toBe(false);
    // "undo:1" must not match movement 11 and so on: only the exact id.
    expect(movements.filter((m) => m.isUndo)).toHaveLength(2);
    await expect(undoMovement(t.db, two.movement.id, actor)).rejects.toThrow(
      /already undone/,
    );
  });
});

describe("movementWasUndone", () => {
  it("is false for a movement nothing undid, and true once an undo of it is in the ledger", async () => {
    const { item, cell } = await setup(10);
    const used = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -4, reason: "consume" },
      actor,
    );
    const other = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -1, reason: "consume" },
      actor,
    );
    expect(await movementWasUndone(t.db, used.movement)).toBe(false);
    await undoMovement(t.db, used.movement.id, actor);
    expect(await movementWasUndone(t.db, used.movement)).toBe(true);
    // Only the movement that was undone: its neighbour was not.
    expect(await movementWasUndone(t.db, other.movement)).toBe(false);
  });

  it("is true for an undo written under a caller's key, and false for the undo itself", async () => {
    const { item, cell } = await setup(10);
    const used = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -2, reason: "consume" },
      actor,
    );
    const undo = await undoMovement(t.db, used.movement.id, actor, {
      idempotencyKey: "u-keyed",
    });
    expect(await movementWasUndone(t.db, used.movement)).toBe(true);
    const [written] = undo.movements;
    if (!written) throw new Error("no undo movement");
    expect(await movementWasUndone(t.db, written)).toBe(false);
  });

  // Needs two connections, so a real server: PGlite has one, where a second request cannot start inside the first's
  // transaction at all.
  it.skipIf(!process.env.TEST_DATABASE_URL?.trim())(
    "holds the movement until its caller has answered: an undo started meanwhile waits for the caller's transaction",
    async () => {
      const { item, cell } = await setup(10);
      const used = await adjustStock(
        t.db,
        { itemId: item.id, locationId: cell.id, delta: -4, reason: "consume" },
        actor,
      );
      let undone = false;
      let undo: Promise<void> | undefined;
      await t.db.transaction(async (tx) => {
        expect(await movementWasUndone(tx, used.movement)).toBe(false);
        undo = undoMovement(t.db, used.movement.id, actor).then(() => {
          undone = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        // The caller still says "taken", truthfully: the undo has not happened yet.
        expect(undone).toBe(false);
      });
      await undo;
      expect(undone).toBe(true);
      expect(await movementWasUndone(t.db, used.movement)).toBe(true);
      expect(await qtyAt(item.id, cell.id)).toBe(10);
    },
  );

  it("reads and writes nothing", async () => {
    const { item, cell } = await setup(10);
    const used = await adjustStock(
      t.db,
      { itemId: item.id, locationId: cell.id, delta: -4, reason: "consume" },
      actor,
    );
    const before = (await t.db.select().from(stockMovements)).length;
    await movementWasUndone(t.db, used.movement);
    expect((await t.db.select().from(stockMovements)).length).toBe(before);
  });
});

describe("stock into a cell a merge hid", () => {
  /** Box 01 (1 x 2) with A1 and B1 merged into A1-B1; B1 is hidden. */
  async function mergedBox() {
    const { box } = await createBox(t.db, { name: "Box 01", rows: 1, cols: 2 });
    const [a1, b1] = await t.db
      .select()
      .from(locations)
      .where(eq(locations.parentId, box.id))
      .orderBy(locations.colIdx);
    if (!a1 || !b1) throw new Error("no cells");
    return { box, a1, b1 };
  }

  it("names the compartment that covers a hidden cell, in place of the generic archived sentence", async () => {
    const { box, a1, b1 } = await mergedBox();
    const item = await makeItem(t.db);
    await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    const sentence =
      "B1 is part of A1-B1 now. Put it in A1-B1, or split A1-B1 first.";
    const receive = await adjustStock(
      t.db,
      { itemId: item.id, locationId: b1.id, delta: 3, reason: "receive" },
      actor,
    ).catch((e) => e);
    expect(receive).toBeInstanceOf(ConflictError);
    expect(receive.message).toBe(sentence);
    expect(receive.details).toMatchObject({
      mergedInto: { id: a1.id, name: "A1-B1" },
    });
    await expect(assignLocation(t.db, item.id, b1.id)).rejects.toThrow(
      sentence,
    );
    await expect(assertActiveLocation(t.db, b1.id)).rejects.toThrow(sentence);
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: a1.id, delta: 5, reason: "receive" },
      actor,
    );
    await expect(
      moveStock(
        t.db,
        {
          itemId: item.id,
          fromLocationId: a1.id,
          toLocationId: b1.id,
          quantity: 1,
        },
        actor,
      ),
    ).rejects.toThrow(sentence);
  });

  it("says it too when the undo of a take-out would put stock back into the hidden cell", async () => {
    const { box, b1 } = await mergedBox();
    const item = await makeItem(t.db);
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: b1.id, delta: 4, reason: "receive" },
      actor,
    );
    const taken = await adjustStock(
      t.db,
      { itemId: item.id, locationId: b1.id, delta: -1, reason: "consume" },
      actor,
    );
    await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    const error = await undoMovement(t.db, taken.movement.id, actor).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe(
      "B1 is part of A1-B1 now. Put it in A1-B1, or split A1-B1 first.",
    );
  });

  it("keeps the generic sentence for a place that is archived on its own", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    await archiveLocation(t.db, shelf.id);
    await expect(assertActiveLocation(t.db, shelf.id)).rejects.toThrow(
      '"Shelf A" is archived; unarchive it before putting stock in it',
    );
  });
});
