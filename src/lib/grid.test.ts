import { describe, expect, it } from "vitest";
import {
  cellName,
  columnIndex,
  columnLetters,
  formatPath,
  GRID_LIMITS,
  layoutGrid,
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
