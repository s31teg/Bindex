import { describe, expect, it } from "vitest";
import { rowScrollLeft } from "./row-scroll";

// A 320 px row of 600 px: 16 px of room each side.
const row = { clientWidth: 320, scrollWidth: 600, gap: 16 };

describe("rowScrollLeft", () => {
  it("leaves the row alone when the chip is whole in view", () => {
    expect(
      rowScrollLeft({ ...row, chipLeft: 100, chipWidth: 60, scrollLeft: 0 }),
    ).toBe(0);
    expect(
      rowScrollLeft({ ...row, chipLeft: 150, chipWidth: 60, scrollLeft: 100 }),
    ).toBe(100);
  });

  it("moves only as far as needed for a chip past the right edge", () => {
    // M3 at 269 + 65 wide ends at 334: scroll 30 to leave 16 px, not to 253.
    expect(
      rowScrollLeft({ ...row, chipLeft: 285, chipWidth: 65, scrollLeft: 0 }),
    ).toBe(46);
  });

  it("moves only as far as needed for a chip before the left edge", () => {
    expect(
      rowScrollLeft({ ...row, chipLeft: 120, chipWidth: 60, scrollLeft: 200 }),
    ).toBe(104);
  });

  it("clears the last chip from the edge and never past the end", () => {
    expect(
      rowScrollLeft({ ...row, chipLeft: 520, chipWidth: 64, scrollLeft: 0 }),
    ).toBe(280);
    // The first chip scrolls back to the start, not to a negative place.
    expect(
      rowScrollLeft({ ...row, chipLeft: 16, chipWidth: 90, scrollLeft: 50 }),
    ).toBe(0);
  });

  it("brings a chip wider than the row to its start", () => {
    expect(
      rowScrollLeft({ ...row, chipLeft: 100, chipWidth: 400, scrollLeft: 0 }),
    ).toBe(84);
  });
});
