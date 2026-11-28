import type { StockState } from "@/lib/stock-state";

/** What the scanner shows for an item: plain data, safe to send to the browser. */
export type ScanItem = {
  id: string;
  name: string;
  spec: string | null;
  /** With the name, spec and kind, decides whether the sheet shows the part's picture. */
  material: string | null;
  kind: "part" | "tool";
  unit: string;
  /** Total across every place. */
  quantity: number;
  min: number | null;
  state: StockState;
  /** The place holding the most; quick amounts and Take out act here. Null when the item has no place yet. */
  locationId: string | null;
  /** The canonical place, "Box 01 / B2" ("No place yet" when there is none). */
  location: string;
  /** How many further places hold some. */
  otherPlaces: number;
  photoSrc: string | null;
  /** Signed quick amounts. */
  amounts: number[];
  href: string;
};

export type ScanPlace = {
  id: string;
  name: string;
  /** Full path, "Office / Shelf A / Box 01". */
  path: string;
  code: string | null;
  href: string;
};

/** Where a stock check could be started for what was scanned. */
export type StartPlace = { code: string; name: string };

/** What a scan or typed code turned out to be. */
export type ScanLookup =
  | { kind: "item"; item: ScanItem }
  | { kind: "place"; place: ScanPlace }
  /** Not a Bindex label: the inventory searched for it. `items` is empty when nothing matched. */
  | { kind: "matches"; query: string; items: ScanItem[]; total: number }
  /** A Bindex label link whose code nothing carries. */
  | { kind: "unknown-label"; code: string }
  /** Count mode: the line of the open check to go to. */
  | { kind: "count-line"; href: string; label: string }
  /** Count mode: no open check covers it. */
  | {
      kind: "no-check";
      /** What was scanned, for the sentence. */
      subject: string;
      start: StartPlace | null;
    };

export type ScanMode = "look" | "take" | "count";

export type TakenOut = {
  item: ScanItem;
  /** The movement to undo. */
  movementId: number;
  removed: number;
  /** What is left at the place it came from. */
  left: number;
};

export type AdjustedItem = {
  item: ScanItem;
  movementId: number;
  delta: number;
  left: number;
};

/** What a code in a photo is called, for the list that asks which one to take. */
export type CodeName = {
  /** The text that was looked up. */
  text: string;
  /** The item's name and spec, or the place's name; null when nothing carries the code or several items do. */
  name: string | null;
  /** "item" or "place" when one thing carries it, "matches" when several items do, null when nothing does. */
  kind: "item" | "place" | "matches" | null;
  /** How many items or places carry the code: 0 when nothing does, 1 when one thing does, more for a barcode on several parts. */
  matches: number;
};
