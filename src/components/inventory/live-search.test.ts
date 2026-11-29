import { describe, expect, it } from "vitest";
import { liveSearchHref } from "./live-search";

describe("liveSearchHref", () => {
  it("keeps the tab and the size and starts again at the first page", () => {
    expect(liveSearchHref("nut", "low", "M3")).toBe(
      "/inventory?q=nut&filter=low&size=M3",
    );
    expect(liveSearchHref("nut", undefined, "M2.5")).toBe(
      "/inventory?q=nut&size=M2.5",
    );
  });

  it("leaves out what is not set, and a size that is not one", () => {
    expect(liveSearchHref("nut")).toBe("/inventory?q=nut");
    expect(liveSearchHref("nut", "weird", null)).toBe("/inventory?q=nut");
    expect(liveSearchHref("nut", "all", "bogus")).toBe("/inventory?q=nut");
    expect(liveSearchHref("", "out", "M4")).toBe(
      "/inventory?filter=out&size=M4",
    );
  });

  it("a search keeps the category", () => {
    expect(liveSearchHref("nut", "low", "M3", "machine-screw")).toBe(
      "/inventory?q=nut&filter=low&category=machine-screw&size=M3",
    );
    expect(liveSearchHref("nut", undefined, null, "_none")).toBe(
      "/inventory?q=nut&category=_none",
    );
    expect(liveSearchHref("", undefined, null, "adhesive")).toBe(
      "/inventory?category=adhesive",
    );
    // A category that is not one is dropped, and so is none.
    expect(liveSearchHref("nut", undefined, null, "!!!")).toBe(
      "/inventory?q=nut",
    );
    expect(liveSearchHref("nut", undefined, null, null)).toBe(
      "/inventory?q=nut",
    );
  });
});
