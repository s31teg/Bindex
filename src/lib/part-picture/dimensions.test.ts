import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BHCS_HEAD,
  BT_DIAMETERS,
  BT_HEAD,
  BT_LENGTH_RANGE,
  BT_PITCH,
  DOWEL_C,
  DOWEL_DIAMETERS,
  DOWEL_MAX_RATIO,
  dowelLengthRange,
  FHCS_HEAD,
  INSERT_TYPICAL,
  insertOdRange,
  MAGNET_RANGE,
  magnetThicknessRange,
  NUT_BODY,
  NYLOC_NUT_BODY,
  NYLOC_SHAPE,
  NYLOC_THREADS,
  PLUNGER_BODY,
  SHCS_HEAD,
  SQUARE_NUT_BODY,
  THREAD_DIAMETER,
  THREAD_PITCH,
  THREAD_SIZES,
  type ThreadSize,
  typicalScrewLength,
  WASHER_BODY,
  WASHER_DIM_RANGE,
} from "./dimensions";

const TABLES = {
  SHCS_HEAD,
  BHCS_HEAD,
  FHCS_HEAD,
  NUT_BODY,
  WASHER_BODY,
  INSERT_TYPICAL,
  SQUARE_NUT_BODY,
};

describe("the dimension tables", () => {
  it("lists M2, M2.5, M3, M4, M5, M6, M8 and M10", () => {
    expect([...THREAD_SIZES]).toEqual([
      "M2",
      "M2.5",
      "M3",
      "M4",
      "M5",
      "M6",
      "M8",
      "M10",
    ]);
  });

  it.each(
    Object.entries(TABLES),
  )("%s has a row for every thread and no other", (_name, table) => {
    expect(Object.keys(table).sort()).toEqual([...THREAD_SIZES].sort());
    for (const row of Object.values(table)) {
      for (const [key, value] of Object.entries(row)) {
        if (key === "estimate") expect(value).toBe(true);
        else expect(value).toBeGreaterThan(0);
      }
    }
  });

  it("marks exactly the rows that are estimates", () => {
    const estimates = Object.entries(TABLES).flatMap(([name, table]) =>
      (THREAD_SIZES as readonly ThreadSize[])
        .filter((size) => "estimate" in (table[size] as object))
        .map((size) => `${name} ${size}`),
    );
    // ISO 7380-1 starts at M3; no table was found for a heat-set insert M10;
    // DIN 557 has no row below M5, so the square nut's height there is 0.8 d.
    expect(estimates.sort()).toEqual([
      "BHCS_HEAD M2",
      "BHCS_HEAD M2.5",
      "INSERT_TYPICAL M10",
      "SQUARE_NUT_BODY M2",
      "SQUARE_NUT_BODY M2.5",
      "SQUARE_NUT_BODY M3",
      "SQUARE_NUT_BODY M4",
    ]);
  });

  it("uses the coarse pitch of ISO 261", () => {
    expect(THREAD_PITCH).toEqual({
      M2: 0.4,
      "M2.5": 0.45,
      M3: 0.5,
      M4: 0.7,
      M5: 0.8,
      M6: 1,
      M8: 1.25,
      M10: 1.5,
    });
    for (const size of THREAD_SIZES) {
      expect(THREAD_DIAMETER[size]).toBe(Number(size.slice(1)));
    }
  });

  it("matches the published values the tables were checked against", () => {
    // ISO 4762 M3: dk 5.5, k 3, s 2.5, t 1.3. M10: 16, 10, 8, 5.
    expect(SHCS_HEAD.M3).toEqual({ dk: 5.5, k: 3, s: 2.5, t: 1.3 });
    expect(SHCS_HEAD.M10).toEqual({ dk: 16, k: 10, s: 8, t: 5 });
    // ISO 7380-1 M3: dk 5.7, k 1.65, s 2, t 1.04. M8: 14, 4.4, 5, 2.6.
    expect(BHCS_HEAD.M3).toEqual({ dk: 5.7, k: 1.65, s: 2, t: 1.04 });
    expect(BHCS_HEAD.M8).toEqual({ dk: 14, k: 4.4, s: 5, t: 2.6 });
    // ISO 10642 M3: dk 6.72, k 1.86, s 2, t 1.1.
    expect(FHCS_HEAD.M3).toEqual({ dk: 6.72, k: 1.86, s: 2, t: 1.1 });
    // ISO 4032 M3: s 5.5, m 2.4. M10: 16, 8.4.
    expect(NUT_BODY.M3).toEqual({ s: 5.5, m: 2.4 });
    expect(NUT_BODY.M10).toEqual({ s: 16, m: 8.4 });
    // ISO 7089 M3: 3.2, 7, 0.5. M8: 8.4, 16, 1.6.
    expect(WASHER_BODY.M3).toEqual({ d1: 3.2, d2: 7, h: 0.5 });
    expect(WASHER_BODY.M8).toEqual({ d1: 8.4, d2: 16, h: 1.6 });
  });

  it("is geometrically sensible", () => {
    for (const size of THREAD_SIZES) {
      const d = THREAD_DIAMETER[size];
      for (const table of [SHCS_HEAD, BHCS_HEAD, FHCS_HEAD]) {
        const h = table[size];
        expect(h.dk).toBeGreaterThan(d);
        // the socket fits in the head with a wall, and its depth in the head's height
        expect(h.s * 1.15).toBeLessThan(h.dk);
        expect(h.t).toBeLessThan(h.k);
        expect(h.s).toBeLessThanOrEqual(d);
      }
      // the countersunk cone is 90 degrees: (dk - d) / 2 = k
      expect(FHCS_HEAD[size].k).toBeCloseTo((FHCS_HEAD[size].dk - d) / 2, 1);
      expect(SHCS_HEAD[size].k).toBe(d);
      const nut = NUT_BODY[size];
      expect(nut.s).toBeGreaterThan(d);
      expect(nut.m).toBeLessThan(nut.s);
      const square = SQUARE_NUT_BODY[size];
      expect(square.s).toBeGreaterThan(d);
      expect(square.m).toBeLessThan(square.s);
      expect(square.s).toBe(nut.s);
      const washer = WASHER_BODY[size];
      expect(washer.d1).toBeGreaterThan(d);
      expect(washer.d2).toBeGreaterThan(washer.d1);
      const insert = INSERT_TYPICAL[size];
      const range = insertOdRange(size);
      expect(insert.od).toBeGreaterThanOrEqual(range.min);
      expect(insert.od).toBeLessThanOrEqual(range.max);
    }
  });

  it("grows with the thread", () => {
    const sizes = [...THREAD_SIZES] as ThreadSize[];
    for (let i = 1; i < sizes.length; i++) {
      const [a, b] = [sizes[i - 1], sizes[i]] as [ThreadSize, ThreadSize];
      expect(SHCS_HEAD[b].dk).toBeGreaterThan(SHCS_HEAD[a].dk);
      expect(BHCS_HEAD[b].dk).toBeGreaterThan(BHCS_HEAD[a].dk);
      expect(FHCS_HEAD[b].dk).toBeGreaterThan(FHCS_HEAD[a].dk);
      expect(NUT_BODY[b].s).toBeGreaterThan(NUT_BODY[a].s);
      expect(SQUARE_NUT_BODY[b].s).toBeGreaterThan(SQUARE_NUT_BODY[a].s);
      expect(WASHER_BODY[b].d2).toBeGreaterThan(WASHER_BODY[a].d2);
      expect(INSERT_TYPICAL[b].od).toBeGreaterThan(INSERT_TYPICAL[a].od);
    }
  });

  it("gives a screw with no length three diameters, to half a millimetre", () => {
    expect(typicalScrewLength("M3")).toBe(9);
    expect(typicalScrewLength("M2.5")).toBe(7.5);
    expect(typicalScrewLength("M10")).toBe(30);
  });
});

const SOURCE = readFileSync(
  new URL("./dimensions.ts", import.meta.url),
  "utf8",
);

/** The comment block directly above `export const <name>` (or above the type or function it shares with). */
function noteAbove(name: string): string {
  const at = SOURCE.indexOf(`export const ${name}`);
  expect(at, name).toBeGreaterThan(0);
  const before = SOURCE.slice(0, at);
  // walk back over any declarations that share the note (a type or a guard under the same block)
  const end = before.lastIndexOf("*/");
  return before
    .slice(before.lastIndexOf("/**", end), end)
    .replace(/\s*\n\s*\*\s*/g, " ");
}

describe("the tables for the plain parts", () => {
  it("every new table names a standard or marks its rows estimate", () => {
    for (const name of [
      "DOWEL_DIAMETERS",
      "DOWEL_C",
      "MAGNET_RANGE",
      "PLUNGER_BODY",
      "SQUARE_NUT_BODY",
      "BT_DIAMETERS",
      "BT_HEAD",
      "BT_PITCH",
      "WASHER_DIM_RANGE",
      "NYLOC_NUT_BODY",
      "NYLOC_SHAPE",
    ]) {
      // DOWEL_C shares the note of the diameters above it, as the type and guard come between
      const note =
        name === "DOWEL_C" ? noteAbove("DOWEL_DIAMETERS") : noteAbove(name);
      expect(note, name).toMatch(/ISO \d+|DIN \d+|no standard/i);
    }
    // the estimate list is explicit: the square nut's M2 to M4, every plunger row, every BT head row
    expect(
      Object.entries(SQUARE_NUT_BODY)
        .filter(([, row]) => "estimate" in row)
        .map(([size]) => size),
    ).toEqual(["M2", "M2.5", "M3", "M4"]);
    for (const [key, row] of Object.entries(PLUNGER_BODY)) {
      expect("estimate" in row, `PLUNGER_BODY ${key}`).toBe(true);
    }
    for (const head of ["bhcs", "shcs"] as const) {
      for (const size of Object.keys(BT_HEAD[head])) {
        expect(
          "estimate" in
            BT_HEAD[head][size as keyof (typeof BT_HEAD)[typeof head]],
          `BT_HEAD ${head} ${size}`,
        ).toBe(true);
      }
    }
    // DOWEL_C (ISO 2338) and the washer bounds are not estimates of a size
    expect(Object.values(DOWEL_C).every((c) => typeof c === "number")).toBe(
      true,
    );
  });

  it("NYLOC_NUT_BODY has DIN 985's M3 to M10, as wide as the hex nut and taller", () => {
    expect([...NYLOC_THREADS]).toEqual(["M3", "M4", "M5", "M6", "M8", "M10"]);
    expect(Object.keys(NYLOC_NUT_BODY)).toEqual([...NYLOC_THREADS]);
    for (const thread of NYLOC_THREADS) {
      expect(NYLOC_NUT_BODY[thread].s, thread).toBe(NUT_BODY[thread].s);
      expect(NYLOC_NUT_BODY[thread].h, thread).toBeGreaterThan(
        NUT_BODY[thread].m,
      );
    }
    expect(NYLOC_SHAPE.estimate).toBe(true);
    expect(noteAbove("NYLOC_NUT_BODY")).toContain("DIN 985");
    expect(noteAbove("NYLOC_SHAPE")).toMatch(/no standard/i);
  });

  it("cites no web address, so no supplier is named", () => {
    expect(SOURCE).not.toMatch(/https?:\/\/|www\./i);
  });

  it("DOWEL_C has the eight diameters", () => {
    expect(
      Object.keys(DOWEL_C)
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual([2, 2.5, 3, 4, 5, 6, 8, 10]);
    expect([...DOWEL_DIAMETERS]).toEqual([2, 2.5, 3, 4, 5, 6, 8, 10]);
    // ISO 2338 table 1, c about
    expect(DOWEL_C).toEqual({
      2: 0.35,
      2.5: 0.4,
      3: 0.5,
      4: 0.63,
      5: 0.8,
      6: 1.2,
      8: 1.6,
      10: 2,
    });
    // the end is rounded by less than the pin's radius
    for (const d of DOWEL_DIAMETERS) expect(DOWEL_C[d]).toBeLessThan(d / 2);
  });

  it("limits a dowel's length to 25 diameters, and to 2 mm and 100 mm", () => {
    expect(DOWEL_MAX_RATIO).toBe(25);
    expect(dowelLengthRange(2)).toEqual({ min: 2, max: 50 });
    expect(dowelLengthRange(2.5)).toEqual({ min: 2.5, max: 62.5 });
    expect(dowelLengthRange(3)).toEqual({ min: 3, max: 75 });
    expect(dowelLengthRange(4)).toEqual({ min: 4, max: 100 });
    expect(dowelLengthRange(10)).toEqual({ min: 10, max: 100 });
  });

  it("WASHER_DIM_RANGE holds every ISO 7089 row", () => {
    for (const size of THREAD_SIZES) {
      const { d1, d2, h } = WASHER_BODY[size];
      const range = WASHER_DIM_RANGE[size];
      expect(d2, size).toBeGreaterThanOrEqual(range.od.min);
      expect(d2, size).toBeLessThanOrEqual(range.od.max);
      expect(h, size).toBeGreaterThanOrEqual(range.h.min);
      expect(h, size).toBeLessThanOrEqual(range.h.max);
      // and no washer in the range has a hole bigger than its outside
      expect(range.od.min, size).toBeGreaterThanOrEqual(d1 + 1);
    }
    expect(Object.keys(WASHER_DIM_RANGE)).toEqual([...THREAD_SIZES]);
  });

  it("WASHER_DIM_RANGE is the rule it is made from, rounded to a tenth", () => {
    const tenth = (x: number) => Math.round(x * 10) / 10;
    // a minimum is rounded up and a maximum down; the 1e-9 keeps 0.24 from drifting under 0.2.
    const up = (x: number) => tenth(Math.ceil(x * 10 - 1e-9) / 10);
    const down = (x: number) => tenth(Math.floor(x * 10 + 1e-9) / 10);
    for (const size of THREAD_SIZES) {
      const d = THREAD_DIAMETER[size];
      const { d1 } = WASHER_BODY[size];
      expect(WASHER_DIM_RANGE[size], size).toEqual({
        od: { min: up(Math.max(d1 + 1, 1.6 * d)), max: down(3.2 * d) },
        h: { min: up(Math.max(0.08 * d, 0.2)), max: down(0.35 * d) },
      });
    }
  });

  it("the magnet's range is a disc: a diameter of 2 to 50 and a thickness up to the diameter", () => {
    expect(MAGNET_RANGE).toEqual({
      diameter: { min: 2, max: 50 },
      thickness: { min: 0.5, max: 20 },
    });
    expect(magnetThicknessRange(2)).toEqual({ min: 0.5, max: 2 });
    expect(magnetThicknessRange(10)).toEqual({ min: 0.5, max: 10 });
    expect(magnetThicknessRange(50)).toEqual({ min: 0.5, max: 20 });
  });

  it("keeps the plunger rows inside their bodies, and gives the 2x3 no collar", () => {
    expect(Object.keys(PLUNGER_BODY)).toEqual(["2x3", "3x4", "4x5", "5x6"]);
    for (const [key, row] of Object.entries(PLUNGER_BODY)) {
      const [d1, length] = key.split("x").map(Number) as [number, number];
      expect(row.d2, key).toBeLessThan(d1);
      expect(row.p, key).toBeLessThan(row.d2);
      expect(row.d3, key).toBeGreaterThanOrEqual(d1);
      expect(row.lc, key).toBeLessThan(length);
    }
    // no collar: the lip stays inside the body
    expect(PLUNGER_BODY["2x3"]).toMatchObject({ d3: 2, lc: 0 });
  });

  it("gives every BT diameter a head of each kind, a pitch and a length range", () => {
    expect([...BT_DIAMETERS]).toEqual([2, 2.5, 3]);
    expect(BT_LENGTH_RANGE).toEqual({ min: 3, max: 25 });
    for (const d of BT_DIAMETERS) {
      const size = `BT${d}` as keyof typeof BT_PITCH;
      expect(BT_PITCH[size]).toBeGreaterThan(0);
      for (const head of ["bhcs", "shcs"] as const) {
        const h = BT_HEAD[head][size];
        expect(h.dk).toBeGreaterThan(d);
        expect(h.t).toBeLessThan(h.k);
        expect(h.s * 1.15).toBeLessThan(h.dk);
      }
    }
  });
});
