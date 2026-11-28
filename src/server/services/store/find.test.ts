import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { storeProducts } from "../../db/schema";
import { ValidationError } from "../../errors";
import { setSetting } from "../settings";
import type { StoreDeps } from "./client";
import { findStoreProduct, looksLikeAddress, readTypedText } from "./find";
import { refreshStoreProducts, resetStoreIndexState } from "./products";

const fixture = (name: string) =>
  readFileSync(
    new URL(`../../../../test/fixtures/store/${name}`, import.meta.url),
    "utf8",
  );

const t = setupTestDb();

function fakeStore(routes: Record<string, string>) {
  const requested: string[] = [];
  const deps: StoreDeps = {
    fetch: async (input) => {
      requested.push(input);
      const body = routes[input];
      return new Response(body ?? "", {
        status: body === undefined ? 404 : 200,
        headers: { "content-type": "text/html" },
      });
    },
  };
  return { deps, requested };
}

const ROUND =
  "https://uk.store.example.com/products/round-threaded-brass-heat-insert-nut";
const SITEMAPS = {
  "https://store.example.com/sitemap.xml": fixture("sitemap-index.xml"),
  "https://uk.store.example.com/sitemap_products_1.xml": fixture(
    "sitemap-products.xml",
  ),
};
const PAGES = { [ROUND]: fixture("prefixed-variants.html") };
const LINE = "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012";

beforeEach(async () => {
  await resetData(t.db);
  resetStoreIndexState();
  await setSetting(t.db, "storeHost", "store.example.com");
});

describe("looksLikeAddress", () => {
  it.each([
    "https://uk.store.example.com/products/x",
    "http://uk.store.example.com/products/x",
    "ftp://shop.example.org/x",
    "uk.store.example.com/products/x",
    " https://shop.example.net/a ",
  ])("%j is an address", (text) => {
    expect(looksLikeAddress(text)).toBe(true);
  });
  it.each([
    "AB012",
    "b-ab012",
    LINE,
    "heat-set insert M3x5x4",
    "Heat insert",
    "M3x5.5",
  ])("%j is not", (text) => {
    expect(looksLikeAddress(text)).toBe(false);
  });
});

describe("readTypedText", () => {
  it("takes a lone code's name and size from the draft, in canonical form", () => {
    expect(
      readTypedText("b-ab012", { name: "Heat-set insert", spec: "M3×5×4" }),
    ).toEqual({
      productCodes: ["AB012"],
      productName: "Heat-set insert M3×5×4",
      spec: "M3×5×4",
      packQty: null,
    });
    expect(readTypedText("AB012", {}).productName).toBeNull();
  });

  it("reads a printed line as the name, with its code, size and pack size", () => {
    expect(readTypedText(LINE, { name: "Something else", spec: "M2" })).toEqual(
      {
        productCodes: ["AB012"],
        productName: LINE,
        spec: "M3x5x4",
        packQty: 20,
      },
    );
  });

  it("reads a plain name, and falls back to the draft's size and pack size", () => {
    expect(
      readTypedText("heat-set insert", { spec: "M3×5×4", packQty: 20 }),
    ).toEqual({
      productCodes: [],
      productName: "heat-set insert",
      spec: "M3×5×4",
      packQty: 20,
    });
    expect(readTypedText("heat-set insert M3x5x4", { spec: "M2" }).spec).toBe(
      "M3x5x4",
    );
  });
});

describe("findStoreProduct", () => {
  it("looks an address on the store up as a pasted link", async () => {
    const store = fakeStore({
      [`${ROUND}?id=41000000000004`]: fixture("prefixed-variants.html"),
    });
    const result = await findStoreProduct(
      t.db,
      `${ROUND}?id=41000000000004&utm_source=x`,
      {},
      store.deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "AB012" },
    });
    expect(store.requested).toEqual([`${ROUND}?id=41000000000004`]);
  });

  it("refuses an address off the store without a request", async () => {
    const store = fakeStore(PAGES);
    await expect(
      findStoreProduct(t.db, "https://shop.example.net/item", {}, store.deps),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(store.requested).toEqual([]);
  });

  it.each([
    "AB012",
    "B-AB012",
    "b-ab012",
  ])("matches the code %s using the draft's name and size to find the page", async (text) => {
    const store = fakeStore({ ...SITEMAPS, ...PAGES });
    const result = await findStoreProduct(
      t.db,
      text,
      { name: "Heat-set insert", spec: "M3×5×4" },
      store.deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: {
        productCode: "AB012",
        variantId: "41000000000004",
        packQty: 20,
      },
    });
  });

  it("matches a printed product line", async () => {
    const result = await findStoreProduct(
      t.db,
      LINE,
      {},
      fakeStore({ ...SITEMAPS, ...PAGES }).deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "AB012" },
    });
  });

  it("matches a plain name by its size", async () => {
    const result = await findStoreProduct(
      t.db,
      "Round Threaded Brass Heat-Insert Nut M3x5x4",
      {},
      fakeStore({ ...SITEMAPS, ...PAGES }).deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "AB012" },
    });
  });

  it("offers the variants for a name that fits a page of several and gives no size", async () => {
    const result = await findStoreProduct(
      t.db,
      "Round Threaded Brass Heat-Insert Nut",
      {},
      fakeStore({ ...SITEMAPS, ...PAGES }).deps,
    );
    expect(result.status).toBe("choose");
  });

  it("takes the size from the draft when the text has none", async () => {
    const result = await findStoreProduct(
      t.db,
      "Round Threaded Brass Heat-Insert Nut",
      { spec: "M4×6×6" },
      fakeStore({ ...SITEMAPS, ...PAGES }).deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "AB016" },
    });
  });

  it("answers that a name is needed, without a request, for a code with an empty draft", async () => {
    const store = fakeStore({ ...SITEMAPS, ...PAGES });
    const result = await findStoreProduct(t.db, "AB012", {}, store.deps);
    expect(result).toEqual({ status: "none", reason: "name_needed" });
    expect(store.requested).toEqual([]);
    expect(
      await findStoreProduct(t.db, "AB012", { name: "  " }, store.deps),
    ).toEqual({ status: "none", reason: "name_needed" });
  });

  it("finds a code alone when the index already knows a page that carries it", async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAPS).deps);
    await t.db
      .update(storeProducts)
      .set({ productCode: "AB012" })
      .where(eq(storeProducts.handle, "round-threaded-brass-heat-insert-nut"));
    const result = await findStoreProduct(
      t.db,
      "b-ab012",
      {},
      fakeStore(PAGES).deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "AB012" },
    });
  });

  it("says the store is unreachable when nothing can be fetched", async () => {
    expect(
      await findStoreProduct(
        t.db,
        "AB012",
        { name: "Heat-set insert" },
        fakeStore({}).deps,
      ),
    ).toEqual({ status: "none", reason: "store_unreachable" });
  });

  it("says nothing fits for a name that resembles no product", async () => {
    expect(
      await findStoreProduct(
        t.db,
        "Quantum flux capacitor",
        {},
        fakeStore({ ...SITEMAPS }).deps,
      ),
    ).toEqual({ status: "none", reason: "no_candidates" });
  });
});
