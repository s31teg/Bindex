import { describe, expect, it } from "vitest";
import { partLabel, placeLabel, toolLabel } from "./data";
import {
  charBudget,
  fitLabel,
  fitWarnings,
  fitWithTail,
  partNameBudget,
  partNameFits,
  selectTier,
} from "./fit";
import {
  DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
  PART_TEMPLATE,
  PLACE_TEMPLATE,
  TOOL_TEMPLATE,
} from "./templates";

const qrPayload = "HTTPS://BINDEX.EXAMPLE.COM/I/ABC123";
const fit = (specText: string, extra: object = {}, options = {}) =>
  fitLabel({
    template: PART_TEMPLATE,
    text: partLabel({
      spec: specText,
      name: "Insert",
      material: "Brass",
      ...extra,
    }),
    qrPayload,
    options,
  });

describe("tier selection", () => {
  it.each([
    [1, "A"],
    [7, "A"],
    [8, "B"],
    [10, "B"],
    [11, "C"],
    [13, "C"],
    [14, "C"],
    [40, "C"],
  ])("a hero line of %i characters takes tier %s", (length, tier) => {
    expect(fit("X".repeat(length)).tier).toBe(tier);
  });

  it("selects the smallest tier for text that fits none", () => {
    const sizes = PART_TEMPLATE.fields[0].sizes;
    expect(selectTier(sizes, 99).tier).toBe("C");
    expect(selectTier(sizes, 0).tier).toBe("A");
  });

  it("chooses on the folded text, which can be longer", () => {
    // "Ø6×4×4" is 6 characters, but folds to "DIA6x4x4": 8
    expect(fit("Ø6×4×4").tier).toBe("B");
    expect(fit("Ø6×4×4", {}, { asciiFold: false }).tier).toBe("A");
  });

  it("uses the place name as the hero line", () => {
    const run = (name: string) =>
      fitLabel({
        template: PLACE_TEMPLATE,
        text: placeLabel({ name }),
        qrPayload,
      }).tier;
    expect(run("BOX 03")).toBe("A");
    expect(run("GARAGE BOX")).toBe("B");
    expect(run("GARAGE BOXES")).toBe("C");
  });

  it("always uses tier A for a tool", () => {
    const fitted = fitLabel({
      template: TOOL_TEMPLATE,
      text: toolLabel({ name: "2.5 mm hex driver", meta: "Hex drivers" }),
      qrPayload,
    });
    expect(fitted.tier).toBe("A");
    expect(fitted.lines).toEqual(["2.5 MM HEX", "DRIVER", "HEX DRIVERS"]);
  });
});

describe("truncation", () => {
  it("keeps a line at its budget and cuts one over with ..", () => {
    const at = fit("M3×5×4", { name: "A".repeat(17) });
    expect(at.lines[1]).toBe("A".repeat(17));
    expect(at.truncated[1]).toBe(false);
    const over = fit("M3×5×4", { name: "A".repeat(18) });
    expect(over.lines[1]).toBe(`${"A".repeat(15)}..`);
    expect(over.truncated).toEqual([false, true, false]);
  });

  it("truncates the hero line to the smallest tier's budget", () => {
    const fitted = fit("M".repeat(14));
    expect(fitted.tier).toBe("C");
    expect(fitted.lines[0]).toBe(`${"M".repeat(11)}..`);
    expect(fitted.lines[0]).toHaveLength(13);
  });

  it("limits the meta line to 13 characters, stopping short of the mark", () => {
    const loose = fit("M3×5×4", { material: "Stainless steel A2" });
    expect(loose.lines[2]).toBe("STAINLESS S..");
    expect(loose.truncated[2]).toBe(true);
    expect(loose.lines[2].length).toBeLessThanOrEqual(13);
  });

  describe("a bag quantity on the meta line", () => {
    const meta = (material: string | null, labelQty: number) =>
      fit("M3×5×4", { material, labelQty });

    it("keeps the drawn form when it fits: two spaces", () => {
      const fitted = meta("Brass", 20);
      expect(fitted.lines[2]).toBe("BRASS  20 PCS");
      expect(fitted.truncated[2]).toBe(false);
    });

    it("closes the double space before cutting anything", () => {
      const fitted = meta("Brass", 132);
      expect(fitted.lines[2]).toBe("BRASS 132 PCS");
      expect(fitted.truncated[2]).toBe(false);
    });

    it("shortens the material and never the quantity", () => {
      const fitted = meta("Stainless", 1000);
      expect(fitted.lines[2]).toBe("ST.. 1000 PCS");
      expect(fitted.truncated[2]).toBe(true);
      expect(fitted.lines[2]).toHaveLength(13);
      expect(meta("Brass", 1250).lines[2]).toBe("BR.. 1250 PCS");
    });

    it("leaves the material out when only a letter of it would fit", () => {
      const fitted = meta("Brass", 25000);
      expect(fitted.lines[2]).toBe("25000 PCS");
      expect(fitted.truncated[2]).toBe(true);
    });

    it("prints the quantity alone for a part without a material", () => {
      const fitted = meta(null, 500);
      expect(fitted.lines[2]).toBe("500 PCS");
      expect(fitted.truncated[2]).toBe(false);
    });

    it("gives the quantity more room on a narrower calibrated font", () => {
      const fitted = fit(
        "M3×5×4",
        { material: "Stainless", labelQty: 1000 },
        { glyphWidthRatio: 0.4 },
      );
      expect(fitted.lines[2]).toBe("STAINLESS  1000 PCS");
      expect(fitted.truncated[2]).toBe(false);
    });

    it.each([
      ["", "20 PCS", 13, "20 PCS", false],
      ["BRASS", "20 PCS", 13, "BRASS  20 PCS", false],
      ["BRASS", "132 PCS", 13, "BRASS 132 PCS", false],
      ["STAINLESS", "132 PCS", 13, "STA.. 132 PCS", true],
      ["STAINLESS", "100000 PCS", 13, "100000 PCS", true],
      ["BRASS", "12345678901 PCS", 13, "BRASS 12345..", true],
    ])("fitWithTail(%j, %j, %i) gives %j", (lead, tail, budget, text, cut) => {
      expect(fitWithTail(lead, tail, budget)).toEqual({
        text,
        truncated: cut,
      });
      expect(text.length).toBeLessThanOrEqual(budget);
    });
  });

  it("truncates tool name lines to 11", () => {
    const fitted = fitLabel({
      template: TOOL_TEMPLATE,
      text: toolLabel({ name: "Extraordinarily long name" }),
      qrPayload,
    });
    expect(fitted.lines[0]).toBe("EXTRAORDI..");
  });
});

describe("ASCII folding", () => {
  it("is on by default and upper-cases the result", () => {
    const fitted = fit("M3×5×4", { name: "Rod Ø6 90°", material: "Brass" });
    expect(fitted.lines).toEqual(["M3x5x4", "ROD DIA6 90DEG", "BRASS"]);
  });

  it("can be turned off, keeping the characters", () => {
    const fitted = fit("M3×5×4", { name: "Rod Ø6 90°" }, { asciiFold: false });
    expect(fitted.lines.slice(0, 2)).toEqual(["M3×5×4", "ROD Ø6 90°"]);
  });

  it("counts code points when not folding", () => {
    const fitted = fit("😀".repeat(8), {}, { asciiFold: false });
    expect(fitted.tier).toBe("B");
  });
});

describe("glyph width ratio", () => {
  it("reproduces the spec budgets at 0.60", () => {
    const budgets = PART_TEMPLATE.fields.flatMap((f) =>
      f.sizes.map((s) => charBudget(s, 0.6)),
    );
    expect(budgets).toEqual([7, 10, 13, 17, 13]);
  });

  it("grants more characters to a narrower calibrated font", () => {
    expect(charBudget({ maxChars: 7 }, 0.5)).toBe(8);
    expect(fit("X".repeat(8), {}, { glyphWidthRatio: 0.5 }).tier).toBe("A");
    expect(fit("X".repeat(8)).tier).toBe("B");
  });

  it("rejects a non-positive ratio", () => {
    expect(() => charBudget({ maxChars: 7 }, 0)).toThrow(RangeError);
  });
});

describe("fitLabel input checks", () => {
  it("rejects text with the wrong number of lines", () => {
    expect(() =>
      fitLabel({
        template: PART_TEMPLATE,
        text: { kind: "part", lines: ["A", "B"] as never },
        qrPayload,
      }),
    ).toThrow(RangeError);
  });

  it("carries the QR payload through", () => {
    expect(fit("M3").qrPayload).toBe(qrPayload);
  });
});

describe("text that folds to nothing", () => {
  it("is flagged, and only when folding emptied a line that had text", () => {
    const arabic = fit("M3x8", { name: "برغي سداسي" });
    expect(arabic.lines[1]?.trim()).toBe("");
    expect(arabic.unprintable).toEqual([false, true, false]);
    expect(fitWarnings(arabic)).toEqual([
      expect.stringContaining("Line 2 has no printable characters"),
    ]);
    // The advice names the controls as the printer page labels them.
    expect(fitWarnings(arabic)[0]).toContain("“Print character test”");
    expect(fitWarnings(arabic)[0]).toContain(
      "“This printer prints × ° Ø correctly”",
    );
    expect(fitWarnings(arabic)[0]).not.toMatch(/glyph test|folding off/);
    // The advice names the controls as the printer page labels them.
    expect(fitWarnings(arabic)[0]).toContain("“Print character test”");
    expect(fitWarnings(arabic)[0]).toContain(
      "“This printer prints × ° Ø correctly”",
    );
    expect(fitWarnings(arabic)[0]).not.toMatch(/glyph test|folding off/);
    // With folding off the text stays and nothing is flagged.
    const raw = fit("M3x8", { name: "برغي سداسي" }, { asciiFold: false });
    expect(raw.unprintable).toEqual([false, false, false]);
    // A line that was empty to begin with is not a loss.
    expect(fit("M3x8", { material: "" }).unprintable).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("is reported alongside a shortened line", () => {
    const warnings = fitWarnings(fit("X".repeat(40), { name: "برغي" }));
    expect(warnings).toHaveLength(2);
  });
});

describe("a part's name that does not fit its line", () => {
  const onPrinter = (
    input: Parameters<typeof partLabel>[0],
    options: object = { glyphWidthRatio: DEFAULT_PRINTER_GLYPH_WIDTH_RATIO },
  ) => {
    const label = fitLabel({
      template: PART_TEMPLATE,
      text: partLabel(input),
      qrPayload,
      options,
    });
    return { label, warnings: fitWarnings(label) };
  };

  it("holds 18 characters on a new printer and 17 at the template's own ratio", () => {
    expect(partNameBudget()).toBe(18);
    expect(partNameBudget(0.6)).toBe(17);
  });

  it("prints M4x10 BHCS Machine Screw whole on the second line, with nothing on the third", () => {
    const { label, warnings } = onPrinter({
      spec: "M4×10",
      name: "BHCS Machine Screw",
    });
    expect(label.lines).toEqual(["M4x10", "BHCS MACHINE SCREW", ""]);
    expect(label.truncated).toEqual([false, false, false]);
    expect(warnings).toEqual([]);
    expect(label.lines.join("")).not.toContain("..");
  });

  it("flows on to the third line at a word boundary when the name is longer", () => {
    const { label, warnings } = onPrinter({
      spec: "M4×10",
      name: "Stainless Button Head Screw",
    });
    expect(label.lines).toEqual(["M4x10", "STAINLESS BUTTON", "HEAD SCREW"]);
    expect(label.truncated).toEqual([false, false, false]);
    expect(warnings).toEqual([]);
  });

  it("flows at the template's own ratio too, where the line holds 17", () => {
    const { label } = onPrinter(
      { spec: "M4×10", name: "BHCS Machine Screw" },
      { glyphWidthRatio: 0.6 },
    );
    expect(label.lines).toEqual(["M4x10", "BHCS MACHINE", "SCREW"]);
    expect(label.truncated).toEqual([false, false, false]);
  });

  it("still cuts with .. a name that does not fit even on two lines", () => {
    const { label, warnings } = onPrinter({
      spec: "M4×10",
      name: "Extremely Long Product Name That Cannot Possibly Fit Here",
    });
    expect(label.lines[0]).toBe("M4x10");
    expect(label.lines[1]).toBe("EXTREMELY LONG");
    expect(label.lines[2]).toBe("PRODUCT NAM..");
    expect(label.truncated).toEqual([false, false, true]);
    expect(warnings).toHaveLength(1);
  });

  it("stands a first word longer than the line on its own, cut with ..", () => {
    const { label } = onPrinter({
      spec: "M4×10",
      name: "Polytetrafluoroethylene Washer",
    });
    expect(label.lines[1]).toBe("POLYTETRAFLUOROE..");
    expect(label.lines[2]).toBe("WASHER");
  });

  it("keeps the third line for the material or the quantity when either is set", () => {
    const long = { spec: "M4×10", name: "Stainless Button Head Screw" };
    expect(onPrinter({ ...long, material: "Steel" }).label.lines).toEqual([
      "M4x10",
      "STAINLESS BUTTON..",
      "STEEL",
    ]);
    expect(onPrinter({ ...long, labelQty: 10 }).label.lines).toEqual([
      "M4x10",
      "STAINLESS BUTTON..",
      "10 PCS",
    ]);
  });

  it("prints the bagged form with the quantity on the third line", () => {
    const { label, warnings } = onPrinter({
      spec: "M4×10",
      name: "BHCS Machine Screw",
      labelQty: 10,
    });
    expect(label.lines).toEqual(["M4x10", "BHCS MACHINE SCREW", "10 PCS"]);
    expect(label.truncated).toEqual([false, false, false]);
    expect(warnings).toEqual([]);
  });

  it("leaves a name that fits, and a part with no spec, as they were", () => {
    expect(
      onPrinter({ spec: "M3×5×4", name: "Heat-set insert" }).label.lines,
    ).toEqual(["M3x5x4", "HEAT-SET INSERT", ""]);
    // No spec: the name is the hero line, and the second line stays empty.
    expect(
      onPrinter({ name: "Assorted stainless steel zip ties" }).label.lines[1],
    ).toBe("");
  });

  it("does not flow a place's or a tool's lines this way", () => {
    const place = fitLabel({
      template: PLACE_TEMPLATE,
      text: placeLabel({
        name: "Box 03",
        pathTail: "A very long path tail that does not fit",
      }),
      qrPayload,
    });
    expect(place.lines[2]).toBe("");
    expect(place.truncated[1]).toBe(true);
  });
});

describe("partNameFits: whether a part's name prints whole", () => {
  const spec = { hasSpec: true, hasMaterial: false };

  it("with a size, the second line holds 18 characters and the third 13 when no material is there", () => {
    expect(partNameFits("BHCS Machine Screw", spec)).toBe(true);
    expect(partNameFits("Socket Head Cap Screw", spec)).toBe(true);
    // 18 on the second line, then "HEAT-INSERT NUT" (15) will not go on a third line of 13.
    expect(partNameFits("Threaded Brass Heat-Insert Nut", spec)).toBe(false);
    expect(partNameFits("X".repeat(19), spec)).toBe(false);
  });

  it("a material takes the third line, so the name has the second alone", () => {
    const withMaterial = { hasSpec: true, hasMaterial: true };
    expect(partNameFits("BHCS Machine Screw", withMaterial)).toBe(true);
    expect(partNameFits("Socket Head Cap Screw", withMaterial)).toBe(false);
  });

  it("with no size the name is the first line, which holds 13 characters", () => {
    const none = { hasSpec: false, hasMaterial: false };
    expect(partNameFits("Linear Bearing", none)).toBe(false);
    expect(partNameFits("Bearing Set", none)).toBe(true);
    expect(partNameFits("X".repeat(13), none)).toBe(true);
    expect(partNameFits("X".repeat(14), none)).toBe(false);
  });

  it("follows the glyph ratio, and refuses an empty name or one that prints as nothing", () => {
    expect(partNameFits("BHCS Machine Screw", spec, 0.6)).toBe(true);
    expect(
      partNameFits("X".repeat(18), { ...spec, hasMaterial: true }, 0.6),
    ).toBe(false);
    expect(partNameFits("", spec)).toBe(false);
    expect(partNameFits("内六角", spec)).toBe(false);
  });
});
