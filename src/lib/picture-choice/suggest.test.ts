import { describe, expect, it } from "vitest";
import { type PartInput, partDrawing } from "@/lib/part-picture";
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
import { specAsStored } from "@/lib/spec";
import { noPictureReason, type SpecRepair, suggestSpecs } from "./suggest";

type Row = [
  name: string,
  material: string | null,
  spec: string,
  expected: string[],
];

/** The map's table of 144 specs Bindex draws nothing for (the owner's own first), kind "part". */
const MAP_ROWS: Row[] = [
  ["Heat-Insert Nut", "Brass", "M2×4.3.2", ["M2×4×3.2", "M2×4.3×2"]],
  ["Heat-Insert Nut", "Brass", "M2×4×3,2", ["M2×4×3.2"]],
  ["Heat-Insert Nut", "Brass", "M2×4,3×2", ["M2×4.3×2"]],
  ["Heat-Insert Nut", "Brass", "M3 5 4", ["M3×5×4"]],
  ["Heat-Insert Nut", "Brass", "M3×5 4", ["M3×5×4"]],
  ["Heat-Insert Nut", "Brass", "M3×5.4", []],
  ["Heat-Insert Nut", "Brass", "M3×54", ["M3×5×4"]],
  ["Heat-Insert Nut", "Brass", "M3-5-4", ["M3×5×4"]],
  ["Heat-Insert Nut", "Brass", "M3/5/4", []],
  ["Heat-Insert Nut", "Brass", "M3,5,4", []],
  ["Heat-Insert Nut", "Brass", "M3.5.4", []],
  ["Heat-Insert Nut", "Brass", "M3××5×4", ["M3×5×4"]],
  ["Heat-Insert Nut", "Brass", "M3×5×4×", ["M3×5×4"]],
  ["Heat-Insert Nut", "Brass", "×M3×5×4", ["M3×5×4"]],
  ["Heat-Insert Nut", "Brass", "M3 D5 L4", []],
  ["Heat-Insert Nut", "Brass", "M3×5×4,5", ["M3×5×4.5"]],
  ["Heat-Insert Nut", "Brass", "M3×5×4×0.5", []],
  ["Heat-Insert Nut", "Brass", "M3×5", []],
  ["Heat-Insert Nut", "Brass", "M 3×5×4", ["M3×5×4"]],
  ["Heat-Insert Nut", "Brass", "M3×5×4m", []],
  ["Heat-Insert Nut", "Brass", "M3×5×4 A2", []],
  ["Heat-Insert Nut", "Brass", "M3×5×30", []],
  ["Heat-Insert Nut", "Brass", "M3×10×4", []],
  ["Socket Head Cap Screw", null, "M3 8", ["M3×8"]],
  ["Socket Head Cap Screw", null, "M3-8", ["M3×8"]],
  ["Socket Head Cap Screw", null, "M3.8", []],
  ["Socket Head Cap Screw", null, "M38", []],
  ["Socket Head Cap Screw", null, "M3×8,5", ["M3×8.5"]],
  ["Socket Head Cap Screw", null, "M3×105", []],
  ["Socket Head Cap Screw", null, "M3×1", []],
  ["Socket Head Cap Screw", null, "M3×1.5", []],
  ["Socket Head Cap Screw", null, "3×12", []],
  ["Socket Head Cap Screw", null, "M 3×12", ["M3×12"]],
  ["Socket Head Cap Screw", null, "M3×12 DIN 912", []],
  ["Socket Head Cap Screw", null, "M3×12 A2", []],
  ["Socket Head Cap Screw", null, "M3×12 12.9", []],
  ["Socket Head Cap Screw", null, "M3L12", []],
  ["Socket Head Cap Screw", null, "M3×12×", ["M3×12"]],
  ["Socket Head Cap Screw", null, "M3×12×5", []],
  ["Socket Head Cap Screw", null, "M3×1 2", []],
  ["Socket Head Cap Screw", null, "M3 ×× 12", ["M3×12"]],
  ["Socket Head Cap Screw", null, "M3~12", ["M3×12"]],
  ["Socket Head Cap Screw", null, "M3×12 (20)", []],
  ["Socket Head Cap Screw", null, "M3x12x", ["M3×12"]],
  ["Socket Head Cap Screw", null, "M3×1/2", []],
  ["Countersunk Screw", null, "M3×2", []],
  ["Countersunk Screw", null, "M3×2.5", []],
  ["BHCS Machine Screw", null, "M12×30", []],
  ["BHCS Machine Screw", null, "M3.5×10", []],
  ["Hex Nut", null, "M 3", ["M3"]],
  ["Hex Nut", null, "M3mm", []],
  ["Hex Nut", null, "M2,5", ["M2.5"]],
  ["Hex Nut", null, "M25", []],
  ["Hex Nut", null, "M2 5", []],
  ["Hex Nut", null, "M3×", ["M3"]],
  ["Hex Nut", null, "M3×8", []],
  ["Hex Nut", null, "3", []],
  ["Hex Nut", null, "M-3", ["M3"]],
  ["Hex Nut", null, "M3 x", ["M3"]],
  ["Hex Nut", null, "M12", []],
  ["Hex Nut", null, "M1", []],
  ["Flat Washer", null, "M3×8", []],
  ["Flat Washer", null, "M3×6×.5", ["M3×6×0.5"]],
  ["Flat Washer", null, "M3x6x0,5", ["M3×6×0.5"]],
  ["Flat Washer", null, "M3×6×05", []],
  ["Flat Washer", null, "M3×6 0.5", ["M3×6×0.5"]],
  ["Flat Washer", null, "M3×6.0.5", ["M3×6×0.5"]],
  ["Flat Washer", null, "M3×6×0.5×", ["M3×6×0.5"]],
  ["Flat Washer", null, "M3×6", []],
  ["Flat Washer", null, "M3×0.5×6", []],
  ["Flat Washer", null, "M3×6×1.5", []],
  ["Flat Washer", null, "M3×6.05", []],
  ["Flat Washer", null, "M4×9×0,8", ["M4×9×0.8"]],
  ["Flat Washer", null, "M4×9×.8", ["M4×9×0.8"]],
  ["Square Nut", null, "M3×", ["M3"]],
  ["Nyloc Nut", null, "M2", []],
  ["Nyloc Nut", null, "M3×12", []],
  ["Dowel Pin", "Stainless Steel", "3 mm x 16 mm", ["3×16 mm"]],
  ["Dowel Pin", "Stainless Steel", "3mm x 16mm", ["3×16mm"]],
  ["Dowel Pin", "Stainless Steel", "3-16", ["3×16"]],
  ["Dowel Pin", "Stainless Steel", "3.16", []],
  ["Dowel Pin", "Stainless Steel", "3 16", ["3×16"]],
  ["Dowel Pin", "Stainless Steel", "316", ["3×16"]],
  ["Dowel Pin", "Stainless Steel", "3,5×16", []],
  ["Dowel Pin", "Stainless Steel", "2,5×12", ["2.5×12"]],
  ["Dowel Pin", "Stainless Steel", "3×16×", ["3×16"]],
  ["Dowel Pin", "Stainless Steel", "3×1.6", []],
  ["Dowel Pin", "Stainless Steel", "3×16×5", []],
  ["Dowel Pin", "Stainless Steel", "16×3", []],
  ["Dowel Pin", "Stainless Steel", "3×16 m6", []],
  ["Dowel Pin", "Stainless Steel", "3x76", []],
  ["Dowel Pin", "Stainless Steel", "7×20", []],
  ["Dowel Pin", "Stainless Steel", "M3×16", []],
  ["Dowel Pin", "Stainless Steel", "3×16,5", ["3×16.5"]],
  ["Dowel Pin", "Stainless Steel", "3x16x", ["3×16"]],
  ["Dowel Pin", "Stainless Steel", "x3x16", ["3×16"]],
  ["Dowel Pin", "Stainless Steel", "3x", []],
  ["Round Magnet", "Neodymium N52", "10 mm x 3 mm", ["10×3 mm"]],
  ["Round Magnet", "Neodymium N52", "10×3,5", ["10×3.5"]],
  ["Round Magnet", "Neodymium N52", "10.3", []],
  ["Round Magnet", "Neodymium N52", "10 3", ["10×3"]],
  ["Round Magnet", "Neodymium N52", "103", ["10×3"]],
  ["Round Magnet", "Neodymium N52", "10×30", []],
  ["Round Magnet", "Neodymium N52", "10x3x", ["10×3"]],
  ["Round Magnet", "Neodymium N52", "3×10", []],
  ["Round Magnet", "Neodymium N52", "10×3×2", []],
  ["Round Magnet", "Neodymium N52", "10×0,5", ["10×0.5"]],
  ["Round Magnet", "Neodymium N52", "60×3", []],
  ["Round Magnet", "Neodymium N52", "1,5×3", []],
  ["Smooth Ball Spring Plunger", null, "3.4", []],
  ["Smooth Ball Spring Plunger", null, "3-4", ["3×4"]],
  ["Smooth Ball Spring Plunger", null, "34", ["3×4"]],
  ["Smooth Ball Spring Plunger", null, "3×4×", ["3×4"]],
  ["Smooth Ball Spring Plunger", null, "6×8", []],
  ["Smooth Ball Spring Plunger", null, "3×5", []],
  ["Smooth Ball Spring Plunger", null, "4×3", []],
  ["Smooth Ball Spring Plunger", null, "3,4", []],
  ["Smooth Ball Spring Plunger", null, "M3×4", []],
  ["BHCS Self Tapping Screw", null, "BT 3×8", ["BT3×8"]],
  ["BHCS Self Tapping Screw", null, "BT3-8", ["BT3×8"]],
  ["BHCS Self Tapping Screw", null, "BT3.8", []],
  ["BHCS Self Tapping Screw", null, "BT 3 x 8", ["BT3×8"]],
  ["BHCS Self Tapping Screw", null, "BT2,5×6", ["BT2.5×6"]],
  ["BHCS Self Tapping Screw", null, "BT3×30", []],
  ["BHCS Self Tapping Screw", null, "BT4×10", []],
  ["BHCS Self Tapping Screw", null, "BT3 x 8 x", ["BT3×8"]],
  ["BHCS Self Tapping Screw", null, "BT3", []],
  ["BHCS Self Tapping Screw", null, "3×8", []],
  ["BHCS Self Tapping Screw", null, "BT38", []],
  ["BHCS Self Tapping Screw", null, "BT3×8,5", ["BT3×8.5"]],
  ["Socket Head Cap Screw", null, "M8×1×30", []],
  ["Heat-Insert Nut", "Brass", "M2.5×6", []],
  ["Heat-Insert Nut", "Brass", "M3.5×10", []],
  ["Heat-Insert Nut", "Brass", "M3×0.5×8", []],
  ["Dowel Pin", "Stainless Steel", "10×3", []],
  ["Round Magnet", "Neodymium N52", "3×6 mm", []],
  ["BHCS Self Tapping Screw", null, "3×6 mm", []],
  ["Socket Head Cap Screw", null, "M3×5×4", []],
  ["Heat-Insert Nut", "Brass", "M2 4.3 2", ["M2×4.3×2"]],
  ["Heat-Insert Nut", "Brass", "M2×4.32", []],
  ["Heat-Insert Nut", "Brass", "M2×43.2", []],
  ["Heat-Insert Nut", "Brass", "M2 x 4 x 3,2", ["M2×4×3.2"]],
  ["Heat-Insert Nut", "Brass", "M2x4x3.2x", ["M2×4×3.2"]],
  ["Heat-Insert Nut", "Brass", "M2×4×3·2", []],
];

/** Rows added after review: each must hold. */
const ADDED_ROWS: Row[] = [
  // Added after review: each must hold (findings E1 to E4, E8, O1, O5, O7).
  ["Heat-Insert Nut", "Brass", "M2,5×4", []],
  ["Heat-Insert Nut", "Brass", "M3×4,6", []],
  ["Heat-Insert Nut", "Brass", "M3×5,4", []],
  ["Socket Head Cap Screw", null, "M3 12.9", []],
  ["Socket Head Cap Screw", null, "M4 10.9", []],
  ["Socket Head Cap Screw", null, "M5 8.8", []],
  ["Socket Head Cap Screw", null, "M3-12.9", []],
  ["Countersunk Screw", null, "M5 10.9", []],
  ["Socket Head Cap Screw", null, "M3×8,5", ["M3×8.5"]],
  ["Heat-Insert Nut", "Brass", "M3×4.6", []],
  ["Heat-Insert Nut", "Brass", "M6×8.4", []],
  ["Heat-Insert Nut", "Brass", "M2×3.5", []],
  ["Heat-Insert Nut", "Brass", "M3×5.7", []],
  ["Heat-Insert Nut", "Brass", "M5×9.5", []],
  ["Heat-Insert Nut", "Brass", "M4×6.4", []],
  ["Heat-Insert Nut", "Brass", "M10×12.5", []],
  ["Round Magnet", "Neodymium N52", "12.5", []],
  ["Round Magnet", "Neodymium N52", "12.5.3", ["12×5.3", "12.5×3"]],
  ["Dowel Pin", "Stainless Steel", "2.5.12", ["2×5.12", "2.5×12"]],
  ["Round Magnet", "Neodymium N52", "1005", []],
  ["Round Magnet", "Neodymium N52", "202", ["20×2"]],
  ["Round Magnet", "Neodymium N52", "2 02", []],
  ["Dowel Pin", "Stainless Steel", "305", []],
  ["Socket Head Cap Screw", null, "M10-1.5-30", ["M10×1.5×30"]],
  ["Socket Head Cap Screw", null, "M5 0.8 20", ["M5×0.8×20"]],
  ["Socket Head Cap Screw", null, "M3 0.5 12", ["M3×0.5×12"]],
  ["Socket Head Cap Screw", null, "M3-0.5-12", ["M3×0.5×12"]],
  ["Heat-Insert Nut", "Brass", "M2.5×4.3.2", ["M2.5×4×3.2", "M2.5×4.3×2"]],
  ["Heat-Insert Nut", "Brass", "M2.5×4.5", []],
];
const ROWS: Row[] = [...MAP_ROWS, ...ADDED_ROWS];

const part = (name: string, material: string | null, spec: string) => ({
  name,
  material,
  spec,
  kind: "part",
});

const answer = (row: Row) =>
  suggestSpecs(part(row[0], row[1], row[2])).map((s) => s.spec);

/** Every `thread × one decimal` of the correct-but-incomplete study. */
const THREADS = ["M2", "M2.5", "M3", "M4", "M5", "M6", "M8", "M10"];
const decimals = (): string[] => {
  const out: string[] = [];
  for (let whole = 1; whole <= 30; whole++) {
    for (let tenth = 1; tenth <= 9; tenth++) out.push(`${whole}.${tenth}`);
  }
  return out;
};

/** Every input of both golden corpora, with the kind it was made for. */
function* corpora(): Generator<PartInput> {
  for (const kind of GOLDEN_KINDS) {
    for (const name of GOLDEN_NAMES) {
      for (const spec of GOLDEN_SPECS) {
        for (const material of GOLDEN_MATERIALS) {
          yield { name, spec, material, kind };
        }
      }
    }
  }
  for (const names of [NEW_KINDS_NAMES, LOCKNUT_TAPPING_NAMES]) {
    for (const kind of NEW_KINDS_KINDS) {
      for (const name of names) {
        for (const spec of NEW_KINDS_SPECS) {
          for (const material of NEW_KINDS_MATERIALS) {
            yield { name, spec, material, kind };
          }
        }
      }
    }
  }
}

describe("suggestSpecs: the fixture", () => {
  it("has the 144 rows of the map and the 29 added after review", () => {
    expect(MAP_ROWS).toHaveLength(144);
    expect(ADDED_ROWS).toHaveLength(29);
  });

  it("every row is a spec Bindex draws nothing for", () => {
    const drawn = ROWS.filter((row) =>
      partDrawing({
        ...part(row[0], row[1], row[2]),
        spec: specAsStored(row[2]),
      }),
    ).map((row) => row.slice(0, 3).join(" | "));
    expect(drawn).toEqual([]);
  });

  it.each(ROWS)("%s, %s, %s", (...row) => {
    expect(answer(row)).toEqual(row[3]);
  });

  it("the map's 144 rows: 60 get one suggestion, 1 gets two (the owner's) and 83 get none", () => {
    const counts = [0, 0, 0];
    for (const row of MAP_ROWS) counts[answer(row).length] += 1;
    expect(counts).toEqual([83, 60, 1]);
  });

  it("the owner's own text: Heat-Insert Nut, M2×4.3.2 offers M2×4×3.2 (4 across, 3.2 long) and M2×4.3×2", () => {
    const found = suggestSpecs(part("Heat-Insert Nut", "Brass", "M2×4.3.2"));
    expect(found.map((s) => s.spec)).toEqual(["M2×4×3.2", "M2×4.3×2"]);
    expect(found[0]?.drawing).toEqual({
      type: "insert",
      thread: "M2",
      length: 3,
      outerDiameter: 4,
      material: "brass",
    });
    expect(found[1]?.drawing).toEqual({
      type: "insert",
      thread: "M2",
      length: 2,
      outerDiameter: 4.3,
      material: "brass",
    });
  });

  it("each suggestion's drawing is what Bindex draws for the suggested spec", () => {
    for (const row of ROWS) {
      for (const s of suggestSpecs(part(row[0], row[1], row[2]))) {
        expect(
          partDrawing({ ...part(row[0], row[1], row[2]), spec: s.spec }),
        ).toEqual(s.drawing);
      }
    }
  });
});

describe("suggestSpecs: when it says nothing", () => {
  it("for a tool, a blank name, a blank spec and a spec that draws", () => {
    expect(
      suggestSpecs({
        ...part("Heat-Insert Nut", "Brass", "M2×4.3.2"),
        kind: "tool",
      }),
    ).toEqual([]);
    expect(suggestSpecs(part("", "Brass", "M2×4.3.2"))).toEqual([]);
    expect(suggestSpecs(part("   ", "Brass", "M2×4.3.2"))).toEqual([]);
    expect(suggestSpecs({ name: null, spec: "M2×4.3.2" })).toEqual([]);
    expect(suggestSpecs(part("Heat-Insert Nut", "Brass", ""))).toEqual([]);
    expect(suggestSpecs(part("Heat-Insert Nut", "Brass", "  "))).toEqual([]);
    expect(suggestSpecs({ name: "Heat-Insert Nut" })).toEqual([]);
    expect(suggestSpecs(part("Heat-set insert", "Brass", "M3×5×4"))).toEqual(
      [],
    );
    expect(
      suggestSpecs(part("Round Magnet", "Neodymium N52", "10×.5")),
    ).toEqual([]);
  });

  it("three readings give nothing", () => {
    expect(
      suggestSpecs(part("Heat-Insert Nut", "Brass", "M4×4.812.5")),
    ).toEqual([]);
  });

  it("two readings are kept in order", () => {
    expect(
      suggestSpecs(part("Heat-Insert Nut", "Brass", "M6×8.4.10")).map(
        (s) => s.spec,
      ),
    ).toEqual(["M6×8×4.10", "M6×8.4×10"]);
  });

  it("a run that starts inside the thread is never split", () => {
    expect(suggestSpecs(part("Heat-Insert Nut", "Brass", "M2.5.4×3"))).toEqual(
      [],
    );
  });

  it("a spec as stored is what is read: the text is cleaned and formatted first", () => {
    expect(
      suggestSpecs(part("Heat-Insert Nut", "Brass", "  m2 x 4.3.2 ")).map(
        (s) => s.spec,
      ),
    ).toEqual(["M2×4×3.2", "M2×4.3×2"]);
  });
});

describe("suggestSpecs: the repair of each suggestion", () => {
  const repairs: [string, string | null, string, SpecRepair][] = [
    ["Heat-Insert Nut", "Brass", "M2×4.3.2", "sign-for-point"],
    ["Heat-Insert Nut", "Brass", "M3 5 4", "sign-for-separators"],
    ["Socket Head Cap Screw", null, "M10-1.5-30", "sign-for-separators"],
    ["Heat-Insert Nut", "Brass", "M3×5 4", "sign-for-separator"],
    ["Heat-Insert Nut", "Brass", "M2×4×3,2", "point-for-comma"],
    ["Heat-Insert Nut", "Brass", "M3×5×4×", "drop-sign"],
    ["Dowel Pin", "Stainless Steel", "3 mm x 16 mm", "drop-unit"],
    ["Socket Head Cap Screw", null, "M 3×12", "join-thread"],
    ["Flat Washer", null, "M3×6×.5", "zero-before-point"],
    ["Heat-Insert Nut", "Brass", "M3×54", "missing-sign"],
    ["Round Magnet", "Neodymium N52", "202", "missing-sign"],
  ];
  it.each(repairs)("%s, %s, %s", (name, material, spec, repair) => {
    const found = suggestSpecs(part(name, material, spec));
    expect(found.length).toBeGreaterThan(0);
    for (const s of found) expect(s.repair).toBe(repair);
  });
});

describe("suggestSpecs: correct but incomplete sizes offer nothing", () => {
  const names: [string, string | null][] = [
    ["Heat-Insert Nut", "Brass"],
    ["Flat Washer", null],
    ["Hex Nut", null],
  ];
  it.each(
    names,
  )("every thread × one decimal on %s, written with ×, x and a space", (name, material) => {
    const found: string[] = [];
    for (const thread of THREADS) {
      for (const d of decimals()) {
        for (const text of [
          `${thread}×${d}`,
          `${thread}x${d}`,
          `${thread} ${d}`,
        ]) {
          const input = part(name, material, text);
          if (partDrawing({ ...input, spec: specAsStored(text) })) continue;
          if (suggestSpecs(input).length > 0) found.push(text);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it("the same on Socket Head Cap Screw where it does not already draw (grades apart)", () => {
    const found: string[] = [];
    for (const thread of THREADS) {
      for (const d of decimals()) {
        for (const text of [
          `${thread}×${d}`,
          `${thread}x${d}`,
          `${thread} ${d}`,
        ]) {
          const input = part("Socket Head Cap Screw", null, text);
          if (partDrawing({ ...input, spec: specAsStored(text) })) continue;
          if (suggestSpecs(input).length > 0) found.push(text);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it.each([
    ["Dowel Pin", "Stainless Steel"],
    ["Round Magnet", "Neodymium N52"],
    ["Smooth Ball Spring Plunger", null],
  ] as [
    string,
    string | null,
  ][])("every single decimal from 1.1 to 30.9 on %s", (name, material) => {
    const found: string[] = [];
    for (const d of decimals()) {
      const input = part(name, material, d);
      if (partDrawing({ ...input, spec: d })) continue;
      if (suggestSpecs(input).length > 0) found.push(d);
    }
    expect(found).toEqual([]);
  });

  it.each([
    "Socket Head Cap Screw",
    "Button Head Cap Screw",
    "Countersunk Screw",
  ])("every strength grade after each thread with a space, -, _ or ~ on %s", (name) => {
    const found: string[] = [];
    for (const thread of THREADS) {
      for (const grade of [
        "4.6",
        "4.8",
        "5.6",
        "5.8",
        "6.8",
        "8.8",
        "9.8",
        "10.9",
        "12.9",
      ]) {
        for (const sep of [" ", "-", "_", "~"]) {
          const input = part(name, null, `${thread}${sep}${grade}`);
          if (suggestSpecs(input).length > 0) found.push(input.spec);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it("a decimal comma is offered only its point reading, when that draws", () => {
    expect(suggestSpecs(part("Heat-Insert Nut", "Brass", "M3×4,6"))).toEqual(
      [],
    );
    expect(
      suggestSpecs(part("Socket Head Cap Screw", null, "M3×8,5")).map(
        (s) => s.spec,
      ),
    ).toEqual(["M3×8.5"]);
  });
});

describe("suggestSpecs: what an offer keeps", () => {
  const digits = (text: string) => text.replace(/\D/g, "");

  it("every offer over the fixture keeps the digits (a 0 before a point apart) and has no leading 0", () => {
    let offers = 0;
    for (const row of ROWS) {
      const input = part(row[0], row[1], row[2]);
      const f = specAsStored(row[2]);
      for (const s of suggestSpecs(input)) {
        offers += 1;
        const kept = digits(s.spec) === digits(f);
        const oneZeroAdded =
          s.repair === "zero-before-point" &&
          digits(s.spec).length === digits(f).length + 1 &&
          digits(s.spec).replace("0", "") === digits(f).replace("0", "");
        expect(kept || oneZeroAdded, `${row[2]} -> ${s.spec}`).toBe(true);
        expect(/(?<![\d.])0\d/.test(s.spec), s.spec).toBe(false);
      }
    }
    expect(offers).toBeGreaterThan(60);
  });

  it("a number with a leading 0 is never offered, while 0.5 is", () => {
    expect(suggestSpecs(part("Flat Washer", null, "M3×6×05"))).toEqual([]);
    expect(
      suggestSpecs(part("Flat Washer", null, "M3×6×.5")).map((s) => s.spec),
    ).toEqual(["M3×6×0.5"]);
  });
});

describe("suggestSpecs: both golden corpora", () => {
  it("of the 39,776 inputs Bindex draws nothing for (18,304 and 21,472), none gets a suggestion", () => {
    let none = 0;
    let offered = 0;
    let first = 0;
    for (const input of corpora()) {
      if (partDrawing(input)) continue;
      none += 1;
      if (none <= 18304) first += 1;
      if (suggestSpecs(input).length > 0) offered += 1;
    }
    expect(offered).toBe(0);
    expect(none).toBe(39776);
    expect(first).toBe(18304);
  }, 120_000);
});

describe("noPictureReason", () => {
  type Case = [
    label: string,
    input: PartInput,
    expected: ReturnType<typeof noPictureReason>,
  ];
  const cases: Case[] = [
    [
      "Heat-Insert Nut M2×4.3.2",
      part("Heat-Insert Nut", "Brass", "M2×4.3.2"),
      { reason: "spec", type: "insert" },
    ],
    [
      "Heat-Insert Nut M3×5.7 Brass",
      part("Heat-Insert Nut", "Brass", "M3×5.7"),
      { reason: "spec", type: "insert" },
    ],
    [
      "Heat-Insert Nut, no spec",
      part("Heat-Insert Nut", "Brass", ""),
      { reason: "no-spec", type: "insert" },
    ],
    [
      "Socket Head Cap Screw, no spec",
      part("Socket Head Cap Screw", null, ""),
      { reason: "no-spec", type: "shcs" },
    ],
    [
      "Dowel Pin 3×16, no material",
      part("Dowel Pin", null, "3×16"),
      { reason: "material", metal: "Steel", type: "dowel" },
    ],
    [
      "Round Magnet 10×3, no material",
      part("Round Magnet", null, "10×3"),
      { reason: "material", metal: "Neodymium", type: "magnet" },
    ],
    [
      "Hex Nut M3 Nylon",
      part("Hex Nut", "Nylon", "M3"),
      { reason: "material", metal: null, type: "nut" },
    ],
    [
      "Self Tapping Screw BT3×8 Brass",
      part("Self Tapping Screw", "Brass", "BT3×8"),
      { reason: "material", metal: null, type: "btbhcs" },
    ],
    ["Wing Nut M4", part("Wing Nut", null, "M4"), { reason: "name" }],
    ["Spring Washer M3", part("Spring Washer", null, "M3"), { reason: "name" }],
    ["Coupling nut M4", part("Coupling nut", null, "M4"), { reason: "name" }],
    [
      "Coupling nut M3 Steel",
      part("Coupling nut", "Steel", "M3"),
      { reason: "name" },
    ],
    [
      "Ball bearing 608-2RS",
      part("Ball bearing", null, "608-2RS"),
      { reason: "name" },
    ],
    [
      "Flat Washer M3×8",
      part("Flat Washer", null, "M3×8"),
      { reason: "spec", type: "washer" },
    ],
    [
      "Hex Nut M12",
      part("Hex Nut", null, "M12"),
      { reason: "spec", type: "nut" },
    ],
    [
      "Socket Head Cap Screw M3×12 A2",
      part("Socket Head Cap Screw", null, "M3×12 A2"),
      { reason: "spec", type: "shcs" },
    ],
    [
      "Smooth Ball Spring Plunger 6×8",
      part("Smooth Ball Spring Plunger", null, "6×8"),
      { reason: "spec", type: "plunger" },
    ],
  ];
  it.each(cases)("%s", (_label, input, expected) => {
    expect(noPictureReason(input)).toEqual(expected);
  });

  it("is null for a tool, a blank name and a part Bindex draws", () => {
    expect(
      noPictureReason({
        ...part("Heat-Insert Nut", "Brass", "M2×4.3.2"),
        kind: "tool",
      }),
    ).toBeNull();
    expect(noPictureReason(part("", "Brass", "M2×4.3.2"))).toBeNull();
    expect(
      noPictureReason(part("Heat-Insert Nut", "Brass", "M2×4×3.2")),
    ).toBeNull();
  });

  it("reads the spec as it will be stored", () => {
    expect(
      noPictureReason(part("Heat-Insert Nut", "Brass", " m2 x 4 x 3.2 ")),
    ).toBeNull();
  });
});

describe("the thread is never touched, wherever it stands in the spec", () => {
  const screw = (spec: string): PartInput => ({
    name: "Socket Head Cap Screw",
    spec,
    material: null,
    kind: "part",
  });
  // A thread after a junk prefix is still a thread: the missing-sign repair
  // does not cut "M38" into "M3×8" (it did, because only a thread at the very
  // start of the spec was recognised).
  const cases: [string, string[]][] = [
    ["(M38)", []],
    ["#M38", []],
    ["Ø M38", []],
    [";m635", []],
    ["M38", []],
    ["x M38", []],
    ["(BT38)", []],
  ];
  it.each(cases)("%s", (spec, expected) => {
    expect(suggestSpecs(screw(spec)).map((s) => s.spec)).toEqual(expected);
  });

  it("still repairs a number that is not part of a thread, after one", () => {
    const heat = suggestSpecs({
      name: "Heat-Insert Nut",
      spec: "M3×54",
      material: "Brass",
      kind: "part",
    });
    expect(heat.map((s) => s.spec)).toEqual(["M3×5×4"]);
  });
});
