import { describe, expect, it } from "vitest";
import { binMapAxes, liftFirstText, rectToCells } from "@/lib/bin-grid";
import type { Span } from "@/lib/grid";
import {
  addedToast,
  afterAxesChange,
  type BinData,
  type BinGridData,
  binFacts,
  cancel,
  changesFor,
  checkPlacement,
  describe as describeState,
  fillChanges,
  filledToast,
  fillPlan,
  gridCaption,
  heightToast,
  liftedToast,
  movedAwayToast,
  NOTHING,
  placedSpans,
  planGrid,
  startMove,
  startPut,
  startSize,
  tap,
  toBinMap,
  undoLine,
} from "./bin-model";
import type { CompartmentItem } from "./model";

const R = (col: number, row: number, across: number, deep: number): Span =>
  rectToCells({ col, row, across, deep });

const tool = (name: string): CompartmentItem => ({
  itemId: `i-${name}`,
  name,
  spec: null,
  pictureChoice: null,
  qty: 1,
  minQty: null,
  minQtyInForce: null,
  state: "ok",
  unit: "pcs",
  kind: "tool",
  href: "#",
});

function bin(
  id: string,
  name: string,
  rect: Span | null,
  items: CompartmentItem[] = [],
  heightUnits: number | null = null,
  place: string | null = null,
): BinData {
  return {
    id,
    code: null,
    name,
    rowIdx: rect?.rowIdx ?? null,
    colIdx: rect?.colIdx ?? null,
    rowSpan: rect?.rowSpan ?? 2,
    colSpan: rect?.colSpan ?? 2,
    place,
    size: rect
      ? `${rect.colSpan / 2}×${rect.rowSpan / 2}`.replace(/\.0$/, "")
      : "1×1",
    heightUnits,
    items,
  };
}

const rect = (col: number, row: number, a: number, d: number) =>
  R(col, row, a, d);

/** A 9 x 6 drawer: Bin 1 (A1-A5, holds a tool), Bin 4 (D1-E2), Bin 5 and Bin 6 (F1, G1), an empty 1x1 Bin 7 at F2. */
const BIN1 = bin(
  "b1",
  "Bin 1",
  rect(0, 0, 1, 5),
  [tool("2.5 mm hex driver")],
  6,
  "A1-A5",
);
const BIN4 = bin("b4", "Bin 4", rect(3, 0, 2, 2), [], 6, "D1-E2");
const BIN5 = bin("b5", "Bin 5", rect(5, 0, 1, 1), [], 3, "F1");
const BIN6 = bin("b6", "Bin 6", rect(6, 0, 1, 1), [], 3, "G1");
const BIN7 = bin("b7", "Bin 7", rect(5, 1, 1, 1), [], 3, "F2");
const OFF = bin("b8", "Bin 8", null, [], null, null);
const GRID: BinGridData = {
  id: "g",
  name: "Drawer 2",
  code: "AAAAAA",
  rows: 12,
  cols: 18,
  bins: [BIN1, BIN4, BIN5, BIN6, BIN7],
  offGrid: [OFF],
  newBinHeight: 3,
  nextBinNumber: 9,
};
const free = (c: number, r: number) => R(c, r, 1, 1);
const ctx = { freeCellCount: 4 * 27, height: null as number | null };
const on = (state = NOTHING) => describeState(state, GRID, ctx);

describe("choosing in a drawer", () => {
  it("chooses a free unit, grows a rectangle with the next tap and names the size", () => {
    let state = tap(NOTHING, { kind: "free", span: free(2, 5) }, GRID.bins);
    expect(on(state).strip).toBe(
      "C6 chosen. Add a 1×1 bin, or tap the opposite corner for a bigger one.",
    );
    expect(on(state).label).toBe("Add bin C6");
    state = tap(state, { kind: "free", span: free(4, 5) }, GRID.bins);
    expect(on(state).strip).toBe(
      "C6-E6 chosen: a bin 3 across and 1 front to back.",
    );
    expect(on(state).label).toBe("Add bin C6-E6");
    expect(on(state).planned).toMatchObject({ kind: "add" });
  });

  it("a tap on the only chosen unit clears it, and on a chosen unit of a bigger choice starts again there", () => {
    const one = tap(NOTHING, { kind: "free", span: free(2, 5) }, GRID.bins);
    expect(tap(one, { kind: "free", span: free(2, 5) }, GRID.bins)).toEqual(
      NOTHING,
    );
    const two = tap(one, { kind: "free", span: free(3, 5) }, GRID.bins);
    const again = tap(two, { kind: "free", span: free(3, 5) }, GRID.bins);
    expect(again.free).toEqual(free(3, 5));
  });

  it("a tap on a bin chooses that bin alone, and a free tap after it starts a new choice", () => {
    const grown = tap(NOTHING, { kind: "free", span: free(2, 5) }, GRID.bins);
    const bin1 = tap(grown, { kind: "bin", binId: "b1" }, GRID.bins);
    expect(bin1).toMatchObject({ binId: "b1", free: null });
    expect(tap(bin1, { kind: "bin", binId: "b1" }, GRID.bins)).toEqual(NOTHING);
    const next = tap(bin1, { kind: "free", span: free(4, 6) }, GRID.bins);
    expect(next).toMatchObject({ binId: null, free: free(4, 6) });
  });

  it("says a bin is in the way and leaves the primary off", () => {
    let state = tap(NOTHING, { kind: "free", span: free(5, 3) }, GRID.bins);
    state = tap(state, { kind: "free", span: free(5, 2) }, GRID.bins);
    state = tap(state, { kind: "free", span: free(5, 1) }, GRID.bins);
    const choice = on(state);
    expect(choice.strip).toBe("Bin 7 is in the way. Choose free units only.");
    expect(choice.planned).toBeNull();
  });

  it("words a chosen bin, with its height and what it holds", () => {
    expect(on({ ...NOTHING, binId: "b4" }).strip).toBe(
      "Bin 4 chosen: D1-E2, a 2×2 bin, 6U high. It is empty.",
    );
    expect(on({ ...NOTHING, binId: "b1" }).strip).toBe(
      "Bin 1 chosen: A1-A5, 1×5, 6U high. It holds 2.5 mm hex driver.",
    );
  });

  it("says the free space when nothing is chosen, and after an Add nothing is chosen", () => {
    expect(on().strip).toBe(
      "27 free units. Tap a free unit to start a bin, or tap a bin.",
    );
    expect(
      describeState(NOTHING, GRID, { freeCellCount: 106, height: null }).strip,
    ).toBe("26.5 free units. Tap a free unit to start a bin, or tap a bin.");
    expect(NOTHING).toMatchObject({ free: null, binId: null, mode: "choose" });
  });

  it("names the height the new bin gets, and a primary for a half edge", () => {
    const state = { ...NOTHING, free: R(2, 5, 1, 1) };
    expect(describeState(state, GRID, { ...ctx, height: 6 }).strip).toBe(
      "C6 chosen. Add a 1×1 bin, 6U high, or tap the opposite corner for a bigger one.",
    );
    const half = { ...NOTHING, free: rect(5, 2, 0.5, 1) };
    const choice = describeState(half, GRID, { ...ctx, height: 3 });
    expect(choice.strip).toBe(
      "F3, left half chosen: a bin 0.5 across and 1 front to back, 3U high.",
    );
    expect(choice.label).toBe("Add 0.5×1 bin");
    // One tap with Half units on is a quarter, and the primary says so.
    const quarter = {
      ...NOTHING,
      free: { rowIdx: 6, colIdx: 6, rowSpan: 1, colSpan: 1 },
    };
    const q = describeState(quarter, GRID, { ...ctx, height: 3 });
    expect(q.strip).toBe(
      "D4, back-left quarter chosen: a bin 0.5 across and 0.5 front to back, 3U high.",
    );
    expect(q.label).toBe("Add 0.5×0.5 bin");
  });
});

describe("Half units off", () => {
  const axesOn = binMapAxes(12, 18, [], true);
  const axesOff = binMapAxes(12, 18, [], false);
  it("clears a choice the map no longer draws and keeps a chosen bin", () => {
    const half = {
      ...NOTHING,
      free: { rowIdx: 6, colIdx: 6, rowSpan: 1, colSpan: 1 },
    };
    expect(afterAxesChange(half, axesOn, 12, 18)).toEqual(half);
    expect(afterAxesChange(half, axesOff, 12, 18).free).toBeNull();
    const whole = { ...NOTHING, free: R(3, 3, 1, 1) };
    expect(afterAxesChange(whole, axesOff, 12, 18)).toEqual(whole);
    const chosen = { ...NOTHING, binId: "b1" };
    expect(afterAxesChange(chosen, axesOff, 12, 18)).toEqual(chosen);
  });
});

describe("move, swap and put back", () => {
  it("points the bin's back-left corner at the unit tapped and says where it goes", () => {
    let state = startMove("b4");
    expect(on(state).strip).toBe(
      "Tap where Bin 4 goes. Its back-left corner goes on the unit you tap.",
    );
    // Whichever quarter of the unit the thumb hits: D4's back-right quarter.
    state = tap(
      state,
      { kind: "free", span: { rowIdx: 6, colIdx: 7, rowSpan: 1, colSpan: 1 } },
      GRID.bins,
    );
    expect(state.target).toEqual(rect(3, 3, 2, 2));
    const choice = on(state);
    expect(choice.strip).toBe("Bin 4 goes to D4-E5.");
    expect(choice.label).toBe("Move here");
    expect(choice.outline?.text).toBe("D4-E5");
    expect(changesFor(choice.planned as never, null)).toEqual([
      { op: "place", binId: "b4", rect: rect(3, 3, 2, 2) },
    ]);
  });

  it("a bin with a half edge moves by cells and says so", () => {
    const half = bin("h", "Bin 14", R(5.5, 2, 0.5, 1), [], 3, "F3, right half");
    const grid = { ...GRID, bins: [...GRID.bins, half] };
    expect(describeState(startMove("h"), grid, ctx).strip).toBe(
      "Tap where Bin 14 goes. Its back-left corner goes on the cell you tap.",
    );
    const state = tap(
      startMove("h"),
      { kind: "free", span: { rowIdx: 8, colIdx: 13, rowSpan: 1, colSpan: 1 } },
      grid.bins,
    );
    expect(state.target).toEqual({
      rowIdx: 8,
      colIdx: 13,
      rowSpan: 2,
      colSpan: 1,
    });
  });

  it("swaps with a bin of the same size and shape, and refuses anything else", () => {
    let state = tap(startMove("b5"), { kind: "bin", binId: "b6" }, GRID.bins);
    let choice = on(state);
    expect(choice.strip).toBe("Bin 5 and Bin 6 swap places.");
    expect(choice.label).toBe("Swap");
    expect(changesFor(choice.planned as never, null)).toEqual([
      { op: "place", binId: "b5", rect: rect(6, 0, 1, 1) },
      { op: "place", binId: "b6", rect: rect(5, 0, 1, 1) },
    ]);
    // Onto the 2x2: it does not fit.
    state = tap(startMove("b5"), { kind: "bin", binId: "b4" }, GRID.bins);
    choice = on(state);
    expect(choice.strip).toBe("Bin 5 does not fit there: Bin 4 is in the way.");
    expect(choice.planned).toBeNull();
    // Past the edge.
    state = tap(
      startMove("b4"),
      { kind: "free", span: R(8, 5, 1, 1) },
      GRID.bins,
    );
    expect(on(state).strip).toBe(
      "Bin 4 does not fit there: it would go past the edge of the grid.",
    );
  });

  it("puts a bin back from off the grid, with no swap", () => {
    const state = tap(
      startPut("b8"),
      { kind: "free", span: R(2, 5, 1, 1) },
      GRID.bins,
      GRID.offGrid,
    );
    const choice = on(state);
    expect(on(startPut("b8")).strip).toBe("Tap where Bin 8 goes.");
    expect(choice.strip).toBe("Bin 8 goes to C6.");
    expect(choice.label).toBe("Put here");
    expect(choice.planned).toMatchObject({ kind: "put" });
    const onBin = tap(
      startPut("b8"),
      { kind: "bin", binId: "b5" },
      GRID.bins,
      GRID.offGrid,
    );
    expect(on(onBin).strip).toBe(
      "Bin 8 does not fit there: Bin 5 is in the way.",
    );
  });

  it("checks a placement against the grid and the bins", () => {
    expect(checkPlacement(BIN4, rect(3, 0, 2, 2), GRID.bins, 12, 18).kind).toBe(
      "same",
    );
    expect(checkPlacement(BIN4, rect(3, 2, 2, 2), GRID.bins, 12, 18).kind).toBe(
      "free",
    );
    expect(checkPlacement(BIN4, rect(8, 0, 2, 2), GRID.bins, 12, 18).kind).toBe(
      "outside",
    );
  });
});

describe("change size", () => {
  it("asks for two corners, then names the new size", () => {
    let state = startSize("b4");
    expect(on(state).strip).toBe("Tap two corners for Bin 4's new size.");
    state = tap(state, { kind: "free", span: R(3, 2, 1, 1) }, GRID.bins);
    expect(on(state).strip).toBe("Now tap the opposite corner.");
    state = tap(state, { kind: "free", span: R(5, 2, 1, 1) }, GRID.bins);
    const choice = on(state);
    expect(choice.strip).toBe("Bin 4 becomes D3-F3, a 3×1 bin.");
    expect(choice.label).toBe("Change size");
    // Taking in free units only: no sheet, a single place.
    expect((choice.planned as { removes: BinData[] }).removes).toEqual([]);
  });

  it("takes in an empty bin, which is removed, and refuses one that holds something", () => {
    // Bin 5 (F1) to F1-G1: Bin 6 is in the way and empty.
    let state = startSize("b5");
    state = tap(state, { kind: "bin", binId: "b5" }, GRID.bins);
    state = tap(state, { kind: "bin", binId: "b6" }, GRID.bins);
    const choice = on(state);
    expect(choice.strip).toBe("Bin 5 becomes F1-G1, a 2×1 bin.");
    const planned = choice.planned as { removes: BinData[] };
    expect(planned.removes.map((b) => b.id)).toEqual(["b6"]);
    expect(changesFor(choice.planned as never, null)).toEqual([
      { op: "remove", binId: "b6" },
      { op: "place", binId: "b5", rect: rect(5, 0, 2, 1) },
    ]);
    // Over Bin 1, which holds a tool.
    let held = startSize("b4");
    held = tap(held, { kind: "bin", binId: "b4" }, GRID.bins);
    held = tap(held, { kind: "bin", binId: "b1" }, GRID.bins);
    const refused = on(held);
    expect(refused.planned).toBeNull();
    expect(refused.strip).toBe(
      "Bin 1 (A1-A5) holds 2.5 mm hex driver. Put it in another bin, or lift Bin 1 out first.",
    );
  });

  it("names a half edge in words", () => {
    let state = startSize("b4");
    state = tap(state, { kind: "free", span: R(3, 0, 1, 1) }, GRID.bins);
    state = tap(
      state,
      { kind: "free", span: { rowIdx: 2, colIdx: 8, rowSpan: 1, colSpan: 1 } },
      GRID.bins,
    );
    // D1 to the back half of row 2... the corners are cells; the strip names the units and halves.
    expect(on(state).strip).toBe(
      "Bin 4 becomes D1-E2, left half of E and back half of 2, a 1.5×1.5 bin.",
    );
  });

  it("Escape and Cancel clear a bin or free units that are merely chosen", () => {
    expect(cancel({ ...NOTHING, mode: "choose", binId: "b4" })).toEqual(
      NOTHING,
    );
    expect(liftFirstText(1)).toBe(
      "Lift the bins off the grid first: 1 bin sits on it.",
    );
    expect(liftFirstText(14)).toBe(
      "Lift the bins off the grid first: 14 bins sit on it.",
    );
  });

  it("cancel goes back to the bin chosen, or to nothing after a put back", () => {
    expect(cancel(startMove("b4"))).toMatchObject({
      mode: "choose",
      binId: "b4",
    });
    expect(cancel(startPut("b8"))).toEqual(NOTHING);
  });
});

describe("what a primary sends, and what the page says after", () => {
  it("adds with the height, or none", () => {
    const planned = { kind: "add" as const, rect: rect(2, 5, 1, 1) };
    expect(changesFor(planned, 6)).toEqual([
      { op: "add", rect: rect(2, 5, 1, 1), heightUnits: 6 },
    ]);
    expect(changesFor(planned, null)[0]).toMatchObject({ heightUnits: null });
  });

  it("fills only whole free units, row by row, and says what stays free", () => {
    const fill = fillChanges(GRID, 3);
    expect(fill).toHaveLength(42);
    expect(fill[0]).toEqual({
      op: "add",
      rect: rect(1, 0, 1, 1),
      heightUnits: 3,
    });
    expect(fillPlan(GRID, 4 * 42)).toEqual({
      count: 42,
      first: 9,
      last: 50,
      halvesStay: false,
    });
    const withHalf = {
      ...GRID,
      bins: [...GRID.bins, bin("h", "Bin 9", R(5, 2, 0.5, 1))],
    };
    expect(fillChanges(withHalf, null)).toHaveLength(41);
    expect(fillPlan(withHalf, 4 * 42 - 2).halvesStay).toBe(true);
  });

  it("words the toasts and the undo lines", () => {
    expect(addedToast("Bin 1", "A1-A5", 6)).toBe("Added Bin 1 at A1-A5, 6U.");
    expect(addedToast("Bin 1", "A1-A5", null)).toBe("Added Bin 1 at A1-A5.");
    expect(addedToast("Bin 14", "F3, right half", 3)).toBe(
      "Added Bin 14 at F3, right half, 3U.",
    );
    expect(filledToast(27, 3)).toBe("Added 27 bins of 1×1, 3U.");
    expect(filledToast(27, null)).toBe("Added 27 bins of 1×1.");
    expect(heightToast("Bin 4", 9)).toBe("Bin 4 is 9U high now.");
    expect(heightToast("Bin 4", null)).toBe(
      "Bin 4's height is not recorded now.",
    );
    expect(liftedToast("Bin 4", "Drawer 2")).toBe(
      "Lifted Bin 4 out. It is off the grid, still in Drawer 2.",
    );
    expect(undoLine("add", { a: "Bin 12" })).toBe("Undo: added Bin 12");
    expect(undoLine("swap", { a: "Bin 5", b: "Bin 6" })).toBe(
      "Undo: swapped Bin 5 and Bin 6",
    );
    expect(undoLine("fill", { a: "", count: 27 })).toBe("Undo: added 27 bins");
    expect(undoLine("height", { a: "Bin 4" })).toBe("Undo: Bin 4's height");
  });
});

describe("what the map and the cards say", () => {
  it("gives a bin's name, spoken place and, only when asked, its height", () => {
    const cells = toBinMap([BIN1, OFF]);
    expect(cells).toHaveLength(1);
    expect(cells[0]).toMatchObject({
      id: "b1",
      name: "Bin 1",
      spoken: "Bin 1, A1-A5",
    });
    expect(cells[0]?.height).toBeUndefined();
    expect(toBinMap([BIN1], { showHeight: true })[0]?.height).toBe("6U");
    expect(toBinMap([BIN7])[0]?.state).toBe("empty");
    expect(placedSpans([BIN1, OFF])).toHaveLength(1);
  });

  it("writes a bin's facts with and without a height", () => {
    expect(binFacts(BIN1)).toBe("A1-A5 · 1×5 units · 6U");
    expect(binFacts({ place: "A1-A5", size: "1×5", heightUnits: null })).toBe(
      "A1-A5 · 1×5 units",
    );
  });
});

describe("Add a grid", () => {
  it("takes units, whole or half, and refuses the rest with the sentence", () => {
    const ok = planGrid({ mode: "units", across: "9.5", deep: "6" });
    expect(ok).toMatchObject({ across: 9.5, deep: 6, errors: {} });
    const bad = planGrid({ mode: "units", across: "25", deep: "6.25" });
    expect(bad.across).toBeNull();
    expect(bad.errors.across).toBe(
      "Type units from 1 to 24, whole or half, such as 9.5.",
    );
    expect(bad.errors.deep).toBe("Type units from 1 to 12, whole or half.");
    expect(planGrid({ mode: "units", across: "", deep: "" }).across).toBeNull();
  });

  it("works out units from the inside size and states the spare", () => {
    const plan = planGrid({
      mode: "inside",
      width: "390",
      depth: "260",
      halfAcross: false,
      halfDeep: false,
    });
    expect(plan).toMatchObject({
      across: 9,
      deep: 6,
      tight: false,
      offers: [],
    });
    expect(plan.line).toEqual({
      lead: "9 × 6 units:",
      rest: "378 × 252 mm of baseplate, 12 mm and 8 mm to spare.",
    });
  });

  it("offers the spare as half a unit only when it fits, and uses it when asked", () => {
    const offered = planGrid({
      mode: "inside",
      width: "410",
      depth: "260",
      halfAcross: false,
      halfDeep: false,
    });
    expect(offered.offers).toEqual([
      {
        axis: "across",
        text: "Use 21 mm of the 32 mm across as half a unit: 9.5 × 6",
      },
    ]);
    const used = planGrid({
      mode: "inside",
      width: "410",
      depth: "260",
      halfAcross: true,
      halfDeep: false,
    });
    expect(used).toMatchObject({ across: 9.5, deep: 6 });
    expect(used.line?.lead).toBe("9.5 × 6 units:");
    expect(used.line?.rest).toBe(
      "399 × 252 mm of baseplate, 11 mm and 8 mm to spare.",
    );
  });

  it("says tight, and refuses too small and too big", () => {
    expect(
      planGrid({
        mode: "inside",
        width: "379",
        depth: "253",
        halfAcross: false,
        halfDeep: false,
      }).tight,
    ).toBe(true);
    const small = planGrid({
      mode: "inside",
      width: "40",
      depth: "260",
      halfAcross: false,
      halfDeep: false,
    });
    expect(small.errors.across).toBe(
      "Under 43 mm there is no room for a unit.",
    );
    const big = planGrid({
      mode: "inside",
      width: "1600",
      depth: "600",
      halfAcross: false,
      halfDeep: false,
    });
    expect(big.errors.across).toBe(
      "That makes 38 units across; a grid holds at most 24. Enter the drawer as two places, left and right.",
    );
    expect(big.errors.deep).toBe(
      "That makes 14 units front to back; a grid holds at most 12. Enter the drawer as two places, front and back.",
    );
    expect(
      planGrid({
        mode: "inside",
        width: "",
        depth: "x",
        halfAcross: false,
        halfDeep: false,
      }).errors,
    ).toEqual({
      across: "Type the inside width in mm, such as 390.",
      deep: "Type the inside depth in mm, such as 260.",
    });
  });

  it("captions the preview", () => {
    expect(gridCaption(9, 6)).toBe(
      "9 units across (A–I) × 6 front to back · 54 free units",
    );
    expect(gridCaption(9.5, 6)).toBe(
      "9.5 units across (A–J, J half) × 6 front to back · 57 free units",
    );
  });
});

describe("movedAwayToast", () => {
  it("names the place, and the spot on its grid when there is one", () => {
    expect(movedAwayToast("Bin 4", "Drawer 3")).toBe(
      "Moved Bin 4 to Drawer 3.",
    );
    expect(movedAwayToast("Bin 4", "Drawer 3", "D4-E5")).toBe(
      "Moved Bin 4 to D4-E5 in Drawer 3.",
    );
  });
});
