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
      pages: 1,
      item: null,
    });
  });

  it("reads the search, the filter, the pages and the open item", () => {
    expect(
      parseInventoryQuery({
        q: "  m3 ",
        filter: "low",
        pages: "3",
        item: "7k2q-9x",
      }),
    ).toEqual({ q: "m3", filter: "low", pages: 3, item: "7K2Q9X" });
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
