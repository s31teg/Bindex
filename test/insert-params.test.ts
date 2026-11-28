import { describe, expect, it } from "vitest";
import {
  checkValues,
  DERIVED,
  defaultValues,
  deriveValues,
  dimensionsText,
  insideDistance,
  PARAMETERS,
} from "../site/insert/params.js";

type Values = Record<string, unknown>;

/** The one problem a set gives, or a failure naming all of them. */
function only(values: Values) {
  const result = checkValues(values);
  if (result.ok) throw new Error("the set was accepted");
  expect(result.problems.map((p) => p.rule)).toHaveLength(1);
  return result.problems[0];
}

describe("the parameters", () => {
  it("are the owner's sixteen, in order, with the owner's defaults", () => {
    expect(PARAMETERS.map((p) => [p.name, p.default])).toEqual([
      ["box_in_w", 54],
      ["box_in_d", 54],
      ["box_in_h", 40],
      ["fit_clear", 0.3],
      ["top_drop", 0.5],
      ["label_w", 35],
      ["label_h", 15],
      ["label_clear", 0.3],
      ["label_margin", 1.5],
      ["label_recess", 0.4],
      ["label_corner_r", 1],
      ["scoop_r", 18],
      ["corner_r", 2.5],
      ["base_chamfer", 1],
      ["top_fillet", 0.8],
      ["ref_wall", 1.5],
    ]);
  });

  it("carry the owner's meaning, a unit, a label, a step and limits that contain the default", () => {
    for (const p of PARAMETERS) {
      expect(p.unit).toBe("mm");
      expect(p.meaning.length).toBeGreaterThan(5);
      expect(p.label.length).toBeGreaterThan(2);
      expect(p.step).toBeGreaterThan(0);
      expect(p.min).toBeLessThanOrEqual(p.default);
      expect(p.max).toBeGreaterThanOrEqual(p.default);
      expect(p.min).toBeGreaterThanOrEqual(0);
    }
    const meaning = (name: string) =>
      PARAMETERS.find((p) => p.name === name)?.meaning;
    expect(meaning("scoop_r")).toBe(
      "Scoop radius where it meets the floor; must be less than ins_h",
    );
    expect(meaning("label_recess")).toBe("Label pocket depth");
    expect(meaning("fit_clear")).toBe(
      "Gap each side between insert and container walls",
    );
  });

  it("allow 0 for every rounding, the chamfer and the pocket depth", () => {
    for (const name of [
      "corner_r",
      "base_chamfer",
      "top_fillet",
      "label_recess",
      "label_corner_r",
    ]) {
      expect(PARAMETERS.find((p) => p.name === name)?.min, name).toBe(0);
      expect(checkValues({ [name]: 0 }).ok, name).toBe(true);
    }
  });

  it("have three derived values with the owner's figures", () => {
    expect(DERIVED.map((d) => d.name)).toEqual(["ins_w", "ins_h", "shelf_d"]);
    const d = deriveValues(defaultValues());
    expect(d.ins_w).toBeCloseTo(53.4, 12);
    expect(d.ins_h).toBeCloseTo(39.5, 12);
    expect(d.shelf_d).toBeCloseTo(18.6, 12);
    expect(dimensionsText(defaultValues())).toBe("53.4 x 36.6 x 39.5 mm");
  });
});

describe("the checker", () => {
  it("accepts the defaults, and a set with nothing in it", () => {
    const a = checkValues(defaultValues());
    expect(a.ok).toBe(true);
    expect(checkValues().ok).toBe(true);
    expect(checkValues({}).ok).toBe(true);
    if (a.ok) {
      expect(a.problems).toEqual([]);
      expect(Object.keys(a.values)).toHaveLength(19);
      // Handing the result back in is accepted (the derived values are worked out again).
      expect(checkValues(a.values).ok).toBe(true);
    }
  });

  it("cleans typed text into numbers", () => {
    const r = checkValues({
      label_w: " 36 ",
      label_h: "14,5",
      scoop_r: "1.8e1",
      corner_r: 0,
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.values.label_w).toBe(36);
      expect(r.values.label_h).toBe(14.5);
      expect(r.values.scoop_r).toBe(18);
      expect(r.values.corner_r).toBe(0);
    }
  });

  describe("rule: number", () => {
    it.each([
      ["", "label_w"],
      ["  ", "label_w"],
      ["abc", "label_w"],
      ["12 mm", "label_w"],
      [Number.NaN, "label_w"],
      [Number.POSITIVE_INFINITY, "label_w"],
      [null, "label_w"],
      [{}, "label_w"],
    ])("refuses %j", (value, field) => {
      const p = only({ [field]: value });
      expect(p.rule).toBe("number");
      expect(p.field).toBe(field);
      expect(p.message).toBe(
        "label_w needs a number in millimetres (Label width); type a value between 5 and 250.",
      );
    });
  });

  describe("rule: range", () => {
    it("says the limits and the value, for every field, below and above", () => {
      for (const p of PARAMETERS) {
        for (const [value, shown] of [
          [p.min - 0.5, `${Math.round((p.min - 0.5) * 100) / 100}`],
          [p.max + 1, `${p.max + 1}`],
        ] as const) {
          const problem = only({ [p.name]: value });
          expect(problem.rule).toBe("range");
          expect(problem.field).toBe(p.name);
          expect(problem.message).toBe(
            `${p.name} (${p.label}) must be between ${p.min} and ${p.max} mm; it is ${shown} mm.`,
          );
        }
      }
    });

    it("accepts a value exactly on a limit", () => {
      for (const p of PARAMETERS) {
        const alone = checkValues({ [p.name]: p.min });
        if (!alone.ok) {
          expect(alone.problems.every((q) => q.rule !== "range")).toBe(true);
        }
      }
    });
  });

  it("refuses a name that is not one of the insert's values", () => {
    const p = only({ nope: 1 });
    expect(p).toEqual({
      field: "nope",
      rule: "unknown",
      message: '"nope" is not one of the insert\'s values.',
    });
  });

  it("does not take the names every object inherits for the insert's values", () => {
    for (const key of [
      "__proto__",
      "constructor",
      "toString",
      "hasOwnProperty",
    ]) {
      const input = JSON.parse(`{"${key}": 5}`) as Record<string, unknown>;
      const r = checkValues(input);
      expect(r.ok, key).toBe(false);
      expect(r.problems.map((p) => p.rule)).toEqual(["unknown"]);
      expect(r.problems[0].field).toBe(key);
    }
  });

  describe("rules between values", () => {
    const cases: {
      rule: string;
      values: Values;
      field: string;
      message: string;
    }[] = [
      {
        rule: "insert-width",
        values: { box_in_w: 12, fit_clear: 2, label_w: 5 },
        field: "box_in_w",
        message:
          "The insert would be only 8 mm wide (box_in_w minus the gap each side); it must be at least 10 mm. Make box_in_w larger or fit_clear smaller.",
      },
      {
        rule: "insert-height",
        values: { box_in_h: 10, top_drop: 3, scoop_r: 5 },
        field: "box_in_h",
        message:
          "The insert would be only 7 mm tall (box_in_h minus top_drop); it must be at least 8 mm. Make box_in_h larger or top_drop smaller.",
      },
      {
        rule: "fits-depth",
        values: { box_in_d: 30 },
        field: "box_in_d",
        message:
          "The insert is 36.6 mm deep (the label shelf, 18.6 mm, plus the scoop radius) but the bin is only 30 mm deep. Make scoop_r at most 11.4 mm, shrink the label, or make box_in_d larger.",
      },
      {
        rule: "scoop-height",
        values: { scoop_r: 39, box_in_d: 100 },
        field: "scoop_r",
        message:
          "The scoop radius (39 mm) must be smaller than the insert's height (39.5 mm) minus the top rounding (0.8 mm), with at least 0.5 mm to spare: make scoop_r at most 38.2 mm, make the bin taller, or make top_fillet smaller.",
      },
      {
        rule: "recess-depth",
        values: {
          box_in_h: 10,
          top_drop: 2,
          scoop_r: 5,
          base_chamfer: 4,
          label_recess: 3,
        },
        field: "label_recess",
        message:
          "The label pocket (3 mm deep) would leave less than 2 mm of material under it. Make label_recess at most 2 mm.",
      },
      {
        rule: "chamfer-scoop",
        values: { base_chamfer: 5, scoop_r: 5 },
        field: "base_chamfer",
        message:
          "The base chamfer (5 mm) must be at least 1 mm smaller than the scoop radius (5 mm). Make base_chamfer at most 4 mm or scoop_r larger.",
      },
      {
        rule: "corner-shelf",
        values: { corner_r: 18 },
        field: "corner_r",
        message:
          "The front corner radius (18 mm) must be at least 1.3 mm smaller than the label shelf's depth (18.6 mm), because the shelf's back edge is rounded by top_fillet (0.8 mm). Make corner_r at most 17.3 mm or top_fillet smaller.",
      },
      {
        rule: "chamfer-width",
        values: {
          box_in_w: 10,
          fit_clear: 0,
          base_chamfer: 5,
          corner_r: 0,
          label_w: 5,
          label_clear: 0,
        },
        field: "base_chamfer",
        message:
          "The base chamfer (5 mm) on both sides would leave a flat base only 0 mm wide on the 10 mm insert, and it needs at least 5 mm to print flat. Make base_chamfer at most 2.5 mm or make the bin wider.",
      },
      {
        rule: "fits-depth",
        values: { box_in_d: 10 },
        field: "box_in_d",
        message:
          "The label shelf alone is 18.6 mm deep (label_h + 2 x label_clear + 2 x label_margin), so even with the smallest scoop (5 mm) the bin would have to be 23.6 mm deep, and it is only 10 mm deep. Make box_in_d at least 36.6 mm to keep scoop_r at 18 mm, or shrink the label or its border.",
      },
      {
        rule: "corner-width",
        values: { box_in_w: 12, label_w: 5, corner_r: 8, label_h: 20 },
        field: "corner_r",
        message:
          "The front corner radius (8 mm) cannot be more than half the insert's width (5.7 mm). Make corner_r at most 5.7 mm.",
      },
      {
        rule: "margin-fillet",
        values: { label_margin: 1, top_fillet: 0.8 },
        field: "label_margin",
        message:
          "The border behind the label (label_margin, 1 mm) must be at least 0.5 mm larger than the rounding of the shelf's back edge (top_fillet, 0.8 mm), or the rounding cuts into the pocket. Make label_margin at least 1.3 mm or top_fillet smaller.",
      },
      {
        rule: "pocket-corner",
        values: { label_corner_r: 9 },
        field: "label_corner_r",
        message:
          "The pocket's corner radius (9 mm) cannot be more than half of the pocket's shorter side (7.8 mm). Make label_corner_r at most 7.8 mm.",
      },
      {
        rule: "pocket-width",
        values: { label_w: 52 },
        field: "label_w",
        message:
          "The label pocket (52.6 mm wide) must fit on the shelf with at least 1 mm of wall each side of the 53.4 mm insert (it leaves 0.4 mm). Make label_w at most 50.03 mm, or make the bin wider.",
      },
      {
        rule: "pocket-corners",
        values: { corner_r: 6, label_w: 46, label_margin: 1.3 },
        field: "label_w",
        message:
          "The label pocket reaches into the rounded front corners and would leave only 0.63 mm of wall there (at least 1 mm is needed). Make label_w at most 44.21 mm, make label_margin larger, or make corner_r smaller.",
      },
    ];

    it.each(cases)("$rule: $message", ({ rule, values, field, message }) => {
      const p = only(values);
      expect(p.rule).toBe(rule);
      expect(p.field).toBe(field);
      expect(p.message).toBe(message);
    });

    it("has a case for every rule the checker has", () => {
      const rules = [
        ...new Set(["number", "range", "unknown", ...cases.map((c) => c.rule)]),
      ].sort();
      expect(rules).toEqual(
        [
          "number",
          "range",
          "unknown",
          "insert-width",
          "insert-height",
          "fits-depth",
          "scoop-height",
          "recess-depth",
          "chamfer-scoop",
          "chamfer-width",
          "corner-shelf",
          "corner-width",
          "margin-fillet",
          "pocket-corner",
          "pocket-width",
          "pocket-corners",
        ].sort(),
      );
    });

    it("lists every broken rule at once, each naming its field", () => {
      const r = checkValues({ box_in_d: 30, scoop_r: 39, label_w: 52 });
      expect(r.ok).toBe(false);
      expect(r.problems.map((p) => p.field).sort()).toEqual([
        "box_in_d",
        "label_w",
        "scoop_r",
      ]);
    });

    it("accepts the limit a sentence states and refuses a hair past it", () => {
      // Each pair: the sentence's stated limit is accepted; a little beyond is refused.
      const pairs: [string, Values, number, number][] = [
        ["scoop_r", { box_in_d: 100 }, 38.2, 38.21],
        ["label_w", {}, 50.03, 50.04],
        ["corner_r", { label_w: 20 }, 17.3, 17.31],
        [
          "base_chamfer",
          { box_in_w: 10.6, label_w: 5, corner_r: 0 },
          2.5,
          2.51,
        ],
        ["label_corner_r", {}, 7.8, 7.81],
        ["label_margin", {}, 1.3, 1.29],
        ["box_in_d", {}, 36.6, 36.59],
        ["box_in_w", { label_w: 5, corner_r: 0 }, 10.6, 10.59],
        ["base_chamfer", { scoop_r: 5 }, 4, 4.01],
      ];
      for (const [field, others, edge, past] of pairs) {
        expect(
          checkValues({ ...others, [field]: edge }).ok,
          `${field} ${edge}`,
        ).toBe(true);
        expect(
          checkValues({ ...others, [field]: past }).ok,
          `${field} ${past}`,
        ).toBe(false);
      }
    });

    it("never tells anyone to type a value below the field's lowest", () => {
      // A bin too shallow for the label shelf: the advice must be about
      // box_in_d, not a scoop_r that cannot be typed.
      for (const box_in_d of [10, 15, 18.6, 20, 23, 23.5]) {
        const r = checkValues({ box_in_d });
        expect(r.ok, `box_in_d ${box_in_d}`).toBe(false);
        const [p] = r.problems;
        expect(p.rule).toBe("fits-depth");
        expect(p.message).not.toMatch(/at most -/);
        expect(p.message).toContain("Make box_in_d at least 36.6 mm");
        expect(p.message).not.toContain("Make scoop_r");
      }
      // Whenever the sentence says "at most N" for a field, N is a value the field can take.
      const sentences: string[] = [];
      for (const box_in_d of [24, 25, 30, 36.5]) {
        const r = checkValues({ box_in_d });
        if (!r.ok) sentences.push(r.problems[0].message);
      }
      expect(sentences.length).toBe(4);
      for (const m of sentences) {
        const [, field, number] =
          /Make (\w+) at most ([-\d.]+) mm/.exec(m) ?? [];
        const def = PARAMETERS.find((q) => q.name === field);
        expect(def, m).toBeDefined();
        expect(Number(number), m).toBeGreaterThanOrEqual(def?.min ?? Infinity);
      }
      // Any refusal anywhere in a coarse sweep: no negative "at most".
      for (const box_in_d of [10, 12, 14, 16, 18, 20, 22]) {
        for (const label_h of [3, 10, 15, 30]) {
          const r = checkValues({ box_in_d, label_h });
          for (const p of r.problems)
            expect(p.message).not.toMatch(/at most -/);
        }
      }
    });

    it("gives a limit that, once typed, makes the set acceptable", () => {
      let tried = 0;
      for (const { values } of cases) {
        const first = checkValues(values);
        if (first.ok) continue;
        const [p] = first.problems;
        const advice = /Make (\w+) at (most|least) ([\d.]+) mm/.exec(p.message);
        if (!advice) continue;
        tried++;
        const fixed = checkValues({
          ...values,
          [advice[1]]: Number(advice[3]),
        });
        const stillBroken = fixed.ok
          ? []
          : fixed.problems.filter((q) => q.rule === p.rule);
        expect(stillBroken, `${p.rule}: ${p.message}`).toEqual([]);
      }
      expect(tried).toBeGreaterThanOrEqual(8);
    });
  });

  it("measures the distance inward from a rounded outline", () => {
    // 53.4 wide, corner radius 2.5: on the front edge, on a side, at the arc's middle.
    expect(insideDistance(26.7, 2.5, 0, 0)).toBe(0);
    expect(insideDistance(26.7, 2.5, 10, 0.7)).toBeCloseTo(0.7, 12);
    expect(insideDistance(26.7, 2.5, 26, 10)).toBeCloseTo(0.7, 12);
    const arcMid = 24.2 + 2.5 * Math.SQRT1_2;
    expect(
      insideDistance(26.7, 2.5, arcMid, 2.5 - 2.5 * Math.SQRT1_2),
    ).toBeCloseTo(0, 12);
    expect(insideDistance(26.7, 2.5, 24.2, 2.5)).toBeCloseTo(2.5, 12);
  });
});
