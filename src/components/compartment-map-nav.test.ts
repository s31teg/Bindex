import { describe, expect, it } from "vitest";
import { binMapAxes, mapTracks, trackExtent } from "@/lib/bin-grid";
import type { Span } from "@/lib/grid";
import {
  coverMap,
  formatColumnRanges,
  hiddenColumnIndices,
  hiddenColumnsHint,
  isNavKey,
  type NavCell,
  nextCompartment,
} from "./compartment-map-nav";

const cell = (
  id: string,
  rowIdx: number,
  colIdx: number,
  rowSpan = 1,
  colSpan = 1,
): NavCell => ({ id, rowIdx, colIdx, rowSpan, colSpan });

/**
 * Box 01 as on the place screen, 6 columns x 4 rows, with E3-F4 merged.
 * Every other position has its own one-cell compartment.
 */
function box(): NavCell[] {
  const cells: NavCell[] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 6; c++) {
      const inMerged = r >= 2 && c >= 4;
      if (!inMerged) cells.push(cell(`${r}-${c}`, r, c));
    }
  }
  cells.push(cell("merged", 2, 4, 2, 2));
  return cells;
}

const move = (from: string, key: string) =>
  nextCompartment(box(), 4, 6, from, key)?.id;

describe("nextCompartment: arrows", () => {
  it("steps one cell in each direction", () => {
    expect(move("1-1", "ArrowRight")).toBe("1-2");
    expect(move("1-1", "ArrowLeft")).toBe("1-0");
    expect(move("1-1", "ArrowDown")).toBe("2-1");
    expect(move("1-1", "ArrowUp")).toBe("0-1");
  });

  it("stays put at the edges of the grid", () => {
    expect(move("0-0", "ArrowLeft")).toBeUndefined();
    expect(move("0-0", "ArrowUp")).toBeUndefined();
    expect(move("3-3", "ArrowDown")).toBeUndefined();
    expect(move("0-5", "ArrowRight")).toBeUndefined();
  });

  it("enters a merged compartment from any covered side", () => {
    expect(move("2-3", "ArrowRight")).toBe("merged");
    expect(move("3-3", "ArrowRight")).toBe("merged");
    expect(move("1-4", "ArrowDown")).toBe("merged");
    expect(move("1-5", "ArrowDown")).toBe("merged");
  });

  it("leaves a merged compartment in one press", () => {
    expect(move("merged", "ArrowLeft")).toBe("2-3");
    expect(move("merged", "ArrowUp")).toBe("1-4");
    expect(move("merged", "ArrowRight")).toBeUndefined();
    expect(move("merged", "ArrowDown")).toBeUndefined();
  });

  it("skips positions that have no compartment", () => {
    const sparse = [cell("a", 0, 0), cell("d", 0, 3)];
    expect(nextCompartment(sparse, 1, 4, "a", "ArrowRight")?.id).toBe("d");
    expect(nextCompartment(sparse, 1, 4, "d", "ArrowLeft")?.id).toBe("a");
  });

  it("ignores an unknown id and keys it does not handle", () => {
    expect(nextCompartment(box(), 4, 6, "nope", "ArrowRight")).toBeUndefined();
    expect(move("1-1", "Enter")).toBeUndefined();
    expect(isNavKey("ArrowLeft")).toBe(true);
    expect(isNavKey("End")).toBe(true);
    expect(isNavKey("PageDown")).toBe(false);
  });
});

describe("nextCompartment: Home and End", () => {
  it("go to the first and last compartment of the row", () => {
    expect(move("1-3", "Home")).toBe("1-0");
    expect(move("1-3", "End")).toBe("1-5");
  });

  it("End on a row crossed by a merged compartment lands on the merged one", () => {
    // Row 3 (index 2) ends in E3-F4, which starts on that row.
    expect(move("2-0", "End")).toBe("merged");
    // Row 4 (index 3): the merged compartment starts a row earlier but covers it.
    expect(move("3-0", "End")).toBe("merged");
  });

  it("Home from a merged compartment goes to the start of its first row", () => {
    expect(move("merged", "Home")).toBe("2-0");
  });

  it("do nothing when already there", () => {
    expect(move("1-0", "Home")).toBeUndefined();
    expect(move("1-5", "End")).toBeUndefined();
    expect(move("merged", "End")).toBeUndefined();
  });
});

describe("coverMap", () => {
  it("maps every covered position of a merged compartment to it", () => {
    const cover = coverMap(box(), 6);
    for (const [r, c] of [
      [2, 4],
      [2, 5],
      [3, 4],
      [3, 5],
    ] as const) {
      expect(cover.get(r * 6 + c)?.id).toBe("merged");
    }
    expect(cover.get(0)?.id).toBe("0-0");
  });
});

describe("hidden columns", () => {
  // Ten columns of 46 px; the view shows 24 px of row numbers then 7 columns.
  const columns = Array.from({ length: 10 }, (_, i) => ({
    left: 24 + i * 46 - 0,
    right: 24 + i * 46 + 44,
  }));
  const shift = (dx: number) =>
    columns.map((c) => ({ left: c.left - dx, right: c.right - dx }));
  const view = { left: 24, right: 24 + 46 * 7 };

  it("names the columns past the right edge", () => {
    expect(hiddenColumnIndices(columns, view)).toEqual([7, 8, 9]);
    expect(hiddenColumnsHint(columns, view)).toBe(
      "Swipe sideways for H–J. Row numbers stay in view.",
    );
  });

  it("names columns hidden on either side when scrolled", () => {
    const scrolled = shift(46 * 2);
    expect(hiddenColumnIndices(scrolled, view)).toEqual([0, 1, 9]);
    expect(hiddenColumnsHint(scrolled, view)).toContain("A–B, J");
  });

  it("counts a column half under the sticky numbers as hidden", () => {
    expect(hiddenColumnIndices(shift(20), view)).toContain(0);
  });

  it("gives no hint when everything is visible", () => {
    expect(hiddenColumnsHint(columns.slice(0, 5), view)).toBe("");
  });
});

describe("formatColumnRanges", () => {
  it("joins runs with an en dash and separates gaps with commas", () => {
    expect(formatColumnRanges([6, 7, 8, 9])).toBe("G–J");
    expect(formatColumnRanges([0, 1, 9])).toBe("A–B, J");
    expect(formatColumnRanges([3])).toBe("D");
    expect(formatColumnRanges([9, 7, 8, 0])).toBe("A, H–J");
    expect(formatColumnRanges([])).toBe("");
  });

  it("goes past Z", () => {
    expect(formatColumnRanges([24, 25, 26])).toBe("Y–AA");
  });
});

describe("nextCompartment: over the tracks a bin grid draws", () => {
  // A 2 x 3 unit grid (4 x 6 cells): Bin 1 is 1 x 2 units, two 0.5 x 1 bins fill unit B's column.
  const bins: (Span & { id: string })[] = [
    { id: "bin1", rowIdx: 0, colIdx: 0, rowSpan: 4, colSpan: 2 },
    { id: "half-left", rowIdx: 0, colIdx: 2, rowSpan: 2, colSpan: 1 },
    { id: "half-right", rowIdx: 0, colIdx: 3, rowSpan: 2, colSpan: 1 },
  ];
  const axes = binMapAxes(4, 6, bins);
  const rowTracks = mapTracks(axes.rows, 4);
  const colTracks = mapTracks(axes.cols, 6);
  const inTracks = (id: string, span: Span): NavCell => {
    const r = trackExtent(rowTracks, span.rowIdx, span.rowSpan);
    const c = trackExtent(colTracks, span.colIdx, span.colSpan);
    return {
      id,
      rowIdx: r.start,
      colIdx: c.start,
      rowSpan: r.count,
      colSpan: c.count,
    };
  };
  const stops = [
    ...bins.map((b) => inTracks(b.id, b)),
    inTracks("free-0-4", { rowIdx: 0, colIdx: 4, rowSpan: 2, colSpan: 2 }),
    inTracks("free-2-2", { rowIdx: 2, colIdx: 2, rowSpan: 2, colSpan: 1 }),
    inTracks("free-2-3", { rowIdx: 2, colIdx: 3, rowSpan: 2, colSpan: 1 }),
    inTracks("free-2-4", { rowIdx: 2, colIdx: 4, rowSpan: 2, colSpan: 2 }),
  ];
  const go = (from: string, key: string) =>
    nextCompartment(stops, rowTracks.length, colTracks.length, from, key)?.id;

  it("stops once on a whole unit and twice on a split one", () => {
    // Across the top: Bin 1 (one stop), the left half, the right half, the free unit.
    expect(go("bin1", "ArrowRight")).toBe("half-left");
    expect(go("half-left", "ArrowRight")).toBe("half-right");
    expect(go("half-right", "ArrowRight")).toBe("free-0-4");
    expect(go("free-0-4", "ArrowLeft")).toBe("half-right");
    // Down: a half bin to the free half under it, and back.
    expect(go("half-left", "ArrowDown")).toBe("free-2-2");
    expect(go("free-2-3", "ArrowUp")).toBe("half-right");
    // A tall bin is left in one press.
    expect(go("bin1", "ArrowDown")).toBeUndefined();
  });

  it("goes to the ends of a row of tracks with Home and End", () => {
    expect(go("half-right", "Home")).toBe("bin1");
    expect(go("half-left", "End")).toBe("free-0-4");
  });
});
