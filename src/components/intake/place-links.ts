import { barcodeKey } from "@/lib/barcode";

/**
 * The addresses of the add-from-photo screens when they were opened from a
 * place ("Put something here", a place's page) or from the scanner's Put away
 * ("Add it to Bindex", with the barcode that nothing knows). The place travels
 * as its short code, which is what a place's own page lives at; a place that
 * has none yet travels as its id. Pure, so the sheet, the add screens and
 * their tests agree.
 */

/** What identifies a place on the way to a draft. */
export type PlaceRef = { id: string; code: string | null };

/**
 * What an address carries besides the place when the add screens were opened
 * from Put away: the barcode of the packet, and where Back and the end of a
 * save return to ("scan": the scanner in Put away).
 */
export type CarryRef = { barcode?: string | null; back?: "scan" | null };

const key = (place: PlaceRef): string => place.code ?? place.id;

function query(
  place: PlaceRef | null | undefined,
  carry: CarryRef | null | undefined,
  options: { barcode: boolean },
): string {
  const parts: string[] = [];
  if (place) parts.push(`place=${encodeURIComponent(key(place))}`);
  if (options.barcode && carry?.barcode) {
    parts.push(`barcode=${encodeURIComponent(carry.barcode)}`);
  }
  if (carry?.back === "scan") parts.push("back=scan");
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

/** The scanner in Put away: where a save or Back goes when the screens came from there. */
export const SCAN_PUT_AWAY_HREF = "/scan?mode=put-away";

/** /add, keeping the place, the barcode and where Back goes. */
export function addHref(
  place?: PlaceRef | null,
  carry?: CarryRef | null,
): string {
  return `/add${query(place, carry, { barcode: true })}`;
}

/**
 * A draft's page; Back from it goes to the place it was started from, or to
 * the scanner. The barcode is not in the address: the draft holds it.
 */
export function draftHref(
  id: string,
  place?: PlaceRef | null,
  carry?: CarryRef | null,
): string {
  return `/add/${id}${query(place, carry, { barcode: false })}`;
}

/** The by-hand form, keeping the place, the barcode and where Back goes. */
export function byHandHref(
  place?: PlaceRef | null,
  carry?: CarryRef | null,
): string {
  return `/inventory/new${query(place, carry, { barcode: true })}`;
}

/** Where Back and the end of a save go: the scanner when the screens came from it, else `fallback`. */
export function backTarget(
  carry: CarryRef | null | undefined,
  fallback: string,
): string {
  return carry?.back === "scan" ? SCAN_PUT_AWAY_HREF : fallback;
}

/**
 * What `?barcode=` and `?back=` of an address carry. The barcode is checked
 * with `barcodeKey` and kept as it writes it (digits with their spaces
 * dropped): a refused one is ignored, as an unknown place is. `back` is only
 * ever "scan".
 */
export function carryFromParams(
  barcode: string | string[] | undefined,
  back: string | string[] | undefined,
): CarryRef {
  const one = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value) ?? "";
  const checked = barcodeKey(one(barcode));
  return {
    barcode: checked.ok ? checked.text : null,
    back: one(back) === "scan" ? "scan" : null,
  };
}

/** What the add screens say above their fields when they carry a barcode. */
export function carriedBarcodeSentence(barcode: string): string {
  return `The new item will remember the barcode ${barcode}. The quantity you save is what arrived, so do not add this packet again in Put away.`;
}
