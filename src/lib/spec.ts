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
 * `normaliseSpec` with space, hyphen and slash all ignored, so a bearing typed
 * "608 2rs", "608-2RS" or "608/2RS" gives one key. Used on both sides of a
 * search comparison, never stored (the stored key is bindex_spec_norm()).
 */
export function looseSpecKey(spec: string): string {
  return normaliseSpec(spec).replace(/[-/]/g, "");
}
