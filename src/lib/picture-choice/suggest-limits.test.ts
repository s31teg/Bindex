import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Where no real text reaches a limit of the suggestion (a search of millions
 * of texts found none for which tier 1 gives three drawings), the engine is
 * replaced by one that draws nothing for the typed text and a different
 * insert for every other text with a × in it.
 */
const engine = vi.hoisted(() => ({
  typed: "",
  seen: new Map<string, number>(),
}));

vi.mock("@/lib/part-picture", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/part-picture")>();
  return {
    ...original,
    partDrawing: (input: { spec?: string | null }) => {
      const spec = input.spec ?? "";
      if (spec === engine.typed || !spec.includes("×")) return null;
      if (!engine.seen.has(spec)) engine.seen.set(spec, engine.seen.size + 3);
      return {
        type: "insert",
        thread: "M3",
        length: engine.seen.get(spec),
        outerDiameter: 5,
        material: "brass",
      };
    },
  };
});

const { suggestSpecs } = await import("./suggest");

const answer = (spec: string) => {
  engine.typed = spec;
  return suggestSpecs({
    name: "Heat-Insert Nut",
    material: "Brass",
    spec,
    kind: "part",
  }).map((s) => s.spec);
};

describe("suggestSpecs: one, two, three readings", () => {
  beforeEach(() => engine.seen.clear());

  it("one reading gives one button", () => {
    expect(answer("M3×5×4×")).toEqual(["M3×5×4"]);
  });

  it("two readings give two buttons, in the order of the repairs", () => {
    expect(answer("×M3×5×4×")).toEqual(["M3×5×4×", "×M3×5×4"]);
  });

  it("three different drawings from the first tier give nothing", () => {
    // "M3 5 4" is mended three ways: every space at once, the first, the second.
    expect(answer("M3 5 4")).toEqual([]);
  });

  it("three drawings from the second tier give nothing; two give two", () => {
    expect(answer("M4×4.812.5")).toEqual([]);
    expect(answer("M2×4.3.2")).toEqual(["M2×4×3.2", "M2×4.3×2"]);
  });

  it("a first tier with any drawing is the answer, and the second is not tried", () => {
    // Tier 1 gives "M3×5.4.2" (a trailing ×), tier 2 would give "M3×5×4.2" and "M3×5.4×2".
    expect(answer("M3×5.4.2×")).toEqual(["M3×5.4.2"]);
  });
});

describe("suggestSpecs: a spec longer than the stored limit", () => {
  beforeEach(() => engine.seen.clear());

  it("is not searched: the service refuses it (200 characters), and the search grows with its length", () => {
    const body = "M3 8";
    const padded = (length: number) =>
      `${body}${"0".repeat(length - body.length)}`;
    expect(answer(padded(200))).toEqual([`M3×8${padded(200).slice(4)}`]);
    expect(answer(padded(201))).toEqual([]);
    expect(answer(`${"1 ".repeat(2500)}`)).toEqual([]);
  });
});
