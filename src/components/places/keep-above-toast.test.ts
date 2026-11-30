import { describe, expect, it } from "vitest";
import { scrollToClearToast, TOAST_GAP } from "./keep-above-toast";

// A 390 x 844 phone: the toast is 52 px tall with its top at 704.
const toast = { top: 704, bottom: 756 };

describe("scrollToClearToast", () => {
  it("scrolls a field that is under the toast until it stands above it with the gap", () => {
    // Field 712 to 760: its bottom must reach 704 - 8 = 696.
    expect(scrollToClearToast({ top: 712, bottom: 760 }, toast)).toBe(64);
    // Half under it.
    expect(scrollToClearToast({ top: 660, bottom: 720 }, toast)).toBe(24);
  });

  it("scrolls a field that is closer to the toast than the gap", () => {
    expect(scrollToClearToast({ top: 630, bottom: 700 }, toast)).toBe(4);
    expect(
      scrollToClearToast({ top: 600, bottom: 704 - TOAST_GAP }, toast),
    ).toBe(0);
  });

  it("leaves a field that is clear of the toast, above it or below it, where it is", () => {
    expect(scrollToClearToast({ top: 500, bottom: 580 }, toast)).toBe(0);
    expect(scrollToClearToast({ top: 760, bottom: 830 }, toast)).toBe(0);
    expect(scrollToClearToast({ top: 900, bottom: 980 }, toast)).toBe(0);
  });

  it("does nothing while no toast is shown (a box with no height)", () => {
    expect(scrollToClearToast({ top: 712, bottom: 760 }, null)).toBe(0);
    expect(
      scrollToClearToast({ top: 712, bottom: 760 }, { top: 756, bottom: 756 }),
    ).toBe(0);
  });
});
