import { describe, expect, it } from "vitest";
import { KIND_LABELS } from "@/lib/part-kind/kinds";
import {
  DOWEL_DIAMETERS,
  PICTURE_TYPES,
  type PictureDrawing,
  type PictureType,
} from "@/lib/part-picture";
import { checkPictureChoice, type PictureChoice } from "./choice";
import {
  FIELDS_OF,
  markedRow,
  numberLimits,
  parseSheetNumber,
  readSheet,
  type SheetFieldModel,
  type SheetValues,
  sheetFields,
  sheetGuide,
  startingValues,
  TYPE_GROUPS,
  threadOptions,
} from "./sheet";
import { SAMPLE_DRAWINGS } from "./words";

const typed = (name: string, spec: string, material = "", kind = "part") => ({
  name,
  spec,
  material,
  kind,
});
const start = (
  type: PictureType,
  name: string,
  spec: string,
  material = "",
  choice: PictureChoice | null = null,
) =>
  startingValues(type, {
    drawing: sheetGuide(typed(name, spec, material), choice),
    spec,
    name,
    material,
  });

describe("TYPE_GROUPS", () => {
  it("is the order of section 8.1, each heading the category name", () => {
    expect(TYPE_GROUPS.map((g) => [g.kind, g.heading, [...g.types]])).toEqual([
      ["machine-screw", KIND_LABELS["machine-screw"], ["shcs", "bhcs", "fhcs"]],
      ["nut", KIND_LABELS.nut, ["nut", "nylocnut", "squarenut"]],
      ["washer", KIND_LABELS.washer, ["washer", "washerdim"]],
      ["insert", KIND_LABELS.insert, ["insert"]],
      [
        "self-tapping-screw",
        KIND_LABELS["self-tapping-screw"],
        ["btbhcs", "btshcs"],
      ],
      ["dowel-pin", KIND_LABELS["dowel-pin"], ["dowel"]],
      ["magnet", KIND_LABELS.magnet, ["magnet"]],
      ["spring-plunger", KIND_LABELS["spring-plunger"], ["plunger"]],
    ]);
  });
});

describe("FIELDS_OF agrees with the route's check", () => {
  const base = (type: PictureType) => ({
    source: "drawing",
    drawing: { ...SAMPLE_DRAWINGS[type] },
  });
  it("accepts each sample", () => {
    for (const type of PICTURE_TYPES) {
      expect(checkPictureChoice(base(type)).ok, type).toBe(true);
    }
  });

  it("refuses a thread, length or outside diameter the type does not take, and one it takes that is missing", () => {
    for (const type of PICTURE_TYPES) {
      for (const key of ["thread", "length", "outerDiameter"] as const) {
        const given = {
          thread: "M3",
          length: 5,
          outerDiameter: 4,
        }[key];
        const choice = base(type) as { drawing: Record<string, unknown> };
        if (FIELDS_OF[type][key]) {
          choice.drawing[key] = null;
          expect(checkPictureChoice(choice).ok, `${type} missing ${key}`).toBe(
            false,
          );
        } else {
          choice.drawing[key] = given;
          expect(checkPictureChoice(choice).ok, `${type} given ${key}`).toBe(
            false,
          );
        }
      }
    }
  });
});

describe("parseSheetNumber", () => {
  it("trims, reads a comma as a point and refuses what is not a number", () => {
    expect(parseSheetNumber(" 3,5 ")).toBe(3.5);
    expect(parseSheetNumber("12")).toBe(12);
    expect(parseSheetNumber("0.5")).toBe(0.5);
    expect(parseSheetNumber("")).toBeNull();
    expect(parseSheetNumber(undefined)).toBeNull();
    expect(parseSheetNumber("abc")).toBeNull();
    expect(parseSheetNumber("-3")).toBeNull();
    expect(parseSheetNumber("1,2,3")).toBeNull();
    expect(parseSheetNumber("1000")).toBeNull();
    expect(parseSheetNumber("3.")).toBeNull();
  });
});

const fix = (n: number) => Number(n.toFixed(3));

/** Every combination of the values a limit depends on, for a type, each with sizes that read. */
function bases(type: PictureType): SheetValues[] {
  const from = (spec: string) =>
    startingValues(type, { drawing: null, spec, name: "", material: "" });
  const out: SheetValues[] = [];
  if (FIELDS_OF[type].thread) {
    for (const thread of threadOptions(type)) out.push(from(thread));
  } else if (type === "dowel") {
    for (const d of DOWEL_DIAMETERS) out.push(from(String(d)));
  } else if (type === "magnet") {
    for (const d of ["2", "3", "10", "20", "25.5", "50"]) out.push(from(d));
  } else {
    out.push(from(""));
  }
  return out;
}

describe("readSheet", () => {
  it("accepts each limit and refuses one step outside it, with the limits in words", () => {
    let checked = 0;
    for (const type of PICTURE_TYPES) {
      for (const base of bases(type)) {
        for (const field of ["length", "outerDiameter"] as const) {
          // A magnet's thinnest disc fits every diameter, so the other field stays valid.
          const values: SheetValues =
            type === "magnet" && field === "outerDiameter"
              ? { ...base, length: "0.5" }
              : base;
          const limits = numberLimits(type, field, values);
          if (!limits) continue;
          for (const edge of [limits.min, limits.max]) {
            const reading = readSheet(type, {
              ...values,
              [field]: String(edge),
            });
            expect(
              reading.ok,
              `${type} ${field} ${edge} ${JSON.stringify(values)}`,
            ).toBe(true);
            if (reading.ok) {
              expect(
                checkPictureChoice({
                  source: "drawing",
                  drawing: reading.drawing,
                }).ok,
              ).toBe(true);
            }
            checked += 1;
          }
          for (const outside of [
            fix(limits.min - limits.step),
            fix(limits.max + limits.step),
          ]) {
            const reading = readSheet(type, {
              ...values,
              [field]: String(outside),
            });
            expect(reading.ok, `${type} ${field} ${outside}`).toBe(false);
            if (!reading.ok) {
              expect(reading.errors[field]).toBe(
                `Enter a number from ${limits.min} to ${limits.max}.`,
              );
            }
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it("every drawing it returns is accepted by checkPictureChoice, for every list value of every type", () => {
    for (const type of PICTURE_TYPES) {
      for (const values of bases(type)) {
        for (const finish of ["steel", "black", "brass"]) {
          const reading = readSheet(type, { ...values, finish });
          if (reading.ok) {
            expect(
              checkPictureChoice({
                source: "drawing",
                drawing: reading.drawing,
              }),
            ).toEqual({
              ok: true,
              choice: { source: "drawing", drawing: reading.drawing },
            });
          }
        }
      }
    }
  });

  it("reads a comma as a point, rounds to the grid and keeps the text as typed", () => {
    const values = { thread: "M3", length: "12,5", finish: "steel" };
    const reading = readSheet("shcs", values);
    expect(reading).toEqual({
      ok: true,
      drawing: {
        type: "shcs",
        thread: "M3",
        length: 12.5,
        outerDiameter: null,
        material: "steel",
      },
    });
    expect(values.length).toBe("12,5");
  });

  it("3.2 for an insert's length becomes 3, 4.04 for its diameter 4", () => {
    const reading = readSheet("insert", {
      thread: "M2",
      outerDiameter: "4.04",
      length: "3.2",
      finish: "brass",
    });
    expect(reading).toEqual({
      ok: true,
      drawing: {
        type: "insert",
        thread: "M2",
        length: 3,
        outerDiameter: 4,
        material: "brass",
      },
    });
  });

  it("reports a number that is not a number with the field's limits", () => {
    const reading = readSheet("shcs", {
      thread: "M3",
      length: "abc",
      finish: "steel",
    });
    expect(reading).toEqual({
      ok: false,
      errors: { length: "Enter a number from 2 to 100." },
    });
    expect(
      readSheet("shcs", { thread: "M3", length: "", finish: "steel" }).ok,
    ).toBe(false);
  });

  it("checks a limit again when the field it depends on changes", () => {
    const values = {
      thread: "M2",
      outerDiameter: "5.5",
      length: "4",
      finish: "brass",
    };
    expect(readSheet("insert", values).ok).toBe(true);
    // 5.5 is outside M2's range (2.8 to 6)? it is inside; M2 max is 6. Use M2.5 down to a smaller one:
    expect(readSheet("insert", { ...values, outerDiameter: "6.4" })).toEqual({
      ok: false,
      errors: { outerDiameter: "Enter a number from 2.8 to 6." },
    });
    expect(
      readSheet("insert", { ...values, thread: "M3", outerDiameter: "6.4" }).ok,
    ).toBe(true);
    // A dowel's length depends on its diameter: 60 is too long for 2 and fine for 3.
    const dowel = { outerDiameter: "2", length: "60", finish: "steel" };
    expect(readSheet("dowel", dowel)).toEqual({
      ok: false,
      errors: { length: "Enter a number from 2 to 50." },
    });
    expect(readSheet("dowel", { ...dowel, outerDiameter: "3" }).ok).toBe(true);
    // A magnet's thickness depends on its diameter.
    const magnet = { outerDiameter: "3", length: "5", finish: "steel" };
    expect(readSheet("magnet", magnet)).toEqual({
      ok: false,
      errors: { length: "Enter a number from 0.5 to 3." },
    });
    expect(readSheet("magnet", { ...magnet, outerDiameter: "10" }).ok).toBe(
      true,
    );
  });

  it("builds each type's drawing with null where it has none", () => {
    expect(readSheet("nut", { thread: "M4", finish: "black" })).toEqual({
      ok: true,
      drawing: {
        type: "nut",
        thread: "M4",
        length: null,
        outerDiameter: null,
        material: "black",
      },
    });
    expect(readSheet("plunger", { size: "4x5" })).toEqual({
      ok: true,
      drawing: {
        type: "plunger",
        thread: null,
        length: 5,
        outerDiameter: 4,
        material: "steel",
      },
    });
    expect(
      readSheet("btshcs", {
        outerDiameter: "2.5",
        length: "6",
        finish: "black",
      }),
    ).toEqual({
      ok: true,
      drawing: {
        type: "btshcs",
        thread: null,
        length: 6,
        outerDiameter: 2.5,
        material: "black",
      },
    });
    expect(
      readSheet("washerdim", {
        thread: "M3",
        outerDiameter: "7",
        length: "0,5",
        finish: "steel",
      }),
    ).toMatchObject({ ok: true, drawing: { length: 0.5, outerDiameter: 7 } });
  });

  it("a magnet or a plunger is steel whatever the finish says; a BT screw refuses brass", () => {
    expect(
      readSheet("magnet", {
        outerDiameter: "10",
        length: "3",
        finish: "brass",
      }),
    ).toMatchObject({
      ok: true,
      drawing: { material: "steel" },
    });
    expect(
      readSheet("plunger", { size: "3x4", finish: "brass" }),
    ).toMatchObject({
      ok: true,
      drawing: { material: "steel" },
    });
    expect(
      readSheet("btbhcs", { outerDiameter: "3", length: "8", finish: "brass" })
        .ok,
    ).toBe(false);
  });

  it("refuses a value outside a list", () => {
    expect(readSheet("nylocnut", { thread: "M2", finish: "steel" }).ok).toBe(
      false,
    );
    expect(
      readSheet("dowel", {
        outerDiameter: "3.5",
        length: "10",
        finish: "steel",
      }).ok,
    ).toBe(false);
    expect(readSheet("plunger", { size: "9x9" }).ok).toBe(false);
    expect(
      readSheet("btshcs", { outerDiameter: "4", length: "8", finish: "steel" })
        .ok,
    ).toBe(false);
  });

  it("a countersunk screw's shortest length follows its thread", () => {
    const m8 = { thread: "M8", length: "7.5", finish: "steel" };
    expect(readSheet("fhcs", m8).ok).toBe(true);
    expect(readSheet("fhcs", { ...m8, length: "7" })).toEqual({
      ok: false,
      errors: { length: "Enter a number from 7.5 to 100." },
    });
  });
});

describe("sheetFields", () => {
  const find = (fields: SheetFieldModel[], name: string) =>
    fields.find((f) => f.field === name);

  it("gives an insert its three fields and finish, with the help of section 4.2", () => {
    const fields = sheetFields("insert", { thread: "M2" });
    expect(fields.map((f) => [f.field, f.label, f.control])).toEqual([
      ["thread", "Thread", "list"],
      ["outerDiameter", "Outside diameter (mm)", "number"],
      ["length", "Length (mm)", "number"],
      ["finish", "Finish", "segmented"],
    ]);
    expect(find(fields, "outerDiameter")?.help).toBe(
      "From 2.8 to 6 mm for M2, drawn to the nearest 0.1 mm.",
    );
    expect(find(fields, "length")?.help).toBe(
      "From 2 to 25 mm, drawn to the nearest 0.5 mm.",
    );
    expect(find(fields, "finish")?.options.map((o) => o.label)).toEqual([
      "Steel",
      "Black",
      "Brass",
    ]);
  });

  it("labels and helps every other type as section 4.2 says", () => {
    const labels = (type: PictureType) =>
      sheetFields(type, { thread: "M3", outerDiameter: "10" }).map(
        (f) => f.label,
      );
    expect(labels("shcs")).toEqual(["Thread", "Length (mm)", "Finish"]);
    expect(labels("nut")).toEqual(["Thread", "Finish"]);
    expect(labels("washerdim")).toEqual([
      "Thread",
      "Outside diameter (mm)",
      "Thickness (mm)",
      "Finish",
    ]);
    expect(labels("dowel")).toEqual(["Diameter", "Length (mm)", "Finish"]);
    expect(labels("magnet")).toEqual([
      "Diameter (mm)",
      "Thickness (mm)",
      "Finish",
    ]);
    expect(labels("plunger")).toEqual(["Size", "Finish"]);
    expect(labels("btbhcs")).toEqual(["Size", "Length (mm)", "Finish"]);

    const washer = sheetFields("washerdim", { thread: "M3" });
    expect(find(washer, "outerDiameter")?.help).toBe(
      "From 4.8 to 9.6 mm for M3, drawn to the nearest 0.1 mm.",
    );
    expect(find(washer, "length")?.help).toBe(
      "From 0.3 to 1 mm for M3, drawn to the nearest 0.1 mm.",
    );
    const magnet = sheetFields("magnet", { outerDiameter: "10" });
    expect(find(magnet, "outerDiameter")?.help).toBe(
      "From 2 to 50 mm, drawn to the nearest 0.1 mm.",
    );
    expect(find(magnet, "length")?.help).toBe(
      "From 0.5 to 10 mm, drawn to the nearest 0.1 mm.",
    );
    expect(find(sheetFields("plunger", {}), "size")?.help).toBe(
      "Body diameter × length.",
    );
    expect(find(sheetFields("nylocnut", {}), "thread")?.help).toBe(
      "Drawn from M3 to M10.",
    );
    expect(find(sheetFields("fhcs", { thread: "M3" }), "length")?.help).toBe(
      "From 3 to 100 mm, drawn to the nearest 0.5 mm.",
    );
  });

  it("the lists offer what the picture takes", () => {
    expect(find(sheetFields("dowel", {}), "outerDiameter")?.options).toEqual(
      [2, 2.5, 3, 4, 5, 6, 8, 10].map((d) => ({
        value: String(d),
        label: `${d} mm`,
      })),
    );
    expect(
      find(sheetFields("plunger", {}), "size")?.options.map((o) => o.label),
    ).toEqual(["2×3 mm", "3×4 mm", "4×5 mm", "5×6 mm"]);
    expect(
      find(sheetFields("btshcs", {}), "outerDiameter")?.options.map(
        (o) => o.label,
      ),
    ).toEqual(["BT2", "BT2.5", "BT3"]);
    expect(
      find(sheetFields("nylocnut", {}), "thread")?.options.map((o) => o.value),
    ).toEqual(["M3", "M4", "M5", "M6", "M8", "M10"]);
    expect(find(sheetFields("nut", {}), "thread")?.options).toHaveLength(8);
  });

  it("the finish is a choice of those the picture is drawn in, or a caption", () => {
    expect(
      find(sheetFields("btbhcs", {}), "finish")?.options.map((o) => o.value),
    ).toEqual(["steel", "black"]);
    for (const type of ["magnet", "plunger"] as const) {
      const finish = find(sheetFields(type, {}), "finish");
      expect(finish?.control).toBe("fixed");
      expect(finish?.help).toBe(
        "Finish: steel, the only finish this picture is drawn in.",
      );
    }
  });
});

describe("startingValues and sheetGuide", () => {
  it("Heat-set insert with M2×4.3.2 and Brass opens at M2, 4, 3, brass: the first suggestion", () => {
    expect(start("insert", "Heat-set insert", "M2×4.3.2", "Brass")).toEqual({
      thread: "M2",
      outerDiameter: "4",
      length: "3",
      finish: "brass",
    });
  });

  it("with M2×4×3.2 it opens at M2, 4, 3, brass: Bindex's own drawing", () => {
    expect(start("insert", "Heat-set insert", "M2×4×3.2", "Brass")).toEqual({
      thread: "M2",
      outerDiameter: "4",
      length: "3",
      finish: "brass",
    });
  });

  it("with M3×5.7 (no suggestion) it opens at M3, 5.7, 5, brass: the spec's one number as the diameter", () => {
    expect(start("insert", "Heat-set insert", "M3×5.7", "Brass")).toEqual({
      thread: "M3",
      outerDiameter: "5.7",
      length: "5",
      finish: "brass",
    });
  });

  it("Hex nut for a Coupling nut M4 Steel opens at M4, steel", () => {
    expect(start("nut", "Coupling nut", "M4", "Steel")).toEqual({
      thread: "M4",
      finish: "steel",
    });
  });

  it("with no spec every type opens on its usual sizes", () => {
    const usual = (type: PictureType) => start(type, "Part", "", "");
    expect(usual("shcs")).toEqual({
      thread: "M3",
      length: "9",
      finish: "steel",
    });
    expect(usual("fhcs")).toEqual({
      thread: "M3",
      length: "9",
      finish: "steel",
    });
    expect(usual("nut")).toEqual({ thread: "M3", finish: "steel" });
    expect(usual("nylocnut")).toEqual({ thread: "M3", finish: "steel" });
    expect(usual("insert")).toEqual({
      thread: "M3",
      outerDiameter: "4.6",
      length: "5",
      finish: "steel",
    });
    expect(usual("washerdim")).toEqual({
      thread: "M3",
      outerDiameter: "7",
      length: "0.5",
      finish: "steel",
    });
    expect(usual("dowel")).toEqual({
      outerDiameter: "3",
      length: "15",
      finish: "steel",
    });
    expect(usual("magnet")).toEqual({
      outerDiameter: "10",
      length: "3",
      finish: "steel",
    });
    expect(usual("plunger")).toEqual({ size: "3x4", finish: "steel" });
    expect(usual("btbhcs")).toEqual({
      outerDiameter: "3",
      length: "8",
      finish: "steel",
    });
  });

  it("reads the thread and the numbers from the spec, a comma as a point", () => {
    expect(start("shcs", "Screw", "M5×16")).toEqual({
      thread: "M5",
      length: "16",
      finish: "steel",
    });
    // A comma between digits is a decimal comma, in the thread too (M2,5 is M2.5).
    expect(start("shcs", "Screw", "M2,5×7,5")).toMatchObject({
      thread: "M2.5",
      length: "7.5",
    });
    expect(start("shcs", "Screw", "M2,5×7")).toMatchObject({
      thread: "M2.5",
      length: "7",
    });
    expect(start("nut", "Nut", "M2,5")).toMatchObject({ thread: "M2.5" });
    expect(start("insert", "Insert", "M2,5×4,6×3,5")).toMatchObject({
      thread: "M2.5",
      outerDiameter: "4.6",
      length: "3.5",
    });
    expect(start("btshcs", "Screw", "BT2,5×10,5")).toMatchObject({
      outerDiameter: "2.5",
      length: "10.5",
    });
    expect(start("magnet", "Magnet", "10,5×2,5")).toMatchObject({
      outerDiameter: "10.5",
      length: "2.5",
    });
    expect(start("dowel", "Pin", "4×20")).toEqual({
      outerDiameter: "4",
      length: "20",
      finish: "steel",
    });
    expect(start("dowel", "Pin", "3,5×20")).toMatchObject({
      outerDiameter: "3",
      length: "20",
    });
    expect(start("magnet", "Magnet", "12×2,5")).toEqual({
      outerDiameter: "12",
      length: "2.5",
      finish: "steel",
    });
    expect(start("magnet", "Magnet", "4×6")).toMatchObject({
      outerDiameter: "4",
      length: "3",
    });
    expect(start("plunger", "Plunger", "4×5")).toMatchObject({ size: "4x5" });
    expect(start("plunger", "Plunger", "6×8")).toMatchObject({ size: "3x4" });
    expect(start("btshcs", "Screw", "BT2.5×10")).toEqual({
      outerDiameter: "2.5",
      length: "10",
      finish: "steel",
    });
    expect(start("btshcs", "Screw", "BT4×10")).toMatchObject({
      outerDiameter: "3",
    });
    expect(start("nylocnut", "Nut", "M2")).toMatchObject({ thread: "M3" });
    expect(start("nylocnut", "Nut", "M6")).toMatchObject({ thread: "M6" });
    expect(start("washerdim", "Washer", "M4×9×0.8")).toEqual({
      thread: "M4",
      outerDiameter: "9",
      length: "0.8",
      finish: "steel",
    });
  });

  it("a number out of its limits after rounding takes the usual one", () => {
    expect(start("shcs", "Screw", "M3×500")).toMatchObject({ length: "9" });
    expect(start("insert", "Insert", "M3×1×1")).toMatchObject({
      outerDiameter: "4.6",
      length: "5",
    });
    expect(start("insert", "Insert", "M3×5×4.27")).toMatchObject({
      length: "4.5",
    });
  });

  it("a countersunk screw never starts below its shortest length", () => {
    for (const spec of ["M8", "M8×1", "M10×2", "M2×1"]) {
      const values = start("fhcs", "Screw", spec);
      expect(readSheet("fhcs", values).ok, spec).toBe(true);
    }
  });

  it("the finish is the guide drawing's when the type allows it; else brass or black from the name or material; else steel", () => {
    const base = { spec: "", name: "Part", material: "" };
    const brass = {
      type: "nut",
      thread: "M3",
      length: null,
      outerDiameter: null,
      material: "brass",
    } as PictureDrawing;
    expect(startingValues("nut", { ...base, drawing: brass }).finish).toBe(
      "brass",
    );
    expect(startingValues("magnet", { ...base, drawing: brass }).finish).toBe(
      "steel",
    );
    expect(startingValues("btbhcs", { ...base, drawing: brass }).finish).toBe(
      "steel",
    );
    expect(
      startingValues("nut", { ...base, drawing: null, material: "Brass" })
        .finish,
    ).toBe("brass");
    expect(
      startingValues("nut", { ...base, drawing: null, name: "Brass hex nut" })
        .finish,
    ).toBe("brass");
    expect(
      startingValues("nut", { ...base, drawing: null, material: "BLACK oxide" })
        .finish,
    ).toBe("black");
    expect(
      startingValues("btbhcs", { ...base, drawing: null, material: "Brass" })
        .finish,
    ).toBe("steel");
    expect(
      startingValues("nut", { ...base, drawing: null, material: "Brassy" })
        .finish,
    ).toBe("steel");
  });

  it("every start is a sheet that reads, for every type and a spread of specs", () => {
    const specs = [
      "",
      "M3",
      "M3×12",
      "M2×4.3.2",
      "M3×5×4",
      "M10×1.5×30",
      "3×16",
      "10×3",
      "12×50",
      "BT3×8",
      "BT2.5×25",
      "M8×200",
      "×",
      "M99",
      "1,5×0,5",
      "M2.5×4×3.2",
    ];
    for (const type of PICTURE_TYPES) {
      for (const spec of specs) {
        const values = start(type, "Part", spec, "Brass");
        const reading = readSheet(type, values);
        expect(reading.ok, `${type} ${spec} ${JSON.stringify(values)}`).toBe(
          true,
        );
      }
    }
  });

  describe("sheetGuide", () => {
    const drawing = (d: Partial<PictureDrawing> & { type: PictureType }) =>
      d as PictureDrawing;
    it("is the chosen drawing, else Bindex's own, else the first suggestion's, else null", () => {
      const chosen: PictureChoice = {
        source: "drawing",
        drawing: SAMPLE_DRAWINGS.dowel,
      };
      expect(
        sheetGuide(typed("Heat-set insert", "M3×5×4", "Brass"), chosen),
      ).toEqual(SAMPLE_DRAWINGS.dowel);
      expect(
        sheetGuide(typed("Heat-set insert", "M3×5×4", "Brass"), null),
      ).toEqual(
        drawing({
          type: "insert",
          thread: "M3",
          length: 4,
          outerDiameter: 5,
          material: "brass",
        }),
      );
      expect(
        sheetGuide(typed("Heat-set insert", "M3×5×4", "Brass"), {
          source: "none",
        }),
      ).toMatchObject({
        type: "insert",
        outerDiameter: 5,
      });
      expect(
        sheetGuide(typed("Heat-set insert", "M2×4.3.2", "Brass"), null),
      ).toMatchObject({
        type: "insert",
        thread: "M2",
        outerDiameter: 4,
        length: 3,
      });
      expect(
        sheetGuide(typed("Heat-set insert", "M3×5.7", "Brass"), null),
      ).toBeNull();
      expect(sheetGuide(typed("Coupling nut", "M4", "Steel"), null)).toBeNull();
    });
  });
});

describe("markedRow", () => {
  it("marks the shown picture, and the nearest when there is none", () => {
    expect(
      markedRow(typed("Heat-set insert", "M3×5×4", "Brass"), null),
    ).toEqual({ type: "insert", why: "shown" });
    expect(
      markedRow(typed("Heat-set insert", "M2×4.3.2", "Brass"), null),
    ).toEqual({ type: "insert", why: "nearest" });
    expect(
      markedRow(typed("Heat-set insert", "M2×4×3.2", "Brass"), {
        source: "none",
      }),
    ).toEqual({ type: "insert", why: "nearest" });
    expect(markedRow(typed("Hex nut", "M3", "Nylon"), null)).toEqual({
      type: "nut",
      why: "nearest",
    });
    expect(
      markedRow(typed("Coupling nut", "M4", "Steel"), {
        source: "drawing",
        drawing: SAMPLE_DRAWINGS.nut,
      }),
    ).toEqual({ type: "nut", why: "shown" });
  });

  it("marks nothing for a name Bindex does not read, a blank name or a tool", () => {
    expect(markedRow(typed("Coupling nut", "M4", "Steel"), null)).toBeNull();
    expect(markedRow(typed("", "M3×5×4", "Brass"), null)).toBeNull();
    expect(
      markedRow(typed("Heat-set insert", "M3×5×4", "Brass", "tool"), null),
    ).toBeNull();
    expect(
      markedRow(typed("Heat-set insert", "M3×5×4", "Brass", "tool"), {
        source: "drawing",
        drawing: SAMPLE_DRAWINGS.insert,
      }),
    ).toBeNull();
  });

  it("marks a chosen picture's type as shown, on any name", () => {
    expect(
      markedRow(typed("Anything", ""), {
        source: "drawing",
        drawing: SAMPLE_DRAWINGS.magnet,
      }),
    ).toEqual({
      type: "magnet",
      why: "shown",
    });
  });

  it("the spec is read as it will be stored", () => {
    expect(
      markedRow(typed("Heat-set insert", " m3 x 5 x 4 ", "Brass"), null),
    ).toEqual({ type: "insert", why: "shown" });
  });
});
