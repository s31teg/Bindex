import { beforeEach, describe, expect, it } from "vitest";
import type { ScanLookup } from "@/components/scan/types";
import { stockMovements } from "@/server/db/schema";
import { archiveItem } from "@/server/services/items";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { putAwayWorld } from "../../../../test/helpers/put-away-world";
import { lookupHandler, takeStockHandler } from "./handlers";
import { lookupSchema, takeStockSchema } from "./schemas";

/**
 * The played-through table of the Put away contract (section 6.3), in the four
 * modes, on the sample data of section 13.3. Every barcode is made up.
 */

const t = setupTestDb();
const actor = "user:test";
const ctx = () => ({ db: t.db, actor });

type World = Awaited<ReturnType<typeof putAwayWorld>>;
let w: World;

beforeEach(async () => {
  await resetData(t.db);
  w = await putAwayWorld(t.db, actor);
});

type Mode = "look" | "take" | "count" | "put";
const look = (text: string, mode: Mode) =>
  lookupHandler(lookupSchema.parse({ text, mode }), ctx());
/** A reading in Take out: it opens the sheet for an identity and removes nothing. */
const take = (text: string) => look(text, "take");
let keyCounter = 0;
/** A press of Take out's button: `amount` pieces from `locationId`. */
const press = (itemId: string, locationId: string, amount = 1) => {
  keyCounter += 1;
  return takeStockHandler(
    takeStockSchema.parse({
      itemId,
      locationId,
      amount,
      key: `barcode-test-${keyCounter}-key`,
    }),
    ctx(),
  );
};
const movementCount = async () =>
  (await t.db.select().from(stockMovements)).length;

const camera = "0012345678905";
const gs1 = "(01)05012345678900(10)AB12";
const link = (code: string) => `HTTPS://BINDEX.EXAMPLE.COM/I/${code}`;

describe("a barcode one item remembers is that item's identity in every mode", () => {
  it("Look up: 5012345678900 is Found it, Heat-set insert", async () => {
    const found = await look("5012345678900", "look");
    expect(found).toMatchObject({
      kind: "item",
      item: { id: w.insert.id, name: "Heat-set insert" },
    });
  });

  it("Take out: opens the sheet for the item and removes nothing; a press then removes one, with the movement to undo", async () => {
    const before = await movementCount();
    const result = await take("5012345678900");
    expect(result).toMatchObject({
      kind: "take-item",
      view: {
        item: { id: w.insert.id, name: "Heat-set insert", spec: "M3×5×4" },
        from: { quantity: 132 },
      },
    });
    expect(await movementCount()).toBe(before);
    if (result.kind !== "take-item" || !result.view.from) {
      throw new Error("expected the sheet for the item");
    }
    const done = await press(w.insert.id, result.view.from.locationId);
    expect(done).toMatchObject({
      removed: 1,
      left: 131,
      item: { id: w.insert.id, name: "Heat-set insert", spec: "M3×5×4" },
    });
    expect(done.movementId).toBeGreaterThan(0);
    expect(await movementCount()).toBe(before + 1);
  });

  it("Count: no stock check open, for that item", async () => {
    expect(await look("5012345678900", "count")).toMatchObject({
      kind: "no-check",
      subject: "Heat-set insert M3×5×4",
    });
  });

  it("Put away: the sheet for it, found by its barcode as scanned", async () => {
    const found = await look("5012345678900", "put");
    expect(found).toMatchObject({
      kind: "put-item",
      view: {
        item: { id: w.insert.id },
        foundBy: { by: "barcode", text: "5012345678900" },
      },
    });
  });
});

describe.each([
  ["the camera's reading of the UPC-A", camera],
  ["the printed UPC-A typed", "012345678905"],
])("%s is the Socket cap screw", (_name, text) => {
  it("Look up", async () => {
    expect(await look(text, "look")).toMatchObject({
      kind: "item",
      item: { id: w.socket.id },
    });
  });
  it("Take out opens the sheet, and a press removes one", async () => {
    const before = await movementCount();
    const result = await take(text);
    expect(result).toMatchObject({
      kind: "take-item",
      view: { item: { id: w.socket.id }, from: { quantity: 12 } },
    });
    expect(await movementCount()).toBe(before);
    if (result.kind !== "take-item" || !result.view.from) {
      throw new Error("expected the sheet for the item");
    }
    expect(await press(w.socket.id, result.view.from.locationId)).toMatchObject(
      { removed: 1, item: { id: w.socket.id }, left: 11 },
    );
    expect(await movementCount()).toBe(before + 1);
  });
  it("Count: no stock check open", async () => {
    expect(await look(text, "count")).toMatchObject({
      kind: "no-check",
      subject: "Socket cap screw M3×8",
    });
  });
  it("Put away", async () => {
    expect(await look(text, "put")).toMatchObject({
      kind: "put-item",
      view: { item: { id: w.socket.id }, foundBy: { by: "barcode", text } },
    });
  });
});

describe("a GS1 code gives its retail number, whatever the batch", () => {
  it("is the Heat-set insert in Look up, Take out, Count and Put away", async () => {
    expect(await look(gs1, "look")).toMatchObject({
      kind: "item",
      item: { id: w.insert.id },
    });
    expect(await look(gs1, "count")).toMatchObject({ kind: "no-check" });
    expect(await look(gs1, "put")).toMatchObject({
      kind: "put-item",
      view: { item: { id: w.insert.id } },
    });
    expect(await take(gs1)).toMatchObject({
      kind: "take-item",
      view: { item: { id: w.insert.id } },
    });
  });
});

describe("a barcode two items carry names none of them", () => {
  const text = "5012345678917";

  it("Look up: Not a Bindex label, 2 parts match", async () => {
    const found = await look(text, "look");
    expect(found).toMatchObject({ kind: "matches", query: text, total: 2 });
    const names = (found as Extract<ScanLookup, { kind: "matches" }>).items
      .map((item) => item.spec)
      .sort();
    expect(names).toEqual(["M3", "M4"]);
  });

  it("Take out: the same list, nothing removed", async () => {
    const before = await movementCount();
    const result = await take(text);
    expect(result).toMatchObject({ kind: "matches", total: 2 });
    expect(await movementCount()).toBe(before);
  });

  it("Count: the same list", async () => {
    expect(await look(text, "count")).toMatchObject({
      kind: "matches",
      total: 2,
    });
  });

  it("Put away: Which one came in? with both carriers, carried", async () => {
    expect(await look(text, "put")).toMatchObject({
      kind: "put-choose",
      text,
      carried: true,
      total: 2,
    });
  });

  it("an item that also carries the text as a store code makes a third carrier", async () => {
    // One text may be one item's store code and another's barcode: both carry it.
    const { addSupplierLink } = await import("@/server/services/suppliers");
    await addSupplierLink(t.db, w.magnet.id, {
      supplier: "Example Store",
      productCode: text,
      url: "https://store.example.com/products/magnet",
      packQty: 10,
    } as never);
    expect(await look(text, "look")).toMatchObject({
      kind: "matches",
      total: 3,
    });
  });
});

describe("a barcode nothing carries", () => {
  const text = "5012345678924";

  it("Look up, Take out and Count: Not a Bindex label, nothing matches", async () => {
    const before = await movementCount();
    expect(await look(text, "look")).toMatchObject({
      kind: "matches",
      query: text,
      items: [],
      total: 0,
    });
    expect(await take(text)).toMatchObject({ kind: "matches", total: 0 });
    expect(await look(text, "count")).toMatchObject({
      kind: "matches",
      total: 0,
    });
    expect(await movementCount()).toBe(before);
  });

  it("Put away: Which item is this? with no suggestion", async () => {
    expect(await look(text, "put")).toEqual({
      kind: "put-unknown",
      text,
      inPhotos: [],
      mightBe: [],
      rememberable: true,
    });
  });
});

describe("a store code that exactly one item carries", () => {
  it("is found as before in the first three modes, and by its store code in Put away", async () => {
    expect(await look("AB009", "look")).toMatchObject({
      kind: "item",
      item: { id: w.insertSmall.id },
    });
    expect(await take("AB009")).toMatchObject({
      kind: "take-item",
      view: { item: { id: w.insertSmall.id } },
    });
    expect(await look("AB009", "count")).toMatchObject({ kind: "no-check" });
    expect(await look("AB009", "put")).toMatchObject({
      kind: "put-item",
      view: {
        item: { id: w.insertSmall.id },
        foundBy: { by: "store-code", text: "AB009" },
      },
    });
  });
});

describe("a Bindex label", () => {
  const code = () => w.insert.code ?? "";

  it("a label link or the bare code is the item, found by its Bindex label, in every mode", async () => {
    for (const text of [link(code()), code()]) {
      expect(await look(text, "look")).toMatchObject({
        kind: "item",
        item: { id: w.insert.id },
      });
      expect(await look(text, "count")).toMatchObject({ kind: "no-check" });
      expect(await look(text, "put")).toMatchObject({
        kind: "put-item",
        view: {
          item: { id: w.insert.id },
          foundBy: { by: "label", text: code() },
        },
      });
    }
    expect(await take(link(code()))).toMatchObject({
      kind: "take-item",
      view: { item: { id: w.insert.id } },
    });
  });

  it("a bare six characters nothing carries: Label not found in Look up, Take out and Count, and the cannot-remember sheet in Put away", async () => {
    const before = await movementCount();
    const text = "123456";
    expect(await look(text, "look")).toEqual({
      kind: "unknown-label",
      code: "123456",
    });
    expect(await take(text)).toEqual({
      kind: "unknown-label",
      code: "123456",
    });
    expect(await look(text, "count")).toEqual({
      kind: "unknown-label",
      code: "123456",
    });
    expect(await look(text, "put")).toEqual({
      kind: "put-unknown",
      text,
      inPhotos: [],
      mightBe: [],
      rememberable: false,
    });
    expect(await movementCount()).toBe(before);
  });

  it("a label link nothing carries is Label not found in all four modes", async () => {
    const text = link("ZZZZ22");
    const before = await movementCount();
    const unknown = { kind: "unknown-label", code: "ZZZZ22" };
    expect(await look(text, "look")).toEqual(unknown);
    expect(await take(text)).toEqual(unknown);
    expect(await look(text, "count")).toEqual(unknown);
    expect(await look(text, "put")).toEqual(unknown);
    expect(await movementCount()).toBe(before);
  });
});

describe("words", () => {
  it("two hits by text: the list in Look up, Take out and Count, and the list of Which one came in? in Put away, not carried", async () => {
    const before = await movementCount();
    expect(await look("insert", "look")).toMatchObject({
      kind: "matches",
      total: 2,
    });
    expect(await take("insert")).toMatchObject({ kind: "matches", total: 2 });
    expect(await look("insert", "count")).toMatchObject({ kind: "matches" });
    expect(await look("insert", "put")).toMatchObject({
      kind: "put-choose",
      text: "insert",
      carried: false,
      total: 2,
    });
    expect(await movementCount()).toBe(before);
  });

  it("no hit at all, for a text that is not a barcode, is today's Not a Bindex label in Put away", async () => {
    expect(await look("zzzzzzzzzzz", "put")).toMatchObject({
      kind: "matches",
      items: [],
      total: 0,
    });
  });
});

describe("an archived carrier carries nothing", () => {
  it("a barcode on one live and one archived item is the live item's identity", async () => {
    await archiveItem(t.db, w.nutM4.id);
    expect(await look("5012345678917", "look")).toMatchObject({
      kind: "item",
      item: { id: w.nutM3.id },
    });
    expect(await take("5012345678917")).toMatchObject({
      kind: "take-item",
      view: { item: { id: w.nutM3.id } },
    });
  });
});

describe("Take out never takes by resemblance", () => {
  it("one loose hit is listed, nothing is taken", async () => {
    const before = await movementCount();
    const result = await take("Socket cap");
    expect(result).toMatchObject({ kind: "matches", total: 1 });
    expect(await movementCount()).toBe(before);
  });
});
