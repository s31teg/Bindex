import { describe, expect, it } from "vitest";
import { type PartDrawing, partDrawing } from "@/lib/part-picture";
import {
  GOLDEN_KINDS,
  GOLDEN_MATERIALS,
  GOLDEN_NAMES,
  GOLDEN_SPECS,
} from "@/lib/part-picture/golden-corpus";
import { stripNoise } from "./noise";
import { type PartReading, readPart } from "./read";
import { ALLOWED, COMMON, SCREW_ALLOWED, STEEL_WORDS, wordsOf } from "./words";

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

const FINISH: Record<PartDrawing["material"], string> = {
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
  const wantKind =
    drawing.type === "nut" ||
    drawing.type === "washer" ||
    drawing.type === "insert"
      ? drawing.type
      : "machine-screw";
  if (reading.kind !== wantKind) return `kind ${reading.kind}`;
  if (reading.kind === "machine-screw" && reading.head !== drawing.type) {
    return `head ${reading.head}`;
  }
  if (reading.kind === "nut" && reading.style !== "hex") return "nut style";
  if (reading.kind === "washer" && reading.style !== "flat") {
    return "washer style";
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
    ]);
    words.delete("set");
    const bases: [string, string][] = [
      ["BHCS Machine Screw", "M3×12"],
      ["Hex Nut", "M3"],
      ["Flat Washer", "M3"],
      ["Heat-set insert", "M3×5×4"],
    ];
    const failures: string[] = [];
    let drawn = 0;
    for (const [base, spec] of bases) {
      for (const word of words) {
        for (const name of [`${base} ${word}`, `${word} ${base}`]) {
          const input = { name, spec, material: null, kind: "part" };
          if (partDrawing(input)) drawn++;
          const problem = disagreement(input);
          if (problem) failures.push(`${name}: ${problem}`);
        }
      }
    }
    expect(drawn).toBeGreaterThan(100);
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
