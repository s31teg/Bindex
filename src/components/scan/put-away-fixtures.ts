import type { PutAwayView, PutLabel, PutPlace, ScanItem } from "./types";

/** The Heat-set insert M3×5×4 of design/screens.md, as the scanner's answers carry it. Made-up data only. */
export const insertItem: ScanItem & { code: string | null; archived: boolean } =
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Heat-set insert",
    spec: "M3×5×4",
    material: "Brass",
    pictureChoice: null,
    kind: "part",
    unit: "pcs",
    quantity: 132,
    min: 20,
    minByDefault: false,
    state: "ok",
    locationId: "22222222-2222-4222-8222-222222222222",
    location: "Box 01 / B2",
    otherPlaces: 0,
    photoSrc: null,
    amounts: [-1, -5, -10, 1],
    href: "/i/7K2Q9X",
    code: "7K2Q9X",
    archived: false,
  };

/** Box 01 / B2: a compartment, 132 of the insert. */
export const b2: PutPlace = {
  locationId: "22222222-2222-4222-8222-222222222222",
  code: "BX01B2",
  name: "B2",
  parent: "Box 01",
  path: "Office / Shelf A / Box 01 / B2",
  short: "Box 01 / B2",
  quantity: 132,
  href: "/places/BX01B2",
  link: "map",
  first: false,
  kind: "compartment",
};

/** Box 03 / C4: a place the item does not live in yet. */
export const c4: PutPlace = {
  locationId: "33333333-3333-4333-8333-333333333333",
  code: "BX03C4",
  name: "C4",
  parent: "Box 03",
  path: "Office / Shelf A / Box 03 / C4",
  short: "Box 03 / C4",
  quantity: 0,
  href: "/places/BX03C4",
  link: "map",
  first: true,
  kind: "compartment",
};

/** Box 07 / Bag 2 in a storage box: a place of kind bag. */
export const bag2: PutPlace = {
  locationId: "44444444-4444-4444-8444-444444444444",
  code: "BG0702",
  name: "Bag 2",
  parent: "Box 07",
  path: "Garage / Box 07 / Bag 2",
  short: "Box 07 / Bag 2",
  quantity: 40,
  href: "/places/BG0702",
  link: "page",
  first: false,
  kind: "bag",
};

export const printerLabel: PutLabel = {
  bagSize: 20,
  lastSent: null,
  waiting: 0,
  print: { kind: "printer", size: "35x15", printer: "Workshop Zebra" },
  afterPrint: "close",
};

/** The view of the insert before Add: one place, a pack of 20, bagged in 20, no label recorded. */
export function putView(over: Partial<PutAwayView> = {}): PutAwayView {
  return {
    item: insertItem,
    foundBy: { by: "barcode", text: "5012345678900" },
    places: [b2],
    target: b2,
    closed: [],
    start: { amount: 20, step: 20, from: "pack" },
    label: printerLabel,
    ...over,
  };
}
