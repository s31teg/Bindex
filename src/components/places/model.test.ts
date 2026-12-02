import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type BoxCompartment,
  boxSummary,
  compartmentState,
  compartmentsIn,
  describeChoice,
  findCompartment,
  type GridCell,
  growSelection,
  hiddenCellNotice,
  holdingText,
  itemHref,
  itemLabel,
  keepTogether,
  kindLabel,
  mergedFromText,
  mergeToast,
  namesWithMore,
  PLACE_KINDS,
  placeHref,
  RESIZE_HELP,
  type ResizeSheetPlan,
  rectName,
  resizeChanged,
  resizeConfirmLabel,
  resizeSheetIntro,
  resizeSheetMerged,
  resizeSheetTitle,
  resizeSheetWarning,
  resizeShrinks,
  resizeStaleText,
  splitToast,
  tapCell,
  tileCode,
  toMapCompartments,
  uncoveredCell,
  undoCall,
  undoLineText,
  undoneMergeToast,
  undoneSplitToast,
  undoStaleText,
  unionSpan,
} from "./model";

const item = (state: "ok" | "low" | "out", qty = 5, itemId?: string) => ({
  itemId: itemId ?? `i-${state}-${qty}`,
  name: "Heat-set insert",
  spec: "M3×5×4",
  pictureChoice: null,
  qty,
  minQty: 10,
  minQtyInForce: 10,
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

describe("the kinds Add place offers", () => {
  it("are Room, Cabinet, Drawer, Shelf, Storage box, Bag, Place in that order", () => {
    expect(PLACE_KINDS).toEqual([
      "room",
      "cabinet",
      "drawer",
      "shelf",
      "storage_box",
      "bag",
      "other",
    ]);
    expect(kindLabel("storage_box")).toBe("Storage box");
    expect(kindLabel("bag")).toBe("Bag");
  });

  it("tiles a bag and a storage box by the first letter and the number", () => {
    expect(tileCode("bag", "Bag 3")).toBe("B3");
    expect(tileCode("storage_box", "Box 07")).toBe("B07");
  });
});

describe("holdingText with bins", () => {
  it("leads with the bins, then the items", () => {
    expect(
      holdingText({ itemCount: 9, lowCount: 1, outCount: 0, binCount: 12 }),
    ).toBe("12 bins · 9 items · 1 low");
    expect(
      holdingText({ itemCount: 1, lowCount: 0, outCount: 0, binCount: 1 }),
    ).toBe("1 bin · 1 item");
    expect(
      holdingText({ itemCount: 0, lowCount: 0, outCount: 0, binCount: 12 }),
    ).toBe("12 bins · no items");
  });

  it("says what it said before for a place with none", () => {
    expect(holdingText({ itemCount: 0, lowCount: 0, outCount: 0 })).toBe(
      "Empty",
    );
    expect(holdingText({ itemCount: 2, lowCount: 0, outCount: 1 })).toBe(
      "2 items · 1 out",
    );
  });
});

describe("holdingText with bags", () => {
  it("leads with a storage box's bags: '4 bags · 3 items · 1 low', '1 bag · no items'", () => {
    expect(
      holdingText({ itemCount: 3, lowCount: 1, outCount: 0, bagCount: 4 }),
    ).toBe("4 bags · 3 items · 1 low");
    expect(
      holdingText({ itemCount: 0, lowCount: 0, outCount: 0, bagCount: 1 }),
    ).toBe("1 bag · no items");
  });

  it("says loose contents after the bags when there are no counted items", () => {
    expect(
      holdingText({
        itemCount: 0,
        lowCount: 0,
        outCount: 0,
        bagCount: 4,
        hasLoose: true,
      }),
    ).toBe("4 bags · loose contents");
  });

  it("is what it was with no bag", () => {
    expect(
      holdingText({ itemCount: 0, lowCount: 0, outCount: 0, bagCount: 0 }),
    ).toBe("Empty");
  });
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

describe("holdingText with loose contents", () => {
  const none = { itemCount: 0, lowCount: 0, outCount: 0 };

  it("says Loose contents where it said Empty", () => {
    expect(holdingText({ ...none, hasLoose: true })).toBe("Loose contents");
    expect(holdingText({ ...none, hasLoose: false })).toBe("Empty");
  });

  it("says loose contents after the bins where it said no items", () => {
    expect(holdingText({ ...none, binCount: 12, hasLoose: true })).toBe(
      "12 bins · loose contents",
    );
    expect(holdingText({ ...none, binCount: 1, hasLoose: true })).toBe(
      "1 bin · loose contents",
    );
    expect(holdingText({ ...none, binCount: 12 })).toBe("12 bins · no items");
  });

  it("leaves a place with counted items as it was", () => {
    expect(
      holdingText({ itemCount: 9, lowCount: 1, outCount: 2, hasLoose: true }),
    ).toBe("9 items · 1 low · 2 out");
    expect(
      holdingText({
        itemCount: 3,
        lowCount: 0,
        outCount: 0,
        binCount: 2,
        hasLoose: true,
      }),
    ).toBe("2 bins · 3 items");
  });
});

describe("the word for a kind of place", () => {
  it("says Storage box and Bag for the two kinds of amendment 44, and the old words as before", () => {
    expect(kindLabel("storage_box")).toBe("Storage box");
    expect(kindLabel("bag")).toBe("Bag");
    expect(kindLabel("box")).toBe("Organiser box");
    expect(kindLabel("other")).toBe("Place");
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
        pictureChoice: null,
      });
      expect(many?.words).toEqual({ size: "M3", name: "Hex Nut" });
    });

    it("one item carries its chosen picture in the cell's words; several carry none", () => {
      const chosen = {
        source: "drawing",
        drawing: {
          type: "nut",
          thread: "M4",
          length: null,
          outerDiameter: null,
          material: "steel",
        },
      } as const;
      const [one, none, many] = toMapCompartments([
        cell("A1", 0, 0, [{ ...hexNut, pictureChoice: chosen }]),
        cell("B1", 0, 1, [{ ...hexNut, pictureChoice: { source: "none" } }]),
        cell("C1", 0, 2, [
          { ...hexNut, pictureChoice: chosen },
          { ...hexNut, itemId: "other", pictureChoice: chosen },
        ]),
      ]);
      expect(one?.words?.pictureChoice).toEqual(chosen);
      expect(none?.words?.pictureChoice).toEqual({ source: "none" });
      expect(many?.words).toEqual({ size: "M3", name: "Hex Nut" });
      expect(many?.words).not.toHaveProperty("pictureChoice");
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

// --- The grid page: choosing, and what the choice says -------------------------------

describe("choosing cells on the grid page", () => {
  // A 3 x 4 box: A1-D1 across the top, and E3-F4 style merge at C2-D3.
  const grid = (): GridCell[] => {
    const cells: GridCell[] = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        if (r >= 1 && c >= 2) continue;
        cells.push(cell(`${"ABCD"[c]}${r + 1}`, r, c));
      }
    }
    cells.push(cell("C2-D3", 1, 2, [], 2, 2));
    return cells;
  };
  const at = (cells: GridCell[], name: string) => {
    const found = cells.find((c) => c.name === name);
    if (!found) throw new Error(name);
    return found;
  };

  it("the first tap chooses a cell, a second tap grows the rectangle, a tap on the only chosen cell clears", () => {
    const cells = grid();
    const first = tapCell(null, at(cells, "A1"), cells);
    expect(first).toEqual({ rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 1 });
    const second = tapCell(first, at(cells, "B2"), cells);
    expect(second).toEqual({ rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 2 });
    expect(tapCell(first, at(cells, "A1"), cells)).toBeNull();
  });

  it("takes in a merged compartment the rectangle cuts through", () => {
    const cells = grid();
    // From A1 to C2 cuts C2-D3: the rectangle grows to hold all of it.
    expect(
      tapCell(tapCell(null, at(cells, "A1"), cells), at(cells, "C2-D3"), cells),
    ).toEqual({
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 3,
      colSpan: 4,
    });
  });

  it("a tap on a chosen cell while two or more are chosen starts again from that cell", () => {
    const cells = grid();
    const chosen = { rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 2 };
    expect(tapCell(chosen, at(cells, "B1"), cells)).toEqual({
      rowIdx: 0,
      colIdx: 1,
      rowSpan: 1,
      colSpan: 1,
    });
    // A tap on a cell outside the choice grows it, as before (here taking in C2-D3 on the way).
    expect(tapCell(chosen, at(cells, "D1"), cells)).toEqual({
      rowIdx: 0,
      colIdx: 0,
      rowSpan: 3,
      colSpan: 4,
    });
  });

  it("a tap on the one merged compartment chosen clears it too", () => {
    const cells = grid();
    const chosen = { rowIdx: 1, colIdx: 2, rowSpan: 2, colSpan: 2 };
    expect(tapCell(chosen, at(cells, "C2-D3"), cells)).toBeNull();
  });
});

describe("what a choice says", () => {
  const nut = (
    name: string,
    itemId: string,
    state: "ok" | "low" | "out" = "ok",
  ) => ({
    ...item(state, 20, itemId),
    name,
  });
  const cells: GridCell[] = [
    cell("A3", 2, 0),
    cell("B3", 2, 1),
    cell("A4", 3, 0),
    cell("B4", 3, 1),
    cell("B1", 0, 1, [nut("Insert", "i1")]),
    cell("B2", 1, 1, [nut("Washer", "i2")]),
    { ...cell("E3-F4", 2, 4, [], 2, 2), mergedFrom: null },
    {
      ...cell("A1-B2x", 0, 6, [], 2, 2),
      name: "D3-F4",
      mergedFrom: ["D3", "D4", "E3-F4"],
    },
    uncoveredCell({ rowIdx: 5, colIdx: 0 }),
    uncoveredCell({ rowIdx: 5, colIdx: 1 }),
  ];
  const rect = (
    rowIdx: number,
    colIdx: number,
    rowSpan: number,
    colSpan: number,
  ) => ({
    rowIdx,
    colIdx,
    rowSpan,
    colSpan,
  });

  it("says nothing is chosen, and has no primary", () => {
    expect(describeChoice(null, cells)).toMatchObject({
      strip: "Nothing chosen.",
      action: "none",
      label: "Merge",
    });
  });

  it("asks for the opposite corner after one cell", () => {
    expect(describeChoice(rect(2, 1, 1, 1), cells)).toMatchObject({
      strip: "B3 chosen. Tap the opposite corner to choose more.",
      action: "none",
    });
  });

  it("names the rectangle and how many compartments are empty, and makes the primary Merge A3-B4", () => {
    expect(describeChoice(rect(2, 0, 2, 2), cells)).toMatchObject({
      strip: "A3-B4 chosen: 4 compartments, all empty.",
      action: "merge",
      label: "Merge A3-B4",
    });
  });

  it("counts the compartments that hold parts", () => {
    expect(describeChoice(rect(0, 1, 2, 1), cells)).toMatchObject({
      strip: "B1-B2 chosen: 2 compartments, both hold parts.",
      action: "merge",
    });
    expect(describeChoice(rect(0, 1, 3, 1), cells).strip).toBe(
      "B1-B3 chosen: 3 compartments, 2 hold parts.",
    );
  });

  it("makes one merged compartment a Split, and says what it was merged from", () => {
    expect(describeChoice(rect(2, 4, 2, 2), cells)).toMatchObject({
      strip: "E3-F4 chosen: merged from 4 cells.",
      action: "split",
      label: "Split E3-F4",
    });
    expect(describeChoice(rect(0, 6, 2, 2), cells).strip).toBe(
      "G1-H2 chosen: merged from D3, D4 and E3-F4.",
    );
  });

  it("offers to add a cell with no compartment, alone, and says to add several first", () => {
    expect(describeChoice(rect(5, 0, 1, 1), cells)).toMatchObject({
      strip: "A6 has no compartment.",
      action: "add",
      label: "Add compartment A6",
    });
    expect(describeChoice(rect(5, 0, 1, 2), cells)).toMatchObject({
      strip:
        "A6-B6 has cells with no compartment. Add them first, or choose others.",
      action: "blocked",
    });
  });

  it("tells a merged compartment's parts by count or, when one was merged itself, by name", () => {
    expect(mergedFromText({ rowSpan: 2, colSpan: 2, mergedFrom: null })).toBe(
      "4 cells",
    );
    expect(
      mergedFromText({
        rowSpan: 2,
        colSpan: 2,
        mergedFrom: ["A3", "B3", "A4", "B4"],
      }),
    ).toBe("4 cells");
    expect(
      mergedFromText({
        rowSpan: 2,
        colSpan: 3,
        mergedFrom: ["D3", "D4", "E3-F4"],
      }),
    ).toBe("D3, D4 and E3-F4");
  });
});

describe("the words after a change", () => {
  const compartment = (name: string, items: BoxCompartment["items"]) =>
    cell(name, 0, 0, items);
  const part = (id: string, name: string, spec: string) => ({
    ...item("ok", 5, id),
    name,
    spec,
  });

  it("merged: plain, or how many parts share the compartment when several cells held parts", () => {
    expect(
      mergeToast("A3-B4", [compartment("A3", []), compartment("B3", [])]),
    ).toBe("Merged A3-B4.");
    expect(
      mergeToast("B1-B2", [
        compartment("B1", [part("i1", "Insert", "M3×5×4")]),
        compartment("B2", [part("i2", "Washer", "M3")]),
      ]),
    ).toBe("Merged B1-B2. 2 parts share it now.");
    expect(
      mergeToast("B1-B2", [
        compartment("B1", [part("i1", "Insert", "M3×5×4")]),
        compartment("B2", []),
      ]),
    ).toBe("Merged B1-B2.");
  });

  it("merged: one part that was in two of the cells is named, since nothing shares", () => {
    expect(
      mergeToast("A3-B4", [
        compartment("A3", [part("i1", "Hex nut", "M4")]),
        compartment("B3", [part("i1", "Hex nut", "M4")]),
        compartment("A4", []),
        compartment("B4", []),
      ]),
    ).toBe("Merged A3-B4. Hex nut M4 is in one compartment now.");
  });

  const said = (over: Partial<Parameters<typeof splitToast>[1]> = {}) => ({
    cells: [{ name: "B1" }, { name: "B2" }],
    restored: [{ name: "B2" }],
    created: [],
    moved: [],
    names: new Map([["c2", "B2"]]),
    ...over,
  });
  const parts = new Map([
    ["i1", { name: "Heat-set insert", spec: "M3×5×4" }],
    ["i2", { name: "Washer", spec: null }],
  ]);

  it("split: how many cells, which cells are back, or which are new", () => {
    expect(
      splitToast(
        "A3-B4",
        said({
          cells: [
            { name: "A3" },
            { name: "B3" },
            { name: "A4" },
            { name: "B4" },
          ],
        }),
        parts,
      ),
    ).toBe("Split A3-B4 into 4 cells.");
    expect(
      splitToast(
        "D3-F4",
        said({ cells: [{ name: "D3" }, { name: "D4" }, { name: "E3-F4" }] }),
        parts,
      ),
    ).toBe("Split D3-F4: D3, D4 and E3-F4 are back.");
    expect(
      splitToast(
        "E3-F4",
        said({
          cells: [
            { name: "E3" },
            { name: "F3" },
            { name: "E4" },
            { name: "F4" },
          ],
          restored: [],
          created: [{ name: "F3" }, { name: "E4" }, { name: "F4" }],
        }),
        parts,
      ),
    ).toBe("Split E3-F4 into 4 cells. F3, E4 and F4 are new, with new codes.");
  });

  it("split with parts: names the one that moved and where, or counts the parts", () => {
    expect(
      splitToast(
        "B1-B2",
        said({ moved: [{ itemId: "i1", cellId: "c2", qty: 20 }] }),
        parts,
      ),
    ).toBe(
      "Split B1-B2. Heat-set insert M3×5×4 is in B2 now: put it on that side.",
    );
    expect(
      splitToast(
        "B1-B2",
        said({
          moved: [
            { itemId: "i1", cellId: "c2", qty: 20 },
            { itemId: "i2", cellId: "c2", qty: 4 },
          ],
        }),
        parts,
      ),
    ).toBe(
      "Split B1-B2. 2 parts are back in their own cells: put them on their sides.",
    );
  });

  it("split with a part sent back as before, into two cells: not told to move it to one side", () => {
    // Hex nut M4: 12 in A3 (the compartment's own cell) and 8 in B3.
    const nut = new Map([["i1", { name: "Hex nut", spec: "M4", qty: 20 }]]);
    const four = {
      cells: [{ name: "A3" }, { name: "B3" }, { name: "A4" }, { name: "B4" }],
      restored: [{ name: "B3" }, { name: "A4" }, { name: "B4" }],
      names: new Map([
        ["c1", "A3"],
        ["c2", "B3"],
        ["c3", "A4"],
        ["c4", "B4"],
      ]),
    };
    expect(
      splitToast(
        "A3-B4",
        said({
          ...four,
          own: "A3",
          moved: [{ itemId: "i1", cellId: "c2", qty: 8 }],
        }),
        nut,
      ),
    ).toBe(
      "Split A3-B4. Hex nut M4 is back in A3 and B3: put it on their sides.",
    );
    // In three cells, none of it left in the compartment's own cell.
    expect(
      splitToast(
        "A3-B4",
        said({
          ...four,
          own: "A3",
          moved: [
            { itemId: "i1", cellId: "c4", qty: 5 },
            { itemId: "i1", cellId: "c2", qty: 8 },
            { itemId: "i1", cellId: "c3", qty: 7 },
          ],
        }),
        nut,
      ),
    ).toBe(
      "Split A3-B4. Hex nut M4 is back in B3, A4 and B4: put it on their sides.",
    );
    // Without the own cell's name, or without the part, it still reads right.
    expect(
      splitToast(
        "A3-B4",
        said({ ...four, moved: [{ itemId: "i1", cellId: "c2", qty: 8 }] }),
        nut,
      ),
    ).toBe(
      "Split A3-B4. Hex nut M4 is back in its own cells: put it on their sides.",
    );
    expect(
      splitToast(
        "A3-B4",
        said({
          ...four,
          own: "A3",
          moved: [
            { itemId: "gone", cellId: "c2", qty: 8 },
            { itemId: "gone", cellId: "c3", qty: 2 },
          ],
        }),
        nut,
      ),
    ).toBe("Split A3-B4. A part is back in B3 and A4: put it on their sides.");
    // The whole part sent to B2 is still the one-sided sentence.
    expect(
      splitToast(
        "A3-B4",
        said({ moved: [{ itemId: "i1", cellId: "c2", qty: 20 }] }),
        nut,
      ),
    ).toBe("Split A3-B4. Hex nut M4 is in B2 now: put it on that side.");
  });

  it("undone: the cells that are back, or the compartment that is one again", () => {
    expect(undoneMergeToast(["B1", "B2"])).toBe(
      "Undone: B1 and B2 are back as they were.",
    );
    expect(undoneMergeToast(["A3", "B3", "A4", "B4"])).toBe(
      "Undone: A3, B3, A4 and B4 are back as they were.",
    );
    expect(undoneSplitToast("B1-B2")).toBe(
      "Undone: B1-B2 is one compartment again.",
    );
  });

  it("the undo line and the notice for a hidden cell", () => {
    expect(undoLineText("merged", "A3-B4")).toBe("Undo: merged A3-B4");
    expect(undoLineText("split", "D3-F4")).toBe("Undo: split D3-F4");
    expect(hiddenCellNotice("B3", "A3-B4")).toBe(
      "B3 is part of A3-B4 now. Split A3-B4 to bring B3 back.",
    );
  });
});

describe("does a resize shrink", () => {
  const from = { rows: 5, cols: 5 };
  it.each([
    [{ rows: 5, cols: 5 }, false, "the same size"],
    [{ rows: 5, cols: 4 }, true, "fewer columns"],
    [{ rows: 4, cols: 5 }, true, "fewer rows"],
    [{ rows: 4, cols: 4 }, true, "both fewer"],
    [{ rows: 5, cols: 6 }, false, "more columns"],
    [{ rows: 6, cols: 5 }, false, "more rows"],
    [{ rows: 6, cols: 6 }, false, "both more"],
    [{ rows: 4, cols: 6 }, true, "fewer rows, more columns"],
    [{ rows: 6, cols: 4 }, true, "more rows, fewer columns"],
    [{ rows: Number.NaN, cols: 5 }, false, "rows that are not a number"],
    [{ rows: 5, cols: Number.NaN }, false, "columns that are not a number"],
    [{ rows: 5, cols: 0 }, true, "no columns (the server refuses it)"],
  ])("%j is %s", (to, shrinks) => {
    expect(resizeShrinks(from, to)).toBe(shrinks);
  });
});

describe("the sheet that asks before a grid shrinks", () => {
  const removes = (...names: string[]) =>
    names.map((name, n) => ({ id: `id${n}`, name, hiddenCells: 0 }));
  const plan = (
    list: ResizeSheetPlan["removes"],
    size = { cols: 4, rows: 5 },
  ): ResizeSheetPlan => ({ ...size, removes: list });
  const named = (count: number) =>
    removes(...Array.from({ length: count }, (_, n) => `E${n + 1}`));

  it("says how many go, in the title and on the button", () => {
    expect(resizeSheetTitle(plan(named(1)))).toBe("Remove 1 compartment?");
    expect(resizeConfirmLabel(plan(named(1)))).toBe("Remove 1 compartment");
    expect(resizeSheetTitle(plan(named(5)))).toBe("Remove 5 compartments?");
    expect(resizeConfirmLabel(plan(named(5)))).toBe("Remove 5 compartments");
    expect(resizeSheetTitle(plan(named(12)))).toBe("Remove 12 compartments?");
  });

  it("names what goes, columns by rows, for one, two, eight, nine and twelve", () => {
    expect(resizeSheetIntro("Box 06", plan(named(1)))).toBe(
      "Shrinking Box 06 to 4×5 removes E1.",
    );
    expect(resizeSheetIntro("Box 06", plan(named(2)))).toBe(
      "Shrinking Box 06 to 4×5 removes E1 and E2.",
    );
    expect(resizeSheetIntro("Box 06", plan(named(5)))).toBe(
      "Shrinking Box 06 to 4×5 removes E1, E2, E3, E4 and E5.",
    );
    expect(resizeSheetIntro("Box 06", plan(named(8)))).toBe(
      "Shrinking Box 06 to 4×5 removes E1, E2, E3, E4, E5, E6, E7 and E8.",
    );
    expect(resizeSheetIntro("Box 06", plan(named(9)))).toBe(
      "Shrinking Box 06 to 4×5 removes E1, E2, E3, E4, E5, E6, E7, E8 and 1 more.",
    );
    expect(resizeSheetIntro("Box 06", plan(named(12)))).toBe(
      "Shrinking Box 06 to 4×5 removes E1, E2, E3, E4, E5, E6, E7, E8 and 4 more.",
    );
    expect(namesWithMore([])).toBe("");
  });

  it("writes the size as columns × rows", () => {
    expect(
      resizeSheetIntro("Box 01", plan(named(2), { cols: 3, rows: 12 })),
    ).toContain("to 3×12 removes");
  });

  it("warns, in the singular and the plural, that short codes go and it cannot be undone", () => {
    expect(resizeSheetWarning(plan(named(1)))).toBe(
      "It never held stock. Its short code goes with it, so a label printed for it stops working. This cannot be undone.",
    );
    for (const count of [2, 5, 12]) {
      expect(resizeSheetWarning(plan(named(count)))).toBe(
        "They never held stock. Their short codes go with them, so a label printed for one of them stops working. This cannot be undone.",
      );
    }
  });

  it("adds a sentence only when a merged compartment goes", () => {
    expect(resizeSheetMerged(plan(named(5)))).toBeNull();
    expect(resizeSheetMerged(plan(named(1)))).toBeNull();
    const one = [
      ...removes("E1", "E2"),
      { id: "m", name: "D4-E5", hiddenCells: 3 },
    ];
    expect(resizeSheetMerged(plan(one))).toBe(
      "The cells merged into D4-E5 go with it.",
    );
    const two = [
      { id: "m1", name: "D4-E5", hiddenCells: 3 },
      { id: "m2", name: "A5-B5", hiddenCells: 1 },
      ...removes("E1"),
    ];
    expect(resizeSheetMerged(plan(two))).toBe(
      "The cells merged into D4-E5 and A5-B5 go with them.",
    );
  });

  it("an undo of a grow expects exactly the compartments the grow added to go", () => {
    const change = {
      kind: "resize" as const,
      text: "Undo: resized to 6 × 5",
      rows: 5,
      cols: 5,
      addedIds: ["a", "b", "c", "d", "e"],
    };
    expect(undoCall(change, "box")).toEqual({
      action: "resize",
      input: {
        id: "box",
        rows: 5,
        cols: 5,
        expectRemoved: ["a", "b", "c", "d", "e"],
      },
    });
  });

  it("says a box changed since the page was opened, for the card and for Undo", () => {
    expect(resizeStaleText("Box 06")).toBe(
      "Box 06 changed since this page was opened. It is shown as it is now: set the size again.",
    );
    expect(undoStaleText("Box 06")).toBe(
      "Box 06 changed since this page was opened, so the resize was not undone. It is shown as it is now.",
    );
    expect(resizeStaleText("Drawer 2")).toContain("Drawer 2 changed");
  });

  it("knows the refusal that says the box changed", () => {
    expect(resizeChanged({ details: { reason: "resize-changed" } })).toBe(true);
    expect(resizeChanged({ details: { reason: "placements" } })).toBe(false);
    expect(resizeChanged({})).toBe(false);
  });

  it("the help line of the Grid size card says it asks first", () => {
    expect(RESIZE_HELP).toBe(
      "Growing adds empty compartments. Shrinking removes the compartments past the new edge, only when they never held stock, and asks first.",
    );
  });
});
