import { describe, expect, it } from "vitest";
import { buildTables, type TableMember } from "@/lib/variant-table";
import { parseInventoryQuery } from "./query";
import {
  categoryItems,
  chipItems,
  narrowingLine,
  noCountedItemsLine,
  noResultsFor,
  resultsText,
  sizeItems,
  tableLegends,
  tooManyLine,
} from "./view";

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

describe("categoryItems", () => {
  const chips = [
    { key: "machine-screw", label: "Machine screws", count: 19 },
    { key: "nut", label: "Nuts", count: 1 },
    {
      key: "plastic-storage-boxes-and-organisers",
      label: "Plastic storage boxes and organisers",
      count: 3,
    },
    { key: "_none", label: "No category", count: 40 },
  ];

  it("starts with All categories, then each chip with its count named", () => {
    const items = categoryItems(parseInventoryQuery({}), chips);
    expect(items.map((i) => i.label)).toEqual([
      "All categories",
      "Machine screws",
      "Nuts",
      "Plastic storage boxes a\u2026",
      "No category",
    ]);
    expect(items[1]).toMatchObject({
      value: "machine-screw",
      detail: "19",
      detailLabel: "19 items",
    });
    expect(items[2]).toMatchObject({ detail: "1", detailLabel: "1 item" });
    expect(items[0]).not.toHaveProperty("detail");
    expect(items[0]).toMatchObject({ value: "all" });
  });

  it("cuts a long label in the string and keeps its spoken name whole", () => {
    const long = categoryItems(parseInventoryQuery({}), chips)[3];
    expect(long?.label).toHaveLength(24);
    expect(long).toMatchObject({
      spokenLabel: "Plastic storage boxes and organisers",
    });
  });

  it("links reset the page and the item and keep q, the tab and the size", () => {
    const query = parseInventoryQuery({
      q: "nut",
      filter: "low",
      size: "M3",
      pages: "3",
      item: "7K2Q9X",
      category: "nut",
    });
    const items = categoryItems(query, chips);
    expect(items[1]?.href).toBe(
      "/inventory?q=nut&filter=low&category=machine-screw&size=M3",
    );
    expect(items[4]?.href).toBe(
      "/inventory?q=nut&filter=low&category=_none&size=M3",
    );
    // All categories clears the category and nothing else.
    expect(items[0]?.href).toBe("/inventory?q=nut&filter=low&size=M3");
  });

  it("tabs and sizes keep the category", () => {
    const query = parseInventoryQuery({
      category: "machine-screw",
      pages: "2",
      item: "7K2Q9X",
    });
    expect(
      chipItems(query, { low: 1, out: 1 }).find((i) => i.value === "low")?.href,
    ).toBe("/inventory?filter=low&category=machine-screw");
    expect(sizeItems(query, sizes)[1]?.href).toBe(
      "/inventory?category=machine-screw&size=M3",
    );
    expect(sizeItems(query, sizes)[0]?.href).toBe(
      "/inventory?category=machine-screw",
    );
  });
});

describe("noResultsFor with a category", () => {
  const query = (params: Record<string, string>) =>
    parseInventoryQuery({ category: "machine-screw", ...params });
  const label = "Machine screws";

  it("a search names the category and the size", () => {
    const empty = noResultsFor(query({ q: "zz" }), label);
    expect(empty.title).toBe("No results for \u201czz\u201d in Machine screws");
    expect(empty.body).toBe(
      "Check the spelling, or search by size, code or supplier code.",
    );
    expect(empty.actionLabel).toBe("Clear search");
    expect(empty.actionHref).toBe("/inventory?category=machine-screw");
    expect(noResultsFor(query({ q: "zz", size: "M6" }), label).title).toBe(
      "No results for \u201czz\u201d in Machine screws, M6",
    );
    // With a size and no category it reads " in M6" as it always did.
    expect(
      noResultsFor(parseInventoryQuery({ q: "zz", size: "M6" })).title,
    ).toBe("No results for \u201czz\u201d in M6");
  });

  it("a size in a category clears only the size", () => {
    expect(noResultsFor(query({ size: "M6", filter: "low" }), label)).toEqual({
      title: "Nothing here",
      body: "No M6 item in Machine screws matches this filter.",
      actionLabel: "Show all sizes",
      actionHref: "/inventory?filter=low&category=machine-screw",
    });
  });

  it("a tab in a category clears only the tab", () => {
    expect(noResultsFor(query({ filter: "out" }), label)).toEqual({
      title: "Nothing here",
      body: "No item in Machine screws matches this filter.",
      actionLabel: "Show everything",
      actionHref: "/inventory?category=machine-screw",
    });
  });

  it("an empty category leaves the category", () => {
    expect(noResultsFor(query({}), label)).toEqual({
      title: "Nothing here",
      body: "No item is in Machine screws now.",
      actionLabel: "Show all categories",
      actionHref: "/inventory",
    });
  });

  it("an unknown category is named by its key", () => {
    expect(noResultsFor(query({ category: "adhesive" })).body).toBe(
      "No item is in adhesive now.",
    );
  });
});

describe("narrowingLine", () => {
  it("says what narrows the view, in the five sentences", () => {
    const line = (params: Record<string, string>) =>
      narrowingLine(parseInventoryQuery(params));
    expect(line({ q: "m3 12" })).toBe(
      "Only items that match \u201cm3 12\u201d.",
    );
    expect(line({ filter: "low" })).toBe("Only low items.");
    expect(line({ filter: "out" })).toBe("Only items that are out.");
    expect(line({ q: "m3", filter: "low" })).toBe(
      "Only low items that match \u201cm3\u201d.",
    );
    expect(line({ q: "m3", filter: "out" })).toBe(
      "Only items that are out and match \u201cm3\u201d.",
    );
  });

  it("is null when nothing narrows, and the Parts and Tools tabs do not", () => {
    expect(narrowingLine(parseInventoryQuery({}))).toBeNull();
    expect(narrowingLine(parseInventoryQuery({ filter: "parts" }))).toBeNull();
    expect(narrowingLine(parseInventoryQuery({ filter: "tools" }))).toBeNull();
  });
});

describe("tableLegends", () => {
  const member = (name: string, spec: string, id: string): TableMember => ({
    id,
    code: null,
    kind: "part",
    name,
    spec,
    material: null,
    pictureChoice: null,
    quantity: 5,
    minQty: null,
    state: "ok",
    place: null,
    placeCount: 0,
  });
  const screws = [
    member("BHCS Machine Screw", "M3\u00d76", "a"),
    member("SHCS Machine Screw", "M3\u00d78", "b"),
  ];

  it("puts each line once, under the first table that has that kind of mark", () => {
    const first = buildTables(screws, {
      narrowed: false,
      elsewhere: new Set(),
    });
    const nuts = buildTables(
      [member("Hex Nut", "M3", "c"), member("Nyloc Nut", "M4", "d")],
      { narrowed: false, elsewhere: new Set() },
    );
    const legends = tableLegends([...first, ...nuts]);
    expect(legends).toEqual([["\u2013 means none in this table."], []]);
  });

  it("explains the two dots", () => {
    const narrowed = buildTables(screws, {
      narrowed: true,
      elsewhere: new Set(),
    });
    expect(tableLegends(narrowed)).toEqual([
      ["\u00b7 means none among these results."],
    ]);
    const elsewhere = buildTables(screws, {
      narrowed: false,
      elsewhere: new Set(["machine-screw|M3|plain|8|bhcs"]),
    });
    // SHCS x6 is a dash (nothing reads as it); BHCS x8 is held by an item elsewhere.
    expect(tableLegends(elsewhere)).toEqual([
      [
        "\u2013 means none in this table.",
        "\u00b7 means you have it, under another category.",
      ],
    ]);
  });

  it("a table with no empty crossing has no line", () => {
    const full = buildTables(
      [
        member("BHCS Machine Screw", "M3\u00d76", "a"),
        member("SHCS Machine Screw", "M3\u00d76", "b"),
      ],
      { narrowed: false, elsewhere: new Set() },
    );
    expect(tableLegends(full)).toEqual([[]]);
  });
});

describe("tooManyLine", () => {
  it("asks for a size or a search only when one is not already there", () => {
    const base = "812 items in Machine screws: too many to show as tables.";
    expect(tooManyLine(812, "Machine screws", { q: "", size: null })).toBe(
      `${base} Choose a size or search to see fewer.`,
    );
    expect(tooManyLine(812, "Machine screws", { q: "", size: "M5" })).toBe(
      `${base} Search to see fewer.`,
    );
    expect(tooManyLine(812, "Machine screws", { q: "m5", size: null })).toBe(
      `${base} Choose a size to see fewer.`,
    );
    expect(tooManyLine(812, "Machine screws", { q: "m5", size: "M5" })).toBe(
      base,
    );
  });
});

describe("resultsText", () => {
  it("counts items as it always did", () => {
    expect(resultsText(0)).toBe("0 results");
    expect(resultsText(1)).toBe("1 result");
    expect(resultsText(12)).toBe("12 results");
  });

  it("adds the places of the Loose contents block", () => {
    expect(resultsText(2, 1)).toBe("3 results");
    expect(resultsText(0, 1)).toBe("1 result");
    expect(resultsText(0, 2)).toBe("2 results");
  });
});

describe("noCountedItemsLine", () => {
  it("names the search", () => {
    expect(noCountedItemsLine("power bank")).toBe(
      "No counted items match \u201cpower bank\u201d.",
    );
  });
});
