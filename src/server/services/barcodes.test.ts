import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { ITEM_BARCODES_MAX } from "@/lib/barcode";
import { resetData, setupTestDb, warmPool } from "../../../test/helpers/db";
import { makeItem } from "../../../test/helpers/factories";
import { itemBarcodes, items, photos, supplierLinks } from "../db/schema";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import {
  barcodesOf,
  forgetBarcode,
  itemsCarryingKey,
  itemsWithBarcodeInPhotos,
  listBarcodes,
  rememberBarcode,
} from "./barcodes";
import { allocateCode } from "./codes";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

// Every number is made up (design-spec amendment 45).
const EAN13 = "5012345678900";
const EAN13_KEY = "05012345678900";
const EAN13_B = "5012345678917";
const UPCA = "012345678905";
const UPCA_CAMERA = "0012345678905";

async function insert(name: string, spec: string | null = null) {
  return makeItem(t.db, { name, spec });
}

async function archive(id: string) {
  await t.db
    .update(items)
    .set({ archivedAt: new Date() })
    .where(eq(items.id, id));
}

describe("rememberBarcode", () => {
  it("adds a barcode with its key, text and source", async () => {
    const item = await insert("Heat-set insert", "M3×5×4");
    const { barcode, added } = await rememberBarcode(t.db, {
      itemId: item.id,
      text: EAN13,
      source: "scan",
    });
    expect(added).toBe(true);
    expect(barcode).toMatchObject({
      itemId: item.id,
      key: EAN13_KEY,
      text: EAN13,
      gtin: true,
      source: "scan",
      alsoOn: [],
    });
    expect(barcode.createdAt).toBeInstanceOf(Date);
    const rows = await t.db
      .select()
      .from(itemBarcodes)
      .where(eq(itemBarcodes.itemId, item.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.key).toBe(EAN13_KEY);
  });

  it("stores the cleaned text, not the web address or batch around it", async () => {
    const item = await insert("Heat-set insert");
    const { barcode } = await rememberBarcode(t.db, {
      itemId: item.id,
      text: "(01)05012345678900(10)AB12",
      source: "photo",
    });
    expect(barcode.text).toBe("05012345678900");
    expect(barcode.key).toBe(EAN13_KEY);
  });

  it("answers added: false with the existing row for the same barcode in another written form", async () => {
    const item = await insert("Socket cap screw", "M3×8");
    const first = await rememberBarcode(t.db, {
      itemId: item.id,
      text: UPCA,
      source: "typed",
    });
    const again = await rememberBarcode(t.db, {
      itemId: item.id,
      text: UPCA_CAMERA,
      source: "scan",
    });
    expect(again.added).toBe(false);
    expect(again.barcode.id).toBe(first.barcode.id);
    expect(again.barcode.source).toBe("typed");
    const rows = await t.db
      .select()
      .from(itemBarcodes)
      .where(eq(itemBarcodes.itemId, item.id));
    expect(rows).toHaveLength(1);
  });

  it("refuses each unusable text with its sentence and reason", async () => {
    const item = await insert("Heat-set insert");
    const cases: [string, string, string][] = [
      ["", "empty", "Type or scan the barcode."],
      ["AB1", "short", "A barcode has at least 4 characters."],
      [
        `${"A".repeat(64)}1`,
        "long",
        "Bindex keeps barcodes of up to 64 characters.",
      ],
      [
        "7K2Q9X",
        "label",
        "That reads as a Bindex code, so a scan would take it for a label. Bindex cannot remember it as a barcode.",
      ],
      [
        "https://shop.example.com/p/1",
        "web",
        "That is a web address, not a barcode.",
      ],
      [
        "heat insert",
        "words",
        "That reads as words, not a barcode. Type the digits under the bars, or scan them.",
      ],
      ["AB\u0001CD1234", "characters", "That has characters no barcode uses."],
    ];
    for (const [text, reason, message] of cases) {
      const error = await rememberBarcode(t.db, {
        itemId: item.id,
        text,
        source: "typed",
      }).catch((e) => e);
      expect(error, reason).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).message).toBe(message);
      expect((error as ValidationError).details).toEqual({
        field: "text",
        reason,
      });
    }
    expect(await listBarcodes(t.db, item.id)).toEqual([]);
  });

  it("refuses an item that does not exist", async () => {
    const error = await rememberBarcode(t.db, {
      itemId: "00000000-0000-4000-8000-000000000000",
      text: EAN13,
      source: "api",
    }).catch((e) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as Error).message).toBe("Item not found");
    const bad = await rememberBarcode(t.db, {
      itemId: "not-an-id",
      text: EAN13,
      source: "api",
    }).catch((e) => e);
    expect(bad).toBeInstanceOf(NotFoundError);
  });

  it("refuses an archived item, by name", async () => {
    const item = await insert("Heat-set insert", "M3×5×4");
    await archive(item.id);
    const error = await rememberBarcode(t.db, {
      itemId: item.id,
      text: EAN13,
      source: "scan",
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Heat-set insert M3×5×4 is archived. Restore it before adding a barcode.",
    );
  });

  it("refuses the 21st barcode, by name, and still answers a repeat of one it has", async () => {
    const item = await insert("Heat-set insert", "M3×5×4");
    for (let i = 0; i < ITEM_BARCODES_MAX; i++) {
      await rememberBarcode(t.db, {
        itemId: item.id,
        text: `BX-4417-${1000 + i}`,
        source: "typed",
      });
    }
    const error = await rememberBarcode(t.db, {
      itemId: item.id,
      text: "BX-4417-9999",
      source: "typed",
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      "Heat-set insert M3×5×4 already has 20 barcodes. Remove one before adding another.",
    );
    const repeat = await rememberBarcode(t.db, {
      itemId: item.id,
      text: "bx-4417-1000",
      source: "scan",
    });
    expect(repeat.added).toBe(false);
    expect(await listBarcodes(t.db, item.id)).toHaveLength(20);
  });

  it("holds the limit when calls arrive at once", async () => {
    const item = await insert("Heat-set insert");
    for (let i = 0; i < ITEM_BARCODES_MAX - 1; i++) {
      await rememberBarcode(t.db, {
        itemId: item.id,
        text: `BX-4417-${2000 + i}`,
        source: "typed",
      });
    }
    // The pool's connections are open first, so the calls really overlap on a server (the row lock is what holds the limit).
    await warmPool(t.db);
    const results = await Promise.allSettled(
      ["7001", "7002", "7003"].map((tail) =>
        rememberBarcode(t.db, {
          itemId: item.id,
          text: `BX-4417-${tail}`,
          source: "api",
        }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const refused of results.filter((r) => r.status === "rejected")) {
      expect((refused as PromiseRejectedResult).reason).toBeInstanceOf(
        ConflictError,
      );
    }
    expect(await listBarcodes(t.db, item.id)).toHaveLength(20);
  });

  it("holds the same barcode once when two calls arrive at once", async () => {
    const item = await insert("Heat-set insert");
    const results = await Promise.all([
      rememberBarcode(t.db, { itemId: item.id, text: EAN13, source: "scan" }),
      rememberBarcode(t.db, { itemId: item.id, text: EAN13, source: "scan" }),
    ]);
    expect(results.map((r) => r.added).sort()).toEqual([false, true]);
    expect(await listBarcodes(t.db, item.id)).toHaveLength(1);
  });

  it("accepts a text that is another item's store code, and both items then carry it", async () => {
    const store = await insert("Heat-set insert", "M2×3.5×4");
    await t.db.insert(supplierLinks).values({
      itemId: store.id,
      url: "https://bindex.example.com/p",
      productCode: "BX-4417-M3",
      isPrimary: true,
    });
    const other = await insert("Brass nut");
    const { added } = await rememberBarcode(t.db, {
      itemId: other.id,
      text: "BX-4417-M3",
      source: "typed",
    });
    expect(added).toBe(true);
    // Not copied into the table for the item that has it as a store code.
    expect(
      await t.db
        .select()
        .from(itemBarcodes)
        .where(eq(itemBarcodes.itemId, store.id)),
    ).toEqual([]);
    expect((await itemsCarryingKey(t.db, "BX-4417-M3")).sort()).toEqual(
      [other.id].sort(),
    );
  });

  it("works inside a transaction the caller holds", async () => {
    const item = await insert("Heat-set insert");
    await t.db.transaction(async (tx) => {
      await rememberBarcode(tx, {
        itemId: item.id,
        text: EAN13,
        source: "scan",
      });
    });
    expect(await listBarcodes(t.db, item.id)).toHaveLength(1);
  });
});

describe("listBarcodes and barcodesOf", () => {
  it("lists oldest first and names the other live items that carry the same key", async () => {
    const a = await insert("Hex nut", "M3");
    const b = await insert("Hex nut", "M4");
    const gone = await insert("Hex nut", "M5");
    const own = await insert("Heat-set insert");
    await allocateCode(t.db, { itemId: b.id }, () => "7K2Q9X");
    await rememberBarcode(t.db, {
      itemId: a.id,
      text: "BX-4417-0001",
      source: "typed",
    });
    await rememberBarcode(t.db, {
      itemId: a.id,
      text: EAN13_B,
      source: "scan",
    });
    await rememberBarcode(t.db, {
      itemId: b.id,
      text: EAN13_B,
      source: "scan",
    });
    await rememberBarcode(t.db, {
      itemId: gone.id,
      text: EAN13_B,
      source: "scan",
    });
    await rememberBarcode(t.db, {
      itemId: own.id,
      text: EAN13,
      source: "scan",
    });
    await archive(gone.id);

    const list = await listBarcodes(t.db, a.id);
    expect(list.map((x) => x.text)).toEqual(["BX-4417-0001", EAN13_B]);
    expect(list[0]?.alsoOn).toEqual([]);
    expect(list[1]?.alsoOn).toEqual([
      { id: b.id, code: "7K2Q9X", name: "Hex nut", spec: "M4" },
    ]);
    expect(list[1]?.gtin).toBe(true);
    expect(list[0]?.gtin).toBe(false);
  });

  it("refuses a missing item", async () => {
    await expect(
      listBarcodes(t.db, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("barcodesOf gives every item an array, oldest first, with alsoOn left empty", async () => {
    const a = await insert("Hex nut", "M3");
    const b = await insert("Hex nut", "M4");
    await rememberBarcode(t.db, {
      itemId: a.id,
      text: "BX-4417-0001",
      source: "typed",
    });
    await rememberBarcode(t.db, {
      itemId: a.id,
      text: EAN13_B,
      source: "scan",
    });
    const map = await barcodesOf(t.db, [a.id, b.id]);
    expect(map.get(a.id)?.map((x) => x.text)).toEqual([
      "BX-4417-0001",
      EAN13_B,
    ]);
    expect(map.get(b.id)).toEqual([]);
    expect(map.get(a.id)?.[0]?.alsoOn).toEqual([]);
    expect((await barcodesOf(t.db, [])).size).toBe(0);
  });
});

describe("forgetBarcode", () => {
  it("removes it and returns what it was, so an Undo can put it back", async () => {
    const item = await insert("Heat-set insert");
    const { barcode } = await rememberBarcode(t.db, {
      itemId: item.id,
      text: EAN13,
      source: "typed",
    });
    const removed = await forgetBarcode(t.db, {
      itemId: item.id,
      barcodeId: barcode.id,
    });
    expect(removed).toMatchObject({
      id: barcode.id,
      text: EAN13,
      source: "typed",
    });
    expect(await listBarcodes(t.db, item.id)).toEqual([]);
    const back = await rememberBarcode(t.db, {
      itemId: item.id,
      text: removed.text,
      source: removed.source,
    });
    expect(back.added).toBe(true);
  });

  it("says so when it is gone, or belongs to another item", async () => {
    const item = await insert("Heat-set insert");
    const other = await insert("Hex nut");
    const { barcode } = await rememberBarcode(t.db, {
      itemId: other.id,
      text: EAN13,
      source: "typed",
    });
    for (const barcodeId of [
      barcode.id,
      "00000000-0000-4000-8000-000000000000",
      "not-an-id",
    ]) {
      const error = await forgetBarcode(t.db, {
        itemId: item.id,
        barcodeId,
      }).catch((e) => e);
      expect(error).toBeInstanceOf(NotFoundError);
      expect((error as Error).message).toBe(
        "That barcode is no longer on this item.",
      );
    }
    expect(await listBarcodes(t.db, other.id)).toHaveLength(1);
  });

  it("is allowed on an archived item", async () => {
    const item = await insert("Heat-set insert");
    const { barcode } = await rememberBarcode(t.db, {
      itemId: item.id,
      text: EAN13,
      source: "typed",
    });
    await archive(item.id);
    await forgetBarcode(t.db, { itemId: item.id, barcodeId: barcode.id });
    expect(await listBarcodes(t.db, item.id)).toEqual([]);
  });
});

describe("itemsCarryingKey", () => {
  it("lists the live items that carry the key and leaves archived items out", async () => {
    const a = await insert("Hex nut", "M3");
    const b = await insert("Hex nut", "M4");
    const gone = await insert("Hex nut", "M5");
    for (const item of [a, b, gone]) {
      await rememberBarcode(t.db, {
        itemId: item.id,
        text: EAN13_B,
        source: "scan",
      });
    }
    await archive(gone.id);
    expect((await itemsCarryingKey(t.db, "05012345678917")).sort()).toEqual(
      [a.id, b.id].sort(),
    );
    expect(await itemsCarryingKey(t.db, "05012345678924")).toEqual([]);
  });
});

describe("itemsWithBarcodeInPhotos", () => {
  let counter = 0;
  async function photo(
    itemId: string | null,
    decoded: { format: string; text: string }[],
    extra: Partial<typeof photos.$inferInsert> = {},
  ) {
    counter += 1;
    const [row] = await t.db
      .insert(photos)
      .values({
        sha256: `bc-photo-${counter}-${Math.random()}`,
        storageKey: `x/${counter}/full.jpg`,
        thumbKey: `x/${counter}/thumb.webp`,
        mime: "image/jpeg",
        width: 10,
        height: 10,
        bytes: 1,
        kind: "item",
        itemId,
        decoded,
        ...extra,
      })
      .returning();
    if (!row) throw new Error("no photo");
    return row;
  }

  it("finds an item whose photo shows the camera's form of the printed barcode", async () => {
    const item = await insert("Socket cap screw", "M3×8");
    await photo(item.id, [{ format: "EAN13", text: UPCA_CAMERA }]);
    const other = await insert("Hex nut");
    await photo(other.id, [{ format: "EAN13", text: EAN13 }]);
    expect(await itemsWithBarcodeInPhotos(t.db, "00012345678905")).toEqual([
      item.id,
    ]);
  });

  it("leaves out an archived item, a photo on a draft and an item that carries the key", async () => {
    const archived = await insert("Archived");
    const carrier = await insert("Carrier");
    const live = await insert("Live");
    await photo(archived.id, [{ format: "EAN13", text: EAN13 }]);
    await photo(carrier.id, [{ format: "EAN13", text: EAN13 }]);
    await photo(live.id, [{ format: "EAN13", text: EAN13 }]);
    await photo(null, [{ format: "EAN13", text: EAN13 }]);
    await archive(archived.id);
    await rememberBarcode(t.db, {
      itemId: carrier.id,
      text: EAN13,
      source: "scan",
    });
    expect(await itemsWithBarcodeInPhotos(t.db, EAN13_KEY)).toEqual([live.id]);
  });

  it("honours exceptItemIds and the limit, newest photo first, one row per item", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) {
      const item = await insert(`Item ${i}`);
      ids.push(item.id);
      await photo(item.id, [{ format: "EAN13", text: EAN13 }], {
        createdAt: new Date(Date.UTC(2026, 0, 1 + i)),
      });
    }
    // A second, older photo of the first item must not repeat it.
    await photo(ids[0] as string, [{ format: "EAN13", text: EAN13 }], {
      createdAt: new Date(Date.UTC(2025, 0, 1)),
    });
    const first = await itemsWithBarcodeInPhotos(t.db, EAN13_KEY);
    expect(first).toEqual([ids[6], ids[5], ids[4], ids[3], ids[2]]);
    const three = await itemsWithBarcodeInPhotos(t.db, EAN13_KEY, { limit: 3 });
    expect(three).toEqual([ids[6], ids[5], ids[4]]);
    const except = await itemsWithBarcodeInPhotos(t.db, EAN13_KEY, {
      exceptItemIds: [ids[6] as string],
    });
    expect(except).toEqual([ids[5], ids[4], ids[3], ids[2], ids[1]]);
  });

  it("ignores photos with no decoded codes and codes that are not that barcode", async () => {
    const item = await insert("Plain");
    await photo(item.id, []);
    await photo(item.id, [
      { format: "QRCode", text: "https://shop.example.com/p/1" },
      { format: "EAN13", text: EAN13_B },
    ]);
    expect(await itemsWithBarcodeInPhotos(t.db, EAN13_KEY)).toEqual([]);
  });
});
