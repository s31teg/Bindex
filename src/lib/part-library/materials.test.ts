import { describe, expect, it } from "vitest";
import { partDrawing } from "@/lib/part-picture";
import { foldText } from "@/lib/spec";
import { MATERIALS, materialByName } from "./materials";
import { inNameClass } from "./text";

describe("the material list", () => {
  it("has the eight materials, in their order", () => {
    expect(MATERIALS.map((m) => m.name)).toEqual([
      "Steel",
      "Stainless A2",
      "Stainless A4",
      "Steel, zinc plated",
      "Nickel plated",
      "Black oxide",
      "Brass",
      "Nylon",
    ]);
  });

  it("gives each its finish, and Nylon none", () => {
    expect(MATERIALS.map((m) => [m.name, m.finish])).toEqual([
      ["Steel", "steel"],
      ["Stainless A2", "steel"],
      ["Stainless A4", "steel"],
      ["Steel, zinc plated", "steel"],
      ["Nickel plated", "steel"],
      ["Black oxide", "black"],
      ["Brass", "brass"],
      ["Nylon", null],
    ]);
  });

  it("agrees with the engine: Bindex draws a socket head cap screw in exactly the finish the list says", () => {
    for (const entry of MATERIALS) {
      const drawing = partDrawing({
        name: "Socket head cap screw",
        spec: "M3x8",
        material: entry.name,
      });
      expect(drawing?.material ?? null, entry.name).toBe(entry.finish);
    }
  });

  it("has unique names (after folding), in the name class, of at most 30 characters, each with a note", () => {
    const folded = MATERIALS.map((m) => foldText(m.name));
    expect(new Set(folded).size).toBe(MATERIALS.length);
    for (const entry of MATERIALS) {
      expect(inNameClass(entry.name), entry.name).toBe(true);
      expect(entry.name.length).toBeLessThanOrEqual(30);
      expect(entry.note.length).toBeGreaterThan(0);
    }
  });

  it("leaves out Aluminium and Neodymium: Bindex reads the first as steel and draws nothing for a screw in the second", () => {
    expect(materialByName("Aluminium")).toBeUndefined();
    expect(materialByName("Neodymium")).toBeUndefined();
    expect(
      partDrawing({
        name: "Socket head cap screw",
        spec: "M3x8",
        material: "Aluminium",
      })?.material,
    ).toBe("steel");
    expect(
      partDrawing({
        name: "Socket head cap screw",
        spec: "M3x8",
        material: "Neodymium",
      }),
    ).toBeNull();
  });
});

describe("materialByName", () => {
  it("finds an entry by its exact name, after plain whitespace", () => {
    expect(materialByName("Stainless A2")?.finish).toBe("steel");
    expect(materialByName("  Stainless   A2 ")?.name).toBe("Stainless A2");
    expect(materialByName("Steel, zinc plated")?.name).toBe(
      "Steel, zinc plated",
    );
    expect(materialByName("Nylon")?.finish).toBeNull();
  });

  it("does not guess: another case or spelling is not on the list", () => {
    expect(materialByName("stainless a2")).toBeUndefined();
    expect(materialByName("Stainless")).toBeUndefined();
    expect(materialByName("Zinc plated steel")).toBeUndefined();
    expect(materialByName("")).toBeUndefined();
  });
});
