import { describe, expect, it } from "vitest";
import {
  cleanLooseLine,
  formatLooseDate,
  LOOSE_LINE_MAX,
  LOOSE_LINES_MAX,
  LOOSE_NAME_MAX,
  LOOSE_SUGGESTIONS_MAX,
  looksCopied,
  looseKey,
  looseSummary,
  markFound,
  splitTypedLines,
  stripCount,
} from "./loose";

describe("limits", () => {
  it("are the contract's", () => {
    expect([
      LOOSE_LINE_MAX,
      LOOSE_LINES_MAX,
      LOOSE_SUGGESTIONS_MAX,
      LOOSE_NAME_MAX,
    ]).toEqual([80, 50, 25, 60]);
  });
});

describe("cleanLooseLine", () => {
  it("turns control, zero-width and bidirectional characters into spaces", () => {
    expect(cleanLooseLine("Power\u0000bank")).toBe("Power bank");
    expect(cleanLooseLine("USB​sticks")).toBe("USB sticks");
    expect(cleanLooseLine("SD‮cards")).toBe("SD cards");
    expect(cleanLooseLine("Card\u0085reader")).toBe("Card reader");
    expect(cleanLooseLine("a﻿b")).toBe("a b");
  });

  it("removes format characters the older set missed", () => {
    // U+061C Arabic letter mark, U+00AD soft hyphen, U+2060 word joiner.
    expect(cleanLooseLine("Hand\u061Ccream")).toBe("Hand cream");
    expect(cleanLooseLine("SD\u00ADcard")).toBe("SD card");
    expect(cleanLooseLine("Ca\u2060ble ties")).toBe("Ca ble ties");
    expect(cleanLooseLine("a\u2064b")).toBe("a b");
  });

  it("collapses runs of white space and trims", () => {
    expect(cleanLooseLine("  Power \t  bank\n ")).toBe("Power bank");
    expect(cleanLooseLine("​​")).toBe("");
  });

  it("leaves ordinary text, accents and symbols alone", () => {
    expect(cleanLooseLine("Ø6 drill, Ärmel")).toBe("Ø6 drill, Ärmel");
  });
});

describe("looseKey", () => {
  it("compares ignoring case, spacing and hidden characters", () => {
    expect(looseKey("  Power   BANK ")).toBe("power bank");
    expect(looseKey("Power​bank")).toBe("power bank");
  });

  it("folds compatibility forms (NFKC) before lower-casing", () => {
    expect(looseKey("ＵＳＢ sticks")).toBe("usb sticks");
    expect(looseKey("Ⅻ")).toBe("xii");
  });

  it("lower-cases non-ASCII letters, which SQL lower() may not", () => {
    expect(looseKey("ØL")).toBe("øl");
  });
});

describe("splitTypedLines", () => {
  it("splits on commas and new lines", () => {
    expect(
      splitTypedLines("Power bank, USB sticks, SD cards, Card reader"),
    ).toEqual(["Power bank", "USB sticks", "SD cards", "Card reader"]);
    expect(splitTypedLines("Wallet\nHand cream\r\nLighter")).toEqual([
      "Wallet",
      "Hand cream",
      "Lighter",
    ]);
  });

  it("cleans each part and drops empties", () => {
    expect(splitTypedLines(" ,, a  b ,\n\n , ​ ,c")).toEqual(["a b", "c"]);
    expect(splitTypedLines("")).toEqual([]);
  });

  it("keeps duplicates: the service decides those", () => {
    expect(splitTypedLines("a, A")).toEqual(["a", "A"]);
  });
});

describe("stripCount", () => {
  it("reads a trailing count", () => {
    expect(stripCount("USB sticks ×6")).toEqual({
      name: "USB sticks",
      count: 6,
    });
    expect(stripCount("USB sticks x6")).toEqual({
      name: "USB sticks",
      count: 6,
    });
    expect(stripCount("USB sticks X6")).toEqual({
      name: "USB sticks",
      count: 6,
    });
    expect(stripCount("USB sticks x 6")).toEqual({
      name: "USB sticks",
      count: 6,
    });
    expect(stripCount("Cable ties × 12")).toEqual({
      name: "Cable ties",
      count: 12,
    });
  });

  it("accepts 1 to 999 only", () => {
    expect(stripCount("Bits x999").count).toBe(999);
    expect(stripCount("Bits x1").count).toBe(1);
    expect(stripCount("Bits x0")).toEqual({ name: "Bits x0", count: null });
    expect(stripCount("Bits x1000")).toEqual({
      name: "Bits x1000",
      count: null,
    });
  });

  it("gives no count after a part that ends in a digit, or without the gap", () => {
    expect(stripCount("Screws M3 x 8")).toEqual({
      name: "Screws M3 x 8",
      count: null,
    });
    expect(stripCount("M3x8")).toEqual({ name: "M3x8", count: null });
    expect(stripCount("3D pen")).toEqual({ name: "3D pen", count: null });
    expect(stripCount("Power bank")).toEqual({
      name: "Power bank",
      count: null,
    });
    expect(stripCount("x6")).toEqual({ name: "x6", count: null });
  });
});

describe("looksCopied", () => {
  it("is true for text that looks copied from a photo", () => {
    for (const name of [
      "0000 1111 2222 3333",
      "1234-5678",
      "12/34/56",
      "1.2.3.4",
      "a@b.example",
      "www.example.com",
      "bindex.example.com",
      "Shop.co.uk",
      "https://x",
      // Digits of other scripts count: full-width and Arabic-Indic.
      "Card \uff10\uff11\uff12\uff13 \uff14\uff15\uff16\uff17 \uff18\uff19\uff10\uff11",
      "Card \u0660\u0661\u0662\u0663 \u0664\u0665\u0666\u0667",
      "Card \u0660\u0661\u0662 \u0663",
      // Compatibility forms are folded first: a full-width "@" and "www.".
      "a\uff20b",
      "one two three four five six seven",
    ]) {
      expect(looksCopied(name), name).toBe(true);
    }
  });

  it("is false for plain names", () => {
    for (const name of [
      "AA batteries",
      "M3 screws",
      "USB-C cable",
      "3D pen",
      "SD card",
      "Power bank",
      "Hand cream",
      "one two three four five six",
      "Ø6 drill",
      "Pen 123",
    ]) {
      expect(looksCopied(name), name).toBe(false);
    }
  });
});

describe("markFound", () => {
  const lines = ["Power bank", "Bank cards", "USB sticks", "Power drill"];

  it("marks a line holding every word, as the start of a word", () => {
    expect(markFound(lines, "power bank")).toEqual([true, false, false, false]);
    expect(markFound(lines, "power b")).toEqual([true, false, false, false]);
    expect(markFound(lines, "bank")).toEqual([true, true, false, false]);
  });

  it("ignores case and lets a plural word find its singular", () => {
    expect(markFound(lines, "USB STICK")).toEqual([false, false, true, false]);
    expect(markFound(lines, "power banks")).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(markFound(["Bank card"], "cards")).toEqual([true]);
  });

  it("finds a query written without its spaces", () => {
    expect(markFound(lines, "powerbank")).toEqual([true, false, false, false]);
  });

  it("marks nothing for a query with no words, and not across lines", () => {
    expect(markFound(lines, "  ")).toEqual([false, false, false, false]);
    expect(markFound(["Power drill", "Bank cards"], "power bank")).toEqual([
      false,
      false,
    ]);
  });
});

describe("looseSummary", () => {
  const lines = [
    "Power bank",
    "USB sticks",
    "SD cards",
    "Card reader",
    "Wallet",
  ];
  it("names the first few and counts the rest", () => {
    expect(looseSummary(lines, 3)).toBe(
      "Power bank, USB sticks, SD cards and 2 more",
    );
  });
  it("has no 'and n more' when all are shown", () => {
    expect(looseSummary(lines.slice(0, 3), 3)).toBe(
      "Power bank, USB sticks, SD cards",
    );
    expect(looseSummary(["Wallet"], 3)).toBe("Wallet");
    expect(looseSummary([], 3)).toBe("");
  });
});

describe("formatLooseDate", () => {
  it("writes day, short month and year the British way", () => {
    expect(formatLooseDate(new Date("2026-11-03T10:12:00Z"))).toBe(
      "3 Nov 2026",
    );
    expect(formatLooseDate("2026-11-03T10:12:00.000Z")).toBe("3 Nov 2026");
  });

  it("takes the month from the app's one table, so September is Sep on every machine", () => {
    expect(formatLooseDate(new Date(2026, 8, 3, 12, 0))).toBe("3 Sep 2026");
    expect(formatLooseDate(new Date(2026, 0, 31, 12, 0))).toBe("31 Jan 2026");
    expect(formatLooseDate(new Date(2026, 11, 1, 12, 0))).toBe("1 Dec 2026");
  });
});
