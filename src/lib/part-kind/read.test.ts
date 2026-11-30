import { describe, expect, it } from "vitest";
import { tablePlace } from "@/lib/variant-table";
import { type PartReading, readPart, readPartMemo, specSize } from "./read";

type Row = [
  name: string,
  spec: string | null,
  material: string | null,
  kind: string,
  expected: Record<string, unknown> | null,
];

/** A row of the specification's tables: the reading, or null. */
const row = (
  name: string,
  spec: string | null,
  material: string | null,
  expected: Record<string, unknown> | null,
  kind = "part",
): Row => [name, spec, material, kind, expected];

const screw = (
  head: string | null,
  thread: string | null,
  length: number | null,
  finish: string | null = "plain",
  half = false,
) => ({ kind: "machine-screw", head, thread, length, finish, half });
const nut = (
  style: string | null,
  thread: string | null,
  sized: boolean,
  finish: string | null = "plain",
) => ({ kind: "nut", style, thread, sized, finish });
const washer = (
  style: string | null,
  thread: string | null,
  finish: string | null = "plain",
) => ({ kind: "washer", style, thread, sits: thread !== null, finish });
const insert = (thread: string, size: string) => ({
  kind: "insert",
  thread,
  size,
  finish: "plain",
});

/** 2.5: every fastener row, then the names that must not be read. */
const FASTENERS: Row[] = [
  row("BHCS Machine Screw", "M3×12", null, screw("bhcs", "M3", 12)),
  row("SHCS Machine Screw", "M3×12", null, screw("shcs", "M3", 12)),
  row("FHCS Machine Screw", "M3×12", null, screw("fhcs", "M3", 12)),
  row("Socket cap screw", "M3×23", "Steel", screw("shcs", "M3", 23)),
  row("Socket cap bolt", "M3×10", null, screw("shcs", "M3", 10)),
  row("Button head screw", "M3×12", "Steel", screw("bhcs", "M3", 12)),
  row(
    "M3 x 12 BHCS Machine Screw (10PCS) - AA175",
    "M3×12",
    null,
    screw("bhcs", "M3", 12),
  ),
  row(
    "M3x12 BHCS Machine Screw (20PCS) - AA059",
    "M3×12",
    null,
    screw("bhcs", "M3", 12),
  ),
  row("BHCS Machine Screw", "", null, screw("bhcs", null, null)),
  row("BHCS Machine Screw", null, null, screw("bhcs", null, null)),
  row("SHCS Machine Screw", "M3×12 DIN912", null, screw("shcs", "M3", 12)),
  row(
    "SHCS Machine Screw Half Thread",
    "M3×12",
    null,
    screw("shcs", "M3", 12, "plain", true),
  ),
  row("Hex Head Cap Screw", "M6×20", null, screw(null, "M6", 20)),
  row("Screw", "M3×12", null, screw(null, "M3", 12)),
  row("Black machine screw", "M3×10", null, screw(null, "M3", 10, "black")),
  row(
    "Black BHCS Machine Screw",
    "M3×8",
    null,
    screw("bhcs", "M3", 8, "black"),
  ),
  row(
    "BHCS Machine Screw",
    "M3×8",
    "Black oxide",
    screw("bhcs", "M3", 8, "black"),
  ),
  row("BHCS Machine Screw", "M3.5×10", null, screw("bhcs", "M3.5", 10)),
  row("SHCS Machine Screw", "M12×40", null, screw("shcs", "M12", 40)),
  row("Hex Nut", "M3", null, nut("hex", "M3", true)),
  row("Hex Nut", "M3", "Nylon", nut("hex", "M3", true, "nylon")),
  row("Hex Nut x100", "M3", null, nut("hex", "M3", true)),
  row("Hex Nut Box of 50 pieces", "M3", null, nut("hex", "M3", true)),
  row("Nyloc Nut", "M4", null, nut("nyloc", "M4", true)),
  row("Nylon lock nut", "M3", null, nut("nyloc", "M3", true)),
  row(
    "M3 Hexagon Nylon Locking Nuts (DIN 985) - Stainless Steel (A2)",
    "M3",
    null,
    nut("nyloc", "M3", true),
  ),
  row("Hex Nut (DIN985)", "M3", null, nut("nyloc", "M3", true)),
  row(
    "Hexagon Nylon Locking Nut M3 (DIN985)",
    "M3",
    null,
    nut("nyloc", "M3", true),
  ),
  row("Self Locking Hex Nut", "M3", null, nut("nyloc", "M3", true)),
  row("Lock nut", "M3", null, nut(null, "M3", true)),
  row("Square Nut", "M3", null, nut("square", "M3", true)),
  row("Hex Nut", "M3×5", null, nut("hex", "M3", false)),
  row("Flat Washer", "M3", null, washer("flat", "M3")),
  row("Washer", "M3", null, washer("flat", "M3")),
  row("Nylon washer", "M3", null, washer("flat", "M3", "nylon")),
  row("Spring Washer", "M4", null, washer("spring", "M4")),
  row("Penny Washer", "M6", null, washer("large", "M6")),
  row(
    "Round Threaded Brass Heat-Insert Nut",
    "M3×5×4",
    "Brass",
    insert("M3", "M3×5×4"),
  ),
  row("Heat-set insert", "M3×5×4", "Brass", insert("M3", "M3×5×4")),
  row("Threaded insert", "M5", "Zinc alloy", insert("M5", "M5")),
];

const NOT_FASTENERS: Row[] = [
  row("Screw", "", null, null),
  row("Allen bolt", "M3×10", null, null),
  row("Wood screw", "M4×30", null, null),
  row("Grub screw", "M3×4", null, null),
  row("Set screw", "M3×4", null, null),
  row("Phillips Pan Head Screw", "M3×8", null, null),
  row("Torx Screw", "M4×10", null, null),
  row("Hex nut driver", "", null, null),
  row("Nut driver bit", "", null, null),
  row("T-Nut", "M6", null, null),
  row("Rivet Nut", "M4", null, null),
  row("Coupling Nut", "M8", null, null),
  row("Nylon Insert Nut", "M3", null, null),
  row("Lock washer and nut set", "", null, null),
  row("M3 screw assortment", "", null, null),
  row("Heat set inserts set XXL 760 pcs", "", null, null),
  row("Heat-set insert set", "M3×5×4", null, null),
  row("Threaded insert set", "M3×5×4", null, null),
  row("Pressure washer nozzle", "", null, null),
  row("Ferrule crimping tool", "", null, null),
  row("Hex Nut DIN 6923", "M8", null, null),
  row("Hex Nut - DIN6923", "M8", null, null),
  row("Flat Washer (DIN9021)", "M5", null, null),
  row("Washer (DIN433)", "M3", null, null),
  row("Nut (DIN439)", "M3", null, null),
  row("Hex Nut (ISO4035)", "M3", null, null),
  row("Socket cap screw - DIN7984", "M3×10", null, null),
  row("Socket Head Cap Screw (ISO7380)", "M3×10", null, null),
  row("Socket cap screw", "M3×10", null, null, "tool"),
  row("Hex Nut", "M3", null, null, "tool"),
];

/** 2.6 */
const lever = (line: string | null, conductors: number | null) => ({
  kind: "lever-connector",
  line,
  conductors,
});
const LEVERS: Row[] = [
  row("Wago 221-413", null, null, lever("221-4", 3)),
  row(
    "Wago 221-413 3-Conductor Splicing Connector; Max 4mm (50 pcs)",
    null,
    null,
    lever("221-4", 3),
  ),
  row("WAGO 221-415/K006-000", null, null, lever("221-4", 5)),
  row("Wago 221 3-way", null, null, lever("221", 3)),
  row("Wago 221", "3-way", null, lever("221", 3)),
  row("Wago 221 5-way 6mm²", null, null, lever("221-6", 5)),
  row("Wago 221 4mm 3-way", null, null, lever("221-4", 3)),
  row("Wago lever connector", "221-415", null, lever("221-4", 5)),
  row("Lever connector", "5-way", null, lever(null, 5)),
  row(
    "WAGO 222-412 Lever-nuts 2 Conductor Compact Connectors 50 PK",
    null,
    null,
    lever("222", 2),
  ),
  row("LEVER-NUTS 3 conductor Box of 50 pieces", null, null, lever(null, 3)),
  row("Wago 221-413 2-way", null, null, lever("221-4", null)),
  row("Wago", null, null, null),
  row("Wago 221-500 mounting carrier", null, null, null),
  row(
    "WAGO 2273-203 3 Conductor COMPACT PUSH WIRE Splicing Connector",
    null,
    null,
    null,
  ),
  row("Wago 221 mounting carrier", null, null, null),
  row("Wago 221-414", null, null, null),
  row("221-2411 inline connector", null, null, null),
  row("3 Way Compact Splicing Connector 4mm2", null, null, null),
  row("Lever-Nut Assortment Pocket Pack", null, null, null),
  row("Wago 221-413 x10", null, null, null),
  row("Wago 222-613", null, null, null),
];

/** 2.7 */
const ferrule = (mm2: number | null, extra: Record<string, unknown> = {}) => ({
  kind: "ferrule",
  mm2,
  awg: null,
  pin: null,
  twin: false,
  bare: false,
  colour: null,
  ...extra,
});
const FERRULES: Row[] = [
  row(
    "Insulated ferrule, grey",
    "0.75 mm²",
    null,
    ferrule(0.75, { colour: "grey" }),
  ),
  row(
    "Bootlace ferrule 0,75mm2 white",
    null,
    null,
    ferrule(0.75, { colour: "white" }),
  ),
  row("Bootlace ferrule", "0.75 mm²", null, ferrule(0.75)),
  row(
    "Twin ferrule 2 x 0.75mm² grey",
    null,
    null,
    ferrule(0.75, { twin: true, colour: "grey" }),
  ),
  row("Uninsulated ferrule 1.5 mm²", null, null, ferrule(1.5, { bare: true })),
  row("AI 0,75-8 GY ferrule", null, null, ferrule(0.75, { pin: 8 })),
  row("Ferrule grey", null, null, ferrule(null, { colour: "grey" })),
  row("Ferrule 18 AWG", null, null, ferrule(null, { awg: 18 })),
  row("Ferrule crimping tool", null, null, null),
  row("Compression ferrule 15mm", null, null, null),
  row("Ferrule", "15", null, null),
  row("Ferrules 22-10 AWG", null, null, null),
  row("Ferrule kit 0.5-2.5 mm²", null, null, null),
  row(
    "RS PRO Insulated Crimp Bootlace Ferrule, 8mm Pin Length, 1.5mm Pin Diameter, 0.75mm2 Wire Size, Blue",
    null,
    null,
    null,
  ),
  row(
    "Jameco ValuePro Ferrule Terminal Crimp Kit, 1200 Pieces",
    null,
    null,
    null,
  ),
];

/** 2.8 */
const crimp = (
  type: string | null,
  stud: string | null,
  tab: number | null,
  colour: string | null,
) => ({ kind: "crimp-terminal", type, stud, tab, colour });
const CRIMPS: Row[] = [
  row("Red ring terminal", "M4", null, crimp("ring", "M4", null, "red")),
  row("Ring terminal blue M6", null, null, crimp("ring", "M6", null, "blue")),
  row(
    "Spade connector M4 stud red",
    null,
    null,
    crimp("fork", "M4", null, "red"),
  ),
  row("Red female spade", "6.3 mm", null, crimp("female", null, 6.3, "red")),
  row("Red male blade", "6.3 mm", null, crimp("male", null, 6.3, "red")),
  row(
    "Female spade connector 4.8 x 0.8mm tab red",
    null,
    null,
    crimp("female", null, 4.8, "red"),
  ),
  row("Yellow butt splice", null, null, crimp("butt", null, null, "yellow")),
  row("Spade connector red", null, null, crimp(null, null, null, "red")),
  row(
    "Ring terminal M4 0.5-1.5mm²",
    null,
    null,
    crimp("ring", "M4", null, null),
  ),
  row("O-ring", "M4", null, null),
  row("Red heat shrink butt splice", null, null, null),
  row("Crimping pliers", null, null, null),
  row("#8 ring terminal red", null, null, null),
  row("Red bullet connector 4 mm", null, null, null),
  row(
    "Feggizuli 280pcs Crimp Connectors Spade Connectors, 15 Types Crimp Terminals",
    null,
    null,
    null,
  ),
  row("Ring terminal red and blue M4", null, null, null),
];

function check([name, spec, material, kind, expected]: Row) {
  const reading = readPart({ name, spec, material, kind });
  if (expected === null) {
    expect(reading, `${name} | ${spec} | ${material}`).toBeNull();
  } else {
    expect(reading, `${name} | ${spec} | ${material}`).toEqual(expected);
  }
}

describe("readPart, the specification's tables", () => {
  it("reads the machine screws, nuts, washers and inserts of 2.5", () => {
    for (const r of FASTENERS) check(r);
  });

  it("does not read what 2.5 says must not be read", () => {
    for (const r of NOT_FASTENERS) check(r);
  });

  it("reads the lever connectors of 2.6, and refuses the others", () => {
    for (const r of LEVERS) check(r);
  });

  it("reads the ferrules of 2.7, and refuses the others", () => {
    for (const r of FERRULES) check(r);
  });

  it("reads the insulated crimp terminals of 2.8, and refuses the others", () => {
    for (const r of CRIMPS) check(r);
  });
});

describe("readPart, the rules", () => {
  it("takes the thread from the Size field only", () => {
    const reading = readPart({
      name: "BHCS Machine Screw M4",
      spec: "M3×8",
    });
    expect(reading).toMatchObject({ kind: "machine-screw", thread: "M3" });
    // The name's M4 is a word it must know: it does, as a size word.
    const bare = readPart({ name: "BHCS Machine Screw M4", spec: null });
    expect(bare).toMatchObject({ thread: null, length: null });
  });

  it("does not size a nut that has a length", () => {
    expect(readPart({ name: "Hex Nut", spec: "M3×5" })).toMatchObject({
      kind: "nut",
      thread: "M3",
      sized: false,
    });
    expect(readPart({ name: "Hex Nut", spec: "M3-0.5" })).toMatchObject({
      sized: true,
    });
  });

  it("groups a lock nut but gives it no style", () => {
    expect(readPart({ name: "Lock nut", spec: "M3" })).toMatchObject({
      kind: "nut",
      style: null,
    });
  });

  it("never reads a tool", () => {
    expect(
      readPart({ name: "Socket cap screw", spec: "M3×10", kind: "tool" }),
    ).toBeNull();
    expect(readPart({ name: "   ", spec: "M3" })).toBeNull();
    expect(readPart({ name: null })).toBeNull();
    expect(readPart({ name: undefined })).toBeNull();
  });

  it("reads a size from a spec in the forms people type", () => {
    expect(specSize("M3×12")).toEqual({ thread: "M3", numbers: [12] });
    expect(specSize("m3 x 12")).toEqual({ thread: "M3", numbers: [12] });
    expect(specSize("M3x12mm")).toEqual({ thread: "M3", numbers: [12] });
    expect(specSize("M3-0.5×8")).toEqual({ thread: "M3", numbers: [8] });
    expect(specSize("M3×0.5×8")).toEqual({ thread: "M3", numbers: [8] });
    expect(specSize("M3×5×4")).toEqual({ thread: "M3", numbers: [5, 4] });
    expect(specSize("M3 x D5 x L4")).toEqual({ thread: "M3", numbers: [5, 4] });
    expect(specSize("M3")).toEqual({ thread: "M3", numbers: [] });
    expect(specSize("M12×1.5×40")).toEqual({ thread: "M12", numbers: [40] });
    expect(specSize("M3.5×10")).toEqual({ thread: "M3.5", numbers: [10] });
    // With no standards to accept (the default) a standard is refused; a grade is not.
    expect(specSize("M3×12 DIN912")).toBeNull();
    expect(specSize("M3×12 A2")).toEqual({ thread: "M3", numbers: [12] });
    expect(specSize("M3 12")).toBeNull();
    expect(specSize("")).toBeNull();
    expect(specSize(null)).toBeNull();
    expect(specSize("608-2RS")).toBeNull();
    expect(specSize("M")).toBeNull();
  });

  it("reads a size that a standard of the head, or one grade, follows", () => {
    const shcs = [912, 4762];
    for (const spec of [
      "M3×12 DIN912",
      "M3×12 DIN 912",
      "M3×12 ISO4762",
      "M3×12 ISO 4762",
      "m3 x 12 mm din 912",
      "M3×12 DIN912 A2",
      "M3×12 A2-70 ISO 4762",
      "M3×12 A2",
      "M3×12 A4",
      "M3×12 A2-70",
      "M3×12 A4-80",
      "M3×12 8.8",
      "M3×12 10.9",
      "M3×12 12.9",
    ]) {
      expect(specSize(spec, shcs), spec).toEqual({
        thread: "M3",
        numbers: [12],
      });
    }
    expect(specSize("M4 DIN934", [934, 4032])).toEqual({
      thread: "M4",
      numbers: [],
    });
    for (const spec of [
      "M3×12 DIN913", // a number of no list given
      "M3×12 DIN 7380", // another head's
      "M3×12 DIN912 ISO4762", // two standards
      "M3×12 DIN912 DIN912",
      "M3×12 DIN 912 1", // a standard with a second number
      "M3×12 DIN912-1",
      "M3×12 DIN912 half thread",
      "M3×12 half thread",
      "M3×12 A2-80", // not one of the grades
      "M3×12 A2 A4", // two grades
      "M3×12 A2 8.8",
      "M3×12 A3",
      "M3×12 8.9",
      "M3×12 EN912",
      "M3×12 912",
      "M3×12 DIN",
      "M3×12 black",
      "M3×12 DIN912 black",
      "M3 12 A2",
    ]) {
      expect(specSize(spec, shcs), spec).toBeNull();
    }
  });

  it("puts a size with a standard or a grade after it in a cell, in every fastener kind", () => {
    const cases: [name: string, specs: string[], expected: object][] = [
      [
        "SHCS Machine Screw",
        ["M3×12 DIN912", "M3×12 DIN 912", "M3×12 ISO4762", "M3×12 ISO 4762"],
        screw("shcs", "M3", 12),
      ],
      [
        "BHCS Machine Screw",
        ["M3×12 ISO7380", "M3×12 ISO 7380", "M3×12 DIN7380"],
        screw("bhcs", "M3", 12),
      ],
      [
        "FHCS Machine Screw",
        ["M3×12 DIN7991", "M3×12 ISO 10642", "M3×12 ISO10642"],
        screw("fhcs", "M3", 12),
      ],
      [
        "Hex Nut",
        ["M4 DIN934", "M4 DIN 934", "M4 ISO4032", "M4 ISO 4032"],
        nut("hex", "M4", true),
      ],
      ["Nyloc Nut", ["M4 DIN985", "M4 DIN 985"], nut("nyloc", "M4", true)],
      ["Square Nut", ["M4 DIN562"], nut("square", "M4", true)],
      [
        "Flat Washer",
        ["M4 DIN125", "M4 DIN 125", "M4 ISO7089", "M4 ISO 7089"],
        washer("flat", "M4"),
      ],
      ["Penny Washer", ["M4 DIN9021", "M4 ISO 7093"], washer("large", "M4")],
    ];
    for (const [name, specs, expected] of cases) {
      for (const spec of specs) {
        const reading = readPart({ name, spec });
        expect(reading, `${name} | ${spec}`).toEqual(expected);
        expect(
          reading && tablePlace(reading),
          `${name} | ${spec}`,
        ).toHaveProperty("tableKey");
      }
    }
    // A grade after the size counts in every kind, with or without a standard.
    const grades = ["A2", "A4", "A2-70", "A4-80", "8.8", "10.9", "12.9"];
    for (const grade of grades) {
      expect(
        readPart({ name: "SHCS Machine Screw", spec: `M3×12 ${grade}` }),
      ).toEqual(screw("shcs", "M3", 12));
      expect(
        readPart({ name: "BHCS Machine Screw", spec: `M3×12 ${grade}` }),
      ).toEqual(screw("bhcs", "M3", 12));
      expect(
        readPart({ name: "FHCS Machine Screw", spec: `M3×12 ${grade}` }),
      ).toEqual(screw("fhcs", "M3", 12));
      // A decimal grade straight after a bare thread ("M4 8.8") is not read:
      // `threadSize` takes "M48.8" from it, as the size filter does, so the
      // thread of the item is not M4. The nut or washer stays out of a cell.
      if (/^a/i.test(grade)) {
        expect(readPart({ name: "Hex Nut", spec: `M4 ${grade}` })).toEqual(
          nut("hex", "M4", true),
        );
        expect(readPart({ name: "Flat Washer", spec: `M4 ${grade}` })).toEqual(
          washer("flat", "M4"),
        );
      } else {
        expect(
          readPart({ name: "Hex Nut", spec: `M4 ${grade}` }),
        ).toMatchObject({ kind: "nut", sized: false });
      }
      expect(
        readPart({
          name: "Heat-set insert",
          spec: `M3×5×4 ${grade}`,
          material: "Brass",
        }),
      ).toEqual(insert("M3", "M3×5×4"));
    }
    expect(
      readPart({ name: "SHCS Machine Screw", spec: "M3×12 DIN912 A2" }),
    ).toEqual(screw("shcs", "M3", 12));
    expect(readPart({ name: "Screw", spec: "M3×12 A2" })).toEqual(
      screw(null, "M3", 12),
    );
  });

  it("keeps a size unread when what follows it is not the name's standard or a grade", () => {
    const unread: [string, string, object][] = [
      // a standard of another head, or of no list
      ["SHCS Machine Screw", "M3×12 ISO 7380", screw("shcs", "M3", null)],
      ["BHCS Machine Screw", "M3×12 DIN912", screw("bhcs", "M3", null)],
      ["FHCS Machine Screw", "M3×12 DIN 4762", screw("fhcs", "M3", null)],
      ["SHCS Machine Screw", "M3×12 DIN913", screw("shcs", "M3", null)],
      // two standards, a standard with a second number
      ["SHCS Machine Screw", "M3×12 DIN912 ISO4762", screw("shcs", "M3", null)],
      ["SHCS Machine Screw", "M3×12 DIN 912 1", screw("shcs", "M3", null)],
      ["BHCS Machine Screw", "M3×12 ISO 7380-1", screw("bhcs", "M3", null)],
      // a half thread, a finish, two grades
      [
        "SHCS Machine Screw",
        "M3×12 DIN912 half thread",
        screw("shcs", "M3", null),
      ],
      ["SHCS Machine Screw", "M3×12 A2 A4", screw("shcs", "M3", null)],
      ["SHCS Machine Screw", "M3×12 A2-80", screw("shcs", "M3", null)],
      // no standard may follow a name that gave no head or style
      ["Screw", "M3×12 DIN912", screw(null, "M3", null)],
      ["Hex Head Cap Screw", "M6×20 DIN912", screw(null, "M6", null)],
      // a nut or washer of another style than the number's
      ["Hex Nut", "M4 DIN985", nut("hex", "M4", false)],
      ["Nyloc Nut", "M4 DIN934", nut("nyloc", "M4", false)],
      ["Lock nut", "M4 DIN934", nut(null, "M4", false)],
      ["Flat Washer", "M4 DIN9021", washer("flat", "M4")],
      ["Hex Nut", "M4×5 A2", nut("hex", "M4", false)],
    ];
    for (const [name, spec, expected] of unread) {
      const reading = readPart({ name, spec });
      // The washer's `sits` and the rest of each reading are whatever they were.
      expect(reading, `${name} | ${spec}`).toMatchObject(
        "sits" in expected
          ? { kind: "washer", style: "flat", sits: false }
          : expected,
      );
    }
    // An insert has no standard: only a grade may follow its size.
    expect(
      readPart({ name: "Heat-set insert", spec: "M3×5×4 DIN912" }),
    ).toMatchObject({ kind: "insert", size: null });
    expect(
      readPart({ name: "Heat-set insert", spec: "M3×5×4 half thread" }),
    ).toMatchObject({ kind: "insert", size: null });
  });

  it("gives two finishes at once no finish", () => {
    expect(
      readPart({ name: "Black Washer", spec: "M3", material: "Brass" }),
    ).toMatchObject({ kind: "washer", finish: null });
    expect(readPart({ name: "Black Nylon Washer", spec: "M3" })).toMatchObject({
      kind: "washer",
      finish: null,
    });
  });

  it("reads a finish written as is the same finish whatever its case or whitespace", () => {
    const finish = (material: string) =>
      readPart({ name: "Hex Nut", spec: "M4", material }) as {
        finish: string | null;
      } | null;
    expect(finish("Anodised aluminium")?.finish).toBe("anodised aluminium");
    expect(finish(" ANODISED \t aluminium")?.finish).toBe("anodised aluminium");
  });

  it("refuses every kind of assortment, but not heat-set", () => {
    for (const name of [
      "Hex Nut Assortment",
      "Hex Nut Kit",
      "Assorted Washers",
      "Mixed Hex Nuts",
      "Hex Nut Selection",
      "Hex Nut Variety Pack",
      "Various Hex Nuts",
    ]) {
      expect(readPart({ name, spec: "M3" }), name).toBeNull();
    }
    expect(
      readPart({ name: "Heat set insert", spec: "M3×5×4" }),
    ).not.toBeNull();
  });

  it("refuses a name that reads as two electrical kinds", () => {
    expect(readPart({ name: "Ferrule ring terminal", spec: "M4" })).toBeNull();
    expect(
      readPart({ name: "Wago lever nut ferrule 0.75 mm²", spec: null }),
    ).toBeNull();
  });

  it("refuses two different lever connector numbers", () => {
    expect(readPart({ name: "Wago 221-413", spec: "221-415" })).toBeNull();
    expect(readPart({ name: "Wago 221-413", spec: "221-413" })).toMatchObject({
      conductors: 3,
    });
  });

  it("reads a twin ferrule's colour and a pinned ferrule", () => {
    expect(
      readPart({ name: "Ferrule light blue", spec: "1 mm²" }),
    ).toMatchObject({ mm2: 1, colour: "light blue" });
    expect(
      readPart({ name: "Ferrule gray violet", spec: "1 mm²" }),
    ).toMatchObject({ mm2: 1, colour: null });
    expect(readPart({ name: "Ferrule gray", spec: "2.5" })).toMatchObject({
      mm2: 2.5,
      colour: "grey",
    });
    expect(
      readPart({ name: "Ferrule 0.75 mm² 8 mm pin length", spec: null }),
    ).toMatchObject({ mm2: 0.75, pin: 8 });
    expect(
      readPart({ name: "Ferrule", spec: "0.75 mm² and 1.5 mm²" }),
    ).toBeNull();
    expect(
      readPart({ name: "Ferrule 0.75 mm² 1.5 mm²", spec: null }),
    ).toMatchObject({ mm2: null });
  });

  it("reads a crimp tab as 4.8 for 4.75 and 6.3 for 6.35", () => {
    expect(
      readPart({ name: "Red female spade", spec: "4.75 mm" }),
    ).toMatchObject({ tab: 4.8 });
    expect(
      readPart({ name: "Red female spade", spec: "6.35 x 0.8 mm" }),
    ).toMatchObject({ tab: 6.3 });
    expect(
      readPart({ name: "Red female spade 0.8 x 6.3 mm", spec: null }),
    ).toMatchObject({ tab: 6.3 });
    expect(readPart({ name: "Red ring terminal 6.3", spec: "M4" })).toBeNull();
  });

  it("never throws", () => {
    let seed = 12345;
    const next = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed;
    };
    const pieces = [
      "BHCS",
      "Machine Screw",
      "Hex Nut",
      "Wago 221-413",
      "ferrule",
      "ring terminal",
      "M3×12",
      "(10PCS)",
      "- AA175",
      "x100",
      "0,75mm²",
      "2 x 1.5",
      "AWG",
      "\u0000",
      "\n",
      "‮",
      "😀",
      "é",
      "—",
      " ",
      "((((",
      "1.5.5.5",
    ];
    for (let n = 0; n < 2000; n++) {
      let text = "";
      const count = next() % 12;
      for (let i = 0; i < count; i++) {
        text += pieces[next() % pieces.length] + (next() % 2 ? " " : "");
      }
      if (n % 400 === 0) text = text.repeat(200);
      expect(() => {
        readPart({ name: text, spec: text.slice(0, 20), material: text });
        readPart({ name: null, spec: text, material: text, kind: text });
      }).not.toThrow();
    }
    const huge = "a".repeat(10_000);
    const start = Date.now();
    expect(readPart({ name: huge, spec: huge })).toBeNull();
    expect(readPart({ name: " ".repeat(10_000) })).toBeNull();
    expect(readPart({ name: `ferrule ${"1 ".repeat(5000)}` })).toBeNull();
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it("keeps answering right when the memo fills up and is cleared", () => {
    const wanted = readPart({ name: "SHCS Machine Screw", spec: "M3×12" });
    for (let i = 0; i < 50_005; i++) {
      readPartMemo({ name: `Widget ${i}`, spec: null });
      if (i % 20_000 === 0) {
        expect(
          readPartMemo({ name: "SHCS Machine Screw", spec: "M3×12" }),
        ).toEqual(wanted);
      }
    }
    expect(readPartMemo({ name: "SHCS Machine Screw", spec: "M3×12" })).toEqual(
      wanted,
    );
  });

  it("reads a size as the app stores it: a typed x is kept as the multiplication sign", () => {
    // formatSpec turns "2 x 0.75 mm²" into "2×0.75 mm²" before it is saved.
    expect(
      readPart({ name: "Twin ferrule grey", spec: "2×0.75 mm²" }),
    ).toMatchObject({ kind: "ferrule", mm2: 0.75, twin: true, colour: "grey" });
    expect(
      readPart({ name: "Red female spade", spec: "0.8×6.3 mm" }),
    ).toMatchObject({ kind: "crimp-terminal", type: "female", tab: 6.3 });
  });

  it("never reads a spade tab as a female blade: a tab is the male part", () => {
    // Verifier finding R-R1. A bare "spade tab" names no type; "male" with
    // "tab" is male; the female rows still need "female" or "receptacle".
    for (const [name, spec] of [
      ["Spade tab 6.3 red", null],
      ["Red spade tab", "6.3 mm"],
      ["Insulated spade tab 6.3mm red", null],
    ] as const) {
      expect(readPart({ name, spec }), name).toBeNull();
    }
    expect(readPart({ name: "Male spade tab 6.3 red", spec: null })).toEqual(
      crimp("male", null, 6.3, "red"),
    );
    expect(
      readPart({ name: "Female spade connector 4.8 x 0.8mm tab red" }),
    ).toEqual(crimp("female", null, 4.8, "red"));
  });

  it("needs a second word with receptacle", () => {
    // Verifier finding R-R9.
    expect(readPart({ name: "Receptacle", spec: null })).toBeNull();
    expect(readPart({ name: "Receptacle", spec: "6.3 mm" })).toBeNull();
    expect(readPart({ name: "Receptacle blade red", spec: "6.3" })).toEqual(
      crimp("female", null, 6.3, "red"),
    );
  });

  it("does not take a plumbing ferrule for a wire ferrule", () => {
    // Verifier finding R-R4: 6, 10 and 35 are pipe sizes too, and olive is a
    // compression ring.
    for (const spec of ["6", "10", "35"]) {
      expect(readPart({ name: "Ferrule", spec }), spec).toBeNull();
      expect(readPart({ name: "Copper ferrule", spec }), spec).toBeNull();
    }
    expect(readPart({ name: "Ferrule olive", spec: null })).toBeNull();
    // With a word that says "wire", or with the unit, the same numbers read.
    expect(readPart({ name: "Bootlace ferrule", spec: "10" })).toMatchObject({
      mm2: 10,
    });
    expect(readPart({ name: "Insulated ferrule", spec: "6" })).toMatchObject({
      mm2: 6,
    });
    expect(readPart({ name: "Ferrule", spec: "10 mm²" })).toMatchObject({
      mm2: 10,
    });
    expect(readPart({ name: "Ferrule olive crimp", spec: "1" })).toMatchObject({
      mm2: 1,
    });
    // A size that is not a pipe size reads as before.
    expect(readPart({ name: "Ferrule", spec: "2.5" })).toMatchObject({
      mm2: 2.5,
    });
  });

  it("refuses numbers that no product has", () => {
    // Verifier finding R-R7.
    expect(readPart({ name: "Wago 221 8 way" })).toBeNull();
    expect(readPart({ name: "Wago 221 1 way" })).toBeNull();
    expect(readPart({ name: "Wago 221 5 way" })).toMatchObject({
      conductors: 5,
    });
    expect(readPart({ name: "Wago 221-413 6mm²" })).toBeNull();
    expect(readPart({ name: "Wago 221-613 6mm²" })).toMatchObject({
      line: "221-6",
    });
    expect(
      readPart({ name: "SHCS Machine Screw", spec: "M3x1.5" }),
    ).toMatchObject({ kind: "machine-screw", head: "shcs", length: null });
    expect(
      readPart({ name: "SHCS Machine Screw", spec: "M3x2" }),
    ).toMatchObject({ length: 2 });
  });

  it("treats polished and passivated as a plain finish", () => {
    // Verifier finding R-R8.
    for (const material of ["Polished", "Passivated"]) {
      expect(
        readPart({ name: "Socket cap screw", spec: "M3×12", material }),
      ).toMatchObject({ finish: "plain" });
    }
    expect(
      readPart({ name: "Hex nut", spec: "M3", material: "PA66" }),
    ).toMatchObject({ finish: "pa66" });
  });

  it("gives the same answer twice, and the memo gives what the function gives", () => {
    const facts = [
      { name: "BHCS Machine Screw", spec: "M3×12" },
      { name: "Hex Nut", spec: "M3", material: "Nylon" },
      { name: "Wago 221-413" },
      { name: "Wood screw", spec: "M4×30" },
      { name: "Socket cap screw", spec: "M3×10", kind: "tool" },
    ];
    for (const fact of facts) {
      const once: PartReading | null = readPart(fact);
      expect(readPart(fact)).toEqual(once);
      expect(readPartMemo(fact)).toEqual(once);
      expect(readPartMemo(fact)).toEqual(once);
    }
  });
});

const dowel = (
  diameter: number | null,
  length: number | null,
  finish: string | null = "plain",
) => ({ kind: "dowel-pin", diameter, length, finish });
const magnet = (
  disc: boolean,
  diameter: number | null,
  thickness: number | null,
) => ({ kind: "magnet", disc, diameter, thickness });
const plunger = (
  smooth: boolean,
  diameter: number | null,
  length: number | null,
) => ({ kind: "spring-plunger", smooth, diameter, length });
const tapping = (
  head: string | null,
  size: string | null,
  length: number | null,
  finish: string | null = "plain",
) => ({ kind: "self-tapping-screw", head, size, length, finish });

const read = (
  name: string,
  spec: string | null = null,
  material: string | null = null,
) => readPart({ kind: "part", name, spec, material });

describe("readPart, the dowel pins, magnets, plungers and self-tapping screws", () => {
  it("reads the thirty sample items", () => {
    for (const length of [6, 8, 10, 12, 16, 20, 25, 30, 35, 40, 50]) {
      expect(read("D3 Dowel Pin", `3×${length} mm`, "Stainless Steel")).toEqual(
        dowel(3, length),
      );
    }
    for (const length of [10, 20, 30, 40, 50]) {
      expect(read("D5 Dowel Pin", `5×${length} mm`, "Stainless Steel")).toEqual(
        dowel(5, length),
      );
    }
    for (const diameter of [5, 6, 10, 20, 25]) {
      expect(read("Round Magnet", `${diameter}×3 mm`, "Neodymium N52")).toEqual(
        magnet(true, diameter, 3),
      );
    }
    for (const length of [8, 10, 12]) {
      expect(read("Self Tapping Screw", `BT3×${length}`)).toEqual(
        tapping("bhcs", "BT3", length),
      );
    }
    for (const [d, length] of [
      [2, 3],
      [3, 4],
      [4, 5],
    ]) {
      expect(read("Smooth Ball Spring Plunger", `${d}×${length} mm`)).toEqual(
        plunger(true, d as number, length as number),
      );
    }
    expect(read("Flat Washer", "M3×6×0.5", "Carbon Steel")).toEqual(
      washer("flat", "M3"),
    );
    expect(read("Square Nut", "M3", "Carbon Steel")).toEqual(
      nut("square", "M3", true),
    );
    expect(read("Self Locking Nut", "M3", "Carbon Steel")).toEqual(
      nut("nyloc", "M3", true),
    );
  });

  it("reads a dowel pin from the name, the tolerance class and the standard", () => {
    expect(read("D3 Dowel Pin 3x16", "", "Stainless")).toEqual(dowel(3, 16));
    expect(read("Parallel pin ISO 2338", "6 x 30", "A2")).toEqual(dowel(6, 30));
    expect(read("Dowel Pin 6 m6 x 30", "", "Steel")).toEqual(dowel(6, 30));
    expect(read("Dowel Pin", "6m6×30", "Steel")).toEqual(dowel(6, 30));
    expect(read("Dowel Pin", "3×10", "Black oxide")).toEqual(
      dowel(3, 10, "black"),
    );
  });

  it("gives a dowel pin no size when the name and the size disagree, and keeps the kind", () => {
    expect(read("D3 Dowel Pin", "5×10 mm", "Stainless")).toEqual(
      dowel(null, null),
    );
    expect(read("Dowel Pin", "3 mm", "Stainless")).toEqual(dowel(null, null));
  });

  it("does not read Dowel Screw, Spring Pin, a roll pin or a wooden dowel as a dowel pin", () => {
    for (const [name, spec] of [
      ["Dowel Screw", "6×40"],
      ["Spring Pin", "3×10"],
      ["Roll Pin Dowel", "3×10"],
      ["Wooden Dowel Pin", "8×30"],
      ["Grooved dowel pin", "3×10"],
      ["Dowel Pin ISO 8735", "6×20"],
      ['Dowel Pin 1/8" x 1"', ""],
    ] as const) {
      expect(read(name, spec, "Steel"), name).toBeNull();
    }
  });

  it("reads Ring Magnet as a magnet that is not a disc, and a magnet with a hole too", () => {
    expect(read("Ring Magnet", "10×5×3", "N52")).toEqual(
      magnet(false, null, null),
    );
    expect(read("Disc Countersunk Hole Magnet", "10×3", "N35")).toEqual(
      magnet(false, 10, 3),
    );
    expect(read("Magnet", "10×3 mm", "N52")).toEqual(magnet(false, 10, 3));
    expect(read("Round Magnet", "5×10 mm", "N52")).toEqual(
      magnet(false, 5, 10),
    );
    expect(read("Round Magnet", "20×5")).toEqual(magnet(true, 20, 5));
    expect(read("Disk Magnet N42", "12.7×3.2")).toEqual(
      magnet(true, 12.7, 3.2),
    );
  });

  it("does not read a hook, screw or stud magnet, or a magnetic sticker", () => {
    expect(read("Round Magnet with screw", "16×5")).toBeNull();
    expect(read("Magnet Hook", "")).toBeNull();
    expect(read("Round Magnetic Sticker", "20×1")).toBeNull();
  });

  it("reads a plunger as smooth only when the name says smooth", () => {
    expect(read("Press-Fit Ball Plunger", "4×5")).toEqual(plunger(true, 4, 5));
    expect(read("Ball Spring Plunger", "3×4")).toEqual(plunger(false, 3, 4));
    expect(read("Smooth threaded ball plunger", "3×4")).toEqual(
      plunger(false, 3, 4),
    );
    expect(read("Threaded Ball Plunger", "M5×12")).toEqual(
      plunger(false, null, null),
    );
    expect(read("Smooth Ball Spring Plunger", "6×7 mm")).toEqual(
      plunger(true, 6, 7),
    );
  });

  it("reads Indexing Plunger as nothing", () => {
    expect(read("Indexing Plunger", "8×20")).toBeNull();
    expect(read("Retractable Plunger", "")).toBeNull();
  });

  it("reads the head of a self-tapping screw only as the name states it", () => {
    expect(read("BHCS Self Tapping Screw", "BT3×8", "Black")).toEqual(
      tapping("bhcs", "BT3", 8, "black"),
    );
    expect(read("Socket Cap Self Tapping Screw", "BT3×25")).toEqual(
      tapping("shcs", "BT3", 25),
    );
    expect(read("Hex Socket Button Self Tapping Screw", "BT3×8")).toEqual(
      tapping("bhcs", "BT3", 8),
    );
    expect(read("Self Tapping Screw", "BT2.5×6")).toEqual(
      tapping("bhcs", "BT2.5", 6),
    );
    expect(read("Self Tapping Screw M3×12", "M3×12")).toEqual(
      tapping("bhcs", null, null),
    );
    expect(read("BT3x8 BHCS Self Tapping Screw", "")).toEqual(
      tapping("bhcs", "BT3", 8),
    );
  });

  it("reads a self-tapping screw whose name speaks of a cap or a head but not which with no head", () => {
    expect(read("Cap Self Tapping Screw", "BT3×8")).toEqual(
      tapping(null, "BT3", 8),
    );
    expect(read("Self Tapping Screw Cap", "BT3×8")).toEqual(
      tapping(null, "BT3", 8),
    );
    expect(read("Allen Head Self Tapping Screw", "BT3×8")).toEqual(
      tapping(null, "BT3", 8),
    );
    expect(read("Hex Socket Self Tapping Screw", "BT3×8")).toEqual(
      tapping("bhcs", "BT3", 8),
    );
  });

  it("reads a sheet metal or wood screw with the head other", () => {
    expect(read("Self Tapping Sheet Metal Screw", "BT3×8")).toEqual(
      tapping("other", "BT3", 8),
    );
    expect(read("Wood Self Tapping Screw", "BT3×8")).toEqual(
      tapping("other", "BT3", 8),
    );
  });

  it("reads a screw for metal with the head other, and a metal screw as a button head", () => {
    expect(read("Self Tapping Screw for Metal", "BT3×8")).toEqual(
      tapping("other", "BT3", 8),
    );
    expect(read("Self Tapping Screw for Metallic", "BT3×8")).toEqual(
      tapping("other", "BT3", 8),
    );
    expect(read("Metal Self Tapping Screw", "BT3×8")).toEqual(
      tapping("bhcs", "BT3", 8),
    );
    expect(read("Self Tapping Screw for Plastic", "BT3×8")).toEqual(
      tapping("bhcs", "BT3", 8),
    );
  });

  it("reads a self-locking nut as nyloc unless it says metal", () => {
    expect(read("Self Locking Nut", "M3")).toEqual(nut("nyloc", "M3", true));
    expect(read("Self-Locking Nut", "M4", "Steel")).toEqual(
      nut("nyloc", "M4", true),
    );
    expect(read("Self Lock Nut", "M3")).toEqual(nut("nyloc", "M3", true));
    expect(read("Metal Self Locking Nut", "M3")).toEqual(nut(null, "M3", true));
    expect(read("Self Locking Nut", "M3", "All metal")).toEqual(
      nut(null, "M3", true, "all metal"),
    );
    expect(read("Self Locking Nut", "M3", "Metal")).toEqual(
      nut("nyloc", "M3", true),
    );
    expect(read("Square Self Locking Nut", "M3")).toEqual(
      nut(null, "M3", true),
    );
    expect(read("Lock Nut", "M5")).toEqual(nut(null, "M5", true));
    expect(read("Self Locking Nut DIN 934", "M3")).toBeNull();
    expect(read("Self Locking Nut ISO 7040", "M3")).toBeNull();
  });

  it("reads an all-metal lock nut with DIN 985 as nothing: the words and the number contradict", () => {
    expect(read("Metal Self Locking Nut DIN 985", "M3")).toBeNull();
    expect(read("Metal Lock Nut DIN 985", "M3")).toBeNull();
    expect(read("Metallic Lock Nut DIN 985", "M3")).toBeNull();
    expect(read("Lock Nut DIN 985", "M3", "All metal")).toBeNull();
    expect(read("Nut DIN 985", "M3")).toEqual(nut("nyloc", "M3", true));
    expect(read("Metal Nylon Lock Nut DIN 985", "M3")).toEqual(
      nut("nyloc", "M3", true),
    );
  });

  it("reads a nylon-insert name whose Material says all metal as nothing", () => {
    for (const name of [
      "Nyloc Nut DIN 985",
      "Nyloc Nut",
      "Nylon Insert Lock Nut",
    ]) {
      expect(read(name, "M3", "All metal"), `${name} All metal`).toBeNull();
      expect(read(name, "M3", "All-metal"), `${name} All-metal`).toBeNull();
    }
    // "Metal" alone is not "all metal": the nylon-insert nut stands.
    expect(read("Nyloc Nut DIN 985", "M3", "Metal")).toEqual(
      nut("nyloc", "M3", true),
    );
  });

  it('reads "dome" and "domed" in a self-tapping screw\'s name as the button head', () => {
    for (const name of [
      "Domed Self Tapping Screw",
      "Dome Head Self Tapping Screw",
      "Domed Head Self-Tapping Screw",
    ]) {
      expect(read(name, "BT3×8"), name).toEqual(tapping("bhcs", "BT3", 8));
    }
    // A named finish and a size are read as for "Button Head ...".
    expect(read("Domed Self Tapping Screw", "BT3×8", "Black")).toEqual(
      tapping("bhcs", "BT3", 8, "black"),
    );
    // Beside another head's word the name states two heads: not read.
    expect(read("Domed Socket Head Self Tapping Screw", "BT3×8")).toBeNull();
    expect(read("Domed Pan Head Self Tapping Screw", "BT3×8")).toBeNull();
    expect(read("Domed BHCS Self Tapping Screw", "BT3×8")).toEqual(
      tapping("bhcs", "BT3", 8),
    );
  });

  it("leaves a machine screw's and a nut's \"dome\" as they were", () => {
    // A machine screw that says dome is not a head the reader knows.
    expect(read("Dome Head Screw", "M3×8")).toBeNull();
    // On a nut it still names the closed nut.
    expect(read("Dome Nut", "M3")).toEqual(nut("dome", "M3", true));
  });

  it("reads Hex Head Cap Self Tapping Screw with the head other", () => {
    expect(read("Hex Head Cap Self Tapping Screw", "BT3×8")).toEqual(
      tapping("other", "BT3", 8),
    );
    expect(read("Pan Head Self Tapping Screw", "BT3×8")).toEqual(
      tapping("other", "BT3", 8),
    );
    expect(read("Countersunk Self Tapping Screw", "BT3×10")).toEqual(
      tapping("other", "BT3", 10),
    );
  });

  it("does not read two heads, a head and another head, or a self-tapping screw with unknown words", () => {
    expect(read("BHCS SHCS Self Tapping Screw", "BT3×8")).toBeNull();
    expect(read("Pan Head BHCS Self Tapping Screw", "BT3×8")).toBeNull();
    expect(read("Self Tapping Insert", "M3")).toBeNull();
    expect(read("Self Tapping Anchor Screw", "BT3×8")).toBeNull();
  });

  it("reads nothing for a name that triggers two kinds, or a standard that is not the kind's", () => {
    expect(read("Dowel Pin Magnet", "3×10", "Steel")).toBeNull();
    expect(read("Magnet Plunger", "")).toBeNull();
    expect(read("Round Magnet DIN 912", "10×3")).toBeNull();
  });

  it("keeps the readings of the older kinds", () => {
    expect(read("Hex Nut", "M3")).toEqual(nut("hex", "M3", true));
    expect(read("Square Nut", "M3")).toEqual(nut("square", "M3", true));
    expect(read("BHCS Machine Screw", "M3×8")).toEqual(screw("bhcs", "M3", 8));
  });

  it("sits the sample items in their tables", () => {
    expect(
      tablePlace(
        read("D3 Dowel Pin", "3×6 mm", "Stainless Steel") as PartReading,
      ),
    ).toEqual({
      kind: "dowel-pin",
      tableKey: "dowel-pin|plain",
      split: { finish: "plain" },
      rowKey: "6",
      colKey: "3",
    });
    expect(
      tablePlace(read("Round Magnet", "10×3 mm", "N52") as PartReading),
    ).toEqual({
      kind: "magnet",
      tableKey: "magnet",
      split: {},
      rowKey: "10",
      colKey: "3",
    });
    expect(
      tablePlace(read("Ring Magnet", "10×5×3", "N52") as PartReading),
    ).toEqual({
      reason: "no-shape",
    });
  });
});
