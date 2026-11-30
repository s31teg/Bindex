/**
 * What the Gridfinity screens know without a DOM: the bins as a map draws them,
 * what a tap on the Arrange bins page chooses, what the strip and the primary
 * say, the changes a primary sends, and the words of every toast and undo line
 * (design/screens.md M20 and M21). Everything here is pure: the page keeps the
 * state and calls these.
 *
 * All rectangles are in cells of 21 mm (two to a unit), the service's own
 * language; the owner reads units ("1×5", "A1-A5") through `@/lib/bin-grid`.
 */

import type { MapCompartment } from "@/components/compartment-map";
import {
  BIN_GRID_LIMITS,
  type BinChange,
  binPlace,
  binSize,
  CELL_MM,
  freeUnitsText,
  heightText,
  isDrawn,
  isHalfStep,
  isWholeBin,
  type MapAxes,
  moveTarget,
  unitsFromMillimetres,
  unitsText,
  wholeFreeUnits,
} from "@/lib/bin-grid";
import {
  type Cell,
  columnLetters,
  type Span,
  spanContains,
  spanFits,
  spansOverlap,
} from "@/lib/grid";
import {
  type CompartmentItem,
  joinNames,
  toMapCompartments,
  unionSpan,
} from "./model";

// --- The data of a bin grid -----------------------------------------------------------

/** One bin as a screen shows it: where it is (in cells), its words and what it holds. */
export type BinData = {
  id: string;
  code: string | null;
  name: string;
  /** Cells; null while the bin is off the grid. */
  rowIdx: number | null;
  colIdx: number | null;
  rowSpan: number;
  colSpan: number;
  /** "A1-A5", "B2, right half"; null off the grid. */
  place: string | null;
  /** "1×5", "0.5×1". */
  size: string;
  /** Units of 7 mm, or null when not recorded. */
  heightUnits: number | null;
  /** What the bin and any place inside it hold, one row per item. */
  items: CompartmentItem[];
};

/** A bin grid as a client component needs it. */
export type BinGridData = {
  id: string;
  name: string;
  code: string | null;
  /** The grid in cells. */
  rows: number;
  cols: number;
  /** The bins on the grid, then those off it. */
  bins: BinData[];
  offGrid: BinData[];
  /** The height a new bin starts with (units of 7 mm), or null. */
  newBinHeight: number | null;
  /** The number the next bin is named with. */
  nextBinNumber: number;
};

/** A bin's rectangle, or null while it is off the grid. */
export function binSpan(bin: BinData): Span | null {
  return bin.rowIdx === null || bin.colIdx === null
    ? null
    : {
        rowIdx: bin.rowIdx,
        colIdx: bin.colIdx,
        rowSpan: bin.rowSpan,
        colSpan: bin.colSpan,
      };
}

/** The rectangles of the bins on the grid. */
export function placedSpans(bins: readonly BinData[]): Span[] {
  return bins.flatMap((b) => {
    const span = binSpan(b);
    return span ? [span] : [];
  });
}

/** The bin that sits on a cell, if any. */
export function binAt(
  bins: readonly BinData[],
  cell: Cell,
): BinData | undefined {
  return bins.find((b) => {
    const span = binSpan(b);
    return (
      span &&
      spansOverlap(span, {
        rowIdx: cell.rowIdx,
        colIdx: cell.colIdx,
        rowSpan: 1,
        colSpan: 1,
      })
    );
  });
}

/** A bin's rectangle where it is, or its footprint at the corner while it is off the grid. */
function footprintOf(bin: BinData): Span {
  return (
    binSpan(bin) ?? {
      rowIdx: 0,
      colIdx: 0,
      rowSpan: bin.rowSpan,
      colSpan: bin.colSpan,
    }
  );
}

function spansEqual(a: Span, b: Span): boolean {
  return (
    a.rowIdx === b.rowIdx &&
    a.colIdx === b.colIdx &&
    a.rowSpan === b.rowSpan &&
    a.colSpan === b.colSpan
  );
}

/** What a bin holds, in words: "empty", "holds 2.5 mm hex driver". */
export function holdsText(bin: Pick<BinData, "items">): string {
  const names = bin.items.map((i) => i.name);
  if (names.length === 0) return "empty";
  if (names.length <= 3) return `holds ${joinNames(names)}`;
  return `holds ${names.length} items`;
}

/**
 * What a bin's card and its page say under its name, in mono: "A1-A5 · 1×5 units · 6U"
 * (without a height, "A1-A5 · 1×5 units"; off the grid, no place).
 */
export function binFacts(
  bin: Pick<BinData, "place" | "size" | "heightUnits">,
): string {
  return [bin.place, `${bin.size} units`, heightText(bin.heightUnits)]
    .filter(Boolean)
    .join(" · ");
}

/** "Bin 1 · A1-A5": where a bin's parts are, as a place line. */
export function binPlaceLine(bin: Pick<BinData, "name" | "place">): string {
  return bin.place
    ? `${bin.name} · ${bin.place}`
    : `${bin.name} · off the grid`;
}

/**
 * The bins as the map draws them: the words of what each holds, its name when it
 * is empty, its spoken name with its place, and (on Arrange bins only) its height.
 */
export function toBinMap(
  bins: readonly BinData[],
  options: { showHeight?: boolean } = {},
): MapCompartment[] {
  const placed = bins.filter((b) => binSpan(b) !== null);
  const mapped = toMapCompartments(
    placed.map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
      rowIdx: b.rowIdx as number,
      colIdx: b.colIdx as number,
      rowSpan: b.rowSpan,
      colSpan: b.colSpan,
      items: b.items,
    })),
  );
  return mapped.map((cell, index) => {
    const bin = placed[index] as BinData;
    const height = options.showHeight ? heightText(bin.heightUnits) : null;
    return {
      ...cell,
      name: bin.name,
      spoken: bin.place ? `${bin.name}, ${bin.place}` : bin.name,
      ...(height ? { height } : {}),
    };
  });
}

// --- What a tap chooses --------------------------------------------------------------

export type ArrangeMode = "choose" | "move" | "size" | "put";

/** What the Arrange bins page has chosen. */
export type ArrangeState = {
  mode: ArrangeMode;
  /** Free cells chosen (a rectangle). Only while `mode` is "choose". */
  free: Span | null;
  /** The bin chosen, or being moved, resized or put back. */
  binId: string | null;
  /** Move and put back: where the bin would go. Change size: the new rectangle once two corners are tapped. */
  target: Span | null;
  /** Change size: the first corner tapped. */
  corner: Span | null;
};

/** Nothing chosen. */
export const NOTHING: ArrangeState = {
  mode: "choose",
  free: null,
  binId: null,
  target: null,
  corner: null,
};

/** What was tapped: a free area of the map (its cells), or a bin. */
export type Tapped =
  | { kind: "free"; span: Span }
  | { kind: "bin"; binId: string };

/**
 * What a tap does to the choice (design 4.5). A tap on a free area chooses it,
 * and further taps grow the rectangle; a tap on a bin always chooses that bin
 * alone; a free tap while a bin is chosen starts a new choice. A tap on the only
 * chosen cell clears it, and on a chosen cell while more are chosen starts
 * again from that cell. In move and put back a tap names where the bin goes; in
 * change size the first tap is a corner and the second the opposite one.
 */
export function tap(
  state: ArrangeState,
  tapped: Tapped,
  bins: readonly BinData[],
  offGrid: readonly BinData[] = [],
): ArrangeState {
  const spanOfTap =
    tapped.kind === "free"
      ? tapped.span
      : binSpan(bins.find((b) => b.id === tapped.binId) as BinData);
  if (!spanOfTap) return state;
  if (state.mode === "move" || state.mode === "put") {
    const moving = [...bins, ...offGrid].find((b) => b.id === state.binId);
    if (!moving) return state;
    if (tapped.kind === "bin" && tapped.binId === moving.id) {
      return { ...state, target: null };
    }
    return {
      ...state,
      target: moveTarget(footprintOf(moving), {
        rowIdx: spanOfTap.rowIdx,
        colIdx: spanOfTap.colIdx,
      }),
    };
  }
  if (state.mode === "size") {
    if (!state.corner || state.target) {
      return { ...state, corner: spanOfTap, target: null };
    }
    return { ...state, target: unionSpan(state.corner, spanOfTap) };
  }
  if (tapped.kind === "bin") {
    return state.binId === tapped.binId
      ? NOTHING
      : { ...NOTHING, binId: tapped.binId };
  }
  const free = state.free;
  if (state.binId || !free) return { ...NOTHING, free: tapped.span };
  if (spanContains(free, tapped.span)) {
    return spansEqual(free, tapped.span)
      ? NOTHING
      : { ...NOTHING, free: tapped.span };
  }
  return { ...NOTHING, free: unionSpan(free, tapped.span) };
}

/** The state for Move, Change size and Put back on a bin. */
export function startMove(binId: string): ArrangeState {
  return { ...NOTHING, mode: "move", binId };
}
export function startSize(binId: string): ArrangeState {
  return { ...NOTHING, mode: "size", binId };
}
export function startPut(binId: string): ArrangeState {
  return { ...NOTHING, mode: "put", binId };
}

/**
 * Cancel and Escape: out of a move or a change of size, back to the bin chosen;
 * out of a put back, or from a bin or free units merely chosen, to nothing.
 */
export function cancel(state: ArrangeState): ArrangeState {
  return state.mode === "put" || state.mode === "choose" || !state.binId
    ? NOTHING
    : { ...NOTHING, binId: state.binId };
}

/**
 * After "Half units" is switched off: a choice of free cells the map no longer
 * draws (a half or a quarter of a unit no half edge cuts) is cleared; a chosen
 * bin stays chosen.
 */
export function afterAxesChange(
  state: ArrangeState,
  axes: MapAxes,
  rows: number,
  cols: number,
): ArrangeState {
  const undrawn = (span: Span | null) =>
    span !== null && !isDrawn(span, axes, rows, cols);
  if (state.mode === "choose") {
    return undrawn(state.free) ? { ...state, free: null } : state;
  }
  return {
    ...state,
    target: undrawn(state.target) ? null : state.target,
    corner: undrawn(state.corner) ? null : state.corner,
  };
}

// --- Where a bin would go ------------------------------------------------------------

/** How a rectangle sits against the bins around it. */
export type Placement =
  | { kind: "free" }
  | { kind: "swap"; other: BinData }
  | { kind: "same" }
  | { kind: "outside" }
  | { kind: "blocked"; inTheWay: BinData[] };

/**
 * Checks a rectangle for a bin: inside the grid, and over free cells, or exactly
 * over one bin of its own size and shape (a swap, only for a bin that is on the
 * grid), or in the way of others. `bins` are the bins on the grid.
 */
export function checkPlacement(
  bin: BinData,
  target: Span,
  bins: readonly BinData[],
  rows: number,
  cols: number,
  options: { allowSwap?: boolean } = {},
): Placement {
  const own = binSpan(bin);
  if (own && spansEqual(own, target)) return { kind: "same" };
  if (!spanFits(target, rows, cols)) return { kind: "outside" };
  const inTheWay = bins.filter((b) => {
    if (b.id === bin.id) return false;
    const span = binSpan(b);
    return span !== null && spansOverlap(span, target);
  });
  if (inTheWay.length === 0) return { kind: "free" };
  const [only] = inTheWay;
  const onlySpan = only ? binSpan(only) : null;
  if (
    options.allowSwap &&
    own &&
    inTheWay.length === 1 &&
    only &&
    onlySpan &&
    spansEqual(onlySpan, target) &&
    onlySpan.rowSpan === own.rowSpan &&
    onlySpan.colSpan === own.colSpan
  ) {
    return { kind: "swap", other: only };
  }
  return { kind: "blocked", inTheWay };
}

// --- The strip and the primary -------------------------------------------------------

/** What the primary does, with what its changes need. */
export type Planned =
  | { kind: "add"; rect: Span }
  | { kind: "move"; bin: BinData; target: Span }
  | { kind: "swap"; bin: BinData; other: BinData }
  | { kind: "size"; bin: BinData; target: Span; removes: BinData[] }
  | { kind: "put"; bin: BinData; target: Span };

export type ArrangeChoice = {
  /** The strip's sentence. */
  strip: string;
  /** The primary's label; its action is `planned`, and it is off while that is null. */
  label: string;
  planned: Planned | null;
  /** The bin chosen, moved, resized or put back. */
  bin: BinData | null;
  /** The outline to draw at the target, with the words in it. */
  outline: { span: Span; text: string } | null;
};

/** ", 6U high" after a size, or nothing. */
function highClause(heightUnits: number | null): string {
  const h = heightText(heightUnits);
  return h ? `, ${h} high` : "";
}

/** "a 2×2 bin", "a 0.5×1 bin". */
function aBin(span: Pick<Span, "rowSpan" | "colSpan">): string {
  return `a ${binSize(span)} bin`;
}

/** The primary's label for adding: "Add bin A1-A5" for whole units, "Add 0.5×1 bin" otherwise. */
export function addLabel(rect: Span): string {
  return isWholeBin(rect)
    ? `Add bin ${binPlace(rect)}`
    : `Add ${binSize(rect)} bin`;
}

/** "27 free units", "26.5 free units", "1 free unit". */
export function freeUnitsPhrase(freeCellCount: number): string {
  const text = freeUnitsText(freeCellCount);
  return `${text} free unit${text === "1" ? "" : "s"}`;
}

/**
 * The strip and the primary for the page's state (design 4.5, 4.11, 4.12).
 * `freeCellCount` is the free space in cells; `height` is the height a new bin
 * would get.
 */
export function describe(
  state: ArrangeState,
  data: Pick<BinGridData, "rows" | "cols" | "bins" | "offGrid">,
  context: { freeCellCount: number; height: number | null },
): ArrangeChoice {
  const { rows, cols, bins, offGrid } = data;
  const none = (strip: string, label: string): ArrangeChoice => ({
    strip,
    label,
    planned: null,
    bin: null,
    outline: null,
  });
  const bin = [...bins, ...offGrid].find((b) => b.id === state.binId) ?? null;

  if (state.mode === "put" && bin) {
    if (!state.target) {
      return { ...none(`Tap where ${bin.name} goes.`, "Put here"), bin };
    }
    const placement = checkPlacement(bin, state.target, bins, rows, cols);
    return placementChoice(bin, state.target, placement, "Put here", "put");
  }
  if (state.mode === "move" && bin) {
    const note = isWholeBin(footprintOf(bin)) ? "unit" : "cell";
    if (!state.target) {
      return {
        ...none(
          `Tap where ${bin.name} goes. Its back-left corner goes on the ${note} you tap.`,
          "Move here",
        ),
        bin,
      };
    }
    const placement = checkPlacement(bin, state.target, bins, rows, cols, {
      allowSwap: true,
    });
    return placementChoice(bin, state.target, placement, "Move here", "move");
  }
  if (state.mode === "size" && bin) {
    if (!state.corner) {
      return {
        ...none(`Tap two corners for ${bin.name}'s new size.`, "Change size"),
        bin,
      };
    }
    if (!state.target) {
      return { ...none("Now tap the opposite corner.", "Change size"), bin };
    }
    const target = state.target;
    const placement = checkPlacement(bin, target, bins, rows, cols);
    const outline = { span: target, text: binPlace(target) };
    if (placement.kind === "same") {
      return {
        ...none(`${bin.name} is already ${binPlace(target)}.`, "Change size"),
        bin,
        outline,
      };
    }
    if (placement.kind === "outside") {
      return {
        ...none(
          `${bin.name} does not fit there: it would go past the edge of the grid.`,
          "Change size",
        ),
        bin,
        outline,
      };
    }
    if (placement.kind === "free" || placement.kind === "swap") {
      const removes = placement.kind === "swap" ? [placement.other] : [];
      return resizeChoice(bin, target, removes, outline);
    }
    const holder = placement.inTheWay.find((b) => b.items.length > 0);
    if (holder) {
      return {
        ...none(
          `${holder.name} (${holder.place ?? "off the grid"}) ${holdsText(holder)}. Put it in another bin, or lift ${holder.name} out first.`,
          "Change size",
        ),
        bin,
        outline,
      };
    }
    return resizeChoice(bin, target, placement.inTheWay, outline);
  }

  // Choosing.
  if (bin) {
    const holds =
      bin.items.length === 0 ? "It is empty." : `It ${holdsText(bin)}.`;
    const where = bin.place ?? "off the grid";
    const sizePart = bin.items.length === 0 ? aBin(bin) : binSize(bin);
    return {
      ...none(
        `${bin.name} chosen: ${where}, ${sizePart}${highClause(bin.heightUnits)}. ${holds}`,
        "Add bin",
      ),
      bin,
    };
  }
  if (state.free) {
    const rect = state.free;
    const place = binPlace(rect);
    const clash = bins.find((b) => {
      const span = binSpan(b);
      return span !== null && spansOverlap(span, rect);
    });
    if (clash) {
      return none(
        `${clash.name} is in the way. Choose free units only.`,
        addLabel(rect),
      );
    }
    const single = rect.rowSpan === 2 && rect.colSpan === 2 && isWholeBin(rect);
    const height = highClause(context.height);
    const strip = single
      ? `${place} chosen. Add a 1×1 bin${height}, or tap the opposite corner for a bigger one.`
      : `${place} chosen: a bin ${unitsText(rect.colSpan / 2)} across and ${unitsText(rect.rowSpan / 2)} front to back${height}.`;
    return {
      strip,
      label: addLabel(rect),
      planned: { kind: "add", rect },
      bin: null,
      outline: null,
    };
  }
  return none(
    `${freeUnitsPhrase(context.freeCellCount)}. Tap a free unit to start a bin, or tap a bin.`,
    "Add bin",
  );
}

function placementChoice(
  bin: BinData,
  target: Span,
  placement: Placement,
  label: string,
  kind: "move" | "put",
): ArrangeChoice {
  const outline = { span: target, text: binPlace(target) };
  const base = { bin, outline, label, planned: null };
  switch (placement.kind) {
    case "free":
      return {
        ...base,
        strip: `${bin.name} goes to ${binPlace(target)}.`,
        planned:
          kind === "put"
            ? { kind: "put", bin, target }
            : { kind: "move", bin, target },
      };
    case "swap":
      return {
        ...base,
        label: "Swap",
        strip: `${bin.name} and ${placement.other.name} swap places.`,
        planned: { kind: "swap", bin, other: placement.other },
      };
    case "same":
      return {
        ...base,
        strip: `${bin.name} is already at ${binPlace(target)}.`,
      };
    case "outside":
      return {
        ...base,
        strip: `${bin.name} does not fit there: it would go past the edge of the grid.`,
      };
    default: {
      const first = placement.inTheWay[0];
      return {
        ...base,
        strip: `${bin.name} does not fit there: ${first?.name ?? "another bin"} is in the way.`,
      };
    }
  }
}

function resizeChoice(
  bin: BinData,
  target: Span,
  removes: BinData[],
  outline: { span: Span; text: string },
): ArrangeChoice {
  return {
    strip: `${bin.name} becomes ${binPlace(target)}, ${aBin(target)}.`,
    label: "Change size",
    planned: { kind: "size", bin, target, removes },
    bin,
    outline,
  };
}

// --- What the primary sends ----------------------------------------------------------

/** The changes for the primary, in the service's language. */
export function changesFor(
  planned: Planned,
  height: number | null,
): BinChange[] {
  switch (planned.kind) {
    case "add":
      return [{ op: "add", rect: planned.rect, heightUnits: height }];
    case "move":
    case "put":
      return [{ op: "place", binId: planned.bin.id, rect: planned.target }];
    case "swap": {
      const mine = binSpan(planned.bin) as Span;
      const theirs = binSpan(planned.other) as Span;
      return [
        { op: "place", binId: planned.bin.id, rect: theirs },
        { op: "place", binId: planned.other.id, rect: mine },
      ];
    }
    case "size":
      return [
        ...planned.removes.map((b) => ({ op: "remove" as const, binId: b.id })),
        { op: "place", binId: planned.bin.id, rect: planned.target },
      ];
  }
}

/** The changes of "Fill the free units": one 1×1 bin on every whole free unit. */
export function fillChanges(
  data: Pick<BinGridData, "rows" | "cols" | "bins">,
  height: number | null,
): BinChange[] {
  return wholeFreeUnits(data.rows, data.cols, placedSpans(data.bins)).map(
    (rect) => ({ op: "add" as const, rect, heightUnits: height }),
  );
}

/** How many whole free units Fill would fill, and whether free halves would stay. */
export function fillPlan(
  data: Pick<BinGridData, "rows" | "cols" | "bins" | "nextBinNumber">,
  freeCellCount: number,
): { count: number; first: number; last: number; halvesStay: boolean } {
  const count = wholeFreeUnits(
    data.rows,
    data.cols,
    placedSpans(data.bins),
  ).length;
  return {
    count,
    first: data.nextBinNumber,
    last: data.nextBinNumber + count - 1,
    halvesStay: freeCellCount > count * 4,
  };
}

// --- Words: toasts and undo lines ----------------------------------------------------

/** "Added Bin 1 at A1-A5, 6U." (without a height, "Added Bin 1 at A1-A5."). */
export function addedToast(
  name: string,
  place: string,
  heightUnits: number | null,
): string {
  const h = heightText(heightUnits);
  return `Added ${name} at ${place}${h ? `, ${h}` : ""}.`;
}

/** "Added 27 bins of 1×1, 3U.". */
export function filledToast(count: number, heightUnits: number | null): string {
  const h = heightText(heightUnits);
  return `Added ${count} bins of 1×1${h ? `, ${h}` : ""}.`;
}

export function movedToast(name: string, place: string): string {
  return `Moved ${name} to ${place}.`;
}
export function swappedToast(a: string, b: string): string {
  return `Swapped ${a} and ${b}.`;
}
export function sizedToast(name: string, place: string): string {
  return `${name} is ${place} now.`;
}
export function liftedToast(name: string, grid: string): string {
  return `Lifted ${name} out. It is off the grid, still in ${grid}.`;
}
export function putBackToast(name: string, place: string): string {
  return `Put ${name} back at ${place}.`;
}
export function removedToast(name: string): string {
  return `Removed ${name}. Its label still opens it.`;
}
export function movedAwayToast(
  name: string,
  to: string,
  spot: string | null = null,
): string {
  return spot
    ? `Moved ${name} to ${spot} in ${to}.`
    : `Moved ${name} to ${to}.`;
}

/** "Bin 4 is 9U high now." or "Bin 4's height is not recorded now.". */
export function heightToast(name: string, heightUnits: number | null): string {
  const h = heightText(heightUnits);
  return h
    ? `${name} is ${h} high now.`
    : `${name}'s height is not recorded now.`;
}

/** "Undo: added Bin 12" and the others: the line that stays on the page. */
export type BinUndoKind =
  | "add"
  | "fill"
  | "move"
  | "swap"
  | "size"
  | "lift"
  | "put"
  | "remove"
  | "height"
  | "away";

export function undoLine(
  kind: BinUndoKind,
  names: { a: string; b?: string; count?: number },
): string {
  switch (kind) {
    case "add":
      return `Undo: added ${names.a}`;
    case "fill":
      return `Undo: added ${names.count ?? 0} bins`;
    case "move":
      return `Undo: moved ${names.a}`;
    case "swap":
      return `Undo: swapped ${names.a} and ${names.b ?? ""}`;
    case "size":
      return `Undo: changed ${names.a}'s size`;
    case "lift":
      return `Undo: lifted ${names.a} out`;
    case "put":
      return `Undo: put ${names.a} back`;
    case "remove":
      return `Undo: removed ${names.a}`;
    case "height":
      return `Undo: ${names.a}'s height`;
    case "away":
      return `Undo: moved ${names.a} to another place`;
  }
}

/** The kept free-text of a chosen height, for the field's value ("" is not recorded). */
export function heightValue(heightUnits: number | null): string {
  return heightUnits === null ? "" : String(heightUnits);
}

/** The height a field value stands for. */
export function heightFromValue(value: string): number | null {
  return value === "" ? null : Number(value);
}

// --- Add a grid ----------------------------------------------------------------------

/** What the owner has typed into the Add a grid sheet. */
export type GridInput =
  | { mode: "units"; across: string; deep: string }
  | {
      mode: "inside";
      width: string;
      depth: string;
      /** Use a spare of 21 mm or more as half a unit, across and front to back. */
      halfAcross: boolean;
      halfDeep: boolean;
    };

/** What a typed size makes: the units, the sentence under the fields, and what to say when it cannot be made. */
export type GridPlan = {
  /** Units across and front to back; null while the typing does not make one. */
  across: number | null;
  deep: number | null;
  /** One message for each field that cannot make a size, shown after the first try. */
  errors: { across?: string; deep?: string };
  /** "9 × 6 units:" then the rest ("378 × 252 mm of baseplate, 12 mm and 8 mm to spare."); inside size only. */
  line: { lead: string; rest: string } | null;
  /** "Tight: check the plate fits." */
  tight: boolean;
  /** The half-unit checkboxes to offer (inside size only): the sentence of each. */
  offers: { axis: "across" | "deep"; text: string }[];
};

/** A typed number: a comma as a point is accepted; anything else is NaN. */
function typedNumber(text: string): number {
  const trimmed = text.trim().replace(",", ".");
  return trimmed === "" || !/^\d*\.?\d*$/.test(trimmed)
    ? Number.NaN
    : Number(trimmed);
}

/**
 * What the Add a grid sheet's fields make (design 4.2, 4.12): units typed as they
 * are (whole or half), or units worked out from the inside size in millimetres
 * (1 mm of clearance, 42 mm a unit rounded down, the spare stated, and a spare of
 * 21 mm or more offered as half a unit). Pure: the sheet shows what this says.
 */
export function planGrid(input: GridInput): GridPlan {
  if (input.mode === "units") {
    const across = typedNumber(input.across);
    const deep = typedNumber(input.deep);
    const okAcross = isHalfUnits(
      across,
      BIN_GRID_LIMITS.minAcross,
      BIN_GRID_LIMITS.maxAcross,
    );
    const okDeep = isHalfUnits(
      deep,
      BIN_GRID_LIMITS.minDeep,
      BIN_GRID_LIMITS.maxDeep,
    );
    return {
      across: okAcross ? across : null,
      deep: okDeep ? deep : null,
      errors: {
        ...(okAcross
          ? {}
          : {
              across: `Type units from ${BIN_GRID_LIMITS.minAcross} to ${BIN_GRID_LIMITS.maxAcross}, whole or half, such as 9.5.`,
            }),
        ...(okDeep
          ? {}
          : {
              deep: `Type units from ${BIN_GRID_LIMITS.minDeep} to ${BIN_GRID_LIMITS.maxDeep}, whole or half.`,
            }),
      },
      line: null,
      tight: false,
      offers: [],
    };
  }
  const widthMm = typedNumber(input.width);
  const depthMm = typedNumber(input.depth);
  const errors: GridPlan["errors"] = {};
  const side = (
    mm: number,
    half: boolean,
    typeText: string,
    max: number,
    words: string,
    axis: "across" | "deep",
  ) => {
    if (!Number.isFinite(mm)) {
      errors[axis] = typeText;
      return null;
    }
    const size = unitsFromMillimetres(mm, { half });
    if (size.wholeUnits === 0) {
      errors[axis] = "Under 43 mm there is no room for a unit.";
      return null;
    }
    if (size.units > max) {
      errors[axis] =
        `That makes ${size.wholeUnits} units ${axis === "across" ? "across" : "front to back"}; a grid holds at most ${max}. Enter the drawer as two places, ${words}.`;
      return null;
    }
    return size;
  };
  const a = side(
    widthMm,
    input.halfAcross,
    "Type the inside width in mm, such as 390.",
    BIN_GRID_LIMITS.maxAcross,
    "left and right",
    "across",
  );
  const d = side(
    depthMm,
    input.halfDeep,
    "Type the inside depth in mm, such as 260.",
    BIN_GRID_LIMITS.maxDeep,
    "front and back",
    "deep",
  );
  const offers: GridPlan["offers"] = [];
  const bare = (mm: number) =>
    Number.isFinite(mm) ? unitsFromMillimetres(mm) : null;
  const bareA = bare(widthMm);
  const bareD = bare(depthMm);
  const unitsA = a?.units ?? bareA?.wholeUnits ?? 0;
  const unitsD = d?.units ?? bareD?.wholeUnits ?? 0;
  if (a && bareA?.halfOffered && !errors.across) {
    offers.push({
      axis: "across",
      text: `Use ${CELL_MM} mm of the ${bareA.spareMm} mm across as half a unit: ${unitsText(bareA.wholeUnits + 0.5)} × ${unitsText(unitsD)}`,
    });
  }
  if (d && bareD?.halfOffered && !errors.deep) {
    offers.push({
      axis: "deep",
      text: `Use ${CELL_MM} mm of the ${bareD.spareMm} mm front to back as half a unit: ${unitsText(unitsA)} × ${unitsText(bareD.wholeUnits + 0.5)}`,
    });
  }
  if (!a || !d) {
    return {
      across: a ? a.units : null,
      deep: d ? d.units : null,
      errors,
      line: null,
      tight: false,
      offers,
    };
  }
  return {
    across: a.units,
    deep: d.units,
    errors,
    line: {
      lead: `${unitsText(a.units)} × ${unitsText(d.units)} units:`,
      rest: `${a.baseplateMm} × ${d.baseplateMm} mm of baseplate, ${a.spareMm} mm and ${d.spareMm} mm to spare.`,
    },
    tight: a.tight || d.tight,
    offers,
  };
}

/** True for a multiple of 0.5 from `min` to `max`. */
function isHalfUnits(value: number, min: number, max: number): boolean {
  return (
    Number.isFinite(value) && isHalfStep(value) && value >= min && value <= max
  );
}

/** "9 units across (A–I) × 6 front to back · 54 free units": the caption under the preview. */
export function gridCaption(across: number, deep: number): string {
  const lastUnit = Math.ceil(across) - 1;
  const letters =
    across % 1 === 0
      ? `A–${columnLetters(lastUnit)}`
      : `A–${columnLetters(lastUnit)}, ${columnLetters(lastUnit)} half`;
  const area = across * deep;
  return `${unitsText(across)} units across (${letters}) × ${unitsText(deep)} front to back · ${unitsText(area)} free units`;
}
