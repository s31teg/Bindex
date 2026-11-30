import { MONTHS_SHORT } from "./months";

/**
 * Loose contents (design-spec amendment 42): the short list of names a place
 * keeps without counting them. Pure rules shared by the server and the
 * browser: how a line is cleaned and compared, how typed text is split, how a
 * trailing count is told from a name, which suggested names are refused, and
 * which lines of a list a search found.
 */

/** A line of the list, in characters. */
export const LOOSE_LINE_MAX = 80;
/** Lines in a list. */
export const LOOSE_LINES_MAX = 50;
/** Names in a waiting suggestion. */
export const LOOSE_SUGGESTIONS_MAX = 25;
/** A suggested name, in characters; a longer one is a description and is dropped. */
export const LOOSE_NAME_MAX = 60;

/** Why a reading found little: the photo's own note, stored with a suggestion. */
export const LOOSE_NOTES = ["too_dark", "blurred", "nothing_seen"] as const;
export type LooseNote = (typeof LOOSE_NOTES)[number];

// Control characters and format characters, whatever their script: C0 and C1
// controls, zero-width characters, bidirectional controls and overrides (the
// Arabic letter mark too), the soft hyphen, the word joiner and the invisible
// operators. All of them can hide or reorder text; none belongs in a name. A
// superset of REASON_CHARS in src/server/services/vision.ts.
const HIDDEN_CHARS = /[\p{Cc}\p{Cf}]/gu;

/** Hidden characters become spaces, runs of white space one space, trimmed. */
export function cleanLooseLine(text: string): string {
  return text.replace(HIDDEN_CHARS, " ").replace(/\s+/g, " ").trim();
}

/**
 * What two lines are compared by: cleaned, NFKC, lower case. JavaScript's
 * lower case on purpose: SQL `lower()` follows the database's LC_CTYPE.
 */
export function looseKey(text: string): string {
  return cleanLooseLine(text).normalize("NFKC").toLowerCase();
}

/** Typed text split on commas and new lines, each part cleaned, empties dropped. */
export function splitTypedLines(text: string): string[] {
  return text
    .split(/[,\r\n]+/)
    .map(cleanLooseLine)
    .filter((line) => line !== "");
}

/**
 * A trailing count (" ×6", " x6", " X6", " x 6", 1 to 999) after a part that
 * does not end in a digit: "USB sticks ×6" is "USB sticks" and 6. "Screws M3 x 8"
 * ends its part in a digit, "M3x8" has no space before the x, so neither has one.
 */
export function stripCount(line: string): {
  name: string;
  count: number | null;
} {
  const match = /^(.*[^\d\s])\s+[x×X]\s?(\d{1,3})$/u.exec(line.trim());
  if (match) {
    const count = Number(match[2]);
    const name = (match[1] ?? "").trim();
    if (count >= 1 && count <= 999 && name !== "") return { name, count };
  }
  return { name: line, count: null };
}

/**
 * The privacy filter for suggested names: true for a name that looks like text
 * copied from a photo. Four or more digits in a row (spaces, dots, dashes and
 * slashes between digits ignored), an "@", "http", "www.", a dot between a
 * letter and two or more letters (".com", ".co.uk"), or more than 6 words.
 */
export function looksCopied(name: string): boolean {
  // Digits of every script count ("０１２３" full-width, "٠١٢٣" Arabic-Indic),
  // and the compatibility forms are folded first, as `looseKey` does.
  const folded = name.normalize("NFKC");
  const digits = folded.replace(/(?<=\p{Nd})[\s.\-/]+(?=\p{Nd})/gu, "");
  if (/\p{Nd}{4}/u.test(digits)) return true;
  if (folded.includes("@")) return true;
  const lower = folded.toLowerCase();
  if (lower.includes("http") || lower.includes("www.")) return true;
  if (/\p{L}\.\p{L}{2,}/u.test(folded)) return true;
  return folded.split(/\s+/u).filter((word) => word !== "").length > 6;
}

/** The words of a query, split as `toTsQuery` (src/server/services/items.ts) splits. */
function queryWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}.]+/u)
    .map((word) => word.replace(/^\.+|\.+$/g, ""))
    .filter((word) => word.length > 0);
}

/**
 * Which lines of a list a search found, to mark them on the place's page. A
 * line is found when every word of the query is the start of a word of the line
 * (a word of 4 or more letters ending in "s" also without the "s"), ignoring
 * case; or when the query without spaces is contained in the line without
 * spaces ("powerbank" in "Power bank").
 */
export function markFound(lines: readonly string[], query: string): boolean[] {
  const wanted = queryWords(query);
  const squashed = query.toLowerCase().replace(/\s+/gu, "");
  return lines.map((line) => {
    if (wanted.length === 0) return false;
    const words = queryWords(line);
    const everyWord = wanted.every((want) => {
      const forms = [want];
      if (/^\p{L}{3,}s$/u.test(want)) forms.push(want.slice(0, -1));
      return words.some((word) => forms.some((form) => word.startsWith(form)));
    });
    if (everyWord) return true;
    return (
      squashed !== "" &&
      line.toLowerCase().replace(/\s+/gu, "").includes(squashed)
    );
  });
}

/** "Power bank, USB sticks, SD cards and 2 more"; no "and n more" when all are shown. */
export function looseSummary(lines: readonly string[], shown: number): string {
  const head = lines.slice(0, Math.max(shown, 0));
  const text = head.join(", ");
  const more = lines.length - head.length;
  return more > 0 ? `${text} and ${more} more` : text;
}

/**
 * "3 Nov 2026", in the machine's own time zone. Called on the server only (the
 * place pages' loader and the MCP read tools): the client gets the string, so
 * no time zone can differ (test/hydration-boundary.test.ts keeps client files
 * from naming it). The month comes from the app's one table.
 */
export function formatLooseDate(date: Date | string): string {
  const day = new Date(date);
  return `${day.getDate()} ${MONTHS_SHORT[day.getMonth()]} ${day.getFullYear()}`;
}
