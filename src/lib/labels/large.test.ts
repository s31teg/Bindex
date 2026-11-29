import { describe, expect, it } from "vitest";
import { charBudget, fitWarnings } from "./fit";
import {
  fitLargeLabel,
  LARGE_LAYOUT_VERSION,
  LARGE_TEMPLATES,
  type LargeContent,
  largePart,
  largePlace,
  largeTool,
  layPath,
} from "./large";
import { buildLabelUrl } from "./qr";
import type { TextSize } from "./templates";

const payload = buildLabelUrl("https://bindex.example.com", "7K2Q9X");

/** Fits content at a glyph ratio (0.56 unless given). */
function fit(content: LargeContent, ratio = 0.56) {
  return fitLargeLabel({
    template: LARGE_TEMPLATES[content.kind],
    content,
    qrPayload: payload,
    options: { glyphWidthRatio: ratio },
  });
}

/** The tier, then the non-empty lines joined with " | " (the code last). */
function shown(content: LargeContent, ratio = 0.56) {
  const f = fit(content, ratio);
  return {
    tier: f.tier,
    text: f.lines.filter((l) => l !== "").join(" | "),
    warnings: fitWarnings(f),
  };
}

const insert = { spec: "M3×5×4", name: "Heat-set insert", material: "Brass" };

describe("the large templates", () => {
  it("share one geometry and differ only in kind", () => {
    const { part, place, tool } = LARGE_TEMPLATES;
    expect({ ...place, kind: "part", code: "P" }).toEqual(part);
    expect({ ...tool, kind: "part", code: "P" }).toEqual(part);
    expect([part.kind, place.kind, tool.kind]).toEqual([
      "part",
      "place",
      "tool",
    ]);
    expect(part.large?.layoutVersion).toBe(LARGE_LAYOUT_VERSION);
    expect(LARGE_LAYOUT_VERSION).toBe(1);
  });
});

describe("hero", () => {
  it("takes the largest tier that holds the whole name", () => {
    expect(shown(largePart({ name: "Washer", code: "WSH001" }))).toMatchObject({
      tier: "A",
    });
    expect(shown(largePart({ ...insert, code: "7K2Q9X" }))).toEqual({
      tier: "B",
      text: "HEAT-SET INSERT | M3x5x4 | BRASS | 7K2Q9X",
      warnings: [],
    });
    expect(
      shown(largePart({ name: "Isopropyl alcohol", code: "IPA9X2" })).tier,
    ).toBe("C");
  });

  it("wraps a long name by the half rule", () => {
    expect(
      shown(largeTool({ name: "Digital calipers 150 mm", code: "C4L1PR" })),
    ).toEqual({
      tier: "B",
      text: "DIGITAL CALIPERS | 150 MM | C4L1PR",
      warnings: [],
    });
    expect(
      shown(
        largePart({
          spec: "M3×5×4",
          name: "Round Threaded Brass Heat-Insert Nut",
          material: "Brass",
          labelQty: 20,
          code: "7K2Q9X",
        }),
      ),
    ).toEqual({
      tier: "C",
      text: "ROUND THREADED BRASS | HEAT-INSERT NUT | M3x5x4 | BRASS  20 PCS | 7K2Q9X",
      warnings: [],
    });
  });

  it("cuts one word longer than tier C with .. and warns", () => {
    const r = shown(
      largePart({
        name: "Extraordinarily-long-unbreakable-part-name-without-spaces",
        code: "XXXXXX",
      }),
    );
    expect(r.tier).toBe("C");
    expect(r.text).toBe("EXTRAORDINARILY-LON.. | XXXXXX");
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/^Line 1 is too long and was shortened to /);
  });
});

describe("a part", () => {
  it("puts its size after the name", () => {
    expect(
      shown(
        largePart({
          spec: "1 L",
          name: "Isopropyl alcohol 99.9%",
          code: "IPA9X2",
        }),
      ),
    ).toEqual({
      tier: "C",
      text: "ISOPROPYL ALCOHOL | 99.9% | 1 L | IPA9X2",
      warnings: [],
    });
  });

  it("keeps a bag's quantity whole, and a loose part has none", () => {
    expect(
      shown(largePart({ ...insert, labelQty: 20, code: "7K2Q9X" })).text,
    ).toBe("HEAT-SET INSERT | M3x5x4 | BRASS  20 PCS | 7K2Q9X");
    expect(shown(largePart({ ...insert, code: "7K2Q9X" })).text).not.toMatch(
      /PCS/,
    );
    expect(
      shown(largePart({ ...insert, labelQty: 0, code: "7K2Q9X" })).text,
    ).not.toMatch(/PCS/);
    // A long material is cut before the quantity is.
    const long = shown(
      largePart({
        spec: "M5",
        name: "Washer",
        material: "Zinc plated steel washer",
        labelQty: 1500,
        code: "WSH001",
      }),
    );
    expect(long.text).toMatch(/ 1500 PCS \| WSH001$/);
  });

  it("gives a required piece a line even when the name wraps", () => {
    const f = fit(
      largePart({
        spec: "M3×5×4 DIN 912 A2-70 socket cap",
        name: "Round Threaded Brass Heat-Insert Nut",
        material: "Brass",
        labelQty: 20,
        code: "7K2Q9X",
      }),
    );
    // hero, the wrapped rest of the name, size (2 lines), then the material and quantity.
    expect(f.lines.slice(0, 2)).toEqual([
      "ROUND THREADED BRASS",
      "HEAT-INSERT NUT",
    ]);
    expect(f.lines[2]).not.toBe("");
    expect(f.lines).toContain("BRASS  20 PCS");
  });
});

describe("a place", () => {
  const drawer = largePlace({
    name: "Drawer 2",
    notes: "Hex & Torx",
    ancestors: ["Garage", "Tool cabinet"],
    kindText: "DRAWER",
    code: "D2T4KQ",
  });

  it("shows its notes, its path whole, then nothing more when the name says what it is", () => {
    expect(shown(drawer)).toEqual({
      tier: "A",
      text: "DRAWER 2 | HEX & TORX | GARAGE / | TOOL CABINET | D2T4KQ",
      warnings: [],
    });
  });

  it("drops the kind text when the name equals it or begins with it and a space", () => {
    const text = (name: string) =>
      shown(
        largePlace({
          name,
          notes: "Spares",
          ancestors: ["Garage"],
          kindText: "DRAWER",
          code: "D2T4KQ",
        }),
      ).text;
    expect(text("Drawer 2")).not.toMatch(/ \| DRAWER \| /);
    expect(text("Drawer")).not.toMatch(/ \| DRAWER \| /);
    expect(text("Drawers of tools")).toMatch(/ \| DRAWER \| /);
  });

  it("drops the kind text when no line is left", () => {
    expect(
      shown(
        largePlace({
          name: "Cupboard under the stairs",
          notes: "Paint, glue, sealants",
          ancestors: ["House", "Hall"],
          kindText: "CABINET",
          code: "CUP7HQ",
        }),
      ),
    ).toEqual({
      tier: "B",
      text: "CUPBOARD UNDER | THE STAIRS | PAINT, GLUE, | SEALANTS | HOUSE / HALL | CUP7HQ",
      warnings: [],
    });
  });

  it("keeps a place's nearest parents whole, and wraps a long place", () => {
    expect(
      shown(
        largePlace({
          name: "Drawer 3",
          notes: "Pliers & cutters",
          ancestors: ["Workshop", "Back wall", "Rolling tool chest"],
          kindText: "DRAWER",
          code: "D3RTC9",
        }),
      ).text,
    ).toBe(
      "DRAWER 3 | PLIERS & CUTTERS | BACK WALL / | ROLLING TOOL | CHEST | D3RTC9",
    );
    expect(
      shown(
        largePlace({
          name: "Box 01",
          notes: "Inserts & nuts",
          ancestors: ["Office", "Shelf A"],
          kindText: "ORGANISER 6×4",
          code: "B01X7Q",
        }),
      ).text,
    ).toBe(
      "BOX 01 | INSERTS & NUTS | OFFICE / | SHELF A | ORGANISER 6x4 | B01X7Q",
    );
  });

  it("cuts the nearest place only when the lines are taken", () => {
    const r = shown(
      largePlace({
        name: "Bin",
        notes:
          "A very long description that goes on and on past every line we have",
        ancestors: ["Supercalifragilisticexpialidocious"],
        kindText: "BOX",
        code: "BINXXX",
      }),
    );
    expect(r.warnings.length).toBeGreaterThan(0);
    expect(r.text).toMatch(/\.\. \| BINXXX$/);
    // With lines to spare the same place is not cut.
    const roomy = shown(
      largePlace({
        name: "Bin 7",
        ancestors: [
          "Workshop",
          "North wall",
          "Under-bench left cupboard",
          "Top shelf",
        ],
        kindText: "BOX",
        code: "BIN7XX",
      }),
    );
    expect(roomy.warnings).toEqual([]);
    expect(roomy.text).toBe(
      "BIN 7 | UNDER-BENCH LEFT CUPBOARD / | TOP SHELF | BOX | BIN7XX",
    );
  });
});

describe("a tool", () => {
  it("shows its brand and category only in lines left over", () => {
    expect(
      shown(
        largeTool({
          name: "Torque wrench 1/2 in drive 40-200 Nm",
          brand: "Brand X",
          category: "Hand tools",
          code: "TQW200",
        }),
      ),
    ).toEqual({
      tier: "C",
      text: "TORQUE WRENCH 1/2 IN | DRIVE 40-200 NM | BRAND X | HAND TOOLS | TQW200",
      warnings: [],
    });
    expect(
      shown(
        largeTool({
          name: "Cordless drill driver",
          spec: "18 V",
          brand: "Brand X",
          category: "Power tools",
          code: "DRL18V",
        }),
      ).text,
    ).toBe("CORDLESS DRILL DRIVER | 18 V | BRAND X | POWER TOOLS | DRL18V");
    expect(
      shown(
        largeTool({
          name: "2.5 mm hex driver",
          category: "Hex drivers",
          code: "H25DRV",
        }),
      ).text,
    ).toBe("2.5 MM HEX DRIVER | HEX DRIVERS | H25DRV");
  });

  it("states a fact only once and leaves the serial number off", () => {
    const f = fit(
      largeTool({
        name: "Pliers",
        spec: "125 mm",
        brand: "125 mm",
        category: "Hand tools",
        code: "PLR125",
      }),
    );
    expect(f.lines.filter((l) => l === "125 MM")).toHaveLength(1);
  });
});

describe("layPath", () => {
  it("breaks between places after a slash, and inside a long place at its spaces", () => {
    expect(layPath(["GARAGE", "TOOL CABINET"], [14, 14, 14])).toEqual([
      "GARAGE /",
      "TOOL CABINET",
    ]);
    expect(layPath(["BACK WALL", "ROLLING TOOL CHEST"], [14, 14, 14])).toEqual([
      "BACK WALL /",
      "ROLLING TOOL",
      "CHEST",
    ]);
    expect(layPath(["SUPERCALIFRAGILISTIC"], [14, 14, 14])).toBeNull();
    expect(layPath(["A", "B", "C", "D"], [3, 3])).toBeNull();
  });
});

const NO_MAKER = "Brand X";
const cases: Array<[string, LargeContent]> = [
  ["part", largePart({ ...insert, code: "7K2Q9X" })],
  ["bag", largePart({ ...insert, labelQty: 20, code: "7K2Q9X" })],
  [
    "drawer",
    largePlace({
      name: "Drawer 2",
      notes: "Hex & Torx",
      ancestors: ["Garage", "Tool cabinet"],
      kindText: "DRAWER",
      code: "D2T4KQ",
    }),
  ],
  ["calipers", largeTool({ name: "Digital calipers 150 mm", code: "C4L1PR" })],
  [
    "bottle",
    largePart({ spec: "1 L", name: "Isopropyl alcohol 99.9%", code: "IPA9X2" }),
  ],
  [
    "bag-long",
    largePart({
      spec: "M3×5×4",
      name: "Round Threaded Brass Heat-Insert Nut",
      material: "Brass",
      labelQty: 20,
      code: "7K2Q9X",
    }),
  ],
  [
    "cupboard",
    largePlace({
      name: "Cupboard under the stairs",
      notes: "Paint, glue, sealants",
      ancestors: ["House", "Hall"],
      kindText: "CABINET",
      code: "CUP7HQ",
    }),
  ],
  [
    "wrench",
    largeTool({
      name: "Torque wrench 1/2 in drive 40-200 Nm",
      brand: NO_MAKER,
      category: "Hand tools",
      code: "TQW200",
    }),
  ],
  [
    "long path",
    largePlace({
      name: "Drawer 3",
      notes: "Pliers & cutters",
      ancestors: ["Workshop", "Back wall", "Rolling tool chest"],
      kindText: "DRAWER",
      code: "D3RTC9",
    }),
  ],
  [
    "box",
    largePlace({
      name: "Box 01",
      notes: "Inserts & nuts",
      ancestors: ["Office", "Shelf A"],
      kindText: "ORGANISER 6×4",
      code: "B01X7Q",
    }),
  ],
  [
    "long notes",
    largePlace({
      name: "Drawer 2",
      notes: "Hex keys, Torx drivers, bits and the ball-end set\nsecond",
      ancestors: ["Garage", "Tool cabinet"],
      kindText: "DRAWER",
      code: "D2T4KQ",
    }),
  ],
  [
    "drill",
    largeTool({
      name: "Cordless drill driver",
      spec: "18 V",
      brand: NO_MAKER,
      category: "Power tools",
      code: "DRL18V",
    }),
  ],
  [
    "hex driver",
    largeTool({
      name: "2.5 mm hex driver",
      category: "Hex drivers",
      code: "H25DRV",
    }),
  ],
  ["oil", largePart({ spec: "500 ml", name: "Cutting oil", code: "CUT0IL" })],
  [
    "unbreakable",
    largePart({
      name: "Extraordinarily-long-unbreakable-part-name-without-spaces",
      code: "XXXXXX",
    }),
  ],
  [
    "wide",
    largePart({
      spec: "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWW",
      name: "MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM MMMMMMMMMMMM",
      material: "WWWWWWWWWWWWWWWWWW",
      labelQty: 1500,
      code: "WWWWWW",
    }),
  ],
  [
    "deep path",
    largePlace({
      name: "Bin 7",
      ancestors: [
        "Workshop",
        "North wall",
        "Under-bench left cupboard",
        "Top shelf",
      ],
      kindText: "BOX",
      code: "BIN7XX",
    }),
  ],
  [
    "huge place",
    largePlace({
      name: "Bin",
      notes:
        "A very long description that goes on and on past every line we have",
      ancestors: ["Supercalifragilisticexpialidocious"],
      kindText: "BOX",
      code: "BINXXX",
    }),
  ],
  [
    "folded",
    largePart({
      spec: "Ø8 mm",
      name: "Rod end µ-bearing",
      material: "Edelstahl ß",
      code: "ROD8XX",
    }),
  ],
];

describe("every fitted line stays inside its budget and the right edge", () => {
  it.each([0.5, 0.56, 0.6, 0.7])("at glyph ratio %s", (ratio) => {
    for (const [, content] of cases) {
      const template = LARGE_TEMPLATES[content.kind];
      const f = fit(content, ratio);
      expect(f.lines).toHaveLength(template.fields.length);
      template.fields.forEach((field, i) => {
        const size =
          field.sizes.find((s) => s.tier === f.tier) ??
          (field.sizes[0] as TextSize);
        const length = Array.from(f.lines[i] ?? "").length;
        expect(length).toBeLessThanOrEqual(charBudget(size, ratio));
        const right = i === template.fields.length - 1 ? 344 : 384.5;
        expect(field.x + length * ratio * size.w).toBeLessThanOrEqual(right);
      });
    }
  });
});
