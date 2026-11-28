import "server-only";
import type { Database } from "@/server/db/types";
import { NotFoundError } from "@/server/errors";
import { resolveItemId } from "@/server/services/items";
import { getLocation, type LocationDetail } from "@/server/services/locations";

/**
 * Claude may hold a row id (a UUID from an earlier result) or a short code (as
 * printed on a label). Tools accept either wherever they take an item or a
 * place, so these resolve both.
 */

/** The place for an id or short code; NotFoundError when nothing matches. */
export async function requirePlace(
  db: Database,
  ref: string,
): Promise<LocationDetail> {
  const place = await getLocation(db, ref);
  if (!place) {
    throw new NotFoundError(`No place matches "${ref}"`, {
      details: { place: ref },
    });
  }
  return place;
}

/** The item id for an id or short code; NotFoundError when nothing matches. */
export async function requireItemId(
  db: Database,
  ref: string,
): Promise<string> {
  const id = await resolveItemId(db, ref);
  if (!id) {
    throw new NotFoundError(`No item matches "${ref}"`, {
      details: { item: ref },
    });
  }
  return id;
}
