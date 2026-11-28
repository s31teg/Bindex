import { describe, expect, it } from "vitest";
import { scrollDelta } from "./scroll-row";

describe("scrollDelta", () => {
  const container = { top: 64, bottom: 900 };

  it("does nothing for a row that is in view", () => {
    expect(scrollDelta({ top: 100, bottom: 172 }, container)).toBe(0);
    expect(scrollDelta({ top: 828, bottom: 900 }, container)).toBe(0);
  });

  it("scrolls down for a row below the fold, with a margin", () => {
    // Box 01 showing only its top 10 px at the bottom edge of the tree.
    expect(scrollDelta({ top: 890, bottom: 962 }, container)).toBe(70);
  });

  it("scrolls up for a row above the top", () => {
    expect(scrollDelta({ top: 20, bottom: 92 }, container)).toBe(-52);
  });

  it("never scrolls so far that the row's own top leaves the view", () => {
    // A row taller than the container: show its top, not its bottom.
    expect(scrollDelta({ top: 500, bottom: 1400 }, container)).toBe(436);
  });
});
