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

import { partNameBudget } from "./labels/fit";
import { charLength } from "./labels/text";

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

/** Where the last product code in a text starts, and the code itself. */
function productCodeSpan(text: string): { code: string; index: number } | null {
  let last: { code: string; index: number } | null = null;
  for (const match of text.matchAll(PRODUCT_CODE)) {
    const code = match[1];
    if (!code) continue;
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + code.length);
    if (CODE_TRAIL.test(after) || CODE_LEAD.test(before)) {
      last = { code, index: match.index };
    }
  }
  return last;
}

export function extractProductCode(text: string): string | null {
  return productCodeSpan(text)?.code ?? null;
}

const PACK_PATTERNS = [
  // "(20PCS)", "( 20 pcs )"
  /\(\s*(\d{1,5})\s*(?:pcs?|pieces?)\s*\)/i,
  // "20 pcs", "20PCS"
  /(?<![A-Za-z0-9])(\d{1,5})\s*(?:pcs?|pieces?)(?![A-Za-z])/i,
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
  for (const pattern of PACK_PATTERNS) {
    const match = pattern.exec(text);
    if (match?.[1]) {
      const value = Number.parseInt(match[1], 10);
      if (value > 0) {
        return { index: match.index, length: match[0].length, value };
      }
    }
  }
  return packFromTimes(text);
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

const DIM = String.raw`\d+(?:\.\d+)?`;
const QUOTE = `(?:''|"|\u2033)`;
const UNIT = String.raw`(?:\s?(?:mm|cm|in|inch))?`;
/**
 * A spec-looking token: dimensions joined by a multiplication sign ("M3x5x4",
 * "M3×5×4", "M2.5x4x4", "1/4''-8x8", "6 x 3 mm"), or a bare metric thread
 * ("M3"). A diameter prefix ("D5x2", "D3x1 mm") is read as the size without
 * it. A pack count such as "(20PCS)" and a code such as "AB012" are not.
 */
const SPEC_TOKEN = new RegExp(
  String.raw`(?<![A-Za-z0-9.])(?:[MmDd]?${DIM}(?:/\d+)?${QUOTE}?(?:-\d+(?:\.\d+)?)?(?:\s{0,2}[x×*]\s{0,2}${DIM}${QUOTE}?)+${UNIT}|[Mm]${DIM})(?![A-Za-z0-9])`,
  "g",
);

/** Where the first spec-looking token is, as written. */
function specSpan(text: string): Span | null {
  for (const match of text.matchAll(SPEC_TOKEN)) {
    return { index: match.index, length: match[0].length };
  }
  return null;
}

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
 * plane bearing's "F4-10M" or a "MR126ZZ". Digits then letters, letters then
 * digits then letters, or a letter and digits, a hyphen and digits.
 */
const DESIGNATION = new RegExp(
  [
    String.raw`\d{3,5}(?:-\d)?[A-Za-z]{1,4}\d?`,
    String.raw`[A-Za-z]{1,3}\d{2,4}[A-Za-z]{1,3}`,
    String.raw`[A-Za-z]{1,2}\d{1,3}-\d{1,3}[A-Za-z]{1,2}`,
  ]
    .map((part) => `(?<![A-Za-z0-9.-])${part}(?![A-Za-z0-9])`)
    .join("|"),
  "g",
);

/** A pack count or a length written without a space: "100PCS", "200mm". */
const NOT_A_DESIGNATION = /^\d+(?:pcs?|pieces?|pce|mm|cm|inch|in|m|v|w|g|kg)$/i;

/** Every designation in a text, as written, in order. */
export function extractDesignations(text: string | null | undefined): string[] {
  if (!text) return [];
  const found: string[] = [];
  for (const match of text.matchAll(DESIGNATION)) {
    const token = match[0];
    if (NOT_A_DESIGNATION.test(token) || found.includes(token)) continue;
    found.push(token);
  }
  return found;
}

/** A designation as a comparison key: upper case, hyphens and slashes gone ("608-2rs" and "6082RS" agree). */
export function designationKey(designation: string): string {
  return designation.toUpperCase().replace(/[-/\s]/g, "");
}

// --- The item's name, from a printed product line ------------------------------------------

/** What is left of a product line once the size, pack count and code are taken out. */
function strippedLine(line: string): { text: string; spec: string | null } {
  let text = line;
  const cut = (span: Span | null): void => {
    if (!span) return;
    text = `${text.slice(0, span.index)} ${text.slice(span.index + span.length)}`;
  };
  // The code, and the separator that joined it to the name ("... - AA175").
  const code = productCodeSpan(text);
  if (code) {
    const lead = /[\s\-\u2013\u2014:|/#([]*$/.exec(text.slice(0, code.index));
    const start = lead ? code.index - lead[0].length : code.index;
    cut({ index: start, length: code.index + code.code.length - start });
  }
  cut(packSpan(text));
  const spec = extractSpec(text);
  cut(specSpan(text));
  let designation: string | null = null;
  if (!spec) {
    designation = extractDesignations(text)[0] ?? null;
    if (designation) {
      cut({ index: text.indexOf(designation), length: designation.length });
    }
  }
  text = text
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-\u2013\u2014:|/,;)\]]+/, "")
    .replace(/[\s\-\u2013\u2014:|/,;([]+$/, "")
    .trim();
  return { text, spec: spec ?? designation };
}

/**
 * The size or part number a printed product line gives: its size ("M4x10")
 * or, when it has none, its designation ("608ZZ"). Null when it has neither.
 */
export function specFromProductLine(
  line: string | null | undefined,
): string | null {
  if (!line) return null;
  return strippedLine(line).spec;
}

/** Whole words, from the end, that fit a budget; the last word alone when it does not. */
function lastWordsThatFit(text: string, budget: number): string {
  const words = text.split(" ");
  let kept = words.pop() ?? "";
  while (words.length > 0) {
    const next = `${words[words.length - 1]} ${kept}`;
    if (charLength(next) > budget) break;
    kept = next;
    words.pop();
  }
  return kept;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The material's words, taken out of a name that prints them. */
function withoutMaterial(text: string, material: string): string {
  const words = material.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return text;
  const phrase = words.map(escapeRegExp).join(String.raw`\s+`);
  return text
    .replace(
      new RegExp(`(?<![\\p{L}\\p{N}-])${phrase}(?![\\p{L}\\p{N}-])`, "iu"),
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The item's name from a printed product line: the printed words and their
 * case, without the size, the pack count, the product code and what joined
 * them ("M4x10 BHCS Machine Screw (10PCS) - AA175" is "BHCS Machine Screw").
 * A part number such as a bearing's "608ZZ" is left out too when the line has
 * no size, because it becomes the spec (see `specFromProductLine`).
 *
 * A name longer than the part label's name line holds is shortened without
 * paraphrasing: the material goes first when it is known and printed in the
 * name (it has its own field), then only the last whole words that fit are
 * kept, because the words that name the thing come last in these lines
 * ("Round Threaded Brass Heat-Insert Nut" is "Heat-Insert Nut"). Null when
 * nothing with a letter in it is left: the caller falls back.
 */
export function nameFromProductLine(
  line: string | null | undefined,
  options: { material?: string | null } = {},
): string | null {
  if (!line) return null;
  const budget = partNameBudget();
  let { text } = strippedLine(line);
  if (!/\p{L}/u.test(text)) return null;
  if (charLength(text) <= budget) return text;
  if (options.material) {
    const lean = withoutMaterial(text, options.material);
    if (/\p{L}/u.test(lean)) text = lean;
  }
  return charLength(text) <= budget ? text : lastWordsThatFit(text, budget);
}
