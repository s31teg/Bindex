import { describe, expect, it } from "vitest";
import { createRepeatFilter, REPEAT_WINDOW_MS } from "./repeat-filter";

describe("createRepeatFilter", () => {
  it("counts a label once, then ignores it for 3.75 seconds", () => {
    expect(REPEAT_WINDOW_MS).toBe(3750);
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    expect(filter.accept("7K2Q9X", 400)).toBe(false);
    expect(filter.accept("7K2Q9X", 3749)).toBe(false);
  });

  it("counts it again once it has been out of view for the whole window", () => {
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    expect(filter.accept("7K2Q9X", 3750)).toBe(true);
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
    expect(filter.accept("7K2Q9X", 5000)).toBe(true);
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

  it("seen does not renew a label whose window has run out: a label that went away and came back counts again", () => {
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    // Out of view for 4, 10 and 60 seconds: each time the sighting that brings it back
    // calls seen first (as the scanner does), and the label still counts.
    let last = 0;
    for (const away of [4000, 10_000, 60_000]) {
      const back = last + away;
      filter.seen("7K2Q9X", back);
      expect(filter.accept("7K2Q9X", back)).toBe(true);
      last = back;
    }
  });

  it("seen renews while the window is open, so a short flicker is still the same sighting", () => {
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    // Gone for 3 s, back (renewed), gone 3 s, back: never out for the whole window.
    filter.seen("7K2Q9X", 3000);
    filter.seen("7K2Q9X", 6000);
    expect(filter.accept("7K2Q9X", 6100)).toBe(false);
  });

  it("forget makes the next sighting count (the request failed, so it was not taken)", () => {
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    filter.forget("7K2Q9X");
    expect(filter.accept("7K2Q9X", 100)).toBe(true);
  });

  it("holds a key in view through a long request", () => {
    const filter = createRepeatFilter();
    expect(filter.accept("7K2Q9X", 0)).toBe(true);
    // The request ran for 30 s with nothing read; when it finishes the key is held.
    filter.hold("7K2Q9X", 30_000);
    filter.seen("7K2Q9X", 30_300);
    expect(filter.accept("7K2Q9X", 30_400)).toBe(false);
  });
});
