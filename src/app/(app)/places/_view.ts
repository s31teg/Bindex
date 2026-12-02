import { holdingText, placeHref } from "@/components/places/model";
import type { PlaceActionKey } from "@/components/places/place-actions";
import type { BreadcrumbItem } from "@/components/ui";
import type { LabelState } from "@/lib/bags";
import { looseSummary } from "@/lib/loose";
import { firstNoteLine } from "@/lib/place-options";
import type {
  ContentRow,
  LocationDetail,
  PathNode,
} from "@/server/services/locations";

/** The first line of a note, trimmed; null when there is none. */
export function firstLine(text: string | null | undefined): string | null {
  return firstNoteLine(text);
}

/** The place this one is inside, or null at the top level. */
export function parentOf(place: LocationDetail): PathNode | null {
  return place.ancestors.at(-1) ?? null;
}

/** "Garage / Tool cabinet": every ancestor links to its page, the place itself is current. */
export function crumbs(place: LocationDetail): BreadcrumbItem[] {
  return [
    ...place.ancestors.map((step) => ({
      label: step.name,
      href: placeHref(step),
    })),
    { label: place.name },
  ];
}

/**
 * The canonical code of a place for its inverse bar: "Box 01 · Office / Shelf A",
 * the name, then where it is. A place at the top level is its name alone.
 */
export function barTitle(
  place: Pick<LocationDetail, "name" | "ancestors">,
): string {
  if (place.ancestors.length === 0) return place.name;
  return `${place.name} · ${place.ancestors.map((step) => step.name).join(" / ")}`;
}

/**
 * "3 items · 1 low": what a group of stock rows holds, in the words the place
 * tree uses (items, never tools or parts), so a place reads the same everywhere.
 * A row is one item in one place and carries the item's own state, so an item
 * kept in two places inside the group has two rows: items are counted once, for
 * the total and for low and out alike.
 */
export function contentsText(
  rows: readonly ContentRow[],
  options: { hasLoose?: boolean } = {},
): string {
  const ids = (state?: ContentRow["state"]) =>
    new Set(
      rows
        .filter((r) => state === undefined || r.state === state)
        .map((r) => r.itemId),
    ).size;
  return holdingText({
    itemCount: ids(),
    lowCount: ids("low"),
    outCount: ids("out"),
    ...(options.hasLoose ? { hasLoose: true } : {}),
  });
}

/**
 * The ids of the places that hold loose contents: a place that has a list or a
 * photo (`own`), and every place above it. A waiting suggestion or a reading
 * alone is not in `own`. Compartments never are.
 */
export function looseHolders(
  tree: readonly { id: string; children: readonly unknown[] }[],
  own: ReadonlySet<string>,
): Set<string> {
  const holders = new Set<string>();
  const walk = (node: {
    id: string;
    children: readonly unknown[];
  }): boolean => {
    let holds = own.has(node.id);
    for (const child of node.children) {
      if (walk(child as typeof node)) holds = true;
    }
    if (holds) holders.add(node.id);
    return holds;
  };
  for (const node of tree) walk(node);
  return holders;
}

/**
 * The holding line of a place listed under "Inside <name>" when it has a list
 * of its own and no counted item: the list's first two names ("Power bank, USB
 * sticks and 3 more"), so a box of bags reads bag by bag. Null otherwise: the
 * short form of `holdingText` stands.
 */
export function ownListLine(
  lines: readonly string[] | undefined,
  itemCount: number,
): string | null {
  if (itemCount !== 0 || !lines || lines.length === 0) return null;
  return looseSummary(lines, 2);
}

// --- A storage box and its bags (design-spec amendment 44) ----------------------------------------

/** What one place in a storage box's page needs for its row. */
export type BagRowFacts = {
  name: string;
  description: string | null;
  photo: boolean;
  /** The place's own list, in order. */
  lines: readonly string[];
  itemCount: number;
  lowCount: number;
  outCount: number;
};

/**
 * What a place in a storage box holds, in words: counted items ("3 items · 1
 * low"), else its list's first two names, else "Photo, no list yet", else
 * "Empty". Words, never a quantity of the place itself.
 */
export function bagHolds(row: BagRowFacts): string {
  if (row.itemCount > 0) {
    return holdingText({
      itemCount: row.itemCount,
      lowCount: row.lowCount,
      outCount: row.outCount,
    });
  }
  if (row.lines.length > 0) return looseSummary(row.lines, 2);
  return row.photo ? "Photo, no list yet" : "Empty";
}

/** Line 2 of a bag's row: the description, " · ", then what it holds; what it holds alone with no description. */
export function bagRowDetail(row: BagRowFacts): string {
  const holds = bagHolds(row);
  return row.description ? `${row.description} · ${holds}` : holds;
}

/** The row's spoken name: "Bag 1, USB cables: USB-C cable, Micro-USB cable and 2 more". */
export function bagRowLabel(row: BagRowFacts): string {
  return `${row.name}${row.description ? `, ${row.description}` : ""}: ${bagHolds(row)}`;
}

/** The meta at the right of a storage box's bar: "4 BAGS", "1 BAG", nothing without a bag. */
export function bagsMeta(bagCount: number): string | undefined {
  if (bagCount === 0) return undefined;
  return `${bagCount} ${bagCount === 1 ? "BAG" : "BAGS"}`;
}

/** The heading over a storage box's rows: "Bags in Box 07", or "Inside Box 07" when a place that is not a bag is in it too. */
export function bagsHeading(box: string, kinds: readonly string[]): string {
  return kinds.every((kind) => kind === "bag")
    ? `Bags in ${box}`
    : `Inside ${box}`;
}

/**
 * What a plain place page offers (design-spec amendment 50): the keys of its
 * `add-*` actions become the rows of the sheet "Add to <place>" (`addKeysOf`),
 * the others the row of three at the foot (`rowKeysOf`: the label action, then
 * "check", then "edit"). A storage box offers Bags in the slot of Place inside,
 * Organiser box and Grid, and "Print labels" is its label action; a bag offers
 * the same and prints with "Print bag label". An archived storage box offers no
 * Bags. A bin leaves out the adds a grid owns.
 */
export function plainActionKeys(page: {
  kind: string;
  archived: boolean;
  bin: boolean;
  canAddGrid: boolean;
}): PlaceActionKey[] {
  if (page.kind === "storage_box") {
    return [
      "add-part",
      "add-tool",
      ...(page.archived ? [] : (["add-bags"] as const)),
      "check",
      "print-set",
      "edit",
    ];
  }
  if (page.kind === "bag") {
    return ["add-part", "add-tool", "check", "print-bag", "edit"];
  }
  return [
    "add-part",
    "add-tool",
    ...(page.bin ? [] : (["add-place"] as const)),
    ...(page.bin || page.kind === "drawer" ? [] : (["add-box"] as const)),
    ...(page.canAddGrid ? (["add-grid"] as const) : []),
    "check",
    "print",
    "edit",
  ];
}

/**
 * Whether an empty storage box's empty state has its "Add bags" button: not
 * where the page is blocked, which is an archived box and a box inside an
 * archived place (`archived` is that fact, the one the Add sheet uses).
 */
export function emptyStateAddsBags(box: { archived: boolean }): boolean {
  return !box.archived;
}

/**
 * The words of a place's empty state (a plain place with nothing in it, or a
 * storage box with no bags). Where the page is blocked (an archived place, or
 * a place inside one: it takes nothing) it says only that nothing is shown and
 * invites nothing: no sentence that asks for a part, a tool, a place or bags,
 * and no "Add bags" button.
 */
export function emptyPlaceWords(page: {
  storageBox: boolean;
  /** The page's nearest archived place is set: Add here cannot act. */
  blocked: boolean;
}): { title: string; text: string | null; addsBags: boolean } {
  if (page.storageBox) {
    return {
      title: "No bags yet",
      text: page.blocked
        ? null
        : "Add the bags this box holds. Each gets a number and a label of its own.",
      addsBags: emptyStateAddsBags({ archived: page.blocked }),
    };
  }
  return {
    title: "Nothing here yet",
    text: page.blocked
      ? null
      : "Add a part or a tool to this place, or add a place inside it.",
    addsBags: false,
  };
}

/** The line under a bag's loose contents card, in words ("Label: sent 30 Nov 2026."). */
export function labelLine(state: LabelState): string {
  switch (state.state) {
    case "none":
      return "Label: none printed yet.";
    case "sent":
      return state.on ? `Label: sent ${state.on}.` : "Label: sent.";
    case "browser":
      return state.on
        ? `Label: printed from the browser ${state.on}.`
        : "Label: printed from the browser.";
    case "failed":
      return "Label: not sent. It is waiting in Labels.";
    case "pending":
      return "Label: not confirmed. It is waiting in Labels.";
  }
}
