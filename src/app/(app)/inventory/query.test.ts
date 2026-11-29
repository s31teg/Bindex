import { describe, expect, it } from "vitest";
import {
  filterToSearch,
  inventoryHref,
  MAX_PAGES,
  parseInventoryQuery,
} from "./query";

describe("parseInventoryQuery", () => {
  it("defaults to everything, one page, nothing selected", () => {
    expect(parseInventoryQuery({})).toEqual({
      q: "",
      filter: "all",
      category: null,
      size: null,
      pages: 1,
      item: null,
    });
  });

  it("reads the search, the filter, the pages and the open item", () => {
    expect(
      parseInventoryQuery({
        q: "  m3 ",
        filter: "low",
        size: "M3",
        pages: "3",
        item: "7k2q-9x",
      }),
    ).toEqual({
      q: "m3",
      filter: "low",
      category: null,
      size: "M3",
      pages: 3,
      item: "7K2Q9X",
    });
  });

  it("reads category as a key or _none", () => {
    expect(parseInventoryQuery({ category: "machine-screw" }).category).toBe(
      "machine-screw",
    );
    expect(parseInventoryQuery({ category: "_none" }).category).toBe("_none");
    // A typed spelling is folded to its key, so a link written by hand still lands.
    expect(parseInventoryQuery({ category: "Machine Screws" }).category).toBe(
      "machine-screw",
    );
    expect(parseInventoryQuery({ category: "Adhesives" }).category).toBe(
      "adhesive",
    );
    for (const category of ["", "  ", "!!!"]) {
      expect(parseInventoryQuery({ category }).category).toBeNull();
    }
    expect(parseInventoryQuery({}).category).toBeNull();
    expect(parseInventoryQuery({ category: ["nut", "washer"] }).category).toBe(
      "nut",
    );
  });

  it("falls back for values it does not know", () => {
    const query = parseInventoryQuery({
      filter: "weird",
      pages: "-4",
      item: "not a code",
    });
    expect(query).toMatchObject({ filter: "all", pages: 1, item: null });
    expect(parseInventoryQuery({ pages: "9999" }).pages).toBe(MAX_PAGES);
    expect(parseInventoryQuery({ pages: "x" }).pages).toBe(1);
  });

  it("reads a size and ignores one that is not a thread size", () => {
    expect(parseInventoryQuery({ size: "M3" }).size).toBe("M3");
    expect(parseInventoryQuery({ size: "m3" }).size).toBe("M3");
    expect(parseInventoryQuery({ size: "3" }).size).toBe("M3");
    expect(parseInventoryQuery({ size: "M2.50" }).size).toBe("M2.5");
    for (const size of ["M3x8", "M300", "608", "", "bogus"]) {
      expect(parseInventoryQuery({ size }).size).toBeNull();
    }
  });

  it("takes the first of a repeated parameter", () => {
    expect(parseInventoryQuery({ q: ["a", "b"] }).q).toBe("a");
  });
});

describe("inventoryHref", () => {
  const base = parseInventoryQuery({ q: "m3", filter: "parts" });

  it("leaves out defaults", () => {
    expect(inventoryHref(parseInventoryQuery({}))).toBe("/inventory");
  });

  it("keeps the search and filter and changes what is asked", () => {
    expect(inventoryHref(base, { pages: 2 })).toBe(
      "/inventory?q=m3&filter=parts&pages=2",
    );
    expect(inventoryHref(base, { filter: "all", item: "7K2Q9X" })).toBe(
      "/inventory?q=m3&item=7K2Q9X",
    );
  });

  it("writes q, filter, size, pages and item in that order, and leaves size out when null", () => {
    const all = parseInventoryQuery({
      q: "nut",
      filter: "low",
      size: "M3",
      pages: "2",
      item: "7K2Q9X",
    });
    expect(inventoryHref(all)).toBe(
      "/inventory?q=nut&filter=low&size=M3&pages=2&item=7K2Q9X",
    );
    expect(inventoryHref(all, { size: null })).toBe(
      "/inventory?q=nut&filter=low&pages=2&item=7K2Q9X",
    );
    expect(inventoryHref(parseInventoryQuery({ size: "M2.5" }))).toBe(
      "/inventory?size=M2.5",
    );
  });

  it("writes q, filter, category, size, pages, item in that order", () => {
    const all = parseInventoryQuery({
      q: "nut",
      filter: "low",
      category: "machine-screw",
      size: "M3",
      pages: "2",
      item: "7K2Q9X",
    });
    expect(inventoryHref(all)).toBe(
      "/inventory?q=nut&filter=low&category=machine-screw&size=M3&pages=2&item=7K2Q9X",
    );
    expect(inventoryHref(all, { category: null })).toBe(
      "/inventory?q=nut&filter=low&size=M3&pages=2&item=7K2Q9X",
    );
    expect(inventoryHref(parseInventoryQuery({}), { category: "_none" })).toBe(
      "/inventory?category=_none",
    );
  });

  it("encodes what was typed", () => {
    expect(inventoryHref(base, { q: "a&b c" })).toContain("q=a%26b+c");
  });
});

describe("filterToSearch", () => {
  it("maps each chip to what the search takes", () => {
    expect(filterToSearch("all")).toEqual({});
    expect(filterToSearch("parts")).toEqual({ kind: "part" });
    expect(filterToSearch("tools")).toEqual({ kind: "tool" });
    expect(filterToSearch("low")).toEqual({ state: "low" });
    expect(filterToSearch("out")).toEqual({ state: "out" });
  });
});
