import "server-only";
import type { PlaceHitRowProps } from "@/components/inventory/place-hit-row";
import { placeHref, tileCode } from "@/components/places/model";
import { looseKey } from "@/lib/loose";
import type { Database } from "@/server/db/types";
import {
  getLooseContents,
  type LooseHit,
  searchLooseContents,
} from "@/server/services/loose-contents";
import type { InventoryQuery } from "./query";

/** How many places Inventory asks for; the block shows 3 of them and "Show all n places" the rest. */
export const LOOSE_HITS_LIMIT = 20;
/** The places the block shows before "Show all n places". */
export const LOOSE_HITS_SHOWN = 3;

/**
 * Whether the "Loose contents" block loads: a search with text, on All, with no
 * size and no category. A place has no spec, no size and no category, so the
 * narrower views have nothing for it to match.
 */
export function searchesLoose(
  query: Pick<InventoryQuery, "q" | "filter" | "size" | "category">,
): boolean {
  return (
    query.q !== "" &&
    query.filter === "all" &&
    query.size === null &&
    query.category === null
  );
}

/** The places whose list has a line that matches the search, or none when the view is narrowed. */
export async function loadLooseHits(
  db: Database,
  query: InventoryQuery,
): Promise<LooseHit[]> {
  if (!searchesLoose(query)) return [];
  return searchLooseContents(db, { query: query.q, limit: LOOSE_HITS_LIMIT });
}

/**
 * A place row for a hit: "Drawer 2 / Bin 4", then the matched lines joined by
 * " · " and "4 more" when the list has other lines. The row opens the place
 * with the search in `find`, so its found lines are marked.
 */
export function hitRow(hit: LooseHit, q: string): PlaceHitRowProps {
  const { location } = hit;
  const more = Math.max(0, hit.lineCount - hit.matched.length);
  const names = hit.matched.join(", ");
  const spoken =
    more === 0
      ? names
      : `${names}, and ${more} more ${more === 1 ? "thing" : "things"}`;
  return {
    href: `${placeHref(location)}?find=${encodeURIComponent(q)}#loose`,
    photo: hit.photo ? { thumbUrl: hit.photo.thumbUrl } : null,
    tile: tileCode(location.kind, location.name),
    title: location.shortPath,
    detail: hit.matched.join(" · "),
    ...(more > 0 ? { more: `${more} more` } : {}),
    label: `${location.shortPath}: ${spoken}`,
  };
}

/**
 * The line of the place's list that `loose` names (compared as the list
 * compares), or null: no link to a line, no place, or a line that is no longer
 * there. The line comes back as the list spells it. The by-hand form shows
 * "Making “…” from the list of … an item." and carries the line to the save
 * only while this is not null.
 */
export async function looseLineOf(
  db: Database,
  placeId: string | null,
  loose: string,
): Promise<{ placeId: string; line: string } | null> {
  const wanted = looseKey(loose);
  if (!placeId || wanted === "") return null;
  const contents = await getLooseContents(db, placeId).catch(() => null);
  const line = contents?.lines.find((l) => looseKey(l) === wanted);
  return line === undefined ? null : { placeId, line };
}
