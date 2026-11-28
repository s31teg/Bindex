import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { extractProductCode } from "@/lib/product-code";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { storeProducts } from "../../db/schema";
import { NotFoundError, UnavailableError, ValidationError } from "../../errors";
import { setSetting } from "../settings";
import { bambuAdapter } from "./adapter";
import type { StoreDeps } from "./client";
import { DEFAULT_STORE_HOST } from "./config";
import { getStoreHost } from "./host";
import { lookUpProductUrl } from "./lookup";
import {
  findStoreCandidates,
  INDEX_MAX_AGE_MS,
  parseSitemap,
  productEntries,
  REFRESH_RETRY_MS,
  refreshStoreProducts,
  resetStoreIndexState,
  resolveProduct,
  slugify,
} from "./products";
import { SafeFetchError } from "./safe-fetch";

const fixture = (name: string) =>
  readFileSync(
    new URL(`../../../../test/fixtures/store/${name}`, import.meta.url),
    "utf8",
  );

const t = setupTestDb();

type Route = string | { status: number; body?: string };

/** A transport that answers from a table keyed by URL, and records what was asked. */
function fakeStore(routes: Record<string, Route>, clock?: { now: Date }) {
  const requested: string[] = [];
  const deps: StoreDeps = {
    fetch: async (input) => {
      requested.push(input);
      const route = routes[input] ?? { status: 404, body: "" };
      const { status, body } =
        typeof route === "string" ? { status: 200, body: route } : route;
      return new Response(body ?? "", {
        status,
        headers: { "content-type": "text/html" },
      });
    },
    now: () => clock?.now ?? new Date(),
  };
  return { deps, requested };
}

const SITEMAP_ROUTES = {
  "https://store.example.com/sitemap.xml": fixture("sitemap-index.xml"),
  "https://uk.store.example.com/sitemap_products_1.xml": fixture(
    "sitemap-products.xml",
  ),
};

beforeEach(async () => {
  await resetData(t.db);
  resetStoreIndexState();
  await setSetting(t.db, "storeHost", "store.example.com");
});

describe("storeHost setting", () => {
  it("defaults to the Bambu Lab store", async () => {
    await resetData(t.db);
    expect(DEFAULT_STORE_HOST).toBe("store.bambulab.com");
    expect(await getStoreHost(t.db)).toBe("store.bambulab.com");
  });

  it("stores a lower-cased host and refuses anything that is not a bare host name", async () => {
    expect(await setSetting(t.db, "storeHost", " Store.Example.COM ")).toBe(
      "store.example.com",
    );
    for (const bad of [
      "https://store.example.com",
      "store.example.com:8443",
      "192.0.2.10",
      "localhost",
      "a b.example.com",
      "user@store.example.com",
      "store.example.com/x",
      "",
    ]) {
      await expect(setSetting(t.db, "storeHost", bad)).rejects.toBeInstanceOf(
        ValidationError,
      );
    }
    expect(await getStoreHost(t.db)).toBe("store.example.com");
  });
});

describe("parseSitemap and productEntries", () => {
  it("tells an index from a URL set and reads plain and CDATA locations", () => {
    const index = parseSitemap(fixture("sitemap-index.xml"));
    expect(index.kind).toBe("index");
    expect(index.locs).toHaveLength(3);
    const urls = parseSitemap(fixture("sitemap-products.xml"));
    expect(urls.kind).toBe("urlset");
    expect(urls.locs).toContain(
      "https://uk.store.example.com/products/round-magnet",
    );
  });

  it("decodes XML entities in a location", () => {
    expect(
      parseSitemap(
        "<urlset><url><loc>https://a.example/p?x=1&amp;y=2</loc></url></urlset>",
      ).locs,
    ).toEqual(["https://a.example/p?x=1&y=2"]);
  });

  it("reads CDATA, odd case and whitespace around a location", () => {
    expect(
      parseSitemap(
        "<urlset><URL><LOC>  <![CDATA[https://a.example/a]]>  </LOC></URL><url><loc>\n https://a.example/b \n</loc></url></urlset>",
      ).locs,
    ).toEqual(["https://a.example/a", "https://a.example/b"]);
  });

  it("skips an unclosed or over-long location and carries on with the next", () => {
    const long = "x".repeat(2500);
    const xml = `<urlset><loc>https://a.example/lost<loc>https://a.example/kept</loc><loc>${long}</loc><loc>https://a.example/last</loc></urlset>`;
    expect(parseSitemap(xml).locs).toEqual([
      "https://a.example/kept",
      "https://a.example/last",
    ]);
  });

  it("parses a <loc> followed by a megabyte of spaces in well under a second (no catastrophic backtracking)", () => {
    const pad = " ".repeat(1_000_000);
    for (const xml of [
      `<urlset><loc>${pad}`,
      `<urlset><loc>${pad}</loc></urlset>`,
      `<urlset><loc>https://a.example/p${pad}`,
      `<urlset>${"<loc>".repeat(100_000)}`,
      `<urlset><loc><![CDATA[${pad}`,
    ]) {
      const began = performance.now();
      const result = parseSitemap(xml);
      // Linear time is a few milliseconds; backtracking would take minutes.
      // The limit is generous so a busy CI runner does not fail it.
      expect(performance.now() - began).toBeLessThan(1000);
      expect(result.locs.length).toBeLessThanOrEqual(1);
    }
  });

  it("keeps one entry per handle and drops everything that is not a clean product page on the store", () => {
    const store = (host: string) => host.endsWith("store.example.com");
    const entries = productEntries(
      parseSitemap(fixture("sitemap-products.xml")).locs,
      bambuAdapter,
      store,
    );
    const handles = entries.map((e) => e.handle);
    expect(handles).toEqual([
      "round-threaded-brass-heat-insert-nut",
      "brass-knurled-heat-insert-nut",
      "m3-socket-head-cap-machine-screws-shcs",
      "m3-button-head-cap-machine-screws-bhcs",
      "hex-nut",
      "compression-spring",
      "plastic-deep-groove-ball-bearings",
      "round-magnet",
    ]);
    expect(entries.find((e) => e.handle === "hex-nut")?.url).toBe(
      "https://uk.store.example.com/products/hex-nut",
    );
    expect(
      entries.find((e) => e.handle === "plastic-deep-groove-ball-bearings")
        ?.url,
    ).not.toContain("utm_");
    expect(entries.every((e) => e.host === "uk.store.example.com")).toBe(true);
  });
});

describe("refreshStoreProducts", () => {
  it("fetches the index and the product sitemap, and upserts one row per product", async () => {
    const store = fakeStore(SITEMAP_ROUTES);
    const result = await refreshStoreProducts(t.db, store.deps);
    expect(result).toEqual({ refreshed: true, count: 8 });
    expect(store.requested).toEqual(Object.keys(SITEMAP_ROUTES));
    const rows = await t.db.select().from(storeProducts);
    expect(rows).toHaveLength(8);
    expect(rows.find((r) => r.handle === "hex-nut")).toMatchObject({
      url: "https://uk.store.example.com/products/hex-nut",
      host: "uk.store.example.com",
    });
  });

  it("also reads a store whose sitemap.xml is itself the list of products", async () => {
    const store = fakeStore({
      "https://store.example.com/sitemap.xml": fixture("sitemap-products.xml"),
    });
    expect((await refreshStoreProducts(t.db, store.deps)).count).toBe(8);
    expect(store.requested).toHaveLength(1);
  });

  it("does not fetch again within seven days, but does after", async () => {
    const clock = { now: new Date("2026-03-01T10:00:00Z") };
    const store = fakeStore(SITEMAP_ROUTES, clock);
    await refreshStoreProducts(t.db, store.deps);
    expect(store.requested).toHaveLength(2);

    clock.now = new Date(clock.now.getTime() + INDEX_MAX_AGE_MS - 60_000);
    expect(await refreshStoreProducts(t.db, store.deps)).toEqual({
      refreshed: false,
      count: 8,
      skipped: "fresh",
    });
    expect(store.requested).toHaveLength(2);

    clock.now = new Date(clock.now.getTime() + 120_000);
    expect((await refreshStoreProducts(t.db, store.deps)).refreshed).toBe(true);
    expect(store.requested).toHaveLength(4);
  });

  it("fetches again when forced, and updates fetched_at on existing rows", async () => {
    const clock = { now: new Date("2026-03-01T10:00:00Z") };
    const store = fakeStore(SITEMAP_ROUTES, clock);
    await refreshStoreProducts(t.db, store.deps);
    clock.now = new Date("2026-03-02T10:00:00Z");
    expect(
      (await refreshStoreProducts(t.db, { ...store.deps, force: true }))
        .refreshed,
    ).toBe(true);
    const [row] = await t.db
      .select()
      .from(storeProducts)
      .where(eq(storeProducts.handle, "hex-nut"));
    expect(row?.fetchedAt.toISOString()).toBe("2026-03-02T10:00:00.000Z");
    expect(await t.db.select().from(storeProducts)).toHaveLength(8);
  });

  it("shares one fetch between concurrent callers", async () => {
    const store = fakeStore(SITEMAP_ROUTES);
    await Promise.all([
      refreshStoreProducts(t.db, store.deps),
      refreshStoreProducts(t.db, store.deps),
    ]);
    expect(store.requested).toHaveLength(2);
  });

  it("fails clearly, keeps the old index, and backs off for five minutes", async () => {
    const clock = { now: new Date("2026-03-01T10:00:00Z") };
    const good = fakeStore(SITEMAP_ROUTES, clock);
    await refreshStoreProducts(t.db, good.deps);

    clock.now = new Date(clock.now.getTime() + INDEX_MAX_AGE_MS + 1000);
    const down = fakeStore({}, clock);
    await expect(refreshStoreProducts(t.db, down.deps)).rejects.toBeInstanceOf(
      UnavailableError,
    );
    expect(await t.db.select().from(storeProducts)).toHaveLength(8);

    expect(await refreshStoreProducts(t.db, down.deps)).toMatchObject({
      refreshed: false,
      skipped: "recent_failure",
    });
    expect(down.requested).toHaveLength(1);

    clock.now = new Date(clock.now.getTime() + REFRESH_RETRY_MS + 1);
    await expect(refreshStoreProducts(t.db, down.deps)).rejects.toBeInstanceOf(
      UnavailableError,
    );
    expect(down.requested).toHaveLength(2);
    await expect(
      refreshStoreProducts(t.db, { ...down.deps, force: true }),
    ).rejects.toBeInstanceOf(UnavailableError);
    expect(down.requested).toHaveLength(3);
  });

  it("refuses a sitemap that lists nothing instead of treating the index as empty", async () => {
    const store = fakeStore({
      "https://store.example.com/sitemap.xml": "<urlset></urlset>",
    });
    await expect(refreshStoreProducts(t.db, store.deps)).rejects.toThrow(
      /listed no products/,
    );
  });

  it("only talks to the store: a sitemap index pointing elsewhere is ignored", async () => {
    const store = fakeStore({
      "https://store.example.com/sitemap.xml": `<sitemapindex><sitemap><loc>https://evil.example.org/sitemap_products_1.xml</loc></sitemap></sitemapindex>`,
    });
    await expect(refreshStoreProducts(t.db, store.deps)).rejects.toThrow();
    expect(store.requested).toEqual(["https://store.example.com/sitemap.xml"]);
  });

  it("a sitemap that redirects off the allow-list is refused by the guard", async () => {
    const deps: StoreDeps = {
      fetch: async () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://evil.example.org/sitemap.xml" },
        }),
    };
    await expect(refreshStoreProducts(t.db, deps)).rejects.toBeInstanceOf(
      SafeFetchError,
    );
  });
});

describe("slugify", () => {
  it("writes a name the way a handle is written, without the pack size or the code", () => {
    expect(
      slugify("Round Threaded Brass Heat-Insert Nut (20PCS) - AB012", "AB012"),
    ).toBe("round-threaded-brass-heat-insert-nut");
    expect(slugify("M3×5×4 Brass Insert")).toBe("m3x5x4-brass-insert");
    expect(slugify("Café  Écrou")).toBe("cafe-ecrou");
    expect(slugify("  ")).toBe("");
  });
});

describe("findStoreCandidates", () => {
  beforeEach(async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAP_ROUTES).deps);
  });

  it("ranks handles by similarity to the slugified product name and returns at most three", async () => {
    const found = await findStoreCandidates(t.db, {
      productName:
        "Round Threaded Brass Heat-Insert Nut M3x5x4 (20PCS) - AB012",
    });
    expect(found.length).toBeLessThanOrEqual(3);
    expect(found[0]?.handle).toBe("round-threaded-brass-heat-insert-nut");
    expect(found[1]?.handle).toBe("brass-knurled-heat-insert-nut");
    for (let i = 1; i < found.length; i++) {
      expect(found[i - 1]?.score).toBeGreaterThanOrEqual(found[i]?.score ?? 0);
    }
  });

  it("still finds the product when the printed name carries size words the handle lacks", async () => {
    const found = await findStoreCandidates(t.db, {
      productName: "Heat-Insert Nut Brass M5x8x6 Round Threaded",
    });
    expect(found[0]?.handle).toBe("round-threaded-brass-heat-insert-nut");
  });

  it("finds a screw by name", async () => {
    const found = await findStoreCandidates(t.db, {
      productName: "M3 Socket Head Cap Machine Screws SHCS",
    });
    expect(found[0]?.handle).toBe("m3-socket-head-cap-machine-screws-shcs");
  });

  it("returns nothing for a name that resembles no product, and for no input", async () => {
    expect(
      await findStoreCandidates(t.db, {
        productName: "Quantum flux capacitor",
      }),
    ).toEqual([]);
    expect(await findStoreCandidates(t.db, {})).toEqual([]);
    expect(await findStoreCandidates(t.db, { productName: "   " })).toEqual([]);
  });

  it("ranks a page previously confirmed to carry the code first", async () => {
    await t.db
      .update(storeProducts)
      .set({ productCode: "AB012" })
      .where(eq(storeProducts.handle, "compression-spring"));
    const found = await findStoreCandidates(t.db, {
      productName: "Round Threaded Brass Heat-Insert Nut",
      productCode: "ab012",
    });
    expect(found[0]).toMatchObject({ handle: "compression-spring", score: 1 });
  });

  it("ignores rows from a different store", async () => {
    await t.db.insert(storeProducts).values({
      handle: "other-hex-nut",
      url: "https://shop.other.example.org/products/other-hex-nut",
      host: "shop.other.example.org",
    });
    const found = await findStoreCandidates(t.db, {
      productName: "other hex nut",
    });
    expect(found.map((f) => f.handle)).not.toContain("other-hex-nut");
  });
});

const MULTI = fixture("multi-variant.html");
const SINGLE = fixture("single-product.html");
const HOSTILE = fixture("hostile.html.txt");

describe("lookUpProductUrl", () => {
  const url = "https://uk.store.example.com/products/brass-heat-insert-nut";

  it("proposes the variant named by ?id=, dropping tracking parameters", async () => {
    const store = fakeStore({ [`${url}?id=41000000000002`]: MULTI });
    const result = await lookUpProductUrl(
      t.db,
      `${url}?id=41000000000002&utm_source=mw&ls=1#top`,
      store.deps,
    );
    expect(result).toEqual({
      status: "matched",
      proposal: {
        supplier: "Bambu Lab",
        productName: "M3x5x4 Brass Heat-Set Insert Nut (20PCS) - AB012",
        productCode: "AB012",
        variantId: "41000000000002",
        url: `${url}?id=41000000000002`,
        packQty: 20,
        priceMinor: 125,
        currency: "GBP",
        imageUrl: "https://cdn.example.net/images/insert-main.png",
        available: true,
      },
    });
    expect(store.requested).toEqual([`${url}?id=41000000000002`]);
  });

  it("looks an http:// address on the store up over https instead of failing", async () => {
    const store = fakeStore({ [`${url}?id=41000000000002`]: MULTI });
    const result = await lookUpProductUrl(
      t.db,
      `http://uk.store.example.com/products/brass-heat-insert-nut?id=41000000000002`,
      store.deps,
    );
    expect(result.status).toBe("matched");
    expect(store.requested).toEqual([`${url}?id=41000000000002`]);
    // Off the store it is still a ValidationError, and a port is not guessed at.
    await expect(
      lookUpProductUrl(t.db, "http://evil.example.org/products/x", store.deps),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      lookUpProductUrl(
        t.db,
        "http://uk.store.example.com:8080/products/x",
        store.deps,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("proposes a page's only variant", async () => {
    const single = "https://uk.store.example.com/products/socket-head-screws";
    const result = await lookUpProductUrl(
      t.db,
      single,
      fakeStore({ [single]: SINGLE }).deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: {
        variantId: "41000000000099",
        priceMinor: 249,
        currency: "EUR",
      },
    });
  });

  it("returns the variants for the owner to pick when several remain", async () => {
    const result = await lookUpProductUrl(
      t.db,
      url,
      fakeStore({ [url]: MULTI }).deps,
    );
    expect(result.status).toBe("choose");
    if (result.status !== "choose") return;
    expect(result.choices).toHaveLength(1);
    expect(result.choices[0]).toMatchObject({
      url,
      handle: "brass-heat-insert-nut",
      productName: "Brass Heat-Set Insert Nut",
    });
    // The "Add All To Cart" bundle is not offered.
    expect(result.choices[0]?.variants).toHaveLength(3);
  });

  it("returns the variants too when ?id= names nothing on the page", async () => {
    const result = await lookUpProductUrl(
      t.db,
      `${url}?id=999`,
      fakeStore({ [`${url}?id=999`]: MULTI }).deps,
    );
    expect(result.status).toBe("choose");
  });

  it("reports a page with no structured data, keeping the cleaned address", async () => {
    const plain = "https://uk.store.example.com/products/plain-page";
    const result = await lookUpProductUrl(
      t.db,
      `${plain}?utm_medium=x`,
      fakeStore({ [plain]: fixture("no-jsonld.html") }).deps,
    );
    expect(result).toEqual({ status: "none", reason: "no_data", url: plain });
  });

  it("copes with a hostile page: only store addresses survive", async () => {
    const page = "https://uk.store.example.com/products/hostile";
    const result = await lookUpProductUrl(
      t.db,
      page,
      fakeStore({ [page]: HOSTILE }).deps,
    );
    expect(result.status).toBe("choose");
    if (result.status !== "choose") return;
    expect(result.choices[0]?.url).toBe(page);
    for (const v of result.choices[0]?.variants ?? [])
      expect(v.url.startsWith("https://uk.store.example.com/")).toBe(true);
  });

  it("refuses an address outside the configured store before any request", async () => {
    const store = fakeStore({});
    for (const bad of [
      "https://evil.example.org/products/x",
      "https://store.example.com.evil.org/products/x",
    ]) {
      await expect(
        lookUpProductUrl(t.db, bad, store.deps),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(
      lookUpProductUrl(t.db, "not a url", store.deps),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      lookUpProductUrl(t.db, "ftp://uk.store.example.com/x", store.deps),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(store.requested).toEqual([]);
  });

  it("refuses a port and an IP literal even on the store's own host", async () => {
    const store = fakeStore({});
    for (const bad of [
      "https://uk.store.example.com:8443/products/x",
      "https://192.0.2.10/products/x",
    ]) {
      await expect(lookUpProductUrl(t.db, bad, store.deps)).rejects.toThrow();
    }
    expect(store.requested).toEqual([]);
  });

  it("follows the configured store host", async () => {
    await setSetting(t.db, "storeHost", "shop.example.net");
    const page = "https://shop.example.net/products/brass-heat-insert-nut";
    const result = await lookUpProductUrl(
      t.db,
      page,
      fakeStore({ [page]: MULTI }).deps,
    );
    // The page's own links are on store.example.com, which this configuration does not accept.
    expect(result.status).toBe("choose");
    await expect(
      lookUpProductUrl(t.db, url, fakeStore({}).deps),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("maps a 404 to NotFound and other failures to Unavailable", async () => {
    await expect(
      lookUpProductUrl(t.db, url, fakeStore({}).deps),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      lookUpProductUrl(t.db, url, fakeStore({ [url]: { status: 503 } }).deps),
    ).rejects.toBeInstanceOf(UnavailableError);
  });
});

describe("resolveProduct", () => {
  const productPages = (handles: string[]) =>
    Object.fromEntries(
      handles.map((h) => [`https://uk.store.example.com/products/${h}`, MULTI]),
    );

  it("fetches the index when it is empty, then returns the variant that carries the code", async () => {
    const store = fakeStore({
      ...SITEMAP_ROUTES,
      ...productPages([
        "round-threaded-brass-heat-insert-nut",
        "brass-knurled-heat-insert-nut",
        "hex-nut",
      ]),
    });
    const result = await resolveProduct(
      t.db,
      {
        productName: "Round Threaded Brass Heat-Insert Nut M3x5x4",
        productCode: "AB012",
      },
      store.deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: {
        productCode: "AB012",
        variantId: "41000000000002",
        packQty: 20,
        priceMinor: 125,
      },
    });
    // Two sitemap files and, since the first page carries the code, one page.
    expect(store.requested).toHaveLength(3);
    const [row] = await t.db
      .select()
      .from(storeProducts)
      .where(eq(storeProducts.handle, "round-threaded-brass-heat-insert-nut"));
    expect(row).toMatchObject({
      productCode: "AB012",
      title: "Brass Heat-Set Insert Nut",
    });
  });

  it("stops at the first page that carries the code and fetches at most six pages", async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAP_ROUTES).deps);
    const store = fakeStore(
      productPages([
        "round-threaded-brass-heat-insert-nut",
        "brass-knurled-heat-insert-nut",
        "hex-nut",
        "compression-spring",
      ]),
    );
    const noMatch = await resolveProduct(
      t.db,
      {
        productName: "Brass Heat-Insert Nut Round Knurled Threaded Hex",
        productCode: "ZZ999",
      },
      store.deps,
    );
    expect(noMatch.status).toBe("choose");
    // A code is known and no page has it: look further, never past six pages.
    expect(store.requested.length).toBeLessThanOrEqual(6);
    if (noMatch.status === "choose")
      expect(noMatch.choices.length).toBeLessThanOrEqual(3);
  });

  it("returns the candidates for the owner to choose from when no code is known", async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAP_ROUTES).deps);
    const store = fakeStore(
      productPages([
        "round-threaded-brass-heat-insert-nut",
        "brass-knurled-heat-insert-nut",
      ]),
    );
    const result = await resolveProduct(
      t.db,
      { productName: "Round Threaded Brass Heat-Insert Nut" },
      store.deps,
    );
    expect(result.status).toBe("choose");
    if (result.status !== "choose") return;
    expect(result.choices[0]).toMatchObject({
      handle: "round-threaded-brass-heat-insert-nut",
      productName: "Brass Heat-Set Insert Nut",
    });
    // The "Add All To Cart" bundle is not offered.
    expect(result.choices[0]?.variants).toHaveLength(3);
    expect(store.requested.length).toBeLessThanOrEqual(3);
  });

  it("keeps a candidate whose page cannot be read, as a bare link", async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAP_ROUTES).deps);
    const store = fakeStore(
      productPages(["round-threaded-brass-heat-insert-nut"]),
    );
    const result = await resolveProduct(
      t.db,
      { productName: "Round Threaded Brass Heat-Insert Nut" },
      store.deps,
    );
    if (result.status !== "choose")
      throw new Error(`expected choose, got ${result.status}`);
    expect(
      result.choices.some(
        (c) => c.variants.length === 0 && c.productName === null,
      ),
    ).toBe(true);
    expect(result.choices.some((c) => c.variants.length > 0)).toBe(true);
  });

  it("says the store is unreachable when no candidate page loads", async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAP_ROUTES).deps);
    const result = await resolveProduct(
      t.db,
      { productName: "Round Threaded Brass Heat-Insert Nut" },
      fakeStore({}).deps,
    );
    expect(result).toEqual({ status: "none", reason: "store_unreachable" });
  });

  it("offline with an empty index: store_unreachable (not index_empty), no crash", async () => {
    const result = await resolveProduct(
      t.db,
      { productName: "Round Threaded Brass Heat-Insert Nut" },
      fakeStore({}).deps,
    );
    expect(result).toEqual({ status: "none", reason: "store_unreachable" });
    // The failure back-off skips the next refresh; the answer stays the same.
    const again = await resolveProduct(
      t.db,
      { productName: "Round Threaded Brass Heat-Insert Nut" },
      fakeStore({}).deps,
    );
    expect(again).toEqual({ status: "none", reason: "store_unreachable" });
  });

  it("no candidates for an unknown product once the index exists", async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAP_ROUTES).deps);
    const result = await resolveProduct(
      t.db,
      { productName: "Quantum flux capacitor" },
      fakeStore({}).deps,
    );
    expect(result).toEqual({ status: "none", reason: "no_candidates" });
  });

  it("works from a product code alone once a page has been confirmed to carry it", async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAP_ROUTES).deps);
    await t.db
      .update(storeProducts)
      .set({ productCode: "AB012" })
      .where(eq(storeProducts.handle, "hex-nut"));
    const store = fakeStore(productPages(["hex-nut"]));
    const result = await resolveProduct(
      t.db,
      { productCode: "AB012" },
      store.deps,
    );
    expect(result.status).toBe("matched");
    expect(store.requested).toEqual([
      "https://uk.store.example.com/products/hex-nut",
    ]);
  });
});

// --- Codes in two printed forms, sizes, and the page's own wording ----------------------------

const PREFIXED = fixture("prefixed-variants.html");
const ROUND =
  "https://uk.store.example.com/products/round-threaded-brass-heat-insert-nut";
const KNURLED =
  "https://uk.store.example.com/products/brass-knurled-heat-insert-nut";
/** A page with one variant, of another size. */
const KNURLED_PAGE = `<script type="application/ld+json">${JSON.stringify({
  "@type": "Product",
  name: '1/4"-8x8 Brass Knurled Heat-Insert Nut (10PCS)AB030',
  sku: "41000000000030",
  offers: {
    url: `${KNURLED}?id=41000000000030`,
    price: "1.99",
    priceCurrency: "GBP",
    availability: "https://schema.org/InStock",
  },
})}</script>`;

describe("resolveProduct: one code in two printed forms", () => {
  const pages = { [ROUND]: PREFIXED, [KNURLED]: KNURLED_PAGE };

  beforeEach(async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAP_ROUTES).deps);
  });

  it.each([
    "AB012",
    "B-AB012",
    "b-ab012",
  ])("matches the AB012 variant for the code %s", async (productCode) => {
    const result = await resolveProduct(
      t.db,
      {
        productName:
          "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
        productCode,
      },
      fakeStore(pages).deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: {
        // The store's own form, and its own wording for the variant.
        productCode: "AB012",
        productName:
          "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
        variantId: "41000000000004",
        packQty: 20,
        priceMinor: 125,
        // The variant's own image, not the page's first.
        imageUrl: "https://cdn.example.net/1e8f844f148a.png",
      },
    });
    const [row] = await t.db
      .select()
      .from(storeProducts)
      .where(eq(storeProducts.handle, "round-threaded-brass-heat-insert-nut"));
    expect(row?.productCode).toBe("AB012");
  });

  it("lets any of several codes select the variant", async () => {
    const result = await resolveProduct(
      t.db,
      {
        productName: "Round Threaded Brass Heat-Insert Nut",
        productCodes: ["ZZ999", "B-AB016"],
        productCode: "AB012",
      },
      fakeStore(pages).deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "AB016" },
    });
  });

  it("finds a page confirmed under the other form of the code first", async () => {
    await t.db
      .update(storeProducts)
      .set({ productCode: "B-AB012" })
      .where(eq(storeProducts.handle, "compression-spring"));
    const found = await findStoreCandidates(t.db, {
      productName: "Round Threaded Brass Heat-Insert Nut",
      productCode: "AB012",
    });
    expect(found[0]).toMatchObject({ handle: "compression-spring", score: 1 });
    await t.db
      .update(storeProducts)
      .set({ productCode: "AB012" })
      .where(eq(storeProducts.handle, "compression-spring"));
    const other = await findStoreCandidates(t.db, {
      productName: "Round Threaded Brass Heat-Insert Nut",
      productCode: "B-AB012",
    });
    expect(other[0]).toMatchObject({ handle: "compression-spring", score: 1 });
  });

  it("does not let a size override a code the page does not carry", async () => {
    const result = await resolveProduct(
      t.db,
      {
        productName: "M3x5x4 Round Threaded Brass Heat-Insert Nut",
        productCode: "ZZ999",
        spec: "M3×5×4",
        packQty: 20,
      },
      fakeStore(pages).deps,
    );
    expect(result.status).toBe("choose");
  });

  it("never picks the bundle of the page, even by its own code", async () => {
    const result = await resolveProduct(
      t.db,
      {
        productName: "Round Threaded Brass Heat-Insert Nut",
        productCode: "ZH083",
      },
      fakeStore(pages).deps,
    );
    expect(result.status).toBe("choose");
    if (result.status !== "choose") return;
    for (const choice of result.choices) {
      expect(choice.variants.map((v) => v.productCode)).not.toContain("ZH083");
    }
  });
});

describe("resolveProduct: by size when no code is known", () => {
  const pages = { [ROUND]: PREFIXED, [KNURLED]: KNURLED_PAGE };

  beforeEach(async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAP_ROUTES).deps);
  });

  it("takes the one variant that names the size found in the product name", async () => {
    const result = await resolveProduct(
      t.db,
      { productName: "M3x5x4 Round Threaded Brass Heat-Insert Nut" },
      fakeStore(pages).deps,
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

  it("takes it by the given spec, however its multiplication sign is written", async () => {
    for (const spec of ["M3×5×4", "m3 x 5 x 4"]) {
      const result = await resolveProduct(
        t.db,
        { productName: "Round Threaded Brass Heat-Insert Nut", spec },
        fakeStore(pages).deps,
      );
      expect(result, spec).toMatchObject({
        status: "matched",
        proposal: { productCode: "AB012" },
      });
    }
  });

  it("remembers the code it found, so the next lookup by that code needs no name", async () => {
    await resolveProduct(
      t.db,
      { productName: "Round Threaded Brass Heat-Insert Nut", spec: "M3x5x4" },
      fakeStore(pages).deps,
    );
    const again = await resolveProduct(
      t.db,
      { productCode: "B-AB012" },
      fakeStore(pages).deps,
    );
    expect(again).toMatchObject({
      status: "matched",
      proposal: { variantId: "41000000000004" },
    });
  });

  it("offers the variants when no size is known, or the page has none of that size", async () => {
    for (const input of [
      { productName: "Round Threaded Brass Heat-Insert Nut" },
      { productName: "Round Threaded Brass Heat-Insert Nut", spec: "M8x20x4" },
    ]) {
      const result = await resolveProduct(t.db, input, fakeStore(pages).deps);
      expect(result.status).toBe("choose");
    }
  });

  it("does not take a page's only variant just because the name was close", async () => {
    const result = await resolveProduct(
      t.db,
      { productName: "Brass Knurled Heat-Insert Nut" },
      fakeStore({ [KNURLED]: KNURLED_PAGE }).deps,
    );
    expect(result.status).toBe("choose");
  });

  it("leaves it to the owner when two pages both have a variant of the size", async () => {
    const result = await resolveProduct(
      t.db,
      { productName: "M3x5x4 Brass Heat-Insert Nut" },
      fakeStore({ [ROUND]: PREFIXED, [KNURLED]: PREFIXED }).deps,
    );
    expect(result.status).toBe("choose");
  });

  it("narrows by pack size when a page has two variants of the size", async () => {
    const twin = PREFIXED.replace(
      "M2x3.5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB009",
      "M3x5x4 Round Threaded Brass Heat-Insert Nut (100PCS) - AB112",
    );
    const input = {
      productName: "Round Threaded Brass Heat-Insert Nut",
      spec: "M3x5x4",
    };
    const store = fakeStore({ [ROUND]: twin }).deps;
    expect((await resolveProduct(t.db, input, store)).status).toBe("choose");
    expect(
      await resolveProduct(t.db, { ...input, packQty: 100 }, store),
    ).toMatchObject({ status: "matched", proposal: { productCode: "AB112" } });
  });
});

describe("lookUpProductUrl: a page with several variants and none in the address", () => {
  it("picks by code or size, and never offers the bundle", async () => {
    const store = fakeStore({ [ROUND]: PREFIXED }).deps;
    const byCode = await lookUpProductUrl(t.db, ROUND, store, {
      productCodes: ["B-AB012"],
    });
    expect(byCode).toMatchObject({
      status: "matched",
      proposal: {
        variantId: "41000000000004",
        imageUrl: "https://cdn.example.net/1e8f844f148a.png",
      },
    });
    const bySize = await lookUpProductUrl(t.db, ROUND, store, {
      spec: "M4×6×6",
      packQty: 20,
    });
    expect(bySize).toMatchObject({
      status: "matched",
      proposal: { productCode: "AB016" },
    });
    const none = await lookUpProductUrl(t.db, ROUND, store, {});
    expect(none.status).toBe("choose");
    if (none.status !== "choose") return;
    expect(none.choices[0]?.variants).toHaveLength(6);
    // A code the page lacks is not overridden by a size.
    expect(
      (
        await lookUpProductUrl(t.db, ROUND, store, {
          productCode: "ZH083",
          spec: "M3x5x4",
        })
      ).status,
    ).toBe("choose");
  });

  it("takes a single-variant page unless the draft's size says it is another product", async () => {
    const store = fakeStore({ [KNURLED]: KNURLED_PAGE }).deps;
    expect((await lookUpProductUrl(t.db, KNURLED, store)).status).toBe(
      "matched",
    );
    expect(
      (await lookUpProductUrl(t.db, KNURLED, store, { spec: '1/4"-8x8' }))
        .status,
    ).toBe("matched");
    expect(
      (await lookUpProductUrl(t.db, KNURLED, store, { spec: "M3x5x4" })).status,
    ).toBe("choose");
  });
});

/** A hand-written index: rows for the store the tests use, with no request. */
async function seedIndex(handles: readonly string[]) {
  await t.db.insert(storeProducts).values(
    handles.map((handle) => ({
      handle,
      url: `https://uk.store.example.com/products/${handle}`,
      host: "uk.store.example.com",
      fetchedAt: new Date(),
    })),
  );
}

describe("findStoreCandidates: short handles and threads", () => {
  it("ranks the short handle first when the printed name is long (hex-nut for 'M3 Carbon Steel Hex Nut')", async () => {
    // The real index offered these three before "hex-nut", which ranked fourth
    // by whole-handle similarity alone.
    await seedIndex([
      "m2-m3-carbon-steel-flat-washer",
      "m2-5-stainless-steel-hex-nut",
      "m3-carbon-steel-full-thread-rod",
      "hex-nut",
    ]);
    const found = await findStoreCandidates(t.db, {
      productName: "M3 Carbon Steel Hex Nut (20PCS) - AB005",
      productCode: "AB005",
    });
    expect(found[0]?.handle).toBe("hex-nut");
    expect(found.map((f) => f.handle)).toContain("hex-nut");
  });

  it("still puts the longer handle first when the name says self-locking", async () => {
    await seedIndex(["hex-nut", "self-locking-hex-nut", "square-nut"]);
    const found = await findStoreCandidates(t.db, {
      productName: "M3 Carbon Steel Self Locking Hex Nut (20PCS) - AB008",
    });
    expect(found.map((f) => f.handle).slice(0, 2)).toEqual([
      "self-locking-hex-nut",
      "hex-nut",
    ]);
  });

  it("prefers the handle that names the thread when the rest is the same", async () => {
    await seedIndex([
      "m2-button-head-cap-machine-screws-bhcs",
      "m5-button-head-cap-machine-screws-bhcs",
      "m4-button-head-cap-machine-screws-bhcs",
    ]);
    const found = await findStoreCandidates(t.db, {
      productName: "M5x8 BHCS Machine Screw (20PCS) - AA058",
    });
    expect(found[0]?.handle).toBe("m5-button-head-cap-machine-screws-bhcs");
  });

  it("does not take M2.5 for M2", async () => {
    await seedIndex([
      "m2-5-button-head-cap-machine-screws-bhcs",
      "m2-button-head-cap-machine-screws-bhcs",
    ]);
    const found = await findStoreCandidates(t.db, {
      productName: "M2x8 button head cap machine screws",
    });
    expect(found[0]?.handle).toBe("m2-button-head-cap-machine-screws-bhcs");
  });

  it("returns more than three when asked", async () => {
    await seedIndex(["hex-nut-a", "hex-nut-b", "hex-nut-c", "hex-nut-d"]);
    const found = await findStoreCandidates(t.db, {
      productName: "hex nut",
      limit: 6,
    });
    expect(found).toHaveLength(4);
  });
});

describe("resolveProduct: a known code looks further down the list", () => {
  const DECOYS = [
    "m3-carbon-steel-hex-nut-a",
    "m3-carbon-steel-hex-nut-b",
    "m3-carbon-steel-hex-nut-c",
    "m3-carbon-steel-hex-nut-d",
  ];
  const page = (handle: string) =>
    `https://uk.store.example.com/products/${handle}`;
  const input = {
    productName: "M3 Carbon Steel Hex Nut (20PCS)",
    productCode: "AB012",
  };

  it("takes the page that carries the code when it ranks fifth, and stops there", async () => {
    await seedIndex([
      ...DECOYS,
      "m3-carbon-steel-hex-bolt",
      "m3-carbon-steel-hex-nut-z",
    ]);
    const store = fakeStore({
      ...Object.fromEntries(DECOYS.map((h) => [page(h), SINGLE])),
      [page("m3-carbon-steel-hex-nut-z")]: SINGLE,
      [page("m3-carbon-steel-hex-bolt")]: PREFIXED,
    });
    const result = await resolveProduct(t.db, input, store.deps);
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "AB012" },
    });
    expect(store.requested.length).toBeGreaterThanOrEqual(4);
    expect(store.requested.length).toBeLessThanOrEqual(6);
    expect(store.requested.at(-1)).toBe(page("m3-carbon-steel-hex-bolt"));
  });

  it("fetches at most six pages when none carries the code, and offers only the first three", async () => {
    const handles = [
      ...DECOYS,
      "m3-carbon-steel-hex-nut-e",
      "m3-carbon-steel-hex-nut-f",
      "m3-carbon-steel-hex-nut-g",
    ];
    await seedIndex(handles);
    const store = fakeStore(
      Object.fromEntries(handles.map((h) => [page(h), SINGLE])),
    );
    const result = await resolveProduct(t.db, input, store.deps);
    expect(result.status).toBe("choose");
    expect(store.requested).toHaveLength(6);
    if (result.status === "choose") expect(result.choices).toHaveLength(3);
  });

  it("without a code still fetches three pages at most", async () => {
    const handles = [...DECOYS, "m3-carbon-steel-hex-nut-e"];
    await seedIndex(handles);
    const store = fakeStore(
      Object.fromEntries(handles.map((h) => [page(h), SINGLE])),
    );
    await resolveProduct(t.db, { productName: input.productName }, store.deps);
    expect(store.requested).toHaveLength(3);
  });
});

/** A page of one product group whose variants are named "<product> - <title>". */
function groupPage(handle: string, product: string, titles: readonly string[]) {
  const base = `https://uk.store.example.com/products/${handle}`;
  return `<script type="application/ld+json">${JSON.stringify({
    "@type": "ProductGroup",
    name: product,
    hasVariant: titles.map((title, i) => ({
      "@type": "Product",
      sku: `4200000000000${i}`,
      name: `${product} - ${title}`,
      offers: {
        url: `${base}?id=4200000000000${i}`,
        price: "1.50",
        priceCurrency: "GBP",
        availability: "https://schema.org/InStock",
      },
    })),
  })}</script>`;
}

describe("resolveProduct: printed forms that were once missed", () => {
  const url = (handle: string) =>
    `https://uk.store.example.com/products/${handle}`;

  it("reads a code glued to its hyphen: '(10PCS) -AA003'", async () => {
    await seedIndex(["m3-socket-head-cap-machine-screws-shcs"]);
    const handle = "m3-socket-head-cap-machine-screws-shcs";
    const store = fakeStore({
      [url(handle)]: groupPage(
        handle,
        "M3 Socket Head Cap Machine Screws (SHCS)",
        [
          "M3x20 SHCS Machine Screw (10PCS) - AA002",
          "M3x23 SHCS Machine Screw (10PCS) - AA003",
        ],
      ),
    });
    const printed = "M3x23 SHCS Machine Screw (10PCS) -AA003";
    const result = await resolveProduct(
      t.db,
      { productName: printed, productCode: extractProductCode(printed) },
      store.deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "AA003", packQty: 10 },
    });
  });

  it("finds the magnet by its size alone when the name says D5x2 mm", async () => {
    await seedIndex(["round-magnet"]);
    const store = fakeStore({
      [url("round-magnet")]: groupPage("round-magnet", "Round Magnet", [
        "D3x1 mm Round Magnet (20PCS) - CA001",
        "D5x2 mm Round Magnet (20PCS) - CA003",
      ]),
    });
    const result = await resolveProduct(
      t.db,
      { productName: "D5x2 mm Round Magnet (20PCS)" },
      store.deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "CA003", packQty: 20 },
    });
  });

  it("finds the bearing by its designation alone: '6202ZZ bearing'", async () => {
    const handle = "steel-deep-groove-ball-bearings-1";
    await seedIndex([handle]);
    const store = fakeStore({
      [url(handle)]: groupPage(handle, "Steel Deep Groove Ball Bearings", [
        "608ZZ (2PCS) - EA001",
        "6202ZZ (2PCS) - EA039",
        "6203ZZ (2PCS) - EA040",
      ]),
    });
    const result = await resolveProduct(
      t.db,
      { productName: "6202ZZ bearing" },
      store.deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "EA039", packQty: 2 },
    });
  });
});

/** A page of one product group whose variants carry the given names as they are. */
function namedVariantsPage(
  handle: string,
  product: string,
  names: readonly string[],
) {
  const base = `https://uk.store.example.com/products/${handle}`;
  return `<script type="application/ld+json">${JSON.stringify({
    "@type": "ProductGroup",
    name: product,
    hasVariant: names.map((name, i) => ({
      "@type": "Product",
      sku: `4300000000000${i}`,
      name,
      offers: {
        url: `${base}?id=4300000000000${i}`,
        price: "1.50",
        priceCurrency: "GBP",
        availability: "https://schema.org/InStock",
      },
    })),
  })}</script>`;
}

describe("findStoreCandidates: another thread ranks last", () => {
  const SHCS = (thread: string) =>
    `${thread}-socket-head-cap-machine-screws-shcs`;

  it("puts the M6 page among the first three and every page of another thread below the pages that name none", async () => {
    await seedIndex([
      SHCS("m2"),
      SHCS("m3"),
      SHCS("m5"),
      "m6-carbon-steel-socket-head-cap-machine-screws-shcs",
      "socket-head-cap-machine-screws-shcs-kit",
      "socket-head-cap-machine-screws-shcs-set",
    ]);
    const found = await findStoreCandidates(t.db, {
      productName: "M6x35 SHCS Machine Screw (5PCS) - AA225",
      productCode: "AA225",
      limit: 6,
    });
    const handles = found.map((f) => f.handle);
    expect(handles.slice(0, 3)).toContain(
      "m6-carbon-steel-socket-head-cap-machine-screws-shcs",
    );
    const firstOther = handles.findIndex((h) => /^m[235]-/.test(h));
    const lastNone = handles.findLastIndex((h) => !/^m\d/.test(h));
    expect(lastNone).toBeGreaterThan(-1);
    expect(firstOther).toBeGreaterThan(lastNone);
  });

  it("writes M2.5 the way the index does and ranks the M2 page below it", async () => {
    await seedIndex([
      "m2-button-head-cap-machine-screws-bhcs",
      "m2-5-button-head-cap-machine-screws-bhcs",
      "button-head-cap-machine-screws-bhcs-kit",
    ]);
    const found = await findStoreCandidates(t.db, {
      productName: "M2.5x6 button head screw",
    });
    expect(found.map((f) => f.handle)).toEqual([
      "m2-5-button-head-cap-machine-screws-bhcs",
      "button-head-cap-machine-screws-bhcs-kit",
      "m2-button-head-cap-machine-screws-bhcs",
    ]);
  });

  it("does not take the M2.5 page for an M2 part", async () => {
    await seedIndex([
      "m2-5-button-head-cap-machine-screws-bhcs",
      "button-head-cap-machine-screws-bhcs-kit",
      "m2-button-head-cap-machine-screws-bhcs",
    ]);
    const found = await findStoreCandidates(t.db, {
      productName: "M2x6 button head screw",
    });
    expect(found.map((f) => f.handle)).toEqual([
      "m2-button-head-cap-machine-screws-bhcs",
      "button-head-cap-machine-screws-bhcs-kit",
      "m2-5-button-head-cap-machine-screws-bhcs",
    ]);
  });

  it("takes the thread from the spec when the name names none, and ranks a page naming both threads as the part's", async () => {
    await seedIndex([
      "m2-m3-carbon-steel-flat-washer",
      "m5-carbon-steel-flat-washer",
      "carbon-steel-flat-washer-kit",
    ]);
    const found = await findStoreCandidates(t.db, {
      productName: "Carbon steel flat washer",
      spec: "M3x7x0.5",
    });
    expect(found.map((f) => f.handle)).toEqual([
      "m2-m3-carbon-steel-flat-washer",
      "carbon-steel-flat-washer-kit",
      "m5-carbon-steel-flat-washer",
    ]);
  });

  it("ranks by the thread alone when the name is only a size, a pack and a code", async () => {
    await seedIndex([
      "m2-socket-head-cap-machine-screws-shcs",
      "m3-socket-head-cap-machine-screws-shcs",
      "m3-flat-head-cap-machine-screws-fhcs",
      "m5-socket-head-cap-machine-screws-shcs",
      "hex-nut",
    ]);
    const found = await findStoreCandidates(t.db, {
      productName: "M3x4x10 (10PCS) - AA209",
      productCode: "AA209",
      limit: 6,
    });
    expect(found.map((f) => f.handle).sort()).toEqual([
      "m3-flat-head-cap-machine-screws-fhcs",
      "m3-socket-head-cap-machine-screws-shcs",
    ]);
  });

  it("names nothing for a size-only name with no thread", async () => {
    await seedIndex(["m3-socket-head-cap-machine-screws-shcs", "hex-nut"]);
    expect(
      await findStoreCandidates(t.db, { productName: "4x10 (10PCS) - AA209" }),
    ).toEqual([]);
  });
});

describe("resolveProduct: threads, codes and the page budget", () => {
  const page = (handle: string) =>
    `https://uk.store.example.com/products/${handle}`;

  it("looks at the pages that name the part's thread when the first three lack the code", async () => {
    const decoys = ["a", "b", "c", "d", "e", "f", "g"].map(
      (x) => `socket-head-cap-machine-screws-shcs-${x}`,
    );
    const m6 = "m6-carbon-steel-socket-head-cap-machine-screws-shcs";
    await seedIndex([...decoys, m6]);
    const plain = (handle: string) =>
      namedVariantsPage(handle, "Socket Head Cap Machine Screws", [
        "M4x8 SHCS Machine Screw (10PCS) - AA100",
      ]);
    const store = fakeStore({
      ...Object.fromEntries(decoys.map((h) => [page(h), plain(h)])),
      [page(m6)]: namedVariantsPage(m6, "M6 Carbon Steel SHCS", [
        "M6x30 SHCS Machine Screw (5PCS) - AA224",
        "M6x35 SHCS Machine Screw (5PCS) - AA225",
      ]),
    });
    const printed = "M6x35 SHCS Machine Screw (5PCS) - AA225";
    const result = await resolveProduct(
      t.db,
      { productName: printed, productCode: extractProductCode(printed) },
      store.deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "AA225", packQty: 5 },
    });
    expect(store.requested.length).toBeLessThanOrEqual(6);
    expect(store.requested).toContain(page(m6));
  });

  it("fetches only pages that name the thread for a name of sizes alone, and says 'choose' when none has the code", async () => {
    const m3 = [
      "m3-socket-head-cap-machine-screws-shcs",
      "m3-flat-head-cap-machine-screws-fhcs",
      "m3-button-head-cap-machine-screws-bhcs",
      "m3-double-pass-knurled-brass-stud",
    ];
    await seedIndex([
      ...m3,
      "m2-socket-head-cap-machine-screws-shcs",
      "m5-socket-head-cap-machine-screws-shcs",
      "hex-nut",
    ]);
    const store = fakeStore(
      Object.fromEntries(
        m3.map((h) => [
          page(h),
          namedVariantsPage(h, "M3 Screws", ["M3x8 Screw (10PCS) - AA001"]),
        ]),
      ),
    );
    const printed = "M3x4x10 (10PCS) - AA209";
    const result = await resolveProduct(
      t.db,
      { productName: printed, productCode: extractProductCode(printed) },
      store.deps,
    );
    expect(result.status).toBe("choose");
    expect(store.requested.length).toBeGreaterThan(0);
    for (const url of store.requested) expect(url).toMatch(/\/products\/m3-/);
  });

  it("makes no request when a size-only name has no thread to rank by", async () => {
    await seedIndex(["m3-socket-head-cap-machine-screws-shcs"]);
    const store = fakeStore({});
    const result = await resolveProduct(
      t.db,
      { productName: "4x10 (10PCS)" },
      store.deps,
    );
    expect(result).toEqual({ status: "none", reason: "no_candidates" });
    expect(store.requested).toEqual([]);
  });
});

describe("resolveProduct: a code glued after a bracket", () => {
  it("matches the rod end by its code and proposes it with the code", async () => {
    const handle = "m3-aluminum-rod-end-ball-joint";
    await seedIndex([handle]);
    const printed = "M3 Aluminum Rod End Ball Joint (12PCS)-PJ001";
    const store = fakeStore({
      [`https://uk.store.example.com/products/${handle}`]: namedVariantsPage(
        handle,
        "M3 Aluminum Rod End Ball Joint",
        [printed, "M4 Aluminum Rod End Ball Joint (12PCS)-PJ002"],
      ),
    });
    const result = await resolveProduct(
      t.db,
      { productName: printed, productCode: extractProductCode(printed) },
      store.deps,
    );
    expect(result).toMatchObject({
      status: "matched",
      proposal: { productCode: "PJ001", packQty: 12 },
    });
  });
});

describe("resolveProduct: the order of the choices", () => {
  const handle = "carbon-steel-hex-nut";
  const url = `https://uk.store.example.com/products/${handle}`;
  const names = [
    "M2 Carbon Steel Hex Nut (20PCS) - AB001",
    "M3 Carbon Steel Hex Nut (20PCS) - AB002",
    "M4 Carbon Steel Hex Nut (20PCS) - AB003",
    "M3 Carbon Steel Hex Nut (50PCS) - AB004",
  ];

  it("lists the variants of the wanted size first, then the rest, each in page order", async () => {
    await seedIndex([handle]);
    const store = fakeStore({
      [url]: namedVariantsPage(handle, "Carbon Steel Hex Nut", names),
    });
    const result = await resolveProduct(
      t.db,
      { productName: "hex nut", spec: "M3" },
      store.deps,
    );
    expect(result.status).toBe("choose");
    if (result.status !== "choose") return;
    expect(result.choices[0]?.variants.map((v) => v.productCode)).toEqual([
      "AB002",
      "AB004",
      "AB001",
      "AB003",
    ]);
  });

  it("keeps the page's order with no size, or when no variant has it", async () => {
    await seedIndex([handle]);
    const store = fakeStore({
      [url]: namedVariantsPage(handle, "Carbon Steel Hex Nut", names),
    });
    for (const spec of [null, "M8"]) {
      const result = await resolveProduct(
        t.db,
        { productName: "hex nut", spec },
        store.deps,
      );
      if (result.status !== "choose") throw new Error("expected choose");
      expect(result.choices[0]?.variants.map((v) => v.productCode)).toEqual([
        "AB001",
        "AB002",
        "AB003",
        "AB004",
      ]);
    }
  });

  it("puts a page that has a variant of the size before one that has not", async () => {
    await seedIndex(["hex-nut", "self-locking-hex-nut"]);
    const store = fakeStore({
      "https://uk.store.example.com/products/hex-nut": namedVariantsPage(
        "hex-nut",
        "Hex Nut",
        ["M2 Hex Nut (20PCS) - AB001", "M4 Hex Nut (20PCS) - AB003"],
      ),
      "https://uk.store.example.com/products/self-locking-hex-nut":
        namedVariantsPage("self-locking-hex-nut", "Self Locking Hex Nut", [
          "M3 Self Locking Hex Nut (20PCS) - AB008",
          "M3 Self Locking Hex Nut (50PCS) - AB009",
        ]),
    });
    const result = await resolveProduct(
      t.db,
      { productName: "hex nut", spec: "M3" },
      store.deps,
    );
    if (result.status !== "choose") throw new Error("expected choose");
    expect(result.choices.map((c) => c.handle)).toEqual([
      "self-locking-hex-nut",
      "hex-nut",
    ]);
  });

  it("orders a pasted page's variants the same way", async () => {
    const store = fakeStore({
      [url]: namedVariantsPage(handle, "Carbon Steel Hex Nut", names),
    });
    const result = await lookUpProductUrl(t.db, url, store.deps, {
      spec: "M3",
    });
    if (result.status !== "choose") throw new Error("expected choose");
    expect(result.choices[0]?.variants.map((v) => v.productCode)).toEqual([
      "AB002",
      "AB004",
      "AB001",
      "AB003",
    ]);
  });
});

// --- The second bag: M4x10 BHCS Machine Screw (10PCS) - AA175 -------------------------------------

describe("resolveProduct: the AA175 bag", () => {
  const BHCS = "https://uk.store.example.com/products/m4-bhcs-machine-screw";
  const SITEMAP = {
    "https://store.example.com/sitemap.xml": fixture("sitemap-index.xml"),
    "https://uk.store.example.com/sitemap_products_1.xml": `<urlset><url><loc>${BHCS}</loc></url></urlset>`,
  };
  const pages = { [BHCS]: fixture("bhcs-variants.html") };
  const LINE = "M4x10 BHCS Machine Screw (10PCS) - AA175";
  const AA175 = {
    productName: LINE,
    productCode: "AA175",
    variantId: "41000000000012",
    packQty: 10,
    priceMinor: 115,
    imageUrl: "https://cdn.example.net/b2c3d4e5f6a1.png",
  };

  beforeEach(async () => {
    await refreshStoreProducts(t.db, fakeStore(SITEMAP).deps);
  });

  it.each([
    ["the code as printed at the end of the name", { productCode: "AA175" }],
    ["the code as printed on the Model: line", { productCode: "B-AA175" }],
    ["a lower-case code", { productCode: "b-aa175" }],
    ["no code: the size and the pack in the printed name", {}],
    ["the size as read", { spec: "M4×10", packQty: 10 }],
  ])("picks the AA175 variant from %s", async (_, hints) => {
    const result = await resolveProduct(
      t.db,
      { productName: LINE, ...hints },
      fakeStore(pages).deps,
    );
    expect(result).toMatchObject({ status: "matched", proposal: AA175 });
  });

  it("is not taken for the neighbouring sizes", async () => {
    for (const [spec, code] of [
      ["M4x8", "AA174"],
      ["M4x12", "AA176"],
      ["M4x16", "AA177"],
    ] as const) {
      const result = await resolveProduct(
        t.db,
        { productName: `${spec} BHCS Machine Screw`, spec },
        fakeStore(pages).deps,
      );
      expect(result).toMatchObject({
        status: "matched",
        proposal: { productCode: code },
      });
    }
  });

  it("leaves the choice to the owner when only the name is known, and never offers the bundle", async () => {
    const result = await resolveProduct(
      t.db,
      { productName: "BHCS Machine Screw" },
      fakeStore(pages).deps,
    );
    expect(result.status).toBe("choose");
    if (result.status !== "choose") return;
    const codes = result.choices.flatMap((c) =>
      c.variants.map((v) => v.productCode),
    );
    expect(codes).toEqual(
      expect.arrayContaining(["AA174", "AA175", "AA176", "AA177"]),
    );
    expect(codes).not.toContain("ZH084");
  });
});
