import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { archivedWords } from "@/lib/archived-words";
import { runAction } from "@/server/actions";
import { stock, stockChecks } from "@/server/db/schema";
import { ConflictError, NotFoundError } from "@/server/errors";
import { createItem } from "@/server/services/items";
import {
  archiveLocation,
  createBox,
  createLocation,
  getTree,
} from "@/server/services/locations";
import { adjustStock } from "@/server/services/stock";
import {
  getCheck,
  listChecks,
  startCheck,
} from "@/server/services/stock-checks";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import {
  abandonHandler,
  clearHandler,
  commitHandler,
  confirmStartHandler,
  countHandler,
  foundHandler,
  matchesHandler,
  searchFoundHandler,
} from "./handlers";
import { checkEntries, placesToCheck } from "./list-data";
import {
  checkSchema,
  commitSchema,
  confirmStartSchema,
  countSchema,
  lineSchema,
  searchSchema,
} from "./schemas";
import { loadCheckView } from "./view";

const t = setupTestDb();
const actor = "user:test";
const ctx = () => ({ db: t.db, actor });
const user = { id: "11111111-1111-4111-8111-111111111111", username: "owner" };
const signedIn = { requireUser: async () => user, getDb: () => t.db };

beforeEach(async () => {
  await resetData(t.db);
});

async function world() {
  const { box, compartments } = await createBox(t.db, {
    name: "Box 01",
    rows: 2,
    cols: 2,
  });
  const [a1, b1] = compartments;
  if (!a1 || !b1) throw new Error("no compartments");
  const insert = await createItem(
    t.db,
    {
      kind: "part",
      name: "Heat-set insert",
      spec: "M3×5×4",
      placement: { locationId: b1.id, quantity: 132 },
    },
    actor,
  );
  const nut = await createItem(
    t.db,
    {
      kind: "part",
      name: "Hex nut",
      spec: "M3",
      placement: { locationId: a1.id, quantity: 20 },
    },
    actor,
  );
  const check = await startCheck(t.db, { scopeLocationId: box.id }, actor);
  const line = (item: { id: string }, place: { id: string }) => ({
    checkId: check.id,
    itemId: item.id,
    locationId: place.id,
  });
  return { box, a1, b1, insert, nut, check, line };
}

async function qty(itemId: string) {
  const rows = await t.db.select().from(stock).where(eq(stock.itemId, itemId));
  return rows.map((r) => r.qty);
}

describe("counting handlers", () => {
  it("saves a count at once, without touching stock", async () => {
    const w = await world();
    const saved = await countHandler(
      countSchema.parse({ ...w.line(w.insert, w.b1), countedQty: 128 }),
      ctx(),
    );
    expect(saved).toMatchObject({ expectedQty: 132, countedQty: 128 });
    expect(await qty(w.insert.id)).toEqual([132]);
    expect((await getCheck(t.db, w.check.id)).progress.counted).toBe(1);
  });

  it("marks matches, and clears a count", async () => {
    const w = await world();
    const matched = await matchesHandler(
      lineSchema.parse(w.line(w.nut, w.a1)),
      ctx(),
    );
    expect(matched.countedQty).toBe(20);
    const cleared = await clearHandler(
      lineSchema.parse(w.line(w.nut, w.a1)),
      ctx(),
    );
    expect(cleared.countedQty).toBeNull();
  });

  it("adds a found item in this place with 0 expected", async () => {
    const w = await world();
    const stray = await createItem(
      t.db,
      { kind: "part", name: "Stray washer" },
      actor,
    );
    const added = await foundHandler(
      countSchema.parse({ ...w.line(stray, w.a1), countedQty: 3 }),
      ctx(),
    );
    expect(added).toMatchObject({ expectedQty: 0, countedQty: 3 });
  });

  it("finds items to add by name", async () => {
    await world();
    const found = await searchFoundHandler(
      searchSchema.parse({ query: "washer" }),
      ctx(),
    );
    expect(found).toEqual([]);
    const some = await searchFoundHandler(
      searchSchema.parse({ query: "hex" }),
      ctx(),
    );
    expect(some.map((i) => i.name)).toContain("Hex nut");
  });

  it("validates the count through the action wrapper", async () => {
    const w = await world();
    const bad = await runAction(
      countSchema,
      { ...w.line(w.insert, w.b1), countedQty: -2 },
      countHandler,
      signedIn,
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok)
      expect(bad.error.fields?.countedQty).toBe("A count cannot be below 0.");
    const fraction = await runAction(
      countSchema,
      { ...w.line(w.insert, w.b1), countedQty: 1.5 },
      countHandler,
      signedIn,
    );
    expect(fraction.ok).toBe(false);
  });
});

describe("commitHandler", () => {
  it("leaves uncounted lines alone by default", async () => {
    const w = await world();
    await countHandler(
      countSchema.parse({ ...w.line(w.insert, w.b1), countedQty: 128 }),
      ctx(),
    );
    const summary = await commitHandler(
      commitSchema.parse({ checkId: w.check.id }),
      ctx(),
    );
    expect(summary).toMatchObject({ adjusted: 1, totalRemoved: 4 });
    expect(await qty(w.insert.id)).toEqual([128]);
    expect(await qty(w.nut.id)).toEqual([20]);
  });

  it("treats uncounted lines as zero when asked", async () => {
    const w = await world();
    await commitHandler(
      commitSchema.parse({ checkId: w.check.id, treatUncountedAsZero: true }),
      ctx(),
    );
    expect(await qty(w.insert.id)).toEqual([0]);
    expect(await qty(w.nut.id)).toEqual([0]);
  });

  it("cannot be repeated: a finished check is closed", async () => {
    const w = await world();
    await commitHandler(commitSchema.parse({ checkId: w.check.id }), ctx());
    const again = await runAction(
      commitSchema,
      { checkId: w.check.id },
      commitHandler,
      signedIn,
    );
    expect(again.ok).toBe(false);
  });
});

describe("abandonHandler", () => {
  it("closes the check and changes no stock", async () => {
    const w = await world();
    await countHandler(
      countSchema.parse({ ...w.line(w.insert, w.b1), countedQty: 1 }),
      ctx(),
    );
    await abandonHandler(checkSchema.parse({ checkId: w.check.id }), ctx());
    expect((await getCheck(t.db, w.check.id)).status).toBe("abandoned");
    expect(await qty(w.insert.id)).toEqual([132]);
  });
});

describe("loadCheckView", () => {
  it("gives the lines in order with their places, and the box for the map", async () => {
    const w = await world();
    const view = await loadCheckView(t.db, w.check.id);
    expect(view.scopeName).toBe("Box 01");
    expect(view.lines.map((l) => [l.place, l.itemName, l.expectedQty])).toEqual(
      [
        ["Box 01 / A1", "Hex nut", 20],
        ["Box 01 / B1", "Heat-set insert", 132],
      ],
    );
    expect(view.lines[0]?.key).toBe(`${w.a1.id}.${w.nut.id}`);
    expect(view.boxes).toHaveLength(1);
    expect(view.boxes[0]).toMatchObject({ name: "Box 01", rows: 2, cols: 2 });
    expect(view.boxes[0]?.cells).toHaveLength(4);
    expect(view.boxOfCell[w.a1.id]).toBe(w.box.id);
  });
});

describe("loadCheckView of an open check", () => {
  it("carries what moved since the count and what Finish will set", async () => {
    const w = await world();
    await countHandler(
      countSchema.parse({ ...w.line(w.insert, w.b1), countedQty: 125 }),
      ctx(),
    );
    await new Promise((resolve) => setTimeout(resolve, 15));
    await adjustStock(
      t.db,
      {
        itemId: w.insert.id,
        locationId: w.b1.id,
        delta: -2,
        reason: "consume",
      },
      actor,
    );
    const view = await loadCheckView(t.db, w.check.id);
    const insert = view.lines.find((l) => l.itemId === w.insert.id);
    expect(insert).toMatchObject({
      countedQty: 125,
      currentQty: 130,
      movedSinceCount: -2,
      commitQty: 123,
    });
    const nut = view.lines.find((l) => l.itemId === w.nut.id);
    expect(nut).toMatchObject({ movedSinceCount: 0, commitQty: null });
  });
});

describe("loadCheckView of a finished check", () => {
  it("lists every line the commit wrote, with the real change and the stock it found", async () => {
    const w = await world();
    // Stock moves while the check is open: 5 of the inserts are taken out (132 -> 127).
    await adjustStock(
      t.db,
      {
        itemId: w.insert.id,
        locationId: w.b1.id,
        delta: -5,
        reason: "consume",
      },
      actor,
    );
    // The shelf holds 122, and three more nuts than the system says.
    await countHandler(
      countSchema.parse({ ...w.line(w.insert, w.b1), countedQty: 122 }),
      ctx(),
    );
    await countHandler(
      countSchema.parse({ ...w.line(w.nut, w.a1), countedQty: 23 }),
      ctx(),
    );
    const done = await commitHandler(
      commitSchema.parse({ checkId: w.check.id }),
      ctx(),
    );
    expect(done.adjusted).toBe(2);
    const view = await loadCheckView(t.db, w.check.id);
    expect(view.status).toBe("committed");
    // Both lines are listed. The insert's change is what the commit removed
    // (127 -> 122), not the count minus a snapshot taken before the take-out
    // (which would say -10, "132 -> 122").
    expect(view.changes.map((c) => c.itemName)).toEqual([
      "Hex nut",
      "Heat-set insert",
    ]);
    expect(view.changes[0]).toMatchObject({ delta: 3, from: 20, to: 23 });
    expect(view.changes[1]).toMatchObject({ delta: -5, from: 127, to: 122 });
    const total = view.changes.reduce((sum, c) => sum + c.delta, 0);
    expect(total).toBe(done.totalAdded - done.totalRemoved);
    expect(view.changes.length).toBe(done.adjusted);
  });

  it("still lists a line when more than 100 later movements crowd its place", async () => {
    const w = await world();
    await countHandler(
      countSchema.parse({ ...w.line(w.nut, w.a1), countedQty: 23 }),
      ctx(),
    );
    await commitHandler(commitSchema.parse({ checkId: w.check.id }), ctx());
    // The place is busy afterwards: far more than the 100 newest movements.
    for (let i = 0; i < 105; i++) {
      await adjustStock(
        t.db,
        {
          itemId: w.insert.id,
          locationId: w.a1.id,
          delta: 1,
          reason: "receive",
        },
        actor,
      );
    }
    const view = await loadCheckView(t.db, w.check.id);
    expect(view.changes).toHaveLength(1);
    expect(view.changes[0]).toMatchObject({
      itemName: "Hex nut",
      delta: 3,
      from: 20,
      to: 23,
    });
  });

  it("an open check lists no changes", async () => {
    const w = await world();
    expect((await loadCheckView(t.db, w.check.id)).changes).toEqual([]);
  });
});

describe("list data", () => {
  it("offers places that hold something, never a single compartment", async () => {
    const w = await world();
    const places = placesToCheck(await getTree(t.db), new Set([w.box.id]));
    expect(places).toEqual([
      {
        value: expect.any(String),
        label: "Box 01",
        items: 2,
        inProgress: true,
      },
    ]);
  });

  it("summarises checks for the lists", async () => {
    const w = await world();
    await commitHandler(commitSchema.parse({ checkId: w.check.id }), ctx());
    const [entry] = checkEntries((await listChecks(t.db)).checks);
    expect(entry).toMatchObject({
      name: "Box 01",
      status: "committed",
      total: 2,
    });
  });
});

describe("confirmStartHandler", () => {
  const count = async () => (await t.db.select().from(stockChecks)).length;

  it("starts a check and returns its id", async () => {
    const { box } = await createBox(t.db, { name: "Box 07", rows: 1, cols: 2 });
    const parsed = confirmStartSchema.parse({ place: box.id });
    const result = await confirmStartHandler(parsed, ctx());
    expect(await count()).toBe(1);
    const [row] = await t.db.select().from(stockChecks);
    expect(result.checkId).toBe(row?.id);
    expect(row?.scopeLocationId).toBe(box.id);
  });

  it("takes the place by its code as well as by its id", async () => {
    const { box } = await createBox(t.db, { name: "Box 08", rows: 1, cols: 1 });
    const code = box.code;
    if (!code) throw new Error("the box has no code");
    const result = await confirmStartHandler({ place: code }, ctx());
    expect(result.checkId).toBeTruthy();
  });

  it("returns the open check for this place", async () => {
    const { box } = await createBox(t.db, { name: "Box 09", rows: 1, cols: 1 });
    const first = await confirmStartHandler({ place: box.id }, ctx());
    const second = await confirmStartHandler({ place: box.id }, ctx());
    expect(second.checkId).toBe(first.checkId);
    expect(await count()).toBe(1);
  });

  it("returns the open check around it without starting another", async () => {
    const { box, compartments } = await createBox(t.db, {
      name: "Box 10",
      rows: 1,
      cols: 2,
    });
    const around = await confirmStartHandler({ place: box.id }, ctx());
    const inside = compartments[0];
    if (!inside) throw new Error("no compartment");
    const result = await confirmStartHandler({ place: inside.id }, ctx());
    expect(result.checkId).toBe(around.checkId);
    expect(await count()).toBe(1);
  });

  it("an unknown place is not found, and starts nothing", async () => {
    await expect(
      confirmStartHandler(
        { place: "00000000-0000-4000-8000-000000000001" },
        ctx(),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      confirmStartHandler({ place: "NOSUCH" }, ctx()),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await count()).toBe(0);
  });

  it("runs as an action: a failure is a result, not a throw", async () => {
    const { box } = await createBox(t.db, { name: "Box 11", rows: 1, cols: 1 });
    const result = await runAction(
      confirmStartSchema,
      { place: box.id },
      confirmStartHandler,
      signedIn,
    );
    expect(result.ok).toBe(true);
    const missing = await runAction(
      confirmStartSchema,
      { place: "NOSUCH" },
      confirmStartHandler,
      signedIn,
    );
    expect(missing.ok).toBe(false);
  });

  it("refuses an archived place with the words and the reason, and starts nothing", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Old shelf",
    });
    await archiveLocation(t.db, shelf.id);
    const refusal = await confirmStartHandler({ place: shelf.id }, ctx()).catch(
      (error) => error,
    );
    expect(refusal).toBeInstanceOf(ConflictError);
    expect(refusal.message).toBe(archivedWords("Old shelf", "count"));
    expect(await count()).toBe(0);
    // As the confirm page's action returns it.
    const result = await runAction(
      confirmStartSchema,
      { place: shelf.id },
      confirmStartHandler,
      signedIn,
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "conflict",
        message: archivedWords("Old shelf", "count"),
        details: { reason: "archived", id: shelf.id },
      },
    });
    expect(await count()).toBe(0);
  });

  it("refuses a place inside an archived place and names the archived one", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Old shelf",
    });
    const inside = await createLocation(t.db, {
      kind: "box",
      name: "Inside box",
      parentId: shelf.id,
    });
    await archiveLocation(t.db, inside.id);
    await archiveLocation(t.db, shelf.id);
    await expect(
      confirmStartHandler({ place: inside.id }, ctx()),
    ).rejects.toMatchObject({
      message: archivedWords("Inside box", "count"),
    });
    expect(await count()).toBe(0);
  });

  it("refuses an empty or oversized place", () => {
    expect(confirmStartSchema.safeParse({ place: "" }).success).toBe(false);
    expect(
      confirmStartSchema.safeParse({ place: "x".repeat(65) }).success,
    ).toBe(false);
    expect(confirmStartSchema.safeParse({}).success).toBe(false);
  });
});
