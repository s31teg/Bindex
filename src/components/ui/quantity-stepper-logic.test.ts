import { describe, expect, it } from "vitest";
import {
  canMove,
  clampQuantity,
  keyDelta,
  PAGE_STEPS,
  readDraft,
} from "./quantity-stepper-logic";

describe("clampQuantity", () => {
  it("keeps whole numbers from 0 to max", () => {
    expect(clampQuantity(5, 10)).toBe(5);
    expect(clampQuantity(-1, 10)).toBe(0);
    expect(clampQuantity(11, 10)).toBe(10);
    expect(clampQuantity(4.9, 10)).toBe(4);
    expect(clampQuantity(Number.NaN, 10)).toBe(0);
    expect(clampQuantity(Number.POSITIVE_INFINITY, 10)).toBe(0);
  });
});

describe("keyDelta", () => {
  it("maps the spin keys to signed steps", () => {
    expect(keyDelta("ArrowUp", 1)).toBe(1);
    expect(keyDelta("ArrowDown", 1)).toBe(-1);
    expect(keyDelta("ArrowUp", 5)).toBe(5);
    expect(keyDelta("PageUp", 2)).toBe(2 * PAGE_STEPS);
    expect(keyDelta("PageDown", 2)).toBe(-2 * PAGE_STEPS);
  });

  it("leaves every other key, including Home, End and digits, to the input", () => {
    for (const key of ["Home", "End", "ArrowLeft", "ArrowRight", "5", "Tab"]) {
      expect(keyDelta(key, 1)).toBeNull();
    }
  });
});

describe("readDraft", () => {
  it("strips non-digits and clamps the reported value", () => {
    expect(readDraft("12a", 100)).toEqual({ draft: "12", value: 12 });
    expect(readDraft("999", 100)).toEqual({ draft: "999", value: 100 });
  });

  it("keeps an empty field empty and reports no value", () => {
    expect(readDraft("", 100)).toEqual({ draft: "", value: null });
    expect(readDraft("-", 100)).toEqual({ draft: "", value: null });
  });
});

describe("readDraft with keepOver (a screen that must not act on a clamped number)", () => {
  it("keeps a number above max as typed, reports no value and says it is over", () => {
    expect(readDraft("5012345678917", 100_000, true)).toEqual({
      draft: "5012345678917",
      value: null,
      over: true,
    });
    expect(readDraft("100001", 100_000, true).over).toBe(true);
    // A number with more digits than a double holds is over too.
    expect(readDraft("9".repeat(400), 100_000, true).over).toBe(true);
  });

  it("is as before for a number in range, and for the max itself", () => {
    expect(readDraft("100000", 100_000, true)).toEqual({
      draft: "100000",
      value: 100_000,
    });
    expect(readDraft("12a", 100, true)).toEqual({ draft: "12", value: 12 });
    expect(readDraft("", 100, true)).toEqual({ draft: "", value: null });
  });

  it("still clamps without it: the reader's 13 digits become the largest amount", () => {
    expect(readDraft("5012345678917", 100_000)).toEqual({
      draft: "5012345678917",
      value: 100_000,
    });
  });
});

describe("canMove", () => {
  it("refuses to go below 0 or above max", () => {
    expect(canMove(0, -1, 9)).toBe(false);
    expect(canMove(1, -1, 9)).toBe(true);
    expect(canMove(9, 1, 9)).toBe(false);
    expect(canMove(8, 1, 9)).toBe(true);
  });
});
