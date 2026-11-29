import { describe, expect, it } from "vitest";
import { stripNoise } from "./noise";

/** Trimmed, with runs of spaces collapsed, for comparing. */
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

describe("stripNoise", () => {
  it("takes out the shop code and the pack count", () => {
    expect(flat(stripNoise("M3 x 12 BHCS Machine Screw (10PCS) - AA175"))).toBe(
      "M3 x 12 BHCS Machine Screw",
    );
    expect(flat(stripNoise("Hex Nut Pack of 100"))).toBe("Hex Nut");
    expect(flat(stripNoise("WAGO 222-412 Lever-nuts 50 PK"))).toBe(
      "WAGO 222-412 Lever-nuts",
    );
    expect(flat(stripNoise("Hex Nut x100"))).toBe("Hex Nut");
    expect(flat(stripNoise("LEVER-NUTS 3 conductor Box of 50 pieces"))).toBe(
      "LEVER-NUTS 3 conductor",
    );
    for (const same of [
      "Socket Head Cap Screw DIN 912",
      "Hex Nut",
      "Wago 221-413 x10",
      "Hex nut M3 x12",
    ]) {
      expect(flat(stripNoise(same))).toBe(same);
    }
  });

  it("keeps a standard that looks like a shop code", () => {
    expect(stripNoise("Hex Nut (DIN985)")).toContain("DIN985");
    expect(stripNoise("Hex Nut - DIN6923")).toContain("DIN6923");
    expect(stripNoise("Flat Washer (DIN9021)")).toContain("DIN9021");
    expect(stripNoise("Socket cap screw - DIN7984")).toContain("DIN7984");
    expect(stripNoise("Hex Nut (ISO4035)")).toContain("ISO4035");
  });

  it("takes the other pack forms out and leaves sizes alone", () => {
    expect(flat(stripNoise("Hex Nut (Pack of 20)"))).toBe("Hex Nut");
    expect(flat(stripNoise("Flat Washer 50 pcs"))).toBe("Flat Washer");
    expect(flat(stripNoise("Flat Washer 4-Pack"))).toBe("Flat Washer");
    expect(flat(stripNoise("M3x12 BHCS Machine Screw (20PCS) - AA059"))).toBe(
      "M3x12 BHCS Machine Screw",
    );
    expect(flat(stripNoise("Screw M3 x 12 mm"))).toBe("Screw M3 x 12 mm");
  });

  it("never throws, and is quick on long text", () => {
    expect(stripNoise("")).toBe("");
    const long = `${"x ".repeat(5000)}(10PCS) - AA175`;
    const start = Date.now();
    expect(typeof stripNoise(long)).toBe("string");
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
