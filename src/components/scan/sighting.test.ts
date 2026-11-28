import { describe, expect, it } from "vitest";
import type { Point, Rect } from "./geometry";
import { agree, classify, codeKey, type ReadCode } from "./sighting";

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

describe("classify: which code is in the square", () => {
  it("counts a code when the middle of its outline is inside, even if its box sticks out", () => {
    // Centre at x = 295, inside; the box reaches x = 335.
    const sighting = classify([at(LABEL_A, 295, 200)], square);
    expect(sighting.placed[0]?.inSquare).toBe(true);
    expect(sighting.target?.key).toBe("AAAAAA");
  });

  it("does not count a code whose middle is outside, even if its box overlaps the square", () => {
    // Centre at x = 305, outside; the box reaches into the square.
    const sighting = classify([at(LABEL_A, 305, 200)], square);
    expect(sighting.placed[0]?.inSquare).toBe(false);
    expect(sighting.target).toBeNull();
  });

  it("counts the edge of the square as inside", () => {
    expect(classify([at(LABEL_A, 300, 300)], square).target?.key).toBe(
      "AAAAAA",
    );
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
});

describe("classify: what is taken by itself", () => {
  it("takes the one label in the square", () => {
    const sighting = classify([at(LABEL_A, 200, 200)], square);
    expect(sighting.target?.key).toBe("AAAAAA");
    expect(sighting.candidates).toBe(1);
    expect(sighting.roleOf(sighting.placed[0] as never)).toBe("found");
  });

  it("takes nothing from two labels in the square", () => {
    const sighting = classify(
      [at(LABEL_A, 160, 200), at(LABEL_B, 240, 200)],
      square,
    );
    expect(sighting.target).toBeNull();
    expect(sighting.candidates).toBe(2);
    expect(sighting.placed.map((code) => sighting.roleOf(code))).toEqual([
      "square",
      "square",
    ]);
  });

  it("takes the one inside when another label is outside, and marks the other as outside", () => {
    const sighting = classify(
      [at(LABEL_B, 200, 450), at(LABEL_A, 200, 200)],
      square,
    );
    expect(sighting.target?.key).toBe("AAAAAA");
    expect(sighting.placed.map((code) => sighting.roleOf(code))).toEqual([
      "outside",
      "found",
    ]);
  });

  it("takes nothing when the only labels are outside, and marks them outside", () => {
    const sighting = classify(
      [at(LABEL_A, 500, 200), at(LABEL_B, 200, 450)],
      square,
    );
    expect(sighting.target).toBeNull();
    expect(sighting.candidates).toBe(0);
    expect(sighting.placed.map((code) => sighting.roleOf(code))).toEqual([
      "outside",
      "outside",
    ]);
  });

  it("puts a label before a product barcode in the square", () => {
    const sighting = classify(
      [at(EAN, 160, 200), at(LABEL_A, 240, 200)],
      square,
    );
    expect(sighting.target?.key).toBe("AAAAAA");
    expect(sighting.placed.map((code) => sighting.roleOf(code))).toEqual([
      "square",
      "found",
    ]);
  });

  it("takes a product barcode only when no label is in the square", () => {
    expect(classify([at(EAN, 200, 200)], square).target?.key).toBe(EAN);
    // A label outside the square does not stop the barcode inside it.
    expect(
      classify([at(EAN, 200, 200), at(LABEL_A, 500, 200)], square).target?.key,
    ).toBe(EAN);
  });

  it("does not guess between two product barcodes in the square", () => {
    const sighting = classify([at(EAN, 160, 200), at(EAN_2, 240, 200)], square);
    expect(sighting.target).toBeNull();
    expect(sighting.candidates).toBe(2);
  });

  it("does not guess between three labels, one of them a copy of another", () => {
    const sighting = classify(
      [
        at(LABEL_A, 140, 200),
        at(LABEL_B, 200, 200),
        at(LABEL_C, 260, 200),
        at(LABEL_A.toLowerCase(), 140, 160),
      ],
      square,
    );
    expect(sighting.target).toBeNull();
    expect(sighting.placed).toHaveLength(3);
  });

  it("counts one label stuck on twice as one code, from the copy inside the square", () => {
    const sighting = classify(
      [at(LABEL_A, 500, 500), at(LABEL_A, 200, 200)],
      square,
    );
    expect(sighting.placed).toHaveLength(1);
    expect(sighting.target?.key).toBe("AAAAAA");
    expect(sighting.target?.centre).toEqual({ x: 200, y: 200 });
  });

  it("has nothing when nothing was read, and skips empty text", () => {
    expect(classify([], square).target).toBeNull();
    expect(classify([at("  ", 200, 200)], square).placed).toEqual([]);
  });
});

describe("agree: two readings in a row", () => {
  it("does not take a code on the first reading", () => {
    expect(agree(null, "AAAAAA")).toEqual({
      candidate: "AAAAAA",
      confirmed: false,
    });
  });

  it("takes it when the next reading names the same code", () => {
    expect(agree("AAAAAA", "AAAAAA")).toEqual({
      candidate: "AAAAAA",
      confirmed: true,
    });
  });

  it("does not take a code the next reading replaced with another", () => {
    expect(agree("AAAAAA", "BBBBBB")).toEqual({
      candidate: "BBBBBB",
      confirmed: false,
    });
  });

  it("forgets a glimpse: a reading with no single code breaks the run", () => {
    const gap = agree("AAAAAA", null);
    expect(gap).toEqual({ candidate: null, confirmed: false });
    expect(agree(gap.candidate, "AAAAAA").confirmed).toBe(false);
  });

  it("keeps confirming while the code stays", () => {
    let candidate: string | null = null;
    const results = [1, 2, 3].map(() => {
      const next = agree(candidate, "AAAAAA");
      candidate = next.candidate;
      return next.confirmed;
    });
    expect(results).toEqual([false, true, true]);
  });
});
