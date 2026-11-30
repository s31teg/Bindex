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

// --- Words of the kinds the shared vocabulary above does not know -------------
//
// Dowel pins, round magnets, smooth ball spring plungers, self-tapping screws
// and square nuts. Their words live only in these lists, never in `COMMON`,
// `ALLOWED`, `SCREW_ALLOWED` or `isSizeWord`: a word that only these kinds know
// must not make a part of the older kinds draw (the leak test checks it).

const wordSet = (text: string): ReadonlySet<string> => new Set(text.split(" "));

export const DOWEL_WORDS = wordSet(
  "dowel dowels pin pins parallel cylindrical straight locating ground precision solid chamfered end ends",
);
export const MAGNET_WORDS = wordSet(
  "magnet magnets round disc disk neodymium ndfeb neo rare earth strong super permanent axial axially nickel plated",
);
/** A neodymium grade: "N52", "N42SH". */
export const N_GRADE = /^n(2\d|3\d|4\d|5[0-5])(m|h|sh|uh|eh|ah)?$/;
export const MAGNET_MATERIAL_WORDS = wordSet(
  "neodymium ndfeb neo rare earth nickel ni nicuni cu plated grade",
);
/** The words that say a magnet is neodymium, in the name or the Material field (an N-grade says it too). */
export const NEODYMIUM_WORDS = wordSet("neodymium ndfeb neo");
export const TAPPING_WORDS = wordSet(
  "self tapping selftapping screw screws bt button dome domed head cap socket hex allen bhcs shcs for plastic plastics full thread threaded",
);
export const PLUNGER_WORDS = wordSet(
  "smooth ball balls spring loaded plunger plungers press push fit unthreaded non without body nose light heavy",
);
export const SQUARE_NUT_WORDS = wordSet("square nut nuts");
/**
 * Words that leave the head of a self-tapping screw unsettled when no head is
 * named: "cap" and "head" speak of a head without saying which ("Cap Self
 * Tapping Screw", "Allen Head Self Tapping Screw"). Without them (and without
 * a word of another head or another screw), a name that states no head is a
 * button head.
 */
export const TAPPING_UNSETTLED = wordSet("cap head");

/**
 * "for metal" ("Self Tapping Screw for Metal"): a screw for sheet metal, another
 * screw than the self-tapping screw for plastics that the BT sizes belong to,
 * as "sheet metal" and "wood" say. ("Metal Self Tapping Screw" says the
 * material, not the use.)
 */
export function forMetalMark(words: string[]): boolean {
  return words.some(
    (word, i) =>
      word === "for" &&
      (words[i + 1] === "metal" || words[i + 1] === "metallic"),
  );
}
/** The words of a nylon-insert lock nut's name beyond the hex nut's own ("insert" only after "nylon"). */
export const NYLOC_NUT_WORDS = wordSet(
  "nut nuts hex hexagon hexagonal full nyloc nylock nylon lock locking locknut self",
);
const NUT_LOCK_WORDS = wordSet("lock locking locknut");

/** "self locking", "self-locking", "self lock": the name calls the nut self-locking. */
export function selfLockingMark(words: string[]): boolean {
  return words.some(
    (word, i) =>
      word === "self" &&
      (words[i + 1] === "locking" || words[i + 1] === "lock"),
  );
}

/**
 * The nut is said to be all metal: "metal" or "metallic" in the name, or "all
 * metal" ("all-metal", "allmetal") in the Material field. A self-locking nut
 * that says so is a prevailing torque nut with no nylon.
 */
export function allMetalMark(
  nameWords: string[],
  materialWords: string[],
): boolean {
  const allMetal = (list: string[]) =>
    list.some(
      (word, i) =>
        word === "allmetal" ||
        (word === "all" &&
          (list[i + 1] === "metal" || list[i + 1] === "metallic")),
    );
  return (
    nameWords.some((word) => word === "metal" || word === "metallic") ||
    allMetal(nameWords) ||
    allMetal(materialWords)
  );
}

/**
 * The name calls the nut a lock nut and says it is all metal ("Metal Lock Nut
 * DIN 985"), or the Material field says all metal (then whatever the name
 * says: "Nyloc Nut DIN 985" with the material "All metal" is this too). A name
 * that says nylon and metal ("Metal Nylon Lock Nut") with no material is not
 * this. DIN 985 is the standard of
 * the nylon-insert nut, so the words and the number contradict each other:
 * the reader and the drawing give no picture rather than pick one.
 */
export function metalLockMark(
  nameWords: string[],
  materialWords: string[],
): boolean {
  if (!allMetalMark(nameWords, materialWords)) return false;
  // The Material field says all metal: no nylon, whatever the name says.
  if (allMetalMark([], materialWords)) return true;
  if (nylocMark(nameWords, materialWords)) return false;
  return (
    selfLockingMark(nameWords) ||
    nameWords.some((word) => NUT_LOCK_WORDS.has(word))
  );
}

/**
 * The name says a nylon-insert lock nut: "nyloc", "nylock", "nylon insert",
 * "nylon" with a lock word, or "self locking" when nothing says all metal.
 * (DIN 985, the standard, says it too; the caller checks the numbers.)
 */
export function nylocMark(
  nameWords: string[],
  materialWords: string[],
): boolean {
  const has = (word: string) => nameWords.includes(word);
  return (
    has("nyloc") ||
    has("nylock") ||
    nameWords.some(
      (word, i) => word === "insert" && nameWords[i - 1] === "nylon",
    ) ||
    (has("nylon") && nameWords.some((word) => NUT_LOCK_WORDS.has(word))) ||
    (selfLockingMark(nameWords) && !allMetalMark(nameWords, materialWords))
  );
}

/** The kind of a part the shared vocabulary does not know, by its trigger words. */
export type NewKind = "self-tapping" | "dowel" | "magnet" | "plunger";

/**
 * The kind a name's trigger words name: null for none, "conflict" when two
 * kinds fire at once ("Dowel Pin Magnet").
 */
export function newKindOf(words: string[]): NewKind | "conflict" | null {
  const has = (word: string) => words.includes(word);
  const found: NewKind[] = [];
  if (has("tapping") || has("selftapping")) found.push("self-tapping");
  if ((has("dowel") || has("parallel")) && (has("pin") || has("pins"))) {
    found.push("dowel");
  }
  if (has("magnet") || has("magnets")) found.push("magnet");
  if (has("plunger") || has("plungers")) found.push("plunger");
  if (found.length > 1) return "conflict";
  return found[0] ?? null;
}

/** "smooth", "unthreaded", "press fit", "push fit", "non threaded", "without thread". */
export function smoothMark(words: string[]): boolean {
  return words.some(
    (word, i) =>
      word === "smooth" ||
      word === "unthreaded" ||
      ((word === "press" || word === "push") && words[i + 1] === "fit") ||
      ((word === "non" || word === "without") &&
        (words[i + 1] === "thread" || words[i + 1] === "threaded")),
  );
}

/** "thread" or "threaded" not right after "non" or "without", or a metric thread word. */
export function threadedMark(words: string[]): boolean {
  return words.some(
    (word, i) =>
      ((word === "thread" || word === "threaded") &&
        words[i - 1] !== "non" &&
        words[i - 1] !== "without") ||
      /^m\d/.test(word),
  );
}

/**
 * An inch size: a "/" or a quote mark anywhere in the name or the size, or the
 * word in, inch or inches. The pictures are of metric parts.
 */
export function inchMark(
  name: string,
  spec: string | null | undefined,
): boolean {
  const raw = `${name} ${spec ?? ""}`;
  if (/[/"″”]/.test(raw)) return true;
  return wordsOf(raw).some(
    (word) => word === "in" || word === "inch" || word === "inches",
  );
}

/** "8", "8mm", "d5", "l4": a number after a multiplication sign, above zero. */
function plainNumber(word: string | undefined): number | null {
  const match = /^[dl]?(\d+(?:\.\d+)?)(?:mm)?$/.exec(word ?? "");
  const value = match?.[1] ? Number(match[1]) : Number.NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

const PLAIN_FIRST = /^d?(\d+(?:\.\d+)?)(mm)?$/;

/** A plain size starting at `start`: N or dN, then up to two "x N", then an optional "mm". */
function plainAt(
  words: string[],
  start: number,
): { numbers: number[]; end: number } | null {
  const first = PLAIN_FIRST.exec(words[start] ?? "");
  if (!first?.[1]) return null;
  const numbers = [Number(first[1])];
  let i = start + 1;
  if (!first[2]) {
    while (words[i] === "x" && numbers.length < 3) {
      const value = plainNumber(words[i + 1]);
      if (value === null) break;
      numbers.push(value);
      i += 2;
      if (/mm$/.test(words[i - 1] ?? "")) break;
    }
  }
  if (words[i] === "mm") i++;
  return { numbers, end: i };
}

/**
 * The plain size of a dowel pin, magnet or plunger. From the Size field when it
 * is not blank: the whole text must be one size. Otherwise from the name: a
 * number or dN word directly followed by "x" and a number, and not itself
 * directly after an "x"; the name must hold exactly one such size. So "D3
 * Dowel Pin 3x16" reads 3 and 16, because "d3" is not followed by "x".
 */
export function readPlainSize(
  words: string[],
  spec: string | null | undefined,
): number[] | null {
  if ((spec ?? "").trim() !== "") {
    const fromSpec = wordsOf(spec ?? "");
    const size = plainAt(fromSpec, 0);
    if (!size || size.end !== fromSpec.length) return null;
    return size.numbers;
  }
  const found: number[][] = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i + 1] !== "x" || words[i - 1] === "x") continue;
    if (!PLAIN_FIRST.test(words[i] ?? "")) continue;
    const size = plainAt(words, i);
    if (size && size.numbers.length >= 2) found.push(size.numbers);
  }
  return found.length === 1 ? (found[0] ?? null) : null;
}

/**
 * "BT3×8": the diameter and length of a self-tapping screw. From the Size
 * field the whole text must be that size; from the name there must be exactly
 * one word that starts "bt" and a digit.
 */
export function readBtSize(
  words: string[],
  spec: string | null | undefined,
): { d: number; length: number } | null {
  const readAt = (list: string[], start: number) => {
    const match = /^bt(\d(?:\.\d)?)$/.exec(list[start] ?? "");
    if (!match?.[1] || list[start + 1] !== "x") return null;
    const length = plainNumber(list[start + 2]);
    if (length === null) return null;
    let end = start + 3;
    if (list[end] === "mm") end++;
    return { d: Number(match[1]), length, end };
  };
  if ((spec ?? "").trim() !== "") {
    const fromSpec = wordsOf(spec ?? "");
    const size = readAt(fromSpec, 0);
    return size && size.end === fromSpec.length
      ? { d: size.d, length: size.length }
      : null;
  }
  const starts = words.flatMap((word, i) => (/^bt\d/.test(word) ? [i] : []));
  if (starts.length !== 1) return null;
  const size = readAt(words, starts[0] ?? 0);
  return size ? { d: size.d, length: size.length } : null;
}

/**
 * True when every word of a name is one the kind knows: a number in context, a
 * neutral word, the kind's own words or a size, plus a strength grade
 * (`opts.grade`), the plain metals, black and brass (`opts.metals`) and
 * whatever `extra` accepts for that word.
 */
export function knownWords(
  words: string[],
  own: ReadonlySet<string>,
  opts: { metals: boolean; grade: boolean },
  extra: (word: string, i: number) => boolean = () => false,
): boolean {
  return words.every(
    (word, i) =>
      extra(word, i) ||
      isNumberInContext(words, i) ||
      COMMON.has(word) ||
      own.has(word) ||
      isSizeWord(word) ||
      (opts.grade && GRADE.test(word)) ||
      (opts.metals &&
        (STEEL_WORDS.has(word) || word === "black" || word === "brass")),
  );
}

/** Every "dN" word of the name equals the first number of the size (a name with no such word agrees). */
export function dWordsAgree(words: string[], first: number): boolean {
  return words.every((word) => {
    const match = /^d(\d+(?:\.\d+)?)$/.exec(word);
    return !match || Number(match[1]) === first;
  });
}
