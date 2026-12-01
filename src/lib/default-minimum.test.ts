import { describe, expect, it } from "vitest";
import {
  DEFAULT_MIN_QTY_ERROR,
  DEFAULT_MIN_QTY_HELP,
  DEFAULT_MIN_QTY_MAX,
  defaultMinimumLine,
  entryIs,
  type LowPreview,
  lowCountWith,
  minimumHelp,
  parseDefaultMinimum,
  previewSentence,
  SET_OWN_MINIMUM,
  savedSentence,
} from "./default-minimum";

const PREVIEW: LowPreview = {
  lowByOwnMinimum: 3,
  partsWithNoMinimum: [
    { quantity: 5, count: 1 },
    { quantity: 9, count: 2 },
    { quantity: 10, count: 1 },
    { quantity: 12, count: 1 },
  ],
};

describe("parseDefaultMinimum", () => {
  it.each([
    ["", null],
    [" ", null],
    ["1", 1],
    ["10", 10],
    [" 10 ", 10],
    ["1000000000", 1_000_000_000],
  ])("%j is valid", (text, value) => {
    expect(parseDefaultMinimum(text)).toEqual({ value });
  });

  it.each([
    "0",
    "-1",
    "1.5",
    "10 pcs",
    "1,000",
    "1000000001",
    "12345678901",
    "abc",
  ])("%j gives the error, word for word", (text) => {
    expect(parseDefaultMinimum(text)).toEqual({
      error:
        "Enter a whole number from 1 to 1,000,000,000, or leave the field empty.",
    });
  });

  it("states the bound it checks", () => {
    expect(DEFAULT_MIN_QTY_MAX).toBe(1_000_000_000);
    expect(DEFAULT_MIN_QTY_ERROR).toContain("1,000,000,000");
  });
});

describe("entryIs", () => {
  it("is true only for text that is a valid entry for exactly that value", () => {
    expect(entryIs("15", 15)).toBe(true);
    expect(entryIs(" 15 ", 15)).toBe(true);
    expect(entryIs("", null)).toBe(true);
    expect(entryIs("16", 15)).toBe(false);
    expect(entryIs("", 15)).toBe(false);
    expect(entryIs("15", null)).toBe(false);
    expect(entryIs("0", null)).toBe(false);
    expect(entryIs("1,000", 1000)).toBe(false);
  });
});

describe("lowCountWith", () => {
  it.each([
    [null, 3],
    [4, 3],
    [5, 4],
    [9, 6],
    [10, 7],
    [1_000_000_000, 8],
  ])("a default of %s makes %s items low", (defaultMinQty, expected) => {
    expect(lowCountWith(PREVIEW, defaultMinQty)).toBe(expected);
  });
});

describe("previewSentence", () => {
  it("at rest, unset", () => {
    expect(previewSentence(PREVIEW, null, { value: null })).toBe(
      "3 items low now.",
    );
    expect(
      previewSentence({ lowByOwnMinimum: 1, partsWithNoMinimum: [] }, null, {
        value: null,
      }),
    ).toBe("1 item low now.");
    expect(
      previewSentence({ lowByOwnMinimum: 0, partsWithNoMinimum: [] }, null, {
        value: null,
      }),
    ).toBe("0 items low now.");
  });

  it("at rest, set", () => {
    expect(previewSentence(PREVIEW, 10, { value: 10 })).toBe(
      "7 items low now, 4 by the default.",
    );
  });

  it("a new number typed", () => {
    expect(previewSentence(PREVIEW, null, { value: 10 })).toBe(
      "With 10, 7 items would be low, against 3 now.",
    );
    expect(previewSentence(PREVIEW, null, { value: 5 })).toBe(
      "With 5, 4 items would be low, against 3 now.",
    );
    expect(
      previewSentence(
        { lowByOwnMinimum: 0, partsWithNoMinimum: [{ quantity: 1, count: 1 }] },
        null,
        { value: 3 },
      ),
    ).toBe("With 3, 1 item would be low, against 0 now.");
  });

  it("emptied while set", () => {
    expect(previewSentence(PREVIEW, 10, { value: null })).toBe(
      "With no default, 3 items would be low, against 7 now.",
    );
  });

  it("not valid", () => {
    expect(previewSentence(PREVIEW, 10, { error: DEFAULT_MIN_QTY_ERROR })).toBe(
      "",
    );
  });
});

describe("the words of the setting", () => {
  it("savedSentence", () => {
    expect(savedSentence(10)).toBe(
      "Saved. Parts with no minimum of their own are low at or below 10.",
    );
    expect(savedSentence(null)).toBe(
      "Saved. No default minimum: a part with no minimum of its own is never low.",
    );
  });

  it("minimumHelp leaves the base alone without a default", () => {
    expect(minimumHelp("At or below this it shows as low.", null)).toBe(
      "At or below this it shows as low.",
    );
    expect(minimumHelp("At or below this it shows as low.", 10)).toBe(
      "At or below this it shows as low. Empty: the default, 10. 0: never low.",
    );
  });

  it("defaultMinimumLine, the help and the link text", () => {
    expect(defaultMinimumLine(10)).toBe(
      "Low at or below 10, the default minimum.",
    );
    expect(DEFAULT_MIN_QTY_HELP).toBe(
      "Applies to every part with no minimum of its own. A part's own minimum wins; set it to 0 to make that part never low. Tools are not affected. Empty: no default.",
    );
    expect(SET_OWN_MINIMUM).toBe("Set its own minimum");
  });
});
