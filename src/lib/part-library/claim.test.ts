import { describe, expect, it } from "vitest";
import { CLAIM_FORMAT, checkClaimShape, claimSchema } from "./claim";

/** The format's example: a made-up barcode (test/made-up-barcodes.test.ts allows its family). */
const EXAMPLE = {
  format: 1,
  key: "05012345678900",
  part: "hex-nut",
  size: "M3",
  material: "Stainless A2",
  count: 100,
};

describe("barcode claims (reserved)", () => {
  it("is format 1", () => {
    expect(CLAIM_FORMAT).toBe(1);
  });

  it("accepts the example", () => {
    expect(claimSchema.safeParse(EXAMPLE).success).toBe(true);
    expect(checkClaimShape(EXAMPLE)).toEqual({ ok: true });
  });

  it("refuses soldAs anywhere with its own words", () => {
    const words = { ok: false, text: "soldAs is not accepted yet." };
    expect(checkClaimShape({ ...EXAMPLE, soldAs: "pack of 100" })).toEqual(
      words,
    );
    expect(checkClaimShape({ ...EXAMPLE, size: { soldAs: 1 } })).toEqual(words);
    expect(checkClaimShape({ soldAs: [{ x: 1 }] })).toEqual(words);
    expect(checkClaimShape({ list: [{ soldAs: 1 }] })).toEqual(words);
  });

  it("is strict: another field is refused", () => {
    const refused = checkClaimShape({ ...EXAMPLE, price: 3 });
    expect(refused).toEqual({
      ok: false,
      text: 'This field is not part of a claim: "price".',
    });
  });

  it("checks each field's form", () => {
    const bad = (change: Record<string, unknown>) =>
      checkClaimShape({ ...EXAMPLE, ...change });
    expect(bad({ format: 2 }).ok).toBe(false);
    expect(bad({ key: "5012345678900" }).ok).toBe(false); // 13 digits: a key has 14
    expect(bad({ key: "0501234567890x" }).ok).toBe(false);
    expect(bad({ part: "Hex-nut" }).ok).toBe(false);
    expect(bad({ part: "ab" }).ok).toBe(false);
    expect(bad({ part: "a".repeat(41) }).ok).toBe(false);
    expect(bad({ size: "" }).ok).toBe(false);
    expect(bad({ size: "x".repeat(25) }).ok).toBe(false);
    expect(bad({ material: "" }).ok).toBe(false);
    expect(bad({ count: 0 }).ok).toBe(false);
    expect(bad({ count: 100_001 }).ok).toBe(false);
    expect(bad({ count: 1.5 }).ok).toBe(false);
    expect(bad({ count: "100" }).ok).toBe(false);
  });

  it("refuses anything that is not an object, with a sentence", () => {
    for (const value of [null, undefined, 3, "x", [], [EXAMPLE]]) {
      const result = checkClaimShape(value);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.text).toMatch(/\.$/);
    }
  });

  it("says which field is wrong", () => {
    const result = checkClaimShape({ ...EXAMPLE, count: 0 });
    expect(result).toEqual({ ok: false, text: "Count: at least 1." });
  });
});
