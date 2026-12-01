import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { barcodeKey } from "@/lib/barcode";
import { canonicalProductCode, extractProductCode } from "@/lib/product-code";
import { formatSpec, normaliseSpec } from "@/lib/spec";
import { items, stock, supplierLinks } from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { validationFromZod } from "@/server/errors";
import { itemsCarryingKey } from "./barcodes";
import {
  getItemSummaries,
  type ItemSummary,
  type MatchKind,
  resolveItemId,
  searchItems,
  singularForms,
} from "./items";
import { locationInfo } from "./stock";
import { canonicalCodeSql } from "./store/code-sql";

/**
 * Bill-of-materials check: "do I have what this list needs?". Each line is
 * resolved to one item, in this order:
 *
 *   1. `itemId` (a UUID or a short code; one that matches nothing is skipped),
 *      or a `query` that is nothing but an item's short code (R23)
 *   2. `productCode` (exact, case-insensitive), or a product code found inside
 *      the line's `query` text
 *   3. an exact normalised spec, when the query holds a spec-looking token:
 *      "M3 x 5 x 4", or an imperial thread designation such as "#6-32 x 1/2"
 *      or "1/4-20" (one token, never read number by number); other words in
 *      the query decide among the items with that spec. When only one item
 *      has the spec but the words do not fit it, the line is ambiguous with
 *      that one item as the candidate. When no item has the spec the line is
 *      missing, with the nearest items as candidates
 *   4. full-text, then trigram, search on the query, together with the items
 *      that carry its sizes. The item is taken only when one item fits, and
 *      otherwise the line is ambiguous
 *
 * One principle decides every doubtful case: when the check is not sure, the
 * answer is "ambiguous" or "missing" with candidates, never "ok" or "short".
 * A line resolves (is "ok" or "short") when it names an item by itemId or
 * productCode, or from its query when the item passes all of these:
 *
 *   - Sizes are hard evidence: it carries every size the query names, by a
 *     whole token of its name, spec, material, tags or product codes ("M3x8
 *     socket cap screw" is never the M3x23 one). A count written in the line
 *     ("x4", "(10)", "qty 4", "4 off") is not a size, but when it is unclear
 *     whether a number is a count or a size it is a size: a "x N" after a
 *     number with a unit or an inch mark ("8mm x 3") is the group 8 x 3 mm,
 *     while a "x N" after a word ("M3 washers x 4") is a count.
 *     Typographic marks are the plain ones: curly quotes, the double prime
 *     and two apostrophes are the inch mark, and x, X, × and * between
 *     numbers are one sign (see `prepareQuery`).
 *   - Words are strict: every describing word of the query (every token that
 *     is not a size, a count, a unit or a neutral word, however short) is a
 *     whole word of its name, material, category, brand or tags or a
 *     letter-only token of its spec. Singular and plural are one word, so are
 *     "heatset", "heat-set" and "heat set"; a substring or a misspelt word is
 *     not a fit. So "M3 hex lock nut" and "M3 T-nut" are not the plain M3 hex
 *     nut, and "608-ZZ bearing" is not the 608-2RS one.
 *   - Dimensions joined by x form a group ("6×3 mm", "M3×5×4", "1/4-20×1");
 *     the first is the part's size, the later ones a thickness or a length. A
 *     line whose sizes hit the item only on later dimensions ("3mm magnet" and
 *     the 6×3 mm magnet) is ambiguous with reason `other_dimension`. A unit
 *     after the group belongs to every dimension of it, and in a metric
 *     thread group the later ones are millimetres.
 *   - "#6" is a numbered gauge, carried by "#6-32" and "6-32" and never by a
 *     bare 6; the nominal size of a fractional designation ("1/4" of
 *     "1/4-20") is its first dimension.
 *   - A number that opens the line in front of a word ("12 point socket") may be
 *     a count or a size of the part: the item decides by the numbers it writes
 *     before that word (see `ruledOutByCount`, R14). A group whose dimensions
 *     have different units ("50 mm × 25 m"), a range with a unit ("12-22 mm"),
 *     a bare fraction (inches), and a name that starts with X ("XT60") are
 *     read as the documents say (R15 to R22).
 *
 * A line that says less than the item ("M3 nut" for the only M3 nut, "magnet"
 * for the only magnet) resolves to it, and the answer names the item.
 * See `prepareQuery`, `querySizes`, `itemSizes` and `fitWords`.
 *
 * Every ambiguous or missing line says why in `reason`.
 *
 * Lines that resolve to the same item are checked together: their needs are
 * added up and compared with the stock once.
 */

export const MAX_LINES = 100;

export const availabilityInputSchema = z.object({
  lines: z
    .array(
      z
        .object({
          // An item id (UUID) or the short code printed on its label.
          itemId: z.string().trim().min(1).max(100).optional(),
          productCode: z.string().trim().min(1).max(100).optional(),
          query: z.string().trim().min(1).max(500).optional(),
          quantity: z.number().int().min(1).max(1_000_000_000),
          note: z.string().max(500).optional(),
        })
        .refine((line) => line.itemId || line.productCode || line.query, {
          message: "each line needs an itemId, a productCode or a query",
        }),
    )
    .min(1, "lines must not be empty")
    .max(MAX_LINES, `at most ${MAX_LINES} lines`),
});
export type AvailabilityInput = z.input<typeof availabilityInputSchema>;

export type AvailabilityStatus = "ok" | "short" | "missing" | "ambiguous";

export type AvailabilityCandidate = {
  itemId: string;
  code: string | null;
  name: string;
  spec: string | null;
  quantity: number;
  path: string | null;
};

/**
 * Why a line is "ambiguous" or "missing".
 *
 * Ambiguous: `several_matches` (more than one item fits equally),
 * `different_description` (the item has the size or spec but a word of the
 * line is not a word of it), `other_dimension` (the line names a size the item
 * has only as a later dimension of its spec, in `size`: "3mm magnet" and the
 * "6×3 mm" magnet; a count that opens the line and is a later dimension of the
 * one item it fits is the same), `size_not_carried` (the item lacks another
 * size the line names, in `size`; also the number that opens the line when it
 * belongs to a word of every item that fits, "12 point" for "12 point socket").
 *
 * Missing: `size_not_found` (no item has the size in `size`),
 * `nothing_matches` (no item fits the words), `unknown_item_id` (the itemId
 * given matches no item), `unknown_product_code`.
 */
export const REASON_KINDS = [
  "several_matches",
  "different_description",
  "other_dimension",
  "size_not_carried",
  "size_not_found",
  "nothing_matches",
  "unknown_item_id",
  "unknown_product_code",
] as const;
export type ReasonKind = (typeof REASON_KINDS)[number];
export type LineReason = {
  kind: ReasonKind;
  /** The size the reason is about, as the line wrote it (the normalised form for size_not_found from a spec token, "M3×8" for "M3x8"); only for the size reasons. */
  size: string | null;
};

export type AvailabilityLine = {
  /** Position in the request. */
  index: number;
  query: string | null;
  productCode: string | null;
  /** The itemId the request gave, whether or not it matched an item. */
  requestedItemId: string | null;
  note: string | null;
  status: AvailabilityStatus;
  itemId: string | null;
  code: string | null;
  name: string | null;
  spec: string | null;
  /** Total on hand across every location (0 unless the line resolved). */
  have: number;
  /** What this line asks for. */
  need: number;
  /**
   * What every line that resolved to the same item asks for together (equal to
   * `need` when no other line does). A line is "short" when this exceeds
   * `have`, so two lines of 60 against 100 on hand are both short.
   */
  totalNeed: number;
  locations: { path: string; code: string | null; quantity: number }[];
  /**
   * Up to 3. On an ambiguous line these are possible matches. On a missing
   * line they are the nearest items the text search finds and are NOT
   * matches (no item has the size the query names): "no M3x8, but there is an
   * M3x23". Empty otherwise.
   */
  candidates: AvailabilityCandidate[];
  /** Why the line is ambiguous or missing; null on an ok or short line. */
  reason: LineReason | null;
  /**
   * Only on a short line whose item has a supplier link. `packsToBuy` covers
   * the combined shortfall of every line for the item:
   * ceil((totalNeed - have) / packQty), null without a pack size.
   */
  reorder: {
    url: string;
    productCode: string | null;
    packQty: number | null;
    packsToBuy: number | null;
  } | null;
};

export type AvailabilityResult = {
  lines: AvailabilityLine[];
  summary: Record<AvailabilityStatus, number> & { total: number };
};

type Resolution =
  | { kind: "item"; itemId: string }
  | { kind: "ambiguous"; candidates: ItemSummary[]; reason: LineReason }
  | { kind: "missing"; candidates: ItemSummary[]; reason: LineReason };

const ambiguous = (
  candidates: ItemSummary[],
  kind: ReasonKind,
  size: string | null = null,
): Resolution => ({
  kind: "ambiguous",
  candidates: candidates.slice(0, 3),
  reason: { kind, size },
});

const missing = (
  candidates: ItemSummary[],
  kind: ReasonKind,
  size: string | null = null,
): Resolution => ({
  kind: "missing",
  candidates: candidates.slice(0, 3),
  reason: { kind, size },
});

// --- Units -----------------------------------------------------------------------------

/** The length units: never describing words, wherever they stand. */
const LENGTH_UNITS = [
  "mm",
  "cm",
  "m",
  "inches",
  "inch",
  "in",
  "ft",
  "feet",
  "foot",
];
/** The other units a number may carry (R10); a spelling of one unit is one unit (see `unitKey`). */
const OTHER_UNITS = [
  "kv",
  "mv",
  "v",
  "ma",
  "mah",
  "ah",
  "a",
  "kw",
  "mw",
  "w",
  "uf",
  "µf",
  "μf",
  "nf",
  "pf",
  "f",
  "kω",
  "mω",
  "ω",
  "ohms",
  "ohm",
  "k",
  "awg",
  "ga",
  "gauge",
  "deg",
  "degrees",
  "degree",
  "hz",
  "khz",
  "mhz",
  "kg",
  "mg",
  "g",
  "ml",
  "l",
  "rpm",
  "psi",
  "bar",
  "yd",
  "oz",
  "lbs",
  "lb",
  "nm",
  "teeth",
  // Measures that a number names as a size of the part (R10): a sanding disc
  // "60 grit", an epoxy "5 min", a paint "10 litre", an SD card "16 GB".
  "grit",
  "mins",
  "minutes",
  "minute",
  "min",
  "hrs",
  "hours",
  "hour",
  "hr",
  "litres",
  "litre",
  "liters",
  "liter",
  "ghz",
  "gb",
  "mb",
  "tb",
  "gallons",
  "gallon",
  "gal",
  "tpi",
  // Spellings of V, A and W that a number takes as often as the letter:
  // without them "24 VDC fan" opens with the count 24 and the word "vdc",
  // which the "12 VDC" fan holds. AC stays its own unit.
  "vdc",
  "vac",
  "volts",
  "volt",
  "amps",
  "amp",
  "watts",
  "watt",
];
/** Every unit, longest first, as an alternation. */
const UNIT_SOURCE = [...LENGTH_UNITS, ...OTHER_UNITS]
  .sort((a, b) => b.length - a.length)
  .join("|");
const UNIT_WORDS = new Set(LENGTH_UNITS);
const ANY_UNIT = new RegExp(`^(?:${UNIT_SOURCE})$`, "iu");
/** A word that is a unit (not yet whether a number holds it: see `isBoundUnit`). */
const isUnit = (word: string) => ANY_UNIT.test(word);

/**
 * A range with a unit (R16): two plain numbers in ascending order joined by a
 * hyphen or an en dash, with at most one space on each side of the dash and a
 * unit straight after the second ("12-22 mm", "1.5-13mm", "6-12 V"). It is one
 * size ("12-22mm"); an item that has it also carries each end with the unit.
 */
const RANGE = new RegExp(
  String.raw`(?<![\p{L}\p{N}.#/-])(\d+(?:\.\d+)?) ?[-–] ?(\d+(?:\.\d+)?) ?(${UNIT_SOURCE})(?![\p{L}\p{N}])`,
  "giu",
);
const isAscending = (a: string, b: string) => Number(a) < Number(b);

/**
 * One key per unit: "in", "inch" and "inches" are one unit, so are "ft",
 * "feet" and "foot", "uF", "µF" and "μF", "ohm", "ohms" and "Ω", "deg",
 * "degree" and "degrees", "lb" and "lbs", "ga" and "gauge".
 */
function unitKey(unit: string): string {
  const u = unit.toLowerCase();
  if (u.startsWith("in")) return "in";
  if (/^f(?:t|eet|oot)$/.test(u)) return "ft";
  if (u === "µf" || u === "μf") return "uf";
  if (u === "ohms" || u === "ω") return "ohm";
  if (u === "degree" || u === "degrees") return "deg";
  if (u === "lbs") return "lb";
  if (u === "gauge") return "ga";
  if (u === "vdc" || u === "volt" || u === "volts") return "v";
  if (u === "amp" || u === "amps") return "a";
  if (u === "watt" || u === "watts") return "w";
  if (/^min(?:s|ute|utes)?$/.test(u)) return "min";
  if (/^(?:hr|hrs|hour|hours)$/.test(u)) return "hr";
  if (/^lit(?:re|res|er|ers)$/.test(u)) return "l";
  if (u === "gallon" || u === "gallons") return "gal";
  return u;
}

/**
 * A unit belongs to the number in front of it: the token before it is a bare
 * number ("12 V", "0.1 A"). A unit anywhere else is an ordinary word ("USB A
 * cable", "K-type thermocouple", "G clamp").
 */
const isBoundUnit = (tokens: string[], i: number) =>
  isUnit(tokens[i] ?? "") && /^\d+$/.test(tokens[i - 1] ?? "");

/**
 * "90°" and "90 °" are "90deg". A unit that opens a hyphenated word after a
 * number is no unit but the start of that word: "2020 V-slot", "625 V-groove",
 * "2020 L-shape", "5x20 in-line" read "Vslot", "Vgroove", "Lshape", "inline"
 * (one word, as "V-slot" is everywhere), not 2020 volts or 5x20 inches.
 */
const degreeSign = (text: string) =>
  text
    .replace(/(?<=\d)\s*°(?![\p{L}])/gu, "deg")
    .replace(UNIT_OPENS_WORD, "$1")
    .replace(IN_LINE, "inline");
/** "in-line", "in line" and "inline" are one word where the "in" does not follow a number (R18). */
const IN_LINE = /(?<![\p{L}\p{N}])(?<!\d[\s-]*)in[\s-]*line(?![\p{L}\p{N}])/giu;
// The one-letter units and "in" only: "5 mm-thick" keeps its unit.
const UNIT_OPENS_WORD = /(?<=\d[\s-])([avwfkgl]|in)-(?=\p{L})/giu;

// --- Reading a query -----------------------------------------------------------------

/**
 * An x is a multiplication or count sign when it stands alone or sits between
 * numbers ("2 x M3", "6 x 3", "4x M3 washer", "x4"). An X glued to the front
 * of a name of letters and digits is a letter of that name (R17): "XT60",
 * "XT30", "X1C", "X5SA". It is a sign when it follows a digit directly
 * ("4xM3") and when only digits (or digits and a unit or a count word) follow
 * it ("x4", "x3mm", "x4pcs").
 */
const NAME_AFTER_X = String.raw`(?:\p{L}+\p{N}|\p{N}+(?:\.\p{N}+)?(?!(?:${UNIT_SOURCE}|pcs?|pieces?|off|ea|each)(?![\p{L}\p{N}]))\p{L})`;
/**
 * A letter x (either case, when the pattern is case-insensitive) that is a
 * sign. One glued to letters or to a hyphen and a word is a letter of that
 * word ("2 XLR cables", "2 XH connectors", "2 X-axis belts").
 */
const X_SIGN = String.raw`(?:(?<=\p{N})x|x(?!${NAME_AFTER_X}|-?\p{L}))`;
/** The multiplication signs: x as above, × and *. */
const TIMES = `(?:[×*]|${X_SIGN})`;

/**
 * "M3 x 5 x 4", "M3×5×4", "6x2.5", "6 x 3 mm": letters and digits joined by
 * multiplication signs, with a unit word after them when there is one.
 */
const SPEC_TOKEN = new RegExp(
  String.raw`(?<![\p{L}\p{N}#/.])[A-Za-z]{0,4}\d+(?:\.\d+)?(?:\s*${TIMES}\s*\d+(?:\.\d+)?)+(?:\s*(?:mm|cm|inches|inch|in|m|ft|feet|foot|"|″|')(?![\p{L}\p{N}]))?`,
  "iu",
);

/**
 * A unit straight after a number, which makes the two numbers before it a
 * range ("12-22 mm", "6-12 V": R16) and not a designation.
 */
const RANGE_UNIT_AFTER = String.raw`\s?(?:${UNIT_SOURCE})(?![\p{L}\p{N}])`;

/**
 * An imperial thread designation: "#6-32", "1/4-20", "6-32", each with an
 * optional "x length" that may itself be a fraction ("#6-32 x 1/2", "1/4-20x1",
 * "1/4-20 x 1-1/2 in"). A length may be followed by more dimensions, with
 * or without a unit or an inch mark on it ("3/8-16 x 2\" x 2": R21, R7).
 * Group 1 is the thread, group 2 the length, group 3 its unit, group 4 the
 * further dimensions. A letter, digit, dot, "#", "/" or "-" in front rules it
 * out ("M3-0.5", "608-2RS", "AB-12-34" are not designations), and so does a
 * unit after a plain "12-22" ("12-22 mm" is a range).
 */
const IMPERIAL_SOURCE = String.raw`(?<![\p{L}\p{N}.#/-])((?:#\d{1,2}|\d{1,2}\/\d{1,2})-\d{1,2}|\d{1,2}-\d{2}(?!${RANGE_UNIT_AFTER}))(?:\s*${TIMES}\s*(\d+-\d+\/\d+|\d+(?:\.\d+)?(?:\/\d+)?)(?:\s*(inches|inch|in|"|mm|cm|m|feet|foot|ft|')(?![\p{L}\p{N}]))?((?:\s*${TIMES}\s*\d+(?:\.\d+)?(?:\/\d+)?)*))?(?![\p{L}\p{N}]|\.\d|\/\d)`;
const imperialPattern = () => new RegExp(IMPERIAL_SOURCE, "giu");

/** A trailing unit on a normalised spec ("6x3mm"). A line's unit must be the item's; a spec without a unit is in millimetres. */
const SPEC_UNIT_SQL = `([0-9])(mm|cm|inches|inch|in|m|ft|feet|foot|"|″|')$`;
const SPEC_UNIT = /(\d)(?:mm|cm|inches|inch|in|m|ft|feet|foot|"|″|')$/;

/**
 * A letter or two that stand alone before a number are one token with it: "M 3"
 * is "M3", "T 10" is "T10". Not the suffix of a number ("20T 5mm" is "20-T
 * 5mm", see `splitSuffixes`), and not the PH of a JST connector ("JST PH 2
 * pin" is no Phillips PH2).
 */
const THREAD_PREFIX =
  /(?<![\p{L}\p{N}]|\d-|jst[\s-]?)(m|t|h|ph|pz|tx|st|sw)[ \t]+(?=\d)/giu;

/**
 * The one letter and hyphen in front of a shop's product code ("B-AB012"). It
 * is dropped only when the rest is a product code some item has, so the "T" of
 * "T-nut-M6" stays a word.
 */
const CODE_PREFIX =
  /(?<![\p{L}\p{N}])[A-Za-z]-([A-Za-z]{2,3}-?[A-Za-z0-9]*\d)(?![\p{L}\p{N}-])/gu;

const SIZE_UNIT = `mm|cm|m|inches|inch|in|ft|feet|foot|"|'`;
const DIM = String.raw`\d+(?:\.\d+)?(?:\/\d+)?`;

/**
 * A unit on an inner dimension ("8mm x 300mm", "6mmx3mm") is dropped: "8 x
 * 300mm". Only when the next dimension has the same unit (see `dropInnerUnits`):
 * "8mm x 3in" is two units, and neither is dropped.
 */
const INNER_UNIT = new RegExp(
  String.raw`(\d)\s*(${SIZE_UNIT})(?=\s*${TIMES}\s*\d+(?:\.\d+)?\s*(?:${SIZE_UNIT})(?![\p{L}\p{N}]))`,
  "giu",
);
const INNER_UNIT_NEXT = new RegExp(
  String.raw`^\s*${TIMES}\s*\d+(?:\.\d+)?\s*(${SIZE_UNIT})`,
  "iu",
);

const unitOfText = (unit: string) => {
  const u = unit.toLowerCase();
  return u === '"' ? "in" : u === "'" ? "ft" : unitKey(u);
};

/** "8mm x 300mm" is "8 x 300mm"; "8mm x 3in" is left alone. */
function dropInnerUnits(text: string): string {
  return text.replace(
    INNER_UNIT,
    (all: string, digit: string, unit: string, offset: number) => {
      const next = INNER_UNIT_NEXT.exec(text.slice(offset + all.length));
      return next && unitOfText(next[1] ?? "") === unitOfText(unit)
        ? digit
        : all;
    },
  );
}

/**
 * "8mm x 3", "8 mm × 3", "6mm x3", "1/4\" x 2", "8-inch x 3", "1/4 in x 2": a
 * number with a unit (or an inch mark) followed by "x N" is a group of
 * dimensions, not a count, and the unit belongs to every dimension of it. The
 * line is read as the plain group "8 x 3 mm". Not when the next dimension has a
 * unit of its own ("8mm x 3in", "8mm x 300mm": `dropInnerUnits`). A word after
 * N stays a word ("8mm x 3 pcs" is the group 8 x 3 mm and the word "pcs"):
 * when it is unclear whether a number is a count or a size, it is a size.
 */
const UNIT_THEN_TIMES = new RegExp(
  String.raw`(?<![\p{L}\p{N}.#/-])(?<!\d-\d{1,2}\s*${TIMES}\s*)(${DIM})\s*-?\s*(${SIZE_UNIT})\.?(?:(?![\p{L}\p{N}])|(?=x\d))\s*${TIMES}\s*(${DIM})((?:\s*${TIMES}\s*\d+(?:\.\d+)?)*)(?![\p{L}\p{N}]|\.\d|\/\d|\s*${TIMES}\s*\d|\s*(?:${SIZE_UNIT})(?![\p{L}\p{N}]))`,
  "giu",
);

function groupAfterUnit(text: string): string {
  return text.replace(
    UNIT_THEN_TIMES,
    (_all: string, first: string, unit: string, second: string, more: string) =>
      `${first} x ${second}${more.replace(/\s*[x×*]\s*/giu, " x ")} ${unitOfText(unit)}`,
  );
}

/**
 * "6x3mm x 3", "8x300 mm x 8", "2x4\" x 2": a "x N" straight after a group that
 * already carries its unit or inch mark is one more dimension of that group
 * (R7), so the group is 6x3x3 mm. A line that ends in such a group has no
 * word for the "x N" to count.
 */
const GROUP_THEN_TIMES = new RegExp(
  String.raw`(?<![\p{L}\p{N}.#/]|\d-)([A-Za-z]{0,4}\d+(?:\.\d+)?(?:\s*${TIMES}\s*\d+(?:\.\d+)?)+)\s*-?\s*(${SIZE_UNIT})\.?\s*${TIMES}\s*(\d+(?:\.\d+)?)((?:\s*${TIMES}\s*\d+(?:\.\d+)?)*)(?![\p{L}\p{N}]|\.\d|\/\d|\s*(?:${SIZE_UNIT})(?![\p{L}\p{N}]))`,
  "giu",
);

function groupThenTimes(text: string): string {
  return text.replace(
    GROUP_THEN_TIMES,
    (_all: string, group: string, unit: string, last: string, more: string) =>
      `${group} x ${last}${more.replace(/\s*[x×*]\s*/giu, " x ")} ${unitOfText(unit)}`,
  );
}

/** The inch mark is one mark: curly double quotes, the double prime, two apostrophes. A single curly apostrophe is the plain one. */
const INCH_MARK = /[“”„‟″‶]|''|’’|‘‘|′′/gu;
const CURLY_APOSTROPHE = /[’‘′]/gu;
/** x, X, × and * between two numbers (a number may carry its unit) are one sign. */
const TIMES_BETWEEN_NUMBERS = new RegExp(
  String.raw`(?<=\d(?:\s*(?:${SIZE_UNIT})\.?)?\s*)${TIMES}(?=\s*\d)`,
  "giu",
);

/**
 * A group whose dimensions carry different units ("50 mm × 25 m", "19 mm×20 m",
 * "10 mm x 33 m") is a group in the item and in the line alike (R15): each
 * dimension keeps its own unit and is carried with it, the first is the part's
 * size. The sign is written with spaces, so that no unit is glued to it
 * ("mmx20"). A group with one unit throughout ("8mm x 300mm") is left to
 * `dropInnerUnits`.
 */
const UNIT_DIM = String.raw`${DIM}\s*-?\s*(?:${SIZE_UNIT})\.?`;
const UNIT_GROUP = new RegExp(
  String.raw`(?<![\p{L}\p{N}.#/-])${UNIT_DIM}(?:\s*${TIMES}\s*${UNIT_DIM})+(?![\p{L}\p{N}])`,
  "giu",
);
const UNIT_DIM_PARTS = new RegExp(
  String.raw`^(${DIM})\s*-?\s*(${SIZE_UNIT})\.?$`,
  "iu",
);

function spaceMixedGroup(group: string): string {
  const dims = group
    .split(/\s*[x×*X]\s*(?=\d)/u)
    .map((part) => UNIT_DIM_PARTS.exec(part.trim()));
  if (dims.some((d) => d === null)) return group;
  const parts = dims.map((d) => ({
    n: d?.[1] ?? "",
    unit: unitOfText(d?.[2] ?? ""),
  }));
  if (new Set(parts.map((p) => p.unit)).size === 1) return group;
  return parts.map((p) => `${p.n}${p.unit}`).join(" x ");
}

/**
 * Typographic marks as the plain ones. First thing prepareQuery does, so that
 * every later pattern sees only "\"", "'" and "x".
 */
function plainMarks(text: string): string {
  return text
    .replace(INCH_MARK, '"')
    .replace(CURLY_APOSTROPHE, "'")
    .replace(UNIT_GROUP, spaceMixedGroup)
    .replace(TIMES_BETWEEN_NUMBERS, "x");
}

/**
 * A number of two or more digits (with up to four letters in front of it)
 * followed at once by one to three letters is the number and a describing
 * word (R11): "608ZZ" is "608-ZZ", "MR105ZZ" is "MR105-ZZ", "MGN12H" is
 * "MGN12-H", "20T" is "20-T". Left whole: letters between digits ("2N2222A",
 * "4k7", "17HS4401", a label code such as "7K2Q9X"), a decimal, a designation
 * ("6-32UNC"), a suffix that is a unit (R10: "12V", "100uF"), an "x" or a
 * count word ("100pcs", "4off"). The hyphen makes "608ZZ", "608-ZZ" and "608
 * ZZ" read alike, and keeps "20T GT2 pulley" from opening with a count.
 */
const SUFFIXED_NUMBER =
  /(?<![\p{L}\p{N}./#]|\d-)([A-Za-z]{0,4}\d{2,})([A-Za-z]{1,3})(?![\p{L}\p{N}])/gu;
const NOT_A_SUFFIX = /^(?:x|pcs?|ea|off)$/i;
/**
 * A number of one or two digits glued to a word of four or more letters is the
 * number and the word, as when a space stands between them: "3flute" is "3
 * flute", "6point" is "6 point". Not when the word is a unit ("5inch", "12volts").
 */
const GLUED_WORD =
  /(?<![\p{L}\p{N}./#-])(\d{1,2})(\p{L}{4,})(?![\p{L}\p{N}])/gu;
function splitSuffixes(text: string): string {
  return text
    .replace(SUFFIXED_NUMBER, (all: string, head: string, suffix: string) =>
      NOT_A_SUFFIX.test(suffix) || isUnit(suffix) ? all : `${head}-${suffix}`,
    )
    .replace(GLUED_WORD, (all: string, n: string, word: string) =>
      NOT_A_SUFFIX.test(word) || isUnit(word) ? all : `${n}-${word}`,
    );
}
/** The text as the rest of the check reads it: plain marks, "90°" as "90deg", a suffix as a word. */
const readable = (text: string) => splitSuffixes(degreeSign(plainMarks(text)));

/** ".5" is "0.5", never 5. */
const leadingZero = (text: string) =>
  text.replace(/(?<![\p{L}\p{N}.])\.(?=\d)/gu, "0.");

/**
 * Marks after a number are units: `2.5"` is "2.5 in" (a size the item must
 * carry in inches, not a bare 2.5) and `8'` is the size "8ft", which no
 * millimetre item carries.
 */
const unitMarks = (text: string) =>
  text.replace(/(?<=\d)\s*"/g, " in ").replace(/(?<=\d)\s*'(?!')/g, "ft ");

const UNIT_AFTER = String.raw`\s*(?:${LENGTH_UNITS.join("|")})(?![\p{L}\p{N}])`;

/** "No. 6" and "no 6" are the numbered gauge "#6". */
const NUMBER_SIGN = /(?<![\p{L}\p{N}])no\.?\s*(?=\d{1,2}(?![\p{N}./]))/giu;

/**
 * A count written in a line is not a size: "(10)", "(10 pcs)", "qty 4",
 * "4 off", "4 pcs", "4 pieces", "4 ea", "4 each", "4x M3 washer", "4 x M3
 * washer", and a standalone "x4" or "× 4" that follows a word or opens the line
 * ("M3 washers x4", "x4 M3 washer"). Whenever it is unclear whether a number
 * is a count or a size it is a size: "x N" after a number is a dimension
 * ("M3 x 4", "6 x 3 mm"), and that includes a number with a unit or an inch
 * mark ("8mm x 3", handled first by `groupAfterUnit`); a number followed by a
 * unit, a fraction or "x N" is not the count of "pack of N" or "qty N".
 */
const NOT_A_COUNT = String.raw`(?![\p{L}\p{N}]|\.\d|\/\d|${UNIT_AFTER}|\s*${TIMES}\s*\d)`;
const COUNT_FORMS: RegExp[] = [
  new RegExp(
    String.raw`(?<![\p{L}\p{N}])(?:packs?|bags?|box(?:es)?|sets?)\s+of\s+\d+${NOT_A_COUNT}`,
    "giu",
  ),
  /\(\s*\d+\s*(?:pcs?|pieces?|off|ea|each|x)?\s*\)/giu,
  new RegExp(
    String.raw`(?<![\p{L}\p{N}.])(?:qty|quantity)\s*[:=]?\s*\d+${NOT_A_COUNT}`,
    "giu",
  ),
  // "6 x 4 pcs" is the group 6 x 4 and a word, not a 6 and a count.
  /(?<![\p{L}\p{N}./-])(?<!\d\s*[x×*]\s*)\d+\s*(?:pcs?|pieces?|off|ea|each|bags?|packs?|pairs?)(?![\p{L}\p{N}])/giu,
  // Not "6mm x 7x magnet": the 7 follows an "x" that follows a number.
  new RegExp(
    String.raw`(?<![\p{L}\p{N}./])(?<!\d\s*(?:(?:${SIZE_UNIT})\.?\s*)?${TIMES}\s*)\d+\s*(?:×|${X_SIGN})(?!\s*\d)`,
    "giu",
  ),
  // Not "X1 nozzle" or "Bambu X1 nozzle": a glued x1 before a word is a name (a
  // count of one is not written so), while "M3 nut x1" is a count.
  new RegExp(
    String.raw`(?<![\p{L}\p{N}.])(?<!\p{N}[\s,;)\]]*)(?<!\d\s*(?:${SIZE_UNIT})\.?[\s,;)\]]*)(?:×|${X_SIGN})(?!1\s+\p{L})\s*\d+${NOT_A_COUNT}`,
    "giu",
  ),
];

/**
 * The query as the rest of the check reads it: typographic marks made plain
 * (first), a stand-alone prefix joined to its number, a unit on an inner
 * dimension dropped, a number with a unit followed by "x N" read as a group,
 * and every count removed.
 */
export function prepareQuery(query: string): string {
  let text = groupThenTimes(
    groupAfterUnit(
      dropInnerUnits(
        leadingZero(readable(query).replace(NUMBER_SIGN, "#")).replace(
          THREAD_PREFIX,
          "$1",
        ),
      ),
    ),
  );
  // "two-pin" is "2-pin": a size, not the count "two".
  text = text.replace(NUMBER_WORD_JOINED, (_all, word: string) =>
    String(NUMBER_WORDS.indexOf(word.toLowerCase()) + 1),
  );
  for (const form of COUNT_FORMS) text = text.replace(form, " ");
  return text.replace(/\s+/g, " ").trim();
}

type Designation = {
  thread: string;
  length: string | null;
  /** Dimensions after a length that has a unit ("3/8-16 x 2\" x 2": "x2"), else "". */
  more: string;
};

type SpecRef = {
  text: string;
  index: number;
  /** Set for an imperial designation, null for a metric spec token. */
  designation: Designation | null;
};

/** The first spec-looking token of a prepared query, imperial or metric. */
function findSpec(text: string): SpecRef | undefined {
  const imperial = imperialPattern().exec(text);
  const metric = SPEC_TOKEN.exec(text);
  if (imperial && (!metric || imperial.index <= metric.index)) {
    return {
      text: imperial[0],
      index: imperial.index,
      designation: designationOf(imperial),
    };
  }
  return metric
    ? { text: metric[0], index: metric.index, designation: null }
    : undefined;
}

function designationOf(match: RegExpMatchArray): Designation {
  return {
    // "#6-32" and "6-32" are one thread; "1/4-20" is another.
    thread: canonicalSize(normaliseSpec(match[1] ?? "").replace(/^#/, "")),
    // "1/4-20 x 1 mm" and "1/4-20 x 1 ft" are not the 1 inch length: keep
    // a metric or foot unit on it.
    length: match[2]
      ? `${canonicalSize(normaliseSpec(match[2]))}${/^(?:mm|cm|m|ft|feet|foot|')$/i.test(match[3] ?? "") ? unitOfText(match[3] ?? "") : ""}`
      : null,
    more: match[4] ? canonicalSize(normaliseSpec(match[4])) : "",
  };
}

const designationKey = (d: Pick<Designation, "thread" | "length" | "more">) =>
  d.length === null ? d.thread : `${d.thread}x${d.length}${d.more}`;

const without = (text: string, spec: SpecRef | undefined) =>
  spec
    ? `${text.slice(0, spec.index)} ${text.slice(spec.index + spec.text.length)}`
    : text;

async function itemsByProductCode(
  db: Database,
  code: string,
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: supplierLinks.itemId })
    .from(supplierLinks)
    .innerJoin(items, eq(items.id, supplierLinks.itemId))
    .where(
      and(
        // "B-AB012" and "AB012" are one code, whichever way each is stored.
        sql`${canonicalCodeSql(supplierLinks.productCode)} = ${canonicalProductCode(code)}`,
        sql`${items.archivedAt} is null`,
      ),
    );
  return rows.map((r) => r.id);
}

/** Items whose normalised spec equals the key, with or without a unit after it ("6x3" is "6x3 mm"). */
async function itemsBySpec(db: Database, specKey: string): Promise<string[]> {
  const bare = specKey.replace(SPEC_UNIT, "$1");
  const rows = await db
    .select({ id: items.id, specNorm: items.specNorm })
    .from(items)
    .where(
      and(
        sql`(${items.specNorm} = ${specKey} or regexp_replace(${items.specNorm}, ${SPEC_UNIT_SQL}, '\\1') = ${bare})`,
        sql`${items.archivedAt} is null`,
      ),
    );
  // A unit the line writes must be the item's: "6x3 in" is not "6×3 mm". A
  // spec without a unit ("M3×12", "8×300") is in millimetres.
  const lineUnit = specUnit(specKey);
  return rows
    .filter((r) => {
      const itemUnit = specUnit(r.specNorm ?? "");
      if (lineUnit === null) return itemUnit === null || itemUnit === "mm";
      if (itemUnit !== null) return itemUnit === lineUnit;
      return lineUnit === "mm";
    })
    .map((r) => r.id);
}

/**
 * Items that carry the spec as a group of dimensions somewhere in their text
 * (see `ItemSizes.groups`), with the same unit rule as `itemsBySpec`.
 */
async function itemsWithGroup(
  db: Database,
  specKey: string,
): Promise<string[]> {
  const lineUnit = specUnit(specKey);
  const bare = specKey.replace(SPEC_UNIT, "$1");
  const head = /^[a-z]*\d+(?:\.\d+)?/.exec(bare)?.[0];
  if (!head) return [];
  const pool = await itemsLikeSize(db, { key: head, label: head });
  const sets = await sizeSets(db, pool);
  return pool
    .filter((item) =>
      [...(sets.get(item.id)?.groups ?? [])].some((group) => {
        // Numbers by value: "115×1.0 mm" is "115x1".
        if (
          canonicalSize(group.replace(SPEC_UNIT, "$1")) !== canonicalSize(bare)
        )
          return false;
        const itemUnit = specUnit(group);
        if (lineUnit === null) return itemUnit === null || itemUnit === "mm";
        if (itemUnit !== null) return itemUnit === lineUnit;
        return lineUnit === "mm";
      }),
    )
    .map((item) => item.id);
}

function specUnit(specNorm: string): string | null {
  const unit = /\d(mm|cm|inches|inch|in|m|ft|feet|foot|"|″|')$/.exec(
    specNorm,
  )?.[1];
  if (!unit) return null;
  if (unit === "'") return "ft";
  return unit === '"' || unit === "″" ? "in" : unitKey(unit);
}

/**
 * Items whose spec is the imperial designation: "#6-32x1/2" is stored as the
 * normalised "#6-32x1/2", and the "#" is optional on both sides. A designation
 * without a length ("1/4-20") also matches the items that add one ("1/4-20x1").
 */
async function itemsByDesignation(
  db: Database,
  designation: Designation,
): Promise<string[]> {
  const key = designationKey(designation);
  const col = sql`ltrim(${items.specNorm}, '#')`;
  const prefix =
    designation.length === null ? sql` or ${col} like ${`${key}x%`}` : sql``;
  // A unit after the length is the item's ("1/4-20x1in"); after a thread alone
  // it makes a range ("12-22mm", R16), which is no designation.
  const withUnit =
    designation.length === null
      ? sql``
      : sql` or regexp_replace(${col}, ${SPEC_UNIT_SQL}, '\\1') = ${key}`;
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        sql`(${col} = ${key}${withUnit}${prefix})`,
        sql`${items.archivedAt} is null`,
      ),
    );
  return rows.map((r) => r.id);
}

/**
 * Items that write the designation in their name, tags or a longer spec
 * ("Hex bolt 3/8-16×2"), found like one in the spec field.
 */
async function itemsWithDesignation(
  db: Database,
  designation: Designation,
): Promise<string[]> {
  const key = designationKey(designation);
  const pool = await itemsLikeSize(db, { key, label: key });
  const sets = await sizeSets(db, pool);
  return pool
    .filter((item) => sets.get(item.id)?.first.has(key))
    .map((item) => item.id);
}

// --- Words ---------------------------------------------------------------------------

const WORD_SPLIT = /[^\p{L}\p{N}]+/u;
const LETTERS_ONLY = /^\p{L}+$/u;

/**
 * Words of a query that say what the part is ("nylon spacer"), from the query
 * without its spec token: every token that is not a size (it has no digit), not
 * a unit and not neutral, however short. The "T" of "T-nut" is one.
 */
function describingWords(rest: string): string[] {
  const tokens = rest
    .toLowerCase()
    .replace(TIMES_WORD, " ")
    .split(WORD_SPLIT)
    .filter((w) => w !== "");
  const out: string[] = [];
  // "a", "an" and a number word are function words where they open the line
  // ("a dozen M3 nuts", "four M3 washers"). After a word or a number they
  // describe the part, also where they end the line ("USB A cable", "USB
  // cable type A", "3 A fuse", "JST connector two pin"). An "x" before a word
  // is a word too ("X-axis belt"); one next to a number was taken out above.
  let opening = true;
  tokens.forEach((w, i) => {
    const next = tokens[i + 1];
    let neutral: boolean;
    if (w === "x") {
      neutral =
        next === undefined ||
        !LETTERS_ONLY.test(next) ||
        NEUTRAL_WORDS.has(next) ||
        UNIT_WORDS.has(next);
    } else if (OPENING_WORDS.has(w)) {
      neutral = opening;
    } else if (NUMBER_WORDS.includes(w)) {
      neutral = opening;
    } else if (QUANTITY_WORDS.has(w)) {
      // "a pack of M3 nuts", "2 bags": a quantity; "battery pack", "tool bag": a word.
      neutral = next === "of" || /\d/.test(tokens[i - 1] ?? "");
    } else {
      neutral = NEUTRAL_WORDS.has(w);
    }
    if (!neutral) opening = false;
    if (/\d/.test(w) || neutral || UNIT_WORDS.has(w) || isBoundUnit(tokens, i))
      return;
    out.push(w);
  });
  return out;
}

/** An "x" next to a number is a sign ("1/4 x bolt", "x M3"); "X-axis" is a word, also after a count ("2 X-axis belts"). */
const TIMES_WORD = new RegExp(
  String.raw`(?<=\p{N}[\p{L}"]*\s*)x(?![\p{L}\p{N}]|-\p{L})|(?<![\p{L}\p{N}])x(?!${NAME_AFTER_X})(?=\s*\p{L}{0,2}\p{N})`,
  "gu",
);
const OPENING_WORDS = new Set(["a", "an"]);
const QUANTITY_WORDS = new Set([
  "pack",
  "packs",
  "bag",
  "bags",
  "pair",
  "pairs",
]);
const NUMBER_WORDS = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];
const NUMBER_WORD_JOINED = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(${NUMBER_WORDS.join("|")})-(?=\p{L})`,
  "giu",
);

const NEUTRAL_WORDS = new Set([
  "pcs",
  "pc",
  "pieces",
  "piece",
  "the",
  "and",
  "with",
  "for",
  "need",
  "needs",
  "of",
  "each",
  "ea",
  // Function words that stand in front of or between sizes and counts. "a",
  // "an", "x" and the number words are function words only in some places
  // (see `describingWords`).
  "in",
  "to",
  "or",
  "by",
  "on",
  "at",
  "no",
  // Quantities written as words: "a dozen M3x12 screws".
  "thirty",
  "forty",
  "fifty",
  "hundred",
  "dozen",
  "couple",
  "few",
  "some",
  "several",
  "qty",
  "quantity",
  "about",
  "around",
]);

/** A word and its singular forms: "nuts" is "nut", so is "nut". */
const wordForms = (word: string): string[] => [word, ...singularForms(word)];

/**
 * The words of an item the line's words are compared with, whole words only:
 * its name, material, category, brand and tags, and the letter-only tokens of
 * its spec (the "ZZ" of "608-ZZ"). A word is also kept with its singular
 * forms, and joined to the word after it ("heat" and "set" give "heatset"), so
 * that "heatset", "heat-set" and "heat set" are one word.
 */
function itemWordKeys(item: ItemSummary): Set<string> {
  const keys = new Set<string>();
  const addRun = (tokens: string[]) => {
    let run: string[] = [];
    const flush = () => {
      for (let i = 0; i < run.length; i += 1) {
        for (let len = 1; len <= 3 && i + len <= run.length; len += 1) {
          for (const form of wordForms(run.slice(i, i + len).join(""))) {
            keys.add(form);
          }
        }
      }
      run = [];
    };
    for (const token of tokens) {
      if (LETTERS_ONLY.test(token)) run.push(token);
      else flush();
    }
    flush();
  };
  // A unit bound to its number ("12 V") is not a word of the item.
  const tokensOf = (text: string) => {
    const all = splitSuffixes(degreeSign(text))
      .toLowerCase()
      .split(WORD_SPLIT)
      .filter(Boolean);
    return all.filter((_, i) => !isBoundUnit(all, i));
  };
  for (const field of [
    item.name,
    item.material,
    item.category,
    item.brand,
    ...item.tags,
  ]) {
    if (field) addRun(tokensOf(field));
  }
  for (const token of tokensOf(item.spec ?? "")) {
    if (LETTERS_ONLY.test(token)) addRun([token]);
  }
  return keys;
}

/** One letter wrong, missing, extra or swapped with its neighbour. */
function oneTypoApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  const ra = a.slice(i);
  const rb = b.slice(i);
  return (
    ra.slice(1) === rb.slice(1) ||
    ra.slice(1) === rb ||
    ra === rb.slice(1) ||
    (ra.length >= 2 &&
      rb.length >= 2 &&
      ra[0] === rb[1] &&
      ra[1] === rb[0] &&
      ra.slice(2) === rb.slice(2))
  );
}

/**
 * How many of the line's words are whole words of the item, and which are
 * not. A word may be the join of two or three line words ("heat set" is
 * "heatset"). A misspelt word is not a fit.
 */
function fitWords(
  words: string[],
  item: ItemSummary,
): { hits: number; unfit: string[]; near: number } {
  const keys = itemWordKeys(item);
  const unfit: string[] = [];
  let hits = 0;
  let i = 0;
  while (i < words.length) {
    let used = 0;
    for (
      let len = 1;
      len <= 3 && i + len <= words.length && used === 0;
      len++
    ) {
      if (
        wordForms(words.slice(i, i + len).join("")).some((f) => keys.has(f))
      ) {
        used = len;
      }
    }
    if (used > 0) {
      hits += used;
      i += used;
    } else {
      unfit.push(words[i] ?? "");
      i += 1;
    }
  }
  // Not a fit, but a candidate worth showing first: one letter off a word of
  // the item ("washr" and "washer").
  const near = unfit.filter(
    (word) =>
      word.length >= 5 &&
      [...keys].some((key) => key.length >= 5 && oneTypoApart(word, key)),
  ).length;
  return { hits, unfit, near };
}

// --- A count in front of a word (R14) ----------------------------------------------------

/**
 * A count that opens the line and is followed by a word W ("12 point socket",
 * "2 flute end mill", "two flute end mill"). The number may be a count or a
 * size of the part, and the item decides (see `ruledOutByCount`).
 */
type OpeningCount = {
  /** The number as a canonical key ("12"). */
  number: string;
  /** The word after it, lower case. */
  word: string;
  /** "<number> <word>" as the line wrote it, for the reason. */
  label: string;
  /**
   * A size the line names straight before the word, not a count ("socket 12mm
   * 12 point", "11 speed cassette", "12-point socket"): it is never the count
   * of the things the word names.
   */
  size?: boolean;
};

/**
 * A bare integer the line names as a size, straight before a describing word
 * (a space or a hyphen between them). Not one inside a group or a range.
 */
const SIZE_BEFORE_WORD =
  /(?<![\p{L}\p{N}./#×*-])(?<![x×*]\s+)(\d+)(?:\s*-\s*|\s+)(\p{L}+)(?![\p{L}\p{N}])/giu;

/**
 * The numbers before a word that the item decides on (R14): the count that
 * opens the line, and every size the line writes straight before one of its
 * describing words. An item that writes another number before that word,
 * which belongs to it, is not what the line asks for.
 */
function numbersBeforeWords(
  rest: string,
  count: string | null,
  words: string[],
  sizes: QuerySize[],
): OpeningCount[] {
  const opening = openingCount(rest, count, words);
  const keys = new Set(sizes.map((size) => size.key));
  const out: OpeningCount[] = opening ? [opening] : [];
  for (const match of rest.matchAll(SIZE_BEFORE_WORD)) {
    const [written, digits = "", word = ""] = match;
    const lower = word.toLowerCase();
    const number = canonicalSize(digits);
    if (isUnit(lower) || !words.includes(lower) || !keys.has(number)) continue;
    out.push({ number, word: lower, label: written.trim(), size: true });
  }
  return out;
}

const NUMBER_WORD_OPENS = new RegExp(
  String.raw`^(${NUMBER_WORDS.join("|")})\s+(\p{L}+)(?![\p{L}\p{N}])`,
  "iu",
);

/**
 * The count that opens the (prepared) line and the word straight after it, when
 * that is a describing word of the line. `count` is the integer `querySizes`
 * took as a count; a number word ("two") that opens the line counts too.
 */
function openingCount(
  rest: string,
  count: string | null,
  words: string[],
): OpeningCount | null {
  const text = rest.trim();
  let number: string | undefined;
  let written = "";
  let word = "";
  const digits =
    count === null ? null : /^(\d+)\s+(\p{L}+)(?![\p{L}\p{N}])/u.exec(text);
  if (digits) {
    number = canonicalSize(digits[1] ?? "");
    written = `${digits[1]} ${digits[2]}`;
    word = digits[2] ?? "";
  } else if (count === null) {
    const spelled = NUMBER_WORD_OPENS.exec(text);
    if (spelled) {
      number = String(
        NUMBER_WORDS.indexOf((spelled[1] ?? "").toLowerCase()) + 1,
      );
      written = `${spelled[1]} ${spelled[2]}`;
      word = spelled[2] ?? "";
    }
  }
  if (number === undefined || (digits && number !== count)) return null;
  const lower = word.toLowerCase();
  if (!words.includes(lower)) return null;
  return { number, word: lower, label: written };
}

/** The numbers an item writes straight before a word, with the text in front of each. */
const NUMBER_BEFORE_WORD = new RegExp(
  String.raw`(?<![\p{L}\p{N}.\/#])(\d+|${NUMBER_WORDS.join("|")})(?:\s*-\s*|\s+|)(\p{L}+)(?![\p{L}\p{N}])`,
  "giu",
);
/** A group or a range in front: the number is one of its dimensions, not a plain one. */
const JOINED_BEFORE = /(?:\d\s*[x×*]|\d\s*[-–])\s*$/iu;
const BOUND_UNIT_BEFORE = new RegExp(
  String.raw`\d\s*(?:${UNIT_SOURCE})\.?$`,
  "iu",
);

/**
 * The line opens with a number and a word W, and the item writes numbers
 * before W: is the line's number a count of the things (the item is an
 * answer) or a size that belongs to W (the item is not)?
 *
 * Ms are the numbers the item writes straight before the same word, in its
 * name, spec, material or tags. The item stays an answer when Ms is empty,
 * holds the line's number, or the line names one of them as a size elsewhere
 * ("4 ball bearings 608" and "608 ball bearing"; not a number the line itself
 * writes before another of its words: the 1 of "2 gang 1 way" belongs to
 * "way", so the line is not the "1 gang 2 way" switch; `others` are the
 * line's numbers before words), and when W is the last describing word of
 * the line ("4 bearings"). Otherwise
 * the item is ruled out when one of Ms belongs to W: that number is at most 99
 * and opens the text, follows only a number, a bound unit or punctuation, or
 * closes the text together with W ("3 jaw chuck", "Socket 10 mm 6 point",
 * "ADC module 16 bit" against "24 bit ADC"), or the word before it is a
 * describing word of the line ("ADC module 16 bit" and "12 bit ADC module").
 */
function ruledOutByCount(
  count: OpeningCount,
  item: ItemSummary,
  words: string[],
  sizes: QuerySize[],
  others: OpeningCount[],
): boolean {
  if (!count.size && words.at(-1) === count.word) return false;
  const want = new Set(wordForms(count.word));
  const lineForms = new Set(words.flatMap((w) => wordForms(w)));
  const numbers = new Set<string>();
  let belongs = false;
  for (const field of [item.name, item.spec, item.material, ...item.tags]) {
    if (!field) continue;
    const text = field.toLowerCase();
    for (const match of text.matchAll(NUMBER_BEFORE_WORD)) {
      const [, written = "", after = ""] = match;
      if (isUnit(after) || !wordForms(after).some((f) => want.has(f))) continue;
      const before = text.slice(0, match.index);
      if (JOINED_BEFORE.test(before)) continue;
      const n = /^\d+$/.test(written)
        ? canonicalSize(written)
        : String(NUMBER_WORDS.indexOf(written) + 1);
      numbers.add(n);
      const prev = before.replace(/[\s-]+$/u, "");
      const straight =
        prev === "" ||
        /[\d,;:()[\]|+&]$/u.test(prev) ||
        BOUND_UNIT_BEFORE.test(prev);
      const wordBefore = /(\p{L}+)$/u.exec(prev)?.[1];
      // The number and the word close the field ("ADC module 16 bit", "Socket
      // wrench 12 point"): a feature of the part, as when they open it.
      const closing = /^[\s.,;:)\]]*$/u.test(
        text.slice((match.index ?? 0) + match[0].length),
      );
      if (
        (Number(n) <= MAX_LEADING_COUNT && (straight || closing)) ||
        (wordBefore !== undefined &&
          wordForms(wordBefore).some((f) => lineForms.has(f)))
      ) {
        belongs = true;
      }
    }
  }
  if (numbers.size === 0 || numbers.has(count.number)) return false;
  const bound = new Set(
    others
      .filter((other) => !wordForms(other.word).some((f) => want.has(f)))
      .map((other) => other.number),
  );
  if (sizes.some((size) => numbers.has(size.key) && !bound.has(size.key))) {
    return false;
  }
  return belongs;
}

/**
 * The line's numbers before words against the items that fit: when every one
 * is ruled out the line is ambiguous (`size_not_carried`, the size as the line
 * wrote it with those items as candidates); when some stay, only they are
 * answers.
 */
function afterCount(
  counts: OpeningCount[],
  fitting: ItemSummary[],
  words: string[],
  sizes: QuerySize[],
): { kept: ItemSummary[]; ambiguous: Resolution | null } {
  if (counts.length === 0 || fitting.length === 0) {
    return { kept: fitting, ambiguous: null };
  }
  const rulesOut = (count: OpeningCount, item: ItemSummary) =>
    ruledOutByCount(count, item, words, sizes, counts);
  const kept = fitting.filter(
    (item) => !counts.some((count) => rulesOut(count, item)),
  );
  if (kept.length > 0) return { kept, ambiguous: null };
  const decisive =
    counts.find((count) => fitting.some((item) => rulesOut(count, item))) ??
    counts[0];
  return {
    kept,
    ambiguous: ambiguous(fitting, "size_not_carried", decisive?.label ?? null),
  };
}

// --- Sizes ---------------------------------------------------------------------------

/** A word after a bare integer that makes the integer a quantity ("4 off", "2 bags"). */
const MULTIPLIER_WORD = /^(?:pcs?|pieces?|off|bags?|packs?|pairs?)$/;
/** A bare integer up to this is a count when it opens the query ("8 screws"); a bigger one is a size ("625 bearing"). */
const MAX_LEADING_COUNT = 99;
/**
 * A word that makes the number in front of it a size of the part, not a
 * count: "2 pin JST XH connector", "4 channel relay module", "3 way terminal
 * block", "7 port USB hub", "16 tooth GT2 pulley". Singular only: "10 pins"
 * may be ten pins.
 */
const FEATURE_WORD =
  /^(?:pin|way|channel|ch|port|pole|gang|core|position|tooth|phase|cell|row|digit|speed)$/i;
/**
 * What follows an opening integer over 99 when it is a count (R9): a lettered
 * size ("M3", "M3x12", "T10", "GT2"), a gauge ("#8"), a dimension group ("6x3",
 * "8x22x7 mm") or an imperial designation ("1/4-20", "6-32"). In every other
 * case the integer is a size the item must carry ("4010 fan 24V").
 */
/**
 * A count over 99 in front of a lettered size is up to 999 or a round
 * hundred ("200 M3x12", "1000 M3 washers"); "2020 M5 T-nut", "3030 M5
 * T-nut" and "1515 M3 T-nut" name an extrusion profile.
 */
const countShaped = (n: number) => n <= 999 || n % 100 === 0;
const SIZED_AFTER_COUNT =
  /^(?:#\d|\p{L}+\d|\d+(?:\.\d+)?(?:\/\d+)?\s*[x×*]\s*\d|(?:\d{1,2}\/\d{1,2}|\d{1,2})-\d{1,2}(?![\p{L}\p{N}]))/u;

/** Numbers by value ("2.50" is "2.5"), letters lower-cased. */
function canonicalSize(word: string): string {
  // The digits of a product code ("AB012") are not a number: AB12 is another code.
  // A grade of zeros ("00", "0000" steel wool) is not the number 0.
  return word.replace(/(?<!\p{L}\p{L}-?|[\d.])\d+(?:\.\d+)?/gu, (n) =>
    /^0{2,}$/.test(n) ? n : String(Number(n)),
  );
}

type SizeToken =
  | { kind: "word"; text: string }
  | {
      kind: "designation";
      text: string;
      thread: string;
      length: string | null;
      more: string;
    };

/**
 * The words of text between designations. A decimal number, a fraction and a
 * numbered gauge ("#6") stay whole.
 */
function plainWords(text: string): string[] {
  return (
    text
      // A range with a unit is one word: "12-22 mm" is "12-22mm" (R16).
      .replace(RANGE, (all: string, a: string, b: string, unit: string) =>
        isAscending(a, b) ? `${a}\ue003${b}${unitKey(unit)}` : all,
      )
      .replace(/[×*]/g, " ")
      // A mixed number ("1-1/4", the length of "#8 x 1-1/4") is one size.
      .replace(/(?<![\p{L}\p{N}./-])(\d+)-(?=\d+\/\d)/gu, "$1\ue003")
      .replace(/(\d)\.(\d)/g, "$1$2")
      .replace(/(\d)\/(\d)/g, "$1$2")
      .replace(/#(?=\d)/g, "")
      .replace(/(?<=\d)[xX](?=\d)/g, " ")
      .split(/[^\p{L}\p{N}\ue003]+/u)
      .filter((w) => w !== "")
      .map((w) =>
        w
          .replace(//g, ".")
          .replace(//g, "/")
          .replace(//g, "#")
          .replace(/\ue003/g, "-"),
      )
  );
}

/**
 * The tokens of a piece of text. An imperial designation ("#6-32", "1/4-20 x
 * 1") is one token. The rest is split at spaces and punctuation, at the
 * multiplication sign and at an x between digits (so "M3x5x4" is M3, 5 and 4
 * and "608-2RS" is 608 and 2RS); a decimal number, a fraction and a numbered
 * gauge ("#6") stay whole.
 */
function sizeTokens(text: string): SizeToken[] {
  const joined = unitMarks(text).replace(THREAD_PREFIX, "$1");
  const tokens: SizeToken[] = [];
  const words = (chunk: string) => {
    for (const word of plainWords(chunk))
      tokens.push({ kind: "word", text: word });
  };
  let last = 0;
  for (const match of joined.matchAll(imperialPattern())) {
    words(joined.slice(last, match.index));
    tokens.push({
      kind: "designation",
      text: match[0],
      ...designationOf(match),
    });
    last = (match.index ?? 0) + match[0].length;
  }
  words(joined.slice(last));
  return tokens;
}

/** A number with its unit written as one word: "12v", "100uf", "2.5mm". */
const NUMBER_UNIT = new RegExp(
  String.raw`^(\d+(?:\.\d+)?(?:\/\d+)?)(${UNIT_SOURCE})$`,
  "iu",
);
const BARE_NUMBER = /^\d+(?:\.\d+)?(?:\/\d+)?$/;
/** A bare fraction or mixed number ("1/4", "1-1/4"): inches (R19). */
const FRACTION = /^(?:\d+-)?\d+\/\d+$/;
/** A number a unit may follow: whole, decimal, fraction or mixed number. */
const isNumberWord = (word: string) =>
  BARE_NUMBER.test(word) || FRACTION.test(word);

const wordKey = (word: string) =>
  canonicalSize(word.toLowerCase()).replace(
    NUMBER_UNIT,
    (_, n, u) => `${n}${unitKey(u)}`,
  );

type QuerySize = { key: string; label: string };

/**
 * The sizes a (prepared) query names, besides its spec token: every word with
 * a digit ("T20", "625", "608", "625ZZ", "M5"), a number and its unit as one
 * ("2.5 mm" and "150mm"), an imperial designation as one ("1/4-20"), a
 * fraction as one ("1/2"), a numbered gauge as one ("#6"). Not sizes: a
 * quantity written as a bare integer before pcs, pieces, off, bags, packs or
 * pairs, and a count that opens the query ("8 M3x12 screws"): a bare integer
 * first, followed by words, that is up to 99, or (R9) over 99 and followed by
 * a lettered size, a gauge, a group or an imperial designation and then
 * `countShaped`; never one followed by a unit or by a feature word ("2 pin").
 * "4010 fan 24V" is not a count: 4010 is a size. That count is returned in
 * `count`.
 */
function querySizes(
  text: string,
  groupFollows = false,
): { sizes: QuerySize[]; count: string | null } {
  const tokens = sizeTokens(text);
  const sizes: QuerySize[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    if (token.kind === "designation") {
      sizes.push({
        key: designationKey(token),
        label: token.text.trim(),
      });
      continue;
    }
    const word = token.text;
    if (!/\d/.test(word)) continue;
    const next = tokens[i + 1];
    const nextWord =
      next?.kind === "word" ? next.text.toLowerCase() : undefined;
    if (isNumberWord(word) && nextWord !== undefined) {
      if (isUnit(nextWord)) {
        sizes.push({
          key: `${canonicalSize(word)}${unitKey(nextWord)}`,
          label: `${word} ${(next as { text: string }).text}`,
        });
        i += 1;
        continue;
      }
      if (MULTIPLIER_WORD.test(nextWord)) continue;
    }
    sizes.push({ key: wordKey(word), label: word });
  }
  // A leading count is the first word when the query opened with a bare integer.
  let count: string | null = null;
  const first = tokens[0];
  const second = tokens[1];
  if (
    /^\s*\d+\s+\S/u.test(text) &&
    tokens.length > 1 &&
    first?.kind === "word" &&
    // A count is not all zeros ("0000 steel wool" names a grade).
    /^\d*[1-9]\d*$/.test(first.text) &&
    !(second?.kind === "word" && isUnit(second.text)) &&
    !(second?.kind === "word" && FEATURE_WORD.test(second.text)) &&
    /\p{L}/u.test(text.replace(/^\s*\d+\s+/u, ""))
  ) {
    const firstKey = canonicalSize(first.text);
    if (
      Number(first.text) <= MAX_LEADING_COUNT ||
      ((groupFollows ||
        SIZED_AFTER_COUNT.test(text.replace(/^\s*\d+\s+/u, ""))) &&
        countShaped(Number(first.text)))
    ) {
      const at = sizes.findIndex((size) => size.key === firstKey);
      if (at >= 0) {
        sizes.splice(at, 1);
        count = firstKey;
      }
    }
  }
  const seen = new Set<string>();
  return {
    sizes: sizes.filter((size) => !seen.has(size.key) && seen.add(size.key)),
    count,
  };
}

export function namedSizes(query: string, specToken?: string): string[] {
  const text = prepareQuery(query);
  const at = specToken ? text.indexOf(specToken) : -1;
  const rest =
    specToken && at >= 0
      ? `${text.slice(0, at)} ${text.slice(at + specToken.length)}`
      : text;
  return querySizes(
    rest,
    at >= 0 && /^\s*\d+\s+$/u.test(text.slice(0, at)),
  ).sizes.map((size) => size.key);
}

/**
 * The sizes an item carries, by whole token, numbers by value, a number with
 * its unit both together and alone ("150 mm" carries 150mm and 150).
 *
 * Dimensions joined by x or × form a group wherever the item has them ("6×3
 * mm", "M3×5×4", "1/4-20×1"): the first is the part's size, the rest are later
 * dimensions. A unit after the group belongs to every dimension of it, and in
 * a metric thread group ("M3×12") the later dimensions are millimetres. A line
 * that hits an item only on a later dimension names a thickness or a length,
 * not the part (see `onlyLater`).
 *
 * An imperial designation is carried whole: "#6-32×1/2" carries "6-32",
 * "6-32x1/2", its gauge "#6" and its length "1/2", and not 6, 32 or 2. The
 * nominal diameter of a fractional one is its first dimension: "1/4-20" carries
 * "1/4".
 */
type ItemSizes = {
  /** The first dimension of a group, designations, and a gauge or nominal diameter. */
  first: Set<string>;
  /** The later dimensions of a group. */
  later: Set<string>;
  /** Every other token of the item's text with a digit. */
  ordinary: Set<string>;
  /** Whole numbers that are a later dimension or a thread pitch: "23 screw" may be a count or the length. */
  doubt: Set<string>;
  /** Every group of dimensions as one normalised spec ("30x30x10", "6x8in"), wherever the item writes it. */
  groups: Set<string>;
  /** Each end of a range with its unit ("12mm" and "22mm" of "12-22 mm"). */
  ends: Set<string>;
};

const METRIC_GROUP = new RegExp(
  String.raw`(?<![\p{L}\p{N}./])([A-Za-z]{0,4}|#)(\d+(?:\.\d+)?(?:\/\d+)?)((?:\s*${TIMES}\s*(?:\d+-\d+\/\d+|\d+(?:\.\d+)?(?:\/\d+)?))+)(?:\s*(mm|cm|inches|inch|in|m|ft|feet|foot)(?![\p{L}\p{N}]))?`,
  "giu",
);

/** A diameter mark or word inside an item's group ("Ø6×3 mm", "6 mm dia × 30 mm", "8 mm OD x 6 mm ID"). */
const DIAMETER_MARK = /[Øø⌀]\s*(?=\d)/gu;
const DIAMETER_WORD =
  /(?<=\d\s*(?:mm|cm|in)?\.?)\s*(?:dia\.?|diameter|od|id)(?=\s*[x×*X]\s*\d)/giu;

function scanSizes(text: string, into: ItemSizes, groupsInMm = true): void {
  // "Ø6" is the first dimension, also as the line may write it.
  for (const m of text.matchAll(/[Øø]\s*(\d+(?:\.\d+)?)/gu)) {
    into.first.add(`ø${canonicalSize(m[1] ?? "")}`);
  }
  let rest = groupThenTimes(
    groupAfterUnit(
      dropInnerUnits(
        // "No. 10" is the numbered gauge "#10", in the item as in the line.
        unitMarks(leadingZero(readable(text).replace(NUMBER_SIGN, "#")))
          .replace(DIAMETER_MARK, "")
          .replace(DIAMETER_WORD, " ")
          .replace(THREAD_PREFIX, "$1"),
      ),
    ),
  );
  // Imperial designations first: their numbers are not a group.
  rest = rest.replace(imperialPattern(), (...args: unknown[]) => {
    const match = args.slice(0, 5) as RegExpMatchArray;
    const d = designationOf(match);
    into.first.add(d.thread);
    const [lead, pitch] = d.thread.split("-");
    if (lead?.includes("/")) {
      // The nominal diameter, in inches: "1/4" and "1/4 inch".
      into.first.add(lead);
      into.first.add(`${lead}in`);
    } else {
      into.first.add(`#${lead}`);
    }
    if (pitch) into.doubt.add(pitch);
    if (d.length !== null) {
      into.first.add(designationKey(d));
      // Further dimensions make it another part: only the whole is carried.
      if (d.more === "") {
        into.later.add(d.length);
        into.later.add(`${d.length}in`);
        if (/^\d+$/.test(d.length)) into.doubt.add(d.length);
      }
    }
    return " ";
  });
  rest = rest.replace(
    METRIC_GROUP,
    (
      all: string,
      prefix: string,
      head: string,
      tail: string,
      unit?: string,
    ) => {
      into.groups.add(normaliseSpec(all));
      const written = unit ? unitKey(unit) : undefined;
      const lead = prefix.toLowerCase();
      // A group without a unit is in millimetres (R22) where the caller says
      // so (see itemSizes), a bare fraction in inches (R19).
      const u =
        written ??
        (lead === "" && !head.includes("/") && groupsInMm ? "mm" : undefined);
      // A bare number is millimetres or no unit (R10): a group in another
      // unit ("6×8 in") carries 6in and 8in, not a bare 6 and 8. A fraction
      // is no millimetre size, so "1/4×36 in" still carries the bare 1/4.
      const bare = u === undefined || u === "mm";
      if (bare || lead !== "" || head.includes("/"))
        into.first.add(canonicalSize(`${lead}${head}`));
      if (lead === "" && u) into.first.add(canonicalSize(`${head}${u}`));
      if (lead === "" && head.includes("/") && written === undefined)
        into.first.add(canonicalSize(`${head}in`));
      // A later dimension with no unit is millimetres after a designation
      // of letters ("M3×12", "MGN9×250") and after a number ("8×2").
      const laterUnit = u ?? (/^[a-z]+$/.test(lead) ? "mm" : undefined);
      const bareLater = laterUnit === undefined || laterUnit === "mm";
      for (const dim of tail.split(/[x×*X]/).slice(1)) {
        const n = canonicalSize(dim.trim());
        if (bareLater) {
          into.later.add(n);
          if (/^\d+$/.test(n)) into.doubt.add(n);
        }
        if (laterUnit) into.later.add(`${n}${laterUnit}`);
        // A fraction is inches (R19): the length of "#8 x 1-1/4".
        if (
          FRACTION.test(n) &&
          (laterUnit === undefined || laterUnit === "in")
        ) {
          into.later.add(n);
          into.later.add(`${n}in`);
        }
      }
      return " ";
    },
  );
  // A range carries each end with its unit besides the range itself (R16).
  for (const match of rest.matchAll(RANGE)) {
    const [, a = "", b = "", unit = ""] = match;
    if (!isAscending(a, b)) continue;
    for (const end of [a, b]) {
      const n = canonicalSize(end);
      into.ends.add(`${n}${unitKey(unit)}`);
      if (unitKey(unit) === "mm") into.ends.add(n);
    }
  }
  const tokens = sizeTokens(rest);
  tokens.forEach((token, i) => {
    if (token.kind !== "word") return;
    const word = token.text.toLowerCase();
    if (!/\d/.test(word)) return;
    // A number and its unit are one size, with the number bare only for
    // millimetres (R10): "12 V" carries 12v, "5 mm" carries 5mm and 5.
    const fused = NUMBER_UNIT.exec(word);
    const next = tokens[i + 1];
    const unit =
      fused?.[2] ??
      (isNumberWord(word) && next?.kind === "word" && isUnit(next.text)
        ? next.text
        : undefined);
    if (unit === undefined) {
      into.ordinary.add(canonicalSize(word));
      // A bare fraction is inches (R19), but not the part of a turn ("Ball
      // valve 15 mm 1/4 turn").
      const turn = next?.kind === "word" && /^turns?$/i.test(next.text);
      if (FRACTION.test(word) && !turn)
        into.ordinary.add(`${canonicalSize(word)}in`);
      return;
    }
    const n = canonicalSize(fused?.[1] ?? word);
    const key = unitKey(unit);
    into.ordinary.add(`${n}${key}`);
    // A bare fraction is inches (R19): "1/4 in" is "1/4" as well.
    if (key === "mm" || (key === "in" && FRACTION.test(n)))
      into.ordinary.add(n);
  });
}

function itemSizes(
  item: ItemSummary,
  productCodes: readonly string[],
): ItemSizes {
  const sizes: ItemSizes = {
    first: new Set(),
    later: new Set(),
    ordinary: new Set(),
    doubt: new Set(),
    groups: new Set(),
    ends: new Set(),
  };
  const fields = [item.name, item.spec, item.material, ...item.tags];
  // Only a group in the spec field is in millimetres when it has no unit
  // (R22): in a name or a tag it often counts things ("LED matrix 8x8", "LCD
  // 16x2", "Perfboard 5x7"), so there it keeps its bare numbers, as a lone
  // bare number in a name does. Nor is it when the item writes a length with
  // its unit elsewhere ("Pin header 2×40 2.54 mm" is rows and pins).
  const groupsInMm = !fields.some((text) => text && LENGTH_ALONE.test(text));
  for (const text of [
    item.name,
    ...item.tags,
    item.material,
    ...productCodes,
  ]) {
    if (text) scanSizes(text, sizes, false);
  }
  if (item.spec) scanSizes(item.spec, sizes, groupsInMm);
  return sizes;
}

/** A length with its unit that is no dimension of a group ("2.54 mm", not the "40 mm" of "8×40 mm"). */
const LENGTH_ALONE =
  /(?<![\d.]|[x×*]\s*)\d+(?:\.\d+)?\s*(?:mm|cm|inches|inch|in|")(?![\p{L}\p{N}]|\s*[x×*]\s*\d)/iu;

const carries = (z: ItemSizes | undefined, key: string) =>
  !!z &&
  (z.first.has(key) ||
    z.later.has(key) ||
    z.ordinary.has(key) ||
    z.ends.has(key));

/** The item carries one of the sizes only as an end of a range ("22 AWG" and "10-22 AWG"). */
const onlyAnEnd = (z: ItemSizes | undefined, sizes: QuerySize[]) =>
  !!z &&
  sizes.some(
    (size) =>
      z.ends.has(size.key) &&
      !z.first.has(size.key) &&
      !z.later.has(size.key) &&
      !z.ordinary.has(size.key),
  );

/**
 * Every word of the item's name is a word of the line. An end of a range is
 * weaker evidence than a size the item names: "22 AWG wire" is not the "Wire
 * stripper 10-22 AWG", while "12V DC motor" is the "DC motor 6-12 V".
 */
function namesItAll(item: ItemSummary, words: string[]): boolean {
  const forms = new Set(words.flatMap((word) => wordForms(word)));
  const tokens = splitSuffixes(degreeSign(item.name))
    .toLowerCase()
    .split(WORD_SPLIT)
    .filter(Boolean);
  return tokens.every(
    (token, i) =>
      !LETTERS_ONLY.test(token) ||
      NEUTRAL_WORDS.has(token) ||
      UNIT_WORDS.has(token) ||
      isBoundUnit(tokens, i) ||
      wordForms(token).some((form) => forms.has(form)),
  );
}

/** What each item carries (see `itemSizes`), with the product codes of its supplier links. */
async function sizeSets(
  db: Database,
  summaries: ItemSummary[],
): Promise<Map<string, ItemSizes>> {
  const sets = new Map<string, ItemSizes>();
  if (summaries.length === 0) return sets;
  const links = await db
    .select({ itemId: supplierLinks.itemId, code: supplierLinks.productCode })
    .from(supplierLinks)
    .where(
      inArray(
        supplierLinks.itemId,
        summaries.map((s) => s.id),
      ),
    );
  const codes = new Map<string, string[]>();
  for (const link of links) {
    if (link.code)
      codes.set(link.itemId, [...(codes.get(link.itemId) ?? []), link.code]);
  }
  for (const item of summaries) {
    sets.set(item.id, itemSizes(item, codes.get(item.id) ?? []));
  }
  return sets;
}

const hasAll = (z: ItemSizes | undefined, sizes: QuerySize[]) =>
  sizes.every((size) => carries(z, size.key));

/**
 * The line names the item only by a later dimension of a group: it hits one
 * and none of the item's first dimensions ("3mm magnet" and the 6×3 mm
 * magnet). That is a thickness or a length, not the part. Returns that size.
 */
function onlyLater(
  z: ItemSizes | undefined,
  sizes: QuerySize[],
): QuerySize | undefined {
  if (!z || sizes.some((size) => z.first.has(size.key))) return undefined;
  return sizes.find(
    (size) =>
      z.later.has(size.key) &&
      !z.first.has(size.key) &&
      !z.ordinary.has(size.key),
  );
}

type Sized = { item: ItemSummary; sizes: ItemSizes };

/** The items among `summaries` that carry every one of `sizes`, with what they carry. */
async function carrying(
  db: Database,
  summaries: ItemSummary[],
  sizes: QuerySize[],
): Promise<Sized[]> {
  const sets = await sizeSets(db, summaries);
  const out: Sized[] = [];
  for (const item of summaries) {
    const z = sets.get(item.id);
    if (z && hasAll(z, sizes)) out.push({ item, sizes: z });
  }
  return out;
}

/** The text a size is looked up by in names, specs, tags and codes: "2.5mm" is "2.5", "6-32x1/2" is "6-32", "#6" is "6". */
function needleOf(key: string): string {
  const thread = /^([\d/]+-\d+)x/.exec(key)?.[1] ?? key;
  return thread.replace(NUMBER_UNIT, "$1").replace(/^#/, "");
}

const likeEscape = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/** Up to 300 not-archived items whose text holds the first size, wherever the words of the query point. */
async function itemsLikeSize(
  db: Database,
  size: QuerySize | undefined,
): Promise<ItemSummary[]> {
  if (!size) return [];
  const pattern = `%${likeEscape(needleOf(size.key))}%`;
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        sql`${items.archivedAt} is null`,
        sql`(lower(${items.name}) like ${pattern}
          or lower(coalesce(${items.spec}, '')) like ${pattern}
          or lower(coalesce(${items.material}, '')) like ${pattern}
          or lower(array_to_string(${items.tags}, ' ')) like ${pattern}
          or exists (select 1 from supplier_links sl where sl.item_id = ${items.id} and lower(sl.product_code) like ${pattern}))`,
      ),
    )
    .orderBy(asc(items.name))
    .limit(300);
  return getItemSummaries(
    db,
    rows.map((r) => r.id),
  );
}

/**
 * Up to 300 not-archived items whose text holds the longest describing word
 * (its singular form): every item the words can fit, whatever the search finds.
 */
async function itemsLikeWords(
  db: Database,
  words: string[],
): Promise<ItemSummary[]> {
  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  if (!longest || longest.length < 3) return [];
  const stem = singularForms(longest).at(-1) ?? longest;
  const pattern = `%${likeEscape(stem)}%`;
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        sql`${items.archivedAt} is null`,
        sql`lower(concat_ws(' ', ${items.name}, ${items.material}, ${items.category}, ${items.brand}, array_to_string(${items.tags}, ' '), ${items.spec})) like ${pattern}`,
      ),
    )
    .orderBy(asc(items.name))
    .limit(300);
  return getItemSummaries(
    db,
    rows.map((r) => r.id),
  );
}

/** Items that carry every size. */
async function itemsWithSizes(
  db: Database,
  sizes: QuerySize[],
): Promise<Sized[]> {
  return carrying(db, await itemsLikeSize(db, sizes[0]), sizes);
}

/** The query's words without its sizes, number words and units: what the text search can use to find near misses. */
function wordsOnly(text: string): string {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(
      (w) =>
        w.length >= 2 &&
        !/\d/.test(w) &&
        !NEUTRAL_WORDS.has(w) &&
        !NUMBER_WORDS.includes(w) &&
        !QUANTITY_WORDS.has(w) &&
        !UNIT_WORDS.has(w),
    )
    .join(" ");
}

function dedupe(summaries: ItemSummary[]): ItemSummary[] {
  const seen = new Set<string>();
  return summaries.filter((s) => !seen.has(s.id) && seen.add(s.id));
}

function fromIds(ids: string[], summaries: ItemSummary[]): Resolution {
  if (ids.length === 1 && ids[0]) return { kind: "item", itemId: ids[0] };
  return ambiguous(summaries, "several_matches");
}

/** What the text search finds for the query, then for its words alone: the nearest items, best first. */
async function nearest(
  db: Database,
  text: string,
  rest: string,
  found: ItemSummary[] | undefined,
): Promise<ItemSummary[]> {
  const first =
    found ?? (await searchItems(db, { query: text, limit: 20 })).items;
  const words = wordsOnly(rest);
  const second =
    words !== "" && words !== text.toLowerCase()
      ? (await searchItems(db, { query: words, limit: 20 })).items
      : [];
  return dedupe([...first, ...second]).slice(0, 3);
}

/** The first size no item carries, as the line wrote it; with every size alone carried, all of them. */
async function sizeNobodyHas(
  db: Database,
  sizes: QuerySize[],
): Promise<string | null> {
  for (const size of sizes) {
    if ((await itemsWithSizes(db, [size])).length === 0) return size.label;
  }
  return sizes.length > 0 ? sizes.map((s) => s.label).join(", ") : null;
}

/** The first size none of the candidates carries, else the first the best one lacks. */
function sizeLacking(
  candidates: ItemSummary[],
  sets: Map<string, ItemSizes>,
  sizes: QuerySize[],
): string | null {
  const none = sizes.find(
    (size) => !candidates.some((c) => carries(sets.get(c.id), size.key)),
  );
  const first = candidates[0];
  const some = sizes.find(
    (size) => !carries(sets.get(first?.id ?? ""), size.key),
  );
  return (none ?? some)?.label ?? null;
}

type Judged = {
  item: ItemSummary;
  hits: number;
  /** Words of the line that are a typo away from a word of the item. */
  near: number;
  /** Every describing word of the line is a whole word of the item. */
  fits: boolean;
  /** The line hits the item only on a later dimension (see `onlyLater`). */
  later: QuerySize | undefined;
};

/**
 * How well each kind of match ranks in the full-query search: a short code
 * first, then a product code or a remembered barcode (one rank: both are a
 * number printed on the packet), then a spec, the text and a similar name.
 */
const MATCH_RANK: Record<MatchKind, number> = {
  code: 0,
  product_code: 1,
  barcode: 1,
  spec: 2,
  text: 3,
  similar: 4,
};

/** More words fit first; then an item that is not only hit on a later dimension. */
const byFit = (a: Judged, b: Judged) =>
  b.hits - a.hits || b.near - a.near || Number(!!a.later) - Number(!!b.later);

/**
 * The line fits several items equally, or none of them: the one reason and
 * the candidates that go with it. `judged` holds items that carry every size.
 */
function noneFits(judged: Judged[]): Resolution {
  const ranked = [...judged].sort(byFit);
  const top = ranked[0];
  if (!top) return missing([], "nothing_matches");
  const blocked = !!top.later;
  const same = ranked.filter(
    (j) => !!j.later === blocked && j.hits === top.hits && j.near === top.near,
  );
  const candidates = same.map((j) => j.item);
  return blocked
    ? ambiguous(candidates, "other_dimension", top.later?.label ?? null)
    : ambiguous(candidates, "different_description");
}

/**
 * Items of `pool` that fit every word and carry the line's first size but lack
 * another size it names, best-ranked first, and the first size they lack.
 */
async function lackingASize(
  db: Database,
  pool: ItemSummary[],
  words: string[],
  sizes: QuerySize[],
): Promise<{ items: ItemSummary[]; size: string } | null> {
  const [first] = sizes;
  if (!first || words.length === 0) return null;
  const withFirst = await carrying(
    db,
    pool.filter((item) => fitWords(words, item).unfit.length === 0),
    [first],
  );
  const lacking = withFirst.filter(
    (c) => !onlyLater(c.sizes, [first]) && !hasAll(c.sizes, sizes),
  );
  const [best] = lacking;
  const size = sizes.find((s) => !carries(best?.sizes, s.key));
  return best && size
    ? { items: lacking.map((c) => c.item), size: size.label }
    : null;
}

/** The item has the number in some other unit ("6in" for a bare 6). */
const carriesInAnotherUnit = (z: ItemSizes | undefined, number: string) =>
  !!z &&
  [z.first, z.later, z.ordinary].some((set) =>
    [...set].some(
      (key) =>
        key.startsWith(number) && /^\p{L}+$/u.test(key.slice(number.length)),
    ),
  );

/**
 * Items that fit every word and carry the line's sizes, except that a bare
 * number is in another unit for them ("bracket 6" and a "6×8 in" bracket), and
 * the first bare size of the line.
 */
async function inAnotherUnit(
  db: Database,
  pool: ItemSummary[],
  words: string[],
  sizes: QuerySize[],
): Promise<{ items: ItemSummary[]; size: string } | null> {
  const bare = sizes.filter((size) => BARE_NUMBER.test(size.key));
  if (words.length === 0 || bare.length === 0) return null;
  const fit = pool.filter((item) => fitWords(words, item).unfit.length === 0);
  const sets = await sizeSets(db, fit);
  const mates = fit.filter((item) => {
    const z = sets.get(item.id);
    return sizes.every(
      (size) =>
        carries(z, size.key) ||
        (BARE_NUMBER.test(size.key) && carriesInAnotherUnit(z, size.key)),
    );
  });
  const [first] = mates;
  const lacking = bare.find(
    (size) => !carries(sets.get(first?.id ?? ""), size.key),
  );
  return first && lacking ? { items: mates, size: lacking.label } : null;
}

/** From the items that fit every word and carry every size: the one that wins, or the several that tie. */
function fromFitting(fitting: ItemSummary[], found: ItemSummary[]): Resolution {
  // Ranks come from the full-query search only (an exact name beats a similar
  // one). An item that search did not rank counts as a tie, so then they all
  // tie; ranks of other searches are never compared with them.
  const rankOf = new Map(found.map((s) => [s.id, s.match]));
  const ranks = fitting.map((s) => {
    const match = rankOf.get(s.id) ?? null;
    return match === null ? null : MATCH_RANK[match];
  });
  // Only a short code or a product code typed as the whole query beats the
  // others: an item whose spec is exactly the query ("M4") fits no better than
  // one whose first dimension it is ("M4×6").
  const best = ranks.includes(null) ? null : Math.min(...(ranks as number[]));
  const tied =
    best === null || best > MATCH_RANK.product_code
      ? fitting
      : fitting.filter((_, i) => ranks[i] === best);
  const [only] = tied;
  if (tied.length === 1 && only) return { kind: "item", itemId: only.id };
  return ambiguous(tied, "several_matches");
}

/**
 * A group with a fraction and a unit, which is no spec token ("1/4 x 2 in",
 * "1/2 x 12\""): the dimensions and the unit as the prepared line wrote them.
 */
const FRACTION_GROUP =
  /(?<![\p{L}\p{N}.#/-])(\d+(?:\.\d+)?(?:\/\d+)?(?:\s*x\s*\d+(?:\.\d+)?(?:\/\d+)?)+)\s*(mm|cm|m|in|ft|"|')(?![\p{L}\p{N}])/iu;

/**
 * The reason's size when it is part of a group with a fraction ("1/4 in x 2")
 * is the whole group in one form, as "8mm x 3" already gives "8×3 mm":
 * "1/4×2 in".
 */
function wholeGroupSize(prepared: string, size: string | null): string | null {
  const group = FRACTION_GROUP.exec(prepared);
  if (!group?.[1] || !group[2] || !group[1].includes("/") || size === null) {
    return size;
  }
  const dims = group[1].split(/\s*x\s*/iu);
  const known = new Set(dims.map(canonicalSize));
  const parts = size.split(", ");
  const inside = parts.every((part) =>
    known.has(canonicalSize(/^[\d./]+/u.exec(part)?.[0] ?? "")),
  );
  return inside ? `${dims.join("×")} ${unitOfText(group[2])}` : size;
}

async function resolveLine(
  db: Database,
  line: AvailabilityInput["lines"][number],
): Promise<Resolution> {
  const resolution = await sureOfCommas(
    db,
    line,
    await resolveLineAsWritten(db, line),
  );
  if (
    line.query &&
    (resolution.kind === "missing" || resolution.kind === "ambiguous") &&
    (resolution.reason.kind === "size_not_found" ||
      resolution.reason.kind === "size_not_carried")
  ) {
    const size = wholeGroupSize(
      prepareQuery(line.query),
      resolution.reason.size,
    );
    return { ...resolution, reason: { ...resolution.reason, size } };
  }
  return resolution;
}

/** Six letters and digits with an optional dash in the middle: the shape of a label code. */
const LABEL_CODE_QUERY = /^[0-9a-z]{3}-?[0-9a-z]{3}$/iu;

/**
 * A token with a comma straight between two digits ("M2,5", "1,75",
 * "608,625"); a comma or a full stop that ends it is punctuation.
 */
const COMMA_BETWEEN_DIGITS =
  /[\p{L}\p{N}.]*\d,\d(?:[\p{L}\p{N}]|[.,](?=[\p{L}\p{N}]))*/gu;
/** The digits and commas of such a token ("2,5" of "M2,5x8"). */
const COMMA_DIGITS = /\d+(?:,\d+)+/u;

/**
 * A comma straight between two digits may be a decimal comma ("M2,5" for
 * M2.5), a thousands separator or two numbers, and the sizes are read as two
 * numbers ("M2" and "5"). So a line with such a token that its query resolved
 * is sure only when the item writes the same digits and comma in its name or
 * spec ("Machine screw M2,5×10"; the "2,5" inside "12,5" is not the same);
 * otherwise the item is a candidate: "M2,5 pan head screw" is not the M2×5
 * screw. A count the line wrote after a comma is gone by then ("hex nut M3,4
 * pcs"), and a line that names the item by `itemId` or `productCode` is not
 * read at all.
 */
async function sureOfCommas(
  db: Database,
  line: AvailabilityInput["lines"][number],
  resolution: Resolution,
): Promise<Resolution> {
  if (
    resolution.kind !== "item" ||
    !line.query ||
    line.itemId ||
    line.productCode
  ) {
    return resolution;
  }
  const tokens = prepareQuery(line.query).match(COMMA_BETWEEN_DIGITS);
  if (!tokens) return resolution;
  const [item] = await getItemSummaries(db, [resolution.itemId]);
  if (!item) return resolution;
  const text = `${item.name} ${item.spec ?? ""}`;
  const unwritten = tokens.find((token) => {
    const digits = COMMA_DIGITS.exec(token)?.[0];
    return (
      !digits ||
      !new RegExp(`(?<![\\p{N},.])${digits}(?![,.]?\\p{N})`, "u").test(text)
    );
  });
  return unwritten
    ? ambiguous([item], "size_not_carried", unwritten)
    : resolution;
}

async function resolveLineAsWritten(
  db: Database,
  line: AvailabilityInput["lines"][number],
): Promise<Resolution> {
  // 1. Explicit item: an id or a short code. One that matches nothing is not
  // an error here, the line goes on with its product code or query, if any.
  if (line.itemId) {
    const id = await resolveItemId(db, line.itemId);
    if (id) return { kind: "item", itemId: id };
  }

  // 1b. A query that is nothing but an item's label code names that item, as
  // an itemId does (R23): the code is matched whole, before any word or size
  // of it is read.
  if (line.query && LABEL_CODE_QUERY.test(line.query.trim())) {
    const id = await resolveItemId(db, line.query);
    if (id) return { kind: "item", itemId: id };
  }

  // 1c. A query that is nothing but a barcode the owner remembered (a 13-digit
  // number would otherwise be read as a size). The carriers are the items that
  // remember it and the items that carry it as a store code: one is that item,
  // several are several matches, as a given product code resolves. With none,
  // the line goes on as it always did.
  if (line.query) {
    const written = line.query.trim();
    const read = barcodeKey(written);
    if (read.ok) {
      const ids = [
        ...new Set([
          ...(await itemsCarryingKey(db, read.key)),
          ...(await itemsByProductCode(db, written)),
        ]),
      ];
      if (ids.length > 0) {
        return fromIds(ids, await getItemSummaries(db, ids));
      }
    }
  }

  // 2. Product code. A given productCode resolves the line by itself. A code
  // found in the text resolves it only when the rest of the line fits that
  // item (its words and sizes); otherwise the line is ambiguous.
  const codes = [
    line.productCode,
    line.query ? extractProductCode(line.query) : null,
  ].filter((c): c is string => !!c);
  for (const code of codes) {
    const ids = await itemsByProductCode(db, code);
    if (ids.length > 0) {
      const summaries = await getItemSummaries(db, ids);
      if (code === line.productCode || !line.query) {
        return fromIds(ids, summaries);
      }
      // A code read from the query: the rest of the query must fit the item.
      const restText = prepareQuery(line.query.split(code).join(" "));
      const restWords = describingWords(restText);
      const { sizes: restSizes, count: restCount } = querySizes(restText);
      const sets = await sizeSets(db, summaries);
      const counted = afterCount(
        numbersBeforeWords(restText, restCount, restWords, restSizes),
        summaries.filter(
          (s) =>
            fitWords(restWords, s).unfit.length === 0 &&
            hasAll(sets.get(s.id), restSizes),
        ),
        restWords,
        restSizes,
      );
      if (counted.ambiguous) return counted.ambiguous;
      const fit = counted.kept;
      if (fit.length > 0)
        return fromIds(
          fit.map((s) => s.id),
          fit,
        );
      const lacking = sizeLacking(summaries, sets, restSizes);
      return lacking
        ? ambiguous(summaries, "size_not_carried", lacking)
        : ambiguous(summaries, "different_description");
    }
  }

  if (!line.query) {
    return missing(
      [],
      line.productCode ? "unknown_product_code" : "unknown_item_id",
    );
  }

  // From here on sizes are hard evidence: an item is accepted only when it
  // carries every size the query names, and words are strict: every
  // describing word of the query must be a whole word of the item's text.
  let text = prepareQuery(line.query);
  for (const m of [...text.matchAll(CODE_PREFIX)]) {
    if ((await itemsByProductCode(db, m[1] ?? "")).length > 0) {
      text = text.replace(m[0], m[1] ?? "");
    }
  }
  if (text === "") return missing([], "nothing_matches");
  const spec = findSpec(text);
  const rest = without(text, spec);
  const { sizes, count } = querySizes(
    rest,
    spec !== undefined && /^\s*\d+\s+$/u.test(text.slice(0, spec.index)),
  );
  const words = describingWords(rest);

  // 3. Spec token. It names the whole group of dimensions.
  if (spec) {
    const exact = spec.designation
      ? await itemsByDesignation(db, spec.designation)
      : await itemsBySpec(db, normaliseSpec(spec.text));
    const elsewhere = () =>
      spec.designation
        ? itemsWithDesignation(db, spec.designation)
        : itemsWithGroup(db, normaliseSpec(spec.text));
    // No item has it as its whole spec, or none that has it fits the words: the
    // items that write the group or the designation in their name, tags or a
    // longer spec ("Fan 30mm", "12 V 0.2 A 30x30x10", "Hex bolt 3/8-16×2") are
    // looked at too, so "fuse holder 5x20" finds the holder "5x20 mm in-line"
    // next to fuses whose spec is "5x20 mm". An item with the whole spec that
    // fits the words still wins.
    let ids = exact;
    if (exact.length === 0) {
      ids = await elsewhere();
    } else if (
      !(await getItemSummaries(db, exact)).some(
        (s) => fitWords(words, s).unfit.length === 0,
      )
    ) {
      ids = [...new Set([...exact, ...(await elsewhere())])];
    }
    // No item has that size: never an item, only the nearest ones to show.
    if (ids.length === 0) {
      return missing(
        await nearest(db, text, rest, undefined),
        "size_not_found",
        formatSpec(spec.text),
      );
    }
    const withSpec = await getItemSummaries(db, ids);
    const sets = sizes.length > 0 ? await sizeSets(db, withSpec) : null;
    const fitting = sets
      ? withSpec.filter((s) => hasAll(sets.get(s.id), sizes))
      : withSpec;
    // The spec alone is not enough when the query also says what the part is:
    // "M4 x 10 nylon spacer" is not the M4×10 screw. When the words do not fit,
    // the item is still the only thing with that spec: report it as a
    // candidate and let the caller decide ("M3x23 bolt" may well be the
    // "Socket cap screw M3x23" on the shelf), rather than say nothing is
    // there. The same when it lacks another size the query names.
    const judge = (item: ItemSummary): Judged => {
      const { hits, unfit, near } = fitWords(words, item);
      return { item, hits, near, fits: unfit.length === 0, later: undefined };
    };
    if (fitting.length === 0) {
      const ranked = withSpec.map(judge).sort(byFit);
      const top = ranked[0];
      return ambiguous(
        ranked
          .filter((j) => j.hits === top?.hits && j.near === top?.near)
          .map((j) => j.item),
        "size_not_carried",
        sets ? sizeLacking(withSpec, sets, sizes) : null,
      );
    }
    const judged = fitting.map(judge);
    const counted = afterCount(
      numbersBeforeWords(rest, count, words, sizes),
      judged.filter((j) => j.fits).map((j) => j.item),
      words,
      sizes,
    );
    if (counted.ambiguous) return counted.ambiguous;
    const fits = counted.kept;
    if (fits.length === 1 && fits[0]) {
      return { kind: "item", itemId: fits[0].id };
    }
    if (fits.length > 1) return ambiguous(fits, "several_matches");
    return noneFits(judged);
  }

  // 4. Full text, then trigram, on the words. With sizes, the items that
  // carry them are looked at too, whatever their words. Only items that carry
  // every size count, and the words decide among them.
  if (sizes.length === 0 && words.length === 0) {
    return missing([], "nothing_matches");
  }
  // A count that opens the line is not searched for.
  const searchText = count === null ? text : text.replace(/^\s*\d+\s+/, "");
  const { items: found } = await searchItems(db, {
    query: searchText,
    limit: 20,
  });
  let pool: ItemSummary[] = dedupe([
    ...found,
    ...(await itemsLikeWords(db, words)),
  ]);
  if (sizes.length > 0) {
    const wordQuery = wordsOnly(text);
    const byWords =
      wordQuery !== "" && wordQuery !== text.toLowerCase()
        ? (await searchItems(db, { query: wordQuery, limit: 20 })).items
        : [];
    pool = dedupe([
      ...found,
      ...byWords,
      ...(await itemsLikeSize(db, sizes[0])),
    ]);
  }
  const sized = sizes.length > 0 ? await carrying(db, pool, sizes) : null;
  const judged: Judged[] = (
    sized ?? pool.map((item) => ({ item, sizes: undefined }))
  ).map(({ item, sizes: z }) => {
    const { hits, unfit, near } = fitWords(words, item);
    return {
      item,
      hits,
      near,
      fits:
        unfit.length === 0 && (!onlyAnEnd(z, sizes) || namesItAll(item, words)),
      later: onlyLater(z, sizes),
    };
  });

  const counted = afterCount(
    numbersBeforeWords(rest, count, words, sizes),
    judged.filter((j) => j.fits && !j.later).map((j) => j.item),
    words,
    sizes,
  );
  if (counted.ambiguous) return counted.ambiguous;
  const fitting = counted.kept;
  if (fitting.length > 0) {
    const resolution = fromFitting(fitting, found);
    // A bare integer that opens the line is a count ("8 screws"), but it may
    // also be a length or a thread pitch of the one item it resolves to ("23
    // screw", "20 bolt"): then the line is not sure.
    if (resolution.kind === "item" && count !== null && sizes.length === 0) {
      const onlyItem = fitting.find((s) => s.id === resolution.itemId);
      const z = onlyItem
        ? (await sizeSets(db, [onlyItem])).get(onlyItem.id)
        : undefined;
      if (onlyItem && z?.doubt.has(count)) {
        return ambiguous(
          [onlyItem],
          z.later.has(count) ? "other_dimension" : "size_not_carried",
          count,
        );
      }
    }
    return resolution;
  }
  // An item hit only on a later dimension is a candidate when the words say
  // something about it ("3mm magnet"); with none of the words fitting it
  // ("4 mm hex driver" and a 5×4 insert) it is just another part.
  const relevant = judged.filter(
    (j) => !j.later || j.hits > 0 || words.length === 0,
  );
  if (relevant.length > 0) {
    const none = noneFits(relevant);
    if (
      none.kind === "ambiguous" &&
      none.reason.kind === "different_description" &&
      sizes.length > 1
    ) {
      // No item has both the sizes and the words. First offer the items that
      // have every word and the first size but lack another size ("M3 hex
      // nut, need 12": the M3 hex nut has no 12), then those that carry the
      // sizes under another description.
      const lacking = await lackingASize(db, pool, words, sizes);
      if (lacking) {
        return ambiguous(
          dedupe([...lacking.items, ...none.candidates]),
          "size_not_carried",
          lacking.size,
        );
      }
    }
    if (
      none.kind === "ambiguous" &&
      (none.reason.kind === "different_description" ||
        none.reason.kind === "other_dimension")
    ) {
      // A bare number is millimetres or no unit (R10): "bracket 6" is not
      // the 6 in bracket, but that bracket is the item to look at.
      const mates = await inAnotherUnit(db, pool, words, sizes);
      if (mates) {
        return ambiguous(
          dedupe([...mates.items, ...none.candidates]),
          "size_not_carried",
          mates.size,
        );
      }
    }
    return none;
  }
  if (sizes.length === 0) return missing([], "nothing_matches");
  return missing(
    await nearest(db, text, rest, found),
    "size_not_found",
    await sizeNobodyHas(db, sizes),
  );
}

/** Checks a list of needs against stock. Never throws for an unknown item: that line is "missing". */
export async function checkAvailability(
  db: Database,
  input: AvailabilityInput,
): Promise<AvailabilityResult> {
  const parsed = availabilityInputSchema.safeParse(input);
  if (!parsed.success) throw validationFromZod(parsed.error);
  const { lines } = parsed.data;

  const resolutions: Resolution[] = [];
  for (const line of lines) {
    resolutions.push(await resolveLine(db, line));
  }

  const resolvedIds = [
    ...new Set(
      resolutions.flatMap((r) => (r.kind === "item" ? [r.itemId] : [])),
    ),
  ];
  const candidateIds = [
    ...new Set(
      resolutions.flatMap((r) =>
        r.kind === "ambiguous" || r.kind === "missing"
          ? r.candidates.map((c) => c.id)
          : [],
      ),
    ),
  ];
  const summaries = new Map<string, ItemSummary>();
  for (const s of await getItemSummaries(db, [
    ...new Set([...resolvedIds, ...candidateIds]),
  ])) {
    summaries.set(s.id, s);
  }

  const stockRows =
    resolvedIds.length === 0
      ? []
      : await db
          .select({
            itemId: stock.itemId,
            locationId: stock.locationId,
            qty: stock.qty,
          })
          .from(stock)
          .where(inArray(stock.itemId, resolvedIds))
          .orderBy(desc(stock.qty), asc(stock.locationId));
  const infos = await locationInfo(
    db,
    stockRows.map((r) => r.locationId),
  );
  const linkRows =
    resolvedIds.length === 0
      ? []
      : await db
          .select()
          .from(supplierLinks)
          .where(inArray(supplierLinks.itemId, resolvedIds))
          .orderBy(
            desc(supplierLinks.isPrimary),
            asc(supplierLinks.createdAt),
            asc(supplierLinks.id),
          );
  const primaryLink = new Map<string, (typeof linkRows)[number]>();
  for (const link of linkRows) {
    if (!primaryLink.has(link.itemId)) primaryLink.set(link.itemId, link);
  }

  // One item can be needed by several lines; check the sum, not each line alone.
  const totalNeeds = new Map<string, number>();
  lines.forEach((line, index) => {
    const resolution = resolutions[index];
    if (resolution?.kind === "item") {
      totalNeeds.set(
        resolution.itemId,
        (totalNeeds.get(resolution.itemId) ?? 0) + line.quantity,
      );
    }
  });

  const summary = { ok: 0, short: 0, missing: 0, ambiguous: 0, total: 0 };
  const result: AvailabilityLine[] = lines.map((line, index) => {
    const resolution: Resolution = resolutions[index] ?? {
      kind: "missing",
      candidates: [],
      reason: { kind: "nothing_matches", size: null },
    };
    const base = {
      index,
      query: line.query ?? null,
      productCode: line.productCode ?? null,
      requestedItemId: line.itemId ?? null,
      note: line.note ?? null,
      need: line.quantity,
    };
    let out: AvailabilityLine;
    if (resolution.kind === "item") {
      const item = summaries.get(resolution.itemId);
      const rows = stockRows.filter((r) => r.itemId === resolution.itemId);
      const have = rows.reduce((sum, r) => sum + r.qty, 0);
      const totalNeed = totalNeeds.get(resolution.itemId) ?? line.quantity;
      const status: AvailabilityStatus = have >= totalNeed ? "ok" : "short";
      const link = primaryLink.get(resolution.itemId);
      out = {
        ...base,
        status,
        itemId: resolution.itemId,
        code: item?.code ?? null,
        name: item?.name ?? null,
        spec: item?.spec ?? null,
        have,
        totalNeed,
        locations: rows.map((r) => ({
          path: infos.get(r.locationId)?.path ?? "?",
          code: infos.get(r.locationId)?.code ?? null,
          quantity: r.qty,
        })),
        candidates: [],
        reason: null,
        reorder:
          status === "short" && link
            ? {
                url: link.url,
                productCode: link.productCode,
                packQty: link.packQty,
                packsToBuy: link.packQty
                  ? Math.ceil((totalNeed - have) / link.packQty)
                  : null,
              }
            : null,
      };
    } else {
      out = {
        ...base,
        status: resolution.kind,
        itemId: null,
        code: null,
        name: null,
        spec: null,
        have: 0,
        totalNeed: line.quantity,
        locations: [],
        candidates: resolution.candidates.slice(0, 3).map((c) => ({
          itemId: c.id,
          code: c.code,
          name: c.name,
          spec: c.spec,
          quantity: c.quantity,
          path: c.locationPath,
        })),
        reason: resolution.reason,
        reorder: null,
      };
    }
    summary[out.status] += 1;
    summary.total += 1;
    return out;
  });

  return { lines: result, summary };
}
