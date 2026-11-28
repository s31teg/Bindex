/**
 * The addresses of the add-from-photo screens when they were opened from a
 * place ("Put something here", a place's page). The place travels as its short
 * code, which is what a place's own page lives at; a place that has none yet
 * travels as its id. Pure, so the sheet, the add screens and their tests agree.
 */

/** What identifies a place on the way to a draft. */
export type PlaceRef = { id: string; code: string | null };

const key = (place: PlaceRef): string => place.code ?? place.id;

/** /add, keeping the place the new item will live in. */
export function addHref(place?: PlaceRef | null): string {
  return place ? `/add?place=${encodeURIComponent(key(place))}` : "/add";
}

/** A draft's page; Back from it goes to the place it was started from. */
export function draftHref(id: string, place?: PlaceRef | null): string {
  return place
    ? `/add/${id}?place=${encodeURIComponent(key(place))}`
    : `/add/${id}`;
}

/** The by-hand form, keeping the place. */
export function byHandHref(place?: PlaceRef | null): string {
  return place
    ? `/inventory/new?place=${encodeURIComponent(key(place))}`
    : "/inventory/new";
}
