import { describe, expect, it } from "vitest";
import {
  PICTURE_TYPES,
  type PictureDrawing,
  partDrawing,
} from "@/lib/part-picture";
import {
  GOLDEN_KINDS,
  GOLDEN_MATERIALS,
  GOLDEN_NAMES,
  GOLDEN_SPECS,
} from "@/lib/part-picture/golden-corpus";
import {
  LOCKNUT_TAPPING_NAMES,
  NEW_KINDS_KINDS,
  NEW_KINDS_MATERIALS,
  NEW_KINDS_NAMES,
  NEW_KINDS_SPECS,
} from "@/lib/part-picture/new-kinds-corpus";
import {
  checkPictureChoice,
  itemDrawing,
  type PictureChoice,
  pictureShown,
  readPictureChoice,
} from "./choice";

/** One valid drawing for each of the fourteen types (the 40 px samples of the Choose picture list). */
const SAMPLES: PictureDrawing[] = [
  {
    type: "shcs",
    thread: "M3",
    length: 12,
    outerDiameter: null,
    material: "steel",
  },
  {
    type: "bhcs",
    thread: "M3",
    length: 12,
    outerDiameter: null,
    material: "steel",
  },
  {
    type: "fhcs",
    thread: "M3",
    length: 12,
    outerDiameter: null,
    material: "steel",
  },
  {
    type: "nut",
    thread: "M3",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
  {
    type: "nylocnut",
    thread: "M3",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
  {
    type: "squarenut",
    thread: "M3",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
  {
    type: "washer",
    thread: "M3",
    length: null,
    outerDiameter: null,
    material: "steel",
  },
  {
    type: "washerdim",
    thread: "M3",
    length: 0.5,
    outerDiameter: 7,
    material: "steel",
  },
  {
    type: "insert",
    thread: "M3",
    length: 5,
    outerDiameter: 4.6,
    material: "steel",
  },
  {
    type: "btbhcs",
    thread: null,
    length: 8,
    outerDiameter: 3,
    material: "steel",
  },
  {
    type: "btshcs",
    thread: null,
    length: 8,
    outerDiameter: 3,
    material: "steel",
  },
  {
    type: "dowel",
    thread: null,
    length: 16,
    outerDiameter: 3,
    material: "steel",
  },
  {
    type: "magnet",
    thread: null,
    length: 3,
    outerDiameter: 10,
    material: "steel",
  },
  {
    type: "plunger",
    thread: null,
    length: 4,
    outerDiameter: 3,
    material: "steel",
  },
];

const INSERT: PictureDrawing = {
  type: "insert",
  thread: "M2",
  length: 3,
  outerDiameter: 4,
  material: "brass",
};

function refusal(value: unknown) {
  const checked = checkPictureChoice(value);
  if (checked.ok) throw new Error(`accepted ${JSON.stringify(value)}`);
  return { path: checked.path, message: checked.message };
}

const drawingOf = (changes: Record<string, unknown>) => ({
  source: "drawing",
  drawing: { ...INSERT, ...changes },
});

describe("checkPictureChoice: what it accepts", () => {
  it("accepts a choice of none", () => {
    expect(checkPictureChoice({ source: "none" })).toEqual({
      ok: true,
      choice: { source: "none" },
    });
  });

  it("covers every type the engine draws, with one sample each", () => {
    expect(SAMPLES.map((d) => d.type).sort()).toEqual(
      [...PICTURE_TYPES].sort(),
    );
  });

  it.each(SAMPLES)("accepts a $type unchanged, keys in order", (drawing) => {
    const checked = checkPictureChoice({ source: "drawing", drawing });
    expect(checked).toEqual({
      ok: true,
      choice: { source: "drawing", drawing },
    });
    if (!checked.ok || checked.choice.source !== "drawing") {
      throw new Error("not accepted");
    }
    expect(Object.keys(checked.choice.drawing)).toEqual([
      "type",
      "thread",
      "length",
      "outerDiameter",
      "material",
    ]);
  });

  it("returns the keys in order whatever order they came in", () => {
    const checked = checkPictureChoice({
      drawing: {
        material: "brass",
        outerDiameter: 4,
        length: 3,
        thread: "M2",
        type: "insert",
      },
      source: "drawing",
    });
    expect(checked.ok).toBe(true);
    if (checked.ok && checked.choice.source === "drawing") {
      expect(Object.keys(checked.choice.drawing)).toEqual([
        "type",
        "thread",
        "length",
        "outerDiameter",
        "material",
      ]);
    }
  });
});

describe("checkPictureChoice: what it refuses", () => {
  const SHAPE = {
    path: [],
    message:
      'A chosen picture is {"source":"none"} or {"source":"drawing","drawing":{…}}; null lets Bindex decide.',
  };

  it.each([
    ["none"],
    [[]],
    [42],
    [null],
    [undefined],
    [true],
  ])("refuses %j as not an object", (value) => {
    expect(refusal(value)).toEqual(SHAPE);
  });

  it("refuses another field beside none", () => {
    expect(refusal({ source: "none", x: 1 })).toEqual({
      path: [],
      message: '{"source":"none"} takes no other field.',
    });
  });

  it("refuses an unknown source", () => {
    expect(refusal({ source: "library", part: "x" })).toEqual({
      path: ["source"],
      message: 'source must be "none" or "drawing".',
    });
    expect(refusal({})).toEqual({
      path: ["source"],
      message: 'source must be "none" or "drawing".',
    });
  });

  it("refuses a drawing choice that has no drawing, or another key", () => {
    const message =
      '{"source":"drawing"} takes one more field, drawing, an object.';
    expect(refusal({ source: "drawing" })).toEqual({
      path: ["drawing"],
      message,
    });
    expect(refusal({ ...drawingOf({}), x: 1 })).toEqual({
      path: ["drawing"],
      message,
    });
    expect(refusal({ source: "drawing", drawing: "insert" })).toEqual({
      path: ["drawing"],
      message,
    });
    expect(refusal({ source: "drawing", drawing: null })).toEqual({
      path: ["drawing"],
      message,
    });
  });

  it("refuses a drawing without its five keys, or with a sixth", () => {
    const message =
      "A drawing has exactly type, thread, length, outerDiameter and material (null where the type has none).";
    const { material: _material, ...without } = INSERT;
    expect(refusal({ source: "drawing", drawing: without })).toEqual({
      path: ["drawing"],
      message,
    });
    expect(refusal(drawingOf({ colour: "red" }))).toEqual({
      path: ["drawing"],
      message,
    });
  });

  it("refuses fields of the wrong kind", () => {
    const message =
      "type and material are text, thread is text or null, length and outerDiameter are numbers or null.";
    for (const changes of [
      { length: "3" },
      { type: 7 },
      { material: null },
      { thread: 2 },
      { outerDiameter: "4" },
    ]) {
      expect(refusal(drawingOf(changes))).toEqual({
        path: ["drawing"],
        message,
      });
    }
  });

  it("passes on the route's own message for the type", () => {
    expect(refusal(drawingOf({ type: "wingnut" }))).toEqual({
      path: ["drawing", "type"],
      message: `The type must be one of ${PICTURE_TYPES.join(", ")}.`,
    });
  });

  it("refuses what the route refuses, naming the field", () => {
    const dowel = (changes: Record<string, unknown>) => ({
      source: "drawing",
      drawing: {
        type: "dowel",
        thread: null,
        length: 16,
        outerDiameter: 3,
        material: "steel",
        ...changes,
      },
    });
    expect(refusal(dowel({ outerDiameter: 3.5 }))).toEqual({
      path: ["drawing", "outerDiameter"],
      message:
        "The diameter of a dowel pin must be one of 2, 2.5, 3, 4, 5, 6, 8, 10.",
    });
    expect(refusal(dowel({ thread: "M3" }))).toEqual({
      path: ["drawing", "thread"],
      message: "A dowel has no thread.",
    });
    expect(
      refusal({
        ...SAMPLES_MAGNET,
        drawing: { ...SAMPLES_MAGNET.drawing, material: "brass" },
      }),
    ).toEqual({
      path: ["drawing", "material"],
      message: "The material of a magnet must be steel.",
    });
    expect(
      refusal({
        source: "drawing",
        drawing: { ...SAMPLES[3], length: 8 },
      }),
    ).toEqual({ path: ["drawing", "length"], message: "A nut has no length." });
    expect(
      refusal({
        source: "drawing",
        drawing: { ...SAMPLES[4], thread: "M2" },
      }).path,
    ).toEqual(["drawing", "thread"]);
    expect(
      refusal({
        source: "drawing",
        drawing: { ...SAMPLES[9], outerDiameter: 4 },
      }).path,
    ).toEqual(["drawing", "outerDiameter"]);
    expect(refusal(drawingOf({ thread: null }))).toEqual({
      path: ["drawing", "thread"],
      message: "The thread is not one that Bindex draws.",
    });
    expect(refusal(drawingOf({ outerDiameter: null })).path).toEqual([
      "drawing",
      "outerDiameter",
    ]);
  });

  it("refuses a size that is not on the drawing's grid or inside its limits, and says the nearest", () => {
    expect(refusal(drawingOf({ length: 3.2 }))).toEqual({
      path: ["drawing", "length"],
      message:
        "3.2 is not a length Bindex draws for this picture; the nearest it draws is 3.",
    });
    expect(refusal(drawingOf({ length: 30 }))).toEqual({
      path: ["drawing", "length"],
      message:
        "30 is not a length Bindex draws for this picture; the nearest it draws is 25.",
    });
    expect(refusal(drawingOf({ outerDiameter: 50 }))).toEqual({
      path: ["drawing", "outerDiameter"],
      message:
        "50 is not a outerDiameter Bindex draws for this picture; the nearest it draws is 6.",
    });
  });

  it("refuses numbers that are not plain numbers of millimetres", () => {
    for (const length of [1e21, Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      expect(refusal(drawingOf({ length })).path).toEqual([
        "drawing",
        "length",
      ]);
    }
  });

  it("does not mind prototype tricks", () => {
    expect(refusal(JSON.parse('{"source":"__proto__"}')).path).toEqual([
      "source",
    ]);
    expect(refusal(drawingOf({ type: "constructor" })).path).toEqual([
      "drawing",
      "type",
    ]);
  });
});

const SAMPLES_MAGNET = {
  source: "drawing",
  drawing: SAMPLES[12] as PictureDrawing,
};

describe("readPictureChoice", () => {
  const valid = { source: "drawing", drawing: INSERT };

  it("reads a valid object", () => {
    expect(readPictureChoice(valid)).toEqual(valid);
    expect(readPictureChoice({ source: "none" })).toEqual({ source: "none" });
  });

  it("does not parse strings: a double-encoded value is Bindex decides", () => {
    expect(readPictureChoice(JSON.stringify(valid))).toBeNull();
    expect(readPictureChoice('{"source":"none"}')).toBeNull();
  });

  it("reads nothing it cannot check as null", () => {
    for (const value of [
      null,
      undefined,
      "null",
      "x",
      [],
      42,
      { source: "library", part: "x", dims: "3x16", material: "steel" },
      { source: "none", x: 1 },
      drawingOf({ length: 3.2 }),
      drawingOf({ type: "wingnut" }),
    ]) {
      expect(readPictureChoice(value)).toBeNull();
    }
  });

  it("never throws, whatever JSON it is given", () => {
    let seed = 20481;
    const next = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed;
    };
    const pick = <T>(list: readonly T[]) => list[next() % list.length] as T;
    const scalars: unknown[] = [
      null,
      true,
      0,
      -1,
      3.2,
      1e21,
      "",
      "none",
      "drawing",
      "insert",
      "M3",
      "__proto__",
    ];
    const keys = [
      "source",
      "drawing",
      "type",
      "thread",
      "length",
      "outerDiameter",
      "material",
      "x",
    ];
    const make = (depth: number): unknown => {
      const roll = next() % 4;
      if (depth === 0 || roll === 0) return pick(scalars);
      if (roll === 1) {
        return Array.from({ length: next() % 3 }, () => make(depth - 1));
      }
      const out: Record<string, unknown> = {};
      for (let i = next() % 5; i > 0; i--) out[pick(keys)] = make(depth - 1);
      return out;
    };
    for (let i = 0; i < 1000; i++) {
      const value = JSON.parse(JSON.stringify(make(3)) ?? "null");
      expect(() => readPictureChoice(value)).not.toThrow();
    }
  });
});

describe("itemDrawing and pictureShown", () => {
  const none: PictureChoice = { source: "none" };
  const chosen: PictureChoice = {
    source: "drawing",
    drawing: SAMPLES[3] as PictureDrawing,
  };
  const hexNut = { name: "Hex nut", spec: "M3", material: null, kind: "part" };
  const coupling = { name: "Coupling nut", spec: "M4", kind: "part" };

  it("shows nothing for a tool, whatever is chosen", () => {
    const tool = { ...hexNut, kind: "tool" };
    expect(itemDrawing({ ...tool, pictureChoice: chosen })).toBeNull();
    expect(itemDrawing({ ...tool, pictureChoice: null })).toBeNull();
    expect(pictureShown({ ...tool, pictureChoice: chosen })).toBeNull();
    expect(pictureShown({ ...tool, pictureChoice: none })).toBeNull();
  });

  it("shows nothing for a chosen none", () => {
    expect(itemDrawing({ ...hexNut, pictureChoice: none })).toBeNull();
    expect(pictureShown({ ...hexNut, pictureChoice: none })).toBe(
      "none-chosen",
    );
  });

  it("shows the chosen drawing, even on a name Bindex does not read", () => {
    expect(itemDrawing({ ...coupling, pictureChoice: chosen })).toEqual(
      SAMPLES[3],
    );
    expect(pictureShown({ ...coupling, pictureChoice: chosen })).toBe("chosen");
  });

  it("falls back to partDrawing with no choice, or no key at all", () => {
    expect(itemDrawing({ ...hexNut, pictureChoice: null })).toEqual(
      partDrawing(hexNut),
    );
    expect(itemDrawing({ ...hexNut } as never)).toEqual(partDrawing(hexNut));
    expect(itemDrawing({ ...hexNut, pictureChoice: null })).not.toBeNull();
    expect(pictureShown({ ...hexNut, pictureChoice: null })).toBe("bindex");
    expect(pictureShown({ ...coupling, pictureChoice: null })).toBe("none");
  });

  it("is partDrawing for every input of both golden corpora when nothing is chosen", () => {
    let count = 0;
    for (const kind of GOLDEN_KINDS) {
      for (const name of GOLDEN_NAMES) {
        for (const spec of GOLDEN_SPECS) {
          for (const material of GOLDEN_MATERIALS) {
            const input = { name, spec, material, kind };
            expect(itemDrawing({ ...input, pictureChoice: null })).toEqual(
              partDrawing(input),
            );
            count++;
          }
        }
      }
    }
    for (const names of [NEW_KINDS_NAMES, LOCKNUT_TAPPING_NAMES]) {
      for (const kind of NEW_KINDS_KINDS) {
        for (const name of names) {
          for (const spec of NEW_KINDS_SPECS) {
            for (const material of NEW_KINDS_MATERIALS) {
              const input = { name, spec, material, kind };
              expect(itemDrawing({ ...input, pictureChoice: null })).toEqual(
                partDrawing(input),
              );
              count++;
            }
          }
        }
      }
    }
    expect(count).toBe(42090);
  });
});
