import { describe, expect, it } from "vitest";
import { z } from "zod";
import { csv, csvCell } from "./csv";
import { strictDeep } from "./strict";

describe("strictDeep", () => {
  const schema = z.object({
    name: z.string().trim(),
    inner: z.object({ a: z.number() }).optional(),
    maybe: z.object({ b: z.number() }).nullable().optional(),
    rows: z
      .array(z.object({ c: z.number() }))
      .min(1)
      .max(2),
  });
  const strict = strictDeep(schema);

  it("accepts valid input and applies the schema's transforms", () => {
    expect(
      strict.parse({ name: " x ", inner: { a: 1 }, rows: [{ c: 1 }] }),
    ).toEqual({ name: "x", inner: { a: 1 }, rows: [{ c: 1 }] });
  });

  it("rejects unknown keys at every depth", () => {
    expect(
      strict.safeParse({ name: "x", rows: [{ c: 1 }], z: 1 }).success,
    ).toBe(false);
    expect(
      strict.safeParse({ name: "x", inner: { a: 1, z: 1 }, rows: [{ c: 1 }] })
        .success,
    ).toBe(false);
    expect(
      strict.safeParse({ name: "x", maybe: { b: 1, z: 1 }, rows: [{ c: 1 }] })
        .success,
    ).toBe(false);
    expect(
      strict.safeParse({ name: "x", rows: [{ c: 1, z: 1 }] }).success,
    ).toBe(false);
  });

  it("keeps array length limits and leaves the original schema alone", () => {
    expect(strict.safeParse({ name: "x", rows: [] }).success).toBe(false);
    expect(
      strict.safeParse({ name: "x", rows: [{ c: 1 }, { c: 1 }, { c: 1 }] })
        .success,
    ).toBe(false);
    expect(
      schema.safeParse({ name: "x", rows: [{ c: 1 }], z: 1 }).success,
    ).toBe(true);
  });

  it("keeps an object's refinements", () => {
    const refined = strictDeep(
      z.object({ a: z.number() }).refine((v) => v.a > 0, "positive"),
    );
    expect(refined.safeParse({ a: -1 }).success).toBe(false);
    expect(refined.safeParse({ a: 1, b: 2 }).success).toBe(false);
    expect(refined.safeParse({ a: 1 }).success).toBe(true);
  });
});

describe("csv", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
  });

  it("defuses spreadsheet formulas in text but not numbers", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(-2)).toBe("-2");
  });

  it("writes empty cells, booleans and CRLF line ends", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(true)).toBe("true");
    expect(csv(["a", "b"], [[1, null]])).toBe("a,b\r\n1,\r\n");
  });
});
