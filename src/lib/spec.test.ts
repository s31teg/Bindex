import { describe, expect, it } from "vitest";
import { SPEC_EXAMPLES } from "../../test/fixtures/spec-examples";
import {
  cleanLine,
  collapseText,
  foldText,
  formatSpec,
  looseSpecKey,
  normaliseSpec,
  parseThreadSize,
  specAsStored,
  threadSize,
} from "./spec";

describe("normaliseSpec", () => {
  it("canonicalises the documented example", () => {
    expect(normaliseSpec("M3 × 5 x 4")).toBe("m3x5x4");
  });

  it("treats ×, x, X and * as one sign and ignores spaces", () => {
    const key = normaliseSpec("M3x5x4");
    for (const variant of ["M3 × 5 × 4", "m3*5*4", "M3 X 5 X 4", " M3x5x4 "]) {
      expect(normaliseSpec(variant)).toBe(key);
    }
  });

  it("removes every kind of listed whitespace", () => {
    expect(normaliseSpec("a b\tc\nd\re\ff\vg h i j")).toBe("abcdefghij");
  });

  it("keeps other characters", () => {
    expect(normaliseSpec("Ø6 × 2.5 mm")).toBe("Ø6x2.5mm");
  });

  it("lower-cases ASCII letters only, so it cannot depend on a locale", () => {
    expect(normaliseSpec("Ø6 × 20 MM")).toBe("Ø6x20mm");
    expect(normaliseSpec("ÄÖÜ")).toBe("ÄÖÜ");
    expect(normaliseSpec("İ")).toBe("İ");
  });

  it("passes null and undefined through as null", () => {
    expect(normaliseSpec(null)).toBeNull();
    expect(normaliseSpec(undefined)).toBeNull();
    expect(normaliseSpec("")).toBe("");
  });
});

describe("formatSpec", () => {
  it("shows a true multiplication sign with no spaces", () => {
    expect(formatSpec("M3 x 5 x 4")).toBe("M3×5×4");
    expect(formatSpec("M3 × 5 × 4")).toBe("M3×5×4");
    expect(formatSpec("M3*5*4")).toBe("M3×5×4");
    expect(formatSpec("M3X5X4")).toBe("M3×5×4");
    expect(formatSpec("  3.5 x 20 mm ")).toBe("3.5×20 mm");
  });

  it("leaves a letter x inside words alone", () => {
    expect(formatSpec("Torx T10")).toBe("Torx T10");
    expect(formatSpec("Hex 2.5")).toBe("Hex 2.5");
    expect(formatSpec("M3 x 5 Torx")).toBe("M3×5 Torx");
  });

  it("is idempotent", () => {
    expect(formatSpec(formatSpec("M3 x 5 x 4"))).toBe("M3×5×4");
    expect(formatSpec(formatSpec("m3 x 5 x 4"))).toBe("M3×5×4");
  });

  it.each([
    ["m3 x 5 x 4", "M3×5×4"],
    ["m3x5x4", "M3×5×4"],
    ["m12 x 1.5", "M12×1.5"],
    ["  m4 × 10 ", "M4×10"],
    ["3 × m3", "3×M3"],
    ["m3 screw", "M3 screw"],
    ["M3×5×4", "M3×5×4"],
  ])("capitalises a metric thread: %s is %s", (typed, shown) => {
    expect(formatSpec(typed)).toBe(shown);
  });

  it.each([
    ["mm", "mm"],
    ["ml", "ml"],
    ["m", "m"],
    ["6×3 mm", "6×3 mm"],
    ["6 x 3 mm", "6×3 mm"],
    ["5 m 3", "5 m 3"],
    ["12m3", "12m3"],
    ["m x", "m x"],
    ["6.5mm", "6.5mm"],
    ["metric 3", "metric 3"],
    ["mount3", "mount3"],
  ])("leaves what is not a thread alone: %s", (typed, shown) => {
    expect(formatSpec(typed)).toBe(shown);
  });

  it("does not change the comparison key", () => {
    expect(normaliseSpec(formatSpec("m3 x 5 x 4"))).toBe(
      normaliseSpec("m3 x 5 x 4"),
    );
  });

  it("formats to the same key as the original", () => {
    for (const example of SPEC_EXAMPLES) {
      expect(normaliseSpec(formatSpec(example))).toBe(normaliseSpec(example));
    }
  });
});

describe("looseSpecKey", () => {
  it("ignores space, hyphen and slash", () => {
    expect(looseSpecKey("608 2RS")).toBe("6082rs");
    expect(looseSpecKey("608-2rs")).toBe("6082rs");
    expect(looseSpecKey("608/2RS")).toBe("6082rs");
    expect(looseSpecKey("M3 x 5")).toBe("m3x5");
  });
});

/** The size rule of the Inventory size filter: every example of design-spec amendment 29. */
export const THREAD_EXAMPLES: readonly (readonly [
  string | null,
  string | null,
])[] = [
  ["M3", "M3"],
  ["M3×8", "M3"],
  ["M3×5×4", "M3"],
  ["m2.5 x 10", "M2.5"],
  ["M2.50×6", "M2.5"],
  ["M3.0", "M3"],
  ["M 4", "M4"],
  ["M8 washer", "M8"],
  ["M3-0.5", "M3"],
  ["M30", "M30"],
  ["M10×30", "M10"],
  ["M300", null],
  ["M3.", null],
  ["M", null],
  ["M0", null],
  ["mm5", null],
  ["10mm × 33m", null],
  ["608-2RS", null],
  ["NEMA 17", null],
  ["GT2 6mm", null],
  ["#6-32", null],
  ["1/4-20", null],
  [null, null],
];

describe("threadSize", () => {
  it.each(THREAD_EXAMPLES)("%j is %j", (spec, size) => {
    expect(threadSize(spec)).toBe(size);
  });

  it("is never M3 for M30, and ignores an empty spec", () => {
    expect(threadSize("M30")).not.toBe("M3");
    expect(threadSize("")).toBeNull();
    expect(threadSize(undefined)).toBeNull();
  });
});

describe("parseThreadSize", () => {
  it("reads a size from the address in any of its forms", () => {
    for (const value of ["M3", "m3", "3", " M3 "]) {
      expect(parseThreadSize(value)).toBe("M3");
    }
    expect(parseThreadSize("M2.50")).toBe("M2.5");
    expect(parseThreadSize("M30")).toBe("M30");
  });

  it("ignores anything that is not a size", () => {
    for (const value of ["M3x8", "M300", "608", "", "M0", "M3.", "bogus"]) {
      expect(parseThreadSize(value)).toBeNull();
    }
    expect(parseThreadSize(null)).toBeNull();
    expect(parseThreadSize(undefined)).toBeNull();
  });
});

describe("foldText", () => {
  it("is the one rule for the same name or material: case, trimming, whitespace runs, absent equals empty", () => {
    const same = [
      "Black oxide",
      "black  oxide",
      " BLACK\toxide ",
      "Black\n \t oxide",
      "Black\u00a0oxide",
    ];
    for (const text of same) expect(foldText(text)).toBe("black oxide");
    expect(foldText(null)).toBe("");
    expect(foldText(undefined)).toBe("");
    expect(foldText("  \t ")).toBe("");
    expect(foldText("Blackoxide")).not.toBe(foldText("Black oxide"));
  });
});

describe("collapseText", () => {
  it("keeps the case, makes whitespace runs one space, and gives null for nothing", () => {
    expect(collapseText(" Black \t  oxide ")).toBe("Black oxide");
    expect(collapseText("Brass")).toBe("Brass");
    expect(collapseText("   ")).toBeNull();
    expect(collapseText(null)).toBeNull();
  });
});

describe("cleanLine", () => {
  it("turns a tab and a newline into spaces and collapses runs", () => {
    expect(cleanLine("M3\tx\n8")).toBe("M3 x 8");
    expect(cleanLine("a   b \t\n c")).toBe("a b c");
  });

  it("removes a zero-width space and a right-to-left override", () => {
    expect(cleanLine("M3\u200B×8")).toBe("M3×8");
    expect(cleanLine("M3\u202E×8")).toBe("M3×8");
  });

  it("trims the ends", () => {
    expect(cleanLine("  M3  ")).toBe("M3");
  });
});

describe("specAsStored", () => {
  it("is the spec as the items service stores it", () => {
    expect(specAsStored("m2 x 4 x 3.2")).toBe("M2×4×3.2");
    expect(specAsStored("M3 x8")).toBe("M3×8");
    expect(specAsStored("M2×4.3.2")).toBe("M2×4.3.2");
    expect(specAsStored(" M3\u200B×8 ")).toBe("M3×8");
    expect(specAsStored("")).toBe("");
  });
});
