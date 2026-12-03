import "server-only";
import { fromKind, readFrom } from "@/lib/navigation/from";
import type { Database } from "@/server/db/types";
import { findItem } from "./items";
import { getLocation } from "./locations";

/** Where a page's Back goes, and what it says: the checked `from`, and its words. */
export type FromTarget = {
  /** The address, as `readFrom` rebuilt it (an item's carries its own `from`). */
  href: string;
  /** "Inventory", "Box 05", "Heat-set insert M3×5×4". */
  to: string;
};

/** The fixed words of the kinds that name no record. */
const FIXED_WORDS = {
  inventory: "Inventory",
  places: "Places",
  scan: "Scan",
  reorder: "Reorder",
  labels: "Labels",
  "run-done": "Run added",
  add: "Add item",
} as const;

/** The code or id in `/places/<x>` or `/i/<x>`. */
function lastSegment(address: string): string {
  const path = address.split("?")[0] ?? "";
  return decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
}

/**
 * The target and the words for a `from`: fixed words for the lists, the
 * scanner, Reorder, Labels, a run's result and the photo start page; a
 * place's name; an item's name and size. Null when the value is not one
 * `readFrom` accepts, or when the place or item it names no longer exists:
 * the page then uses its logical parent.
 */
export async function describeFrom(
  db: Database,
  from: string | null | undefined,
): Promise<FromTarget | null> {
  const href = readFrom(from);
  if (href === null) return null;
  const kind = fromKind(href);
  if (kind === "place") {
    const place = await getLocation(db, lastSegment(href));
    return place ? { href, to: place.name } : null;
  }
  if (kind === "item") {
    const item = await findItem(db, lastSegment(href));
    if (!item) return null;
    return {
      href,
      to: item.spec ? `${item.name} ${item.spec}` : item.name,
    };
  }
  return { href, to: FIXED_WORDS[kind] };
}
