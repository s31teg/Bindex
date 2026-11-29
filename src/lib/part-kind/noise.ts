import { asciiForms, extractProductCode } from "@/lib/product-code";

/** A code that is a standard, not a shop code: it stays in the name so that the standards are seen. */
const STANDARD_CODE = /^(?:din|iso|en|jis|ansi|astm)\d/i;

/** Separators that may sit directly before a shop code. */
const CODE_SEPARATORS = new Set(["-", "–", "|", ","]);

/** Pack counts, in the order they are taken out (2.3 step 2b). Each is replaced by a space. */
const PACK_PATTERNS: readonly RegExp[] = [
  /\(\s*\d{1,5}\s*(?:pcs?|pieces?)\s*\)/gi,
  /\(\s*(?:pack|box|bag)\s+of\s+\d{1,5}\s*\)/gi,
  /(?<![a-z0-9])(?:pack|box|bag)\s+of\s+\d{1,5}(?:\s*(?:pcs?|pieces?))?(?![a-z0-9])/gi,
  /(?<![a-z0-9])\d{1,5}\s*(?:pcs?|pieces?)(?![a-z])/gi,
  /(?<![a-z0-9.])\d{1,5}\s?-?\s?packs?(?![a-z])/gi,
  /(?<![a-z0-9])\d{1,5}\s?pks?(?![a-z])/gi,
];

/** "x100": a pack size, unless the text before it ends in a digit ("M3 x12" is a size). */
const PACK_TIMES = /(?<![a-z0-9])x\s?\d{2,5}(?![a-z0-9])/gi;

/** The text with the shop code taken out, at its last occurrence, and the separator before it. */
function withoutShopCode(name: string): string {
  const code = extractProductCode(name);
  if (!code || STANDARD_CODE.test(code)) return name;
  // asciiForms maps one character to one character, so positions agree.
  const at = asciiForms(name).lastIndexOf(code);
  if (at < 0) return name;
  let before = name.slice(0, at).trimEnd();
  if (before.length > 0 && CODE_SEPARATORS.has(before.at(-1) ?? "")) {
    before = before.slice(0, -1).trimEnd();
  }
  return `${before} ${name.slice(at + code.length)}`;
}

/**
 * The name without its shop code and pack count, for reading only (2.3 step
 * 2). "M3 x 12 BHCS Machine Screw (10PCS) - AA175" gives "M3 x 12 BHCS Machine
 * Screw". A standard that looks like a shop code ("DIN985") stays, and so does
 * an "x12" that follows a digit. Whitespace is collapsed and the ends are
 * trimmed. Never used for `partDrawing`.
 */
export function stripNoise(name: string): string {
  let text = withoutShopCode(name);
  for (const pattern of PACK_PATTERNS) text = text.replace(pattern, " ");
  text = text.replace(PACK_TIMES, (match, offset: number, whole: string) =>
    /\d$/.test(whole.slice(0, offset).trimEnd()) ? match : " ",
  );
  return text.replace(/\s+/g, " ").trim();
}
