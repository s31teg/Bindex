import { b2, bag2, insertItem } from "./put-away-fixtures";
import type { ScanItem, TakeFrom, TakeOutView } from "./types";

/** The Take out sheet's views of made-up parts: the Heat-set insert M3×5×4 of design/screens.md and a few others. */

/** The insert, as the Take out sheet's answers carry it: no code, an `archived` flag. */
export const takeItem = (
  over: Partial<ScanItem & { archived: boolean }> = {},
): ScanItem & { archived: boolean } => {
  const { code: _code, ...item } = insertItem;
  return { ...item, archived: false, ...over };
};

/** Box 01 / B2, a compartment. */
export const fromB2 = (
  quantity = 132,
  over: Partial<TakeFrom> = {},
): TakeFrom => ({ ...b2, quantity, archived: false, ...over });

/** Box 07 / Bag 2, a bag. */
export const fromBag2 = (
  quantity = 40,
  over: Partial<TakeFrom> = {},
): TakeFrom => ({ ...bag2, quantity, archived: false, ...over });

/** Box 03 / A1: a place whose stock can only be there through the API, archived. */
export const fromA1 = (
  quantity = 5,
  over: Partial<TakeFrom> = {},
): TakeFrom => ({
  ...b2,
  locationId: "55555555-5555-4555-8555-555555555555",
  code: "BX03A1",
  name: "A1",
  parent: "Box 03",
  path: "Office / Shelf A / Box 03 / A1",
  short: "Box 03 / A1",
  href: "/places/BX03A1",
  quantity,
  archived: true,
  ...over,
});

/**
 * A view of a part held in `places` (most first, each above 0 listed), taking from `from`: the first place, or the one
 * given (null for a part with no place yet). The part's total is the sum of the places listed unless given.
 */
export function takeView(
  places: TakeFrom[],
  options: {
    from?: TakeFrom | null;
    item?: Partial<ScanItem & { archived: boolean }>;
    total?: number;
  } = {},
): TakeOutView {
  const held = places.filter((place) => place.quantity > 0);
  const total =
    options.total ?? held.reduce((sum, place) => sum + place.quantity, 0);
  return {
    item: takeItem({
      quantity: total,
      state: total === 0 ? "out" : "ok",
      ...options.item,
    }),
    from: options.from !== undefined ? options.from : (places[0] ?? null),
    places: held,
  };
}

/** The insert, 132 in B2 and nowhere else. */
export const oneView = takeView([fromB2()]);
/** The insert in two places: 132 in B2, 40 in Bag 2. */
export const twoView = takeView([fromB2(), fromBag2()]);
/** B2 emptied by someone else, the sheet still on B2: 40 in Bag 2. */
export const b2EmptiedView = takeView([fromBag2()], { from: fromB2(0) });
/** A tool with one there. */
export const toolView = takeView([fromB2(1)], {
  item: { name: "Deburring tool", spec: null, kind: "tool", material: null },
});
/** A bolt with three there. */
export const threeView = takeView([fromB2(3)], {
  item: { name: "Bolt", spec: "M4×10" },
});
/** The part is known, nothing is there. */
export const noneView = takeView([fromB2(0)], { total: 0 });
/** An archived part, 132 in B2. */
export const archivedItemView = takeView([fromB2()], {
  item: { archived: true },
});
/** The fullest place is archived (stock put there through the API); Bag 2 holds 40. */
export const archivedPlaceView = takeView([fromA1(132), fromBag2()]);
/** A part with no place yet. */
export const noPlaceView = takeView([], {
  from: null,
  total: 0,
  item: { name: "Wing nut", spec: "M6", locationId: null },
});
