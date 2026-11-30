import { describe, expect, it } from "vitest";
import {
  BIN_GRID_LIMITS,
  binDescription,
  binLabelAdvice,
  binLabelFull,
  binLabelText,
  binMapAxes,
  binPlace,
  binSize,
  binSizeAndHeight,
  binSizeSpoken,
  changeToCells,
  changeToUnits,
  drawnFreeAreas,
  freeCellName,
  freeCells,
  freeUnitsText,
  gridDescription,
  gridLabelText,
  gridSizeSpaced,
  gridSizeText,
  gridUnitsRowsByCols,
  HEIGHT_MESSAGE,
  heightOption,
  heightOptions,
  heightSpoken,
  heightText,
  isDrawn,
  isHalfStep,
  isHeight,
  isWholeBin,
  mapTracks,
  moveTarget,
  rectFromCorners,
  rectToCells,
  rectToUnits,
  STEP_MESSAGE,
  StepError,
  splitToolName,
  spotAt,
  toCells,
  toUnits,
  trackExtent,
  unitsFromMillimetres,
  unitsText,
  wholeFreeUnits,
} from "./bin-grid";
import { spanName } from "./grid";

const span = (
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

describe("units and cells", () => {
  it("counts two cells to a unit", () => {
    expect(toCells(9)).toBe(18);
    expect(toCells(0.5)).toBe(1);
    expect(toCells(9.5)).toBe(19);
    expect(toUnits(19)).toBe(9.5);
    expect(toUnits(12)).toBe(6);
  });

  it("refuses a quarter with the design's sentence", () => {
    expect(() => toCells(0.25)).toThrow(StepError);
    expect(() => toCells(1.1)).toThrow(STEP_MESSAGE);
    expect(() => toCells(Number.NaN)).toThrow(StepError);
    expect(STEP_MESSAGE).toBe(
      "Positions and sizes are in units of 42 mm, in steps of 0.5.",
    );
    expect(isHalfStep(1.5)).toBe(true);
    expect(isHalfStep(0.25)).toBe(false);
  });

  it("converts an organiser box at one cell to a unit", () => {
    expect(toCells(5, 1)).toBe(5);
    expect(() => toCells(0.5, 1)).toThrow(StepError);
  });

  it("writes units without a trailing zero", () => {
    expect(unitsText(9)).toBe("9");
    expect(unitsText(9.5)).toBe("9.5");
    expect(unitsText(26.25)).toBe("26.25");
  });

  it("turns a rectangle in units into cells and back", () => {
    const rect = { col: 1.5, row: 0, across: 0.5, deep: 2 };
    expect(rectToCells(rect)).toEqual(span(0, 3, 4, 1));
    expect(rectToUnits(rectToCells(rect))).toEqual(rect);
    expect(() => rectToCells({ ...rect, across: 0.25 })).toThrow(StepError);
  });

  it("converts a change both ways, leaving the ones without a rectangle alone", () => {
    const add = {
      op: "add" as const,
      rect: { col: 0, row: 0, across: 1, deep: 5 },
      heightUnits: 6,
    };
    expect(changeToCells(add)).toEqual({
      op: "add",
      rect: span(0, 0, 10, 2),
      heightUnits: 6,
    });
    expect(changeToUnits(changeToCells(add))).toEqual(add);
    const lift = { op: "liftOut" as const, binId: "b" };
    expect(changeToCells(lift)).toEqual(lift);
    expect(changeToUnits(lift)).toEqual(lift);
  });

  it("converts the footprint an undo carries, in units and in cells", () => {
    const lift = {
      op: "liftOut" as const,
      binId: "b",
      size: { across: 1.5, deep: 2 },
    };
    expect(changeToCells(lift)).toEqual({
      op: "liftOut",
      binId: "b",
      spans: { rowSpan: 4, colSpan: 3 },
    });
    expect(changeToUnits(changeToCells(lift))).toEqual(lift);
    const restore = {
      op: "restore" as const,
      binId: "b",
      rect: { col: 1, row: 1, across: 1, deep: 1 },
      ifTaken: "refuse" as const,
      size: { across: 1, deep: 1 },
    };
    expect(changeToCells(restore)).toEqual({
      op: "restore",
      binId: "b",
      rect: span(2, 2, 2, 2),
      ifTaken: "refuse",
      spans: { rowSpan: 2, colSpan: 2 },
    });
    expect(changeToUnits(changeToCells(restore))).toEqual(restore);
    expect(() =>
      changeToCells({ ...lift, size: { across: 0.25, deep: 1 } }),
    ).toThrow(StepError);
  });

  it("converts the footprint a moveTo carries, with or without a rectangle", () => {
    const move = {
      op: "moveTo" as const,
      binId: "b",
      parentId: "shelf",
      size: { across: 0.5, deep: 0.5 },
    };
    expect(changeToCells(move)).toEqual({
      op: "moveTo",
      binId: "b",
      parentId: "shelf",
      spans: { rowSpan: 1, colSpan: 1 },
    });
    expect(changeToUnits(changeToCells(move))).toEqual(move);
    const placed = {
      op: "moveTo" as const,
      binId: "b",
      parentId: "drawer",
      rect: { col: 1, row: 1, across: 1, deep: 1 },
    };
    expect(changeToCells(placed)).toEqual({
      op: "moveTo",
      binId: "b",
      parentId: "drawer",
      rect: span(2, 2, 2, 2),
    });
    expect(changeToUnits(changeToCells(placed))).toEqual(placed);
  });
});

describe("the grid's size", () => {
  it("states it in units", () => {
    expect(gridSizeText(12, 18)).toBe("9×6");
    expect(gridSizeText(12, 19)).toBe("9.5×6");
    expect(gridSizeSpaced(12, 18)).toBe("9 × 6");
    expect(gridLabelText(12, 19)).toBe("GRID 9.5×6");
  });

  it("holds 1 to 24 units across and 1 to 12 front to back, in halves", () => {
    expect(BIN_GRID_LIMITS).toMatchObject({
      minCols: 2,
      maxCols: 48,
      minRows: 2,
      maxRows: 24,
      maxAcross: 24,
      maxDeep: 12,
    });
  });
});

describe("units from an inside size in millimetres", () => {
  it("is floor((mm - 1) / 42), with the spare stated", () => {
    expect(unitsFromMillimetres(390)).toMatchObject({
      units: 9,
      baseplateMm: 378,
      spareMm: 12,
      tight: false,
      halfOffered: false,
    });
    expect(unitsFromMillimetres(260)).toMatchObject({
      units: 6,
      baseplateMm: 252,
      spareMm: 8,
    });
    expect(unitsFromMillimetres(420).units).toBe(9);
    expect(unitsFromMillimetres(421).units).toBe(10);
    expect(unitsFromMillimetres(42).units).toBe(0);
    expect(unitsFromMillimetres(43).units).toBe(1);
  });

  it("calls a spare under 3 mm tight", () => {
    expect(unitsFromMillimetres(380)).toMatchObject({
      units: 9,
      spareMm: 2,
      tight: true,
    });
    expect(unitsFromMillimetres(381).tight).toBe(false);
  });

  it("offers half a unit when 21 mm are left after the clearance, and uses it only when asked", () => {
    const offered = unitsFromMillimetres(410);
    expect(offered).toMatchObject({ units: 9, spareMm: 32, halfOffered: true });
    const used = unitsFromMillimetres(410, { half: true });
    expect(used).toMatchObject({
      units: 9.5,
      baseplateMm: 399,
      spareMm: 11,
      halfUsed: true,
    });
    // 390 leaves 12 mm: nothing to offer, and asking changes nothing.
    expect(unitsFromMillimetres(390, { half: true })).toMatchObject({
      units: 9,
      halfUsed: false,
    });
  });

  it("agrees with floor((mm - 1) / 21) / 2 for the half", () => {
    for (let mm = 64; mm < 1000; mm += 7) {
      const result = unitsFromMillimetres(mm, { half: true });
      expect(result.units).toBe(Math.floor((mm - 1) / 21) / 2);
    }
  });
});

describe("a bin's position in words", () => {
  // Cells: a unit is 2 cells. B2 is row 1, column 1: cells (2..3, 2..3).
  it("names a whole bin as spanName does", () => {
    expect(binPlace(span(0, 0, 10, 2))).toBe("A1-A5");
    expect(binPlace(span(0, 6, 4, 4))).toBe("D1-E2");
    expect(binPlace(span(10, 4, 2, 2))).toBe("C6");
    for (const s of [span(0, 0, 2, 2), span(4, 6, 6, 4)]) {
      expect(binPlace(s)).toBe(
        spanName({
          rowIdx: s.rowIdx / 2,
          colIdx: s.colIdx / 2,
          rowSpan: s.rowSpan / 2,
          colSpan: s.colSpan / 2,
        }),
      );
    }
  });

  it("names the halves of a unit", () => {
    expect(binPlace(span(2, 3, 2, 1))).toBe("B2, right half");
    expect(binPlace(span(2, 2, 2, 1))).toBe("B2, left half");
    expect(binPlace(span(2, 2, 1, 2))).toBe("B2, back half");
    expect(binPlace(span(3, 2, 1, 2))).toBe("B2, front half");
  });

  it("names one quarter", () => {
    expect(binPlace(span(2, 3, 1, 1))).toBe("B2, back-right quarter");
    expect(binPlace(span(2, 2, 1, 1))).toBe("B2, back-left quarter");
    expect(binPlace(span(3, 2, 1, 1))).toBe("B2, front-left quarter");
    expect(binPlace(span(3, 3, 1, 1))).toBe("B2, front-right quarter");
  });

  it("names a bin over several units by the units it touches, then its half edges", () => {
    // 1.5 x 2 from D3 to the left half of E4.
    expect(binPlace(span(4, 6, 4, 3))).toBe("D3-E4, left half of E");
    // 1 x 1 from the right half of F3 to the left half of G3.
    expect(binPlace(span(4, 11, 2, 2))).toBe(
      "F3-G3, right half of F and left half of G",
    );
    // 1 x 1.5 from A2 into the back half of A3.
    expect(binPlace(span(2, 0, 3, 2))).toBe("A2-A3, back half of 3");
    // The front half of a row, from the front half of row 2.
    expect(binPlace(span(3, 0, 3, 2))).toBe("A2-A3, front half of 2");
  });

  it("joins a half across and a half in depth with and", () => {
    expect(binPlace(span(2, 3, 3, 1))).toBe(
      "B2-B3, right half and back half of 3",
    );
  });

  it("writes sizes across by front to back, in units", () => {
    expect(binSize(span(0, 0, 10, 2))).toBe("1×5");
    expect(binSize(span(0, 0, 2, 1))).toBe("0.5×1");
    expect(binSize(span(0, 0, 4, 3))).toBe("1.5×2");
    expect(binSizeSpoken(span(0, 0, 2, 1))).toBe("0.5 by 1");
    expect(binSizeAndHeight(span(0, 0, 10, 2), 6)).toBe("1×5 · 6U");
    expect(binSizeAndHeight(span(0, 0, 10, 2), null)).toBe("1×5");
  });
});

describe("where a bin lands when it is moved", () => {
  it("snaps a whole bin to the unit tapped, whichever quarter the thumb hits", () => {
    const whole = span(0, 0, 4, 2);
    expect(isWholeBin(whole)).toBe(true);
    expect(moveTarget(whole, { rowIdx: 5, colIdx: 7 })).toEqual(
      span(4, 6, 4, 2),
    );
    expect(moveTarget(whole, { rowIdx: 4, colIdx: 6 })).toEqual(
      span(4, 6, 4, 2),
    );
  });

  it("puts a bin with a half edge on the cell tapped", () => {
    const half = span(0, 0, 2, 1);
    expect(isWholeBin(half)).toBe(false);
    expect(moveTarget(half, { rowIdx: 5, colIdx: 7 })).toEqual(
      span(5, 7, 2, 1),
    );
    expect(isWholeBin(span(0, 1, 2, 2))).toBe(false);
  });

  it("makes a rectangle from two opposite corners in either order", () => {
    expect(
      rectFromCorners({ rowIdx: 3, colIdx: 5 }, { rowIdx: 1, colIdx: 2 }),
    ).toEqual(span(1, 2, 3, 4));
  });
});

describe("free space", () => {
  it("lists the cells no bin covers and counts them in units of area", () => {
    const free = freeCells(2, 4, [span(0, 0, 2, 2)]);
    expect(free).toHaveLength(4);
    expect(free[0]).toEqual({ rowIdx: 0, colIdx: 2 });
    expect(freeUnitsText(4)).toBe("1");
    expect(freeUnitsText(108)).toBe("27");
    expect(freeUnitsText(106)).toBe("26.5");
    // 9 x 6 with a 4 x 10 cell bin and its 2 free cells in the next unit.
    expect(freeUnitsText(2)).toBe("0.5");
  });

  it("names a free area for a screen reader", () => {
    expect(freeCellName(span(10, 4, 2, 2))).toBe("C6, free unit");
    expect(freeCellName(span(6, 10, 2, 1))).toBe("F4, left half, free");
    expect(freeCellName(span(6, 11, 1, 1))).toBe(
      "F4, back-right quarter, free",
    );
  });
});

describe("the map's axes", () => {
  it("splits nothing when no bin has a half edge", () => {
    const axes = binMapAxes(12, 18, [span(0, 0, 10, 2), span(0, 6, 4, 4)]);
    expect(axes.cols).toHaveLength(9);
    expect(axes.rows).toHaveLength(6);
    expect(axes.cols.some(Boolean)).toBe(false);
    expect(axes.rows.some(Boolean)).toBe(false);
  });

  it("splits only the unit column a 0.5 x 1 bin cuts", () => {
    const axes = binMapAxes(12, 18, [span(4, 10, 2, 1), span(4, 11, 2, 1)]);
    expect(axes.cols.map((s, i) => (s ? i : -1)).filter((i) => i >= 0)).toEqual(
      [5],
    );
    expect(axes.rows.some(Boolean)).toBe(false);
  });

  it("splits only the unit row a 1 x 1.5 bin cuts", () => {
    const axes = binMapAxes(12, 18, [span(4, 0, 3, 2)]);
    expect(axes.cols.some(Boolean)).toBe(false);
    expect(axes.rows.map((s, i) => (s ? i : -1)).filter((i) => i >= 0)).toEqual(
      [3],
    );
  });

  it("splits the unit the grid's own half edge ends in", () => {
    const axes = binMapAxes(12, 19, []);
    expect(axes.cols).toHaveLength(10);
    expect(axes.cols[9]).toBe(true);
    expect(axes.cols.slice(0, 9).some(Boolean)).toBe(false);
  });

  it("splits every unit while Half units is on", () => {
    const axes = binMapAxes(12, 18, [], true);
    expect(axes.cols.every(Boolean)).toBe(true);
    expect(axes.rows.every(Boolean)).toBe(true);
  });

  it("draws a whole unit as one track and a split unit as two, a half edge as one", () => {
    const tracks = mapTracks([false, true], 4);
    expect(tracks.map((t) => [t.unit, t.fromCell, t.cells])).toEqual([
      [0, 0, 2],
      [1, 2, 1],
      [1, 3, 1],
    ]);
    // 3 cells: the second unit holds one cell only.
    expect(mapTracks([false, true], 3).map((t) => [t.unit, t.cells])).toEqual([
      [0, 2],
      [1, 1],
    ]);
  });
});

describe("what the map draws", () => {
  it("finds the tracks a run of cells touches, taking a part-covered track whole", () => {
    const tracks = mapTracks([false, true, false], 6);
    // Units 0 and 2 are whole tracks; unit 1 is two.
    expect(trackExtent(tracks, 0, 2)).toEqual({ start: 0, count: 1 });
    expect(trackExtent(tracks, 2, 1)).toEqual({ start: 1, count: 1 });
    expect(trackExtent(tracks, 2, 2)).toEqual({ start: 1, count: 2 });
    expect(trackExtent(tracks, 1, 2)).toEqual({ start: 0, count: 2 });
    expect(trackExtent(tracks, 9, 1)).toEqual({ start: 0, count: 0 });
  });

  it("draws a free unit as one area and a free half as its own", () => {
    // 2 x 3 units; unit column 1 is split by two half bins in row unit 0.
    const taken = [span(0, 0, 2, 2), span(0, 2, 2, 1), span(0, 3, 2, 1)];
    const axes = binMapAxes(4, 6, taken);
    const free = drawnFreeAreas(4, 6, axes, taken);
    // Row unit 1: column 0 whole, column 1 as two halves, column 2 whole; row unit 0: only column unit 2.
    expect(free.map((a) => [a.rowIdx, a.colIdx, a.rowSpan, a.colSpan])).toEqual(
      [
        [0, 4, 2, 2],
        [2, 0, 2, 2],
        [2, 2, 2, 1],
        [2, 3, 2, 1],
        [2, 4, 2, 2],
      ],
    );
  });

  it("draws a bin's free neighbour split when Half units is on", () => {
    const taken = [span(0, 0, 2, 2)];
    const axes = binMapAxes(2, 4, taken, true);
    const free = drawnFreeAreas(2, 4, axes, taken);
    expect(free).toHaveLength(4);
    expect(free.every((a) => a.rowSpan === 1 && a.colSpan === 1)).toBe(true);
  });

  it("knows whether a choice still lies on drawn edges", () => {
    const whole = binMapAxes(12, 18, []);
    const split = binMapAxes(12, 18, [], true);
    expect(isDrawn(span(0, 0, 2, 2), whole, 12, 18)).toBe(true);
    expect(isDrawn(span(0, 1, 1, 1), whole, 12, 18)).toBe(false);
    expect(isDrawn(span(0, 1, 1, 1), split, 12, 18)).toBe(true);
    // The grid's far edge is an edge.
    expect(isDrawn(span(10, 16, 2, 2), whole, 12, 18)).toBe(true);
  });

  it("lists only whole free units for Fill, row by row, leaving free halves", () => {
    const taken = [span(0, 0, 2, 1), span(0, 1, 2, 1)];
    // A 2 x 3 unit grid: unit (0,0) holds two half bins, so it is taken; the other five are free.
    expect(
      wholeFreeUnits(4, 6, taken).map((u) => [u.rowIdx, u.colIdx]),
    ).toEqual([
      [0, 2],
      [0, 4],
      [2, 0],
      [2, 2],
      [2, 4],
    ]);
    // A bin that takes half of a unit leaves that unit's other half free, which is not a whole unit.
    expect(wholeFreeUnits(2, 2, [span(0, 0, 2, 1)])).toEqual([]);
  });
});

describe("a tool's name in a narrow bin", () => {
  it("keeps a leading number and unit together", () => {
    expect(splitToolName("2.5 mm hex driver")).toEqual({
      head: "2.5 mm",
      rest: "hex driver",
    });
    expect(splitToolName("3 mm hex driver")).toEqual({
      head: "3 mm",
      rest: "hex driver",
    });
    expect(splitToolName("1/4 in socket")).toEqual({
      head: "1/4 in",
      rest: "socket",
    });
    expect(splitToolName("10mm spanner")).toEqual({
      head: "10mm",
      rest: "spanner",
    });
  });

  it("splits any other name after its first word", () => {
    expect(splitToolName("T10 Torx driver")).toEqual({
      head: "T10",
      rest: "Torx driver",
    });
    expect(splitToolName("Caliper")).toEqual({ head: "Caliper", rest: "" });
    // A number that is not followed by a unit is just a first word.
    expect(splitToolName("5 piece set")).toEqual({
      head: "5",
      rest: "piece set",
    });
  });
});

describe("heights", () => {
  it("accepts whole numbers from 1 to 30", () => {
    expect(isHeight(1)).toBe(true);
    expect(isHeight(30)).toBe(true);
    for (const bad of [0, 31, 6.5, -1, Number.NaN, "6", null, undefined]) {
      expect(isHeight(bad)).toBe(false);
    }
    expect(HEIGHT_MESSAGE).toBe(
      "A height is a whole number of units of 7 mm, 1 to 30.",
    );
  });

  it("writes 6U, or nothing", () => {
    expect(heightText(6)).toBe("6U");
    expect(heightText(null)).toBeNull();
    expect(heightSpoken(6)).toBe("6U, 42 millimetres high");
    expect(heightSpoken(null)).toBeNull();
  });

  it("gives each option with the lip", () => {
    expect(heightOption(null)).toEqual({ value: null, label: "Not recorded" });
    expect(heightOption(1).label).toBe("1U · 7 mm, 11 with lip");
    expect(heightOption(2).label).toBe("2U · 14 mm, 18 with lip");
    expect(heightOption(3).label).toBe("3U · 21 mm, 25 with lip");
    expect(heightOption(6).label).toBe("6U · 42 mm, 46 with lip");
    expect(heightOption(30).label).toBe("30U · 210 mm, 214 with lip");
    const all = heightOptions();
    expect(all).toHaveLength(31);
    expect(all[0]?.value).toBeNull();
    expect(all[30]?.value).toBe(30);
  });
});

describe("label text", () => {
  it("writes BIN, the size and the height", () => {
    expect(binLabelText(span(0, 0, 10, 2), 6, 13)).toBe("BIN 1×5 6U");
    expect(binLabelText(span(0, 0, 10, 2), null, 13)).toBe("BIN 1×5");
    expect(binLabelText(span(0, 0, 2, 1), 3, 13)).toBe("BIN 0.5×1 3U");
  });

  it("leaves BIN out when the line is longer than 13, then the height too", () => {
    expect(binLabelText(span(0, 0, 3, 3), 6, 13)).toBe("1.5×1.5 6U");
    expect(binLabelText(span(0, 0, 3, 3), null, 13)).toBe("BIN 1.5×1.5");
    // Without BIN "11.5×11.5 12U" is still 13 characters: it fits 13, not 12.
    expect(binLabelText(span(0, 0, 23, 23), 12, 13)).toBe("11.5×11.5 12U");
    expect(binLabelText(span(0, 0, 23, 23), 12, 12)).toBe("11.5×11.5");
    expect(binLabelText(span(0, 0, 23, 23), null, 13)).toBe("BIN 11.5×11.5");
    expect(binLabelText(span(0, 0, 23, 23), null, 8)).toBe("11.5×11.5");
  });

  it("writes the full text for a label with room", () => {
    expect(binLabelFull(span(0, 0, 3, 3), 6)).toBe("BIN 1.5×1.5 6U");
    expect(binLabelFull(span(0, 0, 3, 3), null)).toBe("BIN 1.5×1.5");
  });

  it("advises on where to stick it, by how wide the bin is", () => {
    expect(binLabelAdvice({ colSpan: 2 })).toBe(
      "Stick it on the bin's label tab, where you see it from above, or on the front wall of a bin 3U or taller.",
    );
    expect(binLabelAdvice({ colSpan: 1 })).toBe(
      "Stick it on the side wall or on top of a lid: it is wider than this bin's front.",
    );
  });
});

describe("what an assistant is told", () => {
  const rect = (col: number, row: number, across: number, deep: number) =>
    rectToCells({ col, row, across, deep });

  it("describes a bin with where it sits, its size and its height", () => {
    const span = rect(0, 0, 1, 5);
    expect(binDescription(span, span, 6)).toBe("bin at A1-A5, 1×5, 6U high");
    expect(binDescription(span, span, null)).toBe("bin at A1-A5, 1×5");
  });

  it("describes a half bin by its half, and a bin off the grid by its footprint", () => {
    const half = rect(5.5, 2, 0.5, 1);
    expect(binDescription(half, half, 3)).toBe(
      "bin at F3, right half, 0.5×1, 3U high",
    );
    expect(binDescription(null, rect(0, 0, 1, 1), null)).toBe(
      "bin off the grid, 1×1",
    );
  });

  it("gives a bin grid's size in units, deep by across, never in cells", () => {
    expect(gridDescription(12, 18)).toBe("9 × 6 Gridfinity units");
    expect(gridDescription(12, 19)).toBe("9.5 × 6 Gridfinity units");
    expect(gridUnitsRowsByCols(12, 18)).toBe("6x9");
    expect(gridUnitsRowsByCols(12, 19)).toBe("6x9.5");
    expect(gridUnitsRowsByCols(13, 18)).toBe("6.5x9");
  });
});

describe("spotAt", () => {
  const grid = { rows: 12, cols: 18 };
  const two = { rowSpan: 4, colSpan: 4 }; // a 2×2 bin
  const taken = [
    {
      name: "Bin 3",
      span: rectToCells({ col: 0, row: 0, across: 1, deep: 5 }),
    },
  ];

  it("puts a whole bin's back-left corner on the unit tapped, whichever cell of it the thumb hits", () => {
    expect(spotAt(two, { rowIdx: 7, colIdx: 9 }, grid, taken)).toEqual({
      kind: "ok",
      rect: { rowIdx: 6, colIdx: 8, rowSpan: 4, colSpan: 4 },
    });
  });

  it("puts a bin with a half edge on the cell tapped", () => {
    const half = { rowSpan: 2, colSpan: 1 }; // 0.5×1
    expect(spotAt(half, { rowIdx: 4, colIdx: 11 }, grid, taken)).toEqual({
      kind: "ok",
      rect: { rowIdx: 4, colIdx: 11, rowSpan: 2, colSpan: 1 },
    });
  });

  it("says the bin would go past the edge, or which bins are in the way", () => {
    expect(spotAt(two, { rowIdx: 10, colIdx: 0 }, grid, taken)).toEqual({
      kind: "outside",
    });
    expect(spotAt(two, { rowIdx: 17, colIdx: 17 }, grid, taken)).toEqual({
      kind: "outside",
    });
    expect(spotAt(two, { rowIdx: 0, colIdx: 0 }, grid, taken)).toEqual({
      kind: "blocked",
      by: ["Bin 3"],
    });
    // right beside a bin is free
    expect(spotAt(two, { rowIdx: 0, colIdx: 2 }, grid, taken).kind).toBe("ok");
  });
});
