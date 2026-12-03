import "server-only";
import { readFrom, withFrom } from "@/lib/navigation/from";
import { isPanelOf, ownPaths } from "../item-data";

/**
 * Where a saved edit goes when the form could not go back: the form posts the
 * address Cancel names (`return`), but a posted value is never trusted. Only
 * the item's own page, with a `from` that `readFrom` accepts, or the Inventory
 * list with this item's panel open, is accepted; anything else (another item,
 * an /api address, another host, nothing) is the item's page.
 */
export function returnFor(
  raw: unknown,
  item: { code: string | null; id: string },
): string {
  const own = `/i/${item.code ?? item.id}`;
  if (typeof raw !== "string" || raw.length === 0) return own;
  const own_paths = ownPaths(item.code ?? item.id, item);
  const inventory = readFrom(raw);
  if (inventory !== null && isPanelOf(inventory, item)) return inventory;
  if (raw.includes("#") || raw.includes("\\")) return own;
  let url: URL;
  try {
    url = new URL(raw, "http://bindex.invalid");
  } catch {
    return own;
  }
  if (url.origin !== "http://bindex.invalid" || raw.startsWith("//")) {
    return own;
  }
  // An item's page of this item: its path is one of its own, spelt as the visitor did or as it is now.
  if (
    !own_paths.some((path) => path.toLowerCase() === url.pathname.toLowerCase())
  ) {
    return own;
  }
  const from = readFrom(url.searchParams.get("from"), { not: own_paths });
  return withFrom(own, from);
}
