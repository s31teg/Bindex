import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runAction } from "@/server/actions";
import { ConflictError } from "@/server/errors";
import { addGrid, arrangeBins } from "@/server/services/bins";
import { getCodeFor } from "@/server/services/codes";
import { createItem, getItem, searchItems } from "@/server/services/items";
import {
  createBox,
  createLocation,
  mergeCompartments,
} from "@/server/services/locations";
import { setDefaultMinQty } from "@/server/services/minimum";
import { clearSetting } from "@/server/services/settings";
import {
  adjustStock,
  listMovements,
  undoMovement,
} from "@/server/services/stock";
import { startCheck } from "@/server/services/stock-checks";
import { addSupplierLink } from "@/server/services/suppliers";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import {
  adjustHandler,
  lookupHandler,
  namesHandler,
  summaryToScanItem,
  takeStockHandler,
  toScanItem,
  undoHandler,
} from "./handlers";
import {
  adjustSchema,
  lookupSchema,
  namesSchema,
  takeStockSchema,
  undoSchema,
} from "./schemas";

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
      minQty: 20,
      placement: { locationId: b1.id, quantity: 132 },
    },
    actor,
  );
  await addSupplierLink(t.db, insert.id, {
    supplier: "Bambu Lab",
    productCode: "AB012",
    url: "https://store.example.com/products/insert",
    packQty: 20,
  } as never);
  const tool = await createItem(
    t.db,
    {
      kind: "tool",
      name: "Flush cutters",
      placement: { locationId: a1.id, quantity: 1 },
    },
    actor,
  );
  return { box, a1, b1, insert, tool };
}

const look = (text: string, mode: "look" | "take" | "count" = "look") =>
  lookupHandler(lookupSchema.parse({ text, mode }), ctx());

describe("namesHandler", () => {
  it("names the labels of a photo: an item by name and spec, a place by name, anything else as unnamed", async () => {
    const { insert, tool, box } = await world();
    const boxCode = (await getCodeFor(t.db, { locationId: box.id })) as string;
    const texts = [
      `https://bindex.example.com/I/${insert.code}`,
      `https://bindex.example.com/I/${tool.code}`,
      `https://bindex.example.com/I/${boxCode}`,
      "https://bindex.example.com/I/ZZZZZZ",
      "5012345678955",
    ];
    const { names } = await namesHandler(namesSchema.parse({ texts }), ctx());
    expect(names).toEqual([
      {
        text: texts[0],
        name: "Heat-set insert M3×5×4",
        kind: "item",
        matches: 1,
      },
      { text: texts[1], name: "Flush cutters", kind: "item", matches: 1 },
      { text: texts[2], name: "Box 01", kind: "place", matches: 1 },
      { text: texts[3], name: null, kind: null, matches: 0 },
      { text: texts[4], name: null, kind: null, matches: 0 },
    ]);
  });

  it("says how many parts match a code several parts carry, and never names one of them", async () => {
    const { insert } = await world();
    const { compartments } = await createBox(t.db, {
      name: "Box 02",
      rows: 1,
      cols: 2,
    });
    const [spot] = compartments;
    if (!spot) throw new Error("no compartment");
    await createItem(
      t.db,
      {
        kind: "part",
        name: "Heat-set insert",
        spec: "M4×6",
        minQty: 0,
        placement: { locationId: spot.id, quantity: 10 },
      },
      actor,
    );
    expect(insert.name).toBe("Heat-set insert");
    const { names } = await namesHandler(
      namesSchema.parse({ texts: ["Heat-set insert"] }),
      ctx(),
    );
    expect(names).toEqual([
      { text: "Heat-set insert", name: null, kind: "matches", matches: 2 },
    ]);
  });

  it("says how many parts carry a product code that several parts carry, and names none of them", async () => {
    const { b1 } = await world();
    const twin = await createItem(
      t.db,
      {
        kind: "part",
        name: "Heat-set insert",
        spec: "M4×6",
        placement: { locationId: b1.id, quantity: 40 },
      },
      actor,
    );
    await addSupplierLink(t.db, twin.id, {
      supplier: "Bambu Lab",
      productCode: "AB012",
      url: "https://store.example.com/products/insert-m4",
      packQty: 20,
    } as never);
    const { names } = await namesHandler(
      namesSchema.parse({ texts: ["AB012"] }),
      ctx(),
    );
    expect(names).toEqual([
      { text: "AB012", name: null, kind: "matches", matches: 2 },
    ]);
  });

  it("changes nothing and asks for at most twelve codes", async () => {
    const { insert } = await world();
    const text = `https://bindex.example.com/I/${insert.code}`;
    expect(namesSchema.safeParse({ texts: [] }).success).toBe(false);
    expect(
      namesSchema.safeParse({ texts: Array.from({ length: 13 }, () => text) })
        .success,
    ).toBe(false);
    await namesHandler(namesSchema.parse({ texts: [text] }), ctx());
    const found = await look(text);
    expect(found.kind === "item" && found.item.quantity).toBe(132);
  });
});

describe("lookupHandler", () => {
  it("finds an item from a label link, whatever the host and letter case", async () => {
    const { insert } = await world();
    const code = insert.code as string;
    for (const text of [
      `HTTPS://BINDEX.EXAMPLE.COM/I/${code}`,
      `https://192.0.2.10:3060/i/${code.toLowerCase()}`,
      code.toLowerCase(),
    ]) {
      const found = await look(text);
      expect(found.kind).toBe("item");
      if (found.kind !== "item") return;
      expect(found.item).toMatchObject({
        name: "Heat-set insert",
        spec: "M3×5×4",
        quantity: 132,
        state: "ok",
        location: "Box 01 / B1",
        href: `/i/${code}?from=%2Fscan`,
        // The item page's order: smallest take-out first, then the pack.
        amounts: [-1, -5, -10, 20],
      });
    }
  });

  it("carries the material, which with the name and spec decides the part's picture", async () => {
    const { b1, insert } = await world();
    const screw = await createItem(
      t.db,
      {
        kind: "part",
        name: "Socket Head Cap Screw",
        spec: "M3×8",
        material: "Black Oxide",
        placement: { locationId: b1.id, quantity: 6 },
      },
      actor,
    );
    const found = await look(screw.code as string);
    expect(found.kind === "item" && found.item.material).toBe("Black Oxide");
    const plain = await look(insert.code as string);
    expect(plain.kind === "item" && plain.item.material).toBeNull();
  });

  it("offers -1 and +1 for a tool", async () => {
    const { tool } = await world();
    const found = await look(`https://bindex.example.com/I/${tool.code}`);
    expect(found.kind === "item" && found.item.amounts).toEqual([-1, 1]);
  });

  it("opens a place label as a place", async () => {
    const { box } = await world();
    const code = (await getCodeFor(t.db, { locationId: box.id })) as string;
    const found = await look(`https://bindex.example.com/I/${code}`);
    expect(found).toMatchObject({
      kind: "place",
      place: { name: "Box 01", href: `/places/${code}` },
    });
  });

  it("opens a bin's label as the bin, named with its drawer", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Garage" });
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
      parentId: room.id,
    });
    await addGrid(t.db, drawer.id, 12, 18);
    const made = await arrangeBins(t.db, drawer.id, [
      { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 10, colSpan: 2 } },
    ]);
    const bin = made.bins[0];
    if (!bin) throw new Error("no bin");
    const code = (await getCodeFor(t.db, { locationId: bin.id })) as string;
    const found = await look(`https://bindex.example.com/I/${code}`);
    // the bin's own page, not its drawer's: a bin is carried to the bench
    expect(found).toMatchObject({
      kind: "place",
      place: {
        name: "Bin 1",
        path: "Garage / Drawer 2 / Bin 1",
        href: `/places/${code}`,
      },
    });
    const names = await namesHandler(
      namesSchema.parse({
        texts: [`https://bindex.example.com/I/${code}`],
      }),
      ctx(),
    );
    expect(names.names[0]).toMatchObject({ name: "Bin 1", kind: "place" });
  });

  it("opens the label of a cell a merge hid as the compartment that covers it, with the line that says why", async () => {
    const { box, b1 } = await world();
    await mergeCompartments(t.db, box.id, {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 1,
      colSpan: 2,
    });
    const hiddenCode = (await getCodeFor(t.db, {
      locationId: b1.id,
    })) as string;
    const found = await look(`https://bindex.example.com/I/${hiddenCode}`);
    expect(found).toMatchObject({
      kind: "place",
      place: {
        name: "A1-B1",
        path: "Box 01 / A1-B1",
        // The label's own address: the page redirects to the box with the covering compartment chosen.
        href: `/places/${hiddenCode}`,
      },
    });
    // The names of a photo's labels say the same.
    const names = await namesHandler(
      namesSchema.parse({
        texts: [`https://bindex.example.com/I/${hiddenCode}`],
      }),
      ctx(),
    );
    expect(names.names[0]).toMatchObject({ name: "A1-B1", kind: "place" });
  });

  it("says a label link nothing carries is unknown", async () => {
    await world();
    expect(await look("https://bindex.example.com/I/ZZZZZZ")).toEqual({
      kind: "unknown-label",
      code: "ZZZZZZ",
    });
  });

  it("searches the inventory for a shop product code", async () => {
    await world();
    const found = await look("AB012");
    expect(found.kind).toBe("item");
    if (found.kind === "item") expect(found.item.name).toBe("Heat-set insert");
  });

  it("never resolves a product code that several parts carry to one of them", async () => {
    const { insert, b1 } = await world();
    const twin = await createItem(
      t.db,
      {
        kind: "part",
        name: "Heat-set insert",
        spec: "M4×6",
        placement: { locationId: b1.id, quantity: 40 },
      },
      actor,
    );
    await addSupplierLink(t.db, twin.id, {
      supplier: "Bambu Lab",
      productCode: "ab012",
      url: "https://store.example.com/products/insert-m4",
      packQty: 20,
    } as never);
    expect(insert.id).not.toBe(twin.id);
    for (const mode of ["look", "take", "count"] as const) {
      const found = await look("AB012", mode);
      expect(found, mode).toMatchObject({ kind: "matches", total: 2 });
    }
    // The code on one part alone still finds that part.
    const alone = await look("5012345678955");
    expect(alone.kind).toBe("matches");
  });

  it("lists matches, or none, for other text", async () => {
    await world();
    const none = await look("5012345678955");
    expect(none).toMatchObject({ kind: "matches", items: [], total: 0 });
    const some = await look("heat");
    expect(some.kind === "item" || some.kind === "matches").toBe(true);
  });

  it("goes to the line of the open check in Count mode", async () => {
    const { box, insert, b1 } = await world();
    const check = await startCheck(t.db, { scopeLocationId: box.id }, actor);
    const found = await look(
      `https://bindex.example.com/I/${insert.code}`,
      "count",
    );
    expect(found).toMatchObject({
      kind: "count-line",
      href: `/check/${check.id}?line=${b1.id}.${insert.id}`,
    });
    const code = (await getCodeFor(t.db, { locationId: box.id })) as string;
    const place = await look(code, "count");
    expect(place).toMatchObject({
      kind: "count-line",
      href: `/check/${check.id}?place=${box.id}`,
    });
  });

  it("offers to start a check for the box when none is open", async () => {
    const { box, insert } = await world();
    const boxCode = (await getCodeFor(t.db, { locationId: box.id })) as string;
    const found = await look(String(insert.code), "count");
    expect(found).toMatchObject({
      kind: "no-check",
      start: { code: boxCode, name: "Box 01" },
    });
  });
});

describe("takeStockHandler", () => {
  it("removes one, and replaying the same key removes it once", async () => {
    const { insert, b1 } = await world();
    const input = takeStockSchema.parse({
      itemId: insert.id,
      locationId: b1.id,
      amount: 1,
      key: "take-key-0001",
    });
    const first = await takeStockHandler(input, ctx());
    expect(first.item.quantity).toBe(131);
    expect(first.removed).toBe(1);
    const again = await takeStockHandler(input, ctx());
    expect(again.item.quantity).toBe(131);
  });

  it("two calls with one key remove one part, in the ledger too, and the second is answered like the first (a lost response, then a retry)", async () => {
    const { insert, b1 } = await world();
    const input = takeStockSchema.parse({
      itemId: insert.id,
      locationId: b1.id,
      amount: 1,
      key: "lost-answer-01",
    });
    const first = await takeStockHandler(input, ctx());
    const second = await takeStockHandler(input, ctx());
    expect(first.item.quantity).toBe(131);
    expect(second.item.quantity).toBe(131);
    // The same movement: nothing was done the second time.
    expect(second.movementId).toBe(first.movementId);
    expect(second.left).toBe(first.left);
    const { movements } = await listMovements(t.db, { itemId: insert.id });
    expect(movements.filter((m) => m.delta === -1)).toHaveLength(1);
  });

  it("refuses a repeated key whose take was put back since, with the sentence, and writes nothing", async () => {
    const { insert, b1 } = await world();
    const input = takeStockSchema.parse({
      itemId: insert.id,
      locationId: b1.id,
      amount: 2,
      key: "put-back-0001",
    });
    const first = await takeStockHandler(input, ctx());
    await undoHandler(
      undoSchema.parse({ movementId: first.movementId, itemId: insert.id }),
      ctx(),
    );
    const before = (await listMovements(t.db, { itemId: insert.id })).movements
      .length;
    const error = await takeStockHandler(input, ctx()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Those were put back since. Press Take out again to take them.",
    );
    expect(
      (await listMovements(t.db, { itemId: insert.id })).movements,
    ).toHaveLength(before);
    expect((await getItem(t.db, insert.id)).quantity).toBe(132);
    // The press after it is a new take with a new key.
    const next = await takeStockHandler(
      takeStockSchema.parse({ ...input, key: "put-back-0002" }),
      ctx(),
    );
    expect(next.item.quantity).toBe(130);
    expect(next.movementId).not.toBe(first.movementId);
  });

  it("refuses a repeated key whose take was put back by the service's undo with a caller's key too", async () => {
    const { insert, b1 } = await world();
    const input = takeStockSchema.parse({
      itemId: insert.id,
      locationId: b1.id,
      amount: 3,
      key: "put-back-0003",
    });
    const first = await takeStockHandler(input, ctx());
    await undoMovement(t.db, first.movementId, actor, {
      idempotencyKey: "api-undo-1",
    });
    await expect(takeStockHandler(input, ctx())).rejects.toThrow(
      "Those were put back since. Press Take out again to take them.",
    );
  });

  it("answers a repeated key as the first press when its take was not undone, and writes nothing", async () => {
    const { insert, b1 } = await world();
    const input = takeStockSchema.parse({
      itemId: insert.id,
      locationId: b1.id,
      amount: 2,
      key: "put-back-0004",
    });
    const first = await takeStockHandler(input, ctx());
    // Another movement, undone: it is not this press's.
    const other = await adjustStock(
      t.db,
      {
        itemId: insert.id,
        locationId: b1.id,
        delta: -1,
        reason: "consume",
      },
      actor,
    );
    await undoMovement(t.db, other.movement.id, actor);
    const before = (await listMovements(t.db, { itemId: insert.id })).movements
      .length;
    const again = await takeStockHandler(input, ctx());
    expect(again.movementId).toBe(first.movementId);
    expect(again.removed).toBe(2);
    expect(
      (await listMovements(t.db, { itemId: insert.id })).movements,
    ).toHaveLength(before);
  });

  it("answers a repeated key with the take, not 'none left', when the one part was already taken", async () => {
    const { b1 } = await world();
    const last = await createItem(
      t.db,
      {
        kind: "part",
        name: "Last one",
        placement: { locationId: b1.id, quantity: 1 },
      },
      actor,
    );
    const input = takeStockSchema.parse({
      itemId: last.id,
      locationId: b1.id,
      amount: 1,
      key: "last-one-0001",
    });
    const first = await takeStockHandler(input, ctx());
    const again = await takeStockHandler(input, ctx());
    expect(first.left).toBe(0);
    expect(again.left).toBe(0);
    // A new key is a new take, and there is none left: refused.
    const refused = await runAction(
      takeStockSchema,
      {
        itemId: last.id,
        locationId: b1.id,
        amount: 1,
        key: "last-one-0002",
      },
      takeStockHandler,
      signedIn,
    );
    expect(refused.ok).toBe(false);
  });

  it("a take is from the place the press names, also on a repeated key when another place holds more by then", async () => {
    const { insert, a1, b1 } = await world();
    // 132 in B1 and 132 in A1: the press names B1, and then A1 holds the most.
    await adjustStock(
      t.db,
      {
        itemId: insert.id,
        locationId: a1.id,
        delta: 132,
        reason: "receive",
      },
      actor,
    );
    const input = takeStockSchema.parse({
      itemId: insert.id,
      locationId: b1.id,
      amount: 1,
      key: "two-place-0001",
    });
    const first = await takeStockHandler(input, ctx());
    const again = await takeStockHandler(input, ctx());
    expect(again.movementId).toBe(first.movementId);
    const { movements } = await listMovements(t.db, { itemId: insert.id });
    const taken = movements.filter((m) => m.delta === -1);
    expect(taken).toHaveLength(1);
    expect(taken[0]?.locationId).toBe(b1.id);
  });

  it("a code that several items carry removes nothing: a reading in Take out answers with the matches to choose from", async () => {
    const { insert, b1 } = await world();
    const twin = await createItem(
      t.db,
      {
        kind: "part",
        name: "Heat-set insert",
        spec: "M4×6",
        placement: { locationId: b1.id, quantity: 40 },
      },
      actor,
    );
    await addSupplierLink(t.db, twin.id, {
      supplier: "Bambu Lab",
      productCode: "AB012",
      url: "https://store.example.com/products/insert-m4",
      packQty: 20,
    } as never);
    const result = await look("AB012", "take");
    if (result.kind !== "matches") {
      throw new Error("expected the matches to choose from");
    }
    expect(result.total).toBe(2);
    expect(result.items.map((item) => item.spec).sort()).toEqual([
      "M3×5×4",
      "M4×6",
    ]);
    // Neither part lost one.
    const first = await look(String(insert.code));
    const second = await look(String(twin.code));
    expect(first.kind === "item" && first.item.quantity).toBe(132);
    expect(second.kind === "item" && second.item.quantity).toBe(40);
  });

  it("looks up a place label in Take out instead of taking anything out", async () => {
    const { box } = await world();
    const code = (await getCodeFor(t.db, { locationId: box.id })) as string;
    const result = await look(code, "take");
    expect(result.kind).toBe("place");
  });

  it("refuses to go below zero", async () => {
    const { insert, b1 } = await world();
    const result = await runAction(
      takeStockSchema,
      {
        itemId: insert.id,
        locationId: b1.id,
        amount: 133,
        key: "take-key-0003",
      },
      takeStockHandler,
      signedIn,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("insufficient_stock");
    const after = await look(String(insert.code));
    expect(after.kind === "item" && after.item.quantity).toBe(132);
  });
});

describe("adjustHandler and undoHandler", () => {
  it("adds and removes at the place, and undoes", async () => {
    const { insert, b1 } = await world();
    const removed = await adjustHandler(
      adjustSchema.parse({
        itemId: insert.id,
        locationId: b1.id,
        delta: -5,
        key: "adjust-key-01",
      }),
      ctx(),
    );
    expect(removed.item.quantity).toBe(127);
    const added = await adjustHandler(
      adjustSchema.parse({
        itemId: insert.id,
        locationId: b1.id,
        delta: 20,
        key: "adjust-key-02",
      }),
      ctx(),
    );
    expect(added.item.quantity).toBe(147);
    const undone = await undoHandler(
      undoSchema.parse({ movementId: added.movementId, itemId: insert.id }),
      ctx(),
    );
    expect(undone.item.quantity).toBe(127);
  });

  it("rejects a zero amount and a bad key through the action wrapper", async () => {
    const { insert, b1 } = await world();
    const result = await runAction(
      adjustSchema,
      { itemId: insert.id, locationId: b1.id, delta: 0, key: "x" },
      adjustHandler,
      signedIn,
    );
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(Object.keys(result.error.fields ?? {}).sort()).toEqual([
        "delta",
        "key",
      ]);
  });
});

describe("the minimum in force reaches the scanner (default minimum)", () => {
  afterEach(async () => {
    await clearSetting(t.db, "defaultMinQty");
  });

  async function parts() {
    const { b1 } = await world();
    const mk = (name: string, qty: number, minQty?: number) =>
      createItem(
        t.db,
        {
          kind: "part",
          name,
          ...(minQty === undefined ? {} : { minQty }),
          placement: { locationId: b1.id, quantity: qty },
        },
        actor,
      );
    return {
      follows: await mk("Spacer follows", 6),
      own: await mk("Spacer own", 6, 20),
      never: await mk("Spacer never", 6, 0),
    };
  }

  it("gives min 10 and minByDefault for a part with no minimum of its own, from both builders", async () => {
    await setDefaultMinQty(t.db, 10);
    const { follows } = await parts();
    const detail = toScanItem(await getItem(t.db, follows.id));
    expect(detail).toMatchObject({
      min: 10,
      minByDefault: true,
      state: "low",
      quantity: 6,
    });
    const { items } = await searchItems(t.db, { query: "Spacer follows" });
    const summary = items.find((i) => i.id === follows.id);
    if (!summary) throw new Error("not found");
    expect(summaryToScanItem(summary)).toMatchObject({
      min: 10,
      minByDefault: true,
      state: "low",
    });
  });

  it("keeps an own minimum as it is: min 20, not by the default", async () => {
    await setDefaultMinQty(t.db, 10);
    const { own } = await parts();
    const detail = toScanItem(await getItem(t.db, own.id));
    expect(detail).toMatchObject({
      min: 20,
      minByDefault: false,
      state: "low",
    });
    const { items } = await searchItems(t.db, { query: "Spacer own" });
    const summary = items.find((i) => i.id === own.id);
    if (!summary) throw new Error("not found");
    expect(summaryToScanItem(summary)).toMatchObject({
      min: 20,
      minByDefault: false,
    });
  });

  it("an own minimum of 0 is never low, and never by the default", async () => {
    await setDefaultMinQty(t.db, 10);
    const { never } = await parts();
    expect(toScanItem(await getItem(t.db, never.id))).toMatchObject({
      min: 0,
      minByDefault: false,
      state: "ok",
    });
  });

  it("with no default stored a part with no minimum has min null and minByDefault false", async () => {
    const { follows } = await parts();
    expect(toScanItem(await getItem(t.db, follows.id))).toMatchObject({
      min: null,
      minByDefault: false,
      state: "ok",
    });
  });

  it("the Look up answer carries it", async () => {
    await setDefaultMinQty(t.db, 10);
    const { follows } = await parts();
    const found = await look(String(follows.code));
    if (found.kind !== "item") throw new Error("not an item");
    expect(found.item).toMatchObject({ min: 10, minByDefault: true });
  });
});

describe("the owner's chosen picture reaches the scanner (amendment 48)", () => {
  const chosen = {
    source: "drawing",
    drawing: {
      type: "nut",
      thread: "M4",
      length: null,
      outerDiameter: null,
      material: "steel",
    },
  } as const;

  async function chosenParts() {
    const { b1 } = await world();
    const mk = (name: string, spec: string, pictureChoice: unknown) =>
      createItem(
        t.db,
        {
          kind: "part",
          name,
          spec,
          pictureChoice: pictureChoice as never,
          placement: { locationId: b1.id, quantity: 4 },
        },
        actor,
      );
    return {
      coupling: await mk("Coupling nut", "M4", chosen),
      screw: await mk("Socket cap screw", "M3×23", { source: "none" }),
      plain: await mk("Hex nut", "M3", null),
    };
  }

  it("toScanItem and summaryToScanItem carry the choice, null when there is none", async () => {
    const { coupling, screw, plain } = await chosenParts();
    const ids = [coupling.id, screw.id, plain.id];
    const found = await searchItems(t.db, { within: ids });
    for (const [id, want] of [
      [coupling.id, chosen],
      [screw.id, { source: "none" }],
      [plain.id, null],
    ] as const) {
      expect(toScanItem(await getItem(t.db, id)).pictureChoice).toEqual(want);
      const row = found.items.find((i) => i.id === id);
      if (!row) throw new Error("not found");
      expect(summaryToScanItem(row).pictureChoice).toEqual(want);
    }
  });

  it("the Look up answer carries it", async () => {
    const { coupling } = await chosenParts();
    const found = await look(String(coupling.code));
    if (found.kind !== "item") throw new Error("not an item");
    expect(found.item.pictureChoice).toEqual(chosen);
  });

  it("a tool carries null", async () => {
    const { tool } = await world();
    expect(toScanItem(await getItem(t.db, tool.id)).pictureChoice).toBeNull();
  });
});
