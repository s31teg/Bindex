import "server-only";
import type { Database } from "@/server/db/types";
import { NotFoundError } from "@/server/errors";
import { resolveItemId } from "@/server/services/items";
import { getLocation, type LocationDetail } from "@/server/services/locations";

/** The row id of an item named by id or short code; NotFoundError when none. */
export async function itemIdFor(
  db: Database,
  idOrCode: string,
): Promise<string> {
  const id = await resolveItemId(db, idOrCode);
  if (!id) {
    throw new NotFoundError("Item not found", { details: { item: idOrCode } });
  }
  return id;
}

/** A place named by id or short code; NotFoundError when none. */
export async function locationFor(
  db: Database,
  idOrCode: string,
): Promise<LocationDetail> {
  const found = await getLocation(db, idOrCode);
  if (!found) {
    throw new NotFoundError("Place not found", {
      details: { location: idOrCode },
    });
  }
  return found;
}
