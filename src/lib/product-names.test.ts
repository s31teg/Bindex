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
  extractProductCode,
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
    "Socket Head Cap Screw",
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
    "Socket Head Cap Screw",
    "M3x8",
  ],
  [
    "M3x16 Countersunk Head Screw Hex Socket (20PCS)",
    null,
    "Countersunk Head Screw Hex Socket",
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
    "Pan Head Phillips Screw PH2",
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
  ["4010 Axial Fan 24V", null, "Axial Fan 24V", "4010"],
  [
    "JST-XH 2.54mm Connector Kit (230PCS)",
    null,
    "JST-XH Connector Kit",
    "2.54mm",
  ],
  ["Micro Limit Switch KW10 (5PCS)", null, "Micro Limit Switch KW10", null],
  ["NEMA 17 Stepper Motor 42-40", null, "Stepper Motor 42-40", "NEMA 17"],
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
  [
    "Heat Shrink Tube Assortment (530PCS)",
    null,
    "Heat Shrink Tube Assortment",
    null,
  ],
  [
    "Wago 221-413 Lever Connector (10PCS)",
    null,
    "Wago 221-413 Lever Connector",
    null,
  ],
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
    "Hex Standoff Female-Female",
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
    "Button Head Hex Socket Machine Screw",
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
    "Socket Head Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 Flat Head Cap Screw (50PCS)",
    "Stainless steel",
    "Flat Head Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 Button Head Cap Screw (50PCS)",
    "Stainless steel",
    "Button Head Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 FHCS Flat Head Cap Screw (50PCS)",
    "Stainless steel",
    "FHCS Flat Head Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 SHCS Socket Head Cap Screw (50PCS)",
    "Stainless steel",
    "SHCS Socket Head Cap Screw",
    "M3x8",
  ],
  ["M3x8 Pan Head Screw (50PCS)", "Stainless steel", "Pan Head Screw", "M3x8"],
  [
    "M3x8 Button Head Socket Cap Screw (50PCS)",
    "Stainless steel",
    "Button Head Socket Cap Screw",
    "M3x8",
  ],
  [
    "M3x8 BHCS Button Head Cap Screw (50PCS)",
    "Stainless steel",
    "BHCS Button Head Cap Screw",
    "M3x8",
  ],
  [
    "Stainless Steel Socket Head Cap Screw M5x20",
    "Stainless steel",
    "Socket Head Cap Screw",
    "M5x20",
  ],
  ["Hex Socket Cap Screw M3x23", null, "Hex Socket Cap Screw", "M3x23"],
  [
    "Zinc Plated Steel Hex Bolt with Washer M6x30",
    "Steel",
    "Zinc Plated Hex Bolt with Washer",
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
  ["Compression Spring - AB099", null, "Compression Spring", null],
  [
    "Polytetrafluoroethylene Washer",
    null,
    "Polytetrafluoroethylene Washer",
    null,
  ],
  ["Polytetrafluoroethylene", null, "Polytetrafluoroethylene", null],
];

/**
 * The reviewers' second set of lines (screws, nuts, washers, inserts,
 * standoffs, bearings, rods, belts, magnets, springs, tubes, nozzles, sensors,
 * fans, connectors, wire, resistors, tapes) with the answer the rule gives. The
 * cleaned line is the name whenever it prints whole; when it does not, only a
 * safe step shortens it, and when none does the name is the whole line, which
 * the label cuts with its warning: a long true name is better than a short
 * wrong one. Before the rule these gave "90 Degree", "NBR", "Kit",
 * "Assortment", "Bearing", "(5 Pairs)", "Sensor", "E3D Hardened Steel" and
 * "Socket Black Oxide".
 */
const RULE_ROWS: Row[] = [
  [
    "M3x10 Socket Head Cap Screw DIN912 (50PCS)",
    null,
    "Socket Head Cap Screw DIN912",
    "M3x10",
  ],
  [
    "M3x10 SHCS DIN 912 A2 Stainless (50PCS)",
    null,
    "SHCS DIN 912 A2 Stainless",
    "M3x10",
  ],
  [
    "M3x12 Button Head Hex Socket Screw ISO 7380 (100PCS)",
    null,
    "Button Head Hex Socket Screw ISO 7380",
    "M3x12",
  ],
  ["M3x12 BHCS ISO7380 (100PCS) - AA120", null, "BHCS ISO7380", "M3x12"],
  [
    "M3x12 Countersunk Screw DIN 7991 (50PCS)",
    null,
    "Countersunk Screw DIN 7991",
    "M3x12",
  ],
  ["M3x12 CSK Hex Socket Screw (50PCS)", null, "CSK Hex Socket Screw", "M3x12"],
  ["M3x8 Flat Head Torx Screw (50PCS)", null, "Flat Head Torx Screw", "M3x8"],
  ["M3x8 Pan Head Torx Screw (50PCS)", null, "Pan Head Torx Screw", "M3x8"],
  [
    "M3x8 Pan Head Phillips Screw PH1 (100PCS)",
    null,
    "Pan Head Phillips Screw PH1",
    "M3x8",
  ],
  [
    "M3x8 Pan Head Cross Recessed Screw (100PCS)",
    null,
    "Pan Head Cross Recessed Screw",
    "M3x8",
  ],
  [
    "M2x6 Self Tapping Screw Pan Head (100PCS)",
    null,
    "Self Tapping Screw Pan Head",
    "M2x6",
  ],
  [
    "M2.5x8 Self-Tapping Screw PWA (100PCS)",
    null,
    "Self-Tapping Screw PWA",
    "M2.5x8",
  ],
  [
    "M4x16 Flange Button Head Screw (20PCS) - AA301",
    null,
    "Flange Button Head Screw",
    "M4x16",
  ],
  [
    "M5x10 Low Head Socket Cap Screw DIN 7984",
    null,
    "Low Head Socket Cap Screw DIN 7984",
    "M5x10",
  ],
  [
    "M3x6 Cheese Head Slotted Screw DIN 84",
    null,
    "Cheese Head Slotted Screw DIN 84",
    "M3x6",
  ],
  [
    "M6x20 Hex Bolt Full Thread DIN 933 8.8",
    null,
    "Hex Bolt Full Thread DIN 933 8.8",
    "M6x20",
  ],
  ["M4x6 Set Screw Cup Point (50PCS)", null, "Set Screw Cup Point", "M4x6"],
  ["M4x6 Grub Screw Flat Point (50PCS)", null, "Grub Screw Flat Point", "M4x6"],
  [
    "M3x4 Hex Socket Set Screw Cone Point DIN 914",
    null,
    "Hex Socket Set Screw Cone Point DIN 914",
    "M3x4",
  ],
  ["M3X4 GRUB SCREW (50PCS)", null, "GRUB SCREW", "M3X4"],
  ["M3 Hex Nut DIN 934 (100PCS)", null, "Hex Nut DIN 934", "M3"],
  ["M3 Nyloc Nut (100PCS)", "Stainless steel", "Nyloc Nut", "M3"],
  [
    "M4 Nylon Insert Lock Nut (50PCS) - AA220",
    null,
    "Nylon Insert Lock Nut",
    "M4",
  ],
  ["M5 Flange Nut Serrated (20PCS)", null, "Flange Nut Serrated", "M5"],
  ["M3 Thin Hex Nut DIN 439", null, "Thin Hex Nut DIN 439", "M3"],
  ["M8 Cap Nut Acorn DIN 1587", null, "Cap Nut Acorn DIN 1587", "M8"],
  ["M3 Square Nut DIN 562 (50PCS)", null, "Square Nut DIN 562", "M3"],
  ["M5 T-Nut Hammer Head 2020 (10PCS)", null, "T-Nut Hammer Head 2020", "M5"],
  [
    "M4 Drop-in T-Nut for 3030 Profile (10PCS)",
    null,
    "Drop-in T-Nut for 3030 Profile",
    "M4",
  ],
  [
    "M3 Sliding T-Nut 2020 Slot 6 (20PCS)",
    null,
    "Sliding T-Nut 2020 Slot 6",
    "M3",
  ],
  [
    "M5 Roll-in Spring Leaf T Nut 2020 (20PCS)",
    null,
    "Roll-in Spring Leaf T Nut 2020",
    "M5",
  ],
  ["M3 Wing Nut (20PCS)", null, "Wing Nut", "M3"],
  ["M3 Rivet Nut Flat Head (50PCS)", null, "Rivet Nut Flat Head", "M3"],
  [
    "M3x7x0.5 Flat Washer DIN 125 (200PCS)",
    null,
    "Flat Washer DIN 125",
    "M3x7x0.5",
  ],
  ["M3 Washer DIN 433 (200PCS)", null, "Washer DIN 433", "M3"],
  ["M4 Spring Washer DIN 127 (100PCS)", null, "Spring Washer DIN 127", "M4"],
  ["M3 Nylon Washer (100PCS)", "Nylon", "Nylon Washer", "M3"],
  ["M5 Fender Washer Large (50PCS)", null, "Fender Washer Large", "M5"],
  [
    "M3 Serrated Lock Washer External Tooth",
    null,
    "Serrated Lock Washer External Tooth",
    "M3",
  ],
  ["M3x4x5 Heat Set Insert (100PCS)", "Brass", "Heat Set Insert", "M3x4x5"],
  [
    "M3 x 5.7 x 4.6 Heat-Set Threaded Insert (50PCS) - AB015",
    null,
    "Heat-Set Threaded Insert",
    "M3 x 5.7 x 4.6",
  ],
  [
    "M2x3x3.2 Knurled Insert Nut (100PCS)",
    null,
    "Knurled Insert Nut",
    "M2x3x3.2",
  ],
  ["M4X8X6 BRASS HEAT INSERT (50PCS)", null, "BRASS HEAT INSERT", "M4X8X6"],
  [
    "M5 Voron Heat Set Insert M5x5.8x6",
    null,
    "Voron Heat Set Insert",
    "M5x5.8x6",
  ],
  [
    "M3x10+6 Brass Standoff Male-Female (20PCS)",
    "Brass",
    "Standoff Male-Female",
    "M3x10+6",
  ],
  [
    "M3x10 Brass Standoff Male-Female (20PCS)",
    "Brass",
    "Standoff Male-Female",
    "M3x10",
  ],
  [
    "M3x10 Brass Standoff Female-Female (20PCS)",
    "Brass",
    "Standoff Female-Female",
    "M3x10",
  ],
  [
    "M3x10 Nylon Standoff Male-Female (50PCS)",
    null,
    "Nylon Standoff Male-Female",
    "M3x10",
  ],
  ["M3x10 Nylon Spacer Round (50PCS)", null, "Nylon Spacer Round", "M3x10"],
  ["M2.5 Standoff Kit (300PCS)", null, "Standoff Kit", "M2.5"],
  ["625ZZ Ball Bearing 5x16x5mm (10PCS)", null, "Ball Bearing", "625ZZ"],
  ["625-2RS Ball Bearing 5x16x5mm (10PCS)", null, "Ball Bearing", "625-2RS"],
  ["608RS Skateboard Bearing (8PCS)", null, "Skateboard Bearing", "608RS"],
  ["MR105ZZ Miniature Bearing 5x10x4", null, "Miniature Bearing", "MR105ZZ"],
  ["F695ZZ Flange Bearing 5x13x4mm (10PCS)", null, "Flange Bearing", "F695ZZ"],
  [
    "6800ZZ Thin Section Bearing 10x19x5",
    null,
    "Thin Section Bearing",
    "6800ZZ",
  ],
  [
    "LM8UU Linear Ball Bearing 8mm (4PCS)",
    null,
    "Linear Ball Bearing",
    "LM8UU",
  ],
  [
    "LM10LUU Long Linear Bearing (2PCS)",
    null,
    "Long Linear Bearing",
    "LM10LUU",
  ],
  ["SC8UU Linear Bearing Block 8mm", null, "Linear Bearing Block", "SC8UU"],
  [
    "KFL08 Pillow Block Bearing 8mm Bore",
    null,
    "KFL08 Pillow Block Bearing",
    "8mm Bore",
  ],
  ["Thrust Bearing 51100 10x24x9", null, "Thrust Bearing 51100", "10x24x9"],
  [
    "8mm Linear Rod 400mm Chrome Plated",
    null,
    "Linear Rod Chrome Plated",
    "8mm",
  ],
  ["Linear Shaft 8mm x 300mm (2PCS)", null, "Linear Shaft", "8mm x 300mm"],
  [
    "T8 Lead Screw 8mm Lead 300mm with Brass Nut",
    null,
    "T8 Lead Screw Lead",
    "8mm",
  ],
  ["TR8x8 Lead Screw 400mm", null, "TR8x8 Lead Screw", "400mm"],
  ["Anti-Backlash Nut T8 Lead 2mm", null, "Anti-Backlash Nut T8 Lead", "2mm"],
  ["GT2 Timing Belt 6mm Width 5M", null, "GT2 Timing Belt", "6mm Width"],
  ["GT2-6mm Open Timing Belt (5m)", null, "GT2 Open Timing Belt", "6mm"],
  ["GT2 Closed Loop Belt 200mm 6mm", null, "GT2 Closed Loop Belt", "200mm"],
  ["GT2 20 Teeth Pulley 5mm Bore", null, "GT2 20 Teeth Pulley", "5mm Bore"],
  ["GT2 Pulley 20T 8mm Bore 6mm Width", null, "GT2 Pulley 20T", "8mm Bore"],
  [
    "GT2 Idler Pulley Toothless 5mm Bore (2PCS)",
    null,
    "GT2 Idler Pulley Toothless",
    "5mm Bore",
  ],
  ["GT2 Idler 16T 3mm Bore", null, "GT2 Idler 16T", "3mm Bore"],
  [
    "Neodymium Disc Magnet 10x2mm (20PCS)",
    null,
    "Neodymium Disc Magnet",
    "10x2mm",
  ],
  ["N52 Neodymium Magnet 6x2mm (50PCS)", null, "N52 Neodymium Magnet", "6x2mm"],
  [
    "Countersunk Magnet 12x3mm Hole M3 (10PCS)",
    null,
    "Countersunk Magnet Hole",
    "12x3mm",
  ],
  ["Block Magnet 20x10x5mm N42", null, "Block Magnet N42", "20x10x5mm"],
  [
    "Compression Spring 0.5x6x20mm (20PCS)",
    null,
    "Compression Spring",
    "0.5x6x20mm",
  ],
  [
    "Extension Spring 0.8x8x40mm (10PCS)",
    null,
    "Extension Spring",
    "0.8x8x40mm",
  ],
  ["Torsion Spring 90 Degree (10PCS)", null, "Torsion Spring 90 Degree", null],
  ["Spring Assortment Kit (200PCS)", null, "Spring Assortment Kit", null],
  ["O-Ring Assortment NBR (225PCS)", null, "O-Ring Assortment NBR", null],
  ["O-Ring 20x2mm Silicone (10PCS)", "Silicone", "O-Ring Silicone", "20x2mm"],
  ["Viton O-Ring 6x1mm (50PCS)", null, "Viton O-Ring", "6x1mm"],
  ["PTFE Tube 2x4mm (1M)", null, "PTFE Tube", "2x4mm"],
  [
    "Capricorn XS PTFE Tubing 1.9x4mm 1m",
    null,
    "Capricorn XS PTFE Tubing",
    "1.9x4mm",
  ],
  [
    "Silicone Tube 3x5mm Food Grade 1m",
    null,
    "Silicone Tube Food Grade",
    "3x5mm",
  ],
  ["Silicone Sock for Bambu Lab Hotend (3PCS)", null, "Silicone Sock", null],
  ["0.4mm Brass Nozzle MK8 (10PCS)", "Brass", "Brass Nozzle MK8", "0.4mm"],
  ["MK8 Nozzle 0.4mm Brass (10PCS)", null, "MK8 Nozzle Brass", "0.4mm"],
  [
    "E3D V6 Nozzle 0.6mm Hardened Steel",
    null,
    "E3D V6 Nozzle Hardened Steel",
    "0.6mm",
  ],
  ["Volcano Nozzle 0.8mm", null, "Volcano Nozzle", "0.8mm"],
  [
    "100K NTC 3950 Thermistor 1m Cable (5PCS)",
    null,
    "NTC 3950 Thermistor Cable",
    "100K",
  ],
  ["NTC 100K Thermistor B3950 (5PCS)", null, "NTC Thermistor B3950", "100K"],
  ["PT1000 Temperature Sensor", null, "PT1000 Temperature Sensor", null],
  ["4010 Axial Fan 24V", null, "Axial Fan 24V", "4010"],
  ["5015 Blower Fan 24V 2PIN", null, "Blower Fan 24V 2PIN", "5015"],
  ["4010 Blower Fan 12V (2PCS)", null, "Blower Fan 12V", "4010"],
  [
    "Fan 4010 24V Hydraulic Bearing",
    null,
    "Fan 4010 24V Hydraulic Bearing",
    null,
  ],
  ["3010 Fan 5V", null, "Fan 5V", "3010"],
  ["JST-XH 2.54mm 4P Connector (10PCS)", null, "JST-XH 4P Connector", "2.54mm"],
  ["JST-XH 2.54mm 2P Connector (10PCS)", null, "JST-XH 2P Connector", "2.54mm"],
  [
    "JST XH2.54 4 Pin Connector Kit",
    null,
    "JST XH2.54 4 Pin Connector Kit",
    null,
  ],
  ["JST-PH 2.0mm 2 Pin Connector", null, "JST-PH 2 Pin Connector", "2.0mm"],
  [
    "Dupont Connector Kit 2.54mm (620PCS)",
    null,
    "Dupont Connector Kit",
    "2.54mm",
  ],
  [
    "XT60 Connector Male Female Pair (5PCS)",
    null,
    "XT60 Connector Male Female Pair",
    null,
  ],
  [
    "XT30 Connector Male Female (5 Pairs)",
    null,
    "XT30 Connector Male Female",
    null,
  ],
  [
    "Wago 221-412 Lever Connector (10PCS)",
    null,
    "Wago 221-412 Lever Connector",
    null,
  ],
  [
    "Wago 221-413 Lever Connector (10PCS)",
    null,
    "Wago 221-413 Lever Connector",
    null,
  ],
  [
    "Ferrule Crimp Terminal Kit (1200PCS)",
    null,
    "Ferrule Crimp Terminal Kit",
    null,
  ],
  ["22AWG Silicone Wire Red 10m", null, "22AWG Silicone Wire Red", "10m"],
  ["24AWG Hook-up Wire Black (10M)", null, "24AWG Hook-up Wire Black", "10M"],
  ["Silicone Wire 22 AWG Red 5m", null, "Silicone Wire 22 AWG Red", "5m"],
  ["10K Ohm Resistor 0805 (100PCS)", null, "10K Ohm Resistor 0805", null],
  ["10k 0805 SMD Resistor (100PCS)", null, "10k 0805 SMD Resistor", null],
  ["100k 0805 SMD Resistor (100PCS)", null, "0805 SMD Resistor", "100k"],
  [
    "100nF 0805 Ceramic Capacitor (100PCS)",
    null,
    "0805 Ceramic Capacitor",
    "100nF",
  ],
  [
    "10uF 25V Electrolytic Capacitor (50PCS)",
    null,
    "10uF 25V Electrolytic Capacitor",
    null,
  ],
  ["5mm Red LED (100PCS)", null, "Red LED", "5mm"],
  ["5mm Green LED (100PCS)", null, "Green LED", "5mm"],
  ["WS2812B LED Strip 1m 60LED", null, "LED Strip 60LED", "WS2812B"],
  ["3mm LED Assortment (300PCS)", null, "LED Assortment", "3mm"],
  [
    "Cable Ties 100x2.5mm Black (100PCS)",
    null,
    "Cable Ties Black",
    "100x2.5mm",
  ],
  [
    "CABLE TIES 200X3.6MM WHITE (100PCS)",
    null,
    "CABLE TIES WHITE",
    "200X3.6MM",
  ],
  ["Zip Tie Assortment (500PCS)", null, "Zip Tie Assortment", null],
  ["Kapton Tape 10mm x 33m", null, "Kapton Tape", "10mm x 33m"],
  ["Polyimide Tape 20mm x 33m", null, "Polyimide Tape", "20mm x 33m"],
  ["Double Sided Tape 3M 10mm", null, "Double Sided Tape", "3M"],
  ["Heat Shrink Tubing 3mm Black 1m", null, "Heat Shrink Tubing Black", "3mm"],
  [
    "M4x10 BHCS Machine Screw, Pack of 10, AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  ["M3x8 SHCS, Stainless Steel, Pack of 50", "Stainless steel", "SHCS", "M3x8"],
  ["Pack of 20 M3 Hex Nuts", null, "Hex Nuts", "M3"],
  ["AB012 M3x5x4 Heat-Insert Nut (20PCS)", null, "Heat-Insert Nut", "M3x5x4"],
  ["AB012: M3x5x4 Heat-Insert Nut (20PCS)", null, "Heat-Insert Nut", "M3x5x4"],
  [
    "Model: AB012 M3x5x4 Heat-Insert Nut (20PCS)",
    null,
    "Heat-Insert Nut",
    "M3x5x4",
  ],
  [
    "Model: B-AB012 / M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012",
    null,
    "Brass Heat-Insert Nut",
    "M3x5x4",
  ],
  [
    "内六角圆头螺丝 M4x10 BHCS Machine Screw (10PCS)",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "黄铜热熔螺母 / M3x5x4 Heat-Insert Nut (20PCS) - AB012",
    null,
    "Heat-Insert Nut",
    "M3x5x4",
  ],
  [
    "M4x10 BHCS Machine Screw（10PCS）－AA175 圆头内六角",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  ["Ｍ３ Ｈｅｘ Ｎｕｔ （１００ＰＣＳ）", null, "Hex Nut", "M3"],
  [
    "M3x8 Socket Head Cap Screw 内六角 M3x8 (50PCS)",
    null,
    "Socket Head Cap Screw",
    "M3x8",
  ],
  [
    "M3 x 8 mm Socket Head Screws (50 pcs)",
    null,
    "Socket Head Screws",
    "M3 x 8 mm",
  ],
  ["M3x8mm Socket Head Screw x50", null, "Socket Head Screw", "M3x8mm"],
  ["Socket Head Cap Screw M3 x 8", null, "Socket Head Cap Screw", "M3 x 8"],
  ["SOCKET HEAD CAP SCREW M3X8 (50PCS)", null, "SOCKET HEAD CAP SCREW", "M3X8"],
  [
    "M3x8 SOCKET HEAD CAP SCREW (50PCS)",
    "Stainless steel",
    "SOCKET HEAD CAP SCREW",
    "M3x8",
  ],
  [
    "M3x8 FLAT HEAD CAP SCREW (50PCS)",
    "Stainless steel",
    "FLAT HEAD CAP SCREW",
    "M3x8",
  ],
  [
    "M3x8 BUTTON HEAD CAP SCREW (50PCS)",
    "Stainless steel",
    "BUTTON HEAD CAP SCREW",
    "M3x8",
  ],
  ["M2.5x6 SHCS (20PCS) - AA050", null, "SHCS", "M2.5x6"],
  ["M3x6 FHCS (10PCS) - AA090", null, "FHCS", "M3x6"],
  ["M3x10 BHCS (10PCS) - AA175", null, "BHCS", "M3x10"],
  ["Linear Bearing Set", null, "Linear Bearing Set", null],
  ["Ball Bearing Set", null, "Ball Bearing Set", null],
  ["Compression Spring - AB099", null, "Compression Spring", null],
  ["Extension Spring - AB100", null, "Extension Spring", null],
  ["Limit Switch", null, "Limit Switch", null],
  ["Micro Limit Switch KW10", null, "Micro Limit Switch KW10", null],
  ["Micro Limit Switch KW12", null, "Micro Limit Switch KW12", null],
  ["NEMA 17 Stepper Motor 42-40", null, "Stepper Motor 42-40", "NEMA 17"],
  ["NEMA 23 Stepper Motor 57-56", null, "Stepper Motor 57-56", "NEMA 23"],
  ["M6x30 Hex Bolt with Washer Zinc Plated", "Steel", "Hex Bolt", "M6x30"],
  ["M6x30 Hex Bolt Zinc Plated", "Steel", "Hex Bolt Zinc Plated", "M6x30"],
  [
    "M3x10 Socket Head Cap Screw Black Oxide",
    null,
    "Socket Head Cap Screw Black Oxide",
    "M3x10",
  ],
  [
    "M3x10 Socket Head Cap Screw Black Oxide",
    "Steel",
    "Socket Head Cap Screw Black Oxide",
    "M3x10",
  ],
  ["Hex Nut M3 Brass", "Brass", "Hex Nut Brass", "M3"],
  ["M3 Brass Hex Nut", "Brass", "Brass Hex Nut", "M3"],
  [
    "M4x10 BHCS Machine Screw (10PCS) - AA175",
    "Steel",
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw (10PCS) - AA175",
    "Stainless steel",
    "BHCS Machine Screw",
    "M4x10",
  ],
  ["XT60 Connector (5 Pairs)", null, "XT60 Connector", null],
  ["M3 Hex Nut Set of 100", null, "Hex Nut", "M3"],
  ["M3 Hex Nut 4-Pack", null, "Hex Nut", "M3"],
  ["M3 Hex Nut 2 Pack", null, "Hex Nut", "M3"],
  ["Hex Nut M3 Qty: 50", null, "Hex Nut", "M3"],
  ["M3 Hex Nut (50 Stück)", null, "Hex Nut", "M3"],
  ["M3 Hex Nut 100 pieces/pack", null, "Hex Nut", "M3"],
  ["M3x8 SHCS x 50", null, "SHCS", "M3x8"],
  ["M3x8 SHCS X50", null, "SHCS", "M3x8"],
  ["M3x8 SHCS - 50 Pack", null, "SHCS", "M3x8"],
  ["M3x8 Socket Cap Screw 50Pcs/Lot", null, "Socket Cap Screw", "M3x8"],
  ["M3x8 Socket Head Cap Screw, 50 pcs", null, "Socket Head Cap Screw", "M3x8"],
  [
    "M3x8 Socket Head Cap Screw, 50 pcs, Black",
    null,
    "Socket Head Cap Screw",
    "M3x8",
  ],
  ["PA6 Filament Cutter Blade", null, "PA6 Filament Cutter Blade", null],
  ["Filament Cutter - PA6", null, "Filament Cutter", null],
  ["Bambu Lab Hotend X1C", null, "Bambu Lab Hotend X1C", null],
  ["BLTouch V3.1 Sensor", null, "BLTouch V3.1 Sensor", null],
  ["M2 x 4 + 3 Brass Standoff", null, "Brass Standoff", "M2 x 4 + 3"],
  [
    "M3x8 Socket Head Cap Screw Grade 12.9",
    null,
    "Socket Head Cap Screw Grade 12.9",
    "M3x8",
  ],
  ["M8 Hex Nut Class 8", null, "Hex Nut Class 8", "M8"],
  [
    "M4x10 BHCS Machine Screw (10PCS) - AA175 Black",
    null,
    "BHCS Machine Screw Black",
    "M4x10",
  ],
  [
    "M4x10 Black BHCS Machine Screw (10PCS) - AA175",
    null,
    "Black BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw (10PCS) - AA175 (Black)",
    null,
    "BHCS Machine Screw (Black)",
    "M4x10",
  ],
  [
    "M4x10 Button Head Cap Screw (10PCS) - AA175",
    null,
    "Button Head Cap Screw",
    "M4x10",
  ],
  [
    "M4x10 Socket Head Cap Screw (10PCS) - AA176",
    null,
    "Socket Head Cap Screw",
    "M4x10",
  ],
  [
    "M4x10 Countersunk Head Cap Screw (10PCS) - AA177",
    null,
    "Countersunk Head Cap Screw",
    "M4x10",
  ],
  [
    "M4x10 Flat Head Cap Screw (10PCS) - AA178",
    null,
    "Flat Head Cap Screw",
    "M4x10",
  ],
  [
    "M4x10 Button Head Cap Screw (10PCS)",
    null,
    "Button Head Cap Screw",
    "M4x10",
  ],
  [
    "M4x10 Button Head Cap Screw Stainless (10PCS)",
    null,
    "Button Head Cap Screw Stainless",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw (10 PCS) - AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw （10 PCS） AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "M4x10 BHCS Machine Screw - 10PCS - AA175",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  ["M4X10MM BHCS MACHINE SCREW", null, "BHCS MACHINE SCREW", "M4X10MM"],
  ["M4 X 10 BHCS MACHINE SCREW", null, "BHCS MACHINE SCREW", "M4 X 10"],
  ["BHCS MACHINE SCREW M4X10 10PCS AA175", null, "BHCS MACHINE SCREW", "M4X10"],
  ["Model: B-AA175", null, null, null],
  [
    "Model: B-AA175 M4x10 BHCS Machine Screw",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  [
    "Model：B-AA175 M4x10 BHCS Machine Screw （10PCS）",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  ["AA175 M4x10 BHCS Machine Screw", null, "BHCS Machine Screw", "M4x10"],
  ["AA175: M4x10 BHCS Machine Screw", null, "BHCS Machine Screw", "M4x10"],
  ["AA175 | M4x10 BHCS Machine Screw", null, "BHCS Machine Screw", "M4x10"],
  ["[AA175] M4x10 BHCS Machine Screw", null, "BHCS Machine Screw", "M4x10"],
  [
    "圆头内六角螺丝 M4x10 BHCS Machine Screw 10个",
    null,
    "BHCS Machine Screw",
    "M4x10",
  ],
  ["M4x10 圆头 BHCS Machine Screw", null, null, "M4x10"],
  ["Stepper Driver TMC2209", null, "Stepper Driver TMC2209", null],
  ["Stepper Driver TMC2209 (2PCS)", null, "Stepper Driver TMC2209", null],
  ["M3x8 Socket Head Cap Screw 4-Pack", null, "Socket Head Cap Screw", "M3x8"],
  ["SHCS 2 Pack", null, "SHCS", null],
  ["TMC2209 Stepper Driver", null, "TMC2209 Stepper Driver", null],
  ["M3x8 SHCS, X1C", null, "SHCS, X1C", "M3x8"],
];

const ALL_ROWS: Row[] = [...ROWS, ...RULE_ROWS];

describe("names and sizes from printed product lines", () => {
  it.each(
    ROWS,
  )("%j (material %j) gives name %j and size %j", (line, material, name, spec) => {
    expect(nameFromProductLine(line, { material })).toBe(name);
    expect(specFromProductLine(line)).toBe(spec);
  });

  it("gives a name that prints whole on the label, or the whole line for the label to cut: never a fragment", () => {
    const cut: string[] = [];
    for (const [, material, name, spec] of ALL_ROWS) {
      if (name === null || !name.includes(" ")) continue;
      const fits = partNameFits(name, {
        hasSpec: spec !== null,
        hasMaterial: material !== null,
      });
      if (!fits) cut.push(name);
    }
    // What the label cuts is a whole name (checked row by row above, and in the
    // next test for what it is not): these are the ones that are long.
    expect(cut.length).toBeGreaterThan(0);
    for (const name of cut)
      expect(name.split(" ").length, name).toBeGreaterThan(1);
    // And the two bags print whole.
    for (const [line, material, name, spec] of ROWS.slice(0, 11)) {
      expect(
        partNameFits(name ?? "", {
          hasSpec: spec !== null,
          hasMaterial: material !== null,
        }),
        line,
      ).toBe(true);
    }
  });

  it("never gives a fragment: no name made only of numbers, units, a count, a material, a colour, an angle or a kit word, and none that ends in a preposition, a conjunction, a comma or a bare standard", () => {
    const FILLER =
      /^(?:kit|set|assortment|assorted|pack|packs|pair|pairs|pcs|degrees?|deg|brass|steel|stainless|aluminium|aluminum|nylon|black|white|red|blue|green|yellow|silver|gold|copper|zinc|plastic|silicone|oxide|nbr|mm|cm|m|v|\(?\d[\w./×x-]*\)?|for|with|of|to|in|on|and|or|by|from|at|&|\+|din|iso|grade|class|en)$/i;
    for (const [line, , name] of ALL_ROWS) {
      if (!name) continue;
      const words = name.split(" ");
      expect(
        words.some((word) => !FILLER.test(word.replace(/[,()]/g, ""))),
        `${line} -> ${name}`,
      ).toBe(true);
      expect(
        words.at(-1) === "Grade" && words.at(-2) === "Food" ? "" : words.at(-1),
        `${line} -> ${name}`,
      ).not.toMatch(
        /^(?:for|with|of|to|in|on|and|or|by|from|at|&|\+|din|iso|grade|class)$/i,
      );
      expect(name, line).not.toMatch(/[,;:\-–]$/);
      expect(name, line).not.toMatch(/^[,;:\-–]/);
    }
  });

  it("keeps the printed words, their case and their order", () => {
    for (const [line, , name] of ALL_ROWS) {
      if (!name) continue;
      const printed = asciiForms(line)
        .split(/[\s,()]+/)
        .filter(Boolean);
      let at = 0;
      for (const word of name.split(" ")) {
        // A word that a size was glued to ("GT2-6mm") is printed as one token.
        const found = printed.findIndex(
          (token, i) =>
            i >= at &&
            (token === word.replace(/[,()]/g, "") ||
              token.startsWith(`${word}-`)),
        );
        expect(found, `${line} -> ${name}: ${word}`).toBeGreaterThanOrEqual(0);
        at = found + 1;
      }
    }
  });

  it("never leaves a size, a pack count, a code or leftover punctuation in the name", () => {
    for (const [line, , name] of ALL_ROWS) {
      if (!name) continue;
      const where = `${line} -> ${name}`;
      expect(name, where).not.toMatch(
        /\d\s?(?:pcs|st[üu]e?ck|stk|pairs?)|\bqty\b|\d\s?-?\s?packs?\b|\bpack of\b|\bX\d{2,}\b|\/\s?lot/i,
      );
      expect(name, where).not.toMatch(/\b[A-Z]{2}\d{3}\b/);
      // A joiner or a hyphen that a cut size left behind: "Tape x", "GT2- Belt", "+ 3 Brass".
      expect(name, where).not.toMatch(/(?:^|\s)[x×*+](?:\s|$)/i);
      expect(name, where).not.toMatch(
        /[\p{L}\p{N}]-(?:\s|$)|(?:^|\s)-[\p{L}\p{N}]/u,
      );
      expect(extractSpecs(name), where).toEqual([]);
      expect(extractPackQty(name), where).toBeNull();
      expect(extractProductCode(name), where).toBeNull();
    }
  });

  it("gives no non-ASCII letter of another script", () => {
    for (const [line, , name, spec] of ALL_ROWS) {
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
      "Wago 221-413 Lever Connector",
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
  const read = (readingName: string, over = known) =>
    nameFromProductLine(line, { ...over, readingName });

  it("keeps the whole line when no shorter name is safe: never its last words", () => {
    // With a material the name has one label line, which "Socket Head Cap
    // Screw" does not fit; no safe step shortens it, so the label cuts it.
    expect(nameFromProductLine(line, known)).toBe("Socket Head Cap Screw");
  });

  it("uses a reading's name that fits and uses only printed words, in the printed order", () => {
    expect(read("Socket Screw")).toBe("Socket Screw");
    expect(read("Cap Screw")).toBe("Cap Screw");
  });

  it("ignores a reading's name that uses a word the line does not print, or does not fit", () => {
    expect(read("Hex Cap Screw")).toBe("Socket Head Cap Screw");
    expect(read("Socket Head Cap Screw Stainless")).toBe(
      "Socket Head Cap Screw",
    );
  });

  it("ignores a reading's name that changes the order of the printed words", () => {
    expect(read("Screw Socket")).toBe("Socket Head Cap Screw");
    expect(read("Steel Screw")).toBe("Socket Head Cap Screw");
    expect(read("Cap Socket Screw")).toBe("Socket Head Cap Screw");
  });

  it("ignores a reading's name that is a material alone, a size or a count", () => {
    expect(read("Stainless Steel")).toBe("Socket Head Cap Screw");
    expect(read("Steel")).toBe("Socket Head Cap Screw");
    expect(read("M3x8")).toBe("Socket Head Cap Screw");
    expect(read("M3x8 50PCS")).toBe("Socket Head Cap Screw");
    expect(read("50PCS")).toBe("Socket Head Cap Screw");
    expect(read("(50PCS)")).toBe("Socket Head Cap Screw");
  });

  it("ignores a reading's name that leaves out the word the line is about", () => {
    expect(read("Cap")).toBe("Socket Head Cap Screw");
    expect(read("Socket Head")).toBe("Socket Head Cap Screw");
  });

  it("ignores a reading's name that leaves out a model or a number", () => {
    expect(
      nameFromProductLine("Wago 221-413 Lever Connector (10PCS) - AA001", {
        material: "Steel",
        readingName: "Lever Connector",
      }),
    ).toBe("Wago 221-413 Lever Connector");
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
  it("keeps a name with no size whole: the label's first line holds 13 characters, and a longer name is cut by the label with its warning", () => {
    expect(nameFromProductLine("LM8UU Linear Bearing (4PCS) - BA020")).toBe(
      "Linear Bearing",
    );
    expect(specFromProductLine("LM8UU Linear Bearing (4PCS) - BA020")).toBe(
      "LM8UU",
    );
    expect(nameFromProductLine("Linear Bearing Set")).toBe(
      "Linear Bearing Set",
    );
  });

  it("fits it to the second line, and the third when it is free, when a size is given", () => {
    const line = "Linear Bearing Assortment";
    expect(nameFromProductLine(line)).toBe(line);
    expect(nameFromProductLine(line, { spec: "LM8UU" })).toBe(line);
    // With a material the name has one line, which does not fit it. Nothing
    // safe is shorter ("Assortment" says nothing): the label cuts the line.
    expect(
      nameFromProductLine(line, { spec: "LM8UU", material: "Steel" }),
    ).toBe(line);
  });

  it("takes the size the owner typed for the item into account when filling a name", () => {
    expect(
      nameAndSpecToFill({ spec: "LM8UU" }, "Linear Bearing Assortment"),
    ).toEqual({ name: "Linear Bearing Assortment" });
    expect(nameAndSpecToFill({}, "Linear Bearing Assortment")).toEqual({
      name: "Linear Bearing Assortment",
    });
  });
});

describe("the rule's steps", () => {
  it("(a) keeps the cleaned line whole whenever it prints whole", () => {
    expect(nameFromProductLine("M3x8 Socket Head Cap Screw (50PCS)")).toBe(
      "Socket Head Cap Screw",
    );
    expect(nameFromProductLine("Torsion Spring 90 Degree (10PCS)")).toBe(
      "Torsion Spring 90 Degree",
    );
  });

  it("(b) leaves out what follows a comma, for, with or a dash, when the rest names the thing and nothing that tells parts apart goes", () => {
    const material = { material: "Steel" };
    expect(nameFromProductLine("M3x8 SHCS, Stainless Steel", material)).toBe(
      "SHCS",
    );
    expect(
      nameFromProductLine("M4 Hex Bolt for Machine Frames", material),
    ).toBe("Hex Bolt");
    // A model after the separator is not dropped: it tells two parts apart.
    expect(
      nameFromProductLine("M4 Hex Bolt, Grade 8.8 Zinc Coated Long", material),
    ).toBe("Hex Bolt, Grade 8.8 Zinc Coated Long");
    expect(
      nameFromProductLine("Stepper Driver, TMC2209 Silent Module", material),
    ).toBe("Stepper Driver, TMC2209 Silent Module");
  });

  it("(b) leaves out the material when it is known and printed in the line", () => {
    expect(
      nameFromProductLine("M3 Stainless Steel Button Head Screw", {
        material: "Stainless Steel",
      }),
    ).toBe("Button Head Screw");
  });

  it("(c) drops describing words from the front of a line that ends in its noun, and no others", () => {
    const heat = "M3x5x4 Round Threaded Brass Heat-Insert Nut (20PCS) - AB012";
    expect(nameFromProductLine(heat, { material: "Brass" })).toBe(
      "Heat-Insert Nut",
    );
    expect(nameFromProductLine(heat)).toBe("Brass Heat-Insert Nut");
    // "Socket" and "Head" tell screws apart: they are not dropped.
    expect(
      nameFromProductLine("M3x8 Socket Head Cap Screw", { material: "Steel" }),
    ).toBe("Socket Head Cap Screw");
    // A line that does not end in its noun is not cut down to its end.
    expect(nameFromProductLine("Torsion Spring 90 Degree")).toBe(
      "Torsion Spring 90 Degree",
    );
    expect(nameFromProductLine("Spring Assortment Kit")).toBe(
      "Spring Assortment Kit",
    );
    expect(nameFromProductLine("O-Ring Assortment NBR (225PCS)")).toBe(
      "O-Ring Assortment NBR",
    );
    expect(nameFromProductLine("Fan 4010 24V Hydraulic Bearing")).toBe(
      "Fan 4010 24V Hydraulic Bearing",
    );
  });

  it("(e) keeps what identifies a part", () => {
    for (const [line, name, spec] of [
      ["4010 Axial Fan 24V", "Axial Fan 24V", "4010"],
      ["5015 Blower Fan 24V", "Blower Fan 24V", "5015"],
      ["NEMA 17 Stepper Motor 42-40", "Stepper Motor 42-40", "NEMA 17"],
      [
        "Wago 221-413 Lever Connector (10PCS)",
        "Wago 221-413 Lever Connector",
        null,
      ],
      ["Micro Limit Switch KW10", "Micro Limit Switch KW10", null],
      ["Stepper Driver TMC2209", "Stepper Driver TMC2209", null],
      ["XT60 Connector Male Female (5PCS)", "XT60 Connector Male Female", null],
      ["10k 0805 SMD Resistor (100PCS)", "10k 0805 SMD Resistor", null],
      [
        "10uF 25V Electrolytic Capacitor (50PCS)",
        "10uF 25V Electrolytic Capacitor",
        null,
      ],
      [
        "M3x10 Brass Standoff Male-Female (20PCS)",
        "Brass Standoff Male-Female",
        "M3x10",
      ],
      ["Compression Spring - AB099", "Compression Spring", null],
      ["Extension Spring - AB100", "Extension Spring", null],
    ] as const) {
      expect(nameFromProductLine(line), line).toBe(name);
      expect(specFromProductLine(line), line).toBe(spec);
    }
    // Two parts that the old shortening gave one name now get two.
    expect(nameFromProductLine("Compression Spring - AB099")).not.toBe(
      nameFromProductLine("Extension Spring - AB100"),
    );
    expect(
      nameFromProductLine("Wago 221-412 Lever Connector (10PCS)"),
    ).not.toBe(nameFromProductLine("Wago 221-413 Lever Connector (10PCS)"));
  });

  it("gives no name when what is left names nothing", () => {
    expect(nameFromProductLine("Kit (200PCS)")).toBeNull();
    expect(nameFromProductLine("Black")).toBeNull();
    expect(nameFromProductLine("M3x8 (50PCS) - AA175 Assortment")).toBeNull();
    // A model alone names a part.
    expect(nameFromProductLine("XT60 (5PCS)")).toBe("XT60");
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
