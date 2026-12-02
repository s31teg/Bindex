import { describe, expect, it } from "vitest";
import {
  codePointLabel,
  firstOutsideClass,
  hasHiddenCharacter,
  inNameClass,
  inSourcesClass,
  normaliseLine,
  normaliseLines,
  sentenceCase,
  shownCharacter,
} from "./text";

const NAME_EXTRAS = " .,()/×-";
const SOURCES_EXTRAS = `${NAME_EXTRAS}:;'"!?%+=*&\n`;
const LETTERS_AND_DIGITS =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const ACCENTED =
  "àáâäãåçèéêëìíîïñòóôöõøùúûüýÿæœßÀÁÂÄÃÅÇÈÉÊËÌÍÎÏÑÒÓÔÖÕØÙÚÛÜÝŸÆŒ";

describe("the name class", () => {
  it("takes letters, digits, the accented letters, a space and - . , ( ) / ×", () => {
    for (const text of [
      "Socket head cap screw",
      "M3×12",
      "Nylon-insert lock nut (DIN 985)",
      "Écrou à ailettes, 3/4. Cœur ß",
      LETTERS_AND_DIGITS + ACCENTED + NAME_EXTRAS,
      "",
    ]) {
      expect(inNameClass(text), text).toBe(true);
    }
  });

  it("refuses every other character of the ASCII range, one by one", () => {
    const refused: string[] = [];
    for (let code = 0; code < 128; code += 1) {
      const character = String.fromCharCode(code);
      const expected =
        LETTERS_AND_DIGITS.includes(character) ||
        NAME_EXTRAS.includes(character);
      if (inNameClass(character) !== expected) refused.push(`U+${code}`);
    }
    expect(refused).toEqual([]);
  });

  it("refuses the characters the format names", () => {
    for (const bad of [
      "<b>",
      "a[1]",
      "{x}",
      "`x`",
      "a@b",
      "#1",
      "a|b",
      "a\\b",
      "~",
      "^",
      "$5",
      "a\nb",
      "a:b",
      "a;b",
      "it's",
      'say "x"',
      "x!",
      "x?",
      "5%",
      "a+b",
      "a=b",
      "a*b",
      "a&b",
      "mm²",
      "Foo™",
      "Foo®",
      "a\tb",
      "\u00A0",
      "Ｍ３",
      "a\u200Bb",
    ]) {
      expect(inNameClass(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("the sources class", () => {
  it("is the name class plus : ; ' \" ! ? % + = * & and the new line", () => {
    for (let code = 0; code < 128; code += 1) {
      const character = String.fromCharCode(code);
      const expected =
        LETTERS_AND_DIGITS.includes(character) ||
        SOURCES_EXTRAS.includes(character);
      expect(inSourcesClass(character), `U+${code}`).toBe(expected);
    }
    expect(inSourcesClass("Lengths: 8; 12 (read from packets).\nI wish.")).toBe(
      true,
    );
    expect(inSourcesClass(ACCENTED + SOURCES_EXTRAS)).toBe(true);
  });

  it("refuses angle brackets, backticks, @, #, |, a backslash, ~, ^, $, brackets and braces", () => {
    for (const bad of [
      "<",
      ">",
      "`",
      "@",
      "#",
      "|",
      "\\",
      "~",
      "^",
      "$",
      "[",
      "]",
      "{",
      "}",
    ]) {
      expect(inSourcesClass(`x${bad}y`), bad).toBe(false);
    }
  });

  it("refuses a character beyond the Latin-1 letters, an emoji, and any invisible character", () => {
    for (const bad of [
      "Ł",
      "þ",
      "\u{1f600}",
      "\u200B",
      "\u202E",
      "\uFEFF",
      "\u00AD",
    ]) {
      expect(inSourcesClass(`x${bad}y`), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("hasHiddenCharacter (the twin of library_plain_text_ok)", () => {
  it("finds the first control, invisible or direction-changing character", () => {
    expect(hasHiddenCharacter("plain text, with a\nnew line")).toBeNull();
    expect(hasHiddenCharacter("any printable: <b> @ # \u{1f600} é")).toBeNull();
    expect(hasHiddenCharacter("a\u200Bb")).toBe("U+200B");
    expect(hasHiddenCharacter("a\u202Eb")).toBe("U+202E");
    expect(hasHiddenCharacter("a\u2066b")).toBe("U+2066");
    expect(hasHiddenCharacter("a\u061Cb")).toBe("U+061C");
    expect(hasHiddenCharacter("a\u00ADb")).toBe("U+00AD");
    expect(hasHiddenCharacter("a\uFEFFb")).toBe("U+FEFF");
    expect(hasHiddenCharacter("a\u0007b")).toBe("U+0007");
    expect(hasHiddenCharacter("a\tb")).toBe("U+0009");
    expect(hasHiddenCharacter("a\rb")).toBe("U+000D");
    expect(hasHiddenCharacter("a\u007fb")).toBe("U+007F");
    expect(hasHiddenCharacter("a\u0085b")).toBe("U+0085");
    expect(hasHiddenCharacter("a\u200Bb\u202Ec")).toBe("U+200B");
  });

  it("takes the new line and nothing else below U+0020", () => {
    for (let code = 0; code < 0x20; code += 1) {
      const found = hasHiddenCharacter(String.fromCharCode(code));
      expect(found === null, `U+${code}`).toBe(code === 10);
    }
  });

  it("leaves no hidden character inside either class (a character the library hides is never saved)", () => {
    for (let code = 0; code <= 0xffff; code += 1) {
      const character = String.fromCharCode(code);
      if (hasHiddenCharacter(character) !== null) {
        expect(inSourcesClass(character), `U+${code.toString(16)}`).toBe(false);
      }
    }
  });
});

describe("firstOutsideClass, shownCharacter and codePointLabel", () => {
  it("names the first character outside the class, as shownCharacter writes it", () => {
    expect(firstOutsideClass("abc", "name")).toBeNull();
    expect(firstOutsideClass("a@b#", "name")).toBe('"@" (U+0040)');
    expect(firstOutsideClass("a:b", "name")).toBe('":" (U+003A)');
    expect(firstOutsideClass("a:b", "sources")).toBeNull();
    expect(firstOutsideClass("a\u200bb", "sources")).toBe("U+200B");
    expect(firstOutsideClass("a\u{1f600}b", "sources")).toBe(
      '"\u{1f600}" (U+1F600)',
    );
  });

  it("shows what a person can see as itself and its code, and the rest by its code alone", () => {
    const seen: [string, string][] = [
      ["@", '"@" (U+0040)'],
      ["!", '"!" (U+0021)'],
      ["~", '"~" (U+007E)'],
      ['"', '""" (U+0022)'],
      ["\u00e9", '"\u00e9" (U+00E9)'],
      ["\u20ac", '"\u20ac" (U+20AC)'],
      ["\u00bd", '"\u00bd" (U+00BD)'],
      ["\u2014", '"\u2014" (U+2014)'],
      ["\u4e2d", '"\u4e2d" (U+4E2D)'],
      ["\u{1f600}", '"\u{1f600}" (U+1F600)'],
    ];
    for (const [character, text] of seen) {
      expect(shownCharacter(character), text).toBe(text);
    }
    const codeOnly: [string, string][] = [
      ["\u0000", "U+0000"],
      ["\u0007", "U+0007"],
      ["\t", "U+0009"],
      ["\n", "U+000A"],
      ["\u007f", "U+007F"],
      ["\u0085", "U+0085"],
      ["\u00ad", "U+00AD"],
      ["\u200b", "U+200B"],
      ["\u200f", "U+200F"],
      ["\u202e", "U+202E"],
      ["\u2066", "U+2066"],
      ["\ufeff", "U+FEFF"],
      ["\u00a0", "U+00A0"],
      ["\u2028", "U+2028"],
      ["\u0301", "U+0301"],
      ["\ue000", "U+E000"],
      ["\u0378", "U+0378"],
    ];
    for (const [character, text] of codeOnly) {
      expect(shownCharacter(character), text).toBe(text);
    }
  });

  it("writes four digits at least, in capitals", () => {
    expect(codePointLabel("é")).toBe("U+00E9");
    expect(codePointLabel("@")).toBe("U+0040");
    expect(codePointLabel("\u{1f600}")).toBe("U+1F600");
  });
});

describe("normaliseLine and normaliseLines", () => {
  it("applies NFKC first, so compatibility forms become plain ones", () => {
    expect(normaliseLine("Ｍ３×１２")).toBe("M3×12");
    expect(normaliseLine("0.5 mm²")).toBe("0.5 mm2");
    expect(normaliseLine("Foo™")).toBe("FooTM");
    expect(normaliseLine("é")).toBe("é");
  });

  it("collapses whitespace, a no-break space and a tab included, and trims", () => {
    expect(normaliseLine("  Hex \t nut\u00A0 ")).toBe("Hex nut");
    expect(normaliseLine("a\nb")).toBe("a b");
    expect(normaliseLine("   ")).toBe("");
  });

  it("keeps the lines of a sources text, one empty line at most, none at the ends", () => {
    expect(normaliseLines("\n\n  one   two \r\n\r\n\r\n three\n\n")).toBe(
      "one two\n\nthree",
    );
    expect(normaliseLines("a\u2028b")).toBe("a\nb");
    expect(normaliseLines("Ｍ３")).toBe("M3");
    expect(normaliseLines(" \n ")).toBe("");
  });
});

describe("sentenceCase", () => {
  it.each([
    ["socket head cap screw", "Socket head cap screw"],
    ["Socket Head Cap Screw", "Socket head cap screw"],
    ["Nylon-Insert Lock Nut", "Nylon-insert lock nut"],
    ["Hex nut ISO 4032", "Hex nut ISO 4032"],
    ["cap screw DIN 912", "Cap screw DIN 912"],
    ["Self-tapping screw BT3", "Self-tapping screw BT3"],
    ["Stainless A2 hex nut", "Stainless A2 hex nut"],
    ["m3 hex nut", "M3 hex nut"],
    ["HEX NUT", "HEX NUT"],
    ["A hex NUT", "A hex NUT"],
    ["(thin) Hex Nut", "(Thin) hex nut"],
    ["école Nut", "École nut"],
  ])("%s -> %s", (typed, saved) => {
    expect(sentenceCase(typed)).toBe(saved);
  });

  it("changes nothing a second time", () => {
    for (const text of [
      "Socket head cap screw",
      "ISO 4762 nut",
      "(thin) Hex nut",
    ]) {
      expect(sentenceCase(sentenceCase(text))).toBe(sentenceCase(text));
    }
  });
});
