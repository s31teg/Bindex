import { describe, expect, it } from "vitest";
import { barcodeKey, isGtin } from "@/lib/barcode";
import {
  createBarcodeMaker,
  gtinCheckDigit,
  RESERVED_BARCODES,
} from "./helpers/barcodes";

/**
 * The end-to-end specs (through e2e/support/data.ts) make every barcode they remember for the test that
 * remembers it (section 21, L5 of the Put away contract): a valid EAN-13 or
 * UPC-A with a correct check digit, never one another test has. Bindex's own
 * rule is the judge: a number the helper makes must read as a retail number.
 */
const { ean13, upcA } = createBarcodeMaker();

describe("the end-to-end barcode helper", () => {
  it("computes the GS1 check digit (the contract's own examples)", () => {
    expect(gtinCheckDigit("501234567890")).toBe("0");
    expect(gtinCheckDigit("01234567890")).toBe("5");
    expect(gtinCheckDigit("501234567891")).toBe("7");
  });

  it("makes EAN-13 numbers Bindex reads as retail numbers, and no two alike", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i += 1) {
      const text = ean13();
      expect(text).toMatch(/^[2-9]\d{12}$/);
      expect(isGtin(text)).toBe(true);
      const key = barcodeKey(text);
      expect(key.ok && key.gtin).toBe(true);
      expect(seen.has(text)).toBe(false);
      seen.add(text);
    }
  });

  it("makes UPC-A numbers whose 13-digit form is the same barcode", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i += 1) {
      const text = upcA();
      expect(text).toMatch(/^[1-9]\d{11}$/);
      expect(isGtin(text)).toBe(true);
      const thirteen = `0${text}`;
      const a = barcodeKey(text);
      const b = barcodeKey(thirteen);
      expect(a.ok && b.ok && a.key === b.key).toBe(true);
      expect(seen.has(text)).toBe(false);
      seen.add(text);
    }
  });

  it("never makes the numbers the contract keeps for unit tests, the manual and the camera clip", () => {
    const fixed = new Set(RESERVED_BARCODES);
    // Pinned to the contract's list, so the helper cannot quietly drop one.
    expect([...fixed].sort()).toEqual(
      [
        "0012345678905",
        "012345678905",
        "5012345678900",
        "5012345678917",
        "5012345678924",
      ].sort(),
    );
    for (let i = 0; i < 300; i += 1) {
      expect(fixed.has(ean13())).toBe(false);
      expect(fixed.has(upcA())).toBe(false);
    }
  });
});
