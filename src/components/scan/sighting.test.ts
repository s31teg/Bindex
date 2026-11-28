import { describe, expect, it } from "vitest";
import type { Point, Rect } from "./geometry";
import { classify, codeKey, pickCandidates, type ReadCode } from "./sighting";

/** The square used throughout: 200 px, from (100, 100) to (300, 300). */
const square: Rect = { left: 100, top: 100, width: 200, height: 200 };

const LABEL_A = "HTTPS://BINDEX.EXAMPLE.COM/I/AAAAAA";
const LABEL_B = "HTTPS://BINDEX.EXAMPLE.COM/I/BBBBBB";
const LABEL_C = "https://bindex.example.com/i/cccccc";
const EAN = "5901234123457";
const EAN_2 = "4006381333931";

/** A 40 px square code whose middle is at (x, y). */
function at(value: string, x: number, y: number, half = 20): ReadCode {
  const points: Point[] = [
    { x: x - half, y: y - half },
    { x: x + half, y: y - half },
    { x: x + half, y: y + half },
    { x: x - half, y: y + half },
  ];
  return { value, points };
}

describe("codeKey", () => {
  it("is the short code for a label, whatever the host and case, else the text", () => {
    expect(codeKey(LABEL_C)).toBe("CCCCCC");
    expect(codeKey("  cccccc ")).toBe("CCCCCC");
    expect(codeKey(` ${EAN} `)).toBe(EAN);
  });
});

/** The key of the one candidate, or null when there is none or several. */
const sole = (sighting: ReturnType<typeof classify>) =>
  sighting.candidates.length === 1
    ? (sighting.candidates[0]?.key ?? null)
    : null;

describe("classify: which code is in the square", () => {
  it("counts a code when the middle of its outline is inside, even if its box sticks out", () => {
    // Centre at x = 295, inside; the box reaches x = 335.
    const sighting = classify([at(LABEL_A, 295, 200)], square);
    expect(sighting.placed[0]?.inSquare).toBe(true);
    expect(sole(sighting)).toBe("AAAAAA");
  });

  it("does not count a code whose middle is outside, even if its box overlaps the square", () => {
    // Centre at x = 305, outside; the box reaches into the square.
    const sighting = classify([at(LABEL_A, 305, 200)], square);
    expect(sighting.placed[0]?.inSquare).toBe(false);
    expect(sighting.candidates).toEqual([]);
  });

  it("counts the edge of the square as inside", () => {
    expect(sole(classify([at(LABEL_A, 300, 300)], square))).toBe("AAAAAA");
  });

  it("uses the middle of a tilted outline, not its bounding box", () => {
    const tilted: ReadCode = {
      value: LABEL_A,
      points: [
        { x: 290, y: 150 },
        { x: 360, y: 190 },
        { x: 320, y: 250 },
        { x: 250, y: 210 },
      ],
    };
    // Mean of the corners: (305, 200), outside, although a corner is inside.
    expect(classify([tilted], square).placed[0]?.inSquare).toBe(false);
  });

  it("holds nothing in a square that has no size (a box that is not measured yet)", () => {
    const empty: Rect = { left: 0, top: 0, width: 0, height: 0 };
    const sighting = classify([at(LABEL_A, 0, 0, 0)], empty);
    expect(sighting.placed[0]?.inSquare).toBe(false);
    expect(sighting.candidates).toEqual([]);
  });

  it("measures a code's size as the edge of the square with its area, tilted or not", () => {
    expect(classify([at(LABEL_A, 200, 200)], square).placed[0]?.size).toBe(40);
    const diamond: ReadCode = {
      value: LABEL_A,
      points: [
        { x: 200, y: 160 },
        { x: 240, y: 200 },
        { x: 200, y: 240 },
        { x: 160, y: 200 },
      ],
    };
    expect(classify([diamond], square).placed[0]?.size).toBeCloseTo(56.57, 1);
  });
});

describe("classify: which codes could be taken", () => {
  it("has the one label in the square", () => {
    const sighting = classify([at(LABEL_A, 200, 200)], square);
    expect(sole(sighting)).toBe("AAAAAA");
  });

  it("has both of two labels in the square, and guesses nothing", () => {
    const sighting = classify(
      [at(LABEL_A, 160, 200), at(LABEL_B, 240, 200)],
      square,
    );
    expect(sighting.candidates.map((code) => code.key)).toEqual([
      "AAAAAA",
      "BBBBBB",
    ]);
  });

  it("leaves out a label that is outside the square", () => {
    const sighting = classify(
      [at(LABEL_B, 200, 450), at(LABEL_A, 200, 200)],
      square,
    );
    expect(sole(sighting)).toBe("AAAAAA");
    expect(sighting.placed.map((code) => code.inSquare)).toEqual([false, true]);
  });

  it("has nothing when the only labels are outside", () => {
    const sighting = classify(
      [at(LABEL_A, 500, 200), at(LABEL_B, 200, 450)],
      square,
    );
    expect(sighting.candidates).toEqual([]);
  });

  it("puts a label before a product barcode in the square", () => {
    const sighting = classify(
      [at(EAN, 160, 200), at(LABEL_A, 240, 200)],
      square,
    );
    expect(sole(sighting)).toBe("AAAAAA");
    // The barcode is in the square but is not a candidate.
    expect(sighting.placed.map((code) => code.inSquare)).toEqual([true, true]);
  });

  it("has a product barcode only when no label is in the square", () => {
    expect(sole(classify([at(EAN, 200, 200)], square))).toBe(EAN);
    // A label outside the square does not stop the barcode inside it.
    expect(
      sole(classify([at(EAN, 200, 200), at(LABEL_A, 500, 200)], square)),
    ).toBe(EAN);
  });

  it("has both of two product barcodes in the square", () => {
    const sighting = classify([at(EAN, 160, 200), at(EAN_2, 240, 200)], square);
    expect(sighting.candidates).toHaveLength(2);
  });

  it("has three labels, one of them a copy of another, as three", () => {
    const sighting = classify(
      [
        at(LABEL_A, 140, 200),
        at(LABEL_B, 200, 200),
        at(LABEL_C, 260, 200),
        at(LABEL_A.toLowerCase(), 140, 160),
      ],
      square,
    );
    expect(sighting.candidates).toHaveLength(3);
    expect(sighting.placed).toHaveLength(3);
  });

  it("counts one label stuck on twice as one code, from the copy inside the square", () => {
    const sighting = classify(
      [at(LABEL_A, 500, 500), at(LABEL_A, 200, 200)],
      square,
    );
    expect(sighting.placed).toHaveLength(1);
    expect(sole(sighting)).toBe("AAAAAA");
    expect(sighting.candidates[0]?.centre).toEqual({ x: 200, y: 200 });
  });

  it("has nothing when nothing was read, and skips empty text", () => {
    expect(classify([], square).candidates).toEqual([]);
    expect(classify([at("  ", 200, 200)], square).placed).toEqual([]);
  });
});

describe("pickCandidates", () => {
  it("keeps the labels when there are any, else everything", () => {
    const label = { label: "AAAAAA", id: 1 };
    const barcode = { label: null, id: 2 };
    expect(pickCandidates([barcode, label])).toEqual([label]);
    expect(pickCandidates([barcode])).toEqual([barcode]);
    expect(pickCandidates([])).toEqual([]);
  });
});
