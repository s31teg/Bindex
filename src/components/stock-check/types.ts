import type { PictureChoice } from "@/lib/picture-choice/choice";

/** What the stock-check screens receive: plain data, safe to send to the browser. */

export type CheckLineView = {
  /** `<locationId>.<itemId>`, which is also what the ?line= address carries. */
  key: string;
  itemId: string;
  locationId: string;
  itemName: string;
  itemSpec: string | null;
  itemCode: string | null;
  unit: string;
  /** "Box 01 / B2": the box and compartment, or the place itself. */
  place: string;
  /** The compartment ("B2", "E3-F4"), or the place's own name. */
  placeName: string;
  expectedQty: number;
  /** Null until counted. */
  countedQty: number | null;
  /** The quantity in stock right now. */
  currentQty: number;
  /** Movements of this item and place recorded after the line was counted (0 when not counted). */
  movedSinceCount: number;
  /** What Finish will set this line to; null until counted. The server's number, never recomputed here. */
  commitQty: number | null;
  /** A photo of the item, for the card. */
  photoSrc: string | null;
  /** With the name, spec and kind, decides whether the card shows a picture of the part. */
  itemMaterial?: string | null;
  /** The owner's chosen picture, or null: Bindex decides. Always given. */
  itemPictureChoice: PictureChoice | null;
  itemKind?: "part" | "tool";
};

export type CheckCellView = {
  /** The compartment's (or bin's) location id. */
  id: string;
  rowIdx: number;
  colIdx: number;
  rowSpan: number;
  colSpan: number;
  name: string;
};

export type CheckBoxView = {
  id: string;
  name: string;
  /** "bins" for a drawer, shelf or other place with a Gridfinity grid: its rows, columns and every cell's position count cells of 21 mm. Left out for an organiser box. */
  gridKind?: "organiser" | "bins";
  rows: number;
  cols: number;
  cells: CheckCellView[];
};

/** One line the commit changed: what the stock was when it was written, and what it became. */
export type CheckChange = {
  /** The line's key, `<locationId>.<itemId>`. */
  key: string;
  itemName: string;
  itemSpec: string | null;
  /** "Box 01 / B2". */
  place: string;
  /** What the movement added (+) or removed (−): the real change, not counted minus the snapshot. */
  delta: number;
  /** The stock found when the commit ran. */
  from: number;
  /** The stock it was set to. */
  to: number;
};

export type CheckView = {
  id: string;
  status: "open" | "committed" | "abandoned";
  /** "Office / Shelf A / Box 01". */
  scopePath: string;
  /** The last step of it: "Box 01". */
  scopeName: string;
  scopeLocationId: string;
  startedAt: string;
  committedAt: string | null;
  lines: CheckLineView[];
  /** Organiser boxes that hold counted compartments, and drawers that hold counted bins, for the map. */
  boxes: CheckBoxView[];
  /** Compartment (or bin) location id to the id of the box (or drawer) whose map it is on. */
  boxOfCell: Record<string, string>;
  /** What the commit wrote; zeros until then. */
  result: { adjusted: number; totalAdded: number; totalRemoved: number };
  /** Every line the commit wrote a movement for (a finished check only). */
  changes: CheckChange[];
};

/** An item offered by "Found something else here". */
export type FoundItem = {
  id: string;
  name: string;
  spec: string | null;
  kind: "part" | "tool";
  unit: string;
  code: string | null;
};
