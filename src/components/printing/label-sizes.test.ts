import { describe, expect, it } from "vitest";
import {
  browserHref,
  browserWords,
  mergeWarnings,
  printWords,
  sizeButtonRole,
} from "./label-sizes";

describe("the words of the size buttons", () => {
  it("are the owner's: Print 35 × 15 mm and Print 50 × 40 mm", () => {
    expect(printWords("35x15")).toBe("Print 35 × 15 mm");
    expect(printWords("50x40")).toBe("Print 50 × 40 mm");
    expect(browserWords("35x15")).toBe("Print in browser, 35 × 15 mm");
    expect(browserWords("50x40")).toBe("Print in browser, 50 × 40 mm");
  });
});

describe("mergeWarnings", () => {
  it("shows a warning that is the same for both sizes once, without a prefix", () => {
    expect(mergeWarnings(["The QR is long."], ["The QR is long."])).toEqual([
      "The QR is long.",
    ]);
  });
  it("prefixes a warning that belongs to one size with that size", () => {
    expect(
      mergeWarnings(
        ["The QR is long."],
        ["The QR is long.", "Line 1 is too long and was shortened to …"],
      ),
    ).toEqual([
      "The QR is long.",
      "50 × 40 mm: Line 1 is too long and was shortened to …",
    ]);
    expect(mergeWarnings(["Line 2 was shortened."], [])).toEqual([
      "35 × 15 mm: Line 2 was shortened.",
    ]);
  });
  it("has nothing to say when neither does", () => {
    expect(mergeWarnings([], [])).toEqual([]);
  });
});

describe("browserHref", () => {
  it("with one size is the address it always was", () => {
    expect(browserHref("item", "7K2Q9X", 1, null)).toBe(
      "/labels/print?item=7K2Q9X&copies=1",
    );
  });
  it("with two sizes names the size", () => {
    expect(browserHref("place", "B01X7Q", 3, "50x40")).toBe(
      "/labels/print?place=B01X7Q&copies=3&size=50x40",
    );
    expect(browserHref("item", "7K2Q9X", 1, "35x15")).toBe(
      "/labels/print?item=7K2Q9X&copies=1&size=35x15",
    );
  });
});

describe("browserHref from", () => {
  it("names the page the block is drawn on, after the size", () => {
    expect(browserHref("item", "7K2Q9X", 1, null, "/places/B01X7Q")).toBe(
      "/labels/print?item=7K2Q9X&copies=1&from=%2Fplaces%2FB01X7Q",
    );
    expect(browserHref("item", "7K2Q9X", 2, "50x40", "/scan")).toBe(
      "/labels/print?item=7K2Q9X&copies=2&size=50x40&from=%2Fscan",
    );
  });
  it("is unchanged for no from, and for one the allow-list refuses", () => {
    expect(browserHref("item", "7K2Q9X", 1, null, null)).toBe(
      "/labels/print?item=7K2Q9X&copies=1",
    );
    expect(browserHref("item", "7K2Q9X", 1, null, "//evil.example.com")).toBe(
      "/labels/print?item=7K2Q9X&copies=1",
    );
  });
});

describe("sizeButtonRole", () => {
  it("makes the roll's size the primary, only on a screen that has a primary", () => {
    expect(sizeButtonRole("35x15", "35x15", true)).toBe("primary");
    expect(sizeButtonRole("50x40", "35x15", true)).toBe("secondary");
    expect(sizeButtonRole("50x40", "50x40", true)).toBe("primary");
    expect(sizeButtonRole("35x15", "50x40", true)).toBe("secondary");
    expect(sizeButtonRole("35x15", "35x15", false)).toBe("secondary");
  });
});
