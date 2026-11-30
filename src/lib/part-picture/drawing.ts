import {
  DOWEL_WORDS,
  dWordsAgree,
  forMetalMark,
  GRADE,
  inchMark,
  isSizeWord,
  knownWords,
  MAGNET_MATERIAL_WORDS,
  MAGNET_WORDS,
  metalLockMark,
  N_GRADE,
  NEODYMIUM_WORDS,
  NYLOC_NUT_WORDS,
  newKindOf,
  nylocMark,
  onlyKnownWords,
  type PartType,
  PLUNGER_WORDS,
  readBtSize,
  readPlainSize,
  SQUARE_NUT_WORDS,
  STANDARDS,
  STEEL_WORDS,
  smoothMark,
  splitStandards,
  TAPPING_UNSETTLED,
  TAPPING_WORDS,
  threadedMark,
  typeOf,
  wordsOf,
} from "@/lib/part-kind/words";
import {
  BT_LENGTH_RANGE,
  dowelLengthRange,
  fhcsMinLength,
  INSERT_LENGTH_RANGE,
  INSERT_TYPICAL,
  insertOdRange,
  isBtDiameter,
  isDowelDiameter,
  isNylocThread,
  MAGNET_RANGE,
  magnetThicknessRange,
  PLUNGER_BODY,
  plungerKey,
  SCREW_LENGTH_RANGE,
  THREAD_PITCH,
  THREAD_SIZES,
  type ThreadSize,
  typicalScrewLength,
  WASHER_DIM_RANGE,
} from "./dimensions";
import type { PictureDrawing } from "./picture-drawing";

/**
 * What to draw for an item: decided from its name, spec (size), material and
 * kind, and nothing else. Pure; shared by the server and the browser.
 *
 * The rule is "no picture rather than a wrong one". A part is drawn only when
 * every word of its name is either one that names the type or one that is
 * known to change nothing (a material, "machine", "metric"...). A word that
 * is not known ("wing", "spring", "flange", "grub") stops the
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
 * What the decision of the six types a part's name decides (screws, nuts,
 * washers and inserts) gave before the other types were added. It is kept as
 * it was, so that whatever draws today draws the same: `partDrawing` runs it
 * first.
 */
export function todayDrawing(input: PartInput): PartDrawing | null {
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

// --- The types added after the six: dowel pins, magnets, plungers ------------------

/** The standards a dowel pin may name: parallel pins, ISO 2338, ISO 8734 and DIN 6325. */
const DOWEL_STANDARDS: readonly number[] = [2338, 8734, 6325];

const hasMWord = (words: string[]) => words.some((word) => /^m\d/.test(word));

/** The size a washer or a square nut named with its thread has, as `partDrawing` reads it. */
function threadSpec(
  input: PartInput,
  words: string[],
): { thread: ThreadSize; numbers: number[] } | null {
  const hasSpec = (input.spec ?? "").trim() !== "";
  return hasSpec ? parseSpec(input.spec) : sizeFromName(words);
}

function dowelDrawing(
  input: PartInput,
  words: string[],
  standards: number[],
): PictureDrawing | null {
  if (standards.some((n) => !DOWEL_STANDARDS.includes(n))) return null;
  if (!knownWords(words, DOWEL_WORDS, { metals: true, grade: true })) {
    return null;
  }
  const size = readPlainSize(words, input.spec);
  if (!size || size.length !== 2) return null;
  const [d, longest] = size as [number, number];
  if (!isDowelDiameter(d)) return null;
  const length = roundTo(longest, 0.5);
  const range = dowelLengthRange(d);
  if (length < range.min || length > range.max) return null;
  if (!dWordsAgree(words, d)) return null;
  // A metal must be named: a bare "Dowel Pins 8×40" is most often wood.
  const metal = [...wordsOf(input.material ?? ""), ...words].some(
    (word) => STEEL_WORDS.has(word) || word === "brass",
  );
  if (!metal) return null;
  const material = materialOf(input.material, words);
  if (!material) return null;
  return { type: "dowel", thread: null, length, outerDiameter: d, material };
}

function magnetDrawing(
  input: PartInput,
  words: string[],
  standards: number[],
): PictureDrawing | null {
  if (standards.length > 0) return null;
  if (!words.some((w) => w === "round" || w === "disc" || w === "disk")) {
    return null;
  }
  if (
    !knownWords(words, MAGNET_WORDS, { metals: false, grade: false }, (word) =>
      N_GRADE.test(word),
    )
  ) {
    return null;
  }
  const materialWords = wordsOf(input.material ?? "");
  if (
    !materialWords.every(
      (word) => MAGNET_MATERIAL_WORDS.has(word) || N_GRADE.test(word),
    )
  ) {
    return null;
  }
  // Neodymium must be named (a word or an N-grade): a ferrite disc is dark grey.
  if (
    ![...materialWords, ...words].some(
      (word) => NEODYMIUM_WORDS.has(word) || N_GRADE.test(word),
    )
  ) {
    return null;
  }
  const size = readPlainSize(words, input.spec);
  if (!size || size.length !== 2) return null;
  const [first, second] = size as [number, number];
  const diameter = roundTo(first, 0.1);
  const thickness = roundTo(second, 0.1);
  if (!dWordsAgree(words, first)) return null;
  if (
    diameter < MAGNET_RANGE.diameter.min ||
    diameter > MAGNET_RANGE.diameter.max
  ) {
    return null;
  }
  const range = magnetThicknessRange(diameter);
  if (thickness < range.min || thickness > range.max) return null;
  return {
    type: "magnet",
    thread: null,
    length: thickness,
    outerDiameter: diameter,
    material: "steel",
  };
}

function tappingDrawing(
  input: PartInput,
  words: string[],
  standards: number[],
): PictureDrawing | null {
  if (standards.length > 0) return null;
  if (!words.includes("screw")) return null;
  // "for metal": a sheet metal screw, not the BT screw for plastics.
  if (forMetalMark(words)) return null;
  const has = (word: string) => words.includes(word);
  const adjacent = (a: string, b: string) =>
    words.some((word, i) => word === a && words[i + 1] === b);
  const button = has("bhcs") || has("button") || has("dome") || has("domed");
  const socket =
    has("shcs") || adjacent("socket", "cap") || adjacent("socket", "head");
  // Two heads named: no picture rather than a guess.
  if (button && socket) return null;
  // No head named: a button head, unless a word speaks of a head or a cap without saying which.
  if (!button && !socket && words.some((word) => TAPPING_UNSETTLED.has(word))) {
    return null;
  }
  // "Hex Head ...": a hex head, not a socket, unless the socket is named.
  if (
    (has("hex") || has("hexagon") || has("hexagonal")) &&
    !has("socket") &&
    !has("allen") &&
    !has("shcs") &&
    !has("bhcs")
  ) {
    return null;
  }
  if (
    !knownWords(
      words,
      TAPPING_WORDS,
      { metals: false, grade: false },
      (word) =>
        /^bt\d(\.\d)?$/.test(word) || STEEL_WORDS.has(word) || word === "black",
    )
  ) {
    return null;
  }
  const size = readBtSize(words, input.spec);
  if (!size || !isBtDiameter(size.d)) return null;
  const length = roundTo(size.length, 0.5);
  if (length < BT_LENGTH_RANGE.min || length > BT_LENGTH_RANGE.max) {
    return null;
  }
  const material = materialOf(input.material, words);
  if (material !== "steel" && material !== "black") return null;
  return {
    type: socket ? "btshcs" : "btbhcs",
    thread: null,
    length,
    outerDiameter: size.d,
    material,
  };
}

function plungerDrawing(
  input: PartInput,
  words: string[],
  standards: number[],
): PictureDrawing | null {
  if (standards.length > 0) return null;
  if (!words.includes("ball")) return null;
  if (!smoothMark(words) || threadedMark(words)) return null;
  if (
    !knownWords(
      words,
      PLUNGER_WORDS,
      { metals: false, grade: false },
      (word, i) =>
        ((word === "thread" || word === "threaded") &&
          (words[i - 1] === "non" || words[i - 1] === "without")) ||
        STEEL_WORDS.has(word),
    )
  ) {
    return null;
  }
  const size = readPlainSize(words, input.spec);
  if (!size || size.length !== 2) return null;
  const [d, longest] = size as [number, number];
  if (!(plungerKey(d, longest) in PLUNGER_BODY)) return null;
  if (!dWordsAgree(words, d)) return null;
  if (materialOf(input.material, words) !== "steel") return null;
  return {
    type: "plunger",
    thread: null,
    length: longest,
    outerDiameter: d,
    material: "steel",
  };
}

/** A square nut, which the nut's own decision does not know ("Square" is not one of its words). */
function squareNutDrawing(
  input: PartInput,
  words: string[],
  standards: number[],
): PictureDrawing | null {
  // DIN 562 is the thin square nut, which is not drawn.
  if (standards.length > 0) return null;
  if (!knownWords(words, SQUARE_NUT_WORDS, { metals: true, grade: true })) {
    return null;
  }
  const material = materialOf(input.material, words);
  if (!material) return null;
  const spec = threadSpec(input, words);
  if (!spec || spec.numbers.length > 0) return null;
  return {
    type: "squarenut",
    thread: spec.thread,
    length: null,
    outerDiameter: null,
    material,
  };
}

/** A nylon-insert lock nut ("Nyloc Nut", "Self Locking Nut", "Nut DIN 985"), M3 to M10. */
function nylocNutDrawing(
  input: PartInput,
  words: string[],
  standards: number[],
): PictureDrawing | null {
  if (standards.some((n) => n !== 985)) return null;
  // "Metal Lock Nut DIN 985": all metal and the nylon-insert standard at once.
  if (metalLockMark(words, wordsOf(input.material ?? ""))) return null;
  if (
    !knownWords(
      words,
      NYLOC_NUT_WORDS,
      { metals: true, grade: true },
      (word, i) => word === "insert" && words[i - 1] === "nylon",
    )
  ) {
    return null;
  }
  const material = materialOf(input.material, words);
  if (!material) return null;
  const spec = threadSpec(input, words);
  if (!spec || spec.numbers.length > 0 || !isNylocThread(spec.thread)) {
    return null;
  }
  return {
    type: "nylocnut",
    thread: spec.thread,
    length: null,
    outerDiameter: null,
    material,
  };
}

/** A flat washer whose name gives its own outside diameter and thickness ("M3×6×0.5"). */
function sizedWasherDrawing(
  input: PartInput,
  words: string[],
  standards: number[],
): PictureDrawing | null {
  if (standards.length > 0) return null;
  if (!onlyKnownWords(words, "washer")) return null;
  const material = materialOf(input.material, words);
  if (!material) return null;
  const spec = threadSpec(input, words);
  if (!spec || spec.numbers.length !== 2) return null;
  const od = roundTo(spec.numbers[0] as number, 0.1);
  const h = roundTo(spec.numbers[1] as number, 0.1);
  const range = WASHER_DIM_RANGE[spec.thread];
  if (od < range.od.min || od > range.od.max) return null;
  if (h < range.h.min || h > range.h.max) return null;
  return {
    type: "washerdim",
    thread: spec.thread,
    length: h,
    outerDiameter: od,
    material,
  };
}

/**
 * The rules for the types `todayDrawing` does not know, run only where it gave
 * null. A name that triggers one of the four new kinds (dowel pin, magnet,
 * plunger, self-tapping screw) is decided by that kind's rules alone; a name
 * that triggers none may still be a square nut or a washer with its own size.
 */
function newDrawing(input: PartInput): PictureDrawing | null {
  if (input.kind === "tool") return null;
  const name = input.name?.trim();
  if (!name) return null;
  const split = splitStandards(wordsOf(name));
  if (!split) return null;
  const { words, numbers: standards } = split;
  const kind = newKindOf(words);
  if (kind === "conflict") return null;
  if (kind !== null) {
    if (hasMWord(words) || inchMark(name, input.spec)) return null;
    switch (kind) {
      case "dowel":
        return dowelDrawing(input, words, standards);
      case "magnet":
        return magnetDrawing(input, words, standards);
      case "self-tapping":
        return tappingDrawing(input, words, standards);
      case "plunger":
        return plungerDrawing(input, words, standards);
    }
  }
  const type = typeOf(words);
  if (type === "nut" && words.includes("square")) {
    return squareNutDrawing(input, words, standards);
  }
  if (
    type === "nut" &&
    (nylocMark(words, wordsOf(input.material ?? "")) || standards.includes(985))
  ) {
    return nylocNutDrawing(input, words, standards);
  }
  if (type === "washer") return sizedWasherDrawing(input, words, standards);
  return null;
}

/**
 * The picture a part gets, or null when Bindex cannot tell what it is.
 * Never throws and never guesses: see the notes at the top of this file.
 *
 * Today's decision runs first and is final wherever it draws; the rules for the
 * newer types look only where it gave null. So no part that drew before draws
 * differently.
 */
export function partDrawing(input: PartInput): PictureDrawing | null {
  return todayDrawing(input) ?? newDrawing(input);
}
