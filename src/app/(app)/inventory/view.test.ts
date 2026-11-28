import { describe, expect, it } from "vitest";
import { parseInventoryQuery } from "./query";
import { chipItems, noResultsFor, sizeItems } from "./view";

const sizes = [
  { size: "M3", count: 18 },
  { size: "M4", count: 1 },
];

describe("sizeItems", () => {
  it("starts with All sizes, then each size with its count", () => {
    const items = sizeItems(parseInventoryQuery({}), sizes);
    expect(items.map((i) => i.label)).toEqual(["All sizes", "M3", "M4"]);
    expect(items[1]).toMatchObject({
      value: "M3",
      detail: "18",
      detailLabel: "18 items",
    });
    expect(items[2]).toMatchObject({ detail: "1", detailLabel: "1 item" });
    expect(items[0]).not.toHaveProperty("detail");
  });

  it("links keep the search and the tab and start again at the first page with no item open", () => {
    const query = parseInventoryQuery({
      q: "nut",
      filter: "low",
      pages: "3",
      item: "7K2Q9X",
      size: "M4",
    });
    const items = sizeItems(query, sizes);
    expect(items[1]?.href).toBe("/inventory?q=nut&filter=low&size=M3");
    expect(items[0]?.href).toBe("/inventory?q=nut&filter=low");
  });
});

describe("chipItems", () => {
  it("the tab links keep the size and the search, and reset the page and the item", () => {
    const query = parseInventoryQuery({
      q: "nut",
      size: "M3",
      pages: "2",
      item: "7K2Q9X",
    });
    const items = chipItems(query, {
      all: 5,
      parts: 4,
      tools: 1,
      low: 2,
      out: 1,
    });
    expect(items.map((i) => i.label)).toEqual([
      "All",
      "Parts",
      "Tools",
      "Low 2",
      "Out 1",
    ]);
    expect(items.find((i) => i.value === "low")?.href).toBe(
      "/inventory?q=nut&filter=low&size=M3",
    );
    expect(items.find((i) => i.value === "all")?.href).toBe(
      "/inventory?q=nut&size=M3",
    );
  });
});

describe("noResultsFor", () => {
  it("with a size and no search says no item of that size matches, and shows all sizes keeping the tab", () => {
    const empty = noResultsFor(
      parseInventoryQuery({ size: "M6", filter: "out" }),
    );
    expect(empty).toEqual({
      title: "Nothing here",
      body: "No M6 item matches this filter.",
      actionLabel: "Show all sizes",
      actionHref: "/inventory?filter=out",
    });
  });

  it("with a search and a size names the size in the title and clears only the search", () => {
    const empty = noResultsFor(
      parseInventoryQuery({ q: "hex", size: "M4", filter: "parts" }),
    );
    expect(empty.title).toBe("No results for \u201chex\u201d in M4");
    expect(empty.actionLabel).toBe("Clear search");
    expect(empty.actionHref).toBe("/inventory?filter=parts&size=M4");
  });

  it("with a search and no size is as before", () => {
    const empty = noResultsFor(parseInventoryQuery({ q: "hex" }));
    expect(empty.title).toBe("No results for \u201chex\u201d");
    expect(empty.body).toBe(
      "Check the spelling, or search by size, code or supplier code.",
    );
    expect(empty.actionHref).toBe("/inventory");
  });

  it("with neither is as before", () => {
    expect(noResultsFor(parseInventoryQuery({ filter: "low" }))).toEqual({
      title: "Nothing here",
      body: "No item matches this filter.",
      actionLabel: "Show everything",
      actionHref: "/inventory",
    });
  });
});
