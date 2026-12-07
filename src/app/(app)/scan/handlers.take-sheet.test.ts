import { asc, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leftText } from "@/components/scan/left-text";

// Lets one test make a place "exist" for the take's checks while the database no longer has it: the
// place deleted by another request between the checks and the stock change.
const ghost = vi.hoisted(() => ({ id: null as string | null }));
vi.mock("@/server/services/items", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/services/items")>();
  return {
    ...real,
    getItem: async (...args: Parameters<typeof real.getItem>) => {
      const detail = await real.getItem(...args);
      if (!ghost.id) return detail;
      return {
        ...detail,
        stock: [
          ...detail.stock,
          { locationId: ghost.id, path: "Gone", code: null, quantity: 9 },
        ],
      };
    },
  };
});
vi.mock("@/server/services/locations", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("@/server/services/locations")>();
  return {
    ...real,
    getPaths: async (...args: Parameters<typeof real.getPaths>) => {
      const paths = await real.getPaths(...args);
      if (ghost.id && args[1].includes(ghost.id)) {
        paths.set(ghost.id, [
          { id: ghost.id, name: "Gone", kind: "box", code: null },
        ]);
      }
      return paths;
    },
    findPlaceForNewItem: async (
      ...args: Parameters<typeof real.findPlaceForNewItem>
    ) => {
      if (ghost.id && args[1] === ghost.id) {
        return { id: ghost.id, code: null, path: "Gone" };
      }
      return real.findPlaceForNewItem(...args);
    },
  };
});

import { runAction } from "@/server/actions";
import { locations, stockMovements } from "@/server/db/schema";
import {
  ConflictError,
  InsufficientStockError,
  NotFoundError,
  UnauthorisedError,
} from "@/server/errors";
import { archiveItem, createItem, getItem } from "@/server/services/items";
import { createBox } from "@/server/services/locations";
import { setDefaultMinQty } from "@/server/services/minimum";
import { clearSetting } from "@/server/services/settings";
import { adjustStock } from "@/server/services/stock";
import { resetData, setupTestDb, warmPool } from "../../../../test/helpers/db";
import { putAwayWorld } from "../../../../test/helpers/put-away-world";
import {
  lookupHandler,
  takeStockHandler,
  takeViewHandler,
  undoHandler,
} from "./handlers";
import {
  lookupSchema,
  takeStockSchema,
  takeViewSchema,
  undoSchema,
} from "./schemas";

/**
 * Take out's server side: the lookup that opens the sheet (and takes nothing), the view of the places a
 * part can be taken from (it reads only), and the press that takes a number from one place.
 */

const t = setupTestDb();
const actor = "user:test";
const ctx = () => ({ db: t.db, actor });
const user = { id: "11111111-1111-4111-8111-111111111111", username: "owner" };
const signedIn = {
  requireUser: async () => user,
  getDb: () => t.db,
  log: () => undefined,
};
const BASE = "https://bindex.example.com";

type World = Awaited<ReturnType<typeof putAwayWorld>>;
let w: World;

beforeEach(async () => {
  ghost.id = null;
  await resetData(t.db);
  w = await putAwayWorld(t.db, actor);
});

const lookTake = (text: string) =>
  lookupHandler(lookupSchema.parse({ text, mode: "take" }), ctx());
const viewOf = (input: Record<string, unknown>) =>
  takeViewHandler(takeViewSchema.parse(input), ctx());
const press = (input: Record<string, unknown>) =>
  takeStockHandler(takeStockSchema.parse(input), ctx());
const pressAction = (input: Record<string, unknown>) =>
  runAction(takeStockSchema, input, takeStockHandler, signedIn);

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

const movementsOf = (itemId: string) =>
  t.db
    .select()
    .from(stockMovements)
    .where(eq(stockMovements.itemId, itemId))
    .orderBy(asc(stockMovements.id));
const takes = async (itemId: string) =>
  (await movementsOf(itemId)).filter((m) => m.reason === "consume");
const takenIn = async (itemId: string) =>
  (await takes(itemId)).reduce((sum, m) => sum - m.delta, 0);
const quantityAt = async (itemId: string, locationId: string) =>
  (await getItem(t.db, itemId)).stock.find((r) => r.locationId === locationId)
    ?.quantity;

/** The insert also lives in Box 03 / A1, with 40. */
async function insertInTwoPlaces(quantity = 40) {
  await adjustStock(
    t.db,
    {
      itemId: w.insert.id,
      locationId: w.magnetCell.id,
      delta: quantity,
      reason: "receive",
    },
    actor,
  );
  return w.magnetCell;
}

// --- The lookup -----------------------------------------------------------------------------

describe("Take out's lookup opens the sheet and takes nothing", () => {
  it.each([
    ["a Bindex code", (code: string) => code],
    ["a label link", (code: string) => `${BASE}/I/${code}`],
    [
      "a label link on another host",
      (code: string) => `https://other.example.net/i/${code}`,
    ],
    ["a store code one part carries", () => "AB012"],
    ["a remembered barcode one part carries", () => "5012345678900"],
  ])("%s answers take-item for the part, with its place", async (_name, text) => {
    const before = await movementsOf(w.insert.id);
    const answer = await lookTake(text(String(w.insert.code)));
    if (answer.kind !== "take-item") throw new Error(`got ${answer.kind}`);
    expect(answer.view.item).toMatchObject({
      id: w.insert.id,
      name: "Heat-set insert",
      spec: "M3×5×4",
      quantity: 132,
      archived: false,
    });
    expect(answer.view.from).toMatchObject({
      locationId: w.b2.id,
      quantity: 132,
      short: "Box 01 / B2",
      path: "Office / Shelf A / Box 01 / B2",
      archived: false,
      first: false,
    });
    expect(answer.view.places.map((p) => [p.locationId, p.quantity])).toEqual([
      [w.b2.id, 132],
    ]);
    expect(await movementsOf(w.insert.id)).toEqual(before);
  });

  it("a part in two places: from is the fullest, places lists both, most first", async () => {
    const cell = await insertInTwoPlaces(40);
    const answer = await lookTake(String(w.insert.code));
    if (answer.kind !== "take-item") throw new Error("not take-item");
    expect(answer.view.from?.locationId).toBe(w.b2.id);
    expect(answer.view.places.map((p) => [p.locationId, p.quantity])).toEqual([
      [w.b2.id, 132],
      [cell.id, 40],
    ]);
    expect(answer.view.item.quantity).toBe(172);
  });

  it("a place that holds none is left out of places, and the fullest one starts", async () => {
    await adjustStock(
      t.db,
      { itemId: w.insert.id, locationId: w.a1.id, delta: 5, reason: "receive" },
      actor,
    );
    await adjustStock(
      t.db,
      {
        itemId: w.insert.id,
        locationId: w.a1.id,
        delta: -5,
        reason: "consume",
      },
      actor,
    );
    // The part still lives at A1, with 0.
    expect((await getItem(t.db, w.insert.id)).stock).toHaveLength(2);
    const answer = await lookTake(String(w.insert.code));
    if (answer.kind !== "take-item") throw new Error("not take-item");
    expect(answer.view.places.map((p) => p.locationId)).toEqual([w.b2.id]);
    expect(answer.view.from?.locationId).toBe(w.b2.id);
  });

  it("a part with none anywhere starts on the place holding 0, and lists no place", async () => {
    await adjustStock(
      t.db,
      {
        itemId: w.socket.id,
        locationId: w.a1.id,
        delta: -12,
        reason: "consume",
      },
      actor,
    );
    const answer = await lookTake(String(w.socket.code));
    if (answer.kind !== "take-item") throw new Error("not take-item");
    expect(answer.view.from).toMatchObject({
      locationId: w.a1.id,
      quantity: 0,
    });
    expect(answer.view.places).toEqual([]);
  });

  it("places that hold the same number come lowest location id first, and from is the lowest", async () => {
    const cell = await insertInTwoPlaces(132);
    const lowest = [w.b2.id, cell.id].sort()[0];
    const highest = [w.b2.id, cell.id].sort()[1];
    const answer = await lookTake(String(w.insert.code));
    if (answer.kind !== "take-item") throw new Error("not take-item");
    expect(answer.view.places.map((p) => p.locationId)).toEqual([
      lowest,
      highest,
    ]);
    expect(answer.view.from?.locationId).toBe(lowest);
  });

  it("a tool, and a bagged part counted in pieces", async () => {
    const { compartments } = await createBox(t.db, {
      name: "Box 09",
      rows: 1,
      cols: 1,
    });
    const cell = compartments[0];
    if (!cell) throw new Error("no compartment");
    const cutters = await createItem(
      t.db,
      {
        kind: "tool",
        name: "Flush cutters",
        placement: { locationId: cell.id, quantity: 1 },
      },
      actor,
    );
    const tool = await lookTake(String(cutters.code));
    if (tool.kind !== "take-item") throw new Error("not take-item");
    expect(tool.view.item.kind).toBe("tool");
    expect(tool.view.from?.quantity).toBe(1);
    // The insert is bagged in 20: its place still counts pieces.
    expect((await getItem(t.db, w.insert.id)).labelQty).toBe(20);
    const bagged = await lookTake(String(w.insert.code));
    if (bagged.kind !== "take-item") throw new Error("not take-item");
    expect(bagged.view.from?.quantity).toBe(132);
  });

  it("a part with no place yet has no place to take from", async () => {
    const answer = await lookTake(String(w.wing.code));
    if (answer.kind !== "take-item") throw new Error("not take-item");
    expect(answer.view.from).toBeNull();
    expect(answer.view.places).toEqual([]);
    expect(answer.view.item.archived).toBe(false);
  });

  it("an archived part found by its label says so", async () => {
    await archiveItem(t.db, w.socket.id);
    const answer = await lookTake(String(w.socket.code));
    if (answer.kind !== "take-item") throw new Error("not take-item");
    expect(answer.view.item.archived).toBe(true);
    expect(answer.view.from?.quantity).toBe(12);
  });

  it("a place inside an archived place that holds some is listed as archived", async () => {
    const cell = await insertInTwoPlaces(40);
    // Stock cannot arrive in an archived place and an archived place cannot hold any, so the state is
    // made the way the API could reach it: the place is marked archived while it holds some.
    await t.db
      .update(locations)
      .set({ archivedAt: sql`now()` })
      .where(eq(locations.id, w.box3.id));
    const answer = await lookTake(String(w.insert.code));
    if (answer.kind !== "take-item") throw new Error("not take-item");
    expect(answer.view.places.map((p) => [p.locationId, p.archived])).toEqual([
      [w.b2.id, false],
      [cell.id, true],
    ]);
  });

  it.each([
    ["a name that fits one part", "Wing nut"],
    ["a shop address", "https://shop.example.com/p/heat-set-insert"],
  ])("%s lists the matches and takes nothing", async (_name, text) => {
    const answer = await lookTake(text);
    expect(answer.kind).toBe("matches");
    for (const item of [w.insert, w.wing]) {
      expect(await takes(item.id)).toEqual([]);
    }
  });

  it("a code several parts carry lists them, a place's label gives the place, an unknown label says so", async () => {
    const carried = await lookTake("5012345678917");
    expect(carried).toMatchObject({ kind: "matches", total: 2 });
    const place = await lookTake(String(w.box1.code));
    expect(place.kind).toBe("place");
    const unknown = await lookTake(`${BASE}/I/ZZZZZZ`);
    expect(unknown).toMatchObject({ kind: "unknown-label" });
  });

  it("Look up and Count still answer an item as before", async () => {
    const look = await lookupHandler(
      lookupSchema.parse({ text: String(w.insert.code), mode: "look" }),
      ctx(),
    );
    expect(look.kind).toBe("item");
  });
});

// --- The view -------------------------------------------------------------------------------

describe("takeViewHandler", () => {
  it("shows a place that is not the fullest when it is asked for", async () => {
    const cell = await insertInTwoPlaces(40);
    const { view } = await viewOf({
      itemId: w.insert.id,
      locationId: cell.id,
    });
    expect(view.from).toMatchObject({
      locationId: cell.id,
      quantity: 40,
      short: "Box 03 / A1",
    });
    // The choice of places does not change with the one asked for.
    expect(view.places.map((p) => p.locationId)).toEqual([w.b2.id, cell.id]);
  });

  it("a place the part is not kept in shows 0 there, and is not 'first'", async () => {
    const { view } = await viewOf({
      itemId: w.insert.id,
      locationId: w.d1.id,
    });
    expect(view.from).toMatchObject({
      locationId: w.d1.id,
      quantity: 0,
      first: false,
      archived: false,
    });
    expect(view.places.map((p) => p.locationId)).toEqual([w.b2.id]);
  });

  it("a place that is gone is refused with the sentence", async () => {
    const error = await rejection(
      viewOf({
        itemId: w.insert.id,
        locationId: "5b5ff0a0-5b5f-4f0a-8b5f-5b5ff0a05b5f",
      }),
    );
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as Error).message).toBe(
      "That place is gone. Close this and scan the label again.",
    );
  });

  it("the named place emptied while another holds some: 0 there, the other listed", async () => {
    const cell = await insertInTwoPlaces(40);
    await adjustStock(
      t.db,
      {
        itemId: w.insert.id,
        locationId: w.b2.id,
        delta: -132,
        reason: "consume",
      },
      actor,
    );
    const { view } = await viewOf({
      itemId: w.insert.id,
      locationId: w.b2.id,
    });
    expect(view.from).toMatchObject({ locationId: w.b2.id, quantity: 0 });
    expect(view.places.map((p) => [p.locationId, p.quantity])).toEqual([
      [cell.id, 40],
    ]);
  });

  it("an archived place is marked, for the place asked for too", async () => {
    await insertInTwoPlaces(40);
    await t.db
      .update(locations)
      .set({ archivedAt: sql`now()` })
      .where(eq(locations.id, w.box3.id));
    const { view } = await viewOf({
      itemId: w.insert.id,
      locationId: w.magnetCell.id,
    });
    expect(view.from?.archived).toBe(true);
  });

  it("writes nothing", async () => {
    const cell = await insertInTwoPlaces(40);
    const movements = await movementsOf(w.insert.id);
    const stockBefore = (await getItem(t.db, w.insert.id)).stock;
    await viewOf({ itemId: w.insert.id, locationId: cell.id });
    await lookTake(String(w.insert.code));
    expect(await movementsOf(w.insert.id)).toEqual(movements);
    expect((await getItem(t.db, w.insert.id)).stock).toEqual(stockBefore);
  });

  it("answers while another request holds the stock row's lock (it takes no lock of its own)", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    let locked: () => void = () => undefined;
    const held = new Promise<void>((done) => {
      locked = done;
    });
    const holder = t.db.transaction(async (tx) => {
      await adjustStock(
        tx,
        {
          itemId: w.insert.id,
          locationId: w.b2.id,
          delta: -3,
          reason: "consume",
        },
        actor,
      );
      locked();
      await gate;
    });
    await held;
    try {
      const { view } = await viewOf({
        itemId: w.insert.id,
        locationId: w.b2.id,
      });
      // The other request has not committed: its 3 are not taken yet.
      expect(view.from?.quantity).toBe(132);
    } finally {
      release();
      await holder;
    }
  });
});

// --- One press ------------------------------------------------------------------------------

describe("takeStockHandler: one movement", () => {
  it("takes the number from the place it names, with one consume", async () => {
    const done = await press({
      itemId: w.insert.id,
      locationId: w.b2.id,
      amount: 3,
      key: "take-key-0001",
    });
    expect(done).toMatchObject({ removed: 3, left: 129 });
    expect(done.item).toMatchObject({ id: w.insert.id, quantity: 129 });
    const rows = await takes(w.insert.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      locationId: w.b2.id,
      delta: -3,
      reason: "consume",
      idempotencyKey: "scan-take.take-key-0001",
      actor,
    });
    expect(rows[0]?.id).toBe(done.movementId);
  });

  it("takes from the second place and leaves the first as it was", async () => {
    const cell = await insertInTwoPlaces(40);
    const done = await press({
      itemId: w.insert.id,
      locationId: cell.id,
      amount: 3,
      key: "take-key-0002",
    });
    expect(done).toMatchObject({ removed: 3, left: 37 });
    expect(done.item.quantity).toBe(169);
    const rows = await takes(w.insert.id);
    expect(rows.map((r) => [r.locationId, r.delta])).toEqual([[cell.id, -3]]);
    expect(await quantityAt(w.insert.id, w.b2.id)).toBe(132);
  });

  it("takes everything that is there", async () => {
    const done = await press({
      itemId: w.socket.id,
      locationId: w.a1.id,
      amount: 12,
      key: "take-key-0003",
    });
    expect(done).toMatchObject({ removed: 12, left: 0 });
    expect(done.item.quantity).toBe(0);
    // The place stays as a row of 0: "lives here, empty".
    expect(await quantityAt(w.socket.id, w.a1.id)).toBe(0);
  });

  it("the part's answer reads the stock after the take, for the pop-up's words", async () => {
    // The insert's minimum is 20: 132 - 120 = 12 is low.
    const done = await press({
      itemId: w.insert.id,
      locationId: w.b2.id,
      amount: 120,
      key: "take-key-0004",
    });
    expect(done.item).toMatchObject({ quantity: 12, state: "low", min: 20 });
  });
});

describe("takeStockHandler: a key makes a take happen once", () => {
  const input = (over: Record<string, unknown> = {}) => ({
    itemId: w.insert.id,
    locationId: w.b2.id,
    amount: 3,
    key: "once-key-0001",
    ...over,
  });

  it("the same key again is answered as the first and writes nothing", async () => {
    const first = await press(input());
    const again = await press(input());
    expect(again.movementId).toBe(first.movementId);
    expect(again).toMatchObject({ removed: 3, left: 129 });
    expect(await takes(w.insert.id)).toHaveLength(1);
    expect(await quantityAt(w.insert.id, w.b2.id)).toBe(129);
  });

  it("the same key for another place is refused, and writes nothing", async () => {
    const cell = await insertInTwoPlaces(40);
    await press(input());
    const error = await rejection(press(input({ locationId: cell.id })));
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "That idempotency key was already used for a different request",
    );
    expect(await takes(w.insert.id)).toHaveLength(1);
    expect(await quantityAt(w.insert.id, cell.id)).toBe(40);
  });

  it("the same key for another number is refused, and writes nothing", async () => {
    await press(input());
    const error = await rejection(press(input({ amount: 4 })));
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "That idempotency key was already used for a different request",
    );
    expect(await takenIn(w.insert.id)).toBe(3);
  });

  it("two requests with one key at the same time take once, and both are answered", async () => {
    await warmPool(t.db);
    const [a, b] = await Promise.all([press(input()), press(input())]);
    expect(a.movementId).toBe(b.movementId);
    expect(await takes(w.insert.id)).toHaveLength(1);
    expect(await quantityAt(w.insert.id, w.b2.id)).toBe(129);
  });

  it("a key that made its movement is answered even when the part is archived afterwards", async () => {
    const first = await press(input());
    await archiveItem(t.db, w.insert.id);
    const again = await press(input());
    expect(again.movementId).toBe(first.movementId);
    // A new key for the archived part is refused.
    const error = await rejection(press(input({ key: "once-key-0002" })));
    expect(error).toBeInstanceOf(ConflictError);
    expect(await takes(w.insert.id)).toHaveLength(1);
  });

  it("a key that made its movement is answered even when the place is archived afterwards", async () => {
    const first = await press(input());
    await t.db
      .update(locations)
      .set({ archivedAt: sql`now()` })
      .where(eq(locations.id, w.box1.id));
    const again = await press(input());
    expect(again.movementId).toBe(first.movementId);
    expect(await takes(w.insert.id)).toHaveLength(1);
  });

  it("a key whose take failed takes nothing, so a retry with it takes once", async () => {
    const error = await rejection(press(input({ amount: 133 })));
    expect(error).toBeInstanceOf(InsufficientStockError);
    expect(await takes(w.insert.id)).toEqual([]);
    const done = await press(input({ amount: 133 - 130 }));
    expect(done.removed).toBe(3);
    expect(await takes(w.insert.id)).toHaveLength(1);
  });
});

describe("takeStockHandler: more than the place holds is refused under the row's lock", () => {
  it("refuses more than is there and removes nothing", async () => {
    const error = await rejection(
      press({
        itemId: w.insert.id,
        locationId: w.b2.id,
        amount: 133,
        key: "over-key-00001",
      }),
    );
    expect(error).toBeInstanceOf(InsufficientStockError);
    expect((error as InsufficientStockError).code).toBe("insufficient_stock");
    expect((error as Error).message).toBe(
      "Only 132 in Office / Shelf A / Box 01 / B2",
    );
    expect(await takes(w.insert.id)).toEqual([]);
    expect(await quantityAt(w.insert.id, w.b2.id)).toBe(132);
  });

  it("more than this place holds is refused even when the part has more elsewhere", async () => {
    const cell = await insertInTwoPlaces(40);
    const error = await rejection(
      press({
        itemId: w.insert.id,
        locationId: cell.id,
        amount: 41,
        key: "over-key-00002",
      }),
    );
    expect((error as Error).message).toBe(
      "Only 40 in Office / Shelf A / Box 03 / A1",
    );
    expect(await takes(w.insert.id)).toEqual([]);
  });

  it("eight takes of 3 sent at once from a pool take 9 of the 10 and refuse the rest; the ledger and stock agree", async () => {
    await adjustStock(
      t.db,
      {
        itemId: w.socket.id,
        locationId: w.a1.id,
        delta: -2,
        reason: "consume",
      },
      actor,
    );
    const before = await takenIn(w.socket.id);
    await warmPool(t.db);
    const settled = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        press({
          itemId: w.socket.id,
          locationId: w.a1.id,
          amount: 3,
          key: `race-key-${i}-0000`,
        }),
      ),
    );
    const ok = settled.filter((s) => s.status === "fulfilled");
    const refused = settled.filter((s) => s.status === "rejected");
    expect(ok).toHaveLength(3);
    expect(refused).toHaveLength(5);
    for (const s of refused) {
      if (s.status === "rejected") {
        expect(s.reason).toBeInstanceOf(InsufficientStockError);
      }
    }
    expect((await takenIn(w.socket.id)) - before).toBe(9);
    expect(await quantityAt(w.socket.id, w.a1.id)).toBe(1);
  });

  it("two takes of 6 of 10, one from each of two connections: together they never take more than is there", async () => {
    await adjustStock(
      t.db,
      {
        itemId: w.socket.id,
        locationId: w.a1.id,
        delta: -2,
        reason: "consume",
      },
      actor,
    );
    await warmPool(t.db);
    for (let round = 0; round < 6; round += 1) {
      const settled = await Promise.allSettled(
        [0, 1].map((i) =>
          press({
            itemId: w.socket.id,
            locationId: w.a1.id,
            amount: 6,
            key: `pair-key-${round}-${i}-00`,
          }),
        ),
      );
      expect(settled.filter((s) => s.status === "fulfilled")).toHaveLength(1);
      expect(await quantityAt(w.socket.id, w.a1.id)).toBe(4);
      // Put the 6 back for the next round.
      await adjustStock(
        t.db,
        {
          itemId: w.socket.id,
          locationId: w.a1.id,
          delta: 6,
          reason: "receive",
        },
        actor,
      );
    }
  });

  it("a take waits for another request holding the row, then sees what it left", async (ctx) => {
    if (t.kind !== "postgres") return ctx.skip();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    let locked: () => void = () => undefined;
    const held = new Promise<void>((done) => {
      locked = done;
    });
    const holder = t.db.transaction(async (tx) => {
      await adjustStock(
        tx,
        {
          itemId: w.socket.id,
          locationId: w.a1.id,
          delta: -8,
          reason: "consume",
        },
        actor,
      );
      locked();
      await gate;
    });
    await held;
    let finished = false;
    const waiting = press({
      itemId: w.socket.id,
      locationId: w.a1.id,
      amount: 5,
      key: "wait-key-00001",
    }).then(
      (value) => {
        finished = true;
        return value;
      },
      (error: unknown) => {
        finished = true;
        throw error;
      },
    );
    await new Promise((done) => setTimeout(done, 300));
    // 12 were there before the other request took 8: this one has not been decided, it is waiting.
    expect(finished).toBe(false);
    release();
    await holder;
    const error = await rejection(waiting);
    expect((error as Error).message).toBe(
      "Only 4 in Office / Shelf A / Box 01 / A1",
    );
    expect(await quantityAt(w.socket.id, w.a1.id)).toBe(4);
  });
});

describe("takeStockHandler: four refusals, in order, before any movement", () => {
  const base = () => ({
    itemId: w.insert.id,
    locationId: w.b2.id,
    amount: 1,
  });
  const archivePlace = (id: string) =>
    t.db
      .update(locations)
      .set({ archivedAt: sql`now()` })
      .where(eq(locations.id, id));
  const NOT_THERE = "5b5ff0a0-5b5f-4f0a-8b5f-5b5ff0a05b5f";

  it("1. an archived part", async () => {
    await archiveItem(t.db, w.insert.id);
    const error = await rejection(press({ ...base(), key: "four-key-00001" }));
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Heat-set insert M3×5×4 is archived. Restore it from its page to take stock out.",
    );
    expect(await takes(w.insert.id)).toEqual([]);
  });

  it("1. an archived part with no spec says its name alone", async () => {
    const { compartments } = await createBox(t.db, {
      name: "Box 10",
      rows: 1,
      cols: 1,
    });
    const cell = compartments[0];
    if (!cell) throw new Error("no compartment");
    const cutters = await createItem(
      t.db,
      {
        kind: "tool",
        name: "Flush cutters",
        placement: { locationId: cell.id, quantity: 1 },
      },
      actor,
    );
    await archiveItem(t.db, cutters.id);
    const error = await rejection(
      press({
        itemId: cutters.id,
        locationId: cell.id,
        amount: 1,
        key: "four-key-00002",
      }),
    );
    expect((error as Error).message).toBe(
      "Flush cutters is archived. Restore it from its page to take stock out.",
    );
  });

  it("2. a place that is gone", async () => {
    const error = await rejection(
      press({ ...base(), locationId: NOT_THERE, key: "four-key-00003" }),
    );
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as Error).message).toBe(
      "That place is gone. Close this and scan the label again.",
    );
    expect((error as NotFoundError).details).toEqual({
      locationId: NOT_THERE,
    });
    expect(await takes(w.insert.id)).toEqual([]);
  });

  it("3. an archived place, even one that holds the part", async () => {
    await archivePlace(w.box1.id);
    const error = await rejection(press({ ...base(), key: "four-key-00004" }));
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Box 01 / B2 is archived or inside an archived place, so nothing can be taken out of it.",
    );
    expect(await takes(w.insert.id)).toEqual([]);
  });

  it("3. a place inside an archived place", async () => {
    await archivePlace(w.shelf.id);
    const error = await rejection(press({ ...base(), key: "four-key-00005" }));
    expect((error as Error).message).toBe(
      "Box 01 / B2 is archived or inside an archived place, so nothing can be taken out of it.",
    );
  });

  it("4. a place that does not hold the part", async () => {
    const error = await rejection(
      press({ ...base(), locationId: w.d1.id, key: "four-key-00006" }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Heat-set insert M3×5×4 is not kept in Box 01 / D1. Close this and scan the label again.",
    );
    expect(await takes(w.insert.id)).toEqual([]);
    // The place that does hold another part is untouched too.
    expect(await quantityAt(w.nutM3.id, w.d1.id)).toBe(210);
  });

  it("an archived part and a place that is gone: the part's sentence comes first", async () => {
    await archiveItem(t.db, w.insert.id);
    const error = await rejection(
      press({ ...base(), locationId: NOT_THERE, key: "four-key-00007" }),
    );
    expect((error as Error).message).toMatch(/is archived\. Restore it/);
  });

  it("a place that is gone and a place that is archived are told apart", async () => {
    await archivePlace(w.box3.id);
    const archived = await rejection(
      press({ ...base(), locationId: w.magnetCell.id, key: "four-key-00008" }),
    );
    const gone = await rejection(
      press({ ...base(), locationId: NOT_THERE, key: "four-key-00009" }),
    );
    expect((archived as Error).message).toMatch(/archived or inside/);
    expect((gone as Error).message).toMatch(/is gone/);
  });

  it("an archived place that does not hold the part: the archived sentence comes before 'not kept'", async () => {
    await archivePlace(w.box3.id);
    const error = await rejection(
      press({ ...base(), locationId: w.magnetCell.id, key: "four-key-00010" }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Box 03 / A1 is archived or inside an archived place, so nothing can be taken out of it.",
    );
  });

  it("an archived place and more than it holds: the archived sentence, not 'Only'", async () => {
    await archivePlace(w.box1.id);
    const error = await rejection(
      press({ ...base(), amount: 999, key: "four-key-00011" }),
    );
    expect(error).not.toBeInstanceOf(InsufficientStockError);
  });

  it("a place that does not hold the part and more than zero: 'not kept', not 'Only 0'", async () => {
    const error = await rejection(
      press({
        ...base(),
        locationId: w.d1.id,
        amount: 5,
        key: "four-key-00012",
      }),
    );
    expect((error as Error).message).toMatch(/is not kept in/);
  });

  it("a place the part lives in with 0 is not refused by the four: adjustStock says 'Only 0'", async () => {
    await adjustStock(
      t.db,
      {
        itemId: w.socket.id,
        locationId: w.a1.id,
        delta: -12,
        reason: "consume",
      },
      actor,
    );
    const error = await rejection(
      press({
        itemId: w.socket.id,
        locationId: w.a1.id,
        amount: 1,
        key: "four-key-00013",
      }),
    );
    expect(error).toBeInstanceOf(InsufficientStockError);
    expect((error as Error).message).toBe(
      "Only 0 in Office / Shelf A / Box 01 / A1",
    );
  });

  it("a place deleted after the checks passed is the same 'gone' sentence, and nothing is written", async () => {
    // The checks see a place and a stock row for it; the database does not have it.
    const missing = "6c6ff0a0-6c6f-4f0a-8c6f-6c6ff0a06c6f";
    ghost.id = missing;
    const error = await rejection(
      press({
        itemId: w.insert.id,
        locationId: missing,
        amount: 1,
        key: "four-key-00014",
      }),
    );
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as Error).message).toBe(
      "That place is gone. Close this and scan the label again.",
    );
    expect((error as NotFoundError).details).toEqual({ locationId: missing });
    ghost.id = null;
    expect(await takes(w.insert.id)).toEqual([]);
  });
});

// --- The action's words and the undo -------------------------------------------------------

describe("what the press accepts", () => {
  const valid = () => ({
    itemId: w.insert.id,
    locationId: w.b2.id,
    amount: 2,
    key: "valid-key-0001",
  });

  it.each([
    ["no amount", { amount: undefined }],
    ["an amount of 0", { amount: 0 }],
    ["a negative amount", { amount: -1 }],
    ["a fraction", { amount: 1.5 }],
    ["an amount as text", { amount: "2" }],
    ["an amount above a place's limit", { amount: 1_000_000_001 }],
    ["a short key", { key: "short" }],
    ["a key with a space", { key: "has a space 123" }],
    ["an item that is not an id", { itemId: "nope" }],
    ["no place", { locationId: undefined }],
  ])("%s is refused before anything is read", async (_name, patch) => {
    const result = await pressAction({ ...valid(), ...patch });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("validation_error");
    expect(await takes(w.insert.id)).toEqual([]);
  });

  it("the words of the amount's refusals", async () => {
    const zero = await pressAction({ ...valid(), amount: 0 });
    const fraction = await pressAction({ ...valid(), amount: 1.5 });
    const text = await pressAction({ ...valid(), amount: "2" });
    for (const [result, words] of [
      [zero, "Enter an amount of 1 or more."],
      [fraction, "Enter a whole number."],
      [text, "Enter an amount of 1 or more."],
    ] as const) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.fields?.amount).toContain(words);
    }
  });

  it("a good press answers ok through the action wrapper", async () => {
    const result = await pressAction(valid());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toMatchObject({ removed: 2, left: 130 });
  });

  it("the view's schema needs both ids", () => {
    expect(takeViewSchema.safeParse({ itemId: w.insert.id }).success).toBe(
      false,
    );
    expect(
      takeViewSchema.safeParse({ itemId: w.insert.id, locationId: w.b2.id })
        .success,
    ).toBe(true);
  });
});

describe("undoing a take", () => {
  it("puts all of them back at the place they came from, and a second undo is refused with the movement's id", async () => {
    const cell = await insertInTwoPlaces(40);
    const done = await press({
      itemId: w.insert.id,
      locationId: cell.id,
      amount: 3,
      key: "undo-key-00001",
    });
    const first = await runAction(
      undoSchema,
      { movementId: done.movementId, itemId: w.insert.id },
      undoHandler,
      signedIn,
    );
    expect(first.ok).toBe(true);
    if (first.ok) expect(first.data.item.quantity).toBe(172);
    expect(await quantityAt(w.insert.id, cell.id)).toBe(40);
    const second = await runAction(
      undoSchema,
      { movementId: done.movementId, itemId: w.insert.id },
      undoHandler,
      signedIn,
    );
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.error.code).toBe("conflict");
      expect(second.error.details).toMatchObject({
        movementId: done.movementId,
      });
    }
    expect(await quantityAt(w.insert.id, cell.id)).toBe(40);
  });
});

describe("what the pop-up says after a press (the low sentences)", () => {
  afterEach(async () => {
    await clearSetting(t.db, "defaultMinQty");
  });

  const spacer = (name: string, minQty?: number) =>
    createItem(
      t.db,
      {
        kind: "part",
        name,
        ...(minQty === undefined ? {} : { minQty }),
        placement: { locationId: w.a1.id, quantity: 6 },
      },
      actor,
    );

  it("a part with no minimum of its own says the default minimum", async () => {
    await setDefaultMinQty(t.db, 10);
    const follows = await spacer("Spacer follows");
    const done = await press({
      itemId: follows.id,
      locationId: w.a1.id,
      amount: 1,
      key: "take-default-01",
    });
    expect(done.item).toMatchObject({
      quantity: 5,
      min: 10,
      minByDefault: true,
      state: "low",
    });
    expect(leftText(done.item)).toBe("5 left. Low, default minimum 10.");
  });

  it("a part with its own minimum still says minimum 20", async () => {
    await setDefaultMinQty(t.db, 10);
    const own = await spacer("Spacer own", 20);
    const done = await press({
      itemId: own.id,
      locationId: w.a1.id,
      amount: 1,
      key: "take-own-0001",
    });
    expect(leftText(done.item)).toBe("5 left. Low, minimum 20.");
  });
});

describe("the sheet's actions are wired to these handlers", () => {
  it("the two actions are exported, and answer an error instead of throwing outside a request", async () => {
    const actions = await import("./actions");
    expect(typeof actions.takeOutViewAction).toBe("function");
    expect(typeof actions.takeOutStock).toBe("function");
    const answer = await actions.takeOutStock({});
    expect(answer.ok).toBe(false);
  });

  it("a press that is not signed in is refused as unauthorised and takes nothing", async () => {
    const before = (await movementsOf(w.insert.id)).length;
    const unsigned = await runAction(
      takeStockSchema,
      {
        itemId: w.insert.id,
        locationId: w.a1.id,
        amount: 1,
        key: "take-key-unsig",
      },
      takeStockHandler,
      {
        ...signedIn,
        requireUser: async () => {
          throw new UnauthorisedError("Sign in to continue");
        },
      },
    );
    expect(unsigned.ok).toBe(false);
    if (!unsigned.ok) expect(unsigned.error.code).toBe("unauthorised");
    expect((await movementsOf(w.insert.id)).length).toBe(before);
  });
});
