import "server-only";
import { placeHref } from "@/components/places/model";
import type { Database } from "@/server/db/types";
import { findItem } from "@/server/services/items";
import { getLocation } from "@/server/services/locations";
import { describeFrom } from "@/server/services/navigation";
import type { PrintRequest } from "./resolve";

/**
 * Where Back goes, for the page's header and for its own "Back to ..." button
 * (one answer, used by both): the page the visitor came from when the link
 * says so (the scanner, a place, the Inventory panel), else the page of what is
 * printed (the item, the place), else Labels.
 */
export async function backFor(
  db: Database,
  from: string | null,
  request: PrintRequest,
): Promise<{ href: string; to: string }> {
  const came = await describeFrom(db, from);
  if (came) return came;
  if (request.item) {
    const item = await findItem(db, request.item);
    if (item) {
      return {
        href: `/i/${item.code ?? item.id}`,
        to: item.spec ? `${item.name} ${item.spec}` : item.name,
      };
    }
  }
  if (request.place) {
    const place = await getLocation(db, request.place);
    if (place) return { href: placeHref(place), to: place.name };
  }
  return { href: "/labels", to: "Labels" };
}
