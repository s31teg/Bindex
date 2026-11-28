import { describe, expect, it } from "vitest";
import { MAX_PAUSE_MS, MIN_CYCLE_MS, pauseAfter } from "./pace";

describe("pauseAfter", () => {
  it("reads about eight times a second when decoding is quick", () => {
    expect(MIN_CYCLE_MS).toBe(125);
    expect(pauseAfter(0)).toBe(125);
    expect(pauseAfter(5)).toBe(120);
    expect(pauseAfter(5) + 5).toBe(125);
  });

  it("never allows more than about eight readings a second", () => {
    for (const took of [0, 1, 10, 30, 60, 90, 120]) {
      expect(pauseAfter(took) + took).toBeGreaterThanOrEqual(125);
    }
  });

  it("rests for a third of a slow reading, so the decoder works at most 75% of the time", () => {
    expect(pauseAfter(300)).toBe(100);
    expect(pauseAfter(600)).toBe(200);
    for (const took of [100, 150, 250, 400, 900]) {
      const share = took / (took + pauseAfter(took));
      expect(share).toBeLessThanOrEqual(0.76);
    }
  });

  it("is about 3 a second on a phone that needs 250 ms per reading", () => {
    // 250 ms of work + 83 ms rest.
    expect(pauseAfter(250)).toBe(83);
  });

  it("does not stretch the pause without limit", () => {
    expect(pauseAfter(10_000)).toBe(MAX_PAUSE_MS);
  });

  it("copes with odd readings", () => {
    expect(pauseAfter(-5)).toBe(125);
    expect(pauseAfter(Number.NaN)).toBe(125);
    expect(pauseAfter(Number.POSITIVE_INFINITY)).toBe(125);
  });
});
