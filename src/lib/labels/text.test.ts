import { describe, expect, it } from "vitest";
import {
  asciiFold,
  charLength,
  foldLabelLine,
  tidy,
  truncateText,
  upperCase,
  wrapLines,
  wrapTwoLines,
} from "./text";

describe("asciiFold", () => {
  it.each([
    ["M3×5×4", "M3x5x4"],
    ["90°", "90deg"],
    ["Ø6", "dia6"],
    ["ø6", "dia6"],
    ["⌀6", "dia6"],
    ["10 µF", "10 uF"],
    ["10 μF", "10 uF"],
    ["‘a’", "'a'"],
    ["“a”", '"a"'],
    ["café", "cafe"],
    ["Ä Ö Ü", "A O U"],
    ["½", "1/2"],
    ["M3 – 5", "M3 - 5"],
    ["a b", "a b"],
  ])("folds %j to %j", (input, expected) => {
    expect(asciiFold(input)).toBe(expected);
  });

  it("drops anything else that is not ASCII", () => {
    expect(asciiFold("a✓b")).toBe("ab");
    expect(asciiFold("日本")).toBe("");
    expect(asciiFold("a·b")).toBe("ab");
  });

  it("leaves ASCII exactly as it is", () => {
    const ascii = "M3X5X4 /:.-+%$*";
    expect(asciiFold(ascii)).toBe(ascii);
  });
});

describe("upperCase", () => {
  it("upper-cases but keeps the micro sign", () => {
    expect(upperCase("Heat-set µ insert")).toBe("HEAT-SET µ INSERT");
    expect(asciiFold(upperCase("10 µf"))).toBe(
      "10 uF".toLowerCase().replace("f", "F"),
    );
  });
});

describe("tidy, charLength and truncateText", () => {
  it("collapses whitespace", () => {
    expect(tidy("  a \n b\t c  ")).toBe("a b c");
  });

  it("counts code points", () => {
    expect(charLength("a😀b")).toBe(3);
  });

  it("keeps text at the limit and cuts one over", () => {
    expect(truncateText("ABCDEFG", 7)).toEqual({
      text: "ABCDEFG",
      truncated: false,
    });
    expect(truncateText("ABCDEFGH", 7)).toEqual({
      text: "ABCDE..",
      truncated: true,
    });
  });

  it("drops a space before the dots and never splits a surrogate pair", () => {
    expect(truncateText("ABC DEFGH", 6).text).toBe("ABC..");
    expect(truncateText("😀😀😀😀", 3).text).toBe("😀..");
  });

  it("handles tiny limits", () => {
    expect(truncateText("ABCD", 2)).toEqual({ text: "..", truncated: true });
    expect(truncateText("ABCD", 0)).toEqual({ text: "", truncated: true });
  });
});

describe("wrapTwoLines", () => {
  it("keeps a name that fits on one line", () => {
    expect(wrapTwoLines("HEX KEY", 11)).toEqual(["HEX KEY", ""]);
    expect(wrapTwoLines("ABCDEFGHIJK", 11)).toEqual(["ABCDEFGHIJK", ""]);
  });

  it("breaks at the last word boundary that fits", () => {
    expect(wrapTwoLines("2.5 MM HEX DRIVER", 11)).toEqual([
      "2.5 MM HEX",
      "DRIVER",
    ]);
    expect(wrapTwoLines("LONG NOSE PLIERS", 11)).toEqual([
      "LONG NOSE",
      "PLIERS",
    ]);
  });

  it("puts a first word that is too long on its own", () => {
    expect(wrapTwoLines("EXTRAORDINARILY LONG", 11)).toEqual([
      "EXTRAORDINARILY",
      "LONG",
    ]);
  });

  it("leaves the rest on the second line even when it is long", () => {
    expect(wrapTwoLines("A BB CCCCCCCCCCCC DDDD", 11)).toEqual([
      "A BB",
      "CCCCCCCCCCCC DDDD",
    ]);
  });
});

describe("foldLabelLine", () => {
  it("upper-cases and folds to ASCII but keeps the multiplication sign as a lower-case x", () => {
    expect(foldLabelLine("M3×5×4")).toBe("M3x5x4");
    expect(foldLabelLine("Organiser 6×4")).toBe("ORGANISER 6x4");
    expect(foldLabelLine("rod Ø6 90°")).toBe("ROD DIA6 90DEG");
    expect(foldLabelLine("M3X5")).toBe("M3X5");
  });
});

describe("wrapLines", () => {
  it("fills each line with whole words, up to its own budget", () => {
    expect(wrapLines("DIGITAL CALIPERS 150 MM", [11, 11, 13])).toEqual([
      "DIGITAL",
      "CALIPERS",
      "150 MM",
    ]);
    expect(wrapLines("TORX T10 DRIVER LONG", [11, 11, 13])).toEqual([
      "TORX T10",
      "DRIVER LONG",
      "",
    ]);
  });

  it("pads with empty lines and keeps a short name on one", () => {
    expect(wrapLines("HAMMER", [11, 11, 13])).toEqual(["HAMMER", "", ""]);
  });

  it("puts what does not fit on the last line, for the fitter to truncate", () => {
    expect(
      wrapLines("A BB CCC DDDD EEEEE FFFFFF GGGGGGG HHHHHHHH", [3, 3, 13]),
    ).toEqual(["A", "BB", "CCC DDDD EEEEE FFFFFF GGGGGGG HHHHHHHH"]);
  });

  it("a word longer than its line stands alone", () => {
    expect(wrapLines("SUPERCALIFRAGILISTIC X", [11, 11, 13])[0]).toBe(
      "SUPERCALIFRAGILISTIC",
    );
  });
});
