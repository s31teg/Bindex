/**
 * The characters a part of the library may be written in.
 *
 * Contributor text is plain text, and only these classes are saved:
 *
 *  - the name class: ASCII letters, digits, the accented letters below, a
 *    space and - . , ( ) / ×   (title, names, standard, plain size labels);
 *  - the sources class: the name class plus : ; ' " ! ? % + = * & and the new
 *    line (sources, and the change summaries that are public in the history).
 *
 * NFKC is applied before a description is checked, so compatibility forms
 * become plain ones; an angle bracket, a backtick, a bidirectional control, a
 * zero-width character and any other invisible character are outside every
 * class. `inSourcesClass` and `hasHiddenCharacter` are the twins of the
 * database functions library_sources_text_ok and library_plain_text_ok: the
 * site's tests run both on the same corpus, so a change here is a change there.
 *
 * Pure, with no Node built-in: this folder is copied to the library site.
 */

const ACCENTED_LOWER = "àáâäãåçèéêëìíîïñòóôöõøùúûüýÿæœß";
const ACCENTED_UPPER = "ÀÁÂÄÃÅÇÈÉÊËÌÍÎÏÑÒÓÔÖÕØÙÚÛÜÝŸÆŒ";

/** The hyphen leads, so that nothing appended after it makes a range. */
const NAME_BODY = `-A-Za-z0-9${ACCENTED_UPPER}${ACCENTED_LOWER} .,()/×`;
const SOURCES_BODY = `${NAME_BODY}\\n:;'"!?%+=*&`;

const NAME_CLASS = new RegExp(`^[${NAME_BODY}]*$`);
const SOURCES_CLASS = new RegExp(`^[${SOURCES_BODY}]*$`);
const NAME_CHARACTER = new RegExp(`^[${NAME_BODY}]$`);
const SOURCES_CHARACTER = new RegExp(`^[${SOURCES_BODY}]$`);

/**
 * What the database's library_plain_text_ok refuses: every control character
 * (\p{Cc}: U+0000 to U+001F and U+007F to U+009F) but the new line, and the
 * soft hyphen, the Arabic letter mark, the Mongolian vowel separator, the
 * zero-width and direction marks, the invisible operators and the byte-order mark.
 */
const HIDDEN =
  /(?!\n)[\p{Cc}\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/u;

/** True when every character of `text` is in the name class (an empty text passes: a length is another check). */
export function inNameClass(text: string): boolean {
  return NAME_CLASS.test(text);
}

/** True when every character of `text` is in the sources class. Twin of library_sources_text_ok. */
export function inSourcesClass(text: string): boolean {
  return SOURCES_CLASS.test(text);
}

/** A character as "U+XXXX" (four digits at least, capitals). */
export function codePointLabel(character: string): string {
  const code = character.codePointAt(0) ?? 0;
  return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * The first control character (the new line apart) or invisible or
 * direction-changing mark of `text`, as "U+XXXX"; null when there is none.
 * Twin of library_plain_text_ok (which is `hasHiddenCharacter(text) === null`).
 */
export function hasHiddenCharacter(text: string): string | null {
  const found = HIDDEN.exec(text);
  return found ? codePointLabel(found[0]) : null;
}

/**
 * How a refused character is shown to the person. A
 * character a person can see (printable ASCII U+0021 to U+007E, or any
 * character whose general category is a letter, a number, punctuation or a
 * symbol) is shown as itself in double quotes and its code in brackets:
 * `"@" (U+0040)`. Every other character (a control, a format character such
 * as U+200B or a direction mark, a separator other than the plain space, a
 * combining mark alone, a private-use or unassigned code) is shown by its code
 * alone: `U+200B`. `character` is one code point.
 */
export function shownCharacter(character: string): string {
  const code = codePointLabel(character);
  const visible =
    /^[\u0021-\u007e]$/.test(character) ||
    /^[\p{L}\p{N}\p{P}\p{S}]$/u.test(character);
  return visible ? `"${character}" (${code})` : code;
}

/**
 * The first character of `text` outside the class, as `shownCharacter` writes
 * it; null when every character is inside. Characters are code points, so an
 * emoji is one.
 */
export function firstOutsideClass(
  text: string,
  kind: "name" | "sources",
): string | null {
  const allowed = kind === "name" ? NAME_CHARACTER : SOURCES_CHARACTER;
  for (const character of text) {
    if (!allowed.test(character)) return shownCharacter(character);
  }
  return null;
}

/**
 * What counts as white space when a text is made plain: JavaScript's `\s`
 * without U+FEFF. `\s` and `trim()` take the byte-order mark (a zero-width
 * no-break space) for a space, which would turn a hidden character into a
 * visible one in silence; it must stay, to be refused by name.
 */
const SPACE = "[^\\S\\uFEFF]";
const SPACES = new RegExp(`${SPACE}+`, "g");
const SPACES_BUT_NEW_LINE = /[^\S\n\uFEFF]+/g;
const ENDS = new RegExp(`^${SPACE}+|${SPACE}+$`, "g");

/** One line of text: NFKC, every run of whitespace one space, the ends trimmed. */
export function normaliseLine(text: string): string {
  return text.normalize("NFKC").replace(SPACES, " ").replace(ENDS, "");
}

/**
 * Text that may hold new lines (the sources): NFKC, each line's runs of
 * spaces collapsed and its ends trimmed, a run of empty lines one empty line,
 * and no empty line at either end.
 */
export function normaliseLines(text: string): string {
  const lines = text
    .normalize("NFKC")
    .replace(/\r\n?|\u2028|\u2029/g, "\n")
    .split("\n")
    .map((line) => line.replace(SPACES_BUT_NEW_LINE, " ").replace(ENDS, ""));
  const kept: string[] = [];
  for (const line of lines) {
    if (line === "" && (kept.length === 0 || kept[kept.length - 1] === "")) {
      continue;
    }
    kept.push(line);
  }
  while (kept.length > 0 && kept[kept.length - 1] === "") kept.pop();
  return kept.join("\n");
}

/** A word with a digit, or all capitals of two letters or more ("ISO", "DIN", "BT3", "A2"): kept as typed. */
function keepsCase(word: string): boolean {
  if (/[0-9]/.test(word)) return true;
  const letters = word.match(/\p{L}/gu) ?? [];
  return letters.length >= 2 && letters.every((l) => l === l.toUpperCase());
}

/**
 * Sentence case: the first letter upper-cased; a later word kept as typed if
 * it has a digit or is all capitals of two letters or more, else lower-cased.
 * The first word follows the same rule, then its first letter is a capital.
 * The text is one line (run `normaliseLine` first).
 */
export function sentenceCase(text: string): string {
  const words = text
    .split(" ")
    .map((word) => (keepsCase(word) ? word : word.toLowerCase()));
  const joined = words.join(" ");
  const first = /\p{L}/u.exec(joined);
  if (!first) return joined;
  const at = first.index;
  return (
    joined.slice(0, at) +
    first[0].toUpperCase() +
    joined.slice(at + first[0].length)
  );
}
