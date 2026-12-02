/**
 * Size specifications such as "M3×5×4" (thread, diameter, length).
 *
 * People type the multiplication sign as ×, x, X or *, with or without
 * spaces. `normaliseSpec` reduces all of those to one comparable key. The rules
 * are the same as the database function bindex_spec_norm() behind
 * items.spec_norm; src/server/db/spec-norm.test.ts checks the two agree.
 */

/** Whitespace characters stripped by the normaliser (identical to the SQL function). */
const WHITESPACE = /[ \t\n\r\f\v   ]/g;

/**
 * Lower-cases ASCII letters only (and so maps "X" to "x"). Not toLowerCase():
 * the database function cannot match that on a server whose locale does not
 * fold "Ø" or "Ä", so both sides leave non-ASCII letters exactly as typed.
 */
const ASCII_LOWER = (letter: string) => letter.toLowerCase();

export function normaliseSpec(spec: string): string;
export function normaliseSpec(spec: string | null | undefined): string | null;
export function normaliseSpec(spec: string | null | undefined): string | null {
  if (spec === null || spec === undefined) {
    return null;
  }
  return spec
    .replace(WHITESPACE, "")
    .replace(/[×*]/g, "x")
    .replace(/[A-Z]/g, ASCII_LOWER);
}

/**
 * Display form: a true multiplication sign and no spaces around it, so
 * "M3 x 5 x 4" shows as "M3×5×4". A letter x is only treated as a sign when
 * digits sit on both sides of it ("Torx" and "Hex" are left alone); × and *
 * always are. Other runs of whitespace collapse to one space. A lower-case m
 * that starts a token and is directly followed by a digit is a metric thread
 * and gets its capital ("m3 x 5" shows as "M3×5"); "mm", "ml" and a lone "m"
 * are left as typed. `normaliseSpec` is unaffected: it lower-cases anyway.
 */
export function formatSpec(spec: string): string {
  return spec
    .trim()
    .replace(/\s*[×*]\s*/g, "×")
    .replace(/(?<=\d)\s*[xX]\s*(?=\d)/g, "×")
    .replace(/\s+/g, " ")
    .replace(/(?<![A-Za-z0-9])m(?=\d)/g, "M");
}

/**
 * One line of text for a name or a spec: control characters (newline, tab,
 * BEL, ...) become spaces; bidirectional overrides and zero-width spaces are
 * dropped; runs of whitespace collapse. Joiners used by real scripts stay.
 */
const HIDDEN_FORMAT_CHARS =
  /[\u200B\u200E\u200F\u2060\uFEFF\u061C\u202A-\u202E\u2066-\u2069]/gu;
export function cleanLine(value: string): string {
  return value
    .replace(/\p{Cc}/gu, " ")
    .replace(HIDDEN_FORMAT_CHARS, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The spec as the items service stores it: what a live picture must read. */
export function specAsStored(text: string): string {
  return formatSpec(cleanLine(text));
}

/**
 * `normaliseSpec` with space, hyphen and slash all ignored, so a bearing typed
 * "608 2rs", "608-2RS" or "608/2RS" gives one key. Used on both sides of a
 * search comparison, never stored (the stored key is bindex_spec_norm()).
 */
export function looseSpecKey(spec: string): string {
  return normaliseSpec(spec).replace(/[-/]/g, "");
}

/**
 * The metric thread a size starts with, as the Inventory size filter shows it:
 * "M3", "M3×8" and "M3×5×4" give "M3", "m2.5 x 10" gives "M2.5", "M30" gives
 * "M30" (never "M3"). Anything else ("10mm × 33m", "608-2RS", "NEMA 17",
 * "GT2 6mm", "#6-32", "1/4-20", "M", "M300") and no size give null. The same
 * rule as THREAD_SIZE_PATTERN on items.spec_norm in the database.
 */
export function threadSize(spec: string | null | undefined): string | null {
  const key = normaliseSpec(spec);
  if (!key) return null;
  const match = /^m(\d{1,2}(?:\.\d+)?)(?![\d.])/.exec(key);
  const value = match?.[1] ? Number(match[1]) : 0;
  return value > 0 ? `M${value}` : null;
}

/**
 * The pattern behind `threadSize` for PostgreSQL's substring(... from ...),
 * on the normalised spec: its one capturing group is the number.
 */
export const THREAD_SIZE_PATTERN = "^m([0-9]{1,2}(?:[.][0-9]+)?)(?:$|[^0-9.])";

/** A size from the address ("M3", "m3", "3", "M2.50"), as `threadSize` writes it; null when it is not one. */
export function parseThreadSize(
  value: string | null | undefined,
): string | null {
  const match = /^m?(\d{1,2}(?:\.\d+)?)$/i.exec(value?.trim() ?? "");
  const number = match?.[1] ? Number(match[1]) : 0;
  return number > 0 ? `M${number}` : null;
}

/**
 * The one rule by which two names, or two materials, count as the same: lower
 * case, trimmed, every run of whitespace (a tab too) one space, and an absent
 * text equal to an empty one. "Black  oxide", "black\toxide" and " BLACK OXIDE"
 * fold to the same text. Adding a run uses it for the key of a line, the check
 * for two equal lines in a request and the tick grid's finish; the database
 * side (`existingByName`) spells the same fold in SQL.
 */
export function foldText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** A text with every run of whitespace one space and the ends trimmed, the case kept; null when nothing is left. */
export function collapseText(value: string | null | undefined): string | null {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text === "" ? null : text;
}
