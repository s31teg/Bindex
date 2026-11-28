import { describe, expect, it } from "vitest";
import { shortPlace } from "./place-label";

describe("shortPlace", () => {
  it("keeps the box and the compartment", () => {
    expect(shortPlace("Office / Shelf A / Box 01 / B2")).toBe("Box 01 / B2");
  });
  it("keeps a merged compartment by its range", () => {
    expect(shortPlace("Office / Shelf A / Box 01 / E3-F4")).toBe(
      "Box 01 / E3-F4",
    );
  });
  it("shows a drawer with its cabinet", () => {
    expect(shortPlace("Garage / Tool cabinet / Drawer 2")).toBe(
      "Tool cabinet / Drawer 2",
    );
  });
  it("leaves a short path alone and an empty one empty", () => {
    expect(shortPlace("Garage")).toBe("Garage");
    expect(shortPlace(null)).toBe("");
  });
});
