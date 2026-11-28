import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type BoxCompartment,
  boxSummary,
  compartmentState,
  compartmentsIn,
  findCompartment,
  growSelection,
  holdingText,
  itemHref,
  itemLabel,
  keepTogether,
  placeHref,
  rectName,
  tileCode,
  toMapCompartments,
  unionSpan,
} from "./model";

const item = (state: "ok" | "low" | "out", qty = 5, itemId?: string) => ({
  itemId: itemId ?? `i-${state}-${qty}`,
  name: "Heat-set insert",
  spec: "M3×5×4",
  qty,
  minQty: 10,
  state,
  unit: "pcs",
  kind: "part" as const,
  href: "/i/7K2Q9X",
});

const cell = (
  name: string,
  rowIdx: number,
  colIdx: number,
  items: BoxCompartment["items"] = [],
  rowSpan = 1,
  colSpan = 1,
): BoxCompartment => ({
  id: `id-${name}`,
  code: `C${name}`.padEnd(6, "0"),
  name,
  rowIdx,
  colIdx,
  rowSpan,
  colSpan,
  items,
});

describe("holdingText", () => {
  it("says empty, then counts, then low and out in words", () => {
    expect(holdingText({ itemCount: 0, lowCount: 0, outCount: 0 })).toBe(
      "Empty",
    );
    expect(holdingText({ itemCount: 1, lowCount: 0, outCount: 0 })).toBe(
      "1 item",
    );
    expect(holdingText({ itemCount: 9, lowCount: 1, outCount: 2 })).toBe(
      "9 items · 1 low · 2 out",
    );
  });
});

describe("links and tiles", () => {
  it("links by short code, falling back to the id", () => {
    expect(placeHref({ code: "AZEQDG", id: "x" })).toBe("/places/AZEQDG");
    expect(placeHref({ code: null, id: "x" })).toBe("/places/x");
    expect(itemHref({ code: "7K2Q9X", id: "x" })).toBe("/i/7K2Q9X");
    expect(itemHref({ code: null, id: "x" })).toBe("/i/x");
  });

  it("makes a tile from the kind and the number in the name", () => {
    expect(tileCode("drawer", "Drawer 2")).toBe("D2");
    expect(tileCode("cabinet", "Tool cabinet")).toBe("C");
    expect(tileCode("box", "Box 01")).toBe("B01");
    expect(tileCode("other", "Wall rack")).toBe("W");
  });
});

describe("compartment state", () => {
  it("is empty without items, low when any is low, occupied when any is in stock, else out", () => {
    expect(compartmentState([])).toBe("empty");
    expect(compartmentState([item("ok"), item("low")])).toBe("low");
    expect(compartmentState([item("out", 0), item("ok")])).toBe("occupied");
    expect(compartmentState([item("out", 0)])).toBe("out");
  });

  it("names a cell by its spec, or its name when it has none", () => {
    expect(itemLabel({ name: "Hex nut", spec: "M3" })).toBe("M3");
    expect(itemLabel({ name: "Flush cutters", spec: null })).toBe(
      "Flush cutters",
    );
    expect(itemLabel({ name: "Flush cutters", spec: " " })).toBe(
      "Flush cutters",
    );
  });

  it("draws one item with its quantity and name, several as a count", () => {
    const [a, b, c] = toMapCompartments([
      cell("A1", 0, 0, [item("ok", 132)]),
      cell("B1", 0, 1, [item("ok", 1), item("low", 2)]),
      cell("C1", 0, 2),
    ]);
    expect(a).toMatchObject({
      state: "occupied",
      quantity: 132,
      itemName: "Heat-set insert M3×5×4",
    });
    expect(b).toMatchObject({
      state: "low",
      itemName: "2 items: Heat-set insert M3×5×4, Heat-set insert M3×5×4",
    });
    expect(b?.quantity).toBeUndefined();
    expect(c).toMatchObject({ state: "empty" });
  });

  describe("the words of a cell", () => {
    const hexNut = {
      ...item("ok", 20),
      name: "Hex Nut",
      spec: "M3",
    };

    it("one item gives its size and name, a count of 1, the quantity and the spoken name", () => {
      const [a] = toMapCompartments([cell("A5", 4, 0, [hexNut])]);
      expect(a).toMatchObject({
        words: { size: "M3", name: "Hex Nut" },
        itemCount: 1,
        quantity: 20,
        itemName: "Hex Nut M3",
      });
    });

    it("one item carries its material and kind for the picture; several carry none", () => {
      const [one, many] = toMapCompartments([
        cell("A1", 0, 0, [{ ...hexNut, material: "Carbon Steel" }]),
        cell("B1", 0, 1, [hexNut, { ...hexNut, itemId: "other" }]),
      ]);
      expect(one?.words).toEqual({
        size: "M3",
        name: "Hex Nut",
        material: "Carbon Steel",
        kind: "part",
      });
      expect(many?.words).toEqual({ size: "M3", name: "Hex Nut" });
    });

    it("an item without a size, or with a blank one, has size null", () => {
      const [a, b] = toMapCompartments([
        cell("A1", 0, 0, [{ ...hexNut, spec: null }]),
        cell("B1", 0, 1, [{ ...hexNut, spec: "  " }]),
      ]);
      expect(a?.words).toMatchObject({ size: null, name: "Hex Nut" });
      expect(b?.words).toMatchObject({ size: null, name: "Hex Nut" });
      expect(a?.itemName).toBe("Hex Nut");
      expect(b?.itemName).toBe("Hex Nut");
    });

    it("a size is trimmed", () => {
      const [a] = toMapCompartments([
        cell("A1", 0, 0, [{ ...hexNut, spec: " M3×8 " }]),
      ]);
      expect(a?.words?.size).toBe("M3×8");
    });

    it("several items give the first one's words, the count, no quantity and every name spoken", () => {
      const washer = { ...item("ok", 4, "w"), name: "Washer", spec: "M5" };
      const nut = { ...hexNut, spec: "M5" };
      const [a] = toMapCompartments([cell("E3", 2, 4, [nut, washer])]);
      expect(a).toMatchObject({
        words: { size: "M5", name: "Hex Nut" },
        itemCount: 2,
        itemName: "2 items: Hex Nut M5, Washer M5",
      });
      expect(a?.quantity).toBeUndefined();
    });

    it("an empty compartment has no words and no count", () => {
      const [a] = toMapCompartments([cell("D1", 0, 3)]);
      expect(a?.words).toBeUndefined();
      expect(a?.itemCount).toBeUndefined();
      expect(a?.itemName).toBeUndefined();
    });
  });
});

describe("an item kept in several places", () => {
  // 10 here (at the minimum of 10), 142 in all: the item is in stock, so the
  // cell and the box summary take its state, and the cell shows 10.
  const here = item("ok", 10);

  it("draws the cell occupied with this place's quantity, not low", () => {
    const [a] = toMapCompartments([cell("A1", 0, 0, [here])]);
    expect(a).toMatchObject({ state: "occupied", quantity: 10 });
  });

  it("is not counted low in the box summary", () => {
    expect(boxSummary([here, item("ok", 50)])).toBe("2 parts");
    expect(boxSummary([here, item("low", 2)])).toBe("2 parts · 1 low");
    // The same item in both rows is one part.
    expect(boxSummary([here, item("ok", 50, here.itemId)])).toBe("1 part");
  });
});

describe("findCompartment", () => {
  const all = [cell("A1", 0, 0), cell("B2", 1, 1)];
  it("finds by short code in any case, by cell name or by id", () => {
    expect(findCompartment(all, all[1]?.code?.toLowerCase())?.name).toBe("B2");
    expect(findCompartment(all, "a1")?.name).toBe("A1");
    expect(findCompartment(all, "id-B2")?.name).toBe("B2");
    expect(findCompartment(all, "ZZ")).toBeUndefined();
    expect(findCompartment(all, null)).toBeUndefined();
  });
});

describe("boxSummary", () => {
  it("reads like the design: 9 parts · 1 low", () => {
    const items = [
      ...Array.from({ length: 8 }, (_, n) => item("ok", 5, `i-${n}`)),
      item("low"),
    ];
    expect(boxSummary(items)).toBe("9 parts · 1 low");
    expect(boxSummary([item("out", 0)])).toBe("1 part · 1 out");
    expect(boxSummary([])).toBe("Nothing in it yet");
  });

  it("counts an item kept in two compartments once: parts, low and out", () => {
    expect(boxSummary([item("ok", 5, "a"), item("ok", 7, "a")])).toBe("1 part");
    expect(boxSummary([item("low", 2, "a"), item("low", 3, "a")])).toBe(
      "1 part · 1 low",
    );
    expect(
      boxSummary([
        item("out", 0, "a"),
        item("out", 0, "a"),
        item("low", 1, "b"),
      ]),
    ).toBe("2 parts · 1 low · 1 out");
  });
});

describe("selecting a rectangle to merge", () => {
  const grid = [
    cell("A1", 0, 0),
    cell("B1", 0, 1),
    cell("C1", 0, 2),
    cell("A2", 1, 0),
    cell("B2-C3", 1, 1, [], 2, 2),
    cell("A3", 2, 0),
  ];

  it("grows to cover each tapped cell", () => {
    const first = growSelection(null, grid[0] as BoxCompartment, grid);
    expect(rectName(first)).toBe("A1");
    const next = growSelection(first, grid[3] as BoxCompartment, grid);
    expect(rectName(next)).toBe("A1-A2");
    expect(compartmentsIn(next, grid).map((c) => c.name)).toEqual(["A1", "A2"]);
  });

  it("takes in a merged compartment the rectangle cuts through", () => {
    const rect = growSelection(
      growSelection(null, grid[1] as BoxCompartment, grid),
      grid[4] as BoxCompartment,
      grid,
    );
    expect(rectName(rect)).toBe("B1-C3");
    const cut = growSelection(
      { rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 1 },
      grid[1] as BoxCompartment,
      [...grid.slice(0, 4), grid[4] as BoxCompartment],
    );
    expect(rectName(cut)).toBe("A1-B1");
  });

  it("unions two spans", () => {
    expect(
      unionSpan(
        { rowIdx: 2, colIdx: 1, rowSpan: 1, colSpan: 1 },
        { rowIdx: 0, colIdx: 3, rowSpan: 2, colSpan: 1 },
      ),
    ).toEqual({ rowIdx: 0, colIdx: 1, rowSpan: 3, colSpan: 3 });
    expect(compartmentsIn(null, grid)).toEqual([]);
  });
});

describe("item and place links resolve to real routes", () => {
  // Every page.tsx under src/app as a path pattern: route groups drop out and
  // [param] matches one segment.
  const routes = (() => {
    const root = join(process.cwd(), "src/app");
    const found: RegExp[] = [];
    const walk = (dir: string, segments: string[]) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          const name = entry.name;
          const isGroup = name.startsWith("(") && name.endsWith(")");
          walk(join(dir, name), isGroup ? segments : [...segments, name]);
        } else if (entry.name === "page.tsx") {
          const pattern = segments
            .map((s) => (s.startsWith("[") ? "[^/]+" : s))
            .join("/");
          found.push(new RegExp(`^/${pattern}$`));
        }
      }
    };
    walk(root, []);
    return found;
  })();
  const resolves = (href: string) => routes.some((r) => r.test(href));

  it("sends an item to its page, by code or by id", () => {
    expect(resolves(itemHref({ code: "A4FAH5", id: "x" }))).toBe(true);
    expect(resolves(itemHref({ code: null, id: "3f2c" }))).toBe(true);
  });

  it("sends a place to its page", () => {
    expect(resolves(placeHref({ code: "BQQW6D", id: "x" }))).toBe(true);
    expect(resolves(placeHref({ code: null, id: "x" }))).toBe(true);
  });

  it("does not resolve the old /inventory/<code> address", () => {
    expect(resolves("/inventory/A4FAH5")).toBe(false);
  });
});

describe("keepTogether", () => {
  it("makes the hyphen of a merged range unbreakable", () => {
    expect(keepTogether("E3-F4")).toBe("E3\u2011F4");
    expect(keepTogether("B2")).toBe("B2");
    expect(keepTogether("Box 01 / E3-F4")).toBe("Box 01 / E3\u2011F4");
  });

  it("leaves a dash that is not between two code characters", () => {
    expect(keepTogether("- x -")).toBe("- x -");
  });
});
