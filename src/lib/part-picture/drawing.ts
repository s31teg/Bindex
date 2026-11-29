import {
  GRADE,
  isSizeWord,
  onlyKnownWords,
  type PartType,
  STANDARDS,
  STEEL_WORDS,
  splitStandards,
  typeOf,
  wordsOf,
} from "@/lib/part-kind/words";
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

export { PART_TYPES, type PartType } from "@/lib/part-kind/words";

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
