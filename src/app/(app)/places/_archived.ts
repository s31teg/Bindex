import type { ArchivedPlace } from "@/components/places/add-here-model";
import type { Database } from "@/server/db/types";
import { ancestorsOf, type LocationDetail } from "@/server/services/locations";

/**
 * The archived place a page answers to (design-spec amendment 50, "an archived
 * place can take nothing, and says so"), or null when nothing is archived.
 *
 * `blockerName` is what the Loose contents card already names to unarchive:
 * the nearest archived place, the page's own or one above it (`_data.ts`,
 * `loadLoose`). On the archived place's own page that is the place itself, and
 * Edit has its Unarchive. On a place inside an archived one the page has
 * nothing to unarchive, so the answer carries the nearest archived place's
 * short code for a link to its own page.
 */
export async function archivedPlaceOf(
  db: Database,
  place: LocationDetail,
  blockerName: string | null | undefined,
): Promise<ArchivedPlace | null> {
  if (place.archivedAt) {
    return { name: place.name, own: true, code: place.code ?? place.id };
  }
  if (!blockerName) return null;
  const nearest = (await ancestorsOf(db, place.id)).find(
    (node) => node.archived,
  );
  const step = nearest
    ? place.path.find((p) => p.id === nearest.id)
    : undefined;
  return {
    name: blockerName,
    own: false,
    code: step?.code ?? nearest?.id ?? place.id,
  };
}
