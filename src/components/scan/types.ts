import type { LabelSize } from "@/lib/labels/sizes";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import type { StockState } from "@/lib/stock-state";

/** What the scanner shows for an item: plain data, safe to send to the browser. */
export type ScanItem = {
  id: string;
  name: string;
  spec: string | null;
  /** With the name, spec and kind, decides whether the sheet shows the part's picture. */
  material: string | null;
  /** The owner's chosen picture, or null: Bindex decides. */
  pictureChoice: PictureChoice | null;
  kind: "part" | "tool";
  unit: string;
  /** Total across every place. */
  quantity: number;
  /** The minimum in force: the item's own, or for a part with none the default minimum. */
  min: number | null;
  /** `min` is the default minimum: the low chip and the toast say "default". */
  minByDefault: boolean;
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
export type ScanLookup = ExistingScanLookup | PutScanLookup | TakeScanLookup;

/** The answers every mode gives. */
export type ExistingScanLookup =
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

/** The answers only Put away gives (design-spec amendment 45). */
export type PutScanLookup =
  | { kind: "put-item"; view: PutAwayView }
  /** Put away: several items to choose from. `carried`: they all carry the text; else they match it by words. */
  | {
      kind: "put-choose";
      text: string;
      carried: boolean;
      items: ScanItem[];
      total: number;
    }
  /**
   * Put away: a barcode nothing carries. `rememberable` is false for a bare text that reads as a Bindex code
   * (`unknown-label` without a label link): the sheet then offers its search only, and `inPhotos` and `mightBe`
   * are empty.
   */
  | {
      kind: "put-unknown";
      text: string;
      inPhotos: ScanItem[];
      mightBe: ScanItem[];
      rememberable: boolean;
    };

export type ScanMode = "look" | "take" | "count" | "put";

/** A place an Add can go to. */
export type PutPlace = {
  locationId: string;
  code: string | null;
  /** The place's own name, the last step of its path: "B2", "Bin 1", "Bag 2", "Shelf A". */
  name: string;
  /** The step above it, "Box 01"; null for a place at the top. */
  parent: string | null;
  /** The whole path: "Office / Shelf A / Box 01 / B2". */
  path: string;
  /** The last two steps: "Box 01 / B2". */
  short: string;
  /** How many of the item are there now; 0 for a place it does not live in yet. */
  quantity: number;
  /** /places/<code or id>. A compartment's address opens its box's map with it chosen. */
  href: string;
  /** "map" for a compartment, "page" for every other place. */
  link: "map" | "page";
  /** True when the item has no stock row there yet. */
  first: boolean;
  /** The place's kind ("compartment", "box", "bag", ...): in a bag the label line says "packets". */
  kind: string;
};

/** How the screen found the item. */
export type FoundBy =
  | { by: "label"; text: string }
  | { by: "barcode"; text: string }
  | { by: "store-code"; text: string }
  | { by: "name" };

export type PutLabel = {
  /** items.label_qty. */
  bagSize: number | null;
  /** `on` is written with formatLooseDate on the server. */
  lastSent: { on: string; how: "sent" | "browser" } | null;
  /** Labels of the item waiting in Labels: the copies of its failed and pending jobs. */
  waiting: number;
  print:
    | { kind: "printer"; size: LabelSize; printer: string }
    /** No printer: /labels/print?item=<code or id>&size=35x15 (the client adds &copies=). */
    | { kind: "browser"; href: string }
    /** No public address: nothing can print. */
    | { kind: "no-address" }
    /** The QR code cannot be made (previewFor's warnings): nothing can print. */
    | { kind: "unmakeable"; warnings: string[] };
  /** The setting labelSheetAfterPrint, one for the whole instance. */
  afterPrint: "close" | "stay";
};

export type PutAwayView = {
  item: ScanItem & { code: string | null; archived: boolean };
  foundBy: FoundBy | null;
  /** Every place it lives in that can take stock (not archived, not inside an archived place), most first, then by location id. */
  places: PutPlace[];
  /** Where an Add goes: the place asked for, else places[0], else null (no place yet). */
  target: PutPlace | null;
  /** Places it lives in that cannot take stock (archived), as short paths: named in "Also in", never chosen. */
  closed: string[];
  /** The amount the stepper starts at, its step, and why. */
  start: { amount: number; step: number; from: "pack" | "bag" | "one" };
  label: PutLabel;
};

/** A place Take out can take from: a place that holds some of the part, with whether it can still be used. */
export type TakeFrom = PutPlace & {
  /** The place is archived or inside an archived place: nothing can be taken out of it. */
  archived: boolean;
};

/** What the Take out sheet shows for one item. */
export type TakeOutView = {
  item: ScanItem & { archived: boolean };
  /**
   * Where the pieces come from: the place asked for, else the place holding the most (ties: the lowest
   * location id), as a take always chose; null when the item has no place yet. Its quantity is 0 for a
   * place that holds none.
   */
  from: TakeFrom | null;
  /** Every place that holds some (quantity above 0), most first, ties to the lowest location id: the choice of place. */
  places: TakeFrom[];
};

/** The answer to one press of Take out. */
export type TakeOutDone = {
  /** The part after the take: the pop-up's "<n> left." and its low sentence. */
  item: ScanItem;
  /** The movement the pop-up's Undo undoes. */
  movementId: number;
  removed: number;
  /** What is left at the place it came from. */
  left: number;
};

/** The answer only Take out gives. */
export type TakeScanLookup = { kind: "take-item"; view: TakeOutView };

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

/** The answer to one press of Add in Put away. */
export type PutAdded = {
  /** The sheet as it is after the Add: the quantities there and everywhere are the new ones. */
  view: PutAwayView;
  /** The movement to undo. */
  movementId: number;
  added: number;
  /** How many of the item are at that place now. */
  there: number;
  /** The place, "Box 01 / B2". */
  place: string;
};

/** A barcode paired with an item by a press. `added` is false when the item already carried it, so there is nothing to undo. */
export type Paired = {
  view: PutAwayView;
  remembered: { id: string; text: string; added: boolean };
};

/** What scanning a Bindex label while Bindex waits for an item's label came to. */
export type PairedByLabel =
  | ({ kind: "paired" } & Paired)
  /** A place's label: the items kept there, for the owner to choose from. Nothing is remembered. */
  | {
      kind: "choose";
      place: { name: string; short: string };
      items: ScanItem[];
    }
  | { kind: "empty-place"; place: { short: string } }
  | { kind: "unknown-label"; code: string }
  | { kind: "not-a-label" };
