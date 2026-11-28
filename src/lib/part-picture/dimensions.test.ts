import { describe, expect, it } from "vitest";
import {
  BHCS_HEAD,
  FHCS_HEAD,
  INSERT_TYPICAL,
  insertOdRange,
  NUT_BODY,
  SHCS_HEAD,
  THREAD_DIAMETER,
  THREAD_PITCH,
  THREAD_SIZES,
  type ThreadSize,
  typicalScrewLength,
  WASHER_BODY,
} from "./dimensions";

const TABLES = {
  SHCS_HEAD,
  BHCS_HEAD,
  FHCS_HEAD,
  NUT_BODY,
  WASHER_BODY,
  INSERT_TYPICAL,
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
    // ISO 7380-1 starts at M3; no table was found for a heat-set insert M10.
    expect(estimates.sort()).toEqual([
      "BHCS_HEAD M2",
      "BHCS_HEAD M2.5",
      "INSERT_TYPICAL M10",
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
