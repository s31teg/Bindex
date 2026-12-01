import { describe, expect, it } from "vitest";
import {
  choosePhotoCode,
  MAX_PHOTO_CHOICES,
  type NamesState,
  nameLine,
  type PhotoOption,
} from "./photo-choice";
import type { CodeName } from "./types";

const LABEL_A = "HTTPS://BINDEX.EXAMPLE.COM/I/AAAAAA";
const LABEL_B = "HTTPS://BINDEX.EXAMPLE.COM/I/BBBBBB";
const EAN = "5012345678955";
const EAN_2 = "5012345678962";

describe("choosePhotoCode", () => {
  it("finds nothing in a photo with no code", () => {
    expect(choosePhotoCode([])).toEqual({ kind: "none" });
    expect(choosePhotoCode(["  "])).toEqual({ kind: "none" });
  });

  it("takes the one label", () => {
    expect(choosePhotoCode([LABEL_A])).toEqual({ kind: "one", value: LABEL_A });
  });

  it("counts the same label twice as one", () => {
    expect(choosePhotoCode([LABEL_A, LABEL_A.toLowerCase(), "aaaaaa"])).toEqual(
      {
        kind: "one",
        value: LABEL_A,
      },
    );
  });

  it("does not guess between different labels: it lists them", () => {
    const choice = choosePhotoCode([LABEL_A, LABEL_B]);
    expect(choice).toEqual({
      kind: "several",
      options: [
        { key: "AAAAAA", value: LABEL_A, label: "AAAAAA" },
        { key: "BBBBBB", value: LABEL_B, label: "BBBBBB" },
      ],
      more: 0,
    });
  });

  it("puts a label before a product barcode", () => {
    expect(choosePhotoCode([EAN, LABEL_A])).toEqual({
      kind: "one",
      value: LABEL_A,
    });
    const choice = choosePhotoCode([EAN, LABEL_A, LABEL_B]);
    expect(
      choice.kind === "several" && choice.options.map((o) => o.key),
    ).toEqual(["AAAAAA", "BBBBBB"]);
  });

  it("takes a lone barcode, and lists several", () => {
    expect(choosePhotoCode([EAN])).toEqual({ kind: "one", value: EAN });
    const choice = choosePhotoCode([EAN, EAN_2]);
    expect(choice.kind).toBe("several");
    if (choice.kind === "several") {
      expect(choice.options.map((o) => o.label)).toEqual([null, null]);
    }
  });

  it("lists at most eight and says how many more there are", () => {
    const labels = Array.from(
      { length: 11 },
      (_, index) =>
        `https://bindex.example.com/I/AAAA${(index + 10).toString(32).toUpperCase().padStart(2, "0")}`,
    );
    const choice = choosePhotoCode(labels);
    expect(choice.kind).toBe("several");
    if (choice.kind === "several") {
      expect(choice.options).toHaveLength(MAX_PHOTO_CHOICES);
      expect(choice.more).toBe(3);
    }
  });
});

describe("nameLine: what a row of the Which label? sheet says", () => {
  const option = (value: string): PhotoOption => ({
    key: value,
    value,
    label: null,
  });
  const names = (...entries: CodeName[]): NamesState => ({
    names: Object.fromEntries(entries.map((entry) => [entry.text, entry])),
    named: true,
    failed: false,
  });

  it("says it is looking until the lookup answers", () => {
    expect(
      nameLine(option(EAN), { names: {}, named: false, failed: false }),
    ).toBe("Looking it up");
  });

  it("gives the name of what carries the code", () => {
    expect(
      nameLine(
        option(EAN),
        names({ text: EAN, name: "Flush cutters", kind: "item", matches: 1 }),
      ),
    ).toBe("Flush cutters");
  });

  it('says "Not in this inventory" only when the lookup answered and nothing carries the code', () => {
    expect(
      nameLine(
        option(EAN),
        names({ text: EAN, name: null, kind: null, matches: 0 }),
      ),
    ).toBe("Not in this inventory");
  });

  it("says the name is not available when the lookup failed, for every row", () => {
    const failed: NamesState = { names: {}, named: true, failed: true };
    expect(nameLine(option(EAN), failed)).toBe("Name not available");
    expect(nameLine(option(EAN_2), failed)).toBe("Name not available");
  });

  it("says the name is not available for a code the answer left out", () => {
    expect(
      nameLine(
        option(EAN),
        names({ text: EAN_2, name: null, kind: null, matches: 0 }),
      ),
    ).toBe("Name not available");
  });

  it("says how many parts match a barcode that several parts carry", () => {
    expect(
      nameLine(
        option(EAN),
        names({ text: EAN, name: null, kind: "matches", matches: 3 }),
      ),
    ).toBe("3 parts match");
  });
});
