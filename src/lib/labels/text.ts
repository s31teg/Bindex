/**
 * Text handling for label lines: upper-casing, folding to ASCII, truncation
 * and word wrapping. Pure and browser-safe.
 */

/** Characters with a fixed ASCII replacement, applied before NFKD. */
const FOLD_MAP: Readonly<Record<string, string>> = {
  "×": "x",
  "°": "deg",
  Ø: "dia",
  ø: "dia",
  "⌀": "dia",
  µ: "u",
  μ: "u",
  "‘": "'",
  "’": "'",
  "‚": "'",
  "‛": "'",
  "“": '"',
  "”": '"',
  "„": '"',
  "‟": '"',
  // Not in the brief, but dropping a dash or a fraction slash would change the meaning.
  "‐": "-",
  "‑": "-",
  "‒": "-",
  "–": "-",
  "—": "-",
  "−": "-",
  "⁄": "/",
};

/**
 * Folds text to printable ASCII. The printer font's glyph coverage is
 * unverified, so this is on by default: × becomes x, ° deg, Ø ø ⌀ dia, µ u,
 * curly quotes straight; anything else is decomposed (NFKD) and whatever is
 * still not ASCII is dropped (so é becomes e).
 */
export function asciiFold(text: string): string {
  let out = "";
  for (const char of text) {
    // Mapped before NFKD (Ø has no decomposition) and after it (½ decomposes
    // to 1 + fraction slash + 2).
    const mapped = FOLD_MAP[char];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    for (const part of char.normalize("NFKD")) out += FOLD_MAP[part] ?? part;
  }
  // biome-ignore lint/suspicious/noControlCharactersInRegex: keeps only printable ASCII and controls
  return out.replace(/[^\u0000-\u007f]/g, "");
}

/**
 * Upper-cases a label line. The micro sign stays as it is: its upper case is
 * the Greek capital mu, which no fold or font would treat as a micro sign.
 */
export function upperCase(text: string): string {
  let out = "";
  for (const char of text) {
    out += char === "µ" || char === "μ" ? char : char.toUpperCase();
  }
  return out;
}

/**
 * A label line for a printer whose glyph coverage is unverified: upper-case
 * ASCII, except that the multiplication sign becomes a lower-case x
 * ("M3x5x4"). A capital X between figures reads as a letter in a part number;
 * the lower-case one reads as the sign.
 */
export function foldLabelLine(text: string): string {
  return text
    .split("×")
    .map((part) => upperCase(asciiFold(part)))
    .join("x");
}

/** Trims and collapses runs of whitespace to single spaces. */
export function tidy(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Length in characters (code points), not UTF-16 units. */
export function charLength(text: string): number {
  let n = 0;
  for (const _ of text) n += 1;
  return n;
}

export const ELLIPSIS = "..";

/**
 * Cuts text to at most maxChars characters. Over-long text keeps its start and
 * ends in "..", with trailing spaces before the dots removed.
 */
export function truncateText(
  text: string,
  maxChars: number,
): { text: string; truncated: boolean } {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return { text, truncated: false };
  if (maxChars <= ELLIPSIS.length) {
    return { text: ELLIPSIS.slice(0, Math.max(0, maxChars)), truncated: true };
  }
  const head = chars
    .slice(0, maxChars - ELLIPSIS.length)
    .join("")
    .trimEnd();
  return { text: head + ELLIPSIS, truncated: true };
}

/**
 * Splits a name over two lines at a word boundary: as many whole words as fit
 * on the first line, the rest on the second. A name that fits stays on one
 * line. A first word longer than the line goes on its own, for the fitter to
 * truncate.
 */
export function wrapTwoLines(text: string, maxChars: number): [string, string] {
  const clean = tidy(text);
  if (charLength(clean) <= maxChars) return [clean, ""];
  const words = clean.split(" ");
  let first = words[0] ?? "";
  let used = 1;
  while (used < words.length) {
    const next = `${first} ${words[used]}`;
    if (charLength(next) > maxChars) break;
    first = next;
    used += 1;
  }
  return [first, words.slice(used).join(" ")];
}

/**
 * Splits text over several lines at word boundaries, each line with its own
 * character budget: as many whole words as fit on a line go on it. A word
 * longer than its line stands alone (the fitter truncates it), and whatever is
 * left after the last line joins that line, so nothing is lost before fitting.
 */
export function wrapLines(text: string, maxChars: readonly number[]): string[] {
  const words = tidy(text).split(" ").filter(Boolean);
  const lines: string[] = [];
  let index = 0;
  for (const [row, budget] of maxChars.entries()) {
    if (index >= words.length) {
      lines.push("");
      continue;
    }
    if (row === maxChars.length - 1) {
      lines.push(words.slice(index).join(" "));
      index = words.length;
      continue;
    }
    let line = words[index] ?? "";
    index += 1;
    while (index < words.length) {
      const next = `${line} ${words[index]}`;
      if (charLength(next) > budget) break;
      line = next;
      index += 1;
    }
    lines.push(line);
  }
  return lines;
}
