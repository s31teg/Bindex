import {
  fhcsMinLength,
  INSERT_LENGTH_RANGE,
  INSERT_TYPICAL,
  insertOdRange,
  SCREW_LENGTH_RANGE,
  THREAD_PITCH,
  THREAD_SIZES,
  type ThreadSize,
  typicalScrewLength,
} from "./dimensions";

/**
 * What to draw for an item: decided from its name, spec (size), material and
 * kind, and nothing else. Pure; shared by the server and the browser.
 *
 * The rule is "no picture rather than a wrong one". A part is drawn only when
 * every word of its name is either one that names the type or one that is
 * known to change nothing (a material, "machine", "metric"...). A word that
 * is not known ("nyloc", "wing", "spring", "flange", "grub") stops the
 * picture, so a name that says more than Bindex understands gets none. A
 * standard's number ("DIN 985", "ISO 4017") is not a neutral word either: it
 * is accepted only when it is the number of the standard the picture follows
 * for that type, because a different number names a different part.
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

export const PART_MATERIALS = ["steel", "black", "brass"] as const;
export type PartMaterial = (typeof PART_MATERIALS)[number];

/** What to draw. `length` and `outerDiameter` are in mm; null where the type has none. */
export type PartDrawing = {
  type: PartType;
  thread: ThreadSize;
  /** Screws and inserts: the length, a multiple of 0.5 mm. Nuts and washers: null. */
  length: number | null;
  /** Inserts only: the outside diameter, a multiple of 0.1 mm. Otherwise null. */
  outerDiameter: number | null;
  material: PartMaterial;
};

export type PartInput = {
  name: string | null | undefined;
  spec?: string | null;
  material?: string | null;
  /** "tool" never gets a picture. */
  kind?: string | null;
};

// --- Words ---------------------------------------------------------------------

/** Rounds to a multiple of `step`, without floating point noise. */
export function roundTo(value: number, step: number): number {
  return Number((Math.round(value / step) * step).toFixed(3));
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The plural forms of the words the phrases use, so "Heat Set Inserts" reads as "heat set insert". */
const SINGULAR: Record<string, string> = {
  screws: "screw",
  bolts: "bolt",
  nuts: "nut",
  washers: "washer",
  inserts: "insert",
};

/** Lower case words: letters and digits (and a dot between digits), everything else a break. */
function wordsOf(text: string): string[] {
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
const STANDARDS: Record<PartType, readonly number[]> = {
  bhcs: [7380],
  shcs: [912, 4762],
  fhcs: [7991, 10642],
  nut: [934, 4032],
  washer: [125, 7089],
  insert: [],
};
const REFERENCE_WORDS = new Set(["din", "iso", "en"]);

/**
 * Takes the standard numbers out of the words: "ISO 4762", "DIN 912",
 * "DIN912", "ISO 7380-1". Returns the other words and the numbers, or null
 * for a part of a standard that is not the one drawn (ISO 7380-2 is the
 * flanged button head). "din" and "iso" alone change nothing; "en" alone is
 * left in as an unknown word.
 */
function splitStandards(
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
const COMMON = new Set([
  "machine",
  "metric",
  "standard",
  "x",
  "mm",
  "pcs",
  "pc",
]);

/** Words each type allows besides its own phrase words, finishes, metals and sizes. */
const ALLOWED: Record<PartType, ReadonlySet<string>> = {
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
const SCREW_ALLOWED = new Set([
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
const STEEL_WORDS = new Set([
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
const GRADE = /^\d{1,2}\.\d$/;

/** Words that, in the name, tell the head of a screw (or that it is an insert, a nut, a washer). */
const BHCS_PHRASES = [["bhcs"], ["button", "screw"]];
const SHCS_PHRASES = [["shcs"], ["cap", "screw"]];
const FHCS_PHRASES = [["fhcs"], ["countersunk"], ["csk"]];
/** Phrases that name a head and need a screw word beside them: "Socket Head" alone is not enough. */
const BHCS_HEAD_PHRASES = [["button", "head"]];
const SHCS_HEAD_PHRASES = [
  ["socket", "head"],
  ["socket", "cap"],
  ["allen", "head"],
];
const FHCS_HEAD_PHRASES = [["flat", "head"], ["flathead"]];
const INSERT_PHRASES = [
  ["heat", "insert"],
  ["heat", "set", "insert"],
  ["heatset", "insert"],
  ["threaded", "insert"],
  ["insert", "nut"],
];

function hasPhrase(words: string[], phrases: string[][]): boolean {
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
function isSizeWord(word: string): boolean {
  return (
    /^m\d+(?:\.\d+)?$/.test(word) ||
    /^[dl]?\d{1,2}(?:\.\d+)?$/.test(word) ||
    /^\d+(?:\.\d+)?(?:mm|pcs|pc)$/.test(word)
  );
}

/** A longer bare number is a quantity or a length when it follows a sign ("x 100") or is followed by a unit ("100 pcs"). */
function isNumberInContext(words: string[], i: number): boolean {
  if (!/^\d+(?:\.\d+)?$/.test(words[i] ?? "")) return false;
  return (
    words[i - 1] === "x" ||
    words[i + 1] === "pcs" ||
    words[i + 1] === "pc" ||
    words[i + 1] === "mm"
  );
}

// --- Material ---------------------------------------------------------------------

/**
 * "black" gives the dark finish, "brass" gives brass, a metal or nothing at
 * all gives steel. Any other word (nylon, N52 ...) is a material this build
 * does not draw: undefined, and the part gets no picture. The words of the
 * name count too ("Black BHCS Screw").
 */
function materialOf(
  material: string | null | undefined,
  nameWords: string[],
): PartMaterial | undefined {
  const words = [...wordsOf(material ?? "")];
  // From the name only the finishes count; its other words are checked elsewhere.
  for (const word of nameWords) {
    if (word === "black" || word === "brass") words.push(word);
  }
  const black = words.includes("black");
  const brass = words.includes("brass");
  if (black && brass) return undefined;
  for (const word of words) {
    if (word === "black" || word === "brass") continue;
    if (STEEL_WORDS.has(word) || GRADE.test(word) || isSizeWord(word)) continue;
    return undefined;
  }
  return black ? "black" : brass ? "brass" : "steel";
}

// --- Size --------------------------------------------------------------------------

type Spec = { thread: ThreadSize; numbers: number[] };

/** "8", "8mm", "d5", "L4": a number after a multiplication sign. */
function numberAfterSign(word: string | undefined): number | null {
  const match = /^[dl]?(\d+(?:\.\d+)?)(?:mm)?$/.exec(word ?? "");
  const value = match?.[1] ? Number(match[1]) : Number.NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Reads a size from the words, starting at an "m3"-style word: the thread
 * (when it is one of the tables'), then at most three numbers after
 * multiplication signs. A coarse pitch right after the thread ("M3-0.5",
 * "M3x0.5x8") is dropped: it is never a length or a diameter that is drawn
 * (every length and outside diameter is at least 2 mm, every coarse pitch is
 * under 2 mm). `end` is the index of the first word it did not use.
 */
function readSize(
  words: string[],
  start: number,
): (Spec & { end: number }) | null {
  const match = /^m(\d{1,2}(?:\.\d+)?)$/.exec(words[start] ?? "");
  if (!match?.[1]) return null;
  const thread = `M${Number(match[1])}`;
  if (!(THREAD_SIZES as readonly string[]).includes(thread)) return null;
  const pitch = THREAD_PITCH[thread as ThreadSize];
  let i = start + 1;
  // "M3-0.5": the pitch follows the thread with no sign between.
  if (numberAfterSign(words[i]) === pitch && words[i]?.[0] !== "d") i++;
  const numbers: number[] = [];
  while (words[i] === "x" && numbers.length < 3) {
    const value = numberAfterSign(words[i + 1]);
    if (value === null) break;
    if (numbers.length === 0 && value === pitch) {
      // "M3x0.5x8": the pitch as the first number.
    } else {
      numbers.push(value);
    }
    i += 2;
  }
  if (words[i] === "mm") i++;
  return { thread: thread as ThreadSize, numbers, end: i };
}

/** A spec: the whole text must be one size ("M3×8", "m3 x 5 x 4", "M3-0.5 x 8", "M3 x D5 x L4"). */
function parseSpec(spec: string | null | undefined): Spec | null {
  const words = wordsOf(spec ?? "");
  const size = readSize(words, 0);
  if (!size || size.end !== words.length) return null;
  return { thread: size.thread, numbers: size.numbers };
}

/**
 * The size written in the name ("M3 x 8 Socket Head Cap Screws", "Heat set
 * inserts M3x5x4"), used only when the spec is empty. A name with two
 * threads in it ("M3 and M4 assortment") gives none.
 */
function sizeFromName(words: string[]): Spec | null {
  const starts = words.flatMap((word, i) => (/^m\d/.test(word) ? [i] : []));
  if (starts.length !== 1) return null;
  const size = readSize(words, starts[0] as number);
  return size ? { thread: size.thread, numbers: size.numbers } : null;
}

// --- The decision -----------------------------------------------------------------

function typeOf(words: string[]): PartType | null {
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
function onlyKnownWords(words: string[], type: PartType): boolean {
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

/**
 * The picture a part gets, or null when Bindex cannot tell what it is.
 * Never throws and never guesses: see the notes at the top of this file.
 */
export function partDrawing(input: PartInput): PartDrawing | null {
  if (input.kind === "tool") return null;
  const name = input.name?.trim();
  if (!name) return null;
  const split = splitStandards(wordsOf(name));
  if (!split) return null;
  const { words, numbers: standards } = split;

  const type = typeOf(words);
  if (!type) return null;
  // A standard number must be the one this type follows ("DIN 985" is a nyloc nut).
  if (standards.some((n) => !STANDARDS[type].includes(n))) return null;
  if (!onlyKnownWords(words, type)) return null;
  // "Hex Head Cap Screw" and "Hex Cap Screw" are hex head bolts, not socket head screws.
  if (
    type === "shcs" &&
    (words.includes("hex") ||
      words.includes("hexagon") ||
      words.includes("hexagonal")) &&
    !words.includes("socket") &&
    !words.includes("allen") &&
    !words.includes("shcs")
  ) {
    return null;
  }
  const material = materialOf(input.material, words);
  if (!material) return null;

  const hasSpec = (input.spec ?? "").trim() !== "";
  const spec = hasSpec ? parseSpec(input.spec) : sizeFromName(words);
  if (!spec) return null;
  const { thread, numbers } = spec;

  if (type === "nut" || type === "washer") {
    if (numbers.length > 0) return null;
    return { type, thread, length: null, outerDiameter: null, material };
  }

  if (type === "insert") {
    let od: number;
    let length: number;
    if (numbers.length === 0) {
      const typical = INSERT_TYPICAL[thread];
      od = typical.od;
      length = typical.length;
    } else if (numbers.length === 2) {
      od = numbers[0] as number;
      length = numbers[1] as number;
    } else {
      // "M3×5" could be the outside diameter or the length.
      return null;
    }
    const range = insertOdRange(thread);
    if (od < range.min || od > range.max) return null;
    if (length < INSERT_LENGTH_RANGE.min || length > INSERT_LENGTH_RANGE.max) {
      return null;
    }
    return {
      type,
      thread,
      length: roundTo(length, 0.5),
      outerDiameter: roundTo(od, 0.1),
      material,
    };
  }

  // A screw: "M3×8", or the thread alone (a typical length is drawn).
  if (numbers.length > 1) return null;
  const length = numbers[0] ?? typicalScrewLength(thread);
  const shortest =
    type === "fhcs" ? fhcsMinLength(thread) : SCREW_LENGTH_RANGE.min;
  if (length < shortest || length > SCREW_LENGTH_RANGE.max) {
    return null;
  }
  return {
    type,
    thread,
    length: roundTo(length, 0.5),
    outerDiameter: null,
    material,
  };
}
