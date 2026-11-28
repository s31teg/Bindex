/**
 * Reads a supplier product code and a pack size out of a product name such as
 * "Heat-Insert Nut (20PCS) - AB012" or "(10PCS)AB030".
 *
 * A code is two or three capital letters, an optional hyphen, then letters or
 * digits ending in a digit ("AB012", "ABC-12"), optionally preceded by one
 * capital letter and a hyphen ("B-ZC003"). It is the shop's code only when
 * something says so: it is the whole text, it follows a separator, a closing
 * bracket, a pack count or a "Model:" or "Part No:" label, it ends the line
 * after a comma, or it opens a line before a size ("AA175 M4x10 ..."). A part
 * number that ends a description with nothing before it ("Stepper Driver
 * TMC2209", "Timing Belt GT2") belongs to the name. A hyphen glued to the code
 * ("(10PCS) -AA003") is a separator, but only after whitespace, a closing
 * bracket or a pack token ("(12PCS)-PJ001", "10PCS-AB012"): "GT2-AB012" is not.
 * When a name holds several, the last one wins: shops put the code at the end.
 */

import { partNameFits } from "./labels/fit";

// --- Printed lines in other forms of writing ---------------------------------------------

/** CJK brackets and stops with an ASCII form; the full-width block is mapped by code point. */
const CJK_PUNCTUATION: Readonly<Record<string, string>> = {
  "\u3010": "(",
  "\u3011": ")",
  "\u3014": "(",
  "\u3015": ")",
  "\u3016": "(",
  "\u3017": ")",
  "\u300c": "(",
  "\u300d": ")",
  "\u300e": "(",
  "\u300f": ")",
  "\u300a": "(",
  "\u300b": ")",
  "\u3001": ",",
  "\u3002": ".",
};

/**
 * A printed line with its full-width forms written as ASCII: "（10ＰＣＳ）"
 * and "【10PCS】" become "(10PCS)", "，" a comma, "：" a colon. Every character
 * maps to one character, so a position found in the result is the same in the
 * text it came from.
 */
export function asciiForms(text: string): string {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0xff01 && code <= 0xff5e) {
      out += String.fromCharCode(code - 0xfee0);
    } else if (code === 0x3000) {
      out += " ";
    } else {
      out += CJK_PUNCTUATION[char] ?? char;
    }
  }
  return out;
}

const PRODUCT_CODE =
  /(?<=^|[^A-Za-z0-9-]|\s-|[)\]]-|\d[Pp][Cc][Ss]?-|\d[Pp]ieces?-)((?:[A-Z]-)?[A-Z]{2,3}-?[A-Z0-9]*\d)(?![A-Za-z0-9])/g;

/**
 * Text before a code that marks it as the shop's code rather than part of the
 * product's description: a separator ("- ", "– ", ":", "|", "/", "#", an
 * opening bracket), a closing bracket ("(10PCS)AB030", "(10PCS) AB030"), a
 * pack count ("10pcs AB030") or a "Model:", "Part No:" or "SKU:" label.
 * A code that follows none of these belongs to the name: "Stepper Driver
 * TMC2209", "Connector XT60" and "Timing Belt GT2" name a part, and the same
 * line with a "(2PCS)" after it must give the same name.
 */
const CODE_LEAD =
  /(?:[-\u2013\u2014:|/#([]|[)\]]|\d\s*(?:pcs?|pieces?|pce|st(?:ü|ue|u)ck|stk|packs?)(?:\s*\/\s*(?:bag|pack|box|set|lot|pkt)s?)?|\b(?:pack|box|bag|set)\s+of\s+\d{1,5}|\b(?:model|(?:part|item|product)\s*(?:no\.?|number|code)|sku)\s*[:#]?)\s*$/i;
/** Nothing but whitespace, closing brackets and punctuation follows. */
const CODE_TRAIL = /^[\s)\].,;]*$/;

/**
 * A code at the very start of a line, followed by a thread or a measurement
 * with more than one dimension ("AA175 M4x10 BHCS Machine Screw"): a shop
 * puts its code first. It needs three digits or a hyphen, so "GT2 6mm Belt"
 * and "MK8 M3x8 Nozzle" keep their names.
 */
/** A standard, not a shop: "DIN912 M3x10 Socket Head Cap Screw" has no code in front. */
const STANDARD_BODY = /^(?:DIN|ISO|JIS|ANSI|ASTM|EN|NEMA)/;
const LEADING_CODE_THEN_SIZE = /^\s*((?:[A-Z]-)?[A-Z]{2,3}-?[A-Z0-9]*\d)\s+/;

/** Where every product code in a text starts, and the code itself, in order. */
function productCodeSpans(text: string): { code: string; index: number }[] {
  const found: { code: string; index: number }[] = [];
  const leading = LEADING_CODE_THEN_SIZE.exec(text);
  const lead = leading?.[1];
  if (
    leading &&
    lead &&
    (/\d{3}/.test(lead) || lead.includes("-")) &&
    !STANDARD_BODY.test(lead)
  ) {
    const first = sizeTokens(text.slice(leading[0].length))[0];
    if (first && first.index === 0 && (first.thread || first.dimensions > 1)) {
      found.push({ code: lead, index: leading[0].indexOf(lead) });
    }
  }
  for (const match of text.matchAll(PRODUCT_CODE)) {
    const code = match[1];
    if (!code || found.some((other) => other.index === match.index)) continue;
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + code.length);
    // A code that is the whole text ("AB012") is a code; one that ends a
    // description is a code only when a separator or a label says so.
    const alone = before.trim() === "" && CODE_TRAIL.test(after);
    // After a comma only when the code ends the line: "Machine Screw, Pack of
    // 10, AA175" has a code, "Stepper Driver, TMC2209 Silent Module" a model.
    const afterComma = /,\s*$/.test(before) && CODE_TRAIL.test(after);
    if (alone || afterComma || CODE_LEAD.test(before)) {
      found.push({ code, index: match.index });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

/** Where the last product code in a text starts, and the code itself. */
function productCodeSpan(text: string): { code: string; index: number } | null {
  return productCodeSpans(asciiForms(text)).at(-1) ?? null;
}

export function extractProductCode(text: string): string | null {
  return productCodeSpan(text)?.code ?? null;
}

/** A word for one piece: "pcs", "pieces", "Stück", "stk". */
const COUNT_UNIT = "(?:pcs?|pieces?|pce|st(?:ü|ue|u)ck|stk)";

const PACK_PATTERNS = [
  // "(20PCS)", "( 20 pcs )", "(50 Stück)"
  new RegExp(String.raw`\(\s*(\d{1,5})\s*${COUNT_UNIT}\s*\)`, "i"),
  // "(Pack of 10)"
  /\(\s*(?:pack|box|bag|set)\s+of\s+(\d{1,5})\s*\)/i,
  // "10 pcs/bag", "50Pcs/Lot"
  new RegExp(
    String.raw`(?<![A-Za-z0-9])(\d{1,5})\s*${COUNT_UNIT}\s*\/\s*(?:bag|pack|box|set|pkt|lot)s?(?![A-Za-z])`,
    "i",
  ),
  // "20 pcs", "20PCS"
  new RegExp(
    String.raw`(?<![A-Za-z0-9])(\d{1,5})\s*${COUNT_UNIT}(?![A-Za-z])`,
    "i",
  ),
  // "Pack of 10"
  /(?<![A-Za-z0-9])(?:pack|box|bag|set)\s+of\s+(\d{1,5})(?![A-Za-z0-9])/i,
  // "Qty: 50", "Quantity 50"
  /(?<![A-Za-z0-9])(?:qty|quantity)\s*[:.=]?\s*(\d{1,5})(?![A-Za-z0-9])/i,
  // "4-Pack", "2 Pack", "50 Packs"
  /(?<![A-Za-z0-9.])(\d{1,5})\s?-?\s?packs?(?![A-Za-z])/i,
  // "10个": the Chinese measure word for a piece
  /(?<![A-Za-z0-9])(\d{1,5})\s*[\u4e2a\u500b]/,
];

/**
 * A count of pairs ("(5 Pairs)", "5 Pairs"). It is left out of a name like
 * any count, but it is not a pack size: a pair is two pieces.
 */
const PAIR_COUNT =
  /\(\s*\d{1,5}\s*pairs?\s*\)|(?<![A-Za-z0-9.])\d{1,5}\s*pairs?(?![A-Za-z])/i;

/**
 * "x20" or "x 20", and a capital "X50" with no space and at least two digits
 * ("SHCS X50"; "X1" and "X1C" are models). It is a pack size only when it is
 * not a dimension: the "x" must not follow a digit, with or without spaces
 * ("M3x5", "M5 x 16", "M4 X 10", "0.5 x 10 x 20" are sizes, not packs).
 */
const PACK_TIMES = /(?<![A-Za-z0-9])[xX]\s?(\d{1,5})(?![A-Za-z0-9])/g;

type Span = { index: number; length: number };

function packFromTimes(text: string): (Span & { value: number }) | null {
  for (const match of text.matchAll(PACK_TIMES)) {
    const before = text.slice(0, match.index).trimEnd();
    if (/\d$/.test(before)) continue;
    const value = Number.parseInt(match[1] ?? "", 10);
    if (match[0].startsWith("X") && (value < 2 || /\s/.test(match[0])))
      continue;
    if (value > 0) {
      return { index: match.index, length: match[0].length, value };
    }
  }
  return null;
}

/** Where the pack count is written in a text, and what it says. */
function packSpan(text: string): (Span & { value: number }) | null {
  const plain = asciiForms(text);
  for (const pattern of PACK_PATTERNS) {
    const match = pattern.exec(plain);
    if (match?.[1]) {
      const value = Number.parseInt(match[1], 10);
      if (value > 0) {
        return { index: match.index, length: match[0].length, value };
      }
    }
  }
  return packFromTimes(plain);
}

export function extractPackQty(text: string): number | null {
  return packSpan(text)?.value ?? null;
}

export function parseProductName(text: string): {
  productCode: string | null;
  packQty: number | null;
} {
  return {
    productCode: extractProductCode(text),
    packQty: extractPackQty(text),
  };
}

// --- One code, two printed forms ---------------------------------------------------------

/** What follows a one-letter prefix for the whole to be a shop code: "AB012", "ABC-12". */
const BARE_CODE = /^[A-Z]{2,3}-?[A-Z0-9]*\d$/;

/**
 * The canonical form of a product code, for comparing two of them: trimmed and
 * upper case, with a leading single letter and hyphen removed when what
 * follows is itself a code. A bag's "Model: B-AB012" line and the store's
 * "AB012" are one code. "B-AB012" becomes "AB012"; "AB-12", "ABC-12" and
 * "B-1" are left alone.
 */
export function canonicalProductCode(code: string): string {
  const upper = code.trim().toUpperCase();
  const prefixed = /^[A-Z]-(.+)$/.exec(upper);
  const rest = prefixed?.[1];
  return rest && BARE_CODE.test(rest) ? rest : upper;
}

/** Canonical codes in the order given, blanks and repeats left out. */
export function canonicalProductCodes(
  codes: readonly (string | null | undefined)[],
): string[] {
  const out: string[] = [];
  for (const code of codes) {
    if (typeof code !== "string") continue;
    const canonical = canonicalProductCode(code);
    if (canonical !== "" && !out.includes(canonical)) out.push(canonical);
  }
  return out;
}

/** True when two printed codes are the same code. */
export function sameProductCode(a: string, b: string): boolean {
  return canonicalProductCode(a) === canonicalProductCode(b);
}

// --- Sizes inside a name -------------------------------------------------------------------

const NUM = String.raw`\d+(?:\.\d+)?`;
const FRACTION = String.raw`${NUM}(?:/\d+)?`;
const QUOTE = `(?:''|"|\u2033)`;
const UNIT = String.raw`(?:\s?(?:mm|cm|in|inch))`;
/** The unit after the second and later numbers of a size: "10mm x 33m" ends in metres. */
const LATER_UNIT = String.raw`(?:\s?(?:mm|cm|inch|in|m))`;
const TIMES = String.raw`\s{0,2}[x×*]\s{0,2}`;
/**
 * A spec-looking token: dimensions joined by a multiplication sign, a
 * lower-case or capital x included ("M3x5x4", "M3×5×4", "M4X10", "M2.5x4x4",
 * "1/4''-8x8", "#6-32 x 1/2''", "6 x 3 mm", "8mm x 400mm", "M3x10+6"), or a
 * bare metric thread ("M3"). Units (mm, cm, in, inch) are read in any case.
 * A diameter prefix ("D5x2", "D3x1 mm") is read as the size without it. A
 * pack count such as "(20PCS)" and a code such as "AB012" are not sizes.
 */
const SPEC_TOKEN = new RegExp(
  String.raw`(?<![A-Za-z0-9.])(?:[MmDd#]?${FRACTION}${QUOTE}?(?:-${NUM})?${UNIT}?(?:${TIMES}${FRACTION}${QUOTE}?${LATER_UNIT}?)+(?:\s?\+\s?${NUM})?|[Mm]${NUM})(?![A-Za-z0-9])`,
  "gi",
);

/** Words that say what a lone measurement measures: "5mm Bore", "6mm Width". */
const MEASURE_WORDS =
  "bore|width|wide|length|long|dia|diameter|thick|thickness|id|od|height";

/**
 * A single measurement with its unit ("6mm", "1.75mm", "(5m)", "1.5-10mm"),
 * and the word that says what it measures. A size for a name, but not a
 * spec-looking token for store matching, which keeps to `SPEC_TOKEN`.
 */
const LONE_SIZE = new RegExp(
  String.raw`(?<![A-Za-z0-9.])${NUM}(?:-${NUM})?(?:${UNIT}|m)(?:\s+(?:${MEASURE_WORDS}))?(?![A-Za-z0-9])`,
  "gi",
);

/** Every spec-looking token in a text, in order. */
export function extractSpecs(text: string): string[] {
  return [...text.matchAll(SPEC_TOKEN)].map((match) =>
    match[0].trim().replace(/^[Dd](?=\d)/, ""),
  );
}

/** The first spec-looking token in a text, or null. */
export function extractSpec(text: string | null | undefined): string | null {
  return text ? (extractSpecs(text)[0] ?? null) : null;
}

// --- Designations: bearings and the like ---------------------------------------------------

/**
 * A designation: a part number made of letters and digits that is neither a
 * size nor a shop code, such as a bearing's "6202ZZ" or "608-2RS", a miniature
 * plane bearing's "F4-10M", a "MR126ZZ" or a linear bearing's "LM8UU". Digits
 * then letters, letters then digits then letters, or a letter and digits, a
 * hyphen and digits.
 */
const DESIGNATION = new RegExp(
  [
    String.raw`\d{3,5}(?:-\d)?[A-Za-z]{1,4}\d?`,
    String.raw`[A-Za-z]{1,3}\d{2,4}[A-Za-z]{1,3}`,
    String.raw`[A-Za-z]{2,3}\d[A-Za-z]{1,3}`,
    String.raw`[A-Za-z]{1,2}\d{1,3}-\d{1,3}[A-Za-z]{1,2}`,
  ]
    .map((part) => `(?<![A-Za-z0-9.-])${part}(?![A-Za-z0-9])`)
    .join("|"),
  "g",
);

/** A pack count, a length or an electrical rating written without a space: "100PCS", "200mm", "1000mAh". */
const NOT_A_DESIGNATION =
  /^\d+(?:pcs?|pieces?|pce|mm|cm|inch|in|m|v|w|g|kg|mah|ah|hz|rpm|ohm|ml)$/i;

function designationSpans(text: string): { token: string; index: number }[] {
  const found: { token: string; index: number }[] = [];
  for (const match of text.matchAll(DESIGNATION)) {
    const token = match[0];
    if (NOT_A_DESIGNATION.test(token)) continue;
    if (found.some((other) => other.token === token)) continue;
    found.push({ token, index: match.index });
  }
  return found;
}

/** Every designation in a text, as written, in order. */
export function extractDesignations(text: string | null | undefined): string[] {
  if (!text) return [];
  return designationSpans(text).map((found) => found.token);
}

/** A designation as a comparison key: upper case, hyphens and slashes gone ("608-2rs" and "6082RS" agree). */
export function designationKey(designation: string): string {
  return designation.toUpperCase().replace(/[-/\s]/g, "");
}

// --- The item's name and size, from a printed product line --------------------------------

/**
 * The first run of letters in a script the label font cannot print (Han,
 * kana, Hangul, Cyrillic, Arabic and the like). Latin letters print, with
 * their accents folded; both micro signs print as "u".
 */
const UNPRINTABLE_RUN = /(?:(?![µμ])\p{L}(?<!\p{Script=Latin}))+/u;

/**
 * The part of a line the label can print: everything before the first run of
 * a script the font cannot print. A line that opens with such a run has no
 * printable words before it, so the run is skipped and what follows is used.
 */
function printablePart(text: string): string {
  let rest = text;
  for (;;) {
    const run = UNPRINTABLE_RUN.exec(rest);
    if (!run) return rest;
    const head = rest.slice(0, run.index);
    if (/[A-Za-z]/.test(head)) return head;
    rest = rest.slice(run.index + run[0].length);
  }
}

/** Where a code's own words begin: "Model: B-AA175", " - AA175", "(AA175". */
const CODE_LABEL =
  /(?:\b(?:model|item|sku|part|product)(?:\s*(?:no\.?|number|code))?\s*[:#]\s*)?[\s\-–—:|/#([]*$/i;

/** NEMA frames and four-digit fan or profile sizes at the start of a line. */
const OPENING_SIZE = /^\s*(NEMA\s?\d{2}|\d{4})(?=\s+[A-Za-z])/i;

const LEADING_CODE =
  /^\s*(?:[A-Z]-)?[A-Z]{2,3}-?[A-Z0-9]*\d\s*[-\u2013\u2014:|/]\s+/;

type SizeToken = Span & {
  text: string;
  dimensions: number;
  /** A thread ("M3x5", "#6-32 x 1/2"'', "1/4-20") rather than a plain dimension. */
  thread: boolean;
};

const THREAD = /^(?:[Mm#]\d|\d+(?:\.\d+)?\/\d+(?:''|"|″)?-\d)/;

/** Every size in a text (a spec-looking token or a single measurement), in order. */
function sizeTokens(text: string): SizeToken[] {
  const tokens: SizeToken[] = [];
  for (const match of text.matchAll(SPEC_TOKEN)) {
    const times = match[0].match(/[x×*]/gi)?.length ?? 0;
    tokens.push({
      index: match.index,
      length: match[0].length,
      text: match[0],
      dimensions: times + 1,
      thread: THREAD.test(match[0]),
    });
  }
  const spec = [...tokens];
  for (const match of text.matchAll(LONE_SIZE)) {
    const end = match.index + match[0].length;
    if (spec.some((t) => match.index < t.index + t.length && t.index < end)) {
      continue;
    }
    tokens.push({
      index: match.index,
      length: match[0].length,
      text: match[0],
      dimensions: 1,
      thread: false,
    });
  }
  return tokens.sort((a, b) => a.index - b.index);
}

type Analysis = {
  /** The printed words and what is left of them once the size, count and code are out. */
  text: string;
  /** The line's printable part, whole. */
  printed: string;
  spec: string | null;
};

/**
 * Takes a printed product line apart. What the label can print is kept (see
 * `printablePart`); full-width brackets and punctuation count as their ASCII
 * forms and a count written with 个 is a pack count. Out of it come the
 * product code (with a "Model:" label and the separator that joined it), every
 * pack count and every size. One size becomes the spec: a designation at the
 * start of the line ("608-2RS", "LM8UU") when what it competes with is a
 * plain dimension, otherwise the most specific size ("M3x5x4" before "M3"),
 * and with no size at all the first designation anywhere in the line.
 */
function analyse(line: string): Analysis {
  const plain = asciiForms(line.normalize("NFC")).replace(
    /(\d{1,5})\s*[个個]/g,
    "$1PCS",
  );
  const printed = printablePart(plain);
  let text = printed;

  const cut = (span: Span): void => {
    text = `${text.slice(0, span.index)} ${text.slice(span.index + span.length)}`;
  };
  for (const found of productCodeSpans(text).reverse()) {
    const lead = CODE_LABEL.exec(text.slice(0, found.index));
    const start = lead ? found.index - lead[0].length : found.index;
    cut({ index: start, length: found.index + found.code.length - start });
  }
  // A code that opens the line and is set off by a dash: "AA175 - M4x10 ...".
  const opening = LEADING_CODE.exec(text);
  if (opening) cut({ index: 0, length: opening[0].length });
  for (let span = packSpan(text); span; span = packSpan(text)) cut(span);
  for (
    let pairs = PAIR_COUNT.exec(text);
    pairs;
    pairs = PAIR_COUNT.exec(text)
  ) {
    cut({ index: pairs.index, length: pairs[0].length });
  }

  const sizes = sizeTokens(text);
  let best: SizeToken | null = null;
  for (const size of sizes) {
    if (!best || size.dimensions > best.dimensions) best = size;
  }
  const blanked = sizes.reduce(
    (out, size) =>
      `${out.slice(0, size.index)}${" ".repeat(size.length)}${out.slice(size.index + size.length)}`,
    text,
  );
  const designations = designationSpans(blanked);
  const leading = designations.find((found) =>
    /^[\s\-–—:|/,;([#]*$/.test(blanked.slice(0, found.index)),
  );
  let spec: string | null = null;
  let designation: { token: string; index: number } | null = null;
  if (leading && (!best || !best.thread)) {
    designation = leading;
  } else if (!best) {
    designation = designations[0] ?? null;
  }
  // A frame or fan size that opens a line with no other size ("NEMA 17
  // Stepper Motor", "4010 Axial Fan 24V") is the size: it tells two parts apart.
  const opener = !designation && !best ? OPENING_SIZE.exec(blanked) : null;
  if (designation) {
    spec = designation.token;
  } else if (best) {
    spec = best.text.trim().replace(/^[Dd](?=\d)/, "");
  } else if (opener?.[1]) {
    spec = opener[1];
  }
  const spans: Span[] = [...sizes];
  if (designation) {
    spans.push({ index: designation.index, length: designation.token.length });
  } else if (opener?.[1]) {
    spans.push({
      index: opener[0].indexOf(opener[1]),
      length: opener[1].length,
    });
  }
  for (const span of spans.sort((a, b) => b.index - a.index)) cut(span);

  text = text
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    // A hyphen left hanging by a size that was cut: "GT2-6mm Belt" is "GT2- Belt".
    .replace(/(?<=[\p{L}\p{N}])-(?=\s|$)/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/(\s[-–—:|/])(?:\s+[-–—:|/])+(?=\s|$)/g, "$1")
    .replace(/^[\s\-–—:|/,;)\]]+/, "")
    .replace(/[\s\-–—:|/,;([]+$/, "")
    .trim();
  // A joiner left at the end or the start by a size that was cut: "Tape x".
  text = text.replace(/^(?:[x×*+]\s+)+|(?:\s+[x×*+])+$/gi, "").trim();
  return { text, printed: plain, spec };
}

/**
 * The size or part number a printed product line gives: its size ("M4x10")
 * or, when it has none, its designation ("608ZZ"). A designation that opens
 * the line comes before a plain dimension ("608-2RS Ball Bearing 8x22x7mm" is
 * "608-2RS"). Null when it has neither.
 */
export function specFromProductLine(
  line: string | null | undefined,
): string | null {
  if (!line) return null;
  return analyse(line).spec;
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/**
 * Which of the item's name and size are what a store match's product line
 * gave: each equals what `nameAndSpecToFill` would fill from that line (the
 * name as it would be made with the size and material now on the item). A
 * field the owner typed or changed differs, and is not listed. An empty field
 * is never the match's. This is how a later match knows it may replace a
 * field its predecessor filled, and how the draft's chips say "from store".
 */
export function filledByStoreLine(
  current: {
    name?: string | null;
    spec?: string | null;
    material?: string | null;
  },
  line: string | null | undefined,
): { name: boolean; spec: boolean } {
  const none = { name: false, spec: false };
  if (!line) return none;
  const spec = (current.spec ?? "").trim();
  const name = (current.name ?? "").trim();
  const fromLine = specFromProductLine(line);
  const filledName =
    name !== "" &&
    same(
      name,
      nameFromProductLine(line, {
        material: current.material,
        ...(spec ? { spec } : {}),
      }),
    );
  return {
    name: filledName,
    spec: spec !== "" && same(spec, fromLine),
  };
}

/**
 * What a store match gives the item's name and size: the name and size of a
 * printed product line, for the fields that are still empty. A field the
 * owner has filled in is left out, so what they typed is never replaced. The
 * name leaves the material out when it is known and too long to fit the label.
 *
 * `previousLine` is the product line of the match that was applied before
 * this one. A field that match filled (it still holds what that line gives)
 * counts as empty, so a second Find for another product replaces it; a field
 * the owner typed or changed since is kept.
 *
 * Used where Find applies a match (the draft on the server, the by-hand form
 * in the browser), so both fill the same way.
 */
export function nameAndSpecToFill(
  current: {
    name?: string | null;
    spec?: string | null;
    material?: string | null;
  },
  line: string | null | undefined,
  previousLine?: string | null,
): { name?: string; spec?: string } {
  const fill: { name?: string; spec?: string } = {};
  if (!line) return fill;
  const before = filledByStoreLine(current, previousLine);
  const nameOpen = (current.name ?? "").trim() === "" || before.name;
  const specOpen = (current.spec ?? "").trim() === "" || before.spec;
  const typedSpec = specOpen ? "" : (current.spec ?? "").trim();
  if (nameOpen) {
    const name = nameFromProductLine(line, {
      material: current.material,
      ...(typedSpec ? { spec: typedSpec } : {}),
    });
    if (name) fill.name = name;
  }
  if (specOpen) {
    const spec = specFromProductLine(line);
    if (spec) fill.spec = spec;
  }
  return fill;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** What is left of a name once the stray punctuation at its ends is gone. */
function tidyEnds(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:|/,;)\]]+/, "")
    .replace(/[\s\-–—:|/,;([]+$/, "")
    .trim();
}

/** The material's words, taken out of a name that prints them. */
function withoutMaterial(text: string, material: string): string {
  const words = material.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return text;
  const phrase = words.map(escapeRegExp).join(String.raw`\s+`);
  return tidyEnds(
    text.replace(
      new RegExp(`(?<![\\p{L}\\p{N}-])${phrase}(?![\\p{L}\\p{N}-])`, "iu"),
      " ",
    ),
  );
}

// --- Words that say what a part is, and words that do not ----------------------------------

const PREPOSITIONS = new Set([
  "for",
  "with",
  "of",
  "to",
  "in",
  "on",
  "and",
  "or",
  "by",
  "from",
  "at",
  "&",
  "+",
]);

/** A material or a colour does not say what the part is. */
const MATERIAL_OR_COLOUR = new Set([
  "brass",
  "steel",
  "stainless",
  "aluminium",
  "aluminum",
  "nylon",
  "black",
  "white",
  "red",
  "blue",
  "green",
  "yellow",
  "orange",
  "grey",
  "gray",
  "purple",
  "pink",
  "clear",
  "transparent",
  "silver",
  "gold",
  "copper",
  "bronze",
  "iron",
  "titanium",
  "zinc",
  "plastic",
  "rubber",
  "silicone",
  "carbon",
  "hardened",
  "plated",
  "galvanised",
  "galvanized",
  "anodised",
  "anodized",
  "chrome",
  "oxide",
  "nbr",
  "epdm",
]);

/** Words for a count, a kit or a pack: they say how it is sold, not what it is. */
const SOLD_AS = new Set([
  "kit",
  "set",
  "assortment",
  "assorted",
  "pack",
  "packs",
  "pair",
  "pairs",
  "pcs",
  "pc",
  "piece",
  "pieces",
  "lot",
  "bulk",
  "bundle",
  "combo",
  "qty",
  "quantity",
]);

/** The bare name of a standard or a rating: its number says which. */
const STANDARD_WORDS = new Set([
  "din",
  "iso",
  "en",
  "jis",
  "ansi",
  "astm",
  "grade",
  "class",
  "type",
]);

/** An angle or a unit written as a word. */
const UNIT_WORDS = new Set([
  "degree",
  "degrees",
  "deg",
  "mm",
  "cm",
  "m",
  "inch",
  "in",
  "v",
  "a",
  "w",
  "ohm",
]);

/**
 * Words before the noun that describe it without saying which part it is, and
 * that may be left out of a name that does not fit: "Round Threaded Brass
 * Heat-Insert Nut" and "Heat-Insert Nut" are one part. A shape or a head type
 * ("Flat", "Pan", "Hex") is not one of them: it tells two parts apart.
 */
const DESCRIBING = new Set([
  "round",
  "threaded",
  "standard",
  "universal",
  "metric",
  "premium",
  "genuine",
  "original",
  "quality",
  "high-quality",
  "professional",
  "durable",
  "generic",
]);

/** A word that qualifies the thing rather than naming it: "Male", "Female-Female", "Compression". */
const QUALIFIERS =
  /^(?:(?:fe)?male(?:-(?:fe)?male)?|compression|extension|torsion|left|right)$/i;

/** A word without its brackets and commas, in lower case. */
function bare(word: string): string {
  return word.replace(/^[([]+|[)\],;:.]+$/g, "").toLowerCase();
}

/** A word that does not name a thing: a preposition, a material, a count word, a standard, a unit. */
function isFiller(word: string): boolean {
  const w = bare(word);
  return (
    w === "" ||
    PREPOSITIONS.has(w) ||
    MATERIAL_OR_COLOUR.has(w) ||
    SOLD_AS.has(w) ||
    STANDARD_WORDS.has(w) ||
    UNIT_WORDS.has(w) ||
    QUALIFIERS.test(w)
  );
}

/** A word that can name a thing: letters only, and not a filler. "BHCS", "Screw", "Heat-Insert". */
function isThingWord(word: string): boolean {
  const w = bare(word);
  return /^\p{L}[\p{L}'-]*$/u.test(w) && w.length >= 2 && !isFiller(w);
}

/** Whether a text holds a word that says what the part is. */
function namesThing(text: string): boolean {
  return text.split(/\s+/).some(isThingWord);
}

/**
 * A word that helps tell two parts apart and must not be dropped: anything
 * with a digit ("TMC2209", "XT60", "221-413", "4010", "10k", "DIN912", "24V")
 * and a qualifier such as "Male-Female" or "Compression".
 */
function isIdentifier(word: string): boolean {
  const w = bare(word);
  return /\d/.test(w) || QUALIFIERS.test(w);
}

/** A word that can end a name: a noun, not a count word, a standard, a material or a preposition. */
function isNounWord(word: string): boolean {
  return /^\p{L}[\p{L}'-]*$/u.test(word) && isThingWord(word);
}

/** The place where a description gives way to more words: a comma, " for ", " with ", " - ". */
const SEPARATOR = /,|\s(?:for|with)\s|\s[-–—]\s/gi;

/**
 * The word the line is about: the last word before the first separator, when
 * it is a noun ("Screw" in "Socket Head Cap Screw, Stainless Steel"). A name
 * that leaves it out does not say what the part is.
 */
function headNoun(text: string): string | null {
  const first = text.search(/,|\s(?:for|with)\s|\s[-–—]\s/i);
  const head = (first >= 0 ? text.slice(0, first) : text)
    .split(/\s+/)
    .filter(Boolean)
    .at(-1);
  return head && isNounWord(head) ? bare(head) : null;
}

/** The lower-case words of a text. */
function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * Whether `short` is a fair name for the thing `line` describes: it names a
 * thing, keeps the word the line is about, and leaves out nothing that tells
 * two parts apart (a model, a number, a qualifier).
 */
function keepsTheThing(short: string, line: string): boolean {
  if (!namesThing(short)) return false;
  const head = headNoun(line);
  if (head && !wordsOf(short).includes(head.replace(/'/g, ""))) return false;
  const kept = new Set(wordsOf(short));
  return line
    .split(/\s+/)
    .filter(isIdentifier)
    .every((word) => wordsOf(word).every((part) => kept.has(part)));
}

/** A name does not end in a preposition, a comma, a hyphen or a standard's bare name. */
function endsWell(name: string): boolean {
  const last = name.split(/\s+/).at(-1) ?? "";
  if (/[,;:-]$/.test(last)) return false;
  // "Food Grade" is a phrase; a "Grade" or "Class" with no number is a standard cut short.
  if (/\bfood grade$/i.test(name)) return true;
  const w = bare(last);
  return !PREPOSITIONS.has(w) && !STANDARD_WORDS.has(w);
}

/**
 * Leaves out what follows a comma, " for ", " with " or " - ", as long as what
 * stands before it still names the thing and what goes holds nothing that
 * tells two parts apart. The last such place is tried first, so as little as
 * possible goes. Returns the candidates, longest first.
 */
function cutsAtSeparators(text: string): string[] {
  const cuts: string[] = [];
  for (const match of [...text.matchAll(SEPARATOR)].reverse()) {
    const before = tidyEnds(text.slice(0, match.index));
    const gone = text.slice(match.index);
    if (!/\p{L}/u.test(before) || !endsWell(before)) continue;
    if (gone.split(/\s+/).some(isIdentifier)) continue;
    if (!keepsTheThing(before, text)) continue;
    cuts.push(before);
  }
  return cuts;
}

/**
 * Drops describing words from the front of a line that ends in its noun, one
 * at a time, until what is left fits. Only the describing words of
 * `DESCRIBING` may go; at any other word the line is not shortened. Null when
 * the line does not end in a noun or no such name fits.
 */
function withoutDescribingWords(
  text: string,
  fits: (name: string) => boolean,
): string | null {
  const words = text.split(" ").filter(Boolean);
  if (words.length < 2 || !isNounWord(words.at(-1) ?? "")) return null;
  for (let i = 1; i < words.length; i++) {
    if (!DESCRIBING.has(bare(words[i - 1] ?? ""))) return null;
    const tail = words.slice(i).join(" ");
    // A tail that starts with a preposition is not a name.
    if (PREPOSITIONS.has(bare(words[i] ?? ""))) continue;
    if (fits(tail) && keepsTheThing(tail, text)) return tail;
  }
  return null;
}

/**
 * Whether a name the photo reading gave is a fair name for the printed line:
 * it uses only words the line prints, in the order it prints them; it is not
 * a material alone, a size or a count (it must name a thing); and it keeps
 * the word the line is about and everything that tells two parts apart.
 */
function readingIsFair(
  reading: string,
  printed: string,
  text: string,
): boolean {
  if (reading === "") return false;
  if (sizeTokens(reading).length > 0 || packSpan(reading) !== null)
    return false;
  if (productCodeSpans(asciiForms(reading)).length > 0) return false;
  const printedWords = wordsOf(printed);
  let at = 0;
  for (const word of wordsOf(reading)) {
    const found = printedWords.indexOf(word, at);
    if (found < 0) return false;
    at = found + 1;
  }
  return keepsTheThing(reading, text);
}

/**
 * The item's name from a printed product line: the printed words and their
 * case, without the size, the pack count, the product code and the
 * punctuation that joined them ("M4x10 BHCS Machine Screw (10PCS) - AA175" is
 * "BHCS Machine Screw"). Only what the label can print is used: a Chinese
 * line after the English one is left out, and so is everything from the
 * first character the label font cannot print. A designation such as a
 * bearing's "608ZZ" is left out too when it becomes the spec (see
 * `specFromProductLine`), and so is a frame or fan size that opens a line
 * with no other size ("NEMA 17", "4010").
 *
 * The cleaned line is the name whenever it prints whole on the label. What
 * "prints whole" means is asked of the label code (`partNameFits`): with a
 * size the second line, and the third as well when no material is known to
 * put there; with no size the first line. A name that does not is shortened
 * only by these steps, tried in this order, each accepted only if what is
 * left fits and still names the thing, keeps the word the line is about and
 * leaves out no model, number or qualifier:
 *
 * 1. what follows a comma, " for ", " with " or " - " goes;
 * 2. the material goes, when it is known and printed in the line;
 * 3. the photo reading's own name is used, when it uses only words the line
 *    prints, in its order, and is not a material, a size or a count;
 * 4. for a line that ends in its noun, describing words at the front go
 *    ("Round Threaded Heat-Insert Nut" is "Heat-Insert Nut").
 *
 * When none of them gives a name, the name is the cleaned line, with the
 * material left out when it is known and printed in it; the label cuts it and
 * says so. A long true name is better than a short wrong one: a name is never
 * cut down to its last words ("90 Degree", "Kit", "Bearing"). Null when
 * nothing that names a thing is left: the caller falls back.
 *
 * `spec` says whether the item has a size: given, it overrides what the line
 * itself shows (a size the owner typed, or one the reading gave).
 */
export function nameFromProductLine(
  line: string | null | undefined,
  options: {
    material?: string | null;
    spec?: string | null;
    readingName?: string | null;
  } = {},
): string | null {
  if (!line) return null;
  const { text, printed, spec } = analyse(line);
  // Nothing that names a part is left ("Kit", "Black"): the caller falls back.
  // A model ("XT60", "PT1000") names a part, though it is no plain word.
  const names = text
    .split(/\s+/)
    .some((word) => /\p{L}/u.test(word) && !isFiller(word));
  if (!names) return null;
  const material = options.material?.trim() || null;
  const hasSpec = options.spec !== undefined ? !!options.spec : spec !== null;
  const fits = (name: string) =>
    partNameFits(name, { hasSpec, hasMaterial: material !== null });
  if (fits(text)) return text;

  // The same line with the material left out, when it is known and printed in it.
  let lean = text;
  if (material) {
    const without = withoutMaterial(text, material);
    if (without !== text && keepsTheThing(without, text)) lean = without;
  }
  // Each way of shortening in turn: the line, what follows a separator, the
  // line without its material, and that again with what follows a separator.
  const candidates = [text, ...cutsAtSeparators(text)];
  if (lean !== text) candidates.push(lean, ...cutsAtSeparators(lean));
  for (const candidate of candidates) {
    if (fits(candidate)) return candidate;
  }
  const reading = tidyEnds(options.readingName ?? "");
  if (reading && fits(reading) && readingIsFair(reading, printed, text)) {
    return reading;
  }
  for (const candidate of candidates) {
    const shorter = withoutDescribingWords(candidate, fits);
    if (shorter) return shorter;
  }
  return lean;
}
