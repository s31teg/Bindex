import { describe, expect, it } from "vitest";
import {
  cleanStoreUrl,
  InvalidUrlError,
  isTrackingParam,
  tryCleanStoreUrl,
  variantIdFromUrl,
} from "./url-clean";

describe("cleanStoreUrl", () => {
  const base = "https://shop.example.com/products/heat-insert-nut";

  it.each([
    [`${base}?utm_source=mail&utm_medium=x`, base],
    [`${base}?gclid=abc`, base],
    [`${base}?fbclid=abc&msclkid=1&srsltid=2&oseid=3`, base],
    [`${base}?ls=1&from=home&ref=x&tag=y&aff=z&affiliate=q&aff_id=7`, base],
    [`${base}?UTM_Campaign=x&GCLID=1`, base],
    [`${base}?id=48123&utm_source=mail`, `${base}?id=48123`],
    [`${base}?utm_source=mail&id=48123&ref=x`, `${base}?id=48123`],
    [`${base}?color=red&id=9&sort=asc`, `${base}?color=red&id=9&sort=asc`],
    [`${base}?id=48123#reviews`, `${base}?id=48123`],
    [`${base}#top`, base],
    [`HTTPS://Shop.Example.COM/products/heat-insert-nut?id=1`, `${base}?id=1`],
    [`  ${base}?id=1  `, `${base}?id=1`],
    [
      `http://shop.example.com/a?q=a%20b&utm_x=1`,
      "http://shop.example.com/a?q=a%20b",
    ],
    [`https://user:secret@shop.example.com/a`, "https://shop.example.com/a"],
    [`${base}?referral=1&format=x`, `${base}?referral=1&format=x`],
    [`${base}?`, base],
  ])("%s", (input, expected) => {
    expect(cleanStoreUrl(input)).toBe(expected);
  });

  it("is idempotent", () => {
    const once = cleanStoreUrl(`${base}?id=3&utm_source=a#x`);
    expect(cleanStoreUrl(once)).toBe(once);
  });

  it.each([
    "ftp://shop.example.com/a",
    "javascript:alert(1)",
    "mailto:a@example.com",
    "not a url",
    "",
    "/relative/path",
    "data:text/html,hi",
  ])("rejects %j", (input) => {
    expect(() => cleanStoreUrl(input)).toThrow(InvalidUrlError);
    expect(tryCleanStoreUrl(input)).toBeNull();
  });
});

describe("isTrackingParam", () => {
  it("recognises tracking names and keeps product ones", () => {
    for (const name of ["utm_term", "aff_code", "ref", "tag", "srsltid"]) {
      expect(isTrackingParam(name)).toBe(true);
    }
    for (const name of ["id", "variant", "affinity", "reference", "page"]) {
      expect(isTrackingParam(name)).toBe(false);
    }
  });
});

describe("variantIdFromUrl", () => {
  it("reads id when present", () => {
    expect(variantIdFromUrl("https://shop.example.com/p?id=42")).toBe("42");
    expect(variantIdFromUrl("https://shop.example.com/p")).toBeNull();
    expect(variantIdFromUrl("nonsense")).toBeNull();
  });
});
