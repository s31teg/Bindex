/**
 * Plain data shapes and pure helpers for the places screens. Nothing here
 * touches the database or the DOM, so it is shared by server pages, client
 * components and tests.
 */

import type { MapCompartment } from "@/components/compartment-map";
import type { LocationKind } from "@/lib/domain";
import {
  type Cell,
  cellName,
  type Span,
  spanName,
  spansOverlap,
} from "@/lib/grid";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import type { StockState } from "@/lib/stock-state";

/** The kinds a person can add from the "Add place" form. */
export const PLACE_KINDS = [
  "room",
  "cabinet",
  "drawer",
  "shelf",
  "storage_box",
  "bag",
  "other",
] as const satisfies readonly LocationKind[];
export type PlaceKind = (typeof PLACE_KINDS)[number];

const KIND_LABEL: Record<LocationKind, string> = {
  room: "Room",
  cabinet: "Cabinet",
  drawer: "Drawer",
  shelf: "Shelf",
  box: "Organiser box",
  compartment: "Compartment",
  other: "Place",
  storage_box: "Storage box",
  bag: "Bag",
};

/**
 * A location code or range as one unbreakable token: the hyphen of a merged
 * range ("E3-F4") becomes a non-breaking hyphen (U+2011), so a title or a
 * toast never wraps between the two ends.
 */
export function keepTogether(code: string): string {
  return code.replace(/(?<=[A-Za-z0-9])-(?=[A-Za-z0-9])/g, "\u2011");
}

export function kindLabel(kind: LocationKind): string {
  return KIND_LABEL[kind];
}

/**
 * The kind word a screen reader hears before a place's name: "Room Garage",
 * "Storage box Box 07". A place whose name already begins with its kind word
 * ("Bag 1", "Drawer 2") is not said twice. Empty when the name says it.
 */
export function spokenKind(option: {
  kind: LocationKind;
  bin?: boolean;
  name: string;
}): string {
  const word = optionKindLabel(option);
  const name = option.name.trim().toLowerCase();
  const lead = word.toLowerCase();
  if (name === lead || name.startsWith(`${lead} `)) return "";
  if (name.startsWith(lead) && /^\d/.test(name.slice(lead.length))) return "";
  return word;
}

/** What a screen reader hears for a place option's kind: "Bin" for a bin, else its kind's word. */
export function optionKindLabel(option: {
  kind: LocationKind;
  bin?: boolean;
}): string {
  return option.bin ? "Bin" : KIND_LABEL[option.kind];
}

/** One place in the tree, with what it holds. Compartments are left out. */
export type PlaceTreeNode = {
  id: string;
  code: string | null;
  kind: LocationKind;
  name: string;
  /** The first line of its notes ("Screws & Nuts"), shown after the name; null when none. */
  description: string | null;
  /** What kind of grid it has, when it has one: "organiser" (compartments) or "bins" (a Gridfinity grid). */
  gridKind?: "organiser" | "bins" | null;
  /** How many bins stand in it, on its grid or off it; they are not rows of the tree. Left out when none. */
  binCount?: number;
  /** How many bags a storage box holds (live places of kind bag directly in it). Left out when none. */
  bagCount?: number;
  /** Distinct items held in it or anything inside it. */
  itemCount: number;
  /** Of those, how many are low (above 0, at or under their minimum in force). */
  lowCount: number;
  /** Of those, how many are out (0 left). */
  outCount: number;
  /** It, or a place inside it, has a list of loose contents or a photo. Left out when not. */
  hasLoose?: boolean;
  children: PlaceTreeNode[];
};

/** "1 item", "12 items". */
export function itemsPhrase(count: number, noun = "item"): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * "Empty", "9 items", "9 items · 1 low · 2 out": words first, never colour.
 * A place with bins leads with them: "12 bins · 9 items · 1 low", "12 bins · no items".
 * A storage box leads with its bags the same way: "4 bags · 3 items · 1 low",
 * "1 bag · no items", "4 bags · loose contents".
 * With no counted item, a place that holds loose contents (itself or in a place
 * inside it) reads "Loose contents" where it read "Empty" and "12 bins · loose
 * contents" where it read "12 bins · no items"; with counted items nothing changes.
 */
export function holdingText(node: {
  itemCount: number;
  lowCount: number;
  outCount: number;
  binCount?: number;
  bagCount?: number;
  hasLoose?: boolean;
}): string {
  const lead = [
    ...(node.bagCount ? [itemsPhrase(node.bagCount, "bag")] : []),
    ...(node.binCount ? [itemsPhrase(node.binCount, "bin")] : []),
  ];
  if (node.itemCount === 0) {
    const none = node.hasLoose ? "loose contents" : "no items";
    if (lead.length) return `${lead.join(" · ")} · ${none}`;
    return node.hasLoose ? "Loose contents" : "Empty";
  }
  const parts = [...lead, itemsPhrase(node.itemCount)];
  if (node.lowCount > 0) parts.push(`${node.lowCount} low`);
  if (node.outCount > 0) parts.push(`${node.outCount} out`);
  return parts.join(" · ");
}

/**
 * What a screen reader hears for a place's row in the tree, as one phrase:
 * the kind said once, then the name, the description and what it holds, each
 * after a comma: "Drawer 1, Drivers, Empty", "Room Garage, 7 items · 2 out".
 * It is the link's own accessible name. Built from the parts as a string
 * because the engines put a space before the comma of a hidden span in the
 * markup (measured in Chrome: "Drawer 1 , Drivers , Empty").
 */
export function placeRowName(node: {
  kind: LocationKind;
  name: string;
  description: string | null;
  itemCount: number;
  lowCount: number;
  outCount: number;
  binCount?: number;
  bagCount?: number;
  hasLoose?: boolean;
}): string {
  const kind = spokenKind({ kind: node.kind, name: node.name });
  return [
    kind ? `${kind} ${node.name}` : node.name,
    node.description,
    holdingText(node),
  ]
    .filter(Boolean)
    .join(", ");
}

/** The page of a place. Falls back to the id when a row has no code yet. */
export function placeHref(place: { code: string | null; id: string }): string {
  return `/places/${place.code ?? place.id}`;
}

/** The page of an item: /i/<code>, or /i/<id> for an item that has no code. */
export function itemHref(item: { code: string | null; id: string }): string {
  return `/i/${item.code ?? item.id}`;
}

/**
 * The 2 to 3 character tile of a drawer row: the kind's letter and the
 * number at the end of the name ("Drawer 2" is "D2"), or the first letters of
 * the name.
 */
export function tileCode(kind: LocationKind, name: string): string {
  const digits = /(\d{1,2})\s*$/.exec(name.trim())?.[1];
  const letter =
    (
      { room: "R", cabinet: "C", drawer: "D", shelf: "S", box: "B" } as Partial<
        Record<LocationKind, string>
      >
    )[kind] ??
    name.trim()[0] ??
    "?";
  return `${letter.toUpperCase()}${digits ?? ""}`;
}

// --- Compartments --------------------------------------------------------------

export type CompartmentItem = {
  itemId: string;
  name: string;
  spec: string | null;
  /** With the name, spec and kind, decides whether the part has a picture. Left out: none is looked for beyond what the name says. */
  material?: string | null;
  /** The owner's chosen picture, or null: Bindex decides. Always given, so a screen cannot forget it. */
  pictureChoice: PictureChoice | null;
  qty: number;
  /** The item's own minimum. */
  minQty: number | null;
  /**
   * The minimum the state is judged on: `minQty`, or for a part with none the
   * default minimum. It is the default exactly when `minQty` is null and this
   * is not.
   */
  minQtyInForce: number | null;
  state: StockState;
  /** "pcs", "m" ... */
  unit: string;
  /** Names its label: "Part label" or "Tool label". */
  kind: "part" | "tool";
  /** The item's page. */
  href: string;
};

export type BoxCompartment = Span & {
  id: string;
  code: string | null;
  name: string;
  items: CompartmentItem[];
  /**
   * What its split gives back ("D3", "D4", "E3-F4"), when it was merged from
   * cells that are hidden now; null for a single cell and for a compartment
   * merged before cells were hidden.
   */
  mergedFrom?: string[] | null;
};

/** How a compartment shows on the map: empty, occupied, low or out. */
export function compartmentState(
  items: readonly Pick<CompartmentItem, "state">[],
): "empty" | "occupied" | "low" | "out" {
  if (items.length === 0) return "empty";
  if (items.some((item) => item.state === "low")) return "low";
  if (items.some((item) => item.state === "ok")) return "occupied";
  return "out";
}

/**
 * A box's compartments as the map draws them. A compartment holding one item
 * shows its size, its name and its quantity; with several it shows the first
 * one's size (or name) with "+n" and the number of items, and no quantity.
 * Every cell names what it holds for screen readers.
 */
export function toMapCompartments(
  compartments: readonly BoxCompartment[],
): MapCompartment[] {
  return compartments.map((c) => {
    const state = compartmentState(c.items);
    const only = c.items.length === 1 ? c.items[0] : undefined;
    const first = c.items[0];
    const spoken = (item: Pick<CompartmentItem, "name" | "spec">) =>
      item.spec?.trim() ? `${item.name} ${item.spec.trim()}` : item.name;
    return {
      id: c.id,
      rowIdx: c.rowIdx,
      colIdx: c.colIdx,
      rowSpan: c.rowSpan,
      colSpan: c.colSpan,
      state,
      ...(state !== "empty" && only ? { quantity: only.qty } : {}),
      ...(first
        ? {
            words: {
              size: first.spec?.trim() ? first.spec.trim() : null,
              name: first.name,
              // A picture of the part, only when the cell holds that one part.
              ...(only
                ? {
                    material: only.material ?? null,
                    kind: only.kind,
                    pictureChoice: only.pictureChoice,
                  }
                : {}),
            },
            itemCount: c.items.length,
          }
        : {}),
      ...(only
        ? { itemName: spoken(only) }
        : c.items.length > 1
          ? {
              itemName: `${c.items.length} items: ${c.items.map(spoken).join(", ")}`,
            }
          : {}),
    };
  });
}

/** What a cell holds in words: the spec, or the name when there is no spec. */
export function itemLabel(
  item: Pick<CompartmentItem, "name" | "spec">,
): string {
  return item.spec?.trim() ? item.spec : item.name;
}

/** The compartment whose short code, cell name or id is `value`. */
export function findCompartment<
  T extends Pick<BoxCompartment, "id" | "code" | "name">,
>(compartments: readonly T[], value: string | null | undefined): T | undefined {
  const wanted = value?.trim();
  if (!wanted) return undefined;
  const upper = wanted.toUpperCase();
  return (
    compartments.find((c) => c.id === wanted) ??
    compartments.find((c) => c.code?.toUpperCase() === upper) ??
    compartments.find((c) => c.name.toUpperCase() === upper)
  );
}

/**
 * "9 parts · 1 low · 1 out" for a box. The rows are stock rows: an item kept in
 * two compartments of the box has two, so parts are counted once each, for the
 * total and for low and out alike, as the Places tree counts them.
 */
export function boxSummary(
  rows: readonly Pick<CompartmentItem, "itemId" | "state">[],
  noun = "part",
): string {
  if (rows.length === 0) return "Nothing in it yet";
  const distinct = (state?: CompartmentItem["state"]) =>
    new Set(
      rows
        .filter((r) => state === undefined || r.state === state)
        .map((r) => r.itemId),
    ).size;
  const low = distinct("low");
  const out = distinct("out");
  const parts = [itemsPhrase(distinct(), noun)];
  if (low > 0) parts.push(`${low} low`);
  if (out > 0) parts.push(`${out} out`);
  return parts.join(" · ");
}

// --- Selecting a rectangle of cells (merge) ------------------------------------------

/** The smallest rectangle covering both spans. */
export function unionSpan(a: Span, b: Span): Span {
  const rowIdx = Math.min(a.rowIdx, b.rowIdx);
  const colIdx = Math.min(a.colIdx, b.colIdx);
  const rowEnd = Math.max(a.rowIdx + a.rowSpan, b.rowIdx + b.rowSpan);
  const colEnd = Math.max(a.colIdx + a.colSpan, b.colIdx + b.colSpan);
  return { rowIdx, colIdx, rowSpan: rowEnd - rowIdx, colSpan: colEnd - colIdx };
}

/**
 * Adds a cell to the selected rectangle: the rectangle grows to cover it,
 * then grows again to take in any merged compartment it cuts through, so the
 * result is always whole compartments.
 */
export function growSelection(
  current: Span | null,
  cell: Span,
  compartments: readonly Span[],
): Span {
  let rect = current
    ? unionSpan(current, cell)
    : {
        rowIdx: cell.rowIdx,
        colIdx: cell.colIdx,
        rowSpan: cell.rowSpan,
        colSpan: cell.colSpan,
      };
  for (let pass = 0; pass <= compartments.length; pass++) {
    let grown = rect;
    for (const c of compartments) {
      if (spansOverlap(grown, c)) grown = unionSpan(grown, c);
    }
    if (
      grown.rowIdx === rect.rowIdx &&
      grown.colIdx === rect.colIdx &&
      grown.rowSpan === rect.rowSpan &&
      grown.colSpan === rect.colSpan
    ) {
      break;
    }
    rect = grown;
  }
  return rect;
}

/** The compartments a rectangle covers. */
export function compartmentsIn<T extends Span>(
  rect: Span | null,
  compartments: readonly T[],
): T[] {
  if (!rect) return [];
  return compartments.filter((c) => spansOverlap(rect, c));
}

/** "B2-C3" for a rectangle; "B2" for one cell. */
export function rectName(rect: Span): string {
  return spanName(rect);
}

// --- The grid page: choosing, and what the choice says ------------------------------

/** A cell nothing covers (a compartment was deleted through the API): it can be chosen alone and added. */
export type UncoveredCell = Span & {
  id: string;
  name: string;
  uncovered: true;
};

/** What the grid page lets a tap choose: a compartment, or a cell with none. */
export type GridCell = (BoxCompartment & { uncovered?: false }) | UncoveredCell;

/** A cell with no compartment, as the page chooses it. */
export function uncoveredCell(cell: Cell): UncoveredCell {
  return {
    id: `uncovered-${cell.rowIdx}-${cell.colIdx}`,
    name: cellName(cell.rowIdx, cell.colIdx),
    rowIdx: cell.rowIdx,
    colIdx: cell.colIdx,
    rowSpan: 1,
    colSpan: 1,
    uncovered: true,
  };
}

/**
 * What a tap on a cell does to the choice. The first tap chooses it; a later
 * tap grows the smallest rectangle that holds the choice and the cell, taking
 * in any merged compartment it cuts through. A tap on the only chosen
 * compartment clears the choice; a tap on a chosen cell while two or more are
 * chosen starts again from that cell.
 */
export function tapCell(
  rect: Span | null,
  tapped: GridCell,
  cells: readonly GridCell[],
): Span | null {
  const covered = compartmentsIn(rect, cells);
  const chosen = covered.some((c) => c.id === tapped.id);
  if (rect && covered.length === 1 && chosen) return null;
  if (rect && covered.length >= 2 && chosen) {
    return growSelection(null, tapped, cells);
  }
  return growSelection(rect, tapped, cells);
}

/** "B1", "B1 and B2", "B1, B2 and C1". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Whether a compartment is merged (it covers more than one cell). */
export function isMerged(c: Pick<Span, "rowSpan" | "colSpan">): boolean {
  return c.rowSpan > 1 || c.colSpan > 1;
}

/**
 * What a merged compartment was merged from: "4 cells", or, when one of the
 * parts was itself merged, their names ("D3, D4 and E3-F4").
 */
export function mergedFromText(
  c: Pick<BoxCompartment, "rowSpan" | "colSpan" | "mergedFrom">,
): string {
  const parts = c.mergedFrom;
  if (parts && parts.length > 0 && parts.some((name) => name.includes("-"))) {
    return joinNames(parts);
  }
  return `${parts && parts.length > 0 ? parts.length : c.rowSpan * c.colSpan} cells`;
}

/** What the primary button of the grid page does. */
export type GridAction = "none" | "merge" | "split" | "add" | "blocked";

export type GridChoice = {
  /** The strip's sentence. */
  strip: string;
  action: GridAction;
  /** The primary's label: "Merge", "Merge A3-B4", "Split A3-B4", "Add compartment A3". */
  label: string;
  /** The compartments chosen. */
  covered: GridCell[];
  /** The chosen compartments that hold an item (a stock row, even at 0). */
  holders: BoxCompartment[];
  /** The rectangle chosen, or null. */
  rect: Span | null;
};

/**
 * The strip and the primary for a choice (design/screens.md M14). Two or more
 * compartments make "Merge A3-B4"; one merged compartment makes "Split A3-B4";
 * only cells with no compartment make "Add compartment A3"; anything else is
 * said in the strip and leaves the primary off.
 */
export function describeChoice(
  rect: Span | null,
  cells: readonly GridCell[],
): GridChoice {
  const covered = compartmentsIn(rect, cells);
  const real = covered.filter((c): c is BoxCompartment => !c.uncovered);
  const holders = real.filter((c) => c.items.length > 0);
  const none = (strip: string, action: GridAction = "none"): GridChoice => ({
    strip,
    action,
    label: "Merge",
    covered,
    holders,
    rect,
  });
  if (!rect || covered.length === 0) return none("Nothing chosen.");
  const range = rectName(rect);
  const missing = covered.filter((c) => c.uncovered);
  if (missing.length > 0) {
    if (covered.length === 1 && missing[0]) {
      return {
        ...none(`${missing[0].name} has no compartment.`, "add"),
        label: `Add compartment ${missing[0].name}`,
      };
    }
    return none(
      `${range} has cells with no compartment. Add them first, or choose others.`,
      "blocked",
    );
  }
  if (covered.length === 1) {
    const only = real[0];
    if (!only) return none("Nothing chosen.");
    if (isMerged(only)) {
      return {
        ...none(
          `${range} chosen: merged from ${mergedFromText(only)}.`,
          "split",
        ),
        label: `Split ${range}`,
      };
    }
    return none(`${only.name} chosen. Tap the opposite corner to choose more.`);
  }
  const parts = `${covered.length} compartments`;
  let holding: string;
  if (holders.length === 0) holding = "all empty";
  else if (holders.length === covered.length && covered.length === 2) {
    holding = "both hold parts";
  } else if (holders.length === covered.length) holding = "all hold parts";
  else holding = `${holders.length} hold parts`;
  return {
    ...none(`${range} chosen: ${parts}, ${holding}.`, "merge"),
    label: `Merge ${range}`,
  };
}

/** The distinct parts in some compartments. */
function distinctParts(compartments: readonly BoxCompartment[]): number {
  return new Set(compartments.flatMap((c) => c.items.map((i) => i.itemId)))
    .size;
}

/**
 * The toast after a merge: "Merged A3-B4." and, when several cells held parts,
 * how many now share it. One part that was in several of the cells shares
 * nothing: it is named, "Hex nut M4 is in one compartment now."
 */
export function mergeToast(
  rangeText: string,
  merged: readonly BoxCompartment[],
): string {
  const holders = merged.filter((c) => c.items.length > 0);
  const base = `Merged ${rangeText}.`;
  if (holders.length < 2) return base;
  const parts = distinctParts(holders);
  if (parts === 1) {
    const only = holders[0]?.items[0];
    return only ? `${base} ${partText(only)} is in one compartment now.` : base;
  }
  return `${base} ${parts} parts share it now.`;
}

/** What a split's answer says (the parts of the answer a toast needs). */
export type SplitSaid = {
  cells: readonly { name: string }[];
  restored: readonly { name: string }[];
  created: readonly { name: string }[];
  moved: readonly { itemId: string; cellId: string; qty: number }[];
  /** The id and name of every cell of the answer, to say where a part went. */
  names: ReadonlyMap<string, string>;
  /** The name the compartment's own cell has after the split, where a part that did not move still is. */
  own?: string | undefined;
};

/** "Heat-set insert M3×5×4": the name and the size of a part. */
export function partText(item: Pick<CompartmentItem, "name" | "spec">): string {
  return item.spec?.trim() ? `${item.name} ${item.spec.trim()}` : item.name;
}

/**
 * The toast after a split. Parts that moved come first: "Split B1-B2. Heat-set
 * insert M3×5×4 is in B2 now: put it on that side." for one part, or "Split
 * B1-B2. 2 parts are back in their own cells: put them on their sides." for
 * several. One part that is in several cells again (sent back "as before") is
 * named with them: "Split A3-B4. Hex nut M4 is back in A3 and B3: put it on
 * their sides." Without a part that moved: "Split A3-B4 into 4 cells." (or, when the
 * merge hid a merged compartment, "Split D3-F4: D3, D4 and E3-F4 are back.");
 * a compartment with nothing to bring back says which cells are new.
 */
export function splitToast(
  rangeText: string,
  said: SplitSaid,
  parts: ReadonlyMap<
    string,
    Pick<CompartmentItem, "name" | "spec"> & { qty?: number }
  >,
): string {
  const range = rangeText;
  const movedItems = [...new Set(said.moved.map((m) => m.itemId))];
  if (movedItems.length > 0) {
    const first = movedItems[0];
    const where = said.moved.filter((m) => m.itemId === first);
    const item = first ? parts.get(first) : undefined;
    const cell = where[0] ? said.names.get(where[0].cellId) : undefined;
    // `moved` lists only what left the compartment's own cell. A part that
    // also stays in it (gone back "as before", in two cells) is in two places.
    const movedQty = where.reduce((sum, m) => sum + m.qty, 0);
    const staysToo = item?.qty !== undefined && item.qty > movedQty;
    if (
      movedItems.length === 1 &&
      where.length === 1 &&
      !staysToo &&
      item &&
      cell
    ) {
      return `Split ${range}. ${partText(item)} is in ${cell} now: put it on that side.`;
    }
    const n = movedItems.length;
    if (n > 1) {
      return `Split ${range}. ${n} parts are back in their own cells: put them on their sides.`;
    }
    // One part in several cells: name it, and the cells when they are known,
    // in the order the map reads them.
    const inCells = new Set<string>();
    if (staysToo && said.own) inCells.add(said.own);
    for (const m of where) {
      const name = said.names.get(m.cellId);
      if (name) inCells.add(name);
    }
    const known = inCells.size === where.length + (staysToo ? 1 : 0);
    const ordered = [
      ...said.cells.map((c) => c.name).filter((name) => inCells.has(name)),
      ...[...inCells].filter(
        (name) => !said.cells.some((c) => c.name === name),
      ),
    ];
    const what = item ? partText(item) : "A part";
    return known && ordered.length > 1
      ? `Split ${range}. ${what} is back in ${joinNames(ordered)}: put it on their sides.`
      : `Split ${range}. ${what} is back in its own cells: put it on their sides.`;
  }
  if (said.created.length > 0) {
    const fresh = said.created.map((c) => c.name);
    return `Split ${range} into ${said.cells.length} cells. ${joinNames(fresh)} ${fresh.length === 1 ? "is" : "are"} new, with new codes.`;
  }
  if (said.cells.every((c) => !c.name.includes("-"))) {
    return `Split ${range} into ${said.cells.length} cells.`;
  }
  return `Split ${range}: ${joinNames(said.cells.map((c) => c.name))} are back.`;
}

/** The toast after an Undo of a merge (a split with the merge's own placements). */
export function undoneMergeToast(names: readonly string[]): string {
  return `Undone: ${joinNames(names)} ${names.length === 1 ? "is" : "are"} back as they were.`;
}

/** The toast after an Undo of a split (a merge of the same rectangle). */
export function undoneSplitToast(rangeText: string): string {
  return `Undone: ${rangeText} is one compartment again.`;
}

/** What the undo line says: "Undo: merged A3-B4". */
export function undoLineText(kind: "merged" | "split", rangeText: string) {
  return `Undo: ${kind} ${rangeText}`;
}

/** The line above the map for a hidden cell whose label was scanned. */
export function hiddenCellNotice(hidden: string, covering: string): string {
  return `${hidden} is part of ${covering} now. Split ${covering} to bring ${hidden} back.`;
}

// --- Shrinking the grid asks first -------------------------------------------------------

/** A grid's size. */
export type GridSize = { rows: number; cols: number };

/**
 * Whether a resize removes cells: it has fewer columns or fewer rows. Text
 * that is not a number never shrinks, so it goes to the server as it is and
 * comes back refused beside its field, as it always did.
 */
export function resizeShrinks(from: GridSize, to: GridSize): boolean {
  return to.cols < from.cols || to.rows < from.rows;
}

/** What a resize would do, as the server's `getResizePlan` answers. */
export type ResizeSheetPlan = {
  rows: number;
  cols: number;
  removes: readonly { id: string; name: string; hiddenCells: number }[];
};

/** The most names the sheet writes out before "and 4 more". */
const NAMES_SHOWN = 8;

/** "E1, E2 and E3"; past eight names, "E1, E2, E3, E4, E5, E6, E7, E8 and 4 more". */
export function namesWithMore(names: readonly string[]): string {
  if (names.length <= NAMES_SHOWN) return joinNames(names);
  return `${names.slice(0, NAMES_SHOWN).join(", ")} and ${names.length - NAMES_SHOWN} more`;
}

/** "5 compartments", "1 compartment". */
function compartmentsCount(count: number): string {
  return `${count} ${count === 1 ? "compartment" : "compartments"}`;
}

/** "Remove 5 compartments?". */
export function resizeSheetTitle(plan: Pick<ResizeSheetPlan, "removes">) {
  return `Remove ${compartmentsCount(plan.removes.length)}?`;
}

/** The danger button: "Remove 5 compartments". */
export function resizeConfirmLabel(plan: Pick<ResizeSheetPlan, "removes">) {
  return `Remove ${compartmentsCount(plan.removes.length)}`;
}

/** "Shrinking Box 06 to 4×5 removes E1, E2, E3, E4 and E5." (columns × rows). */
export function resizeSheetIntro(boxName: string, plan: ResizeSheetPlan) {
  return `Shrinking ${boxName} to ${plan.cols}×${plan.rows} removes ${namesWithMore(plan.removes.map((c) => c.name))}.`;
}

/**
 * "The cells merged into D4-E5 go with it." The sentence for the merged
 * compartments that go, or null when none of them hides a cell.
 */
export function resizeSheetMerged(
  plan: Pick<ResizeSheetPlan, "removes">,
): string | null {
  const merged = plan.removes.filter((c) => c.hiddenCells > 0);
  if (merged.length === 0) return null;
  return `The cells merged into ${namesWithMore(merged.map((c) => c.name))} go with ${merged.length === 1 ? "it" : "them"}.`;
}

/** What goes with the compartments, and that it cannot be undone. */
export function resizeSheetWarning(plan: Pick<ResizeSheetPlan, "removes">) {
  return plan.removes.length === 1
    ? "It never held stock. Its short code goes with it, so a label printed for it stops working. This cannot be undone."
    : "They never held stock. Their short codes go with them, so a label printed for one of them stops working. This cannot be undone.";
}

/** Whether a refusal says the box is not as the page (or the sheet) showed it. */
export function resizeChanged(refusal: {
  details?: Record<string, unknown>;
}): boolean {
  return refusal.details?.reason === "resize-changed";
}

/** The Grid size card's line when the box changed since the page was opened. */
export function resizeStaleText(boxName: string): string {
  return `${boxName} changed since this page was opened. It is shown as it is now: set the size again.`;
}

/** The Undo refusal when the box changed since the page was opened. */
export function undoStaleText(boxName: string): string {
  return `${boxName} changed since this page was opened, so the resize was not undone. It is shown as it is now.`;
}

/** The help line under Columns and Rows. */
export const RESIZE_HELP =
  "Growing adds empty compartments. Shrinking removes the compartments past the new edge, only when they never held stock, and asks first.";

// --- Undoing the last change ------------------------------------------------------------

/**
 * The last change on the grid page, kept as "Undo: ..." until the page is left
 * or a newer change replaces it. It holds what takes the change back: the
 * placements a merge answered with (an exact undo), the rectangle a split
 * answered with (a merge of it), or the size before a resize.
 */
export type GridChange =
  | {
      kind: "merge";
      text: string;
      compartmentId: string;
      placements: { itemId: string; cellId: string; qty: number }[];
      /** The compartments that were merged, for "B1 and B2 are back as they were". */
      names: string[];
    }
  | { kind: "split"; text: string; rect: Span; rangeText: string }
  | {
      kind: "resize";
      text: string;
      rows: number;
      cols: number;
      /** The compartments the grow added: the Undo expects exactly these to go. */
      addedIds: readonly string[];
    };

/** The server action an undo calls, with its input. */
export type UndoCall =
  | {
      action: "split";
      input: {
        compartmentId: string;
        placements: { itemId: string; cellId: string; qty: number }[];
      };
    }
  | { action: "merge"; input: Span & { boxId: string } }
  | {
      action: "resize";
      input: {
        id: string;
        rows: number;
        cols: number;
        expectRemoved: readonly string[];
      };
    };

/**
 * What an undo does. An undo of a merge is the split of that compartment with
 * the placements the merge returned: every part goes back to the cell it came
 * from, in the quantity it came with. An undo of a split is the merge of the
 * same rectangle, and an undo of a resize is the resize back,
 * expecting that only the compartments the grow added go: a box that grew
 * again somewhere else since is left as it is.
 */
export function undoCall(change: GridChange, boxId: string): UndoCall {
  if (change.kind === "merge") {
    return {
      action: "split",
      input: {
        compartmentId: change.compartmentId,
        placements: change.placements,
      },
    };
  }
  if (change.kind === "split") {
    return { action: "merge", input: { boxId, ...change.rect } };
  }
  return {
    action: "resize",
    input: {
      id: boxId,
      rows: change.rows,
      cols: change.cols,
      expectRemoved: change.addedIds,
    },
  };
}
