import { describe, expect, it } from "vitest";
import { createRepeatFilter, REPEAT_WINDOW_MS } from "./repeat-filter";

describe("createRepeatFilter", () => {
  it("counts a label once, then ignores it for 1.5 seconds", () => {
    expect(REPEAT_WINDOW_MS).toBe(1500);
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    expect(filter.accept("7K2Q9X", 400)).toBe(false);
    expect(filter.accept("7K2Q9X", 1499)).toBe(false);
  });

  it("counts it again once it has been out of view for the whole window", () => {
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    expect(filter.accept("7K2Q9X", 1500)).toBe(true);
  });

  it("never counts a label held in view twice", () => {
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    for (let at = 300; at <= 6000; at += 300) {
      expect(filter.accept("7K2Q9X", at)).toBe(false);
    }
  });

  it("does not let one label shadow another", () => {
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    expect(filter.accept("AB12CD", 100)).toBe(true);
    expect(filter.accept("7K2Q9X", 200)).toBe(false);
  });

  it("hold treats a label as just seen", () => {
    const filter = createRepeatFilter();
    filter.hold("7K2Q9X", 1000);
    expect(filter.accept("7K2Q9X", 1200)).toBe(false);
    expect(filter.accept("7K2Q9X", 2700)).toBe(true);
  });

  it("reset forgets everything", () => {
    const filter = createRepeatFilter();
    filter.accept("7K2Q9X", 0);
    filter.reset();
    expect(filter.accept("7K2Q9X", 10)).toBe(true);
  });

  it("seen renews a counted label's window, and ignores one that was never counted", () => {
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    // In view (but not the one taken) for six seconds: still the same sighting.
    for (let at = 300; at <= 6000; at += 300) filter.seen("7K2Q9X", at);
    expect(filter.accept("7K2Q9X", 6100)).toBe(false);
    // A label only seen, never counted, still counts the first time it is accepted.
    filter.seen("AB12CD", 100);
    expect(filter.accept("AB12CD", 200)).toBe(true);
  });
});
