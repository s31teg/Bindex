import {
  CRIMP_STUDS,
  FASTENER_THREADS,
  FERRULE_ROWS,
  SCREW_LENGTHS,
} from "@/lib/part-kind/sizes";
import {
  BT_DIAMETERS,
  fhcsMinLength,
  INSERT_TYPICAL,
  NYLOC_THREADS,
  type PictureType,
  PLUNGER_BODY,
  type ThreadSize,
} from "@/lib/part-picture";
import { SAMPLE_DRAWINGS, TYPE_NAMES } from "@/lib/picture-choice/words";
import {
  type DrawnSize,
  normaliseDescription,
  type PartDescription,
  type PlainSize,
} from "./family";

/**
 * The library's first parts, built from Bindex's own tables:
 * one part per picture Bindex draws (fourteen), and one per kind Bindex reads
 * but does not draw (a ferrule, a crimp terminal; never a lever connector).
 * Every part is what `normaliseDescription` saves, so the library can store
 * it as it is, and passes `checkPart` with no blocking finding (start.test.ts
 * holds the eye findings as expected values).
 */

type Starter = {
  type: PictureType;
  /** The title when it is not the picture's own name. */
  title?: string;
  sizes: () => DrawnSize[];
  materials: string[];
  standard?: string;
};

const everyThread = (): DrawnSize[] =>
  FASTENER_THREADS.map((thread) => ({ thread }));

const screwSizes = (from: (thread: ThreadSize) => number) => (): DrawnSize[] =>
  FASTENER_THREADS.flatMap((thread) =>
    (SCREW_LENGTHS[thread] ?? [])
      .filter((length) => length >= from(thread))
      .slice(0, 5)
      .map((length) => ({ thread, length })),
  );

function sampleSize(type: PictureType): DrawnSize {
  const sample = SAMPLE_DRAWINGS[type];
  const size: DrawnSize = {};
  if (sample.thread !== null) size.thread = sample.thread;
  if (sample.outerDiameter !== null) size.outerDiameter = sample.outerDiameter;
  if (sample.length !== null) size.length = sample.length;
  return size;
}

const STEEL_AND_BLACK = ["Stainless A2", "Black oxide"];

/** In the order of the library's table of parts. */
const STARTERS: readonly Starter[] = [
  {
    type: "shcs",
    sizes: screwSizes(() => 0),
    materials: STEEL_AND_BLACK,
    standard: "ISO 4762",
  },
  {
    type: "bhcs",
    sizes: screwSizes(() => 0),
    materials: STEEL_AND_BLACK,
    standard: "ISO 7380-1",
  },
  {
    type: "fhcs",
    sizes: screwSizes((thread) => fhcsMinLength(thread as ThreadSize)),
    materials: STEEL_AND_BLACK,
    standard: "ISO 10642",
  },
  {
    type: "nut",
    sizes: everyThread,
    materials: ["Stainless A2"],
    standard: "ISO 4032",
  },
  {
    type: "washer",
    sizes: everyThread,
    materials: ["Stainless A2"],
    standard: "ISO 7089",
  },
  { type: "squarenut", sizes: everyThread, materials: ["Steel, zinc plated"] },
  {
    type: "nylocnut",
    sizes: () => NYLOC_THREADS.map((thread) => ({ thread })),
    materials: ["Stainless A2"],
    standard: "DIN 985",
  },
  {
    type: "insert",
    sizes: () =>
      FASTENER_THREADS.map((thread) => ({
        thread,
        outerDiameter: INSERT_TYPICAL[thread].od,
        length: INSERT_TYPICAL[thread].length,
      })),
    materials: ["Brass"],
  },
  {
    // TYPE_NAMES says "Flat washer, sized by outside diameter and thickness",
    // which Bindex reads as nothing; "Flat washer" it reads and draws.
    type: "washerdim",
    title: "Flat washer",
    sizes: () => [sampleSize("washerdim")],
    materials: ["Stainless A2"],
  },
  {
    type: "dowel",
    sizes: () => [sampleSize("dowel")],
    materials: ["Stainless A2"],
    standard: "ISO 2338",
  },
  {
    type: "magnet",
    sizes: () => [sampleSize("magnet")],
    materials: ["Nickel plated"],
  },
  {
    type: "plunger",
    sizes: () =>
      Object.keys(PLUNGER_BODY).map((key) => {
        const [outerDiameter, length] = key.split("x").map(Number);
        return { outerDiameter, length } as DrawnSize;
      }),
    materials: ["Stainless A2"],
  },
  {
    type: "btbhcs",
    sizes: () =>
      BT_DIAMETERS.map((outerDiameter) => ({ outerDiameter, length: 8 })),
    materials: ["Steel, zinc plated", "Black oxide"],
  },
  {
    type: "btshcs",
    sizes: () =>
      BT_DIAMETERS.map((outerDiameter) => ({ outerDiameter, length: 8 })),
    materials: ["Steel, zinc plated", "Black oxide"],
  },
];

/** What the library says of where a starter's sizes came from. `engineCommit` is the site's own (the first seven characters are shown). */
function sourcesText(engineCommit: string | undefined): string {
  const base = "From Bindex's own drawing tables and everyday sizes";
  return engineCommit
    ? `${base} (engine ${engineCommit.slice(0, 7)}).`
    : `${base}.`;
}

function unpictured(
  title: string,
  category: "Ferrules" | "Crimp terminals",
  labels: string[],
  sources: string,
): PartDescription {
  const sizes: PlainSize[] = labels.map((label) => ({ label }));
  return {
    format: 1,
    title,
    names: [title],
    category,
    picture: null,
    sizes,
    materials: [],
    sources,
  };
}

/**
 * The starter parts: fourteen drawn ones and two without a picture, in the
 * order of the table above, each as `normaliseDescription` saves it
 * (so "0.5 mm²" is "0.5 mm2": NFKC writes a superscript two as a plain 2).
 * Pass the site's `ENGINE_COMMIT` to have the sources name the engine.
 */
export function starterParts(engineCommit?: string): PartDescription[] {
  const sources = sourcesText(engineCommit);
  const drawn = STARTERS.map((starter) => {
    const title = starter.title ?? TYPE_NAMES[starter.type];
    const description: PartDescription = {
      format: 1,
      title,
      names: [title],
      picture: { type: starter.type },
      ...(starter.standard === undefined ? {} : { standard: starter.standard }),
      sizes: starter.sizes(),
      materials: starter.materials,
      sources,
    };
    return normaliseDescription(description);
  });
  const others = [
    unpictured(
      "Ferrule",
      "Ferrules",
      FERRULE_ROWS.map((n) => `${n} mm²`),
      sources,
    ),
    // Bindex reads the stud from this name and a size that is the stud alone.
    unpictured(
      "Ring crimp terminal",
      "Crimp terminals",
      [...CRIMP_STUDS],
      sources,
    ),
  ].map(normaliseDescription);
  return [...drawn, ...others];
}
