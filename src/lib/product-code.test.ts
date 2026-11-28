import { describe, expect, it } from "vitest";
import { partNameBudget, partNameFits } from "./labels";
import {
  canonicalProductCode,
  canonicalProductCodes,
  designationKey,
  extractDesignations,
  extractPackQty,
  extractProductCode,
  extractSpec,
  extractSpecs,
  filledByStoreLine,
  nameAndSpecToFill,
  nameFromProductLine,
  parseProductName,
  sameProductCode,
  specFromProductLine,
} from "./product-code";

describe("extractProductCode", () => {
  it.each([
    ["Heat-Insert Nut (20PCS) - AB012", "AB012"],
    ["(10PCS)AB030", "AB030"],
    ["B-ZC003", "B-ZC003"],
    ["Bambu Lab Hotend - B-ZC003", "B-ZC003"],
    ["AB012", "AB012"],
    ["Stainless Screw Set - ABC-12", "ABC-12"],
    ["Washer - ABC1D2", "ABC1D2"],
    ["Insert - AB012 (older - AB011)", "AB011"],
    // After a pack count, a bracket or a comma, and after a Model: or Part No: label.
    ["Insert 10pcs AB012", "AB012"],
    ["Insert 10 pcs/bag AB012", "AB012"],
    ["Insert Pack of 10 AB012", "AB012"],
    ["Insert (10PCS) AB012", "AB012"],
    ["Insert, AB012", "AB012"],
    ["Insert, Pack of 10, AB012", "AB012"],
    ["Insert Model: AB012", "AB012"],
    ["Insert Part No: AB012", "AB012"],
    ["Insert Part No. AB012", "AB012"],
    // The code opens the line and a thread or a size follows.
    ["AA175 M4x10 BHCS Machine Screw", "AA175"],
    ["B-AA175 M4x10 BHCS Machine Screw", "B-AA175"],
    // A code glued to its hyphen, after whitespace.
    ["M3x23 SHCS Machine Screw (10PCS) -AA003", "AA003"],
    ["Screw -AA003", "AA003"],
    // A code glued straight after a closing bracket or a pack token.
    ["M3 Aluminum Rod End Ball Joint (12PCS)-PJ001", "PJ001"],
    ["Foo 10PCS-AB012", "AB012"],
    ["Foo (10 pcs)-AB012", "AB012"],
    ["Foo [20PCS]-AB012", "AB012"],
  ])("%j -> %s", (text, code) => {
    expect(extractProductCode(text)).toBe(code);
  });

  it.each([
    "Heat-Insert Nut (20PCS)",
    "PLA Basic 1kg",
    "Bambu X1 Carbon",
    "M3x5x4 brass insert",
    "ab012 lower case",
    "A1 Mini",
    "TPU95A",
    "",
    // A hyphen that is part of a word is not a separator.
    "Belt GT2-AB012",
    "M3-AB012",
    "GT2-AB012",
    "DIN912 M3x10",
    "Belt 6mm-GT2-AB012",
  ])("finds nothing in %j", (text) => {
    expect(extractProductCode(text)).toBeNull();
  });

  it.each([
    // A part number at the end of a line is the part's, not the shop's: only a
    // separator, a bracket, a pack count or a Model: label makes it a code.
    "Stepper Driver TMC2209",
    "Connector XT60",
    "Micro Limit Switch KW10",
    "Timing Belt GT2",
    "Stainless Screw Set ABC-12",
    "Washer ABC1D2",
    "Stepper Driver TMC2209 (2PCS)",
    "Stepper Driver, TMC2209 Silent Module",
  ])("leaves a part number to the name: %j", (text) => {
    expect(extractProductCode(text)).toBeNull();
  });

  it("gives one product written two ways one name", () => {
    for (const [plain, counted] of [
      ["Stepper Driver TMC2209", "Stepper Driver TMC2209 (2PCS)"],
      ["Connector XT60", "Connector XT60 (5PCS)"],
      ["Micro Limit Switch KW10", "Micro Limit Switch KW10 (5PCS)"],
      ["Timing Belt GT2", "Timing Belt GT2 (2PCS)"],
    ] as const) {
      expect(nameFromProductLine(counted), counted).toBe(plain);
    }
  });

  it.each([
    // A belt profile and a standard at the start of a descriptive name are not shop codes.
    "GT2 belt",
    "DIN912 M3x10",
    "GT2 timing belt 6mm",
    "ISO7380 button head screw",
  ])("does not read a code that opens a description: %j", (text) => {
    expect(extractProductCode(text)).toBeNull();
  });

  it.each([
    ["GT2 belt - AB012", "AB012"],
    ["DIN912 M3x10 (ABC-12)", "ABC-12"],
    ["Pulley: GT2", "GT2"],
    ["Belt | XY34", "XY34"],
    ["Belt #XY34", "XY34"],
  ])("reads a code that follows a separator or closes the name: %j", (text, code) => {
    expect(extractProductCode(text)).toBe(code);
  });
});

describe("extractPackQty", () => {
  it.each([
    ["Heat-Insert Nut (20PCS) - AB012", 20],
    ["(10PCS)AB030", 10],
    ["Screws 20 pcs", 20],
    ["Screws 20pcs", 20],
    ["Screws 5 pc", 5],
    ["Washers x20", 20],
    ["Washers (x50)", 50],
    ["Pack of 100 pieces", 100],
  ])("%j -> %s", (text, qty) => {
    expect(extractPackQty(text)).toBe(qty);
  });

  it.each([
    "M3x5x4 insert",
    "B-ZC003",
    "Bambu X1 Carbon",
    "PLA 1kg",
    "0 pcs",
    "",
  ])("finds nothing in %j", (text) => {
    expect(extractPackQty(text)).toBeNull();
  });

  it.each([
    "Hex bolt M5 x 16",
    "Socket cap screw M3 x 20",
    "Spring 0.5 x 10 x 20",
    "Plate 40 x 20",
    "Rod 6x2.5 x 100",
    "Screw M3 x20",
  ])("does not read a dimension as a pack size: %j", (text) => {
    expect(extractPackQty(text)).toBeNull();
  });

  it.each([
    ["Hex bolt M5 x 16 - x50", 50],
    ["M3 x 5 washers x 100", 100],
    ["Washers (x 25)", 25],
  ])("still reads an x-count after the size: %j", (text, qty) => {
    expect(extractPackQty(text)).toBe(qty);
  });
});

describe("parseProductName", () => {
  it("returns both parts", () => {
    expect(parseProductName("Heat-Insert Nut (20PCS) - AB012")).toEqual({
      productCode: "AB012",
      packQty: 20,
    });
    expect(parseProductName("plain")).toEqual({
      productCode: null,
      packQty: null,
    });
  });
});

describe("canonicalProductCode", () => {
  it.each([
    ["AB012", "AB012"],
    ["B-AB012", "AB012"],
    ["b-ab012", "AB012"],
    ["  b-ZC003 ", "ZC003"],
    ["B-ZC003", "ZC003"],
    ["ABC-12", "ABC-12"],
    ["B-ABC-12", "ABC-12"],
    // Not a leading letter and hyphen, or what follows is not a code.
    ["AB-12", "AB-12"],
    ["B-1", "B-1"],
    ["B-12", "B-12"],
    ["B-A1", "B-A1"],
    ["", ""],
  ])("%j -> %j", (code, canonical) => {
    expect(canonicalProductCode(code)).toBe(canonical);
  });

  it("makes the bag's two printed forms one code", () => {
    expect(sameProductCode("B-AB012", "AB012")).toBe(true);
    expect(sameProductCode("ab012", "B-AB012")).toBe(true);
    expect(sameProductCode("AB012", "AB011")).toBe(false);
  });

  it("lists canonical codes once each, in order, without blanks", () => {
    expect(
      canonicalProductCodes([
        "B-AB012",
        null,
        "AB012",
        " ",
        "zh083",
        undefined,
      ]),
    ).toEqual(["AB012", "ZH083"]);
  });
});

describe("extractSpec", () => {
  it.each([
    ["M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012", "M3x5x4"],
    ["Round Nut M3×5×4", "M3×5×4"],
    ["M2.5x4x4 Round Nut", "M2.5x4x4"],
    ["Hex bolt M6 x 20", "M6 x 20"],
    ['1/4"-8x8 Brass Knurled Heat-Insert Nut (10PCS)AB030', '1/4"-8x8'],
    ["Spacer 6x3mm", "6x3mm"],
    ["Washer M4", "M4"],
    // A diameter prefix is not part of the size.
    ["D5x2 mm Round Magnet (20PCS) - CA003", "5x2 mm"],
    ["Dowel Pin D3x1 mm", "3x1 mm"],
    ["d5x2 magnet", "5x2"],
  ])("%j -> %j", (text, spec) => {
    expect(extractSpec(text)).toBe(spec);
  });

  it.each([
    "Heat-Insert Nut (20PCS) - AB012",
    "GT2 belt",
    "PLA Basic 1kg",
    "",
    "D5 bolt",
    "ID5 rod",
  ])("finds no size in %j", (text) => {
    expect(extractSpec(text)).toBeNull();
  });

  it("lists every size in order", () => {
    expect(extractSpecs("M3x5x4 and M4x6x6")).toEqual(["M3x5x4", "M4x6x6"]);
    expect(extractSpec(null)).toBeNull();
  });
});

describe("extractDesignations", () => {
  it.each([
    ["Steel Deep Groove Ball Bearings - 6202ZZ (2PCS) - EA039", ["6202ZZ"]],
    ["6202ZZ bearing", ["6202ZZ"]],
    ["608-2RS bearing", ["608-2RS"]],
    ["608 2RS bearing", []],
    ["Miniature Plane Thrust Ball Bearing F4-10M", ["F4-10M"]],
    ["MR126ZZ bearing", ["MR126ZZ"]],
    ["625zz", ["625zz"]],
    ["6202ZZ and 6000-2RS", ["6202ZZ", "6000-2RS"]],
  ])("%j -> %j", (text, found) => {
    expect(extractDesignations(text)).toEqual(found);
  });

  it.each([
    // A size, a shop code, a pack count, a length and a standard are not designations.
    "M3x5x4 Round Nut",
    "Heat-Insert Nut (20PCS) - AB012",
    "Spring 0.5x5x20 mm (100PCS)",
    "Rod 1000mm",
    "6x3mm spacer",
    "GT2 belt",
    "DIN912 M3x10",
    "",
  ])("finds none in %j", (text) => {
    expect(extractDesignations(text)).toEqual([]);
  });

  it("compares by key, whatever the hyphen and case", () => {
    expect(designationKey("608-2RS")).toBe(designationKey("6082rs"));
    expect(designationKey("F4-10M")).toBe("F410M");
  });
  it("handles null", () => {
    expect(extractDesignations(null)).toEqual([]);
  });
});

describe("nameFromProductLine and specFromProductLine", () => {
  type Row = [
    line: string,
    material: string | null,
    name: string | null,
    spec: string | null,
  ];
  const rows: Row[] = [
    // The two bags.
    [
      "M4x10 BHCS Machine Screw (10PCS) - AA175",
      null,
      "BHCS Machine Screw",
      "M4x10",
    ],
    [
      "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
      "Brass",
      "Heat-Insert Nut",
      "M3x5x4",
    ],
    [
      "Round Threaded Brass Heat-Insert Nut M3x5x4 (20PCS) - AB012",
      "Brass",
      "Heat-Insert Nut",
      "M3x5x4",
    ],
    // Without a material the name has two label lines, so it prints whole.
    ["Hex Socket Cap Screw M3x23", null, "Hex Socket Cap Screw", "M3x23"],
    // A line that fits is kept whole, with its words and their case.
    [
      "M3x12 BHCS Machine Screw (10PCS) - AA163",
      null,
      "BHCS Machine Screw",
      "M3x12",
    ],
    ["M3 Hex Nut (100PCS) - AA001", "Steel", "Hex Nut", "M3"],
    ["M5x16 SHCS", null, "SHCS", "M5x16"],
    ["Round Magnet D6x3 (50 pcs)", null, "Round Magnet", "6x3"],
    [
      "1/4''-8x8 Round Threaded Brass Heat-Insert Nut (10PCS)AB030",
      "Brass",
      "Heat-Insert Nut",
      "1/4''-8x8",
    ],
    // The store's wording for a variant: the product, a dash, then the variant's own line.
    [
      "Round Threaded Brass Heat-Insert Nut - M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
      "Brass",
      "Heat-Insert Nut",
      "M3x5x4",
    ],
    // Too long: the material goes first. A name that still does not fit is
    // kept whole (the label cuts it and says so), never cut down to its last words.
    [
      "Stainless Steel Socket Head Cap Screw M5x20",
      "Stainless steel",
      "Socket Head Cap Screw",
      "M5x20",
    ],
    [
      "Stainless Steel Button Head Screw M3x8",
      "Stainless Steel",
      "Button Head Screw",
      "M3x8",
    ],
    ["Brass Knurled Round Nut M3", "Brass", "Knurled Round Nut", "M3"],
    ["Brass Knurled Round Nut M3", null, "Brass Knurled Round Nut", "M3"],
    // A material the name does not print is not removed, and a long name is cut at a word boundary.
    [
      "Heavy Duty Black Zinc Plated Hex Nut M6",
      "Steel",
      "Heavy Duty Black Zinc Plated Hex Nut",
      "M6",
    ],
    // Bearings: the designation is the spec when the line has no size.
    ["608ZZ Ball Bearing (10PCS)", null, "Ball Bearing", "608ZZ"],
    [
      "Steel Deep Groove Ball Bearings - 6202ZZ (2PCS) - EA039",
      "Steel",
      "Deep Groove Ball Bearings",
      "6202ZZ",
    ],
    ["Ball Bearing 608-2RS", null, "Ball Bearing", "608-2RS"],
    // A designation that does not open the line stays in the name when the line has a size.
    // A designation that opens the line is the spec, before a plain dimension.
    ["6202ZZ Bearing 15x35x11", null, "Bearing", "6202ZZ"],
    // No size.
    ["Zip Ties (100PCS)", null, "Zip Ties", null],
    // No size: the first line of the label holds 13 characters, but a name is
    // not cut down to fit it: "Compression" tells it from "Extension".
    ["Compression Spring - AB099", null, "Compression Spring", null],
    ["PLA Basic 1kg", null, "PLA Basic 1kg", null],
    ["Heat-Insert Nut", null, "Heat-Insert Nut", null],
    ["Hinge Pin", null, "Hinge Pin", null],
    // A word longer than the line stands alone, whole.
    ["Polytetrafluoroethylene", null, "Polytetrafluoroethylene", null],
    [
      "Polytetrafluoroethylene Washer",
      null,
      "Polytetrafluoroethylene Washer",
      null,
    ],
    // Nothing left, or nothing odd to name: no name, so the caller falls back.
    ["", null, null, null],
    ["   ", null, null, null],
    ["M3x5 (20PCS) - AB012", null, null, "M3x5"],
    ["(10PCS)AB030", null, null, null],
    ["AB012", null, null, null],
    ["20PCS", null, null, null],
    ["- / : ()", null, null, null],
    ["12345", null, null, null],
  ];

  it.each(
    rows,
  )("%j (material %j) -> name %j, spec %j", (line, material, name, spec) => {
    expect(nameFromProductLine(line, { material })).toBe(name);
    expect(specFromProductLine(line)).toBe(spec);
  });

  it("gives a name the label prints whole, and when none does, the whole line (the label cuts it and says so)", () => {
    const cut: string[] = [];
    for (const [line, material] of rows) {
      const name = nameFromProductLine(line, { material });
      if (name === null || !name.includes(" ")) continue;
      const fits = partNameFits(name, {
        hasSpec: specFromProductLine(line) !== null,
        hasMaterial: material !== null,
      });
      if (!fits) cut.push(`${line} -> ${name}`);
    }
    // Only a long true name is left to the label's cut: never a fragment.
    // These are the whole line, with the material left out when it is known.
    expect(cut).toEqual([
      "Stainless Steel Socket Head Cap Screw M5x20 -> Socket Head Cap Screw",
      "Heavy Duty Black Zinc Plated Hex Nut M6 -> Heavy Duty Black Zinc Plated Hex Nut",
      "Steel Deep Groove Ball Bearings - 6202ZZ (2PCS) - EA039 -> Deep Groove Ball Bearings",
      "Compression Spring - AB099 -> Compression Spring",
      "Heat-Insert Nut -> Heat-Insert Nut",
      "Polytetrafluoroethylene Washer -> Polytetrafluoroethylene Washer",
    ]);
    expect(partNameBudget()).toBe(18);
  });

  it("keeps the printed words and their case, in their order", () => {
    for (const [line, material] of rows) {
      const name = nameFromProductLine(line, { material });
      if (!name) continue;
      // Every word of the name is a word of the line, in the same order.
      const printed = line.split(/[\s,()]+/).filter(Boolean);
      let at = 0;
      for (const word of name.split(" ")) {
        const found = printed.indexOf(word, at);
        expect(found, `${line} -> ${name}: ${word}`).toBeGreaterThanOrEqual(0);
        at = found + 1;
      }
    }
  });

  it("handles null, undefined and an unknown material", () => {
    expect(nameFromProductLine(null)).toBeNull();
    expect(nameFromProductLine(undefined)).toBeNull();
    expect(specFromProductLine(null)).toBeNull();
    expect(specFromProductLine(undefined)).toBeNull();
    expect(
      nameFromProductLine("M4x10 BHCS Machine Screw (10PCS) - AA175", {
        material: "Brass",
      }),
    ).toBe("BHCS Machine Screw");
    expect(
      nameFromProductLine("M4x10 BHCS Machine Screw (10PCS) - AA175", {
        material: "  ",
      }),
    ).toBe("BHCS Machine Screw");
  });

  it("does not take a material that is only part of another word", () => {
    expect(
      nameFromProductLine("Steelworks Hex Nut Assortment Kit M3", {
        material: "Steel",
      }),
    ).toBe("Steelworks Hex Nut Assortment Kit");
  });
});

describe("nameAndSpecToFill after an earlier match", () => {
  const first = "M4x10 BHCS Machine Screw (10PCS) - AA175";
  const second = "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012";

  it("replaces a name and size the earlier line filled", () => {
    expect(
      nameAndSpecToFill(
        { name: "BHCS Machine Screw", spec: "M4x10" },
        second,
        first,
      ),
    ).toEqual({ name: "Brass Heat-Insert Nut", spec: "M3x5x4" });
  });

  it("keeps what the owner typed or changed since", () => {
    expect(
      nameAndSpecToFill({ name: "Screws", spec: "M4x10" }, second, first),
    ).toEqual({ spec: "M3x5x4" });
    expect(
      nameAndSpecToFill(
        { name: "BHCS Machine Screw", spec: "M4" },
        second,
        first,
      ),
    ).toEqual({ name: "Brass Heat-Insert Nut" });
    expect(
      nameAndSpecToFill({ name: "Screws", spec: "M4" }, second, first),
    ).toEqual({});
  });

  it("without an earlier line, or with one that filled nothing, keeps what is there", () => {
    expect(
      nameAndSpecToFill({ name: "BHCS Machine Screw", spec: "M4x10" }, second),
    ).toEqual({});
    expect(
      nameAndSpecToFill(
        { name: "BHCS Machine Screw", spec: "M4x10" },
        second,
        "Hex Nut M3",
      ),
    ).toEqual({});
  });

  it("says which fields an earlier line filled", () => {
    expect(
      filledByStoreLine({ name: "BHCS Machine Screw", spec: "M4x10" }, first),
    ).toEqual({ name: true, spec: true });
    expect(
      filledByStoreLine({ name: "bhcs machine screw ", spec: "M4" }, first),
    ).toEqual({ name: true, spec: false });
    expect(filledByStoreLine({ name: "", spec: "" }, first)).toEqual({
      name: false,
      spec: false,
    });
    expect(filledByStoreLine({ name: "Screws", spec: null }, null)).toEqual({
      name: false,
      spec: false,
    });
  });
});

describe("nameAndSpecToFill", () => {
  const line = "M4x10 BHCS Machine Screw (10PCS) - AA175";

  it("gives an empty name and an empty size", () => {
    expect(nameAndSpecToFill({}, line)).toEqual({
      name: "BHCS Machine Screw",
      spec: "M4x10",
    });
    expect(
      nameAndSpecToFill({ name: null, spec: "  ", material: null }, line),
    ).toEqual({ name: "BHCS Machine Screw", spec: "M4x10" });
  });

  it("never replaces what is there", () => {
    expect(nameAndSpecToFill({ name: "My screws", spec: null }, line)).toEqual({
      spec: "M4x10",
    });
    expect(nameAndSpecToFill({ name: null, spec: "M4" }, line)).toEqual({
      name: "BHCS Machine Screw",
    });
    expect(nameAndSpecToFill({ name: "a", spec: "b" }, line)).toEqual({});
  });

  it("gives nothing for a line that has none", () => {
    expect(nameAndSpecToFill({}, null)).toEqual({});
    expect(nameAndSpecToFill({}, "")).toEqual({});
    expect(nameAndSpecToFill({}, "(10PCS) - AA175")).toEqual({});
  });

  it("leaves the material out of a name that is too long, as the reading does", () => {
    const long = "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012";
    expect(nameAndSpecToFill({ material: "Brass" }, long)).toEqual({
      name: nameFromProductLine(long, { material: "Brass" }),
      spec: "M3x5x4",
    });
  });
});
