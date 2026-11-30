import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { HEIGHT_MESSAGE } from "@/lib/bin-grid";
import { type ActionContext, runAction } from "@/server/actions";
import { ConflictError, ValidationError } from "@/server/errors";
import { getBinGrid } from "@/server/services/bins";
import { createLocation } from "@/server/services/locations";
import { resetData, rowsOf, setupTestDb } from "../../../../test/helpers/db";
import { makeItem, makeMovement } from "../../../../test/helpers/factories";
import {
  addGridHandler,
  addGridSchema,
  arrangeHandler,
  arrangeSchema,
  putInBinHandler,
  removeGridHandler,
  resizeGridHandler,
  resizeGridSchema,
  setHeightHandler,
  setHeightSchema,
  undoPutHandler,
} from "./bin-handlers";
import { createPlaceHandler } from "./handlers";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

const ctx = (): ActionContext => ({
  db: t.db,
  actor: "user:test",
  user: { id: "test" } as ActionContext["user"],
});

async function drawer(across = 9, deep = 6) {
  const place = await createPlaceHandler(
    { kind: "drawer", name: "Drawer 2" },
    ctx(),
  );
  await addGridHandler({ placeId: place.id, across, deep }, ctx());
  return place;
}

const add = (
  col: number,
  row: number,
  a = 2,
  d = 2,
  heightUnits?: number | null,
) => ({
  op: "add" as const,
  rect: { rowIdx: row, colIdx: col, rowSpan: d, colSpan: a },
  ...(heightUnits === undefined ? {} : { heightUnits }),
});

describe("the grid", () => {
  it("adds a grid from units, whole or half, and stores cells", async () => {
    const place = await createPlaceHandler(
      { kind: "drawer", name: "Drawer 3" },
      ctx(),
    );
    const made = await addGridHandler(
      { placeId: place.id, across: 9.5, deep: 6 },
      ctx(),
    );
    expect(made.place).toMatchObject({
      rows: 12,
      cols: 19,
      across: 9.5,
      deep: 6,
    });
    expect(made.undo).toEqual({ removeGrid: true });
  });

  it("refuses a quarter and a size outside the limits, with the sentence", () => {
    expect(
      addGridSchema.safeParse({ placeId: "x", across: 0, deep: 6 }).success,
    ).toBe(false);
    expect(
      addGridSchema.safeParse({ placeId: "x", across: 25, deep: 6 }).success,
    ).toBe(false);
  });

  it("refuses a quarter of a unit with the sentence", async () => {
    const place = await createPlaceHandler(
      { kind: "drawer", name: "Drawer 3" },
      ctx(),
    );
    await expect(
      addGridHandler({ placeId: place.id, across: 9.25, deep: 6 }, ctx()),
    ).rejects.toThrow(
      "Positions and sizes are in units of 42 mm, in steps of 0.5.",
    );
  });

  it("refuses an organiser box, in the service's words", async () => {
    const box = await createPlaceHandler(
      { kind: "other", name: "Case" },
      ctx(),
    );
    await addGridHandler({ placeId: box.id, across: 4, deep: 3 }, ctx());
    await expect(
      addGridHandler({ placeId: box.id, across: 4, deep: 3 }, ctx()),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("resizes at the right and the front, refuses half a unit at the left, and answers its undo", async () => {
    const place = await drawer();
    const grown = await resizeGridHandler(
      {
        placeId: place.id,
        across: 10,
        deep: 6,
        at: { cols: "right", rows: "front" },
      },
      ctx(),
    );
    expect(grown.place).toMatchObject({ cols: 20, rows: 12 });
    expect(grown.undo).toEqual({
      resizeGrid: { rows: 12, cols: 18, at: { cols: "right", rows: "front" } },
    });
    await expect(
      resizeGridHandler(
        {
          placeId: place.id,
          across: 10.5,
          deep: 6,
          at: { cols: "left", rows: "front" },
        },
        ctx(),
      ),
    ).rejects.toThrow(/Choose Right, or add a whole unit at the left\./);
    expect(
      resizeGridSchema.safeParse({
        placeId: "x",
        across: 9,
        deep: 6,
        at: { cols: "up", rows: "front" },
      }).success,
    ).toBe(false);
  });

  it("removes a grid only while no bin sits on it", async () => {
    const place = await drawer();
    const { bins } = await arrangeHandler(
      { gridId: place.id, changes: [add(0, 0)] },
      ctx(),
    );
    await expect(
      removeGridHandler({ placeId: place.id }, ctx()),
    ).rejects.toThrow("Lift the bins off the grid first: 1 bin sits on it.");
    await arrangeHandler(
      {
        gridId: place.id,
        changes: [{ op: "liftOut", binId: bins[0]?.id as string }],
      },
      ctx(),
    );
    const gone = await removeGridHandler({ placeId: place.id }, ctx());
    expect(gone.undo).toEqual({ addGrid: { rows: 12, cols: 18 } });
  });
});

describe("arranging bins", () => {
  it("adds with a height, answers its undo, and the undo applied gives back the start", async () => {
    const place = await drawer();
    const answer = await arrangeHandler(
      { gridId: place.id, changes: [add(0, 0, 2, 10, 6)] },
      ctx(),
    );
    expect(answer.bins[0]).toMatchObject({
      name: "Bin 1",
      heightUnits: 6,
      place: "A1-A5",
    });
    await arrangeHandler({ gridId: place.id, changes: answer.undo }, ctx());
    expect((await getBinGrid(t.db, place.id)).bins).toHaveLength(0);
  });

  it("takes a footprint on a moveTo, and the undo of a move that resized a bin carries it", async () => {
    const place = await drawer();
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const loose = await createLocation(t.db, {
      kind: "box",
      name: "Loose",
      parentId: shelf.id,
    });
    const answer = await arrangeHandler(
      {
        gridId: place.id,
        changes: [{ op: "moveTo", binId: loose.id, parentId: place.id }],
      },
      ctx(),
    );
    expect(answer.undo).toEqual([
      {
        op: "moveTo",
        binId: loose.id,
        parentId: shelf.id,
        spans: { rowSpan: 1, colSpan: 1 },
      },
    ]);
    // What the page sends back goes through the action's own schema.
    const back = arrangeSchema.safeParse({
      gridId: place.id,
      changes: answer.undo,
    });
    expect(back.success).toBe(true);
    await arrangeHandler({ gridId: place.id, changes: answer.undo }, ctx());
    expect((await getBinGrid(t.db, place.id)).offGrid).toHaveLength(0);
  });

  it("moves a bin with no stock movement and swaps two bins in one call", async () => {
    const place = await drawer();
    const made = await arrangeHandler(
      { gridId: place.id, changes: [add(0, 0), add(2, 0)] },
      ctx(),
    );
    const [a, b] = made.bins;
    const before = rowsOf<{ n: string }>(
      await t.db.execute(sql`select count(*)::text as n from stock_movements`),
    )[0]?.n;
    const swapped = await arrangeHandler(
      {
        gridId: place.id,
        changes: [
          {
            op: "place",
            binId: a?.id as string,
            rect: { rowIdx: 0, colIdx: 2, rowSpan: 2, colSpan: 2 },
          },
          {
            op: "place",
            binId: b?.id as string,
            rect: { rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 2 },
          },
        ],
      },
      ctx(),
    );
    expect(swapped.bins.map((x) => x.place).sort()).toEqual(["A1", "B1"]);
    const after = rowsOf<{ n: string }>(
      await t.db.execute(sql`select count(*)::text as n from stock_movements`),
    )[0]?.n;
    expect(after).toBe(before);
  });

  it("refuses a bin over another with the service's sentence, and a misspelt field or a bad height at the schema", async () => {
    const place = await drawer();
    await arrangeHandler({ gridId: place.id, changes: [add(0, 0)] }, ctx());
    await expect(
      arrangeHandler({ gridId: place.id, changes: [add(0, 0)] }, ctx()),
    ).rejects.toBeInstanceOf(ConflictError);
    const misspelt = arrangeSchema.safeParse({
      gridId: "g",
      changes: [
        {
          op: "add",
          rect: { rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 2 },
          colour: "red",
        },
      ],
    });
    expect(misspelt.success).toBe(false);
    const tall = arrangeSchema.safeParse({
      gridId: "g",
      changes: [add(0, 0, 2, 2, 31)],
    });
    expect(tall.success).toBe(false);
  });

  it("through runAction a refusal is the sentence, and a cell off the grid is refused", async () => {
    const place = await drawer();
    const result = await runAction(
      arrangeSchema,
      { gridId: place.id, changes: [add(17, 0)] },
      arrangeHandler,
      { requireUser: async () => ({ id: "test" }) as never, getDb: () => t.db },
    );
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error.message).toMatch(
        /does not fit: the grid is 9 units across\./,
      );
  });
});

describe("a bin's height", () => {
  it("sets it, answers the one before, and refuses 6.5 and 31 with the sentence", async () => {
    const place = await drawer();
    const { bins } = await arrangeHandler(
      { gridId: place.id, changes: [add(0, 0)] },
      ctx(),
    );
    const id = bins[0]?.id as string;
    const set = await setHeightHandler({ binId: id, heightUnits: 9 }, ctx());
    expect(set).toMatchObject({ previous: null });
    expect(set.bin.heightUnits).toBe(9);
    const back = await setHeightHandler(
      { binId: id, heightUnits: set.previous },
      ctx(),
    );
    expect(back.bin.heightUnits).toBeNull();
    for (const bad of [6.5, 31, 0]) {
      const parsed = setHeightSchema.safeParse({ binId: id, heightUnits: bad });
      expect(parsed.success).toBe(false);
      if (!parsed.success)
        expect(parsed.error.issues[0]?.message).toBe(HEIGHT_MESSAGE);
    }
    await expect(
      setHeightHandler({ binId: place.id, heightUnits: 3 }, ctx()),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("put in a bin", () => {
  it("moves the whole quantity in one ledger move, keeps the bin, and undoes it", async () => {
    const place = await drawer();
    const { bins } = await arrangeHandler(
      { gridId: place.id, changes: [add(0, 0)] },
      ctx(),
    );
    const bin = bins[0]?.id as string;
    const item = await makeItem(t.db, {
      name: "2.5 mm hex driver",
      kind: "tool",
    });
    await makeMovement(t.db, item.id, place.id, 3);
    const put = await putInBinHandler(
      { itemId: item.id, fromLocationId: place.id, toLocationId: bin },
      ctx(),
    );
    expect(put.moved).toBe(3);
    const qty = async (location: string) =>
      rowsOf<{ qty: number }>(
        await t.db.execute(
          sql`select qty from stock where item_id = ${item.id} and location_id = ${location}`,
        ),
      )[0]?.qty;
    expect(await qty(bin)).toBe(3);
    expect(await qty(place.id)).toBeUndefined();
    await undoPutHandler(
      {
        itemId: item.id,
        fromLocationId: place.id,
        toLocationId: bin,
        movementId: put.movementId,
      },
      ctx(),
    );
    expect(await qty(place.id)).toBe(3);
  });

  it("leaves an item at 0 with its one home when the second step fails (both steps are one transaction)", async () => {
    const place = await drawer();
    const { bins } = await arrangeHandler(
      { gridId: place.id, changes: [add(0, 0)] },
      ctx(),
    );
    const bin = bins[0]?.id as string;
    const item = await makeItem(t.db, { name: "Pin vice", kind: "tool" });
    await t.db.execute(
      sql`insert into stock (item_id, location_id, qty) values (${item.id}, ${place.id}, 0)`,
    );
    // The take-off of the old home fails.
    await t.db.execute(sql`
      create function refuse_unassign() returns trigger language plpgsql as $$
      begin raise exception 'the old home cannot be taken off'; end $$
    `);
    await t.db.execute(sql`
      create trigger refuse_unassign before delete on stock
        for each row execute function refuse_unassign()
    `);
    try {
      await expect(
        putInBinHandler(
          { itemId: item.id, fromLocationId: place.id, toLocationId: bin },
          ctx(),
        ),
      ).rejects.toThrow();
    } finally {
      await t.db.execute(sql`drop trigger refuse_unassign on stock`);
      await t.db.execute(sql`drop function refuse_unassign()`);
    }
    const rows = rowsOf<{ location_id: string }>(
      await t.db.execute(
        sql`select location_id from stock where item_id = ${item.id}`,
      ),
    );
    expect(rows.map((r) => r.location_id)).toEqual([place.id]);
  });

  it("moves an item that lives there at 0 by changing its home, and undoes that", async () => {
    const place = await drawer();
    const { bins } = await arrangeHandler(
      { gridId: place.id, changes: [add(0, 0)] },
      ctx(),
    );
    const bin = bins[0]?.id as string;
    const item = await makeItem(t.db, {
      name: "T10 Torx driver",
      kind: "tool",
    });
    await t.db.execute(
      sql`insert into stock (item_id, location_id, qty) values (${item.id}, ${place.id}, 0)`,
    );
    const put = await putInBinHandler(
      { itemId: item.id, fromLocationId: place.id, toLocationId: bin },
      ctx(),
    );
    expect(put).toEqual({ movementId: null, moved: 0 });
    await undoPutHandler(
      {
        itemId: item.id,
        fromLocationId: place.id,
        toLocationId: bin,
        movementId: null,
      },
      ctx(),
    );
    const rows = rowsOf<{ location_id: string }>(
      await t.db.execute(
        sql`select location_id from stock where item_id = ${item.id}`,
      ),
    );
    expect(rows.map((r) => r.location_id)).toEqual([place.id]);
  });
});
