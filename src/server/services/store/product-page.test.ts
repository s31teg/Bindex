import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bambuAdapter } from "./adapter";
import { chooseVariant, cleanText, parseProductPage } from "./product-page";

const fixture = (name: string) =>
  readFileSync(
    new URL(`../../../../test/fixtures/store/${name}`, import.meta.url),
    "utf8",
  );

const PAGE =
  "https://uk.store.example.com/products/brass-heat-insert-nut?id=41000000000002&utm_source=x";
const onStore = (host: string) =>
  host === "store.example.com" || host.endsWith(".store.example.com");

describe("parseProductPage: a multi-variant ProductGroup", () => {
  const page = parseProductPage(fixture("multi-variant.html"), PAGE, {
    isAllowedHost: onStore,
  });

  it("takes the product name from the group and the canonical link, not the malformed og:url", () => {
    expect(page.productName).toBe("Brass Heat-Set Insert Nut");
    expect(page.canonicalUrl).toBe(
      "https://uk.store.example.com/products/brass-heat-insert-nut",
    );
  });

  it("uses the first image of the group", () => {
    expect(page.imageUrl).toBe(
      "https://cdn.example.net/images/insert-main.png",
    );
  });

  it("reads every variant with its code, pack size, price and availability", () => {
    expect(page.variants.map((v) => v.variantId)).toEqual([
      "41000000000001",
      "41000000000002",
      "41000000000003",
      "41000000000004",
    ]);
    expect(page.variants[0]).toEqual({
      name: "M2x3.5x4 Brass Heat-Set Insert Nut (20PCS) - AB009",
      variantId: "41000000000001",
      url: "https://uk.store.example.com/products/brass-heat-insert-nut?id=41000000000001",
      productCode: "AB009",
      packQty: 20,
      priceMinor: 119,
      currency: "GBP",
      available: true,
      imageUrl: null,
    });
  });

  it("accepts a numeric price and strips tracking parameters from variant links", () => {
    expect(page.variants[1]).toMatchObject({
      productCode: "AB012",
      priceMinor: 125,
      url: "https://uk.store.example.com/products/brass-heat-insert-nut?id=41000000000002",
    });
  });

  it("handles a code glued to the pack size, a relative offer URL and an out-of-stock offer", () => {
    expect(page.variants[2]).toMatchObject({
      productCode: "AB030",
      packQty: 10,
      url: "https://uk.store.example.com/products/brass-heat-insert-nut?id=41000000000003",
      available: false,
    });
  });

  it("builds a link from the id when the offer carries no URL, and tolerates a missing availability", () => {
    expect(page.variants[3]).toMatchObject({
      name: "Add All To Cart - ZH083",
      productCode: "ZH083",
      packQty: null,
      priceMinor: 733,
      available: null,
      url: "https://uk.store.example.com/products/brass-heat-insert-nut?id=41000000000004",
    });
  });
});

describe("parseProductPage: a single Product", () => {
  const page = parseProductPage(
    fixture("single-product.html"),
    "https://uk.store.example.com/products/socket-head-screws",
    { isAllowedHost: onStore },
  );

  it("finds the product among several JSON-LD entries in one array, decoding entities in the name", () => {
    expect(page.productName).toBe("M3 Socket Head Cap Screws & Washers");
    expect(page.canonicalUrl).toBe(
      "https://uk.store.example.com/products/socket-head-screws",
    );
  });

  it("yields one variant, with the price from the offer nested in an AggregateOffer", () => {
    expect(page.variants).toHaveLength(1);
    expect(page.variants[0]).toMatchObject({
      variantId: "41000000000099",
      priceMinor: 249,
      currency: "EUR",
      available: true,
      url: "https://uk.store.example.com/products/socket-head-screws?id=41000000000099",
    });
  });

  it("reads an ImageObject", () => {
    expect(page.imageUrl).toBe(
      "https://cdn.example.net/images/screws-main.png",
    );
  });
});

describe("parseProductPage: no structured data", () => {
  it("returns no variants, the title as the name and og:image as the picture", () => {
    const page = parseProductPage(
      fixture("no-jsonld.html"),
      "https://uk.store.example.com/products/plain-page?id=5",
    );
    expect(page).toEqual({
      productName: "Plain Page With No Structured Data",
      canonicalUrl: "https://uk.store.example.com/products/plain-page",
      imageUrl: "https://cdn.example.net/images/plain.png",
      variants: [],
    });
  });

  it("copes with empty and non-HTML input", () => {
    expect(
      parseProductPage("", "https://uk.store.example.com/products/x").variants,
    ).toEqual([]);
    expect(
      parseProductPage(
        "\u0000\u0001 binary",
        "https://uk.store.example.com/products/x",
      ).variants,
    ).toEqual([]);
    expect(parseProductPage("<html>", "not a url").canonicalUrl).toMatch(
      /^https:\/\//,
    );
  });

  it("falls back to the fetched address when there is no canonical link", () => {
    const page = parseProductPage(
      "<html></html>",
      "https://uk.store.example.com/products/x?id=1#frag",
    );
    expect(page.canonicalUrl).toBe("https://uk.store.example.com/products/x");
    expect(page.productName).toBeNull();
  });
});

describe("parseProductPage: hostile markup", () => {
  const page = parseProductPage(
    fixture("hostile.html.txt"),
    "https://uk.store.example.com/products/hostile",
    {
      isAllowedHost: onStore,
    },
  );

  it("does not throw and ignores a canonical link that leaves the store", () => {
    expect(page.canonicalUrl).toBe(
      "https://uk.store.example.com/products/hostile",
    );
  });

  it("skips invalid JSON, junk array members and a truncated final script", () => {
    expect(page.variants.length).toBeGreaterThan(0);
    expect(page.variants.length).toBeLessThanOrEqual(3);
  });

  it("strips markup, control and direction characters from every text", () => {
    const texts = [page.productName, ...page.variants.map((v) => v.name)];
    for (const text of texts) {
      expect(text).not.toMatch(/[<>]/);
      // biome-ignore lint/suspicious/noControlCharactersInRegex: asserting they are gone
      expect(text).not.toMatch(/[\u0000-\u001f‮]/);
    }
    expect(page.productName).toContain("alert(1)");
    expect(page.variants[0]?.name).toBe("Variant (5PCS) - ZZ100");
  });

  it("drops javascript: links and off-store offer URLs", () => {
    expect(page.imageUrl).toBeNull();
    for (const variant of page.variants) {
      expect(variant.url).toMatch(/^https:\/\/uk\.store\.example\.com\//);
    }
  });

  it("rejects nonsense prices and currencies", () => {
    expect(page.variants[0]).toMatchObject({
      priceMinor: null,
      currency: "GBP",
      variantId: "41000000000010",
    });
    expect(page.variants[1]).toMatchObject({
      priceMinor: null,
      currency: null,
      productCode: "ZZ101",
      variantId: null,
    });
  });

  it("does not let a __proto__ key in the data reach Object.prototype", () => {
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("runs in linear time on a megabyte of unclosed tags", () => {
    const started = Date.now();
    parseProductPage(
      `${'<script type="application/ld+json">'.repeat(30000)}`,
      "https://uk.store.example.com/products/x",
    );
    parseProductPage(
      "<link ".repeat(150000),
      "https://uk.store.example.com/products/x",
    );
    parseProductPage(
      "<link rel=canonical href=".concat("a".repeat(1_000_000)),
      "https://uk.store.example.com/products/x",
    );
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("bounds the depth and breadth it walks", () => {
    const deep = `${"[".repeat(5000)}${"]".repeat(5000)}`;
    const wide = JSON.stringify({
      "@type": "ProductGroup",
      name: "Wide",
      hasVariant: Array.from({ length: 5000 }, (_, i) => ({
        name: `V${i} (1PCS) - AB${100 + i}`,
        sku: String(100000 + i),
      })),
    });
    const html = `<script type="application/ld+json">${deep}</script><script type="application/ld+json">${wide}</script>`;
    const result = parseProductPage(
      html,
      "https://uk.store.example.com/products/x",
    );
    expect(result.variants).toHaveLength(100);
  });
});

describe("parseProductPage: host restriction is optional", () => {
  it("keeps whatever host the page names when the caller gives no restriction", () => {
    const page = parseProductPage(
      `<link rel="canonical" href="https://other.example.org/products/y">`,
      "https://uk.store.example.com/products/x",
    );
    expect(page.canonicalUrl).toBe("https://other.example.org/products/y");
  });
});

describe("cleanText", () => {
  it("returns null for anything that is not text, or is empty after cleaning", () => {
    expect(cleanText(undefined)).toBeNull();
    expect(cleanText({})).toBeNull();
    expect(cleanText("  <b></b> ")).toBeNull();
  });
  it("caps the length", () => {
    expect(cleanText("a".repeat(1000))?.length).toBe(300);
  });
});

describe("chooseVariant", () => {
  const page = parseProductPage(fixture("multi-variant.html"), PAGE, {
    isAllowedHost: onStore,
  });
  const single = parseProductPage(
    fixture("single-product.html"),
    "https://uk.store.example.com/products/socket-head-screws",
  );

  it("prefers the variant id", () => {
    expect(
      chooseVariant(page.variants, { variantId: "41000000000003" })
        ?.productCode,
    ).toBe("AB030");
  });
  it("finds a variant by product code, ignoring case", () => {
    expect(
      chooseVariant(page.variants, { productCode: "ab012" })?.variantId,
    ).toBe("41000000000002");
  });
  it("lets the id win over a code that names another variant", () => {
    expect(
      chooseVariant(page.variants, {
        variantId: "41000000000001",
        productCode: "AB012",
      })?.productCode,
    ).toBe("AB009");
  });
  it("returns null when a code matches nothing, even on a one-variant page", () => {
    expect(chooseVariant(page.variants, { productCode: "ZZ999" })).toBeNull();
    expect(chooseVariant(single.variants, { productCode: "ZZ999" })).toBeNull();
  });
  it("returns the only variant when nothing (or an unknown id) is asked for", () => {
    expect(chooseVariant(single.variants, {})?.variantId).toBe(
      "41000000000099",
    );
    expect(chooseVariant(single.variants, { variantId: "1" })?.variantId).toBe(
      "41000000000099",
    );
  });
  it("returns null when several variants remain and none is named", () => {
    expect(chooseVariant(page.variants, {})).toBeNull();
    expect(chooseVariant(page.variants, { variantId: "nope" })).toBeNull();
  });
});

describe("parseProductPage: variants named '<product> - <variant title>'", () => {
  const url =
    "https://uk.store.example.com/products/round-threaded-brass-heat-insert-nut";
  const html = fixture("prefixed-variants.html");
  const page = parseProductPage(html, url, {
    isAllowedHost: onStore,
    isBundle: bambuAdapter.isBundleVariant,
  });

  it("names a variant by its title alone where the title already holds the product name", () => {
    expect(page.productName).toBe("Round Threaded Brass Heat-Insert Nut");
    expect(page.variants[3]).toMatchObject({
      name: "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
      productCode: "AB012",
      packQty: 20,
      variantId: "41000000000004",
    });
    expect(page.variants[5]?.name).toBe(
      '1/4"-8x8 Round Threaded Brass Heat-Insert Nut (10PCS)AB030',
    );
    for (const variant of page.variants) {
      const repeats = variant.name.split("Heat-Insert Nut").length - 1;
      expect(repeats, variant.name).toBeLessThanOrEqual(1);
    }
  });

  it("leaves out the bundle of the whole page, whatever its code", () => {
    expect(page.variants.map((v) => v.productCode)).toEqual([
      "AB009",
      "AB010",
      "AB011",
      "AB012",
      "AB016",
      "AB030",
    ]);
    const other = html.replace("ZH083", "XY999");
    expect(
      parseProductPage(other, url, { isBundle: bambuAdapter.isBundleVariant })
        .variants,
    ).toHaveLength(6);
  });

  it("does not drop a bundle in the generic parser: which wording is a bundle is the adapter's", () => {
    const generic = parseProductPage(html, url);
    expect(generic.variants).toHaveLength(7);
    // A title without the product name keeps the whole name.
    expect(generic.variants[6]?.name).toBe(
      "Round Threaded Brass Heat-Insert Nut - Add All To Cart - ZH083",
    );
  });

  it("carries the image the data names for each variant, and keeps the page's image apart", () => {
    expect(page.imageUrl).toBe("https://cdn.example.net/0450a99815ab.png");
    expect(page.variants[3]?.imageUrl).toBe(
      "https://cdn.example.net/1e8f844f148a.png",
    );
    // Not every variant has one (the older fixture names none).
    const plain = parseProductPage(fixture("multi-variant.html"), PAGE);
    expect(plain.variants.every((v) => v.imageUrl === null)).toBe(true);
  });
});

describe("parseProductPage: when a variant title may stand alone as the name", () => {
  const url = "https://uk.store.example.com/products/some-product";
  const pageOf = (product: string, titles: readonly string[]) =>
    parseProductPage(
      `<script type="application/ld+json">${JSON.stringify({
        "@type": "ProductGroup",
        name: product,
        hasVariant: titles.map((title, i) => ({
          "@type": "Product",
          sku: `4200000000000${i}`,
          name: `${product} - ${title}`,
          offers: { url: `${url}?id=4200000000000${i}`, price: "1.50" },
        })),
      })}</script>`,
      url,
      { isBundle: bambuAdapter.isBundleVariant },
    );

  it("keeps the product name before a title that is only a designation, a pack size and a code", () => {
    const page = pageOf("Steel Deep Groove Ball Bearings", [
      "6202ZZ (2PCS) - EA039",
      "608-2RS (10PCS) - EA001",
    ]);
    expect(page.variants.map((v) => v.name)).toEqual([
      "Steel Deep Groove Ball Bearings - 6202ZZ (2PCS) - EA039",
      "Steel Deep Groove Ball Bearings - 608-2RS (10PCS) - EA001",
    ]);
    expect(page.variants[0]).toMatchObject({
      productCode: "EA039",
      packQty: 2,
    });
  });

  it("keeps the product name before a title that is only a size, a pack size and a code", () => {
    const page = pageOf("Heat-Insert Nut", ["M3x5x4 (20PCS) - AB012"]);
    expect(page.variants[0]?.name).toBe(
      "Heat-Insert Nut - M3x5x4 (20PCS) - AB012",
    );
  });

  it("still takes a title alone that says what the part is, and does not repeat the name", () => {
    const page = pageOf("Stainless Steel Flat Washer (100PCS) - AC001", [
      "M2.5x5x0.5 Stainless Steel Flat Washer (100PCS) - AC001",
    ]);
    expect(page.variants[0]?.name).toBe(
      "M2.5x5x0.5 Stainless Steel Flat Washer (100PCS) - AC001",
    );
    const alone = pageOf("Flat Washers", [
      "M2.5x5x0.5 Stainless Steel Flat Washer (100PCS) - AC001",
    ]);
    expect(alone.variants[0]?.name).toBe(
      "M2.5x5x0.5 Stainless Steel Flat Washer (100PCS) - AC001",
    );
  });

  it("still does not offer a title that is only a code as a name of its own", () => {
    const page = pageOf("Round Nut", ["Add All To Cart - ZH083"]);
    expect(page.variants).toHaveLength(0);
    const generic = parseProductPage(
      `<script type="application/ld+json">${JSON.stringify({
        "@type": "ProductGroup",
        name: "Round Nut",
        hasVariant: [
          {
            "@type": "Product",
            name: "Round Nut - Add All To Cart - ZH083",
            offers: { url: `${url}?id=1`, price: "1.50" },
          },
        ],
      })}</script>`,
      url,
    );
    expect(generic.variants[0]?.name).toBe(
      "Round Nut - Add All To Cart - ZH083",
    );
  });
});

describe("bambuAdapter.isBundleVariant", () => {
  it.each([
    ["Add All To Cart - ZH083", true],
    ["Round Nut - add all to cart - AB099", true],
    ["M3x5x4 Round Nut (20PCS) - AB012", false],
    ["Cart Handle Kit", false],
  ])("%j -> %s", (name, bundle) => {
    expect(bambuAdapter.isBundleVariant(name)).toBe(bundle);
  });
});

describe("chooseVariant: printed codes", () => {
  const page = parseProductPage(
    fixture("prefixed-variants.html"),
    "https://uk.store.example.com/products/round-threaded-brass-heat-insert-nut",
    { isBundle: bambuAdapter.isBundleVariant },
  );

  it("finds a variant by a code in either printed form", () => {
    expect(
      chooseVariant(page.variants, { productCode: "AB012" })?.variantId,
    ).toBe("41000000000004");
    expect(
      chooseVariant(page.variants, { productCode: "B-AB012" })?.variantId,
    ).toBe("41000000000004");
    expect(
      chooseVariant(page.variants, { productCode: "b-ab012" })?.variantId,
    ).toBe("41000000000004");
  });

  it("finds a variant whose own code is printed with the prefix", () => {
    const prefixed = page.variants.map((v) => ({
      ...v,
      productCode: v.productCode === "AB012" ? "B-AB012" : v.productCode,
    }));
    expect(chooseVariant(prefixed, { productCode: "AB012" })?.variantId).toBe(
      "41000000000004",
    );
  });

  it("lets any one of several codes select the variant", () => {
    expect(
      chooseVariant(page.variants, {
        productCodes: ["ZZ999", "B-AB016", null],
        productCode: "AB012",
      })?.productCode,
    ).toBe("AB016");
  });

  it("does not let a size override a code the page does not carry", () => {
    expect(
      chooseVariant(page.variants, {
        productCode: "ZZ999",
        spec: "M3x5x4",
        packQty: 20,
      }),
    ).toBeNull();
  });
});

describe("chooseVariant: size when no code is known", () => {
  const page = parseProductPage(
    fixture("prefixed-variants.html"),
    "https://uk.store.example.com/products/round-threaded-brass-heat-insert-nut",
    { isBundle: bambuAdapter.isBundleVariant },
  );

  it("takes the one variant whose title names the spec, in any writing of the sign", () => {
    for (const spec of ["M3x5x4", "M3×5×4", "m3 x 5 x 4", "M3*5*4"]) {
      expect(chooseVariant(page.variants, { spec })?.productCode, spec).toBe(
        "AB012",
      );
    }
    expect(
      chooseVariant(page.variants, { spec: '1/4"-8x8' })?.productCode,
    ).toBe("AB030");
  });

  it("does not take a size that is only part of another: M2x3.5x4 is not M2.5x4x4", () => {
    expect(
      chooseVariant(page.variants, { spec: "M2x3.5x4" })?.productCode,
    ).toBe("AB009");
    expect(
      chooseVariant(page.variants, { spec: "M2.5x4x4" })?.productCode,
    ).toBe("AB011");
    expect(chooseVariant(page.variants, { spec: "M3x5" })).toBeNull();
  });

  it("leaves the choice to the owner for a size the page does not have, or none", () => {
    expect(chooseVariant(page.variants, { spec: "M8x20x4" })).toBeNull();
    expect(chooseVariant(page.variants, { spec: " " })).toBeNull();
    expect(chooseVariant(page.variants, { packQty: 20 })).toBeNull();
  });

  it("narrows by pack size when several variants share the spec", () => {
    const twins = page.variants.filter((v) => v.productCode === "AB012");
    const [one] = twins;
    if (!one) throw new Error("fixture");
    const variants = [
      { ...one, variantId: "1", packQty: 20, productCode: "AB012" },
      { ...one, variantId: "2", packQty: 100, productCode: "AB112" },
    ];
    expect(chooseVariant(variants, { spec: "M3x5x4" })).toBeNull();
    expect(
      chooseVariant(variants, { spec: "M3x5x4", packQty: 100 })?.variantId,
    ).toBe("2");
    expect(chooseVariant(variants, { spec: "M3x5x4", packQty: 7 })).toBeNull();
  });

  it("takes a page's single variant unless its title names a different size", () => {
    const [one] = page.variants.filter((v) => v.productCode === "AB012");
    if (!one) throw new Error("fixture");
    expect(chooseVariant([one], {})?.productCode).toBe("AB012");
    expect(chooseVariant([one], { spec: "M3×5×4" })?.productCode).toBe("AB012");
    expect(chooseVariant([one], { spec: "M4x6x6" })).toBeNull();
    // A title that names no size cannot disagree.
    expect(
      chooseVariant([{ ...one, name: "Heat-Insert Nut (20PCS)" }], {
        spec: "M4x6x6",
      }),
    ).not.toBeNull();
    // A product found only by its name is not taken for being the only one.
    expect(chooseVariant([one], { allowOnlyVariant: false })).toBeNull();
  });
});

describe("parseProductPage: a character whose lower case is longer (U+0130)", () => {
  const html = fixture("dotted-capital-i.html");
  const url =
    "https://uk.store.example.com/products/m3-socket-head-cap-machine-screws-shcs";

  it("holds the character before the structured data, and its lower case is longer", () => {
    const before = html.slice(0, html.indexOf("application/ld+json"));
    expect(before).toContain("İ");
    expect(html.toLowerCase().length).toBeGreaterThan(html.length);
  });

  it("still reads every variant, and finds one by its code", () => {
    const page = parseProductPage(html, url);
    expect(page.productName).toBe("M3 Socket Head Cap Machine Screws (SHCS)");
    expect(page.variants.map((v) => v.productCode)).toEqual(["AA002", "AA003"]);
    expect(
      chooseVariant(page.variants, { productCode: "AA003" })?.variantId,
    ).toBe("41000000000102");
  });

  it("reads the title when there is no og:title, after the character", () => {
    const bare = `<head><meta name="x" content="İİİ"><TITLE>Plain Page</TITLE></head>`;
    expect(parseProductPage(bare, url).productName).toBe("Plain Page");
  });

  it("finds an upper-case SCRIPT tag after the character", () => {
    const upper = html
      .replace(
        '<script type="application/ld+json">',
        '<SCRIPT TYPE="application/ld+json">',
      )
      .replace("</script>", "</SCRIPT>");
    expect(parseProductPage(upper, url).variants).toHaveLength(2);
  });
});

describe("parseProductPage: a product name that itself ends in a pack size and a code", () => {
  const url =
    "https://uk.store.example.com/products/m2-5-stainless-steel-flat-washer";
  const page = parseProductPage(fixture("repeated-name.html"), url, {
    isBundle: bambuAdapter.isBundleVariant,
  });

  it("uses the variant title alone as the name", () => {
    expect(page.variants.map((v) => v.name)).toEqual([
      "M2.5x5x0.5 Stainless Steel Flat Washer (100PCS) - AC001",
      "M2.5x6x0.5 Stainless Steel Flat Washer (100PCS) - AC002",
    ]);
    expect(page.variants[0]).toMatchObject({
      productCode: "AC001",
      packQty: 100,
    });
  });

  it("keeps the whole name when the variant title is not a printed name of its own", () => {
    const html = fixture("repeated-name.html").replace(
      'M2.5x5x0.5 Stainless Steel Flat Washer (100PCS) - AC001",\n      "offers',
      'Bundle",\n      "offers',
    );
    const other = parseProductPage(html, url);
    expect(other.variants[0]?.name).toBe(
      "M2.5 Stainless Steel Flat Washer (100PCS) - AC001 - Bundle",
    );
  });
});

describe("chooseVariant: a designation (bearings)", () => {
  const variant = (name: string, id: string) => ({
    name,
    variantId: id,
    url: `https://uk.store.example.com/products/bearings?id=${id}`,
    productCode: null,
    packQty: null,
    priceMinor: null,
    currency: null,
    available: null,
    imageUrl: null,
  });
  const variants = [
    variant("Steel Deep Groove Ball Bearings - 608-2RS (2PCS)", "1"),
    variant("Steel Deep Groove Ball Bearings - 6202ZZ (2PCS)", "2"),
    variant("Steel Deep Groove Ball Bearings - 6203ZZ (2PCS)", "3"),
  ];

  it("takes the one variant whose title holds the designation whole", () => {
    expect(
      chooseVariant(variants, { designations: ["6202ZZ"] })?.variantId,
    ).toBe("2");
    expect(
      chooseVariant(variants, { designations: ["6202zz"] })?.variantId,
    ).toBe("2");
    // However the hyphen is written.
    expect(
      chooseVariant(variants, { designations: ["608 2RS"] })?.variantId,
    ).toBe("1");
    expect(
      chooseVariant(variants, { designations: ["6082RS"] })?.variantId,
    ).toBe("1");
    expect(chooseVariant(variants, { spec: "608-2RS" })?.variantId).toBe("1");
  });

  it("does not take a part of a designation, or one that two variants hold", () => {
    expect(chooseVariant(variants, { designations: ["6202"] })).toBeNull();
    expect(chooseVariant(variants, { designations: ["620"] })).toBeNull();
    const twin = [...variants, variant("Bearings 6202ZZ (10PCS)", "4")];
    expect(chooseVariant(twin, { designations: ["6202ZZ"] })).toBeNull();
  });

  it("does not override a code the page does not carry", () => {
    expect(
      chooseVariant(variants, {
        productCode: "ZZ999",
        designations: ["6202ZZ"],
      }),
    ).toBeNull();
  });
});

describe("chooseVariant: a diameter prefix", () => {
  const variant = (name: string, id: string, packQty: number | null) => ({
    name,
    variantId: id,
    url: `https://uk.store.example.com/products/round-magnet?id=${id}`,
    productCode: null,
    packQty,
    priceMinor: null,
    currency: null,
    available: null,
    imageUrl: null,
  });
  const variants = [
    variant("D3x1 mm Round Magnet (20PCS) - CA001", "1", 20),
    variant("D5x2 mm Round Magnet (20PCS) - CA003", "2", 20),
  ];

  it("reads D5x2 as the size 5x2, however the wanted size is written", () => {
    for (const spec of ["D5x2", "5x2", "5x2mm", "D5x2 mm", "5×2"]) {
      expect(chooseVariant(variants, { spec })?.variantId, spec).toBe("2");
    }
    expect(chooseVariant(variants, { spec: "D4x2" })).toBeNull();
  });
});

describe("the AA175 bag's page: variants named '<size> BHCS Machine Screw (10PCS) - <code>'", () => {
  const url = "https://uk.store.example.com/products/m4-bhcs-machine-screw";
  const page = parseProductPage(fixture("bhcs-variants.html"), url, {
    isAllowedHost: onStore,
    isBundle: bambuAdapter.isBundleVariant,
  });

  it("reads each variant's name, code and pack", () => {
    expect(page.productName).toBe("M4 BHCS Machine Screw");
    expect(page.variants.map((v) => v.productCode)).toEqual([
      "AA174",
      "AA175",
      "AA176",
      "AA177",
      // The page's "Add All To Cart" variant is a bundle, not a part.
    ]);
    expect(page.variants[1]).toMatchObject({
      name: "M4x10 BHCS Machine Screw (10PCS) - AA175",
      productCode: "AA175",
      packQty: 10,
      variantId: "41000000000012",
    });
  });

  it("chooses AA175 by its code in either printed form, by its size, and not the bundle", () => {
    for (const hints of [
      { productCode: "AA175" },
      { productCode: "B-AA175" },
      { spec: "M4x10" },
      { spec: "M4×10" },
      { spec: "m4 x 10", packQty: 10 },
    ]) {
      expect(
        chooseVariant(page.variants, hints)?.variantId,
        JSON.stringify(hints),
      ).toBe("41000000000012");
    }
    expect(chooseVariant(page.variants, { spec: "M4x1" })).toBeNull();
    expect(chooseVariant(page.variants, { productCode: "ZH084" })).toBeNull();
  });
});
