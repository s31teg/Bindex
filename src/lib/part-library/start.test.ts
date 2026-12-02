import { describe, expect, it } from "vitest";
import { KIND_LABELS } from "@/lib/part-kind/kinds";
import { readPart } from "@/lib/part-kind/read";
import {
  CRIMP_STUDS,
  FASTENER_THREADS,
  FERRULE_ROWS,
} from "@/lib/part-kind/sizes";
import {
  fhcsMinLength,
  materialsOf,
  PICTURE_SIZES,
  type PictureType,
  parsePictureQuery,
  partDrawing,
  partPictureUrl,
  type ThreadSize,
} from "@/lib/part-picture";
import { readSheet } from "@/lib/picture-choice/sheet";
import { TYPE_NAMES } from "@/lib/picture-choice/words";
import { foldText } from "@/lib/spec";
import { checkPart, isBlocking } from "./checks";
import {
  categoryOfType,
  type DrawnSize,
  normaliseDescription,
  type PartDescription,
  type PlainSize,
} from "./family";
import { materialByName } from "./materials";
import { sheetValuesOf, sizeLabel } from "./sizes";
import { starterParts } from "./start";

const COMMIT = "8e51d95a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e";
const parts = starterParts(COMMIT);

const drawn = parts.filter((p) => p.picture !== null);
const others = parts.filter((p) => p.picture === null);

describe("the starter parts", () => {
  it("are sixteen: one for each of the fourteen pictures, then a ferrule and a crimp terminal, in the table's order", () => {
    expect(parts.map((p) => p.title)).toEqual([
      "Socket head cap screw",
      "Button head cap screw",
      "Countersunk cap screw",
      "Hex nut",
      "Plain washer",
      "Square nut",
      "Nylon-insert lock nut",
      "Heat-set insert",
      "Flat washer",
      "Dowel pin",
      "Round magnet",
      "Smooth ball spring plunger",
      "Self-tapping screw, button head",
      "Self-tapping screw, socket cap head",
      "Ferrule",
      "Ring crimp terminal",
    ]);
    expect(drawn.map((p) => p.picture?.type)).toEqual([
      "shcs",
      "bhcs",
      "fhcs",
      "nut",
      "washer",
      "squarenut",
      "nylocnut",
      "insert",
      "washerdim",
      "dowel",
      "magnet",
      "plunger",
      "btbhcs",
      "btshcs",
    ] satisfies PictureType[]);
    expect(new Set(drawn.map((p) => p.picture?.type)).size).toBe(14);
  });

  it("counts the sizes the table gives", () => {
    expect(parts.map((p) => p.sizes.length)).toEqual([
      40, 40, 40, 8, 8, 8, 6, 8, 1, 1, 1, 4, 3, 3, 7, 7,
    ]);
  });

  it("takes each title from the picture's own name, except the sized washer's, which Bindex reads as nothing", () => {
    for (const part of drawn) {
      const type = part.picture?.type as PictureType;
      if (type === "washerdim") {
        expect(part.title).toBe("Flat washer");
        expect(readPart({ name: TYPE_NAMES.washerdim })).toBeNull();
      } else {
        expect(part.title).toBe(TYPE_NAMES[type]);
      }
      expect(part.names).toEqual([part.title]);
    }
  });

  it("gives the standards, materials and categories of the table", () => {
    const standards = drawn.map((p) => p.standard);
    expect(standards).toEqual([
      "ISO 4762",
      "ISO 7380-1",
      "ISO 10642",
      "ISO 4032",
      "ISO 7089",
      undefined,
      "DIN 985",
      undefined,
      undefined,
      "ISO 2338",
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(drawn.map((p) => p.materials)).toEqual(
      [
        ["Stainless A2", "Black oxide"],
        ["Stainless A2", "Black oxide"],
        ["Stainless A2", "Black oxide"],
        ["Stainless A2"],
        ["Stainless A2"],
        ["Steel, zinc plated"],
        ["Stainless A2"],
        ["Brass"],
        ["Stainless A2"],
        ["Stainless A2"],
        ["Nickel plated"],
        ["Stainless A2"],
        ["Steel, zinc plated", "Black oxide"],
        ["Steel, zinc plated", "Black oxide"],
      ].map((list) =>
        [...list].sort((a, b) => materialIndex(a) - materialIndex(b)),
      ),
    );
    for (const part of drawn) {
      expect(part.category, part.title).toBe(
        categoryOfType(part.picture?.type as PictureType),
      );
    }
    expect(
      others.map((p) => [p.title, p.category, p.materials, p.standard]),
    ).toEqual([
      ["Ferrule", "Ferrules", [], undefined],
      ["Ring crimp terminal", "Crimp terminals", [], undefined],
    ]);
  });

  it("builds the screw sizes from FASTENER_THREADS and SCREW_LENGTHS: the first five lengths of each thread", () => {
    const shcs = parts[0]?.sizes as DrawnSize[];
    expect(shcs.slice(0, 5)).toEqual(
      [3, 4, 5, 6, 8].map((length) => ({ thread: "M2", length })),
    );
    expect(shcs.filter((s) => s.thread === "M3").map((s) => s.length)).toEqual([
      5, 6, 8, 10, 12,
    ]);
    expect(shcs.filter((s) => s.thread === "M10").map((s) => s.length)).toEqual(
      [16, 20, 25, 30, 35],
    );
    const fhcs = parts[2]?.sizes as DrawnSize[];
    for (const size of fhcs) {
      expect(size.length ?? 0, `${size.thread}`).toBeGreaterThanOrEqual(
        fhcsMinLength(size.thread as ThreadSize),
      );
    }
    for (const thread of FASTENER_THREADS) {
      expect(
        fhcs.filter((s) => s.thread === thread),
        thread,
      ).toHaveLength(5);
    }
    expect(fhcs).toHaveLength(40);
  });

  it("builds the others from the tables: threads, the insert's typical sizes, the samples, the plungers' keys, BT screws at 8 mm", () => {
    const sizes = (title: string) =>
      (parts.find((p) => p.title === title) as PartDescription).sizes;
    expect((sizes("Hex nut") as DrawnSize[]).map((s) => s.thread)).toEqual([
      "M2",
      "M2.5",
      "M3",
      "M4",
      "M5",
      "M6",
      "M8",
      "M10",
    ]);
    expect(
      (sizes("Nylon-insert lock nut") as DrawnSize[]).map((s) => s.thread),
    ).toEqual(["M3", "M4", "M5", "M6", "M8", "M10"]);
    expect(sizes("Heat-set insert")).toContainEqual({
      thread: "M3",
      outerDiameter: 4.6,
      length: 5,
    });
    expect(sizes("Flat washer")).toEqual([
      { thread: "M3", outerDiameter: 7, length: 0.5 },
    ]);
    expect(sizes("Dowel pin")).toEqual([{ outerDiameter: 3, length: 16 }]);
    expect(sizes("Round magnet")).toEqual([{ outerDiameter: 10, length: 3 }]);
    expect(sizes("Smooth ball spring plunger")).toEqual([
      { outerDiameter: 2, length: 3 },
      { outerDiameter: 3, length: 4 },
      { outerDiameter: 4, length: 5 },
      { outerDiameter: 5, length: 6 },
    ]);
    expect(sizes("Self-tapping screw, button head")).toEqual(
      [2, 2.5, 3].map((outerDiameter) => ({ outerDiameter, length: 8 })),
    );
  });

  it("writes the ferrules as '<n> mm2' (NFKC writes the superscript as a plain 2) and the ring crimp terminal's sizes as the studs", () => {
    const ferrule = (others[0]?.sizes as PlainSize[]).map((s) => s.label);
    expect(ferrule).toHaveLength(FERRULE_ROWS.length);
    expect(ferrule.sort()).toEqual(
      FERRULE_ROWS.map((n) => `${n} mm2`).sort((a, b) =>
        a.localeCompare(b, "en"),
      ),
    );
    const crimp = (others[1]?.sizes as PlainSize[]).map((s) => s.label);
    expect(crimp.sort()).toEqual(
      [...CRIMP_STUDS].sort((a, b) => a.localeCompare(b, "en")),
    );
    expect(others[1]?.names).toEqual(["Ring crimp terminal"]);
  });

  it("writes the ring crimp terminal's sizes in a form Bindex reads: for every stud, the kind crimp terminal, the ring type and that stud", () => {
    const crimp = others[1];
    const labels = (crimp?.sizes as PlainSize[]).map((s) => s.label);
    expect([...labels].sort()).toEqual([...CRIMP_STUDS].sort());
    for (const stud of labels) {
      const read = readPart({ name: crimp?.title ?? "", spec: stud });
      expect(read?.kind, stud).toBe("crimp-terminal");
      expect(read, stud).toMatchObject({ type: "ring", stud });
    }
  });

  it("writes the ferrule labels in a form Bindex reads exactly as it reads '<n> mm\u00b2'", () => {
    for (const n of FERRULE_ROWS) {
      const plain = readPart({ name: "Ferrule", spec: `${n} mm2` });
      const superscript = readPart({ name: "Ferrule", spec: `${n} mm\u00b2` });
      expect(plain?.kind, `${n} mm2`).toBe("ferrule");
      expect(plain, `${n} mm2`).toEqual(superscript);
    }
    for (const label of (others[0]?.sizes as PlainSize[]).map((s) => s.label)) {
      expect(readPart({ name: "Ferrule", spec: label })?.kind, label).toBe(
        "ferrule",
      );
    }
  });

  it("says where the sizes came from, with the first seven characters of the engine commit when it is given", () => {
    for (const part of parts) {
      expect(part.sources).toBe(
        "From Bindex's own drawing tables and everyday sizes (engine 8e51d95).",
      );
    }
    for (const part of starterParts()) {
      expect(part.sources).toBe(
        "From Bindex's own drawing tables and everyday sizes.",
      );
    }
    expect(starterParts().map((p) => p.title)).toEqual(
      parts.map((p) => p.title),
    );
  });

  it("are saved as they are: normalising them changes nothing", () => {
    for (const part of parts)
      expect(normaliseDescription(part), part.title).toEqual(part);
  });

  it("have unique titles, and no lever connector", () => {
    expect(new Set(parts.map((p) => foldText(p.title))).size).toBe(
      parts.length,
    );
    expect(
      parts.some((p) => p.category === KIND_LABELS["lever-connector"]),
    ).toBe(false);
  });

  it("every one passes checkPart with no blocking finding", () => {
    for (const part of parts) {
      const result = checkPart(part);
      expect(result.description, part.title).toEqual(part);
      expect(
        isBlocking(result.findings),
        `${part.title}: ${JSON.stringify(result.findings)}`,
      ).toBe(false);
    }
  });

  it("have the eye findings listed here and no other: the fourteen drawn ones none, the two with no picture 'no picture yet'", () => {
    const eyes = parts.map((p) => [
      p.title,
      checkPart(p).findings.map((f) => `${f.code}:${f.field}`),
    ]);
    expect(eyes).toEqual([
      ...drawn.map((p) => [p.title, []]),
      ["Ferrule", ["no_picture_yet:picture"]],
      ["Ring crimp terminal", ["no_picture_yet:picture"]],
    ]);
  });

  it("pass checkPart whatever the engine commit's characters (a hash is not a barcode or a product code)", () => {
    for (const commit of [
      "0000000",
      "1234567",
      "abcdef0",
      "0a0b0c0d",
      "a1b2c3d",
      "fedcba9",
    ]) {
      for (const part of starterParts(commit)) {
        expect(
          isBlocking(checkPart(part).findings),
          `${commit} ${part.title}`,
        ).toBe(false);
      }
    }
  });

  it("draw: all 297 (size x finish) drawings of the fourteen drawn parts are drawn by readSheet and accepted by parsePictureQuery, 1,188 public files", () => {
    let drawings = 0;
    let files = 0;
    for (const part of drawn) {
      const type = part.picture?.type as PictureType;
      const finishes = [
        ...new Set(
          part.materials
            .map((name) => materialByName(name)?.finish ?? null)
            .filter(
              (f): f is NonNullable<typeof f> =>
                f !== null && materialsOf(type).includes(f),
            ),
        ),
      ];
      expect(finishes.length, part.title).toBeGreaterThan(0);
      for (const size of part.sizes as DrawnSize[]) {
        for (const finish of finishes) {
          const reading = readSheet(type, sheetValuesOf(type, size, finish));
          expect(
            reading.ok,
            `${part.title} ${sizeLabel(type, size)} ${finish}`,
          ).toBe(true);
          if (!reading.ok) continue;
          drawings += 1;
          for (const picture of [PICTURE_SIZES[2], PICTURE_SIZES[6]]) {
            for (const scheme of ["light", "dark"] as const) {
              const url = partPictureUrl(reading.drawing, {
                size: picture,
                ratio: 2,
                scheme,
              });
              const query = Object.fromEntries(
                new URL(url, "http://localhost").searchParams,
              );
              expect(parsePictureQuery(query).ok, url).toBe(true);
              files += 1;
            }
          }
        }
      }
    }
    expect(drawings).toBe(297);
    expect(files).toBe(1188);
  });

  it("are read by Bindex as their own kind, and draw their own picture with their first size", () => {
    for (const part of drawn) {
      const type = part.picture?.type as PictureType;
      const first = (part.sizes as DrawnSize[])[0] as DrawnSize;
      const spec = sizeLabel(type, first);
      const kind = readPart({ name: part.title, spec })?.kind;
      expect(KIND_LABELS[kind ?? "nut"], part.title).toBe(part.category);
      const drawings = ["Nickel plated", "Steel", "Neodymium"]
        .map((material) => partDrawing({ name: part.title, spec, material }))
        .filter((d) => d !== null);
      expect(drawings[0]?.type, part.title).toBe(type);
    }
  });

  it("show 'Round magnet' drawn only with Neodymium: the check that tries the probe materials finds it", () => {
    expect(
      partDrawing({
        name: "Round magnet",
        spec: "10×3",
        material: "Nickel plated",
      }),
    ).toBeNull();
    expect(
      partDrawing({ name: "Round magnet", spec: "10×3", material: "Neodymium" })
        ?.type,
    ).toBe("magnet");
  });
});

function materialIndex(name: string): number {
  return [
    "Steel",
    "Stainless A2",
    "Stainless A4",
    "Steel, zinc plated",
    "Nickel plated",
    "Black oxide",
    "Brass",
    "Nylon",
  ].indexOf(name);
}
