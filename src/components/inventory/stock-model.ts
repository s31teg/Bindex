import type { BreadcrumbItem } from "@/components/ui";
import type { ItemKind } from "@/lib/domain";

/**
 * Plain data and pure rules for the stock controls, shared by the server pages
 * (which build it) and the client components (which show and change it).
 */

/** One place an item lives, with how many are there. */
export type PlaceStock = {
  locationId: string;
  /** The whole path, for example "Office / Shelf A / Box 01 / B2". */
  path: string;
  /** The canonical short form, for example "Box 01 / B2". */
  label: string;
  quantity: number;
  /** The path as breadcrumb steps; the steps with a place page link to it. */
  crumbs: BreadcrumbItem[];
};

/** The path of a place in its short, canonical form: a part shows its box and compartment, a tool its full path. */
export function shortPlace(
  path: string | null | undefined,
  kind: ItemKind,
): string | null {
  if (!path) return null;
  if (kind === "tool") return path;
  const steps = path.split(" / ");
  return steps.slice(-2).join(" / ");
}

/** The last two steps of a path, for a column that cannot hold a whole path. */
export function lastSteps(path: string | null | undefined): string | null {
  if (!path) return null;
  return path.split(" / ").slice(-2).join(" / ");
}

export type StockChange =
  | { locationId: string; delta: number }
  | { locationId: string; set: number };

/** Applies one change to the list of places. A removal that would go below 0 changes nothing. */
export function applyChange(
  places: readonly PlaceStock[],
  change: StockChange,
): PlaceStock[] {
  return places.map((place) => {
    if (place.locationId !== change.locationId) return place;
    if ("set" in change) return { ...place, quantity: Math.max(0, change.set) };
    const next = place.quantity + change.delta;
    return next < 0 ? place : { ...place, quantity: next };
  });
}

export function totalQuantity(places: readonly PlaceStock[]): number {
  return places.reduce((sum, place) => sum + place.quantity, 0);
}

/**
 * The quick amounts for an item: parts get −1, −5, −10 and "+ pack" (the
 * supplier's pack size when it is known, otherwise +1); a tool gets −1 and +1.
 */
export function quickAmounts(
  kind: ItemKind,
  packQty: number | null | undefined,
): number[] {
  if (kind === "tool") return [-1, 1];
  return [-1, -5, -10, packQty && packQty > 0 ? packQty : 1];
}

/** The toast after a quantity change: "Removed 5. 127 left." */
export function changeMessage(input: {
  delta: number;
  /** Quantity left in total, or at the place when the item has several. */
  remaining: number;
  /** The place, only when the item lives in more than one. */
  place?: string | null;
}): string {
  const amount = Math.abs(input.delta);
  if (input.delta < 0) {
    return input.place
      ? `Removed ${amount} from ${input.place}. ${input.remaining} left there.`
      : `Removed ${amount}. ${input.remaining} left.`;
  }
  return input.place
    ? `Added ${amount} to ${input.place}. ${input.remaining} there now.`
    : `Added ${amount}. ${input.remaining} in stock.`;
}

/** The toast after "Set count". */
export function countMessage(input: {
  quantity: number;
  difference: number;
  place?: string | null;
}): string {
  const where = input.place ? ` in ${input.place}` : "";
  if (input.difference === 0) {
    return `Already ${input.quantity}${where}. Nothing changed.`;
  }
  return `Counted ${input.quantity}${where}. Was ${input.quantity - input.difference}.`;
}

/**
 * The quantity a stock count found, for each count movement in a newest-first
 * list: today's quantity at that place, minus every newer change there.
 * Only exact when the list starts at the newest movement.
 */
export function countedQuantities(
  movements: readonly { id: number; locationId: string; delta: number }[],
  current: ReadonlyMap<string, number>,
): Map<number, number> {
  const running = new Map(current);
  const result = new Map<number, number>();
  for (const movement of movements) {
    const after = running.get(movement.locationId) ?? 0;
    result.set(movement.id, after);
    running.set(movement.locationId, after - movement.delta);
  }
  return result;
}
