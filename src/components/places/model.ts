/**
 * Plain data shapes and pure helpers for the places screens. Nothing here
 * touches the database or the DOM, so it is shared by server pages, client
 * components and tests.
 */

import type { MapCompartment } from "@/components/compartment-map";
import type { LocationKind } from "@/lib/domain";
import { type Span, spanName, spansOverlap } from "@/lib/grid";
import type { StockState } from "@/lib/stock-state";

/** The kinds a person can add from the "Add place" form. */
export const PLACE_KINDS = [
  "room",
  "cabinet",
  "drawer",
  "shelf",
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

/** One place in the tree, with what it holds. Compartments are left out. */
export type PlaceTreeNode = {
  id: string;
  code: string | null;
  kind: LocationKind;
  name: string;
  /** The first line of its notes ("Screws & Nuts"), shown after the name; null when none. */
  description: string | null;
  /** Distinct items held in it or anything inside it. */
  itemCount: number;
  /** Of those, how many are low (above 0, at or under their minimum). */
  lowCount: number;
  /** Of those, how many are out (0 left). */
  outCount: number;
  children: PlaceTreeNode[];
};

/** "1 item", "12 items". */
export function itemsPhrase(count: number, noun = "item"): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** "Empty", "9 items", "9 items · 1 low · 2 out": words first, never colour. */
export function holdingText(node: {
  itemCount: number;
  lowCount: number;
  outCount: number;
}): string {
  if (node.itemCount === 0) return "Empty";
  const parts = [itemsPhrase(node.itemCount)];
  if (node.lowCount > 0) parts.push(`${node.lowCount} low`);
  if (node.outCount > 0) parts.push(`${node.outCount} out`);
  return parts.join(" · ");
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
  qty: number;
  minQty: number | null;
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
                ? { material: only.material ?? null, kind: only.kind }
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
  let rect = current ? unionSpan(current, cell) : { ...cell };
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
