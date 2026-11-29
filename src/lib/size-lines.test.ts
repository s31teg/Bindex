import { describe, expect, it } from "vitest";
import {
  besidePx,
  CELL_MIN_INNER_PX,
  cutLine,
  cutVariants,
  fillLines,
  SIZE_CHAR_PX,
  SIZE_CHAR_PX_SMALL,
  SIZE_STEPS_PX,
  type SizeRole,
  sizeAt,
  sizeCut,
  sizeLayouts,
  sizeLevels,
  sizeParts,
  sizeStepPx,
} from "./size-lines";

const texts = (size: string) => sizeParts(size).map((p) => p.text);

describe("sizeParts", () => {
  it("breaks before a ×, which starts the next part", () => {
    expect(texts("M2×3.5×4")).toEqual(["M2", "×3.5", "×4"]);
    expect(texts("M3×8")).toEqual(["M3", "×8"]);
  });

  it("breaks at a space, which is dropped when the line breaks there", () => {
    expect(sizeParts("0.75 mm²")).toEqual([
      { text: "0.75", join: "" },
      { text: "mm²", join: " " },
    ]);
    expect(texts("2×1 mm²")).toEqual(["2", "×1", "mm²"]);
  });

  it("breaks after a hyphen that has a character on both sides, keeping the hyphen", () => {
    expect(texts("221-413")).toEqual(["221-", "413"]);
    expect(texts("1/4-20×1")).toEqual(["1/4-", "20", "×1"]);
  });

  it("does not break after a hyphen at the start or the end, or before a space", () => {
    expect(texts("-5")).toEqual(["-5"]);
    expect(texts("M3-")).toEqual(["M3-"]);
  });

  it("never breaks inside a number", () => {
    expect(texts("M10")).toEqual(["M10"]);
    expect(texts("M2.5×12")).toEqual(["M2.5", "×12"]);
    expect(texts("M3×5.7×10.5")).toEqual(["M3", "×5.7", "×10.5"]);
    expect(texts("1N4007")).toEqual(["1N4007"]);
  });
});

describe("fillLines", () => {
  it("fills each line with as many whole parts as fit", () => {
    expect(fillLines("M2×3.5×4", 8)).toEqual(["M2×3.5×4"]);
    expect(fillLines("M2×3.5×4", 6)).toEqual(["M2×3.5", "×4"]);
    expect(fillLines("M2×3.5×4", 4)).toEqual(["M2", "×3.5", "×4"]);
    expect(fillLines("1/4-20×1", 6)).toEqual(["1/4-20", "×1"]);
    expect(fillLines("1/4-20×1", 4)).toEqual(["1/4-", "20×1"]);
    expect(fillLines("0.75 mm²", 8)).toEqual(["0.75 mm²"]);
    expect(fillLines("0.75 mm²", 6)).toEqual(["0.75", "mm²"]);
  });

  it("is null when a part is longer than a line", () => {
    expect(fillLines("M2×3.5×4", 3)).toBeNull();
    expect(fillLines("1N4007", 5)).toBeNull();
  });
});

describe("sizeLayouts", () => {
  it("lists the distinct fillings, widest first, each narrower than the one before", () => {
    expect(sizeLayouts("M2×3.5×4")).toEqual([
      { lines: ["M2×3.5×4"], chars: 8 },
      { lines: ["M2×3.5", "×4"], chars: 6 },
      { lines: ["M2", "×3.5", "×4"], chars: 4 },
    ]);
    expect(sizeLayouts("1/4-20×1").map((l) => l.lines)).toEqual([
      ["1/4-20×1"],
      ["1/4-20", "×1"],
      ["1/4-", "20×1"],
    ]);
  });

  it("gives a one-part size one layout", () => {
    expect(sizeLayouts("M3")).toEqual([{ lines: ["M3"], chars: 2 }]);
    expect(sizeLayouts("1N4007")).toEqual([{ lines: ["1N4007"], chars: 6 }]);
  });

  it("has no layout of more than three lines", () => {
    for (const size of ["M2×3.5×4", "M3×5.7×10.55 mm", "SN74HC595N"]) {
      for (const layout of sizeLayouts(size)) {
        expect(layout.lines.length).toBeLessThanOrEqual(3);
      }
    }
  });
});

describe("the steps", () => {
  it("are every 7.2·n and 6·n above 36 px, up to 180, rounded to 0.1", () => {
    expect(SIZE_STEPS_PX).toHaveLength(40);
    expect(SIZE_STEPS_PX.slice(0, 6)).toEqual([42, 43.2, 48, 50.4, 54, 57.6]);
    expect(SIZE_STEPS_PX).toContain(79.2);
    expect(SIZE_STEPS_PX.every((px) => px > CELL_MIN_INNER_PX)).toBe(true);
    expect(SIZE_STEPS_PX).toEqual([...SIZE_STEPS_PX].sort((a, b) => a - b));
  });

  it("one character is 0.6 em", () => {
    expect(SIZE_CHAR_PX).toBe(7.2);
    expect(SIZE_CHAR_PX_SMALL).toBe(6);
  });

  it("sizeStepPx: 0 where every cell holds it, else the next step, else null", () => {
    expect(sizeStepPx(36)).toBe(0);
    expect(sizeStepPx(5 * SIZE_CHAR_PX)).toBe(0);
    expect(sizeStepPx(6 * SIZE_CHAR_PX)).toBe(43.2);
    expect(sizeStepPx(7 * SIZE_CHAR_PX)).toBe(50.4);
    expect(sizeStepPx(7 * SIZE_CHAR_PX_SMALL)).toBe(42);
    expect(sizeStepPx(1000)).toBeNull();
  });

  it("besidePx: 2 px before a '+n' at 12 px, none at 10 px", () => {
    expect(besidePx("", "code")).toBe(0);
    expect(besidePx("+1", "code")).toBeCloseTo(16.4);
    expect(besidePx("+1", "stack")).toBeCloseTo(16.4);
    expect(besidePx("+1", "small")).toBe(12);
  });
});

/** One row of the designer's table of examples: what a cell of this inner width shows. */
type Row = {
  size: string;
  cell: string;
  inner: number;
  beside?: string;
  lines: string[];
  role: SizeRole;
  cut?: boolean;
};

const rows: Row[] = [
  {
    size: "M2×3.5×4",
    cell: "390 px, 6 columns, in stock (the owner's B1)",
    inner: 42.33,
    lines: ["M2", "×3.5", "×4"],
    role: "stack",
  },
  {
    size: "M2×3.5×4",
    cell: "390 px, 6 columns, low",
    inner: 42.33,
    lines: ["M2", "×3.5", "×4"],
    role: "stack",
  },
  {
    size: "M2×3.5×4",
    cell: "390 px, 6 columns, out",
    inner: 42.33,
    lines: ["M2", "×3.5", "×4"],
    role: "stack",
  },
  {
    size: "M2×3.5×4",
    cell: "390 px, 6 columns, low and selected",
    inner: 42.33,
    lines: ["M2", "×3.5", "×4"],
    role: "stack",
  },
  {
    size: "M2×3.5×4",
    cell: "375 px, 6 columns",
    inner: 39.83,
    lines: ["M2", "×3.5", "×4"],
    role: "stack",
  },
  {
    size: "M2×3.5×4",
    cell: "430 px, 6 columns, low",
    inner: 49,
    lines: ["M2×3.5", "×4"],
    role: "code",
  },
  {
    size: "M2×3.5×4",
    cell: "390 px, 4 columns",
    inner: 68.5,
    lines: ["M2×3.5×4"],
    role: "code",
  },
  {
    size: "M2×3.5×4",
    cell: "1440 px, 6 columns",
    inner: 52,
    lines: ["M2×3.5", "×4"],
    role: "code",
  },
  {
    size: "M2×3.5×4",
    cell: "390 px, merged 2×2",
    inner: 94,
    lines: ["M2×3.5×4"],
    role: "code",
  },
  {
    size: "M2×3.5×4",
    cell: "390 px, merged 1 column × 2 rows",
    inner: 42.33,
    lines: ["M2", "×3.5", "×4"],
    role: "stack",
  },
  {
    size: "M3×5.7×10.5",
    cell: "44 px cell, out",
    inner: 36,
    lines: ["M3", "×5.7", "×10.5"],
    role: "stack",
  },
  {
    size: "M3×5.7×10.5",
    cell: "430 px, 6 columns",
    inner: 49,
    lines: ["M3×5.7", "×10.5"],
    role: "code",
  },
  {
    size: "M3×5.7×10.5",
    cell: "390 px, 4 columns",
    inner: 68.5,
    lines: ["M3×5.7", "×10.5"],
    role: "code",
  },
  {
    size: "M3×5×4",
    cell: "390 px, 6 columns",
    inner: 42.33,
    lines: ["M3×5", "×4"],
    role: "code",
  },
  {
    size: "M3×5×4",
    cell: "430 px, 6 columns",
    inner: 49,
    lines: ["M3×5×4"],
    role: "code",
  },
  { size: "M3", cell: "44 px cell", inner: 36, lines: ["M3"], role: "code" },
  {
    size: "M3×10",
    cell: "44 px cell",
    inner: 36,
    lines: ["M3×10"],
    role: "code",
  },
  {
    size: "M3×8",
    cell: "320 px, 5 columns",
    inner: 38.8,
    lines: ["M3×8"],
    role: "code",
  },
  {
    size: "M2.5×12",
    cell: "44 px cell, low",
    inner: 36,
    lines: ["M2.5", "×12"],
    role: "code",
  },
  {
    size: "M2.5×12",
    cell: "390 px, 5 columns",
    inner: 52.8,
    lines: ["M2.5×12"],
    role: "code",
  },
  {
    size: "M10×100",
    cell: "375 px, 5 columns, out",
    inner: 49.8,
    lines: ["M10", "×100"],
    role: "code",
  },
  {
    size: "M10×100",
    cell: "390 px, 4 columns",
    inner: 68.5,
    lines: ["M10×100"],
    role: "code",
  },
  {
    size: "0.75 mm²",
    cell: "390 px, 6 columns, low",
    inner: 42.33,
    lines: ["0.75", "mm²"],
    role: "code",
  },
  {
    size: "0.75 mm²",
    cell: "390 px, 4 columns",
    inner: 68.5,
    lines: ["0.75 mm²"],
    role: "code",
  },
  {
    size: "2×1 mm²",
    cell: "44 px cell",
    inner: 36,
    lines: ["2×1", "mm²"],
    role: "code",
  },
  {
    size: "2×1 mm²",
    cell: "1440 px, 6 columns",
    inner: 52,
    lines: ["2×1 mm²"],
    role: "code",
  },
  {
    size: "221-413",
    cell: "390 px, 6 columns, low",
    inner: 42.33,
    lines: ["221-", "413"],
    role: "code",
  },
  {
    size: "221-413",
    cell: "390 px, 5 columns",
    inner: 52.8,
    lines: ["221-413"],
    role: "code",
  },
  {
    size: "6.3 mm",
    cell: "44 px cell",
    inner: 36,
    lines: ["6.3", "mm"],
    role: "code",
  },
  {
    size: "6.3 mm",
    cell: "430 px, 6 columns",
    inner: 49,
    lines: ["6.3 mm"],
    role: "code",
  },
  {
    size: "1/4-20×1",
    cell: "390 px, 6 columns, out",
    inner: 42.33,
    lines: ["1/4-", "20×1"],
    role: "code",
  },
  {
    size: "1/4-20×1",
    cell: "430 px, 6 columns",
    inner: 49,
    lines: ["1/4-20", "×1"],
    role: "code",
  },
  {
    size: "1/4-20×1",
    cell: "390 px, 4 columns",
    inner: 68.5,
    lines: ["1/4-20×1"],
    role: "code",
  },
  {
    size: "M2×3.5×4",
    cell: "two items, 390 px, 6 columns",
    inner: 42.33,
    beside: "+1",
    lines: ["M2", "×3.5", "×4"],
    role: "stack",
  },
  {
    size: "M2.5×12",
    cell: "two items, 44 px cell",
    inner: 36,
    beside: "+1",
    lines: ["M2.5", "×12"],
    role: "small",
  },
  {
    size: "1N4007",
    cell: "390 px, 6 columns",
    inner: 42.33,
    lines: ["1N4007"],
    role: "small",
  },
  {
    size: "1N4007",
    cell: "430 px, 6 columns",
    inner: 49,
    lines: ["1N4007"],
    role: "code",
  },
  {
    size: "M3×5.7×10.55 mm",
    cell: "390 px, 6 columns, out",
    inner: 42.33,
    lines: ["M3×5.7", "×10.55", "mm"],
    role: "small",
  },
  {
    size: "SN74HC595N",
    cell: "390 px, 6 columns, low (broken between letters and digits, whole)",
    inner: 42.33,
    lines: ["SN74HC", "595N"],
    role: "small",
  },
  {
    size: "SN74HC595N",
    cell: "1440 px, 6 columns",
    inner: 52,
    lines: ["SN74HC", "595N"],
    role: "code",
  },
  {
    size: "LM7805CT",
    cell: "390 px, 6 columns, in stock (one part of eight characters)",
    inner: 42.33,
    lines: ["LM7805", "CT"],
    role: "small",
  },
  {
    size: "1N4148",
    cell: "390 px, 6 columns, two items",
    inner: 42.33,
    beside: "+1",
    lines: ["1N", "4148"],
    role: "code",
  },
  {
    size: "M3×5.7×10.55 mm",
    cell: "390 px, 6 columns, two items (whole parts dropped, never inside 5.7)",
    inner: 42.33,
    beside: "+1",
    lines: ["M3…"],
    role: "small",
    cut: true,
  },
  {
    size: "0.75 mm²",
    cell: "44 px cell, +12 (no room inside a number: nothing of it)",
    inner: 36,
    beside: "+12",
    lines: ["…"],
    role: "small",
    cut: true,
  },
  {
    size: "ABCDEFGH×1",
    cell: "44 px cell (a letters-only part wider than the cell: cut at its end)",
    inner: 36,
    lines: ["ABCDE…"],
    role: "small",
    cut: true,
  },
];

describe("what a cell shows of a size (the designer's examples)", () => {
  it.each(rows)("$size in $cell ($inner px)", (row) => {
    const shown = sizeAt(row.size, row.inner, row.beside ?? "");
    expect(shown.lines).toEqual(row.lines);
    expect(shown.role).toBe(row.role);
    expect(shown.cut).toBe(row.cut ?? false);
  });
});

describe("a size is never cut while a cell can show it whole", () => {
  const owners = [
    "M3",
    "M3×8",
    "M3×10",
    "M2.5×12",
    "M10×100",
    "M2×3.5×4",
    "M3×5×4",
    "M3×5.7×10.5",
    "0.75 mm²",
    "2×1 mm²",
    "221-413",
    "6.3 mm",
    "1/4-20×1",
  ];
  // Every inner width of the owner's phones and desktops (cell width less 8 px).
  const widths = [
    36, 38.8, 39.83, 42.33, 49, 49.8, 51, 52, 52.8, 56, 60.8, 64.39, 68.5, 78.5,
    83, 160,
  ];

  it.each(owners)("%s is whole in every width from 36 px", (size) => {
    const original = size.replace(/\s+/gu, " ");
    for (const inner of widths) {
      const shown = sizeAt(size, inner);
      expect(shown.cut).toBe(false);
      expect(shown.lines.some((l) => l.includes("…"))).toBe(false);
      // The lines, put together again, are the size: nothing lost.
      const joined = shown.lines.join(" ").replace(/([-×]) ?/gu, "$1");
      expect(joined.replace(/ ?×/gu, "×")).toBe(original.replace(/ ?×/gu, "×"));
      // Each line fits the cell at the type size it is set in.
      const px = shown.role === "small" ? SIZE_CHAR_PX_SMALL : SIZE_CHAR_PX;
      for (const line of shown.lines) {
        expect([...line].length * px).toBeLessThanOrEqual(inner + 0.001);
      }
      // Never inside a number.
      for (const line of shown.lines) {
        expect(line).not.toMatch(/^\.|\.$/u);
      }
    }
  });

  it("uses at most three lines", () => {
    for (const size of owners) {
      expect(sizeAt(size, 36).lines.length).toBeLessThanOrEqual(3);
    }
  });

  it("keeps 12 px type for every owner's size, in every cell", () => {
    for (const size of owners) {
      for (const inner of widths) {
        expect(sizeAt(size, inner).role).not.toBe("small");
      }
    }
  });
});

describe("sizeLevels", () => {
  it("is one level shown everywhere for a short size", () => {
    expect(sizeLevels("M3")).toEqual([
      { lines: ["M3"], role: "code", fromPx: 0 },
    ]);
    expect(sizeLevels("M3×10")).toEqual([
      { lines: ["M3×10"], role: "code", fromPx: 0 },
    ]);
  });

  it("orders M2×3.5×4: one line, two lines, then the stack that every cell holds", () => {
    expect(sizeLevels("M2×3.5×4")).toEqual([
      { lines: ["M2×3.5×4"], role: "code", fromPx: 57.6 },
      { lines: ["M2×3.5", "×4"], role: "code", fromPx: 43.2 },
      { lines: ["M2", "×3.5", "×4"], role: "stack", fromPx: 0 },
    ]);
  });

  it("tries the 10 px type only after every 12 px layout", () => {
    const levels = sizeLevels("1N4007");
    expect(levels.map((l) => l.role)).toEqual(["code", "small"]);
    expect(levels[0]?.fromPx).toBe(43.2);
    expect(levels[1]?.fromPx).toBe(0);
    // M2×3.5×4 never reaches 10 px: the stack holds it.
    expect(sizeLevels("M2×3.5×4").some((l) => l.role === "small")).toBe(false);
  });

  it("counts a '+n' on the first line only", () => {
    const levels = sizeLevels("M2×3.5×4", "+1");
    expect(levels.at(-1)).toEqual({
      lines: ["M2", "×3.5", "×4"],
      role: "stack",
      fromPx: 0,
    });
    // M2.5 with '+1' does not fit 36 px at 12 px (4×7.2 + 16.4), so it goes to 10 px.
    expect(sizeLevels("M2.5×12", "+1").at(-1)).toEqual({
      lines: ["M2.5", "×12"],
      role: "small",
      fromPx: 0,
    });
  });
});

describe("sizeCut", () => {
  it("is null when a level holds the size in every cell", () => {
    expect(sizeCut("M2×3.5×4")).toBeNull();
    expect(sizeCut("M3")).toBeNull();
    // A code that breaks between letters and digits is held, so it is not cut.
    expect(sizeCut("SN74HC595N")).toBeNull();
    expect(sizeCut("LM7805CT")).toBeNull();
  });

  it("cuts at the end of the one line a part is too long for", () => {
    expect(sizeCut("ABCDEFGHIJ")).toEqual([{ line: "ABCDEFGHIJ", fromPx: 0 }]);
    expect(sizeAt("ABCDEFGHIJ", 36).lines).toEqual(["ABCDE…"]);
    expect(sizeAt("ABCDEFGHIJ", 49).lines).toEqual(["ABCDEFG…"]);
  });

  it("shows no line after a line that is cut", () => {
    // "ABCDEFGH×1" at 36 px: the first part is 8 characters, the second follows only if the first fits.
    const cut = sizeCut("ABCDEFGH×1");
    expect(cut?.[0]?.fromPx).toBe(0);
    expect(cut?.[1]?.fromPx).toBeGreaterThan(0);
    expect(sizeAt("ABCDEFGH×1", 36).lines).toEqual(["ABCDE…"]);
  });
});

describe("cutLine", () => {
  it("drops whole parts from the end before it cuts inside one", () => {
    expect(cutLine("M3×5.7", 5)).toBe("M3…");
    expect(cutLine("ND-TO220-", 6)).toBe("ND-…");
    expect(cutLine("0.75 mm²", 5)).toBe("0.75…");
  });

  it("cuts inside a first part that is longer than the room, but never inside a number", () => {
    expect(cutLine("ABCDEFGH", 6)).toBe("ABCDE…");
    expect(cutLine("0.75", 3)).toBe("…");
    expect(cutLine("M2.5", 3)).toBe("M…");
    expect(cutLine("SN74", 3)).toBe("SN…");
  });

  it("leaves a line that fits as it is", () => {
    expect(cutLine("M3×5.7", 6)).toBe("M3×5.7");
  });
});

describe("a cut is never inside a number, and drops whole parts", () => {
  const sizes = [
    "M3×5.7×10.55 mm",
    "M2.5×12",
    "0.75 mm²",
    "LM317T-ND-TO220-PKG",
    "M10×100",
    "1N4148",
    "SN74HC595N",
    "5×20 mm 250 V T2A",
  ];
  const widths = [36, 38.8, 39.83, 42.33, 49, 52, 60.8];
  it.each(sizes)("%s, alone and with a +n", (size) => {
    for (const beside of ["", "+1", "+12"]) {
      for (const inner of widths) {
        const shown = sizeAt(size, inner, beside);
        if (!shown.cut) continue;
        const [last] = shown.lines.slice(-1);
        expect(last?.endsWith("…")).toBe(true);
        const before = (last ?? "").slice(0, -1);
        // What stays is the start of the size: the cut hides only its end.
        const compact = size.replace(/ /gu, "");
        expect(
          compact.replace(/ /gu, "").startsWith(before.replace(/ /gu, "")),
        ).toBe(true);
        // The next character of the size is not a part of the same number.
        const rest = compact.slice(before.replace(/ /gu, "").length);
        expect(/[\d.]$/u.test(before) && /^[\d.]/u.test(rest)).toBe(false);
      }
    }
  });
});

describe("cutVariants", () => {
  it("is the line cut one character wider at each 6 px step, until it is whole", () => {
    expect(cutVariants("ABCDEFGHIJ")).toEqual([
      { text: "ABCDE…", fromPx: 0 },
      { text: "ABCDEF…", fromPx: 42 },
      { text: "ABCDEFG…", fromPx: 48 },
      { text: "ABCDEFGH…", fromPx: 54 },
      { text: "ABCDEFGHIJ", fromPx: 60 },
    ]);
  });

  it("makes room for a +n on the first line", () => {
    expect(cutVariants("M3×5.7", "+1").map((v) => v.text)).toEqual([
      "M3…",
      "M3×5.7",
    ]);
  });

  it("agrees with sizeAt at every step", () => {
    for (const beside of ["", "+1"]) {
      const variants = cutVariants("ABCDEFGHIJ", beside);
      for (const v of variants.slice(1)) {
        expect(
          cutLine(
            "ABCDEFGHIJ",
            Math.floor((v.fromPx - (beside ? 12 : 0)) / 6 + 0.001),
          ),
        ).toBe(v.text);
      }
    }
  });
});
