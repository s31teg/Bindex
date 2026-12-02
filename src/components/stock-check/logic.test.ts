import { describe, expect, it } from "vitest";
import {
  cellProgress,
  describeDifference,
  expectedNow,
  lineForCell,
  nextUncounted,
  openingLine,
  reviewOf,
  sinceCountText,
} from "./logic";
import type { CheckLineView } from "./types";

function line(
  locationId: string,
  itemId: string,
  expectedQty: number,
  countedQty: number | null,
  currentQty = expectedQty,
  movedSinceCount = 0,
): CheckLineView {
  return {
    key: `${locationId}.${itemId}`,
    itemId,
    locationId,
    itemName: itemId,
    itemSpec: null,
    itemCode: null,
    unit: "pcs",
    place: `Box 01 / ${locationId}`,
    placeName: locationId,
    expectedQty,
    countedQty,
    currentQty,
    movedSinceCount,
    commitQty:
      countedQty === null ? null : Math.max(0, countedQty + movedSinceCount),
    photoSrc: null,
    itemPictureChoice: null,
  };
}

describe("describeDifference", () => {
  it("says it in words and with a true minus sign", () => {
    expect(describeDifference(128, 132)).toEqual({
      text: "4 fewer than expected",
      signed: "−4",
      kind: "fewer",
    });
    expect(describeDifference(138, 132)).toEqual({
      text: "6 more than expected",
      signed: "+6",
      kind: "more",
    });
    expect(describeDifference(132, 132).kind).toBe("match");
  });
});

describe("nextUncounted", () => {
  const lines = [
    line("A1", "a", 5, 5),
    line("B1", "b", 5, null),
    line("C1", "c", 5, null),
  ];
  it("moves on to the next line still to count, wrapping round", () => {
    expect(nextUncounted(lines, "B1.b", ["B1.b"])?.key).toBe("C1.c");
    expect(nextUncounted(lines, "C1.c", ["C1.c"])?.key).toBe("B1.b");
  });
  it("is null when everything else is counted", () => {
    expect(nextUncounted(lines, "B1.b", ["B1.b", "C1.c"])).toBeNull();
  });
  it("skip may land on the same line only when nothing else is left", () => {
    const one = [line("A1", "a", 5, null)];
    expect(nextUncounted(one, "A1.a")?.key).toBe("A1.a");
  });
});

describe("openingLine", () => {
  const lines = [
    line("A1", "a", 5, 5),
    line("B1", "b", 5, null),
    line("B1", "c", 5, 4),
    line("C1", "d", 5, null),
  ];
  it("opens the line asked for", () => {
    expect(openingLine(lines, { line: "C1.d" })?.key).toBe("C1.d");
  });
  it("opens the first uncounted line of a place", () => {
    expect(openingLine(lines, { place: "B1" })?.key).toBe("B1.b");
  });
  it("otherwise the first uncounted line, then the first", () => {
    expect(openingLine(lines, {})?.key).toBe("B1.b");
    expect(openingLine([line("A1", "a", 1, 1)], {})?.key).toBe("A1.a");
    expect(openingLine([], {})).toBeNull();
  });
  it("ignores an address that matches nothing", () => {
    expect(openingLine(lines, { line: "Z9.z" })?.key).toBe("B1.b");
  });
});

describe("cellProgress and lineForCell", () => {
  const lines = [
    line("A1", "a", 5, 5),
    line("B1", "b", 5, null),
    line("B1", "c", 5, 4),
    line("C1", "d", 5, null),
  ];
  it("tells counted, remaining, partial and nothing to count", () => {
    expect(cellProgress(lines, "A1")).toBe("counted");
    expect(cellProgress(lines, "C1")).toBe("remaining");
    expect(cellProgress(lines, "B1")).toBe("partial");
    expect(cellProgress(lines, "D1")).toBe("none");
  });
  it("jumps to the first line still to count in a cell", () => {
    expect(lineForCell(lines, "B1")?.key).toBe("B1.b");
    expect(lineForCell(lines, "A1")?.key).toBe("A1.a");
    expect(lineForCell(lines, "D1")).toBeNull();
  });
});

describe("reviewOf", () => {
  const lines = [
    line("A1", "a", 20, 20),
    line("B2", "b", 132, 128),
    line("C1", "c", 10, null),
    line("D1", "d", 0, 3),
    line("E1", "e", 8, 8, 6),
  ];
  it("lists only the differences and leaves uncounted lines alone by default", () => {
    const review = reviewOf(lines, false);
    expect(review.rows.map((row) => row.line.itemId)).toEqual(["b", "d", "e"]);
    expect(review.uncounted).toBe(1);
    // B2 and D1 change; E1 is counted 8 while stock is now 6, so it changes too.
    expect(review.willChange).toBe(3);
  });
  it("treats uncounted lines as zero when asked", () => {
    const review = reviewOf(lines, true);
    const zero = review.rows.find((row) => row.line.itemId === "c");
    expect(zero?.assumedZero).toBe(true);
    expect(zero?.target).toBe(0);
    expect(review.willChange).toBe(4);
  });
  it("does not count a line already at zero as a change", () => {
    const review = reviewOf([line("A1", "a", 0, null)], true);
    expect(review.willChange).toBe(0);
    expect(review.rows).toHaveLength(0);
  });
});

describe("reviewOf with stock that moved after the count", () => {
  it("lists a count of 125 at 129 with 2 taken out afterwards as 127 to 123", () => {
    // Counted 125 while stock was 129; two were then taken out (stock 127).
    const review = reviewOf([line("B2", "w", 129, 125, 127, -2)], false);
    expect(review.willChange).toBe(1);
    const [row] = review.rows;
    expect(row?.target).toBe(123);
    expect(row?.difference).toEqual({
      text: "4 fewer than expected",
      signed: "−4",
      kind: "fewer",
    });
    expect(row?.sinceCount).toBe("2 taken out since you counted 125");
  });

  it("does not list a line that matched when counted and only moved afterwards", () => {
    // Marked as matching at 132; three single take-outs later the stock is 129.
    const review = reviewOf([line("B2", "w", 132, 132, 129, -3)], false);
    expect(review.rows).toEqual([]);
    expect(review.willChange).toBe(0);
  });

  it("says what was added since a count, and adds up to the arrow", () => {
    const review = reviewOf([line("B2", "w", 20, 18, 25, 5)], false);
    const [row] = review.rows;
    expect(row?.sinceCount).toBe("5 added since you counted 18");
    expect(row?.target).toBe(23);
    expect(row?.difference.signed).toBe("−2");
    expect(row?.difference.text).toBe("2 fewer than expected");
  });

  it("uses the server's commitQty, and 0 for a line treated as zero", () => {
    const zeroed = reviewOf([line("B2", "w", 10, null, 7)], true);
    expect(zeroed.rows[0]).toMatchObject({
      target: 0,
      sinceCount: null,
      assumedZero: true,
    });
    expect(zeroed.rows[0]?.difference.signed).toBe("−7");
    const clamped = { ...line("B2", "w", 10, 1, 1, -1), commitQty: 5 };
    expect(reviewOf([clamped], false).rows[0]?.target).toBe(5);
  });
});

describe("sinceCountText", () => {
  it("is null when nothing moved, and otherwise says taken out or added", () => {
    expect(sinceCountText(0, 9)).toBeNull();
    expect(sinceCountText(-2, 125)).toBe("2 taken out since you counted 125");
    expect(sinceCountText(5, 20)).toBe("5 added since you counted 20");
  });
});

describe("expectedNow", () => {
  it("is the stock now, which differs from the snapshot after a take-out", () => {
    expect(expectedNow(line("B2", "w", 150, null, 145))).toBe(145);
    expect(expectedNow(line("B2", "w", 150, null))).toBe(150);
  });
});
