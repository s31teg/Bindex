import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { itemDrawing, type PictureChoice } from "./choice";
import {
  decodeFormPicture,
  encodeFormPicture,
  FORM_PICTURE_AUTOMATIC,
  FORM_PICTURE_UNTOUCHED,
  PICTURE_FIELD_DELAY_MS,
  pictureFieldState,
} from "./field";
import { SAMPLE_DRAWINGS } from "./words";

const typed = (name: string, spec: string, material = "", kind = "part") => ({
  name,
  spec,
  material,
  kind,
});
const INSERT_M2: PictureChoice = {
  source: "drawing",
  drawing: {
    type: "insert",
    thread: "M2",
    length: 3,
    outerDiameter: 4,
    material: "brass",
  },
};
const NONE: PictureChoice = { source: "none" };
const NO_CHOICE = ["choose", "show-none"];
const A_CHOICE = ["choose", "let-bindex-decide"];

describe("pictureFieldState", () => {
  it("is null for a tool", () => {
    expect(
      pictureFieldState(
        typed("Heat-set insert", "M3×5×4", "Brass", "tool"),
        null,
      ),
    ).toBeNull();
    expect(
      pictureFieldState(typed("Anything", "", "", "tool"), INSERT_M2),
    ).toBeNull();
  });

  it("a chosen drawing: Chosen, and its way back", () => {
    const state = pictureFieldState(
      typed("Heat-set insert", "M2×4.3.2", "Brass"),
      INSERT_M2,
    );
    expect(state).toEqual({
      drawing: INSERT_M2.source === "drawing" ? INSERT_M2.drawing : null,
      line: "Chosen: heat-set insert, M2, 4 mm across, 3 mm long, brass.",
      caption: "Your choice. It stays when the name or spec changes.",
      suggestions: [],
      buttons: A_CHOICE,
    });
  });

  it("a chosen drawing holds on a blank name and a tool-less empty form", () => {
    expect(pictureFieldState(typed("", ""), INSERT_M2)?.line).toBe(
      "Chosen: heat-set insert, M2, 4 mm across, 3 mm long, brass.",
    );
  });

  it("a chosen none where Bindex would draw one", () => {
    expect(
      pictureFieldState(typed("Heat-set insert", "M2×4×3.2", "Brass"), NONE),
    ).toEqual({
      drawing: null,
      line: "No picture: your choice.",
      caption:
        "Bindex would draw a heat-set insert, M2, 4 mm across, 3 mm long, brass.",
      suggestions: [],
      buttons: A_CHOICE,
    });
  });

  it("a chosen none where Bindex draws none: Bindex would not draw one either, and no suggestion", () => {
    expect(
      pictureFieldState(typed("Heat-set insert", "M2×4.3.2", "Brass"), NONE),
    ).toEqual({
      drawing: null,
      line: "No picture: your choice.",
      caption: "Bindex would not draw one either.",
      suggestions: [],
      buttons: A_CHOICE,
    });
    expect(pictureFieldState(typed("", ""), NONE)?.caption).toBe(
      "Bindex would not draw one either.",
    );
  });

  it("the name is blank", () => {
    for (const name of ["", "   "]) {
      expect(pictureFieldState(typed(name, "M3×5×4", "Brass"), null)).toEqual({
        drawing: null,
        line: "No picture yet.",
        caption:
          "Type the name and spec, and the picture Bindex draws shows here.",
        suggestions: [],
        buttons: NO_CHOICE,
      });
    }
  });

  it("Bindex draws: Drawn as, with the sentence that says how it is decided", () => {
    const state = pictureFieldState(
      typed("Heat-Insert Nut", "M2×4×3.2", "Brass"),
      null,
    );
    expect(state).toEqual({
      drawing: {
        type: "insert",
        thread: "M2",
        length: 3,
        outerDiameter: 4,
        material: "brass",
      },
      line: "Drawn as: heat-set insert, M2, 4 mm across, 3 mm long, brass.",
      caption: "Bindex decides it from the name, spec and material.",
      suggestions: [],
      buttons: NO_CHOICE,
    });
  });

  it("the owner's case: Heat-set insert, M2×4.3.2, Brass", () => {
    expect(
      pictureFieldState(typed("Heat-set insert", "M2×4.3.2", "Brass"), null),
    ).toEqual({
      drawing: null,
      line: "No picture.",
      caption:
        "Bindex cannot read this spec as the size of a heat-set insert. It reads sizes like M3×5×4 (thread × outside diameter × length) or M3.",
      suggestions: ["M2×4×3.2", "M2×4.3×2"],
      buttons: NO_CHOICE,
    });
  });

  it("no spec: No picture yet, and what to add", () => {
    expect(
      pictureFieldState(typed("Heat-Insert Nut", "", "Brass"), null),
    ).toEqual({
      drawing: null,
      line: "No picture yet.",
      caption: "Add its size in Spec, like M3×5×4.",
      suggestions: [],
      buttons: NO_CHOICE,
    });
    expect(
      pictureFieldState(typed("Socket Head Cap Screw", "   "), null)?.caption,
    ).toBe("Add its size in Spec, like M3×12.");
  });

  it("the material is the reason", () => {
    expect(pictureFieldState(typed("Dowel Pin", "3×16"), null)).toMatchObject({
      line: "No picture.",
      caption: "Name its metal in Material, like Stainless steel.",
      suggestions: [],
    });
    expect(
      pictureFieldState(typed("Round Magnet", "10×3"), null),
    ).toMatchObject({
      line: "No picture.",
      caption: "Write Neodymium in Material.",
    });
    expect(
      pictureFieldState(typed("Hex Nut", "M3", " Nylon "), null),
    ).toMatchObject({
      line: "No picture.",
      caption: "Bindex does not draw this part in Nylon.",
    });
  });

  it("the spec is the reason, for another type", () => {
    expect(pictureFieldState(typed("Hex Nut", "M12"), null)).toMatchObject({
      line: "No picture.",
      caption:
        "Bindex cannot read this spec as the size of a hex nut. It reads sizes like M3.",
      suggestions: [],
    });
  });

  it("the name is the reason", () => {
    expect(
      pictureFieldState(typed("Coupling nut", "M4", "Steel"), null),
    ).toEqual({
      drawing: null,
      line: "No picture.",
      caption: "Bindex does not recognise this name as a part it draws.",
      suggestions: [],
      buttons: NO_CHOICE,
    });
  });

  it("suggestions come only when nothing is chosen and Bindex draws none", () => {
    const text = typed("Heat-set insert", "M2×4.3.2", "Brass");
    expect(pictureFieldState(text, null)?.suggestions).toHaveLength(2);
    expect(pictureFieldState(text, NONE)?.suggestions).toEqual([]);
    expect(pictureFieldState(text, INSERT_M2)?.suggestions).toEqual([]);
    expect(
      pictureFieldState(typed("Heat-set insert", "M2×4×3.2", "Brass"), null)
        ?.suggestions,
    ).toEqual([]);
  });

  it("reads the spec as it will be stored", () => {
    expect(
      pictureFieldState(
        typed("Heat-set insert", " m2 x 4 x 3.2 ", "Brass"),
        null,
      )?.line,
    ).toBe("Drawn as: heat-set insert, M2, 4 mm across, 3 mm long, brass.");
    expect(
      pictureFieldState(typed("Heat-set insert", "m2 x 4.3.2", "Brass"), null)
        ?.suggestions,
    ).toEqual(["M2×4×3.2", "M2×4.3×2"]);
  });

  it("the slot shows what itemDrawing says for the typed text and the choice", () => {
    const texts = [
      typed("Heat-set insert", "M3×5×4", "Brass"),
      typed("Heat-set insert", "M2×4.3.2", "Brass"),
      typed("Coupling nut", "M4", "Steel"),
      typed("", ""),
      typed("Round Magnet", "10×3", "Neodymium"),
    ];
    for (const text of texts) {
      for (const choice of [
        null,
        NONE,
        INSERT_M2,
        { source: "drawing", drawing: SAMPLE_DRAWINGS.nut } as PictureChoice,
      ]) {
        expect(
          pictureFieldState(text, choice)?.drawing,
          `${text.name} ${text.spec}`,
        ).toEqual(itemDrawing({ ...text, pictureChoice: choice }));
      }
    }
  });

  it("the buttons depend only on whether a choice stands, never on the typed text", () => {
    const names = [
      "",
      "Heat-set insert",
      "Hex Nut",
      "Coupling nut",
      "Dowel Pin",
    ];
    const specs = ["", "M3", "M2×4.3.2", "M3×5×4", "3×16", "×", "M12"];
    const materials = ["", "Brass", "Nylon", "Neodymium"];
    for (const name of names) {
      for (const spec of specs) {
        for (const material of materials) {
          const text = typed(name, spec, material);
          expect(pictureFieldState(text, null)?.buttons).toEqual(NO_CHOICE);
          expect(pictureFieldState(text, NONE)?.buttons).toEqual(A_CHOICE);
          expect(pictureFieldState(text, INSERT_M2)?.buttons).toEqual(A_CHOICE);
        }
      }
    }
  });

  it("every line and caption is a sentence, with no empty string", () => {
    for (const name of ["", "Hex Nut", "Heat-set insert", "Coupling nut"]) {
      for (const spec of ["", "M3", "M2×4.3.2", "M12"]) {
        for (const choice of [null, NONE, INSERT_M2]) {
          const state = pictureFieldState(typed(name, spec, "Brass"), choice);
          expect(state?.line).toMatch(/\.$/);
          expect(state?.caption).toMatch(/\.$/);
        }
      }
    }
  });

  it("waits 600 ms after typing stops, as the draft saver does", () => {
    expect(PICTURE_FIELD_DELAY_MS).toBe(600);
  });
});

describe("the form's encoding of the choice", () => {
  it("the words of the two fixed values", () => {
    expect(FORM_PICTURE_UNTOUCHED).toBe("");
    expect(FORM_PICTURE_AUTOMATIC).toBe("automatic");
  });

  it("encodes untouched, Bindex decides and a choice", () => {
    expect(encodeFormPicture(undefined)).toBe("");
    expect(encodeFormPicture(null)).toBe("automatic");
    expect(encodeFormPicture(NONE)).toBe('{"source":"none"}');
    expect(encodeFormPicture(INSERT_M2)).toBe(JSON.stringify(INSERT_M2));
  });

  it("round-trips each", () => {
    expect(decodeFormPicture(encodeFormPicture(undefined))).toEqual({
      ok: true,
      value: undefined,
    });
    expect(decodeFormPicture(encodeFormPicture(null))).toEqual({
      ok: true,
      value: null,
    });
    expect(decodeFormPicture(encodeFormPicture(NONE))).toEqual({
      ok: true,
      value: NONE,
    });
    expect(decodeFormPicture(encodeFormPicture(INSERT_M2))).toEqual({
      ok: true,
      value: INSERT_M2,
    });
    for (const sample of Object.values(SAMPLE_DRAWINGS)) {
      const choice: PictureChoice = { source: "drawing", drawing: sample };
      expect(decodeFormPicture(encodeFormPicture(choice))).toEqual({
        ok: true,
        value: choice,
      });
    }
  });

  it("decodes the value as the check reads it (keys in order)", () => {
    const shuffled =
      '{"drawing":{"material":"brass","outerDiameter":4,"length":3,"thread":"M2","type":"insert"},"source":"drawing"}';
    const decoded = decodeFormPicture(shuffled);
    expect(decoded).toEqual({ ok: true, value: INSERT_M2 });
    if (decoded.ok && decoded.value) {
      expect(
        Object.keys((decoded.value as { drawing: object }).drawing),
      ).toEqual(["type", "thread", "length", "outerDiameter", "material"]);
    }
  });

  it("refuses anything else", () => {
    for (const text of [
      "null",
      "AUTOMATIC",
      " automatic",
      "none",
      "{",
      "[]",
      '"{\\"source\\":\\"none\\"}"',
      '{"source":"none","x":1}',
      '{"source":"library"}',
      JSON.stringify({
        source: "drawing",
        drawing: { ...SAMPLE_DRAWINGS.insert, length: 3.2 },
      }),
      JSON.stringify({
        source: "drawing",
        drawing: { ...SAMPLE_DRAWINGS.magnet, material: "brass" },
      }),
    ]) {
      expect(decodeFormPicture(text), text).toEqual({ ok: false });
    }
    for (const value of [undefined, null, 3, {}, ["automatic"]]) {
      expect(decodeFormPicture(value)).toEqual({ ok: false });
    }
  });
});

describe("one rule", () => {
  it("field.ts and sheet.ts call neither partDrawing, todayDrawing nor newDrawing", () => {
    for (const file of ["./field.ts", "./sheet.ts"]) {
      const source = readFileSync(
        fileURLToPath(new URL(file, import.meta.url)),
        "utf8",
      );
      expect(source, file).not.toMatch(
        /\b(partDrawing|todayDrawing|newDrawing)\b/,
      );
    }
  });
});
