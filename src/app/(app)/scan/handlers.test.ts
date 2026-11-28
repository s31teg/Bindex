import { beforeEach, describe, expect, it } from "vitest";
import { runAction } from "@/server/actions";
import { getCodeFor } from "@/server/services/codes";
import { createItem } from "@/server/services/items";
import { createBox } from "@/server/services/locations";
import { startCheck } from "@/server/services/stock-checks";
import { addSupplierLink } from "@/server/services/suppliers";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import {
  adjustHandler,
  lookupHandler,
  namesHandler,
  takeOutHandler,
  undoHandler,
} from "./handlers";
import {
  adjustSchema,
  lookupSchema,
  namesSchema,
  takeOutSchema,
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
      "5901234123457",
    ];
    const { names } = await namesHandler(namesSchema.parse({ texts }), ctx());
    expect(names).toEqual([
      { text: texts[0], name: "Heat-set insert M3×5×4", kind: "item" },
      { text: texts[1], name: "Flush cutters", kind: "item" },
      { text: texts[2], name: "Box 01", kind: "place" },
      { text: texts[3], name: null, kind: null },
      { text: texts[4], name: null, kind: null },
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
        href: `/i/${code}`,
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

  it("lists matches, or none, for other text", async () => {
    await world();
    const none = await look("5901234123457");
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

describe("takeOutHandler", () => {
  it("removes one, and replaying the same key removes it once", async () => {
    const { insert } = await world();
    const input = takeOutSchema.parse({
      text: `https://bindex.example.com/I/${insert.code}`,
      key: "take-key-0001",
    });
    const first = await takeOutHandler(input, ctx());
    expect(first.kind).toBe("taken");
    if (first.kind !== "taken") return;
    expect(first.item.quantity).toBe(131);
    expect(first.removed).toBe(1);
    const again = await takeOutHandler(input, ctx());
    expect(again.kind === "taken" && again.item.quantity).toBe(131);
  });

  it("looks up a place label instead of taking anything out", async () => {
    const { box } = await world();
    const code = (await getCodeFor(t.db, { locationId: box.id })) as string;
    const result = await takeOutHandler(
      takeOutSchema.parse({ text: code, key: "take-key-0002" }),
      ctx(),
    );
    expect(result).toMatchObject({ kind: "other", lookup: { kind: "place" } });
  });

  it("refuses to go below zero", async () => {
    const { b1 } = await world();
    const empty = await createItem(
      t.db,
      {
        kind: "part",
        name: "Empty",
        placement: { locationId: b1.id, quantity: 0 },
      },
      actor,
    );
    const result = await runAction(
      takeOutSchema,
      { text: String(empty.code), key: "take-key-0003" },
      takeOutHandler,
      signedIn,
    );
    expect(result.ok).toBe(false);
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
