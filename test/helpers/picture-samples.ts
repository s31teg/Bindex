/**
 * The pictures the pixel guard draws (test/picture-baseline.test.ts): every
 * built-in type of PICTURE_TYPES, at the sizes that exercise each part of its
 * model. Pure: it draws nothing, so its coverage is tested without a picture
 * (test/helpers/picture-samples.test.ts).
 *
 * The numbers are written out here, never read from the engine's tables. A
 * sample list that followed a table would move with the table, and a changed
 * row would show as a new sample and a removed one instead of as a picture that
 * moved. Each number is a value its type accepts today (the unit test checks
 * that the address of every sample is one the route would draw).
 *
 * The keys of the six first types are the lines the old test wrote, in the
 * same order but for the 18 samples it listed twice, so a record written by this
 * list holds the pixel hashes of the old file under the same words. The samples
 * added since (one small picture of every drawing, and the extremes of the
 * screws and the inserts) are among them or after them.
 *
 * A key is listed once. A repeat is an error, except the eighteen the old test
 * had: M3 steel at the two sizes of PAIR, which the six first types list twice
 * (once among the representatives, once with every thread and finish).
 */
import type { ThreadSize } from "@/lib/part-picture/dimensions";
import type { PartDrawing, PartMaterial } from "@/lib/part-picture/drawing";
import type {
  PictureDrawing,
  PlainType,
} from "@/lib/part-picture/picture-drawing";
import {
  COLOUR_SCHEMES,
  PICTURE_RATIOS,
  PICTURE_SIZES,
  type PictureRequest,
} from "@/lib/part-picture/url";
import { sampleKey } from "./picture-record";

type Thread = ThreadSize;

const THREADS: readonly Thread[] = [
  "M2",
  "M2.5",
  "M3",
  "M4",
  "M5",
  "M6",
  "M8",
  "M10",
];
const MATERIALS: readonly PartMaterial[] = ["steel", "black", "brass"];

/** The two sizes of "the rest": 64 CSS pixels at 2x light, and 40 at 3x dark. */
const PAIR = [
  { size: { width: 64, height: 64 }, ratio: 2, scheme: "light" },
  { size: { width: 40, height: 40 }, ratio: 3, scheme: "dark" },
] as const;

/**
 * The small level of detail: a picture under 90 device pixels is drawn with a
 * coarser thread, fewer facets and thicker edges, which no size of PAIR (120 and
 * 128 device pixels) reaches. Every drawing gets one.
 */
const SMALL = {
  size: { width: 40, height: 40 },
  ratio: 1,
  scheme: "light",
} as const;

/** The extremes of a type also get the strip of a box map and a large picture with a shadow. */
const EXTRA = [
  { size: { width: 44, height: 24 }, ratio: 1, scheme: "light" },
  { size: { width: 160, height: 160 }, ratio: 2, scheme: "dark" },
] as const;

/** The six first types at a thread and a finish: the nine drawings the old test drew. */
function firstSix(thread: Thread, material: PartMaterial): PartDrawing[] {
  return [
    { type: "bhcs", thread, length: 8, outerDiameter: null, material },
    { type: "bhcs", thread, length: 30, outerDiameter: null, material },
    { type: "shcs", thread, length: 8, outerDiameter: null, material },
    { type: "shcs", thread, length: 30, outerDiameter: null, material },
    { type: "fhcs", thread, length: 12, outerDiameter: null, material },
    { type: "fhcs", thread, length: 30, outerDiameter: null, material },
    { type: "nut", thread, length: null, outerDiameter: null, material },
    { type: "washer", thread, length: null, outerDiameter: null, material },
    { type: "insert", thread, length: null, outerDiameter: null, material },
  ];
}

const squareNut = (thread: Thread, material: PartMaterial): PictureDrawing => ({
  type: "squarenut",
  thread,
  length: null,
  outerDiameter: null,
  material,
});

const nylocNut = (thread: Thread, material: PartMaterial): PictureDrawing => ({
  type: "nylocnut",
  thread,
  length: null,
  outerDiameter: null,
  material,
});

/** A flat washer with its own size: `thickness` is the length. */
const sizedWasher = (
  thread: Thread,
  outerDiameter: number,
  thickness: number,
  material: PartMaterial,
): PictureDrawing => ({
  type: "washerdim",
  thread,
  length: thickness,
  outerDiameter,
  material,
});

/** A type with no metric thread: its length and its diameter (thickness and diameter for a magnet). */
const plain = (
  type: PlainType,
  length: number,
  outerDiameter: number,
  material: PartMaterial,
): PictureDrawing => ({
  type,
  thread: null,
  length,
  outerDiameter,
  material,
});

/** The bounds of a flat washer's own size, per thread: outside diameter then thickness, smallest and largest. */
const WASHER_BOUNDS: Record<Thread, [number, number, number, number]> = {
  M2: [3.2, 6.4, 0.2, 0.7],
  "M2.5": [4, 8, 0.2, 0.8],
  M3: [4.8, 9.6, 0.3, 1],
  M4: [6.4, 12.8, 0.4, 1.4],
  M5: [8, 16, 0.4, 1.7],
  M6: [9.6, 19.2, 0.5, 2.1],
  M8: [12.8, 25.6, 0.7, 2.8],
  M10: [16, 32, 0.8, 3.5],
};

/** The row of ISO 7089 for each thread: outside diameter and thickness of an ordinary washer. */
const WASHER_TYPICAL: Record<Thread, [number, number]> = {
  M2: [5, 0.3],
  "M2.5": [6, 0.5],
  M3: [7, 0.5],
  M4: [9, 0.8],
  M5: [10, 1],
  M6: [12, 1.6],
  M8: [16, 1.6],
  M10: [20, 2],
};

/** Dowel pin diameters, each with its shortest and its longest length (the longest is 25 diameters, or 100 mm). */
const DOWELS: [number, number, number][] = [
  [2, 2, 50],
  [2.5, 2.5, 62.5],
  [3, 3, 75],
  [4, 4, 100],
  [5, 5, 100],
  [6, 6, 100],
  [8, 8, 100],
  [10, 10, 100],
];

/** Round magnets: thickness and diameter. */
const MAGNETS: [number, number][] = [
  [0.5, 2],
  [2, 2],
  [1, 6],
  [6, 6],
  [3, 10],
  [5, 20],
  [20, 20],
  [0.5, 50],
  [5, 50],
  [20, 50],
];

/** Smooth ball plungers: body length and body diameter, the four sizes there are. */
const PLUNGERS: [number, number][] = [
  [3, 2],
  [4, 3],
  [5, 4],
  [6, 5],
];

/** The shortest length an address allows for a countersunk screw (two and a half diameters or so), per thread; a button or socket head screw's is 2. */
const FHCS_SHORTEST: Record<Thread, number> = {
  M2: 2.5,
  "M2.5": 3,
  M3: 3,
  M4: 4,
  M5: 5,
  M6: 6,
  M8: 7.5,
  M10: 9.5,
};
const SCREW_SHORTEST = 2;
const SCREW_LONGEST = 100;

/**
 * An insert's typical size (the row of INSERT_TYPICAL: outside diameter, then
 * length) and the limits the address allows (outside diameter smallest and
 * largest, length shortest and longest), for the three threads that are sampled.
 */
const INSERTS: [
  Thread,
  [number, number],
  [number, number],
  [number, number],
][] = [
  ["M2", [3.5, 4], [2.8, 6], [2, 25]],
  ["M3", [4.6, 5], [3.8, 9], [2, 25]],
  ["M10", [13.5, 15], [10.8, 30], [2, 25]],
];

const BT_DIAMETERS = [2, 2.5, 3] as const;
const BT_LENGTHS = [3, 10, 25] as const;
const BT_TYPES = ["btbhcs", "btshcs"] as const;
const NYLOC_THREADS: readonly Thread[] = ["M3", "M4", "M5", "M6", "M8", "M10"];

type Sample = Pick<PictureRequest, "size" | "ratio" | "scheme">;

/** The samples the old test listed twice: the M3 steel drawings of the six first types at the two sizes of PAIR. */
export function knownRepeats(): string[] {
  const keys: string[] = [];
  for (const drawing of firstSix("M3", "steel"))
    for (const sample of PAIR)
      keys.push(sampleKey({ drawing, ...sample } as PictureRequest));
  return keys;
}

type Built = { samples: PictureRequest[]; repeats: string[] };

/**
 * Every picture the guard draws, each once, in a fixed order.
 *
 * 1. The six first types (bhcs, shcs, fhcs, nut, washer, insert), as the old
 *    test drew them: M3 steel at every size, ratio and scheme, then every
 *    thread and finish at the two sizes of PAIR (and, since, one small picture
 *    of each).
 * 2. The extremes of those: every screw at its shortest and at 100 mm, and the
 *    inserts at their typical size and at the four corners of what is allowed.
 * 3. The eight newer types. For each: one representative drawing at every size,
 *    ratio and scheme (so every look of the size: sampling, thread coarseness,
 *    facets, line weight, shadow); every other drawing that exercises a part of
 *    the model at the two sizes of PAIR and at the small size (the shortest and
 *    the longest, the smallest and the largest diameter or thread the type
 *    allows, every finish the type has); and the extremes also at the strip and
 *    at a large size.
 */
function build(): Built {
  const samples: PictureRequest[] = [];
  const repeats: string[] = [];
  const seen = new Set<string>();
  const known = new Set(knownRepeats());
  /** The drawings that have every size already. */
  const represented = new Set<string>();
  const drawingKey = (drawing: PictureDrawing) =>
    `${drawing.type} ${drawing.thread} ${drawing.length} ${drawing.outerDiameter} ${drawing.material}`;
  const add = (drawing: PictureDrawing, sample: Sample) => {
    const request: PictureRequest = { drawing, ...sample } as PictureRequest;
    const key = sampleKey(request);
    if (seen.has(key)) {
      if (!known.has(key)) throw new Error(`The sample list repeats ${key}.`);
      repeats.push(key);
      return;
    }
    seen.add(key);
    samples.push(request);
  };
  /** One drawing at every size, ratio and scheme. */
  const everywhere = (drawing: PictureDrawing) => {
    represented.add(drawingKey(drawing));
    for (const size of PICTURE_SIZES)
      for (const ratio of PICTURE_RATIOS)
        for (const scheme of COLOUR_SCHEMES)
          add(drawing, { size, ratio, scheme });
  };
  const atPair = (drawing: PictureDrawing) => {
    for (const sample of PAIR) add(drawing, sample);
  };
  /** The two sizes of PAIR and the small one; a drawing that has every size already has them. */
  const atLevels = (drawing: PictureDrawing) => {
    if (represented.has(drawingKey(drawing))) return;
    atPair(drawing);
    add(drawing, SMALL);
  };
  /** The strip and the large picture, for a drawing that is listed at PAIR already. */
  const atExtra = (drawing: PictureDrawing) => {
    for (const sample of EXTRA) add(drawing, sample);
  };
  const atExtremes = (drawing: PictureDrawing) => {
    atLevels(drawing);
    atExtra(drawing);
  };

  // 1. The six first types.
  for (const drawing of firstSix("M3", "steel")) everywhere(drawing);
  for (const thread of THREADS)
    for (const material of MATERIALS)
      for (const drawing of firstSix(thread, material)) {
        // M3 steel is the representative: it is at PAIR twice (the 18 known repeats).
        if (thread === "M3" && material === "steel") atPair(drawing);
        else atLevels(drawing);
      }

  // 2. The extremes of the six first types.
  // Screws: every thread at the shortest length the address allows and at 100
  // mm, in steel; M2 and M10 also at the strip and at the large size.
  for (const type of ["bhcs", "shcs", "fhcs"] as const)
    for (const thread of THREADS)
      for (const length of [
        type === "fhcs" ? FHCS_SHORTEST[thread] : SCREW_SHORTEST,
        SCREW_LONGEST,
      ]) {
        const drawing: PictureDrawing = {
          type,
          thread,
          length,
          outerDiameter: null,
          material: "steel",
        };
        if (thread === "M2" || thread === "M10") atExtremes(drawing);
        else atLevels(drawing);
      }
  // Inserts: the typical size, and the four corners (smallest and largest
  // outside diameter by shortest and longest length).
  for (const [
    thread,
    [od, length],
    [odMin, odMax],
    [lenMin, lenMax],
  ] of INSERTS) {
    const insert = (outerDiameter: number, length: number): PictureDrawing => ({
      type: "insert",
      thread,
      length,
      outerDiameter,
      material: "steel",
    });
    atLevels(insert(od, length));
    for (const outerDiameter of [odMin, odMax])
      for (const long of [lenMin, lenMax])
        atLevels(insert(outerDiameter, long));
  }

  // 3. The eight newer types.

  // Square nut: every thread (the rows of M2 to M4 are estimates) and finish.
  everywhere(squareNut("M3", "steel"));
  for (const thread of THREADS)
    for (const material of MATERIALS) atLevels(squareNut(thread, material));
  atExtra(squareNut("M2", "steel"));
  atExtra(squareNut("M10", "steel"));

  // Flat washer with its own size: the four corners of what a thread allows, an
  // ordinary ISO 7089 washer in every finish, and the extremes.
  everywhere(sizedWasher("M3", 7, 0.5, "steel"));
  for (const thread of THREADS) {
    const [odMin, odMax, hMin, hMax] = WASHER_BOUNDS[thread];
    atLevels(sizedWasher(thread, odMin, hMin, "steel"));
    atLevels(sizedWasher(thread, odMax, hMax, "steel"));
    atLevels(sizedWasher(thread, odMin, hMax, "steel"));
    atLevels(sizedWasher(thread, odMax, hMin, "steel"));
    const [od, h] = WASHER_TYPICAL[thread];
    for (const material of MATERIALS)
      atLevels(sizedWasher(thread, od, h, material));
  }
  for (const thread of ["M2", "M10"] as const) {
    const [odMin, odMax, hMin, hMax] = WASHER_BOUNDS[thread];
    atExtra(sizedWasher(thread, odMin, hMin, "steel"));
    atExtra(sizedWasher(thread, odMax, hMax, "steel"));
  }

  // Dowel pin: every diameter at its shortest, at 16 mm and at its longest;
  // black and brass at 16 mm.
  everywhere(plain("dowel", 16, 6, "steel"));
  for (const [diameter, shortest, longest] of DOWELS) {
    for (const length of [shortest, 16, longest])
      atLevels(plain("dowel", length, diameter, "steel"));
    for (const material of ["black", "brass"] as const)
      atLevels(plain("dowel", 16, diameter, material));
  }
  atExtra(plain("dowel", 2, 2, "steel"));
  atExtra(plain("dowel", 50, 2, "steel"));
  atExtra(plain("dowel", 10, 10, "steel"));
  atExtra(plain("dowel", 100, 10, "steel"));

  // Round magnet: thin and thick, small and large (steel is its only finish).
  everywhere(plain("magnet", 3, 10, "steel"));
  for (const [thickness, diameter] of MAGNETS)
    atLevels(plain("magnet", thickness, diameter, "steel"));
  atExtra(plain("magnet", 0.5, 2, "steel"));
  atExtra(plain("magnet", 20, 50, "steel"));
  atExtra(plain("magnet", 0.5, 50, "steel"));

  // Smooth ball plunger: the four sizes (steel is its only finish).
  everywhere(plain("plunger", 5, 4, "steel"));
  for (const [length, diameter] of PLUNGERS)
    atLevels(plain("plunger", length, diameter, "steel"));
  atExtra(plain("plunger", 3, 2, "steel"));
  atExtra(plain("plunger", 6, 5, "steel"));

  // Self-tapping screws, button head and low socket head: each diameter at its
  // shortest, at 10 mm and at its longest in steel, and black at 10 mm.
  for (const type of BT_TYPES) {
    everywhere(plain(type, 10, 2.5, "steel"));
    for (const diameter of BT_DIAMETERS) {
      for (const length of BT_LENGTHS)
        atLevels(plain(type, length, diameter, "steel"));
      atLevels(plain(type, 10, diameter, "black"));
    }
    atExtra(plain(type, 3, 2, "steel"));
    atExtra(plain(type, 25, 3, "steel"));
  }

  // Nylon-insert nut: every thread it allows, every finish.
  everywhere(nylocNut("M3", "steel"));
  for (const thread of NYLOC_THREADS)
    for (const material of MATERIALS) atLevels(nylocNut(thread, material));
  atExtra(nylocNut("M10", "steel"));

  return { samples, repeats };
}

/** Every picture the guard draws, each once, in a fixed order. */
export function pictureSamples(): PictureRequest[] {
  return build().samples;
}

/** The repeats that the list skipped (an unknown repeat is an error): exactly the known ones. */
export function skippedRepeats(): string[] {
  return build().repeats;
}
