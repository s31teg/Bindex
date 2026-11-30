import { describe, expect, it } from "vitest";
import { partDrawing } from "@/lib/part-picture/drawing";

/**
 * A word that only the newer kinds (dowel pins, magnets, plungers,
 * self-tapping screws, square nuts) know must not make a part of the older
 * kinds draw. The words are written out, not computed from the lists, so that
 * a leak cannot hide itself: with `/^bt\d/` added to the shared `isSizeWord`,
 * "BT3 BHCS Machine Screw M3×8" would draw, and this test fails.
 */
const WORDS = (
  "axial axially ball balls body bt bt2 bt2.5 bt3 chamfered cu cylindrical " +
  "disc disk dowel dowels earth end ends fit for ground heavy light loaded " +
  "locating magnet magnets n35 n42sh n52 ndfeb neo neodymium ni nicuni non " +
  "nose parallel permanent pin pins plastic plastics plunger plungers " +
  "precision press push rare selftapping smooth solid spring square " +
  "straight strong super tapping unthreaded without"
).split(" ");

type Base = { name: string; spec: string | null; material: string | null };

const BASES: Base[] = [
  { name: "BHCS Machine Screw", spec: "M3×8", material: null },
  { name: "SHCS Machine Screw", spec: "M3×12", material: "Black" },
  { name: "FHCS Machine Screw", spec: "M3×12", material: null },
  { name: "Hex Nut", spec: "M3", material: "Carbon Steel" },
  { name: "Flat Washer", spec: "M3", material: null },
  { name: "Heat-Insert Nut", spec: "M3×5×4", material: "Brass" },
  { name: "Knurled Insert Nut", spec: "M4×8.1×6.3", material: "Brass" },
  { name: "Machine Screw BHCS M3x8", spec: "", material: null },
];

const drawn = (name: string, spec: string | null, material: string | null) =>
  partDrawing({ kind: "part", name, spec, material });

describe("a word of the newer kinds does not make an older part draw", () => {
  it("the bases draw", () => {
    for (const base of BASES) {
      expect(
        drawn(base.name, base.spec, base.material),
        base.name,
      ).not.toBeNull();
    }
  });

  it.each(WORDS)("%s", (word) => {
    for (const base of BASES) {
      const where = `${word} / ${base.name}`;
      expect(
        drawn(`${word} ${base.name}`, base.spec, base.material),
        where,
      ).toBeNull();
      expect(
        drawn(`${base.name} ${word}`, base.spec, base.material),
        where,
      ).toBeNull();
      const material = [base.material, word].filter(Boolean).join(" ");
      expect(
        drawn(base.name, base.spec, material),
        `${where} (material)`,
      ).toBeNull();
    }
  });
});

describe("a word of the nylon-insert nut makes no older type draw", () => {
  it("draws nothing, or the nylon-insert nut where the base is a hex nut", () => {
    const drawnNames: string[] = [];
    for (const word of "nyloc nylock nylon lock locking locknut self".split(
      " ",
    )) {
      for (const base of BASES) {
        for (const [name, material] of [
          [`${word} ${base.name}`, base.material],
          [`${base.name} ${word}`, base.material],
          [base.name, [base.material, word].filter(Boolean).join(" ")],
        ] as const) {
          const d = drawn(name, base.spec, material);
          if (d === null) continue;
          expect(d.type, name).toBe("nylocnut");
          drawnNames.push(
            material === base.material ? name : `${name} (${material})`,
          );
        }
      }
    }
    expect(drawnNames).toEqual([
      "nyloc Hex Nut",
      "Hex Nut nyloc",
      "nylock Hex Nut",
      "Hex Nut nylock",
    ]);
  });
});
