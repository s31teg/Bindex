import { holdingText, placeHref } from "@/components/places/model";
import type { BreadcrumbItem } from "@/components/ui";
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
