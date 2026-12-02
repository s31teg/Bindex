import { describe, expect, it } from "vitest";
import {
  BT_DIAMETERS,
  DOWEL_DIAMETERS,
  PICTURE_TYPES,
  type PictureType,
  PLUNGER_BODY,
} from "@/lib/part-picture";
import {
  FIELDS_OF,
  finishOptions,
  numberLimits,
  readSheet,
  type SheetValues,
} from "@/lib/picture-choice/sheet";
import { SAMPLE_DRAWINGS, SPEC_HINT } from "@/lib/picture-choice/words";
import type { DrawnSize } from "./family";
import {
  fieldWords,
  hasAllFields,
  type SizeField,
  sheetFieldWord,
  sheetValuesOf,
  sizeFieldsOf,
  sizeGrammar,
  sizeLabel,
  sizeStepProblem,
  stepOf,
  writtenFieldsOf,
} from "./sizes";

/** The size of a sample drawing, as a size holds it. */
function sizeOfSample(type: PictureType): DrawnSize {
  const sample = SAMPLE_DRAWINGS[type];
  const size: DrawnSize = {};
  if (sample.thread !== null) size.thread = sample.thread;
  if (sample.length !== null) size.length = sample.length;
  if (sample.outerDiameter !== null) size.outerDiameter = sample.outerDiameter;
  return size;
}

describe("sizeFieldsOf", () => {
  it("gives the fields of FIELDS_OF, in its order, for all fourteen pictures", () => {
    expect(PICTURE_TYPES).toHaveLength(14);
    for (const type of PICTURE_TYPES) {
      const expected = (["thread", "length", "outerDiameter"] as const).filter(
        (field) => FIELDS_OF[type][field],
      );
      expect(sizeFieldsOf(type), type).toEqual(expected);
    }
  });

  it("is what each picture takes", () => {
    expect(sizeFieldsOf("shcs")).toEqual(["thread", "length"]);
    expect(sizeFieldsOf("nut")).toEqual(["thread"]);
    expect(sizeFieldsOf("insert")).toEqual([
      "thread",
      "length",
      "outerDiameter",
    ]);
    expect(sizeFieldsOf("dowel")).toEqual(["length", "outerDiameter"]);
    expect(sizeFieldsOf("plunger")).toEqual(["length", "outerDiameter"]);
  });

  it("is also the fields of the written form, in another order", () => {
    for (const type of PICTURE_TYPES) {
      expect([...writtenFieldsOf(type)].sort(), type).toEqual(
        [...sizeFieldsOf(type)].sort(),
      );
    }
  });
});

describe("sizeLabel", () => {
  it.each<[PictureType, DrawnSize, string]>([
    ["shcs", { thread: "M3", length: 12 }, "M3×12"],
    ["bhcs", { thread: "M2.5", length: 8 }, "M2.5×8"],
    ["fhcs", { thread: "M4", length: 10 }, "M4×10"],
    ["nut", { thread: "M3" }, "M3"],
    ["washer", { thread: "M5" }, "M5"],
    ["squarenut", { thread: "M6" }, "M6"],
    ["nylocnut", { thread: "M10" }, "M10"],
    ["insert", { thread: "M3", outerDiameter: 5, length: 4 }, "M3×5×4"],
    ["insert", { thread: "M3", outerDiameter: 4.6, length: 5.5 }, "M3×4.6×5.5"],
    ["washerdim", { thread: "M3", outerDiameter: 6, length: 0.5 }, "M3×6×0.5"],
    ["dowel", { outerDiameter: 3, length: 16 }, "3×16"],
    ["magnet", { outerDiameter: 10, length: 3 }, "10×3"],
    ["plunger", { outerDiameter: 3, length: 4 }, "3×4"],
    ["btbhcs", { outerDiameter: 3, length: 8 }, "BT3×8"],
    ["btshcs", { outerDiameter: 2.5, length: 6.5 }, "BT2.5×6.5"],
  ])("%s %j is %s", (type, size, label) => {
    expect(sizeLabel(type, size)).toBe(label);
  });

  it("follows the forms Bindex teaches (SPEC_HINT), for every picture", () => {
    const shape = (text: string) => text.replace(/\d+(?:\.\d+)?/g, "#");
    for (const type of PICTURE_TYPES) {
      expect(shape(sizeLabel(type, sizeOfSample(type))), type).toBe(
        shape(SPEC_HINT[type].short),
      );
    }
  });

  it("never writes a size twice, and leaves out a field the size lacks", () => {
    expect(sizeLabel("shcs", { thread: "M3" })).toBe("M3");
    expect(sizeLabel("insert", { thread: "M3", length: 4 })).toBe("M3×4");
    expect(sizeLabel("dowel", {})).toBe("");
  });
});

describe("hasAllFields and fieldWords", () => {
  it("is true only when every field the picture takes is there", () => {
    expect(hasAllFields("shcs", { thread: "M3", length: 8 })).toBe(true);
    expect(hasAllFields("shcs", { thread: "M3" })).toBe(false);
    expect(hasAllFields("nut", { thread: "M3" })).toBe(true);
    expect(hasAllFields("plunger", { outerDiameter: 3, length: 4 })).toBe(true);
  });

  it("says the fields in the order a label writes them", () => {
    expect(fieldWords("shcs")).toBe("thread and length");
    expect(fieldWords("nut")).toBe("thread");
    expect(fieldWords("insert")).toBe("thread, outside diameter and length");
    expect(fieldWords("washerdim")).toBe(
      "thread, outside diameter and thickness",
    );
    expect(fieldWords("dowel")).toBe("diameter and length");
    expect(fieldWords("magnet")).toBe("diameter and thickness");
    expect(fieldWords("plunger")).toBe("diameter and length");
    expect(fieldWords("btbhcs")).toBe("size and length");
  });

  it("names a field as the sheet does: lower case, no unit", () => {
    expect(sheetFieldWord("shcs", "length")).toBe("length");
    expect(sheetFieldWord("insert", "outerDiameter")).toBe("outside diameter");
    expect(sheetFieldWord("washerdim", "length")).toBe("thickness");
    expect(sheetFieldWord("plunger", "size")).toBe("size");
    expect(sheetFieldWord("nut", "thread")).toBe("thread");
  });
});

describe("sheetValuesOf: what readSheet reads for a size and a finish", () => {
  it("gives numbers as String(n), and the finish", () => {
    expect(
      sheetValuesOf(
        "insert",
        { thread: "M3", outerDiameter: 4.6, length: 5.5 },
        "brass",
      ),
    ).toEqual({
      thread: "M3",
      outerDiameter: "4.6",
      length: "5.5",
      finish: "brass",
    });
    expect(sheetValuesOf("nut", { thread: "M4" }, "steel")).toEqual({
      thread: "M4",
      finish: "steel",
    });
  });

  it("round-trips every PLUNGER_BODY key (a plunger's pair is one list value)", () => {
    for (const key of Object.keys(PLUNGER_BODY)) {
      const [outerDiameter, length] = key.split("x").map(Number);
      const values = sheetValuesOf(
        "plunger",
        { outerDiameter, length },
        "steel",
      );
      expect(values, key).toEqual({ size: key, finish: "steel" });
      const reading = readSheet("plunger", values);
      expect(reading.ok, key).toBe(true);
      if (reading.ok) {
        expect(reading.drawing.outerDiameter).toBe(outerDiameter);
        expect(reading.drawing.length).toBe(length);
      }
    }
  });

  it("refuses a plunger pair that is not a key, with the sheet's words (the two fields apart are never given)", () => {
    const values = sheetValuesOf(
      "plunger",
      { outerDiameter: 3, length: 5 },
      "steel",
    );
    expect(values.size).toBe("3x5");
    const reading = readSheet("plunger", values);
    expect(reading.ok).toBe(false);
    if (!reading.ok)
      expect(reading.errors.size).toBe("Choose one from the list.");
    expect(sheetValuesOf("plunger", { outerDiameter: 3 }, "steel")).toEqual({
      finish: "steel",
    });
  });

  it("gives a dowel's and a BT screw's diameter as the list's own value", () => {
    for (const outerDiameter of DOWEL_DIAMETERS) {
      const values = sheetValuesOf(
        "dowel",
        { outerDiameter, length: 20 },
        "steel",
      );
      expect(values.outerDiameter).toBe(String(outerDiameter));
      expect(readSheet("dowel", values).ok, String(outerDiameter)).toBe(true);
    }
    for (const outerDiameter of BT_DIAMETERS) {
      for (const type of ["btbhcs", "btshcs"] as const) {
        const values = sheetValuesOf(
          type,
          { outerDiameter, length: 8 },
          "black",
        );
        expect(values.outerDiameter).toBe(String(outerDiameter));
        expect(readSheet(type, values).ok, `${type} ${outerDiameter}`).toBe(
          true,
        );
      }
    }
  });

  it("makes the drawing of every picture's own sample, in every finish it is drawn in", () => {
    for (const type of PICTURE_TYPES) {
      const size = sizeOfSample(type);
      for (const finish of finishOptions(type)) {
        const reading = readSheet(type, sheetValuesOf(type, size, finish));
        expect(reading.ok, `${type} ${finish}`).toBe(true);
        if (reading.ok) {
          expect(reading.drawing).toEqual({
            ...SAMPLE_DRAWINGS[type],
            material: finish,
          });
        }
      }
    }
  });

  it("leaves out a field the picture does not take", () => {
    expect(
      sheetValuesOf(
        "nut",
        { thread: "M3", length: 9, outerDiameter: 2 },
        "steel",
      ),
    ).toEqual({ thread: "M3", finish: "steel" });
  });
});

describe("sizeStepProblem", () => {
  it("finds an insert length of 5.7, which Bindex would draw as 5.5", () => {
    expect(
      sizeStepProblem("insert", {
        thread: "M3",
        outerDiameter: 4.6,
        length: 5.7,
      }),
    ).toEqual({ field: "length", step: 0.5, rounded: 5.5 });
  });

  it("finds a diameter that is not a tenth, and a thickness", () => {
    expect(
      sizeStepProblem("insert", {
        thread: "M3",
        outerDiameter: 4.64,
        length: 5,
      }),
    ).toEqual({ field: "outerDiameter", step: 0.1, rounded: 4.6 });
    expect(
      sizeStepProblem("washerdim", {
        thread: "M3",
        outerDiameter: 7,
        length: 0.55,
      }),
    ).toEqual({ field: "length", step: 0.1, rounded: 0.6 });
    expect(
      sizeStepProblem("magnet", { outerDiameter: 10.04, length: 3 }),
    ).toEqual({
      field: "outerDiameter",
      step: 0.1,
      rounded: 10,
    });
  });

  it("accepts whole steps, including the ones floating point makes untidy", () => {
    for (const length of [0.5, 2, 5.5, 12, 100]) {
      expect(sizeStepProblem("shcs", { thread: "M3", length })).toBeNull();
    }
    for (const outerDiameter of [0.1, 0.3, 4.6, 7.1, 8.4, 11.1, 13.5]) {
      expect(
        sizeStepProblem("insert", { thread: "M3", outerDiameter, length: 5 }),
      ).toBeNull();
    }
  });

  it("has nothing to say about a size with no number field (a nut, a plunger, a dowel's listed diameter)", () => {
    expect(sizeStepProblem("nut", { thread: "M3" })).toBeNull();
    expect(
      sizeStepProblem("plunger", { outerDiameter: 3.3, length: 4.4 }),
    ).toBeNull();
    expect(
      sizeStepProblem("dowel", { outerDiameter: 2.5, length: 16 }),
    ).toBeNull();
  });

  it("names the first field in the order a label writes (a thread is never a number)", () => {
    expect(
      sizeStepProblem("insert", {
        thread: "M3",
        outerDiameter: 4.64,
        length: 5.7,
      })?.field,
    ).toBe("outerDiameter");
  });

  it("keeps its steps in step with the sheet's own (numberLimits)", () => {
    for (const type of PICTURE_TYPES) {
      const size = sizeOfSample(type);
      const values: SheetValues = sheetValuesOf(type, size, "steel");
      for (const field of ["length", "outerDiameter"] as const) {
        const limits = numberLimits(type, field, values);
        expect(stepOf(type, field), `${type} ${field}`).toBe(
          limits?.step ?? null,
        );
      }
    }
  });
});

describe("sizeGrammar", () => {
  it("states the form of each picture's sizes and gives an example, which is the sample's label", () => {
    const forms: Record<PictureType, [string, string]> = {
      shcs: ["thread × length", "M3×12"],
      bhcs: ["thread × length", "M3×12"],
      fhcs: ["thread × length", "M3×12"],
      nut: ["thread", "M3"],
      washer: ["thread", "M3"],
      squarenut: ["thread", "M3"],
      nylocnut: ["thread", "M3"],
      insert: ["thread × outside diameter × length", "M3×4.6×5"],
      washerdim: ["thread × outside diameter × thickness", "M3×7×0.5"],
      dowel: ["diameter × length", "3×16"],
      magnet: ["diameter × thickness", "10×3"],
      plunger: ["diameter × length", "3×4"],
      btbhcs: ["size × length", "BT3×8"],
      btshcs: ["size × length", "BT3×8"],
    };
    for (const type of PICTURE_TYPES) {
      const grammar = sizeGrammar(type);
      expect(grammar.type).toBe(type);
      expect([grammar.label, grammar.example], type).toEqual(forms[type]);
      expect(grammar.example).toBe(sizeLabel(type, sizeOfSample(type)));
    }
  });

  it("lists the fields in the order of the label, with their unit, list and step", () => {
    const insert = sizeGrammar("insert");
    expect(insert.fields).toEqual([
      {
        field: "thread",
        label: "thread",
        unit: null,
        options: ["M2", "M2.5", "M3", "M4", "M5", "M6", "M8", "M10"],
      },
      {
        field: "outerDiameter",
        label: "outside diameter",
        unit: "mm",
        step: 0.1,
      },
      { field: "length", label: "length", unit: "mm", step: 0.5 },
    ]);
    expect(sizeGrammar("nylocnut").fields[0]?.options).toEqual([
      "M3",
      "M4",
      "M5",
      "M6",
      "M8",
      "M10",
    ]);
    expect(sizeGrammar("dowel").fields[0]).toEqual({
      field: "outerDiameter",
      label: "diameter",
      unit: "mm",
      options: DOWEL_DIAMETERS.map(String),
    });
    expect(sizeGrammar("btbhcs").fields[0]).toEqual({
      field: "outerDiameter",
      label: "size",
      unit: null,
      options: BT_DIAMETERS.map(String),
    });
    expect(sizeGrammar("plunger").fields.map((f) => f.options)).toEqual([
      ["2", "3", "4", "5"],
      ["3", "4", "5", "6"],
    ]);
  });

  it("agrees with sizeStepProblem on each field's step", () => {
    for (const type of PICTURE_TYPES) {
      for (const field of sizeGrammar(type).fields) {
        expect(field.step ?? null, `${type} ${field.field}`).toBe(
          stepOf(type, field.field as SizeField),
        );
      }
    }
  });
});
