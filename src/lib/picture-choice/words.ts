import { KIND_IDS, KIND_LABELS, type KindId } from "@/lib/part-kind/kinds";
import {
  isBtDiameter,
  type PartMaterial,
  type PictureDrawing,
  type PictureType,
} from "@/lib/part-picture";

/**
 * The words of the Picture field and the Choose picture sheet (design-spec
 * amendment 48, section 4 of the contract). Every sentence is written once,
 * here, and the forms show it unchanged. Numbers are plain: a point and no
 * trailing zeros. No string says "icon" or "image". Pure; browser-safe.
 */

// --- The fourteen pictures, named ---------------------------------------------

/** The kinds that have pictures, and which pictures, in the list's order. */
const PICTURE_TYPES_OF_KIND: Partial<Record<KindId, readonly PictureType[]>> = {
  "machine-screw": ["shcs", "bhcs", "fhcs"],
  nut: ["nut", "nylocnut", "squarenut"],
  washer: ["washer", "washerdim"],
  insert: ["insert"],
  "self-tapping-screw": ["btbhcs", "btshcs"],
  "dowel-pin": ["dowel"],
  magnet: ["magnet"],
  "spring-plunger": ["plunger"],
};

export type TypeGroup = {
  kind: KindId;
  /** The category name the app already shows (`KIND_LABELS`). */
  heading: string;
  types: readonly PictureType[];
};

/** The groups of the Choose picture list, in the order of `KIND_IDS`, kinds with no picture left out. */
export const TYPE_GROUPS: readonly TypeGroup[] = KIND_IDS.flatMap((kind) => {
  const types = PICTURE_TYPES_OF_KIND[kind];
  return types ? [{ kind, heading: KIND_LABELS[kind], types }] : [];
});

/** A row's name. */
export const TYPE_NAMES: Readonly<Record<PictureType, string>> = {
  shcs: "Socket head cap screw",
  bhcs: "Button head cap screw",
  fhcs: "Countersunk cap screw",
  nut: "Hex nut",
  nylocnut: "Nylon-insert lock nut",
  squarenut: "Square nut",
  washer: "Plain washer",
  washerdim: "Flat washer, sized by outside diameter and thickness",
  insert: "Heat-set insert",
  btbhcs: "Self-tapping screw, button head",
  btshcs: "Self-tapping screw, socket cap head",
  dowel: "Dowel pin",
  magnet: "Round magnet",
  plunger: "Smooth ball spring plunger",
};

/** A row's second line: the sizes the picture takes. */
export const TYPE_FIELDS: Readonly<Record<PictureType, string>> = {
  shcs: "Thread and length",
  bhcs: "Thread and length",
  fhcs: "Thread and length",
  nut: "Thread",
  nylocnut: "Thread, M3 to M10",
  squarenut: "Thread",
  washer: "Thread",
  washerdim: "Thread, outside diameter and thickness",
  insert: "Thread, outside diameter and length",
  btbhcs: "BT size and length",
  btshcs: "BT size and length",
  dowel: "Diameter and length",
  magnet: "Diameter and thickness",
  plunger: "2×3, 3×4, 4×5 or 5×6 mm",
};

/** What the part is, in a sentence ("the size of a heat-set insert"). */
export const TYPE_NOUN: Readonly<Record<PictureType, string>> = {
  shcs: "socket head cap screw",
  bhcs: "button head cap screw",
  fhcs: "countersunk cap screw",
  nut: "hex nut",
  nylocnut: "nylon-insert lock nut",
  squarenut: "square nut",
  washer: "plain washer",
  washerdim: "flat washer",
  insert: "heat-set insert",
  btbhcs: "self-tapping screw",
  btshcs: "self-tapping screw",
  dowel: "dowel pin",
  magnet: "round magnet",
  plunger: "smooth ball spring plunger",
};

/** The sizes a spec may state for each picture: `hint` in the reason, `short` in "like …". */
export const SPEC_HINT: Readonly<
  Record<PictureType, { hint: string; short: string }>
> = {
  shcs: { hint: "M3×12 (thread × length)", short: "M3×12" },
  bhcs: { hint: "M3×12 (thread × length)", short: "M3×12" },
  fhcs: { hint: "M3×12 (thread × length)", short: "M3×12" },
  nut: { hint: "M3", short: "M3" },
  washer: { hint: "M3", short: "M3" },
  squarenut: { hint: "M3", short: "M3" },
  nylocnut: { hint: "M3, from M3 to M10", short: "M3" },
  insert: {
    hint: "M3×5×4 (thread × outside diameter × length) or M3",
    short: "M3×5×4",
  },
  washerdim: {
    hint: "M3×6×0.5 (thread × outside diameter × thickness)",
    short: "M3×6×0.5",
  },
  dowel: { hint: "3×16 (diameter × length)", short: "3×16" },
  magnet: { hint: "10×3 (diameter × thickness)", short: "10×3" },
  plunger: { hint: "3×4, one of 2×3, 3×4, 4×5 and 5×6", short: "3×4" },
  btbhcs: { hint: "BT3×8 (BT2, BT2.5 or BT3 × length)", short: "BT3×8" },
  btshcs: { hint: "BT3×8 (BT2, BT2.5 or BT3 × length)", short: "BT3×8" },
};

/** The 40 px picture of each row: valid for `checkPictureChoice`, all steel. */
export const SAMPLE_DRAWINGS: Readonly<Record<PictureType, PictureDrawing>> = {
  shcs: {
    type: "shcs",
    thread: "M3",
    length: 12,
    outerDiameter: null,
    material: "steel",
  },
  bhcs: {
    type: "bhcs",
    thread: "M3",
    length: 12,
    outerDiameter: null,
    material: "steel",
  },
  fhcs: {
    type: "fhcs",
    thread: "M3",
    length: 12,
    outerDiameter: null,
    material: "steel",
  },
  nut: {
    type: "nut",
    thread: "M3",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
  nylocnut: {
    type: "nylocnut",
    thread: "M3",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
  squarenut: {
    type: "squarenut",
    thread: "M3",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
  washer: {
    type: "washer",
    thread: "M3",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
  washerdim: {
    type: "washerdim",
    thread: "M3",
    length: 0.5,
    outerDiameter: 7,
    material: "steel",
  },
  insert: {
    type: "insert",
    thread: "M3",
    length: 5,
    outerDiameter: 4.6,
    material: "steel",
  },
  btbhcs: {
    type: "btbhcs",
    thread: null,
    length: 8,
    outerDiameter: 3,
    material: "steel",
  },
  btshcs: {
    type: "btshcs",
    thread: null,
    length: 8,
    outerDiameter: 3,
    material: "steel",
  },
  dowel: {
    type: "dowel",
    thread: null,
    length: 16,
    outerDiameter: 3,
    material: "steel",
  },
  magnet: {
    type: "magnet",
    thread: null,
    length: 3,
    outerDiameter: 10,
    material: "steel",
  },
  plunger: {
    type: "plunger",
    thread: null,
    length: 4,
    outerDiameter: 3,
    material: "steel",
  },
};

// --- A drawing in words --------------------------------------------------------

/** A number as the screens write it: a point, no trailing zeros. */
function plain(value: number): string {
  return String(value);
}

/**
 * What a drawing is, for "Drawn as: …", "Chosen: …" and "Bindex would draw a
 * …": the noun with its head, the sizes, the finish. Every phrase begins with
 * a consonant, so "a" is always the article.
 */
export function describeDrawing(drawing: PictureDrawing): string {
  const noun = TYPE_NOUN[drawing.type];
  let words: string;
  switch (drawing.type) {
    case "shcs":
    case "bhcs":
    case "fhcs":
      words = `${noun}, ${drawing.thread}, ${plain(drawing.length ?? 0)} mm long`;
      break;
    case "nut":
    case "washer":
    case "squarenut":
    case "nylocnut":
      words = `${noun}, ${drawing.thread}`;
      break;
    case "insert":
      words = `${noun}, ${drawing.thread}, ${plain(drawing.outerDiameter ?? 0)} mm across, ${plain(drawing.length ?? 0)} mm long`;
      break;
    case "washerdim":
      words = `${noun}, ${drawing.thread}, ${plain(drawing.outerDiameter)} mm across, ${plain(drawing.length)} mm thick`;
      break;
    case "dowel":
      words = `${noun}, ${plain(drawing.outerDiameter)} mm across, ${plain(drawing.length)} mm long`;
      break;
    case "magnet":
      words = `${noun}, ${plain(drawing.outerDiameter)} mm across, ${plain(drawing.length)} mm thick`;
      break;
    case "plunger":
      words = `${noun}, ${plain(drawing.outerDiameter)} mm across, ${plain(drawing.length)} mm long`;
      break;
    case "btbhcs":
    case "btshcs": {
      const head =
        drawing.type === "btbhcs" ? "button head" : "socket cap head";
      const size = isBtDiameter(drawing.outerDiameter)
        ? `BT${drawing.outerDiameter}`
        : `BT${plain(drawing.outerDiameter)}`;
      words = `${noun}, ${head}, ${size}, ${plain(drawing.length)} mm long`;
      break;
    }
  }
  return `${words}, ${drawing.material}`;
}

// --- The Picture field (M36, and M3's "2 · Check details") --------------------

export const FIELD_LABEL = "Picture";
export const NO_PICTURE_YET = "No picture yet.";
export const NO_PICTURE_YET_CAPTION =
  "Type the name and spec, and the picture Bindex draws shows here.";
export const drawnAs = (desc: string) => `Drawn as: ${desc}.`;
export const BINDEX_DECIDES_CAPTION =
  "Bindex decides it from the name, spec and material.";
export const NO_PICTURE = "No picture.";
export const specCaption = (type: PictureType) =>
  `Bindex cannot read this spec as the size of a ${TYPE_NOUN[type]}. It reads sizes like ${SPEC_HINT[type].hint}.`;
export const noSpecCaption = (type: PictureType) =>
  `Add its size in Spec, like ${SPEC_HINT[type].short}.`;
export const METAL_CAPTION =
  "Name its metal in Material, like Stainless steel.";
export const NEODYMIUM_CAPTION = "Write Neodymium in Material.";
export const materialCaption = (material: string) =>
  `Bindex does not draw this part in ${material.trim()}.`;
export const NAME_CAPTION =
  "Bindex does not recognise this name as a part it draws.";
export const DID_YOU_MEAN = "Did you mean:";
export const specWas = (before: string) => `Spec was ${before}.`;
export const UNDO = "Undo";
export const chosenLine = (desc: string) => `Chosen: ${desc}.`;
export const CHOSEN_CAPTION =
  "Your choice. It stays when the name or spec changes.";
export const NONE_CHOSEN_LINE = "No picture: your choice.";
export const wouldDraw = (desc: string) => `Bindex would draw a ${desc}.`;
export const WOULD_NOT_DRAW = "Bindex would not draw one either.";
export const CHOOSE_PICTURE = "Choose picture";
export const SHOW_NO_PICTURE = "Show no picture";
export const LET_BINDEX_DECIDE = "Let Bindex decide";
export const PICTURE_REFUSED = "That picture cannot be drawn. Choose it again.";

// --- Choose picture (M37, D12) -------------------------------------------------

export const SHEET_TITLE = CHOOSE_PICTURE;
/** The sheet's description; the third sentence only when a row is marked "nearest". */
export function sheetDescription(
  name: string,
  nearest: PictureType | null,
): string {
  const trimmed = name.trim();
  const what = trimmed === "" ? "this part" : trimmed;
  const base = `Pick what ${what} looks like. Bindex draws it with the sizes you give.`;
  return nearest
    ? `${base} Nearest to the name: ${TYPE_NAMES[nearest]}.`
    : base;
}
export const SHEET_STEP_TWO_DESCRIPTION =
  "Its sizes and finish. The picture follows as you change them.";
export const ALL_PICTURES = "All pictures";
export const previewLine = drawnAs;

/**
 * The sentence as it is drawn on a screen: a number stays with its unit ("4 mm"
 * never breaks after the 4). The words themselves keep plain spaces, so the
 * spoken label, the manual and the tests read the same; only what is drawn
 * joins them with a no-break space.
 */
export const unitsTogether = (text: string): string =>
  text.replace(/(\d) mm\b/g, "$1\u00a0mm");
export const PREVIEW_INVALID = "Fix the size above to see the picture.";
export const USE_THIS_PICTURE = "Use this picture";
export const SHOWN_NOW = "shown now";
export const NEAREST_TO_NAME = "nearest to the name";

export const LABEL_THREAD = "Thread";
export const LABEL_LENGTH = "Length (mm)";
export const LABEL_OUTSIDE_DIAMETER = "Outside diameter (mm)";
export const LABEL_THICKNESS = "Thickness (mm)";
export const LABEL_DIAMETER_NUMBER = "Diameter (mm)";
export const LABEL_DIAMETER_LIST = "Diameter";
export const LABEL_SIZE = "Size";
export const LABEL_FINISH = "Finish";

export const FINISH_NAMES: Readonly<Record<PartMaterial, string>> = {
  steel: "Steel",
  black: "Black",
  brass: "Brass",
};

export const helpLength = (min: number, max: number) =>
  `From ${plain(min)} to ${plain(max)} mm, drawn to the nearest 0.5 mm.`;
export const helpOutsideDiameter = (min: number, max: number, thread: string) =>
  `From ${plain(min)} to ${plain(max)} mm for ${thread}, drawn to the nearest 0.1 mm.`;
export const helpMagnet = (min: number, max: number) =>
  `From ${plain(min)} to ${plain(max)} mm, drawn to the nearest 0.1 mm.`;
export const HELP_PLUNGER = "Body diameter × length.";
export const HELP_NYLOC = "Drawn from M3 to M10.";
export const FINISH_FIXED =
  "Finish: steel, the only finish this picture is drawn in.";
export const numberError = (min: number, max: number) =>
  `Enter a number from ${plain(min)} to ${plain(max)}.`;
/** A list that holds nothing it offers: not reachable from the sheet's own controls. */
export const LIST_ERROR = "Choose one from the list.";
