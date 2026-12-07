import "server-only";
import type { TakeFrom, TakeOutView } from "@/components/scan/types";
import type { Database } from "@/server/db/types";
import { NotFoundError } from "@/server/errors";
import { getItem } from "@/server/services/items";
import { findPlaceForNewItem, getPaths } from "@/server/services/locations";
import { toScanItem } from "./handlers";
import { placeFromPath } from "./put-away-view";

/** What every refusal about a place that no longer exists says; the view and the take share it. */
export const PLACE_GONE =
  "That place is gone. Close this and scan the label again.";

export type TakeViewOptions = {
  /** Where the pieces come from, when the person chose a place. */
  locationId?: string | undefined;
};

/**
 * What the Take out sheet shows for one item: the place the pieces come from
 * and every place that holds some, so the person can take from the box in
 * front of them. Reads only: it takes no lock that outlives the read, and it
 * does not give the item a code or touch a label (Put away's view does).
 *
 * - `places`: every stock row above 0, most first; places holding the same
 *   number come lowest location id first (the order `getItem` reads them in).
 * - `from`: the place asked for, else the fullest place (what a take always
 *   used), else none when the item has no place. A place the item has no row
 *   in is shown with 0; a place that no longer exists is refused.
 */
export async function takeOutView(
  db: Database,
  itemId: string,
  options: TakeViewOptions = {},
): Promise<TakeOutView> {
  const detail = await getItem(db, itemId);
  const holding = detail.stock.filter((row) => row.quantity > 0);
  const asked = options.locationId;
  const chosenId = asked ?? detail.stock[0]?.locationId;

  const ids = [...new Set([...holding.map((r) => r.locationId), chosenId])];
  const wanted = ids.filter((id): id is string => id !== undefined);
  const paths = await getPaths(db, wanted);
  if (asked !== undefined && !paths.has(asked)) {
    throw new NotFoundError(PLACE_GONE, { details: { locationId: asked } });
  }
  const quantities = new Map(
    detail.stock.map((r) => [r.locationId, r.quantity]),
  );

  const placeOf = async (locationId: string): Promise<TakeFrom> => ({
    ...placeFromPath(
      locationId,
      paths.get(locationId) ?? [],
      quantities.get(locationId) ?? 0,
      false,
    ),
    archived: (await findPlaceForNewItem(db, locationId)) === null,
  });

  const places: TakeFrom[] = [];
  for (const row of holding) places.push(await placeOf(row.locationId));
  const from = chosenId
    ? (places.find((p) => p.locationId === chosenId) ??
      (await placeOf(chosenId)))
    : null;

  return {
    item: { ...toScanItem(detail), archived: detail.archivedAt !== null },
    from,
    places,
  };
}
