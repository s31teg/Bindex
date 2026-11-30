import { describe, expect, it } from "vitest";
import { controlLabel, restoreIndex } from "./dock-focus";

describe("controlLabel", () => {
  it("prefers the aria-label and makes white space single", () => {
    expect(controlLabel("Close details", "x")).toBe("Close details");
    expect(controlLabel(null, "  Open the\n  item page ")).toBe(
      "Open the item page",
    );
    expect(controlLabel(null, null)).toBe("");
  });
});

describe("restoreIndex", () => {
  it("has nowhere to go with no mark or nothing focusable", () => {
    expect(restoreIndex(null, ["Close details"])).toBeNull();
    expect(restoreIndex({ label: "Close details", index: 0 }, [])).toBeNull();
  });

  it("goes to the control with the same label: the Close link of the placeholder and of the panel", () => {
    expect(
      restoreIndex({ label: "Close details", index: 0 }, [
        "Close details",
        "−1",
        "Open the item page",
      ]),
    ).toBe(0);
  });

  it("goes to the nearest of several with the same label", () => {
    expect(
      restoreIndex({ label: "More", index: 5 }, [
        "More",
        "x",
        "y",
        "More",
        "z",
      ]),
    ).toBe(3);
  });

  it("without the label, takes the place at the same index, or the last one", () => {
    expect(
      restoreIndex({ label: "Gone", index: 1 }, ["Close details", "−1", "+1"]),
    ).toBe(1);
    expect(restoreIndex({ label: "Gone", index: 9 }, ["a", "b"])).toBe(1);
  });

  it("never matches an empty label", () => {
    expect(restoreIndex({ label: "", index: 1 }, ["", "", ""])).toBe(1);
  });
});
