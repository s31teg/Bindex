import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeItem } from "../../../test/helpers/factories";
import { supplierLinks } from "../db/schema";
import { NotFoundError, ValidationError } from "../errors";
import { setSetting } from "./settings";
import {
  addSupplierLink,
  listSupplierLinks,
  removeSupplierLink,
  setPrimarySupplierLink,
  updateSupplierLink,
} from "./suppliers";

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

const primaries = async (itemId: string) =>
  (await listSupplierLinks(t.db, itemId)).filter((l) => l.isPrimary);

describe("addSupplierLink", () => {
  it("makes the first link primary and later ones not", async () => {
    const item = await makeItem(t.db);
    const a = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
    });
    const b = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/b",
    });
    expect(a.isPrimary).toBe(true);
    expect(b.isPrimary).toBe(false);
    expect((await listSupplierLinks(t.db, item.id)).map((l) => l.id)).toEqual([
      a.id,
      b.id,
    ]);
  });

  it("names the supplier after the address when none is given", async () => {
    const item = await makeItem(t.db);
    const own = await addSupplierLink(t.db, item.id, {
      url: "https://store.bambulab.com/products/pla?utm_source=x",
    });
    const regional = await addSupplierLink(t.db, item.id, {
      url: "https://uk.store.bambulab.com/products/pla",
    });
    const other = await addSupplierLink(t.db, item.id, {
      url: "https://www.shop.example.net/catalog/neodymium-6x3",
    });
    const lookalike = await addSupplierLink(t.db, item.id, {
      url: "https://store.bambulab.com.evil.example.net/products/pla",
    });
    expect(own.supplier).toBe("Bambu Lab");
    expect(regional.supplier).toBe("Bambu Lab");
    expect(other.supplier).toBe("shop.example.net");
    expect(lookalike.supplier).toBe("store.bambulab.com.evil.example.net");
    // A name given by the caller always wins.
    const named = await addSupplierLink(t.db, item.id, {
      url: "https://shop.example.net/x",
      supplier: "My shop",
    });
    expect(named.supplier).toBe("My shop");
  });

  it("follows the configured store host", async () => {
    await setSetting(t.db, "storeHost", "store.example.com");
    const item = await makeItem(t.db);
    const mine = await addSupplierLink(t.db, item.id, {
      url: "https://store.example.com/products/pla",
    });
    const theirs = await addSupplierLink(t.db, item.id, {
      url: "https://store.bambulab.com/products/pla",
    });
    expect(mine.supplier).toBe("Bambu Lab");
    expect(theirs.supplier).toBe("store.bambulab.com");
  });

  it("demotes the old primary when another is added as primary", async () => {
    const item = await makeItem(t.db);
    const a = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
    });
    const b = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/b",
      isPrimary: true,
    });
    const links = await listSupplierLinks(t.db, item.id);
    expect(links.map((l) => [l.id, l.isPrimary])).toEqual([
      [b.id, true],
      [a.id, false],
    ]);
  });

  it("keeps exactly one primary under concurrent adds", async () => {
    const item = await makeItem(t.db);
    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        addSupplierLink(t.db, item.id, {
          url: `https://bindex.example.com/p${i}`,
          isPrimary: i % 2 === 0,
        }),
      ),
    );
    expect(await listSupplierLinks(t.db, item.id)).toHaveLength(6);
    expect(await primaries(item.id)).toHaveLength(1);
  });

  it("keeps primaries separate per item", async () => {
    const one = await makeItem(t.db);
    const two = await makeItem(t.db);
    await addSupplierLink(t.db, one.id, {
      url: "https://bindex.example.com/1",
    });
    await addSupplierLink(t.db, two.id, {
      url: "https://bindex.example.com/2",
    });
    expect(await primaries(one.id)).toHaveLength(1);
    expect(await primaries(two.id)).toHaveLength(1);
  });

  it("cleans the URL but keeps the variant id", async () => {
    const item = await makeItem(t.db);
    const link = await addSupplierLink(t.db, item.id, {
      url: "HTTPS://Shop.Example.com/products/nut?id=48123&utm_source=x&gclid=1#reviews",
    });
    expect(link.url).toBe("https://shop.example.com/products/nut?id=48123");
    expect(link.variantId).toBe("48123");
  });

  it("parses the product code and pack size from the name when not given", async () => {
    const item = await makeItem(t.db);
    const parsed = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
      productName: "Heat-Insert Nut (20PCS) - AB012",
    });
    expect(parsed).toMatchObject({ productCode: "AB012", packQty: 20 });
    const given = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/b",
      productName: "Heat-Insert Nut (20PCS) - AB012",
      productCode: "ZZ99",
      packQty: 50,
      variantId: "v1",
    });
    expect(given).toMatchObject({
      productCode: "ZZ99",
      packQty: 50,
      variantId: "v1",
    });
    const none = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/c",
      productName: "Plain name",
    });
    expect(none).toMatchObject({ productCode: null, packQty: null });
  });

  it("stores price, currency and image, and treats blanks as null", async () => {
    const item = await makeItem(t.db);
    const link = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
      supplier: "  Other Shop ",
      priceMinor: 1299,
      currency: "gbp",
      imageUrl: "https://bindex.example.com/i.png",
      productName: "  ",
    });
    expect(link).toMatchObject({
      supplier: "Other Shop",
      priceMinor: 1299,
      currency: "GBP",
      imageUrl: "https://bindex.example.com/i.png",
      productName: null,
    });
  });

  it("rejects bad input and unknown items", async () => {
    const item = await makeItem(t.db);
    for (const input of [
      { url: "ftp://bindex.example.com/a" },
      { url: "not a url" },
      { url: "" },
      { url: "https://bindex.example.com/a", packQty: 0 },
      { url: "https://bindex.example.com/a", currency: "pounds" },
      { url: "https://bindex.example.com/a", priceMinor: -1 },
    ]) {
      await expect(
        addSupplierLink(t.db, item.id, input),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(
      addSupplierLink(t.db, "00000000-0000-4000-8000-000000000000", {
        url: "https://bindex.example.com/a",
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await t.db.select().from(supplierLinks)).toHaveLength(0);
  });
});

describe("updateSupplierLink", () => {
  it("changes only the fields given and cleans a new URL", async () => {
    const item = await makeItem(t.db);
    const link = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
      priceMinor: 100,
      packQty: 10,
    });
    const updated = await updateSupplierLink(t.db, link.id, {
      url: "https://bindex.example.com/b?id=9&ref=x",
      priceMinor: null,
    });
    expect(updated).toMatchObject({
      url: "https://bindex.example.com/b?id=9",
      variantId: "9",
      priceMinor: null,
      packQty: 10,
      isPrimary: true,
    });
    await expect(
      updateSupplierLink(t.db, link.id, { url: "javascript:alert(1)" }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("fills an empty code and pack size from a new name, without overriding", async () => {
    const item = await makeItem(t.db);
    const link = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
    });
    const named = await updateSupplierLink(t.db, link.id, {
      productName: "Nut (10PCS) - AB012",
    });
    expect(named).toMatchObject({ productCode: "AB012", packQty: 10 });
    const renamed = await updateSupplierLink(t.db, link.id, {
      productName: "Nut (50PCS) - AB099",
    });
    expect(renamed).toMatchObject({ productCode: "AB012", packQty: 10 });
    const cleared = await updateSupplierLink(t.db, link.id, {
      productCode: null,
      productName: "Nut (50PCS) - AB099",
    });
    expect(cleared.productCode).toBeNull();
  });

  it("makes another link primary and demotes the old one", async () => {
    const item = await makeItem(t.db);
    const a = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
    });
    const b = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/b",
    });
    const promoted = await setPrimarySupplierLink(t.db, b.id);
    expect(promoted.isPrimary).toBe(true);
    const links = await listSupplierLinks(t.db, item.id);
    expect(links.map((l) => [l.id, l.isPrimary])).toEqual([
      [b.id, true],
      [a.id, false],
    ]);
    // Idempotent.
    await setPrimarySupplierLink(t.db, b.id);
    expect(await primaries(item.id)).toHaveLength(1);
  });

  it("rolls the demotion back when the caller's transaction fails", async () => {
    const item = await makeItem(t.db);
    const a = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
    });
    const b = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/b",
    });
    await expect(
      t.db.transaction(async (tx) => {
        await setPrimarySupplierLink(tx, b.id);
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    const [only] = await primaries(item.id);
    expect(only?.id).toBe(a.id);
    expect(await primaries(item.id)).toHaveLength(1);
  });

  it("refuses to un-primary the only primary and unknown links", async () => {
    const item = await makeItem(t.db);
    const a = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
    });
    await expect(
      updateSupplierLink(t.db, a.id, { isPrimary: false }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      updateSupplierLink(t.db, "00000000-0000-4000-8000-000000000000", {
        supplier: "x",
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("removeSupplierLink", () => {
  it("removes a non-primary link without touching the primary", async () => {
    const item = await makeItem(t.db);
    const a = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
    });
    const b = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/b",
    });
    await removeSupplierLink(t.db, b.id);
    const links = await listSupplierLinks(t.db, item.id);
    expect(links.map((l) => [l.id, l.isPrimary])).toEqual([[a.id, true]]);
  });

  it("promotes the oldest remaining link when the primary is removed", async () => {
    const item = await makeItem(t.db);
    const a = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
    });
    const b = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/b",
    });
    await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/c",
    });
    await removeSupplierLink(t.db, a.id);
    const links = await listSupplierLinks(t.db, item.id);
    expect(links).toHaveLength(2);
    expect(links[0]?.id).toBe(b.id);
    expect(links[0]?.isPrimary).toBe(true);
    expect(await primaries(item.id)).toHaveLength(1);
  });

  it("removing the last link leaves none; the next one becomes primary", async () => {
    const item = await makeItem(t.db);
    const a = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/a",
    });
    await removeSupplierLink(t.db, a.id);
    expect(await listSupplierLinks(t.db, item.id)).toEqual([]);
    const next = await addSupplierLink(t.db, item.id, {
      url: "https://bindex.example.com/b",
    });
    expect(next.isPrimary).toBe(true);
    await expect(removeSupplierLink(t.db, a.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("is scoped to the item: other items keep their links", async () => {
    const one = await makeItem(t.db);
    const two = await makeItem(t.db);
    const a = await addSupplierLink(t.db, one.id, {
      url: "https://bindex.example.com/a",
    });
    await addSupplierLink(t.db, two.id, {
      url: "https://bindex.example.com/b",
    });
    await removeSupplierLink(t.db, a.id);
    const rows = await t.db
      .select()
      .from(supplierLinks)
      .where(eq(supplierLinks.itemId, two.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.isPrimary).toBe(true);
  });
});

// --- Repairs ---------------------------------------------------------------------------

describe("link order is deterministic", () => {
  it("keeps insertion order for links added in one transaction", async () => {
    for (let round = 0; round < 5; round++) {
      const item = await makeItem(t.db);
      const added = await t.db.transaction(async (tx) => {
        const rows = [];
        for (const name of ["a", "b", "c", "d", "e"]) {
          rows.push(
            await addSupplierLink(tx, item.id, {
              url: `https://bindex.example.com/${name}`,
            }),
          );
        }
        return rows;
      });
      expect((await listSupplierLinks(t.db, item.id)).map((l) => l.id)).toEqual(
        added.map((l) => l.id),
      );
      // Removing the primary promotes the next-oldest every time.
      await removeSupplierLink(t.db, added[0]?.id as string);
      const links = await listSupplierLinks(t.db, item.id);
      expect(links[0]?.id).toBe(added[1]?.id);
      expect(links[0]?.isPrimary).toBe(true);
      expect(links.map((l) => l.id)).toEqual(added.slice(1).map((l) => l.id));
    }
  });
});

describe("imageUrl", () => {
  const base = { url: "https://bindex.example.com/p" };

  it("accepts an http(s) address and cleans it like the link URL", async () => {
    const item = await makeItem(t.db);
    const link = await addSupplierLink(t.db, item.id, {
      ...base,
      imageUrl: " https://bindex.example.com/i.png?utm_source=x&w=100 ",
    });
    expect(link.imageUrl).toBe("https://bindex.example.com/i.png?w=100");
    const cleared = await updateSupplierLink(t.db, link.id, { imageUrl: "" });
    expect(cleared.imageUrl).toBeNull();
  });

  it("rejects other schemes and non-URLs, on add and on update", async () => {
    const item = await makeItem(t.db);
    for (const imageUrl of [
      "javascript:alert(1)",
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      "file:///etc/passwd",
      "not a url",
      "//bindex.example.com/i.png",
    ]) {
      await expect(
        addSupplierLink(t.db, item.id, { ...base, imageUrl }),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    const link = await addSupplierLink(t.db, item.id, base);
    await expect(
      updateSupplierLink(t.db, link.id, { imageUrl: "javascript:alert(1)" }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect((await listSupplierLinks(t.db, item.id))[0]?.imageUrl).toBeNull();
  });
});

describe("ids that are not UUIDs", () => {
  it("answers not found", async () => {
    await expect(listSupplierLinks(t.db, "zzz")).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      addSupplierLink(t.db, "zzz", { url: "https://bindex.example.com/p" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      updateSupplierLink(t.db, "zzz", { supplier: "x" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(removeSupplierLink(t.db, "zzz")).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(setPrimarySupplierLink(t.db, "zzz")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});
