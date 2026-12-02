import type { PlaceKind } from "./model";

/** What the kind select starts on, by the kind of the place it goes inside. */
export const DEFAULT_KIND: Record<string, PlaceKind> = {
  room: "shelf",
  cabinet: "drawer",
  drawer: "other",
  shelf: "other",
  box: "other",
  other: "other",
  storage_box: "bag",
  bag: "other",
};

/** Help under Kind, only for the two kinds that need telling apart from the rest. */
export const KIND_HELP: Partial<Record<PlaceKind, string>> = {
  storage_box:
    "A box with no compartments, for bags of mixed things. A box with compartments is an organiser box: use Add organiser box.",
  bag: "A bag of mixed things, with its own label, photo and list. Several bags at once: open their storage box and use Add here, then Bags. A part kept in its own bag is set on the part instead.",
};

/** The name's placeholder by kind. */
export function namePlaceholder(kind: PlaceKind): string {
  if (kind === "storage_box") return "Box 07";
  if (kind === "bag") return "Bag 1";
  return "Garage, Tool cabinet, Drawer 5";
}
