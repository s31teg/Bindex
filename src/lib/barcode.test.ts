import { describe, expect, it } from "vitest";
import {
  BARCODE_KEY_MAX,
  BARCODE_KEY_MIN,
  BARCODE_TEXT_MAX,
  type BarcodeRefusal,
  barcodeKey,
  barcodeRefusalText,
  barcodeTicks,
  ITEM_BARCODES_MAX,
  isGtin,
  photoBarcodeChoices,
} from "./barcode";

// Every number here is made up; each has a correct check digit only so that
// the examples agree. None stands for a real product.
const EAN13 = "5012345678900";
const EAN13_B = "5012345678917";
const UPCA = "012345678905";
const UPCA_CAMERA = "0012345678905";
const EAN8 = "12345670";
const GTIN14_ONE = "15012345678907";

function accepted(input: string) {
  const result = barcodeKey(input);
  if (!result.ok) throw new Error(`refused ${input}: ${result.reason}`);
  return result;
}

function refusal(input: string): BarcodeRefusal | null {
  const result = barcodeKey(input);
  return result.ok ? null : result.reason;
}

describe("limits", () => {
  it("are the contract's numbers", () => {
    expect(BARCODE_KEY_MIN).toBe(4);
    expect(BARCODE_KEY_MAX).toBe(64);
    expect(BARCODE_TEXT_MAX).toBe(200);
    expect(ITEM_BARCODES_MAX).toBe(20);
  });
});

describe("isGtin", () => {
  it("accepts 8, 12, 13 and 14 digits with a correct check digit", () => {
    expect(isGtin(EAN8)).toBe(true);
    expect(isGtin(UPCA)).toBe(true);
    expect(isGtin(EAN13)).toBe(true);
    expect(isGtin(GTIN14_ONE)).toBe(true);
  });

  it("refuses a wrong check digit, another length and non-digits", () => {
    expect(isGtin("5012345678901")).toBe(false);
    expect(isGtin("12345671")).toBe(false);
    expect(isGtin("501234567891")).toBe(false);
    expect(isGtin("123456")).toBe(false);
    expect(isGtin("50123456789001")).toBe(false);
    expect(isGtin("501234567890X")).toBe(false);
    expect(isGtin("")).toBe(false);
  });
});

describe("barcodeKey: retail numbers", () => {
  it("pads an EAN-13 to 14 digits", () => {
    expect(accepted(EAN13)).toEqual({
      ok: true,
      key: "05012345678900",
      gtin: true,
      text: EAN13,
    });
  });

  it("gives the printed UPC-A, the camera's 13 digits and a GTIN-14 with indicator 0 one key", () => {
    const keys = [UPCA, UPCA_CAMERA, "00012345678905"].map(
      (t) => accepted(t).key,
    );
    expect(new Set(keys)).toEqual(new Set(["00012345678905"]));
  });

  it("pads an EAN-8", () => {
    expect(accepted(EAN8).key).toBe("00000012345670");
    expect(accepted(EAN8).gtin).toBe(true);
  });

  it("keeps the key of a GTIN-14 with an indicator from 1 to 8", () => {
    expect(accepted(GTIN14_ONE).key).toBe(GTIN14_ONE);
    expect(accepted(GTIN14_ONE).key).not.toBe(accepted("5012345678907").key);
  });

  it("treats a number with a wrong check digit as a text key", () => {
    const result = accepted("5012345678901");
    expect(result.gtin).toBe(false);
    expect(result.key).toBe("5012345678901");
    expect(result.key).not.toBe(accepted(EAN13).key);
  });

  it("ignores spaces between digits and keeps the digits alone", () => {
    const result = accepted("5 012345 678900");
    expect(result.key).toBe("05012345678900");
    expect(result.text).toBe(EAN13);
  });

  it("normalises Unicode digits (NFKC) and trims", () => {
    expect(accepted(`  ${EAN13}  `).key).toBe("05012345678900");
    expect(accepted("５０１２３４５６７８９００").key).toBe("05012345678900");
  });
});

describe("barcodeKey: GS1 codes", () => {
  it("reads the GTIN after (01) and ignores the other elements", () => {
    const result = accepted("(01)05012345678900(10)AB12");
    expect(result.key).toBe("05012345678900");
    expect(result.gtin).toBe(true);
    expect(result.text).toBe("05012345678900");
  });

  it("reads the GTIN after a raw 01 and ignores the batch", () => {
    const a = accepted("0105012345678900" + "10AB12");
    const b = accepted("0105012345678900" + "10ZZ99");
    expect(a.key).toBe("05012345678900");
    expect(b.key).toBe(a.key);
    expect(a.text).toBe("05012345678900");
  });

  it("reads a raw GS1 code with a group separator character", () => {
    const result = accepted("010501234567890010AB12\u001d21XYZ");
    expect(result.key).toBe("05012345678900");
  });

  it("reads a GS1 Digital Link on any host", () => {
    const result = accepted(
      "https://id.example.com/01/05012345678900/10/AB12?17=261231",
    );
    expect(result.key).toBe("05012345678900");
    expect(result.gtin).toBe(true);
    expect(result.text).toBe("05012345678900");
  });

  it("does not take a GS1 code whose GTIN has a wrong check digit as a retail number", () => {
    const result = accepted("(01)05012345678901(10)AB12");
    expect(result.gtin).toBe(false);
    expect(result.key).toBe("(01)05012345678901(10)AB12");
  });

  it("drops a leading symbology identifier", () => {
    for (const id of ["]C1", "]d2", "]Q3", "]e0"]) {
      expect(accepted(`${id}${EAN13}`).key).toBe("05012345678900");
    }
    expect(accepted("]C10105012345678900" + "10AB12").key).toBe(
      "05012345678900",
    );
    expect(accepted("]C1BX-4417-M3").key).toBe("BX-4417-M3");
  });
});

describe("barcodeKey: other codes", () => {
  it("upper-cases and keeps hyphens", () => {
    const a = accepted("BX-4417-M3");
    const b = accepted("bx-4417-m3");
    expect(a.key).toBe("BX-4417-M3");
    expect(a.gtin).toBe(false);
    expect(b.key).toBe(a.key);
    expect(accepted("BX4417M3").key).not.toBe(a.key);
  });

  it("keeps the case of the text it stores", () => {
    expect(accepted("bx-4417-m3").text).toBe("bx-4417-m3");
  });

  it("keeps digits that are not a retail number as they are", () => {
    const result = accepted("1234567");
    expect(result).toEqual({
      ok: true,
      key: "1234567",
      gtin: false,
      text: "1234567",
    });
  });

  it("accepts the shortest and the longest key", () => {
    expect(accepted("AB-1").key).toBe("AB-1");
    expect(accepted(`${"A".repeat(63)}1`).key).toHaveLength(64);
  });
});

describe("barcodeKey: refusals", () => {
  it("refuses an empty text", () => {
    expect(refusal("")).toBe("empty");
    expect(refusal("   ")).toBe("empty");
    expect(refusal("]C1")).toBe("empty");
  });

  it("refuses a Bindex label link and any text that reads as a Bindex code", () => {
    expect(refusal("https://bindex.example.com/I/7K2Q9X")).toBe("label");
    expect(refusal("7K2Q9X")).toBe("label");
    expect(refusal("123456")).toBe("label");
    expect(refusal("B-AB012")).toBe("label");
    expect(refusal("7k2q9x")).toBe("label");
  });

  it("refuses a web address with no retail number", () => {
    expect(refusal("https://shop.example.com/product/55")).toBe("web");
    expect(refusal("www.example.com/p/1234")).toBe("web");
    expect(refusal("https://id.example.com/01/5012345678901/10/AB")).toBe(
      "web",
    );
  });

  it("refuses words", () => {
    expect(refusal("heat insert")).toBe("words");
    expect(refusal("screw")).toBe("words");
    expect(refusal("M3 screw")).toBe("words");
    expect(refusal("BX 44171")).toBe("words");
  });

  it("refuses a text that is too short or too long", () => {
    expect(refusal("A12")).toBe("short");
    expect(refusal(`${"A".repeat(64)}1`)).toBe("long");
    expect(refusal(`A${"1".repeat(200)}`)).toBe("long");
    expect(refusal(`A${"1".repeat(250)}`)).toBe("long");
  });

  it("refuses a text over 200 characters as too long before it looks at the words in it", () => {
    // Step 1 of the rule comes first: a long text with spaces is "long", not "words".
    expect(refusal("1 ".repeat(101))).toBe("long");
    expect(refusal("a1 ".repeat(70))).toBe("long");
    // Under the limit the same shape is words.
    expect(refusal("a1 ".repeat(60).trim())).toBe("words");
  });

  it("refuses characters outside printable ASCII", () => {
    expect(refusal("AB\u0001CD1234")).toBe("characters");
    expect(refusal("ABé1234")).toBe("characters");
    expect(refusal("ABß1234")).toBe("characters");
  });

  it("has a sentence for every reason", () => {
    expect(barcodeRefusalText("empty")).toBe("Type or scan the barcode.");
    expect(barcodeRefusalText("short")).toBe(
      "A barcode has at least 4 characters.",
    );
    expect(barcodeRefusalText("long")).toBe(
      "Bindex keeps barcodes of up to 64 characters.",
    );
    expect(barcodeRefusalText("label")).toBe(
      "That reads as a Bindex code, so a scan would take it for a label. Bindex cannot remember it as a barcode.",
    );
    expect(barcodeRefusalText("web")).toBe(
      "That is a web address, not a barcode.",
    );
    expect(barcodeRefusalText("words")).toBe(
      "That reads as words, not a barcode. Type the digits under the bars, or scan them.",
    );
    expect(barcodeRefusalText("characters")).toBe(
      "That has characters no barcode uses.",
    );
  });
});

describe("the text kept", () => {
  const cases = [
    EAN13,
    UPCA,
    UPCA_CAMERA,
    EAN8,
    GTIN14_ONE,
    "5 012345 678900",
    "5012345678901",
    "(01)05012345678900(10)AB12",
    `01${"05012345678900"}10AB12`,
    "https://id.example.com/01/05012345678900/10/AB12",
    "]C1BX-4417-M3",
    "bx-4417-m3",
    "BX4417M3",
    "1234567",
    "  AB-12  ",
  ];

  it("gives back the same key when the kept text is read again", () => {
    for (const input of cases) {
      const result = accepted(input);
      const again = accepted(result.text);
      expect(again.key, input).toBe(result.key);
      expect(again.gtin, input).toBe(result.gtin);
      expect(again.text, input).toBe(result.text);
    }
  });

  it("is the digits alone for a code of digits, the 14 digits inside a GS1 code, and the code itself otherwise", () => {
    expect(accepted("5 012345 678900").text).toBe(EAN13);
    expect(accepted("(01)05012345678900(10)AB12").text).toBe("05012345678900");
    expect(
      accepted("https://id.example.com/01/05012345678900/10/AB12").text,
    ).toBe("05012345678900");
    expect(accepted("bx-4417-m3").text).toBe("bx-4417-m3");
    expect(accepted("]C1BX-4417-M3").text).toBe("BX-4417-M3");
    expect(accepted("1 234 567").text).toBe("1234567");
  });
});

describe("photoBarcodeChoices", () => {
  it("ticks EAN-13, EAN-8 and UPC-A and leaves a Code 128 unticked", () => {
    const choices = photoBarcodeChoices([
      { format: "EAN13", text: EAN13 },
      { format: "EAN8", text: EAN8 },
      { format: "UPCA", text: UPCA_CAMERA },
      { format: "Code128", text: "BX-4417-M3" },
    ]);
    expect(choices.map((c) => [c.text, c.ticked, c.gtin])).toEqual([
      [EAN13, true, true],
      [EAN8, true, true],
      [UPCA_CAMERA, true, true],
      ["BX-4417-M3", false, false],
    ]);
  });

  it("drops a QR code with a web address and a Bindex label", () => {
    expect(
      photoBarcodeChoices([
        { format: "QRCode", text: "https://shop.example.com/p/55" },
        { format: "QRCode", text: "https://bindex.example.com/I/7K2Q9X" },
      ]),
    ).toEqual([]);
  });

  it("keeps one per key, in the order found", () => {
    const choices = photoBarcodeChoices([
      { format: "UPCA", text: UPCA_CAMERA },
      { format: "EAN13", text: EAN13 },
      { format: "UPCA", text: UPCA },
    ]);
    expect(choices.map((c) => c.key)).toEqual([
      "00012345678905",
      "05012345678900",
    ]);
  });
});

describe("barcodeTicks", () => {
  const decoded = [
    { format: "EAN13", text: EAN13 },
    { format: "Code128", text: "BX-4417-M3" },
  ];

  it("lists carried barcodes first, then the photos' choices, one row per key", () => {
    const rows = barcodeTicks([EAN13_B, "5 012345 678900"], decoded, {});
    expect(rows.map((r) => [r.text, r.carried, r.ticked])).toEqual([
      [EAN13_B, true, true],
      [EAN13, true, true],
      ["BX-4417-M3", false, false],
    ]);
  });

  it("takes the defaults: carried and retail ticked, any other code unticked", () => {
    const rows = barcodeTicks([], decoded, {});
    expect(rows.map((r) => [r.key, r.ticked, r.gtin, r.carried])).toEqual([
      ["05012345678900", true, true, false],
      ["BX-4417-M3", false, false, false],
    ]);
  });

  it("lets the owner's own tick override the default, under any written form", () => {
    const rows = barcodeTicks([EAN13_B], decoded, {
      "5 012345 678917": false,
      bx4417m3: true,
      "bx-4417-m3": true,
      "0105012345678900": false,
    });
    expect(rows.map((r) => [r.key, r.ticked])).toEqual([
      ["05012345678917", false],
      ["05012345678900", false],
      ["BX-4417-M3", true],
    ]);
  });

  it("ignores a choice for a key that is not offered", () => {
    const rows = barcodeTicks([], decoded, {
      "5012345678924": true,
      "not a barcode": true,
    });
    expect(rows).toHaveLength(2);
  });
});
