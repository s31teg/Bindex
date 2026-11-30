import { describe, expect, it } from "vitest";
import { type PictureDrawing, partDrawing } from "@/lib/part-picture";
import {
  GOLDEN_KINDS,
  GOLDEN_MATERIALS,
  GOLDEN_NAMES,
  GOLDEN_SPECS,
} from "@/lib/part-picture/golden-corpus";
import {
  LOCKNUT_TAPPING_NAMES,
  NEW_KINDS_KINDS,
  NEW_KINDS_MATERIALS,
  NEW_KINDS_NAMES,
  NEW_KINDS_SPECS,
} from "@/lib/part-picture/new-kinds-corpus";
import { stripNoise } from "./noise";
import { type PartReading, readPart } from "./read";
import {
  ALLOWED,
  COMMON,
  DOWEL_WORDS,
  MAGNET_WORDS,
  NYLOC_NUT_WORDS,
  PLUNGER_WORDS,
  SCREW_ALLOWED,
  SQUARE_NUT_WORDS,
  STEEL_WORDS,
  TAPPING_UNSETTLED,
  TAPPING_WORDS,
  wordsOf,
} from "./words";

/** Allowed difference (a): a name with a refusing word reads as nothing (2.10). */
function hasRefusingWord(name: string): boolean {
  const words = wordsOf(stripNoise(name));
  return words.some(
    (word, i) =>
      [
        "assortment",
        "assorted",
        "kit",
        "mixed",
        "selection",
        "sortiment",
        "variety",
        "various",
      ].includes(word) ||
      (word === "set" && words[i - 1] !== "heat"),
  );
}

/** The golden specs that hold one length after the thread ("M3-0.5×8" and "M6×1×20" have a pitch that is not one). */
const SINGLE_LENGTH_SPECS: ReadonlySet<string> = new Set(
  GOLDEN_SPECS.filter((spec) =>
    [
      "M3×12",
      "M3-0.5×8",
      "M4×10",
      "M2.5×6",
      "M10×100",
      "M12×40",
      "M3.5×10",
      "M6×1×20",
      "m3x0.5x8",
    ].includes(spec),
  ),
);

const FINISH: Record<PictureDrawing["material"], string> = {
  steel: "plain",
  black: "black",
  brass: "brass",
};

/** One input and what the two readers say of it; the lines of failures say which. */
function disagreement(input: {
  name: string;
  spec: string | undefined;
  material: string | null;
  kind: string | undefined;
}): string | null {
  const drawing = partDrawing(input);
  if (!drawing) return null;
  if (hasRefusingWord(input.name)) return null;
  const reading = readPart(input);
  if (!reading) return "not read";
  const blank = (input.spec ?? "").trim() === "";
  const wantKind = (() => {
    switch (drawing.type) {
      case "nut":
      case "squarenut":
      case "nylocnut":
        return "nut";
      case "washer":
      case "washerdim":
        return "washer";
      case "insert":
        return "insert";
      case "bhcs":
      case "shcs":
      case "fhcs":
        return "machine-screw";
      case "btbhcs":
      case "btshcs":
        return "self-tapping-screw";
      case "dowel":
        return "dowel-pin";
      case "magnet":
        return "magnet";
      case "plunger":
        return "spring-plunger";
    }
  })();
  if (reading.kind !== wantKind) return `kind ${reading.kind}`;
  if (reading.kind === "machine-screw" && reading.head !== drawing.type) {
    return `head ${reading.head}`;
  }
  if (reading.kind === "nut") {
    const style =
      drawing.type === "squarenut"
        ? "square"
        : drawing.type === "nylocnut"
          ? "nyloc"
          : "hex";
    if (reading.style !== style) return `nut style ${reading.style}`;
  }
  if (reading.kind === "washer") {
    if (reading.style !== "flat") return "washer style";
    if (drawing.type === "washerdim" && !blank && !reading.sits) {
      return "washer does not sit";
    }
  }
  if (
    reading.kind === "machine-screw" ||
    reading.kind === "nut" ||
    reading.kind === "washer" ||
    reading.kind === "insert"
  ) {
    const thread = blank ? null : drawing.thread;
    if (reading.thread !== thread) return `thread ${reading.thread}`;
    // The length is compared whenever the spec is one of the corpus's
    // single-length forms. The list is fixed here and does not ask the reader's
    // own `specSize`, so a fault in `specSize` fails this test instead of
    // switching the comparison off.
    if (
      !blank &&
      reading.kind === "machine-screw" &&
      SINGLE_LENGTH_SPECS.has(input.spec ?? "") &&
      reading.length !== drawing.length
    ) {
      return `length ${reading.length}`;
    }
    const finish =
      reading.kind === "insert" && drawing.material === "brass"
        ? "plain"
        : FINISH[drawing.material];
    if (reading.finish !== finish) return `finish ${reading.finish}`;
  }
  if (reading.kind === "dowel-pin") {
    if (reading.diameter !== drawing.outerDiameter) {
      return `diameter ${reading.diameter}`;
    }
    if (reading.length !== drawing.length) return `length ${reading.length}`;
    if (reading.finish !== FINISH[drawing.material]) {
      return `finish ${reading.finish}`;
    }
  }
  if (reading.kind === "magnet") {
    if (!reading.disc) return "not a disc";
    if (reading.diameter !== drawing.outerDiameter) {
      return `diameter ${reading.diameter}`;
    }
    if (reading.thickness !== drawing.length) {
      return `thickness ${reading.thickness}`;
    }
  }
  if (reading.kind === "spring-plunger") {
    if (!reading.smooth) return "not smooth";
    if (reading.diameter !== drawing.outerDiameter) {
      return `diameter ${reading.diameter}`;
    }
    if (reading.length !== drawing.length) return `length ${reading.length}`;
  }
  if (reading.kind === "self-tapping-screw") {
    const head = drawing.type === "btbhcs" ? "bhcs" : "shcs";
    if (reading.head !== head) return `head ${reading.head}`;
    if (reading.size !== `BT${drawing.outerDiameter}`) {
      return `size ${reading.size}`;
    }
    if (reading.length !== drawing.length) return `length ${reading.length}`;
    if (reading.finish !== FINISH[drawing.material]) {
      return `finish ${reading.finish}`;
    }
  }
  return null;
}

describe("the reader and partDrawing", () => {
  it("agrees with partDrawing wherever it draws", () => {
    const failures: string[] = [];
    let drawn = 0;
    for (const kind of GOLDEN_KINDS) {
      for (const name of GOLDEN_NAMES) {
        for (const spec of GOLDEN_SPECS) {
          for (const material of GOLDEN_MATERIALS) {
            const input = { name, spec, material, kind };
            if (partDrawing(input)) drawn++;
            const problem = disagreement(input);
            if (problem) {
              failures.push(
                `${name} | ${spec} | ${material} | ${kind}: ${problem}`,
              );
            }
          }
        }
      }
    }
    expect(drawn).toBeGreaterThan(1000);
    expect(failures.slice(0, 20)).toEqual([]);
  });

  it("every word partDrawing accepts keeps a name in its kind", () => {
    const words = new Set<string>([
      ...COMMON,
      ...SCREW_ALLOWED,
      ...Object.values(ALLOWED).flatMap((set) => [...set]),
      ...STEEL_WORDS,
      ...DOWEL_WORDS,
      ...MAGNET_WORDS,
      ...PLUNGER_WORDS,
      ...SQUARE_NUT_WORDS,
      ...TAPPING_WORDS,
      ...NYLOC_NUT_WORDS,
      ...TAPPING_UNSETTLED,
    ]);
    words.delete("set");
    const bases: [string, string, string | null][] = [
      ["BHCS Machine Screw", "M3×12", null],
      ["Hex Nut", "M3", null],
      ["Flat Washer", "M3", null],
      ["Heat-set insert", "M3×5×4", null],
      ["D3 Dowel Pin", "3×10", "Stainless"],
      ["Round Magnet", "10×3", "N52"],
      ["Smooth Ball Spring Plunger", "3×4", null],
      ["BHCS Self Tapping Screw", "BT3×8", null],
      ["Square Nut", "M3", null],
      ["Flat Washer", "M3×6×0.5", null],
      ["Self Tapping Screw", "BT3×8", null],
      ["Self Locking Nut", "M3", null],
      ["Nyloc Nut", "M3", null],
    ];
    const failures: string[] = [];
    let drawn = 0;
    for (const [base, spec, material] of bases) {
      for (const word of words) {
        for (const name of [`${base} ${word}`, `${word} ${base}`]) {
          const input = { name, spec, material, kind: "part" };
          if (partDrawing(input)) drawn++;
          const problem = disagreement(input);
          if (problem) failures.push(`${name}: ${problem}`);
        }
      }
    }
    expect(drawn).toBeGreaterThan(100);
    expect(failures.slice(0, 20)).toEqual([]);
  });

  it("agrees with partDrawing for the names of the newer types", () => {
    const failures: string[] = [];
    let drawn = 0;
    for (const kind of NEW_KINDS_KINDS) {
      for (const name of [...NEW_KINDS_NAMES, ...LOCKNUT_TAPPING_NAMES]) {
        for (const spec of NEW_KINDS_SPECS) {
          for (const material of NEW_KINDS_MATERIALS) {
            const input = { name, spec, material, kind };
            const drawing = partDrawing(input);
            if (drawing && drawing.type !== "washer") drawn++;
            const problem = disagreement(input);
            if (problem) {
              failures.push(
                `${name} | ${spec} | ${material} | ${kind}: ${problem}`,
              );
            }
          }
        }
      }
    }
    expect(drawn).toBeGreaterThanOrEqual(346);
    expect(failures.slice(0, 20)).toEqual([]);
  });

  it("compares screw lengths for every single-length spec of the corpus", () => {
    // The list in this file must still be in the corpus.
    expect(SINGLE_LENGTH_SPECS.size).toBe(9);
  });

  it("keeps the kind and head of what it reads from a drawn name", () => {
    const reading: PartReading | null = readPart({
      name: "SHCS Machine Screw",
      spec: "M3×12",
    });
    expect(reading).toMatchObject({ kind: "machine-screw", head: "shcs" });
  });
});
