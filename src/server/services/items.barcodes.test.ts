import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { BarcodeSource } from "@/lib/domain";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeItem } from "../../../test/helpers/factories";
import { itemBarcodes, items, supplierLinks } from "../db/schema";
import { ValidationError } from "../errors";
import { listBarcodes, rememberBarcode } from "./barcodes";
import { allocateCode } from "./codes";
import {
  createItem,
  createItemInputSchema,
  findItem,
  MATCH_KINDS,
  searchItems,
} from "./items";

const t = setupTestDb();
const actor = "user:test";

beforeEach(async () => {
  await resetData(t.db);
});

// Every number is made up (design-spec amendment 45).
const EAN13 = "5012345678900";
const EAN13_B = "5012345678917";
const UPCA = "012345678905";
const UPCA_CAMERA = "0012345678905";

async function seed(name: string, spec: string | null = null) {
  const item = await makeItem(t.db, { name, spec });
  await allocateCode(t.db, { itemId: item.id });
  return item;
}

async function storeCode(itemId: string, productCode: string) {
  await t.db.insert(supplierLinks).values({
    itemId,
    url: "https://bindex.example.com/p",
    productCode,
    isPrimary: true,
  });
}

const remember = (
  itemId: string,
  text: string,
  source: BarcodeSource = "scan",
) => rememberBarcode(t.db, { itemId, text, source });

describe("searchItems finds a remembered barcode", () => {
  it("at tier 2 with match barcode", async () => {
    const insert = await seed("Heat-set insert", "M3×5×4");
    await seed("Heat-set insert", "M2×3.5×4");
    await remember(insert.id, EAN13);
    const found = await searchItems(t.db, { query: EAN13 });
    expect(found.items.map((i) => [i.id, i.match])).toEqual([
      [insert.id, "barcode"],
    ]);
    expect(found.total).toBe(1);
  });

  it("lists barcode among the match kinds, in tier order", () => {
    expect(MATCH_KINDS).toEqual([
      "code",
      "product_code",
      "barcode",
      "spec",
      "text",
      "similar",
    ]);
  });

  it("finds the camera's 13 digits for a typed UPC-A and the other way round", async () => {
    const screw = await seed("Socket cap screw", "M3×8");
    await remember(screw.id, UPCA, "typed");
    for (const query of [
      UPCA_CAMERA,
      UPCA,
      "0 12345 678905",
      "00012345678905",
    ]) {
      const found = await searchItems(t.db, { query });
      expect(
        found.items.map((i) => i.id),
        query,
      ).toEqual([screw.id]);
      expect(found.items[0]?.match).toBe("barcode");
    }
  });

  it("finds a GS1 reading of a remembered barcode, whatever the batch", async () => {
    const insert = await seed("Heat-set insert", "M3×5×4");
    await remember(insert.id, EAN13);
    for (const query of [
      "(01)05012345678900(10)AB12",
      "010501234567890010ZZ99",
    ]) {
      const found = await searchItems(t.db, { query });
      expect(
        found.items.map((i) => i.id),
        query,
      ).toEqual([insert.id]);
    }
  });

  it("finds a code that is not a retail number by its upper-case key", async () => {
    const nut = await seed("Brass nut");
    await remember(nut.id, "bx-4417-m3", "typed");
    const found = await searchItems(t.db, { query: "BX-4417-M3" });
    expect(found.items.map((i) => [i.id, i.match])).toEqual([
      [nut.id, "barcode"],
    ]);
  });

  it("returns a store code on one item and the same text as a barcode on another as two tier-2 hits", async () => {
    const store = await seed("Heat-set insert", "M2×3.5×4");
    await storeCode(store.id, "BX-4417-M3");
    const other = await seed("Brass nut");
    await remember(other.id, "BX-4417-M3", "typed");
    const found = await searchItems(t.db, { query: "BX-4417-M3" });
    expect(found.items.map((i) => [i.id, i.match]).sort()).toEqual(
      [
        [store.id, "product_code"],
        [other.id, "barcode"],
      ].sort(),
    );
  });

  it("returns an item that carries the text both ways once, as barcode", async () => {
    const insert = await seed("Heat-set insert", "M3×5×4");
    await storeCode(insert.id, "AB012");
    await remember(insert.id, "AB012", "typed");
    const found = await searchItems(t.db, { query: "ab012" });
    expect(found.items.map((i) => [i.id, i.match])).toEqual([
      [insert.id, "barcode"],
    ]);
  });

  it("leaves out an archived carrier and finds nothing for an unknown barcode", async () => {
    const insert = await seed("Heat-set insert");
    await remember(insert.id, EAN13);
    await t.db
      .update(items)
      .set({ archivedAt: new Date() })
      .where(eq(items.id, insert.id));
    expect((await searchItems(t.db, { query: EAN13 })).items).toEqual([]);
    expect((await searchItems(t.db, { query: "5012345678924" })).items).toEqual(
      [],
    );
  });

  it("keeps a cursor made across tier 2 paging on", async () => {
    const carriers: string[] = [];
    for (let i = 0; i < 5; i++) {
      const item = await seed(`Hex nut ${i}`, `M${i + 3}`);
      carriers.push(item.id);
      await remember(item.id, EAN13_B);
    }
    const full = await searchItems(t.db, { query: EAN13_B, limit: 100 });
    expect(full.items).toHaveLength(5);
    expect(full.items.every((i) => i.match === "barcode")).toBe(true);
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await searchItems(t.db, {
        query: EAN13_B,
        limit: 2,
        cursor,
      });
      expect(result.total).toBe(5);
      seen.push(...result.items.map((i) => i.id));
      cursor = result.nextCursor ?? undefined;
      if (!cursor) break;
    }
    expect(seen).toEqual(full.items.map((i) => i.id));
    expect(new Set(seen).size).toBe(5);
  });
});

describe("ItemDetail.barcodes", () => {
  it("lists the item's barcodes oldest first, with their key, text, retail flag and source", async () => {
    const item = await seed("Heat-set insert", "M3×5×4");
    expect((await findItem(t.db, item.id))?.barcodes).toEqual([]);
    await remember(item.id, "bx-4417-m3", "typed");
    await remember(item.id, "5 012345 678900", "scan");
    const detail = await findItem(t.db, item.id);
    expect(
      detail?.barcodes.map((b) => [b.text, b.key, b.gtin, b.source]),
    ).toEqual([
      ["bx-4417-m3", "BX-4417-M3", false, "typed"],
      [EAN13, "05012345678900", true, "scan"],
    ]);
    expect(detail?.barcodes[0]?.id).toBeTruthy();
    expect(detail?.barcodes[0]?.createdAt).toBeInstanceOf(Date);
    expect(detail?.barcodes[0]).not.toHaveProperty("alsoOn");
  });
});

describe("createItem with barcodes", () => {
  const base = {
    kind: "part" as const,
    name: "Heat-set insert",
    spec: "M3×5×4",
  };

  it("remembers each barcode with source scan when no source is given", async () => {
    const item = await createItem(t.db, base, actor, {
      barcodes: [EAN13, "bx-4417-m3"],
    });
    expect(item.barcodes.map((b) => [b.text, b.source])).toEqual([
      [EAN13, "scan"],
      ["bx-4417-m3", "scan"],
    ]);
    expect((await searchItems(t.db, { query: EAN13 })).items[0]?.id).toBe(
      item.id,
    );
  });

  it("uses the source it is given", async () => {
    const item = await createItem(t.db, base, actor, {
      barcodes: [EAN13],
      barcodeSource: "photo",
    });
    expect(item.barcodes[0]?.source).toBe("photo");
  });

  it("makes one barcode of two forms of the same one", async () => {
    const item = await createItem(t.db, base, actor, {
      barcodes: [UPCA, UPCA_CAMERA, "0 12345 678905"],
    });
    expect(item.barcodes).toHaveLength(1);
  });

  it("refuses the whole create on one bad text, saying which", async () => {
    const before = (await t.db.select().from(items)).length;
    const error = await createItem(t.db, base, actor, {
      barcodes: [EAN13, "heat insert"],
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe(
      "That reads as words, not a barcode. Type the digits under the bars, or scan them.",
    );
    expect((error as ValidationError).details).toEqual({
      field: "barcodes",
      index: 1,
      reason: "words",
    });
    expect((await t.db.select().from(items)).length).toBe(before);
    expect(await t.db.select().from(itemBarcodes)).toEqual([]);
  });

  it("refuses more than 20 barcodes", async () => {
    const texts = Array.from({ length: 21 }, (_, i) => `BX-4417-${1000 + i}`);
    await expect(
      createItem(t.db, base, actor, { barcodes: texts }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await t.db.select().from(itemBarcodes)).toEqual([]);
  });

  it("works with no options, as before", async () => {
    const item = await createItem(t.db, base, actor);
    expect(item.barcodes).toEqual([]);
  });

  it("is not part of the input schema: a POST or PATCH never takes barcodes", () => {
    expect(Object.keys(createItemInputSchema.shape)).not.toContain("barcodes");
  });
});

describe("a remembered barcode and the stored list agree", () => {
  it("listBarcodes and findItem give the same rows", async () => {
    const item = await seed("Heat-set insert");
    await remember(item.id, EAN13);
    const listed = await listBarcodes(t.db, item.id);
    const detail = await findItem(t.db, item.id);
    expect(detail?.barcodes.map((b) => b.id)).toEqual(listed.map((b) => b.id));
  });
});
