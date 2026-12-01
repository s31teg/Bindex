import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { INSERT_TYPICAL } from "@/lib/part-picture/dimensions";
import { PICTURE_TYPES } from "@/lib/part-picture/picture-drawing";
import {
  COLOUR_SCHEMES,
  PICTURE_RATIOS,
  PICTURE_SIZES,
  parsePictureQuery,
  partPictureUrl,
  sizeKey as sizeKeyOf,
} from "@/lib/part-picture/url";
import { sampleKey, typeOfKey } from "./picture-record";
import {
  knownRepeats,
  pictureSamples,
  skippedRepeats,
} from "./picture-samples";

const EVERYWHERE =
  PICTURE_SIZES.length * PICTURE_RATIOS.length * COLOUR_SCHEMES.length;
const samples = pictureSamples();
const keys = samples.map(sampleKey);

describe("the pictures the pixel guard draws", () => {
  it("are each listed once", () => {
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("make a repeat an error, except the eighteen the old test listed twice, and skip exactly those", () => {
    // The M3 steel drawings of the six first types at the two sizes of PAIR.
    const known = knownRepeats();
    expect(known).toHaveLength(18);
    expect(new Set(known).size).toBe(18);
    expect(skippedRepeats().sort()).toEqual([...known].sort());
    for (const key of known) {
      expect(key).toMatch(
        /^(bhcs|shcs|fhcs|nut|washer|insert) M3 .* steel (64x64 r2 light|40x40 r3 dark)$/,
      );
      expect(keys).toContain(key);
    }
  });

  it("cover every built-in type", () => {
    const types = new Set(keys.map(typeOfKey));
    expect([...types].sort()).toEqual([...PICTURE_TYPES].sort());
    expect(PICTURE_TYPES).toHaveLength(14);
  });

  it("hold the 792 keys of the old test's 810 lines for the six first types, in its words and its order", () => {
    // Written out again here, from the old test's own description: M3 steel
    // at every size, ratio and scheme, then every thread and finish at two
    // sizes; 18 of the 810 lines are a sample listed twice.
    const nine: [string, string][] = [
      ["bhcs", "8"],
      ["bhcs", "30"],
      ["shcs", "8"],
      ["shcs", "30"],
      ["fhcs", "12"],
      ["fhcs", "30"],
      ["nut", "null"],
      ["washer", "null"],
      ["insert", "null"],
    ];
    const key = (
      [type, length]: [string, string],
      thread: string,
      material: string,
      size: string,
      ratio: number,
      scheme: string,
    ) =>
      `${type} ${thread} ${length} null ${material} ${size} r${ratio} ${scheme}`;
    const old: string[] = [];
    for (const drawing of nine)
      for (const size of PICTURE_SIZES)
        for (const ratio of PICTURE_RATIOS)
          for (const scheme of COLOUR_SCHEMES)
            old.push(
              key(drawing, "M3", "steel", sizeKeyOf(size), ratio, scheme),
            );
    const threads = ["M2", "M2.5", "M3", "M4", "M5", "M6", "M8", "M10"];
    for (const thread of threads)
      for (const material of ["steel", "black", "brass"])
        for (const drawing of nine)
          for (const [size, ratio, scheme] of [
            ["64x64", 2, "light"],
            ["40x40", 3, "dark"],
          ] as const)
            old.push(key(drawing, thread, material, size, ratio, scheme));
    expect(old).toHaveLength(810);
    const distinct = [...new Set(old)];
    expect(distinct).toHaveLength(792);
    // Each is there, in the old order (the samples added since come between).
    const wanted = new Set(distinct);
    expect(keys.filter((k) => wanted.has(k))).toEqual(distinct);
    expect(keys[0]).toBe("bhcs M3 8 null steel 40x40 r1 light");
  });

  it("have one drawing of each type at every size, ratio and scheme", () => {
    for (const type of PICTURE_TYPES) {
      const perDrawing = new Map<string, number>();
      for (const key of keys.filter((k) => typeOfKey(k) === type)) {
        const drawing = key.split(" ").slice(0, 5).join(" ");
        perDrawing.set(drawing, (perDrawing.get(drawing) ?? 0) + 1);
      }
      expect(
        [...perDrawing.values()].some((count) => count === EVERYWHERE),
        type,
      ).toBe(true);
    }
  });

  it("draw every drawing of a type at two sizes at least", () => {
    const perDrawing = new Map<string, number>();
    for (const key of keys) {
      const drawing = key.split(" ").slice(0, 5).join(" ");
      perDrawing.set(drawing, (perDrawing.get(drawing) ?? 0) + 1);
    }
    for (const [drawing, count] of perDrawing) {
      expect(count, drawing).toBeGreaterThanOrEqual(2);
    }
  });

  it("have every finish of every type, and no other", () => {
    const finishes = (type: string) =>
      new Set(
        keys.filter((k) => typeOfKey(k) === type).map((k) => k.split(" ")[4]),
      );
    for (const type of [
      "bhcs",
      "shcs",
      "fhcs",
      "nut",
      "washer",
      "insert",
      "squarenut",
      "washerdim",
      "dowel",
      "nylocnut",
    ]) {
      expect([...finishes(type)].sort(), type).toEqual([
        "black",
        "brass",
        "steel",
      ]);
    }
    for (const type of ["btbhcs", "btshcs"]) {
      expect([...finishes(type)].sort(), type).toEqual(["black", "steel"]);
    }
    for (const type of ["magnet", "plunger"]) {
      expect([...finishes(type)], type).toEqual(["steel"]);
    }
  });

  it("are each a picture that can be asked for: the address is accepted and means the same drawing", () => {
    for (const sample of samples) {
      const url = partPictureUrl(sample.drawing, sample);
      const query = Object.fromEntries(new URL(url, "http://x").searchParams);
      const parsed = parsePictureQuery(query);
      expect(parsed.ok, sampleKey(sample)).toBe(true);
      // The old test drew an insert with no length and no diameter, which an
      // address never has (it names the shortest and the thinnest); its samples
      // stay as they were, so only the address is checked for it.
      if (
        parsed.ok &&
        !(sample.drawing.type === "insert" && sample.drawing.length === null)
      ) {
        expect(sampleKey(parsed.request), url).toBe(sampleKey(sample));
      }
    }
  });

  it("reach the limits the address allows: the shortest and 100 mm for every screw, the corners for an insert", () => {
    // What an address asks for with a length of 0 or 999 is clamped to the limit.
    const limit = (
      type: string,
      thread: string,
      length: string,
      od?: string,
    ) => {
      const query: Record<string, string> = {
        v: "2",
        type,
        thread,
        length,
        material: "steel",
        size: "64x64",
        ratio: "2",
        scheme: "light",
      };
      if (od !== undefined) query.od = od;
      const parsed = parsePictureQuery(query);
      if (!parsed.ok) throw new Error(parsed.message);
      return parsed.request.drawing;
    };
    const THREADS = ["M2", "M2.5", "M3", "M4", "M5", "M6", "M8", "M10"];
    for (const type of ["bhcs", "shcs", "fhcs"]) {
      for (const thread of THREADS) {
        const shortest = limit(type, thread, "0").length;
        const longest = limit(type, thread, "999").length;
        expect(longest).toBe(100);
        const lengths = samples
          .filter(
            (s) =>
              s.drawing.type === type &&
              s.drawing.thread === thread &&
              s.drawing.material === "steel",
          )
          .map((s) => s.drawing.length);
        expect(lengths, `${type} ${thread} shortest`).toContain(shortest);
        expect(lengths, `${type} ${thread} longest`).toContain(longest);
      }
    }
    for (const thread of ["M2", "M3", "M10"]) {
      const small = limit("insert", thread, "0", "0").outerDiameter;
      const large = limit("insert", thread, "999", "999");
      const shortest = limit("insert", thread, "0", "0").length;
      const drawings = samples
        .filter(
          (s) => s.drawing.type === "insert" && s.drawing.thread === thread,
        )
        .map((s) => `${s.drawing.length} ${s.drawing.outerDiameter}`);
      for (const length of [shortest, large.length])
        for (const od of [small, large.outerDiameter])
          expect(drawings, `insert ${thread} ${length} ${od}`).toContain(
            `${length} ${od}`,
          );
    }
  });

  it("draw every typical insert of a thread it samples", () => {
    for (const [thread, od, length] of [
      ["M2", 3.5, 4],
      ["M3", 4.6, 5],
      ["M10", 13.5, 15],
    ] as const) {
      const typical = INSERT_TYPICAL[thread];
      expect([typical.od, typical.length]).toEqual([od, length]);
      expect(keys).toContain(
        `insert ${thread} ${length} ${od} steel 64x64 r2 light`,
      );
    }
  });

  it("give every drawing that is not its type's representative one small picture, 40 css pixels at 1x light", () => {
    const drawings = new Set(
      keys.map((k) => k.split(" ").slice(0, 5).join(" ")),
    );
    expect(drawings.size).toBeGreaterThan(400);
    for (const drawing of drawings) {
      expect(keys, drawing).toContain(`${drawing} 40x40 r1 light`);
    }
  });

  it("number what the header of the baseline test and the architecture document say", () => {
    const read = (path: string) =>
      readFileSync(
        fileURLToPath(new URL(`../../${path}`, import.meta.url)),
        "utf8",
      );
    expect(read("test/picture-baseline.test.ts")).toContain(
      `THE PICTURES: ${samples.length} pictures`,
    );
    expect(read("docs/architecture.md")).toContain(
      `(${samples.length}, from all fourteen types`,
    );
    const phrase = `a fixed set of sample pictures (${samples.length}, covering all fourteen built-in types)`;
    expect(read("README.md")).toContain(phrase);
    expect(read("CONTRIBUTING.md")).toContain(phrase);
  });
});
