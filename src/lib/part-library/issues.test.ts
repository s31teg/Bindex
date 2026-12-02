import { describe, expect, it } from "vitest";
import { z } from "zod";
import { pathText, shapeProblems } from "./issues";

const namer = (path: readonly PropertyKey[]) =>
  `Field ${path.map(String).join(".")}`;

const schema = z.strictObject({
  text: z.string().min(2).max(4).optional(),
  count: z.int().min(1).max(5).optional(),
  list: z.array(z.string()).min(1).max(2).optional(),
  kind: z.enum(["a", "b"]).optional(),
  one: z.literal(1).optional(),
  flag: z.boolean().optional(),
  nested: z.strictObject({ inner: z.string() }).optional(),
  either: z
    .union([
      z.array(z.strictObject({ thread: z.string() })).min(1),
      z.array(z.strictObject({ label: z.string() })).min(1),
    ])
    .optional(),
});

const problems = (input: unknown, noun?: string) => {
  const result = schema.safeParse(input);
  if (result.success) return [];
  return shapeProblems(result.error, input, namer, noun).map((p) => [
    p.field,
    p.text,
  ]);
};

describe("shapeProblems", () => {
  it("writes '<name>: <what is wrong>.' for each kind of issue", () => {
    expect(problems({ text: "x" })).toEqual([
      ["text", "Field text: at least 2 characters."],
    ]);
    expect(problems({ text: "xxxxx" })).toEqual([
      ["text", "Field text: at most 4 characters."],
    ]);
    expect(problems({ count: 0 })).toEqual([
      ["count", "Field count: at least 1."],
    ]);
    expect(problems({ count: 6 })).toEqual([
      ["count", "Field count: at most 5."],
    ]);
    expect(problems({ count: 1.5 })).toEqual([
      ["count", "Field count: must be a whole number."],
    ]);
    expect(problems({ list: [] })).toEqual([
      ["list", "Field list: at least 1."],
    ]);
    expect(problems({ list: ["a", "b", "c"] })).toEqual([
      ["list", "Field list: at most 2."],
    ]);
    expect(problems({ kind: "c" })).toEqual([
      ["kind", "Field kind: must be one of a, b."],
    ]);
    expect(problems({ one: 2 })).toEqual([["one", "Field one: must be 1."]]);
    expect(problems({ text: 5 })).toEqual([
      ["text", "Field text: must be text."],
    ]);
    expect(problems({ count: "5" })).toEqual([
      ["count", "Field count: must be a number."],
    ]);
    expect(problems({ list: "a" })).toEqual([
      ["list", "Field list: must be a list."],
    ]);
    expect(problems({ nested: "x" })).toEqual([
      ["nested", "Field nested: must be an object."],
    ]);
    expect(problems({ flag: "yes" })).toEqual([
      ["flag", "Field flag: must be true or false."],
    ]);
    expect(problems({ nested: {} })).toEqual([
      ["nested.inner", "Field nested.inner: is required."],
    ]);
  });

  it("uses the singular for one character", () => {
    const one = z.strictObject({ t: z.string().min(1) });
    const input = { t: "" };
    const result = one.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(shapeProblems(result.error, input, namer)[0]?.text).toBe(
        "Field t: at least 1 character.",
      );
    }
  });

  it("names an unknown key in the noun it is given, one finding for each key", () => {
    expect(problems({ x: 1, y: 2 })).toEqual([
      ["x", 'This field is not part of a description: "x".'],
      ["y", 'This field is not part of a description: "y".'],
    ]);
    expect(problems({ x: 1 }, "claim")).toEqual([
      ["x", 'This field is not part of a claim: "x".'],
    ]);
    expect(problems({ nested: { inner: "a", extra: 1 } })).toEqual([
      ["nested.extra", 'This field is not part of a description: "extra".'],
    ]);
  });

  it("shows a key with a character outside the name class as a question mark, cut at 40 characters", () => {
    expect(problems({ "a\u200Bb": 1 })[0]?.[1]).toBe(
      'This field is not part of a description: "a?b".',
    );
    expect(problems({ ["k".repeat(60)]: 1 })[0]?.[1]).toBe(
      `This field is not part of a description: "${"k".repeat(40)}".`,
    );
  });

  it("follows a union into the branch the person was writing", () => {
    expect(
      problems({ either: [{ label: "a" }, { label: "b", extra: 1 }] }),
    ).toEqual([
      ["either.1.extra", 'This field is not part of a description: "extra".'],
    ]);
    expect(problems({ either: [] })).toEqual([
      ["either", "Field either: at least 1."],
    ]);
  });

  it("says each problem once", () => {
    const input = { x: 1, nested: {} };
    const out = problems(input);
    expect(new Set(out.map((p) => p.join("|"))).size).toBe(out.length);
  });

  it("writes a path with dots", () => {
    expect(pathText(["sizes", 3, "length"])).toBe("sizes.3.length");
    expect(pathText([])).toBe("");
  });
});
