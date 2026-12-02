import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { CODE_PATTERN } from "@/lib/codes";
import { threadSize } from "@/lib/spec";
import { stockState } from "@/lib/stock-state";
import { resetData, rowsOf, setupTestDb } from "../../../test/helpers/db";
import {
  makeItem,
  makeLocation,
  makeMovement,
} from "../../../test/helpers/factories";
import { items, photos, publicCodes, stock, supplierLinks } from "../db/schema";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { allocateCode } from "./codes";
import {
  archiveItem,
  categoryFacts,
  countsBySize,
  countsByState,
  createItem,
  deleteItem,
  findItem,
  getItem,
  getItemSummaries,
  insertItem,
  searchItems,
  toTsQuery,
  unarchiveItem,
  updateItem,
} from "./items";
import { adjustStock } from "./stock";

const t = setupTestDb();
const actor = "user:test";

beforeEach(async () => {
  await resetData(t.db);
});

/** An item with a chosen short code, name and optional extras. */
async function seed(
  name: string,
  extra: Partial<typeof items.$inferInsert> & {
    code?: string;
    qty?: number;
    at?: string;
    productCode?: string;
  } = {},
) {
  const { code, qty, at, productCode, ...columns } = extra;
  const item = await makeItem(t.db, { name, ...columns });
  await allocateCode(t.db, { itemId: item.id }, code ? () => code : undefined);
  if (at !== undefined) {
    if (qty && qty > 0) await makeMovement(t.db, item.id, at, qty);
    else await t.db.insert(stock).values({ itemId: item.id, locationId: at });
  }
  if (productCode) {
    await t.db.insert(supplierLinks).values({
      itemId: item.id,
      url: "https://bindex.example.com/p",
      productCode,
      isPrimary: true,
    });
  }
  return item;
}

describe("createItem", () => {
  it("creates an item with a code, a stock row and an initial movement", async () => {
    const box = await makeLocation(t.db, { name: "Box 01" });
    const cell = await makeLocation(t.db, {
      name: "B2",
      kind: "compartment",
      parentId: box.id,
      rowIdx: 1,
      colIdx: 1,
    });
    const item = await createItem(
      t.db,
      {
        kind: "part",
        name: "  Heat-Insert Nut  ",
        spec: "M3×5×4",
        material: "brass",
        category: "inserts",
        tags: ["m3", "m3", "brass"],
        minQty: 10,
        labelQty: 20,
        brand: "Bambu",
        placement: { locationId: cell.id, quantity: 25 },
        supplier: {
          url: "https://bindex.example.com/p/x?id=7&utm_source=a",
          productName: "Heat-Insert Nut (20PCS) - AB012",
        },
      },
      actor,
    );
    expect(item.code).toMatch(CODE_PATTERN);
    expect(item.name).toBe("Heat-Insert Nut");
    expect(item.tags).toEqual(["m3", "brass"]);
    expect(item.quantity).toBe(25);
    expect(item.state).toBe("ok");
    expect(item.stock).toEqual([
      expect.objectContaining({
        locationId: cell.id,
        path: "Box 01 / B2",
        quantity: 25,
      }),
    ]);
    expect(item.recentMovements).toHaveLength(1);
    expect(item.recentMovements[0]).toMatchObject({
      reason: "initial",
      delta: 25,
      actor,
      locationPath: "Box 01 / B2",
    });
    expect(item.supplierLinks).toHaveLength(1);
    expect(item.supplierLinks[0]).toMatchObject({
      isPrimary: true,
      url: "https://bindex.example.com/p/x?id=7",
      productCode: "AB012",
      packQty: 20,
      variantId: "7",
    });
  });

  it("with quantity 0 creates an empty stock row and no movement", async () => {
    const box = await makeLocation(t.db);
    const item = await createItem(
      t.db,
      {
        kind: "tool",
        name: "Caliper",
        placement: { locationId: box.id, quantity: 0 },
      },
      actor,
    );
    expect(item.quantity).toBe(0);
    expect(item.state).toBe("out");
    expect(item.stock).toHaveLength(1);
    expect(item.recentMovements).toHaveLength(0);
  });

  it("is all-or-nothing: a bad supplier URL leaves no item behind", async () => {
    const box = await makeLocation(t.db);
    await expect(
      createItem(
        t.db,
        {
          kind: "part",
          name: "Ghost",
          placement: { locationId: box.id, quantity: 3 },
          supplier: { url: "ftp://bindex.example.com/x" },
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await t.db.select().from(items)).toHaveLength(0);
    expect(await t.db.select().from(publicCodes)).toHaveLength(0);
  });

  it("is all-or-nothing when the location does not exist", async () => {
    await expect(
      createItem(
        t.db,
        {
          kind: "part",
          name: "Ghost",
          placement: {
            locationId: "00000000-0000-4000-8000-000000000000",
            quantity: 3,
          },
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await t.db.select().from(items)).toHaveLength(0);
  });

  it("validates input and refuses a label quantity on a tool", async () => {
    await expect(
      createItem(t.db, { kind: "part", name: "   " }, actor),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createItem(t.db, { kind: "tool", name: "Drill", labelQty: 5 }, actor),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      // @ts-expect-error deliberately invalid
      createItem(t.db, { kind: "gadget", name: "x" }, actor),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("gives every item its own code", async () => {
    const a = await createItem(t.db, { kind: "part", name: "A" }, actor);
    const b = await createItem(t.db, { kind: "part", name: "B" }, actor);
    expect(a.code).not.toBe(b.code);
  });
});

describe("getItem", () => {
  it("finds an item by id or by code, and reports what is missing", async () => {
    const made = await createItem(
      t.db,
      { kind: "part", name: "Washer" },
      actor,
    );
    expect((await getItem(t.db, made.id)).id).toBe(made.id);
    expect((await getItem(t.db, made.code ?? "")).id).toBe(made.id);
    expect(
      (await getItem(t.db, ` ${(made.code ?? "").toLowerCase()} `)).id,
    ).toBe(made.id);
    await expect(
      getItem(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(getItem(t.db, "ZZZZZZ")).rejects.toBeInstanceOf(NotFoundError);
    expect(await findItem(t.db, "nonsense")).toBeNull();
  });

  it("lists stock per place, supplier links primary first, photo ids and 10 movements", async () => {
    const shelf = await makeLocation(t.db, { name: "Shelf", kind: "shelf" });
    const box = await makeLocation(t.db, {
      name: "Box 02",
      parentId: shelf.id,
    });
    const drawer = await makeLocation(t.db, {
      name: "Drawer 1",
      kind: "drawer",
    });
    const boxCode = await allocateCode(t.db, { locationId: box.id });
    const item = await createItem(
      t.db,
      {
        kind: "part",
        name: "M4 nut",
        minQty: 5,
        placement: { locationId: box.id, quantity: 40 },
      },
      actor,
    );
    await adjustStock(
      t.db,
      { itemId: item.id, locationId: drawer.id, delta: 3, reason: "receive" },
      actor,
    );
    for (let i = 0; i < 12; i++) {
      await adjustStock(
        t.db,
        { itemId: item.id, locationId: box.id, delta: -1, reason: "consume" },
        actor,
      );
    }
    const { addSupplierLink } = await import("./suppliers");
    await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
    });
    const second = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/b",
      isPrimary: true,
    });
    const [p1] = await t.db
      .insert(photos)
      .values({
        sha256: "a".repeat(64),
        storageKey: "k1",
        thumbKey: "t1",
        mime: "image/jpeg",
        width: 1,
        height: 1,
        bytes: 1,
        itemId: item.id,
      })
      .returning();
    const [p2] = await t.db
      .insert(photos)
      .values({
        sha256: "b".repeat(64),
        storageKey: "k2",
        thumbKey: "t2",
        mime: "image/jpeg",
        width: 1,
        height: 1,
        bytes: 1,
        itemId: item.id,
      })
      .returning();
    await t.db
      .update(items)
      .set({ primaryPhotoId: p2?.id })
      .where(eq(items.id, item.id));

    const got = await getItem(t.db, item.id);
    expect(got.quantity).toBe(31);
    expect(got.stock.map((s) => [s.path, s.quantity])).toEqual([
      ["Shelf / Box 02", 28],
      ["Drawer 1", 3],
    ]);
    expect(got.stock[0]?.code).toBe(boxCode);
    expect(got.supplierLinks.map((l) => l.url)).toEqual([
      "https://bindex.example.com/b",
      "https://bindex.example.com/a",
    ]);
    expect(got.supplierLinks[0]?.id).toBe(second.id);
    expect(got.photos).toEqual([p2?.id, p1?.id]);
    expect(got.recentMovements).toHaveLength(10);
    expect(got.recentMovements[0]?.id).toBeGreaterThan(
      got.recentMovements[9]?.id ?? 0,
    );
  });

  it("reports the state from total quantity and minimum", async () => {
    const box = await makeLocation(t.db);
    const item = await createItem(
      t.db,
      {
        kind: "part",
        name: "Low",
        minQty: 5,
        placement: { locationId: box.id, quantity: 5 },
      },
      actor,
    );
    expect(item.state).toBe("low");
  });
});

describe("updateItem, archive, delete", () => {
  it("changes only the fields given, and null clears one", async () => {
    const item = await createItem(
      t.db,
      { kind: "part", name: "Old", spec: "M3x5", notes: "hello", minQty: 3 },
      actor,
    );
    const updated = await updateItem(t.db, item.id, {
      name: "New",
      notes: null,
      minQty: null,
      spec: "M3 x 6",
    });
    expect(updated.name).toBe("New");
    expect(updated.notes).toBeNull();
    expect(updated.minQty).toBeNull();
    expect(updated.spec).toBe("M3×6");
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(
      item.updatedAt.getTime(),
    );
    const [raw] = await t.db.select().from(items).where(eq(items.id, item.id));
    expect(raw?.specNorm).toBe("m3x6");
    await expect(
      updateItem(t.db, item.id, { name: "" }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      updateItem(t.db, "00000000-0000-4000-8000-000000000000", { name: "x" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      updateItem(t.db, item.id, { kind: "tool", labelQty: 5 }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("stores a spec in its display form however it was typed", async () => {
    const created = await createItem(
      t.db,
      { kind: "part", name: "Screw", spec: " m3 X 8 " },
      actor,
    );
    expect(created.spec).toBe("M3×8");
    const starred = await updateItem(t.db, created.id, { spec: "M4*10*1.5" });
    expect(starred.spec).toBe("M4×10×1.5");
    // A letter x that is not between figures is a letter.
    const torx = await updateItem(t.db, created.id, { spec: "Torx T10" });
    expect(torx.spec).toBe("Torx T10");
    const cleared = await updateItem(t.db, created.id, { spec: "   " });
    expect(cleared.spec).toBeNull();
    const [raw] = await t.db
      .select()
      .from(items)
      .where(eq(items.id, created.id));
    expect(raw?.specNorm).toBeNull();
  });

  it("archives without touching the ledger, hides from search, and restores", async () => {
    const box = await makeLocation(t.db);
    const item = await createItem(
      t.db,
      {
        kind: "part",
        name: "Archivable",
        placement: { locationId: box.id, quantity: 4 },
      },
      actor,
    );
    const archived = await archiveItem(t.db, item.id);
    expect(archived.archivedAt).toBeInstanceOf(Date);
    expect(archived.quantity).toBe(4);
    const again = await archiveItem(t.db, item.id);
    expect(again.archivedAt?.getTime()).toBe(archived.archivedAt?.getTime());
    expect((await searchItems(t.db, {})).items).toHaveLength(0);
    expect(
      (await searchItems(t.db, { includeArchived: true })).items.map(
        (i) => i.archived,
      ),
    ).toEqual([true]);
    const restored = await unarchiveItem(t.db, item.id);
    expect(restored.archivedAt).toBeNull();
    expect((await searchItems(t.db, {})).items).toHaveLength(1);
  });

  it("deletes an item with no history, with its code and links", async () => {
    const box = await makeLocation(t.db);
    const item = await createItem(
      t.db,
      {
        kind: "part",
        name: "Mistake",
        placement: { locationId: box.id, quantity: 0 },
        supplier: { url: "https://bindex.example.com/x" },
      },
      actor,
    );
    await deleteItem(t.db, item.id);
    expect(await findItem(t.db, item.id)).toBeNull();
    expect(await t.db.select().from(publicCodes)).toHaveLength(0);
    expect(await t.db.select().from(supplierLinks)).toHaveLength(0);
    expect(await t.db.select().from(stock)).toHaveLength(0);
  });

  it("refuses to delete an item with ledger history", async () => {
    const box = await makeLocation(t.db);
    const item = await createItem(
      t.db,
      {
        kind: "part",
        name: "Used",
        placement: { locationId: box.id, quantity: 2 },
      },
      actor,
    );
    await expect(deleteItem(t.db, item.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(await findItem(t.db, item.id)).not.toBeNull();
    await expect(
      deleteItem(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("searchItems ranking", () => {
  it("orders by name without a query", async () => {
    await seed("banana");
    await seed("Apple");
    await seed("cherry");
    const result = await searchItems(t.db, {});
    expect(result.items.map((i) => i.name)).toEqual([
      "Apple",
      "banana",
      "cherry",
    ]);
    expect(result.total).toBe(3);
    expect(result.nextCursor).toBeNull();
    expect(result.items.every((i) => i.match === null)).toBe(true);
  });

  it("applies the five rules in order, each with its own match label", async () => {
    // Query "k3m7p2" hits item A by short code, B by supplier product code,
    // E by normalised spec, C by full text and D only by trigram similarity.
    const d = await seed("K3M7Q2");
    const c = await seed("Zeta K3M7P2 widget");
    const e = await seed("Spec holder", { spec: "K3M7P2" });
    const b = await seed("Product code holder", { productCode: "k3m7p2" });
    const a = await seed("Code holder", { code: "K3M7P2" });
    await seed("Unrelated thing");

    const result = await searchItems(t.db, { query: "k3m7p2" });
    expect(result.items.map((i) => [i.id, i.match])).toEqual([
      [a.id, "code"],
      [b.id, "product_code"],
      [e.id, "spec"],
      [c.id, "text"],
      [d.id, "similar"],
    ]);
    expect(result.total).toBe(5);
  });

  it("finds a spec typed in another form: m3 x 5 x 4 finds M3×5×4", async () => {
    const insert = await seed("Heat insert", { spec: "M3×5×4" });
    await seed("Heat insert long", { spec: "M3×5×6" });
    for (const q of ["m3 x 5 x 4", "M3X5X4", "m3*5*4", "M3×5×4", "m3x5x4"]) {
      const result = await searchItems(t.db, { query: q });
      expect(result.items[0]?.id, q).toBe(insert.id);
      expect(result.items[0]?.match, q).toBe("spec");
    }
  });

  it("matches the last word as a prefix and all words together", async () => {
    const nut = await seed("Heat-Insert Nut", { material: "brass" });
    await seed("Hex Nut", { material: "steel" });
    await seed("Heat sink");
    const partial = await searchItems(t.db, { query: "heat ins" });
    // Full-text matches come first; looser trigram matches may follow.
    expect(partial.items[0]?.id).toBe(nut.id);
    expect(partial.items[0]?.match).toBe("text");
    expect(partial.items.slice(1).every((i) => i.match === "similar")).toBe(
      true,
    );
    const byMaterial = await searchItems(t.db, { query: "brass nut" });
    expect(byMaterial.items.map((i) => i.id)).toEqual([nut.id]);
    const singlePrefix = await searchItems(t.db, { query: "hea" });
    expect(singlePrefix.items.map((i) => i.name).sort()).toEqual([
      "Heat sink",
      "Heat-Insert Nut",
    ]);
  });

  it("tolerates a typo by trigram similarity", async () => {
    const washer = await seed("Washers");
    await seed("Bolts");
    const result = await searchItems(t.db, { query: "washr" });
    expect(result.items.map((i) => i.id)).toEqual([washer.id]);
    expect(result.items[0]?.match).toBe("similar");
  });

  it("ranks a closer typo above a looser one within the similarity rule", async () => {
    const near = await seed("Washer");
    const far = await seed("Wassail pot");
    const result = await searchItems(t.db, { query: "washar" });
    const ids = result.items.map((i) => i.id);
    expect(ids[0]).toBe(near.id);
    if (ids.includes(far.id)) expect(ids.indexOf(far.id)).toBeGreaterThan(0);
  });

  it("returns nothing when nothing matches", async () => {
    await seed("Washers");
    const result = await searchItems(t.db, { query: "qqqqqqqq" });
    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
  });

  it("is safe with punctuation and quotes in the query", async () => {
    await seed("O'Brien clamp");
    for (const q of ["'", "a & b", "!!", "(", "x:*", "\\", "%", "o'brien"]) {
      await expect(searchItems(t.db, { query: q })).resolves.toBeDefined();
    }
    expect((await searchItems(t.db, { query: "o'brien" })).items).toHaveLength(
      1,
    );
  });
});

describe("searchItems results", () => {
  it("carries quantity, state, main location path, product code and photo", async () => {
    const room = await makeLocation(t.db, { name: "Workshop", kind: "room" });
    const big = await makeLocation(t.db, { name: "Box 01", parentId: room.id });
    const small = await makeLocation(t.db, {
      name: "Box 02",
      parentId: room.id,
    });
    const item = await seed("Spread nut", {
      minQty: 20,
      productCode: "AB012",
      at: small.id,
      qty: 4,
    });
    await makeMovement(t.db, item.id, big.id, 9);
    const [photo] = await t.db
      .insert(photos)
      .values({
        sha256: "c".repeat(64),
        storageKey: "k",
        thumbKey: "t",
        mime: "image/jpeg",
        width: 1,
        height: 1,
        bytes: 1,
        itemId: item.id,
      })
      .returning();
    const lone = await seed("Lone", { at: small.id, qty: 0 });
    const result = await searchItems(t.db, {});
    const row = result.items.find((i) => i.id === item.id);
    expect(row).toMatchObject({
      quantity: 13,
      state: "low",
      locationId: big.id,
      locationPath: "Workshop / Box 01",
      productCode: "AB012",
      primaryPhotoId: photo?.id,
    });
    const empty = result.items.find((i) => i.id === lone.id);
    expect(empty).toMatchObject({
      quantity: 0,
      state: "out",
      locationPath: "Workshop / Box 02",
      productCode: null,
      primaryPhotoId: null,
    });
  });

  it("uses a single SQL statement per call", async () => {
    const box = await makeLocation(t.db);
    for (let i = 0; i < 5; i++) {
      await seed(`Item ${i}`, { at: box.id, qty: i, productCode: `AB00${i}` });
    }
    let statements = 0;
    const counting = new Proxy(t.db, {
      get(target, prop, receiver) {
        if (prop === "execute" || prop === "select" || prop === "transaction") {
          statements += 1;
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    await searchItems(counting, { query: "item", limit: 3 });
    expect(statements).toBe(1);
  });

  it("getItemSummaries returns the same shape for chosen ids", async () => {
    const a = await seed("Aa");
    await seed("Bb");
    const rows = await getItemSummaries(t.db, [a.id]);
    expect(rows.map((r) => r.id)).toEqual([a.id]);
    expect(await getItemSummaries(t.db, [])).toEqual([]);
  });
});

describe("searchItems filters", () => {
  it("filters by kind", async () => {
    await seed("Screw", { kind: "part" });
    await seed("Drill", { kind: "tool" });
    expect(
      (await searchItems(t.db, { kind: "tool" })).items.map((i) => i.name),
    ).toEqual(["Drill"]);
    expect((await searchItems(t.db, { kind: "part" })).total).toBe(1);
  });

  it("matches a location's whole subtree", async () => {
    const root = await makeLocation(t.db, { name: "Root", kind: "room" });
    const boxA = await makeLocation(t.db, { name: "Box A", parentId: root.id });
    const a1 = await makeLocation(t.db, {
      name: "A1",
      kind: "compartment",
      parentId: boxA.id,
      rowIdx: 0,
      colIdx: 0,
    });
    const deep = await makeLocation(t.db, {
      name: "A1 inner",
      parentId: a1.id,
    });
    const boxB = await makeLocation(t.db, { name: "Box B", parentId: root.id });
    const inA1 = await seed("in A1", { at: a1.id, qty: 1 });
    const inDeep = await seed("in deep", { at: deep.id, qty: 2 });
    const inB = await seed("in B", { at: boxB.id, qty: 3 });
    const emptyInA = await seed("empty in A", { at: boxA.id, qty: 0 });
    const nowhere = await seed("nowhere");

    const names = async (locationId: string) =>
      (await searchItems(t.db, { locationId })).items.map((i) => i.name).sort();
    expect(await names(boxA.id)).toEqual(["empty in A", "in A1", "in deep"]);
    expect(await names(a1.id)).toEqual(["in A1", "in deep"]);
    expect(await names(deep.id)).toEqual(["in deep"]);
    expect(await names(boxB.id)).toEqual(["in B"]);
    expect(await names(root.id)).toEqual([
      "empty in A",
      "in A1",
      "in B",
      "in deep",
    ]);
    const withQuery = await searchItems(t.db, {
      locationId: boxA.id,
      query: "in",
    });
    expect(withQuery.items.map((i) => i.id).sort()).toEqual(
      [inA1.id, inDeep.id, emptyInA.id].sort(),
    );
    expect(
      withQuery.items.some((i) => i.id === inB.id || i.id === nowhere.id),
    ).toBe(false);
  });

  it("filters by state and agrees with stockState", async () => {
    const box = await makeLocation(t.db);
    const cases = [
      { name: "out no min", qty: 0, min: null },
      { name: "out with min", qty: 0, min: 5 },
      { name: "low exactly", qty: 5, min: 5 },
      { name: "low under", qty: 2, min: 5 },
      { name: "ok above", qty: 6, min: 5 },
      { name: "ok no min", qty: 1, min: null },
      { name: "ok min zero", qty: 1, min: 0 },
    ];
    for (const c of cases) {
      await seed(c.name, { at: box.id, qty: c.qty, minQty: c.min });
    }
    const unplaced = await seed("never placed", { minQty: 3 });
    const names = async (state: "low" | "out" | "ok") =>
      (await searchItems(t.db, { state })).items.map((i) => i.name).sort();
    expect(await names("out")).toEqual(
      ["never placed", "out no min", "out with min"].sort(),
    );
    expect(await names("low")).toEqual(["low exactly", "low under"]);
    expect(await names("ok")).toEqual(["ok above", "ok min zero", "ok no min"]);
    const all = await searchItems(t.db, {});
    for (const row of all.items) {
      expect(row.state).toBe(stockState(row.quantity, row.minQty));
    }
    expect(unplaced.id).toBeTruthy();
    expect(await countsByState(t.db)).toEqual({
      all: 8,
      parts: 8,
      tools: 0,
      low: 2,
      out: 3,
    });
  });

  it("countsByState ignores archived items and splits kinds", async () => {
    const box = await makeLocation(t.db);
    await seed("a", { at: box.id, qty: 5 });
    await seed("tool", { kind: "tool", at: box.id, qty: 1 });
    const gone = await seed("gone", { at: box.id, qty: 0 });
    await archiveItem(t.db, gone.id);
    expect(await countsByState(t.db)).toEqual({
      all: 2,
      parts: 1,
      tools: 1,
      low: 0,
      out: 0,
    });
  });
});

describe("searchItems pagination", () => {
  it("pages without duplicates or gaps, in the same order as one big page", async () => {
    for (let i = 0; i < 23; i++) {
      await seed(`Washer ${String(i).padStart(2, "0")}`);
    }
    const everything = await searchItems(t.db, { limit: 100 });
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await searchItems(t.db, { limit: 5, cursor });
      expect(page.total).toBe(23);
      seen.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor && pages < 20);
    expect(pages).toBe(5);
    expect(seen).toEqual(everything.items.map((i) => i.id));
    expect(new Set(seen).size).toBe(23);
  });

  it("pages a ranked query across rules without duplicates", async () => {
    const d = await seed("K3M7Q2");
    const c1 = await seed("K3M7P2 alpha");
    const c2 = await seed("K3M7P2 beta");
    const c3 = await seed("K3M7P2 gamma");
    const e = await seed("Spec holder", { spec: "K3M7P2" });
    const a = await seed("Code holder", { code: "K3M7P2" });
    const expected = [a.id, e.id, c1.id, c2.id, c3.id, d.id];
    const full = await searchItems(t.db, { query: "k3m7p2", limit: 100 });
    expect(full.items.map((i) => i.id)).toEqual(expected);
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page = await searchItems(t.db, {
        query: "k3m7p2",
        limit: 2,
        cursor,
      });
      seen.push(...page.items.map((p) => p.id));
      expect(page.total).toBe(6);
      cursor = page.nextCursor ?? undefined;
      if (!cursor) break;
    }
    expect(seen).toEqual(expected);
  });

  it("keeps working when rows are added between pages", async () => {
    for (const n of ["a", "c", "e", "g"]) await seed(n);
    const first = await searchItems(t.db, { limit: 2 });
    await seed("b");
    await seed("z");
    const second = await searchItems(t.db, {
      limit: 10,
      cursor: first.nextCursor ?? undefined,
    });
    expect(first.items.map((i) => i.name)).toEqual(["a", "c"]);
    expect(second.items.map((i) => i.name)).toEqual(["e", "g", "z"]);
  });

  it("clamps the limit, defaults to 30, and rejects bad cursors and limits", async () => {
    for (let i = 0; i < 35; i++) await seed(`n${String(i).padStart(2, "0")}`);
    expect((await searchItems(t.db, {})).items).toHaveLength(30);
    expect((await searchItems(t.db, { limit: 1000 })).items).toHaveLength(35);
    await expect(
      searchItems(t.db, { cursor: "garbage" }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(searchItems(t.db, { limit: 0 })).rejects.toBeInstanceOf(
      ValidationError,
    );
    const last = await searchItems(t.db, { limit: 100 });
    expect(last.nextCursor).toBeNull();
  });

  it("filters combine with the cursor", async () => {
    const box = await makeLocation(t.db);
    for (let i = 0; i < 6; i++) {
      await seed(`low ${i}`, { at: box.id, qty: 1, minQty: 5 });
      await seed(`fine ${i}`, { at: box.id, qty: 50, minQty: 5 });
    }
    const first = await searchItems(t.db, { state: "low", limit: 4 });
    const second = await searchItems(t.db, {
      state: "low",
      limit: 4,
      cursor: first.nextCursor ?? undefined,
    });
    expect(first.total).toBe(6);
    expect(second.total).toBe(6);
    expect([...first.items, ...second.items].map((i) => i.name)).toEqual([
      "low 0",
      "low 1",
      "low 2",
      "low 3",
      "low 4",
      "low 5",
    ]);
    expect(second.nextCursor).toBeNull();
  });
});

describe("toTsQuery", () => {
  it("makes every word required and the last a prefix", () => {
    expect(toTsQuery("heat ins")).toBe("'heat' & 'ins':*");
    expect(toTsQuery("  M3 x 5 ")).toBe("'m3' & 'x' & '5':*");
    expect(toTsQuery("5.5mm")).toBe("'5.5mm':*");
    expect(toTsQuery("o'brien")).toBe("'o' & 'brien':*");
    expect(toTsQuery("!!!")).toBeNull();
  });
});

describe("plural words and spec-like queries", () => {
  it("turns a plural into its singular in the text query", () => {
    expect(toTsQuery("M3 screws")).toBe("'m3' & 'screw':*");
    expect(toTsQuery("screws m3")).toBe("('screws' | 'screw') & 'm3':*");
    expect(toTsQuery("boxes")).toBe("'box':*");
    expect(toTsQuery("batteries")).toBe("('battery':* | 'batterie':*)");
    expect(toTsQuery("brass")).toBe("'brass':*");
  });

  it("finds every M3 screw for 'M3 screws' and no M4 one", async () => {
    await seed("Socket cap screw", { spec: "M3×12" });
    await seed("Socket cap screw", { spec: "m3×8" });
    await seed("Grub screw", { spec: "M3" });
    await seed("Button head screw", { spec: "m4×10" });
    await seed("Washer", { spec: "M3" });
    for (const q of ["M3 screws", "M3 screw"]) {
      const result = await searchItems(t.db, { query: q });
      const found = result.items.map((i) => `${i.name} ${i.spec}`).sort();
      expect(found).toEqual([
        "Grub screw M3",
        "Socket cap screw M3×12",
        "Socket cap screw m3×8",
      ]);
    }
    // "screws" alone still finds all four.
    expect((await searchItems(t.db, { query: "screws" })).items).toHaveLength(
      4,
    );
  });

  it("treats space, hyphen and slash in a spec alike", async () => {
    await seed("Bearing", { spec: "608-2RS" });
    await seed("Other bearing", { spec: "6000 2RS" });
    for (const q of ["608 2rs", "608-2RS", "608/2rs", "608"]) {
      const result = await searchItems(t.db, { query: q });
      expect(result.items.map((i) => i.name)).toEqual(["Bearing"]);
    }
    const spaced = await searchItems(t.db, { query: "6000-2rs" });
    expect(spaced.items.map((i) => i.name)).toEqual(["Other bearing"]);
    expect(spaced.items[0]?.match).toBe("spec");
  });
});

describe("names and specs are one clean line", () => {
  it("strips control characters, bidi overrides and zero-width spaces", async () => {
    const created = await createItem(
      t.db,
      {
        kind: "part",
        name: "Line\nbreak\ttab\u0007bell \u202Eabc\u200B",
        spec: "\u200B",
      },
      actor,
    );
    const item = await getItem(t.db, created.id);
    expect(item.name).toBe("Line break tab bell abc");
    expect(item.spec).toBeNull();
    const updated = await updateItem(t.db, created.id, {
      name: "A\u0000B\u202E",
      spec: "M3\u2066 x\n5",
    });
    expect(updated.name).toBe("A B");
    expect(updated.spec).toBe("M3×5");
    await expect(
      createItem(t.db, { kind: "part", name: "\u200B\t " }, actor),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

// --- Repairs ---------------------------------------------------------------------------

describe("trigram search inside longer names", () => {
  it("finds a one-letter typo in the second word of a multi-word name", async () => {
    const insert = await seed("Heat-set insert");
    await seed("Washers");
    for (const q of ["insrt", "isert"]) {
      const result = await searchItems(t.db, { query: q });
      expect(
        result.items.map((i) => i.id),
        q,
      ).toEqual([insert.id]);
      expect(result.items[0]?.match, q).toBe("similar");
    }
  });

  it("finds typos in other words of longer names", async () => {
    const screw = await seed("Brass socket cap screw");
    await seed("Rubber foot");
    for (const q of ["brss", "scew", "sockt"]) {
      const result = await searchItems(t.db, { query: q });
      expect(
        result.items.map((i) => i.id),
        q,
      ).toEqual([screw.id]);
    }
  });

  it("still ignores names that merely share a letter or two", async () => {
    await seed("Heat-set insert");
    await seed("Rubber foot");
    expect((await searchItems(t.db, { query: "zq" })).items).toEqual([]);
    expect((await searchItems(t.db, { query: "xylophone" })).items).toEqual([]);
  });

  it("holds a query of several words to a closer match", async () => {
    const nut = await seed("Heat-Insert Nut");
    await seed("Hex Nut");
    const result = await searchItems(t.db, { query: "heat insrt" });
    expect(result.items.map((i) => i.id)).toEqual([nut.id]);
  });
});

describe("ids that are not UUIDs", () => {
  it("answers not found for update, archive, unarchive and delete", async () => {
    await expect(updateItem(t.db, "zzz", { name: "x" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(archiveItem(t.db, "zzz")).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(unarchiveItem(t.db, "zzz")).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(deleteItem(t.db, "zzz")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejects a malformed location filter and ignores malformed summary ids", async () => {
    await expect(
      searchItems(t.db, { locationId: "zzz" }),
    ).rejects.toBeInstanceOf(ValidationError);
    const item = await seed("Real");
    const found = await getItemSummaries(t.db, ["zzz", item.id]);
    expect(found.map((i) => i.id)).toEqual([item.id]);
    expect(await getItemSummaries(t.db, ["zzz"])).toEqual([]);
  });

  it("createItem with a placement in an unknown place is not found and writes nothing", async () => {
    await expect(
      createItem(
        t.db,
        {
          kind: "part",
          name: "Ghost",
          placement: {
            locationId: "11111111-1111-4111-8111-111111111111",
            quantity: 0,
          },
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await t.db.select().from(items)).toHaveLength(0);
  });
});

describe("getItemSummaries is not limited to one page", () => {
  it("returns every named item beyond 100", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 130; i++) {
      ids.push((await seed(`Bulk item ${String(i).padStart(3, "0")}`)).id);
    }
    const found = await getItemSummaries(t.db, [...ids, ...ids.slice(0, 5)]);
    expect(found).toHaveLength(130);
    expect(new Set(found.map((f) => f.id))).toEqual(new Set(ids));
  });
});

describe("archived items and large quantities", () => {
  it("countsByState and searchItems survive totals beyond an int4", async () => {
    const places = await Promise.all(
      [1, 2, 3].map((n) => makeLocation(t.db, { name: `Bin ${n}` })),
    );
    const item = await seed("Huge");
    for (const place of places) {
      await makeMovement(t.db, item.id, place.id, 1_000_000_000);
    }
    const counts = await countsByState(t.db);
    expect(counts).toMatchObject({ all: 1, out: 0 });
    const found = await searchItems(t.db, { state: "ok" });
    expect(found.items[0]?.quantity).toBe(3_000_000_000);
  });
});

describe("the size filter", () => {
  const SPECS = [
    "M3",
    "M3×8",
    "M3×5×4",
    "m2.5 x 10",
    "M2.50×6",
    "M3.0",
    "M 4",
    "M8 washer",
    "M3-0.5",
    "M30",
    "M10×30",
    "M300",
    "M3.",
    "M",
    "M0",
    "mm5",
    "10mm × 33m",
    "608-2RS",
    "NEMA 17",
    "GT2 6mm",
    "#6-32",
    "1/4-20",
  ];

  async function seedSpecs(specs: readonly string[]) {
    for (const [n, spec] of specs.entries()) {
      await seed(`Part ${String(n).padStart(2, "0")}`, { spec });
    }
  }

  it("counts the same sizes in SQL as the JS rule gives", async () => {
    await seedSpecs(SPECS);
    await seed("Deburring Tool", { kind: "tool" });
    const expected = new Map<string, number>();
    for (const spec of SPECS) {
      const size = threadSize(spec);
      if (size) expected.set(size, (expected.get(size) ?? 0) + 1);
    }
    const counts = await countsBySize(t.db);
    expect(new Map(counts.map((c) => [c.size, c.count]))).toEqual(expected);
    // Numeric order, not text order.
    expect(counts.map((c) => c.size)).toEqual([
      "M2.5",
      "M3",
      "M4",
      "M8",
      "M10",
      "M30",
    ]);
  });

  it("counts in numeric order: M2, M2.5, M3, M10", async () => {
    await seedSpecs(["M10", "M3×8", "M2.5", "M2", "M3"]);
    expect(await countsBySize(t.db)).toEqual([
      { size: "M2", count: 1 },
      { size: "M2.5", count: 1 },
      { size: "M3", count: 2 },
      { size: "M10", count: 1 },
    ]);
  });

  it("returns only the items of a size, with its total, across Load more", async () => {
    await seedSpecs(["M3", "M3×8", "M3×5×4", "M3.0", "M30", "M4", "608-2RS"]);
    const first = await searchItems(t.db, { size: "M3", limit: 2 });
    expect(first.total).toBe(4);
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await searchItems(t.db, {
      size: "M3",
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.total).toBe(4);
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    const all = [...first.items, ...second.items];
    expect(new Set(all.map((i) => i.id)).size).toBe(4);
    for (const item of all) expect(threadSize(item.spec)).toBe("M3");
  });

  it("takes M2.5 as a size and never mixes M3 with M30", async () => {
    await seedSpecs(["M30", "M2.5×10", "m2.50", "M3"]);
    const m3 = await searchItems(t.db, { size: "M3" });
    expect(m3.items.map((i) => i.spec)).toEqual(["M3"]);
    expect((await searchItems(t.db, { size: "m2.5" })).total).toBe(2);
    expect((await searchItems(t.db, { size: "3" })).total).toBe(1);
  });

  it("refuses a size that is not a metric thread", async () => {
    for (const size of ["bogus", "M3x8", "", "M0", "M300"]) {
      await expect(searchItems(t.db, { size })).rejects.toBeInstanceOf(
        ValidationError,
      );
    }
    await expect(searchItems(t.db, { size: "bogus" })).rejects.toThrow(
      "size must be a metric thread such as M3",
    );
  });

  it("counts follow the query, the kind and the state, and ignore only the size", async () => {
    const box = await makeLocation(t.db);
    await seed("Hex nut", { spec: "M3", at: box.id, qty: 2, minQty: 10 });
    await seed("Hex nut long", {
      spec: "M3×8",
      at: box.id,
      qty: 50,
      minQty: 10,
    });
    await seed("Hex nut", { spec: "M4", at: box.id, qty: 0, minQty: 10 });
    await seed("Washer", { spec: "M5", at: box.id, qty: 5, minQty: 1 });
    await seed("Spring", { kind: "tool", spec: "M6", at: box.id, qty: 1 });

    expect(await countsBySize(t.db, { state: "low" })).toEqual([
      { size: "M3", count: 1 },
    ]);
    expect(await countsBySize(t.db, { state: "out" })).toEqual([
      { size: "M4", count: 1 },
    ]);
    expect(await countsBySize(t.db, { query: "hex" })).toEqual([
      { size: "M3", count: 2 },
      { size: "M4", count: 1 },
    ]);
    expect(await countsBySize(t.db, { kind: "tool" })).toEqual([
      { size: "M6", count: 1 },
    ]);
    expect(await countsBySize(t.db, { query: "hex", state: "low" })).toEqual([
      { size: "M3", count: 1 },
    ]);
    // The size filter and the count agree: the total of a size is its count.
    for (const { size, count } of await countsBySize(t.db)) {
      expect((await searchItems(t.db, { size })).total).toBe(count);
    }
    expect(await countsBySize(t.db, { query: "zzzzqqq" })).toEqual([]);
  });

  it("leaves archived items out of the counts unless asked", async () => {
    const gone = await seed("Gone", { spec: "M3" });
    await seed("Here", { spec: "M4" });
    await archiveItem(t.db, gone.id);
    expect((await countsBySize(t.db)).map((c) => c.size)).toEqual(["M4"]);
    expect(
      (await countsBySize(t.db, { includeArchived: true })).map((c) => c.size),
    ).toEqual(["M3", "M4"]);
  });
});

describe("within", () => {
  async function seedMany(n: number, prefix = "Within item") {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      ids.push((await seed(`${prefix} ${String(i).padStart(3, "0")}`)).id);
    }
    return ids;
  }

  it("within narrows the page and the total", async () => {
    const ids = await seedMany(6);
    await seed("Outside item");
    const some = [ids[1] as string, ids[3] as string, ids[4] as string];
    const found = await searchItems(t.db, { within: some });
    expect(found.items.map((i) => i.id).sort()).toEqual([...some].sort());
    expect(found.total).toBe(3);
    // It follows the query and the other filters.
    const queried = await searchItems(t.db, {
      query: "within item 003",
      within: some,
    });
    expect(queried.items[0]?.id).toBe(ids[3]);
    // Items outside the list never come back, whatever the query.
    for (const item of queried.items) expect(some).toContain(item.id);
    expect(queried.total).toBeLessThanOrEqual(3);
    // It narrows the total beyond one page too.
    const paged = await searchItems(t.db, { within: some, limit: 2 });
    expect(paged.items).toHaveLength(2);
    expect(paged.total).toBe(3);
    expect(paged.nextCursor).not.toBeNull();
    const next = await searchItems(t.db, {
      within: some,
      limit: 2,
      cursor: paged.nextCursor ?? undefined,
    });
    expect(next.items).toHaveLength(1);
    expect(next.total).toBe(3);
  });

  it("an empty within matches nothing", async () => {
    await seedMany(3);
    const found = await searchItems(t.db, { within: [] });
    expect(found.items).toEqual([]);
    expect(found.total).toBe(0);
    // Unlike ids, which with none is no filter at all.
    expect((await searchItems(t.db, {})).total).toBe(3);
  });

  it("ids that are not uuids are left out of within", async () => {
    const ids = await seedMany(3);
    const found = await searchItems(t.db, {
      within: [ids[0] as string, "not-a-uuid", "'; drop table items; --", ""],
    });
    expect(found.items.map((i) => i.id)).toEqual([ids[0]]);
    const none = await searchItems(t.db, { within: ["nope", "1 2 3"] });
    expect(none.total).toBe(0);
    expect((await searchItems(t.db, {})).total).toBe(3);
  });

  it("within does not lift the 100-row cap", async () => {
    const ids = await seedMany(130);
    const first = await searchItems(t.db, { within: ids, limit: 500 });
    expect(first.items).toHaveLength(100);
    expect(first.total).toBe(130);
    expect(first.nextCursor).not.toBeNull();
    const second = await searchItems(t.db, {
      within: ids,
      limit: 500,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.items).toHaveLength(30);
    expect(second.nextCursor).toBeNull();
    const seen = new Set([...first.items, ...second.items].map((i) => i.id));
    expect(seen.size).toBe(130);
  });
});

describe("categoryFacts", () => {
  it("follows the query and nothing else, leaves out archived items, carries the code and is one statement", async () => {
    const box = await makeLocation(t.db);
    const screw = await seed("BHCS Machine Screw", {
      spec: "M3×12",
      category: "Voron",
      material: "Steel",
      minQty: 10,
      qty: 8,
      at: box.id,
    });
    await seed("Hex Nut", { spec: "M4", qty: 0, at: box.id });
    await seed("Socket cap screw", { spec: "M3×8", qty: 5, at: box.id });
    await seed("Soldering iron", { kind: "tool" });
    const old = await seed("Hex Nut old", { spec: "M3", qty: 3, at: box.id });
    await archiveItem(t.db, old.id);

    const all = await categoryFacts(t.db);
    expect(all.map((f) => f.name).sort()).toEqual([
      "BHCS Machine Screw",
      "Hex Nut",
      "Socket cap screw",
      "Soldering iron",
    ]);
    const found = all.find((f) => f.id === screw.id);
    expect(found).toEqual({
      id: screw.id,
      code: expect.stringMatching(CODE_PATTERN),
      kind: "part",
      name: "BHCS Machine Screw",
      spec: "M3×12",
      material: "Steel",
      category: "Voron",
      quantity: 8,
      minQty: 10,
      size: "M3",
      state: "low",
    });
    const nut = all.find((f) => f.name === "Hex Nut");
    expect(nut).toMatchObject({ size: "M4", state: "out", quantity: 0 });
    const tool = all.find((f) => f.kind === "tool");
    expect(tool).toMatchObject({ size: null, state: "out", quantity: 0 });
    // Every fact agrees with the rules the size chips and the states use.
    for (const fact of all) {
      expect(fact.size).toBe(threadSize(fact.spec));
      expect(fact.state).toBe(stockState(fact.quantity, fact.minQty));
    }

    // The query narrows the facts, with the search's own rules (a typed category is searched).
    const queried = await categoryFacts(t.db, { query: "screw" });
    expect(queried.map((f) => f.name).sort()).toEqual([
      "BHCS Machine Screw",
      "Socket cap screw",
    ]);
    expect(
      (await categoryFacts(t.db, { query: "voron" })).map((f) => f.id),
    ).toEqual([screw.id]);

    let statements = 0;
    const counting = new Proxy(t.db, {
      get(target, prop, receiver) {
        if (prop === "execute" || prop === "select" || prop === "transaction") {
          statements += 1;
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    await categoryFacts(counting, { query: "screw" });
    expect(statements).toBe(1);
    statements = 0;
    await categoryFacts(counting);
    expect(statements).toBe(1);
  });

  it("gives every match, past the page and the 100-row cap", async () => {
    for (let i = 0; i < 130; i++) {
      await seed(`Fact item ${String(i).padStart(3, "0")}`);
    }
    expect(await categoryFacts(t.db)).toHaveLength(130);
    expect(await categoryFacts(t.db, { query: "fact item" })).toHaveLength(130);
  });

  it("search does not find a read category", async () => {
    await seed("Socket cap screw", { spec: "M3×10" });
    // "Machine screws" is the category Bindex reads for it; search never sees it.
    const found = await searchItems(t.db, { query: "machine screws" });
    expect(found.items.map((i) => i.name)).not.toContain("Socket cap screw");
    expect(found.total).toBe(0);
  });
});

describe("insertItem", () => {
  it("makes what createItem makes, in the caller's transaction", async () => {
    const box = await makeLocation(t.db);
    const parsed = {
      kind: "part" as const,
      name: "SHCS Machine Screw",
      spec: "M4×6",
      material: null,
      category: null,
      minQty: null,
      labelQty: null,
      brand: null,
      serialNo: null,
      notes: null,
      placement: { locationId: box.id, quantity: 0 },
    };
    const made = await t.db.transaction((tx) =>
      insertItem(tx, parsed as never, actor),
    );
    const detail = await getItem(t.db, made.id);
    expect(detail.name).toBe("SHCS Machine Screw");
    expect(detail.code).toMatch(CODE_PATTERN);
    expect(detail.stock.map((s) => [s.locationId, s.quantity])).toEqual([
      [box.id, 0],
    ]);
    // A failure rolls the whole transaction back.
    await expect(
      t.db.transaction(async (tx) => {
        await insertItem(
          tx,
          { ...parsed, name: "Rolled back" } as never,
          actor,
        );
        throw new Error("stop");
      }),
    ).rejects.toThrow("stop");
    expect((await searchItems(t.db, { query: "rolled back" })).total).toBe(0);
  });
});

describe("chosen pictures", () => {
  const drawing = {
    type: "insert",
    thread: "M2",
    length: 3,
    outerDiameter: 4,
    material: "brass",
  } as const;
  const chosen = { source: "drawing", drawing } as const;

  /** The stored column as SQL sees it: the jsonb text, or null. */
  async function stored(id: string): Promise<string | null> {
    const rows = rowsOf<{ v: string | null }>(
      await t.db.execute(
        sql`select picture_choice::text as v from items where id = ${id}`,
      ),
    );
    return rows[0]?.v ?? null;
  }

  async function setRaw(id: string, json: string | null) {
    await t.db.execute(
      json === null
        ? sql`update items set picture_choice = null where id = ${id}`
        : sql`update items set picture_choice = ${json}::jsonb where id = ${id}`,
    );
  }

  /** The item through every reader that carries a choice. */
  async function readers(id: string) {
    const detail = await getItem(t.db, id);
    const found = await searchItems(t.db, { within: [id] });
    const summaries = await getItemSummaries(t.db, [id]);
    return {
      getItem: detail.pictureChoice,
      findItem: (await findItem(t.db, id))?.pictureChoice,
      searchItems: found.items.map((row) => row.pictureChoice),
      getItemSummaries: summaries.map((row) => row.pictureChoice),
    };
  }

  it("round trips null, none and a drawing through every reader", async () => {
    for (const choice of [null, { source: "none" }, chosen] as const) {
      const made = await createItem(
        t.db,
        {
          kind: "part",
          name: "Heat-set insert",
          pictureChoice: choice as never,
        },
        actor,
      );
      expect(made.pictureChoice).toEqual(choice);
      expect(await readers(made.id)).toEqual({
        getItem: choice,
        findItem: choice,
        searchItems: [choice],
        getItemSummaries: [choice],
      });
    }
  });

  it("writes SQL NULL for no choice, and leaves the column alone when none is given", async () => {
    const plain = await createItem(
      t.db,
      { kind: "part", name: "Hex nut" },
      actor,
    );
    expect(plain.pictureChoice).toBeNull();
    expect(await stored(plain.id)).toBeNull();
    const asNull = await createItem(
      t.db,
      { kind: "part", name: "Hex nut", pictureChoice: null },
      actor,
    );
    expect(await stored(asNull.id)).toBeNull();
  });

  it("stores exactly what the check accepts", async () => {
    const made = await createItem(
      t.db,
      { kind: "part", name: "Heat-set insert", pictureChoice: chosen as never },
      actor,
    );
    expect(JSON.parse((await stored(made.id)) ?? "null")).toEqual(chosen);
    expect(
      await createItem(
        t.db,
        { kind: "part", name: "Nut", pictureChoice: { source: "none" } },
        actor,
      ).then((item) => stored(item.id)),
    ).toBe('{"source": "none"}');
  });

  it("refuses a choice Bindex cannot draw, naming the field", async () => {
    await expect(
      createItem(
        t.db,
        {
          kind: "part",
          name: "Heat-set insert",
          pictureChoice: {
            source: "drawing",
            drawing: { ...drawing, length: 3.2 },
          } as never,
        },
        actor,
      ),
    ).rejects.toMatchObject({
      name: "ValidationError",
      details: expect.anything(),
    });
    await expect(
      createItem(
        t.db,
        { kind: "part", name: "Nut", pictureChoice: "none" as never },
        actor,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("updateItem: undefined leaves the choice, null clears it, a drawing sets it", async () => {
    const made = await createItem(
      t.db,
      { kind: "part", name: "Heat-set insert", pictureChoice: chosen as never },
      actor,
    );
    const renamed = await updateItem(t.db, made.id, { name: "Insert" });
    expect(renamed.pictureChoice).toEqual(chosen);
    const cleared = await updateItem(t.db, made.id, { pictureChoice: null });
    expect(cleared.pictureChoice).toBeNull();
    expect(await stored(made.id)).toBeNull();
    const set = await updateItem(t.db, made.id, {
      pictureChoice: chosen as never,
    });
    expect(set.pictureChoice).toEqual(chosen);
    const none = await updateItem(t.db, made.id, {
      pictureChoice: { source: "none" },
    });
    expect(none.pictureChoice).toEqual({ source: "none" });
    await expect(
      updateItem(t.db, made.id, {
        pictureChoice: {
          source: "drawing",
          drawing: { ...drawing, outerDiameter: 50 },
        } as never,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect((await getItem(t.db, made.id)).pictureChoice).toEqual({
      source: "none",
    });
  });

  it("refuses a tool created with a choice", async () => {
    const error = await createItem(
      t.db,
      { kind: "tool", name: "Hammer", pictureChoice: { source: "none" } },
      actor,
    ).catch((caught) => caught);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.details).toEqual({ field: "pictureChoice" });
    expect(error.message).toBe("Only parts have a chosen picture");
    // Null is no choice, and a tool may be made with it.
    const tool = await createItem(
      t.db,
      { kind: "tool", name: "Hammer", pictureChoice: null },
      actor,
    );
    expect(tool.pictureChoice).toBeNull();
  });

  it("keeps the label quantity message of a tool unchanged", async () => {
    const error = await createItem(
      t.db,
      {
        kind: "tool",
        name: "Hammer",
        labelQty: 3,
        pictureChoice: { source: "none" },
      },
      actor,
    ).catch((caught) => caught);
    expect(error.message).toBe("Only parts carry a label quantity");
    expect(error.details).toEqual({ field: "labelQty" });
  });

  it("clears the choice of a part made a tool, and refuses one given to a tool", async () => {
    const part = await createItem(
      t.db,
      { kind: "part", name: "Heat-set insert", pictureChoice: chosen as never },
      actor,
    );
    const tool = await updateItem(t.db, part.id, { kind: "tool" });
    expect(tool.pictureChoice).toBeNull();
    expect(await stored(part.id)).toBeNull();

    const error = await updateItem(t.db, part.id, {
      pictureChoice: { source: "none" },
    }).catch((caught) => caught);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.details).toEqual({ field: "pictureChoice" });
    const together = await updateItem(t.db, part.id, {
      kind: "part",
      pictureChoice: { source: "none" },
    });
    expect(together.pictureChoice).toEqual({ source: "none" });
    await expect(
      updateItem(t.db, part.id, {
        kind: "tool",
        pictureChoice: { source: "none" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  describe("a stored value this version cannot read", () => {
    const unreadable: [string, string][] = [
      ["a source of a later version", '{"source":"library","part":"x"}'],
      ["a string", '"text"'],
      [
        "a double-encoded choice",
        JSON.stringify(JSON.stringify({ source: "none" })),
      ],
      ["an array", "[1]"],
      ["a JSON null", "null"],
      [
        "a dowel of 3.5",
        JSON.stringify({
          source: "drawing",
          drawing: {
            type: "dowel",
            thread: null,
            length: 16,
            outerDiameter: 3.5,
            material: "steel",
          },
        }),
      ],
    ];

    it.each(unreadable)("reads %s as Bindex decides", async (_label, json) => {
      const item = await seed("Heat-set insert", {});
      await setRaw(item.id, json);
      expect(await readers(item.id)).toEqual({
        getItem: null,
        findItem: null,
        searchItems: [null],
        getItemSummaries: [null],
      });
    });
  });

  describe("a tool's stored value", () => {
    it("reads as no choice, and any update of the tool clears it", async () => {
      const tool = await createItem(
        t.db,
        { kind: "tool", name: "Hammer" },
        actor,
      );
      await setRaw(tool.id, '{"source":"none"}');
      expect(await stored(tool.id)).toBe('{"source": "none"}');
      expect(await readers(tool.id)).toEqual({
        getItem: null,
        findItem: null,
        searchItems: [null],
        getItemSummaries: [null],
      });
      await updateItem(t.db, tool.id, { notes: "x" });
      expect(await stored(tool.id)).toBeNull();
    });

    it("a tool made a part again comes back with no choice, not the stale one", async () => {
      const tool = await createItem(
        t.db,
        { kind: "tool", name: "Hammer" },
        actor,
      );
      await setRaw(tool.id, JSON.stringify(chosen));
      const part = await updateItem(t.db, tool.id, { kind: "part" });
      expect(part.kind).toBe("part");
      expect(part.pictureChoice).toBeNull();
      expect(await stored(tool.id)).toBeNull();
      expect((await getItem(t.db, tool.id)).pictureChoice).toBeNull();
    });

    it("a tool made a part with a choice in the same patch keeps that choice", async () => {
      const tool = await createItem(
        t.db,
        { kind: "tool", name: "Hammer" },
        actor,
      );
      await setRaw(tool.id, JSON.stringify(chosen));
      const part = await updateItem(t.db, tool.id, {
        kind: "part",
        pictureChoice: { source: "none" },
      });
      expect(part.pictureChoice).toEqual({ source: "none" });
    });

    it("an empty patch writes nothing", async () => {
      const tool = await createItem(
        t.db,
        { kind: "tool", name: "Hammer" },
        actor,
      );
      await setRaw(tool.id, '{"source":"none"}');
      await updateItem(t.db, tool.id, {});
      expect(await stored(tool.id)).toBe('{"source": "none"}');
    });
  });
});
