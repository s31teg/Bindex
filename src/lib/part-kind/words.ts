/**
 * The words Bindex reads in a part's name: the lists and the small functions
 * that `partDrawing` (the pictures of parts) is built on, and that the part
 * reader shares. Moved here unchanged from `@/lib/part-picture/drawing`, so
 * that there is one vocabulary; the golden file of
 * `src/lib/part-picture/drawing.golden.test.ts` proves the pictures did not
 * change. Imports nothing.
 */

export const PART_TYPES = [
  "bhcs",
  "shcs",
  "fhcs",
  "nut",
  "washer",
  "insert",
] as const;
export type PartType = (typeof PART_TYPES)[number];

/** The plural forms of the words the phrases use, so "Heat Set Inserts" reads as "heat set insert". */
export const SINGULAR: Record<string, string> = {
  screws: "screw",
  bolts: "bolt",
  nuts: "nut",
  washers: "washer",
  inserts: "insert",
};

/** Lower case words: letters and digits (and a dot between digits), everything else a break. */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[×*]/g, " x ")
    .replace(/(\d)x(?=\d)/g, "$1 x ")
    .replace(/[^a-z0-9.]+/g, " ")
    .replace(/(?<![0-9])\.|\.(?![0-9])/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((word) => SINGULAR[word] ?? word);
}

/** The standards each type follows. A standard number that is not listed for the type names another part: no picture. */
export const STANDARDS: Record<PartType, readonly number[]> = {
  bhcs: [7380],
  shcs: [912, 4762],
  fhcs: [7991, 10642],
  nut: [934, 4032],
  washer: [125, 7089],
  insert: [],
};
export const REFERENCE_WORDS = new Set(["din", "iso", "en"]);

/**
 * Takes the standard numbers out of the words: "ISO 4762", "DIN 912",
 * "DIN912", "ISO 7380-1". Returns the other words and the numbers, or null
 * for a part of a standard that is not the one drawn (ISO 7380-2 is the
 * flanged button head). "din" and "iso" alone change nothing; "en" alone is
 * left in as an unknown word.
 */
export function splitStandards(
  words: string[],
): { words: string[]; numbers: number[] } | null {
  const rest: string[] = [];
  const numbers: number[] = [];
  const takePart = (next: string | undefined, standard: number): boolean => {
    // "7380-1" is the button head, "7380-2" the flanged one.
    return !(standard === 7380 && next === "2");
  };
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    const glued = /^(?:din|iso|en)(\d{2,5})$/.exec(word);
    if (glued?.[1]) {
      const standard = Number(glued[1]);
      numbers.push(standard);
      if (!takePart(words[i + 1], standard)) return null;
      if (standard === 7380 && words[i + 1] === "1") i++;
      continue;
    }
    if (!REFERENCE_WORDS.has(word)) {
      rest.push(word);
      continue;
    }
    let j = i;
    while (REFERENCE_WORDS.has(words[j] ?? "")) j++;
    const standard = /^\d{2,5}$/.test(words[j] ?? "") ? Number(words[j]) : null;
    if (standard === null) {
      for (const w of words.slice(i, j)) if (w === "en") rest.push(w);
      i = j - 1;
      continue;
    }
    numbers.push(standard);
    if (!takePart(words[j + 1], standard)) return null;
    i = standard === 7380 && words[j + 1] === "1" ? j + 1 : j;
  }
  return { words: rest, numbers };
}

/** Words that change nothing about the picture, whatever the type. */
export const COMMON = new Set([
  "machine",
  "metric",
  "standard",
  "x",
  "mm",
  "pcs",
  "pc",
]);

/** Words each type allows besides its own phrase words, finishes, metals and sizes. */
export const ALLOWED: Record<PartType, ReadonlySet<string>> = {
  bhcs: new Set(),
  shcs: new Set(),
  fhcs: new Set(),
  nut: new Set(["nut", "nuts", "hex", "hexagon", "hexagonal", "full"]),
  washer: new Set(["washer", "washers", "flat", "plain"]),
  insert: new Set([
    "insert",
    "inserts",
    "heat",
    "set",
    "heatset",
    "threaded",
    "round",
    "knurled",
    "nut",
    "nuts",
  ]),
};
export const SCREW_ALLOWED = new Set([
  "screw",
  "screws",
  "bolt",
  "bolts",
  "hex",
  "hexagon",
  "hexagonal",
  "socket",
  "allen",
  "head",
  "cap",
  "full",
  "thread",
  "threaded",
  "bhcs",
  "shcs",
  "fhcs",
  "csk",
  "countersunk",
  "flat",
  "flathead",
  "button",
]);

/** Materials (and finishes) that are a plain metal: they give the steel finish. */
export const STEEL_WORDS = new Set([
  "steel",
  "stainless",
  "carbon",
  "alloy",
  "zinc",
  "plated",
  "galvanised",
  "galvanized",
  "nickel",
  "chrome",
  "oxide",
  "a2",
  "a4",
  "ss",
  "ss304",
  "ss316",
  "304",
  "316",
  "iron",
  "bright",
  "metal",
  "metallic",
  "hardened",
  "grade",
  "class",
  "aluminium",
  "aluminum",
  "titanium",
]);
/** A strength grade that changes nothing: "12.9", "8.8", "10.9". (A stainless grade, 304 or 316, is in the metals.) */
export const GRADE = /^\d{1,2}\.\d$/;

/** Words that, in the name, tell the head of a screw (or that it is an insert, a nut, a washer). */
export const BHCS_PHRASES = [["bhcs"], ["button", "screw"]];
export const SHCS_PHRASES = [["shcs"], ["cap", "screw"]];
export const FHCS_PHRASES = [["fhcs"], ["countersunk"], ["csk"]];
/** Phrases that name a head and need a screw word beside them: "Socket Head" alone is not enough. */
export const BHCS_HEAD_PHRASES = [["button", "head"]];
export const SHCS_HEAD_PHRASES = [
  ["socket", "head"],
  ["socket", "cap"],
  ["allen", "head"],
];
export const FHCS_HEAD_PHRASES = [["flat", "head"], ["flathead"]];
export const INSERT_PHRASES = [
  ["heat", "insert"],
  ["heat", "set", "insert"],
  ["heatset", "insert"],
  ["threaded", "insert"],
  ["insert", "nut"],
];

export function hasPhrase(words: string[], phrases: string[][]): boolean {
  return phrases.some((phrase) => {
    for (let start = 0; start + phrase.length <= words.length; start++) {
      if (phrase.every((word, i) => words[start + i] === word)) return true;
    }
    return false;
  });
}

/**
 * A word that is a size: "m3", a number of one or two digits, a number with a
 * unit ("8mm", "100pcs"), "d5" and "l4" (diameter and length of an insert). A
 * longer bare number could be a standard's number ("Cap Screw 933"), so it
 * counts only beside a sign or a unit (see `onlyKnownWords`).
 */
export function isSizeWord(word: string): boolean {
  return (
    /^m\d+(?:\.\d+)?$/.test(word) ||
    /^[dl]?\d{1,2}(?:\.\d+)?$/.test(word) ||
    /^\d+(?:\.\d+)?(?:mm|pcs|pc)$/.test(word)
  );
}

/** A longer bare number is a quantity or a length when it follows a sign ("x 100") or is followed by a unit ("100 pcs"). */
export function isNumberInContext(words: string[], i: number): boolean {
  if (!/^\d+(?:\.\d+)?$/.test(words[i] ?? "")) return false;
  return (
    words[i - 1] === "x" ||
    words[i + 1] === "pcs" ||
    words[i + 1] === "pc" ||
    words[i + 1] === "mm"
  );
}

export function typeOf(words: string[]): PartType | null {
  if (hasPhrase(words, INSERT_PHRASES)) return "insert";
  const screwWord = words.includes("screw") || words.includes("bolt");
  const named = (phrases: string[][], headPhrases: string[][]) =>
    hasPhrase(words, phrases) || (screwWord && hasPhrase(words, headPhrases));
  // The button and flat head phrases are more specific than "socket cap".
  // Beside a screw word the bare words say the same: "Button Socket Cap
  // Screw" is a button head and "Flat Cap Screw" a flat head, never a socket
  // head cap screw.
  const bareButton = screwWord && words.includes("button");
  const bareFlat =
    screwWord && (words.includes("flat") || words.includes("flathead"));
  const specific: PartType[] = [];
  if (named(BHCS_PHRASES, BHCS_HEAD_PHRASES) || bareButton) {
    specific.push("bhcs");
  }
  if (named(FHCS_PHRASES, FHCS_HEAD_PHRASES) || bareFlat) {
    specific.push("fhcs");
  }
  if (specific.length > 1) return null;
  if (specific[0]) return specific[0];
  if (named(SHCS_PHRASES, SHCS_HEAD_PHRASES)) return "shcs";
  // A bare "nut" or "washer", with no screw words, is a nut or a washer.
  const nut = words.includes("nut");
  const washer = words.includes("washer");
  if (nut && !washer) return "nut";
  if (washer && !nut) return "washer";
  return null;
}

/** True when every word of the name is a known one: a type word, a neutral one, a size, a finish or a metal. */
export function onlyKnownWords(words: string[], type: PartType): boolean {
  const own =
    type === "bhcs" || type === "shcs" || type === "fhcs"
      ? SCREW_ALLOWED
      : ALLOWED[type];
  return words.every(
    (word, i) =>
      isNumberInContext(words, i) ||
      COMMON.has(word) ||
      own.has(word) ||
      isSizeWord(word) ||
      GRADE.test(word) ||
      STEEL_WORDS.has(word) ||
      word === "black" ||
      word === "brass",
  );
}
