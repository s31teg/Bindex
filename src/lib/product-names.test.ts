import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRINTER_GLYPH_WIDTH_RATIO,
  fitLabel,
  PART_TEMPLATE,
  partLabel,
  partNameFits,
} from "./labels";
import {
  asciiForms,
  extractPackQty,
  extractSpecs,
  nameAndSpecToFill,
  nameFromProductLine,
  specFromProductLine,
} from "./product-code";

/**
 * The item's name and size from a printed product line, line by line: the
 * name and spec expected under the rule in the comment of
 * `nameFromProductLine`. The first rows are the reviewers' probe lines; the later ones add
 * the Chinese, full-width and upper-case writings.
 */
type Row = [
  line: string,
  material: string | null,
  name: string | null,
  spec: string | null,
];

const ROWS: Row[] = [
  [
    "M4x10 BHCS Machine Screw (10PCS) - AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4X10 BHCS MACHINE SCREW (10PCS) - AA175",
    null,
    "BHCS MACHINE SCREW",
    "M4X10",
  ],
  [
    "M4 x 10 BHCS Machine Screw (10PCS) - AA175",
    null,
    "BHCS Machine Screw",
    "M4 x 10",
  ],
  [
    "M4×10 BHCS Machine Screw (10PCS) - AA175",
    null,
    "BHCS Machine Screw",
    "M4×10",
  ],
  [
    "AA175 - M4x10 BHCS Machine Screw (10PCS)",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw (10PCS) - AA175 内六角圆头螺丝",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw (10PCS) - AA175 M4x10 圆头内六角螺丝 10个",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw, 10PCS, AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  ["M4x10 BHCS Machine Screw 10pcs AA175", null, "BHCS Machine Screw", "M4x10"],
  ["M4x10 BHCS Machine Screw x10 - AA175", null, "BHCS Machine Screw", "M4x10"],
  ["M4x10 BHCS Machine Screw", null, "BHCS Machine Screw", "M4x10"],
  ["BHCS Machine Screw M4x10", null, "BHCS Machine Screw", "M4x10"],
  [
    "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
    "Brass",
    "Heat-Insert Nut",
    "M3x5x4",
  ],
  [
    "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
    null,
    "Brass Heat-Insert Nut",
    "M3x5x4",
  ],
  [
    "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012 黄铜热熔螺母",
    "Brass",
    "Heat-Insert Nut",
    "M3x5x4",
  ],
  [
    "M3 x 5 x 4 Round Threaded Brass Heat-Insert Nut (20 PCS) - AB012",
    "Brass",
    "Heat-Insert Nut",
    "M3 x 5 x 4",
  ],
  [
    "M2.5x6 SHCS Socket Head Cap Screw (20PCS) - AA050",
    null,
    "SHCS Socket Head Cap Screw",
    "M2.5x6",
  ],
  [
    "M3x8 Socket Head Cap Screw, Stainless Steel (50PCS)",
    "Stainless steel",
    "Socket Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 Socket Head Cap Screw, Stainless Steel (50PCS)",
    null,
    "Socket Head Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 Stainless Steel Socket Head Cap Screw",
    "Stainless steel",
    "Socket Cap Screw",
    "M3x8",
  ],
  [
    "M3x16 Countersunk Head Screw Hex Socket (20PCS)",
    null,
    "Countersunk Screw Hex Socket",
    "M3x16",
  ],
  [
    "M3x10 Flat Head Torx Screw T10 (25PCS)",
    null,
    "Flat Head Torx Screw T10",
    "M3x10",
  ],
  [
    "M4x12 Pan Head Phillips Screw PH2",
    null,
    "Pan Head Phillips Screw",
    "M4x12",
  ],
  ["M5x20 Hex Head Bolt DIN 933 A2", null, "Hex Head Bolt DIN 933 A2", "M5x20"],
  [
    "M3x6 FHCS Flat Head Cap Screw (10PCS) - AA090",
    null,
    "FHCS Flat Head Cap Screw",
    "M3x6",
  ],
  ["M3 Hex Nut (100PCS) - AA001", "Steel", "Hex Nut", "M3"],
  ["M3 Nylon Lock Nut (50PCS)", null, "Nylon Lock Nut", "M3"],
  ["M4 Nyloc Nut DIN 985 (25PCS) - AA210", null, "Nyloc Nut DIN 985", "M4"],
  ["M3 Square Nut (20PCS)", null, "Square Nut", "M3"],
  ["M3 T-Nut for 2020 Profile (10PCS)", null, "T-Nut for 2020 Profile", "M3"],
  ["M3 Flat Washer (100PCS)", null, "Flat Washer", "M3"],
  ["M3x7x0.5 Flat Washer (100PCS)", null, "Flat Washer", "M3x7x0.5"],
  ["M5 Spring Lock Washer", null, "Spring Lock Washer", "M5"],
  ["M3x4x5 Knurled Brass Insert (50PCS)", "Brass", "Knurled Insert", "M3x4x5"],
  ["M3x5.7 Heat Set Insert (100PCS)", null, "Heat Set Insert", "M3x5.7"],
  ["608ZZ Ball Bearing (10PCS)", null, "Ball Bearing", "608ZZ"],
  [
    "608-2RS Deep Groove Ball Bearing 8x22x7mm (4PCS)",
    null,
    "Deep Groove Ball Bearing",
    "608-2RS",
  ],
  ["MR85ZZ Miniature Bearing 5x8x2.5", null, "Miniature Bearing", "MR85ZZ"],
  ["LM8UU Linear Bearing (4PCS) - BA020", null, "Linear Bearing", "LM8UU"],
  ["F623ZZ Flanged Bearing 3x10x4 (10PCS)", null, "Flanged Bearing", "F623ZZ"],
  ["Neodymium Magnet 6x3 mm (50PCS)", null, "Neodymium Magnet", "6x3 mm"],
  ["Round Magnet 6x3 mm N52 (20PCS)", null, "Round Magnet N52", "6x3 mm"],
  ["6x3mm Disc Magnet N52 (50PCS)", null, "Disc Magnet N52", "6x3mm"],
  [
    "Compression Spring 0.5x5x20mm (10PCS)",
    null,
    "Compression Spring",
    "0.5x5x20mm",
  ],
  ["Extension Spring 0.6x6x30 (5PCS)", null, "Extension Spring", "0.6x6x30"],
  ["O-Ring 10x1.5 NBR (50PCS)", null, "O-Ring NBR", "10x1.5"],
  ["NBR O-Ring 10x1.5mm (50PCS)", "NBR", "NBR O-Ring", "10x1.5mm"],
  ["PTFE Tube 4x2.5mm 1m", null, "PTFE Tube", "4x2.5mm"],
  ["PTFE Tube 4x2mm (1m) - FA010", null, "PTFE Tube", "4x2mm"],
  [
    "Capricorn PTFE Bowden Tube 1.75mm 1m",
    null,
    "Capricorn PTFE Bowden Tube",
    "1.75mm",
  ],
  ["GT2 Timing Belt 6mm (5m)", null, "GT2 Timing Belt", "6mm"],
  ["GT2 Belt 6mm Width 2m", null, "GT2 Belt", "6mm Width"],
  ["GT2 20T Pulley 5mm Bore", null, "GT2 20T Pulley", "5mm Bore"],
  ["20T GT2 Pulley 5mm Bore (2PCS)", null, "20T GT2 Pulley", "5mm Bore"],
  ["GT2 Idler Pulley 20T 5mm Bore", null, "GT2 Idler Pulley 20T", "5mm Bore"],
  ["Linear Rod 8mm x 400mm", null, "Linear Rod", "8mm x 400mm"],
  ["Smooth Rod 8x400mm Chrome", null, "Smooth Rod Chrome", "8x400mm"],
  ["10K NTC Thermistor 100K (5PCS)", null, "10K NTC Thermistor", "100K"],
  ["100K NTC 3950 Thermistor (5PCS)", null, "NTC 3950 Thermistor", "100K"],
  [
    "24V 40W Heater Cartridge 6x20mm",
    null,
    "24V 40W Heater Cartridge",
    "6x20mm",
  ],
  ["4010 Axial Fan 24V", null, "Axial Fan", null],
  [
    "JST-XH 2.54mm Connector Kit (230PCS)",
    null,
    "JST-XH Connector Kit",
    "2.54mm",
  ],
  ["Micro Limit Switch KW10 (5PCS)", null, "Switch KW10", null],
  ["NEMA 17 Stepper Motor 42-40", null, "Stepper Motor", null],
  ["0.4mm Hardened Steel Nozzle", "Hardened steel", "Nozzle", "0.4mm"],
  [
    "Hardened Steel Nozzle 0.4mm - FAA012",
    null,
    "Hardened Steel Nozzle",
    "0.4mm",
  ],
  ["Bambu Lab Hotend 0.4mm", null, "Bambu Lab Hotend", "0.4mm"],
  ["M3x5x4 (20PCS) - AB012", null, null, "M3x5x4"],
  ["CABLE TIE 100X2.5MM (100PCS)", null, "CABLE TIE", "100X2.5MM"],
  ["Zip Ties 2.5x100mm (100PCS)", null, "Zip Ties", "2.5x100mm"],
  ["Heat Shrink Tube Assortment (530PCS)", null, "Assortment", null],
  ["Wago 221-413 Lever Connector (10PCS)", null, "Connector", null],
  [
    "Spring Steel PEI Sheet 235x235mm",
    null,
    "Spring Steel PEI Sheet",
    "235x235mm",
  ],
  ["Hex Key Set 1.5-10mm (9PCS)", null, "Hex Key Set", "1.5-10mm"],
  ["M3 Brass Standoff M3x10+6 (20PCS)", "Brass", "Brass Standoff", "M3x10+6"],
  [
    "M3x10 Brass Hex Standoff Female-Female (20PCS)",
    "Brass",
    "Hex Standoff",
    "M3x10",
  ],
  ["Silicone Thermal Pad 1mm", null, "Silicone Thermal Pad", "1mm"],
  [
    "Ender 3 Bed Spring Yellow 8x25mm (4PCS)",
    null,
    "Ender 3 Bed Spring Yellow",
    "8x25mm",
  ],
  [
    "Button Head Socket Cap Screw M4x10 (10PCS) - AA175",
    null,
    "Button Head Socket Cap Screw",
    "M4x10",
  ],
  ["M4-0.7x10 Button Head Screw", null, "Button Head Screw", "M4-0.7x10"],
  ['#6-32 x 1/2" Machine Screw', null, "Machine Screw", '#6-32 x 1/2"'],
  [
    '1/4-20 x 1" Socket Head Cap Screw',
    null,
    "Socket Head Cap Screw",
    '1/4-20 x 1"',
  ],
  ["M3 Heat-Insert Nut M3x5x4", null, "Heat-Insert Nut", "M3x5x4"],
  [
    "Round Threaded Brass Heat-Insert Nut - M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
    "Brass",
    "Heat-Insert Nut",
    "M3x5x4",
  ],
  [
    "M4x10 BHCS Machine Screw - (10PCS) - AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw (10PCS)-AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw【10PCS】AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw （10PCS） - AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "Model: B-AA175 M4x10 BHCS Machine Screw (10PCS) - AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  ["Model: B-AA175", null, null, null],
  ["MakerWorld", null, "MakerWorld", null],
  ["圆头内六角螺丝 M4x10 (10PCS)", null, null, "M4x10"],
  ["M4x10 圆头内六角螺丝", null, null, "M4x10"],
  [
    "M4x10 BHCS Machine Screw (10PCS) - AA175 / 圆头内六角螺丝 (10个)",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "BHCS Machine Screw - M4x10 - 10PCS - AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw (Pack of 10) - AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw 10 pcs/bag AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4 x 10mm BHCS Machine Screw (10PCS) - AA175",
    null,
    "BHCS Machine Screw",
    "M4 x 10mm",
  ],
  ["M4x10mm BHCS Machine Screw", null, "BHCS Machine Screw", "M4x10mm"],
  ["BHCS M4x10 Machine Screw (10PCS)", null, "BHCS Machine Screw", "M4x10"],
  [
    "M4x10 Button Head Hex Socket Machine Screw (10PCS) - AA175",
    null,
    "Button Hex Socket Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw (10个) - AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  ["M4x10 BHCS Machine Screw 10个 AA175", null, "BHCS Machine Screw", "M4x10"],
  [
    "M4x10 BHCS Machine Screw【10个】AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "Ｍ４ｘ１０ BHCS Machine Screw （１０PCS） － AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M3X8 SOCKET HEAD CAP SCREW, STAINLESS STEEL (50PCS)",
    null,
    "SOCKET HEAD CAP SCREW",
    "M3X8",
  ],
  [
    "M4X10 BHCS MACHINE SCREW (10PCS) - AA175 内六角",
    null,
    "BHCS MACHINE SCREW",
    "M4X10",
  ],
  ["M3x10 Flat Head Torx Screw 内六角", null, "Flat Head Torx Screw", "M3x10"],
  [
    "M4x10mm Socket Head Cap Screw (Pack of 10)",
    null,
    "Socket Head Cap Screw",
    "M4x10mm",
  ],
  ["Cable Tie 100x2.5 MM (100PCS)", null, "Cable Tie", "100x2.5 MM"],
  ["Cable Tie 100 X 2.5 MM", null, "Cable Tie", "100 X 2.5 MM"],
  [
    "Part No: AA175 M4x10 BHCS Machine Screw",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "AA175 - M4x10 BHCS Machine Screw (10PCS)",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M3x8 Socket Head Cap Screw (50PCS)",
    "Stainless steel",
    "Socket Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 Flat Head Cap Screw (50PCS)",
    "Stainless steel",
    "Flat Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 Button Head Cap Screw (50PCS)",
    "Stainless steel",
    "Button Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 FHCS Flat Head Cap Screw (50PCS)",
    "Stainless steel",
    "FHCS Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 SHCS Socket Head Cap Screw (50PCS)",
    "Stainless steel",
    "SHCS Cap Screw",
    "M3x8",
  ],
  ["M3x8 Pan Head Screw (50PCS)", "Stainless steel", "Pan Head Screw", "M3x8"],
  [
    "M3x8 Button Head Socket Cap Screw (50PCS)",
    "Stainless steel",
    "Button Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 BHCS Button Head Cap Screw (50PCS)",
    "Stainless steel",
    "BHCS Cap Screw",
    "M3x8",
  ],
  [
    "Stainless Steel Socket Head Cap Screw M5x20",
    "Stainless steel",
    "Socket Cap Screw",
    "M5x20",
  ],
  ["Hex Socket Cap Screw M3x23", null, "Hex Socket Cap Screw", "M3x23"],
  [
    "Zinc Plated Steel Hex Bolt with Washer M6x30",
    "Steel",
    "Plated Hex Bolt",
    "M6x30",
  ],
  [
    "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
    null,
    "Brass Heat-Insert Nut",
    "M3x5x4",
  ],
  ["608ZZ Ball Bearing", null, "Ball Bearing", "608ZZ"],
  ["6202ZZ Bearing 15x35x11", null, "Bearing", "6202ZZ"],
  ["304SS Hex Nut M3", null, "304SS Hex Nut", "M3"],
  ["Compression Spring - AB099", null, "Spring", null],
  ["Polytetrafluoroethylene Washer", null, "Washer", null],
  ["Polytetrafluoroethylene", null, "Polytetrafluoroethylene", null],
];

describe("names and sizes from printed product lines", () => {
  it.each(
    ROWS,
  )("%j (material %j) gives name %j and size %j", (line, material, name, spec) => {
    expect(nameFromProductLine(line, { material })).toBe(name);
    expect(specFromProductLine(line)).toBe(spec);
  });

  it("gives a name that prints whole on the label, a word longer than the line apart", () => {
    for (const [line, material, name, spec] of ROWS) {
      if (name === null || !name.includes(" ")) continue;
      expect(
        partNameFits(name, {
          hasSpec: spec !== null,
          hasMaterial: material !== null,
        }),
        `${line} -> ${name}`,
      ).toBe(true);
    }
  });

  it("keeps the printed words, their case and their order", () => {
    for (const [line, , name] of ROWS) {
      if (!name) continue;
      const printed = asciiForms(line)
        .split(/[\s,()]+/)
        .filter(Boolean);
      let at = 0;
      for (const word of name.split(" ")) {
        const found = printed.indexOf(word, at);
        expect(found, `${line} -> ${name}: ${word}`).toBeGreaterThanOrEqual(0);
        at = found + 1;
      }
    }
  });

  it("never leaves a size, a pack count or a code in the name", () => {
    for (const [line, , name] of ROWS) {
      if (!name) continue;
      expect(name, line).not.toMatch(/\d\s?(?:pcs|PCS)|\b[A-Z]{2}\d{3}\b/);
      expect(extractSpecs(name), `${line} -> ${name}`).toEqual([]);
    }
  });

  it("gives no non-ASCII letter of another script", () => {
    for (const [line, , name, spec] of ROWS) {
      expect(`${name ?? ""}${spec ?? ""}`, line).not.toMatch(
        /[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/,
      );
    }
  });
});

describe("two parts that differ in head type or designation get two names", () => {
  const pairs: [a: string, b: string, material: string | null][] = [
    [
      "M2.5x6 SHCS Socket Head Cap Screw (20PCS) - AA050",
      "M3x6 FHCS Flat Head Cap Screw (10PCS) - AA090",
      null,
    ],
    [
      "M2.5x6 SHCS Socket Head Cap Screw (20PCS) - AA050",
      "M3x6 FHCS Flat Head Cap Screw (10PCS) - AA090",
      "Stainless steel",
    ],
    [
      "M3x8 Socket Head Cap Screw (50PCS)",
      "M3x8 Flat Head Cap Screw (50PCS)",
      "Stainless steel",
    ],
    [
      "M3x8 Socket Head Cap Screw (50PCS)",
      "M3x8 Button Head Cap Screw (50PCS)",
      "Stainless steel",
    ],
    [
      "M3x8 Button Head Socket Cap Screw (50PCS)",
      "M3x8 Socket Head Cap Screw (50PCS)",
      "Stainless steel",
    ],
    [
      "Button Head Socket Cap Screw M4x10 (10PCS) - AA175",
      "Socket Head Cap Screw M4x10 (10PCS) - AA176",
      null,
    ],
    ["M3 T-Nut for 2020 Profile", "M3 T-Nut for 3030 Profile", null],
    ["608ZZ Ball Bearing (10PCS)", "6202ZZ Ball Bearing (10PCS)", null],
  ];

  it.each(pairs)("%j and %j (material %j)", (a, b, material) => {
    const first = {
      name: nameFromProductLine(a, { material }),
      spec: specFromProductLine(a),
    };
    const second = {
      name: nameFromProductLine(b, { material }),
      spec: specFromProductLine(b),
    };
    expect(first).not.toEqual(second);
    if (first.spec === second.spec) expect(first.name).not.toBe(second.name);
  });
});

describe("the owner's bag", () => {
  const bag = "M4x10 BHCS Machine Screw (10PCS) - AA175";

  it("gives the name and size on the label, with or without the Chinese line", () => {
    for (const line of [
      bag,
      `${bag} 内六角圆头螺丝`,
      `${bag} M4x10 圆头内六角螺丝 10个`,
      "M4X10 BHCS MACHINE SCREW (10PCS) - AA175",
    ]) {
      const name = nameFromProductLine(line);
      const spec = specFromProductLine(line);
      expect(name?.toUpperCase(), line).toBe("BHCS MACHINE SCREW");
      expect(spec?.toUpperCase(), line).toBe("M4X10");
      const label = fitLabel({
        template: PART_TEMPLATE,
        text: partLabel({ name: name ?? "", spec }),
        qrPayload: "",
        options: { glyphWidthRatio: DEFAULT_PRINTER_GLYPH_WIDTH_RATIO },
      });
      expect(label.lines.slice(0, 2), line).toEqual([
        spec?.toUpperCase().replace("X", "X"),
        "BHCS MACHINE SCREW",
      ]);
      expect(label.truncated.some(Boolean)).toBe(false);
    }
  });

  it("keeps the heat-insert nut whole in its name", () => {
    const line = "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012";
    const name = nameFromProductLine(line, { material: "Brass" });
    expect(name).toBe("Heat-Insert Nut");
    expect(partNameFits(name ?? "", { hasSpec: true, hasMaterial: true })).toBe(
      true,
    );
  });
});

describe("text in another script, full-width forms and counts", () => {
  it("leaves out everything from the first run of a script the label cannot print", () => {
    expect(
      nameFromProductLine(
        "M4x10 BHCS Machine Screw (10PCS) - AA175 内六角圆头螺丝",
      ),
    ).toBe("BHCS Machine Screw");
    expect(nameFromProductLine("Hex Nut 六角螺母 Steel M3")).toBe("Hex Nut");
    expect(nameFromProductLine("Hex Nut ヘックス ナット")).toBe("Hex Nut");
    expect(nameFromProductLine("Hex Nut 육각 너트")).toBe("Hex Nut");
    expect(nameFromProductLine("Hex Nut Гайка")).toBe("Hex Nut");
  });

  it("uses the English after a line that opens in another script", () => {
    expect(nameFromProductLine("六角螺母 Hex Nut M3")).toBe("Hex Nut");
    expect(specFromProductLine("圆头内六角螺丝 M4x10 (10PCS)")).toBe("M4x10");
    expect(nameFromProductLine("圆头内六角螺丝")).toBeNull();
  });

  it("keeps accented Latin letters and the micro sign", () => {
    expect(nameFromProductLine("Écrou M3 (10PCS)")).toBe("Écrou");
    expect(nameFromProductLine("Mica Cap 10µF")).toBe("Mica Cap 10µF");
  });

  it("reads full-width brackets, punctuation and figures as ASCII", () => {
    expect(asciiForms("（10PCS）【10PCS】，：Ｍ４")).toBe("(10PCS)(10PCS),:M4");
    for (const line of [
      "M4x10 BHCS Machine Screw （10PCS） - AA175",
      "M4x10 BHCS Machine Screw【10PCS】AA175",
      "M4x10 BHCS Machine Screw（10PCS）AA175",
      "Ｍ４ｘ１０ BHCS Machine Screw （１０PCS） － AA175",
    ]) {
      expect(nameFromProductLine(line), line).toBe("BHCS Machine Screw");
      expect(specFromProductLine(line), line).toBe("M4x10");
      expect(extractPackQty(line), line).toBe(10);
    }
  });

  it("reads a count written with 个 as a pack count", () => {
    expect(extractPackQty("螺丝 10个")).toBe(10);
    expect(extractPackQty("螺丝（20个）")).toBe(20);
    expect(extractPackQty("M4x10 BHCS Machine Screw 10个 AA175")).toBe(10);
    expect(nameFromProductLine("M4x10 BHCS Machine Screw 10个 AA175")).toBe(
      "BHCS Machine Screw",
    );
    expect(nameFromProductLine("M4x10 BHCS Machine Screw (10个)")).toBe(
      "BHCS Machine Screw",
    );
  });

  it("reads more ways of writing a pack", () => {
    for (const line of [
      "M4x10 BHCS Machine Screw (Pack of 10) - AA175",
      "M4x10 BHCS Machine Screw Pack of 10 AA175",
      "M4x10 BHCS Machine Screw 10 pcs/bag AA175",
      "M4x10 BHCS Machine Screw x10 - AA175",
    ]) {
      expect(extractPackQty(line), line).toBe(10);
      expect(nameFromProductLine(line), line).toBe("BHCS Machine Screw");
    }
    // A length is not a count.
    expect(extractPackQty("GT2 Timing Belt 6mm (5m)")).toBeNull();
  });
});

describe("sizes in capitals and in units", () => {
  it("reads X between figures and units in any case as a size", () => {
    expect(extractSpecs("M4X10 BHCS MACHINE SCREW")).toEqual(["M4X10"]);
    expect(extractSpecs("CABLE TIE 100X2.5MM")).toEqual(["100X2.5MM"]);
    expect(extractSpecs("Cable Tie 100 X 2.5 Mm")).toEqual(["100 X 2.5 Mm"]);
    expect(extractSpecs("Rod 8mm x 400mm")).toEqual(["8mm x 400mm"]);
    expect(extractSpecs('#6-32 x 1/2" Machine Screw')).toEqual([
      '#6-32 x 1/2"',
    ]);
    expect(extractSpecs("M3 Brass Standoff M3x10+6")).toEqual([
      "M3",
      "M3x10+6",
    ]);
  });

  it("does not cut a token from the name that is not a size, a count, a code or the spec", () => {
    expect(nameFromProductLine("CABLE TIE 100X2.5MM (100PCS)")).toBe(
      "CABLE TIE",
    );
    expect(nameFromProductLine("Wago 221-413 Lever Connector")).toBe(
      "Connector",
    );
    expect(nameFromProductLine("Hex Bolt DIN 933 A2 M5x20")).toBe(
      "Hex Bolt DIN 933 A2",
    );
    expect(nameFromProductLine("Inline Fuse 5X20 Insert Kit")).toBe(
      "Inline Fuse Insert Kit",
    );
  });
});

describe("the name when a reading gave one", () => {
  const line = "M3x8 Socket Head Cap Screw, Stainless Steel (50PCS)";
  const known = { material: "Stainless steel" };

  it("uses a reading's name that fits and uses only printed words, once the line's own cuts do not fit", () => {
    expect(nameFromProductLine(line, known)).toBe("Socket Cap Screw");
    expect(
      nameFromProductLine(line, { ...known, readingName: "Socket Screw" }),
    ).toBe("Socket Screw");
  });

  it("ignores a reading's name that uses a word the line does not print or does not fit", () => {
    expect(
      nameFromProductLine(line, { ...known, readingName: "Hex Cap Screw" }),
    ).toBe("Socket Cap Screw");
    expect(
      nameFromProductLine(line, {
        ...known,
        readingName: "Socket Head Cap Screw Stainless",
      }),
    ).toBe("Socket Cap Screw");
  });

  it("keeps the line when it already fits", () => {
    expect(
      nameFromProductLine("M4x10 BHCS Machine Screw (10PCS) - AA175", {
        readingName: "Machine Screw",
      }),
    ).toBe("BHCS Machine Screw");
  });
});

describe("whether the item has a size decides the line the name is fitted to", () => {
  it("fits a name with no size to the first line, which holds 13 characters", () => {
    expect(nameFromProductLine("LM8UU Linear Bearing (4PCS) - BA020")).toBe(
      "Linear Bearing",
    );
    expect(specFromProductLine("LM8UU Linear Bearing (4PCS) - BA020")).toBe(
      "LM8UU",
    );
    expect(nameFromProductLine("Linear Bearing Set")).toBe("Bearing Set");
  });

  it("fits it to the second line, and the third when it is free, when a size is given", () => {
    const line = "Linear Bearing Assortment";
    expect(nameFromProductLine(line)).toBe("Assortment");
    expect(nameFromProductLine(line, { spec: "LM8UU" })).toBe(line);
    expect(
      nameFromProductLine(line, { spec: "LM8UU", material: "Steel" }),
    ).toBe("Bearing Assortment");
  });

  it("takes the size the owner typed for the item into account when filling a name", () => {
    expect(
      nameAndSpecToFill({ spec: "LM8UU" }, "Linear Bearing Assortment"),
    ).toEqual({ name: "Linear Bearing Assortment" });
    expect(nameAndSpecToFill({}, "Linear Bearing Assortment")).toEqual({
      name: "Assortment",
    });
  });
});

describe("the label examples in the documents", () => {
  const lines = (name: string, spec: string) =>
    fitLabel({
      template: PART_TEMPLATE,
      text: partLabel({ name, spec }),
      qrPayload: "",
      options: { glyphWidthRatio: DEFAULT_PRINTER_GLYPH_WIDTH_RATIO },
    }).lines;

  it("a name that continues on the third line, and the BHCS name, which fits the second", () => {
    expect(lines("Socket Head Cap Screw", "M3x8")).toEqual([
      "M3X8",
      "SOCKET HEAD CAP",
      "SCREW",
    ]);
    expect(lines("BHCS Machine Screw", "M4x10")).toEqual([
      "M4X10",
      "BHCS MACHINE SCREW",
      "",
    ]);
  });
});
