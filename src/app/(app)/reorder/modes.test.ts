import { describe, expect, it } from "vitest";
import { modeHref, REORDER_MODES, SHOW_LINKS_ACTION } from "./modes";

describe("REORDER_MODES", () => {
  it("names the two lists in words short enough for one line at 320 px", () => {
    expect(REORDER_MODES.low.label).toBe("Low and out");
    expect(REORDER_MODES.links.label).toBe("All with a link");
    // Half of a 320 px row less its padding holds about 15 characters at the control's size.
    for (const mode of Object.values(REORDER_MODES)) {
      expect(mode.label.length).toBeLessThanOrEqual(15);
    }
  });

  it("keeps the summary line and the empty state in step with the name", () => {
    expect(REORDER_MODES.links.summary).toBe(" with a link");
    expect(REORDER_MODES.low.summary).toBe(" low or out");
    expect(SHOW_LINKS_ACTION).toBe("Show all with a link");
    expect(SHOW_LINKS_ACTION).not.toContain("everything");
    expect(REORDER_MODES.links.href).toBe("/reorder?show=links");
  });
});

describe("modeHref", () => {
  it("keeps where the page was reached from", () => {
    expect(modeHref("links", "/scan")).toBe("/reorder?show=links&from=%2Fscan");
    expect(modeHref("low", "/scan")).toBe("/reorder?from=%2Fscan");
  });

  it("is the plain address with no from, or one that is refused", () => {
    expect(modeHref("low", null)).toBe("/reorder");
    expect(modeHref("links", null)).toBe("/reorder?show=links");
    expect(modeHref("links", "//evil.example.com")).toBe("/reorder?show=links");
  });
});
