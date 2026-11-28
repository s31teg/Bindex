/**
 * Reads a supplier product code and a pack size out of a product name such as
 * "Heat-Insert Nut (20PCS) - AB012" or "(10PCS)AB030".
 *
 * A code is two or three capital letters, an optional hyphen, then letters or
 * digits ending in a digit ("AB012", "ABC-12"), optionally preceded by one
 * capital letter and a hyphen ("B-ZC003"), and it must close the name or follow
 * a separator. A hyphen glued to the code ("(10PCS) -AA003") is a separator,
 * but only after whitespace, a closing bracket or a pack token ("(12PCS)-PJ001",
 * "10PCS-AB012"): "GT2-AB012" is not. When a name holds several,
 * the last one wins: shops put the code at the end.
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
 * opening bracket) or a closing bracket ("(10PCS)AB030"). Without one a code
 * must close the name. This keeps "GT2 belt" and "DIN912 M3x10" (a standard
 * and a belt profile) from being read as product codes.
 */
const CODE_LEAD = /(?:[-\u2013\u2014:|/#([]|[)\]])\s*$/;
/** Nothing but whitespace, closing brackets and punctuation follows. */
const CODE_TRAIL = /^[\s)\].,;]*$/;

/** Where every product code in a text starts, and the code itself, in order. */
function productCodeSpans(text: string): { code: string; index: number }[] {
  const found: { code: string; index: number }[] = [];
  for (const match of text.matchAll(PRODUCT_CODE)) {
    const code = match[1];
    if (!code) continue;
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + code.length);
    if (CODE_TRAIL.test(after) || CODE_LEAD.test(before)) {
      found.push({ code, index: match.index });
    }
  }
  return found;
}

/** Where the last product code in a text starts, and the code itself. */
function productCodeSpan(text: string): { code: string; index: number } | null {
  return productCodeSpans(asciiForms(text)).at(-1) ?? null;
}

export function extractProductCode(text: string): string | null {
  return productCodeSpan(text)?.code ?? null;
}

const PACK_PATTERNS = [
  // "(20PCS)", "( 20 pcs )"
  /\(\s*(\d{1,5})\s*(?:pcs?|pieces?)\s*\)/i,
  // "(Pack of 10)"
  /\(\s*(?:pack|box|bag|set)\s+of\s+(\d{1,5})\s*\)/i,
  // "10 pcs/bag"
  /(?<![A-Za-z0-9])(\d{1,5})\s*(?:pcs?|pieces?)\s*\/\s*(?:bag|pack|box|set|pkt)s?(?![A-Za-z])/i,
  // "20 pcs", "20PCS"
  /(?<![A-Za-z0-9])(\d{1,5})\s*(?:pcs?|pieces?)(?![A-Za-z])/i,
  // "Pack of 10"
  /(?<![A-Za-z0-9])(?:pack|box|bag|set)\s+of\s+(\d{1,5})(?![A-Za-z0-9])/i,
  // "10个": the Chinese measure word for a piece
  /(?<![A-Za-z0-9])(\d{1,5})\s*[\u4e2a\u500b]/,
];

/**
 * "x20" or "x 20" (lower-case x only). It is a pack size only when it is not a
 * dimension: the "x" must not follow a digit, with or without spaces ("M3x5",
 * "M5 x 16", "0.5 x 10 x 20" are sizes, not packs of 5, 16 and 20).
 */
const PACK_TIMES = /(?<![A-Za-z0-9])x\s?(\d{1,5})(?![A-Za-z0-9])/g;

type Span = { index: number; length: number };

function packFromTimes(text: string): (Span & { value: number }) | null {
  for (const match of text.matchAll(PACK_TIMES)) {
    const before = text.slice(0, match.index).trimEnd();
    if (/\d$/.test(before)) continue;
    const value = Number.parseInt(match[1] ?? "", 10);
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
  String.raw`(?<![A-Za-z0-9.])(?:[MmDd#]?${FRACTION}${QUOTE}?(?:-${NUM})?${UNIT}?(?:${TIMES}${FRACTION}${QUOTE}?${UNIT}?)+(?:\+${NUM})?|[Mm]${NUM})(?![A-Za-z0-9])`,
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
  if (designation) {
    spec = designation.token;
  } else if (best) {
    spec = best.text.trim().replace(/^[Dd](?=\d)/, "");
  }
  const spans: Span[] = [...sizes];
  if (designation) {
    spans.push({ index: designation.index, length: designation.token.length });
  }
  for (const span of spans.sort((a, b) => b.index - a.index)) cut(span);

  text = text
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/(\s[-–—:|/])(?:\s+[-–—:|/])+(?=\s|$)/g, "$1")
    .replace(/^[\s\-–—:|/,;)\]]+/, "")
    .replace(/[\s\-–—:|/,;([]+$/, "")
    .trim();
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

/**
 * What a store match gives the item's name and size: the name and size of a
 * printed product line, for the fields that are still empty. A field the
 * owner has filled in is left out, so what they typed is never replaced. The
 * name leaves the material out when it is known and too long to fit the label.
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
): { name?: string; spec?: string } {
  const fill: { name?: string; spec?: string } = {};
  if (!line) return fill;
  const typedSpec = (current.spec ?? "").trim();
  if ((current.name ?? "").trim() === "") {
    const name = nameFromProductLine(line, {
      material: current.material,
      ...(typedSpec ? { spec: typedSpec } : {}),
    });
    if (name) fill.name = name;
  }
  if (typedSpec === "") {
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

/** Words that are only a size or a count: "20T", "24V", "5mm", "4010", "42-40", "M3". */
function isSizeWord(word: string): boolean {
  return (
    /^\(?\d[\d.]*(?:[-/x×]\d[\d.]*)*[A-Za-z]{0,3}\)?$/i.test(word) ||
    /^[Mm]\d/.test(word)
  );
}

/** Words that stand for something that cannot end or start a name. */
function isDangling(word: string): boolean {
  return PREPOSITIONS.has(word.toLowerCase());
}

/** A word that qualifies the thing rather than naming it: "Male", "Female-Female". */
function isQualifier(word: string): boolean {
  return /^(?:fe)?male(?:-(?:fe)?male)?$/i.test(word);
}

/**
 * A leading abbreviation or designation: "BHCS", "SHCS", "GT2", "PTFE". In a
 * line that is all capitals every word looks like one, so there it must hold
 * a digit or no vowel.
 */
function isAbbreviation(word: string, lineIsUpper: boolean): boolean {
  if (!/^[A-Z0-9-]{2,6}$/.test(word)) return false;
  if ((word.match(/[A-Z]/g)?.length ?? 0) < 2) return false;
  return !lineIsUpper || /\d/.test(word) || !/[AEIOUY]/.test(word);
}

/** Words alone are not a name for a thing: a material or a colour does not say what the part is. */
const NOT_A_THING = new Set([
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
  "silver",
  "gold",
  "copper",
  "zinc",
  "plastic",
]);

/**
 * Leaves out what follows a comma, " for ", " with " or " - ", as long as
 * what stands before it still names the thing. The last such place is tried
 * first, so as little as possible goes.
 */
function withoutAfterSeparator(
  text: string,
  fits: (name: string) => boolean,
  material: string | null,
): string {
  const places = [...text.matchAll(/,|\s(?:for|with)\s|\s[-–—]\s/gi)]
    .map((match) => match.index)
    .filter((index) => {
      const before = tidyEnds(text.slice(0, index));
      if (!/\p{L}/u.test(before)) return false;
      if (material && before.toLowerCase() === material.trim().toLowerCase()) {
        return false;
      }
      const words = before.toLowerCase().split(" ");
      return !words.every((word) => NOT_A_THING.has(word));
    })
    .reverse();
  let current = text;
  for (const index of places) {
    current = tidyEnds(text.slice(0, index));
    if (fits(current)) return current;
  }
  return current;
}

/**
 * The last whole words of a name that fit the label, the longest run first. A
 * run does not start with a preposition, and a name does not end in a
 * preposition, a comma, a size or a qualifier such as "Female-Female". A word that does not fit alone is kept
 * whole. With a leading abbreviation ("SHCS") or a head type ("Socket Head",
 * "Flat Head") that the run would drop, that word is kept in front of the
 * last words that still fit, so two screws that differ in it get two names.
 */
function lastWords(text: string, fits: (name: string) => boolean): string {
  let words = text.split(" ").filter(Boolean);
  const upper = text === text.toUpperCase();
  const last = words.at(-1);
  if (last?.endsWith(",")) words[words.length - 1] = last.replace(/,+$/, "");
  while (
    words.length > 1 &&
    (isSizeWord(words.at(-1) ?? "") ||
      isDangling(words.at(-1) ?? "") ||
      isQualifier(words.at(-1) ?? ""))
  ) {
    words = words.slice(0, -1);
  }
  let start = words.length - 1;
  for (let i = 0; i < words.length; i++) {
    const first = words[i] ?? "";
    if (i < words.length - 1 && isDangling(first)) continue;
    if (fits(words.slice(i).join(" "))) {
      start = i;
      break;
    }
  }
  if (start === 0) return words.join(" ");

  // The word to keep in front: an abbreviation, else the head type.
  let lead: string | null = null;
  let rest = words.slice(1);
  if (isAbbreviation(words[0] ?? "", upper)) {
    lead = words[0] ?? "";
  } else {
    const head = words.findIndex(
      (word, i) => i < start && /^head$/i.test(words[i + 1] ?? "") && !!word,
    );
    if (head >= 0) {
      lead = words[head] ?? "";
      rest = words.slice(head + 2);
    }
  }
  if (lead) {
    for (let i = 0; i < rest.length; i++) {
      const tail = rest.slice(i);
      if (tail.length < 1 || (isAbbreviation(lead, upper) && tail.length < 2)) {
        break;
      }
      if (fits(`${lead} ${tail.join(" ")}`)) return `${lead} ${tail.join(" ")}`;
    }
  }
  return words.slice(start).join(" ");
}

/** The lower-case words of a text. */
function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * The item's name from a printed product line: the printed words and their
 * case, without the size, the pack count, the product code and the
 * punctuation that joined them ("M4x10 BHCS Machine Screw (10PCS) - AA175" is
 * "BHCS Machine Screw"). Only what the label can print is used: a Chinese
 * line after the English one is left out, and so is everything from the
 * first character the label font cannot print. A designation such as a
 * bearing's "608ZZ" is left out too when it becomes the spec (see
 * `specFromProductLine`).
 *
 * A name that fits the label is kept word for word. What "fits" is asked of
 * the label code (`partNameFits`): with a size the second line, and the third
 * as well when no material is known to put there; with no size the first
 * line. A longer name is shortened in this order, stopping at the first
 * that fits: what follows a comma, " for ", " with " or " - " (while what
 * stands before it still names the thing); the material, when it is known
 * and printed in the name; a name the photo reading gave, when it fits and
 * uses only words the line prints; and last, a leading abbreviation or head
 * type with as many of the last words as still fit. Null when nothing with a
 * letter in it is left: the caller falls back.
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
  if (!/\p{L}/u.test(text)) return null;
  const material = options.material?.trim() || null;
  const hasSpec = options.spec !== undefined ? !!options.spec : spec !== null;
  const fits = (name: string) =>
    partNameFits(name, { hasSpec, hasMaterial: material !== null });
  if (fits(text)) return text;

  let name = withoutAfterSeparator(text, fits, material);
  if (fits(name)) return name;
  if (material) {
    const lean = withoutMaterial(name, material);
    if (/\p{L}/u.test(lean)) name = lean;
    if (fits(name)) return name;
  }
  const reading = tidyEnds(options.readingName ?? "");
  if (reading && fits(reading)) {
    const printedWords = new Set(wordsOf(printed));
    if (wordsOf(reading).every((word) => printedWords.has(word))) {
      return reading;
    }
  }
  return lastWords(name, fits);
}
