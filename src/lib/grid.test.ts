import { describe, expect, it } from "vitest";
import {
  cellName,
  cellsNeedingNew,
  cellsPerUnit,
  columnIndex,
  columnLetters,
  formatPath,
  GRID_LIMITS,
  gridKind,
  hasMap,
  isBinGrid,
  isGridSpace,
  layoutGrid,
  oldSpan,
  parseCellName,
  parseSpanName,
  spanCells,
  spanContains,
  spanFits,
  spanName,
  spansOverlap,
} from "./grid";

describe("column letters", () => {
  it("counts like a spreadsheet", () => {
    expect(columnLetters(0)).toBe("A");
    expect(columnLetters(25)).toBe("Z");
    expect(columnLetters(26)).toBe("AA");
    expect(columnLetters(27)).toBe("AB");
    expect(columnLetters(51)).toBe("AZ");
    expect(columnLetters(52)).toBe("BA");
    expect(columnLetters(701)).toBe("ZZ");
    expect(columnLetters(702)).toBe("AAA");
  });

  it("round-trips every index up to 800", () => {
    for (let i = 0; i < 800; i++) {
      expect(columnIndex(columnLetters(i))).toBe(i);
    }
  });

  it("reads lower case and rejects non-letters", () => {
    expect(columnIndex("ab")).toBe(27);
    expect(columnIndex("")).toBeNull();
    expect(columnIndex("A1")).toBeNull();
    expect(columnIndex("AAAA")).toBeNull();
  });

  it("rejects negative and fractional indices", () => {
    expect(() => columnLetters(-1)).toThrow(RangeError);
    expect(() => columnLetters(1.5)).toThrow(RangeError);
  });
});

describe("names", () => {
  it("names a cell with the column letter then the 1-based row", () => {
    expect(cellName(0, 0)).toBe("A1");
    expect(cellName(1, 1)).toBe("B2");
    expect(cellName(5, 3)).toBe("D6");
    expect(cellName(0, 26)).toBe("AA1");
  });

  it("names a single-cell span as a cell and a larger span as a range", () => {
    expect(spanName({ rowIdx: 1, colIdx: 1, rowSpan: 1, colSpan: 1 })).toBe(
      "B2",
    );
    expect(spanName({ rowIdx: 2, colIdx: 0, rowSpan: 2, colSpan: 3 })).toBe(
      "A3-C4",
    );
    expect(spanName({ rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 2 })).toBe(
      "A1-B1",
    );
  });

  it("uses a plain hyphen", () => {
    const name = spanName({ rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 2 });
    expect(name.charCodeAt(2)).toBe(0x2d);
  });

  it("parses cells and ranges back to indices", () => {
    expect(parseCellName("B2")).toEqual({ rowIdx: 1, colIdx: 1 });
    expect(parseCellName("aa10")).toEqual({ rowIdx: 9, colIdx: 26 });
    expect(parseSpanName("A3-C4")).toEqual({
      rowIdx: 2,
      colIdx: 0,
      rowSpan: 2,
      colSpan: 3,
    });
    expect(parseSpanName("B2")).toEqual({
      rowIdx: 1,
      colIdx: 1,
      rowSpan: 1,
      colSpan: 1,
    });
    expect(parseSpanName("C4-A3")).toEqual(parseSpanName("A3-C4"));
  });

  it("rejects text that is not a cell or range", () => {
    for (const bad of [
      "",
      "2B",
      "B0",
      "B",
      "A1-",
      "-A1",
      "A1-B2-C3",
      "A1 B2",
      "Screws",
    ]) {
      expect(parseSpanName(bad), bad).toBeNull();
    }
    expect(parseCellName("A1-B2")).toBeNull();
  });

  it("round-trips spanName and parseSpanName", () => {
    for (const span of [
      { rowIdx: 0, colIdx: 0, rowSpan: 1, colSpan: 1 },
      { rowIdx: 3, colIdx: 25, rowSpan: 2, colSpan: 2 },
      { rowIdx: 11, colIdx: 23, rowSpan: 1, colSpan: 1 },
      { rowIdx: 0, colIdx: 26, rowSpan: 4, colSpan: 3 },
    ]) {
      expect(parseSpanName(spanName(span))).toEqual(span);
    }
  });

  it("refuses a span smaller than one cell", () => {
    expect(() =>
      spanName({ rowIdx: 0, colIdx: 0, rowSpan: 0, colSpan: 1 }),
    ).toThrow(RangeError);
  });
});

describe("spans", () => {
  const block = { rowIdx: 1, colIdx: 1, rowSpan: 2, colSpan: 2 };

  it("lists the covered cells row by row", () => {
    expect(spanCells(block)).toEqual([
      { rowIdx: 1, colIdx: 1 },
      { rowIdx: 1, colIdx: 2 },
      { rowIdx: 2, colIdx: 1 },
      { rowIdx: 2, colIdx: 2 },
    ]);
  });

  it("detects overlap, including a shared corner cell, and not a touching edge", () => {
    const cell = (rowIdx: number, colIdx: number) => ({
      rowIdx,
      colIdx,
      rowSpan: 1,
      colSpan: 1,
    });
    expect(spansOverlap(block, cell(2, 2))).toBe(true);
    expect(
      spansOverlap(block, { rowIdx: 2, colIdx: 2, rowSpan: 3, colSpan: 3 }),
    ).toBe(true);
    expect(spansOverlap(block, cell(3, 1))).toBe(false);
    expect(spansOverlap(block, cell(1, 3))).toBe(false);
    expect(spansOverlap(block, cell(0, 0))).toBe(false);
    expect(spansOverlap(cell(0, 0), cell(0, 0))).toBe(true);
  });

  it("tests containment and fit", () => {
    expect(
      spanContains(block, { rowIdx: 1, colIdx: 2, rowSpan: 1, colSpan: 1 }),
    ).toBe(true);
    expect(
      spanContains(block, { rowIdx: 2, colIdx: 2, rowSpan: 2, colSpan: 1 }),
    ).toBe(false);
    expect(spanFits(block, 3, 3)).toBe(true);
    expect(spanFits(block, 2, 3)).toBe(false);
    expect(spanFits(block, 3, 2)).toBe(false);
  });
});

describe("layoutGrid", () => {
  const c = (
    id: string,
    rowIdx: number,
    colIdx: number,
    rowSpan = 1,
    colSpan = 1,
  ) => ({ id, rowIdx, colIdx, rowSpan, colSpan });

  it("places each compartment once, row-major, with a merged one counted once", () => {
    const comps = [
      c("d", 1, 1),
      c("a", 0, 0),
      c("merged", 0, 1, 1, 2),
      c("b", 1, 0),
      c("e", 1, 2),
    ];
    const layout = layoutGrid(2, 3, comps);
    expect(layout.cells.map((x) => x.id)).toEqual([
      "a",
      "merged",
      "b",
      "d",
      "e",
    ]);
    expect(layout.uncovered).toEqual([]);
    expect(layout.rejected).toEqual([]);
    expect(layout.cells.find((x) => x.id === "merged")?.colSpan).toBe(2);
  });

  it("reports uncovered cells", () => {
    const layout = layoutGrid(2, 2, [c("a", 0, 0), c("b", 1, 1)]);
    expect(layout.uncovered).toEqual([
      { rowIdx: 0, colIdx: 1 },
      { rowIdx: 1, colIdx: 0 },
    ]);
  });

  it("reports compartments that stick out or overlap instead of drawing them", () => {
    const layout = layoutGrid(2, 2, [
      c("a", 0, 0, 2, 2),
      c("overlap", 1, 1),
      c("outside", 0, 2),
    ]);
    expect(layout.cells.map((x) => x.id)).toEqual(["a"]);
    expect(layout.rejected.map((r) => [r.compartment.id, r.reason])).toEqual([
      ["outside", "outside"],
      ["overlap", "overlap"],
    ]);
    expect(layout.uncovered).toEqual([]);
  });

  it("covers every cell of an empty compartment list as uncovered", () => {
    expect(layoutGrid(2, 2, []).uncovered).toHaveLength(4);
  });
});

describe("formatPath", () => {
  it("joins names with a slash", () => {
    expect(
      formatPath([
        { name: "Office" },
        { name: "Shelf A" },
        { name: "Box 01" },
        { name: "B2" },
      ]),
    ).toBe("Office / Shelf A / Box 01 / B2");
  });

  it("handles one step, none, and a custom separator", () => {
    expect(formatPath([{ name: "Garage" }])).toBe("Garage");
    expect(formatPath([])).toBe("");
    expect(formatPath([{ name: "a" }, { name: "b" }], " > ")).toBe("a > b");
  });
});

describe("GRID_LIMITS", () => {
  it("allows 1-12 rows and 1-24 columns", () => {
    expect(GRID_LIMITS).toEqual({
      minRows: 1,
      maxRows: 12,
      minCols: 1,
      maxCols: 24,
    });
  });
});

describe("which kind of grid a place has", () => {
  const box = { kind: "box", gridRows: 4, gridCols: 6 };
  const drawer = { kind: "drawer", gridRows: 12, gridCols: 18 };

  it("tells an organiser box from a bin grid by kind, and no grid from both", () => {
    expect(gridKind(box)).toBe("organiser");
    for (const kind of ["drawer", "shelf", "other"]) {
      expect(gridKind({ kind, gridRows: 2, gridCols: 2 })).toBe("bins");
    }
    expect(
      gridKind({ kind: "box", gridRows: null, gridCols: null }),
    ).toBeNull();
    expect(
      gridKind({ kind: "drawer", gridRows: null, gridCols: null }),
    ).toBeNull();
    // Only a drawer, shelf, other place or box carries a grid.
    expect(gridKind({ kind: "cabinet", gridRows: 2, gridCols: 2 })).toBeNull();
    expect(
      gridKind({ kind: "compartment", gridRows: 2, gridCols: 2 }),
    ).toBeNull();
  });

  it("counts a cell as one compartment in a box and as 21 mm on a bin grid", () => {
    expect(cellsPerUnit(box)).toBe(1);
    expect(cellsPerUnit(drawer)).toBe(2);
    expect(
      cellsPerUnit({ kind: "shelf", gridRows: null, gridCols: null }),
    ).toBeNull();
    expect(isBinGrid(box)).toBe(false);
    expect(isBinGrid(drawer)).toBe(true);
  });

  it("draws a map for any place with a grid", () => {
    expect(hasMap(box)).toBe(true);
    expect(hasMap(drawer)).toBe(true);
    expect(hasMap({ kind: "drawer", gridRows: null, gridCols: null })).toBe(
      false,
    );
  });

  it("calls a compartment, and a positioned box on a bin grid, a grid space", () => {
    expect(isGridSpace({ kind: "compartment", rowIdx: 0 }, box)).toBe(true);
    expect(isGridSpace({ kind: "box", rowIdx: 2 }, drawer)).toBe(true);
    // Off the grid, in a plain place, in an organiser box, or not a box at all.
    expect(isGridSpace({ kind: "box", rowIdx: null }, drawer)).toBe(false);
    expect(
      isGridSpace(
        { kind: "box", rowIdx: 2 },
        { kind: "shelf", gridRows: null, gridCols: null },
      ),
    ).toBe(false);
    expect(isGridSpace({ kind: "box", rowIdx: 2 }, box)).toBe(false);
    expect(isGridSpace({ kind: "box", rowIdx: 2 }, null)).toBe(false);
    expect(isGridSpace({ kind: "drawer", rowIdx: 2 }, drawer)).toBe(false);
  });
});

describe("the span a split gives back (the old-span rule)", () => {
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

  it("is one cell when a merge hid every other cell of its rectangle", () => {
    const restored = [rect(0, 1, 1, 1), rect(1, 0, 1, 1), rect(1, 1, 1, 1)];
    expect(oldSpan(rect(0, 0, 2, 2), restored)).toEqual(rect(0, 0, 1, 1));
  });

  it("keeps the columns along its row and the rows down its column that nothing restored covers", () => {
    // D3-D4 (a column of two) merged with E3-F4: D3-F4. The merge hid E3-F4.
    expect(oldSpan(rect(2, 3, 2, 3), [rect(2, 4, 2, 2)])).toEqual(
      rect(2, 3, 2, 1),
    );
    // A 2 x 2 compartment merged with the two cells to its right.
    expect(oldSpan(rect(0, 0, 2, 4), [rect(0, 2, 2, 2)])).toEqual(
      rect(0, 0, 2, 2),
    );
    // A pair across (A1-B1) merged with the row under it.
    expect(
      oldSpan(rect(0, 0, 2, 2), [rect(1, 0, 1, 1), rect(1, 1, 1, 1)]),
    ).toEqual(rect(0, 0, 1, 2));
  });

  it("is the whole rectangle when nothing was restored", () => {
    expect(oldSpan(rect(1, 1, 2, 3), [])).toEqual(rect(1, 1, 2, 3));
  });

  it("falls back to one cell rather than overlap a restored compartment", () => {
    // Edited by hand: a restored cell sits inside the shape the rule finds.
    expect(oldSpan(rect(0, 0, 3, 3), [rect(1, 1, 1, 1)])).toEqual(
      rect(0, 0, 1, 1),
    );
  });

  it("names the cells that neither it nor a restored compartment covers", () => {
    const restored = [rect(2, 4, 2, 2)];
    const kept = oldSpan(rect(2, 3, 2, 3), restored);
    expect(cellsNeedingNew(rect(2, 3, 2, 3), kept, restored)).toEqual([]);
    expect(
      cellsNeedingNew(rect(0, 0, 2, 2), rect(0, 0, 1, 1), [rect(0, 1, 1, 1)]),
    ).toEqual([
      { rowIdx: 1, colIdx: 0 },
      { rowIdx: 1, colIdx: 1 },
    ]);
  });
});
