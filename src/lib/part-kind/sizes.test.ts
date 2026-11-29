import { describe, expect, it } from "vitest";
import { FERRULE_MM2, LEVER_NUMBERS } from "./kinds";
import { readPart } from "./read";
import {
  CRIMP_STUDS,
  CRIMP_TABS,
  FASTENER_THREADS,
  FERRULE_ROWS,
  SCREW_LENGTHS,
} from "./sizes";

describe("the everyday sizes", () => {
  it("lengths ascend for every thread", () => {
    for (const thread of FASTENER_THREADS) {
      const lengths = SCREW_LENGTHS[thread];
      expect(lengths, thread).toBeDefined();
      for (let i = 1; i < (lengths?.length ?? 0); i++) {
        expect(lengths?.[i] as number, `${thread} at ${i}`).toBeGreaterThan(
          lengths?.[i - 1] as number,
        );
      }
    }
    // Every thread with lengths is a thread the chips offer.
    expect(Object.keys(SCREW_LENGTHS)).toEqual([...FASTENER_THREADS]);
  });

  it("every confirmed lever number reads back as its line and conductors", () => {
    let checked = 0;
    for (const [line, numbers] of Object.entries(LEVER_NUMBERS)) {
      for (const [ways, number] of Object.entries(numbers)) {
        const reading = readPart({
          kind: "part",
          name: "Wago lever connector",
          spec: number,
        });
        expect(reading, number).toEqual({
          kind: "lever-connector",
          line,
          conductors: Number(ways),
        });
        checked++;
      }
    }
    expect(checked).toBe(9);
  });

  it("the ferrule rows are cross-sections that are sold, and the crimp sizes are studs and tabs that exist", () => {
    for (const mm2 of FERRULE_ROWS) {
      expect(FERRULE_MM2 as readonly number[]).toContain(mm2);
    }
    expect([...FERRULE_ROWS]).toEqual([...FERRULE_ROWS].sort((a, b) => a - b));
    expect(CRIMP_STUDS).toContain("M4");
    expect([...CRIMP_TABS]).toEqual([2.8, 4.8, 6.3]);
  });
});
