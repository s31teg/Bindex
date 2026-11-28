import { describe, expect, it } from "vitest";
import { overlapWording } from "./overlap";

describe("overlapWording", () => {
  it("says the requested place is inside the one with the open check", () => {
    expect(
      overlapWording("Office / Shelf A / Box 02", "Office / Shelf A"),
    ).toEqual({
      title: "Another check is open here",
      text: "Box 02 is inside Shelf A, which already has an open stock check. Finish or abandon that one first.",
      openLabel: "Open the check of Shelf A",
    });
  });

  it("says the requested place holds the one with the open check", () => {
    expect(
      overlapWording("Office / Shelf A", "Office / Shelf A / Box 02"),
    ).toEqual({
      title: "Another check is open here",
      text: "Shelf A has Box 02 inside it, and Box 02 already has an open stock check. Finish or abandon that one first.",
      openLabel: "Open the check of Box 02",
    });
  });

  it("does not take a place whose name merely starts the same for a parent", () => {
    expect(
      overlapWording("Office / Shelf A2", "Office / Shelf A").text,
    ).toContain("overlaps");
  });
});
