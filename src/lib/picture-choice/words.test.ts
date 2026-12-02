import { describe, expect, it } from "vitest";
import { KIND_LABELS } from "@/lib/part-kind/kinds";
import { PICTURE_TYPES, type PictureDrawing } from "@/lib/part-picture";
import { checkPictureChoice } from "./choice";
import * as words from "./words";
import {
  describeDrawing,
  SAMPLE_DRAWINGS,
  SPEC_HINT,
  TYPE_FIELDS,
  TYPE_GROUPS,
  TYPE_NAMES,
  TYPE_NOUN,
  unitsTogether,
} from "./words";

const SORTED = [...PICTURE_TYPES].sort();
const keysOf = (record: object) => Object.keys(record).sort();

describe("the fourteen pictures, named", () => {
  it("TYPE_NAMES, TYPE_FIELDS, TYPE_NOUN, SPEC_HINT and SAMPLE_DRAWINGS cover PICTURE_TYPES exactly", () => {
    expect(PICTURE_TYPES).toHaveLength(14);
    for (const record of [
      TYPE_NAMES,
      TYPE_FIELDS,
      TYPE_NOUN,
      SPEC_HINT,
      SAMPLE_DRAWINGS,
    ]) {
      expect(keysOf(record)).toEqual(SORTED);
    }
  });

  it("the groups list the fourteen once each, under the category names the app shows", () => {
    const listed = TYPE_GROUPS.flatMap((g) => [...g.types]);
    expect([...listed].sort()).toEqual(SORTED);
    for (const group of TYPE_GROUPS) {
      expect(group.heading).toBe(KIND_LABELS[group.kind]);
    }
    expect(TYPE_GROUPS.map((g) => g.heading)).toEqual([
      "Machine screws",
      "Nuts",
      "Washers",
      "Inserts",
      "Self-tapping screws",
      "Dowel pins",
      "Magnets",
      "Spring plungers",
    ]);
    expect(listed).toEqual([
      "shcs",
      "bhcs",
      "fhcs",
      "nut",
      "nylocnut",
      "squarenut",
      "washer",
      "washerdim",
      "insert",
      "btbhcs",
      "btshcs",
      "dowel",
      "magnet",
      "plunger",
    ]);
  });

  it("the names, the second lines and the nouns are section 8.1's, word for word", () => {
    expect(TYPE_NAMES).toEqual({
      shcs: "Socket head cap screw",
      bhcs: "Button head cap screw",
      fhcs: "Countersunk cap screw",
      nut: "Hex nut",
      nylocnut: "Nylon-insert lock nut",
      squarenut: "Square nut",
      washer: "Plain washer",
      washerdim: "Flat washer, sized by outside diameter and thickness",
      insert: "Heat-set insert",
      btbhcs: "Self-tapping screw, button head",
      btshcs: "Self-tapping screw, socket cap head",
      dowel: "Dowel pin",
      magnet: "Round magnet",
      plunger: "Smooth ball spring plunger",
    });
    expect(TYPE_FIELDS).toEqual({
      shcs: "Thread and length",
      bhcs: "Thread and length",
      fhcs: "Thread and length",
      nut: "Thread",
      nylocnut: "Thread, M3 to M10",
      squarenut: "Thread",
      washer: "Thread",
      washerdim: "Thread, outside diameter and thickness",
      insert: "Thread, outside diameter and length",
      btbhcs: "BT size and length",
      btshcs: "BT size and length",
      dowel: "Diameter and length",
      magnet: "Diameter and thickness",
      plunger: "2×3, 3×4, 4×5 or 5×6 mm",
    });
    expect(TYPE_NOUN).toEqual({
      shcs: "socket head cap screw",
      bhcs: "button head cap screw",
      fhcs: "countersunk cap screw",
      nut: "hex nut",
      nylocnut: "nylon-insert lock nut",
      squarenut: "square nut",
      washer: "plain washer",
      washerdim: "flat washer",
      insert: "heat-set insert",
      btbhcs: "self-tapping screw",
      btshcs: "self-tapping screw",
      dowel: "dowel pin",
      magnet: "round magnet",
      plunger: "smooth ball spring plunger",
    });
  });

  it("SPEC_HINT is section 7.4's table", () => {
    expect(SPEC_HINT).toEqual({
      shcs: { hint: "M3×12 (thread × length)", short: "M3×12" },
      bhcs: { hint: "M3×12 (thread × length)", short: "M3×12" },
      fhcs: { hint: "M3×12 (thread × length)", short: "M3×12" },
      nut: { hint: "M3", short: "M3" },
      washer: { hint: "M3", short: "M3" },
      squarenut: { hint: "M3", short: "M3" },
      nylocnut: { hint: "M3, from M3 to M10", short: "M3" },
      insert: {
        hint: "M3×5×4 (thread × outside diameter × length) or M3",
        short: "M3×5×4",
      },
      washerdim: {
        hint: "M3×6×0.5 (thread × outside diameter × thickness)",
        short: "M3×6×0.5",
      },
      dowel: { hint: "3×16 (diameter × length)", short: "3×16" },
      magnet: { hint: "10×3 (diameter × thickness)", short: "10×3" },
      plunger: { hint: "3×4, one of 2×3, 3×4, 4×5 and 5×6", short: "3×4" },
      btbhcs: { hint: "BT3×8 (BT2, BT2.5 or BT3 × length)", short: "BT3×8" },
      btshcs: { hint: "BT3×8 (BT2, BT2.5 or BT3 × length)", short: "BT3×8" },
    });
  });

  it("every sample is a drawing of its own type that checkPictureChoice accepts unchanged, all steel", () => {
    for (const type of PICTURE_TYPES) {
      const sample = SAMPLE_DRAWINGS[type];
      expect(sample.type).toBe(type);
      expect(sample.material).toBe("steel");
      const checked = checkPictureChoice({
        source: "drawing",
        drawing: sample,
      });
      expect(checked).toEqual({
        ok: true,
        choice: { source: "drawing", drawing: sample },
      });
    }
  });

  it("the samples are the sizes of section 8.1", () => {
    const d = (type: PictureDrawing["type"]) => SAMPLE_DRAWINGS[type];
    expect([d("shcs").length, d("bhcs").length, d("fhcs").length]).toEqual([
      12, 12, 12,
    ]);
    expect(d("insert")).toMatchObject({
      thread: "M3",
      outerDiameter: 4.6,
      length: 5,
    });
    expect(d("washerdim")).toMatchObject({
      thread: "M3",
      outerDiameter: 7,
      length: 0.5,
    });
    expect(d("dowel")).toMatchObject({ outerDiameter: 3, length: 16 });
    expect(d("magnet")).toMatchObject({ outerDiameter: 10, length: 3 });
    expect(d("plunger")).toMatchObject({ outerDiameter: 3, length: 4 });
    expect(d("btbhcs")).toMatchObject({ outerDiameter: 3, length: 8 });
    expect(d("btshcs")).toMatchObject({ outerDiameter: 3, length: 8 });
  });
});

describe("describeDrawing", () => {
  it("says each of the fourteen samples word for word", () => {
    const said = Object.fromEntries(
      PICTURE_TYPES.map((t) => [t, describeDrawing(SAMPLE_DRAWINGS[t])]),
    );
    expect(said).toEqual({
      shcs: "socket head cap screw, M3, 12 mm long, steel",
      bhcs: "button head cap screw, M3, 12 mm long, steel",
      fhcs: "countersunk cap screw, M3, 12 mm long, steel",
      nut: "hex nut, M3, steel",
      nylocnut: "nylon-insert lock nut, M3, steel",
      squarenut: "square nut, M3, steel",
      washer: "plain washer, M3, steel",
      washerdim: "flat washer, M3, 7 mm across, 0.5 mm thick, steel",
      insert: "heat-set insert, M3, 4.6 mm across, 5 mm long, steel",
      btbhcs: "self-tapping screw, button head, BT3, 8 mm long, steel",
      btshcs: "self-tapping screw, socket cap head, BT3, 8 mm long, steel",
      dowel: "dowel pin, 3 mm across, 16 mm long, steel",
      magnet: "round magnet, 10 mm across, 3 mm thick, steel",
      plunger: "smooth ball spring plunger, 3 mm across, 4 mm long, steel",
    });
  });

  it("says the insert M2, 4 across and 3 long, in brass", () => {
    expect(
      describeDrawing({
        type: "insert",
        thread: "M2",
        length: 3,
        outerDiameter: 4,
        material: "brass",
      }),
    ).toBe("heat-set insert, M2, 4 mm across, 3 mm long, brass");
  });

  it("writes a BT2.5 size and a black finish", () => {
    expect(
      describeDrawing({
        type: "btbhcs",
        thread: null,
        length: 6.5,
        outerDiameter: 2.5,
        material: "black",
      }),
    ).toBe("self-tapping screw, button head, BT2.5, 6.5 mm long, black");
  });

  it("every phrase begins with a consonant, so the article is always a", () => {
    for (const type of PICTURE_TYPES) {
      expect(describeDrawing(SAMPLE_DRAWINGS[type])).toMatch(/^[^aeiou]/i);
    }
    expect(words.wouldDraw("hex nut, M3, steel")).toBe(
      "Bindex would draw a hex nut, M3, steel.",
    );
  });
});

describe("the Picture field's sentences (section 4.1)", () => {
  const desc = "heat-set insert, M2, 4 mm across, 3 mm long, brass";
  it("are written word for word", () => {
    expect(words.FIELD_LABEL).toBe("Picture");
    expect(words.NO_PICTURE_YET).toBe("No picture yet.");
    expect(words.NO_PICTURE_YET_CAPTION).toBe(
      "Type the name and spec, and the picture Bindex draws shows here.",
    );
    expect(words.drawnAs(desc)).toBe(
      "Drawn as: heat-set insert, M2, 4 mm across, 3 mm long, brass.",
    );
    expect(words.BINDEX_DECIDES_CAPTION).toBe(
      "Bindex decides it from the name, spec and material.",
    );
    expect(words.NO_PICTURE).toBe("No picture.");
    expect(words.specCaption("insert")).toBe(
      "Bindex cannot read this spec as the size of a heat-set insert. It reads sizes like M3×5×4 (thread × outside diameter × length) or M3.",
    );
    expect(words.noSpecCaption("insert")).toBe(
      "Add its size in Spec, like M3×5×4.",
    );
    expect(words.METAL_CAPTION).toBe(
      "Name its metal in Material, like Stainless steel.",
    );
    expect(words.NEODYMIUM_CAPTION).toBe("Write Neodymium in Material.");
    expect(words.materialCaption(" Nylon ")).toBe(
      "Bindex does not draw this part in Nylon.",
    );
    expect(words.NAME_CAPTION).toBe(
      "Bindex does not recognise this name as a part it draws.",
    );
    expect(words.DID_YOU_MEAN).toBe("Did you mean:");
    expect(words.specWas("M2×4.3.2")).toBe("Spec was M2×4.3.2.");
    expect(words.UNDO).toBe("Undo");
    expect(words.chosenLine(desc)).toBe(
      "Chosen: heat-set insert, M2, 4 mm across, 3 mm long, brass.",
    );
    expect(words.CHOSEN_CAPTION).toBe(
      "Your choice. It stays when the name or spec changes.",
    );
    expect(words.NONE_CHOSEN_LINE).toBe("No picture: your choice.");
    expect(words.wouldDraw(desc)).toBe(
      "Bindex would draw a heat-set insert, M2, 4 mm across, 3 mm long, brass.",
    );
    expect(words.WOULD_NOT_DRAW).toBe("Bindex would not draw one either.");
    expect(words.CHOOSE_PICTURE).toBe("Choose picture");
    expect(words.SHOW_NO_PICTURE).toBe("Show no picture");
    expect(words.LET_BINDEX_DECIDE).toBe("Let Bindex decide");
    expect(words.PICTURE_REFUSED).toBe(
      "That picture cannot be drawn. Choose it again.",
    );
  });

  it("the spec's reason names the type and its sizes for each of the fourteen", () => {
    for (const type of PICTURE_TYPES) {
      expect(words.specCaption(type)).toBe(
        `Bindex cannot read this spec as the size of a ${TYPE_NOUN[type]}. It reads sizes like ${SPEC_HINT[type].hint}.`,
      );
      expect(words.noSpecCaption(type)).toBe(
        `Add its size in Spec, like ${SPEC_HINT[type].short}.`,
      );
    }
  });
});

describe("the Choose picture sheet's sentences (section 4.2)", () => {
  it("are written word for word", () => {
    expect(words.SHEET_TITLE).toBe("Choose picture");
    expect(words.sheetDescription("Heat-Insert Nut", null)).toBe(
      "Pick what Heat-Insert Nut looks like. Bindex draws it with the sizes you give.",
    );
    expect(words.sheetDescription("  Heat-Insert Nut ", "insert")).toBe(
      "Pick what Heat-Insert Nut looks like. Bindex draws it with the sizes you give. Nearest to the name: Heat-set insert.",
    );
    expect(words.sheetDescription("", null)).toBe(
      "Pick what this part looks like. Bindex draws it with the sizes you give.",
    );
    expect(words.sheetDescription("   ", "nut")).toBe(
      "Pick what this part looks like. Bindex draws it with the sizes you give. Nearest to the name: Hex nut.",
    );
    expect(words.SHEET_STEP_TWO_DESCRIPTION).toBe(
      "Its sizes and finish. The picture follows as you change them.",
    );
    expect(words.ALL_PICTURES).toBe("All pictures");
    expect(words.previewLine("hex nut, M3, steel")).toBe(
      "Drawn as: hex nut, M3, steel.",
    );
    expect(words.PREVIEW_INVALID).toBe(
      "Fix the size above to see the picture.",
    );
    expect(words.USE_THIS_PICTURE).toBe("Use this picture");
    expect(words.SHOWN_NOW).toBe("shown now");
    expect(words.NEAREST_TO_NAME).toBe("nearest to the name");
  });

  it("the field labels, finishes, help and error are section 4.2's", () => {
    expect([
      words.LABEL_THREAD,
      words.LABEL_LENGTH,
      words.LABEL_OUTSIDE_DIAMETER,
      words.LABEL_THICKNESS,
      words.LABEL_DIAMETER_NUMBER,
      words.LABEL_DIAMETER_LIST,
      words.LABEL_SIZE,
      words.LABEL_FINISH,
    ]).toEqual([
      "Thread",
      "Length (mm)",
      "Outside diameter (mm)",
      "Thickness (mm)",
      "Diameter (mm)",
      "Diameter",
      "Size",
      "Finish",
    ]);
    expect(words.FINISH_NAMES).toEqual({
      steel: "Steel",
      black: "Black",
      brass: "Brass",
    });
    expect(words.helpLength(2, 100)).toBe(
      "From 2 to 100 mm, drawn to the nearest 0.5 mm.",
    );
    expect(words.helpOutsideDiameter(2.8, 6, "M2")).toBe(
      "From 2.8 to 6 mm for M2, drawn to the nearest 0.1 mm.",
    );
    expect(words.helpMagnet(0.5, 10)).toBe(
      "From 0.5 to 10 mm, drawn to the nearest 0.1 mm.",
    );
    expect(words.HELP_PLUNGER).toBe("Body diameter × length.");
    expect(words.HELP_NYLOC).toBe("Drawn from M3 to M10.");
    expect(words.FINISH_FIXED).toBe(
      "Finish: steel, the only finish this picture is drawn in.",
    );
    expect(words.numberError(2, 25)).toBe("Enter a number from 2 to 25.");
  });
});

describe("no string says icon or image", () => {
  it("over every exported sentence and every table", () => {
    const strings: string[] = [];
    const desc = "hex nut, M3, steel";
    for (const value of Object.values(words)) {
      if (typeof value === "string") strings.push(value);
      else if (typeof value === "function") {
        try {
          strings.push(
            String(
              (value as (a: string, b: never) => unknown)(
                desc,
                "insert" as never,
              ),
            ),
          );
        } catch {
          // a function that takes another shape is covered by its own test
        }
      }
    }
    for (const type of PICTURE_TYPES) {
      strings.push(
        TYPE_NAMES[type],
        TYPE_FIELDS[type],
        TYPE_NOUN[type],
        SPEC_HINT[type].hint,
        describeDrawing(SAMPLE_DRAWINGS[type]),
        words.specCaption(type),
        words.noSpecCaption(type),
        words.sheetDescription("Name", type),
      );
    }
    expect(strings.length).toBeGreaterThan(100);
    for (const text of strings) expect(text).not.toMatch(/icon|image/i);
  });
});

describe("unitsTogether", () => {
  it("joins a number to its unit with a no-break space, and nothing else", () => {
    expect(
      unitsTogether(
        "Drawn as: heat-set insert, M2, 4 mm across, 3.5 mm long, brass.",
      ),
    ).toBe(
      "Drawn as: heat-set insert, M2, 4\u00a0mm across, 3.5\u00a0mm long, brass.",
    );
    expect(
      unitsTogether("From 2.8 to 6 mm for M2, drawn to the nearest 0.1 mm."),
    ).toBe("From 2.8 to 6\u00a0mm for M2, drawn to the nearest 0.1\u00a0mm.");
  });
  it("leaves a text with no number before mm, and a longer word, alone", () => {
    expect(unitsTogether("Length (mm)")).toBe("Length (mm)");
    expect(unitsTogether("M3 mmm")).toBe("M3 mmm");
    expect(unitsTogether("No picture.")).toBe("No picture.");
  });
});
