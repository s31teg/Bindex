import {
  COMMON,
  DOWEL_WORDS,
  dWordsAgree,
  forMetalMark,
  GRADE,
  inchMark,
  isSizeWord,
  knownWords,
  MAGNET_WORDS,
  metalLockMark,
  N_GRADE,
  newKindOf,
  nylocMark,
  onlyKnownWords,
  type PartType,
  PLUNGER_WORDS,
  readBtSize,
  readPlainSize,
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
import { THREAD_PITCH, type ThreadSize } from "@/lib/part-picture/dimensions";
import { foldText, formatSpec, threadSize } from "@/lib/spec";
import {
  type CrimpColour,
  type CrimpType,
  FERRULE_COLOURS,
  FERRULE_MM2,
  type FerruleColour,
  type Finish,
  type Head,
  type LeverLine,
  type NutStyle,
  type TappingHead,
  type WasherStyle,
} from "./kinds";
import { stripNoise } from "./noise";

/**
 * What Bindex reads of a part from its name, size (spec) and material, and
 * nothing else. Pure; the one reader every category and table is built on.
 *
 * The rule is "never a wrong grouping": every word of the name must be known
 * to the kind it is read as. One unknown word, a refusing word, a part number
 * that is not one of the confirmed ones, or two kinds at once, gives null, and
 * the part stays an ordinary row. Section 2 of the specification has every
 * word.
 */

export type PartFacts = {
  kind?: string | null;
  name: string | null | undefined;
  spec?: string | null;
  material?: string | null;
};

export type PartReading =
  | {
      kind: "machine-screw";
      head: Head | null;
      thread: string | null;
      length: number | null;
      finish: Finish | null;
      half: boolean;
    }
  | {
      kind: "nut";
      style: NutStyle | null;
      thread: string | null;
      sized: boolean;
      finish: Finish | null;
    }
  | {
      kind: "washer";
      style: WasherStyle | null;
      thread: string | null;
      sits: boolean;
      finish: Finish | null;
    }
  | {
      kind: "insert";
      thread: string | null;
      size: string | null;
      finish: Finish | null;
    }
  | {
      kind: "lever-connector";
      line: LeverLine | null;
      conductors: number | null;
    }
  | {
      kind: "ferrule";
      mm2: number | null;
      awg: number | null;
      pin: number | null;
      twin: boolean;
      bare: boolean;
      colour: FerruleColour | null;
    }
  | {
      kind: "crimp-terminal";
      type: CrimpType | null;
      stud: string | null;
      tab: number | null;
      colour: CrimpColour | null;
    }
  | {
      kind: "dowel-pin";
      diameter: number | null;
      length: number | null;
      finish: Finish | null;
    }
  | {
      kind: "magnet";
      disc: boolean;
      diameter: number | null;
      thickness: number | null;
    }
  | {
      kind: "spring-plunger";
      smooth: boolean;
      diameter: number | null;
      length: number | null;
    }
  | {
      kind: "self-tapping-screw";
      /** The head the name states; "bhcs" when it states none; null when it speaks of a cap or a head without saying which. */
      head: TappingHead | null;
      /** "BT3" when the size is a BT size, else null. */
      size: string | null;
      length: number | null;
      finish: Finish | null;
    };

// --- Small helpers ----------------------------------------------------------------

const wordSet = (list: string) => new Set(list.split(" "));

/** Every match of a global pattern, then the text with each replaced by a space. */
function take(
  text: string,
  pattern: RegExp,
): { found: RegExpExecArray[]; rest: string } {
  const found = [...text.matchAll(pattern)];
  return { found, rest: text.replace(pattern, " ") };
}

const decimal = (value: string): number => Number(value.replace(",", "."));

function onlyOne<T>(values: readonly T[]): T | null {
  const first = values[0];
  if (first === undefined) return null;
  return values.every((value) => value === first) ? first : null;
}

/** The word list of a kind, plus the shared ones every kind knows. */
function knownTo(words: string[], allowed: ReadonlySet<string>): boolean {
  return words.every((word) => allowed.has(word) || COMMON.has(word));
}

// --- The Size field (2.3 step 6) ---------------------------------------------------

/** "8", "8mm", "d5", "L4": a number after a multiplication sign (as partDrawing reads it). */
function numberAfterSign(word: string | undefined): number | null {
  const match = /^[dl]?(\d+(?:\.\d+)?)(?:mm)?$/.exec(word ?? "");
  const value = match?.[1] ? Number(match[1]) : Number.NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** The strength or steel grade tokens a size may end with: "A2", "A4", "A2-70", "A4-80", "8.8", "10.9", "12.9". */
const GRADE_TOKENS = new Set(["a2", "a4", "8.8", "10.9", "12.9"]);

/**
 * How many words a standard number takes at `i`: "din912" or "iso4762" (one),
 * "din 912" or "iso 4762" (two). The number must be one of `accepts`.
 */
function standardAt(
  words: readonly string[],
  i: number,
  accepts: readonly number[],
): number {
  const word = words[i] ?? "";
  const glued = /^(?:din|iso)(\d{2,5})$/.exec(word);
  if (glued?.[1]) return accepts.includes(Number(glued[1])) ? 1 : 0;
  const next = words[i + 1] ?? "";
  if ((word === "din" || word === "iso") && /^\d{2,5}$/.test(next)) {
    return accepts.includes(Number(next)) ? 2 : 0;
  }
  return 0;
}

/** How many words a grade takes at `i`: "a2", "a2 70" ("A2-70"), "a4 80", "8.8", "10.9", "12.9". */
function gradeAt(words: readonly string[], i: number): number {
  const word = words[i] ?? "";
  const next = words[i + 1];
  if ((word === "a2" && next === "70") || (word === "a4" && next === "80")) {
    return 2;
  }
  return GRADE_TOKENS.has(word) ? 1 : 0;
}

/**
 * `specSize`, and whether a standard or a grade followed the size (the insert
 * leaves that text out of the size it shows).
 */
function readSize(
  spec: string | null | undefined,
  accepts: readonly number[],
): { thread: string; numbers: number[]; extra: boolean } | null {
  const words = wordsOf(spec ?? "");
  const match = /^m(\d{1,2}(?:\.\d+)?)$/.exec(words[0] ?? "");
  if (!match?.[1]) return null;
  const thread = `M${Number(match[1])}`;
  if (threadSize(spec) !== thread) return null;
  const pitch = THREAD_PITCH[thread as ThreadSize] as number | undefined;
  const isPitch = (value: number) =>
    pitch !== undefined ? value === pitch : value < 2;
  let i = 1;
  // "M3-0.5": the pitch follows the thread with no sign between.
  const first = numberAfterSign(words[i]);
  if (first !== null && isPitch(first) && words[i]?.[0] !== "d") i++;
  const numbers: number[] = [];
  while (words[i] === "x" && numbers.length < 3) {
    const value = numberAfterSign(words[i + 1]);
    if (value === null) break;
    if (!(numbers.length === 0 && isPitch(value))) numbers.push(value);
    i += 2;
  }
  if (words[i] === "mm") i++;
  // After the size: one standard of the list given, one grade, in either order.
  const sized = i;
  let standard = false;
  let grade = false;
  while (i < words.length) {
    if (!standard) {
      const used = standardAt(words, i, accepts);
      if (used > 0) {
        standard = true;
        i += used;
        continue;
      }
    }
    if (!grade) {
      const used = gradeAt(words, i);
      if (used > 0) {
        grade = true;
        i += used;
        continue;
      }
    }
    break;
  }
  if (i !== words.length) return null;
  return { thread, numbers, extra: i > sized };
}

/**
 * The size a fastener's Size field holds: the thread and the numbers after
 * its multiplication signs ("M3×12" gives M3 and [12]). A pitch is left out
 * ("M3-0.5×8", "M3×0.5×8"). The whole field must be that size, with at most,
 * after it, one standard number written "DIN912", "DIN 912", "ISO4762" or
 * "ISO 4762" that is in `accepts` (the standards of the head or style the name
 * gave; none by default) and one grade ("A2", "A4", "A2-70", "A4-80", "8.8",
 * "10.9", "12.9"). Any other text gives null ("M3×12 DIN913" for a name that
 * does not list 913, "M3×12 half thread"); the thread may still be read by
 * `threadSize`. Any metric thread counts, not only the ones that are drawn.
 */
export function specSize(
  spec: string | null | undefined,
  accepts: readonly number[] = [],
): { thread: string; numbers: number[] } | null {
  const size = readSize(spec, accepts);
  return size ? { thread: size.thread, numbers: size.numbers } : null;
}

// --- Finish (2.3 step 7) -----------------------------------------------------------

/** Words for a plain metal finish that `STEEL_WORDS` (the pictures' list, which does not change) lacks. */
const PLAIN_FINISH_WORDS = new Set(["polished", "passivated"]);

/**
 * The finish of a fastener: black, brass or nylon when the material field or
 * the name says so (two of them at once give null), plain when the material is
 * a plain metal or absent, else the material as written.
 */
function finishOf(
  material: string | null | undefined,
  nameWords: readonly string[],
  options: { nameNylon: boolean; insert?: boolean },
): Finish | null {
  const materialWords = wordsOf(material ?? "");
  const has = (word: string) =>
    materialWords.includes(word) || nameWords.includes(word);
  const black = has("black");
  const brass = has("brass");
  const nylon =
    materialWords.includes("nylon") ||
    (options.nameNylon && nameWords.includes("nylon"));
  if (Number(black) + Number(brass) + Number(nylon) > 1) return null;
  if (black) return "black";
  if (brass) return options.insert ? "plain" : "brass";
  if (nylon) return "nylon";
  const plain = materialWords.every(
    (word) =>
      STEEL_WORDS.has(word) ||
      PLAIN_FINISH_WORDS.has(word) ||
      GRADE.test(word) ||
      isSizeWord(word),
  );
  if (plain) return "plain";
  return foldText(material);
}

// --- Fasteners (2.4) --------------------------------------------------------------

const SCREW_TYPES: readonly PartType[] = ["bhcs", "shcs", "fhcs"];
const SCREW_EXTRA = new Set(["half", "nylon"]);
const LOCK_WORDS = new Set(["lock", "locking", "locknut"]);
const NUT_STYLE_WORDS = wordSet(
  "nyloc nylock lock locking locknut self nylon insert square flange flanged serrated thin jam wing dome acorn cap",
);
const NUT_STANDARDS: Partial<Record<NutStyle, readonly number[]>> = {
  hex: [934, 4032],
  nyloc: [985],
  square: [562],
};
const NUT_NUMBER_STYLE: Readonly<Record<number, NutStyle>> = {
  934: "hex",
  4032: "hex",
  985: "nyloc",
  562: "square",
};
const WASHER_STYLE_WORDS = wordSet(
  "spring split lock large fender penny repair serrated tooth toothed star shakeproof nylon form a",
);
const WASHER_STANDARDS: Partial<Record<WasherStyle, readonly number[]>> = {
  flat: [125, 7089],
  large: [9021, 7093],
};
const WASHER_NUMBER_STYLE: Readonly<Record<number, WasherStyle>> = {
  125: "flat",
  7089: "flat",
  9021: "large",
  7093: "large",
};
const INSERT_EXTRA = new Set(["for", "plastic", "plastics"]);

/** The one length a size field gives; no screw is shorter than 2 mm, so a smaller number is not read as one. */
function screwLength(size: { numbers: number[] } | null): number | null {
  const length = size && size.numbers.length === 1 ? size.numbers[0] : null;
  return length !== undefined && length !== null && length >= 2 ? length : null;
}

function readScrew(
  input: PartFacts,
  words: string[],
  numbers: number[],
  type: PartType | null,
): PartReading | null {
  let head: Head | null;
  const known = (list: string[]) =>
    onlyKnownWords(
      list.filter((word) => !SCREW_EXTRA.has(word)),
      "bhcs",
    );
  if (type !== null && SCREW_TYPES.includes(type)) {
    if (numbers.some((n) => !STANDARDS[type].includes(n))) return null;
    if (!known(words)) return null;
    head = type as Head;
    // "Hex Head Cap Screw" is a hex head bolt: a screw of no known head.
    if (
      type === "shcs" &&
      (words.includes("hex") ||
        words.includes("hexagon") ||
        words.includes("hexagonal")) &&
      !words.includes("socket") &&
      !words.includes("allen") &&
      !words.includes("shcs")
    ) {
      if (numbers.length > 0) return null;
      head = null;
    }
  } else if (type === null) {
    if (!words.includes("screw") || words.includes("bolt")) return null;
    if (numbers.length > 0 || !known(words)) return null;
    if (threadSize(input.spec) === null) return null;
    head = null;
  } else {
    return null;
  }
  const size = specSize(
    input.spec,
    head !== null && type !== null ? STANDARDS[type] : [],
  );
  return {
    kind: "machine-screw",
    head,
    thread: threadSize(input.spec),
    length: screwLength(size),
    finish: finishOf(input.material, words, { nameNylon: true }),
    half: words.includes("half"),
  };
}

function readNut(
  input: PartFacts,
  words: string[],
  numbers: number[],
): PartReading | null {
  const left = words.filter((word, i) => {
    if (!NUT_STYLE_WORDS.has(word)) return true;
    if (word === "insert") return words[i - 1] !== "nylon";
    if (word === "serrated") {
      return !(words.includes("flange") || words.includes("flanged"));
    }
    return false;
  });
  if (!onlyKnownWords(left, "nut")) return null;

  const has = (word: string) => words.includes(word);
  const lock = words.some((word) => LOCK_WORDS.has(word) || word === "self");
  const styles = new Set<NutStyle>();
  if (nylocMark(words, wordsOf(input.material ?? ""))) styles.add("nyloc");
  if (has("square")) styles.add("square");
  if (has("flange") || has("flanged")) styles.add("flange");
  if (has("thin") || has("jam")) styles.add("thin");
  if (has("wing")) styles.add("wing");
  if (has("dome") || has("acorn") || has("cap")) styles.add("dome");
  for (const n of numbers) {
    const implied = NUT_NUMBER_STYLE[n];
    if (!implied) return null;
    styles.add(implied);
  }
  // "Metal Lock Nut DIN 985": the words say all metal, the number says nylon.
  if (
    styles.has("nyloc") &&
    metalLockMark(words, wordsOf(input.material ?? ""))
  ) {
    return null;
  }
  let style: NutStyle | null;
  if (lock && !styles.has("nyloc")) style = null;
  else if (styles.size === 0) style = "hex";
  else if (styles.size === 1) style = [...styles][0] ?? null;
  else style = null;
  if (numbers.length > 0) {
    if (style === null) return null;
    const listed = NUT_STANDARDS[style] ?? [];
    if (numbers.some((n) => !listed.includes(n))) return null;
  }
  const size = specSize(input.spec, style ? (NUT_STANDARDS[style] ?? []) : []);
  return {
    kind: "nut",
    style,
    thread: threadSize(input.spec),
    sized: size !== null && size.numbers.length === 0,
    finish: finishOf(input.material, words, {
      nameNylon: style !== "nyloc" && !words.some((w) => LOCK_WORDS.has(w)),
    }),
  };
}

function readWasher(
  input: PartFacts,
  words: string[],
  numbers: number[],
): PartReading | null {
  // "a" is a known word only directly after "form" ("form a").
  const left = words.filter((word, i) => {
    if (!WASHER_STYLE_WORDS.has(word)) return true;
    return word === "a" && words[i - 1] !== "form";
  });
  if (!onlyKnownWords(left, "washer")) return null;

  const has = (...list: string[]) => list.some((word) => words.includes(word));
  const styles = new Set<WasherStyle>();
  if (has("spring", "split")) styles.add("spring");
  if (has("large", "fender", "penny", "repair")) styles.add("large");
  if (has("serrated", "tooth", "toothed", "star", "shakeproof")) {
    styles.add("serrated");
  }
  // "flat" names the style only when no other word does ("Large flat washer" is large).
  if (styles.size === 0 && has("flat")) styles.add("flat");
  for (const n of numbers) {
    const implied = WASHER_NUMBER_STYLE[n];
    if (!implied) return null;
    styles.add(implied);
  }
  let style: WasherStyle | null;
  if (styles.size === 0) style = has("lock") ? null : "flat";
  else if (styles.size === 1) style = [...styles][0] ?? null;
  else style = null;
  if (numbers.length > 0) {
    if (style === null) return null;
    const listed = WASHER_STANDARDS[style] ?? [];
    if (numbers.some((n) => !listed.includes(n))) return null;
  }
  const size = specSize(
    input.spec,
    style ? (WASHER_STANDARDS[style] ?? []) : [],
  );
  return {
    kind: "washer",
    style,
    thread: threadSize(input.spec),
    sits: size !== null && size.numbers.length <= 2,
    finish: finishOf(input.material, words, { nameNylon: true }),
  };
}

/** The size an insert shows: the Size field, without the grade that followed the size. */
function insertSize(spec: string, extra: boolean): string {
  const text = formatSpec(spec);
  if (!extra) return text;
  return text.replace(
    /[^a-z0-9.]+(?:a[24](?:[^a-z0-9.]+(?:70|80))?|\d{1,2}\.\d)[^a-z0-9.]*$/i,
    "",
  );
}

function readInsert(
  input: PartFacts,
  words: string[],
  numbers: number[],
): PartReading | null {
  if (numbers.length > 0) return null;
  const left = words.filter((word) => !INSERT_EXTRA.has(word));
  if (!onlyKnownWords(left, "insert")) return null;
  const size = readSize(input.spec, []);
  return {
    kind: "insert",
    thread: threadSize(input.spec),
    size: size && input.spec ? insertSize(input.spec, size.extra) : null,
    finish: finishOf(input.material, words, { nameNylon: false, insert: true }),
  };
}

function readFastener(input: PartFacts, cleaned: string): PartReading | null {
  const split = splitStandards(wordsOf(cleaned));
  if (!split) return null;
  const { words, numbers } = split;
  const type = typeOf(words);
  if (type === "nut") return readNut(input, words, numbers);
  if (type === "washer") return readWasher(input, words, numbers);
  if (type === "insert") return readInsert(input, words, numbers);
  return readScrew(input, words, numbers, type);
}

// --- Lever connectors (2.6) ---------------------------------------------------------

const LEVER_WORDS = wordSet(
  "wago lever levers connector connectors nut nuts splicing splice compact wire wires conductor conductors way ways port ports pole with operating transparent clear housing series for all max awg 221 222",
);
const LEVER_NUMBER =
  /(?<![0-9])(221|222)[-\s]?([46])1([235])(?![0-9])(?:\/[a-z0-9-]+)?/g;
const ANY_LEVER_NUMBER = /(?<![0-9])(?:221|222|2273)[-\s]?\d{3,4}(?![0-9])/g;
const COUNT_WORD =
  /(?<![\d.])(\d{1,2})\s?-?\s?(?:way|ways|port|ports|conductor|conductors|wire|wires|pole|poles)(?![a-z])/g;
const AWG_RANGE = /\d{1,2}\s?-\s?\d{1,2}\s?awg/g;
const MM_CLASS = /(\d+(?:[.,]\d+)?)\s?(?:mm2|mm²|mm)/g;
const AMPS = /(?<![a-z0-9.])\d{1,3}\s?a(?![a-z])/g;
const VOLTS = /(?<![a-z0-9.])\d{2,4}\s?v(?![a-z])/g;

/** undefined: not a lever connector. null: one, but not read. */
function readLever(text: string): PartReading | null | undefined {
  const words = wordsOf(text);
  const has = (word: string) => words.includes(word);
  const confirmed = [...text.matchAll(LEVER_NUMBER)];
  const anyNumber = [...text.matchAll(ANY_LEVER_NUMBER)];
  const triggered =
    anyNumber.length > 0 ||
    ((has("lever") || has("levers")) &&
      (has("connector") || has("connectors") || has("nut") || has("nuts"))) ||
    (has("wago") && (has("221") || has("222")));
  if (!triggered) return undefined;
  // Every number of the 221, 222 and 2273 families must be a confirmed one.
  if (anyNumber.length !== confirmed.length) return null;
  const numbers = confirmed.map((m) => ({
    series: m[1] as string,
    wide: m[2] as string,
    count: Number(m[3]),
  }));
  if (numbers.some((n) => n.series === "222" && n.wide !== "4")) return null;
  const distinct = new Set(
    numbers.map((n) => `${n.series}-${n.wide}-${n.count}`),
  );
  if (distinct.size > 1) return null;

  let rest = text.replace(LEVER_NUMBER, " ");
  const counts = [...rest.matchAll(COUNT_WORD)].map((m) => Number(m[1]));
  rest = rest.replace(COUNT_WORD, " ").replace(AWG_RANGE, " ");
  const classes = [...rest.matchAll(MM_CLASS)].map((m) => decimal(m[1] ?? ""));
  rest = rest.replace(MM_CLASS, " ").replace(AMPS, " ").replace(VOLTS, " ");
  const left = wordsOf(rest);
  if (!knownTo(left, LEVER_WORDS)) return null;
  // No 221 or 222 has fewer than 2 or more than 5 conductors.
  if (counts.some((n) => n < 2 || n > 5)) return null;

  let line: LeverLine | null = null;
  const number = numbers[0];
  // A part number and a 4 or 6 mm² class that disagree: not one variant.
  if (number) {
    const wide = number.series === "222" ? 4 : Number(number.wide);
    if (classes.some((c) => (c === 4 || c === 6) && c !== wide)) return null;
  }
  if (number) {
    line =
      number.series === "222" ? "222" : number.wide === "4" ? "221-4" : "221-6";
  } else {
    const bare221 = left.includes("221");
    const bare222 = left.includes("222");
    if (bare221 && bare222) return null;
    if (bare222) line = "222";
    else if (bare221) {
      const only = onlyOne(classes.filter((c) => c === 4 || c === 6));
      const mixed =
        classes.some((c) => c === 4) && classes.some((c) => c === 6);
      line = mixed
        ? "221"
        : only === 4
          ? "221-4"
          : only === 6
            ? "221-6"
            : "221";
    }
  }
  const stated = [...counts, ...(number ? [number.count] : [])];
  const conductors = onlyOne(stated);
  return { kind: "lever-connector", line, conductors };
}

// --- Ferrules (2.7) -----------------------------------------------------------------

const FERRULE_WORDS = wordSet(
  [
    "ferrule ferrules bootlace cord end wire sleeve insulated uninsulated non bare twin double single crimp terminal terminals pin length diameter collar plastic tin tinned plated copper size to with light",
    FERRULE_COLOURS.filter((c) => c !== "light blue").join(" "),
    "gray violet din 46228 part 4",
  ].join(" "),
);
const COLOUR_WORDS = new Set<string>([
  ...FERRULE_COLOURS.filter((c) => c !== "light blue"),
  "gray",
  "violet",
]);
const PLUMBING_SIZES: readonly number[] = [6, 10, 35];
const FERRULE_AWG_RANGE = /\d{1,2}\s?-\s?\d{1,2}\s?awg/;
const FERRULE_MM2_RANGE = /\d+(?:[.,]\d+)?\s?-\s?\d+(?:[.,]\d+)?\s?(?:mm2|mm²)/;
const PHOENIX =
  /(?<![a-z])ai\s?(\d{1,2}[.,]\d{1,2})\s?-\s?(\d{1,2})(?:\s?[a-z]{2})?(?![a-z0-9])/g;
const WEIDMULLER = /(?<![a-z])h(\d{1,2}[.,]\d{1,2})\/(\d{1,2})(?![0-9])/g;
const TWIN_FORM = /(?<![\d.])2\s?x\s?(\d{1,2}(?:[.,]\d{1,2})?)\s?(?:mm2|mm²)?/g;
const CROSS_SECTION =
  /(?<![\d.,])(\d{1,2}(?:[.,]\d{1,2})?)\s?(?:mm2|mm²|sq\.?\s?mm|qmm)(?![a-z0-9])/g;
const SPEC_NUMBER = /^(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:mm2|mm²)?$/;
const PIN_DIAMETER = /(?<![\d.,])\d(?:[.,]\d)?\s?mm\s+pin\s+diameter/g;
const PIN_LENGTH = /(?<![\d.,])(\d{1,2})\s?mm\s+pin(?:\s+length)?/g;
const AWG = /(?<![\d-])(\d{1,2})\s?awg(?![a-z])/g;

function colourOf(words: readonly string[], listed: boolean): string | null {
  const found = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    if (listed && word === "light" && words[i + 1] === "blue") {
      found.add("light blue");
      i++;
    } else if (COLOUR_WORDS.has(word)) {
      found.add(word === "gray" ? "grey" : word === "violet" ? "purple" : word);
    }
  }
  return found.size === 1 ? ([...found][0] ?? null) : null;
}

function readFerrule(
  name: string,
  size: string,
): PartReading | null | undefined {
  // The app stores a size in display form ("2 x 0.75 mm²" is kept as "2×0.75 mm²"): read it as typed.
  const spec = size.replace(/×/g, "x");
  const words = wordsOf(`${name} ${spec}`);
  const has = (word: string) => words.includes(word);
  const phrase = (a: string, b: string) =>
    words.some((word, i) => word === a && words[i + 1] === b);
  const triggered =
    has("ferrule") ||
    has("ferrules") ||
    has("bootlace") ||
    phrase("cord", "end") ||
    phrase("wire", "end") ||
    phrase("end", "sleeve");
  if (!triggered) return undefined;

  const specAlone = SPEC_NUMBER.exec(spec.trim());
  let text = `${name} ${specAlone ? "" : spec}`;
  if (FERRULE_AWG_RANGE.test(text) || FERRULE_MM2_RANGE.test(text)) return null;
  const sections: number[] = [];
  if (specAlone?.[1]) sections.push(decimal(specAlone[1]));
  const pins: number[] = [];
  let twin = false;

  let step = take(text, PHOENIX);
  for (const m of step.found) {
    sections.push(decimal(m[1] ?? ""));
    pins.push(Number(m[2]));
  }
  text = step.rest;
  step = take(text, WEIDMULLER);
  for (const m of step.found) sections.push(decimal(m[1] ?? ""));
  text = step.rest;
  step = take(text, TWIN_FORM);
  for (const m of step.found) {
    sections.push(decimal(m[1] ?? ""));
    twin = true;
  }
  text = step.rest;
  step = take(text, CROSS_SECTION);
  for (const m of step.found) sections.push(decimal(m[1] ?? ""));
  text = step.rest;
  text = text.replace(PIN_DIAMETER, " ");
  step = take(text, PIN_LENGTH);
  for (const m of step.found) pins.push(Number(m[1]));
  text = step.rest;
  step = take(text, AWG);
  const gauges = step.found.map((m) => Number(m[1]));
  text = step.rest;

  // A cross-section that is not sold (a plumbing ferrule "15") is not a wire ferrule.
  const listed: readonly number[] = FERRULE_MM2;
  if (sections.some((value) => !listed.includes(value))) return null;
  const left = wordsOf(text);
  if (!knownTo(left, FERRULE_WORDS)) return null;

  // Plumbing ferrules (compression rings) are sold in 6, 10 and 35 mm too, and
  // "olive" is another name for one. Without a word that says "wire", a size
  // written as a bare number of those, or the colour olive, is not a wire ferrule.
  const wireWord =
    has("bootlace") ||
    has("insulated") ||
    has("uninsulated") ||
    has("twin") ||
    has("crimp") ||
    phrase("cord", "end") ||
    phrase("wire", "end") ||
    phrase("end", "sleeve");
  if (!wireWord) {
    const bareNumber = specAlone !== null && !/mm/.test(spec);
    if (
      bareNumber &&
      sections.some((value) => PLUMBING_SIZES.includes(value))
    ) {
      return null;
    }
    if (left.includes("olive")) return null;
  }

  const insulated = left.filter(
    (word, i) => word === "insulated" && left[i - 1] !== "non",
  ).length;
  const bare =
    has("uninsulated") ||
    has("bare") ||
    left.some((word, i) => word === "insulated" && left[i - 1] === "non");
  if (bare && insulated > 0) return null;

  const mm2 = onlyOne(sections);
  return {
    kind: "ferrule",
    mm2,
    awg: mm2 === null ? onlyOne(gauges) : null,
    pin: onlyOne(pins),
    twin: twin || left.includes("twin") || left.includes("double"),
    bare,
    colour: colourOf(left, true) as FerruleColour | null,
  };
}

// --- Insulated crimp terminals (2.8) ------------------------------------------------

const CRIMP_WORDS = wordSet(
  [
    "ring fork butt spade blade female male receptacle disconnect quick terminal terminals connector connectors splice splices tongue lug crimp insulated vinyl nylon pvc pre tin tinned plated copper fully stud size hole tab wire range awg to double",
    FERRULE_COLOURS.filter((c) => c !== "light blue").join(" "),
    "gray violet",
  ].join(" "),
);
const WIRE_RANGE_MM =
  /\d+(?:[.,]\d+)?\s?(?:mm2|mm²)?\s?(?:-|to)\s?\d+(?:[.,]\d+)?\s?(?:mm2|mm²)/g;
const WIRE_RANGE_AWG = /\d{1,2}\s?(?:awg)?\s?(?:-|to)\s?\d{1,2}\s?awg/g;
const STUD = /(?<![a-z0-9])m(\d{1,2}(?:\.\d)?)(?![0-9])/g;
const STUD_MM = /(?<![\d.])(\d(?:\.\d)?)\s?mm\s+stud/g;
const TAB_AFTER =
  /(?<![\d.])(4\.75|4\.8|6\.35|6\.3|2\.8|9\.5)(?![\d])\s?(?:mm)?(?:\s?x\s?0[.,][58]\s?(?:mm)?)?/g;
const TAB_BEFORE =
  /0[.,][58]\s?x\s?(4\.75|4\.8|6\.35|6\.3|2\.8|9\.5)(?![\d])\s?(?:mm)?/g;

function readCrimp(name: string, size: string): PartReading | null | undefined {
  // The app stores a size in display form ("0.8 x 6.3" is kept as "0.8×6.3"): read it as typed.
  const spec = size.replace(/×/g, "x");
  const words = wordsOf(`${name} ${spec}`);
  const has = (...list: string[]) => list.some((word) => words.includes(word));
  const phrase = (a: string[], b: string) =>
    words.some((word, i) => a.includes(word) && words[i + 1] === b);
  const connector = has("terminal", "terminals", "connector", "connectors");
  const types: CrimpType[] = [];
  if (
    has("ring") &&
    has("terminal", "terminals", "connector", "connectors", "tongue", "lug")
  ) {
    types.push("ring");
  }
  if (
    (has("fork") && connector) ||
    (has("spade") && has("stud") && !has("female") && !has("tab"))
  ) {
    types.push("fork");
  }
  if (has("butt") && has("splice", "splices", "connector", "connectors")) {
    types.push("butt");
  }
  // A tab is the male part of a quick-disconnect, so "spade" with "tab" names
  // no type. A bare "receptacle" is not enough either: it needs a second word
  // that says it is a blade.
  if (
    (has("female") && has("spade", "blade", "disconnect", "receptacle")) ||
    (has("receptacle") && has("spade", "blade", "quick", "disconnect", "tab"))
  ) {
    types.push("female");
  }
  if (has("male") && has("spade", "blade", "tab", "disconnect")) {
    types.push("male");
  }
  if (types.length > 1) return null;
  const type = types[0] ?? null;
  const untyped =
    (has("spade") && connector) ||
    phrase(["crimp", "insulated"], "terminal") ||
    phrase(["crimp", "insulated"], "terminals") ||
    phrase(["crimp"], "connector") ||
    phrase(["crimp"], "connectors");
  if (type === null && !untyped) return undefined;

  let text = `${name} ${spec}`;
  text = text.replace(WIRE_RANGE_MM, " ").replace(WIRE_RANGE_AWG, " ");

  const studs: string[] = [];
  let step = take(text, STUD_MM);
  for (const m of step.found) studs.push(`${Number(m[1])} mm`);
  text = step.rest;
  // The stud in the name; else a spec that is a thread alone.
  const nameStuds = [...name.matchAll(STUD)].map((m) => `M${Number(m[1])}`);
  const specStud = /^m(\d{1,2}(?:\.\d)?)$/.exec(spec.trim());
  text = text.replace(STUD, " ");
  const stud = onlyOne(
    studs.length > 0 || nameStuds.length > 0
      ? [...studs, ...nameStuds]
      : specStud?.[1]
        ? [`M${Number(specStud[1])}`]
        : [],
  );

  const tabs: number[] = [];
  if (type === "female" || type === "male") {
    const tabNumber = (value: string | undefined): number => {
      const n = Number(value);
      return n === 4.75 ? 4.8 : n === 6.35 ? 6.3 : n;
    };
    step = take(text, TAB_BEFORE);
    for (const m of step.found) tabs.push(tabNumber(m[1]));
    text = step.rest;
    step = take(text, TAB_AFTER);
    for (const m of step.found) tabs.push(tabNumber(m[1]));
    text = step.rest;
  }
  const left = wordsOf(text);
  if (!knownTo(left, CRIMP_WORDS)) return null;

  const colours = new Set<string>();
  for (const word of left) {
    if (COLOUR_WORDS.has(word)) {
      colours.add(
        word === "gray" ? "grey" : word === "violet" ? "purple" : word,
      );
    }
  }
  const colour = onlyOne([...colours]);
  return {
    kind: "crimp-terminal",
    type,
    stud: type === "ring" || type === "fork" ? stud : null,
    tab: type === "female" || type === "male" ? onlyOne(tabs) : null,
    colour:
      colour === "red" || colour === "blue" || colour === "yellow"
        ? colour
        : null,
  };
}

// --- Dowel pins, round magnets, smooth ball plungers, self-tapping screws -----------

/** Words that make a name another part than a plain dowel pin. */
const DOWEL_REFUSING = wordSet(
  "spring roll slotted grooved taper threaded internal screw wood wooden head headed shoulder ball lock quick release hollow clevis cotter",
);
/** A tolerance class written after the diameter: "6 m6", "6m6", "8 h8". */
const DOWEL_TOLERANCE = /(?<=\d)\s*(?:m6|h8)(?![a-z0-9])/gi;
const DOWEL_STANDARDS: readonly number[] = [2338, 8734, 6325];

const MAGNET_EXTRA = wordSet(
  "ring countersunk countersink hole block bar rectangular cube sphere cylinder rod sticker adhesive ferrite ceramic",
);
/** Words that make a magnet something else than a plain disc. */
const MAGNET_NOT_DISC = wordSet(
  "ring countersunk countersink hole block bar rectangular cube sphere cylinder rod sticker adhesive",
);
const MAGNET_REFUSING = wordSet("hook screw stud");

const PLUNGER_EXTRA = wordSet("thread threaded slotted hex");
const PLUNGER_REFUSING = wordSet("indexing index retractable knob lock pin");

const TAPPING_EXTRA = wordSet(
  "pan phillips cross pozi torx countersunk csk flat wafer truss flange sheet metal wood",
);
/** Words that name a head that is not drawn. */
const TAPPING_OTHER_HEADS = wordSet(
  "pan phillips cross pozi torx countersunk csk flat wafer truss flange",
);
/** Words (and "for metal", see forMetalMark) that name another screw than a self-tapping screw for plastics: with no head named, its head is "other", never the button head. */
const TAPPING_OTHER_SCREWS = wordSet("sheet wood");

const round1 = (value: number): number => Number(value.toFixed(1));

function readDowel(input: PartFacts, cleaned: string): PartReading | null {
  const split = splitStandards(wordsOf(cleaned.replace(DOWEL_TOLERANCE, "")));
  if (!split) return null;
  const { words, numbers } = split;
  if (numbers.some((n) => !DOWEL_STANDARDS.includes(n))) return null;
  if (words.some((word) => DOWEL_REFUSING.has(word))) return null;
  if (inchMark(cleaned, input.spec)) return null;
  if (!knownWords(words, DOWEL_WORDS, { metals: true, grade: true })) {
    return null;
  }
  const size = readPlainSize(
    words,
    (input.spec ?? "").replace(DOWEL_TOLERANCE, ""),
  );
  const first = size?.[0];
  const ok =
    size !== null && size.length === 2 && first !== undefined
      ? dWordsAgree(words, first)
      : false;
  return {
    kind: "dowel-pin",
    diameter: ok ? (first ?? null) : null,
    length: ok ? (size?.[1] ?? null) : null,
    finish: finishOf(input.material, words, { nameNylon: true }),
  };
}

function readMagnet(input: PartFacts, cleaned: string): PartReading | null {
  const split = splitStandards(wordsOf(cleaned));
  if (!split) return null;
  const { words, numbers } = split;
  if (numbers.length > 0) return null;
  if (words.some((word) => MAGNET_REFUSING.has(word))) return null;
  if (inchMark(cleaned, input.spec)) return null;
  if (
    !knownWords(
      words,
      MAGNET_WORDS,
      { metals: false, grade: false },
      (word) => N_GRADE.test(word) || MAGNET_EXTRA.has(word),
    )
  ) {
    return null;
  }
  const size = readPlainSize(words, input.spec);
  const first = size?.[0];
  const two =
    size !== null && size.length === 2 && first !== undefined
      ? dWordsAgree(words, first)
      : false;
  const diameter = two && first !== undefined ? round1(first) : null;
  const thickness = two && size?.[1] !== undefined ? round1(size[1]) : null;
  const shape = words.some(
    (word) => word === "round" || word === "disc" || word === "disk",
  );
  const plain = !words.some((word) => MAGNET_NOT_DISC.has(word));
  return {
    kind: "magnet",
    disc:
      shape &&
      plain &&
      diameter !== null &&
      thickness !== null &&
      thickness <= diameter,
    diameter,
    thickness,
  };
}

function readPlunger(input: PartFacts, cleaned: string): PartReading | null {
  const split = splitStandards(wordsOf(cleaned));
  if (!split) return null;
  const { words, numbers } = split;
  if (numbers.length > 0) return null;
  if (words.some((word) => PLUNGER_REFUSING.has(word))) return null;
  if (inchMark(cleaned, input.spec)) return null;
  if (
    !knownWords(
      words,
      PLUNGER_WORDS,
      { metals: false, grade: false },
      (word) => PLUNGER_EXTRA.has(word) || STEEL_WORDS.has(word),
    )
  ) {
    return null;
  }
  const size = readPlainSize(words, input.spec);
  const first = size?.[0];
  const two =
    size !== null && size.length === 2 && first !== undefined
      ? dWordsAgree(words, first)
      : false;
  return {
    kind: "spring-plunger",
    smooth: smoothMark(words) && !threadedMark(words),
    diameter: two ? (first ?? null) : null,
    length: two ? (size?.[1] ?? null) : null,
  };
}

function readTapping(input: PartFacts, cleaned: string): PartReading | null {
  const split = splitStandards(wordsOf(cleaned));
  if (!split) return null;
  const { words, numbers } = split;
  if (numbers.length > 0) return null;
  if (!words.includes("screw")) return null;
  if (inchMark(cleaned, input.spec)) return null;
  if (
    !knownWords(
      words,
      TAPPING_WORDS,
      { metals: false, grade: false },
      (word) =>
        /^bt\d(?:\.\d)?$/.test(word) ||
        STEEL_WORDS.has(word) ||
        word === "black" ||
        TAPPING_EXTRA.has(word),
    )
  ) {
    return null;
  }
  const has = (word: string) => words.includes(word);
  const at = (a: string, b: string) =>
    words.some((word, i) => word === a && words[i + 1] === b);
  const button = has("bhcs") || has("button") || has("dome") || has("domed");
  const socket = has("shcs") || at("socket", "cap") || at("socket", "head");
  if (button && socket) return null;
  // "Hex Head ...": a hex head, not a socket, unless the socket is named.
  const hex =
    (has("hex") || has("hexagon") || has("hexagonal")) &&
    !has("socket") &&
    !has("allen") &&
    !has("shcs") &&
    !has("bhcs");
  const other = hex || words.some((word) => TAPPING_OTHER_HEADS.has(word));
  let head: TappingHead | null = null;
  if (button || socket) {
    // A named head beside another head's word names two heads.
    if (other) return null;
    head = button ? "bhcs" : "shcs";
  } else if (
    other ||
    forMetalMark(words) ||
    words.some((word) => TAPPING_OTHER_SCREWS.has(word))
  ) {
    head = "other";
  } else if (!words.some((word) => TAPPING_UNSETTLED.has(word))) {
    // No head stated: the owner's self-tapping screws are button heads.
    head = "bhcs";
  }
  const size = readBtSize(words, input.spec);
  return {
    kind: "self-tapping-screw",
    head,
    size: size ? `BT${size.d}` : null,
    length: size ? size.length : null,
    finish: finishOf(input.material, words, { nameNylon: true }),
  };
}

/** undefined: no new kind's trigger fired. null: one did (or two did), but it is not read. */
function readNewKind(
  input: PartFacts,
  cleaned: string,
): PartReading | null | undefined {
  const kind = newKindOf(wordsOf(cleaned));
  if (kind === null) return undefined;
  switch (kind) {
    case "conflict":
      return null;
    case "dowel":
      return readDowel(input, cleaned);
    case "magnet":
      return readMagnet(input, cleaned);
    case "plunger":
      return readPlunger(input, cleaned);
    case "self-tapping":
      return readTapping(input, cleaned);
  }
}

// --- The reader ---------------------------------------------------------------------

const REFUSING = wordSet(
  "assortment assorted kit mixed selection sortiment variety various",
);

function readBody(input: PartFacts): PartReading | null {
  if (input.kind === "tool") return null;
  const name = input.name?.trim();
  if (!name) return null;
  const cleaned = stripNoise(name);
  const words = wordsOf(cleaned);
  // An assortment is not one variant.
  if (
    words.some(
      (word, i) =>
        REFUSING.has(word) || (word === "set" && words[i - 1] !== "heat"),
    )
  ) {
    return null;
  }
  const spec = (input.spec ?? "").toLowerCase();
  const lower = cleaned.toLowerCase();
  const triggered = [
    readLever(`${lower} ${spec}`),
    readFerrule(lower, spec),
    readCrimp(lower, spec),
    readNewKind(input, cleaned),
  ].filter((result) => result !== undefined);
  if (triggered.length > 1) return null;
  if (triggered.length === 1) return triggered[0] ?? null;
  return readFastener(input, cleaned);
}

/** The kind of part and what was read of it, or null when Bindex is not sure. Pure; never throws. */
export function readPart(input: PartFacts): PartReading | null {
  try {
    return readBody(input);
  } catch {
    return null;
  }
}

const MEMO_MAX = 50_000;
const memo = new Map<string, PartReading | null>();

/**
 * `readPart` remembered by its four inputs (kind, name, spec and material
 * joined with "\u0000"): at most 50,000 entries, cleared whole when full.
 */
export function readPartMemo(input: PartFacts): PartReading | null {
  const key = [
    input.kind ?? "",
    input.name ?? "",
    input.spec ?? "",
    input.material ?? "",
  ].join("\u0000");
  const known = memo.get(key);
  if (known !== undefined) return known;
  const reading = readPart(input);
  if (memo.size >= MEMO_MAX) memo.clear();
  memo.set(key, reading);
  return reading;
}
